/**
 * tile-cache.mjs — mapLeaflet.js:1356-1821 + mapLeaflet.js:1852-1886
 * ===========
 *
 * Seam extracted from the shared map module; see the module body for the
 * original per-function documentation.
 *
 * Include contract:
 *   - Real ESM, imported by js/components/map-leaflet/index.mjs, which the
 *     shell's module block imports as '/js/components/map-leaflet/index.mjs'.
 *   - The classic host (src/components/mapLeaflet.js) runs FIRST and creates
 *     window.mapLeaflet; this module EXTENDS that object, never replaces it,
 *     so the public surface stays exactly what it was.
 *   - Load order matters: the host's inline <script> precedes the module block.
 *
 * Extracted verbatim from src/components/mapLeaflet.js (god-file split —
 * ai-validate MAX_FILE_LENGTH). Bodies are moved unchanged so the split stays
 * reviewable; only the module wrapper is new.
 */

import { mapSurface, provide } from './surface.mjs';

/* The classic host owns the surface object; this module only extends it
   (see surface.mjs for the missing-surface + non-clobber rules). */
const surface = mapSurface();

// ─── Diagnostics ───────────────────────────────────────────────────────────
// Offline-map failures are otherwise INVISIBLE in the shipped app: Logger's
// info/debug levels are suppressed once window.__APP_MODE is 'production'
// (resolveLevel() → 'warn' — the build stamps that flag), and bare
// console.log/debug are banned by audit:console. console.warn is the
// sanctioned channel that still reaches the user's console, so every line
// below is ONE warn tagged [tile-cache], emitted on a phase change only —
// never once per tile. No line carries the user's coordinates: a warm reports
// counts and states, and only a FAILING tile names its (public CDN) URL.
function _diag(msg) {
  try { console.warn('[tile-cache] ' + msg); } catch (_) { /* console is best-effort */ }
}

// A URL this seam is about to fetch must be a web URL. A `file:///` (or any
// other non-http[s]) entry is exactly the "Content at http://… may not load or
// link to file:///" security error, and it is reported WITH the value that
// caused it instead of failing tile by tile with no clue where from.
function _firstNonWebUrl(urls) {
  if (!urls) return null;
  for (var i = 0; i < urls.length; i++) {
    if (!/^https?:\/\//i.test(String(urls[i]))) return urls[i];
  }
  return null;
}

// ─── Public API ───────────────────────────────────────────────────────
// ═══ Offline tile warming & coverage (offline-map proposal) ══════════
// Pure, unit-testable helpers: bbox → tile URL expansion (§0.2), real-cache
// coverage checks (cache truth, not metadata, §0.5), and verified page-side
// warming (fetch → image check → cache.put into the SAME cache the worker
// reads — §0.3). Exposed via the window.mapLeaflet bridge so SavedRoutesPanel
// and the trip designer share one implementation.
//
// ONE URL PER TILE, including for a `{s}` template. The manual download used to
// enumerate every subdomain (a/b/c) so "a saved area is complete whatever the
// layer requests", which stored the SAME image three times: an area cost 3× the
// bytes and 3× the cache entries for one picture (2026-12-09). It was also
// unnecessary — `L.TileLayer._getSubdomain(tilePoint)` is
// `subdomains[abs(x + y) % n]` (verified against the vendored Leaflet build), so
// the map requests the same host for the same tile on every mount. The warm
// stores exactly that URL, coverage probes the same list, and the offline read
// finds the entry because the request is deterministic, not lucky.
var TILE_SUBDOMAINS = 'abc';

function _tileSubdomains(template, subdomains) {
  if (template.indexOf('{s}') === -1) return [template];
  // Leaflet's default subdomains for {s} templates (OSM/OpenTopoMap); a tile
  // config may state its own as a string ('abc') or an array, exactly as the
  // layer's `subdomains` option accepts them.
  var list = Array.isArray(subdomains) ? subdomains
    : (typeof subdomains === 'string' && subdomains ? subdomains.split('') : TILE_SUBDOMAINS.split(''));
  return list.map(function (s) { return template.replace('{s}', s); });
}

/** The subdomain host Leaflet will ask for this tile — the one owner of that
 *  rule for every warm/coverage/delete path here. */
function _tileTemplateFor(templates, x, y) {
  return templates[Math.abs(x + y) % templates.length];
}

function _fillTileUrl(template, z, x, y) {
  return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

// Web Mercator: lat/lon → tile x/y at zoom z (the standard slippy-map
// formula Leaflet uses).
function _latLonToTile(lat, lon, z) {
  var latRad = lat * Math.PI / 180;
  var n = Math.pow(2, z);
  var x = Math.floor((lon + 180) / 360 * n);
  var y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return { x: x, y: y };
}

// The tile index window a bbox covers at one zoom level (clamped to the
// world). Shared by the URL builder and the cost counter below, so a
// reported tile count can never disagree with what a download fetches.
function _bboxTileRange(bbox, z) {
  var n = Math.pow(2, z);
  var sw = _latLonToTile(bbox[0], bbox[1], z);
  var ne = _latLonToTile(bbox[2], bbox[3], z);
  return {
    x0: Math.max(0, Math.min(sw.x, ne.x)),
    x1: Math.min(n - 1, Math.max(sw.x, ne.x)),
    y0: Math.max(0, Math.min(sw.y, ne.y)),
    y1: Math.min(n - 1, Math.max(sw.y, ne.y))
  };
}

// Expand a bbox [south, west, north, east] into the tile URL list for
// zoomMin..zoomMax: ONE URL per tile, on the subdomain Leaflet itself picks
// (see `_tileTemplateFor`).
function _bboxTileUrls(bbox, template, zoomMin, zoomMax, subdomains) {
  var urls = [];
  var templates = _tileSubdomains(template, subdomains);
  for (var z = zoomMin; z <= zoomMax; z++) {
    var r = _bboxTileRange(bbox, z);
    for (var x = r.x0; x <= r.x1; x++) {
      for (var y = r.y0; y <= r.y1; y++) {
        urls.push(_fillTileUrl(_tileTemplateFor(templates, x, y), z, x, y));
      }
    }
  }
  return urls;
}

// How many tiles a bbox needs at zoomMin..zoomMax — the cheap count behind
// the "~N tiles" cost shown on a download action before it starts. Pure
// arithmetic (no URL strings), and equal to tilesForBbox().length by
// construction (same window helper).
export function countTilesForBbox(bbox, opts) {
  if (!bbox) return 0;
  opts = opts || {};
  var tile = tileConfig(opts.tileId);
  var zoomMin = opts.minZoom != null ? opts.minZoom : 12;
  var zoomMax = opts.maxZoom != null ? opts.maxZoom : 16;
  zoomMax = Math.min(zoomMax, tile.maxZoom || 19);
  var total = 0;
  for (var z = zoomMin; z <= zoomMax; z++) {
    var r = _bboxTileRange(bbox, z);
    // One URL per tile (see _bboxTileUrls): the count is the tile count, so the
    // "~N tiles" a download action shows is what it stores, not three times it.
    total += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  }
  return total;
}

// The user's selected basemap id (persisted by the Map panel in
// localStorage['mp_activeTile']) — shared with the preview widgets/cards
// so they honour the same choice and stay inside the SW tile whitelist
// (F11). Falls back to the first configured tile when nothing is saved.
export function activeTileId() {
  var config = surface.getConfig();
  var tiles = (config && config.tiles) || [];
  var saved = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) saved = window.localStorage.getItem('mp_activeTile');
  } catch (_) { /* private mode — use the default */ }
  if (saved) {
    for (var i = 0; i < tiles.length; i++) if (tiles[i].id === saved) return saved;
  }
  return (tiles[0] && tiles[0].id) || 'osm';
}

