/**
 * TripPrepFullWidget.mjs — Extended Trip Prep inspector panel.
 * Shows full task breakdown with progress and details.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="trip-prep" id="at-insp-trip-prep" role="region" aria-labelledby="at-insp-trip-prep-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDEE0\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-trip-prep-title">Trip Preparation</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-trip-prep-badge">0%</span>' +
      '</div>' +
      '<div class="at-insp-trip-prep-progress">' +
        '<div class="at-insp-trip-prep-bar" id="at-insp-trip-prep-bar" style="width:0%;"></div>' +
      '</div>' +
      '<div class="at-insp-trip-prep-tasks" id="at-insp-trip-prep-tasks"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function _readGearChecklist() {
    if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
    try {
      var raw = window.localStorage.getItem('td_gear_checklist');
      if (!raw) return { packed: 0, total: 0 };
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return { packed: 0, total: 0 };
      return { packed: arr.filter(function (i) { return i && i.packed; }).length, total: arr.length };
    } catch (_) { return { packed: 0, total: 0 }; }
  }

  function mountTripPrepFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    // Real gear-checklist progress (same source as the TripPrep widget's
    // progress bar) so the "Pack Gear" task reflects actual packed state.
    var gc = _readGearChecklist();
    var tasks = [
      { icon: '\uD83D\uDCC5', title: 'Plan Route', done: true, detail: 'Route planned with waypoints and campsites' },
      { icon: '\uD83C\uDF2C\uFE0F', title: 'Check Weather', done: true, detail: 'Forecast reviewed for trip window' },
      { icon: '\uD83C\uDF92', title: 'Pack Gear', done: gc.total > 0 && gc.packed === gc.total, detail: gc.total > 0 ? (gc.packed + ' of ' + gc.total + ' items packed') : 'Use Gear Checklist to verify all items' },
      { icon: '\uD83D\uDEE1\uFE0F', title: 'Safety Briefing', done: false, detail: 'Review emergency procedures and share plan' },
      { icon: '\uD83D\uDCCB', title: 'Permits & Papers', done: false, detail: 'Check if permits are required for the area' },
      { icon: '\uD83C\uDFD4\uFE0F', title: 'Trail Conditions', done: false, detail: 'Check recent trip reports for trail status' },
      { icon: '\uD83E\uDDD1\u200D\uD83E\uDD1D\u200D\uD83E\uDDD1', title: 'Crew Coordination', done: false, detail: 'Confirm meeting point, time, and roles' },
    ];
    var done = 0;
    for (var ti = 0; ti < tasks.length; ti++) {
      if (tasks[ti].done) done++;
    }
    var pct = Math.round(done / tasks.length * 100);
    setBind(slotEl, 'at-insp-trip-prep-badge', done + '/' + tasks.length + ' (' + pct + '%)');
    var barEl = slotEl.querySelector('#at-insp-trip-prep-bar');
    if (barEl) barEl.style.width = pct + '%';
    var listEl = slotEl.querySelector('#at-insp-trip-prep-tasks');
    if (listEl) {
      var lh = '';
      for (var ti2 = 0; ti2 < tasks.length; ti2++) {
        var t = tasks[ti2];
        lh += '<div class="at-insp-trip-prep-task' + (t.done ? ' done' : '') + '">' +
          '<span class="tp-check">' + (t.done ? '\u2705' : '\uD83D\uDD17') + '</span>' +
          '<span class="tp-icon">' + t.icon + '</span>' +
          '<div class="tp-body"><span class="tp-title">' + t.title + '</span><span class="tp-detail">' + t.detail + '</span></div>' +
        '</div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountTripPrepFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TripPrepFullTemplate = TEMPLATE;
    window.mountTripPrepFull = mountTripPrepFull;
    window.unmountTripPrepFull = unmountTripPrepFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripPrepFull', { mount: mountTripPrepFull, unmount: unmountTripPrepFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTripPrepFull, unmountTripPrepFull };
