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

// Trip distance in km - ONE resolver for the alias family (js/trip-distance.mjs).
// Was `distance || tripDistance` — a sixth order, and it read a DRAFT, not an archived log.
function _dbwTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

  var TEMPLATE =
    '<div class="ov-card widget" id="ov-debrief-card">' +
      '<div class="ov-card-head w-h">' +
        '<div class="ov-card-title"><span aria-hidden="true">\uD83D\uDCC4</span> Trip Summary</div>' +
        '<span class="ov-badge success" data-bind="ov-debrief-badge">Completed</span>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview debrief-mini">' +
        '<span class="mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '\uFE0F</span>' +
        '<span class="mp-k">Dist</span><span class="mp-v" data-bind="ov-mp-debrief-dist">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\uD83D\uDCC5</span>' +
        '<span class="mp-k">Days</span><span class="mp-v" data-bind="ov-mp-debrief-days">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">\uD83C\uDF92</span>' +
        '<span class="mp-v" data-bind="ov-mp-debrief-packed">--/--</span>' +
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

  // Resolve the trip facts shown by the debrief. Order: the passed-in draft
  // (props.draft) → the live draft (window.atReadTripDraft) → the most
  // recent ARCHIVED history entry (mission_history_logs /
  // trip_dialed_pastLogs_cache, written by atArchiveCompletedTrip). The live
  // draft key is cleared at finish, so a COMPLETED trip would otherwise
  // render "--" everywhere even though the app itself just archived the real
  // trip (user request: the debrief card showed no data after completing a
  // trip). The archived entry's own fields are kept and its missionParams
  // flattened underneath so the field reads below work on both shapes.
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

  function mountDebriefWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var draft = _debriefReadDraft(props.draft);
    if (!draft) return;
    var debriefDist = Number(_dbwTripKm(draft, 0));
    var debriefAsc = Number(draft.ascent || draft.tripAscent || draft.elevationGain || 0);
    var debriefDaysLabel = _debriefDaysLabel(draft.durationDays != null ? draft.durationDays : draft.tripDays);
    var _gear = _debriefGear(draft);
    var debriefPacked = _gear.packed;
    var debriefTotalGear = _gear.total;
    setBind(slotEl, 'ov-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    setBind(slotEl, 'ov-debrief-asc', (debriefAsc ? debriefAsc : '--') + ' m');
    setBind(slotEl, 'ov-debrief-days', debriefDaysLabel || '--');
    setBind(slotEl, 'ov-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));
    setBind(slotEl, 'ov-mp-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    setBind(slotEl, 'ov-mp-debrief-days', debriefDaysLabel || '--');
    setBind(slotEl, 'ov-mp-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));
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
