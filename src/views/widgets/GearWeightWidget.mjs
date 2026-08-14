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

  // BPW crossing tracker: celebrates once when the user packs/lightens their
  // way under the 4.5 kg UL target (mockup `scaleCelebrate`). Module-scope
  // because the widget re-mounts on every pack change; undefined = first
  // render, so a pack that already starts dialed does NOT celebrate.
  var _prevUnder = undefined;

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
    var maxScaleG = 9000;
    var basePct = Math.min(100, Math.round((carryWt / maxScaleG) * 100));
    var consPct = Math.min(100, Math.round((consWt / maxScaleG) * 100));
    var wornPct = Math.min(100, Math.round((wornWt / maxScaleG) * 100));
    // Weight scale celebration (mockup scaleCelebrate): crossing from over →
    // under the UL target fires a one-shot pulse animation + toast. Tracked
    // at module scope because the card re-mounts on each pack change.
    var nowUnder = !over;
    var celebrate = (_prevUnder === false && nowUnder);
    _prevUnder = nowUnder;

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight Breakdown</span>' +
        '<span class="gw-total">' + _fmtKg(totalPackWt) + ' Pack</span>' +
      '</div>' +

      // Ghost-packed warning (user request): items packed directly from a
      // NOT-IN-CLOSET recommendation exist only in the pack, not the closet.
      _ghostWarnHtml(items, packed) +

      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:#06b6d4;color:#06b6d4;"></span>Base Weight (BPW)</span><span class="gw-val">' + _fmtKg(carryWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:#f59e0b;color:#f59e0b;"></span>Consumables</span><span class="gw-val">' + _fmtKg(consWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-dot" style="background:#94a3b8;color:#94a3b8;"></span>Worn Gear</span><span class="gw-val">' + _fmtKg(wornWt) + '</span></div>' +
      '<div class="gw-row gw-total"><span class="gw-lbl"><span class="gw-dot" style="background:#10b981;color:#10b981;"></span>Total Skin-Out</span><span class="gw-val">' + _fmtKg(skinOutWt) + '</span></div>' +

      '<div class="gw-row gw-target">' +
        '<span class="gw-lbl">&#127919; UL Target (BPW &le; 4.5 kg)</span>' +
        '<span class="gw-val' + (over ? ' gw-over' : ' gw-under') + '">' +
          (over ? '▲ +' + _fmtKg(delta) + ' over · Heavy' : '✓ -' + _fmtKg(Math.abs(delta)) + ' under · Dialed') +
        '</span>' +
      '</div>' +

      '<div class="gw-scale' + (celebrate ? ' celebrate' : '') + '" title="BPW (Cyan) + Consumables (Amber) + Worn (Slate) vs 4.5kg UL Target (Red line)">' +
        '<div class="gw-scale-base" style="width:' + basePct + '%;"></div>' +
        '<div class="gw-scale-cons" style="width:' + consPct + '%;"></div>' +
        '<div class="gw-scale-worn" style="width:' + wornPct + '%;"></div>' +
        '<div class="gw-target-pin" style="left:50%;" title="4.5 kg UL Limit"></div>' +
      '</div>' +
      '<div class="gw-labels"><span>0 kg</span><span style="color:#06b6d4;">' + (carryWt > 0 ? (carryWt/1000).toFixed(1) + ' BPW' : 'BPW') + '</span><span style="color:#f43f5e;">4.5 UL Target</span><span>9.0 kg</span></div>';

    // Dynamic optimization tip: re-evaluates specific pack composition
    var tipHtml = '';
    if (carryWt === 0) {
      tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--text-secondary,#94a3b8);">Pack is empty.</strong> Mark items as packed to evaluate base weight against the 4.5 kg UL target.</span></div>';
    } else if (over) {
      // Find the heaviest carried item to suggest optimization
      var heaviest = null;
      for (var hi = 0; hi < items.length; hi++) {
        var hItem = items[hi];
        if (!hItem) continue;
        var hName = hItem.name || hItem.item || '';
        if (packed[hName] !== true) continue;
        var hType = (hItem.weightType || hItem.markedAsWeightType || '').toString().toLowerCase();
        if (hType === '1' || hType === 'worn' || (wornState[hName] === true) || hItem.isWorn === true) continue;
        if (hType === '2' || hType === 'consumable' || hItem.isConsumable === true) continue;
        var hWt = hItem.weight != null ? Number(hItem.weight) : 0;
        if (!heaviest || hWt > heaviest.wt) {
          heaviest = { name: hName, wt: hWt };
        }
      }
      if (heaviest && heaviest.wt >= 400) {
        tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--warning,#f59e0b);">Over UL target (+ ' + _fmtKg(delta) + ').</strong> Heaviest carry: <em>' + _esc(heaviest.name) + '</em> (' + _fmtWt(heaviest.wt) + '). Swapping it can dial your BPW.</span></div>';
      } else {
        tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--warning,#f59e0b);">Over UL target (+ ' + _fmtKg(delta) + ').</strong> Consider moving non-essential items or swapping to lighter alternatives.</span></div>';
      }
    } else {
      tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--accent,#06b6d4);">UL Dialed (' + _fmtKg(carryWt) + ' BPW):</strong> ' + _fmtKg(Math.abs(delta)) + ' under the 4.5 kg threshold. High mobility secured.</span></div>';
    }
    html += tipHtml;

    html += '</div>';

    slotEl.innerHTML = html;

    if (celebrate && window.globalShowToast) {
      window.globalShowToast('BPW under 4.5 kg — Dialed!', { message: 'Base Pack Weight ' + _fmtKg(carryWt) + ' is now under the UL target.', variant: 'success' });
    }
  }

  function unmountGearWeightWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Inject styles ────────────────────────────────────────────────────
  if (typeof document !== 'undefined' && !document.getElementById('gw-styles')) {
    var style = document.createElement('style');
    style.id = 'gw-styles';
    style.textContent =
      '.gw-card { background:linear-gradient(170deg,rgba(20,26,46,0.92) 0%,rgba(13,17,32,0.96) 100%); border:1px solid rgba(255,255,255,0.10); border-radius:var(--radius-lg,16px); padding:16px 18px; box-shadow:0 16px 36px rgba(0,0,0,0.45); border-top:3px solid var(--accent,#06b6d4); position:relative; overflow:hidden; } ' +
      '.gw-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:12px; } ' +
      '.gw-title { display:flex; align-items:center; gap:8px; font-family:Outfit,sans-serif; font-weight:850; font-size:11px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gw-emoji { font-size:14px; } ' +
      '.gw-total { font-family:Outfit,sans-serif; font-weight:900; font-size:16px; color:#67e8f9; text-shadow:0 0 16px rgba(6,182,212,0.4); } ' +
      '.gw-row { display:flex; align-items:center; justify-content:space-between; padding:6px 0; border-bottom:1px dashed rgba(255,255,255,0.05); font-size:11.5px; } ' +
      '.gw-row:last-of-type { border-bottom:none; } ' +
      '.gw-lbl { display:flex; align-items:center; gap:8px; color:var(--text-secondary,#94a3b8); font-weight:500; } ' +
      '.gw-dot { width:9px; height:9px; border-radius:99px; flex-shrink:0; box-shadow:0 0 6px currentColor; } ' +
      '.gw-val { font-family:ui-monospace,monospace; font-weight:700; color:var(--text-primary,#f8fafc); font-size:12px; } ' +
      '.gw-total { padding:10px 10px 8px; margin:6px -4px 0; background:rgba(16,185,129,0.06); border:1px solid rgba(16,185,129,0.18); border-radius:10px; } ' +
      '.gw-total .gw-lbl { font-weight:700; color:#6ee7b7; } ' +
      '.gw-total .gw-val { color:#34d399; font-size:14px; font-weight:800; text-shadow:0 0 10px rgba(16,185,129,0.3); } ' +
      '.gw-target { padding:8px 10px; margin-top:8px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:10px; border-bottom:none; } ' +
      '.gw-target .gw-lbl { color:var(--text-tertiary,#64748b); font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; } ' +
      '.gw-target .gw-val { font-size:10px; font-weight:800; padding:3px 8px; border-radius:6px; letter-spacing:0.3px; text-transform:uppercase; } ' +
      '.gw-over { color:#fbbf24 !important; background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.35); box-shadow:0 0 10px rgba(245,158,11,0.2); } ' +
      '.gw-under { color:#34d399 !important; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.35); box-shadow:0 0 10px rgba(16,185,129,0.2); } ' +
      '.gw-scale { height:10px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; margin:10px 0 6px; display:flex; box-shadow:inset 0 1px 3px rgba(0,0,0,0.5); border:1px solid rgba(255,255,255,0.06); } ' +
      '.gw-scale.celebrate { animation:scaleCelebrate 0.6s ease-out; } ' +
      '.gw-scale.celebrate .gw-scale-base { box-shadow:0 0 18px rgba(16,185,129,0.6); } ' +
      '@keyframes scaleCelebrate { 0% { transform:scaleY(1); } 30% { transform:scaleY(1.8); } 60% { transform:scaleY(0.9); } 100% { transform:scaleY(1); } } ' +
      '.gw-scale-base { height:100%; background:linear-gradient(90deg,#06b6d4,#3b82f6); box-shadow:0 0 12px rgba(6,182,212,0.4); transition:width 0.3s ease; } ' +
      '.gw-scale-cons { height:100%; background:linear-gradient(90deg,#f59e0b,#fbbf24); box-shadow:0 0 12px rgba(245,158,11,0.3); transition:width 0.3s ease; } ' +
      '.gw-scale-worn { height:100%; background:linear-gradient(90deg,#64748b,#94a3b8); transition:width 0.3s ease; } ' +
      '.gw-target-pin { position:absolute; top:0; bottom:0; width:2px; background:#f43f5e; box-shadow:0 0 8px #f43f5e; z-index:2; } ' +
      '.gw-labels { display:flex; justify-content:space-between; font-size:7.5px; color:var(--text-tertiary); font-family:ui-monospace,monospace; font-weight:700; letter-spacing:0.3px; } ' +
      '.gw-tip { margin-top:12px; padding:10px 12px; border-radius:var(--radius-sm,8px); background:linear-gradient(135deg,rgba(6,182,212,0.06),rgba(155,89,182,0.04)); border:1px solid rgba(6,182,212,0.15); font-size:10.5px; line-height:1.5; display:flex; gap:8px; } ' +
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
