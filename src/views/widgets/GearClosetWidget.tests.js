/**
 * GearClosetWidget.tests.js — dashboard Gear Closet widget tests.
 *
 * Coverage (8 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders gear closet card with item count.
 *   3. Shows dynamic item count from localStorage.
 *   4. Populated state shows stats tiles, weight bar, category chips.
 *   5. Locale folding — en vs es.
 *   6. Empty state shows actionable CTA buttons.
 *   7. Heaviest item callout rendered with correct weight.
 *   8. Unmount clears slot.
 *
 * Run:    node src/views/widgets/GearClosetWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearClosetWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-gear-closet',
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
      const idMatch = /^#(.+)$/i.exec(selector);
      if (idMatch && this._innerHTML.indexOf('id="' + idMatch[1] + '"') !== -1) {
        return this._mkNode(idMatch[1]);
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
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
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
    appDataStore: appDataStore,
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    // Real listener registry: the card listens for the closet store's own
    // `td:gear-closet-changed` event, so a no-op stub would hide that path.
    _listeners: {},
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this._listeners[type] || [];
      const i = list.indexOf(fn);
      if (i !== -1) list.splice(i, 1);
    },
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  // No `_t` stub on purpose: the widget defines its own translator, so a bare
  // context is the proof it does not depend on an include-order global.
  vm.createContext(sb);
  return { sandbox: sb };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.gearCloset.title': { en: 'Gear Closet', es: 'Armario de Equipo' },
    'dashboard.widget.gearCloset.body': { en: 'Your personal gear catalog', es: 'Tu catálogo de equipo personal' },
    'dashboard.widget.gearCloset.cta': { en: '📦 Open Gear Closet', es: '📦 Abrir Armario' },
    'dashboard.widget.gearCloset.count': { en: '0 items', es: '0 artículos' },
    'dashboard.widget.gearCloset.emptyTitle': { en: 'Gear closet is empty', es: 'Armario de equipo vacío' },
    'dashboard.widget.gearCloset.emptyDesc': { en: 'Add items to track your pack weight', es: 'Añade artículos para rastrear tu peso' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearClosetWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'GearClosetWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'GearClosetWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountGearClosetWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearClosetWidget');
    t.assert(/window\.unmountGearClosetWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountGearClosetWidget');
  });

  await tester.group('mount renders gear closet card with CTA button', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('Gear Closet'),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('Open Gear Closet') || slot._innerHTML.includes('📥'),
      'CTA button text rendered');
    t.assert(slot._innerHTML.includes('0 items'),
      'item count shows 0 when closet empty');
  });

  await tester.group('closet chrome uses the neutral closet glyph, not the Backpack category glyph', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('\u{1F392}') === -1,
      'the card does not draw the Backpack category glyph for the whole closet');
    t.assert((html.match(/\u{1F4E6}/gu) || []).length >= 3,
      'header, mini preview and empty-state mark use the neutral closet glyph');
  });

  await tester.group('shows dynamic item count from localStorage', (t) => {
    const i18n = minimalI18nDict();
    const items = [{ name: 'Pack' }, { name: 'Tent' }, { name: 'Stove' }];
    const storage = { td_gear_closet: JSON.stringify(items) };
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('3 items') || slot._innerHTML.indexOf('3') !== -1,
      'item count shows 3 when closet has 3 items');
    t.assert(slot._innerHTML.indexOf('0 items') === -1,
      'does not show 0 items when closet has items');
  });

  await tester.group('locale="es" renders Spanish translations for i18n-enabled elements', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('armario de equipo vacío') || slot._innerHTML.includes('vacío'),
      'locale=es: empty state renders Spanish via data-i18n');
  });

  await tester.group('populated state shows compact stats, mixed-type weight breakdown, and category chips', (t) => {
    const i18n = minimalI18nDict();
    const items = [
      { name: 'Hyperlite Mountain Gear Pack', weight: 950, category: 'Pack', weightType: 0 },
      { name: 'Zpacks Duplex Tent', weight: 680, category: 'Shelter', weightType: 0 },
      { name: 'Katabatic Quilt', weight: 510, category: 'Sleep System', weightType: 0 },
      { name: 'Patagonia Nano Puff Jacket', weight: 350, category: 'Clothing', weightType: 1 },
      { name: 'Jetboil Stove', weight: 280, category: 'Cooking', weightType: 0 },
      { name: 'Sawyer Squeeze Filter', weight: 85, category: 'Hydration', weightType: 0 },
    ];
    const storage = { td_gear_closet: JSON.stringify(items) };
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('6 items'), 'item count shows 6 with populated data');
    // Tight unit format (user request): the unit sits directly against the
    // amount — '2.9kg' / '2855g', never '2.9 kg'.
    t.assert(slot._innerHTML.includes('2.9kg') || slot._innerHTML.includes('2855g'), 'total weight displayed');
    t.assert(!slot._innerHTML.includes('2855 g') && !slot._innerHTML.includes('2.9 kg'),
      'weight unit is not separated by a space');
    t.assert(slot._innerHTML.includes('>Items<') || slot._innerHTML.includes('Items</span>'), 'items stat tile rendered');
    t.assert(slot._innerHTML.includes('>Total<') || slot._innerHTML.includes('Total</span>'), 'total stat tile rendered');
    t.assert(slot._innerHTML.includes('Pack') && slot._innerHTML.includes('Shelter'), 'top category chips rendered');
    t.assert(slot._innerHTML.includes('gc-chip-more'), 'overflow chip rendered when more than 4 categories');
    t.assert(slot._innerHTML.includes('Weight breakdown'), 'weight breakdown shown for mixed weight types');
  });

  await tester.group('empty state shows the Open Gear Closet CTA (panel mount)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    const mounted = [];
    sb.sandbox.window.globalRightInspector = {
      mountPanel(panelId) { mounted.push(panelId); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('gc-open-closet-btn'), 'Open Gear Closet button exists');
    t.assert(slot._innerHTML.includes('Gear closet is empty'), 'empty state title rendered');
    const btn = slot.querySelector('#gc-open-closet-btn');
    t.assert(!!btn, 'CTA reachable via querySelector');
    t.assert(Array.isArray(slot._clickHandlers.click) && slot._clickHandlers.click.length > 0,
      'CTA is wired to a click listener');
    slot._clickHandlers.click[0]({});
    t.assert(mounted.indexOf('gear-closet') !== -1, 'CTA click mounts the gear-closet panel');
  });

  await tester.group('Phase 3: subscribes to keyed gear notifications and re-syncs count', (t) => {
    const i18n = minimalI18nDict();
    let gearCount = 2;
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
      getGearCount() { return gearCount; },
    };
    const items = [{ name: 'Pack' }, { name: 'Tent' }];
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: { td_gear_closet: JSON.stringify(items) }, appDataStore: store });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(store.subKey === 'gear' && typeof store.subFn === 'function',
      'mount subscribes to keyed "gear" exactly once');
    // Simulate a store notify (gear changed) — the callback re-syncs the badge.
    gearCount = 5;
    store.subFn(slot);
    t.assert(slot._innerHTML.includes('5 items') || slot._innerHTML.includes('5'),
      'notify re-renders the item count from store');
    sb.sandbox.window.unmountGearClosetWidget(slot);
    t.assert(store.unsubbed === true, 'unmount detaches the store subscription');
  });

  await tester.group('Phase 3: structure flip (empty -> populated) re-mounts the widget body', (t) => {
    const i18n = minimalI18nDict();
    let gearCount = 0;
    const storage = { td_gear_closet: '[]' };
    const store = {
      subKey: null,
      subFn: null,
      subscribe(key, fn) {
        this.subKey = key;
        this.subFn = fn;
        return function () {};
      },
      getGearCount() { return gearCount; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage, appDataStore: store });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('gc-open-closet-btn'), 'precondition: empty branch rendered');
    // Gear changes from 0 -> 3 items (storage + count both updated, as the
    // GearClosetPanel does before notifying). The targeted count sync cannot
    // cross the empty/populated structural boundary, so the widget re-mounts.
    gearCount = 3;
    storage.td_gear_closet = JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }, { name: 'Stove' }]);
    store.subFn(slot);
    t.assert(slot._innerHTML.indexOf('gc-open-closet-btn') === -1,
      'flip re-renders into the populated branch (empty CTA gone)');
    t.assert(slot._innerHTML.includes('3 items'),
      'flip renders the fresh item count');
  });

  await tester.group('the closet is read through its OWNER, not a private copy', (t) => {
    const i18n = minimalI18nDict();
    const owned = [{ name: 'Pack' }, { name: 'Tent' }, { name: 'Stove' }];
    // Nothing in the localStorage key — the list exists only behind the store.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.gearClosetStore = { read: () => owned.slice(), refresh: () => Promise.resolve(false) };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('3 items'),
      'the card counts the store\'s closet even when td_gear_closet is empty');
    t.assert(slot._innerHTML.indexOf('gc-open-closet-btn') === -1,
      'and does not paint the empty state over a populated closet');
  });

  await tester.group('a fresh boot ASKS the server instead of showing an empty closet', async (t) => {
    const i18n = minimalI18nDict();
    const storage = {};
    const items = [{ name: 'Pack', weight: 900 }, { name: 'Tent', weight: 600 }];
    let refreshes = 0;
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage });
    sb.sandbox.window.gearClosetStore = {
      read() {
        const raw = storage.td_gear_closet;
        return raw ? JSON.parse(raw) : [];
      },
      refresh() {
        refreshes++;
        // The store's ONE writer lands the server answer in both places.
        storage.td_gear_closet = JSON.stringify(items);
        return Promise.resolve(true);
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(refreshes === 1, 'mount asks the closet owner once when nothing is local');
    t.assert(slot._innerHTML.includes('Gear closet is empty'), 'precondition: empty state renders first');
    await new Promise((r) => setImmediate(r));
    t.assert(slot._innerHTML.includes('2 items'), 'the arrived closet re-renders the card');
    t.assert(slot._innerHTML.indexOf('gc-open-closet-btn') === -1,
      'and the empty CTA is gone');
  });

  await tester.group('a local closet is NOT re-fetched on every mount', (t) => {
    const i18n = minimalI18nDict();
    const items = [{ name: 'Pack' }, { name: 'Tent' }];
    let refreshes = 0;
    const sb = buildSandbox({
      overrides: { i18nDict: i18n },
      storage: { td_gear_closet: JSON.stringify(items) },
    });
    sb.sandbox.window.gearClosetStore = {
      read: () => items.slice(),
      refresh: () => { refreshes++; return Promise.resolve(true); },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.mountGearClosetWidget(buildMockSlot());
    t.assert(refreshes === 0, 'a populated closet needs no server round-trip on mount');
  });

  // The empty-closet mount fires its own read, and "the read succeeded" used
  // to be the only condition for re-rendering: a server answer of [] re-mounted
  // the card into the same empty branch, which fired the same read again — ~100
  // `getGearLibraryFull` requests in a burst, then 429 (user report 2026-11-13).
  await tester.group('an EMPTY server answer does not re-fetch in a loop', (t) => {
    const i18n = minimalI18nDict();
    let refreshes = 0;
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: { td_gear_closet: '[]' } });
    sb.sandbox.window.gearClosetStore = {
      read: () => [],
      readVisible: () => [],
      refresh: () => {
        refreshes++;
        // A regression spins forever; the cap turns the cycle into a `false`
        // answer so the assertion fails instead of hanging the suite.
        return Promise.resolve(refreshes < 6);
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    return new Promise((resolve) => setTimeout(resolve, 20)).then(() => {
      t.assert(refreshes === 1,
        'the empty-state read runs ONCE, not once per re-render (got ' + refreshes + ')');
      t.assert(slot._innerHTML.includes('Gear closet is empty'),
        'and the card keeps its empty state');
    });
  });

  await tester.group('the closet store\'s own DOM event repaints the card', (t) => {
    const i18n = minimalI18nDict();
    const storage = { td_gear_closet: '[]' };
    let gearCount = 0;
    const store = { subscribe: () => () => {}, getGearCount: () => gearCount };
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage, appDataStore: store });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('Gear closet is empty'), 'precondition: the empty branch painted first');

    // A background server resolve lands through the store, which announces
    // `td:gear-closet-changed` on the DOM as well as on the plugin bus. The
    // card used to listen only to the bus, so it kept the count it painted at
    // mount while the telemetry strip already read the new one.
    gearCount = 2;
    storage.td_gear_closet = JSON.stringify([{ name: 'Pack' }, { name: 'Tent' }]);
    const listeners = (sb.sandbox.window._listeners['td:gear-closet-changed'] || []).slice();
    t.assert(listeners.length === 1, 'mount listens for the store\'s own change event (got ' + listeners.length + ')');
    listeners.forEach((fn) => fn({}));
    t.assert(slot._innerHTML.includes('2 items'), 'the count follows the arriving closet (0 -> 2)');
    t.assert(slot._innerHTML.indexOf('gc-open-closet-btn') === -1,
      'and the empty state gives way to the populated branch');

    sb.sandbox.window.unmountGearClosetWidget(slot);
    t.assert((sb.sandbox.window._listeners['td:gear-closet-changed'] || []).length === 0,
      'unmount detaches the DOM listener');
  });

  await tester.group('unmountGearClosetWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountGearClosetWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
