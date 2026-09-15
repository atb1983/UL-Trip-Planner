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
  /** Structural compare for the id/patch payloads the panel hands the store. */
  deepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const b = JSON.stringify(expected);
    if (a === b) { this.passed++; }
    else { this.failed++; this.failures.push(msg + ' — expected ' + b + ', got ' + a); console.log('  ✗ ' + msg + ' (expected ' + b + ', got ' + a + ')'); }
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
  /** Every element mockDocument.createElement handed out (see below). */
  const createdEls = [];
  /** Set once `win` exists — createElement runs later, from inside the vm. */
  let winRef = null;
  const mockDocument = {
    // createElement records every element it hands out, so a test can drive the
    // inline-rename input the POI rows build (its Enter/blur commits a name
    // through the store — a persisted write worth covering).
    createElement: () => {
      const listeners = {};
      const el = {
        _innerHTML: '',
        value: '',
        style: {},
        className: '',
        _listeners: listeners,
        set innerHTML(v) { this._innerHTML = v; },
        get innerHTML() { return this._innerHTML; },
        querySelector: () => null,
        // A built surface (the point-type picker) is wired from the elements it
        // queries: a test can hand them over per selector through
        // `win.__pickerEls` and drive the REAL picker path instead of poking
        // panel state by hand.
        querySelectorAll: (sel) => {
          const provided = winRef && winRef.__pickerEls && winRef.__pickerEls[sel];
          return provided || { length: 0 };
        },
        addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: () => {},
        setAttribute: () => {},
        focus: () => {},
        select: () => {},
        appendChild: () => {},
        fire: (t, ev) => { (listeners[t] || []).forEach((fn) => fn(ev || { preventDefault() {} })); },
      };
      createdEls.push(el);
      return el;
    },
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    body: { contains: () => false, appendChild: () => {}, removeChild: () => {}, firstChild: null },
  };
  const mockLocalStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const win = Object.assign(
    { __createdEls: createdEls },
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
        // Canonical preview markup (mapLeaflet.mapPreviewHtml) — mirrors the
        // shipping string so the panel's host/id contract is exercised here.
        mapPreviewHtml: (opts) => '<div class="mp-cond-map map-readonly" id="map-inline-container"'
          + ' aria-label="' + ((opts && opts.ariaLabel) || 'Read-only map preview') + '"></div>',
      },
    },
    mockWindow || {}
  );
  winRef = win;
  const sandbox = { console, setTimeout, clearTimeout, document: mockDocument, window: win };
  vm.createContext(sandbox);
  // The panel's ONE import (the global POI store, an ESM module) is removed by
  // stripEsm above, so the binding would be undefined here and the panel would
  // run with an empty library. A test that needs global POIs supplies the
  // factory through the window and we declare the binding the import provided
  // in the real module — same call shape, no ESM required by this CJS harness.
  const poiShim = win.__poiStoreFactory ? 'var getPoiStore = window.__poiStoreFactory;\n' : '';
  // The route-role rule (what is a route stop, and which stop is the origin /
  // destination) is imported from the shared ESM helper module. This harness
  // strips imports, so it loads the REAL module — export-stripped, in the same
  // script scope — and binds the names the import would have provided. A stub
  // here would let a wrong role model pass its own tests.
  const helpersSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  const roleShim = stripEsm(helpersSrc)
    + '\nvar _ruIsRoutingWaypoint = isRoutingWaypoint;'
    + '\nvar _ruRouteEndpoints = routeEndpoints;'
    + '\nvar _ruAssignRouteRoles = assignRouteRoles;\n';
  vm.runInContext(roleShim + poiShim + stripEsm(src), sandbox);
  return sandbox.window;
}

/**
 * Faithful in-memory stand-in for src/services/PoiStore.mjs, covering the
 * interface the panel contracts on: snapshot() / subscribe() / refresh() plus
 * the local-first add / update / remove. The store's OWN behaviour (outbox
 * ordering, per-user cache, offline replay) is covered by
 * src/services/PoiStore.tests.mjs; this exists so the panel↔store seam can be
 * driven here without an async ESM import in a synchronous CJS test file.
 */
function makeFakePoiStore(seed) {
  var pois = (seed || []).map(function (p) { return Object.assign({}, p); });
  var subs = new Set();
  var store = {
    calls: { add: [], update: [], remove: [], refresh: 0 },
    snapshot: function () {
      return { pois: pois.map(function (p) { return Object.assign({}, p); }), pending: 0 };
    },
    subscribe: function (fn) { subs.add(fn); return function () { subs.delete(fn); }; },
    refresh: function () { store.calls.refresh++; return Promise.resolve({ hydrated: true, pending: 0 }); },
    add: function (fields) {
      var poi = Object.assign({ id: 'poi-' + (pois.length + 1) }, fields);
      store.calls.add.push(poi);
      pois.push(poi);
      notify('add');
      return Promise.resolve({ ok: true });
    },
    update: function (id, patch) {
      store.calls.update.push([id, patch]);
      var hit = pois.filter(function (p) { return p.id === id; })[0];
      if (!hit) return Promise.resolve({ ok: false });
      Object.assign(hit, patch);
      notify('update');
      return Promise.resolve({ ok: true });
    },
    remove: function (id) {
      store.calls.remove.push(id);
      pois = pois.filter(function (p) { return p.id !== id; });
      notify('remove');
      return Promise.resolve({ ok: true });
    },
    resetForUser: function () {},
    get pending() { return 0; },
    get userId() { return 'u-test'; },
  };
  function notify(source) { subs.forEach(function (fn) { fn(store.snapshot(), source); }); }
  return store;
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
      // PR-TF.5: expose a capture element for the waypoint lists so
      // _renderWaypointList()'s HTML can be asserted in the sandbox.
      if (sel === '#mp-route-stops' || sel === '#mp-poi-list') {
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
        // Clone per-selector so route stops and POIs don't overwrite each other
        var key = sel;
        if (!this._wpLists) this._wpLists = {};
        if (!this._wpLists[key]) {
          this._wpLists[key] = {
            _innerHTML: '',
            set innerHTML(v) { this._innerHTML = v; },
            get innerHTML() { return this._innerHTML; },
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            querySelector: function () { return null; },
            querySelectorAll: function () { return []; },
            addEventListener: function () {}
          };
        }
        return this._wpLists[key];
      }
      return null;
    },
    querySelectorAll: function (sel) { return []; },
  };
  return el;
}

/**
 * Open-div stack at the first occurrence of `needle` — the STRING-level
 * equivalent of the browser's element tree, used to pin markup NESTING.
 *
 * Only <div> is tracked: every layout wrapper in the full view (.mp-body,
 * .mp-map-col, .mp-sidebar, .mp-details) is a div, and a stray non-div tag
 * cannot move a div out of its parent. The id-presence assertions the file
 * already had cannot see an unclosed wrapper — that is exactly how the map
 * column once swallowed the sidebar.
 */
function divOpenStackBefore(html, needle) {
  var at = html.indexOf(needle);
  if (at === -1) return null;
  var re = /<(\/?)(div)\b/gi;
  var stack = [];
  var m;
  while ((m = re.exec(html)) !== null) {
    if (m.index >= at) break;
    if (m[1] === '/') { stack.pop(); } else { stack.push(m.index); }
  }
  return stack;
}

