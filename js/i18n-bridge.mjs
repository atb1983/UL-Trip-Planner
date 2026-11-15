/**
 * js/i18n-bridge.mjs — Phase 24 PR-N14d (canonical source).
 * ─────────────────────────────────────────────────────────────────────────
 * Standalone i18n walker that complements each page's inline
 * `i18n.apply()` (textContent walker for `[data-i18n]`) by adding
 * the attribute-bridge resolution for `[data-i18n-title]`,
 * `[data-i18n-aria-label]`, `[data-i18n-placeholder]`, `[data-i18n-alt]`.
 *
 * Mirrors the same pattern used in the inline `i18n.apply()` extensions on
 * src/views/Landing.html / Auth/{Login,ForgotPassword,ResetPassword}.html
 * (see ARCHITECTURE.md §17.5). The 4 pages wire the bridge inline because
 * they already have a `i18n` object with a `t()` method that knows
 * the locale and dict — adding a sync inline forEach is the cheapest move.
 *
 * `Dialog.html` is the SPA host for the 5 GAS-injected `src/onboarding/*`
 * fragments, but it ships WITHOUT an inline `i18n.apply()` walker — the
 * host relies on the legacy client-side translation system. Without a
 * walker, the 4 forward-compat `data-i18n-aria-label` /
 * `data-i18n-title` attrs on `Onboarding_Home.html` (user pill + 2
 * status badges) STAY DORMANT — the English fallback attrs in the DOM
 * remain visible even if the user flips the locale.
 *
 * This module gives Dialog.html a single-line activation:
 *   `<script type="module">`
 *     `import { applyI18nBridge } from '/js/i18n-bridge.mjs';`
 *     `document.addEventListener('DOMContentLoaded',`
 *       `() => applyI18nBridge(document, dict, getLocale()));`
 *   `</script>`
 *
 * The walker also covers `[data-i18n]` textContent nodes for the
 * convenience of any other host that doesn't ship its own
 * `i18n.apply()` — same missing-key guard (skip setAttribute when t()
 * returns the raw key), same setAttribute-based attr resolution
 * (works for HTML and SVG uniformly), same flat-key dict contract.
 *
 * Sibling exports: `tdGetLocale()` (the persisted locale) and
 * `resolveText()` (the single runtime string resolver) live here too, so
 * every consumer shares one implementation instead of copying the
 * `globalT → flat dict → locale` chain into its own module.
 *
 * Cross-realm contract: callers pass the `doc` to walk; the returned
 * walker is stateless. `Document`-typed only — no support for
 * `DocumentFragment` or shadow root, since the bridge is intended
 * for top-level document surfaces.
 *
 * CANONICAL-SOURCE-MIRROR invariant: This file lives at
 * js/i18n-bridge.mjs. The runtime copy at public/js/i18n-bridge.mjs
 * is what the browser fetches via `<script type="module"
 * src="/js/i18n-bridge.mjs">`. They MUST stay byte-identical —
 * `vite.config.mjs`'s `staticFilesPlugin` recursive `js/` walker
 * (recursive since Phase 51 PR-N1) keeps the mirror in lockstep; a
 * `npm run build` run is sufficient to keep them in sync.
 */

function i18nDebugEnabled() {
  try {
    if (typeof window !== 'undefined') {
      if (window.localStorage && window.localStorage.getItem('td_i18n_debug') === '1') return true;
      if (window.location && /[?&]i18nDebug=1(?:&|$)/.test(String(window.location.search || ''))) return true;
    }
  } catch (_) {}
  return false;
}

const _i18nMissingWarned = (typeof globalThis !== 'undefined') ? (globalThis.__i18nMissingWarned || (globalThis.__i18nMissingWarned = {})) : {};
function warnMissingI18n(key, locale) {
  if (!i18nDebugEnabled()) return;
  const k = String(locale || '') + '|' + String(key || '');
  if (_i18nMissingWarned[k]) return;
  _i18nMissingWarned[k] = true;
  try { console.warn('[i18n] missing translation', { locale: locale, key: key }); } catch (_) {}
}

