/**
 * LifetimeStatsFullWidget.mjs — Extended Lifetime Metrics inspector panel.
 * Shows per-year breakdown, charts, and detailed stat rows.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="lifetime" id="at-insp-lifetime" role="region" aria-labelledby="at-insp-lifetime-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCCA</span>' +
        '<span class="at-insp-panel-title" id="at-insp-lifetime-title">Lifetime Metrics</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-lifetime-level">Scout</span>' +
      '</div>' +
      '<div class="at-insp-lifetime-summary">' +
        '<div class="at-insp-lifetime-stat"><span class="k">Total Distance</span><span class="v" data-bind="at-insp-lifetime-dist">-- km</span></div>' +
        '<div class="at-insp-lifetime-stat"><span class="k">Elevation Gain</span><span class="v" data-bind="at-insp-lifetime-elev">-- m</span></div>' +
        '<div class="at-insp-lifetime-stat"><span class="k">Longest Trek</span><span class="v" data-bind="at-insp-lifetime-long">-- km</span></div>' +
        '<div class="at-insp-lifetime-stat"><span class="k">Avg Base Weight</span><span class="v" data-bind="at-insp-lifetime-bw">-- kg</span></div>' +
        '<div class="at-insp-lifetime-stat"><span class="k">Total Trips</span><span class="v" data-bind="at-insp-lifetime-trips">--</span></div>' +
        '<div class="at-insp-lifetime-stat"><span class="k">Nights Out</span><span class="v" data-bind="at-insp-lifetime-nights">--</span></div>' +
      '</div>' +
      '<div class="at-insp-lifetime-breakdown" id="at-insp-lifetime-breakdown">' +
        '<div class="at-insp-lifetime-breakdown-title">Yearly Breakdown</div>' +
        '<div class="at-insp-lifetime-years" id="at-insp-lifetime-years"></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '\"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountLifetimeStatsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var stats = null;
    try {
      if (typeof window !== 'undefined' && window.UserStatsRepository && typeof window.UserStatsRepository.get === 'function') {
        stats = window.UserStatsRepository.get();
      }
    } catch (_) {}
    if (!stats) stats = {};
    setBind(slotEl, 'at-insp-lifetime-level', stats.level || 'Scout');
    setBind(slotEl, 'at-insp-lifetime-dist', (stats.totalDistance != null ? Math.round(stats.totalDistance).toLocaleString() : '--') + ' km');
    setBind(slotEl, 'at-insp-lifetime-elev', (stats.totalElevation != null ? Math.round(stats.totalElevation).toLocaleString() : '--') + ' m');
    setBind(slotEl, 'at-insp-lifetime-long', (stats.longestTrip != null ? Math.round(stats.longestTrip).toLocaleString() : '--') + ' km');
    setBind(slotEl, 'at-insp-lifetime-bw', (stats.avgBaseWeight != null ? stats.avgBaseWeight.toFixed(1) : '--') + ' kg');
    setBind(slotEl, 'at-insp-lifetime-trips', String(stats.totalTrips || stats.tripCount || '--'));
    setBind(slotEl, 'at-insp-lifetime-nights', String(stats.totalNights || stats.nightsOut || '--'));

    var yearsEl = slotEl.querySelector('#at-insp-lifetime-years');
    if (yearsEl && stats.yearlyBreakdown && Array.isArray(stats.yearlyBreakdown)) {
      var yh = '';
      for (var yi = 0; yi < stats.yearlyBreakdown.length; yi++) {
        var y = stats.yearlyBreakdown[yi];
        yh += '<div class="at-insp-lifetime-year"><span class="yl">' + (y.year || '--') + '</span><span class="yv">' + (y.distance ? Math.round(y.distance) + ' km' : '--') + '</span><span class="yv">' + (y.elevation ? Math.round(y.elevation).toLocaleString() + ' m' : '--') + '</span><span class="yv">' + (y.trips || '--') + ' trips</span></div>';
      }
      yearsEl.innerHTML = yh;
    }
  }

  function unmountLifetimeStatsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.LifetimeStatsFullTemplate = TEMPLATE;
    window.mountLifetimeStatsFull = mountLifetimeStatsFull;
    window.unmountLifetimeStatsFull = unmountLifetimeStatsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LifetimeStatsFull', { mount: mountLifetimeStatsFull, unmount: unmountLifetimeStatsFull });
    }
  }
})();
