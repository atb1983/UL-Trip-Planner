/**
 * SupportWidget.mjs — dashboard "Enjoying Trip Dialed?" support card.
 * =====================================================================
 *
 * Renders a coffee/support card inviting users to support the app.
 * Mirrors the old SponsorWidget template before it was migrated to
 * actual sponsored gear content.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountSupportWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountSupportWidget(slotEl)    → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('☕', 'Support the App', null, { titleId: 'sup-title' });
    return window.BaseWidget.container(
      h +
      '<div class="support-widget sponsor-row">'+
        '<div class="sponsor-emoji" aria-hidden="true">☕</div>'+
        '<div class="sponsor-body">'+
          '<div class="sponsor-title" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</div>'+
          '<p class="sponsor-sub" data-i18n="dashboard.widget.support.body">Help us keep building the best ultralight trip planner.</p>'+
          '<a class="sponsor-cta" id="dash-support-link" data-i18n="dashboard.widget.support.cta" '+
            'target="_blank" rel="noopener noreferrer" '+
            'href="https://www.buymeacoffee.com/tripdialed">☕ Buy a Coffee</a>'+
        '</div>'+
      '</div>',
      'support-widget',
      { labelledBy: 'sup-title' }
    );
  })();

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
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

  function mountSupportWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);
  }

  function unmountSupportWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountSupportWidget = mountSupportWidget;
    window.unmountSupportWidget = unmountSupportWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      if (!window.WidgetRegistry.has('Support')) {
        window.WidgetRegistry.register('Support', {
          mount: mountSupportWidget,
          unmount: unmountSupportWidget
        });
      }
    }
  }
})();
