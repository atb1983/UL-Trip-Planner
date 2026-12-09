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
  renderRecordedTrail: 'function', // the walk (`td_gps_breadcrumbs`) on any map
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
  // Deliberate ADDITION (not a split artefact): the background viewport warm.
  // A map open used to fetch only the tiles it painted; the service worker can
  // answer those cache-first, so every settled pan/zoom now quietly stores what
  // the reader is looking at (bounded, idle, skipped on save-data/2G/offline).
  // It lives in the tile-cache seam because it is the same cache-truth math and
  // the same verified-image store rule as the manual download.
  autoCacheViewport: 'function',
  // overlays seam
  toggleOmRainLayer: 'function', omRainLayerState: 'function', omRainUrl: 'string',
  toggleRainViewerLayer: 'function', rainViewerLayerState: 'function',
  renderGpsTrail: 'function', clearGpsTrail: 'function', renderSightLines: 'function',
  clearSightLines: 'function', clearRouteOverlays: 'function',
  // Deliberate ADDITION to the surface (not a split artefact): the open-time
  // reset every map open calls, so a surface cannot inherit another's layers.
  // It is derived from js/components/map-leaflet/overlay-ownership.mjs.
  clearConsumerOverlays: 'function',
  // Deliberate ADDITIONS (not split artefacts): the map's own pane + layer
  // controls. The join gets its OWN pane so it stacks above every path overlay
  // instead of relying on add order, and each reference overlay is switched by
  // name from the panel's Map layers dialog — the surface owns the layer and its
  // state, so no caller keeps a second copy of "is it on?".
  watchResize: 'function', ensureJoinPane: 'function',
  toggleHikingTrailsLayer: 'function', hikingTrailsLayerState: 'function',
  togglePlaceLabelsLayer: 'function', placeLabelsLayerState: 'function',
  toggleCyclingTrailsLayer: 'function', cyclingTrailsLayerState: 'function',
  toggleRoadsLayer: 'function', roadsLayerState: 'function',
  toggleMtbTrailsLayer: 'function', mtbTrailsLayerState: 'function',
  toggleLocalPathsLayer: 'function', localPathsLayerState: 'function',
  // The OSM paths the join follows: status for the UI, the two snap entry
  // points (plain path / path + "did this follow a way?"), and the corridor
  // request a join makes when nothing it holds covers the span.
  localPathsStatus: 'function', snapToLocalPaths: 'function',
  snapToLocalPathsReport: 'function', ensurePathsForJoin: 'function',
  // A picked location becomes a waypoint, so the pick map snaps ONE point onto
  // a nearby path (and can ask for the ways around it).
  snapPointToLocalPaths: 'function', ensurePathsNearPoint: 'function',
  // …and the keyless router the join falls back to when the downloads cannot
  // route a leg (Overpass 502): a composed path, or the request that fills it.
  osrmJoinPath: 'function', osrmLegPath: 'function', ensureJoinRoute: 'function',
  // exporters seam
  buildGpx: 'function', downloadTextFile: 'function', renderPdfMapImage: 'function',
  // core (still in mapLeaflet.js)
  ensureLeaflet: 'function', createBaseLayer: 'function', switchBaseLayer: 'function',
  setActiveTileButton: 'function', getConfig: 'function', readHomeLocation: 'function',
  openReadOnlyLocationsMap: 'function', bootInlineMap: 'function', onInlineBootState: 'function',
  getInlineBootState: 'function', openMap: 'function', registerMapOpener: 'function',
  normalizeMapOpenArgs: 'function', validateMapOpenOpts: 'function', makeWaypointMarker: 'function',
  waypointTooltipHtml: 'function', expandIconSvg: 'function', startIconSvg: 'function',
  applyMarkerColors: 'function',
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

// ── switchBaseLayer: raising a layer group ──────────────────────────────────
// The reported crash: `mi._mpStepMarkers.bringToFront is not a function`, thrown
// from `switchBaseLayer` via the tile popover's base-layer switch. Leaflet
// splits this API — `bringToFront` is on L.Path and on FeatureGroup, NOT on a
// plain `L.layerGroup()`. The route polyline is a Path; the step and distance
// markers are layer groups. So the direct call was wrong for two of the three
// layers it made, and the dist group would have thrown on the very next line.
//
// The fake `L` below reproduces exactly that split: `layerGroup()` has NO
// `bringToFront` and only `eachLayer`, while `polyline()` has both. A stub that
// gave every layer a `bringToFront` would have passed a broken fix.
{
  const raised = [];
  const mkChild = (name) => ({ name, bringToFront() { raised.push(name); } });
  const mkGroup = (name) => {
    const kids = [mkChild(name + ':a'), mkChild(name + ':b')];
    const g = {
      kids,
      addLayer() {}, removeLayer() {},
      // deliberately NO bringToFront — that is the whole point
      eachLayer(fn) { kids.forEach(fn); },
    };
    return g;
  };
  const fakeL = {
    tileLayer() { return { addTo() {} }; },
    polyline() { const p = mkChild('route'); p.addTo = function () {}; return p; },
    layerGroup: mkGroup,
    control: { attribution: () => ({ addTo() {} }) },
  };
  // The classic HOST (src/components/mapLeaflet.js) is what owns
  // `switchBaseLayer`, so the sandbox has to run it — `coreWindow()` only hands
  // back a bare surface object, which is the seam-facing contract, not the core.
  const hostSrc = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'src', 'components', 'mapLeaflet.js'), 'utf8');
  const win = { L: fakeL, console, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: {} };
  const ctx = { window: win, document: { getElementById: () => null, createElement: () => ({ style: {} }) },
    navigator: win.navigator, localStorage: win.localStorage, console };
  vm.createContext(ctx);
  vm.runInContext(hostSrc, ctx, { filename: 'mapLeaflet.js' });
  win.L = fakeL;
  const mi = {
    _baseLayer: null,
    // The route polyline IS an L.Path, so it has bringToFront and is raised
    // directly — the other two are groups. Leaving this null made the assertion
    // below pass for the wrong reason (nothing to raise).
    _mpRoute: fakeL.polyline(),
    _mpStepMarkers: mkGroup('steps'),
    _mpDistMarkers: mkGroup('dist'),
    _addLayer() {}, _removeLayer() {},
    hasLayer(l) { return !!l; },
    addLayer() {},
    removeLayer() {},
  };
  win.mapLeaflet.mapInstance = mi;
  win.mapLeaflet.createBaseLayer = function () { return { addTo() {} }; };
  if (typeof win.mapLeaflet.switchBaseLayer === 'function') {
    let threw = null;
    try { win.mapLeaflet.switchBaseLayer('topo'); } catch (e) { threw = e; }
    check(!threw, 'switchBaseLayer does not throw on a layer group with no bringToFront'
      + (threw ? ' (threw: ' + threw.message + ')' : ''));
    check(raised.indexOf('steps:a') !== -1 && raised.indexOf('steps:b') !== -1,
      '…and it brings each CHILD of the step group forward, which is the only spelling a layer group has'
        + ' (raised: ' + JSON.stringify(raised) + ')');
    check(raised.indexOf('dist:a') !== -1,
      '…for the distance group too, which has the same shape and would have thrown next');
    check(raised.indexOf('route') !== -1,
      '…and the polyline is still raised directly, since an L.Path does have bringToFront');
  } else {
    check(false, 'the stack exposes switchBaseLayer at all (else this group asserts nothing)');
  }
}

report('map-leaflet/index');