// The configured basemap list, in configuration order — the ONE source every
// tile picker renders from (MapPanel's header popover today; any surface that
// offers a basemap choice tomorrow). Nothing may hardcode tile ids: a tile
// added to MAP_CONFIG.tiles has to appear in every picker without a code edit,
// and its short label/icon come from the same entry.
//
// Returns [{ id, label, icon, name }]: `label` falls back to `name`, `icon` to
// '' (a config entry with no icon renders label-only rather than a stand-in
// glyph nobody chose). Entries without an id are skipped; an empty/absent
// config returns [] — a picker with no choices is the honest answer, and the
// caller hides it.
export function tileOptions() {
  var config = surface.getConfig();
  var tiles = (config && config.tiles) || [];
  var out = [];
  for (var i = 0; i < tiles.length; i++) {
    var t = tiles[i] || {};
    var id = t.id ? String(t.id) : '';
    if (!id) continue;
    var name = t.name ? String(t.name) : id;
    out.push({
      id: id,
      label: t.label ? String(t.label) : name,
      icon: t.icon ? String(t.icon) : '',
      name: name
    });
  }
  return out;
}

// Resolve the tile config for a tileId (defaults to osm/first).
export function tileConfig(tileId) {
  var config = surface.getConfig();
  var tiles = (config && config.tiles) || [];
  var tile = null;
  for (var i = 0; i < tiles.length; i++) {
    if (tiles[i].id === (tileId || 'osm')) { tile = tiles[i]; break; }
  }
  if (!tile) tile = tiles[0];
  return tile || { id: 'osm', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 };
}

// The real, versioned tile cache name (offline-map §0.4) — bridged from
// the shared module so page helpers and the SW can never drift.
function _tileCacheName() {
  try {
    if (typeof window !== 'undefined' && window.OfflineCache && window.OfflineCache.TILE_CACHE) {
      return window.OfflineCache.TILE_CACHE;
    }
  } catch (_) { /* best-effort */ }
  return null;
}

// Is a response's content type a real image? Prefers the ONE predicate the
// service worker itself applies (window.OfflineCache.isImageContentType, from
// js/offline-cache.mjs — already loaded by the shell's module block before this
// seam), with the identical literal rule as the fallback for a host where the
// bridge isn't there yet. Both halves matter: storing an HTML error page (a
// tile host answers over-zoom / rate-limit with one) poisons the cache and
// Chrome's OpaqueResponseBlocking then refuses it on every later load.
function isImageTile(value) {
  try {
    var oc = (typeof window !== 'undefined') ? window.OfflineCache : null;
    if (oc && typeof oc.isImageContentType === 'function') return !!oc.isImageContentType(value);
  } catch (_) { /* fall through to the literal rule */ }
  return typeof value === 'string' && /^image\//i.test(value);
}

// May THIS PAGE store tiles itself? It needs the Cache API to write into the
// shared tile cache, `fetch` to read the bytes, `Response` to rebuild the entry
// in the shape a no-cors <img> can later be answered with, and a service worker
// to serve the whole thing offline. The worker must merely EXIST: it does not
// have to be controlling this document (see warmTilesForBbox).
function canStoreTiles(cacheName) {
  if (!cacheName) return false;
  if (typeof fetch !== 'function' || typeof Response !== 'function') return false;
  if (typeof caches === 'undefined' || typeof caches.open !== 'function') return false;
  return (typeof navigator !== 'undefined') && !!navigator && ('serviceWorker' in navigator);
}

// Route → padded bbox. Accepts waypoints [{lat,lon}] or a GeoJSON
// feature geometry; returns null when there are no usable points.
// Bounding box for a raw point list — [{ lat, lon }] (or [lat, lon]
// pairs). Padded so the area is never flush against the tile edges.
// Shared by routeBbox and the trip-designer area cache (§12.2).
export function bboxForPoints(pts) {
  if (!pts || !pts.length) return null;
  var south = 90, north = -90, west = 180, east = -180;
  for (var i = 0; i < pts.length; i++) {
    var p = pts[i];
    var lat = Number(p.lat != null ? p.lat : p[0]);
    var lon = Number(p.lon != null ? p.lon : (p[1] != null ? p[1] : p[0]));
    if (!isFinite(lat) || !isFinite(lon)) continue;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
    if (lon < west) west = lon;
    if (lon > east) east = lon;
  }
  if (south > north || west > east) return null;
  var dLat = Math.max(0.01, (north - south) * 0.15);
  var dLon = Math.max(0.01, (east - west) * 0.15);
  return [south - dLat, west - dLon, north + dLat, east + dLon];
}

