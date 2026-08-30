/**
 * MapPanel.tests.js — Phase 173 PR-N unit tests for the Map panel.
 * =================================================================
 *
 * Covers:
 *   1. Panel structure — window attachment, getContent(), CTA id
 *   2. mount() — renders HTML into slotEl, sets up location subscription
 *   3. View transitions — condensed ↔ full
 *   4. Waypoints — add/remove, stats recalc
 *   5. Haversine distance accuracy
 *   6. i18n — _t() fallback, data-i18n attributes present
 *   7. Cleanup — unmount() unsubscribes + clears doc listeners
 *
 * Run with:    node src/panels/MapPanel.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (in-house, matches project's minimal-deps test style) ────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  equal(actual, expected, msg) {
    if (actual === expected) { this.passed++; }
    else { this.failed++; this.failures.push(msg + ' — expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual)); console.log('  ✗ ' + msg + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')'); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

// ─── Strip ESM imports/exports (MapPanel is an IIFE, this is a no-op safety net) ───

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// ─── Load MapPanel into a sandbox ───

function loadMapPanel(mockWindow) {
  const src = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  const mockDocument = {
    createElement: () => ({
      _innerHTML: '',
      set innerHTML(v) { this._innerHTML = v; },
      get innerHTML() { return this._innerHTML; },
      querySelector: () => null,
      querySelectorAll: () => ({ length: 0 }),
      addEventListener: () => {},
    }),
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    body: { contains: () => false },
  };
  const mockLocalStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const win = Object.assign(
    {
      localStorage: mockLocalStorage,
      document: mockDocument,
      console: { log: () => {}, warn: () => {}, error: () => {} },
      MapService: null,
      mapLeaflet: {
        readHomeLocation: (props) => ({
          lat: typeof (props && props.lat) === 'number' ? props.lat : 38.9839,
          lon: typeof (props && props.lon) === 'number' ? props.lon : -3.9306,
          name: (props && props.name) || 'Ciudad Real, ES',
        }),
        rescueMapModal: () => {},
      },
    },
    mockWindow || {}
  );
  const sandbox = { console, setTimeout, clearTimeout, document: mockDocument, window: win };
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(src), sandbox);
  return sandbox.window;
}

// ─── Helpers ───

/** Create a fake DOM element with innerHTML support and querySelector/querySelectorAll stubs. */
function createSlotEl() {
  var el = {
    _innerHTML: '',
    _classList: {},
    _children: [],
    isConnected: true,
    parentNode: null,
    set innerHTML(v) {
      this._innerHTML = v;
      this._children = [];  // simple reset
    },
    get innerHTML() { return this._innerHTML; },
    querySelector: function (sel) {
      // PR-TF.5: expose a capture element for the waypoint list so
      // _renderWaypointList()'s HTML can be asserted in the sandbox.
      if (sel === '#mp-wp-list') {
        if (!this._wpList) {
          this._wpList = {
            _innerHTML: '',
            set innerHTML(v) { this._innerHTML = v; },
            get innerHTML() { return this._innerHTML; },
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            querySelector: function () { return null; },
            querySelectorAll: function () { return []; },
            addEventListener: function () {}
          };
        }
        return this._wpList;
      }
      return null;
    },
    querySelectorAll: function (sel) { return []; },
  };
  return el;
}

// ─── Test runner ────────────────────────────────────────────────────────────