/**
 * Look up a key in a flat-key i18n dict with English fallback.
 * Returns the raw key when missing in both locales (i18n walker
 * convention; meaningful missing-key guard downstream).
 *
 * @param {string} key       — flat dotted key, e.g. 'dashboard.userPill.tooltip'.
 * @param {Object} dict      — `{ en: { 'key': 'value' }, es: { 'key': 'value' } }`.
 * @param {string} locale    — currently active locale ('en' | 'es').
 * @returns {string} localized value, English fallback, or raw key
 *                  if absent from both locales.
 */
function lookupKey(key, dict, locale) {
  const localized = (dict && dict[locale]) || null;
  if (localized && localized[key] != null) return localized[key];
  const fallback = (dict && dict.en) || null;
  if (fallback && fallback[key] != null) return fallback[key];
  warnMissingI18n(key, locale);
  if (i18nDebugEnabled() && key) return '⟦' + key + '⟧';
  return key;
}

/**
 * Walk `[data-i18n-*]` attribute hooks on a document and resolve each
 * via the supplied dict. Mirrors the inline walker pattern on the 4
 * standalone pages but callable from a `<script type="module">` host.
 *
 * @param {Document} doc   — document to scan.
 * @param {Object} dict    — `{ en: {...}, es: {...} }` flat-key dict.
 * @param {string} locale  — 'en' | 'es'.
 */
export function applyI18nBridge(doc, dict, locale) {
  if (!doc || !dict || !locale) return;
  // Symmetric with the inline walker on src/views/Landing.html + 3 auth pages:
  // forEach over a small static list of supported attribute hooks.
  // setAttribute is the single sink for all 4 hook types and works
  // identically on HTML and SVG elements.
  ['title', 'aria-label', 'placeholder', 'alt'].forEach((attr) => {
    const sel = `[data-i18n-${attr}]`;
    const nodes = (typeof doc.querySelectorAll === 'function')
      ? doc.querySelectorAll(sel)
      : [];
    nodes.forEach((el) => {
      // Cache the key once so the missing-key guard compares `v !== key`
      // instead of re-querying `el.getAttribute` (one fewer DOM read).
      const key = el.getAttribute(`data-i18n-${attr}`);
      const v = lookupKey(key, dict, locale);
      // Skip when missing in both locales: lookup returns the raw key,
      // so `v === key` indicates no translation. setAttribute only
      // fires when there's a real value (the English fallback attr
      // already in the DOM stays in place).
      if (v && typeof v === 'string' && v !== key) {
        el.setAttribute(attr, v);
      }
    });
  });

  // ─── 2. textContent walker (Phase 53d) ─────────────────────────────────
  // Walks plain `[data-i18n]` textContent nodes (NOT the 4 attribute hooks
  // above — those use a different selector pattern). textContent is safe here
  // because every data-i18n node in the codebase wraps text-only content
  // (the emoji/icon attrs sit in a sibling `<span aria-hidden="true">`).
  //
  // Vars interpolation: dict values can include `{name}` placeholders that
  // get substituted from `el.dataset.name` if present. Used by the
  // preset-info popover subtitles (`{count}` ← `data-count`, `{proCount}`
  // ← `data-pro-count`). See the COORDINATION CONTRACT comment on
  // TD_ATTR_BRIDGE_DICT in Dialog.html for the design rationale.
  //
  // Missing-key guard mirrors the attribute path: `v === key` means no
  // translation in either locale — textContent stays as the original
  // English fallback (the literal key being the last-resort fallback).
  const textNodes = (typeof doc.querySelectorAll === 'function')
    ? doc.querySelectorAll('[data-i18n]')
    : [];
  textNodes.forEach((el) => {
    const key = el.getAttribute('data-i18n');
    // Skip the topbar location badge once it carries a real place name:
    // ChromeMounts writes the resolved home-base name into the span and
    // strips data-i18n, but a later re-walk of a freshly rendered shell
    // would otherwise reset it to the generic "Location"/"Ubicación" label.
    if (el.getAttribute('data-td-loc-set') === 'true') return;
    let v = lookupKey(key, dict, locale);
    if (v && typeof v === 'string' && v !== key) {
      // Interpolate {varName} placeholders from el.dataset. Skips unknown
      // keys (leaves the literal `{varName}` in place so a typo is visible).
      if (v.indexOf('{') !== -1) {
        v = v.replace(/\{(\w+)\}/g, function (match, name) {
          return el.dataset && el.dataset[name] !== undefined
            ? el.dataset[name]
            : match;
        });
      }
      el.textContent = v;
    }
  });
}

