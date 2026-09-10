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
 *     → Utils/EnvKey.mjs (ALS per-request user context; the legacy
 *       globalThis.currentUser mirror is retired, PR-A4). Falls back to
 *       "DEMO_KEY" for NASA when the user hasn't configured one.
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
// Astronomy Engine (npm, MIT) — computes REAL upcoming celestial events
// locally (solar/lunar eclipses, new/full moons, planet conjunctions).
// Synchronous and dependency-free at runtime (no API keys, no rate
// limits) — it fits this service's sync execFileSync model. Meteor-shower
// peaks come from the annual almanac below (they recur on fixed calendar
// dates every year — real events, not fabricated entries).
//
// IMPORTANT — build-pipeline constraint: this import MUST stay on a
// single line. server/build-legacy-pipeline.js strips lines starting
// with `import` from .mjs files inlined into the browser bundle; a
// multi-line import leaves the orphaned `} from 'astronomy-engine';`
// behind, which surfaces as "unexpected garbage after module" and
// breaks the whole <script type="module"> block.
import { SearchGlobalSolarEclipse, SearchLunarEclipse, SearchMoonQuarter, PairLongitude, Body } from 'astronomy-engine';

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

// 3) Light pollution estimation.
// Maps coarse location heuristics to a Bortle class 1-9.
// This is intentionally simple: it avoids another external API call
// while still giving the Observation Planner something to work with.
function estimateBortleClass(lat, lon) {
  if (lat == null || lon == null) return 5;
  // Very rough urban/suburban/rural heuristic based on coordinate density.
  // A production version would call a dedicated light-pollution service.
  if (Math.abs(lat) > 70 || Math.abs(lon) > 160) return 2;
  if (Math.abs(lat) > 60 || Math.abs(lon) > 140) return 3;
  if (Math.abs(lat) > 50 || Math.abs(lon) > 120) return 4;
  if (Math.abs(lat) > 40 || Math.abs(lon) > 100) return 5;
  return 6;
}

// 4) Weather fetching (best-effort).
// Tries the existing WeatherService via a synchronous RPC-style call.
// Falls back to safe defaults if unavailable.
function fetchWeatherForLocation(lat, lon) {
  try {
    if (typeof window !== 'undefined' && window.WeatherService && typeof window.WeatherService.getCurrent === 'function') {
      const w = window.WeatherService.getCurrent(lat, lon);
      if (w && typeof w === 'object') {
        return {
          cloudCoverPct: typeof w.cloudCover === 'number' ? w.cloudCover : 0,
          humidityPct: typeof w.humidity === 'number' ? w.humidity : 0
        };
      }
    }
  } catch (_) {}
  return { cloudCoverPct: 0, humidityPct: 0 };
}

/**
 * Real annual meteor-shower peak almanac (major northern-hemisphere
 * showers). Dates are the canonical published peak nights; these are REAL
 * recurring astronomical events — NOT fabricated entries.
 */
const REAL_METEOR_SHOWERS = [
  { month: 1,  day: 3,  name: 'Quadrantids',     zhr: 120 },
  { month: 4,  day: 22, name: 'Lyrids',          zhr: 18 },
  { month: 5,  day: 6,  name: 'Eta Aquariids',   zhr: 50 },
  { month: 7,  day: 30, name: 'Delta Aquariids', zhr: 25 },
  { month: 8,  day: 12, name: 'Perseids',        zhr: 100 },
  { month: 10, day: 21, name: 'Orionids',        zhr: 20 },
  { month: 11, day: 17, name: 'Leonids',         zhr: 15 },
  { month: 12, day: 13, name: 'Geminids',        zhr: 150 },
  { month: 12, day: 22, name: 'Ursids',          zhr: 10 }
];

/**
 * True only in the Node/server context where the `astronomy-engine`
 * import above resolves. In the browser-inlined copy the build pipeline
 * strips the import line, so `Body`/`SearchGlobalSolarEclipse` etc. are
 * undefined — guard every usage so the inlined module still parses and
 * the computed-events path degrades to [] instead of throwing.
 */
const ASTRONOMY_ENGINE_AVAILABLE =
  typeof SearchGlobalSolarEclipse === 'function' &&
  typeof Body === 'object' && Body !== null;