export function routeBbox(route) {
  var pts = [];
  // Prefer the REAL geometry when present (F10): a route polyline bows
  // outside the bbox of its stops, so warming from the waypoints alone can
  // miss tiles the route actually crosses. Accepts `feature` (Map panel
  // draft / warm route) or `routeFeature` (saved route record).
  var geom = route && ((route.feature && route.feature.geometry) || (route.routeFeature && route.routeFeature.geometry));
  if (geom && Array.isArray(geom.coordinates) && geom.coordinates.length) {
    pts = geom.coordinates.map(function (c) { return { lat: c[1], lon: c[0] }; });
  } else if (route && Array.isArray(route.waypoints) && route.waypoints.length) {
    pts = route.waypoints;
  } else if (route && Array.isArray(route.points) && route.points.length) {
    pts = route.points;
  }
  return bboxForPoints(pts);
}

// Full tile URL list covering a bbox (or route) at zoomMin..zoomMax.
export function tilesForBbox(bbox, opts) {
  opts = opts || {};
  var tile = tileConfig(opts.tileId);
  var zoomMin = opts.minZoom != null ? opts.minZoom : 12;
  var zoomMax = opts.maxZoom != null ? opts.maxZoom : 16;
  zoomMax = Math.min(zoomMax, tile.maxZoom || 19);
  return _bboxTileUrls(bbox, tile.url, zoomMin, zoomMax, tile.subdomains);
}

// Coverage against the REAL SW tile cache (cache truth, §0.5). Resolves
// { state: 'cached'|'partial'|'missing', cached, total, missingUrls }.
//
// Matching runs with bounded concurrency (COVERAGE_CONCURRENCY in flight)
// — the previous one-at-a-time promise chain issued a `cache.match` per
// tile serially, so a zoom 12–16 bbox (thousands of URLs) left the
// "Caching…" state frozen for minutes with no error surfaced (user report:
// "download map / caching is stuck, no error").
var COVERAGE_CONCURRENCY = 32;
// A bbox counts as "cached" once this share of its tiles is stored. Some
// tiles are simply unavailable upstream (404, host throttling, sub-domain
// gaps), so demanding 100% reported a fully usable download as "partial"
// forever (user report). Kept as a ratio so it also behaves for small
// bboxes where one missing tile is a big percentage.
var COVERAGE_FULL_RATIO = 0.95;
// onProgress (optional) is called with (checked, total) as the scan walks.
// The scan runs `cache.match` per tile, so over a warmed bbox (hundreds of
// entries) it takes tens of seconds — without progress the caller's label
// sat on the last warm count and looked frozen (user report).
export function checkCacheCoverage(bbox, opts, onProgress) {
  opts = opts || {};
  var urls = tilesForBbox(bbox, opts);
  var cacheName = _tileCacheName();
  var noCache = { state: 'missing', cached: 0, total: urls.length, missingUrls: urls, cacheUnavailable: true };
  if (!cacheName || typeof caches === 'undefined' || typeof caches.open !== 'function') {
    return Promise.resolve(noCache);
  }
  var report = typeof onProgress === 'function' ? onProgress : function () {};
  return caches.open(cacheName).then(function (cache) {
    return new Promise(function (resolve) {
      var cached = 0;
      var missingUrls = [];
      var idx = 0;
      var active = 0;
      var checked = 0;
      function classify() {
        if (!cached) return 'missing';
        return (cached === urls.length || (cached / urls.length) >= COVERAGE_FULL_RATIO)
          ? 'cached' : 'partial';
      }
      function settleIfDone() {
        if (idx < urls.length || active > 0) return;
        resolve({ state: classify(), cached: cached, total: urls.length, missingUrls: missingUrls });
      }
      // One tile per call, so the async handlers close over THAT tile's
      // URL. Declaring `url` in the while body with `var` hoists it to
      // pump()'s scope, so every callback in a batch resolved against
      // whichever URL was assigned last: a miss was counted correctly but
      // `missingUrls` named the WRONG tile (a scan with 4 misses pushed the
      // same URL 4×). Since warmTilesForBbox warms exactly `missingUrls`,
      // the warm re-fetched tiles that were already cached and left the
      // genuinely missing ones on the shelf — a download could never
      // converge to “Cached” (user report: stuck / partial forever).
      function classifyOne(url) {
        active++;
        cache.match(url).then(function (hit) {
          if (hit) cached++; else missingUrls.push(url);
        }, function () {
          // A single unusable entry never fails the whole scan.
          missingUrls.push(url);
        }).then(function () {
          active--;
          checked++;
          if (checked === urls.length || checked % COVERAGE_CONCURRENCY === 0) {
            try { report(checked, urls.length); } catch (_) {}
          }
          pump();
        });
      }
      function pump() {
        while (active < COVERAGE_CONCURRENCY && idx < urls.length) {
          classifyOne(urls[idx++]);
        }
        settleIfDone();
      }
      pump();
    });
  }).catch(function () { return noCache; });
}

