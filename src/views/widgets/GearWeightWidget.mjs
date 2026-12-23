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
// mutate the SAME pack state the Gear Pack widget reads. The two actions use
// Core's canonical mutation transition rather than rebuilding checklist maps
// in this side-card event handler.
import { _getGhostPacked, _ghostRow, _readConfirmState, _persistConfirm, gearPackChecklistMutation, gearPackWithReadCache, _normGearName, _packedKeySet, _packedKeyHas, _checklistPresentSet, gearPackChecklistProgress, gearPackPackedExtraRows, gearPackStorageKey, _isCarryItem, _rowCountsAs, gearPackWeightOverridesMap, gearPackWornStateMap, packCapacityL, gearResolvedWeight, gearPackPlanMirrorRows, gearPackIsPlanRow, gearPackIsHydrationPlanName, _thumb, _safeUrl } from '/js/widgets/GearPackCore.mjs';
// Canonical packed-items summary builder (the SAME one the Gear Pack's 🎒
// Summary modal renders) — the weight card's Summary button opens its own
// modal with this shared markup so both surfaces never drift.
import { _buildPackSummaryModalHtml, _wirePackSummaryActions, _bpTargetG } from '/js/widgets/GearPackRender.mjs';
// Canonical weight targets + gear-name key (services layer). UL_BASE_TARGET_GRAMS
// is THIS card's target (base pack weight, carry only) — it used to be a local
// 4500 literal, which is how the 4.5 kg card and the 5.0 kg Pack Weight cards
// could each be labelled "UL target" while measuring different quantities (O2).
// (Targets now come from the selected pack through GearPackRender's
// `_bpTargetG`; the canonical UL constants still back its no-pack fallback.)
// The collapsible-card switch has ONE owner: same `.br-card-toggle` class,
// same markup builder and same wiring as the Briefing / Active Trip cards
// (user request). Not a second collapse pattern.
import { cardToggleButtonHtml, wireCardToggle } from '/js/card-toggle.mjs';

  'use strict';

  // BPW crossing tracker: celebrates once when the user packs/lightens their
  // way under the 4.5 kg UL target (mockup `scaleCelebrate`). Module-scope
  // because the widget re-mounts on every pack change; undefined = first
  // render, so a pack that already starts dialed does NOT celebrate.
  var _prevUnder = undefined;

  // Locale-aware copy for the strings this card AUTHORS (the rest of its
  // chrome predates the i18n pass — see widget.gearWeight.* in js/i18n-dict.mjs).
  // Same `globalT → flat dict → td_locale` shape as the Gear Pack's _tGp.
  function _tGw(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + ' kg';
  }

  function _gwIco(name, fallbackSvg) {
    try {
      var icons = window.UL_ICONS || {};
      if (name && icons[name]) return icons[name];
    } catch (_) {}
    return fallbackSvg || '';
  }
  var _GW_SVG_PACK_ALL = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path></svg>';
  var _GW_SVG_UNPACK_ALL = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21V9"></path><path d="m7 14 5-5 5 5"></path><path d="M5 3h14"></path></svg>';
  var _GW_SVG_LOCKED = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V8a4 4 0 1 1 8 0v3"></path></svg>';

  // Item names resolve through GearPackCore's canonical _normGearName (the
  // pack item-list dedupe rule) and the packed flag through its normalized
  // _packedKeyHas — this card's item list is plan ∪ closet, so an item packed
  // under its OTHER name (emoji/case/punctuation twin) used to read as
  // unpacked here while the checklist row showed ticked (audit O4).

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
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (raw) closet = JSON.parse(raw);
      } catch (_) {}
    }
    return closet;
  }

  // Ghost-packed NOT-IN-CLOSET items (td_gear_packed_missing) as `_ghost` rows.
  //
  // This is ONE rule for two callers, and it has to be one: the pack's own
  // summary overlay is handed the CANVAS list (which already carries ghost rows)
  // while this card's summary is handed `_getGearItems()` (the universe, which
  // does not) — so the same dialog dropped packed rows depending on who opened
  // it (user report: "I have elements packed but I don't see them in the
  // summary"). A name already backed by a row is never added twice, so a list
  // that already carries the ghost is unchanged.
  function _withGhostRows(items) {
    var out = Array.isArray(items) ? items.slice() : [];
    var seen = {};
    var i;
    for (i = 0; i < out.length; i++) {
      seen[_normGearName((out[i] && (out[i].name || out[i].item || out[i]._name)) || '')] = 1;
    }
    var ghostMap = {};
    try { ghostMap = _getGhostPacked() || {}; } catch (_) {}
    for (var gk in ghostMap) {
      if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
      var gKey = _normGearName(gk);
      if (!gKey || seen[gKey]) continue;
      seen[gKey] = 1;
      // The row is built by Core's `_ghostRow`, not here: this surface's private
      // literal is how a placeholder packed as WORN or CONSUMABLE ended up
      // counted as CARRY — it omitted `weightType`, so the card's `isWorn` /
      // `wtType` branches had nothing to read and the grams landed in the wrong
      // bar (user report). A field a reader classifies on belongs to the owner,
      // and the weight resolves through the same seam the Category card uses, so
      // a 0 g placeholder cannot read as 0 g here while the other card knows
      // better.
      out.push(_ghostRow(gk, ghostMap[gk]));
    }
    // The PACKED rows among the published extras — above all the plan-derived
    // rows (Water Carry / Food Rations / Electrolyte Tabs). They have no ghost
    // to carry them (Pack All deliberately never ghosts them — a ghost
    // rendered them twice), so without this pass their grams left the Weight
    // Breakdown's bars and the Packed Items Summary the moment they were
    // ticked, while the progress count beside them went on counting them
    // (user report). Ghosts pushed above claim their gap-fill twins first, so
    // nothing is counted twice.
    try {
      var extraRows = gearPackPackedExtraRows(out);
      for (var xi = 0; xi < extraRows.length; xi++) out.push(extraRows[xi]);
    } catch (_) {}
    return out;
  }

  // The weight card's item list = planned trip gear UNION the owned closet
  // (when a plan exists), deduped by normalized name — the SAME resolution
  // GearPackWidget._getGearItems uses. Before this, the card only read
  // window.lastApiResult.totalList, a Plan-Trip dashboard global; on the
  // Active Trip view it is absent, so a fully-packed pack rendered as "Pack
  // is empty" (user report). With no plan the closet is the list, plus the
  // ghost rows every summary needs.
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
      return _withGhostRows(items);
    } catch (_) {}
    return [];
  }

  function _getPacked() {
    try {
      // The surface's own checklist (the simulator's own document on the
      // dashboard) — the key rule is Core's, never a literal here.
      var raw = window.localStorage && window.localStorage.getItem(gearPackStorageKey('td_gear_checklist'));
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

  // The worn/Counts-As state is NOT read here. This file used to keep a private
  // `_getWornState()` that opened `td_gear_worn_state` directly — a
  // second reader of a key `audit:gear-storage-ownership` attributes to
  // GearPackCore, and a reader that also skipped the checklist's own key rule.
  // The pack's `_rowCountsAs` (imported below) is the one that answers the
  // question, so this file asks instead of keeping its own copy of the store.

  // _getGhostPacked is imported from GearPackCore.mjs (the canonical reader
  // shared with the Gear Pack widget + Category card).

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Live packed-items summary modal ref (teleported to <body>). The
  // NOT-IN-CLOSET summary that sat beside it moved to the pack advisory.
  var _gwSummaryOv = null;

  /**
   * The PLAN FAMILY a row name belongs to ("Water Carry 1.0L" → "watercarry",
   * "Electrolyte Tabs x2" → "electrolytetabs"), normalized.
   *
   * The amount the plan bakes into the name is not part of the row's identity: a
   * re-plan RENAMES the row, it does not add one ("Water Carry 2.8L" beside
   * "Water Carry 0.7L" used to read as two rows — the same collapse the plan
   * band does). `_normGearName` already drops the case, spaces and punctuation
   * the two spellings differ by.
   */
  function _planRowKey(name) {
    var n = String(name || '').trim();
    if (!n) return '';
    var m = /^(.*?)\s(?:x\d+|\d+(?:[.,]\d+)?\s?(?:L|kg))$/i.exec(n);
    if (m && m[1]) n = m[1];
    return _normGearName(n);
  }

  /**
   * Is this row one of the plan's two WATER SHARES — the meals' water or the
   * animals' water?
   *
   * They are LINES INSIDE Water Carry (the plan states them as what makes up
   * the carry above them), so their litres are already in that row's figure.
   * Counting them again would add water the walker never packs twice (user
   * instruction 2026-12-13: "don't count twice the pet water or water for
   * cooking as it is already added to the water carry").
   */
  function _planShareRow(name) {
    var k = _planRowKey(name);
    if (!k) return false;
    // The planner's own labels: "Cook & soak water" (the family the pack
    // recognizes) and the mirror's longer "Cooking & soaking water", in English
    // and in the Spanish a row is stored under.
    if (k.indexOf('cooksoakwater') === 0 || k.indexOf('cookingsoakingwater') === 0) return true;
    if (k.indexOf('aguaparacocinar') === 0) return true;
    return k === 'petwater' || k === 'aguaparalamascota';
  }

  // a backpack, the hero shows that pack's avatar/image plus its capacity and
  // the UL-specific weight calculated for the item (gear-detection's
  // capacity-scaled grams). Detection shares GearPackCore._isCarryItem with
  // the Edit Pack capacity advisory so the two surfaces name the same pack.
  function _packedBackpack(items, packedKeys, presentKeys) {
    // The PACK is the carry item that can hold the most, not the first one in
    // list order. A hip belt and the trip's pack are both carry items, and the
    // hero names the trip's pack: a 150 g "Running Belt 1 L" used to headline a
    // 2.31 kg pack because it happened to sit first in the checklist (user
    // report 2026-11-20). An item that states no capacity never displaces one
    // that does.
    //
    // THE PACK ON THE LIST COUNTS EVEN UNTICKED (user request 2026-12-13: "even
    // if we don't pack this, we need to load the info of this pack in the weight
    // breakdown"). The hero states which pack this trip carries and what it
    // holds — that is a fact about the LIST, not about the tick — so a packed
    // carry item wins, and the best one on the list answers when nothing is
    // packed yet. Without the fallback the hero lost the pack's picture, its
    // litres and the target derived from them the moment the reader unticked
    // the bag they had just chosen.
    //
    // …AND "THE LIST" MEANS THIS TRIP'S LIST (user report 2026-12-13: the hero
    // named a "Waist Black Sport Belt · 48 L · 86 g" that is on NO checklist
    // row). `items` is the gear UNIVERSE — the plan's list ∪ the whole owned
    // closet — so the unticked fallback answered with any carry item the user
    // owns, and a bag they never added to this trip stated its litres and its
    // weight as the trip's pack. `presentKeys` is the checklist's own presence
    // set (`_checklistPresentSet`: ticked AND added-but-unticked), so a pack the
    // user put on the list still answers while a closet-only pack is silent.
    var bestPacked = null, bestPackedCap = null;
    var bestAny = null, bestAnyCap = null;
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      if (!it) continue;
      var nm = it.name || it.item || '';
      if (!nm) continue;
      if (!_isCarryItem(it)) continue;
      var cap = packCapacityL(it);
      var onList = presentKeys ? _packedKeyHas(presentKeys, nm) : true;
      if (onList) {
        if (bestAny === null) { bestAny = it; bestAnyCap = cap; }
        else if (cap != null && (bestAnyCap == null || Number(cap) > Number(bestAnyCap))) { bestAny = it; bestAnyCap = cap; }
      }
      if (!_packedKeyHas(packedKeys, nm)) continue;
      if (bestPacked === null) { bestPacked = it; bestPackedCap = cap; continue; }
      if (cap != null && (bestPackedCap == null || Number(cap) > Number(bestPackedCap))) { bestPacked = it; bestPackedCap = cap; }
    }
    return bestPacked || bestAny;
  }

  // Avatar: a real http(s) product image when the closet row has one,
  // otherwise the shared emoji thumb (🎒 for pack names). Always decorative
  // (aria-hidden) — the pack NAME rides in the meta line below.
  function _bpAvatarHtml(bp) {
    if (!bp) return '';
    var src = _safeUrl(bp.imageUrl || bp.imgUrl || bp.photo || bp.image || '');
    if (src) {
      return '<span class="gw-bpw-pack-av has-img" aria-hidden="true">' +
        '<img src="' + _esc(src) + '" alt="" loading="lazy" /></span>';
    }
    return '<span class="gw-bpw-pack-av" aria-hidden="true">' + _esc(_thumb(bp)) + '</span>';
  }

  // Meta line: name · capacity · pack weight, as plain text — no chips, no
  // accent colours (the hero states the number this card is about; the pack
  // line is context, so it stays quiet). Capacity and weight segments only
  // render when the item actually STATES them — never invent a litre or a
  // gram for a name-only pack. A size the name states ("Running Belt 1 L") is
  // stated data, not an invention, and it is exactly what shows that the pack
  // cannot carry the load. Separators are CSS, not spans.
  function _bpMetaHtml(bp) {
    if (!bp) return '';
    var parts = [];
    var nm = bp.name || bp.item || 'Backpack';
    parts.push('<span class="gw-bpw-pack-name">' + _esc(nm) + '</span>');
    var capL = packCapacityL(bp);
    if (capL != null) {
      parts.push('<span class="gw-bpw-pack-cap">' + capL + ' L</span>');
    }
    var wtG = Number(bp.weight) || 0;
    if (wtG > 0) {
      parts.push('<span class="gw-bpw-pack-wt">' + _fmtWt(wtG) + '</span>');
    }
    if (parts.length < 2) return '';
    return '<div class="gw-bpw-pack-meta" data-gw-bpw-pack="1">' + parts.join('') + '</div>';
  }

  function _openPackSummary(items, packed) {
    _closePackSummary();
    try {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return;
      // The shared builder keys rows by _name (the pack's checklist shape) —
      // the weight card's items use name/item, so stamp the key first. Every
      // PACKED row has to be in this list or the dialog silently omits it, so a
      // ghost-packed placeholder is merged in here too (`_withGhostRows`), not
      // only on the path that built the list itself.
      var stamped = [];
      var rows = _withGhostRows(Array.isArray(items) ? items : []);
      for (var i = 0; i < rows.length; i++) {
        var it = rows[i];
        if (!it) continue;
        stamped.push(it._name ? it : Object.assign({}, it, { _name: it.name || it.item || '' }));
      }
      var ov = document.createElement('div');
      ov.className = 'gw-summary-overlay';
      ov.setAttribute('data-gw-summary-overlay', '');
      ov.innerHTML = _buildPackSummaryModalHtml(stamped, packed, {
        title: _tGw('widget.gearpack.summary.title', 'Packed Items Summary'),
        closeAttr: 'data-gw-summary-close',
      });
      document.body.appendChild(ov);
      _gwSummaryOv = ov;
      // The shared Export PDF action — the SAME wiring the Gear Pack checklist
      // uses, so this surface is not a second design for the same dialog. It takes
      // the rows the overlay was rendered from (`stamped`, ghosts merged in above),
      // not a re-read of the pack.
      _wirePackSummaryActions(ov, { title: _tGw('widget.gearpack.summary.title', 'Packed Items Summary'), gear: stamped });
      // The Category Distribution rides in this overlay's own body now — the
      // last section of the list, built by the same builder that wrote the rows
      // it summarises, so there is nothing to mount and nothing to keep in step.
      ov.addEventListener('click', function (e) {
        if (!e) return;
        var t = e.target;
        if (t === ov || (t && t.closest && t.closest('[data-gw-summary-close]'))) _closePackSummary();
      });
      ov.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape') _closePackSummary();
      });
      var closeBtn = ov.querySelector('[data-gw-summary-close]');
      if (closeBtn && closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
    } catch (_) { /* summary is best-effort — the card itself never blocks */ }
  }

  function _closePackSummary() {
    if (_gwSummaryOv && _gwSummaryOv.parentNode) {
      try { _gwSummaryOv.parentNode.removeChild(_gwSummaryOv); } catch (_) {}
    }
    _gwSummaryOv = null;
  }

  // ── The card's cheap-update contract (three paths, cheapest first) ─────────
  // User report: the Weight Breakdown "blinkers everytime there is an update" —
  // and it is re-mounted from the Edit Pack modal's companion refresh, from
  // GearPackWidget's side-stack refresh and from ActiveTripView's gear side
  // panel on every checklist tick, weight edit, worn toggle, confirm and mode
  // switch. Each of those used to answer with `slotEl.innerHTML = html`, i.e. a
  // brand-new element: the hero's pack <img> reloaded, the collapse/hover state
  // reset, and the whole right column of the panel visibly refilled.
  //
  // So the render is the same three paths GearCategoryWidget established for the
  // identical complaint, in the same cheapest-first order:
  //   1. SAME MODEL, LIVE CARD → return. Most refreshes never move this card's
  //      numbers (a worn toggle, a confirm, a mode switch, a click anywhere in
  //      the checklist), and they used to rebuild the card anyway.
  //   2. SAME SHAPE, NEW NUMBERS → write the numbers into the live nodes. The
  //      card element, its gradients, its transitions and the user's collapsed
  //      state all survive; only the digits and the bar widths move.
  //   3. SHAPE CHANGED (the UL badge or the delta note appears/vanishes, the
  //      packed backpack changes, the empty state comes and goes) → build,
  //      because the node set is genuinely different.
  //
  // The guard always asks the DOM for the card, never only the expando: an
  // unmount wipes the slot but not a cached signature, so a rebuild into a
  // wiped slot must not be skipped.
  function _gwLiveCard(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return null;
      var card = slotEl.querySelector('.gw-card');
      // A stub slot (the unit harness, a detached node) answers querySelector
      // with a truthy stand-in that cannot be patched. Requiring querySelectorAll
      // on the CARD is what keeps paths 1 and 2 from "succeeding" against a
      // non-DOM and skipping the paint.
      if (!card || typeof card.querySelector !== 'function' || typeof card.querySelectorAll !== 'function') return null;
      return card;
    } catch (_) { return null; }
  }

  // Everything the card paints, as one comparable string — the whole model, so a
  // change in any of it (and only in it) produces a different signature.
  function _gwSignature(m) {
    return [
      m.bpwNum, m.carryWt, m.wornWt, m.consWt, m.basePct, m.wornPct, m.consPct,
      m.packedCount, m.totalCount, m.pctPacked,
      m.emptyPack ? 1 : 0, m.over ? 1 : 0, m.delta,
      m.noteMode, m.noteInner,
      m.hasPack ? 1 : 0, m.packKey, m.progressStatusHtml,
      m.actionsDisabled ? 1 : 0, m.toPackN, m.toUnpackN,
      m.ctaCls, m.ctaIco, m.ctaLbl, m.celebrate ? 1 : 0
    ].join('|');
  }

  // The one-shot BPW celebration. It rides the model, so the toast fires on
  // whichever of the three paths ran — the latch itself is `_prevUnder`, set
  // where the model is built.
  function _gwCelebrate(m) {
    if (!(m && m.celebrate)) return;
    if (window.globalShowToast) {
      var _bpwT = ((window.globalT&&window.globalT('toast.gear.bpwDialed','BPW under {target} kg — Dialed!'))||'BPW under {target} kg — Dialed!').replace('{target}', m.targetKg);
      var _bpwM = ((window.globalT&&window.globalT('toast.gear.bpwDialedMsg','Base Pack Weight {carry} is now under the UL target.'))||'Base Pack Weight {carry} is now under the UL target.').replace('{carry}', _fmtKg(m.carryWt));
      window.globalShowToast(_bpwT, { message: _bpwM, variant: 'success' });
    }
  }

  // Path 2: write the new numbers into the LIVE nodes, returning true only if
  // the existing DOM is the shape this model expects.
  //
  // The whole shape is validated BEFORE a single value is written, so the card
  // is either fully patched or left completely untouched — there is no third
  // outcome in which it half-describes a pack it is not. `display` is never
  // touched, so a card collapsed by its toggle stays collapsed across a patch.
  function _gwPatch(slotEl, m) {
    var card = _gwLiveCard(slotEl);
    if (!card) return false;
    var hero = card.querySelector('.gw-bpw-hero');
    var numEl = card.querySelector('.gw-bpw-num');
    var statusEl = card.querySelector('.gw-pp-status');
    var fillEl = card.querySelector('.gw-pp-fill');
    var actionsEl = card.querySelector('.gw-pp-actions');
    var confirmEl = card.querySelector('.gw-confirm-btn');
    var icoEl = confirmEl ? confirmEl.querySelector('.gw-confirm-ico') : null;
    var lblEl = confirmEl ? confirmEl.querySelector('.gw-confirm-lbl') : null;
    var packAll = card.querySelector('[data-gw-pack-all]');
    var unpackAll = card.querySelector('[data-gw-unpack-all]');
    var summaryBtn = card.querySelector('[data-gw-summary]');
    var noteEl = card.querySelector('.gw-bpw-note');
    var avEl = card.querySelector('.gw-bpw-pack-av');
    var metaEl = card.querySelector('.gw-bpw-pack-meta');
    if (!hero || !numEl || !statusEl || !fillEl || !actionsEl || !confirmEl || !icoEl || !lblEl || !packAll || !unpackAll) return false;
    if (!fillEl.style || typeof fillEl.style !== 'object') return false;
    // Structural identity: an element that must appear or disappear is a build,
    // not a patch. The packed backpack is checked by IDENTITY (name/capacity/
    // weight), because neither `_bpAvatarHtml` nor `_bpMetaHtml` is rewritten
    // here — a different pack is a different node set.
    if (!!noteEl !== (m.noteMode !== 'none')) return false;
    if (!!avEl !== m.hasPack || !!metaEl !== m.hasPack) return false;
    if (String(slotEl._gwPackKey == null ? '' : slotEl._gwPackKey) !== String(m.packKey == null ? '' : m.packKey)) return false;
    var packBadge = packAll.querySelector('.gw-pp-badge');
    var unpackBadge = unpackAll.querySelector('.gw-pp-badge');
    if (!packBadge || !unpackBadge) return false;
    var bars = card.querySelectorAll('.gw-wbar');
    if (!bars || bars.length !== 3) return false;
    var barVals = [];
    var barFills = [];
    for (var i = 0; i < bars.length; i++) {
      var bv = bars[i].querySelector('.gw-wbar-val');
      var bf = bars[i].querySelector('.gw-wbar-fill');
      if (!bv || !bf || !bf.style) return false;
      barVals.push(bv);
      barFills.push(bf);
    }

    // ── Shape validated: from here on nothing may fail ─────────────────────
    numEl.textContent = m.bpwNum;
    var wtText = [_fmtWt(m.carryWt), _fmtWt(m.wornWt), _fmtWt(m.consWt)];
    var pcts = [m.basePct, m.wornPct, m.consPct];
    for (var b = 0; b < 3; b++) {
      barVals[b].textContent = wtText[b];
      barFills[b].style.width = pcts[b] + '%';
    }
    statusEl.innerHTML = m.progressStatusHtml;
    fillEl.style.width = m.pctPacked + '%';
    fillEl.className = 'gw-pp-fill' + (m.emptyPack ? ' warn' : '');
    actionsEl.className = 'gw-pp-actions' + (m.actionsDisabled ? ' is-disabled' : '');
    if (m.actionsDisabled) actionsEl.setAttribute('title', m.actionTitle);
    else actionsEl.removeAttribute('title');
    var setBulk = function (btn, badge, n, title) {
      if (m.actionsDisabled) {
        btn.setAttribute('disabled', '');
        btn.setAttribute('aria-disabled', 'true');
        btn.setAttribute('title', m.actionTitle);
      } else {
        btn.removeAttribute('disabled');
        btn.removeAttribute('aria-disabled');
        btn.setAttribute('title', title);
      }
      badge.textContent = String(n);
    };
    setBulk(packAll, packBadge, m.toPackN, 'Pack all ' + m.toPackN + ' remaining');
    setBulk(unpackAll, unpackBadge, m.toUnpackN, 'Unpack all ' + m.toUnpackN + ' packed');
    if (summaryBtn) {
      if (m.actionsDisabled) {
        summaryBtn.setAttribute('disabled', '');
        summaryBtn.setAttribute('aria-disabled', 'true');
        summaryBtn.setAttribute('title', m.actionTitle);
      } else {
        summaryBtn.removeAttribute('disabled');
        summaryBtn.removeAttribute('aria-disabled');
        summaryBtn.setAttribute('title', 'View pack summary');
      }
    }
    confirmEl.className = 'gw-confirm-btn' + m.ctaCls;
    icoEl.innerHTML = m.ctaIco;
    lblEl.textContent = m.ctaLbl;
    if (noteEl) noteEl.innerHTML = m.noteInner;
    if (hero.classList) {
      if (m.celebrate) hero.classList.add('celebrate');
      else hero.classList.remove('celebrate');
    }
    return true;
  }

  // Paint-first busy state for the heavy bulk buttons (Pack All / Unpack All,
  // user request 2026-12-23). A host without rAF (Node tests) runs the work
  // synchronously so the click contract stays intact.
  function _gwAfterPaint(fn) {
    var w = (typeof window !== 'undefined') ? window : null;
    if (!w || typeof w.requestAnimationFrame !== 'function') { fn(); return; }
    try {
      w.requestAnimationFrame(function () {
        try { w.requestAnimationFrame(fn); } catch (_) { fn(); }
      });
    } catch (_) { fn(); }
  }
  function _gwSetBusy(btn, busy, label) {
    if (!btn) return;
    try {
      if (busy) {
        if (btn._gwBusyActive) return;
        btn._gwBusyActive = true;
        btn._gwWasDisabled = !!btn.disabled;
        try { btn.disabled = true; } catch (_) {}
        if (btn.classList) { try { btn.classList.add('is-busy'); } catch (_) {} }
        if (btn.setAttribute) { try { btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-disabled', 'true'); } catch (_) {} }
        try {
          if (typeof btn.innerHTML === 'string') btn._gwPrevHtml = btn.innerHTML;
          if (label && typeof btn.textContent === 'string') btn.textContent = label;
        } catch (_) {}
      } else if (btn._gwBusyActive) {
        btn._gwBusyActive = false;
        try { btn.disabled = !!btn._gwWasDisabled; } catch (_) {}
        if (btn.classList) { try { btn.classList.remove('is-busy'); } catch (_) {} }
        if (btn.removeAttribute) { try { btn.removeAttribute('aria-busy'); btn.removeAttribute('aria-disabled'); } catch (_) {} }
        if (typeof btn._gwPrevHtml === 'string') {
          try { btn.innerHTML = btn._gwPrevHtml; } catch (_) {}
          delete btn._gwPrevHtml;
        }
      }
    } catch (_) {}
  }

  function mountGearWeightWidget(slotEl, props) {
    return gearPackWithReadCache(function () { return _mountGearWeightWidgetInner(slotEl, props); });
  }
  function _mountGearWeightWidgetInner(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var snap = props.panelSnapshot || null;
    var items = (snap && Array.isArray(snap.items)) ? snap.items : _getItems();
    var packed = (snap && snap.packed) ? snap.packed : _getPacked();
    var packedKeys = (snap && snap.packedKeys) ? snap.packedKeys : _packedKeySet(packed);
    // Read the two per-row maps once for this paint instead of once per row.
    var wOverrides = {};
    try { wOverrides = (snap && snap.overrides) ? snap.overrides : (gearPackWeightOverridesMap() || {}); } catch (_) { wOverrides = {}; }
    var wWornState = {};
    try { wWornState = (snap && snap.wornState) ? snap.wornState : (gearPackWornStateMap() || {}); } catch (_) { wWornState = {}; }

    // Weights walk the LIST (an item's weight comes off its own row); the
    // progress numbers come from the checklist itself (below) — two subjects,
    // so the loop counts nothing.
    var carryWt = 0, wornWt = 0, consWt = 0;
    // Plan families this loop already counted: the plan block below must not add
    // the same water or tabs a second time (see "THE WHOLE PLAN, COUNTED ONCE").
    var _packedPlanKeys = {};

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var isPacked = _packedKeyHas(packedKeys, name);
      if (!isPacked) continue;
      // THE PACK'S RESOLVER, not the row's own field: a weight the user typed
      // into the gear pack (td_gear_pack_weight_overrides) must move this
      // card's three segments, or the override applied on one surface and was
      // silently dropped here. gearResolvedWeight is the one seam that owns
      // typed-override → row weight → engine estimate.
      var wt = gearResolvedWeight(item, wOverrides);
      // THE PACK'S CLASSIFIER, not a private reader. This loop used to
      // normalise `weightType`/`markedAsWeightType`/`isWorn`/`isConsumable`
      // itself AND open `td_gear_worn_state` — a fourth copy of the question
      // the pack already answers in `_rowCountsAs`. Worse, it read the worn map
      // by RAW name (`wornState[name]`) instead of the checklist's own key, so
      // an emoji/case/punctuation twin fell through to the item fields, and
      // with no item field to read it answered CARRY: every Clothing `Static`
      // (insulation) row, base layer and pair of socks landed in the carry
      // bucket of the card whose whole subject is what you carry.
      var countsAs = _rowCountsAs(name, item, { wornState: wWornState });
      if (countsAs === 'worn') wornWt += wt;
      else if (countsAs === 'consumable') consWt += wt;
      else carryWt += wt;
      var _loopPlanKey = '';
      try {
        if (item._derivedHydration || gearPackIsPlanRow(name) || gearPackIsHydrationPlanName(name)) {
          _loopPlanKey = _planRowKey(name);
        }
      } catch (_) { _loopPlanKey = ''; }
      if (_loopPlanKey) _packedPlanKeys[_loopPlanKey] = true;
    }

    // THE PLAN'S FOOD AND WATER ARE CONSUMABLES ON THIS TRIP (user instruction
    // 2026-12-12: "this is consumable stuff make sure we take into account for
    // this"). The plan's rows are read from the trip, not stored as checklist
    // rows, so the loop above never saw them: a 4.5 kg plan sat beside a
    // "Consumables Food/Water 0 g" bar. They are carried weight that burns off on
    // the way, so they land in the consumable segment — never in the BPW.
    //
    // …AND THE WHOLE PLAN IS COUNTED, ONCE (user instruction 2026-12-13: "in the
    // weight breakdown the water is not counted … make sure we count the whole
    // hydration and nutrition group (don't count twice the pet water or water
    // for cooking as it is already added to the water carry)").
    //
    // The plan's rows reach this card from TWO places, and either may be the
    // only one that has them: the trip's plan mirror (the seam the checklist's
    // plan band draws from) and the plan-owned rows an older build left in the
    // checklist. This read the mirror alone, so a trip whose plan lived in the
    // checklist counted its meals and none of its water. Both are read now, and
    // keyed by the plan's FAMILY, so the same row counted twice is one row. The
    // two water shares are skipped by name: they are lines of Water Carry, so
    // their litres are already in that figure.
    var planGrams = 0;
    var _planSeen = {};
    var _addPlanRow = function (rawName, grams) {
      var pName = String(rawName || '').trim();
      if (!pName) return;
      if (_planShareRow(pName)) return;
      var pKey = _planRowKey(pName);
      if (!pKey || _planSeen[pKey] || _packedPlanKeys[pKey]) return;
      _planSeen[pKey] = true;
      planGrams += Math.max(0, Math.round(Number(grams) || 0));
    };
    var planRows = [];
    try { planRows = gearPackPlanMirrorRows() || []; } catch (_) { planRows = []; }
    for (var pi = 0; pi < planRows.length; pi++) {
      if (!planRows[pi]) continue;
      _addPlanRow(planRows[pi].name, planRows[pi].grams);
    }
    for (var qi = 0; qi < items.length; qi++) {
      var qItem = items[qi];
      if (!qItem) continue;
      var qName = qItem.name || qItem.item || '';
      if (!qName) continue;
      var qPlan = false;
      try { qPlan = gearPackIsPlanRow(qName) || gearPackIsHydrationPlanName(qName); } catch (_) { qPlan = false; }
      if (!qPlan && !qItem._derivedHydration) continue;
      _addPlanRow(qName, gearResolvedWeight(qItem, wOverrides));
    }
    consWt += planGrams;

    // Packing progress = the GEAR CHECKLIST, not the closet (user report: the
    // button read "Confirm gear packed (1/67)" — 67 being every item the user
    // owns). The pair comes from the one seam that owns it
    // (GearPackCore.gearPackChecklistProgress: the checklist's own entries ∪
    // the plan's list ∪ ghost-packed), so this row and its confirm button can
    // never drift apart, and the number moves the moment the user adds or
    // ticks an item.
    var progress = (snap && snap.progress) ? snap.progress : gearPackChecklistProgress();
    var packedCount = progress.packed;
    var totalCount = progress.total;
    var pctPacked = progress.pct;
    // An EMPTY checklist has no fraction to state (user report: the button and
    // the progress row both read "0/0"): the row names what is missing instead
    // and the confirm CTA drops its pair.
    var hasChecklist = totalCount > 0;
    // Status line HTML (stroke SVG icon + text). Patched via innerHTML so the
    // icon survives cheap updates; text is escaped.
    var progressStatusText = hasChecklist
      ? _tGw('widget.gearWeight.packedOf', '{packed} of {total} Packed ({pct}%)')
          .replace('{packed}', packedCount).replace('{total}', totalCount).replace('{pct}', pctPacked)
      : _tGw('widget.gearWeight.emptyChecklist', 'No items in your checklist yet');
    var progressStatusHtml = '<span class="gw-pp-ico" aria-hidden="true">' + _gwIco('svgBox', '\uD83C\uDF92') + '</span><span class="gw-pp-status-txt">' + _esc(progressStatusText) + '</span>';
    // Nothing to act on (user request: "class=\"gw-pp-actions\" disable this if
    // no items are in our gear checklist yet"): with an EMPTY checklist the
    // three actions have no subject — Pack All / Unpack All have no row to
    // write and the pack summary would open empty. Disabled as a UNIT through
    // the real disabled state (not a dimmed class), so a click cannot reach a
    // handler and the keyboard skips them; the group's own title states why,
    // because a disabled control that does not say what would enable it is a
    // dead end. `emptyPack` (nothing PACKED yet) deliberately does NOT disable
    // them — that is exactly the state Pack All exists for.
    var actionsDisabled = !hasChecklist;
    var actionAttrs = actionsDisabled
      ? ' disabled aria-disabled="true" title="' + _esc(_tGw('widget.gearWeight.actionsEmptyHint', 'Add gear in Edit Pack to pack a list first')) + '"'
      : '';
    // Badge counters on Pack All / Unpack All only (user request): how many
    // rows each action would touch — remaining to pack vs currently packed.
    // Summary is a viewer, not a bulk write, so it carries no counter and
    // sits LAST in the action row.
    var toPackN = Math.max(0, totalCount - packedCount);
    var toUnpackN = packedCount;
    var packBadge = '<span class="gw-pp-badge" aria-hidden="true">' + toPackN + '</span>';
    var unpackBadge = '<span class="gw-pp-badge" aria-hidden="true">' + toUnpackN + '</span>';
    // Empty-pack state (nothing PACKED yet) — drives the progress bar's warn
    // fill and the no-celebration rule below. It is NOT a confirm gate: the
    // gear pack is OPTIONAL, so an empty pack still confirms normally (user
    // request: "we can confirm gear with 0 items, this is optional, not
    // mandatory").
    var emptyPack = packedCount === 0;
    // The pack the checklist draws — resolved BEFORE the target, because the
    // target is the SELECTED backpack's, not a constant (user request: "this
    // should be based on the selected backpack, and not in a hardcoded value"):
    // its stated comfort load, else 100 g per litre, else the ultralight
    // constant when no pack is packed. The advisory beside this card derives it
    // through the same helper, so the two can never state different targets.
    // NOT the 5.0 kg UL_TARGET_GRAMS the Pack Weight cards compare: that one
    // measures TOTAL packed weight (carry + worn + consumables), so the two are
    // deliberately different quantities (audit O2 — each surface must name the
    // one it measures).
    var packedBp = _packedBackpack(items, packedKeys, _checklistPresentSet(packed));
    var targetUl = _bpTargetG(packedBp);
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

    // BPW hero display (mockup bpw-hero-display): big number + ONE
    // target-delta note. The legacy head status badge, the SUB-4-5-KG flag
    // and the dialed tip were removed as duplication — the note below is the
    // single statement of the 4.5 kg UL state. The empty state is carried by
    // the progress row + tip instead.
    //
    // ONE state statement: the delta and the target, said once. A status pill
    // on the label row used to restate the same over/under state in the same
    // viewport ("▲ Over" beside "435g over 4.5kg"), so the note carries it
    // alone. Colour is a hint, never the message — "over"/"under" is spelled
    // out. The empty-pack note wrapper is dropped rather than shipping an
    // empty div.
    //
    // Display form of THIS card's target (base pack weight) — derived from the
    // canonical constant instead of a second hardcoded "4.5" (audit O2).
    var targetKg = (targetUl / 1000).toFixed(1);
    var noteHtml = '';
    if (!emptyPack) {
      noteHtml = over
        ? '<span class="gw-note-over">' + _esc(_tGw('widget.gearWeight.overTarget', '{g} g over the {kg} kg target').replace('{g}', Math.round(Math.abs(delta))).replace('{kg}', targetKg)) + '</span>'
        : '<span class="gw-note-under">' + _esc(_tGw('widget.gearWeight.underTarget', '{g} g under the {kg} kg target').replace('{g}', Math.round(Math.abs(delta))).replace('{kg}', targetKg)) + '</span>';
    }

    // Confirm CTA state
    var confirmState = _readConfirmState();
    var packedComplete = !!(confirmState && confirmState.packedComplete);
    var ctaIco, ctaLbl, ctaCls;
    if (packedComplete && packedCount > 0) {
      // The SAME label the pack modal's confirmed CTA uses, and for the same
      // reason: this button is an ACTION (the pack can still be opened and
      // changed), not an acknowledgement. It was a hardcoded, un-i18n'd second
      // copy of the state, so a Spanish user saw English here and a translated
      // string in the other modal.
      ctaIco = _gwIco('svgPencil', _GW_SVG_LOCKED);
      ctaLbl = _tGw('widget.gearpack.modal.confirmed', 'Update gear');
      ctaCls = ' dialed';
    } else {
      // Confirming an EMPTY pack is legitimate — the gear pack is optional
      // (user request: "we can confirm gear with 0 items, this is optional,
      // not mandatory"). There is deliberately no amber "must pack first"
      // state: a bare checklist states the ACTION without a vacant pair, any
      // other count states (packed/total), and both are the normal green
      // confirm treatment. The progress bar still shows the empty pack.
      ctaIco = _gwIco('svgCheck', '&#10003;');
      ctaLbl = hasChecklist
        ? 'Confirm gear packed (' + packedCount + '/' + totalCount + ')'
        : _tGw('widget.gearWeight.confirmBare', 'Confirm gear packed');
      ctaCls = ' dialed';
    }

    // The Base Pack Weight ADVICE used to live here, behind a ⓘ icon that
    // opened a popover — a SECOND component saying the same thing as the pack
    // advisory card directly beneath it in the Edit Pack modal ("select items
    // in the checklist to calculate your Base Pack Weight…"). It is now ONE
    // component: the pack advisory card owns that advice, computed through the
    // canonical GearLogicCore seam, so the number, the target and the wording
    // cannot drift between the two cards. This card keeps what only it can
    // state: the BPW figure, the pack it came from, and the one target-delta note.

    // Packed backpack on the hero (user request): avatar + capacity + the
    // pack's own UL-calculated weight, only while that pack is on the
    // checklist. Unpacking drops both segments with the next re-render.
    var bpAvatarHtml = packedBp ? _bpAvatarHtml(packedBp) : '';
    var bpMetaHtml = packedBp ? _bpMetaHtml(packedBp) : '';
    var heroCls = 'gw-bpw-hero'
      + (celebrate ? ' celebrate' : '')
      + (packedBp ? ' has-pack' : '');

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>' + _esc(_tGw('widget.gearWeight.breakdownTitle', 'Weight Breakdown')) + '</span>' +
        cardToggleButtonHtml({
          ariaLabel: _tGw('widget.gearWeight.card.toggleAria', 'Collapse or expand the weight breakdown'),
          title: _tGw('widget.gearWeight.card.toggleTitle', 'Collapse/Expand')
        }) +
      '</div>' +

      // Base Pack Weight hero display (mockup bpw-hero-display).
      '<div class="' + heroCls + '">' +
        bpAvatarHtml +
        '<div class="gw-bpw-num-group">' +
          '<span class="gw-bpw-label">' + _esc(_tGw('widget.gearWeight.bpwLabel', 'Base Pack Weight (BPW)')) + '</span>' +
          '<div class="gw-bpw-value"><span class="gw-bpw-num">' + (carryWt / 1000).toFixed(2) + '</span><span class="gw-bpw-unit">kg</span></div>' +
          (noteHtml ? '<div class="gw-bpw-note">' + noteHtml + '</div>' : '') +
          bpMetaHtml +
        '</div>' +
      '</div>' +
      '<div class="gw-wbars">' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot base"></span> ' + _esc(_tGw('widget.gearWeight.packableBase', 'Packable Base')) + '</span><span class="gw-wbar-val">' + _fmtWt(carryWt) + '</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill base" style="width:' + basePct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot worn"></span> ' + _esc(_tGw('widget.gearWeight.wornCarried', 'Worn & Carried')) + '</span><span class="gw-wbar-val">' + _fmtWt(wornWt) + '</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill worn" style="width:' + wornPct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot consumable"></span> ' + _esc(_tGw('widget.gearWeight.consumablesFoodWater', 'Consumables Food/Water')) + '</span><span class="gw-wbar-val">' + _fmtWt(consWt) + '</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill consumable" style="width:' + consPct + '%;"></div></div></div>' +
      '</div>' +

      // Unified Packing Progress & Confirm Card.
      //
      // Its SHAPE mirrors the gear pack checklist's footer (user request: "both
      // are similar and it is ok that they got their own components but the
      // layout should be similar … the gear pack checklist footer wins"): one
      // STATE line (the sentence + the bar) and one ACTIONS line (the bulk pair,
      // the viewer and the confirm), instead of a stacked column whose CTA was a
      // third row of its own. The pieces keep their own classes — this card's
      // controls are still `gw-*`, they just sit where the checklist's do.
      '<div class="gw-progress-card">' +
        '<div class="gw-pp-line gw-pp-line--state">' +
          '<span class="gw-pp-status">' + progressStatusHtml + '</span>' +
          '<div class="gw-pp-track"><div class="gw-pp-fill' + (emptyPack ? ' warn' : '') + '" style="width:' + pctPacked + '%;"></div></div>' +
        '</div>' +
        '<div class="gw-pp-line gw-pp-line--acts">' +
        '<div class="gw-pp-actions' + (actionsDisabled ? ' is-disabled' : '') + '"'
          + (actionsDisabled ? ' title="' + _esc(_tGw('widget.gearWeight.actionsEmptyHint', 'Add gear in Edit Pack to pack a list first')) + '"' : '') + '>' +
          // Order (user request): Pack All → Unpack All → Summary (last).
          // Pack/Unpack carry count badges; Summary is a list viewer — no badge.
          '<button type="button" class="gw-pack-btn gw-pack-btn--write" data-gw-pack-all' + actionAttrs + (actionsDisabled ? '' : ' title="' + _esc(_tGw('widget.gearWeight.packAllTitle', 'Pack all {n} remaining').replace('{n}', toPackN)) + '"') + '><span class="gw-pack-ico" aria-hidden="true">' + _GW_SVG_PACK_ALL + '</span><span class="gw-pack-lbl">' + _esc(_tGw('widget.gearWeight.packAll', 'Pack All')) + '</span> ' + packBadge + '</button>' +
          '<button type="button" class="gw-pack-btn gw-pack-btn--reverse" data-gw-unpack-all' + actionAttrs + (actionsDisabled ? '' : ' title="' + _esc(_tGw('widget.gearWeight.unpackAllTitle', 'Unpack all {n} packed').replace('{n}', toUnpackN)) + '"') + '><span class="gw-pack-ico" aria-hidden="true">' + _GW_SVG_UNPACK_ALL + '</span><span class="gw-pack-lbl">' + _esc(_tGw('widget.gearWeight.unpackAll', 'Unpack All')) + '</span> ' + unpackBadge + '</button>' +
          '<button type="button" class="gw-pack-btn" data-gw-summary="1"' + actionAttrs + (actionsDisabled ? '' : ' title="' + _esc(_tGw('widget.gearWeight.summaryTitle', 'View pack summary')) + '"') + '><span class="gw-pack-lbl">' + _esc(_tGw('widget.gearWeight.summary', 'Summary')) + '</span></button>' +
        '</div>' +
        // The CTA closes the SAME row the bulk pair sits on. Its explanation is
        // the button's tooltip rather than a third line under the card — that is
        // how the checklist's footer says it (`gearFootSub`), and the state line
        // above already carries the one count this card states.
        '<button type="button" class="gw-confirm-btn' + ctaCls + '" data-gw-confirm title="' +
          _esc(_tGw('widget.gearWeight.confirmHint', 'Locks in your checklist and unlocks Start Trip.')) + '">' +
          '<span class="gw-confirm-ico" aria-hidden="true">' + ctaIco + '</span>' +
          '<span class="gw-confirm-lbl">' + ctaLbl + '</span>' +
        '</button>' +
        '</div>' +
      '</div>';

    html += '</div>';

    // ── The cheap-update decision (see _gwLiveCard/_gwPatch above) ─────────
    var _gwModel = {
      carryWt: carryWt, wornWt: wornWt, consWt: consWt,
      basePct: basePct, wornPct: wornPct, consPct: consPct,
      packedCount: packedCount, totalCount: totalCount, pctPacked: pctPacked,
      emptyPack: emptyPack, over: over, delta: delta, targetKg: targetKg,
      progressStatusHtml: progressStatusHtml,
      noteMode: noteHtml ? (over ? 'over' : 'under') : 'none',
      noteInner: noteHtml,
      bpwNum: (carryWt / 1000).toFixed(2),
      hasPack: !!packedBp,
      packKey: packedBp
        ? ((packedBp.name || packedBp.item || '') + '|' + (packCapacityL(packedBp) == null ? '' : packCapacityL(packedBp)) + '|' + (Number(packedBp.weight) || 0))
        : '',
      actionsDisabled: actionsDisabled,
      actionTitle: _tGw('widget.gearWeight.actionsEmptyHint', 'Add gear in Edit Pack to pack a list first'),
      toPackN: toPackN, toUnpackN: toUnpackN,
      ctaCls: ctaCls, ctaIco: ctaIco, ctaLbl: ctaLbl,
      celebrate: celebrate
    };
    var _gwSigNow = _gwSignature(_gwModel);

    // Path 1 — nothing this card paints has moved. Return without touching a
    // node: this is the pass that used to be a full rebuild.
    if (slotEl._gwSig === _gwSigNow && _gwLiveCard(slotEl)) {
      _gwCelebrate(_gwModel);
      return;
    }
    // Path 2 — the same nodes, new numbers.
    if (_gwPatch(slotEl, _gwModel)) {
      slotEl._gwSig = _gwSigNow;
      _gwCelebrate(_gwModel);
      return;
    }

    // Path 3 — the shape changed: build and wire, as before.
    slotEl.innerHTML = html;
    slotEl._gwSig = _gwSigNow;
    slotEl._gwPackKey = _gwModel.packKey;

    // The card's own ▾ (canonical `.br-card-toggle`, user request). Wired on
    // every mount, because the whole card is rebuilt from innerHTML on every
    // pack change — a toggle bound to the previous markup is gone, and a
    // collapsed card that springs open on the next tick is worse than no
    // toggle. `wireCardToggle` re-reads the key and re-applies, so a collapsed
    // breakdown STAYS collapsed while its numbers keep updating. Its own key,
    // so it never shares state with the pack advisory's toggle beside it.
    try {
      wireCardToggle(slotEl, {
        card: '.gw-card',
        key: 'td_gw_weight_card_expanded',
        keep: '.gw-head'
      });
    } catch (_) { /* a stub slot without a DOM never breaks the card */ }

    // Wire the mockup's Pack All / Unpack All + Confirm CTA. Every mutation
    // funnels through the canonical GearPackCore mutation seam, then re-renders
    // the whole side stack (weight + category + the pack canvas) so all
    // surfaces agree.
    try {
      var summaryBtn = slotEl.querySelector('[data-gw-summary]');
      if (summaryBtn && summaryBtn.addEventListener) {
        // Fix (user: "summary button doesn't work"): the old chain called
        // globals that don't exist anywhere — open the shared summary modal
        // directly (the pack's canonical _buildPackSummaryModalHtml).
        summaryBtn.addEventListener('click', function (e) {
          // The weight card can sit under a delegated shell/panel click handler.
          // Do not let that same click bubble after opening the teleported
          // summary, or the parent can immediately tear down/re-render the card
          // and make a valid packed-items summary look like a no-op.
          if (e && e.stopPropagation) e.stopPropagation();
          _openPackSummary(items, packed);
        });
      }
      var packAllBtn = slotEl.querySelector('[data-gw-pack-all]');
      if (packAllBtn && packAllBtn.addEventListener) {
        packAllBtn.addEventListener('click', function () {
          if (packAllBtn._gwBusyActive) return;
          _gwSetBusy(packAllBtn, true, ((window.globalT && window.globalT('widget.gearWeight.packingAll', 'Packing\u2026')) || 'Packing\u2026'));
          _gwAfterPaint(function () {
            try {
          // The badge above counts `gearPackChecklistProgress` — the checklist
          // ∪ the plan's derived rows (Water Carry, Electrolyte Tabs, Pet
          // Water, Pet Food). The mutation with NO names packs Core's gear
          // UNIVERSE, which has no plan rows in it, so the badge said "4
          // remaining" while those four stayed unticked (user report: "doesn't
          // pack the water why? pack all should pack everything that is in the
          // gear checklist"). The checklist widget publishes the bulk write
          // over the list it draws (`_gpPackAllTargetNames` → `_gpRunPackAll`,
          // whose derived/plan metadata is also what keeps a plan row from
          // being drawn twice), so the press and the badge describe ONE list.
          // The name-less mutation stays as the fallback for a surface where
          // that widget never mounted and there are no drawn rows to read.
          var bridge = window.gearPackChecklistProgress;
          var result = (bridge && typeof bridge.packAll === 'function')
            ? bridge.packAll()
            : gearPackChecklistMutation('packAll');
          var count = result.count || 0;
          if (!count) {
            if (window.globalShowToast) window.globalShowToast(((window.globalT&&window.globalT('widget.gear.actions.packAll','Pack All'))||'Pack All'), ((window.globalT&&window.globalT('widget.gear.toast.packAllEmpty','No items in your checklist yet.'))||'No items in your checklist yet.'));
            return;
          }
          _refreshSideAndPack();
          if (window.globalShowToast) window.globalShowToast(((window.globalT&&window.globalT('widget.gear.actions.packAll','Pack All'))||'Pack All'), count === 1 ? ((window.globalT&&window.globalT('widget.gear.toast.packAllDone','{count} checklist item packed.',{count:count}))||('{count} checklist item packed.').replace('{count}',count)) : ((window.globalT&&window.globalT('widget.gear.toast.packAllDonePlural','{count} checklist items packed.',{count:count}))||('{count} checklist items packed.').replace('{count}',count)));
            } finally {
              _gwSetBusy(packAllBtn, false);
            }
          });
        });
      }
      var unpackAllBtn = slotEl.querySelector('[data-gw-unpack-all]');
      if (unpackAllBtn && unpackAllBtn.addEventListener) {
        unpackAllBtn.addEventListener('click', function () {
          if (unpackAllBtn._gwBusyActive) return;
          _gwSetBusy(unpackAllBtn, true, ((window.globalT && window.globalT('widget.gearWeight.unpackingAll', 'Unpacking\u2026')) || 'Unpacking\u2026'));
          _gwAfterPaint(function () {
            try {
              gearPackChecklistMutation('unpackAll');
              _refreshSideAndPack();
              if (window.globalShowToast) window.globalShowToast(((window.globalT&&window.globalT('widget.gear.actions.unpackAll','Unpack All'))||'Unpack All'), ((window.globalT&&window.globalT('widget.gear.toast.unpackAll','Every row unticked \u2014 your checklist is unchanged.'))||'Every row unticked \u2014 your checklist is unchanged.'));
            } finally {
              _gwSetBusy(unpackAllBtn, false);
            }
          });
        });
      }
      var confirmBtn = slotEl.querySelector('[data-gw-confirm]');
      if (confirmBtn && confirmBtn.addEventListener) {
        confirmBtn.addEventListener('click', function () {
          /* Confirming does NOT require a packed item: the gear pack is
             OPTIONAL, so an empty pack confirms exactly like a full one (user
             request: "we can confirm gear with 0 items, this is optional, not
             mandatory, remove the 1 element must be packed validation"). The
             pack is the user's checklist to answer for — the app does not
             insist they put anything in it. */
          // This card is ALSO mounted inside the gear-checklist modal's side
          // dock. There, the card's own confirm must dismiss that modal too:
          // the modal is a different surface this widget cannot close itself,
          // so it passes `onConfirmed` for exactly that (user report: confirming
          // gear left the gear checklist modal open). A standalone mount — the
          // AT side stack, the dashboard — passes nothing, so this is a no-op.
          //
          // CLOSE FIRST, THEN REPAINT: `globalFinishPacking` ends in
          // `globalUpdateTripUI`, which force-remounts the gear slot. With the
          // dock's dialog still open, that re-mount's unmount is what tears the
          // dialog down — from inside the repaint, under the press, on a page the
          // overlay has inert. That ordering is the reported freeze when tapping
          // Confirm gear packed.
          if (props && typeof props.onConfirmed === 'function') {
            try { props.onConfirmed(); } catch (_) {}
          }
          if (window.globalFinishPacking && typeof window.globalFinishPacking === 'function') {
            try { window.globalFinishPacking(); } catch (_) {}
          } else {
            _persistConfirm({ packedComplete: true });
            if (window.globalShowToast) window.globalShowToast(((window.globalT&&window.globalT('widget.gear.toast.packed','✓ Gear packed'))||'✓ Gear packed'), ((window.globalT&&window.globalT('widget.gear.toast.gearPackedReady','All gear confirmed — ready to start!'))||'All gear confirmed — ready to start!'));
          }
          _refreshSideAndPack();
        });
      }
      // Nothing else in this card needed a handler: the NOT-IN-CLOSET warning now
      // lives in the pack's own advisory card (Edit Pack modal), and the ⓘ
      // advice popover it replaced is gone with it.
    } catch (_) {}

    _gwCelebrate(_gwModel);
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
      var gpSlot = document.getElementById('slot-gearpack-at');
      if (gpSlot && window.mountGearPackWidget) {
        // No progressHost (user request): the pack progress stays in the
        // widget card; the AT side panel only hosts weight + category.
        window.mountGearPackWidget(gpSlot, { showConfirm: true });
      }
    } catch (_) {}
  }

  // ── Native panel section API ─────────────────────────────────────────
  // The Edit Pack panel owns the whole side column. It computes ONE pack
  // snapshot through this seam and hands the same object to the weight and
  // advice sections, so the two cards describe one read of the checklist,
  // overrides, worn map and progress instead of each opening its own.
  function gearPackWeightPanelSnapshot() {
    return gearPackWithReadCache(function () {
      var items = _getItems();
      var packed = _getPacked();
      var packedKeys = _packedKeySet(packed);
      var overrides = {};
      try { overrides = gearPackWeightOverridesMap() || {}; } catch (_) { overrides = {}; }
      var wornState = {};
      try { wornState = gearPackWornStateMap() || {}; } catch (_) { wornState = {}; }
      var progress = null;
      try { progress = gearPackChecklistProgress() || null; } catch (_) { progress = null; }
      var packable = null;
      try {
        if (typeof window !== 'undefined' && window.gearPackChecklistProgress && typeof window.gearPackChecklistProgress.packableCount === 'function') {
          packable = window.gearPackChecklistProgress.packableCount();
        }
      } catch (_) { packable = null; }
      return {
        items: items,
        packed: packed,
        packedKeys: packedKeys,
        overrides: overrides,
        wornState: wornState,
        progress: progress,
        packable: packable
      };
    });
  }

  function renderGearPackWeightPanelSection(slotEl, panelCtx) {
    panelCtx = panelCtx || {};
    var props = Object.assign({}, panelCtx.props || {}, {
      panelSnapshot: panelCtx.snapshot || null
    });
    return mountGearWeightWidget(slotEl, props);
  }

  function unmountGearPackWeightPanelSection(slotEl) {
    return unmountGearWeightWidget(slotEl);
  }

  function unmountGearWeightWidget(slotEl) {
    // The Packed Items modal is teleported to <body> — detach it explicitly so
    // no orphaned overlay survives the card wipe. (The NOT-IN-CLOSET modal moved
    // to the pack advisory and is closed by its own owner.)
    _closePackSummary();
    if (!slotEl) return;
    // The rendered-model memo goes with the markup. It is only a cache of "this
    // slot currently shows X", and keeping it across an unmount would let a
    // remount into a wiped slot skip its first paint. The guard also asks the
    // DOM, so it recovers either way — but the cache should not outlive its
    // content.
    slotEl._gwSig = null;
    slotEl._gwPackKey = null;
    slotEl.innerHTML = '';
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
      '.gw-card { background:linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02)); border:1px solid rgba(255,255,255,0.1); border-radius:16px; padding:16px 18px; box-shadow:0 8px 24px rgba(0,0,0,0.25); position:relative; overflow:hidden; transition:border-color 0.2s ease,box-shadow 0.2s ease; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gw-card:hover { border-color:rgba(255,255,255,0.16); box-shadow:0 10px 28px rgba(0,0,0,0.3); } ' +
      '.gw-confirm-subtext { text-align:center; font-size:10px; color:var(--text-tertiary,#94a3b8); margin-top:6px; font-weight:600; } ' +
      '.gw-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gw-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Sora,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gw-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(6,182,212,0.65)); } ' +
      // BPW hero display (mockup bpw-hero-display).
      // Neutral surface, not a gradient: the hero is the card's quietest large
      // block, so it uses the same raised sub-card treatment as the progress
      // card instead of a cyan→green wash that competed with the bars below.
      '.gw-bpw-hero { position:relative; display:flex; align-items:center; gap:14px; padding:14px 16px; margin-top:4px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.09); border-radius:14px; transition:border-color 0.2s ease; } ' +
      '.gw-bpw-hero:hover { border-color:rgba(255,255,255,0.14); } ' +
      '.gw-bpw-hero.celebrate { animation:scaleCelebrate 0.6s ease-out; } ' +
      '.gw-bpw-num-group { display:flex; flex-direction:column; min-width:0; flex:1; } ' +
      '.gw-bpw-label { font-size:9px; font-weight:750; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-bpw-value { display:flex; align-items:baseline; gap:4px; margin-top:2px; } ' +
      '.gw-bpw-num { font-family:var(--font-display,Sora,monospace); font-size:30px; font-weight:850; color:#fff; line-height:1.05; letter-spacing:-0.5px; } ' +
      '.gw-bpw-unit { font-size:14px; font-weight:600; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-bpw-note { margin-top:4px; font-size:10.5px; display:flex; align-items:center; gap:5px; } ' +
      '.gw-note-under { color:#34d399; font-weight:700; } ' +
      '.gw-note-over { color:#fbbf24; font-weight:700; } ' +
      // Packed backpack on the hero: avatar left; meta line under the delta
      // states name + capacity + pack weight. Both are neutral — the pack is
      // context for the number, not a second accent surface.
      '.gw-bpw-pack-av { flex-shrink:0; width:40px; height:40px; border-radius:11px; display:flex; align-items:center; justify-content:center; font-size:22px; line-height:1; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.12); overflow:hidden; } ' +
      '.gw-bpw-pack-av.has-img { padding:0; } ' +
      '.gw-bpw-pack-av img { width:100%; height:100%; object-fit:cover; display:block; } ' +
      '.gw-bpw-pack-meta { margin-top:4px; display:flex; flex-wrap:wrap; align-items:baseline; font-size:10px; font-weight:600; color:var(--text-secondary,#94a3b8); min-width:0; } ' +
      '.gw-bpw-pack-name { color:var(--text-secondary,#94a3b8); font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; } ' +
      '.gw-bpw-pack-cap, .gw-bpw-pack-wt { font-family:ui-monospace,monospace; font-size:9.5px; font-weight:700; color:var(--text-tertiary,#94a3b8); } ' +
      '.gw-bpw-pack-cap::before, .gw-bpw-pack-wt::before { content:"\\00B7"; margin:0 5px; } ' +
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
      // Lighter surface (user: "gw-progress-card is too dark") — the old
      // black 0.38 overlay sank into the card; a soft light gradient reads
      // as a raised sub-card like the hero/tip surfaces.
      '.gw-progress-card { margin-top:12px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.09); border-radius:14px; padding:10px 12px; display:flex; flex-direction:column; gap:8px; transition:border-color 0.2s ease; } ' +
      '.gw-progress-card:hover { border-color:rgba(255,255,255,0.14); } ' +
      '.gw-pp-top { display:flex; align-items:center; justify-content:space-between; gap:8px; } ' +
      '.gw-pp-status { font-size:11.5px; font-weight:750; color:var(--text-primary,#f8fafc); display:flex; align-items:center; gap:6px; font-family:var(--font-display,Sora,sans-serif); min-width:0; } ' +
      '.gw-pp-ico, .gw-pack-ico, .gw-confirm-ico { display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; } ' +
      '.gw-pp-ico .ul-ico-svg { width:14px; height:14px; } ' +
      '.gw-pack-ico .ul-ico-svg, .gw-confirm-ico .ul-ico-svg { width:14px; height:14px; } ' +
      '.gw-pp-status-txt { min-width:0; } ' +
      '.gw-pp-actions { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:6px; } ' +
      // Two lines, each with ONE job — the checklist footer's own split: line 1
      // answers "where is this pack" (sentence + bar), line 2 "what do I do about
      // it" (the bulk pair, the viewer and the close-out), with the rule between
      // them carrying the separation so the card reads as one statement with a
      // control row under it.
      '.gw-pp-line { display:flex; align-items:center; gap:10px; min-width:0; flex-wrap:wrap; } ' +
      '.gw-pp-line--state .gw-pp-track { flex:1 1 72px; min-width:48px; } ' +
      '.gw-pp-line--acts { gap:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.07); } ' +
      '.gw-pp-line--acts .gw-pp-actions { flex:1 1 220px; min-width:0; } ' +
      '.gw-pp-line--acts .gw-confirm-btn { width:auto; flex:0 1 auto; padding:8px 12px; font-size:11px; border-radius:8px; } ' +
      // A phone keeps the pairing: the actions may wrap under the bar, and the
      // CTA then takes the row's full width instead of shrinking to its label.
      '@media (max-width:520px) { .gw-pp-line--acts .gw-confirm-btn { flex:1 1 100%; width:100%; } } ' +
      // Disabled as a unit while the checklist is empty (see actionsDisabled):
      // the buttons carry the real `disabled` attribute, so this only states
      // the state — it must not pretend to be the mechanism.
      '.gw-pp-actions.is-disabled { opacity:0.55; } ' +
      '.gw-pp-actions.is-disabled .gw-pack-btn { cursor:not-allowed; } ' +
      // The ENABLED treatment. It used to be rgba(255,255,255,0.05) on a 0.1
      // border in --text-secondary — which is EXACTLY the disabled treatment,
      // and the reason three live controls read as inert (user report: "those
      // are gray bg so they feel like they are disabled"). The pack advice card
      // already hit this and fixed it (spec §9.1o, `gpa-btn`); these buttons
      // were never given the same pass. The surface is raised and the label is
      // --text-primary, so "enabled" is legible before the pointer ever moves.
      '.gw-pack-btn { width:100%; margin:0; box-sizing:border-box; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.16); color:var(--text-primary,#f8fafc); font-size:10px; font-weight:750; padding:6px 4px; border-radius:8px; cursor:pointer; transition:all 0.15s ease; display:inline-flex; align-items:center; justify-content:center; gap:4px; text-align:center; } ' +
      // Three roles, three treatments — the same vocabulary the advice card
      // uses, because these are the same three jobs.
      //   write   (Pack All)  cyan  — the forward change
      //   reverse (Unpack All) amber — it undoes, the app's reversal hue
      //   view    (Summary / Load Map) — a plain raised surface, still clearly
      //                              pressable rather than the old grey
      // The confirm CTA below owns green, and Undo owns amber in the advice
      // card, so cyan here keeps the primary unambiguous.
      '.gw-pack-btn--write { background:rgba(6,182,212,0.18); border-color:rgba(6,182,212,0.55); color:#a5f3fc; } ' +
      '.gw-pack-btn--write:hover { background:rgba(6,182,212,0.28); border-color:rgba(6,182,212,0.75); color:#e0f2fe; } ' +
      '.gw-pack-btn--reverse { background:rgba(245,158,11,0.14); border-color:rgba(245,158,11,0.50); color:#fde68a; } ' +
      '.gw-pack-btn--reverse:hover { background:rgba(245,158,11,0.24); border-color:rgba(245,158,11,0.70); color:#fef3c7; } ' +
      '.gw-pack-btn:hover { background:rgba(255,255,255,0.16); color:#fff; border-color:rgba(255,255,255,0.28); transform:translateY(-1px); } ' +
      '.gw-pack-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      '.gw-pack-btn.is-busy::before { content:""; display:inline-block; width:10px; height:10px; margin-right:5px; vertical-align:-1px; border-radius:50%; border:2px solid currentColor; border-top-color:transparent; animation:gw-busy-spin 0.8s linear infinite; } ' +
      '@keyframes gw-busy-spin { to { transform:rotate(360deg); } } ' +
      // Disabled is now stated by the BUTTON, not only by the group: the modal
      // disables Pack All / Unpack All / Summary / Load Map independently, so a
      // group-only rule would leave a single dead button wearing the live
      // treatment. `:disabled` is (0,2,0) so it outranks a role modifier, and
      // the hover arm outranks the role's own `:hover`.
      '.gw-pack-btn:disabled, .gw-pp-actions.is-disabled .gw-pack-btn { background:rgba(255,255,255,0.04); border-color:rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); cursor:not-allowed; box-shadow:none; } ' +
      '.gw-pack-btn:disabled:hover, .gw-pp-actions.is-disabled .gw-pack-btn:hover { background:rgba(255,255,255,0.04); border-color:rgba(255,255,255,0.08); color:var(--text-tertiary,#64748b); transform:none; } ' +
      // Count badge on Pack All / Unpack All only (Summary is a viewer).
      '.gw-pp-badge { font-size:8.5px; font-weight:800; font-family:ui-monospace,monospace; min-width:14px; padding:0 4px; border-radius:99px; background:rgba(6,182,212,0.18); color:var(--accent,#06b6d4); border:1px solid rgba(6,182,212,0.35); line-height:1.5; text-align:center; flex-shrink:0; } ' +
      '.gw-pp-actions.is-disabled .gw-pp-badge { background:rgba(255,255,255,0.08); color:var(--text-tertiary,#94a3b8); border-color:rgba(255,255,255,0.12); } ' +
      '.gw-pp-track { height:4px; background:rgba(255,255,255,0.06); border-radius:999px; overflow:hidden; } ' +
      '.gw-pp-fill { height:100%; border-radius:999px; background:linear-gradient(90deg,#06b6d4,#10b981); transition:width 0.3s ease; } ' +
      '.gw-pp-fill.warn { background:linear-gradient(90deg,#f59e0b,#d97706); } ' +
      '.gw-confirm-wrap { margin-top:2px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:6px; } ' +
      '.gw-confirm-btn { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; max-width:100%; margin:0; padding:12px; border:none; border-radius:10px; font-family:var(--font-display,Sora,sans-serif); font-size:13px; font-weight:850; letter-spacing:0.3px; color:#fff; cursor:pointer; transition:all 0.2s cubic-bezier(.16,1,.3,1); min-width:0; } ' +
      // User request: the CTA label reads fully uppercase (like the other
      // header/CTA chrome) — CSS transform keeps the persisted/source text
      // intact while the label displays in caps.
      '.gw-confirm-lbl { text-transform:uppercase; letter-spacing:0.6px; min-width:0; white-space:nowrap; } ' +
      '.gw-confirm-btn.dialed { background:linear-gradient(135deg,#10b981,#059669); box-shadow:0 4px 18px rgba(16,185,129,0.4); } ' +
      '.gw-confirm-btn.dialed:hover { background:linear-gradient(135deg,#34d399,#10b981); transform:translateY(-2px); box-shadow:0 8px 24px rgba(16,185,129,0.5); } ' +
      '.gw-confirm-btn.warning { background:linear-gradient(135deg,#f59e0b,#d97706); box-shadow:0 4px 18px rgba(245,158,11,0.4); } ' +
      '.gw-confirm-btn.warning:hover { background:linear-gradient(135deg,#fbbf24,#f59e0b); transform:translateY(-2px); box-shadow:0 8px 24px rgba(245,158,11,0.5); } ' +
      '.gw-confirm-btn:focus-visible { outline:2px solid #fff; outline-offset:2px; } ' +
      '.gw-tip { margin-top:12px; padding:10px 14px; border-radius:10px; background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(124,111,240,0.06)); border:1px solid rgba(6,182,212,0.2); font-size:10.5px; line-height:1.5; display:flex; gap:9px; transition:transform 0.2s ease,border-color 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gw-tip:hover { transform:translateY(-1px); border-color:rgba(6,182,212,0.45); box-shadow:0 4px 16px rgba(6,182,212,0.18); } ' +
      '.gw-tip.gw-tip-warn { background:linear-gradient(135deg,rgba(245,158,11,0.14),rgba(245,158,11,0.05)); border:1px solid rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.15); } ' +
      '.gw-tip.gw-tip-warn:hover { border-color:rgba(245,158,11,0.7); box-shadow:0 4px 18px rgba(245,158,11,0.25); } ' +
      // Ghost warning — purple = the app's NOT-IN-CLOSET identity color
      // (same palette as the pack's gp-item-missing rows / badges), with the
      // View-all button keeping the banner to one clean line.
      // Packed Items Summary modal (the weight card's 🎒 Summary button).
      // The shared builder renders the canonical `.pack-summary-modal` view;
      // this block only owns the weight-card overlay positioning.
      '.gw-summary-overlay { position:fixed; inset:0; z-index:9999; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:20px; background:rgba(7,10,19,0.6); backdrop-filter:blur(3px); -webkit-backdrop-filter:blur(3px); } ' +
      '.gw-summary-modal { width:min(460px,100%); margin:auto; background:#0f1629; border:1px solid rgba(96,165,250,0.35); border-radius:14px; padding:16px; box-shadow:0 20px 50px rgba(0,0,0,0.7); max-height:82%; overflow-y:auto; } ' +
      '.gw-summary-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:12px; } ' +
      '.gw-summary-head strong { font-family:Sora,sans-serif; font-size:13px; font-weight:850; letter-spacing:0.5px; color:#e0f2fe; text-transform:uppercase; } ' +
      '.gw-summary-close { margin:0; padding:0; width:28px; height:28px; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; font-size:12px; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; font-family:inherit; line-height:1; } ' +
      '.gw-summary-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gw-summary-modal .gp-sm-metrics { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; margin-bottom:14px; } ' +
      '.gw-summary-modal .gp-sm-metric { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:8px; padding:8px 6px; text-align:center; } ' +
      '.gw-summary-modal .gp-sm-metric .lbl { display:block; font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-tertiary,#64748b); } ' +
      '.gw-summary-modal .gp-sm-metric .val { display:block; font-size:12px; font-weight:800; color:var(--text-primary,#f8fafc); margin-top:2px; font-family:Sora,sans-serif; } ' +
      '.gw-summary-modal .gp-sm-cat { margin-bottom:12px; } ' +
      '.gw-summary-modal .gp-sm-cat-head { display:flex; align-items:center; justify-content:space-between; font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); margin-bottom:6px; } ' +
      '.gw-summary-modal .gp-sm-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); margin-bottom:6px; } ' +
      '.gw-summary-modal .gp-sm-row .nm { display:flex; align-items:center; gap:6px; min-width:0; font-size:11.5px; font-weight:600; color:var(--text-primary,#f8fafc); } ' +
      '.gw-summary-modal .gp-sm-row .nm .ell { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '.gw-summary-modal .gp-sm-row .right { display:flex; align-items:center; gap:8px; flex:0 0 auto; } ' +
      '.gw-summary-modal .gp-sm-row .wt { font-size:11px; font-weight:700; font-family:Sora,sans-serif; color:var(--text-secondary,#94a3b8); white-space:nowrap; } ' +
      '.gw-summary-modal .gp-sm-role { font-size:8px; font-weight:800; text-transform:uppercase; letter-spacing:0.4px; padding:2px 5px; border-radius:4px; } ' +
      '.gw-summary-modal .gp-sm-role.role-worn { background:rgba(16,185,129,0.14); color:#34d399; border:1px solid rgba(16,185,129,0.35); } ' +
      '.gw-summary-modal .gp-sm-role.role-packed { background:rgba(96,165,250,0.12); color:#93c5fd; border:1px solid rgba(96,165,250,0.35); } ' +
      '.gw-summary-modal .gp-sm-role.role-consumable { background:rgba(245,158,11,0.14); color:#fcd34d; border:1px solid rgba(245,158,11,0.4); } ' +
      '.gw-summary-modal .gp-sm-empty { font-size:11px; color:var(--text-secondary,#94a3b8); padding:14px; text-align:center; } ' +
      '@keyframes scaleCelebrate { 0% { transform:scale(1); } 30% { transform:scale(1.03); } 60% { transform:scale(0.98); } 100% { transform:scale(1); } } ' +
      '@media (prefers-reduced-motion:reduce){.gw-card,.gw-bpw-hero,.gw-wbar-fill,.gw-progress-card,.gw-pack-btn,.gw-confirm-btn,.gw-tip{transition:none!important}.gw-bpw-hero.celebrate{animation:none!important}.gw-pack-btn.is-busy::before{animation:none!important}} ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearWeightWidget = mountGearWeightWidget;
    window.unmountGearWeightWidget = unmountGearWeightWidget;
    window._gwOpenPackSummary = _openPackSummary;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearWeight', {
        mount: mountGearWeightWidget,
        unmount: unmountGearWeightWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearWeightWidget, unmountGearWeightWidget, gearPackWeightPanelSnapshot, renderGearPackWeightPanelSection, unmountGearPackWeightPanelSection };
