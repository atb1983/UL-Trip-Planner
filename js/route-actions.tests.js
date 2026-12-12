/**
 * js/route-actions.tests.js — behavioural tests for the shared route-actions
 * module (js/route-actions.mjs): the floating ⋯ "Route actions" menu.
 *
 * The panel + course rows only forward to `createRouteActions(...).openMenu`,
 * and every trigger stops propagation before calling it — which means the
 * document's outside-click closer never sees a trigger press. So the menu's
 * open/close contract is owned HERE, and it is only observable by actually
 * driving the module: pressing ⋯ twice must CLOSE the menu, not re-render it
 * in place. A source-level assertion cannot catch that (the bug was an absent
 * branch, not a missing symbol), so this test loads the real module through
 * the in-memory ESM bundler and drives it against a minimal fake DOM.
 *
 * Run: node js/route-actions.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { build, findRepoRoot } = require('../scripts/bundle-trip-designer-test.cjs');

const ROOT = findRepoRoot(__dirname);
const ROUTE_KEY = 'td_saved_routes';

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

// ── Minimal fake DOM ────────────────────────────────────────────────────────
// Only what the menu path actually touches: classList, style, attributes,
// geometry (positioning), innerHTML and listener registration.
function fakeEl(tag) {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    id: '',
    style: {},
    _html: '',
    children: [],
    offsetWidth: 180,
    offsetHeight: 140,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, on) => { if (on === undefined ? classes.has(c) : !on) classes.delete(c); else classes.add(c); }
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener: () => {},
    dispatch: (type, ev) => { (listeners[type] || []).forEach(fn => fn(ev || {})); },
    appendChild: (child) => { el.children.push(child); child.parentNode = el; return child; },
    removeChild: () => {},
    contains: (node) => node === el || el.children.indexOf(node) !== -1,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    getBoundingClientRect: () => ({ left: 300, top: 40, right: 324, bottom: 64, width: 24, height: 24 })
  };
  Object.defineProperty(el, 'innerHTML', {
    get: () => el._html,
    set: (v) => { el._html = String(v); el.children.length = 0; }
  });
  return el;
}

function loadRouteActions(opts) {
  opts = opts || {};
  const docHandlers = { click: [], keydown: [] };
  const menuHosts = [];
  const documentFake = {
    createElement: (tag) => fakeEl(tag),
    body: {
      appendChild: (child) => { menuHosts.push(child); return child; },
      querySelector: () => null
    },
    addEventListener: (type, fn) => { if (docHandlers[type]) docHandlers[type].push(fn); },
    removeEventListener: () => {},
    getElementById: (id) => (id === 'shell-canvas' ? (win._canvas || null) : null)
  };
  const win = {
    innerWidth: 1200,
    innerHeight: 800,
    localStorage: {
      _data: {},
      getItem(k) { return k in this._data ? this._data[k] : null; },
      setItem(k, v) { this._data[k] = String(v); },
      removeItem(k) { delete this._data[k]; }
    },
    globalT: (k, fb) => fb || k,
    globalShowToast: (m, l) => { (win._toasts = win._toasts || []).push({ m, l }); },
    globalShowConfirmDialogV2: () => true
  };
  // Journey hooks (the shared route → designer flow). Supplied per test so a
  // group can observe the exact sequence the real app runs.
  Object.assign(win, opts.win || {});
  win.localStorage.setItem(ROUTE_KEY, JSON.stringify(opts.routes || []));

  const sb = {
    console,
    window: win,
    document: documentFake,
    globalThis: null,
    localStorage: win.localStorage,
    navigator: {},
    setTimeout,
    clearTimeout,
    module: { exports: {} }
  };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(build(path.join(ROOT, 'js', 'route-actions.mjs'), ROOT), sb);

  const factory = sb.createRouteActions || (win.createRouteActions);
  const actions = typeof factory === 'function' ? factory({}) : null;
  return { actions, win, menuHosts, docHandlers };
}

function sampleRoute() {
  return {
    id: 'sr-1', name: 'Green Valley Loop', activity: 'hiking',
    distance: 12.4, duration: 7200, ascent: 520,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin' },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest' }
    ]
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('module loads and exposes the menu API', (t) => {
    const { actions, menuHosts } = loadRouteActions({ routes: [sampleRoute()] });
    t.assert(actions && typeof actions.openMenu === 'function',
      'createRouteActions() returns openMenu');
    t.assert(menuHosts.length === 0,
      'no menu element is created until the first open (lazy mount)');
  });

  await tester.group('the PDF map follows the route line, not a chord between its stops', async (t) => {
    // User report 2026-12-12: "the route has directions (step by step) but it
    // only exports a straight line between the waypoints". The raster basemap
    // was built from `route.waypoints` alone, so a calculated route with two
    // ends printed one chord while the sheet beside it listed 55 steps.
    const route = Object.assign(sampleRoute(), {
      routeFeature: { geometry: { type: 'LineString', coordinates: [
        [-3.0, 40.0], [-3.05, 40.05], [-3.1, 40.1], [-3.15, 40.15], [-3.2, 40.2],
      ] } }
    });
    let seen = null;
    const fakeWin = {
      document: { open() {}, write() {}, close() {} },
      focus() {}, print() {}, close() {},
    };
    const { actions } = loadRouteActions({
      routes: [route],
      win: {
        open: () => fakeWin,
        mapLeaflet: {
          renderPdfMapImage(points) { seen = points; return Promise.resolve('data:image/png;base64,AA'); },
        },
      },
    });
    actions.exportPdfObject(route);
    await new Promise((r) => setTimeout(r, 0));
    t.assert(Array.isArray(seen) && seen.length === 5,
      'the map is rendered from the routed geometry (got ' + (seen ? seen.length : 'none') + ' points)');
    t.assert(Array.isArray(seen) && Math.abs(seen[1].lat - 40.05) < 1e-9 && Math.abs(seen[1].lon + 3.05) < 1e-9,
      'and the vertices are read in the route\u2019s own order (lon, lat → lat, lon)');
    // …and a route with no line still prints its stops (the fallback is kept).
    let plainSeen = null;
    const plain = sampleRoute();
    const plainRun = loadRouteActions({
      routes: [plain],
      win: {
        open: () => fakeWin,
        mapLeaflet: {
          renderPdfMapImage(points) { plainSeen = points; return Promise.resolve('data:image/png;base64,AA'); },
        },
      },
    });
    plainRun.actions.exportPdfObject(plain);
    await new Promise((r) => setTimeout(r, 0));
    t.assert(Array.isArray(plainSeen) && plainSeen.length === 2,
      'a route that states no line still prints its two stops');
  });

  await tester.group('⋯ opens the menu on a first press', (t) => {
    const { actions, menuHosts } = loadRouteActions({ routes: [sampleRoute()] });
    const trigger = fakeEl('button');
    actions.openMenu(trigger, 'sr-1');
    const menu = menuHosts[0];
    t.assert(!!menu, 'the floating menu was mounted into document.body');
    t.assert(menu && menu.classList.contains('open') && menu.style.display === 'flex',
      'first press opens the menu (open class + flex display)');
    t.assert(trigger.getAttribute('aria-expanded') === 'true',
      'the trigger reports aria-expanded=true');
    t.assert(menu && menu.id === 'sr-actions-overflow-menu',
      'the one reused floating menu keeps its stable id');
  });

  await tester.group('a SECOND press on the same ⋯ closes the menu (reported bug)', (t) => {
    const { actions, menuHosts } = loadRouteActions({ routes: [sampleRoute()] });
    const trigger = fakeEl('button');
    actions.openMenu(trigger, 'sr-1');
    const menu = menuHosts[0];
    const innerAfterOpen = menu.innerHTML;
    actions.openMenu(trigger, 'sr-1');
    t.assert(menu.style.display === 'none',
      'the menu hides on the second press instead of re-opening in place');
    t.assert(!menu.classList.contains('open'),
      'the open class is removed (CSS-only close, no rebuild)');
    t.assert(trigger.getAttribute('aria-expanded') === 'false',
      'the trigger reports aria-expanded=false');
    t.assert(menu.innerHTML === innerAfterOpen,
      'the menu contents were not rebuilt for a press that only dismisses');
    t.assert(menuHosts.length === 1,
      'still exactly one menu element (the reused floating menu)');
  });

  await tester.group('pressing ⋯ again after closing re-opens it', (t) => {
    const { actions, menuHosts } = loadRouteActions({ routes: [sampleRoute()] });
    const trigger = fakeEl('button');
    actions.openMenu(trigger, 'sr-1');
    const menu = menuHosts[0];
    actions.openMenu(trigger, 'sr-1');   // close
    actions.openMenu(trigger, 'sr-1');   // open again
    t.assert(menu.style.display === 'flex' && menu.classList.contains('open'),
      'the toggle cycles instead of latching shut');
    t.assert(trigger.getAttribute('aria-expanded') === 'true',
      'aria-expanded tracks the re-open');
    actions.openMenu(trigger, 'sr-1');   // close again
    t.assert(menu.style.display === 'none' && trigger.getAttribute('aria-expanded') === 'false',
      'and closes again — the toggle is stable across cycles');
  });

  await tester.group('a DIFFERENT ⋯ stays an open, not a toggle', (t) => {
    const { actions, menuHosts } = loadRouteActions({ routes: [sampleRoute()] });
    const first = fakeEl('button');
    const second = fakeEl('button');
    actions.openMenu(first, 'sr-1');
    const menu = menuHosts[0];
    actions.openMenu(second, 'sr-1');
    t.assert(menu.style.display === 'flex' && menu.classList.contains('open'),
      'pressing another trigger while open keeps the menu open');
    t.assert(second.getAttribute('aria-expanded') === 'true',
      'the new trigger reports aria-expanded=true');
    t.assert(first.getAttribute('aria-expanded') === 'false',
      'the previous trigger is reset to aria-expanded=false');
  });

  await tester.group('outside click + Escape still dismiss the menu', (t) => {
    const { actions, menuHosts, docHandlers } = loadRouteActions({ routes: [sampleRoute()] });
    const trigger = fakeEl('button');
    actions.openMenu(trigger, 'sr-1');
    const menu = menuHosts[0];
    t.assert(docHandlers.click.length >= 1 && docHandlers.keydown.length >= 1,
      'the module registered its document closers on first open');
    docHandlers.click.forEach(fn => fn({ target: fakeEl('div') }));
    t.assert(menu.style.display === 'none' && trigger.getAttribute('aria-expanded') === 'false',
      'a click outside the menu closes it');
    actions.openMenu(trigger, 'sr-1');
    docHandlers.keydown.forEach(fn => fn({ key: 'Escape' }));
    t.assert(menu.style.display === 'none' && trigger.getAttribute('aria-expanded') === 'false',
      'Escape closes it');
  });

  await tester.group('the toggle lives in the ONE shared owner the panel forwards to', (t) => {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'route-actions.mjs'), 'utf8');
    t.assert(/if \(_actionsMenuEl\.classList\.contains\('open'\) && _overflowBtnEl === triggerEl\) \{\s*\n\s*_closeActionsMenu\(\);/.test(src),
      'openMenu short-circuits to close when the same trigger is pressed again');
    // The panel must not grow a second menu/toggle implementation of its own.
    const panelSrc = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'SavedRoutesPanel.mjs'), 'utf8');
    t.assert(!/function _ensureActionsMenu/.test(panelSrc)
      && /_openRouteActionsMenu\(trigger, trigger\.getAttribute/.test(panelSrc),
      'the panel only forwards trigger presses to the shared module');
  });

  // The edit drill-in must carry the route's ACTIVITY, not just its transport
  // profile: a run routes on foot, so a mount that only knew `transportMode`
  // derived ⛰️ Hiking and could save that wrong value back over the record.
  await tester.group('editing a route opens the map with the route activity', (t) => {
    const opened = [];
    const running = sampleRoute();
    running.activity = 'running';
    running.transportMode = 'walk';
    const { actions } = loadRouteActions({
      routes: [running],
      win: { globalRightInspector: { mountPanel: (id, props) => { opened.push({ id, props }); return true; } } },
    });
    t.assert(typeof actions.edit === 'function', 'the shared API exposes edit');
    actions.edit('sr-1');
    t.assert(opened.length === 1, 'the map editor was opened');
    t.assert(opened[0] && opened[0].id === 'map', '...as the map panel');
    t.assert(opened[0] && opened[0].props.activity === 'running',
      'the record\'s activity rides along (a run is not shown as Hiking)');
    t.assert(opened[0] && opened[0].props.transportMode === 'walk',
      'the transport profile still rides along');
  });

  // User request: the PDF export of a CALCULATED route has to carry its route
  // details (the turn-by-turn steps) and an elevation profile. The profile was
  // plotted from stop elevations only, and a routed trip's stops carry none —
  // so the report printed "no elevation data" while the app drew a full chart.
  await tester.group('the printed report carries a calculated route: details + profile', (t) => {
    const { actions } = loadRouteActions({ routes: [sampleRoute()] });
    const calc = sampleRoute();
    calc.routeFeature = {
      geometry: { coordinates: [
        [-3.0, 40.0, 300], [-3.05, 40.05, 520], [-3.1, 40.1, 380], [-3.2, 40.2, 410]
      ] },
      properties: { segments: [{ steps: [
        { instruction: 'Head north along the ridge', distance: 800, type: 11 },
        { instruction: 'Arrive at Camp Spring', distance: 0, type: 10 }
      ] }, { steps: [
        { instruction: 'Follow the river down', distance: 2400, type: 6 }
      ] }] }
    };
    // The harness has no dictionary, so these read the i18n KEYS the report
    // asks for; the dict entries themselves are pinned below.
    const html = actions.buildPdfHtml(calc, null);
    t.assert(/panel\.map\.routeDetails/.test(html) && /<ol class="steps">/.test(html),
      'the report has its directions section');
    t.assert(/Head north along the ridge/.test(html) && /Arrive at Camp Spring/.test(html)
      && /Follow the river down/.test(html),
      '...listing every step of every segment, in order, from the ORS response');
    t.assert(/2\.4 km/.test(html), '...with each step\'s own distance');

    const elev = actions.buildPdfElevSvg(calc);
    const firstPath = (elev.match(/d="([^"]+)"/) || [])[1] || '';
    const xs = (firstPath.match(/[ML] ([0-9.]+) /g) || [])
      .slice(0, 4)
      .map((m) => parseFloat(m.replace(/[ML] /, '')));
    t.assert(/<svg/.test(elev) && firstPath.indexOf('M ') === 0,
      'the elevation profile is drawn as a real polyline');
    t.assert(/520 m/.test(elev) && /300 m/.test(elev),
      '...from the calculated route\'s own elevations, min and max labelled');
    t.assert(!/noElevationData|No elevation data/.test(elev),
      'a routed trip no longer prints "no elevation data" (its stops have none, its line does)');
    t.assert(xs.length === 4 && xs.every((x, i) => i === 0 || x >= xs[i - 1]),
      'x is cumulative distance, never backwards — so the climbs sit where they happened');

    t.assert(/panel\.savedRoutes\.noElevationData/.test(actions.buildPdfElevSvg(sampleRoute())),
      'a hand-drawn route with no elevations says so instead of drawing a fake line');
    const stopElevs = sampleRoute();
    stopElevs.waypoints = [
      { lat: 40.0, lon: -3.0, elev: 200 },
      { lat: 40.1, lon: -3.1, elev: 260 }
    ];
    t.assert(/panel\.savedRoutes\.elevationFromStops/.test(actions.buildPdfElevSvg(stopElevs)),
      'a stop-only profile is labelled as such, so the report never over-claims precision');

    // The copy those keys resolve to exists in both languages.
    const dict = fs.readFileSync(path.join(ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
    ['panel.map.routeDetails', 'panel.savedRoutes.elevation', 'panel.savedRoutes.noElevationData',
      'panel.savedRoutes.elevationFromStops', 'panel.savedRoutes.turnByTurn'].forEach((key) => {
      const hits = dict.split("'" + key + "':").length - 1;
      t.assert(hits === 2, key + ' is defined in EN and ES (' + hits + ')');
    });
  });

  // User request: the row menu's 🧭 Use in a Trip must perform the SAME action
  // as the detail view's 🧭 Plan Trip — both open the designer WITH the route.
  // The journey used to live in the panel (Use in a Trip only flipped the
  // shell mode, so the trip opened with no route); it is now this module's,
  // and the two entry points are driven here against a fake DOM.
  await tester.group('the shared route \u2192 designer journey (Use in a Trip == Plan Trip)', async (t) => {
    const calls = [];
    const canvas = { id: 'shell-canvas' };
    const hooks = {
      _canvas: canvas,
      globalShellMode: { set: (m) => calls.push(['mode', m]) },
      globalRightInspector: { close: () => calls.push(['closeInspector']) },
      globalMountTripDesignerView: (c, props) => calls.push(['mount', c === canvas, props]),
      globalConfirmTripCreation: (fn) => { calls.push(['gate']); fn(); },
    };
    const { actions } = loadRouteActions({ routes: [sampleRoute()], win: hooks });
    t.assert(actions && typeof actions.planTripWithRoute === 'function',
      'the journey is exposed on the shared action API');

    actions.useInTrip('sr-1');
    await new Promise((r) => setTimeout(r, 90));
    const order = calls.map((c) => c[0]).join(' > ');
    t.assert(calls[0] && calls[0][0] === 'gate',
      'the shared create-trip gate runs first (an active trip is never silently dropped)');
    t.assert(calls[1] && calls[1][0] === 'closeInspector',
      'then the stacked inspector overlay is closed (' + order + ')');
    // MOUNT BEFORE THE MODE FLIP (user report: "Plan Trip shows the trip
    // designer twice"). The 'designing' transition mounts the designer on its
    // own (js/views/trip-designer/mount.mjs), so flipping first and mounting
    // afterwards painted a second designer into the same canvas.
    const mount = calls.filter((c) => c[0] === 'mount').pop();
    t.assert(!!mount, 'then the designer is mounted, in the same pass');
    t.assert(mount[1] === true, 'into the live #shell-canvas element');
    t.assert(mount[2] && mount[2].route && mount[2].route.id === 'sr-1',
      'the route rides along as an explicit mount prop (the whole point)');
    t.assert(calls[2] && calls[2][0] === 'mount',
      'the mount precedes the mode flip (' + order + ')');
    t.assert(calls[3] && calls[3][0] === 'mode' && calls[3][1] === 'designing',
      'and the shell flips into designing last (' + order + ')');
    t.assert(calls.filter((c) => c[0] === 'mount').length === 1,
      'exactly ONE mount — the mode subscriber finds the canvas occupied (' + order + ')');

    // A route that no longer exists must warn and change nothing — the old
    // behaviour (flip the mode, mount an empty designer) is what shipped the
    // "the route is missing" report.
    const goneCalls = [];
    const gone = loadRouteActions({
      routes: [sampleRoute()],
      win: Object.assign({}, hooks, {
        globalShellMode: { set: (m) => goneCalls.push(['mode', m]) },
        globalMountTripDesignerView: () => goneCalls.push(['mount']),
      }),
    });
    gone.actions.useInTrip('sr-does-not-exist');
    await new Promise((r) => setTimeout(r, 90));
    t.assert(goneCalls.length === 0, 'an unknown route mounts nothing');
    const warn = (gone.win._toasts || []).filter((x) => x.l === 'warn');
    // The sandbox's globalT returns the KEY (no dictionary loaded), so accept
    // either the resolved copy or the key it stands for.
    t.assert(warn.length === 1 && /routeUnavailable|no longer available/.test(warn[0].m),
      '...and says why ("This route is no longer available")');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