/** `<div>` open/close totals for a rendered markup string. */
function divOpenCount(html) {
  var opens = (html.match(/<div\b/gi) || []).length;
  var closes = (html.match(/<\/div\b/gi) || []).length;
  return { opens: opens, closes: closes };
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
  // Fit-all-waypoints is now PART of the zoom control (user request): it is
  // appended into the zoom button's .leaflet-bar below zoom-out, with a clean
  // frame+arrows SVG instead of the measuring-rule emoji. It must not be a
  // standalone .map-action-btn anymore.
  t.assert(/map-fit-zoom-btn/.test(mapViewCss)
    && /leaflet-control-zoom-out map-fit-zoom-btn/.test(mapViewCss)
    && /_fitAllWaypoints\(\)/.test(mapViewCss),
    'fit button is appended into the zoom control bar (map-fit-zoom-btn)');
  // Regression (saved-route preview): the Fit-all-waypoints button lives on
  // the shared zoom control, so _fitAllWaypoints must also read the marker
  // groups consumers draw on the singleton map — SavedRoutesPanel's read-only
  // preview (_srPreviewGroup), its draw mode (_srDrawGroup), and MapPanel's
  // own group (_mpWpGroup). Before this, clicking it on a saved-route preview
  // reported "Need at least 2 waypoints to fit." even when the route had
  // dozens of waypoints on the map, because only MapPanel's JS waypoint state
  // (empty/stale there — MapPanel isn't mounted) was consulted.
  t.assert(/_collectMarkerGroup\(mapInstance\._srPreviewGroup\)/.test(mapViewCss)
    && /_collectMarkerGroup\(mapInstance\._srDrawGroup\)/.test(mapViewCss)
    && /_collectMarkerGroup\(mapInstance\._mpWpGroup\)/.test(mapViewCss)
    && /if \(mapInstance\._mpWpGroup\) \{[\s\S]*?_pushMapPanelWaypoints\(\)/.test(mapViewCss),
    'fit-all-waypoints reads consumer marker groups (sr preview/draw + mp), not just MapPanel JS state');
  t.assert(/\.leaflet-bar\.leaflet-control-zoom/.test(mapViewCss)
    && !/Fit all waypoints[\s\S]{0,200}map-action-btn/.test(mapViewCss),
    'fit button is no longer a separate .map-action-btn (moved into zoom bar)');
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
  // …and the CSS does hide them. The header TOOLBAR (tile / activity / ⋮) is
  // route-planning chrome: a read-only viewer must not offer it (user
  // request — the toolbar was still on screen in the designer's read-only
  // drill-in).
  t.assert(/\.mp-readonly-mode \.mp-header-toolbar[\s\S]{0,200}?display: none/.test(mapPanelCss),
    'read-only mode hides the header toolbar (viewer keeps only the map + title)');
  t.assert(/\.mp-readonly-mode:not\(\.mp-readonly-route-mode\) \.mp-sidebar/.test(mapPanelCss)
    && /\.mp-readonly-route-mode \.mp-sidebar[\s\S]{0,100}?display: flex/.test(mapPanelCss),
    'read-only route previews keep the right sidebar while single-location viewers hide it');
  // Keep this assertion next to the read-only mount contract, using the source
  // already loaded for this test section. `mpBootSrc` is declared later in the
  // file for the boot-guard group and is undefined here due to var hoisting.
  var readOnlyRouteSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/var _isReadOnlyRouteDrillIn =/.test(readOnlyRouteSrc)
    && /_isReadOnlyRouteDrillIn/.test(readOnlyRouteSrc)
    && /_panelState\.view = 'full'/.test(readOnlyRouteSrc),
    'a read-only route preview mounts the full map layout so the sidebar is present');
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

  // ── 3b. read-only drill-in draws the supplied route ─────────────────
  // User report 2026-09: tapping the trip map preview opened the full map but
  // drew nothing — no route line, no waypoints. Root cause: the read-only
  // branch dropped the supplied geometry and, unlike editable mode, had no
  // straight-line fallback. This drives the real mount + onReady path (stubbed
  // Leaflet) and asserts the viewer draws both the markers AND a line.
  console.log('\n3b. read-only drill-in draws the supplied waypoint route');
  var roDrawn = { markers: 0, polylines: [] };
  var roMi = {
    _mpWpGroup: null, _mpRoute: null,
    removeLayer: function () {}, addLayer: function () {},
    hasLayer: function () { return false; }, on: function () {},
    invalidateSize: function () {}, fitBounds: function () {}, setView: function () {},
    latLngToContainerPoint: function () { return { x: 0, y: 0 }; }
  };
  var roWin = null;
  roWin = loadMapPanel({
    L: {
      layerGroup: function () {
        return {
          addLayer: function () {}, addTo: function () { return this; },
          getBounds: function () { return { _b: true }; }, eachLayer: function () {}
        };
      }
    },
    mapLeaflet: {
      readHomeLocation: function () { return { lat: 40, lon: -3, name: 'Home' }; },
      rescueMapModal: function () {},
      // Canonical preview markup — mirrors mapLeaflet.mapPreviewHtml.
      mapPreviewHtml: function (opts) {
        return '<div class="mp-cond-map map-readonly" id="map-inline-container"'
          + ' aria-label="' + ((opts && opts.ariaLabel) || 'Read-only map preview') + '"></div>';
      },
      openMap: function () {},
      mapInstance: null,
      switchBaseLayer: function () {},
      clearRouteOverlays: function () { return 0; },
      waypointTooltipHtml: function () { return ''; },
      applyMarkerColors: function () {},
      makeWaypointMarker: function () {
        roDrawn.markers++;
        return { on: function () {}, _mpWpIdx: 0 };
      },
      createRoutePolyline: function (latlngs) {
        roDrawn.polylines.push(latlngs);
        return { addTo: function () { return this; }, getBounds: function () { return { _b: true }; } };
      },
      bootInlineMap: function (opts) {
        roWin.mapLeaflet.mapInstance = roMi;
        if (opts && typeof opts.onReady === 'function') opts.onReady();
        return true;
      }
    }
  });
  var roSlot = createSlotEl();
  roWin.MapPanel.mount(roSlot, {
    readOnly: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
    ]
  });
  t.assert(roWin.MapPanel.getWaypoints().length === 2, 'read-only drill-in keeps the supplied waypoints');
  t.assert(roSlot._innerHTML.indexOf('map-readonly') !== -1, 'read-only drill-in renders the read-only map container');
  // The inline map boots on a 50ms timer; let it fire + draw.
  await new Promise(function (resolve) { setTimeout(resolve, 90); });
  t.assert(roDrawn.markers === 2, 'read-only drill-in draws a marker per supplied waypoint (got ' + roDrawn.markers + ')');
  t.assert(roDrawn.polylines.length === 1 && roDrawn.polylines[0].length === 2,
    'read-only waypoint-only route draws a straight line through the waypoints (got ' + roDrawn.polylines.length + ')');
  roWin.MapPanel.unmount();

  // User report: editing a saved route could open in the condensed card — the
  // map preview with NO #mp-sidebar — when the wrapper-fullscreen sync raced
  // the sheet mount. An editable drill-in (real waypoints, not read-only)
  // must open the FULL canvas so the collapsible/expandable sidebar (search,
  // waypoints, actions) is present even when the wrapper is NOT detected as
  // fullscreen.
  var editSlot = createSlotEl();
  editSlot.closest = function () { return { classList: { contains: function () { return false; } } }; };
  // The edit mount arms the unsaved-changes beforeunload guard, so the mock
  // window needs listener stubs (keeps the default readHomeLocation too).
  var editWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  editWin.MapPanel.mount(editSlot, {
    routeId: 'r1', routeName: 'Imported', transportMode: 'walk',
    waypoints: [
      { lat: 42.4388, lon: -71.1192, name: '5066', type: 'origin' },
      { lat: 42.4392, lon: -71.1187, name: 'end', type: 'dest' }
    ]
  });
  t.assert(editSlot._innerHTML.indexOf('mp-full') !== -1,
    'edit drill-in opens the FULL map canvas even without a fullscreen wrapper');
  t.assert(/id="mp-sidebar"/.test(editSlot._innerHTML),
    'edit drill-in renders the collapsible #mp-sidebar (not condensed)');
  t.assert(editSlot._innerHTML.indexOf('mp-condensed') === -1,
    'edit drill-in does NOT fall back to the condensed card');

  // The sidebar is the RIGHT grid column of .mp-body, so it must be a DIRECT
  // child of it — a sibling of .mp-map-col, not a descendant. When the full
  // view shipped an unclosed `.mp-map-col` (its closing `</div>` was counted
  // against .mp-details), the browser nested #mp-sidebar inside the map
  // column: the sidebar stacked under the Details panel and .mp-body's second
  // grid column stayed blank (user report). Pin the tree SHAPE here, not just
  // the presence of the id — the string-level id assertions above passed the
  // whole time the layout was broken.
  var fullHtml = editSlot._innerHTML;
  var sidebarStack = divOpenStackBefore(fullHtml, '<div class="mp-sidebar"');
  t.assert(sidebarStack && sidebarStack.length === 2,
    '#mp-sidebar is a direct .mp-body child (open div depth 2, got '
      + (sidebarStack ? sidebarStack.length : 'null') + ')');
  // The map column must be fully balanced across its own slice (open tag → the
  // sidebar's open tag). A net +1 there IS the unclosed-wrapper bug; the
  // sibling check above is only meaningful together with this one.
  var mapColSlice = fullHtml.slice(fullHtml.indexOf('<div class="mp-map-col">'),
    fullHtml.indexOf('<div class="mp-sidebar"'));
  t.assert(divOpenCount(mapColSlice).opens === divOpenCount(mapColSlice).closes,
    '.mp-map-col opens and closes inside its own slice before #mp-sidebar opens (got '
      + divOpenCount(mapColSlice).opens + ' open vs ' + divOpenCount(mapColSlice).closes + ' close)');
  t.assert(divOpenCount(fullHtml).opens === divOpenCount(fullHtml).closes,
    'full view HTML has balanced <div>/</div> — no wrapper swallows its sibling (got '
      + divOpenCount(fullHtml).opens + ' open vs ' + divOpenCount(fullHtml).closes + ' close)');
  editWin.MapPanel.unmount();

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

  // ── 3d. GPS trail menu (PR-TF.2 slices 2–3) ─────────────────────────
  console.log('\n3d. GPS trail menu (PR-TF.2)');
  // GPS trail is DEV-ONLY (user request): the toggle + its clear action
  // render only for developer users (fail-closed on missing identity) and
  // carry a DEV badge. First: a NON-dev mount must hide both.
  var plainWin = loadMapPanel();
  var plainSlot = createSlotEl();
  plainSlot.closest = function () { return fullWrapper; };
  plainWin.MapPanel.mount(plainSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
  ] });
  t.assert(plainSlot._innerHTML.indexOf('data-action="gps-trail"') === -1
    && plainSlot._innerHTML.indexOf('data-action="gps-trail-clear"') === -1
    && plainSlot._innerHTML.indexOf('mp-dev-badge') === -1,
    'non-dev users never see the GPS trail toggle, clear action, or DEV badge');
  plainWin.MapPanel.unmount();
  // Now a DEV mount: both items render, the toggle carries the badge.
  var trailWin = loadMapPanel({ globalIsUserDeveloper: function () { return true; } });
  var trailSlot = createSlotEl();
  trailSlot.closest = function () { return fullWrapper; };
  trailWin.MapPanel.mount(trailSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
  ] });
  var trailMore = trailSlot._innerHTML.slice(
    trailSlot._innerHTML.indexOf('id="mp-more-popover"'),
    trailSlot._innerHTML.indexOf('id="mp-more-popover"') + 900);
  t.assert(trailMore.indexOf('data-action="gps-trail"') !== -1
    && trailMore.indexOf('mp-dev-badge') !== -1,
    'More menu offers the GPS trail toggle with a DEV badge (dev users)');
  t.assert(trailMore.indexOf('data-action="gps-trail-clear"') !== -1,
    'Clear trail action returned to the More menu (Types popover was removed)');
  t.assert(trailSlot._innerHTML.indexOf('id="mp-overlay-popover"') === -1
    && trailSlot._innerHTML.indexOf('mp-overlay-pill') === -1,
    'the Types filter pill + popover are fully removed from the header');
  t.assert(trailSlot._innerHTML.indexOf('role="menuitemcheckbox"') !== -1
    && trailSlot._innerHTML.indexOf('aria-checked="false"') !== -1,
    'GPS trail toggle is an unchecked menuitemcheckbox initially');
  trailWin.MapPanel.unmount();

  // ── 3e. Offline-map download in the map editor (user request) ────
  console.log('\n3e. Offline map download in the map editor');
  // "Download map" scopes the app's ONE offline-map flow (the shared
  // OfflineMapAction controller) to the route being edited: a ⋮-menu item
  // that warms the waypoint bbox, flips to "Cached (click to delete)" when the
  // real SW cache covers it, and requires 2+ waypoints. The panel keeps NO
  // private copy of the flow — it only declares its target + hint.
  var dlSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/data-action="download-map"/.test(dlSrc)
    && /id="mp-more-dlmap"/.test(dlSrc),
    'the More menu offers a Download map item');
  t.assert(/function _cacheTargetForMap/.test(dlSrc)
    && /if \(!Array\.isArray\(wps\) \|\| wps\.length < 2\) return null;/.test(dlSrc)
    && /waypoints: wps,/.test(dlSrc),
    'the map editor resolves its own cache target (the waypoint bbox, 2+ points)');
  t.assert(/window\.OfflineMapAction/.test(dlSrc)
    && /OMA\.attach\(\{/.test(dlSrc)
    && /getButton: function \(\) \{ return \(_headerRoot\(\) \|\| slotEl\)\.querySelector\('#mp-more-dlmap'\); \}/.test(dlSrc)
    && /getTarget: _cacheTargetForMap/.test(dlSrc),
    'the item is bound to the SHARED OfflineMapAction controller');
  // Cost line: the controller prices the area before the download starts — the
  // item ships a label node + the hidden hint node it paints.
  t.assert(/<span data-cache-label>/.test(dlSrc) && /<span data-cache-hint hidden><\/span>/.test(dlSrc)
    && /label: '\[data-cache-label\]'/.test(dlSrc) && /hint: '\[data-cache-hint\]'/.test(dlSrc),
    'the item files the cost on its own sub-line before the click');
  const dlCss = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(/#mp-more-dlmap \{ flex-wrap: wrap; \}/.test(dlCss)
    && /#mp-more-dlmap \[data-cache-hint\]\[hidden\] \{ display: none; \}/.test(dlCss),
    'the 180px popover wraps the cost under the label instead of stretching it');
  // ⋯ menu grouping (map sidebar v2 mockup): a divider splits the actions that
  // own the route from the "open elsewhere" links, and it needs a rule — the
  // separator class was left behind when Export moved into this menu.
  const moreMenu = dlSrc.slice(dlSrc.indexOf('id="mp-more-popover"'),
    dlSrc.indexOf('id="mp-more-popover"') + 2400);
  t.assert(/mp-popover-separator/.test(moreMenu)
    && moreMenu.indexOf('mp-popover-separator') < moreMenu.indexOf('data-action="google-maps"')
    && moreMenu.indexOf('mp-popover-separator') > moreMenu.indexOf('data-action="download-map"'),
    'the More menu separates the route actions from the external links');
  t.assert(/\.mp-popover-separator \{[^}]*background:/.test(dlCss),
    'the separator is styled (an unstyled div would render as nothing at all)');
  // The whole point of the migration: exactly one warm/check/clear flow in the
  // app. If any of these reappear here, a second copy has grown back.
  t.assert(!/warmRouteTiles/.test(dlSrc) && !/isRouteCached/.test(dlSrc)
    && !/clearRouteCache/.test(dlSrc)
    && !/function _downloadCurrentMap/.test(dlSrc)
    && !/function _deleteCurrentMapCache/.test(dlSrc)
    && !/_mapCacheAvailable/.test(dlSrc),
    'no panel-local download/check/clear copy (one offline-map flow app-wide)');
  // The menu keeps its own delegated activation (no second click listener).
  t.assert(/case 'download-map':\r?\n\s*_toggleDownloadMap\(\);/.test(dlSrc)
    && /bind: false/.test(dlSrc),
    'clicking Download map delegates to the shared toggle (delegated handler owns activation)');
  // AUDIT FIX: this assertion used to PIN THE BUG. It required the download
  // path to carry `panel.map.needWaypoints`, whose dict value is "…to calculate
  // a route" — so tapping Download map with one waypoint told the user to
  // calculate a route. The download action has its own key now.
  t.assert(/_t\('panel\.map\.needWaypointsArea', 'Add at least 2 waypoints to download a map area'\)/.test(dlSrc)
    && /onMissingTarget: function \(\) \{/.test(dlSrc),
    'activating it with <2 waypoints explains what is missing');
  // One key per ACTION. `panel.map.needWaypoints` (route calculation) was also
  // serving the download-area and save-a-trip warnings, so all three gave the
  // same advice; three distinct keys can no longer collapse back into one.
  t.assert(/panel\.map\.needWaypointsArea/.test(dlSrc)
    && /panel\.map\.needWaypointsForTrip/.test(dlSrc)
    && !/'panel\.map\.needWaypoints', 'Add at least 2 waypoints to download a map area'/.test(dlSrc)
    && !/'panel\.map\.needWaypoints', 'Add at least 2 waypoints to create a trip'/.test(dlSrc),
    'download-area / save-trip warnings no longer reuse the route-calculation key');
  // F10: a download from the Map panel must record WHICH basemap it warmed, so
  // the Saved Routes badge check (which reads mapCacheTileId) agrees instead of
  // checking the 'osm' default and reporting a non-OSM download missing. Only
  // a download that REALLY stored tiles records it.
  t.assert(/function _persistMapCacheHint/.test(dlSrc)
    && /updateRouteCacheInfo\(_editRouteId/.test(dlSrc)
    && /outcome\.kind === 'download' && outcome\.ok\) _persistMapCacheHint\(\);/.test(dlSrc),
    'F10: a SUCCESSFUL map download persists the tile hint on the saved route');
  // F5: never fabricate per-waypoint elevation from the route summary — the
  // ramp was overwritten real profiles and fed the exports invented data.
  t.assert(!/wps\[w\.\]?\.elev = w \* stepElev/.test(dlSrc)
    && !/var stepElev = Math\.round\(elevGain/.test(dlSrc),
    'F5: no synthetic linear elevation ramp is written into the waypoints');
  t.assert(/function _updateStatsFromRoute[\s\S]{0,4000}?_evaluateElevationVisibility\(\);\s*\}/.test(dlSrc),
    'F5: the route-stats path defers to real elevation (evaluate/fetch), never a ramp');

  // F13: the map status banners + search/lifecycle toasts resolve through _t()
  // (they were hardcoded English and unreachable by data-i18n).
  t.assert(/panel\.map\.statusOffline/.test(dlSrc) && /panel\.map\.statusLimited/.test(dlSrc)
    && /_t\('panel\.map\.mapPreparing'/.test(dlSrc)
    && /_t\('panel\.map\.mapLoading'/.test(dlSrc)
    && /_t\('panel\.map\.mapReady'/.test(dlSrc)
    && /_t\('panel\.map\.mapUnavailable'/.test(dlSrc),
    'F13: connectivity + lifecycle banner copy is localized');
  t.assert(/_t\('panel\.map\.searchFailed'/.test(dlSrc)
    && /_t\('panel\.map\.searchTimeout'/.test(dlSrc)
    && /_t\('panel\.map\.routeCleared'/.test(dlSrc)
    && /_t\('panel\.map\.itemRemoved'/.test(dlSrc)
    && /_t\('panel\.map\.addSelected'/.test(dlSrc),
    'F13: search/removal/clear toasts + the Add Selected label are localized');

  // ── 3f. Rain/radar/sight removed from the map (user request) ──────
  console.log('\n3e. Rain/radar/sight removed from the map');
  var radarWin = loadMapPanel();
  var radarSlot = createSlotEl();
  radarSlot.closest = function () { return fullWrapper; };
  radarWin.MapPanel.mount(radarSlot, { newRoute: true });
  var radarOverlay = radarSlot._innerHTML.slice(
    radarSlot._innerHTML.indexOf('id="mp-overlay-popover"'),
    radarSlot._innerHTML.indexOf('id="mp-overlay-popover"') + 1400);
  t.assert(radarOverlay.indexOf('data-action="rain-overlay"') === -1
    && radarOverlay.indexOf('data-action="radar-overlay"') === -1
    && radarOverlay.indexOf('data-action="sight-lines"') === -1
    && radarOverlay.indexOf('id="mp-more-rain"') === -1
    && radarOverlay.indexOf('id="mp-more-radar"') === -1
    && radarOverlay.indexOf('id="mp-more-sight"') === -1,
    'rain/radar/sight toggles are absent from the Types popover');
  var radarMore = radarSlot._innerHTML.slice(
    radarSlot._innerHTML.indexOf('id="mp-more-popover"'),
    radarSlot._innerHTML.indexOf('id="mp-more-popover"') + 900);
  t.assert(radarMore.indexOf('data-action="rain-overlay"') === -1
    && radarMore.indexOf('data-action="radar-overlay"') === -1
    && radarMore.indexOf('data-action="sight-lines"') === -1,
    'rain/radar/sight items removed from the More menu');
  // The toggles + helpers were removed from the source entirely.
  var mpRadarSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(mpRadarSrc.indexOf('_toggleRadarOverlay') === -1
    && mpRadarSrc.indexOf('_toggleSightLines') === -1
    && mpRadarSrc.indexOf('RainViewer.latestFrame') === -1,
    'radar/sight toggle helpers removed from source');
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
  var fcList = fcSlot.querySelector('#mp-route-stops');
  // Route stops use the new roadmap visual (no context menu in the sidebar rows).
  t.assert(fcList != null
    && fcList._innerHTML.indexOf('data-action="check-forecast"') === -1
    && fcList._innerHTML.indexOf('data-action="shadow-check"') === -1,
    'route stop rows do not offer Check Forecast / Shadow check');
  // First / last waypoints are tagged Start / Destination by POSITION with
  // distinct icons (user request): green ⛳ start bubble, amber 🏁
  // destination bubble — matching the map marker colors. Drawn routes
  // don't set wp.type, so the bubble must not depend on it. The Start/End CHIP
  // that used to accompany these bubbles is removed (user request): it repeated
  // what the bubble already says and starved the stop's name column.
  t.assert(fcList != null && /mp-stop-icon[^>]*>⛳</.test(fcList._innerHTML),
    'first waypoint shows the green ⛳ Start bubble (position-based)');
  t.assert(fcList != null && /mp-stop-icon[^>]*>🏁</.test(fcList._innerHTML),
    'last waypoint shows the amber 🏁 Destination bubble (position-based)');
  // The terminal role chip was REMOVED (user request): the position bubble
  // already says which end is which, and the chip cost the name column 32-87px
  // of the sidebar's ~299px content width.
  t.assert(fcList != null && fcList._innerHTML.indexOf('mp-stop-role-badge') === -1,
    'stop rows carry no Start/End chip (the position bubble carries the meaning)');
  fcWin.MapPanel.unmount();

  // ── 3g. Stop reorder (drag handle + keyboard) ───────────────────────
  // The sidebar promises "tap to reorder"; the row's colour bar is now the
  // real grip. The terminals are POSITION-defined, so only intermediate stops
  // get a handle and only they can move — one commit path (reorderStop) serves
  // both the pointer drag and the ↑ / ↓ keyboard reorder.
  console.log('\n3g. Stop reorder (drag handle + keyboard)');
  var roWin2 = loadMapPanel();
  var roSlot = createSlotEl();
  roSlot.closest = function () { return fullWrapper; };
  roWin2.MapPanel.mount(roSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Alpha' },
      { lat: 40.1, lon: -3.1, name: 'Bravo' },
      { lat: 40.2, lon: -3.2, name: 'Charlie' },
      { lat: 40.3, lon: -3.3, name: 'Delta' }
    ],
    transportMode: 'walk'
  });
  var roNames = function () {
    return roWin2.MapPanel.getWaypoints().map(function (w) { return w.name; }).join(',');
  };
  t.equal(roNames(), 'Alpha,Bravo,Charlie,Delta', 'route seeds the four stops in order');
  // Move + un-move: the commit is a real array reorder, not a visual swap.
  t.assert(roWin2.MapPanel.reorderStop(1, 2) === true, 'an intermediate stop can move down');
  t.equal(roNames(), 'Alpha,Charlie,Bravo,Delta', 'the moved stop lands in the target slot');
  t.assert(roWin2.MapPanel.reorderStop(2, 1) === true, 'and back up again');
  t.equal(roNames(), 'Alpha,Bravo,Charlie,Delta', 'the reverse move restores the original order');
  // Terminals: origin and destination are defined by position, so neither the
  // origin nor the destination can move, and no stop may displace them.
  t.assert(roWin2.MapPanel.reorderStop(0, 2) === false
    && roWin2.MapPanel.reorderStop(2, 3) === false
    && roWin2.MapPanel.reorderStop(3, 0) === false,
    'the origin/destination refuse to move or be displaced');
  t.equal(roNames(), 'Alpha,Bravo,Charlie,Delta', 'a refused move leaves the order untouched');
  // The handle lives on the colour bar of INTERMEDIATE rows only.
  var roHtml = roSlot.querySelector('#mp-route-stops').innerHTML;
  t.equal((roHtml.match(/mp-stop-bar--handle/g) || []).length, 2,
    'only the two intermediate stops carry a drag handle');
  t.equal((roHtml.match(/<div class="mp-stop-bar"><\/div>/g) || []).length, 2,
    'the origin + destination keep a plain colour bar');
  t.assert(/class="mp-stop-bar mp-stop-bar--handle" data-stop-handle="1"/.test(roHtml)
    && /data-stop-handle="2"/.test(roHtml),
    'each handle names its own waypoint index');
  t.assert(/aria-label="[^"]*Reorder Bravo/.test(roHtml)
    && /title="[^"]*Drag to reorder/.test(roHtml),
    'the handle is an accessible, named control (label from the shared dictionary)');
  // The announcement target a drag can never show visually.
  t.assert(/id="mp-stops-status" role="status" aria-live="polite"/.test(roSlot._innerHTML),
    'the sidebar carries a live region for committed moves');
  // The section hint only promises reordering when a reorder is possible.
  t.assert(/id="mp-route-stops-hint"[^>]*hidden/.test(roSlot._innerHTML),
    'the reorder hint ships hidden (nothing to reorder until a middle stop exists)');
  roWin2.MapPanel.unmount();
  // Two stops = nothing between the terminals, so the hint stays hidden.
  var twoWin = loadMapPanel();
  var twoSlot = createSlotEl();
  twoSlot.closest = function () { return fullWrapper; };
  twoWin.MapPanel.mount(twoSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Only Start' },
      { lat: 40.3, lon: -3.3, name: 'Only Dest' }
    ],
    transportMode: 'walk'
  });
  var twoHtml = twoSlot.querySelector('#mp-route-stops').innerHTML;
  t.equal((twoHtml.match(/mp-stop-bar--handle/g) || []).length, 0,
    'a two-stop route offers no reorder handles');
  twoWin.MapPanel.unmount();

  // Source-level wiring: the handle drives ONE commit path, document listeners
  // are dropped on drop AND on unmount, and the CSS gives the bar a real grip.
  var roSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/\.mp-stop-bar--handle'\) \{ _startStopDrag\(e, row\); \}/.test(roSrc.replace(/\n\s+/g, ' '))
    || /addEventListener\('pointerdown', function \(e\) \{ _startStopDrag\(e, row\); \}\)/.test(roSrc),
    'the handle starts the drag on pointerdown (mouse + touch)');
  t.assert(/addEventListener\('keydown', function \(e\) \{ _onStopHandleKeydown\(e, row\); \}\)/.test(roSrc),
    'the handle reorders with ↑ / ↓ from the keyboard');
  t.assert(/function _onStopHandleKeydown/.test(roSrc)
    && /_reorderStop\(idx, target\)/.test(roSrc),
    'the keyboard path funnels into the same single commit');
  t.assert(/document\.addEventListener\('pointermove'/.test(roSrc)
    && /document\.addEventListener\('pointerup'/.test(roSrc)
    && /document\.addEventListener\('pointercancel'/.test(roSrc)
    && /document\.removeEventListener\('pointermove'/.test(roSrc)
    && /document\.removeEventListener\('pointercancel'/.test(roSrc),
    'the in-flight drag binds document listeners and removes them again');
  t.assert(/function unmount\(\) \{[\s\S]{0,400}?_stopStopDrag\(\);/.test(roSrc),
    'unmount drops an in-flight drag (its listeners live on the document)');
  var roApply = roSrc.slice(roSrc.indexOf('function _applyStopOrder'), roSrc.indexOf('function _stopDragHandlers'));
  t.assert(/_scheduleAutoRoute\(\);/.test(roApply),
    'a committed reorder recalculates the now-stale route');
  t.assert(/var ok = _applyStopOrder\(order, slots\[pos\]\);[\s\S]{0,400}?_announceStopMove/.test(roSrc),
    'a committed reorder announces the move in the live region');
  var roCss = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(/\.mp-stop-bar--handle \{[^}]*touch-action: none;/.test(roCss),
    'the handle claims pointermove so a touch drag does not scroll the sidebar');
  // The grip is a transparent overlay beside the 4px bar, and it is right-only:
  // the bar is the row's first child and `.mp-stop` clips, so a left overhang
  // would be unreachable. Pinned here because it is measured geometry, not style.
  t.assert(/\.mp-stop-bar--handle::before \{[^}]*position: absolute;[^}]*inset: 0 -12px 0 0;/.test(roCss),
    'the grab area extends to the right of the painted bar only');
  t.assert(/\.mp-stop \{[\s\S]{0,900}?overflow: hidden;/.test(roCss),
    'the row still clips (the reason the grip cannot hang left of the bar)');
  t.assert(/\.mp-stop-bar--handle:focus-visible \{[^}]*outline:/.test(roCss),
    'the keyboard path has a visible focus ring');
  t.assert(/\.mp-stop--dragging \{[^}]*opacity:/.test(roCss),
    'the row being dragged is visually lifted');
  t.assert(/reorderHintEl\.hidden = routingWps\.length < 3;/.test(roSrc),
    'the reorder hint is toggled by whether an intermediate stop exists');
  // i18n: the handle's label, its hint and the announcement need BOTH locales —
  // a key present in English only silently ships English to the Spanish UI.
  var roDict = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  ['panel.map.reorderStop', 'panel.map.reorderStopHint', 'panel.map.stopMoved'].forEach(function (k) {
    var hits = roDict.split("'" + k + "'").length - 1;
    t.equal(hits, 2, 'i18n key ' + k + ' is present in both locales');
  });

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

  // ── 3c. Unsaved-changes guard on NEW routes (user request) ──────────
  // Creating a fresh route, adding waypoints, then pressing back/exit used
  // to silently drop everything — the guard only armed for saved-route edits
  // (_editRouteId). It now arms for every editable mount (new route AND
  // edit): closing/backing with unsaved waypoints shows the discard confirm;
  // confirming proceeds; the one-shot wrappers restore the originals.
  console.log('\n3c. Unsaved-changes guard on new routes');
  var nrCloseCalls = 0;
  var nrBackCalls = 0;
  var nrDialogs = [];
  function nrHarness() {
    return loadMapPanel({
      globalRightInspector: {
        close: function () { nrCloseCalls++; },
        goBack: function () { nrBackCalls++; },
        open: function () {},
        mountPanel: function () {}
      },
      globalShowConfirmDialogV2: function (opts) { nrDialogs.push(opts); },
      addEventListener: function () {},
      removeEventListener: function () {}
    });
  }
  function nrMountNewRoute(win, slot) {
    win.MapPanel.mount(slot, {
      newRoute: true,
      waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }],
      transportMode: 'walk'
    });
  }
  var nrWin = nrHarness();
  var nrSlot = createSlotEl();
  nrSlot.closest = function () { return fullWrapper; };
  // New route seeded with the origin waypoint — baseline == current, so
  // closing right away must NOT warn (and consumes the one-shot close hook).
  nrMountNewRoute(nrWin, nrSlot);
  nrWin.globalRightInspector.close();
  t.equal(nrCloseCalls, 1, 'closing an unchanged new route does not warn');
  t.equal(nrDialogs.length, 0, 'no confirm dialog for an unchanged new route');
  // goBack path is guarded: add a waypoint → now unsaved; going back must ask.
  nrWin.MapPanel.addWaypoint(40.1, -3.1, 'Creek');
  nrWin.globalRightInspector.goBack();
  t.equal(nrDialogs.length, 1, 'going back with unsaved waypoints shows the confirm dialog');
  t.equal(nrBackCalls, 0, 'inspector goBack() deferred until the user confirms');
  t.equal(nrDialogs[0].type, 'danger', 'the dialog is the discard confirmation (danger)');
  t.equal(nrDialogs[0].title, 'Discard route changes?', 'dialog title matches the discard copy');
  nrDialogs[0].onConfirm();
  t.equal(nrBackCalls, 1, 'confirming proceeds with the inspector goBack()');
  nrWin.MapPanel.unmount();
  // close() path with unsaved waypoints (fresh mount re-arms the hooks).
  var nrWin2 = nrHarness();
  var nrSlot2 = createSlotEl();
  nrSlot2.closest = function () { return fullWrapper; };
  nrMountNewRoute(nrWin2, nrSlot2);
  nrWin2.MapPanel.addWaypoint(40.2, -3.2, 'Meadow');
  nrWin2.globalRightInspector.close();
  t.equal(nrDialogs.length, 2, 'closing a new route with added waypoints shows the confirm dialog');
  t.equal(nrCloseCalls, 1, 'inspector close() deferred until the user confirms');
  nrDialogs[1].onConfirm();
  t.equal(nrCloseCalls, 2, 'confirming proceeds with the inspector close()');
  // One-shot: after confirming, the original close is restored.
  nrWin2.globalRightInspector.close();
  t.equal(nrCloseCalls, 3, 'original close() restored after the guard fired once');
  t.equal(nrDialogs.length, 2, 'no dialog when the wrapper is no longer armed');
  nrWin2.MapPanel.unmount();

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

  // ── 5b2. Edit drill-in preserves real elevation (user request) ──────
  console.log('\n5b2. Edit drill-in preserves waypoint elevation');
  // Regression: opening a saved route in the map editor rebuilt each
  // waypoint as {lat, lon, name, type} and DROPPED .elev — so imported
  // routes (which carry real per-waypoint elevation) showed the "Add
  // waypoints with elevation" empty state despite having the data.
  var elevWin = loadMapPanel();
  var elevSlot = createSlotEl();
  var elevFull = { classList: { contains: function (n) { return n === 'fullscreen'; } } };
  elevSlot.closest = function () { return elevFull; };
  elevWin.MapPanel.mount(elevSlot, {
    // No routeId on purpose: the sandbox window lacks addEventListener for
    // the beforeunload guard that the id-carrying edit path registers. The
    // waypoint rebuild branch is the same either way.
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin', elev: 300 },
      { lat: 40.1, lon: -3.1, name: 'Mid', type: 'waypt', elev: 410 },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest', elev: 380 }
    ]
  });
  var elevWps = elevWin.MapPanel.getWaypoints();
  t.equal(elevWps.length, 3, 'edit drill-in loads all waypoints');
  t.equal(elevWps[0].elev, 300, 'first waypoint keeps its elevation');
  t.equal(elevWps[1].elev, 410, 'middle waypoint keeps its elevation');
  t.equal(elevWps[2].elev, 380, 'last waypoint keeps its elevation');
  // Legacy .z records are tolerated too (same rule as the importer's ascent).
  elevWin.MapPanel.unmount();
  var elevZWin = loadMapPanel();
  var elevZSlot = createSlotEl();
  elevZSlot.closest = function () { return elevFull; };
  elevZWin.MapPanel.mount(elevZSlot, {
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'A', z: 250 },
      { lat: 40.1, lon: -3.1, name: 'B', z: 320 }
    ]
  });
  t.equal(elevZWin.MapPanel.getWaypoints()[0].elev, 250,
    'legacy .z elevation is normalized to .elev on the edit drill-in');
  elevZWin.MapPanel.unmount();

  // ── 5c. Waypoint rows ship NO ETA chip (user request) ─────────────────
  console.log('\n5c. Waypoint rows render no ETA chip');
  // The per-waypoint arrival estimate chip was removed from the
  // list rows: drivers of the removed feature (the transport-speed table and
  // the cumulative-distance/ETA math) must not come back either. Segment
  // distances (→ km) are a different affordance and must still render.
  function listHtmlForMode(mode) {
    var w = loadMapPanel();
    var slot = createSlotEl();
    var capture = {
      _innerHTML: '',
      set innerHTML(v) { this._innerHTML = v; },
      get innerHTML() { return this._innerHTML; },
      querySelectorAll: function () { return [] }
    };
    slot.querySelector = function (sel) { return sel === '#mp-route-stops' ? capture : null; };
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
    return capture._innerHTML;
  }
  var listWalkHtml = listHtmlForMode('walk');
  var listCarHtml = listHtmlForMode('car');
  t.assert(listWalkHtml.indexOf('mp-wp-eta') === -1 && listCarHtml.indexOf('mp-wp-eta') === -1,
    'no waypoint row renders the .mp-wp-eta chip (any transport mode)');
  t.assert(listWalkHtml.indexOf('~3h') === -1 && listCarHtml.indexOf('~19m') === -1,
    'no arrival-estimate text is rendered');
  t.assert(listWalkHtml.indexOf('mp-stop-leg') !== -1 || listWalkHtml.indexOf('mp-stop-total') !== -1,
    'segment distance chips still render in route stops (unrelated to the removed ETA)');
  t.assert(mapPanelCss.indexOf('mp-wp-eta') === -1,
    'the .mp-wp-eta CSS rules are gone (no dead style for a removed chip)');
  var noEtaSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(noEtaSrc.indexOf('mp-wp-eta') === -1,
    'no dead .mp-wp-eta markup remains (the transport-speed table now feeds the duration estimate, not a per-row ETA)');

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
  // Secondary action renders only in edit mode (the template emits it inside
  // the _editRouteId ternary, nowhere else). Since it only ever appears while
  // UPDATING a route, it reads "Update & plan trip" (i18n updatePlanTrip) —
  // never the new-route "Save & plan trip" copy.
  t.assert(/id="mp-save-plan-btn"/.test(mpSrc) && /panel\.map\.updatePlanTrip/.test(mpSrc),
    'edit mode adds the secondary Update & plan trip button (updatePlanTrip i18n)');
  t.assert(/\(_editRouteId \? '<button type="button" class="ul-cta ul-cta--success" id="mp-save-plan-btn"/.test(mpSrc),
    'secondary button gated by the edit-mode ternary (canonical ul-cta --success)');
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
  // User report: "saving a route still says discard changes" — a successful
  // save must adopt the persisted route as the new baseline, or
  // _hasUnsavedChanges() stays true forever and the close/beforeunload guard
  // fires after a clean save. It also flips the panel into edit mode so a
  // second save UPDATES instead of duplicating.
  t.assert(/if \(_saved && _saved\.id\) \{[\s\S]*?_editRouteId = String\(_saved\.id\);\s*\n\s*_newRouteMode = false;[\s\S]*?_originalWaypoints = _snapshotWaypoints\(_panelState\.waypoints\);/.test(mpSrc),
    'a successful save re-snapshots the baseline + enters edit mode (no false discard prompt)');
  // User report: "a new route showed the previously shown waypoints" — the
  // inline map is a singleton, so the mount must drop the previous consumer's
  // overlays before drawing, and it must render markers even for 0 waypoints
  // (the empty case previously skipped rendering and left the old pins up).
  t.assert(/clearRouteOverlays\(\)[\s\S]{0,600}?_renderWaypointMarkers\(\);/.test(mpSrc),
    'the map boot clears stale route overlays before drawing this mount\'s waypoints');
  t.assert(!/if \(_panelState\.waypoints\.length\) _renderWaypointMarkers\(\);/.test(mpSrc),
    'marker rendering is unconditional on mount (empty route clears the old group)');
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
  // height, and adds the 8px breathing gap under the tall primary CTA.
  t.assert(/#mp-save-plan-btn \{[\s\S]*?width: 100%[\s\S]*?min-height: 40px[\s\S]*?margin-top: 8px/.test(mpCss),
    'secondary CTA stretches full-width with a 40px height + 8px gap');
  // The green intent comes from the canonical .ul-cta--success modifier;
  // the scoped id rule must NOT override color (an ID rule would beat the
  // modifier's green text with the old ghost grey).
  t.assert(!/#mp-save-plan-btn \{[^}]*?color: var\(--text-secondary/.test(mpCss),
    'secondary CTA does not override the success tint (green text survives)');
  t.assert(!/\.mp-btn-secondary/.test(mpCss),
    'bespoke .mp-btn-secondary rules removed (canonical ul-cta --ghost)');
  // The primary CTA pins its own `margin: 0` so the action pair stays
  // vertically flush regardless of any inherited spacing.
  t.assert(/\.mp-btn-primary \{[\s\S]*?margin: 0;/.test(mpCss),
    'primary CTA pins margin: 0 so the action pair stays flush');
  t.assert(/radial-gradient\([^)]*#a78bfa/.test(mpCss) || /--violet/.test(mpCss),
    'sidebar gets the violet color wash');
  t.assert(/radial-gradient\([^)]*#06b6d4/.test(mpCss) || /--accent/.test(mpCss),
    'header gets the cyan color wash');

  console.log('\n9. HTML escaping');
  var escWin = loadMapPanel();
  var escContent = escWin.MapPanel.getContent({ lat: 40.0, lon: -3.0, name: '<script>alert("xss")</script>' });
  t.assert(escContent.indexOf('<script>') === -1, 'Location name is HTML-escaped (no raw <script>)');
  t.assert(escContent.indexOf('&lt;script&gt;') !== -1, 'Location name uses HTML entities');

  // ── 10. Gradient-adjusted walking duration ─────────────────────────
  // The per-waypoint ETA chip is gone (user request); the gradient pace engine
  // now only shapes the TRIP duration estimate, still gated to walking.
  console.log('\n10. Gradient-adjusted walking duration');
  var mpSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/PaceEngine\.timeAtDistance/.test(mpSrc),
    'walking duration delegates to PaceEngine.timeAtDistance');
  t.assert(/_currentTransport\(\) === 'walk' && totalDist > 0\s*&& typeof window !== 'undefined' && window\.PaceEngine/.test(mpSrc),
    'the pace engine is gated to walk mode with a real distance/profile');
  t.assert(/function _waypointElevPts\(wps\)/.test(mpSrc)
    && /var elevPts = _waypointElevPts\(wps\);/.test(mpSrc),
    'walking duration builds its elevation profile from the waypoints');
  t.assert(!/_paceProfile\b/.test(mpSrc) && !/_paceProfileCache\b/.test(mpSrc),
    'the unused route-geometry pace profile is gone');

  // ── 11. Unified demo badge (2026-08) ───────────────────────────────
  console.log('\n11. Unified demo badge (canonical widget-style markup)');
  var mpDemoSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // Demo badge was removed from the MapPanel sidebar template in the v2
  // redesign (replaced by the transport dialog's missing-key explanation).
  t.assert(!/id="mp-demo-badge"/.test(mpDemoSrc),
    'demo badge removed from MapPanel template in v2 redesign');
  t.assert(!/mp-demo-badge\s*\{/.test(mapPanelCss),
    'the old .mp-demo-badge CSS chip is removed');

  // ── 12. Panel CSS polish (2026-08) ────────────────────────────────
  // 1) Header popovers (tile/overlay/transport/more) were painting BEHIND
  //    the map: Leaflet's panes carry z-index up to ~1000 and escaped their
  //    container (no stacking context), beating the popovers capped inside
  //    the header's z-index:10 context. .mp-map now contains them. 2) The
  //    demo badge never wraps to two lines. 3) The sidebar toggle grip is
  //    wider for touch. 4) The collapsed sidebar hugs the toggle instead of
  //    leaving a 40px empty column.
  console.log('\n12. Panel CSS polish (popover layering, badge 1-line, toggle width, collapsed gap)');
  // The containment must live INSIDE the main .mp-map rule — a dangling
  // `z-index: 0; }` block after the lifecycle rules is dropped by the CSS
  // parser, Leaflet's z-1000 panes escape and paint OVER the header
  // popovers (the earlier weak assertion matched the media-query .mp-map,
  // hiding the regression).
  // The assertion is about WHERE the containment lives, not the declaration
  // order inside the rule — `min-width: 0; background: #0b0c10` is the main
  // `.mp-map`'s own signature, so matching on it can't be satisfied by the
  // media-query `.mp-map` block (same trap as before, without pinning
  // `flex: 1;` ahead of it).
  t.assert(/\.mp-map \{[^}]*?min-width: 0; background: #0b0c10;[^}]*?Contain Leaflet[\s\S]{0,400}?z-index: 0;/.test(mapPanelCss),
    '.mp-map contains Leaflet (z-index:0) so header popovers paint above the map panes');
  // The containment lives inside the main rule (index of the FIRST .mp-map
  // block) — a dangling `z-index: 0; }` after the lifecycle rules would be
  // a parse-error and never apply.
  const _firstMpMap = mapPanelCss.indexOf('.mp-map {');
  t.assert(_firstMpMap !== -1 && /z-index: 0/.test(mapPanelCss.slice(_firstMpMap, mapPanelCss.indexOf('}', _firstMpMap))),
    'the FIRST .mp-map rule carries z-index: 0 (no orphaned containment block)');
  // v2 redesign: Calculate Route moved to the sidebar footer, and the
  // transport dialog is opened from there.
  t.assert(/mp-calc-route-footer-btn/.test(mpSrc),
    'Calculate Route button lives in the sidebar footer (mp-calc-route-footer-btn)');
  t.assert(/function _hasCalculatedRoute\(\)/.test(mpSrc)
    && /Array\.isArray\(coords\)/.test(mpSrc)
    && /coords\.length >= 2/.test(mpSrc)
    && /calcBtn\.hidden = hasRoute/.test(mpSrc),
    'Calculate is shown only without valid calculated geometry');
  // Clear route moved off the footer and onto the calculated-route page
  // (user request): it now sits next to the step list it removes, and the
  // footer keeps only the Calculate CTA + the save/create pin.
  t.assert(!/mp-clear-route-footer-btn/.test(mpSrc),
    'the footer no longer carries a Clear route button');
  t.assert(/id="mp-clear-route-btn"[^>]*>🗑 Clear route/.test(mpSrc),
    'Clear route lives on the route-details page as its destructive CTA');
  // The two route actions are MUTUALLY EXCLUSIVE (user request: Calculate only
  // without a calculated route, Clear only with one). The footer hides
  // Calculate as soon as real geometry exists, and Clear is reachable ONLY
  // through the details page, whose link + page are both gated on
  // _routeDetailsAvailable — a flag only a route with turn-by-turn steps sets,
  // and which `_setRouteDependentVisible(false)` clears on a Clear or a fresh
  // Calculate. So no state offers both, and none offers a Clear with nothing to
  // clear.
  t.assert(/if \(!show\) \{\s*_routeDetailsAvailable = false;\s*_routeDetailsOpen = false;/.test(mpSrc)
    && /link\.hidden = !_routeDetailsAvailable/.test(mpSrc)
    && /page\.hidden = !\(_routeDetailsOpen && _routeDetailsAvailable\)/.test(mpSrc),
    'Clear is reachable only through the availability-gated details page (Calculate and Clear never coexist)');
  t.assert(!/mp-edit-stops-footer-btn/.test(mpSrc),
    'the redundant Edit route stops footer button is removed');
  // Header subtitle leads with a translated "Home base" chip (user request),
  // and the shared helper keeps it when the name updates dynamically.
  t.assert(/mp-header-sub-label/.test(mpSrc) && /panel\.map\.homeBase/.test(mpSrc)
    && /function _setHeaderSub/.test(mpSrc),
    'header sub leads with a translated "Home base" label (preserved on updates)');
  // The sidebar toggle grip + collapse machinery are REMOVED (user request):
  // the sidebar is always expanded, so no grip CSS, no collapsed state, and
  // no binding may remain.
  t.assert(!/\.mp-sidebar-toggle/.test(mapPanelCss) && !/\.mp-sidebar\.collapsed/.test(mapPanelCss),
    'no sidebar-toggle or .collapsed CSS remains (grip removed, sidebar always expanded)');
  // Inner components get breathing room (user request): the outer sidebar
  // gap and the .mp-sidebar-content gap both carry the increased values.
  t.assert(/\.mp-sidebar\s*\{[^}]*gap:\s*20px/.test(mapPanelCss),
    'sidebar container uses a 20px gap');
  t.assert(/\.mp-sidebar-content\s*\{[^}]*gap:\s*22px/.test(mapPanelCss),
    'sidebar inner components spaced with a 22px gap');
  // The Create-trip actions are pinned to the sidebar bottom via margin-top:auto
  // (user request) — the auto top margin absorbs leftover column space so the
  // pin hugs the bottom even when the scrollable content above is short.
  t.assert(/\.mp-actions-pin\s*\{[^}]*margin-top: auto/.test(mapPanelCss),
    'actions pin uses margin-top:auto to stick to the sidebar bottom');
  // The sidebar is the right-hand column at FULL HEIGHT at every width (user
  // request): `align-self: stretch` on the column, never a percentage height
  // and never pulled out of the flow. Full height is also what gives
  // margin-top:auto on the pin free space to distribute, so the pin still hugs
  // the bottom edge — the old definite 45%/55% heights existed because the
  // stacked column needed them, and they are gone with the stacking.
  t.assert(/\.mp-sidebar \{[^}]*align-self: stretch/.test(mapPanelCss)
    && !/\.mp-sidebar \{[^}]*height: 45%/.test(mapPanelCss)
    && !/\.mp-sidebar \{[^}]*height: 55%/.test(mapPanelCss),
    'the sidebar stretches to the full body height (no percentage heights)');
  t.assert(/\.mp-body \{[^}]*align-items: stretch/.test(mapPanelCss),
    'the body stretches its columns so the sidebar spans the whole height');
  // The explicit grid contract keeps #mp-sidebar beside the single left column
  // that contains #map-inline-container and #mp-details.
  t.assert(/\.mp-body\s*\{[^}]*display:\s*grid/.test(mapPanelCss)
    && /grid-template-columns:\s*minmax\(0, 1fr\) clamp\(230px, 24%, 320px\)/.test(mapPanelCss),
    'the map body is a two-column grid with the sidebar in column two');
  t.assert(/\.mp-map-col\s*\{[^}]*grid-column:\s*1[^}]*grid-row:\s*1/.test(mapPanelCss)
    && /\.mp-sidebar\s*\{[^}]*grid-column:\s*2[^}]*grid-row:\s*1/.test(mapPanelCss),
    'map/details occupy the left column and sidebar occupies the right column');
  t.assert(!/\.mp-sidebar \{[^}]*width: clamp\(230px, 24%, 320px\)/.test(mapPanelCss),
    'the sidebar width is owned by the body grid rather than a conflicting child width');
  t.assert(!/mp-sidebar-toggle/.test(mpSrc),
    'no mp-sidebar-toggle button or binding in MapPanel source');
  // Context-menu items neutralise the legacy unscoped `button { margin-top:
  // 25px }` leak. The popover is moved to <body> on open, where the
  // `.mp-sidebar button { margin: 0 }` descendant reset no longer matches — so
  // without this every .mp-wp-ctx-item would be pushed 25px apart.
  t.assert(/\.mp-wp-ctx-item\s*\{[^}]*margin:\s*0/.test(mapPanelCss),
    'waypoint context-menu items reset margin (defeat the button margin-top leak)' );
  // The type-picker sublevel renders the same body-appended popover, so its
  // icon-grid options + clear button must reset the leak too — otherwise
  // every .mp-wp-type-opt is shoved down 25px.
  t.assert(/\.mp-wp-type-opt\s*\{[^}]*margin:\s*0/.test(mapPanelCss)
    && /\.mp-wp-type-clear\s*\{[^}]*margin:\s*0/.test(mapPanelCss),
    'type-picker options + clear button reset margin (no 25px push in the popover)');
  // ONE arrangement at every width (user request): [ map + details | sidebar ].
  // The sidebar used to stack under the map at ≤960px and become an
  // absolutely-positioned bottom sheet (55% height, anchored to the bottom) at
  // ≤560px — which left the details strip above a sidebar that was no longer to
  // the right of anything. The narrow blocks now tune WIDTH only.
  t.assert(!/\.mp-body \{ flex-direction: column/.test(mapPanelCss),
    'the map body never turns into a column (sidebar always beside the map)');
  t.assert(!/position: absolute; bottom: 0; left: 0; right: 0/.test(mapPanelCss),
    'the sidebar is never pulled out of the flow as a bottom sheet');
  t.assert(/@media \(max-width: 960px\) \{[\s\S]*?\.mp-body \{ grid-template-columns: minmax\(0, 1fr\) clamp\(215px, 28%, 300px\); \}/.test(mapPanelCss)
    && /@media \(max-width: 560px\) \{[\s\S]*?\.mp-body \{ grid-template-columns: minmax\(0, 1fr\) clamp\(150px, 38%, 220px\); \}/.test(mapPanelCss),
    'the narrow blocks only narrow the sidebar grid column');
  t.assert(!/mp-sidebar-toggle/.test(mapPanelCss),
    'no leftover toggle rules');

  // ── Calculated-route page: narrow columns never scroll sideways ───────
  // The step list is the page's own scroll region. `overflow-y: auto` ALONE
  // computes overflow-x to `auto` as well, so the region grew a horizontal
  // scrollbar as soon as a row's fixed parts exceeded a ~150px phone column —
  // and the instruction, the one thing the page exists to show, collapsed to
  // 0px wide while the row still overflowed (measured in Chromium: body
  // 133→137px, each row 131→135px at a 375px viewport).
  t.assert(/\.mp-route-page-body\s*\{[^}]*overflow-y:\s*auto;\s*overflow-x:\s*hidden;/.test(mapPanelCss),
    'the step list scroll region declares BOTH axes (vertical only)');
  t.assert(/\.mp-route-step\s*\{[^}]*min-width:\s*0/.test(mapPanelCss),
    'a step row may shrink with its column instead of forcing it wider');
  // The narrow layout keys on the COLUMN, not the viewport: the same row has to
  // fit a 306px desktop rail column and a ~150px phone one.
  t.assert(/\.mp-route-page\s*\{[^}]*container-type:\s*inline-size;\s*container-name:\s*mp-route-page;/.test(mapPanelCss),
    'the page is the query container for its own rows (column width, not viewport)');
  t.assert(/@container mp-route-page \(max-width: 272px\) \{/.test(mapPanelCss)
    && !/@media[^{]*\{[\s\S]{0,400}?\.mp-route-step-instr\s*\{[^}]*white-space:\s*normal/.test(mapPanelCss),
    'the narrow step-row layout is a container query, not a viewport media query');
  const narrowBlock = (/@container mp-route-page \(max-width: 272px\) \{([\s\S]*?)\n\}/.exec(mapPanelCss) || [])[1] || '';
  t.assert(/grid-template-areas:[\s\S]{0,80}?"num icon \. dist"[\s\S]{0,80}?"instr instr instr forecast"/.test(narrowBlock),
    'narrow rows are a two-row grid: identity line, then the instruction line');
  for (const [area, owner] of [['num', 'mp-route-step-num'], ['icon', 'mp-route-step-icon'], ['dist', 'mp-route-step-dist'], ['instr', 'mp-route-step-instr'], ['forecast', 'mp-step-forecast']]) {
    t.assert(new RegExp('\\.' + owner + '\\s*\\{[^}]*grid-area:\\s*' + area).test(narrowBlock),
      'the ' + owner + ' sits in its own grid area (' + area + ')');
  }
  // The instruction WRAPS on a phone instead of ellipsizing: it is the content.
  t.assert(/\.mp-route-step-instr\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere/.test(narrowBlock),
    'the narrow instruction wraps (readable) instead of collapsing/ellipsizing');
  // The head's own overflow (161px of title in a 133px column) is what pushed
  // the SIDEBAR's scroll region sideways too; it ellipsizes, then reflows.
  t.assert(/\.mp-route-page-title > span\s*\{[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis/.test(mapPanelCss),
    'the page title label/chip ellipsize instead of widening the head');
  t.assert(/\.mp-route-page-head\s*\{[^}]*flex-wrap:\s*wrap/.test(narrowBlock)
    && /\.mp-route-page-title\s*\{[^}]*flex:\s*1 1 100%/.test(narrowBlock),
    'narrow heads give the title its own line so nothing is truncated');

  // ── 12b. Full-view header relocation into the rail-sheet-head ─────────
  // User request: when the full map renders inside an inspector rail sheet,
  // the map's toolbar header is MOVED into the shared .rail-sheet-head
  // (one header row, no duplicate in-body one). All toolbar bindings resolve
  // against the CURRENT header host (_headerRoot) so the transferred
  // header's pills/popovers keep working after the move.
  console.log('\n12b. Full-view header relocation into the rail-sheet-head');
  t.assert(/function _relocateHeaderToSheetHead/.test(mpSrc),
    'a _relocateHeaderToSheetHead helper exists');
  t.assert(/closest\('\.rail-sheet-panel'\)/.test(mpSrc)
    && /querySelector\('\.rail-sheet-head'\)/.test(mpSrc),
    'relocation finds the rail-sheet-panel + its .rail-sheet-head');
  t.assert(/querySelector\('\.mp-header'\)/.test(mpSrc)
    && /insertBefore\(headerEl, actions\)/.test(mpSrc),
    'relocation transfers the in-body .mp-header into the sheet head before .actions');
  t.assert(/_sheetHeadTitleHidden = true/.test(mpSrc)
    && /style\.display = 'none'/.test(mpSrc),
    'the sheet default title block is hidden while the map owns the head');
  t.assert(/function _restoreSheetHeadTitleBlock/.test(mpSrc)
    && /_connectionUnsub = function \(\) \{\};[\s\S]{0,220}?_restoreSheetHeadTitleBlock/.test(mpSrc),
    'unmount restores the sheet-head title block for a later panel');
  t.assert(/function _headerRoot/.test(mpSrc)
    && /_headerHostEl \|\| _slotEl/.test(mpSrc),
    'a _headerRoot() resolves the current header host (sheet-head or slot)');
  // Toolbar bindings must NOT hard-code _slotEl — they go through _headerRoot
  // so the relocated header's pills/popovers/transport stay live.
  t.assert(/function _bindPopover[\s\S]{0,200}?var root = _headerRoot\(\) || slotEl/.test(mpSrc),
    '_bindPopover resolves wrap/pill/popover against the current header root');
  t.assert(/function _selectTile[\s\S]{0,300}?var headRoot = _headerRoot\(\)/.test(mpSrc)
    && /var headRoot = _headerRoot\(\) \|\| slotEl;\s*var actItems = headRoot\.querySelectorAll\('#mp-activity-popover/.test(mpSrc),
    'tile + activity-picker handlers re-query against the header root after relocation');
  // CSS: the transferred header blends into the sheet-head chrome.
  t.assert(/\.rail-sheet-head \.mp-header\s*\{[^}]*background: transparent/.test(mapPanelCss),
    'CSS blends the relocated header into the sheet head (no duplicate border/background)');
  t.assert(/\.rail-sheet-head \.mp-header-toolbar\s*\{[^}]*justify-content: flex-end/.test(mapPanelCss),
    'CSS pushes the relocated toolbar to the right of the sheet head');
  // Closing the map must UNDO the relocation: the .mp-header is moved back
  // out of the shared sheet head (which survives panel switches) so the map
  // toolbar doesn't leak into the next panel opened in the same sheet.
  t.assert(/function _restoreSheetHeadHeader/.test(mpSrc)
    && /querySelector\('\.rail-sheet-head'\)/.test(mpSrc),
    'a _restoreSheetHeadHeader helper exists and can find the header in the sheet head');
  t.assert(/_restoreSheetHeadTitleBlock\(\);\s*_restoreSheetHeadHeader\(\);/.test(mpSrc),
    'unmount restores BOTH the title block and the relocated header (no toolbar leak)');
  t.assert(/insertBefore\(headerEl, _slotEl\.firstChild\)/.test(mpSrc),
    'the relocated header is moved back into the panel slot on unmount');

  // ── 12c. Route head (title) + header activity picker + calc-time profile ─
  // User request (system redesign): the activity picker is the route's
  // persistent identity + pace and now lives in the HEADER toolbar; the bottom
  // Details route-head keeps only the editable title. The route algorithm
  // (transport) is chosen at Calculate time via a compact "Route by" pill.
  console.log('\n12c. Route head (editable title) + header activity picker + calc-time route profile');
  t.assert(/class="mp-route-head"/.test(mpSrc) && /mp-route-title-input/.test(mpSrc)
    && /mp-details-body/.test(mpSrc)
    && !/for="mp-activity-pill"/.test(mpSrc),
    'the route-head block holds the editable title and NO activity picker (moved to the header)');
  t.assert(/id="mp-activity-wrap"/.test(mpSrc)
    && /id="mp-activity-pill"/.test(mpSrc) && /id="mp-activity-popover"/.test(mpSrc)
    && /data-i18n="panel\.map\.activityLabel"/.test(mpSrc),
    'the activity picker pill + popover radiogroup lives in the header toolbar (not the collapsed Details)');
  t.assert(/ROUTE_ACTIVITIES = \[[\s\S]*?value: 'hiking'[\s\S]*?value: 'cycling'/.test(mpSrc),
    'the activity catalog spans the canonical activities (hiking…cycling)');
  t.assert(/customActivityName/.test(mpSrc) && /data-custom-name/.test(mpSrc),
    'the picker honours a saved custom activity');
  t.assert(/function _effectiveActivity/.test(mpSrc) && /_routeActivity \|\|/.test(mpSrc),
    '_effectiveActivity resolves the explicit pick or the transport-derived default');
  t.assert(/function _routeDefaultTitle/.test(mpSrc) && /' → '/.test(mpSrc),
    'the editable title defaults to an Origin → Destination label');
  t.assert(/titleInput.addEventListener\('input'/.test(mpSrc) && /_routeTitle = titleInput\.value/.test(mpSrc),
    'the title input commits its value to route state');
  t.assert(/activity = _effectiveActivity\(\)/.test(mpSrc),
    'persist uses the sidebar activity picker (explicit wins)');
  // Header-toolbar binding (dead-pill-prevention, inverted): the activity
  // picker now lives in the header, which relocates into the sheet head when
  // the map owns it — so it binds via the shared _bindPopover (resolves
  // _headerRoot(), the current header host) plus header-root item handlers.
  t.assert(/_bindPopover\(slotEl, 'mp-activity-wrap', 'mp-activity-pill', 'mp-activity-popover', null\);/.test(mpSrc),
    'the header activity picker routes through _bindPopover (resolves the relocated header root, no dead pill)');
  t.assert(/var headRoot = _headerRoot\(\) \|\| slotEl;[\s\S]*?var actItems = headRoot\.querySelectorAll\('#mp-activity-popover/.test(mpSrc),
    'the activity item handlers re-query the picker against the current header root (live after relocation)');
  // Transport dialog: the Calculate Route button now opens a transport
  // selection dialog instead of a standalone profile pill.
  t.assert(/function _showTransportDialog/.test(mpSrc)
    && /mp-transport-dialog-overlay/.test(mpSrc),
    'the Calculate Route button opens a transport selection dialog');
  t.assert(/_routeTitle && _routeTitle\.trim\(\)[\s\S]{0,120}?\.trim\(\)/.test(mpSrc),
    'persist lets the editable title win over the derived name');
  // CSS for the title input + activity pill.
  t.assert(/\.mp-route-title-input\s*\{[^}]*height:\s*44px/.test(mapPanelCss),
    'title input matches the search bar height (44px touch target)');
  t.assert(/\.mp-activity-pill\s*\{[^}]*height:\s*44px/.test(mapPanelCss),
    'activity pill is a 44px touch target');
  t.assert(/\.mp-activity-pill\s*\{[^}]*margin:\s*0/.test(mapPanelCss),
    'activity pill neutralizes the legacy button margin-top (no longer pushed low in the Details body)');
  // i18n parity (EN + ES) for the two new keys.
  const i18nSrcRH = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  ['activityLabel', 'routeTitlePlaceholder', 'routeByLabel'].forEach((k) => {
    const reRH = new RegExp("'panel\\.map\\." + k + "'");
    t.assert(reRH.test(i18nSrcRH) && i18nSrcRH.split(reRH).length - 1 >= 2,
      'i18n key panel.map.' + k + ' present in EN + ES');
  });

  // ── 13. Fresh drill-in boots the map (SavedRoutes → Edit blank-map fix) ─
  // On every mount the map boot guard (_mapInitialized) + pending init timer
  // are reset, so a re-mounted panel (e.g. Saved Routes → Edit) re-boots the
  // ── Waypoint point-type feature (user request) ──
  // The ⋮ waypoint menu offers "Set type": an icon picker (landmark, water
  // source, …) plus a custom type. Stored on the waypoint and persisted via
  // saveRoute.
  console.log('\n12b. Waypoint point-type picker (icon grid + custom)');
  var mpTypeSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  var i18nDict = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  var routeImporterSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-importer.mjs'), 'utf8');
  // The catalog is canonical in the shared route-presentation module
  // (js/route-ui-helpers.mjs → window.RouteUiHelpers) so the Map panel picker
  // and the Trip Designer's applied-route waypoint badge share ONE vocabulary;
  // the panel reads it from that bridge instead of keeping a local copy.
  var routeHelpersSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  t.assert(/export const POINT_TYPES = \[[\s\S]*?key: 'landmark'[\s\S]*?key: 'water'[\s\S]*?key: 'trailhead'[\s\S]*?key: 'hazard'/.test(routeHelpersSrc),
    'shared POINT_TYPES catalog has icon-backed built-in waypoint types (landmark, water, trailhead, hazard)');
  t.assert(/window\.RouteUiHelpers = \{[\s\S]*?POINT_TYPES: POINT_TYPES/.test(routeHelpersSrc),
    'the catalog is exposed on the RouteUiHelpers bridge');
  t.assert(/window\.RouteUiHelpers[\s\S]{0,120}POINT_TYPES/.test(mpTypeSrc) && !/var POINT_TYPES = \[/.test(mpTypeSrc),
    'MapPanel consumes the shared catalog (no second copy to drift)');
  // v2 redesign: route stops and POIs use direct action buttons instead of a
  // context menu (⋮). The point-type picker submenu still exists for programmatic
  // use but is no longer rendered as a popover menu item.
  t.assert(/mp-stop-actions/.test(mpTypeSrc) && /mp-poi-actions/.test(mpTypeSrc),
    'route stops and POIs render direct action buttons (edit / delete / weather)');
  t.assert(/mp-weather-btn/.test(mpTypeSrc) && /_openWeather/.test(mpTypeSrc),
    'each stop and POI has a weather forecast button opening OpenWeather');
  t.assert(/function _buildPointTypePicker/.test(mpTypeSrc)
    && /data-point-type-key/.test(mpTypeSrc)
    && /data-point-type-custom-input/.test(mpTypeSrc)
    && /data-point-type-clear/.test(mpTypeSrc),
    'picker exposes the built-in icon grid + custom-name input + clear action');
  // Check Forecast / Shadow check actions were removed along with the menu
  // items (user request), so their helpers must also be gone from source.
  t.assert(/function _openPointForecast/.test(mpTypeSrc) === false
    && /function _openShadowCheck/.test(mpTypeSrc) === false,
    'forecast + shadow helpers removed with their menu items');
  t.assert(/mp-poi-icon/.test(mpTypeSrc) && /_pointTypeInfo\(wp\)/.test(mpTypeSrc),
    'a POI waypoint renders its type icon on the row');
  t.assert(!/_pointTypeIdx/.test(mpTypeSrc),
    'no leftover inline-picker index state');
  // Imported routes carry real per-waypoint elevation (GPX <ele> / KML
  // altitude) — the panel must draw the profile from it, since no ORS route
  // call happens at import time.
  t.assert(/function _ingestImportedWaypoints\(wps\) \{[\s\S]*?_updateStats\(\);\s*\/\/ GPX\/KML imports often carry real per-waypoint elevation[\s\S]*?_renderElevationChart\(\);/.test(mpTypeSrc),
    'imported waypoints trigger the elevation-chart render (real <ele>/altitude data)');
  t.assert(/if \(isFull\) \{[\s\S]*?_evaluateElevationVisibility\(\);\s*\/\/ Draw the profile from real per-waypoint elevation[\s\S]*?_renderElevationChart\(\);/.test(mpTypeSrc),
    'render draws the elevation profile from waypoint elevation without an ORS call');
  // Elevation strip is ALWAYS visible in the full view (user request): a
  // collapsed header bar hugs the bottom of the map, no display:none gating,
  // and without real per-point elevation the expanded chart shows an honest
  // empty-state — never a fabricated placeholder profile.
  t.assert(/id="mp-details"/.test(mpTypeSrc)
    && !/mp-details[\s\S]{0,70}?display:none/.test(mpTypeSrc),
      'Details strip is rendered WITHOUT display:none (always visible in full view)');
  t.assert(/mp-details collapsed"/.test(mpTypeSrc),
    'Details strip is collapsed by default (collapsible/expandable)');
  t.assert(/id="mp-details-body"/.test(mpTypeSrc)
    && /mp-details collapsed"[\s\S]{0,2000}?id="mp-details-body"/.test(mpTypeSrc),
    'Details body holds the collapse-toggleable content');
  t.assert(/id="mp-elevation-empty"/.test(mpTypeSrc)
    && /mp-elevation-empty"/.test(mpTypeSrc),
    'empty-state exists in the Details elevation-chart markup');
  // The heading names BOTH things the strip discloses (user request: the
  // chevron sat against the title on the left and the copy said just "Details").
  t.assert(/<h4 data-i18n="panel\.map\.detailsAndElevation">Details and Elevation<\/h4>/.test(mpTypeSrc)
    && /'panel\.map\.detailsAndElevation': 'Details and Elevation'/.test(i18nDict)
    && /'panel\.map\.detailsAndElevation': 'Detalles y elevación'/.test(i18nDict),
    'the heading reads "Details and Elevation" (i18n key in EN + ES)');
  t.assert(/panel\.map\.elevationEmpty/.test(mpTypeSrc)
    && /panel\.map\.elevationEmpty/.test(i18nDict),
    'empty-state copy uses a dedicated i18n key');
  // One key per action (audit fix): the download-area and save-a-trip warnings
  // had been borrowing the route-calculation key, so both gave route advice.
  t.assert(/'panel\.map\.needWaypointsArea': 'Add at least 2 waypoints to download a map area'/.test(i18nDict)
    && /'panel\.map\.needWaypointsArea': 'Añade al menos 2 waypoints para descargar una zona del mapa'/.test(i18nDict)
    && /'panel\.map\.needWaypointsForTrip': 'Add at least 2 waypoints to create a trip'/.test(i18nDict)
    && /'panel\.map\.needWaypointsForTrip': 'Añade al menos 2 waypoints para crear un viaje'/.test(i18nDict),
    'the new per-action warnings are translated in EN + ES');
  // Dict hygiene: the ES block had two entries packed onto ONE line (the only
  // such line in the file), which a line-oriented key extractor silently
  // under-counts — i.e. an es/en parity check could not see the second key.
  // (`[ \t]` + `[^'\n]` rather than `\s`/`.` so the match cannot span lines and
  // report a false positive on two ordinary neighbouring entries.)
  t.assert(!/'[^'\n]+':[ \t]*'[^'\n]*',[ \t]+'[^'\n]+':/.test(i18nDict),
    'no dict line carries two key/value entries (one entry per line)');
  t.assert(!/Q 40 30/.test(mpTypeSrc) && !/0km/.test(mpTypeSrc),
    'no fabricated placeholder profile line remains in the markup (real plot only)');
  // Auto-fetch per-waypoint elevation (user request): freshly dropped
  // waypoints get a profile without waiting for Calculate Route. Keyless
  // Open-Meteo via the server adapter; a real ORS geometry wins and failed
  // fetches back off instead of hammering on every stats update.
  t.assert(/function _fetchWaypointElevation\(\) \{/.test(mpTypeSrc)
    && /wps\.length < 2\) return;[\s\S]*?_routeElevCoords\) return/.test(mpTypeSrc)
    && /_elevFetchInflight/.test(mpTypeSrc) && /_elevBlockedUntil/.test(mpTypeSrc),
    'auto-fetch guard: needs ≥2 waypoints, no cached ORS geometry, no inflight/backoff');
  t.assert(/if \(!hasData\) \{[\s\S]*?_fetchWaypointElevation\(\);/.test(mpTypeSrc)
    || /_fetchWaypointElevation\(\);\s*\}/.test(mpTypeSrc),
    'elevation visibility triggers the auto-fetch for waypoints still missing elevation');
  t.assert(/apiRequest\('\/providers\/elevation', 'POST', \{ coordinates: coords \}\)/.test(mpTypeSrc),
    'waypoint elevation goes through the server-owned /providers/elevation adapter');
  t.assert(/function _waypointsMissingElevation\(wps\)/.test(mpTypeSrc)
    && /missing\[e\]\.elev = Math\.round\(v\)/.test(mpTypeSrc)
    && /_renderElevationChart\(\);/.test(mpTypeSrc),
    'fetched elevations attach to the waypoints that were missing them and re-render the profile');
  t.assert(/'panel\.map\.elevationEmpty': 'Add at least two waypoints to see the elevation profile'/.test(i18nDict)
    && /'panel\.map\.elevationEmpty': 'Añade al menos dos puntos de ruta para ver el perfil de elevación'/.test(i18nDict),
    'elevationEmpty copy is honest in EN + ES (waypoints alone suffice after auto-fetch)');
  const elevCssSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(/\.mp-elevation-empty\s*\{[^}]*justify-content: center/.test(elevCssSrc),
    'CSS defines the elevation empty-state style');
  // Details header bar: space-between (title left, chevron right) with a VISIBLE down chevron
  // that flips up when expanded — not the old transparent grip strip
  // (color:transparent / font-size:0 must be gone).
  t.assert(/\.mp-details-header \{[^}]*justify-content: space-between/.test(elevCssSrc),
    'Details header is justified space-between');
  t.assert(/\.mp-details-header h4 \{[^}]*white-space: nowrap/.test(elevCssSrc),
    'Details heading stays on one line (nowrap)');
  // The chevron now takes its colour AND its 28px box from the canonical
  // .panel-icon-btn-sm primitive (it used to carry no box of its own at all —
  // measured 8x10px), so the panel rule must not re-introduce a bare
  // transparent/font-size:0 grip, and must keep the rotation.
  t.assert(/class="panel-icon-btn-sm mp-details-collapse-btn"/.test(
    fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8'))
    && !/color: transparent; font-size: 0/.test(elevCssSrc)
    && /\.mp-details:not\(\.collapsed\) \.mp-details-collapse-btn \{[^}]*rotate\(180deg\)/.test(elevCssSrc),
    'collapse chevron is visible (no transparent grip) and rotates to up when expanded');
  // Chevron on the RIGHT (user request: the canonical label-left / control-right
  // row). It is a SIBLING of the label wrapper — inside it, the leading edge of
  // the header would win and the chevron would sit against the title again.
  var detailsHeaderSlice = divSlice(
    fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8'), 'mp-details-header') || '';
  // The label wrapper carries no id (its class is the hook), so it is read by
  // class here; the chevron must come AFTER its closing tag, as a sibling.
  var labelInner = (detailsHeaderSlice.match(/class="mp-details-header-label">([\s\S]*?)<\/div>/) || [])[1] || '';
  var labelEnd = detailsHeaderSlice.indexOf('</div>', detailsHeaderSlice.indexOf('mp-details-header-label'));
  var chevronAt = detailsHeaderSlice.indexOf('mp-details-collapse-btn');
  t.assert(labelInner.length > 0 && labelInner.indexOf('<button') === -1
    && chevronAt > labelEnd && detailsHeaderSlice.indexOf('</button>') > chevronAt,
    'the collapse chevron is a sibling AFTER the label (trailing edge, not squeezed against the title)');
  t.assert(/\.mp-details-header-label \{[^}]*min-width: 0/.test(elevCssSrc)
    && /@media \(max-width: 560px\) \{[\s\S]*?\.mp-details-header h4 \{ white-space: normal/.test(elevCssSrc),
    'a narrow column wraps the longer heading instead of pushing the chevron out');
  // …and that wrap rule must come AFTER the base nowrap rule. Same specificity,
  // @media adds none — placed earlier it silently lost and the base won, which
  // is exactly what shipped first: measured in Chromium at 320px with the rule
  // misplaced, the heading stayed 151px inside a 90px label box and its text
  // ran 27.9px UNDER the chevron instead of wrapping.
  var h4BaseAt = elevCssSrc.search(/\.mp-details-header h4 \{[^}]*white-space: nowrap/);
  var h4WrapAt = elevCssSrc.search(/\.mp-details-header h4 \{ white-space: normal/);
  t.assert(h4BaseAt !== -1 && h4WrapAt > h4BaseAt,
    'the narrow-column wrap rule is declared AFTER the base h4 rule (otherwise the base nowrap wins)');
  // The heading is the flexible side of the bar: the disclosure control keeps
  // its canonical 28px box at every width. Measured at 320px without this:
  // both items shrank and the chevron landed at 24.5x28.
  t.assert(/\.mp-details-collapse-btn \{[^}]*flex: 0 0 auto/.test(elevCssSrc),
    'the collapse chevron never shrinks below its 28px box (heading absorbs the squeeze)');
  // The sidebar CTA's shine sweep is `position: absolute; inset: 0` and starts
  // at translateX(-100%). Without a containing block of its own it resolved
  // against #mp-sidebar, so it painted AND hit-tested a sidebar-wide band
  // immediately to the button's left — right where the Details chevron sits.
  // Measured in Chromium at 1000px: elementFromPoint on the chevron returned
  // #mp-create-trip-btn, so tapping the chevron saved the route instead of
  // toggling the panel (and a real mouse click did nothing). position:relative
  // sizes the pseudo to the button; overflow:hidden clips it to it.
  var primaryRule = ((elevCssSrc.match(/^\.mp-btn-primary \{([^}]*)\}/m) || [])[1] || '')
    .replace(/\/\*[\s\S]*?\*\//g, ''); // declarations only — the comment above names both
  t.assert(/(^|\s)position: relative;/.test(primaryRule) && /(^|\s)overflow: hidden;/.test(primaryRule),
    'the primary CTA confines its shine pseudo to its own box (no invisible hit-stealing overlay over the map column)');
  // The picker itself no longer knows where the type is stored: it applies a
  // PATCH through a target adapter (a route stop is addressed by list index, a
  // global POI by store id). The waypoint adapter is what writes wp.* — and the
  // waypoint object is what rides through saveRoute.
  t.assert(/function _waypointTypeTarget\(idx\)[\s\S]{0,300}?wp\.pointType = patch\.pointType[\s\S]{0,200}?wp\.customPointType = patch\.customPointType/.test(mpTypeSrc),
    'the waypoint target writes pointType / customPointType onto the waypoint (rides through saveRoute)');
  t.assert(/apply\(\{ pointType: key, customPointType: null \}/.test(mpTypeSrc)
    && /apply\(\{ customPointType: val, pointType: null \}/.test(mpTypeSrc),
    'the icon grid and the custom input both patch through the one write path');
  t.assert(/'panel\.map\.pointTypeLandmark': 'Landmark'/.test(i18nDict)
    && /'panel\.map\.pointTypeLandmark': 'Monumento'/.test(i18nDict)
    && /'panel\.map\.setType': 'Set type'/.test(i18nDict)
    && /'panel\.map\.setType': 'Definir tipo'/.test(i18nDict),
    'point-type + set-type i18n keys in EN + ES');
  t.assert(/'panel\.map\.pointTypeNone': 'None'/.test(i18nDict)
    && /'panel\.map\.pointTypeNone': 'Ninguno'/.test(i18nDict),
    'pointTypeNone (default) i18n key in EN + ES');
  t.assert(/'panel\.map\.homeBase': 'Home base'/.test(i18nDict)
    && /'panel\.map\.homeBase': 'Base de inicio'/.test(i18nDict),
    'homeBase i18n key in EN + ES');
  // The point type is ALSO shown on the map canvas, not just the sidebar row:
  // the marker is built with the type's icon (from _pointTypeInfo) and a
  // tooltip carrying the order number + type label. A right-click on the
  // marker reveals a "Clear waypoint type" menu item (shared _mpCtxWpIdx
  // bridge via clearWaypointType) so the icon drops back to the numbered chip.
  t.assert(/var ptInfo = _pointTypeInfo\(wp\);[\s\S]*?var markerTip/.test(mpTypeSrc)
    && /makeWaypointMarker\(L, wp\.lat, wp\.lon, markerNum, color, markerIcon, markerTip, \{ permanent: false/.test(mpTypeSrc)
    && /var roleIcon = isFirstWp \? '⛳' : \(isLastWp \? '🏁' : null\);/.test(mpTypeSrc)
    && /var markerIcon = roleIcon \|\| \(ptInfo \? ptInfo\.icon : null\);/.test(mpTypeSrc),
    'marker icon = role emoji for first/last (⛳/🏁), else point-type icon, else number');
  t.assert(/makeWaypointMarker\(L, wp\.lat, wp\.lon, markerNum, color, markerIcon, markerTip, \{ permanent: false, direction: 'top'/.test(mpTypeSrc),
    'waypoint labels are tap/hover-only, not pinned over the map');
  t.assert(/clearTypeBtn\.style\.display = \(wp\.pointType \|\| wp\.customPointType\) \? '' : 'none'/.test(mpTypeSrc),
    'the clear-type menu item shows only when the waypoint has a type');
  // Right-clicking an EXISTING waypoint is editing it, so "Add as Waypoint"
  // is hidden for that popover (user request); the bare-map right-click
  // handler re-shows it for empty spots.
  t.assert(/addBtn = popover\.querySelector\('\[data-ctx-action=\"add-waypoint\"\]'\);\s*if \(addBtn\) addBtn\.style\.display = 'none';/.test(mpTypeSrc),
    'marker right-click hides the "Add as Waypoint" item (editing, not adding)');
  t.assert(/clearWaypointType: function \(idx\)/.test(mpTypeSrc)
    && /delete wp\.pointType;[\s\S]*?delete wp\.customPointType;/.test(mpTypeSrc)
    && /_renderWaypointMarkers\(\);\s*\}/.test(mpTypeSrc),
    'MapPanel.clearWaypointType bridge clears the type and re-renders markers');

  // ── 12c. Types map filter REMOVED (user request). The header Types pill
  // (waypoint-type map filter + badge + tap-to-fit) and its hidden-type
  // persistence are gone — the header is tile / Activity / ⋮ only. Waypoint
  // TYPE TAGGING (Set type / Edit type → icon menu) and icon markers stay.
  console.log('\n12c. Types map filter removed (header declutter)');
  t.assert(!/mp-overlay-pill/.test(mpTypeSrc)
    && !/mp-overlay-popover/.test(mpTypeSrc)
    && !/mp-types-badge/.test(mpTypeSrc)
    && !/data-point-filter-key/.test(mpTypeSrc),
    'the Types filter pill + popover + badge markup are removed from MapPanel');
  t.assert(!/function _rebuildTypeFilterItems/.test(mpTypeSrc)
    && !/function _fitMapToTypedWaypoints/.test(mpTypeSrc)
    && !/function _typedWaypointCount/.test(mpTypeSrc)
    && !/function _updateTypesBadge/.test(mpTypeSrc)
    && !/function _typeKeyCount/.test(mpTypeSrc)
    && !/function _routeTypeKeys/.test(mpTypeSrc)
    && !/HIDDEN_TYPES_KEY = 'mp_hiddenPointTypes'/.test(mpTypeSrc)
    && !/_panelState\.hiddenPointTypes/.test(mpTypeSrc),
    'all Types-filter helpers + hidden-type persistence are removed (no dead branch code)');
  t.assert(/var ptInfo = _pointTypeInfo\(wp\);[\s\S]*?var markerTip/.test(mpTypeSrc)
    && /var visible = wps;/.test(mpTypeSrc)
    && !/_isTypeHidden/.test(mpTypeSrc),
    'marker render now draws EVERY waypoint (no hidden-type skip); type markers still use _pointTypeInfo');
  t.assert(/marker\._mpWpIdx = wpOrigIdx/.test(mpTypeSrc),
    'markers keep their ORIGINAL waypoints index so right-click delete/edit still hits the right waypoint');
  t.assert(/wpOrigIdx = w;[\s\S]{0,400}?var color = COLORS\[wp\.type\]/.test(mpTypeSrc)
    && !/visibleIdx/.test(mpTypeSrc),
    'marker index derives directly from the loop position — no stale visibleIdx reference (a leftover that threw in _renderWaypointMarkers and broke the preview-stats refresh chain)');
  // 12b (above) keeps the waypoint TYPE TAGGING feature; only the filter UI
  // was removed. The picker itself lives on, but the sidebar's per-row ⋮ menu
  // (which carried data-action="set-type") is gone: the v2 sidebar gives each
  // row direct icon actions (weather / edit / delete) and routes type editing
  // through the map's waypoint menu (data-ctx-action="edit-waypoint-type",
  // asserted against MapView.html below) plus the Add-POI flow. So this pins
  // the SURVIVING tag paths rather than a menu that no longer exists.
  t.assert(/function _buildPointTypePicker/.test(mpTypeSrc)
    && /function _wpShowTypeSubmenu/.test(mpTypeSrc)
    && /function _pointTypeInfo/.test(mpTypeSrc)
    && /function _wireTypePickerControls/.test(mpTypeSrc),
    'waypoint type tagging (icon picker + Edit type) is intact after removing the filter');
  // The two sections are decided by ONE rule (audit W1): a typed waypoint is a
  // POI and is excluded from the ORS coordinate list, an untyped mid-route
  // waypoint still routes (backward compat) — and POSITION decides nothing, so
  // a POI at either end is a side note rather than an endpoint.
  t.assert(/function _isRoutingWaypoint\(wp\) \{\s*return _ruIsRoutingWaypoint\(wp\);/.test(mpTypeSrc)
    && !/idx === 0 \|\| idx === total - 1/.test(mpTypeSrc)
    && /var ROUTING_WAYPOINT_SOFT_CAP = 15/.test(mpTypeSrc)
    && /var ROUTING_WAYPOINT_HARD_CAP = 20/.test(mpTypeSrc),
    'the routing/POI discriminator + its soft/hard caps are the sidebar sections\' one rule');
  // …and the rule is the shared one, not a panel-local copy.
  t.assert(/import \{[\s\S]{0,200}?isRoutingWaypoint as _ruIsRoutingWaypoint,[\s\S]{0,200}?assignRouteRoles as _ruAssignRouteRoles,[\s\S]{0,120}?from '\/js\/route-ui-helpers\.mjs'/.test(mpTypeSrc),
    'the panel imports the shared membership + role rule instead of re-deriving it');
  // Clicking an EXISTING marker selects it in the sidebar for editing instead
  // of dropping a new draft waypoint: the marker click must stopPropagation
  // (so the map's setPendingWaypoint handler doesn't fire), highlight the
  // matching row via _selectWaypointInSidebar, AND open the waypoint's
  // context menu (whose FIRST item is Set type) so type editing is one click
  // away from the map.
  t.assert(/marker\.on\('click', function \(e\) \{[\s\S]*?L\.DomEvent\.stopPropagation\(e\);[\s\S]*?var clickIdx = this\._mpWpIdx;[\s\S]*?_selectWaypointInSidebar\(clickIdx\);[\s\S]*?_wpTogglePopover\(_wrap, _pop, _btn, true\)/.test(mpTypeSrc)
    && /function _selectWaypointInSidebar\(idx\) \{[\s\S]*?classList\.toggle\('selected', isSel\)/.test(mpTypeSrc)
    && /function _wpTogglePopover\(wrap, popover, btn, forceOpen\) \{/.test(mpTypeSrc),
    'marker click highlights the row and opens its menu (Set type first) — no new draft on top');

  var mapViewSrc = fs.readFileSync(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
  t.assert(/data-ctx-action="clear-waypoint-type"/.test(mapViewSrc)
    && /window\.MapPanel\.clearWaypointType\(ctIdx\)/.test(mapViewSrc),
    'MapView renders the clear-type item and dispatches to the panel bridge');
  // Edit type in the map marker context menu (user request): the FIRST action
  // above Copy Coordinates, shown only when right-clicking an EXISTING
  // waypoint, opens the same point-type picker as the sidebar "Set type"".
  t.assert(/data-ctx-action="edit-waypoint-type"/.test(mapViewSrc)
    && mapViewSrc.indexOf('data-ctx-action="edit-waypoint-type"') < mapViewSrc.indexOf('data-ctx-action="copy-coords"')
    && /style="display:none;"/.test(mapViewSrc.slice(0, mapViewSrc.indexOf('data-ctx-action="copy-coords"'))),
    'MapView renders an "Edit type" item ABOVE Copy Coordinates, hidden by default');
  t.assert(/window\.MapPanel\.editWaypointType\(ewIdx\)/.test(mapViewSrc),
    'MapView dispatches Edit type to the MapPanel.editWaypointType bridge');
  t.assert(/editTypeBtn\.style\.display = '';/.test(mpTypeSrc),
    'marker right-click SHOWS the Edit type item');
  t.assert(/editTypeBtn\.style\.display = 'none';/.test(mapViewSrc)
    && /eTypeBtn\.style\.display = 'none';/.test(mapViewSrc),
    'bare-map right-click + Escape HIDE the Edit type item');
  t.assert(/editWaypointType: function \(idx\)[\s\S]*?_wpShowTypeSubmenu\(popover, _waypointTypeTarget\(idx\)\)/.test(mpTypeSrc),
    'MapPanel.editWaypointType opens the sidebar waypoint\u2019s point-type picker');

  // Unified route import (user request): one "Import route" entry replaces the
  // two separate GPX + KML/KMZ items. The picker accepts all three formats and
  // the SHARED RouteImporter (js/route-importer.mjs — same source of truth as
  // SavedRoutesPanel) dispatches .kml/kmz to KmlParser, everything else to
  // GpxParser. MapPanel only supplies the ingest action via onConfirm.
  t.assert(/data-action="import-route"/.test(mpTypeSrc)
    && /_importRoute\(\)/.test(mpTypeSrc)
    && /window\.RouteImporter\.start\(\{[\s\S]*?onConfirm: function \(f\) \{[\s\S]*?_ingestImportedWaypoints\(f\.wps\)/.test(mpTypeSrc)
    && !/_importGpx\(\)/.test(mpTypeSrc) && !/_importKml\(\)/.test(mpTypeSrc),
    'MapPanel shows ONE "Import route" entry delegating to the shared RouteImporter (no separate GPX/KML items)');
  t.assert(routeImporterSrc.indexOf('.gpx,.xml,.kml,.kmz') !== -1
    && /\(\\.km\[lz\]\)\$\/i\.test\(String\(file && file\.name/.test(routeImporterSrc)
    && /window\.KmlParser\.parse/.test(routeImporterSrc)
    && /window\.GpxParser\.parse/.test(routeImporterSrc),
    'shared RouteImporter dispatches .kml/.kmz to KmlParser, other formats to GpxParser');
  t.assert(/'panel\.map\.importRoute': '📥 Import'/.test(i18nDict)
    && /'panel\.map\.importRoute': '📥 Importar'/.test(i18nDict),
    'unified import-route i18n label in EN + ES');
  // Import REPLACES the whole route, so when waypoints exist the panel first
  // shows a 3-way confirm (user request): Save current & import, Discard
  // current & import, or Cancel — via the shared dialog's extra button.
  t.assert(/function _importRoute\(\) \{[\s\S]*?globalShowConfirmDialogV2\(\{[\s\S]*?importConfirmTitle[\s\S]*?importConfirmMsg[\s\S]*?importSaveAndOpen[\s\S]*?importDiscardAndOpen[\s\S]*?onConfirm: function \(\) \{[\s\S]*?_persistRoute\(\)[\s\S]*?onExtra: function \(\) \{/.test(mpTypeSrc),
    '_importRoute confirms before overwriting: Save (persists) / Discard / Cancel via the shared dialog');
  t.assert(/function _importRoute\(\) \{[\s\S]*?if \(!hasCurrent\) \{[\s\S]*?_startMapImport\(/.test(mpTypeSrc),
    'no waypoints → shared importer opens directly (nothing to lose)');
  // The hidden file <input> cleanup must guard on parentNode at BOTH sites:
  // the { once: true } focus listener can fire and detach the input BEFORE
  // the change handler runs (the picker auto-focuses the hidden input), so an
  // unguarded removeChild in the change handler logs "node is not a child of
  // this node". Lives once in the shared module (route-importer.mjs).
  t.assert(/function _removeHiddenInput\(input\) \{[\s\S]*?if \(input && input\.parentNode\) input\.parentNode\.removeChild\(input\);/.test(routeImporterSrc)
    && /var _cleanupInput = function \(\) \{[\s\S]*?_removeHiddenInput\(input\);\s*\};/.test(routeImporterSrc)
    && /input\.addEventListener\('change', function \(\) \{[\s\S]*?_removeHiddenInput\(input\);/.test(routeImporterSrc),
    'hidden input removal is parentNode-guarded in BOTH the focus fallback and the change handler (shared module)');
  t.assert(/var result;\s*try \{[\s\S]*?result = isKml[\s\S]*?window\.KmlParser\.parse[\s\S]*?window\.GpxParser\.parse[\s\S]*?catch/.test(routeImporterSrc),
    'parse dispatch (GpxParser/KmlParser) lives once in the shared RouteImporter');
  t.assert(/'panel\.map\.importConfirmTitle': 'Import route\?'/.test(i18nDict)
    && /'panel\.map\.importConfirmMsg'/.test(i18nDict)
    && /'panel\.map\.importSaveAndOpen'/.test(i18nDict)
    && /'panel\.map\.importDiscardAndOpen'/.test(i18nDict)
    && /'panel\.map\.importConfirmTitle': '¿Importar ruta\?'/.test(i18nDict)
    && /'panel\.map\.importSaveAndOpen': '💾 Guardar actual e importar'/.test(i18nDict)
    && /'panel\.map\.importDiscardAndOpen': '🗑️ Descartar actual e importar'/.test(i18nDict),
    'import-confirm i18n keys present in EN + ES');

  // map into its NEW #map-inline-container instead of early-returning with a
  // stale true guard → blank map.
  console.log('\n13. Mount resets the map-boot guard (no blank map on edit drill-in)');
  var mpBootSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // The shared-map ownership registry — the POI marker group has to be declared
  // here or scripts/audit-map-overlay-ownership.mjs (a blocking gate) fails.
  var overlaySrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'components', 'map-leaflet', 'overlay-ownership.mjs'), 'utf8');
  t.assert(/function mount\(slotEl, props\) \{[\s\S]*?_mapInitialized = false;[\s\S]*?clearTimeout\(_initTimer\);/.test(mpBootSrc),
    'mount() resets _mapInitialized + the init timer before rendering');
  // Blank-map prevention on the edit/create drill-in (user request: sometimes
  // the map opened empty): the fullscreen sheet animation can outrun the
  // timed invalidateSize retries, so a one-shot transitionend + delayed
  // fallback refit the map once the container reaches its final size.
  t.assert(/function _refitAfterSheetAnimation\(\) \{[\s\S]*?invalidateSize\(\)[\s\S]*?fitBounds/.test(mpBootSrc),
    'sheet-flip arms a refit (invalidateSize + fitBounds) after the transition');
  t.assert(/_armSheetTransitionRefit\(\)[\s\S]*?transitionend[\s\S]*?_sheetRefitTimer = setTimeout/.test(mpBootSrc),
    'refit is armed on the sheet flip (transitionend + delayed fallback)');
  t.assert(/function _initInlineMap\(home\) \{[\s\S]*?if \(_mapInitialized\) return;/.test(mpBootSrc),
    '_initInlineMap early-returns only when the guard is set (now reset on every mount)');
  // Home-pin leak: this panel draws its own waypoints in onReady, so the
  // inline boot must skip MapView's single-mode home pin next to the route.
  t.assert(/skipSingleMarker: true/.test(mpBootSrc),
    'MapPanel inline boot opts out of the single-mode home pin (skipSingleMarker)');

  // Zoom-to-fit when editing a route once the map is loaded (user request):
  // the boot-time fitBounds runs while the fullscreen container is still
  // settling at a stale/zero size, and the staggered invalidateSize retries
  // re-measure WITHOUT re-fitting — so an edit can open zoomed off the route
  // and never correct. _fitMapToRoute() re-fits after the map settles,
  // preferring the route polyline (_mpRoute) when present, and _drawRoutePolyline
  // schedules it at 500ms; the sheet-flip refit shares the same helper.
  t.assert(/function _fitMapToRoute\(\) \{[\s\S]*?_mpRoute \|\| mi\._mpWpGroup[\s\S]*?fitBounds\(target\.getBounds\(\)/.test(mpBootSrc),
    '_fitMapToRoute prefers the route polyline (_mpRoute), else the waypoint group (_mpWpGroup)');
  t.assert(/function _refitAfterSheetAnimation\(\) \{[\s\S]*?_fitMapToRoute\(\);/.test(mpBootSrc),
    'sheet-flip refit now delegates to the shared _fitMapToRoute (fits the route polyline, not just waypoints)');
  t.assert(/setTimeout\(_fitMapToRoute, 500\);/.test(mpBootSrc),
    '_drawRoutePolyline schedules a settled re-fit after the map loads');
  t.assert(/_fitMapToRoute\(\);[\s\S]*?setTimeout\(function \(\) \{ if \(mi\) mi\.invalidateSize\(\); \}, 100\);\s*setTimeout\(_fitMapToRoute, 500\);/.test(mpBootSrc),
    'the settled re-fit fires after the boot-time fit + 100ms invalidate (not before the polyline renders)');
  // Fit-on-open (user request): opening the map with EXISTING waypoints must
  // frame them (single → local zoom 13, multiple → fitBounds on the marker
  // group) instead of staying centered on home; only a route with NO
  // waypoints keeps the home-centered view. Previously the fit only ran for
  // routes loaded from props / read-only favourites, so a fresh draw with
  // waypoints re-opened on home.
  t.assert(/else if \(_panelState\.waypoints\.length\) \{[\s\S]*?_fitToWaypoints\(\);[\s\S]*?setTimeout\(_fitToWaypoints, 500\);/.test(mpBootSrc)
    && /var _fitToWaypoints = function \(\) \{[\s\S]*?if \(_panelState\.waypoints\.length === 1\) \{[\s\S]*?setView\(\[sw\.lat, sw\.lon\], 13\)[\s\S]*?fitBounds\(m\._mpWpGroup\.getBounds\(\)/.test(mpBootSrc),
    'onReady fits any existing waypoints on open (single → zoom 13, multiple → fitBounds; re-fit at 500ms for the settling sheet); home only when empty');

  // Inactive "+ Add Waypoint" button guides the user (user request): when no
  // waypoint is selected the button is greyed out, and clicking it must NOT
  // silently drop a waypoint at the map center. Instead it toasts that the
  // user should click on the map first (which sets the pending draft + makes
  // the button active).
  t.assert(/No pending waypoint — the button is in its inactive state\. Don't[\s\S]{0,40}?silently drop a waypoint at the map center/.test(mpBootSrc),
    'the else branch (no pending waypoint) no longer drops a waypoint at the map center');
  t.assert(/panel\.map\.addWaypointClickFirst/.test(mpBootSrc)
    && /'Click on the map first to place a waypoint'/.test(mpBootSrc),
    'inactive Add Waypoint click toasts the click-the-map-first hint (_t key + default)');
  t.assert(/_toast\(_t\('panel\.map\.addWaypointClickFirst'.*\)/.test(mpBootSrc),
    'the hint is shown as a toast (info) when the button has no pending waypoint');
  t.assert(/'panel\.map\.addWaypointClickFirst': 'Click on the map first to place a waypoint'/.test(i18nDict)
    && /'panel\.map\.addWaypointClickFirst': 'Haz clic primero en el mapa para colocar un punto de ruta'/.test(i18nDict),
    'addWaypointClickFirst toast has both EN + ES entries');

  // Demo/API-key pattern (user request, then audit F19): the demo badge still
  // offers the DemoDataDialog explainer (why it's demo + "Add API key"
  // deep-link), while the Calculate path now uses the SHARED missing-key
  // policy (dashed preview line + one explanation) exactly like the trip-map
  // router, so the two routers can never disagree again.
  t.assert(/function _openOrsDemoDialog\(ev\) \{[\s\S]*?providerKey: 'openrouteservice'/.test(mpBootSrc),
    '_openOrsDemoDialog is the shared module-level handler targeting the ORS key');
  t.assert(/function _hasOrsKey\(\)/.test(mpBootSrc)
    && /status.openrouteservice && status\.openrouteservice\.configured/.test(mpBootSrc),
    '_hasOrsKey reads the status-only ORS DTO (no raw key in the browser)');
  t.assert(/function _hasOrsKey\(\) \{[\s\S]{0,400}?_mapRouter\(\)[\s\S]{0,160}?hasKey\(/.test(mpBootSrc),
    '_hasOrsKey delegates to the shared router probe (one key source of truth)');
  t.assert(/function _attemptCalculate\(e, mode\)/.test(mpBootSrc)
    && /if \(_panelState\.waypoints\.length < 2\)/.test(mpBootSrc)
    && /if \(_routeCoordinateCapExceeded\(_panelState\.waypoints\.length\)\) \{[\s\S]*?_toast\(_tooManyPointsMessage/.test(mpBootSrc)
    && /if \(!_hasOrsKey\(\)\) \{[\s\S]*?_applyMissingRoutingKey\(\{ quiet: false \}\);\s*_updateStats\(\);\s*return;/.test(mpBootSrc)
    && /_calculateRoute\(mode \|\| _currentTransport\(\)\);/.test(mpBootSrc),
    '_attemptCalculate gates on 2 waypoints + the coordinate cap + the ORS key, then computes with the given or current transport profile');

  // Audit F19/F22/F23/F25/F26 — the panel consumes the shared routing seam
  // (js/map-router.mjs) instead of re-implementing the profile map, the cap,
  // the guard and the error taxonomy.
  t.assert(/function _mapRouter\(\) \{/.test(mpBootSrc)
    && /function _applyMissingRoutingKey\(opts\) \{[\s\S]*?applyMissingKeyPolicy\(/.test(mpBootSrc)
    && /notify: function \(level, key, fallback\) \{ _toast\(_t\(key, fallback\), level\); \}/.test(mpBootSrc),
    'the missing-key policy is delegated to the shared router (one behaviour, one copy for both routers)');
  t.assert(/function _clearFallbackRouteLine\(\)/.test(mpBootSrc)
    && /function _applyMissingRoutingKey\(opts\) \{[\s\S]{0,200}?_clearFallbackRouteLine\(\)/.test(mpBootSrc),
    'the dashed preview line is replaced, never stacked');
  t.assert(/function _drawRoutePolyline\(feature\) \{[\s\S]{0,400}?_clearFallbackRouteLine\(\)/.test(mpBootSrc)
    && /function _clearRoute\(\) \{[\s\S]{0,300}?_clearFallbackRouteLine\(\)/.test(mpBootSrc),
    'a real route (and Clear route) removes the dashed preview line');
  t.assert(/function _routeProfile\(mode\) \{[\s\S]*?profileFor\(mode, _effectiveActivity\(\)\)/.test(mpBootSrc),
    'the ORS profile comes from the shared transport/activity map (audit F26)');
  t.assert(/function _routeCoordinateCapExceeded\(count\) \{/.test(mpBootSrc)
    && /function _tooManyPointsMessage\(count\) \{/.test(mpBootSrc)
    && /function _routeCoordinateCap\(\) \{/.test(mpBootSrc),
    'the 2..50 coordinate cap is enforced + explained in the panel (audit F22)');
  t.assert(/var guard = _routeGuard\(\);\s*var guardId = guard\.begin\(\);/.test(mpBootSrc)
    && /if \(!guard\.isCurrent\(guardId\)\) return;  \/\/ a newer route request won/.test(mpBootSrc)
    && /if \(!guard\.isCurrent\(guardId\)\) return;  \/\/ stale failure — ignore/.test(mpBootSrc),
    'route responses are stamped with a guard id so only the newest paints (audit F23)');
  t.assert(/function _routeErrorInfo\(error\) \{[\s\S]*?classifyError\(error\)/.test(mpBootSrc)
    && /var info = _routeErrorInfo\(error\);\s*_toast\(_t\(info\.key, info\.fallback\), info\.level \|\| 'warn'\);/.test(mpBootSrc),
    'failures use the shared error taxonomy (rate limit / outage / offline are distinct, audit F25)');
  t.assert(/function _fetchWaypointElevation\(\)[\s\S]{0,1800}?fetchElevations\(coords\)/.test(mpBootSrc),
    'waypoint elevation is fetched through the chunked shared helper (audit F22)');
  t.assert(/'panel\.map\.tooManyPoints': 'Too many route points/.test(i18nDict)
    && /'panel\.map\.rateLimited': 'The routing service is rate-limited/.test(i18nDict)
    && /'panel\.map\.keyMissing': 'No OpenRouteService API key is configured/.test(i18nDict)
    && /'panel\.map\.serviceUnavailable': 'The routing service is unavailable/.test(i18nDict)
    && /'panel\.map\.routeOffline': 'You are offline/.test(i18nDict)
    && /'panel\.map\.tooManyPoints': 'Demasiados puntos/.test(i18nDict)
    && /'panel\.map\.rateLimited': 'El servicio de rutas está limitado/.test(i18nDict)
    && /'panel\.map\.keyMissing': 'No hay ninguna clave de API de OpenRouteService/.test(i18nDict)
    && /'panel\.map\.serviceUnavailable': 'El servicio de rutas no está disponible/.test(i18nDict)
    && /'panel\.map\.routeOffline': 'Estás sin conexión/.test(i18nDict),
    'the shared router error copy ships in EN + ES');
  // Audit F18 removed the map plugin's key requirement (tiles, My Location,
  // saved routes and elevation are all keyless), so there is no demo badge to
  // bind — asserted absent above (§ demo badge removal). The missing-key story
  // now surfaces only where it is true: the route request.
  t.assert(!/demoBadge\.addEventListener/.test(mpBootSrc)
    && /function _openOrsDemoDialog\(ev\)/.test(mpBootSrc),
    'no demo badge binding survives on the keyless map (the shared dialog opener remains for the keyed surfaces)');
  t.assert(/calcBtn\.addEventListener\('click', function \(e\) \{[\s\S]*?_showTransportDialog\(_slotEl\);/.test(mpBootSrc)
    && /function _showTransportDialog\(slotEl\)/.test(mpBootSrc),
    'the Calculate Route button opens the transport dialog');
  t.assert(!/if \(!hasOrsKey\) \{[\s\S]*?globalOpenPreferencesModal\('apikeys'\);\s*return;/.test(mpBootSrc),
    'the Calculate Route button no longer jumps straight to the preferences modal');

  // Auto-route between waypoints (user request): adding/removing waypoints
  // schedules a debounced, quiet route calculation so a real road/path
  // polyline appears without pressing Calculate Route. Read-only/condensed
  // previews never auto-route; a missing ORS key skips silently (the demo
  // badge explains it); the manual button still routes through
  // _attemptCalculate unchanged.
  t.assert(/function _scheduleAutoRoute/.test(mpBootSrc)
    && /_calculateRoute\(_currentTransport\(\), \{ quiet: true \}\)/.test(mpBootSrc)
    && /900\)/.test(mpBootSrc),
    'waypoint changes schedule a debounced (900ms) quiet auto-route');
  t.assert(/function _calculateRoute\(mode, opts\)/.test(mpBootSrc)
    && /opts = opts \|\| \{\};/.test(mpBootSrc)
    && /if \(!opts\.quiet\) _toast/.test(mpBootSrc),
    'auto-route runs the calc with quiet toasts (progress + success suppressed; errors stay)');
  t.assert(/if \(_autoRouteTimer\) \{ clearTimeout\(_autoRouteTimer\); _autoRouteTimer = null; \}/.test(mpBootSrc),
    'clearing the route cancels a pending auto-route');
  var autoRouteCalls = mpBootSrc.split('_scheduleAutoRoute();').length - 1;
  t.assert(autoRouteCalls >= 3,
    'addWaypoint / removeWaypoint / insertWaypoint all schedule the auto-route (' + autoRouteCalls + ' call sites)');
  t.assert(/if \(_routeCoordinateCapExceeded\(_panelState\.waypoints\.length\)\) \{[\s\S]{0,400}?if \(!_routeCapNoticeShown\) \{[\s\S]{0,200}?_routeCapNoticeShown = true;[\s\S]{0,200}?_toast\(_tooManyPointsMessage/.test(mpBootSrc),
    'the quiet auto-route explains the coordinate cap once instead of failing silently (audit F22)');
  t.assert(/if \(!_hasOrsKey\(\)\) \{\s*_applyMissingRoutingKey\(\{ quiet: true \}\);\s*return;\s*\}/.test(mpBootSrc),
    'the quiet auto-route draws the dashed preview when the key is missing (no silent no-op, audit F19)');

  // Preview stats inside the bottom Details section (user request): distance,
  // est. duration, and elevation render from the drafted waypoints BEFORE any
  // route is calculated, so the user sees how the route is shaping up. The
  // block lives in the Details body (next to the route head + elevation chart),
  // shares the .mp-stat styling, and is populated by the same _updateStats /
  // _updateStatsFromRoute paths that drive the Route Statistics section.
  t.assert(/<div class="mp-details-body" id="mp-details-body">[\s\S]{0,2500}?<div class="mp-preview-stats">/.test(mpBootSrc),
    'preview stats block renders inside the Details body');
  t.assert(/id="mp-preview-dist"/.test(mpBootSrc) && /id="mp-preview-dur"/.test(mpBootSrc)
    && /id="mp-preview-elev"/.test(mpBootSrc),
    'preview block exposes distance / duration / elevation value cells');
  t.assert(/<div class="mp-route-head" id="mp-route-head">[\s\S]{0,2500}?<div class="mp-preview-stats">/.test(mpBootSrc)
    && /<div class="mp-preview-stats">[\s\S]{0,1200}?<div class="mp-elevation-chart" id="mp-elevation-chart">/.test(mpBootSrc),
    'the Details body groups route head → preview stats → elevation chart');
  t.assert(/panel\.map\.estimated/.test(mpBootSrc),
    'the duration label marks the estimate via the panel.map.estimated i18n key');
  t.assert(/querySelector\('#mp-preview-dist'\)/.test(mpBootSrc)
    && /querySelector\('#mp-preview-elev'\)/.test(mpBootSrc)
    && /querySelector\('#mp-preview-dur'\)/.test(mpBootSrc),
    '_updateStats reads the preview cells so drafted-waypoint estimates populate');
  t.assert(/var distEl = _slotEl\.querySelector\('#mp-preview-dist'\)/.test(mpBootSrc)
    && /if \(distEl\) distEl\.textContent = distStr;/.test(mpBootSrc)
    && /if \(elevEl\) elevEl\.textContent = ascentStr;/.test(mpBootSrc)
    && /if \(durEl\) durEl\.textContent = '~' \+ estDur;/.test(mpBootSrc),
    'the waypoint-estimate branch writes distance/elevation/duration into the preview cells');
  t.assert(/var elevEl = _slotEl\.querySelector\('#mp-preview-elev'\)/.test(mpBootSrc)
    && /if \(elevEl\) elevEl\.textContent = '\+' \+ _fmtUnitElev\(elevGain\);/.test(mpBootSrc),
    'the route-feature stats path also updates the preview elevation cell');
  // The v2 sidebar replaced the #mp-stat-* details row with the Details-body
  // preview cells. Every stats read must target a cell that exists, or the
  // panel silently writes nowhere (and the save fallback persists zeroes).
  t.assert(!/mp-stat-dist|mp-stat-elev|mp-stat-dur/.test(mpBootSrc),
    'no read targets the retired #mp-stat-* row — every stats write hits a real cell');
  t.assert(/'panel\.map\.estimated': 'est\.'/.test(i18nDict)
    && /'panel\.map\.estimated': 'est\.'/.test(i18nDict),
    'panel.map.estimated i18n key present in the dict');

  // Stats consistency with the SavedRoutes preview (user request): the map
  // Details + Route Statistics must carry the SAME 📏/⏱️/⛰️ icons as the
  // saved-route preview, and when editing a SAVED route (no live routeFeature
  // yet) they must show the route's REAL stored stats — not a straight-line
  // estimate (which previously inflated ascent to ~2,073 m and rounded the
  // distance to whole km) — so both surfaces agree.
  t.assert((mpBootSrc.match(/mp-stat-ico/g) || []).length >= 3
    && /aria-hidden="true">📏<\/span>/.test(mpBootSrc)
    && /aria-hidden="true">⏱️<\/span>/.test(mpBootSrc)
    && /aria-hidden="true">⛰️<\/span>/.test(mpBootSrc),
    'the route stats expose the SavedRoutes-style 📏 / ⏱️ / ⛰️ icons (in mp-details)');
  t.assert(/function _savedRouteStats\(\)/.test(mpBootSrc)
    && /window\.SavedRoutesPanel\.getRoutes/.test(mpBootSrc)
    && /String\(_editRouteId\)/.test(mpBootSrc),
    '_savedRouteStats looks the edited route up in the shared store (by id)');
  t.assert(/var savedStats = _savedRouteStats\(\);\s*if \(savedStats\)/.test(mpBootSrc),
    '_updateStats prefers the saved route\'s real stats before the estimate');
  t.assert(/sAscent = '\+' \+ _fmtUnitElev\(sAscentNum\)/.test(mpBootSrc)
    && /sDist = _fmtUnitDist\(sDistNum\)/.test(mpBootSrc),
    'the saved route path formats real distance + ascent (not the x25 estimate)');

  // F3 — unit-safe persistence. The panel used to parse its own UNIT-FORMATTED
  // stat strings ("8.8 mi"/"2,690 ft" under the Imperial preference) back into
  // the route record, so an Imperial save stored miles as km and feet as
  // metres. The renderer must record canonical numbers (km / m / sec) and the
  // persistence/export source must read those numbers — never the DOM text.
  t.assert(/var _lastNumericStats = null;/.test(mpBootSrc),
    'F3: the panel tracks canonical numeric stats (_lastNumericStats)');
  // RT-1: descent rides along on every path (it used to be computed by the
  // stats renderer and then dropped on save, so every consumer that displays
  // it showed a permanent '—').
  t.assert(/_lastNumericStats = \{ distance: kmNum, ascent: elevGain, descent: elevLoss, duration: durSec \};/.test(mpBootSrc)
    && /_lastNumericStats = \{[\s\S]{0,120}?distance: totalDist,[\s\S]{0,200}?descent: estDescent > 0 \? estDescent : _deriveRouteDescent\(\)/.test(mpBootSrc)
    && /_lastNumericStats = \{ distance: sDistNum, ascent: sAscentNum, descent: sDescentNum, duration: sDurNum \};/.test(mpBootSrc),
    'F3/RT-1: every stats path (route feature / saved route / fresh estimate) records km·m·sec + descent');
  t.assert(/function _deriveRouteDescent\(\) \{[\s\S]{0,300}?_computeDescentFromCoords\(null\)/.test(mpBootSrc)
    && /function _computeDescentFromCoords\(feature\) \{[\s\S]{0,400}?RouteUiHelpers\.descentFromCoords/.test(mpBootSrc)
    && /descent: _deriveRouteDescent\(\)/.test(mpBootSrc),
    'RT-1: _deriveRouteDescent reads the geometry via _computeDescentFromCoords and backs the DOM fallback');
  t.assert(/function _displayedRouteStats\(\) \{\s*\/\/[\s\S]{0,900}?if \(_lastNumericStats\) \{\s*return \{\s*distance: _lastNumericStats\.distance/.test(mpBootSrc),
    'F3: _displayedRouteStats prefers the numeric stats over parsing display strings');
  t.assert(/_lastNumericStats = null;/.test(mpBootSrc),
    'F3: numeric stats reset with the waypoints (no stale save after clearing)');
  t.assert(/var kmNum = summary\.distance \/ 1000;/.test(mpBootSrc)
    && /var durSec = Math\.round\(summary\.duration \|\| 0\);/.test(mpBootSrc),
    'F3: the ORS path keeps km + seconds as numbers (no toFixed before persisting)');

  // Real stats from waypoint elevation (user request): on a fresh draw the
  // Ascent is computed from real per-waypoint gains (sum of ups) instead of
  // the flat x25 m/km estimate, and the ~ (estimate) marker drops once real
  // so the stat reads as measured. For WALKING, the duration also goes
  // through the shared gradient PaceEngine with the elevation profile.
  t.assert(/function _waypointElevPts\(wps\)\s*\{\s*var pts\s*=\s*\[\];\s*for \(var i = 0; i < wps\.length; i\+\+\)/.test(mpBootSrc)
    && /pts\.push\(\{ elev: e \}\)/.test(mpBootSrc),
    'a helper extracts elevation points from the waypoints for real stats');
  t.assert(/var hasRealElev = false;\s*var estAscent = Math\.round\(totalDist \* 25\)/.test(mpBootSrc)
    && /gain > 0\) ascent \+= gain;/.test(mpBootSrc)
    && /if \(ascent > 0\) \{ estAscent = Math\.round\(ascent\); hasRealElev = true; \}/.test(mpBootSrc),
    'ascent uses the real sum of positive gains once elevation is present (flat fallback stays)');
  t.assert(/var ascentStr = \(hasRealElev \? '\+' : '\+~'\) \+ estAscent/.test(mpBootSrc),
    'the ~ (estimate) marker drops from the Ascent once real elevation is used');
  t.assert(/_currentTransport\(\) === 'walk' && totalDist > 0/.test(mpBootSrc)
    && /window\.PaceEngine\.timeAtDistance\(elevPts, totalDist, totalDist, _walkBaseKph\(\)\)/.test(mpBootSrc),
    'walking duration uses the gradient PaceEngine with the real elevation profile (F8: canonical base pace)');

  // God-file decoupling: MapPanel defers its geometry/format helpers to the
  // shared RouteUiHelpers seam (same formula) instead of duplicating them,
  // so map stats and saved-route preview share one implementation.
  t.assert(/window\.RouteUiHelpers\.ascentFromCoords/.test(mpBootSrc)
    && /window\.RouteUiHelpers\.haversineKm/.test(mpBootSrc)
    && /window\.RouteUiHelpers\.fmtRouteDist/.test(mpBootSrc),
    'MapPanel delegates ascentFromCoords / haversineKm / fmtRouteDist to RouteUiHelpers');

  // ── Shared export dialog (user request) ──────────────────────────────
  // The Map panel's export no longer downloads GPX directly: both the ⋯
  // popover item and the route-details button open the SAME guided exporter
  // the Saved Routes menu uses, summarizing the CURRENT (possibly unsaved)
  // draft and offering GPX · KML · KMZ · PDF · JPG.
  t.assert(/data-action="export-route" role="menuitem" tabindex="0" data-i18n="panel\.map\.exportGpx"/.test(mpBootSrc),
    'the ⋯ popover exposes an export-route action');
  t.assert(/case 'export-route':\s*_exportRoute\(\);/.test(mpBootSrc),
    'the popover action dispatches to _exportRoute');
  t.assert(/window\.RouteExporter\.start\(_currentRouteForExport\(\), \{/.test(mpBootSrc),
    '_exportRoute opens the shared RouteExporter dialog with the current route');
  t.assert(!/mp-export-route-btn/.test(mpBootSrc),
    'no sidebar export button exists or is bound — export lives in the ⋯ popover');
  t.assert(!/downloadTextFile\(/.test(mpBootSrc) && !/buildGpx\(/.test(mpBootSrc),
    'MapPanel no longer builds/downloads GPX itself — the exporter owns every format');
  t.assert(/function _currentRouteForExport\(\)[\s\S]*?waypoints: _panelState\.waypoints/.test(mpBootSrc)
    && /activity: _effectiveActivity\(\)/.test(mpBootSrc)
    && /distance: stats\.distance/.test(mpBootSrc),
    'the export route object carries the live waypoints + activity + displayed stats');
  t.assert(/typeof window\.createRouteActions !== 'function'/.test(mpBootSrc)
    && /actions\.exportPdfObject\(route, 'auto'\)/.test(mpBootSrc),
    'the dialog\'s PDF format delegates to the shared print-window export');
  // Stats parsing is shared with the save path so the dialog summary and a
  // saved route agree (and sub-hour durations no longer parse to 0).
  t.assert(/function _displayedRouteStats\(\)/.test(mpBootSrc)
    && /var _stats = _displayedRouteStats\(\);/.test(mpBootSrc),
    '_persistRoute + the export dialog share one displayed-stats parser');
  t.assert(/'panel\.map\.exportUnavailable': 'Route exporter unavailable\. Please update the app\.'/.test(i18nDict)
    && /'panel\.map\.exportUnavailable': 'Exportador de rutas no disponible\. Actualiza la aplicación\.'/.test(i18nDict),
    'exportUnavailable i18n key in EN + ES');

  // ── Tap-only map labels (user request) ──────────────────────────────
  // The per-km distance chips and the route step label no longer appear
  // unless the user asks: chips are non-permanent and the step label opens on
  // click/tap instead of following the pointer across the route.
  t.assert(/dot\.bindTooltip\(kmTarget \+ 'km', \{\s*permanent: false, direction: 'top'/.test(mpBootSrc),
    'distance-marker chips are tap/hover-only (permanent: false)');
  var _mmHandler = mpBootSrc.match(/mi\._mpRoute\.on\('mousemove', function \(e\) \{([\s\S]*?)\n    \}\);/);
  t.assert(_mmHandler
    && /_showElevCursor\(chartX, routeDist\);/.test(_mmHandler[1])
    && _mmHandler[1].indexOf('_stepTooltip') === -1,
    'route hover still links the elevation cursor but no longer pops the step label');
  t.assert(/mi\._mpRoute\.on\('click', function \(e\) \{\s*L\.DomEvent\.stopPropagation\(e\);/.test(mpBootSrc)
    && /_stepTooltip\.setLatLng\(e\.latlng\)\.setContent\(/.test(mpBootSrc),
    'the step label opens on click/tap and stops the map waypoint-draft click');
  t.assert(/mi\._mpStepTooltip = _stepTooltip;/.test(mpBootSrc)
    && /mi\._mpStepTipDismissWired = true;/.test(mpBootSrc),
    'the step label is tracked on the map and dismissed by a click elsewhere');
  t.assert(/if \(mi\._mpStepTooltip\) \{ try \{ mi\.removeLayer\(mi\._mpStepTooltip\); \}/.test(mpBootSrc),
    'clearing the route also clears the step label');

  // ── Waypoint row tap + labeled map label (user request) ─────────────
  // Tapping anywhere on a sidebar waypoint row centers the map AND opens that
  // waypoint's map label; the label itself carries captions for every number
  // (coordinates, elevation delta) so the values are readable.
  // v2 redesign: route stops and POIs rows are tappable; action buttons
  // (edit/delete/weather) are excluded from the row tap.
  t.assert(/e\.target\.closest\('\.mp-stop-actions'\)\) return;/.test(mpBootSrc)
    || /e\.target\.closest\('\.mp-poi-actions'\)\) return;/.test(mpBootSrc),
    'the whole stop/POI row is tappable (action buttons are excluded) and opens the map label');
  t.assert(!/closest\('\.mp-wp-name'\)\) return;/.test(mpBootSrc),
    'the name span no longer swallows the row tap');
  t.assert(/function _openWaypointMarkerTooltip\(idx\)[\s\S]*?mi\._mpWpGroup\.eachLayer[\s\S]*?layer\.openTooltip\(\)/.test(mpBootSrc)
    && /else if \(typeof layer\.closeTooltip === 'function'\)/.test(mpBootSrc),
    '_openWaypointMarkerTooltip opens the tapped marker and closes the others (one label at a time)');
  // The captioning + escaping live in ONE shared builder (mapLeaflet.js) that
  // the Saved Routes preview also uses, so this surface only supplies values.
  t.assert(/var markerTip = window\.mapLeaflet\.waypointTooltipHtml\(\{/.test(mpBootSrc)
    && /name: wpLabel,/.test(mpBootSrc)
    && /type: ptInfo \? ptInfo\.label : roleLabel,/.test(mpBootSrc)
    && /var wpLabel = wp\.name \|\| roleLabel;/.test(mpBootSrc),
    'the map label is built by the shared mapLeaflet.waypointTooltipHtml builder');
  t.assert(/distanceKm: w > 0 \? _haversineKm\(visible\[w - 1\]\.lat, visible\[w - 1\]\.lon, wp\.lat, wp\.lon\) : null,/.test(mpBootSrc)
    && /prevElev: \(w > 0 && typeof visible\[w - 1\]\.elev === 'number'\) \? visible\[w - 1\]\.elev : null/.test(mpBootSrc),
    'leg distance + elevation delta come from the previous waypoint (start omits both)');
  t.assert(/'panel\.map\.wpTooltipName': 'Name'/.test(i18nDict)
    && /'panel\.map\.wpTooltipName': 'Nombre'/.test(i18nDict)
    && /'panel\.map\.wpTooltipElevation': 'Elevation'/.test(i18nDict)
    && /'panel\.map\.wpTooltipElevation': 'Elevación'/.test(i18nDict)
    && /'panel\.map\.wpTooltipCoords': 'Coordinates'/.test(i18nDict)
    && /'panel\.map\.wpTooltipCoords': 'Coordenadas'/.test(i18nDict),
    'tooltip caption keys exist in EN + ES');

  // ── Waypoint label card (user request: icons + separation + a menu button) ──
  // The card itself is the shared builder's business (its own suite pins the
  // markup); this panel supplies the icons, the width comes from the shared CSS,
  // and the footer button must reach the SAME context menu the right-click does.
  t.assert(/nameIcon: markerIcon,/.test(mpBootSrc)
    && /typeIcon: ptInfo \? ptInfo\.icon : null,/.test(mpBootSrc),
    'the card gets the marker glyph + the point type icon from this panel');
  t.assert(/menu: !_readOnlyMode,/.test(mpBootSrc),
    'only an editable mount asks for the context-menu button (a viewer has no menu)');
  // ONE definition of the menu: the marker right-click and the card's button
  // must never offer different actions.
  t.assert(/function _openWaypointCtxPopover\(w, latlng\) \{/.test(mpBootSrc)
    && /_openWaypointCtxPopover\(this\._mpWpIdx, e\.latlng\);/.test(mpBootSrc)
    && /_openWaypointCtxPopover\(idx, null\);/.test(mpBootSrc),
    'one opener is shared by the marker right-click and the card\'s menu button');
  // The button is wired wherever the tooltip opens (Leaflet builds the DOM
  // lazily) and must NOT capture the loop's waypoint index.
  t.assert(/marker\.on\('tooltipopen', function \(\) \{ _wireWaypointTipMenu\(this, this\._mpWpIdx\); \}\);/.test(mpBootSrc),
    'the card button is wired on tooltipopen and reads its index off the marker');
  t.assert(/btn\.addEventListener\('click', function \(ev\) \{/.test(mpBootSrc)
    && /ev\.stopPropagation\(\)/.test(mpBootSrc),
    'the card click is stopped before it reaches the map (no draft waypoint under the menu)');
  t.assert(!/if \(_readOnlyMode \|\| _panelState\.view === 'condensed'\) return;[\s\S]{0,400}popover\.classList\.remove\('hidden'\)/.test(
    mpBootSrc.replace(/function _openWaypointCtxPopover[\s\S]*?\n  \}/, '')),
    'the menu body lives in the shared opener, not duplicated in the marker handler');
  // The card is interactive, so it must survive the pointer travelling onto the
  // button. Measured in Chromium: with Leaflet's own mouseout→close the button
  // was gone before the cursor arrived, so the hover rule is replaced and the
  // card is PINNED by the marker tap/click (verified end to end in a browser:
  // the card stayed 224px wide after the click and the button was hit-testable).
  t.assert(/marker\.off\('mouseout'\);/.test(mpBootSrc)
    && /marker\.on\('mouseout', function \(\) \{[\s\S]{0,120}if \(this\._mpTipPinned\) return;/.test(mpBootSrc),
    'the hover close is replaced by a rule that respects the pinned card');
  t.assert(/this\._mpTipPinned = true;[\s\S]{0,40}_openWaypointMarkerTooltip\(clickIdx\);/.test(mpBootSrc),
    'a marker tap pins its card (and closes the others)');
  t.assert(/marker\.on\('tooltipclose', function \(\) \{ this\._mpTipPinned = false; \}\);/.test(mpBootSrc),
    'any close unpins the card (no sticky flag left behind)');
  t.assert(/function _closeWaypointCards\(except\) \{/.test(mpBootSrc)
    && /mi\._mpWpCardDismissWired !== true/.test(mpBootSrc)
    && /mi\.on\('click', function \(\) \{ _closeWaypointCards\(null\); \}\);/.test(mpBootSrc),
    'a click elsewhere dismisses a pinned card (touch fires no mouseout)');
  t.assert(/else if \(typeof layer\.closeTooltip === 'function'\) \{[\s\S]{0,60}layer\._mpTipPinned = false;/.test(mpBootSrc),
    'only the card just opened stays pinned (one card at a time)');
  t.assert(/'panel\.map\.wpTooltipMenu': 'More options'/.test(i18nDict)
    && /'panel\.map\.wpTooltipMenu': 'Más opciones'/.test(i18nDict),
    'the card button label exists in EN + ES (accents included)');
  // Shared card styling: a real reading width (the 9px nowrap line was the
  // original complaint), icon + caption + value rows, and a 44px footer button.
  t.assert(/\.mp-wp-map-label \{[\s\S]*?min-width: 224px !important; max-width: 320px !important;/.test(mpCss)
    && /\.mp-wp-map-label \{[\s\S]*?font-family: 'Inter'/.test(mpCss),
    'the label is widened to a card (and drops the map default font family)');
  t.assert(/\.mp-wp-tip-row \{[\s\S]*?grid-template-columns: 16px 1fr auto;/.test(mpCss)
    && /\.mp-wp-tip-row \{[\s\S]*?border-top: 1px solid rgba\(255,255,255,0\.07\);/.test(mpCss)
    && /\.mp-wp-tip-delta\.is-up \{/.test(mpCss)
    && /\.mp-wp-tip-delta\.is-down \{/.test(mpCss),
    'each metric is its own hairline-separated row with a climb/descent delta');
  t.assert(/\.mp-wp-tip-menu \{[\s\S]*?pointer-events: auto;/.test(mpCss)
    && /\.mp-wp-tip-menu \{[\s\S]*?min-height: 44px;/.test(mpCss),
    'the one interactive element opts back into pointer events at the 44px target');
  var labelRuleBlock = (mpCss.match(/\.mp-wp-map-label \{[\s\S]*?\n\}/) || [''])[0];
  t.assert(labelRuleBlock.length > 0 && labelRuleBlock.indexOf('pointer-events') === -1,
    'the card itself stays pointer-events:none so it can never block a map drag');

  // ── Download-map progress (user report: it looked frozen) ──────────
  // The menu closes on click, so there is no inline progress chip — the long
  // cache-verification tail is announced once by the SHARED controller (its
  // own suite pins the "Verifying…" label); this panel only supplies the
  // toast sink it announces through.
  t.assert(/OMA\.attach\(\{/.test(dlSrc)
    && /toast: _toast/.test(dlSrc),
    'the Map panel delegates download progress to the shared controller (toast sink)');

  // ── 16b. Incremental waypoint elevation (behavioural) ─────────────────
  // Bug: the auto-fetch only fired while NO elevation was known at all, so a
  // route drawn one waypoint at a time kept the first pair's elevations and
  // every later waypoint stayed blank — the profile silently covered only the
  // first leg. These drive the real panel: drop 5 waypoints and assert all 5
  // come back with a real elevation, that only the missing ones are asked for,
  // and that a provider which cannot resolve a point settles instead of
  // looping (and is asked again after a remount).
  console.log('\n16b. Incremental waypoint elevation auto-fetch');  function createElevSlotEl() {
    var els = {};
    function makeStub() {
      return {
        innerHTML: '', textContent: '', style: {}, hidden: false, scrollIntoView: function () {},
        offsetHeight: 0, offsetWidth: 0, firstChild: null, parentNode: null,
        // Enough of an element box for the waypoint popover's placement math.
        getBoundingClientRect: function () { return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 }; },
        classList: { add: function () {}, remove: function () {}, contains: function () { return false; }, toggle: function () {}},
        setAttribute: function () {}, getAttribute: function () { return null; }, removeAttribute: function () {},
        addEventListener: function () {}, removeEventListener: function () {}, appendChild: function () {}, removeChild: function () {},
        remove: function () {},
        querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      };
    }
    var slot = makeStub();
    slot._makeStub = makeStub;
    slot.isConnected = true;
    slot.closest = function (sel) {
      return sel === '.rail-sheet-wrapper'
        ? { classList: { contains: function (n) { return n === 'fullscreen'; } } }
        : null;
    };
    slot.querySelector = function (sel) {
      if (!els[sel]) els[sel] = makeStub();
      return els[sel];
    };
    slot._els = els;
    return slot;
  }

  var elevCalls = [];
  var awWin = loadMapPanel({
    API: {
      apiRequest: function (endpoint, method, body) {
        if (endpoint === '/providers/elevation') {
          elevCalls.push((body.coordinates || []).slice());
          return Promise.resolve({
            elevations: body.coordinates.map(function (c) { return 500 + Math.round(c[1] * 100); }),
          });
        }
        return Promise.reject(new Error('routing not stubbed'));
      },
    },
  });
  var awSlot = createElevSlotEl();
  awWin.MapPanel.mount(awSlot, { newRoute: true, routeName: 'Auto', waypoints: [] });
  awWin.MapPanel.addWaypoint(40.0, -3.0, 'A');
  awWin.MapPanel.addWaypoint(40.1, -3.1, 'B');
  awWin.MapPanel.addWaypoint(40.2, -3.2, 'C');
  awWin.MapPanel.addWaypoint(40.3, -3.3, 'D');
  awWin.MapPanel.addWaypoint(40.4, -3.4, 'E');
  await new Promise(function (r) { setTimeout(r, 60); });
  var awWps = awWin.MapPanel.getWaypoints();
  t.equal(awWps.length, 5, 'five waypoints are on the route');
  t.equal(awWps.filter(function (w) { return typeof w.elev === 'number'; }).length, 5,
    'EVERY waypoint gets a real elevation — not just the first pair (regression)');
  t.assert(awWps[4].elev > awWps[0].elev, 'elevations land in waypoint order');
  t.assert(elevCalls.length >= 2, 'a second fetch runs for waypoints added after the first resolved');
  t.assert(elevCalls.every(function (c) { return c.length < 5; }),
    'each fetch asks only for the waypoints still missing elevation (never the whole route again)');
  t.assert(/^\+\d/.test(String(awSlot._els['#mp-preview-elev'].textContent || '')),
    'ascent is recomputed from the fetched elevations (no "+~" estimate marker)');
  awWin.MapPanel.unmount();

  // A provider that answers with nulls must be asked ONCE, never spun on.
  var nullCalls = [];
  var nullWin = loadMapPanel({
    API: {
      apiRequest: function (endpoint, method, body) {
        if (endpoint === '/providers/elevation') {
          nullCalls.push((body.coordinates || []).length);
          return Promise.resolve({ elevations: body.coordinates.map(function () { return null; }) });
        }
        return Promise.reject(new Error('routing not stubbed'));
      },
    },
  });
  var nullSlot = createElevSlotEl();
  nullWin.MapPanel.mount(nullSlot, { newRoute: true, waypoints: [] });
  nullWin.MapPanel.addWaypoint(41.0, -4.0, 'A');
  nullWin.MapPanel.addWaypoint(41.1, -4.1, 'B');
  await new Promise(function (r) { setTimeout(r, 60); });
  t.equal(nullCalls.length, 1, 'an unresolvable point is asked once (backoff), not retried in a loop');
  t.equal(nullWin.MapPanel.getWaypoints()[0].elev, undefined, 'a null elevation is never fabricated');

  // The backoff is per-route state: a remount looks the points up again.
  var remountCalls = 0;
  nullWin.API.apiRequest = function (endpoint, method, body) {
    if (endpoint === '/providers/elevation') {
      remountCalls++;
      return Promise.resolve({ elevations: body.coordinates.map(function () { return 123; }) });
    }
    return Promise.reject(new Error('routing not stubbed'));
  };
  nullWin.MapPanel.unmount();
  var remountSlot = createElevSlotEl();
  nullWin.MapPanel.mount(remountSlot, { newRoute: true, waypoints: [] });
  nullWin.MapPanel.addWaypoint(41.0, -4.0, 'A');
  nullWin.MapPanel.addWaypoint(41.1, -4.1, 'B');
  await new Promise(function (r) { setTimeout(r, 60); });
  t.equal(remountCalls, 1, 'a remount clears the per-route backoff and asks again');
  t.equal(nullWin.MapPanel.getWaypoints()[1].elev, 123, 'the remounted route receives real elevations');
  nullWin.MapPanel.unmount();

  // ── 17. v2 sidebar — route stops vs POIs (behavioural) ───────────────
  // The sidebar splits ONE waypoint array into "Route stops" (sent to ORS)
  // and "POIs" (markers only). The add paths must therefore route by default,
  // a POI-category tag must sideline the stop, and the caps must count route
  // stops only. createElevSlotEl answers every selector, so the section counts
  // and the button state are readable.
  console.log('\n17. v2 sidebar — route stops vs POIs');
  function v2Harness() {
    return loadMapPanel({ API: { apiRequest: function () { return Promise.resolve({}); } } });
  }
  var v2Slot = createElevSlotEl();
  var v2Win = v2Harness();
  v2Win.MapPanel.mount(v2Slot, {
    newRoute: true, transportMode: 'walk',
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' }]
  });
  v2Win.MapPanel.addWaypoint(40.10, -3.10, 'B');
  v2Win.MapPanel.addWaypoint(40.20, -3.20, 'C');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '3',
    'plain stops are route stops — the add path stamps the neutral 📍 Location type, which still routes');
  t.equal(String(v2Slot._els['#mp-pois-count'].textContent), '0',
    'nothing is a POI until it is tagged as one');
  // Tag the middle stop as a water POI: the type picker IS the routing toggle.
  v2Win.MapPanel.getWaypoints()[1].pointType = 'water';
  v2Win.MapPanel.addWaypoint(40.30, -3.30, 'D');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '3',
    'a POI-category tag sidelines the stop (3 of 4 points route)');
  t.equal(String(v2Slot._els['#mp-pois-count'].textContent), '1',
    'the tagged stop renders in the POIs section');
  // …and setting it back to 📍 Location puts it back on the route.
  v2Win.MapPanel.getWaypoints()[1].pointType = 'location';
  v2Win.MapPanel.addWaypoint(40.40, -3.40, 'E');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '5',
    'the neutral 📍 Location type puts the stop back on the route (the toggle works both ways)');
  t.equal(String(v2Slot._els['#mp-pois-count'].textContent), '0', 'no POIs remain');
  // ── Endpoints are EXPLICIT, never positional (user request) ────────────
  // Tagging a stop at either END used to keep it on the route, because
  // membership was `idx === 0 || idx === total - 1`: the array position of a POI
  // decided the route's start/finish, and the POI was sent to the router as
  // such. The tag now decides, and the roles are derived from what is left.
  //
  // Driven through the REAL picker (menu → option click → the one write path)
  // rather than poking `wp.pointType`, so the role re-derivation it performs is
  // actually the code under test.
  function makeTypeOption(key) {
    var listeners = {};
    return {
      getAttribute: function (k) { return k === 'data-point-type-key' ? key : null; },
      addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      fire: function (t) { (listeners[t] || []).forEach(function (fn) { fn({ preventDefault: function () {}, stopPropagation: function () {} }); }); },
    };
  }
  /**
   * Pick a point type for a route stop through the REAL menu → picker → write
   * path: `editWaypointType` reads the row's wrap/popover/button, and the
   * picker's option grid is handed to the panel. Everything the panel touches
   * is a stub, but the decision path (and the role re-derivation inside the
   * write path) is the shipping one.
   */
  function pickType(win, slot, idx, key) {
    var wrap = slot.querySelector('.mp-wp-ctx-wrap[data-wp-idx="' + idx + '"]');
    var pop = slot._makeStub ? slot._makeStub() : {};
    var btn = slot._makeStub ? slot._makeStub() : {};
    wrap.querySelector = function (sel) { return sel === '.mp-wp-ctx-popover' ? pop : btn; };
    var opt = makeTypeOption(key);
    win.__pickerEls = { '.mp-wp-type-opt': [opt] };
    var opened = win.MapPanel.editWaypointType(idx);
    opt.fire('click');
    return opened;
  }
  t.equal(pickType(v2Win, v2Slot, 0, 'camp'), true,
    'the map menu opens the point-type picker on the origin row');
  var taggedWps = v2Win.MapPanel.getWaypoints();
  t.equal(taggedWps[0].pointType, 'camp', 'the picker tagged the row');
  t.equal(taggedWps[0].type, 'waypt', 'a tagged origin holds no endpoint role');
  t.equal(taggedWps[1].type, 'origin', 'the next stop takes the origin role');
  t.equal(taggedWps[taggedWps.length - 1].type, 'dest', 'and the destination is untouched by a leading POI');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '4',
    'the tagged origin is out of the route (4 of 5 points route)');
  t.equal(String(v2Slot._els['#mp-pois-count'].textContent), '1',
    'and it is listed under POIs, not silently dropped');

  // The mirror case: a POI at the END is not the destination — the real
  // destination moves back to the last stop that is still on the route.
  v2Win.MapPanel.addWaypoint(40.50, -3.50, 'F');
  var tail = v2Win.MapPanel.getWaypoints();
  t.equal(tail[tail.length - 1].type, 'dest', 'the newest stop is the destination');
  pickType(v2Win, v2Slot, tail.length - 1, 'water');
  tail = v2Win.MapPanel.getWaypoints();
  t.equal(tail[tail.length - 1].type, 'waypt', 'a tagged last stop is NOT the destination');
  t.equal(tail[tail.length - 2].type, 'dest', 'the destination is the previous stop');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '4',
    'the trailing POI is out of the route too (4 of 6 points route)');

  // Clearing the tag — the same picker's None option — puts it back on the
  // route and hands it the role its position earns (the toggle works both ways).
  pickType(v2Win, v2Slot, 0, '');
  var restored = v2Win.MapPanel.getWaypoints();
  t.equal(restored[0].type, 'origin', 'the un-tagged stop takes the origin role back');
  t.equal(restored[0].pointType, undefined, 'and carries no point type');
  t.equal(String(v2Slot._els['#mp-pois-count'].textContent), '1',
    'only the still-tagged trailing stop is a POI');

  // A POI inserted AT THE FRONT does not become the origin either, and the
  // routing order is not disturbed by it.
  var beforeInsert = v2Win.MapPanel.getWaypoints().map(function (w) { return w.name; });
  v2Win.MapPanel.insertWaypoint(0, 39.90, -3.90, 'Base camp');
  var inserted = v2Win.MapPanel.getWaypoints();
  t.equal(inserted[0].type, 'origin', 'inserting before the origin keeps the origin where it was');
  t.equal(inserted[1].type, 'waypt', 'the new middle stop is a plain stop');
  t.equal(inserted.map(function (w) { return w.name; }).slice(1).join('|'), beforeInsert.join('|'),
    'the route order is otherwise unchanged');

  // The ORS request maps only the routing waypoints — the split IS the filter,
  // and the membership test takes no position arguments any more.
  t.assert(/var coords = \[\];[\s\S]{0,400}?if \(_isRoutingWaypoint\(wps\[i\]\)\) \{[\s\S]{0,200}?coords\.push\(\[wps\[i\]\.lon, wps\[i\]\.lat\]\)/.test(mpBootSrc)
    && !/_isRoutingWaypoint\([^)]*,[^)]*\)/.test(mpBootSrc),
    'the route request skips POI waypoints (a marker never consumes a coordinate slot)');
  await new Promise(function (r) { setTimeout(r, 20); });
  v2Win.MapPanel.unmount();

  // Cap: 20 routing stops is the ceiling; POIs never count toward it.
  var capSlot = createElevSlotEl();
  var capWin = v2Harness();
  capWin.MapPanel.mount(capSlot, {
    newRoute: true, transportMode: 'walk',
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' }]
  });
  for (var cs = 1; cs <= 25; cs++) capWin.MapPanel.addWaypoint(40 + cs * 0.01, -3.00, 'S' + cs);
  t.equal(capWin.MapPanel.getWaypoints().length, 20,
    'the 20-stop ceiling holds — a 21st route stop is refused, not silently dropped');
  t.equal(capSlot._els['#mp-add-route-stop-btn'].disabled, true,
    'the Add-route-stop button reports itself disabled at the ceiling');
  var capWps = capWin.MapPanel.getWaypoints();
  for (var cp = 0; cp < 5; cp++) {
    capWps.push({ lat: 41 + cp * 0.01, lon: -3.5, name: 'POI' + cp, type: 'waypt', routing: false });
  }
  capWin.MapPanel.addWaypoint(41.90, -3.90, 'refused');
  t.equal(capWin.MapPanel.getWaypoints().length, 25,
    'POIs never count toward the routing cap (5 POIs added, the next stop still refused)');
  await new Promise(function (r) { setTimeout(r, 20); });
  capWin.MapPanel.unmount();

  // Unsaved-changes guard: assigning a point type IS a change (v12 W2). The
  // guard used to compare lat/lon/name only, so a type assignment was silently
  // discarded when the panel closed.
  var guardDialogs = [];
  var guardWin = loadMapPanel({
    globalRightInspector: {
      close: function () {}, goBack: function () {}, open: function () {}, mountPanel: function () {}
    },
    globalShowConfirmDialogV2: function (opts) { guardDialogs.push(opts); },
    addEventListener: function () {},
    removeEventListener: function () {}
  });
  var guardSlot = createSlotEl();
  guardSlot.closest = function () { return fullWrapper; };
  guardWin.MapPanel.mount(guardSlot, {
    newRoute: true, transportMode: 'walk',
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }]
  });
  guardWin.MapPanel.getWaypoints()[0].pointType = 'water';
  guardWin.globalRightInspector.close();
  t.equal(guardDialogs.length, 1,
    'assigning a point type counts as an unsaved change (the guard asks before discarding it)');
  guardWin.MapPanel.unmount();

  // The rest of the v2 mockup's contract, pinned at the source level because
  // each is a single call site rather than a behaviour with observable state.
  t.assert(/ROUTING_WAYPOINT_SOFT_CAP = 15/.test(mpBootSrc) && /ROUTING_WAYPOINT_HARD_CAP = 20/.test(mpBootSrc),
    'the routing caps are 15 soft / 20 hard');
  t.assert(/function _canAddRoutingStop\(\)[\s\S]{0,400}?panel\.map\.routingHardCap[\s\S]{0,200}?return false;[\s\S]{0,300}?panel\.map\.routingSoftCap/.test(mpBootSrc),
    'the cap helper refuses at 20 (i18n hard-cap string) and nudges once at 15');
  t.assert(/'panel\.map\.routingSoftCap': 'Many stops[^']*',/.test(i18nDict)
    && /'panel\.map\.routingHardCap': 'Maximum \{n\} route stops[^']*',/.test(i18nDict)
    && /'panel\.map\.routingSoftCap': 'Muchas paradas[^']*',/.test(i18nDict)
    && /'panel\.map\.routingHardCap': 'Máximo \{n\} paradas[^']*',/.test(i18nDict),
    'both cap strings exist in EN + ES (the {n} placeholder is interpolated)');
  t.assert(/class=\"mp-step-forecast\"[\s\S]{0,300}?data-step-forecast-lat/.test(mpBootSrc)
    && /body\.querySelectorAll\('\.mp-step-forecast'\)[\s\S]{0,400}?_openWeather\(parseFloat\(this\.getAttribute\('data-step-forecast-lat'\)\)/.test(mpBootSrc),
    'every ORS step row carries a 🌤️ forecast button wired to OpenWeather');
  t.assert(/class="mp-toggle-pois on" id="mp-toggle-pois" aria-pressed="true"/.test(mpBootSrc)
    && /_poisVisible = isNowOn;/.test(mpBootSrc)
    && /if \(!_poisVisible && !_isRoutingWaypoint\(wp\)\) continue;/.test(mpBootSrc),
    'the POIs Show/Hide chip hides exactly the non-routing markers');

  // Action-button icons are inline SVG, never emoji (user report: the delete
  // button rendered as a placeholder box). An emoji glyph comes from the
  // PLATFORM's emoji font, and where a codepoint is missing the browser draws a
  // tofu box — panel chrome must not depend on that. Asserted by SHAPE: the
  // row buttons must interpolate an ICO_* constant, and no action button may
  // carry an emoji character as its content.
  t.assert(/var ICO_WEATHER = _icoSvg\('[^']+'\),?/.test(mpBootSrc)
    && /var ICO_EDIT = _icoSvg\('[^']+'\)/.test(mpBootSrc)
    && /var ICO_TRASH = _icoSvg\('[^']+'\)/.test(mpBootSrc),
    'the panel defines its action icons as inline SVG (weather / edit / delete)');
  t.assert(/function _icoSvg\(inner, size\)[\s\S]{0,300}?stroke="currentColor"/.test(mpBootSrc),
    'the SVG icons stroke with currentColor so the button primitive drives their colour');
  t.assert(/mp-delete-btn[\s\S]{0,200}?>' \+ ICO_TRASH \+ '</.test(mpBootSrc)
    && /data-wp-idx="' \+ rIdx \+ '">' \+ ICO_EDIT \+ '<\/button>/.test(mpBootSrc),
    'the stop row buttons render the SVG icons (delete + edit)');
  t.assert(/data-weather-lat="' \+ rWp\.lat \+ '" data-weather-lon="' \+ rWp\.lon \+ '">' \+ ICO_WEATHER/.test(mpBootSrc),
    'the stop row forecast button renders the SVG icon');
  // The emoji must not come back. Scoped to the ICON-ONLY buttons
  // (.mp-icon-btn family + the two forecast chips) — text CTAs like
  // "✏️ Edit route stops" legitimately keep an emoji prefix in their label.
  t.assert(!/mp-icon-btn[^>]*>\s*(?:🌤️|✏️|🗑️)/.test(mpBootSrc)
    && !/mp-(?:poi|step)-forecast[^>]*>\s*(?:🌤️|✏️|🗑️)/.test(mpBootSrc),
    'no icon-only action button falls back to an emoji glyph');

  // ── 18. Sidebar sizing and fonts (user report: broken CSS / off-canon) ──
  console.log('\n18. Sidebar sizing, canonical buttons and font tokens');
  const stopCss = fs.readFileSync(path.join(__dirname, 'MapPanel.css'), 'utf8');
  // The row's text column is the one thing that must not give way. With
  // `min-width: 0` a long chip + three action buttons left it at literally 0px
  // at the sidebar's real 299px content width, so the destination stop rendered
  // with no visible name; measured in Chromium before/after.
  t.assert(/\.mp-stop-body \{[^}]*min-width: 96px/.test(stopCss),
    'the stop name column has a width floor (it rendered 0px wide before)');
  // The terminal role chip is GONE (user request) — from the markup, from the
  // stylesheet, and from the dictionary (its only consumer). The position-based
  // bubble is what carries the meaning now.
  t.assert(mpBootSrc.indexOf('mp-stop-role-badge') === -1,
    'no stop row renders the removed Start/End chip');
  t.assert(stopCss.indexOf('.mp-stop-role-badge') === -1,
    'the chip stylesheet is gone too (no dead rule left behind)');
  t.assert(!/'panel\.map\.endWaypoint'/.test(i18nDict),
    'the End chip key is retired from both locales (nothing else consumed it)');
  // Removing the chip returns that width to the name column, so the row's own
  // columns must still be ordered icon → body → actions.
  const rowSrc = mpBootSrc.slice(mpBootSrc.indexOf('var stopCls ='),
    mpBootSrc.indexOf('var stopCls =') + 3200);
  t.assert(rowSrc.indexOf('class="mp-stop-actions"') > rowSrc.indexOf('class="mp-stop-body"'),
    'the stop row is ordered icon → body → actions (the chip used to sit between them)');
  // Icons on the sidebar tabs, as the mockup draws them (📍 / 🏕️). The tabs
  // are generated from one helper, so the icon + label key are pinned at its
  // call sites (a literal `id="mp-tab-stops"` is built from the key).
  // SHORT labels ("Stops" / "POIs"): the full names truncate to nothing in a
  // half-width tab, so the tab has its own keys — 'panel.map.pois' must keep
  // saying "Points of interest", it is the GPX export's folder name.
  t.assert(/\+ _sidebarTabHtml\('stops', '📍', 'panel\.map\.tabStops', 'Stops'/.test(mpBootSrc)
    && /\+ _sidebarTabHtml\('pois', '🏕️', 'panel\.map\.tabPois', 'POIs'/.test(mpBootSrc),
    'both sidebar tabs carry their mockup icon and their short i18n label key');
  // The action icons are sized by the stylesheet now that they are SVG — a
  // font-size (what sized the emoji) has no effect on them.
  t.assert(/\.mp-icon-btn svg \{[^}]*width: 14px/.test(stopCss)
    && /\.mp-weather-btn svg \{[^}]*width: 15px/.test(stopCss),
    'the inline-SVG action icons are sized by CSS, not by a font shorthand');
  t.assert(!/\.mp-(?:icon|weather)-btn \{[^}]*font-size/.test(stopCss),
    'no leftover font-size sizing an icon that is no longer a font glyph');
  // Canonical buttons: the panel's own icon-button class is a hook now and must
  // not re-declare the primitive's box, or it drifts back off-canon (it shipped
  // a private 26x26 box, and the clear/chevron controls 18px and 8x10px).
  // The ✕ clear-route control retired with the footer button — Clear is now a
  // .ul-cta (danger) on the route-details page, leaving ⬇ weather / ✎ edit /
  // 🗑 delete on the rows and the chevron on the Details strip.
  t.assert((mpBootSrc.match(/class="panel-icon-btn-sm mp-(icon|details-collapse)-btn/g) || []).length >= 6,
    'row/POI actions and the Details chevron ride the canonical panel-icon-btn-sm');
  t.assert(mpSrc.indexOf('mp-clear-route-btn" aria-label') === -1,
    'no ✕ clear-route icon button remains (its action is the page CTA)');
  const iconBtnRule = (stopCss.match(/\.mp-icon-btn \{[^}]*\}/) || [''])[0];
  t.assert(iconBtnRule && !/width:|height:|border:|background:/.test(iconBtnRule),
    'the panel icon-button class declares no box of its own (the primitive owns it)');
  t.assert(/\.panel-icon-btn-sm\.danger:hover/.test(fs.readFileSync(
    path.join(__dirname, '..', 'styles', 'styles', '_panel-primitives.css'), 'utf8')),
    'the canonical small icon button has a danger variant for the delete action');
  // The font-token trap. Neither --font-body nor --font-mono is defined by any
  // stylesheet in the app, and a bare var() inside the `font` SHORTHAND is
  // invalid at computed-value time — dropping the whole shorthand, so those
  // labels fell back to the inherited 13px and the add buttons rendered 39px
  // tall instead of 26px. Every token reference needs a fallback.
  t.assert(!/font:[^;]*var\(--font-[a-z-]+\)/.test(stopCss),
    'no font shorthand passes a bare (fallback-less) font token');
  t.assert(!/font-family: var\(--font-[a-z-]+\);/.test(stopCss)
    && /var\(--font-mono, 'JetBrains Mono', monospace\)/.test(stopCss),
    'font-family token references carry the fallback the rest of the app uses');
  // The panel's own type scale must actually reach the browser: these are the
  // sizes the sidebar was silently losing.
  // (The Start/End role chip used to be the second half of this assertion; it
  // is gone with the chip, so the add-button micro-label carries the check.)
  t.assert(/\.mp-add-btn \{[^}]*font: 700 10px/.test(stopCss)
    && /\.mp-toggle-pois \{[^}]*font: 700 8px/.test(stopCss),
    'the micro-label sizes are set with a resolvable stack (Inter)');
  // Width-driven wrapping instead of silent clipping: three 44px touch targets
  // cannot share a ~116px line at phone widths, and the row's `overflow: hidden`
  // used to eat them. Measured in Chromium at 1440/1200/1000/700/420/360px — the
  // desktop row is unchanged, narrower ones grow instead of losing buttons.
  const stopRowRule = (stopCss.match(/\.mp-stop \{[^}]*\}/) || [''])[0];
  t.assert(/flex-wrap: wrap/.test(stopRowRule),
    'the stop row wraps rather than clipping its controls away');
  const actionsRule = (stopCss.match(/\.mp-stop-actions \{[^}]*\}/) || [''])[0];
  t.assert(/flex-wrap: wrap/.test(actionsRule) && /flex-shrink: 1/.test(actionsRule)
    && /margin-left: auto/.test(actionsRule),
    'the action group can shrink, wrap its own buttons, and stays right-aligned');
  // Footer CTAs on the canonical .ul-cta system (AGENTS §5.1; _buttons.css names
  // .mp-calc-route-btn among the classes it replaced). They carried no base rule
  // at all, so they rendered with the browser's default button font (Arial
  // 13.33px) and the destructive one a red gradient in an inline style.
  const footerSrc = mpBootSrc.slice(mpBootSrc.indexOf('mp-sidebar-footer'),
    mpBootSrc.indexOf('mp-sidebar-footer') + 2200);
  t.assert((footerSrc.match(/ul-cta(?:--primary|--danger|--success|--sm)?\s+mp-/g) || []).length >= 2,
    'every remaining footer CTA rides the canonical .ul-cta system');
  t.assert(/ul-cta ul-cta--danger"/.test(mpBootSrc)
    && !/style="background: linear-gradient/.test(mpBootSrc),
    'the destructive CTA uses the canonical danger modifier, not an inline gradient');
  t.assert(/\.ul-cta--danger \{/.test(fs.readFileSync(
    path.join(__dirname, '..', 'styles', 'styles', '_buttons.css'), 'utf8')),
    'the canonical button system defines the destructive variant');
  // .mp-cta-primary must stay rule-free: a base rule would be a second opinion
  // on the canonical look (only :disabled is the panel\'s own state).
  t.assert(!/\.mp-cta-primary \{/.test(stopCss) && /\.mp-cta-primary:disabled \{/.test(stopCss),
    'the panel CTA class declares no base rule (the canonical system owns the look)');
  // Anchored to a line start so it does not match the compound
  // `.mp-sidebar-footer .mp-btn-primary { ... }` sizing rule above it.
  const btnPrimaryRule = (stopCss.match(/(?:^|\n)\.mp-btn-primary \{[^}]*\}/) || [''])[0];
  t.assert(btnPrimaryRule && !/font-|background|border|color:|height:/.test(btnPrimaryRule)
    && !/margin: 0/.test(btnPrimaryRule),
    '.mp-btn-primary is a layout hook only (no private chrome, no defensive margin: 0)');
  // The footer is the one place the panel's CTAs are always full width, so it is
  // where the 44px touch target is enforced (AGENTS §5.2). `min-height`, not a
  // fixed `height`, so a taller canonical CTA is never clipped.
  t.assert(/\.mp-sidebar-footer \.mp-cta-primary,[\s\S]{0,80}?width: 100%; min-height: 44px/.test(stopCss),
    'the footer CTAs are full width at the 44px touch target');

  // ── 19. Sidebar tabs (route stops ⇄ POIs) ────────────────────────────
  // User request: the sidebar's two lists are tabs, with the POI list behind
  // the second one instead of stacked under the stop list. Driven against the
  // real panel with a listener-capturing slot stub, because the contract is
  // interactive (click / arrow keys / a re-render keeping the tab).
  console.log('\n19. Sidebar tabs — route stops ⇄ POIs');

  function createTabSlotEl() {
    var els = {};
    function makeStub() {
      var classes = {};
      var attrs = {};
      var listeners = {};
      var el = {
        innerHTML: '', textContent: '', style: {}, hidden: false, disabled: false,
        _focused: false,
        scrollIntoView: function () {},
        focus: function () { el._focused = true; },
        classList: {
          add: function (c) { classes[c] = true; },
          remove: function (c) { delete classes[c]; },
          contains: function (c) { return !!classes[c]; },
          toggle: function (c) {
            if (classes[c]) { delete classes[c]; return false; }
            classes[c] = true; return true;
          },
        },
        _classes: classes,
        _attrs: attrs,
        setAttribute: function (k, v) { attrs[k] = String(v); },
        getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; },
        removeAttribute: function (k) { delete attrs[k]; },
        addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: function () {},
        fire: function (t, ev) {
          var l = listeners[t] || [];
          // `this` is the element, exactly as the DOM invokes a listener — the
          // panel's row handlers read their target off `this` (data-poi-id).
          for (var i = 0; i < l.length; i++) l[i].call(el, ev || { preventDefault: function () {} });
        },
        appendChild: function () {},
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
      };
      return el;
    }
    var slot = makeStub();
    slot.isConnected = true;
    slot.closest = function (sel) {
      return sel === '.rail-sheet-wrapper'
        ? { classList: { contains: function (n) { return n === 'fullscreen'; } } }
        : null;
    };
    /**
     * One stub per RENDERED POI row matching `sel`, carrying the row's data-*
     * attributes and classes so _renderWaypointList's row handlers can actually
     * be driven (delete / rename are the destructive paths of the global POI
     * library, so they need real coverage rather than a source regex). Only the
     * POI selectors below are parsed; anything else keeps returning [] exactly
     * as before, so no existing assertion changes meaning.
     */
    function poiRowsFromHtml(html, sel) {
      if (!/mp-poi/.test(sel)) return [];
      var out = [];
      var tagRe = /<(?:div|button)\b[^>]*class="([^"]*)"[^>]*>/g;
      var m;
      while ((m = tagRe.exec(html))) {
        var tag = m[0];
        var el = makeStub();
        m[1].split(/\s+/).forEach(function (c) { if (c) el.classList.add(c); });
        var attrRe = /data-([\w-]+)="([^"]*)"/g;
        var a;
        while ((a = attrRe.exec(tag))) el.setAttribute('data-' + a[1], a[2]);
        if (poiRowMatches(el, sel)) out.push(el);
      }
      return out;
    }
    function poiRowMatches(el, sel) {
      var has = function (c) { return el.classList.contains(c); };
      var attr = function (n) { return el.getAttribute(n) !== null; };
      if (sel === '.mp-poi.is-global[data-poi-id]') return has('mp-poi') && has('is-global') && attr('data-poi-id');
      if (sel === '.mp-poi-rename-btn') return has('mp-poi-rename-btn');
      if (sel === '.mp-poi-delete-btn') return has('mp-poi-delete-btn');
      if (sel === '.mp-poi-name[data-poi-id]') return has('mp-poi-name') && attr('data-poi-id');
      if (sel === '.mp-poi:not(.is-global)') return has('mp-poi') && !has('is-global');
      return false;
    }
    function withRows(stub) {
      var rows = stub.querySelectorAll;
      var one = stub.querySelector;
      // Rows are MEMOIZED per rendered HTML: _renderWaypointList wires its
      // listeners onto the elements it queries, so a later query that returned
      // fresh stubs would hand the test an instance with no handlers (and the
      // assertions would pass against a dead row). The cache is dropped the
      // moment the markup changes, so a re-render re-parses.
      // Invalidation is keyed on the innerHTML ASSIGNMENT, not on its value:
      // two renders that produce identical markup are two renders, and the real
      // DOM hands out fresh nodes for each — so the test must query the latest
      // ones (and a listener registered twice on a surviving stub would fire
      // twice, which is a harness artifact rather than product behaviour).
      var cache = {};
      var html = '';
      Object.defineProperty(stub, 'innerHTML', {
        configurable: true,
        get: function () { return html; },
        set: function (v) { html = String(v); cache = {}; },
      });
      function parsed(el, sel) {
        if (!cache[sel]) cache[sel] = poiRowsFromHtml(html, sel);
        return cache[sel];
      }
      stub.querySelectorAll = function (sel) {
        var p = parsed(this, sel);
        return p.length ? p : rows.call(this, sel);
      };
      // The rename action resolves its own row by id (single-element lookup).
      stub.querySelector = function (sel) {
        var m = /^\.mp-poi-name\[data-poi-id="(.+)"\]$/.exec(sel);
        if (m) {
          var hits = parsed(this, '.mp-poi-name[data-poi-id]')
            .filter(function (el) { return el.getAttribute('data-poi-id') === m[1]; });
          return hits.length ? hits[0] : null;
        }
        return one.call(this, sel);
      };
      return stub;
    }
    slot.querySelector = function (sel) {
      if (!els[sel]) els[sel] = withRows(makeStub());
      return els[sel];
    };
    slot._els = els;
    return slot;
  }

  /** The markup slice owned by #<id> — a balanced <div> scan from its opening
   *  tag, so a nested element can be attributed to the view that contains it
   *  (the two sidebar views are siblings, and which one holds a control is a
   *  real contract: opening the page hides its wrapper wholesale). */
  function divSlice(html, id) {
    var at = html.indexOf('id="' + id + '"');
    if (at === -1) return null;
    var start = html.lastIndexOf('<', at);
    var re = /<div\b|<\/div>/g;
    re.lastIndex = start;
    var depth = 0;
    var m;
    while ((m = re.exec(html))) {
      if (m[0] === '</div>') {
        depth--;
        if (depth === 0) return html.slice(start, m.index);
      } else {
        depth++;
      }
    }
    return null;
  }

  /** Is #mp-tabpanel-<key> rendered with the hidden attribute? */
  function tabPanelIsHidden(html, key) {
    var at = html.indexOf('id="mp-tabpanel-' + key + '"');
    if (at === -1) return null;
    var open = html.lastIndexOf('<', at);
    var tag = html.slice(open, html.indexOf('>', at));
    return /\shidden(\s|>|$)/.test(tag);
  }

  var tabWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  var tabSlot = createTabSlotEl();
  tabWin.MapPanel.mount(tabSlot, { newRoute: true, waypoints: [] });
  var tabStops = tabSlot._els['#mp-tab-stops'];
  var tabPois = tabSlot._els['#mp-tab-pois'];
  t.assert(!!tabStops && !!tabPois, 'the full view renders a tab button per sidebar list');
  t.assert(tabSlot.innerHTML.indexOf('id="mp-poi-list"') !== -1,
    'the POI list markup lives in the tab panels (its id is unchanged for the renderer)');
  // Initial state is rendered, not wired: the panel that is not selected ships
  // with [hidden] and its tab with tabindex="-1".
  t.equal(tabPanelIsHidden(tabSlot.innerHTML, 'stops'), false, 'route stops is the default tab');
  t.equal(tabPanelIsHidden(tabSlot.innerHTML, 'pois'), true, 'the POIs panel starts hidden');
  t.assert(/class="mp-tab active" id="mp-tab-stops"[^>]*aria-selected="true"/.test(tabSlot.innerHTML),
    '...and its tab is the selected one');
  t.assert(/id="mp-tab-stops" role="tab"[^>]*aria-controls="mp-tabpanel-stops"/.test(tabSlot.innerHTML)
    && /id="mp-tab-pois" role="tab"[^>]*aria-controls="mp-tabpanel-pois"/.test(tabSlot.innerHTML),
    'every tab names the panel it controls (aria-controls)');
  t.assert(/id="mp-tab-pois" role="tab"[^>]*tabindex="-1"/.test(tabSlot.innerHTML),
    'roving tabindex: the unselected tab is not a tab stop (reached with ←/→)');

  tabPois.fire('click');
  var panelStops = tabSlot._els['#mp-tabpanel-stops'];
  var panelPois = tabSlot._els['#mp-tabpanel-pois'];
  t.equal(panelPois.hidden, false, 'clicking the POIs tab reveals the POIs panel');
  t.equal(panelStops.hidden, true, '...and hides the route stops panel');
  t.equal(tabPois.getAttribute('aria-selected'), 'true', '...selecting the POIs tab');
  t.equal(tabStops.getAttribute('aria-selected'), 'false', '...and deselecting the other');
  t.equal(tabPois.getAttribute('tabindex'), '0', '...which becomes the tab stop');
  t.equal(tabStops.getAttribute('tabindex'), '-1', '...while the other leaves the tab order');

  // Keyboard: ←/→ swap tabs (and move focus), Home/End name the ends.
  tabPois.fire('keydown', { key: 'ArrowLeft', preventDefault: function () {} });
  t.equal(panelStops.hidden, false, 'ArrowLeft walks back to the route stops tab');
  t.assert(tabStops._focused === true, '...and focuses the tab it activated');
  tabStops.fire('keydown', { key: 'End', preventDefault: function () {} });
  t.equal(panelPois.hidden, false, 'End jumps to the last tab');
  tabPois.fire('keydown', { key: 'Home', preventDefault: function () {} });
  t.equal(panelStops.hidden, false, 'Home jumps to the first tab');

  // A re-render must not bounce the user back to Route stops: the tab is
  // module state, not DOM state (adding a waypoint re-renders the sidebar).
  tabPois.fire('click');
  tabWin.MapPanel.refresh(tabSlot, { newRoute: true, waypoints: [] });
  t.assert(/class="mp-tab active" id="mp-tab-pois"/.test(tabSlot.innerHTML),
    'a sidebar re-render keeps the POIs tab selected');
  t.assert(/id="mp-tabpanel-pois" role="tabpanel" aria-labelledby="mp-tab-pois">/.test(tabSlot.innerHTML)
    && !/id="mp-tabpanel-pois"[^>]*hidden/.test(tabSlot.innerHTML),
    '...and renders its panel un-hidden');
  t.assert(/id="mp-tabpanel-stops"[^>]*hidden/.test(tabSlot.innerHTML),
    '...with the route stops panel hidden');
  tabWin.MapPanel.unmount();

  // The retired per-list collapse machinery must be gone from BOTH sides — the
  // tabs replaced it, and a leftover rule/handler is dead chrome.
  t.assert(mpBootSrc.indexOf('_toggleSection') === -1 && mpBootSrc.indexOf('mp-route-stops-head') === -1
    && mpBootSrc.indexOf('mp-section-head') === -1,
    'no collapse handler or section-head markup remains in the sidebar');
  // Assert on the RULES, not the prose: the comments above deliberately name
  // the retired classes, so the stylesheet is stripped of comments first.
  const stopCssRules = stopCss.replace(/\/\*[\s\S]*?\*\//g, '');
  t.assert(!/\.mp-section\s*\{/.test(stopCssRules) && !/\.mp-section-head/.test(stopCssRules)
    && !/\.mp-section-body/.test(stopCssRules) && !/\.mp-section-count/.test(stopCssRules)
    && !/\.mp-chevron/.test(stopCssRules),
    'no dead .mp-section / .mp-chevron rules remain once the tabs own the show/hide');
  // The tab strip is a tablist, and the tab's count chip is what tells the user
  // the other list has rows in it.
  t.assert(/class="mp-tabs" role="tablist"/.test(mpBootSrc),
    'the sidebar tab strip is a role="tablist"');
  t.assert(mpBootSrc.indexOf('mp-section-count') === -1,
    'no section-count chip is left in the sidebar markup (the tab badge replaced it)');
  t.assert(/\.mp-tab-count \{/.test(stopCss) && /\.mp-tab-count\.is-poi \{/.test(stopCss),
    'the count chip moved to .mp-tab-count, keeping its is-routing / is-poi colours');
  t.assert(/\.mp-tabpanel\[hidden\] \{ display: none; \}/.test(stopCss),
    'the hidden tab panel is explicitly display:none (a flex container would keep painting)');
  // The ≤560px block is matched by CONTENT, not by offset: MapPanel.css has
  // more than one `@media (max-width: 560px)` block (the rail-sheet header
  // tweak is earlier in the file), so a positional regex lands on the wrong one.
  const phoneBlocks = stopCss.split('@media').filter(function (b) {
    return b.indexOf('(max-width: 560px)') !== -1;
  });
  t.assert(/\.mp-tab \{[^}]*min-height: 36px/.test(stopCss)
    && phoneBlocks.some(function (b) { return /\.mp-tab \{ min-height: 44px/.test(b); }),
    'the tab clears the 44px touch target (36px box + strip padding, a full 44px on phones)');
  t.assert(/\.mp-tabs \{[^}]*flex-wrap: wrap/.test(stopCss)
    && /\.mp-tab \{[^}]*flex: 1 1 120px/.test(stopCss),
    'the tab strip wraps rather than squeezing a tab below its icon + count');
  // An empty POI TAB must explain itself. The empty state used to require a
  // completely empty route, so a route full of stops (the common case) opened
  // onto a blank second tab.
  t.assert(/if \(!globalPois\.length && !poiWps\.length\) \{[\s\S]{0,200}?panel\.map\.noPois/.test(mpBootSrc),
    'the POIs tab renders its empty state only when BOTH kinds of row are absent');
  t.assert(/'panel\.map\.sidebarTabs': 'Map lists',/.test(i18nDict)
    && /'panel\.map\.sidebarTabs': 'Listas del mapa',/.test(i18nDict)
    && /'panel\.map\.tabStops': 'Stops',/.test(i18nDict)
    && /'panel\.map\.tabStops': 'Paradas',/.test(i18nDict)
    && /'panel\.map\.tabPois': 'POIs',/.test(i18nDict)
    && /'panel\.map\.tabPois': 'Puntos',/.test(i18nDict)
    && /'panel\.map\.mapMarkers': 'Map markers',/.test(i18nDict)
    && /'panel\.map\.mapMarkers': 'Marcadores en el mapa',/.test(i18nDict),
    'the tablist label, both tab labels and the map-markers row label exist in EN + ES');

  // ── 20. Calculated-route details PAGE ────────────────────────────────
  // User request: the turn-by-turn list is a full-height page inside the
  // sidebar, reached by a "See route details" link; a back arrow returns, and
  // Clear route lives ON the page behind a confirmation.
  console.log('\n20. Calculated-route details page (link → page → back)');

  /** An ORS-shaped routeFeature with `n` steps + matching geometry. */
  function routeWithSteps(n) {
    var steps = [];
    var coords = [];
    for (var i = 0; i < n; i++) {
      steps.push({ instruction: 'Step ' + (i + 1), distance: 100 * (i + 1), type: 6, way_points: [i, i + 1] });
    }
    for (var c = 0; c <= n; c++) coords.push([-3.0 - c * 0.001, 40.0 + c * 0.001]);
    return { geometry: { coordinates: coords }, properties: { segments: [{ steps: steps }] } };
  }

  var pageDialogs = [];
  var pageToasts = [];
  var pageWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowConfirmDialogV2: function (opts) { pageDialogs.push(opts); },
    globalShowToast: function (msg, type) { pageToasts.push(msg); }
  });
  var pageSlot = createTabSlotEl();
  pageWin.MapPanel.mount(pageSlot, {
    readOnly: true,
    routeFeature: routeWithSteps(12),
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.012, lon: -3.012, name: 'End', type: 'dest' }
    ]
  });

  var pageLink = pageSlot._els['#mp-route-details-link'];
  var pageEl = pageSlot._els['#mp-route-details-page'];
  var pageBack = pageSlot._els['#mp-route-details-back'];
  var pageBody = pageSlot._els['#mp-route-details-body'];
  var pageNormal = pageSlot._els['#mp-sidebar-normal'];
  var pageFooter = pageSlot._els['#mp-sidebar-footer'];
  t.assert(!!pageLink && !!pageEl && !!pageBack && !!pageBody,
    'the sidebar renders the details link, the page, its back arrow and the step body');
  t.equal(pageLink.hidden, false, 'a calculated route with steps shows the "See route details" link');
  t.equal(pageEl.hidden, true, 'the page stays closed until the link is used');
  var stepCount = (String(pageBody.innerHTML).match(/class="mp-route-step[ "]/g) || []).length;
  t.equal(stepCount, 12, 'EVERY step is rendered on the page (no 8-step sidebar cap)');
  t.assert(String(pageBody.innerHTML).indexOf('more steps') === -1,
    'no "+N more steps" truncation row is left on the full-height page');

  // Markup contract: the link belongs to the NORMAL view, so opening the page
  // takes it off screen with its wrapper (it is not a second control on the
  // page) — and it must not sit inside the page slice.
  var normalSlice = divSlice(String(pageSlot.innerHTML), 'mp-sidebar-normal');
  var pageSlice = divSlice(String(pageSlot.innerHTML), 'mp-route-details-page');
  t.assert(typeof normalSlice === 'string' && typeof pageSlice === 'string',
    'both sidebar views are balanced, addressable markup slices');
  t.assert(normalSlice.indexOf('id="mp-route-details-link"') !== -1
    && normalSlice.indexOf('id="mp-route-details-page"') === -1
    && pageSlice.indexOf('id="mp-route-details-link"') === -1,
    'the "See route details" link is part of the normal view the page replaced (not a control on the page)');

  pageLink.fire('click');
  t.equal(pageEl.hidden, false, 'the link opens the page');
  t.equal(pageNormal.hidden, true, '...the normal sidebar view (search + tabs, link included) steps aside');
  t.equal(pageFooter.hidden, true, '...and so does the sidebar footer, so the page owns the column');
  t.assert(pageBack._focused === true, 'focus moves into the page (the back arrow)');

  pageBack.fire('click');
  t.equal(pageEl.hidden, true, 'the back arrow closes the page');
  t.equal(pageNormal.hidden, false, '...restoring the normal view');
  t.equal(pageFooter.hidden, false, '...and the sidebar footer');
  t.assert(pageLink._focused === true, '...and focus returns to the link that opened it');

  pageLink.fire('click');
  pageEl.fire('keydown', { key: 'Escape', preventDefault: function () {} });
  t.equal(pageEl.hidden, true, 'Escape is a second way back out of the page');

  // The reader mount above is read-only, and Clear route is an EDITING action:
  // its page deliberately ships no destructive CTA at all.
  t.assert(String(pageSlot.innerHTML).indexOf('id="mp-clear-route-btn"') === -1,
    'a read-only viewer\'s page carries no Clear route CTA');

  // ── Clear route (editable mount — the CTA only exists there) ──
  // Confirmation first, then removal + return to the sidebar.
  var clearWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowConfirmDialogV2: function (opts) { pageDialogs.push(opts); },
    globalShowToast: function (msg) { pageToasts.push(msg); }
  });
  var clearSlot = createTabSlotEl();
  clearWin.MapPanel.mount(clearSlot, {
    routeId: 'r-clear', routeName: 'Clear me', transportMode: 'walk',
    routeFeature: routeWithSteps(4),
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.012, lon: -3.012, name: 'End', type: 'dest' }
    ]
  });
  var clearLink = clearSlot._els['#mp-route-details-link'];
  var clearPage = clearSlot._els['#mp-route-details-page'];
  var clearNormal = clearSlot._els['#mp-sidebar-normal'];
  var clearFooter = clearSlot._els['#mp-sidebar-footer'];
  var clearBody = clearSlot._els['#mp-route-details-body'];
  var clearBtn = clearSlot._els['#mp-clear-route-btn'];
  t.assert(!!clearBtn, 'an editable route renders the Clear CTA on the page');
  t.equal(clearLink.hidden, false, '...and the link that reaches the page');
  clearLink.fire('click');
  t.equal(clearPage.hidden, false, '...which opens the page');
  t.equal(clearNormal.hidden, true, '...hiding the normal view and the footer');
  t.equal(clearFooter.hidden, true, '...so the page owns the column');

  clearBtn.fire('click');
  t.equal(pageDialogs.length, 1, 'Clear route asks for confirmation before removing anything');
  var clearDialog = pageDialogs[0] || {};
  t.equal(clearDialog.type, 'danger', '...with a danger-typed dialog');
  t.equal(typeof clearDialog.onConfirm, 'function', '...and a confirm handler');
  t.equal(clearPage.hidden, false, 'the route is untouched until the user confirms');
  clearDialog.onConfirm();
  t.equal(clearPage.hidden, true, 'confirming removes the route and leaves the page');
  t.equal(clearNormal.hidden, false, '...landing back on the normal sidebar view');
  t.equal(clearFooter.hidden, false, '...with the sidebar footer back');
  t.equal(clearLink.hidden, true, '...with the "See route details" link gone (no route)');
  t.equal(String(clearBody.innerHTML), '', '...and the step list emptied');
  t.assert(pageToasts.indexOf('Route cleared') !== -1,
    '...announcing that the route was cleared');
  clearWin.MapPanel.unmount();

  // A route whose ORS response carried geometry but no steps has nothing to
  // show: no link, so there is no way to reach an empty page.
  var noStepWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  var noStepSlot = createTabSlotEl();
  noStepWin.MapPanel.mount(noStepSlot, {
    readOnly: true,
    routeFeature: { geometry: { coordinates: [[-3.0, 40.0], [-3.01, 40.01]] }, properties: { segments: [] } },
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.01, lon: -3.01, name: 'End', type: 'dest' }
    ]
  });
  t.equal(noStepSlot._els['#mp-route-details-link'].hidden, true,
    'a route with no steps shows no details link (never an empty page)');
  t.equal(noStepSlot._els['#mp-route-details-page'].hidden, true, '...and no page');
  noStepWin.MapPanel.unmount();
  pageWin.MapPanel.unmount();

  // The page and the link are the panel's own markup + stylesheet contract.
  t.assert(/class="mp-route-page" id="mp-route-details-page"[^>]*role="region"/.test(mpBootSrc)
    && /id="mp-route-details-back"/.test(mpBootSrc),
    'the page is a labelled region with its own back-arrow control');
  t.assert(/\.mp-route-page-body \{[^}]*overflow-y: auto/.test(stopCss)
    && /\.mp-route-page \{[^}]*flex: 1; min-height: 0/.test(stopCss),
    'the page fills the sidebar and only its step list scrolls');
  // Every element the page-view swap sets `hidden` on needs an explicit
  // display:none: .mp-sidebar-footer is `display: flex`, which beats the UA
  // [hidden] rule — without it the footer kept painting under the page and
  // squeezed it to the steps' content height instead of the full column.
  t.assert(/\.mp-sidebar-normal\[hidden\] \{ display: none; \}/.test(stopCss)
    && /\.mp-route-page\[hidden\] \{ display: none; \}/.test(stopCss)
    && /\.mp-sidebar-footer\[hidden\] \{ display: none; \}/.test(stopCss),
    'every view the page-view swap hides declares display:none (flex display beats [hidden])');
  t.assert(/\.mp-route-page-foot \.ul-cta \{ width: 100%; min-height: 44px; \}/.test(stopCss),
    'the page\'s Clear CTA is full width at the 44px touch target');
  // Comments are stripped first: they deliberately NAME the retired classes.
  // `.mp-route-details-mode` survives (the page head's mode chip), hence the
  // lookahead — the retired rules are the bare class and its -header/-body/…
  // descendants.
  var stopCssLive = stopCss.replace(/\/\*[\s\S]*?\*\//g, '');
  t.assert(!/\.mp-route-details(?![\w-])/.test(stopCssLive)
    && !/\.mp-route-details-(header|chevron|body)/.test(stopCssLive)
    && !/\.mp-clear-route-btn/.test(stopCssLive)
    && !/\.mp-section-title/.test(stopCssLive),
    'the collapsed-block + ✕ + section-title rules retired with the page');
  t.assert(/'panel\.map\.backToSidebar': 'Back to sidebar',/.test(i18nDict)
    && /'panel\.map\.backToSidebar': 'Volver a la barra lateral',/.test(i18nDict)
    && /'panel\.map\.clearRouteConfirmTitle': 'Remove calculated route\?',/.test(i18nDict)
    && /'panel\.map\.clearRouteConfirmTitle': '¿Eliminar la ruta calculada\?',/.test(i18nDict)
    && /'panel\.map\.clearRouteConfirmMsg': '[^']+',/.test(i18nDict)
    && /'panel\.map\.clearRouteConfirm': 'Remove route',/.test(i18nDict),
    'the page + confirmation strings exist in EN + ES');

  console.log('\n21. Arm the Add POI button from the same map-tap draft as Add route stop');

  // One pending draft drives BOTH list buttons, so a map tap taken while the
  // POIs tab is showing lights up the button the user can actually see (the
  // stop button is on the hidden Stops tab) with the selected coordinates.
  var draftToasts = [];
  var draftStore = makeFakePoiStore();
  var draftWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function (msg, type) { draftToasts.push(msg + '|' + type); },
    __poiStoreFactory: function () { return draftStore; }
  });
  var draftSlot = createTabSlotEl();
  draftWin.MapPanel.mount(draftSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' }
    ]
  });
  var stopAddBtn = draftSlot._els['#mp-add-route-stop-btn'];
  var poiAddBtn = draftSlot._els['#mp-add-poi-btn'];
  t.assert(!!stopAddBtn && !!poiAddBtn, 'both list buttons are wired on the sidebar');
  t.assert(!stopAddBtn._classes.active && !poiAddBtn._classes.active,
    'neither list button is armed before a map tap');
  t.equal(poiAddBtn.textContent, '＋ Add POI', '...the Add POI button sits in its idle label');

  draftWin.MapPanel.setPendingWaypoint(40.0234, -3.0456);
  t.assert(stopAddBtn._classes.active && poiAddBtn._classes.active,
    'ONE map tap arms BOTH list buttons (whichever tab is on screen shows the armed state)');
  t.assert(/Add POI \(40\.023, -3\.046\)/.test(String(poiAddBtn.innerHTML))
    && /Add Selected \(40\.023, -3\.046\)/.test(String(stopAddBtn.innerHTML)),
    'both buttons show the SELECTED coordinates, not a generic label');
  t.assert(draftToasts.some(function (s) { return /40\.0234/.test(s); }),
    'and the tap still announces the picked coordinates');

  // Committing from the POI button saves the place in the GLOBAL library. The
  // ROUTE is deliberately untouched: a POI used to be a routing:false waypoint
  // spliced in front of the destination, which meant discarding the route threw
  // the user's camps and water sources away with it (user request).
  poiAddBtn.fire('click');
  var drafted = draftWin.MapPanel.getWaypoints();
  t.equal(draftStore.calls.add.length, 1,
    'clicking the armed Add POI button saves the drafted point to the POI library');
  // Guarded reads: a regression must REPORT here, not crash the whole suite on
  // the first undefined property (the assertions below are the point of it).
  var addedPoi = draftStore.calls.add[0] || {};
  t.equal(addedPoi.lat, 40.0234, '...at the latitude the map tap selected');
  t.equal(addedPoi.lon, -3.0456, '...and the longitude');
  t.equal(addedPoi.name, 'POI 1', '...under a readable default name');
  t.assert(addedPoi.pointType === undefined,
    '...with no invented point type (the button does not know what the marker IS)');
  t.equal(drafted.length, 2, 'the route itself is untouched (a POI is not a waypoint)');
  t.equal(String(drafted[0].name), 'Start', '...the origin keeps its slot');
  t.equal(String(drafted[1].name), 'End', '...and the destination is still the last waypoint');
  t.assert(draftSlot._els['#mp-poi-list'].innerHTML.indexOf('data-poi-lat="40.0234"') !== -1,
    '...the saved POI is listed in the POIs tab');
  t.assert(draftSlot._els['#mp-route-stops'].innerHTML.indexOf('POI 1') === -1,
    '...and the Stops list does not carry it');
  t.assert(!poiAddBtn._classes.active && !stopAddBtn._classes.active,
    'the armed state clears from BOTH buttons once the draft is committed');
  t.equal(poiAddBtn.textContent, '＋ Add POI', '...and the POI button returns to its idle label');
  t.equal(draftSlot._els['#mp-tabpanel-pois'].hidden, false,
    'the commit reveals the POIs tab the new marker landed on');
  t.equal(draftSlot._els['#mp-tabpanel-stops'].hidden, true, '...and hides the stops tab');
  t.equal(draftSlot._els['#mp-pois-count'].textContent, '1',
    '...and the tab count includes it');

  // A second tap re-arms from the new coordinates (the label is not sticky).
  draftWin.MapPanel.setPendingWaypoint(41.5, -4.25);
  t.assert(/Add POI \(41\.500, -4\.250\)/.test(String(poiAddBtn.innerHTML)),
    'a later tap re-arms the button with the NEW coordinates');
  draftWin.MapPanel.addWaypoint(42.0, -5.0, 'From menu');
  t.assert(!poiAddBtn._classes.active,
    'a waypoint added by path (map context menu / import) drops the draft and disarms the button');

  // Read-only viewers never draft (their sidebar is a companion to the map),
  // so neither button can arm there.
  var roStore = makeFakePoiStore([{ id: 'ro-1', name: 'Saved camp', lat: 41.1, lon: -4.1 }]);
  var roWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    __poiStoreFactory: function () { return roStore; }
  });
  var roSlot = createTabSlotEl();
  roWin.MapPanel.mount(roSlot, {
    readOnly: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' }
    ]
  });
  roWin.MapPanel.setPendingWaypoint(40.0234, -3.0456);
  t.assert(!roSlot.querySelector('#mp-add-poi-btn')._classes.active
    && !roSlot.querySelector('#mp-add-route-stop-btn')._classes.active,
    'a read-only viewer arms neither button');
  t.assert(/setPendingWaypoint: function \(lat, lon\) \{[\s\S]{0,400}?_readOnlyMode \|\| _panelState\.view === 'condensed'\) return;/.test(mpBootSrc),
    '...because a read-only viewer never drafts at all (guarded in setPendingWaypoint)');
  // A viewer renders the route it was handed and nothing else: it neither reads
  // nor subscribes to the account's library (no `hydrate` call, no snapshot).
  t.equal(roStore.calls.refresh, 0, 'a read-only viewer never attaches the POI library');
  roWin.MapPanel.unmount();
  draftWin.MapPanel.unmount();

  console.log('\n22. Global POI library — durable, id-keyed, independent of the route');

  // THE user scenario: a route with saved POIs, then discard it and start a new
  // one — the POIs are still there, at their coordinates, because they belong
  // to the account and live in the store, not in route.waypoints.
  var libStore = makeFakePoiStore([
    { id: 'p-1', name: 'Water cache', lat: 40.3, lon: -3.3, pointType: 'water' },
    { id: 'p-2', name: 'Camp', lat: 40.4, lon: -3.4 }
  ]);
  var libFlies = [];
  var libWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function () {},
    __poiStoreFactory: function () { return libStore; }
  });
  // A minimal map instance: enough to observe where a row tap flies to (the
  // marker groups need window.L, which is absent here, so they stay off).
  libWin.mapLeaflet.mapInstance = { flyTo: function (ll, z) { libFlies.push([ll[0], ll[1], z]); } };
  var libSlot = createTabSlotEl();
  libWin.MapPanel.mount(libSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' }
    ]
  });
  t.equal(libStore.calls.refresh, 1, 'an editable mount syncs the library with the server');
  t.equal(libSlot._els['#mp-pois-count'].textContent, '2', '...and lists the saved POIs');
  t.assert(libSlot._els['#mp-poi-list'].innerHTML.indexOf('Water cache') !== -1,
    '...all of them');
  t.assert(/data-poi-id="p-1"/.test(libSlot._els['#mp-poi-list'].innerHTML)
    && !/data-wp-idx/.test(libSlot._els['#mp-poi-list'].innerHTML),
    '...addressed by STORE ID, never by a route index');
  t.equal(libSlot._els['#mp-route-stops-count'].textContent, '2',
    'the route\u2019s own stops are counted separately from the library');

  // A POI added on this route must not be a route stop either.
  libWin.MapPanel.setPendingWaypoint(40.75, -3.75);
  libSlot._els['#mp-add-poi-btn'].fire('click');
  t.equal(libSlot._els['#mp-route-stops-count'].textContent, '2',
    'a POI never joins the routing stops');
  t.equal(libSlot._els['#mp-pois-count'].textContent, '3', '...it counts in the POIs tab');

  // Discard the route and start a NEW one: the library survives untouched.
  libWin.MapPanel.mount(libSlot, { newRoute: true, waypoints: [] });
  t.equal(libWin.MapPanel.getWaypoints().length, 0, 'New Route clears the route\u2019s waypoints');
  t.equal(libSlot._els['#mp-pois-count'].textContent, '3',
    '...and the saved POIs are STILL there (the whole point)');
  t.assert(libSlot._els['#mp-poi-list'].innerHTML.indexOf('Water cache') !== -1
    && libSlot._els['#mp-poi-list'].innerHTML.indexOf('data-poi-lat="40.75"') !== -1,
    '...every one of them, at its own coordinates');
  t.equal(libStore.calls.remove.length, 0, '...and nothing was deleted along the way');

  // The row actions are id-keyed: rename and delete go through the store, so
  // they persist for every future route rather than editing this route's copy.
  var libRows = libSlot._els['#mp-poi-list'].querySelectorAll('.mp-poi.is-global[data-poi-id]');
  t.equal(libRows.length, 3, 'every library row renders with its store id');
  var renameBtns = libSlot._els['#mp-poi-list'].querySelectorAll('.mp-poi-rename-btn');
  t.equal(renameBtns.length, 3, '...and a rename control');

  var stubEvent = { stopPropagation: function () {}, preventDefault: function () {} };
  // Tapping a library row flies to THAT poi — read off the row's own id and
  // coordinates, which is what lets the rows work with no route index to point at.
  if (libRows[0]) libRows[0].fire('click', stubEvent);
  t.deepEqual(libFlies, [[40.3, -3.3, 15]], 'a row tap flies the map to that saved poi');

  // Renaming a saved POI must PERSIST: the commit goes through the store, not
  // into a route copy, or the new name would be lost with the next route.
  if (renameBtns[0]) renameBtns[0].fire('click', stubEvent);
  var created = libWin.__createdEls || [];
  var renameInput = created[created.length - 1];
  t.equal(renameInput && renameInput.className, 'mp-wp-name-input',
    'the rename control opens an inline input on the row');
  if (renameInput) {
    renameInput.value = 'Spring — dry in August';
    renameInput.fire('keydown', { key: 'Enter', preventDefault: function () {} });
  }
  t.deepEqual(libStore.calls.update, [['p-1', { name: 'Spring — dry in August' }]],
    'committing the rename writes the new name through the store');

  var deleteBtns = libSlot._els['#mp-poi-list'].querySelectorAll('.mp-poi-delete-btn');
  if (deleteBtns[1]) deleteBtns[1].fire('click', stubEvent);
  t.deepEqual(libStore.calls.remove, ['p-2'],
    'the row\u2019s delete removes THAT poi from the library (by id)');
  t.equal(libSlot._els['#mp-pois-count'].textContent, '2',
    '...and the list follows the store snapshot');

  // The map context menu addresses a POI with the sentinel, so MapView\u2019s
  // existing dispatch (removeWaypoint / clearWaypointType) reaches the library
  // without a second bridge or a parallel handler in MapView.
  t.assert(/var POI_CTX_SENTINEL = -1;/.test(mpBootSrc)
    && /removeWaypoint: function \(idx\) \{\s*\n\s*if \(idx === POI_CTX_SENTINEL && _ctxPoiId\) \{ _removeGlobalPoi\(_ctxPoiId\); return; \}/.test(mpBootSrc)
    && /clearWaypointType: function \(idx\) \{[\s\S]{0,200}?if \(idx === POI_CTX_SENTINEL && _ctxPoiId\)/.test(mpBootSrc)
    && /editWaypointType: function \(idx\) \{[\s\S]{0,200}?return _editPoiType\(_ctxPoiId\)/.test(mpBootSrc),
    'the map menu\u2019s three actions route to the POI library when the target is a POI');
  t.assert(/_ctxPoiId = id;\s*\n\s*window\._mpCtxWpIdx = POI_CTX_SENTINEL;/.test(mpBootSrc)
    && /_ctxPoiId = null;\s*\n\s*window\._mpCtxWpIdx = w;/.test(mpBootSrc),
    'opening either menu re-points the target (whichever was opened last wins)');

  // A POI is drawn from its own marker group: the route\u2019s rebuilds on every
  // route change, and the library must survive that (registered in
  // js/components/map-leaflet/overlay-ownership.mjs, reset 'route').
  t.assert(/function _renderPoiMarkers\(\)[\s\S]{0,400}?mi\._mpPoiGroup = null/.test(mpBootSrc)
    && /marker\._mpPoiId = poi\.id;/.test(mpBootSrc)
    && /group\.addTo\(mi\);[\s\S]{0,120}?mi\._mpPoiGroup = group;/.test(mpBootSrc),
    'the library renders into its own marker group, keyed by POI id');
  t.assert(/'_mpPoiGroup'/.test(overlaySrc) && /reset: 'route'/.test(overlaySrc),
    'that group is declared in the shared-map ownership registry (blocking gate)');
  t.assert(/_renderWaypointMarkers\(\);\s*\n\s*\/\/ …and the global POI pins/.test(mpBootSrc),
    'the pins are re-drawn after the route teardown that clears them');

  libWin.MapPanel.unmount();

  // Markup + stylesheet + copy contract for the armed POI state.
  t.assert(/typeof _pendingWaypoint\.lat === 'number'\) \{\r?\n\s+poiBtn\.classList\.add\('active'\)/.test(mpBootSrc),
    'the armed POI state comes from the same pending-draft check as the stop button');
  t.assert(/_t\('panel\.map\.addSelectedPoi'/.test(mpBootSrc),
    'the armed label is resolved through the flat i18n dict, not hardcoded copy');
  t.assert(/\.mp-add-btn\.poi-add\.active \{[^}]*color: var\(--violet/.test(stopCss),
    'the armed POI button keeps its violet identity (it must read as the POI list, not the stops list)');
  t.assert(/'panel\.map\.addSelectedPoi': 'Add POI',/.test(i18nDict)
    && /'panel\.map\.addSelectedPoi': 'Añadir punto de interés',/.test(i18nDict),
    'the armed POI label exists in EN + ES');
  // The pending pin's hint must name the buttons that exist: it used to say
  // '"＋ Add Waypoint"', a label no button has carried since the Stops/POIs
  // split, which sent the user looking for a control that is not there.
  t.assert(!/Add Waypoint" to commit/.test(mpBootSrc)
    && /bindTooltip\(_t\('panel\.map\.pendingCommitHint'/.test(mpBootSrc)
    && /'panel\.map\.pendingCommitHint': 'Tap Add Selected or Add POI in the sidebar',/.test(i18nDict)
    && /'panel\.map\.pendingCommitHint': 'Toca Añadir seleccionado o Añadir punto de interés en la barra lateral',/.test(i18nDict),
    'the pending-pin hint names the real buttons and is translated (EN + ES)');

  console.log('\n23. The sidebar tab is remembered across sessions');

  // The tab is a device-level preference, stored through TripDialedStorage
  // (`tripdialed.storage.v1.td_map_sidebar_tab`) rather than a raw
  // localStorage call — the helper owns namespacing + the legacy fallback.
  function makeTabStorage(saved) {
    return {
      saved: saved,
      calls: [],
      get: function (k, fallback) { return this.saved === undefined ? fallback : this.saved; },
      set: function (k, v) { this.calls.push([k, v]); this.saved = v; },
    };
  }
  const tabProps = {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' },
    ],
  };

  // (a) A remembered 'pois' opens the POIs tab on mount.
  const prefStore = makeTabStorage('pois');
  const prefWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    TripDialedStorage: prefStore,
  });
  const prefSlot = createTabSlotEl();
  prefWin.MapPanel.mount(prefSlot, tabProps);
  t.assert(tabPanelIsHidden(prefSlot.innerHTML, 'pois') === false
    && tabPanelIsHidden(prefSlot.innerHTML, 'stops') === true,
    'the panel opens on the tab the user last used');
  t.assert(/class="mp-tab active"[^>]*id="mp-tab-pois"/.test(prefSlot.innerHTML)
    && /id="mp-tab-pois"[^>]*aria-selected="true"[^>]*tabindex="0"/.test(prefSlot.innerHTML),
    '...rendering it as the active tab (roving tabindex + ARIA included)');

  // (b) Pressing the other tab writes the choice through the helper.
  prefSlot._els['#mp-tab-stops'].fire('click', stubEvent);
  t.deepEqual(prefStore.calls, [['td_map_sidebar_tab', 'stops']],
    'pressing a tab stores the choice under the versioned key');
  t.equal(prefSlot._els['#mp-tabpanel-stops'].hidden, false, '...and switches the view');
  t.equal(prefSlot._els['#mp-tab-stops'].getAttribute('aria-selected'), 'true',
    '...with the ARIA state in step');
  t.equal(prefStore.calls.length, 1, '...and only an actual CHANGE is written');
  prefSlot._els['#mp-tab-stops'].fire('click', stubEvent);
  t.equal(prefStore.calls.length, 1, 'pressing the already-active tab writes nothing');
  prefWin.MapPanel.unmount();

  // (c) A malformed stored value is ignored, never applied.
  const badStore = makeTabStorage('POIS!');
  const badWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    TripDialedStorage: badStore,
  });
  const badSlot = createTabSlotEl();
  badWin.MapPanel.mount(badSlot, tabProps);
  t.assert(tabPanelIsHidden(badSlot.innerHTML, 'stops') === false
    && tabPanelIsHidden(badSlot.innerHTML, 'pois') === true,
    'an unknown saved tab is ignored (the sidebar still opens on Stops)');
  badWin.MapPanel.unmount();

  // (d) No helper (classic harness / shell without it) → same behaviour as
  // before, in memory only, and nothing crashes.
  const noHelpWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  const noHelpSlot = createTabSlotEl();
  noHelpWin.MapPanel.mount(noHelpSlot, tabProps);
  t.assert(tabPanelIsHidden(noHelpSlot.innerHTML, 'stops') === false,
    'without the storage helper the panel still opens on Stops');
  noHelpSlot._els['#mp-tab-pois'].fire('click', stubEvent);
  t.equal(noHelpSlot._els['#mp-tabpanel-pois'].hidden, false,
    '...and the tab still switches (session-only)');
  noHelpWin.MapPanel.unmount();

  // (e) Source contract: one write path, through the helper.
  t.assert((mpBootSrc.match(/_persistSidebarTab\(/g) || []).length === 2
    && /st\.set\(SIDEBAR_TAB_KEY, tab\)/.test(mpBootSrc)
    && !/localStorage\.setItem\(SIDEBAR_TAB_KEY/.test(mpBootSrc),
    'the tab is written in exactly one place, through TripDialedStorage');

  // ── Done ──
  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

runTests().catch((err) => {
  console.error('MapPanel.tests.js crashed:', err && err.stack || err);
  process.exit(1);
});
