/**
 * js/i18n-bridge.tests.js — Phase 24 PR-N14d.
 *
 * Happy-path companion tests for js/i18n-bridge.mjs (the standalone
 * i18n attr-bridge walker extracted in PR-N14d to give Dialog.html
 * a single-line activation pathway for the [data-i18n-*] hooks on
 * the GAS-injected Onboarding fragments). Required by the §9.3
 * "unit-test on extraction day" rule (codified in
 * scripts/audit-test-coverage.mjs) so the new module doesn't appear
 * as a MEDIUM-risk uncovered file.
 *
 * Scope:
 *   - lookupKey: en/es locale-resolve with English fallback; raw-key
 *     return when missing in both (the i18n walker convention that
 *     gate downstream setAttribute).
 *   - applyI18nBridge: walks [data-i18n-title/aria-label/placeholder/alt]
 *     elements, resolves each via dict, only setAttribute-s when
 *     translated value differs from raw key (missing-key guard).
 *   - Cross-hook uniformity: setAttribute works identically for
 *     title / aria-label / placeholder / alt (HTML element types).
 *   - Edge cases: empty doc / missing dict / unsupported locale.
 *
 * Test execution uses `node:test` + `node:assert/strict` (matches the
 * audit-window-namespace test setup for js/shared-modal/utils.tests.js).
 * No jsdom dependency — we use a tiny in-memory tag-stripper for the
 * minimal DOM behaviour we exercise (querySelectorAll + getAttribute +
 * setAttribute). The DOM stub is intentionally tiny (not jsdom) so
 * the test stays fast and side-effect free; the production walker is
 * exercised here against the same contract it sees in a real browser,
 * minus any non-i18n DOM-layer concerns.
 */

'use strict';

const path = require('path');

