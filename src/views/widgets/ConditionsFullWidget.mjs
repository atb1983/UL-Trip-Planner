/**
 * ConditionsFullWidget.mjs — Extended Current Conditions inspector panel.
 * Shows hourly forecast, detailed weather metrics, and weather alerts.
 */
(function () {
  'use strict';
  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="conditions" id="at-insp-conditions" role="region" aria-labelledby="at-insp-conditions-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF21\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-conditions-title">Current Conditions</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-conditions-location">📍 --</span>' +
      '</div>' +
      '<div class="at-insp-conditions-hero">' +
        '<span class="at-insp-conditions-icon" data-bind="at-insp-conditions-icon" aria-hidden="true">\u2600\uFE0F</span>' +
        '<div>' +
          '<div class="at-insp-conditions-temp" data-bind="at-insp-conditions-temp">--\u00B0C</div>' +
          '<div class="at-insp-conditions-desc" data-bind="at-insp-conditions-desc">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-conditions-metrics">' +
        '<div class="at-insp-conditions-metric"><div class="k">Feels Like</div><div class="v" data-bind="at-insp-conditions-feels">--</div></div>' +
        '<div class="at-insp-conditions-metric"><div class="k">Humidity</div><div class="v" data-bind="at-insp-conditions-humidity">--</div></div>' +
        '<div class="at-insp-conditions-metric"><div class="k">Wind</div><div class="v" data-bind="at-insp-conditions-wind">--</div></div>' +
        '<div class="at-insp-conditions-metric"><div class="k">UV Index</div><div class="v" data-bind="at-insp-conditions-uv">--</div></div>' +
        '<div class="at-insp-conditions-metric"><div class="k">Visibility</div><div class="v" data-bind="at-insp-conditions-visibility">--</div></div>' +
        '<div class="at-insp-conditions-metric"><div class="k">Pressure</div><div class="v" data-bind="at-insp-conditions-pressure">--</div></div>' +
      '</div>' +
      '<div class="at-insp-conditions-hourly" id="at-insp-conditions-hourly">' +
        '<div class="at-insp-conditions-hourly-title">Hourly Forecast</div>' +
        '<div class="at-insp-conditions-hourly-grid" id="at-insp-conditions-hourly-grid"></div>' +
      '</div>' +
      '<div class="at-insp-conditions-alerts" id="at-insp-conditions-alerts">' +
        '<div class="at-insp-conditions-alerts-title">Weather Alerts</div>' +
        '<div class="at-insp-conditions-alerts-list" id="at-insp-conditions-alerts-list"></div>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '\"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountConditionsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;
    var weather = null;
    try {
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          typeof window.__tdWeatherService.getWeatherData === 'function') {
        var loc = props.location || '';
        weather = window.__tdWeatherService.getWeatherData(loc, 'detail', 'live');
      }
    } catch (_) {}
    if (weather && weather.current) {
      setBind(slotEl, 'at-insp-conditions-temp', (weather.current.temp != null ? Math.round(weather.current.temp) : '--') + '\u00B0C');
      setBind(slotEl, 'at-insp-conditions-desc', weather.current.desc || weather.current.condition || 'Clear');
      setBind(slotEl, 'at-insp-conditions-feels', (weather.current.feel != null ? Math.round(weather.current.feel) : '--') + '\u00B0C');
      setBind(slotEl, 'at-insp-conditions-humidity', (weather.current.humidity != null ? weather.current.humidity : '--') + '%');
      setBind(slotEl, 'at-insp-conditions-wind', (weather.current.wind != null ? weather.current.wind : '--') + ' km/h');
      setBind(slotEl, 'at-insp-conditions-uv', weather.current.uvi != null ? String(weather.current.uvi) : '--');
      setBind(slotEl, 'at-insp-conditions-visibility', (weather.current.visibility != null ? weather.current.visibility : '--') + ' km');
      setBind(slotEl, 'at-insp-conditions-pressure', (weather.current.pressure != null ? weather.current.pressure : '--') + ' hPa');
      setBind(slotEl, 'at-insp-conditions-icon', weather.icon || '\u2600\uFE0F');
    }
    var locRaw = '';
    try { if (typeof window !== 'undefined' && window.localStorage) locRaw = window.localStorage.getItem('user_location_name') || ''; } catch (_) {}
    setBind(slotEl, 'at-insp-conditions-location', '\uD83D\uDCCD ' + (props.location || locRaw || 'Unknown'));

    // Hourly forecast tiles
    var hourlyGrid = slotEl.querySelector('#at-insp-conditions-hourly-grid');
    if (hourlyGrid && weather && weather.hourly && weather.hourly.length) {
      var hh = '';
      var maxH = Math.min(weather.hourly.length, 8);
      for (var hi = 0; hi < maxH; hi++) {
        var h = weather.hourly[hi];
        hh += '<div class="at-insp-conditions-hour"><span class="ht">' + (h.time || (hi + 1) + 'h') + '</span><span class="hi">' + (h.icon || '\u26C5') + '</span><span class="htv">' + (h.temp != null ? Math.round(h.temp) + '\u00B0' : '--') + '</span></div>';
      }
      hourlyGrid.innerHTML = hh;
    }

    // Weather alerts
    var alertsList = slotEl.querySelector('#at-insp-conditions-alerts-list');
    if (alertsList && weather && weather.alerts && weather.alerts.length) {
      var ah = '';
      for (var ai = 0; ai < weather.alerts.length; ai++) {
        var a = weather.alerts[ai];
        ah += '<div class="at-insp-conditions-alert"><span class="ala">\u26A0\uFE0F ' + (a.title || 'Alert') + '</span><span class="ald">' + (a.description || '') + '</span></div>';
      }
      alertsList.innerHTML = ah;
    } else if (alertsList) {
      alertsList.innerHTML = '<div class="at-insp-conditions-alert none"><span>\u2705 No active weather alerts for this location.</span></div>';
    }
  }

  function unmountConditionsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.ConditionsFullTemplate = TEMPLATE;
    window.mountConditionsFull = mountConditionsFull;
    window.unmountConditionsFull = unmountConditionsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ConditionsFull', { mount: mountConditionsFull, unmount: unmountConditionsFull });
    }
  }
})();
