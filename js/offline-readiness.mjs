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
 *                             uses (OfflineMapAction.AVG_TILE_BYTES) and the
 *                             zoom window that FITS the area
 *                             (`fitZoomWindow`, shared with the coverage read
 *                             and the download itself).
 *   • fitZoomWindow(bbox)   — which zoom levels this area needs ("zoom to fit").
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

/* ── The area's zoom window: "zoom to fit" ──────────────────────────────
 *
 * WHY this exists (user report): a trip area was priced at the FIXED 12–16
 * window no matter how large it was, so a 160 km Madrid → Ciudad Real trip
 * asked for ~96,000 tiles (~1.7 GB) and the manual-trip area came back "Area
 * too large — zoom in or reduce distance" — a dead end the user could do
 * nothing about, because the area IS the trip they are planning. The window is
 * now derived from the AREA.
 *
 * The rule, in two parts:
 *   1. the whole area must fit on one small map screen (3×2 tiles) at the
 *      window's DEEPEST level — that is the area's fit level, so a long trip
 *      cannot be priced at street zoom across hundreds of km;
 *   2. from there the window takes the deepest levels that still fit inside ONE
 *      warm (the download path's own URL cap), because deeper detail is the
 *      point of an offline map and the cap is what a download can finish.
 *
 * Measured on the app's default OSM basemap: a 7.7 km walk keeps today's 12–16
 * byte for byte (~11 MB), a 30 km leg prices 10–14 (~16 MB), a 160 km trip
 * 7–12 (~11 MB) — instead of 1.7 GB and a download the card refused to offer.
 *
 * The split of responsibility matters: this function decides WHICH zoom levels
 * an area needs (policy, pure, unit-testable in Node), while
 * `mapLeaflet.countTilesForBbox` remains the authority on what those levels
 * COST (the tile math; one URL per tile since 2026-12-09, matching what the
 * warm stores). Pricing, probing and warming must all resolve their window
 * here, or the card and the download disagree.
 */
/** Never price below this — a continental context level. */
export const FIT_MIN_ZOOM = 6;
/** The deepest level any area is priced at (the historical window's top). */
export const FIT_MAX_ZOOM = 16;
/** One small map screen, in 256px tiles (768×512). */
export const FIT_SCREEN_TILES_X = 3;
export const FIT_SCREEN_TILES_Y = 2;
/** The band is as tall as the fixed window it replaces (12–16 = 5 levels), so
 *  an area that fits at walk zoom keeps exactly the window it always had. */
export const FIT_BAND_LEVELS = 4;
/** The download path's own cap (warmTilesForBbox's default `maxTiles`, in tile
 *  URLS) with a little headroom, converted to screen tiles for the app's
 *  default 3-subdomain tile hosts. The warm stores ONE URL per tile now, so the
 *  divisor no longer describes what it costs — it is kept deliberately: the
 *  priced window stays the size it has always been instead of tripling
 *  overnight, and the spare headroom is simply not spent. */
export const FIT_WARM_URL_CAP = 1800;
export const FIT_TILE_HOST_SUBDOMAINS = 3;
export const FIT_TILE_BUDGET = Math.floor(FIT_WARM_URL_CAP / FIT_TILE_HOST_SUBDOMAINS);

/** Web Mercator lat/lon → tile index at zoom z (the standard slippy-map
 *  formula). Mirrors the tile seam's own conversion so the fit is measured in
 *  the same units as the price; subdomains are deliberately NOT counted — a
 *  screen is a screen whichever host serves it. */
function _tileXY(lat, lon, z) {
  const latRad = lat * Math.PI / 180;
  const n = Math.pow(2, z);
  const x = Math.floor((lon + 180) / 360 * n);
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return { x, y };
}

/** The tile index window a bbox covers at one zoom, clamped to the world. */
function _tileSpan(bbox, z) {
  const n = Math.pow(2, z);
  const sw = _tileXY(bbox[0], bbox[1], z);
  const ne = _tileXY(bbox[2], bbox[3], z);
  const x0 = Math.max(0, Math.min(sw.x, ne.x));
  const x1 = Math.min(n - 1, Math.max(sw.x, ne.x));
  const y0 = Math.max(0, Math.min(sw.y, ne.y));
  const y1 = Math.min(n - 1, Math.max(sw.y, ne.y));
  return { x: (x1 - x0 + 1), y: (y1 - y0 + 1) };
}

/** Screen tiles the whole area covers at one zoom (no subdomains) — the unit
 *  the window policy measures in, exported so its budget is testable. */
export function tilesAtZoom(bbox, z) {
  if (!bbox || bbox.length < 4) return 0;
  const span = _tileSpan(bbox, z);
  return span.x * span.y;
}

/**
 * The zoom window an area is priced, probed and warmed at.
 *
 * Explicit `opts.minZoom` / `opts.maxZoom` always win: a caller with its own
 * contract (a route's persisted `mapCacheZoomMin/Max`) keeps it.
 *
 * @param {number[]} bbox — [south, west, north, east]
 * @param {{minZoom?:number, maxZoom?:number}} [opts]
 * @returns {{ minZoom:number, maxZoom:number, fitZoom:number }}
 */
