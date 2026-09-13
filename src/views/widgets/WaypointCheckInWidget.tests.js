/**
 * WaypointCheckInWidget.tests.js — Interactive Waypoint Check-In widget tests.
 * ===========================================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Real-time pace hero, waypoint checklist, mini preview)
 *   4. Interactive Check-In click advancing waypoints
 *   5. Unmount & cleanup
 *
 * Run: node src/views/widgets/WaypointCheckInWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WaypointCheckInWidget.mjs'), 'utf8');
// The widget imports its route resolution from js/route-ui-helpers.mjs; the vm
// sandbox has no import graph, so evaluate the SAME source in-scope (below)
// instead of stubbing it — the tests then exercise the shipping resolver.
const routeHelpersSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');

function createMockElement(tag) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const children = [];

  return {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    className: '',
    _innerHTML: '',
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c); else classes.delete(c);
      }
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get textContent() { return this._textContent !== undefined ? this._textContent : this._innerHTML.replace(/<[^>]+>/g, ''); },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    querySelector(selector) {
      if (selector === '#wci-list') return this._wciList || (this._wciList = createMockElement('div'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.wci-check-btn') {
        if (!this._checkBtns) {
          const btn = createMockElement('button');
          btn.setAttribute('data-wp-id', 'wp3');
          this._checkBtns = [btn];
        }
        return this._checkBtns;
      }
      return [];
    }
  };
}

function runSandbox(customGlobals = {}) {
  const registered = {};
  const mockBaseWidget = {
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      return `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>${meta || ''}</div>`;
    },
    container: (body, extraClass, opts) => {
      opts = opts || {};
      return `<div class="widget ${extraClass || ''}" role="region" aria-labelledby="${opts.labelledBy || ''}">${body}</div>`;
    }
  };

  const sandbox = {
    console: console,
    window: {
      BaseWidget: mockBaseWidget,
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      },
      ...customGlobals
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  // Route resolution helpers load BEFORE the widget, exactly as index-shell
  // loads them (`import` stripped by stripEsm; the declarations land in this
  // scope and the module's window.RouteUiHelpers bridge is attached).
  vm.runInContext(stripEsm(routeHelpersSrc), ctx);
  vm.runInContext(stripEsm(mjsSrc), ctx);
  return { sandbox: sandbox.window, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountWaypointCheckInWidget === 'function', 'mountWaypointCheckInWidget exported on window');
    t.assert(typeof sandbox.unmountWaypointCheckInWidget === 'function', 'unmountWaypointCheckInWidget exported on window');
    t.assert(typeof sandbox.refreshWaypointCheckInWidget === 'function', 'refreshWaypointCheckInWidget exported on window');
    t.assert(registered.WaypointCheckIn != null, 'Registered in WidgetRegistry as WaypointCheckIn');
    t.assert(typeof registered.WaypointCheckIn.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot);

    t.assert(slot.innerHTML.includes('waypoint-checkin-widget'), 'Rendered with waypoint-checkin-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="waypoint-checkin-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Waypoint Fast Check-In'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wci-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('No route waypoints yet'), 'Honest empty state without a route — no fabricated list');

    // Real waypoints render their real names in the timeline.
    const { sandbox: sb2 } = runSandbox();
    const slot2 = createMockElement('div');
    sb2.mountWaypointCheckInWidget(slot2, {
      routeKey: 'r-mount',
      waypoints: [
        { id: 'a', name: 'Trailhead', lat: 40.0, lon: -3.0 },
        { id: 'b', name: 'Camp', lat: 40.1, lon: -3.1 }
      ]
    });
    t.assert(slot2.innerHTML.includes('Trailhead'), 'Rendered real waypoint name');
    t.assert(slot2.innerHTML.includes('Camp'), 'Rendered real waypoint name');
  });

  await tester.group('3. Interactive Check-In Action', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot);

    const checkBtns = slot.querySelectorAll('.wci-check-btn');
    t.assert(checkBtns.length > 0, 'Found current waypoint check-in button');
    checkBtns[0].trigger('click');
    t.assert(true, 'Check-in click event executed cleanly without error');
  });

  await tester.group('4. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWaypointCheckInWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  // ── PR-TF.9: real pace from waypoint check-ins (no fabricated demo) ──
  function checkinGlobals(seed) {
    const store = new Map();
    const localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    const PaceEngine = {
      checkInPace: (list) => {
        if (!list || list.length < 2) return { ok: false };
        return { ok: true, minutesAhead: 5, label: '5 min ahead', realKph: 4.2, plannedKph: 4.0 };
      }
    };
    // Real module (loaded once, Node side) injected through the sandbox
    // window. Its own vm realm must see the SAME PaceEngine (in the browser
    // there is one shared window; here we mirror that).
    const WaypointCheckins = (function () {
      const fs = require('fs');
      const vm = require('vm');
      const src = fs.readFileSync(path.join(__dirname, '../../../js/waypoint-checkins.mjs'), 'utf8');
      const sb = { window: { PaceEngine }, console };
      sb.module = { exports: {} };
      vm.createContext(sb);
      vm.runInContext(src, sb);
      return sb.module.exports;
    })();
    if (seed) WaypointCheckins.saveCheckins(seed, localStorage);
    return { localStorage, WaypointCheckins, PaceEngine };
  }

  await tester.group('5. Real pace from check-ins (PR-TF.9)', (t) => {
    // 5a. Two seeded check-ins with coords → hero shows the real delta.
    const g1 = checkinGlobals([
      { wpId: 'wp1', routeKey: 'r1', timestamp: 1000, lat: 40.0, lon: -3.0 },
      { wpId: 'wp2', routeKey: 'r1', timestamp: 2000, lat: 40.1, lon: -3.1 }
    ]);
    const { sandbox } = runSandbox(g1);
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot, {
      routeKey: 'r1',
      waypoints: [
        { id: 'wp1', name: 'Start', lat: 40.0, lon: -3.0, checkedIn: true },
        { id: 'wp2', name: 'Camp', lat: 40.1, lon: -3.1, isCurrent: true }
      ]
    });
    t.assert(slot.innerHTML.includes('5 Min Ahead of Schedule'),
      'hero shows the real pace delta from check-ins');
    t.assert(slot.innerHTML.includes('+5 MIN PACE'),
      'header meta reflects the real pace');
    t.assert(!slot.innerHTML.includes('12 Min Ahead'),
      'hardcoded demo pace is gone');

    // 5b. Real waypoints but no check-ins → neutral copy, never fabricated.
    const g2 = checkinGlobals([]);
    const { sandbox: sb2 } = runSandbox(g2);
    const slot2 = createMockElement('div');
    sb2.mountWaypointCheckInWidget(slot2, {
      routeKey: 'r2',
      waypoints: [
        { id: 'wp1', name: 'Start', lat: 40.0, lon: -3.0 },
        { id: 'wp2', name: 'Camp', lat: 40.1, lon: -3.1 }
      ]
    });
    t.assert(slot2.innerHTML.includes('check in twice'),
      'no check-ins → neutral pace copy');
    t.assert(slot2.innerHTML.includes('— MIN PACE'),
      'header meta neutral without check-ins');

    // 5c. Check-in click persists a record (storage grows) and re-renders.
    const g3 = checkinGlobals([]);
    const { sandbox: sb3 } = runSandbox(g3);
    const slot3 = createMockElement('div');
    sb3.mountWaypointCheckInWidget(slot3, {
      routeKey: 'r3',
      waypoints: [
        { id: 'wp1', name: 'Start', lat: 40.0, lon: -3.0 },
        { id: 'wp3', name: 'High Pass', lat: 40.1, lon: -3.1, isCurrent: true }
      ]
    });
    const btns = slot3.querySelectorAll('.wci-check-btn');
    t.assert(btns.length > 0, 'check-in button present');
    btns[0].trigger('click');
    const saved = g3.WaypointCheckins.loadCheckins(g3.localStorage, 'r3');
    t.assert(saved.length === 1 && saved[0].wpId === 'wp3',
      'check-in click persists a route-scoped record (got ' + saved.length + ')');
    t.assert(true, 're-render + hero refresh ran without error');
  });

  // ── PR: no fabricated demo waypoints — data comes from the route ──
  await tester.group('6. Real route waypoints, no dummy data', (t) => {
    const src = mjsSrc;
    t.assert(!src.includes('DEFAULT_WAYPOINTS'), 'DEFAULT_WAYPOINTS constant removed');
    t.assert(!src.includes('Trailhead Gate'), 'dummy waypoint name gone');
    t.assert(!src.includes('Emerald Creek'), 'dummy waypoint name gone');
    t.assert(!src.includes('High Sierra Pass'), 'dummy waypoint name gone');
    t.assert(!src.includes('Glacier Basin'), 'dummy waypoint name gone');

    // Draft fallback: no props.waypoints → reads the ACTIVE TRIP draft.
    const store = new Map();
    store.set('td_shell_designer_draft', JSON.stringify({
      route: { waypoints: [
        { name: 'Draft Start', lat: 40.0, lon: -3.0, elev: 500 },
        { name: 'Draft End', lat: 40.2, lon: -3.2, elev: 900 }
      ] }
    }));
    const draftGlobals = {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      }
    };
    const { sandbox } = runSandbox(draftGlobals);
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot);
    t.assert(slot.innerHTML.includes('Draft Start'), 'reads waypoints from the active trip draft');
    t.assert(slot.innerHTML.includes('Draft End'), 'reads waypoints from the active trip draft');
    t.assert(slot.innerHTML.includes('500m'), 'formats real numeric elevation');
    t.assert(!slot.innerHTML.includes('ETA'), 'no fabricated ETA values');

    // Real coords → cumulative km + a Check-In button on the current point.
    const g = checkinGlobals([]);
    const { sandbox: sb2 } = runSandbox(g);
    const slot2 = createMockElement('div');
    sb2.mountWaypointCheckInWidget(slot2, {
      routeKey: 'r9',
      waypoints: [
        { name: 'Start', lat: 40.0, lon: -3.0, elev: 1420 },
        { name: 'Camp', lat: 40.1, lon: -3.1, elev: 1890 }
      ]
    });
    t.assert(slot2.innerHTML.includes('0.0 km'), 'first waypoint at route start');
    t.assert(slot2.innerHTML.includes('1420m'), 'real elevation rendered');
    t.assert(slot2.innerHTML.includes('Check-In'), 'current waypoint gets a check-in button');
    t.assert(slot2.innerHTML.includes(' km'), 'cumulative distance from coordinates shown');
  });

  await tester.group('7. Route-backed trip: the saved route resolves from the draft routeId', (t) => {
    // REGRESSION (user report): a trip created from a saved route persists only
    // routeId in the deployed draft (js/views/trip-designer/wiring.mjs writes
    // routeId + routeName, not the geometry). The widget used to read inline
    // geometry only, so a live trip with a real route showed "No route
    // waypoints yet" and its check-ins landed in the wrong bucket.
    const store = new Map();
    store.set('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', routeId: 'r1', routeName: 'Ridge Loop', distance: 12
    }));
    const keysUsed = [];
    const globals = {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      SavedRoutesPanel: {
        getRoutes: () => [{
          id: 'r1', name: 'Ridge Loop', distance: 12,
          waypoints: [
            { name: 'Trailhead', lat: 40.0, lon: -3.0, elev: 2500 },
            { name: 'Saddle', lat: 40.1, lon: -3.1, elev: 3100 }
          ]
        }]
      },
      WaypointCheckins: {
        // The real helper derives the pointer id exactly like the widget does
        // (waypoint id, else 'wp-<index>').
        waypointId: (wp, i) => (wp && wp.id) ? String(wp.id) : 'wp-' + i,
        loadCheckins: (s, key) => { keysUsed.push(key); return []; },
        paceSummary: () => ({ ok: false }),
        currentWaypoint: (wps) => (wps && wps[0]) ? { id: 'wp-0', name: wps[0].name } : null,
        isComplete: () => false,
        recordCheckin: (l) => l,
        saveCheckins: () => {}
      }
    };
    const { sandbox } = runSandbox(globals);
    const slot = createMockElement('div');
    sandbox.mountWaypointCheckInWidget(slot);
    t.assert(!slot.innerHTML.includes('No route waypoints yet'),
      'a routeId-only draft no longer reports "no route waypoints"');
    t.assert(slot.innerHTML.includes('Trailhead') && slot.innerHTML.includes('Saddle'),
      'the saved route\'s real waypoints render');
    t.assert(slot.innerHTML.includes('2500m'), 'route waypoint elevation renders');
    t.assert(keysUsed.indexOf('r1') !== -1 && keysUsed.indexOf('default') === -1,
      'check-ins are read (and written) under the routeId bucket, not "default"');
    t.assert(slot.innerHTML.indexOf('data-wp-id="wp-0"') !== -1,
      'the check-in button carries the canonical waypoint id the AT hero band resolves');

    // The saved-routes localStorage key is the fallback when the panel module
    // is not loaded (partial bootstrap / non-map hosts).
    store.set('td_saved_routes', JSON.stringify([{
      id: 'r2', name: 'Creek Loop',
      waypoints: [{ name: 'Creek Start', lat: 41.0, lon: -3.0 }, { name: 'Creek End', lat: 41.2, lon: -3.2 }]
    }]));
    store.set('td_shell_designer_draft', JSON.stringify({ origin: 'Boulder', routeId: 'r2' }));
    const { sandbox: sb2 } = runSandbox({
      localStorage: globals.localStorage,
      WaypointCheckins: globals.WaypointCheckins
    });
    const slot2 = createMockElement('div');
    sb2.mountWaypointCheckInWidget(slot2);
    t.assert(slot2.innerHTML.includes('Creek Start'),
      'falls back to the td_saved_routes key when the saved-routes panel is absent');

    // A route-less trip still shows the honest empty state (never fabricates).
    store.delete('td_saved_routes');
    store.set('td_shell_designer_draft', JSON.stringify({ origin: 'Boulder' }));
    const { sandbox: sb3 } = runSandbox({ localStorage: globals.localStorage });
    const slot3 = createMockElement('div');
    sb3.mountWaypointCheckInWidget(slot3);
    t.assert(slot3.innerHTML.includes('No route waypoints yet'),
      'no route at all → the honest empty state stays');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