async function runTests() {
  const t = new SimpleTester();

  // ── 1. Panel structure ──────────────────────────────────────────────
  console.log('\n1. Panel structure');
  const win1 = loadMapPanel();
  t.assert(win1.MapPanel !== undefined, 'MapPanel attaches to window');
  t.assert(typeof win1.MapPanel.mount === 'function', 'MapPanel.mount is a function');
  t.assert(typeof win1.MapPanel.unmount === 'function', 'MapPanel.unmount is a function');
  t.assert(typeof win1.MapPanel.refresh === 'function', 'MapPanel.refresh is a function');
  t.assert(typeof win1.MapPanel.getContent === 'function', 'MapPanel.getContent is a function');

  // The full MapPanel reuses MapView's singleton inline container. Its
  // controls must stay visible there; only explicitly marked compact/read-only
  // containers may hide the legacy MapView chrome.
  console.log('\n1b. Full-vs-preview control visibility contract');
  var mapViewCss = fs.readFileSync(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
  var mapPanelCss = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(mapViewCss.indexOf('#map-inline-container #map-view-modal .leaflet-control-zoom') === -1,
    'MapView does not hide zoom controls for every inline map');
  t.assert(mapPanelCss.indexOf('#map-inline-container #map-view-modal .leaflet-control-zoom') === -1,
    'MapPanel does not hide zoom controls for every inline map');
  t.assert(mapViewCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .leaflet-control-zoom') !== -1,
    'MapView hides zoom controls in condensed previews');
  t.assert(mapPanelCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .leaflet-control-zoom') !== -1,
    'MapPanel hides zoom controls in condensed previews');
  t.assert(mapViewCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .map-compass-rose') !== -1,
    'MapView hides the compass in condensed previews');
  t.assert(mapPanelCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .map-compass-rose') !== -1,
    'MapPanel hides the compass in condensed previews');
  t.assert(mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') !== -1,
    'MapView hides action controls in read-only previews');
  t.assert(mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') !== -1,
    'MapPanel hides action controls in read-only previews');
  // The read-only full map keeps the navigation kit: zoom +/−, the scale
  // rule, and the north compass stay visible — only editing chrome is
  // suppressed (map-actions-ctrl locate/fit/measure/reset + context menu).
  t.assert(mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .leaflet-control-zoom') === -1
    && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .leaflet-control-zoom') === -1,
    'read-only full map keeps zoom in/out controls (no zoom hiding rule)');
  t.assert(mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-compass-rose') === -1
    && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-compass-rose') === -1,
    'read-only full map keeps the north compass (no compass hiding rule)');
  t.assert(mapViewCss.indexOf('.leaflet-control-scale') === -1
    && mapPanelCss.indexOf('.leaflet-control-scale') === -1,
    'the scale rule is never hidden in MapView or MapPanel CSS');
  // Full-page map framed header + ✕ close button: the JS wiring
  // (#map-view-close) predates the button; the fullscreen modal must show a
  // bordered frame (map-panel border + radius) with a header bar carrying
  // the map title (panel.map.title) and the ✕ integrated on its right
  // edge. The whole header + frame are dropped when the same modal is
  // embedded inline (MapPanel keeps its own chrome).
  t.assert(mapViewCss.indexOf('id="map-view-close"') !== -1
    && mapViewCss.indexOf('aria-label="Close map"') !== -1,
    'full-page map modal includes the #map-view-close ✕ button');
  t.assert(mapViewCss.indexOf('class="map-view-head"') !== -1
    && mapViewCss.indexOf('map-view-title" data-i18n="panel.map.title"') !== -1,
    'full-page map modal has a header bar with the localized map title');
  t.assert(mapViewCss.indexOf('.map-close-btn {') !== -1
    && mapViewCss.indexOf('position: static') !== -1,
    'close button is integrated in the header (not floating over the map)');
  t.assert(mapViewCss.indexOf('border-radius: 18px') !== -1
    && mapViewCss.indexOf('border: 1px solid rgba(255, 255, 255, 0.14)') !== -1,
    'fullscreen map panel is framed with a visible border + radius');
  t.assert(mapViewCss.indexOf('#map-inline-container #map-view-modal .map-view-head') !== -1
    && mapViewCss.indexOf('#map-inline-container #map-view-modal .map-close-btn') !== -1,
    'header + close are hidden in inline map embeddings (panel has its own chrome)');

  // forceModal escape hatch: an object-form caller whose own surface also
  // renders #map-inline-container (SetLocationPicker's hidden preview)
  // must be able to force the true fullscreen modal; otherwise the
  // presence-based inline detection mounts the map into the invisible
  // container and the 🌍 button shows no map.
  t.assert(mapViewCss.indexOf('bundle.forceModal') !== -1
    && /var isInline = !forceModal && !![(]inlineContainer/.test(mapViewCss),
    'mapLeaflet.openMap honors forceModal to skip the presence-based inline detection');

  // Standalone fullscreen previews (route previews, favourites/discovery
  // pins, home pin, location picker) are read-only by default: they must not
  // draft waypoints on click or offer add/delete waypoint actions. Waypoint
  // editing on the fullscreen map is opt-in via { editable: true }; inline
  // MapPanel keeps its own drafting controls (guarded by map-readonly).
  t.assert(mapViewCss.indexOf('_standaloneReadOnly = !(editable === true)') !== -1,
    'standalone fullscreen maps default to read-only previews (no waypoint drafting)');
  t.assert(mapViewCss.indexOf('editable === true') !== -1,
    'waypoint drafting on the fullscreen map is opt-in via { editable: true }');
  t.assert(mapViewCss.indexOf('if (_standaloneReadOnly) return;') !== -1,
    'standalone click handler skips waypoint drafting in read-only previews');
  t.assert(mapViewCss.indexOf("(_mapIsInline || !_standaloneReadOnly) ? '' : 'none'") !== -1,
    'context menu hides the add-waypoint item on read-only standalone previews (and restores it for editable opens)');
  t.assert(mapViewCss.indexOf('if (!_mapIsInline && _standaloneReadOnly) return;') !== -1,
    'add/delete waypoint context actions are guarded for read-only standalone previews');

  // getContent() returns HTML with the backward-compat CTA id
  var html = win1.MapPanel.getContent({ lat: 40.0, lon: -3.0, name: 'Test' });
  t.assert(typeof html === 'string' && html.length > 0, 'getContent() returns non-empty HTML');
  t.assert(html.indexOf('map-panel-open-full') !== -1, 'getContent() includes backward-compat CTA id "map-panel-open-full"');

  // ── 2. mount() renders HTML ─────────────────────────────────────────
  console.log('\n2. mount() renders HTML');
  var slotEl2 = createSlotEl();
  var win2 = loadMapPanel();
  win2.MapPanel.mount(slotEl2, { lat: 40.0, lon: -3.0, name: 'Madrid' });
  t.assert(slotEl2._innerHTML.length > 0, 'mount() sets slotEl.innerHTML');
  t.assert(slotEl2._innerHTML.indexOf('Madrid') !== -1, 'mount() HTML contains location name');
  t.assert(slotEl2._innerHTML.indexOf('mp-condensed') !== -1, 'mount() renders condensed view by default');
  t.assert(slotEl2._innerHTML.indexOf('map-inline-container') !== -1, 'condensed view includes map preview container');
  t.assert(slotEl2._innerHTML.indexOf('mp-cond-map') !== -1, 'condensed view includes mp-cond-map div');

  // mount() with no slotEl should not throw
  var threw = false;
  try { win2.MapPanel.mount(null, {}); } catch (_) { threw = true; }
  t.assert(!threw, 'mount(null) does not throw');

  // ── 3. getContent() returns condensed by default ────────────────────
  console.log('\n3. getContent() returns condensed by default');
  var content3 = win2.MapPanel.getContent({ lat: 40.0, lon: -3.0 });
  t.assert(content3.indexOf('mp-open-full-btn') !== -1, 'getContent() includes open-full CTA in condensed view');
  t.assert(content3.indexOf('mp-cond-map') !== -1, 'getContent() condensed view includes map preview div');
  t.assert(content3.indexOf('mp-cond-tiles') === -1, 'getContent() condensed view does NOT include tile chips (replaced by map preview)');

  // Read-only viewer contract used by Favourite locations: preserve the
  // canonical map container while removing route-planning affordances.
  var readOnlyContent = win2.MapPanel.getContent({
    lat: 40.0, lon: -3.0, name: 'Saved Place', readOnly: true,
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'Saved Place', type: 'origin' }]
  });
  t.assert(readOnlyContent.indexOf('map-readonly') !== -1,
    'read-only MapPanel content marks the map container as map-readonly');
  t.assert(readOnlyContent.indexOf('mp-readonly-mode') !== -1,
    'read-only MapPanel content includes the viewer mode class');
  t.assert(readOnlyContent.indexOf('mp-open-full-btn') !== -1,
    'read-only condensed content retains the standard panel contract');

  // Mount a read-only map in a full sheet: supplied locations are retained as
  // viewer markers, while the normal editable route mode remains separate.
  var readOnlySlot = createSlotEl();
  var fullWrapper = { classList: { contains: function (name) { return name === 'fullscreen'; } } };
  readOnlySlot.closest = function () { return fullWrapper; };
  var readOnlyWin = loadMapPanel({
    mapLeaflet: { rescueMapModal: function () {} }
  });
  readOnlyWin.MapPanel.mount(readOnlySlot, {
    readOnly: true,
    lat: 40.0,
    lon: -3.0,
    name: 'Saved Place',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Saved Place', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Second Place', type: 'waypt' }
    ]
  });
  t.assert(readOnlySlot._innerHTML.indexOf('mp-readonly-mode') !== -1,
    'full read-only mount includes the viewer mode class');
  t.assert(readOnlySlot._innerHTML.indexOf('map-readonly') !== -1,
    'full read-only mount marks the map container read-only');
  t.assert(readOnlyWin.MapPanel.getWaypoints().length === 2,
    'full read-only mount retains supplied Favourite locations as markers');
  t.assert(readOnlySlot._innerHTML.indexOf('mp-search') !== -1,
    'read-only markup keeps optional controls structurally available for CSS hiding');
  readOnlyWin.MapPanel.unmount();

  // Reuse the same MapPanel singleton for both transitions so this verifies
  // real transient-state cleanup rather than two unrelated sandboxes.
  var ordinarySlot = createSlotEl();
  ordinarySlot.closest = function () { return fullWrapper; };
  readOnlyWin.MapPanel.mount(ordinarySlot, { lat: 40.0, lon: -3.0, name: 'Ordinary Map' });
  t.assert(readOnlyWin.MapPanel.getWaypoints().length === 0,
    'ordinary mount starts clean after a read-only viewer');
  readOnlyWin.MapPanel.unmount();

  // A normal new-route mount must still start with an empty editable route.
  var routeSlot = createSlotEl();
  routeSlot.closest = function () { return fullWrapper; };
  readOnlyWin.MapPanel.mount(routeSlot, { newRoute: true });
  t.assert(readOnlyWin.MapPanel.getWaypoints().length === 0,
    'new-route mount remains empty and is not polluted by read-only markers');
  readOnlyWin.MapPanel.unmount();

  // User request: Favourites/Discovery "Create route" seed the map with
  // the selected location as the first waypoint (props.waypoints with
  // newRoute:true). The blank-start case (SavedRoutes New Route) passes an
  // EMPTY array and must stay empty — only a non-empty props.waypoints
  // array seeds the editable route.
  var seededSlot = createSlotEl();
  seededSlot.closest = function () { return fullWrapper; };
  readOnlyWin.MapPanel.mount(seededSlot, {
    newRoute: true,
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }],
    transportMode: 'walk'
  });
  var seeded = readOnlyWin.MapPanel.getWaypoints();
  t.assert(Array.isArray(seeded) && seeded.length === 1, 'new-route mount seeds the selected location as a waypoint');
  t.assert(seeded[0].lat === 40.0 && seeded[0].lon === -3.0, 'seeded waypoint carries the location coordinates');
  t.assert(seeded[0].name === 'North Peak', 'seeded waypoint carries the location name');
  t.assert(seeded[0].type === 'origin', 'first seeded waypoint is typed origin');
  readOnlyWin.MapPanel.unmount();

  // ── 3c. insertWaypoint (Active Trip MAP panel — name-only stop placement) ──
  // The deployed MAP panel places name-only stops (forward-geocoded in the
  // background) just BEFORE the trip's destination via insertWaypoint: the
  // waypoint must land before the existing last/dest element so the
  // destination marker + numbering stay correct, and must not steal the dest
  // type. Insert at index = length appends a regular waypoint.
  console.log('\n3c. insertWaypoint inserts before an index (start → stop → dest)');
  var iwWin = loadMapPanel({});
  var iwSlot = createSlotEl();
  iwSlot.closest = function () { return fullWrapper; };
  iwWin.MapPanel.mount(iwSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'Destination', type: 'dest' }
    ],
    transportMode: 'walk'
  });
  var beforeIw = iwWin.MapPanel.getWaypoints().slice();
  iwWin.MapPanel.insertWaypoint(beforeIw.length - 1, 40.1, -3.1, 'Lake Camp');
  var afterIw = iwWin.MapPanel.getWaypoints();
  t.assert(afterIw.length === 3, 'insertWaypoint adds the resolved stop');
  t.assert(afterIw[0].name === 'Start' && afterIw[1].name === 'Lake Camp' && afterIw[2].name === 'Destination',
    'insertWaypoint(index=last) places the stop before the destination (route order preserved)');
  t.assert(afterIw[2].type === 'dest' && afterIw[1].type === 'waypt',
    'destination keeps its type; the inserted stop is a waypt (dest marker not stolen)');
  // Insert at index = length appends a regular waypoint (mirrors addWaypoint).
  iwWin.MapPanel.insertWaypoint(afterIw.length, 40.3, -3.3, 'Outcrop');
  var appendedIw = iwWin.MapPanel.getWaypoints();
  t.assert(appendedIw.length === 4 && appendedIw[3].name === 'Outcrop',
    'insertWaypoint(index=length) appends a regular waypoint');
  // readOnly + condensed mounts reject edits (viewer contract preserved).
  iwWin.MapPanel.unmount();
  var roSlot = createSlotEl();
  roSlot.closest = function () { return fullWrapper; };
  iwWin.MapPanel.mount(roSlot, { readOnly: true });
  iwWin.MapPanel.insertWaypoint(0, 41.0, 2.0, 'Ignored');
  t.assert(iwWin.MapPanel.getWaypoints().length === 0,
    'insertWaypoint is a no-op in read-only mode (viewer contract)');
  iwWin.MapPanel.unmount();

  // ── 3d. Waypoint quick notes (PR-TF.5) ──────────────────────────────
  console.log('\n3d. Waypoint quick notes (PR-TF.5)');
  var noteWin = loadMapPanel({
    WaypointNote: {
      normalizeNote: function (s) { return String(s == null ? '' : s).trim(); },
      hasNote: function (wp) { return !!(wp && wp.notes && String(wp.notes).trim()); },
      noteRowHtml: function (note) {
        if (!note || !String(note).trim()) return '';
        return '<div class="mp-wp-note"><span aria-hidden="true">📝</span><span class="mp-wp-note-text">' + String(note).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span></div>';
      },
      editorHtml: function () {
        return '<div class="mp-wp-note-editor"><textarea class="mp-wp-note-input"></textarea><div class="mp-wp-note-editor-actions"><button type="button" data-note-action="save">Save</button></div></div>';
      }
    }
  });
  var noteSlot = createSlotEl();
  noteSlot.closest = function () { return fullWrapper; };
  noteWin.MapPanel.mount(noteSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin', notes: 'Water is slow here' },
      { lat: 40.1, lon: -3.1, name: 'Camp', type: 'waypt' }
    ],
    transportMode: 'walk'
  });
  var noteList = noteSlot.querySelector('#mp-wp-list');
  t.assert(noteList != null && noteList._innerHTML.length > 0,
    'waypoint list HTML captured in the mock list element');
  t.assert(noteList._innerHTML.indexOf('mp-wp-note') !== -1,
    'note display row rendered for the waypoint carrying notes');
  t.assert(noteList._innerHTML.indexOf('Water is slow here') !== -1,
    'note text present in the list row HTML');
  t.assert(noteList._innerHTML.indexOf('data-action="note"') !== -1,
    'waypoint context menu offers the quick-note action');
  t.assert(noteList._innerHTML.indexOf('mp-wp-note-editor') === -1,
    'note editor NOT rendered until the note action toggles it');
  noteWin.MapPanel.unmount();

  // ── 3d. GPS trail menu (PR-TF.2 slices 2–3) ─────────────────────────
  console.log('\n3d. GPS trail menu (PR-TF.2)');
  var trailWin = loadMapPanel();
  var trailSlot = createSlotEl();
  trailSlot.closest = function () { return fullWrapper; };
  trailWin.MapPanel.mount(trailSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
  ] });
  t.assert(trailSlot._innerHTML.indexOf('data-action="gps-trail"') !== -1,
    'More menu offers the GPS trail toggle');
  t.assert(trailSlot._innerHTML.indexOf('data-action="gps-trail-clear"') !== -1,
    'More menu offers the Clear trail action');
  t.assert(trailSlot._innerHTML.indexOf('role="menuitemcheckbox"') !== -1
    && trailSlot._innerHTML.indexOf('aria-checked="false"') !== -1,
    'GPS trail toggle is an unchecked menuitemcheckbox initially');
  trailWin.MapPanel.unmount();

  // ── 3e. RainViewer radar menu (PR-TF.7) ────────────────────────────
  console.log('\n3e. RainViewer radar menu (PR-TF.7)');
  var radarWin = loadMapPanel();
  var radarSlot = createSlotEl();
  radarSlot.closest = function () { return fullWrapper; };
  radarWin.MapPanel.mount(radarSlot, { newRoute: true });
  t.assert(radarSlot._innerHTML.indexOf('data-action="radar-overlay"') !== -1
    && radarSlot._innerHTML.indexOf('id="mp-more-radar"') !== -1,
    'More menu offers the radar-overlay toggle');
  t.assert(radarSlot._innerHTML.indexOf('role="menuitemcheckbox"') !== -1
    && radarSlot._innerHTML.indexOf('aria-checked="false"') !== -1,
    'radar toggle is an unchecked menuitemcheckbox initially');
  t.assert(radarSlot._innerHTML.indexOf('data-action="sight-lines"') !== -1
    && radarSlot._innerHTML.indexOf('id="mp-more-sight"') !== -1,
    'More menu offers the sight-lines toggle (PR-TF.3)');
  radarWin.MapPanel.unmount();

  // ── 3f. Waypoint point forecast (PR-TF.27) ─────────────────────────
  console.log('\n3f. Waypoint point forecast (PR-TF.27)');
  var fcWin = loadMapPanel();
  var fcSlot = createSlotEl();
  fcSlot.closest = function () { return fullWrapper; };
  fcWin.MapPanel.mount(fcSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Camp', type: 'waypt' }
    ],
    transportMode: 'walk'
  });
  var fcList = fcSlot.querySelector('#mp-wp-list');
  t.assert(fcList != null && fcList._innerHTML.indexOf('data-action="check-forecast"') !== -1,
    'waypoint menu offers Check Forecast (in-app point forecast)');
  t.assert(fcList != null && fcList._innerHTML.indexOf('data-action="shadow-check"') !== -1,
    'waypoint menu offers the ridge Shadow check (PR-TF.6)');
  fcWin.MapPanel.unmount();

  // ── 4. View transitions ─────────────────────────────────────────────
  console.log('\n4. View transitions');
  var slotEl4 = createSlotEl();
  var win4 = loadMapPanel();
  win4.MapPanel.mount(slotEl4, { lat: 40.0, lon: -3.0, name: 'Madrid' });

  // Simulate a click on the open-full button by setting view state directly
  // (in real use, the button handler does this)
  // Test that the panel can switch views — we verify by checking mount state.
  // Since we can't easily trigger the button click without a real DOM,
  // we test that the panel object is correctly structured for view switching.
  t.assert(slotEl4._innerHTML.indexOf('mp-condensed') !== -1, 'After first mount, view is condensed');

  // ── 3b. Return-to-caller close hook (user request) ───────────────────
  // Favourites/Discovery "Create route" opens the map from an item detail
  // subpanel. MapPanel hooks the inspector's close() one-shot (via
  // props.onMapClosed) so dismissing the map (✕/ESC) re-opens the item
  // detail instead of dropping on the base list / closing the inspector.
  console.log('\n3b. Return-to-caller close hook');
  var closeCalls = 0;
  var restoredCalls = 0;
  var closeWin = loadMapPanel({
    globalRightInspector: {
      close: function () { closeCalls++; },
      open: function () {},
      mountPanel: function () {}
    }
  });
  var closeSlot = createSlotEl();
  closeSlot.closest = function () { return fullWrapper; };
  closeWin.MapPanel.mount(closeSlot, {
    newRoute: true,
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }],
    transportMode: 'walk',
    onMapClosed: function () { restoredCalls++; }
  });
  t.equal(closeWin.MapPanel.getWaypoints().length, 1, 'close-hook mount still seeds the origin waypoint');
  closeWin.globalRightInspector.close();
  t.equal(closeCalls, 1, 'inspector close() ran once');
  t.equal(restoredCalls, 1, 'onMapClosed ran after the map closed');
  // One-shot: the wrapper restored the original close, so a second call
  // must not fire the callback again.
  closeWin.globalRightInspector.close();
  t.equal(closeCalls, 2, 'original close() stays in place after the hook fired');
  t.equal(restoredCalls, 1, 'close hook is one-shot (not re-armed)');
  closeWin.MapPanel.unmount();

  // ── 5. Waypoints (internal logic) ────────────────────────────────────
  console.log('\n5. Waypoints logic');
  // The waypoint list rendering requires a full view; test internal helpers instead.

  // Haversine distance: Madrid → Barcelona ≈ 505 km
  // lat 40.4168, lon -3.7038 → lat 41.3874, lon 2.1686
  // We can't call _haversineKm directly (it's private), so we verify via any exposed path.

  // Test that the panel handles edge cases in getContent
  var emptyWin = loadMapPanel();
  var emptyContent = emptyWin.MapPanel.getContent(null);
  t.assert(typeof emptyContent === 'string' && emptyContent.length > 0,
    'getContent(null) returns HTML (falls back to default location)');
  t.assert(emptyContent.indexOf('Ciudad Real') !== -1,
    'getContent(null) falls back to Ciudad Real');

  // getContent with partial props
  var partialContent = emptyWin.MapPanel.getContent({ lat: 51.5074 });
  t.assert(typeof partialContent === 'string' && partialContent.length > 0,
    'getContent(partial props) returns HTML');

  // ── 5b. Waypoint auto-name matches list position (user request) ────
  console.log('\n5b. Waypoint auto-name matches list position');
  // Editing a route with 2 waypoints, then adding a new one via the map
  // right-click menu: the caller passes 'Waypoint N' numbered from ITS OWN
  // marker count (often 0), which used to mislabel the row 'Waypoint 1'.
  // The panel must renumber from the route list (mp-wp-num position).
  var wpWin = loadMapPanel();
  var wpSlot = createSlotEl();
  var wpFull = { classList: { contains: function (n) { return n === 'fullscreen'; } } };
  wpSlot.closest = function () { return wpFull; };
  wpWin.MapPanel.mount(wpSlot, {
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Creek', type: 'waypt' }
    ]
  });
  t.equal(wpWin.MapPanel.getWaypoints().length, 2, 'edit mount loads 2 waypoints');
  wpWin.MapPanel.addWaypoint(40.2, -3.2, 'Waypoint 1');
  var wps = wpWin.MapPanel.getWaypoints();
  t.equal(wps.length, 3, 'addWaypoint appends a third waypoint');
  t.equal(wps[2].name, 'Waypoint 3', 'auto-generated waypoint name matches list position (mp-wp-num)');
  wpWin.MapPanel.addWaypoint(40.3, -3.3, 'Casa Rural');
  t.equal(wpWin.MapPanel.getWaypoints()[3].name, 'Casa Rural', 'explicit waypoint name is preserved');
  wpWin.MapPanel.unmount();

  // ── 5c. Waypoint ETAs follow the selected transport mode (user request) ─
  console.log('\n5c. Waypoint ETA follows transport mode');
  // ~14 km leg: walk (4.5 km/h) ≈ 3h7m, car (45 km/h) ≈ 19m.
  function etaSlot() {
    var el = createSlotEl();
    var capture = {
      _innerHTML: '',
      set innerHTML(v) { this._innerHTML = v; },
      get innerHTML() { return this._innerHTML; },
      querySelectorAll: function () { return []; }
    };
    el.querySelector = function (sel) { return sel === '#mp-wp-list' ? capture : null; };
    el.capture = capture;
    return el;
  }
  function mountEta(mode) {
    var w = loadMapPanel();
    var slot = etaSlot();
    slot.closest = function () { return { classList: { contains: function (n) { return n === 'fullscreen'; } } }; };
    w.MapPanel.mount(slot, {
      transportMode: mode,
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'Mid', type: 'waypt' },
        { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
      ]
    });
    w.MapPanel.unmount();
    return slot.capture._innerHTML;
  }
  var walkHtml = mountEta('walk');
  var carHtml = mountEta('car');
  t.assert(walkHtml.indexOf('mp-wp-eta') !== -1, 'waypoint list renders ETA chips');
  t.assert(walkHtml.indexOf('~3h') !== -1, 'walking mode shows an ~3h ETA for the ~14 km leg (got "' + walkHtml.replace(/\s+/g, ' ').slice(0, 200) + '")');
  t.assert(carHtml.indexOf('~19m') !== -1, 'driving mode shows an ~19m ETA for the same leg (got "' + carHtml.replace(/\s+/g, ' ').slice(0, 200) + '")');
  t.assert(walkHtml.indexOf('~3h') !== -1 && carHtml.indexOf('~19m') !== -1 && walkHtml !== carHtml,
    'ETA output differs by transport mode');

  // ── 6. i18n attributes present in HTML ───────────────────────────────
  console.log('\n6. i18n attributes presence');
  var i18nWin = loadMapPanel();
  var fullContent = i18nWin.MapPanel.getContent({ lat: 40.0, lon: -3.0, name: 'Test' });

  // Since default view is condensed, only condensed i18n attributes are present
  t.assert(fullContent.indexOf('data-i18n=') !== -1 || fullContent.indexOf('data-i18n-') !== -1,
    'HTML contains data-i18n attributes');

  // Verify specific i18n keys are embedded
  t.assert(fullContent.indexOf('panel.map.openFull') !== -1,
    'Condensed HTML includes panel.map.openFull i18n key');

  // ── 7. unmount() cleans up ───────────────────────────────────────────
  console.log('\n7. unmount() cleans up');
  var slotEl7 = createSlotEl();
  var win7 = loadMapPanel();
  win7.MapPanel.mount(slotEl7, { lat: 40.0, lon: -3.0 });
  var threw7 = false;
  try { win7.MapPanel.unmount(); } catch (_) { threw7 = true; }
  t.assert(!threw7, 'unmount() does not throw');

  // unmount on a panel that was never mounted should not throw
  var win7b = loadMapPanel();
  threw7 = false;
  try { win7b.MapPanel.unmount(); } catch (_) { threw7 = true; }
  t.assert(!threw7, 'unmount() on never-mounted panel does not throw');

  // ── 8. refresh() ─────────────────────────────────────────────────────
  console.log('\n8. refresh()');
  var slotEl8 = createSlotEl();
  var win8 = loadMapPanel();
  win8.MapPanel.mount(slotEl8, { lat: 40.0, lon: -3.0, name: 'Before' });
  var beforeLen = slotEl8._innerHTML.length;
  win8.MapPanel.refresh(slotEl8, { lat: 41.0, lon: -4.0, name: 'After' });
  t.assert(slotEl8._innerHTML.length > 0, 'refresh() sets slotEl.innerHTML');
  t.assert(slotEl8._innerHTML.indexOf('After') !== -1, 'refresh() HTML contains new location name');

  // ── 9. HTML escaping ─────────────────────────────────────────────────
  // ── 8b. Save/Update CTA contract ────────────────────────────────────
  console.log('\n8b. Save/Update CTA + secondary action');
  var mpSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // Edit mode renames the CTA to "Update Route" (data-i18n + visible text).
  t.assert(/panel\.map\.updateRoute/.test(mpSrc) && /'💾 Update Route'/.test(mpSrc),
    'edit mode uses panel.map.updateRoute key + "Update Route" label');
  // Save mode keeps "Save Route" with the tall variant.
  t.assert(/mp-btn-primary--tall/.test(mpSrc),
    'Save/Update CTA gets the tall variant');
  // Secondary "Save & plan trip" action renders only in edit mode (the
  // template emits it inside the _editRouteId ternary, nowhere else).
  t.assert(/id="mp-save-plan-btn"/.test(mpSrc) && /panel\.map\.savePlanTrip/.test(mpSrc),
    'edit mode adds the secondary Save & plan trip button');
  t.assert(/\(_editRouteId \? '<button type="button" class="ul-cta ul-cta--ghost" id="mp-save-plan-btn"/.test(mpSrc),
    'secondary button gated by the edit-mode ternary (canonical ul-cta --ghost)');
  // The id appears once in the template markup + once in the querySelector
  // binding — exactly two occurrences, no stray duplicates.
  t.assert((mpSrc.match(/mp-save-plan-btn/g) || []).length === 2,
    'secondary button id appears exactly twice (markup + binding)');
  // Shared persist helper so both CTAs save exactly the same way.
  t.assert(/function _persistRoute/.test(mpSrc) && /function _landOnSavedRoutes/.test(mpSrc),
    'persist + land helpers extracted (single save path)');
  // Read-only mounts never surface the save CTA's waypoint requirement in a
  // blocking way — the persist helper guards waypoint count.
  t.assert(/Add at least 2 waypoints to create a trip/.test(mpSrc),
    'waypoint guard retained in persist helper');
  // Real elevation wiring (user request): _persistRoute re-attaches real
  // per-waypoint elevation from the cached ORS geometry ([lon,lat,elev])
  // before saving, and the shared _attachWaypointElevation helper also
  // powers _pushElevationData — no fake elevation values anywhere.
  t.assert(/function _attachWaypointElevation\(wps, coords\)/.test(mpSrc),
    'elevation attach helper extracted');
  t.assert(/if \(_routeElevCoords\) \{[\s\S]*?_attachWaypointElevation\(_panelState\.waypoints, _routeElevCoords\)/.test(mpSrc),
    'persist re-attaches real elevation from the ORS geometry cache');
  t.assert(/\b_attachWaypointElevation\(_panelState\.waypoints, coords\)/.test(mpSrc),
    '_pushElevationData reuses the shared helper at route time');
  t.assert(!/elev != null \? [^;]*: 500/.test(mpSrc),
    'no fake 500m elevation fallback in the panel');
  // Nearest-coordinate math survives (m/deg lat 111320 + cos-scaled lon).
  t.assert(/\* 111320[\s\S]*?Math\.cos\(wp\.lat \* Math\.PI \/ 180\)/.test(mpSrc),
    'elevation matching uses the lat/lon meter scaling (no fabricated values)');

  var mpCss = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(/\.mp-btn-primary--tall \{[\s\S]*?height: 36px/.test(mpCss),
    'tall CTA CSS has reduced height (36px)');
  // Canonical .ul-cta --ghost: the bespoke .mp-btn-secondary rules are
  // gone; the scoped id rule stretches it full-width, keeps the 40px
  // height, and adds the 8px breathing gap under the tall primary CTA
  // (the .ul-cta base already resets the legacy button margin leak).
  t.assert(/#mp-save-plan-btn \{[\s\S]*?width: 100%[\s\S]*?min-height: 40px[\s\S]*?margin-top: 8px/.test(mpCss),
    'secondary CTA stretches full-width with a 40px height + 8px gap');
  // Ghost base colors at --text-tertiary; the scoped rule keeps the old
  // --text-secondary weight so the meaningful secondary action doesn't
  // read as disabled (reviewer nit, applied).
  t.assert(/#mp-save-plan-btn \{[^}]*?color: var\(--text-secondary, #94a3b8\)/.test(mpCss),
    'secondary CTA keeps a legible --text-secondary color');
  t.assert(!/\.mp-btn-secondary/.test(mpCss),
    'bespoke .mp-btn-secondary rules removed (canonical ul-cta --ghost)');
  // The primary CTA also resets the same legacy `button { margin-top: 25px }`
  // leak so the pinned action pair stays vertically flush.
  t.assert(/\.mp-btn-primary \{[\s\S]*?margin: 0;/.test(mpCss),
    'primary CTA resets the legacy button margin leak');
  t.assert(/radial-gradient\([^)]*#a78bfa/.test(mpCss) || /--violet/.test(mpCss),
    'sidebar gets the violet color wash');
  t.assert(/radial-gradient\([^)]*#06b6d4/.test(mpCss) || /--accent/.test(mpCss),
    'header gets the cyan color wash');

  console.log('\n9. HTML escaping');
  var escWin = loadMapPanel();
  var escContent = escWin.MapPanel.getContent({ lat: 40.0, lon: -3.0, name: '<script>alert("xss")</script>' });
  t.assert(escContent.indexOf('<script>') === -1, 'Location name is HTML-escaped (no raw <script>)');
  t.assert(escContent.indexOf('&lt;script&gt;') !== -1, 'Location name uses HTML entities');

  // ── 10. PR-TF.9 gradient-adjusted walking ETA ──────────────────────
  console.log('\n10. PR-TF.9 gradient-adjusted walking ETA');
  var mpSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/function _paceProfile\(\)/.test(mpSrc), 'MapPanel exposes the _paceProfile helper');
  t.assert(/PaceEngine\.timeAtDistance/.test(mpSrc),
    'walking ETA delegates to PaceEngine.timeAtDistance');
  t.assert(/_currentTransport\(\) === 'walk' && _paceProfile\(\)/.test(mpSrc),
    'pace-engine ETA is gated to walk mode with an elevation profile');
  t.assert(/summary\.distance/.test(mpSrc) && /c\[2\]/.test(mpSrc),
    '_paceProfile reads total km from the ORS summary + z-values from geometry');
  t.assert(/_paceProfileCache = null/.test(mpSrc),
    'pace-profile cache resets alongside _routeFeature');

  // ── 11. Unified demo badge (2026-08) ───────────────────────────────
  console.log('\n11. Unified demo badge (canonical widget-style markup)');
  var mpDemoSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/class="plugin-demo-badge" id="mp-demo-badge"/.test(mpDemoSrc),
    'demo badge uses the shared .plugin-demo-badge class (not mp-demo-badge)');
  t.assert(/data-gp-action="demo-api-keys"/.test(mpDemoSrc)
    && /data-demo-provider="openrouteservice"/.test(mpDemoSrc)
    && /role="button"/.test(mpDemoSrc) && /tabindex="0"/.test(mpDemoSrc),
    'demo badge carries the canonical deep-link + provider + button contract');
  t.assert(/Demo data/.test(mpDemoSrc) && /9888/.test(mpDemoSrc),
    'demo badge reads ⚠️ Demo data (unified label, not the old 🎭 Demo)');
  t.assert(/DemoDataDialog/.test(mpDemoSrc) && /providerKey: 'openrouteservice'/.test(mpDemoSrc),
    'demo badge opens the shared DemoDataDialog focused on the ORS key');
  t.assert(!/mp-demo-badge\s*\{/.test(mapPanelCss),
    'the old .mp-demo-badge CSS chip is removed (shared class styles it now)');

  // ── 12. Panel CSS polish (2026-08) ────────────────────────────────
  // 1) Header popovers (tile/overlay/transport/more) were painting BEHIND
  //    the map: Leaflet's panes carry z-index up to ~1000 and escaped their
  //    container (no stacking context), beating the popovers capped inside
  //    the header's z-index:10 context. .mp-map now contains them. 2) The
  //    demo badge never wraps to two lines. 3) The sidebar toggle grip is
  //    wider for touch. 4) The collapsed sidebar hugs the toggle instead of
  //    leaving a 40px empty column.
  console.log('\n12. Panel CSS polish (popover layering, badge 1-line, toggle width, collapsed gap)');
  t.assert(/\.mp-map\s*\{[^}]*z-index:\s*0/.test(mapPanelCss),
    '.mp-map contains Leaflet (z-index:0) so header popovers paint above the map panes');
  t.assert(/\.mp-calc-wrap\s*\{[^}]*flex-wrap:\s*wrap/.test(mapPanelCss)
    && /\.mp-calc-wrap \.plugin-demo-badge\s*\{[^}]*white-space:\s*nowrap/.test(mapPanelCss),
    'demo badge stays on one line (nowrap + whole-unit wrap fallback)');
  t.assert(/\.mp-sidebar-toggle\s*\{[^}]*width:\s*16px/.test(mapPanelCss),
    'sidebar toggle grip is wider for touch (16px base)');
  t.assert(/\.mp-sidebar\.collapsed\s*\{[^}]*width:\s*20px/.test(mapPanelCss)
    && /\.mp-sidebar\.collapsed\s*\{[^}]*padding:\s*0/.test(mapPanelCss),
    'collapsed sidebar hugs the toggle strip (no 40px empty column)');

  // ── 13. Fresh drill-in boots the map (SavedRoutes → Edit blank-map fix) ─
  // On every mount the map boot guard (_mapInitialized) + pending init timer
  // are reset, so a re-mounted panel (e.g. Saved Routes → Edit) re-boots the
  // map into its NEW #map-inline-container instead of early-returning with a
  // stale true guard → blank map.
  console.log('\n13. Mount resets the map-boot guard (no blank map on edit drill-in)');
  var mpBootSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/function mount\(slotEl, props\) \{[\s\S]*?_mapInitialized = false;[\s\S]*?clearTimeout\(_initTimer\);/.test(mpBootSrc),
    'mount() resets _mapInitialized + the init timer before rendering');
  t.assert(/function _initInlineMap\(home\) \{[\s\S]*?if \(_mapInitialized\) return;/.test(mpBootSrc),
    '_initInlineMap early-returns only when the guard is set (now reset on every mount)');

  // ── Done ──
  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

runTests().catch((err) => {
  console.error('MapPanel.tests.js crashed:', err && err.stack || err);
  process.exit(1);
});
