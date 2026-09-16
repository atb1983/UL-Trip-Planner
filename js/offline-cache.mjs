/**
 * js/offline-cache.mjs — Offline cache classifier (PR-TF.2, slice 1).
 * =========================================================================
 * Pure, unit-tested decision logic for the app-shell + tile service worker
 * (`src/sw.js`, which imports this module — module worker). Kept separate
 * from the worker so the strategy is testable in plain Node.
 *
 * Policy (security-first, AGENTS §3):
 *   - NEVER cache API responses (/api/* — auth/session/user data). API
 *     requests pass through untouched (network-only).
 *   - Tiles: cache-first + background fill. Tile URLs are content-hashed by
 *     zoom/coord — safe to serve from cache immediately; a failed network
 *     never blocks the map. Tile responses are VERIFIED as real images
 *     (CORS re-fetch + image/* content-type) before being stored — HTML
 *     error/rate-limit pages from a tile server are never cached, so a
 *     poisoned tile can't be served back to an <img> (OpaqueResponseBlocking).
 *     The verified body is then REBUILT as a `new Response()` (type 'default')
 *     and stored in that shape: a tile request is a no-cors <img>, and a `cors`
 *     response may not answer one — the browser fails the request and reports
 *     it as "A ServiceWorker intercepted the request and encountered an
 *     unexpected error". A non-image answer is returned as a body-less status
 *     (502, or the upstream error) instead of handing an HTML body to an
 *     image request. Cache failures (quota, unusable storage) degrade to the
 *     network — a strategy must never reject its respondWith.
 *   - Static assets (same-origin /js, /styles, /vendor, /fragments, /assets
 *     + css/js/mjs/svg/png/woff2): stale-while-revalidate — fresh first,
 *     cached copy as fallback.
 *   - Shell navigation: network-first, fall back to the cached shell so a
 *     reload offline still boots the app.
 *   - Cross-origin non-tile requests and non-GET requests: never touched.
 *
 * Exposed as ESM named exports AND `window.OfflineCache` (classic bridge for
 * tests/devtools; the worker uses the ESM import).
 */

'use strict';

// Cache versioning — single source of truth shared with the service worker
// (src/sw.js imports this module). Bump CACHE_VERSION to invalidate old
// caches on the SW's activate sweep. Exposed to page context through the
// window.OfflineCache bridge so warm/check helpers can open the real tile
// cache by name (offline-map proposal §0.4).
var CACHE_VERSION = '2026-09-15';    // bump: tile entries are now stored as REBUILT,
                                      // verified image responses (type 'default') — the
                                      // previous shape could not answer a no-cors <img>
                                      // request, so the activate sweep purges every cache
                                      // written before the sw.js fix. (Prior bump: gear
                                      // exporter — js/gear-exporter.mjs + panel.gear.export.*
                                      // — was served stale by the SW; purge old statics.)
var TILE_CACHE = 'td-tiles-' + CACHE_VERSION;

// Tile hosts (mirrors src/utils/Config.mjs base layers + the Open-Meteo rain
// overlay's S3 endpoint). Host-only matching; path suffix is a hint, not a
// gate — a tile host serving a non-tile path is still safe to cache-first
// (it's a public, content-addressed image surface).
var TILE_HOST_PATTERNS = [
  /(^|\.)tile\.openstreetmap\.org$/i,
  /(^|\.)tile\.opentopomap\.org$/i,
  /^server\.arcgisonline\.com$/i,
  /(^|\.)openmeteo\.s3\.amazonaws\.com$/i,
  /(^|\.)tilecache\.rainviewer\.com$/i
];

var STATIC_PATH_PREFIXES = [
  '/js/', '/styles/', '/vendor/', '/fragments/', '/assets/', '/img/'
];

var STATIC_EXT_RE = /\.(?:css|mjs|js|svg|png|woff2?|ttf|otf|json)$/i;

/**
 * Dev-server paths that must NEVER be classified as cacheable static assets.
 *
 * `STATIC_EXT_RE` matches `.mjs`, so a Vite dev-server module
 * (`/src/utils/Config.mjs`) used to classify as 'static' — the worker then
 * intercepts the dev module graph and `cache.put`s it, which yields a stale
 * module graph + broken HMR, and surfaces in the browser as "A ServiceWorker
 * intercepted the request and encountered an unexpected error" for whichever
 * /src/ module the worker's respondWith failed on. The dev server owns those
 * responses (they are transformed per-request, may carry HMR query params, and
 * change on every edit), so the worker stays out of them entirely. Production
 * never serves these prefixes, so the bypass costs nothing there.
 */
var DEV_SERVER_PATH_PREFIXES = [
  '/src/', '/@vite/', '/@id/', '/@fs/', '/node_modules/.vite/', '/node_modules/'
];

