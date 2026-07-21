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
    '<div class="widget tips-widget" role="region" aria-labelledby="tips-widget-title" style="background:var(--glass,rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'+
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">'+
        '<div style="display:flex;align-items:center;gap:8px;">'+
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">💡</span>'+
          '<span class="w-title" id="tips-widget-title" data-i18n="dashboard.widget.tips.title" style="">Today\'s Tips</span>'+
        '</div>'+
        '<span class="w-meta" data-bind="tips-meta" style="font-size:10px;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.1);padding:2px 7px;border-radius:999px;">3 Tips</span>'+
      '</div>'+
      '<div class="tips-list" data-bind="tips-list" style="display:flex;flex-direction:column;gap:7px;">'+
        '<div class="tips-card" data-bind="tips-card-0" style="display:flex;align-items:flex-start;gap:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:9px;">'+
          '<div class="tips-card-ico" aria-hidden="true" style="font-size:16px;flex-shrink:0;margin-top:1px;">📋</div>'+
          '<div class="tips-card-body">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card1Title" style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">Try a Quick Preset</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card1Sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Load a pre-built trip template to get started in seconds.</div>'+
          '</div>'+
        '</div>'+
        '<div class="tips-card" data-bind="tips-card-1" style="display:flex;align-items:flex-start;gap:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:9px;">'+
          '<div class="tips-card-ico" aria-hidden="true" style="font-size:16px;flex-shrink:0;margin-top:1px;">📍</div>'+
          '<div class="tips-card-body">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card2Title" style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">Set Your Home Base</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card2Sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Enable live weather & distance calculations.</div>'+
          '</div>'+
        '</div>'+
        '<div class="tips-card" data-bind="tips-card-2" style="display:flex;align-items:flex-start;gap:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:9px;">'+
          '<div class="tips-card-ico" aria-hidden="true" style="font-size:16px;flex-shrink:0;margin-top:1px;">🔑</div>'+
          '<div class="tips-card-body">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card3Title" style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);">Connect API Key</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card3Sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Unlock live weather, astronomy & route data.</div>'+
          '</div>'+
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
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Tips', {
        mount: mountTipsWidget,
        unmount: unmountTipsWidget
      });
    }
  }
})();