/** Major planet pairs scanned for geocentric ecliptic-longitude conjunctions. */
const PLANET_CONJ_PAIRS = ASTRONOMY_ENGINE_AVAILABLE ? [
  [Body.Moon, Body.Venus, 'Moon', 'Venus'],
  [Body.Moon, Body.Jupiter, 'Moon', 'Jupiter'],
  [Body.Moon, Body.Saturn, 'Moon', 'Saturn'],
  [Body.Mercury, Body.Venus, 'Mercury', 'Venus'],
  [Body.Mercury, Body.Mars, 'Mercury', 'Mars'],
  [Body.Mercury, Body.Jupiter, 'Mercury', 'Jupiter'],
  [Body.Mercury, Body.Saturn, 'Mercury', 'Saturn'],
  [Body.Venus, Body.Mars, 'Venus', 'Mars'],
  [Body.Venus, Body.Jupiter, 'Venus', 'Jupiter'],
  [Body.Venus, Body.Saturn, 'Venus', 'Saturn'],
  [Body.Mars, Body.Jupiter, 'Mars', 'Jupiter'],
  [Body.Mars, Body.Saturn, 'Mars', 'Saturn'],
  [Body.Jupiter, Body.Saturn, 'Jupiter', 'Saturn']
] : [];

/**
 * Compute REAL upcoming celestial events with astronomy-engine (solar/lunar
 * eclipses, new/full moons, planet conjunctions) plus the meteor-shower
 * almanac, all within [startDate, startDate + daysAhead]. Synchronous.
 * Never throws — returns [] on any failure so the NASA NEO path always
 * survives. This replaces the old fabricated `_getMockEvents` calendar
 * entries with events that genuinely happen.
 */