/** True when the URL is a Vite/bundler dev-server path (never cacheable). */
function isDevServerUrl(urlStr) {
  if (!urlStr) return false;
  var u;
  try {
    u = new URL(urlStr);
  } catch (_) {
    return false;
  }
  for (var i = 0; i < DEV_SERVER_PATH_PREFIXES.length; i++) {
    if (u.pathname.indexOf(DEV_SERVER_PATH_PREFIXES[i]) === 0) return true;
  }
  return false;
}

function _originOf(urlStr) {
  try {
    return new URL(urlStr).origin;
  } catch (_) {
    return null;
  }
}

function isImageContentType(value) {
  // Tile responses must be verified as real images before caching. A tile
  // server can answer an over-zoom / rate-limit request with an HTML page;
  // caching that and serving it to an <img> triggers Chrome's
  // OpaqueResponseBlocking on every load. Accept image/* only.
  return typeof value === 'string' && /^image\//i.test(value);
}

function isTileUrl(urlStr) {
  if (!urlStr) return false;
  var host;
  try {
    host = new URL(urlStr).hostname;
  } catch (_) {
    return false;
  }
  for (var i = 0; i < TILE_HOST_PATTERNS.length; i++) {
    if (TILE_HOST_PATTERNS[i].test(host)) return true;
  }
  return false;
}

function isApiUrl(urlStr) {
  if (!urlStr) return false;
  try {
    return new URL(urlStr).pathname.indexOf('/api/') === 0;
  } catch (_) {
    return false;
  }
}

function isStaticAssetUrl(urlStr) {
  if (!urlStr) return false;
  var u;
  try {
    u = new URL(urlStr);
  } catch (_) {
    return false;
  }
  for (var i = 0; i < STATIC_PATH_PREFIXES.length; i++) {
    if (u.pathname.indexOf(STATIC_PATH_PREFIXES[i]) === 0) return true;
  }
  return STATIC_EXT_RE.test(u.pathname);
}

function isSameOrigin(urlStr, baseOrigin) {
  var origin = _originOf(urlStr);
  if (!origin) return false;
  if (!baseOrigin) {
    // In the browser use the page origin; in tests pass an explicit base.
    if (typeof location !== 'undefined' && location && location.origin) {
      return origin === location.origin;
    }
    return false;
  }
  return origin === String(baseOrigin);
}

/**
 * Classify a GET request into a cache strategy.
 * @param {string} mode Request.mode ('navigate', 'cors', 'no-cors', …)
 * @param {string} urlStr absolute URL
 * @param {string} [destination] Request.destination ('document', 'image', …)
 * @param {string} [baseOrigin] page origin (tests pass explicit; browser
 *        falls back to location.origin)
 * @returns {'tiles'|'static'|'shell'|'network-only'}
 */
function strategyFor(mode, urlStr, destination, baseOrigin) {
  if (!urlStr) return 'network-only';
  try {
    new URL(urlStr);
  } catch (_) {
    return 'network-only';
  }
  // Only GET reaches this classifier from the worker; belt-and-braces here.
  // API/auth/session traffic is NEVER cached.
  if (isApiUrl(urlStr)) return 'network-only';
  // Tiles are cache-first regardless of origin (public content-addressable).
  if (isTileUrl(urlStr)) return 'tiles';
  if (!isSameOrigin(urlStr, baseOrigin)) return 'network-only';
  // Dev-server traffic is never intercepted (see DEV_SERVER_PATH_PREFIXES):
  // caching a transformed dev module strands the module graph and breaks HMR.
  if (isDevServerUrl(urlStr)) return 'network-only';
  if (mode === 'navigate' || destination === 'document') return 'shell';
  if (isStaticAssetUrl(urlStr)) return 'static';
  return 'network-only';
}

var OfflineCache = {
  TILE_HOST_PATTERNS: TILE_HOST_PATTERNS,
  CACHE_VERSION: CACHE_VERSION,
  TILE_CACHE: TILE_CACHE,
  isTileUrl: isTileUrl,
  isApiUrl: isApiUrl,
  isStaticAssetUrl: isStaticAssetUrl,
  isSameOrigin: isSameOrigin,
  isImageContentType: isImageContentType,
  isDevServerUrl: isDevServerUrl,
  strategyFor: strategyFor
};

if (typeof window !== 'undefined') {
  window.OfflineCache = OfflineCache;
}

export {
  OfflineCache,
  CACHE_VERSION,
  TILE_CACHE,
  isTileUrl,
  isApiUrl,
  isStaticAssetUrl,
  isSameOrigin,
  isImageContentType,
  isDevServerUrl,
  strategyFor
};
