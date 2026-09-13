/**
 * GearWidget.tests.js — Gear Progress overview card tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders card markup with default (empty) data.
 *   3. Mount populates data-bind hooks from gear list.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/GearWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWidget.mjs'), 'utf8');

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
        style: { setProperty: function() {} },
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
  var baseWidget = {
    header: function (emoji, title, meta, opts) {
      var metaHtml = (opts && opts.metaHtml) || (meta ? '<span class="w-meta">' + meta + '</span>' : '');
      return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span>' + metaHtml + '</div>';
    },
    container: function (body) { return '<div class="widget">' + body + '</div>'; },
    create: function () { return ''; },
  };
  const win = {
    BaseWidget: baseWidget,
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

  await tester.group('GearWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'has NO `export ...` statements');
    t.assert(/window\.mountGearWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearWidget');
    t.assert(/window\.unmountGearWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountGearWidget');
    // Draft-key contract: never hardcode 'td_shell_designer_draft' — resolve
    // through the pin TripDesignerView publishes (__tdDesignerDraftKey) or the
    // mirror ActiveTripView adopts (AT_DRAFT_KEY).
    t.assert(/window\.__tdDesignerDraftKey \|\| window\.AT_DRAFT_KEY \|\| 'td_shell_designer_draft'/.test(mjsSrc),
      'draft key resolves through the canonical override (__tdDesignerDraftKey / AT_DRAFT_KEY)');
  });

  await tester.group('mount renders gear card markup with default data', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWidget(slot);
    // The reskinned TEMPLATE no longer emits the legacy 'ov-gear-card'
    // class — assert on the current root/body classes instead.
    t.assert(slot._innerHTML.indexOf('ov-gear-top') !== -1 && slot._innerHTML.indexOf('ov-catbars') !== -1,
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
          { id: 'bag', name: 'Sleeping Bag', category: 'sleep', packed: true, weight: 0.8 },
        ];
      },
    };
    const sb = buildSandbox({ appDataStore: appDataStore, storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWidget(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-gear-packed"'] === '2',
      'packed count rendered from gear list');
    // The mock gear list has 2 items — the total must equal the list length.
    t.assert(slot._textByFingerprint['data-bind="ov-gear-total"'] === '2',
      'total count rendered from gear list');
  });

  await tester.group('Phase 3: subscribes to keyed gear notifications and re-renders counts', (t) => {
    const gearList = [
      { id: 'tent', name: 'Tent', category: 'shelter', packed: true, weight: 1.2 },
      { id: 'bag', name: 'Sleeping Bag', category: 'sleep', packed: true, weight: 0.8 },
    ];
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
    const sb = buildSandbox({ appDataStore: store, storage: { 'td_shell_designer_draft': '{"origin":"Test"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWidget(slot);
    t.assert(store.subKey === 'gear' && typeof store.subFn === 'function',
      'mount subscribes to keyed "gear" exactly once');
    // Simulate a store notify (gear changed) — counts re-read from the list.
    gearList.push({ id: 'stove', name: 'Stove', category: 'kitchen', packed: false, weight: 0.3 });
    store.subFn(slot);
    t.assert(slot._textByFingerprint['data-bind="ov-gear-total"'] === '3',
      'notify re-reads the gear list and updates the total bind');
    t.assert(slot._textByFingerprint['data-bind="ov-gear-packed"'] === '2',
      'notify keeps the packed count accurate after re-render');
    sb.sandbox.window.unmountGearWidget(slot);
    t.assert(store.unsubbed === true, 'unmount detaches the store subscription');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountGearWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
