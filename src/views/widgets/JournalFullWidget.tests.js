/**
 * JournalFullWidget.tests.js — Side-panel inspector widget tests.
 *
 * Run: node src/views/widgets/JournalFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'JournalFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _listeners: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '[data-jf-action="focus-full-journal"]') {
        return {
          addEventListener: (type, fn) => { slot._listeners[type] = fn; },
          click: () => { if (slot._listeners['click']) slot._listeners['click'](); }
        };
      }
      return null;
    }
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const doc = {
    getElementById: function() { return null; },
    querySelector: function() { return null; },
    querySelectorAll: function() { return []; },
    createElement: function() { return { textContent: '', setAttribute: function() {} }; },
    head: { appendChild: function() {} },
  };
  const win = {
    console: console,
    localStorage: {
      getItem() { return null; },
      setItem() {},
      removeItem() {}
    },
    WidgetRegistry: { register() {} },
  };
  const sb = {
    console: console,
    document: doc,
    window: win,
  };
  const ctx = vm.createContext(sb);
  return ctx;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('JournalFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountJournalFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountJournalFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('JournalFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders side-panel rating hero, stats, and focus CTA', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot);

    t.assert(slot._innerHTML.indexOf('Trip Journal') !== -1, 'renders Trip Journal title');
    t.assert(slot._innerHTML.indexOf('jf-hero') !== -1, 'renders rating hero');
    t.assert(slot._innerHTML.indexOf('jf-grid') !== -1, 'renders quick stats grid');
    t.assert(slot._innerHTML.indexOf('Focus Full Journal on Canvas') !== -1, 'renders Focus CTA button');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot);
    t.assert(slot.innerHTML.length > 0, 'populated on mount');
    sb.window.unmountJournalFull(slot);
    t.assert(slot.innerHTML === '', 'cleared on unmount');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
}

runTests();
