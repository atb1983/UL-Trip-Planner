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
function loadRouteUiHelpers() {
  const src = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  const win = {};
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
    setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, removeEventListener() {},
    focus() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._nodes = {}; },
    _node(sel) {
      if (!this._nodes[sel]) this._nodes[sel] = makeNode();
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
    mapLeaflet: opts.mapLeaflet || null
  };
  const sb = { window: win, console, setTimeout, clearTimeout, document: {} };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(mjsSrc), sb, { filename: 'TripRouteFullWidget.mjs' });
  return win;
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
    t.assert(/WaypointCheckins/.test(mjsSrc),
      'check-in state comes from the shared store');
    t.assert(/at-insp-panel/.test(mjsSrc) && /role="region"/.test(mjsSrc),
      'uses the shared inspector panel chrome with a region role');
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
    t.assert(sub.indexOf('3 Waypoints') !== -1, 'subline counts the waypoints (got ' + JSON.stringify(sub) + ')');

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
    t.assert(slot.querySelector('[data-bind="trf-dur-lbl"]').textContent !== 'Duration est.',
      'and the label carries no est. marker');

    // The same trip with no routing ETA: the estimate prices it.
    const noEta = Object.assign({}, ROUTE, { duration: null });
    const win2 = runSandbox();
    const slot2 = makeNode();
    win2.mountTripRouteFull(slot2, { routeData: noEta });
    const shown = slot2.querySelector('[data-bind="trf-dur"]').textContent;
    t.assert(/^~\d/.test(shown),
      'a route with no ETA prints the ~ estimate (got ' + shown + ')');
    t.assert(slot2.querySelector('[data-bind="trf-dur-lbl"]').textContent === 'Duration est.',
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

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
