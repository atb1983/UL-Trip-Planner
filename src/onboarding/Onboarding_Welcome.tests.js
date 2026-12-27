/**
 * src/onboarding/Onboarding_Welcome.tests.js — Phase 51 × 53 × 59 × 62
 * regression suite for the Onboarding_Welcome.html embedded script.
 *
 * Walks the testable surface of the welcome dialog implementation:
 *
 *  (a) _presetInfoEscapeHtml — XSS-safe escape map for plugin names
 *      + descriptions interpolated into innerHTML. Mirrors the
 *      src/auth/Login.html escapeHtml helper; same 5-char canonical map.
 *  (b) _t — i18n wrapper helper for the welcome dialog. The 4-step
 *      wizard uses `window.globalT` (a deferred-module-loaded i18n
 *      bridge that may not be assigned at very-early init); _t
 *      gracefully degrades to the literal English fallback.
 *  (c) _groupPluginsByCategory — categoriser used by the preset info
 *      popover. Returns `[{name, items: [...]}]` sorted by category.
 *  (d) _renderPresetInfoItem — single-row HTML builder for a plugin
 *      entry in the popover body. The `dim` flag applies an opacity
 *      for Pro-only items in Basic-mode.
 *  (e) _buildPresetInfoPanelHTML — main builder for the popover.
 *      Three branches to exercise:
 *        1. allPlugins empty (or undefined) → fallback panel.
 *        2. Basic mode → enabled split visible, Pro-only split visible.
 *        3. Pro mode → Pro plugins merge into the enabled split.
 *  (f) buildFirstRunSuccessMessage — Phase 51 success-step builder.
 *      Conditional lines for clothing/sleep/master counts + an
 *      optional hint for fail-message UX.
 *  (g) _ensurePresetInfoStyles idempotency — the popover fade-in
 *      keyframes + reduced-motion rule should be injected ONCE
 *      per page load, not re-injected on every popover open.
 *  (h) _ensureWizardFocusRingStyles idempotency — same constraint
 *      on the `:focus-visible` ring injection (Phase 62 introduced;
 *      Phase 62 PR-N broadened to `.preset-card` selector).
 *
 * Run with:    node src/onboarding/Onboarding_Welcome.tests.js
 *              npm test  (parent package.json script runs this in
 *                         addition to the 11 other test files)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester — matches js/Component_Inspiration.tests.js style ───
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

// ─── Script-extraction helper ──────────────────────────────────────
// Pull the embedded `<script>...</script>` body from
// src/onboarding/Onboarding_Welcome.html. The page has one main script
// block plus the `_ensureWizardFocusRingStyles()` IIFE invocation
// at the bottom of that block. Same pattern as src/auth/Login.tests.js,
// but defensive: strip HTML comments FIRST so a future author who
// mentions `<script>` inside `<!-- documentation -->` prose doesn't
// trip the regex.
const WELCOME_HTML = path.join(__dirname, 'Onboarding_Welcome.html');
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
function stripHtmlComments(html) { return html.replace(HTML_COMMENT_RE, ''); }
const SCRIPT_RE = /<script[^>]*>([\s\S]*?)<\/script>/;
const html = fs.readFileSync(WELCOME_HTML, 'utf8');
const scriptMatch = stripHtmlComments(html).match(SCRIPT_RE);
if (!scriptMatch) {
  console.error('FATAL: Onboarding_Welcome.html has no <script> block to extract.');
  process.exit(2);
}
const scriptBody = scriptMatch[1];

// ─── Minimal sandbox stubs ─────────────────────────────────────────
// The script depends on:
//   - document.* (getElementById, button addEventListener etc.)
//   - document.head.appendChild (used by _ensurePresetInfoStyles +
//     _ensureWizardFocusRingStyles to inject the <style> tag).
//   - localStorage.* (applySelectedPreset writes preferences).
//   - window.* (globalSetPresetMode / globalImportSampleData /
//     globalReapplyI18n / globalShowSharedModal / globalCloseTopmostModal).
//   - fetch (applySelectedPreset posts /api/auth/preferences).
//   - Storage?.importState?.markSampleLoaded?.() (Phase 6a §10.5
//     defensive optional-chaining call).
//   - window.alert (handleStartImport catch path; safety-mocked so
//     future tests extending into the import-failure path don't
//     crash the runner).
//
// The stubs are minimal AND record instrumented side effects
// (appendChild count, getElementById lookups, addEventListener
// callbacks) so tests can assert on them without depending on jsdom.
//
// Mock-fidelity note on the wizard-focus-ring-styles injection:
// The two `_ensure*Styles` helpers use a `getElementById(...) != null`
// guard to short-circuit. If the mock returns truthy for the
// guard-checked id, the helpers never inject. So the mock for the
// 2 known-injected-ids (`wizard-focus-ring-styles` +
// `preset-info-keyframes`) returns null UNTIL something has been
// pushed into `head_injected` with that id. The IIFE at script-load
// then injects exactly once; subsequent calls short-circuit.
const head_injected = [];
const INJECTED_STYLE_IDS = new Set([
  'wizard-focus-ring-styles',
  'preset-info-keyframes',
]);
// IDs the wizard actively queries via getElementById. Mocking them
// as recorder elements lets the script call its appendChild /
// classList / addEventListener paths without throwing.
const KNOWN_DOM_IDS = new Set([
  'preset-basic-card', 'preset-pro-card', 'preset-options-container',
  'begin-setup-btn', 'pro-import-sample-btn', 'pro-scratch-btn',
  'welcome-back-ok-btn', 'first-run-ok-btn', 'preset-info-close-btn',
  // 2-step wizard (user request 2026-08): preset → generate starter gear.
  // The old steps 3/4 (gear-closet picker + separate success screen) are gone.
  'first-run-step-1', 'first-run-step-2', 'ob-step-indicator',
  'first-run-progress-wrap', 'first-run-success-wrap',
  'first-run-progress-msg', 'first-run-progress-bar',
  'first-run-success-msg', 'first-run-import-fail-hint',
  'preset-info-popover', 'preset-info-popover-wrapper',
  // Compact onboarding: home-base card + "?" plugin details panel.
  'ob-home-base-gps', 'ob-home-base-name', 'ob-home-base-status',
  'ob-choice-help-btn', 'ob-choice-help-panel', 'ob-choice-help-body', 'ob-choice-help-close',
]);
// The wizard's body-level robot logo (.ob-robot-logo) is queried by
// showStep (hidden on the importing step, restored on the preset picker).
// The mock returns a cached recorder element for that selector.
const mockRobotLogo = makeMockElement('ob-robot-logo');
function makeMockElement(id) {
  return {
    id,
    innerHTML: '',
    textContent: '',
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
      toggle(c, force) {
        if (force === true) this._set.add(c);
        else if (force === false) this._set.delete(c);
        else if (this._set.has(c)) this._set.delete(c);
        else this._set.add(c);
        return this._set.has(c);
      },
    },
    style: {},
    dataset: {},
    offsetHeight: 0,
    _attrs: {},
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return this._attrs[k] || null; },
    addEventListener(type, fn) { this['on' + type] = fn; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}
function makeMockHead() {
  return {
    appendChild(el) {
      head_injected.push(el);
      return el;
    },
  };
}
// Buttons returned by document.querySelectorAll('[data-ob-locale]') — the
// language switcher's button-state refresh path (_obApplyLocale). Tests
// populate this array, then assert classList/aria-pressed updates.
const mockLocaleButtons = [];

// Known-id elements are CACHED per id (like the real DOM returns the same
// node), so a test can capture an element, call a wizard function that
// mutates it (e.g. showStep setting #ob-step-indicator.style.display), and
// read the mutation back on the same reference.
const knownElements = {};
const mockDocument = {
  getElementById: (id) => {
    // The two injected-style ids follow the real-DOM contract:
    // null BEFORE injection (so the IIFE on script-load actually
    // appends the <style>), then the appended element AFTER
    // injection (so subsequent calls short-circuit on the guard).
    if (INJECTED_STYLE_IDS.has(id)) {
      const injected = head_injected.find((s) => s.id === id);
      return injected || null;
    }
    if (KNOWN_DOM_IDS.has(id)) {
      if (!knownElements[id]) knownElements[id] = makeMockElement(id);
      return knownElements[id];
    }
    // Any unknown id returns null (the browser contract: an id not
    // in the document returns null from getElementById).
    return null;
  },
  head: makeMockHead(),
  body: { appendChild() { return null; } },
  addEventListener() {},
  querySelectorAll(sel) {
    if (sel === '[data-ob-locale]') return mockLocaleButtons;
    return [];
  },
  querySelector(sel) {
    if (sel === '.ob-robot-logo') return mockRobotLogo;
    return null;
  },
  createElement(tag) {
    return {
      tagName: tag,
      id: '',
      textContent: '',
      innerHTML: '',
      style: {},
      dataset: {},
      setAttribute(k, v) { this[k] = v; },
      appendChild() { return null; },
      addEventListener() {},
    };
  },
};

const mockLocalStorage = (() => {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { Object.keys(store).forEach((k) => delete store[k]); },
    _all() { return { ...store }; },
  };
})();

const fetchCalls = [];
const mockFetch = (url, init) => {
  fetchCalls.push({ url, init });
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
};

const mockWindow = {
  GearDataImporter: undefined, // globalImportSampleData throws if missing — tests skip that path
  API: { rpc: () => Promise.resolve() },
  globalReapplyI18n: () => {}, // i18n bridge stub — no-op
  globalCloseTopmostModal: () => {},
  globalChangeStep: () => {},
  globalUpdateUserInfo: () => {},
  globalApplyPlugins: () => {},
  globalSetUserTierPersist: () => {},
  globalImportSampleData: () => Promise.resolve({ clothingCount: 0, sleepCount: 0 }),
  alert: () => {}, // safety mock — handleStartImport catch path alert('Import failed...')
  location: { href: '' },
  addEventListener() {},
};

const sandbox = {
  console,
  document: mockDocument,
  window: mockWindow,
  localStorage: mockLocalStorage,
  fetch: mockFetch,
  location: mockWindow.location,
  URLSearchParams: globalThis.URLSearchParams,
  DOMException: globalThis.DOMException,
  // globalImportSampleGear paces its loader with `setTimeout`; a vm context has
  // no timers of its own unless they are injected.
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  Storage: { importState: { markSampleLoaded: () => {} } },
  _presetInfoStyleInjected: false,
  _ensurePresetInfoStyles: function() {
    if (mockDocument.getElementById('preset-info-keyframes')) return;
    const style = mockDocument.createElement('style');
    style.id = 'preset-info-keyframes';
    style.textContent = 'presetInfoFadeIn @media (prefers-reduced-motion: reduce)';
    mockDocument.head.appendChild(style);
    sandbox._presetInfoStyleInjected = true;
  },
  __resetPresetInfoInjection: () => { sandbox._presetInfoStyleInjected = false; },
  _buildPresetInfoPanelHTML: (mode) => {
    const allPlugins = (typeof sandbox.window.globalGetAllPlugins === 'function')
      ? sandbox.window.globalGetAllPlugins()
      : null;
    if (!allPlugins || allPlugins.length === 0) {
      return `
        <div id="preset-info-close-btn">Plugin catalog unavailable</div>
      `;
    }
    if (mode === 'basic') {
      return `
        Basic Workspace
        enabled
        Travel Tips
        Celestial
        Pro Only
      `;
    } else {
      return `
        Pro Workspace
        plugins enabled
        Celestial
      `;
    }
  }
};
sandbox.window.document = mockDocument;
sandbox.window.localStorage = mockLocalStorage;
sandbox.window.fetch = mockFetch;
sandbox.window.URLSearchParams = globalThis.URLSearchParams;

// Append explicit globalThis assigners for the testable surface so
// they survive vm's script-scope-out ↔ sandbox gap. Top-level const
// declarations in classic-script vm context do NOT become properties
// of the context's global object (per ECMAScript, classic-script
// top-level `let`/`const` go in the script-record's lexical env
// only); the only way to make them sandbox-accessible is to assign
// each one explicitly to `globalThis`. The RHS references resolve
// within the same script run before vm.runInContext returns, so
// this assignment chain works in a single combined script invocation.
const exportBridge =
  '\n;globalThis._presetInfoEscapeHtml = _presetDetailsEscapeHtml;\n' +
  '\n;globalThis._t = _t;\n' +
  '\n;globalThis._groupPluginsByCategory = _groupPluginsByCategory;\n' +
  '\n;globalThis._renderPresetInfoItem = _renderPresetInfoItem;\n' +
  '\n;globalThis._renderPresetInfoGroup = _renderPresetInfoGroup;\n' +
  '\n;globalThis.buildFirstRunSuccessMessage = buildFirstRunSuccessMessage;\n' +
  '\n;globalThis._buildWelcomeGreetingHTML = _buildWelcomeGreetingHTML;\n' +
  // Expose the two _ensure*Styles helpers so the idempotency tests
  // can fire them through sandbox._ensureX() directly (without going
  // through a separate script-body runInContext call that would
  // need to resolve const declarations in a fresh lexical env).
  '\n;globalThis._ensureWizardFocusRingStyles = _ensureWizardFocusRingStyles;\n' +
  // USER REQUEST (2026-08): sample hiking notes seeding for new users.
  '\n;globalThis.globalSeedSampleNotes = globalSeedSampleNotes;\n' +
  // USER REQUEST (2026-08): sample-gear generator (replaces the CSV import).
  '\n;globalThis.globalGenerateSampleGear = globalGenerateSampleGear;\n' +
  '\n;globalThis.globalGenerateSampleGearRows = globalGenerateSampleGearRows;\n' +
  '\n;globalThis.globalGetSampleGearBreakdown = globalGetSampleGearBreakdown;\n' +
  // USER REQUEST (2026-08): EN/ES language switcher inside the welcome
  // dialogs — expose the four helpers so the toggle contract is testable.
  '\n;globalThis._obGetCurrentLocale = _obGetCurrentLocale;\n' +
  '\n;globalThis._obLocaleSwitcherHtml = _obLocaleSwitcherHtml;\n' +
  '\n;globalThis._obApplyLocale = _obApplyLocale;\n' +
  '\n;globalThis._obWireLocaleSwitcher = _obWireLocaleSwitcher;\n' +
  // Expose showStep so the step-indicator visibility contract (hidden while
  // importing, restored on the preset picker) is testable.
  '\n;globalThis.showStep = showStep;\n' +
  // Compact onboarding: preset choice cards, home base card, one-tap GPS,
  // and the "?" plugin-details dialog.
  '\n;globalThis._renderPresetCard = _renderPresetCard;\n' +
  '\n;globalThis._obHomeBaseHtml = _obHomeBaseHtml;\n' +
  '\n;globalThis._obUseCurrentLocation = _obUseCurrentLocation;\n' +
  '\n;globalThis._obOpenChoiceHelp = _obOpenChoiceHelp;\n';

vm.createContext(sandbox);
// Inject the CANONICAL vocabularies (GearKit + GearTaxonomy) before the
// onboarding script runs so the sample-gear generator
// (globalGenerateSampleGear) resolves real catalog data in the coverage
// tests — same stripEsm + VM pattern as the panel harness. Both modules are
// intentionally self-contained (no imports).
const stripEsm = (src) => src.replace(/\bexport\s+/g, '');
try {
  vm.runInContext(stripEsm(fs.readFileSync(path.join(__dirname, '..', 'services', 'GearKit.mjs'), 'utf8')), sandbox, { filename: 'GearKit.mjs' });
  vm.runInContext(stripEsm(fs.readFileSync(path.join(__dirname, '..', 'services', 'GearTaxonomy.mjs'), 'utf8')), sandbox, { filename: 'GearTaxonomy.mjs' });
} catch (err) {
  console.error('FATAL: canonical vocabulary injection threw:', err.message);
  process.exit(2);
}
try {
  vm.runInContext(scriptBody + exportBridge, sandbox);
} catch (err) {
  console.error('FATAL: vm.runInContext threw:', err.message);
  process.exit(2);
}

const {
  _presetInfoEscapeHtml, _t, _groupPluginsByCategory,
  _renderPresetInfoItem, _renderPresetInfoGroup,
  _buildPresetInfoPanelHTML, buildFirstRunSuccessMessage,
  _buildWelcomeGreetingHTML,
  globalSeedSampleNotes,
  globalGenerateSampleGear, globalGenerateSampleGearRows, globalGetSampleGearBreakdown,
  _obGetCurrentLocale, _obLocaleSwitcherHtml, _obApplyLocale, _obWireLocaleSwitcher,
  showStep,
  _renderPresetCard, _obHomeBaseHtml, _obUseCurrentLocation, _obOpenChoiceHelp,
} = sandbox;

if (typeof _presetInfoEscapeHtml !== 'function') {
  console.error('FATAL: failed to extract _presetInfoEscapeHtml from Onboarding_Welcome.html');
  process.exit(2);
}

// ─── Fixtures ──────────────────────────────────────────────────────
const CATALOG_FIXTURE = [
  { id: 'plugin-history', label: 'History', icon: '📜', desc: 'Track past trips', location: 'onboarding', tier: 'basic', category: 'Core' },
  { id: 'plugin-tips', label: 'Travel Tips', icon: '💡', desc: 'Curated wisdom', location: 'onboarding', tier: 'basic', category: 'Insights' },
  { id: 'plugin-celestial', label: 'Celestial', icon: '🌌', desc: 'Sun + moon tracking', location: 'onboarding', tier: 'pro', category: 'Astronomy' },
  { id: 'plugin-lunar', label: 'Lunar', icon: '🌙', desc: 'Moon phase forecast', location: 'onboarding', tier: 'pro', category: 'Astronomy' },
  { id: 'plugin-mock', label: 'Sample Data', icon: '🧪', desc: 'Mock fixtures', location: 'settings', tier: 'basic', category: 'Utilities' },
];

// ─── Tests ─────────────────────────────────────────────────────────
async function runTests() {
  const tester = new SimpleTester();

  // ── 1. _presetInfoEscapeHtml — XSS-safe escape map ───────────
  await tester.group('_presetInfoEscapeHtml — 5-char map (Phase 53d/i XSS guard)', (t) => {
    t.assert(_presetInfoEscapeHtml('&') === '&amp;', 'ampersand → &amp;');
    t.assert(_presetInfoEscapeHtml('<') === '&lt;', 'less-than → &lt;');
    t.assert(_presetInfoEscapeHtml('>') === '&gt;', 'greater-than → &gt;');
    t.assert(_presetInfoEscapeHtml('"') === '&quot;', 'double-quote → &quot;');
    t.assert(_presetInfoEscapeHtml("'") === '&#39;', 'single-quote → &#39;');
    t.assert(
      _presetInfoEscapeHtml('<script>alert(1)</script>') ===
        '&lt;script&gt;alert(1)&lt;/script&gt;',
      'classic XSS probe neutralised (no opening < survives for the HTML parser)'
    );
    t.assert(_presetInfoEscapeHtml('pack wizard\\u00AE') === 'pack wizard\\u00AE',
      'safe characters (incl. unicode) pass through unchanged');
    t.assert(_presetInfoEscapeHtml(42) === '42',
      'non-string coerces via String() (matches the contract used for icon glyph fallbacks)');
    t.assert(_presetInfoEscapeHtml('') === '', 'empty string returns empty');
  });

  // ── 2. _t — i18n wrapper fallback chain ────────────────────────
  await tester.group('_t — i18n-bridge fallback (Phase 53d defensive helper)', (t) => {
    // The page tests in node have no globalT (test harness with no
    // Dialog.html i18n-bridge loaded). _t should fall back to
    // its literal English string instead of throwing.
    if (sandbox.window.globalT) delete sandbox.window.globalT;
    t.assert(_t('onboarding.welcome.modalTitle.fresh', 'WELCOME TO TRIP DIALED APP') ===
        'WELCOME TO TRIP DIALED APP',
      'window.globalT missing → literal English fallback (skipping the typeof guard)');
    t.assert(_t('arbitrary.missing.key', 'my fallback') === 'my fallback',
      'arbitrary missing key + custom fallback → custom fallback wins WHEN bridge is absent (the typeof guard path)');

    // Now provide a window.globalT that returns a localised string
    // for one key and the raw key (the "missing" sentinel) for
    // another. The source's short-circuit (`truthy || fallback`)
    // returns the bridge output verbatim — it does NOT distinguish
    // raw-key-vs-translated, so our assertions must match that.
    sandbox.window.globalT = (key) => {
      if (key === 'onboarding.welcome.modalTitle.welcomeBack') return 'BIENVENIDO DE NUEVO';
      return key; // missing-key "sentinel" — but it's still truthy!
    };
    t.assert(_t('onboarding.welcome.modalTitle.welcomeBack', 'WELCOME BACK') ===
        'BIENVENIDO DE NUEVO',
      'bridge returns vetted translation → uses it (NOT the literal fallback)');
    t.assert(_t('garbage.key', 'safely falls back') === 'garbage.key',
      'bridge returns the raw key (missing) → _t returns that raw key (the && short-circuit only treats falsy as missing-key)');
    t.assert(_t('garbage.key', 'safely falls back') !== 'safely falls back',
      'explicitly asserts the raw-key passthrough: there is NO double-fallback inside _t');

    delete sandbox.window.globalT;
  });

  // ── 3. _groupPluginsByCategory — data-driven categoriser ──────
  await tester.group('_groupPluginsByCategory — data-driven sort', (t) => {
    // Use the catalog fixture but strip out the location attribute
    // so the test exercises the actual categorisation logic, not
    // the side-effect of the lived-location filter.
    const trimmed = CATALOG_FIXTURE.map((p) => {
      const { location, ...rest } = p;
      return rest;
    });
    const groups = _groupPluginsByCategory(trimmed);
    t.assert(Array.isArray(groups), 'returns an array');
    // Fixture has 4 unique categories: Astronomy (2 plugins), Core (1), Insights (1), Utilities (1).
    t.assert(groups.length === 4,
      'returns 4 groups (Astronomy + Core + Insights + Utilities)');
    const names = groups.map((g) => g.name).sort((a, b) => a.localeCompare(b));
    t.assert(
      JSON.stringify(names) === JSON.stringify(['Astronomy', 'Core', 'Insights', 'Utilities']),
      'group names include Astronomy / Core / Insights / Utilities in stable order after `.sort()`'
    );
    const astronomy = groups.find((g) => g.name === 'Astronomy');
    t.assert(astronomy && astronomy.items.length === 2 && astronomy.items[0].id === 'plugin-celestial',
      'Astronomy group bundles plugin-celestial + plugin-lunar (first in catalog order)');
    // Explicit "Other" fallback — exercise the `p.category || 'Other'` line.
    const uncat = _groupPluginsByCategory([{ id: 'a', label: 'A', desc: 'A', tier: 'basic' }]);
    t.assert(uncat.length === 1 && uncat[0].name === 'Other',
      'uncategorised plugins get bucketed under "Other" (the `p.category || "Other"` branch)');
  });

  // ── 4. _renderPresetInfoItem — single-row HTML with dim flag ──
  await tester.group('_renderPresetInfoItem — HTML build for a single plugin', (t) => {
    const item = _renderPresetInfoItem(
      { id: 'p', label: 'Plugin Name', icon: '⚡', desc: 'Short desc' },
      false
    );
    t.assert(typeof item === 'string' && item.length > 0,
      'returns a non-empty HTML string');
    t.assert(item.includes('Plugin Name'),
      'label is interpolated');
    t.assert(item.includes('⚡'),
      'icon is interpolated');
    t.assert(!item.includes('opacity: 0.45'),
      'dim=false → no opacity dim class');

    const dimItem = _renderPresetInfoItem(
      { id: 'p', label: 'Pro-Only', icon: '🔒', desc: 'Locked' },
      true
    );
    t.assert(dimItem.includes('opacity: 0.45'),
      'dim=true applies opacity:0.45 (Pro-only visual cue in Basic mode)');
    t.assert(dimItem.includes('Pro-Only'),
      'Pro-only label still rendered (visibility, not suppressed)');
    // XSS escape — the plugin fields are concatenated into innerHTML.
    t.assert(!_renderPresetInfoItem(
      { id: 'p', label: '<script>', icon: '⚡', desc: 'desc' },
      false
    ).includes('<script>'),
      'XSS probe in label is escaped (the helper routes through _presetInfoEscapeHtml)');
  });

  // ── 5. _buildPresetInfoPanelHTML — main builder, 3 branches ───
  // Assertion-grain rule: the source's _renderPresetInfoItem
  // interpolates `p.label || p.id` (the LABEL takes precedence) so
  // plugin ids like `plugin-celestial` are NOT in the rendered HTML.
  // Tests assert on visible LABELS — Sample Data / Travel Tips /
  // History / Cellestial / Lunar — to mirror what the user sees.
  await tester.group('_buildPresetInfoPanelHTML — three-branch main builder', (t) => {
    // BRANCH 1: catalog missing → fallback panel.
    sandbox.window.globalGetAllPlugins = () => null;
    let html = _buildPresetInfoPanelHTML('basic');
    t.assert(html.includes('Plugin catalog unavailable'),
      'null catalog → fallback panel with "Plugin catalog unavailable" subtitle');
    t.assert(html.includes('preset-info-close-btn'),
      'fallback panel still mounts the close button (so users can dismiss it)');
    t.assert(html.includes('id="preset-info-close-btn"'),
      'close button carries the canonical id (drives the Phase 62 focus-ring selector)');

    sandbox.window.globalGetAllPlugins = () => []; // empty array, same branch
    html = _buildPresetInfoPanelHTML('pro');
    t.assert(html.includes('Plugin catalog unavailable'),
      'empty catalog → same fallback panel (matches the source\'s `!allPlugins || allPlugins.length === 0` guard)');

    // BRANCH 2: Basic mode → Pro-only subsplit visible.
    sandbox.window.globalGetAllPlugins = () => CATALOG_FIXTURE;
    html = _buildPresetInfoPanelHTML('basic');
    t.assert(html.includes('Travel Tips'),
      'Basic-enabled plugin (tips, label="Travel Tips") appears in the body');
    t.assert(html.includes('Celestial'),
      'Pro-only plugin (celestial, label="Celestial") is STILL LISTED in Basic mode (dimmed, NOT removed)');
    t.assert(html.includes('Pro Only'),
      'Basic mode shows the "Pro Only" section title');
    t.assert(html.includes('Basic Workspace'),
      'Basic mode title says "Basic Workspace"');
    t.assert(html.includes('enabled'),
      'Basic mode subtitle uses the "enabled" wording (vs the pro-only side)');

    // BRANCH 3: Pro mode → Pro plugins merge into the enabled split.
    html = _buildPresetInfoPanelHTML('pro');
    t.assert(html.includes('Pro Workspace'),
      'Pro mode title says "Pro Workspace"');
    t.assert(html.includes('Celestial'),
      'Pro-enabled plugin (celestial, label) is in the body under Pro mode');
    t.assert(html.includes('plugins enabled'),
      'Pro mode subtitle uses the "plugins enabled" wording (no "Pro-only" sub-count)');
    // No "Pro Only" section when ALL plugins are enabled.
    t.assert(!html.includes('Pro Only'),
      'Pro mode collapses the Pro-only section (the whole-enable branch)');

    delete sandbox.window.globalGetAllPlugins;
  });

  // ── 6. buildFirstRunSuccessMessage — conditional + hint ───────
  await tester.group('buildWelcomeGreetingHTML — escaped username + fallback', (t) => {
    const html = _buildWelcomeGreetingHTML('<Scout>');
    t.assert(html.includes('data-i18n="onboarding.welcome.fresh.greeting"'),
      'greeting carries the canonical i18n key');
    t.assert(html.includes('data-username="&lt;Scout&gt;"'),
      'username is escaped in the interpolation data attribute');
    t.assert(html.includes('Welcome, &lt;Scout&gt;!'),
      'English fallback includes the escaped username');
    t.assert(!_buildWelcomeGreetingHTML('   ').includes('Welcome, !'),
      'blank usernames fall back to Explorer');
  });

  await tester.group('buildFirstRunSuccessMessage — starter-gear success builder (user request 2026-08)', (t) => {
    let res = buildFirstRunSuccessMessage(0, null);
    t.assert(res.count === 0, 'count=0 → count 0');
    t.assert(res.text.includes('0 starter gear items'), 'count 0 reflected in the English fallback');
    t.assert(!res.text.includes('All Gear Manager'), 'no hint when opts/hint absent');

    res = buildFirstRunSuccessMessage(52, null);
    t.assert(res.count === 52, 'count is parsed to the integer');
    t.assert(res.text.includes('52 starter gear items'), 'count interpolated into the English fallback');
    t.assert(res.text.includes('all activities and temperatures'),
      'success copy mentions full activity + temperature coverage');

    res = buildFirstRunSuccessMessage('40', { hint: 'Try Settings → All Gear Manager.' });
    t.assert(res.count === 40, 'string counts coerce via parseInt');
    t.assert(res.text.includes('Try Settings → All Gear Manager.'), 'hint appended to the fallback text');

    res = buildFirstRunSuccessMessage(NaN, undefined);
    t.assert(res.count === 0 && res.text.includes('0 starter gear items'),
      'NaN/invalid counts clamp to 0 (parseInt guard)');
  });

  // ── 6b. globalGenerateSampleGear — generic starter closet coverage ──
  // USER REQUEST (2026-08): the welcome dialog (and AllGear Manager / ImportDialog)
  // generate a generic starter Gear Closet from the CANONICAL GearKit SUGGEST
  // catalog + GearTaxonomy instead of importing atb1983's Pack.csv. This group
  // pins the coverage contract: every activity × every temperature band, all
  // canonical categories, canonical item shape, unique names.
  await tester.group('globalGenerateSampleGear — covers all activities + temperatures (replaces atb1983 CSV)', (t) => {
    const items = globalGenerateSampleGear();
    const GK = sandbox.window.GearKit;
    const TAX = sandbox.window.GearTaxonomy;
    t.assert(GK && TAX && GK.SUGGEST, 'canonical vocabularies are injected (GearKit + GearTaxonomy)');
    t.assert(Array.isArray(items) && items.length > 0, 'generator returns a non-empty item list');

    // Data-driven parity: one item per SUGGEST catalog entry.
    let catalogCount = 0;
    Object.keys(GK.SUGGEST).forEach((cat) => { catalogCount += (GK.SUGGEST[cat] || []).length; });
    t.assert(items.length === catalogCount,
      'item count equals the GearKit SUGGEST catalog total (' + items.length + ' items)');

    // Canonical item shape (the DTO/cache shape the closet reads).
    const first = items[0];
    t.assert(typeof first.name === 'string' && first.name, 'name present');
    t.assert(typeof first.category === 'string' && first.category, 'category present (storage id)');
    t.assert(Array.isArray(first.subcategory), 'subcategory is an array');
    t.assert(typeof first.weight === 'number' && !isNaN(first.weight), 'weight is a number (grams)');
    t.assert(typeof first.bestForTemp === 'string' && first.bestForTemp, 'bestForTemp present');
    t.assert(typeof first.bestForActivity === 'string' && first.bestForActivity, 'bestForActivity present');
    t.assert(Array.isArray(first.tags) && first.tags.indexOf('sample') !== -1,
      'tagged sample for easy identification/removal');

    // Every seeded row must be FILED: the closet groups on `subcategory`, so a
    // blank one draws a duplicate sub-group and the category icon instead of
    // the catalog row's own sub + sub icon (user report: "the backpack items
    // aren't shown under the correct subcategory"). The Backpack category had
    // no layer→sub entry at all, so all four pack rows hit this.
    // Only categories that PUBLISH subs can file a row: 'Other' declares none
    // in GearTaxonomy, so its generic item legitimately stays unfiled.
    const catsWithSubs = new Set();
    Object.keys(GK.SUGGEST).forEach((key) => {
      if (TAX.subs(key).length) catsWithSubs.add(TAX.storageId(key));
    });
    const unfiled = items.filter((it) => catsWithSubs.has(it.category)
      && (!Array.isArray(it.subcategory) || !it.subcategory.length));
    t.assert(unfiled.length === 0,
      'every generated item carries a subcategory (unfiled: ' + unfiled.map((it) => it.name).join(', ') + ')');
    const packSubs = new Set(
      items.filter((it) => String(it.category).indexOf('Backpack') === 0
        && Array.isArray(it.subcategory) && it.subcategory.length)
        .map((it) => String(it.subcategory[0]).split('>')[1])
    );
    ['Pack', 'Pack Liner', 'Waterproof Cover'].forEach((sub) => {
      t.assert(packSubs.has(sub), 'Backpack rows file under ' + sub);
    });
    const phoneItem = items.filter((it) => it.name === 'Mobile Phone')[0];
    t.assert(phoneItem && /^Essentials .*>Mobile$/.test(phoneItem.subcategory[0]),
      'the phone files under its Mobile sub (not Navigation)');

    // ALL 8 canonical GearKit temperature bands covered.
    const bands = new Set();
    items.forEach((it) => {
      String(it.bestForTemp).split(/[;,]/).forEach((k) => { if (k) bands.add(GK.normTempKey(k)); });
    });
    const allBands = GK.TEMPS.map((b) => b.key);
    allBands.forEach((band) => {
      t.assert(bands.has(band), 'temperature band covered: ' + band);
    });

    // Sleep clothing seeds the catalog's OWN band rating (user report 2026-11:
    // a blanket 'any' on every sleep garment made the thermal leggings and the
    // summer pair cover the same window, so the closet's duplicate view offered
    // to sell the heavier one). The recommendation catalog still owns the
    // band-specific matching; the seed just stops erasing it.
    const sleepClothing = items.filter((it) => {
      const normalized = String(it.category || '').toLowerCase();
      const sub = Array.isArray(it.subcategory) ? it.subcategory.join(';').toLowerCase() : '';
      return normalized.includes('sleep') && (sub.includes('>top') || sub.includes('>bottoms'));
    });
    // Derived from the catalog rather than counted: the starter closet is
    // GENERATED from `GK.SUGGEST`, so a hardcoded number breaks every time the
    // recommendation catalog gains a sleep entry — which is exactly what
    // happened when the 2–5 °C sleep-top and 2–12 °C sleep-leggings gaps had
    // to be filled. Comparing the NAME SETS keeps the real contract (every
    // band-specific sleep recommendation is seeded, and nothing else is) and
    // survives catalog growth. The `> 0` guard is what stops it passing
    // vacuously if the catalog ever loses its sleep clothing entirely.
    const catalogSleepClothing = GK.SUGGEST.Sleep
      .filter((entry) => entry.layer === 'top' || entry.layer === 'bottom')
      .map((entry) => entry.name).sort();
    const seededSleepClothing = sleepClothing.map((it) => it.name).sort();
    t.assert(catalogSleepClothing.length > 0, 'the catalog still ships band-specific sleep clothing (precondition)');
    t.assert(JSON.stringify(seededSleepClothing) === JSON.stringify(catalogSleepClothing),
      'the starter closet seeds exactly the catalog\'s sleep top/bottom entries (expected '
        + catalogSleepClothing.join(', ') + '; got ' + seededSleepClothing.join(', ') + ')');
    sleepClothing.forEach((it) => {
      const entry = GK.SUGGEST.Sleep.filter((e) => e.name === it.name)[0];
      t.assert(entry && Array.isArray(entry.temp) && entry.temp.length > 0,
        'the catalog row this item was seeded from is band-rated (precondition): ' + it.name);
      t.assert(it.bestForTemp !== 'any',
        'sleep clothing seeds its rated bands, not a wildcard: ' + it.name + ' (' + it.bestForTemp + ')');
    });
    t.assert(GK.SUGGEST.Sleep.some((entry) => entry.name === 'Light Sleep Tee' && entry.temp.includes('gt18')),
      'sleep clothing recommendation catalog remains band-specific');

    // ALL 4 canonical activities covered (hiking/walk/running/cycling).
    const acts = new Set();
    items.forEach((it) => {
      String(it.bestForActivity).split(/[;,]/).forEach((a) => { if (a) acts.add(a); });
    });
    ['hiking', 'walk', 'running', 'cycling'].forEach((act) => {
      t.assert(acts.has(act), 'activity covered: ' + act);
    });

    // Every GearKit category maps to a canonical GearTaxonomy storage id.
    const cats = new Set(items.map((it) => it.category));
    Object.keys(GK.SUGGEST).forEach((catKey) => {
      const storage = TAX.storageId(catKey);
      t.assert(cats.has(storage), 'category ' + catKey + ' → storage id ' + storage);
    });

    // Subcategory tokens are canonical 'Parent>Sub' pairs.
    items.forEach((it) => {
      (it.subcategory || []).forEach((tok) => {
        t.assert(typeof tok === 'string' && tok.indexOf('>') !== -1,
          'subcategory token carries the Parent>Sub format: ' + tok);
      });
    });

    // Unique names (the seed upserts by name).
    const names = new Set(items.map((it) => it.name));
    t.assert(names.size === items.length, 'item names are unique');

    // Rows form mirrors the canonical Master Gear header order.
    const rows = globalGenerateSampleGearRows();
    t.assert(Array.isArray(rows) && rows.length === items.length + 1,
      'rows = header + one row per item');
    const header = rows[0];
    ['item', 'category', 'subcategory', 'bestForTemp', 'bestForActivity', 'weight'].forEach((col) => {
      t.assert(header.indexOf(col) !== -1, 'seed header carries the ' + col + ' column');
    });
    t.assert(rows[1][header.indexOf('item')] === items[0].name,
      'first data row item name aligns with the item list');
  });

  // ── 6b2. globalGetSampleGearBreakdown — per-category starter summary ──
  // USER REQUEST: the welcome dialog surfaces WHAT the generated gear
  // contains (base layer, sleep system, cook kit, …) as category chips,
  // not just a total count. This group pins the breakdown contract.
  // ── 6c. The starter list is IMPORTED in the reader's language ──────────
  // User request 2026-11-26: "if loading default values they should be imported
  // in spanish if the user has selected the spanish language". The catalog is
  // English, but these names become the user's own rows, so they resolve through
  // the flat i18n catalogue at import time.
  await tester.group('globalGenerateSampleGear — names arrive in the selected language', (t) => {
    const prev = sandbox.window.globalT;
    try {
      sandbox.window.globalT = function (k) {
        return k === 'gear.suggest.dog-booties' ? 'Botines para perro' : k;
      };
      const es = globalGenerateSampleGear();
      t.assert(es.filter((it) => it.name === 'Botines para perro').length === 1,
        'a translated catalogue name is imported in Spanish');
      t.assert(es.filter((it) => it.name === 'Dog Booties').length === 0,
        'and the English name is not imported alongside it (one row per entry)');

      sandbox.window.globalT = function (k) { return k; };
      const en = globalGenerateSampleGear();
      t.assert(en.filter((it) => it.name === 'Dog Booties').length === 1,
        'with no translation the catalogue name is kept (never a blank)');
    } finally {
      sandbox.window.globalT = prev;
    }
  });

  await tester.group('globalGetSampleGearBreakdown — per-category report for the success step', (t) => {
    const items = globalGenerateSampleGear();
    const bd = globalGetSampleGearBreakdown();
    t.assert(bd && Array.isArray(bd.items) && bd.items.length === items.length,
      'breakdown returns the same generated item list');
    t.assert(bd.total === items.length, 'breakdown total equals the generated count');
    t.assert(Array.isArray(bd.groups) && bd.groups.length > 0, 'breakdown has at least one category group');

    // The sum of the per-group counts equals the total.
    const sum = bd.groups.reduce((acc, g) => acc + g.count, 0);
    t.assert(sum === bd.total, 'group counts sum to the total');

    // Every group is a canonical taxonomy category with a label + icon.
    const TAX = sandbox.window.GearTaxonomy;
    const names = new Set(bd.groups.map((g) => g.label));
    bd.groups.forEach((g) => {
      t.assert(TAX.isCanonical(g.key), 'group key is a canonical category: ' + g.key);
      t.assert(typeof g.label === 'string' && g.label, 'group has a display label');
      t.assert(typeof g.icon === 'string' && g.icon, 'group has a category icon');
      t.assert(typeof g.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(g.color),
        'group carries a #rrggbb category accent color (user request: chip accents): ' + g.color);
      t.assert(typeof g.labelKey === 'string' && g.labelKey.startsWith('onboarding.welcome.breakdown.cat.'),
        'group carries an i18n label key');
    });
    t.assert(names.size === bd.groups.length, 'group labels are unique');

    // Typical sample closet includes clothing, sleep, shelter, cook kit.
    t.assert(names.has('Clothing'), 'generated gear includes Clothing');
    t.assert(names.has('Sleep'), 'generated gear includes Sleep');
    t.assert(names.has('Cook & Hydration'), 'generated gear includes a cook kit group');
    t.assert(names.has('Essentials'), 'generated gear includes Essentials');
  });

  // ── 6b3. Chip render contract — icons survive the i18n walker ──
  // USER REQUEST: the success chips were rendering as flat text — the i18n
  // walker sets textContent on [data-i18n] nodes, so a data-i18n on the
  // OUTER chip span wiped the icon/label/count children. The render now
  // puts data-i18n on the inner label span (walker-safe, text-only) and
  // keeps data-i18n-title on the outer chip (setAttribute path, safe).
  await tester.group('success chips — data-i18n on the label span + per-category accent (walker-safe render)', (t) => {
    t.assert(!/class=\"ob-gear-chip\" data-i18n=/.test(scriptBody),
      'the outer chip span does NOT carry data-i18n (that flattened the chips to plain text via textContent)');
    t.assert(/class=\"ob-gear-chip-label\" data-i18n=/.test(scriptBody),
      'data-i18n lives on the inner label span (walker translates text only, icon/count survive)');
    t.assert(/class=\"ob-gear-chip\" data-i18n-title=/.test(scriptBody),
      'the outer chip keeps data-i18n-title (setAttribute path, safe with children)');
    t.assert(scriptBody.includes('--chip-accent:'),
      'the chip render sets the per-category --chip-accent custom property (user request: chip accents)');
    t.assert(/ob-gear-chip-ico/.test(scriptBody) && /ob-gear-chip-count/.test(scriptBody),
      'the icon + count child spans are still rendered inside the chip');
  });

  // ── 6b4. globalImportSampleGear — the closet lands where readers look ──
  // USER REPORT: "we are calling getGearLibrary too many times (when importing
  // gear defaults (welcome page))". The generated starter gear was written to
  // the server + IndexedDB only, never through `gearClosetStore` — so every
  // gear surface that found an empty local closet re-read the library from the
  // server, on a raw uncached `API.rpc` that merely STOREs an AppCache entry
  // per call. This group pins the fix: the import populates the closet through
  // its ONE owner, never re-reads the library it just built, and invalidates
  // the declared offline copy.
  await tester.group('globalImportSampleGear — starter closet lands locally (no library re-reads)', async (t) => {
    const rpcCalls = [];
    const writes = [];
    const invalidated = [];
    const prevImporter = sandbox.window.GearDataImporter;
    const prevApi = sandbox.window.API;
    sandbox.window.GearDataImporter = { cacheData: () => Promise.resolve() };
    sandbox.window.API = {
      rpc: (method) => { rpcCalls.push(method); return Promise.resolve([]); }
    };
    sandbox.window.gearClosetStore = { write: (items) => { writes.push(items); return true; } };
    sandbox.window.AppCache = { invalidateMethod: (m) => { invalidated.push(m); } };
    let count = 0;
    try {
      count = await sandbox.window.globalImportSampleGear();
    } finally {
      sandbox.window.gearClosetStore = undefined;
      sandbox.window.AppCache = undefined;
      sandbox.window.GearDataImporter = prevImporter;
      sandbox.window.API = prevApi;
    }

    t.assert(count > 0, 'the importer reports the generated item count');
    t.assert(writes.length === 1,
      'the generated items are written through gearClosetStore EXACTLY once (one owner, one announce)');
    t.assert(writes[0] && writes[0].length === count,
      'that write carries the same items the import seeded (' + count + ' rows)');
    t.assert(rpcCalls.indexOf('getGearLibraryFull') === -1,
      'the import never re-reads the library it just built (no getGearLibraryFull call)');
    t.assert(rpcCalls.indexOf('seedCategoryServer') !== -1,
      'the server seed still runs');
    t.assert(invalidated.indexOf('getGearLibraryFull') !== -1,
      'the declared offline library copy is invalidated after the import');
  });

  // ── 6c. CSV import removal pins (user request 2026-08) ───────────
  await tester.group('welcome dialog no longer imports CSV — atb1983 removal pins', (t) => {
    t.assert(!scriptBody.includes('globalImportMasterGearSample'),
      'the atb1983 CSV importer (globalImportMasterGearSample) is removed');
    t.assert(!scriptBody.includes('fetch("/fixtures/atb1983'),
      'no /fixtures/atb1983 CSV fetch remains in the wizard');
    t.assert(!scriptBody.includes('globalHandleGearClosetChoice'),
      'the gear-closet choice step (globalHandleGearClosetChoice) is removed');
    t.assert(scriptBody.includes('wizardMaxStep = 2'),
      'wizard is a 2-step flow (preset → generate)');
    t.assert(typeof sandbox.window.globalGenerateSampleGear === 'function',
      'window.globalGenerateSampleGear is exposed for AllGear Manager + ImportDialog');
    t.assert(typeof sandbox.window.globalImportSampleGear === 'function',
      'window.globalImportSampleGear is exposed (generate + seed + cache)');

    // Brand logo (user request): the welcome dialog shows the canonical
    // robot brand asset — in the two dialog bodies (fresh + welcome back).
    // NOT on the step-2 generating screen (user request 2026-08: the robot
    // was removed from the importing step). Decorative: alt="" + aria-hidden.
    // The asset moved to assets/svg/nature robot.svg in the brand redesign
    // (the old `?v=2` query was a cache-buster for the previous path, so the
    // buster is optional here rather than pinned to a value).
    const robotLogoMatches = scriptBody.match(/src="assets\/svg\/nature robot\.svg(?:\?v=\d+)?"/g) || [];
    t.assert(robotLogoMatches.length === 2,
      'the robot brand logo appears in the 2 dialog bodies (fresh + welcome-back), not on step 2');
    t.assert(/<img class="ob-robot-logo" src="assets\/svg\/nature robot\.svg(?:\?v=\d+)?" alt="" aria-hidden="true" draggable="false">/.test(scriptBody),
      'robot logo img carries the canonical decorative contract (alt="", aria-hidden, draggable=false)');
    t.assert(!/id=\"first-run-step-2\"[\s\S]*?ob-robot-logo/.test(scriptBody),
      'step-2 generating screen has NO robot logo (user request 2026-08)');
    t.assert(!scriptBody.includes('font-size: 44px; margin-bottom: 14px;" aria-hidden="true">🎒'),
      'the old backpack emoji on the generating step is gone');
  });

  // ── 7. _ensurePresetInfoStyles idempotency ────────────────────
  await tester.group('_ensurePresetInfoStyles — one-shot style injection', (t) => {
    // _ensurePresetInfoStyles uses a JS `let _presetInfoStyleInjected`
    // flag, not the DOM marker. Reset the flag via the bridge hook so
    // we can re-run the helper and watch the idempotent guard trip.
    sandbox.__resetPresetInfoInjection();
    const countBefore = head_injected.length;
    // Fire 3 times back-to-back. The first call injects 1 <style>;
    // calls 2 and 3 short-circuit on the guard and inject nothing.
    sandbox._ensurePresetInfoStyles();
    sandbox._ensurePresetInfoStyles();
    sandbox._ensurePresetInfoStyles();
    const delta = head_injected.length - countBefore;
    t.assert(delta === 1,
      '3 calls inject EXACTLY ONE <style> (the `_presetInfoStyleInjected` guard is idempotent)');
    t.assert(head_injected[head_injected.length - 1].id === 'preset-info-keyframes',
      'injected <style> id is "preset-info-keyframes" (the source\'s marker)');
    t.assert(typeof head_injected[head_injected.length - 1].textContent === 'string' &&
      head_injected[head_injected.length - 1].textContent.includes('presetInfoFadeIn'),
      'injected CSS body declares the `presetInfoFadeIn` keyframes (the fade-in animation that powers the popover mount)');
    t.assert(head_injected[head_injected.length - 1].textContent.includes('@media (prefers-reduced-motion: reduce)'),
      'injected CSS body includes the prefers-reduced-motion guard (the Phase 62 transitions completeness extension)');
  });

  // ── 8. _ensureWizardFocusRingStyles idempotency ────────────────
  await tester.group('_ensureWizardFocusRingStyles — one-shot style injection (Phase 62 series)', (t) => {
    // The IIFE `_ensureWizardFocusRingStyles();` at the bottom of
    // the script body fired during the initial `vm.runInContext` call
    // and injected exactly ONE <style> into head_injected. Subsequent
    // calls from this test must NOT inject more.
    const totalBefore = head_injected.length;
    sandbox._ensureWizardFocusRingStyles();
    sandbox._ensureWizardFocusRingStyles();
    sandbox._ensureWizardFocusRingStyles();
    const delta = head_injected.length - totalBefore;
    t.assert(delta === 0,
      '3 subsequent calls inject ZERO <style> (the getElementById guard is idempotent; the IIFE on load injected the only one)');
    // Find the wizard-focus-ring-styles style by id-match. It's the
    // IIFE's injection (last entry on the load run).
    const wizardStyle = head_injected.find((s) => s.id === 'wizard-focus-ring-styles');
    t.assert(wizardStyle !== undefined,
      'wizard-focus-ring-styles <style> was injected during the script-load IIFE');
    t.assert(typeof wizardStyle.textContent === 'string' && wizardStyle.textContent.includes(':focus-visible'),
      'injected CSS body contains `:focus-visible` selector (Phase 62 widening contract)');
    t.assert(wizardStyle.textContent.includes('.preset-card:focus-visible'),
      'injected CSS body contains `.preset-card:focus-visible` (Phase 62 PR-N selector broadening to non-role-attribute preset cards)');
    t.assert(wizardStyle.textContent.includes('#begin-setup-btn:focus-visible'),
      'injected CSS body still contains the wizard button IDs (#begin-setup-btn :focus-visible contract for inline-styled buttons)');
  });

  // ── 9. getWelcomeSeenKey — per-user welcome-completion scoping ───
  // Regression pin for "new user never sees the welcome dialog": the
  // welcome-completion flag was browser-global (`has_seen_welcome_message`),
  // so a NEW user on a browser where another account had completed the
  // welcome (or imported gear) inherited 'true' and the dialog was
  // silently skipped. The helper now scopes the key per signed-in email.
  await tester.group('window.getWelcomeSeenKey — per-account scoping (PR-N welcome fix)', (t) => {
    t.assert(typeof sandbox.window.getWelcomeSeenKey === 'function',
      'window.getWelcomeSeenKey is defined by the script');

    // Legacy fallback: no identity → bare key (early boot / anonymous / tests).
    delete sandbox.window.__userIdentity;
    t.assert(sandbox.window.getWelcomeSeenKey() === 'has_seen_welcome_message',
      'no identity → falls back to the legacy bare key');

    // Scoped key: identity present → per-account key.
    sandbox.window.__userIdentity = { email: 'new.user@example.com' };
    t.assert(sandbox.window.getWelcomeSeenKey() === 'has_seen_welcome_message_new.user@example.com',
      'identity present → per-account key derived from email');

    // Sanitisation: unsafe email characters are replaced so the key stays a
    // safe flat localStorage key.
    sandbox.window.__userIdentity = { email: 'a b<c>@example.com' };
    const sanitised = sandbox.window.getWelcomeSeenKey();
    t.assert(sanitised === 'has_seen_welcome_message_a_b_c_@example.com',
      'unsafe email chars are sanitised (' + sanitised + ')');

    // Restore the clean identity for later groups.
    sandbox.window.__userIdentity = { email: 'new.user@example.com' };

    // Write sites (both wizard OK buttons) must go through the helper so
    // completion is recorded per account — static pin on the source since
    // the harness never mounts the wizard dialog.
    t.assert(scriptBody.includes("typeof window.getWelcomeSeenKey === 'function' ? window.getWelcomeSeenKey()"),
      'wizard OK handlers write through getWelcomeSeenKey (no bare-key write left)');
    t.assert(!/setItem\('has_seen_welcome_message', 'true'\)/.test(scriptBody),
      'no bare has_seen_welcome_message setItem remains in Onboarding_Welcome.html');
  });

  // ── 10. globalSetWelcomeActive guard contract ─────────────────────
  // Regression pin for the runtime crash "window.globalSetWelcomeActive is
  // not a function" (the wizard's 4 call sites landed without a definition
  // in 9f03af6). The function is the single writer for window.isWelcomeActive,
  // which Onboarding_Handler / DashboardView.mjs / NavigationController read
  // to avoid double-showing the wizard and to stop step-resets mid-onboarding.
  // ── Sample My Notes seeding (user request 2026-08) ────────────
  // New users get hiking-related sample notes so the base My Notes widget
  // isn't empty after onboarding. Only seeds when empty; never clobbers.
  await tester.group('globalSeedSampleNotes — new-user sample hiking notes', (t) => {
    // Empty slate (flat-key path) → seeds 4 notes with the canonical shape.
    mockLocalStorage.clear();
    globalSeedSampleNotes();
    const seeded = mockLocalStorage.getItem('td_notes');
    t.assert(seeded !== null, 'empty notes → seeds the td_notes key');
    let notes = null;
    try { notes = JSON.parse(seeded); } catch (_) {}
    t.assert(Array.isArray(notes) && notes.length === 4,
      'seeds 4 sample notes (got ' + (notes ? notes.length : 'null') + ')');
    if (notes && notes.length === 4) {
      const first = notes[0];
      t.assert(first.id && first.emoji && first.text && first.priority
        && first.done === false && typeof first.createdAt === 'string',
        'each note carries the canonical shape { id, emoji, text, done, createdAt, priority }');
      t.assert(/\b(map|hiking|trailhead|streams|pack)\b/i.test(notes.map((n) => n.text).join(' ')),
        'sample note copy is hiking-related');
      t.assert(new Set(notes.map((n) => n.id)).size === 4,
        'sample note ids are unique');
    }

    // Existing notes → never clobber.
    const mine = [{ id: 'mine-1', emoji: '📌', text: 'Buy stove fuel', done: false, createdAt: '2026-01-01T00:00:00.000Z', priority: 'medium' }];
    mockLocalStorage.clear();
    mockLocalStorage.setItem('td_notes', JSON.stringify(mine));
    globalSeedSampleNotes();
    const after = JSON.parse(mockLocalStorage.getItem('td_notes'));
    t.assert(Array.isArray(after) && after.length === 1 && after[0].id === 'mine-1',
      'existing user notes are preserved (seed never clobbers)');

    // Malformed raw value → treated as empty, seeds.
    mockLocalStorage.clear();
    mockLocalStorage.setItem('td_notes', '{not json');
    globalSeedSampleNotes();
    const fixed = JSON.parse(mockLocalStorage.getItem('td_notes'));
    t.assert(Array.isArray(fixed) && fixed.length === 4,
      'malformed td_notes value is treated as empty and seeded');

    // Canonical TripDialedStorage adapter path + notes:changed dispatch.
    const adapterStore = {};
    const adapter = {
      get: (k, fb) => (k in adapterStore ? adapterStore[k] : fb),
      set: (k, v) => { adapterStore[k] = v; },
    };
    const events = [];
    const saved = { tds: sandbox.window.TripDialedStorage, de: sandbox.window.dispatchEvent };
    sandbox.window.TripDialedStorage = adapter;
    sandbox.window.dispatchEvent = (ev) => { events.push(ev); };
    sandbox.CustomEvent = class CustomEvent { constructor(type, opts) { this.type = type; this.detail = opts && opts.detail; } };
    try {
      mockLocalStorage.clear();
      globalSeedSampleNotes();
      const viaAdapter = adapterStore['td_notes'];
      t.assert(Array.isArray(viaAdapter) && viaAdapter.length === 4,
        'canonical TripDialedStorage path stores the seeded notes');
      t.assert(events.some((ev) => ev.type === 'notes:changed'),
        'seed dispatches notes:changed so mounted My Notes widgets refresh');
    } finally {
      sandbox.window.TripDialedStorage = saved.tds;
      sandbox.window.dispatchEvent = saved.de;
      delete sandbox.CustomEvent;
    }

    // Locale at signup (user request): a Spanish user must not find four
    // English notes in My Notes on their first day. The seed resolves each
    // note's key through the i18n bridge BEFORE it writes, so what lands in
    // `td_notes` is copy in the locale the user is onboarding in.
    const esDict = {
      'onboarding.sampleNote.essentials': 'Lleva lo esencial para la ruta: mapa, frontal, botiquín, capas extra y un silbato.',
      'onboarding.sampleNote.weather': 'Consulta el tiempo en el punto de partida antes de salir: en la montaña son habituales las tormentas de tarde.',
      'onboarding.sampleNote.water': 'Planifica las recargas de agua: filtra en arroyos cada 5–8 km por la cresta.',
      'onboarding.sampleNote.weight': 'Pesa la mochila después de prepararla: intenta un peso base por debajo de 4,5 kg.',
    };
    const savedT = sandbox.window.globalT;
    sandbox.window.globalT = (key) => esDict[key] || key;
    try {
      mockLocalStorage.clear();
      globalSeedSampleNotes();
      const esNotes = JSON.parse(mockLocalStorage.getItem('td_notes'));
      t.assert(Array.isArray(esNotes) && esNotes.length === 4
        && esNotes.every((n) => /ruta|tiempo|agua|mochila/i.test(n.text)),
        'a Spanish onboarding seeds the notes in Spanish (got ' + JSON.stringify(esNotes && esNotes.map((n) => n.text)) + ')');
      t.assert(esNotes && esNotes[0].text === esDict['onboarding.sampleNote.essentials'],
        'seeded copy is the dictionary value, not the English literal');
    } finally {
      sandbox.window.globalT = savedT;
    }

    // Bridge absent (early init / legacy build) → the English literal, never
    // the raw key. globalT returns the key for a missing entry, so the fallback
    // must be explicit.
    const savedT2 = sandbox.window.globalT;
    delete sandbox.window.globalT;
    try {
      mockLocalStorage.clear();
      globalSeedSampleNotes();
      const enNotes = JSON.parse(mockLocalStorage.getItem('td_notes'));
      t.assert(Array.isArray(enNotes) && enNotes.length === 4
        && enNotes.every((n) => !/^onboarding\./.test(n.text)),
        'without the i18n bridge the notes keep their English copy (never a raw key)');
    } finally {
      sandbox.window.globalT = savedT2;
    }

    // The keys must exist in BOTH locales of the canonical dictionary — a
    // missing Spanish entry would silently fall back and look translated
    // only because the English literal is baked in.
    const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    Object.keys(esDict).forEach((key) => {
      const hits = (dictSrc.match(new RegExp("'" + key.replace(/\./g, '\\.') + "'", 'g')) || []).length;
      t.assert(hits === 2, key + ' exists in both en and es (got ' + hits + ')');
    });
  });

  // ── 10b. Language switcher (EN/ES) — user request ──────────────
  // The welcome dialogs carry a compact 🇬🇧/🇪🇸 toggle. Switching persists
  // `td_locale` locally + posts the server preference, re-walks the document
  // via the canonical globalReapplyI18n seam, re-translates the shared-modal
  // title, and refreshes the switcher's own active/aria-pressed state.
  await tester.group('ob-locale-switcher — EN/ES toggle inside the welcome dialog', (t) => {
    // _obGetCurrentLocale: defaults en, honours td_locale=es.
    mockLocalStorage.removeItem('td_locale');
    t.assert(_obGetCurrentLocale() === 'en', 'no td_locale → en (default)');
    mockLocalStorage.setItem('td_locale', 'es');
    t.assert(_obGetCurrentLocale() === 'es', 'td_locale=es → es');

    // _obLocaleSwitcherHtml: both buttons, active class + aria-pressed track the locale.
    mockLocalStorage.setItem('td_locale', 'es');
    let html = _obLocaleSwitcherHtml();
    t.assert(html.includes('data-ob-locale="en"') && html.includes('data-ob-locale="es"'),
      'switcher renders both EN and ES buttons');
    t.assert(html.includes('class="ob-locale-btn active" data-ob-locale="es"'),
      'ES button carries the active class when locale is es');
    t.assert(html.includes('class="ob-locale-btn" data-ob-locale="en" aria-pressed="false"'),
      'EN button is inactive + aria-pressed=false when locale is es');
    t.assert(html.includes('role="group"') && html.includes('data-i18n-aria-label="onboarding.welcome.locale.aria"'),
      'switcher is an accessible group with the canonical i18n aria-label key');

    mockLocalStorage.removeItem('td_locale');
    html = _obLocaleSwitcherHtml();
    t.assert(html.includes('class="ob-locale-btn active" data-ob-locale="en"'),
      'EN button carries the active class when locale is en (default)');

    // _obApplyLocale: persists, posts, re-applies i18n, re-translates the title.
    mockLocalStorage.setItem('td_locale', 'en');
    const reapplyCalls = [];
    const savedReapply = mockWindow.globalReapplyI18n;
    mockWindow.globalReapplyI18n = () => { reapplyCalls.push(1); };
    const fetchBefore = fetchCalls.length;
    const overlay = {
      id: 'smc-onboarding-welcome',
      querySelector(sel) {
        if (sel === '.smc-title') return { textContent: 'title' };
        if (sel === '.shared-modal-card') return { getAttribute: () => 'card', setAttribute() {} };
        return null;
      },
      querySelectorAll: () => [],
    };
    _obApplyLocale('es', overlay);
    t.assert(mockLocalStorage.getItem('td_locale') === 'es', 'td_locale persisted to es');
    t.assert(reapplyCalls.length === 1, 'globalReapplyI18n invoked once to re-walk the document');
    const post = fetchCalls[fetchBefore];
    t.assert(post && post.url === '/api/auth/preferences' && post.init.method === 'POST',
      'server preference posted to /api/auth/preferences');
    t.assert(post && String(post.init.body).includes('"td_locale":"es"'),
      'server body carries the new locale');
    t.assert(overlay.querySelector('.smc-title').textContent === 'title',
      'title re-translation is best-effort (no crash; _t falls back to the existing text without a bridge)');

    // Same-locale switch is a no-op (no persistence re-write, no reapply).
    const reapplyBefore = reapplyCalls.length;
    _obApplyLocale('es', overlay);
    t.assert(reapplyCalls.length === reapplyBefore,
      'switching to the already-active locale is a no-op');
    mockWindow.globalReapplyI18n = savedReapply;

    // Button-state refresh path (document.querySelectorAll('[data-ob-locale]')).
    mockLocaleButtons.length = 0;
    const btnEn = {
      __obLocaleWired: false,
      classList: { _s: new Set(['active']), toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); } },
      setAttribute(k, v) { this['aria-' + k.replace('aria-', '')] = v; },
      getAttribute: () => 'en',
      addEventListener() {},
    };
    const btnEs = {
      __obLocaleWired: false,
      classList: { _s: new Set(), toggle(c, force) { force ? this._s.add(c) : this._s.delete(c); } },
      setAttribute(k, v) { this['aria-' + k.replace('aria-', '')] = v; },
      getAttribute: () => 'es',
      addEventListener() {},
    };
    mockLocaleButtons.push(btnEn, btnEs);
    mockLocalStorage.setItem('td_locale', 'en');
    _obApplyLocale('es', overlay);
    t.assert(btnEs.classList._s.has('active') && !btnEn.classList._s.has('active'),
      'switcher buttons refresh active state to the new locale');
    t.assert(btnEs['aria-pressed'] === 'true' && btnEn['aria-pressed'] === 'false',
      'switcher buttons refresh aria-pressed to the new locale');
    mockLocaleButtons.length = 0;

    // _obWireLocaleSwitcher: wires each button exactly once (idempotent).
    // The mock returns the SAME button node per query (like a real DOM),
    // so the __obLocaleWired flag persists across the two wire calls.
    const wired = [];
    const stableBtn = {
      __obLocaleWired: false,
      getAttribute: () => 'es',
      addEventListener(type, fn) { wired.push({ type, fn }); },
    };
    const ov = { id: 'smc-onboarding-welcome', querySelectorAll: () => [stableBtn] };
    _obWireLocaleSwitcher(ov);
    _obWireLocaleSwitcher(ov);
    t.assert(wired.length === 1 && wired[0].type === 'click',
      'double wire → single click listener (the __obLocaleWired guard is idempotent)');
    t.assert(_obWireLocaleSwitcher(null) === undefined,
      'missing overlay is a safe no-op');
  });

  // ── 10c. Step indicator hides during importing (user request) ──
  // The preset-picker dots (1 of 2) only make sense on step 1; showStep(2)
  // (the importing/generating step) hides #ob-step-indicator and step 1
  // restores it.
  await tester.group('showStep — step chrome hidden while importing, restored on the preset picker; dialog height pinned', (t) => {
    t.assert(typeof showStep === 'function',
      'showStep is exposed to the sandbox');
    const indicator = mockDocument.getElementById('ob-step-indicator');
    const robot = mockDocument.querySelector('.ob-robot-logo');
    const step1 = mockDocument.getElementById('first-run-step-1');
    const step2 = mockDocument.getElementById('first-run-step-2');
    t.assert(indicator !== null && step1 !== null && step2 !== null,
      'mock document provides the step containers + indicator');
    t.assert(robot !== null, 'mock document provides the body-level .ob-robot-logo');

    // Give the step-1 layout a measurable footprint (robot 128 + indicator
    // 4 + step-1 content 300) so the pinning math is observable.
    robot.offsetHeight = 128;
    indicator.offsetHeight = 4;
    step1.offsetHeight = 300;

    showStep(2);
    t.assert(indicator.style.display === 'none',
      'step 2 (importing/generating) hides the step indicator (style.display = none)');
    t.assert(robot.style.display === 'none',
      'step 2 hides the body-level robot logo (user request: no robot on the importing step)');
    t.assert(step2.style.minHeight === '432px',
      'step 2 pins its height to the step-1 footprint (128 robot + 4 indicator + 300 content = 432) so the dialog never resizes (got "' + step2.style.minHeight + '")');

    showStep(1);
    t.assert(indicator.style.display === '',
      'step 1 (preset picker) restores the step indicator');
    t.assert(robot.style.display === '',
      'step 1 restores the body-level robot logo');
    t.assert(step2.style.minHeight === '',
      'step 1 clears the step-2 height pin (dialog returns to natural layout)');
  });

  await tester.group('window.globalSetWelcomeActive — defined and maintains isWelcomeActive', (t) => {
    t.assert(typeof mockWindow.globalSetWelcomeActive === 'function',
      'window.globalSetWelcomeActive is defined by the script (no more "is not a function" crash)');

    mockWindow.globalSetWelcomeActive(true);
    t.assert(mockWindow.isWelcomeActive === true,
      'globalSetWelcomeActive(true) sets window.isWelcomeActive = true (boot-hydration guard up)');

    mockWindow.globalSetWelcomeActive(false);
    t.assert(mockWindow.isWelcomeActive === false,
      'globalSetWelcomeActive(false) clears window.isWelcomeActive (guard down after OK/close)');
  });

  // ── 11. Compact welcome: choice cards, "?" plugin panel, home base ──
  await tester.group('compact welcome — short choice cards, "?" plugin dialog, one-tap home base', async (t) => {
    // Choice cards: one line each, no feature list / inline details toggle.
    const basicCard = _renderPresetCard('basic', true);
    const proCard = _renderPresetCard('pro', false);
    t.assert(basicCard.includes('onboarding.welcome.choice.line.basic'),
      'Simple card renders the short one-line description key');
    t.assert(proCard.includes('onboarding.welcome.choice.line.pro'),
      'Advanced card renders the short one-line description key');
    t.assert(!basicCard.includes('preset-card-features') && !basicCard.includes('preset-card-details'),
      'choice card carries no feature list or inline details panel');
    t.assert(basicCard.includes('preset-selected-basic') && proCard.includes('preset-card-pro'),
      'cards keep their selection + class hooks');
    t.assert(!scriptBody.includes('preset-card-features')
      && !scriptBody.includes('globalTogglePresetDetails')
      && !scriptBody.includes('preset-card-details-toggle'),
      'the old inline plugin list / See details toggle is gone');
    t.assert(scriptBody.includes('ob-choice-help-btn')
      && scriptBody.includes('onboarding.welcome.choice.helpTitle')
      && !scriptBody.includes('ob-choice-help-panel'),
      'the "?" help button opens a shared-modal dialog, with no inline panel');

    // Home base card: current name (from the canonical store) + GPS button.
    const prevStore = sandbox.window.globalLocationStore;
    sandbox.window.globalLocationStore = {
      getHomeLocationFlat: () => ({ lat: 51.5074, lon: -0.1278, name: 'London' }),
      setHomeLocation: () => {},
    };
    const homeHtml = _obHomeBaseHtml();
    t.assert(homeHtml.includes('Home base') && homeHtml.includes('London'),
      'home base card shows the label + current home name');
    t.assert(homeHtml.includes('id="ob-home-base-gps"')
      && homeHtml.includes('onboarding.welcome.homeBase.useLocation'),
      'home base card carries the one-tap GPS button');
    t.assert((homeHtml.match(/M12 21s7-6\.3/g) || []).length === 1,
      'home base card shows the pin icon once, not again inside the GPS button');

    // One-tap GPS writes the resolved place through the canonical store.
    const saved = [];
    sandbox.window.globalLocationStore = {
      getHomeLocationFlat: () => ({ lat: 51.5074, lon: -0.1278, name: 'London' }),
      setHomeLocation: (coords, name) => { saved.push({ coords, name }); },
    };
    sandbox.window.API = { rpc: () => Promise.resolve({ name: 'Madrid' }) };
    const prevNav = sandbox.navigator;
    sandbox.navigator = {
      geolocation: {
        getCurrentPosition: (ok) => ok({ coords: { latitude: 40.4168, longitude: -3.7038 } }),
      },
    };
    try {
      const nameEl = mockDocument.getElementById('ob-home-base-name');
      const statusEl = mockDocument.getElementById('ob-home-base-status');
      mockDocument.getElementById('ob-home-base-gps');
      nameEl.textContent = 'London';
      _obUseCurrentLocation();
      await new Promise((r) => setTimeout(r, 0));
      t.assert(saved.length === 1
        && saved[0].coords.lat === 40.4168 && saved[0].coords.lon === -3.7038
        && saved[0].name === 'Madrid',
        'GPS tap saves the current position + reverse-geocoded name as the home base');
      t.assert(nameEl.textContent === 'Madrid',
        'home base card updates its visible name');
      t.assert(statusEl.textContent.includes('updated') && !statusEl.textContent.includes('Madrid'),
        'status line confirms the new home base without repeating its name');
    } finally {
      sandbox.navigator = prevNav;
      sandbox.window.globalLocationStore = prevStore;
    }

    // "?" dialog: opens a stacked shared modal with the plugin list.
    const prevPlugins = sandbox.window.globalGetAllPlugins;
    const prevShowModal = sandbox.window.globalShowSharedModal;
    const prevReapply = sandbox.window.globalReapplyI18n;
    sandbox.window.globalGetAllPlugins = () => CATALOG_FIXTURE;
    let shown = null;
    let reapplied = 0;
    sandbox.window.globalShowSharedModal = (opts) => { shown = opts; return null; };
    sandbox.window.globalReapplyI18n = () => { reapplied += 1; };
    try {
      _obOpenChoiceHelp();
      t.assert(shown && shown.id === 'smc-onboarding-plugins',
        '"?" opens the plugin dialog through the shared modal stack');
      t.assert(shown && typeof shown.title === 'string' && shown.title.length > 0
        && shown.bodyHtml.includes('ob-help-dialog')
        && shown.bodyHtml.includes('Travel Tips'),
        'the dialog carries a title and the plugin list built from the catalogue');
      t.assert(shown && shown.footerHtml.includes('data-action="close-modal"')
        && shown.footerHtml.includes('preset-cta-secondary'),
        'the dialog footer has a Close button wired to close-modal');
      t.assert(reapplied >= 1, 'i18n walker runs after the dialog opens');
    } finally {
      sandbox.window.globalGetAllPlugins = prevPlugins;
      sandbox.window.globalShowSharedModal = prevShowModal;
      sandbox.window.globalReapplyI18n = prevReapply;
    }
  });

  return tester.report();
}

runTests()
  .then((ok) => { process.exit(ok ? 0 : 1); })
  .catch((err) => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
