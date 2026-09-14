/**
 * exporters.mjs — the exporters seam contract
 * ==============================
 *
 * Pairs with js/components/map-leaflet/exporters.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/exporters.tests.js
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

const win = loadSeam('js/components/map-leaflet/exporters.mjs', coreWindow({}));
const surface = win.mapLeaflet;

checkSurface(win, { buildGpx: 'function', downloadTextFile: 'function', renderPdfMapImage: 'function' },
  'exporters.mjs');

check(surface.buildGpx({}) === null, 'buildGpx refuses an empty route (no empty GPX file)');
const gpx = surface.buildGpx({
  name: 'A & B <loop>',
  waypoints: [{ lat: 40, lon: -3, name: 'Start & "end"', elev: 1200.44 }],
});
check(gpx.indexOf('creator="UL Trip Planner"') !== -1,
  'buildGpx writes the canonical GPX creator');
check(gpx.indexOf('A &amp; B &lt;loop&gt;') !== -1 && gpx.indexOf('Start &amp; &quot;end&quot;') !== -1,
  'buildGpx escapes user-controlled names in XML text');
check(gpx.indexOf('<ele>1200.4</ele>') !== -1, 'buildGpx writes per-point elevation when the route has it');

const geom = surface.buildGpx({ track: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] });
check((geom.match(/<trkpt /g) || []).length === 2,
  'buildGpx writes the full track geometry when supplied (not just the stops)');

check(surface.downloadTextFile({ filename: 'x.gpx', text: null }) === undefined,
  'downloadTextFile skips a null body instead of writing an empty blob');
let clicked = 0;
const win2 = loadSeam('js/components/map-leaflet/exporters.mjs', coreWindow({}), {
  document: {
    head: { appendChild() {} },
    body: { contains: () => true, appendChild() {}, removeChild() {} },
    getElementById: () => null,
    createElement: () => ({ appendChild() {}, setAttribute() {}, click() { clicked++; } }),
  },
});
win2.mapLeaflet.downloadTextFile({ filename: 'route.gpx', text: '<gpx/>' });
check(clicked === 1, 'downloadTextFile triggers exactly one download click');

(async () => {
  // No canvas + no tiles in this sandbox → the PDF renderer must resolve null
  // (callers fall back to a vector schematic) instead of throwing.
  const img = await surface.renderPdfMapImage([{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }]);
  check(img === null, 'renderPdfMapImage resolves null when it cannot rasterise (never throws)');
  report('map-leaflet/exporters');
})();
