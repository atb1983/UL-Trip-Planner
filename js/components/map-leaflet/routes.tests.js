/**
 * routes.mjs — the routes seam contract
 * ====================================
 *
 * Pairs with js/components/map-leaflet/routes.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/routes.tests.js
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

const win = loadSeam('js/components/map-leaflet/routes.mjs', coreWindow({}));
win.window_L = null;
checkSurface(win, {
  routeCoordsToLatLngs: 'function', createRoutePolyline: 'function',
  ensureJoinPane: 'function',
  flattenRouteSteps: 'function', buildStepMarkers: 'function',
}, 'routes.mjs');

check(JSON.stringify(win.mapLeaflet.routeCoordsToLatLngs([[3, 40], [4, 41], 'junk']))
  === '[[40,3],[41,4]]',
  'routeCoordsToLatLngs swaps GeoJSON [lon,lat] into Leaflet [lat,lon] and skips junk');
check(JSON.stringify(win.mapLeaflet.routeCoordsToLatLngs(null)) === '[]',
  'routeCoordsToLatLngs tolerates no input');

check(win.mapLeaflet.createRoutePolyline([[1, 2]], {}) === null,
  'createRoutePolyline refuses fewer than 2 points (no degenerate line)');
check(win.mapLeaflet.flattenRouteSteps({ properties: { segments: [{ steps: [1, 2] }, { steps: [3] }] } })
  .join(',') === '1,2,3', 'flattenRouteSteps flattens every segment in order');
check(win.mapLeaflet.flattenRouteSteps(null).length === 0, 'flattenRouteSteps tolerates no feature');

check(win.mapLeaflet.buildStepMarkers([], [], {}) === null,
  'buildStepMarkers draws nothing without coordinates (and without Leaflet)');

// With Leaflet present, the same seam produces the shared cyan visuals.
const winL = loadSeam('js/components/map-leaflet/routes.mjs', coreWindow({}), { L: undefined });
winL.L = L;
const line = winL.mapLeaflet.createRoutePolyline([[40, 3], [41, 4]], { dashArray: '4 4' });
check(line && line.style.color === '#06b6d4' && line.style.dashArray === '4 4',
  'createRoutePolyline uses the canonical route colour and only sets a dash when asked');
check(line.style.smoothFactor === 1.5,
  'a routed line is simplified at 1.5px, so every zoom step re-projects fewer vertices');
const steps = winL.mapLeaflet.buildStepMarkers(
  [[3, 40], [3.5, 40.5], [4, 41]],
  [{ way_points: [0, 1] }, { way_points: [1, 2] }], { maxMarkers: 8 });
check(steps && steps._layers.length === 2, 'buildStepMarkers builds one numbered marker per step');

// The join has to be visible OVER the path overlays without covering the pins.
check(winL.mapLeaflet.ensureJoinPane(null) === null,
  'ensureJoinPane refuses no map (a caller keeps its normal pane)');
const paneMap = {
  _panes: Object.create(null),
  getPane(n) { return this._panes[n] || null; },
  createPane(n) { this._panes[n] = { style: {} }; },
};
const paneName = winL.mapLeaflet.ensureJoinPane(paneMap);
check(paneName === 'mpJoinPane', 'ensureJoinPane hands back the pane NAME for a polyline option');
check(paneMap._panes.mpJoinPane.style.zIndex === '460',
  'the join pane sits above overlayPane (400) and below markerPane (600)');
check(winL.mapLeaflet.ensureJoinPane(paneMap) === 'mpJoinPane',
  'a second join reuses the pane');
check(Object.keys(paneMap._panes).length === 1, 'and creates only one pane');

report('map-leaflet/routes');
