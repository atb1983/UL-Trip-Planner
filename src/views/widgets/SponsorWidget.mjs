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

  var TEMPLATE =
    '<div class="widget support-widget" role="region" aria-labelledby="sup-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">'+
        '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">☕</span>'+
        '<span class="w-title" id="sup-title" data-i18n="dashboard.widget.sponsor.title" style="">Support the App</span>'+
      '</div>'+
      '<div class="sponsor-row" style="display:flex;align-items:center;gap:12px;">'+
        '<div class="sponsor-emoji" aria-hidden="true" style="width:42px;height:42px;flex-shrink:0;background:linear-gradient(135deg,rgba(245,158,11,0.2),rgba(251,191,36,0.1));border:1px solid rgba(245,158,11,0.3);border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;">☕</div>'+
        '<div class="sponsor-body" style="flex:1;min-width:0;">'+
          '<div class="sponsor-title" data-i18n="dashboard.widget.sponsor.title" style="font-weight:700;font-size:13px;color:var(--text-primary,#f8fafc);">Enjoying Trip Dialed?</div>'+
          '<p class="sponsor-sub" data-i18n="dashboard.widget.sponsor.body" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin:2px 0 8px;">Help us keep building the best ultralight trip planner.</p>'+
          '<a class="sponsor-cta" id="dash-sponsor-link" data-i18n="dashboard.widget.sponsor.cta" '+
            'target="_blank" rel="noopener noreferrer" '+
            'style="display:inline-block;padding:6px 14px;border-radius:8px;'+
            'border:1px solid rgba(245,158,11,0.4);background:rgba(245,158,11,0.12);'+
            'color:#f59e0b;font-size:12px;font-weight:700;text-decoration:none;" '+
            'href="https://www.buymeacoffee.com/tripdialed">☕ Buy a Coffee</a>'+
        '</div>'+
      '</div>'+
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