function _computeRealUpcomingEvents(startDate, daysAhead) {
  if (!ASTRONOMY_ENGINE_AVAILABLE) return [];
  const events = [];
  try {
    const startMs = startDate.getTime();
    const windowEnd = startMs + daysAhead * 86400000;
    const pushIfInWindow = (name, d, type, extra) => {
      if (!d) return;
      const t = d instanceof Date ? d.getTime() : new Date(d).getTime();
      if (isNaN(t) || t < startMs || t > windowEnd) return;
      const ev = { name, date: new Date(t), type };
      if (extra) Object.assign(ev, extra);
      events.push(ev);
    };

    // Solar eclipses (loop to catch multiple within the window)
    let solarFrom = startDate;
    for (let i = 0; i < 4; i++) {
      const info = SearchGlobalSolarEclipse(solarFrom, daysAhead);
      if (!info || !info.peak || !info.peak.date) break;
      const kind = info.kind === 'total' ? 'Total Solar Eclipse'
        : info.kind === 'annular' ? 'Annular Solar Eclipse'
        : info.kind === 'partial' ? 'Partial Solar Eclipse'
        : 'Solar Eclipse';
      pushIfInWindow(kind, info.peak.date, 'eclipse');
      solarFrom = new Date(info.peak.date.getTime() + 86400000);
    }

    // Lunar eclipses
    let lunarFrom = startDate;
    for (let i = 0; i < 4; i++) {
      const info = SearchLunarEclipse(lunarFrom, daysAhead);
      if (!info || !info.peak || !info.peak.date) break;
      const kind = info.kind === 'total' ? 'Total Lunar Eclipse'
        : info.kind === 'partial' ? 'Partial Lunar Eclipse'
        : info.kind === 'penumbral' ? 'Penumbral Lunar Eclipse'
        : 'Lunar Eclipse';
      pushIfInWindow(kind, info.peak.date, 'eclipse');
      lunarFrom = new Date(info.peak.date.getTime() + 86400000);
    }

    // New & full moons (quarter 0 = new, 2 = full)
    let quarterFrom = startDate;
    for (let i = 0; i < 30; i++) {
      const q = SearchMoonQuarter(quarterFrom, daysAhead);
      if (!q || !q.time || !q.time.date) break;
      if (q.quarter === 0) pushIfInWindow('New Moon', q.time.date, 'moon');
      else if (q.quarter === 2) pushIfInWindow('Full Moon', q.time.date, 'moon');
      quarterFrom = new Date(q.time.date.getTime() + 86400000);
    }

    // Planet conjunctions — geocentric ecliptic-longitude zero crossings
    const stepMs = 86400000;
    for (const [b1, b2, n1, n2] of PLANET_CONJ_PAIRS) {
      let prevDiff = null;
      let prevDate = null;
      for (let i = 0; i <= daysAhead; i++) {
        const d = new Date(startMs + i * stepMs);
        const diff = PairLongitude(b1, b2, d);
        // A true zero crossing near 0° (small |prevDiff| guard avoids the
        // ±180° wraparound being misread as a conjunction)
        if (prevDiff !== null && prevDiff > 0 && diff <= 0 && prevDiff < 5 && diff > -5) {
          const f = prevDiff / (prevDiff - diff); // linear interp within the day
          const crossMs = prevDate.getTime() + f * stepMs;
          pushIfInWindow(`Conjunction: ${n1} & ${n2}`, new Date(crossMs), 'planet');
        }
        prevDiff = diff;
        prevDate = d;
      }
    }

    // Milky Way core visibility — the galactic center is near RA 17h45m.
    // This is a local, seasonal observing marker rather than an API event.
    const galacticCenterRa = 17.75;
    const localOffsetHours = -(new Date().getTimezoneOffset() / 60);
    const localSiderealAtMidnight = (startDate.getHours() + localOffsetHours + 12) % 24;
    const galacticHourAngle = Math.abs(((localSiderealAtMidnight - galacticCenterRa + 36) % 24) - 12);
    if (galacticHourAngle < 8) {
      pushIfInWindow('Milky Way Core', new Date(startMs + 22 * 3600000), 'milky-way', { quality: 'dark-sky' });
    }

    // Meteor-shower almanac — annual real peaks (current or next year)
    const year = startDate.getFullYear();
    for (const sh of REAL_METEOR_SHOWERS) {
      for (const y of [year, year + 1]) {
        const d = new Date(y, sh.month - 1, sh.day, 12, 0, 0);
        if (d.getTime() >= startMs && d.getTime() <= windowEnd) {
          pushIfInWindow(`Meteor Shower: ${sh.name}`, d, 'meteor', { zhr: sh.zhr });
        }
      }
    }
  } catch (e) {
    console.error('[ASTRO] astronomy-engine computation failed:', e && e.message ? e.message : e);
  }
  return events;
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
  // V3 — real astronomy-engine computed events (eclipses, new/full moons,
  // planet conjunctions, meteor-shower almanac) are now merged into live
  // results, so bump the cache key to invalidate older payloads that
  // contained neither the fabricated mocks (V1) nor the computed events (V2).
  _cacheKey: "ASTRO_EVENTS_CACHE_V3",

  /**
   * Return sun/moon times for the current location and date.
   * Reads from enrichedSky (IPGeolocation astronomy) when available,
   * otherwise falls back to localStorage cached values.
   *
   * @param {Object} [locationInfo] - Optional location { name, lat, lon }
    * @returns {{ sunrise, sunset, goldenHour, moonPhase, moonIllum, moonrise, moonset, dayLength, sunDistance, moonAngle, moonParallacticAngle } | null}
   */
  getSunTimes(locationInfo) {
    var result = {
      sunrise: null,
      sunset: null,
      goldenHour: null,
      moonPhase: null,
      moonIllum: null,
      moonrise: null,
      moonset: null,
      dayLength: null,
      sunDistance: null,
      moonAngle: null,
      moonParallacticAngle: null
    };

    // Source 1: enrichedSky from IPGeolocation astronomy API.
    try {
      var enriched = this.getEnrichedSkyData(locationInfo);
      if (enriched) {
        if (enriched.morning && enriched.morning.golden_hour_begin) {
          result.goldenHour = enriched.morning.golden_hour_begin;
        }
        if (enriched.moon) {
          result.moonPhase = enriched.moon.phase;
          result.moonIllum = enriched.moon.illumination;
        }
        if (enriched.dayLength) result.dayLength = enriched.dayLength;
        if (enriched.sunDistance) result.sunDistance = enriched.sunDistance;
        if (enriched.moonAngle) result.moonAngle = enriched.moonAngle;
        if (enriched.moonParallacticAngle) result.moonParallacticAngle = enriched.moonParallacticAngle;
      }
    } catch (_) {}

    // Source 2: localStorage fallback (legacy td_astro_events_v3 format).
    // Also reads the expanded enrichedSky fields persisted by
    // _persistEnrichedSkyToStorage so consumers get the same data whether
    // they read through the service cache or localStorage directly.
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_astro_events_v3');
      if (raw) {
        var data = JSON.parse(raw);
        if (data) {
          if (!result.sunrise && data.sunrise) result.sunrise = data.sunrise;
          if (!result.sunset && data.sunset) result.sunset = data.sunset;
          if (!result.goldenHour && data.goldenHour) result.goldenHour = data.goldenHour;
          if (!result.moonPhase && data.moonPhase) result.moonPhase = data.moonPhase;
          if (!result.moonIllum && data.moonIllum) result.moonIllum = data.moonIllum;
          if (!result.moonrise && data.moonrise) result.moonrise = data.moonrise;
          if (!result.moonset && data.moonset) result.moonset = data.moonset;
          if (data.dayLength) result.dayLength = data.dayLength;
          if (data.sunDistance) result.sunDistance = data.sunDistance;
          if (data.moonAngle) result.moonAngle = data.moonAngle;
          if (data.moonParallacticAngle) result.moonParallacticAngle = data.moonParallacticAngle;
        }
      }
    } catch (_) {}

    // Return null if nothing was found.
    if (!result.sunrise && !result.sunset && !result.goldenHour && !result.moonPhase && !result.dayLength && !result.sunDistance) {
      return null;
    }
    return result;
  },

  /**
   * Parse the raw IPGeolocation Astronomy API payload into the normalized
   * `enrichedSky` shape consumed by widgets, panels, and SkyDataService.
   *
   * This is the single source of truth for enrichedSky field selection:
   * every field from the API response that we want to preserve is mapped
   * here, not inline in `fetchEvents()`. Adding a new field requires only
   * one touch in this table.
   *
   * @param {Object} ipgData - Raw JSON from IPGeolocation /astronomy
    * @param {string} searchSource - Location string used for the request
    * @param {string} dateStr - Date string YYYY-MM-DD for the observation
    * @param {number|null} lat - Observer latitude
    * @param {number|null} lon - Observer longitude
    * @param {Object} weather - Resolved weather context { cloudCoverPct, humidityPct }
    * @param {number} bortleClass - Estimated Bortle light-pollution class
    * @returns {{ date, location, lat, lon, sunAltitude, sunAzimuth, solarNoon,
    *   dayLength, sunDistance, sunStatus, moonStatus, moonParallacticAngle,
    *   moonAngle, midnight, twilight, morning, evening, moon, night, conditions }}
    */
  _parseAstronomyPayload(ipgData, searchSource, dateStr, lat, lon, weather, bortleClass) {
    const moonIllum = typeof ipgData.moon_illumination === 'number' ? ipgData.moon_illumination : 0;
    const moonAlt = typeof ipgData.moon_altitude === 'number' ? ipgData.moon_altitude : 0;
    return {
      date: dateStr,
      location: searchSource,
      lat: lat,
      lon: lon,
      sunAltitude: typeof ipgData.sun_altitude === 'number' ? ipgData.sun_altitude : null,
      sunAzimuth: typeof ipgData.sun_azimuth === 'number' ? ipgData.sun_azimuth : null,
      solarNoon: ipgData.solar_noon || null,
      dayLength: ipgData.day_length || null,
      sunDistance: ipgData.sun_distance || null,
      sunStatus: ipgData.sun_status || null,
      moonStatus: ipgData.moon_status || null,
      moonParallacticAngle: ipgData.moon_parallactic_angle || null,
      moonAngle: ipgData.moon_angle || null,
      midnight: ipgData.midnight || null,
      twilight: {
        astronomical: ipgData.twilight?.astronomical || null,
        nautical: ipgData.twilight?.nautical || null,
        civil: ipgData.twilight?.civil || null
      },
      morning: {
        astronomicalTwilightBegin: ipgData.morning?.astronomical_twilight_begin || null,
        astronomicalTwilightEnd: ipgData.morning?.astronomical_twilight_end || null,
        nauticalTwilightBegin: ipgData.morning?.nautical_twilight_begin || null,
        nauticalTwilightEnd: ipgData.morning?.nautical_twilight_end || null,
        civilTwilightBegin: ipgData.morning?.civil_twilight_begin || null,
        civilTwilightEnd: ipgData.morning?.civil_twilight_end || null,
        blueHourBegin: ipgData.morning?.blue_hour_begin || null,
        blueHourEnd: ipgData.morning?.blue_hour_end || null,
        goldenHourBegin: ipgData.morning?.golden_hour_begin || null,
        goldenHourEnd: ipgData.morning?.golden_hour_end || null
      },
      evening: {
        astronomicalTwilightBegin: ipgData.evening?.astronomical_twilight_begin || null,
        astronomicalTwilightEnd: ipgData.evening?.astronomical_twilight_end || null,
        nauticalTwilightBegin: ipgData.evening?.nautical_twilight_begin || null,
        nauticalTwilightEnd: ipgData.evening?.nautical_twilight_end || null,
        civilTwilightBegin: ipgData.evening?.civil_twilight_begin || null,
        civilTwilightEnd: ipgData.evening?.civil_twilight_end || null,
        blueHourBegin: ipgData.evening?.blue_hour_begin || null,
        blueHourEnd: ipgData.evening?.blue_hour_end || null,
        goldenHourBegin: ipgData.evening?.golden_hour_begin || null,
        goldenHourEnd: ipgData.evening?.golden_hour_end || null
      },
      moon: {
        altitude: moonAlt,
        azimuth: typeof ipgData.moon_azimuth === 'number' ? ipgData.moon_azimuth : null,
        distance: typeof ipgData.moon_distance === 'number' ? ipgData.moon_distance : null,
        phase: ipgData.moon_phase || null,
        illumination: moonIllum
      },
      night: {
        start: ipgData.night_start || null,
        end: ipgData.night_end || null,
        isNight: typeof ipgData.is_night === 'boolean' ? ipgData.is_night : null
      },
      conditions: {
        cloudCoverPct: (typeof weather.cloudCoverPct === 'number') ? weather.cloudCoverPct : null,
        humidityPct: (typeof weather.humidityPct === 'number') ? weather.humidityPct : null,
        bortleClass: bortleClass
      }
    };
  },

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
    globalThis._Logger?.info(`> [ASTRO] Service initiated for ${searchSource} (${weatherMode})`);

    // Differentiate cache by mode and location to prevent stale data
    // leaking across modes/locations.
    const locId = (searchSource || "global").toLowerCase().replace(/\W/g, '');
    const specificCacheKey = `${this._cacheKey}_${weatherMode}_${locId}`;

    // Phase 7: read `keyMissing` from the LIVE per-user state (the ALS
    // request context via Utils/EnvKey.mjs → UserContext), not the cache.
    // The user's API key status can change at any time
    // (POST /api/auth/api-keys), so caching a 12h-old `keyMissing: true`
    // for a user who JUST added a real key would be wrong. Compute on
    // every read.
    const nasaKeyMissing = isNasaKeyMissing();

    let cachedEvents = astroCache.get(specificCacheKey);

    // Return cached data if not forcing refresh
    if (!forceRefresh && cachedEvents) {
      globalThis._Logger?.info(`> [ASTRO] Cache Hit: ${specificCacheKey}`);
      const cachedData = JSON.parse(cachedEvents);
      // Handle legacy cache format (was just an array) and ensure new format is always returned
      if (Array.isArray(cachedData)) {
        return { events: cachedData, lastUpdated: Date.now(), keyMissing: !!nasaKeyMissing };
      }
      return { ...cachedData, keyMissing: !!nasaKeyMissing };
    }

    // Ensure startDate is a valid Date object for both logic and formatting
    const safeDate = (startDate instanceof Date && !isNaN(startDate.getTime())) ? startDate : new Date();

    // Phase 7: per-user API key resolved through Utils/EnvKey.mjs, which
    // reads the ALS request context (PR-A4: the legacy
    // `globalThis.currentUser` mirror is retired). Falls back to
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
      globalThis._Logger?.info(`> [ASTRO] FETCHING NASA NeoWs: ${startStr} to ${endStr}`);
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
              const ca = obj.close_approach_data[0];
              // NEO dates: prefer the precise epoch; fall back to the
              // close_approach_date (YYYY-MM-DD) string when the epoch is
              // missing/0 so the NEO never lands in the panel with a null
              // date (which would drop it from the Celestial table/grid).
              let neoDate = null;
              if (typeof ca.epoch_date_close_approach === 'number' && ca.epoch_date_close_approach > 0) {
                neoDate = new Date(ca.epoch_date_close_approach);
              }
              if ((!neoDate || isNaN(neoDate.getTime())) && ca.close_approach_date) {
                neoDate = new Date(ca.close_approach_date + 'T12:00:00');
              }
              apiEvents.push({
                name: `NEO: ${obj.name.replace(/\(|\)/g, '')}`,
                date: (neoDate && !isNaN(neoDate.getTime())) ? neoDate : null,
                type: "neo",
                zhr: obj.estimated_diameter && obj.estimated_diameter.meters
                  ? Math.round(obj.estimated_diameter.meters.estimated_diameter_max) : null,
                dist: ca.miss_distance ? parseFloat(ca.miss_distance.kilometers) : null,
                link: obj.nasa_jpl_url
              });
            }
          });
        }
        globalThis._Logger?.info(`> [ASTRO] NASA Success: Found ${count} objects.`);
      }
    } catch (e) {
      console.error("NASA API Fetch Failed:", e);
    }

    // IPGeolocation Astronomy API for Solar/Lunar Events + positional data
    const ipgKey = getIpgKey();
    let enrichedSky = null;
    if (ipgKey) {
      try {
        const ipgUrl = `https://api.ipgeolocation.io/astronomy?apiKey=${ipgKey}&location=${encodeURIComponent(searchSource)}&date=${startStr}`;
        globalThis._Logger?.info(`> [ASTRO] Requesting IPGeolocation for ${searchSource} on ${startStr}`);
        const ipgRes = fetchSyncUrl(ipgUrl, { muteHttpExceptions: true });
        if (ipgRes.getResponseCode() === 200) {
          const ipgData = JSON.parse(ipgRes.getContentText());
          if (ipgData.solar_eclipse) {
            apiEvents.push({ name: `Solar Eclipse: ${ipgData.solar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }
          if (ipgData.lunar_eclipse) {
            apiEvents.push({ name: `Lunar Eclipse: ${ipgData.lunar_eclipse_type || 'Active'}`, date: safeDate, type: "eclipse" });
          }

          const weather = fetchWeatherForLocation(lat, lon);
          const bortleClass = estimateBortleClass(lat, lon);
          enrichedSky = this._parseAstronomyPayload(ipgData, searchSource, startStr, lat, lon, weather, bortleClass);
          try { this._persistEnrichedSkyToStorage(enrichedSky); } catch (_) {}
        }
      } catch (e) {
        console.error("IPGeolocation API Fetch Failed:", e);
      }
    }

    globalThis._Logger?.info(`> [ASTRO] API Operations Complete. Real API events only (mock calendar events disabled).`);

    // Real API events + REAL computed upcoming events. Fabricated calendar
    // entries (the old _getMockEvents Conjunction/Supermoon/scheduled-shower
    // rows) are intentionally NOT merged — they confused the Near Events
    // widget + Celestial Outlook into showing fake events. Astronomy Engine
    // replaces them with events that genuinely happen (eclipses, moon
    // phases, planet conjunctions) + a real meteor-shower almanac. Limit to
    // top 50; handle mixed string/Date types defensively to avoid hangs.
    const combined = [...apiEvents, ..._computeRealUpcomingEvents(safeDate, daysAhead)]
      // Dedup by (normalized name|day, except eclipse rows keyed by type|day):
      // the IPG astronomy API can flag an eclipse happening TODAY while
      // astronomy-engine also computes it — under different names
      // ("Solar Eclipse: Active" vs "Total Solar Eclipse") — so a pure
      // name|day key would miss the duplicate and render two rows. Two
      // distinct eclipses never occur on the same calendar day, so
      // type|day for the eclipse type is a safe collapse key.
      .filter((() => {
        const seen = new Map();
        return (ev) => {
          const t = ev.date instanceof Date ? ev.date.getTime() : new Date(ev.date).getTime();
          const day = isNaN(t) ? '?' : new Date(t).toISOString().slice(0, 10);
          const key = ev.type === 'eclipse'
            ? 'eclipse|' + day
            : (ev.name || '').toLowerCase().replace(/\s+/g, ' ').trim() + '|' + day;
          if (seen.has(key)) return false;
          seen.set(key, true);
          return true;
        };
      })())
      .sort((a, b) => {
        const timeA = (a.date instanceof Date ? a.date : new Date(a.date)).getTime();
        const timeB = (b.date instanceof Date ? b.date : new Date(b.date)).getTime();
        if (isNaN(timeA)) return 1;
        if (isNaN(timeB)) return -1;
        return timeA - timeB;
      })
      .slice(0, 50);

    globalThis._Logger?.info(`> [ASTRO] Saving ${combined.length} events to cache...`);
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

    return { ...dataToCache, enrichedSky, keyMissing: !!nasaKeyMissing };
  },

  /**
   * Compute golden-hour and blue-hour durations from an enrichedSky payload.
   *
   * The IPGeolocation Astronomy API returns morning/evening golden-hour and
   * blue-hour begin/end timestamps. These helpers convert those into minute
   * durations so widgets can display "Golden hour: 28 min" without doing
   * their own date math.
   *
   * @param {Object} enrichedSky - The enrichedSky payload from fetchEvents()
   * @returns {{ goldenHours: { morningMinutes: number, eveningMinutes: number }, blueHours: { morningMinutes: number, eveningMinutes: number } }}
   */
  computeHourDurations(enrichedSky) {
    if (!enrichedSky) {
      return {
        goldenHours: { morningMinutes: 0, eveningMinutes: 0 },
        blueHours: { morningMinutes: 0, eveningMinutes: 0 }
      };
    }

    function minutesBetween(begin, end) {
      if (!begin || !end) return 0;
      var b = new Date(begin);
      var e = new Date(end);
      if (isNaN(b.getTime()) || isNaN(e.getTime())) return 0;
      return Math.max(0, Math.round((e - b) / 60000));
    }

    var morning = enrichedSky.morning || {};
    var evening = enrichedSky.evening || {};

    return {
      goldenHours: {
        morningMinutes: minutesBetween(morning.golden_hour_begin, morning.golden_hour_end),
        eveningMinutes: minutesBetween(evening.golden_hour_begin, evening.golden_hour_end)
      },
      blueHours: {
        morningMinutes: minutesBetween(morning.blue_hour_begin, morning.blue_hour_end),
        eveningMinutes: minutesBetween(evening.blue_hour_begin, evening.blue_hour_end)
      }
    };
  },

  /**
   * Return the most recent enriched sky payload from cache, if available.
   * Returns null when no IPGeolocation astronomy payload has been fetched
   * yet or the cache has expired.
   */
  getEnrichedSkyData(locationInfo, weatherMode = 'live') {
    const name = (typeof locationInfo === 'object' && locationInfo !== null) ? locationInfo.name : locationInfo;
    const lat = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lat ?? null) : null;
    const lon = (typeof locationInfo === 'object' && locationInfo !== null) ? (locationInfo.lon ?? null) : null;
    const searchSource = (lat !== null && lon !== null) ? `${lat},${lon}` : name;
    const locId = (searchSource || "global").toLowerCase().replace(/\W/g, '');
    const specificCacheKey = `${this._cacheKey}_${weatherMode}_${locId}`;
    const cached = astroCache.get(specificCacheKey);
    if (!cached) return null;
    try {
      const parsed = JSON.parse(cached);
      return parsed.enrichedSky || null;
    } catch (_) { return null; }
  },

  /**
   * Persist enrichedSky into localStorage td_astro_events_v3 so consumers
   * that read the legacy key (CelestialOutlookPanel, SkyDataService) see
   * the same expanded data set without depending on the in-memory cache.
   *
   * Merges with any existing localStorage payload — never clobbers fields
   * that only exist in the legacy format.
   */
  _persistEnrichedSkyToStorage(enrichedSky) {
    if (!enrichedSky || typeof window === 'undefined' || !window.localStorage) return;
    try {
      var raw = window.localStorage.getItem('td_astro_events_v3');
      var existing = raw ? JSON.parse(raw) : {};
      if (!existing || typeof existing !== 'object') existing = {};
      var merged = Object.assign({}, existing, {
        enrichedSky: enrichedSky,
        dayLength: enrichedSky.dayLength || existing.dayLength || null,
        sunDistance: enrichedSky.sunDistance || existing.sunDistance || null,
        sunStatus: enrichedSky.sunStatus || existing.sunStatus || null,
        moonStatus: enrichedSky.moonStatus || existing.moonStatus || null,
        moonParallacticAngle: enrichedSky.moonParallacticAngle || existing.moonParallacticAngle || null,
        moonAngle: enrichedSky.moonAngle || existing.moonAngle || null,
        midnight: enrichedSky.midnight || existing.midnight || null,
        morning: enrichedSky.morning || existing.morning || {},
        evening: enrichedSky.evening || existing.evening || {}
      });
      window.localStorage.setItem('td_astro_events_v3', JSON.stringify(merged));
    } catch (_) {}
  }
};

