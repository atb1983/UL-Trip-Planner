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
import { _getGhostPacked, _readConfirmState, _persistConfirm, gearPackChecklistMutation, _normGearName, _packedKeySet, _packedKeyHas, gearPackChecklistProgress, _isCarryItem, _thumb, _safeUrl } from '/js/widgets/GearPackCore.mjs';
// Canonical packed-items summary builder (the SAME one the Gear Pack's 🎒
// Summary modal renders) — the weight card's Summary button opens its own
// modal with this shared markup so both surfaces never drift.
import { _buildPackSummaryModalHtml, _wirePackSummaryActions } from '/js/widgets/GearPackRender.mjs';
// Canonical weight targets + gear-name key (services layer). UL_BASE_TARGET_GRAMS
// is THIS card's target (base pack weight, carry only) — it used to be a local
// 4500 literal, which is how the 4.5 kg card and the 5.0 kg Pack Weight cards
// could each be labelled "UL target" while measuring different quantities (O2).
import { GearLogicCore } from '/js/services/GearLogicCore.mjs';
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

  // The currently ghost-packed NOT-IN-CLOSET items (name + weight + category)
  // — captured by _ghostWarnHtml and listed in the View-all summary modal so
  // the banner stays one clean line (user request).
  var _gwGhostDetails = [];
  var _gwGhostOv = null; // live ghost-summary modal ref (teleported to <body>)
  var _gwSummaryOv = null; // live packed-items summary modal ref (teleported to <body>)

  // Warning banner for ghost-packed items (packed but not in the closet yet).
  // Returns '' when nothing is ghost-packed so the card renders unchanged.
  // Purple = the app's NOT-IN-CLOSET identity color (user request); the
  // inline name list moved behind the View-all button so the banner reads
  // "N packed items not in your gear closet yet. [View all]".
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
    var packedKeys = _packedKeySet(packed);
    for (var gk in ghostMap) {
      if (!Object.prototype.hasOwnProperty.call(ghostMap, gk)) continue;
      // Only warn for ghosts the user actually has packed (checklist true) and
      // that aren't backed by a real row (i.e. they still only exist as ghosts).
      if (!_packedKeyHas(packedKeys, gk)) continue;
      if (real[gk]) continue;
      ghosts.push(gk);
    }
    _gwGhostDetails = [];
    if (!ghosts.length) return '';
    for (var gi = 0; gi < ghosts.length; gi++) {
      var gmeta = ghostMap[ghosts[gi]] || {};
      var gItem = null;
      for (var fi = 0; fi < items.length; fi++) {
        var fit = items[fi];
        if (fit && (fit.name || fit.item || '') === ghosts[gi]) { gItem = fit; break; }
      }
      _gwGhostDetails.push({
        name: ghosts[gi],
        wt: gItem && gItem.weight != null ? Number(gItem.weight) : (Number(gmeta.wt) || 0),
        cat: (gItem && gItem.category) || gmeta.cat || ''
      });
    }
    return '<div class="gw-ghost-warn">' +
      '<span class="gw-ghost-ico" aria-hidden="true">&#9888;&#65039;</span>' +
      '<span class="gw-ghost-txt" role="status"><strong>' + ghosts.length + ' packed item' + (ghosts.length > 1 ? 's' : '') + ' not in your gear closet yet.</strong></span>' +
      '<button type="button" class="gw-ghost-view" data-gw-ghost-view>View all</button>' +
    '</div>';
  }

  // Packed backpack on the BPW hero (user request): when the checklist holds
  // a backpack, the hero shows that pack's avatar/image plus its capacity and
  // the UL-specific weight calculated for the item (gear-detection's
  // capacity-scaled grams). Detection shares GearPackCore._isCarryItem with
  // the Edit Pack capacity advisory so the two surfaces name the same pack.
  function _packedBackpack(items, packedKeys) {
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i];
      if (!it) continue;
      var nm = it.name || it.item || '';
      if (!nm || !_packedKeyHas(packedKeys, nm)) continue;
      if (_isCarryItem(it)) return it;
    }
    return null;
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

  // Meta line: name · capacity · pack weight. Capacity and weight segments
  // only render when the item actually carries them — never invent a litre
  // or a gram for a name-only pack. Separators are CSS gap, not spans; the
  // weight chip no longer prefixes "UL" (that restated the hero badge/goal).
  function _bpMetaHtml(bp) {
    if (!bp) return '';
    var parts = [];
    var nm = bp.name || bp.item || 'Backpack';
    parts.push('<span class="gw-bpw-pack-name">' + _esc(nm) + '</span>');
    var capL = (bp.capacityL != null && !isNaN(Number(bp.capacityL))) ? Number(bp.capacityL) : null;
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

  // View-all summary modal (user request): every ghost-packed NOT-IN-CLOSET
  // item with its weight + category. Teleported to <body> because the AT card's
  // backdrop-filter is a containing block (same pattern as the Gear Pack's
  // overlays); closed via ✕, backdrop click, or Escape, and removed on unmount.
  function _openGhostSummary() {
    _closeGhostSummary();
    if (!_gwGhostDetails.length) return;
    try {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return;
      var rows = _gwGhostDetails.map(function (g) {
        return '<li class="gw-ghost-item">' +
          '<span class="gw-ghost-item-name">' + _esc(g.name) + '</span>' +
          (g.cat ? '<span class="gw-ghost-item-cat">' + _esc(g.cat) + '</span>' : '') +
          '<span class="gw-ghost-item-wt">' + (g.wt ? _fmtWt(g.wt) : '--') + '</span>' +
        '</li>';
      }).join('');
      var ov = document.createElement('div');
      ov.className = 'gw-ghost-overlay';
      ov.setAttribute('data-gw-ghost-overlay', '');
      ov.innerHTML =
        '<div class="gw-ghost-modal" role="dialog" aria-modal="true" aria-labelledby="gw-ghost-title">' +
          '<div class="gw-ghost-head"><strong id="gw-ghost-title">Not in your gear closet</strong>' +
            '<button type="button" class="gw-ghost-close" data-gw-ghost-close aria-label="Close">&#10005;</button></div>' +
          '<p class="gw-ghost-sub">These items were packed for speed and exist only in this pack — add them to your gear closet when you get a chance.</p>' +
          '<ul class="gw-ghost-list">' + rows + '</ul>' +
        '</div>';
      document.body.appendChild(ov);
      _gwGhostOv = ov;
      ov.addEventListener('click', function (e) {
        if (!e) return;
        var t = e.target;
        if (t === ov || (t && t.closest && t.closest('[data-gw-ghost-close]'))) _closeGhostSummary();
      });
      ov.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape') _closeGhostSummary();
      });
      var closeBtn = ov.querySelector('[data-gw-ghost-close]');
      if (closeBtn && closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
    } catch (_) { /* modal is best-effort — the banner itself never blocks */ }
  }

  function _closeGhostSummary() {
    if (_gwGhostOv && _gwGhostOv.parentNode) {
      try { _gwGhostOv.parentNode.removeChild(_gwGhostOv); } catch (_) {}
    }
    _gwGhostOv = null;
  }

  // 🎒 Packed Items Summary (user: "summary button doesn't work") — the old
  // handler fell through a chain of globals that exist nowhere, so the click
  // did nothing. It now opens the canonical `_buildPackSummaryModalHtml`
  // view shared with the Gear Pack checklist, teleported to <body> like the
  // ghost modal. Closed via ✕, backdrop click, or Escape.
  function _openPackSummary(items, packed) {
    _closePackSummary();
    try {
      if (typeof document === 'undefined' || !document.createElement || !document.body) return;
      // The shared builder keys rows by _name (the pack's checklist shape) —
      // the weight card's items use name/item, so stamp the key first.
      var stamped = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it) continue;
        stamped.push(it._name ? it : Object.assign({}, it, { _name: it.name || it.item || '' }));
      }
      var ov = document.createElement('div');
      ov.className = 'gw-summary-overlay';
      ov.setAttribute('data-gw-summary-overlay', '');
      ov.innerHTML = _buildPackSummaryModalHtml(stamped, packed, {
        title: 'Packed Items Summary',
        closeAttr: 'data-gw-summary-close',
      });
      document.body.appendChild(ov);
      _gwSummaryOv = ov;
      // Shared Print / PDF + Copy Checklist actions — the SAME wiring the
      // Gear Pack checklist and the optimizer's own summary use, so this
      // surface is not a third design for the same dialog.
      _wirePackSummaryActions(ov, { title: 'Packed Items Summary' });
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

  function mountGearWeightWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();
    var packedKeys = _packedKeySet(packed);
    var wornState = _getWornState();

    // Weights walk the LIST (an item's weight comes off its own row); the
    // progress numbers come from the checklist itself (below) — two subjects,
    // so the loop counts nothing.
    var carryWt = 0, wornWt = 0, consWt = 0;

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var isPacked = _packedKeyHas(packedKeys, name);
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

    // Packing progress = the GEAR CHECKLIST, not the closet (user report: the
    // button read "Confirm gear packed (1/67)" — 67 being every item the user
    // owns). The pair comes from the one seam that owns it
    // (GearPackCore.gearPackChecklistProgress: the checklist's own entries ∪
    // the plan's list ∪ ghost-packed), so this row and its confirm button can
    // never drift apart, and the number moves the moment the user adds or
    // ticks an item.
    var progress = gearPackChecklistProgress();
    var packedCount = progress.packed;
    var totalCount = progress.total;
    var pctPacked = progress.pct;
    // An EMPTY checklist has no fraction to state (user report: the button and
    // the progress row both read "0/0"): the row names what is missing instead
    // and the confirm CTA drops its pair.
    var hasChecklist = totalCount > 0;
    var progressStatus = hasChecklist
      ? '&#127890; ' + packedCount + ' of ' + totalCount + ' Packed (' + pctPacked + '%)'
      : '&#127890; ' + _tGw('widget.gearWeight.emptyChecklist', 'No items in your checklist yet');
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
    // Empty-pack warning state — the SAME condition as the Gear Pack's
    // confirm CTA (gp-confirm-wrap.warn-empty: packedCount === 0), so the
    // card warns in the same amber when nothing is packed instead of showing
    // a misleading green "Dialed" badge.
    var emptyPack = packedCount === 0;
    // UL base-pack (carry-only) target — 4.5 kg, read from the canonical
    // GearLogicCore constants. NOT the 5.0 kg UL_TARGET_GRAMS the Pack Weight
    // cards compare: that one measures TOTAL packed weight (carry + worn +
    // consumables), so the two are deliberately different quantities
    // (audit O2 — each surface must name the one it measures).
    var targetUl = GearLogicCore.UL_BASE_TARGET_GRAMS;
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
    // Status pill on the label row: STATUS copy only ("✓ UL" / "▲ Over");
    // the exact delta lives in the note, the how-to in the tooltip. It no
    // longer repeats "UL Target" beside the note, and the empty-pack note
    // wrapper is dropped rather than shipping an empty div.
    // Display form of THIS card's target (base pack weight) — derived from the
    // canonical constant instead of a second hardcoded "4.5" (audit O2).
    var targetKg = (GearLogicCore.UL_BASE_TARGET_GRAMS / 1000).toFixed(1);
    var noteHtml = '';
    if (!emptyPack) {
      noteHtml = over
        ? '<span class="gw-note-over">&#9650; ' + Math.round(Math.abs(delta)) + 'g over ' + targetKg + 'kg UL Target</span>'
        : '<span class="gw-note-under">&#10003; ' + Math.round(Math.abs(delta)) + 'g under ' + targetKg + 'kg UL Target</span>';
    }

    var ulBadgeHtml = '';
    if (!emptyPack) {
      if (over) {
        ulBadgeHtml = '<span class="gw-bpw-badge over" role="img" aria-label="Over the ' + targetKg + ' kg ultralight target" title="Reach the ' + targetKg + ' kg ultralight target: swap heavy carry items for lighter alternatives and trim consumables like food and water.">&#9650; Over</span>';
      } else {
        ulBadgeHtml = '<span class="gw-bpw-badge" role="img" aria-label="At or under the ' + targetKg + ' kg ultralight target" title="You hit the ' + targetKg + ' kg ultralight target! Keep it by choosing the lightest version of each item and trimming consumables.">&#10003; UL</span>';
      }
    }

    // Confirm CTA state
    var confirmState = _readConfirmState();
    var packedComplete = !!(confirmState && confirmState.packedComplete);
    var ctaIco, ctaLbl, ctaCls;
    if (packedComplete && packedCount > 0) {
      ctaIco = '&#128274;'; ctaLbl = 'Gear Confirmed &#10003;'; ctaCls = ' dialed';
    } else if (!hasChecklist) {
      // Nothing to confirm yet: state the ACTION without a vacant pair.
      ctaIco = '&#9888;&#65039;'; ctaLbl = _tGw('widget.gearWeight.confirmBare', 'Confirm gear packed'); ctaCls = ' warning';
    } else if (packedCount === 0) {
      ctaIco = '&#9888;&#65039;'; ctaLbl = 'Confirm gear packed (0/' + totalCount + ')'; ctaCls = ' warning';
    } else {
      ctaIco = '&#10003;'; ctaLbl = 'Confirm gear packed (' + packedCount + '/' + totalCount + ')'; ctaCls = ' dialed';
    }

    // Dynamic optimization tip (user request): the advice lives behind a
    // small ⓘ icon at the RIGHT of the hero — clicking reveals the tip in a
    // popover below instead of a full-width text row. Computed BEFORE the
    // template (a prior placement after it left infoBtnHtml undefined in the
    // hero markup, rendering a literal "undefined" — user report).
    var tipHtml = '';
    if (emptyPack) {
      tipHtml = '<div class="gw-tip gw-tip-warn"><span>&#9888;&#65039;</span><span>Select items in the checklist to calculate your Base Pack Weight against the ' + targetKg + ' kg target.</span></div>';
    } else if (carryWt === 0) {
      tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--text-secondary,#94a3b8);">Only worn / consumable gear packed.</strong> Add carry items to evaluate base weight against the ' + targetKg + ' kg UL target.</span></div>';
    } else if (over) {
      // Find the heaviest carried item to suggest optimization
      var heaviest = null;
      for (var hi = 0; hi < items.length; hi++) {
        var hItem = items[hi];
        if (!hItem) continue;
        var hName = hItem.name || hItem.item || '';
        if (!_packedKeyHas(packedKeys, hName)) continue;
        var hType = (hItem.weightType || hItem.markedAsWeightType || '').toString().toLowerCase();
        if (hType === '1' || hType === 'worn' || (wornState[hName] === true) || hItem.isWorn === true) continue;
        if (hType === '2' || hType === 'consumable' || hItem.isConsumable === true) continue;
        var hWt = hItem.weight != null ? Number(hItem.weight) : 0;
        if (!heaviest || hWt > heaviest.wt) {
          heaviest = { name: hName, wt: hWt };
        }
      }
      if (heaviest && heaviest.wt >= 400) {
        // The over/under state + delta live in the hero note — the tip is
        // pure advice, no restating the target (dedup audit).
        tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--warning,#f59e0b);">Heaviest carry:</strong> <em>' + _esc(heaviest.name) + '</em> (' + _fmtWt(heaviest.wt) + '). Swapping it can dial your BPW.</span></div>';
      } else {
        tipHtml = '<div class="gw-tip"><span>&#128161;</span><span><strong style="color:var(--warning,#f59e0b);">Over the UL target:</strong> Consider moving non-essential items or swapping to lighter alternatives.</span></div>';
      }
    } else {
      // Dialed: the hero note already states the delta — no tip needed
      // (removed the repeating "UL Dialed … under the 4.5 kg threshold").
      tipHtml = '';
    }

    // The ⓘ affordance only exists when there is advice to show. The tip
    // markup is wrapped in the popover (hidden by default; toggled on click).
    var infoBtnHtml = tipHtml
      ? '<button type="button" class="gw-bpw-info" data-gw-bpw-info aria-expanded="false" aria-label="Weight advice" title="Weight advice"><span aria-hidden="true">&#8505;&#65039;</span></button>'
      : '';
    var infoPopHtml = tipHtml
      ? '<div class="gw-bpw-info-pop" data-gw-bpw-info-pop>' + tipHtml + '</div>'
      : '';

    // Packed backpack on the hero (user request): avatar + capacity + the
    // pack's own UL-calculated weight, only while that pack is on the
    // checklist. Unpacking drops both segments with the next re-render.
    var packedBp = _packedBackpack(items, packedKeys);
    var bpAvatarHtml = packedBp ? _bpAvatarHtml(packedBp) : '';
    var bpMetaHtml = packedBp ? _bpMetaHtml(packedBp) : '';
    var heroCls = 'gw-bpw-hero'
      + (celebrate ? ' celebrate' : '')
      + (packedBp ? ' has-pack' : '');

    var html = '<div class="gw-card">' +
      '<div class="gw-head">' +
        '<span class="gw-title"><span class="gw-emoji">&#9878;</span>Weight Breakdown</span>' +
        cardToggleButtonHtml({
          ariaLabel: _tGw('widget.gearWeight.card.toggleAria', 'Collapse or expand the weight breakdown'),
          title: _tGw('widget.gearWeight.card.toggleTitle', 'Collapse/Expand')
        }) +
      '</div>' +

      // Ghost-packed warning (user request): items packed directly from a
      // NOT-IN-CLOSET recommendation exist only in the pack, not the closet.
      _ghostWarnHtml(items, packed) +

      // Base Pack Weight hero display (mockup bpw-hero-display).
      '<div class="' + heroCls + '">' +
        bpAvatarHtml +
        '<div class="gw-bpw-num-group">' +
          '<div class="gw-bpw-top">' +
            '<span class="gw-bpw-label">Base Pack Weight (BPW)</span>' +
            ulBadgeHtml +
          '</div>' +
          '<div class="gw-bpw-value"><span class="gw-bpw-num">' + (carryWt / 1000).toFixed(2) + '</span><span class="gw-bpw-unit">kg</span></div>' +
          (noteHtml ? '<div class="gw-bpw-note">' + noteHtml + '</div>' : '') +
          bpMetaHtml +
        '</div>' +
        infoBtnHtml +
      '</div>' +
      '<div class="gw-wbars">' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot base"></span> Packable Base</span><span class="gw-wbar-val">' + carryWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill base" style="width:' + basePct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot worn"></span> Worn &amp; Carried</span><span class="gw-wbar-val">' + wornWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill worn" style="width:' + wornPct + '%;"></div></div></div>' +
        '<div class="gw-wbar"><div class="gw-wbar-line"><span class="gw-wbar-type"><span class="gw-wbar-dot consumable"></span> Consumables Food/Water</span><span class="gw-wbar-val">' + consWt.toLocaleString() + ' g</span></div><div class="gw-wbar-track"><div class="gw-wbar-fill consumable" style="width:' + consPct + '%;"></div></div></div>' +
      '</div>' +

      // Unified Packing Progress & Confirm Card
      '<div class="gw-progress-card">' +
        '<div class="gw-pp-top">' +
          '<span class="gw-pp-status">' + progressStatus + '</span>' +
        '</div>' +
        '<div class="gw-pp-track"><div class="gw-pp-fill' + (emptyPack ? ' warn' : '') + '" style="width:' + pctPacked + '%;"></div></div>' +
        '<div class="gw-pp-actions' + (actionsDisabled ? ' is-disabled' : '') + '"'
          + (actionsDisabled ? ' title="' + _esc(_tGw('widget.gearWeight.actionsEmptyHint', 'Add gear in Edit Pack to pack a list first')) + '"' : '') + '>' +
          // Order (user request): Pack All → Unpack All → Summary (last).
          // Pack/Unpack carry count badges; Summary is a list viewer — no badge.
          '<button type="button" class="gw-pack-btn" data-gw-pack-all' + actionAttrs + (actionsDisabled ? '' : ' title="Pack all ' + toPackN + ' remaining"') + '>Pack All ' + packBadge + '</button>' +
          '<button type="button" class="gw-pack-btn" data-gw-unpack-all' + actionAttrs + (actionsDisabled ? '' : ' title="Unpack all ' + toUnpackN + ' packed"') + '>Unpack All ' + unpackBadge + '</button>' +
          '<button type="button" class="gw-pack-btn" data-gw-summary="1"' + actionAttrs + (actionsDisabled ? '' : ' title="View pack summary"') + '>Summary</button>' +
        '</div>' +
        '<div class="gw-confirm-wrap">' +
          '<button type="button" class="gw-confirm-btn' + ctaCls + '" data-gw-confirm>' +
            '<span class="gw-confirm-ico">' + ctaIco + '</span>' +
            '<span class="gw-confirm-lbl">' + ctaLbl + '</span>' +
          '</button>' +
          '<div class="gw-confirm-subtext">Locks in your checklist and unlocks &#128640; Start Trip.</div>' +
        '</div>' +
      '</div>';

    html += '</div>';
    html += infoPopHtml;

    slotEl.innerHTML = html;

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
          // Pack the gear UNIVERSE — the same list `gearPackChecklistProgress`
          // counts, so the button and the badge beside it can never describe
          // different collections (this used to exclude the closet, which is
          // why it reported "0 remaining" over a list the user could see).
          var result = gearPackChecklistMutation('packAll');
          var count = result.count || 0;
          if (!count) {
            if (window.globalShowToast) window.globalShowToast('🎒 Pack All', 'No items in your checklist yet.');
            return;
          }
          _refreshSideAndPack();
          if (window.globalShowToast) window.globalShowToast('✅ Pack All', count + ' checklist item' + (count === 1 ? '' : 's') + ' packed.');
        });
      }
      var unpackAllBtn = slotEl.querySelector('[data-gw-unpack-all]');
      if (unpackAllBtn && unpackAllBtn.addEventListener) {
        unpackAllBtn.addEventListener('click', function () {
          gearPackChecklistMutation('unpackAll');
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
      // Ghost warning View-all → NOT-IN-CLOSET summary modal (user request):
      // the banner keeps one clean line; the button lists every packed item
      // that only exists as a ghost.
      var ghostViewBtn = slotEl.querySelector('[data-gw-ghost-view]');
      if (ghostViewBtn && ghostViewBtn.addEventListener) {
        ghostViewBtn.addEventListener('click', function () { _openGhostSummary(); });
      }
      // ⓘ advice toggle (user request): clicking the hero icon opens/closes
      // the tip popover; aria-expanded tracks state for AT. One popover per
      // card, and clicking the icon again (or re-render) closes it.
      var infoBtn = slotEl.querySelector('[data-gw-bpw-info]');
      var infoPop = slotEl.querySelector('[data-gw-bpw-info-pop]');
      if (infoBtn && infoPop && infoBtn.addEventListener && infoPop.classList) {
        infoBtn.addEventListener('click', function () {
          var open = infoPop.classList.toggle('open');
          infoBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      }
    } catch (_) {}

    if (celebrate && window.globalShowToast) {
      window.globalShowToast('BPW under ' + targetKg + ' kg — Dialed!', { message: 'Base Pack Weight ' + _fmtKg(carryWt) + ' is now under the UL target.', variant: 'success' });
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
    // The View-all + Packed Items modals are teleported to <body> — detach
    // them explicitly so no orphaned overlay survives the card wipe.
    _closeGhostSummary();
    _closePackSummary();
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
      '.gw-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Sora,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gw-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(6,182,212,0.65)); } ' +
      // BPW hero display (mockup bpw-hero-display).
      '.gw-bpw-hero { position:relative; display:flex; align-items:center; gap:14px; padding:14px 16px; margin-top:4px; background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(16,185,129,0.07)); border:1px solid rgba(6,182,212,0.25); border-radius:14px; transition:transform 0.2s ease,box-shadow 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-bpw-hero:hover { transform:translateY(-1px); border-color:rgba(6,182,212,0.5); box-shadow:0 0 22px rgba(6,182,212,0.22); } ' +
      '.gw-bpw-hero.celebrate { animation:scaleCelebrate 0.6s ease-out; } ' +
      '.gw-bpw-num-group { display:flex; flex-direction:column; min-width:0; flex:1; } ' +
      '.gw-bpw-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; } ' +
      '.gw-bpw-label { font-size:9px; font-weight:750; text-transform:uppercase; letter-spacing:0.6px; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-bpw-value { display:flex; align-items:baseline; gap:4px; margin-top:2px; } ' +
      '.gw-bpw-num { font-family:var(--font-display,Sora,monospace); font-size:30px; font-weight:850; color:#fff; line-height:1.05; letter-spacing:-0.5px; } ' +
      '.gw-bpw-unit { font-size:14px; font-weight:600; color:var(--accent,#06b6d4); } ' +
      '.gw-bpw-note { margin-top:4px; font-size:10.5px; display:flex; align-items:center; gap:5px; } ' +
      '.gw-note-under { color:#34d399; font-weight:700; } ' +
      '.gw-note-over { color:#fbbf24; font-weight:700; } ' +
      // ⓘ advice icon (user request): the optimization tip lives behind a
      // small info icon at the RIGHT of the hero — clicking it reveals the
      // tip in a popover below instead of a full-width text row.
      '.gw-bpw-info { margin:0 0 0 auto; flex-shrink:0; align-self:center; width:22px; height:22px; border-radius:50%; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); font-size:11px; line-height:1; cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0; font-family:inherit; transition:all 0.15s ease; } ' +
      '.gw-bpw-info:hover, .gw-bpw-info[aria-expanded="true"] { color:#fff; border-color:rgba(6,182,212,0.45); background:rgba(6,182,212,0.12); } ' +
      '.gw-bpw-info-pop { display:none; margin-top:8px; } ' +
      '.gw-bpw-info-pop.open { display:block; } ' +
      // Status pill rides the label row (gw-bpw-top), right-aligned — not
      // floating between avatar and the number group.
      '.gw-bpw-badge { flex-shrink:0; display:inline-flex; align-items:center; gap:3px; padding:2px 7px; border-radius:99px; font-size:9px; font-weight:850; text-transform:uppercase; letter-spacing:0.7px; cursor:help; line-height:1.3; } ' +
      '.gw-bpw-badge.over { background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#fbbf24; } ' +
      '.gw-bpw-badge:not(.over) { background:rgba(16,185,129,0.12); border:1px solid rgba(16,185,129,0.35); color:#34d399; } ' +
      // Packed backpack on the hero: avatar left; meta line under the delta
      // states name + capacity + pack weight (CSS gap, no separator spans).
      '.gw-bpw-pack-av { flex-shrink:0; width:40px; height:40px; border-radius:11px; display:flex; align-items:center; justify-content:center; font-size:22px; line-height:1; background:rgba(6,182,212,0.14); border:1px solid rgba(6,182,212,0.35); overflow:hidden; } ' +
      '.gw-bpw-pack-av.has-img { padding:0; } ' +
      '.gw-bpw-pack-av img { width:100%; height:100%; object-fit:cover; display:block; } ' +
      '.gw-bpw-pack-meta { margin-top:5px; display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:10px; font-weight:650; color:var(--text-secondary,#94a3b8); min-width:0; } ' +
      '.gw-bpw-pack-name { color:var(--text-primary,#f8fafc); font-weight:750; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; } ' +
      '.gw-bpw-pack-cap, .gw-bpw-pack-wt { display:inline-flex; align-items:center; padding:1px 6px; border-radius:99px; background:rgba(6,182,212,0.12); border:1px solid rgba(6,182,212,0.28); color:#67e8f9; font-family:ui-monospace,monospace; font-size:9.5px; font-weight:750; letter-spacing:0.2px; } ' +
      '.gw-bpw-pack-wt { background:rgba(16,185,129,0.12); border-color:rgba(16,185,129,0.28); color:#34d399; } ' +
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
      '.gw-progress-card { margin-top:14px; background:linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0.03)); border:1px solid rgba(255,255,255,0.09); border-radius:14px; padding:13px 14px; display:flex; flex-direction:column; gap:10px; transition:border-color 0.2s ease,box-shadow 0.2s ease; box-shadow:0 6px 20px rgba(0,0,0,0.3); } ' +
      '.gw-progress-card:hover { border-color:rgba(6,182,212,0.3); box-shadow:0 8px 24px rgba(0,0,0,0.4),0 0 16px rgba(6,182,212,0.1); } ' +
      '.gw-pp-top { display:flex; align-items:center; justify-content:space-between; gap:8px; } ' +
      '.gw-pp-status { font-size:11.5px; font-weight:750; color:var(--text-primary,#f8fafc); display:flex; align-items:center; gap:6px; font-family:var(--font-display,Sora,sans-serif); } ' +
      '.gw-pp-actions { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; } ' +
      // Disabled as a unit while the checklist is empty (see actionsDisabled):
      // the buttons carry the real `disabled` attribute, so this only states
      // the state — it must not pretend to be the mechanism.
      '.gw-pp-actions.is-disabled { opacity:0.55; } ' +
      '.gw-pp-actions.is-disabled .gw-pack-btn { cursor:not-allowed; } ' +
      '.gw-pp-actions.is-disabled .gw-pack-btn:hover { background:rgba(255,255,255,0.05); color:var(--text-secondary,#94a3b8); border-color:rgba(255,255,255,0.1); transform:none; } ' +
      '.gw-pack-btn { width:100%; margin:0; box-sizing:border-box; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary,#94a3b8); font-size:10px; font-weight:750; padding:6px 4px; border-radius:8px; cursor:pointer; transition:all 0.15s ease; display:inline-flex; align-items:center; justify-content:center; gap:4px; text-align:center; } ' +
      '.gw-pack-btn:hover { background:rgba(255,255,255,0.12); color:#fff; border-color:rgba(255,255,255,0.22); transform:translateY(-1px); } ' +
      '.gw-pack-btn:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:1px; } ' +
      // Count badge on Pack All / Unpack All only (Summary is a viewer).
      '.gw-pp-badge { font-size:8.5px; font-weight:800; font-family:ui-monospace,monospace; min-width:14px; padding:0 4px; border-radius:99px; background:rgba(6,182,212,0.18); color:var(--accent,#06b6d4); border:1px solid rgba(6,182,212,0.35); line-height:1.5; text-align:center; flex-shrink:0; } ' +
      '.gw-pp-actions.is-disabled .gw-pp-badge { background:rgba(255,255,255,0.08); color:var(--text-tertiary,#94a3b8); border-color:rgba(255,255,255,0.12); } ' +
      '.gw-pp-track { height:7px; background:rgba(255,255,255,0.06); border-radius:6px; overflow:hidden; } ' +
      '.gw-pp-fill { height:100%; border-radius:6px; background:linear-gradient(90deg,#06b6d4,#10b981); box-shadow:0 0 10px rgba(16,185,129,0.35); transition:width 0.4s ease; } ' +
      '.gw-pp-fill.warn { background:linear-gradient(90deg,#f59e0b,#d97706); box-shadow:0 0 10px rgba(245,158,11,0.35); } ' +
      '.gw-confirm-wrap { margin-top:2px; padding-top:10px; border-top:1px solid rgba(255,255,255,0.07); display:flex; flex-direction:column; gap:6px; } ' +
      '.gw-confirm-btn { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; margin:0; padding:12px; border:none; border-radius:10px; font-family:var(--font-display,Sora,sans-serif); font-size:13px; font-weight:850; letter-spacing:0.3px; color:#fff; cursor:pointer; transition:all 0.2s cubic-bezier(.16,1,.3,1); } ' +
      // User request: the CTA label reads fully uppercase (like the other
      // header/CTA chrome) — CSS transform keeps the persisted/source text
      // intact while the label displays in caps.
      '.gw-confirm-lbl { text-transform:uppercase; letter-spacing:0.6px; } ' +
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
      '.gw-ghost-warn { margin-top:10px; padding:9px 12px; border-radius:10px; background:rgba(168,85,247,0.08); border:1px solid rgba(168,85,247,0.35); font-size:10.5px; line-height:1.5; display:flex; gap:9px; align-items:center; color:var(--text-secondary,#94a3b8); transition:background 0.2s ease,border-color 0.2s ease; } ' +
      '.gw-ghost-warn:hover { background:rgba(168,85,247,0.14); border-color:rgba(168,85,247,0.6); } ' +
      '.gw-ghost-ico { font-size:13px; flex-shrink:0; line-height:1.3; } ' +
      '.gw-ghost-txt { flex:1; min-width:0; } ' +
      '.gw-ghost-txt strong { color:#c084fc; font-weight:800; } ' +
      // width:auto + margin:0 + flex-shrink:0 neutralize the legacy unscoped
      // `button { width:100%; margin-top:25px; padding:20px; font-size:20px }`
      // from _forms.css (same reset as .gw-pack-btn / .gw-confirm-btn).
      '.gw-ghost-view { flex-shrink:0; font-family:inherit; font-size:9.5px; font-weight:800; letter-spacing:0.4px; padding:5px 10px; border-radius:99px; border:1px solid rgba(168,85,247,0.45); background:rgba(168,85,247,0.14); color:#d8b4fe; cursor:pointer; width:auto; margin:0; white-space:nowrap; transition:all 0.15s ease; } ' +
      '.gw-ghost-view:hover { background:rgba(168,85,247,0.24); border-color:rgba(168,85,247,0.75); color:#e9d5ff; } ' +
      '.gw-ghost-overlay { position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; padding:18px; background:rgba(7,10,19,0.6); backdrop-filter:blur(3px); -webkit-backdrop-filter:blur(3px); } ' +
      '.gw-ghost-modal { width:min(380px,100%); max-height:78vh; overflow-y:auto; background:#0f1629; border:1px solid rgba(168,85,247,0.4); border-radius:14px; padding:16px; box-shadow:0 20px 50px rgba(0,0,0,0.7); } ' +
      '.gw-ghost-head { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:8px; } ' +
      '.gw-ghost-head strong { font-family:Sora,sans-serif; font-size:13px; font-weight:850; letter-spacing:0.5px; color:#e9d5ff; text-transform:uppercase; } ' +
      '.gw-ghost-close { margin:0; padding:0; width:28px; height:28px; border-radius:8px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; font-size:12px; display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; font-family:inherit; line-height:1; } ' +
      '.gw-ghost-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gw-ghost-sub { margin:0 0 10px; font-size:10px; line-height:1.5; color:var(--text-secondary,#94a3b8); } ' +
      '.gw-ghost-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; } ' +
      '.gw-ghost-item { display:flex; align-items:center; gap:8px; padding:8px 10px; border-radius:9px; background:rgba(168,85,247,0.07); border:1px solid rgba(168,85,247,0.22); } ' +
      '.gw-ghost-item-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11px; font-weight:750; color:var(--text-primary,#f8fafc); } ' +
      '.gw-ghost-item-cat { flex-shrink:0; font-size:8.5px; font-weight:800; letter-spacing:0.4px; text-transform:uppercase; color:#c084fc; } ' +
      '.gw-ghost-item-wt { flex-shrink:0; font-family:Sora,monospace; font-size:11px; font-weight:800; color:var(--text-secondary,#94a3b8); } ' +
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
      '@media (prefers-reduced-motion:reduce){.gw-card,.gw-card::after,.gw-bpw-hero,.gw-wbar-fill,.gw-progress-card,.gw-pack-btn,.gw-confirm-btn,.gw-tip,.gw-ghost-warn{transition:none!important}.gw-card::after{transform:none}.gw-bpw-hero.celebrate{animation:none!important}} ';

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
export { mountGearWeightWidget, unmountGearWeightWidget };
