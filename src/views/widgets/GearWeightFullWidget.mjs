/**
 * GearWeightFullWidget.mjs — inspector full version of the Gear Weight widget.
 * =============================================================================
 *
 * Full inspector panel for the pack weight breakdown (GearWeightWidget).
 * In addition to the base card's totals it renders a per-item weight
 * breakdown list (packed items with name, type and weight, heaviest first)
 * so users can see exactly what is driving their pack weight.
 *
 * Data: the CANONICAL pack list (GearPackCore._getGearItems — planned ∪ owned
 *   closet) + the canonical packed lookup and the one checklist pair, exactly
 *   as the base card and PackWeightSummaryFullWidget resolve them.
 *
 * Mount: window.mountGearWeightFull(slotEl, props)
 */

// Canonical pack list + the canonical packed index + the ONE checklist pair.
// The per-item list is this panel's rows, so which items are on it and which
// of them are packed must be the same rules the card beside it uses (audit O4:
// a packed name that differs from the checklist key by emoji/case read as
// unpacked here while the checklist row showed ticked).
import { _getGearItems, _packedKeySet, _packedKeyHas, _rowCountsAs, gearPackChecklistProgress, gearPackPackedExtraRows, gearPackStorageKey, gearPackPlanMirrorRows } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  // ── i18n helpers (mirrors SupportFull/SupportWidget) ─────────────────

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  // ── Helpers (mirrors sibling full widgets) ───────────────────────────

  // Unit sits directly against the amount (user request): '61g', '1.5kg'.
  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + 'kg';
  }

  function _fmtG(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + 'kg';
    return Math.round(g) + 'g';
  }

  // The CANONICAL pack list — planned ∪ owned closet, deduped by normalized
  // name (GearPackCore._getGearItems) — the resolution the Gear Pack card and
  // the Gear Weight card use. The plan-only read this replaced returned []
  // during an Active Trip (where `window.lastApiResult` is nulled), so a fully
  // packed pack rendered the "No packed gear" empty state beside a card that
  // listed its items. Falls back to the plan-only read when GearPackCore is not
  // loaded (a stripped harness).
  function _getItems() {
    try {
      if (typeof _getGearItems === 'function') {
        var canonical = _getGearItems();
        if (Array.isArray(canonical)) {
          // The PACKED rows among the published extras (plan-derived Water
          // Carry / Food Rations / Electrolyte Tabs) — no ghost carries them,
          // so plan ∪ closet ∪ ghosts alone omitted their rows and grams here.
          try {
            var extraRows = gearPackPackedExtraRows(canonical);
            for (var xi = 0; xi < extraRows.length; xi++) canonical.push(extraRows[xi]);
          } catch (_) {}
          return canonical;
        }
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    return [];
  }

  // The stated completion pair: GearPackCore.gearPackChecklistProgress — the
  // same read the Gear Pack card's badge, its mini preview and the Gear Weight
  // card's `Confirm gear packed (x/y)` button use. `null` when the module is not
  // loaded, so the panel can fall back to the rows it actually renders.
  function _checklistPair() {
    try {
      if (typeof gearPackChecklistProgress === 'function') {
        var pair = gearPackChecklistProgress();
        if (pair && pair.total !== undefined && pair.total !== null) {
          return {
            packed: Math.max(0, Number(pair.packed) || 0),
            total: Math.max(0, Number(pair.total) || 0)
          };
        }
      }
    } catch (_) {}
    return null;
  }

  function _getPacked() {
    try {
      // The surface's own checklist — Core's key rule (dashboard = simulator).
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

  // ── Mount ────────────────────────────────────────────────────────────

  function mountGearWeightFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var items = _getItems();
    var packed = _getPacked();

    // The canonical summary lives in the GearLogicCore service, which the
    // shell's module block loads before any widget mounts (index-shell.html).
    // The inline copy that used to stand in for it was a SECOND implementation
    // of the counting rule — raw packed-name lookup, hardcoded 5000 g target —
    // so an item packed under an emoji/case twin read as unpacked here while
    // the checklist row showed ticked (audit O4).
    //
    // `resolveCountsAs` is the pack's classifier, INJECTED rather than defaulted
    // inside the service: GearLogicCore is the services layer, is loaded before
    // any widget, and must not read `td_gear_worn_state` (GearPackCore owns that
    // key — `audit:gear-storage-ownership`). Same resolver, same card, same
    // answer as the detail list below and as the Gear Pack's own advisory.
    var _summary = window.GearLogicCore.computePackWeightSummary(items, packed, {
      resolveCountsAs: _rowCountsAs
    });
    var carryWt = _summary.carryWt, wornWt = _summary.wornWt, consWt = _summary.consWt;
    var baseWt = _summary.totalWt;
    // THE PLAN'S FOOD AND WATER COUNT HERE TOO (user instruction 2026-12-12:
    // "this is consumable stuff make sure we take into account for this"). They
    // are read from the trip, not stored as checklist rows, so the summary never
    // sees them — this view would have shown a lighter pack than the trip
    // carries. They join the consumable segment and its total.
    try {
      var planRows = gearPackPlanMirrorRows() || [];
      for (var pri = 0; pri < planRows.length; pri++) {
        var planG = Math.max(0, Math.round(Number(planRows[pri] && planRows[pri].grams) || 0));
        consWt += planG;
        baseWt += planG;
      }
    } catch (_) { /* no plan stated → no extra grams */ }
    var over = _summary.over > 0;
    var delta = _summary.delta;
    var pct = _summary.pct;

    var detail = [];
    // Packed state is asked through the canonical normalized index, never a
    // raw key lookup (audit O4).
    var packedKeys = _packedKeySet(packed);
    for (var di = 0; di < items.length; di++) {
      var dItem = items[di];
      if (!dItem) continue;
      var dName = dItem.name || dItem.item || '';
      if (!dName) continue;
      if (!_packedKeyHas(packedKeys, dName)) continue;
      var dWt = dItem.weight != null ? Number(dItem.weight) : 0;
      // The pack's classifier, like the summary this card just computed with it
      // (line 173 injects the same resolver). This loop used to normalise the
      // three item fields itself — a fifth copy — so a worn garment with no
      // `weightType` and no stored choice was labelled "Carry" in the detail
      // list of a card whose summary row above said "Worn" for the same item.
      var dCountsAs = _rowCountsAs(dName, dItem);
      detail.push({ name: dName, wt: dWt, type: dCountsAs === 'worn' ? 'worn' : dCountsAs === 'consumable' ? 'cons' : 'carry', category: dItem.category || '' });
    }

    detail.sort(function (a, b) { return b.wt - a.wt; });
    var detailHtml = '';
    if (detail.length === 0) {
      detailHtml = '<div class="at-insp-gear-empty" data-i18n="widget.gearWeightFull.empty">No packed gear — open Gear Pack and check items to see weight.</div>';
    } else {
      for (var d = 0; d < detail.length; d++) {
        var it = detail[d];
        var typeLabel = it.type === 'worn' ? 'Worn' : it.type === 'cons' ? 'Consumable' : 'Carry';
        var typeKey = it.type === 'worn' ? 'widget.gearWeightFull.typeWorn' : it.type === 'cons' ? 'widget.gearWeightFull.typeConsumable' : 'widget.gearWeightFull.typeCarry';
        detailHtml +=
          '<div class="at-insp-wt-item">' +
            '<span class="at-insp-wt-dot at-insp-wt-dot-' + it.type + '" aria-hidden="true"></span>' +
            '<span class="at-insp-wt-name">' + String(it.name).replace(/[<>&"]/g, '') + '</span>' +
            '<span class="at-insp-wt-type" data-i18n="' + typeKey + '">' + typeLabel + '</span>' +
            '<span class="at-insp-wt-val">' + _fmtG(it.wt) + '</span>' +
          '</div>';
      }
    }

    var scaleGrad = pct <= 78
      ? 'linear-gradient(90deg,var(--success,#10b981) 0%,var(--success,#10b981) ' + pct + '%,var(--warning,#f59e0b) ' + pct + '%,var(--warning,#f59e0b) ' + (pct + 14) + '%,var(--critical,#ef4444) 100%)'
      : 'linear-gradient(90deg,var(--success,#10b981) 0%,var(--warning,#f59e0b) 78%,var(--critical,#ef4444) 100%)';

    var tipHtml = '';
    if (over && carryWt > 0) {
      tipHtml =
        '<div class="at-insp-wt-tip">' +
          '<span aria-hidden="true">💡</span>' +
          '<span><strong data-i18n="widget.gearWeightFull.tipTitle">Over UL target.</strong> <span data-i18n="widget.gearWeightFull.tipBody">Review your carry items — every gram counts on long approaches.</span></span>' +
        '</div>';
    }

    var html =
      '<div class="at-insp-panel" data-panel-name="gearWeight" id="at-insp-gear-weight" role="region" aria-labelledby="at-insp-gear-weight-title">' +
        '<div class="at-insp-panel-head">' +
          '<span class="at-insp-panel-icon" aria-hidden="true">⚖️</span>' +
          '<span class="at-insp-panel-title" id="at-insp-gear-weight-title" data-i18n="widget.title.gearWeight">Gear Weight</span>' +
          '<span class="at-insp-panel-badge" data-bind="at-insp-gear-weight-badge">' + _fmtKg(baseWt) + '</span>' +
        '</div>' +

        '<div class="at-insp-wt-hero">' +
          // The hero states WHICH weight it is: this figure is the summary's
          // `totalWt` (carry + worn + consumables), and the row below compares
          // it against the 5.0 kg TOTAL target. Unlabelled, it read as the
          // 4.5 kg base-pack figure the Gear Weight side card shows — two
          // heroes for one pack, naming different quantities.
          '<div class="at-insp-wt-sub" data-i18n="widget.gearWeightFull.totalPacked">Total packed</div>' +
          '<div class="at-insp-wt-total">' + _fmtKg(baseWt) + '</div>' +
          '<div class="at-insp-wt-sub" data-i18n="' + (over ? 'widget.gearWeightFull.overTarget' : 'widget.gearWeightFull.underTarget') + '">' + (over ? 'Over UL target' : 'Under UL target') + '</div>' +
        '</div>' +

        '<div class="at-insp-rows">' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.carry">Carry</span><span class="v">' + _fmtKg(carryWt) + '</span></div>' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.worn">Worn</span><span class="v">' + _fmtKg(wornWt) + '</span></div>' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.consumables">Consumables</span><span class="v">' + _fmtKg(consWt) + '</span></div>' +
          // "total" + the service constant: this row compares TOTAL packed
          // weight against UL_TARGET_GRAMS. The Gear Weight side card's "UL
          // target" is the 4.5 kg BASE pack target (audit O2).
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.ulTarget">UL total target</span><span class="v">' + (window.GearLogicCore.UL_TARGET_GRAMS / 1000).toFixed(1) + ' kg</span></div>' +
          '<div class="at-insp-row" style="border-top:1px solid rgba(255,255,255,0.08);margin-top:2px;padding-top:6px;"><span class="k" data-i18n="widget.gearWeightFull.delta">Delta</span><span class="v" style="color:' + (over ? 'var(--warning,#f59e0b)' : 'var(--success,#10b981)') + ';font-weight:850;">' + (over ? '+' : '−') + _fmtKg(Math.abs(delta)) + '</span></div>' +
        '</div>' +

        '<div class="at-insp-wt-scale"><div class="at-insp-wt-scale-fill" style="width:' + pct + '%;background:' + scaleGrad + ';"></div></div>' +
        '<div class="at-insp-wt-labels"><span>0</span><span style="color:var(--success,#10b981);">5</span><span style="color:var(--warning,#f59e0b);">6.5</span><span style="color:var(--critical,#ef4444);">8+ kg</span></div>' +

        tipHtml +

        // The count is the CHECKLIST pair's packed side (the one seam), not
        // this list's length: with the canonical list the two agree, and when
        // they cannot (a checklist entry with no list row) the seam is the
        // number every other gear surface is stating.
        (function () {
          var pair = _checklistPair();
          var packedCount = pair ? pair.packed : detail.length;
          return '<div class="at-insp-wt-section-title"><span data-i18n="widget.gearWeightFull.perItem">Per-item breakdown</span> <span class="at-insp-wt-count">' + packedCount + ' <span data-i18n="widget.gearWeightFull.packed">packed</span></span></div>';
        })() +
        '<div class="at-insp-wt-list">' + detailHtml + '</div>' +
      '</div>';

    slotEl.innerHTML = applyI18n(html, props.locale || detectLocale());
  }

  function unmountGearWeightFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Panel-scoped styles (namespaced at-insp-wt-*) ────────────────────
  if (typeof document !== 'undefined' && !document.getElementById('gwt-full-styles')) {
    var style = document.createElement('style');
    style.id = 'gwt-full-styles';
    style.textContent =
      '.at-insp-wt-hero { text-align:center; padding:6px 0 12px; } ' +
      '.at-insp-wt-total { font-family:Sora,sans-serif; font-weight:850; font-size:30px; color:var(--text-primary,#f8fafc); line-height:1.1; } ' +
      '.at-insp-wt-sub { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.8px; color:var(--text-tertiary,#64748b); margin-top:2px; } ' +
      '.at-insp-wt-scale { height:6px; background:rgba(255,255,255,0.04); border-radius:99px; position:relative; overflow:hidden; margin:12px 0 4px; } ' +
      '.at-insp-wt-scale-fill { position:absolute; inset:0; border-radius:99px; transition:width 0.5s ease; } ' +
      '.at-insp-wt-labels { display:flex; justify-content:space-between; font-size:8px; color:var(--text-tertiary,#64748b); font-weight:800; letter-spacing:0.3px; margin-bottom:8px; } ' +
      '.at-insp-wt-tip { margin:10px 0 6px; padding:9px 11px; border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.04); border:1px solid rgba(6,182,212,0.08); font-size:10.5px; line-height:1.5; display:flex; gap:8px; color:var(--text-secondary,#94a3b8); } ' +
      '.at-insp-wt-tip strong { color:var(--accent,#06b6d4); } ' +
      '.at-insp-wt-section-title { display:flex; align-items:center; gap:8px; font-family:Sora,sans-serif; font-weight:800; font-size:10px; letter-spacing:1px; text-transform:uppercase; color:var(--text-secondary,#94a3b8); margin:12px 0 6px; } ' +
      '.at-insp-wt-count { font-size:8.5px; font-weight:700; padding:2px 7px; border-radius:99px; background:rgba(255,255,255,0.04); color:var(--text-tertiary,#64748b); } ' +
      '.at-insp-wt-list { display:flex; flex-direction:column; gap:2px; } ' +
      '.at-insp-wt-item { display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:var(--radius-sm,8px); background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.04); font-size:11px; } ' +
      '.at-insp-wt-dot { width:7px; height:7px; border-radius:99px; flex-shrink:0; } ' +
      '.at-insp-wt-dot-carry { background:var(--accent,#06b6d4); } ' +
      '.at-insp-wt-dot-worn { background:#94a3b8; } ' +
      '.at-insp-wt-dot-cons { background:var(--warning,#f59e0b); } ' +
      '.at-insp-wt-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-primary,#f8fafc); font-weight:600; } ' +
      '.at-insp-wt-type { font-size:8.5px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-tertiary,#64748b); flex-shrink:0; } ' +
      '.at-insp-wt-val { font-family:ui-monospace,monospace; font-size:10.5px; color:var(--text-secondary,#94a3b8); flex-shrink:0; } ' +
      '.at-insp-gear-empty { text-align:center; padding:16px; font-size:11.5px; color:var(--text-tertiary,#64748b); }';
    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearWeightFull = mountGearWeightFull;
    window.unmountGearWeightFull = unmountGearWeightFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearWeightFull', { mount: mountGearWeightFull, unmount: unmountGearWeightFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearWeightFull, unmountGearWeightFull };
