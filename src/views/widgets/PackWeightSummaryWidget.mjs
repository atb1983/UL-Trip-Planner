/**
 * PackWeightSummaryWidget.mjs — dashboard pack weight summary.
 * =============================================================
 *
 * Quick total + breakdown without opening Gear Closet.
 * Reads from window.lastApiResult.totalList + td_gear_checklist.
 *
 * Mount: window.mountPackWeightSummaryWidget(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var CSS = ''
    + '.pw-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.pw-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}'
    + '.pw-title{font-family:Outfit,sans-serif;font-weight:800;font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px}'
    + '.pw-emoji{font-size:14px}'
    + '.pw-total{font-family:Outfit,sans-serif;font-weight:850;font-size:18px;color:var(--accent,#06b6d4)}'
    + '.pw-row{display:flex;align-items:center;justify-content:space-between;padding:4px 0;border-bottom:1px dashed rgba(255,255,255,0.04);font-size:11px}'
    + '.pw-row:last-of-type{border-bottom:none}'
    + '.pw-lbl{display:flex;align-items:center;gap:6px;color:var(--text-secondary,#94a3b8)}'
    + '.pw-dot{width:8px;height:8px;border-radius:99px;flex-shrink:0}'
    + '.pw-val{font-family:Outfit,sans-serif;font-weight:850;color:var(--text-primary,#f8fafc);font-size:12px}'
    + '.pw-target{padding-top:6px;margin-top:4px;border-top:1px dashed rgba(255,255,255,0.06);font-size:10px;color:var(--text-tertiary,#64748b);display:flex;align-items:center;justify-content:space-between}'
    + '.pw-target .pw-val{font-size:11px}'
    + '.pw-over{color:var(--warning,#f59e0b)!important}'
    + '.pw-under{color:var(--success,#10b981)!important}'
    + '.pw-scale{height:5px;background:rgba(255,255,255,0.04);border-radius:99px;position:relative;overflow:hidden;margin:6px 0 3px}'
    + '.pw-scale-fill{position:absolute;inset:0;border-radius:99px;background:linear-gradient(90deg,var(--success,#10b981) 0%,var(--success,#10b981) 78%,var(--warning,#f59e0b) 78%,var(--warning,#f59e0b) 100%,var(--critical,#ef4444) 100%)}'
    + '.pw-labels{display:flex;justify-content:space-between;font-size:6.5px;color:var(--text-tertiary,#64748b);font-weight:800;letter-spacing:0.3px}'
    + '.pw-empty{text-align:center;padding:8px 0;font-size:10px;color:var(--text-tertiary,#64748b)}'
    + '.widget-mini-preview .pw-body{display:none}'
    + '[data-widget-state="mini"] .pw-body{display:none!important}'
    + '@media (prefers-reduced-motion:reduce){.pw-scale-fill{transition:none!important}}';

  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + ' kg';
  }

  function _getItems() {
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    return [];
  }

  function _getPacked() {
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        return window.lastApiResult.getPackedItems();
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        return window.lastApiResult.packedItems;
      }
    } catch (_) {}
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function mountPackWeightSummaryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    var carryWt = 0, wornWt = 0, consWt = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      if (packed[name] !== true) continue;
      var wt = item.weight != null ? Number(item.weight) : 0;
      var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();
      if (wtType === 'worn') wornWt += wt;
      else if (wtType === 'consumable') consWt += wt;
      else carryWt += wt;
    }

    var baseWt = carryWt + wornWt + consWt;
    var targetUl = 5000;
    var over = baseWt > targetUl;
    var delta = baseWt - targetUl;
    var pct = Math.min(150, Math.round((baseWt / targetUl) * 100));

    var miniPreview = '<div class="widget-mini-preview" style="display:flex;align-items:center;gap:8px;padding:4px 2px 6px;">'
      + '<span style="font-size:16px;" aria-hidden="true">⚖️</span>'
      + '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);">' + _fmtKg(baseWt) + '</span>'
      + '<span style="font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;">base weight</span>'
    + '</div>';

    var bodyHtml = '<div class="pw-body">'
      + '<div class="pw-head">'
        + '<span class="pw-title"><span class="pw-emoji" aria-hidden="true">⚖️</span>Pack Weight</span>'
        + '<span class="pw-total">' + _fmtKg(baseWt) + '</span>'
      + '</div>'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot" style="background:var(--accent,#06b6d4);"></span>Carry</span><span class="pw-val">' + _fmtKg(carryWt) + '</span></div>'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot" style="background:#94a3b8;"></span>Worn</span><span class="pw-val">' + _fmtKg(wornWt) + '</span></div>'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot" style="background:var(--warning,#f59e0b);"></span>Consumables</span><span class="pw-val">' + _fmtKg(consWt) + '</span></div>'
      + '<div class="pw-row" style="border-top:1px solid rgba(255,255,255,0.08);margin-top:2px;padding-top:6px;"><span class="pw-lbl"><span class="pw-dot" style="background:var(--success,#10b981);"></span>Base weight</span><span class="pw-val" style="color:var(--accent,#06b6d4);font-size:14px;">' + _fmtKg(baseWt) + '</span></div>'
      + '<div class="pw-target">'
        + '<span class="pw-lbl">🎯 UL target (5 kg)</span>'
        + '<span class="pw-val ' + (over ? 'pw-over' : 'pw-under') + '">' + (over ? '+' : '') + _fmtKg(Math.abs(delta)) + (over ? ' over' : ' under') + '</span>'
      + '</div>'
      + '<div class="pw-scale"><div class="pw-scale-fill" style="width:' + pct + '%;"></div></div>'
      + '<div class="pw-labels"><span>0</span><span style="color:var(--success);">5</span><span style="color:var(--warning);">6.5</span><span style="color:var(--critical);">8+ kg</span></div>'
    + '</div>';

    var html = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        '<div class="pw-root">' + miniPreview + bodyHtml + '</div>',
        'pack-weight-summary-widget',
        { labelledBy: 'pack-weight-widget-title' }
      );

    slotEl.innerHTML = html;
  }

  function unmountPackWeightSummaryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountPackWeightSummaryWidget = mountPackWeightSummaryWidget;
    window.unmountPackWeightSummaryWidget = unmountPackWeightSummaryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PackWeightSummary', {
        mount: mountPackWeightSummaryWidget,
        unmount: unmountPackWeightSummaryWidget
      });
    }
  }
})();
