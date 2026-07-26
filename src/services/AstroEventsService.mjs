/**
 * src/services/AstroEventsService.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5 + Phase 7: GAS-to-Node migration — ESM conversion + GAS-shim
 * removal.
 *
 * Fetches and caches astronomical events from NASA NeoWs + IPGeolocation
 * Astronomy API.
 *
 * Phase 7 removed all gas-shim dependencies — replaces:
 *   • CacheService  → in-process Map (per-process, no cross-instance).
 *   • PropertiesService.getProperty("NASA_API_KEY" / "IPGEOLOCATION_KEY")
 *     → globalThis.currentUser.apiKeys (per-user, set by the /api/rpc
 *       dispatcher in server.js). Falls back to "DEMO_KEY" for NASA
 *       when the user hasn't configured one.
 *   • Session.getScriptTimeZone() → process.env.TZ || 'UTC'.
 *   • Utilities.formatDate(...) → Intl-based formatter (yyyy-MM-dd).
 *   • UrlFetchApp.fetch(...) → child_process.execFileSync('curl', ...)
 *     so the function stays SYNCHRONOUS — MissionPlanner.js (a
 *     classic script in the VM loop) calls it too, and making the
 *     function async would cascade into that file. Blocking the
 *     event loop for ~1 HTTP call per dashboard load is the right
 *     trade-off vs a multi-file migration of MissionPlanner.js.
 *
 * Backwards compat: server.js's MIGRATED_FILES loop mirrors this export
 * onto `context.X` and `globalThis.X` so the un-migrated classic
 * scripts (AstroEventsPresenter.js — wait, that one is now
 * src/presenters/AstroEventsPresenter.mjs in the MIGRATED_FILES too) and any
 * future classic-script caller keep reading the same name.
 */

import { execFileSync } from 'child_process';
import { createTtlCache } from '../../Utils/Cache.mjs';
import { formatDateYMD } from '../../Utils/Date.mjs';
import { getApiKey } from '../../Utils/EnvKey.mjs';

// ─── Native equivalents (replacing gas-shim globals) ─────────────

// 1) In-process cache (12-hour TTL, matches APP_CONSTANTS.ASTRO.CACHE_TTL).
//    Phase 7: shared helper in Utils/Cache.mjs (was inlined here
//    pre-cleanup; now also used by src/presenters/LunarPhasePresenter.mjs).
const astroCache = createTtlCache();
const ASTRO_CACHE_TTL_S = 43200; // 12 hours

// 2) Per-user API-key readers — now routed through Utils/EnvKey.mjs
//    so developers get their .env keys as a fallback (same priority
//    order as WeatherService / WeatherCoordinator / JournalService).
//    NASA keeps its 'DEMO_KEY' fallback when no key is found at all;
//    IPGeolocation returns '' (the "missing" signal callers check for).
function getNasaKey() {
  const key = getApiKey('NASA_API_KEY');
  return key || 'DEMO_KEY';
}
function isNasaKeyMissing() {
  return !getApiKey('NASA_API_KEY');
}
function getIpgKey() {
  return getApiKey('IPGEOLOCATION_KEY');
}