(async () => {
  let passed = 0;
  let failed = 0;
  const failures = [];

  function ok(cond, msg) {
    if (cond) {
      passed++;
      console.log('  ✓', msg);
    } else {
      failed++;
      failures.push(msg);
      console.log('  ✗', msg);
    }
  }

  // Tiny DOM stub — enough to exercise querySelectorAll + getAttribute
  // + setAttribute as the walker uses them. Keeps the test jsdom-free.
  class StubElement {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.attributes = {};
      for (const k of Object.keys(attrs)) this.attributes[k] = String(attrs[k]);
    }
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attributes, name)
        ? this.attributes[name]
        : null;
    }
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
  }

  function makeDoc(elements) {
    const attrHooks = ['title', 'aria-label', 'placeholder', 'alt'];
    const builtElements = (elements || []).map((e) => {
      if (e instanceof StubElement) return e;
      // Plain object → construct StubElement. Caller may pass
      // { tag, data-i18n-title: 'key', ... } pattern.
      const el = new StubElement(e.tag || 'div');
      for (const k of Object.keys(e)) {
        if (k !== 'tag') el.attributes[k] = e[k];
      }
      return el;
    });
    return {
      querySelectorAll(selector) {
        // Plain `[data-i18n]` (textContent walker) — no attr hook.
        if (selector === '[data-i18n]') {
          return builtElements.filter((el) =>
            Object.prototype.hasOwnProperty.call(el.attributes, 'data-i18n')
          );
        }
        // Match `[data-i18n-<attr>]` exactly — the walker's selector shape.
        const m = selector.match(/^\[data-i18n-([a-z-]+)\]$/);
        if (!m) return [];
        const hook = m[1];
        if (!attrHooks.includes(hook)) return [];
        const hookAttr = `data-i18n-${hook}`;
        return builtElements.filter((el) =>
          Object.prototype.hasOwnProperty.call(el.attributes, hookAttr)
        );
      }
    };
  }

  try {
    // Dynamic import — Node 14+ supports `import()` from CJS, which is
    // the only way to load an ESM module from a CJS test without
    // adding a sub-`package.json`. The .mjs extension on the target
    // file tells Node to parse it as ESM regardless of the directory's
    // package.json (the root has no `type` field, so .js would default
    // to CJS).
    const bridge = await import(
      'file://' + path.join(__dirname, 'i18n-bridge.mjs')
    );

    // ── lookupKey: locale-resolve with English fallback ────────────
    ok(typeof bridge.lookupKey === 'function', 'lookupKey is exported');

    {
      const dict = { en: { foo: 'FOO-en' }, es: { foo: 'FOO-es' } };
      ok(bridge.lookupKey('foo', dict, 'en') === 'FOO-en',
        'lookupKey returns en value when locale=en');
      ok(bridge.lookupKey('foo', dict, 'es') === 'FOO-es',
        'lookupKey returns es value when locale=es');
    }

    {
      const dict = { en: { foo: 'FOO-en' } /* es missing */ };
      ok(bridge.lookupKey('foo', dict, 'es') === 'FOO-en',
        'lookupKey falls back to English when locale key missing');
    }

    {
      const dict = { en: {}, es: {} };
      ok(bridge.lookupKey('absent', dict, 'es') === 'absent',
        'lookupKey returns raw key when missing in both locales');
    }

    {
      const dict = null;
      ok(bridge.lookupKey('foo', dict, 'en') === 'foo',
        'lookupKey tolerates null/undefined dict');
    }

    // ── applyI18nBridge: attribute walking ──────────────────────────
    ok(typeof bridge.applyI18nBridge === 'function', 'applyI18nBridge is exported');

    {
      // aria-label resolves to Spanish when locale=es.
      const el = new StubElement('div', { 'data-i18n-aria-label': 'foo', 'aria-label': 'FOO-en-fallback' });
      const doc = makeDoc([el]);
      bridge.applyI18nBridge(doc, { en: { foo: 'FOO-en' }, es: { foo: 'FOO-es' } }, 'es');
      ok(el.getAttribute('aria-label') === 'FOO-es',
        'aria-label flips to es when dict has es value');
    }

    {
      // title flips too — same shape, different hook.
      const el = new StubElement('div', { 'data-i18n-title': 'foo', title: 'FOO-en-fallback' });
      const doc = makeDoc([el]);
      bridge.applyI18nBridge(doc, { en: { foo: 'FOO-en' }, es: { foo: 'FOO-es' } }, 'es');
      ok(el.getAttribute('title') === 'FOO-es',
        'title flips to es when dict has es value');
    }

    {
      // placeholder + alt exercise the remaining hook types.
      const inp = new StubElement('input', { 'data-i18n-placeholder': 'foo', placeholder: 'FOO-en-fallback' });
      const img = new StubElement('img', { 'data-i18n-alt': 'foo', alt: 'FOO-en-fallback' });
      const doc = makeDoc([inp, img]);
      bridge.applyI18nBridge(doc, { en: { foo: 'FOO-en' }, es: { foo: 'FOO-es' } }, 'es');
      ok(inp.getAttribute('placeholder') === 'FOO-es', 'placeholder flips to es');
      ok(img.getAttribute('alt') === 'FOO-es', 'alt flips to es');
    }

    {
      // Missing-key guard: dict lacks the key in both locales.
      // t()/lookupKey returns the raw key; walker must NOT setAttribute.
      const el = new StubElement('div', { 'data-i18n-aria-label': 'absent', 'aria-label': 'HARDCODED-EN' });
      const doc = makeDoc([el]);
      bridge.applyI18nBridge(doc, { en: {}, es: {} }, 'es');
      ok(el.getAttribute('aria-label') === 'HARDCODED-EN',
        'hardcoded English fallback attr stays in place when key missing');
    }

    {
      // English-only locale present: walker resolves to en even when
      // locale=es (the fallback contract).
      const el = new StubElement('div', { 'data-i18n-aria-label': 'foo', 'aria-label': 'placeholder' });
      const doc = makeDoc([el]);
      bridge.applyI18nBridge(doc, { en: { foo: 'FOO-en' } /* es missing */ }, 'es');
      ok(el.getAttribute('aria-label') === 'FOO-en',
        'English-only dict still resolves when locale=es');
    }

    {
      // Multiple elements with mixed hooks + mixed key presence.
      const el1 = new StubElement('div', { 'data-i18n-aria-label': 'foo', 'aria-label': '' });
      const el2 = new StubElement('div', { 'data-i18n-title': 'bar', title: '' });
      const el3 = new StubElement('div', { 'data-i18n-alt': 'absent', alt: 'en-only' });
      const doc = makeDoc([el1, el2, el3]);
      bridge.applyI18nBridge(
        doc,
        { en: { foo: 'FOO-en', bar: 'BAR-en' }, es: { foo: 'FOO-es', bar: 'BAR-es' } },
        'es'
      );
      ok(el1.getAttribute('aria-label') === 'FOO-es', 'multi-test el1 aria-label resolves');
      ok(el2.getAttribute('title') === 'BAR-es', 'multi-test el2 title resolves');
      ok(el3.getAttribute('alt') === 'en-only',
        'multi-test el3 alt stays at hardcoded English when key absent');
    }

    {
      // {var} placeholder interpolation: dict values with {name} are
      // substituted from el.dataset (Preferences' language tile uses
      // data-name — see PreferencesPanel.html). The result lands in
      // textContent; an unknown var keeps its literal braces.
      const el = new StubElement('span', { 'data-i18n': 'pref.lang', 'data-name': 'Español' });
      el.dataset = { name: 'Español' };
      const doc = makeDoc([el]);
      bridge.applyI18nBridge(doc, {
        en: { 'pref.lang': 'Currently: {name}. Changes apply immediately.' },
        es: { 'pref.lang': 'Actualmente: {name}. Los cambios se aplican inmediatamente.' }
      }, 'es');
      ok(el.textContent === 'Actualmente: Español. Los cambios se aplican inmediatamente.',
        '{name} interpolates from data-name into the localized textContent');

      const elMissing = new StubElement('span', { 'data-i18n': 'pref.lang2', 'data-name': 'X' });
      elMissing.dataset = { name: 'X' };
      const doc2 = makeDoc([elMissing]);
      bridge.applyI18nBridge(doc2, {
        en: { 'pref.lang2': 'Value {unknown} here.' },
        es: { 'pref.lang2': 'Valor {unknown} aquí.' }
      }, 'es');
      ok(elMissing.textContent === 'Valor {unknown} aquí.',
        'unknown placeholder keeps its literal braces (typo stays visible)');
    }

    {
      // Empty / null doc / unsupported locale: early-return graceful.
      // (Cheap defensive guard; walker never throws.)
      let threw = false;
      try {
        bridge.applyI18nBridge(null, { en: { foo: 'A' } }, 'en');
        bridge.applyI18nBridge(makeDoc([]), null, 'en');
        bridge.applyI18nBridge(makeDoc([]), { en: { foo: 'A' } }, null);
      } catch (e) {
        threw = true;
      }
      ok(!threw, 'walker tolerates null doc / null dict / null locale (no throw)');
    }

    // ── The shell's globalT honours a fallback ───────────────────────
    // `lookupKey` returns the KEY on a miss (asserted above), and callers across
    // the app write `globalT(key, 'Cancel') || 'Cancel'` — a truthy key walks
    // past that guard. The shell's wrapper is what has to make the second
    // argument real, so this evaluates the SHIPPED function body rather than a
    // copy of it.
    {
      const fs = require('fs');
      const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'index-shell.html'), 'utf8');
      const m = /window\.globalT = function \(key, fallback\) \{[\s\S]*?\n    \};/.exec(shell);
      ok(!!m, 'index-shell defines globalT with a fallback argument');
      if (m) {
        const body = m[0].replace('window.globalT = ', '').replace(/;$/, '');
        const make = new Function('lookupKey', 'TD_ATTR_BRIDGE_DICT', 'tdGetLocale', 'return ' + body + ';');
        const stubLookup = (key, dict, loc) => (dict[loc] && dict[loc][key] != null ? dict[loc][key] : key);
        const t = make(stubLookup, { en: { 'common.cancel': 'Cancel' }, es: { 'common.cancel': 'Cancelar' } }, () => 'es');
        ok(t('common.cancel') === 'Cancelar', 'a present key resolves to its locale value');
        ok(t('common.cancel', 'Cancel') === 'Cancelar', 'and a fallback does not disturb a real translation');
        ok(t('common.absent', 'Cancel') === 'Cancel', 'a MISSING key returns the fallback, never the raw key');
        ok(t('common.absent') === 'common.absent', 'while a single-argument call still returns the key (existing `!== key` guards)');
        ok(t('common.absent', '') === '', 'an empty-string fallback is honoured too (null != undefined)');
      }
    }

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed > 0) {
      console.log('\nFailures:');
      failures.forEach((f) => console.log('  - ' + f));
      process.exit(1);
    }
  } catch (err) {
    console.error('\n✗ Test harness crashed:', err.message);
    console.error(err.stack);
    process.exit(1);
  }
})();