// Warm every missing tile for a bbox: fetch it, verify it is a real image and
// PUT IT IN THE TILE CACHE from the page itself (§0.3 — the page and its
// worker share one origin-wide Cache Storage). Skips already-cached tiles
// (dedup, §11.2). Bounded by maxTiles (default 2000, §6).
//
// Persistence gate, corrected (user report: the Download-map CTA sat on
// "↻ Retry" and never stored anything). The previous flow waited for
// `navigator.serviceWorker.controller` and bailed out with `cacheUnavailable`
// whenever no worker controlled the document — the normal state on a first
// load, right after a deploy, or on any origin where registration cannot
// happen. Meanwhile the tiles were only ever stored as a SIDE EFFECT of an
// <img> preload the worker's cacheFirst intercepts: with no control every tile
// loaded over the network and NOTHING was written, so the control could only
// keep saying "not ready".
//
// Cache Storage is per-ORIGIN and the page shares it with its worker, so the
// page now does exactly what the worker's cacheFirst does — CORS-fetch the
// tile, verify the answer really is an image, rebuild it as a plain Response
// (type 'default', the one shape that can later answer the no-cors <img> the
// map itself issues) and put it in the same versioned cache. The worker serves
// those entries like its own, which makes control a precondition for READING
// them offline (hence `canStoreTiles` still fails closed with no worker at all)
// but never for storing them.
//
// Everything else is unchanged: already-cached tiles are skipped (dedup,
// §11.2), the queue is bounded by maxTiles (default 2000, §6), the per-tile and
// whole-warm deadlines still settle the warm exactly once, and the real cache
// is re-read before success is declared.
export function warmTilesForBbox(bbox, opts) {
  opts = opts || {};
  // `quiet: true` (viewport auto-cache) suppresses every diagnostic line:
  // a background warm runs on each settle of a pan, and one console.warn per
  // pan-stop is noise, not a phase change. The manual download flow keeps its
  // loud diagnostics.
  var quiet = opts.quiet === true;
  var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
  var onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : function () {};
  var concurrency = opts.concurrency || 8;
  var maxTiles = opts.maxTiles || 2000;
  // Hard ceilings, all overridable so tests/exotic callers stay fast. Without
  // them a tile host that never answers left the caller stuck on "Caching…"
  // with NO error — the user-reported silent freeze.
  var tileTimeoutMs = opts.tileTimeoutMs != null ? opts.tileTimeoutMs : 20000;
  var totalTimeoutMs = opts.timeoutMs != null ? opts.timeoutMs : 120000;
  var cacheName = _tileCacheName();
  // Diagnostic, never a gate: is a worker controlling THIS document right now?
  // It is false on a first load and right after a deploy, and the tiles stored
  // in that window are served the moment the worker claims.
  var swControlled = (typeof navigator !== 'undefined' && navigator && navigator.serviceWorker)
    ? !!navigator.serviceWorker.controller : false;
  function noStore() {
    var rNc = { attempted: 0, skipped: 0, failed: 0, cached: 0, total: 0,
      cacheUnavailable: true, coverage: 0, swControlled: swControlled };
    onComplete(0, 0, rNc);
    return rNc;
  }
  if (!canStoreTiles(cacheName)) {
    if (!quiet) _diag('warm aborted — Cache Storage is not usable here (cache "' + cacheName + '")');
    return Promise.resolve(noStore());
  }
  return caches.open(cacheName).then(function (cache) {
    return new Promise(function (resolve, reject) {
      var loaded = 0, failedC = 0, idx = 0, active = 0;
      var settled = false;
      var skipped = 0;
      var covRef = null;
      // How many tile failures the diagnostics below have already named (see
      // noteFail): declared here so the watchdog's finalize() can report the
      // remainder it did not print.
      var _failShown = 0;
      var _failMax = 5;
      var watchdog = setTimeout(function () {
        // Diagnostic for the tail stall: name how far the warm got so the
        // console shows why it bailed instead of silently flipping to
        // Retry (console.warn is a sanctioned seam, AGENTS §4.5).
        if (!quiet) {
          console.warn('[mapLeaflet] tile warm timed out after ' + totalTimeoutMs + 'ms — '
            + (loaded + failedC) + ' settled, ' + active + ' still in flight');
        }
        finalize({ attempted: loaded + failedC, skipped: skipped, failed: failedC, cached: 0,
          total: covRef ? covRef.total : 0, capped: false, timedOut: true, swControlled: swControlled,
          coverage: covRef && covRef.total ? Math.round((covRef.cached / covRef.total) * 100) : 0 });
      }, totalTimeoutMs);
      // Single settle point: onComplete + resolve fire exactly once (the
      // watchdog and the normal path race each other).
      function finalize(result) {
        if (settled) return;
        settled = true;
        if (watchdog) { clearTimeout(watchdog); watchdog = null; }
        if (!quiet) {
          _diag('warm done ' + JSON.stringify(result)
            + (failedC > _failShown ? ' (' + (failedC - _failShown) + ' further tile failures not shown)' : ''));
        }
        onComplete(loaded, failedC, result);
        resolve(result);
      }
      // Why a tile did not land, for the first few offenders: a 404/HTML answer
      // from the tile host (rate limiting), a refused cache.put and a dead
      // socket all used to be an indistinguishable silent `false`.
      function noteFail(url, why) {
        _failShown++;
        if (_failShown > _failMax) return;
        _diag('tile failed (' + _failShown + '/' + _failMax + ' shown): ' + why + ' — ' + url);
      }
      // A caller that already knows what is missing (the readiness card probed
      // this area a moment ago) hands the URLs in: warming then costs one pass
      // over the gaps instead of a second full `cache.match` scan of thousands
      // of tiles. `opts.urls` is deliberately the SAME contract as
      // `cov.missingUrls`, so there is one notion of "what is missing".
      var knownUrls = Array.isArray(opts.urls) ? opts.urls : null;
      var coverageStep = knownUrls
        ? Promise.resolve({ state: knownUrls.length ? 'partial' : 'cached', cached: null,
            total: knownUrls.length, missingUrls: knownUrls })
        : checkCacheCoverage(bbox, opts);
      coverageStep.then(function (cov) {
        covRef = cov;
        var queue = (cov.missingUrls || []).slice(0, maxTiles);
        skipped = cov.total - queue.length;
        if (!quiet) {
          _diag('coverage read ' + JSON.stringify({ state: cov.state, cached: cov.cached,
            missing: (cov.missingUrls || []).length, total: cov.total, cacheUnavailable: !!cov.cacheUnavailable }));
          var nonWeb = _firstNonWebUrl(cov.missingUrls);
          if (nonWeb) {
            _diag('NON-WEB TILE URL — this is the "may not load or link to file:///" cause: ' + nonWeb);
          }
          _diag('warm queue ' + JSON.stringify({ queued: queue.length, alreadyCached: cov.cached,
            skipped: skipped, capped: (cov.missingUrls || []).length > maxTiles, maxTiles: maxTiles,
            tileId: opts.tileId || activeTileId(), swControlled: swControlled }));
        }
        function finishTile(ok) {
          if (ok) loaded++; else failedC++;
          active--;
          onProgress(loaded + failedC, queue.length, 'warming');
          pump();
        }
        // Verify + STORE one tile in the shared cache — the same rule the
        // worker's cacheFirst applies (see js/offline-cache.mjs + src/sw.js):
        // the host must answer with an image content type, because OSM answers
        // an over-zoom or a rate-limited request with an HTML page, and caching
        // that poisons every later load. The verified body is rebuilt as a
        // plain Response so the entry can answer the no-cors <img> the map
        // itself issues (a `cors` response may not).
        function storeTile(cacheRef, url) {
          var pending;
          try {
            // 'origin' (NOT 'no-referrer'): OSM's tile usage policy requires a
            // valid HTTP Referer and blocks requests with none. Sending only
            // the site origin keeps the privacy intent (no full path/query)
            // while satisfying the policy — the same signal the default
            // strict-origin-when-cross-origin policy sends for the interactive
            // map's own tiles.
            pending = fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'origin' });
          } catch (e) {
            noteFail(url, 'fetch threw ' + ((e && e.message) || e));
            return Promise.resolve(false);
          }
          return Promise.resolve(pending).then(function (res) {
            var type = (res && res.headers && typeof res.headers.get === 'function')
              ? res.headers.get('content-type') : null;
            if (!res || !res.ok || !isImageTile(type)) {
              noteFail(url, 'not an image (status ' + (res && res.status) + ', content-type ' + type + ')');
              return false;
            }
            return Promise.resolve(res.arrayBuffer()).then(function (buf) {
              return cacheRef.put(url, new Response(buf, {
                status: 200, headers: { 'Content-Type': type }
              })).then(function () { return true; }, function (e) {
                noteFail(url, 'cache.put refused ' + ((e && e.message) || e));
                return false;
              });
            }, function (e) {
              noteFail(url, 'tile body unreadable ' + ((e && e.message) || e));
              return false;
            });
          }, function (e) {
            noteFail(url, 'fetch failed ' + ((e && e.message) || e));
            return false;
          });
        }
        // One tile per call so `done`/`tileTimer` are scoped to THAT tile.
        // Declaring them in the while body with `var` hoists them to
        // pump()'s scope, so every tile started in the same batch shared a
        // single `done` flag and a single timer: the first tile of the
        // batch to settle flipped `done`, and every sibling's
        // onload/onerror then early-returned WITHOUT calling finishTile —
        // its `active` slot was never released. `active` therefore stayed
        // pegged at `concurrency`, the queue drained one tile per network
        // round-trip, and the final batch's leaked slots meant
        // `active === 0` never became true, so a warm with a handful of
        // tiles left hung on “Caching… N/N” until the watchdog fired
        // (user report: stuck almost at the end).
        function startTile(url) {
          active++;
          // A tile that never settles (hung socket, dead proxy, flaky tile
          // host) must not hold the warm open forever — after tileTimeoutMs it
          // counts as failed and the queue keeps moving, so the user gets an
          // error/retry instead of a freeze.
          var done = false;
          var tileTimer = setTimeout(function () {
            if (done) return;
            done = true;
            finishTile(false);
          }, tileTimeoutMs);
          storeTile(cache, url).then(function (ok) {
            if (done) return;
            done = true;
            clearTimeout(tileTimer);
            finishTile(ok);
          }, function () {
            if (done) return;
            done = true;
            clearTimeout(tileTimer);
            finishTile(false);
          });
        }
        function pump() {
          while (active < concurrency && idx < queue.length) {
            startTile(queue[idx++]);
          }
          if (idx >= queue.length && active === 0) {
            var attempted = loaded + failedC;
            var result = { attempted: attempted, skipped: skipped, failed: failedC, cached: loaded, total: cov.total,
              capped: (cov.missingUrls || []).length > maxTiles, swControlled: swControlled,
              coverage: cov.total ? Math.round(((cov.cached + loaded) / cov.total) * 100) : 0 };
            // Verify the tiles actually landed in the REAL tile cache.
            // onload counts a network fetch — without SW interception the
            // response is never stored. Re-check coverage and report the
            // real stored count as `cached` / `verified` so callers never
            // claim success for tiles that aren't cached (§ review).
            // The verification scan is the long tail of a warm, so report
            // it as its own phase — the caller can then show movement
            // instead of a progress label stuck on the last warm count.
            checkCacheCoverage(bbox, opts, function (checked, totalCov) {
              onProgress(checked, totalCov, 'verifying');
            }).then(function (after) {
              result.cached = after.cached;
              result.verified = after.cached;
              result.verifiedAll = after.state === 'cached';
              result.coverage = cov.total ? Math.round((after.cached / cov.total) * 100) : 0;
              finalize(result);
            }).catch(function () {
              finalize(result);
            });
          }
        }
        pump();
      }).catch(function (err) {
        if (typeof opts.onError === 'function') opts.onError(err);
        if (settled) return;
        settled = true;
        if (watchdog) { clearTimeout(watchdog); watchdog = null; }
        reject(err);
      });
    });
  }, function () {
    // Cache Storage refused to open: there is no offline store on this device,
    // so fail closed instead of reporting an area as cached.
    return noStore();
  }).catch(function (err) {
    if (typeof opts.onError === 'function') opts.onError(err);
    throw err;
  });
}

