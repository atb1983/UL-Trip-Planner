/**
 * DebriefWidget.mjs — active trip Trip Summary overview card.
 * ====================================================================
 * Compact version of DebriefFullWidget. Shows key completion stats.
 *
 * Mount contract:
 *   window.mountDebriefWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountDebriefWidget(slotEl) → clears slot
 */

  'use strict';
  var TEMPLATE =
    '<div class="ov-card" id="ov-debrief-card">' +
      '<div class="ov-card-head">' +
        '<div class="ov-card-title"><span aria-hidden="true">\uD83D\uDCC4</span> Trip Summary</div>' +
        '<span class="ov-badge success" data-bind="ov-debrief-badge">Completed</span>' +
      '</div>' +
      '<div class="ov-debrief-stats">' +
        '<div class="ov-debrief-stat success"><div class="k">Distance</div><div class="v" data-bind="ov-debrief-dist">--</div></div>' +
        '<div class="ov-debrief-stat accent"><div class="k">Ascent</div><div class="v" data-bind="ov-debrief-asc">--</div></div>' +
        '<div class="ov-debrief-stat purple"><div class="k">Days</div><div class="v" data-bind="ov-debrief-days">--</div></div>' +
        '<div class="ov-debrief-stat warning"><div class="k">Packed</div><div class="v" data-bind="ov-debrief-packed">--/--</div></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = value; } catch (_) {}
  }

  function mountDebriefWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;
    var debriefDist = Number(draft.distance || draft.tripDistance || 0);
    var debriefAsc = Number(draft.ascent || draft.tripAscent || 0);
    var debriefDays = Number(draft.durationDays || draft.tripDays || 0);
    var debriefPacked = draft.gearPacked || 0;
    var debriefTotalGear = draft.gearTotal || 0;
    setBind(slotEl, 'ov-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    setBind(slotEl, 'ov-debrief-asc', (debriefAsc ? debriefAsc : '--') + ' m');
    setBind(slotEl, 'ov-debrief-days', debriefDays ? String(debriefDays) : '--');
    setBind(slotEl, 'ov-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));
    var stateLabel = 'Not Started';
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) {
        var state = window.atDeriveTripState();
        if (state === 'complete') stateLabel = 'Completed';
        else if (state === 'active') stateLabel = 'In Progress';
      }
    } catch (_) {}
    setBind(slotEl, 'ov-debrief-badge', stateLabel);
  }

  function unmountDebriefWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountDebriefWidget = mountDebriefWidget;
    window.unmountDebriefWidget = unmountDebriefWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Debrief', {
        mount: mountDebriefWidget,
        unmount: unmountDebriefWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountDebriefWidget, unmountDebriefWidget };
