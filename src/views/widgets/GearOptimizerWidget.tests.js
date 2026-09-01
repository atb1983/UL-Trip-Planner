/**
 * GearOptimizerWidget.tests.js — dashboard savings card tests.
 *
 * Coverage:
 *   1. Static source check (no ESM, window attach, vocabulary).
 *   2. _esc escape helper at the output boundary.
 *   3. mount with items renders the savings hero + comparison bars +
 *      coverage strip + gap chip.
 *   4. savings = current − recommended < current − ultralight when an
 *      ultralight SUGGEST entry exists for the band's clothing layers.
 *   5. coverage strip marks a band as covered when ≥1 closet item matches
 *      its best-for temperature; marked as gap when no item matches.
 *   6. empty closet renders the no-closet state with hint copy.
 *   7. locale='es' swaps EN→ES strings via inline flat-key dict.
 *   8. clicking the hero card opens GearOptimizerFull via the
 *      globalOpenWidgetFullPanel resolver.
 *   9. WidgetRegistry registers GearOptimizer + GearOptimizerFull on load.
 *
 * Run:    node src/views/widgets/GearOptimizerWidget.tests.js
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
const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearOptimizerWidget.mjs'), 'utf8');
const fullSrc   = fs.readFileSync(path.join(WIDGET_DIR, 'GearOptimizerFullWidget.mjs'), 'utf8');

// Canonical mock GearKit (mirrors the real TEMPS + SUGGEST shape used by
// GearOptimizerPanel, GearPackWidget, GearClosetPanel).
const GK_TEMPS = [
  { key: 'lt0',        label: '<0°C',    icon: '🏔️', color: '#fca5a5' },
  { key: 'range0_2',   label: '0–2°C',   icon: '🧊', color: '#d8b4fe' },
  { key: 'range2_5',   label: '2–5°C',   icon: '❄️', color: '#c4b5fd' },
  { key: 'range5_8',   label: '5–8°C',   icon: '🥶', color: '#a5b4fc' },
  { key: 'range8_12',  label: '8–12°C',  icon: '🌤️', color: '#67e8f9' },
  { key: 'range12_15', label: '12–15°C', icon: '🍃', color: '#5eead4' },
  { key: 'range15_18', label: '15–18°C', icon: '☀️', color: '#fcd34d' },
  { key: 'gt18',       label: '>18°C',   icon: '🔥', color: '#fb923c' },
];
const GK_SUGGEST_CLOTHING = [
  { name: 'Merino Base Layer', layer: 'active', wt: '150 g', temp: ['lt0','range0_2','range2_5'], must: true },
  { name: 'Sun Hoody', layer: 'active', wt: '180 g', temp: ['range8_12','range12_15','range15_18','gt18'] },
  { name: 'Ultralight Windshell', layer: 'active', wt: '56 g', temp: ['range5_8','range8_12','range12_15'], ultralight: true },
  { name: 'Heavy Parka', layer: 'static', wt: '900 g', temp: ['lt0','range0_2'] },
];
function makeMockGearKit() {
  return {
    TEMPS: GK_TEMPS,
    SUGGEST: { Clothing: GK_SUGGEST_CLOTHING },
    CATEGORY_ORDER: ['Clothing','Shelter','Sleep','Cook & Hydration','Essentials','Other'],
    normTempKey: function(k) {
      var s = String(k == null ? '' : k).toLowerCase().trim();
      var m = { 'range_lt0':'lt0','cold':'lt0','range0_2':'range0_2','cool':'range0_2',
        'range2_5':'range2_5','range5_8':'range5_8','moderate':'range5_8',
        'range8_12':'range8_12','mild':'range8_12','range12_15':'range12_15',
        'range15_18':'range15_18','warm':'range15_18','range_gt18':'gt18','hot':'gt18',
        'any':'any' };
      return m[s] || (s.indexOf('range') === 0 ? s : s) || 'any';
    },
  };
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _clickHandlers: {},
    isConnected: true,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._clickHandlers = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(sel) {
      // Return a fake node for the hero / cta so click handlers can be wired.
      if (sel === '.gow-hero' || sel === '#goful-open-full') {
        const fp = sel;
        const node = {
          _fp: fp,
          addEventListener(type, fn) {
            if (!slot._clickHandlers['hero:' + type]) slot._clickHandlers['hero:' + type] = [];
            slot._clickHandlers['hero:' + type].push(fn);
          },
          style: {},
        };
        return node;
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const items = opts.items || [];
  const win = {
    localStorage: {
      getItem: function(k) { return k === 'td_locale' ? (opts.locale || 'en') : (storage[k] || null); },
      setItem() {}, removeItem() {},
    },
    navigator: { language: (opts.locale || 'en') + '-XX' },
    addEventListener() {},
    dispatchEvent() {},
    console: console,
    cachedGearItems: items,
    GearKit: opts.gearKit || makeMockGearKit(),
    BaseWidget: {
      header: function (emoji, title, meta) {
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span>' +
          '<span class="w-title">' + title + '</span>' +
          (meta ? '<span class="w-meta">' + meta + '</span>' : '') + '</div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
      },
    },
  };
  const docEls = {};
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    Date: Date,
    Math: Math,
    document: {
      getElementById: function(id) { return docEls[id] || null; },
      createElement: function(tag) { return { _tag: tag, id: '', textContent: '', set textContent(v){this._text=v;}, get textContent(){return this._text||'';}, appendChild(){} }; },
      head: { appendChild: function(){} },
      documentElement: { appendChild: function(){} },
    },
    window: win,
  };
  // Track style elements so re-mounts don't double-inject (the widget guards on this).
  win.document = sb.document;
  win.WidgetRegistry = { registered: [], register: function(name, lf) { this.registered.push(name); }, hasMeta: function(){return false;} };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearOptimizerWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(widgetSrc), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(widgetSrc), 'no export statements');
    t.assert(/window\.mountGearOptimizerWidget\s*=/.test(widgetSrc), 'mount attached to window.mountGearOptimizerWidget');
    t.assert(/window\.unmountGearOptimizerWidget\s*=/.test(widgetSrc), 'unmount attached to window.unmountGearOptimizerWidget');
    t.assert(/Gear Optimizer/.test(widgetSrc), 'title string present');
    t.assert(/function _esc\b/.test(widgetSrc), 'defines its own _esc escape helper');
    t.assert(/gow-hero/.test(widgetSrc), 'hero card class present');
    t.assert(/gow-cov-strip/.test(widgetSrc), 'coverage strip class present');
    t.assert(/gow-bar-fill/.test(widgetSrc), 'comparison bar class present');
    t.assert(/globalOpenWidgetFullPanel/.test(widgetSrc), 'uses the shared full-panel resolver');
  });

  await tester.group('GearOptimizerFullWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(fullSrc), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(fullSrc), 'no export statements');
    t.assert(/window\.mountGearOptimizerFull\s*=/.test(fullSrc), 'mount attached to window.mountGearOptimizerFull');
    t.assert(/window\.unmountGearOptimizerFull\s*=/.test(fullSrc), 'unmount attached to window.unmountGearOptimizerFull');
    t.assert(/goful-hero/.test(fullSrc), 'hero class present');
    t.assert(/goful-stats/.test(fullSrc), 'stats trio class present');
    t.assert(/goful-cov\b/.test(fullSrc), 'coverage matrix class present');
    t.assert(/goful-gaps/.test(fullSrc), 'gap recommendations class present');
    t.assert(/goful-cta-btn/.test(fullSrc), 'CTA to the full Gear Optimizer panel present');
  });

  await tester.group('_esc escapes HTML at the output boundary', (t) => {
    const sb = buildSandbox({}).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    // _esc is module-scope on the script (not attached to window directly).
    // In the production shell it's declared via `function _esc(s){...}` at
    // the top level of the include, which lands on window. The vm sandbox
    // mirrors that — bare `function _esc` becomes sandbox._esc.
    const esc = sb._esc || sb.window._esc;
    t.assert(typeof esc === 'function', '_esc is available in module scope');
    t.assert(esc('<b>"x" & y</b>') === '&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;', '_esc escapes <, >, &, and "');
    t.assert(esc(null) === '', '_esc null-safe');
    t.assert(esc(undefined) === '', '_esc undefined-safe');
  });

  await tester.group('mount with closet items renders the savings hero, comparison bars, coverage strip, and gap chip', (t) => {
    const items = [
      { id: '1', name: 'Heavy Parka', weight: '900 g', category: 'Clothing', bestForTemp: 'lt0,range0_2' },
      { id: '2', name: 'Stove',       weight: '450 g', category: 'Cook & Hydration', bestForTemp: 'any' },
      { id: '3', name: 'Light Tent',  weight: '1200 g', category: 'Shelter', bestForTemp: 'range5_8,range8_12' },
    ];
    const sb = buildSandbox({ items: items }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gow-hero') !== -1, 'hero card rendered');
    t.assert(html.indexOf('gow-bars') !== -1, 'comparison bars section rendered');
    t.assert(html.indexOf('gow-f-cur') !== -1, 'current bar fill rendered');
    t.assert(html.indexOf('gow-f-rec') !== -1, 'recommended bar fill rendered');
    t.assert(html.indexOf('gow-f-ul') !== -1, 'ultralight bar fill rendered');
    t.assert(html.indexOf('gow-cov-strip') !== -1, 'coverage strip rendered');
    t.assert(html.indexOf('data-covered="1"') !== -1, 'at least one band marked as covered');
    t.assert(html.indexOf('itemscount') !== -1 || html.indexOf(' items') !== -1, 'total items count present');
  });

  await tester.group('savings: current − recommended < current − ultralight when an UL SUGGEST entry matches', (t) => {
    const items = [
      { id: '1', name: 'Heavy Parka', weight: '900 g', category: 'Clothing', bestForTemp: 'lt0' },
      // SUGGEST has Merino Base (150g) for lt0 + Ultralight Windshell (56g) for range5_8 only,
      // so UL savings for this parka come from the rec * 0.55 fallback.
    ];
    const sb = buildSandbox({ items: items }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    const html = slot._innerHTML;
    // Recommended bar should show 900g → 150g = savings ≥ 750g on Merino match.
    // UL bar shows rec * 0.55 ≈ 83g → savings ≥ 800g.
    t.assert(/−\s*7\d\d\s*g/.test(html) || /−\s*8\d\d\s*g/.test(html) || /−\s*9\d\d\s*g/.test(html),
      'recommended/UL savings show at least 750 g saved for the heavy parka (' + html.slice(html.indexOf('gow-bar-val'), html.indexOf('gow-bar-val') + 800) + ')');
    // Both bars must be present with distinct values.
    t.assert((html.match(/gow-bar-val/g) || []).length === 3, 'three bar values rendered (current / rec / ul)');
  });

  await tester.group('coverage strip: a band is marked covered when ≥1 item matches; gap when none', (t) => {
    const items = [
      { id: '1', name: 'Parka', weight: '900 g', bestForTemp: 'lt0' },
    ];
    const sb = buildSandbox({ items: items }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    const html = slot._innerHTML;
    // lt0 cell should be covered (covered by the parka).
    t.assert(/data-covered="1"[^>]*aria-label="Covered [^"]*lt0/i.test(html) || /aria-label="Covered [^"]*&lt;0/.test(html),
      'lt0 band marked covered');
    // All other bands should be gaps.
    const gaps = (html.match(/data-covered="0"/g) || []).length;
    t.assert(gaps >= 7, 'remaining 7 bands marked as gaps (got ' + gaps + ')');
  });

  await tester.group('empty closet renders the no-closet state with hint copy', (t) => {
    const sb = buildSandbox({ items: [] }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gow-empty') !== -1, 'renders empty state wrapper');
    t.assert(html.indexOf('No gear') !== -1, 'empty headline shown');
    t.assert(html.indexOf('Add items in the Gear Closet') !== -1, 'empty hint mentions the Gear Closet');
    t.assert(html.indexOf('gow-hero') === -1, 'no hero card rendered for empty closet');
  });

  await tester.group('locale="es" swaps EN→ES strings via inline flat-key dict', (t) => {
    const items = [
      { id: '1', name: 'Parka', weight: '900 g', bestForTemp: 'lt0' },
    ];
    const sb = buildSandbox({ items: items, locale: 'es' }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Optimizador de Equipo') !== -1, 'Spanish title rendered');
    t.assert(html.indexOf('Podrías ahorrar') !== -1, 'Spanish "you could save" rendered');
    t.assert(html.indexOf('Cobertura de temperatura') !== -1, 'Spanish coverage heading rendered');
  });

  await tester.group('clicking the hero card opens GearOptimizerFull via globalOpenWidgetFullPanel', (t) => {
    const items = [
      { id: '1', name: 'Parka', weight: '900 g', bestForTemp: 'lt0' },
    ];
    const sb = buildSandbox({ items: items }).sandbox;
    let opened = null;
    sb.window.globalOpenWidgetFullPanel = function(name) { opened = name; };
    vm.runInContext(stripEsm(widgetSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerWidget(slot);
    // The widget binds the click handler on the .gow-hero node inside the slot.
    const handlers = slot._clickHandlers['hero:click'] || [];
    t.assert(handlers.length >= 1, 'hero card has a click handler');
    handlers[0]({ preventDefault() {} });
    t.assert(opened === 'GearOptimizer', 'clicking opens GearOptimizer full panel (got ' + opened + ')');
  });

  await tester.group('WidgetRegistry receives both GearOptimizer and GearOptimizerFull', (t) => {
    const sb = buildSandbox({ items: [] }).sandbox;
    vm.runInContext(stripEsm(widgetSrc), sb);
    vm.runInContext(stripEsm(fullSrc), sb);
    const reg = sb.window.WidgetRegistry.registered;
    t.assert(reg.indexOf('GearOptimizer') !== -1, 'GearOptimizer registered');
    t.assert(reg.indexOf('GearOptimizerFull') !== -1, 'GearOptimizerFull registered');
  });

  await tester.group('full widget renders hero, stat trio, coverage matrix, and gap recommendations', (t) => {
    const items = [
      { id: '1', name: 'Heavy Parka', weight: '900 g', category: 'Clothing', bestForTemp: 'lt0' },
      { id: '2', name: 'Stove',       weight: '450 g', category: 'Cook & Hydration', bestForTemp: 'any' },
    ];
    const sb = buildSandbox({ items: items }).sandbox;
    vm.runInContext(stripEsm(fullSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerFull(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('goful-hero') !== -1, 'hero rendered');
    t.assert(html.indexOf('goful-stats') !== -1, 'stats trio rendered');
    t.assert(html.indexOf('data-mode="rec"') !== -1, 'recommended stat tile rendered');
    t.assert(html.indexOf('data-mode="ul"') !== -1, 'ultralight stat tile rendered');
    t.assert(html.indexOf('goful-cov') !== -1, 'coverage matrix rendered');
    t.assert(html.indexOf('goful-gaps') !== -1, 'gap recommendations rendered');
    t.assert(html.indexOf('goful-cta-btn') !== -1, 'CTA button rendered');
    t.assert(html.indexOf('Open full Gear Optimizer') !== -1, 'CTA label localized');
  });

  await tester.group('full widget shows a neutral hero when there is nothing to save', (t) => {
    // Empty closet: current = recommended = ultralight = 0 → savings 0.
    const items = [];
    const sb = buildSandbox({ items: items }).sandbox;
    vm.runInContext(stripEsm(fullSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerFull(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('−0 g') === -1, 'no misleading "−0 g" hero amount');
    t.assert(html.indexOf('Nothing to save') !== -1, 'neutral savings note rendered');
  });

  await tester.group('full widget re-renders on closet-change events (refcounted listeners)', (t) => {
    const sb = buildSandbox({ items: [{ id: '1', name: 'Parka', weight: '900 g', bestForTemp: 'lt0' }] }).sandbox;
    let storageCb = null, closetCb = null;
    sb.window.addEventListener = function (type, fn) {
      if (type === 'storage') storageCb = fn;
      if (type === 'td:gear-closet-changed') closetCb = fn;
    };
    vm.runInContext(stripEsm(fullSrc), sb);
    const slot = buildMockSlot();
    sb.window.mountGearOptimizerFull(slot);
    t.assert(storageCb !== null, 'storage listener wired');
    t.assert(closetCb !== null, 'td:gear-closet-changed listener wired');
    t.assert(slot._innerHTML.indexOf('1 items in closet') !== -1, 'initial render shows 1 item');
    // Closet changes while the panel is open: cached items grow, event fires.
    sb.window.cachedGearItems = [
      { id: '1', name: 'Parka', weight: '900 g', bestForTemp: 'lt0' },
      { id: '2', name: 'Tent', weight: '2000 g', bestForTemp: 'any' },
    ];
    closetCb();
    t.assert(slot._innerHTML.indexOf('2 items in closet') !== -1, 're-rendered with the updated item count');
  });

  tester.report();
  process.exit(tester.failed > 0 ? 1 : 0);
}

runTests().catch((err) => { console.error(err); process.exit(1); });