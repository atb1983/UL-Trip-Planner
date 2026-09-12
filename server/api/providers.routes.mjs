import express from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';

const coordinatesSchema = z.array(
  z.tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ])
).min(2, 'At least two route points are required.').max(50, 'Too many route points.');

const routeSchema = z.object({
  profile: z.enum(['foot-hiking', 'cycling-regular', 'driving-car']).default('foot-hiking'),
  coordinates: coordinatesSchema,
  elevation: z.boolean().optional().default(true),
});

// Per-waypoint elevation lookup (Open-Meteo, keyless). The MapPanel draws a
// real elevation profile as soon as the user drops waypoints — without
// waiting for a full ORS route calculation. Coordinates are [lon, lat] like
// every other map provider call.
//
// One coordinate is a VALID elevation question ("how high is this point?")
// and Open-Meteo answers it, so elevation deliberately has its own minimum of
// 1 rather than borrowing the route schema's 2. The MapPanel's incremental
// fetch sends only the waypoints that still lack elevation, and that set is
// routinely a single point (the third waypoint of a route drawn one at a
// time) — the route minimum used to reject it with the route-shaped message
// "At least two route points are required.", which silently left those
// waypoints without elevation. The 50 cap stays: it bounds upstream work per
// request exactly as it does for /openrouteservice/route.
const elevationCoordinatesSchema = z.array(
  z.tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ])
).min(1, 'At least one coordinate is required.').max(50, 'Too many route points.');

const elevationSchema = z.object({
  coordinates: elevationCoordinatesSchema,
});

const verifySchema = z.object({
  key: z.string().trim().min(1, 'An API key is required.').max(500),
});

const imageSearchSchema = z.object({
  q: z.string().trim().min(1, 'A search query is required.').max(120, 'Search query is too long.'),
});

const wikipediaSummarySchema = z.object({
  title: z.string().trim().min(1, 'A title is required.').max(200, 'Title is too long.'),
  lang: z.string().trim().regex(/^[a-z]{2,3}(-[a-z]{2,4})?$/i, 'Invalid language code.').max(10).optional().default('en'),
});

// Weather-map tile proxy (user request 2026-09): OpenWeatherMap's weather
// maps 1.0 endpoint (tile.openweathermap.org) serves PNG tiles for the
// SAME appid the app already stores — but tiles must never reach the
// browser with the raw key, so this server-owned adapter fetches them
// with the resolved key and streams the image back. Access is
// subscription-dependent (OWM may 401 a valid forecast key with no tile
// entitlement); the client renders a graceful notice when PROVIDER_AUTH_FAILED.
const WEATHER_MAP_LAYERS = new Set([
  'precipitation_new',
  'clouds_new',
  'temp_new',
  'wind_new',
  'pressure_new',
]);
const WEATHER_MAP_MAX_ZOOM = 19;
// Bounded in-memory tile cache (keyed by layer/z/x/y). Tiles are the same
// for every viewer, so the cache is user-agnostic; panning a map re-requests
// the same coordinates constantly, so caching cuts upstream OWM calls
// dramatically while staying within a tight memory bound.
const TILE_CACHE_MAX = 256;
const weatherMapTileCache = new Map();
function weatherMapTileCacheGet(key) {
  const hit = weatherMapTileCache.get(key);
  if (hit) {
    // Refresh recency so hot tiles survive eviction.
    weatherMapTileCache.delete(key);
    weatherMapTileCache.set(key, hit);
    return hit;
  }
  return null;
}
function weatherMapTileCacheSet(key, buffer) {
  weatherMapTileCache.delete(key);
  weatherMapTileCache.set(key, buffer);
  while (weatherMapTileCache.size > TILE_CACHE_MAX) {
    const oldest = weatherMapTileCache.keys().next();
    if (oldest.done) break;
    weatherMapTileCache.delete(oldest.value);
  }
}

// Provider-key verification endpoints (PR-A3): every verify flow runs
// through a server-owned adapter so the browser never talks to a provider
// with a raw key. The upstream call uses the user-typed key directly (the
// caller just pasted it in the API-keys panel); the response carries only
// `{ valid }` / stable error codes, never the credential.
//
// NOTE: defined INSIDE createProvidersRouter so it closes over the injected
// externalFetch dependency (a module-level helper would bind to an undefined
// global and every verify request would 502).

