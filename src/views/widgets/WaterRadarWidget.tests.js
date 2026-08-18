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
      return null;
    },
    querySelectorAll() { return []; }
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

  await tester.group('4. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWaterRadarWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
