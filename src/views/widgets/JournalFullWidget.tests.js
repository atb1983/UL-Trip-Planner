/**
 * JournalFullWidget.tests.js — Side-panel companion inspector widget tests.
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
    querySelectorAll(sel) {
      return [];
    },
    querySelector(sel) {
      return {
        addEventListener: (type, fn) => { slot._listeners[sel + ':' + type] = fn; },
        click: () => { if (slot._listeners[sel + ':click']) slot._listeners[sel + ':click'](); }
      };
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

  await tester.group('mount renders companion inspector with readiness bar, jump tags, stats, and focus CTA', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot);

    t.assert(slot._innerHTML.indexOf('Trip Journal Companion') !== -1, 'renders Trip Journal Companion title');
    t.assert(slot._innerHTML.indexOf('Day Readiness') !== -1, 'renders readiness progress bar');
    t.assert(slot._innerHTML.indexOf('jf-section-pills') !== -1, 'renders chromatic quick-jump section tags');
    t.assert(slot._innerHTML.indexOf('Active Day Synthesis') !== -1, 'renders active day synthesis stats grid');
    t.assert(slot._innerHTML.indexOf('Focus Full Journal on Canvas') !== -1, 'renders Focus CTA button');
    t.assert(slot._innerHTML.indexOf('Copy Day Log Summary') !== -1, 'renders Copy summary CTA button');
  });

  await tester.group('mountJournalFull: mode === summary renders read-only summary inspector view', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'summary' });

    t.assert(slot._innerHTML.indexOf('jf-summary-view') !== -1, 'renders summary view container');
    t.assert(slot._innerHTML.indexOf('drawer-hero-card') !== -1, 'renders hero photo card');
    t.assert(slot._innerHTML.indexOf('jfs-day-pills') !== -1, 'renders day pills');
    t.assert(slot._innerHTML.indexOf('Morale & Sleep') !== -1, 'renders Morale & Sleep section');
    t.assert(slot._innerHTML.indexOf('Movement & Trail') !== -1, 'renders Movement & Trail section');
    t.assert(slot._innerHTML.indexOf('Gear & Pack Delta') !== -1, 'renders Gear & Pack Delta section');
    t.assert(slot._innerHTML.indexOf('Weather Reality') !== -1, 'renders Weather Reality section');
    t.assert(slot._innerHTML.indexOf('Copy Summary') !== -1 || slot._innerHTML.indexOf('Copy') !== -1, 'renders Copy CTA button');
    t.assert(slot._innerHTML.indexOf('Edit Trip Log') !== -1 || slot._innerHTML.indexOf('Edit') !== -1, 'renders Edit Trip CTA button');
  });

  await tester.group('mountJournalFull: mode === edit renders editable form with save & cancel', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountJournalFull(slot, { mode: 'edit' });

    t.assert(slot._innerHTML.indexOf('jfs-edit-mode') !== -1, 'renders edit mode container');
    t.assert(slot._innerHTML.indexOf('Edit Trip Log') !== -1, 'renders Edit Trip Log header');
    t.assert(slot._innerHTML.indexOf('Save Changes') !== -1, 'renders Save Changes button');
    t.assert(slot._innerHTML.indexOf('Cancel') !== -1, 'renders Cancel button');
  });

  await tester.group('mountJournalFull: past trip object renders trip details directly', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb);
    const slot = buildMockSlot();
    const mockTrip = {
      name: 'Pacific Crest Trail — Section J',
      km: 114.5,
      elevationGain: 4800,
      duration: 36,
      rating: 5,
      notes: 'Epic trek through the Cascades.'
    };
    sb.window.mountJournalFull(slot, { trip: mockTrip, mode: 'summary' });

    t.assert(slot._innerHTML.indexOf('Pacific Crest Trail') !== -1, 'renders past trip title');
    t.assert(slot._innerHTML.indexOf('114.5') !== -1 || slot._innerHTML.indexOf('115') !== -1, 'renders past trip distance');
    t.assert(slot._innerHTML.indexOf('4800') !== -1, 'renders past trip elevation');
    t.assert(slot._innerHTML.indexOf('Cascades') !== -1, 'renders past trip field reflections');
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
