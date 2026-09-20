/**
 * index.mjs — the seam stack end to end (surface parity)
 * ===================
 *
 * Pairs with js/components/map-leaflet/index.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/index.tests.js
 */

'use strict';

const fs = require('fs');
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

// End-to-end contract of the split: the classic CORE plus the ESM seam stack
// (page load order) must expose the SAME public surface the single 2,454-line
// module did — no member missing, none added.
const EXPECTED = {
  // preview seam
  mapPreviewHtml: 'function', bootMapPreview: 'function', expandMapPreview: 'function',
  collapseMapPreview: 'function', renderMiniRouteMap: 'function', destroyMiniRouteMap: 'function',
  MAP_PREVIEW_HOST_ID: 'string', MAP_PREVIEW_HOST_CLASS: 'string',
  // Deliberate ADDITION (not a split artefact): the single-LOCATION sibling of
  // renderMiniRouteMap, for a one-place preview that must keep its own Leaflet
  // instance (the Favourites / Discovery detail subpanels stack, so a second
  // shared-host preview can be mounted underneath them).
  renderLocationPreview: 'function', destroyLocationPreview: 'function',
  // Deliberate ADDITION (not a split artefact): the covered/remaining route
  // track — the ONE place that draws a live trip's walked-vs-remaining line,
  // so the inspector's Trip Route panel and the Active Trip Trip Route card
  // cannot paint the same trip two ways. The WHERE rule (which vertex the
  // walked track ends at) stays in RouteUiHelpers.routeCoveredEndIndex; these
  // are the drawing half.
  drawRouteTrack: 'function', buildRouteTrackLayers: 'function',
  addRouteTrackLayers: 'function', removeRouteTrackLayers: 'function',
  updateRouteTrack: 'function', normalizeRouteSplitIndex: 'function',
  // Canonical LOCATION pin — a deliberate ADDITION (not a split artefact): the
  // single-place previews draw this instead of a route marker, so a location
  // preview can never be mistaken for a route view.
  LOCATION_PIN_CLASS: 'string', locationPinIcon: 'function', makeLocationMarker: 'function',
  // routes seam
  routeCoordsToLatLngs: 'function', createRoutePolyline: 'function',
  flattenRouteSteps: 'function', buildStepMarkers: 'function',
  // tile-cache seam
  activeTileId: 'function', routeBbox: 'function', bboxForPoints: 'function',
  // The configured basemap list — the ONE source of every tile picker, so a
  // tile added to MAP_CONFIG.tiles appears everywhere without a code edit.
  tileOptions: 'function',
  tilesForBbox: 'function', countTilesForBbox: 'function', checkCacheCoverage: 'function',
  warmTilesForBbox: 'function', warmRouteTiles: 'function', isRouteCached: 'function',
  deleteTilesForBbox: 'function', clearRouteCache: 'function',
  // overlays seam
  toggleOmRainLayer: 'function', omRainLayerState: 'function', omRainUrl: 'string',
  toggleRainViewerLayer: 'function', rainViewerLayerState: 'function',
  renderGpsTrail: 'function', clearGpsTrail: 'function', renderSightLines: 'function',
  clearSightLines: 'function', clearRouteOverlays: 'function',
  // Deliberate ADDITION to the surface (not a split artefact): the open-time
  // reset every map open calls, so a surface cannot inherit another's layers.
  // It is derived from js/components/map-leaflet/overlay-ownership.mjs.
  clearConsumerOverlays: 'function',
  // exporters seam
  buildGpx: 'function', downloadTextFile: 'function', renderPdfMapImage: 'function',
  // core (still in mapLeaflet.js)
  ensureLeaflet: 'function', createBaseLayer: 'function', switchBaseLayer: 'function',
  setActiveTileButton: 'function', getConfig: 'function', readHomeLocation: 'function',
  openReadOnlyLocationsMap: 'function', bootInlineMap: 'function', onInlineBootState: 'function',
  getInlineBootState: 'function', openMap: 'function', registerMapOpener: 'function',
  normalizeMapOpenArgs: 'function', validateMapOpenOpts: 'function', makeWaypointMarker: 'function',
  waypointTooltipHtml: 'function', expandIconSvg: 'function', applyMarkerColors: 'function',
  resetModalToFullscreen: 'function', inlineMapModal: 'function', rescueMapModal: 'function',
  isOpenerRegistered: 'boolean', mapInstance: 'object', leafletPromise: 'object',
};