/**
 * The app's CURRENT interface locale: `'en' | 'es'`, read from the one place
 * every locale writer persists it (`localStorage.td_locale`).
 *
 * Owners of that key: the language panel (`src/panels/LanguagePanel.mjs`),
 * the preferences panel + onboarding/language toggles in the included HTML,
 * and `userPreferencesStore.setLocale()`. The shell's own locale reader
 * (`tdGetLocale()` in `src/views/index-shell.html`, which `window.globalT`
 * closes over) reads the exact same key — this export is that reader, shared
 * with the widget/panel/shell modules that used to carry their own copy.
 *
 * Historical trap this replaces: several resolvers selected the language from
 * `window.__shellLocale` / `window.i18nCurrentLocale` (never written anywhere
 * — the Spanish branch was dead) or from `window.__tripDesignerLocale`
 * (written only while the Trip Designer is mounted, so every shell/widget
 * surface fell back to English until the user happened to open the designer).
 *
 * @returns {'en'|'es'} persisted locale, or `'en'` when unavailable.
 */
export function tdGetLocale() {
  try {
    const ls = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    const saved = ls && ls.getItem('td_locale');
    if (saved === 'es' || saved === 'en') return saved;
  } catch (_) { /* private mode / storage disabled */ }
  return 'en';
}

/**
 * Resolve one flat-key string for the current locale — the SINGLE runtime
 * resolver for dynamically built text (status lines, aria-labels, toasts).
 *
 * Resolution order:
 *   1. `window.globalT` — the shell's canonical translator (bridge dict ×
 *      the persisted locale). Used when it returns a real string.
 *   2. `window.i18nDict[key]` — the key-first runtime dict (`{en, es}`),
 *      indexed with `tdGetLocale()`.
 *   3. `fallback` — the caller's English literal.
 *
 * `{name}` placeholders in the resolved string (or in the fallback) are
 * interpolated from `vars`.
 *
 * @param {string} key      — flat dotted key, e.g. 'widget.map.locationError'.
 * @param {string} [fallback] — English string used when the key is absent.
 * @param {Object} [vars]   — `{ name: value }` placeholder values.
 * @returns {string}
 */
export function resolveText(key, fallback, vars) {
  let out = (fallback != null) ? fallback : key;
  let resolved = false;
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalT === 'function') {
        const viaGlobal = window.globalT(key);
        if (typeof viaGlobal === 'string' && viaGlobal) {
          // In debug mode globalT may return a visible missing-key marker.
          if (viaGlobal !== key || i18nDebugEnabled()) {
            out = viaGlobal;
            resolved = viaGlobal !== key || (i18nDebugEnabled() && String(viaGlobal).indexOf('⟦') === 0);
          }
        }
      }
      if (!resolved) {
        const entry = window.i18nDict && window.i18nDict[key];
        if (entry && typeof entry === 'object') {
          const localized = entry[tdGetLocale()];
          if (typeof localized === 'string' && localized) { out = localized; resolved = true; }
          else if (typeof entry.en === 'string' && entry.en) { out = entry.en; resolved = true; }
        } else if (typeof entry === 'string' && entry) {
          out = entry; resolved = true;
        }
      }
    }
  } catch (_) { /* fall back to the English literal */ }
  if (!resolved && i18nDebugEnabled() && key) {
    warnMissingI18n(key, tdGetLocale());
    out = '⟦' + key + '⟧';
  }
  if (vars && typeof out === 'string') {
    for (const vk in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, vk)) {
        out = out.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return out;
}

export { lookupKey };
