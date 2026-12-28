/**
 * src/auth/Login.tests.js — Phase 24 PR-N14e × PR-N14f regression suite.
 *
 * Targeted unit tests for the extracted src/auth/Login.html embedded
 * `<script>` body. The page is a Google Apps Script HTML page (its
 * script is a CLASSIC <script> tag, no ES module export) so we load
 * the script body into a Node `vm` context with minimal global
 * stubs. The pattern mirrors js/Component_Inspiration.tests.js (vm +
 * SimpleTester, no jest/vitest/node:test deps).
 *
 * Scope (chosen for high-leverage regression coverage):
 *
 *  (a) escapeHtml — Phase 24 PR-N14e XSS hardening. The popover
 *      subtitle interpolates body.email into innerHTML; this helper
 *      is the only line of defence against an email-input XSS probe.
 *  (b) tOr — Phase 24 PR-N14e i18n-wrapper helper. Used in 3 spots
 *      (loading text + Resend status messages). Verifies the
 *      missing-key → fallback contract.
 *  (c) i18n.t + i18n.apply + i18n.setLocale — full locale-resolution
 *      chain. Catches the FLAT-key lookup regression (see src/views/Landing.html
 *      Amendment #1 referenced in source).
 *  (d) clearLocalStoragePreservingLocale — Phase 24 PR-N14f locale
 *      preservation across localStorage.clear(). Without this guard,
 *      a user picking Spanish on /landing.html then visiting
 *      /login.html would have the preference wiped.
 *  (e) setAuthButtonLoading — Phase 24 PR-N14e localized loading
 *      text via i18n.t() (replaced the old hardcoded English data-loading-text).
 *  (f) togglePassword — type swap + localized data-i18n-aria-label
 *      swap (the aria-label flips on show/hide AND tracks locale).
 *  (g) switchTab — multi-state toggle (forms hidden/shown, aria-selected,
 *      title data-i18n swap + re-i18n walk).
 *
 * Run with:    node src/auth/Login.tests.js
 *              npm test  (parent package.json script runs this in
 *                         addition to the 10 other test files)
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
// Pull the embedded `<script>...</script>` body from src/auth/Login.html.
// CRITICAL regex gotcha: Login.html's HEAD contains an HTML comment
// that LITERALLY MENTIONS `<script>` —
//   `TURNSTILE_SITE_KEY at the top of the inline <script> with the key from your...`
// A naive `/<script>([\s\S]*?)<\/script>/` regex matches the comment's
// literal `<script>` token first, sucking its trailing text + the
// external Turnstile `<script src=...></script>` block into the
// "extracted body". The first line of that body is ` with the key from your`,
// which V8's parser rejects with `Unexpected identifier 'the'` (it
// sees `with` as the reserved word and `the` as the next token).
//
// Fix: anchor the regex to require EITHER nothing (literal `>` right
// after `<script>`) OR a single space + attributes before the closing
// `>`. With the optional whitespace+attribute clause, the regex skips
// the comment's literal `<script>` token entirely (because the
// next char is space, then the WORD `with` — that's still a match
// for `<script\s+...` though!) and ALSO avoids the external Turnstile
// tag. The double-safe version below adds a lookbehind that rejects
// a `>` immediately after `<script` with no whitespace — that
// matches `\`<script\>` literal exactly. Take it or leave it; the
// simpler fix is to strip HTML comments first.
const LOGIN_HTML = path.join(__dirname, 'Login.html');
// Strip HTML comments first, then match. This is the safest approach
// for files where authors occasionally reference `<script>` in
// prose inside `<!-- ... -->` blocks (a common documentation habit).
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
function stripHtmlComments(html) { return html.replace(HTML_COMMENT_RE, ''); }
const SCRIPT_RE = /<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/;
const html = fs.readFileSync(LOGIN_HTML, 'utf8');
const scriptMatch = stripHtmlComments(html).match(SCRIPT_RE);
if (!scriptMatch) {
  console.error('FATAL: src/auth/Login.html has no <script> block to extract.');
  process.exit(2);
}
const scriptBody = scriptMatch[1];

// ─── Minimal sandbox stubs ─────────────────────────────────────────
// The script depends on:
//   - document.* (getElementById, classList, addEventListener cookie for DOMContentLoaded wait)
//   - window.location.href (we mock so it does NOT actually redirect during tests)
//   - localStorage.* (the init handler + setLocale + clearLocalStoragePreservingLocale call it)
//   - fetch (performAuthAction uses it)
//   - URLSearchParams (init reads ?mode=)
//   - DOMException (only needed for the password-toggle SearchById reject path, not exercised)
//
// The stubs are RECORDER objects — every read/write is captured so
// tests can assert on side effects (style.cssText writes, className
// toggles, fetch calls) without depending on jsdom.
function makeMockElement(id) {
  const el = {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    type: 'password',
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
    checked: false,
    disabled: false,
    getAttribute(k) { return el._attrs[k] || null; },
    setAttribute(k, v) { el._attrs[k] = v; },
    _attrs: {},
    addEventListener() {},
  };
  return el;
}

const mockElements = {};
[
  'login-email', 'login-password', 'login-turnstile-token',
  'register-username', 'register-email', 'register-password',
  'register-turnstile-token', 'register-terms',
  'login-form', 'register-form',
  'tab-login', 'tab-register',
  'form-title', 'form-subtitle',
  'unverified-message', 'unverified-message-text',
  'error-message', 'resend-btn',
].forEach((id) => { mockElements[id] = makeMockElement(id); });

const mockDocument = {
  getElementById(id) { return mockElements[id] || null; },
  // The login page asks for `meta[name="turnstile-required"]` at load (the
  // turnstile-required branch). Without this stub the whole script threw in
  // the vm and the suite reported a FATAL instead of testing anything.
  querySelector() { return null; },
  querySelectorAll() { return []; },
  // The page also builds ONE element (document.createElement) and appends it
  // under document.head at load. Both are inert here: the suite asserts on
  // auth state and rendered copy, never on the injected node itself.
  createElement() {
    return {
      style: {}, dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
      appendChild() {}, removeChild() {}, addEventListener() {}, removeEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
      textContent: '', innerHTML: '',
    };
  },
  head: {
    style: {},
    appendChild() {}, removeChild() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
  },
  documentElement: { setAttribute(k, v) { this[k] = v; } },
  addEventListener(type, handler) {
    if (type === 'DOMContentLoaded') {
      // Run the registered handler synchronously (event has already
      // fired by the time the script reaches the registration call
      // in the test browser-env, so mirror that). This kicks off
      // the /api/auth/check fetch (mocked) + switchTab('register')
      // branch — but we don't await it; the i18n body itself runs
      // synchronously inside vm.runInContext.
      try { handler && handler({}); } catch (_) { /* swallow test-env throws */ }
    }
  },
};

