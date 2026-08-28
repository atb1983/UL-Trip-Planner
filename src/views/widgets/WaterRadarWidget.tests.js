/**
 * WaterRadarWidget.tests.js — On-Trail Water Radar widget tests.
 * =============================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Hero carry recommendation, water sources, mini preview)
 *   4. Verified vs seasonal status cards
 *   5. Unmount & cleanup
 *
 * Run: node src/views/widgets/WaterRadarWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WaterRadarWidget.mjs'), 'utf8');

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
      if (selector === '#wr-report-flow-btn') return this._reportBtn || (this._reportBtn = createMockElement('button'));
      if (selector === '.wr-body') return this._body || (this._body = createMockElement('div'));
      if (selector === '[data-wr-cat="shelter"]') return this._allTabs ? this._allTabs[1] : null;
      if (selector === '[data-wr-cat="campsite"]') return this._allTabs ? this._allTabs[2] : null;
      if (selector === '[data-wr-cat="resupply"]') return this._allTabs ? this._allTabs[3] : null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-wr-cat]' && this._allTabs) return this._allTabs;
      if (this._allTabs === undefined && selector === '[data-wr-cat]') {
        this._allTabs = ['water', 'shelter', 'campsite', 'resupply'].map(function (id) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-cat', id);
          return b;
        });
        return this._allTabs;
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
  vm.runInContext(stripEsm(mjsSrc), ctx);
  return { sandbox: sandbox.window, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountWaterRadarWidget === 'function', 'mountWaterRadarWidget exported on window');
    t.assert(typeof sandbox.unmountWaterRadarWidget === 'function', 'unmountWaterRadarWidget exported on window');
    t.assert(typeof sandbox.refreshWaterRadarWidget === 'function', 'refreshWaterRadarWidget exported on window');
    t.assert(registered.WaterRadar != null, 'Registered in WidgetRegistry as WaterRadar');
    t.assert(typeof registered.WaterRadar.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    t.assert(slot.innerHTML.includes('water-radar-widget'), 'Rendered with water-radar-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="water-radar-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('On-Trail Water Radar'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wr-mini-preview'), 'Included collapsed mini-preview state');
    t.assert(slot.innerHTML.includes('Target Carry to Next Reliable Source'), 'Rendered carry recommendation banner');
    t.assert(slot.innerHTML.includes('Emerald Creek Spring'), 'Rendered water waypoint cards');
  });

  await tester.group('3. Interactive Flow Report Logging', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    const btn = slot.querySelector('#wr-report-flow-btn');
    t.assert(btn != null, 'Found log report button');
    btn.trigger('click');
    t.assert(btn.innerHTML.includes('Water report logged'), 'Button updated state on click');
  });

  await tester.group('4. PR-TF.4 resource category tabs', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    t.assert(slot.innerHTML.includes('wr-tab'), 'Renders category tab bar');
    t.assert(slot.innerHTML.includes('data-wr-cat="water"'), 'Water tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="shelter"'), 'Shelter tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="campsite"'), 'Campsite tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="resupply"'), 'Resupply tab present');
    // Water is the default active category and renders its POI list.
    t.assert(slot.innerHTML.includes('Emerald Creek Spring'), 'Water list rendered on default tab');

    // Clicking the Shelter tab swaps the rendered POI list (the handler
    // re-renders the .wr-body element in place).
    const shelterTab = slot.querySelector('[data-wr-cat="shelter"]');
    t.assert(shelterTab != null, 'Found shelter tab');
    shelterTab.trigger('click');
    const body = slot.querySelector('.wr-body');
    t.assert(body.innerHTML.includes('Emerald Creek Shelter'), 'Shelter POI appears after switching tab');
    t.assert(/data-wr-cat="shelter"/.test(body.innerHTML) || body.innerHTML.includes('wr-tab'),
      'Re-rendered body carries the tab bar' );
  });

  await tester.group('5. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWaterRadarWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  // ── PR-TF.4: real route-proximity distances ────────────────────────
  await tester.group('6. Real route proximity (PR-TF.4)', (t) => {
    const fakeGpsTrail = {
      nearestRouteKm: (point) => {
        if (!point || typeof point.lon !== 'number') return null;
        return Math.round(point.lon * 100 * 10) / 10; // lon 0.011 → 1.1 km
      }
    };
    const route = { routeFeature: { geometry: { coordinates: [[0, 40, 0], [0.02, 40, 100], [0.02, 40.01, 200]] } } };
    const pois = {
      water: [
        { id: 'x1', name: 'Route Spring', type: 'Spring', status: 'verified', flow: 'High', lat: 40.0005, lon: 0.011, km: 99 }
      ],
      shelter: [
        { id: 'x2', name: 'Route Shelter', type: 'Hut', status: 'verified', flow: 'Dry', lat: 40.0005, lon: 0.018, km: 99 }
      ]
    };

    // 6a. With route geometry + POI coords → computed km replaces the stub.
    const { sandbox } = runSandbox({ GpsTrail: fakeGpsTrail });
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, { poi: pois, route });
    t.assert(slot.innerHTML.includes('+1.1 km'),
      'water POI distance computed from the route (got ' + (slot.innerHTML.match(/\+[\d.]+ km/) || ['none'])[0] + ')');
    t.assert(!slot.innerHTML.includes('+99 km'), 'stub km replaced by the computed distance');

    // 6b. No route geometry → supplied km kept (never fabricated).
    const { sandbox: sb2 } = runSandbox({ GpsTrail: fakeGpsTrail });
    const slot2 = createMockElement('div');
    sb2.mountWaterRadarWidget(slot2, { poi: pois });
    t.assert(slot2.innerHTML.includes('+99 km'), 'no route → keeps the caller-supplied km');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
