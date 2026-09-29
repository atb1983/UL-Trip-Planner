/**
 * GearCategoryWidget.mjs — V2 Category Distribution side card (mockup parity).
 * ============================================================================
 *
 * Mounts into the right side panel on the Active Trip view.
 * Shows the multi-segment color bar (each slice = that category's share of
 * total weight) + the dot / name / count / weight / pct list rows, matching
 * the gear_pack_and_sidebar_v2 mockup's sidebar card. Clicking a row scrolls
 * to + highlights the matching category group in the Gear Pack canvas.
 *
 * Mount: window.mountGearCategoryWidget(slotEl, props)
 * Window-attached; registered as 'GearCategory' in WidgetRegistry.
 */

// Canonical ghost-packed map reader (td_gear_packed_missing) lives in
// GearPackCore.mjs — single source of truth shared with the Gear Pack widget
// and the Weight Breakdown card (decomposition + side-widget audit).
// _packedKeySet / _packedKeyHas are the same membership keys
// gearPackChecklistProgress uses, so this card's subject is the CHECKLIST —
// and only its PACKED rows.
//
// The category SEAMS are the same ones the pack canvas draws its groups from
// (_catOfItem / _catOrder / _catKey / _catColor / _catLabel). They used to be
// re-derived here from a private `tx.resolveCategory` + a hand-rolled
// `ord.indexOf` sort, which had two consequences this card could not see:
// the `Backpack 🎒` raw key is NOT a taxonomy member, so it fell through to
// the "unknown → 99" tail and the pack's own LEADING category sorted LAST
// (user: "the order of categories is not the same as the order we got in the
// gear pack"), and `tx.color('Backpack')` has no entry, so Backpack painted
// the same neutral grey as Other. One rule, shared: this card and the pack
// now agree on the KEY, the ORDER and the colour by construction.
import {
  _getGhostPacked, _packedKeySet, _packedKeyHas, _normGearName,
  _catOfItem, _catOrder, _catKey, _catColor, _catLabel
} from '/js/widgets/GearPackCore.mjs';