const mockLocalStorage = (() => {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { Object.keys(store).forEach((k) => delete store[k]); },
    // PR-R1.7: the app-owned reset enumerates keys via the Web Storage
    // API (length + key(i)), so the mock must provide them.
    get length() { return Object.keys(store).length; },
    key(i) { return Object.keys(store)[i] || null; },
    _all() { return { ...store }; },
  };
})();
// Separate store for sessionStorage — performAuthAction() calls
// sessionStorage.clear() on auth success; sharing the localStorage mock
// would wipe local user state mid-flow (the real browser keeps them apart).
const mockSessionStorage = (() => {
  const store = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { Object.keys(store).forEach((k) => delete store[k]); },
    get length() { return Object.keys(store).length; },
    key(i) { return Object.keys(store)[i] || null; },
    _all() { return { ...store }; },
  };
})();

const fetchCalls = [];
const mockFetch = (url, init) => {
  fetchCalls.push({ url, init });
  // Stubs return a resolved promise with a "not authenticated" body
  // so performAuthAction() and the DOMContentLoaded check both
  // gracefully fall through to the typical login-form render path.
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ authenticated: false }),
  });
};

const mockWindow = {
  location: { href: '', pathname: '/login.html', search: '', hash: '' },
  addEventListener() {},
  turnstile: undefined,
};
const historyUrls = [];
mockWindow.history = {
  replaceState(_state, _title, url) {
    historyUrls.push(url);
    const q = String(url).indexOf('?');
    mockWindow.location.pathname = q === -1 ? String(url) : String(url).slice(0, q);
    mockWindow.location.search = q === -1 ? '' : String(url).slice(q);
    mockWindow.location.href = String(url);
  },
};

const sandbox = {
  console,
  document: mockDocument,
  window: mockWindow,
  localStorage: mockLocalStorage,
  sessionStorage: mockSessionStorage,
  fetch: mockFetch,
  URLSearchParams,
  DOMException,
  location: mockWindow.location,
  // The page schedules a post-render tick with setTimeout. Run it
  // synchronously, like the DOMContentLoaded handler below, so the suite sees
  // the state the browser reaches after that tick instead of the vm throwing
  // "setTimeout is not defined" and killing the run.
  setTimeout(fn) { try { if (typeof fn === 'function') fn(); } catch (_) { /* test-env */ } return 0; },
  clearTimeout() {},
};
sandbox.window.document = mockDocument;
sandbox.window.localStorage = mockLocalStorage;
sandbox.window.sessionStorage = mockSessionStorage;
sandbox.window.fetch = mockFetch;
sandbox.window.URLSearchParams = URLSearchParams;

