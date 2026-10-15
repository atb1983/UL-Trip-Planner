/**
 * AdvicePanel.tests.js — Trip Advice panel contract, locale resolution and
 * i18n coverage for the advice catalogue.
 *
 * Coverage (6 groups):
 *   1. Panel contract — id / mount / unmount / refresh / getContent.
 *   2. Locale resolution — an ENGLISH user reads English advice.
 *   3. Locale resolution — a Spanish user reads Spanish advice.
 *   4. Locale default — unset / unrecognised `td_locale` falls back to English.
 *   5. Every catalogue category + every panel-chrome key has EN + ES entries.
 *   6. Graceful degradation when the catalogue module has not loaded.
 *
 * Why group 2 exists: the panel used to derive its locale by probing
 * `window.globalT('advice.panel.title')` and treating "the key resolved to
 * something" as Spanish. The probe answers *did the key resolve*, not *which
 * locale is active* — for an English user the key resolves to 'Trip Advice',
 * so the panel concluded 'es'. Every catalogue field is an { en, es } pair, so
 * that one probe rendered the entire panel's advice text in Spanish to English
 * readers. These assertions pin the observable behaviour instead of the
 * implementation.
 *
 * Run:    node src/panels/AdvicePanel.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

class Tester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  assert(condition, message) {
    if (condition) { this.passed++; }
    else { this.failed++; this.failures.push(message); console.log('  \u2717 ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log('  - ' + f));
    return this.failed === 0;
  }
}

const PANEL_DIR = __dirname;
const ROOT = path.join(PANEL_DIR, '..', '..');
const panelSrc = fs.readFileSync(path.join(PANEL_DIR, 'AdvicePanel.mjs'), 'utf8');
const catalogSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'TripAdviceCatalog.mjs'), 'utf8');

/** A catalogue record shaped exactly like the real one: every text field is an
 *  { en, es } pair (104/104 fields in TripAdviceCatalog.mjs are objects). */
const RAIN_ITEM = {
  id: 'rain-strategy',
  category: 'rain',
  priority: 1,
  title: { en: 'Rain Strategy', es: 'Estrategia de lluvia' },
  summary: { en: 'Pack a cover.', es: 'Lleva una funda.' },
  steps: [{ en: 'Cover the pack.', es: 'Cubre la mochila.' }],
  escalate: { sos: false, note: { en: '', es: '' } }
};