const vm = require('vm');
const stackSrc = source();
const document = {
  head: { appendChild() {} },
  body: { contains: () => true, appendChild() {}, removeChild() {} },
  getElementById: () => null,
  createElement: () => ({ appendChild() {}, setAttribute() {} }),
};
const window = { localStorage: { getItem: () => null, setItem() {} }, console: console };
const sandbox = { window, document, console, setTimeout, clearTimeout, navigator: {} };
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(stackSrc, sandbox, { filename: 'map-leaflet-stack.js' });
const surface = window.mapLeaflet;

check(surface.__mapLeafletCore === true, 'the classic core created + stamped the surface');
let missing = 0;
for (const [name, kind] of Object.entries(EXPECTED)) {
  if (typeof surface[name] !== kind) { missing++; failures.push('surface member ' + name + ' should be ' + kind + ', got ' + typeof surface[name]); }
}
check(missing === 0, 'every documented surface member survives the split (' + Object.keys(EXPECTED).length + ' members)');

const extra = Object.keys(surface).filter((k) => !(k in EXPECTED));
check(extra.length === 0, 'the split adds no public member (unexpected: ' + extra.join(', ') + ')');

// The seams really did move: the core source alone must not define them.
const coreOnly = stackSrc.slice(0, stackSrc.indexOf('/* ── ESM seam stack'));
check(coreOnly.indexOf('function mapPreviewHtml') === -1 && coreOnly.indexOf('function isRouteCached') === -1,
  'the extracted seams are gone from the classic core');
check(/window\.mapLeaflet = \{[\s\S]*?ensureLeaflet: ensureLeaflet/.test(coreOnly),
  'the core still owns the surface object (the seams only extend it)');

// ── Cross-seam imports ────────────────────────────────────────────────────
// The suite above runs the stack through scripts/map-leaflet-test-stack.cjs,
// which BUNDLES the seams by flattening their scopes. That is convenient — and
// it is exactly why a missing cross-seam import is invisible here: a bare call
// to another seam's export resolves against the flattened scope, while a real
// browser ESM module throws `x is not defined` at call time. That is how a
// bare `createRoutePolyline` in preview.mjs shipped a permanently blank private
// preview map (panes but no tiles and no markers) on every surface that draws
// one — renderMiniRouteMap's catch swallowed the ReferenceError. Pin the
// imports statically rather than trusting the bundle.
const SEAM_DIR = __dirname;
const seamFiles = fs.readdirSync(SEAM_DIR).filter((f) => f.endsWith('.mjs'));
const exportsBy = {};
for (const f of seamFiles) {
  const src = fs.readFileSync(path.join(SEAM_DIR, f), 'utf8');
  exportsBy[f] = [...src.matchAll(/export\s+(?:function|const|var|let)\s+([A-Za-z_$][\w$]*)/g)]
    .map((m) => m[1]);
}
let badImports = 0;
for (const f of seamFiles) {
  const src = fs.readFileSync(path.join(SEAM_DIR, f), 'utf8');
  const imported = new Set();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
    m[1].split(',').forEach((s) => imported.add(s.trim().split(/\s+as\s+/).pop()));
  }
  const declared = new Set(
    [...src.matchAll(/(?:function|const|var|let|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
  for (const other of seamFiles) {
    if (other === f) continue;
    for (const name of exportsBy[other]) {
      if (imported.has(name) || declared.has(name)) continue;
      if (new RegExp('(?<![\\w$.])' + name + '\\s*\\(').test(src)) {
        badImports++;
        failures.push(f + ' calls ' + name + '() from ' + other + ' without importing it');
      }
    }
  }
}
check(badImports === 0, 'every cross-seam call is imported');
check(/import\s*\{[^}]*createRoutePolyline[^}]*\}\s*from\s*'\.\/routes\.mjs'/
  .test(fs.readFileSync(path.join(SEAM_DIR, 'preview.mjs'), 'utf8')),
  'preview.mjs imports createRoutePolyline from the routes seam (blank-preview regression)');

// A swallowed Leaflet failure must never be silent — a blank preview looks
// identical to one with nothing to draw.
check(/catch\s*\(err\)\s*\{[\s\S]*?globalThis\._Logger\?\.warn\(\s*'\[mapLeaflet\]/.test(
  fs.readFileSync(path.join(SEAM_DIR, 'preview.mjs'), 'utf8')),
  'renderMiniRouteMap reports a failed render instead of swallowing it');

report('map-leaflet/index');
