/* js/offline-readiness.mjs — the ONE measured answer to
 * "will this trip's important info be there with no signal?".
 *
 * Why this exists: the app told the offline story in four unrelated places
 * (the Conditions card's freshness row, the Where section's cache banner, the
 * Preferences plugin capability badge, and the shell offline banner), and none
 * of them answered the question a user asks 15 minutes before leaving. Worse,
 * the Conditions card said "Cached · updated just now" for a payload that
 * survives a reload only because `AppCache` (localStorage, 6h TTL for the
 * weather RPCs) still holds it — "Cached" meant "in this tab's RAM", and the
 * age was the wall clock of the fetch, not of the data.
 *
 * This module reports FACTS, never capability flags or heuristics:
 *   • readForecast(params)  — is the forecast for THIS location on the device,
 *                             and how old is it, measured from the store entry.
 *   • readTripData()        — how many routes / saved places are local-first.
 *   • estimateArea(bbox)    — tiles + bytes for the trip's map area, priced
 *                             with the same average tile size the download CTA
 *                             uses (OfflineMapAction.AVG_TILE_BYTES).
 *   • readMapArea(bbox)     — the REAL service-worker tile coverage.
 *   • verdict({...})        — ready / partial / not-ready + exactly what is
 *                             missing, so one seam paints every surface.
 *
 * Copy never lives here: state consumers get stable state keys plus numbers and
 * resolve their own i18n strings (AGENTS §5.5).
 *
 * ESM, but browser-stateful (reads window.AppCache / window.mapLeaflet), so it
 * is import-safe in Node tests that install a fake window.
 */

/** RPC method whose cached entry IS the device copy of the trip's forecast.
 *  `cachedRpc` persists it in `AppCache` (localStorage) under the declared
 *  policy TTL, so a reload with no signal rehydrates instead of blanking. */
export const FORECAST_METHOD = 'getCurrentWeather';

/** The trip's days[] ride the sibling method — also policy-persisted. */
export const FORECAST_DAYS_METHOD = 'getWeatherForecast';

/** A forecast older than this is called OUTDATED (not merely saved). Matches
 *  `tdEnvFreshState`'s stale window and the designer's own fetch throttle, so
 *  the card can never disagree with the Conditions card. */
export const FORECAST_OUTDATED_MS = 5 * 60 * 60 * 1000;

/** Average tile size for the area estimate. Mirrors OfflineMapAction's
 *  AVG_TILE_BYTES (read from the bridge when present) so the readiness card
 *  prices an area exactly like the download CTA beside it. */
export const FALLBACK_TILE_BYTES = 18 * 1024;

/** Area download beyond this is refused by the warm path, so the card reports
 *  it as "too large" instead of offering an action that will bounce. */
export const AREA_TOO_LARGE_BYTES = 200 * 1024 * 1024;

/** Keys the counts read. `td_poi_places` is PoiStore's own cache key. */
export const ROUTES_KEY = 'td_saved_routes';
export const POIS_KEY = 'td_poi_places';

function _win() {
  return (typeof window !== 'undefined' && window) ? window : null;
}

/** Read a JSON-ish key through the versioned storage helper when it is loaded,
 *  falling back to the flat key (the helper's own compatibility contract). */
function _readOwned(key) {
  const w = _win();
  if (!w) return null;
  try {
    if (w.TripDialedStorage && typeof w.TripDialedStorage.get === 'function') {
      const v = w.TripDialedStorage.get(key);
      if (v !== null && v !== undefined) return v;
    }
  } catch (_) { /* fall through to the raw key */ }
  try {
    const raw = w.localStorage ? w.localStorage.getItem(key) : null;
    if (raw === null || raw === undefined) return null;
    try { return JSON.parse(raw); } catch (_) { return raw; }
  } catch (_) { return null; }
}

function _count(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'object') return Object.keys(value).length;
  return 0;
}

