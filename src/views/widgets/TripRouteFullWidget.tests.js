/**
 * TripRouteFullWidget.tests.js — inspector "Trip Route" panel tests.
 *
 * Coverage:
 *   1. Module contract — no `import`, window bridges, WidgetRegistry +
 *      registerMeta, ESM export list.
 *   2. Reachability — the canonical opener's two discovery paths both resolve
 *      (hasMeta('TripRouteFull') and window.mountTripRouteFull).
 *   3. Empty state — a route with fewer than two drawable points is not a
 *      route; the live block hides and the explanation shows.
 *   4. Populated — route name, waypoint/check-in subline and the 4-tile stat
 *      matrix, all from the SHARED seams (RouteUiHelpers.computeRouteStats +
 *      its formatters), so the panel and the card cannot disagree.
 *   5. Waypoint rows — one per waypoint, carrying its cumulative km.
 *   6. The map — host markup comes from the real `mapLeaflet.mapPreviewHtml`
 *      (private: no #map-inline-container) and is drawn through
 *      `renderMiniRouteMap`; a degraded env renders NO host at all.
 *   7. Check-in marks — read from the REAL WaypointCheckins store.
 *  10. The map LINE — the calculated route's geometry, not the stop hops.
 *  11. Checking in from this panel — writes the canonical store, and the row
 *      updates in place (no remount, so the preview map survives).
 *  12. Route details — the calculated route's steps, default collapsed, from
 *      the shared step renderer.
 *   8. Unmount — destroys the map instance and clears the slot.
 *
 * Run:    node src/views/widgets/TripRouteFullWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripRouteFullWidget.mjs'), 'utf8');

// The shared route stat seam (js/route-ui-helpers.mjs) — the panel delegates
// its numbers to it, so the sandbox provides the REAL module rather than a
// re-typed stub.
// The helper module is loaded ONCE, like the page loads it once. Its "window" is
// this object, so a test that seeds `td_poi_places` in the sandbox store must
// hand the SAME store to the helper — otherwise `routePoisNearby` (which reads
// the cache off its own window) would see nothing while the stop rows, which
// are handed the store by the widget, see the place. One page, one storage.
const ROUTE_HELPER_ENV = { localStorage: null };

function loadRouteUiHelpers() {
  const src = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  const win = ROUTE_HELPER_ENV;
  const sb = { window: win, console, document: {} };
  vm.createContext(sb);
  vm.runInContext(stripEsm(src), sb, { filename: 'route-ui-helpers.mjs' });
  return win.RouteUiHelpers;
}
const RouteUiHelpers = loadRouteUiHelpers();

// The REAL check-in store (one shared bucket, exactly like the page).
function loadWaypointCheckins(seed) {
  const src = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'waypoint-checkins.mjs'), 'utf8');
  const sb = { window: { CustomEvent: function () {}, dispatchEvent: function () {} }, console, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  const WC = sb.module.exports;
  const store = {};
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  if (seed) WC.saveCheckins(seed, localStorage);
  return { WC, localStorage };
}

// The shared map module — REAL mapPreviewHtml (so the canonical markup is
// pinned against the shipping helper), with the drawing seam spied so the call
// is observable without a full Leaflet stub. renderMiniRouteMap's own suite
// covers the draw itself.
const MAP_STACK = require(path.join(__dirname, '..', '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));

function realMapPreviewHtml() {
  const win = MAP_STACK.loadSeam('js/components/map-leaflet/preview.mjs');
  return { mapLeaflet: win.mapLeaflet, win };
}

// ── A fingerprint-memoised DOM stand-in ─────────────────────────────────
// querySelector(s) returns a stable node when the CURRENT innerHTML contains
// that selector's marker, so `wrap.innerHTML = host + empty` followed by
// `wrap.querySelector('.trf-map-host')` behaves like the real DOM. A nested
// node keeps its OWN innerHTML, which is what lets the map wrapper be replaced
// and re-queried.

function markerFor(sel) {
  const bind = /^\[data-bind="([^"]+)"\]$/.exec(sel);
  if (bind) return 'data-bind="' + bind[1] + '"';
  const id = /^#([\w-]+)$/.exec(sel);
  if (id) return 'id="' + id[1] + '"';
  if (sel === '.trf-map') return 'class="trf-map"';
  if (sel === '.trf-map-host') return 'trf-map-host';
  return sel;
}

function makeNode() {
  const node = {
    _innerHTML: '',
    _nodes: {},
    style: {},
    hidden: false,
    isConnected: true,
    parentNode: { removeChild() {} },
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    setAttribute() {}, removeAttribute() {},
    // Read off the markup this node stands for: the panel asks the nearby-places
    // box which stop hosts it (`data-trf-pois-stop`), and a double that always
    // answered null would hide the list the test is about.
    getAttribute(name) {
      if (!name || !this._ownerHtml) return null;
      const m = new RegExp('\\s' + name + '="([^"]*)"').exec(this._ownerHtml);
      return m ? m[1] : null;
    },
    // Listeners are RECORDED so a delegated handler (the nearby-places rows)
    // can be pressed the way the real DOM presses it.
    _listeners: {},
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] || []).filter((f) => f !== fn); },
    fire(type, ev) { (this._listeners[type] || []).slice().forEach((fn) => fn(ev)); },
    focus() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._nodes = {}; },
    _node(sel) {
      if (!this._nodes[sel]) this._nodes[sel] = makeNode();
      this._nodes[sel]._ownerHtml = this._innerHTML;
      return this._nodes[sel];
    },
    querySelector(sel) {
      return this._innerHTML.indexOf(markerFor(sel)) === -1 ? null : this._node(sel);
    },
    querySelectorAll(sel) {
      const one = this.querySelector(sel);
      return one ? [one] : [];
    }
  };
  return node;
}

function runSandbox(opts) {
  opts = opts || {};
  const win = {
    globalT: opts.globalT || null,
    localStorage: opts.localStorage || { getItem: () => null, setItem() {}, removeItem() {} },
    WidgetRegistry: {
      _reg: {}, _meta: {},
      register(n, d) { this._reg[n] = d; },
      registerMeta(n, d) { this._meta[n] = d; },
      get(n) { return this._reg[n] || null; },
      hasMeta(n) { return !!this._meta[n]; }
    },
    globalRightInspector: opts.inspector || null,
    WaypointCheckins: opts.WaypointCheckins || null,
    RouteUiHelpers: RouteUiHelpers,
    globalGetActiveTripRoute: opts.activeRoute || null,
    mapLeaflet: opts.mapLeaflet || null,
    atOpenCanvasMapReadOnly: opts.atOpenCanvasMapReadOnly || null
  };
  if (opts.openFullPanel) win.globalOpenWidgetFullPanel = opts.openFullPanel;
  // The shared helper reads the POI cache off ITS window; point it at this
  // sandbox's storage so both halves of the panel see one library.
  ROUTE_HELPER_ENV.localStorage = win.localStorage;
  const sb = { window: win, console, setTimeout, clearTimeout, document: opts.document || {} };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb, { filename: 'TripRouteFullWidget.mjs' });
  return win;
}

// ── A stop-pin destination double ───────────────────────────────────────
// The pin listener is the ONLY thing under test in group 10, and it is all
// DOM reads: which panel roots are mounted, which of their rows carries the
// pressed ordinal, and what that row does when it is revealed. A real
// document would prove none of it more clearly than these four facts, so the
// double answers exactly those and nothing else.
function stopRowDouble(ordinal, opts) {
  opts = opts || {};
  const row = {
    scrollCalls: [], style: {}, attr: {}, focusCalls: 0, btnFocusCalls: 0,
    scrollIntoView(arg) { this.scrollCalls.push(arg); },
    setAttribute(k, v) { this.attr[k] = v; },
    focus() { this.focusCalls++; },
    querySelector(sel) {
      if (sel === '.trf-wp-idx') return { textContent: String(ordinal) };
      if (sel === '.trf-wp-checkin') {
        return opts.checkedIn ? null
          : { focus() { row.btnFocusCalls++; } };
      }
      return null;
    }
  };
  return row;
}

function panelRootDouble(rows) {
  return {
    querySelectorAll(sel) { return sel === '.trf-wp' ? rows : []; }
  };
}

/** A document that reports the mounted roots the test declares. */
function documentDouble(roots) {
  const mounted = roots || [];
  const doc = {
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelectorAll(sel) {
      return sel === '[data-panel-name="trip-route"]' ? mounted : [];
    },
    press(detail) {
      const fn = this.listeners['td-stop-pin-click'];
      if (fn) fn({ detail: detail });
      return !!fn;
    }
  };
  return doc;
}

const ROUTE = {
  routeId: 'r-full-1',
  routeName: 'Cascade Ridge Loop',
  transportMode: 'walk',
  distance: 12.4,
  ascent: 640,
  descent: 700,
  duration: 14400,
  waypoints: [
    { lat: 40.10, lon: -3.10, name: 'Trailhead' },
    { lat: 40.20, lon: -3.20, name: 'Canyon View' },
    { lat: 40.30, lon: -3.30, name: 'Summit Cabin' }
  ]
};

