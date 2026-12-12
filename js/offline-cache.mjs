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
 *   - The shell's ROOT-LEVEL ESM entries (/src/utils/Config.mjs + its own
 *     `./Theme.mjs` import, see SHELL_MODULE_PATHS): the one /src/ surface that
 *     is a BUILD ARTIFACT outside dev, so they cache like static assets — but
 *     only when the worker has established it is not talking to a dev server
 *     (`options.shellModules`, measured in src/sw.js). In dev those same URLs
 *     are live modules from the Vite middleware, and caching them is precisely
 *     what DEV_SERVER_PATH_PREFIXES exists to prevent. Without this the shell
 *     boots online but not offline: a dead Config.mjs takes window.MAP_CONFIG,
 *     window.APP_CONSTANTS, window.CONFIG and window.UNIFIED_ACTIVITIES with it
 *     and the app never starts.
 *   - Shell navigation: network-first, fall back to the cached shell so a
 *     reload offline still boots the app.
 *   - Product PHOTOS (a gear closet item's remote picture, `destination:
 *     'image'` from another origin): cache-first into their own `td-images-…`
 *     cache, bounded by entry count. A retailer CDN sends no CORS headers, so
 *     the response is OPAQUE and cannot be verified before storing — the page
 *     is the validator instead: an <img> that fails to paint posts
 *     `td-evict-image` and the worker forgets the entry. A readable answer (a
 *     host that does allow CORS) must still BE an image, exactly like a tile.
 *   - Cross-origin non-tile, non-photo requests and non-GET requests: never
 *     touched.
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
// A VERSION BUMP IS ALSO HOW A POLICY FIX REACHES AN INSTALLED WORKER. An
// installed service worker keeps the Content-Security-Policy of the /sw.js
// RESPONSE IT INSTALLED WITH, and the browser only installs a new script when
// these bytes change. So the patch that added the basemap hosts to
// `connect-src` (`server/security-baseline.js`) was invisible to every browser
// that already had a worker: its tile `fetch` threw before a socket opened, and
// the map got `504 Offline (tile not cached)` in 0 ms for a URL that answers 200
// (user report: "we are getting … server.arcgisonline.com/… error"). This bump
// changes sw.js's bytes — it imports this constant — so the corrected policy is
// picked up. RULE: any edit to the tile/connect hosts that the worker fetches
// needs a bump here.
// 2026-11-13a publishes the cache-probe log gate (and the gear fixes beside it)
// to workers still holding the previous build's modules. `js/app-cache.mjs` is a
// STATIC (/js/) URL, i.e. stale-while-revalidate: an installed worker kept
// answering with the OLD module, so the console kept printing the `(peek)`
// telemetry the build had already silenced and the fix looked like it had not
// landed (user report: "spamming again I think"). One bump publishes the whole
// shell at once, which is the only way a mixed module graph never happens.
// 2026-11-28a — the on-route HUD landed in three rounds (place chips, ordered
// stops, live pace). An installed worker kept answering `/js/route-live.mjs`
// with the FIRST build, so the panel still rendered `Registrar en {name}` and a
// plain emoji per place while the source had already fixed both (user report).
// 2026-11-28h — a press that waited for storage keeps the moment it was pressed,
// and replacing the whole consumption document forgets the act times with it.
// 2026-12-01a — the Gear Pack's tier work (one row per slot, the Optional chip,
// the ultralight gate on the recommended list). An installed worker kept
// answering the old widget module, so a rebuilt `public/` still drew the rows
// the source had already stopped writing (user report: "still showing
// duplicated subcategories's rows" straight after a rebuild).
  // 2026-12-05a — `js/cached-rpc.mjs` now refuses to answer a SERVER answer with
  // last-known data (a 500/401/422 was being served from the offline store, so
  // an expired session never surfaced). That module is a STATIC (/js/) URL, i.e.
  // stale-while-revalidate, so an installed worker would keep answering with the
  // old copy for whole sessions — the fix would exist and be invisible. One bump
  // publishes the shell at once; a version bump is how a policy fix reaches a
  // worker that is already installed (see the note above).
  // 2026-12-06a — product photos (the gear closet's remote item pictures) get
  // their own device cache (`td-images-…`). The classifier and the worker both
  // changed, so an installed worker has to reinstall for the new fetch branch to
  // exist at all.
  // 2026-12-12a — the hydration card's trip summary stopped restating the litres,
  // the calories and the mass, and its water and food figures now come from the
  // plan's own splits. Those modules are STATIC (/js/) URLs, i.e.
  // stale-while-revalidate: an installed worker keeps answering the previous
  // build's card, so the rebuilt `public/` drew the old tiles and the fix looked
  // like it had not landed (user report 2026-12-12: "still showing the wrong
  // water and food values" straight after a build).
  var CACHE_VERSION = '2026-12-12a';    // bump: hydration card states each figure once
// (user report: "The requested module '/js/widgets/GearPackCore.mjs' doesn't
// provide an export named: 'gearPackLighterSwaps'"). The export WAS in the
// source and in the built mirror — but a `.mjs` widget file matches
// STATIC_EXT_RE, so static is stale-while-revalidate: the worker answered the
// PREVIOUS build's GearPackCore.mjs from cache while GearAdviceWidget.mjs (the
// new importer) came fresh, and an ESM graph that pairs old module with new
// importer is a hard LinkError, not a stale pixel. Activate sweeps every `td-`
// cache that does not end with this string, so one bump publishes the whole
// shell at once and the graph is whole again.
// Also true of the previous bump: shell/static answered from the PREVIOUS build
// ("I'm not seeing a few of your changes … did you rebuild prod?").
// COST: `td-tiles-…` carries the same suffix, so downloaded offline map areas
// are purged with it. That is the trade this knob makes, and it is why the
// version is bumped per release rather than per edit.
// Prior: '2026-11-01a' (the worker reinstalls under the corrected tile policy);
// before that '2026-10-23f', the picks card as ONE card of meals + carried
// consumables ('e' its two-section form, 'd' the panel rewrite and the
// closet-cache refresh). Earlier: the Packed Items card removal, the tile
// response rebuild, and the stale gear exporter.
var TILE_CACHE = 'td-tiles-' + CACHE_VERSION;

/**
 * Gear/product photos — the remote item pictures a closet row, card and detail
 * banner show (`item.photoUrl` from a retailer CDN, an import, or a photo the
 * server's image search resolved).
 *
 * Kept apart from TILE_CACHE on purpose: tiles are verified images on hosts that
 * send CORS headers, photos come from arbitrary retailers that usually send
 * none; and tiles are purged by a cache-version bump while a photo the user
 * added to their closet by hand is content they own. The worker caps this cache
 * by entry count and the page evicts an entry the moment its <img> fails to
 * paint (see `src/sw.js`), so nothing unrenderable is kept.
 */
var IMAGE_CACHE = 'td-images-' + CACHE_VERSION;

// Tile hosts (the base layers declared in src/utils/Config.mjs MAP_CONFIG.tiles
// + the Open-Meteo rain overlay's S3 endpoint and the radar host). Host-only
// matching; path suffix is a hint, not a gate — a tile host serving a non-tile
// path is still safe to cache-first (it's a public, content-addressed image
// surface).
//
// This list is deliberately EXPLICIT rather than derived from MAP_CONFIG: it is
// the allowlist that decides what may be cached cache-first, so a map-config
// edit must not be able to widen the worker's caching surface on its own. The
// cost of that choice is a manual mirror — so `js/offline-cache.tests.js` fails
// when a configured basemap's host is missing here, naming the tile: a new
// basemap is cache-first offline by one reviewed line, never a silent
// network-only map. (Adding a basemap is normally a config-only edit; this is
// the one other list it touches, on purpose.)
var TILE_HOST_PATTERNS = [
  /(^|\.)tile\.openstreetmap\.org$/i,
  /(^|\.)tile\.opentopomap\.org$/i,
  /(^|\.)tile-cyclosm\.openstreetmap\.fr$/i,
  /^server\.arcgisonline\.com$/i,
  /^services\.arcgisonline\.com$/i,
  /^tile\.waymarkedtrails\.org$/i,
  /(^|\.)openmeteo\.s3\.amazonaws\.com$/i,
  /(^|\.)tilecache\.rainviewer\.com$/i
];

var STATIC_PATH_PREFIXES = [
  '/js/', '/styles/', '/vendor/', '/fragments/', '/assets/', '/img/'
];

/**
 * The shell's root-level ESM entries — the ONLY /src/ URLs the browser asks for
 * as part of the shipped app.
 *
 * `src/utils/GlobalCore.html` emits `<script type="module" src="src/utils/Config.mjs">`
 * VERBATIM, so the browser resolves the relative src against the document and
 * requests `/src/utils/Config.mjs`; Config.mjs's only static import
 * (`./Theme.mjs`) resolves to `/src/utils/Theme.mjs`. Outside development both
 * are served from the build's mirror (`public/src/utils`, mounted by
 * `server/bootstrap/middleware.mjs`) as byte-identical copies of the source, so
 * caching them is caching build output — which is why they may be cached even
 * though every OTHER `/src/` URL is dev-server traffic.
 *
 * The list is EXACT (pathname equality — no prefix or suffix matching), and it
 * is the mirror's `src/utils/*.mjs` set: `js/offline-cache.tests.js` derives that
 * set from `vite.config.mjs` and fails if the two ever drift. The fourth mirror,
 * `src/presenters/PluginsPresenter.js`, is deliberately ABSENT: that URL is an
 * AUTHENTICATED route, and a service worker must never put authenticated bytes
 * in a shared cache (a later request could be answered for a different session).
 */
var SHELL_MODULE_PATHS = [
  '/src/utils/Config.mjs',
  '/src/utils/Theme.mjs',
  '/src/utils/WeatherGrades.mjs'
];

/**
 * The app's image-based AMBIENT ARTWORK — the backdrop that paints behind the
 * whole shell when the user picks it.
 *
 * Every other backdrop mode is pure CSS (the ToD sky is its own always-present
 * element; summit/compass/aurora/stars/cyber/topo are gradients + data: URIs),
 * so the robot wallpaper is the one backdrop whose CSS pulls a FILE
 * (`src/panels/ColorTintPanel.css`: `.td-svg-backdrop-layer[data-svg-mode="robot"]`
 * → `assets/svg/wallpaper 2.svg`). Static requests are stale-while-revalidate,
 * which caches an asset only once the browser has fetched it while this worker
 * was CONTROLLING the page — and the first-ever load is served by a page the
 * worker never saw. The artwork is therefore precached at install (verified as
 * an image first, see src/sw.js) so the dashboard's chosen background is there
 * on the very first offline run, exactly like the shell document and the
 * root-level modules.
 *
 * The list stays EXPLICIT: it is small, image-only, same-origin art, and a new
 * backdrop must add itself here on purpose rather than pulling the whole
 * generated artwork set (79 SVGs) into every install.
 */
var SHELL_BACKDROP_ASSETS = [
  '/assets/svg/wallpaper 2.svg'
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

/** True when the URL is one of the shell's root-level ESM entries (see
 *  SHELL_MODULE_PATHS). Exact pathname match: `/src/utils/Config.mjs.map`, a
 *  sibling module or a deeper path is NOT the shipped entry and stays on the
 *  dev-server bypass. Query strings are ignored (a module URL is the same file
 *  whether or not a bundler appended a cache-buster). */
function isShellModuleUrl(urlStr) {
  if (!urlStr) return false;
  var u;
  try {
    u = new URL(urlStr);
  } catch (_) {
    return false;
  }
  for (var i = 0; i < SHELL_MODULE_PATHS.length; i++) {
    if (u.pathname === SHELL_MODULE_PATHS[i]) return true;
  }
  return false;
}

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

/** Every cached answer is verified against what it claims to be before it is
 *  pinned: an HTML body at a module URL or an image URL is a mid-deploy /
 *  error-page answer that would outlive the glitch (the browser refuses a
 *  module script served as text/html — `nosniff`). The SHELL DOCUMENT is the
 *  third member of that family: '/' is session-gated, and a JSON or plain-text
 *  body stored under it would become the offline boot page. */
function isHtmlContentType(value) {
  return typeof value === 'string' && /^text\/html\b/i.test(value);
}

/**
 * A push notification's click target, constrained to this origin.
 *
 * Push payloads are authored by the server, but they are data: `client.navigate()`
 * and `clients.openWindow()` accept whatever they are handed, so a payload with
 * an absolute foreign URL would turn the app window into a phishing hop. Only a
 * same-origin URL survives; anything else (cross-origin, unparseable, empty)
 * falls back to the root. Returns an ABSOLUTE same-origin URL so the worker can
 * compare it against `client.url` before navigating.
 *
 * @param {string} value - push payload `url`
 * @param {string} [baseOrigin] - origin to allow (tests); defaults to location
 * @returns {string}
 */
function safeNotificationUrl(value, baseOrigin) {
  var base = baseOrigin;
  if (!base && typeof location !== 'undefined' && location && location.origin) base = location.origin;
  if (!base) return '/';
  try {
    var u = new URL(String(value || '/'), base);
    if (u.origin !== String(base)) return String(base).replace(/\/$/, '') + '/';
    return u.href;
  } catch (_) {
    return String(base).replace(/\/$/, '') + '/';
  }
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
 * @param {{shellModules?: boolean}} [options] `shellModules: true` allows the
 *        shell's root-level ESM entries to be cached (SHELL_MODULE_PATHS). The
 *        worker passes it ONLY once it has established this origin is not
 *        served by a dev server; absent/false keeps the previous verdict for
 *        every /src/ URL, which is what the unit tests for the dev bypass pin.
 * @returns {'tiles'|'images'|'static'|'shell'|'network-only'}
 */
function strategyFor(mode, urlStr, destination, baseOrigin, options) {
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
  // A product PHOTO from another origin (a retailer CDN) is device-cached
  // cache-first: a closet then opens with its pictures, offline included.
  // `destination === 'image'` is the browser's own verdict that this is an
  // image load, so no URL/extension guessing is involved. Same-origin images
  // are already static assets (below).
  if (destination === 'image' && !isSameOrigin(urlStr, baseOrigin)) return 'images';
  if (!isSameOrigin(urlStr, baseOrigin)) return 'network-only';
  var opts = options || {};
  var shellModule = isShellModuleUrl(urlStr);
  // Dev-server traffic is never intercepted (see DEV_SERVER_PATH_PREFIXES):
  // caching a transformed dev module strands the module graph and breaks HMR.
  // The shell's root-level entries are the single exception, and only under
  // `shellModules` — i.e. once the worker knows it is NOT behind that dev server
  // (outside dev those two URLs are the build's byte-identical mirror, and an
  // offline boot needs them to start at all).
  if (isDevServerUrl(urlStr) && !(opts.shellModules === true && shellModule)) {
    return 'network-only';
  }
  if (mode === 'navigate' || destination === 'document') return 'shell';
  if (opts.shellModules === true && shellModule) return 'static';
  if (isStaticAssetUrl(urlStr)) return 'static';
  return 'network-only';
}

var OfflineCache = {
  TILE_HOST_PATTERNS: TILE_HOST_PATTERNS,
  CACHE_VERSION: CACHE_VERSION,
  TILE_CACHE: TILE_CACHE,
  IMAGE_CACHE: IMAGE_CACHE,
  SHELL_MODULE_PATHS: SHELL_MODULE_PATHS,
  SHELL_BACKDROP_ASSETS: SHELL_BACKDROP_ASSETS,
  isTileUrl: isTileUrl,
  isApiUrl: isApiUrl,
  isStaticAssetUrl: isStaticAssetUrl,
  isSameOrigin: isSameOrigin,
  isImageContentType: isImageContentType,
  isHtmlContentType: isHtmlContentType,
  isDevServerUrl: isDevServerUrl,
  isShellModuleUrl: isShellModuleUrl,
  safeNotificationUrl: safeNotificationUrl,
  strategyFor: strategyFor
};

if (typeof window !== 'undefined') {
  window.OfflineCache = OfflineCache;
}

export {
  OfflineCache,
  CACHE_VERSION,
  TILE_CACHE,
  IMAGE_CACHE,
  SHELL_MODULE_PATHS,
  SHELL_BACKDROP_ASSETS,
  isTileUrl,
  isApiUrl,
  isStaticAssetUrl,
  isSameOrigin,
  isImageContentType,
  isHtmlContentType,
  isDevServerUrl,
  isShellModuleUrl,
  safeNotificationUrl,
  strategyFor
};