// Warm a saved route's bbox. Rejects (with onError) when the route has
// no usable waypoints.
export function warmRouteTiles(route, opts) {
  opts = opts || {};
  var bbox = routeBbox(route);
  if (!bbox) {
    var err = new Error('Route has no usable waypoints to cache.');
    if (typeof opts.onError === 'function') opts.onError(err);
    return Promise.reject(err);
  }
  return warmTilesForBbox(bbox, opts);
}

// 'cached' | 'partial' | 'missing' for a route (cache truth, §0.5).
export function isRouteCached(route, opts) {
  var bbox = routeBbox(route);
  if (!bbox) return Promise.resolve('missing');
  return checkCacheCoverage(bbox, opts).then(function (cov) { return cov.state; });
}

// Delete every cached tile covering a bbox from the REAL SW tile cache
// (the inverse of warmTilesForBbox — cache truth, §0.5). Resolves
// { deleted, total } — callers surface a toast. No-op on the network;
// only removes entries already stored in the versioned tile cache.
//
// It removes EVERY host of each tile, not just the one a download stores now:
// an area warmed before 2026-12-09 holds a/b/c for every tile, and deleting only
// the deterministic host would leave two orphaned entries behind — the ~3× this
// change exists to stop, stuck in the cache until its version bumps. `total` is
// the TILE count (what coverage reports); `entries` is how many cache keys were
// tried, which is 3× on a `{s}` template.
export function deleteTilesForBbox(bbox, opts) {
  opts = opts || {};
  var tile = tileConfig(opts.tileId);
  var zoomMin = opts.minZoom != null ? opts.minZoom : 12;
  var zoomMax = opts.maxZoom != null ? opts.maxZoom : 16;
  zoomMax = Math.min(zoomMax, tile.maxZoom || 19);
  var templates = _tileSubdomains(tile.url, tile.subdomains);
  var urls = [];
  var tiles = 0;
  for (var z = zoomMin; z <= zoomMax; z++) {
    var r = _bboxTileRange(bbox, z);
    for (var x = r.x0; x <= r.x1; x++) {
      for (var y = r.y0; y <= r.y1; y++) {
        tiles++;
        for (var t = 0; t < templates.length; t++) urls.push(_fillTileUrl(templates[t], z, x, y));
      }
    }
  }
  var cacheName = _tileCacheName();
  if (!cacheName || typeof caches === 'undefined' || typeof caches.open !== 'function') {
    return Promise.resolve({ deleted: 0, total: tiles, entries: urls.length, cacheUnavailable: true });
  }
  return caches.open(cacheName).then(function (cache) {
    return Promise.all(urls.map(function (u) {
      return cache.delete(u).then(function (did) { return !!did; }, function () { return false; });
    })).then(function (results) {
      var deleted = 0;
      for (var i = 0; i < results.length; i++) if (results[i]) deleted++;
      return { deleted: deleted, total: tiles, entries: urls.length };
    });
  }).catch(function () {
    return { deleted: 0, total: tiles, entries: urls.length, cacheUnavailable: true };
  });
}

