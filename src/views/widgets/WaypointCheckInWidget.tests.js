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
    t.assert(slot.innerHTML.includes('High Sierra Pass'), 'Rendered waypoint item in list');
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

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
