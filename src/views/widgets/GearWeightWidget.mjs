/**
 * GearWeightWidget.mjs — V3 Weight Breakdown side card.
 * =======================================================
 *
 * Mounts into the right side panel on the Active Trip view.
 * Shows Carry / Worn / Consumables / Base weight + UL target bar.
 *
 * Data: reads from window.lastApiResult.totalList + packed state.
 *
 * Mount: window.mountGearWeightWidget(slotEl, props)
 * Window-attached; registered as 'GearWeight' in WidgetRegistry.
 */

  'use strict';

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

  function mountGearWeightWidget(slotEl, props) {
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
      var isPacked = packed[name] === true;
      if (!isPacked) continue;
      var wt = item.weight != null ? Number(item.weight) : 0;
      var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();

      if (wtType === 'worn') wornWt += wt;
      else if (wtType === 'consumable') consWt += wt;
      else carryWt += wt;
    }

    var baseWt = carryWt + wornWt + consWt;
    var targetUl = 5000; // 5 kg UL target
    var over = baseWt > targetUl;
    var delta = baseWt - targetUl;
    var pct = Math.min(150, Math.round((baseWt / targetUl) * 100));

    var barGrad = pct <= 78
      ? 'linear-gradient(90deg,var(--success,#10b981) 0%,var(--success,#10b981) ' + pct + '%,var(--warning,#f59e0b) ' + pct + '%,var(--critical,#ef4444) 100%)'
      : 'linear-gradient(90deg,var(--success,#10b981) 0%,var(--warning,#f59e0b) 78%,var(--critical,#ef4444) 100%)';

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight</span>' +
        '<span class="gw-total">' + _fmtKg(baseWt) + '</span>' +
      '</div>' +

      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:var(--accent,#06b6d4);"></span>Carry</span><span class="gw-val">' + _fmtKg(carryWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:#94a3b8;"></span>Worn</span><span class="gw-val">' + _fmtKg(wornWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:var(--warning,#f59e0b);"></span>Consumables</span><span class="gw-val">' + _fmtKg(consWt) + '</span></div>' +
      '<div class="gw-row gw-total"><span class="gw-lbl"><span class="gw-dot" style="background:var(--success,#10b981);"></span>Base weight</span><span class="gw-val">' + _fmtKg(baseWt) + '</span></div>' +

      '<div class="gw-row gw-target">' +
        '<span class="gw-lbl">&#127919; UL target (5 kg)</span>' +
        '<span class="gw-val' + (over ? ' gw-over' : ' gw-under') + '">' + (over ? '+' : '') + _fmtKg(Math.abs(delta)) + (over ? ' over' : ' under') + '</span>' +
      '</div>' +

      '<div class="gw-scale"><div class="gw-scale-fill" style="width:' + pct + '%;' + (pct > 78 ? 'background:' + barGrad + ';' : '') + '"></div></div>' +
      '<div class="gw-labels"><span>0</span><span style="color:var(--success);">5</span><span style="color:var(--warning);">6.5</span><span style="color:var(--critical);">8+ kg</span></div>';

    // Optimization tip
    if (over && carryWt > 0) {
      html += '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--accent);">Over UL target.</strong> Review your carry items — every gram counts on long approaches.</span></div>';
    }

    html += '</div>';

    slotEl.innerHTML = html;
  }

  function unmountGearWeightWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Inject styles ────────────────────────────────────────────────────
  if (typeof document !== 'undefined' && !document.getElementById('gw-styles')) {
    var style = document.createElement('style');
    style.id = 'gw-styles';
    style.textContent =
      '.gw-card { } ' +
      '.gw-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; } ' +
      '.gw-title { display:flex; align-items:center; gap:7px; font-family:Outfit,sans-serif; font-weight:800; font-size:10px; letter-spacing:1.2px; text-transform:uppercase; } ' +
      '.gw-emoji { font-size:14px; } ' +
      '.gw-total { font-family:Outfit,sans-serif; font-weight:850; font-size:16px; color:var(--accent,#06b6d4); } ' +
      '.gw-row { display:flex; align-items:center; justify-content:space-between; padding:5px 0; border-bottom:1px dashed rgba(255,255,255,0.04); font-size:11px; } ' +
      '.gw-row:last-of-type { border-bottom:none; } ' +
      '.gw-lbl { display:flex; align-items:center; gap:7px; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-dot { width:8px; height:8px; border-radius:99px; flex-shrink:0; } ' +
      '.gw-val { font-family:Outfit,sans-serif; font-weight:850; color:var(--text-primary); font-size:12px; } ' +
      '.gw-total { padding-top:8px; border-top:1px solid rgba(255,255,255,0.08); border-bottom:none; margin-top:2px; } ' +
      '.gw-total .gw-val { color:var(--accent,#06b6d4); font-size:14px; } ' +
      '.gw-target { padding-top:8px; margin-top:6px; border-top:1px dashed rgba(255,255,255,0.06); border-bottom:none; } ' +
      '.gw-target .gw-lbl { color:var(--text-tertiary,#64748b); font-weight:600; } ' +
      '.gw-over { color:var(--warning,#f59e0b) !important; } ' +
      '.gw-under { color:var(--success,#10b981) !important; } ' +
      '.gw-scale { height:5px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; margin:6px 0 3px; } ' +
      '.gw-scale-fill { position:absolute; inset:0; border-radius:99px; background:linear-gradient(90deg,var(--success),var(--success) 78%,var(--warning) 78%,var(--warning) 100%,var(--critical) 100%); } ' +
      '.gw-labels { display:flex; justify-content:space-between; font-size:6.5px; color:var(--text-tertiary); font-weight:800; letter-spacing:0.3px; } ' +
      '.gw-tip { margin-top:10px; padding:8px 10px; border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.04); border:1px solid rgba(6,182,212,0.08); font-size:10px; line-height:1.5; display:flex; gap:8px; } ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearWeightWidget = mountGearWeightWidget;
    window.unmountGearWeightWidget = unmountGearWeightWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearWeight', {
        mount: mountGearWeightWidget,
        unmount: unmountGearWeightWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearWeightWidget, unmountGearWeightWidget };
