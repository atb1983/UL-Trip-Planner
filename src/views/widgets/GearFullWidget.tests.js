/**
 * GearFullWidget.tests.js — Gear Checklist inspector panel tests.
 *
 * Run:    node src/views/widgets/GearFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearFullWidget.mjs'), 'utf8');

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
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    appDataStore: opts.appDataStore || null,
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountGearFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountGearFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('GearFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearFull(slot);
    t.assert(slot._innerHTML.indexOf('Gear Checklist') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('at-insp-gear-list') !== -1, 'renders gear list');
  });

  await tester.group('mount shows empty state when no gear', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearFull(slot);
    t.assert(slot._innerHTML.indexOf('No gear data loaded') !== -1, 'shows empty state');
  });

  await tester.group('badge: the canonical checklist pair (one seam)', (t) => {
    // The retired badge counted `appDataStore.getGearList()`'s own `packed`
    // field — a field the checklist never sets — so it could only ever read
    // "0/N" while the pack was in fact packed. The badge now states
    // `window.gearPackChecklistProgress` (GearPackCore, published by
    // GearPackWidget): the same read the rail badge, the AT CTA and the Gear
    // Pack / Gear Weight cards use.
    const store = { getGearList() { return [{ id: 't', name: 'Tent', packed: false, weight: 1200 }]; } };

    const sbSeam = buildSandbox({ appDataStore: store });
    // Sandbox stubs go through Object.assign: the repo's window-namespace gate
    // counts literal `window.X =` writes, and a test sandbox stub is not a
    // product global.
    Object.assign(sbSeam.sandbox.window, {
      gearPackChecklistProgress: function () { return { packed: 3, total: 8, pct: 38 }; },
    });
    vm.runInContext(stripEsm(mjsSrc), sbSeam.sandbox);
    const slotSeam = buildMockSlot();
    sbSeam.sandbox.window.mountGearFull(slotSeam);
    t.assert(slotSeam._textByFingerprint['data-bind="at-insp-gear-badge"'] === '3/8',
      'the badge states the checklist pair (got ' + slotSeam._textByFingerprint['data-bind="at-insp-gear-badge"'] + ')');
    t.assert(slotSeam._textByFingerprint['#at-insp-gear-list'].indexOf('Tent') !== -1,
      'while the list still renders its own rows');

    // No bridge (a pre-boot page): fail soft to the panel's own list pair.
    const sbLocal = buildSandbox({ appDataStore: { getGearList() { return [{ name: 'Tent', packed: true, weight: 1200 }]; } } });
    vm.runInContext(stripEsm(mjsSrc), sbLocal.sandbox);
    const slotLocal = buildMockSlot();
    sbLocal.sandbox.window.mountGearFull(slotLocal);
    t.assert(slotLocal._textByFingerprint['data-bind="at-insp-gear-badge"'] === '1/1',
      'without the seam the badge falls back to the list pair (got ' + slotLocal._textByFingerprint['data-bind="at-insp-gear-badge"'] + ')');

    // An EMPTY checklist has no fraction to state.
    const sbEmpty = buildSandbox({ appDataStore: store });
    Object.assign(sbEmpty.sandbox.window, {
      gearPackChecklistProgress: function () { return { packed: 0, total: 0, pct: 0 }; },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearFull(slotEmpty);
    t.assert(slotEmpty._textByFingerprint['data-bind="at-insp-gear-badge"'] === '--/--',
      'an empty checklist keeps the placeholder, never a vacant 0/0 (got ' + slotEmpty._textByFingerprint['data-bind="at-insp-gear-badge"'] + ')');
  });

  await tester.group('output boundary: gear names and weights are escaped', (t) => {
    const hostile = {
      getGearList() {
        return [{ id: 'x', name: '<img src=x onerror=alert(1)>', packed: false, weight: '<b>1</b>' }];
      },
    };
    const sb = buildSandbox({ appDataStore: hostile });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearFull(slot);
    const html = slot._textByFingerprint['#at-insp-gear-list'] || '';
    t.assert(html.indexOf('<img src=x') === -1, 'a gear name cannot inject an <img> tag');
    t.assert(html.indexOf('&lt;img src=x onerror=alert(1)&gt;') !== -1,
      'the name is rendered as text (got ' + html + ')');
    t.assert(html.indexOf('<b>1</b>') === -1 && html.indexOf('&lt;b&gt;1&lt;/b&gt;') !== -1,
      'a non-numeric weight is escaped too');
  });

  await tester.group('Phase 3: subscribes to keyed gear notifications and re-renders the list', (t) => {
    const gearList = [{ id: 'tent', name: 'Tent', packed: true, weight: 1200 }];
    const store = {
      subKey: null,
      subFn: null,
      unsubbed: false,
      subscribe(key, fn) {
        this.subKey = key;
        this.subFn = fn;
        const self = this;
        return function () { self.unsubbed = true; };
      },
      getGearList() { return gearList; },
    };
    const sb = buildSandbox({ appDataStore: store });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearFull(slot);
    t.assert(store.subKey === 'gear' && typeof store.subFn === 'function',
      'mount subscribes to keyed "gear" exactly once');
    // Simulate a store notify (gear changed) — badge re-renders from the list.
    gearList.push({ id: 'bag', name: 'Bag', packed: false, weight: 500 });
    store.subFn(slot);
    t.assert(slot._textByFingerprint['data-bind="at-insp-gear-badge"'] === '1/2',
      'notify re-renders the checklist badge with fresh packed/total counts');
    sb.sandbox.window.unmountGearFull(slot);
    t.assert(store.unsubbed === true, 'unmount detaches the store subscription');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountGearFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
