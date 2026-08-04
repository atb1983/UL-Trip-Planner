/**
 * TipsWidget.mjs — dashboard Today's Tips widget.
 * ==============================================
 * Visual, actionable tip cards with clean layout:
 *   - 3 high-value safety cards drawn from the full tips panel
 *   - no onboarding/setup reminders (those belong to setup surfaces)
 *   - Hover effect
 *   - Canonical fonts and spacing
 *
 * Mount contract:
 *   window.mountTipsWidget(slotEl, props)
 *   window.unmountTipsWidget(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Self-contained widget CSS ─────────────────────────────────────
  var TIPS_CSS = ''
    + '.widget.tips-widget .w-h .w-title{color:var(--palette-purple,#a78bfa)}'
    + '.tips-list{display:flex;flex-direction:column;gap:8px}'
    + '.tips-card{display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.04);border-radius:10px;padding:10px 12px;transition:background 0.15s ease,border-color 0.15s ease;cursor:default}'
    + '.tips-card:hover{background:rgba(255,255,255,0.04);border-color:rgba(255,255,255,0.08)}'
    + '.tips-card-ico{width:28px;height:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:16px;background:rgba(255,255,255,0.03);border-radius:8px}'
    + '.tips-card-body{flex:1;min-width:0}'
    + '.tips-card-title{font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px}'
    + '.tips-card-sub{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.35}'
    + '.tips-mini{display:flex;flex-direction:column;gap:6px;padding:4px 2px 2px}'
    + '.tips-mini-row{display:flex;align-items:center;gap:8px;font-size:11px;font-weight:600;color:var(--text-primary,#f8fafc);min-width:0}'
    + '.tips-mini-row .tips-mini-ico{font-size:13px;flex-shrink:0}'
    + '.tips-mini-row .tips-mini-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('💡', 'Today\'s Tips', null,
      { titleId: 'tips-widget-title',
        metaHtml: '<span class="w-meta" data-bind="tips-meta" style="color:#f59e0b;background:rgba(245,158,11,0.1);">3 Tips</span>',
        i18nKey: 'widget.title.todaysTips' });
    return '<style>' + TIPS_CSS + '</style>' + window.BaseWidget.container(
      h + '<div class="widget-mini-preview tips-mini">'+
        '<div class="tips-mini-row"><span class="tips-mini-ico" aria-hidden="true">🗺️</span><span class="tips-mini-txt" data-i18n="dashboard.widget.tips.card1Title">Check Trail Conditions</span></div>'+
        '<div class="tips-mini-row"><span class="tips-mini-ico" aria-hidden="true">🎒</span><span class="tips-mini-txt" data-i18n="dashboard.widget.tips.card2Title">Ten Essentials</span></div>'+
        '<div class="tips-mini-row"><span class="tips-mini-ico" aria-hidden="true">🌿</span><span class="tips-mini-txt" data-i18n="dashboard.widget.tips.card3Title">Leave No Trace</span></div>'+
      '</div>'+
      '<div class="tips-list" data-bind="tips-list" style="display:flex;flex-direction:column;gap:6px;">'+
        '<div class="tips-card" data-bind="tips-card-0" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;cursor:default;transition:all 0.15s;">'+
          '<span class="tips-card-ico" aria-hidden="true" style="width:28px;height:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:14px;background:rgba(255,255,255,0.03);border-radius:8px;">🗺️</span>'+
          '<div class="tips-card-body" style="flex:1;min-width:0;">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card1Title" style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px;">Check Trail Conditions</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card1Sub" style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;">Verify trail status, snow levels, and recent reports before heading out.</div>'+
          '</div>'+
        '</div>'+
        '<div class="tips-card" data-bind="tips-card-1" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;cursor:default;transition:all 0.15s;">'+
          '<span class="tips-card-ico" aria-hidden="true" style="width:28px;height:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:14px;background:rgba(255,255,255,0.03);border-radius:8px;">🎒</span>'+
          '<div class="tips-card-body" style="flex:1;min-width:0;">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card2Title" style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px;">Ten Essentials</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card2Sub" style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;">Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.</div>'+
          '</div>'+
        '</div>'+
        '<div class="tips-card" data-bind="tips-card-2" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;cursor:default;transition:all 0.15s;">'+
          '<span class="tips-card-ico" aria-hidden="true" style="width:28px;height:28px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:14px;background:rgba(255,255,255,0.03);border-radius:8px;">🌿</span>'+
          '<div class="tips-card-body" style="flex:1;min-width:0;">'+
            '<div class="tips-card-title" data-i18n="dashboard.widget.tips.card3Title" style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:2px;">Leave No Trace</div>'+
            '<div class="tips-card-sub" data-i18n="dashboard.widget.tips.card3Sub" style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;">Pack out all trash, respect wildlife, and camp on durable surfaces.</div>'+
          '</div>'+
        '</div>',
      'tips-widget',
      { labelledBy: 'tips-widget-title' }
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

  function mountTipsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTipsWidget, unmountTipsWidget };
