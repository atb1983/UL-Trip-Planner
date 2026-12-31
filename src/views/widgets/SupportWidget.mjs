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

  var SUPPORT_URL = 'https://www.buymeacoffee.com/atb1983';
  var SUPPORT_QR_IMG = 'assets/images/buymeacoffee-qr.png';

  function _t(dict, key, locale, fallback) {
    try {
      var entry = dict && dict[key];
      if (!entry) return fallback;
      if (typeof entry === 'string') return entry;
      return entry[locale] || entry.en || fallback;
    } catch (_) { return fallback; }
  }

  function _escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function openSupportQrModal(locale) {
    if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') {
      try { window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer'); } catch (_) {}
      return;
    }
    var dict = window.i18nDict || {};
    var title = _t(dict, 'widget.supportFull.qrTitle', locale, 'Support Trip Dialed');
    var desc = _t(dict, 'widget.supportFull.qrDesc', locale, 'Scan this QR code with your phone camera to open Buy Me a Coffee and support Trip Dialed.');
    var alt = _t(dict, 'widget.supportFull.qrImgAlt', locale, 'Buy Me a Coffee QR code for Trip Dialed');
    var openLabel = _t(dict, 'widget.supportFull.qrOpen', locale, 'Open Buy Me a Coffee');
    var bodyHtml = ''
      + '<div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:4px 2px 8px;text-align:center;">'
      +   '<p style="margin:0;font-size:13px;line-height:1.5;color:var(--text-secondary,#94a3b8);max-width:320px;">' + desc + '</p>'
      +   '<div style="padding:12px;border-radius:14px;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.25);">'
      +     '<img src="' + SUPPORT_QR_IMG + '" alt="' + _escAttr(alt) + '" style="display:block;width:min(320px,72vw);height:auto;aspect-ratio:1/1;image-rendering:pixelated;" loading="eager" decoding="async">'
      +   '</div>'
      +   '<a href="' + SUPPORT_URL + '" target="_blank" rel="noopener noreferrer" class="ul-cta ul-cta--primary" style="text-decoration:none;display:inline-flex;align-items:center;gap:6px;">' + _sptCoffeeSvg + ' ' + openLabel + '</a>'
      + '</div>';
    try {
      window.globalShowSharedModal({ id: 'smc-support-bmc-qr', icon: _sptCoffeeSvg, title: title, bodyHtml: bodyHtml });
    } catch (_) {
      try { window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer'); } catch (__) {}
    }
  }

  var SUPPORT_CSS = ''
    + '.spt-body{display:flex;flex-direction:column;align-items:center;text-align:center;padding:16px 12px 12px 12px;gap:8px}'
    + '.spt-emoji{font-size:32px;display:block;line-height:1}'
    + '.spt-title{font-family:Sora,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.spt-sub{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;max-width:240px;margin:0 auto}'
    + '.spt-ctas{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;margin-top:4px}'
    + '.spt-cta{display:inline-flex;align-items:center;gap:6px;padding:8px 18px;border-radius:8px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;text-decoration:none;cursor:pointer;background:linear-gradient(135deg,rgba(241,196,15,0.25) 0%,rgba(245,158,11,0.18) 100%);border:1px solid rgba(241,196,15,0.35);color:var(--text-primary,#f8fafc);transition:all 0.15s ease}'
    + '.spt-cta:hover{background:linear-gradient(135deg,rgba(241,196,15,0.35) 0%,rgba(245,158,11,0.25) 100%);border-color:rgba(241,196,15,0.55);transform:translateY(-1px)}'
    + '.spt-qr-btn{display:inline-flex;align-items:center;gap:8px;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-family:var(--font-sans,"Inter",sans-serif);font-size:10px;font-weight:700;cursor:pointer}'
    + '.spt-qr-btn:hover{background:rgba(255,255,255,0.06);border-color:rgba(241,196,15,0.28);color:var(--text-primary,#f8fafc)}'
    + '.spt-qr-btn:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
    + '.spt-qr-btn img{width:22px;height:22px;border-radius:4px;background:#fff;padding:2px;box-sizing:border-box;image-rendering:pixelated}'
    + '.spt-mini-cta{margin-left:auto;font-size:10px;font-weight:800;color:var(--warning,#f59e0b);text-decoration:none;white-space:nowrap}'
    + '.spt-mini-cta:hover{color:#fbbf24;text-decoration:underline}';

  var _sptHeartSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"></path></svg>';
  var _sptMugSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 8h1a3 3 0 0 1 0 6h-1"></path><path d="M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"></path><path d="M7 2v2"></path><path d="M11 2v2"></path></svg>';
  // Back-compat alias (existing widget body/header/modal still reference this name).
  var _sptCoffeeSvg = _sptHeartSvg;
  var SUPPORT_MINI = '<div class="widget-mini-preview">'
    + '<span style="font-size:14px;display:inline-flex;align-items:center;color:var(--text-tertiary,#94a3b8);" aria-hidden="true">' + _sptHeartSvg + '</span>'
    + '<span style="font-size:11px;font-weight:600;color:var(--text-secondary,#cbd5e1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</span>'
    + '<a class="ul-cta ul-cta--ghost ul-cta--sm" href="https://www.buymeacoffee.com/atb1983" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:4px;color:var(--text-secondary,#94a3b8);">' + _sptMugSvg + '<span data-i18n="dashboard.widget.support.cta">Buy a Coffee</span></a>'
    + '</div>';

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header(_sptCoffeeSvg, 'Support the App', null, { titleId: 'sup-title', i18nKey: 'widget.title.support' });
    var body = ''
      + '<div class="spt-body">'
      +   '<span class="spt-emoji" aria-hidden="true">' + _sptCoffeeSvg + '</span>'
      +   '<div class="spt-title" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</div>'
      +   '<p class="spt-sub" data-i18n="dashboard.widget.support.body">Help us keep building the best ultralight trip planner.</p>'
      +   '<div class="spt-ctas">'
      +     '<a class="spt-cta" id="dash-support-link" style="display:inline-flex;align-items:center;gap:6px;" '
      +       'target="_blank" rel="noopener noreferrer" '
      +       'href="' + SUPPORT_URL + '">' + _sptCoffeeSvg + '<span data-i18n="dashboard.widget.support.cta">Buy a Coffee</span></a>'
      +     '<button type="button" class="spt-qr-btn" id="dash-support-qr-btn" aria-label="' + ((window.globalT&&window.globalT('widget.support.scanQr')!=='widget.support.scanQr')?window.globalT('widget.support.scanQr'):'Scan QR code') + '">'
      +       '<img src="' + SUPPORT_QR_IMG + '" alt="" aria-hidden="true" loading="lazy" decoding="async">'
      +       '<span data-i18n="widget.supportFull.qrCta">Scan QR code</span>'
      +     '</button>'
      +   '</div>'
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
    var qrBtn = slotEl.querySelector('#dash-support-qr-btn');
    if (qrBtn) {
      var dict = (typeof window !== 'undefined' && window.i18nDict) || {};
      qrBtn.setAttribute('aria-label', _t(dict, 'widget.supportFull.qrCta', locale, 'Scan QR code'));
      qrBtn.addEventListener('click', function (ev) {
        try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (_) {}
        openSupportQrModal(locale);
      });
    }
  }

  function unmountSupportWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountSupportWidget = mountSupportWidget;
    window.unmountSupportWidget = unmountSupportWidget;
    window.openSupportQrModal = openSupportQrModal;
    window.globalOpenSupportQrModal = openSupportQrModal;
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