// 5) Sync HTTP wrapper that mimics UrlFetchApp's response shape
//    (getResponseCode / getContentText) so call sites barely change.
//    Uses curl via execFileSync (matches the old gas-shim's curlFetch
//    pattern, blocks the event loop for the duration of the call).
//    Trade-off: a real dashboard load does ~2 calls (~200ms each);
//    acceptable for this synchronous code path.
//
//    Phase 7: rewrote the response parser. The previous version split
//    on `output.lastIndexOf('\r\n\r\n')` to find the header/body
//    separator, but with HTTP/1.1 chunked transfer encoding the body
//    terminator `0\r\n\r\n` is a SECOND `\r\n\r\n` further into the
//    output — `lastIndexOf` could land on it instead of the real
//    separator, silently corrupting both the status code and the body.
//    `-L` redirects also leave intermediate status lines in the header
//    block. The fix: ask curl to write the FINAL status code wrapped
//    in a sentinel via `-w '\n---%{http_code}---\n'`, then split on
//    the sentinel. The sentinel MUST NOT appear in any realistic
//    HTTP body (NASA NeoWs / IPGeolocation Astronomy return JSON
//    or text, never raw HTML with that exact substring), so this
//    is robust against any body content. curl only reports the
//    final post-redirect status, so the redirect chain is handled
//    correctly.
const STATUS_SENTINEL = '\n---STATUS---\n';
function fetchSyncUrl(url, options = {}) {
  const args = ['-s', '-L', '-w', `${STATUS_SENTINEL}%{http_code}${STATUS_SENTINEL}`, '--max-time', String(Math.ceil((options.timeout || 15000) / 1000))];
  const method = (options.method || 'GET').toUpperCase();
  args.push('-X', method);
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) {
      args.push('-H', `${k}: ${v}`);
    }
  }
  if (options.contentType) {
    args.push('-H', `Content-Type: ${options.contentType}`);
  }
  if (options.payload !== undefined) {
    args.push('--data-raw', typeof options.payload === 'string' ? options.payload : JSON.stringify(options.payload));
  }
  args.push(url);
  let output;
  try {
    // 10MB cap matches the legacy gas-shim's curlFetch default. If
    // a response exceeds this, we return a synthetic 500 (NOT
    // throw) so the caller in `fetchEvents` can continue with the
    // next API call instead of bubbling an unhandled exception
    // through the whole /api/rpc request.
    output = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  } catch (e) {
    // Buffer overflow (ERR_STRING_TOO_LONG) or curl-level failure
    // (DNS, connect refused, timeout). Return a synthetic 500 so
    // the caller's existing `response.getResponseCode() !== 200`
    // branch handles it without needing a separate try/catch.
    if (e.code === 'ERR_STRING_TOO_LONG' || /stdout maxBuffer/.test(e.message)) {
      console.error(`> [ASTRO] fetch body exceeded 10MB for ${url}`);
      return { getResponseCode() { return 500; }, getContentText() { return ''; } };
    }
    console.error(`> [ASTRO] fetch failed for ${url}:`, e.message);
    return { getResponseCode() { return 500; }, getContentText() { return ''; } };
  }
  // Body = everything before the FIRST sentinel. Use indexOf (NOT
  // lastIndexOf): curl's -w template writes TWO sentinels per response --
  // lastIndexOf lands on the second, leaking the trailing sentinel
  // chrome into the body and tripping JSON.parse with "after JSON" errors.
  const sentinelIdx = output.indexOf(STATUS_SENTINEL);  if (sentinelIdx < 0) {
    // curl wrote nothing useful (e.g. empty body on a 304). Treat
    // as a 200 with empty body so the caller's `!== 200` branch
    // doesn't fire on what is actually a successful no-content.
    return { getResponseCode() { return 200; }, getContentText() { return ''; } };
  }
  // Find the closing sentinel after the opening one. Walk forward
  // from `sentinelIdx` looking for the next occurrence of the
  // sentinel — that's where the status code ends.
  const closeIdxRaw = output.indexOf(STATUS_SENTINEL, sentinelIdx + STATUS_SENTINEL.length);
  // Defensive fall-through: a corrupted curl write with only ONE sentinel
  // would yield indexOf == -1; use output.length so parseInt reads the
  // trailing status digits without relying on slice(..., -1) silently
  // landing on a trailing newline byte.
  const closeIdx = closeIdxRaw >= 0 ? closeIdxRaw : output.length;
  const statusCode = parseInt(output.slice(sentinelIdx + STATUS_SENTINEL.length, closeIdx), 10) || 200;
  // Body = everything before the opening sentinel. Trim trailing
  // `\r` and `\n` so CRLF-served responses (rare, but possible from
  // some CDNs) don't leak `\r` into JSON consumers.
  const body = output.slice(0, sentinelIdx).replace(/[\r\n]+$/, '');
  return {
    getResponseCode() { return statusCode; },
    getContentText() { return body; }
  };
}

// ─── Main export ─────────────────────────────────────────────────

