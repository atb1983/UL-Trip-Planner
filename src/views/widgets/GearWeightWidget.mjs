/**
 * GearWeightWidget.mjs — V2 Weight Breakdown side card (mockup parity).
 * ======================================================================
 *
 * Mounts into the right side panel on the Active Trip view. Matches the
 * gear_pack_and_sidebar_v2 mockup's sidebar card: BPW hero display (big
 * number + dialed flag + UL-target note), 3 segment weight bars (Packable
 * Base / Worn & Carried / Consumables), a packing progress card with Pack All
 * / Unpack All, and the Confirm Gear CTA (dialed / warning states).
 *
 * Data: reads the pack item list the same way GearPackWidget does — planned
 * trip gear (window.lastApiResult.totalList) UNION the owned closet, with
 * ghost-packed NOT-IN-CLOSET items injected — plus the packed checklist
 * (td_gear_checklist), worn state, and ghost map.
 *
 * Mount: window.mountGearWeightWidget(slotEl, props)
 * Window-attached; registered as 'GearWeight' in WidgetRegistry.
 */

// Canonical pack helpers live in GearPackCore.mjs — single source of truth
// shared with the Gear Pack widget and the Category Distribution card
// (decomposition + side-widget audit). _getGhostPacked reads the
// ghost-packed map; _readConfirmState / _persistConfirm own the gear
// confirmation contract; _writeChecklist persists the live checklist (and
// invalidates confirmation) so the sidebar's Pack All / Unpack All buttons
// mutate the SAME pack state the Gear Pack widget reads.
import { _getGhostPacked, _readConfirmState, _persistConfirm, _writeChecklist } from '/js/widgets/GearPackCore.mjs';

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

    // Empty-pack warning state — the SAME condition as the Gear Pack's
    // confirm CTA (gp-confirm-wrap.warn-empty: packedCount === 0), so the
    // card warns in the same amber when nothing is packed instead of showing
    // a misleading green "Dialed" badge.
    var emptyPack = packedCount === 0;
    var totalCount = items.length;
    var pctPacked = totalCount > 0 ? Math.round((packedCount / totalCount) * 100) : 0;
    var targetUl = 4500; // 4.5 kg UL Base Pack Weight target
    var over = carryWt > targetUl;
    var delta = carryWt - targetUl;
    // Weight sub-bar fills scale to the largest of the three segments so the
    // proportions read at a glance (mockup weight-bars-stack).
    var maxBar = Math.max(carryWt, wornWt, consWt, 1);
    var basePct = Math.min(100, Math.round((carryWt / maxBar) * 100));
    var consPct = Math.min(100, Math.round((consWt / maxBar) * 100));
    var wornPct = Math.min(100, Math.round((wornWt / maxBar) * 100));
    // BPW celebration (mockup scaleCelebrate): crossing from over → under the
    // UL target fires a one-shot pulse on the hero number + toast. Tracked at
    // module scope because the card re-mounts on each pack change.
    var nowUnder = !over;
    // Celebrate only on a real over→under crossing of the UL target with
    // items actually packed — an EMPTY pack (carryWt 0) also reads as
    // "under", so clearing a heavy pack must NOT fire the Dialed! toast
    // (side-widget audit catch).
    var celebrate = (_prevUnder === false && nowUnder && !emptyPack);
    _prevUnder = nowUnder;

    // Head status badge (mockup sw-head right side): DIALED UL cyan when
    // under, OVER UL amber when heavy, PACK EMPTY muted when nothing packed.
    var statusTxt = emptyPack ? 'PACK EMPTY' : (over ? 'OVER UL' : 'DIALED UL');
    var statusCls = emptyPack ? ' empty' : (over ? ' over' : ' dialed');

    // BPW hero display (mockup bpw-hero-display): dialed flag + big number +
    // target note. The flag + green note only show for a genuinely dialed
    // pack; over / empty states carry their own amber treatments.
    var flagHtml = (!emptyPack && !over)
      ? '<span class="gw-bpw-flag">&#9889; SUB-4.5KG</span>'
      : '';
    var noteHtml;
    if (emptyPack) {
      noteHtml = '';
    } else if (over) {
      noteHtml = '<span class="gw-note-over">&#9650; ' + Math.round(Math.abs(delta)) + 'g over 4.5kg UL Target</span>';
    } else {
      noteHtml = '<span class="gw-note-under">&#127919; ' + Math.round(Math.abs(delta)) + 'g under 4.5kg UL Target</span>';
    }

    // Confirm CTA state
    var confirmState = _readConfirmState();
    var packedComplete = !!(confirmState && confirmState.packedComplete);
    var ctaIco, ctaLbl, ctaCls;
    if (packedComplete && packedCount > 0) {
      ctaIco = '&#128274;'; ctaLbl = 'Gear Confirmed &#10003;'; ctaCls = ' dialed';
    } else if (packedCount === 0) {
      ctaIco = '&#9888;&#65039;'; ctaLbl = 'Confirm gear packed (0/' + totalCount + ')'; ctaCls = ' warning';
    } else {
      ctaIco = '&#10003;'; ctaLbl = 'Confirm gear packed (' + packedCount + '/' + totalCount + ')'; ctaCls = ' dialed';
    }

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight Breakdown</span>' +
        '<span class="gw-status' + statusCls + '">' + statusTxt + '</span>' +
      '</div>' +

      // Ghost-packed warning (user request): items packed directly from a
      // NOT-IN-CLOSET recommendation exist only in the pack, not the closet.
      _ghostWarnHtml(items, packed) +

      // Base Pack Weight hero display (mockup bpw-hero-display).
      '<div class="gw-bpw-hero' + (celebrate ? ' celebrate' : '') + '">' +
        flagHtml +
        '<div class="gw-bpw-num-group">' +
          '<span class="gw-bpw-label">Base Pack Weight (BPW)</span>' +
          '<div class="gw-bpw-value"><span class="gw-bpw-num">' + (carryWt / 1000).toFixed(2) + '</span><span class="gw-bpw-unit">kg</span></div>' +
          '<div class="gw-bpw-note">' + noteHtml + '</div>' +
        '</div>' +
      '</div>' +

      // 3 segment weight breakdown bars (mockup weight-bars-stack).
      '<div class="gw-wbars">' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot base"></span> Packable Base</span><span class="gw-wbar-val">' + carryWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill base" style="width:' + basePct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot worn"></span> Worn &amp; Carried</span><span class="gw-wbar-val">' + wornWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill worn" style="width:' + wornPct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot consumable"></span> Consumables Food/Water</span><span class="gw-wbar-val">' + consWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill consumable" style="width:' + consPct + '%;"></div></div></div>' +
      '</div>' +

      // Unified Packing Progress & Confirm Card
      '<div class="gw-progress-card">' +
        '<div class="gw-pp-top">' +
          '<span class="gw-pp-status">&#127890; ' + packedCount + ' of ' + totalCount + ' Packed (' + pctPacked + '%)</span>' +
        '</div>' +
        '<div class="gw-pp-track"><div class="gw-pp-fill' + (emptyPack ? ' warn' : '') + '" style="width:' + pctPacked + '%;"></div></div>' +
        '<div class="gw-pp-actions">' +
          '<button type="button" class="gw-pack-btn" data-gw-summary="1" title="View pack summary">🎒 Summary</button>' +
          '<button type="button" class="gw-pack-btn" data-gw-pack-all>&#9989; Pack All</button>' +
          '<button type="button" class="gw-pack-btn" data-gw-unpack-all>&#128260; Unpack All</button>' +
        '</div>' +
        '<div class="gw-confirm-wrap">' +
          '<button type="button" class="gw-confirm-btn' + ctaCls + '" data-gw-confirm>' +
            '<span class="gw-confirm-ico">' + ctaIco + '</span>' +
            '<span class="gw-confirm-lbl">' + ctaLbl + '</span>' +
          '</button>' +
          '<div class="gw-confirm-subtext">Locks in your checklist and unlocks &#128640; Start Trip.</div>' +
        '</div>' +
      '</div>';

    // Dynamic optimization tip: re-evaluates specific pack composition
    var tipHtml = '';
    if (emptyPack) {
      tipHtml = '<div class="gw-tip gw-tip-warn"><span>&#9888;&#65039;</span><span>Select items in the checklist to calculate your Base Pack Weight against the 4.5 kg target.</span></div>';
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

    // Wire the mockup's Pack All / Unpack All + Confirm CTA. Every mutation
    // funnels through the canonical GearPackCore seams (_writeChecklist /
    // _persistConfirm / globalFinishPacking) and re-renders the whole side
    // stack (weight + category + the pack canvas) so all surfaces agree.
    try {
      var summaryBtn = slotEl.querySelector('[data-gw-summary]');
      if (summaryBtn && summaryBtn.addEventListener) {
        summaryBtn.addEventListener('click', function () {
          if (typeof window.globalOpenPackSummaryModal === 'function') {
            window.globalOpenPackSummaryModal();
          } else if (typeof window.globalShowPackSummary === 'function') {
            window.globalShowPackSummary();
          } else {
            var ev = new CustomEvent('td:pack-summary');
            window.dispatchEvent(ev);
          }
        });
      }
      var packAllBtn = slotEl.querySelector('[data-gw-pack-all]');
      if (packAllBtn && packAllBtn.addEventListener) {
        packAllBtn.addEventListener('click', function () {
          var all = {};
          for (var ai = 0; ai < items.length; ai++) {
            var an = items[ai] && (items[ai].name || items[ai].item || '');
            if (an) all[an] = true;
          }
          _writeChecklist(all);
          _refreshSideAndPack();
          if (window.globalShowToast) window.globalShowToast('✅ Pack All', 'All ' + items.length + ' items packed.');
        });
      }
      var unpackAllBtn = slotEl.querySelector('[data-gw-unpack-all]');
      if (unpackAllBtn && unpackAllBtn.addEventListener) {
        unpackAllBtn.addEventListener('click', function () {
          _writeChecklist({});
          _refreshSideAndPack();
          if (window.globalShowToast) window.globalShowToast('🔄 Unpack All', 'Pack cleared.');
        });
      }
      var confirmBtn = slotEl.querySelector('[data-gw-confirm]');
      if (confirmBtn && confirmBtn.addEventListener) {
        confirmBtn.addEventListener('click', function () {
          if (packedCount === 0) {
            if (window.globalShowToast) window.globalShowToast('⚠️ Pack at least one item', 'Select gear items before confirming.');
            return;
          }
          if (window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
            try { window.globalFinishPacking(); } catch (_) {}
          } else {
            _persistConfirm({ packedComplete: true });
            if (window.globalShowToast) window.globalShowToast('🔒 Gear packed', 'All gear confirmed — ready to start!');
          }
          _refreshSideAndPack();
        });
      }
    } catch (_) {}

    if (celebrate && window.globalShowToast) {
      window.globalShowToast('BPW under 4.5 kg — Dialed!', { message: 'Base Pack Weight ' + _fmtKg(carryWt) + ' is now under the UL target.', variant: 'success' });
    }
  }

  // Re-render the whole gear side stack after a sidebar-initiated pack
  // mutation (Pack All / Unpack All / Confirm) so the weight card, the
  // category card and the pack canvas all reflect the new checklist / confirm
  // state immediately. Mirrors GearPackWidget._refreshSideWidgets but from
  // the side card (pack → side refresh already exists; this is the reverse).
  function _refreshSideAndPack() {
    try {
      var wSlot = document.getElementById('at-side-weight-content');
      if (wSlot && window.mountGearWeightWidget) window.mountGearWeightWidget(wSlot);
    } catch (_) {}
    try {
      var cSlot = document.getElementById('at-side-category-content');
      if (cSlot && window.mountGearCategoryWidget) window.mountGearCategoryWidget(cSlot);
    } catch (_) {}
    try {
      var gpSlot = document.getElementById('slot-gearpack-at');
      if (gpSlot && window.mountGearPackWidget) {
        // No progressHost (user request): the pack progress stays in the
        // widget card; the AT side panel only hosts weight + category.
        window.mountGearPackWidget(gpSlot, { showConfirm: true });
      }
    } catch (_) {}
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
      '.gw-card { background:radial-gradient(130% 100% at 88% -12%,rgba(6,182,212,0.18),transparent 55%),radial-gradient(120% 100% at -8% 112%,rgba(16,185,129,0.12),transparent 55%),linear-gradient(175deg,rgba(23,32,54,0.95) 0%,rgba(18,26,46,0.92) 100%); border:1px solid rgba(255,255,255,0.12); border-radius:18px; padding:16px 18px; box-shadow:0 20px 48px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.05); position:relative; overflow:hidden; transition:transform 0.25s ease,box-shadow 0.25s ease,border-color 0.25s ease; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gw-card::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(115deg,transparent 32%,rgba(255,255,255,0.06) 50%,transparent 68%); transform:translateX(-110%); transition:transform 0.9s ease; } ' +
      '.gw-card:hover { transform:translateY(-2px); border-color:rgba(6,182,212,0.45); box-shadow:0 26px 60px rgba(0,0,0,0.7),0 0 32px rgba(6,182,212,0.2); } ' +
      '.gw-card:hover::after { transform:translateX(110%); } ' +
      '.gw-confirm-subtext { text-align:center; font-size:10px; color:var(--text-tertiary,#94a3b8); margin-top:6px; font-weight:600; } ' +
      '.gw-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gw-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Outfit,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gw-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(6,182,212,0.65)); } ' +
      // Head status badge (mockup sw-head right side): mono badge that flips
      // DIALED UL (cyan) / OVER UL (amber) / PACK EMPTY (muted) with state.
      '.gw-status { font-family:ui-monospace,monospace; font-weight:800; font-size:10px; letter-spacing:0.5px; padding:3px 9px; border-radius:6px; transition:all 0.25s ease; } ' +
      '.gw-status.dialed { color:#34d399; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); box-shadow:0 0 10px rgba(16,185,129,0.2); } ' +
      '.gw-status.over { color:#fbbf24; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.4); box-shadow:0 0 10px rgba(245,158,11,0.2); } ' +
      '.gw-status.empty { color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.09); } ' +
      '.gw-card:hover .gw-status { transform:scale(1.05); } ' +
      // BPW hero display (mockup bpw-hero-display).
      '.gw-bpw-hero { position:relative; display:flex; align-items:center; gap:14px; padding:14px 16px; margin-top:4px; background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(16,185,129,0.07)); border:1px solid rgba(6,182,212,0.25); border-radius:14px; transition:transform 0.2s ease,box-shadow 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-bpw-hero:hover { transform:translateY(-1px); border-color:rgba(6,182,212,0.5); box-shadow:0 0 22px rgba(6,182,212,0.22); } ' +
      '.gw-bpw-hero.celebrate { animation:scaleCelebrate 0.6s ease-out; } ' +
      '.gw-bpw-flag { position:absolute; top:8px; right:10px; font-size:8.5px; font-weight:850; font-family:ui-monospace,monospace; letter-spacing:0.4px; padding:2px 7px; border-radius:4px; background:rgba(16,185,129,0.2); border:1px solid rgba(16,185,129,0.4); color:#34d399; } ' +
      '.gw-bpw-num-group { display:flex; flex-direction:column; min-width:0; flex:1; } ' +
      '.gw-bpw-label { font-size:9px; font-weight:750; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-bpw-value { display:flex; align-items:baseline; gap:4px; margin-top:2px; } ' +
      '.gw-bpw-num { font-family:var(--font-display,Outfit,monospace); font-size:30px; font-weight:850; color:#fff; line-height:1.05; letter-spacing:-0.5px; } ' +
      '.gw-bpw-unit { font-size:14px; font-weight:600; color:var(--accent,#06b6d4); } ' +
      '.gw-bpw-note { margin-top:4px; font-size:10.5px; display:flex; align-items:center; gap:5px; } ' +
      '.gw-note-under { color:#34d399; font-weight:700; } ' +
      '.gw-note-over { color:#fbbf24; font-weight:700; } ' +
      '.gw-note-warn { color:#fbbf24; font-weight:700; } ' +
      // 3 segment weight breakdown bars (mockup weight-bars-stack).
      '.gw-wbars { display:flex; flex-direction:column; gap:11px; margin-top:12px; } ' +
      '.gw-wbar { display:flex; flex-direction:column; gap:4px; } ' +
      '.gw-wbar-line { display:flex; align-items:center; justify-content:space-between; font-size:10.5px; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-wbar-type { display:flex; align-items:center; gap:6px; font-weight:650; } ' +
      '.gw-wbar-dot { width:8px; height:8px; border-radius:99px; flex-shrink:0; } ' +
      '.gw-wbar-dot.base { background:var(--accent,#06b6d4); box-shadow:0 0 6px rgba(6,182,212,0.5); } ' +
      '.gw-wbar-dot.worn { background:#a855f7; box-shadow:0 0 6px rgba(168,85,247,0.5); } ' +
      '.gw-wbar-dot.consumable { background:#f59e0b; box-shadow:0 0 6px rgba(245,158,11,0.5); } ' +
      '.gw-wbar-val { font-family:ui-monospace,monospace; font-weight:700; color:var(--text-primary,#f8fafc); font-size:11px; } ' +
      '.gw-wbar-track { height:6px; background:rgba(255,255,255,0.06); border-radius:4px; overflow:hidden; } ' +
      '.gw-wbar-fill { height:100%; border-radius:4px; transition:width 0.5s cubic-bezier(.22,1,.36,1),filter 0.2s ease; } ' +
      '.gw-wbar-fill.base { background:linear-gradient(90deg,#06b6d4,#0891b2); } ' +
      '.gw-wbar-fill.worn { background:linear-gradient(90deg,#a855f7,#9333ea); } ' +
      '.gw-wbar-fill.consumable { background:linear-gradient(90deg,#f59e0b,#d97706); } ' +
      '.gw-wbar:hover .gw-wbar-fill { filter:brightness(1.25); } ' +
      // Pack progress card + Actions + Confirm CTA (unified card).
      '.gw-progress-card { margin-top:14px; background:rgba(0,0,0,0.38); border:1px solid rgba(255,255,255,0.08); border-radius:14px; padding:13px 14px; display:flex; flex-direction:column; gap:10px; transition:border-color 0.2s ease,box-shadow 0.2s ease; box-shadow:0 6px 20px rgba(0,0,0,0.3); } ' +
      '.gw-progress-card:hover { border-color:rgba(6,182,212,0.3); box-shadow:0 8px 24px rgba(0,0,0,0.4),0 0 16px rgba(6,182,212,0.1); } ' +
      '.gw-pp-top { display:flex; align-items:center; justify-content:space-between; gap:8px; } ' +
      '.gw-pp-status { font-size:11.5px; font-weight:750; color:var(--text-primary,#f8fafc); display:flex; align-items:center; gap:6px; font-family:var(--font-display,Outfit,sans-serif); } ' +
      '.gw-pp-actions { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; } ' +
      '.gw-pack-btn { width:100%; margin:0; box-sizing:border-box; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:750; padding:6px 4px; border-radius:8px; cursor:pointer; transition:all 0.15s ease; display:inline-flex; align-items:center; justify-content:center; gap:4px; text-align:center; } ' +
      '.gw-pack-btn:hover { background:rgba(255,255,255,0.12); color:#fff; border-color:rgba(255,255,255,0.22); transform:translateY(-1px); } ' +
      '.gw-pack-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      '.gw-pp-track { height:7px; background:rgba(255,255,255,0.06); border-radius:6px; overflow:hidden; } ' +
      '.gw-pp-fill { height:100%; border-radius:6px; background:linear-gradient(90deg,#06b6d4,#10b981); box-shadow:0 0 10px rgba(16,185,129,0.35); transition:width 0.4s ease; } ' +
      '.gw-pp-fill.warn { background:linear-gradient(90deg,#f59e0b,#d97706); box-shadow:0 0 10px rgba(245,158,11,0.35); } ' +
      '.gw-confirm-wrap { margin-top:2px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:6px; } ' +
      '.gw-confirm-btn { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; margin:0; padding:12px; border:none; border-radius:10px; font-family:var(--font-display,Outfit,sans-serif); font-size:13px; font-weight:850; letter-spacing:0.3px; color:#fff; cursor:pointer; transition:all 0.2s cubic-bezier(.16,1,.3,1); } ' +
      '.gw-confirm-btn.dialed { background:linear-gradient(135deg,#10b981,#059669); box-shadow:0 4px 18px rgba(16,185,129,0.4); } ' +
      '.gw-confirm-btn.dialed:hover { background:linear-gradient(135deg,#34d399,#10b981); transform:translateY(-2px); box-shadow:0 8px 24px rgba(16,185,129,0.5); } ' +
      '.gw-confirm-btn.warning { background:linear-gradient(135deg,#f59e0b,#d97706); box-shadow:0 4px 18px rgba(245,158,11,0.4); } ' +
      '.gw-confirm-btn.warning:hover { background:linear-gradient(135deg,#fbbf24,#f59e0b); transform:translateY(-2px); box-shadow:0 8px 24px rgba(245,158,11,0.5); } ' +
      '.gw-confirm-btn:focus-visible { outline:2px solid #fff; outline-offset:2px; } ' +
      '.gw-tip { margin-top:12px; padding:10px 14px; border-radius:10px; background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(124,111,240,0.06)); border:1px solid rgba(6,182,212,0.2); font-size:10.5px; line-height:1.5; display:flex; gap:9px; transition:transform 0.2s ease,border-color 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-tip:hover { transform:translateY(-1px); border-color:rgba(6,182,212,0.45); box-shadow:0 4px 16px rgba(6,182,212,0.18); } ' +
      '.gw-tip.gw-tip-warn { background:linear-gradient(135deg,rgba(245,158,11,0.14),rgba(245,158,11,0.05)); border:1px solid rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.15); } ' +
      '.gw-tip.gw-tip-warn:hover { border-color:rgba(245,158,11,0.7); box-shadow:0 4px 18px rgba(245,158,11,0.25); } ' +
      '.gw-ghost-warn { margin-top:10px; padding:9px 12px; border-radius:10px; background:rgba(245,158,11,0.09); border:1px solid rgba(245,158,11,0.32); font-size:10.5px; line-height:1.5; display:flex; gap:9px; align-items:flex-start; color:var(--text-secondary,#94a3b8); transition:background 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-ghost-warn:hover { background:rgba(245,158,11,0.15); border-color:rgba(245,158,11,0.55); } ' +
      '.gw-ghost-ico { font-size:13px; flex-shrink:0; line-height:1.3; } ' +
      '.gw-ghost-txt strong { color:var(--warning,#f59e0b); font-weight:800; } ' +
      '@keyframes scaleCelebrate { 0% { transform:scale(1); } 30% { transform:scale(1.03); } 60% { transform:scale(0.98); } 100% { transform:scale(1); } } ' +
      '@media (prefers-reduced-motion:reduce){.gw-card,.gw-card::after,.gw-bpw-hero,.gw-bpw-flag,.gw-wbar-fill,.gw-progress-card,.gw-pack-btn,.gw-confirm-btn,.gw-status,.gw-tip,.gw-ghost-warn{transition:none!important}.gw-card::after{transform:none}.gw-bpw-hero.celebrate{animation:none!important}} ';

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
