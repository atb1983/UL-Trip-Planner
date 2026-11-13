/**
 * SupportFullWidget.mjs — inspector full version of the Support widget.
 * =====================================================================
 *
 * Full inspector panel for the "Support the App" card (SupportWidget).
 * Presents the same Buy-a-Coffee CTA inside the at-insp-panel chrome plus
 * a "why it matters" feature list (free forever, no ads, community built)
 * so supporters understand what their contribution enables. Reuses the
 * base widget's i18n keys (widget.title.support, dashboard.widget.support.*)
 * and its applyI18n mechanism.
 *
 * Mount: window.mountSupportFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var SUPPORT_URL = 'https://www.buymeacoffee.com/atb1983';
  var SUPPORT_QR_IMG = 'assets/images/buymeacoffee-qr.png';
  var _SUPP_COFFEE_SVG = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 8h1a3 3 0 0 1 0 6h-1"></path><path d="M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"></path><path d="M7 2v2"></path><path d="M11 2v2"></path></svg>';

  function _t(key, fallback) {
    try {
      var dict = (typeof window !== 'undefined' && window.i18nDict) || null;
      if (!dict) return fallback;
      var entry = dict[key];
      if (!entry) return fallback;
      if (typeof entry === 'string') return entry;
      var locale = detectLocale();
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

  function openSupportQrModal() {
    if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') {
      try { window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer'); } catch (_) {}
      return;
    }
    var title = _t('widget.supportFull.qrTitle', 'Support Trip Dialed');
    var desc = _t('widget.supportFull.qrDesc', 'Scan this QR code with your phone camera to open Buy Me a Coffee and support Trip Dialed.');
    var alt = _t('widget.supportFull.qrImgAlt', 'Buy Me a Coffee QR code for Trip Dialed');
    var openLabel = _t('widget.supportFull.qrOpen', 'Open Buy Me a Coffee');
    var bodyHtml = ''
      + '<div style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:4px 2px 8px;text-align:center;">'
      +   '<p style="margin:0;font-size:13px;line-height:1.5;color:var(--text-secondary,#94a3b8);max-width:320px;">' + desc + '</p>'
      +   '<div style="padding:12px;border-radius:14px;background:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.25);">'
      +     '<img src="' + SUPPORT_QR_IMG + '" alt="' + _escAttr(alt) + '" style="display:block;width:min(320px,72vw);height:auto;aspect-ratio:1/1;image-rendering:pixelated;" loading="eager" decoding="async">'
      +   '</div>'
      +   '<a href="' + SUPPORT_URL + '" target="_blank" rel="noopener noreferrer" class="ul-cta ul-cta--primary" style="text-decoration:none;display:inline-flex;align-items:center;gap:6px;">' + _SUPP_COFFEE_SVG + ' ' + openLabel + '</a>'
      + '</div>';
    try {
      window.globalShowSharedModal({ id: 'smc-support-bmc-qr', icon: _SUPP_COFFEE_SVG, title: title, bodyHtml: bodyHtml });
    } catch (_) {
      try { window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer'); } catch (__) {}
    }
  }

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

  // ── Mount ────────────────────────────────────────────────────────────

  function mountSupportFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();

    var html =
      '<div class="at-insp-panel" data-panel-name="support" id="at-insp-support" role="region" aria-labelledby="at-insp-support-title">' +
        '<div class="at-insp-panel-head">' +
          '<span class="at-insp-panel-icon" aria-hidden="true">' + _SUPP_COFFEE_SVG + '</span>' +
          '<span class="at-insp-panel-title" id="at-insp-support-title" data-i18n="widget.title.support">Support the App</span>' +
          '<span class="at-insp-panel-badge" data-i18n="widget.supportFull.badge">Free forever</span>' +
        '</div>' +

        '<div class="at-insp-supp-hero">' +
          '<span class="at-insp-supp-emoji" aria-hidden="true">' + _SUPP_COFFEE_SVG + '</span>' +
          '<div class="at-insp-supp-title" data-i18n="dashboard.widget.support.title">Enjoying Trip Dialed?</div>' +
          '<p class="at-insp-supp-sub" data-i18n="dashboard.widget.support.body">Help us keep building the best ultralight trip planner.</p>' +
        '</div>' +

        '<div class="at-insp-supp-rows">' +
          '<div class="at-insp-supp-row"><span class="at-insp-supp-ico" aria-hidden="true">🆓</span><span class="at-insp-supp-txt"><strong data-i18n="widget.supportFull.rowFree">Free forever</strong><em data-i18n="widget.supportFull.rowFreeSub">No ads, no paywall, no tracking.</em></span></div>' +
          '<div class="at-insp-supp-row"><span class="at-insp-supp-ico" aria-hidden="true">🥾</span><span class="at-insp-supp-txt"><strong data-i18n="widget.supportFull.rowHikers">Built by hikers</strong><em data-i18n="widget.supportFull.rowHikersSub">Every feature is field-tested on real trails.</em></span></div>' +
          '<div class="at-insp-supp-row"><span class="at-insp-supp-ico" aria-hidden="true">🌱</span><span class="at-insp-supp-txt"><strong data-i18n="widget.supportFull.rowCommunity">Community driven</strong><em data-i18n="widget.supportFull.rowCommunitySub">Roadmap shaped by user feedback like yours.</em></span></div>' +
        '</div>' +

        '<a class="ul-cta ul-cta--primary" id="at-insp-supp-link" style="display:inline-flex;align-items:center;gap:6px;" ' +
          'target="_blank" rel="noopener noreferrer" ' +
          'href="' + SUPPORT_URL + '">' + _SUPP_COFFEE_SVG + '<span data-i18n="dashboard.widget.support.cta">Buy a Coffee</span></a>' +

        '<button type="button" class="at-insp-supp-qr-btn" id="at-insp-supp-qr-btn" aria-label="' + _escAttr(_t('widget.supportFull.qrCta', 'Scan QR code')) + '">' +
          '<img class="at-insp-supp-qr-thumb" src="' + SUPPORT_QR_IMG + '" alt="" aria-hidden="true" loading="lazy" decoding="async">' +
          '<span class="at-insp-supp-qr-copy">' +
            '<strong data-i18n="widget.supportFull.qrCta">Scan QR code</strong>' +
            '<em data-i18n="widget.supportFull.qrHint">Tap to open a larger code you can scan with your phone</em>' +
          '</span>' +
          '<span class="at-insp-supp-qr-chev" aria-hidden="true">⛶</span>' +
        '</button>' +

        '<div class="at-insp-supp-foot" data-i18n="widget.supportFull.footer">Trip Dialed · free ultralight trip planner</div>' +
      '</div>';

    slotEl.innerHTML = applyI18n(html, locale);

    var qrBtn = slotEl.querySelector('#at-insp-supp-qr-btn');
    if (qrBtn) {
      qrBtn.addEventListener('click', function (ev) {
        try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (_) {}
        openSupportQrModal();
      });
    }
  }

  function unmountSupportFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Panel-scoped styles (namespaced at-insp-supp-*) ───────────────────
  if (typeof document !== 'undefined' && !document.getElementById('supp-full-styles')) {
    var style = document.createElement('style');
    style.id = 'supp-full-styles';
    style.textContent =
      '.at-insp-supp-hero { text-align:center; padding:8px 4px 14px; } ' +
      '.at-insp-supp-emoji { font-size:40px; display:block; line-height:1; margin-bottom:8px; } ' +
      '.at-insp-supp-title { font-family:Sora,sans-serif; font-weight:850; font-size:17px; color:var(--text-primary,#f8fafc); line-height:1.2; } ' +
      '.at-insp-supp-sub { font-size:11px; color:var(--text-secondary,#94a3b8); line-height:1.5; max-width:260px; margin:6px auto 0; } ' +
      '.at-insp-supp-rows { display:flex; flex-direction:column; gap:6px; margin-bottom:12px; } ' +
      '.at-insp-supp-row { display:flex; align-items:center; gap:10px; padding:8px 11px; border-radius:var(--radius-sm,8px); background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); } ' +
      '.at-insp-supp-ico { font-size:15px; flex-shrink:0; } ' +
      '.at-insp-supp-txt { display:flex; flex-direction:column; gap:1px; } ' +
      '.at-insp-supp-txt strong { font-size:11px; font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.at-insp-supp-txt em { font-style:normal; font-size:9.5px; color:var(--text-tertiary,#64748b); } ' +
      '.at-insp-supp-cta { display:flex; align-items:center; justify-content:center; gap:7px; width:100%; padding:11px 18px; border-radius:var(--radius-sm,8px); font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; text-decoration:none; cursor:pointer; background:linear-gradient(135deg,rgba(241,196,15,0.25) 0%,rgba(245,158,11,0.18) 100%); border:1px solid rgba(241,196,15,0.35); color:var(--text-primary,#f8fafc); transition:all 0.15s ease; box-sizing:border-box; } ' +
      '.at-insp-supp-cta:hover { background:linear-gradient(135deg,rgba(241,196,15,0.35) 0%,rgba(245,158,11,0.25) 100%); border-color:rgba(241,196,15,0.55); transform:translateY(-1px); } ' +
      '.at-insp-supp-cta:focus-visible { outline:2px solid var(--warning,#f59e0b); outline-offset:2px; } ' +
      '.at-insp-supp-qr-btn { display:flex; align-items:center; gap:10px; width:100%; margin-top:10px; padding:8px 10px; border-radius:var(--radius-sm,8px); background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); color:inherit; cursor:pointer; text-align:left; font:inherit; box-sizing:border-box; transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease; } ' +
      '.at-insp-supp-qr-btn:hover { background:rgba(255,255,255,0.05); border-color:rgba(241,196,15,0.28); transform:translateY(-1px); } ' +
      '.at-insp-supp-qr-btn:focus-visible { outline:2px solid var(--warning,#f59e0b); outline-offset:2px; } ' +
      '.at-insp-supp-qr-thumb { width:44px; height:44px; flex:0 0 44px; border-radius:8px; background:#fff; padding:3px; box-sizing:border-box; object-fit:contain; image-rendering:pixelated; } ' +
      '.at-insp-supp-qr-copy { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; } ' +
      '.at-insp-supp-qr-copy strong { font-size:11px; font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.at-insp-supp-qr-copy em { font-style:normal; font-size:9.5px; line-height:1.35; color:var(--text-tertiary,#64748b); } ' +
      '.at-insp-supp-qr-chev { color:var(--text-tertiary,#64748b); font-size:14px; line-height:1; } ' +
      '.at-insp-supp-foot { text-align:center; font-size:9px; font-weight:600; letter-spacing:0.4px; color:var(--text-tertiary,#64748b); margin-top:10px; }';
    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountSupportFull = mountSupportFull;
    window.unmountSupportFull = unmountSupportFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SupportFull', { mount: mountSupportFull, unmount: unmountSupportFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSupportFull, unmountSupportFull };