/** Rounded area key: ~110 m grid, so a tiny pan is the same area and the
 *  same download. Testable and pure. */
export function areaSignature(bbox) {
  if (!bbox || bbox.length < 4) return '';
  const round = (v) => Math.round(Number(v) * 1000) / 1000;
  return [round(bbox[0]), round(bbox[1]), round(bbox[2]), round(bbox[3])].join(',');
}

/** Where a measured area's zoom window is remembered (~40 areas, oldest out). */
export const AREA_WINDOW_KEY = 'td_map_area_zoom';
const AREA_WINDOW_MAX = 40;

function _areaWindows() {
  try {
    const raw = globalThis.localStorage && globalThis.localStorage.getItem(AREA_WINDOW_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) { return {}; }
}

function _rememberAreaWindow(sig, win) {
  if (!sig) return;
  try {
    const all = _areaWindows();
    all[sig] = { minZoom: win.minZoom, maxZoom: win.maxZoom, fitZoom: win.fitZoom };
    const keys = Object.keys(all);
    for (let i = 0; i < keys.length - AREA_WINDOW_MAX; i++) delete all[keys[i]];
    if (globalThis.localStorage) globalThis.localStorage.setItem(AREA_WINDOW_KEY, JSON.stringify(all));
  } catch (_) { /* storage is best-effort */ }
}

/**
 * The window THIS area was measured at last time, else the fitted one.
 *
 * Without this, every new trip re-fitted the window from its own bbox: the same
 * start point asked for different zoom levels (a 1.5 km start area fits deeper
 * than a 30 km leg), and a tile is keyed z/x/y — so the places you had already
 * downloaded were re-downloaded because they were asked for at another level.
 * The window now travels with the area, so pricing, probing and warming all
 * reuse the levels the area already holds.
 */
export function windowForBbox(bbox, opts) {
  opts = opts || {};
  const explicit = (typeof opts.minZoom === 'number') || (typeof opts.maxZoom === 'number');
  if (explicit) return fitZoomWindow(bbox, opts);
  const sig = areaSignature(bbox);
  const stored = sig ? _areaWindows()[sig] : null;
  if (stored && typeof stored.minZoom === 'number' && typeof stored.maxZoom === 'number') {
    return {
      minZoom: stored.minZoom,
      maxZoom: stored.maxZoom,
      fitZoom: (typeof stored.fitZoom === 'number' ? stored.fitZoom : stored.minZoom)
    };
  }
  const win = fitZoomWindow(bbox, opts);
  _rememberAreaWindow(sig, win);
  return win;
}

export function fitZoomWindow(bbox, opts) {
  opts = opts || {};
  const fallback = { minZoom: 12, maxZoom: 16, fitZoom: 13 };
  const hasMin = typeof opts.minZoom === 'number' && isFinite(opts.minZoom);
  const hasMax = typeof opts.maxZoom === 'number' && isFinite(opts.maxZoom);
  if (hasMin || hasMax) {
    const minZoom = hasMin ? Math.round(opts.minZoom) : 12;
    const maxZoom = hasMax ? Math.round(opts.maxZoom) : 16;
    return { minZoom: Math.min(minZoom, maxZoom), maxZoom: Math.max(minZoom, maxZoom), fitZoom: minZoom };
  }
  if (!bbox || bbox.length < 4) return fallback;
  const s = Number(bbox[0]), w = Number(bbox[1]), n = Number(bbox[2]), e = Number(bbox[3]);
  if (!isFinite(s) || !isFinite(w) || !isFinite(n) || !isFinite(e)) return fallback;
  const box = [s, w, n, e];
  let fit = FIT_MIN_ZOOM;
  for (let z = FIT_MAX_ZOOM; z >= FIT_MIN_ZOOM; z--) {
    const span = _tileSpan(box, z);
    if (span.x <= FIT_SCREEN_TILES_X && span.y <= FIT_SCREEN_TILES_Y) { fit = z; break; }
  }
  // Deepen while the WHOLE window still fits in one warm, always keeping the
  // fit level itself (the deepest zoom where the whole trip is on screen) and
  // at least one level of detail above it. The area's own fit level is also the
  // shallowest level the window may include: below it every tile is one the fit
  // level already covers.
  let maxZoom = fit;
  let tiles = tilesAtZoom(box, fit);
  while (maxZoom < FIT_MAX_ZOOM) {
    const add = tilesAtZoom(box, maxZoom + 1);
    // One level of detail above the fit level is always kept; anything deeper
    // has to fit the warm budget with the rest of the window.
    if (maxZoom > fit && tiles + add > FIT_TILE_BUDGET) break;
    maxZoom += 1;
    tiles += add;
  }
  const minZoom = Math.max(FIT_MIN_ZOOM, Math.min(fit, maxZoom - FIT_BAND_LEVELS));
  return { minZoom: minZoom, maxZoom: maxZoom, fitZoom: fit };
}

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
 *
 * The WINDOW travels with the price (minZoom/maxZoom/fitZoom), because the price
 * alone cannot describe the trip: one warm is capped, so a 5 km walk (636 tiles
 * at 12–16) and a 160 km multi-destination trip (633 tiles at 7–12) both price
 * ~11 MB, and a row that only prints the size looks identical however many stops
 * the user adds (user report: "it is not taking into account if
 * multidestination"). The window is what actually moves, and it is also the
 * honest answer to "how detailed will my offline map be?". Returning it here
 * means every consumer states the window the price was measured with, instead of
 * re-deriving one.
 *
 * @returns {{ tiles:number, bytes:number, tooLarge:boolean,
 *             minZoom:number|null, maxZoom:number|null, fitZoom:number|null }}
 */
export function estimateArea(bbox, opts) {
  opts = opts || {};
  const empty = { tiles: 0, bytes: 0, tooLarge: false, minZoom: null, maxZoom: null, fitZoom: null };
  const w = _win();
  if (!bbox || !w || !w.mapLeaflet || typeof w.mapLeaflet.countTilesForBbox !== 'function') return empty;
  let tiles = 0;
  let win = null;
  try {
    win = windowForBbox(bbox, opts);
    tiles = w.mapLeaflet.countTilesForBbox(bbox, {
      tileId: opts.tileId || 'osm',
      minZoom: win.minZoom,
      maxZoom: win.maxZoom
    }) || 0;
  } catch (_) { return empty; }
  const bytes = tiles * avgTileBytes();
  return { tiles, bytes, tooLarge: bytes > (opts.tooLargeBytes || AREA_TOO_LARGE_BYTES),
    minZoom: win.minZoom, maxZoom: win.maxZoom, fitZoom: win.fitZoom };
}

/**
 * The REAL service-worker tile coverage for a trip area.
 * States: 'ready' | 'partial' | 'missing' | 'unknown' (probe unavailable).
 *
 * The counts travel with the state, deliberately: a PARTIAL answer without the
 * missing share can only quote the area's whole size as missing, which is how
 * a fully usable download reported "~11 MB missing" (user report).
 * `missingBytes` is priced with the same average tile size as the total, so the
 * two figures in one sentence are measured the same way.
 *
 * @returns {Promise<{state:string, tiles:number, bytes:number, tooLarge:boolean,
 *                    cached:number|null, missing:number|null,
 *                    missingBytes:number|null}>}
 */
export function readMapArea(bbox, opts) {
  opts = opts || {};
  const est = estimateArea(bbox, opts);
  const unknown = { cached: null, missing: null, missingBytes: null };
  const w = _win();
  if (!bbox) return Promise.resolve(Object.assign({ state: 'none', reason: 'none' }, est, unknown));
  if (!w || !w.mapLeaflet || typeof w.mapLeaflet.checkCacheCoverage !== 'function') {
    return Promise.resolve(Object.assign({ state: 'unknown', reason: 'unknown' }, est, unknown));
  }
  const win = windowForBbox(bbox, opts);
  return Promise.resolve(w.mapLeaflet.checkCacheCoverage(bbox, {
    tileId: opts.tileId || 'osm',
    minZoom: win.minZoom,
    maxZoom: win.maxZoom
  })).then(function (cov) {
    const raw = (cov && cov.state) || 'missing';
    // The coverage seam says cached/partial/missing; the card says ready/partial/
    // missing (one vocabulary for the row chip), mapped in exactly one place.
    const state = raw === 'cached' ? 'ready' : raw;
    const total = (cov && typeof cov.total === 'number' && cov.total > 0) ? cov.total : est.tiles;
    let cached = (cov && typeof cov.cached === 'number') ? cov.cached : null;

    // WHY this row asks for a download: 'new' means none of the area's tiles are
    // stored (a new place or a new route area — nothing to reuse), 'partial'
    // means some are. Measured from the cache itself, never a per-trip flag.
    const mapReason = state === 'ready' ? 'ready' : ((cached === 0) ? 'new' : 'partial');
    let missing = null;
    if (cov && Array.isArray(cov.missingUrls)) missing = cov.missingUrls.length;
    else if (cached !== null && total) missing = Math.max(0, total - cached);
    // An ANSWERED state carries its own meaning even without per-tile counts:
    // a cached area is missing nothing, and an uncached one is missing the whole
    // area. A PARTIAL read with no counts stays null — "some of it" is not a
    // number, and the caller falls back to the total rather than inventing one.
    if (missing === null && state === 'ready') missing = 0;
    if (missing === null && state === 'missing') missing = total;
    return Object.assign({ state: state, reason: mapReason, cached: cached, missing: missing,
      missingBytes: (missing === null) ? null : missing * avgTileBytes() }, est);
  }).catch(function () {
    return Object.assign({ state: 'unknown', reason: 'unknown' }, est, unknown);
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
  // 'empty' means no trip locations exist yet — not a missing download, just
  // nothing to evaluate. Short-circuit: nothing is "missing" when there is
  // nothing to cache.
  if (map.state === 'empty') {
    return { level: 'empty', missing: [], outdated: false };
  }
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
