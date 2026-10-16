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
    // window.globalT, falling back to the caller's literal. A group that needs
    // the REAL dictionary strings (the context line's phase/season labels) pass
    // their own `sharedT`.
    _sharedPanel: { t: opts.sharedT || ((key, fallback) => (fallback !== undefined ? fallback : key)) },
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
  // The panel wires its pills through ONE document-level delegated listener
  // (there are no inline handlers any more), so the harness records what the
  // panel registers and the pill group dispatches a real click through it.
  const listeners = {};
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); }
  };
  const sandbox = { window: win, document, console: win.console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(panelSrc, sandbox, { filename: 'AdvicePanel.mjs' });
  return { sandbox, win, slot, listeners };
}

/**
 * A DOM node just real enough for the filter: classList.toggle + getAttribute /
 * setAttribute + the two querySelectorAll selectors the panel asks for. The
 * root's querySelector serves the "nothing matches" note.
 */
function fakeNode(className, attrs, kids) {
  const classes = new Set(String(className || '').split(/\s+/).filter(Boolean));
  const a = Object.assign({}, attrs || {});
  const children = kids || {};
  const node = {
    className,
    parentNode: null,
    hidden: false,
    style: {},
    attrs: a,
    classList: {
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
      contains: (name) => classes.has(name)
    },
    getAttribute: (n) => (Object.prototype.hasOwnProperty.call(a, n) ? String(a[n]) : null),
    setAttribute: (n, v) => { a[n] = String(v); },
    querySelector: (sel) => (sel === '.af-empty' ? (children.empty || null) : null),
    querySelectorAll: (sel) => {
      if (sel.indexOf('advice-full-category') >= 0) return children.chips || [];
      if (sel.indexOf('advice-full-card') >= 0) return children.cards || [];
      return [];
    }
  };
  return node;
}

/** The app's real translator behaves this way for an English user: a key that
 *  HAS an English entry resolves to that English string. */
function englishGlobalT(known) {
  return function (key) {
    return Object.prototype.hasOwnProperty.call(known, key) ? known[key] : key;
  };
}

function catalogWith(items, emergency, ctx) {
  return {
    resolveAdviceContext: () => Object.assign({ hasTrip: true, season: 'fall' }, ctx || {}),
    pickAdviceForTrip: () => ({ tips: items.slice(), emergency: (emergency || []).slice() })
  };
}

/** The app's translator for one locale, backed by the REAL flat dictionary —
 *  the same `globalT → flat dict → locale` chain the shipped panel resolves
 *  through. A missing key echoes the caller's literal, exactly as globalT does. */