export const AstroEventsService = {
  _cacheKey: "ASTRO_EVENTS_CACHE",

  /**
   * Fetches astronomical events for a given location and date range.
   * @param {string} location - The location (e.g., "London" or "lat,lon").
   * @param {Date} startDate - The start date for the event search.
   * @param {number} daysAhead - Number of days to look ahead.
   * @returns {Array<Object>} An array of astronomical events.
   */
  fetchEvents(locationInfo, startDate, daysAhead = 30, weatherMode = 'live', forceRefresh = false) {
    // Handle both legacy string input and new location object { name, lat, lon }
    const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;
    const lat = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lat ?? null) : null;
    const lon = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lon ?? null) : null;

    const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
    console.log(`> [ASTRO] Service initiated for ${searchSource} (${weatherMode})`);

    // Differentiate cache by mode and location to prevent "sticky" mock data
    const locId = (searchSource || "global").toLowerCase().replace(/\W/g, '');
    const specificCacheKey = `${this._cacheKey}_${weatherMode}_${locId}`;

    // Phase 7: read `keyMissing` from the LIVE per-user state
    // (globalThis.currentUser), not the cache. The user's API key
    // status can change at any time (POST /api/auth/api-keys), so
    // caching a 12h-old `keyMissing: true` for a user who JUST added
    // a real key would be wrong. Compute on every read.
    const nasaKeyMissing = isNasaKeyMissing();

    let cachedEvents = astroCache.get(specificCacheKey);

    // Return cached data if not forcing refresh
    if (!forceRefresh && cachedEvents) {
      console.log(`> [ASTRO] Cache Hit: ${specificCacheKey}`);
      const cachedData = JSON.parse(cachedEvents);
      // Handle legacy cache format (was just an array) and ensure new format is always returned
      if (Array.isArray(cachedData)) {
        return { events: cachedData, lastUpdated: Date.now(), keyMissing: !!nasaKeyMissing };
      }
      return { ...cachedData, keyMissing: !!nasaKeyMissing };
    }

    // Ensure startDate is a valid Date object for both logic and formatting
    const safeDate = (startDate instanceof Date && !isNaN(startDate.getTime())) ? startDate : new Date();

    // If in mock mode, bypass all API calls and return mock data directly
    if (weatherMode === 'mock') {
      console.log(`> [ASTRO] MOCK MODE ACTIVE: Suppressing all external API calls for ${searchSource}`);
      const mocks = this._getMockEvents(safeDate, daysAhead);
      return { events: mocks, lastUpdated: Date.now(), isMock: true };
    }

    // Phase 7: per-user API key from globalThis.currentUser.apiKeys
    // (set by the /api/rpc dispatcher in server.js). Falls back to
    // "DEMO_KEY" for NASA when the user hasn't configured one.
    const nasaKey = getNasaKey();

    const startStr = formatDateYMD(safeDate);

    // NASA NeoWs limit is 7 days per request
    const range = Math.min(daysAhead, 7);
    const endDate = new Date(safeDate.getTime() + (range * 86400000));
    const endStr = formatDateYMD(endDate);

    const apiUrl = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${startStr}&end_date=${endStr}&api_key=${nasaKey}`;

    let apiEvents = [];
    try {
      console.log(`> [ASTRO] FETCHING NASA NeoWs: ${startStr} to ${endStr}`);
      const response = fetchSyncUrl(apiUrl, {
        muteHttpExceptions: true,
        timeout: 15000, // 15s limit to prevent infinite hangs
        validateHttpsCertificates: true,
        followRedirects: true
      });

      if (response.getResponseCode() !== 200) {
        console.error(`NASA API Error: ${response.getResponseCode()}`);
      } else {
        const data = JSON.parse(response.getContentText());
        const neos = data.near_earth_objects || {};

        let count = 0;
        for (const dateKey in neos) {
          neos[dateKey].forEach(obj => {
            count++;
            if (obj.close_approach_data && obj.close_approach_data.length > 0) {
              apiEvents.push({ // Removed duplicate icon from name
                name: `NEO: ${obj.name.replace(/\(|\)/g, '')}`,
                date: new Date(obj.close_approach_data[0].epoch_date_close_approach),
                type: "neo",
                zhr: Math.round(obj.estimated_diameter.meters.estimated_diameter_max),
              dist: parseFloat(obj.close_approach_data[0].miss_distance.kilometers),
              link: obj.nasa_jpl_url
              });
            }
          });
        }
        console.log(`> [ASTRO] NASA Success: Found ${count} objects.`);
      }
    } catch (e) {
      console.error("NASA API Fetch Failed:", e);
    }

    // IPGeolocation Astronomy API for Solar/Lunar Events
    const ipgKey = getIpgKey();
    if (ipgKey) {
      try {
        const ipgUrl = `https://api.ipgeolocation.io/astronomy?apiKey=${ipgKey}&location=${encodeURIComponent(searchSource)}&date=${startStr}`;
        console.log(`> [ASTRO] Requesting IPGeolocation for ${searchSource} on ${startStr}`);
        const ipgRes = fetchSyncUrl(ipgUrl, { muteHttpExceptions: true });
        if (ipgRes.getResponseCode() === 200) {
          const ipgData = JSON.parse(ipgRes.getContentText());
          if (ipgData.solar_eclipse) {
            apiEvents.push({ name: `Solar Eclipse: ${ipgData.solar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }
          if (ipgData.lunar_eclipse) {
            apiEvents.push({ name: `Lunar Eclipse: ${ipgData.lunar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }
        }
      } catch (e) {
        console.error("IPGeolocation API Fetch Failed:", e);
      }
    }

    console.log(`> [ASTRO] API Operations Complete. Merging with calendar mocks...`);
    const mocks = this._getMockEvents(safeDate, daysAhead);

    // Combine and limit to top 50 events.
    // Handle mixed string/Date types defensively to prevent engine hangs.
    const combined = [...apiEvents, ...mocks]
      .sort((a, b) => {
        const timeA = (a.date instanceof Date ? a.date : new Date(a.date)).getTime();
        const timeB = (b.date instanceof Date ? b.date : new Date(b.date)).getTime();
        if (isNaN(timeA)) return 1;
        if (isNaN(timeB)) return -1;
        return timeA - timeB;
      })
      .slice(0, 50);

    console.log(`> [ASTRO] Saving ${combined.length} events to cache...`);
    // Phase 7 — cache only `events` + `lastUpdated`. The `keyMissing`
    // flag is intentionally NOT cached: it reflects the user's CURRENT
    // apiKeys (which can change at any time via POST /api/auth/api-keys),
    // and a 12h-stale value would mis-paint the Sky Timeline card for
    // users who just added a real key. We re-derive it on every read
    // (see the cache-hit branch above).
    const dataToCache = { events: combined, lastUpdated: Date.now() };
    const serialized = JSON.stringify(dataToCache);

    // Store in short-term cache (Fast)
    astroCache.put(specificCacheKey, serialized, ASTRO_CACHE_TTL_S);

    return { ...dataToCache, keyMissing: !!nasaKeyMissing };
  },

  /**
   * Generates mock astronomical events for testing and demonstration.
   * @param {Date} startDate - The base date for generating events.
   * @param {number} daysAhead - How many days into the future to generate events.
   * @returns {Array<Object>} Mock astronomical events.
   */
  _getMockEvents(startDate, daysAhead) {
    const events = [];
    const baseYear = startDate.getFullYear();

    const addEvent = (name, month, day, type, yearOffset = 0, zhr = 0) => {
      const eventDate = new Date(baseYear + yearOffset, month, day);
      if (eventDate >= startDate && (eventDate - startDate) / (1000 * 60 * 60 * 24) <= daysAhead) {
        events.push({ name, date: eventDate, type, zhr });
      }
    };



    // NEW: Event for "right now" (at the start of the mission window)
    events.push({
      name: "Conjunction: Jupiter & Saturn", // Removed duplicate icon from name
      date: new Date(startDate.getTime()), // Right now, relative to startDate
      type: "planet",
      zhr: 0, // Not applicable for conjunction
      dist: null,
      link: "https://www.nasa.gov/solar-system/planets/jupiter/"
    });

    // NEW: Event for "tomorrow" (24 hours from the start of the mission window)
    events.push({
      name: "Meteor Shower: Alpha Centaurids", // Removed duplicate icon from name
      date: new Date(startDate.getTime() + 24 * 60 * 60 * 1000), // Tomorrow, relative to startDate
      type: "meteor",
      zhr: 75, // High intensity
      dist: null,
      link: "https://www.amsmeteors.org/"
    });

    // Meteor Showers (Peak Dates)
    addEvent("Quadrantids", 0, 4, "meteor", 0, 120); // Removed duplicate icon from name
    addEvent("Lyrids", 3, 22, "meteor", 0, 18); // Removed duplicate icon from name
    addEvent("Eta Aquariids", 4, 6, "meteor", 0, 50); // Removed duplicate icon from name
    addEvent("Perseids", 7, 12, "meteor", 0, 100); // Removed duplicate icon from name
    addEvent("Orionids", 9, 21, "meteor", 0, 25); // Removed duplicate icon from name
    addEvent("Leonids", 10, 17, "meteor", 0, 15); // Removed duplicate icon from name
    addEvent("Geminids", 11, 14, "meteor", 0, 150); // Removed duplicate icon from name
    addEvent("Ursids", 11, 22, "meteor", 0, 10); // Removed duplicate icon from name

    // Planetary & Special Events
    addEvent("Jupiter at Opposition (Peak View)", 11, 7, "planet");
    addEvent("Supermoon (Perigee)", 9, 17, "moon");
    addEvent("Blue Moon", 7, 19, "moon");
    addEvent("Saturn at Opposition", 8, 8, "planet");

    // Eclipses (Example dates for 2024-2026)
    addEvent("Total Solar Eclipse", 7, 12, "eclipse", 0); // Adjusted to 2024 for 180-day visibility

    // Sort events chronologically
    events.sort((a, b) => a.date.getTime() - b.date.getTime());
    return events;
  }
};

if (typeof window !== 'undefined') {
  window.AstroEventsService = AstroEventsService;
}
