/**
 * TrailTipsFullWidget.mjs — Extended Trail Tips inspector panel.
 * Visual reskin with clean card layout.
 */

  'use strict';

  function _tt(key, fallback) {
    try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key); if (v && v !== key) return v; } } catch (_) {}
    return fallback;
  }

  function _ttSlug(title){ return String(title||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
  function _ttTip(tip,field){ try{ if(typeof window!=='undefined'&&window.globalT&&tip&&tip.title){ var k='widget.trailTip.'+_ttSlug(tip.title)+'.'+field; var v=window.globalT(k); if(v&&v!==k) return v; } }catch(_){ } return tip ? (tip[field]||'') : ''; }
  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Audit D14 (PR-SEP-10): this panel mounts only when the user opens Trail
  // Tips, so the mount IS the engagement — unlike the dashboard widgets, which
  // render on their own. The rows carry no id, so the (unique) title is the
  // identity, namespaced so it cannot collide with the general tips pool.
  import { markTipViewed } from './trip-dialer-facts.mjs';
  import { resolveTripContext, relevantTips, shuffle } from './TrailTipsWidget.mjs';

  function mountTrailTipsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var ctx = resolveTripContext();
    var tips = shuffle(relevantTips(ctx));

    var title = _tt('shell.sheet.title.TrailTipsFull', _tt('dashboard.widget.missionTips.title', 'Trail Tips'));
    var countLabel = _tt('widget.trailTips.essentialCount', '{count} essential tips').replace('{count}', String(tips.length));
    var html =
      '<div style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:20px;">💡</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(title) + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + _esc(countLabel) + '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px;">';

    for (var i = 0; i < tips.length; i++) {
      var t = tips[i];
      html +=
        '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;">' + t.emoji + '</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;margin-bottom:2px;">' + _esc(_ttTip(t,'title')) + '</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.5;">' + _esc(_ttTip(t,'body')) + '</div>' +
          '</div>' +
        '</div>';
    }

    html += '</div></div>';
    slotEl.innerHTML = html;

    // Audit D14: record what was actually shown.
    for (var k = 0; k < tips.length; k++) {
      if (tips[k] && tips[k].title) markTipViewed('trailFull:' + tips[k].title);
    }
  }

  function unmountTrailTipsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TrailTipsFullTemplate = null;
    window.mountTrailTipsFull = mountTrailTipsFull;
    window.unmountTrailTipsFull = unmountTrailTipsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TrailTipsFull', { mount: mountTrailTipsFull, unmount: unmountTrailTipsFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTrailTipsFull, unmountTrailTipsFull };
