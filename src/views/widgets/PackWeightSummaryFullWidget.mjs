/**
 * PackWeightSummaryFullWidget.mjs — inspector Pack Weight panel.
 * =============================================================
 *
 * Full inspector version of PackWeightSummaryWidget. Shows detailed
 * pack weight breakdown with carry/worn/consumable split, UL target
 * comparison, and optimization tip.
 *
 * Mount: window.mountPackWeightSummaryFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="packWeight" id="at-insp-pack-weight" role="region" aria-labelledby="at-insp-pack-weight-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">&#9878;</span>' +
        '<span class="at-insp-panel-title" id="at-insp-pack-weight-title">Pack Weight</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-pack-weight-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-pack-hero">' +
        '<div class="at-insp-pack-total" data-bind="at-insp-pack-weight-total">--</div>' +
        '<div class="at-insp-pack-sub" data-bind="at-insp-pack-weight-sub">Base weight</div>' +
      '</div>' +
      '<div class="at-insp-rows">' +
        '<div class="at-insp-row"><span class="k">Carry</span><span class="v" data-bind="at-insp-pack-carry">--</span></div>' +
        '<div class="at-insp-row"><span class="k">Worn</span><span class="v" data-bind="at-insp-pack-worn">--</span></div>' +
        '<div class="at-insp-row"><span class="k">Consumables</span><span class="v" data-bind="at-insp-pack-cons">--</span></div>' +
        '<div class="at-insp-row" style="border-top:1px solid rgba(255,255,255,0.08);margin-top:2px;padding-top:6px;"><span class="k">Base weight</span><span class="v" data-bind="at-insp-pack-base" style="color:var(--accent,#06b6d4);font-weight:850;">--</span></div>' +
        '<div class="at-insp-row"><span class="k">UL target</span><span class="v" data-bind="at-insp-pack-target">5.0 kg</span></div>' +
      '</div>' +
      '<div class="at-insp-pack-tip" data-bind="at-insp-pack-tip" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:rgba(6,182,212,0.04);border:1px solid rgba(6,182,212,0.08);font-size:10px;line-height:1.5;display:none;">' +
        '<span aria-hidden="true">💡</span> <span data-bind="at-insp-pack-tip-text"></span>' +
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

  function mountPackWeightSummaryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var items = _getItems();
    var packed = _getPacked();

    var carryWt = 0, wornWt = 0, consWt = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      if (packed[name] !== true) continue;
      var wt = item.weight != null ? Number(item.weight) : 0;
      var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();
      // Canonical weight-type semantics: numeric markedAsWeightType 1 = worn,
      // 2 = consumable (server normalizeSheetWeightType); isWorn/isConsumable
      // booleans are the MissionPlanner plan shape.
      if (wtType === '1') wtType = 'worn';
      else if (wtType === '2') wtType = 'consumable';
      else if (!wtType && item.isWorn === true) wtType = 'worn';
      else if (!wtType && item.isConsumable === true) wtType = 'consumable';
      if (wtType === 'worn') wornWt += wt;
      else if (wtType === 'consumable') consWt += wt;
      else carryWt += wt;
    }

    var baseWt = carryWt + wornWt + consWt;
    var targetUl = 5000;
    var over = baseWt > targetUl;
    var delta = baseWt - targetUl;

    setBind(slotEl, 'at-insp-pack-weight-total', _fmtKg(baseWt));
    setBind(slotEl, 'at-insp-pack-weight-badge', _fmtKg(baseWt));
    setBind(slotEl, 'at-insp-pack-weight-sub', over ? 'Over UL target' : 'Under UL target');
    setBind(slotEl, 'at-insp-pack-carry', _fmtKg(carryWt));
    setBind(slotEl, 'at-insp-pack-worn', _fmtKg(wornWt));
    setBind(slotEl, 'at-insp-pack-cons', _fmtKg(consWt));
    setBind(slotEl, 'at-insp-pack-base', _fmtKg(baseWt));
    setBind(slotEl, 'at-insp-pack-target', '5.0 kg');

    var tipEl = slotEl.querySelector('[data-bind="at-insp-pack-tip"]');
    var tipTextEl = slotEl.querySelector('[data-bind="at-insp-pack-tip-text"]');
    if (over && carryWt > 0 && tipEl && tipTextEl) {
      tipEl.style.display = 'block';
      tipTextEl.textContent = 'Over UL target. Review your carry items — every gram counts on long approaches.';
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
