/**
 * LastAdventureFullWidget.mjs — Extended Last Adventure inspector panel.
 * Shows full trip details, stats breakdown, and journal highlights.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="last-adventure" id="at-insp-last-adventure" role="region" aria-labelledby="at-insp-last-adventure-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFD4\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-last-adventure-title">Last Adventure</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-last-adventure-badge">Completed</span>' +
      '</div>' +
      '<div class="at-insp-last-adventure-hero">' +
        '<span class="at-insp-last-adventure-icon" aria-hidden="true">\u26F0\uFE0F</span>' +
        '<div>' +
          '<div class="at-insp-last-adventure-name" data-bind="at-insp-last-adventure-name">--</div>' +
          '<div class="at-insp-last-adventure-date" data-bind="at-insp-last-adventure-date">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-last-adventure-stats">' +
        '<div class="at-insp-last-adventure-stat"><span class="k">Distance</span><span class="v" data-bind="at-insp-last-adventure-dist">--</span></div>' +
        '<div class="at-insp-last-adventure-stat"><span class="k">Elevation</span><span class="v" data-bind="at-insp-last-adventure-elev">--</span></div>' +
        '<div class="at-insp-last-adventure-stat"><span class="k">Duration</span><span class="v" data-bind="at-insp-last-adventure-days">--</span></div>' +
        '<div class="at-insp-last-adventure-stat"><span class="k">Base Weight</span><span class="v" data-bind="at-insp-last-adventure-weight">--</span></div>' +
      '</div>' +
      '<div class="at-insp-last-adventure-notes" id="at-insp-last-adventure-notes">' +
        '<div class="at-insp-last-adventure-notes-title">Trip Notes</div>' +
        '<div class="at-insp-last-adventure-notes-body" data-bind="at-insp-last-adventure-notes-body">No notes recorded for this trip.</div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function getMostRecentTrip() {
    if (typeof window === 'undefined') return null;
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return null;
      var logs = JSON.parse(raw);
      if (!Array.isArray(logs) || !logs.length) return null;
      var sorted = logs.slice().sort(function (a, b) {
        var ta = (b && (b.completedAt || b.endTs || b.startTs || b.date || b.timestamp)) || 0;
        var tb = (a && (a.completedAt || a.endTs || a.startTs || a.date || a.timestamp)) || 0;
        return ta - tb;
      });
      return sorted[0] || null;
    } catch (_) { return null; }
  }

  function mountLastAdventureFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var trip = props.trip || getMostRecentTrip();
    if (!trip) {
      setBind(slotEl, 'at-insp-last-adventure-name', 'No trips yet');
      setBind(slotEl, 'at-insp-last-adventure-badge', '--');
      return;
    }
    var name = trip.name || trip.title || trip.activity || trip.locationName || 'Past trip';
    var location = trip.locationName || '';
    var ts = trip.completedAt || trip.endTs || trip.startTs || trip.date || trip.timestamp;
    var dateStr = '';
    if (ts) { try { var d = new Date(ts); if (!isNaN(d.getTime())) dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch (_) {} }
    setBind(slotEl, 'at-insp-last-adventure-name', name + (location ? ' \u00B7 ' + location : ''));
    setBind(slotEl, 'at-insp-last-adventure-date', dateStr || '--');
    setBind(slotEl, 'at-insp-last-adventure-badge', dateStr ? 'Completed' : '--');
    var km = (typeof trip.distance === 'number') ? trip.distance : (typeof trip.km === 'number' ? trip.km : null);
    var elev = (typeof trip.elevation === 'number') ? trip.elevation : (typeof trip.elevationGain === 'number' ? trip.elevationGain : null);
    var days = (typeof trip.durationDays === 'number') ? trip.durationDays : (typeof trip.days === 'number' ? trip.days : null);
    var bw = (typeof trip.baseWeight === 'number') ? trip.baseWeight : (typeof trip.packWeight === 'number' ? trip.packWeight : null);
    setBind(slotEl, 'at-insp-last-adventure-dist', km ? Math.round(km) + ' km' : '--');
    setBind(slotEl, 'at-insp-last-adventure-elev', elev ? Math.round(elev).toLocaleString() + ' m' : '--');
    setBind(slotEl, 'at-insp-last-adventure-days', days ? days + ' days' : '--');
    setBind(slotEl, 'at-insp-last-adventure-weight', bw ? bw.toFixed(1) + ' kg' : '--');
  }

  function unmountLastAdventureFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.LastAdventureFullTemplate = TEMPLATE;
    window.mountLastAdventureFull = mountLastAdventureFull;
    window.unmountLastAdventureFull = unmountLastAdventureFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LastAdventureFull', { mount: mountLastAdventureFull, unmount: unmountLastAdventureFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountLastAdventureFull, unmountLastAdventureFull };
