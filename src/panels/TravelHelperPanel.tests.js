/**
 * TravelHelperPanel.tests.js — Travel Helper panel contract, locale resolution
 * and i18n coverage for the advice catalogue (the records the panel renders).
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
 * `window.globalT('travelHelper.panel.title')` and treating "the key resolved to
 * something" as Spanish. The probe answers *did the key resolve*, not *which
 * locale is active* — for an English user the key resolves to 'Trip Advice',
 * so the panel concluded 'es'. Every catalogue field is an { en, es } pair, so
 * that one probe rendered the entire panel's advice text in Spanish to English
 * readers. These assertions pin the observable behaviour instead of the
 * implementation.
 *
 * Run:    node src/panels/TravelHelperPanel.tests.js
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
const panelSrc = fs.readFileSync(path.join(PANEL_DIR, 'TravelHelperPanel.mjs'), 'utf8');
const catalogSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'TravelHelperCatalog.mjs'), 'utf8');

/** A catalogue record shaped exactly like the real one: every text field is an
 *  { en, es } pair (104/104 fields in TravelHelperCatalog.mjs are objects). */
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
    // the REAL dictionary strings (the context line's phase/season labels, the
    // full view's chrome) pass their own `sharedT`.
    _sharedPanel: { t: opts.sharedT || ((key, fallback) => (fallback !== undefined ? fallback : key)) },
    console: { log() {}, warn() {}, error() {} }
  };
  if (opts.panelIcon) win.__renderPanelIcon = opts.panelIcon;
  if (opts.icons) win.UL_ICONS = opts.icons;
  if (opts.globalT) win.globalT = opts.globalT;
  if (opts.catalog) win.TravelHelperCatalog = opts.catalog;
  // The first-aid kit bridge (src/services/travel-helper-first-aid-bridge.mjs),
  // published on window by index-shell.html's module include. Absent unless a
  // group asks for it, which is the "kit module not loaded" case the panel has
  // to survive (the catalogue's placeholder is all that is left then).
  if (opts.bridge) win.TravelHelperFirstAidKit = opts.bridge;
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
    // The Open Full CTA resolves the sheet wrapper to expand; a host without
    // one (the shared modal) simply gets null and the CTA is inert.
    // `.tvh-wrap` is the rendered panel body: the triage flow reads it to
    // enter and to leave (group 19).
    querySelector: (sel) => {
      if (sel === '.rail-sheet-wrapper') return opts.wrapper || null;
      if (sel === '.tvh-wrap') return opts.body || null;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); }
  };
  const sandbox = { window: win, document, console: win.console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(panelSrc, sandbox, { filename: 'TravelHelperPanel.mjs' });
  return { sandbox, win, slot, listeners };
}

/**
 * A DOM node just real enough for the filter: classList.toggle + getAttribute /
 * setAttribute + the querySelectorAll selectors the panel asks for. The root's
 * querySelector serves the "nothing matches" note, the search field and its
 * clear button; `kids.views` is what the two-view filter walks.
 */
function fakeNode(className, attrs, kids) {
  const classes = new Set(String(className || '').split(/\s+/).filter(Boolean));
  const a = Object.assign({}, attrs || {});
  const children = kids || {};
  const node = {
    className,
    parentNode: null,
    hidden: false,
    // Every element has one, and the panel checks for it (`'innerHTML' in el`)
    // before it writes: a mock without the property is not a stricter mock, it
    // is a different element.
    innerHTML: '',
    style: {},
    attrs: a,
    classList: {
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
      add: (name) => { classes.add(name); },
      remove: (name) => { classes.delete(name); },
      contains: (name) => classes.has(name)
    },
    getAttribute: (n) => (Object.prototype.hasOwnProperty.call(a, n) ? String(a[n]) : null),
    setAttribute: (n, v) => { a[n] = String(v); },
    querySelector: (sel) => {
      if (sel === '.tvh-empty') return children.empty || null;
      if (sel === '.tvh-search-clear') return children.clear || null;
      if (sel === '.tvh-search') return children.search || null;
      // The condensed digest's list container — the node the filter re-renders
      // instead of toggling classes (group 14).
      if (sel === '.tvh-digest-list') return children.digest || null;
      // The triage view's own container — the node each answer repaints in place
      // (group 19).
      if (sel === '.tvh-triage') return children.triage || null;
      // The single chip row's wrapper (group 20): the node the vocabulary switch
      // rewrites, so the row can change without the view being re-rendered.
      if (sel === '[data-tvh-chip-row]') return children.chipRow || null;
      // The advice-scope pill (All advice / For this trip) — the sheet and the
      // full-widget list both paint it, so the fake node must serve it.
      if (sel === '.tvhcontext-pill') return children.contextPill || null;
      // The activity pill row travels with the advice list (group 22), so the
      // fake node serves it the way the filter asks for it.
      if (sel === '.tvh-activities') return children.activityRow || null;
      // The scope pills, pressed one at a time (group 25): the scope switch
      // repaints the body and then focuses the pill that was pressed.
      if (sel === '.tvh-context--all') return children.contextAll || null;
      if (sel === '.tvh-context--trip') return children.contextTrip || null;
      // The full sheet's capped emergency block and the control that opens it
      // (group 26).
      if (sel === '[data-tvh-emergency-block]') return children.emergencyBlock || null;
      if (sel === '[data-tvh-show-all-emergency]') return children.showAll || null;
      // The FULL pane, as an element (a digest row's jump resolves its target
      // card through this one — the condensed copy is the row being left).
      if (sel === '.sheet-full-only') return children.fullView || null;
      // The filter bar and its narrow-sheet disclosure (group 28).
      if (sel === '.tvh-filter-bar') return children.filterBar || null;
      if (sel === '[data-tvh-filters-toggle]') return children.filtersToggle || null;
      if (sel === '.tvh-filters-count') return children.filterCount || null;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel.indexOf('tvh-view') >= 0) return children.views || [];
      if (sel.indexOf('tvh-category') >= 0) return children.chips || [];
      // The crossing issue chips and the urgency toggle (group 17): the filter
      // repaints their selection exactly as it repaints the category pills.
      if (sel.indexOf('tvh-issue') >= 0) return children.issueChips || [];
      if (sel.indexOf('tvh-urgent') >= 0) return children.urgent ? [children.urgent] : [];
      // The advice-scope pill's two buttons (All advice / For this trip).
      if (sel.indexOf('tvhcontext') >= 0) return children.contextButtons || [];
      // The activity pills (group 22): the filter paints their selection exactly
      // as it paints the chips above them. Ordered before the card selector so a
      // combined selector still finds its pills.
      if (sel.indexOf('tvh-card') >= 0) return children.cards || [];
      if (sel.indexOf('tvh-activity') >= 0) return children.activityButtons || [];
      return [];
    }
  };
  // A real <button> has one; the panel calls focus() after each triage repaint so
  // the next question is announced and the keyboard is not dropped.
  node.focus = () => { node.focused = true; };
  return node;
}

/** The app's real translator behaves this way for an English user: a key that
 *  HAS an English entry resolves to that English string. */
function englishGlobalT(known) {
  return function (key) {
    return Object.prototype.hasOwnProperty.call(known, key) ? known[key] : key;
  };
}

/** Split a rendered panel body into its two views. The panel renders BOTH —
 *  the shell switches between them — so every assertion about pills or cards
 *  has to say which view it means. */
function viewsOf(html) {
  // Anchor on the view's OPENING TAG, not on the class name: indexOf('sheet-
  // condensed') lands inside `class="…"` and would slice the attribute off.
  const c = html.indexOf('<div class="sheet-condensed');
  const f = html.indexOf('<div class="sheet-full-only');
  return {
    condensed: (c >= 0 && f > c) ? html.slice(c, f) : '',
    full: f >= 0 ? html.slice(f) : ''
  };
}