// Delete a route's cached map area. Rejects (with onError) when the route
// has no usable waypoints.
export function clearRouteCache(route, opts) {
  opts = opts || {};
  var bbox = routeBbox(route);
  if (!bbox) {
    var err = new Error('Route has no usable waypoints to clear.');
    if (typeof opts.onError === 'function') opts.onError(err);
    return Promise.reject(err);
  }
  return deleteTilesForBbox(bbox, opts);
}

// ═══ Viewport auto-cache (background tile pre-warm) ══════════════════════
//
// The service worker answers a map tile cache-first, so a tile that is already
// stored paints with no network round-trip. Warming therefore does not need to
// be a user action: every settle of a pan/zoom can quietly store the tiles the
// reader is looking at, and the NEXT visit to that area (and the whole offline
// transition) is instant.
//
// This is a background accelerator, never a gate on the map. It is bounded on
// every axis so "auto" can never turn a map open into a bandwidth bill:
//   • ONE pass per settled view, debounced (a drag mid-flight queues nothing);
//   • current zoom level + ONE deeper level (the level a pinch or a double-tap
//     is about to ask for), at most autoCacheMaxTiles (§4);
//   • a LOOK-AHEAD box shifted along the pan — the leader, not the viewport
//     already stored. Warming only what is on screen means a pan reveals a
//     strip that was never fetched; shifting the padded box by a fraction of
//     itself in the direction of travel stores that strip while the reader is
//     still looking at the old one. Its next zoom level comes with it, and the
//     tile cap bounds the pair (current box first, leader second);
//   • ONE URL per tile — the subdomain Leaflet itself picks. The manual area
//     download stores the same URL (see `_bboxTileUrls`): a tile layer's
//     `_getSubdomain()` is `subdomains[abs(x + y) % n]`, so the other two
//     hosts are never requested by the map and would be pure waste — which is
//     exactly the ~3× a saved area used to cost (2026-12-09).
//   • a session-wide Set of attempted URLs + a per-area cooldown, so a pan back
//     and forth does not re-warm the same tiles;
//   • skipped entirely on save-data, a 2G-class link, offline, a hidden
//     document, offline support being switched off, or with no Cache Storage.
// Nothing here is user-visible: no toast, no diagnostic (the warm runs quiet).
var AUTO_CACHE = {
  debounceMs: 1400,
  bootDelayMs: 1200,
  extraZoomLevels: 1,
  maxTiles: 240,
  areaCooldownMs: 10 * 60 * 1000,
  sessionTileCap: 5000,
  concurrency: 3,
  // How far ahead to lead, in viewport widths, on a pan. 0.6 leaves a healthy
  // overlap with what is already stored (40%) so only the leading strip is new,
  // and reaches far enough that a normal drag lands inside warmed tiles.
  lookAheadFraction: 0.6,
};

var _autoCacheRecords = (typeof WeakMap === 'function') ? new WeakMap() : null;
// Attempted tile URLs for this page session. Marked BEFORE the warm runs: a
// tile that failed upstream (404, throttled) must not be hammered on every
// later pan — the manual download's "↻ Retry" is the deliberate way back.
var _autoTouched = {};
var _autoTouchedCount = 0;

/** Why this page may NOT auto-warm right now, or null when it may. */
function _autoCacheBlocked() {
  if (typeof window === 'undefined') return 'no-window';
  try {
    if (typeof window.isOfflineSupportAllowed === 'function' && !window.isOfflineSupportAllowed()) {
      return 'offline-support-off';
    }
  } catch (_) { /* an unreadable gate is not a reason to refuse */ }
  try {
    if (typeof document !== 'undefined' && document && document.hidden) return 'hidden';
  } catch (_) { /* no document (worker/test) — carry on */ }
  try {
    if (typeof navigator !== 'undefined' && navigator) {
      if (navigator.onLine === false) return 'offline';
      var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && conn.saveData) return 'save-data';
      if (conn && /^(slow-2g|2g)$/i.test(String(conn.effectiveType || ''))) return 'slow-network';
    }
  } catch (_) { /* best-effort */ }
  return null;
}

