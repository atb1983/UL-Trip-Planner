/**
 * overlays.mjs — the overlays seam contract
 * ================================
 *
 * Pairs with js/components/map-leaflet/overlays.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/overlays.tests.js
 */

'use strict';

const path = require('path');
const { loadSeam, coreWindow, source } = require(
  path.join(__dirname, '..', '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));
// The ownership registry the teardown is derived from — both the seam and the
// audit read it, so the tests assert against the SAME table (not a copy).
const registryModule = require('./overlay-ownership.mjs');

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
  // addTo() registers with the map, like the real Leaflet does — otherwise a
  // "was it removed?" assertion would pass without anything ever having been
  // attached.
  layerGroup: () => ({
    _layers: [],
    addTo(map) { if (map && typeof map.addLayer === 'function') map.addLayer(this); return this; },
    addLayer(l) { this._layers.push(l); return this; },
    clearLayers() { this._layers = []; return this; },
  }),
  circleMarker: (latlng, opts) => ({ latlng, opts, bindTooltip() { return this; } }),
};

const fakeMap = {
  _layers: {},
  addLayer(l) { this._layers[Object.keys(this._layers).length] = l; },
  removeLayer(l) { for (const k of Object.keys(this._layers)) if (this._layers[k] === l) delete this._layers[k]; },
  hasLayer(l) { return Object.values(this._layers).indexOf(l) !== -1; },
  removeLayer_calls: 0,
};
const win = loadSeam('js/components/map-leaflet/overlays.mjs',
  coreWindow({ mapInstance: fakeMap }), { L });
const surface = win.mapLeaflet;

checkSurface(win, {
  toggleOmRainLayer: 'function', omRainLayerState: 'function', toggleRainViewerLayer: 'function',
  rainViewerLayerState: 'function', renderGpsTrail: 'function', clearGpsTrail: 'function',
  renderSightLines: 'function', clearSightLines: 'function', clearRouteOverlays: 'function',
  clearConsumerOverlays: 'function', localPathsStatus: 'function',
}, 'overlays.mjs');
check(surface.localPathsStatus().state === 'idle',
  'localPathsStatus reports the overlay idle before it is enabled');
check(typeof surface.omRainUrl === 'string'
  && surface.omRainUrl.indexOf('om://https://openmeteo.s3.amazonaws.com/') === 0,
  'omRainUrl exposes the Open-Meteo overlay template (the original surface name)');

check(surface.omRainLayerState() === false && surface.rainViewerLayerState() === false,
  'both overlay switches report off before they are toggled');

// No map instance → the toggles must resolve false instead of throwing. Both
// return Promise<boolean>, so the assertion waits on them (checked at the end).
const noMap = loadSeam('js/components/map-leaflet/overlays.mjs',
  coreWindow({ mapInstance: null }), { L }).mapLeaflet;

check(surface.renderGpsTrail({ trail: [[1, 2], [3, 4]], offTrail: [{ lat: 5, lon: 6 }] }) === true,
  'renderGpsTrail draws into the live map');
surface.clearGpsTrail();
check(Object.keys(fakeMap._layers).length === 0, 'clearGpsTrail removes the trail group');
check(surface.renderSightLines([{ from: { lat: 1, lon: 2 }, to: { lat: 3, lon: 4 } }]) === true,
  'renderSightLines draws the bearing lines');
surface.clearSightLines();
check(Object.keys(fakeMap._layers).length === 0, 'clearSightLines removes the sight-line group');

// The stale-layer guard every route consumer relies on before drawing.
const stale = Object.assign(fakeMap, {
  _mpWpGroup: L.layerGroup(), _srPreviewGroup: L.layerGroup(), _mpRoute: L.polyline([[1, 2], [3, 4]]),
});
const removed = surface.clearRouteOverlays(stale);
check(removed === 3, 'clearRouteOverlays drops every known route overlay (waypoints · route · preview)');
check(stale._mpWpGroup === null && stale._srPreviewGroup === null && stale._mpRoute === null,
  'clearRouteOverlays nulls the references so nothing can re-add a stale layer');

// ─── Ownership registry: the OPEN-time reset ─────────────────────────────
// Every member the registry declares as surface content or tool output must be
// reachable from the open-time reset, or a surface silently inherits the
// previous one (the reported route-in-the-location-preview bug).
const ownership = registryModule.SHARED_MAP_LAYER_OWNERSHIP;
const routeKeys = ownership.filter((e) => e.reset === 'route' && e.kind === 'layer').map((e) => e.key);
const openKeys = ownership.filter((e) => e.reset === 'open' && e.kind === 'layer').map((e) => e.key);
const handlerKeys = ownership.filter((e) => e.kind === 'handler').map((e) => e.key);

// A map instance carrying EVERY registered member at once — the worst case a
// surface can inherit.
const dirty = Object.assign(fakeMap, {});
for (const k of routeKeys.concat(openKeys)) dirty[k] = L.layerGroup();
const offCalls = [];
dirty.off = (ev, fn) => { offCalls.push(ev + ':' + (fn === dirty[handlerKeys[0]] ? 'drawHandler' : 'other')); };
let hookRan = 0;
dirty._tdResetOwnLayers = () => { hookRan++; };
for (const k of handlerKeys) dirty[k] = () => {};

// The module-owned groups (GPS trail · sight lines) attach themselves to the
// map, so track what is on it and prove the reset removes it.
surface.renderGpsTrail({ trail: [[1, 2], [3, 4]] });
surface.renderSightLines([{ from: { lat: 1, lon: 2 }, to: { lat: 3, lon: 4 } }]);
const moduleGroups = Object.values(fakeMap._layers);
const openRemoved = surface.clearConsumerOverlays(dirty);
check(openRemoved === routeKeys.length,
  'clearConsumerOverlays drops every registered route layer (' + routeKeys.length + ' keys, got ' + openRemoved + ')');
check(routeKeys.every((k) => dirty[k] === null),
  'every route-policy member is nulled');
check(hookRan === 1,
  'the registered reset hook runs exactly once (the opener clears its own tool layers)');
check(offCalls.some((c) => c.indexOf('click:') === 0),
  'registered map handlers are UNBOUND, not just forgotten (draw mode stops dropping pins)');
check(moduleGroups.length === 2 && moduleGroups.every((g) => Object.values(fakeMap._layers).indexOf(g) === -1),
  'the module-owned GPS-trail and sight-line groups are removed from the map by the open-time reset');
// 'preference' members are the user's global map choices: they must survive.
const prefs = ownership.filter((e) => e.reset === 'preference' && e.kind === 'layer').map((e) => e.key);
const prefMap = Object.assign(fakeMap, {});
for (const k of prefs) prefMap[k] = L.layerGroup();
prefMap._tdResetOwnLayers = () => {};
surface.clearConsumerOverlays(prefMap);
check(prefs.every((k) => prefMap[k] !== null),
  "'preference' members (basemap · precipitation · radar) survive the open-time reset");
// Only layer keys are removed by the reset — flags/hooks are state, not layers.
check(surface.clearRouteOverlays(Object.assign({ removeLayer() {} }, {})) === 0,
  'clearRouteOverlays is a no-op on a clean map (idempotent redraws)');

// ─── The request budget: serve what we hold, remember a refusal ─────────
// User report 2026-12-08: "the local path seems to work but only once or
// twice". Every view change asked Overpass and then the OSM API (4 tiles a
// time), and the third area got 429 for every tile — including the join's. The
// overlay must therefore answer from what it already holds, and a refusal must
// cost a pause rather than another request.
const stackSrc = source();
check(/if \(_localPathsCache\[key\]\) \{\n    _paintLocalPaths/.test(stackSrc),
  'an exact view is painted from memory (no request)');
check(/var covered = _lpCoveringView\(box\);/.test(stackSrc)
  && /_paintLocalPaths\(covered\.elements, 'cache'\);/.test(stackSrc),
  'a view INSIDE an answer we already hold needs no request (panning is free)');
check(/_loadPathStore\(\)\.then\(function \(\) \{[\s\S]{0,300}_lpCoveringView\(box\)/.test(stackSrc),
  'the device store is consulted before a request, so a previous session counts');
check(/if \(_pathsCooling\(\)\) \{[\s\S]{0,200}_localPathsLastKey = '';/.test(stackSrc),
  'a refusal is remembered AND the view released, so it can be retried after the pause');
check(/_notePathsSuccess\(\);/.test(stackSrc) && /_notePathsFailure\(msg\);/.test(stackSrc),
  'a real answer resets the budget and a failure spends it');
check(/concurrency: 2,[\s\S]{0,60}maxRequests: 24/.test(stackSrc),
  'the OSM API is asked two tiles at a time, bounded (bursts are what its 429 punishes)');
// Public Overpass instances answer 502 with "all query workers are busy and the
// request queue is full … retry with exponential backoff" (user log
// 2026-12-09, both overpass-api.de mirrors). A flat minute per failure re-asks a
// congested service; the cooldown doubles per host and honours its own hint.
check(/_overpassFailStreak\[url\] = 0/.test(stackSrc) && /_coolOverpassHost\(url, err\)/.test(stackSrc),
  'a real answer resets a host\u2019s streak and a refusal cools it down');
check(/OVERPASS_COOLDOWN_MS \* Math\.pow\(2, streak - 1\)/.test(stackSrc)
  && /OVERPASS_COOLDOWN_MAX_MS/.test(stackSrc),
  'repeated refusals from one host wait twice as long each time, capped');
check(/_retryAfterMs\(resp\)/.test(stackSrc) && /headers\.get\('Retry-After'\)/.test(stackSrc),
  'the host\u2019s own Retry-After is honoured instead of guessed at');
check(/every Overpass instance failed recently[\s\S]{0,140}_overpassLastReason/.test(stackSrc),
  'the family refusal carries the last host\u2019s words, so capacity is not read as a bad answer');
check(/function _schedulePathsRetry/.test(stackSrc) && /_schedulePathsRetry\(\);/.test(stackSrc),
  'the overlay asks again once its backoff expires, instead of waiting for a pan');
check(/if \(_pathsRetryTimer && typeof _pathsRetryTimer\.unref === 'function'\) _pathsRetryTimer\.unref\(\);/.test(stackSrc),
  'the retry timer cannot keep a Node process (tests) alive');

// ─── Draw cost: one canvas, not one node per way ─────────────────────────
// "zooming in and out or dragging is not very smooth" (user report
// 2026-12-08): hundreds of ways were hundreds of SVG paths plus a tooltip node
// each, and every zoom step re-projected them all.
check(/var renderer = _localPathsRenderer\(/.test(stackSrc)
  && /style\.renderer = renderer;/.test(stackSrc),
  'the ways share ONE canvas renderer instead of a <path> each');
check(/LOCAL_PATHS_INTERACTIVE_MAX = 250/.test(stackSrc)
  && /style\.interactive = false;/.test(stackSrc),
  'a big answer is not hit-tested on every mouse move');
check(/style\.smoothFactor = 1\.5;/.test(stackSrc),
  'the ways are simplified, so a zoom step has fewer vertices to project');
check(/_localPathsCanvas = null;/.test(stackSrc),
  'the canvas is dropped with the map it was made on');
check(/if \(state === _localPathsState && nextError === _localPathsError\) return;/.test(stackSrc),
  'an unchanged status is not announced (a pan must not re-snap the join)');
check(/_notifyPathData\(source \|\| 'cache'\)/.test(stackSrc),
  'new geometry announces itself once, from the paint that drew it');
// ONE lane for both consumers: the storm of 2026-12-08 was the overlay and the
// join each starting a 4-tile job at the same moment, before any 429 came back.
check(/var _pathsInFlight = false;/.test(stackSrc) && /function _pathsBeginRequest\(\)/.test(stackSrc)
  && /function _pathsRequestAllowed\(\)/.test(stackSrc),
  'path data has one request lane, not one budget per caller');
check(/if \(!_pathsRequestAllowed\(\)\) \{ _localPathsLastKey = ''; return; \}/.test(stackSrc),
  'the overlay stands down while another path request is in flight');
// A trail is consecutive fixes: a paused track leaves a GAP, not a chord
// across the map (user report 2026-12-08: a solid straight line drawn beside
// the route).
check(/function splitTrailByGaps\(pts, maxGapM\)/.test(stackSrc)
  && /splitTrailByGaps\(layers\.trail\)/.test(stackSrc)
  && /splitTrailByGaps\(layers\.snapped\)/.test(stackSrc),
  'the trail breaks at a gap instead of drawing a straight jump between fixes');
// A leg the router answered is kept on the device as an Overpass-shaped way, so
// the next session routes over it without a request.
check(/savePathView\(OSRM_STORE_KEY/.test(stackSrc) && /_osrmStoreElements/.test(stackSrc)
  && /lists\.push\(_osrmStoreElements\)/.test(stackSrc),
  'an answered leg is persisted (and read back) as path geometry');
check(/var heldBox = \{/.test(stackSrc) && /if \(_lpCoveringView\(heldBox\)\) return;/.test(stackSrc),
  'a join asks for its corridor unless that exact area is already held (switched-on overlay is not coverage)');
check(/_pathsEndRequest\(\);/.test(stackSrc),
  'the lane is released when a request settles (success or failure)');
// The reference overlays do not load tiles DURING a drag: five raster layers
// each fetching, decoding and fading a dozen tiles per pan is the pan cost.
check(/function REFERENCE_TILE_OPTS\(opts\)[\s\S]{0,300}?o\.updateWhenIdle = true;/.test(stackSrc)
  && (stackSrc.match(/REFERENCE_TILE_OPTS\(/g) || []).length >= 6,
  'every reference overlay (routes, labels, roads) waits for the drag to settle');

// ── OSRM: the join's keyless router fallback ─────────────────────────────
// Asked ONLY when the downloaded ways cannot route a leg (the case while the
// Overpass mirrors answer 502), so the free local geometry always wins. Loaded
// in its own sandbox with a stub fetch: the request path is exercised with no
// network, and the composed line is read back synchronously.
const osrmCalls = [];
const osrmWin = loadSeam('js/components/map-leaflet/overlays.mjs',
  coreWindow({ mapInstance: fakeMap }), {
    L,
    fetch: (url) => {
      osrmCalls.push(url);
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          routes: [{ geometry: { coordinates: [[-3.7, 40.4], [-3.71, 40.41], [-3.72, 40.42]] } }],
        }),
      });
    },
    AbortController: function AbortController() { this.signal = {}; this.abort = function () {}; },
  });
const osrmSurface = osrmWin.mapLeaflet;
const osrmPts = [[40.4, -3.7], [40.42, -3.72]];
check(typeof osrmSurface.osrmJoinPath === 'function'
  && typeof osrmSurface.ensureJoinRoute === 'function',
  'the surface exposes the router fallback the join asks for');
check(osrmSurface.osrmJoinPath(osrmPts) === null,
  'a leg the router has not answered is not invented');
check(osrmSurface.ensureJoinRoute(osrmPts) === true
  && osrmSurface.osrmJoinPath(osrmPts) === null,
  'queueing a leg starts the request without answering the paint that needs the line');
const osrmDone = new Promise((resolve) => setTimeout(resolve, 30)).then(() => {
  const routed = osrmSurface.osrmJoinPath(osrmPts);
  check(osrmCalls.length === 1
    && osrmCalls[0].indexOf('https://routing.openstreetmap.de/routed-foot/route/v1/driving/'
      + '-3.70000,40.40000;-3.72000,40.42000') === 0,
    'one leg is one keyless request: the foot profile at the leg\u2019s own coordinates');
  check(Array.isArray(osrmSurface.osrmLegPath(osrmPts[0], osrmPts[1]))
    && osrmSurface.osrmLegPath(osrmPts[0], [1, 1]) === null,
    'a cached leg is readable on its own, and an unknown leg is not invented');
  check(Array.isArray(routed) && routed.length === 3
    && routed[0][0] === 40.4 && routed[2][0] === 40.42,
    'the answered geometry composes into the join line, endpoints included');
  check(osrmSurface.ensureJoinRoute(osrmPts) === false && osrmCalls.length === 1,
    'a cached leg is never asked for twice');
});

// The one async check LAST, so report() sees every synchronous result.
Promise.all([noMap.toggleOmRainLayer(), noMap.toggleRainViewerLayer(), osrmDone]).then(function (res) {
  check(res[0] === false && res[1] === false,
    'rain toggles resolve false when there is no live map instance');
  report('map-leaflet/overlays');
}, function (err) {
  failures.push('rain toggles rejected instead of resolving false: ' + err);
  report('map-leaflet/overlays');
});
