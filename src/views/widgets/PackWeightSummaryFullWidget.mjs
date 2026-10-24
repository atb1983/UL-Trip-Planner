/**
 * PackWeightSummaryFullWidget.mjs — inspector Pack Weight panel.
 * =============================================================
 *
 * Full inspector version of PackWeightSummaryWidget. Shows detailed
 * pack weight breakdown with carry/worn/consumable split, UL target
 * comparison, and optimization tip.
 *
 * User request (2026-08): skin redo — the old flat `at-insp-rows` list is
 * replaced with the current Full-widget design language (gradient hero
 * card, color-coded stat rows with dots, UL-target scale bar, token-based
 * tip chip). All data-bind keys + mount/unmount API are unchanged, so the
 * AT inspector template and atMountPackWeightFull keep working verbatim.
 *
 * Mount: window.mountPackWeightSummaryFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  // The ghost-row builder is Core's, not a literal below. This file is loaded as
  // a MODULE (`import '/js/widgets/PackWeightSummaryFullWidget.mjs'` in
  // index-shell.html), so it can import like every other widget — it simply had
  // no reason to until its private copy of the ghost row began disagreeing with
  // the owner about `weightType`, and a placeholder packed as worn or consumable
  // was counted as carry in these very stats.
  import { _ghostRow, _rowCountsAs, gearPackPackedExtraRows, gearPackStorageKey } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  var CSS = ''
    + '.pwf{display:flex;flex-direction:column;gap:12px;padding:2px 0 16px;color:var(--text-primary,#f8fafc);font-family:Inter,system-ui,sans-serif;}'
    // ── Hero card — total weight + UL-target status ──
    + '.pwf-hero{position:relative;overflow:hidden;border:1px solid rgba(16,185,129,.25);border-radius:16px;background:radial-gradient(circle at 88% 0%,rgba(16,185,129,.18),transparent 46%),linear-gradient(145deg,rgba(6,95,70,.16),rgba(255,255,255,.025));padding:14px;box-shadow:0 10px 26px rgba(0,0,0,.16);}'
    + '.pwf-hero.is-over{border-color:rgba(245,158,11,.3);background:radial-gradient(circle at 88% 0%,rgba(245,158,11,.18),transparent 46%),linear-gradient(145deg,rgba(120,53,15,.16),rgba(255,255,255,.025));}'
    + '.pwf-hero-head{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;}'
    + '.pwf-hero-kicker{color:#6ee7b7;font-size:9px;font-weight:850;letter-spacing:1px;text-transform:uppercase;}'
    + '.pwf-hero.is-over .pwf-hero-kicker{color:#fcd34d;}'
    + '.pwf-hero-context{margin-top:4px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.35;}'
    + '.pwf-total{text-align:right;}'
    + '.pwf-total-value{font:900 30px/.9 Sora,Inter,sans-serif;color:#d1fae5;letter-spacing:-1px;font-variant-numeric:tabular-nums;}'
    + '.pwf-hero.is-over .pwf-total-value{color:#fde68a;}'
    + '.pwf-total-unit{margin-top:4px;color:#6ee7b7;font-size:9px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;}'
    + '.pwf-hero.is-over .pwf-total-unit{color:#fcd34d;}'
    // ── UL-target scale bar ──
    + '.pwf-scale{height:8px;margin:12px 0 4px;border-radius:99px;background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.07);overflow:hidden;}'
    + '.pwf-scale-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,#34d399,#10b981 78%,#f59e0b 78%,#fbbf24);box-shadow:0 0 14px rgba(16,185,129,.3);}'
    + '.pwf-scale-labels{display:flex;justify-content:space-between;font-size:7px;font-weight:800;letter-spacing:.3px;color:var(--text-tertiary,#64748b);}'
    + '.pwf-scale-labels .ok{color:#34d399;}.pwf-scale-labels .warn{color:#fbbf24;}'
    // ── Breakdown stat grid ──
    + '.pwf-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;}'
    + '.pwf-stat{display:flex;align-items:center;gap:9px;min-width:0;padding:9px 10px;border:1px solid rgba(255,255,255,.07);border-radius:11px;background:linear-gradient(145deg,rgba(255,255,255,.045),rgba(255,255,255,.015));}'
    + '.pwf-stat-dot{width:9px;height:9px;border-radius:99px;flex-shrink:0;}'
    + '.pwf-stat-dot.carry{background:var(--accent,#06b6d4);box-shadow:0 0 8px rgba(6,182,212,.45);}'
    + '.pwf-stat-dot.worn{background:var(--text-tertiary,#64748b);}'
    + '.pwf-stat-dot.cons{background:var(--warning,#f59e0b);box-shadow:0 0 8px rgba(245,158,11,.4);}'
    + '.pwf-stat-dot.base{background:var(--success,#10b981);box-shadow:0 0 8px rgba(16,185,129,.45);}'
    + '.pwf-stat-copy{min-width:0;flex:1;}'
    + '.pwf-stat-label{color:var(--text-secondary,#94a3b8);font-size:9px;font-weight:750;line-height:1.2;}'
    + '.pwf-stat-sub{display:block;margin-top:1px;color:var(--text-tertiary,#64748b);font-size:8px;}'
    + '.pwf-stat-value{font:850 14px/1 Sora,Inter,sans-serif;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;white-space:nowrap;}'
    + '.pwf-stat-value.base{color:var(--success,#10b981);font-size:15px;}'
    + '.pwf-stat-value.over{color:var(--warning,#f59e0b);}'
    + '.pwf-stat-value.under{color:var(--success,#10b981);}'
    // ── UL target row ──
    + '.pwf-target{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border:1px solid rgba(255,255,255,.06);border-radius:11px;background:rgba(255,255,255,.02);}'
    + '.pwf-target-label{display:flex;align-items:center;gap:7px;color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:750;}'
    + '.pwf-target-value{font:850 13px Sora,Inter,sans-serif;font-variant-numeric:tabular-nums;}'
    // ── Tip chip ──
    + '.pwf-tip{display:none;align-items:flex-start;gap:8px;padding:9px 10px;border-radius:11px;background:rgba(6,182,212,.07);border:1px solid rgba(6,182,212,.18);font-size:10px;line-height:1.45;color:var(--text-secondary,#94a3b8);}'
    + '.pwf-tip.is-warn{background:rgba(245,158,11,.08);border-color:rgba(245,158,11,.22);color:#fde68a;}'
    + '.pwf-tip-ico{font-size:13px;line-height:1.3;flex-shrink:0;}'
    + '.pwf-empty{padding:12px;border:1px dashed rgba(255,255,255,.12);border-radius:11px;color:var(--text-secondary,#94a3b8);font-size:10px;line-height:1.45;}'
    + '@media (max-width:390px){.pwf-grid{grid-template-columns:1fr;}.pwf-hero-head{align-items:flex-start;flex-direction:column;}.pwf-total{text-align:left;}}'
    + '@media (prefers-reduced-motion:reduce){.pwf-scale-fill{transition:none!important}}';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="packWeight" id="at-insp-pack-weight" role="region" aria-labelledby="at-insp-pack-weight-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">&#9878;</span>' +
        '<span class="at-insp-panel-title" id="at-insp-pack-weight-title">Pack Weight</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-pack-weight-badge">--</span>' +
      '</div>' +
      '<style>' + CSS + '</style>' +
      '<div class="pwf">' +
        '<div class="pwf-hero" data-bind="at-insp-pack-hero">' +
          '<div class="pwf-hero-head">' +
            '<div>' +
              // The kicker is replaced on mount by the UL verdict, but its
              // static text must not name a quantity this card does not measure
              // (it reads TOTAL packed weight, and the target beside it is the
              // 5.0 kg total — the 4.5 kg base target is the Gear Weight card's).
              '<div class="pwf-hero-kicker" data-bind="at-insp-pack-weight-sub">Total packed</div>' +
              // "UL total target": this card compares TOTAL packed weight
              // (carry + worn + consumables) against UL_TARGET_GRAMS (5.0 kg).
              // The Gear Weight side card's "UL target" is the 4.5 kg BASE
              // pack target — deliberately a different quantity, so each
              // surface names the one it measures (audit O2).
              '<div class="pwf-hero-context">UL total target 5.0 kg</div>' +
            '</div>' +
            '<div class="pwf-total">' +
              '<div class="pwf-total-value" data-bind="at-insp-pack-weight-total">--</div>' +
              '<div class="pwf-total-unit" data-bind="at-insp-pack-total-unit">BASE</div>' +
            '</div>' +
          '</div>' +
          '<div class="pwf-scale"><div class="pwf-scale-fill" data-bind="at-insp-pack-scale" style="width:0%;"></div></div>' +
          '<div class="pwf-scale-labels"><span>0</span><span class="ok">5 kg</span><span class="warn">6.5</span><span>8+ kg</span></div>' +
        '</div>' +
        '<div class="pwf-grid">' +
          '<div class="pwf-stat"><span class="pwf-stat-dot carry" aria-hidden="true"></span><span class="pwf-stat-copy"><span class="pwf-stat-label">Carry</span><span class="pwf-stat-sub">in the pack</span></span><span class="pwf-stat-value" data-bind="at-insp-pack-carry">--</span></div>' +
          '<div class="pwf-stat"><span class="pwf-stat-dot worn" aria-hidden="true"></span><span class="pwf-stat-copy"><span class="pwf-stat-label">Worn</span><span class="pwf-stat-sub">on your body</span></span><span class="pwf-stat-value" data-bind="at-insp-pack-worn">--</span></div>' +
          '<div class="pwf-stat"><span class="pwf-stat-dot cons" aria-hidden="true"></span><span class="pwf-stat-copy"><span class="pwf-stat-label">Consumables</span><span class="pwf-stat-sub">food · water · fuel</span></span><span class="pwf-stat-value" data-bind="at-insp-pack-cons">--</span></div>' +
          '<div class="pwf-stat"><span class="pwf-stat-dot base" aria-hidden="true"></span><span class="pwf-stat-copy"><span class="pwf-stat-label">Total packed</span><span class="pwf-stat-sub">carry + worn + consumables</span></span><span class="pwf-stat-value base" data-bind="at-insp-pack-base">--</span></div>' +
        '</div>' +
        '<div class="pwf-target">' +
          '<span class="pwf-target-label"><span aria-hidden="true">🎯</span> UL total target</span>' +
          '<span class="pwf-target-value" data-bind="at-insp-pack-target">5.0 kg</span>' +
        '</div>' +
        '<div class="pwf-tip" data-bind="at-insp-pack-tip">' +
          '<span class="pwf-tip-ico" aria-hidden="true">💡</span>' +
          '<span data-bind="at-insp-pack-tip-text"></span>' +
        '</div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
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

  // Canonical item set, mirroring GearWeightWidget's _getItems() (the weight
  // card this panel sits beside in the Active Trip inspector): the planned
  // trip list ∪ the OWNED CLOSET ∪ ghost-packed rows, deduped by name.
  // Reading lastApiResult.totalList ALONE reported an EMPTY pack (0.0 kg on
  // every stat) whenever a plan wasn't in memory — which is exactly the
  // Active Trip, where a fresh trip nulls the plan cache while the adjacent
  // weight card happily shows the closet's numbers.
  function _normName(n) {
    return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function _getItems() {
    var items = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        items = window.lastApiResult.totalList.slice();
      }
    } catch (_) { items = []; }
    var closet = [];
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length) closet = all.slice();
      }
    } catch (_) {}
    if (!closet.length) {
      try {
        var rawCloset = window.localStorage &&
          (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (rawCloset) {
          var parsedCloset = JSON.parse(rawCloset);
          if (Array.isArray(parsedCloset)) closet = parsedCloset;
        }
      } catch (_) {}
    }
    var seen = {};
    for (var i = 0; i < items.length; i++) {
      var key = _normName(items[i] && (items[i].name || items[i].item));
      if (key) seen[key] = 1;
    }
    for (var ci = 0; ci < closet.length; ci++) {
      var co = closet[ci] || {};
      var cn = co.name || co.item || (typeof co === 'string' ? co : '');
      var nKey = _normName(cn);
      if (!nKey || seen[nKey]) continue;
      seen[nKey] = 1;
      items.push(typeof co === 'string' ? { name: co, item: co } : co);
    }
    // Ghost-packed NOT-IN-CLOSET rows (td_gear_packed_missing) — injected the
    // same way the pack and weight surfaces do, so a ghost-only pack still
    // has a weight breakdown.
    try {
      var rawGhost = window.localStorage && window.localStorage.getItem(gearPackStorageKey('td_gear_packed_missing'));
      if (rawGhost) {
        var ghosts = JSON.parse(rawGhost) || {};
        for (var gk in ghosts) {
          if (!Object.prototype.hasOwnProperty.call(ghosts, gk) || !ghosts[gk]) continue;
          var gKey = _normName(gk);
          if (!gKey || seen[gKey]) continue;
          seen[gKey] = 1;
          var gd = ghosts[gk];
          // The row is built by Core's `_ghostRow`, not here. This surface's private
          // literal was one of four the owner replaced, and it omitted
          // `weightType` — the exact field `computePackWeightSummary` splits this
          // list on, so a placeholder the user packed as worn or consumable was
          // counted as CARRY in these very stats (user report).
          items.push(_ghostRow(gk, gd));
        }
      }
    } catch (_) {}
    // The PACKED rows among the published extras (the plan-derived Water
    // Carry / Food Rations / Electrolyte Tabs): they have no ghost to carry
    // them — Pack All deliberately never ghosts them — so without this pass
    // their grams were missing from these stats while the progress pair beside
    // them counted the rows (same report as the Weight Breakdown card). Ghosts
    // above claim their gap-fill twins first, so nothing counts twice.
    try {
      var extraRows = gearPackPackedExtraRows(items);
      for (var xi = 0; xi < extraRows.length; xi++) items.push(extraRows[xi]);
    } catch (_) {}
    return items;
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

  function mountPackWeightSummaryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var items = _getItems();
    var packed = _getPacked();

    // The canonical summary lives in the GearLogicCore service, which the
    // shell's module block loads before any widget mounts (index-shell.html).
    // The inline copy that used to stand in for it was a SECOND implementation
    // of the counting rule — raw packed-name lookup, hardcoded 5000 g target —
    // so an item packed under an emoji/case twin read as unpacked here while
    // the checklist row showed ticked (audit O4).
    // `resolveCountsAs` = the pack's one classifier, injected (the services
    // layer must not read `td_gear_worn_state` — GearPackCore owns it). Without
    // it this summary buckets on the item's own fields alone, so a worn garment
    // that states no `weightType` — a Clothing `Static` layer, a base layer,
    // socks — is counted as CARRY and inflates the pack total this card
    // reports. Same numbers as the Gear Pack advisory and the Gear Weight card.
    var _summary = window.GearLogicCore.computePackWeightSummary(items, packed, {
      resolveCountsAs: _rowCountsAs
    });
    var carryWt = _summary.carryWt, wornWt = _summary.wornWt, consWt = _summary.consWt;
    var baseWt = _summary.totalWt;
    var over = _summary.over > 0;
    var delta = _summary.delta;
    var pct = _summary.pct;

    setBind(slotEl, 'at-insp-pack-weight-total', _fmtKg(baseWt));
    setBind(slotEl, 'at-insp-pack-weight-badge', _fmtKg(baseWt));
    // The verdict inherits the row's quantity (total packed weight) — see the
    // UL total target row rendered above (audit O2).
    setBind(slotEl, 'at-insp-pack-weight-sub', over ? 'Over UL target' : 'Under UL target');
    setBind(slotEl, 'at-insp-pack-total-unit', over ? 'OVER · ' + (delta > 0 ? '+' : '') + _fmtKg(Math.abs(delta)) : 'UNDER · ' + _fmtKg(Math.abs(delta)));
    setBind(slotEl, 'at-insp-pack-carry', _fmtKg(carryWt));
    setBind(slotEl, 'at-insp-pack-worn', _fmtKg(wornWt));
    setBind(slotEl, 'at-insp-pack-cons', _fmtKg(consWt));
    setBind(slotEl, 'at-insp-pack-base', _fmtKg(baseWt));
    // Read from the GearLogicCore service so the target number has one home
    // (audit O2). This card compares TOTAL packed weight; the Gear Weight side
    // card compares the 4.5 kg BASE pack target — different quantities.
    setBind(slotEl, 'at-insp-pack-target', (window.GearLogicCore.UL_TARGET_GRAMS / 1000).toFixed(1) + ' kg');

    // Scale fill: 100% = target; clamp the bar so a heavy pack still shows
    // a readable fill (the red tail of the track communicates the overage).
    var scaleEl = slotEl.querySelector('[data-bind="at-insp-pack-scale"]');
    if (scaleEl) scaleEl.style.width = Math.min(100, pct) + '%';

    // Hero card tone follows over/under.
    var heroEl = slotEl.querySelector('[data-bind="at-insp-pack-hero"]');
    if (heroEl) heroEl.classList.toggle('is-over', over);

    var tipEl = slotEl.querySelector('[data-bind="at-insp-pack-tip"]');
    var tipTextEl = slotEl.querySelector('[data-bind="at-insp-pack-tip-text"]');
    if (tipEl && tipTextEl) {
      if (over && carryWt > 0) {
        tipEl.style.display = 'flex';
        tipEl.classList.add('is-warn');
        tipTextEl.textContent = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.packWeight.overTarget') || 'Over UL target. Review your carry items — every gram counts on long approaches.' : 'Over UL target. Review your carry items — every gram counts on long approaches.';
      } else if (over) {
        tipEl.style.display = 'flex';
        tipEl.classList.add('is-warn');
        tipTextEl.textContent = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.packWeight.overTargetDetail') || 'Over UL target. Trim consumables or drop non-essentials to reduce weight.' : 'Over UL target. Trim consumables or drop non-essentials to reduce weight.';
      } else if (baseWt > 0) {
        tipEl.style.display = 'flex';
        tipTextEl.textContent = (typeof window !== 'undefined' && typeof window.globalT === 'function') ? window.globalT('widget.packWeight.underTarget') || 'Under UL target — great pack discipline. Every gram you save is energy for the trail.' : 'Under UL target — great pack discipline. Every gram you save is energy for the trail.';
      }
    }
  }

  function unmountPackWeightSummaryFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.PackWeightSummaryFullTemplate = TEMPLATE;
    window.mountPackWeightSummaryFull = mountPackWeightSummaryFull;
    window.unmountPackWeightSummaryFull = unmountPackWeightSummaryFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PackWeightSummaryFull', {
        mount: mountPackWeightSummaryFull,
        unmount: unmountPackWeightSummaryFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountPackWeightSummaryFull, unmountPackWeightSummaryFull };
