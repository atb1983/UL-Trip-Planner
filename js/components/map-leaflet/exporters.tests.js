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
check(gpx.indexOf('creator="Trip Dialer"') !== -1,
  'buildGpx writes the canonical GPX creator');
check(gpx.indexOf('A &amp; B &lt;loop&gt;') !== -1 && gpx.indexOf('Start &amp; &quot;end&quot;') !== -1,
  'buildGpx escapes user-controlled names in XML text');
check(gpx.indexOf('<ele>1200.4</ele>') !== -1, 'buildGpx writes per-point elevation when the route has it');

const geom = surface.buildGpx({ track: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] });
check((geom.match(/<trkpt /g) || []).length === 2,
  'buildGpx writes the full track geometry when supplied (not just the stops)');

// v13 §27.1 — a POI's type and the route's directions survive the export.
const poi = surface.buildGpx({
  name: 'POI route',
  waypoints: [
    { lat: 40, lon: -3, name: 'Spring', desc: 'Water source' },
    { lat: 41, lon: -4, name: 'Camp', desc: '<Camp> & "tent"' },
  ],
});
check(poi.indexOf('<desc>Water source</desc>') !== -1,
  'buildGpx writes a POI type as <desc> on its trkpt');
check(poi.indexOf('<desc>&lt;Camp&gt; &amp; &quot;tent&quot;</desc>') !== -1,
  'the <desc> value is XML-escaped (a user label is an output boundary)');
check(poi.indexOf('<desc>') === -1 || (poi.match(/<desc>/g) || []).length === 2,
  'a point with no type gets no empty <desc>');

const noSteps = surface.buildGpx({ waypoints: [{ lat: 1, lon: 2 }] });
check(noSteps.indexOf('ul:steps') === -1 && noSteps.indexOf('xmlns:ul') !== -1,
  'the ul namespace is declared but no empty <ul:steps> block is written');
const withSteps = surface.buildGpx({
  waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }],
  steps: [
    { instruction: 'Turn left & <keep> going', distance: 150.4, type: 0 },
    { instruction: 'Arrive at camp', distance: 2000, type: 10 },
  ],
});
check(withSteps.indexOf('<extensions>') !== -1 && withSteps.indexOf('<ul:steps>') !== -1,
  'buildGpx writes the turn-by-turn steps inside a <trk><extensions> block');
check(withSteps.indexOf('instruction="Turn left &amp; &lt;keep&gt; going"') !== -1
  && withSteps.indexOf('distance="150"') !== -1 && withSteps.indexOf('type="0"') !== -1,
  'each step carries its escaped instruction + distance + ORS type');
check(withSteps.indexOf('</trkseg>') > withSteps.indexOf('</ul:steps>'),
  'the extensions block sits before the trkseg (valid GPX 1.1 ordering)');

// ── Stops are <wpt>, geometry is the <trk> (one round trip keeps both) ───────
// The app's waypoints are named STOPS and the track is the line between them.
// Writing the stops as trkpt made a re-import turn every stop into one more
// line sample; writing them nowhere (what happened whenever a track existed)
// lost them outright.
const mixed = surface.buildGpx({
  name: 'Stops & line',
  waypoints: [
    { lat: 40, lon: -3, name: 'Car park', type: 'start' },
    { lat: 40.1, lon: -3.1, name: 'Spring', desc: 'Water source', type: 'water', elev: 820 },
  ],
  track: [
    { lat: 40, lon: -3, elev: 800 },
    { lat: 40.05, lon: -3.05, elev: 900 },
    { lat: 40.1, lon: -3.1, elev: 820 },
  ],
});
check((mixed.match(/<wpt /g) || []).length === 2,
  'a route with stops + geometry exports its waypoints as <wpt> stops');
check((mixed.match(/<trkpt /g) || []).length === 3,
  'and its calculated route stays the <trk>, vertex for vertex');
check(mixed.indexOf('<type>water</type>') !== -1,
  "a stop's POI type rides GPX's native <type> element (not an extension)");
check(mixed.indexOf('<metadata>') !== -1 && mixed.indexOf('<metadata>') < mixed.indexOf('<wpt '),
  'the route name is in <metadata>, ahead of the points (GPX 1.1 ordering)');
check((mixed.match(/<name>Spring<\/name>/g) || []).length === 1,
  "a stop's name is written once, on its <wpt> — no duplicate on the vertex");

const chain = surface.buildGpx({
  name: 'Chain', waypoints: [{ lat: 1, lon: 2, name: 'A' }, { lat: 3, lon: 4, name: 'B' }],
});
check((chain.match(/<wpt /g) || []).length === 2 && (chain.match(/<trkpt /g) || []).length === 2,
  'a chain with no calculated geometry exports both halves from the same points');
check((chain.match(/<name>A<\/name>/g) || []).length === 1,
  'and names each stop once, so a re-import cannot count it twice');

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
