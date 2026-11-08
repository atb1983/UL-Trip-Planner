/**
 * DebriefFullWidget.mjs — Trip Summary inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_DEBRIEF_TEMPLATE + hydration.
 */

  'use strict';

// Trip distance in km - ONE resolver for the alias family (js/trip-distance.mjs).
// Was `distance || tripDistance` — a sixth order, and it read a DRAFT, not an archived log.
function _dbfTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}
// HNP Consumption Store — single owner for td_hnp_consumption_state, shared
// with the Active Trip panel, compact card and full widget. Reached through
// the published window seam (this widget is ESM but its test strips imports,
// so the bridge is the same surface the classic-include panel uses).
function _dbfConsumptionStore() {
  try {
    return (typeof window !== 'undefined' && window.hnpConsumptionStore) ? window.hnpConsumptionStore : null;
  } catch (_) { return null; }
}

  var _t = function (k, f) { try { return (window.globalT && window.globalT(k, f)) || f; } catch (_) { return f; } };
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="debrief" id="at-insp-debrief" role="region" aria-labelledby="at-insp-debrief-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCC4</span>' +
        '<span class="at-insp-panel-title" id="at-insp-debrief-title">' + _t('widget.tripSummary.title', 'Trip Summary') + '</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-debrief-badge">' + _t('widget.tripSummary.completed', 'Completed') + '</span>' +
      '</div>' +
      '<div class="at-insp-debrief-stats">' +
        '<div class="at-insp-debrief-stat success" id="at-insp-debrief-stat-dist"><div class="k">' + _t('widget.tripSummary.distance', 'Distance') + '</div><div class="v" data-bind="at-insp-debrief-dist">-- km</div></div>' +
        '<div class="at-insp-debrief-stat accent" id="at-insp-debrief-stat-asc"><div class="k">' + _t('widget.tripSummary.ascent', 'Ascent') + '</div><div class="v" data-bind="at-insp-debrief-asc">-- m</div></div>' +
        '<div class="at-insp-debrief-stat purple" id="at-insp-debrief-stat-days"><div class="k">' + _t('widget.tripSummary.days', 'Days') + '</div><div class="v" data-bind="at-insp-debrief-days">--</div></div>' +
        '<div class="at-insp-debrief-stat warning" id="at-insp-debrief-stat-packed"><div class="k">' + _t('widget.tripSummary.packed', 'Packed') + '</div><div class="v" data-bind="at-insp-debrief-packed">-- / --</div></div>' +
        '<div class="at-insp-debrief-stat hnp" id="at-insp-debrief-stat-hnp"><div class="k">' + _t('widget.tripSummary.hnpConsumed', 'HNP consumed') + '</div><div class="v" data-bind="at-insp-debrief-hnp-consumed">--</div></div>' +
      '</div>' +
      '<div class="at-insp-debrief-note" id="at-insp-debrief-note">' +
        '<span>\u2139\uFE0F</span>' +
        '<span data-bind="at-insp-debrief-note-text">' + _t('widget.tripSummary.note', 'Nice work \u2014 the trip ran to plan. Capture highlights in your journal before reopening for edits.') + '</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  // Resolve the trip facts shown by the debrief. Order: the passed-in draft
  // (props.draft) → the live draft (window.atReadTripDraft) → the most
  // recent ARCHIVED history entry (mission_history_logs /
  // trip_dialed_pastLogs_cache, written by atArchiveCompletedTrip). The live
  // draft key is cleared at finish, so a COMPLETED trip would otherwise
  // render "--" everywhere even though the app itself just archived the real
  // trip (same fix as the compact DebriefWidget). The archived entry's own
  // fields are kept and its missionParams flattened underneath so the field
  // reads below work on both shapes.
  function _debriefReadDraft(propsDraft) {
    var draft = propsDraft || null;
    if (typeof window !== 'undefined' && window.localStorage && !draft) {
      try {
        if (typeof window.atReadTripDraft === 'function') draft = window.atReadTripDraft();
      } catch (_) {}
      if (!draft) {
        try {
          var raw = window.localStorage.getItem('mission_history_logs') ||
            window.localStorage.getItem('trip_dialed_pastLogs_cache');
          if (raw) {
            var logs = JSON.parse(raw);
            if (Array.isArray(logs) && logs.length && logs[0] && typeof logs[0] === 'object') {
              var entry = logs[0];
              var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : {};
              var flat = {};
              for (var k in entry) { if (Object.prototype.hasOwnProperty.call(entry, k)) flat[k] = entry[k]; }
              for (var k2 in mp) { if (Object.prototype.hasOwnProperty.call(mp, k2) && flat[k2] === undefined) flat[k2] = mp[k2]; }
              draft = flat;
            }
          }
        } catch (_) { draft = null; }
      }
    }
    return draft;
  }

  // Days tile value: sub-day trips (quick loops) show the real hours via
  // the canonical tdFormatDuration formatter ("2h"), day trips keep the day
  // count — never a fractional "0.1" under a "Days" label. '' when absent.
  function _debriefDaysLabel(daysRaw) {
    var n = Number(daysRaw);
    if (!isFinite(n) || n <= 0) return '';
    if (n >= 1) return (n % 1 === 0) ? String(n) : String(Math.round(n * 10) / 10);
    if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function') {
      try { return window.tdFormatDuration(n); } catch (_) {}
    }
    return Math.max(1, Math.round(n * 24)) + 'h';
  }

  // Real gear numbers (user request: the debrief Packed tile read "-- / --"
  // because gearPacked/gearTotal are computed live on the canvas and never
  // persisted to the draft). Count from the trip's OWN packed list
  // (totalList — carried by the live draft AND the archived entry), then
  // the user's gear closet, and only fall back to counts the draft itself
  // carried when no list exists.
  function _debriefGear(draft) {
    var packed = Number(draft && draft.gearPacked) || 0;
    var total = Number(draft && draft.gearTotal) || 0;
    var list = (draft && Array.isArray(draft.totalList) && draft.totalList.length) ? draft.totalList : null;
    if (!list) {
      try {
        if (typeof window !== 'undefined' && window.appDataStore &&
            typeof window.appDataStore.getGearList === 'function') {
          var gl = window.appDataStore.getGearList();
          if (Array.isArray(gl) && gl.length) list = gl;
        }
      } catch (_) { /* best-effort */ }
    }
    if (!list || !list.length) return { packed: packed, total: total };
    var p = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].packed === true) p++;
    }
    return { packed: p, total: list.length };
  }

  function mountDebriefFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = _debriefReadDraft(props.draft);
    if (!draft) return;

    var debriefDist = Number(_dbfTripKm(draft, 0));
    var debriefAsc = Number(draft.ascent || draft.tripAscent || draft.elevationGain || 0);
    var debriefDaysLabel = _debriefDaysLabel(draft.durationDays != null ? draft.durationDays : draft.tripDays);
    var _gear = _debriefGear(draft);
    var debriefPacked = _gear.packed;
    var debriefTotalGear = _gear.total;

    setBind(slotEl, 'at-insp-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    setBind(slotEl, 'at-insp-debrief-asc', (debriefAsc ? debriefAsc : '--') + ' m');
    setBind(slotEl, 'at-insp-debrief-days', debriefDaysLabel || '--');
    setBind(slotEl, 'at-insp-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));

    // ── HNP consumption summary (PR 5) ───────────────────────────────────
    // Reads td_hnp_consumption_state across all trip dates; shows consumed vs
    // total items overall.
    var hnpTotal = 0, hnpConsumed = 0;
    try {
      var store = _dbfConsumptionStore();
      var hnpState = store ? store.getConsumptionState() : {};
      var days = Object.keys(hnpState);
      for (var d = 0; d < days.length; d++) {
        var day = hnpState[days[d]];
        if (day && typeof day === 'object') {
          for (var n in day) {
            if (!Object.prototype.hasOwnProperty.call(day, n)) continue;
            hnpTotal++;
            if (day[n] === true) hnpConsumed++;
          }
        }
      }
    } catch (_) { /* best-effort */ }
    setBind(slotEl, 'at-insp-debrief-hnp-consumed', hnpTotal ? (hnpConsumed + ' of ' + hnpTotal + ' items') : '--');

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
