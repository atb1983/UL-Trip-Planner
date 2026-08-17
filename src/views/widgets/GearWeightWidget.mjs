/**
 * GearWeightWidget.mjs — V3 Weight Breakdown side card.
 * =======================================================
 *
 * Mounts into the right side panel on the Active Trip view.
 * Shows Carry / Worn / Consumables / Base weight + UL target bar.
 *
 * Data: reads the pack item list the same way GearPackWidget does — planned
 * trip gear (window.lastApiResult.totalList) UNION the owned closet, with
 * ghost-packed NOT-IN-CLOSET items injected — plus the packed checklist
 * (td_gear_checklist), worn state, and ghost map.
 *
 * Mount: window.mountGearWeightWidget(slotEl, props)
 * Window-attached; registered as 'GearWeight' in WidgetRegistry.
 */

// Canonical ghost-packed map reader (td_gear_packed_missing) lives in
// GearPackCore.mjs — single source of truth shared with the Gear Pack widget
// and the Category Distribution card (decomposition + side-widget audit).
import { _getGhostPacked } from '/js/widgets/GearPackCore.mjs';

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

  // Normalized name for dedup — strips emoji/punctuation so a planned item
  // ('Puffy Jacket 🧥') and its closet twin ('Puffy Jacket') count as one.
  // Mirrors GearPackWidget._normGearName so both surfaces resolve items the
  // same way (single source of truth for the pack item list).
  function _normGearName(n) {
    return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function _getOwnedClosetItems() {
    var closet = [];
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) closet = all.slice();
      }
    } catch (_) {}
    if (!closet.length) {
      try {
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('td_all_gear'));
        if (raw) closet = JSON.parse(raw);
      } catch (_) {}
    }
    return closet;
  }

  // The weight card's item list = planned trip gear UNION the owned closet
  // (when a plan exists), deduped by normalized name — the SAME resolution
  // GearPackWidget._getGearItems uses. Before this, the card only read
  // window.lastApiResult.totalList, a Plan-Trip dashboard global; on the
  // Active Trip view it is absent, so a fully-packed pack rendered as "Pack
  // is empty" (user report). With no plan the closet is the list.
  // Ghost-packed NOT-IN-CLOSET items (td_gear_packed_missing) are injected
  // as _ghost rows (skipping any name already backed by a real row) so a
  // ghost-only pack still computes its weight and isn't flagged empty.
  function _getItems() {
    try {
      var items = [];
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        items = window.lastApiResult.totalList.slice();
      }
      var closet = _getOwnedClosetItems();
      var seen = {};
      for (var i = 0; i < items.length; i++) {
        seen[_normGearName(items[i].name || items[i].item)] = 1;
      }
      for (var ci = 0; ci < closet.length; ci++) {
        var key = _normGearName(closet[ci].name || closet[ci].item);
        if (!key || seen[key]) continue;
        seen[key] = 1;
        items.push(closet[ci]);
      }
      var ghostMap = _getGhostPacked();
      for (var gk in ghostMap) {
        if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
        var gKey = _normGearName(gk);
        if (!gKey || seen[gKey]) continue;
        seen[gKey] = 1;
        var gd = ghostMap[gk];
        items.push({ name: gk, item: gk, weight: (gd && Number(gd.wt)) || 0, _ghost: true });
      }
      return items;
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

  // _getGhostPacked is imported from GearPackCore.mjs (the canonical reader
  // shared with the Gear Pack widget + Category card).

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

    var carryWt = 0, wornWt = 0, consWt = 0, packedCount = 0;

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var isPacked = packed[name] === true;
      if (!isPacked) continue;
      packedCount++;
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
    // Empty-pack warning state — the SAME condition as the Gear Pack's
    // confirm CTA (gp-confirm-wrap.warn-empty: packedCount === 0), so the
    // card warns in the same amber when nothing is packed instead of showing
    // a misleading green "Dialed" badge.
    var emptyPack = packedCount === 0;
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
    // Celebrate only on a real over→under crossing of the UL target with
    // items actually packed — an EMPTY pack (carryWt 0) also reads as
    // "under", so clearing a heavy pack must NOT fire the Dialed! toast
    // (side-widget audit catch).
    var celebrate = (_prevUnder === false && nowUnder && !emptyPack);
    _prevUnder = nowUnder;

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight Breakdown</span>' +
        '<span class="gw-total">' + _fmtKg(totalPackWt) + ' Pack</span>' +
      '</div>' +

      // Ghost-packed warning (user request): items packed directly from a
      // NOT-IN-CLOSET recommendation exist only in the pack, not the closet.
      _ghostWarnHtml(items, packed) +

      // Row icons follow the pack's Counts-As vocabulary (🎒 carry / 👕 worn
      // / 🍵 consumed) so the card reads consistently with the gear rows the
      // user is looking at (user request: Weight Breakdown icons). Base
      // Weight = red backpack, Worn Gear = blue t-shirt, Consumables = amber
      // cup, Total Skin-Out = green footprints (same icon as the pack
      // summary's Total metric). The icon color doubles as the glow color
      // (currentColor drop-shadow).
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-ico" style="color:#f43f5e;" aria-hidden="true">&#127890;</span>Base Weight (BPW)</span><span class="gw-val">' + _fmtKg(carryWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-ico" style="color:#f59e0b;" aria-hidden="true">&#127861;</span>Consumables</span><span class="gw-val">' + _fmtKg(consWt) + '</span></div>' +
      '<div class="gw-row"><span class="gw-lbl"><span class="gw-ico" style="color:#3b82f6;" aria-hidden="true">&#128085;</span>Worn Gear</span><span class="gw-val">' + _fmtKg(wornWt) + '</span></div>' +
      '<div class="gw-row gw-sum-row"><span class="gw-lbl"><span class="gw-ico" style="color:#10b981;" aria-hidden="true">&#128099;</span>Total Skin-Out</span><span class="gw-val">' + _fmtKg(skinOutWt) + '</span></div>' +

      '<div class="gw-row gw-target' + (emptyPack ? ' gw-target-warn' : '') + '">' +
        '<span class="gw-lbl">&#127919; UL Target (BPW &le; 4.5 kg)</span>' +
        // Empty state: plain value (no amber pill — user request: "remove
        // class gw-val gw-warn"), shortened to fit the row on one line; the
        // row border (gw-target-warn) + the tip below still carry the amber
        // warning treatment, and the tip explains "mark items as packed".
        '<span class="gw-val' + (emptyPack ? '' : (over ? ' gw-over' : ' gw-under')) + '">' +
          (emptyPack ? '&#9650; Pack is empty' : (over ? '▲ +' + _fmtKg(delta) + ' over · Heavy' : '✓ -' + _fmtKg(Math.abs(delta)) + ' under · Dialed')) +
        '</span>' +
      '</div>' +

      '<div class="gw-scale' + (celebrate ? ' celebrate' : '') + '" title="BPW (Cyan) + Consumables (Amber) + Worn (Slate) vs 4.5kg UL Target (Red line)">' +
        '<div class="gw-scale-base" style="width:' + basePct + '%;"></div>' +
        '<div class="gw-scale-cons" style="width:' + consPct + '%;"></div>' +
        '<div class="gw-scale-worn" style="width:' + wornPct + '%;"></div>' +
        '<div class="gw-target-pin" style="left:50%;" title="4.5 kg UL Limit"></div>' +
      '</div>' +
      '<div class="gw-labels"><span>0 kg</span><span style="color:#f43f5e;">' + (carryWt > 0 ? (carryWt/1000).toFixed(1) + ' BPW' : 'BPW') + '</span><span style="color:#f43f5e;">4.5 UL Target</span><span>9.0 kg</span></div>';

    // Dynamic optimization tip: re-evaluates specific pack composition
    var tipHtml = '';
    if (emptyPack) {
      // Amber warning — matches the Gear Pack confirm CTA's warn-empty state.
      tipHtml = '<div class="gw-tip gw-tip-warn"><span>&#9888;&#65039;</span><span><strong style="color:#f59e0b;">Pack is empty.</strong> Mark items as packed to evaluate base weight against the 4.5 kg UL target.</span></div>';
    } else if (carryWt === 0) {
      tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--text-secondary,#94a3b8);">Only worn / consumable gear packed.</strong> Add carry items to evaluate base weight against the 4.5 kg UL target.</span></div>';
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
      // Reskin (user request): layered radial glows + hover lift + sheen
      // sweep, glow dots, and a shimmering stacked scale — every surface is
      // reactive to hover (rows slide + glow, badges lift, pin flares).
      // prefers-reduced-motion disables the motion at the end of the block.
      '.gw-card { background:radial-gradient(130% 100% at 88% -12%,rgba(6,182,212,0.18),transparent 55%),radial-gradient(120% 100% at -8% 112%,rgba(16,185,129,0.12),transparent 55%),linear-gradient(175deg,rgba(17,24,39,0.96) 0%,rgba(11,17,32,0.98) 100%); border:1px solid rgba(255,255,255,0.12); border-radius:18px; padding:16px 18px; box-shadow:0 20px 48px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.05); border-top:3px solid var(--accent,#06b6d4); position:relative; overflow:hidden; transition:transform 0.25s ease,box-shadow 0.25s ease,border-color 0.25s ease; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gw-card::before { content:""; position:absolute; top:0; left:0; right:0; height:1px; background:linear-gradient(90deg,transparent,rgba(103,232,249,0.6),transparent); pointer-events:none; } ' +
      '.gw-card::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(115deg,transparent 32%,rgba(255,255,255,0.06) 50%,transparent 68%); transform:translateX(-110%); transition:transform 0.9s ease; } ' +
      '.gw-card:hover { transform:translateY(-2px); border-color:rgba(6,182,212,0.45); box-shadow:0 26px 60px rgba(0,0,0,0.7),0 0 32px rgba(6,182,212,0.2); } ' +
      '.gw-card:hover::after { transform:translateX(110%); } ' +
      '.gw-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gw-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Outfit,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gw-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(6,182,212,0.65)); } ' +
      '.gw-total { font-family:var(--font-display,Outfit,sans-serif); font-weight:900; font-size:15px; color:#67e8f9; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.35); padding:3px 10px; border-radius:99px; text-shadow:0 0 14px rgba(6,182,212,0.5); box-shadow:0 0 14px rgba(6,182,212,0.2); transition:all 0.25s ease; } ' +
      '.gw-card:hover .gw-total { transform:scale(1.05); text-shadow:0 0 24px rgba(6,182,212,0.85); box-shadow:0 0 20px rgba(6,182,212,0.35); } ' +
      '.gw-row { display:flex; align-items:center; justify-content:space-between; padding:8px 10px; margin:0 -4px; border-bottom:1px solid rgba(255,255,255,0.04); font-size:11.5px; border-radius:10px; transition:background 0.2s ease,transform 0.2s ease,padding-left 0.2s ease; } ' +
      '.gw-row:last-of-type { border-bottom:none; } ' +
      '.gw-row:hover { background:rgba(255,255,255,0.05); transform:translateX(3px); padding-left:14px; } ' +
      '.gw-lbl { display:flex; align-items:center; gap:9px; color:var(--text-secondary,#94a3b8); font-weight:600; transition:color 0.2s ease; } ' +
      '.gw-row:hover .gw-lbl { color:var(--text-primary,#f8fafc); } ' +
      '.gw-ico { width:24px; height:24px; border-radius:7px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:13px; flex-shrink:0; line-height:1; filter:drop-shadow(0 0 6px currentColor); transition:transform 0.2s ease,filter 0.2s ease; } ' +
      '.gw-row:hover .gw-ico { transform:scale(1.18) rotate(-6deg); filter:drop-shadow(0 0 10px currentColor); } ' +
      '.gw-val { font-family:var(--font-display,Outfit,monospace); font-weight:800; color:var(--text-primary,#f8fafc); font-size:12.5px; transition:color 0.2s ease; } ' +
      '.gw-sum-row { padding:10px 12px 9px; margin:8px -4px 0; background:linear-gradient(135deg,rgba(16,185,129,0.12),rgba(6,182,212,0.06)); border:1.5px solid rgba(16,185,129,0.3); border-radius:12px; box-shadow:0 0 18px rgba(16,185,129,0.15); transition:transform 0.2s ease,box-shadow 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-sum-row:hover { transform:translateY(-1px); box-shadow:0 0 24px rgba(16,185,129,0.3); border-color:rgba(16,185,129,0.55); } ' +
      '.gw-sum-row .gw-lbl { font-weight:800; color:#6ee7b7; font-size:12px; } ' +
      '.gw-sum-row .gw-val { color:#34d399; font-size:14.5px; font-weight:900; text-shadow:0 0 12px rgba(16,185,129,0.4); } ' +
      '.gw-target { padding:9px 12px; margin-top:10px; background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.09); border-radius:12px; border-bottom:none; transition:background 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-target:hover { background:rgba(255,255,255,0.06); border-color:rgba(245,158,11,0.35); } ' +
      '.gw-target .gw-lbl { color:var(--text-tertiary,#64748b); font-size:9.5px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; flex-shrink:1; } ' +
      '.gw-target .gw-val { font-size:9.5px; font-weight:850; padding:3px 9px; border-radius:6px; letter-spacing:0.4px; text-transform:uppercase; white-space:nowrap; flex-shrink:0; transition:transform 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-target:hover .gw-val { transform:translateY(-1px); } ' +
      '.gw-over { color:#fbbf24 !important; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.45); box-shadow:0 0 12px rgba(245,158,11,0.25); } ' +
      '.gw-under { color:#34d399 !important; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.45); box-shadow:0 0 12px rgba(16,185,129,0.25); } ' +
      '.gw-target-warn { border-color:rgba(245,158,11,0.4); } ' +
      '.gw-target-warn:hover { border-color:rgba(245,158,11,0.65); background:rgba(245,158,11,0.08); } ' +
      '.gw-tip.gw-tip-warn { background:linear-gradient(135deg,rgba(245,158,11,0.14),rgba(245,158,11,0.05)); border:1px solid rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.15); } ' +
      '.gw-tip.gw-tip-warn:hover { border-color:rgba(245,158,11,0.7); box-shadow:0 4px 18px rgba(245,158,11,0.25); } ' +
      '.gw-scale { height:12px; background:rgba(0,0,0,0.4); border-radius:99px; position:relative; overflow:hidden; margin:12px 0 6px; display:flex; box-shadow:inset 0 1px 4px rgba(0,0,0,0.6); border:1px solid rgba(255,255,255,0.09); transition:transform 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-scale::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(90deg,transparent,rgba(255,255,255,0.2),transparent); background-size:70px 100%; background-repeat:no-repeat; animation:gwShimmer 2.6s linear infinite; } ' +
      '@keyframes gwShimmer { 0% { background-position:-70px 0; } 100% { background-position:calc(100% + 70px) 0; } } ' +
      '.gw-scale:hover { transform:scaleY(1.22); box-shadow:0 0 20px rgba(6,182,212,0.35); } ' +
      '.gw-scale.celebrate { animation:scaleCelebrate 0.6s ease-out; } ' +
      '.gw-scale.celebrate .gw-scale-base { box-shadow:0 0 22px rgba(16,185,129,0.7); } ' +
      '@keyframes scaleCelebrate { 0% { transform:scaleY(1); } 30% { transform:scaleY(1.8); } 60% { transform:scaleY(0.9); } 100% { transform:scaleY(1); } } ' +
      '.gw-scale-base { height:100%; background:linear-gradient(90deg,#f43f5e,#fb7185); box-shadow:0 0 12px rgba(244,63,94,0.45); transition:width 0.5s cubic-bezier(.22,1,.36,1),filter 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-scale-cons { height:100%; background:linear-gradient(90deg,#f59e0b,#fbbf24); box-shadow:0 0 12px rgba(245,158,11,0.35); transition:width 0.5s cubic-bezier(.22,1,.36,1),filter 0.2s ease; } ' +
      '.gw-scale-worn { height:100%; background:linear-gradient(90deg,#3b82f6,#60a5fa); box-shadow:0 0 10px rgba(59,130,246,0.3); transition:width 0.5s cubic-bezier(.22,1,.36,1),filter 0.2s ease; } ' +
      '.gw-scale:hover .gw-scale-base { filter:brightness(1.3); } ' +
      '.gw-scale:hover .gw-scale-cons { filter:brightness(1.22); } ' +
      '.gw-scale:hover .gw-scale-worn { filter:brightness(1.18); } ' +
      '.gw-target-pin { position:absolute; top:0; bottom:0; width:2px; background:#f43f5e; box-shadow:0 0 10px #f43f5e; z-index:2; transition:box-shadow 0.2s ease; } ' +
      '.gw-scale:hover .gw-target-pin { box-shadow:0 0 18px #f43f5e; } ' +
      '.gw-labels { display:flex; justify-content:space-between; font-size:8px; color:var(--text-tertiary,#64748b); font-family:ui-monospace,monospace; font-weight:800; letter-spacing:0.3px; } ' +
      '.gw-tip { margin-top:12px; padding:10px 14px; border-radius:10px; background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(124,111,240,0.06)); border:1px solid rgba(6,182,212,0.2); font-size:10.5px; line-height:1.5; display:flex; gap:9px; transition:transform 0.2s ease,border-color 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-tip:hover { transform:translateY(-1px); border-color:rgba(6,182,212,0.45); box-shadow:0 4px 16px rgba(6,182,212,0.18); } ' +
      '.gw-ghost-warn { margin-top:10px; padding:9px 12px; border-radius:10px; background:rgba(245,158,11,0.09); border:1px solid rgba(245,158,11,0.32); font-size:10.5px; line-height:1.5; display:flex; gap:9px; align-items:flex-start; color:var(--text-secondary,#94a3b8); transition:background 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-ghost-warn:hover { background:rgba(245,158,11,0.15); border-color:rgba(245,158,11,0.55); } ' +
      '.gw-ghost-ico { font-size:13px; flex-shrink:0; line-height:1.3; } ' +
      '.gw-ghost-txt strong { color:var(--warning,#f59e0b); font-weight:800; } ' +
      '@media (prefers-reduced-motion:reduce){.gw-card,.gw-card::after,.gw-row,.gw-ico,.gw-lbl,.gw-val,.gw-total,.gw-sum-row,.gw-target,.gw-target .gw-val,.gw-scale,.gw-scale-base,.gw-scale-cons,.gw-scale-worn,.gw-target-pin,.gw-tip,.gw-ghost-warn{transition:none!important}.gw-card::after{transform:none}.gw-scale::after,.gw-scale.celebrate{animation:none!important}} ';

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
