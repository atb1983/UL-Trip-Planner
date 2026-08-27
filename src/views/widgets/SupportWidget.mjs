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
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 */

  'use strict';

  var SUPPORT_CSS = ''
    + '.spt-body{display:flex;flex-direction:column;align-items:center;text-align:center;padding:16px 12px 12px 12px;gap:8px}'
    + '.spt-emoji{font-size:32px;display:block;line-height:1}'
    + '.spt-title{font-family:Outfit,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.spt-sub{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;max-width:240px;margin:0 auto}'
    + '.spt-cta{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;border-radius:8px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;text-decoration:none;cursor:pointer;background:linear-gradient(135deg,rgba(241,196,15,0.25) 0%,rgba(245,158,11,0.18) 100%);border:1px solid rgba(241,196,15,0.35);color:var(--text-primary,#f8fafc);transition:all 0.15s ease;margin-top:4px}'
    + '.spt-cta:hover{background:linear-gradient(135deg,rgba(241,196,15,0.35) 0%,rgba(245,158,11,0.25) 100%);border-color:rgba(241,196,15,0.55);transform:translateY(-1px)}'
    + '.spt-mini-cta{margin-left:auto;font-size:10px;font-weight:800;color:var(--warning,#f59e0b);text-decoration:none;white-space:nowrap}'
    + '.spt-mini-cta:hover{color:#fbbf24;text-decoration:underline}';

  var SUPPORT_MINI = '<div class="widget-mini-preview">'
    + '<span style="font-size:15px;" aria-hidden="true">☕</span>'
    + '<span style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</span>'
    + '<a class="ul-cta ul-cta--ghost ul-cta--sm" href="https://www.buymeacoffee.com/tripdialed" target="_blank" rel="noopener noreferrer" data-i18n="dashboard.widget.support.cta">☕ Buy a Coffee</a>'
    + '</div>';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('☕', 'Support the App', null, { titleId: 'sup-title', i18nKey: 'widget.title.support' });
    var body = ''
      + '<div class="spt-body">'
      +   '<span class="spt-emoji" aria-hidden="true">☕</span>'
      +   '<div class="spt-title" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</div>'
      +   '<p class="spt-sub" data-i18n="dashboard.widget.support.body">Help us keep building the best ultralight trip planner.</p>'
      +   '<a class="spt-cta" id="dash-support-link" data-i18n="dashboard.widget.support.cta" '
      +     'target="_blank" rel="noopener noreferrer" '
      +     'href="https://www.buymeacoffee.com/tripdialed">☕ Buy a Coffee</a>'
      + '</div>';
    return '<style>' + SUPPORT_CSS + '</style>' + window.BaseWidget.container(h + SUPPORT_MINI + body, 'support-widget', { labelledBy: 'sup-title' });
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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSupportWidget, unmountSupportWidget };
