/**
 * SponsorWidget.mjs — dashboard "Enjoying Trip Dialed?" support card.
 * =====================================================================
 *
 * Renders the coffee/support card that previously lived in the dashboard's
 * right inspector drawer. Now it lives as a grid widget (the inspector
 * drawer was retired). Mirrors proposal/dashboard_mockup.html .support-widget.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountSponsorWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountSponsorWidget(slotEl)    → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var SPONSORS = [
    { name: 'ULA Equipment', desc: 'Ultralight backpacks', brand: '\uD83C\uDF92' },
    { name: 'Western Mountaineering', desc: 'Premium down bags', brand: '\uD83D\uDEE1\uFE0F' },
    { name: 'Katadyn', desc: 'Water filtration', brand: '\uD83D\uDCA7' },
    { name: 'Gossamer Gear', desc: 'Lightweight trekking', brand: '\uD83C\uDFD4\uFE0F' },
    { name: 'Therm-a-Rest', desc: 'Sleep pads & comfort', brand: '\uD83D\uDECF\uFE0F' },
  ];

  var TEMPLATE = (function () {
    var items = '';
    for (var si = 0; si < SPONSORS.length; si++) {
      var s = SPONSORS[si];
      items += '<div class="sp-item"><span class="sp-icon">' + s.brand + '</span><div class="sp-info"><span class="sp-name">' + s.name + '</span><span class="sp-desc">' + s.desc + '</span></div></div>';
    }
    var h = window.BaseWidget.header('\uD83D\uDC8E', 'Sponsored Gear', null, { titleId: 'sponsor-title' });
    return window.BaseWidget.container(
      h +
      '<div class="sponsor-gear-grid" id="sponsor-gear-list">' + items + '</div>',
      'sponsor-widget',
      { labelledBy: 'sponsor-title' }
    );
  })();

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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

  function mountSponsorWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);
  }

  function unmountSponsorWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountSponsorWidget = mountSponsorWidget;
    window.unmountSponsorWidget = unmountSponsorWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Sponsor', {
        mount: mountSponsorWidget,
        unmount: unmountSponsorWidget
      });
    }
  }
})();
