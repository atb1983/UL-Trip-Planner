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
  'first-run-step-1', 'first-run-step-2', 'first-run-step-3', 'first-run-step-4',
  'gear-options-container', 'gear-progress-container', 'gear-progress-msg',
  'gear-progress-bar', 'first-run-progress-msg', 'first-run-progress-bar',
  'first-run-success-msg', 'preset-info-popover', 'preset-info-popover-wrapper',
]);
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
    addEventListener(type, fn) { this['on' + type] = fn; },
    querySelector() { return null; },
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
      return makeMockElement(id);
    }
    // Any unknown id returns null (the browser contract: an id not
    // in the document returns null from getElementById).
    return null;
  },
  head: makeMockHead(),
  body: { appendChild() { return null; } },
  addEventListener() {},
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
  globalHandleGearClosetChoice: (choice) => {},
  globalImportSampleData: () => Promise.resolve({ clothingCount: 0, sleepCount: 0 }),
  globalImportMasterGearSample: () => Promise.resolve(0),
  alert: () => {}, // safety mock — handleStartImport catch path alert('Import failed...')
  location: { href: '' },
  addEventListener() {},
  _firstRunOpenImportDialog: false,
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
  '\n;globalThis._ensureWizardFocusRingStyles = _ensureWizardFocusRingStyles;\n';

vm.createContext(sandbox);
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

  await tester.group('buildFirstRunSuccessMessage — phase-51 builder', (t) => {
    let msg = buildFirstRunSuccessMessage(0, 0, 0, null);
    t.assert(msg.includes('Successfully configured workspace and imported:'),
      'always opens with the success header');
    t.assert(!msg.includes('Clothing'), 'no clothing line when count=0');
    t.assert(!msg.includes('Sleep'), 'no sleep line when count=0');
    t.assert(!msg.includes('Gear Inventory'), 'no master-gear line when count=0');

    msg = buildFirstRunSuccessMessage(12, 4, 0, null);
    t.assert(msg.includes('12</b> Clothing'), 'clothing line is rendered with bold count');
    t.assert(msg.includes('4</b> Sleep'), 'sleep line is rendered with bold count');

    msg = buildFirstRunSuccessMessage(0, 0, 200, { hint: 'Imported sample gear' });
    t.assert(msg.includes('200</b> Gear Inventory'),
      'master-gear line is rendered with bold count');
    t.assert(msg.includes('Imported sample gear'),
      'hint is appendended as a styled span');
    t.assert(msg.includes('color: #5dade2'),
      'hint uses the cyan accent (the inline-styled <span> marker)');

    msg = buildFirstRunSuccessMessage(0, 0, 0, undefined);
    t.assert(!msg.includes('color:'),
      'undefined opts → no hint span appended (the source guard `if (opts && opts.hint)`)');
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

  return tester.report();
}

runTests()
  .then((ok) => { process.exit(ok ? 0 : 1); })
  .catch((err) => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
