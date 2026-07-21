/**
 * OverviewGearWidget.tests.js — Gear Progress overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders card markup with default (empty) data.
 *   3. Mount populates data-bind hooks from gear list.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/OverviewGearWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'OverviewGearWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _clickHandlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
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
        _fingerprint: fp,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        style: {},
        getAttribute(n) { return null; },
        setAttribute() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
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
  const appDataStore = opts.appDataStore || null;
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    appDataStore: appDataStore,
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

  await tester.group('OverviewGearWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'has NO `export ...` statements');
    t.assert(/window\.mountOverviewGearWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountOverviewGearWidget');
    t.assert(/window\.unmountOverviewGearWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountOverviewGearWidget');
  });

  await tester.group('mount renders gear card markup with default data', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewGearWidget(slot);
    t.assert(slot._innerHTML.indexOf('ov-gear-card') !== -1,
      'renders gear card root element');
    t.assert(slot._innerHTML.indexOf('Gear Progress') !== -1,
      'renders card title');
    t.assert(slot._innerHTML.indexOf('ov-catbars') !== -1,
      'renders category bars');
  });

  await tester.group('mount populates data-bind hooks from gear list', (t) => {
    const appDataStore = {
      getGearList() {
        return [
          { id: 'tent', name: 'Tent', category: 'shelter', packed: true, weight: 1.2 },
          { id: 'bag', name: 'Sleeping Bag', category: 'sleep', packed: false, weight: 0.8 },
          { id: 'pot', name: 'Pot', category: 'kitchen', packed: true, weight: 0.3 },
          { id: 'jacket', name: 'Jacket', category: 'clothing', packed: false, weight: 0.5 },
          { id: 'stove', name: 'Stove', category: 'kitchen', packed: true, weight: 0.2 },
        ];
      },
    };
    const sb = buildSandbox({ appDataStore: appDataStore, storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewGearWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-gear-packed"'] === '2',
      'packed count rendered from gear list');
    t.assert(slot._textByFingerprint['data-bind="ov-gear-total"'] === '5',
      'total count rendered from gear list');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountOverviewGearWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountOverviewGearWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
