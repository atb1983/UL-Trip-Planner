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

/**
 * Read a source file for structural assertions.
 *
 * The contract regexes below are written with `\n`, and this checkout is CRLF
 * (core.autocrlf=true) — so a `\n` pattern silently never matched and eight
 * assertions sat red while the behavior they pin was correct (the same defect
 * SavedRoutesPanel.tests.js and panel-content.tests.js already normalize away).
 * Normalizing here — once, for every read — keeps the gates honest.
 */
const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\r\n/g, '\n');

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

/**
 * Source of one function from the panel (balanced braces). A pure helper can
 * then be EVALUATED and driven for real — a regex over its body only proves the
 * code was typed, not that it builds the right string.
 */
function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start === -1) return '';
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

// ─── Load MapPanel into a sandbox ───

function loadMapPanel(mockWindow) {
  const src = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  /** Every element mockDocument.createElement handed out (see below). */
  const createdEls = [];
  /** Document-level listeners, by type. The panel moves a drag onto the
   *  document (a row that is re-inserted mid-drag stops receiving the pointer),
   *  so a test has to be able to drive them — `win.__fireDoc(type, ev)` — and to
   *  prove they were taken off again — `win.__docListenerCount(type)`. */
  const docListeners = {};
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
        // A created surface (the POI type picker's popover) is shown/hidden
        // through classList, the same way the DOM ones are.
        classList: {
          _c: {},
          add(c) { this._c[c] = true; },
          remove(c) { delete this._c[c]; },
          contains(c) { return !!this._c[c]; },
          toggle(c) { if (this._c[c]) { delete this._c[c]; return false; } this._c[c] = true; return true; },
        },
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
    // Elements a test can hand over by id — the create-trip handoff resolves
    // `#shell-canvas` before mounting the designer, so driving the REAL
    // deferred mount needs that lookup to answer.
    getElementById: (id) => (winRef && winRef.__elsById && winRef.__elsById[id]) || null,
    querySelectorAll: () => [],
    addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
    removeEventListener: (t, fn) => {
      const l = docListeners[t] || [];
      const i = l.indexOf(fn);
      if (i >= 0) l.splice(i, 1);
    },
    body: { contains: () => false, appendChild: () => {}, removeChild: () => {}, firstChild: null },
  };
  const mockLocalStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const win = Object.assign(
    {
      __createdEls: createdEls,
      /** Fire a document-level listener (the drag's pointermove / pointerup). */
      __fireDoc: function (type, ev) {
        (docListeners[type] || []).slice().forEach(function (fn) { fn(ev || {}); });
      },
      __docListenerCount: function (type) { return (docListeners[type] || []).length; },
    },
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
        // The configured basemap list (mapLeaflet.tileOptions) — mirrors the
        // shipping MAP_CONFIG.tiles shape so the picker renders the real
        // choices. A test that wants a different list overrides `mapLeaflet`
        // wholesale (Object.assign replaces the object, not its members).
        tileOptions: () => ([{
          id: 'osm', label: 'Street', icon: '\uD83C\uDF0D', name: 'OpenStreetMap',
        }, {
          id: 'topo', label: 'Topo', icon: '\u26F0\uFE0F', name: 'OpenTopoMap (Hiking)',
        }, {
          id: 'satellite', label: 'Satellite', icon: '\uD83D\uDEF0\uFE0F', name: 'Esri World Imagery',
        }, {
          id: 'terrain', label: 'Terrain', icon: '\uD83C\uDFD4\uFE0F', name: 'Esri World Hillshade',
        }]),
      },
    },
    mockWindow || {}
  );
  winRef = win;
  // A test that wants to drive the panel's terrain-elevation lookup supplies
  // `fetch` through the mock window; the sandbox mirrors it as the global the
  // browser would provide (and stays `undefined` where no test asks).
  const sandbox = { console, setTimeout, clearTimeout, document: mockDocument, window: win, fetch: win.fetch };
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
  const helpersSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  const roleShim = stripEsm(helpersSrc)
    + '\nvar _ruIsRoutingWaypoint = isRoutingWaypoint;'
    + '\nvar _ruRouteEndpoints = routeEndpoints;'
    + '\nvar _ruAssignRouteRoles = assignRouteRoles;\n';
  // The shared "Details and Elevation" strip (js/route-details.mjs) is imported
  // by the panel too. Its own import of route-ui-helpers is satisfied by the
  // bindings above (same scope), so the REAL component runs here — a stub would
  // let a broken strip pass its own consumer's tests.
  const detailsSrc = stripEsm(readSrc(path.join(__dirname, '..', '..', 'js', 'route-details.mjs'), 'utf8'));
  const detailsShim = '\nvar _rdEsc = esc, _rdT = t, _rdFmtDuration = fmtDuration,'
    + ' _rdFmtDist = fmtRouteDist, _rdFmtElev = fmtRouteElev, _rdHaversine = haversineKm,'
    + ' _rdComputeRouteStats = computeRouteStats, _rdStatsAreEstimated = routeStatsAreEstimated,'
    + ' _rdStatsSource = routeStatsSource;\n'
    + detailsSrc
    + '\nvar _rdIds = DETAILS_IDS, _rdViewBox = ELEVATION_VIEWBOX,'
    + ' _rdBuildHtml = buildRouteDetailsHtml, _rdAttach = attachRouteDetails,'
    + ' _rdPaintStats = paintRouteStats, _rdPaintElevation = paintElevationProfile,'
    + ' _rdShowCursor = showElevationCursor, _rdHideCursor = hideElevationCursor;\n';
  // The shaping points of a painted line (js/route-vias.mjs) are imported by
  // the panel too. Load the REAL module, export-stripped, and bind the
  // namespace the import provides — a stub here would let a wrong via model pass
  // its own consumer's tests.
  const viasSrc = stripEsm(readSrc(path.join(__dirname, '..', '..', 'js', 'route-vias.mjs'), 'utf8'));
  const viasShim = viasSrc + '\nvar _routeVias = { normalizeVias: normalizeVias, viaCount: viaCount,'
    + ' joinPoints: joinPoints, legIndexForPoint: legIndexForPoint, insertVia: insertVia,'
    + ' moveVia: moveVia, removeVia: removeVia, hasVias: hasVias };\n';
  const shapesSrc = stripEsm(readSrc(path.join(__dirname, '..', '..', 'js', 'route-shapes.mjs'), 'utf8'));
  const shapesShim = shapesSrc + '\nvar _routeShapes = { loopBack: loopBack, outAndBack: outAndBack,'
    + ' swapEnds: swapEnds, distanceMarkersAlong: distanceMarkersAlong, distanceUnit: distanceUnit };\n';
  vm.runInContext(roleShim + detailsShim + viasShim + shapesShim + poiShim + stripEsm(src), sandbox);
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
      // A test may register real-ish elements per selector (see
      // stripIdElements) so the panel can drive a shared component that queries
      // its own ids — e.g. the Details strip (js/route-details.mjs).
      if (this._els && this._els[sel]) return this._els[sel];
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
 * Build an id→element map from generated markup, so a test can hand a slot the
 * elements a shared component addresses by id (the Details strip queries its
 * own `#mp-details`, cells and chart). Flat and attribute-level only: enough to
 * prove the panel paints/attaches THROUGH the component — the component's own
 * behaviour is covered in js/route-details.tests.js with a fuller DOM.
 */
function stripIdElements(html) {
  var els = {};
  var re = /<([a-z0-9-]+)[^>]*\bid="([^"]+)"[^>]*>/gi;
  var m;
  while ((m = re.exec(html))) {
    var attrs = m[0];
    var el = (function (tag) {
      var self = {
        tagName: tag,
        _attrs: {},
        _cls: {},
        _listeners: {},
        content: '',
        style: {},
        set textContent(v) { this.content = String(v == null ? '' : v); },
        get textContent() { return this.content; },
        set innerHTML(v) { this._html = String(v == null ? '' : v); },
        get innerHTML() { return this._html || ''; },
        classList: {
          add: function (c) { self._cls[c] = true; },
          remove: function (c) { delete self._cls[c]; },
          contains: function (c) { return !!self._cls[c]; },
          toggle: function (c, force) {
            var on = force === undefined ? !self._cls[c] : !!force;
            if (on) self._cls[c] = true; else delete self._cls[c];
            return on;
          }
        },
        setAttribute: function (k, v) { self._attrs[k] = String(v); },
        getAttribute: function (k) { return self._attrs[k] != null ? self._attrs[k] : null; },
        addEventListener: function (t2, fn) { (self._listeners[t2] = self._listeners[t2] || []).push(fn); },
        removeEventListener: function (t2, fn) {
          var l = self._listeners[t2] || [];
          var i = l.indexOf(fn);
          if (i >= 0) l.splice(i, 1);
        },
        fire: function (t2, ev) { (self._listeners[t2] || []).slice().forEach(function (fn) { fn(ev || {}); }); },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; }
      };
      return self;
    })(m[1].toLowerCase());
    var cls = /class="([^"]*)"/i.exec(attrs);
    if (cls) cls[1].split(/\s+/).forEach(function (c) { if (c) el._cls[c] = true; });
    if (m[2]) els['#' + m[2]] = el;
  }
  return els;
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
  var mapViewCss = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
  var mapPanelCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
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
  // The route-edit toolbar (loop / back / swap / undo / redo) is appended to the
  // SHARED map container, so it rides the singleton modal into every preview
  // that shows the same map — it appeared over the right panel's small preview
  // (user report). Nothing in a preview is editable, and its buttons must not be
  // focusable there, so both CSS copies hide it for both preview flavours and
  // the rule stops matching in the editable panel's own host.
  t.assert(mapViewCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .mp-edit-toolbar') !== -1
    && mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .mp-edit-toolbar') !== -1,
    'MapView hides the route-edit toolbar in condensed and read-only previews');
  t.assert(mapPanelCss.indexOf('#map-inline-container.mp-cond-map #map-view-modal .mp-edit-toolbar') !== -1
    && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .mp-edit-toolbar') !== -1,
    'MapPanel hides the route-edit toolbar in condensed and read-only previews');
  t.assert(mapPanelCss.indexOf('#map-view-modal.map-preview-expanded .mp-edit-toolbar') !== -1,
    'an expanded read-only preview drops the route-edit toolbar too');
  // A read-only viewer map keeps the two CAMERA-ONLY tools — 📍 locate-me and
  // 🧭 reset view (user request) — and hides the one EDITING tool, 📏 measure,
  // plus the context menu. Measure is the one that can hurt: it draws tool
  // layers on the SHARED map. Locate/reset only call setView / locateUser, so
  // neither can mutate a route. The three are told apart by ROLE classes, never
  // by title/aria-label text, which the i18n pass can move.
  t.assert(mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-measure') !== -1
    && mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-reset') === -1
    && mapViewCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') === -1,
    'MapView keeps the locate + reset tools in read-only previews and hides measure');
  t.assert(mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-measure') !== -1
    && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-reset') === -1
    && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') === -1,
    'MapPanel keeps the locate + reset tools in read-only previews and hides measure');
  t.assert(mapViewCss.indexOf('map-action-btn map-action-locate') !== -1
    && mapViewCss.indexOf('map-action-btn map-action-reset') !== -1
    && mapViewCss.indexOf('map-action-btn map-action-measure') !== -1,
    'the shared map tags locate / reset / measure with role classes');
  t.assert(mapPanelCss.indexOf('#map-view-modal.map-preview-expanded .map-action-measure') !== -1
    && mapPanelCss.indexOf('#map-view-modal.map-preview-expanded .map-action-reset') === -1
    && mapPanelCss.indexOf('#map-view-modal.map-preview-expanded .map-actions-ctrl') === -1,
    'an expanded preview keeps locate + reset and hides measure too');
  // The rule above is only safe because 🧭 reset is CAMERA-ONLY. That is the
  // whole reason it is allowed on a read-only viewer, so pin the property and
  // not just the selector: the reset control's own source slice (between its
  // role class and the next tool's) may move the camera and nothing else.
  // If someone later makes it draft, drop or measure, a viewer map would gain
  // an editing tool again with no CSS change to reveal it.
  var resetSlice = mapViewCss.slice(
    mapViewCss.indexOf("map-action-btn map-action-reset"),
    mapViewCss.indexOf('map-action-btn map-action-measure'));
  t.assert(resetSlice !== '' && resetSlice.indexOf('setView(initialCenter') !== -1
    && !/_toggleMeasureMode|addWaypoint|_addWp|setDraft|saveRoute|deleteRoute|markers?\.(add|remove|clear)/.test(resetSlice),
    'the reset control only moves the camera (setView) — nothing a viewer map could edit');
  // The read-only full map keeps the navigation kit: zoom +/−, the scale
  // rule, and the north compass stay visible — only the editing tool
  // (measure) and the context menu are suppressed.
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
  // …and the CSS does hide them. The header TOOLBAR is split by MODE now (user
  // request): a bare location viewer keeps only the map + title, while a
  // read-only ROUTE preview keeps the reader half of the toolbar — the basemap
  // picker and the ⋮ menu's import / export / offline / plan-trip actions —
  // which is the mode whose sidebar it also keeps. The editing entries are
  // withheld in the MARKUP instead (see the read-only assertions below).
  t.assert(/\.mp-readonly-mode:not\(\.mp-readonly-route-mode\) \.mp-header-toolbar[\s\S]{0,200}?display: none/.test(mapPanelCss),
    'a bare read-only viewer hides the header toolbar (map + title only)');
  t.assert(!/\.mp-readonly-mode \.mp-header-toolbar[\s\S]{0,120}?display: none/.test(mapPanelCss),
    'a read-only ROUTE preview keeps its toolbar (the rule is scoped to non-route viewers)');
  // …and EVERY viewer keeps the sidebar (user request: "the map is showing in a
  // column because to the right we should show the sidebar … make the sidebar
  // collapsed but the user can also expand it"). It used to be hidden for a
  // bare location viewer, which is exactly the mount whose map draws the places
  // it then refused to enumerate. What differs by mode is only WHERE it starts
  // (folded to the rail in a viewer, out in an editor — _syncSidebarCollapsedToMode).
  t.assert(/\.mp-readonly-mode:not\(\.mp-readonly-route-mode\) \.mp-sidebar \{[^}]*display: flex/.test(mapPanelCss)
    && /\.mp-readonly-route-mode \.mp-sidebar[\s\S]{0,100}?display: flex/.test(mapPanelCss),
    'every read-only viewer keeps the right sidebar (folded, and expandable)');
  // Keep this assertion next to the read-only mount contract, using the source
  // already loaded for this test section. `mpBootSrc` is declared later in the
  // file for the boot-guard group and is undefined here due to var hoisting.
  var readOnlyRouteSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(/var _isReadOnlyRouteDrillIn =/.test(readOnlyRouteSrc)
    && /_isReadOnlyRouteDrillIn/.test(readOnlyRouteSrc)
    && /_panelState\.view = 'full'/.test(readOnlyRouteSrc),
    'a read-only route preview mounts the full map layout so the sidebar is present');
  readOnlyWin.MapPanel.unmount();

  // ── A POI is never crowned an endpoint ─────────────────────────────
  // (user report: "Map view - view only, on the POI tab or mapview the pois are
  // not shown" — the seam and the Active Trip panel's fallback rebuilt each
  // point as {lat, lon, name, type} and dropped the POI identity, and the one
  // that survived was given the role the caller derived from ARRAY POSITION.)
  // Taking the caller's role verbatim is right for a routing stop; for a tagged
  // place it made a water cache at either end of the array read ⛳/🏁
  // (_renderWaypointMarkers gives the role icon priority over the point-type
  // icon) while the Stops/POIs split still filed it under POIs.
  var poiSlot = createSlotEl();
  var poiWin = loadMapPanel({ mapLeaflet: { rescueMapModal: function () {} } });
  poiWin.MapPanel.mount(poiSlot, {
    readOnly: true,
    lat: 39.0,
    lon: -3.9,
    name: 'Trailhead',
    waypoints: [
      { lat: 39.0, lon: -3.9, name: 'Fuente', pointType: 'water', type: 'origin' },
      { lat: 39.1, lon: -3.85, name: 'Trailhead', type: 'origin' },
      { lat: 39.3, lon: -3.75, name: 'Summit', type: 'dest' },
      { lat: 39.4, lon: -3.7, name: 'Refugio', pointType: 'camp', type: 'dest' }
    ]
  });
  var poiWps = poiWin.MapPanel.getWaypoints();
  t.assert(poiWps.length === 4, 'the viewer keeps every supplied point');
  t.assert(poiWps[0].pointType === 'water' && poiWps[3].pointType === 'shelter',
    'a tagged place keeps its POI identity through the viewer seed (else the POI tab empties)'
    + ' — and a LEGACY key is migrated to the canonical one, never dropped');
  t.assert(poiWps[0].type === 'waypt' && poiWps[3].type === 'waypt',
    'a POI at either END of the array is never crowned origin/dest (it would be painted ⛳/🏁 while listed under POIs)');
  t.assert(poiWps[1].type === 'origin' && poiWps[2].type === 'dest',
    'a routing stop still takes its caller-supplied role verbatim');
  var poiWinLists = poiSlot._wpLists || {};
  var poiListHtml = poiWinLists['#mp-poi-list'] ? poiWinLists['#mp-poi-list']._innerHTML : '';
  var stopListHtml = poiWinLists['#mp-route-stops'] ? poiWinLists['#mp-route-stops']._innerHTML : '';
  t.assert(poiListHtml.indexOf('Fuente') !== -1 && poiListHtml.indexOf('Refugio') !== -1,
    'both tagged places are listed under POIs (the user-visible half of the report)');
  t.assert(poiListHtml.indexOf('Trailhead') === -1 && stopListHtml.indexOf('Trailhead') !== -1,
    'and a routing stop stays out of the POI list');
  // EVERY ROW WEARS ITS OWN TYPE (user report 2026-11-28: "it is not showing
  // the correct tint"). The row carries the catalog's tint, so the bar, the
  // icon box and the glyph are tinted from the same reading the label names —
  // not from the one hardcoded violet every row used to share.
  t.assert(/style="--mp-poi-tint:#[0-9a-f]{6}"/i.test(poiListHtml),
    'a typed place row carries its type tint (got '
    + (poiListHtml.match(/--mp-poi-tint:[^"]*/) || ['none'])[0] + ')');
  t.assert((poiListHtml.match(/--mp-poi-tint:/g) || []).length >= 2,
    'and each typed row gets its own, not one tint for the whole list');
  // “4352 km FROM YOU” IS NULL ISLAND, NOT A DISTANCE (user report 2026-12-11):
  // with no fix the GPS snapshot carries `lat: null`, and `Number(null)` is 0,
  // so every saved place was measured from 0°0° — Ciudad Real read 4 352 km
  // away from a reader standing in it. A row may only claim a distance when the
  // snapshot is CONNECTED and its numbers exist.
  var gpsSnap = { status: 'off', lat: null, lon: null };
  var gpsWin = loadMapPanel({ TripDialedGps: { getSnapshot: function () { return gpsSnap; } } });
  var gpsSlot = createSlotEl();
  var gpsProps = {
    readOnly: true, lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES',
    waypoints: [
      { lat: 38.9839, lon: -3.9306, name: 'Fuente', pointType: 'water', type: 'waypt' },
      { lat: 39.02, lon: -3.95, name: 'Camp', pointType: 'camp', type: 'waypt' },
    ],
  };
  gpsWin.MapPanel.mount(gpsSlot, gpsProps);
  var gpsList = (gpsSlot._wpLists || {})['#mp-poi-list'];
  var offHtml = gpsList ? gpsList._innerHTML : '';
  t.assert(offHtml.indexOf('Fuente') !== -1, 'precondition: the saved place is listed');
  t.assert(offHtml.indexOf('from you') === -1,
    'with no GPS fix no place claims a distance (it used to report thousands of km from 0°0°)');
  gpsSnap = { status: 'connected', lat: 38.9839, lon: -3.9306 };
  gpsWin.MapPanel.mount(gpsSlot, gpsProps);
  var onList = (gpsSlot._wpLists || {})['#mp-poi-list'];
  var onHtml = onList ? onList._innerHTML : '';
  t.assert(onHtml.indexOf('from you') !== -1,
    'a connected fix measures the place from the reader (got '
      + JSON.stringify((onHtml.match(/mp-poi-dist[^<]*</g) || []).slice(0, 3)) + ')');
  gpsWin.MapPanel.unmount();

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

  // THE WALKED PATH (user report: "map view is not drawing the user location's
  // path since the app started"). The read-only map returned before drawing, so
  // a trip's full map showed the PLANNED route and never the recorded trail.
  // A viewer draws what the recorder stored and starts no recorder of its own.
  console.log('\nTrail drawing on a read-only map');
  var trailDrawn = [];
  var trailWin2 = null;
  trailWin2 = loadMapPanel({
    L: {
      layerGroup: function () {
        return {
          addLayer: function () {}, addTo: function () { return this; },
          getBounds: function () { return { _b: true }; }, eachLayer: function () {}
        };
      }
    },
    GpsTrail: {
      getFixes: function () {
        return [
          { t: Date.now() - 120000, lat: 40.0, lon: -3.0 },
          { t: Date.now() - 60000, lat: 40.005, lon: -3.0 },
          { t: Date.now(), lat: 40.01, lon: -3.0 }
        ];
      },
      snapPointToRoute: function () { return { snapped: false }; },
      isOffTrail: function () { return false; }
    },
    TripDialedGps: {
      subscribe: function () { return function () {}; },
      isTripRecordingAllowed: function () { return true; },
      start: function () {}
    },
    mapLeaflet: {
      rescueMapModal: function () {},
      mapPreviewHtml: function () {
        return '<div class="mp-cond-map map-readonly" id="map-inline-container" aria-label="Read-only"></div>';
      },
      openMap: function () {},
      mapInstance: null,
      switchBaseLayer: function () {},
      clearRouteOverlays: function () { return 0; },
      waypointTooltipHtml: function () { return ''; },
      applyMarkerColors: function () {},
      makeWaypointMarker: function () { return { on: function () {}, _mpWpIdx: 0 }; },
      createRoutePolyline: function () {
        return { addTo: function () { return this; }, getBounds: function () { return { _b: true }; } };
      },
      renderGpsTrail: function (opts) { trailDrawn.push(opts); return true; },
      bootInlineMap: function (opts) {
        // The same fake instance the read-only fixture above uses: the panel
        // binds click handlers and marker groups on it during onReady.
        trailWin2.mapLeaflet.mapInstance = roMi;
        if (opts && typeof opts.onReady === 'function') opts.onReady();
        return true;
      }
    }
  });
  var trailRoSlot = createSlotEl();
  trailWin2.MapPanel.mount(trailRoSlot, {
    readOnly: true,
    routeLive: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
    ]
  });
  await new Promise(function (resolve) { setTimeout(resolve, 90); });
  t.assert(trailDrawn.length >= 1, 'a read-only map draws the recorded trail (calls: ' + trailDrawn.length + ')');
  t.assert(trailDrawn[0] && Array.isArray(trailDrawn[0].trail) && trailDrawn[0].trail.length === 3,
    '...with every stored fix, so the real route since the trip started is visible');
  trailWin2.MapPanel.unmount();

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
  var sidebarStack = divOpenStackBefore(fullHtml, '<div class="mp-sidebar td-side-drawer');
  t.assert(sidebarStack && sidebarStack.length === 2,
    '#mp-sidebar is a direct .mp-body child (open div depth 2, got '
      + (sidebarStack ? sidebarStack.length : 'null') + ')');
  // The map column must be fully balanced across its own slice (open tag → the
  // sidebar's open tag). A net +1 there IS the unclosed-wrapper bug; the
  // sibling check above is only meaningful together with this one.
  var mapColSlice = fullHtml.slice(fullHtml.indexOf('<div class="mp-map-col td-side-drawer-main">'),
    fullHtml.indexOf('<div class="mp-sidebar td-side-drawer'));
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
    && plainSlot._innerHTML.indexOf('data-action="export-trail"') === -1
    && plainSlot._innerHTML.indexOf('mp-dev-badge') === -1,
    'non-dev users never see the GPS trail toggle, clear action, trail export, or DEV badge');
  plainWin.MapPanel.unmount();
  // Now a DEV mount: both items render, the toggle carries the badge.
  var trailWin = loadMapPanel({ globalIsUserDeveloper: function () { return true; } });
  var trailSlot = createSlotEl();
  trailSlot.closest = function () { return fullWrapper; };
  trailWin.MapPanel.mount(trailSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
  ] });
  // A SLICE, sized by the popover rather than by a guessed character count:
  // the items gained inline SVG icons, and the old 900-char window ended
  // before them, so the assertion failed against a correct menu.
  var trailMore = trailSlot._innerHTML.slice(
    trailSlot._innerHTML.indexOf('id="mp-more-popover"'),
    trailSlot._innerHTML.indexOf('id="mp-more-trail-export"') + 600);
  t.assert(trailMore.indexOf('data-action="gps-trail"') !== -1
    && trailMore.indexOf('mp-dev-badge') !== -1,
    'More menu offers the GPS trail toggle with a DEV badge (dev users)');
  t.assert(trailMore.indexOf('data-action="gps-trail-clear"') !== -1,
    'Clear trail action returned to the More menu (Types popover was removed)');
  // The recorded breadcrumb had no way OUT of the app (plan item E): the
  // recorder filled td_gps_breadcrumbs and nothing could export it. Same DEV
  // + editor gate as the recorder — an export offered without one would be a
  // permanently empty item.
  var mpSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(trailSlot._innerHTML.indexOf('data-action="export-trail"') !== -1
    && trailSlot._innerHTML.indexOf('id="mp-more-trail-export"') !== -1,
    'the More menu exports the recorded GPS trail');
  t.assert(/case 'export-trail':\s*_exportRecordedTrail\(\);/.test(mpSrc)
    && /window\.GpsTrail\.exportTrackGpx\(\{ name: _currentRouteForExport\(\)\.name \}\)/.test(mpSrc),
    'the item dispatches to the GpsTrail engine\'s trail export (no panel-local GPX code)');
  var trailI18n = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  // No glyph in the VALUE: the item draws its stroke icon in its own slot and
  // the key targets the label span (see _applyI18n).
  t.assert(/'panel\.map\.gpsTrailExport': 'Export trail'/.test(trailI18n)
    && /'panel\.map\.gpsTrailExport': 'Exportar rastro'/.test(trailI18n),
    'gpsTrailExport i18n key in EN + ES');
  t.assert(trailSlot._innerHTML.indexOf('id="mp-overlay-popover"') === -1
    && trailSlot._innerHTML.indexOf('mp-overlay-pill') === -1,
    'the Types filter pill + popover are fully removed from the header');
  t.assert(trailSlot._innerHTML.indexOf('role="menuitemcheckbox"') !== -1
    && trailSlot._innerHTML.indexOf('aria-checked="false"') !== -1,
    'GPS trail toggle is an unchecked menuitemcheckbox initially');
  trailWin.MapPanel.unmount();

  // ── 3e. Offline-map download in the map editor (hidden per UI request) ────
  console.log('\n3e. Offline map download in the map editor');
  var dlSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(!/id="mp-more-dlmap"/.test(dlSrc) && !/data-action="download-map"/.test(dlSrc),
    'the More menu hides the Download map item per UI request');
  t.assert(/Offline download-map item intentionally hidden per UI request/.test(dlSrc),
    'download-map removal is documented in source');
  const dlCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
  const moreMenuStart = dlSrc.indexOf('id="mp-more-popover"');
  const moreMenuEnd = dlSrc.indexOf('data-action="openstreetmap"', moreMenuStart);
  const moreMenu = dlSrc.slice(moreMenuStart, moreMenuEnd > moreMenuStart ? moreMenuEnd + 200 : moreMenuStart + 6000);
  t.assert(/mp-popover-separator/.test(moreMenu)
    && moreMenu.indexOf('mp-popover-separator') < moreMenu.indexOf('data-action="google-maps"'),
    'the More menu separates route actions from external links');
  t.assert(/\.mp-popover-separator \{[^}]*background:/.test(dlCss),
    'the separator is styled (an unstyled div would render as nothing at all)');
  t.assert(!/warmRouteTiles/.test(dlSrc) && !/isRouteCached/.test(dlSrc)
    && !/clearRouteCache/.test(dlSrc)
    && !/function _downloadCurrentMap/.test(dlSrc)
    && !/function _deleteCurrentMapCache/.test(dlSrc)
    && !/_mapCacheAvailable/.test(dlSrc),
    'no panel-local download/check/clear copy (one offline-map flow app-wide)');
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
  // a download that REALLY stored tiles records it — and it records it on the
  // route this mount edits (`_attachedRouteId`), the one the other surfaces
  // measure, so "downloaded here" and "cached there" are the same route.
  t.assert(/function _persistMapCacheHint\(usedOpts\)/.test(dlSrc)
    && /var id = _attachedRouteId\(\);/.test(dlSrc)
    && /SRP\.updateRouteCacheInfo\(id, \{/.test(dlSrc)
    && /outcome\.kind === 'download' && outcome\.ok\) _persistMapCacheHint\(outcome\.opts\);/.test(dlSrc)
    // The window recorded is the one the warm USED (tileId/zoomMin/zoomMax off
    // the settled outcome), not the panel's live guesses: replaying a different
    // window is how "downloaded" and "missing" disagreed before.
    && /tileId: o\.tileId \|\| _panelState\.activeTileId \|\| 'osm'/.test(dlSrc)
    && /zoomMin: o\.minZoom != null \? o\.minZoom : 12/.test(dlSrc),
    'F10: a SUCCESSFUL map download persists the tile hint it ACTUALLY warmed with, for the route it belongs to');
  // The window half of the same contract: what the panel WARMS must be what the
  // other surfaces MEASURE. Saved Routes detects coverage with the record's
  // persisted zooms (its own `optsFor`), so the panel reads them too instead of
  // its old fixed 12–16 — otherwise a download here and a badge check there
  // assess different tile sets, which is the "cached here, missing there"
  // report. With no record (a fresh draw, a places viewer) the default stands.
  t.assert(/function _cacheWindowFor\(rec\)/.test(dlSrc)
    && /minZoom: \(rec && rec\.mapCacheZoomMin\) \|\| 12/.test(dlSrc)
    && /maxZoom: \(rec && rec\.mapCacheZoomMax\) \|\| 16/.test(dlSrc)
    && /minZoom: \(target && target\.minZoom != null\) \? target\.minZoom : 12/.test(dlSrc)
    && /maxZoom: \(target && target\.maxZoom != null\) \? target\.maxZoom : 16/.test(dlSrc),
    'the panel warms the window the route is MEASURED in (the persisted zooms), not a private default');
  t.assert(/function _cacheRouteRecord\(\)/.test(dlSrc)
    && /_routeRecordById\(_attachedRouteId\(\)\)/.test(dlSrc)
    && (dlSrc.match(/function _routeRecordById\(id\)/g) || []).length === 1
    && (dlSrc.match(/_routeRecordById\(/g) || []).length === 3,
    'ONE saved-route lookup serves both the edit target and the viewer\u2019s route');
  // Download map is an EDITING action too (user request) — the last of the
  // writes to leave a reader's menu. It stores tiles AND records their window
  // on the route's record, so it leaves with Import and the GPS-trail tooling;
  // the record's own Download / "💾 Cached" control is Saved Routes' detail
  // CTA, which is the surface that owns the saved route in the first place.
  // The guard has picked up a second clause since this was written: the item is
  // withheld when the panel is read-only OR offline support is off. The pin is
  // the BEHAVIOUR (a viewer is offered no Download map), so it matches the
  // read-only clause inside whatever the guard is today rather than freezing
  // the exact condition — the previous shape (`_readOnlyMode ? '' :`) no longer
  // appears in the source and had made this assertion fail for a tree nobody
  // had broken. `_readOnlyMode` must still be the clause that withholds it.
  t.assert(!/data-action="download-map"/.test(dlSrc)
    && /data-action="import-route"/.test(dlSrc)
    && /isDevUser && !_readOnlyMode/.test(dlSrc),
    'the viewer is offered no Download map, Import or GPS-trail entry');
  // A viewer never attaches the shared controller either: the item it binds to
  // does not exist, so the refresh (an async SW-cache read) is skipped rather
  // than run against nothing.
  t.assert(/if \(!_readOnlyMode\) _refreshDownloadMapItem\(\);/.test(dlSrc),
    'a viewer spends no cache read on a Download-map item it does not render');
  // …and with the item editor-only, the record the flow belongs to is the EDIT
  // target alone: there is no viewer half left to keep in step.
  t.assert(/function _attachedRouteId\(\) \{\r?\n\s*return _editRouteId \|\| null;/.test(dlSrc)
    && !/_editRouteId \|\| _viewerRouteId/.test(dlSrc),
    'the offline-map flow belongs to the edited route only (a viewer has nothing to warm)');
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
  var mpRadarSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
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
  // The start badge is a DRAWN pennant now (user request 2026-11-27: the ⛳
  // emoji was a font-default pictograph), so the bubble carries an SVG.
  t.assert(fcList != null && /mp-stop-icon[^>]*><svg[^>]*>\s*<path d="M5\.5 21V3\.5"/.test(fcList._innerHTML),
    'first waypoint shows the green start bubble with a stroke pennant (position-based)');
  // The destination is DRAWN too (user report 2026-11-27: the rows must use the
  // canonical stroke set): a checkered flag in the same SVG vocabulary as the
  // start pennant, so the ends cannot depend on the emoji font.
  t.assert(fcList != null && /mp-stop-icon mp-stop-icon--dest[^>]*><svg[^>]*>\s*<path d="M5\.5 21V3\.5"/.test(fcList._innerHTML),
    'last waypoint shows the amber destination bubble with a stroke flag (position-based)');
  // The terminal role chip was REMOVED (user request): the position bubble
  // already says which end is which, and the chip cost the name column 32-87px
  // of the sidebar's ~299px content width.
  t.assert(fcList != null && fcList._innerHTML.indexOf('mp-stop-role-badge') === -1,
    'stop rows carry no Start/End chip (the position bubble carries the meaning)');
  fcWin.MapPanel.unmount();

  // ── 3g. Stop reorder (row drag + keyboard) ─────────────────────────
  // The sidebar promises "drag to reorder": the ROW is the drag surface (a user
  // drags the row, not a 4px grip) and the colour bar is its visible handle. The
  // terminals are POSITION-defined, so only intermediate stops carry a handle
  // and only they can move — one commit path (reorderStop) serves the pointer
  // drag, the ↑ / ↓ keyboard reorder and the public bridge.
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
  // Every stop is deletable from its row — the START included (user report: the
  // origin row shipped without the button, while the map menu could already
  // remove it).
  t.equal((roHtml.match(/mp-delete-btn/g) || []).length, 4,
    'all four stop rows carry a delete button (no endpoint exemption)');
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
  var roSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // The ROW starts the drag (so the advertised gesture works) while its action
  // buttons keep their own taps; only the row that actually carries a handle is
  // wired, which is what keeps the terminals out of it.
  t.assert(/row\.addEventListener\('pointerdown', function \(e\) \{[\s\S]{0,600}?closest\('\.mp-stop-actions'\)\) return;[\s\S]{0,600}?_startStopDrag\(e, row\);/.test(roSrc),
    'the row (not just the grip) starts the drag on pointerdown, sparing its action buttons');
  // Touch is the exception: the row body still belongs to the sidebar's
  // scroller, so a touch reorder has to start on the grip.
  t.assert(/if \(e\.pointerType === 'touch'[\s\S]{0,240}?closest\('\.mp-stop-bar--handle'\)\)+\) return;/.test(roSrc),
    'a touch drag must start on the grip (a scroll never lifts a row)');
  t.assert(/var handle = row\.querySelector \? row\.querySelector\('\.mp-stop-bar--handle'\) : null;\s*\n\s*if \(!handle\) return;/.test(roSrc),
    'only rows carrying a handle (intermediate stops) are draggable');
  // A grab is not a reorder until it moves: tap-to-center and the name's
  // double-click rename survive on the same surface.
  t.assert(/var STOP_DRAG_THRESHOLD_PX = \d+;/.test(roSrc)
    && /if \(_stopDragPending && !_stopDragEl\) \{[\s\S]{0,220}?if \(dy < STOP_DRAG_THRESHOLD_PX\) return;[\s\S]{0,80}?_latchStopDrag\(\);/.test(roSrc),
    'a grab only becomes a drag past a movement threshold (a tap stays a tap)');
  t.assert(/function _latchStopDrag\(\)[\s\S]{0,300}?_stopDragEl\.classList\.add\('mp-stop--dragging'\)/.test(roSrc),
    'latching the drag is what lifts the row');
  t.assert(/_stopDragPending = null;/.test(roSrc)
    && /_stopDragPending = \{ row: row, y:/.test(roSrc),
    'the pending grab is tracked and cleared with the drag state');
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
  var roCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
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
  var roDict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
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

  // ── 3b. Return-to-caller dismissal hook (user request) ──────────────
  // Favourites/Discovery "Create route" opens the map from an item detail
  // subpanel. The SHELL asks the active panel before it leaves it
  // (beforeShellNav), so dismissing the map (✕/ESC → intent 'close') re-opens
  // the item detail via props.onMapClosed instead of dropping on the base
  // list / closing the inspector. Back ('back') restores the pushed panel
  // instead, so the callback must not run there. Each call routes through the
  // real panel hook — the panel no longer monkey-patches the inspector.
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
  var inspectorCloseBeforeMount = closeWin.globalRightInspector.close;
  // What the shell's close does once the guard allows it: tear the panel down
  // (InspectorSlot.close → unmountCurrent → panel.unmount).
  var closeProceed = function () { closeCalls++; closeWin.MapPanel.unmount(); };
  var closeSlot = createSlotEl();
  closeSlot.closest = function () { return fullWrapper; };
  closeWin.MapPanel.mount(closeSlot, {
    newRoute: true,
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }],
    transportMode: 'walk',
    onMapClosed: function () { restoredCalls++; }
  });
  t.equal(closeWin.MapPanel.getWaypoints().length, 1, 'close-hook mount still seeds the origin waypoint');
  t.equal(typeof closeWin.MapPanel.beforeShellNav, 'function',
    'the panel exposes the shell leave guard (beforeShellNav)');
  t.equal(closeWin.globalRightInspector.close, inspectorCloseBeforeMount,
    'mounting no longer replaces the inspector close() (the retired monkey-patch)');
  // Back restores the pushed panel, so the return-to-caller must NOT run.
  closeWin.MapPanel.beforeShellNav('back', function () { closeCalls++; });
  t.equal(closeCalls, 1, 'Back proceeds straight through when nothing is unsaved');
  t.equal(restoredCalls, 0, 'Back does not run onMapClosed (it restores the pushed panel)');
  // Dismissal (✕/ESC) runs it — after the close, like the shell does.
  closeWin.MapPanel.beforeShellNav('close', closeProceed);
  t.equal(closeCalls, 2, 'dismissal proceeds through the guard');
  t.equal(restoredCalls, 1, 'onMapClosed ran after the map closed');
  // The callback belongs to the mount: unmount() clears it (closeProceed()
  // unmounted the panel above), so a later dismissal cannot re-run it.
  closeWin.MapPanel.beforeShellNav('close', function () { closeCalls++; });
  t.equal(restoredCalls, 1, 'the return-to-caller does not survive the dismissal');
  closeWin.MapPanel.unmount();

  // ── 3c. Unsaved-changes guard on NEW routes (user request) ──────────
  // Creating a fresh route, adding waypoints, then pressing back/exit used
  // to silently drop everything — the guard only armed for saved-route edits
  // (_editRouteId). It now arms for every editable mount (new route AND
  // edit): Back and dismiss with unsaved waypoints ask first, the navigation
  // WAITS for the answer, and confirming runs it. The shell owns the ordering
  // (the guard runs before the back animation and before any teardown —
  // pinned in shell.tests.js); the panel owns the question. So the inspector
  // stubs below ask the ACTIVE panel's beforeShellNav exactly like
  // InspectorSlot does, and 'back'/'close' are called on the hook.
  console.log('\n3c. Unsaved-changes guard on new routes');
  var nrCloseCalls = 0;
  var nrBackCalls = 0;
  var nrDialogs = [];
  var nrHolder = {};  // the harness window, assigned after loadMapPanel returns
  function nrAsk(intent, proceed) {
    nrHolder.win.MapPanel.beforeShellNav(intent, proceed);
  }
  function nrHarness() {
    return loadMapPanel({
      globalRightInspector: {
        close: function () { nrAsk('close', function () { nrCloseCalls++; }); },
        goBack: function () { nrAsk('back', function () { nrBackCalls++; }); },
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
  nrHolder.win = nrWin;
  var nrSlot = createSlotEl();
  nrSlot.closest = function () { return fullWrapper; };
  var nrInspectorClose = nrWin.globalRightInspector.close;
  // New route seeded with the origin waypoint — baseline == current, so
  // closing right away must NOT warn.
  nrMountNewRoute(nrWin, nrSlot);
  t.equal(nrWin.globalRightInspector.close, nrInspectorClose,
    'mounting leaves the inspector close() alone (the retired monkey-patch)');
  nrWin.globalRightInspector.close();
  t.equal(nrCloseCalls, 1, 'closing an unchanged new route does not warn');
  t.equal(nrDialogs.length, 0, 'no confirm dialog for an unchanged new route');
  // Back is guarded: add a waypoint → now unsaved; going back must ask, and
  // the navigation must NOT run while the dialog is open.
  nrWin.MapPanel.addWaypoint(40.1, -3.1, 'Creek');
  nrWin.globalRightInspector.goBack();
  t.equal(nrDialogs.length, 1, 'going back with unsaved waypoints shows the confirm dialog');
  t.equal(nrBackCalls, 0, 'the navigation waits until the user confirms (no back-then-ask)');
  t.equal(nrDialogs[0].type, 'danger', 'the dialog is the discard confirmation (danger)');
  t.equal(nrDialogs[0].title, 'Discard route changes?', 'dialog title matches the discard copy');
  nrDialogs[0].onConfirm();
  t.equal(nrBackCalls, 1, 'confirming proceeds with the navigation');
  nrWin.MapPanel.unmount();
  // Dismissal (✕/ESC) path with unsaved waypoints.
  var nrWin2 = nrHarness();
  nrHolder.win = nrWin2;
  var nrSlot2 = createSlotEl();
  nrSlot2.closest = function () { return fullWrapper; };
  nrMountNewRoute(nrWin2, nrSlot2);
  nrWin2.MapPanel.addWaypoint(40.2, -3.2, 'Meadow');
  nrWin2.globalRightInspector.close();
  t.equal(nrDialogs.length, 2, 'closing a new route with added waypoints shows the confirm dialog');
  t.equal(nrCloseCalls, 1, 'the close waits until the user confirms');
  // Declining (the dialog's cancel just closes it — proceed is never called)
  // must leave the panel exactly as it was, still guarded.
  t.equal(nrWin2.MapPanel.getWaypoints().length, 2,
    'declining the discard confirmation keeps the draft waypoints');
  nrWin2.globalRightInspector.close();
  t.equal(nrDialogs.length, 3, 'the guard re-arms for a second dismissal attempt');
  t.equal(nrCloseCalls, 1, 'still no close while the user has not decided');
  nrDialogs[2].onConfirm();
  t.equal(nrCloseCalls, 2, 'confirming proceeds with the close');
  // One-shot per mount: the guard is asked once per navigation, not once per
  // panel — but nothing is left armed after the panel is unmounted.
  nrWin2.MapPanel.unmount();
  // Read-only viewers have nothing to lose and never see the dialog.
  var roWin = nrHarness();
  nrHolder.win = roWin;
  var roSlot = createSlotEl();
  roSlot.closest = function () { return fullWrapper; };
  roWin.MapPanel.mount(roSlot, {
    readOnly: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'A', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'B', type: 'destination' }
    ]
  });
  var roDialogsBefore = nrDialogs.length;
  roWin.globalRightInspector.goBack();
  t.equal(nrBackCalls, 2, 'a read-only route viewer navigates straight through');
  t.equal(nrDialogs.length, roDialogsBefore, 'a read-only viewer never sees the discard dialog');
  roWin.MapPanel.unmount();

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
  var noEtaSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  t.assert(noEtaSrc.indexOf('mp-wp-eta') === -1,
    'no dead .mp-wp-eta markup remains (the transport-speed table now feeds the duration estimate, not a per-row ETA)');

  // ── 5d. An imported TRACK: activity, measured stats, route-length legs ─
  console.log('\n5d. Imported-track activity, stats and stop distances');
  // A GPX/KML track arrives as geometry with its own elevation and NO routing
  // summary (no routing call ran). Three things used to break on the editor
  // mount that opens it: the activity fell back to the transport default
  // (⛰️ Hiking for a run), all four stats cells stayed at '--', and the stop
  // legs were chord lengths (3.9 km across a 14.4 km loop).
  var trackRecord = {
    id: 'r-track', name: 'TRAIL CORTO', activity: 'running',
    distance: 14.4, duration: 11520, ascent: 187, descent: 228,
    transportMode: 'walk'
  };
  var trackFeature = {
    geometry: { coordinates: [[-3.0, 40.0, 621], [-3.1, 40.0, 700], [-3.1, 40.1, 681]] },
    properties: { source: 'gpx-import', points: 3 }
  };
  var trackWps = [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'Finish', type: 'dest' }
  ];
  var trackWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function () {},
    SavedRoutesPanel: { getRoutes: function () { return [trackRecord]; } },
  });
  var trackSlot = createElevSlotEl();
  trackWin.MapPanel.mount(trackSlot, {
    routeId: 'r-track', routeName: trackRecord.name, activity: 'running',
    transportMode: 'walk', routeFeature: trackFeature, waypoints: trackWps,
  });
  t.assert(String(trackSlot.innerHTML).indexOf('mp-activity-pill-label">Running') !== -1
    && String(trackSlot.innerHTML).indexOf('mp-pill-ico') !== -1,
    'the imported route keeps its activity (Running, not the Hiking transport default), with the run glyph beside the label');
  t.assert(/^14[.,]4 km$/.test(String(trackSlot._els['#mp-preview-dist'].textContent)),
    'the distance cell shows the record\'s measured 14.4 km instead of the -- placeholder');
  t.assert(/^~3h 12m$/.test(String(trackSlot._els['#mp-preview-dur'].textContent)),
    'the duration cell shows the stored 3h 12m');
  t.assert(/^\+187 m$/.test(String(trackSlot._els['#mp-preview-elev'].textContent)),
    'the ascent cell shows the stored +187 m');
  t.assert(/^228 m$/.test(String(trackSlot._els['#mp-preview-desc'].textContent)),
    'the descent cell shows the stored 228 m');
  var trackStops = String(trackSlot._els['#mp-route-stops'].innerHTML);
  // The L-shaped line is ~19.6 km; the two ends are only ~14.0 km apart.
  t.assert(/19[.,]6 km total/.test(trackStops),
    'the stop total is measured ALONG the drawn route (~19.6 km), not the straight hop');
  t.assert(trackStops.indexOf('14[.,]0 km total') === -1 && trackStops.indexOf('14.0 km total') === -1,
    '...and the chord length is not offered as the route\'s total');
  trackWin.MapPanel.unmount();

  // No saved record (a fresh ingest): the GEOMETRY itself is measured, so the
  // cells still fill instead of sitting empty beside a drawn profile.
  var geomWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  var geomSlot = createElevSlotEl();
  geomWin.MapPanel.mount(geomSlot, {
    routeName: 'Fresh track', activity: 'running', transportMode: 'walk',
    routeFeature: trackFeature, waypoints: trackWps,
  });
  t.assert(/^19[.,]6 km$/.test(String(geomSlot._els['#mp-preview-dist'].textContent)),
    'without a stored record the line\'s own length fills the distance cell');
  t.assert(/^\+79 m$/.test(String(geomSlot._els['#mp-preview-elev'].textContent)),
    '...and its real elevation gain (+621 → 700 → 681 = +79 m) fills the ascent cell');
  geomWin.MapPanel.unmount();

  // ── 5e. Map-panel import keeps the TRACK's line and measured stats ───
  console.log('\n5e. Map-panel track import keeps geometry');
  // A GPX track is a LINE plus its stops. The Map panel used to ingest only
  // `f.wps`, so a 14 km loop collapsed to a straight hop between two pins and
  // the file's own profile vanished. Drive the real ⋮ Import action with a
  // track flow and assert the measured numbers + the line survive.
  var importToasts = [];
  var importOpts = null;
  var importWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function (m) { importToasts.push(String(m)); },
    RouteImporter: {
      MAX_WAYPOINTS: 1000,
      start: function (opts) { importOpts = opts; return { close: function () {} }; },
    },
  });
  var importSlot = createElevSlotEl();
  var importItem = {
    _listeners: {},
    getAttribute: function (k) { return k === 'data-action' ? 'import-route' : null; },
    addEventListener: function (type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    // A real DOM click invokes the listener with the ELEMENT as `this` — the
    // panel's item handlers read the action off `this`, so preserve that.
    fire: function (type) {
      var self = this;
      (this._listeners[type] || []).forEach(function (fn) { fn.call(self, { preventDefault: function () {} }); });
    },
  };
  var importBaseQsa = importSlot.querySelectorAll;
  importSlot.querySelectorAll = function (sel) {
    return sel === '#mp-more-popover .mp-popover-item' ? [importItem] : importBaseQsa.call(importSlot, sel);
  };
  importWin.MapPanel.mount(importSlot, { newRoute: true, waypoints: [] });
  importItem.fire('click');
  t.assert(importOpts && typeof importOpts.onConfirm === 'function',
    'the ⋮ Import action opens the shared importer');
  importOpts.onConfirm({
    kind: 'track', trackPts: 3, km: 19.6, ascent: 79, descent: 19, durMin: 240,
    transportMode: 'walk',
    wps: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Finish', type: 'dest' },
    ],
    routeFeature: {
      geometry: { coordinates: [[-3.0, 40.0, 621], [-3.1, 40.0, 700], [-3.1, 40.1, 681]] },
      properties: { source: 'gpx-import', points: 3 },
    },
  });
  t.equal(importWin.MapPanel.getWaypoints().length, 2, 'the track\'s own stops become the route stops');
  t.assert(/^19[.,]6 km$/.test(String(importSlot._els['#mp-preview-dist'].textContent)),
    'the distance cell carries the import\'s measured length, not the straight hop');
  t.assert(/^\+79 m$/.test(String(importSlot._els['#mp-preview-elev'].textContent)),
    '...the measured ascent from the file\'s elevation');
  t.assert(/^~4h$/.test(String(importSlot._els['#mp-preview-dur'].textContent)),
    '...and the duration at the import\'s own pace (240 min)');
  t.assert(/2\s+stops\s+·\s+3\s+points/i.test(importToasts.join('|')),
    'the toast reports a track as stops + points (not "waypoints imported")');
  importWin.MapPanel.unmount();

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
  var mpSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // Edit mode renames the CTA to "Update Route" (data-i18n + visible text).
  t.assert(/panel\.map\.updateRoute/.test(mpSrc) && /'Update Route'/.test(mpSrc)
    && /data-i18n="' \+ \(_editRouteId \? 'panel\.map\.updateRoute'/.test(mpSrc),
    'edit mode uses panel.map.updateRoute on the LABEL span, next to a stroke icon');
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

  var mpCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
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
  var mpSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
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
  var mpDemoSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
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
  t.assert(/id="mp-clear-route-btn"[^>]*><span class="mp-cta-ico"[\s\S]{0,400}?data-i18n="panel\.map\.clearRoute">Clear route<\/span><\/button>/.test(mpSrc),
    'Clear route lives on the route-details page as its destructive CTA (inline bin SVG + its own label span, so the i18n pass cannot eat the icon)');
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
  // Sidebar collapse (user request): the OLD grip — a `.collapsed` class written
  // onto #mp-sidebar itself — stays retired. Collapsing is expressed as ONE
  // class on .mp-body, which is what lets the grid track own the rail width and
  // what keeps the read-only rules (which hide the sidebar wholesale) intact.
  t.assert(/\.mp-sidebar-grip \{/.test(mapPanelCss) && !/\.mp-sidebar\.collapsed/.test(mapPanelCss)
    && !/\.mp-sidebar-head/.test(mapPanelCss),
    'the collapse control exists (the edge grip), and neither the retired #mp-sidebar.collapsed mechanism nor the retired head row comes back');
  // Inner components get breathing room (user request): the outer sidebar
  // gap and the .mp-sidebar-content gap both carry the increased values.
  t.assert(/\.mp-sidebar\s*\{[^}]*gap:\s*12px/.test(mapPanelCss),
    'sidebar container gap stays the tightened 12px (the 20px row was the old figure)');
  t.assert(/\.mp-sidebar-content\s*\{[^}]*gap:\s*14px/.test(mapPanelCss),
    'sidebar inner components spaced with a 14px gap (tightened: borders already separate them)');
  t.assert(/\.mp-poi-body\s*\{[^}]*flex-direction:\s*column/.test(mapPanelCss)
    && /\.mp-poi-name\s*\{[^}]*text-overflow:\s*ellipsis/.test(mapPanelCss)
    && /\.mp-poi-label[^{]*\{[^}]*text-overflow:\s*ellipsis/.test(mapPanelCss),
    'the POI row is a multi-line column, and EACH line ellipsises on its own');
  // EVERY ROW WEARS ITS TYPE'S TINT (user report 2026-11-28: "it is not showing
  // the correct tint" — a food row and a water row both painted the same
  // hardcoded violet). The writer puts the catalog's tint on the row and the
  // stylesheet reads it, so the bar, the icon box and the glyph are one
  // reading; an untyped row keeps the old violet through the fallback.
  t.assert(/\.mp-poi\s*\{[^}]*--mp-poi-tint:\s*var\(--violet/.test(mapPanelCss)
    && /\.mp-poi-bar\s*\{[^}]*color-mix\(in srgb, var\(--mp-poi-tint\)/.test(mapPanelCss)
    && /\.mp-poi-icon\s*\{[^}]*color:\s*var\(--mp-poi-tint\)[^}]*color-mix\(in srgb, var\(--mp-poi-tint\)/.test(mapPanelCss),
    'the row bar and icon box tint from --mp-poi-tint (violet only as the untyped fallback)');
  t.assert(/function _mpPoiTintAttr\(info\)/.test(mpSrc)
    && /\[0-9a-f\]\{3,8\}/.test(mpSrc)
    && /' style="--mp-poi-tint:' \+ tint/.test(mpSrc)
    && (mpSrc.match(/_mpPoiTintAttr\(/g) || []).length >= 4,
    'only a validated hex from the catalog may reach the style attribute, on the viewer row and both editor rows');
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
  t.assert((mpSrc.match(/id="mp-sidebar-toggle"/g) || []).length === 1
    && (mpSrc.match(/sidebarToggle\.addEventListener\('click'/g) || []).length === 1
    && /class="mp-sidebar-grip" id="mp-sidebar-toggle"/.test(mpSrc)
    && !/mp-sidebar-head/.test(mpSrc),
    'exactly one sidebar toggle — the edge grip — wired once, with no second control and no header row');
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
  t.assert(/@media \(max-width: 960px\) \{[\s\S]*?\.mp-body\.td-side-drawer-layout \{ grid-template-columns: minmax\(0, 1fr\) clamp\(215px, 28%, 300px\); \}/.test(mapPanelCss)
    && /@media \(max-width: 560px\) \{[\s\S]*?\.mp-body\.td-side-drawer-layout \{ grid-template-columns: minmax\(0, 1fr\) clamp\(150px, 38%, 220px\); \}/.test(mapPanelCss),
    'the narrow blocks only narrow the sidebar grid column');
  t.assert(/\.mp-body\.mp-body--collapsed \{ grid-template-columns: minmax\(0, 1fr\) 45px; \}/.test(mapPanelCss),
    'the rail width comes from that one body class, not per-breakpoint copies');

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
  t.assert(/grid-template-areas:[\s\S]{0,80}?"num icon \. dist"[\s\S]{0,80}?"instr instr instr instr"/.test(narrowBlock),
    'narrow rows are a two-row grid: identity line, then the instruction line');
  for (const [area, owner] of [['num', 'mp-route-step-num'], ['icon', 'mp-route-step-icon'], ['dist', 'mp-route-step-dist'], ['instr', 'mp-route-step-instr']]) {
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

  // User report (2026-11-26): "if I go to the map view and go back, the
  // navigation bar shows like this" — the sheet head kept BOTH its own
  // ← / title / ✕ and the map's relocated toolbar header, because collapsing
  // back to the card restored only the title block. Behavioral: a condensed
  // render must remove the header left in the shared head.
  (function () {
    var dropWin = loadMapPanel({
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function () {},
    });
    var removedHeaders = 0;
    var staleHeader = { parentNode: { removeChild: function (n) { if (n === staleHeader) removedHeaders++; } } };
    var head = { querySelector: function (sel) { return sel === '.mp-header' ? staleHeader : null; } };
    var dropSlot = createTabSlotEl();
    dropSlot.closest = function (sel) {
      if (sel === '.rail-sheet-panel') {
        return { querySelector: function (s) { return s === '.rail-sheet-head' ? head : null; } };
      }
      if (sel === '.rail-sheet-wrapper') return { classList: { contains: function () { return false; } } };
      return null;
    };
    dropWin.MapPanel.mount(dropSlot, {});
    t.equal(removedHeaders, 1,
      'collapsing back to the card removes the header it left in the sheet head (one header row, not two)');
    t.assert(/function _dropRelocatedHeader\(\)[\s\S]{0,900}?_headerHostEl = null;/.test(mpSrc),
      '...and re-points the toolbar bindings at the slot (the head no longer hosts them)');
    dropWin.MapPanel.unmount();
  })();

  // The Details-and-Elevation strip moved to the SHARED component
  // (js/route-details.mjs) so a second surface can mount the identical thing:
  // the strip's markup/formatting assertions follow it to its home, while the
  // panel keeps asserting the delegation — that it renders and drives that
  // component rather than keeping a local copy.
  var rdSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-details.mjs'), 'utf8');

  // ── 12c. Route head (title) + header activity picker + calc-time profile ─
  // User request (system redesign): the activity picker is the route's
  // persistent identity + pace and now lives in the HEADER toolbar; the bottom
  // Details route-head keeps only the editable title. The route algorithm
  // (transport) is chosen at Calculate time via a compact "Route by" pill.
  console.log('\n12c. Route head (editable title) + header activity picker + calc-time route profile');
  t.assert(/class="mp-route-head"/.test(rdSrc) && /mp-route-title-input/.test(rdSrc)
    && /mp-details-body/.test(rdSrc)
    && !/for="mp-activity-pill"/.test(rdSrc),
    'the route-head block holds the editable title and NO activity picker (moved to the header)');
  t.assert(/id="mp-activity-wrap"/.test(mpSrc)
    && /id="mp-activity-pill"/.test(mpSrc) && /id="mp-activity-popover"/.test(mpSrc)
    && /data-i18n="panel\.map\.activityLabel"/.test(mpSrc),
    'the activity picker pill + popover radiogroup lives in the header toolbar (not the collapsed Details)');
  t.assert(/ROUTE_ACTIVITIES = \[[\s\S]*?value: 'hiking'[\s\S]*?value: 'cycling'/.test(mpSrc),
    'the activity catalog spans the canonical activities (hiking…cycling)');
// The custom-activity half of this assertion used to name the legacy flat key
  // (customActivityName) — i.e. it pinned the reader to the STORE, which is how a
  // picker kept offering an activity the writer had already renamed (D20). It is
  // repinned to the owner, because the intent was always 'honours the saved custom
  // activity', and the store was never the point.
  t.assert(/CustomActivity\.read/.test(mpSrc) && !/getItem\('customActivityName'\)/.test(mpSrc)
    && /data-custom-name/.test(mpSrc),
    'the picker honours a saved custom activity (read through the ONE owner, not the legacy flat key)');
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
  const i18nSrcRH = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  ['activityLabel', 'routeTitlePlaceholder', 'routeByLabel'].forEach((k) => {
    const reRH = new RegExp("'panel\\.map\\." + k + "'");
    t.assert(reRH.test(i18nSrcRH) && i18nSrcRH.split(reRH).length - 1 >= 2,
      'i18n key panel.map.' + k + ' present in EN + ES');
  });

  // ── 12d. Activity popover filters by tdActivityAvailable ────────────
  // Built-in activities are gated by the canonical availability checker, and
  // the custom activity appears only when tdActivityAvailable('custom') is
  // true (plugin enabled + definition present).
  console.log('\n12d. Activity popover filters by tdActivityAvailable');
  var availStore = { walk: true, hike: true, run: true, cycle: true, custom: false };
  var availWin = loadMapPanel({
    tdActivityAvailable: function (id) { return !!availStore[id]; },
    tdLoadCustomActivity: function () { return null; }
  });
  var availSlot = createSlotEl();
  availSlot.closest = function () { return fullWrapper; };
  availWin.MapPanel.mount(availSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
  ]});
  var availHtml = String(availSlot._innerHTML);
  var popStart = availHtml.indexOf('id="mp-activity-popover"');
  var popHtml = availHtml.slice(popStart, availHtml.indexOf('id="mp-more-wrap"', popStart));
  t.assert(popHtml.indexOf('data-map-activity="hiking"') !== -1
    && popHtml.indexOf('data-map-activity="walking"') !== -1
    && popHtml.indexOf('data-map-activity="running"') !== -1
    && popHtml.indexOf('data-map-activity="cycling"') !== -1,
    'all four built-in activities render when available');
  t.assert(popHtml.indexOf('data-map-activity="custom"') === -1,
    'custom is hidden when tdActivityAvailable("custom") is false');

  // Disable hiking: it drops from the popover.
  availStore.hike = false;
  availWin.MapPanel.unmount();
  var availSlot2 = createSlotEl();
  availSlot2.closest = function () { return fullWrapper; };
  availWin.MapPanel.mount(availSlot2, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
  ]});
  var availHtml2 = String(availSlot2._innerHTML);
  var popStart2 = availHtml2.indexOf('id="mp-activity-popover"');
  var popHtml2 = availHtml2.slice(popStart2, availHtml2.indexOf('id="mp-more-wrap"', popStart2));
  t.assert(popHtml2.indexOf('data-map-activity="hiking"') === -1,
    'a disabled built-in activity (hike=false) is excluded from the popover');
  t.assert(popHtml2.indexOf('data-map-activity="walking"') !== -1,
    'available activities remain when one is disabled');

  // Enable custom with a name: it appears.
  availStore.custom = true;
  var customWin = loadMapPanel({
    tdActivityAvailable: function (id) { return !!availStore[id]; },
    tdLoadCustomActivity: function () { return { name: 'Kayaking', intensity: 'high' }; },
    localStorage: {
      getItem: function (k) { return k === 'customActivityName' ? 'Kayaking' : null; },
      setItem: function () {}, removeItem: function () {}
    }
  });
  var customSlot = createSlotEl();
  customSlot.closest = function () { return fullWrapper; };
  customWin.MapPanel.mount(customSlot, { newRoute: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
  ]});
  var customHtml = String(customSlot._innerHTML);
  var popStart3 = customHtml.indexOf('id="mp-activity-popover"');
  var popHtml3 = customHtml.slice(popStart3, customHtml.indexOf('id="mp-more-wrap"', popStart3));
  t.assert(popHtml3.indexOf('data-map-activity="custom"') !== -1
    && popHtml3.indexOf('data-custom-name="Kayaking"') !== -1,
    'custom activity renders when tdActivityAvailable("custom") is true and a name exists');
  availWin.MapPanel.unmount();
  customWin.MapPanel.unmount();

  // ── 13. Fresh drill-in boots the map (SavedRoutes → Edit blank-map fix) ─
  // On every mount the map boot guard (_mapInitialized) + pending init timer
  // are reset, so a re-mounted panel (e.g. Saved Routes → Edit) re-boots the
  // ── Waypoint point-type feature (user request) ──
  // The ⋮ waypoint menu offers "Set type": an icon picker (landmark, water
  // source, …) plus a custom type. Stored on the waypoint and persisted via
  // saveRoute.
  console.log('\n12b. Waypoint point-type picker (icon grid + custom)');
  var mpTypeSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  var i18nDict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  var routeImporterSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-importer.mjs'), 'utf8');
  // The catalog is canonical in the shared route-presentation module
  // (js/route-ui-helpers.mjs → window.RouteUiHelpers) so the Map panel picker
  // and the Trip Designer's applied-route waypoint badge share ONE vocabulary;
  // the panel reads it from that bridge instead of keeping a local copy.
  var routeHelpersSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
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
    'route stops and POIs render direct action buttons (edit / delete)');
  t.assert(!/mp-weather-btn|_openWeather|_weatherUrl|mp-step-forecast/.test(mpTypeSrc),
    'no row carries a weather button (removed per UI request)');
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
  t.assert(/function _ingestImportedWaypoints\(wps, imported\) \{[\s\S]*?_routeFeature = feature;[\s\S]*?_syncRouteRoles\(\);[\s\S]*?_updateStats\(\);[\s\S]*?_drawRoutePolyline\(feature\);[\s\S]*?_pushElevationData\(feature\);[\s\S]*?_renderElevationChart\(\);/.test(mpTypeSrc),
    'imported waypoints trigger the elevation-chart render (real <ele>/altitude data)');
  t.assert(/if \(isFull\) \{[\s\S]*?_evaluateElevationVisibility\(\);\s*\/\/ Draw the profile from real per-waypoint elevation[\s\S]*?_renderElevationChart\(\);/.test(mpTypeSrc),
    'render draws the elevation profile from waypoint elevation without an ORS call');
  // Elevation strip is ALWAYS visible in the full view (user request): a
  // collapsed header bar hugs the bottom of the map, no display:none gating,
  // and without real per-point elevation the expanded chart shows an honest
  // empty-state — never a fabricated placeholder profile. The strip itself is
  // the SHARED component now, so these read its source; the panel's half is the
  // delegation assertions right below them.
  t.assert(/<div class="mp-details' \+ \(collapsed \? ' collapsed' : ''\) \+ '" id="' \+ ids\.root \+ '">/.test(rdSrc)
    && /root: 'mp-details'/.test(rdSrc) && !/ids\.root \+ '" style="display/.test(rdSrc),
    'the strip renders its root id without display:none (always visible in full view)');
  t.assert(/' collapsed'/.test(rdSrc) && /o\.collapsed !== false/.test(rdSrc),
    'the strip is collapsed by default (and expandable)');
  t.assert(/ids\.body/.test(rdSrc) && /class="mp-details-body"/.test(rdSrc),
    'the strip renders a body holding the collapse-toggleable content');
  t.assert(/class="mp-elevation-empty" id="' \+ ids\.empty/.test(rdSrc),
    'the honest empty state is part of the strip markup');
  t.assert(/panel\.map\.elevationEmpty/.test(rdSrc)
    && /'panel\.map\.detailsAndElevation': 'Details and Elevation'/.test(i18nDict)
    && /'panel\.map\.detailsAndElevation': 'Detalles y elevación'/.test(i18nDict),
    'the heading + empty-state copy carry the canonical i18n keys (EN + ES parity)');
  t.assert(/panel\.map\.elevationEmpty/.test(rdSrc) && /panel\.map\.elevationEmpty/.test(i18nDict),
    'empty-state copy uses a dedicated i18n key');
  // …and the panel renders + drives THAT component instead of a local copy.
  t.assert(/_rdBuildHtml\(\{/.test(mpTypeSrc) && !/class="mp-details collapsed"/.test(mpTypeSrc),
    'the panel renders the SHARED strip (no second copy of the markup)');
  t.assert(/_rdAttach\(slotEl, \{/.test(mpTypeSrc),
    'the panel attaches the shared strip so its disclosure + hover are the component\'s');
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
  const elevCssSrc = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
  t.assert(/\.mp-elevation-empty\s*\{[^}]*justify-content: center/.test(elevCssSrc),
    'CSS defines the elevation empty-state style');
  // Details header bar: space-between (title left, chevron right) with a VISIBLE down chevron
  // that flips up when expanded — not the old transparent grip strip
  // (color:transparent / font-size:0 must be gone).
  t.assert(/\.mp-details-header \{[^}]*justify-content: space-between/.test(elevCssSrc),
    'Details header is justified space-between');
  t.assert(/\.mp-details-header h4 \{[^}]*white-space: nowrap/.test(elevCssSrc),
    'Details heading stays on one line (nowrap)');
  // The strip's SURFACE is blue (user request: "#mp-details-body too dark").
  // The body paints nothing of its own, so what the user sees behind it is the
  // .mp-details rule — that is where the tint has to live, and it must stay
  // blue-dominant rather than drifting back to near-black. The declaration is
  // multi-value (an accent gradient over --glass-strong), so the tint is read
  // from the whole `background:` declaration, never from one rgba on one line.
  const bgDeclaration = (css, ruleRe) => {
    const rule = (css.match(ruleRe) || [''])[0];
    const decl = /background:\s*([^;]+);/.exec(rule);
    return decl ? decl[1] : '';
  };
  const hasBlueLeadingFill = (decl) => {
    const re = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/g;
    let m;
    while ((m = re.exec(decl))) {
      if (Number(m[3]) > Number(m[1]) && Number(m[3]) > Number(m[2])) return true;
    }
    return false;
  };
  const detailsBase = (elevCssSrc.match(/(?:^|\n)\.mp-details \{[^}]*\}/) || [''])[0];
  t.assert(hasBlueLeadingFill(bgDeclaration(elevCssSrc, /(?:^|\n)\.mp-details \{[^}]*\}/)),
    'the Details strip rides a BLUE surface (blue channel leads), not near-black',
    bgDeclaration(elevCssSrc, /(?:^|\n)\.mp-details \{[^}]*\}/));
  t.assert(!/rgba\(9,\s*10,\s*15/.test(detailsBase),
    'the retired near-black strip background is gone', detailsBase);
  t.assert(hasBlueLeadingFill(bgDeclaration(elevCssSrc, /(?:^|\n)\.mp-details:hover \{[^}]*\}/)),
    '...and its hover keeps the same tint (a darker hover would undo it on the pointer)',
    bgDeclaration(elevCssSrc, /(?:^|\n)\.mp-details:hover \{[^}]*\}/));
  // The disclosure BAR's REST fill is the app's glass token, never a solid
  // accent plate (user report: "the bg blue doesn't match the app"): across the
  // product the accent is the INTERACTION colour — it tints a control on hover /
  // active — so a rest-state rgba(6,182,212) fill made this the one solid cyan
  // surface in the app. The accent must arrive on hover, as the rail grip's pair.
  const headerDecl = bgDeclaration(elevCssSrc, /(?:^|\n)\.mp-details-header \{[^}]*\}/);
  t.assert(/var\(--glass/.test(headerDecl) && !/rgba\(6,\s*182,\s*212/.test(headerDecl),
    'the Details bar REST fill is the app glass token, not a solid accent plate', headerDecl);
  const headerHoverRule = (elevCssSrc.match(/(?:^|\n)\.mp-details-header:hover \{[^}]*\}/) || [''])[0];
  t.assert(/background:\s*rgba\(6,\s*182,\s*212,\s*0\.10\)/.test(headerHoverRule)
    && /border-color:\s*rgba\(6,\s*182,\s*212,\s*0\.35\)/.test(headerHoverRule),
    '...and the rail grip accent pair (fill + border) arrives on hover', headerHoverRule);
  // The body itself must stay a pure layout box: a background here would sit on
  // top of the tinted surface and could re-darken exactly what was fixed.
  const detailsBodyRule = (elevCssSrc.match(/(?:^|\n)\.mp-details-body \{([^}]*)\}/) || ['', ''])[1];
  t.assert(detailsBodyRule && !/background/.test(detailsBodyRule),
    'the body paints no background of its own (it shows the tinted strip)', detailsBodyRule);
  // The chevron now takes its colour AND its 28px box from the canonical
  // .panel-icon-btn-sm primitive (it used to carry no box of its own at all —
  // measured 8x10px), so the panel rule must not re-introduce a bare
  // transparent/font-size:0 grip, and must keep the rotation.
  t.assert(/class="panel-icon-btn-sm mp-details-collapse-btn"/.test(rdSrc)
    && !/color: transparent; font-size: 0/.test(elevCssSrc)
    && /\.mp-details\.collapsed \.mp-details-collapse-btn \{[^}]*rotate\(180deg\)/.test(elevCssSrc),
    'collapse chevron is visible (no transparent grip) and rotates to up when collapsed');
  // Chevron on the RIGHT (user request: the canonical label-left / control-right
  // row). It is a SIBLING of the label wrapper — inside it, the leading edge of
  // the header would win and the chevron would sit against the title again.
  // The component builds the strip by concatenation, so the ordering is read
  // from the source: label wrapper first, then the dismissible chevron, with no
  // button inside the label wrapper.
  // …read from the BUILDER (the id table near the top of the module names the
  // chevron first, so a whole-file index search would compare the wrong pair).
  var rdBuilderSrc = rdSrc.slice(rdSrc.indexOf('export function buildRouteDetailsHtml'),
    rdSrc.indexOf('export function paintRouteStats'));
  var labelAt = rdBuilderSrc.indexOf('mp-details-header-label');
  var labelClose = rdBuilderSrc.indexOf('</div>', labelAt);
  var labelInner = rdBuilderSrc.slice(labelAt, labelClose);
  var chevronAt = rdBuilderSrc.indexOf('mp-details-collapse-btn');
  t.assert(labelAt !== -1 && labelClose > labelAt && labelInner.indexOf('<button') === -1
    && chevronAt > labelClose && rdBuilderSrc.indexOf('</button>', chevronAt) > chevronAt,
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
    && /makeWaypointMarker\(L, wp\.lat, wp\.lon, markerNum, markerColor, markerIcon, markerTip, \{ permanent: false/.test(mpTypeSrc)
    && /var roleIcon = isFirstWp \? _mpStartGlyph\(16, '#0b0f19'\) : \(isLastWp \? '🏁' : null\);/.test(mpTypeSrc)
    && /var markerIcon = roleIcon \|\| \(ptInfo \? ptInfo\.svg : null\);/.test(mpTypeSrc),
    'marker icon = role glyph for first (drawn start) / flag for last, else the type\u2019s stroke glyph, else number');
  t.assert(/makeWaypointMarker\(L, wp\.lat, wp\.lon, markerNum, markerColor, markerIcon, markerTip, \{ permanent: false, direction: 'top'/.test(mpTypeSrc),
    'waypoint labels are tap/hover-only, not pinned over the map');
  t.assert(/clearTypeBtn\.style\.display = \(wp\.pointType \|\| wp\.customPointType\) \? '' : 'none'/.test(mpTypeSrc),
    'the clear-type menu item shows only when the waypoint has a type');
  // Right-clicking an EXISTING waypoint is editing it, so "Add as Waypoint"
  // is hidden for that popover (user request); the bare-map right-click
  // handler re-shows it for empty spots. "Add as POI" is hidden too — you're
  // already on a place.
  t.assert(/addBtn = popover\.querySelector\('\[data-ctx-action=\"add-waypoint\"\]'\);\s*if \(addBtn\) addBtn\.style\.display = 'none';/.test(mpTypeSrc)
    && /addPoiBtn = popover\.querySelector\('\[data-ctx-action=\"add-poi\"\]'\);\s*if \(addPoiBtn\) addPoiBtn\.style\.display = 'none';/.test(mpTypeSrc),
    'marker right-click hides both "Add as Waypoint" and "Add as POI" (editing, not adding)');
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

  var mapViewSrc = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
  t.assert(/data-ctx-action="clear-waypoint-type"/.test(mapViewSrc)
    && /window\.MapPanel\.clearWaypointType\(ctIdx\)/.test(mapViewSrc),
    'MapView renders the clear-type item and dispatches to the panel bridge');
  // Edit type in the map marker context menu (user request): the FIRST action
  // above Copy Coordinates, shown only when right-clicking an EXISTING
  // waypoint, opens the same point-type picker as the sidebar "Set type"".
  // The comparison is anchored to the MARKUP, not to the first mention of the
  // attribute: the stylesheet names `data-ctx-action="copy-coords"` long before
  // the button does, so a document-wide indexOf compared the CSS block against
  // the menu and sliced away the very markup it was looking for.
  var editTypeAt = mapViewSrc.indexOf('data-ctx-action="edit-waypoint-type" role="menuitem"');
  var copyCoordsAt = mapViewSrc.indexOf('data-ctx-action="copy-coords" role="menuitem"');
  t.assert(editTypeAt !== -1 && copyCoordsAt !== -1 && editTypeAt < copyCoordsAt
    && /style="display:none;"/.test(mapViewSrc.slice(editTypeAt, copyCoordsAt)),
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
    && /window\.RouteImporter\.start\(\{[\s\S]*?onConfirm: function \(f\) \{[\s\S]*?_ingestImportedWaypoints\(f\.wps, f\)/.test(mpTypeSrc)
    && !/_importGpx\(\)/.test(mpTypeSrc) && !/_importKml\(\)/.test(mpTypeSrc),
    'MapPanel shows ONE "Import route" entry delegating to the shared RouteImporter (no separate GPX/KML items)');
  t.assert(routeImporterSrc.indexOf('.gpx,.xml,.kml,.kmz') !== -1
    && /\(\\.km\[lz\]\)\$\/i\.test\(String\(file && file\.name/.test(routeImporterSrc)
    && /window\.KmlParser\.parse/.test(routeImporterSrc)
    && /window\.GpxParser\.parse/.test(routeImporterSrc),
    'shared RouteImporter dispatches .kml/.kmz to KmlParser, other formats to GpxParser');
  t.assert(/'panel\.map\.importRoute': 'Import'/.test(i18nDict)
    && /'panel\.map\.importRoute': 'Importar'/.test(i18nDict),
    'unified import-route i18n label in EN + ES (no glyph: the item draws a stroke icon)');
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
  var mpBootSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  // The shared-map ownership registry — the POI marker group has to be declared
  // here or scripts/audit-map-overlay-ownership.mjs (a blocking gate) fails.
  var overlaySrc = readSrc(path.join(__dirname, '..', '..', 'js', 'components', 'map-leaflet', 'overlay-ownership.mjs'), 'utf8');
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
  t.assert(/else if \(_panelState\.waypoints\.length \|\| _focusPois\.length\) \{[\s\S]*?_fitToWaypoints\(\);[\s\S]*?setTimeout\(_fitToWaypoints, 500\);/.test(mpBootSrc)
    && /var _fitToWaypoints = function \(\) \{[\s\S]*?if \(_panelState\.waypoints\.length === 1\) \{[\s\S]*?setView\(\[sw\.lat, sw\.lon\], 13\)[\s\S]*?fitBounds\(m\._mpWpGroup\.getBounds\(\)/.test(mpBootSrc),
    'onReady fits any existing waypoints on open (single → zoom 13, multiple → fitBounds; re-fit at 500ms for the settling sheet); home only when empty');
  // A viewer handed places to POINT AT frames waypoints + those places, without
  // seeding them as stops (the duplicate-POI report of 2026-11-26): the focus
  // branch runs FIRST, so an opened POI chip is never framed by the single
  // waypoint's zoom 13 alone.
  t.assert(/if \(_focusPois\.length\) \{[\s\S]*?fitBounds\(\[\[minLa, minLo\], \[maxLa, maxLo\]\], \{ padding: \[30, 30\], maxZoom: 15 \}\)[\s\S]*?\} else if \(_panelState\.waypoints\.length === 1\)/.test(mpBootSrc),
    'focus places frame the open view together with the waypoints, before the single-waypoint fallback');
  // ONE pointed place is the frame (user report 2026-11-28: a place row's
  // "Mostrar en el mapa" opened the map, but on the route — the place it named
  // sat off to one side). The centring lives in the SHARED fit so the
  // sheet-settle refit and the sidebar toggle cannot slide it back off screen,
  // and it uses the rail preview's own zoom so both maps agree. Several pointed
  // places keep the fit-all behaviour above (the nearby-trails request).
  t.assert(/function _centerFocusedPoi\(\) \{[\s\S]*?if \(_focusPois\.length !== 1\) return false;[\s\S]*?setView\(\[fp\.lat, fp\.lon\], 15\)/.test(mpBootSrc),
    'a single pointed place is centred at the rail preview\'s zoom 15 (several keep fit-all)');
  t.assert(/function _fitMapToRoute\(\) \{[\s\S]*?_centerFocusedPoi\(\)\) return;[\s\S]*?var target = mi\._mpRoute \|\| mi\._mpWpGroup/.test(mpBootSrc),
    'the shared fit centres that place instead of the route, so every later refit stays on it');
  t.assert(/var _fitToWaypoints = function \(\) \{[\s\S]*?_centerFocusedPoi\(\)\) return;[\s\S]*?if \(_focusPois\.length\) \{/.test(mpBootSrc),
    'and a viewer whose route has no geometry gets the same single-place frame');

  // Inactive "+ Add Waypoint" button guides the user (user request): when no
  // waypoint is selected the button is greyed out, and clicking it must NOT
  // silently drop a waypoint at the map center. Instead it toasts that the
  // user should click on the map first (which sets the pending draft + makes
  // the button active).
  t.assert(/No pending waypoint — the button is in its inactive state\. Don't[\s\S]{0,40}?silently drop a waypoint at the map center/.test(mpBootSrc),
    'the else branch (no pending waypoint) no longer drops a waypoint at the map center');
  // The copy is now "Select a point on the map to add it" — the same string the
  // idle title and the visible hint line use (one sentence, three surfaces).
  t.assert(/panel\.map\.addWaypointClickFirst/.test(mpBootSrc)
    && /'Select a point on the map to add it'/.test(mpBootSrc),
    'inactive Add Waypoint click toasts the click-the-map-first hint (_t key + default)');
  t.assert(/_toast\(_t\('panel\.map\.addWaypointClickFirst'.*\)/.test(mpBootSrc),
    'the hint is shown as a toast (info) when the button has no pending waypoint');
  t.assert(/'panel\.map\.addWaypointClickFirst': 'Select a point on the map to add it'/.test(i18nDict)
    && /'panel\.map\.addWaypointClickFirst': 'Selecciona un punto en el mapa para añadirlo'/.test(i18nDict),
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
    && /function _clearRoute\(opts\) \{[\s\S]{0,300}?_clearFallbackRouteLine\(\)/.test(mpBootSrc),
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

  // Auto-route between waypoints: adding/removing waypoints schedules a
  // debounced LOCAL dashed preview update only. No automatic directions API
  // calls when adding waypoints (user request: do everything without APIs for
  // now). Manual Calculate Route still uses the explicit ORS path.
  t.assert(/function _scheduleAutoRoute/.test(mpBootSrc)
    && /_applyMissingRoutingKey\(\{ quiet: true \}\)/.test(mpBootSrc)
    && /_clearFallbackRouteLine\(\)/.test(mpBootSrc),
    'waypoint changes draw a local dashed preview immediately (no auto directions API)');
  t.assert(!/function _scheduleAutoRoute\(\)[\s\S]*?_calculateRoute\(_currentTransport\(\)/.test(mpBootSrc),
    'auto-route does not call the directions API');
  t.assert(/function _calculateRoute\(mode, opts\)/.test(mpBootSrc)
    && /opts = opts \|\| \{\};/.test(mpBootSrc)
    && /if \(!opts\.quiet\) _toast/.test(mpBootSrc),
    'manual/explicit route calculation keeps quiet-toast support');
  t.assert(/if \(_autoRouteTimer\) \{ clearTimeout\(_autoRouteTimer\); _autoRouteTimer = null; \}/.test(mpBootSrc),
    'clearing the route cancels a pending auto-route');
  var autoRouteCalls = mpBootSrc.split('_scheduleAutoRoute();').length - 1;
  t.assert(autoRouteCalls >= 3,
    'addWaypoint / removeWaypoint / insertWaypoint all schedule the auto-route (' + autoRouteCalls + ' call sites)');
  t.assert(/No automatic directions API calls when adding\/editing waypoints/.test(mpBootSrc),
    'auto-route source documents the no-API-on-waypoint-add decision');

  // Preview stats inside the bottom Details section (user request): distance,
  // est. duration, and elevation render from the drafted waypoints BEFORE any
  // route is calculated, so the user sees how the route is shaping up. The
  // block lives in the Details body (next to the route head + elevation chart),
  // shares the .mp-stat styling, and is populated by the same _updateStats /
  // _updateStatsFromRoute paths that drive the Route Statistics section.
  t.assert(/class="mp-details-body" id="' \+ ids\.body/.test(rdSrc)
    && /\+ ids\.body \+ '">';[\s\S]{0,3500}?<div class="mp-preview-stats/.test(rdSrc),
    'preview stats block renders inside the Details body');
  t.assert(/distance: 'mp-preview-dist'/.test(rdSrc) && /duration: 'mp-preview-dur'/.test(rdSrc)
    && /ascent: 'mp-preview-elev'/.test(rdSrc) && /descent: 'mp-preview-desc'/.test(rdSrc),
    'preview block exposes distance / duration / ascent / descent value cells');
  // Descent was the one cell missing (user request) while every other route
  // surface carries the number: the ORS response, the stored record and the
  // exports all persist it. The strip mirrors the saved-route one cell for
  // cell — same order, same icons, same colour language.
  t.assert(/\{ key: 'descent', id: 'descent', icon: _rdStatIcon\('descent'\), i18n: 'panel\.map\.descent', label: 'Descent', tone: 'pink' \}/.test(rdSrc)
    && /class="mp-stat-val' \+ tone \+ '" id="' \+ ids\[cell\.id\]/.test(rdSrc),
    'the descent cell mirrors the saved-route strip (stroke icon, panel.map.descent, pink value)');
  t.assert(/\{ key: 'ascent', id: 'ascent', icon: _rdStatIcon\('ascent'\), i18n: 'panel\.map\.ascent', label: 'Ascent', tone: 'green' \}/.test(rdSrc)
    && /\.mp-stat-val\.green \{ color: var\(--success/.test(mapPanelCss)
    && /\.mp-stat-val\.pink \{ color: var\(--rose/.test(mapPanelCss),
    'the ascent/descent pair carries the up/down colours (the green class had no rule of its own)');
  t.assert(/\.mp-preview-stats \{[^}]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/.test(mapPanelCss)
    && /\.mp-stat \{[^}]*?min-width: 0; overflow: hidden;/.test(mapPanelCss)
    && /\.mp-stat-label-text \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/.test(mapPanelCss)
    && /@media \(max-width: 560px\) \{\s*\.mp-preview-stats \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/.test(mapPanelCss),
    'four shrinkable columns on desktop, an even 2×2 on phones (whose labels ellipsize instead of overflowing)');
  t.assert(/<div class="mp-route-head" id="mp-route-head">[\s\S]{0,1200}?<div class="mp-preview-stats/.test(rdSrc)
    && /<div class="mp-preview-stats[\s\S]{0,3500}?<div class="mp-elevation-chart" id="' \+ ids\.chart/.test(rdSrc),
    'the Details body groups route head → preview stats → elevation chart');
  t.assert(/panel\.map\.estimated/.test(rdSrc),
    'the duration label marks the estimate via the panel.map.estimated i18n key');
  // Writing the cells is the shared component's job (one formatter for every
  // surface); the panel only decides WHICH numbers, and says so through one
  // helper — so quoting them can't drift from the saved/exported record.
  t.assert(/function _paintStatsRow\(stats\) \{[\s\S]{0,220}?_rdPaintStats\(_slotEl, stats, \{ ids: _rdIds/.test(mpBootSrc),
    '_paintStatsRow paints the preview cells through the shared strip');
  t.assert(/function paintRouteStats\(root, stats, opts\)[\s\S]{0,400}?root\.querySelector\('#' \+ ids\[cell\.id\]\)/.test(rdSrc)
    && /for \(var i = 0; i < STAT_CELLS\.length; i\+\+\)/.test(rdSrc),
    'the component writes every declared cell by id (no silent write-nowhere)');
  t.assert(/_paintStatsRow\(\{\s*km: totalDist,\s*durationSec: estDurSec,\s*ascentM: estAscent,\s*descentM: descentVal,\s*ascentEstimated: !hasRealElev,\s*descentEstimated: estDescent <= 0\s*\}\);/.test(mpBootSrc),
    'the waypoint-estimate branch hands the cells distance/duration/ascent/descent WITH their provenance');
  t.assert(/_paintStatsRow\(\{\s*km: kmNum,\s*durationSec: durSec,\s*ascentM: hasElev \? elevGain : null,\s*descentM: hasElev \? elevLoss : null\s*\}\);/.test(mpBootSrc)
    && /var hasElev = summaryAscent != null \|\| hasProfile;/.test(mpBootSrc),
    'the route-feature stats path feeds the shared strip too — and marks an elevation GAP as unknown, so the component shows its placeholder instead of a fabricated +0 m');
  // Every descent write reads a REAL value: the ORS descent helper, the stored
  // record, or the derived profile. The display string is never parsed back.
  t.assert(/var descentVal = estDescent > 0 \? estDescent : _deriveRouteDescent\(\);/.test(mpBootSrc)
    && /descent: descentVal,/.test(mpBootSrc)
    && /descentM: descentVal,/.test(mpBootSrc),
    'the descent cell and the persisted record come from ONE value (they cannot drift)');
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
  t.assert(/icon: _rdStatIcon\('distance'\)/.test(rdSrc) && /icon: _rdStatIcon\('duration'\)/.test(rdSrc) && /icon: _rdStatIcon\('ascent'\)/.test(rdSrc)
    && /class="mp-stat-ico" aria-hidden="true">' \+ cell\.icon/.test(rdSrc)
    && /_rdStatIcon/.test(rdSrc),
    'the route stats expose stroke SVG icons (one icon table, shared)');
  // The lookup itself is shared now (`_routeRecordById`, called with the edit
  // target by `_savedRouteRecord` and with the attached route by the offline-map
  // flow) — the contract is the same: the id is matched as a string against the
  // shared store, never against a second copy of the list.
  t.assert(/function _savedRouteStats\(\)/.test(mpBootSrc)
    && /window\.SavedRoutesPanel\.getRoutes/.test(mpBootSrc)
    && /function _routeRecordById\(id\)/.test(mpBootSrc)
    && /String\(routes\[r\]\.id\) === String\(id\)/.test(mpBootSrc)
    && /return _routeRecordById\(_editRouteId\);/.test(mpBootSrc),
    '_savedRouteStats looks the edited route up in the shared store (by string id)');
  t.assert(/if \(_paintSavedRouteStats\(\)\) \{/.test(mpBootSrc)
    && /function _paintSavedRouteStats\(\) \{\s*var savedStats = _savedRouteStats\(\);\s*if \(!savedStats \|\| !_slotEl\) return false;/.test(mpBootSrc),
    '_updateStats prefers the saved route\'s real stats before the estimate');
  t.assert(/_paintStatsRow\(\{\s*km: sDistNum, durationSec: sDurNum, ascentM: sAscentNum, descentM: sDescentNum,[\s\S]{0,320}?estimated: savedEstimated\s*\}\);/.test(mpBootSrc),
    'the saved route path hands its REAL stored numbers to the strip (not the x25 estimate)');
  // THE CAVEAT IS THE RECORD'S, NOT AN ASSUMPTION (user report 2026-11-26: the
  // "no calculated route" warning the Saved Routes row carries was missing here,
  // and the icon must sit at the trailing edge). A straight-line saved route
  // stores straight-line numbers; painting them as facts left the map strip
  // silent while the row beside it warned. Both read one shared rule.
  // …and only when there IS a record: `routeStatsAreEstimated({})` answered a
  // confident "not estimated" about a route that does not exist, which the shell's
  // guard discipline forbids (`|| {}` on a non-optional input). The rule is still
  // the shared one; the question just waits for something to ask it about.
  t.assert(/routeStatsAreEstimated/.test(mpBootSrc)
    && /savedRec && ruStats && typeof ruStats\.routeStatsAreEstimated === 'function'/.test(mpBootSrc)
    && /savedEstimated = !!ruStats\.routeStatsAreEstimated\(savedRec\)/.test(mpBootSrc),
    'the saved-route strip asks the shared provenance rule whether its numbers are estimates');
  t.assert(/\.mp-preview-stats \.sr-stats-warn \{[^}]*?justify-self: end/.test(mapPanelCss)
    && /\.mp-preview-stats \.sr-stats-warn::after \{[^}]*?inset: -8px/.test(mapPanelCss)
    && /@media \(max-width: 560px\) \{[\s\S]{0,400}?\.mp-preview-stats\.is-estimated \.sr-stats-warn \{ grid-column: 1 \/ -1; \}/.test(mapPanelCss),
    'the estimate warning hugs the strip\'s right edge (and keeps its 44px hit area)');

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
  // The estimate path derives its descent ONCE (descentVal) and hands the same
  // number to the record and to the cell, so the displayed value and the saved
  // one cannot drift apart.
  t.assert(/_lastNumericStats = \{ distance: kmNum, ascent: elevGain, descent: elevLoss, duration: durSec \};/.test(mpBootSrc)
    && /var descentVal = estDescent > 0 \? estDescent : _deriveRouteDescent\(\);/.test(mpBootSrc)
    && /_lastNumericStats = \{[\s\S]{0,120}?distance: totalDist,[\s\S]{0,200}?descent: descentVal,/.test(mpBootSrc)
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
  t.assert(/ascentEstimated: !hasRealElev/.test(mpBootSrc)
    && /out\.ascent = \(s\.ascentEstimated \? '\+~' : '\+'\)/.test(rdSrc),
    'the ~ (estimate) marker drops from the Ascent once real elevation is used (one formatter owns both states)');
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
  // Source-level: the item's icon slot is built by _mpSvg (never a character in
  // the dictionary value) and the key targets a LABEL span beside it.
  t.assert(/data-action="export-route" role="menuitem" tabindex="0"><span class="mp-item-ico" aria-hidden="true">' \+ _mpSvg\('download',''\) \+ '<\/span><span data-i18n="panel\.map\.exportGpx">/.test(mpBootSrc),
    'the ⋯ popover exposes an export-route action (stroke icon + i18n label span)');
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
    && /_showElevCursor\(cumDists\[bestIdx\]\);/.test(_mmHandler[1])
    && _mmHandler[1].indexOf('_stepTooltip') === -1,
    'route hover links the elevation cursor by km along the route and no longer pops the step label');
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
  // Hover tooltip: just name + type (user request). Tap/click keeps its own
  // info surface (sidebar selection / tooltip open) unchanged.
  t.assert(/Hover tooltip: name \+ type only/.test(mpBootSrc)
    && /var markerTip = _escM\(wpLabel\)/.test(mpBootSrc)
    && /hoverType/.test(mpBootSrc),
    'the hover tooltip shows just the waypoint name and type');
  t.assert(/'panel\.map\.wpTooltipName': 'Name'/.test(i18nDict)
    && /'panel\.map\.wpTooltipName': 'Nombre'/.test(i18nDict)
    && /'panel\.map\.wpTooltipElevation': 'Elevation'/.test(i18nDict)
    && /'panel\.map\.wpTooltipElevation': 'Elevación'/.test(i18nDict)
    && /'panel\.map\.wpTooltipCoords': 'Coordinates'/.test(i18nDict)
    && /'panel\.map\.wpTooltipCoords': 'Coordenadas'/.test(i18nDict),
    'tooltip caption keys exist in EN + ES');
  // ONE definition of the menu: the marker right-click and the card's button
  // must never offer different actions. The panel draws this menu itself — the
  // old host (#map-ctx-popover) ships in fragments/map-view.html, which the
  // workspace shell never injects, so aiming at it opened nothing.
  t.assert(/function _openWaypointMenu\(idx, anchorEl\) \{/.test(mpBootSrc)
    && /_openWaypointMenu\(this\._mpWpIdx, typeof this\.getElement/.test(mpBootSrc)
    && /_openWaypointMenu\(idx, typeof marker\.getElement/.test(mpBootSrc),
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
  // A route that only CLIMBS stores its descent as a real 0 beside that ascent
  // — the cell is never left blank or filled with a guessed number.
  t.assert(/^[~]?0 m$/.test(String(awSlot._els['#mp-preview-desc'].textContent || '')),
    'a climb-only profile reports 0 m of descent instead of an empty cell');
  awWin.MapPanel.unmount();

  // The DESCENT cell (user request: the strip showed distance / duration /
  // ascent and dropped the downhill half). A calculated route carries the full
  // 3D ORS profile, so the cell shows the MEASURED drop — magnitude only, since
  // the Ascent cell beside it is the one that says which way is up.
  var descWin = loadMapPanel();
  var descSlot = createElevSlotEl();
  descWin.MapPanel.mount(descSlot, {
    routeId: 'r-desc', routeName: 'Downhill', transportMode: 'walk',
    routeFeature: {
      geometry: { coordinates: [[-3.0, 40.0, 1200], [-3.01, 40.01, 1000], [-3.02, 40.02, 850]] },
      properties: { summary: { distance: 4200, duration: 3600, ascent: 0 }, segments: [] },
    },
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Top', type: 'origin' },
      { lat: 40.02, lon: -3.02, name: 'Bottom', type: 'dest' }
    ],
  });
  t.equal(String(descSlot._els['#mp-preview-desc'].textContent), '350 m',
    'a calculated route shows its measured descent (the 200 m + 150 m drops of its profile)');
  t.assert(!/^\+/.test(String(descSlot._els['#mp-preview-desc'].textContent)),
    '...as a magnitude — no sign on the descent cell');
  descWin.MapPanel.unmount();

  // A routed response with NO elevation profile (2D geometry, no summary
  // ascent) is a GAP, not a measured zero — the strip keeps its resting
  // placeholder instead of claiming `+0 m` over 25 km (found by mounting the
  // strip outside the panel in a real browser: the shared component's rule is
  // "missing keeps the placeholder", so the panel must hand it `null`).
  var gapWin = loadMapPanel();
  var gapSlot = createElevSlotEl();
  gapWin.MapPanel.mount(gapSlot, {
    routeId: 'r-gap', routeName: 'No profile', transportMode: 'walk',
    routeFeature: {
      geometry: { coordinates: [[-3.0, 40.0], [-3.01, 40.01], [-3.02, 40.02]] },
      properties: { summary: { distance: 25000, duration: 18000 }, segments: [] },
    },
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.02, lon: -3.02, name: 'Finish', type: 'dest' }
    ],
  });
  t.assert(/^\d/.test(String(gapSlot._els['#mp-preview-dist'].textContent || ''))
    && !/^--/.test(String(gapSlot._els['#mp-preview-dist'].textContent || '')),
    'a routed distance is still the measured one (' + gapSlot._els['#mp-preview-dist'].textContent + ')');
  t.equal(String(gapSlot._els['#mp-preview-elev'].textContent), '+-- m',
    'no elevation profile → the ascent cell keeps its placeholder (never a fabricated +0 m)');
  t.equal(String(gapSlot._els['#mp-preview-desc'].textContent), '-- m',
    '...and so does the descent cell');
  gapWin.MapPanel.unmount();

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
  // …and setting it back to no type puts it back on the route.
  v2Win.MapPanel.getWaypoints()[1].pointType = null;
  v2Win.MapPanel.addWaypoint(40.40, -3.40, 'E');
  t.equal(String(v2Slot._els['#mp-route-stops-count'].textContent), '5',
    'clearing the point type puts the stop back on the route (the toggle works both ways)');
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
  t.equal(pickType(v2Win, v2Slot, 0, 'shelter'), true,
    'the map menu opens the point-type picker on the origin row');
  var taggedWps = v2Win.MapPanel.getWaypoints();
  t.equal(taggedWps[0].pointType, 'shelter', 'the picker tagged the row');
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
  var guardProceeds = 0;
  var guardWin = loadMapPanel({
    globalRightInspector: {
      // The shell asks the panel before it closes it (beforeShellNav).
      close: function () {
        guardWin.MapPanel.beforeShellNav('close', function () { guardProceeds++; });
      },
      goBack: function () {}, open: function () {}, mountPanel: function () {}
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
  t.equal(guardProceeds, 0, 'and the close waits for the answer');
  guardDialogs[0].onConfirm();
  t.equal(guardProceeds, 1, 'confirming proceeds with the close');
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
  t.assert(!/mp-step-forecast|data-step-forecast/.test(mpBootSrc),
    'a step row carries no forecast button (removed per UI request)');
  t.assert(/class="mp-toggle-pois' \+ \(_poisVisible \? ' on' : ''\) \+ '" id="mp-toggle-pois" role="switch" aria-checked="/.test(mpBootSrc)
    && /_setPoisVisible\(!_poisVisible, slotEl\);/.test(mpBootSrc)
    && /if \(!_poisVisible && !_isRoutingWaypoint\(wp\)\) continue;/.test(mpBootSrc),
    'the POIs Show/Hide chip hides exactly the non-routing markers');

  // Action-button icons are inline SVG, never emoji (user report: the delete
  // button rendered as a placeholder box). An emoji glyph comes from the
  // PLATFORM's emoji font, and where a codepoint is missing the browser draws a
  // tofu box — panel chrome must not depend on that. Asserted by SHAPE: the
  // row buttons must interpolate an ICO_* constant, and no action button may
  // carry an emoji character as its content.
  // The weather glyph's inner markup is concatenated across lines (sun, rays,
  // cloud), so it is matched as one `_icoSvg(...)` call rather than a lone
  // literal; edit/trash stay single-literal.
  t.assert(/var ICO_EDIT = _icoSvg\('[^']+'\)/.test(mpBootSrc)
    && /var ICO_TRASH = _icoSvg\('[^']+'\)/.test(mpBootSrc),
    'the panel defines its action icons as inline SVG (edit / delete)');
  t.assert(/function _icoSvg\(inner, size\)[\s\S]{0,300}?stroke="currentColor"/.test(mpBootSrc),
    'the SVG icons stroke with currentColor so the button primitive drives their colour');
  t.assert(/mp-delete-btn[\s\S]{0,200}?>' \+ ICO_TRASH \+ '</.test(mpBootSrc)
    && /data-wp-idx="' \+ rIdx \+ '">' \+ ICO_EDIT \+ '<\/button>/.test(mpBootSrc),
    'the stop row buttons render the SVG icons (delete + edit)');
  t.assert(!/ICO_WEATHER/.test(mpBootSrc) && !/_openWeather|_weatherUrl/.test(mpBootSrc),
    'the removed forecast button took its glyph and its OpenWeather helper with it');
  // The emoji must not come back. Scoped to the ICON-ONLY buttons
  // (.mp-icon-btn family + the two forecast chips) — text CTAs like
  // "✏️ Edit route stops" legitimately keep an emoji prefix in their label.
  t.assert(!/mp-icon-btn[^>]*>\s*(?:🌤️|✏️|🗑️)/.test(mpBootSrc)
    && !/mp-(?:poi|step)-forecast[^>]*>\s*(?:🌤️|✏️|🗑️)/.test(mpBootSrc),
    'no icon-only action button falls back to an emoji glyph');
  // The STRING surfaces keep their bin — the user asked for the icon, rendered
  // correctly. The fix for the user-reported boxed hex glyph (U+1F5D1 with no
  // TEXT glyph in any ordinary font) is the U+FE0F selector, which asks the
  // platform for the EMOJI glyph instead. The two removal toasts read their
  // copy from the dictionary, so the selector has to be there; the Clear-route
  // CTA's rendered label comes from the same dictionary key. Checked repo-wide
  // by `npm run audit:emoji-presentation`.
  t.assert(!/\u{1F5D1}(?!\uFE0F)/u.test(mpBootSrc),
    'every 🗑 in the panel carries its U+FE0F selector (a bare U+1F5D1 asks for a text glyph and draws a box)');
  t.assert(/'panel\.map\.itemRemoved': '🗑️ \{name\} removed'/.test(i18nDict)
    && /'panel\.map\.itemRemoved': '🗑️ \{name\} eliminado'/.test(i18nDict),
    'the removal TOASTS still draw the bin (their dictionary value is the rendered text), selector included');
  // The Clear-route CTA is the opposite case (user request 2026-11-26): its
  // value carries NO glyph, because the bin is a stroke SVG in its own slot
  // and a `data-i18n` on the button used to rewrite that slot away.
  t.assert(/'panel\.map\.clearRoute': 'Clear route'/.test(i18nDict)
    && /'panel\.map\.clearRoute': 'Borrar ruta'/.test(i18nDict)
    && /id="mp-clear-route-btn"><span class="mp-cta-ico" aria-hidden="true">' \+ _mpSvg\('trash',''\) \+ '<\/span><span data-i18n="panel\.map\.clearRoute">/.test(mpBootSrc),
    'the Clear-route CTA keeps its stroke bin and puts the key on the label span');

  // ── 18. Sidebar sizing and fonts (user report: broken CSS / off-canon) ──
  console.log('\n18. Sidebar sizing, canonical buttons and font tokens');
  const stopCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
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
  // Anchored on the EDITOR row builder (var barHtml = …) rather than the first
  // `var stopCls =` in the file: the read-only list has its own row builder now
  // and renders no actions at all, so an anchor that can match it would measure
  // the wrong row.
  const rowSrc = mpBootSrc.slice(mpBootSrc.indexOf('var barHtml = (isFirst || isLast)'),
    mpBootSrc.indexOf('var barHtml = (isFirst || isLast)') + 3200);
  t.assert(rowSrc.indexOf('class="mp-stop-actions"') > rowSrc.indexOf('class="mp-stop-body"'),
    'the stop row is ordered icon → body → actions (the chip used to sit between them)');
  // Icons on the sidebar tabs, as the mockup draws them (📍 / 🏕️). The tabs
  // are generated from one helper, so the icon + label key are pinned at its
  // call sites (a literal `id="mp-tab-stops"` is built from the key).
  // SHORT labels ("Stops" / "POIs"): the full names truncate to nothing in a
  // half-width tab, so the tab has its own keys — 'panel.map.pois' must keep
  // saying "Points of interest", it is the GPX export's folder name.
  // The tabs draw an INLINE SVG (the emoji is only the no-icon fallback), so the
  // icon argument is the `_mpSvg(...)` call, not the bare glyph.
  t.assert(/\+ _sidebarTabHtml\('stops', _mpSvg\('pin','📍'\), 'panel\.map\.tabStops', 'Stops'/.test(mpBootSrc)
    && /\+ _sidebarTabHtml\('pois', _mpSvg\('route','🏕️'\), 'panel\.map\.tabPois', 'POIs'/.test(mpBootSrc),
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
  t.assert(/\.panel-icon-btn-sm\.danger:hover/.test(readSrc(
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
  // Sized by the footer BLOCK (its closing tag), not by a character guess: the
  // primary CTAs gained an icon span each, and a fixed window stopped before
  // the second of them.
  const footerSrc = mpBootSrc.slice(mpBootSrc.indexOf('mp-sidebar-footer'),
    mpBootSrc.indexOf("id=\"mp-create-trip-btn\"") + 200);
  t.assert((footerSrc.match(/class="ul-cta[^"]*"/g) || []).length >= 2,
    'every remaining footer CTA rides the canonical .ul-cta system');
  t.assert(/ul-cta ul-cta--danger"/.test(mpBootSrc)
    && !/style="background: linear-gradient/.test(mpBootSrc),
    'the destructive CTA uses the canonical danger modifier, not an inline gradient');
  t.assert(/\.ul-cta--danger \{/.test(readSrc(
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

  // ── Calculate is a TOOL, not the commit CTA (user request) ──────────
  // "make this a bit more different than update route so the user knows that
  // this calculate route doesn't have anything to do with update route". The
  // two were the same filled cyan pill stacked in one column, so the split is
  // structural (its own row + a caption), visual (outlined, no primary glow)
  // and verbal (the caption says calculating saves nothing).
  t.assert(/<div class="mp-calc-wrap" id="mp-calc-route-wrap"[^>]{0,60}?[\s\S]{0,160}?<button type="button" class="ul-cta ul-cta--primary mp-cta-primary mp-calc-route-cta" id="mp-calc-route-footer-btn"/.test(mpBootSrc),
    'Calculate wears its own modifier (and keeps the mp-cta-primary state hook)');
  t.assert(/id="mp-calc-route-hint" data-i18n="panel\.map\.calcRouteHint">Builds the route line &amp; steps/.test(mpBootSrc),
    '...inside a row of its own, with a caption that names what it does');
  t.assert(/\.mp-calc-wrap \{[\s\S]{0,200}?border-bottom: 1px dashed/.test(stopCss)
    && /\.mp-calc-wrap\[hidden\] \{ display: none; \}/.test(stopCss),
    'the tool row is separated from the commit block by a dashed hairline (and hides explicitly)');
  t.assert(/\.mp-sidebar-footer \.mp-calc-route-cta \{[^}]*color: var\(--text-secondary/.test(stopCss)
    && !/\.mp-sidebar-footer \.mp-calc-route-cta \{[^}]*rgba\(6,182,212/.test(stopCss),
    'Calculate is a neutral tool (no accent tint) — Save is the footer\u2019s only coloured action');
  t.assert(/\.mp-sidebar-footer \.mp-calc-route-cta \{[\s\S]{0,200}?border-style: dashed;[\s\S]{0,80}?box-shadow: none;/.test(stopCss),
    '...and is OUTLINED rather than filled, without the primary glow');
  t.assert(/\.mp-sidebar-footer \.mp-btn-primary \{\s*\n\s*box-shadow: 0 4px 18px/.test(stopCss),
    'the glow is the COMMIT action\u2019s (Save / Update / Create Trip)');
  t.assert(/\.mp-calc-hint \{[\s\S]{0,200}?color: var\(--text-tertiary/.test(stopCss),
    'the caption is styled on the panel tokens');
  t.assert(/var calcWrap = _slotEl\.querySelector\('#mp-calc-route-wrap'\);\n\s*if \(calcWrap\) calcWrap\.hidden = hasRoute;/.test(mpBootSrc),
    'the caption\u2019s row is driven by the SAME route state as the button (never outlives it)');
  t.assert(/'panel\.map\.calcRouteHint': 'Builds the route line & steps from your stops\. Saving is a separate step\.'/.test(i18nDict)
    && /'panel\.map\.calcRouteHint': 'Crea la línea y los pasos desde tus paradas\. Guardar es otro paso\.'/.test(i18nDict),
    '...and the caption exists in EN + ES');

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
          // The second argument is the DOM's `force`: honouring it matters for
          // any caller that sets a state rather than alternating it
          // (classList.toggle('on', true) on an already-on node must stay on).
          toggle: function (c, force) {
            if (force === true) { classes[c] = true; return true; }
            if (force === false) { delete classes[c]; return false; }
            if (classes[c]) { delete classes[c]; return false; }
            classes[c] = true; return true;
          },
        },
        _classes: classes,
        _attrs: attrs,
        // Real DOM nodes report this, and the popovers check it before handing
        // focus back — a stub without it silently skips the restore.
        isConnected: true,
        setAttribute: function (k, v) { attrs[k] = String(v); },
        getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; },
        removeAttribute: function (k) { delete attrs[k]; },
        // Real elements always have it, and the type picker anchors its popover
        // on whatever opened it — including the Add POI button in the footer.
        getBoundingClientRect: function () { return { top: 700, right: 300, bottom: 726, left: 274, width: 26, height: 26 }; },
        addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: function () {},
        // Real elements always have blur(), and the search box clears + blurs
        // the field after a hit (a stub without it makes that path throw).
        blur: function () { el._focused = false; },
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
      // The elevation chip is wired as ONE query covering both kinds ("add"
      // and "edit"): the chip writes the store, so the test drives it rather
      // than matching its markup from outside.
      if (sel === '.mp-poi-elev-btn, .mp-poi-elev-add') return has('mp-poi-elev-btn') || has('mp-poi-elev-add');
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

  // Markup contract: the link belongs to the FOOTER (user request: keep it at
  // the BOTTOM of the column, under the scrollable lists), so it is never a
  // control on the route page and it does not scroll away with the lists.
  var normalSlice = divSlice(String(pageSlot.innerHTML), 'mp-sidebar-normal');
  var pageSlice = divSlice(String(pageSlot.innerHTML), 'mp-route-details-page');
  var footerSlice = divSlice(String(pageSlot.innerHTML), 'mp-sidebar-footer');
  t.assert(typeof normalSlice === 'string' && typeof pageSlice === 'string'
    && typeof footerSlice === 'string',
    'the sidebar views are balanced, addressable markup slices');
  t.assert(footerSlice.indexOf('id="mp-route-details-link"') !== -1
    && normalSlice.indexOf('id="mp-route-details-link"') === -1
    && normalSlice.indexOf('id="mp-route-details-page"') === -1
    && pageSlice.indexOf('id="mp-route-details-link"') === -1,
    'the "See route details" link lives in the bottom footer, not the scrolling list and not on the page');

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
  // The idle label is MARKUP now (stroke ＋ slot + i18n label span), and the
  // stub's textContent is flat — so the button's own innerHTML is the assertion.
  t.assert(/<span class="mp-add-btn-ico" aria-hidden="true"><svg[\s\S]*?<\/span><span class="mp-add-btn-label" data-i18n="panel\.map\.addPoi">Add POI<\/span>/.test(String(poiAddBtn.innerHTML)),
    '...the Add POI button sits in its idle label (stroke ＋ beside the copy)');
  // Nothing selected = nothing to add, so neither button is clickable at all
  // (user request). The "click the map first" hint moves onto the idle title
  // instead of being the answer to a click that could not do anything.
  t.equal(stopAddBtn.disabled, true, 'the idle Add route stop button is disabled');
  t.equal(poiAddBtn.disabled, true, '...and so is the idle Add POI button');
  t.equal(stopAddBtn.getAttribute('aria-disabled'), 'true',
    '...announcing that state to the surfaces that read the attribute');
  t.equal(poiAddBtn.getAttribute('aria-disabled'), 'true', '...on both of them');
  t.assert(/select a point on the map/i.test(String(stopAddBtn.title))
    && /select a point on the map/i.test(String(poiAddBtn.title)),
    '...and carrying the click-the-map-first hint as their title');

  draftWin.MapPanel.setPendingWaypoint(40.0234, -3.0456);
  t.equal(stopAddBtn.disabled, false, 'the map tap makes the Add route stop button clickable');
  t.equal(poiAddBtn.disabled, false, '...and Add POI with it');
  t.equal(stopAddBtn.getAttribute('aria-disabled'), 'false',
    '...and both stop reporting themselves disabled');
  t.equal(poiAddBtn.getAttribute('aria-disabled'), 'false', '...the POI button included');
  t.assert(stopAddBtn._classes.active && poiAddBtn._classes.active,
    'ONE map tap arms BOTH list buttons (whichever tab is on screen shows the armed state)');
  t.assert(/Add POI \(40\.023, -3\.046\)/.test(String(poiAddBtn.innerHTML))
    && /Add Selected \(40\.023, -3\.046\)/.test(String(stopAddBtn.innerHTML)),
    'both buttons show the SELECTED coordinates, not a generic label');
  // The pin, the armed buttons and their coordinate labels already report the
  // selection; a toast on every tap was noise (user request 2026-12-08).
  t.assert(!draftToasts.some(function (s) { return /40\.0234/.test(s); }),
    'the tap places the pin WITHOUT a toast');

  // Committing from the POI button saves the place in the GLOBAL library. The
  // ROUTE is deliberately untouched: a POI used to be a routing:false waypoint
  // spliced in front of the destination, which meant discarding the route threw
  // the user's camps and water sources away with it (user request).
  //
  // The press opens the TYPE PICKER and the choice is what saves (user request:
  // pick the type while adding, instead of adding untyped and coming back).
  var addShelterOpt = makeTypeOption('shelter');
  draftWin.__pickerEls = { '.mp-wp-type-opt': [addShelterOpt] };
  poiAddBtn.fire('click');
  t.equal(draftStore.calls.add.length, 0,
    'the armed Add POI button opens the type picker instead of saving straight away');
  var addMade = draftWin.__createdEls || [];
  var addPop = addMade[addMade.length - 1];
  t.assert(addPop && /mp-poi-type-popover/.test(String(addPop.className)),
    '...on the shared point-type popover surface');
  t.assert(/mp-wp-type-picker-label">POI type</.test(String(addPop && addPop.innerHTML)),
    '...named for the POI it is about to create');
  t.equal(poiAddBtn.getAttribute('aria-expanded'), 'true',
    '...and the button reports its popover open');
  addShelterOpt.fire('click');
  var drafted = draftWin.MapPanel.getWaypoints();
  t.equal(draftStore.calls.add.length, 1,
    'picking a type saves the drafted point to the POI library');
  // Guarded reads: a regression must REPORT here, not crash the whole suite on
  // the first undefined property (the assertions below are the point of it).
  var addedPoi = draftStore.calls.add[0] || {};
  t.equal(addedPoi.lat, 40.0234, '...at the latitude the map tap selected');
  t.equal(addedPoi.lon, -3.0456, '...and the longitude');
  t.equal(addedPoi.name, 'POI 1', '...under a readable default name');
  t.equal(addedPoi.pointType, 'shelter',
    '...stamped with the chosen type in the SAME write (no second trip to the pin\u2019s menu)');
  t.equal(poiAddBtn.getAttribute('aria-expanded'), 'false',
    '...and the picker closes behind the choice');
  t.equal(drafted.length, 2, 'the route itself is untouched (a POI is not a waypoint)');
  t.equal(String(drafted[0].name), 'Start', '...the origin keeps its slot');
  t.equal(String(drafted[1].name), 'End', '...and the destination is still the last waypoint');
  t.assert(draftSlot._els['#mp-poi-list'].innerHTML.indexOf('data-poi-lat="40.0234"') !== -1,
    '...the saved POI is listed in the POIs tab');
  // A POI row reads on two or three lines (name, type, optional distance),
  // each inside .mp-poi-body, with the icon/forecast/actions beside them.
  t.assert(/<div class="mp-poi-body"><div class="mp-poi-name"[^>]*>[^<]*<\/div><span class="mp-poi-label">[^<]*<\/span>(<span class="mp-poi-dist">[^<]*<\/span>)?<\/div>/.test(
    String(draftSlot._els['#mp-poi-list'].innerHTML)),
    '...each row stacks name, type, and optional distance in .mp-poi-body');
  t.assert(draftSlot._els['#mp-route-stops'].innerHTML.indexOf('POI 1') === -1,
    '...and the Stops list does not carry it');
  t.assert(!poiAddBtn._classes.active && !stopAddBtn._classes.active,
    'the armed state clears from BOTH buttons once the draft is committed');
  t.assert(/<span class="mp-add-btn-label" data-i18n="panel\.map\.addPoi">Add POI<\/span>/.test(String(poiAddBtn.innerHTML)),
    '...and the POI button returns to its idle label');
  t.equal(poiAddBtn.disabled, true,
    '...and both buttons go back to being unclickable (nothing is selected any more)');
  t.equal(stopAddBtn.disabled, true, '...the Add route stop button included');
  // Guarded reads (the same rule as above): if the commit ever stops happening,
  // these report the regression instead of crashing the run on the first
  // undefined element.
  t.equal(draftSlot._els['#mp-tabpanel-pois'] && draftSlot._els['#mp-tabpanel-pois'].hidden, false,
    'the commit reveals the POIs tab the new marker landed on');
  t.equal(draftSlot._els['#mp-tabpanel-stops'] && draftSlot._els['#mp-tabpanel-stops'].hidden, true,
    '...and hides the stops tab');
  t.equal(draftSlot._els['#mp-pois-count'] && draftSlot._els['#mp-pois-count'].textContent, '1',
    '...and the tab count includes it');

  // A second tap re-arms from the new coordinates (the label is not sticky).
  draftWin.MapPanel.setPendingWaypoint(41.5, -4.25);
  t.assert(/Add POI \(41\.500, -4\.250\)/.test(String(poiAddBtn.innerHTML)),
    'a later tap re-arms the button with the NEW coordinates');
  draftWin.MapPanel.addWaypoint(42.0, -5.0, 'From menu');
  t.assert(!poiAddBtn._classes.active,
    'a waypoint added by path (map context menu / import) drops the draft and disarms the button');
  t.equal(poiAddBtn.disabled, true, '...leaving it unclickable again');

  // The markup itself opens disabled, so the very first paint already matches
  // the state _updateAddWpBtn owns (no frame where an idle button looks live).
  t.assert(/id="mp-add-route-stop-btn" disabled aria-disabled="true"/.test(mpBootSrc)
    && /id="mp-add-poi-btn" disabled aria-disabled="true"/.test(mpBootSrc),
    'both list buttons render disabled until a map tap arms them');
  t.assert(/\.mp-add-btn:disabled,[\s\S]{0,200}?cursor: not-allowed;/.test(stopCss)
    && /\n\.mp-add-btn:disabled:hover,\n/.test(stopCss)
    && !/\.mp-add-btn:disabled:hover \{[^}]*?(var\(--accent|--violet)/.test(stopCss),
    'the disabled state owns its own look (unavailable, never the hover accent)');

  // ── 21b. The disabled buttons explain themselves on demand ──
  // A `disabled` button swallows its own click, so an idle add button used to be
  // silent: hovering showed the hint in a tooltip and nothing else could reach
  // it. The wrapper around each button answers the gesture instead (user
  // request) — the real button stays disabled, so the hint is all that can ever
  // come out of it — and it answers for the keyboard too, since a disabled
  // button is not focusable at all.
  console.log('\n21b. The idle add buttons explain themselves (wrapper hint)');
  var stopAddWrap = draftSlot._els['#mp-add-route-stop-wrap'];
  var poiAddWrap = draftSlot._els['#mp-add-poi-wrap'];
  var stopAddHint = draftSlot._els['#mp-add-route-stop-hint'];
  var poiAddHint = draftSlot._els['#mp-add-poi-hint'];
  t.assert(!!stopAddWrap && !!poiAddWrap, 'each list button is wrapped in its own container');
  t.assert(!!stopAddHint && !!poiAddHint, '...carrying a hint line of its own');
  t.assert(/\.mp-add-wrap\.is-idle > \.mp-add-btn \{ pointer-events: none; \}/.test(stopCss),
    'the wrapper takes the button out of the pointer path while idle (the click always lands on it)');
  t.assert(/\.mp-add-wrap\.is-idle:focus-visible/.test(stopCss),
    '...and carries the focus ring the disabled button cannot show');

  // Idle: the wrapper is the live affordance, and it says why in words.
  draftToasts.length = 0;
  t.equal(stopAddWrap.getAttribute('role'), 'button', 'the idle wrapper is the control the user perceives');
  t.equal(stopAddWrap.getAttribute('tabindex'), '0', '...reachable with the keyboard (a disabled button is not)');
  t.equal(stopAddWrap.getAttribute('aria-disabled'), 'true', '...and announced as unavailable');
  t.assert(/Add route stop/.test(String(stopAddWrap.getAttribute('aria-label')))
    && /select a point on the map/i.test(String(stopAddWrap.getAttribute('aria-label'))),
    '...named after the button it wraps, with the hint as the reason', String(stopAddWrap.getAttribute('aria-label')));
  t.assert(stopAddWrap._classes['is-idle'] && poiAddWrap._classes['is-idle'],
    'both wrappers are marked idle alongside their buttons');
  // The hint is IN SIGHT under the button (user request): the hover title and the
  // click toast both need the user to already suspect something, so the idle
  // state says why where it happens — and it says the SAME words as the toast and
  // the wrapper's accessible name, because all three read one string.
  t.equal(stopAddHint.hidden, false, 'the idle hint line is published, not hidden');
  t.assert(/select a point on the map/i.test(String(stopAddHint.textContent)),
    '...with the click-the-map-first copy', String(stopAddHint.textContent));
  t.equal(poiAddHint.hidden, false, 'the POI list shows its own line');
  t.assert(/select a point on the map/i.test(String(poiAddHint.textContent)),
    '...in the same words');
  t.assert(String(stopAddWrap.getAttribute('aria-label')).indexOf(String(stopAddHint.textContent)) !== -1,
    'the visible line and the accessible name are the same string (no drift)');
  stopAddWrap.fire('click', stubEvent);
  t.equal(draftToasts.length, 1, 'clicking the idle wrapper answers with one hint');
  t.assert(/select a point on the map/i.test(String(draftToasts[0])),
    '...the click-the-map-first copy', String(draftToasts[0]));
  t.assert(String(draftToasts[0]).indexOf(String(stopAddHint.textContent)) !== -1,
    '...the very line already on screen next to the button');
  t.equal(draftWin.MapPanel.getWaypoints().length, 3,
    '...and adds nothing (the button never became live)');
  poiAddWrap.fire('click', stubEvent);
  t.equal(draftStore.calls.add.length, 1,
    'the POI wrapper adds nothing either (the library got no new place)');
  draftToasts.length = 0;
  stopAddWrap.fire('keydown', { key: 'Enter', preventDefault: function () {} });
  t.equal(draftToasts.length, 1, 'Enter on the idle wrapper says the same thing as a click');
  t.assert(/select a point on the map/i.test(String(draftToasts[0])), '...in the same words');
  draftToasts.length = 0;
  stopAddWrap.fire('keydown', { key: 'Tab', preventDefault: function () {} });
  t.equal(draftToasts.length, 0, 'other keys are left alone (no hint spam on Tab)');

  // While ARMED the wrapper is inert: the button owns the interaction, and the
  // hint must not fire on a click that is about to do the real thing.
  draftWin.MapPanel.setPendingWaypoint(40.5, -3.5);
  t.assert(!stopAddWrap._classes['is-idle'] && !poiAddWrap._classes['is-idle'],
    'arming the draft clears the idle state from both wrappers');
  t.equal(stopAddWrap.getAttribute('tabindex'), null,
    '...leaving ONE control in the tab order (the real button, not the wrapper)');
  t.equal(stopAddWrap.getAttribute('role'), null, '...with the wrapper\u2019s role removed again');
  t.equal(stopAddWrap.getAttribute('aria-label'), null, '...and its temporary name');
  t.equal(stopAddHint.hidden, true,
    '...and the visible hint line goes with it (an armed button needs no explanation)');
  t.equal(String(stopAddHint.textContent), '',
    '...emptied, not merely hidden (a stale line would be read by the next show)');
  draftToasts.length = 0;
  stopAddWrap.fire('click', stubEvent);
  t.equal(draftToasts.length, 0,
    'a wrapper click while armed says nothing (the button\u2019s own handler owns the gesture)');
  draftWin.MapPanel.setPendingWaypoint(40.5, -3.5);
  draftWin.MapPanel.addWaypoint(40.6, -3.6, 'Commited');
  t.assert(stopAddWrap._classes['is-idle'] && poiAddWrap._classes['is-idle'],
    'committing the draft puts both wrappers back to idle');
  // The bubbling case a real browser exposed: a click on the ARMED button reaches
  // the wrapper's listener AFTER the handler committed the draft, so the button
  // reads `disabled` again by then — without looking at the gesture's TARGET the
  // hint fired on the very click that did the real thing (measured in Chromium).
  draftToasts.length = 0;
  stopAddWrap.fire('click', { target: stopAddBtn, preventDefault: function () {} });
  t.equal(draftToasts.length, 0,
    'a click that started on the button never explains itself (even though the button is idle again)');
  stopAddWrap.fire('click', { target: stopAddWrap, preventDefault: function () {} });
  t.equal(draftToasts.length, 1, '...while a gesture on the wrapper itself still does');

  // The ceiling is a DIFFERENT reason, so it gets its own words: with a point
  // selected the stop button is still disabled, and blaming the missing map tap
  // would send the user to do the thing they already did.
  var capToast = [];
  var capHintWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function (msg) { capToast.push(msg); },
  });
  var capHintSlot = createTabSlotEl();
  var capWps = [];
  for (var capI = 0; capI < 61; capI++) capWps.push({ lat: 40 + capI * 0.01, lon: -3, name: 'Stop ' + (capI + 1) });
  capHintWin.MapPanel.mount(capHintSlot, { newRoute: true, waypoints: capWps });
  capHintWin.MapPanel.setPendingWaypoint(41.5, -3.5);
  var capHintBtn = capHintSlot._els['#mp-add-route-stop-btn'];
  var capHintWrap = capHintSlot._els['#mp-add-route-stop-wrap'];
  t.equal(capHintBtn.disabled, true,
    'at the routing ceiling the stop button stays disabled even with a point selected');
  t.assert(capHintWrap._classes['is-idle'], '...so its wrapper stays the idle affordance');
  var capHintEl = capHintSlot._els['#mp-add-route-stop-hint'];
  t.equal(capHintEl.hidden, false, '...and its hint line stays published');
  t.assert(/Maximum \d+ route stops/.test(String(capHintEl.textContent)),
    '...naming the ceiling rather than the missing map tap', String(capHintEl.textContent));
  var capToastsBefore = capToast.length;
  capHintWrap.fire('click', stubEvent);
  // The LAST toast is the one the click produced: arming the draft already
  // announced the picked coordinates into the same recorder.
  var capHint = String(capToast[capToast.length - 1]);
  t.equal(capToast.length, capToastsBefore + 1, 'the wrapper answers with exactly one toast');
  t.assert(/Maximum \d+ route stops/.test(capHint) && !/select a point on the map/i.test(capHint),
    'the idle wrapper names the CEILING when that is what blocks the button', capHint);
  capHintWin.MapPanel.unmount();

  // Markup + wiring pins: the wrappers ship with the buttons, the hint has ONE
  // source for both modalities, and the wrapper is state-synced by the same
  // function that owns the buttons (so it can never describe a stale state).
  t.assert(/id="mp-add-route-stop-wrap"[\s\S]{0,90}?id="mp-add-route-stop-btn"/.test(mpBootSrc)
    && /id="mp-add-poi-wrap"[\s\S]{0,90}?id="mp-add-poi-btn"/.test(mpBootSrc),
    'both buttons ship inside their hint wrapper (no wrapper-less button left)');
  t.assert(/id="mp-add-route-stop-hint" hidden>/.test(mpBootSrc)
    && /id="mp-add-poi-hint" hidden>/.test(mpBootSrc),
    'both hint lines ship EMPTY and hidden — the panel writes the copy');
  // COMBINED, NOT STACKED (user request 2026-12-05: "combine both"): the reason
  // is the tail of the button's own face, so there is one press target and no
  // second line under it.
  t.assert(/id="mp-add-route-stop-btn"[\s\S]{0,1400}?id="mp-add-route-stop-hint"[\s\S]{0,80}?<\/button>/.test(mpBootSrc)
    && /id="mp-add-poi-btn"[\s\S]{0,1400}?id="mp-add-poi-hint"[\s\S]{0,80}?<\/button>/.test(mpBootSrc),
    'each hint ships INSIDE the button it explains, not as a line below it');
  t.assert(/\.mp-add-hint \{[\s\S]{0,320}?text-transform: none;/.test(stopCss)
    && /\.mp-add-hint\[hidden\] \{ display: none; \}/.test(stopCss),
    'the hint is styled as the sentence-case tail of the label, and [hidden] still wins (a class rule would outrank it)');
  t.assert(/_syncAddIdleWrap\(routeWrap, routeBtn, routeHintEl, _addIdleHint\('stop'\),/.test(mpBootSrc)
    && /_syncAddIdleWrap\(poiWrap, poiBtn, poiHintEl, _addIdleHint\('poi'\),/.test(mpBootSrc),
    'each wrapper (and its visible hint) is synced next to the button state it mirrors');
  t.equal((mpBootSrc.match(/_addIdleHint\(/g) || []).length, 4,
    'one hint definition, two state syncs and ONE gesture path \u2014 both modalities share it');
  t.assert(/_toast\(_addIdleHint\(pair\.kind\), 'info'\)/.test(mpBootSrc),
    'the wrapper delivers the hint through the panel\u2019s toast seam');
  t.assert(!/style\.pointerEvents|\.style\.setProperty\(/.test(mpBootSrc),
    'the idle pointer path is CSS only \u2014 no inline style patch in JS');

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
  // A viewer no longer pretends the account has no places (user report
  // 2026-11-27): its Puntos tab said "0" and "no points yet" beside a route
  // whose saved places exist. It now reads the SAME library an editor does and
  // simply renders none of the editing controls; `_poisVisible` still owns
  // whether the pins and rows appear.
  t.equal(roStore.calls.refresh, 1, 'a read-only viewer reads the POI library too');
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
  var libDialogs = [];
  var libWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function () {},
    globalShowConfirmDialogV2: function (o) { libDialogs.push(o); },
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

  // A POI added on this route must not be a route stop either. The add goes
  // through the type picker (user request), so the press opens it and the CHOICE
  // is what saves — the library assertions below are about the saved result.
  libWin.MapPanel.setPendingWaypoint(40.75, -3.75);
  libWin.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  libSlot._els['#mp-add-poi-btn'].fire('click');
  libWin.__pickerEls['.mp-wp-type-opt'][0].fire('click');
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
  libDialogs.length = 0;
  if (deleteBtns[1]) deleteBtns[1].fire('click', stubEvent);
  t.equal(libDialogs.length, 1, 'deleting a saved POI confirms first (user request)');
  t.assert(/Delete this point of interest/.test(String(libDialogs[0] && libDialogs[0].title))
    && /Camp/.test(String(libDialogs[0] && libDialogs[0].message)),
    '...naming the POI in the dialog');
  t.assert(/calculated route is not affected/.test(String(libDialogs[0] && libDialogs[0].message)),
    '...and answering the route question the warning exists for (this does not touch it)');
  t.equal(libStore.calls.remove.length, 0,
    '...and the library is untouched until the dialog is confirmed');
  if (libDialogs[0]) libDialogs[0].onConfirm();
  t.deepEqual(libStore.calls.remove, ['p-2'],
    'the row\u2019s delete removes THAT poi from the library (by id)');
  t.equal(libSlot._els['#mp-pois-count'].textContent, '2',
    '...and the list follows the store snapshot');

  // The map context menu addresses a POI with the sentinel, so MapView\u2019s
  // existing dispatch (removeWaypoint / clearWaypointType) reaches the library
  // without a second bridge or a parallel handler in MapView.
  t.assert(/var POI_CTX_SENTINEL = -1;/.test(mpBootSrc)
    && /removeWaypoint: function \(idx\) \{\s*\n\s*if \(idx === POI_CTX_SENTINEL\) return _ctxPoiId \? _requestDeletePoi\(_ctxPoiId\) : false;\s*\n\s*return _requestDeleteWaypoint\(idx\);/.test(mpBootSrc)
    && /clearWaypointType: function \(idx\) \{[\s\S]{0,200}?if \(idx === POI_CTX_SENTINEL && _ctxPoiId\)/.test(mpBootSrc)
    && /editWaypointType: function \(idx\) \{[\s\S]{0,200}?return _editPoiType\(_ctxPoiId\)/.test(mpBootSrc),
    'the map menu\u2019s three actions route to the POI library when the target is a POI');
  t.assert(/_ctxPoiId = id;\s*\n\s*window\._mpCtxWpIdx = POI_CTX_SENTINEL;/.test(mpBootSrc)
    && /_ctxPoiId = null;\s*\n\s*window\._mpCtxWpIdx = w;/.test(mpBootSrc),
    'opening either menu re-points the target (whichever was opened last wins)');
  // Both context menu openers hide "Add as POI": a waypoint is already a routing
  // stop, and a POI is already a place — neither needs another add action.
  t.assert(/var addPoiBtn = popover\.querySelector\('\[data-ctx-action=\"add-poi\"\]'\);\s*if \(addPoiBtn\) addPoiBtn\.style\.display = 'none';/.test(mpTypeSrc)
    && mpTypeSrc.split('function _openWaypointCtxPopover').length === 2
    && mpTypeSrc.split('function _openPoiCtxPopover').length === 2,
    'both waypoint and POI context menus hide the "Add as POI" item');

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
  t.assert(/var armed = !!\(_pendingWaypoint && typeof _pendingWaypoint\.lat === 'number'\)/.test(mpBootSrc)
    && /if \(armed\) \{\r?\n\s+poiBtn\.classList\.add\('active'\)/.test(mpBootSrc)
    && /poiBtn\.disabled = !armed;/.test(mpBootSrc),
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

  console.log('\n22b. A summit place carries an elevation, and the places list shows it');

  // A summit's height is the one fact the map cannot derive: the type says what
  // a place IS, not how high it sits. It is stored in metres on the record's
  // `elev` field (the same one OSM imports and the marker tooltip already use)
  // and rendered in the reader's own unit.
  var elevToasts = [];
  var elevStore = makeFakePoiStore([
    { id: 's-1', name: 'Cerro sin altura', lat: 40.5, lon: -3.5, pointType: 'summit' },
    { id: 's-2', name: 'Cerro Alto', lat: 40.6, lon: -3.6, pointType: 'summit', elev: 1240 },
    { id: 'w-1', name: 'Spring', lat: 40.7, lon: -3.7, pointType: 'water' }
  ]);
  var elevWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function (msg, type) { elevToasts.push(msg + '|' + type); },
    __poiStoreFactory: function () { return elevStore; }
  });
  var elevSlot = createTabSlotEl();
  elevWin.MapPanel.mount(elevSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'End', type: 'dest' }
    ]
  });
  var elevHtml = elevSlot._els['#mp-poi-list'].innerHTML;
  t.assert(/mp-poi-elev-add/.test(elevHtml) === false,
    'a place without a height grows no elevation control (the "Add elevation" chip is gone — user request)');
  t.assert(elevHtml.indexOf('data-poi-elev-id="s-1"') === -1,
    '...so a summit with no height states nothing about one');
  t.assert(/class="mp-poi-elev mp-poi-elev-btn" data-poi-elev-id="s-2"/.test(elevHtml)
    && elevHtml.indexOf('>' + (1240).toLocaleString() + ' m<') !== -1,
    'a stored height is rendered on the row, formatted for the reader');
  t.assert(elevHtml.indexOf('data-poi-elev-id="w-1"') === -1,
    'a type that has no height claims nothing about one');

  // The chip edits the RECORD (the store applies locally first, so the number
  // survives offline), never a route copy.
  var elevEvent = { stopPropagation: function () {}, preventDefault: function () {} };
  function elevChipFor(id) {
    // The harness' fake querySelectorAll answers this one selector pair.
    var chips = elevSlot._els['#mp-poi-list'].querySelectorAll('.mp-poi-elev-btn, .mp-poi-elev-add');
    for (var i = 0; i < chips.length; i++) {
      if (chips[i].getAttribute('data-poi-elev-id') === id) return chips[i];
    }
    return null;
  }
  var badChip = elevChipFor('s-2');
  t.assert(!!badChip, 'the stored height is a live control, not decoration');
  if (badChip) badChip.fire('click', elevEvent);
  var badCreated = elevWin.__createdEls || [];
  var badInput = badCreated[badCreated.length - 1];
  t.equal(badInput && badInput.className, 'mp-poi-elev-input',
    'the chip opens an inline elevation field');
  if (badInput) {
    badInput.value = '999999';
    badInput.fire('keydown', { key: 'Enter', preventDefault: function () {} });
  }
  t.equal(elevStore.calls.update.length, 0,
    'a height outside −500…9000 m is refused, so nothing is written');
  t.assert(elevToasts.some(function (m) { return /Enter a number/.test(m); }),
    '...with an honest message');

  // Clearing removes a wrong number without deleting the place.
  var clearChip = elevChipFor('s-2');
  if (clearChip) clearChip.fire('click', elevEvent);
  var clearCreated = elevWin.__createdEls || [];
  var clearInput = clearCreated[clearCreated.length - 1];
  if (clearInput) {
    clearInput.value = '';
    clearInput.fire('keydown', { key: 'Enter', preventDefault: function () {} });
  }
  t.deepEqual(elevStore.calls.update[elevStore.calls.update.length - 1], ['s-2', { elev: null }],
    'emptying the field clears the stored height');
  t.assert(elevChipFor('s-2') === null,
    '...and the row stops stating a height (no control returns)');

  elevWin.MapPanel.unmount();

  // Stylesheet + copy contract: the chip is a real control, and both locales
  // carry every string the flow can show.
  t.assert(/input\.setAttribute\('aria-label', _t\(imperial \? 'panel\.map\.poiElevFeet' : 'panel\.map\.poiElevMeters'/.test(mpBootSrc),
    'the field is named for assistive tech, in the unit it accepts');
  t.assert(/\.mp-poi-elev \{[^}]*min-height/.test(stopCss)
    && /\.mp-poi-elev-btn:focus-visible/.test(stopCss)
    && /\.mp-poi-elev-input \{/.test(stopCss),
    'the chip and its field are styled, with a visible focus ring');
  t.assert(/'panel\.map\.poiElevAdd': 'Add elevation',/.test(i18nDict)
    && /'panel\.map\.poiElevAdd': 'Añadir altitud',/.test(i18nDict)
    && /'panel\.map\.poiElevSaved': 'Elevation saved',/.test(i18nDict)
    && /'panel\.map\.poiElevSaved': 'Altitud guardada',/.test(i18nDict),
    'the elevation copy exists in EN + ES');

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

  console.log('\n24. A stop row\u2019s ✏️ button opens the inline rename');
  // (The stop row\u2019s rename test follows in this section; the POI icon\u2019s
  // point-type picker is section 25 below.)
  // User report: on the Stops section the ✏️ button did nothing — only a
  // double-click on the name opened the editor, so the button read as broken.
  // Both triggers now share ONE path (_startStopRename), and this drives the
  // real wiring end to end: button → input in the row's name node → Enter →
  // a renamed waypoint.
  function fakeRowEl(attrs) {
    var listeners = {};
    var el = {
      textContent: '',
      children: [],
      getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; },
      setAttribute: function () {},
      addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      appendChild: function (c) { el.children.push(c); },
      fire: function (t, ev) {
        (listeners[t] || []).forEach(function (fn) { fn.call(el, ev || { preventDefault: function () {} }); });
      },
    };
    return el;
  }
  const renameWin = loadMapPanel({ addEventListener: function () {}, removeEventListener: function () {} });
  const renameSlot = createTabSlotEl();
  // The list stubs are handed out by selector, so ask for the stops list up
  // front (the renderer re-queries the SAME memoized stub on every render) and
  // give it the two elements a real row would have: the action button and the
  // row's own name node.
  const renameStopsList = renameSlot.querySelector('#mp-route-stops');
  const stopEditBtn = fakeRowEl({ 'data-wp-idx': '1' });
  const stopNameEl = fakeRowEl({ 'data-wp-idx': '1' });
  const baseQsa = renameStopsList.querySelectorAll;
  const baseQs = renameStopsList.querySelector;
  renameStopsList.querySelectorAll = function (sel) {
    if (sel === '.mp-edit-btn') return [stopEditBtn];
    return baseQsa.call(this, sel);
  };
  renameStopsList.querySelector = function (sel) {
    if (sel === '.mp-stop-name[data-wp-idx="1"]') return stopNameEl;
    return baseQs.call(this, sel);
  };
  renameWin.MapPanel.mount(renameSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'Water stop', type: 'stop' },
    ],
  });
  t.assert(/class="panel-icon-btn-sm mp-icon-btn mp-edit-btn"/.test(renameSlot._els['#mp-route-stops'].innerHTML)
    && /data-wp-idx="1">/.test(renameSlot._els['#mp-route-stops'].innerHTML),
    'the stop row ships its ✏️ button, addressed by the row index');

  stopEditBtn.fire('click', stubEvent);
  const stopMade = renameWin.__createdEls || [];
  const stopInput = stopMade[stopMade.length - 1];
  t.equal(stopInput && stopInput.className, 'mp-wp-name-input',
    'the button click opens the inline input (the double-click editor)');
  t.equal(stopNameEl.children.length, 1,
    '...anchored in the row\u2019s own name node, so the title really becomes editable');
  if (stopInput) {
    t.equal(stopInput.value, 'Water stop', '...prefilled with the current name');
    stopInput.value = 'Water cache';
    stopInput.fire('keydown', { key: 'Enter', preventDefault: function () {} });
  }
  t.equal(renameWin.MapPanel.getWaypoints()[1].name, 'Water cache',
    'Enter commits the renamed stop into the route');

  // Typing in the field is TYPING, not row activation (user report 2026-11-26:
  // "I cannot type an empty space, and the map moves every time I type"). The
  // row is a role=button whose keydown handler preventDefaults SPACE and
  // re-highlights the route section (which moves the map); the inline input is
  // INSIDE that row, so it must keep its own keys.
  var stoppedKeys = 0;
  var defaultedKeys = 0;
  stopEditBtn.fire('click', stubEvent);
  var typingInput = (renameWin.__createdEls || []).slice(-1)[0];
  if (typingInput) {
    typingInput.fire('keydown', {
      key: ' ',
      stopPropagation: function () { stoppedKeys++; },
      preventDefault: function () { defaultedKeys++; },
    });
    t.equal(stoppedKeys, 1, 'the rename field keeps its keystrokes off the row (no activation while typing)');
    t.equal(defaultedKeys, 0, '...so a SPACE is typed as a space instead of being swallowed');
  }
  t.assert(/function _isTextFieldTarget\(target\)[\s\S]{0,700}?closest\('input, textarea, select, \[contenteditable="true"\]'\)/.test(mpBootSrc)
    && /row\.addEventListener\('keydown', function \(e\) \{[\s\S]{0,220}?_isTextFieldTarget\(e && e\.target\)/.test(mpBootSrc),
    'the stop row itself also refuses keys typed in a text field (both halves of the fix)');
  renameWin.MapPanel.unmount();

  // …and the two triggers are one path: the ✏️ button inline-renames through the
  // same helper the name's double-click calls, so they cannot drift apart again.
  t.assert((mpBootSrc.match(/_startStopRename\(/g) || []).length === 5
    && /function _startStopRename\(nameEl, idx\)/.test(mpBootSrc),
    'button + double-click share the one inline-rename helper (4 call sites)');

  console.log('\n25. The stop drag actually reorders (pointer path)');
  // The drag was only ever covered by source regexes: nothing had ever fired a
  // pointerdown/move/up at it. This drives the REAL handlers over a minimal
  // list DOM — parent/children, insertBefore, sibling links and row geometry,
  // which is exactly what the drag reads off the browser's tree.
  function makeStopsList(spec) {
    var nodes = [];
    var handles = [];
    var deletes = [];
    function makeEl(cls) {
      var classes = {};
      String(cls).split(/\s+/).forEach(function (c) { if (c) classes[c] = true; });
      var attrs = {};
      var listeners = {};
      return {
        innerHTML: '',
        textContent: '',
        _attrs: attrs,
        classList: {
          add: function (c) { classes[c] = true; },
          remove: function (c) { delete classes[c]; },
          contains: function (c) { return !!classes[c]; },
          toggle: function (c) { if (classes[c]) { delete classes[c]; return false; } classes[c] = true; return true; },
        },
        getAttribute: function (k) { return attrs[k] === undefined ? null : attrs[k]; },
        setAttribute: function (k, v) { attrs[k] = String(v); },
        // Registered ONCE per (type, fn), like a real node: this list does not
        // re-parse its markup, so its rows survive every render — without the
        // dedupe a second render would stack a second handler on the same stub.
        addEventListener: function (t, fn) {
          var l = (listeners[t] = listeners[t] || []);
          if (l.indexOf(fn) < 0) l.push(fn);
        },
        removeEventListener: function () {},
        fire: function (t, ev) {
          var self = this;
          (listeners[t] || []).slice().forEach(function (fn) { fn.call(self, ev || {}); });
        },
        focus: function () {},
        scrollIntoView: function () {},
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
      };
    }
    var list = makeEl('mp-list');
    function sync() {
      for (var i = 0; i < nodes.length; i++) {
        nodes[i].parentNode = list;
        nodes[i].nextSibling = nodes[i + 1] || null;
        nodes[i].previousSibling = nodes[i - 1] || null;
      }
    }
    list.insertBefore = function (node, ref) {
      var from = nodes.indexOf(node);
      if (from >= 0) nodes.splice(from, 1);
      var at = ref ? nodes.indexOf(ref) : nodes.length;
      if (at < 0) at = nodes.length;
      nodes.splice(at, 0, node);
      sync();
      return node;
    };
    // Delete buttons come in a FRESH set per call, exactly as the real render
    // hands out new nodes: these take no part in the drag's identity, so a
    // surviving stub would only collect one handler per render.
    function buildDeletes() {
      deletes = nodes.map(function (n) {
        var del = makeEl('panel-icon-btn-sm mp-icon-btn danger mp-delete-btn');
        del.setAttribute('data-wp-idx', n.getAttribute('data-wp-idx'));
        return del;
      });
      return deletes;
    }
    list.querySelectorAll = function (sel) {
      if (sel === '.mp-stop') return nodes.slice();
      if (sel === '.mp-stop-bar--handle') return handles.slice();
      if (sel === '.mp-delete-btn') return buildDeletes();
      return [];
    };
    list._latestDeletes = function () { return deletes; };
    // 43px rows stacked from y = 100 — the geometry the drag compares against.
    spec.forEach(function (row, i) {
      var name = row.name || ('Waypoint ' + (i + 1));
      var el = makeEl('mp-stop ' + row.cls);
      el.setAttribute('data-wp-idx', String(row.idx));
      el._rowIndex = i;
      el.getBoundingClientRect = function () {
        var at = nodes.indexOf(el);
        return { top: 100 + at * 43, height: 43, bottom: 143 + at * 43 };
      };
      el._name = name;
      // The row-level grab asks its own subtree for the grip: the handle's
      // presence is what marks an intermediate (movable) row.
      el.querySelector = function (sel) {
        return sel === '.mp-stop-bar--handle' ? (el._handle || null) : null;
      };
      if (row.handle) {
        var h = makeEl('mp-stop-bar mp-stop-bar--handle');
        h.closest = function (sel) { return sel === '.mp-stop' ? el : null; };
        h._row = el;
        el._handle = h;
        handles.push(h);
      }

      nodes.push(el);
    });
    sync();
    list._nodes = nodes;
    list._handleFor = function (idx) {
      for (var i = 0; i < handles.length; i++) {
        if (handles[i]._row.getAttribute('data-wp-idx') === String(idx)) return handles[i];
      }
      return null;
    };
    list._domOrder = function () {
      return nodes.map(function (n) { return parseInt(n.getAttribute('data-wp-idx'), 10); });
    };
    return list;
  }

  var dragRows = [
    { idx: 0, cls: 'is-origin', name: 'Start' },
    { idx: 1, cls: 'is-mid', name: 'A', handle: true },
    { idx: 2, cls: 'is-mid', name: 'B', handle: true },
    { idx: 3, cls: 'is-dest', name: 'End' },
  ];
  var dragWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    // The app's dialog layer is always present; this window models that, so a
    // destructive action runs the way a user's does (ask → confirm).
    globalShowConfirmDialogV2: function (o) { if (typeof o.onConfirm === 'function') o.onConfirm(); },
  });
  var dragSlot = createTabSlotEl();
  var dragList = makeStopsList(dragRows);
  dragSlot._els['#mp-route-stops'] = dragList;
  dragWin.MapPanel.mount(dragSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'A', type: 'waypt' },
      { lat: 40.1, lon: -3.1, name: 'B', type: 'waypt' },
      { lat: 40.15, lon: -3.15, name: 'End', type: 'dest' },
    ],
  });
  t.assert(/class="mp-stop-bar mp-stop-bar--handle" data-stop-handle="1"/.test(String(dragList.innerHTML)),
    'the rendered stop rows carry a drag handle (the colour bar) per intermediate stop');
  t.equal(dragWin.__docListenerCount('pointermove'), 0, 'no drag listeners are bound before a grab');

  var rowB = dragList._nodes[2];
  t.assert(!!dragList._handleFor(2), 'the intermediate row exposes its handle (the visible grip)');

  // A TAP on the row body stays a tap: nothing latches, nothing commits, and
  // the map-tap the row's own click handler performs is left alone.
  rowB.fire('pointerdown', { button: 0, clientY: 186, preventDefault: function () {} });
  t.equal(dragWin.__docListenerCount('pointermove'), 1,
    'a grab binds the move listener on the document up front');
  dragWin.__fireDoc('pointerup', {});
  t.equal(dragWin.__docListenerCount('pointermove'), 0, '...and a tap releases it again');
  t.assert(!rowB.classList.contains('mp-stop--dragging'), '...without ever lifting the row');
  t.assert(dragWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|A|B|End',
    '...and without touching the route order');

  // A DRAG from the row body (not the grip) reorders — the affordance the hint
  // actually advertises.
  rowB.fire('pointerdown', { button: 0, clientY: 186, preventDefault: function () {} });
  dragWin.__fireDoc('pointermove', { clientY: 182 });
  t.assert(!rowB.classList.contains('mp-stop--dragging'),
    'a move below the threshold is not a reorder yet (a wobbly tap still taps)');
  dragWin.__fireDoc('pointermove', { clientY: 130 });
  t.assert(rowB.classList.contains('mp-stop--dragging'), '...past it the row lifts');
  t.deepEqual(dragList._domOrder(), [0, 2, 1, 3], '...and follows the pointer up one slot');
  dragWin.__fireDoc('pointerup', {});
  t.assert(dragWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|B|A|End',
    'dropping COMMITS that order into the route');
  t.equal(dragWin.__docListenerCount('pointermove'), 0, '...and the document listeners are taken off again');
  t.assert(!rowB.classList.contains('mp-stop--dragging'), '...and the row is un-lifted');

  // The terminals stay pinned: dragging an intermediate row above the origin
  // clamps to just after it rather than taking the origin's place.
  var rowA = dragList._nodes[2];   // A, after the commit above
  rowA.fire('pointerdown', { button: 0, clientY: 186, preventDefault: function () {} });
  dragWin.__fireDoc('pointermove', { clientY: 90 });
  dragWin.__fireDoc('pointerup', {});
  t.equal(dragWin.MapPanel.getWaypoints()[0].name, 'Start',
    'a drag past the top can never displace the origin');
  t.equal(dragWin.__docListenerCount('pointermove'), 0, '...and the drag still ends cleanly');

  // The origin / destination rows are not draggable at all — no handle, so no
  // grab is even started.
  var originRow = dragList._nodes[0];
  originRow.fire('pointerdown', { button: 0, clientY: 100, preventDefault: function () {} });
  t.equal(dragWin.__docListenerCount('pointermove'), 0, 'the origin row refuses a grab (it cannot move)');

  // The commit path itself (shared by the drag and the \u2191/\u2193 keys).
  t.assert(dragWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|B|A|End',
    'the route holds the dragged order before the keyboard bridge runs');
  t.equal(dragWin.MapPanel.reorderStop(2, 1), true,
    'the exposed reorder bridge accepts an intermediate move (the \u2191/\u2193 path)');
  t.assert(dragWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|A|B|End',
    '...and commits it too');

  // Deleting the START from the sidebar (user report: the row shipped without
  // the button). The role moves to the stop that inherits the start, exactly as
  // the map menu's removeWaypoint does it. The dialog host above confirms, so
  // this exercises the removal the confirmation releases (section 26 covers the
  // dialog itself; 26d covers what happens when it CANNOT be shown).
  dragList._latestDeletes()[0].fire('click', stubEvent);
  var afterDelete = dragWin.MapPanel.getWaypoints();
  t.assert(afterDelete.map(function (w) { return w.name; }).join('|') === 'A|B|End',
    'the start row is deletable from the list');
  t.equal(afterDelete[0].type, 'origin',
    '...and the next stop takes the origin role (an endpoint delete re-derives the ends)');
  t.equal(afterDelete[afterDelete.length - 1].type, 'dest',
    '...leaving the destination where it was');
  dragWin.MapPanel.unmount();

  console.log('\n26. Deleting a row asks first — and says what the route does next');
  // User request: the \u{1F5D1} on a stop or POI row must confirm — and the
  // warning has to be TRUE, so the copy is asserted against the panel's real
  // route state and the removal is driven through the real handler. An
  // un-confirmed dialog must leave everything exactly as it was.
  var delDialogs = [];
  var delToasts = [];
  var delWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowConfirmDialogV2: function (o) { delDialogs.push(o); },
    globalShowToast: function (m) { delToasts.push(m); }
  });
  var delSlot = createTabSlotEl();
  var delList = makeStopsList([
    { idx: 0, cls: 'is-origin', name: 'Start' },
    { idx: 1, cls: 'is-mid', name: 'A', handle: true },
    { idx: 2, cls: 'is-dest', name: 'End' },
  ]);
  delSlot._els['#mp-route-stops'] = delList;
  delWin.MapPanel.mount(delSlot, {
    routeId: 'r-del', routeName: 'Delete me', transportMode: 'walk',
    // A CALCULATED route is what makes the warning a statement about THIS
    // panel's state instead of boilerplate.
    routeFeature: routeWithSteps(3),
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'A', type: 'waypt' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
    ],
  });
  t.equal(delSlot._els['#mp-route-details-link'].hidden, false,
    'the mount HAS a calculated route (its details link is available)');

  var delBtns = delList._latestDeletes();
  t.equal(delBtns.length, 3, 'every stop row renders its own delete button');
  delBtns[1].fire('click', stubEvent);
  t.equal(delDialogs.length, 1, 'the row\u2019s delete button asks before deleting');
  var stopDialog = delDialogs[0] || {};
  t.assert(/Delete this stop/.test(String(stopDialog.title)), '...with a stop-named title');
  t.assert(/A will be removed from this route/.test(String(stopDialog.message)),
    '...naming the stop it will remove');
  t.assert(/calculated route will be discarded and recalculated from the remaining stops/.test(String(stopDialog.message)),
    '...and warning that the calculated route goes with it, rebuilt from what is left');
  t.equal(typeof stopDialog.onConfirm, 'function', '...with a confirm handler');
  t.equal(delWin.MapPanel.getWaypoints().length, 3,
    'a dialog that is not confirmed leaves the route exactly as it was');
  stopDialog.onConfirm();
  t.assert(delWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|End',
    'confirming removes that one stop');
  t.assert(delToasts.some(function (m) { return /A removed/.test(m); }),
    '...and announces which stop went');

  // Deleting down to a SINGLE stop: no route can exist, so the calculated route
  // is discarded with it. The copy has to say that rather than promise a
  // recalculation that cannot happen — and the panel has to actually do it, or
  // the polyline and the step list would outlive the stops they describe.
  // The drawn route is a set of MAP LAYERS, and it goes too: _updateStats drops
  // the route state for fewer than two stops, but the polyline, its step
  // markers and the dashed preview are separate — without taking them off, the
  // line would outlive the stops the dialog said it belonged to.
  var delRemoved = [];
  delWin.mapLeaflet.mapInstance = {
    removeLayer: function (l) { delRemoved.push(l); },
    _mpRoute: { tag: 'route' },
    _mpStepMarkers: { tag: 'steps' },
    _mpDistMarkers: { tag: 'dist' },
    _mpStepTooltip: { tag: 'tip' },
  };
  delDialogs.length = 0;
  delList._latestDeletes()[0].fire('click', stubEvent);
  var lastDialog = delDialogs[0] || {};
  t.assert(/Start will be removed from this route\. The calculated route will be discarded\.$/.test(String(lastDialog.message)),
    'deleting down to one stop warns the route is discarded, without promising a rebuild');
  t.equal(delSlot._els['#mp-route-details-link'].hidden, false,
    '...with the calculated route still there before the confirmation');
  lastDialog.onConfirm();
  t.equal(delWin.MapPanel.getWaypoints().length, 1, '...confirming removes the stop');
  t.equal(delSlot._els['#mp-route-details-link'].hidden, true,
    '...and the calculated route goes with it (no step list for stops that are gone)');
  t.equal(delSlot._els['#mp-calc-route-footer-btn'].hidden, false,
    '...leaving the Calculate CTA back in the footer');
  t.equal(delSlot._els['#mp-calc-route-wrap'].hidden, false,
    '...with its explanatory caption row, which steps aside with the button');
  t.equal(delWin.mapLeaflet.mapInstance._mpRoute, null,
    '...and the drawn polyline comes off the map with it');
  t.equal(delRemoved.length, 4,
    '...along with its step markers, distance markers and tooltip layer');
  delWin.MapPanel.unmount();

  // ── A route-tagged POI: the same guard, but a different truth ──
  // A POI is not a routing stop, so nothing about the calculated route changes
  // and the copy must not pretend otherwise.
  var tagDialogs = [];
  var tagWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowConfirmDialogV2: function (o) { tagDialogs.push(o); },
    globalShowToast: function () {}
  });
  var tagSlot = createTabSlotEl();
  var tagDeleteBtns = [];
  var tagList = tagSlot.querySelector('#mp-poi-list');
  var baseTagQsa = tagList.querySelectorAll;
  tagList.querySelectorAll = function (sel) {
    if (sel === '.mp-poi:not(.is-global) .mp-poi-actions .mp-delete-btn') {
      // A fresh stub per render, exactly as the real DOM hands out new nodes.
      tagDeleteBtns = [fakeRowBtn({ 'data-wp-idx': '1' })];
      return tagDeleteBtns;
    }
    return baseTagQsa.call(this, sel);
  };
  tagWin.MapPanel.mount(tagSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Spring', type: 'waypt', pointType: 'water' },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' },
    ],
  });
  t.equal(tagDeleteBtns.length, 1, 'a route-tagged POI row renders a delete button');
  tagDeleteBtns[0].fire('click', stubEvent);
  t.equal(tagDialogs.length, 1, 'deleting a route-tagged POI asks too');
  t.assert(/Delete this point of interest/.test(String(tagDialogs[0] && tagDialogs[0].title))
    && /Spring will be removed from this route/.test(String(tagDialogs[0] && tagDialogs[0].message)),
    '...naming the POI in the dialog');
  t.assert(/not part of the calculated route/.test(String(tagDialogs[0] && tagDialogs[0].message)),
    '...and saying what the route does (nothing \u2014 a POI is not a routing stop)');
  t.equal(tagWin.MapPanel.getWaypoints().length, 3, '...with nothing removed before the confirmation');
  tagDialogs[0].onConfirm();
  t.assert(tagWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|End',
    '...confirming removes the POI from the route');
  tagWin.MapPanel.unmount();

  // ── ONE removal entry point for BOTH surfaces (user request) ──
  // "Collapse the Map panel's stop deletion into one function shared by the
  // sidebar row button and the map's right-click menu, so both entry points
  // keep identical role handling, recalculation and copy."
  // The menu reaches removal through MapPanel.removeWaypoint (the bridge
  // MapView's context menu calls); it used to call the removal directly, so the
  // map deleted a stop — calculated route and all — without a word.
  function deleteEntryWindow(wps) {
    var dialogs = [];
    var toasts = [];
    var win = loadMapPanel({
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowConfirmDialogV2: function (o) { dialogs.push(o); },
      globalShowToast: function (m) { toasts.push(m); }
    });
    var slot = createTabSlotEl();
    var list = makeStopsList([
      { idx: 0, cls: 'is-origin', name: 'Start' },
      { idx: 1, cls: 'is-mid', name: 'A', handle: true },
      { idx: 2, cls: 'is-dest', name: 'End' },
    ]);
    slot._els['#mp-route-stops'] = list;
    win.MapPanel.mount(slot, {
      routeId: 'r-entry', routeName: 'Entry points', transportMode: 'walk',
      routeFeature: routeWithSteps(3),
      waypoints: wps || [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
        { lat: 40.05, lon: -3.05, name: 'A', type: 'waypt' },
        { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
      ],
    });
    return { win: win, slot: slot, list: list, dialogs: dialogs, toasts: toasts };
  }

  var sideEntry = deleteEntryWindow();
  sideEntry.list._latestDeletes()[1].fire('click', stubEvent);
  var mapEntry = deleteEntryWindow();
  t.equal(mapEntry.win.MapPanel.removeWaypoint(1), true,
    'the map menu\u2019s removeWaypoint reports that it asked (not that it deleted)');
  t.equal(sideEntry.dialogs.length, 1, 'the sidebar row asks before deleting');
  t.equal(mapEntry.dialogs.length, 1, 'the map menu asks too (it used to delete silently)');
  var sideEntryD = sideEntry.dialogs[0] || {};
  var mapEntryD = mapEntry.dialogs[0] || {};
  t.equal(String(mapEntryD.title), String(sideEntryD.title), 'both entry points use the same dialog title');
  t.equal(String(mapEntryD.message), String(sideEntryD.message),
    '...and the same copy, character for character (recalc warning included)');
  t.equal(String(mapEntryD.confirmLabel), String(sideEntryD.confirmLabel), '...and the same confirm label');
  t.equal(mapEntry.win.MapPanel.getWaypoints().length, 3,
    'the menu deletes nothing before the confirmation');
  // Guarded: a regression that removes the confirmation must FAIL the
  // assertions above, not crash the suite before them.
  var mapConfirm = (mapEntry.dialogs[0] || {}).onConfirm;
  if (typeof mapConfirm === 'function') mapConfirm();
  t.assert(mapEntry.win.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|') === 'Start|End',
    'confirming from the map menu removes the same stop the sidebar would have');
  t.assert(mapEntry.toasts.some(function (m) { return /A removed/.test(m); }),
    '...and announces it once');
  // Role handling lives inside the shared path, so the menu moves an endpoint
  // role exactly like the row: deleting the origin promotes the next stop.
  mapEntry.win.MapPanel.removeWaypoint(0);
  var secondConfirm = (mapEntry.dialogs[mapEntry.dialogs.length - 1] || {}).onConfirm;
  if (typeof secondConfirm === 'function') secondConfirm();
  var mapWps = mapEntry.win.MapPanel.getWaypoints();
  t.equal(mapWps.length, 1, 'the menu can delete the origin too');
  t.equal(mapWps[0].type, 'origin',
    '...and the survivor holds a real endpoint role (same re-derivation as the row)');
  mapEntry.win.MapPanel.unmount();
  sideEntry.win.MapPanel.unmount();

  // The classification is INSIDE the one entry point: the same menu item, on a
  // route-tagged POI index, gets the POI copy — the caller never decides.
  var poiEntry = deleteEntryWindow([
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.05, lon: -3.05, name: 'Spring', type: 'waypt', pointType: 'water' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
  ]);
  poiEntry.win.MapPanel.removeWaypoint(1);
  t.assert(/Delete this point of interest/.test(String((poiEntry.dialogs[0] || {}).title))
    && /Spring will be removed from this route/.test(String((poiEntry.dialogs[0] || {}).message))
    && /not part of the calculated route/.test(String((poiEntry.dialogs[0] || {}).message)),
    'the menu classifies a route-tagged POI itself and asks with the POI copy');
  t.equal(poiEntry.win.MapPanel.removeWaypoint(-1), false,
    'the POI sentinel with no open menu removes nothing (no silent library delete)');
  poiEntry.win.MapPanel.unmount();

  // Structurally: one removal, one place that performs it. The definition plus
  // the single confirmed call site — a third occurrence would mean a surface
  // that still removes on its own.
  t.equal((mpBootSrc.match(/_deleteWaypointAt\(/g) || []).length, 2,
    'exactly one call site performs a waypoint removal (the one confirmed path)');
  t.equal((mpBootSrc.match(/_requestDeleteWaypoint\(/g) || []).length, 5,
    'the definition + the sidebar\u2019s two row kinds + the map bridge + the card\u2019s action menu are the only mentions of the one entry point');
  t.assert(!/_confirmDeleteStop|_confirmDeleteTaggedPoi|_confirmDeletePoi/.test(mpBootSrc),
    'the retired per-surface delete wrappers are gone');

  // The confirmation copy is part of the shipped dictionary, in both locales.
  t.assert(/'panel\.map\.deleteStopTitle': 'Delete this stop\?',/.test(i18nDict)
    && /'panel\.map\.deleteStopTitle': '\u00bfEliminar esta parada\?',/.test(i18nDict)
    && /'panel\.map\.deleteStopRecalc': 'The calculated route will be discarded and recalculated from the remaining stops\.',/.test(i18nDict)
    && /'panel\.map\.deleteStopRecalc': 'La ruta calculada se descartar\u00e1 y se volver\u00e1 a calcular con las paradas restantes\.',/.test(i18nDict)
    && /'panel\.map\.deleteStopDiscard': 'La ruta calculada se descartar\u00e1\.',/.test(i18nDict)
    && /'panel\.map\.deletePoiMsg': /.test(i18nDict)
    && /'panel\.map\.deleteRoutePoiMsg': /.test(i18nDict),
    'the delete-confirmation copy exists in EN + ES');

  console.log('\n26d. An unconfirmed removal is a removal that does not happen');
  // The dialog is the ONE thing between the user and a deletion, so where it
  // cannot be shown the deletion must FAIL CLOSED. The old fallback ran the
  // removal anyway, which quietly made every delete entry point — the map's
  // right-click menu included — depend on the modal layer having loaded: with
  // no host, "asks first" was not true of any of them. `requireConfirmation` is
  // the contract that closes it, and both removal entry points pass it.
  var noHostStore = makeFakePoiStore([
    { id: 'p-1', name: 'Water cache', lat: 40.3, lon: -3.3 },
    { id: 'p-2', name: 'Ridge camp', lat: 40.4, lon: -3.4 }
  ]);
  // Deliberately NO globalShowConfirmDialogV2 in this window.
  var noHostWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function () {},
    __poiStoreFactory: function () { return noHostStore; },
  });
  var noHostSlot = createTabSlotEl();
  var noHostList = makeStopsList([
    { idx: 0, cls: 'is-origin', name: 'Start' },
    { idx: 1, cls: 'is-mid', name: 'A', handle: true },
    { idx: 2, cls: 'is-dest', name: 'End' },
  ]);
  noHostSlot._els['#mp-route-stops'] = noHostList;
  // The POI library's own rows (id-keyed) — one delete button, as rendered.
  var noHostPoiBtns = [];
  var noHostPoiList = noHostSlot.querySelector('#mp-poi-list');
  var baseNoHostQsa = noHostPoiList.querySelectorAll;
  noHostPoiList.querySelectorAll = function (sel) {
    if (sel === '.mp-poi-delete-btn') {
      noHostPoiBtns = [fakeRowBtn({ 'data-poi-id': 'p-1' })];
      return noHostPoiBtns;
    }
    return baseNoHostQsa.call(this, sel);
  };
  noHostWin.MapPanel.mount(noHostSlot, {
    newRoute: true,
    routeFeature: routeWithSteps(3),
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.05, lon: -3.05, name: 'A', type: 'waypt' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
    ],
  });
  noHostList._latestDeletes()[1].fire('click', stubEvent);
  t.equal(noHostWin.MapPanel.getWaypoints().length, 3,
    'with no dialog host the sidebar\u2019s \u{1F5D1} removes nothing (fail closed)');
  t.equal(noHostWin.MapPanel.getWaypoints().map(function (w) { return w.name; }).join('|'), 'Start|A|End',
    '...and the route is exactly what it was');
  t.equal(noHostWin.MapPanel.removeWaypoint(1), false,
    'the map menu\u2019s removeWaypoint reports that it could not ask — and does not delete');
  t.equal(noHostWin.MapPanel.getWaypoints().length, 3,
    '...leaving the stop on the route the menu was opened on');
  t.equal(noHostPoiBtns.length, 1, 'the POI library row renders its delete button');
  noHostPoiBtns[0].fire('click', stubEvent);
  t.equal(noHostStore.snapshot().pois.length, 2,
    'an unaskable POI delete leaves the library alone (the store never saw a remove)');
  t.equal(noHostStore.calls.remove.length, 0, '...no remove reached the store at all');
  noHostWin.MapPanel.unmount();
  // The OTHER fallback keeps its behaviour on purpose: a leave guard whose
  // question cannot be shown proceeds instead of refusing, because refusing
  // would trap the user inside the sheet with no way out.
  var noHostLeave = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
  });
  var noHostLeaveSlot = createSlotEl();
  noHostLeaveSlot.closest = function () { return fullWrapper; };
  noHostLeave.MapPanel.mount(noHostLeaveSlot, {
    newRoute: true,
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'North Peak', type: 'origin' }],
    transportMode: 'walk',
  });
  noHostLeave.MapPanel.addWaypoint(40.1, -3.1, 'Creek');
  var noHostLeaveProceeds = 0;
  noHostLeave.MapPanel.beforeShellNav('back', function () { noHostLeaveProceeds++; });
  t.equal(noHostLeaveProceeds, 1,
    'the leave guard still lets the user out when the discard dialog cannot be shown');
  noHostLeave.MapPanel.unmount();
  // Structurally: every removal asks, and the three destructive call sites —
  // two delete entry points plus Clear route — are the ones that pass the flag.
  t.equal((mpBootSrc.match(/requireConfirmation: true/g) || []).length, 3,
    'exactly the three deletions require a confirmation (stop, POI, clear route)');
  t.assert(/if \(o\.requireConfirmation\) return false;/.test(mpBootSrc),
    'and the helper fails closed for them instead of running the action unasked');

  console.log('\n26e. The map menu\u2019s delete item names what the menu is on');
  // The menu is MapView's markup: hardcoded English, the SAME word for both
  // targets. Only the panel knows what the menu was opened on, and the two
  // targets are removed by different confirmations, so the panel labels the
  // item on every open (the header above it already works this way). The label
  // is rewritten through one helper; the RENDERED result is proven against a
  // real Leaflet marker in the browser harness, the wiring here.
  var labelWrites = mpBootSrc.match(/_setMapCtxDeleteLabel\(_t\('panel\.map\.[a-zA-Z]+'/g) || [];
  t.assert(labelWrites.length === 2
    && labelWrites.indexOf("_setMapCtxDeleteLabel(_t('panel.map.removeWaypoint'") >= 0
    && labelWrites.indexOf("_setMapCtxDeleteLabel(_t('panel.map.removePoi'") >= 0,
    'each of the two menu openers labels the item for ITS target (stop vs saved POI)');
  // The writer resolves the label SPAN first and carries its data-i18n key with
  // it (a locale reapply must not undo the label), then falls back to the last
  // text node. Asserting the old single-argument shape was asserting a duplicate
  // label, so this pins the current contract.
  t.assert(/function _setMapCtxDeleteLabel\(text, i18nKey\) \{[\s\S]{0,900}?querySelector\('\[data-i18n\]'\)/.test(mpBootSrc)
    && /if \(i18nKey\) label\.setAttribute\('data-i18n', i18nKey\);\s*\n\s*else label\.removeAttribute\('data-i18n'\);\s*\n\s*label\.textContent = text;/.test(mpBootSrc),
    'the label writer replaces the label SPAN (and keeps its i18n key in sync)');
  t.assert(/function _setMapCtxDeleteLabel\(text, i18nKey\) \{[\s\S]{0,1600}nodeType === 3/.test(mpBootSrc),
    '...and still falls back to the item\u2019s TEXT node when there is no span');
  t.assert(!/_setMapCtxDeleteLabel\([\s\S]{0,200}innerHTML/.test(mpBootSrc),
    '...and never rebuilds the item\u2019s markup (its U+FE0F bin span stays intact)');
  t.assert(/'panel\.map\.removePoi': 'Remove POI',/.test(i18nDict)
    && /'panel\.map\.removePoi': 'Eliminar punto de inter\u00e9s',/.test(i18nDict),
    'the POI label exists in EN + ES');
  t.assert(/'panel\.map\.removeWaypoint': 'Remove waypoint',/.test(i18nDict)
    && /'panel\.map\.removeWaypoint': 'Eliminar waypoint',/.test(i18nDict),
    'the route-stop label the menu item now uses is the dictionary\u2019s own (it existed unused)');

  console.log('\n27. A POI row\u2019s icon opens the point-type picker');
  // User request: tapping the icon at the head of a POI row must offer the POI's
  // type — the same picker the map menu opens, without leaving the list. Driven
  // through the real wiring: row icon button → popover → option click → the
  // target's ONE commit path (the store for a saved POI, the waypoint for a
  // route-tagged one).
  /** One row control (an icon button, a delete button): attributes it really
   *  reads back through getAttribute, and listeners `fire` can drive. */
  function fakeRowBtn(attrs) {
    var listeners = {};
    var own = Object.assign({}, attrs);
    var el = {
      _attrs: own,
      getAttribute: function (k) { return own[k] === undefined ? null : own[k]; },
      setAttribute: function (k, v) { own[k] = String(v); },
      // The type popover anchors on the icon that opened it.
      getBoundingClientRect: function () { return { top: 100, right: 200, bottom: 126, left: 174, width: 26, height: 26 }; },
      addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      fire: function (t, ev) {
        var self = this;
        (listeners[t] || []).forEach(function (fn) { fn.call(self, ev || stubEvent); });
      },
    };
    return el;
  }
  var iconStore = makeFakePoiStore([
    { id: 'p-1', name: 'Water cache', lat: 40.3, lon: -3.3, pointType: 'water' },
    { id: 'p-2', name: 'Ridge camp', lat: 40.4, lon: -3.4 }
  ]);
  var iconWin = loadMapPanel({
    addEventListener: function () {}, removeEventListener: function () {},
    globalShowToast: function () {},
    __poiStoreFactory: function () { return iconStore; },
    // The canonical type catalog the picker reads (RouteUiHelpers.POINT_TYPES).
    RouteUiHelpers: {
      POINT_TYPES: [
        { key: 'landmark', icon: '🏛️', labelKey: 'panel.map.pointTypeLandmark' },
        { key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' },
        { key: 'shelter', icon: '🛖', labelKey: 'panel.map.pointTypeShelter' },
      ],
    },
  });
  var iconSlot = createTabSlotEl();
  // The list stubs are handed out by selector. Fresh button stubs per render,
  // exactly as the real DOM builds fresh nodes — so a click drives the handlers
  // registered by the LATEST render (and never a survivor's duplicate).
  var iconList = iconSlot.querySelector('#mp-poi-list');
  var lastIcons = [];
  var baseIconQsa = iconList.querySelectorAll;
  iconList.querySelectorAll = function (sel) {
    if (sel === '.mp-poi-icon-btn') {
      lastIcons = [fakeRowBtn({ 'data-poi-id': 'p-1' }), fakeRowBtn({ 'data-wp-idx': '1' })];
      return lastIcons;
    }
    return baseIconQsa.call(this, sel);
  };
  iconWin.MapPanel.mount(iconSlot, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Spring', type: 'waypt', pointType: 'water' }
    ],
  });
  const poiIconHtml = iconSlot._els['#mp-poi-list'].innerHTML;
  t.assert(/class="mp-poi-icon mp-poi-icon-btn" data-poi-id="p-1"/.test(poiIconHtml),
    'a saved POI\u2019s icon IS the type button, keyed by store id');
  t.assert(/class="mp-poi-icon mp-poi-icon-btn" data-wp-idx="1"/.test(poiIconHtml),
    '...and a route-tagged POI\u2019s icon is keyed by its waypoint index');
  t.assert(/aria-haspopup="true" aria-expanded="false"/.test(poiIconHtml),
    '...announcing the popover it opens (and its closed state)');
  t.assert(/title="Change type: Water cache"/.test(poiIconHtml),
    '...named for the POI it changes, so the icon-only control is not anonymous');

  // ── A saved POI: the choice goes through the STORE (durable, id-keyed) ──
  var savedBtn = lastIcons[0];
  var campOpt = makeTypeOption('shelter');
  iconWin.__pickerEls = { '.mp-wp-type-opt': [campOpt] };
  savedBtn.fire('click');
  var iconMade = iconWin.__createdEls || [];
  var typePop = iconMade[iconMade.length - 1];
  t.assert(typePop && /mp-poi-type-popover/.test(String(typePop.className))
    && /mp-wp-ctx-popover/.test(String(typePop.className)),
    'tapping the icon opens the picker popover on the shared popover surface');
  var typePopHtml = String((typePop && typePop.innerHTML) || '');
  t.assert(/class="mp-wp-type-opt[^"]*active" data-point-type-key="water"/.test(typePopHtml),
    '...with the POI\u2019s CURRENT type marked active');
  // One catalogue, two hosts: the sidebar's picker is a trigger + anchored
  // popover, but a floating host (this icon popover, the waypoint "Set type"
  // submenu) IS the popover, so it renders the option list DIRECTLY. Nesting
  // the anchored popover inside it clipped the list to a sliver and hid the
  // custom-type row (user report 2026-11-29).
  t.assert(/class="mp-wp-type-grid" role="radiogroup"/.test(typePopHtml)
    && /data-point-type-custom-input/.test(typePopHtml)
    && !/class="sr-poi-type-pop"/.test(typePopHtml)
    && !/data-mp-type-toggle/.test(typePopHtml),
    '...drawing the places rail\u2019s catalogue directly, with the custom-type row, and no nested clipped popover');
  t.equal(savedBtn.getAttribute('aria-expanded'), 'true', '...and marking the icon expanded');
  campOpt.fire('click');
  t.deepEqual(iconStore.calls.update, [['p-1', { pointType: 'shelter', customPointType: null }]],
    'picking a type writes a saved POI through the store (so it persists for every route)');
  t.equal(savedBtn.getAttribute('aria-expanded'), 'false', '...and the popover closes behind the choice');

  // ── A route-tagged POI: the choice goes onto the route waypoint ──
  var taggedIcon = lastIcons[1];
  var summitOpt = makeTypeOption('summit');
  iconWin.__pickerEls = { '.mp-wp-type-opt': [summitOpt] };
  taggedIcon.fire('click');
  summitOpt.fire('click');
  t.equal(iconWin.MapPanel.getWaypoints()[1].pointType, 'summit',
    'picking a type on a route-tagged POI writes onto the route waypoint');
  t.deepEqual(iconStore.calls.update.length, 1,
    '...without touching the account library it does not belong to');

  // ── The icon is a toggle, and the row tap still centres the map ──
  var toggleBtn = lastIcons[0];
  var backOpt = makeTypeOption('shelter');
  iconWin.__pickerEls = { '.mp-wp-type-opt': [backOpt] };
  toggleBtn.fire('click');
  t.equal(toggleBtn.getAttribute('aria-expanded'), 'true', 'the picker opens from a second row\u2019s icon');
  toggleBtn.fire('click');
  t.equal(toggleBtn.getAttribute('aria-expanded'), 'false', '...and a second tap on that same icon closes it');

  // ── Contract guards: the row tap and the icon must not fight ──
  t.assert((mpBootSrc.match(/closest\('\.mp-poi-icon-btn'\)/g) || []).length === 2,
    'both POI row tap handlers skip the icon, so changing the type never also flies the map');
  t.assert(/function _openPoiTypePicker\(anchorEl, target, opts\)/.test(mpBootSrc)
    && /_wireTypePickerControls\(pop, target, function \(\) \{ _closePoiTypePopover\(false\); \}, opts\)/.test(mpBootSrc),
    'the icon popover reuses the one picker + commit path (no second type grid)');
  t.assert(/\.mp-poi-icon-btn:focus-visible \{/.test(stopCss)
    && /\.mp-poi-icon-btn\[aria-expanded="true"\] \{/.test(stopCss)
    && /\.mp-poi-type-popover \.mp-wp-type-picker \{/.test(stopCss),
    'the icon button has a visible focus ring + an open state, and the popover declares the picker\u2019s box');
  const iconPhoneBlocks = stopCss.split('@media').filter(function (b) {
    return b.indexOf('(max-width: 560px)') !== -1;
  });
  t.assert(iconPhoneBlocks.some(function (b) { return /\.mp-poi-icon-btn \{ min-width: 44px/.test(b); }),
    'the icon clears the 44px touch target on phones (AGENTS \u00a75.2)');
  t.assert(/'panel\.map\.changeType': 'Change type',/.test(i18nDict)
    && /'panel\.map\.changeType': 'Cambiar tipo',/.test(i18nDict)
    && /'panel\.map\.changeTypeFor': 'Change type: \{name\}',/.test(i18nDict)
    && /'panel\.map\.changeTypeFor': 'Cambiar tipo: \{name\}',/.test(i18nDict),
    'the icon\u2019s label exists in EN + ES (interpolated per POI)');
  iconWin.MapPanel.unmount();

  console.log('\n28. Adding a POI asks for its type first');
  // User request: "when adding a POI we need a popover so the user can select
  // the type". The picker IS the commit step, so the two failures worth pinning
  // are (a) dismissing it must not invent a marker, and (b) picking must create
  // exactly one, with that type — driven through the real click handlers.
  function addPoiSetup(armed, extraDeps, mountOpts) {
    var toasts = [];
    var store = makeFakePoiStore();
    var deps = {
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function (msg, type) { toasts.push(msg + '|' + type); },
      __poiStoreFactory: function () { return store; },
      RouteUiHelpers: {
        POINT_TYPES: [
          { key: 'landmark', icon: '🏛️', labelKey: 'panel.map.pointTypeLandmark' },
          { key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' },
          { key: 'shelter', icon: '🛖', labelKey: 'panel.map.pointTypeShelter' },
        ],
        POI_NEARBY_MAX_KM: 0.3,
        // The real proximity rule lives in js/route-ui-helpers.mjs and is tested
        // there (line distance, one radius). This stub answers the same shape so
        // the panel's OWN filtering path is exercised against the seam it calls.
        routePoisNearby: function (waypoints, pois, maxKm) {
          var radius = (typeof maxKm === 'number') ? maxKm : 0.3;
          var out = [];
          (Array.isArray(pois) ? pois : []).forEach(function (poi) {
            var best = Infinity;
            for (var i = 0; i < (waypoints || []).length; i++) {
              var dLat = (Number(poi.lat) - waypoints[i].lat) * 111;
              var dLon = (Number(poi.lon) - waypoints[i].lon) * 111 * Math.cos(waypoints[i].lat * Math.PI / 180);
              var d = Math.sqrt(dLat * dLat + dLon * dLon);
              if (d < best) best = d;
            }
            if (best <= radius) out.push({ poi: poi, routeKm: best });
          });
          return out;
        },
      },
    };
    if (extraDeps) Object.keys(extraDeps).forEach(function (k) { deps[k] = extraDeps[k]; });
    var w = loadMapPanel(deps);
    var slot = createTabSlotEl();
    w.MapPanel.mount(slot, mountOpts || { newRoute: true, waypoints: [{ lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' }] });
    if (armed !== false) w.MapPanel.setPendingWaypoint(41.2345, -4.5678);
    return { win: w, slot: slot, store: store, toasts: toasts, btn: slot._els['#mp-add-poi-btn'] };
  }
  var addA = addPoiSetup();
  var clickListenersIdle = addA.win.__docListenerCount('click');
  addA.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  addA.btn.fire('click');
  var popA = (addA.win.__createdEls || []).slice(-1)[0];
  var popAHtml = String((popA && popA.innerHTML) || '');
  t.assert(/class="mp-wp-type-opt[^"]*active" data-point-type-key=""/.test(popAHtml),
    'the picker opens on None — nothing is assigned to a marker that does not exist yet');
  t.equal((popAHtml.match(/aria-checked="true"/g) || []).length, 1,
    '...with exactly ONE checked option (a radiogroup cannot report two)');
  t.assert(!/data-point-type-key="location"[^>]*aria-checked="true"/.test(popAHtml),
    '...and Location is no longer preselected as if the user had chosen it');
  t.equal(addA.btn.getAttribute('aria-expanded'), 'true',
    '...with the button that opened it marked expanded');
  // Dismiss: an outside click (the capture-phase listener the popover installs).
  addA.win.__fireDoc('click', { target: {} });
  t.equal(addA.store.calls.add.length, 0, 'dismissing the picker creates NOTHING');
  t.equal(addA.btn.getAttribute('aria-expanded'), 'false', '...and the popover closes');
  t.equal(addA.btn.disabled, false,
    '...leaving the draft armed, so the button can be pressed again');
  t.assert(!addA.toasts.some(function (s) { return /POI added/.test(s); }),
    '...and never claiming a POI was added');
  t.equal(addA.win.__docListenerCount('click'), clickListenersIdle,
    '...with its document listeners taken off again (no leak per dismissal)');

  // Escape is the other dismissal, and it hands focus back to the button.
  addA.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  addA.btn.fire('click');
  addA.btn._focused = false;
  addA.win.__fireDoc('keydown', { key: 'Escape', preventDefault: function () {} });
  t.equal(addA.store.calls.add.length, 0, 'Escape cancels the add as well');
  t.equal(addA.btn._focused, true, '...returning focus to the button it came from');

  // "None" is still a real answer: an untyped marker, exactly what this button
  // produced before the picker existed.
  addA.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('')] };
  addA.btn.fire('click');
  addA.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  t.equal(addA.store.calls.add.length, 1, 'choosing None adds the marker');
  t.assert((addA.store.calls.add[0] || {}).pointType === undefined,
    '...without inventing a type for it');
  t.equal(addA.btn.disabled, true, '...and the draft is spent (the button is idle again)');
  t.assert(addA.toasts.some(function (s) { return /POI added\|success/.test(s); }),
    '...announced once, as a success');

  // A custom type rides the same write path (the input\u2019s Enter handler).
  var addB = addPoiSetup();
  addB.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('shelter')] };
  addB.btn.fire('click');
  addB.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  var poiB = addB.store.calls.add[0] || {};
  t.equal(poiB.name, 'POI 1', 'a second POI is named after the list it joins');
  t.equal(poiB.lat, 41.2345, '...at the drafted latitude');
  t.assert(addB.slot._els['#mp-poi-list'].innerHTML.indexOf('data-poi-lat="41.2345"') !== -1,
    '...and it is listed in the POIs tab');

  // A second press on the SAME button closes the picker (the anchor is a
  // toggle), and — because the choice creates — nothing is saved.
  addB.win.MapPanel.setPendingWaypoint(42.5, -5.5);
  addB.btn.fire('click');
  addB.btn.fire('click');
  t.equal(addB.btn.getAttribute('aria-expanded'), 'false',
    'a second press closes the picker instead of stacking one');
  t.equal(addB.store.calls.add.length, 1, '...and creates nothing');

  // The MAP's right-click "Add as POI" (user request: the menu offers Add as
  // Waypoint AND Add as POI, with the type chosen): the type grid must open at
  // the CLICK POINT, with or without the sidebar button — the menu is pressed on
  // the map, so a control elsewhere on screen is not the anchor the user is
  // looking at.
  var addD = addPoiSetup(false);
  addD.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  var mapAnchor = { left: 640, right: 640, top: 300, bottom: 300, width: 0, height: 0 };
  addD.win.MapPanel.addPoiFromMap(41.9, -4.1, { anchorRect: mapAnchor });
  var popD = (addD.win.__createdEls || []).slice(-1)[0];
  t.assert(!!popD && /mp-poi-type-popover/.test(String(popD.className)),
    'the map menu opens the type picker (the item is wired to a type choice, not a bare add)');
  t.assert(popD && popD._mpAnchorRect === mapAnchor,
    '...anchored on the CLICK POINT the menu handed over');
  t.assert(popD && popD.style.left === '470px' && popD.style.top === '304px',
    '...placed against that point (default 170×180 box, right-aligned, 4px below)',
    popD && [popD.style.left, popD.style.top]);
  addD.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  t.equal(addD.store.calls.add.length, 1, '...and the chosen type creates the POI in one write');
  t.equal((addD.store.calls.add[0] || {}).pointType, 'water',
    '...stamped with the type the user picked at the click point');

  // Without the sidebar button on screen the picker still opens (the panel
  // collapsed to its rail, or a layout where the POI tab is elsewhere).
  var addE = addPoiSetup(false);
  addE.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('shelter')] };
  // (the slot's querySelector re-creates missing entries lazily, so the button
  // has to be taken out of the lookup itself to model a panel without it)
  var addEQuery = addE.slot.querySelector;
  addE.slot.querySelector = function (sel) {
    if (sel === '#mp-add-poi-btn') return null;
    return addEQuery.call(this, sel);
  };
  addE.win.MapPanel.addPoiFromMap(40.5, -3.5, { anchorRect: mapAnchor });
  var popE = (addE.win.__createdEls || []).slice(-1)[0];
  t.assert(!!popE && /mp-poi-type-popover/.test(String(popE.className)),
    'a missing sidebar button does NOT silence the map menu\u2019s picker');
  t.assert(popE && !popE._mpOwnerBtn, '...it simply has no button to mark expanded');
  addE.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  t.equal(addE.store.calls.add.length, 1, '...and its choice creates the POI too');

  // THE MENU'S PRESS IS NOT A MAP PRESS (user report 2026-12-05: "I added a POI
  // but the coordinates chosen or the icon displaying is wrong … those are
  // menus and shouldn't update the coordinates previously selected"). The
  // context menu is rendered INSIDE the map container, so its click bubbled to
  // Leaflet, fired the map's own click handler and re-armed the pending
  // waypoint at the menu's position — after the menu had handed the right point
  // to `addPoiFromMap`. The POI was then created where the menu sat.
  var addF = addPoiSetup(false);
  addF.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  addF.win.MapPanel.addPoiFromMap(41.9, -4.1, { anchorRect: mapAnchor });
  addF.win.MapPanel.setPendingWaypoint(40.0, -3.0); // the menu's own map position
  addF.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  t.equal(addF.store.calls.add.length, 1, 'a click between the menu and the type choice still creates one POI');
  var addFCreated = addF.store.calls.add[0] || {};
  t.equal(addFCreated.lat, 41.9, 'at the RIGHT-CLICKED latitude, not the menu\u2019s');
  t.equal(addFCreated.lon, -4.1, 'and longitude');
  t.equal(addFCreated.pointType, 'water', 'with the type the user picked');

  // MapView side of the same contract: the item ships an SVG (not a font glyph)
  // and hands the click point over with the call.
  var mapViewCtx = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
  t.assert(/data-ctx-action="add-poi" role="menuitem">\s*\n\s*<span aria-hidden="true"><svg class="ul-ico-svg"/.test(mapViewCtx),
    'the menu\u2019s Add-as-POI item draws inline SVG chrome (no glyph a font can box)');
  t.assert(mapViewCtx.indexOf('M12 4.5 2.5 20h19L12 4.5z') !== -1,
    '...the same camp geometry the panel\u2019s other pitch surfaces use');
  t.assert(!/add-poi[\s\S]{0,220}?\u{1F3D5}/u.test(mapViewCtx), '...and no bare \u{1F3D5} is left in the item');
  t.assert(/function _ctxAnchorRect\(\)[\s\S]{0,600}?getBoundingClientRect\(\)[\s\S]{0,300}?latLngToContainerPoint/.test(mapViewCtx),
    'the anchor is MEASURED (container box + Leaflet container point), never guessed');
  t.assert(/addPoiFromMap\(_ctxLat, _ctxLon, \{ anchorRect: _ctxAnchorRect\(\) \}\)/.test(mapViewCtx),
    '...and the menu passes it with the call');
  t.assert(/ctxItems\[ci\]\.addEventListener\('click', function \(ev\) \{[\s\S]{0,700}?ev\.stopPropagation\(\)/.test(mapViewCtx),
    '...and a menu press never reaches the map\u2019s own click handler');

  // A repaint of the ROWS must not take the map-menu chooser down with it: it
  // hangs on the map click, not on a row (a keystroke in the POI search or the
  // store\u2019s async refresh used to make the chooser flash away, so the type was
  // never actually choosable). Row-anchored choosers DO still go with the rows.
  t.assert(/if \(anchorInLists \|\| orphaned\) _closePoiTypePopover\(false\);/.test(mpBootSrc)
    && /var anchorInLists = !!\(pickerAnchor/.test(mpBootSrc)
    && !/function _renderWaypointList\(\) \{\n\s*if \(_readOnlyMode\) return;\n\s*\/\/[^\n]*\n\s*_closePoiTypePopover\(false\);/.test(mpBootSrc),
    'the list render closes the type chooser only when the row it hangs on is being replaced');
  t.assert(/for \(var o = 0; o < orphans\.length; o\+\+\) \{[\s\S]{0,340}?if \(orphans\[o\] === _poiTypePopover\) continue;/.test(mpBootSrc),
    '...and the orphan sweep spares the chooser that outlived the render');

  // Unarmed button (no draft): the picker refuses to open at all — there is
  // nothing to type. The stale-render guard stays behind it.
  var addC = addPoiSetup(false);
  addC.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('shelter')] };
  addC.btn.fire('click');
  var popC = (addC.win.__createdEls || []).slice(-1)[0];
  t.assert(!popC || !/mp-poi-type-popover/.test(String(popC.className)),
    'an unarmed Add POI button opens no picker (there is nothing to type)');
  t.equal(addC.store.calls.add.length, 0, '...and nothing can be created from it');

  // Source contracts: one add path, one picker, and the type travels with the
  // create call instead of a follow-up write.
  t.assert(/function _openPoiTypePicker\(anchorEl, target, opts\)/.test(mpBootSrc)
    && /function _openNewPoiTypePicker\(anchorEl, anchorRect\)/.test(mpBootSrc)
    && /_openNewPoiTypePicker\(addPoiBtn\)/.test(mpBootSrc),
    'the add flow reuses the ONE picker (no second type grid in the panel)');
  t.assert(/function _createDraftPoi\(patch\)[\s\S]{0,1000}?fields\.pointType = patch\.pointType;/.test(mpBootSrc),
    'the chosen type is part of the single store.add call');
  t.assert(/function _wireTypePickerControls\(rootEl, target, onDone, opts\)/.test(mpBootSrc)
    && /if \(afterApply\) \{ afterApply\(patch\); return; \}/.test(mpBootSrc),
    'a target that CREATES its subject owns the aftermath (no \u201ctype set\u201d toast for a create)');
  t.assert(/'panel\.map\.choosePoiType': 'POI type',/.test(i18nDict)
    && /'panel\.map\.choosePoiType': 'Tipo de POI',/.test(i18nDict),
    'the picker\u2019s POI label exists in EN + ES');

  console.log('\n29. Marker-type filters are built from the pins on the map');
  // User request: "map markers need dynamic filters based on the type". Two
  // things are worth pinning and both are driven through the shipping handlers:
  // the chip set follows the DATA (not the catalog), and a chip hides that
  // type's PINS only — the sidebar row stays so the place is still editable.
  var filterDrawn = [];
  /** `storedValues` is optional ON PURPOSE: every section that does not ask for
   *  persistence keeps exercising the "no versioned helper loaded" path (the
   *  classic vm harness / a shell that has not booted it), where the toggles must
   *  still work for the session and simply not be remembered. */
  function makeFilterWindow(seedPois, waypoints, storedValues, mountProps, fetchFn) {
    var store = makeFakePoiStore(seedPois || []);
    var storage = { values: storedValues || {}, sets: [] };
    var instance = {
      _mpWpGroup: null, _mpPoiGroup: null, _mpRoute: null,
      removeLayer: function () {}, addLayer: function () {}, hasLayer: function () { return false; },
      on: function () {}, invalidateSize: function () {}, fitBounds: function () {}, setView: function () {},
      latLngToContainerPoint: function () { return { x: 0, y: 0 }; }, eachLayer: function () {},
    };
    var deps = {
      fetch: fetchFn,
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function () {},
      __poiStoreFactory: function () { return store; },
      RouteUiHelpers: {
        POINT_TYPES: [
          { key: 'landmark', icon: '🏛️', labelKey: 'panel.map.pointTypeLandmark' },
          { key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' },
          { key: 'shelter', icon: '🛖', labelKey: 'panel.map.pointTypeShelter' },
        ],
        POI_NEARBY_MAX_KM: 0.3,
        // The real proximity rule lives in js/route-ui-helpers.mjs and is tested
        // there (line distance, one radius). This stub answers the same shape so
        // the panel's OWN filtering path is exercised against the seam it calls.
        routePoisNearby: function (waypoints, pois, maxKm) {
          var radius = (typeof maxKm === 'number') ? maxKm : 0.3;
          var out = [];
          (Array.isArray(pois) ? pois : []).forEach(function (poi) {
            var best = Infinity;
            for (var i = 0; i < (waypoints || []).length; i++) {
              var dLat = (Number(poi.lat) - waypoints[i].lat) * 111;
              var dLon = (Number(poi.lon) - waypoints[i].lon) * 111 * Math.cos(waypoints[i].lat * Math.PI / 180);
              var d = Math.sqrt(dLat * dLat + dLon * dLon);
              if (d < best) best = d;
            }
            if (best <= radius) out.push({ poi: poi, routeKm: best });
          });
          return out;
        },
      },
      L: {
        layerGroup: function () {
          var layers = [];
          return {
            addLayer: function (l) { layers.push(l); },
            addTo: function () { return this; },
            getLayers: function () { return layers; },
            eachLayer: function (fn) { for (var i = 0; i < layers.length; i++) fn(layers[i]); },
            getBounds: function () { return { _b: true }; },
          };
        },
        DomEvent: { preventDefault: function () {}, stopPropagation: function () {} },
      },
      mapLeaflet: {
        mapInstance: null,
        // The panel refuses to boot the inline map without the shared opener
        // entry point, so the stub has to carry it (the boot helper itself is
        // replaced below).
        openMap: function () {},
        readHomeLocation: function () { return { lat: 40, lon: -3, name: 'Home' }; },
        mapPreviewHtml: function () { return ''; },
        waypointTooltipHtml: function () { return ''; },
        applyMarkerColors: function () {},
        clearRouteOverlays: function () { return 0; },
        createRoutePolyline: function () { return { addTo: function () { return this; }, getBounds: function () { return { _b: true }; } }; },
        makeWaypointMarker: function (Lg, lat, lon, num, color, icon) {
          // The real marker is a Leaflet marker: it reports its handlers and, once
          // on a map, carries `dragging`. The stub mirrors both so the drag path
          // is drivable here exactly as Leaflet drives it.
          var stub = {
            on: function (name, fn) { stub._handlers[name] = fn; },
            off: function () {},
            _handlers: {},
            _mpWpIdx: num - 1,
            dragging: { enabled: false, enable: function () { this.enabled = true; } },
            getLatLng: function () { return { lat: lat, lng: lon }; },
            getTooltip: function () { return null; }
          };
          filterDrawn.push({ lat: lat, icon: icon, marker: stub });
          return stub;
        },
        bootInlineMap: function (opts) {
          fwin.mapLeaflet.mapInstance = instance;
          if (opts && typeof opts.onReady === 'function') opts.onReady();
          return true;
        },
      },
    };
    if (storedValues) {
      deps.TripDialedStorage = {
        get: function (k, dflt) {
          return Object.prototype.hasOwnProperty.call(storage.values, k) ? storage.values[k] : dflt;
        },
        set: function (k, v) { storage.sets.push([k, v]); storage.values[k] = v; },
      };
    }
    var fwin = null;
    fwin = loadMapPanel(deps);
    var slot = createTabSlotEl();
    // A viewer mount carries `readOnly` (and never `newRoute`, which would turn
    // it back into an editor) — see the viewer filter block below.
    fwin.MapPanel.mount(slot, mountProps
      ? Object.assign({ waypoints: waypoints || [] }, mountProps)
      : { newRoute: true, waypoints: waypoints || [] });
    return { win: fwin, slot: slot, store: store, storage: storage };
  }
  /** A chip stub whose target resolves the way the real button does. */
  function fakeFilterChip(key) {
    return {
      _focused: false,
      getAttribute: function (k) { return k === 'data-poi-type-filter' ? key : null; },
      closest: function () { return this; },
      focus: function () { this._focused = true; },
    };
  }
  function pressFilterChip(setup, key) {
    var chip = fakeFilterChip(key);
    setup.slot._els['#mp-poi-filters'].fire('click', { target: chip, preventDefault: function () {}, stopPropagation: function () {} });
    return chip;
  }
  var filterSetup = makeFilterWindow(
    [
      { id: 'p-1', name: 'Spring', lat: 40.1, lon: -3.1, pointType: 'water' },
      { id: 'p-2', name: 'Ridge camp', lat: 40.2, lon: -3.2, pointType: 'shelter' },
      { id: 'p-3', name: 'Unnamed spot', lat: 40.3, lon: -3.3 },
      { id: 'p-4', name: 'Dry spring', lat: 40.4, lon: -3.4, pointType: 'water' },
    ],
    [
      { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
      { lat: 41.3, lon: -4.3, name: 'Tank', type: 'waypt', pointType: 'water' },
      { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' },
    ]
  );
  var filterRow = filterSetup.slot._els['#mp-poi-filters'];
  var filterHtml = String(filterRow.innerHTML);
  t.equal(filterRow.hidden, false, 'the chip row shows while there is something to filter');
  t.assert(/data-poi-type-filter="\*"/.test(filterHtml), '...offering an All reset');
  // The ICON/count/pressed state is the rendering contract here; the chip LABEL
  // is the catalog entry's dictionary text (asserted at source level below),
  // and this harness resolves _t through window.globalT, which is not mounted —
  // so the label reads as its raw key and is matched as such.
  t.assert(/data-poi-type-filter="water"[^>]*aria-pressed="true"[^>]*>\s*<span class="mp-poi-filter-ico" aria-hidden="true"><svg[\s\S]*?<\/span> [^<]*<span class="mp-poi-filter-n">3<\/span>/.test(filterHtml),
    '...one chip per type PRESENT, with its own stroke icon + count (the route-tagged water stop counts too)');
  t.assert(/data-poi-type-filter="shelter"[^>]*>\s*<span class="mp-poi-filter-ico" aria-hidden="true"><svg[\s\S]*?<\/span> [^<]*<span class="mp-poi-filter-n">1<\/span>/.test(filterHtml)
    && /data-poi-type-filter=""[^>]*>\s*<span class="mp-poi-filter-ico" aria-hidden="true"><svg[\s\S]*?M12 21s6-5\.3[\s\S]*?<\/span> Untyped <span class="mp-poi-filter-n">1<\/span>/.test(filterHtml),
    '...including the untyped bucket, drawn with the pin path the marker uses');
  t.assert(!/data-poi-type-filter="location"/.test(filterHtml)
    && !/data-poi-type-filter="summit"/.test(filterHtml),
    '...and NONE for a catalog type the user owns no markers of (dynamic, not the catalog)');
  t.assert(filterHtml.indexOf('data-poi-type-filter="shelter"') < filterHtml.indexOf('data-poi-type-filter=""'),
    '...with the untyped bucket last');

  // Filtering hides exactly one type's pins. What was DRAWN is read off the
  // marker stub: each pin sits at its own latitude, so the filter's effect is
  // exact. Two mechanics matter here. The inline map boots on its own timer
  // (the shared mapLeaflet.bootInlineMap helper), so the first draw has to be
  // awaited like the other map sections do; and every interaction CLEARS the
  // log first, so an assertion reports what THIS render drew instead of the
  // accumulated history of every render before it (otherwise a pin hidden on
  // this press still looks drawn from the mount-time draw).
  function flushMap() { return new Promise(function (r) { setTimeout(r, 90); }); }
  function drawnLats() {
    var seen = {};
    filterDrawn.forEach(function (m) { seen[m.lat] = true; });
    return Object.keys(seen).sort().join(',');
  }
  await flushMap();
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.4') !== -1,
    'before filtering, both water pins are on the map');
  filterDrawn.length = 0;
  pressFilterChip(filterSetup, 'water');
  t.assert(drawnLats().indexOf('40.1') === -1 && drawnLats().indexOf('40.4') === -1,
    'the water chip takes BOTH water pins off the map');
  t.assert(drawnLats().indexOf('40.2') !== -1 && drawnLats().indexOf('40.3') !== -1,
    '...and leaves the other types drawn');
  t.assert(drawnLats().indexOf('41.1') !== -1 && drawnLats().indexOf('41.5') !== -1,
    '...never touching the route\u2019s own stop markers');
  t.assert(drawnLats().indexOf('41.3') === -1,
    '...while a route-TAGGED POI follows the POI filter like any other POI pin');
  filterHtml = String(filterRow.innerHTML);
  t.assert(/data-poi-type-filter="water"[^>]*aria-pressed="false"/.test(filterHtml),
    '...and the chip reports itself unpressed (not colour-only)');
  t.assert(filterSetup.slot._els['#mp-poi-list'].innerHTML.indexOf('Spring') === -1,
    'the sidebar ROW is hidden with its pin (user request 2026-12-09: a type switched off leaves the list too)');

  filterDrawn.length = 0;
  pressFilterChip(filterSetup, 'water');
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.4') !== -1,
    'pressing the chip again draws its pins back');
  pressFilterChip(filterSetup, 'water');
  pressFilterChip(filterSetup, '*');
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.4') !== -1,
    'the All chip clears every filter at once');
  t.assert(/data-poi-type-filter="\*"[^>]*aria-pressed="true"/.test(String(filterRow.innerHTML)),
    '...and reports everything shown');
  t.assert(filterSetup.slot._els['#mp-poi-list'].innerHTML.indexOf('Spring') !== -1,
    '...and the All chip brings the rows it hid back into the list');

  // A DELETE of the last marker of a type must not leave a stale hidden bucket
  // behind: the chip disappears with its markers, and re-adding that type later
  // comes back VISIBLE (the user never asked for it to stay hidden).
  pressFilterChip(filterSetup, 'shelter');
  filterDrawn.length = 0;
  pressFilterChip(filterSetup, '*');
  filterDrawn.length = 0;
  pressFilterChip(filterSetup, 'shelter');
  t.assert(drawnLats().indexOf('40.2') === -1, 'hiding shelter removes its pin');
  filterSetup.store.remove('p-2');
  await flushMap();
  t.assert(!/data-poi-type-filter="shelter"/.test(String(filterRow.innerHTML)),
    'the chip goes away with the last marker of that type');
  filterDrawn.length = 0;
  filterSetup.store.add({ name: 'New shelter', lat: 40.5, lon: -3.5, pointType: 'shelter' });
  await flushMap();
  t.assert(/data-poi-type-filter="shelter"[^>]*aria-pressed="true"/.test(String(filterRow.innerHTML)),
    're-adding a POI of that type comes back VISIBLE (no stale hidden bucket)');
  t.assert(drawnLats().indexOf('40.5') !== -1, '...and its pin is drawn');

  // ── DRAG TO MOVE A WAYPOINT (user request 2026-11-29) ─────────────────────
  // The marker IS the waypoint, so dragging it changes that point's coordinates
  // and commits through the same path every other stop edit uses. EVERY waypoint
  // marker the group draws is draggable, including a POI-tagged one: its type is
  // a category tag on this route's waypoint, not a saved-place record.
  {
    filterDrawn.length = 0;
    var dragSetup = makeFilterWindow([], [
      { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
      { lat: 41.3, lon: -4.3, name: 'Tank', type: 'waypt', pointType: 'water' },
      { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' },
    ]);
    await flushMap();
    var dragMarkers = {};
    filterDrawn.forEach(function (m) { if (m.marker) dragMarkers[m.marker._mpWpIdx] = m.marker; });
    var originMarker = dragMarkers[0];
    var poiMarker = dragMarkers[1];
    var destMarker = dragMarkers[2];
    t.assert(originMarker && originMarker.dragging && originMarker.dragging.enabled === true,
      'a routing stop\u2019s marker is draggable\u2026');
    t.assert(destMarker && destMarker.dragging && destMarker.dragging.enabled === true,
      '\u2026as is every routing stop, not just the first');
    t.assert(poiMarker && poiMarker.dragging && poiMarker.dragging.enabled === true,
      '\u2026including a POI-tagged waypoint (the tag is a category on this stop, not a saved place)');
    // Leaflet hands the marker as `this` and reads the final point off
    // getLatLng(), so the drop is driven the same way here.
    originMarker.getLatLng = function () { return { lat: 42.25, lng: -5.5 }; };
    originMarker._handlers.dragend.call(originMarker);
    var movedWps = dragSetup.win.MapPanel.getWaypoints();
    t.equal(movedWps[0].lat, 42.25, 'the drop writes the stop\u2019s new latitude');
    t.equal(movedWps[0].lon, -5.5, '\u2026and its new longitude');
    t.equal(movedWps[1].lat, 41.3, 'the other stops keep their coordinates');
    t.assert(!('elev' in movedWps[0]), 'the cached elevation is dropped for the new spot');
    // The same drag path on a POI-tagged waypoint: the coordinates move, and no
    // route recalculation is queued for a point outside the routing subset.
    poiMarker.getLatLng = function () { return { lat: 43.5, lng: -6.5 }; };
    poiMarker._handlers.dragend.call(poiMarker);
    var afterPoiDrag = dragSetup.win.MapPanel.getWaypoints();
    t.equal(afterPoiDrag[1].lat, 43.5, 'a POI-tagged waypoint drags to its new latitude too');
    t.equal(afterPoiDrag[0].lat, 42.25, '...leaving the stop already moved where it was dropped');
    dragSetup.win.MapPanel.unmount();
  }

  // ── A DRAGGED STOP RE-DRAWS THE LINE IT SITS ON (user report 2026-11-29) ──
  // "when dragging waypoints, and we are showing a polyline for the route, we
  // need to update the polyline … and the distances info, elevation etc": the
  // geometry that was calculated through the OLD position used to stay on the
  // map, still claiming a road the stop had left, with its own distance, ascent
  // and turn list beside it. A routing stop's drop now retires that route and
  // draws the line through the stops as they are, while the quiet recalculation
  // that follows replaces both with real path geometry and a measured profile.
  {
    filterDrawn.length = 0;
    var lineSetup = makeFilterWindow([], [
      { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
      { lat: 41.3, lon: -4.3, name: 'Tank', type: 'waypt', pointType: 'water' },
      { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' },
    ]);
    await flushMap();
    var lineMi = lineSetup.win.mapLeaflet.mapInstance;
    // Two DIFFERENT lines could answer for the drop, and only one may: the JOIN
    // (snapped, over the paths) is the route-shaped line, while the straight
    // viewer chord painted a cyan line the stop never walked (user report
    // 2026-12-08). `joins` records the first, `chords` the second.
    var joins = [];
    var chords = [];
    lineSetup.win.mapLeaflet.createRoutePolyline = function (latlngs) {
      chords.push(latlngs);
      return { _latlngs: latlngs, addTo: function () { return this; },
        getBounds: function () { return { _b: true }; } };
    };
    lineSetup.win.L.polyline = function (pts, style) {
      var layer = { _latlngs: pts, _style: style, on: function () { return this; },
        off: function () {}, addTo: function () { return this; },
        bringToBack: function () { return this; }, bindTooltip: function () { return this; } };
      joins.push(layer);
      return layer;
    };
    var removed = [];
    lineMi.removeLayer = function (layer) { removed.push(layer); };
    var staleDist = { stale: 'dist' };
    var staleSteps = { stale: 'steps' };
    lineMi._mpDistMarkers = staleDist;
    lineMi._mpStepMarkers = staleSteps;
    var lineMarkers = {};
    filterDrawn.forEach(function (m) { if (m.marker) lineMarkers[m.marker._mpWpIdx] = m.marker; });
    lineMarkers[0].getLatLng = function () { return { lat: 42.25, lng: -5.5 }; };
    lineMarkers[0]._handlers.dragend.call(lineMarkers[0]);

    // The join draws a dark casing plus the line itself; the line is the one
    // carrying the join's own colour.
    var drawn = joins.filter(function (l) { return l._style && l._style.color !== '#0b0f19'; });
    t.assert(drawn.length === 1 && chords.length === 0,
      'a dragged stop repaints the JOIN at once and draws no straight chord (joins '
      + drawn.length + ', chords ' + chords.length + ')');
    var joinPts = drawn[0] && drawn[0]._latlngs;
    t.assert(joinPts && joinPts.length === 2 && joinPts[0][0] === 42.25,
      '…from where it was dropped (got ' + JSON.stringify(joinPts) + ')');
    t.assert(joinPts && joinPts[1][0] === 41.5,
      '…to the next ROUTING stop, not through the POI-tagged one the router skips');
    t.assert(removed.indexOf(staleDist) !== -1 && removed.indexOf(staleSteps) !== -1,
      'the kilometre dots and turn markers measured on the old line are removed with it');
    t.assert(lineMi._mpDistMarkers === null && lineMi._mpStepMarkers === null,
      '…and their slots are cleared, so an old marker cannot be re-attached');

    // The saved record's numbers were measured between the OLD positions: they
    // must not answer for the stops on the map until a fresh calculation lands.
    var mpSrcForDrag = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    t.assert(/function _paintSavedRouteStats\(\) \{[\s\S]{0,700}?if \(_routeMovedSinceSave\) return false;/.test(mpSrcForDrag),
      'a dragged route stops quoting the saved record\u2019s statistics');
    t.assert(/function _dropStaleRouteGeometry\(\)/.test(mpSrcForDrag)
      && /_routeMovedSinceSave = false;/.test(mpSrcForDrag),
      'and committing fresh geometry clears that state, so a recalculated route is quoted again');
    lineSetup.win.MapPanel.unmount();
  }

  // ── THE WAYPOINT ACTION MENU IS PANEL-OWNED (user report 2026-11-29) ──────
  // "more option shows nothing": the label card's button opened #map-ctx-popover,
  // markup that ships inside /fragments/map-view.html — fetched only when the
  // legacy full-screen map modal opens — so on the workspace shell the element
  // does not exist and the button opened nothing at all.
  {
    var mpSrcForMenu = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    t.assert(/function _openWaypointMenu\(idx, anchorEl\)/.test(mpSrcForMenu),
      'the panel builds its own waypoint action menu');
    t.assert(/_openWaypointMenu\(idx, typeof marker\.getElement/.test(mpSrcForMenu),
      'the label card\u2019s "More options" button opens that menu\u2026');
    t.assert(/_openWaypointMenu\(this\._mpWpIdx/.test(mpSrcForMenu),
      '\u2026and so does a marker right-click');
    t.assert(/data-mp-wp-menu="type"[\s\S]{0,900}?data-mp-wp-menu="remove"/.test(mpSrcForMenu),
      'the menu runs from type editing to removal\u2014the actions the row exposes');
    t.assert(/_closeWpMenu\(false\);\s*\n\s*_clearPendingWaypoint\(\);/.test(mpSrcForMenu),
      'unmount() drops a menu that would otherwise outlive the panel');
    var menuCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
    t.assert(/\.mp-wp-menu \.mp-wp-ctx-item \{ min-height: 44px/.test(menuCss),
      'the menu\u2019s rows carry the 44px touch target');
  }

  // ── ROUTE DIRECTION ARROWS (user request 2026-11-29) ─────────────────────
  // The line said where the route goes but not which end is which. The arrows
  // ride the SAME geometry as the line, at a screen-pixel spacing so their
  // density follows the zoom, and they are redrawn when the zoom changes.
  {
    var mpSrcForArrows = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    t.assert(/var ROUTE_ARROW_GAP_PX = 130;/.test(mpSrcForArrows),
      'arrow spacing is a screen distance, in one named constant');
    t.assert(/function _drawRouteArrows\(latlngs\)/.test(mpSrcForArrows)
      && /_drawRouteArrows\(latlngs\);/.test(mpSrcForArrows),
      'both route painters draw arrows for the geometry they just drew');
    t.assert(/mi\.on\('zoomend', function \(\) \{\s*\n\s*if \(mi\._mpRouteLatLngs\) _drawRouteArrows\(mi\._mpRouteLatLngs\);/.test(mpSrcForArrows),
      'a zoom redraws the arrows (their spacing is in pixels, not vertices)');
    t.assert(/_clearRouteArrows\(\);/.test(mpSrcForArrows),
      'clearing the route clears its arrows too');
    t.assert(/interactive: false,[\s\S]{0,240}zIndexOffset: -1000/.test(mpSrcForArrows),
      'arrows never steal a tap from the line and sit under every waypoint chip');
    // A waypoint edit with no routing key draws the dashed preview; it still
    // has to say which end is first.
    t.assert(/_fallbackRouteLine = window\.L\.polyline\([\s\S]{0,800}?_drawRouteArrows\(drawPts\);/.test(mpSrcForArrows)
      && /if \(hadPreview\) _clearRouteArrows\(\);/.test(mpSrcForArrows),
      'the dashed waypoint preview carries direction arrows and clears them with the line');
    // The list's total is measured along the drawn LINE, and says which kind of
    // line it was measured along (user request: distance + routed/straight in
    // the waypoint list).
    t.assert(/function _mpJoinTotalKm\(\)/.test(mpSrcForArrows)
      && /_mpJoinTotalKm\(\)/.test(mpSrcForArrows),
      'the last stop totals the join line, not only the straight hops');
    t.assert(/function _mpJoinKindBadge\(\)/.test(mpSrcForArrows)
      && /_mpJoinKindBadge\(\)/.test(mpSrcForArrows),
      'and the row carries a via-paths / straight-line chip');
    t.assert(/window\.addEventListener\('td:map-join'/.test(mpSrcForArrows),
      'the list hears the standalone map\u2019s join line');
    const joinChipCss = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
    t.assert(/\.mp-stop-join--routed/.test(joinChipCss) && /\.mp-stop-join--straight/.test(joinChipCss),
      'both join kinds are styled');
    // Paved vs unpaved: only the NOT-paved ORS surface ranges are over-painted.
    const unpavedConst = (mpSrcForArrows.match(/var UNPAVED_SURFACE_CODES = \{[^}]*\};/) || [])[0] || '';
    const unpavedFnSrc = extractFunction(mpSrcForArrows, '_unpavedSurfaceRanges');
    let rangesOf = function () { return []; };
    if (unpavedConst && unpavedFnSrc) {
      rangesOf = vm.runInNewContext('(function(){' + unpavedConst + '\n' + unpavedFnSrc
        + '\nreturn _unpavedSurfaceRanges;})()');
    }
    t.deepEqual(rangesOf([0, 4, 3, 4, 9, 10, 9, 12, 1, 12, 12, 12]), [[4, 9]],
      'the surface overlay keeps only the unpaved ranges (asphalt and paved legs stay solid)');
    t.deepEqual(rangesOf(null), [], 'a route with no surface extras paints nothing');
    t.assert(/_drawRouteSurface\(feature, latlngs\);/.test(mpSrcForArrows)
      && /var extras = feature && feature\.properties && feature\.properties\.extras;/.test(mpSrcForArrows),
      'the route painter reads the provider\u2019s surface extras');
  }

  // ── WAYPOINT LINE LOOK: colour + thickness are the user's ────────────────
  // User request 2026-12-08: "make the waypoint join thickness and colour
  // adjustable in map settings". Two persisted keys, each validated on read on
  // its own, and BOTH surfaces that draw the join read them — the panel's
  // preview and MapView's draft join — or the map and the sheet would show two
  // different lines.
  {
    var mpSrcForJoin = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    var mpCssForJoin = readSrc(path.join(__dirname, 'MapPanel.css'), 'utf8');
    t.assert(/var JOIN_COLOR_KEY = 'td_map_join_color';/.test(mpSrcForJoin)
      && /var JOIN_WEIGHT_KEY = 'td_map_join_weight';/.test(mpSrcForJoin),
      'the join look has its own two persisted keys (one value cannot clobber the other)');
    // The FIELDS left the menu (user request 2026-12-08); the LOOK did not: the
    // join still reads the same two keys, so a preference already stored keeps
    // drawing exactly as before. Hiding a control is not deleting a value.
    t.assert(!/id="mp-join-color"/.test(mpSrcForJoin) && !/id="mp-join-weight"/.test(mpSrcForJoin),
      'the waypoint-line colour and thickness fields are no longer in the ⋮ menu');
    t.assert(/function _readJoinColor\(/.test(mpSrcForJoin) && /function _readJoinWeight\(/.test(mpSrcForJoin),
      'the join still reads its stored look, so hiding the fields loses no preference');
    // …and the six overlay rows became ONE Map layers dialog.
    t.assert(/data-action="map-layers"/.test(mpSrcForJoin) && /function _openMapLayersDialog\(\)/.test(mpSrcForJoin)
      && /data-layer="' \+ r\.action \+ '"/.test(mpSrcForJoin),
      'the map overlays live behind one entry and switch on the spot, each with its icon and tint');
    t.assert(!/data-action="hiking-trails"/.test(mpSrcForJoin),
      'the six separate overlay rows are gone from the menu itself');
    // …AND THE DIALOG OPENS ON A VIEWER (user report 2026-12-12: "mapview view
    // only … I click on it and it doesn't show the dialog"). The entry is drawn
    // in read-only mode, so the opener must not refuse it: the toggles are
    // display settings, not route edits.
    t.assert(!/function _openMapLayersDialog\(\) \{\s*if \(_readOnlyMode\) return false;/.test(mpSrcForJoin),
      'the Map layers dialog opens on a read-only viewer too');
    // Removing a stop must take its painted segment with it (user report
    // 2026-12-08): nothing redraws a join on its own without a router key.
    t.assert(/_clearFallbackRouteLine\(\); \} catch \(_\) \{ \/\* no map yet \*\/ \}[\s\S]{0,400}?_applyMissingRoutingKey\(\{ quiet: true \}\)/.test(mpSrcForJoin)
      && /_ensureRouteHistory\(\);\s*\/\/ a removed stop is undoable/.test(mpSrcForJoin),
      'removing a stop drops the line drawn to it, repaints the rest, and stays undoable');
    t.assert(/function _wireJoinStyleControls\(slotEl\)/.test(mpSrcForJoin)
      && /_wireJoinStyleControls\(slotEl\);/.test(mpSrcForJoin),
      'the menu wires them on every render (the popover markup is rebuilt)');
    t.assert(/_persistJoinStyle\(\);\s*\n\s*try \{ _applyMissingRoutingKey\(\{ quiet: true \}\); \}/.test(mpSrcForJoin),
      'a change is persisted AND repaints the line immediately');
    t.assert(/var joinStyle = \{ color: _joinColor, weight: _joinWeight, opacity: 1,/.test(mpSrcForJoin),
      'the preview paints with the chosen colour and thickness, not a constant');
    t.assert(/\.mp-join-style \.mp-join-color \{[^}]*height: 44px/.test(mpCssForJoin)
      && /\.mp-join-style \.mp-join-weight \{[^}]*min-height: 44px/.test(mpCssForJoin),
      'both controls carry a 44px touch target');

    // A stored value from a future build (or a hand-edited localStorage) must
    // never paint an invisible line or a 200px slab.
    var joinDefaults = (mpSrcForJoin.match(/var JOIN_(?:COLOR|WEIGHT)_(?:DEFAULT|MIN|MAX) = [^;]+;/g) || []).join('\n');
    var normColorSrc = extractFunction(mpSrcForJoin, '_normalizeJoinColor');
    var normWeightSrc = extractFunction(mpSrcForJoin, '_normalizeJoinWeight');
    let normJoin = null;
    if (joinDefaults && normColorSrc && normWeightSrc) {
      normJoin = vm.runInNewContext('(function(){' + joinDefaults + '\n' + normColorSrc + '\n'
        + normWeightSrc + '\nreturn { color: _normalizeJoinColor, weight: _normalizeJoinWeight };})()');
    }
    t.assert(!!normJoin, 'the join validators are extractable (the test measures the real code)');
    if (normJoin) {
      t.equal(normJoin.color('#ABCDEF'), '#abcdef', 'a colour is normalised to lower-case hex');
      t.equal(normJoin.color('javascript:alert(1)'), '#2563eb', 'a non-hex colour falls back to the default');
      t.equal(normJoin.color(null), '#2563eb', 'a missing colour falls back to the default');
      t.equal(normJoin.weight(99), 12, 'a weight past the slider\u2019s top is clamped');
      t.equal(normJoin.weight(0), 2, 'and past the bottom is clamped too');
      t.equal(normJoin.weight('7'), 7, 'a numeric string (JSON round-trip) is accepted');
      t.equal(normJoin.weight('nope'), 6, 'junk falls back to the default thickness');
    }

    var mvSrcForJoin = readSrc(path.join(__dirname, '..', 'components', 'MapView.html'), 'utf8');
    t.assert(/window\.TripDialedStorage/.test(mvSrcForJoin)
      && /td_map_join_color/.test(mvSrcForJoin) && /td_map_join_weight/.test(mvSrcForJoin),
      'MapView reads the SAME preferences, so the full-screen join matches the panel\u2019s');
  }

  // ── LOCAL PATHS: a dead Overpass instance must SAY so ────────────────────
  // User report: "Local paths (OSM) doesn't seem to work very well." The
  // overlay asked one instance, parsed its 200-with-an-HTML-error-page as data,
  // and left the map empty with no explanation. The seam now reports its state
  // and the panel surfaces a failure once per mount, naming the basemap that
  // does not need Overpass at all.
  {
    var mpSrcForPaths = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
    t.assert(/window\.addEventListener\('td:local-paths-status'/.test(mpSrcForPaths)
      && /_unbindLocalPathsStatus\(\);/.test(mpSrcForPaths),
      'the panel listens for the local-paths state and unbinds it on unmount');
    t.assert(/detail\.state !== 'error'[\s\S]{0,400}?panel\.map\.localPathsUnavailable/.test(mpSrcForPaths),
      'a failed Overpass fetch explains itself once, instead of leaving a blank map');
    var overlaysSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'components', 'map-leaflet', 'overlays.mjs'), 'utf8');
    t.assert(/overpass: instance at capacity \(non-JSON answer\)/.test(overlaysSrc)
      && /if \(data && data\.error\) throw/.test(overlaysSrc)
      && /if \(data && data\.remark\) throw/.test(overlaysSrc),
      'an Overpass error body / HTML queue page is a failure, not an empty result');
    // The cooldown DOUBLES per consecutive failure on the same host (capped),
    // which is what keeps a capacity-limited mirror from being retried on every
    // pan — so the assertion is about the backoff, not just a constant.
    t.assert(/OVERPASS_COOLDOWN_MS/.test(overlaysSrc)
      && /OVERPASS_COOLDOWN_MAX_MS/.test(overlaysSrc)
      && /_coolOverpassHost\(url, err\)/.test(overlaysSrc)
      && /Math\.pow\(2, streak - 1\)/.test(overlaysSrc)
      && /_overpassCooldown\[url\] = Date\.now\(\) \+ wait/.test(overlaysSrc),
      'a mirror that just failed is cooled down instead of being asked again on every pan');
    t.assert(/way\["highway"\]\["cycleway"\]/.test(overlaysSrc)
      && !/\[~"\^cycleway"/.test(overlaysSrc),
      'bike lanes are asked for by exact key (a regex-key scan is what gets an address blocked)');
  }

  // A single bucket is not a filter, and the markers master switch owns the row.
  var oneTypeSetup = makeFilterWindow(
    [{ id: 'q-1', name: 'Only spring', lat: 42.0, lon: -6.0, pointType: 'water' }],
    [{ lat: 42.5, lon: -6.5, name: 'Start', type: 'origin' }]
  );
  t.equal(oneTypeSetup.slot._els['#mp-poi-filters'].hidden, true,
    'a single type on the map offers no filter row (nothing to choose between)');
  var offSetup = makeFilterWindow(
    [{ id: 'r-1', name: 'A', lat: 43.0, lon: -7.0, pointType: 'water' },
     { id: 'r-2', name: 'B', lat: 43.1, lon: -7.1, pointType: 'shelter' }],
    []
  );
  t.equal(offSetup.slot._els['#mp-poi-filters'].hidden, false, 'two types do offer the row');
  // The toggle renders ON (POIs visible) and its handler flips the class, so the
  // stub starts where the markup leaves it — otherwise the "toggle" would read
  // as turning POIs on.
  // The switch STATES the condition now (user request 2026-11-27: it should
  // read "Mostrando"/"Showing"), so an ON switch is labelled Showing.
  t.assert(/id="mp-toggle-pois"[^>]*aria-pressed="true"[\s\S]*data-poi-toggle-state[^>]*>Showing<\/span>/.test(String(offSetup.slot.innerHTML)),
    'the Map markers switch renders ON (POIs visible by default)');
  offSetup.slot._els['#mp-toggle-pois'].classList.add('on');
  // The toggle handler stops propagation (it sits in a row of its own controls),
  // so it is given a real event the way the DOM would.
  offSetup.slot._els['#mp-toggle-pois'].fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(offSetup.slot._els['#mp-poi-filters'].hidden, true,
    '...which steps aside when the Map markers switch turns every pin off');

  // ── "Near route" pill (user request 2026-11-26) ──────────────────────────
  // A persisted pill that narrows the saved-place library to the places the
  // SHARED proximity rule counts, so this tab and the Saved Routes detail row
  // cannot disagree about what is near. It is offered only when the route has a
  // line to be near (two points), filters ROWS and pins (the type chips do too
  // now — they hide a TYPE, this hides a DISTANCE), and remembers the choice.
  var nearSetup = makeFilterWindow(
    [
      { id: 'n-1', name: 'Spring by start', lat: 41.1005, lon: -4.1, pointType: 'water' },
      { id: 'n-2', name: 'Far spring', lat: 40.1, lon: -3.1, pointType: 'water' },
    ],
    [
      { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
      { lat: 41.3, lon: -4.3, name: 'Tank', type: 'waypt' },
      { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' },
    ],
    {}   // mount WITH the versioned storage stub, so persistence is observable
  );
  // The scope has its OWN row above the type chips (user report 2026-11-26:
  // "we have the ALL filter, but it doesn't show ALL the available POIS").
  var nearRow = nearSetup.slot._els['#mp-poi-near'];
  t.assert(/data-poi-near-filter="1"[^>]*aria-pressed="false"/.test(String(nearRow.innerHTML)),
    'a route with a line offers the Near route pill, off by default');
  t.assert(/data-poi-near-filter="1"[\s\S]{0,500}?<span class="mp-poi-filter-n">1<\/span>/.test(String(nearRow.innerHTML)),
    '...counting the places the shared proximity rule counts');
  // The row states how far the place is from the route, from the rule's own
  // `routeKm` (user request 2026-11-26) — and only for a place it counts.
  var nearRowsHtml = String(nearSetup.slot._els['#mp-poi-list'].innerHTML);
  var nearDist = (/<div class="mp-poi-name"[^>]*>Spring by start<\/div>\s*<span class="mp-poi-label">[^<]*<\/span>\s*<span class="mp-poi-dist">([^<]*)<\/span>/.exec(nearRowsHtml) || [])[1] || '';
  t.assert(/\d+ m from the route/.test(nearDist),
    'a near place states its distance to the route on its own line (got: ' + nearDist + ')');
  t.assert((nearRowsHtml.match(/from the route/g) || []).length === 1
    && nearRowsHtml.indexOf('Far spring') !== -1,
    '...and only the place the rule counts states one (the far row, still listed, states none)');
  var nearChip = {
    _focused: false,
    getAttribute: function (k) { return k === 'data-poi-near-filter' ? '1' : null; },
    closest: function () { return this; },
    focus: function () { this._focused = true; },
  };
  nearRow.fire('click', { target: nearChip, preventDefault: function () {}, stopPropagation: function () {} });
  var nearListHtml = String(nearSetup.slot._els['#mp-poi-list'].innerHTML);
  t.assert(nearListHtml.indexOf('Spring by start') !== -1,
    'the pill keeps the place that is on the route');
  t.assert(nearListHtml.indexOf('Far spring') === -1,
    '...and removes the one that is not (rows follow the pill, not only pins)');
  t.assert(/data-poi-near-filter="1"[^>]*aria-pressed="true"/.test(String(nearRow.innerHTML)),
    '...and the pill reports itself pressed');
  t.assert(nearSetup.storage.sets.some(function (s) { return s[0] === 'td_map_poi_near_route' && s[1] === true; }),
    '...and the choice is written to the versioned store (it is remembered)');
  // The scope says how many places it is hiding, and offers the way back.
  var nearControls = String(nearRow.innerHTML);
  t.assert(/1 place is not shown because it is not near the route/.test(nearControls),
    'the scope states how many places it hides');
  var showAllChip = {
    _focused: false,
    getAttribute: function (k) { return k === 'data-poi-near-show-all' ? '1' : null; },
    closest: function () { return this; },
    focus: function () { this._focused = true; },
  };
  nearRow.fire('click', { target: showAllChip, preventDefault: function () {}, stopPropagation: function () {} });
  t.assert(String(nearSetup.slot._els['#mp-poi-list'].innerHTML).indexOf('Far spring') !== -1,
    'the note\u2019s Show all brings every saved place back');
  t.assert(!/1 place is not shown/.test(String(nearRow.innerHTML)),
    '...and the note goes away with the scope');
  // ...and the pill itself toggles both ways.
  nearRow.fire('click', { target: nearChip, preventDefault: function () {}, stopPropagation: function () {} });
  t.assert(String(nearSetup.slot._els['#mp-poi-list'].innerHTML).indexOf('Far spring') === -1,
    'pressing the pill again hides the far place');
  nearRow.fire('click', { target: nearChip, preventDefault: function () {}, stopPropagation: function () {} });
  t.assert(String(nearSetup.slot._els['#mp-poi-list'].innerHTML).indexOf('Far spring') !== -1,
    '...and once more brings every saved place back');
  t.assert(!/data-poi-near-filter/.test(String(offSetup.slot._els['#mp-poi-near'].innerHTML)),
    'a route without a line is offered no pill (nothing to be near)');
  t.assert(!/data-poi-near-filter/.test(String(offSetup.slot._els['#mp-poi-filters'].innerHTML)),
    '...and the type row carries none either (the two axes never share a row)');
  var restoredSetup = makeFilterWindow(
    [{ id: 'n-3', name: 'Near start', lat: 41.1005, lon: -4.1, pointType: 'water' },
     { id: 'n-4', name: 'Elsewhere', lat: 40.1, lon: -3.1, pointType: 'water' }],
    [{ lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
     { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' }],
    { 'td_map_poi_near_route': true }
  );
  var restoredHtml = String(restoredSetup.slot._els['#mp-poi-list'].innerHTML);
  t.assert(restoredHtml.indexOf('Near start') !== -1 && restoredHtml.indexOf('Elsewhere') === -1,
    'a remembered pill is applied on mount (the preference survives the session)');
  t.assert(/helpers\.routePoisNearby\(points, \[poi\]\)/.test(mpBootSrc),
    'the pill asks the SAME shared proximity rule the Saved Routes row and Nearby Trails card use');

  // Source + style contracts: the chips are data-derived, the gate lives in
  // both marker renderers, and the phone row clears the touch target.
  t.assert(/function _poiTypeFacets\(\)[\s\S]{0,1100}?for \(i = 0; i < _panelState\.pois\.length; i\+\+\) \{[\s\S]{0,120}?count\(_panelState\.pois\[i\]\)/.test(mpBootSrc),
    'the facets are derived from the markers (library POIs + route-tagged ones)');
  t.assert(/facets\.push\(\{ key: key, icon: catalog\[i\]\.icon, label: _t\(catalog\[i\]\.labelKey, key\), count: counts\[key\] \}\)/.test(mpBootSrc),
    '...and a chip is labelled from the type\u2019s dictionary entry, never the raw key');
  t.assert(/_renderPoiMarkers\(\)[\s\S]{0,2000}?if \(_isPoiTypeHidden\(poi\)\) continue;/.test(mpBootSrc)
    && /if \(!_isRoutingWaypoint\(wp\) && _isPoiTypeHidden\(wp\)\) continue;/.test(mpBootSrc),
    'both marker renderers honour the filter (a routing stop never does)');
  // A read-only viewer attaches no POI store, so the places its CALLER pointed
  // at (`focusPois`) are the pins it draws — the route preview's POIs must not
  // vanish when the same map opens fullscreen (user report 2026-11-27).
  // ...and the markers switch governs them too (user report 2026-11-27: the
  // read-only toggle hid the rows while these pins stayed on the map).
  t.assert(/var pointed = \(_readOnlyMode && _poisVisible\) \? _focusPois : \[\];/.test(mpBootSrc)
    && /for \(var fp = 0; fp < pointed\.length; fp\+\+\) \{[\s\S]{0,600}?if \(seen\[pKey\]\) continue;/.test(mpBootSrc)
    && /focusPois[\s\S]{0,300}?pointType: \(fpSrc && fpSrc\.pointType\)/.test(mpBootSrc),
    'a read-only viewer pins the caller\u2019s places (typed, one pin per coordinate)');
  // The rebuild order (row first, then the pins that row describes) now lives in
  // ONE applier, `_setPoisVisible`, which the chip and the mount both call.
  t.assert(/function _renderPoiTypeFilters\(\)/.test(mpBootSrc)
    && /_renderPoiTypeFilters\(\);[\s\S]{0,400}?_renderPoiMarkers\(\);/.test(mpBootSrc)
    && /poiFilterRow\.addEventListener\('click', function \(e\) \{ _onPoiFilterClick\(e, poiFilterRow\); \}\)/.test(mpBootSrc),
    'one delegated listener drives a row that re-renders with the data');
  t.assert(/var _hiddenPoiTypes = \{\};/.test(mpBootSrc)
    && !/mp_hiddenPointTypes/.test(mpBootSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')),
    'the filter is session state, not a persisted setting (no revive of the removed storage key)');
  t.assert(/\.mp-poi-filter\.off \{[\s\S]{0,140}?text-decoration: line-through;/.test(stopCss)
    && /\.mp-poi-filter\.active \{/.test(stopCss),
    'the chip states are styled (armed vs filtered, both readable)');
  t.assert(stopCss.split('@media').some(function (b) {
    return b.indexOf('(max-width: 560px)') !== -1 && /\.mp-poi-filter \{ min-height: 44px;/.test(b);
  }), 'the chips clear the 44px touch target on phones');
  t.assert(/'panel\.map\.filterTypes': 'Filter markers by type',/.test(i18nDict)
    && /'panel\.map\.filterTypes': 'Filtrar marcadores por tipo',/.test(i18nDict)
    && /'panel\.map\.filterAll': 'All',/.test(i18nDict)
    && /'panel\.map\.filterAll': 'Todos',/.test(i18nDict)
    && /'panel\.map\.filterUntyped': 'Untyped',/.test(i18nDict)
    && /'panel\.map\.filterUntyped': 'Sin tipo',/.test(i18nDict),
    'the filter copy exists in EN + ES');

  console.log('\n29b. The POI name search narrows the rows AND the pins as you type');
  // User request: "a search box that narrows the sidebar rows and map pins by
  // name as you type". The two halves are equally load-bearing (a search that
  // leaves the map unchanged is not a search), so both are driven through the
  // shipping input handler rather than asserted on markup.
  var searchSetup = makeFilterWindow(
    [
      { id: 's-1', name: 'Sierra Nevada', lat: 50.1, lon: -10.1, pointType: 'water' },
      { id: 's-2', name: 'Peñón lake', lat: 50.2, lon: -10.2, pointType: 'water' },
      { id: 's-3', name: 'Dry ridge', lat: 50.3, lon: -10.3, pointType: 'shelter' },
    ],
    [
      { lat: 51.1, lon: -11.1, name: 'Start', type: 'origin' },
      { lat: 51.2, lon: -11.2, name: 'Sierra tank', type: 'waypt', pointType: 'water' },
      { lat: 51.5, lon: -11.5, name: 'End', type: 'dest' },
    ]
  );
  await flushMap();
  var searchInput = searchSetup.slot._els['#mp-poi-search'];
  var searchClear = searchSetup.slot._els['#mp-poi-search-clear'];
  var searchStatus = searchSetup.slot._els['#mp-poi-search-status'];
  var searchList = searchSetup.slot._els['#mp-poi-list'];
  var searchCount = searchSetup.slot._els['#mp-pois-count'];
  function typeSearch(value) { searchInput.value = value; searchInput.fire('input', {}); }
  function listText() { return String(searchList.innerHTML); }

  // The box ships in the POIs tab, accessibly named, with its clear control and
  // its live region rendered (the clear button hidden until it can do work).
  t.assert(/class="mp-poi-search"/.test(mpBootSrc) && /id="mp-poi-search"/.test(mpBootSrc),
    'the POI tab renders a name-search box');
  t.assert(/id="mp-poi-search"[\s\S]{0,400}?aria-controls="mp-poi-list"/.test(mpBootSrc)
    && /id="mp-poi-search"[\s\S]{0,400}?aria-label="/.test(mpBootSrc),
    '...that names itself and the list it narrows');
  t.assert(/id="mp-poi-search-clear" hidden[\s\S]{0,200}?aria-label=/.test(mpBootSrc),
    'the clear button ships hidden and labelled (never an icon-only control with no name)');
  t.assert(/id="mp-poi-search-status" role="status" aria-live="polite"/.test(mpBootSrc),
    'the result count is announced, not only drawn');
  t.assert(/_readOnlyMode \? '' :[\s\S]{0,400}?mp-poi-search/.test(mpBootSrc),
    'a read-only mount renders no search box (its list is never filled)');
  t.equal(searchClear.hidden, true, 'the clear button is hidden while the box is empty');

  // Baseline: every row from both lifetimes, every pin.
  t.assert(listText().indexOf('Sierra Nevada') !== -1 && listText().indexOf('Peñón lake') !== -1
    && listText().indexOf('Dry ridge') !== -1 && listText().indexOf('Sierra tank') !== -1,
    'unfiltered, the tab lists the saved library AND the route-tagged POI');
  t.equal(searchCount.textContent, '4', '...and the tab badge counts them all');

  // Typing narrows both halves at once — and the tab badge follows what is
  // SHOWN, so the badge can never disagree with the rows.
  filterDrawn.length = 0;
  typeSearch('sierra');
  t.assert(listText().indexOf('Sierra Nevada') !== -1 && listText().indexOf('Sierra tank') !== -1,
    'a query keeps every row whose name matches (either lifetime)');
  t.assert(listText().indexOf('Peñón lake') === -1 && listText().indexOf('Dry ridge') === -1,
    '...and drops the rows that do not');
  t.equal(searchCount.textContent, '2', 'the badge counts the narrowed rows');
  t.equal(searchStatus.textContent, '2 of 4 POIs shown', '...and the live region gives both numbers');
  t.assert(drawnLats().indexOf('50.1') !== -1 && drawnLats().indexOf('51.2') !== -1,
    'the matching pins stay on the map (library POI + route-tagged POI)');
  t.assert(drawnLats().indexOf('50.2') === -1 && drawnLats().indexOf('50.3') === -1,
    '...the non-matching ones are removed');
  t.assert(drawnLats().indexOf('51.1') !== -1 && drawnLats().indexOf('51.5') !== -1,
    '...and the route\u2019s own stop markers are never touched by a POI search');
  t.equal(searchClear.hidden, false, '...while the clear button appears once there is a query');

  // Name matching is case- AND accent-insensitive (typed either way round).
  filterDrawn.length = 0;
  typeSearch('penon');
  t.assert(listText().indexOf('Peñón lake') !== -1 && drawnLats().indexOf('50.2') !== -1,
    'an unaccented query finds an accented name (row + pin)');
  typeSearch('PEÑÓN');
  t.assert(listText().indexOf('Peñón lake') !== -1, '...and an accented query is case-folded too');
  typeSearch('  SIERRA  ');
  t.assert(listText().indexOf('Sierra Nevada') !== -1,
    'surrounding whitespace in the query is ignored');

  // A query that matches nothing says WHICH query — and is not "No points of
  // interest yet", which would be a lie with three POIs saved.
  filterDrawn.length = 0;
  typeSearch('zzz');
  t.assert(listText().indexOf('No POI matches') !== -1 && listText().indexOf('zzz') !== -1,
    'an empty result names the query that produced it');
  t.assert(listText().indexOf('No points of interest yet') === -1,
    '...and never claims the user has no POIs');
  t.assert(searchList.classList.contains('mp-list-empty'),
    'the no-matches block lifts the list height cap (it is taller than 180px)');
  t.equal(searchCount.textContent, '0', 'the badge reports the empty result');
  t.assert(drawnLats().indexOf('51.1') !== -1 && drawnLats().indexOf('51.5') !== -1,
    '...while the route stops keep their markers (only POIs are searched)');

  // Escape empties the box FIRST and only then lets the key reach the sheet.
  var escPrevented = null;
  var escStopped = null;
  function pressEscape() {
    escPrevented = false;
    escStopped = false;
    searchInput.fire('keydown', {
      key: 'Escape',
      preventDefault: function () { escPrevented = true; },
      stopPropagation: function () { escStopped = true; },
    });
  }
  pressEscape();
  t.equal(searchInput.value, '', 'Escape empties the search box');
  t.equal(escPrevented, true, '...consuming the key while there was something to clear');
  t.equal(escStopped, true, '...so the sheet does not close in the same gesture');
  t.assert(listText().indexOf('Dry ridge') !== -1 && searchCount.textContent === '4',
    '...and every row comes back');
  pressEscape();
  t.equal(escPrevented, false, 'with nothing left to clear, Escape closes the panel as usual');

  // The clear button does the same job by pointer, and hands focus back.
  typeSearch('dry');
  searchInput._focused = false;
  searchClear.fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(searchInput.value, '', 'the clear button empties the query');
  t.equal(searchInput._focused, true, '...and returns the caret to the box it cleared');
  t.equal(searchCount.textContent, '4', '...restoring the full list');
  t.equal(searchStatus.textContent, '', '...and clearing the announcement');

  // Search and the TYPE filter compose, and neither silently resets the other:
  // a query that hides a type must not prune that type's hidden bucket.
  pressFilterChip(searchSetup, 'water');
  filterDrawn.length = 0;
  typeSearch('ridge');
  t.assert(drawnLats().indexOf('50.3') !== -1, 'a search still draws the rows the type filter leaves on');
  t.assert(drawnLats().indexOf('50.1') === -1 && drawnLats().indexOf('50.2') === -1,
    '...while a hidden type stays hidden underneath it');
  t.assert(/data-poi-type-filter="water"[^>]*aria-pressed="false"/.test(String(searchSetup.slot._els['#mp-poi-filters'].innerHTML)),
    'the chips keep reporting the whole type inventory while a query is active');
  typeSearch('');
  filterDrawn.length = 0;
  pressFilterChip(searchSetup, 'water');
  t.assert(drawnLats().indexOf('50.1') !== -1 && drawnLats().indexOf('50.2') !== -1,
    'clearing the query restores the type filter\u2019s own state (no silent reset)');

  // The map-markers master switch owns the section, so the box goes with it.
  var searchToggle = searchSetup.slot._els['#mp-toggle-pois'];
  var searchWrap = searchSetup.slot._els['.mp-poi-search'];
  t.equal(searchWrap.hidden, false, 'the box is visible while the markers are on');
  searchToggle.classList.add('on');
  searchToggle.fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(searchWrap.hidden, true, '...and steps aside with the list when they are turned off');

  // Source + copy contracts.
  t.assert(/function _poiSearchFold\(value\)[\s\S]{0,320}?normalize\('NFD'\)/.test(mpBootSrc),
    'names are folded (case + accents) through one helper');
  t.assert(/if \(!_poiNameMatches\(poi\.name\)\) continue;/.test(mpBootSrc)
    && /if \(!_isRoutingWaypoint\(wp\) && !_poiNameMatches\(wp\.name\)\) continue;/.test(mpBootSrc),
    'both marker renderers honour the query (and a routing stop never does)');
  t.assert(/function _onPoiSearchInput\(input\)[\s\S]{0,420}?_renderWaypointList\(\);[\s\S]{0,700}?_renderPoiMarkers\(\);[\s\S]{0,200}?_renderWaypointMarkers\(\);/.test(mpBootSrc),
    'one keystroke repaints the rows and both marker groups (no debounce, no partial repaint)');
  t.assert(/var _poiQuery = '';/.test(mpBootSrc)
    && !/td_map_poi_search|mp_poi_search/.test(mpBootSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')),
    'the query is session state, never a persisted setting');
  t.assert(/poiSearchInput\.value = _poiQuery;/.test(mpBootSrc),
    'a re-render restores the query into the rebuilt input (typing survives a store change)');
  t.assert(/'panel\.map\.poiSearchPlaceholder': 'Search POIs by name…'/.test(i18nDict)
    && /'panel\.map\.poiSearchPlaceholder': 'Buscar POI por nombre…'/.test(i18nDict)
    && /'panel\.map\.poiSearchAria': 'Search points of interest by name'/.test(i18nDict)
    && /'panel\.map\.poiSearchAria': 'Buscar puntos de interés por nombre'/.test(i18nDict)
    && /'panel\.map\.poiSearchClear': 'Clear the POI search'/.test(i18nDict)
    && /'panel\.map\.poiSearchClear': 'Borrar la búsqueda de POI'/.test(i18nDict)
    && /'panel\.map\.poiSearchNoMatches'/.test(i18nDict)
    && /'panel\.map\.poiSearchNoMatchesDesc'/.test(i18nDict)
    && /'panel\.map\.poiSearchStatus'/.test(i18nDict),
    'every new string exists in EN + ES');
  t.assert(/\.mp-poi-search-input \{[\s\S]{0,320}?align-self: stretch;/.test(stopCss),
    'the input FILLS the box (the wrapper\u2019s padding is not a pointer target)');
  t.assert(/\.mp-poi-search \{[\s\S]{0,300}?display: flex;/.test(stopCss)
    && /\.mp-poi-search-input::placeholder \{/.test(stopCss)
    && /\.mp-poi-search-input::-webkit-search-cancel-button \{ -webkit-appearance: none;/.test(stopCss),
    'the box is styled on the panel tokens (and the browser\u2019s own ✕ is retired)');
  t.assert(stopCss.split('@media').some(function (b) {
    return b.indexOf('(max-width: 560px)') !== -1 && /\.mp-poi-search \{ height: auto; min-height: 44px; \}/.test(b)
      && /\.mp-poi-search-input \{ min-height: 44px; \}/.test(b)
      && /\.mp-poi-search-clear \{ width: 44px; height: 44px; \}/.test(b);
  }), 'the field and its clear button clear the 44px touch target on phones');

  console.log('\n29c. The Map markers switch remembers the choice (one key, fail-safe read)');
  // User request: "Persist the Map markers (POIs) Show/Hide toggle the same way
  // as the sidebar and step-markers preferences, through one storage key and a
  // fail-safe read." So this group mirrors the sidebar-collapse group exactly:
  // a remembered value paints on the first frame, BOTH presses are written, and
  // only a literal `false` may hide the pins.
  var POI_STOPS = [
    { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
    { lat: 41.3, lon: -4.3, name: 'Tank', type: 'waypt', pointType: 'water' },
    { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' },
  ];
  var POI_SEED = [
    { id: 'p-1', name: 'Spring', lat: 40.1, lon: -3.1, pointType: 'water' },
    { id: 'p-2', name: 'Ridge camp', lat: 40.2, lon: -3.2, pointType: 'shelter' },
  ];
  var poiDefault = makeFilterWindow(POI_SEED, POI_STOPS, {});
  await flushMap();
  var poiDefaultHtml = String(poiDefault.slot.innerHTML);
  var poiChip = poiDefault.slot._els['#mp-toggle-pois'];
  t.assert(/id="mp-toggle-pois"[^>]*aria-pressed="true"[\s\S]*data-poi-toggle-state[^>]*>Showing<\/span>/.test(poiDefaultHtml),
    'with nothing stored, the switch opens ON (its own visible default)');
  t.equal(poiDefault.slot._els['#mp-poi-list'].style.display, '',
    '...and the list is not hidden on the way in');
  t.equal(poiDefault.storage.sets.length, 0,
    'mounting never writes a value it did not choose');
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.2') !== -1,
    '...with both POI pins on the map');

  // A remembered OFF has to be on screen at the FIRST PAINT: chip, list, type
  // chips, search box and the pins themselves all follow the same state.
  filterDrawn.length = 0;
  var poiOff = makeFilterWindow(POI_SEED, POI_STOPS, { td_map_pois_visible: false });
  await flushMap();
  var poiOffHtml = String(poiOff.slot.innerHTML);
  t.assert(/id="mp-toggle-pois"[^>]*aria-pressed="false"[\s\S]*data-poi-toggle-state[^>]*>Hidden<\/span>/.test(poiOffHtml),
    'a stored false paints the switch OFF in the markup itself (no flash of the wrong label)');
  t.equal(poiOff.slot._els['#mp-poi-list'].style.display, 'none',
    '...with the POI list already hidden');
  t.equal(poiOff.slot._els['.mp-poi-search'].hidden, true,
    '...and the search box withdrawn with it (it narrows a list that is not shown)');
  t.equal(poiOff.storage.sets.length, 0,
    '...without re-writing the stored value on mount');
  t.assert(drawnLats().indexOf('40.1') === -1 && drawnLats().indexOf('40.2') === -1,
    '...and no POI pin is drawn at all');
  t.assert(drawnLats().indexOf('41.1') !== -1 && drawnLats().indexOf('41.5') !== -1,
    '...while the route\u2019s own stops keep their markers (only POIs are switched)');

  // Fail-SAFE: only a literal `false` may hide the user's places. Anything else
  // (a string, a number, an object, a foreign key's value) shows them — a
  // malformed entry must never start the map with the pins invisible AND no
  // visible cause.
  [['string "false"', { td_map_pois_visible: 'false' }],
   ['number 0', { td_map_pois_visible: 0 }],
   ['number 1', { td_map_pois_visible: 1 }],
   ['empty string', { td_map_pois_visible: '' }],
   ['object', { td_map_pois_visible: {} }],
   ['null', { td_map_pois_visible: null }],
   ['a foreign key only', { td_map_step_markers: false }]].forEach(function (pair) {
    var f = makeFilterWindow([], POI_STOPS, pair[1]);
    t.assert(String(f.slot.innerHTML).indexOf('class="mp-toggle-pois on"') !== -1
      && f.slot._els['#mp-poi-list'].style.display !== 'none',
      'a stored ' + pair[0] + ' still shows the POIs (only `false` hides them)');
  });

  // The label lives in its own span (the button also holds the fixed "Show POIs
  // in map" caption), so the flip writes THAT node — give the mock chip the
  // span the panel asks for, and assert on it rather than on the button's
  // concatenated text. Installed BEFORE the press: the applier looks the span
  // up while it runs.
  var poiStateLbl = null;
  poiChip.querySelector = function (sel) {
    if (sel !== '[data-poi-toggle-state]') return null;
    if (!poiStateLbl) {
      poiStateLbl = { textContent: 'Showing', _attrs: { 'data-i18n': 'panel.map.showing' },
        setAttribute: function (k, v) { this._attrs[k] = v; },
        getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; } };
    }
    return poiStateLbl;
  };
  // Both presses are written, through the versioned helper, and the flip is a
  // DOM flip — never a re-render (which would tear Leaflet down).
  poiChip.fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(poiChip.getAttribute('aria-pressed'), 'false',
    'one press switches the POIs off and says so');
  t.equal(poiStateLbl.textContent, 'Hidden', '...stating the condition it is now in');
  t.equal(poiStateLbl.getAttribute('data-i18n'), 'panel.map.hidden',
    '...and moving its i18n key with the label, so a later language change keeps the right one');
  t.equal(poiDefault.slot._els['#mp-poi-list'].style.display, 'none',
    '...hiding the list it governs');
  t.equal(poiDefault.slot._els['.mp-poi-search'].hidden, true,
    '...and the search box with it');
  filterDrawn.length = 0;
  poiChip.fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(poiChip.getAttribute('aria-pressed'), 'true', 'pressing again switches them back on');
  t.equal(poiStateLbl.getAttribute('data-i18n'), 'panel.map.showing', '...with the Showing key back');
  await flushMap();
  t.assert(drawnLats().indexOf('40.1') !== -1, '...and the pins come back');
  t.assert(poiDefault.storage.sets.length === 2
    && poiDefault.storage.sets[0][0] === 'td_map_pois_visible'
    && poiDefault.storage.sets[0][1] === false
    && poiDefault.storage.sets[1][1] === true,
    'both presses are persisted under ONE key (the choice is remembered, not just applied)');

  // The round trip: what was written is what the next mount paints.
  filterDrawn.length = 0;
  var poiReload = makeFilterWindow(POI_SEED, POI_STOPS, { td_map_pois_visible: poiDefault.storage.values.td_map_pois_visible });
  await flushMap();
  t.assert(String(poiReload.slot.innerHTML).indexOf('class="mp-toggle-pois on"') !== -1,
    'a fresh mount reads back the value the last press wrote');
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.2') !== -1,
    '...and the pins come back with it');

  // Source contracts: one key, one reader, one applier, no raw localStorage.
  t.assert(/var POIS_VISIBLE_KEY = 'td_map_pois_visible';/.test(mpBootSrc)
    && /st\.get\(POIS_VISIBLE_KEY, true\) !== false/.test(mpBootSrc),
    'the preference has ONE key and is read through the versioned helper, validated');
  t.assert(/function _setPoisVisible\(visible, rootEl\)/.test(mpBootSrc),
    'one applier owns the POI visibility state');
  t.assert((mpBootSrc.match(/st\.set\(POIS_VISIBLE_KEY/g) || []).length === 1,
    '...and one persisted write path (no second opinion on the key)');
  t.assert(/togglePoisBtn\.addEventListener\('click', function \(e\) \{[\s\S]{0,120}?_setPoisVisible\(!_poisVisible, slotEl\);/.test(mpBootSrc)
    && /_setPoisVisible\(_poisVisible, slotEl\);\n    \}/.test(mpBootSrc),
    'the chip drives it and the mount applies it (both through the same applier)');
  var poisApplier = mpBootSrc.slice(mpBootSrc.indexOf('function _setPoisVisible('),
    mpBootSrc.indexOf('\n  }\n', mpBootSrc.indexOf('function _setPoisVisible(')));
  t.assert(poisApplier.indexOf('_render(') === -1 && poisApplier.indexOf('mount(') === -1,
    'applying it is class/attribute work — a re-render here would tear the Leaflet map down');
  t.assert(/stateLbl\.setAttribute\('data-i18n', key\);/.test(mpBootSrc)
    && /stateLbl\.textContent = _t\(key,/.test(mpBootSrc),
    'the label swap writes the visible span, carrying its dictionary key (a language change cannot desync them)');
  t.assert(!/localStorage[^\n]*td_map_pois_visible/.test(mpBootSrc),
    'no raw localStorage call for this key');
  t.assert(/'panel\.map\.showing' : 'panel\.map\.hidden';/.test(mpBootSrc)
    && /_t\(key, _poisVisible \? 'Showing' : 'Hidden'\)/.test(mpBootSrc)
    && !/var _poisVisible = true;/.test(mpBootSrc),
    'the Showing/Hidden copy comes from the dictionary, and the state is no longer hardcoded true');

  console.log('\n29d. A remembered OFF explains the empty POI tab — and leads back');
  // User request: "Make the remembered POI switch discoverable to the user who
  // hid it and forgot, so an empty-looking POI tab explains itself." The switch
  // now outlives the session, so the tab can open with its rows hidden and
  // nothing on screen connecting that emptiness to a control pressed days ago.
  // The explainer stands where the rows would be, names the switch, and carries
  // the one press that brings them back — through the SAME applier the chip does.
  filterDrawn.length = 0;
  var hiddenOff = makeFilterWindow(POI_SEED, POI_STOPS, { td_map_pois_visible: false });
  await flushMap();
  t.assert(String(hiddenOff.slot.innerHTML).indexOf('id="mp-poi-hidden-note"') !== -1,
    'the explainer ships in the POI tab markup');
  t.equal(hiddenOff.slot._els['#mp-poi-hidden-note'].hidden, false,
    'a remembered OFF paints the explainer on the FIRST frame (no interaction needed)');
  t.equal(hiddenOff.slot._els['#mp-poi-list'].style.display, 'none',
    '...standing in for the list, which stays hidden');
  t.equal(hiddenOff.storage.sets.length, 0,
    '...without writing the remembered value back on mount');
  t.equal(hiddenOff.slot._els['#mp-poi-hidden-status'].textContent, 'Map markers are off',
    'the state is announced in the live region too (a screen reader meets the same empty area)');
  // Shown markers → no explainer: nothing is hidden, so the list's own empty
  // states own that case and the note stays silent.
  t.equal(poiDefault.slot._els['#mp-poi-hidden-note'].hidden, true,
    'with the markers shown there is no explainer');
  t.equal(poiDefault.slot._els['#mp-poi-hidden-status'].textContent, '',
    '...and the live region stays silent');

  // The way back: one press, the same applier, the remembered value flipped,
  // the rows and pins back, and focus handed to something real.
  filterDrawn.length = 0;
  hiddenOff.slot._els['#mp-poi-hidden-show'].fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(hiddenOff.slot._els['#mp-poi-hidden-note'].hidden, true,
    'its action takes the explainer down');
  t.equal(hiddenOff.slot._els['#mp-poi-list'].style.display, '',
    '...revealing the list it was standing in for');
  t.equal(hiddenOff.slot._els['#mp-toggle-pois'].getAttribute('aria-pressed'), 'true',
    '...and leaving the visible switch saying the same thing (one state, two entry points)');
  t.equal(hiddenOff.storage.sets.length === 1
    && hiddenOff.storage.sets[0][0] === 'td_map_pois_visible'
    && hiddenOff.storage.sets[0][1] === true, true,
    '...with the choice persisted under the same single key the chip writes');
  t.assert(hiddenOff.slot._els['#mp-toggle-pois']._focused === true,
    'focus lands on a real control (this harness resolves no row, so the switch takes it)');
  await flushMap();
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.2') !== -1,
    '...and the POI pins come back on the map');

  // A sidebar re-render must not lose it: the note is a SIBLING of
  // #mp-poi-list, which _renderWaypointList rewrites wholesale.
  var hiddenRerender = makeFilterWindow(POI_SEED, POI_STOPS, { td_map_pois_visible: false });
  await flushMap();
  hiddenRerender.win.MapPanel.refresh(hiddenRerender.slot, { newRoute: true, waypoints: POI_STOPS });
  t.assert(String(hiddenRerender.slot.innerHTML).indexOf('id="mp-poi-hidden-note"') !== -1,
    'a sidebar re-render keeps the explainer in the markup');
  t.equal(hiddenRerender.slot._els['#mp-poi-hidden-note'].hidden, false,
    '...still shown for a remembered OFF');
  t.equal(hiddenRerender.storage.sets.length, 0,
    '...without re-writing the remembered value');

  // Copy is the dictionary's, in both locales.
  var poiHiddenKeys = ['panel.map.poisHiddenTitle', 'panel.map.poisHiddenDesc', 'panel.map.poisHiddenShow'];
  poiHiddenKeys.forEach(function (key) {
    t.assert(i18nDict.indexOf("'" + key + "'") !== -1, key + ' is in the dictionary');
  });
  var dictEsAt = i18nDict.indexOf('\n  es: {');
  poiHiddenKeys.forEach(function (key) {
    t.assert(dictEsAt !== -1
      && i18nDict.slice(0, dictEsAt).indexOf("'" + key + "'") !== -1
      && i18nDict.slice(dictEsAt).indexOf("'" + key + "'") !== -1,
      key + ' has BOTH an English and a Spanish value (no untranslated string)');
  });
  t.assert(/data-i18n="panel\.map\.poisHiddenTitle"/.test(mpBootSrc)
    && /data-i18n="panel\.map\.poisHiddenDesc"/.test(mpBootSrc)
    && /data-i18n="panel\.map\.poisHiddenShow"/.test(mpBootSrc),
    'the explainer takes its copy from the dictionary, never a hardcoded string');
  // One state source, one applier, one action.
  t.assert(/function _syncPoiHiddenNote\(rootEl\)/.test(mpBootSrc)
    && /_syncPoiHiddenNote\(root\);/.test(mpBootSrc)
    && /note\.hidden = _poisVisible;/.test(mpBootSrc),
    'the explainer follows _poisVisible through the ONE applier (no second opinion)');
  t.assert(/poiHiddenShowBtn\.addEventListener\('click', function \(e\) \{[\s\S]{0,220}?_setPoisVisible\(true, slotEl\);/.test(mpBootSrc),
    'its action calls the same _setPoisVisible the switch does');
  t.assert(/var firstRow = \(list && typeof list\.querySelector === 'function'\) \? list\.querySelector\('\.mp-poi'\) : null;/.test(mpBootSrc)
    && /var target = firstRow \|\| slotEl\.querySelector\('#mp-toggle-pois'\);/.test(mpBootSrc),
    'focus prefers the first restored row and falls back to the switch (never <body>)');
  t.assert(/var ICO_EYE_OFF = _icoSvg\(/.test(mpBootSrc)
    && /<span class="mp-poi-hidden-ico" aria-hidden="true">' \+ ICO_EYE_OFF/.test(mpBootSrc),
    'its icon is inline SVG (ICO_EYE_OFF), not a glyph a font stack can lose');
  t.assert(mpBootSrc.indexOf("'<div class=\"mp-poi-list\" id=\"mp-poi-list\"></div>'")
    < mpBootSrc.indexOf("'<div class=\"mp-poi-hidden-note\" id=\"mp-poi-hidden-note\" hidden>'"),
    'the explainer renders as a SIBLING of #mp-poi-list (a list re-render cannot drop it)');

  console.log('\n29e. A route of only tagged places leads back from the Stops tab too');
  // User request: "Extend the hidden-markers explainer so a route whose only
  // tagged POIs are hidden gets the same way back from the Route stops tab, not
  // just the POIs tab." Every point of such a route is a PLACE, so
  // _isRoutingWaypoint files them all under the POIs tab and this list is empty
  // BY DESIGN — a dead end once the markers are off, because then the POIs tab
  // hides its rows too.
  var PLACES_ONLY_ROUTE = [
    { lat: 41.1, lon: -4.1, name: 'Spring', pointType: 'water' },
    { lat: 41.3, lon: -4.3, name: 'Ridge camp', pointType: 'shelter' },
  ];
  filterDrawn.length = 0;
  var placesHidden = makeFilterWindow(POI_SEED, PLACES_ONLY_ROUTE, { td_map_pois_visible: false });
  await flushMap();
  t.assert(String(placesHidden.slot.innerHTML).indexOf('id="mp-stops-places-note"') !== -1,
    'the explainer ships in the Stops tab markup');
  t.equal(placesHidden.slot._els['#mp-stops-places-note'].hidden, false,
    'a places-only route with the markers OFF paints it on the first frame');
  t.equal(placesHidden.slot._els['#mp-stops-places-status'].textContent, 'Map markers are off',
    '...and the Stops tab announces it in its own live region');
  // The way back: the SAME applier the chip and the POIs explainer use, then the
  // tab that actually holds the rows (this one has none to reveal).
  placesHidden.slot._els['#mp-stops-places-show'].fire('click', { preventDefault: function () {}, stopPropagation: function () {} });
  t.equal(placesHidden.slot._els['#mp-stops-places-note'].hidden, true,
    'its action takes the note down');
  t.equal(placesHidden.slot._els['#mp-toggle-pois'].getAttribute('aria-pressed'), 'true',
    '...through the one applier of the POI visibility state');
  t.equal(placesHidden.slot._els['#mp-poi-list'].style.display, '',
    '...revealing the rows it was standing in for');
  t.assert(placesHidden.storage.sets.some(function (s) { return s[0] === 'td_map_pois_visible' && s[1] === true; }),
    '...with the choice persisted under the one visibility key');
  t.equal(placesHidden.slot._els['#mp-tab-pois'].getAttribute('aria-selected'), 'true',
    '...and the user lands on the tab that holds them');
  t.equal(placesHidden.slot._els['#mp-tabpanel-pois'].hidden, false,
    '...which is the tabpanel now on screen');
  t.assert(placesHidden.slot._els['#mp-tab-pois']._focused === true,
    'focus lands on a real control (this harness resolves no rows, so the tab takes it)');
  await flushMap();
  t.assert(drawnLats().indexOf('40.1') !== -1 && drawnLats().indexOf('40.2') !== -1,
    '...and the POI pins are back on the map');

  // Silent wherever the list speaks for itself, and where nothing is hidden.
  var stopsKept = makeFilterWindow(POI_SEED, POI_STOPS, { td_map_pois_visible: false });
  await flushMap();
  t.equal(stopsKept.slot._els['#mp-stops-places-note'].hidden, true,
    'a route that HAS routing stops keeps the note out of the way');
  var placesShown = makeFilterWindow(POI_SEED, PLACES_ONLY_ROUTE, {});
  await flushMap();
  t.equal(placesShown.slot._els['#mp-stops-places-note'].hidden, true,
    'with the markers ON there is nothing hidden to explain');
  t.equal(placesShown.slot._els['#mp-stops-places-status'].textContent, '',
    '...and its live region stays silent');
  var emptyRoute = makeFilterWindow(POI_SEED, [], { td_map_pois_visible: false });
  await flushMap();
  t.equal(emptyRoute.slot._els['#mp-stops-places-note'].hidden, true,
    'an EMPTY route keeps its own "No waypoints yet" empty state');

  // A re-render must not lose it (it is a SIBLING of #mp-route-stops, which
  // _renderWaypointList rewrites wholesale) — and a point retyped into a stop
  // has to take it down again, which is the same sync running from the rows.
  var placesRerender = makeFilterWindow(POI_SEED, PLACES_ONLY_ROUTE, { td_map_pois_visible: false });
  await flushMap();
  placesRerender.win.MapPanel.refresh(placesRerender.slot, { newRoute: true, waypoints: PLACES_ONLY_ROUTE });
  t.assert(String(placesRerender.slot.innerHTML).indexOf('id="mp-stops-places-note"') !== -1,
    'a sidebar re-render keeps the note in the markup');
  t.equal(placesRerender.slot._els['#mp-stops-places-note'].hidden, false,
    '...still shown while the route is places-only');
  placesRerender.win.MapPanel.refresh(placesRerender.slot, { waypoints: [{ lat: 41.1, lon: -4.1, name: 'Start' }] });
  t.equal(placesRerender.slot._els['#mp-stops-places-note'].hidden, true,
    '...and a route with a real stop takes it down (the same sync the rows drive)');

  // Source contracts: one state source, one applier, one action, and the copy
  // from the dictionary in both locales.
  t.assert(/function _syncStopsPlacesNote\(rootEl\)/.test(mpBootSrc)
    && /_syncStopsPlacesNote\(root\);/.test(mpBootSrc)
    && /_syncStopsPlacesNote\(\);/.test(mpBootSrc),
    'the Stops note follows the ONE applier and the row render (no third opinion)');
  t.assert(/var show = !_readOnlyMode && !_poisVisible && _routeHasNoStops\(\);/.test(mpBootSrc),
    'its visibility is derived from the marker state AND the route\u2019s own composition');
  t.assert(/function _routeHasNoStops\(\)[\s\S]{0,260}?_isRoutingWaypoint\(wps\[i\]\)/.test(mpBootSrc),
    '...through the shared membership rule, never a second copy of it');
  t.assert(/stopsPlacesBtn\.addEventListener\('click', function \(e\) \{[\s\S]{0,200}?_setPoisVisible\(true, slotEl\);[\s\S]{0,120}?_activateSidebarTab\('pois'\);/.test(mpBootSrc),
    'its action restores the markers through the shared applier and opens the rows\u2019 tab');
  t.assert(mpBootSrc.indexOf("'<div class=\"mp-route-stops\" id=\"mp-route-stops\"></div>'")
    < mpBootSrc.indexOf("'<div class=\"mp-poi-hidden-note\" id=\"mp-stops-places-note\" hidden>'"),
    'the note renders as a SIBLING of #mp-route-stops (a list re-render cannot drop it)');
  var stopsNoteKeys = ['panel.map.stopsPlacesHiddenDesc'];
  var dictEsSplit = i18nDict.indexOf('\n  es: {');
  stopsNoteKeys.forEach(function (key) {
    t.assert(i18nDict.slice(0, dictEsSplit).indexOf("'" + key + "'") !== -1
      && i18nDict.slice(dictEsSplit).indexOf("'" + key + "'") !== -1,
      key + ' has BOTH an English and a Spanish value');
  });
  t.assert(/data-i18n="panel\.map\.stopsPlacesHiddenDesc"/.test(mpBootSrc)
    && /data-i18n="panel\.map\.poisHiddenTitle"/.test(mpBootSrc)
    && /data-i18n="panel\.map\.poisHiddenShow"/.test(mpBootSrc),
    'the note takes its copy (and its button) from the dictionary, never a hardcoded string');
  t.assert(mpBootSrc.indexOf("id=\"mp-stops-places-note\"") !== -1
    && mpBootSrc.indexOf('class="mp-poi-hidden-note"') !== -1,
    'it reuses the explainer\u2019s own styling primitives (no second explainer design)');

  console.log('\n30. The sidebar collapses to a rail — and remembers it');
  // User request: "#mp-sidebar needs to be collapsible/expandable (persist it)".
  // The rail is a layout state on the LIVE panel, so the two things worth
  // pinning are behaviour that a re-render would break — the flip must not
  // rebuild the map — and the storage contract, including what a malformed or
  // foreign stored value does (it must NOT hide the sidebar's contents).
  function makeSidebarWindow(storedValues, mountProps, mapExtras) {
    var storage = { values: storedValues || {}, sets: [] };
    var mapCalls = [];
    var instance = {
      _mpWpGroup: { getBounds: function () { return { _b: true }; } },
      _mpRoute: null, _mpPoiGroup: null,
      invalidateSize: function () { mapCalls.push('invalidate'); },
      fitBounds: function () { mapCalls.push('fit'); },
      removeLayer: function () {}, addLayer: function () {}, on: function () {},
    };
    var win = loadMapPanel({
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function () {},
      // Deliberately NO mapLeaflet.openMap: this fixture never boots the map, so
      // the instance below stays exactly as handed over (the fit/re-measure is
      // the panel's own response to the width change).
      TripDialedStorage: {
        get: function (k, dflt) {
          return Object.prototype.hasOwnProperty.call(storage.values, k) ? storage.values[k] : dflt;
        },
        set: function (k, v) { storage.sets.push([k, v]); storage.values[k] = v; },
      },
      // `mapExtras` adds the map members a particular scenario needs (e.g.
      // `tileOptions()` for the basemap picker) without a second fixture.
      mapLeaflet: Object.assign({
        mapInstance: instance,
        readHomeLocation: function () { return { lat: 40, lon: -3, name: 'Home' }; },
        mapPreviewHtml: function () { return ''; },
      }, mapExtras || {}),
    });
    var slot = createTabSlotEl();
    // The second argument lets a caller mount something other than the editor
    // canvas (a read-only viewer) against the SAME fixtures — the rail, the
    // storage contract and the lazy stub layer are identical either way.
    win.MapPanel.mount(slot, mountProps || { newRoute: true, waypoints: [] });
    return { win: win, slot: slot, storage: storage, mapCalls: mapCalls };
  }

  var collapsedFixture = makeSidebarWindow({});
  var collapsedHtml = String(collapsedFixture.slot.innerHTML);
  var toggleBtn = collapsedFixture.slot._els['#mp-sidebar-toggle'];
  var applierStart = mpBootSrc.indexOf('function _setSidebarCollapsed(');
  var applier = mpBootSrc.slice(applierStart, mpBootSrc.indexOf('\n  }\n', applierStart));
  t.assert(/class="mp-body td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--open"/.test(collapsedHtml)
    && collapsedHtml.indexOf('mp-body--collapsed') === -1,
    'the sidebar opens EXPANDED by default (no stored preference) in the canonical right-side drawer');
  t.assert(/class="mp-sidebar-grip" id="mp-sidebar-toggle" aria-expanded="true" aria-controls="mp-sidebar-content"/.test(collapsedHtml),
    '...with a real disclosure control on the column edge, expanded');
  // The glyph is CSS-drawn (::before), so the button carries NO text: a glyph
  // inside it would be read out by a screen reader on top of the aria-label.
  t.assert(/mp-sidebar-toggle"[^>]*aria-label="Collapse sidebar"/.test(collapsedHtml)
    && /aria-controls="mp-sidebar-content"[\s\S]{0,220}?><\/button>/.test(collapsedHtml),
    '...whose name says what the press does, with no glyph text inside it');

  toggleBtn.fire('click');
  // The body node is handed out by the panel's own querySelector, so it is
  // resolved AFTER the press that asks for it (the stub layer is lazy).
  var bodyStub = collapsedFixture.slot._els['.mp-body'];
  t.assert(!!bodyStub, 'the press resolves the panel body it flips');
  t.equal(bodyStub.classList.contains('mp-body--collapsed'), true,
    'pressing it collapses the sidebar');
  t.equal(toggleBtn.getAttribute('aria-expanded'), 'false',
    '...reports the new state to assistive tech');
  t.equal(toggleBtn.getAttribute('aria-label'), 'Expand sidebar',
    '...and flips its accessible name to the opposite action');
  t.assert(toggleBtn.getAttribute('title') === 'Expand sidebar',
    '...so the pointer tooltip agrees with it');
  t.assert(collapsedFixture.mapCalls.indexOf('invalidate') !== -1
    && collapsedFixture.mapCalls.indexOf('fit') !== -1,
    'the width change re-measures AND re-frames the map (invalidateSize alone leaves it off-centre)');
  t.assert(applier.indexOf('.remove(') === -1 && applier.indexOf('innerHTML') === -1,
    '...and nothing is removed or rewritten, so expanding restores the tab/page/scroll as they were');

  toggleBtn.fire('click');
  t.equal(bodyStub.classList.contains('mp-body--collapsed'), false,
    'pressing it again expands the sidebar');
  t.equal(toggleBtn.getAttribute('aria-expanded'), 'true', '...and reports expanded');
  t.equal(toggleBtn.getAttribute('aria-label'), 'Collapse sidebar', '...back to the collapse action');
  t.assert(collapsedFixture.storage.sets.length === 2
    && collapsedFixture.storage.sets[0][0] === 'td_map_sidebar_collapsed'
    && collapsedFixture.storage.sets[0][1] === true
    && collapsedFixture.storage.sets[1][1] === false,
    'both presses are persisted (the choice is remembered, not just applied)');

  // A remembered collapse is applied on the FIRST PAINT — the user must not see
  // the sidebar flash expanded and then jump.
  var remembered = makeSidebarWindow({ td_map_sidebar_collapsed: true });
  var rememberedHtml = String(remembered.slot.innerHTML);
  t.assert(/class="mp-body td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--collapsed mp-body--collapsed"/.test(rememberedHtml),
    'a stored collapse renders collapsed in the markup itself');
  t.assert(/mp-sidebar-toggle"[^>]*aria-expanded="false"[^>]*aria-label="Expand sidebar"/.test(rememberedHtml),
    '...with the control already pointing the other way');
  t.assert(remembered.storage.sets.length === 0,
    '...and mounting does not re-write the stored value');

  // Fail-open: anything that is not exactly `true` must leave the sidebar
  // expanded. A malformed value must never hide the panel's contents.
  [['string "true"', { td_map_sidebar_collapsed: 'true' }],
   ['number 1', { td_map_sidebar_collapsed: 1 }],
   ['object', { td_map_sidebar_collapsed: {} }],
   ['false', { td_map_sidebar_collapsed: false }]].forEach(function (pair) {
    var f = makeSidebarWindow(pair[1]);
    t.assert(String(f.slot.innerHTML).indexOf('mp-body--collapsed') === -1,
      'a stored ' + pair[0] + ' does NOT collapse the sidebar');
  });

  // Source + style contracts.
  // The read is still through the versioned helper, and now validates THREE
  // answers instead of two: `true` / `false` / NEVER CHOSEN. That third one is
  // what lets the MODE pick the default (_syncSidebarCollapsedToMode) — with a
  // boolean fallback a viewer could not tell "the user expanded it here" from
  // "nobody has ever pressed the grip", and would open the way an editor left it.
  t.assert(/var SIDEBAR_COLLAPSED_KEY = 'td_map_sidebar_collapsed';/.test(mpBootSrc)
    && /st\.get\(SIDEBAR_COLLAPSED_KEY, null\)/.test(mpBootSrc)
    && /saved === true \|\| saved === false/.test(mpBootSrc)
    && /_readSidebarCollapsedPref\(\) === true/.test(mpBootSrc),
    'the preference is read through the versioned storage helper and validated (a stored choice, or none at all)');
  t.assert(/function _syncSidebarCollapsedToMode\(\) \{[\s\S]{0,200}?_readOnlyMode === true/.test(mpBootSrc),
    'with nothing stored the MODE picks the default (a viewer folds, an editor opens out)');
  t.assert(/function _setSidebarCollapsed\(collapsed, rootEl\)/.test(mpBootSrc),
    'one applier owns the collapsed state');
  t.assert(applierStart !== -1 && applier.indexOf('_render(') === -1 && applier.indexOf('mount(') === -1,
    'applying it is DOM-only — a re-render here would tear the Leaflet map down');
  t.assert(/sidebarToggle\.addEventListener\('click', function \(\) \{\s*_setSidebarCollapsed\(!_sidebarCollapsed, slotEl\);/.test(mpBootSrc),
    'the head button drives that applier (no second copy of the flip)');
  t.assert(/\.mp-body--collapsed \.mp-sidebar-content,\s*\n\.mp-body--collapsed \.mp-sidebar-footer \{ display: none; \}/.test(stopCss),
    'the rail hides exactly the content + footer (the toggle stays reachable)');
  // Measured in Chromium: a 44px track overflows by exactly 1px (the sidebar's
  // own left separator sits INSIDE its border box), so the track is the 44px
  // control plus that 1px — and the collapsed width is identical on a phone.
  t.assert(/\.mp-body\.mp-body--collapsed \{ grid-template-columns: minmax\(0, 1fr\) 45px; \}/.test(stopCss),
    'the rail is a 44px control + its 1px separator — the touch target, not a sliver');
  // The grip is full-height, so the touch-target question is its WIDTH: on a
  // phone it widens (and the column's inner padding follows) instead of staying
  // a 14px line a thumb cannot hit. Collapsed it spans the whole 44px rail.
  t.assert(stopCss.split('@media').some(function (b) {
    return b.indexOf('(max-width: 560px)') !== -1 && /\.mp-sidebar-grip \{ width: 36px; \}/.test(b)
      && /\.mp-sidebar \{ padding-left: 8px; \}/.test(b);
  }), 'on a phone the grip keeps its touch size and the column pads evenly');
  t.assert(/\.mp-body--collapsed \.mp-sidebar-grip \{[\s\S]{0,80}?color: var\(--accent/.test(stopCss),
    'collapsed, the grip remains the canonical rail action');
  t.assert(/\.mp-sidebar-grip \{[\s\S]{0,220}?position: relative;[\s\S]{0,120}?width: 36px;/.test(stopCss)
    && /\.mp-sidebar \{[\s\S]{0,600}?padding: 10px 10px 10px 10px;/.test(stopCss),
    'the grip is the canonical top action and the content pads evenly');
  t.assert(/\.mp-body--collapsed \.mp-sidebar-grip::before \{ content: '\\2039'; \}/.test(stopCss)
    && /\.mp-sidebar-grip::before \{ content: '\\203A'; \}/.test(stopCss),
    'both directions are drawn in CSS (› expanded, ‹ collapsed) \u2014 one control, two states');
  t.assert(/'panel\.map\.collapseSidebar': 'Collapse sidebar',/.test(i18nDict)
    && /'panel\.map\.collapseSidebar': 'Contraer barra lateral',/.test(i18nDict)
    && /'panel\.map\.expandSidebar': 'Expand sidebar',/.test(i18nDict)
    && /'panel\.map\.expandSidebar': 'Expandir barra lateral',/.test(i18nDict),
    'both actions are named in EN + ES');

  console.log('\n31. "Steps on map" — the Route Details toggle, remembered');
  // User request: "route details should also have a toggle that allows us to
  // show [the steps] in map". Both halves are driven here: the MAP actually
  // gains/loses the numbered turn markers (through the shipping handler, with
  // the map seam stubbed the way mapLeaflet's buildStepMarkers returns a group),
  // and the storage contract — including what a malformed stored value does,
  // which must never be "hide the route's own markers".
  function makeStepToggleWindow(storedValues, routeFeature, waypoints) {
    var storage = { values: storedValues || {}, sets: [] };
    var removed = [];
    var homePins = [];
    var tooltipCalls = [];
    var built = 0;
    var added = 0;
    var instance = {
      _mpWpGroup: null, _mpPoiGroup: null, _mpRoute: null,
      _mpStepMarkers: null, _mpDistMarkers: null, _mpStepTooltip: null,
      removeLayer: function (l) { removed.push(l); },
      addLayer: function () {}, hasLayer: function () { return false; },
      on: function () {}, invalidateSize: function () {}, fitBounds: function () {},
      setView: function () {}, eachLayer: function () {},
      latLngToContainerPoint: function () { return { x: 0, y: 0 }; },
    };
    var tw = null;
    tw = loadMapPanel({
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function () {},
      TripDialedStorage: {
        get: function (k, dflt) {
          return Object.prototype.hasOwnProperty.call(storage.values, k) ? storage.values[k] : dflt;
        },
        set: function (k, v) { storage.sets.push([k, v]); storage.values[k] = v; },
      },
      L: {
        layerGroup: function () {
          var layers = [];
          return {
            addLayer: function (l) { layers.push(l); },
            addTo: function () { return this; },
            getLayers: function () { return layers; },
            eachLayer: function (fn) { for (var i = 0; i < layers.length; i++) fn(layers[i]); },
            getBounds: function () { return { _b: true }; },
          };
        },
        circleMarker: function () { return { bindTooltip: function () { return this; } }; },
        // _drawRoutePolyline ends by arming the map→chart hover tooltip, which
        // is created through L.tooltip and only added on hover.
        tooltip: function () {
          return {
            setLatLng: function () { return this; }, setContent: function () { return this; },
            setOpacity: function () { return this; }, addTo: function () { return this; },
          };
        },
      },
      mapLeaflet: {
        mapInstance: null,
        openMap: function () {},
        readHomeLocation: function () { return { lat: 40, lon: -3, name: 'Home' }; },
        mapPreviewHtml: function () { return ''; },
        waypointTooltipHtml: function (values) { tooltipCalls.push(values); return ''; },
        applyMarkerColors: function () {},
        clearRouteOverlays: function () { return 0; },
        switchBaseLayer: function () {},
        makeWaypointMarker: function () {
          return { on: function () {}, off: function () {}, getTooltip: function () { return null; } };
        },
        // The canonical LOCATION pin the home base is drawn with (see
        // js/components/map-leaflet/preview.mjs). Recorded, not rendered.
        makeLocationMarker: function (L, lat, lon, opts) {
          var m = { addTo: function () { return m; }, _lat: lat, _lon: lon, _opts: opts || {} };
          homePins.push(m);
          return m;
        },
        createRoutePolyline: function () {
          return {
            addTo: function () { return this; }, on: function () { return this; },
            getBounds: function () { return { _b: true }; },
          };
        },
        routeCoordsToLatLngs: function (coords) {
          var out = [];
          for (var i = 0; i < (coords || []).length; i++) out.push([coords[i][1], coords[i][0]]);
          return out;
        },
        flattenRouteSteps: function (feature) {
          var segments = (feature && feature.properties && feature.properties.segments) || [];
          var steps = [];
          for (var s = 0; s < segments.length; s++) {
            var segSteps = segments[s].steps || [];
            for (var st = 0; st < segSteps.length; st++) steps.push(segSteps[st]);
          }
          return steps;
        },
        // The shared builder (js/components/map-leaflet/routes.mjs) hands back a
        // detached L.layerGroup; the panel owns whether it is ADDED.
        buildStepMarkers: function () {
          built++;
          return { addTo: function () { added++; return this; }, getBounds: function () { return { _b: true }; } };
        },
        bootInlineMap: function (bootOpts) {
          tw.mapLeaflet.mapInstance = instance;
          if (bootOpts && typeof bootOpts.onReady === 'function') bootOpts.onReady();
          return true;
        },
      },
    });
    var slot = createTabSlotEl();
    tw.MapPanel.mount(slot, {
      routeFeature: routeFeature || undefined,
      waypoints: waypoints || [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
      ],
    });
    return {
      win: tw, slot: slot, storage: storage, removed: removed,
      built: function () { return built; },
      added: function () { return added; },
      pins: function () { return homePins; },
      tooltips: function () { return tooltipCalls; },
    };
  }

  var stepVisible = makeStepToggleWindow({}, routeWithSteps(4));
  var stepVisibleHtml = String(stepVisible.slot.innerHTML);
  t.assert(/class="mp-step-toggle on" id="mp-step-toggle" aria-pressed="true"/.test(stepVisibleHtml),
    'the Route Details head carries the toggle, ON by default (nothing stored)');
  t.assert(/id="mp-step-toggle"[^>]*title="Hide the numbered steps on the map"/.test(stepVisibleHtml),
    '...whose tooltip names the action the press performs');
  t.assert(/id="mp-step-toggle"[\s\S]{0,900}?data-i18n="panel\.map\.stepsOnMap">Steps on map<\/span><\/button>/.test(stepVisibleHtml)
    && stepVisibleHtml.indexOf('id="mp-route-page-title"') !== -1
    && stepVisibleHtml.indexOf('id="mp-route-page-title"') < stepVisibleHtml.indexOf('id="mp-step-toggle"'),
    '...labelled "Steps on map", in the page head after the title');
  await flushMap();
  t.equal(stepVisible.built(), 1, 'the route draw builds the numbered step markers');
  t.equal(stepVisible.added(), 1, '...and puts them on the map by default');

  // ── The saved home base is on THIS map too (user request) ─────────────
  // The panel boots with `skipSingleMarker` because it draws its own route, so
  // nothing drew the home base: the route map showed the route and the POIs but
  // not where the reader lives, while the dashboard preview always showed it.
  var homePins = stepVisible.pins();
  t.assert(homePins.length === 1 && homePins[0]._lat === 40 && homePins[0]._lon === -3,
    'the map draws the saved home base at its own coordinates');
  t.equal(stepVisible.win.mapLeaflet.mapInstance._mpHomeMarker, homePins[0],
    '...as _mpHomeMarker, the member the route-reset teardown removes (overlay-ownership)');
  t.assert(/Home base/.test(homePins[0]._opts.label || ''),
    '...named for hover/AT with the panel\u2019s own "Home base" copy');

  // ── Hover tooltip shows name + type only (user request) ──
  // Hover is intentionally minimal; tap/click keeps its own detail surfaces.
  t.assert(/Hover tooltip: name \+ type only/.test(readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8')),
    'hover pin cards show only waypoint name and type');

  var stepVisibleToggle = stepVisible.slot._els['#mp-step-toggle'];
  var removedBeforeStepToggle = stepVisible.removed.length;
  stepVisibleToggle.fire('click');
  t.equal(stepVisibleToggle.getAttribute('aria-pressed'), 'false',
    'pressing it states the new state to assistive tech (not colour-only)');
  t.equal(stepVisibleToggle._classes.on, undefined, '...and drops its on class');
  t.equal(stepVisibleToggle.getAttribute('title'), 'Show the numbered steps on the map',
    '...pointing the tooltip at the action the next press performs');
  t.equal(stepVisible.built(), 1, '...without rebuilding the marker group');
  t.equal(stepVisible.removed.length, removedBeforeStepToggle + 1,
    '...taking the built group off the map');
  t.equal(stepVisible.removed[removedBeforeStepToggle],
    stepVisible.win.mapLeaflet.mapInstance._mpStepMarkers,
    '...the very layer the draw built (no second map surface, no rebuild)');

  stepVisibleToggle.fire('click');
  t.equal(stepVisibleToggle.getAttribute('aria-pressed'), 'true', 'pressing it again reports them shown');
  t.equal(stepVisible.added(), 2, '...re-adding the same built group');
  t.equal(stepVisible.built(), 1, '...which the toggle never rebuilds');
  t.assert(stepVisible.storage.sets.length === 2
    && stepVisible.storage.sets[0][0] === 'td_map_step_markers'
    && stepVisible.storage.sets[0][1] === false
    && stepVisible.storage.sets[1][1] === true,
    'both presses are persisted (the choice is remembered, not just applied)');
  stepVisible.win.MapPanel.unmount();

  // A remembered "off" is applied on the FIRST PAINT: the markup renders the
  // control off, and the route draws without the numbered markers. The group is
  // still BUILT, which is what makes turning them back on an add/remove.
  var stepHidden = makeStepToggleWindow({ td_map_step_markers: false }, routeWithSteps(4));
  var stepHiddenHtml = String(stepHidden.slot.innerHTML);
  t.assert(/class="mp-step-toggle" id="mp-step-toggle" aria-pressed="false"/.test(stepHiddenHtml),
    'a remembered "off" renders OFF in the markup itself (no flash of drawn markers)');
  t.assert(/id="mp-step-toggle"[^>]*title="Show the numbered steps on the map"/.test(stepHiddenHtml),
    '...with the control already pointing the other way');
  await flushMap();
  t.equal(stepHidden.built(), 1, 'a remembered "off" still builds the markers');
  t.equal(stepHidden.added(), 0, '...but the route draws without them');
  stepHidden.slot._els['#mp-step-toggle'].fire('click');
  t.equal(stepHidden.added(), 1, 'pressing it shows the already-built group');
  t.equal(stepHidden.built(), 1, '...without another build');
  t.equal(stepHidden.storage.sets[0][1], true, '...and remembers the new choice');
  stepHidden.win.MapPanel.unmount();

  // Fail-SAFE: only an exact `false` hides them. Anything else — a string, a
  // number, an object, null — leaves the route's own markers ON, because a
  // malformed stored value must never remove part of the route silently.
  [['string "false"', 'false'], ['number 0', 0], ['object', {}], ['null', null],
   ['true', true], ['number 1', 1]].forEach(function (pair) {
    var f = makeStepToggleWindow({ td_map_step_markers: pair[1] }, null);
    t.assert(/class="mp-step-toggle on" id="mp-step-toggle" aria-pressed="true"/.test(String(f.slot.innerHTML)),
      'a stored ' + pair[0] + ' does NOT hide the steps');
  });

  // With nothing on the map the toggle still flips and still remembers — it just
  // has no layer to move (an uncalculated route must not make it throw).
  var stepNoRoute = makeStepToggleWindow({}, null);
  await flushMap();
  t.equal(stepNoRoute.built(), 0, 'with no calculated route there is nothing to build');
  stepNoRoute.slot._els['#mp-step-toggle'].fire('click');
  t.equal(stepNoRoute.slot._els['#mp-step-toggle'].getAttribute('aria-pressed'), 'false',
    'the toggle still flips with nothing on the map');
  t.equal(stepNoRoute.storage.sets[0][1], false, '...and still remembers the choice');
  t.equal(stepNoRoute.removed.length, 0, '...asking the map for nothing it is not holding');
  stepNoRoute.win.MapPanel.unmount();

  // Source + style contracts.
  var stepApplierStart = mpBootSrc.indexOf('function _setStepMarkersVisible(');
  var stepApplier = mpBootSrc.slice(stepApplierStart, mpBootSrc.indexOf('\n  }\n', stepApplierStart));
  t.assert(/var STEP_MARKERS_KEY = 'td_map_step_markers';/.test(mpBootSrc)
    && /st\.get\(STEP_MARKERS_KEY, true\) !== false/.test(mpBootSrc),
    'the preference is read through the versioned storage helper, fail-safe');
  t.assert(stepApplierStart !== -1, 'one applier owns the shown/hidden state');
  t.assert(stepApplier.indexOf('innerHTML') === -1 && stepApplier.indexOf('_render(') === -1
    && stepApplier.indexOf('mount(') === -1,
    'applying it is DOM-only (a re-render would tear the Leaflet map down)');
  t.assert(/stepToggleBtn\.addEventListener\('click', function \(\) \{\s*_setStepMarkersVisible\(!_stepMarkersVisible, slotEl\);/.test(mpBootSrc),
    'the head button drives that applier (no second copy of the flip)');
  t.assert(/function _applyStepMarkersVisibility\(\)[\s\S]{0,700}?else mi\.removeLayer\(mi\._mpStepMarkers\);/.test(mpBootSrc),
    'showing adds the layer, hiding removes it — never a rebuild');
  t.assert(/if \(mi\._mpStepMarkers && _stepMarkersVisible\) mi\._mpStepMarkers\.addTo\(mi\);/.test(mpBootSrc),
    'the draw gates only the ADD on the choice (the group is built either way)');
  t.assert(/\.mp-step-toggle\.on \{[\s\S]{0,140}?color: #06b6d4;/.test(stopCss),
    'the on state is styled in the colour the step markers use (state is aria-pressed, not colour-only)');
  t.assert(/\.mp-step-toggle \{[^}]*flex: 0 0 auto;/.test(stopCss),
    'the chip never shrinks (its label is the control — the head wraps instead)');
  t.assert(!/\.mp-step-toggle \{[^}]*margin(-left|-right)?:/.test(stopCss),
    '...and it is placed without a button margin, which the sidebar reset owns');
  t.assert(/\.mp-route-page-head \{[\s\S]{0,420}?flex-wrap: wrap;/.test(stopCss)
    && /\.mp-route-page-title \{ min-width: 96px; \}/.test(stopCss),
    'the head wraps instead of squeezing the page title into an ellipsis');
  var stepNarrowBlock = (/@container mp-route-page \(max-width: 272px\) \{([\s\S]*?)\n\}/.exec(stopCss) || [])[1] || '';
  t.assert(/\.mp-step-toggle \{ flex: 1 1 100%; min-height: 44px; \}/.test(stepNarrowBlock),
    'in a narrow column it takes its own full-width row at the 44px touch target');
  t.assert(/'panel\.map\.stepsOnMap': 'Steps on map',/.test(i18nDict)
    && /'panel\.map\.stepsOnMap': 'Pasos en el mapa',/.test(i18nDict)
    && /'panel\.map\.showStepsOnMap': 'Show the numbered steps on the map',/.test(i18nDict)
    && /'panel\.map\.showStepsOnMap': 'Mostrar los pasos numerados en el mapa',/.test(i18nDict)
    && /'panel\.map\.hideStepsOnMap': 'Hide the numbered steps on the map',/.test(i18nDict)
    && /'panel\.map\.hideStepsOnMap': 'Ocultar los pasos numerados en el mapa',/.test(i18nDict),
    'the toggle and both actions are named in EN + ES');

  console.log('\n32. A step row stands for the step\u2019s OWN point — the stop when it is one');
  // User report: a step row's coordinate was the MIDPOINT of the step's
  // geometry index range — a spot in the middle of the leg, which is neither the
  // turn it describes nor the stop the leg ends at. Two things have to hold, and
  // both are driven here through the real renderer: the anchor is the step's own
  // point (its start; its END for the arrival step), and when that point is a
  // route stop the STOP's own coordinates win over the geometry vertex ORS
  // snapped it to.
  var anchorStops = [
    // Deliberately OFF the geometry vertices (ORS snaps a waypoint to the
    // nearest routable edge), so "the stop wins" is observable.
    { lat: 40.0011, lon: -3.0022, name: 'Trailhead', type: 'origin' },
    { lat: 40.5011, lon: -3.5022, name: 'Camp Spring', type: 'dest' },
  ];
  var anchorCoords = [[-3.0, 40.0], [-3.1, 40.1], [-3.3, 40.3], [-3.45, 40.45], [-3.5, 40.5]];
  function anchorFeature(wayPointIndices) {
    var props = {
      segments: [{ steps: [
        // ORS step types: 11 = depart, 6 = straight/turn, 10 = arrive.
        { instruction: 'Head north', distance: 800, type: 11, way_points: [0, 2] },
        { instruction: 'Turn right onto the track', distance: 1200, type: 6, way_points: [2, 4] },
        { instruction: 'Arrive at Camp Spring', distance: 0, type: 10, way_points: [4, 4] },
      ] }],
    };
    if (wayPointIndices) props.way_points = wayPointIndices;
    return { geometry: { coordinates: anchorCoords }, properties: props };
  }
  /** The rendered rows, one chunk each. */
  function stepRowChunks(slot) {
    var body = slot._els['#mp-route-details-body'];
    return String(body ? body.innerHTML : '').split('class="mp-route-step"').slice(1);
  }

  var anchored = makeStepToggleWindow({}, anchorFeature([0, 4]), anchorStops);
  await flushMap();
  var anchoredChunks = stepRowChunks(anchored.slot);
  t.equal(anchoredChunks.length, 3, 'the route renders a row per ORS step');
  t.assert(/data-step-lat="40\.001100" data-step-lon="-3\.002200" data-step-idx="0"/.test(anchoredChunks[0]),
    'the departure step stands at the STOP it leaves from, not on the snapped vertex');
  t.assert(/data-step-lat="40\.300000" data-step-lon="-3\.300000" data-step-idx="1"/.test(anchoredChunks[1]),
    'a mid-leg turn stands where the turn IS (its start vertex), not at the range midpoint (40.45/-3.45)');
  t.assert(/data-step-lat="40\.501100" data-step-lon="-3\.502200" data-step-idx="2"/.test(anchoredChunks[2]),
    '...and the row flies to that same point');

  // No ORS waypoint indices (an imported / older stored feature): the rows still
  // anchor on their own point, they just cannot know which vertex is a stop.
  var unindexed = makeStepToggleWindow({}, anchorFeature(null), anchorStops);
  await flushMap();
  var unindexedChunks = stepRowChunks(unindexed.slot);
  t.assert(/data-step-lat="40\.500000" data-step-lon="-3\.500000" data-step-idx="2"/.test(unindexedChunks[2]),
    'without waypoint indices the arrival step falls back to its geometry vertex (never the leg midpoint)');

  // A response whose index list does not match the routed stops is refused
  // wholesale: attributing a stop to the wrong vertex would put the forecast in
  // the wrong valley, which is worse than the honest geometry fallback.
  var mismatched = makeStepToggleWindow({}, anchorFeature([0, 3, 4]), anchorStops);
  await flushMap();
  var mismatchedChunks = stepRowChunks(mismatched.slot);
  t.assert(/data-step-lat="40\.500000" data-step-lon="-3\.500000" data-step-idx="2"/.test(mismatchedChunks[2])
    && /data-step-lat="40\.000000" data-step-lon="-3\.000000" data-step-idx="0"/.test(mismatchedChunks[0]),
    'a waypoint-index list that does not match the routed stops is ignored entirely (no mis-attributed stop)');

  anchored.win.MapPanel.unmount();
  unindexed.win.MapPanel.unmount();
  mismatched.win.MapPanel.unmount();

  // Source contracts, including the retired midpoint math.
  t.assert(/function _stepAnchorIndex\(step\)[\s\S]{0,360}?var idx = \(step\.type === 10\) \? wp\[1\] : wp\[0\];/.test(mpBootSrc),
    'the anchor is the step\u2019s start, or its END for the ORS arrival step (type 10)');
  t.assert(/function _routeStopPoints\(feature\)[\s\S]{0,900}?feature\.properties\.way_points/.test(mpBootSrc)
    && /if \(stops\.length !== idxs\.length\) return out;/.test(mpBootSrc),
    'stops are matched to geometry indices through ORS\u2019s own waypoint indices, and only when the lists line up');
  t.assert(/var anchorStop = stopPoints\[anchorIdx\];[\s\S]{0,260}?stepLon = routeCoords\[anchorIdx\]\[0\];/.test(mpBootSrc),
    'the renderer prefers the stop\u2019s coordinates and falls back to the geometry vertex');
  t.assert(!/Math\.floor\(\(wp\[0\] \+ wp\[1\]\) \/ 2\)/.test(mpBootSrc),
    'the old range-MIDPOINT resolution is gone (the regression this section pins)');

  console.log('\n33. Route Details exports its details — through the SHARED exporter');
  // User request: "add another button above that [Clear route] that allows us to
  // export the route details. make that method shareable." The document format
  // therefore lives in js/route-exporter.mjs (window.RouteExporter
  // .exportRouteSheet — covered by that module's own tests); what this section
  // pins is the panel's side of the contract: the CTA exists above the
  // destructive one, it is offered to READ-ONLY viewers too, and it hands the
  // seam exactly the route object it needs.
  var exportCalls = [];
  var exportToasts = [];
  function makeExportWindow(opts) {
    opts = opts || {};
    var win = loadMapPanel({
      addEventListener: function () {}, removeEventListener: function () {},
      globalShowToast: function (m) { exportToasts.push(m); },
      RouteExporter: opts.exporter,
    });
    var slot = createTabSlotEl();
    win.MapPanel.mount(slot, {
      readOnly: !!opts.readOnly,
      routeId: 'r-export', routeName: 'Ridge Traverse', transportMode: 'walk',
      routeFeature: opts.noRoute ? undefined : routeWithSteps(3),
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' },
      ],
    });
    return { win: win, slot: slot, html: function () { return String(slot.innerHTML); } };
  }
  function exportSpy() {
    return { exportRouteSheet: function (route, o) { exportCalls.push({ route: route, opts: o }); return true; } };
  }
  /** Press the CTA. Resolved through the slot's own querySelector when the
   *  panel never asked for it (i.e. when the wiring is broken) so a missing
   *  listener FAILS the assertion instead of crashing the run. */
  function pressExport(slot) {
    var btn = slot._els['#mp-export-details-btn'] || slot.querySelector('#mp-export-details-btn');
    btn.fire('click');
  }

  var exportFixture = makeExportWindow({ exporter: exportSpy() });
  var exportHtml = exportFixture.html();
  // The CTA's own markup slice — the emoji check below must look at THIS button
  // and not at the (pre-existing, legitimate) "📤 Export" popover item.
  var exportBtnHtml = exportHtml.slice(exportHtml.indexOf('id="mp-export-details-btn"'),
    exportHtml.indexOf('id="mp-clear-route-btn"'));
  t.assert(/class="ul-cta mp-export-details-btn" id="mp-export-details-btn"/.test(exportHtml),
    'the page foot carries an "Export route details" CTA');
  t.assert(/id="mp-export-details-btn"[\s\S]{0,700}?data-i18n="panel\.map\.exportDetails">Export route details<\/span><\/button>/.test(exportHtml),
    '...labelled from the dictionary, with the label in its own span (the inline SVG survives the i18n pass)');
  // The window spans the export button's inline SVG plus its label span; a
  // 320-char guess stopped inside the icon the button legitimately carries.
  t.assert(/id="mp-export-details-btn"[\s\S]{0,320}?<svg[\s\S]{0,1200}?id="mp-clear-route-btn"/.test(exportHtml),
    '...and it sits ABOVE the destructive Clear route CTA');
  t.assert(/<svg/.test(exportBtnHtml) && !/🗑️|⬇️|📤/.test(exportBtnHtml),
    '...with an inline SVG icon, never a platform emoji (panel chrome rule)');

  pressExport(exportFixture.slot);
  t.assert(exportCalls.length === 1, 'pressing it exports');
  var sentRoute = (exportCalls[0] || {}).route || {};
  t.assert(sentRoute.name === 'Ridge Traverse' && sentRoute.transportMode === 'walk',
    '...handing the shared exporter this panel\u2019s route name + transport');
  t.assert(!!sentRoute.routeFeature && Array.isArray(sentRoute.waypoints) && sentRoute.waypoints.length === 2,
    '...and the live routeFeature + waypoints, so the sheet is this route');
  exportFixture.win.MapPanel.unmount();

  // A read-only preview is a READER: it can export what it shows, and it still
  // gets no destructive CTA.
  exportCalls.length = 0;
  var roExport = makeExportWindow({ readOnly: true, exporter: exportSpy() });
  t.assert(roExport.html().indexOf('id="mp-export-details-btn"') !== -1,
    'a read-only route preview offers the export too');
  t.assert(roExport.html().indexOf('id="mp-clear-route-btn"') === -1,
    '...while still rendering no Clear CTA (nothing destructive for a viewer)');
  pressExport(roExport.slot);
  t.assert(exportCalls.length === 1, '...and its export press reaches the seam');
  roExport.win.MapPanel.unmount();

  // A host that never loaded the shared exporter (a classic harness, an old
  // shell) must say so rather than failing silently.
  exportToasts.length = 0;
  var noSeam = makeExportWindow({ exporter: undefined });
  pressExport(noSeam.slot);
  t.assert(exportToasts.length === 1 && /Route exporter unavailable/.test(exportToasts[0]),
    'without the shared exporter the panel says so (never a silent no-op)');
  noSeam.win.MapPanel.unmount();

  // No calculated route: nothing to write down, and nothing to call.
  exportCalls.length = 0;
  exportToasts.length = 0;
  var noRouteExport = makeExportWindow({ noRoute: true, exporter: exportSpy() });
  pressExport(noRouteExport.slot);
  t.assert(exportCalls.length === 0 && exportToasts.length === 1 && /No waypoints to export/.test(exportToasts[0]),
    'with no calculated route it refuses before calling the exporter');
  noRouteExport.win.MapPanel.unmount();

  // Source + style + i18n contracts.
  var exportHandlerStart = mpBootSrc.indexOf('function _exportRouteDetails()');
  var exportHandler = mpBootSrc.slice(exportHandlerStart, mpBootSrc.indexOf('\n  }\n', exportHandlerStart));
  t.assert(exportHandlerStart !== -1 && /window\.RouteExporter/.test(exportHandler)
    && /exportRouteSheet\(\{/.test(exportHandler),
    'the handler delegates to the shared exporter (the panel holds no copy of the sheet format)');
  t.assert(exportHandler.indexOf('buildRouteSheet') === -1 && exportHandler.indexOf('toFixed') === -1,
    '...and formats nothing itself (no second definition of the document)');
  var exportWiringIdx = mpBootSrc.indexOf("exportDetailsBtn.addEventListener('click'");
  var viewerReturnIdx = mpBootSrc.indexOf('// Simple viewer mounts deliberately expose no');
  t.assert(exportWiringIdx !== -1 && viewerReturnIdx !== -1 && exportWiringIdx < viewerReturnIdx,
    'the CTA is wired with the page navigation, before the viewer return (so viewers can export)');
  t.assert(/\.mp-route-page-foot \{[\s\S]{0,420}?display: flex; flex-direction: column; gap: 8px;/.test(stopCss),
    'the foot stacks its CTAs with a gap (the two buttons never touch)');
  t.assert(/\.mp-route-page-foot \.ul-cta \{ width: 100%; min-height: 44px; \}/.test(stopCss),
    '...and both keep the shared full-width 44px CTA target');
  t.assert(/'panel\.map\.exportDetails': 'Export route details',/.test(i18nDict)
    && /'panel\.map\.exportDetails': 'Exportar detalles de la ruta',/.test(i18nDict),
    'the CTA is named in EN + ES');

  console.log('\n34. The step row has no forecast button');
  // ── 34. The step row has no forecast button ────────────────────────────
  //
  // The 🌤️ chip was removed from turn-by-turn rows (user request). The row's
  // own coordinates are still the step's anchor (test 32 above); what must not
  // come back is the button, its glyph, and the OpenWeather helper that existed
  // only to open it.
  t.assert(!/mp-step-forecast|data-step-forecast/.test(mpBootSrc),
    'no step row renders a forecast button');
  t.assert(!/ICO_WEATHER/.test(mpBootSrc) && !/_openWeather|_weatherUrl/.test(mpBootSrc),
    'the removed button took its glyph and its OpenWeather helper with it');

  console.log('\n35. The Route Details link says what is behind it');
  // ── 35. The Route Details link says what is behind it ──────────────────
  //
  // User request: "include another line here that tells us about the route, est
  // time, distance, steps". The line is filled from the SAME ORS summary the
  // stats row reads, so the entry point cannot advertise a route the page it
  // opens disagrees with; and each fact is per-locale copy, so the step count is
  // never glued to an English plural in the template.
  function detailsFeature(stepCount, summary) {
    var f = routeWithSteps(stepCount);
    if (summary) f.properties.summary = summary;
    return f;
  }

  /** The headline's text, or a readable stand-in when the node is missing — a
   *  lost line must FAIL these assertions, not crash the suite before them. */
  function detailsMeta(slot) {
    var el = slot._els['#mp-route-details-meta'];
    return (el && typeof el.textContent === 'string') ? el.textContent : '<no headline line rendered>';
  }

  var metaWin = makeStepToggleWindow({}, detailsFeature(34, { distance: 8240, duration: 8100 }));
  await flushMap();
  t.assert(!!metaWin.slot._els['#mp-route-details-meta'],
    'the link carries a headline line the renderer fills');
  t.equal(detailsMeta(metaWin.slot), '8.2 km · ~2h 15m · 34 steps',
    'it states distance · est. time · steps');
  t.equal(metaWin.slot._els['#mp-route-details-link'].hidden, false,
    '...and the link is offered once the route has steps');
  t.equal(metaWin.slot._els['#mp-preview-dist'].textContent, '8.2 km',
    'the distance is the very string the sidebar stat shows (one source, one format)');
  t.equal(metaWin.slot._els['#mp-preview-dur'].textContent, '~2h 15m',
    '...and so is the est. duration, "~" included');
  metaWin.win.MapPanel.unmount();

  // A single step is ONE step. The count is composed with a translated unit
  // rather than an English plural baked into the row.
  var oneStep = makeStepToggleWindow({}, detailsFeature(1, { distance: 1500, duration: 600 }));
  await flushMap();
  t.equal(detailsMeta(oneStep.slot), '1.5 km · ~10m · 1 step',
    'a one-step route reads "1 step" (never "1 steps")');
  oneStep.win.MapPanel.unmount();

  // What is NOT known is left out — never printed as a zero.
  var noSummary = makeStepToggleWindow({}, detailsFeature(3, null));
  await flushMap();
  t.equal(detailsMeta(noSummary.slot), '3 steps',
    'without a route summary the line reports the steps alone instead of inventing numbers');
  noSummary.win.MapPanel.unmount();
  var zeroes = makeStepToggleWindow({}, detailsFeature(2, { distance: 0, duration: 0 }));
  await flushMap();
  t.equal(detailsMeta(zeroes.slot), '2 steps',
    'a zero distance/duration is treated as unknown, not printed as "0.0 km · ~0m"');
  zeroes.win.MapPanel.unmount();

  // A stale headline must not outlive its route.
  var clearedMeta = makeStepToggleWindow({}, detailsFeature(4, { distance: 5000, duration: 3600 }));
  await flushMap();
  t.equal(detailsMeta(clearedMeta.slot), '5.0 km · ~1h 0m · 4 steps',
    'a four-step route reports all three facts');
  clearedMeta.win.MapPanel.refresh(clearedMeta.slot, { newRoute: true, waypoints: [] });
  t.equal(detailsMeta(clearedMeta.slot), '',
    'a re-render without a route clears the line');
  t.equal(clearedMeta.slot._els['#mp-route-details-link'].hidden, true,
    '...and hides the link it belonged to');
  clearedMeta.win.MapPanel.unmount();

  // Source + style + copy contracts.
  var metaFnStart = mpBootSrc.indexOf('function _renderRouteDetailsMeta(');
  var metaFn = extractFunction(mpBootSrc, '_renderRouteDetailsMeta');
  t.assert(metaFnStart !== -1 && /feature\.properties\.summary/.test(metaFn)
    && /_lastNumericStats/.test(metaFn),
    'the headline reads the ORS summary (falling back to the recorded stats) — no second measurement');
  t.assert(metaFn.indexOf('haversine') === -1 && metaFn.indexOf('toFixed') === -1,
    '...and measures nothing itself (no re-derived distance, no hand-rolled formatting)');
  t.assert(metaFn.indexOf('_fmtUnitDist') !== -1 && metaFn.indexOf('_fmtDuration') !== -1,
    '...it reuses the panel formatters the stats row uses');
  t.assert(/function _renderRouteDetails\(\)[\s\S]{0,1400}?_renderRouteDetailsMeta\(_routeFeature/.test(mpBootSrc),
    'the step renderer fills it (the link and the page are one pass)');
  t.assert(/function _setRouteDependentVisible\(show\)[\s\S]{0,600}?#mp-route-details-meta'\)[\s\S]{0,60}?textContent = ''/.test(mpBootSrc),
    'losing the route empties the headline too');
  t.assert(/id="mp-route-details-link"[\s\S]{0,700}?class="mp-details-link-body"[\s\S]{0,400}?class="mp-details-link-label" data-i18n="panel\.map\.routeDetails"[\s\S]{0,400}?id="mp-route-details-meta"/.test(mpBootSrc),
    'the structure is icon + body(label, headline) + arrow, with data-i18n on the LABEL alone (a reapply must not wipe the headline)');
  t.assert(/\.mp-details-link-body \{[\s\S]{0,220}?flex-direction: column;/.test(stopCss),
    'label and headline stack, so the extra line never widens the row');
  t.assert(/\.mp-details-link-meta \{[\s\S]{0,420}?text-transform: none;[\s\S]{0,420}?text-overflow: ellipsis;/.test(stopCss),
    'the headline reads as data (not uppercase chrome) and truncates instead of pushing the arrow out');
  t.assert(/'panel\.map\.stepsUnit': 'steps',/.test(i18nDict) && /'panel\.map\.stepsUnit': 'pasos',/.test(i18nDict)
    && /'panel\.map\.stepOne': '1 step',/.test(i18nDict) && /'panel\.map\.stepOne': '1 paso',/.test(i18nDict),
    'the step copy exists in EN + ES, singular included');

  // ── 36. The Details strip is the SHARED component ───────────────────
  // User request: `mp-details` (route details + elevation profile) must be
  // shareable — a second surface mounts the IDENTICAL strip. The markup, the
  // stat formatting and the profile painter live in js/route-details.mjs; the
  // panel renders it and drives it through its handle, and supplies only the
  // map-specific half (the pulsing dot on the route, flying to a tapped point).
  console.log('\n36. The Details strip is the SHARED component (js/route-details.mjs)');
  var stripWin = loadMapPanel();
  var rdSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-details.mjs'), 'utf8');
  // One definition, imported — the panel renders/attaches the shared strip and
  // holds no copy of the chart painter.
  t.assert(/from '\/js\/route-details\.mjs'/.test(mpSrc)
    && /buildRouteDetailsHtml as _rdBuildHtml/.test(mpSrc)
    && /attachRouteDetails as _rdAttach/.test(mpSrc),
    'the panel imports the shared strip (builder + attach) instead of owning it');
  t.assert(!/function _buildElevSvg\b/.test(mpSrc) && mpSrc.indexOf('mp-elev-svg') === -1
    && mpSrc.indexOf('mp-elev-tooltip') === -1,
    'and it no longer carries its own chart painter (that SVG exists only in the component)');
  t.assert(rdSrc.indexOf('mp-elev-svg') !== -1 && rdSrc.indexOf('mp-elev-cursor') !== -1,
    'the profile SVG + its cursor are the component\'s');
  t.assert(/_rdPaintElevation\(chartEl/.test(mpSrc),
    'its elevation renderer is a thin adapter over the shared painter');
  // No NEW global: the sanctioned-bridge list is closed (AGENTS §4.6/§8), and
  // `npm run audit:window-namespace:gate-repo` fails on a new `window.X =`.
  t.assert(!/window\.RouteDetails\s*=/.test(rdSrc),
    'the shared strip introduces no window global (ESM-only seam)');
  // Render once to capture the panel's OWN strip markup, then hand the panel the
  // ids that markup carries so the REAL component attaches + paints.
  var stripProps = {
    newRoute: true,
    transportMode: 'walk',
    waypoints: [
      { lat: 40.00, lon: -3.00, name: 'Start', type: 'origin', elev: 400 },
      { lat: 40.20, lon: -3.20, name: 'Finish', type: 'dest', elev: 520 }
    ]
  };
  var probeSlot = createSlotEl();
  stripWin.MapPanel.mount(probeSlot, stripProps);
  var renderedStrip = probeSlot.innerHTML;
  stripWin.MapPanel.unmount();
  ['mp-details', 'mp-details-header', 'mp-details-collapse-btn', 'mp-details-body',
    'mp-preview-stats', 'mp-preview-dist', 'mp-preview-dur', 'mp-preview-elev',
    'mp-preview-desc', 'mp-elevation-chart'].forEach(function (id) {
    t.assert(renderedStrip.indexOf('id="' + id + '"') !== -1,
      'the panel\'s own render carries the shared strip\'s ' + id + ' (one markup definition)');
  });
  t.assert(renderedStrip.indexOf('class="mp-details collapsed"') !== -1,
    'the panel renders the shared strip collapsed by default');
  var stripSlot = createSlotEl();
  stripSlot._els = stripIdElements(renderedStrip);
  stripWin.MapPanel.mount(stripSlot, stripProps);
  // …and the profile is painted by the shared painter, from the waypoint
  // elevations (no ORS route in this harness).
  await flushMap();
  t.assert(/mp-elev-svg/.test(stripSlot._els['#mp-elevation-chart'].innerHTML),
    'the panel paints the profile through the shared painter');
  t.assert(stripSlot._els['#mp-preview-dist'].textContent !== '--'
    && /km|m$/.test(stripSlot._els['#mp-preview-dist'].textContent),
    'the cells are painted through the shared formatter (got '
      + stripSlot._els['#mp-preview-dist'].textContent + ')');
  t.assert(/^\+~?[\d.,]+ m$/.test(stripSlot._els['#mp-preview-elev'].textContent),
    'the ascent cell reads as a signed elevation (got '
      + stripSlot._els['#mp-preview-elev'].textContent + ')');
  // The disclosure is the COMPONENT's (the panel no longer binds the header).
  t.assert(stripSlot._els['#mp-details'].classList.contains('collapsed'),
    'precondition: the strip starts collapsed');
  stripSlot._els['#mp-details-header'].fire('click');
  t.assert(!stripSlot._els['#mp-details'].classList.contains('collapsed'),
    'clicking the header expands the strip (the component\'s own disclosure)');
  t.equal(stripSlot._els['#mp-details-collapse-btn'].getAttribute('aria-expanded'), 'true',
    'and the shared disclosure keeps aria-expanded in sync');
  stripWin.MapPanel.unmount();
  t.assert(stripSlot._els['#mp-details-header']._listeners.click === undefined
    || stripSlot._els['#mp-details-header']._listeners.click.length === 0,
    'unmount releases the strip\'s listeners (no leak into the next mount)');

  console.log('\n37. "Update & plan trip" leaves WITH the route — and one route measures one area');

  // ── (a) The create-trip handoff carries the route ────────────────────
  // User report: pressing "Update & plan trip" saved the route, flipped the
  // shell into the designer, and the route was NOT loaded there. The retired
  // handler called globalStartFreshTrip(), which only mounts the designer — the
  // route has to be handed over as a mount prop (the shape the Saved Routes
  // "Plan Trip" path already proved).
  var planStore = { routes: [] };
  var planDone = { closed: 0, modes: [], gate: 0, mounts: [] };
  var planWin = loadMapPanel({
    SavedRoutesPanel: {
      getRoutes: function () { return planStore.routes; },
      // The real saveRoute returns the STORED ROUTE (the panel adopts it as
      // its baseline), so the stub has to hand back an object, not an id.
      saveRoute: function (r) {
        var stored = Object.assign({ id: 'r-plan', name: 'Ridge loop' }, r);
        planStore.routes = [stored];
        return stored;
      },
      updateRouteCacheInfo: function () {}
    },
    globalRightInspector: { close: function () { planDone.closed++; } },
    globalShellMode: { set: function (m) { planDone.modes.push(m); } },
    globalMountTripDesignerView: function (canvas, props) { planDone.mounts.push(props || {}); },
    globalConfirmTripCreation: function (fn) { planDone.gate++; fn(); },
    globalShowToast: function () {},
    __elsById: { 'shell-canvas': { id: 'shell-canvas' } }
  });
  var planSlot = createTabSlotEl();
  planWin.MapPanel.mount(planSlot, {
    routeId: 'r-plan',
    routeName: 'Ridge loop',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start' },
      { lat: 40.05, lon: -3.05, name: 'End' }
    ]
  });
  var planBtn = planSlot._els['#mp-save-plan-btn'];
  t.assert(!!planBtn, 'edit mode ships the secondary "Update & plan trip" CTA');
  planBtn.fire('click');
  t.equal(planDone.gate, 1, 'it asks the shared create-trip gate first (an active trip is never silently dropped)');
  t.equal(planDone.closed, 1, '...then leaves the inspector overlay, so the mode flip is visible');
  t.equal(planDone.modes[0], 'designing', '...flips the shell into the designer');
  await new Promise(function (resolve) { setTimeout(resolve, 120); });
  t.equal(planDone.mounts.length, 1, '...and mounts the designer once the mode flip has landed');
  t.assert(planDone.mounts[0] && planDone.mounts[0].route
    && planDone.mounts[0].route.id === 'r-plan'
    && planDone.mounts[0].route.waypoints.length === 2,
    '...WITH the saved route as a mount prop (the bug: the designer opened with nothing to load)');

  // ── (b) One route, one area ──────────────────────────────────────────
  // User report: the Map view's More → Download map said "💾 Cached (partial)"
  // for a route the Saved Routes CTA called "💾 Cached". Both read the REAL tile
  // cache, so the disagreement was the AREA they measured: the panel measured
  // its live geometry while Saved Routes measured the record's. A saved route
  // whose stops have not changed now measures the record's area — one tile set,
  // one answer.
  var recFeature = (function () {
    var coords = [];
    for (var i = 0; i <= 6; i++) coords.push([-3.0 - i * 0.01, 40.0 + i * 0.01]);
    return { geometry: { coordinates: coords }, properties: { segments: [{ steps: [] }] } };
  })();
  var areaRec = {
    id: 'r-area', name: 'Bowed loop',
    waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 40.06, lon: -3.06 }],
    routeFeature: recFeature,
    mapCachedAt: 1700000000000
  };
  var areaCapture = null;
  function makeAreaWin() {
    areaCapture = null;
    return loadMapPanel({
      SavedRoutesPanel: { getRoutes: function () { return [areaRec]; } },
      OfflineMapAction: {
        attach: function (opts) {
          areaCapture = opts;
          return { refresh: function () {}, toggle: function () {}, download: function () {},
            deleteCached: function () {}, state: function () { return 'missing'; } };
        }
      },
      globalShowToast: function () {}
    });
  }
  var areaSlotA = createTabSlotEl();
  makeAreaWin().MapPanel.mount(areaSlotA, {
    routeId: 'r-area',
    waypoints: areaRec.waypoints.slice()
  });
  t.assert(!!areaCapture && typeof areaCapture.getTarget === 'function',
    'the offline item is bound to the shared controller');
  var areaTargetA = areaCapture.getTarget();
  t.assert(areaTargetA && areaTargetA.feature === areaRec.routeFeature,
    'with the saved stops unchanged the item measures the RECORD\u2019s geometry (the Saved Routes tile set)');

  var areaSlotB = createTabSlotEl();
  makeAreaWin().MapPanel.mount(areaSlotB, {
    routeId: 'r-area',
    waypoints: [
      { lat: 40.0, lon: -3.0 }, { lat: 40.03, lon: -3.03 }, { lat: 40.06, lon: -3.06 }
    ]
  });
  var areaTargetB = areaCapture.getTarget();
  t.equal(areaTargetB.waypoints.length, 3,
    'an unsaved stop change is read as the panel\u2019s own draft (the area really did change)');
  t.assert(areaTargetB.feature !== areaRec.routeFeature,
    '...so the saved route\u2019s geometry is not reused for stops the user has since edited');
  t.assert(/function _savedRouteRecord\(\)/.test(mpSrc)
    && /function _stopSignature\(list\)/.test(mpSrc)
    && /_stopSignature\(rec\.waypoints\)/.test(dlSrc),
    'the record lookup and the stop comparison live in ONE named seam each');

  // ── (c) The details link sits at the BOTTOM of the column ────────────
  // The window only has to span the footer's own markup; it is generous because
  // the section carries its design comments inline and a longer note must not
  // read as a reordering.
  var footSeg = mpBootSrc.slice(mpBootSrc.indexOf('<div class="mp-sidebar-footer"'),
    mpBootSrc.indexOf('<div class="mp-sidebar-footer"') + 5000);
  t.assert(footSeg.indexOf('id="mp-route-details-link"') !== -1
    && footSeg.indexOf('id="mp-route-details-link"') < footSeg.indexOf('mp-calc-route-wrap')
    && footSeg.indexOf('id="mp-route-details-link"') < footSeg.indexOf('mp-actions-pin'),
    'the details link is the footer\u2019s first row: below the lists, above the tool + commit CTAs');

  // ── 38. The condensed card expands as a READ-ONLY viewer ────────────
  // User request: in the right panel the condensed card is a PREVIEW, so
  // pressing the thumbnail OR the "Open Full Map Canvas" CTA must open the map
  // read-only. Three affordances reach the canvas (the CTA, a press inside the
  // thumbnail, and the sheet's own ⛶ button via the wrapper's class change) and
  // all three route through ONE viewer transition, so no path can open an
  // editing canvas.
  console.log('\n38. The condensed card expands as a READ-ONLY viewer');

  t.assert(/function _viewerOnExpand\(\) \{\n\s*if \(_panelState\.view === 'full'\) return;[\s\S]{0,900}?if \(_newRouteMode \|\| _editRouteId \|\| _routeLoadFromProps \|\| _hasUnsavedChanges\(\)\) return;\n\s*_readOnlyMode = true;/.test(mpSrc),
    'expanding a condensed card flips the panel into read-only mode — unless the session has something to edit');
  // The flag is read at RENDER time (the root class, the sidebar gate,
  // `map-readonly` on the host), so it must be set before the view switch.
  t.assert(/function _expandCondensedCard\(\) \{\n\s*if \(!_slotEl \|\| _panelState\.view === 'full'\) return;\n\s*_viewerOnExpand\(\);/.test(mpSrc),
    'the viewer flag lands BEFORE the full render (every reader reads it then)');
  t.assert(/if \(isNowFullscreen && _panelState\.view !== 'full'\) \{[\s\S]{0,400}?_viewerOnExpand\(\);/.test(mpSrc),
    'the sheet\u2019s own \u26f6 expand button takes the SAME viewer transition (one rule, no second listener)');
  t.assert(/_onAll\(slotEl, '#mp-open-full-btn', function \(\) \{\n\s*_expandCondensedCard\(\);/.test(mpSrc),
    '...and so does the card\u2019s CTA (the keyboard path \u2014 a press on inert pixels is not focusable)');
  t.assert(/condCard\.addEventListener\('click', function \(ev\) \{[\s\S]{0,1600}?_expandCondensedCard\(\);/.test(mpSrc)
    && /condPreview\.getBoundingClientRect \? condPreview\.getBoundingClientRect/.test(mpSrc),
    'a press inside the thumbnail expands too, and only inside the preview\u2019s own box');
  // A read-only card is the one case where the thumbnail is LIVE (pointer-events
  // auto), so a pan over it ends in a click as well; the pointer travel is what
  // separates a tap from a drag.
  t.assert(/condCard\.addEventListener\('pointerdown', function \(ev\) \{[\s\S]{0,700}?if \(moved\) return;/.test(mpSrc),
    'a press that TRAVELLED is a map drag, not an expansion');
  t.assert(mpCss.indexOf('mp-readonly-mode.mp-full .mp-open-full-btn') !== -1
    && !/\n\.mp-readonly-mode \.mp-open-full-btn\s*[,{]/.test(mpCss),
    'the read-only CTA hide is scoped to the FULL canvas (a condensed card keeps its way back)');
  t.assert(mpBootSrc.indexOf('mp-viewonly" data-i18n="panel.map.viewOnly"') !== -1
    && mpCss.indexOf('.mp-viewonly {') !== -1
    && mpCss.indexOf(".mp-header-title::after") === -1,
    'the read-only marker is a translated ELEMENT, not a CSS ::after string');
  t.assert(i18nDict.indexOf("'panel.map.viewOnly': '\u00b7 VIEW ONLY'") !== -1
    && i18nDict.indexOf("'panel.map.viewOnly': '\u00b7 SOLO LECTURA'") !== -1,
    '...and it ships in EN + ES');

  // Drive the REAL handlers: a slot whose condensed card and preview accept
  // listeners and report a laid-out box, so the press path is exercised rather
  // than read out of the source. With no rail sheet the expand switches in
  // place, which is also the case the old handler silently ignored.
  function createPressableCondensedSlot(sheetWrapper) {
    function makeEl(rect) {
      var classes = {};
      var listeners = {};
      var el = {
        style: {}, hidden: false, disabled: false, isConnected: true,
        classList: {
          add: function (c) { classes[c] = true; },
          remove: function (c) { delete classes[c]; },
          contains: function (c) { return !!classes[c]; },
          toggle: function (c, force) {
            var on = force === undefined ? !classes[c] : !!force;
            if (on) classes[c] = true; else delete classes[c];
            return on;
          },
        },
        getBoundingClientRect: function () { return rect; },
        addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: function (t, fn) {
          var l = listeners[t] || [];
          var i = l.indexOf(fn);
          if (i >= 0) l.splice(i, 1);
        },
        fire: function (t, ev) {
          var l = listeners[t] || [];
          for (var i = 0; i < l.length; i++) l[i].call(el, ev || {});
        },
        focus: function () {}, scrollIntoView: function () {},
        setAttribute: function () {}, getAttribute: function () { return null; },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; },
      };
      return el;
    }
    // The preview sits INSIDE the card, so a press on the card's hero area is
    // outside it — exactly the distinction the handler makes.
    var CARD = { left: 0, top: 0, right: 320, bottom: 420, width: 320, height: 420 };
    var PREVIEW = { left: 12, top: 120, right: 308, bottom: 300, width: 296, height: 180 };
    var els = {};
    var slot = {
      _innerHTML: '',
      isConnected: true,
      get innerHTML() { return this._innerHTML; },
      // Fresh nodes per render, like the real DOM: a listener from the previous
      // view must not answer for the new one.
      set innerHTML(v) { this._innerHTML = String(v); els = {}; },
      closest: function (sel) {
        return (sheetWrapper && sel === '.rail-sheet-wrapper') ? sheetWrapper : null;
      },
      querySelector: function (sel) {
        if (sel !== '.mp-condensed' && sel !== '#map-inline-container' && sel !== '#mp-open-full-btn') return null;
        if (!els[sel]) els[sel] = makeEl(sel === '#map-inline-container' ? PREVIEW : CARD);
        return els[sel];
      },
      querySelectorAll: function (sel) {
        if (sel === '#mp-open-full-btn') {
          var el = this.querySelector(sel);
          return el ? [el] : [];
        }
        return [];
      },
    };
    return {
      slot: slot,
      card: function () { return slot.querySelector('.mp-condensed'); },
      cta: function () { return slot.querySelector('#mp-open-full-btn'); },
      isCondensed: function () { return slot._innerHTML.indexOf('mp-condensed') !== -1; },
      isViewer: function () {
        return slot._innerHTML.indexOf('mp-full') !== -1
          && slot._innerHTML.indexOf('mp-readonly-mode') !== -1
          && slot._innerHTML.indexOf('map-readonly') !== -1;
      },
    };
  }

  var pressWin = loadMapPanel();
  var press = createPressableCondensedSlot();
  pressWin.MapPanel.mount(press.slot, { lat: 40.0, lon: -3.0, name: 'Madrid' });
  t.assert(press.isCondensed(), 'an ordinary mount lands on the condensed card');
  t.equal((press.slot._innerHTML.match(/class="mp-condensed/g) || []).length, 1,
    'the card has ONE .mp-condensed root (a nested pair doubled its padding + gap)');

  // A press on the hero (inside the card, outside the preview) stays put.
  press.card().fire('click', { clientX: 40, clientY: 40 });
  t.assert(press.isCondensed(), 'a press OUTSIDE the preview does not expand the card');

  // A drag over the preview is a map pan, not an expansion.
  press.card().fire('pointerdown', { clientX: 150, clientY: 180 });
  press.card().fire('click', { clientX: 250, clientY: 182 });
  t.assert(press.isCondensed(), 'a press that MOVED (a pan) does not expand the card');

  // A press inside the preview expands — read-only.
  press.card().fire('pointerdown', { clientX: 150, clientY: 180 });
  press.card().fire('click', { clientX: 152, clientY: 181 });
  t.assert(press.isViewer(), 'a press INSIDE the preview opens the FULL canvas in read-only mode');
  t.assert(!press.isCondensed(), '...and the condensed card is gone');
  t.assert(press.slot._innerHTML.indexOf('mp-viewonly"') !== -1,
    '...with the viewer marker in the header');
  pressWin.MapPanel.unmount();

  // The CTA is the keyboard path and takes the same transition (a synthetic
  // click with no preceding press, exactly what Enter on the button sends).
  var ctaPress = createPressableCondensedSlot();
  pressWin.MapPanel.mount(ctaPress.slot, { lat: 40.0, lon: -3.0, name: 'Madrid' });
  ctaPress.cta().fire('click', {});
  t.assert(ctaPress.isViewer(), 'the CTA opens the same read-only canvas');
  pressWin.MapPanel.unmount();

  // ── A session with something to EDIT keeps its canvas ──────────────
  // The sheet's ⛶ button does not only expand the condensed card — it COLLAPSES
  // an editor to the inspector slot, which is how an edit drill-in reaches the
  // condensed view in the first place. Re-expanding it must hand the user their
  // route back (editing kit, commit CTA, leave guard), not convert the editor
  // into a viewer. Driven through the real observer, because the wrapper's class
  // transition IS the trigger.
  var moCb = null;
  var sheetWin = loadMapPanel({
    MutationObserver: function (cb) {
      moCb = cb;
      return { observe: function () {}, disconnect: function () {} };
    },
  });
  var sheetOn = { fullscreen: true };
  var sheetWrapper = {
    classList: {
      contains: function (n) { return !!sheetOn[n]; },
      add: function (n) { sheetOn[n] = true; },
      remove: function (n) { delete sheetOn[n]; },
    },
    addEventListener: function () {}, removeEventListener: function () {},
  };
  var editPress = createPressableCondensedSlot(sheetWrapper);
  sheetWin.MapPanel.mount(editPress.slot, {
    routeId: 'r-77', routeName: 'Ridge loop', transportMode: 'walk',
    waypoints: [{ lat: 40.0, lon: -3.0, name: 'Trailhead' }, { lat: 41.0, lon: -4.0, name: 'Camp' }],
  });
  t.assert(editPress.slot._innerHTML.indexOf('mp-readonly-mode') === -1
    && editPress.slot._innerHTML.indexOf('map-readonly') === -1,
    'an editable route drill-in opens an EDITABLE canvas (no viewer marker)');
  // Collapse to the inspector slot (the sheet's ⛶), then expand again.
  delete sheetOn.fullscreen;
  moCb([{ attributeName: 'class' }]);
  t.assert(editPress.isCondensed(), 'collapsing the editor lands on the condensed card');
  sheetOn.fullscreen = true;
  moCb([{ attributeName: 'class' }]);
  t.assert(!editPress.isCondensed(), '...and the sheet expands again');
  t.assert(editPress.slot._innerHTML.indexOf('mp-readonly-mode') === -1
    && editPress.slot._innerHTML.indexOf('map-readonly') === -1
    && editPress.slot._innerHTML.indexOf('mp-viewonly"') === -1,
    '...giving the EDITOR back, not a read-only viewer (the route is still saveable)');
  t.assert(editPress.slot._innerHTML.indexOf('mp-actions-pin') !== -1,
    '...with the editing kit (the commit CTA) still on the canvas');
  sheetWin.MapPanel.unmount();

  // A read-only mount whose preview is ALREADY a viewer card (no waypoints) can
  // still expand: the hide rule must not take the CTA off the only card that
  // has one.
  var roPress = createPressableCondensedSlot();
  pressWin.MapPanel.mount(roPress.slot, { lat: 40.0, lon: -3.0, name: 'Saved Place', readOnly: true });
  t.assert(roPress.isCondensed() && roPress.slot._innerHTML.indexOf('mp-readonly-mode') !== -1,
    'a single-location read-only viewer mounts as a read-only condensed card');
  t.assert(roPress.slot._innerHTML.indexOf('mp-open-full-btn') !== -1,
    '...and keeps its CTA (the hide rule is scoped to the full canvas)');
  roPress.cta().fire('click', {});
  t.assert(roPress.isViewer(), 'a read-only card expands into the read-only canvas');
  pressWin.MapPanel.unmount();

  // ── 39. A read-only ROUTE viewer READS — it does not edit ───────────
  // User report on the condensed card's expanded canvas: the ⋮ menu "should
  // work", the tile pill "should be tappable", the Details & Elevation header
  // "should work (toggle/expand)" and the Stops tab "should work and should
  // show the STOPS" — while ADD POI / ADD WAYPOINT and 🚀 Create Trip from
  // Route "should be hidden". One rule answers all of them: a viewer gets the
  // READING half of the toolbar and of the sidebar and none of the writing
  // half, so the editing entries are withheld in the MARKUP (not merely hidden
  // by CSS) and the reader controls are wired BEFORE the read-only early
  // return.
  console.log('\n39. A read-only route viewer reads — and does not edit');
  var viewerWin = loadMapPanel({ globalIsUserDeveloper: function () { return true; } });
  var viewerSlot = createSlotEl();
  viewerSlot.closest = function () { return fullWrapper; };
  viewerWin.MapPanel.mount(viewerSlot, {
    readOnly: true, routeId: 'r9', routeName: 'Lakes loop',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'Lake camp', type: 'waypt' },
      { lat: 40.4, lon: -3.4, name: 'Roadhead', type: 'dest' }
    ]
  });
  var viewerHtml = viewerSlot._innerHTML;
  t.assert(viewerHtml.indexOf('mp-readonly-route-mode') !== -1,
    'a read-only mount handed a route is the route-preview variant (it keeps its sidebar + toolbar)');

  // The toolbar half a viewer KEEPS is the reader half.
  t.assert(viewerHtml.indexOf('id="mp-tile-popover"') !== -1
    && viewerHtml.indexOf('id="mp-more-popover"') !== -1,
    'a route viewer keeps the basemap picker and the ⋮ menu in the header');
  t.assert(viewerHtml.indexOf('mp-pill--static') !== -1
    && viewerHtml.indexOf('id="mp-activity-popover"') === -1,
    '...and the activity pill is a LABEL, not a control (no popover renders)');
  // The pill's OWN slice: from its id to the next header control, so the
  // assertions below cannot accidentally read the tile pill's own ▾.
  var pillStart = viewerHtml.indexOf('id="mp-activity-pill"');
  var activityPill = viewerHtml.slice(pillStart, viewerHtml.indexOf('id="mp-more-wrap"', pillStart));
  t.assert(activityPill.indexOf('\u25be') === -1 && activityPill.indexOf('aria-haspopup') === -1,
    '...and it drops the ▾ arrow + aria-haspopup that promised a menu it never had');

  // The ⋮ menu keeps the reader actions and drops the DEV tooling and the
  // plan-trip handoff (map view is view-only).
  t.assert(viewerHtml.indexOf('data-action="plan-trip"') === -1
    && viewerHtml.indexOf('panel.map.planTripFromRoute') === -1,
    'the ⋮ menu does not offer Plan a trip in map view');
  t.assert(viewerHtml.indexOf('data-action="gps-trail"') === -1
    && viewerHtml.indexOf('data-action="gps-trail-clear"') === -1,
    '...while the DEV GPS-trail tooling stays out of a viewer\u2019s menu');
  // Import REPLACES the route, so it is an editing entry: a viewer must not be
  // offered it (its confirm handler assigns _panelState.waypoints outright).
  t.assert(viewerHtml.indexOf('data-action="import-route"') === -1,
    'no Import item in a viewer (importing would overwrite the route it is showing)');
  // Download map left the reader's menu too (user request): it is a WRITE
  // (tiles stored + the route's tile hint recorded), and the saved route this
  // viewer is reading has that control on the Saved Routes detail already.
  t.assert(viewerHtml.indexOf('data-action="download-map"') === -1
    && viewerHtml.indexOf('id="mp-more-dlmap"') === -1,
    'no Download map item in a viewer (warming an area writes to the route record)');
  t.assert(viewerHtml.indexOf('data-action="export-route"') !== -1
    && viewerHtml.indexOf('data-action="google-maps"') !== -1,
    '...while Export and the open-elsewhere links stay');

  // Nothing that WRITES to the route is rendered at all.
  t.assert(viewerHtml.indexOf('mp-add-poi-wrap') === -1
    && viewerHtml.indexOf('mp-add-route-stop-wrap') === -1,
    'no ADD POI / ADD WAYPOINT button exists in a viewer');
  t.assert(viewerHtml.indexOf('mp-create-trip-btn') === -1
    && viewerHtml.indexOf('mp-calc-route-wrap') === -1,
    'no 🚀 Create Trip from Route / Calculate Route CTA exists in a viewer');

  // The Stops tab LISTS the route the viewer was handed.
  var viewerStops = viewerSlot.querySelector('#mp-route-stops');
  t.assert(!!viewerStops && viewerStops._innerHTML.indexOf('Trailhead') !== -1
    && viewerStops._innerHTML.indexOf('Lake camp') !== -1
    && viewerStops._innerHTML.indexOf('Roadhead') !== -1,
    'the viewer\u2019s Stops list renders the route\u2019s stops (it used to render nothing at all)');
  t.assert(!!viewerStops && viewerStops._innerHTML.indexOf('mp-stop-actions') === -1
    && viewerStops._innerHTML.indexOf('mp-edit-btn') === -1
    && viewerStops._innerHTML.indexOf('mp-delete-btn') === -1,
    '...and carries no row edit actions (rows may be tappable to highlight/zoom)');
  viewerWin.MapPanel.unmount();

  // A viewer handed NO route id has nothing to hand over, so the one item
  // keyed on that id must not appear.
  var placeWin = loadMapPanel();
  var placeSlot = createSlotEl();
  placeSlot.closest = function () { return fullWrapper; };
  placeWin.MapPanel.mount(placeSlot, { readOnly: true, waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
    { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
  ] });
  t.assert(placeSlot._innerHTML.indexOf('mp-readonly-route-mode') !== -1
    && placeSlot._innerHTML.indexOf('data-action="plan-trip"') === -1,
    'a viewer mounted without a routeId offers no Plan-a-trip handoff (nothing to hand over)');
  placeWin.MapPanel.unmount();

  // ...and an EDITABLE mount of the same route keeps every writing entry: the
  // reader branch owns the flag, and it must not leak past it.
  var afterWin = loadMapPanel();
  var afterSlot = createSlotEl();
  afterSlot.closest = function () { return fullWrapper; };
  afterWin.MapPanel.mount(afterSlot, { routeId: 'r9', routeName: 'Lakes loop',
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.4, lon: -3.4, name: 'Roadhead', type: 'dest' }
    ] });
  t.assert(afterSlot._innerHTML.indexOf('data-action="plan-trip"') === -1
    && afterSlot._innerHTML.indexOf('mp-create-trip-btn') !== -1
    && afterSlot._innerHTML.indexOf('mp-add-poi-wrap') !== -1,
    'an EDITABLE mount of the same route keeps its full editing surface (the viewer branch owns the flag)');
  afterWin.MapPanel.unmount();

  // The reader controls are wired ONCE, from the block that runs for BOTH
  // modes: that is what makes them live in a viewer while keeping one code
  // path (an editor-only second call is exactly the drift this guards).
  var readBlock = mpSrc.indexOf('// ── The READ surface — wired for BOTH modes');
  var viewerReturn = mpSrc.indexOf('// Simple viewer mounts deliberately expose no');
  t.assert(readBlock !== -1 && viewerReturn > readBlock,
    'the shared READ-surface wiring sits BEFORE the read-only early return');
  var readShared = mpSrc.slice(readBlock, viewerReturn);
  ['_wireTilePopover(slotEl);', '_wireMorePopover(slotEl);', '_wireSidebarTabs(slotEl);', '_attachDetailsStrip(slotEl);']
    .forEach(function (call) {
      t.assert(readShared.indexOf(call) !== -1 && mpSrc.split(call).length === 2,
        call + ' is invoked exactly once, from the shared block (so a viewer can reach it)');
    });
  t.assert(/case 'plan-trip':\n\s*if \(_viewerRouteId\) _planTripWithRoute\(_viewerRouteId\);/.test(mpSrc),
    'the ⋮ Plan-a-trip action delegates to the SAME designer handoff Saved Routes runs');

  // ── 39b. A viewer's sidebar is FOLDED — not gone ────────────────────
  // User request: "if Mapview Viewer only are showing the map in a column
  // because to the right we should show the sidebar. can we make the sidebar
  // collapsed but the user can also expand it? we should show the available
  // POIs. if route is not loaded we do not show Stops". Three facts, and each
  // one is a different bug from the other two:
  //
  //   1. a bare viewer (Favourites/Discovery, a location preview) had NO
  //      sidebar at all — its map drew places it then refused to enumerate. It
  //      now opens folded to its 45px rail, which the grip expands on demand;
  //   2. that sidebar's POIs tab was permanently EMPTY (a read-only mount only
  //      ever filled the Stops list), so the places it did hold were invisible;
  //   3. the Stops tab is a ROUTE's list — with no route there are no stops, so
  //      the tab (and the lone-tab strip around it) is not rendered.
  console.log('\n39b. A viewer\u2019s sidebar is folded — and its POIs are listed');
  var VIEWER_PLACES = [
    { lat: 40.02, lon: -3.02, name: 'Rio mirador', pointType: 'water' },
    { lat: 40.03, lon: -3.03, name: 'Casa rural', pointType: 'shelter' }
  ];
  var viewerFx = makeSidebarWindow({}, { readOnly: true, name: 'Saved Place', waypoints: VIEWER_PLACES });
  var viewerHtml = String(viewerFx.slot.innerHTML);

  // (1) Folded by default, and the rail's grip is what unfolds it.
  t.assert(/class="mp-body td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--collapsed mp-body--collapsed"/.test(viewerHtml),
    'a viewer opens with the sidebar FOLDED to its rail (the map gets the width)');
  t.assert(/mp-sidebar-toggle"[^>]*aria-expanded="false"[^>]*aria-label="Expand sidebar"/.test(viewerHtml),
    '...with the grip already pointing the way out');
  t.assert(viewerHtml.indexOf('id="mp-sidebar"') !== -1,
    '...and the column itself still rendered (the CSS keeps it visible in every viewer)');
  var viewerToggle = viewerFx.slot._els['#mp-sidebar-toggle'];
  t.assert(!!viewerToggle,
    'a viewer mounts with the fold wired (the grip is wired for BOTH modes, like the tabs)');
  // …and that wiring lives ABOVE the viewer return: below it, a viewer's grip
  // was a dead control on a rail that opens folded.
  var foldWiring = mpSrc.indexOf("sidebarToggle.addEventListener('click'");
  t.assert(foldWiring !== -1 && foldWiring < viewerReturn,
    '...from the shared READ-surface block (a folded rail whose grip is dead cannot be expanded)');
  viewerToggle.fire('click');
  // The body node is resolved AFTER the press that asks for it (the stub layer
  // is lazy — same reason the editor group below reads it last).
  var viewerBody = viewerFx.slot._els['.mp-body'];
  t.equal(viewerBody.classList.contains('mp-body--collapsed'), false,
    'the grip EXPANDS the folded rail on demand (the POIs stay reachable)');
  t.equal(viewerToggle.getAttribute('aria-expanded'), 'true',
    '...flipping the disclosure to expanded');
  t.assert(viewerFx.storage.sets.length === 1
    && viewerFx.storage.sets[0][0] === 'td_map_sidebar_collapsed'
    && viewerFx.storage.sets[0][1] === false,
    '...and remembering the expansion (the mode only picks the STARTING point)');
  // The stored choice still beats the mode default, in both directions.
  var viewerStoredOpen = makeSidebarWindow({ td_map_sidebar_collapsed: false }, { readOnly: true });
  t.assert(String(viewerStoredOpen.slot.innerHTML).indexOf('mp-body--collapsed') === -1,
    'a stored EXPANSION keeps a viewer open (the default never overrides a real choice)');
  var viewerStoredShut = makeSidebarWindow({ td_map_sidebar_collapsed: true }, { newRoute: true, waypoints: [] });
  t.assert(/class="mp-body td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--collapsed mp-body--collapsed"/.test(String(viewerStoredShut.slot.innerHTML)),
    '...and a stored collapse still folds an editor');

  // (2) The Stops tab is the ROUTE's list: no route, no Stops — and with one
  //     list left the strip itself is chrome that says nothing.
  t.assert(viewerHtml.indexOf('id="mp-tab-stops"') === -1
    && viewerHtml.indexOf('id="mp-tabpanel-stops"') === -1,
    'a viewer with no route renders NO Stops tab and no Stops panel');
  t.assert(viewerHtml.indexOf('id="mp-tab-pois"') === -1
    && viewerHtml.indexOf('id="mp-pois-count"') === -1,
    '...and no lone tab (or count chip) either — the strip is gone');
  t.assert(/id="mp-tabpanel-pois" role="region" aria-label="POIs">/.test(viewerHtml)
    && !/id="mp-tabpanel-pois"[^>]* hidden/.test(viewerHtml),
    '...so the POIs panel stands alone, as a region rather than a tabpanel, visible');
  // A remembered STOPS tab must not hide the only list there is.
  var viewerStopsTab = makeSidebarWindow({ td_map_sidebar_tab: 'stops' }, { readOnly: true, waypoints: VIEWER_PLACES });
  t.assert(!/id="mp-tabpanel-pois"[^>]* hidden/.test(String(viewerStopsTab.slot.innerHTML)),
    'a remembered Stops tab does not hide the only list a route-less viewer has');

  // (3) The POIs tab is FILLED in a viewer — the places its map is drawing.
  // The list node is handed out lazily (the harness creates a stub per
  // SELECTOR QUERIED), so an unrendered list is an absent stub — read it through
  // a guard and let the assertion carry the failure instead of a crash.
  var viewerPois = viewerFx.slot._els['#mp-poi-list'];
  var viewerPoisHtml = viewerPois ? viewerPois.innerHTML : '';
  t.assert(viewerPoisHtml.indexOf('Rio mirador') !== -1
    && viewerPoisHtml.indexOf('Casa rural') !== -1,
    'the viewer\u2019s POIs tab LISTS the places on its map (it used to sit empty)');
  // A viewer row is a DOOR to its pin (user request 2026-11-27: "tapping this
  // should center the map into that selected POI"), so it carries the same
  // role/tab keys plus the coordinate pair the press needs — and still none of
  // the editor's controls: no rename/delete, no POI-library ids.
  t.assert(viewerPoisHtml.indexOf('role="button"') !== -1
    && viewerPoisHtml.indexOf('tabindex="0"') !== -1
    && viewerPoisHtml.indexOf('data-poi-lat=') !== -1
    && viewerPoisHtml.indexOf('data-poi-lon=') !== -1,
    '...as read-only DOORS: role + tabindex + the coordinates the press flies to');
  t.assert(viewerPoisHtml.indexOf('mp-poi-rename-btn') === -1
    && viewerPoisHtml.indexOf('mp-poi-delete-btn') === -1
    && viewerPoisHtml.indexOf('data-poi-id') === -1,
    '...and still no \u270e/\ud83d\uddd1 actions and no POI-library ids');
  t.equal(!!viewerPois && viewerPois.classList.contains('mp-list-empty'), false,
    '...so the list is no longer marked empty');
  t.assert(viewerHtml.indexOf('id="mp-poi-search"') === -1,
    '...and no search box (a viewer holds no library to narrow)');
  // A bare viewer with nothing to list says so — in its own words, since it has
  // no \u22ee menu to send the user to (the editor's copy does).
  var emptyViewerFx = makeSidebarWindow({}, { readOnly: true, waypoints: [] });
  var emptyViewerPois = emptyViewerFx.slot._els['#mp-poi-list'];
  var emptyViewerHtml = emptyViewerPois ? emptyViewerPois.innerHTML : '';
  t.assert(/panel\.map\.noPoisViewerDesc/.test(emptyViewerHtml)
    && emptyViewerHtml.indexOf('mp-empty') !== -1,
    'an empty viewer names what it is instead of pointing at controls it does not have');

  // (3a) A mount that BECOMES a viewer keeps the POI library it attached while
  // editable (the condensed card's CTA / the sheet's expand flips
  // `_readOnlyMode`), and `_renderPoiMarkers` keeps drawing those pins. The list
  // must name them: it read only the waypoints and the caller's places, so the
  // sidebar said the map had no places while a water cache stood on it (user
  // report 2026-11-27). The harness always reports a fullscreen wrapper, so a
  // condensed→full transition cannot be driven here; the contract is locked at
  // the source instead — library rows, filtered EXACTLY like the pins.
  t.assert(/var storedPois = _poisVisible \? \(_panelState\.pois \|\| \[\]\) : \[\];/.test(mpSrc),
    'the read-only POI list reads the library a converted mount still holds');
  t.assert(/storedPois\[sp\][\s\S]{0,700}?_isPoiTypeHidden\(spPoi\)[\s\S]{0,200}?_poiNameMatches\(spPoi\.name\)[\s\S]{0,200}?_poiPassesNearRoute\(spPoi\)/.test(mpSrc),
    '...through the pins\u2019 own filters (markers switch, hidden type, name search)');

  // (3b) The panels a viewer opens now hold TWO live controls inside it — the
  //      "Map markers" switch and the explainer's way back — and both used to be
  //      wired below the viewer return, i.e. dead exactly where the preference
  //      they APPLY (a remembered OFF) was ignored: a viewer with the markers
  //      switched off drew them anyway.
  var markersOffFx = makeSidebarWindow({ td_map_pois_visible: false },
    { readOnly: true, waypoints: VIEWER_PLACES });
  var markersOffHtml = String(markersOffFx.slot.innerHTML);
  t.assert(/class="mp-toggle-pois" id="mp-toggle-pois" role="switch" aria-checked="false" aria-pressed="false">[\s\S]{0,400}?<span class="mp-toggle-state" data-poi-toggle-state data-i18n="panel\.map\.hidden">Hidden<\/span><\/button>/.test(markersOffHtml),
    'a stored markers-OFF is applied in a viewer too (the switch paints OFF)');
  var markersOffList = markersOffFx.slot._els['#mp-poi-list'];
  t.equal(markersOffList ? markersOffList.style.display : null, 'none',
    '...the POI list goes with it, so the pins and the rows stay one state');
  var markersOffNote = markersOffFx.slot._els['#mp-poi-hidden-note'];
  t.equal(markersOffNote ? markersOffNote.hidden : null, false,
    '...and the explainer stands in the list\u2019s place (it renders in a viewer)');
  var markersOffToggle = markersOffFx.slot._els['#mp-toggle-pois'];
  t.assert(!!markersOffToggle, 'the viewer\u2019s markers switch is wired (not a dead widget)');
  var pressEvent = { stopPropagation: function () {}, preventDefault: function () {} };
  markersOffToggle.fire('click', pressEvent);
  t.equal(markersOffToggle.getAttribute('aria-pressed'), 'true',
    '...so the user can turn the markers back on from the sidebar');
  t.equal(markersOffList.style.display, '', '...bringing the rows back with them');
  // The explainer's own way back, on the same applier.
  var wayBackFx = makeSidebarWindow({ td_map_pois_visible: false },
    { readOnly: true, waypoints: VIEWER_PLACES });
  var wayBackList = wayBackFx.slot._els['#mp-poi-list'];
  t.equal(wayBackList ? wayBackList.style.display : null, 'none',
    'the explainer fixture starts hidden');
  var wayBackBtn = wayBackFx.slot._els['#mp-poi-hidden-show'];
  t.assert(!!wayBackBtn, '\u2026and its \u201cShow my places\u201d button is wired for a viewer');
  wayBackBtn.fire('click', { stopPropagation: function () {}, preventDefault: function () {} });
  t.equal(wayBackList.style.display, '',
    '...through the SAME applier the switch uses (one state, two controls)');
  var toggleWiring = mpSrc.indexOf("togglePoisBtn.addEventListener('click'");
  t.assert(toggleWiring !== -1 && toggleWiring < viewerReturn,
    'the markers switch (and its explainer) are wired above the viewer return, like the grip');

  // (4) A viewer WITH a route keeps both tabs — and the split is the editor's:
  //     routing stops in Stops, TAGGED places in POIs.
  var routeViewerFx = makeSidebarWindow({}, { readOnly: true, routeId: 'r9', routeName: 'Lakes loop', waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    { lat: 40.02, lon: -3.02, name: 'Water cache', pointType: 'water' },
    { lat: 40.4, lon: -3.4, name: 'Roadhead', type: 'dest' }
  ] });
  var routeViewerHtml = String(routeViewerFx.slot.innerHTML);
  t.assert(routeViewerHtml.indexOf('id="mp-tab-stops"') !== -1
    && routeViewerHtml.indexOf('id="mp-tab-pois"') !== -1,
    'a viewer WITH a route keeps both tabs (its stops are what it came to read)');
  var routeViewerStops = routeViewerFx.slot._els['#mp-route-stops'];
  var routeViewerPois = routeViewerFx.slot._els['#mp-poi-list'];
  t.assert(!!routeViewerStops && routeViewerStops.innerHTML.indexOf('Trailhead') !== -1
    && routeViewerStops.innerHTML.indexOf('Water cache') === -1,
    '...the route\u2019s routing stops in the Stops list');
  t.assert(!!routeViewerPois && routeViewerPois.innerHTML.indexOf('Water cache') !== -1
    && routeViewerPois.innerHTML.indexOf('Trailhead') === -1,
    '...and its tagged place in the POIs list (one split, both tabs)');
  var routeViewerCount = routeViewerFx.slot._els['#mp-pois-count'];
  t.equal(routeViewerCount ? routeViewerCount.textContent : null, '1',
    '...with the POI badge counting exactly those');
  // A STOP ROW IN A VIEWER IS A DOOR (user report 2026-11-28: tapping the
  // "Miguelturra" stop "should center the zoom of the map to that location" —
  // nothing happened: the row carried its coordinates only in `title`, and no
  // handler was ever attached to the viewer's stop list).
  t.assert(routeViewerStops.innerHTML.indexOf('data-wp-lat="40"') !== -1
    && routeViewerStops.innerHTML.indexOf('data-wp-lon="-3"') !== -1,
    'a viewer stop row carries its own coordinates (a tooltip is not a press target)');
  t.assert(/function _wireReadOnlyStopRows\(listEl\)[\s\S]{0,1200}?_flyMapToPoint\(lat, lon\);[\s\S]{0,140}?row\.addEventListener\('click', centerOnStop\)/.test(mpBootSrc)
    && /_applyI18n\(routeStopsEl\);\s*_wireReadOnlyStopRows\(routeStopsEl\);/.test(mpBootSrc),
    'and every render wires the press that flies the map to it');
  t.assert(/function _flyMapToPoint\(lat, lon\)[\s\S]{0,320}?mi\.flyTo\(\[lat, lon\], Math\.max\(zoom, 15\), \{ duration: 0\.6 \}\)/.test(mpBootSrc),
    'the camera move is ONE helper shared with the place rows (same minimum zoom)');

  // Source contracts for the two rules a mount cannot show: the one predicate
  // that decides "is there a route" and the tab fallback.
  t.assert(/function _readOnlyHasRoute\(\)/.test(mpBootSrc)
    && /var hasReadOnlyRoute = _readOnlyMode && _readOnlyHasRoute\(\);/.test(mpBootSrc),
    'ONE predicate answers "does this mount carry a route" (the CSS class and the Stops tab read it)');
  t.assert(/var showStopsTab = !_readOnlyMode \|\| hasReadOnlyRoute;/.test(mpBootSrc),
    'the Stops tab follows that predicate in a viewer and stays in an editor');
  t.assert(/var activeTab = \(showStopsTab \|\| _sidebarTab === 'pois'\) \? _sidebarTab : 'pois';/.test(mpBootSrc),
    'the effective tab falls back to POIs when the remembered one is not on screen');
  t.assert(/if \(_slotEl && _slotEl\.querySelector && !_slotEl\.querySelector\('#mp-tab-' \+ next\)\) \{[\s\S]{0,60}?next = 'pois';/.test(mpBootSrc),
    '...and a request to select a tab that is not rendered cannot hide both panels');
  t.assert(/function _renderReadOnlyPois\(\)/.test(mpBootSrc)
    && /if \(_readOnlyMode\) \{ _renderReadOnlyStops\(\); _renderReadOnlyPois\(\); return; \}/.test(mpBootSrc),
    'the viewer\u2019s list render fills BOTH lists (a viewer never reaches the editor\u2019s renderer)');
  ['panel.map.noPoisViewerDesc'].forEach(function (key) {
    t.assert(i18nDict.slice(0, dictEsSplit).indexOf("'" + key + "'") !== -1
      && i18nDict.slice(dictEsSplit).indexOf("'" + key + "'") !== -1,
      key + ' has BOTH an English and a Spanish value');
  });

  // ── 39c. View-only has TWO scenarios ───────────────────────────────
  // User request: "Mapview - view only has 2 sub modes or scenarios. scenario 1)
  // mapview, view only with loaded route — we show it as it is now. scenario 2)
  // no route loaded, just the mapview — the activity pill should be hidden, and
  // export or download, and the map options should be hidden too; the search
  // should work."
  //
  // The split is the SAME predicate the Stops tab reads (_readOnlyHasRoute), so
  // "this viewer holds a route" means one thing in the toolbar and in the
  // sidebar: a route viewer gets the route's reading chrome (activity label +
  // ⋮ menu), a bare viewer gets neither, and the basemap picker stays in both
  // because it is a MAP option. The search box was wired BELOW the viewer
  // return, so the box every viewer can see accepted typing and then did
  // nothing — it is now wired with the other reading actions.
  console.log('\n39c. View-only: a route viewer describes a route; a bare viewer does not');
  var BARE_TILES = [
    { id: 'osm', label: 'Street', icon: '\uD83C\uDF0D', name: 'OpenStreetMap' },
    { id: 'topo', label: 'Topo', icon: '\u26F0\uFE0F', name: 'OpenTopoMap (Hiking)' }
  ];
  var bareFx = makeSidebarWindow({}, { readOnly: true, name: 'Saved Place', waypoints: VIEWER_PLACES },
    { tileOptions: function () { return BARE_TILES.slice(); } });
  var bareHtml = String(bareFx.slot.innerHTML);
  t.assert(bareHtml.indexOf('id="mp-activity-pill"') === -1
    && bareHtml.indexOf('mp-activity-wrap') === -1,
    'a viewer with no route renders NO activity label (there is no route to be FOR)');
  t.assert(bareHtml.indexOf('id="mp-more-wrap"') === -1
    && bareHtml.indexOf('id="mp-more-popover"') === -1,
    '...and no ⋮ menu — every item in it is a route action');
  t.assert(bareHtml.indexOf('data-action="export-route"') === -1
    && bareHtml.indexOf('data-action="download-map"') === -1
    && bareHtml.indexOf('data-action="plan-trip"') === -1,
    '...so Export, Download map and Plan a trip are not offered (nothing to export)');
  t.assert(bareHtml.indexOf('id="mp-tile-pill"') !== -1
    && bareHtml.indexOf('id="mp-tile-popover"') !== -1,
    '...while the basemap picker STAYS (a map option, true of any map)');
  t.assert(bareHtml.indexOf('id="mp-search"') !== -1
    && bareHtml.indexOf('id="mp-search-go"') !== -1,
    '...and the sidebar search renders');

  // The search WORKS — in both viewer scenarios. Coordinates take the fast path
  // (no network), so the map instance is the whole observable.
  var bareFlies = [];
  bareFx.win.mapLeaflet.mapInstance.flyTo = function (ll, z) { bareFlies.push([ll[0], ll[1], z]); };
  var bareSearch = bareFx.slot._els['#mp-search'];
  bareSearch.value = '40.4168, -3.7038';
  bareSearch.fire('keydown', { key: 'Enter' });
  t.equal(bareFlies.length, 1, 'Enter in a bare viewer\u2019s search box flies the map to the place');
  t.equal(bareFlies[0][2], 13, '...at the lookup zoom');
  bareSearch.value = '40.42, -3.70';
  bareFx.slot._els['#mp-search-go'].fire('click');
  t.equal(bareFlies.length, 2, '...and GO runs the SAME lookup (two gestures, one path)');
  t.equal(bareSearch.value, '', '...clearing the field after a hit');
  t.equal(bareSearch._focused, false, '...and giving the keyboard back to the map');

  // ── 39d. The activity pill belongs to the activities-customization plugin ─
  // The pill is the one place a user CHANGES the route's activity, and with
  // the plugin off the designer hides the whole What section (and the canonical
  // availability checker keeps only the hiking-family built-ins), so the map
  // must not offer a choice the app no longer models (user request: "do not
  // show this if activity customization is disabled (the plugin)").
  console.log('\n39d. The header activity pill ignores a stale activities plugin flag');
  var ACT_TILES = [{ id: 'osm', label: 'Street', icon: '\uD83C\uDF0D', name: 'OpenStreetMap' }];
  var activitiesOnFx = makeSidebarWindow({}, { newRoute: true, waypoints: [] },
    { tileOptions: function () { return ACT_TILES.slice(); } });
  var activitiesOnHtml = String(activitiesOnFx.slot.innerHTML);
  t.assert(activitiesOnHtml.indexOf('id="mp-activity-wrap"') !== -1
    && activitiesOnHtml.indexOf('id="mp-activity-pill"') !== -1
    && activitiesOnHtml.indexOf('id="mp-activity-popover"') !== -1,
    'an enabled environment (no seam at all) keeps the activity pill + its popover');
  t.assert(activitiesOnHtml.indexOf('id="mp-tile-pill"') !== -1,
    'and the basemap picker is there in both cases, so the comparison below is about ONE control');

  var activitiesStaleFx = makeSidebarWindow({}, { newRoute: true, waypoints: [] },
    { tileOptions: function () { return ACT_TILES.slice(); } });
  activitiesStaleFx.win.localStorage.setItem('plugin_activities', 'false');
  // Re-mount against the SAME fixture window so the header is rendered after
  // the stale flag is in place.
  activitiesStaleFx.win.MapPanel.mount(activitiesStaleFx.slot, { newRoute: true, waypoints: [] });
  var activitiesStaleHtml = String(activitiesStaleFx.slot.innerHTML);
  t.assert(activitiesStaleHtml.indexOf('id="mp-activity-wrap"') !== -1
    && activitiesStaleHtml.indexOf('id="mp-activity-pill"') !== -1,
    'a stale plugin_activities=false no longer withholds the activity pill');
  t.assert(activitiesStaleHtml.indexOf('id="mp-tile-pill"') !== -1
    && activitiesStaleHtml.indexOf('id="mp-more-wrap"') !== -1,
    '...while the basemap picker and the ⋮ menu stay');
  t.assert(!/plugin_activities/.test(mpSrc)
    && /function _activitiesPluginOn\(\) \{\s*return true;/.test(mpSrc),
    'the map keeps the activity pill unconditionally (the plugin gate is gone)');

  // Scenario 1 is unchanged — and its search box is live too (one rule for the
  // box, not one per scenario).
  t.assert(routeViewerHtml.indexOf('id="mp-activity-pill"') !== -1
    && routeViewerHtml.indexOf('mp-pill--static') !== -1
    && routeViewerHtml.indexOf('id="mp-more-wrap"') !== -1,
    'a ROUTE viewer still shows the activity label and the ⋮ menu (scenario 1 unchanged)');
  var routeFlies = [];
  routeViewerFx.win.mapLeaflet.mapInstance.flyTo = function (ll, z) { routeFlies.push([ll[0], ll[1], z]); };
  var routeSearch = routeViewerFx.slot._els['#mp-search'];
  routeSearch.value = '40.4168, -3.7038';
  routeSearch.fire('keydown', { key: 'Enter' });
  t.equal(routeFlies.length, 1, 'the same box is live in a route viewer (one search rule for both)');

  // A viewer LOOKS a place up; it does not adopt it. `_geocodedName` is the
  // panel's own place (it seeds the header's "Home base" line and the route
  // default title), so a lookup must not write it in a viewer — both the
  // coordinate fast path and the Nominatim path are guarded.
  t.assert(/var _readOnlyLookup = _readOnlyMode;/.test(mpBootSrc)
    && /if \(!_readOnlyLookup\) _geocodedName = cName;/.test(mpBootSrc)
    && /if \(!_readOnlyLookup\) _geocodedName = name;/.test(mpBootSrc)
    && (mpBootSrc.match(/if \(!_readOnlyLookup\) _setHeaderSub\(/g) || []).length === 2,
    'a viewer\u2019s lookup never adopts the result as the panel\u2019s place (both branches)');
  // Source contracts for the two structural rules a mount cannot show: the
  // predicate, and the ORDER the search must be wired in.
  t.assert(/var viewerNoRoute = _readOnlyMode && !hasReadOnlyRoute;/.test(mpBootSrc),
    'ONE predicate answers "is this a viewer with nothing but a map" (toolbar + tabs read it)');
  var searchWiring = mpBootSrc.indexOf('_wireSearch(slotEl);');
  t.assert(searchWiring !== -1 && searchWiring < viewerReturn,
    'the search box is wired in the shared READ block, above the viewer return');
  t.assert(/function _wireSearch\(slotEl\)/.test(mpBootSrc)
    && (mpBootSrc.match(/_wireSearch\(slotEl\);/g) || []).length === 1,
    '...once, so both modes share one search path');

  // ── 40. A plain mount starts CLEAN ─────────────────────────────────
  // The working route is MODULE state that deliberately outlives the panel
  // (unmount() only clears it for a viewer), so a route drawn or loaded in the
  // create-route canvas was still there when a route-less mount took the panel
  // over — the rail's Map tab and the dashboard "My Location" card re-drew a
  // CLOSED route on the shared singleton map. User report: "if we just did a
  // route in the create route mapview, then we go to the dashboard … that route
  // can't be shown if we are just seeing the map".
  console.log('\n40. A plain mount starts clean — a closed route is never re-drawn');
  var cleanWin = loadMapPanel({});
  var cleanSlot = createSlotEl();
  var CLEAN_SEED = [
    { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    { lat: 40.3, lon: -3.3, name: 'Camp', type: 'dest' }
  ];

  // (a) A finished session (baseline == current, i.e. what saving leaves) must
  //     not come back when the next open carries no route context.
  cleanWin.MapPanel.mount(cleanSlot, { newRoute: true, waypoints: CLEAN_SEED, transportMode: 'walk' });
  t.equal(cleanWin.MapPanel.getWaypoints().length, 2,
    'the create-route session holds the stops it was seeded with');
  cleanWin.MapPanel.unmount();
  cleanWin.MapPanel.mount(cleanSlot, null);
  t.equal(cleanWin.MapPanel.getWaypoints().length, 0,
    'a route-less mount (rail Map tab / My Location card) retires the closed route');

  // (b) An UNFINISHED draft is work in progress: a refresh()/goBack() re-mount
  //     of the same session must keep the user\u2019s stops.
  cleanWin.MapPanel.mount(cleanSlot, { newRoute: true, waypoints: [CLEAN_SEED[0]], transportMode: 'walk' });
  cleanWin.MapPanel.addWaypoint(40.1, -3.1, 'Creek');
  t.equal(cleanWin.MapPanel.getWaypoints().length, 2, 'the draft took the second stop');
  cleanWin.MapPanel.unmount();
  cleanWin.MapPanel.mount(cleanSlot, null);
  t.equal(cleanWin.MapPanel.getWaypoints().length, 2,
    '...and an unfinished draft survives the route-less re-mount (never silently wiped)');

  // (c) The leave guard\u2019s confirmed DISCARD is not resurrected either — the
  //     dialog promised the work would be gone, so a later plain mount must
  //     not draw it back.
  var discardDialogs = [];
  var discardWin = loadMapPanel({ globalShowConfirmDialogV2: function (opts) { discardDialogs.push(opts); } });
  var discardSlot = createSlotEl();
  var discardCalls = 0;
  discardWin.MapPanel.mount(discardSlot, { newRoute: true, waypoints: [CLEAN_SEED[0]], transportMode: 'walk' });
  discardWin.MapPanel.addWaypoint(40.2, -3.2, 'Saddle');
  discardWin.MapPanel.beforeShellNav('close', function () { discardCalls++; });
  t.equal(discardDialogs.length, 1, 'leaving with unsaved stops asks first');
  t.equal(discardCalls, 0, '...and the navigation waits for the answer');
  discardDialogs[0].onConfirm();
  t.equal(discardCalls, 1, 'confirming runs the navigation');
  discardWin.MapPanel.unmount();
  discardWin.MapPanel.mount(discardSlot, null);
  t.equal(discardWin.MapPanel.getWaypoints().length, 0,
    'a discarded draft is NOT drawn back by the next route-less mount');

  // ── 41. The basemap picker is built from the CONFIGURED tile list ──────
  // A tile added to MAP_CONFIG.tiles must show up in the picker with no code
  // edit. The panel used to carry its own id list + label/icon maps, so a fifth
  // configured tile was invisible (and the labels could drift from the config).
  console.log('\n41. The basemap picker follows the configured tile list');
  var CONFIG_TILES = [
    { id: 'osm', label: 'Street', icon: '\uD83C\uDF0D', name: 'OpenStreetMap' },
    { id: 'topo', label: 'Topo', icon: '\u26F0\uFE0F', name: 'OpenTopoMap (Hiking)' },
    { id: 'satellite', label: 'Satellite', icon: '\uD83D\uDEF0\uFE0F', name: 'Esri World Imagery' },
    { id: 'terrain', label: 'Terrain', icon: '\uD83C\uDFD4\uFE0F', name: 'Esri World Hillshade' },
    // The point of the whole test: a tile that exists ONLY in the config.
    { id: 'relief', label: 'Relief', icon: '\uD83D\uDFFB', name: 'Esri World Shaded Relief' },
  ];
  function tileWin(seedTile) {
    var store = {};
    if (seedTile) store.mp_activeTile = seedTile;
    var switches = [];
    var win = loadMapPanel({
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
      },
      mapLeaflet: {
        readHomeLocation: function () { return { lat: 40, lon: -3, name: 'Trailhead' }; },
        rescueMapModal: function () {},
        mapPreviewHtml: function () { return '<div class="mp-cond-map map-readonly" id="map-inline-container"></div>'; },
        tileOptions: function () { return CONFIG_TILES.slice(); },
        switchBaseLayer: function (id) { switches.push(id); },
      },
    });
    win.__tileStore = store;
    win.__tileSwitches = switches;
    return win;
  }
  function mountTilesFor(win) {
    var slot = createSlotEl();
    slot.closest = function () { return fullWrapper; };
    win.MapPanel.mount(slot, {
      routeId: 'r-tiles', routeName: 'Tile loop',
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.4, lon: -3.4, name: 'Roadhead', type: 'dest' },
      ],
    });
    return slot;
  }
  var tilesWin = tileWin(null);
  var tilesSlot = mountTilesFor(tilesWin);
  var tilesHtml = tilesSlot._innerHTML;
  var popStart = tilesHtml.indexOf('id="mp-tile-popover"');
  var popHtml = tilesHtml.slice(popStart, tilesHtml.indexOf('id="mp-more-wrap"', popStart));
  t.equal((popHtml.match(/data-tile-id="/g) || []).length, CONFIG_TILES.length,
    'the picker renders exactly the configured tiles (no hardcoded id list)');
  // The configured EMOJI is still the tile's identity, but the row and the pill
  // draw the stroke icon for that tile id instead (user request): a colour glyph
  // beside four stroke rows read as a different control.
  t.assert(/data-tile-id="relief"[\s\S]*?<svg[\s\S]*?Relief/.test(popHtml),
    'a tile that exists only in the config appears, with its configured label + a stroke icon');
  t.assert(popHtml.indexOf('data-tile-id="osm" role="menuitemradio" aria-checked="true"') !== -1,
    'the first configured tile is the active choice when none is persisted');
  // The pill presents the ACTIVE tile through the same configured entry.
  t.assert(tilesHtml.indexOf('id="mp-tile-label">Street<') !== -1
    && /class="mp-pill-ico" aria-hidden="true"><svg/.test(tilesHtml),
    'the pill labels the basemap from the config entry, not a local label map, with a stroke icon');
  tilesWin.MapPanel.unmount();

  // A persisted choice that IS configured shows that tile's own label + icon...
  var persistedWin = tileWin('relief');
  var persistedSlot = mountTilesFor(persistedWin);
  t.assert(persistedSlot._innerHTML.indexOf('id="mp-tile-label">Relief<') !== -1
    && persistedSlot._innerHTML.indexOf('data-tile-id="relief" role="menuitemradio" aria-checked="true"') !== -1,
    'a persisted configured tile is the active choice (label from the config, stroke icon in the pill)');
  persistedWin.MapPanel.unmount();

  // ...and one that has been REMOVED from the config adopts the first configured
  // tile, because that is the layer the map itself falls back to
  // (mapLeaflet.activeTileId / createBaseLayer). The pill must not claim a
  // basemap nothing is drawing.
  var goneTileWin = tileWin('goneTile');
  var goneTileSlot = mountTilesFor(goneTileWin);
  t.assert(goneTileSlot._innerHTML.indexOf('id="mp-tile-label">Street<') !== -1
    && goneTileSlot._innerHTML.indexOf('data-tile-id="goneTile"') === -1
    && goneTileSlot._innerHTML.indexOf('data-tile-id="osm" role="menuitemradio" aria-checked="true"') !== -1,
    'a persisted tile that is no longer configured adopts the first configured tile');
  goneTileWin.MapPanel.unmount();

  // ── Place-name readers read through the ONE owner (Map)
  // The search box's parse is inline in its handler, so it is pinned by source:
  // the owner answers the raw query, and the only decision left local is the
  // range guard (which needs the box's own message). Its own copy accepted comma,
  // semicolon OR space between the numbers — a rule no other surface used — so
  // the same string could fly the map here and read as a place name elsewhere.
  {
      // Map: the search box's parse is inline in its handler, so it is pinned by
      // source — the owner answers the raw query, and the only decision left local
      // is the range guard (which needs the box's own message).
      {
        const mapSrc = fs.readFileSync(path.join(__dirname, 'MapPanel.mjs'), 'utf8').replace(/\r\n/g, '\n');
        const call = mapSrc.match(/window\.RouteUiHelpers\.coordinatePair\(([^)]*)\)/);
        t.assert(!!call, 'the search box parses through RouteUiHelpers.coordinatePair');
        if (call) {
          t.assert(call[1].trim() === 'query',
            'it hands the owner the RAW query, not a locally pre-filtered string (got ' + call[1] + ')');
          const seg = mapSrc.slice(Math.max(0, call.index - 900), call.index + 900);
          t.assert(/cLat >= -90 && cLat <= 90 && cLon >= -180 && cLon <= 180/.test(seg),
            'the range guard stays local, so an impossible pair gets the search box\'s own message');
        }
      }
  }

  // ── Drag the chips (user report 2026-12-05: "allow me to drag positions") ──
  // The drop path already existed from 2026-11-29 (`_moveStopTo`, driven by the
  // group wiring), but no marker was ever CREATED draggable, so Leaflet never
  // built `marker.dragging` and the enable step below had nothing to enable —
  // every chip stayed put in the browser while the stub-driven tests passed.
  // The fix is the creation option, and there is still exactly ONE drop path.
  {
    var mlSrc = readSrc(path.join(__dirname, '..', 'components', 'mapLeaflet.js'), 'utf8');
    t.assert(/function makeWaypointMarker\(L, lat, lon, num, color, icon, tip, tipTooltip, markerOpts\)/.test(mlSrc)
      && /draggable: !!\(markerOpts && markerOpts\.draggable\)/.test(mlSrc),
      'the marker factory drag-wires only when its caller asks (a saved-route preview never does)');
    t.assert(/makeWaypointMarker\(L, wp\.lat, wp\.lon, markerNum, markerColor, markerIcon, markerTip, \{ permanent: false, direction: 'top', offset: \[0, -10\] \}, \{ draggable: _canDragMarkers\(\) \}\)/.test(mpBootSrc),
      'a stop chip is created DRAGGABLE — the option Leaflet needs before it will build a drag handler at all');
    t.assert(/function _canDragMarkers\(\) \{\s*return !_readOnlyMode && _panelState\.view !== 'condensed';/.test(mpBootSrc)
      && /if \(_canDragMarkers\(\)\) \{\s*group\.eachLayer/.test(mpBootSrc),
      'one guard decides who may drag, for the creation option AND the enable step');
    t.assert(/layer\.on\('dragend', function \(\) \{ _moveStopTo\(this, this\.getLatLng\(\)\); \}\)/.test(mpBootSrc),
      'a stop\u2019s drop lands in the existing _moveStopTo path');
    // Three KINDS of draggable record: a stop chip, a saved place, and (user
    // request 2026-12-08) a SHAPING point on the painted line. One each.
    t.assert((mpBootSrc.match(/on\('dragend'/g) || []).length === 3
      && /poiMarker\.on\('dragend'[\s\S]{0,600}?_movePoiTo\(poiMarker\._mpPoiId/.test(mpBootSrc),
      'one drop handler per record KIND: a stop moves the route\u2019s stop, a saved place moves the library\u2019s record');
    // The floating edit toolbar (user request 2026-12-08): loop back · out and
    // back · swap the ends, then undo/redo — five controls over ONE pure model.
    t.assert(/'loop', 'panel\.map\.tbLoop'/.test(mpBootSrc) && /_routeShapes\.outAndBack/.test(mpBootSrc)
      && /_routeShapes\.swapEnds/.test(mpBootSrc)
      && /_stepRouteHistory\(-1\)/.test(mpBootSrc) && /_stepRouteHistory\(1\)/.test(mpBootSrc),
      'the map carries loop / out-and-back / swap / undo / redo, driven by the pure route-shape model');
    t.assert(/var DRAWING_ZOOM = 16;/.test(mpBootSrc)
      && /function _ensureDrawingZoom\(point\)[\s\S]{0,1200}?mi\.setView\(\[lat, lon\], DRAWING_ZOOM\)/.test(mpBootSrc)
      && /if \(_panelState\.waypoints && _panelState\.waypoints\.length > 1\) return;/.test(mpBootSrc)
      && /_ensureDrawingZoom\(addedWp\);/.test(mpBootSrc)
      && /_ensureDrawingZoom\(\{ lat: lat, lon: lon \}\);/.test(mpBootSrc),
      'the FIRST stop zooms to where single local paths are legible; later stops leave the view alone');
    t.assert(/function _ensureEditToolbar\(mi\)[\s\S]{0,2500}?host\.appendChild\(bar\)/.test(mpBootSrc)
      && /disableClickPropagation/.test(mpBootSrc),
      'the toolbar rides IN the map container, and a tap on it is not a map click');
    // Public POIs (user request 2026-12-08): ONE entry for every free set, for
    // every user, with the dialog doing the choosing, the progress and the result.
    t.assert(/data-action="import-public-pois"/.test(mpBootSrc)
      && /function _openPublicPoiDialog\(\)/.test(mpBootSrc)
      && /_importPoisFromOsm\(key, \{ quiet: true \}\)/.test(mpBootSrc),
      'one "Public POIs" entry opens a dialog that imports the sets one at a time');
    t.assert(!/if \(!isDev\) return;/.test(mpBootSrc),
      'the OSM POI import is no longer gated on a developer account');
    t.assert(/class="mp-poi-import-row mp-poi-import-go" data-poi-set="/.test(mpBootSrc)
      && /mp-poi-import-rowbar/.test(mpBootSrc) && /mp-poi-import-result/.test(mpBootSrc),
      'every type is its own button with its own bar and its own result');
    t.assert(/function _startPoiImport\(key\)/.test(mpBootSrc)
      && /function _drainPoiImports\(\)/.test(mpBootSrc)
      && !/mp-poi-import-run/.test(mpBootSrc),
      'a tap starts ONE type on the shared one-at-a-time lane — no batch Import step');
    // MEASURED reliability, not a guess: `trailheads` asks OSM for
    // `highway=trailhead` / `information=trailhead`, and on 2026-12-09 those
    // tags matched 0 nodes in Chamonix, the Black Forest, the Dolomites and
    // Zakopane (1 in Prague) — every tap answered "no new points". A row that
    // cannot deliver is DEV-only, with its badge; everyone else is not offered
    // it. The four sets that DO return points (water, shelters, food,
    // views) stay for every user.
    t.assert(/var PUBLIC_POI_SETS_DEV_ONLY = \['trailheads'\]/.test(mpBootSrc)
      && /function _publicPoiSetsVisible\(\)[\s\S]{0,300}?_isDevUser\(\)/.test(mpBootSrc),
      'an importer that returns nothing in real hiking areas is a DEV-only row');
    t.assert((mpBootSrc.match(/_publicPoiSetsVisible\(\)/g) || []).length >= 2
      && /for \(var i = 0; i < visibleSets\.length; i\+\+\)/.test(mpBootSrc)
      && /var painted = _publicPoiSetsVisible\(\);/.test(mpBootSrc)
      && (mpBootSrc.match(/PUBLIC_POI_SETS\.length/g) || []).length === 0,
      'the dialog RENDERS and REPAINTS only the sets the user may see — no loop walks the unfiltered list');
    t.assert(/PUBLIC_POI_SETS_DEV_ONLY\.indexOf\(key\) !== -1 && !_isDevUser\(\)/.test(mpBootSrc)
      && /PUBLIC_POI_SETS_DEV_ONLY\.indexOf\(key\) !== -1\s*\? '<span class="mp-dev-badge"/.test(mpBootSrc),
      'a stale dialog cannot run a hidden set, and a DEV row says DEV');
    // A CONDENSED mini-map shows the ROUTE, so the layers used to build one
    // stand down. A VIEWER does not: making read-only suppress them left the
    // saved, switched-on layers undrawn and the Map layers dialog stating them
    // as OFF (user report 2026-12-12: "it is not loading the saved map layers …
    // all of them supposedly enabled but it doesn't show here").
    t.assert(/function _previewNoOverlays\(\) \{ return _panelState\.view === 'condensed'; \}/.test(mpBootSrc)
      && (mpBootSrc.match(/if \(_previewNoOverlays\(\)\) return !!window\.mapLeaflet\.toggle/g) || []).length === 6
      && !/_previewNoOverlays\(\) \{ return !!_readOnlyMode/.test(mpBootSrc),
      'only a condensed preview stands the overlays down; a reader\u2019s map keeps them');
    // …and the dialog states the SAVED preference even when no mount published
    // its switches (a viewer), so its boxes can neither read as all-off nor
    // refuse a toggle.
    t.assert(/var MAP_LAYER_STATE = \{/.test(mpBootSrc)
      && /var saved = MAP_LAYER_STATE\[action\];/.test(mpBootSrc)
      && /_applyLayerDirect\(action, want\);/.test(mpBootSrc),
      'a layer row states and turns the saved preference with or without a mount');
    // The switches must reach the mount's own toggles: a module-level reference
    // to a closure function throws, the handler swallowed it, and the checkbox
    // reverted — a layer could never be switched OFF (user report 2026-12-08).
    t.assert(/var _layerControls = null;/.test(mpBootSrc)
      && /_layerControls = \{/.test(mpBootSrc)
      && /function _layerControl\(action\)/.test(mpBootSrc)
      && /var control = _layerControl\(box\.getAttribute\('data-layer'\)\);/.test(mpBootSrc)
      && !/toggle: function \(\) \{ _toggleHikingTrails\(\); \}, labelKey/.test(mpBootSrc),
      'the layer dialog drives the mount\u2019s live toggles, so a switch can go OFF');
    // A linetype legend: every row shows the line it draws, and the local-path
    // dashes are explained once under the list.
    t.assert(/function _mpLayerSwatch\(row\)/.test(mpBootSrc)
      && (mpBootSrc.match(/swatch: \{ color: '#/g) || []).length === 6
      && /class="mp-layer-legend"/.test(mpBootSrc)
      && /_mpLegendSwatch\('2 4'\)/.test(mpBootSrc) && /_mpLegendSwatch\('6 4'\)/.test(mpBootSrc),
      'each layer row carries a stroke sample, with a dash legend for local paths');
    // The line is draggable (user request 2026-12-08): grab it anywhere, drag,
    // release — and the leg re-snaps along the paths through the new point.
    // Undo covers an ADDED STOP (user report 2026-12-08): the history must be
    // seeded before the first change, and the toolbar must exist to press it.
    t.assert(/function _ensureRouteHistory\(\)/.test(mpBootSrc)
      && /_ensureRouteHistory\(\);[^\n]*\n\s*_clearPendingWaypoint\(\);/.test(mpBootSrc)
      && /_ensureEditToolbar\(_tbMap\)/.test(mpBootSrc),
      'undo has a starting point before the FIRST stop, and the toolbar exists to press it');
    // The join's geometry ladder: downloaded ways first (free), then the
    // keyless OSRM fallback for a leg they cannot cover (Overpass 502), then a
    // request for whichever of the two is still missing.
    t.assert(/ml\.osrmJoinPath\(pts\)[\s\S]{0,900}?ml\.ensureJoinRoute\(pts\)/.test(mpBootSrc)
      && /if \(!snappedOk && ml && typeof ml\.ensurePathsForJoin === 'function'\) ml\.ensurePathsForJoin\(pts\);/.test(mpBootSrc),
      'the join tries local ways, then the keyless router, and only then asks for more');
    t.assert(/Array\.isArray\(snap\.legs\)/.test(mpBootSrc)
      && /ml\.osrmLegPath\(pts\[li\], pts\[li \+ 1\]\)/.test(mpBootSrc)
      && /ml\.ensureJoinRoute\(\[pts\[missing\[mq\]\], pts\[missing\[mq\] \+ 1\]\]\)/.test(mpBootSrc),
      'a span with no local way is routed on its own — the rest of the join is never straightened');
    t.assert(/line\.on\('mousedown'/.test(mpBootSrc) && /function _beginLineDrag\(mi, ev\)/.test(mpBootSrc)
      && /mi\.dragging\.disable\(\)/.test(mpBootSrc)
      && /_routeVias\.moveVia\(_panelState\.waypoints, leg, viaIndex/.test(mpBootSrc),
      'the painted line is grabbed and dragged without panning the map, and the point follows the finger');
    // User request 2026-12-05: "allow me to move this dragging" — the pin the
    // user grabbed was a saved place, and only stops were created draggable.
    t.assert(/makeWaypointMarker\(L, poi\.lat[\s\S]{0,300}?\}, \{ draggable: _canDragMarkers\(\) \}\)/.test(mpBootSrc),
      'a saved-place pin is created draggable, under the same guard as a stop');
  }

  // ── DRAGGING A SAVED PLACE WRITES THE LIBRARY (user request 2026-12-05) ──
  // The pin the user tried to move was a saved place, not a stop. Its drop is
  // not a route edit: the POI store owns that record, so the move goes through
  // it — the same writer a rename or a type change already uses.
  {
    filterDrawn.length = 0;
    var poiDrag = makeFilterWindow(
      [{ id: 'p-land', name: 'Barn', lat: 41.2, lon: -4.2, pointType: 'landmark' }],
      [
        { lat: 41.1, lon: -4.1, name: 'Start', type: 'origin' },
        { lat: 41.5, lon: -4.5, name: 'End', type: 'dest' }
      ]);
    await flushMap();
    var libPin = filterDrawn.filter(function (m) {
      return m.marker && m.marker._mpPoiId === 'p-land';
    })[0];
    t.assert(libPin && libPin.marker.dragging && libPin.marker.dragging.enabled === true,
      'the saved-place pin carries an enabled drag (got ' + JSON.stringify(filterDrawn.map(function (m) {
        return m.marker && m.marker._mpPoiId;
      })) + ')');
    if (libPin && libPin.marker.dragging) {
      var pin = libPin.marker;
      pin.getLatLng = function () { return { lat: 41.21, lng: -4.19 }; };
      pin._handlers.dragend.call(pin);
      await flushMap();
      var writes = poiDrag.store.calls.update.filter(function (c) { return c[0] === 'p-land'; });
      t.assert(writes.length === 1
        && Math.abs(writes[0][1].lat - 41.21) < 1e-9
        && Math.abs(writes[0][1].lon + 4.19) < 1e-9,
        'the drop writes the new coordinates through the POI store (got ' + JSON.stringify(writes) + ')');
      t.assert(/function _movePoiTo\(id, lat, lon\)/.test(mpBootSrc)
        && !/movePoi: function/.test(mpBootSrc),
        'ONE move path for a saved place, not a second public seam beside it');
      // A read-only mount never moves a record it cannot save.
      t.assert(/function _movePoiTo\(id, lat, lon\) \{\s*if \(typeof id !== 'string' \|\| !id\) return false;\s*if \(_readOnlyMode \|\| _panelState\.view === 'condensed'\) return false;/.test(mpBootSrc),
        'and the viewer / condensed guard is inside the move, not left to the caller');
    }
    poiDrag.win.MapPanel.unmount();
  }

  // ── A VIEWER can filter too (user report 2026-12-05) ─────────────────────
  // "I should be able to toggle this even in read mode." In a read-only mount
  // the chips and the pill flipped state while the map and the list did not
  // move: the viewer paths only ever filtered the LIBRARY, and a viewer's pins
  // come from the caller's places (`focusPois`) and the route's tagged ones.
  // One predicate now governs them all, so a viewer's controls act on what it
  // actually draws. (The read-only marker log is not observable here — this
  // harness never boots the inline map for a viewer — so the contract is pinned
  // at its seams; the visible effect is a browser check.)
  {
    t.assert(/function _poiFilteredOut\(poi\) \{[\s\S]{0,260}?_isPoiTypeHidden\(poi\)[\s\S]{0,200}?_poiNameMatches\(poi\.name\)[\s\S]{0,120}?_poiPassesNearRoute\(poi\)/.test(mpBootSrc),
      'ONE predicate owns "this place is filtered out": type chip, name search and the proximity pill');
    t.assert((mpBootSrc.match(/_poiFilteredOut\(/g) || []).length === 4,
      'the predicate is applied at every viewer seam: the pins, and both branches of the list');
    t.assert((mpBootSrc.match(/_poiFilteredOut\(pp\)\) continue;/g) || []).length === 2
      && /_poiFilteredOut\(wp\)\) continue;/.test(mpBootSrc),
      'a viewer\u2019s pointed places and tagged places are filtered on the MAP and in the LIST');
    t.assert(/if \(!_isRoutingWaypoint\(wp\) && !_poiPassesNearRoute\(wp\)\) continue;/.test(mpBootSrc),
      'a route-tagged place is a PLACE: the pill hides its pin, while no routing stop ever moves');
    t.assert(/_readOnlyMode && Array\.isArray\(_focusPois\)[\s\S]{0,200}?count\(_focusPois\[i\]\)/.test(mpBootSrc),
      'the chip row counts the places a viewer was handed (it used to vanish for want of a library)');
    t.assert(/else _hiddenPoiTypes\[key\] = true;[\s\S]{0,900}?_renderWaypointList\(\);/.test(mpBootSrc)
      && !/if \(_readOnlyMode\) _renderWaypointList\(\);/.test(mpBootSrc),
      'a chip press repaints the LIST in every mount (a type switched off leaves the rows too)');
  }

  // ── An added place the toggles hide says so (user report) ───────────────
  // Both library toggles filter pins AND rows by design. Adding a POI while one
  // is on therefore drew nothing at all, which reads as a failed add. The add
  // flow now names the toggle that hid the place, so the user knows the write
  // worked and what to switch off — never a generic "added" for a hidden POI.
  console.log('\nAn added POI hidden by the library toggles says why');
  var hiddenStorage = function (nearRoute) {
    return {
      get: function (key, dflt) {
        if (key === 'td_map_pois_visible') return false;
        if (key === 'td_map_poi_near_route') return !!nearRoute;
        return dflt;
      },
      set: function () {}
    };
  };
  var hdAdd = addPoiSetup(true, { TripDialedStorage: hiddenStorage(false) });
  hdAdd.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  hdAdd.btn.fire('click');
  hdAdd.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  var hdToast = hdAdd.toasts[hdAdd.toasts.length - 1] || '';
  t.assert(/hidden because the/.test(hdToast) && /\|warn$/.test(hdToast),
    'the "Showing" toggle being off turns the add toast into a warning that says why');
  t.assert(!/^Point of interest added\|/.test(hdToast),
    '...never the plain success line for a place that cannot be seen');
  t.equal(hdAdd.store.calls.add.length, 1, '...and the place is still saved');

  // The proximity pill: a place outside the route's nearby area is created but
  // the sidebar shows no row, so the same notice names that filter instead.
  var hdNear = addPoiSetup(true, {
    TripDialedStorage: { get: function (key, dflt) { return key === 'td_map_poi_near_route' ? true : dflt; }, set: function () {} }
  }, {
    newRoute: true,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'Destination', type: 'dest' }
    ]
  });
  hdNear.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  hdNear.btn.fire('click');
  hdNear.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  var hdNearToast = hdNear.toasts[hdNear.toasts.length - 1] || '';
  t.assert(/hidden because it is not near this route/.test(hdNearToast) && /\|warn$/.test(hdNearToast),
    'a place outside the nearby area is reported as hidden by that filter');
  t.equal(hdNear.store.calls.add.length, 1, '...and it is saved either way');

  // A place the filters DO show keeps the plain success line — the notice must
  // not fire just because a filter is on.
  var hdNearOk = addPoiSetup(true, {
    TripDialedStorage: { get: function (key, dflt) { return key === 'td_map_poi_near_route' ? true : dflt; }, set: function () {} }
  }, {
    newRoute: true,
    waypoints: [
      { lat: 41.2345, lon: -4.5678, name: 'Start', type: 'origin' },
      { lat: 41.25, lon: -4.58, name: 'Destination', type: 'dest' }
    ]
  });
  hdNearOk.win.__pickerEls = { '.mp-wp-type-opt': [makeTypeOption('water')] };
  hdNearOk.btn.fire('click');
  hdNearOk.win.__pickerEls['.mp-wp-type-opt'][0].fire('click');
  var hdOkToast = hdNearOk.toasts[hdNearOk.toasts.length - 1] || '';
  t.assert(/\|success$/.test(hdOkToast) && !/hidden because/.test(hdOkToast),
    'a place the filter SHOWS still says "added" and nothing else');

  // Both strings exist in both locales (a missing ES entry renders the key).
  var hdDict = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
  t.assert(/'panel\.map\.poiAddedHiddenShowing': 'Point of interest added/.test(hdDict)
    && /'panel\.map\.poiAddedHiddenShowing': 'Punto de interés añadido/.test(hdDict),
    'the Showing notice has EN + ES copy');
  t.assert(/'panel\.map\.poiAddedHiddenNearRoute': 'Point of interest added/.test(hdDict)
    && /'panel\.map\.poiAddedHiddenNearRoute': 'Punto de interés añadido/.test(hdDict),
    '...and so does the nearby-filter notice');

  // ── 3f. On-route HUD: the stop list reads the CHECK-IN store ─────────────
  // User report: "here it is still saying that I need to check in Ciudad Real,
  // but we already did it", while the trip panel showed 1/2 checked in. The
  // HUD's ordered rows decide done/current from real records, so it has to hand
  // `loadCheckins` a STORE: a null one reads nothing and returns an empty list,
  // so every render restarted at the first stop.
  console.log('\n3f. On-route HUD reads the check-in store');
  var liveSrc = readSrc(path.join(__dirname, 'MapPanel.mjs'), 'utf8');
  var liveStateSrc = extractFunction(liveSrc, '_routeLiveState');
  t.assert(liveStateSrc.length > 0, 'the HUD state builder is present to check');
  t.assert(/var _store = \(typeof window !== 'undefined' && window\.localStorage\) \? window\.localStorage : null;/.test(liveStateSrc),
    'the HUD resolves the real localStorage store');
  t.assert(/wc\.loadCheckins\(_store, routeKey\)/.test(liveStateSrc),
    'and hands it to loadCheckins with the shared route key');
  // Comments are stripped before the absence checks: the explanations above
  // quote the broken forms, and a pin that fails on its own comment is noise.
  var liveCode = liveSrc.replace(/\/\/[^\n]*/g, '');
  t.assert(!/loadCheckins\(null,/.test(liveCode),
    'no code path asks the store reader for nothing (that returns an empty list, never the records)');
  // …and the KEY it reads with is the app's own. `window.tdGetDraft` does not
  // exist anywhere, so a mount that passed no `routeKey` resolved to 'default'
  // — a bucket no check-in was ever written under.
  var liveKeySrc = extractFunction(liveSrc, '_routeLiveKey');
  t.assert(/window\.atReadTripDraft/.test(liveKeySrc),
    'the HUD resolves its key from the app\u2019s draft reader (atReadTripDraft)');
  t.assert(!/typeof window\.tdGetDraft === 'function'/.test(liveCode),
    'and calls the non-existent window.tdGetDraft nowhere');

  // ── Overpass water-point import: a busy mirror is not an outage ──────
  // User report 2026-12-06: the browser logged a 502 from overpass-api.de —
  // "This Overpass API server is currently at capacity. All query workers are
  // busy and the request queue is full" — and the import said only "request
  // failed". One hardcoded URL meant one busy host could end the action.
  var waterSrc = extractFunction(mpTypeSrc, '_overpassQuery');
  t.assert(waterSrc.length > 200, 'the water-point import has ONE Overpass helper');
  t.assert(/overpass\.kumi\.systems/.test(mpTypeSrc)
    && /overpass-api\.de/.test(mpTypeSrc)
    && /lz4\.overpass-api\.de/.test(mpTypeSrc),
    'it walks the same mirror ladder server/overpass-discovery.mjs uses (kumi, api, lz4)');
  t.assert(/_OVERPASS_ENDPOINTS/.test(mpTypeSrc)
    && !/'https:\/\/overpass-api\.de\/api\/interpreter\?data='/.test(mpTypeSrc),
    'there is no single hardcoded Overpass URL left to strand the import on one host');
  t.assert(/function _overpassRetryDelay\(attempt\)[\s\S]{0,200}Math\.pow\(2, attempt\)/.test(mpTypeSrc)
    && /_overpassRetryDelay\(attempt\)/.test(waterSrc),
    'a busy answer is retried with jittered exponential backoff (the documented remedy)');
  t.assert(/lastStatus === 429 \|\| lastStatus === 502 \|\| lastStatus === 503 \|\| lastStatus === 504/.test(waterSrc),
    '429/502/503/504 are treated as BUSY (retry + next mirror), not as a dead query');
  t.assert(/lastError = busy \? 'busy' : 'refused'/.test(waterSrc)
    && /if \(lastError === 'refused'\) break;/.test(waterSrc),
    'a 4xx is our query, so it is never retried against every mirror');
  t.assert(/at capacity right now/.test(mpTypeSrc)
    && /took too long to answer/.test(mpTypeSrc)
    && /check your connection/.test(mpTypeSrc),
    'the three failure kinds each say what happened (busy / timeout / network)');
  // The client's abort and the query's own server budget have to be ordered the
  // right way round: a 20 s abort beside `[timeout:25]` gave up on a query the
  // server was still allowed to finish, and reported it as "took too long".
  // The query itself moved to js/osm-poi-sets.mjs (one table row per import
  // set), so the ordering is asserted where the query is BUILT, plus that the
  // panel builds it there instead of carrying a string of its own.
  var poiSetSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'osm-poi-sets.mjs'), 'utf8');
  t.assert(/\[out:json\]\[timeout:15\]/.test(poiSetSrc),
    'the query budget (15 s) sits INSIDE the client abort (20 s)');
  t.assert(/buildOsmPoiQuery\(setKey/.test(mpTypeSrc)
    && !/drinking_water"\]\('/.test(mpTypeSrc),
    'the import builds its query through the shared set table (no inline copy left)');
  t.assert(/'panel\.map\.osmImportAdded': 'Added \{n\} points/.test(hdDict)
    && /'panel\.map\.osmImportAdded': 'Añadidos \{n\} puntos/.test(hdDict),
    'the import result count is announced, with EN + ES copy');
  t.assert(/_OVERPASS_ATTEMPT_MS = 20000/.test(mpTypeSrc)
    && /_OVERPASS_TOTAL_MS = 45000/.test(mpTypeSrc)
    && /Math\.min\(_OVERPASS_ATTEMPT_MS, deadline - Date\.now\(\)\)/.test(waterSrc),
    'the ladder has a total deadline, so the import cannot sit for two minutes');

  console.log('\n42. One route line: the straight chord never sits beside a path line');
  // User report 2026-12-09: "in the map view 2 routes linking waypoints, one
  // that follows the path … and another cyan that is a straight line between
  // waypoints. why do we have both? we only need the former". The chord IS the
  // mount's placeholder for a route with no geometry; the shaped line (the
  // missing-key preview, or a calculated route) supersedes it, and neither
  // order of the two may leave both on the map.
  t.assert(/if \(_fallbackRouteLine\) return;/.test(mpBootSrc),
    'the chord refuses to draw when a path-following line already exists');
  t.assert(/mi\._mpWaypointPlaceholder = mi\._mpRoute;/.test(mpBootSrc),
    'the chord marks the line it created, so the calculated route cannot be mistaken for it');
  t.assert(/function _clearWaypointPlaceholder\(mi\) \{[\s\S]{0,600}?mi\._mpRoute === mi\._mpWaypointPlaceholder[\s\S]{0,120}?mi\._mpRoute = null;/.test(mpBootSrc)
    && /mi\._mpWaypointPlaceholder = null;/.test(mpBootSrc),
    'retiring it only removes the chord (never the route that took its place), and clears the mark');
  var missingKeySrc = mpBootSrc.slice(mpBootSrc.indexOf('function _applyMissingRoutingKey(opts)'));
  t.assert(/_clearFallbackRouteLine\(\);[\s\S]{0,900}?_clearWaypointPlaceholder\(mi\);/.test(missingKeySrc.slice(0, 1600)),
    'painting the shaped preview retires the chord drawn before it');
  t.assert(/if \(mi\._mpRoute\) \{ try \{ mi\.removeLayer\(mi\._mpRoute\); \} catch \(_\) \{\} \}\r?\n\s*mi\._mpWaypointPlaceholder = null;/.test(mpBootSrc),
    'a real route takes the placeholder mark with the line it replaces');

  console.log('\n43. A place with no elevation asks the terrain for one');
  // User request 2026-12-11: a summit pin's tooltip should state its elevation.
  // A place imported from a source that carries one already does; everything
  // else asks Open-Meteo (the same free endpoint the ridge-shadow sampler uses)
  // and gains the row when the answer lands. Two mechanics are worth pinning:
  // the ask is BATCHED once, and a place that already knows its height asks for
  // nothing.
  var elevCalls = [];
  var elevStub = function (url) {
    elevCalls.push(String(url));
    return Promise.resolve({
      ok: true,
      json: function () { return Promise.resolve({ elevation: [1240] }); },
    });
  };
  makeFilterWindow(
    [{ id: 'e-1', name: 'Cerro de los Lobos', lat: 39.0033237, lon: -3.8457407, pointType: 'landmark' }],
    [], null, null, elevStub
  );
  await flushMap();
  t.equal(elevCalls.length, 1, 'one pin without an elevation makes one terrain request');
  t.assert(/latitude=39\.003324/.test(elevCalls[0] || '') && /longitude=-3\.845741/.test(elevCalls[0] || ''),
    '...asking for that pin\u2019s own coordinates (got ' + JSON.stringify(elevCalls[0] || '') + ')');
  makeFilterWindow(
    [{ id: 'e-2', name: 'Cerro del Turrillo', lat: 39.0447259, lon: -3.8589191, pointType: 'landmark', elev: 1180 }],
    [], null, null, elevStub
  );
  await flushMap();
  t.equal(elevCalls.length, 1,
    'a place that already carries its elevation asks for nothing (got ' + elevCalls.length + ' requests)');

  // ── Done ──
  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

runTests().catch((err) => {
  console.error('MapPanel.tests.js crashed:', err && err.stack || err);
  process.exit(1);
});