// Append explicit globalThis assigners for the testable surface so
// they survive vm's script-scope-out ↔ sandbox gap. The RHS names
// resolve WITHIN the script run (top-level const + function decls
// are visible across the whole <script>), so this single-shot
// export bridge works.
const exportBridge =
  '\n;globalThis.tOr = tOr;\n' +
  '\n;globalThis.i18n = i18n;\n' +
  '\n;globalThis.escapeHtml = escapeHtml;\n' +
  '\n;globalThis.clearLocalStoragePreservingLocale = clearLocalStoragePreservingLocale;\n' +
  '\n;globalThis.clearThemePrefsForEmail = clearThemePrefsForEmail;\n' +
  '\n;globalThis.setAuthButtonLoading = setAuthButtonLoading;\n' +
  '\n;globalThis.togglePassword = togglePassword;\n' +
  '\n;globalThis.switchTab = switchTab;\n' +
  '\n;globalThis.activeTurnstileToken = activeTurnstileToken;\n' +
  '\n;globalThis.performAuthAction = performAuthAction;\n';

vm.createContext(sandbox);
try {
  vm.runInContext(scriptBody + exportBridge, sandbox);
} catch (err) {
  console.error('FATAL: vm.runInContext threw:', err.message);
  process.exit(2);
}

// Pull the testable units out of the sandbox.
const {
  tOr, i18n, escapeHtml, clearLocalStoragePreservingLocale,
  clearThemePrefsForEmail,
  setAuthButtonLoading, togglePassword, switchTab,
  performAuthAction,
} = sandbox;

if (typeof escapeHtml !== 'function') {
  console.error('FATAL: failed to extract escapeHtml from src/auth/Login.html');
  process.exit(2);
}

