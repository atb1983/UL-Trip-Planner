/**
 * DebriefFullWidget.mjs — Trip Summary inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_DEBRIEF_TEMPLATE + hydration.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="debrief" id="at-insp-debrief" role="region" aria-labelledby="at-insp-debrief-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCC4</span>' +
        '<span class="at-insp-panel-title" id="at-insp-debrief-title">Trip Summary</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-debrief-badge">Completed</span>' +
      '</div>' +
      '<div class="at-insp-debrief-stats">' +
        '<div class="at-insp-debrief-stat success" id="at-insp-debrief-stat-dist"><div class="k">Distance</div><div class="v" data-bind="at-insp-debrief-dist">-- km</div></div>' +
        '<div class="at-insp-debrief-stat accent" id="at-insp-debrief-stat-asc"><div class="k">Ascent</div><div class="v" data-bind="at-insp-debrief-asc">-- m</div></div>' +
        '<div class="at-insp-debrief-stat purple" id="at-insp-debrief-stat-days"><div class="k">Days</div><div class="v" data-bind="at-insp-debrief-days">--</div></div>' +
        '<div class="at-insp-debrief-stat warning" id="at-insp-debrief-stat-packed"><div class="k">Packed</div><div class="v" data-bind="at-insp-debrief-packed">-- / --</div></div>' +
      '</div>' +
      '<div class="at-insp-debrief-note" id="at-insp-debrief-note">' +
        '<span>\u2139\uFE0F</span>' +
        '<span data-bind="at-insp-debrief-note-text">Nice work \u2014 the trip ran to plan. Capture highlights in your journal before reopening for edits.</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountDebriefFull(slotEl, props) {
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

    setBind(slotEl, 'at-insp-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    setBind(slotEl, 'at-insp-debrief-asc', (debriefAsc ? debriefAsc : '--') + ' m');
    setBind(slotEl, 'at-insp-debrief-days', debriefDays ? String(debriefDays) : '--');
    setBind(slotEl, 'at-insp-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));

    var stateLabel = 'Not Started';
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) {
        var state = window.atDeriveTripState();
        if (state === 'complete') stateLabel = 'Completed';
        else if (state === 'active') stateLabel = 'In Progress';
      }
    } catch (_) {}
    setBind(slotEl, 'at-insp-debrief-badge', stateLabel);

    var noteText = stateLabel === 'Completed'
      ? 'Nice work \u2014 the trip ran to plan. Capture highlights in your journal before reopening for edits.'
      : (stateLabel === 'In Progress'
        ? 'Trip is underway. Stats will populate once the trip is completed.'
        : 'Pre-deployment summary. Stats populate after the trip starts.');
    setBind(slotEl, 'at-insp-debrief-note-text', noteText);
  }

  function unmountDebriefFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.DebriefFullTemplate = TEMPLATE;
    window.mountDebriefFull = mountDebriefFull;
    window.unmountDebriefFull = unmountDebriefFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('DebriefFull', {
        mount: mountDebriefFull,
        unmount: unmountDebriefFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountDebriefFull, unmountDebriefFull };
