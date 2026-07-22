/**
 * MapWidget.tests.js — Route Map overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *   5. Handles missing draft gracefully.
 *
 * Run:    node src/views/widgets/MapWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'MapWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('MapWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountMapWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountMapWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders route card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-map-card') !== -1, 'renders map card');
    t.assert(slot._innerHTML.indexOf('Route') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-map-stats') !== -1, 'renders stats container');
    t.assert(slot._innerHTML.indexOf('ov-map-expand') !== -1, 'renders expand button');
  });

  await tester.group('mount populates data bindings from draft via props', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const draft = {
      distance: 85,
      ascent: 3200,
      durationDays: 6,
      region: 'Sierra Nevada',
    };
    sb.sandbox.window.mountMapWidget(slot, { draft: draft });
    t.assert(slot._textByFingerprint['data-bind="ov-map-dist"'] === '85 km', 'distance shows 85 km');
    t.assert(slot._textByFingerprint['data-bind="ov-map-asc"'] === '3200 m', 'ascent shows 3200 m');
    t.assert(slot._textByFingerprint['data-bind="ov-map-days"'] === '6 d', 'days shows 6 d');
    t.assert(slot._textByFingerprint['data-bind="ov-map-badge"'] === 'Sierra Nevada', 'badge shows region');
  });

  await tester.group('mount uses fallback field names', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const draft = {
      tripDistance: 42,
      tripAscent: 1500,
      tripDays: 3,
      origin: 'Yosemite',
    };
    sb.sandbox.window.mountMapWidget(slot, { draft: draft });
    t.assert(slot._textByFingerprint['data-bind="ov-map-dist"'] === '42 km', 'distance from tripDistance');
    t.assert(slot._textByFingerprint['data-bind="ov-map-asc"'] === '1500 m', 'ascent from tripAscent');
    t.assert(slot._textByFingerprint['data-bind="ov-map-days"'] === '3 d', 'days from tripDays');
    t.assert(slot._textByFingerprint['data-bind="ov-map-badge"'] === 'Yosemite', 'badge from origin');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountMapWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  await tester.group('handles empty draft gracefully', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, { draft: {} });
    t.assert(slot._innerHTML.indexOf('ov-map-card') !== -1, 'card still renders');
    t.assert(slot._textByFingerprint['data-bind="ov-map-dist"'] === '--', 'distance shows default');
    t.assert(slot._textByFingerprint['data-bind="ov-map-asc"'] === '--', 'ascent shows default');
    t.assert(slot._textByFingerprint['data-bind="ov-map-days"'] === '--', 'days shows default');
    t.assert(slot._textByFingerprint['data-bind="ov-map-badge"'] === '--', 'badge shows default');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