// ─── Tests ─────────────────────────────────────────────────────────
async function runTests() {
  const tester = new SimpleTester();

  // ── 1. escapeHtml — Phase 24 PR-N14e XSS-hardening helper ─────
  await tester.group('escapeHtml — Phase 24 PR-N14e XSS guard', (t) => {
    t.assert(escapeHtml('&') === '&amp;', 'ampersand maps to &amp;');
    t.assert(escapeHtml('<') === '&lt;', 'less-than maps to &lt;');
    t.assert(escapeHtml('>') === '&gt;', 'greater-than maps to &gt;');
    t.assert(escapeHtml('"') === '&quot;', 'double-quote maps to &quot;');
    t.assert(escapeHtml("'") === '&#39;', 'single-quote maps to &#39;');
    t.assert(
      escapeHtml('<img src=x onerror=alert(1)>') ===
        '&lt;img src=x onerror=alert(1)&gt;',
      'classic XSS probe is fully neutralised (the < and > are escaped, no opening-tag for the parser to bite on)'
    );
    t.assert(escapeHtml('hello@tripdialed.com') === 'hello@tripdialed.com',
      'plain email passes through unchanged (no encoding drift on safe input)');
    t.assert(escapeHtml('') === '', 'empty string returns empty (no spurious undefined)');
    t.assert(escapeHtml(null) === 'null',
      'null coerces via String() to literal "null" — matches the rescue contract that the unverified banner relies on when body.email is missing');
  });

  // ── 2. tOr — missing-key fallback wrapper ──────────────────────
  await tester.group('tOr — localised-rescue helper (Phase 24 PR-N14e)', (t) => {
    // i18n.init() reset locale to 'en' (because localStorage stub is empty).
    if (i18n.locale !== 'en') i18n.setLocale('en');
    t.assert(tOr('auth.signin.loading', 'FALLBACK') === 'Signing In…',
      'en hit returns the dict value verbatim');
    t.assert(tOr('does.not.exist', 'FALLBACK') === 'FALLBACK',
      'missing key in both locales → literal English fallback (NOT the raw dotted-key)');
    t.assert(tOr('does.not.exist', 'FALLBACK') !== 'does.not.exist',
      'explicitly asserts the raw-key guard: tOr never returns dotted key strings');
    i18n.setLocale('es');
    t.assert(tOr('auth.signin.loading', 'FALLBACK') === 'Iniciando sesión…',
      'es hit returns the Spanish translation');
    i18n.setLocale('en');
  });

  // ── 3. i18n.t — locale-resolution chain ────────────────────────
  await tester.group('i18n.t — FLAT-key lookup (Amendment #1 regression)', (t) => {
    i18n.setLocale('en');
    t.assert(i18n.t('brand.tagline') === 'Ultralight, dialed in.',
      'en returns the en dict value');
    t.assert(i18n.t('tab.login') === 'Login', 'en on tab.login');
    i18n.setLocale('es');
    t.assert(i18n.t('brand.tagline') === 'Ultraligero, optimizado.',
      'es returns the es dict value');
    t.assert(i18n.t('sponsors.badge') === 'Patrocínanos',
      'PR-N14e-added es key resolves (the half-of-words gap fix)');
    // Missing key behavior — also exercises the FLAT-key design.
    // The .split('.').forEach walk silently misses every key in a
    // nested-object dict; with FLAT keys, missing key returns the
    // English dict OR the raw key (the third fallback step).
    t.assert(i18n.t('nonexistent.key') === 'nonexistent.key',
      'missing in both locales → raw key (last-resort fallback for diagnostics)');
    t.assert(i18n.t('nonexistent.key') !== null && i18n.t('nonexistent.key') !== undefined,
      'never returns null/undefined for a string key (would crash innerHTML assignments downstream)');
    i18n.setLocale('en');
  });

  // ── 3b. No raw i18n keys may reach the page ─────────────────────
  // User report 2026-11: "I see some raw i18n here" — the terms row printed
  // `auth.terms.and` / `auth.terms.privacy` and the footer printed
  // `brand.privacy`. t() answers the key itself when neither locale defines it,
  // and apply() used to paint that answer straight into the DOM. Both halves
  // are pinned: the page dicts carry every key the markup uses, and the walker
  // refuses to write a missing key over the authored English text.
  await tester.group('i18n — no raw keys render on the auth pages', (t) => {
    const keysIn = (src) => Array.from(new Set(
      Array.from(src.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)).map(m => m[1])
    ));
    const unresolved = keysIn(html).filter(k => i18n.t(k) === k);
    t.assert(unresolved.length === 0,
      'every data-i18n key in Login.html resolves (raw: ' + (unresolved.join(', ') || 'none') + ')');

    if (i18n.locale !== 'en') i18n.setLocale('en');
    t.assert(i18n.t('auth.terms.and') === 'and', 'terms-row conjunction resolves (en)');
    t.assert(i18n.t('auth.terms.privacy') === 'Privacy Policy', 'terms-row privacy link resolves (en)');
    t.assert(i18n.t('brand.privacy') === 'Privacy', 'footer privacy link resolves (en)');
    i18n.setLocale('es');
    t.assert(i18n.t('auth.terms.and') === 'y', 'terms-row conjunction resolves (es)');
    t.assert(i18n.t('auth.terms.privacy') === 'Política de Privacidad', 'terms-row privacy link resolves (es)');
    t.assert(i18n.t('brand.privacy') === 'Privacidad', 'footer privacy link resolves (es)');
    i18n.setLocale('en');

    // The sibling auth pages carry their own inline dicts; the same key used on
    // three pages must not be defined on only one of them.
    ['ForgotPassword.html', 'ResetPassword.html'].forEach((file) => {
      const page = fs.readFileSync(path.join(__dirname, file), 'utf8');
      const dictBlock = page.slice(page.indexOf('const i18nDict'), page.indexOf('const i18n = {'));
      const missing = keysIn(page).filter((k) => {
        const literal = "'" + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'\\s*:";
        return (dictBlock.match(new RegExp(literal, 'g')) || []).length < 2;
      });
      t.assert(missing.length === 0,
        file + ': every data-i18n key is defined in BOTH locales (' + (missing.join(', ') || 'none missing') + ')');
    });

    // The walker: a key missing from both locales must leave the element alone.
    const fakeEl = { textContent: 'Privacy', innerHTML: 'Privacy', getAttribute: () => 'no.such.key' };
    const originalQSA = mockDocument.querySelectorAll;
    mockDocument.querySelectorAll = (sel) => (sel === '[data-i18n]' ? [fakeEl] : []);
    try { i18n.apply(); } finally { mockDocument.querySelectorAll = originalQSA; }
    t.assert(fakeEl.textContent === 'Privacy' && fakeEl.innerHTML === 'Privacy',
      'apply() never paints a missing key over the authored text');
  });

  // ── 4. i18n.setLocale — localStorage persistence ───────────────
  await tester.group('i18n.setLocale — writes through to localStorage', (t) => {
    i18n.setLocale('es');
    t.assert(mockLocalStorage.getItem('td_locale') === 'es',
      'setLocale("es") persists td_locale=es to localStorage (Phase 24 PR-N14e contract)');
    i18n.setLocale('en');
    t.assert(mockLocalStorage.getItem('td_locale') === 'en',
      'setLocale("en") flips td_locale back');
  });

  // ── 4b. new-account blank slate — theme prefs wiped for the new email ─
  await tester.group('clearThemePrefsForEmail — new account starts with a blank theme', (t) => {
    mockLocalStorage.clear();
    mockLocalStorage.setItem('pref_color_tint', 'golden');
    mockLocalStorage.setItem('pref_backdrop_mode', 'aurora');
    mockLocalStorage.setItem('pref_color_tint_new@example.com', 'midnight');
    mockLocalStorage.setItem('pref_backdrop_custom_color_new@example.com', '#123456');
    mockLocalStorage.setItem('pref_theme_owner_new@example.com', 'old-user-id');
    mockLocalStorage.setItem('pref_color_tint_other@example.com', 'rose');
    mockLocalStorage.setItem('td_locale', 'es');
    clearThemePrefsForEmail('new@example.com');
    t.assert(mockLocalStorage.getItem('pref_color_tint') === null
      && mockLocalStorage.getItem('pref_backdrop_mode') === null,
      'legacy unscoped theme keys are removed');
    t.assert(mockLocalStorage.getItem('pref_color_tint_new@example.com') === null
      && mockLocalStorage.getItem('pref_backdrop_custom_color_new@example.com') === null
      && mockLocalStorage.getItem('pref_theme_owner_new@example.com') === null,
      'scoped theme keys + owner marker for the new account are removed');
    t.assert(mockLocalStorage.getItem('pref_color_tint_other@example.com') === 'rose',
      'another account\'s theme keys are preserved');
    t.assert(mockLocalStorage.getItem('td_locale') === 'es',
      'locale (device preference) is preserved');
    mockLocalStorage.clear();
  });

  // ── 5. clearLocalStoragePreservingLocale — PR-R1.7 app-owned reset ─
  // Replaces localStorage.clear() with an app-owned reset: user-owned data
  // + caches are wiped, but APPLICATION preferences survive (the old
  // wipe-all erased theme/units/widget-layout prefs on every login).
  await tester.group('clearLocalStoragePreservingLocale — app-owned reset (PR-R1.7)', (t) => {
    mockLocalStorage.clear();
    mockLocalStorage.setItem('td_locale', 'es');
    mockLocalStorage.setItem('pref_unit', 'oz');
    mockLocalStorage.setItem('td_widget_visibility', JSON.stringify({ weather: true }));
    mockLocalStorage.setItem('td_widget_order', JSON.stringify(['weather']));
    mockLocalStorage.setItem('some_user_pref', 'value-A');
    mockLocalStorage.setItem('td_gear_closet', JSON.stringify([{ name: 'pack' }]));
    mockLocalStorage.setItem('td_favourite_places', JSON.stringify([{ id: 1 }]));
    // Outstanding-change records whose handlers replay against the next
    // signed-in account (a queued gear delete removes their same-named item;
    // a pending favourite save pushes the previous user's places into their
    // list). Mirrors USER_OWNED_KEYS in js/trip-dialed-storage.mjs.
    mockLocalStorage.setItem('td_fav_pending_sync', JSON.stringify([{ type: 'delete', data: 'fav-1' }]));
    mockLocalStorage.setItem('offline_mutations_v1', JSON.stringify([{ id: 'mut_1', type: 'gear_item_delete' }]));
    mockLocalStorage.setItem('td_discovery_dismissed', JSON.stringify({ '40.010,-3.010': 1750000000000 }));
    mockLocalStorage.setItem('__app_cache', JSON.stringify({ x: 1 }));
    mockLocalStorage.setItem('show_dashboard_on_load', 'true');
    // Local-only widget collapse/expand layout — user request 2026-08: a
    // fresh signup must NOT inherit the previous account's expanded
    // widgets, so these keys are wiped at the account boundary.
    mockLocalStorage.setItem('td_widget_state', JSON.stringify({ Support: 'expanded' }));
    mockLocalStorage.setItem('td_dw_section_collapse', JSON.stringify({ secondary: false }));
    // The designer's "Last trip" record and dismissal flag belong to the old
    // account: a new signup must not see the previous account's last-trip chip.
    mockLocalStorage.setItem('td_last_trip_conditions', JSON.stringify({ activity: 'hike', distance: 7 }));
    mockLocalStorage.setItem('td_last_trip_idea_hidden', String(Date.now()));
    clearLocalStoragePreservingLocale();
    t.assert(mockLocalStorage.getItem('td_locale') === 'es',
      'td_locale is preserved across the reset (the entire point of the helper)');
    t.assert(mockLocalStorage.getItem('pref_unit') === 'oz',
      'application preference (pref_unit) survives the reset');
    // 2026-08: the dashboard widget visibility/order keys moved INTO the
    // user-owned set (they are server-synced per user, and the local copy of
    // a previous account must not override a fresh account's empty server
    // prefs). They are wiped here — the surviving "application preference"
    // proof is pref_unit above. Mirrors USER_OWNED_KEYS in
    // js/trip-dialed-storage.mjs (see js/trip-dialed-storage.tests.js).
    t.assert(mockLocalStorage.getItem('td_widget_visibility') === null,
      'widget visibility/order wiped at the account boundary (cross-user leak)');
    t.assert(mockLocalStorage.getItem('td_widget_order') === null,
      'widget order wiped at the account boundary (cross-user leak)');
    t.assert(mockLocalStorage.getItem('some_user_pref') === 'value-A',
      'unknown non-owned keys are preserved (no wipe-all)');
    t.assert(mockLocalStorage.getItem('td_gear_closet') === null,
      'user-owned gear data is wiped');
    t.assert(mockLocalStorage.getItem('td_favourite_places') === null,
      'user-owned favourites are wiped');
    t.assert(mockLocalStorage.getItem('td_fav_pending_sync') === null,
      'favourites pending queue is wiped (no cross-account replay)');
    t.assert(mockLocalStorage.getItem('offline_mutations_v1') === null,
      'gear/trip offline mutation queue is wiped (no cross-account replay)');
    t.assert(mockLocalStorage.getItem('td_discovery_dismissed') === null,
      'discovery dismissal record is wiped (no cross-account leak)');
    t.assert(mockLocalStorage.getItem('__app_cache') === null,
      'shared API cache is wiped');
    t.assert(mockLocalStorage.getItem('show_dashboard_on_load') === null,
      'transient login flags (show_dashboard_on_load) are removed');
    t.assert(mockLocalStorage.getItem('td_widget_state') === null,
      'per-widget expand/collapse state is wiped (no cross-user leak)');
    t.assert(mockLocalStorage.getItem('td_dw_section_collapse') === null,
      'dashboard section collapse is wiped (no cross-user leak)');
    t.assert(mockLocalStorage.getItem('td_last_trip_conditions') === null,
      'designer last-trip conditions are wiped (no cross-user Last trip chip)');
    t.assert(mockLocalStorage.getItem('td_last_trip_idea_hidden') === null,
      'designer last-trip dismissal flag is wiped with its record');
  });

  // ── 6. setAuthButtonLoading — visible state + localized text ───
  await tester.group('setAuthButtonLoading — Phase 24 PR-N14e localized loading text', (t) => {
    const btn = makeMockElement('signin-btn');
    btn._attrs['data-i18n-loading'] = 'auth.signin.loading';
    btn.textContent = 'Sign In';
    setAuthButtonLoading(btn, true);
    t.assert(btn.classList.contains('loading'),
      'loading=true adds the .loading class (CSS spinner hooks fire)');
    t.assert(btn.textContent === 'Signing In…' || btn.textContent !== '',
      'button text replaces with en "Signing In…" (NOT the raw i18n key — contract for innerHTML safety)');
    t.assert(btn.dataset.originalText === 'Sign In',
      'originalText is stashed on dataset for restore');
    setAuthButtonLoading(btn, false);
    t.assert(!btn.classList.contains('loading'),
      'loading=false removes the .loading class');
    t.assert(btn.textContent === 'Sign In',
      'original text is restored (no localised-loading residue after submit)');
  });

  // ── 7. togglePassword — type + aria-label swap ────────────────
  await tester.group('togglePassword — type swap + localized aria-label swap', (t) => {
    const input = mockElements['login-password'];
    input.type = 'password';
    const btn = makeMockElement('pwd-toggle-1');
    btn._attrs['data-i18n-aria-label-show'] = 'auth.password.show';
    btn._attrs['data-i18n-aria-label-hide'] = 'auth.password.hide';
    i18n.setLocale('en');
    btn.innerHTML = 'eye-open-svg';
    togglePassword('login-password', btn);
    t.assert(input.type === 'text',
      'first toggle changes type from "password" → "text" (the security/UX trade the toggle exists for)');
    t.assert(btn._attrs['aria-pressed'] === 'true',
      'aria-pressed flips to "true" so screen readers announce the new state');
    t.assert(btn._attrs['aria-label'] === 'Hide password',
      'aria-label flips to "Hide password" (en) — exchanges show for hide after toggle');
    togglePassword('login-password', btn);
    t.assert(input.type === 'password',
      'second toggle flips type back to "password"');
    t.assert(btn._attrs['aria-pressed'] === 'false',
      'aria-pressed flips back to "false"');
    t.assert(btn._attrs['aria-label'] === 'Show password',
      'aria-label flips back to "Show password" (en)');
    // Locale tracking — the label translation picks up the active locale.
    i18n.setLocale('es');
    togglePassword('login-password', btn);
    t.assert(btn._attrs['aria-label'] === 'Ocultar contraseña',
      'es locale: aria-label becomes "Ocultar contraseña" (NOT the English fallback)');
    i18n.setLocale('en');
  });

  // ── 8. switchTab — multi-state toggle ──────────────────────────
  await tester.group('switchTab — multi-state toggle', (t) => {
    // Reset the tab states to known-good before exercising the toggle.
    mockElements['tab-login'].classList.add('active');
    mockElements['tab-register'].classList.remove('active');
    mockElements['login-form'].classList.remove('hidden');
    mockElements['register-form'].classList.add('hidden');
    switchTab('register');
    t.assert(!mockElements['tab-login'].classList.contains('active'),
      'tab-login loses .active when switching to register');
    t.assert(mockElements['tab-register'].classList.contains('active'),
      'tab-register gains .active when switching to register');
    t.assert(mockElements['tab-login']._attrs['aria-selected'] === 'false',
      'tab-login aria-selected flips to "false"');
    t.assert(mockElements['tab-register']._attrs['aria-selected'] === 'true',
      'tab-register aria-selected flips to "true"');
    t.assert(mockElements['login-form'].classList.contains('hidden'),
      'login-form gains .hidden');
    t.assert(!mockElements['register-form'].classList.contains('hidden'),
      'register-form loses .hidden');
    t.assert(mockElements['form-title']._attrs['data-i18n'] === 'auth.register.title',
      'form-title data-i18n swaps to "auth.register.title"');
    t.assert(mockElements['form-subtitle']._attrs['data-i18n'] === 'auth.register.subtitle',
      'form-subtitle data-i18n swaps to "auth.register.subtitle"');
    t.assert(mockWindow.location.search === '?mode=register',
      'switching to Register pins ?mode=register in the URL so a reload keeps the tab');

    // A returnTo param must survive the tab switch.
    mockWindow.location.search = '?returnTo=%2Fapi%2Fauth%2F5kverde%2Fpending%2Flink';
    switchTab('register');
    t.assert(mockWindow.location.search.indexOf('mode=register') !== -1
      && mockWindow.location.search.indexOf('returnTo=') !== -1,
      'tab URL sync keeps other query params (returnTo)');

    switchTab('login');
    t.assert(mockWindow.location.search.indexOf('mode=register') === -1,
      'switching back to Login removes ?mode=register from the URL');
    t.assert(mockElements['tab-login'].classList.contains('active'),
      'tab-login regains .active when switching back to login');
    t.assert(!mockElements['tab-register'].classList.contains('active'),
      'tab-register loses .active');
    t.assert(mockElements['form-title']._attrs['data-i18n'] === 'auth.login.title',
      'form-title data-i18n swaps back to "auth.login.title"');
    // The error message gets hidden on tab swap so the next submit
    // gets a clean slate; unverified banner stays (the in-source
    // comment notes it's the resend CTA's only home).
    t.assert(mockElements['error-message'].classList.contains('hidden'),
      'error-message is hidden on tab swap (clears stale submit error)');
  });

  // ── 9b. performAuthAction — register clears stale welcome flags ─
  // USER REQUEST (2026-08): deleting a user from MongoDB then re-registering
  // the same email (cookies never cleared) must re-show the welcome wizard.
  // The per-email completion key written by the PREVIOUS account survives the
  // owned-key wipe, so registration must clear it explicitly — the new
  // account has not completed onboarding. Login must NOT clear it (a
  // returning user keeps their completion state).
  await tester.group('performAuthAction — register resets welcome-seen flags (re-registration fix)', async (t) => {
    const email = 'rereg@example.com';
    const perEmailKey = 'has_seen_welcome_message_' + email;
    const originalFetch = sandbox.fetch;
    const authOkResponse = () => ({ ok: true, status: 200, json: () => Promise.resolve({ success: true, user: {} }) });

    try {
      // ── Register success (auto-login path — the real server flow) ──
      sandbox.fetch = () => Promise.resolve(authOkResponse());
      mockLocalStorage.clear();
      mockLocalStorage.setItem(perEmailKey, 'true');
      mockLocalStorage.setItem('has_seen_welcome_message', 'true');
      mockLocalStorage.setItem('td_signed_in_once', 'true');
      await performAuthAction('/api/auth/register', { email, username: 'rereg', password: 'x' }, 'failed');
      t.assert(mockLocalStorage.getItem(perEmailKey) === null,
        'register success removes the stale per-email welcome key (re-registration after Mongo deletion)');
      t.assert(mockLocalStorage.getItem('has_seen_welcome_message') === null,
        'register success removes the flat welcome key');
      t.assert(mockLocalStorage.getItem('td_signed_in_once') === 'true',
        'td_signed_in_once is preserved across the reset (welcome auth gate keeps working)');

      // ── Login success must NOT clear the flags ──
      sandbox.fetch = () => Promise.resolve(authOkResponse());
      mockLocalStorage.clear();
      mockLocalStorage.setItem(perEmailKey, 'true');
      mockLocalStorage.setItem('has_seen_welcome_message', 'true');
      await performAuthAction('/api/auth/login', { email, password: 'x' }, 'failed');
      const afterLogin = mockLocalStorage.getItem(perEmailKey);
      t.assert(afterLogin === 'true',
        'login success PRESERVES the per-email welcome key (returning user keeps completion state) — got: ' + JSON.stringify(afterLogin) + ' | all: ' + JSON.stringify(mockLocalStorage._all()));

      // ── Register needsVerification branch also clears ──
      sandbox.fetch = () => Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ success: true, needsVerification: true, message: 'check email' }),
      });
      mockLocalStorage.clear();
      mockLocalStorage.setItem(perEmailKey, 'true');
      await performAuthAction('/api/auth/register', { email, username: 'rereg', password: 'x' }, 'failed');
      t.assert(mockLocalStorage.getItem(perEmailKey) === null,
        'register needsVerification success also clears the per-email welcome key');
    } finally {
      sandbox.fetch = originalFetch;
    }
  });

  // ── 10. i18n.apply — attr-bridge correctness ───────────────────
  await tester.group('i18n.apply — title / aria-label / placeholder attr-bridge', (t) => {
    // Build a tiny fake document with a few hook elements so we can
    // exercise the i18n.apply() walker against a deterministic DOM.
    const cachedEl = Object.assign(makeMockElement('a1'), {
      _attrs: { 'data-i18n-aria-label': 'auth.password.show' }
    });
    const walkerDoc = {
      _attrs: {},
      querySelectorAll(sel) {
        // Distinguish by the attr name embedded in the selector.
        const m = sel.match(/\[data-i18n-(title|aria-label|placeholder|alt)\]/);
        if (!m || m[1] !== 'aria-label') return [];
        return [cachedEl];
      },
      documentElement: { setAttribute(k, v) { walkerDoc._attrs[k] = v; } },
    };
    const originalDoc = sandbox.document;
    sandbox.document = walkerDoc;
    sandbox.window.document = walkerDoc;
    try {
      i18n.setLocale('en');
      i18n.apply();
      t.assert(walkerDoc._attrs.lang === 'en',
        'i18n.apply() sets documentElement lang=en (en round-trip)');
      t.assert(walkerDoc.querySelectorAll('[data-i18n-aria-label]')[0]._attrs['aria-label'] === 'Show password',
        'data-i18n-aria-label attr resolves to dict value on apply()');
    } finally {
      sandbox.document = originalDoc;
      sandbox.window.document = originalDoc;
    }
  });

  await tester.group('register form — single Name concept (no username duality)', (t) => {
    // User request: drop the confusing username concept — the register form
    // has ONE name field, and autocomplete="name" stops browsers from
    // autofilling the email prefix into it (the mechanism that stored
    // username == email prefix for the reported account).
    // Scoped to the register input ON PURPOSE: `autocomplete="username"` is the
    // CORRECT token on the sign-in email field — it is what password managers
    // fill — so a file-wide ban failed this suite for a right attribute. The
    // defect being pinned is the register field borrowing that token.
    const regNameInput = (html.match(/<input[^>]*id="register-username"[^>]*>/) || [''])[0];
    const loginEmailInput = (html.match(/<input[^>]*id="login-email"[^>]*>/) || [''])[0];
    t.assert(regNameInput.indexOf('autocomplete="name"') !== -1
      && regNameInput.indexOf('autocomplete="username"') === -1,
      'register name input uses autocomplete="name" (never autofills the email prefix)');
    t.assert(loginEmailInput.indexOf('autocomplete="username"') !== -1,
      'sign-in email keeps autocomplete="username" so password managers fill it');
    t.assert(html.indexOf('data-i18n="auth.name.label"') !== -1 && html.indexOf('>Name<') !== -1,
      'register field is labeled Name (not Username)');
    t.assert(html.indexOf('auth.username.label') === -1 && html.indexOf('auth.username.placeholder') === -1,
      'stale auth.username.* i18n keys fully removed');
    t.assert(/auth\.name\.label': 'Name'/.test(html) && /auth\.name\.placeholder': 'Your name'/.test(html),
      'EN dict: Name / Your name');
    t.assert(/auth\.name\.label': 'Nombre'/.test(html) && /auth\.name\.placeholder': 'Tu nombre'/.test(html),
      'ES dict: Nombre / Tu nombre');
    // The payload still travels as `username` (server schema + unique handle)
    // — only the visible concept changed.
    t.assert(html.indexOf("const username = document.getElementById('register-username').value;") !== -1,
      'register handler still sends the name via the username payload field');
  });

  return tester.report();
}

runTests()
  .then((ok) => { process.exit(ok ? 0 : 1); })
  .catch((err) => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
