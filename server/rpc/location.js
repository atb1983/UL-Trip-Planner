'use strict';

/**
 * PR-A8 slice 5 — location RPC domain handler.
 *
 * Migrates the location RPCs out of the legacy VM-context bridge
 * (server/rpc/legacy.js) into a real domain handler. The implementations are
 * transcribed verbatim from the `context[method]` bridges that previously lived
 * in server/server.js, so behavior (including the synthetic-label fallbacks and
 * Wikipedia enrichment) is preserved exactly. They now run as direct
 * domain-handler calls instead of crossing the legacy dispatch boundary.
 *
 * Dependencies are injected (mirroring the other PR-R2.4 handlers) rather than
 * read from a mutable `context` global:
 *   - getWeatherService: () => the WeatherService (provider.reverseGeocode /
 *     provider.geocode)
 *   - externalFetch: the server's unified external HTTP transport (Wikipedia)
 *   - getNearbyLocations: () => the opentripmap-discovery `fetchNearbyLocations`
 *     backend (already mirrored onto context by the eager-load bootstrap)
 */

const LOCATION_METHODS = new Set([
  'reverseGeocode',
  'validateLocation',
  'fetchNearbyLocations',
  'getIpLocation',
  'getEnrichedRecentLocations',
  'deleteRecentLocation',
]);

