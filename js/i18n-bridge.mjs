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
 * `npm run build:legacy` run is sufficient to keep them in sync.
 */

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

export { lookupKey };
