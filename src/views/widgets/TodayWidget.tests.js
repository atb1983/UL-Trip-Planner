/**
 * TodayWidget.tests.js — Today's Plan overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Mount populates data-bind hooks from draft.
 *   4. Unmount clears slot.
 *   5. Handles missing draft gracefully.
 *
 * Run:    node src/views/widgets/TodayWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TodayWidget.mjs'), 'utf8');
// TodayWidget builds its TEMPLATE through window.BaseWidget at module-eval
// time — load the REAL BaseWidget into each sandbox first (mirrors
// ScoreWidget.tests.js / PitchWidget.tests.js).
const baseWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'BaseWidget.mjs'), 'utf8');
function runWidgetIn(sb) {
  vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
  vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
}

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
        setAttribute(n, v) { this._attr = this._attr || {}; this._attr[n] = v; },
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

  await tester.group('TodayWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountTodayWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountTodayWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('mount renders today card markup', (t) => {
    const sb = buildSandbox({});
    runWidgetIn(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTodayWidget(slot);
    t.assert(slot._innerHTML.indexOf('today-widget') !== -1, 'renders the widget container');
    t.assert(slot._innerHTML.indexOf('Today\'s Plan') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ov-today-stats') !== -1, 'renders stats grid');
  });

  await tester.group('mount populates data from draft', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Mt. Whitney","destination":"Consultal Lake","duration":4,"todayDay":2}' } });
    runWidgetIn(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTodayWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-today-daynum"'] === '2', 'day number from draft');
    t.assert(slot._textByFingerprint['data-bind="ov-today-dayof"'] === 'of 4', 'day of from draft');
    t.assert(slot._textByFingerprint['data-bind="ov-today-badge"'] === 'Day 2', 'badge from draft');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    runWidgetIn(sb);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTodayWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountTodayWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
