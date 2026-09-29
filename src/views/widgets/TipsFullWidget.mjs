/**
 * TipsFullWidget.mjs — Extended "Today's Tips" inspector panel.
 * ============================================================
 * Renders the SAME contextual tip pool as the dashboard widget
 * (TipsWidget.mjs) — both consume tipsData.mjs so the tips never
 * diverge between the collapsed widget and the expanded panel.
 *
 * The dashboard widget rotates one tip at a time; this panel lists every
 * relevant tip at once as clean cards, with an optional deep-link button
 * per tip (routed through the canonical globalOpenPreferencesModal seam).
 *
 * Mount contract:
 *   window.mountTipsFull(slotEl, props)
 *   window.unmountTipsFull(slotEl)
 */

  'use strict';

  import { resolveTipsContext, getRelevantTips, tipText, detectLocale } from './tipsData.mjs';
  // Audit D14 (PR-SEP-10): this panel mounts only when the user opens Tips, so
  // the mount IS the engagement — the dashboard widget renders on its own and
  // cannot record here. See trip-dialer-facts.mjs for the store.
  import { markTipViewed } from './trip-dialer-facts.mjs';

  var FULL_CSS = ''
    + '.tips-full-wrap{padding:16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc)}'
    + '.tips-full-head{display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08))}'
    + '.tips-full-head .tf-ic{font-size:20px}'
    + '.tips-full-head .tf-title{font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc)}'
    + '.tips-full-head .tf-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px}'
    + '.tips-full-list{display:flex;flex-direction:column;gap:6px}'
    + '.tips-full-card{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px}'
    + '.tips-full-card .tf-emoji{font-size:18px;line-height:1;flex-shrink:0;margin-top:1px}'
    + '.tips-full-card .tf-body{flex:1;min-width:0}'
    + '.tips-full-card .tf-title{font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;margin-bottom:2px}'
    + '.tips-full-card .tf-text{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5}'
    + '.tips-full-card .tf-action{display:inline-block;margin-top:6px;font-size:10px;font-weight:700;color:var(--accent,#7c9cff);cursor:pointer;background:none;border:none;padding:0;font-family:inherit}'
    + '.tips-full-card .tf-action:hover{text-decoration:underline}';

  function _t(key, fallback, locale, dict) {
    var value = fallback || key;
    try {
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') value = entry[locale] || entry.en || value;
    } catch (_) {}
    return value;
  }

  function _countText(count, locale, dict) {
    return _t('dashboard.widget.tips.count', '{n} tips', locale, dict)
      .replace(/\{n\}/g, String(count));
  }

  function mountTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    var dict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
    var ctx = resolveTipsContext();
    var tips = getRelevantTips(ctx);
    var title = _t('dashboard.widget.tips.title', "Today's Tips", locale, dict);
    var countText = _countText(tips.length, locale, dict);

    var html = '<style>' + FULL_CSS + '</style>'
      + '<div class="tips-full-wrap">'
      +   '<div class="tips-full-head">'
      +     '<span class="tf-ic" aria-hidden="true">💡</span>'
      +     '<div>'
      +       '<div class="tf-title">' + title + '</div>'
      +       '<div class="tf-sub">' + countText + '</div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="tips-full-list">';

    for (var i = 0; i < tips.length; i++) {
      var tip = tips[i];
      var txt = tipText(tip, locale, dict);
      html += '<div class="tips-full-card">'
        + '<span class="tf-emoji" aria-hidden="true">' + tip.emoji + '</span>'
        + '<div class="tf-body">'
        +   '<div class="tf-title">' + (txt.title || '') + '</div>'
        +   '<div class="tf-text">' + (txt.body || '') + '</div>';
      if (tip.actionLabel && tip.actionSection) {
        html += '<button type="button" class="tf-action" data-tips-action="' + tip.actionSection + '">'
          + (txt.action || tip.actionLabel) + '</button>';
      }
      html += '</div></div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;

    // Audit D14: record what was actually shown. The panel renders the whole
    // relevant pool at once and is opened on purpose, so render is the honest
    // moment — the tip keys are the tips pool's own (`tipsData.mjs`).
    for (var v = 0; v < tips.length; v++) {
      if (tips[v] && tips[v].key) markTipViewed(tips[v].key);
    }

    // Wire deep-link actions through the canonical preferences seam.
    var buttons = slotEl.querySelectorAll('[data-tips-action]');
    for (var b = 0; b < buttons.length; b++) {
      buttons[b].addEventListener('click', function (e) {
        var section = e.currentTarget.getAttribute('data-tips-action');
        try {
          if (typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal(section);
          }
        } catch (_) {}
      });
    }
  }

  function unmountTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTipsFull = mountTipsFull;
    window.unmountTipsFull = unmountTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TipsFull', { mount: mountTipsFull, unmount: unmountTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTipsFull, unmountTipsFull };