/**
 * The forecast entry for a location, measured from the STORE (not the fetch).
 *
 * @param {object|string} params — the same location payload the designer sends
 *   to the weather RPC; the cache key is built from it.
 * @param {object} [opts] — { now, method }
 * @returns {{ state:'saved'|'outdated'|'none', ts:number|null,
 *             ageMs:number|null, ttlMs:number|null, data:* }}
 */
export function readForecast(params, opts) {
  opts = opts || {};
  const method = opts.method || FORECAST_METHOD;
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const none = { state: 'none', ts: null, ageMs: null, ttlMs: null, data: null };
  const w = _win();
  if (!w || !params || !w.AppCache || typeof w.AppCache.peek !== 'function') return none;
  let entry = null;
  try { entry = w.AppCache.peek(method, params); } catch (_) { entry = null; }
  if (!entry || typeof entry.ts !== 'number') return none;
  const ttlMs = (typeof entry.ttl === 'number' && entry.ttl > 0) ? entry.ttl * 1000 : null;
  const ageMs = Math.max(0, now - entry.ts);
  const expired = ttlMs !== null && ageMs > ttlMs;
  const outdated = expired || ageMs > FORECAST_OUTDATED_MS;
  return {
    state: outdated ? 'outdated' : 'saved',
    ts: entry.ts,
    ageMs,
    ttlMs,
    data: entry.data
  };
}

/**
 * Local-first trip data — the part that is offline BY CONSTRUCTION. Counts only;
 * the state is 'saved' whenever the trip has any of it, so a brand-new trip
 * does not read as "unavailable".
 */
export function readTripData(opts) {
  opts = opts || {};
  const routes = _count(_readOwned(opts.routesKey || ROUTES_KEY));
  const pois = _count(_readOwned(opts.poisKey || POIS_KEY));
  return { routes, pois, saved: (routes + pois) > 0 };
}

/**
 * The timestamp a forecast payload should be READ as.
 *
 * `_fetchedAt` is the wall clock of the fetch — but a cache hit and the
 * offline fallback resolve through the same handler, so that stamp made a
 * store-served payload read "Updated just now". `_storeTs` is the device
 * copy's own store time, written whenever a payload came from the store; it
 * wins whenever it is present.
 *
 * @returns {number|null}
 */
export function fetchStamp(wx) {
  if (!wx || typeof wx !== 'object') return null;
  if (typeof wx._storeTs === 'number') return wx._storeTs;
  if (typeof wx._fetchedAt === 'number') return wx._fetchedAt;
  return null;
}

/** Average tile size, single-sourced from the download CTA when it is loaded. */
export function avgTileBytes() {
  const w = _win();
  const v = w && w.OfflineMapAction ? w.OfflineMapAction.AVG_TILE_BYTES : null;
  return (typeof v === 'number' && v > 0) ? v : FALLBACK_TILE_BYTES;
}

/**
 * Price a trip area: tiles for the shared zoom window × the average tile size.
 * @returns {{ tiles:number, bytes:number, tooLarge:boolean }}
 */
export function estimateArea(bbox, opts) {
  opts = opts || {};
  const empty = { tiles: 0, bytes: 0, tooLarge: false };
  const w = _win();
  if (!bbox || !w || !w.mapLeaflet || typeof w.mapLeaflet.countTilesForBbox !== 'function') return empty;
  let tiles = 0;
  try {
    tiles = w.mapLeaflet.countTilesForBbox(bbox, {
      tileId: opts.tileId || 'osm',
      minZoom: opts.minZoom != null ? opts.minZoom : 12,
      maxZoom: opts.maxZoom != null ? opts.maxZoom : 16
    }) || 0;
  } catch (_) { return empty; }
  const bytes = tiles * avgTileBytes();
  return { tiles, bytes, tooLarge: bytes > (opts.tooLargeBytes || AREA_TOO_LARGE_BYTES) };
}

