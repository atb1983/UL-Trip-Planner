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
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (old toggle stringified a raw
        // array; JSON.stringify drops string-keyed props). Normalize to
        // {name:true} so renders + toggles behave; next toggle writes an object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') return packedLive;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        var packedFnResult = window.lastApiResult.getPackedItems();
        if (packedFnResult && typeof packedFnResult === 'object') return packedFnResult;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        var packedList = window.lastApiResult.packedItems;
        if (Array.isArray(packedList)) {
          var packedLookup = {};
          for (var pki = 0; pki < packedList.length; pki++) {
            if (packedList[pki]) packedLookup[packedList[pki]] = true;
          }
          return packedLookup;
        }
        if (packedList && typeof packedList === 'object') return packedList;
      }
    } catch (_) {}
    return {};
  }

  function _getWornState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_worn_state');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  // Items packed DIRECTLY from a NOT-IN-CLOSET recommendation (speed path in
  // the Gear Pack widget — "allow me to pack not-in-closet items"). The
  // widget warns about these so the user knows the pack contains items that
  // don't exist in the closet yet.
  function _getGhostPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_packed_missing');
      if (raw) {
        var g = JSON.parse(raw);
        if (g && typeof g === 'object') return g;
      }
    } catch (_) {}
    return {};
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Warning banner for ghost-packed items (packed but not in the closet yet).
  // Returns '' when nothing is ghost-packed so the card renders unchanged.
  function _ghostWarnHtml(items, packed) {
    var ghostMap = _getGhostPacked();
    var ghosts = [];
    // A ghost name is only "resolved" when a NON-ghost row backs it (the
    // user later added the item to the pack properly / created it in the
    // closet). The ghost itself is pushed into totalList with _ghost:true, so
    // a plain name check would suppress the warning for freshly-packed ghosts
    // (reviewer catch: the warning never fired in the real flow).
    var real = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it && it._ghost !== true) real[(it.name || it.item || '')] = true;
    }
    for (var gk in ghostMap) {
      if (!Object.prototype.hasOwnProperty.call(ghostMap, gk)) continue;
      // Only warn for ghosts the user actually has packed (checklist true) and
      // that aren't backed by a real row (i.e. they still only exist as ghosts).
      if (packed[gk] !== true) continue;
      if (real[gk]) continue;
      ghosts.push(gk);
    }
    if (!ghosts.length) return '';
    var names = ghosts.slice(0, 3).map(function (n) { return '<strong>' + _esc(n) + '</strong>'; }).join(', ');
    var more = ghosts.length > 3 ? ' +' + (ghosts.length - 3) + ' more' : '';
    return '<div class="gw-ghost-warn" role="status">' +
      '<span class="gw-ghost-ico" aria-hidden="true">&#9888;&#65039;</span>' +
      '<span class="gw-ghost-txt">' +
        '<strong>' + ghosts.length + ' packed item' + (ghosts.length > 1 ? 's' : '') + ' not in your gear closet yet.</strong> ' +
        names + more + ' — packed for speed; add ' + (ghosts.length > 1 ? 'them' : 'it') + ' to your closet when you get a chance.' +
      '</span>' +
    '</div>';
  }

  function mountGearWeightWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();
    var wornState = _getWornState();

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
      // Canonical weight-type semantics: numeric markedAsWeightType 1 = worn,
      // 2 = consumable (server normalizeSheetWeightType); isWorn/isConsumable
      // booleans are the MissionPlanner plan shape.
      if (wtType === '1') wtType = 'worn';
      else if (wtType === '2') wtType = 'consumable';
      else if (!wtType && item.isWorn === true) wtType = 'worn';
      else if (!wtType && item.isConsumable === true) wtType = 'consumable';
      var isWorn = (wornState[name] === true) || (wtType === 'worn');

      if (isWorn) wornWt += wt;
      else if (wtType === 'consumable') consWt += wt;
      else carryWt += wt;
    }

    var totalPackWt = carryWt + consWt;
    var skinOutWt = totalPackWt + wornWt;
    var targetUl = 4500; // 4.5 kg UL Base Pack Weight target
    var over = carryWt > targetUl;
    var delta = carryWt - targetUl;
    var pct = Math.min(100, Math.round((carryWt / 8000) * 100));

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight Breakdown</span>' +
        '<span class="gw-total">' + _fmtKg(totalPackWt) + ' Pack</span>' +
      '</div>' +

      // Ghost-packed warning (user request): items packed directly from a
      // NOT-IN-CLOSET recommendation exist only in the pack, not the closet.
      _ghostWarnHtml(items, packed) +

      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:var(--accent,#06b6d4);"></span>Base Weight (BPW)</span><span class="gw-val">' + _fmtKg(carryWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:var(--warning,#f59e0b);"></span>Consumables</span><span class="gw-val">' + _fmtKg(consWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:#94a3b8;"></span>Worn Gear</span><span class="gw-val">' + _fmtKg(wornWt) + '</span></div>' +
      '<div class="gw-row gw-total"><span class="gw-lbl"><span class="gw-dot" style="background:var(--success,#10b981);"></span>Total Skin-Out</span><span class="gw-val">' + _fmtKg(skinOutWt) + '</span></div>' +

      '<div class="gw-row gw-target">' +
        '<span class="gw-lbl">&#127919; UL Target (BPW &le; 4.5 kg)</span>' +
        '<span class="gw-val' + (over ? ' gw-over' : ' gw-under') + '">' +
          (over ? '+' + _fmtKg(delta) + ' over' : '-' + _fmtKg(Math.abs(delta)) + ' under (Dialed)') +
        '</span>' +
      '</div>' +

      '<div class="gw-scale"><div class="gw-scale-fill" style="width:' + pct + '%;"></div></div>' +
      '<div class="gw-labels"><span>0 kg</span><span style="color:var(--success);">' + (carryWt > 0 ? (carryWt/1000).toFixed(1) : '3.4') + ' (BPW)</span><span style="color:var(--warning);">4.5 (UL Target)</span><span style="color:var(--critical);">8+ kg</span></div>';

    // Optimization tip
    if (over && carryWt > 0) {
      html += '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--warning,#f59e0b);">Over UL target.</strong> Review your carry items — every gram counts on long approaches.</span></div>';
    } else if (carryWt > 0) {
      html += '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--accent,#06b6d4);">UL Dialed:</strong> Base pack weight is within target. High mobility secured.</span></div>';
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
      '.gw-scale { height:6px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; margin:8px 0 4px; } ' +
      '.gw-scale-fill { position:absolute; inset:0; border-radius:99px; background:linear-gradient(90deg,var(--success,#10b981) 0%,#34d399 100%); transition:width 0.4s ease; } ' +
      '.gw-labels { display:flex; justify-content:space-between; font-size:7px; color:var(--text-tertiary); font-weight:800; letter-spacing:0.3px; } ' +
      '.gw-tip { margin-top:10px; padding:8px 10px; border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.04); border:1px solid rgba(6,182,212,0.08); font-size:10px; line-height:1.5; display:flex; gap:8px; } ' +
      // Ghost-packed warning (packed but not in closet yet — user request).
      '.gw-ghost-warn { margin-top:10px; padding:8px 10px; border-radius:var(--radius-sm,8px); background:rgba(245,158,11,0.07); border:1px solid rgba(245,158,11,0.25); font-size:10px; line-height:1.5; display:flex; gap:8px; align-items:flex-start; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-ghost-ico { font-size:12px; flex-shrink:0; line-height:1.3; } ' +
      '.gw-ghost-txt strong { color:var(--warning,#f59e0b); font-weight:800; } ';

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