/** The Web-Mercator tile URLs for `bbox`, ONE per tile, at zoomMin..zoomMax. */
function _autoTileUrls(bbox, template, zoomMin, zoomMax, limit, subdomains) {
  var templates = _tileSubdomains(template, subdomains);
  var urls = [];
  for (var z = zoomMin; z <= zoomMax && urls.length < limit; z++) {
    var r = _bboxTileRange(bbox, z);
    for (var x = r.x0; x <= r.x1 && urls.length < limit; x++) {
      for (var y = r.y0; y <= r.y1 && urls.length < limit; y++) {
        // Leaflet's TileLayer._getSubdomain(): the layer asks for exactly this
        // host for this tile, every time — so this is the URL a cache-first
        // answer will be looked up under.
        urls.push(_fillTileUrl(_tileTemplateFor(templates, x, y), z, x, y));
      }
    }
  }
  return urls;
}

/** The padded bbox of what the reader can currently see. */
function _autoCacheBbox(map) {
  if (!map || typeof map.getBounds !== 'function') return null;
  var b = map.getBounds();
  if (!b) return null;
  var south = Number(b.getSouth());
  var west = Number(b.getWest());
  var north = Number(b.getNorth());
  var east = Number(b.getEast());
  if (!isFinite(south) || !isFinite(west) || !isFinite(north) || !isFinite(east)) return null;
  if (south > north || west > east) return null;
  // A small margin so a pan that ends a few pixels short still has tiles at
  // the edge ready (the same reason the base layer keeps a buffer ring).
  var padLat = Math.max(0.002, (north - south) * 0.08);
  var padLon = Math.max(0.002, (east - west) * 0.08);
  return [
    Math.max(-85, south - padLat),
    west - padLon,
    Math.min(85, north + padLat),
    east + padLon,
  ];
}

/**
 * The box the reader is heading toward: the padded viewport SHIFTED along the
 * pan by `fraction` of its own size.
 *
 * Shifted, not extended: the overlap with what was just stored is free (the
 * session Set skips it), and shifting is what reaches the NEXT screenful rather
 * than a margin around this one. Null when there is no direction to trust — no
 * previous view, a first settle, a jump of more than four viewports (that is a
 * search or a place lookup, not a drag), or movement under 1% of a viewport
 * (rounding, not intent).
 */
function _autoLookAheadBbox(bbox, prev, fraction) {
  if (!bbox || !prev || bbox.length < 4 || prev.length < 4) return null;
  var height = bbox[2] - bbox[0];
  var width = bbox[3] - bbox[1];
  if (!(height > 0) || !(width > 0)) return null;
  var dLat = ((bbox[0] + bbox[2]) - (prev[0] + prev[2])) / 2;
  var dLon = ((bbox[1] + bbox[3]) - (prev[1] + prev[3])) / 2;
  if (Math.abs(dLat) > height * 4 || Math.abs(dLon) > width * 4) return null;
  var ny = dLat / height;
  var nx = dLon / width;
  var len = Math.sqrt(nx * nx + ny * ny);
  if (!(len > 0.01)) return null;
  var lead = (Number.isFinite(fraction) ? fraction : 0.6);
  var shiftLat = (ny / len) * height * lead;
  var shiftLon = (nx / len) * width * lead;
  return [
    Math.max(-85, bbox[0] + shiftLat),
    Math.max(-180, bbox[1] + shiftLon),
    Math.min(85, bbox[2] + shiftLat),
    Math.min(180, bbox[3] + shiftLon),
  ];
}

function _autoCacheResult(rec, extra) {
  return Object.assign({
    state: rec.state,
    reason: rec.reason,
    attempted: 0,
    skipped: 0,
    urls: 0,
    predicted: 0,
    cached: 0,
    sessionTiles: _autoTouchedCount,
  }, extra || {});
}

/**
 * One auto-warm pass for a map record. Never rejects: this runs on a settle of
 * the view, and a failure is a skipped pass, not a broken map.
 */