/**
 * The REAL service-worker tile coverage for a trip area.
 * States: 'ready' | 'partial' | 'missing' | 'unknown' (probe unavailable).
 * @returns {Promise<{state:string, tiles:number, bytes:number, tooLarge:boolean}>}
 */
export function readMapArea(bbox, opts) {
  opts = opts || {};
  const est = estimateArea(bbox, opts);
  const w = _win();
  if (!bbox) return Promise.resolve(Object.assign({ state: 'none' }, est));
  if (!w || !w.mapLeaflet || typeof w.mapLeaflet.checkCacheCoverage !== 'function') {
    return Promise.resolve(Object.assign({ state: 'unknown' }, est));
  }
  return Promise.resolve(w.mapLeaflet.checkCacheCoverage(bbox, {
    tileId: opts.tileId || 'osm',
    minZoom: opts.minZoom != null ? opts.minZoom : 12,
    maxZoom: opts.maxZoom != null ? opts.maxZoom : 16
  })).then(function (cov) {
    const raw = (cov && cov.state) || 'missing';
    // The coverage seam says cached/partial/missing; the card says ready/partial/
    // missing (one vocabulary for the row chip), mapped in exactly one place.
    const state = raw === 'cached' ? 'ready' : raw;
    return Object.assign({ state: state }, est);
  }).catch(function () {
    return Object.assign({ state: 'unknown' }, est);
  });
}

/**
 * The single verdict. `missing` names the rows that are NOT safe to lose the
 * signal: 'forecast' when it is absent, 'forecastStale' when it is only old,
 * 'map' when the tiles are not all there.
 *
 * @returns {{ level:'ready'|'partial'|'none', missing:string[], outdated:boolean }}
 */
export function verdict(input) {
  input = input || {};
  const forecast = input.forecast || { state: 'none' };
  const map = input.map || { state: 'unknown' };
  const missing = [];
  const outdated = forecast.state === 'outdated';
  if (forecast.state === 'none') missing.push('forecast');
  else if (outdated) missing.push('forecastStale');
  if (map.state === 'missing' || map.state === 'unknown' || map.state === 'none') missing.push('map');
  else if (map.state === 'partial') missing.push('mapPartial');
  const noForecast = forecast.state === 'none';
  // 'none' means the trip is missing its WEATHER — the one thing that cannot
  // be reconstructed on the trail — and nothing else is ready either. A stale
  // (but present) forecast never lands there: you can leave, it is just old,
  // which is what 'partial' says.
  const level = noForecast
    ? (missing.length >= 2 ? 'none' : 'partial')
    : (missing.length ? 'partial' : 'ready');
  return { level: level, missing: missing, outdated: outdated };
}

/**
 * Human size for an area estimate — the ONE formatter the readiness card and
 * the download CTA's notice both use, so the two can never print a different
 * number for the same area (they used to round differently: "~3.0 MB" beside
 * "~3 MB"). Always approximate; callers add the "~" semantics via the label.
 * @returns {string} '' for a non-positive/absent size.
 */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '';
  const kb = bytes / 1024;
  if (kb < 1024) return '~' + Math.max(1, Math.round(kb)) + ' KB';
  return '~' + Math.round(kb / 1024) + ' MB';
}

/**
 * Split an age into a number + a unit KEY (never copy): the caller maps
 * 'now' | 'min' | 'h' to its own i18n strings.
 * @returns {{ n:number, unit:'now'|'min'|'h' }}
 */
export function ageParts(ageMs, opts) {
  opts = opts || {};
  const nowMs = opts.nowThresholdMs != null ? opts.nowThresholdMs : 60000;
  const minMs = opts.hourThresholdMs != null ? opts.hourThresholdMs : 3600000;
  if (typeof ageMs !== 'number' || !isFinite(ageMs) || ageMs < nowMs) return { n: 0, unit: 'now' };
  if (ageMs < minMs) return { n: Math.floor(ageMs / 60000), unit: 'min' };
  return { n: Math.floor(ageMs / 3600000), unit: 'h' };
}