function dictTranslator(dict, locale) {
  const table = dict[locale] || {};
  return function (key, fallback) {
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
    return fallback !== undefined ? fallback : key;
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
      'advice.panel.categories',
      'advice.panel.sosUnavailable',
      // The context line's vocabulary. `ctx.phase` / `ctx.season` are internal
      // tokens ('pre-deploy', 'fall'), so each one the panel can print needs a
      // human label in both locales.
      'advice.ctx.phase.preDeploy',
      'advice.ctx.phase.active',
      'advice.ctx.phase.complete',
      'advice.ctx.season.spring',
      'advice.ctx.season.summer',
      'advice.ctx.season.fall',
      'advice.ctx.season.winter',
      'advice.category.all'
    ];
    PANEL_KEYS.forEach((key) => {
      tester.assert(!!dict.en[key], 'EN entry exists for panel key ' + key);
      tester.assert(!!dict.es[key], 'ES entry exists for panel key ' + key);
    });

    // The pills read these labels side by side, so a lower-cased EN value is
    // visible ("animal" sat between "Navigation" and "Gear"). One rule, every
    // label: the first letter is upper-case.
    categories.concat(['all']).forEach((cat) => {
      const en = dict.en['advice.category.' + cat];
      tester.assert(!!en && en.charAt(0) === en.charAt(0).toUpperCase(),
        'EN pill label for "' + cat + '" is capitalised (got ' + JSON.stringify(en) + ')');
    });

    // A glyph the catalogue lost renders as U+FFFD — four animal items shipped
    // with one. The content must not carry it, and the panel must not print it
    // if it ever comes back.
    const brokenEmoji = (items || []).filter((item) => /\uFFFD/.test(String(item.emoji || '')) || /^\s|\s$/.test(String(item.emoji || '')));
    tester.assert(brokenEmoji.length === 0,
      'no catalogue emoji is a replacement char or padded (found ' + brokenEmoji.map((i) => i.id + '=' + JSON.stringify(i.emoji)).join(', ') + ')');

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

  // ── 7. Category pills ────────────────────────────────────────────────────
  console.log('\ncategory pills: real buttons, painted state, and a click that filters');
  {
    const { win, listeners } = buildPanel({
      catalog: catalogWith(
        [RAIN_ITEM, Object.assign({}, RAIN_ITEM, { id: 'heat-item', category: 'heat' })],
        [Object.assign({}, RAIN_ITEM, { id: 'sos-item', category: 'emergency', escalate: { sos: true, note: { en: 'go now', es: 've ya' } } })]
      ),
      storage: { td_locale: 'en' }
    });
    const html = win.AdvicePanel.getContent({});

    tester.assert(html.indexOf('onclick=') < 0,
      'the panel HTML carries NO inline onclick (pills and SOS are delegated)');

    const chipTags = html.match(/<button type="button" class="advice-full-category[^>]*>/g) || [];
    const allChip = chipTags.find((t) => t.indexOf('data-category="all"') >= 0);
    const rainChipTag = chipTags.find((t) => t.indexOf('data-category="rain"') >= 0);
    tester.assert(!!allChip && allChip.indexOf('aria-pressed="true"') >= 0 && allChip.indexOf('active') >= 0,
      'All renders as a real button, marked selected (active + aria-pressed="true")');
    tester.assert(!!rainChipTag && rainChipTag.indexOf('aria-pressed="false"') >= 0 && rainChipTag.indexOf('active') < 0,
      'a category pill renders unselected (aria-pressed="false", no .active)');
    tester.assert(chipTags.length === 3, 'one pill per category plus All (got ' + chipTags.length + ')');

    const cardTags = html.match(/<div class="advice-full-card[^>]*>/g) || [];
    const rainCardTag = cardTags.find((t) => t.indexOf('data-category="rain"') >= 0);
    const sosCardTag = cardTags.find((t) => t.indexOf('data-advice-group="emergency"') >= 0);
    tester.assert(!!rainCardTag && rainCardTag.indexOf('data-advice-group="tips"') >= 0,
      'tip cards carry their category AND their group (the filter target)');
    tester.assert(!!sosCardTag && sosCardTag.indexOf('data-category="emergency"') >= 0,
      'emergency cards are tagged as their own group');

    // ── a real click, through the listener the panel itself registered ──
    const clickFns = listeners.click || [];
    tester.assert(clickFns.length === 1,
      'exactly ONE document click listener is registered (delegated, not one per pill)');

    const note = fakeNode('af-empty', {}, {});
    const chips = ['all', 'rain', 'heat', 'storm'].map((c) => fakeNode('advice-full-category' + (c === 'all' ? ' active' : ''), { 'data-category': c }, {}));
    const cards = [
      fakeNode('advice-full-card', { 'data-advice-group': 'tips', 'data-category': 'rain' }, {}),
      fakeNode('advice-full-card', { 'data-advice-group': 'tips', 'data-category': 'heat' }, {}),
      fakeNode('advice-full-card', { 'data-advice-group': 'emergency', 'data-category': 'emergency' }, {})
    ];
    const root = fakeNode('advice-full-wrap', {}, { chips, cards, empty: note });
    const row = fakeNode('advice-full-chips', {}, {});
    row.parentNode = root;
    // Every chip hangs off the row, exactly as the rendered markup nests them —
    // the listener walks up from the click target to find the panel body.
    chips.forEach((c) => { c.parentNode = row; });
    const rainChip = chips[1];

    clickFns[0]({ target: rainChip });
    tester.assert(rainChip.getAttribute('aria-pressed') === 'true' && rainChip.classList.contains('active'),
      'clicking a pill marks it selected (aria-pressed="true" + .active) — the state the row never painted');
    tester.assert(chips[0].getAttribute('aria-pressed') === 'false' && !chips[0].classList.contains('active'),
      'the previously selected pill is cleared');
    tester.assert(!cards[0].classList.contains('advice-hidden'), 'the matching card stays visible');
    tester.assert(cards[1].classList.contains('advice-hidden'), 'a card from another category is hidden');
    tester.assert(!cards[2].classList.contains('advice-hidden'), 'emergency advice is never filtered away');
    tester.assert(note.hidden === true, 'the "nothing matches" note stays hidden while tips are visible');

    // A chip whose category matches no card (the catalogue can change under a
    // live panel) must unhide the note rather than leave an empty screen.
    clickFns[0]({ target: chips[3] });
    tester.assert(cards[0].classList.contains('advice-hidden') && cards[1].classList.contains('advice-hidden'),
      'switching pills hides the previous category again');
    tester.assert(note.hidden === false,
      'a category with no matching card unhides the "nothing matches" note');

    // Selecting a real category must survive a re-render — the state is painted
    // into the chips at render time, not only by the click handler.
    clickFns[0]({ target: chips[2] });   // heat (a card exists for it)
    const remount = win.AdvicePanel.getContent({});
    tester.assert(/class="advice-full-category active" data-category="heat" aria-pressed="true"/.test(remount),
      'a re-render keeps the selected pill selected');
    // Count pill BUTTONS, not the whole document: the injected stylesheet also
    // mentions [aria-pressed="true"] in the .active rule.
    tester.assert((remount.match(/<button type="button" class="advice-full-category[^>]*aria-pressed="true"/g) || []).length === 1,
      'exactly one pill is selected after a re-render');

    // A selection the next render cannot show a pill for falls back to All —
    // never "every row hidden behind a category you cannot clear".
    win._adviceOnCategorySelect('storm');
    const afterGone = win.AdvicePanel.getContent({});
    tester.assert(/class="advice-full-category active" data-category="all" aria-pressed="true"/.test(afterGone),
      'a selection with no pill in the new render falls back to All');
    tester.assert((afterGone.match(/<div class="advice-full-card[^>]*advice-hidden/g) || []).length === 0,
      'and no card is left hidden behind it');

    // ── SOS: the delegated hook runs the chain the inline handler carried ──
    const sosBtn = fakeNode('af-sos-btn', { 'data-advice-sos': '' }, {});
    let sosCalls = 0;
    win.runEmergencySosAction = () => { sosCalls++; };
    clickFns[0]({ target: sosBtn });
    tester.assert(sosCalls === 1,
      'the SOS button reaches runEmergencySosAction through the delegated listener');

    delete win.runEmergencySosAction;
    const toasts = [];
    win.toast = (msg, tone) => toasts.push(msg + '|' + tone);
    clickFns[0]({ target: sosBtn });
    tester.assert(toasts.length === 1 && toasts[0] === 'SOS unavailable in this view|error',
      'with no SOS seam the user gets the "unavailable" toast (hardcoded English inside the inline handler before)');
  }

  // ── 8. A glyph the catalogue lost never reaches the screen ──────────────
  console.log('\nemoji: a broken catalogue glyph degrades to the generic card icon');
  {
    const broken = Object.assign({}, RAIN_ITEM, { id: 'broken-emoji', emoji: '\uFFFD' });
    const { win } = buildPanel({ catalog: catalogWith([broken]), storage: { td_locale: 'en' } });
    const html = win.AdvicePanel.getContent({});
    tester.assert(html.indexOf('\uFFFD') < 0, 'U+FFFD is never rendered, whatever the catalogue holds');
    tester.assert(html.indexOf('📄') >= 0, 'the card falls back to the generic advice icon');
  }

  // ── 9. The context line ──────────────────────────────────────────────────
  // The user report: the head read "No active trip — general advice only" over
  // a trip they were actively planning, and (once a trip WAS recognised) it
  // printed the trip state machine's own tokens — 'pre-deploy', 'fall' — at the
  // user. Both are pinned here: the line follows the same rule the tips widget's
  // context uses, and only human labels reach the screen.
  console.log('\ncontext line: a real trip is recognised, and only human labels are printed');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;

    const cases = [
      {
        label: 'a planned trip (phase pre-deploy)',
        ctx: { hasTrip: true, phase: 'pre-deploy', season: 'summer' },
        en: 'Planned \u2022 Summer',
        es: 'Planificado \u2022 Verano'
      },
      {
        label: 'a deployed trip (phase active)',
        ctx: { hasTrip: true, phase: 'active', season: 'fall' },
        en: 'On trail \u2022 Fall',
        es: 'En ruta \u2022 Oto\u00f1o'
      },
      {
        label: 'a finished trip (phase complete)',
        ctx: { hasTrip: true, phase: 'complete', season: 'winter' },
        en: 'Complete \u2022 Winter',
        es: 'Completado \u2022 Invierno'
      }
    ];

    ['en', 'es'].forEach((locale) => {
      cases.forEach((c) => {
        const { win } = buildPanel({
          catalog: catalogWith([RAIN_ITEM], null, c.ctx),
          storage: { td_locale: locale },
          sharedT: dictTranslator(dict, locale)
        });
        const html = win.AdvicePanel.getContent({});
        tester.assert(html.indexOf(c[locale]) >= 0,
          locale + ': ' + c.label + ' reads "' + c[locale] + '" (the line the panel shows over a real trip)');
        tester.assert(html.indexOf('No active trip') < 0 && html.indexOf('Sin viaje activo') < 0,
          locale + ': ' + c.label + ' does NOT print the no-trip sentence');
      });
    });

    // No internal token may reach the DOM in ANY locale, whatever the state
    // machine hands over — including a phase this panel has never heard of.
    const tokens = [
      { label: 'pre-deploy', ctx: { hasTrip: true, phase: 'pre-deploy', season: 'fall' } },
      { label: 'planning', ctx: { hasTrip: true, phase: 'planning', season: 'fall' } },
      { label: 'an unknown phase', ctx: { hasTrip: true, phase: 're-plan!', season: 'fall' } }
    ];
    tokens.forEach((t) => {
      ['en', 'es'].forEach((locale) => {
        const { win } = buildPanel({
          catalog: catalogWith([RAIN_ITEM], null, t.ctx),
          storage: { td_locale: locale },
          sharedT: dictTranslator(dict, locale)
        });
        const html = win.AdvicePanel.getContent({});
        tester.assert(html.indexOf('>' + t.label) < 0,
          locale + ': the raw token ' + JSON.stringify(t.label) + ' is never printed');
      });
    });

    // The season token is lower-case English in the context object; the ONE
    // thing a reader must never see is "fall" beside "Planned".
    const { win: seasonWin } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: 'pre-deploy', season: 'fall' }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    const seasonHtml = seasonWin.AdvicePanel.getContent({});
    tester.assert(seasonHtml.indexOf('\u2022 Fall') >= 0, 'the season is capitalised ("Fall", not "fall")');
    tester.assert(seasonHtml.indexOf('\u2022 fall') < 0, 'the raw lower-case season token is not printed');

    // A trip the context has no weather for (no temp AND no season — the note's
    // own condition) says so rather than leaving the line half-empty. The note
    // text comes from the dictionary, so it is the shipped string.
    const { win: noWx } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: 'active', season: null, tempC: null }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    tester.assert(noWx.AdvicePanel.getContent({}).indexOf(dict.en['advice.panel.noWeather']) >= 0,
      'a trip with no weather context reads the dictionary\u2019s "' + dict.en['advice.panel.noWeather'] + '"');

    const { win: withWx } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: 'active', season: 'fall', tempC: 17 }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    const wxHtml = withWx.AdvicePanel.getContent({});
    tester.assert(wxHtml.indexOf('On trail \u2022 17\u00b0C \u2022 Fall') >= 0,
      'a trip with a live forecast reads "On trail \u2022 17\u00b0C \u2022 Fall"');
    tester.assert(wxHtml.indexOf('(no live forecast)') < 0, 'the forecast replaces the note');

    // Genuinely trip-less: the sentence is the honest one.
    const { win: none } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: false }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    tester.assert(none.AdvicePanel.getContent({}).indexOf('No active trip \u2014 general advice only') >= 0,
      'with no trip at all the panel still says "No active trip \u2014 general advice only"');
  }

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('AdvicePanel.tests.js crashed:', err && err.stack ? err.stack : err);
  process.exit(1);
});