// The same trip, CALCULATED: GeoJSON [lon, lat] geometry that deliberately
// does not pass through the middle stop (the router went around the ridge),
// plus the turn-by-turn steps the details section reads.
const GEO = [[-3.10, 40.10], [-3.55, 40.45], [-3.40, 40.60], [-3.30, 40.30]];
const ROUTED = Object.assign({}, ROUTE, {
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: GEO },
    properties: {
      segments: [{ steps: [
        { instruction: 'Head <b>north</b> on the ridge trail', distance: 640 },
        { instruction: 'Turn right toward the col', distance: 1250 },
        { instruction: 'Arrive at Summit Cabin', distance: 300 }
      ] }]
    }
  }
});

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('1. Module contract', (t) => {
    t.assert(!/^\s*import\s/m.test(mjsSrc),
      'no ESM import (include-pipeline contract the sibling Full widgets share)');
    t.assert(/window\.mountTripRouteFull = mountTripRouteFull/.test(mjsSrc),
      'window.mountTripRouteFull bridge');
    t.assert(/window\.unmountTripRouteFull = unmountTripRouteFull/.test(mjsSrc),
      'window.unmountTripRouteFull bridge');
    t.assert(/window\.TripRouteFullTemplate = TEMPLATE/.test(mjsSrc),
      'window.TripRouteFullTemplate bridge');
    t.assert(/export \{ TEMPLATE, mountTripRouteFull, unmountTripRouteFull \}/.test(mjsSrc),
      'ESM export list is the canonical API');
    t.assert(/globalGetActiveTripRoute/.test(mjsSrc),
      'reads the shared trip-route assembler (never a private route model)');
    t.assert(/RouteUiHelpers/.test(mjsSrc) && /computeRouteStats/.test(mjsSrc),
      'stats come from the shared seam');
    // The rows are the SHARED renderer (RouteUiHelpers.routeStopRows): the
    // Active Trip Route tab consumes the same function, so this panel must not
    // grow a second copy of the row markup again.
    t.assert(/routeStopRows\(/.test(mjsSrc) && !/var geoParts = \[\]/.test(mjsSrc)
      && !/_lockHint = _t\('widget\.tripRoute\.checkInLocked'/.test(mjsSrc),
      'the stop rows come from the shared renderer, not a private rebuild');
    t.assert(/WaypointCheckins/.test(mjsSrc),
      'check-in state comes from the shared store');
    t.assert(/at-insp-panel/.test(mjsSrc) && /role="region"/.test(mjsSrc),
      'uses the shared inspector panel chrome with a region role');
    // The inspector's sunlight row is the LAST-HOUR warning, not the card's
    // six-hour heads-up (user request 2026-11-24).
    t.assert(/renderTrailSunWarningHtml\(\{[\s\S]*?maxSunsetLeftMins:\s*60[\s\S]*?goldenHourNote:\s*true/.test(mjsSrc),
      'the sun row asks for the last-hour window and the golden-hour note');
  });

  await tester.group('2. Reachability — both canonical discovery paths resolve', (t) => {
    const win = runSandbox();
    t.assert(win.WidgetRegistry.get('TripRouteFull') != null
      && typeof win.WidgetRegistry.get('TripRouteFull').mount === 'function',
      "WidgetRegistry.get('TripRouteFull') has a mount (WidgetsPanel _hasFullWidget)");
    t.assert(win.WidgetRegistry.hasMeta('TripRouteFull') === true,
      "hasMeta('TripRouteFull') is true (globalOpenWidgetFullPanel step 2)");
    t.assert(typeof win.mountTripRouteFull === 'function',
      "window.mountTripRouteFull exists (globalOpenWidgetFullPanel step 3)");
    const meta = win.WidgetRegistry._meta['TripRouteFull'];
    t.assert(meta && meta.label === 'Trip Route',
      'the registry meta label is "Trip Route", not the raw name');
    t.assert(meta && meta.icon === '🗺️', 'the registry meta carries the route icon');
  });

  await tester.group('3. Empty state — fewer than two drawable points', (t) => {
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: { routeName: 'Start only', waypoints: [{ lat: 40, lon: -3, name: 'Start' }] } });
    const live = slot.querySelector('#trf-live');
    const empty = slot.querySelector('[data-bind="trf-empty"]');
    t.assert(empty && empty.style.display === 'block', 'the explanation block is shown');
    t.assert(live && live.style.display === 'none', 'the live block is hidden');
    t.assert(slot.innerHTML.indexOf('trf-route') !== -1, 'the template still rendered (no crash)');

    const win2 = runSandbox();
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: null });
    t.assert(slot2.querySelector('[data-bind="trf-empty"]').style.display === 'block',
      'no route data at all → the same empty state (not a null deref)');
  });

  await tester.group('4. Populated — name, subline and the shared stat matrix', (t) => {
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    t.assert(slot.querySelector('[data-bind="trf-route"]').textContent === 'Cascade Ridge Loop',
      'route name from the route data');
    const sub = slot.querySelector('[data-bind="trf-sub"]').textContent;
    t.assert(sub.indexOf('3 Stops') !== -1, 'subline counts the stops (got ' + JSON.stringify(sub) + ')');

    // The numbers must be the SHIPPING formatters' output, not a local guess.
    const stats = RouteUiHelpers.computeRouteStats(ROUTE);
    t.assert(slot.querySelector('[data-bind="trf-dist"]').textContent === RouteUiHelpers.fmtRouteDist(stats.dist),
      'distance uses the shared formatter');
    t.assert(slot.querySelector('[data-bind="trf-asc"]').textContent === RouteUiHelpers.fmtRouteElev(stats.ascent),
      'ascent uses the shared elevation formatter');
    t.assert(slot.querySelector('[data-bind="trf-desc"]').textContent === RouteUiHelpers.fmtRouteElev(stats.descent),
      'descent uses the shared elevation formatter');
    t.assert(slot.querySelector('[data-bind="trf-dur"]').textContent === RouteUiHelpers.fmtDuration(stats.duration),
      'duration uses the shared duration formatter');
    t.assert(slot.querySelector('[data-bind="trf-dist"]').textContent !== '--',
      'the distance is a real value, not the placeholder');
  });

  // User report: the Duration tile read `--` for a trip whose length the tile
  // beside it already printed. Same rule as the card's strip, one owner
  // (RouteUiHelpers.routeDurationDisplay), so the two surfaces cannot mark a
  // derived figure differently.
  await tester.group('4b. Duration tile: the measured ETA, else the marked estimate', (t) => {
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const stats = RouteUiHelpers.computeRouteStats(ROUTE);
    t.assert(slot.querySelector('[data-bind="trf-dur"]').textContent === RouteUiHelpers.fmtDuration(stats.duration),
      'a routed duration prints unmarked');
    // The label node is only written on the estimate path (the tile's own
    // template markup carries the plain label), so "no marker" reads as
    // "never re-labelled".
    t.assert(slot.querySelector('[data-bind="trf-dur-lbl"]').textContent === 'Plan duration',
      'and the label carries no est. marker');

    // The same trip with no routing ETA: the estimate prices it.
    const noEta = Object.assign({}, ROUTE, { duration: null });
    const win2 = runSandbox();
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: noEta });
    const shown = slot2.querySelector('[data-bind="trf-dur"]').textContent;
    t.assert(/^~\d/.test(shown),
      'a route with no ETA prints the ~ estimate (got ' + shown + ')');
    t.assert(slot2.querySelector('[data-bind="trf-dur-lbl"]').textContent === 'Plan duration est.',
      'the tile labels it as an estimate');

    // No located stops at all → the panel's own empty state, never a priced
    // figure: the estimate is not allowed to invent a length to divide by.
    const noLength = Object.assign({}, ROUTE, {
      duration: null, distance: null,
      waypoints: [{ name: 'Nowhere' }, { name: 'Elsewhere' }]
    });
    const win3 = runSandbox();
    const slot3 = makeNode();
    win3.mountTripRouteFull(slot3, { routeData: noLength });
    const unbound = slot3.querySelector('[data-bind="trf-dur"]');
    t.assert(!/^~/.test(String((unbound && unbound.textContent) || '')),
      'a route with no length is never priced');
  });

  // User request 2026-11-21: the map and the stop-count subline are ONE region,
  // collapsed by default for a new browser and remembered after that.
  await tester.group('4d. The map + stop count are always shown (no toggle)', (t) => {
    // User request 2026-11-23: "hide this in the trip route full widget — we
    // always show the map there". The full widget is the route's full view, so
    // it states the map rather than offering to reveal it.
    const store = {
      _d: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const win = runSandbox({ localStorage: store });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const sub = slot.querySelector('[data-bind="trf-sub"]');
    const wrap = slot.querySelector('[data-bind="trf-map-wrap"]');
    t.assert(sub && sub.hidden !== true, 'the stop count is stated without a step');
    t.assert(wrap && wrap.hidden !== true, 'and the map is shown on mount');
    t.assert(slot.innerHTML.indexOf('trf-map-toggle') === -1,
      'no show/hide control is rendered (got '
        + (slot.innerHTML.match(/trf-map-toggle[^">]*/g) || ['none']).join(',') + ')');
    t.assert(slot.innerHTML.indexOf('Show the map') === -1
      && slot.innerHTML.indexOf('Hide the map') === -1,
      'and neither of its labels is left behind');
    t.assert(store.getItem('td_trip_route_map_open') == null,
      'mounting writes no show/hide preference any more');
    // A preference parked by an older build must not hide the map: the key is
    // retired, not silently honoured.
    store.setItem('td_trip_route_map_open', '0');
    const slot2 = makeNode();
    runSandbox({ localStorage: store }).mountTripRouteFull(slot2, { routeData: ROUTE });
    t.assert(slot2.querySelector('[data-bind="trf-map-wrap"]').hidden !== true,
      'a stale "collapsed" preference from an older build is ignored');
  });

  await tester.group('4e. Without a map the region collapses and the CTA with it', (t) => {
    // User report 2026-11-27: "if mapview is not available i.e. no route or no
    // map plugin … I see the full screen cta offside". The CTA is absolutely
    // positioned inside the map box, so an undrawn map left it floating over
    // nothing.
    const bare = runSandbox({ mapLeaflet: null });
    const slot = makeNode();
    bare.mountTripRouteFull(slot, { routeData: ROUTE });
    t.assert(slot.querySelector('[data-bind="trf-map-expand"]').hidden === true,
      'no map module → no full-screen CTA floating over the empty box');
    t.assert(slot.querySelector('[data-bind="trf-map-wrap"]').hidden !== true,
      'the region itself stays: its own line explains why there is no map');

    // A module that exists but draws nothing (offline) keeps the explanation,
    // and still has no larger view to offer.
    const offlineLeaflet = Object.assign({}, realMapPreviewHtml().mapLeaflet, {
      renderMiniRouteMap() { return false; },
      destroyMiniRouteMap() {}
    });
    const win = runSandbox({ mapLeaflet: offlineLeaflet });
    const slot2 = makeNode();
    win.mountTripRouteFull(slot2, { routeData: ROUTE });
    t.assert(slot2.querySelector('[data-bind="trf-map-wrap"]').hidden !== true,
      'a route keeps its map region when the module is present (the offline note lives there)');
    t.assert(slot2.querySelector('[data-bind="trf-map-expand"]').hidden === true,
      'but nothing was drawn, so the CTA is gone');

    // A drawn route keeps the region — the CTA itself follows the canvas seam.
    const drawingLeaflet = Object.assign({}, realMapPreviewHtml().mapLeaflet, {
      renderMiniRouteMap() { return true; },
      destroyMiniRouteMap() {}
    });
    const win2 = runSandbox({ mapLeaflet: drawingLeaflet });
    const slot3 = makeNode();
    win2.mountTripRouteFull(slot3, { routeData: ROUTE });
    t.assert(slot3.querySelector('[data-bind="trf-map-wrap"]').hidden !== true,
      'a drawn map leaves the region open');
  });

  await tester.group('4f. A trip with one place still shows its map', (t) => {
    // User report 2026-11-29: "the map is not shown here? it shows when we have
    // a saved route loaded but it should work without it as well". A there-and-back
    // with no destination picked has one drawable place and no line; the panel
    // collapsed its whole map region for it.
    const draftStore = {
      _d: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'walk', startDate: '2026-11-30T08:00' }) },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const spot = { name: 'Trailhead', lat: 40.2, lon: -3.5 };
    const calls = [];
    const ml = Object.assign({}, realMapPreviewHtml().mapLeaflet, {
      renderMiniRouteMap() { throw new Error('one place is not a route line'); },
      renderLocationPreview(o) { calls.push(o); return true; }
    });
    const win = runSandbox({ localStorage: draftStore, mapLeaflet: ml });
    const slot = makeNode();
    win.mountTripRouteFull(slot, {
      routeData: { routeName: 'There and back', transportMode: 'walk', waypoints: [spot] }
    });
    const wrap = slot.querySelector('[data-bind="trf-map-wrap"]');
    t.assert(wrap && wrap.hidden !== true,
      'the map region is shown for the trip\u2019s one place (hidden=' + (wrap && wrap.hidden) + ')');
    t.assert(calls.length === 1,
      'and it is drawn by the shared single-location preview (got ' + calls.length + ' draws)');
    t.assert(calls[0] && calls[0].lat === spot.lat && calls[0].lon === spot.lon,
      'centred on that place (got ' + JSON.stringify(calls[0] && { lat: calls[0].lat, lon: calls[0].lon }) + ')');
    t.assert(calls[0] && calls[0].label === 'Trailhead',
      'with the stop\u2019s own name (got ' + (calls[0] && calls[0].label) + ')');
    t.assert(slot.querySelector('[data-bind="trf-map-expand"]').hidden === true,
      'and no full-screen CTA, because there is no larger view of one point');
  });

  await tester.group('5. Waypoint rows carry their cumulative km', (t) => {
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert((rows.match(/class="trf-wp[ "]/g) || []).length === 3,
      'one row per waypoint (got ' + ((rows.match(/class="trf-wp[ "]/g) || []).length) + ')');
    t.assert(rows.indexOf('Trailhead') !== -1 && rows.indexOf('Summit Cabin') !== -1,
      'first and last waypoint names rendered');
    const legs = RouteUiHelpers.computeRouteStats(ROUTE).legs;
    t.assert(legs.length === 3 && rows.indexOf((Math.round(legs[1] * 10) / 10) + ' km') !== -1,
      'each row shows its km-along-route from the shared legs array');
    t.assert(/role="listitem"/.test(rows) && /role="list"/.test(slot.innerHTML),
      'the list carries list/listitem roles');
  });

  // User report 2026-11-21: "it shows starts twice ... it should say Return to
  // start". A loop's last stop is the origin again, so its own name read as a
  // duplicate Start instead of the fact that the trip comes back.
  await tester.group('5b. A loop names its closing stop for what it does', (t) => {
    const LOOP = Object.assign({}, ROUTE, {
      routeId: 'loop-return-fixture',
      waypoints: [
        { lat: 40.00, lon: -3.00, name: 'Trailhead' },
        { lat: 40.20, lon: -3.20, name: 'Summit Cabin' },
        { lat: 40.00, lon: -3.00, name: 'Trailhead' }
      ]
    });
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: LOOP });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert(rows.indexOf('Return to start') !== -1,
      'the closing stop states it is the return to the start');
    t.assert((rows.match(/>Trailhead</g) || []).length === 1,
      'the origin is printed once, not twice under the same name');
    t.assert(rows.indexOf('aria-label="Check in · Return to start') !== -1,
      'and its accessible name uses the same words');
    // A one-way route keeps its destination name — nothing is relabelled just
    // because the row is last.
    const win2 = runSandbox();
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: ROUTE });
    const oneWay = slot2.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert(oneWay.indexOf('Return to start') === -1 && oneWay.indexOf('Summit Cabin') !== -1,
      'a one-way route keeps its destination name');
  });

  // User request 2026-11-21: each stop states the LEG it closes — the elevation
  // from the previous stop and that leg's estimated time.
  await tester.group('5c. Each stop states the leg it closes (elevation + est time)', (t) => {
    const LEGS = Object.assign({}, ROUTE, {
      routeId: 'legs-fixture',
      distance: 12,
      duration: 4 * 3600,
      waypoints: [
        { lat: 40.00, lon: -3.00, name: 'Trailhead', elevation: 1200 },
        { lat: 40.10, lon: -3.10, name: 'Saddle', elevation: 1350 },
        { lat: 40.20, lon: -3.20, name: 'Summit', elevation: 1290 }
      ]
    });
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: LEGS });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert(rows.indexOf('↑ 150 m') !== -1 || rows.indexOf('+150 m') !== -1,
      'a row states the climb from the PREVIOUS stop (got ' + rows.slice(0, 600) + ')');
    t.assert(rows.indexOf('↓ 60 m') !== -1 || rows.indexOf('-60 m') !== -1,
      'and a descent is that leg\u2019s own figure, not the running total from the start');
    t.assert(rows.indexOf('↑ 90 m') === -1 && rows.indexOf('+90 m') === -1,
      'the running total from the trailhead is no longer what the badge prints');
    t.assert(/~\d+h(?: \d+m)?/.test(rows) || /~\d+m/.test(rows),
      'and each leg carries its estimated time (got ' + rows.slice(0, 900) + ')');
    // Three lines now (user request 2026-11-21: "make the rows 3 lines so we
    // can show the elevation if available"): the ground line carries distance
    // and elevation, the time line carries the leg time and schedule.
    t.assert(/trf-wp-meta--geo">[\s\S]*?km[\s\S]*?m/.test(rows),
      'the ground line states the distance and the elevation');
    t.assert(/trf-wp-meta--time">[\s\S]*?~\d/.test(rows),
      'and the time line carries the leg time');
    // Stroke glyphs (user request 2026-11-21): ruler on the distance, mountain
    // on the metres, clock on the estimate — each aria-hidden, the number is
    // the fact.
    t.assert((rows.match(/class="trf-meta-ico" aria-hidden="true"><svg/g) || []).length >= 4,
      'the meta lines carry stroke glyphs (got ' + rows.slice(0, 500) + ')');
    t.assert(/trf-meta-ico" aria-hidden="true"><svg[\s\S]{0,800}?km/.test(rows)
      && /trf-meta-ico" aria-hidden="true"><svg[\s\S]{0,800}?\d+ m/.test(rows),
      'the distance and the elevation each own one');
    t.assert(/\.trf-meta-ico \.ul-ico-svg\{[^}]*width:10px/.test(mjsSrc),
      'and they scale with the 9px meta text');
  });

  // User request 2026-11-21: a stop says so when the user's own POIs are near.
  // The library is READ from its one cache (`td_poi_places`, PoiStore's); this
  // panel never writes it.
  await tester.group('5d. A stop names the user\u2019s own places within walking distance', (t) => {
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: [
        { id: 'p1', name: 'Spring', lat: ROUTE.waypoints[0].lat + 0.0002, lon: ROUTE.waypoints[0].lon + 0.0002 },
        { id: 'p2', name: 'Far hut', lat: 40.5, lon: -3.5 }
      ] }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const win = runSandbox({ localStorage: store });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    // The places block is the ONE statement of that fact (user request
    // 2026-11-27): the meta line no longer repeats "1 POI nearby", so the count
    // is stated by the list the user can tap and nowhere else.
    t.assert(rows.indexOf('POI nearby') === -1,
      'the meta line does not restate the nearby count (got ' + rows.slice(0, 600) + ')');

    t.assert(rows.indexOf('Far hut') === -1,
      'a POI elsewhere in the library is not claimed as nearby');
    const bare = runSandbox({});
    const bareSlot = makeNode();
    bare.mountTripRouteFull(bareSlot, { routeData: ROUTE });
    t.assert(bareSlot.querySelector('[data-bind="trf-wps"]').innerHTML.indexOf('POI nearby') === -1,
      'an empty library prints no claim at all');
  });

  // User request 2026-11-27 (later the same day): the per-stop POI caption was
  // a SECOND statement of what the nearby-places list already says, so it is
  // gone — the list itself moved into the stop that still asks for a check-in,
  // where "what is near me" belongs.
  await tester.group('5e. The nearby places ride the current stop, not a caption per stop', (t) => {
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: [
        { id: 'w1', name: 'Spring', pointType: 'water', lat: ROUTE.waypoints[0].lat + 0.0002, lon: ROUTE.waypoints[0].lon + 0.0002 }
      ] }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const mounts = [];
    const win = runSandbox({
      localStorage: store,
      globalT: (k) => (k === 'panel.map.pointTypeWater' ? 'Water' : null),
      inspector: {
        mountPanel(id, props, opts) { mounts.push({ id, props, opts }); }
      }
    });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert(rows.indexOf('trf-wp-poi') === -1,
      'the per-stop POI caption is gone (got ' + rows.slice(0, 700) + ')');
    t.assert(rows.indexOf('trf-pois trf-pois--in-row') !== -1,
      'the nearby-places box is drawn inside a stop row');
    // The row it rides is the one the walk is standing at: state/check-in sit
    // above the nearby-places box inside that row.
    const firstCtaAt = rows.indexOf('trf-wp-checkin');
    const poisAt = rows.indexOf('trf-pois--in-row');
    t.assert(firstCtaAt !== -1 && poisAt > firstCtaAt,
      'and it rides the row that still asks for a check-in');
    t.assert((rows.match(/trf-pois--in-row/g) || []).length === 1,
      'exactly one row hosts it (got ' + (rows.match(/trf-pois--in-row/g) || []).length + ')');
    // Indented under the stop it belongs to: the class carries the inset rule.
    t.assert(/\.trf-pois--in-row\{[^}]*padding[^}]*border-left/.test(mjsSrc),
      'the list is indented under the stop (left rule + inset)');
    t.assert(/\.trf-wp-poi\{/.test(mjsSrc) === false,
      'and the retired caption has no stylesheet of its own any more');

    // The rows open the SAME read-only map the preview does, framed on the
    // place, through ONE listener on the PANEL: the stop list is re-painted on
    // every check-in, so a listener bound to the box would die with its row.
    slot.fire('click', {
      target: { closest: (sel) => (sel === '[data-trf-poi]' ? { getAttribute: () => '0' } : null) },
      stopPropagation() {}
    });
    t.assert(mounts.length === 1 && mounts[0].id === 'map',
      'a nearby row opens the route map (got ' + JSON.stringify(mounts) + ')');
    t.assert(mounts[0] && mounts[0].props && mounts[0].props.readOnly === true
      && Array.isArray(mounts[0].props.focusPois) && mounts[0].props.focusPois.length === 1
      && Math.abs(mounts[0].props.focusPois[0].lat - (ROUTE.waypoints[0].lat + 0.0002)) < 1e-9,
      'read-only, framed on the place you pressed');
    t.assert(mjsSrc.indexOf("target.closest('[data-trf-poi]')") !== -1
      && /slotEl\.addEventListener\('click'[\s\S]{0,260}\? target\.closest\('\[data-trf-poi\]'\)/.test(mjsSrc),
      'and the listener is delegated on the panel, so a re-paint never drops it');
  });

  // User request 2026-11-27: "include the POI detected" — the places the route
  // passes belong in this panel as their own list, each row a door to the
  // Nearby POIs view. A map pin is not enough: a place that sits ON a stop is
  // deliberately not re-pinned, so the list is what guarantees it is shown.
  await tester.group('5e. The detected places are listed, each a door to Nearby POIs', (t) => {
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: [
        { id: 'p1', name: 'Spring', lat: ROUTE.waypoints[0].lat + 0.0002, lon: ROUTE.waypoints[0].lon + 0.0002 },
        { id: 'p2', name: 'Far hut', lat: 40.5, lon: -3.5 }
      ] }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const opened = [];
    const win = runSandbox({ localStorage: store, inspector: { mountPanel(id, props, opts) { opened.push({ id, props, opts }); } } });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    // The box is inside the stop rows now, so it is read through the rows host
    // (the same route the panel itself takes).
    const rowsHost = slot.querySelector('[data-bind="trf-wps"]');
    const box = rowsHost.querySelector('[data-bind="trf-pois"]');
    t.assert(box && box.hidden === false, 'the section is shown when the rule detects a place');
    const list = rowsHost.querySelector('[data-bind="trf-pois-list"]').innerHTML;
    t.assert(list.indexOf('Spring') !== -1, 'the detected place is listed by name');
    t.assert(list.indexOf('data-trf-poi="0"') !== -1, 'each row is a control carrying its action hook');
    t.assert(list.indexOf('from this stop') !== -1,
      'and states how far the place sits from the stop whose row hosts it');
    t.assert(list.indexOf('from the route') === -1,
      'never a distance to the route under a header that claims the stop');
    t.assert(list.indexOf('Far hut') === -1, 'a place outside the radius is never claimed');

    // Delegated on the PANEL (the rows are re-painted), so the press is fired
    // there — the box is not the listener's home any more.
    slot.fire('click', {
      target: { closest: (sel) => (sel === '[data-trf-poi]' ? {} : null) },
      stopPropagation() {}
    });
    t.assert(opened[0] && opened[0].id === 'map' && opened[0].props && opened[0].props.readOnly === true,
      'pressing a row opens the read-only route map (got ' + JSON.stringify(opened) + ')');
    t.assert(opened[0] && Array.isArray(opened[0].props.focusPois)
      && Math.abs(opened[0].props.focusPois[0].lat - (ROUTE.waypoints[0].lat + 0.0002)) < 1e-9,
      'and frames it on the place, like the map preview does');

    // Nothing detected → the section stays hidden (an empty door is not a fact).
    const bare = runSandbox({});
    const bareSlot = makeNode();
    bare.mountTripRouteFull(bareSlot, { routeData: ROUTE });
    const bareBox = bareSlot.querySelector('[data-bind="trf-wps"]')
      .querySelector('[data-bind="trf-pois"]');
    t.assert(bareBox && bareBox.hidden === true,
      'no detected place → the section stays hidden');
  });

  // User report 2026-12-05: "the POI is not near by the second waypoint, it is
  // like 8km away!". The list rides the stop the walk is heading to, so a place
  // beside the ROUTE — 0,8 km off the line, 7 km before that stop — was listed
  // under a header that claims the stop. The list is now the places near THE
  // STOP (the shared 2 km rule), and it states the distance to that stop.
  await tester.group('5e. A place beside the route is not listed under a stop it never reaches', (t) => {
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: [
        // Beside the Trailhead — this is the stop the box rides.
        { id: 'near', name: 'Spring', pointType: 'water', lat: 40.1002, lon: -3.1002 },
        // Beside the LEG between Trailhead and Canyon View, ~0,8 km off the
        // line and ~7 km from the Trailhead: the case the user reported.
        { id: 'bend', name: 'Far bend', pointType: 'water', lat: 40.155, lon: -3.145 }
      ] }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const win = runSandbox({ localStorage: store });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rowsHost = slot.querySelector('[data-bind="trf-wps"]');
    const box = rowsHost.querySelector('[data-bind="trf-pois"]');
    t.assert(box && box.hidden === false,
      'the stop does have a place beside it, so the box is shown');
    const list = rowsHost.querySelector('[data-bind="trf-pois-list"]').innerHTML;
    t.assert(list.indexOf('Spring') !== -1, 'the place beside the stop is listed');
    t.assert(list.indexOf('Far bend') === -1,
      'a place 7 km from this stop is not claimed as nearby, however close it is to the route');
    t.assert((list.match(/data-trf-poi=/g) || []).length === 1,
      'the list holds exactly the places near the hosting stop (got '
        + (list.match(/data-trf-poi=/g) || []).length + ')');
    t.assert(/data-trf-pois-stop="0"/.test(rowsHost.innerHTML),
      'the box names the stop whose surroundings it lists');
    // The row's badge is the place TYPE, not a generic pin (user report
    // 2026-12-12: every place showed 📍). The water place beside this stop draws
    // the catalog's droplet, in the catalog's water tint.
    t.assert(list.indexOf('\uD83D\uDCCD') === -1,
      'no emoji pin reaches the list');
    t.assert(/class="trf-pois-ico"[^>]*style="color:#38bdf8"/.test(list)
      && /class="trf-pois-ico"[^>]*><svg[\s\S]*?M12 3\.5c3\.2 3\.6 5 6\.4 5 8\.9/.test(list),
      'a typed place draws its own stroke glyph, tinted with its family colour (got '
        + (list.match(/<span class="trf-pois-ico"[^>]*>[\s\S]{0,80}/) || [])[0] + ')');
  });

  // User request 2026-12-08: "we have too many POIs nearby … show just the
  // closest and mention that there are a few more, and click here to see them
  // all". A stop in a town answers with twenty bars and taps, and that wall
  // pushed the check-in the row exists for off the card. The list now states the
  // three CLOSEST and keeps the tail behind one native disclosure — nothing is
  // dropped, and the rows keep their indices for the map press.
  await tester.group('5e. The nearest places are listed, the rest sit behind one disclosure', (t) => {
    const base = ROUTE.waypoints[0];
    // Five places north of the hosting stop, ~100 m apart, so "closest" is a
    // fact the test can name: A is nearest, E is furthest.
    const names = ['A camp', 'B tap', 'C shelter', 'D bar', 'E church'];
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: names.map((name, i) => ({
        id: 'p' + i, name, pointType: 'water',
        lat: base.lat + 0.0009 * (i + 1), lon: base.lon
      })) }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const win = runSandbox({ localStorage: store });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rowsHost = slot.querySelector('[data-bind="trf-wps"]');
    const list = rowsHost.querySelector('[data-bind="trf-pois-list"]').innerHTML;

    const head = list.indexOf('<details');
    t.assert(head !== -1, 'the tail is one disclosure element, not more rows (got '
      + list.slice(0, 400) + ')');
    const shown = list.slice(0, head);
    const rest = list.slice(head);
    t.assert((shown.match(/data-trf-poi=/g) || []).length === 3,
      'three rows are listed outright (got ' + (shown.match(/data-trf-poi=/g) || []).length + ')');
    t.assert((rest.match(/data-trf-poi=/g) || []).length === 2,
      'and the other two are inside it, not dropped');
    t.assert(shown.indexOf('A camp') !== -1 && shown.indexOf('B tap') !== -1
      && shown.indexOf('C shelter') !== -1,
      'the closest three are the ones named (got ' + shown.slice(0, 300) + ')');
    t.assert(shown.indexOf('D bar') === -1 && rest.indexOf('D bar') !== -1,
      'and a further place waits behind the disclosure');
    t.assert(/class="trf-pois-more">See all 5 places</.test(rest),
      'the disclosure states how many places there are (got ' + rest.slice(0, 200) + ')');
  });

  // User report 2026-11-27: "here it is showing the route and the POIs. but if
  // I tap it shows the map full modal … but the POIs are not showing". The
  // drill-in travels with the SAME places the preview drew — as `focusPois`,
  // never as waypoints, so opening the map cannot invent a stop for each.
  await tester.group('5e. The full map carries the places the preview drew', (t) => {
    const store = {
      _d: { td_poi_places: JSON.stringify({ pois: [
        { id: 'p1', name: 'Spring', pointType: 'water', lat: ROUTE.waypoints[0].lat + 0.0002, lon: ROUTE.waypoints[0].lon + 0.0002 },
        { id: 'p2', name: 'Far hut', lat: 40.5, lon: -3.5 }
      ] }) },
      getItem(k) { return this._d[k] || null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const opened = [];
    const win = runSandbox({
      localStorage: store,
      atOpenCanvasMapReadOnly: (canvas, fallback, route, opts) => {
        opened.push({ canvas, fallback, route, opts });
        return true;
      }
    });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    slot.querySelector('[data-bind="trf-map-expand"]').fire('click', { stopPropagation() {} });
    t.assert(opened.length === 1, 'the press opens the host\u2019s read-only map');
    const openedOpts = opened[0] && opened[0].opts;
    const focus = (openedOpts && Array.isArray(openedOpts.focusPois)) ? openedOpts.focusPois : [];
    t.assert(focus.length === 1,
      'it carries the detected place (got ' + JSON.stringify(focus) + ')');
    t.assert(focus[0] && Math.abs(focus[0].lat - (ROUTE.waypoints[0].lat + 0.0002)) < 1e-9,
      '...at the coordinate the list names');
    t.assert(focus[0] && focus[0].name === 'Spring', '...with its name');
    t.assert(focus[0] && focus[0].pointType === 'water',
      '...and its type, so the pin is not a blank dot');
    t.assert(opened[0].route && Array.isArray(opened[0].route.waypoints)
      && opened[0].route.waypoints.length === 3,
      'the route still travels with it');

    // Nothing detected → no `focusPois` at all, so the map keeps its own empty
    // viewer (no invented places). The opts object itself now also carries the
    // route-live knobs (the map opens with the on-route HUD from a live trip),
    // so "no places" is asserted on the key that means places.
    const bareOpened = [];
    const bare = runSandbox({
      atOpenCanvasMapReadOnly: (canvas, fallback, route, opts) => {
        bareOpened.push({ route, opts });
        return true;
      }
    });
    const bareSlot = makeNode();
    bare.mountTripRouteFull(bareSlot, { routeData: ROUTE });
    bareSlot.querySelector('[data-bind="trf-map-expand"]').fire('click', { stopPropagation() {} });
    const bareOpts = bareOpened[0] && bareOpened[0].opts;
    t.assert(bareOpened.length === 1
      && (!bareOpts || bareOpts.focusPois === undefined),
      'no detected place → no focusPois is handed over');
    t.assert(bareOpts && bareOpts.routeLive && bareOpts.routeLive.routeLive === true,
      'the same press still asks for on-route mode');
  });

  await tester.group('6. The map is the canonical private-host contract', (t) => {
    const seam = realMapPreviewHtml();
    const calls = [];
    const mapLeaflet = Object.assign({}, seam.mapLeaflet, {
      renderMiniRouteMap(o) { calls.push(o); return true; },
      destroyMiniRouteMap() {}
    });
    const win = runSandbox({ mapLeaflet });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });

    const wrap = slot.querySelector('.trf-map');
    t.assert(wrap.innerHTML.indexOf('mp-cond-map map-readonly trf-map-host') !== -1,
      'the host is the canonical preview markup + this panel\'s hook');
    t.assert(wrap.innerHTML.indexOf('id="map-inline-container"') === -1,
      'a private preview does not grow a second #map-inline-container');
    t.assert(/aria-label="/.test(wrap.innerHTML),
      'the host carries an accessible name');
    t.assert(wrap.innerHTML.indexOf('trf-map-empty') !== -1,
      'the offline explanation ships alongside the host');
    t.assert(calls.length === 1, 'renderMiniRouteMap was called exactly once');
    t.assert(calls[0] && calls[0].host != null, 'it was handed the host element');
    t.assert(calls[0] && Array.isArray(calls[0].points) && calls[0].points.length === 3,
      'it was handed the route points');
    t.assert(calls[0] && Array.isArray(calls[0].fitPadding),
      'it was handed the fit padding (the panel owns its framing)');
    // The STOPS, resolved by the one shared rule — the panel pins them on the
    // line instead of drawing the ends alone (user request).
    t.assert(calls[0] && Array.isArray(calls[0].stops) && calls[0].stops.length === 3,
      'it was handed the route\u2019s stops, so they can be pinned on the line');
    t.assert(calls[0].stops[1].lat === 40.20 && calls[0].stops[1].index === 1
      && calls[0].stops[1].role === 'waypt' && calls[0].stops[1].snapped === false,
      'each stop arrives resolved (position + role + its own ordinal); without geometry it '
        + 'keeps its own coordinate: ' + JSON.stringify(calls[0].stops[1]));

    // Degraded env: no shared map module → NO host, just the explanation.
    const bare = runSandbox({ mapLeaflet: null });
    const bareSlot = makeNode();
    bare.mountTripRouteFull(bareSlot, { routeData: ROUTE });
    const bareWrap = bareSlot.querySelector('.trf-map');
    t.assert(bareWrap.innerHTML.indexOf('trf-map-host') === -1,
      'no map module → no host at all (never a bespoke div the box rules miss)');
    t.assert(bareWrap.innerHTML.indexOf('trf-map-empty') !== -1,
      'the degraded env keeps the offline explanation');
  });

  await tester.group('7. Check-in marks come from the real store', (t) => {
    // One waypoint already recorded for this route's bucket.
    const g = loadWaypointCheckins(null);
    const WC = g.WC;
    const firstId = WC.waypointId(ROUTE.waypoints[0], 0);
    // Records are bucketed per route — the panel reads the same routeKey
    // (`data.routeId`), so an unscoped seed would be filtered out.
    WC.saveCheckins([{ wpId: firstId, timestamp: Date.now(), routeKey: ROUTE.routeId }], g.localStorage);

    const win = runSandbox({ WaypointCheckins: WC, localStorage: g.localStorage });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert(rows.indexOf('trf-wp--done') !== -1, 'the recorded waypoint carries the done state');
    t.assert(rows.indexOf('trf-wp--current') !== -1, 'the pointer marks the next waypoint as current');
    t.assert(rows.indexOf('Checked in') !== -1, 'the done row names its state');
    const sub = slot.querySelector('[data-bind="trf-sub"]').textContent;
    t.assert(sub.indexOf('1/3') !== -1, 'the subline reports the progress (got ' + JSON.stringify(sub) + ')');
  });

  await tester.group('10. The map line is the CALCULATED geometry, not the stop hops', (t) => {
    const seam = realMapPreviewHtml();
    const calls = [];
    const mapLeaflet = Object.assign({}, seam.mapLeaflet, {
      renderMiniRouteMap(o) { calls.push(o); return true; },
      destroyMiniRouteMap() {}
    });
    const win = runSandbox({ mapLeaflet });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTED });
    t.assert(calls.length === 1, 'the routed trip draws its map');
    const pts = calls[0].points;
    t.assert(pts.length === GEO.length,
      'every geometry vertex is drawn (got ' + pts.length + ', want ' + GEO.length + ')');
    t.assert(pts[1].lat === GEO[1][1] && pts[1].lon === GEO[1][0],
      'GeoJSON [lon,lat] resolves to { lat, lon } in route order');
    t.assert(!(pts.length === ROUTE.waypoints.length && pts[1].lat === ROUTE.waypoints[1].lat),
      'the line is NOT the three-stop straight chain');
    // The pins follow the same authority: with geometry, a stop sits on the
    // vertex the route passes through rather than on the coordinate typed.
    t.assert(calls[0].stops.length === 3 && calls[0].stops[1].snapped === true,
      'a stop on a calculated route is placed ON the line (snapped), not beside it');
    t.assert(calls[0].stops[0].role === 'origin' && calls[0].stops[2].role === 'dest',
      'the ends keep their roles, so only the stops between them become pins');

    // Real geometry with no located stops: still a route, still drawn.
    const headless = Object.assign({}, ROUTED, {
      waypoints: [{ name: 'Trailhead' }, { name: 'Summit Cabin' }]
    });
    const win2 = runSandbox({ mapLeaflet });
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: headless });
    t.assert(slot2.querySelector('[data-bind="trf-empty"]').style.display !== 'block',
      'located-less stops do not suppress a calculated track');
    t.assert(slot2.querySelector('[data-bind="trf-wps"]').innerHTML.indexOf('trf-wp-checkin') !== -1,
      'and the stops are still listed (and checkable)');
  });

  await tester.group('11. Check in a stop from this panel', (t) => {
    const g = loadWaypointCheckins(null);
    const WC = g.WC;
    const win = runSandbox({ WaypointCheckins: WC, localStorage: g.localStorage });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const rows = () => slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    t.assert((rows().match(/class="trf-wp-checkin[ "]/g) || []).length === 3,
      'every stop that is not checked in offers the action');
    t.assert(rows().indexOf('data-trf-wp-idx="1"') !== -1,
      'and each action names the stop it belongs to');
    t.assert(/aria-label="Check in · Canyon View(?: — [^"]*)?"/.test(rows()),
      'the accessible name starts with the visible label (WCAG 2.5.3)');
    // The foot carries the tone; the "You are here" state chip is hidden for the current stop.
    t.assert(/data-trf-wp-tone="now"/.test(rows()), 'the current stop’s foot carries its tone');
    t.assert(!/data-trf-wp-tone="now"[^>]*>\s*<span class="trf-wp-state"/.test(rows()),
      'the current stop does not show the "You are here" state chip');

    // Out of order is refused (user request 2026-11-21: "don't allow check in
    // the next check in row if the first one hasn't been checked in") — on the
    // row itself, and in the seam behind it.
    t.assert(/data-trf-wp-idx="1" disabled aria-disabled="true"/.test(rows()),
      'a stop whose predecessor is un-checked offers no action');
    t.assert(slot._trfCheckIn(1) === false,
      'and the seam refuses the write it cannot order');
    t.assert(WC.loadCheckins(g.localStorage, ROUTE.routeId).length === 0,
      'nothing was recorded out of order');

    t.assert(slot._trfCheckIn(0) === true, 'the origin records first');
    t.assert(rows().indexOf('data-trf-wp-idx="1" disabled') === -1,
      'and the next stop becomes checkable');
    t.assert(slot._trfCheckIn(1) === true, 'then the next stop reports success');
    const stored = WC.loadCheckins(g.localStorage, ROUTE.routeId);
    t.assert(stored.length === 2, 'both records land in this route\u2019s bucket');
    const second = stored.filter((r) => r.wpId === WC.waypointId(ROUTE.waypoints[1], 1))[0];
    t.assert(second && second.lat === ROUTE.waypoints[1].lat && second.lon === ROUTE.waypoints[1].lon,
      'carrying the stop\u2019s own coordinates (the pace engine needs them)');
    t.assert(rows().indexOf('data-trf-wp-idx="1"') === -1,
      'the checked stop no longer offers the action (no duplicate records)');
    t.assert(rows().indexOf('trf-wp--done') !== -1 && rows().indexOf('trf-wp--current') !== -1,
      'it reads as done and the pointer advances');
    t.assert((rows().match(/class="trf-wp-checkin[ "]/g) || []).length === 1,
      'the last stop still offers its action');
    t.assert(slot.querySelector('[data-bind="trf-sub"]').textContent.indexOf('2/3') !== -1,
      'the progress subline advances without a remount');
    // The map instance is NOT rebuilt by a check-in: the rows are re-rendered in
    // place and the track is UPDATED in place (renderMiniRouteMap reuses its
    // host), so the panel never remounts and the preview is never rebuilt.
    t.assert(/slotEl\._trfCheckIn = checkIn/.test(mjsSrc)
      && /renderRows\(\);\s*\n\s*refreshMapTrack\(\);\s*\n\s*return true;/.test(mjsSrc),
      'a check-in re-renders the rows and repaints the track in place, never remounting the panel');

    // No store in this boot: report failure, never throw.
    const bare = runSandbox({ WaypointCheckins: null });
    const bareSlot = makeNode();
    bare.mountTripRouteFull(bareSlot, { routeData: ROUTE });
    t.assert(bareSlot._trfCheckIn(0) === false,
      'without the shared store the action reports failure instead of throwing');
  });

  await tester.group('12. Route details — collapsed by default, shared step list', (t) => {
    const win = runSandbox({});
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTED });
    const details = slot.querySelector('[data-bind="trf-details"]');
    const bodyEl = slot.querySelector('[data-bind="trf-details-body"]');
    t.assert(details.hidden === false, 'a calculated route offers the disclosure');
    t.assert(bodyEl.hidden === true, 'and it starts COLLAPSED');
    t.assert(slot.querySelector('[data-bind="trf-details-count"]').textContent === '3 steps',
      'the control says how much is behind it');

    const body = bodyEl.innerHTML;
    t.assert(/<ol class="trf-step-list">/.test(body)
      && (body.match(/class="trf-step-row"/g) || []).length === 3,
      'the shared renderer produced one row per step inside a semantic <ol>');
    t.assert(/class="trf-step-num" aria-hidden="true">1</.test(body),
      'the rows are numbered');
    t.assert(body.indexOf('Head north on the ridge trail') !== -1 && body.indexOf('<b>') === -1,
      'a provider\u2019s markup is stripped before it reaches the DOM');
    t.assert(/class="trf-step-dist">640 m</.test(body) && /class="trf-step-dist">1.3 km</.test(body),
      'each row carries its own distance in the shared units');

    t.assert(typeof slot._trfToggleDetails === 'function' && slot._trfToggleDetails() === true
      && bodyEl.hidden === false,
      'expanding reveals the list');
    t.assert(slot._trfToggleDetails() === false && bodyEl.hidden === true,
      'and collapsing hides it again');
    t.assert(/aria-expanded="false"[^>]*aria-controls="trf-details-body"/.test(mjsSrc)
      && /setAttribute\('aria-expanded', opening \? 'true' : 'false'\)/.test(mjsSrc),
      'the control carries its state to assistive tech');

    // No calculated route ⇒ no disclosure at all (never an empty box).
    const plain = runSandbox({});
    const plainSlot = makeNode();
    plain.mountTripRouteFull(plainSlot, { routeData: ROUTE });
    t.assert(plainSlot.querySelector('[data-bind="trf-details"]').hidden === true,
      'a route with no calculated steps hides the whole section');
  });

  await tester.group('8. Unmount tears the map down and clears the slot', (t) => {
    let destroyed = 0;
    const seam = realMapPreviewHtml();
    const mapLeaflet = Object.assign({}, seam.mapLeaflet, {
      renderMiniRouteMap() { return true; },
      destroyMiniRouteMap() { destroyed++; }
    });
    const win = runSandbox({ mapLeaflet });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    t.assert(slot.innerHTML.length > 0, 'precondition: mounted');
    win.unmountTripRouteFull(slot);
    t.assert(destroyed === 1, 'the private Leaflet instance was destroyed (no leak)');
    t.assert(slot.innerHTML === '', 'slot cleared after unmount');
  });

  await tester.group('9. Reads the live assembler when no routeData is passed', (t) => {
    const win = runSandbox({ activeRoute: () => ROUTE });
    const slot = makeNode();
    win.mountTripRouteFull(slot, {});
    t.assert(slot.querySelector('[data-bind="trf-route"]').textContent === 'Cascade Ridge Loop',
      'globalGetActiveTripRoute() is the fallback data path');
  });

  await tester.group('10. A stop pin on ANY private preview lands on its row here', (t) => {
    // The pins live on other surfaces' maps (the trip designer's preview card)
    // as often as on this panel's own, so the destination cannot be wired per
    // host: one document-level listener answers every preview, and the sheet
    // is opened only when it is not already up.
    const rowTwo = stopRowDouble(2, {});
    const rowThree = stopRowDouble(3, { checkedIn: true });
    const doc = documentDouble([panelRootDouble([rowTwo, rowThree])]);
    let opened = 0;
    const win = runSandbox({
      document: doc,
      openFullPanel(name) { opened++; return name === 'TripRoute'; }
    });

    t.assert(typeof doc.listeners['td-stop-pin-click'] === 'function',
      'the panel owns ONE listener for every private preview\u2019s pins');

    // ── The sheet is already up: reveal in place, do NOT remount it. A
    // remount would rebuild the Leaflet preview the user is looking at.
    doc.press({ ordinal: 3, index: 2, name: 'Summit Cabin' });
    t.assert(opened === 0, 'a visible panel is not remounted to reach its own row');
    t.assert(rowThree.scrollCalls.length === 1 && rowThree.scrollCalls[0].block === 'center',
      'the pressed stop\u2019s row is brought into view');
    t.assert(typeof rowThree.style.background === 'string' && rowThree.style.background !== '',
      'the row is flashed so the eye can find it');
    t.assert(rowTwo.scrollCalls.length === 0, 'no other row is moved');

    // ── A stop that has not been checked in yet: the focus lands on its OWN
    // check-in, which is the whole point of the press ("...and check-in").
    doc.press({ ordinal: 2 });
    t.assert(rowTwo.btnFocusCalls === 1 && rowTwo.focusCalls === 0,
      'the reveal hands the focus to that row\u2019s check-in action');

    // ── A stop already checked in has no button, so the row takes the focus
    // rather than the press landing on nothing.
    t.assert(rowThree.btnFocusCalls === 0,
      'an already checked-in stop offers no check-in to focus');
    const threeFocusBefore = rowThree.focusCalls;
    doc.press({ ordinal: 3 });
    t.assert(rowThree.focusCalls === threeFocusBefore + 1 && rowThree.attr.tabindex === '-1',
      'the checked-in row itself takes the focus (reachable, not skipped)');

    // ── Not mounted: open the canonical sheet, then reveal. mountPanel()
    // mounts synchronously, so the rows exist by the time it returns.
    const fresh = stopRowDouble(4, {});
    const lateDoc = documentDouble([]);
    const lateWin = runSandbox({
      document: lateDoc,
      openFullPanel() {
        lateDoc.querySelectorAll = (sel) => (sel === '[data-panel-name="trip-route"]'
          ? [panelRootDouble([fresh])] : []);
        return true;
      }
    });
    lateDoc.press({ ordinal: 4, index: 3, name: 'Ridge camp' });
    t.assert(fresh.btnFocusCalls === 1 && fresh.scrollCalls.length === 1,
      'a pin pressed with the sheet closed opens it AND reveals the row');
    t.assert(typeof lateWin.mountTripRouteFull === 'function', 'precondition: the module loaded');

    // ── A stale preview naming a row this panel no longer carries still
    // reaches for the sheet — the route may simply have moved under it.
    let staleOpens = 0;
    const staleDoc = documentDouble([panelRootDouble([stopRowDouble(2, {})])]);
    runSandbox({ document: staleDoc, openFullPanel() { staleOpens++; return false; } });
    staleDoc.press({ ordinal: 99 });
    t.assert(staleOpens === 1, 'an ordinal no row carries asks for the sheet instead of guessing');

    // ── An announcement that names nothing at all is not a navigation, and a
    // refused open must be silent rather than half-done.
    let badOpens = 0;
    let badReveals = 0;
    const badDoc = documentDouble([panelRootDouble([
      stopRowDouble(2, {}), stopRowDouble(3, {})
    ])]);
    badDoc.querySelectorAll = (sel) => {
      const roots = sel === '[data-panel-name="trip-route"]'
        ? [panelRootDouble([stopRowDouble(2, {}), stopRowDouble(3, {})])] : [];
      return roots;
    };
    const bare = runSandbox({ document: badDoc, openFullPanel() { badOpens++; return false; } });
    badDoc.press(undefined);            // no detail at all
    badDoc.press({ name: 'Summit' });   // a name with no ordinal
    t.assert(badOpens === 0 && badReveals === 0 && typeof bare.mountTripRouteFull === 'function',
      'an announcement that names no stop navigates nowhere');
    const refusedDoc = documentDouble([panelRootDouble([stopRowDouble(1, {})])]);
    const refused = runSandbox({ document: refusedDoc, openFullPanel() { return false; } });
    refusedDoc.press({ ordinal: 7 });
    t.assert(refusedDoc.listeners['td-stop-pin-click'] !== undefined
      && typeof refused.mountTripRouteFull === 'function',
      'a refused open does not throw or lose the listener');

    // ── The press is an ENHANCEMENT, not a control: the pin keeps its
    // annotation role, and the keyboard path is the row list.
    t.assert(/role', 'img'/.test(fs.readFileSync(
      path.join(WIDGET_DIR, '..', '..', '..', 'js', 'components', 'map-leaflet', 'preview.mjs'), 'utf8')),
      'the chip stays an annotation (the press is a pointer shortcut, not a control)');
    t.assert(typeof win.mountTripRouteFull === 'function', 'precondition: the module loaded');
  });

  await tester.group('10b. The covered track ends at the last CHECK-IN, never the next stop', (t) => {
    // User request: "a live trip shows the track actually behind the user".
    // The panel used to take the vertex of the CANONICAL POINTER — the first
    // waypoint with no check-in, i.e. the one still AHEAD — so the leg being
    // walked was painted as already behind the user. The rule is the ONE shared
    // one (RouteUiHelpers.routeCoveredEndIndex), and this pins the panel's side
    // of it: which index it hands the shared drawing seam.
    const seam = realMapPreviewHtml();
    const calls = [];
    const mapLeaflet = Object.assign({}, seam.mapLeaflet, {
      renderMiniRouteMap(o) { calls.push(o); return true; },
      destroyMiniRouteMap() {}
    });
    const last = () => calls[calls.length - 1].coveredEndIndex;
    // Five geometry vertices, with the three stops sitting on 0 / 2 / 4 via the
    // router's own way_points index (routeStopPositions trusts an exact match),
    // so each stop has ONE unambiguous vertex and the assertions can name it.
    const coords = [[-3.10, 40.10], [-3.25, 40.20], [-3.40, 40.30], [-3.55, 40.45], [-3.70, 40.60]];
    const trip = Object.assign({}, ROUTE, {
      routeFeature: {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: { way_points: [0, 2, 4] }
      },
      waypoints: [
        { lat: 40.10, lon: -3.10, name: 'Trailhead' },
        { lat: 40.30, lon: -3.40, name: 'Canyon View' },
        { lat: 40.60, lon: -3.70, name: 'Summit Cabin' }
      ]
    });
    const mountWith = (checkins) => {
      const g = loadWaypointCheckins(null);
      if (checkins.length) {
        g.WC.saveCheckins(checkins.map((wpId) => ({ wpId, timestamp: Date.now(), routeKey: trip.routeId })), g.localStorage);
      }
      const win = runSandbox({ mapLeaflet, WaypointCheckins: g.WC, localStorage: g.localStorage });
      const slot = makeNode();
      win.mountTripRouteFull(slot, { routeData: trip });
      return g;
    };
    const idOf = (i) => {
      const g = loadWaypointCheckins(null);
      return g.WC.waypointId(trip.waypoints[i], i);
    };

    mountWith([]);
    t.assert(calls.length === 1 && last() === -1,
      'with nothing checked in there is no split — the route is the route (got ' + last() + ')');

    mountWith([idOf(0)]);
    t.assert(last() === 0,
      'a check-in at the origin ends the covered track on vertex 0 (got ' + last() + ')');

    // THE BUG: two check-ins means the user has walked origin → stop 2, so the
    // covered track must end on vertex 2. The retired rule answered with the
    // NEXT stop's vertex (4 — the destination), i.e. it claimed the leg they
    // were still walking was already behind them.
    mountWith([idOf(0), idOf(1)]);
    t.assert(last() === 2,
      'the covered track ends on the stop the user LAST reached, not the next one (got ' + last() + ')');
    t.assert(last() !== 4, 'and never on the destination while it is still ahead');

    // Every stop checked in: nothing is left, so the whole line reads covered
    // (the seam's last-vertex answer) rather than a dashed tail behind the end.
    mountWith([idOf(0), idOf(1), idOf(2)]);
    t.assert(last() === coords.length - 1,
      'a completed trip is covered to the last vertex (got ' + last() + ')');

    // Out-of-order records still mean "the furthest stop reached": the rule
    // reads the CHECK-INS, not the order they arrived in.
    mountWith([idOf(1), idOf(0)]);
    t.assert(last() === 2, 'the furthest check-in decides, whatever order it was logged in');
  });

  // User request 2026-11-21: the route pane ends a trip where the user is
  // looking. The same two presses the Active Trip footer offers, on the panel
  // that shows the stops — and hidden until the trip is actually active.
  await tester.group('13. Live-trip exits — Take a break and Stop trip here too', (t) => {
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const foot = slot.querySelector('[data-bind="trf-foot"]');
    t.assert(foot && /class="atf-foot-actions trf-foot"/.test(slot.innerHTML),
      'the exits are one footer row inside the live block');
    t.assert(slot.querySelector('#trf-foot-break') != null && slot.querySelector('#trf-foot-stop') != null,
      'both presses are present, under the ids the footer uses');
    t.assert(/atf-foot-break[^>]*aria-pressed="false"/.test(slot.innerHTML),
      'the break states it is not running');
    t.assert(!/id="atf-foot-break"/.test(slot.innerHTML) && !/id="atf-foot-stop"/.test(slot.innerHTML),
      'the pane IDs are pane-scoped, so the panel footer keeps the only atf-foot-* nodes');
    t.assert(/atf-foot-break[^>]*aria-label="Take a break[^"]*"/.test(slot.innerHTML)
      && /atf-foot-stop[^>]*aria-label="Stop trip — every record is kept"/.test(slot.innerHTML),
      'each accessible name starts with its visible label (WCAG 2.5.3)');
    t.assert(foot.hidden === true,
      'a trip that has not started offers neither press');
    t.assert(typeof slot._trfRenderFoot === 'function',
      'one render seam re-reads the break state, so the row cannot go stale');
    t.assert(/\.trf-foot \.atf-sub-btn\{[^}]*min-height:44px/.test(mjsSrc),
      'both keep a 44px target');
    t.assert(/\.trf-foot \.atf-sub-btn:focus-visible/.test(mjsSrc),
      'and show keyboard focus');
    t.assert(/globalShowConfirmDialogV2/.test(mjsSrc) && /TripLifecycle/.test(mjsSrc),
      'Stop trip goes through the shared confirmation and the lifecycle seam');
    t.assert(/activeTripBreak/.test(mjsSrc) && /toggleTripBreak/.test(mjsSrc),
      'the break reads and writes the ONE break store');
  });

  // User request 2026-11-21: "allow me to undo a checked in. but only
  // respecting the order". A check-in is a chain, so only the stop the walk
  // LAST reached can be taken back — and the seam refuses an earlier one even
  // when the button is not on screen, because a disabled control is not a rule.
  await tester.group('14. Undo a check-in — only the last stop the walk reached', (t) => {
    const g = loadWaypointCheckins(null);
    const win = runSandbox({ WaypointCheckins: g.WC, localStorage: g.localStorage });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    // The rows are re-rendered IN PLACE on their own node, so the undo control
    // is read from there (the slot's own innerHTML keeps the first paint).
    const html = () => {
      const el = slot.querySelector('[data-bind="trf-wps"]');
      return String((el && el.innerHTML) || slot.innerHTML || '');
    };
    t.assert(html().indexOf('data-trf-wp-undo=') === -1,
      'nothing checked in, nothing to undo');
    slot._trfCheckIn(0);
    t.assert((html().match(/data-trf-wp-undo=/g) || []).length === 1,
      'the stop just reached offers undo');
    t.assert(/data-trf-wp-undo="0"/.test(html()), 'and it is that stop');
    t.assert(/data-trf-wp-undo="0"[^>]*aria-label="Undo the last check-in · /.test(html()),
      'the control names the stop it takes back');

    slot._trfCheckIn(1);
    t.assert(/data-trf-wp-undo="1"/.test(html()) && !/data-trf-wp-undo="0"/.test(html()),
      'after a later check-in only the newest stop can be undone');
    t.assert(slot._trfUndoCheckIn(0) === false,
      'an earlier stop is refused by the seam, not only hidden');
    t.assert(/data-trf-wp-undo="1"/.test(html()), 'the refusal changed nothing');
    t.assert(slot._trfUndoCheckIn(1) === true, 'the last stop comes back');
    t.assert(/data-trf-wp-undo="0"/.test(html()) && !/data-trf-wp-undo="1"/.test(html()),
      'and the stop before it is now the newest record');
    t.assert(slot._trfUndoCheckIn(0) === true, 'undo walks back the chain one stop at a time');
    t.assert(html().indexOf('data-trf-wp-undo=') === -1, 'and stops offering undo once empty');
    t.assert(/\.trf-wp-undo\{[^}]*cursor:pointer/.test(mjsSrc)
      && /\.trf-wp-undo:focus-visible/.test(mjsSrc),
      'the control shows keyboard focus');
    // User report 2026-12-05: "the undo cta height is too much — make it as
    // narrow in terms of height as possible". The face is chip-height, and the
    // 44px target survives as the inset pseudo-element rather than as the face.
    var undoRule = (mjsSrc.match(/\.trf-wp-undo\{[^}]*\}/) || [''])[0];
    t.assert(/min-height:26px/.test(undoRule),
      'the undo face is as short as the status chip beside it (got ' + undoRule + ')');
    var undoFloors = mjsSrc.match(/\.trf-wp-undo\{[^}]*min-height:[^;}]*/g) || [];
    t.assert(undoFloors.length === 1,
      'ONE rule owns the undo\u2019s size, so a later override cannot grow it back (got '
        + undoFloors.length + ')');
    t.assert(/\.trf-wp-undo::after\{[^}]*inset:-9px -6px/.test(mjsSrc),
      'and the 44px touch target is the inset pseudo-element, not the visible face');
    t.assert(/removeCheckin/.test(mjsSrc) && /saveCheckins/.test(mjsSrc),
      'the undo writes through the ONE check-in store');
  });

  // User request 2026-11-21: "if checked in a waypoint, change the color of the
  // done waypoint polyline in the map ... and show what it is next". The walked
  // half turns the done green, the split moves with the store, and the key under
  // the map names the colours and the stop ahead.
  await tester.group('15. The walked track turns done-green, and the key says what is next', (t) => {
    const previewSrc = fs.readFileSync(
      path.join(WIDGET_DIR, '..', '..', '..', 'js', 'components', 'map-leaflet', 'preview.mjs'), 'utf8');
    t.assert(/ROUTE_TRACK_COVERED_COLOR = '#10b981'/.test(previewSrc),
      'the covered track is the app success green');
    t.assert(/covered\.setStyle\(\{ color: ROUTE_TRACK_COVERED_COLOR/.test(previewSrc),
      'and every covered polyline is repainted that colour');
    t.assert(/\.trf-legend-dash\{[^}]*border-top:2px solid #10b981/.test(mjsSrc)
      && /\.trf-legend-dash--ahead\{[^}]*dashed/.test(mjsSrc),
      'the key swatches match the map: solid green walked, dashed ahead');

    const seam = realMapPreviewHtml();
    const splits = [];
    const mapLeaflet = Object.assign({}, seam.mapLeaflet, {
      renderMiniRouteMap(opts) { splits.push(opts.coveredEndIndex); return true; }
    });
    const g = loadWaypointCheckins(null);
    const win = runSandbox({ mapLeaflet, WaypointCheckins: g.WC, localStorage: g.localStorage });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const legend = slot.querySelector('[data-bind="trf-legend"]');
    t.assert(legend && /trf-legend-dash/.test(legend.innerHTML) && /trf-legend-bar/.test(legend.innerHTML),
      'the map key renders its bar and swatches');
    t.assert(/Ahead/.test(legend.innerHTML), 'it names the ground ahead');
    t.assert(!/Checked in/.test(legend.innerHTML),
      'and withholds the walked swatch until something is actually walked');
    t.assert(/Next: /.test(legend.innerHTML), 'and names the stop that is next');

    slot._trfCheckIn(0);
    slot._trfCheckIn(1);
    t.assert(/Checked in/.test(legend.innerHTML), 'the walked swatch appears with the green line');
    t.assert(splits.length >= 3, 'the track is re-drawn on each check-in, not only on mount');
    t.assert(splits.some((v) => typeof v === 'number' && v > 0),
      'and the split moves into the route as stops are reached');
    t.assert(/Next: /.test(legend.innerHTML) && !/All stops checked in/.test(legend.innerHTML),
      'the key follows the check-ins');
    t.assert(/\.trf-legend-next\{/.test(mjsSrc) && /legendNext/.test(mjsSrc),
      'the next stop is stated in the key');
  });

  // Audit 2026-11-21: the pane knew the route and the check-ins but made the
  // reader subtract the last row from the tiles to learn what was left. It now
  // states the remaining distance, time and stops, and drops the "Ahead" key
  // once nothing is ahead.
  await tester.group('18. What is left to walk is stated, not derived', (t) => {
    const g = loadWaypointCheckins(null);
    const win = runSandbox({ WaypointCheckins: g.WC, localStorage: g.localStorage });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    const remainEl = slot.querySelector('[data-bind="trf-remain"]');
    t.assert(remainEl && /role="status"/.test(mjsSrc), 'the line is a live status region');
    t.assert(/km/.test(remainEl.textContent) && /left/.test(remainEl.textContent)
      && /stops to go/.test(remainEl.textContent),
      'it states distance, time and stops in one answer (got ' + JSON.stringify(remainEl.textContent) + ')');

    const rowsEl = slot.querySelector('[data-bind="trf-wps"]');
    const legend = slot.querySelector('[data-bind="trf-legend"]');
    t.assert(/Ahead/.test(legend.innerHTML), 'while stops remain the key names the ground ahead');

    // What the walk is about to cost: the stop still ahead states the leg it
    // is about to close, and once nothing is ahead the line goes away.
    t.assert(/(Next leg|tripRoute\.nextLeg): [^<]*km/.test(rowsEl.innerHTML),
      'the stop ahead states the leg it is about to close');

    slot._trfCheckIn(0);
    slot._trfCheckIn(1);
    t.assert(/1 stop to go/.test(remainEl.textContent),
      'the count follows the check-ins (got ' + JSON.stringify(remainEl.textContent) + ')');
    slot._trfCheckIn(2);
    t.assert(/Trip complete/.test(remainEl.textContent), 'and a finished chain says so');
    t.assert(/trf-remain--done/.test(remainEl.className), 'in the done tone');
    t.assert(!/Ahead/.test(legend.innerHTML), 'the key drops the empty half once nothing is ahead');
    t.assert(!/(Next leg|tripRoute\.nextLeg)/.test(rowsEl.innerHTML),
      'and no row states a leg that is not there');
    t.assert(/\.trf-remain\{[^}]*font-variant-numeric:tabular-nums/.test(mjsSrc),
      'the figures use tabular numerals, so they do not jump as they change');
  });

  // Audit 2026-11-21: one position model. The pane, the Active Trip progress bar
  // and the companion card all read RouteUiHelpers.routeProgressEstimate, so the
  // walker sits at one kilometre mark — confirmed at a check-in, clock-estimated
  // inside the leg being walked, never past the next stop.
  await tester.group('19. One position model for "where am I"', (t) => {
    const H = RouteUiHelpers;
    const legs = [0, 5, 10];
    const wps = [{ lat: 40.1, lon: -3.1 }, { lat: 40.2, lon: -3.2 }, { lat: 40.3, lon: -3.3 }];
    const nowMs = 1700000000000;
    const base = {
      legs: legs, routeDist: 10, routeDuration: 3600, waypoints: wps,
      wpId: (wp, i) => 'wp-' + i, nowMs: nowMs
    };
    const mid = H.routeProgressEstimate(Object.assign({}, base, {
      // Half of the 30-minute leg (the leg is half the 1-hour route).
      lastDoneIdx: 0, checkins: [{ wpId: 'wp-0', timestamp: nowMs - 900000 }]
    }));
    t.assert(mid.isEstimate && Math.abs(mid.km - 2.5) < 0.001,
      'half the leg time is half the leg: 2.5 km (got ' + mid.km + ')');

    const late = H.routeProgressEstimate(Object.assign({}, base, {
      lastDoneIdx: 0, checkins: [{ wpId: 'wp-0', timestamp: nowMs - 8 * 3600000 }]
    }));
    t.assert(late.isEstimate && late.km > 4.9 && late.km < 5,
      'a stalled walker stops just short of the next stop (got ' + late.km + ')');

    const confirmed = H.routeProgressEstimate(Object.assign({}, base, {
      lastDoneIdx: 0, checkins: []
    }));
    t.assert(confirmed.km === 0 && confirmed.isEstimate === false,
      'no record time and no start stamp is a confirmed checkpoint, not a guess');

    const clock = H.routeProgressEstimate(Object.assign({}, base, {
      lastDoneIdx: -1, checkins: [], startMs: nowMs - 1800000
    }));
    t.assert(clock.isEstimate && Math.abs(clock.km - 5) < 0.001,
      'before the first check-in the clock places the walk along the route (got ' + clock.km + ')');

    const idle = H.routeProgressEstimate(Object.assign({}, base, {
      lastDoneIdx: -1, checkins: [], startMs: 0
    }));
    t.assert(idle.km === 0 && idle.isEstimate === false, 'a trip that has not started stays at the start');

    t.assert(/routeProgressEstimate/.test(mjsSrc),
      'the pane reads that one model instead of its own projection');
    t.assert(!/_progressKmEst/.test(mjsSrc), 'and keeps no private position estimate');
  });

  // User request 2026-11-21: "if tapping here we should show the full map add a
  // little stroke svg at the top right corner too". One press, two affordances,
  // and the drill-in is the HOST's (the same one the canvas map card runs).
  await tester.group('17. The map opens fullscreen from a tap or the corner button', (t) => {
    t.assert(/class="trf-map-expand" data-bind="trf-map-expand"/.test(mjsSrc),
      'the top-right button is in the map wrapper');
    t.assert(/<svg class="ul-ico-svg" viewBox="0 0 24 24"[^>]*stroke="currentColor"/.test(mjsSrc),
      'it is a stroke icon, not an emoji');
    t.assert(/\.trf-map-expand\{[^}]*position:absolute[^}]*top:8px[^}]*right:8px/.test(mjsSrc),
      'and it sits in the corner it names');
    t.assert(/\.trf-map-expand::after\{[^}]*position:absolute[^}]*inset:-6px\}/.test(mjsSrc),
      'with a 44px hit area behind its 32px face');
    t.assert(/addEventListener\('click', function \(e\) \{\s*var t = e && e\.target;/.test(mjsSrc)
      && /t\.closest\('\.td-leaflet-stop-icon'\)/.test(mjsSrc),
      'the whole surface is tappable, and a stop pin keeps its own job');

    const calls = [];
    const win = runSandbox({ atOpenCanvasMapReadOnly: (canvas, fallback, inline) => {
      calls.push(canvas);
      return true;
    } });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    t.assert(typeof slot._trfOpenFullMap === 'function', 'the panel exposes the one drill-in');
    t.assert(slot._trfOpenFullMap() === true && calls.length === 1,
      'it calls the host drill-in instead of mounting a private map');
  });

  // User request 2026-11-21: "need a single source of truth when it comes to
  // check in, undos, finish trips and current waypoint". A check-in record is
  // that source; undo and the lifecycle must announce, and every reader must
  // re-read rather than keep its own copy.
  await tester.group('16. One source of truth — undo and lifecycle announce to every reader', (t) => {
    const lifeSrc = fs.readFileSync(
      path.join(WIDGET_DIR, '..', '..', '..', 'src', 'stores', 'tripLifecycle.mjs'), 'utf8');
    const atvSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', 'ActiveTripView.mjs'), 'utf8');
    t.assert(/STATE_EVENT: TRIP_STATE_EVENT/.test(lifeSrc) && /td:trip-state/.test(lifeSrc),
      'the lifecycle publishes ONE state event');
    t.assert(/new window\.CustomEvent\(TRIP_STATE_EVENT/.test(lifeSrc),
      'and every transition announces it');
    t.assert(/window\.TripLifecycle\.STATE_EVENT/.test(atvSrc),
      'the hero band re-reads on that event, wherever the press came from');
    t.assert(/ids\.push\(String\(WC\.RETURN_WP_ID\)\)/.test(mjsSrc),
      'undoing a loop\u2019s closing stop clears the Return record too');
  });

  // Embedded simplification (user request 2026-11-21): the Route & Stops tab
  // already names the surface and the trip header owns the totals, so ONE class
  // — applied only in the embedded mount — drops the panel's hero name, the
  // four-tile matrix and the map's Leaflet controls, while the map keeps its
  // open-the-full-map press.
  await tester.group('17. Embedded mount is the same panel, simplified', (t) => {
    t.assert(/trf-body--embedded/.test(mjsSrc),
      'the panel has an embedded class');
    t.assert(/if \(props\.embedded\)[\s\S]{0,800}trf-body--embedded/.test(mjsSrc),
      'applied in the embedded mount only, never the inspector copy');
    t.assert(/\.trf-body--embedded \.trf-route\{display:none\}/.test(mjsSrc)
      && /\.trf-body--embedded \.trf-tiles\{display:none\}/.test(mjsSrc),
      'the hero route name and the stat tiles are hidden in the tab');
    t.assert(/\.trf-body--embedded \.trf-map \.leaflet-control-container\{display:none !important\}/.test(mjsSrc)
      && /\.trf-body--embedded \.trf-map-host\{pointer-events:none\}/.test(mjsSrc),
      'the map drops its zoom/fit/locate/reset controls and its gestures');
    t.assert(/_exp\.click\(\)/.test(mjsSrc),
      'while the map box itself still opens the full map');
  });

  // Half the height, framed by this panel (user request 2026-11-23: "half the
  // height and zoom to fit (only in that component)"): the strip is this
  // panel's own box, so the fit measures THAT box instead of the shared
  // preview's, and no sibling preview inherits either change.
  await tester.group('20. The map strip is half height and fitted to the route', (t) => {
    t.assert(/\.trf-map \.mp-cond-map\.trf-map-host\{height:105px;min-height:105px\}/.test(mjsSrc),
      'the map host is half the shared 210px box (got '
        + ((mjsSrc.match(/\.trf-map \.mp-cond-map\.trf-map-host\{[^}]*\}/) || ['none'])[0]) + ')');
    t.assert(/\.trf-map-empty\{[^}]*height:105px/.test(mjsSrc),
      'and the offline box matches it, so the strip does not jump when it swaps in');
    // …and only the PANEL doubles it (user request 2026-11-27): in the full
    // widget the map IS the surface, while the embedded route tab keeps its
    // half-height band above the stop list.
    t.assert(/\.trf-body:not\(\.trf-body--embedded\) \.trf-map \.mp-cond-map\.trf-map-host\{height:210px;min-height:210px\}/.test(mjsSrc)
      && /\.trf-body:not\(\.trf-body--embedded\) \.trf-map-empty\{height:210px\}/.test(mjsSrc),
      'the full panel gives the map twice the room (and its offline box matches), the embedded tab does not');
    t.assert(/function _fitRouteMap\(host, points\)[\s\S]*?invalidateSize\(\)[\s\S]*?fitBounds\(lls, \{ padding: \[16, 16\] \}\)/.test(mjsSrc),
      'it re-measures the box, then fits the route\u2019s vertices with a padding made for 105px');
    t.assert(/inst\.fitBounds\(lls, \{ padding: \[16, 16\] \}\)/.test(mjsSrc),
      'and hands fitBounds plain [lat, lon] pairs, so it needs no window.L handle of its own');
    t.assert(/if \(drawn\) _fitRouteMap\(host, points\);/.test(mjsSrc),
      'the fit runs only when a map was actually drawn');
    t.assert(/fitPadding: \[16, 16\]/.test(mjsSrc),
      'the shared render is handed the same tight padding, so the first paint is already framed');

    // Behaviour: the live instance is re-measured and fitted to the route.
    const fits = [];
    const mapLeaflet = {
      // The canonical host markup: without it the panel renders no host at all
      // (a degraded env is a real state) and there would be nothing to fit.
      mapPreviewHtml() {
        return '<div class="mp-cond-map map-readonly trf-map-host" role="img"'
          + ' aria-label="Trip route map"></div>';
      },
      renderMiniRouteMap(o) {
        o.host._tdLeafletMap = {
          invalidateSize() { fits.push('size'); },
          fitBounds(bounds, opts) { fits.push(['fit', bounds, opts]); }
        };
        return true;
      },
      destroyMiniRouteMap() {}
    };
    const win = runSandbox({ mapLeaflet });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: ROUTE });
    t.assert(fits[0] === 'size',
      'the container is re-measured first (Leaflet caches its size at creation)');
    t.assert(Array.isArray(fits[1]) && fits[1][0] === 'fit', 'then the route is fitted');
    t.assert(fits[1] && Array.isArray(fits[1][1]) && fits[1][1].length === 3
      && Array.isArray(fits[1][1][0]),
      'against every vertex of the route as [lat, lon] pairs (got '
        + JSON.stringify(fits[1] && fits[1][1]) + ')');
    t.assert(fits[1] && fits[1][2] && JSON.stringify(fits[1][2].padding) === '[16,16]',
      'with the panel\u2019s tight padding');
  });

  // User report 2026-11-29 (with a screenshot): on a stop row the state and the
  // green Registrar block were squeezing onto the meta line — "the layout is
  // not great at the moment" — because the foot was a shrinking flex item of
  // the wrapping body. ONE line of its own, full width, state left / CTA right.
  await tester.group('21. A stop\u2019s state and CTA own their line, under its numbers', (t) => {
    // RESTYLED 2026-12-04 to the briefing's next-stop card (user request: "we
    // need to apply the ui of the former"): the stop is a two-column grid — its
    // name and numbers left, its one action in the right column of the same row.
    t.assert(/\.trf-wp-body\{[^}]*grid-template-columns:minmax\(0,1fr\) auto/.test(mjsSrc),
      'the stop lays its facts and its action in two columns');
    t.assert(/\.trf-wp-foot\{[^}]*grid-column:2/.test(mjsSrc),
      'the foot takes the right column instead of a third line');
    // The status CHIP (a dot and the word) and the 44px action stack there.
    t.assert(/\.trf-wp-foot\{[^}]*align-items:flex-end/.test(mjsSrc)
      && /\.trf-wp-foot\{[^}]*justify-content:center/.test(mjsSrc),
      'and centres the state and the action it holds, flush with the row\u2019s right edge');
    t.assert(/\.trf-wp-state\{[^}]*border-radius:999px/.test(mjsSrc)
      && /\.trf-wp-dot\{[^}]*border-radius:50%/.test(mjsSrc),
      'the state is a chip that carries its own dot');
    t.assert(/\.trf-wp-foot\[data-trf-wp-tone="now"\] \.trf-wp-state/.test(mjsSrc)
      && /\.trf-wp-foot\[data-trf-wp-tone="done"\] \.trf-wp-state/.test(mjsSrc),
      'and the chip takes its tone from the stop, not from three overrides');
    t.assert(/prefers-reduced-motion:reduce\)\{\.trf-wp-dot\{animation:none/.test(mjsSrc),
      'the current stop\u2019s pulse respects reduced motion');
    t.assert(/\.trf-pois--in-row\{[^}]*grid-column:1 \/ -1/.test(mjsSrc),
      'the nearby-places block takes the full width under both columns');
    // Concise, not cramped: the filled CTA was a 44px block in a 9px row. It is
    // a 32px face with the 44px target behind it, the same trade the map\u2019s
    // expand control makes.
    t.assert(/\.trf-wp-checkin\{[^}]*min-height:44px/.test(mjsSrc),
      'the check-in is a real 44px target');
    t.assert(mjsSrc.indexOf('.trf-wp-checkin::after') === -1,
      'and no invisible inset stands in for the floor');
    t.assert(/\.trf-wp-checkin--locked\{[^}]*cursor:not-allowed/.test(mjsSrc),
      'a locked stop is dashed and says it cannot be pressed');
    t.assert(/\.trf-pois-row\{[^}]*min-height:36px/.test(mjsSrc)
      && /\.trf-pois-row::after\{[^}]*inset:-4px/.test(mjsSrc),
      'and so is the nearby-place row');
    // Ground and time share a line when they fit; neither carries a separator
    // glyph that a wrapped line could leave dangling.
    t.assert(/\.trf-wp-meta\{[^}]*margin-top:0/.test(mjsSrc)
      && mjsSrc.indexOf('.trf-wp-meta--geo:not(:last-child)::after') === -1,
      'the two meta lines sit on one baseline, with no dangling separator');
  });

  // User request 2026-12-02 (with the rendered row): "try to do a better use of
  // the space … it could have less height". A stop is the NAME plus ONE meta
  // row — the ground and the time are segments of the same line, not two
  // stacked divs — and the departure does not state the 0,0 km it walked to get
  // where it already was.
  // User request 2026-12-02: "if route is not loaded we need to use the
  // duration based on the trip's window". The tile answered `--` whenever the
  // track could not be timed — which reads as "this trip has no length" rather
  // than "this trip has no route".
  await tester.group('23. The duration tile falls back to the trip\u2019s planned window', (t) => {
    const draft = { origin: 'Sierra', activity: 'hike', startDate: '2026-12-02T08:00:00',
      durationDays: 0.25 };
    const ls = {
      getItem: (k) => (k === 'td_shell_designer_draft' ? JSON.stringify(draft) : null),
      setItem() {}, removeItem() {}
    };
    // (a) No route at all: the panel is in its empty state, and the tile still
    // answers with the plan's own window.
    const win = runSandbox({ localStorage: ls });
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: { routeId: 'solo', waypoints: [{ lat: 40, lon: -3, name: 'Trailhead' }] } });
    const durEl = slot.querySelector('[data-bind="trf-dur"]');
    const lblEl = slot.querySelector('[data-bind="trf-dur-lbl"]');
    t.assert(durEl && /6h/.test(String(durEl.textContent || '')),
      'with no route the tile states the planned window (got ' + (durEl && durEl.textContent) + ')');
    t.assert(lblEl && /Plan window/.test(String(lblEl.textContent || '')),
      'and says it is the window, not a route duration (got ' + (lblEl && lblEl.textContent) + ')');

    // (b) A zero-length chain (both stops on one coordinate) is the same
    // answer: there is a route, there is just nothing to time.
    const win2 = runSandbox({ localStorage: ls });
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: { routeId: 'zero', waypoints: [
      { lat: 40, lon: -3, name: 'Trailhead' },
      { lat: 40, lon: -3, name: 'Back' }
    ] } });
    const dur2 = slot2.querySelector('[data-bind="trf-dur"]');
    t.assert(dur2 && /6h/.test(String(dur2.textContent || '')),
      'a route with no measurable length takes the window too (got ' + (dur2 && dur2.textContent) + ')');

    // (c) No draft, no window: the dash stands rather than inventing a length.
    const win3 = runSandbox();
    const slot3 = makeNode();
    win3.mountTripRouteFull(slot3, { routeData: { routeId: 'solo2', waypoints: [{ lat: 40, lon: -3, name: 'Trailhead' }] } });
    const dur3 = slot3.querySelector('[data-bind="trf-dur"]');
    t.assert(dur3 && String(dur3.textContent || '') === '--',
      'with neither route nor plan the tile keeps its dash (got ' + (dur3 && dur3.textContent) + ')');
  });

  await tester.group('22. A stop spends two lines: its name, then one meta row', (t) => {
    const LEGS = Object.assign({}, ROUTE, {
      routeId: 'meta-row-fixture',
      distance: 12,
      duration: 4 * 3600,
      waypoints: [
        { lat: 40.00, lon: -3.00, name: 'Trailhead', elevation: 1200 },
        { lat: 40.10, lon: -3.10, name: 'Saddle', elevation: 1350 }
      ]
    });
    const win = runSandbox();
    const slot = makeNode();
    win.mountTripRouteFull(slot, { routeData: LEGS });
    const rows = slot.querySelector('[data-bind="trf-wps"]').innerHTML;
    const firstRow = (rows.split('role="listitem"')[1] || '').split('role="listitem"')[0];
    t.assert((firstRow.match(/class="trf-wp-meta"/g) || []).length === 1,
      'the first stop has exactly one meta row (got ' + firstRow.slice(0, 500) + ')');
    t.assert(firstRow.indexOf('trf-wp-meta-seg') !== -1
      && firstRow.indexOf('trf-wp-meta--geo') !== -1
      && firstRow.indexOf('trf-wp-meta--time') !== -1,
      'with the ground and the time as its two segments');
    t.assert(rows.indexOf('0,0 km') === -1,
      'and a departure states no zero distance (got ' + rows.slice(0, 500) + ')');
    // The row keeps the briefing card's own padding (user request 2026-12-04: the
    // next-stop card "is very good … apply the ui of the former"), so the two
    // lists line up when both are on screen.
    t.assert(/\.trf-wps\{[^}]*gap:4px/.test(mjsSrc)
      && /\.trf-wp\{[^}]*padding:7px 10px/.test(mjsSrc),
      'the list and its rows are tightened to match');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