function createLocationHandler({
  getWeatherService,
  externalFetch,
  getNearbyLocations,
  logger = console,
}) {
  if (typeof getWeatherService !== 'function') {
    throw new Error('createLocationHandler requires getWeatherService().');
  }

  // ── reverseGeocode ─────────────────────────────────────────────────────
  // Returns { name, success: true, cached: false, note }. Accepts an object
  // arg { lat, lon } or { name }, or a plain name string. Delegates numeric
  // coords to provider.reverseGeocode; falls back to a synthetic
  // "lat, lon" label (or the echoed name) on any failure — the optimistic UI
  // flow must continue even when geocoding is unavailable.
  async function reverseGeocode(input) {
    let label = 'Unknown location';
    try {
      if (input && typeof input === 'object') {
        if (typeof input.name === 'string' && input.name.trim().length > 0) {
          label = input.name.trim();
        } else if (typeof input.lat === 'number' && typeof input.lon === 'number') {
          const lat = input.lat, lon = input.lon;
          try {
            const weatherService = getWeatherService();
            const provider = weatherService && weatherService.getProvider();
            const geocoded = await provider.reverseGeocode(lat, lon);
            if (geocoded && typeof geocoded === 'string' && geocoded !== 'Unknown Location'
              && !geocoded.match(/^-?\d+\.\d{4}, -?\d+\.\d{4}$/)) {
              label = geocoded;
            } else {
              label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
            }
          } catch (geoErr) {
            logger.warn('[REVGEO-SERVER] provider reverse-geocode failed');
            label = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
          }
        }
      } else if (typeof input === 'string' && input.trim().length > 0) {
        label = input.trim();
      }
    } catch (_) { /* defensive */ }
    return {
      success: true,
      cached: false,
      name: label,
      note: 'Phase 133 PR-N6 delegate (delegates to provider.reverseGeocode; falls back to synthetic label on error)',
    };
  }

  // ── Wikipedia enrichment (validateLocation) ────────────────────────────
  // Shared by both return paths so the reverse-geocode shortcut and the
  // forward-geocode fallback both return wikipedia + image fields. Uses the
  // free Wikipedia REST API (no API key). Non-blocking on failure. Includes a
  // simple in-memory cache to avoid redundant API calls.
  const _wikiCache = {};
  async function enrichLocationWithWikipedia(locationName) {
    const cleanName = String(locationName).replace(/, [A-Z]{2}$/, '');
    const wikiTitle = encodeURIComponent(cleanName.replace(/ /g, '_'));
    const wikipedia = 'https://en.wikipedia.org/wiki/' + wikiTitle;

    if (_wikiCache[wikiTitle]) return _wikiCache[wikiTitle];

    let image = undefined;
    let description = undefined;
    try {
      const summaryUrl = 'https://en.wikipedia.org/api/rest_v1/page/summary/' + wikiTitle;
      const summaryRes = await externalFetch(summaryUrl, {
        headers: { 'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)' },
        timeoutMs: 8000,
      });
      if (summaryRes.ok) {
        const summary = await summaryRes.json();
        if (summary && summary.thumbnail && summary.thumbnail.source) {
          image = summary.thumbnail.source;
        }
        if (summary && typeof summary.extract === 'string' && summary.extract.trim()) {
          description = summary.extract.trim();
        }
      }
    } catch (e) {
      logger.warn('[VALOC-SERVER] Wikipedia thumbnail fetch failed:', e && e.message);
    }
    const result = { wikipedia, image, description };
    _wikiCache[wikiTitle] = result;
    return result;
  }

  // ── validateLocation ──────────────────────────────────────────────────
  // Takes a location name string. Tries reverseGeocode (coords → name) first;
  // if that yields real numeric coords, enrich + return. Otherwise forward-
  // geocodes via provider.geocode(). Falls back to valid:false (client
  // invites manual lat/lon) when nothing resolves.
  async function validateLocation(name) {
    if (!name || typeof name !== 'string' || name.trim().length < 1) {
      return { success: false, error: 'No location name provided' };
    }
    const trimmed = name.trim();
    try {
      const geoResult = await reverseGeocode({ name: trimmed });
      if (geoResult && geoResult.name && geoResult.name !== 'Unknown location'
        && Number.isFinite(geoResult.lat) && Number.isFinite(geoResult.lon)) {
        const wikiEnrich = await enrichLocationWithWikipedia(geoResult.name);
        return {
          success: true,
          name: geoResult.name,
          lat: geoResult.lat,
          lon: geoResult.lon,
          valid: true,
          wikipedia: wikiEnrich.wikipedia,
          image: wikiEnrich.image,
          description: wikiEnrich.description,
        };
      }
      try {
        const weatherService = getWeatherService();
        const provider = weatherService && weatherService.getProvider();
        if (provider && typeof provider.geocode === 'function') {
          const coords = await provider.geocode(trimmed);
          if (coords && coords.lat && coords.lon) {
            const wikiEnrich = await enrichLocationWithWikipedia(trimmed);
            return {
              success: true,
              name: trimmed,
              lat: coords.lat,
              lon: coords.lon,
              valid: true,
              wikipedia: wikiEnrich.wikipedia,
              image: wikiEnrich.image,
              description: wikiEnrich.description,
            };
          }
        }
      } catch (geoErr) {
        logger.warn('[VALOC-SERVER] weather provider geocode failed');
      }
      return {
        success: true,
        name: trimmed,
        lat: null,
        lon: null,
        valid: false,
        note: `Could not resolve coordinates for "${trimmed}". Try entering lat/lon manually.`,
      };
    } catch (e) {
      logger.warn('[VALOC-SERVER] validateLocation failed');
      return { success: false, error: 'Location validation failed' };
    }
  }

  // ── fetchNearbyLocations ───────────────────────────────────────────────
  // Delegates to the opentripmap-discovery backend (the same impl the legacy
  // bridge mirrored onto context). When the backend is unavailable, returns the
  // safety-net stub shape so callers degrade gracefully.
  async function fetchNearbyLocations(...args) {
    const backend = (typeof getNearbyLocations === 'function') ? getNearbyLocations() : null;
    if (typeof backend === 'function') {
      try {
        return await backend(...args);
      } catch (e) {
        logger.warn('[LOC-SERVER] fetchNearbyLocations delegate failed:', e && e.message);
      }
    }
    // The real backend (server/overpass-discovery.mjs) returns an ARRAY.
    // Returning `{ nearby: [] }` here made the Discovery panel treat a
    // degraded backend as an empty scan and hide the overlay behind the
    // "No landmarks found" toast with no explanation.
    return [];
  }

  return {
    canHandle(method) {
      return LOCATION_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!LOCATION_METHODS.has(method)) {
        throw new Error(`Unsupported location RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for location operations.');
      }

      if (method === 'reverseGeocode') {
        return reverseGeocode(args[0]);
      }

      if (method === 'validateLocation') {
        return validateLocation(args[0]);
      }

      if (method === 'fetchNearbyLocations') {
        return fetchNearbyLocations(...args);
      }

      // The remaining three are Phase-32 style stubs (no canonical server
      // impl yet). Preserve the existing stub contract exactly.
      if (method === 'getIpLocation') {
        return { success: true, note: 'stub - no impl' };
      }
      if (method === 'getEnrichedRecentLocations') {
        return { success: true, note: 'stub - no impl' };
      }
      if (method === 'deleteRecentLocation') {
        return { success: true, note: 'stub - no impl' };
      }

      throw new Error(`Unhandled location RPC method: ${method}`);
    },
  };
}

module.exports = { LOCATION_METHODS, createLocationHandler };
