/**
 * TipsWidget.mjs — dashboard "Today's Tips" widget.
 * ===================================================
 *
 * Shows context-aware tip cards to help the user get started.
 * Mirrors the mockup's "Today's Tips" widget with 3 tip cards
 * (preset tip, home base tip, API key tip).
 *
 * Mount contract (SRP, mirrors sibling widgets):
 *   window.mountTipsWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *     props.items: override tip items (for tests)
 *   window.unmountTipsWidget(slotEl) → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="widget tips-widget" role="region" aria-labelledby="tips-widget-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">💡</span>' +
        '<span class="w-title" id="tips-widget-title" data-i18n="dashboard.widget.tips.title"></span>' +
        '<span class="w-meta" data-bind="tips-meta"></span>' +
      '</div>' +
      '<div class="tips-list" data-bind="tips-list">' +
        '<div class="tips-card" data-bind="tips-card-0">' +
          '<div class="tips-card-ico" aria-hidden="true">📋</div>' +
          '<div class="tips-card-body">' +
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card1Title"></div>' +
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card1Sub"></div>' +
          '</div>' +
        '</div>' +
        '<div class="tips-card" data-bind="tips-card-1">' +
          '<div class="tips-card-ico" aria-hidden="true">📍</div>' +
          '<div class="tips-card-body">' +
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card2Title"></div>' +
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card2Sub"></div>' +
          '</div>' +
        '</div>' +
        '<div class="tips-card" data-bind="tips-card-2">' +
          '<div class="tips-card-ico" aria-hidden="true">🔑</div>' +
          '<div class="tips-card-body">' +
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card3Title"></div>' +
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card3Sub"></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function mountTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    // Update meta label (tip count)
    var metaEl = slotEl.querySelector('[data-bind="tips-meta"]');
    if (metaEl) metaEl.textContent = '3 tips';
  }

  function unmountTipsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTipsWidget = mountTipsWidget;
    window.unmountTipsWidget = unmountTipsWidget;
  }
})();