function _autoWarm(rec, force) {
  var blocked = _autoCacheBlocked();
  if (blocked) {
    rec.state = 'skipped';
    rec.reason = blocked;
    return Promise.resolve(_autoCacheResult(rec));
  }
  if (!canStoreTiles(_tileCacheName())) {
    rec.state = 'skipped';
    rec.reason = 'cache-unavailable';
    return Promise.resolve(_autoCacheResult(rec));
  }
  if (rec.busy) {
    rec.reason = 'warm-in-flight';
    return Promise.resolve(_autoCacheResult(rec));
  }
  var bbox = _autoCacheBbox(rec.map);
  if (!bbox) {
    rec.state = 'skipped';
    rec.reason = 'no-bounds';
    return Promise.resolve(_autoCacheResult(rec));
  }
  var zoom = Math.floor(Number(rec.map.getZoom && rec.map.getZoom()) || 0);
  if (!(zoom > 0)) {
    rec.state = 'skipped';
    rec.reason = 'no-zoom';
    return Promise.resolve(_autoCacheResult(rec));
  }
  // The direction, read BEFORE this view becomes the last one. Only a pan has
  // one: the same zoom level, moved by more than noise but less than a jump.
  var ahead = (rec.lastZoom === zoom)
    ? _autoLookAheadBbox(bbox, rec.lastBbox, AUTO_CACHE.lookAheadFraction) : null;
  rec.lastBbox = bbox;
  rec.lastZoom = zoom;
  var tileId = activeTileId();
  var tile = tileConfig(tileId);
  var zoomMax = Math.min(tile.maxZoom || 19, zoom + AUTO_CACHE.extraZoomLevels);
  // Identity of the AREA (not of the gesture): panning a few pixels inside the
  // same rounded box is the same work, so the cooldown holds.
  var sig = tileId + '|' + zoom + '-' + zoomMax + '|'
    + bbox.map(function (n) { return n.toFixed(2); }).join(',');
  var now = Date.now();
  if (!force && rec.lastSig === sig && (now - rec.lastAt) < AUTO_CACHE.areaCooldownMs) {
    rec.state = 'skipped';
    rec.reason = 'area-fresh';
    return Promise.resolve(_autoCacheResult(rec));
  }
  if (_autoTouchedCount >= AUTO_CACHE.sessionTileCap) {
    rec.state = 'skipped';
    rec.reason = 'session-cap';
    return Promise.resolve(_autoCacheResult(rec));
  }
  var urls = _autoTileUrls(bbox, tile.url, zoom, zoomMax, AUTO_CACHE.maxTiles, tile.subdomains);
  // The leader comes SECOND, inside the same cap: the viewport the reader is
  // looking at (and the level they are about to zoom to) must never lose tiles
  // to a guess, so on a big view the look-ahead is simply what still fits.
  var predicted = 0;
  if (ahead) {
    var lookUrls = _autoTileUrls(ahead, tile.url, zoom, zoomMax, AUTO_CACHE.maxTiles, tile.subdomains);
    var seen = Object.create(null);
    for (var u0 = 0; u0 < urls.length; u0++) seen[urls[u0]] = 1;
    for (var u1 = 0; u1 < lookUrls.length && urls.length < AUTO_CACHE.maxTiles; u1++) {
      if (seen[lookUrls[u1]]) continue;
      seen[lookUrls[u1]] = 1;
      urls.push(lookUrls[u1]);
      predicted++;
    }
  }
  var fresh = [];
  for (var i = 0; i < urls.length; i++) {
    if (!_autoTouched[urls[i]]) fresh.push(urls[i]);
  }
  var skipped = urls.length - fresh.length;
  rec.lastSig = sig;
  rec.lastAt = now;
  if (!fresh.length) {
    rec.state = 'skipped';
    rec.reason = 'already-warmed';
    return Promise.resolve(_autoCacheResult(rec, { skipped: skipped, urls: urls.length, predicted: predicted }));
  }
  for (var j = 0; j < fresh.length; j++) {
    _autoTouched[fresh[j]] = 1;
    _autoTouchedCount++;
  }
  rec.busy = true;
  rec.state = 'warming';
  rec.reason = '';
  return warmTilesForBbox(bbox, {
    tileId: tileId,
    urls: fresh,
    minZoom: zoom,
    maxZoom: zoomMax,
    maxTiles: fresh.length,
    concurrency: AUTO_CACHE.concurrency,
    quiet: true,
  }).then(function (result) {
    rec.busy = false;
    rec.state = 'done';
    var stored = (result && typeof result.cached === 'number') ? result.cached : 0;
    rec.warmed += stored;
    return _autoCacheResult(rec, {
      attempted: fresh.length, skipped: skipped, urls: urls.length, predicted: predicted,
      cached: stored,
    });
  }, function (err) {
    rec.busy = false;
    rec.state = 'error';
    rec.reason = (err && err.message) ? String(err.message) : 'warm-failed';
    return _autoCacheResult(rec, {
      attempted: fresh.length, skipped: skipped, urls: urls.length, predicted: predicted,
    });
  });
}

/**
 * Keep one map's viewport warm in the background. Idempotent per map: the
 * second call returns the handle bound by the first (that is what lets the
 * opener and a basemap switch both ask without binding twice).
 *
 * opts: { force?: boolean, delayMs?: number }
 * Returns null when the map cannot be watched (no event API / no WeakMap).
 * The handle is `{ warmNow(delayMs) → Promise, stop(), state(), info() }`;
 * `warmNow` resolves with the pass's outcome, so a test can await it.
 */
export function autoCacheViewport(map, opts) {
  opts = opts || {};
  if (!_autoCacheRecords || !map || typeof map.on !== 'function'
      || typeof map.getBounds !== 'function') return null;
  var rec = _autoCacheRecords.get(map);
  if (rec) {
    if (opts.force) rec.handle.warmNow(0);
    return rec.handle;
  }
  rec = {
    map: map, busy: false, pending: false,
    state: 'idle', reason: '', warmed: 0, lastSig: '', lastAt: 0,
    // The previous settled view, for the pan-direction look-ahead.
    lastBbox: null, lastZoom: 0,
  };
  var timer = null;
  var waiters = [];
  var handle = null;

  function run() {
    timer = null;
    var settle = waiters.splice(0);
    var pass = _autoWarm(rec, opts.force === true);
    for (var i = 0; i < settle.length; i++) {
      try { settle[i](pass); } catch (_) { /* a waiter must not stop the pass */ }
    }
    pass.then(function () {
      // A pan that landed WHILE the pass was running could not schedule (the
      // record was busy); it is warmed on the next tick instead of being lost.
      if (rec.pending && !rec.busy) {
        rec.pending = false;
        schedule(AUTO_CACHE.debounceMs * 2);
      }
    });
  }

  function schedule(delay) {
    var promise = new Promise(function (resolve) { waiters.push(resolve); });
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, delay || 0));
    return promise;
  }

  function onMove() {
    if (rec.busy) { rec.pending = true; return; }
    schedule(AUTO_CACHE.debounceMs);
  }

  handle = {
    warmNow: function (delay) { return schedule(delay != null ? delay : 0); },
    stop: function () {
      if (timer) { clearTimeout(timer); timer = null; }
      waiters = [];
      try { map.off('moveend zoomend', onMove); } catch (_) { /* detached map */ }
      _autoCacheRecords.delete(map);
    },
    state: function () { return rec.state; },
    info: function () { return _autoCacheResult(rec); },
  };
  rec.handle = handle;
  _autoCacheRecords.set(map, rec);
  try { map.on('moveend zoomend', onMove); } catch (_) { /* not a Leaflet map */ }
  schedule(opts.delayMs != null ? opts.delayMs : AUTO_CACHE.bootDelayMs);
  return handle;
}

/* ── window.mapLeaflet surface (existing members, unchanged) ───────────── */
provide({
  activeTileId: activeTileId,
  tileOptions: tileOptions,
  bboxForPoints: bboxForPoints,
  routeBbox: routeBbox,
  tilesForBbox: tilesForBbox,
  countTilesForBbox: countTilesForBbox,
  checkCacheCoverage: checkCacheCoverage,
  warmTilesForBbox: warmTilesForBbox,
  warmRouteTiles: warmRouteTiles,
  isRouteCached: isRouteCached,
  deleteTilesForBbox: deleteTilesForBbox,
  clearRouteCache: clearRouteCache,
  autoCacheViewport: autoCacheViewport,
});
