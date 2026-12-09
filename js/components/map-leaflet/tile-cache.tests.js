/**
 * tile-cache.mjs — the tile-cache seam contract
 * ============================
 *
 * Pairs with js/components/map-leaflet/tile-cache.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/tile-cache.tests.js
 */

'use strict';

const path = require('path');
const { loadSeam, coreWindow, source } = require(
  path.join(__dirname, '..', '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

/** Every member a seam must put on the surface, with its expected typeof. */
function checkSurface(win, expected, seam) {
  const surface = win.mapLeaflet;
  for (const [name, kind] of Object.entries(expected)) {
    check(typeof surface[name] === kind,
      `${seam} registers ${name} (${kind}) on window.mapLeaflet`);
  }
  check(surface.__mapLeafletCore === true,
    `${seam} extends the CORE surface (stamp present)`);
}

// Mock Leaflet: only the calls the seams make, so a seam that reaches for
// something real fails loudly here instead of silently passing.
const L = {
  polyline: (latlngs, style) => ({ latlngs, style }),
  layerGroup: () => ({ _layers: [], addTo() { return this; }, addLayer(l) { this._layers.push(l); }, clearLayers() { this._layers = []; } }),
  circleMarker: (latlng, opts) => ({ latlng, opts, bindTooltip() { return this; } }),
};

const TILES = [{
  id: 'osm', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19,
}];
const win = loadSeam('js/components/map-leaflet/tile-cache.mjs',
  coreWindow({ getConfig: () => ({ tiles: TILES }) }));
const surface = win.mapLeaflet;

checkSurface(win, {
  activeTileId: 'function', tileOptions: 'function',
  routeBbox: 'function', bboxForPoints: 'function',
  tilesForBbox: 'function', countTilesForBbox: 'function', checkCacheCoverage: 'function',
  warmTilesForBbox: 'function', warmRouteTiles: 'function', isRouteCached: 'function',
  deleteTilesForBbox: 'function', clearRouteCache: 'function',
  autoCacheViewport: 'function',
}, 'tile-cache.mjs');

check(surface.activeTileId() === 'osm', 'activeTileId falls back to the configured default basemap');

// ── The configured basemap list (the ONE source of every tile picker) ──
// A picker that hardcodes ids cannot show a tile the config added; these pin the
// derivation the pickers read instead, including the fallbacks an entry that
// only carries id/name/url relies on.
const LIST_TILES = [
  { id: 'osm', name: 'OpenStreetMap', label: 'Street', icon: 'A', url: 'https://a/{z}/{x}/{y}.png' },
  { id: 'topo', name: 'OpenTopoMap (Hiking)', label: 'Topo', icon: 'B', url: 'https://b/{z}/{x}/{y}.png' },
  { id: 'relief', name: 'Esri World Shaded Relief', url: 'https://c/{z}/{x}/{y}.png' },
  { name: 'no id at all', url: 'https://d/{z}/{x}/{y}.png' },
];
const listWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
  coreWindow({ getConfig: () => ({ tiles: LIST_TILES }) }));
const list = listWin.mapLeaflet.tileOptions();
check(Array.isArray(list) && list.length === 3,
  'tileOptions returns the configured tiles in order and skips an entry with no id'
  + ' (got ' + JSON.stringify(list.map((o) => o.id)) + ')');
check(list.map((o) => o.id).join(',') === 'osm,topo,relief',
  'the config ORDER is preserved (the first entry is the boot/default basemap)');
check(list[0].label === 'Street' && list[0].icon === 'A',
  'a declared label/icon is used verbatim');
check(list[2].label === 'Esri World Shaded Relief' && list[2].icon === '',
  'an entry with no label falls back to its name, and no icon stays empty (never an invented glyph)');
check(list[2].name === 'Esri World Shaded Relief' && list[0].name === 'OpenStreetMap',
  'the long name travels with the option (tooltips/attribution can use it)');
const emptyWin = loadSeam('js/components/map-leaflet/tile-cache.mjs', coreWindow({ getConfig: () => ({}) }));
check(emptyWin.mapLeaflet.tileOptions().length === 0,
  'an empty/absent tile config yields no choices (the caller hides the picker)');

const bbox = surface.bboxForPoints([{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }]);
check(Array.isArray(bbox) && bbox.length === 4 && bbox[0] < 40 && bbox[2] > 40.1,
  'bboxForPoints pads the point hull so an area never sits flush on tile edges');

const opts = { tileId: 'osm', minZoom: 12, maxZoom: 16 };
check(surface.countTilesForBbox(bbox, opts) === surface.tilesForBbox(bbox, opts).length,
  'countTilesForBbox agrees with the URL list the warm actually fetches');
check(surface.countTilesForBbox(bbox, { ...opts, maxZoom: 12 })
  < surface.countTilesForBbox(bbox, opts),
  'a narrower zoom window costs fewer tiles');

// ── The MANUAL download is one URL per tile too ──────────────────────────
// It used to enumerate a/b/c so "the area is complete whatever the layer
// asks", storing the same image three times (2026-12-09). Leaflet's
// `_getSubdomain()` is `subdomains[abs(x + y) % n]`, so two of those three were
// never requested by the map: pure waste in bytes and cache entries.
const manualOpts = { tileId: 'osm', minZoom: 13, maxZoom: 13 };
const manualUrls = surface.tilesForBbox(bbox, manualOpts);
check(manualUrls.length === surface.countTilesForBbox(bbox, manualOpts),
  'the manual list is one URL per tile (got ' + manualUrls.length + ' URLs for '
  + surface.countTilesForBbox(bbox, manualOpts) + ' tiles)');
check(new Set(manualUrls.map((u) => String(u).replace(/^https:\/\/[^/]+\//, ''))).size === manualUrls.length,
  'no tile is listed twice under another {s} subdomain');
check(manualUrls.every((u) => {
  const m = String(u).match(/^https:\/\/([a-c])\.tile\.openstreetmap\.org\/13\/(\d+)\/(\d+)\.png$/);
  if (!m) return false;
  return m[1] === 'abc'[Math.abs(Number(m[2]) + Number(m[3])) % 3];
}), 'each stored URL is the host the layer will actually request');

check(JSON.stringify(surface.routeBbox({ waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] }).length)
  === '4', 'routeBbox derives the area from a route transport of waypoints');
check(surface.routeBbox({ waypoints: [] }) === null, 'routeBbox reports no area for an empty route');

(async () => {
  // No Cache API in this sandbox: the seam must report cache-unavailable rather
  // than inventing coverage, and the delete path must stay a safe no-op.
  const cov = await surface.checkCacheCoverage(bbox, opts);
  check(cov.state === 'missing' && cov.cacheUnavailable === true,
    'checkCacheCoverage reports missing + cacheUnavailable without the Cache API');
  check(await surface.isRouteCached({ waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] }, opts)
    === 'missing', 'isRouteCached resolves missing without the Cache API');
  const del = await surface.deleteTilesForBbox(bbox, opts);
  check(del.deleted === 0 && del.cacheUnavailable === true,
    'deleteTilesForBbox is a safe no-op without the Cache API');
  const cleared = await surface.clearRouteCache({ waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] }, opts);
  check(cleared && cleared.deleted === 0, 'clearRouteCache resolves a safe no-op without the Cache API');

  // ── Diagnostics (the warm's only visible channel) ──────────────────────
  // Logger's info/debug are SUPPRESSED once window.__APP_MODE is 'production'
  // (the build stamps it), so these lines go through console.warn. Loaded with
  // the REAL Cache/fetch surface a browser has, minus the service worker.
  const capture = (sink) => ({
    log() {}, error() {},
    warn(...args) { sink.push(args.filter((a) => typeof a === 'string').join(' ')); },
  });
  const browserGlobals = (sink) => ({
    console: capture(sink),
    OfflineCache: {
      TILE_CACHE: 'td-tiles-v1',
      // The REAL predicate (js/offline-cache.mjs): a content type that is not
      // image/* must never be stored — a tile host answers a rate-limited
      // request with an HTML page, and caching that poisons the area.
      isImageContentType: (v) => typeof v === 'string' && /^image\//i.test(v),
    },
    navigator: { serviceWorker: {} },
    caches: { open: () => Promise.resolve({
      match: () => Promise.resolve(undefined),
      put: () => Promise.resolve(),
      delete: () => Promise.resolve(false),
    }) },
    Response: function Response() {},
  });

  // No Cache Storage: the warm must SAY it cannot store anything.
  const noStoreLines = [];
  const noStoreWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }), { console: capture(noStoreLines) });
  const noStoreResult = await noStoreWin.mapLeaflet.warmTilesForBbox(bbox, opts);
  check(noStoreResult.cacheUnavailable === true
    && noStoreLines.some((l) => l.includes('warm aborted') && l.includes('Cache Storage')),
    'a warm with no Cache Storage reports why nothing could be stored: '
    + JSON.stringify(noStoreLines));

  // A tile template that is NOT a web URL is the browser's
  // "Content at http://… may not load or link to file:///" security error. The
  // diagnostics must name the offending URL instead of leaving a silent
  // tile-by-tile failure.
  const FILE_TILES = [{ id: 'local', url: 'file:///Users/me/tiles/{z}/{x}/{y}.png', maxZoom: 19 }];
  const fileLines = [];
  const fileWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: FILE_TILES }) }), Object.assign(browserGlobals(fileLines), {
      // The browser REFUSES a file:// subresource from an http page.
      fetch: (url) => (/^https?:\/\//i.test(url)
        ? Promise.resolve({ ok: true, status: 200, headers: { get: () => 'image/png' },
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })
        : Promise.reject(new Error('blocked: content may not load file:///'))),
    }));
  const fileResult = await fileWin.mapLeaflet.warmTilesForBbox(bbox,
    { tileId: 'local', minZoom: 12, maxZoom: 12, maxTiles: 3 });
  check(fileLines.some((l) => l.includes('NON-WEB TILE URL') && l.includes('file:///')),
    'a non-web tile template is named as the file:// cause, with its URL: '
    + JSON.stringify(fileLines));
  check(fileLines.some((l) => l.includes('tile failed') && l.includes('file:///')),
    '...and each refused tile reports its URL with the reason');
  check(fileResult.failed > 0, 'the refused tiles count as failures, never as cached');

  // A failing tile that IS a web URL still explains itself (tile hosts answer
  // rate-limited requests with an HTML page — the classic silent failure).
  const htmlLines = [];
  const htmlWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }), Object.assign(browserGlobals(htmlLines), {
      fetch: () => Promise.resolve({ ok: true, status: 200,
        headers: { get: () => 'text/html' }, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) }),
    }));
  const htmlResult = await htmlWin.mapLeaflet.warmTilesForBbox(bbox,
    { tileId: 'osm', minZoom: 12, maxZoom: 12, maxTiles: 2 });
  check(htmlLines.some((l) => l.includes('not an image') && l.includes('text/html')),
    'an HTML answer from the tile host is reported as "not an image" with its content type: '
    + JSON.stringify(htmlLines));
  check(htmlResult.cached === 0 && htmlResult.failed > 0,
    'HTML answers never count as cached tiles (the poisoned-cache rule)');

  // ── Viewport auto-cache (background tile pre-warm) ──────────────────────
  // The feature's whole point is that it is CHEAP: one URL per tile (the host
  // Leaflet itself picks), deduped across the session, quiet, and off on a
  // metered/slow/offline device. These pin those four properties.
  const tileStore = new Map();
  const autoFetches = [];
  const autoWarn = [];
  const autoCaches = {
    open: () => Promise.resolve({
      match: (u) => Promise.resolve(tileStore.has(String(u)) ? { ok: true } : undefined),
      put: (u) => { tileStore.set(String(u), 1); return Promise.resolve(); },
      delete: (u) => Promise.resolve(tileStore.delete(String(u))),
    }),
  };
  const autoGlobals = (over) => Object.assign(browserGlobals(autoWarn), {
    caches: autoCaches,
    fetch: (url) => {
      autoFetches.push(String(url));
      return Promise.resolve({
        ok: true, status: 200, headers: { get: () => 'image/png' },
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      });
    },
  }, over || {});
  const fakeMap = () => {
    const handlers = {};
    return {
      handlers,
      getZoom: () => 13,
      getBounds: () => ({
        getSouth: () => 40.0, getWest: () => -3.0,
        getNorth: () => 40.2, getEast: () => -2.8,
      }),
      on: (ev, fn) => { String(ev).split(' ').forEach((e) => { handlers[e] = fn; }); },
      off: (ev) => { String(ev).split(' ').forEach((e) => { delete handlers[e]; }); },
    };
  };
  const autoWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }), autoGlobals());
  const autoMap = fakeMap();
  const autoHandle = autoWin.mapLeaflet.autoCacheViewport(autoMap, { delayMs: 0 });
  check(autoHandle && typeof autoHandle.warmNow === 'function',
    'autoCacheViewport binds a map and returns a handle');
  check(autoWin.mapLeaflet.autoCacheViewport(autoMap) === autoHandle,
    'a second call for the same map returns the SAME handle (no double bind)');
  check(!!autoMap.handlers.moveend && !!autoMap.handlers.zoomend,
    'the handle listens to moveend + zoomend (a settled view is what warms)');

  const autoPass = await autoHandle.warmNow(0);
  check(autoPass && autoPass.state === 'done' && autoPass.attempted > 0,
    'the first settle warms the viewport: ' + JSON.stringify(autoPass));
  check(tileStore.size === autoPass.attempted,
    'every warmed tile landed in the shared tile cache (' + tileStore.size + '/' + autoPass.attempted + ')');
  const tileKeys = [...tileStore.keys()].map((u) => u.replace(/^https:\/\/[^/]+\//, ''));
  check(new Set(tileKeys).size === tileKeys.length,
    'ONE URL per tile — the viewport warm never stores the same tile under every {s} subdomain');
  check(autoWarn.length === 0,
    'the background warm is quiet (no diagnostic lines): ' + JSON.stringify(autoWarn));

  const again = await autoHandle.warmNow(0);
  check(again.attempted === 0 && (again.reason === 'area-fresh' || again.reason === 'already-warmed'),
    'a repeat over the same view is skipped, not re-fetched: ' + JSON.stringify(again));

  // ── Predictive warming: next zoom + the direction of the pan ──────────
  // Warming only the viewport stores exactly the tiles the reader has finished
  // looking at: the first pan reveals a strip that was never fetched. The warm
  // therefore leads the gesture — the padded box shifted along the movement —
  // and always includes the next zoom level, which is the one a pinch asks for.
  const dirStore = new Map();
  const dirFetches = [];
  const dirWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }),
    Object.assign(browserGlobals([]), {
      caches: { open: () => Promise.resolve({
        match: (u) => Promise.resolve(dirStore.has(String(u)) ? { ok: true } : undefined),
        put: (u) => { dirStore.set(String(u), 1); return Promise.resolve(); },
        delete: (u) => Promise.resolve(dirStore.delete(String(u))),
      }) },
      fetch: (url) => {
        dirFetches.push(String(url));
        return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'image/png' },
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
      },
    }));
  const view = { s: 40.0, w: -3.0, n: 40.2, e: -2.8 };
  let viewZoom = 13;
  const panMap = {
    getZoom: () => viewZoom,
    getBounds: () => ({ getSouth: () => view.s, getWest: () => view.w,
      getNorth: () => view.n, getEast: () => view.e }),
    on() {}, off() {},
  };
  const panHandle = dirWin.mapLeaflet.autoCacheViewport(panMap, { delayMs: 0 });
  const firstPass = await panHandle.warmNow(0);
  check(firstPass.predicted === 0,
    'a first settle predicts no direction (there is no previous view)');
  check(dirFetches.some((u) => /\/14\//.test(u)),
    'the settle warms the NEXT zoom level (what a pinch is about to request)');
  check([...dirStore.keys()].every((u) => dirFetches.indexOf(u) !== -1),
    'everything stored came from a URL the warm actually fetched');

  const beforePan = dirFetches.length;
  view.w = -2.6; view.e = -2.4;   // drag east, ~2 viewports
  const panPass = await panHandle.warmNow(0);
  const panUrls = dirFetches.slice(beforePan);
  const tileX = (lon, z) => Math.floor((lon + 180) / 360 * Math.pow(2, z));
  const eastX = tileX(view.e, 13);
  const westX = tileX(view.w, 13);
  const xOf = (u) => {
    const m = String(u).match(/^https:\/\/[a-c]\.tile\.openstreetmap\.org\/(\d+)\/(\d+)\//);
    return m ? { z: Number(m[1]), x: Number(m[2]) } : null;
  };
  check(panPass.predicted > 0 && panUrls.some((u) => {
    const p = xOf(u);
    return p && p.z === 13 && p.x > eastX;
  }), 'a pan warms the tiles BEYOND the leading edge — where the reader is heading');
  check(panUrls.every((u) => {
    const p = xOf(u);
    return !p || p.x >= westX;
  }), '...and nothing behind the pan (the leader shifts, it does not widen both ways)');
  check(panUrls.some((u) => {
    const p = xOf(u);
    return p && p.z === 14 && p.x > eastX;
  }), 'the leader carries its next zoom level too, at the same cap');

  const beforeZoom = dirFetches.length;
  viewZoom = 14;
  const zoomPass = await panHandle.warmNow(0);
  check(zoomPass.predicted === 0,
    'a zoom is not a pan: no sideways guess is stored for it');
  check(dirFetches.slice(beforeZoom).some((u) => /\/15\//.test(u)),
    '...but the new level still warms its own next zoom');

  const saveWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }),
    autoGlobals({ navigator: { serviceWorker: {}, onLine: true, connection: { saveData: true } } }));
  const savePass = await saveWin.mapLeaflet.autoCacheViewport(fakeMap(), { delayMs: 0 }).warmNow(0);
  check(savePass.state === 'skipped' && savePass.reason === 'save-data',
    'Save-Data switches the background warm off: ' + JSON.stringify(savePass));

  const slowWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }),
    autoGlobals({ navigator: { serviceWorker: {}, onLine: true, connection: { effectiveType: '2g' } } }));
  const slowPass = await slowWin.mapLeaflet.autoCacheViewport(fakeMap(), { delayMs: 0 }).warmNow(0);
  check(slowPass.state === 'skipped' && slowPass.reason === 'slow-network',
    'a 2G-class link is not warmed: ' + JSON.stringify(slowPass));

  const offWin = loadSeam('js/components/map-leaflet/tile-cache.mjs',
    coreWindow({ getConfig: () => ({ tiles: TILES }) }),
    autoGlobals({ isOfflineSupportAllowed: () => false }));
  const offPass = await offWin.mapLeaflet.autoCacheViewport(fakeMap(), { delayMs: 0 }).warmNow(0);
  check(offPass.state === 'skipped' && offPass.reason === 'offline-support-off',
    'offline support switched off also switches the warm off: ' + JSON.stringify(offPass));

  // Policy (AGENTS §4.5): a diagnostic may name a public tile URL, never the
  // user's coordinates.
  const allLines = noStoreLines.concat(fileLines, htmlLines).join(' ');
  check(!/\b(lat|lon|latitude|longitude)\b/i.test(allLines) && !/40\.0/.test(allLines),
    'no diagnostic line carries the bbox/coordinates');
  check(noStoreLines.concat(fileLines, htmlLines).every((l) => l.startsWith('[tile-cache] ')),
    'every diagnostic line is tagged [tile-cache]');

  report('map-leaflet/tile-cache');
})();
