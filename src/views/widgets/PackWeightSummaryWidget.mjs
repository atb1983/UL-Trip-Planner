/**
 * PackWeightSummaryWidget.mjs — dashboard pack weight summary.
 * =============================================================
 *
 * Quick total + breakdown without opening Gear Closet.
 * Reads from window.lastApiResult.totalList + td_gear_checklist.
 *
 * Chrome: uses the canonical window.BaseWidget.header() + container()
 * (standard .w-h / .w-title / .w-meta chrome — see BaseWidget.mjs),
 * matching ForecastWidget / HydrationTrackerWidget / SavedRoutesWidget.
 *
 * Mount: window.mountPackWeightSummaryWidget(slotEl, props)
 * ESM, not a GAS include: the shell imports it (index-shell.html:2024) and it
 * exports its mount. This header used to claim "NO `import`/`export` — GAS
 * include-pipeline gotcha", which is how this file ended up the ONLY weight
 * surface with no way to reach the pack's classifier — it could not import it,
 * because it insisted it could not import anything.
 */
'use strict';

  // The pack's ONE Counts-As classifier (worn / consumable / carry). Without it
// this summary buckets on each item's own `weightType` field alone, so a worn
// garment that states nothing — a Clothing `Static` layer, a base layer, socks —
// counts as CARRY and inflates the total this card reports.
import { _rowCountsAs, gearPackStorageKey } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  var CSS = ''
    + '.pw-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.pw-row{display:flex;align-items:center;justify-content:space-between;padding:4px 0;border-bottom:1px dashed rgba(255,255,255,0.04);font-size:11px}'
    + '.pw-row:last-of-type{border-bottom:none}'
    + '.pw-row-base{border-top:1px solid rgba(255,255,255,0.08);margin-top:2px;padding-top:6px}'
    + '.pw-lbl{display:flex;align-items:center;gap:6px;color:var(--text-secondary,#94a3b8)}'
    + '.pw-dot{width:8px;height:8px;border-radius:99px;flex-shrink:0}'
    + '.pw-dot.carry{background:var(--accent,#06b6d4)}'
    + '.pw-dot.worn{background:var(--text-tertiary,#64748b)}'
    + '.pw-dot.cons{background:var(--warning,#f59e0b)}'
    + '.pw-dot.base{background:var(--success,#10b981)}'
    + '.pw-val{font-family:Sora,sans-serif;font-weight:850;color:var(--text-primary,#f8fafc);font-size:12px;font-variant-numeric:tabular-nums}'
    + '.pw-val.base{color:var(--accent,#06b6d4);font-size:14px}'
    + '.pw-target{padding-top:6px;margin-top:4px;border-top:1px dashed rgba(255,255,255,0.06);font-size:10px;color:var(--text-tertiary,#64748b);display:flex;align-items:center;justify-content:space-between}'
    + '.pw-target .pw-val{font-size:11px}'
    + '.pw-over{color:var(--warning,#f59e0b)!important}'
    + '.pw-under{color:var(--success,#10b981)!important}'
    + '.pw-scale{height:5px;background:rgba(255,255,255,0.04);border-radius:99px;position:relative;overflow:hidden;margin:6px 0 3px}'
    + '.pw-scale-fill{position:absolute;inset:0;border-radius:99px;background:linear-gradient(90deg,var(--success,#10b981) 0%,var(--success,#10b981) 78%,var(--warning,#f59e0b) 78%,var(--warning,#f59e0b) 100%,var(--critical,#ef4444) 100%)}'
    + '.pw-labels{display:flex;justify-content:space-between;font-size:6.5px;color:var(--text-tertiary,#64748b);font-weight:800;letter-spacing:0.3px}'
    + '.pw-labels .ok{color:var(--success,#10b981)}'
    + '.pw-labels .warn{color:var(--warning,#f59e0b)}'
    + '.pw-labels .crit{color:var(--critical,#ef4444)}'
    + '.pw-empty{text-align:center;padding:8px 0;font-size:10px;color:var(--text-tertiary,#64748b)}'
    // ── Collapse preview — standard .widget-mini-preview pattern ──
    + '.pw-mini-preview{display:flex;align-items:center;gap:8px;padding:4px 2px 6px}'
    + '.pw-mp-ico{font-size:16px;line-height:1;flex-shrink:0}'
    + '.pw-mp-val{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums}'
    + '.pw-mp-lbl{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.widget-mini-preview .pw-body{display:none}'
    + '[data-widget-state="mini"] .pw-body{display:none!important}'
    + '@media (prefers-reduced-motion:reduce){.pw-scale-fill{transition:none!important}}';

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + ' kg';
  }

  function _getItems() {
    var items = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        items = window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    // The PACKED rows among the published extras (the plan-derived Water
    // Carry / Food Rations / Electrolyte Tabs): this classic GAS include
    // cannot import GearPackCore, so it reads the sanctioned window bridge
    // GearPackWidget publishes (AGENTS §8). Those rows have no ghost to carry
    // them (Pack All deliberately never ghosts them), so without this pass
    // their grams were the one packed family missing from this card's
    // Carry/Worn/Consumables split while the checklist beside them counted
    // the rows. Absent seam (stripped harness) keeps the previous behaviour.
    try {
      if (typeof window.gearPackPackedExtraRows === 'function') {
        var extraRows = window.gearPackPackedExtraRows(items) || [];
        for (var xi = 0; xi < extraRows.length; xi++) items.push(extraRows[xi]);
      }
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

  function mountPackWeightSummaryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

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

    var miniPreview = '<div class="widget-mini-preview pw-mini-preview">'
      + '<span class="pw-mp-ico" aria-hidden="true">⚖️</span>'
      + '<span class="pw-mp-val">' + _fmtKg(baseWt) + '</span>'
      // "total packed", not "base weight": this number is `totalWt` — carry +
      // worn + consumables — and the target row immediately below compares it
      // against UL_TARGET_GRAMS (5.0 kg TOTAL). The old label named a 4.5 kg
      // carry-only quantity for a number that is a kilo heavier, so a UL user
      // checking a base-weight goal read the total and thought they had failed.
      + '<span class="pw-mp-lbl">total packed</span>'
    + '</div>';

    var bodyHtml = '<div class="pw-body">'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot carry" aria-hidden="true"></span>Carry</span><span class="pw-val">' + _fmtKg(carryWt) + '</span></div>'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot worn" aria-hidden="true"></span>Worn</span><span class="pw-val">' + _fmtKg(wornWt) + '</span></div>'
      + '<div class="pw-row"><span class="pw-lbl"><span class="pw-dot cons" aria-hidden="true"></span>Consumables</span><span class="pw-val">' + _fmtKg(consWt) + '</span></div>'
      + '<div class="pw-row pw-row-base"><span class="pw-lbl"><span class="pw-dot base" aria-hidden="true"></span>Total packed</span><span class="pw-val base">' + _fmtKg(baseWt) + '</span></div>'
      + '<div class="pw-target">'
        // "UL total target": this card compares TOTAL packed weight against
        // UL_TARGET_GRAMS (5.0 kg); the Gear Weight side card's "UL target" is
        // the 4.5 kg BASE pack target — different quantities, both named.
        + '<span class="pw-lbl">🎯 UL total target (' + (window.GearLogicCore.UL_TARGET_GRAMS / 1000).toFixed(1) + ' kg)</span>'
        + '<span class="pw-val ' + (over ? 'pw-over' : 'pw-under') + '">' + (over ? '+' : '') + _fmtKg(Math.abs(delta)) + (over ? ' over' : ' under') + '</span>'
      + '</div>'
      + '<div class="pw-scale"><div class="pw-scale-fill" style="width:' + pct + '%;"></div></div>'
      + '<div class="pw-labels"><span>0</span><span class="ok">5</span><span class="warn">6.5</span><span class="crit">8+ kg</span></div>'
    + '</div>';

    // Canonical header — total shown as the .w-meta badge (standard chrome).
    var h = window.BaseWidget.header('⚖️', 'Pack Weight', null, {
      titleId: 'pack-weight-widget-title',
      i18nKey: 'widget.title.packWeight',
      metaHtml: '<span class="w-meta accent">' + _fmtKg(baseWt) + '</span>'
    });

    // miniPreview must be a DIRECT child of the .widget wrapper — the
    // registry hides every other direct child in mini mode, so wrapping it
    // inside .pw-root made the collapsed card blank.
    var html = '<style>' + CSS + '</style>'
      + window.BaseWidget.container(
        h + miniPreview + '<div class="pw-root">' + bodyHtml + '</div>',
        'pack-weight-summary-widget',
        { labelledBy: 'pack-weight-widget-title' }
      );

    slotEl.innerHTML = html;
  }

  function unmountPackWeightSummaryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountPackWeightSummaryWidget = mountPackWeightSummaryWidget;
    window.unmountPackWeightSummaryWidget = unmountPackWeightSummaryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PackWeightSummary', {
        mount: mountPackWeightSummaryWidget,
        unmount: unmountPackWeightSummaryWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountPackWeightSummaryWidget, unmountPackWeightSummaryWidget };
