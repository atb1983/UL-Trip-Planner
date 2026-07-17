/**
 * InspirationWidget.mjs — P2.2 PR-N — dashboard Inspiration widget.
 * ================================================================
 *
 * Single Responsibility: render the featured inspiration card
 * (gradient hero with tag + title + sub + CTA). The mockup uses
 * `grid-column: span 2` so this widget occupies 2 grid cells on
 * desktop — it's the "wide" widget in the 6-slot grid.
 *
 * Mount contract (SRP, mirrors DashboardView + P2.1 sibling widgets):
 *   window.mountInspirationWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override the inspiration object (for tests + manual injection)
 *       shape: { tag, title, sub, location, ctaHref }
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountInspirationWidget(slotEl)        → clears slot
 *   window.refreshInspirationWidget(slotEl, data)  → re-mounts with new data
 *
 * Empty state: NONE. This widget always shows the curated featured card
 * (per the mockup — it's a recommendation panel, not user-specific).
 * When the service is missing, falls back to the "Maple Pass Loop" default.
 *
 * Service wiring (defensive):
 *   - window.InspirationService.getFeatured() → { tag, title, sub, location, ctaHref }
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/InspirationWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Template ────────────────────────────────────────────────────────
  // Single template (no empty state). The w-h header + w-emoji are at the
  // bottom of the card so the gradient hero image fills the top.
  // Mirrors proposal/dashboard_mockup.html lines 469-498 (.insp-hero block).
  const TEMPLATE =
    '<div class="widget featured insp-widget" role="region" aria-labelledby="insp-widget-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">✨</span>' +
        '<span class="w-title" id="insp-widget-title" data-i18n="dashboard.widget.inspiration.title"></span>' +
        '<span class="w-meta" data-i18n="dashboard.widget.inspiration.meta"></span>' +
      '</div>' +
      '<div class="insp-hero">' +
        '<div class="insp-content">' +
          '<span class="insp-tag" data-bind="insp-tag">Featured · North Cascades</span>' +
          '<h2 class="insp-title" data-bind="insp-title">The Maple Pass Loop</h2>' +
          '<p class="insp-sub" data-bind="insp-sub">A 12km ridge traverse through golden larches and granite basins — peak color hits the second week of October.</p>' +
          '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details">' +
            '<span data-i18n="dashboard.widget.inspiration.cta"></span>' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  // ─── i18n walker (flat-only, mirrors sibling widgets) ────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Service accessors (defensive — fall back to curated default) ───
  const CURATED_DEFAULT = {
    tag: 'Featured · North Cascades',
    title: 'The Maple Pass Loop',
    sub: 'A 12km ridge traverse through golden larches and granite basins — peak color hits the second week of October.',
    location: 'North Cascades, WA',
    ctaHref: '#/inspiration/maple-pass-loop',
  };

  function getFeatured() {
    if (typeof window === 'undefined') return CURATED_DEFAULT;
    try {
      const svc = window.InspirationService;
      if (svc && typeof svc.getFeatured === 'function') {
        const data = svc.getFeatured();
        if (data && typeof data === 'object' && data.title) return data;
      }
    } catch (_) { /* fall through */ }
    return CURATED_DEFAULT;
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountInspirationWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();
    const data = props.data || getFeatured();

    const localized = applyI18n(TEMPLATE, locale);
    slotEl.innerHTML = localized;

    // Post-render mutation: populate the data-bind spans.
    const setText = function (sel, val) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    setText('insp-tag', data.tag || CURATED_DEFAULT.tag);
    setText('insp-title', data.title || CURATED_DEFAULT.title);
    setText('insp-sub', data.sub || CURATED_DEFAULT.sub);

    // D.8 PR-N — Wire the CTA click to open the inspiration detail.
    // Tries globalShowPanel('favourites') first (the favourites panel shows
    // saved/curated locations), falls back to navigating via ctaHref.
    var ctaBtn = slotEl.querySelector('#insp-widget-cta');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
      ctaBtn.addEventListener('click', function () {
        if (typeof window === 'undefined') return;
        try {
          if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('favourites');
          } else if (data.ctaHref && data.ctaHref !== '#') {
            window.location.hash = data.ctaHref.replace(/^#?\/?/, '');
          }
        } catch (_) { /* best-effort */ }
      });
    }
  }

  function unmountInspirationWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshInspirationWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data) props.data = data;
    mountInspirationWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountInspirationWidget = mountInspirationWidget;
    window.unmountInspirationWidget = unmountInspirationWidget;
    window.refreshInspirationWidget = refreshInspirationWidget;
  }
})();