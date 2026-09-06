/**
 * GearWeightFullWidget.mjs — inspector full version of the Gear Weight widget.
 * =============================================================================
 *
 * Full inspector panel for the pack weight breakdown (GearWeightWidget).
 * In addition to the base card's totals it renders a per-item weight
 * breakdown list (packed items with name, type and weight, heaviest first)
 * so users can see exactly what is driving their pack weight.
 *
 * Data: window.lastApiResult.totalList + packed state
 *   (td_gear_checklist → getPackedItems → packedItems), same cascade as the
 *   base widget and PackWeightSummaryFullWidget.
 *
 * Mount: window.mountGearWeightFull(slotEl, props)
 * NO `import`/`export` — GAS include-pipeline gotcha.
 */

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

  // ── Mount ────────────────────────────────────────────────────────────

  function mountGearWeightFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var items = _getItems();
    var packed = _getPacked();

    var _summary = (window.GearLogicCore && typeof window.GearLogicCore.computePackWeightSummary === 'function')
      ? window.GearLogicCore.computePackWeightSummary(items, packed)
      : (function () {
          var cW = 0, wW = 0, cS = 0, pc = 0;
          for (var i = 0; i < items.length; i++) {
            var item = items[i]; if (!item) continue;
            var name = item.name || item.item || ''; if (!name) continue;
            if (packed[name] !== true) continue;
            var wt = item.weight != null ? Number(item.weight) : 0;
            var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();
            if (wtType === '1') wtType = 'worn'; else if (wtType === '2') wtType = 'consumable';
            else if (!wtType && item.isWorn === true) wtType = 'worn';
            else if (!wtType && item.isConsumable === true) wtType = 'consumable';
            if (wtType === 'worn') wW += wt; else if (wtType === 'consumable') cS += wt; else cW += wt;
            pc++;
          }
          var t = cW + wW + cS, d = t - 5000;
          return { carryWt: cW, wornWt: wW, consWt: cS, totalWt: t, packedCount: pc, totalCount: items.length, over: Math.max(0, d), delta: d, pct: Math.min(150, Math.round((t / 5000) * 100)) };
        })();
    var carryWt = _summary.carryWt, wornWt = _summary.wornWt, consWt = _summary.consWt;
    var baseWt = _summary.totalWt;
    var over = _summary.over > 0;
    var delta = _summary.delta;
    var pct = _summary.pct;

    var detail = [];
    for (var di = 0; di < items.length; di++) {
      var dItem = items[di];
      if (!dItem) continue;
      var dName = dItem.name || dItem.item || '';
      if (!dName) continue;
      if (packed[dName] !== true) continue;
      var dWt = dItem.weight != null ? Number(dItem.weight) : 0;
      var dWtType = (dItem.weightType || dItem.markedAsWeightType || '').toString().toLowerCase();
      if (dWtType === '1') dWtType = 'worn'; else if (dWtType === '2') dWtType = 'consumable';
      else if (!dWtType && dItem.isWorn === true) dWtType = 'worn';
      else if (!dWtType && dItem.isConsumable === true) dWtType = 'consumable';
      detail.push({ name: dName, wt: dWt, type: dWtType === 'worn' ? 'worn' : dWtType === 'consumable' ? 'cons' : 'carry', category: dItem.category || '' });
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
          '<div class="at-insp-wt-total">' + _fmtKg(baseWt) + '</div>' +
          '<div class="at-insp-wt-sub" data-i18n="' + (over ? 'widget.gearWeightFull.overTarget' : 'widget.gearWeightFull.underTarget') + '">' + (over ? 'Over UL target' : 'Under UL target') + '</div>' +
        '</div>' +

        '<div class="at-insp-rows">' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.carry">Carry</span><span class="v">' + _fmtKg(carryWt) + '</span></div>' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.worn">Worn</span><span class="v">' + _fmtKg(wornWt) + '</span></div>' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.consumables">Consumables</span><span class="v">' + _fmtKg(consWt) + '</span></div>' +
          '<div class="at-insp-row"><span class="k" data-i18n="widget.gearWeightFull.ulTarget">UL target</span><span class="v">5.0 kg</span></div>' +
          '<div class="at-insp-row" style="border-top:1px solid rgba(255,255,255,0.08);margin-top:2px;padding-top:6px;"><span class="k" data-i18n="widget.gearWeightFull.delta">Delta</span><span class="v" style="color:' + (over ? 'var(--warning,#f59e0b)' : 'var(--success,#10b981)') + ';font-weight:850;">' + (over ? '+' : '−') + _fmtKg(Math.abs(delta)) + '</span></div>' +
        '</div>' +

        '<div class="at-insp-wt-scale"><div class="at-insp-wt-scale-fill" style="width:' + pct + '%;background:' + scaleGrad + ';"></div></div>' +
        '<div class="at-insp-wt-labels"><span>0</span><span style="color:var(--success,#10b981);">5</span><span style="color:var(--warning,#f59e0b);">6.5</span><span style="color:var(--critical,#ef4444);">8+ kg</span></div>' +

        tipHtml +

        '<div class="at-insp-wt-section-title"><span data-i18n="widget.gearWeightFull.perItem">Per-item breakdown</span> <span class="at-insp-wt-count">' + detail.length + ' <span data-i18n="widget.gearWeightFull.packed">packed</span></span></div>' +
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
