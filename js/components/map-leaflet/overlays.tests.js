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
}, 'overlays.mjs');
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

// The one async check LAST, so report() sees every synchronous result.
Promise.all([noMap.toggleOmRainLayer(), noMap.toggleRainViewerLayer()]).then(function (res) {
  check(res[0] === false && res[1] === false,
    'rain toggles resolve false when there is no live map instance');
  report('map-leaflet/overlays');
}, function (err) {
  failures.push('rain toggles rejected instead of resolving false: ' + err);
  report('map-leaflet/overlays');
});
