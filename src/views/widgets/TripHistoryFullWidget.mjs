/**
 * TripHistoryFullWidget.mjs — Extended Trip History inspector panel.
 * Shows full trip log list with stats and search/filter capabilities.
 */

  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="trip-history" id="at-insp-trip-history" role="region" aria-labelledby="at-insp-trip-history-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCDC</span>' +
        '<span class="at-insp-panel-title" id="at-insp-trip-history-title">Trip History</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-trip-history-badge">-- trips</span>' +
      '</div>' +
      '<div class="at-insp-trip-history-list" id="at-insp-trip-history-list"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function getTripLogs() {
    if (typeof window === 'undefined') return [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('trip_dialed_pastLogs_cache');
      if (!raw) return [];
      var logs = JSON.parse(raw);
      return Array.isArray(logs) ? logs : [];
    } catch (_) { return []; }
  }

  function mountTripHistoryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var logs = props.logs || getTripLogs();
    if (!logs || !logs.length) {
      setBind(slotEl, 'at-insp-trip-history-badge', '0 trips');
      var listEl = slotEl.querySelector('#at-insp-trip-history-list');
      if (listEl) listEl.innerHTML = '<div class="at-insp-trip-history-empty">No trips completed yet. Plan your first adventure!</div>';
      return;
    }
    setBind(slotEl, 'at-insp-trip-history-badge', logs.length + ' trips');
    var listEl = slotEl.querySelector('#at-insp-trip-history-list');
    if (listEl) {
      var lh = '';
      var sorted = logs.slice().sort(function (a, b) {
        var ta = (b && (b.completedAt || b.endTs || b.startTs || b.date || 0)) || 0;
        var tb = (a && (a.completedAt || a.endTs || a.startTs || a.date || 0)) || 0;
        return ta - tb;
      });
      var maxShow = Math.min(sorted.length, 20);
      for (var li = 0; li < maxShow; li++) {
        var t = sorted[li];
        var tn = t.activity || t.name || t.locationName || 'Trip ' + (li + 1);
        var ts = t.completedAt || t.endTs || t.startTs || t.date;
        var td = '';
        if (ts) { try { var d = new Date(ts); if (!isNaN(d.getTime())) td = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (_) {} }
        var km = (typeof t.distance === 'number') ? Math.round(t.distance) + ' km' : '';
        lh += '<div class="at-insp-trip-history-item"><span class="th-icon">\uD83C\uDFD4\uFE0F</span><div class="th-body"><span class="th-name">' + tn + '</span><span class="th-meta">' + (td ? td + ' \u00B7 ' : '') + km + '</span></div></div>';
      }
      if (sorted.length > maxShow) {
        lh += '<div class="at-insp-trip-history-more">+' + (sorted.length - maxShow) + ' more trips</div>';
      }
      listEl.innerHTML = lh;
    }
  }

  function unmountTripHistoryFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TripHistoryFullTemplate = TEMPLATE;
    window.mountTripHistoryFull = mountTripHistoryFull;
    window.unmountTripHistoryFull = unmountTripHistoryFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripHistoryFull', { mount: mountTripHistoryFull, unmount: unmountTripHistoryFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTripHistoryFull, unmountTripHistoryFull };