function providerError(error) {
  if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
    return { status: 502, body: { error: 'The routing provider rejected the configured key.', code: 'PROVIDER_AUTH_FAILED' } };
  }
  if (error && error.code === 'HTTP_429') {
    return { status: 429, body: { error: 'The routing provider rate limit was reached.', code: 'PROVIDER_RATE_LIMITED' } };
  }
  return { status: 502, body: { error: 'The routing provider is temporarily unavailable.', code: 'PROVIDER_UNAVAILABLE' } };
}

/**
 * Authenticated provider routes. Raw credentials are consumed only inside
 * this server-side adapter; the response contains provider route data only.
 */
export function createProvidersRouter({
  ensureAuthenticated,
  rateLimit,
  getUser = (userId) => mongoose.model('User').findById(userId).select('+apiKeys'),
  apiKeyCrypto,
  apiKeyEncryptionKey,
  getDevEnvKeys,
  buildEffectiveApiKeys,
  externalFetch,
}) {
  if (typeof ensureAuthenticated !== 'function') throw new Error('createProvidersRouter requires ensureAuthenticated().');
  if (typeof rateLimit !== 'function') throw new Error('createProvidersRouter requires rateLimit().');
  if (!apiKeyCrypto || typeof apiKeyCrypto.decryptApiKeys !== 'function') throw new Error('createProvidersRouter requires API-key crypto.');
  if (typeof externalFetch !== 'function') throw new Error('createProvidersRouter requires externalFetch().');

  const router = express.Router();

  function createVerifyHandler({ buildUrl, invalidStatuses = [401, 403] }) {
    return async (req, res) => {
      const parsed = verifySchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid API-key verification request.',
          code: 'PROVIDER_VALIDATION_ERROR',
        });
      }

      try {
        const upstream = await externalFetch(buildUrl(encodeURIComponent(parsed.data.key)), {
          timeoutMs: 10000,
          maxBytes: 512 * 1024,
          retries: 0,
        });
        return res.json({ valid: upstream.status >= 200 && upstream.status < 300 });
      } catch (error) {
        if (error && error.code === 'HTTP_ERROR' && invalidStatuses.includes(error.status)) {
          return res.status(200).json({ valid: false, code: 'PROVIDER_AUTH_FAILED' });
        }
        const mapped = providerError(error);
        console.error('[PROVIDER] API-key verification failed:', error && error.code ? error.code : 'unknown');
        return res.status(mapped.status).json(mapped.body);
      }
    };
  }

  // OpenWeather — the fixed Stockholm probe mirrors the legacy browser-side
  // check (lat=59.3293&lon=18.0686) so a 200 with a valid key is comparable.
  router.post('/openweather/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.openweathermap.org/data/2.5/weather?lat=59.3293&lon=18.0686&appid=${key}`,
  }));

  // NASA — APOD is the lightest endpoint; NASA returns 400/403 for bad keys.
  router.post('/nasa/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.nasa.gov/planetary/apod?api_key=${key}`,
    invalidStatuses: [400, 403],
  }));

  // IPGeolocation — ipgeo lookup; 401/403 for bad keys.
  router.post('/ipgeolocation/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.ipgeolocation.io/ipgeo?apiKey=${key}`,
  }));

  // OpenTripMap — a radius probe with a tiny radius (1 m at 0,0) is the
  // lightest verification: OpenTripMap returns 401/403 for invalid keys.
  router.post('/opentripmap/verify', ensureAuthenticated, rateLimit, createVerifyHandler({
    buildUrl: (key) => `https://api.opentripmap.com/0.1/en/places/radius?radius=1&lon=0&lat=0&limit=1&format=json&apikey=${key}`,
  }));

  router.post('/openrouteservice/verify', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = verifySchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid API-key verification request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const upstream = await externalFetch(
        'https://api.openrouteservice.org/v2/directions/foot-hiking/geojson',
        {
          method: 'POST',
          headers: {
            Authorization: parsed.data.key,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            coordinates: [[8.682127, 49.412188], [8.687872, 49.420318]],
          }),
          timeoutMs: 10000,
          maxBytes: 512 * 1024,
          retries: 0,
        }
      );
      return res.json({ valid: upstream.status >= 200 && upstream.status < 300 });
    } catch (error) {
      if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
        return res.status(200).json({ valid: false, code: 'PROVIDER_AUTH_FAILED' });
      }
      const mapped = providerError(error);
      console.error('[PROVIDER] OpenRouteService verification failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  // Gear-item photo Auto-Fill (user request): the client no longer invents
  // a Google Images SEARCH link — the server-owned adapter fetches the
  // ACTUAL first match's direct image URL from Openverse (keyless,
  // CC-licensed, returns direct image URLs) so the dialog can store + show
  // the real photo. Bounded like every other external call (externalFetch
  // policy in server/external-http.js); the response carries only the image
  // URL — never upstream data. GET = read-only, no state change.
  router.get('/image-search', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = imageSearchSchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid image-search request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const endpoint = 'https://api.openverse.org/v1/images/?q='
        + encodeURIComponent(parsed.data.q) + '&page_size=1';
      const upstream = await externalFetch(endpoint, {
        timeoutMs: 10000,
        maxBytes: 512 * 1024,
        retries: 0,
      });
      const data = upstream.json();
      const first = data && Array.isArray(data.results) && data.results[0];
      const imageUrl = (first && typeof first.url === 'string') ? first.url.trim() : '';
      // Only direct https images are safe to render in <img>; anything else
      // (http mixed content, non-image pages) is treated as "no match".
      return res.json({ imageUrl: /^https:\/\//i.test(imageUrl) ? imageUrl : '' });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] image search failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  // Wikipedia page summary (keyless public REST API) — the browser's
  // WikiService.getSummary used to fetch Wikipedia DIRECTLY with a custom
  // User-Agent, which Wikipedia's CORS config rejects at preflight (header
  // 'user-agent' is not allowed). This proxy keeps the fetch server-side
  // (proper UA per Wikimedia policy, via externalFetch) and returns only
  // the { summary, thumbnail, url } fields the UI needs.
  router.get('/wikipedia/summary', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = wikipediaSummarySchema.safeParse(req.query || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid Wikipedia summary request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const lang = parsed.data.lang.toLowerCase();
      const encoded = encodeURIComponent(String(parsed.data.title).replace(/\s+/g, '_'));
      const endpoint = 'https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encoded;
      const upstream = await externalFetch(endpoint, {
        timeoutMs: 10000,
        maxBytes: 512 * 1024,
        retries: 0,
        headers: {
          'User-Agent': 'TripDialed/1.0 (https://tripdialed.com; contact@tripdialed.com)',
          'Accept': 'application/json',
        },
      });
      const data = upstream.json();
      if (!data || typeof data !== 'object' || data.type === 'disambiguation' || !data.extract) {
        return res.json({ summary: '', thumbnail: '', url: '' });
      }
      return res.json({
        summary: data.extract || '',
        thumbnail: (data.thumbnail && typeof data.thumbnail.source === 'string') ? data.thumbnail.source : '',
        url: (data.content_urls && data.content_urls.desktop && typeof data.content_urls.desktop.page === 'string')
          ? data.content_urls.desktop.page : '',
      });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] Wikipedia summary failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  router.get('/weather-map/tile/:layer/:z/:x/:y.png', ensureAuthenticated, rateLimit, async (req, res) => {
    const layer = String(req.params.layer || '');
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    const tileValid = WEATHER_MAP_LAYERS.has(layer)
      && Number.isInteger(z) && z >= 0 && z <= WEATHER_MAP_MAX_ZOOM
      && Number.isInteger(x) && x >= 0 && x < Math.pow(2, z)
      && Number.isInteger(y) && y >= 0 && y < Math.pow(2, z);
    if (!tileValid) {
      return res.status(400).json({
        error: 'Invalid weather-map tile coordinates.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    // Serve from the in-memory cache when present (no key resolution or
    // upstream call needed — tiles are public imagery, not user data).
    const cacheKey = layer + '/' + z + '/' + x + '/' + y;
    const cached = weatherMapTileCacheGet(cacheKey);
    if (cached) {
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'private, max-age=300');
      res.set('X-Weather-Map-Cache', 'hit');
      return res.send(cached);
    }

    try {
      const user = await getUser(req.user.id || req.user._id);
      if (!user) return res.status(404).json({ error: 'User not found.', code: 'USER_NOT_FOUND' });
      const userKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const effectiveKeys = buildEffectiveApiKeys(
        userKeys,
        user.isDeveloper ? getDevEnvKeys() : {}
      );
      const key = (effectiveKeys.openweather || '').trim();
      if (!key) {
        return res.status(409).json({
          error: 'Configure an OpenWeather API key before using the weather map.',
          code: 'PROVIDER_KEY_MISSING',
        });
      }

      const endpoint = 'https://tile.openweathermap.org/map/'
        + encodeURIComponent(layer) + '/' + z + '/' + x + '/' + y + '.png?appid=' + encodeURIComponent(key);
      const upstream = await externalFetch(endpoint, {
        timeoutMs: 10000,
        maxBytes: 512 * 1024,
        retries: 0,
        binary: true,
      });
      if (!upstream.buffer || upstream.buffer.length === 0) {
        return res.status(502).json({ error: 'Empty weather-map tile response.', code: 'PROVIDER_UNAVAILABLE' });
      }
      weatherMapTileCacheSet(cacheKey, upstream.buffer);
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'private, max-age=300');
      res.set('X-Weather-Map-Cache', 'miss');
      return res.send(upstream.buffer);
    } catch (error) {
      if (error && error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) {
        // Distinct failure: the key is valid for forecasts but this OWM
        // subscription has no weather-maps entitlement (401/403 from the
        // tile host). The widget shows a graceful plan-limitation notice.
        return res.status(502).json({
          error: 'The OpenWeather key has no weather-map tile access on this plan.',
          code: 'PROVIDER_AUTH_FAILED',
        });
      }
      const mapped = providerError(error);
      console.error('[PROVIDER] weather-map tile request failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  router.post('/openrouteservice/route', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = routeSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid route request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      const user = await getUser(req.user.id || req.user._id);
      if (!user) return res.status(404).json({ error: 'User not found.', code: 'USER_NOT_FOUND' });
      const userKeys = apiKeyCrypto.decryptApiKeys(user.apiKeys || {}, apiKeyEncryptionKey);
      const effectiveKeys = buildEffectiveApiKeys(
        userKeys,
        user.isDeveloper ? getDevEnvKeys() : {}
      );
      const key = (effectiveKeys.openrouteservice || '').trim();
      if (!key) {
        return res.status(409).json({
          error: 'Configure an OpenRouteService API key before requesting a route.',
          code: 'PROVIDER_KEY_MISSING',
        });
      }

      const endpoint = 'https://api.openrouteservice.org/v2/directions/'
        + parsed.data.profile + '/geojson';
      const upstream = await externalFetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: parsed.data.coordinates,
          elevation: parsed.data.elevation,
        }),
        timeoutMs: 15000,
        maxBytes: 2 * 1024 * 1024,
      });

      return res.json({ route: upstream.json() });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] OpenRouteService request failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  router.post('/elevation', ensureAuthenticated, rateLimit, async (req, res) => {
    const parsed = elevationSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid elevation request.',
        code: 'PROVIDER_VALIDATION_ERROR',
      });
    }

    try {
      // Open-Meteo elevation API: comma-separated lat/lon query params.
      const lats = parsed.data.coordinates.map((c) => c[1].toFixed(6));
      const lons = parsed.data.coordinates.map((c) => c[0].toFixed(6));
      const endpoint = 'https://api.open-meteo.com/v1/elevation'
        + '?latitude=' + encodeURIComponent(lats.join(','))
        + '&longitude=' + encodeURIComponent(lons.join(','));
      const upstream = await externalFetch(endpoint, {
        method: 'GET',
        timeoutMs: 15000,
        maxBytes: 512 * 1024,
      });
      const data = upstream.json() || {};
      const elevations = Array.isArray(data.elevation)
        ? data.elevation.map((e) => (typeof e === 'number' && Number.isFinite(e) ? Math.round(e) : null))
        : [];
      return res.json({ elevations });
    } catch (error) {
      const mapped = providerError(error);
      console.error('[PROVIDER] Elevation request failed:', error && error.code ? error.code : 'unknown');
      return res.status(mapped.status).json(mapped.body);
    }
  });

  return router;
}

export { coordinatesSchema, elevationCoordinatesSchema, elevationSchema, imageSearchSchema, routeSchema, verifySchema, WEATHER_MAP_LAYERS, WEATHER_MAP_MAX_ZOOM, weatherMapTileCacheGet, weatherMapTileCacheSet };