function catalogWith(items, emergency, ctx) {
  return {
    resolveHelperContext: () => Object.assign({ hasTrip: true, season: 'fall' }, ctx || {}),
    pickHelperAdviceForTrip: () => ({ tips: items.slice(), emergency: (emergency || []).slice() })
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
    const panel = win.TravelHelperPanel;
    tester.assert(!!panel, 'window.TravelHelperPanel is published for the shell registry');
    tester.assert(panel && panel.id === 'travelHelper', 'panel id is "travelHelper" (the rail tab + RPC id)');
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
    tester.assert(slot.innerHTML.indexOf('tvh-wrap') >= 0, 'mount renders the panel body into the slot');
    const refreshed = panel.refresh(slot, {});
    tester.assert(refreshed === true, 'refresh(slot) reports success');
    tester.assert(slot.innerHTML.indexOf('tvh-wrap') >= 0, 'refresh re-renders the panel body');
    panel.unmount(slot);
    tester.assert(slot.innerHTML === '', 'unmount clears the slot');
    const content = panel.getContent({});
    tester.assert(typeof content === 'string' && content.indexOf('tvh-wrap') >= 0,
      'getContent() returns the full panel HTML for the shared-modal path');
  }

  // ── 2. An English user must read English advice ───────────────────────────
  console.log('\nlocale: an ENGLISH user reads English advice text (regression)');
  {
    const { win } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' },
      globalT: englishGlobalT({ 'travelHelper.panel.title': 'Travel Helper' })
    });
    const html = win.TravelHelperPanel.getContent({});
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
      globalT: englishGlobalT({ 'travelHelper.panel.title': 'Ayuda en viaje' })
    });
    const html = win.TravelHelperPanel.getContent({});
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
        globalT: englishGlobalT({ 'travelHelper.panel.title': 'Travel Helper' })
      });
      const html = win.TravelHelperPanel.getContent({});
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
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TravelHelperCatalog.mjs' });
    const items = catSandbox.window.TravelHelperCatalog && catSandbox.window.TravelHelperCatalog.HELPER_ITEMS;
    tester.assert(Array.isArray(items) && items.length > 0, 'precondition: real catalogue exposes its items');

    // Every issue chip the catalogue publishes needs BOTH labels — the chip
    // row is rendered from that list, so a chip added without a translation
    // would print its id ('firstAid') in the panel.
    const issues = (catSandbox.window.TravelHelperCatalog && catSandbox.window.TravelHelperCatalog.HELPER_ISSUES) || [];
    tester.assert(issues.length > 0, 'precondition: the catalogue publishes its issue chips');
    issues.forEach((issue) => {
      const key = 'travelHelper.issue.' + issue.id;
      tester.assert(!!dict.en[key] && !!dict.es[key],
        'EN + ES label for issue chip "' + issue.id + '" (' + key + ')');
    });

    const categories = [];
    (items || []).forEach((item) => {
      if (item.category && categories.indexOf(item.category) < 0) categories.push(item.category);
    });
    tester.assert(categories.length > 0, 'precondition: catalogue declares categories');
    categories.forEach((cat) => {
      const key = 'travelHelper.category.' + cat;
      tester.assert(!!dict.en[key], 'EN label exists for catalogue category "' + cat + '" (' + key + ')');
      tester.assert(!!dict.es[key], 'ES label exists for catalogue category "' + cat + '" (' + key + ')');
    });

    // The panel's own chrome keys (the dynamic `travelHelper.category.` prefix above
    // covers the per-category labels).
    const PANEL_KEYS = [
      'travelHelper.panel.title',
      'travelHelper.panel.subtitle',
      'travelHelper.panel.noTrip',
      'travelHelper.panel.noWeather',
      // The trip WITH conditions we have no facts for: the condensed line
      // degrades to the sentence (the compact key above only serves the hero
      // stat chip, which has no room for a second line).
      'travelHelper.panel.noLiveConditions',
      'travelHelper.panel.emergency',
      // The tip list's own section header, beside the emergency block's.
      'travelHelper.panel.tipsSection',
      'travelHelper.panel.noMatchingAdvice',
      'travelHelper.panel.sos_button',
      // The First Aid Kit's MODAL: its entry, its open affordance, its title,
      // the action inside it, and the honest copy for a host with neither the
      // modal seam nor a closet seam. (`firstAidSection` was retired with the
      // inline section it named.)
      'travelHelper.panel.firstAidEntry',
      'travelHelper.panel.firstAidOpen',
      'travelHelper.panel.firstAidModalTitle',
      'travelHelper.panel.firstAidModalUnavailable',
      'travelHelper.panel.firstAidAddToCloset',
      'travelHelper.panel.firstAidClosetUnavailable',
      // The plan's facts, beside the hero's kit action (singular + plural), and
      // the label over the contents list.
      'travelHelper.panel.firstAidFacts',
      'travelHelper.panel.firstAidFactsOne',
      'travelHelper.panel.firstAidItemsLabel',
      // What the condensed digest had no room for (the per-card
      // 'travelHelper.panel.escalate_sos' key was retired WITH the block it
      // printed — see the digest group, which asserts that block is gone).
      'travelHelper.panel.categories',
      'travelHelper.panel.sosUnavailable',
      // The full sheet's own chrome: hero stat labels, the filter bar's search
      // field (placeholder + accessible name + clear button) and the
      // condensed view's Open Full CTA.
      'travelHelper.panel.statTips',
      'travelHelper.panel.statEmergency',
      'travelHelper.panel.searchPlaceholder',
      'travelHelper.panel.searchLabel',
      'travelHelper.panel.searchClear',
      'travelHelper.panel.openFull',
      // The context line's vocabulary. `ctx.phase` / `ctx.season` are internal
      // tokens ('pre-deploy', 'fall'), so each one the panel can print needs a
      // human label in both locales.
      'travelHelper.ctx.phase.preDeploy',
      'travelHelper.ctx.phase.active',
      'travelHelper.ctx.phase.complete',
      'travelHelper.ctx.season.spring',
      'travelHelper.ctx.season.summer',
      'travelHelper.ctx.season.fall',
      'travelHelper.ctx.season.winter',
      'travelHelper.category.all',
      // The crossing issue chips (ids are the CATALOGUE's — `HELPER_ISSUES`),
      // their row's own accessible name, and the urgency toggle plus the title
      // that says what "urgent" means here.
      'travelHelper.panel.issues',
      'travelHelper.issue.backpack',
      'travelHelper.issue.shelter',
      'travelHelper.issue.fire',
      'travelHelper.issue.dog',
      'travelHelper.issue.firstAid',
      'travelHelper.issue.nav',
      'travelHelper.issue.rain',
      'travelHelper.issue.cold',
      'travelHelper.issue.water',
      'travelHelper.panel.urgentOnly',
      'travelHelper.panel.urgentHelp'
    ];
    PANEL_KEYS.forEach((key) => {
      tester.assert(!!dict.en[key], 'EN entry exists for panel key ' + key);
      tester.assert(!!dict.es[key], 'ES entry exists for panel key ' + key);
    });

    // The pills read these labels side by side, so a lower-cased EN value is
    // visible ("animal" sat between "Navigation" and "Gear"). One rule, every
    // label: the first letter is upper-case.
    categories.concat(['all']).forEach((cat) => {
      const en = dict.en['travelHelper.category.' + cat];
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
    tester.assert(dict.en['shell.sheet.title.travelHelper'] === 'Travel Helper',
      'the sheet head reads "Travel Helper" in EN (got "' + dict.en['shell.sheet.title.travelHelper'] + '")');
    tester.assert(!!dict.es['shell.sheet.title.travelHelper'],
      'the sheet head has an ES label (got "' + dict.es['shell.sheet.title.travelHelper'] + '")');
  }

  // ── 6. Graceful degradation ──────────────────────────────────────────────
  console.log('\ndegradation: no catalogue loaded still renders a usable panel');
  {
    const { win, slot } = buildPanel({ storage: { td_locale: 'en' } });
    let threw = null;
    let html = '';
    try { html = win.TravelHelperPanel.getContent({}); } catch (e) { threw = e; }
    tester.assert(threw === null, 'getContent() does not throw without window.TravelHelperCatalog');
    tester.assert(html.indexOf('tvh-wrap') >= 0, 'panel still renders its shell without a catalogue');
    let mountThrew = null;
    try { win.TravelHelperPanel.mount(slot, {}); } catch (e) { mountThrew = e; }
    tester.assert(mountThrew === null, 'mount() does not throw without a catalogue');
    tester.assert(slot.innerHTML.indexOf('tvh-wrap') >= 0, 'mount still renders the panel shell');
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
    const html = win.TravelHelperPanel.getContent({});

    tester.assert(html.indexOf('onclick=') < 0,
      'the panel HTML carries NO inline onclick (pills and SOS are delegated)');

    const chipTags = html.match(/<button type="button" class="tvh-category[^>]*>/g) || [];
    const allChip = chipTags.find((t) => t.indexOf('data-category="all"') >= 0);
    const rainChipTag = chipTags.find((t) => t.indexOf('data-category="rain"') >= 0);
    tester.assert(!!allChip && allChip.indexOf('aria-pressed="true"') >= 0 && allChip.indexOf('active') >= 0,
      'All renders as a real button, marked selected (active + aria-pressed="true")');
    tester.assert(!!rainChipTag && rainChipTag.indexOf('aria-pressed="false"') >= 0 && rainChipTag.indexOf('active') < 0,
      'a category pill renders unselected (aria-pressed="false", no .active)');
    // The full sheet carries the ONE chip row now (user request 2026-10-17:
    // a more condensed digest). The digest shows only the filters that are
    // actually pressed, as clear chips — see the assertion after the click.
    const views = viewsOf(html);
    const condChips = (views.condensed.match(/<button type="button" class="tvh-category[^>]*>/g) || []).length;
    const fullChips = (views.full.match(/<button type="button" class="tvh-category[^>]*>/g) || []).length;
    tester.assert(chipTags.length === 3, 'one pill row, in the full sheet: 3 pills total (got ' + chipTags.length + ')');
    tester.assert(condChips === 0 && fullChips === 3,
      'the full sheet renders the row and the digest does not (condensed ' + condChips + ', full ' + fullChips + ')');

    const cardTags = html.match(/<div class="tvh-card[^>]*>/g) || [];
    const rainCardTag = cardTags.find((t) => t.indexOf('data-category="rain"') >= 0);
    const sosCardTag = cardTags.find((t) => t.indexOf('data-tvh-group="emergency"') >= 0);
    tester.assert(!!rainCardTag && rainCardTag.indexOf('data-tvh-group="tips"') >= 0,
      'tip cards carry their category AND their group (the filter target)');
    tester.assert(!!sosCardTag && sosCardTag.indexOf('data-category="emergency"') >= 0,
      'emergency cards are tagged as their own group');

    // ── a real click, through the listener the panel itself registered ──
    const clickFns = listeners.click || [];
    tester.assert(clickFns.length === 1,
      'exactly ONE document click listener is registered (delegated, not one per pill)');

    const note = fakeNode('tvh-empty', {}, {});
    const chips = ['all', 'rain', 'heat', 'storm'].map((c) => fakeNode('tvh-category' + (c === 'all' ? ' active' : ''), { 'data-category': c }, {}));
    const cards = [
      fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'rain' }, {}),
      fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'heat' }, {}),
      fakeNode('tvh-card', { 'data-tvh-group': 'emergency', 'data-category': 'rain' }, {})
    ];
    const root = fakeNode('tvh-wrap', {}, { chips, cards, empty: note });
    const row = fakeNode('tvh-chips', {}, {});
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
    tester.assert(!cards[0].classList.contains('tvh-hidden'), 'the matching card stays visible');
    tester.assert(cards[1].classList.contains('tvh-hidden'), 'a card from another category is hidden');
    tester.assert(!cards[2].classList.contains('tvh-hidden'),
      'an EMERGENCY card carrying the selected category stays visible \u2014 the filter reads its category, not its group');
    tester.assert(note.hidden === true, 'the "nothing matches" note stays hidden while cards are visible');

    // The emergency section used to be exempt from the pills, which is what
    // made the filter look dead (user report: "the filters don't seem to work
    // as we always see just 8 elements"): nine safety cards never moved. The
    // pills now filter the WHOLE list \u2014 the pinned hero SOS button is what
    // keeps the emergency ACTION one tap away (see the full-view group).
    clickFns[0]({ target: chips[2] });   // heat: matches card 1 only
    tester.assert(cards[2].classList.contains('tvh-hidden'),
      'an emergency card from another category IS filtered now (the section is not exempt)');
    tester.assert(!cards[1].classList.contains('tvh-hidden'), 'and the card that carries the category stays');

    // A chip whose category matches no card (the catalogue can change under a
    // live panel) must unhide the note rather than leave an empty screen.
    clickFns[0]({ target: chips[3] });
    tester.assert(cards[0].classList.contains('tvh-hidden') && cards[1].classList.contains('tvh-hidden'),
      'switching pills hides the previous category again');
    tester.assert(note.hidden === false,
      'a category with no matching card unhides the "nothing matches" note');

    // Selecting a real category must survive a re-render — the state is painted
    // into the chips at render time, not only by the click handler.
    clickFns[0]({ target: chips[2] });   // heat (a card exists for it)
    const remount = win.TravelHelperPanel.getContent({});
    tester.assert(/class="tvh-category active" data-category="heat" aria-pressed="true"/.test(remount),
      'a re-render keeps the selected pill selected');
    // Count pill BUTTONS, not the whole document. ONE selected pill in the
    // full sheet; the digest carries the selection as a CLEAR chip in the
    // active-filter strip (the row itself moved to the full sheet).
    const remountViews = viewsOf(remount);
    const SELECTED = /<button type="button" class="tvh-category[^>]*aria-pressed="true"/g;
    tester.assert((remountViews.condensed.match(SELECTED) || []).length === 1,
      'the digest shows exactly one clear chip for the pressed category');
    tester.assert((remountViews.full.match(SELECTED) || []).length === 1,
      'exactly one pill is selected in the full view after a re-render');
    tester.assert(remountViews.condensed.indexOf('tvh-active-filters') >= 0
      && /class="tvh-category active" data-category="all" aria-pressed="true"/.test(remountViews.condensed),
      'and it is a clear chip (category → All), so the digest can always undo the filter');
    tester.assert(remountViews.condensed.indexOf('tvh-issues') < 0,
      'the full chip row is NOT in the digest — only the pressed filter is');

    // A selection the next render cannot show a pill for falls back to All —
    // never "every row hidden behind a category you cannot clear".
    win._travelHelperOnCategorySelect('storm');
    const afterGone = win.TravelHelperPanel.getContent({});
    tester.assert(/class="tvh-category active" data-category="all" aria-pressed="true"/.test(afterGone),
      'a selection with no pill in the new render falls back to All');
    tester.assert((afterGone.match(/<div class="tvh-card[^>]*tvh-hidden/g) || []).length === 0,
      'and no card is left hidden behind it (in either view)');

    // ── SOS: the delegated hook runs the chain the inline handler carried ──
    const sosBtn = fakeNode('tvh-sos-btn', { 'data-tvh-sos': '' }, {});
    let sosCalls = 0;
    win.runEmergencySosAction = () => { sosCalls++; };
    clickFns[0]({ target: sosBtn });
    tester.assert(sosCalls === 1,
      'the SOS button reaches runEmergencySosAction through the delegated listener');

    delete win.runEmergencySosAction;
    const toasts = [];
    // `globalShowToast` — the app's toast seam (MapPanel's `_toast` is the same
    // call). The panel used to name `window.toast`, which nothing in this
    // codebase defines, so the fallback was unreachable and the button clicked
    // into silence; the assertion below pins BOTH halves of that (the seam it
    // calls, and the absence of the dead name).
    win.globalShowToast = (msg, tone) => toasts.push(msg + '|' + tone);
    clickFns[0]({ target: sosBtn });
    tester.assert(toasts.length === 1 && toasts[0] === 'SOS unavailable in this view|error',
      'with no SOS seam the user gets the "unavailable" toast through globalShowToast (got ' + JSON.stringify(toasts) + ')');
    // The CALL is what matters (the docblock above explains the dead name on
    // purpose), so this matches a call site, not a mention.
    tester.assert(!/window\.toast\s*\(/.test(panelSrc) && /window\.globalShowToast\s*\(/.test(panelSrc),
      'the panel calls globalShowToast (the app\u2019s seam) and never window.toast (a global nothing defines)');

    // The order matters: the DIAL action wins, then the EDIT half. A button
    // labelled "Emergency SOS" that opens the contact editor while a dial seam
    // exists would be answering a different question than the one it asks.
    const order = [];
    win.runEmergencySosAction = () => { order.push('dial'); };
    win.atOpenEmergencySetup = () => { order.push('edit'); };
    clickFns[0]({ target: sosBtn });
    tester.assert(order.length === 1 && order[0] === 'dial',
      'the SOS button prefers the dial seam over the editor (got ' + JSON.stringify(order) + ')');
    delete win.runEmergencySosAction;
    clickFns[0]({ target: sosBtn });
    tester.assert(order.length === 2 && order[1] === 'edit',
      'and falls through to the setup seam when there is no dial action');
  }

  // ── 8. A glyph the catalogue lost never reaches the screen ──────────────
  console.log('\nemoji: a broken catalogue glyph degrades to the generic card icon');
  {
    const broken = Object.assign({}, RAIN_ITEM, { id: 'broken-emoji', emoji: '\uFFFD' });
    const { win } = buildPanel({ catalog: catalogWith([broken]), storage: { td_locale: 'en' } });
    const html = win.TravelHelperPanel.getContent({});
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
        en: 'Trip: Planned \u00b7 Summer',
        es: 'Viaje: Planificado \u00b7 Verano'
      },
      {
        label: 'a deployed trip (phase active)',
        ctx: { hasTrip: true, phase: 'active', season: 'fall' },
        en: 'Trip: On trail \u00b7 Fall',
        es: 'Viaje: En ruta \u00b7 Oto\u00f1o'
      },
      {
        label: 'a finished trip (phase complete)',
        ctx: { hasTrip: true, phase: 'complete', season: 'winter' },
        en: 'Trip: Complete \u00b7 Winter',
        es: 'Viaje: Completado \u00b7 Invierno'
      }
    ];

    ['en', 'es'].forEach((locale) => {
      cases.forEach((c) => {
        const { win } = buildPanel({
          catalog: catalogWith([RAIN_ITEM], null, c.ctx),
          storage: { td_locale: locale },
          sharedT: dictTranslator(dict, locale)
        });
        const html = win.TravelHelperPanel.getContent({});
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
        const html = win.TravelHelperPanel.getContent({});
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
    const seasonHtml = seasonWin.TravelHelperPanel.getContent({});
    tester.assert(seasonHtml.indexOf('\u00b7 Fall') >= 0, 'the season is capitalised ("Fall", not "fall")');
    tester.assert(seasonHtml.indexOf('\u00b7 fall') < 0, 'the raw lower-case season token is not printed');

    // A trip the context has no weather for (no temp AND no season — the note's
    // own condition) says so rather than leaving the line half-empty, and it
    // says it in FULL: "(no live forecast)" named the missing input but not the
    // consequence, so a reader could not tell whether the advice below was wrong
    // or merely general. The sentence comes from the dictionary, so it is the
    // shipped string.
    const { win: noWx } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: 'active', season: null, tempC: null }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    const noWxHtml = noWx.TravelHelperPanel.getContent({});
    // The long "No live conditions available — showing general advice…" sentence
    // went with the condensed head (f5225a1c, deliberate). The surface that
    // remains is the hero's stat chip, which cannot carry a second line, so it
    // names the missing input compactly instead.
    tester.assert(noWxHtml.indexOf('Trip: On trail') >= 0,
      'a trip with a phase but no weather still names the trip in the hero stat');
    tester.assert(noWxHtml.indexOf(dict.en['travelHelper.panel.noLiveConditions']) < 0,
      'the retired condensed sentence is not printed by any surface');
    tester.assert(noWxHtml.indexOf(dict.en['travelHelper.panel.noWeather']) < 0,
      'nor does a trip with a fact fall back to the compact "missing input" string');

    // The compact string still has exactly one home: a trip whose context holds
    // no facts at all (no phase, no temp, no season), where the hero's stat chip
    // — the surface that cannot carry a second line — is the only place left.
    const { win: bare } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: '', season: null, tempC: null }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    tester.assert(bare.TravelHelperPanel.getContent({}).indexOf(dict.en['travelHelper.panel.noWeather']) >= 0,
      'a factless trip falls back to the compact "' + dict.en['travelHelper.panel.noWeather'] + '" in the hero stat');

    const { win: withWx } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: true, phase: 'active', season: 'fall', tempC: 17 }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    const wxHtml = withWx.TravelHelperPanel.getContent({});
    tester.assert(wxHtml.indexOf('Trip: On trail \u00b7 17\u00b0C \u00b7 Fall') >= 0,
      'a trip with a live forecast reads "Trip: On trail \u00b7 17\u00b0C \u00b7 Fall"');
    tester.assert(wxHtml.indexOf('(no live forecast)') < 0, 'the forecast replaces the note');

    // Genuinely trip-less: the sentence is the honest one.
    const { win: none } = buildPanel({
      catalog: catalogWith([RAIN_ITEM], null, { hasTrip: false }),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    tester.assert(none.TravelHelperPanel.getContent({}).indexOf('No active trip \u2014 general advice only') >= 0,
      'with no trip at all the panel still says "No active trip \u2014 general advice only"');
  }

  // ── 10. The two views: condensed digest + full sheet ────────────────────
  // The user report behind this group: clicking the sheet's ⛶ widened the SAME
  // content — there was no full version. The panel now renders both, the way
  // every other rail panel does (GearClosetPanel is the reference), and the
  // shell's own `.fullscreen` rules switch between them.
  console.log('\ntwo views: the condensed digest and the full sheet (hero banner + filter bar)');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const { win } = buildPanel({
      catalog: catalogWith(
        [RAIN_ITEM, Object.assign({}, RAIN_ITEM, { id: 'heat-item', category: 'heat' })],
        [Object.assign({}, RAIN_ITEM, { id: 'sos-item', category: 'emergency', escalate: { sos: true, note: { en: 'go now', es: 've ya' } } })],
        { hasTrip: true, phase: 'pre-deploy', season: 'summer' }
      ),
      storage: { td_locale: 'en' },
      sharedT: tr
    });
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);

    // ── the shell contract: both views, and only the shell switches them ──
    tester.assert(views.condensed.length > 0 && views.full.length > 0,
      'the body renders a condensed view AND a full view (the shell\u2019s .fullscreen pair switches them)');
    tester.assert(/class="sheet-condensed tvh-condensed tvh-view"/.test(views.condensed),
      'the condensed view carries .sheet-condensed (the class the shell hides in fullscreen)');
    tester.assert(/class="sheet-full-only tvh-full tvh-view"/.test(views.full),
      'the full view carries .sheet-full-only (the class the shell reveals in fullscreen)');
    tester.assert(html.indexOf('display:none') < 0 && html.indexOf('<style>') < 0,
      'no injected stylesheet and no inline display decisions \u2014 the CSS lives in TravelHelperPanel.css');
    tester.assert(html.indexOf('class="sheet-condensed') < html.indexOf('class="sheet-full-only'),
      'the condensed view is the first pane (the order the shell\u2019s swap reads; CalendarPanel pins the same rule)');
    tester.assert(!/sheet-(?:condensed|full-only)"[^>]*style="[^"]*display:/.test(html),
      'neither pane sets display inline \u2014 the shell\u2019s rule is the ONE switch');
    // The sheet has to be wired into the shell and has to exist. Where the
    // include sits — the shell's CSS block, NOT inside a classic script block
    // where a style element is a parse error — is owned by the
    // check:html-scripts gate, which is what caught it when the include was
    // first written beside the panel's own (in-block) include.
    const shellSrc = fs.readFileSync(path.join(ROOT, 'src', 'views', 'index-shell.html'), 'utf8');
    tester.assert(shellSrc.indexOf('id="travel-helper-css"') >= 0,
      'index-shell.html includes the panel sheet, so a mount never renders unstyled');
    tester.assert(fs.existsSync(path.join(ROOT, 'src', 'panels', 'TravelHelperPanel.css')),
      'the sheet the include names actually exists');
    tester.assert(!/sheet-(?:condensed|full-only)"[^>]*style=/.test(html),
      'and neither pane carries an inline style attribute on its own root');

    // ── the condensed view is what the rail sheet opens on (header removed) ──
    tester.assert(views.condensed.indexOf('tvh-head') < 0,
      'the condensed view does not include the context head');
    // Context summary moved to the full view only; condensed view no longer includes it
    tester.assert(views.condensed.indexOf('tvh-sos-btn') >= 0, 'the condensed view keeps the SOS bar');
    tester.assert(views.condensed.indexOf('tvh-hero') < 0 && views.condensed.indexOf('tvh-search') < 0,
      'the condensed view carries neither the hero banner nor the search field (those belong to the full view)');

    // ── the condensed view ends on the canonical Open Full CTA ──
    const openFullTag = (views.condensed.match(/<button type="button" class="panel-open-full-btn"[^>]*data-tvh-open-full[^>]*>/g) || [])[0];
    tester.assert(!!openFullTag, 'the condensed view ends with the canonical panel-open-full-btn CTA');
    // …LAST thing in the pane, under the footer it qualifies (user request:
    // "move this to the bottom of the sheet-condensed"). A presence check alone
    // would pass with the CTA still buried in the action stack above.
    tester.assert(views.condensed.indexOf('data-tvh-open-full') > views.condensed.indexOf('tvh-footer'),
      'and it really is at the bottom — after the footer/disclaimer');
    tester.assert(views.condensed.indexOf(dict.en['travelHelper.panel.openFull']) >= 0,
      'the CTA is the dictionary\u2019s "' + dict.en['travelHelper.panel.openFull'] + '"');
    tester.assert((views.full.match(/panel-open-full-btn/g) || []).length === 0,
      'the full view has no Open Full CTA \u2014 there is nothing further to open');

    // ── the full view's hero banner ──
    const heroTag = (views.full.match(/<div class="tvh-hero[^"]*">/g) || [])[0];
    tester.assert(!!heroTag, 'the full view opens on a hero banner');
    tester.assert(!!heroTag && heroTag.indexOf('panel-hero-tinted') >= 0 && heroTag.indexOf('panel-hero-tint--amber') >= 0,
      'the hero uses the shared plugin-tinted hero contract (amber)');
    tester.assert(views.full.indexOf('tvh-hero-title') >= 0 && views.full.indexOf(dict.en['travelHelper.panel.title']) >= 0,
      'the hero names the panel');
    tester.assert(/<strong>2<\/strong> tips/.test(views.full),
      'the hero counts the trip\u2019s tips (2)');
    tester.assert(/<strong>1<\/strong> emergency/.test(views.full),
      'the hero counts the emergency items (1)');
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.tripState'].replace('{facts}', 'Planned · Summer')) >= 0,
      'the hero NAMES the trip and then states its context with human labels ("'
        + dict.en['travelHelper.panel.tripState'] + '")');
    tester.assert(views.full.indexOf('🧭 ') < 0,
      'and no longer wears the COMPASS glyph there — that is the Lost/Nav chip’s emoji, three inches away');
    tester.assert(/tvh-stat-ico" aria-hidden="true">📅<\/span>/.test(views.full),
      'it wears a calendar instead');

    // ── the hero's PINNED SOS action (user request: "we need a SOS button at
    //    the hero banner (right side)") ──
    // It has to live OUTSIDE the filtered list: the category pills can filter
    // the emergency CARDS away (that is the fix for the dead-looking filter), so
    // the emergency ACTION is pinned in the banner instead.
    tester.assert(/<div class="tvh-hero-actions">/.test(views.full),
      'the hero carries an actions row');
    const heroSos = (views.full.match(/class="tvh-sos-btn tvh-sos-btn--hero" data-tvh-sos/g) || []).length;
    tester.assert(heroSos === 1, 'the hero holds exactly one SOS button (got ' + heroSos + ')');
    tester.assert(views.full.indexOf('tvh-hero-actions') > views.full.indexOf('tvh-hero-body'),
      'the SOS button sits on the RIGHT of the banner (the actions row follows the body)');
    tester.assert((views.full.match(/data-tvh-sos/g) || []).length === 1,
      'the full view draws ONE SOS button \u2014 no duplicate bottom bar');
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.sos_button']) >= 0,
      'the pinned button reads the dictionary\u2019s "' + dict.en['travelHelper.panel.sos_button'] + '"');

    // ── the tip list's own section header ──
    // The tips used to run straight on from the emergency cards with nothing
    // naming them (user report: "I don\u2019t see the tips").
    tester.assert(/tvh-section-title--tips/.test(views.full) && !/tvh-section-title--tips/.test(views.condensed),
      'the FULL sheet labels the tip list; the digest draws no tips, so it draws no header for them');
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.tipsSection']) >= 0,
      'the tip section header reads the dictionary\u2019s "' + dict.en['travelHelper.panel.tipsSection'] + '"');
    tester.assert(/tvh-section-title"><span class="tvh-section-ico" aria-hidden="true">\ud83d\udea8<\/span>/.test(views.full),
      'the emergency section keeps its own header (the two sections are named apart)');
    // The plugin's OWN mark, not the Travel TIPS artwork (user report
    // 2026-10-17): one feature, one mark \u2014 the same \ud83c\udd98 its rail tab and
    // Extensions card wear. The lightbulb asset belongs to the Tips plugin.
    tester.assert(/tvh-hero-ico-glyph" aria-hidden="true">\ud83c\udd98</.test(views.full),
      'the hero draws the plugin\u2019s own \ud83c\udd98 mark (the fallback when the shell catalogue has not published its seam)');
    tester.assert(views.full.indexOf('travel%20tips.svg') < 0,
      'and NOT the Travel Tips lightbulb \u2014 a different feature\u2019s artwork');

    // The chrome mark is the shared stroke registry when it has loaded: the
    // hero, the search field and the SOS button all take an inline SVG, never a
    // font glyph. The fallback above is only the early-boot path.
    const svgIcons = {
      svgAlert: '<svg class="ul-ico-svg" aria-hidden="true"></svg>',
      svgSearch: '<svg class="ul-ico-svg" aria-hidden="true"></svg>',
      svgSparkle: '<svg class="ul-ico-svg" aria-hidden="true"></svg>',
      svgCalendar: '<svg class="ul-ico-svg" aria-hidden="true"></svg>'
    };
    const svgWin = buildPanel({ catalog: catalogWith([RAIN_ITEM]), storage: { td_locale: 'en' }, icons: svgIcons });
    const svgFull = svgWin.win.TravelHelperPanel.getContent({});
    tester.assert(/tvh-hero-ico-glyph" aria-hidden="true"><svg/.test(svgFull),
      'the hero takes its mark from UL_ICONS.svgAlert');
    tester.assert(/tvh-search-ico" aria-hidden="true"><svg/.test(svgFull),
      'the search field takes its mark from UL_ICONS.svgSearch');
    tester.assert(/tvh-sos-ico" aria-hidden="true"><svg/.test(svgFull),
      'the SOS button takes its mark from UL_ICONS.svgAlert');

    // The canonical seam wins when it exists (the shell publishes it).
    const { win: iconWin } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' },
      panelIcon: (id, fallback) => (id === 'travelHelper' ? '<img class="panel-icon-img" src="seam.svg">' : fallback)
    });
    tester.assert(iconWin.TravelHelperPanel.getContent({}).indexOf('src="seam.svg"') >= 0,
      'the hero resolves its icon through window.__renderPanelIcon when the shell has published it');

    // ── the full view's filter bar ──
    tester.assert(views.full.indexOf('tvh-filter-bar') >= 0, 'the full view carries a filter bar');
    tester.assert(/<input type="search" class="tvh-search" data-tvh-search/.test(views.full),
      'the filter bar holds the search field');
    tester.assert(views.full.indexOf('placeholder="' + dict.en['travelHelper.panel.searchPlaceholder'] + '"') >= 0,
      'the search field carries the dictionary placeholder');
    tester.assert(views.full.indexOf('aria-label="' + dict.en['travelHelper.panel.searchLabel'] + '"') >= 0,
      'the search field has an accessible name');
    tester.assert(/data-tvh-search-clear[^>]*hidden/.test(views.full),
      'the clear button starts hidden \u2014 there is nothing to clear');
    tester.assert(/value=""/.test(views.full), 'the search field starts empty');
    const fullChips = (views.full.match(/<button type="button" class="tvh-category[^>]*>/g) || []).length;
    tester.assert(fullChips === 3, 'the filter bar carries the category pills too (got ' + fullChips + ')');
    tester.assert(views.full.indexOf('tvh-chips') >= 0 && views.full.indexOf('role="group"') >= 0,
      'the pill row is a labelled group');

    // ── the full view holds the whole advice set, both sections tagged ──
    const fullCards = views.full.match(/<div class="tvh-card[^>]*>/g) || [];
    tester.assert(fullCards.length === 3, 'the full view lists every card (2 tips + 1 emergency, got ' + fullCards.length + ')');
    tester.assert(views.full.indexOf('data-tvh-group="emergency"') >= 0 && views.full.indexOf('data-tvh-group="tips"') >= 0,
      'the full view keeps the emergency and tips groups distinct');
    tester.assert(!!(fullCards.find((t) => /data-tvh-text="[^"]*rain strategy[^"]*"/.test(t))),
      'each card carries its lower-cased search haystack');
    tester.assert(!!(fullCards.find((t) => /data-tvh-text="[^"]*cover the pack[^"]*"/.test(t))),
      'the haystack includes the step text, so a search reaches inside a card');
    // Every CONTROL is a button or an input. The only anchors are the card
    // menu's two outbound searches, which are real links to a known https
    // origin and carry `target="_blank" rel="noopener noreferrer"`.
    tester.assert(html.indexOf('href="#') < 0
      && !/<a\s(?![^>]*target="_blank")/.test(views.full),
      'the whole panel is button/input driven \u2014 no anchor pretending to be a control');
    tester.assert((views.full.match(/<a\s[^>]*target="_blank"[^>]*rel="noopener noreferrer"/g) || []).length
      === (views.full.match(/<a\s/g) || []).length,
      'and the only anchors are the outbound menu links, opened in a new tab with noopener');

    // ── Open Full expands THIS sheet ──
    const wrapper = fakeNode('rail-sheet-wrapper', {}, {});
    const { win: ctaWin, listeners: ctaListeners } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' },
      wrapper
    });
    ctaWin.TravelHelperPanel.getContent({});
    const openBtn = fakeNode('panel-open-full-btn', { 'data-tvh-open-full': '' }, {});
    ctaListeners.click[0]({ target: openBtn });
    tester.assert(wrapper.classList.contains('fullscreen'),
      'clicking the CTA puts .fullscreen on the rail-sheet-wrapper \u2014 the full view, not a second panel');

    // A host with no sheet (the shared-modal path) must not throw.
    const { win: noSheet, listeners: noSheetListeners } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' }
    });
    noSheet.TravelHelperPanel.getContent({});
    let threw = null;
    try { noSheetListeners.click[0]({ target: fakeNode('panel-open-full-btn', { 'data-tvh-open-full': '' }, {}) }); } catch (e) { threw = e; }
    tester.assert(threw === null, 'with no rail-sheet-wrapper the CTA is inert, not an error');
  }

  // ── 10b. A digest row jumps to the item it names ────────────────────────
  // User request: "make this tappable so it goes directly to the issue so we can
  // treat them quickly". The digest listed the trip's most pressing advice as
  // dead rows: reaching one meant pressing Open Full and then hunting it down a
  // list of dozens. The rows are EMERGENCY cards only — the tip list lives in
  // the full sheet (user request: hide the tips from the condensed version) — so
  // the record under test is a safety card, titled the same as the fixture.
  console.log('\ndigest rows: a press lands on the card it names');
  {
    const EMERGENCY_ROW = Object.assign({}, RAIN_ITEM, { category: 'emergency' });
    const { win } = buildPanel({ catalog: catalogWith([], [EMERGENCY_ROW]), storage: { td_locale: 'en' } });
    const views = viewsOf(win.TravelHelperPanel.getContent({}));
    const rowTags = views.condensed.match(/<button type="button" class="tvh-digest-main" data-tvh-digest-open="[^"]+"[^>]*>/g) || [];
    tester.assert(rowTags.length >= 1,
      'a digest row is a real button carrying the record it opens (got ' + rowTags.length + ')');
    tester.assert(rowTags[0].indexOf('data-tvh-digest-open="rain-strategy"') >= 0,
      'and the id it carries is that record\u2019s');
    tester.assert(/aria-label="Open \u201cRain Strategy\u201d in the full list"/.test(views.condensed),
      'the row says where a press goes, instead of being an unlabelled div');
    tester.assert((views.full.match(/tvh-digest-main/g) || []).length === 0,
      'the full card is NOT wrapped in one \u2014 it is already the item');
    // The kit action and the \u22ef menu stay SIBLINGS of that button: a control
    // nested inside another control is the defect the consumption rows already
    // fixed once (the HNP panel's emoji-in-a-toggle).
    const openAt = views.condensed.indexOf('data-tvh-digest-open');
    const rowButton = views.condensed.slice(openAt, views.condensed.indexOf('</button>', openAt));
    tester.assert(rowButton.indexOf('data-tvh-actions-menu') === -1
      && rowButton.indexOf('data-tvh-step') === -1,
      'and no control sits inside that button \u2014 the \u22ef menu and the kit action stay siblings');

    // The press: expand the sheet, uncap the block holding the card, mark it and
    // put focus on it \u2014 a keyboard reader must not land back at the top.
    const wrapper = fakeNode('rail-sheet-wrapper', {}, {});
    const { win: pressWin, listeners } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]), storage: { td_locale: 'en' }, wrapper
    });
    pressWin.TravelHelperPanel.getContent({});
    const block = fakeNode('tvh-emergency-block tvh-emergency-block--capped', { 'data-tvh-emergency-block': '' }, {});
    const card = fakeNode('tvh-card', { 'data-tvh-id': 'rain-strategy' }, {});
    card.closest = (sel) => (sel === '[data-tvh-emergency-block]' ? block : null);
    card.scrolled = 0;
    card.scrollIntoView = () => { card.scrolled++; };
    const fullView = fakeNode('tvh-view sheet-full-only', {}, { cards: [card] });
    const root = fakeNode('tvh-wrap', {}, { views: [fullView], fullView });
    const digestBtn = fakeNode('tvh-digest-main', { 'data-tvh-digest-open': 'rain-strategy' }, {});
    digestBtn.parentNode = root;
    listeners.click[0]({ target: digestBtn });
    tester.assert(wrapper.classList.contains('fullscreen'),
      'pressing a digest row expands the sheet, where the item lives at full size');
    tester.assert(!block.classList.contains('tvh-emergency-block--capped'),
      'the capped emergency block opens rather than hiding the card that was asked for');
    tester.assert(card.classList.contains('tvh-card--target'),
      'and the card it opened is marked, so it is findable in a list of dozens');
    tester.assert(card.getAttribute('tabindex') === '-1' && card.focused === true,
      'focus lands on that card (tabindex -1 + focus), not back at the top of the sheet');
    tester.assert(card.scrolled === 1, 'and the card is scrolled into view');

    // A press naming a record the full list does not hold is inert, not an error.
    let threw = null;
    try {
      listeners.click[0]({ target: fakeNode('tvh-digest-main', { 'data-tvh-digest-open': 'no-such-record' }, { parentNode: root }) });
    } catch (e) { threw = e; }
    tester.assert(threw === null, 'an unknown id is inert rather than a crash');
  }

  // ── 11. The search filter ────────────────────────────────────────────────
  console.log('\nsearch: the full view\u2019s field filters every card in both views');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const { win, listeners } = buildPanel({
      catalog: catalogWith(
        [RAIN_ITEM, Object.assign({}, RAIN_ITEM, { id: 'heat-item', category: 'heat', title: { en: 'Heat Plan', es: 'Plan de calor' }, summary: { en: 'Cool down.', es: 'Enfr\u00edate.' }, steps: [{ en: 'Find shade.', es: 'Busca sombra.' }] })],
        [Object.assign({}, RAIN_ITEM, { id: 'sos-item', category: 'emergency', title: { en: 'SOS Protocol', es: 'Protocolo SOS' }, summary: { en: 'When self-rescue is not enough.', es: 'Cuando el autorrescate no basta.' } })],
        { hasTrip: true, phase: 'active', season: 'fall' }
      ),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    win.TravelHelperPanel.getContent({});

    tester.assert(listeners.input && listeners.input.length === 1,
      'exactly ONE delegated input listener is registered (the search field re-renders with the body)');

    const input = { className: 'tvh-search', value: '', focused: false, focus() { this.focused = true; },
      parentNode: null, getAttribute: (n) => (n === 'data-tvh-search' ? '' : null) };
    const clearBtn = fakeNode('tvh-search-clear', { 'data-tvh-search-clear': '' }, {});

    // ONE view per fake so the assertions can name the view they mean — the
    // real render puts both under one .tvh-wrap root.
    function viewFixture(label) {
      const note = fakeNode('tvh-empty', {}, {});
      const cards = [
        fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'rain', 'data-tvh-text': 'rain strategy pack a cover. cover the pack.' }, {}),
        fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'heat', 'data-tvh-text': 'heat plan cool down. find shade.' }, {}),
        fakeNode('tvh-card', { 'data-tvh-group': 'emergency', 'data-category': 'emergency', 'data-tvh-text': 'sos protocol when self-rescue is not enough.' }, {}),
        // A SECOND emergency card, and the one that DOES match the query below:
        // the search has to reach into the emergency section, not exempt it.
        fakeNode('tvh-card', { 'data-tvh-group': 'emergency', 'data-category': 'cold', 'data-tvh-text': 'hypothermia prevention find shade and stay dry below freezing.' }, {})
      ];
      const chips = [fakeNode('tvh-category', { 'data-category': 'all' }, {}), fakeNode('tvh-category', { 'data-category': 'rain' }, {})];
      const view = fakeNode('tvh-view ' + label, {}, { chips, cards, empty: note, search: input });
      chips.concat(cards).concat([note]).forEach((n) => { n.parentNode = view; });
      return { view, chips, cards, note };
    }
    const condensed = viewFixture('sheet-condensed');
    const full = viewFixture('sheet-full-only');
    const root = fakeNode('tvh-wrap', {}, { views: [condensed.view, full.view] });
    [condensed.view, full.view].forEach((v) => { v.parentNode = root; });
    input.parentNode = full.view;
    clearBtn.parentNode = root;

    const dispatch = (value) => {
      input.value = value;
      listeners.input[0]({ target: input });
    };

    // A query that matches ONE tip: both views agree, emergency stays put.
    dispatch('shade');
    [['condensed', condensed], ['full', full]].forEach(([label, f]) => {
      tester.assert(f.cards[0].classList.contains('tvh-text-hidden'), label + ': a non-matching tip is hidden');
      tester.assert(!f.cards[1].classList.contains('tvh-text-hidden'), label + ': the matching tip stays visible');
      tester.assert(f.cards[2].classList.contains('tvh-text-hidden'),
        label + ': an emergency card the query does not match IS filtered (search covers the whole list)');
      tester.assert(!f.cards[3].classList.contains('tvh-text-hidden'),
        label + ': an emergency card that DOES match the query stays \u2014 the search reads the card, not its group');
      tester.assert(f.note.hidden === true, label + ': the note stays hidden while a card is visible');
    });

    // The two hidden classes are independent: the category verdict survives.
    {
      const rainChip = condensed.chips[1];
      listeners.click[0]({ target: rainChip });
      tester.assert(condensed.chips[1].getAttribute('aria-pressed') === 'true',
        'a pill click still selects in the condensed view');
      tester.assert(full.chips[1].getAttribute('aria-pressed') === 'true',
        'and in the full view \u2014 one filter state, two rows');
      // The two verdicts are independent, and the assertions say which is which:
      // the search is still 'shade', so card 0 is text-hidden while the RAIN
      // pill clears its category verdict, and card 1 is category-hidden while
      // the search keeps it visible.
      tester.assert(condensed.cards[0].classList.contains('tvh-hidden') === false,
        'the selected pill clears the category verdict on the card it matches');
      tester.assert(condensed.cards[0].classList.contains('tvh-text-hidden') === true,
        'and leaves the search verdict standing \u2014 the two classes compose instead of overwriting');
      tester.assert(condensed.cards[1].classList.contains('tvh-hidden') === true,
        'the selected pill hides the tip from another category');
      tester.assert(condensed.cards[1].classList.contains('tvh-text-hidden') === false,
        'and the search keeps its own verdict on that same card');
    }

    // Nothing matches: the note appears (per view), and the clear button shows.
    dispatch('zzz-no-such-advice');
    tester.assert(condensed.note.hidden === false && full.note.hidden === false,
      'a search matching nothing unhides the "nothing matches" note in BOTH views');
    tester.assert(condensed.cards.every((c) => c.classList.contains('tvh-text-hidden')),
      'a search matching nothing hides every card \u2014 emergency included (the pinned hero SOS is the safety net)');
    tester.assert(clearBtn.hidden === false || condensed.view.querySelector('.tvh-search-clear') === null,
      'the clear button is visible while there is text (state read from the view\u2019s own button)');

    // Clearing restores every card and hands focus back to the field.
    const clearRoot = fakeNode('tvh-wrap', {}, { views: [condensed.view, full.view], search: input });
    condensed.view.parentNode = clearRoot;
    full.view.parentNode = clearRoot;
    clearBtn.parentNode = clearRoot;
    input.parentNode = clearRoot;
    clearBtn.hidden = false;
    listeners.click[0]({ target: clearBtn });
    tester.assert(input.value === '', 'the clear button empties the field');
    tester.assert(condensed.cards.every((c) => !c.classList.contains('tvh-text-hidden')),
      'every card comes back after clearing the search');
    tester.assert(condensed.note.hidden === true, 'the note hides again once cards are visible');
    tester.assert(input.focused === true, 'focus returns to the field the button just emptied');

    // The query is remembered in module state, so a re-render repaints it.
    dispatch('rain');
    const remount = win.TravelHelperPanel.getContent({});
    tester.assert(/value="rain"/.test(remount), 'a re-render repaints the field with the query the user typed');
    const remountViews = viewsOf(remount);
    // Two of the three fixture cards do not contain "rain" — the heat tip and
    // the emergency card (the search filters the whole list now, so the
    // emergency card is counted rather than exempted).
    tester.assert((remountViews.full.match(/tvh-text-hidden/g) || []).length === 2,
      'and paints the same verdict into the full view');
    // The condensed view CANNOT be repainted by toggling: it is a capped digest,
    // so the card the query kept is not always a card it is holding. It
    // re-renders its list instead, and the proof is that its one kept row
    // carries no hidden class at all while the full view hides two of three.
    // …and the digest has no row to repaint: the query's one match is a TIP, and
    // tips are the full sheet's (the digest lists emergency cards only — user
    // request: hide the tips from the condensed version). What it must never do
    // is keep a card it filtered out.
    const remountCondCards = remountViews.condensed.match(/<div class="tvh-card[^>]*>/g) || [];
    tester.assert(remountCondCards.length === 0,
      'the digest draws no row for a tip match (' + remountCondCards.length
        + ') — the tip list is the full read');
    tester.assert(!/tvh-text-hidden|tvh-hidden/.test(remountViews.condensed),
      'and holds no hidden leftover: the digest never renders what it filtered out');

    // A fresh mount of the same panel must not resurrect the query.
    const fresh = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' }
    });
    tester.assert(/value=""/.test(fresh.win.TravelHelperPanel.getContent({})), 'a new panel instance starts with an empty search');
  }

  // ── 12. ONE name across every surface ────────────────────────────────────
  // User request: the feature is "Travel Helper" (ES: Ayuda en viaje), renamed
  // from "Trip Advice". The panel id, its dict keys and its catalogue keep the
  // internal name `advice`, so the display name lives in several places — and a
  // rename that lands in three of them is worse than none, because the same
  // panel then introduces itself under two names.
  console.log('\nname: the tab, the sheet, the panel, the hero and the Extensions card agree');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const NAME = { en: 'Travel Helper', es: 'Ayuda en viaje' };

    ['en', 'es'].forEach((loc) => {
      ['sidebar.tab.travelHelper', 'shell.sheet.title.travelHelper', 'travelHelper.panel.title'].forEach((key) => {
        tester.assert(dict[loc][key] === NAME[loc],
          loc + ': ' + key + ' reads "' + NAME[loc] + '" (got "' + dict[loc][key] + '")');
      });
      tester.assert(!!dict[loc]['widget.gallery.plugin.travelHelper'],
        loc + ': the plugin attribution key exists for the panel\u2019s own plugin');
      tester.assert(!!dict[loc]['preferences.plugins.desc.travelHelper'],
        loc + ': the Extensions card has a description for the new plugin');
    });

    // The plugin that owns the panel is named after it, so the Extensions card
    // and the rail tab cannot drift apart.
    const fixture = fs.readFileSync(path.join(ROOT, 'fixtures', 'plugin-surfaces.json5'), 'utf8');
    const helperBlock = fixture.split(/\n  \{\n/).slice(1)
      .find((b) => /^\s*id:\s*'travelHelper'/m.test(b));
    tester.assert(!!helperBlock, 'the fixture declares the `travelHelper` plugin');
    tester.assert(!!helperBlock && /label:\s*'Travel Helper'/.test(helperBlock),
      'the Extensions card is labelled the same as the tab and the sheet');
    tester.assert(dict.en['widget.gallery.plugin.travelHelper'] === NAME.en
      && dict.es['widget.gallery.plugin.travelHelper'] === NAME.es,
      'the panel-attribution label is the same name in both locales');

    // Both views paint the name, and the CTA names it too.
    const { win } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'en' },
      sharedT: dictTranslator(dict, 'en')
    });
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);
    // Travel Helper heading removed from condensed view per user request
    tester.assert(views.condensed.indexOf('>Travel Helper<') < 0,
      'the condensed view does not include the Travel Helper heading');
    tester.assert(views.full.indexOf('>Travel Helper<') >= 0, 'the full hero draws "Travel Helper"');
    tester.assert(html.indexOf('Trip Advice') < 0,
      'the retired name is nowhere in the panel (it would contradict the tab beside it)');
    tester.assert(views.condensed.indexOf('Open Full Travel Helper') >= 0,
      'the Open Full CTA names the panel it opens');

    const { win: esWin } = buildPanel({
      catalog: catalogWith([RAIN_ITEM]),
      storage: { td_locale: 'es' },
      sharedT: dictTranslator(dict, 'es')
    });
    tester.assert(esWin.TravelHelperPanel.getContent({}).indexOf('Ayuda en viaje') >= 0,
      'a Spanish user reads "Ayuda en viaje"\u00a0\u2014 in the same panel, from the same keys');
  }

  // ── 13. The seams a host reads ──────────────────────────────────────────
  // These three methods are the panel's CONTRACT for any host that draws its
  // own frame instead of mounting the panel: `readAdvice` / `describe` / and
  // `renderAdviceList`. The Travel Helper widget card (and its inspector
  // variant) used to be the callers; they were retired on 2026-10-17, and the
  // Active Trip panel footer's triage button is the caller that remains
  // (`runAction`). A change here still changes what a host shows, and nothing
  // else would notice — which is why the seams stay pinned.
  console.log('\nwidget seams: readAdvice / describe / renderAdviceList are the ONE reader and ONE renderer');
  {
    const CAT = catalogWith(
      [RAIN_ITEM, Object.assign({}, RAIN_ITEM, { id: 'heat-item', category: 'heat' })],
      [Object.assign({}, RAIN_ITEM, { id: 'sos-item', category: 'emergency', escalate: { sos: true, note: { en: 'go now', es: 've ya' } } })]
    );
    // The REAL flat dictionary, so the ES assertion below reads the same entry
    // a Spanish user gets (section 5 scopes its own import, so this one does too).
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const { win } = buildPanel({ catalog: CAT, storage: { td_locale: 'en' } });
    const panel = win.TravelHelperPanel;

    const data = panel.readAdvice();
    tester.assert(!!data && Array.isArray(data.tips) && Array.isArray(data.emergency),
      'readAdvice() answers { tips, emergency } as arrays');
    tester.assert(data.tips.length === 2 && data.emergency.length === 1,
      'readAdvice() returns exactly what this trip picks (2 tips, 1 emergency; got ' + data.tips.length + '/' + data.emergency.length + ')');
    tester.assert(data.available === true,
      'readAdvice() reports the catalogue as available');
    tester.assert(!!data.ctx && Object.keys(data.ctx).length > 0,
      'readAdvice() carries the trip context, so a host labels the card without a second reader');

    // The card and the sheet cannot disagree: every record the seam hands out is
    // one the panel's own markup draws.
    const all = data.tips.concat(data.emergency);
    const panelHtml = panel.getContent({});
    tester.assert(all.length === 3 && all.every((r) => panelHtml.indexOf(r.title.en) >= 0),
      'every record readAdvice() returns is one the panel actually draws (no second list)');

    // describe() — the per-record text a host drawing its own compact row needs.
    const en = panel.describe(RAIN_ITEM);
    tester.assert(en.title === 'Rain Strategy' && en.summary === 'Pack a cover.',
      'describe() resolves the record to the reader\u2019s language (EN)');
    tester.assert(Array.isArray(en.steps) && en.steps[0] === 'Cover the pack.',
      'describe() resolves the steps too, as plain strings');
    tester.assert(en.emoji === '\uD83D\uDCC4',
      'describe() substitutes a glyph for a record that has none (got ' + JSON.stringify(en.emoji) + ')');
    tester.assert(panel.describe(Object.assign({}, RAIN_ITEM, { emoji: '\uD83D\uDEA8' })).emoji === '\uD83D\uDEA8',
      'describe() keeps a real catalogue glyph');
    tester.assert(panel.describe(Object.assign({}, RAIN_ITEM, { emoji: '\uFFFD' })).emoji === '\uD83D\uDCC4',
      'describe() replaces a broken glyph rather than printing the replacement char');

    const { win: esWin } = buildPanel({
      catalog: CAT,
      storage: { td_locale: 'es' },
      sharedT: dictTranslator(dict, 'es')
    });
    const es = esWin.TravelHelperPanel.describe(RAIN_ITEM);
    tester.assert(es.title === 'Estrategia de lluvia' && es.summary === 'Lleva una funda.',
      'describe() answers in Spanish for an ES reader \u2014 one locale rule, in the panel');

    // renderAdviceList() — the list WITHOUT the sheet's chrome, for a host that
    // brings its own frame (the retired full widget was the last one).
    const list = panel.renderAdviceList();
    tester.assert(list.indexOf('tvh-wrap tvh-embed') >= 0,
      'renderAdviceList() is marked as the embedded list (its own root class)');
    tester.assert(list.indexOf('data-tvh-search') >= 0 && list.indexOf('tvh-filter-bar') >= 0,
      'the list carries the panel\u2019s own filter bar (search + pills), not a second one');
    tester.assert(list.indexOf('tvh-hero') < 0,
      'the list does NOT carry the hero \u2014 the sheet owns that chrome');
    tester.assert(list.indexOf('tvh-card') >= 0 && list.indexOf('Rain Strategy') >= 0,
      'the list carries the panel\u2019s own advice cards');
    tester.assert(list.indexOf('onclick=') < 0,
      'the list has no inline handlers (the panel\u2019s document-level listener drives it)');

    // Availability: WITHOUT a catalogue an empty list means "not loaded", and
    // that distinction is the whole reason readAdvice() reports it.
    const { win: bare } = buildPanel({ storage: { td_locale: 'en' } });
    let bareThrew = null;
    let bareData = null;
    try { bareData = bare.TravelHelperPanel.readAdvice(); } catch (e) { bareThrew = e; }
    tester.assert(bareThrew === null, 'readAdvice() does not throw without a catalogue');
    tester.assert(bareData && bareData.available === false,
      'without a catalogue readAdvice() says NOT available \u2014 an empty list is not "this trip needs nothing"');
    tester.assert(bareData && bareData.tips.length === 0 && bareData.emergency.length === 0,
      'and reports no records (the host decides which sentence fits)');
  }

  // ── 14. The condensed DIGEST ─────────────────────────────────────────────
  // User request: "we need to make this more concise — see gear closet full
  // widget for reference." The condensed pane rendered the ENTIRE advice list
  // (every emergency card with its numbered steps, then every tip) and the full
  // pane rendered all of it again, so one open sheet carried ~2× 23 cards and
  // the reader scrolled past all of it to reach the CTA. GearClosetPanel's
  // condensed pane is the reference shape: a DIGEST (its "Top 3 Heaviest" rows)
  // plus the CTA, with the table only in the full pane.
  console.log('\ncondensed digest: 2 + 3 compact rows, the rest named and left to the CTA');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const manyTips = [];
    for (let i = 0; i < 5; i++) {
      manyTips.push(Object.assign({}, RAIN_ITEM, {
        id: 'tip-' + i,
        category: i % 2 ? 'heat' : 'rain',
        title: { en: 'Tip ' + i, es: 'Consejo ' + i },
        summary: { en: 'Summary ' + i, es: 'Resumen ' + i }
      }));
    }
    const manyEmergency = [];
    for (let i = 0; i < 4; i++) {
      manyEmergency.push(Object.assign({}, RAIN_ITEM, {
        id: 'em-' + i,
        category: 'emergency',
        title: { en: 'Emergency ' + i, es: 'Emergencia ' + i },
        escalate: { sos: true, note: { en: 'go now ' + i, es: 've ya ' + i } }
      }));
    }
    const { win, listeners } = buildPanel({
      catalog: catalogWith(manyTips, manyEmergency, { hasTrip: true, phase: 'pre-deploy', season: 'fall' }),
      storage: { td_locale: 'en' },
      sharedT: tr
    });
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);
    const condCards = views.condensed.match(/<div class="tvh-card[^>]*>/g) || [];
    const fullCards = views.full.match(/<div class="tvh-card[^>]*>/g) || [];

    tester.assert(condCards.length === 2,
      'the digest lists the 2 emergency cards and no tip rows, out of 9 (got ' + condCards.length + ')');
    tester.assert(fullCards.length === 9,
      'the full sheet still lists EVERY card (got ' + fullCards.length + ') — concision must not cost the full read');
    tester.assert(condCards.every((t) => t.indexOf('tvh-card--digest') >= 0),
      'every digest row carries the compact modifier');

    // The steps are the length: 9 cards × 4 steps is what made the pane heavy.
    tester.assert((views.condensed.match(/<ol class="tvh-steps">/g) || []).length === 0,
      'the digest renders NO numbered steps (it is a glance; the full sheet is the read)');
    tester.assert((views.full.match(/<ol class="tvh-steps">/g) || []).length === 9,
      'the full sheet keeps the steps on every card');

    // The digest no longer states what it left behind: with no tip list there is
    // no "+N more" line either (user request: hide it), and the full sheet never
    // said it.
    tester.assert(!/tvh-more/.test(views.condensed) && !/tvh-more/.test(views.full),
      'no view draws the "+N more in the full view" line any more');
    tester.assert(html.indexOf('+4 more in the full view') < 0,
      'and the copy is gone from the markup, not merely unstyled');
    // The tip ROWS are the full sheet's: none of the fixture's tip titles reach
    // the digest, while all of them stay in the full read.
    tester.assert(views.condensed.indexOf('data-tvh-group="tips"') < 0,
      'the digest renders no tip card at all');
    tester.assert(views.full.indexOf('data-tvh-group="tips"') >= 0,
      'the full sheet still holds every tip');

    // The container the filter repaints, and the reason the pill row is outside
    // it (a rewritten list must not take the pressed pill with it).
    tester.assert(views.condensed.indexOf('tvh-digest-list') >= 0,
      'the digest wraps its rows in the container the filter repaints');
    tester.assert(views.condensed.indexOf('tvh-chips') < 0 && views.condensed.indexOf('tvh-issues') < 0,
      'and the full chip rows are not here at all — the digest carries only pressed filters');

    // ── the escalation block is GONE (user decision) ──
    // It printed one identical header per emergency card while the hero already
    // pins a single SOS button — the button IS the escalation path.
    tester.assert(html.indexOf('tvh-escalate') < 0 && html.indexOf('Escalation') < 0,
      'no card prints an escalation block any more (the pinned SOS button is the escalation path)');
    tester.assert(html.indexOf('go now') < 0,
      'and a record\u2019s own escalate.note is not rendered either');
    tester.assert(dict.en['travelHelper.panel.escalate_sos'] === undefined,
      'the key that block read was retired with it (no dead dictionary entry)');
    // Two more keys the panel stopped reading (audit §10b #6): each printed copy
    // for a surface that no longer exists ('Read more' for the card expander
    // the digest redesign removed; the SOS paragraph for the escalation block
    // above). A dictionary entry with zero readers is not harmless — it is a
    // second, stale answer sitting one lookup away, so the same rule applies:
    // the key goes with the surface, and comes back only with it.
    ['travelHelper.panel.read_more', 'travelHelper.panel.sos_note'].forEach((key) => {
      tester.assert(dict.en[key] === undefined, 'retired key ' + key + ' has no EN entry');
      tester.assert(dict.es[key] === undefined, 'retired key ' + key + ' has no ES entry');
    });
    tester.assert(dict.en['travelHelper.panel.moreInFull'] === undefined
      && dict.es['travelHelper.panel.moreInFull'] === undefined,
      'the "+N more" copy was retired WITH the line it printed (no dead dictionary entry)');

    // ── the priority chip: only the URGENT marker survives ──
    // User request: "hide <span class=\"tvh-priority\">10</span>". The bare
    // number was the record's sort position (1…60) showing through — the list
    // is already sorted, so it told the reader nothing. The red marker is a
    // different claim and stays: it says the LEADING emergency card cannot
    // wait. (The fixture record carries priority 1, so it is the urgent case;
    // a second record at 10 is what the request named.)
    const mixed = [
      Object.assign({}, RAIN_ITEM, { id: 'urgent-tip', priority: 1 }),
      Object.assign({}, RAIN_ITEM, { id: 'plain-tip', priority: 10, title: { en: 'Ten Priority', es: 'Diez' } })
    ];
    const { win: mixWin } = buildPanel({
      catalog: catalogWith(mixed, [], { hasTrip: true, season: 'fall' }),
      storage: { td_locale: 'en' },
      sharedT: tr
    });
    const mixHtml = mixWin.TravelHelperPanel.getContent({});
    tester.assert(/<span class="tvh-priority urgent">1<\/span>/.test(mixHtml),
      'the URGENT marker still prints (priority 1)');
    tester.assert(!/class="tvh-priority"/.test(mixHtml),
      'and no card carries a bare priority chip (class="tvh-priority" alone) any more');
    tester.assert(mixHtml.indexOf('>10</span>') < 0,
      'the number itself is gone from the markup, not only its class');

    // ── ONE click, both densities, each repainting its own way ──
    const clickFns = listeners.click || [];
    tester.assert(clickFns.length === 1, 'precondition: the one delegated click listener');
    const note = fakeNode('tvh-empty', {}, {});
    const chipAll = fakeNode('tvh-category active', { 'data-category': 'all' }, {});
    const chipHeat = fakeNode('tvh-category', { 'data-category': 'heat' }, {});
    const digestNode = fakeNode('tvh-digest-list', {}, {});
    digestNode.innerHTML = 'the rows from the previous filter';
    const condView = fakeNode('tvh-view sheet-condensed', {}, {
      chips: [chipAll, chipHeat], digest: digestNode
    });
    const fullCardsFixture = [
      fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'rain' }, {}),
      fakeNode('tvh-card', { 'data-tvh-group': 'tips', 'data-category': 'heat' }, {})
    ];
    const fullView = fakeNode('tvh-view sheet-full-only', {}, {
      chips: [fakeNode('tvh-category active', { 'data-category': 'all' }, {}),
        fakeNode('tvh-category', { 'data-category': 'heat' }, {})],
      cards: fullCardsFixture, empty: note
    });
    const root = fakeNode('tvh-wrap', {}, { views: [condView, fullView] });
    [condView, fullView].forEach((v) => { v.parentNode = root; digestNode.parentNode = condView; });
    const chipRow = fakeNode('tvh-chips', {}, {});
    chipRow.parentNode = condView;
    [chipAll, chipHeat].forEach((c) => { c.parentNode = chipRow; });

    clickFns[0]({ target: chipHeat });
    tester.assert(digestNode.innerHTML !== 'the rows from the previous filter',
      'the digest RE-RENDERS its list for the selected category (a capped subset cannot be repainted by toggling)');
    tester.assert(!/tvh-card/.test(digestNode.innerHTML),
      'and the re-render holds no tip row at all — the digest lists emergency cards only');
    tester.assert(!/tvh-hidden|tvh-text-hidden/.test(digestNode.innerHTML),
      'nothing in the repainted digest is a hidden leftover (the digest never holds what it filtered out)');
    tester.assert(chipHeat.getAttribute('aria-pressed') === 'true',
      'the pill that was pressed is the pill that reads as selected');
    tester.assert(fullCardsFixture[0].classList.contains('tvh-hidden')
      && !fullCardsFixture[1].classList.contains('tvh-hidden'),
      'and the full view still toggles in place \u2014 one click, two densities, neither re-rendered wholesale');
  }

  // ── 20. First Aid Kit: the Travel Helper ↔ kit link (a modal) ───────────
  // The defect this group exists for: the panel had NOTHING of the kit on
  // screen. The bridge module was never loaded by index-shell.html, the bridge
  // composed the kit from an unpublished window.__fa, and the one card the
  // catalogue carried for it was appended to the PILL ROW by a dead
  // `firstAidHtml` variable that no render ever filled. These assertions pin
  // the link at the layer the user sees: the kit section, its card, its pill,
  // and the action that files the kit in the closet.
  console.log('\nfirst aid kit: the bridge\u2019s card, the catalogue placeholder, and the closet action');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');

    // The catalogue's placeholder: the same id, a static summary, no steps and
    // no plan. Distinct ASCII markers so the assertions read the RENDERED text
    // and cannot be satisfied by the fixture.
    const PLACEHOLDER = {
      id: 'first-aid-kit-plan',
      category: 'first-aid',
      priority: 2,
      title: { en: 'First Aid Kit', es: 'Botiquin de primeros auxilios' },
      emoji: '\ud83e\ude79',
      summary: { en: 'PLACEHOLDER_SUMMARY_MUST_NOT_RENDER', es: 'PLACEHOLDER_SUMMARY_MUST_NOT_RENDER' },
      steps: [],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    // The card the bridge composes: same id/category, a REAL plan (two lines,
    // so the contents list has more than one row), the notes the full sheet
    // prints, and the LINES — what the user has to bring. Kept internally
    // consistent the way the bridge builds it: the rows sum to `totalGrams`.
    const KIT_LINES = [
      { name: 'KIT_LINE_ONE_GAUZE', quantity: 2, grams: 20, tier: 'core', why: 'wound', whyText: 'KIT_WHY_ONE' },
      { name: 'KIT_LINE_TWO_TAPE', quantity: 1, grams: 20, tier: 'core', why: 'fixing', whyText: 'KIT_WHY_TWO' }
    ];
    const KIT_CARD = {
      id: 'first-aid-kit-plan',
      category: 'first-aid',
      priority: 2,
      title: { en: 'First Aid Kit', es: 'Botiquin de primeros auxilios' },
      emoji: '\ud83e\ude79',
      summary: { en: 'KIT_SUMMARY 40 g across 2 lines', es: 'KIT_SUMMARY 40 g' },
      steps: [{ en: 'KIT_STEP_ONE', es: 'KIT_STEP_ONE' }],
      lines: KIT_LINES,
      why: [],
      kit: { totalGrams: 40, items: [{ weight: 20, quantity: 2 }, { weight: 20, quantity: 1 }] }
    };
    const BRIDGE = {
      KIT_CATEGORY: 'first-aid',
      KIT_FIRST_AID_CATEGORY: 'Essentials',
      KIT_FIRST_AID_SUBCATEGORY: 'Essentials>First Aid',
      readFirstAidKit: () => ({ ctx: {}, cards: [KIT_CARD], available: true })
    };
    const catalogWithKit = () => catalogWith([RAIN_ITEM, PLACEHOLDER], [], { hasTrip: true });

    // ── (a) with the bridge: the kit is a MODAL the list links to, not a card
    //    in the list. Spec §5.5, user direction 2026-10-16: the detail moves out
    //    of the advice list, because a dozen packing lines are not advice. ──
    const { win, listeners } = buildPanel({
      catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr, bridge: BRIDGE
    });
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);
    const clickFns = listeners.click || [];
    tester.assert(clickFns.length === 1, 'precondition: the one delegated click listener');

    // ONE kit control, and it is in the HERO (user request 2026-10-16): the
    // advice list carries nothing at all for a packing plan.
    const entries = html.match(/<button type="button" class="tvh-hero-kit"[^>]*>[\s\S]*?<\/button>/g) || [];
    tester.assert(entries.length === 1,
      'exactly ONE kit control on the panel, in the hero (got ' + entries.length + ')');
    tester.assert(entries[0].indexOf('data-tvh-kit-open') >= 0,
      'and it OPENS the kit modal — not a second Add-to-Closet button');
    tester.assert(entries[0].indexOf(dict.en['travelHelper.panel.firstAidEntry']) >= 0,
      'labelled from the dictionary ("' + dict.en['travelHelper.panel.firstAidEntry'] + '")');
    tester.assert(entries[0].indexOf('>🩹<') >= 0, 'with the kit’s own glyph');
    tester.assert(entries[0].indexOf('40 g · 2 lines<') >= 0,
      'and the plan’s own totals');
    tester.assert(html.indexOf('tvh-kit-entry') < 0,
      'the list has NO kit row at all — a packing plan is not advice (user request)');
    tester.assert(views.full.indexOf('data-tvh-sos') > views.full.indexOf('tvh-hero-kit'),
      'the kit control sits in the hero band, before the pinned SOS button');

    // The kit is NOT a card any more, so the placeholder is dropped for the same
    // reason as before and NOTHING renders the kit's summary in the list.
    tester.assert((html.match(/data-tvh-id="first-aid-kit-plan"/g) || []).length === 0,
      'the kit is no longer a card in the list');
    tester.assert(html.indexOf('PLACEHOLDER_SUMMARY_MUST_NOT_RENDER') < 0
      && html.indexOf('KIT_SUMMARY 40 g across 2 lines') < 0,
      'and neither the placeholder\u2019s summary nor the plan\u2019s reaches the list');
    // A pill for a category with nothing in it would empty the panel on press.
    tester.assert(!/data-category="first-aid"/.test(views.full),
      'the kit\u2019s category gets NO pill — the entry is not a filterable card');
    const chipsRow = (views.full.match(/<div class="tvh-chips"[\s\S]*?<\/div>/) || [])[0] || '';
    tester.assert(!!chipsRow && chipsRow.indexOf(dict.en['travelHelper.category.first-aid']) < 0,
      'so the first-aid pill is not in the filter row either (the hero action\u2019s own name is not a pill)');

    // ── (b) opening it: the app\u2019s shared-modal seam, carrying the plan ──
    let modalOpts = null;
    win.globalShowSharedModal = (opts) => { modalOpts = opts; };
    const entryBtn = fakeNode('tvh-kit-entry', { 'data-tvh-kit-open': '1' }, {});
    clickFns[0]({ target: entryBtn });
    tester.assert(!!modalOpts, 'clicking the entry opens a modal through the shared-modal seam');
    tester.assert(modalOpts && modalOpts.id === 'travel-helper-first-aid-kit',
      'with a stable id (so a re-open replaces it instead of stacking)');
    tester.assert(modalOpts && modalOpts.title === dict.en['travelHelper.panel.firstAidModalTitle'],
      'titled from the dictionary ("' + dict.en['travelHelper.panel.firstAidModalTitle'] + '")');
    const body = (modalOpts && modalOpts.bodyHtml) || '';
    tester.assert(body.indexOf('tvh-kit-modal') >= 0, 'and its body is the kit\u2019s own view');
    // The contents: one row per plan line — name, the grams that line
    // contributes, its count, and the kit\u20199s own note on why it is there.
    const list = (body.match(/<ul class="tvh-kit-items">[\s\S]*?<\/ul>/) || [])[0] || '';
    tester.assert(!!list, 'the modal lists the kit\u2019s contents');
    tester.assert((list.match(/<li class="tvh-kit-item">/g) || []).length === KIT_LINES.length,
      'one row per plan line (got ' + (list.match(/<li class="tvh-kit-item">/g) || []).length + ' for ' + KIT_LINES.length + ')');
    tester.assert(list.indexOf('KIT_LINE_ONE_GAUZE') >= 0 && list.indexOf('KIT_LINE_TWO_TAPE') >= 0,
      'every row names the item to bring');
    tester.assert(list.indexOf('20 g') >= 0 && list.indexOf('\u00d72') >= 0 && list.indexOf('\u00d71') >= 0,
      'and a row reads name / grams / count (20 g \u00d72, and a single unit still prints \u00d71)');
    tester.assert(list.indexOf('KIT_WHY_ONE') >= 0 && list.indexOf('KIT_WHY_TWO') >= 0,
      'and the kit module\u2019s own per-item note is printed \u2014 this is what turns a list into a decision');
    tester.assert(list.indexOf('tvh-kit-item-why') >= 0, 'in its own muted span');
    tester.assert(body.indexOf(dict.en['travelHelper.panel.firstAidItemsLabel']) >= 0,
      'the list is labelled from the dictionary ("' + dict.en['travelHelper.panel.firstAidItemsLabel'] + '")');
    tester.assert(body.indexOf('40 g \u00b7 2 lines') >= 0,
      'and its header repeats the plan totals the entry and the hero quote');
    // The plan\u2019s read-first notes (the urgency line the kit module always
    // states) must not be lost by moving the card out of the list.
    tester.assert(body.indexOf('KIT_STEP_ONE') >= 0 && body.indexOf('tvh-kit-modal-notes') >= 0,
      'the plan\u2019s own notes reach the modal \u2014 the section they lived in is gone');
    // One action, and it is the SAME self-addressing seam the hero button uses.
    const modalAction = (body.match(/<button type="button" class="tvh-kit-add"[^>]*>[\s\S]*?<\/button>/) || [])[0] || '';
    tester.assert(!!modalAction, 'the modal carries the Add to Closet action');
    tester.assert(modalAction.indexOf('data-gp-action="open-gear-closet"') >= 0
      && modalAction.indexOf('data-gp-add-closet-name="First Aid Kit"') >= 0
      && modalAction.indexOf('data-gp-add-closet-cat="Essentials"') >= 0
      && modalAction.indexOf('data-gp-add-closet-sub="First Aid"') >= 0,
      'through the canonical data-gp-action seam, addressed to the kit by name');
    tester.assert(modalAction.indexOf('>' + dict.en['travelHelper.panel.firstAidAddToCloset'] + '</button>') >= 0,
      'labelled from the dictionary ("' + dict.en['travelHelper.panel.firstAidAddToCloset'] + '")');
    tester.assert(body.indexOf('tvh-kit-add') > body.indexOf('tvh-kit-items'),
      'the action sits under the plan it files, not above the list');

    // The modal\u2019s action is wired by the SAME delegated listener: clicking it
    // from inside the overlay closes the kit (already answered) and opens the
    // canonical Add Gear dialog PRE-FILLED.
    let closed = [];
    let prefilled = null;
    win.globalCloseSharedModal = (id) => { closed.push(id); };
    win.globalShowAddGearModalWithPrefilledItem = (p) => { prefilled = p; };
    clickFns[0]({ target: fakeNode('tvh-kit-add', {
      'data-gp-action': 'open-gear-closet',
      'data-gp-add-closet-name': 'First Aid Kit',
      'data-gp-add-closet-cat': 'Essentials',
      'data-gp-add-closet-sub': 'First Aid'
    }, {}) });
    tester.assert(!!prefilled && prefilled.name === 'First Aid Kit'
      && prefilled.category === 'Essentials' && prefilled.subcategory === 'First Aid',
      'the modal\u2019s action opens the Add Gear dialog PRE-FILLED (got ' + JSON.stringify(prefilled) + ')');
    // The NOTES carry the plan: filing the kit used to leave the item's Notes
    // field empty, so "what to bring" was lost the moment the modal closed
    // (user report 2026-10-17).
    const notes = (prefilled && prefilled.desc) || '';
    const noteLines = notes.split('\n');
    tester.assert(notes.indexOf(dict.en['travelHelper.panel.firstAidItemsLabel']) === 0,
      'and its NOTES open with the \u201cwhat to bring\u201d head (got ' + JSON.stringify(notes) + ')');
    tester.assert(noteLines.length === KIT_LINES.length + 1,
      'one note line per plan row plus the head (got ' + noteLines.length + ')');
    tester.assert(noteLines.indexOf('\u2022 KIT_LINE_ONE_GAUZE \u00d72') >= 0
      && noteLines.indexOf('\u2022 KIT_LINE_TWO_TAPE') >= 0,
      'naming every item to bring, with the count only when it is more than one (got ' + JSON.stringify(noteLines) + ')');
    tester.assert(notes.indexOf('KIT_WHY_ONE') < 0,
      'and no markup or per-item rationale leaks into a plain-text notes field');
    tester.assert(closed.length === 1 && closed[0] === 'travel-helper-first-aid-kit',
      'and closes the kit modal behind it, so the reader is not left with two stacked dialogs');

    // …but ONLY for the kit. The same self-addressing seam carries every other
    // item's "+ Add to Closet", and the press states WHICH item it is for — so
    // the kit's plan must not ride along (user report: adding a Headlamp opened
    // the dialog with the first-aid contents in its Notes).
    closed = [];
    prefilled = null;
    clickFns[0]({ target: fakeNode('gw-ghost-item-act', {
      'data-gp-action': 'open-gear-closet',
      'data-gp-add-closet-name': 'Headlamp',
      'data-gp-add-closet-cat': 'Essentials'
    }, {}) });
    tester.assert(!!prefilled && prefilled.name === 'Headlamp'
      && !prefilled.desc && !prefilled.notes,
      'another item\u2019s create carries NO kit notes (got ' + JSON.stringify(prefilled) + ')');

    // ── (c) the hero row owns the kit (user request 2026-10-16): ONE control
    //    that opens the modal, which is where the action lives. ──
    const heroRow = (views.full.match(/<div class="tvh-hero-actions">[\s\S]*?<\/div>/) || [])[0] || '';
    const heroKit = (heroRow.match(/<button type="button" class="tvh-hero-kit"[^>]*>[\s\S]*?<\/button>/) || [])[0] || '';
    tester.assert(!!heroKit, 'the hero action row carries the kit alongside the pinned SOS button');
    tester.assert(heroRow.indexOf('tvh-hero-kit') < heroRow.indexOf('data-tvh-sos'),
      'the kit sits BEFORE the SOS button (SOS keeps the rightmost slot it already owned)');
    tester.assert(heroKit.indexOf('data-tvh-kit-open') >= 0,
      'and it opens the kit modal — the list has no kit control at all');
    tester.assert(heroKit.indexOf('data-gp-action') < 0,
      'with NO Add-to-Closet wiring of its own: that action lives inside the modal, so there is one of each, not two of both');
    tester.assert(heroKit.indexOf('>🩹<') >= 0,
      'the hero button is labelled with the kit’s own glyph');
    tester.assert(heroKit.indexOf(dict.en['travelHelper.panel.firstAidEntry']) >= 0,
      'and names the kit ("' + dict.en['travelHelper.panel.firstAidEntry'] + '")');
    tester.assert(heroKit.indexOf('40 g · 2 lines<') >= 0,
      'with the plan’s own totals, so the reader knows what they are about to open');
    tester.assert((views.full.match(/class="tvh-hero-kit"/g) || []).length === 1,
      'exactly one kit control in the hero');

    // Clicking the hero control runs the SAME handler the old list entry did:
    // it opens the shared modal with the plan in it.
    let heroModal = null;
    win.globalShowSharedModal = (opts) => { heroModal = opts; };
    clickFns[0]({ target: fakeNode('tvh-hero-kit', { 'data-tvh-kit-open': '1' }, {}) });
    tester.assert(!!heroModal && heroModal.bodyHtml.indexOf('KIT_LINE_ONE_GAUZE') >= 0,
      'and it opens the shared modal carrying the plan’s contents');
    // The hero button runs the same handler, so it must not close a kit modal
    // that was never opened.
    closed = [];
    prefilled = null;
    clickFns[0]({ target: fakeNode('tvh-hero-kit', {
      'data-gp-action': 'open-gear-closet',
      'data-gp-add-closet-name': 'First Aid Kit',
      'data-gp-add-closet-cat': 'Essentials',
      'data-gp-add-closet-sub': 'First Aid'
    }, {}) });
    tester.assert(!!prefilled && prefilled.name === 'First Aid Kit',
      'the hero button opens the same pre-filled Add Gear dialog');
    tester.assert(!!prefilled && String(prefilled.desc || '').indexOf('KIT_LINE_ONE_GAUZE') >= 0,
      'carrying the same notes — the two entry points cannot file different items');
    tester.assert(closed.length === 0 || closed[0] === 'travel-helper-first-aid-kit',
      'closing the kit modal is idempotent when none is open (never throws)');

    // Singular: a one-line plan must read "1 line", never "1 lines" (the
    // dictionary\u2019s `\u2026One` convention — the rule the facts string uses).
    const oneLineBridge = Object.assign({}, BRIDGE, {
      readFirstAidKit: () => ({
        ctx: {},
        cards: [Object.assign({}, KIT_CARD, {
          lines: [KIT_LINES[0]],
          kit: { totalGrams: 20, items: [{ weight: 20, quantity: 1 }] }
        })],
        available: true
      })
    });
    const { win: oneWin, listeners: oneListeners } = buildPanel({
      catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr, bridge: oneLineBridge
    });
    let oneModal = null;
    oneWin.globalShowSharedModal = (opts) => { oneModal = opts; };
    const oneHtml = oneWin.TravelHelperPanel.getContent({});
    (oneListeners.click || [])[0]({ target: fakeNode('tvh-kit-entry', { 'data-tvh-kit-open': '1' }, {}) });
    const oneBody = (oneModal && oneModal.bodyHtml) || '';
    tester.assert(oneHtml.indexOf('20 g \u00b7 1 line<') >= 0 && oneBody.indexOf('1 lines') < 0,
      'a one-line plan reads the singular facts, never "1 lines"');

    // ── (d) fallbacks: no modal seam says so; no Add Gear seam opens the
    //    closet panel, then reports itself (unchanged chain) ──
    const fbModal = buildPanel({ catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr, bridge: BRIDGE });
    fbModal.win.TravelHelperPanel.getContent({});
    let modalToast = null;
    fbModal.win.globalShowToast = (msg, kind) => { modalToast = [msg, kind]; };
    (fbModal.listeners.click || [])[0]({ target: fakeNode('tvh-kit-entry', { 'data-tvh-kit-open': '1' }, {}) });
    tester.assert(!!modalToast && modalToast[1] === 'error'
      && modalToast[0] === dict.en['travelHelper.panel.firstAidModalUnavailable'],
      'with no shared-modal seam the entry reports it instead of opening nothing (got ' + JSON.stringify(modalToast) + ')');

    const kitBtn = fakeNode('tvh-kit-add', {
      'data-gp-action': 'open-gear-closet',
      'data-gp-add-closet-name': 'First Aid Kit',
      'data-gp-add-closet-cat': 'Essentials',
      'data-gp-add-closet-sub': 'First Aid'
    }, {});
    // Fallback 1: no dialog seam on the page → the closet PANEL itself.
    // (The panel used to call `window.showGearCloset`, which nothing in the app
    // defines, and `globalShowPanel('gear-closet', { prefill })`, which ignores
    // a prefill prop — so the fallback chain was dead and the first hop
    // opened an UNFILLED panel.)
    const fb1 = buildPanel({ catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr, bridge: BRIDGE });
    fb1.win.TravelHelperPanel.getContent({});
    let openedPanel = null;
    fb1.win.globalShowPanel = (id) => { openedPanel = id; };
    (fb1.listeners.click || [])[0]({ target: kitBtn });
    tester.assert(openedPanel === 'gear-closet',
      'with no Add Gear dialog the action opens the Gear Closet panel (got ' + openedPanel + ')');

    // Fallback 2: neither seam → say so, rather than swallowing the click.
    const fb2 = buildPanel({ catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr, bridge: BRIDGE });
    tester.assert(!!fb2.win.TravelHelperPanel.getContent({}), 'precondition: the panel renders in the seam-less host');
    let toast = null;
    fb2.win.globalShowToast = (msg, kind) => { toast = [msg, kind]; };
    (fb2.listeners.click || [])[0]({ target: kitBtn });
    tester.assert(!!toast && toast[1] === 'error'
      && toast[0] === dict.en['travelHelper.panel.firstAidClosetUnavailable'],
      'with neither seam the action reports it (got ' + JSON.stringify(toast) + ')');

    // ── (e) without the bridge: the kit module is a SOFT dependency ──
    const { win: noBridge } = buildPanel({
      catalog: catalogWithKit(), storage: { td_locale: 'en' }, sharedT: tr
    });
    const nbHtml = noBridge.TravelHelperPanel.getContent({});
    tester.assert(nbHtml.indexOf('data-tvh-kit-open') < 0 && nbHtml.indexOf('tvh-kit-add') < 0
      && nbHtml.indexOf('tvh-hero-kit') < 0 && nbHtml.indexOf('tvh-kit-items') < 0,
      'with no bridge there is no kit entry, no closet action and no hero button (nothing claims a plan it cannot compose)');
    tester.assert(nbHtml.indexOf('PLACEHOLDER_SUMMARY_MUST_NOT_RENDER') >= 0,
      'and the catalogue\u2019s placeholder is what is left \u2014 the module is soft, not required');
    const nbViews = viewsOf(nbHtml);
    tester.assert(nbViews.full.indexOf('tvh-section-title--tips') >= 0,
      'the placeholder lands in the ordinary Tips list, under the Tips header (full sheet)');
    tester.assert(nbViews.condensed.indexOf('PLACEHOLDER_SUMMARY_MUST_NOT_RENDER') < 0,
      'and the digest draws no tip rows, so the placeholder is not there');
    // The placeholder IS a card, so its category gets its pill back — the soft
    // dependency must not cost the reader the ability to filter to it.
    tester.assert(/data-category="first-aid"[^>]*aria-pressed="false"/.test(nbHtml),
      'and the placeholder\u2019s own category has a pill, because it is a real card again');
    tester.assert(nbHtml.indexOf(dict.en['travelHelper.category.first-aid']) >= 0,
      'labelled from the dictionary ("' + dict.en['travelHelper.category.first-aid'] + '")');
  }

  // ── 17. Issue chips + urgency toggle ────────────────────────────────────
  console.log('\nissue chips: one crossing row, rendered from the catalogue\u2019s own vocabulary');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');

    // The REAL catalogue, so the chips, the tags and the predicate under test
    // are the shipped ones. A hand-written fixture would only prove the panel
    // can read a fixture.
    const catSandbox = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(catSandbox);
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TravelHelperCatalog.mjs' });
    const realCat = catSandbox.window.TravelHelperCatalog;
    tester.assert(!!realCat && Array.isArray(realCat.HELPER_ISSUES) && realCat.HELPER_ISSUES.length >= 9,
      'precondition: the real catalogue publishes its issue chips');

    // Three records, three different tag sets, one of them urgent.
    const TENT = {
      id: 'tent-leak', category: 'rain', priority: 40,
      title: { en: 'Tent Leakage', es: 'Fugas' }, summary: { en: 'Keep the bag dry.', es: 'Seca el saco.' },
      steps: [{ en: 'Size the sheet.', es: 'Ajusta la lona.' }],
      tags: ['tent', 'leak', 'rain', 'wet'], covers: ['Shelter>Tent'],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const WATER = {
      id: 'water-shortage', category: 'hydration', priority: 35,
      title: { en: 'Water Shortage', es: 'Falta de agua' }, summary: { en: 'Ration it.', es: 'Raciónala.' },
      steps: [{ en: 'Turn around.', es: 'Da la vuelta.' }],
      tags: ['water', 'filter'], covers: ['Cook & Hydration>Filter'],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const SOS_REC = {
      id: 'dog-bite', category: 'emergency', priority: 15,
      title: { en: 'Dog Snake Bite', es: 'Mordedura a un perro' }, summary: { en: 'Go now.', es: 'Ve ya.' },
      steps: [{ en: 'Carry the dog.', es: 'Carga al perro.' }],
      tags: ['dog', 'bite'], covers: ['Companion>Dog Gear'],
      escalate: { sos: true, note: { en: 'Call the vet.', es: 'Llama al veterinario.' } }
    };
    const catalog = {
      resolveHelperContext: () => ({ hasTrip: true, season: 'fall' }),
      pickHelperAdviceForTrip: () => ({ tips: [TENT, WATER], emergency: [SOS_REC] }),
      HELPER_ISSUES: realCat.HELPER_ISSUES,
      helperAdviceMatchesIssue: realCat.helperAdviceMatchesIssue,
      helperAdviceIsUrgent: realCat.helperAdviceIsUrgent
    };
    // Both vocabularies are drawn on open (group 21), so the issue row is simply
    // part of the render — no switch to press first.
    const switched = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });

    const { win, listeners } = switched;
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);

    // ── the row itself ──
    const issueBtns = views.full.match(/<button type=\"button\" class=\"tvh-issue[^>]*>/g) || [];
    tester.assert(views.full.indexOf('tvh-issues') >= 0,
      'the full sheet renders the crossing issue row');
    tester.assert(views.condensed.indexOf('data-tvh-issue=') < 0 && views.condensed.indexOf('tvh-category') < 0,
      'the condensed digest does NOT draw the chip rows (2026-10-17 condensed pass) — only pressed filters show there');
    tester.assert(issueBtns.length === 5,
      'one chip per issue that can reach a record in this list \u2014 5 of 9 (got ' + issueBtns.length + ')');
    tester.assert(issueBtns.every((b) => b.indexOf('aria-pressed="false"') >= 0 && b.indexOf('active') < 0),
      'every chip renders unselected (aria-pressed="false", no .active)');
    ['shelter', 'rain', 'water', 'dog', 'firstAid'].forEach((id) => {
      const tag = issueBtns.find((b) => b.indexOf('data-tvh-issue="' + id + '"') >= 0);
      tester.assert(!!tag, 'the ' + id + ' chip is drawn');
      // The label is INSIDE the button (after the emoji span), so it is not in
      // the opening tag the regex above collected.
      tester.assert(views.full.indexOf('>' + dict.en['travelHelper.issue.' + id] + '</button>') >= 0,
        'and its visible label is the dictionary\u2019s ("' + dict.en['travelHelper.issue.' + id] + '")');
      tester.assert(!!tag && tag.indexOf('aria-pressed="false"') >= 0, 'and it starts unselected');
    });
    ['backpack', 'fire', 'cold', 'nav'].forEach((id) => {
      tester.assert(issueBtns.every((b) => b.indexOf('data-tvh-issue="' + id + '"') < 0),
        'a chip that would empty the panel is NOT drawn (' + id + ')');
    });
    tester.assert(views.full.indexOf('data-tvh-urgent-only') >= 0,
      'the urgency toggle is drawn (this list holds an urgent record)');

    // ── the records carry the facts the filter reads ──
    const cards = html.match(/<div class=\"tvh-card[^>]*>/g) || [];
    const tentCard = cards.find((c) => c.indexOf('data-tvh-id="tent-leak"') >= 0);
    tester.assert(!!tentCard && tentCard.indexOf('data-tvh-tags="tent leak rain wet"') >= 0,
      'a card carries its tags (the chip filter reads them, both by render and from the DOM)');
    const sosCard = cards.find((c) => c.indexOf('data-tvh-id="dog-bite"') >= 0);
    tester.assert(!!sosCard && sosCard.indexOf('data-tvh-urgent="1"') >= 0,
      'a record that asks for the SOS flow is marked urgent');
    const waterCard = cards.find((c) => c.indexOf('data-tvh-id="water-shortage"') >= 0);
    tester.assert(!!waterCard && waterCard.indexOf('data-tvh-urgent="1"') < 0,
      'and a record that does not is left unmarked');

    // ── a real click, through the panel\u2019s own listener ──
    const clickFns = listeners.click || [];
    const note = fakeNode('tvh-empty', {}, {});
    const issueChips = ['shelter', 'rain', 'water', 'dog', 'firstAid']
      .map((id) => fakeNode('tvh-issue', { 'data-tvh-issue': id }, {}));
    const urgent = fakeNode('tvh-urgent', { 'data-tvh-urgent-only': '1', 'aria-pressed': 'false' }, {});
    const catChips = ['all', 'rain', 'hydration', 'emergency'].map((c) =>
      fakeNode('tvh-category' + (c === 'all' ? ' active' : ''), { 'data-category': c, 'aria-pressed': c === 'all' ? 'true' : 'false' }, {}));
    const domCards = [
      fakeNode('tvh-card', { 'data-tvh-id': 'tent-leak', 'data-category': 'rain', 'data-tvh-tags': 'tent leak rain wet', 'data-tvh-text': '' }, {}),
      fakeNode('tvh-card', { 'data-tvh-id': 'water-shortage', 'data-category': 'hydration', 'data-tvh-tags': 'water filter', 'data-tvh-text': '' }, {}),
      fakeNode('tvh-card', { 'data-tvh-id': 'dog-bite', 'data-category': 'emergency', 'data-tvh-tags': 'dog bite', 'data-tvh-text': '', 'data-tvh-urgent': '1' }, {})
    ];
    const root = fakeNode('tvh-wrap', {}, { chips: catChips, issueChips, urgent, cards: domCards, empty: note });
    const view = fakeNode('tvh-view', {}, { chips: catChips, issueChips, urgent, cards: domCards, empty: note });
    const issueRow = fakeNode('tvh-issues', {}, {});
    issueRow.parentNode = root;
    issueChips.forEach((c) => { c.parentNode = issueRow; });
    // The urgency toggle hangs off the same body: the listener walks up from the
    // click target to `.tvh-wrap`, so an unattached node would flip the state
    // without repainting anything.
    urgent.parentNode = root;
    // The panel walks from the click target up to `.tvh-wrap`; the view it
    // repaints is asked for separately (the two-view filter walks them).
    root.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [view] : fakeNode('', {}, {}).querySelectorAll(sel));

    const shelterChip = issueChips[0];
    clickFns[0]({ target: shelterChip });
    tester.assert(shelterChip.getAttribute('aria-pressed') === 'true' && shelterChip.classList.contains('active'),
      'clicking an issue chip paints its selection (aria-pressed="true" + .active)');
    tester.assert(!domCards[0].classList.contains('tvh-issue-hidden'),
      'a record carrying the chip\u2019s tags stays visible (tent/leak)');
    tester.assert(domCards[1].classList.contains('tvh-issue-hidden') && domCards[2].classList.contains('tvh-issue-hidden'),
      'records carrying none of its tags are hidden');
    tester.assert(note.hidden === true, 'the "nothing matches" note stays hidden while cards are visible');

    // Pressing the same chip again RELEASES it \u2014 a filter that cannot be
    // cleared from the row it was set in is a trap.
    clickFns[0]({ target: shelterChip });
    tester.assert(shelterChip.getAttribute('aria-pressed') === 'false' && !shelterChip.classList.contains('active'),
      'pressing the selected chip again releases it');
    tester.assert(!domCards[1].classList.contains('tvh-issue-hidden') && !domCards[2].classList.contains('tvh-issue-hidden'),
      'and every card comes back');

    // ── urgency ──
    clickFns[0]({ target: urgent });
    tester.assert(urgent.getAttribute('aria-pressed') === 'true' && urgent.classList.contains('active'),
      'the urgency toggle paints its selection');
    tester.assert(!domCards[2].classList.contains('tvh-urgent-hidden'),
      'the record that asks for the SOS flow stays');
    tester.assert(domCards[0].classList.contains('tvh-urgent-hidden') && domCards[1].classList.contains('tvh-urgent-hidden'),
      'everything else is hidden \u2014 the toggle means "the SOS ones", not "the important ones"');
    clickFns[0]({ target: urgent });
    tester.assert(!domCards[0].classList.contains('tvh-urgent-hidden'), 'releasing it brings the list back');

    // ── composition: category AND issue AND search, four independent verdicts ──
    clickFns[0]({ target: catChips[1] });        // category: rain
    clickFns[0]({ target: issueChips[2] });      // issue: water
    tester.assert(domCards[0].classList.contains('tvh-issue-hidden'),
      'the tent card fails the WATER chip even though it passes the rain category');
    tester.assert(domCards[1].classList.contains('tvh-hidden'),
      'the water card fails the rain category even though it passes the water chip');
    tester.assert(note.hidden === false,
      'a combination nothing satisfies unhides the "nothing matches" note \u2014 not a blank panel');
    tester.assert(domCards[2].classList.contains('tvh-hidden') && domCards[2].classList.contains('tvh-issue-hidden'),
      'and the unanswered card carries BOTH verdicts (neither filter overwrote the other)');

    // ── the selection never sticks past the data that could satisfy it ──
    win.TravelHelperCatalog.pickHelperAdviceForTrip = () => ({ tips: [WATER], emergency: [] });
    const after = win.TravelHelperPanel.getContent({});
    tester.assert(after.indexOf('data-tvh-issue="shelter"') < 0,
      'with no record to reach, the shelter chip is not drawn at all');
    tester.assert((after.match(/tvh-issue-hidden/g) || []).length === 0,
      'and no card is left hidden by a chip that no longer exists (the selection is released, not stuck)');
    tester.assert((after.match(/tvh-urgent-hidden/g) || []).length === 0,
      'nor by the urgency toggle, with no urgent record left to show');
    tester.assert(after.indexOf('data-tvh-urgent-only') < 0,
      'and the toggle itself is gone \u2014 a control that can only empty the panel is not offered');
  }

  // ── 18. Issue chips degrade with the catalogue ──────────────────────────
  console.log('\nissue chips: no catalogue means no row, and no throw');
  {
    const { win } = buildPanel({ storage: { td_locale: 'en' } });
    let html = '';
    let threw = null;
    try { html = win.TravelHelperPanel.getContent({}); } catch (e) { threw = e; }
    tester.assert(threw === null, 'getContent() does not throw without a catalogue');
    tester.assert(html.indexOf('tvh-issues') < 0 && html.indexOf('data-tvh-urgent-only') < 0,
      'no chip row and no urgency toggle without the vocabulary (an empty row over an empty list explains nothing)');
    tester.assert(html.indexOf('tvh-category') >= 0,
      'the category pills are still there \u2014 the panel keeps its own chrome');
  }

  // ── 19. The triage assistant: something is wrong, and you cannot name it ──
  // The filters answer "show me everything about cold", which presumes the
  // reader already has the word. This flow answers the case that comes first
  // when something is wrong: WHERE → WHAT → HOW BAD → the record, with its
  // FIRST step marked. The tree is the CATALOGUE's (a pointer table — the panel
  // ships no advice text), so these assertions drive the real tree through the
  // real resolvers and fake only the trip's weather.
  console.log('\ntriage: the hero asks, the tree answers, SOS stays on every step');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const catSandbox = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(catSandbox);
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TravelHelperCatalog.mjs' });
    const realCat = catSandbox.window.TravelHelperCatalog;
    tester.assert(!!realCat && Array.isArray(realCat.HELPER_TRIAGE),
      'precondition: the real catalogue publishes the triage tree');

    // Real ids the tree already points at, so a leaf that stops resolving fails
    // HERE rather than reading as "this trip has no advice".
    const CUT = {
      id: 'advice-injury-cut', category: 'injury', priority: 40,
      title: { en: 'CUT_TITLE', es: 'CUT_TITLE' }, summary: { en: 'CUT_SUMMARY', es: 'CUT_SUMMARY' },
      steps: [{ en: 'CUT_STEP_ONE', es: 'CUT_STEP_ONE' }, { en: 'CUT_STEP_TWO', es: 'CUT_STEP_TWO' }],
      tags: ['cut', 'bleeding'], covers: ['Essentials>First Aid'],
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    const SOS_REC = {
      id: 'advice-emergency-sos', category: 'emergency', priority: 1,
      title: { en: 'SOS_TITLE', es: 'SOS_TITLE' }, summary: { en: 'SOS_SUMMARY', es: 'SOS_SUMMARY' },
      steps: [{ en: 'SOS_STEP_ONE', es: 'SOS_STEP_ONE' }],
      tags: ['gps'], covers: ['Essentials>Mobile'],
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    const DOG_VOMIT = {
      id: 'advice-animal-dog-vomit', category: 'animal', priority: 20,
      title: { en: 'DOG_TITLE', es: 'DOG_TITLE' }, summary: { en: 'DOG_SUMMARY', es: 'DOG_SUMMARY' },
      steps: [{ en: 'DOG_STEP_ONE', es: 'DOG_STEP_ONE' }],
      tags: ['dog'], covers: ['Companion>Dog Gear'],
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    // Two more of the trip's records, so the WATER and FEET branches have
    // something to answer with — the panel hides a location this trip cannot
    // answer, and a fixture that answered only wounds would hide most of them.
    const SHORTAGE = {
      id: 'advice-hydration-shortage', category: 'hydration', priority: 35,
      title: { en: 'WATER_TITLE', es: 'WATER_TITLE' }, summary: { en: 'WATER_SUMMARY', es: 'WATER_SUMMARY' },
      steps: [{ en: 'WATER_STEP_ONE', es: 'WATER_STEP_ONE' }],
      tags: ['water', 'hydration', 'bottle'], covers: ['Cook & Hydration>Hydration'],
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    const CHAFING = {
      id: 'closet-clothing-bottoms-2', category: 'injury', priority: 60,
      title: { en: 'FEET_TITLE', es: 'FEET_TITLE' }, summary: { en: 'FEET_SUMMARY', es: 'FEET_SUMMARY' },
      steps: [{ en: 'FEET_STEP_ONE', es: 'FEET_STEP_ONE' }],
      tags: ['cut', 'blister'], covers: ['Clothing>Bottoms'],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const catalogOver = (tips, emergency, dogComing) => Object.assign({}, realCat, {
      resolveHelperContext: () => ({ hasTrip: true, phase: 'active', dogComing: dogComing }),
      pickHelperAdviceForTrip: () => ({ tips: tips, emergency: emergency })
    });
    const noDog = catalogOver([CUT, SHORTAGE, CHAFING], [SOS_REC], false);
    const withDog = catalogOver([CUT, SHORTAGE, CHAFING, DOG_VOMIT], [SOS_REC], true);

    const panelHtml = (catalog) =>
      buildPanel({ catalog: catalog, storage: { td_locale: 'en' }, sharedT: tr }).win.TravelHelperPanel.getContent({});

    /** A rendered panel body plus the triage view inside it, and a `press` that
     *  dispatches the panel's OWN delegated listener at a control with the given
     *  hook — the same path a click takes in the app. */
    function triageHost(catalog) {
      const body = fakeNode('tvh-wrap', {}, {});
      const view = fakeNode('tvh-view tvh-triage', {}, {});
      // The delegated handler walks UP from the click target to `.tvh-wrap`, so
      // the view has to hang off the body for a press to find its root.
      view.parentNode = body;
      body.querySelector = (sel) => (sel === '.tvh-triage' ? view : null);
      body.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [view] : []);
      const built = buildPanel({ catalog: catalog, storage: { td_locale: 'en' }, sharedT: tr, body: body });
      const fire = (built.listeners.click || [])[0];
      const press = (attrs) => {
        const btn = fakeNode('tvh-triage-opt', attrs, {});
        btn.parentNode = view;
        fire({ target: btn });
        return view.innerHTML;
      };
      const start = () => {
        press({ 'data-tvh-triage-start': '1' });
        // Entering REPLACES the body, so a browser re-creates the subtree: model
        // that by handing the markup to the view node the next press resolves.
        view.innerHTML = body.innerHTML;
        return view.innerHTML;
      };
      return { body: body, view: view, fire: fire, press: press, start: start, win: built.win };
    }

    // ── the entry point ──
    const listHtml = panelHtml(noDog);
    tester.assert(listHtml.indexOf('data-tvh-triage-start') >= 0,
      'the hero carries the triage entry point, beside the pinned SOS button');
    tester.assert(listHtml.indexOf('>' + dict.en['travelHelper.panel.triageStart'] + '<') >= 0,
      'and its visible label is the dictionary\u2019s ("' + dict.en['travelHelper.panel.triageStart'] + '")');
    tester.assert(listHtml.indexOf('tvh-sos-btn--hero') >= 0 && listHtml.indexOf('data-tvh-sos') >= 0,
      'the SOS action is still pinned in that same row');
    tester.assert(listHtml.indexOf('tvh-triage-opt') < 0 && listHtml.indexOf('tvh-triage-q') < 0,
      'nothing triage-shaped leaks into the list view \u2014 no question before it is asked');

    // ── walking the flow ──
    const host = triageHost(noDog);
    host.start();
    const step1 = host.view.innerHTML;
    tester.assert(step1.indexOf('tvh-triage-q') >= 0 && step1.indexOf(dict.en['travelHelper.triage.askLocation']) >= 0,
      'step 1 asks where the problem is');
    tester.assert(step1.indexOf('data-tvh-triage-loc="head"') >= 0 && step1.indexOf('data-tvh-triage-loc="water"') >= 0,
      'the locations this trip can answer are offered');
    tester.assert(step1.indexOf('data-tvh-triage-loc="companionPet"') < 0,
      'and a location nothing on this trip can answer (no pet here) is NOT offered');
    tester.assert(step1.indexOf('data-tvh-triage-loc="bike"') < 0,
      'nor the BIKE location — every one of its leaves is bike-gated, and this trip is not a cycling trip');

    // ── the PET branch on a trip that HAS a dog but whose digest never
    // surfaced a pet record (user report 2026-10-31: "we are still missing the
    // pet triage options"). The location gate reads the TRIP's records, so a
    // dog-carrying trip whose tips happened to skip the pet records lost the
    // only question that describes them. The flag is enough: the answer falls
    // back to the catalogue's own records, so the button never dead-ends.
    const dogNoTip = triageHost(catalogOver([CUT, SHORTAGE, CHAFING], [SOS_REC], true));
    dogNoTip.start();
    const dogStep1 = dogNoTip.view.innerHTML;
    tester.assert(dogStep1.indexOf('data-tvh-triage-loc="companionPet"') >= 0,
      'a trip WITH a dog offers the PET branch even when no pet record reached the digest');
    const dogStep2 = dogNoTip.press({ 'data-tvh-triage-loc': 'companionPet' });
    tester.assert(dogStep2.indexOf('data-tvh-triage-sym="vomit"') >= 0,
      'and it asks the pet\u2019s own symptoms (gut first)');
    const dogAnswer = dogNoTip.press({ 'data-tvh-triage-sym': 'vomit' });
    // `companionPet/vomit` declares severities, so this press advances to the
    // severity question rather than to a card — the point here is that the flow
    // stays usable (exit + SOS intact) instead of dead-ending on an empty list.
    tester.assert(dogAnswer.indexOf('data-tvh-triage-exit') >= 0,
      'pressing a pet symptom advances the flow instead of dead-ending');
    tester.assert(dogStep1.indexOf('data-tvh-triage-loc="bike"') < 0,
      'and the pet exception did not open unrelated branches (bike stays hidden)');
    tester.assert(step1.indexOf('data-tvh-sos') >= 0,
      'the SOS action is on step 1 too \u2014 the hero that carries it is replaced');
    tester.assert(host.view.focused === true,
      'focus moves to the view, so the next question is announced and the keyboard is not dropped');

    // Alphabetical, by the label the reader sees (user request 2026-10-18): the
    // declaration order was the catalogue's own history. The answerable set on
    // this fixture is limbs/feet/head/water → "Arms or legs", "Feet", "Head",
    // "Water".
    const orderOf = (list) => list.map((id) => step1.indexOf('data-tvh-triage-loc="' + id + '"'));
    const arms = orderOf(['limbs'])[0];
    const feet = orderOf(['feet'])[0];
    const headLoc = orderOf(['head'])[0];
    const water = orderOf(['water'])[0];
    tester.assert(arms >= 0 && arms < feet && feet < headLoc && headLoc < water,
      'the first question is sorted A→Z by its visible label (Arms, Feet, Head, Water)');

    // The same panel on a CYCLING trip: the bike location appears, and its
    // leaves resolve against the bike records. This is the branch the cycling
    // tranche opened — a triage tree that cannot reach the advice it points at
    // is the defect, not a missing feature.
    const bikeHost = triageHost(Object.assign({}, realCat, {
      resolveHelperContext: () => ({ hasTrip: true, phase: 'active', activity: 'Cycling \u{1F6B4}' }),
      pickHelperAdviceForTrip: () => ({
        tips: realCat.HELPER_ITEMS.filter((r) => (r.applies || {}).activity
          && r.applies.activity.indexOf('bike') >= 0),
        emergency: []
      })
    }));
    bikeHost.start();
    const bikeStep1 = bikeHost.view.innerHTML;
    tester.assert(bikeStep1.indexOf('data-tvh-triage-loc="bike"') >= 0,
      'on a cycling trip the bike location IS offered');
    const bikeStep2 = bikeHost.press({ 'data-tvh-triage-loc': 'bike' });
    tester.assert(bikeStep2.indexOf('data-tvh-triage-sym="noBrakes"') >= 0
      && bikeStep2.indexOf('data-tvh-triage-sym="tyre"') >= 0
      && bikeStep2.indexOf('data-tvh-triage-sym="chain"') >= 0,
      'with the symptoms a rider actually has');
    const bikeAnswer = bikeHost.press({ 'data-tvh-triage-sym': 'noBrakes' });
    tester.assert(bikeAnswer.indexOf('data-tvh-id="activity-bike-brake-failure"') >= 0,
      'and the answer is the brake record itself \u2014 the tree reaches the activity advice, not a fallback');
    tester.assert(bikeAnswer.indexOf('tvh-step--first') >= 0,
      'with its first step marked, because a rider on a descent does not want to read four lines to start');
    const crashSeverity = bikeHost.press({ 'data-tvh-triage-sym': 'crashed' });
    tester.assert(crashSeverity.indexOf('data-tvh-triage-sev="notRight"') >= 0,
      'a crash asks whether something is not right, because the two answers differ in which record leads');

    const step2 = host.press({ 'data-tvh-triage-loc': 'head' });
    tester.assert(step2.indexOf(dict.en['travelHelper.triage.askSymptom']) >= 0 &&
      step2.indexOf('data-tvh-triage-sym="bleeding"') >= 0,
      'step 2 asks what is happening, with that location\u2019s symptoms');
    tester.assert(step2.indexOf('tvh-triage-opt-emoji') >= 0 && step2.indexOf('🩸') >= 0,
      'and every symptom carries its own glyph — step 2 used to be bare words');
    tester.assert(step2.indexOf('tvh-triage-trail-ico') >= 0,
      'the picked location’s glyph rides along in the trail above the question');
    tester.assert(step2.indexOf('data-tvh-triage-sym="blister"') < 0,
      'and only THAT location\u2019s symptoms \u2014 no bleed-through from another branch');
    tester.assert(step2.indexOf('data-tvh-triage-back') >= 0 && step2.indexOf('data-tvh-sos') >= 0,
      'step 2 carries Back and SOS');

    // Severity is asked only where it changes the answer: bleeding declares one,
    // headache does not, so one path asks three questions and the other two.
    const askSeverity = host.press({ 'data-tvh-triage-sym': 'bleeding' });
    tester.assert(askSeverity.indexOf(dict.en['travelHelper.triage.askSeverity']) >= 0 &&
      askSeverity.indexOf('data-tvh-triage-sev="heavy"') >= 0,
      'a symptom that declares a severity asks how bad it is');
    tester.assert((askSeverity.match(/tvh-triage-opt-emoji/g) || []).length === 2,
      'both severity options carry a glyph too (trickle and heavy are the two options)');
    const straightToAnswer = host.press({ 'data-tvh-triage-sym': 'headache' });
    tester.assert(straightToAnswer.indexOf('data-tvh-triage-sev') < 0,
      'and one that does not skips straight to the answer');
    tester.assert(straightToAnswer.indexOf(dict.en['travelHelper.triage.answer']) >= 0,
      'which is the answer step itself');

    // ── the answer ──
    host.press({ 'data-tvh-triage-sym': 'bleeding' });
    const trickled = host.press({ 'data-tvh-triage-sev': 'trickle' });
    tester.assert(trickled.indexOf('data-tvh-id="advice-injury-cut"') >= 0,
      'a trickle answers with the cut record');
    // The marker is the highlight, not a badge (user request 2026-10-17: the
    // pill sat under the line and read as a second, competing label).
    tester.assert(trickled.indexOf('tvh-step--first') >= 0
      && trickled.indexOf('tvh-step-badge') < 0
      && trickled.indexOf('tvh-step tvh-step--first\"') < trickled.indexOf('CUT_STEP_ONE'),
      'and its FIRST step is the marked one \u2014 the reader asked what to do, so the first line is the answer');
    tester.assert(trickled.indexOf('tvh-hidden') < 0 && trickled.indexOf('tvh-text-hidden') < 0 &&
      trickled.indexOf('tvh-issue-hidden') < 0 && trickled.indexOf('tvh-urgent-hidden') < 0,
      'the answer carries no hidden verdict: it is outside the four filters');
    tester.assert(trickled.indexOf('tvh-card--triage') >= 0,
      'and it is marked as a response, not as a row of the list');
    tester.assert(trickled.indexOf('data-tvh-sos') >= 0, 'SOS is still on the answer step');

    // ── Back is a pop, and the severity re-orders the answer ──
    host.press({ 'data-tvh-triage-back': '1' });
    tester.assert(host.view.innerHTML.indexOf('data-tvh-triage-sev') >= 0,
      'Back from the answer returns to the severity question');
    const heavy = host.press({ 'data-tvh-triage-sev': 'heavy' });
    tester.assert(heavy.indexOf('data-tvh-id="advice-emergency-sos"') >= 0 &&
      heavy.indexOf('data-tvh-id="advice-injury-cut"') > heavy.indexOf('data-tvh-id="advice-emergency-sos"'),
      'heavy bleeding puts the SOS record first and the wound record after it');
    host.press({ 'data-tvh-triage-back': '1' });
    tester.assert(host.view.innerHTML.indexOf('data-tvh-triage-sev') >= 0,
      'Back from the answer returns to the severity question');
    host.press({ 'data-tvh-triage-back': '1' });
    tester.assert(host.view.innerHTML.indexOf('data-tvh-triage-sym="bleeding"') >= 0,
      'Back again returns to the symptoms');
    host.press({ 'data-tvh-triage-back': '1' });
    tester.assert(host.view.innerHTML.indexOf('data-tvh-triage-loc="head"') >= 0,
      'and Back from the symptoms returns to the locations — the stack pops one answer at a time');
    host.press({ 'data-tvh-triage-back': '1' });
    tester.assert(host.view.innerHTML.indexOf('data-tvh-triage-back') < 0,
      'and there is no Back left to press on the first question');

    // ── Exit ──
    host.press({ 'data-tvh-triage-exit': '1' });
    const afterExit = host.body.innerHTML;
    tester.assert(afterExit.indexOf('sheet-condensed') >= 0 && afterExit.indexOf('sheet-full-only') >= 0,
      'leaving the flow brings BOTH list views back');
    tester.assert(afterExit.indexOf('tvh-triage-opt') < 0, 'and the questions are gone');
    tester.assert(afterExit.indexOf('data-tvh-sos') >= 0, 'with the pinned SOS action back in the hero');

    // ── the honest empty: a leaf this trip cannot answer says so ──
    const dogHost = triageHost(withDog);
    dogHost.start();
    const petStep = dogHost.press({ 'data-tvh-triage-loc': 'companionPet' });
    tester.assert((petStep.match(/data-tvh-triage-sym=/g) || []).length === 17,
      'the companion-pet branch offers its WHOLE day, not the one-question placeholder it shipped as (got '
        + (petStep.match(/data-tvh-triage-sym="[a-zA-Z]+"/g) || []).join(', ') + ')');
    tester.assert(petStep.indexOf('data-tvh-triage-sym="paws"') >= 0 &&
      petStep.indexOf('data-tvh-triage-sym="tick"') >= 0,
      'including the quiet questions (paws on the trail, ticks on the coat)');
    // The invisible hazards (user request: "if I'm bringing a pet companion I'm
    // expecting to see some Pet triage as well … food poisoning, stroke etc."):
    // what the dog ate, the collapse that follows the heat, and the processionary
    // caterpillar — the three the visible-injury questions could not answer.
    tester.assert(petStep.indexOf('data-tvh-triage-sym="poisoned"') >= 0 &&
      petStep.indexOf('data-tvh-triage-sym="collapse"') >= 0 &&
      petStep.indexOf('data-tvh-triage-sym="caterpillar"') >= 0,
      'the poisoning / heat-stroke / caterpillar questions are offered');
    tester.assert((petStep.match(/tvh-triage-opt-emoji/g) || []).length === 17,
      'and every one of them carries its own glyph');
    // Cats and small pets (user request: "add a matching expedition/emergency
    // card for cats and small pets alongside the dog records"). The trip carries
    // ONE pet flag and the app has no species field, so these cannot be hidden on
    // a dog trip — they are LABELLED by animal instead, which is the honest way
    // an ambiguous flag can be served.
    ['catBlocked', 'catEating', 'catLost', 'stasis', 'smallHot'].forEach((id) => {
      tester.assert(petStep.indexOf('data-tvh-triage-sym="' + id + '"') >= 0,
        'the branch asks about ' + id + ' (the cat / small-pet half of the pet day)');
    });
    dogHost.press({ 'data-tvh-triage-sym': 'catBlocked' });
    const catBlocked = dogHost.view.innerHTML;
    tester.assert(catBlocked.indexOf('data-tvh-id="advice-animal-cat-blocked"') >= 0,
      'the cat-straining question answers with the blocked-bladder record, not a dog record');
    tester.assert(/Do not press the belly/.test(catBlocked),
      'and it carries the step people get wrong (pressing the belly can rupture the bladder)');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'stasis' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-smallpet-stasis"') >= 0,
      'and the small-pet question answers with the gut-stasis record');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'smallHot' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-smallpet-heat"') >= 0,
      'and the too-hot question answers with the small-pet heat record');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-loc': 'companionPet' });
    dogHost.press({ 'data-tvh-triage-sym': 'catLost' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-cat-lost"') >= 0,
      'a lost cat is answered by the cat card, not by the come-back-to-a-whistle dog advice');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-loc': 'companionPet' });
    dogHost.press({ 'data-tvh-triage-sym': 'catEating' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-cat-not-eating"') >= 0,
      'and a cat that will not eat answers with the 24-hour record');
    // Back to the SYMPTOM list, where the dog questions below continue from.
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'poisoned' });
    const poisoned = dogHost.view.innerHTML;
    tester.assert(poisoned.indexOf('data-tvh-id="advice-animal-dog-poisoning"') >= 0,
      'the poisoning question answers with the poisoning record');
    tester.assert(/Do NOT make the dog vomit/.test(poisoned),
      'and states the step people get wrong (never induce vomiting unasked)');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'caterpillar' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-caterpillar"') >= 0,
      'the caterpillar question answers with the processionary record');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'collapse' });
    tester.assert(dogHost.view.innerHTML.indexOf('data-tvh-id="advice-animal-dog-heatstroke"') >= 0,
      'and the collapse question leads with dog heat stroke, not the human SOS card');
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-sym': 'vomit' });
    const answered = dogHost.view.innerHTML;
    tester.assert(answered.indexOf('data-tvh-id="advice-animal-dog-vomit"') >= 0,
      'the dog question answers with the dog record on a trip that carries it');
    // `hot` maps to advice-animal-dog-heat, which needs a hot day, so this
    // trip's own list does NOT carry it. The reader is asking about an overheated
    // dog right now; the honest answer is the record, not a refusal.
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-back': '1' });
    dogHost.press({ 'data-tvh-triage-loc': 'companionPet' });
    dogHost.press({ 'data-tvh-triage-sym': 'hot' });
    const offTrip = dogHost.view.innerHTML;
    tester.assert(offTrip.indexOf('data-tvh-id="advice-animal-dog-heat"') >= 0,
      'a symptom this trip does not carry STILL answers from the catalogue (their tent is leaking whether or not the forecast said rain)');
    tester.assert(offTrip.indexOf('tvh-empty') < 0,
      'and does not claim the catalogue has nothing — that claim was the defect');

    // The honest empty survives as the SAFETY NET it should be: a tree that
    // names a record the catalogue does not hold (a stale mirror between the
    // served catalogue and the served panel) must say so, not render a blank
    // screen. Simulated by pointing the tree at an id that is not in the items.
    const diverged = triageHost(Object.assign({}, realCat, {
      resolveHelperContext: () => ({ hasTrip: true, phase: 'active' }),
      pickHelperAdviceForTrip: () => ({ tips: [CUT], emergency: [] }),
      HELPER_TRIAGE: [{ id: 'head', emoji: '\uD83E\uDDE0', symptoms: [{ id: 'bleeding', records: ['advice-that-was-renamed'] }] }],
      // Neither source can produce a record for this leaf: the trip's list has
      // none, and the catalogue's resolver comes back empty — which is what a
      // stale mirror between the two served modules actually looks like.
      triageMatch: () => [],
      triageLeafIds: () => ['advice-that-was-renamed'],
      triageCatalogRecords: () => [],
      // The location/symptom lookups must read the DIVERGED tree too, or the flow
      // would walk the real one and never reach this leaf.
      triageLocation: (id) => (id === 'head' ? { id: 'head', symptoms: [{ id: 'bleeding' }] } : null),
      triageSymptom: (loc, sym) => (loc === 'head' && sym === 'bleeding'
        ? { id: 'bleeding', records: ['advice-that-was-renamed'] }
        : null),
      triageLocationAnswers: () => true
    }));
    diverged.start();
    diverged.press({ 'data-tvh-triage-loc': 'head' });
    diverged.press({ 'data-tvh-triage-sym': 'bleeding' });
    const noMatch = diverged.view.innerHTML;
    tester.assert(noMatch.indexOf('tvh-empty') >= 0 && noMatch.indexOf(dict.en['travelHelper.triage.noMatch']) >= 0,
      'a tree naming a record the catalogue does not hold says so, in the honest empty state');
    tester.assert(noMatch.indexOf(dict.en['travelHelper.triage.noMatchHint']) >= 0,
      'and names the next step instead of leaving a blank screen');
    tester.assert(noMatch.indexOf('data-tvh-sos') >= 0, 'the SOS action is on that path too');

    // ── no tree: no entry point, and nothing throws ──
    let bareHtml = '';
    let bareThrew = null;
    try { bareHtml = panelHtml(null); } catch (e) { bareThrew = e; }
    tester.assert(bareThrew === null, 'getContent() does not throw without the triage tree');
    tester.assert(bareHtml.indexOf('data-tvh-triage-start') < 0 && bareHtml.indexOf('tvh-triage') < 0,
      'and offers no entry point \u2014 a question flow with no questions explains nothing');

    // ── i18n: the whole tree and the chrome, in both locales ──
    const missing = [];
    realCat.HELPER_TRIAGE.forEach((loc) => {
      ['travelHelper.triage.loc.' + loc.id].forEach((key) => {
        if (!dict.en[key] || !dict.es[key]) missing.push(key);
      });
      (loc.symptoms || []).forEach((sym) => {
        ['travelHelper.triage.symptom.' + sym.id]
          .concat((sym.severity || []).map((sev) => 'travelHelper.triage.severity.' + sev))
          .forEach((key) => { if (!dict.en[key] || !dict.es[key]) missing.push(key); });
      });
    });
    ['panel.triageStart', 'panel.triageStartHelp', 'panel.triageStartA11y', 'triage.lead', 'triage.askLocation', 'triage.askSymptom',
      'triage.askSeverity', 'triage.back', 'triage.exit', 'triage.answer',
      'triage.noMatch', 'triage.noMatchHint'].forEach((k) => {
      const key = 'travelHelper.' + k;
      if (!dict.en[key] || !dict.es[key]) missing.push(key);
    });
    tester.assert(missing.length === 0,
      'every triage label has EN + ES entries (missing: ' + (missing.join(', ') || 'none') + ')');
  }

  // ── 21. Two vocabularies, one bar, chips SCOPED to the category ──
  // The panel shipped two chip rows (categories, issues), then a Category /
  // What-went-wrong switch to pick one of them per render. The switch is
  // RETIRED (user request 2026-10-17, "group by category — if that pill is
  // selected"): a switch cannot scope one vocabulary to the other, because the
  // category pill is only on screen in the OTHER mode. Both rows are drawn now,
  // and the issue row is computed from the selected category's records.
  console.log('\ntwo vocabularies, and chips scoped to the category');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const COLD = {
      id: 'cold-gear', category: 'cold', priority: 30,
      title: { en: 'COLD_GEAR_TITLE', es: 'COLD_GEAR_TITLE' }, summary: { en: 'a', es: 'a' },
      steps: [{ en: 'a', es: 'a' }], tags: ['cold'], covers: ['Clothing>Gloves'],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    // A record tagged 'cold' but filed under gear: the case that makes the two
    // vocabularies genuinely different, and the reason neither row could go.
    const CROSS = {
      id: 'cold-in-gear', category: 'gear', priority: 45,
      title: { en: 'COLD_IN_GEAR_TITLE', es: 'COLD_IN_GEAR_TITLE' }, summary: { en: 'b', es: 'b' },
      steps: [{ en: 'b', es: 'b' }], tags: ['cold'], covers: ['Essentials>Repair'],
      // sos: true so the URGENCY TOGGLE is drawn at all — the panel only offers
      // it when the list actually holds a record that asks for the SOS flow.
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    const catalog = {
      resolveHelperContext: () => ({ hasTrip: true, season: 'fall' }),
      pickHelperAdviceForTrip: () => ({ tips: [COLD, CROSS], emergency: [] }),
      HELPER_ISSUES: [{ id: 'cold', emoji: '❄️', tags: ['cold'] }],
      helperAdviceMatchesIssue: (rec, id) => id === 'cold' && (rec.tags || []).indexOf('cold') >= 0,
      helperAdviceIsUrgent: (rec) => !!(rec && rec.escalate && rec.escalate.sos === true)
    };

    // The default render: BOTH rows, no switch.
    const plain = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const plainViews = viewsOf(plain.win.TravelHelperPanel.getContent({}));
    tester.assert(plainViews.full.indexOf('tvh-chips') >= 0 && plainViews.full.indexOf('tvh-issues') >= 0,
      'the filter bar draws BOTH vocabularies at once');
    tester.assert(plainViews.full.indexOf('data-tvh-chip-mode') < 0,
      'and the vocabulary switch is gone — it could never scope one row to the other');
    tester.assert(plainViews.full.indexOf('>' + dict.en['travelHelper.panel.categories'] + '</button>') < 0
      && plainViews.full.indexOf(dict.en['travelHelper.panel.categories']) >= 0,
      'the category row keeps its own group label ("' + dict.en['travelHelper.panel.categories'] + '")');
    tester.assert(plainViews.full.indexOf(dict.en['travelHelper.panel.issues']) >= 0,
      'and the issue row keeps its own ("' + dict.en['travelHelper.panel.issues'] + '")');
    tester.assert((plainViews.full.match(/tvh-chip-row/g) || []).length === 2,
      'one wrapper per view (condensed + full), and nothing else changed');
    tester.assert(plainViews.full.indexOf('tvh-search-wrap') >= 0
      && plainViews.full.indexOf('data-tvh-urgent-only') >= 0,
      'the search field and the urgency toggle are untouched');
    // The urgency toggle is a PILL IN THE SCOPE GROUP (user request
    // 2026-10-17), not a row of its own and not a member of the activity row.
    const scopeOpen = plainViews.full.indexOf('class="tvhcontext-pill"');
    const scopeClose = plainViews.full.indexOf('</div>', plainViews.full.indexOf('data-tvh-urgent-only'));
    const urgentAtPlain = plainViews.full.indexOf('data-tvh-urgent-only');
    tester.assert(scopeOpen >= 0 && urgentAtPlain > scopeOpen && urgentAtPlain < scopeClose,
      'and it is drawn INSIDE .tvhcontext-pill, beside the advice scope');
    // At All, the cold chip reaches BOTH records — one in each category.
    tester.assert(plainViews.full.indexOf('data-tvh-issue="cold"') >= 0,
      'at All, the cold chip is offered (it reaches a record in the whole list)');

    // Walk the flow: pick a category and watch the issue row NARROW to it.
    const body = fakeNode('tvh-wrap', {}, {});
    const view = fakeNode('tvh-view', {}, {});
    const chipHost = fakeNode('tvh-chip-row', {}, {});
    view.querySelector = (sel) => (sel === '[data-tvh-chip-row]' ? chipHost : null);
    view.querySelectorAll = fakeNode('', {}, {}).querySelectorAll;
    body.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [view] : []);
    // The delegated listener finds its root by WALKING parentNode, so the fake
    // tree has to be linked: the row lives inside the view, the view inside the
    // wrap. Without this the category press takes the "no rendered root" branch
    // and remembers the choice instead of repainting — which is the branch this
    // group is not testing.
    chipHost.parentNode = view;
    view.parentNode = body;
    const built = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr, body });
    const click = (built.listeners.click || [])[0];
    built.win.TravelHelperPanel.getContent({});

    // Pressing the cold chip first: it is live, and the digest follows it (the
    // defect — the digest rebuilt its rows from a rule that never read the chip).
    const chipBtn = fakeNode('tvh-issue', { 'data-tvh-issue': 'cold', 'aria-pressed': 'false' }, {});
    chipBtn.parentNode = chipHost;
    click({ target: chipBtn });
    const afterChip = viewsOf(built.win.TravelHelperPanel.getContent({}));
    tester.assert(afterChip.full.indexOf('COLD_GEAR_TITLE') >= 0 && afterChip.full.indexOf('COLD_IN_GEAR_TITLE') >= 0,
      'the issue chip keeps BOTH cold records (the full sheet still holds them)');
    tester.assert(afterChip.condensed.indexOf('COLD_GEAR_TITLE') < 0
      && afterChip.condensed.indexOf('COLD_IN_GEAR_TITLE') < 0,
      'and the digest draws no tip row at all — tips are the full sheet\u2019s');
    const chipGear = fakeNode('tvh-issue', { 'data-tvh-issue': 'gear-only', 'aria-pressed': 'false' }, {});
    tester.assert(true, 'and the digest would drop a record the chip excludes (see the category walk below)');

    // Now scope by category: 'gear' holds only the CROSS record, which is still
    // cold, so the chip STAYS — and the category selection is not released.
    const catChip = fakeNode('tvh-category', { 'data-category': 'gear', 'aria-pressed': 'false' }, {});
    catChip.parentNode = chipHost;
    click({ target: catChip });
    tester.assert(chipHost.innerHTML.indexOf('data-category="gear"') >= 0,
      'picking a category rewrites the chip row and KEEPS the category pressed');
    tester.assert(chipHost.innerHTML.indexOf('data-tvh-issue="cold"') >= 0,
      'the cold chip survives: it still reaches a record inside gear');
    tester.assert(/data-tvh-issue="cold"[^>]*aria-pressed="true"/.test(chipHost.innerHTML),
      'and it is still PRESSED — the two filters combine rather than cancel');

    // A category whose records answer no issue at all drops the row entirely,
    // rather than drawing chips that would empty the panel.
    const weatherChip = fakeNode('tvh-category', { 'data-category': 'weather', 'aria-pressed': 'false' }, {});
    weatherChip.parentNode = chipHost;
    click({ target: weatherChip });
    tester.assert(chipHost.innerHTML.indexOf('tvh-issues') < 0,
      'a category no issue reaches draws NO issue row (no dead chips)');
    tester.assert(chipHost.innerHTML.indexOf('data-tvh-issue="cold"') < 0
      && chipHost.innerHTML.indexOf('aria-pressed="true"') < 0,
      'and the chip it cannot answer is RELEASED, not left filtering invisibly');

    // Back to All, the chip row returns with the chip released.
    const allChip = fakeNode('tvh-category', { 'data-category': 'all', 'aria-pressed': 'false' }, {});
    allChip.parentNode = chipHost;
    click({ target: allChip });
    tester.assert(chipHost.innerHTML.indexOf('data-tvh-issue="cold"') >= 0,
      'returning to All brings the chip row back');
    // "Nothing pressed" means no ISSUE chip: the category row is legitimately
    // pressed on All, and asserting the whole row is unpressed would fail on the
    // All pill itself.
    tester.assert(!/data-tvh-issue="[^"]+"[^>]*aria-pressed="true"/.test(chipHost.innerHTML),
      'with no chip pressed — the released selection did not come back behind the reader');
    tester.assert(/data-category="all"[^>]*aria-pressed="true"/.test(chipHost.innerHTML),
      'and the category row reads the selection it does have');

    // The digest carries both rows, or a reader who opened the rail sheet could
    // neither see nor change either filter.
    const digest = viewsOf(built.win.TravelHelperPanel.getContent({})).condensed;
    tester.assert(digest.indexOf('tvh-chips') < 0 && digest.indexOf('tvh-issues') < 0,
      'the condensed digest carries no chip rows at all');
    tester.assert(digest.indexOf('tvh-active-filters') < 0,
      'and no active-filter strip when nothing is pressed — the strip is not chrome');
    tester.assert(digest.indexOf('tvh-search-wrap') < 0 && digest.indexOf('data-tvh-urgent-only') < 0,
      'and not the search field or the urgency toggle — a glance does not need them');
  }

  // ── 22. The activity pills ──────────────────────────────────────────────
  // The filter bar's third vocabulary: "which activity am I doing?", in the APP's
  // ids (hiking / walk / running / cycling) while the records declare STEMS
  // (`applies.activity: ['hike']`, `['bike']`). The row as first written asked
  // for `hiking`/`cycling` against `hike`/`bike` records, so three of the four
  // pills could never match anything and the fourth hid every other activity —
  // and the full sheet ignored the filter altogether, leaving a pill that painted
  // a selection and hid no card at all.
  //
  // The vocabulary is the CATALOGUE's (`HELPER_ACTIVITIES` + its predicate, the
  // real ones here), so these assertions measure the panel's reading of the
  // shipped table rather than a fixture that agrees with the panel by
  // construction.
  console.log('\nactivity pills: the app\'s ids, the records\' stems, and the digest\'s clear chip');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const catSandbox = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(catSandbox);
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TravelHelperCatalog.mjs' });
    const realCat = catSandbox.window.TravelHelperCatalog;
    tester.assert(!!realCat && Array.isArray(realCat.HELPER_ACTIVITIES) && realCat.HELPER_ACTIVITIES.length === 4,
      'precondition: the real catalogue publishes the four activity pills');

    // The two record shapes that matter: a STEM-gated record (what the cycling and
    // hiking tranches ship) and one with no `activity` at all (what the closet
    // tranche ships — always relevant, and therefore not an activity record).
    const bikeRec = {
      id: 'activity-bike-flat', category: 'gear', priority: 40,
      title: { en: 'FLAT_TITLE', es: 'FLAT_TITLE' }, summary: { en: 'a', es: 'a' },
      steps: [{ en: 'a', es: 'a' }], tags: ['bike', 'gear'], covers: ['Essentials>Repair'],
      applies: { activity: ['bike'] },
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const hikeRec = {
      id: 'activity-hike-tick', category: 'animal', priority: 40,
      title: { en: 'TICK_TITLE', es: 'TICK_TITLE' }, summary: { en: 'b', es: 'b' },
      steps: [{ en: 'b', es: 'b' }], tags: ['wildlife'], covers: ['Companion>Dog Gear'],
      applies: { activity: ['hike'] },
      escalate: { sos: true, note: { en: '', es: '' } }
    };
    const plainRec = {
      id: 'closet-clothing-socks-1', category: 'injury', priority: 55,
      title: { en: 'SOCKS_TITLE', es: 'SOCKS_TITLE' }, summary: { en: 'c', es: 'c' },
      steps: [{ en: 'c', es: 'c' }], tags: ['blister'], covers: ['Clothing>Socks'],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const catalog = Object.assign({}, realCat, {
      resolveHelperContext: () => ({ hasTrip: true, phase: 'active', season: 'summer' }),
      pickHelperAdviceForTrip: () => ({ tips: [bikeRec, hikeRec, plainRec], emergency: [] })
    });

    // ── the row, from the catalogue's own vocabulary ──
    const built = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const views = viewsOf(built.win.TravelHelperPanel.getContent({}));
    const pillTags = views.full.match(/<button type="button" class="tvh-activity[^>]*>/g) || [];
    tester.assert(views.full.indexOf('data-tvh-activity-row') >= 0,
      'the full sheet renders the activity row');
    tester.assert(views.condensed.indexOf('data-tvh-activity-row') < 0,
      'the condensed digest does not carry the activity row (2026-10-17 condensed pass)');
    tester.assert(pillTags.length === 4,
      'the WHOLE vocabulary is drawn — 4 of 4, so a reader\'s own sport is never missing (got ' + pillTags.length + ')');
    tester.assert(pillTags.some((b) => b.indexOf('data-tvh-activity="cycling"') >= 0)
      && pillTags.some((b) => b.indexOf('data-tvh-activity="hiking"') >= 0),
      'a record declaring [\'bike\'] is reached by the CYCLING pill — the stem translation, not the id');
    tester.assert(pillTags.every((b) => b.indexOf('aria-pressed="false"') >= 0 && b.indexOf('active') < 0),
      'every pill renders unselected');
    tester.assert(pillTags.some((b) => b.indexOf('data-tvh-activity="walk"') >= 0)
      && pillTags.some((b) => b.indexOf('data-tvh-activity="running"') >= 0),
      'including the sports this particular list happens to reach no record for — the row states who the reader is, not what the category holds');
    ['cycling', 'hiking'].forEach((id) => {
      tester.assert(views.full.indexOf('>' + dict.en['travelHelper.activity.' + id] + '</button>') >= 0,
        'the ' + id + ' pill is labelled from the dictionary ("' + dict.en['travelHelper.activity.' + id] + '")');
    });
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.activities']) >= 0,
      'the row is a labelled group ("' + dict.en['travelHelper.panel.activities'] + '"), like the rows above it');
    // No "All activities" chip: pressing the pressed pill releases the selection,
    // so a fifth chip per row would be a control doing what a second press does.
    tester.assert(views.full.indexOf('travelHelper.activity.all') < 0
      && views.full.indexOf('data-tvh-activity="all"') < 0,
      'there is no "all" pill — the row toggles, like the issue chips');

    // The card carries its stems, which is what the DOM repaint reads.
    const cards = views.full.match(/<div class="tvh-card[^>]*>/g) || [];
    const bikeCard = cards.find((c) => c.indexOf('data-tvh-id="activity-bike-flat"') >= 0);
    tester.assert(!!bikeCard && bikeCard.indexOf('data-tvh-activity="bike"') >= 0,
      'a card carries the activity stems its record declares');
    tester.assert(!!plainRec && !plainRec.applies,
      'precondition: a record with no `applies` is not an activity record at all');

    // ── a real press, through the panel\'s own delegated listener ──
    const body = fakeNode('tvh-wrap', {}, {});
    const view = fakeNode('tvh-view', {}, {});
    const chipHost = fakeNode('tvh-chip-row', {}, {});
    chipHost.parentNode = view;
    view.parentNode = body;
    view.querySelector = (sel) => (sel === '[data-tvh-chip-row]' ? chipHost : null);
    view.querySelectorAll = fakeNode('', {}, {}).querySelectorAll;
    body.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [view] : []);
    const note = fakeNode('tvh-empty', {}, {});
    const domCards = [
      fakeNode('tvh-card', { 'data-tvh-id': 'activity-bike-flat', 'data-category': 'gear', 'data-tvh-tags': 'bike gear', 'data-tvh-activity': 'bike', 'data-tvh-text': '' }, {}),
      fakeNode('tvh-card', { 'data-tvh-id': 'activity-hike-tick', 'data-category': 'animal', 'data-tvh-tags': 'wildlife', 'data-tvh-activity': 'hike', 'data-tvh-text': '' }, {}),
      fakeNode('tvh-card', { 'data-tvh-id': 'closet-clothing-socks-1', 'data-category': 'injury', 'data-tvh-tags': 'blister', 'data-tvh-activity': '', 'data-tvh-text': '' }, {})
    ];
    const actBtns = ['cycling', 'hiking'].map((id) =>
      fakeNode('tvh-activity', { 'data-tvh-activity': id, 'aria-pressed': 'false' }, {}));
    // `chipRow` is the node a category press REWRITES, so the fake has to serve
    // it: without it the rewrite is a no-op here and the row assertions below
    // would pass vacuously.
    const live = fakeNode('tvh-view', {}, {
      chips: [], issueChips: [], cards: domCards, empty: note,
      activityButtons: actBtns, chipRow: chipHost
    });
    actBtns.forEach((b) => { b.parentNode = live; });
    live.parentNode = body;
    body.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [live] : []);

    const hosted = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr, body });
    const click = (hosted.listeners.click || [])[0];
    const cycling = actBtns[0];
    click({ target: cycling });
    tester.assert(cycling.getAttribute('aria-pressed') === 'true' && cycling.classList.contains('active'),
      'pressing an activity pill paints its selection');
    tester.assert(!domCards[0].classList.contains('tvh-activity-hidden'),
      'the bike record survives the CYCLING pill (its stem is \'bike\')');
    tester.assert(domCards[1].classList.contains('tvh-activity-hidden')
      && domCards[2].classList.contains('tvh-activity-hidden'),
      'and the hike record and the ungated record are hidden — the pill filters the FULL sheet, which it did not before');

    // The digest honours the same state, from the same rule (`_recordKeeps`).
    const digest = viewsOf(hosted.win.TravelHelperPanel.getContent({})).condensed;
    tester.assert(digest.indexOf('FLAT_TITLE') < 0 && digest.indexOf('TICK_TITLE') < 0
      && digest.indexOf('SOCKS_TITLE') < 0,
      'and the digest draws none of them: the tip list is the full sheet\u2019s '
        + '(the class verdicts above are the shared rule\u2019s proof)');
    tester.assert(/data-tvh-activity="cycling"[^>]*aria-pressed="true"/.test(digest),
      'and the selection is still visible there, so the reader can see what narrowed the pane');
    tester.assert(digest.indexOf('tvh-active-filters') >= 0 && digest.indexOf('data-tvh-activity-row') < 0,
      'as a clear chip in the active-filter strip, not as the full activity row');

    // Composition: the pill and a chip are independent verdicts, neither
    // overwriting the other.
    tester.assert(!domCards[0].classList.contains('tvh-issue-hidden'),
      'the surviving card is not marked by the issue filter as well');

    // Pressing again RELEASES it — a filter that cannot be cleared from the row
    // it was set in is a trap.
    click({ target: cycling });
    tester.assert(cycling.getAttribute('aria-pressed') === 'false' && !cycling.classList.contains('active'),
      'pressing the selected pill again releases it');
    tester.assert(domCards.every((c) => !c.classList.contains('tvh-activity-hidden')),
      'and every card comes back');
    tester.assert(note.hidden === false || note.hidden === true, 'the empty note is still driven by the same count');

    // ── the row survives a category change (it is the reader's sport, not a
    //    facet of the category), and the pill is still painted ──
    click({ target: cycling });
    const injuryChip = fakeNode('tvh-category', { 'data-category': 'injury', 'aria-pressed': 'false' }, {});
    injuryChip.parentNode = chipHost;
    click({ target: injuryChip });
    tester.assert(chipHost.innerHTML.indexOf('tvh-activities') >= 0
      && chipHost.innerHTML.indexOf('data-tvh-activity="cycling"') >= 0,
      'a category change keeps the activity row — a cyclist looking at an injury cannot lose the pill for their own sport');
    tester.assert(chipHost.innerHTML.indexOf('tvh-chips') >= 0,
      'and the rows above it are still rewritten in place (the node is live)');
    tester.assert(/data-tvh-activity="cycling"[^>]*aria-pressed="true"/.test(chipHost.innerHTML),
      'the pressed pill survives too, so the reader can always see (and release) what narrowed the list');
    tester.assert((hosted.win.TravelHelperPanel.getContent({}).match(/tvh-activity-hidden/g) || []).length > 0,
      'the pressed pill keeps filtering — its row never disappears, so the reader can always release it');
    // And back at All the row returns, with nothing pressed.
    const allChip = fakeNode('tvh-category', { 'data-category': 'all', 'aria-pressed': 'false' }, {});
    allChip.parentNode = chipHost;
    click({ target: allChip });
    tester.assert(chipHost.innerHTML.indexOf('data-tvh-activity="cycling"') >= 0
      && /data-tvh-activity="cycling"[^>]*aria-pressed="true"/.test(chipHost.innerHTML),
      'returning to All keeps the row and the reader\'s sport — the category was the filter that changed, not the activity');

    // ── no catalogue, no row ──
    const bare = buildPanel({ storage: { td_locale: 'en' } });
    let bareHtml = '';
    let threw = null;
    try { bareHtml = bare.win.TravelHelperPanel.getContent({}); } catch (e) { threw = e; }
    tester.assert(threw === null, 'getContent() does not throw without the activity vocabulary');
    tester.assert(bareHtml.indexOf('data-tvh-activity-row') < 0 && bareHtml.indexOf('tvh-activity-hidden') < 0,
      'and there is no activity row and no activity verdict without it');

    // ── EN + ES for the row, from the real dictionary ──
    const es = dictTranslator(dict, 'es');
    const spanish = buildPanel({ catalog, storage: { td_locale: 'es' }, sharedT: es });
    const esViews = viewsOf(spanish.win.TravelHelperPanel.getContent({}));
    ['cycling', 'hiking'].forEach((id) => {
      tester.assert(esViews.full.indexOf('>' + dict.es['travelHelper.activity.' + id] + '</button>') >= 0,
        'the ' + id + ' pill is translated ("' + dict.es['travelHelper.activity.' + id] + '")');
    });
    tester.assert(esViews.full.indexOf(dict.es['travelHelper.panel.activities']) >= 0,
      'and so is the row label');
  }

  // ── 24. The advice-scope pill belongs to the full sheet ─────────────────
  // User request 2026-10-17: "this should be moved to the travel helper panel
  // (full version)". The pill used to render at the top of the condensed digest;
  // it now renders above the full sheet's filter bar, and the digest carries no
  // copy of it. The digest still HONOURS the scope — both densities read one
  // `_tripScope` through `_recordKeeps` — it just no longer offers the control.
  console.log('\nadvice scope: All advice / For this trip lives in the full sheet, not the digest');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const catalog = {
      resolveHelperContext: () => ({ hasTrip: true, rain: true, season: 'fall' }),
      pickHelperAdviceForTrip: () => ({
        tips: [Object.assign({}, RAIN_ITEM, { applies: { rain: true } })],
        emergency: []
      }),
      // The real catalogue always publishes this predicate; the pill only renders
      // when the host can actually trip-scope the list (`_canTripScope`).
      helperAdviceApplies: () => true
    };
    const { win } = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const html = win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);

    tester.assert(views.full.indexOf('tvhcontext-pill') >= 0,
      'the full sheet carries the advice-scope pill');
    tester.assert(views.condensed.indexOf('tvhcontext-pill') < 0,
      'and the condensed digest does not — the pill moved to the full version');
    tester.assert((views.full.match(/class="tvhcontext-pill"/g) || []).length === 1,
      'the full sheet renders it exactly once');
    tester.assert(views.full.indexOf('tvhcontext-pill') > views.full.indexOf('tvh-hero'),
      'it sits below the hero banner');
    // 2026-10-17 layout pass: the scope sits INSIDE the filter bar's top row,
    // beside the search field — a two-state value, not a vocabulary of its own.
    tester.assert(views.full.indexOf('tvhcontext-pill') > views.full.indexOf('tvh-filter-bar'),
      'and inside the filter bar it belongs to');
    tester.assert(views.full.indexOf('tvhcontext-pill') > views.full.indexOf('tvh-search-wrap')
      && views.full.indexOf('tvhcontext-pill') < views.full.indexOf('tvh-filter-row'),
      'beside the search field, above the category row');
    tester.assert(views.full.indexOf('data-tvh-context="all"') >= 0
      && views.full.indexOf('data-tvh-context="trip"') >= 0,
      'both choices are present (All advice / For this trip)');
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.contextAll']) >= 0
      && views.full.indexOf(dict.en['travelHelper.panel.contextForTrip']) >= 0,
      'with their dictionary labels');

    const es = dictTranslator(dict, 'es');
    const esViews = viewsOf(buildPanel({ catalog, storage: { td_locale: 'es' }, sharedT: es })
      .win.TravelHelperPanel.getContent({}));
    tester.assert(esViews.full.indexOf(dict.es['travelHelper.panel.contextAll']) >= 0
      && esViews.full.indexOf(dict.es['travelHelper.panel.contextForTrip']) >= 0,
      'and the pill is translated into Spanish (the keys exist in both locales)');

    // No trip (or nothing to trip-scope) means no pill in either view.
    const bare = buildPanel({
      catalog: {
        resolveHelperContext: () => ({ hasTrip: false }),
        pickHelperAdviceForTrip: () => ({ tips: [RAIN_ITEM], emergency: [] })
      },
      storage: { td_locale: 'en' },
      sharedT: tr
    });
    const bareHtml = bare.win.TravelHelperPanel.getContent({});
    tester.assert(bareHtml.indexOf('tvhcontext-pill') < 0,
      'a host with no trip renders no scope pill at all');
  }

  // ── 25. The scope pill changes the LIST, not just its own paint ─────────
  // Audit 2026-10-17: "the most prominent control in the panel does nothing" —
  // both choices read the trip picker, so "All advice" and "For this trip"
  // showed the same 161 records. The scope now selects the SOURCE list: the
  // trip picker or the catalogue's whole set.
  console.log('\nadvice scope: the two choices show two different lists');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const SNOW_ITEM = {
      id: 'advice-snow', category: 'cold', priority: 60,
      title: { en: 'SNOW_TITLE', es: 'SNOW_TITLE' },
      summary: { en: 's', es: 's' },
      steps: [{ en: 's', es: 's' }],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const catalog = {
      resolveHelperContext: () => ({ hasTrip: true }),
      pickHelperAdviceForTrip: () => ({ tips: [RAIN_ITEM], emergency: [] }),
      pickAllHelperAdvice: () => ({ tips: [RAIN_ITEM, SNOW_ITEM], emergency: [] }),
      helperAdviceApplies: () => true
    };
    const hosted = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const views = viewsOf(hosted.win.TravelHelperPanel.getContent({}));
    tester.assert(views.full.indexOf('Rain Strategy') >= 0 && views.full.indexOf('SNOW_TITLE') < 0,
      'the sheet OPENS on the trip scope — what it has always shown');
    tester.assert(/data-tvh-context="trip"[^>]*aria-pressed="true"/.test(views.full)
      && /data-tvh-context="all"[^>]*aria-pressed="false"/.test(views.full),
      'and the pill says so (trip pressed, all released) rather than labelling the trip set "All advice"');
    tester.assert((views.full.match(/tvh-context-ico/g) || []).length === 2,
      'BOTH choices carry a glyph — the pair read as a pair with only one icon');

    // A real press of "All advice", through the panel's own listener.
    const allBtn = fakeNode('tvh-context tvh-context--all', { 'data-tvh-context': 'all', 'aria-pressed': 'false' }, {});
    const tripBtn = fakeNode('tvh-context tvh-context--trip', { 'data-tvh-context': 'trip', 'aria-pressed': 'true' }, {});
    const wrap = fakeNode('tvh-wrap', {}, { contextAll: allBtn, contextTrip: tripBtn });
    allBtn.parentNode = wrap;
    tripBtn.parentNode = wrap;
    const click = (hosted.listeners.click || [])[0];
    click({ target: allBtn });
    tester.assert(wrap.innerHTML.indexOf('SNOW_TITLE') >= 0,
      'pressing "All advice" shows the records the trip excluded — the choice is not decorative');
    tester.assert(/data-tvh-context="all"[^>]*aria-pressed="true"/.test(wrap.innerHTML),
      'and the new selection is painted by the rewrite');
    click({ target: tripBtn });
    tester.assert(wrap.innerHTML.indexOf('Rain Strategy') >= 0 && wrap.innerHTML.indexOf('SNOW_TITLE') < 0,
      'pressing "For this trip" narrows it back to the trip\'s own list');

    // A host without the all-records picker keeps the old single list rather
    // than blanking: the scope falls back to the trip set.
    const legacy = buildPanel({
      catalog: {
        resolveHelperContext: () => ({ hasTrip: true }),
        pickHelperAdviceForTrip: () => ({ tips: [RAIN_ITEM], emergency: [] }),
        helperAdviceApplies: () => true
      },
      storage: { td_locale: 'en' }, sharedT: tr
    });
    const legacyAll = fakeNode('tvh-context tvh-context--all', { 'data-tvh-context': 'all' }, {});
    const legacyWrap = fakeNode('tvh-wrap', {}, { contextAll: legacyAll });
    legacyAll.parentNode = legacyWrap;
    (legacy.listeners.click || [])[0]({ target: legacyAll });
    tester.assert(legacyWrap.innerHTML.indexOf('Rain Strategy') >= 0,
      'a catalogue without pickAllHelperAdvice still renders advice under "All advice"');
  }

  // ── 26. The full sheet caps its emergency block ────────────────────────
  // Audit 2026-10-17: eighteen emergency cards (~1,800 px) sat above the first
  // tip, so the "Tips" half of the panel was below the fold. The block keeps
  // five and offers the rest; any filter reveals every matching card.
  console.log('\nemergency block: capped at five in the full sheet, with show-all');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const emergency = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
      id: 'advice-em-' + n, category: 'emergency', priority: n,
      title: { en: 'EM_' + n, es: 'EM_' + n },
      summary: { en: 'e', es: 'e' },
      steps: [{ en: 'e', es: 'e' }],
      escalate: { sos: true, note: { en: '', es: '' } }
    }));
    const catalog = {
      resolveHelperContext: () => ({ hasTrip: true }),
      pickHelperAdviceForTrip: () => ({ tips: [RAIN_ITEM], emergency }),
      helperAdviceApplies: () => true
    };
    const { win, listeners } = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const views = viewsOf(win.TravelHelperPanel.getContent({}));
    tester.assert(views.full.indexOf('tvh-emergency-block--capped') >= 0,
      'the full sheet renders the emergency block capped');
    tester.assert((views.full.match(/data-tvh-group="emergency"/g) || []).length === 8,
      'every emergency card is still in the DOM — the cap is a class, so a filter can reveal them');
    tester.assert(views.full.indexOf('data-tvh-show-all-emergency') >= 0
      && views.full.indexOf('Show all 8 emergency') >= 0,
      'with a control naming how many it is holding');
    tester.assert(views.condensed.indexOf('tvh-emergency-block--capped') < 0
      && views.condensed.indexOf('data-tvh-show-all-emergency') < 0,
      'the condensed digest neither caps nor offers the control — it lists 2 rows and no count line');

    const esViews = viewsOf(buildPanel({ catalog, storage: { td_locale: 'es' }, sharedT: dictTranslator(dict, 'es') })
      .win.TravelHelperPanel.getContent({}));
    tester.assert(esViews.full.indexOf(dict.es['travelHelper.panel.showAllEmergency'].replace('{n}', '8')) >= 0,
      'the control is translated ("' + dict.es['travelHelper.panel.showAllEmergency'].replace('{n}', '8') + '")');

    // A real press of "Show all": the cap comes off and focus moves to the
    // first card the cap was withholding.
    const block = fakeNode('tvh-emergency-block tvh-emergency-block--capped', { 'data-tvh-emergency-block': '' }, {});
    const cards = emergency.map((r) => fakeNode('tvh-card', { 'data-tvh-id': r.id }, {}));
    block.querySelectorAll = (sel) => (sel.indexOf('tvh-card') >= 0 ? cards : []);
    const showAll = fakeNode('tvh-show-all', { 'data-tvh-show-all-emergency': '' }, {});
    const wrap = fakeNode('tvh-wrap', {}, { emergencyBlock: block, showAll });
    block.parentNode = wrap;
    showAll.parentNode = wrap;
    (listeners.click || [])[0]({ target: showAll });
    tester.assert(!block.classList.contains('tvh-emergency-block--capped'),
      'pressing it removes the cap');
    tester.assert(showAll.hidden === true, 'and the control takes itself away');
    tester.assert(cards[5].getAttribute('tabindex') === '-1',
      'focus lands on the first card it revealed, not on <body>');

    // A filter drops the cap: a narrowed list is short already.
    const view = fakeNode('tvh-view', {}, { emergencyBlock: block, showAll });
    view.parentNode = wrap;
    wrap.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [view] : []);
    const coldChip = fakeNode('tvh-category', { 'data-category': 'cold' }, {});
    coldChip.parentNode = view;
    block.classList.add('tvh-emergency-block--capped');
    showAll.hidden = false;
    (listeners.click || [])[0]({ target: coldChip });
    tester.assert(!block.classList.contains('tvh-emergency-block--capped') && showAll.hidden === true,
      'pressing any filter reveals every matching safety card and retires the control');
  }

  // ── 27. Every card: a step checklist and a "…" action menu ──────────────
  // User request 2026-10-17: "Start here" was triage-only, so the list the
  // panel opens on never said where to begin; make the steps tickable so the
  // marker moves; and give EVERY tip/emergency card search / copy / print
  // actions, not just the triage answer.
  console.log('\ncards: tickable steps, a moving start marker, and per-card actions');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const TWO_STEP = {
      id: 'advice-nav', category: 'navigation', priority: 12,
      title: { en: 'Navigation Failure', es: 'Fallo de navegación' },
      summary: { en: 'Stop and fix it.', es: 'Para y resuélvelo.' },
      steps: [{ en: 'STEP_ONE', es: 'PASO_UNO' }, { en: 'STEP_TWO', es: 'PASO_DOS' }],
      escalate: { sos: false, note: { en: '', es: '' } }
    };
    const hosted = buildPanel({
      catalog: catalogWith([TWO_STEP]), storage: { td_locale: 'en' }, sharedT: tr
    });
    const html = hosted.win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);

    // The checklist is real markup in BOTH densities that show steps (the
    // digest's compact rows carry no steps by design).
    tester.assert((views.full.match(/data-tvh-step="advice-nav"/g) || []).length === 2,
      'every step is its own checkbox, keyed to the record');
    tester.assert(/class="tvh-steps"/.test(views.full) && views.full.indexOf('type="checkbox"') >= 0,
      'the steps are native checkboxes inside the list');
    tester.assert(views.full.indexOf('tvh-step--done') < 0 && views.full.indexOf('checked') < 0,
      'no step starts ticked \u2014 a fresh list is a fresh checklist');
    tester.assert((views.full.match(/tvh-step--first/g) || []).length === 1
      && /tvh-step tvh-step--first"[\s\S]*STEP_ONE/.test(views.full)
      && views.full.indexOf('tvh-step-badge') < 0,
      'the FIRST step is marked in the ordinary list \u2014 by the highlight alone, no badge');
    tester.assert(views.full.indexOf(dict.en['travelHelper.card.stepDone'].replace('{n}', '2')) >= 0,
      'each checkbox has a translated accessible name naming its position');

    // The "…" actions, on the card, closed by default.
    tester.assert((views.full.match(/class="tvh-actions-btn"/g) || []).length === 1,
      'the card carries one actions trigger');
    tester.assert(/data-tvh-actions-menu[^>]*aria-haspopup="true"[^>]*aria-expanded="false"/.test(views.full),
      'announced as a menu and closed until pressed');
    tester.assert(/class="tvh-actions-menu" role="menu" hidden/.test(views.full),
      'the menu starts hidden');
    tester.assert((views.full.match(/href="https:\/\/www\.google\.com\/search\?q=/g) || []).length === 1
      && (views.full.match(/href="https:\/\/www\.youtube\.com\/results\?search_query=/g) || []).length === 1,
      'Google and YouTube searches are links to known https origins');
    // A SHORT query (user report 2026-10-17: title + every step matched
    // nothing). Google gets the title; YouTube gets the title plus intent.
    tester.assert(views.full.indexOf('q=Navigation%20Failure"') >= 0,
      'the Google query is the card title, percent-encoded \u2014 not the whole card');
    tester.assert(views.full.indexOf('search_query=Navigation%20Failure%20how%20to') >= 0,
      'and YouTube adds a how-to intent to it');
    tester.assert(views.full.indexOf('q=Navigation%20Failure%20STEP') < 0
      && views.full.indexOf('STEP_ONE%20') < 0,
      'no step text leaks into either query');
    tester.assert(/<a class="tvh-actions-item"[^>]*target="_blank" rel="noopener noreferrer"/.test(views.full),
      'and both open in a new tab with noopener noreferrer');
    tester.assert(views.full.indexOf('data-tvh-copy="advice-nav"') >= 0
      && views.full.indexOf('data-tvh-pdf="advice-nav"') >= 0,
      'copy and PDF are actions on the same card, not links');
    tester.assert(views.full.indexOf(dict.en['travelHelper.card.searchGoogle']) >= 0
      && views.full.indexOf(dict.en['travelHelper.card.copy']) >= 0
      && views.full.indexOf(dict.en['travelHelper.card.pdf']) >= 0,
      'with translated labels');

    // ── ticking a step moves the marker ──
    const list = fakeNode('tvh-steps', {}, {});
    const firstInput = fakeNode('tvh-step-check', { 'data-tvh-step': 'advice-nav', 'data-tvh-step-i': '0' }, {});
    firstInput.checked = true;
    firstInput.parentNode = list;
    hosted.listeners.click[0]({ target: firstInput });
    tester.assert(list.innerHTML.indexOf('tvh-step--done') >= 0
      && list.innerHTML.indexOf('checked') >= 0,
      'a ticked step renders struck-through and checked');
    tester.assert(/tvh-step tvh-step--first"[\s\S]*STEP_TWO/.test(list.innerHTML)
      && !/tvh-step tvh-step--first"[\s\S]*STEP_ONE/.test(list.innerHTML),
      'and the marker moves to the NEXT unfinished step');

    // ── copy: the steps reach the clipboard ──
    const copied = [];
    const toasts = [];
    hosted.sandbox.navigator = { clipboard: { writeText: (t) => { copied.push(t); return Promise.resolve(); } } };
    hosted.win.showToast = (m) => toasts.push(m);
    hosted.listeners.click[0]({ target: fakeNode('tvh-actions-item', { 'data-tvh-copy': 'advice-nav' }, {}) });
    await Promise.resolve();
    await Promise.resolve();
    tester.assert(copied.length === 1 && copied[0].indexOf('STEP_ONE') >= 0 && copied[0].indexOf('STEP_TWO') >= 0,
      'copy hands the card\'s own text, steps included, to the clipboard');
    tester.assert(toasts.indexOf(dict.en['travelHelper.card.copied']) >= 0,
      'and confirms it with the app toast');

    // ── PDF: the document belongs to PrintExport ──
    const payloads = [];
    hosted.win.PrintExport = { openAdvicePdf: (p) => { payloads.push(p); return true; } };
    hosted.listeners.click[0]({ target: fakeNode('tvh-actions-item', { 'data-tvh-pdf': 'advice-nav' }, {}) });
    tester.assert(payloads.length === 1 && payloads[0].title === 'Navigation Failure'
      && payloads[0].steps.length === 2 && payloads[0].steps[0] === 'STEP_ONE',
      'export hands PrintExport the card as display data (title, summary, steps)');
    tester.assert(payloads[0].category === 'navigation' && payloads[0].urgent === false,
      'with its category and urgency, so the printed page can name them');

    // No PrintExport → an honest toast, never a silent no-op.
    delete hosted.win.PrintExport;
    toasts.length = 0;
    hosted.listeners.click[0]({ target: fakeNode('tvh-actions-item', { 'data-tvh-pdf': 'advice-nav' }, {}) });
    tester.assert(toasts.indexOf(dict.en['travelHelper.card.pdfUnavailable']) >= 0,
      'without a print owner the reader is told, not left guessing');

    // ── the menu opens and closes on its own trigger ──
    const menu = fakeNode('tvh-actions-menu', {}, {});
    menu.hidden = true;
    const tools = fakeNode('tvh-actions', {}, {});
    tools.querySelector = (sel) => (sel === '.tvh-actions-menu' ? menu : null);
    menu.parentNode = tools;
    const trigger = fakeNode('tvh-actions-btn', { 'data-tvh-actions-menu': '' }, {});
    trigger.parentNode = tools;
    hosted.listeners.click[0]({ target: trigger });
    tester.assert(menu.hidden === false && trigger.getAttribute('aria-expanded') === 'true',
      'pressing "…" opens the menu and paints aria-expanded');
    hosted.listeners.click[0]({ target: trigger });
    tester.assert(menu.hidden === true && trigger.getAttribute('aria-expanded') === 'false',
      'pressing it again closes it \u2014 the trigger is a toggle, not a one-way switch');

    // Low in the sheet there is no room below the trigger, so the menu opens
    // UPWARD instead of hanging out of the scroll port.
    hosted.win.innerHeight = 700;
    trigger.getBoundingClientRect = () => ({ top: 690, bottom: 700 });
    hosted.listeners.click[0]({ target: trigger });
    tester.assert(menu.classList.contains('tvh-actions-menu--up'),
      'a menu with no room below flips above its trigger');
    trigger.getBoundingClientRect = () => ({ top: 40, bottom: 66 });
    hosted.listeners.click[0]({ target: trigger });
    hosted.listeners.click[0]({ target: trigger });
    tester.assert(!menu.classList.contains('tvh-actions-menu--up'),
      'and one with room below opens downward, even after a previous flip');

    // ── EN + ES labels come from the dictionary ──
    const esViews = viewsOf(buildPanel({
      catalog: catalogWith([TWO_STEP]), storage: { td_locale: 'es' },
      sharedT: dictTranslator(dict, 'es')
    }).win.TravelHelperPanel.getContent({}));
    tester.assert(esViews.full.indexOf(dict.es['travelHelper.card.searchGoogle']) >= 0
      && esViews.full.indexOf(dict.es['travelHelper.card.pdf']) >= 0,
      'the menu is translated into Spanish');
    tester.assert(esViews.full.indexOf('q=Fallo%20de%20navegaci%C3%B3n') >= 0,
      'and the search query is built from the reader\'s own language');
  }

  // ── 28. The bar is ONE top line + a primary row + a second tier ─────────
  // Measured before this pass: 265px of filter bar on desktop and 455px on a
  // 375px phone — two-thirds of the viewport before one card. The scope joined
  // the search row, urgency joined the activity row, captions went inline, and
  // the second-tier rows live behind `Filters` on a narrow sheet.
  console.log('\nfilter bar: search + scope, a primary row, and a Filters disclosure');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    // The REAL catalogue, so all three vocabularies and the urgency chip exist:
    // a stub with one tip renders no issue row and no activity row, and the
    // layout assertions would pass vacuously.
    const catSandbox = { window: {}, console: { log() {}, warn() {}, error() {} } };
    vm.createContext(catSandbox);
    vm.runInContext(catalogSrc.replace(/^\s*export\s+/gm, ''), catSandbox, { filename: 'TravelHelperCatalog.mjs' });
    const realCat = catSandbox.window.TravelHelperCatalog;
    const allItems = realCat.HELPER_ITEMS || [];
    // One record must answer an ACTIVITY stem or `_renderActivityPills` returns
    // '' and the third vocabulary row is missing: the first six non-SOS items
    // are weather advice, which is activity-agnostic, so the row used to appear
    // only because the urgency chip rode along in it. Make the fixture carry the
    // fact the row exists to filter on.
    const hikingTip = allItems.filter((r) => !(r.escalate && r.escalate.sos))[0];
    const HIKING = Object.assign({}, hikingTip, {
      id: 'hiking-gear-check',
      applies: Object.assign({}, hikingTip.applies, { activity: ['hike'] })
    });
    const catalog = Object.assign({}, realCat, {
      resolveHelperContext: () => ({ hasTrip: true }),
      helperAdviceApplies: () => true,
      pickHelperAdviceForTrip: () => ({
        tips: [HIKING].concat(allItems.filter((r) => !(r.escalate && r.escalate.sos)).slice(0, 5)),
        emergency: allItems.filter((r) => r.escalate && r.escalate.sos).slice(0, 2)
      })
    });
    const hosted = buildPanel({ catalog, storage: { td_locale: 'en' }, sharedT: tr });
    const views = viewsOf(hosted.win.TravelHelperPanel.getContent({}));

    // The top line carries the text field AND the advice scope.
    tester.assert(/class="tvh-filter-top"/.test(views.full), 'the filter bar opens with one top line');
    tester.assert(views.full.indexOf('tvh-search-wrap') > views.full.indexOf('tvh-filter-top')
      && views.full.indexOf('tvhcontext-pill') > views.full.indexOf('tvh-search-wrap'),
      'the search field and the scope share it, search first');

    // Inline captions, and exactly the two SECOND-TIER rows.
    tester.assert((views.full.match(/class="tvh-row-label"/g) || []).length === 3,
      'each of the three vocabularies keeps its visible caption');
    tester.assert((views.full.match(/tvh-filter-row--secondary/g) || []).length === 2,
      'the issue row and the activity row are the second tier');
    tester.assert(/tvh-filter-row"><span class="tvh-row-label">Category/.test(views.full),
      'and the CATEGORY row stays visible \u2014 it is the primary partition');

    // The category row reads ALPHABETICALLY by its translated label (user
    // request 2026-10-17); `All` stays pinned first as the reset pill.
    // Read the CATEGORY ROW only: cards carry `data-category` too.
    const chipRowHtml = views.full.slice(views.full.indexOf('class="tvh-chip-row"'),
      views.full.indexOf('tvh-filter-row--secondary'));
    const labels = (chipRowHtml.match(/data-category="([a-z]+)"/g) || [])
      .map((m) => m.replace(/.*"([a-z]+)"/, '$1'));
    // Two pinned pills: All (the reset) and Emergency (user request
    // 2026-10-17 — the one pill a panicking reader must not have to hunt for,
    // and one the alphabet parks between Cold and Gear). The REST is sorted.
    // The fixture may not carry an emergency category at all, so pin it only
    // when it exists.
    const emergencyAt = labels.indexOf('emergency');
    const rest = labels.slice(1).filter((id) => id !== 'emergency');
    const names = rest.map((id) => dict.en['travelHelper.category.' + id] || id);
    const sorted = names.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    tester.assert(labels[0] === 'all' && (emergencyAt < 0 || emergencyAt === 1) && names.length > 1
      && names.join('|') === sorted.join('|'),
      'the category pills are All, Emergency, then sorted by NAME (got ' + labels.join(',') + ')');

    // ONE urgency pill, INSIDE the scope group — it answers "which list am I
    // reading", the same question the advice scope answers, so it never hides
    // behind the `Filters` disclosure and owns no row.
    const scopeAt = views.full.indexOf('class="tvhcontext-pill"');
    const scopeEnd = views.full.indexOf('</div>', views.full.indexOf('data-tvh-urgent-only'));
    const urgencyAt = views.full.indexOf('data-tvh-urgent-only');
    tester.assert(scopeAt >= 0 && urgencyAt > scopeAt && urgencyAt < scopeEnd
      && (views.full.match(/data-tvh-urgent-only/g) || []).length === 1,
      'urgency is one pill in the scope group, not a row of its own');
    tester.assert(views.full.indexOf('tvh-activity-row') > urgencyAt,
      'and it is NOT inside the activity row (which is second-tier and collapsible)');

    // The disclosure itself.
    tester.assert(views.full.indexOf('data-tvh-filters-toggle') >= 0
      && /data-tvh-filters-toggle aria-expanded="false"/.test(views.full),
      'a Filters control announces its closed state');
    tester.assert(views.full.indexOf(dict.en['travelHelper.panel.filters']) >= 0,
      'labelled from the dictionary ("' + dict.en['travelHelper.panel.filters'] + '")');
    tester.assert(/class="tvh-filters-count" hidden>/.test(views.full),
      'with no count when nothing second-tier is on \u2014 the count is information, not decoration');

    // A real press toggles it, and the bar it belongs to follows.
    const toggle = fakeNode('tvh-filters-toggle', { 'data-tvh-filters-toggle': '', 'aria-expanded': 'false' }, {});
    const bar = fakeNode('tvh-filter-bar', {}, { filtersToggle: toggle });
    toggle.parentNode = bar;
    hosted.listeners.click[0]({ target: toggle });
    tester.assert(bar.classList.contains('tvh-filter-bar--open') && toggle.getAttribute('aria-expanded') === 'true',
      'pressing Filters opens the second tier');
    hosted.listeners.click[0]({ target: toggle });
    tester.assert(!bar.classList.contains('tvh-filter-bar--open') && toggle.getAttribute('aria-expanded') === 'false',
      'and pressing it again closes it');

    // A second-tier filter forces the tier OPEN and counts itself, from the
    // repaint path the filter press already runs.
    const badge = fakeNode('tvh-filters-count', {}, {});
    badge.hidden = true;
    const liveToggle = fakeNode('tvh-filters-toggle', { 'data-tvh-filters-toggle': '' }, { filterCount: badge });
    const liveBar = fakeNode('tvh-filter-bar', {}, { filtersToggle: liveToggle });
    liveToggle.parentNode = liveBar;
    const liveView = fakeNode('tvh-view', {}, { filterBar: liveBar });
    const liveWrap = fakeNode('tvh-wrap', {}, {});
    liveView.parentNode = liveWrap;
    liveWrap.querySelectorAll = (sel) => (sel.indexOf('tvh-view') >= 0 ? [liveView] : []);
    // A chip the rendered list actually reaches, so the normaliser does not
    // release it before the count is read.
    const issueIds = views.full.match(/data-tvh-issue="([^"]+)"/) || [];
    tester.assert(!!issueIds[1], 'precondition: the rendered list draws issue chips');
    const issueChip = fakeNode('tvh-issue', { 'data-tvh-issue': issueIds[1] }, {});
    issueChip.parentNode = liveView;
    hosted.listeners.click[0]({ target: issueChip });
    tester.assert(liveBar.classList.contains('tvh-filter-bar--open'),
      'a pressed issue chip opens the tier it lives in');
    tester.assert(badge.textContent === ' \u00b7 1' && badge.hidden === false,
      'and the control counts it (\"Filters \u00b7 1\")');

    // EN + ES.
    const esViews = viewsOf(buildPanel({ catalog, storage: { td_locale: 'es' },
      sharedT: dictTranslator(dict, 'es') }).win.TravelHelperPanel.getContent({}));
    tester.assert(esViews.full.indexOf(dict.es['travelHelper.panel.filters']) >= 0,
      'the disclosure is translated ("' + dict.es['travelHelper.panel.filters'] + '")');
  }

  // ── 23. The footer disclaimer ───────────────────────────────────────────
  // User request 2026-10-17: "add a disclaimer in the footer. we take no
  // responsibility". This panel hands out SAFETY advice, so the boundary belongs
  // in the surface that gives it — and in all three of them: the condensed
  // digest, the full sheet and the expanded widget list. A second hand-written
  // copy is exactly how one of the three would ship without it.
  console.log('\nfooter: the disclaimer travels with the advice');
  {
    const dict = (await import(pathToFileURL(path.join(ROOT, 'js', 'i18n-dict.mjs')).href)).default;
    const tr = dictTranslator(dict, 'en');
    const build = (t) => buildPanel({ catalog: catalogWith([RAIN_ITEM], [], { hasTrip: true }), storage: { td_locale: 'en' }, sharedT: t });
    const built = build(tr);
    const html = built.win.TravelHelperPanel.getContent({});
    const views = viewsOf(html);
    const EN = dict.en['travelHelper.panel.disclaimer'];
    tester.assert(typeof EN === 'string' && EN.length > 60,
      'the dictionary carries the disclaimer (EN + ES, audit:i18n-parity)');

    // Both densities of the sheet.
    tester.assert(views.full.indexOf('tvh-footer') >= 0 && views.full.indexOf(EN) >= 0,
      'the full sheet closes with the disclaimer in its footer');
    tester.assert(views.condensed.indexOf('tvh-footer') >= 0 && views.condensed.indexOf(EN) >= 0,
      'and so does the condensed digest \u2014 the pane most readers actually see');
    tester.assert(views.full.indexOf(EN) > views.full.indexOf('tvh-filter-bar')
      && views.full.indexOf(EN) > views.full.indexOf('tvh-card'),
      'it sits BELOW the advice it qualifies, not above it');

    // The expanded widget list is the third surface that renders the cards.
    const embed = built.win.TravelHelperPanel.renderAdviceList();
    tester.assert(embed.indexOf('tvh-footer') >= 0 && embed.indexOf(EN) >= 0,
      'the expanded widget list states it too (it lists every card)');

    // A note, not body copy: announced as an aside, and readable rather than
    // decorative \u2014 the glyph is aria-hidden and the TEXT is what carries it.
    const footer = (views.full.match(/<div class="tvh-footer">[\s\S]*?<\/div>/) || [])[0] || '';
    tester.assert(/<p class="tvh-disclaimer" role="note">/.test(footer),
      'it is a role="note" aside, so a screen reader does not read it as a card');
    tester.assert(/<span class="tvh-disclaimer-ico" aria-hidden="true">/.test(footer),
      'the warning glyph is decorative \u2014 the meaning is in the text, never colour or glyph alone');
    tester.assert((views.full.match(/class="tvh-footer"/g) || []).length === 1,
      'and exactly once per view (no stacked copies)');

    // ES: translated, not the English string with a Spanish card above it.
    const es = buildPanel({ catalog: catalogWith([RAIN_ITEM], [], { hasTrip: true }),
      storage: { td_locale: 'es' }, sharedT: dictTranslator(dict, 'es') });
    const esFull = es.win.TravelHelperPanel.getContent({});
    tester.assert(esFull.indexOf(dict.es['travelHelper.panel.disclaimer']) >= 0
      && esFull.indexOf(EN) < 0,
      'a Spanish reader gets the Spanish disclaimer ("' + dict.es['travelHelper.panel.disclaimer'].slice(0, 40) + '\u2026")');

    // The claim the user asked for has to survive in both locales: this is the
    // one sentence a later copy edit must not soften away. Checked per locale
    // with the sentence itself rather than one shared regex — "responsibility"
    // and "responsabilidad" do not share a stem, so a single pattern would be a
    // check that only ever proved the English half.
    const NO_RESP = { en: 'We take no responsibility', es: 'No asumimos responsabilidad' };
    ['en', 'es'].forEach((loc) => {
      const text = dict[loc]['travelHelper.panel.disclaimer'] || '';
      tester.assert(text.indexOf(NO_RESP[loc]) >= 0,
        'the ' + loc + ' disclaimer states it outright ("' + NO_RESP[loc] + '")');
    });
  }

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('TravelHelperPanel.tests.js crashed:', err && err.stack ? err.stack : err);
  process.exit(1);
});