function buildPanel(opts) {
  opts = opts || {};
  const storage = Object.assign({}, opts.storage || {});
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; }
  };
  const win = {
    localStorage,
    // The shared-panel translator: real panels resolve dict keys through
    // window.globalT, falling back to the caller's literal.
    _sharedPanel: { t: (key, fallback) => (fallback !== undefined ? fallback : key) },
    console: { log() {}, warn() {}, error() {} }
  };
  if (opts.globalT) win.globalT = opts.globalT;
  if (opts.catalog) win.TripAdviceCatalog = opts.catalog;
  const slot = {
    id: 'test-advice-slot',
    innerHTML: '',
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const sandbox = { window: win, document, console: win.console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(panelSrc, sandbox, { filename: 'AdvicePanel.mjs' });
  return { sandbox, win, slot };
}

/** The app's real translator behaves this way for an English user: a key that
 *  HAS an English entry resolves to that English string. */
function englishGlobalT(known) {
  return function (key) {
    return Object.prototype.hasOwnProperty.call(known, key) ? known[key] : key;
  };
}

function catalogWith(items) {
  return {
    resolveAdviceContext: () => ({ hasTrip: true, season: 'fall' }),
    pickAdviceForTrip: () => ({ tips: items.slice(), emergency: [] })
  };
}

(async function run() {
  const tester = new Tester();

  // ── 1. Panel contract ────────────────────────────────────────────────────
  console.log('\npanel contract: registry shape, mount / unmount / refresh / getContent');
  {
    const { win, slot } = buildPanel({ catalog: catalogWith([RAIN_ITEM]), storage: { td_locale: 'en' } });
    const panel = win.AdvicePanel;
    tester.assert(!!panel, 'window.AdvicePanel is published for the shell registry');
    tester.assert(panel && panel.id === 'advice', 'panel id is "advice" (the rail tab + RPC id)');
    ['mount', 'unmount', 'refresh', 'getContent'].forEach((fn) => {
      tester.assert(panel && typeof panel[fn] === 'function', 'panel implements ' + fn + '()');
    });
    // Opens in the rail SHEET (the full modal panel the Gear Closet uses), not
    // as a small shared-modal card. globalShowPanel mounts a panel in the sheet
    // when it carries `_isBridge` and otherwise renders getContent() into the
    // shared modal — so this one flag IS the difference the user reported.
    tester.assert(panel && panel._isBridge === true,
      'panel sets _isBridge (globalShowPanel then mounts the sheet, not the shared-modal card)');
    const mounted = panel.mount(slot, {});
    tester.assert(mounted === true, 'mount(slot) reports success');
    tester.assert(slot.innerHTML.indexOf('advice-full-wrap') >= 0, 'mount renders the panel body into the slot');
    const refreshed = panel.refresh(slot, {});
    tester.assert(refreshed === true, 'refresh(slot) reports success');
    tester.assert(slot.innerHTML.indexOf('advice-full-wrap') >= 0, 'refresh re-renders the panel body');
    panel.unmount(slot);
    tester.assert(slot.innerHTML === '', 'unmount clears the slot');
    const content = panel.getContent({});
    tester.assert(typeof content === 'string' && content.indexOf('advice-full-wrap') >= 0,
      'getContent() returns the full panel HTML for the shared-modal path');
  }

  // ── 2. An English user must read English advice ───────────────────────────
  console.log('\nlocale: an ENGLISH user reads English advice text (regression)');
  {
    const { win } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' },
      globalT: englishGlobalT({ 'advice.panel.title': 'Trip Advice' })
    });
    const html = win.AdvicePanel.getContent({});
    tester.assert(html.indexOf('Rain Strategy') >= 0,
      'English locale renders the English title');
    tester.assert(html.indexOf('Estrategia de lluvia') < 0,
      'English locale does NOT leak the Spanish title (the locale probe used to answer "es")');
    tester.assert(html.indexOf('Pack a cover.') >= 0, 'English locale renders the English summary');
    tester.assert(html.indexOf('Lleva una funda.') < 0, 'English locale does not leak the Spanish summary');
    tester.assert(html.indexOf('Cover the pack.') >= 0, 'English locale renders the English step');
  }

  // ── 3. A Spanish user must read Spanish advice ────────────────────────────
  console.log('\nlocale: a SPANISH user reads Spanish advice text');
  {
    const { win } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'es' },
      // The app's translator for a Spanish user: the key resolves to its
      // Spanish value (which is why the old probe happened to be right for
      // Spanish readers and only wrong for English ones).
      globalT: englishGlobalT({ 'advice.panel.title': 'Consejos del Viaje' })
    });
    const html = win.AdvicePanel.getContent({});
    tester.assert(html.indexOf('Estrategia de lluvia') >= 0, 'Spanish locale renders the Spanish title');
    tester.assert(html.indexOf('Rain Strategy') < 0, 'Spanish locale does not fall back to the English title');
    tester.assert(html.indexOf('Lleva una funda.') >= 0, 'Spanish locale renders the Spanish summary');
  }

  // ── 4. Locale default ────────────────────────────────────────────────────
  console.log('\nlocale: unset or unrecognised td_locale defaults to English');
  {
    const cases = [
      { label: 'no td_locale at all', storage: {} },
      { label: 'an unrecognised td_locale value', storage: { td_locale: 'fr' } }
    ];
    cases.forEach((c) => {
      const { win } = buildPanel({
        catalog: catalogWith([RAIN_ITEM]),
        storage: c.storage,
        // globalT is present and resolves — the exact condition under which the
        // old probe wrongly answered 'es'.
        globalT: englishGlobalT({ 'advice.panel.title': 'Trip Advice' })
      });
      const html = win.AdvicePanel.getContent({});
      tester.assert(html.indexOf('Rain Strategy') >= 0, c.label + ' still renders English advice');
      tester.assert(html.indexOf('Estrategia de lluvia') < 0, c.label + ' does not assume Spanish');
    });
  }

  // ── 5. i18n coverage: catalogue categories + panel chrome ────────────────
  console.log('\ni18n: every catalogue category and panel-chrome key has EN + ES entries');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    // Load the REAL catalogue so the coverage check follows the content, not a list.
    const catSandbox = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(catSandbox);
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TripAdviceCatalog.mjs' });
    const items = catSandbox.window.TripAdviceCatalog && catSandbox.window.TripAdviceCatalog.ADVICE_ITEMS;
    tester.assert(Array.isArray(items) && items.length > 0, 'precondition: real catalogue exposes its items');

    const categories = [];
    (items || []).forEach((item) => {
      if (item.category && categories.indexOf(item.category) < 0) categories.push(item.category);
    });
    tester.assert(categories.length > 0, 'precondition: catalogue declares categories');
    categories.forEach((cat) => {
      const key = 'advice.category.' + cat;
      tester.assert(!!dict.en[key], 'EN label exists for catalogue category "' + cat + '" (' + key + ')');
      tester.assert(!!dict.es[key], 'ES label exists for catalogue category "' + cat + '" (' + key + ')');
    });

    // The panel's own chrome keys (the dynamic `advice.category.` prefix above
    // covers the per-category labels).
    const PANEL_KEYS = [
      'advice.panel.title',
      'advice.panel.subtitle',
      'advice.panel.noTrip',
      'advice.panel.noWeather',
      'advice.panel.emergency',
      'advice.panel.noMatchingAdvice',
      'advice.panel.sos_button',
      'advice.panel.escalate_sos',
      'advice.category.all'
    ];
    PANEL_KEYS.forEach((key) => {
      tester.assert(!!dict.en[key], 'EN entry exists for panel key ' + key);
      tester.assert(!!dict.es[key], 'ES entry exists for panel key ' + key);
    });

    // The rail-sheet head names this panel through the shell dictionary. Without
    // the key the prettifier derives "Advice" from the id, so the sheet header
    // would be the one surface using a second name for the same panel.
    tester.assert(dict.en['shell.sheet.title.advice'] === 'Trip Advice',
      'the sheet head reads "Trip Advice" in EN (got "' + dict.en['shell.sheet.title.advice'] + '")');
    tester.assert(!!dict.es['shell.sheet.title.advice'],
      'the sheet head has an ES label (got "' + dict.es['shell.sheet.title.advice'] + '")');
  }

  // ── 6. Graceful degradation ──────────────────────────────────────────────
  console.log('\ndegradation: no catalogue loaded still renders a usable panel');
  {
    const { win, slot } = buildPanel({ storage: { td_locale: 'en' } });
    let threw = null;
    let html = '';
    try { html = win.AdvicePanel.getContent({}); } catch (e) { threw = e; }
    tester.assert(threw === null, 'getContent() does not throw without window.TripAdviceCatalog');
    tester.assert(html.indexOf('advice-full-wrap') >= 0, 'panel still renders its shell without a catalogue');
    let mountThrew = null;
    try { win.AdvicePanel.mount(slot, {}); } catch (e) { mountThrew = e; }
    tester.assert(mountThrew === null, 'mount() does not throw without a catalogue');
    tester.assert(slot.innerHTML.indexOf('advice-full-wrap') >= 0, 'mount still renders the panel shell');
  }

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('AdvicePanel.tests.js crashed:', err && err.stack ? err.stack : err);
  process.exit(1);
});