// The card's own collapse control (user request): the ▾/▸ switch is the ONE
// canonical `.br-card-toggle`, owned by js/card-toggle.mjs and styled once in
// src/styles/styles/_panel-primitives.css — not a third local copy of the
// Briefing pattern. This widget is an ES module, so it imports the owner
// directly; the two legacy inline copies exist only because those files are
// classic GAS includes that forbid `import`.
import { cardToggleButtonHtml, wireCardToggle } from '/js/card-toggle.mjs';

  'use strict';

  // The rows this card describes: the PACKED checklist, read through the one
  // seam gearPackChecklistProgress and Pack All use.
  //
  // It used to be the checklist UNIVERSE (presence ∪ plan ∪ ghosts), which in
  // an auto pack is the whole closet — a plan row is backed by a closet twin,
  // so "part of the trip" silently became "everything you own". The card then
  // described the closet catalogue: a 67-item head total spread over all eight
  // categories, amber-washed end to end, on an Active Trip whose checklist was
  // empty (user report: "this should be based on the gear checklist, not in
  // the gear closet total catalog. and only on the 'packed' elements"). A
  // distribution is a statement about what is going on this trip, so presence
  // in a catalogue is not a qualifying event; a ticked row is.
  //
  // Ghosts count in every mode, keyed the same way: a ghost IS a packed
  // checklist row with no closet twin, so requiring a closet row to vouch for
  // it would delete an item the user can see in the pack.
  function _packedNameSet(packed) {
    var names = {};
    try {
      var keys = _packedKeySet(packed || {});
      for (var k in keys) {
        if (Object.prototype.hasOwnProperty.call(keys, k) && keys[k]) names[k] = true;
      }
    } catch (_) {}
    try {
      var ghostMap = _getGhostPacked();
      if (ghostMap) {
        for (var gk in ghostMap) {
          if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
          // Normalized, because `_packedKeySet` keys the checklist side that
          // way and a raw ghost name ("Down Parka 🧥") would miss its own row.
          var gkNorm = _normGearName(gk);
          if (gkNorm) names[gkNorm] = true;
        }
      }
    } catch (_) {}
    return names;
  }

  function _getItems() {
    var items = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        items = window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    if (!items.length) {
      try {
        if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
          var all = window.GearRepository.getAll();
          if (Array.isArray(all) && all.length > 0) items = all.slice();
        }
      } catch (_) {}
    }
    if (!items.length) {
      try {
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (raw) {
          var closet = JSON.parse(raw);
          if (Array.isArray(closet) && closet.length > 0) items = closet;
        }
      } catch (_) {}
    }
    // Ghost-packed NOT-IN-CLOSET items (td_gear_packed_missing) are injected
    // as _ghost rows (skipping any name already backed by a real row) so a
    // ghost-only pack still shows its categories + weight share and warns
    // instead of rendering "No gear data" — same canonical read as the Gear
    // Pack + Weight Breakdown (GearPackCore._getGhostPacked). Ghosts carry
    // their own category from the pack map so they land in the right bucket.
    try {
      var ghostMap = _getGhostPacked();
      if (ghostMap) {
        var seen = {};
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (it) seen[String(it.name || it.item || '')] = 1;
        }
        for (var gk in ghostMap) {
          if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
          if (seen[gk]) continue;
          seen[gk] = 1;
          var gd = ghostMap[gk];
          items.push({ name: gk, item: gk, weight: (gd && Number(gd.wt)) || 0, category: (gd && gd.cat) || undefined, _ghost: true });
        }
      }
    } catch (_) {}
    return items;
  }

  // The category seams themselves are imported from GearPackCore above
  // (see the import note): _catOfItem routes a pack item to 'Backpack' BEFORE
  // the taxonomy lookup, _catOrder seeds Backpack to -1 so the pack leads, and
  // _catColor answers the teal the optimizer rail and the closet chips use.
  // They degrade to a raw-label pass-through when the `window.GearTaxonomy`
  // bridge has not loaded, so the widget never throws here either.

  // Packed-state lookup — mirrors GearWeightWidget's implementation. The
  // canonical source is the td_gear_checklist object ({name:true}); legacy
  // ARRAY-shaped checklists are healed to an object so renders + toggles
  // behave. This was missing from the widget, which made mount throw a
  // ReferenceError and left the side card blank (swallowed by
  // atMountGearSideWidgets' try/catch).
  function _getPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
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

  function mountGearCategoryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    // Scope to the PACKED checklist. `packedKeys` is the normalized membership
    // set (checklist ∪ ghosts), read through the same seam as the pack's own
    // rows, so the head total below always describes the same rows the number
    // beside it does — and only rows the user actually ticked.
    var candidateCount = items.length;
    var packedKeys = _packedNameSet(packed);
    items = items.filter(function (it) {
      if (!it) return false;
      return _packedKeyHas(packedKeys, it.name || it.item || '');
    });

    // Categorize and compute weights. The distribution is by TOTAL weight
    // (carry + worn + consumables) so the shares always sum to 100% — the
    // bar IS the percentage shown next to it (reskin: the old card showed
    // packed-progress bars next to weight-share labels — two mismatched
    // semantics that read as broken). Packed progress moved to a chip.
    //
    // Every row here is already packed, so `count` and `weight` are both the
    // packed figures: the card used to carry a `total` (the whole universe)
    // beside a `packed` that was computed and then never rendered, which is
    // how `gcd-count` could read 31 for Clothing on a 67-item closet.
    var cats = {};
    var totalWeight = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = _catOfItem(item);
      var wt = item.weight != null ? Number(item.weight) : 0;
      if (!cats[cat]) cats[cat] = { count: 0, weight: 0 };
      cats[cat].count++;
      cats[cat].weight += wt;
      totalWeight += wt;
    }

    // "Nothing packed" is no longer a WARNING state here — it is the empty
    // state. The amber wash existed to flag a full-closet dump beside an empty
    // checklist; with the closet no longer in the subject there is nothing to
    // warn about, only nothing to show. The Gear Pack's own confirm bar keeps
    // its own warn-empty, which is where "you have not packed anything yet"
    // still belongs.

    // ONE ordering rule, shared with the pack's filter bar, item groups and
    // summary list: _catOrder()'s ranks, looked up through _catKey so a
    // label-form key still resolves. Backpack is seeded to -1 (leads), the
    // canonical GearTaxonomy ORDER follows, and a legacy key that still
    // carries items (Footwear, Carry, …) keeps sorting last.
    var listOrder = _catOrder();
    var catNames = Object.keys(cats).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (listOrder[ak] != null ? listOrder[ak] : 99) - (listOrder[bk] != null ? listOrder[bk] : 99);
    });

    // Mockup anatomy: head with item-count total, multi-segment color bar
    // (each slice = that category's share of total weight), then the list
    // rows (dot / name / count / weight / pct).
    var html = '<div class="gc-card">' +
      '<div class="gc-head">' +
        '<span class="gc-title"><span class="gc-emoji">&#128202;</span>Category Distribution</span>' +
        '<span class="gc-total">' + items.length + (items.length === 1 ? ' item' : ' items') + '</span>' +
        cardToggleButtonHtml({
          ariaLabel: _tGc('widget.gearCategory.card.toggleAria', 'Collapse or expand the category distribution'),
          title: _tGc('widget.gearCategory.card.toggleTitle', 'Collapse/Expand')
        }) +
      '</div>' +
      '<div class="gc-segbar">';

    for (var si = 0; si < catNames.length; si++) {
      var sc = cats[catNames[si]];
      var spct = totalWeight > 0 ? Math.round((sc.weight / totalWeight) * 100) : 0;
      if (spct <= 0) continue;
      var scolor = _catColor(catNames[si]);
      html += '<div class="gc-seg" style="width:' + spct + '%;background:' + scolor + ';"></div>';
    }
    if (totalWeight <= 0) {
      html += '<div class="gc-seg" style="width:100%;background:rgba(255,255,255,0.08);"></div>';
    }
    html += '</div>';

    html += '<div class="gc-dist-list">';

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var sharePct = totalWeight > 0 ? Math.round((c.weight / totalWeight) * 100) : 0;
      var color = _catColor(cn);

      html += '<div class="gc-dist-item" data-gc-cat="' + _esc(cn) + '" style="--gc-c:' + color + ';">' +
        '<span class="gcd-dot" style="background:' + color + ';"></span>' +
        '<span class="gcd-name">' + _esc(_catLabel(cn)) + '</span>' +
        '<span class="gcd-count">' + c.count + '</span>' +
        '<span class="gcd-wt">' + Math.round(c.weight).toLocaleString() + 'g</span>' +
        '<span class="gcd-pct">' + sharePct + '%</span>' +
      '</div>';
    }

    if (catNames.length === 0) {
      // A closet with nothing in the checklist is not "no gear" — it names
      // what is missing (same copy as the Weight card's empty progress row).
      html += '<div class="gc-empty">' + (candidateCount > 0
        ? 'No items in your checklist yet'
        : 'No gear data') + '</div>';
    }

    html += '</div></div>';

    slotEl.innerHTML = html;

    // The head's ▾/▸ switch, wired on EVERY repaint (not once at mount): this
    // card is rebuilt from innerHTML on every gear change, so a toggle bound to
    // the previous markup is gone and a collapsed card would spring open on
    // the next tick. `wireCardToggle` re-reads the key and re-applies, so a
    // collapsed card STAYS collapsed while its numbers keep updating. Its own
    // storage key (`td_gc_category_card_expanded`), so it never shares state
    // with the Weight card's toggle on the same side stack; and a MISSING key
    // means EXPANDED, so a first-time visitor never opens onto a collapsed
    // card. `keep` spares the head itself — the title and the item total stay
    // readable while collapsed, which is the fact the row is reporting.
    try {
      wireCardToggle(slotEl, {
        card: '.gc-card',
        key: 'td_gc_category_card_expanded',
        keep: '.gc-head'
      });
    } catch (_) { /* a stub slot without a DOM never breaks the card */ }

    // Click row to scroll to category group in canvas
    var rows = slotEl.querySelectorAll('.gc-dist-item');
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].addEventListener('click', function () {
        var catName = this.getAttribute('data-gc-cat');
        if (!catName) return;
        var targetGrp = document.querySelector('.gp-group[data-gp-cat="' + catName + '"]') ||
                        document.querySelector('.gp-group[data-gp-cat^="' + catName.split(' ')[0] + '"]');
        if (targetGrp) {
          targetGrp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          targetGrp.classList.add('gp-group-highlight');
          setTimeout(function () { targetGrp.classList.remove('gp-group-highlight'); }, 1200);
        }
      });
    }
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // i18n for the toggle's two strings, the same shape as GearWeightWidget's
  // _tGw: read the EN+ES bridge dict, fall back to English. Absent the bridge
  // (early boot, tests) the English fallback renders rather than the raw key.
  function _tGc(key, fallback) {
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

  function unmountGearCategoryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof document !== 'undefined' && !document.getElementById('gc-styles')) {
    var style = document.createElement('style');
    style.id = 'gc-styles';
    style.textContent =
      // Reskin (user request): layered radial glows + hover lift + sheen
      // sweep; category rows react with a colored edge bar (their own
      // --gc-c hue), popping icon, brightening bar + glowing fill, and a
      // highlighted count chip. prefers-reduced-motion disables the motion.
      '.gc-card { background:radial-gradient(130% 100% at 85% -12%,rgba(245,158,11,0.18),transparent 55%),radial-gradient(120% 100% at -8% 112%,rgba(16,185,129,0.11),transparent 55%),linear-gradient(175deg,rgba(24,32,54,0.95) 0%,rgba(18,25,45,0.92) 100%); border:1px solid rgba(255,255,255,0.12); border-radius:18px; padding:16px 18px; box-shadow:0 20px 48px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.05); border-top:3px solid var(--warning,#f59e0b); position:relative; overflow:hidden; transition:transform 0.25s ease,box-shadow 0.25s ease,border-color 0.25s ease; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gc-card::before { content:""; position:absolute; top:0; left:0; right:0; height:1px; background:linear-gradient(90deg,transparent,rgba(252,211,77,0.6),transparent); pointer-events:none; } ' +
      '.gc-card::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(115deg,transparent 32%,rgba(255,255,255,0.06) 50%,transparent 68%); transform:translateX(-110%); transition:transform 0.9s ease; } ' +
      '.gc-card:hover { transform:translateY(-2px); border-color:rgba(245,158,11,0.45); box-shadow:0 26px 60px rgba(0,0,0,0.7),0 0 32px rgba(245,158,11,0.18); } ' +
      '.gc-card:hover::after { transform:translateX(110%); } ' +
      '.gc-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gc-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Sora,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gc-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(245,158,11,0.65)); } ' +
      '.gc-total { font-family:var(--font-display,Sora,sans-serif); font-weight:900; font-size:15px; color:#fbbf24; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); padding:3px 10px; border-radius:99px; text-shadow:0 0 14px rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.2); transition:all 0.25s ease; } ' +
      '.gc-card:hover .gc-total { transform:scale(1.05); text-shadow:0 0 24px rgba(245,158,11,0.85); box-shadow:0 0 20px rgba(245,158,11,0.35); } ' +
      '.gc-segbar { display:flex; height:10px; border-radius:6px; overflow:hidden; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.06); margin-top:2px; } ' +
      '.gc-seg { height:100%; transition:width 0.4s ease,filter 0.2s ease; } ' +
      '.gc-segbar:hover .gc-seg { filter:brightness(1.2); } ' +
      '.gc-dist-list { display:flex; flex-direction:column; gap:8px; margin-top:12px; } ' +
      '.gc-dist-item { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:9px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.05); transition:background 0.2s ease,transform 0.2s ease,box-shadow 0.2s ease,border-color 0.2s ease; cursor:pointer; } ' +
      '.gc-dist-item:hover { background:rgba(255,255,255,0.07); transform:translateX(3px); border-color:var(--gc-c,#94a3b8); box-shadow:0 4px 14px rgba(0,0,0,0.3); } ' +
      '.gcd-dot { width:8px; height:8px; border-radius:2px; flex-shrink:0; box-shadow:0 0 6px var(--gc-c,#94a3b8); } ' +
      '.gcd-name { flex:1; min-width:0; font-size:11.5px; font-weight:700; color:var(--text-primary,#f8fafc); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } ' +
      '.gcd-count { flex-shrink:0; font-size:9.5px; font-family:ui-monospace,monospace; background:rgba(255,255,255,0.08); padding:1px 6px; border-radius:4px; color:var(--text-muted,#64748b); } ' +
      '.gcd-wt { flex-shrink:0; font-family:ui-monospace,monospace; font-size:11.5px; font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.gcd-pct { flex-shrink:0; font-family:ui-monospace,monospace; font-size:10px; color:var(--text-muted,#64748b); width:34px; text-align:right; } ' +
      '.gc-empty { text-align:center; font-size:10.5px; color:var(--text-tertiary,#64748b); padding:14px; border:1px dashed rgba(255,255,255,0.08); border-radius:12px; margin-top:12px; } ' +
      '.gc-dist-item.gc-row-highlight { background:rgba(6,182,212,0.24) !important; border:1px solid rgba(6,182,212,0.65) !important; box-shadow:0 0 20px rgba(6,182,212,0.5) !important; transform:translateX(4px); animation:catPulse 1.6s ease-in-out infinite; } ' +
      '.gp-group.gp-group-highlight { outline:2px solid var(--accent,#06b6d4); box-shadow:0 0 24px rgba(6,182,212,0.3); border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.06); animation:groupGlow 1.2s ease-in-out infinite; } ' +
      '@keyframes catPulse { 0%,100% { box-shadow:0 0 14px rgba(6,182,212,0.2); } 50% { box-shadow:0 0 28px rgba(6,182,212,0.45); } } ' +
      '@keyframes groupGlow { 0%,100% { box-shadow:0 0 18px rgba(6,182,212,0.25), inset 0 0 0 1px rgba(6,182,212,0.3); } 50% { box-shadow:0 0 36px rgba(6,182,212,0.55), inset 0 0 0 1px rgba(6,182,212,0.55); } } ' +
      '@media (prefers-reduced-motion:reduce){.gc-card,.gc-card::after,.gc-dist-item,.gcd-dot,.gcd-name,.gcd-count,.gcd-wt,.gcd-pct,.gc-total{transition:none!important}.gc-card::after{transform:none}.gc-dist-item.gc-row-highlight,.gp-group.gp-group-highlight{animation:none!important}} ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearCategoryWidget = mountGearCategoryWidget;
    window.unmountGearCategoryWidget = unmountGearCategoryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCategory', {
        mount: mountGearCategoryWidget,
        unmount: unmountGearCategoryWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearCategoryWidget, unmountGearCategoryWidget };
