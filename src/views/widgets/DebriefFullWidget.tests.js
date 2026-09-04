/**
 * DebriefFullWidget.tests.js — Trip Summary inspector panel tests.
 *
 * Run:    node src/views/widgets/DebriefFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'DebriefFullWidget.mjs'), 'utf8');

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
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const win = {
    console: console,
    // localStorage is REQUIRED: the widget's draft resolver only consults
    // window.atReadTripDraft / the archived history fallback when storage
    // is present (mirrors the compact DebriefWidget harness). Without it
    // every mount returns before populating the data-bind hooks.
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    atReadTripDraft: opts.atReadTripDraft || function() { return null; },
    atDeriveTripState: opts.atDeriveTripState || function() { return 'complete'; },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('DebriefFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountDebriefFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountDebriefFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('DebriefFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefFull(slot);
    t.assert(slot._innerHTML.indexOf('Trip Summary') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-debrief-stats') !== -1, 'renders stats');
  });

  await tester.group('mount populates debrief data from draft', (t) => {
    const draft = { distance: 42, ascent: 3500, durationDays: 4 };
    const sb = buildSandbox({
      atReadTripDraft: function() { return draft; },
      atDeriveTripState: function() { return 'complete'; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefFull(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-debrief-dist"'] !== undefined, 'dist populated');
    t.assert(slot._textByFingerprint['data-bind="at-insp-debrief-badge"'] !== undefined, 'badge populated');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountDebriefFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountDebriefFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  // User request: gearPacked/gearTotal are computed live on the canvas and
  // never persisted, so the old debrief read "-- / --" on Packed. The
  // panel now counts packed/total from the trip's own packed list
  // (totalList) or the user's gear closet.
  await tester.group('mount shows real gear counts from the trip list / closet', (t) => {
    const sbA = buildSandbox({
      atReadTripDraft: function() { return { distance: 18, totalList: [
        { name: 'Tent', packed: true }, { name: 'Bag', packed: true },
        { name: 'Stove', packed: true }, { name: 'Pad', packed: false },
        { name: 'Extra', packed: false },
      ] }; },
      atDeriveTripState: function() { return 'complete'; },
    });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountDebriefFull(slotA);
    t.assert(slotA._textByFingerprint['data-bind="at-insp-debrief-packed"'] === '3 / 5',
      'packed counted from the trip totalList (got ' + slotA._textByFingerprint['data-bind="at-insp-debrief-packed"'] + ')');

    const sbB = buildSandbox({
      atReadTripDraft: function() { return { distance: 8 }; },
      atDeriveTripState: function() { return 'complete'; },
    });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.appDataStore = {
      getGearList: function() {
        return [
          { name: 'Tent', packed: true }, { name: 'Bag', packed: true },
          { name: 'Stove', packed: true }, { name: 'Pad', packed: true },
          { name: 'Poles', packed: false }, { name: 'Fuel', packed: false },
        ];
      },
    };
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountDebriefFull(slotB);
    t.assert(slotB._textByFingerprint['data-bind="at-insp-debrief-packed"'] === '4 / 6',
      'packed counted from the gear closet when the draft has no list (got ' + slotB._textByFingerprint['data-bind="at-insp-debrief-packed"'] + ')');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
