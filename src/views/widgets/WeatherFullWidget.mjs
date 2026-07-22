/**
 * WeatherFullWidget.mjs — Weather Detail inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_WEATHER_TEMPLATE + atHydrateInspectorPanels weather section.
 *
 * Mount contract:
 *   window.mountWeatherFull(slotEl, props) -> fills slot.innerHTML + hydrates
 *   window.unmountWeatherFull(slotEl) -> clears slot
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="weather" id="at-insp-weather" role="region" aria-labelledby="at-insp-weather-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDF21</span>' +
        '<span class="at-insp-panel-title" id="at-insp-weather-title">Weather Detail</span>' +
        '<span class="at-insp-panel-badge" data-bind="at-insp-weather-badge">--</span>' +
      '</div>' +
      '<div class="at-insp-wx-hero" id="at-insp-wx-hero">' +
        '<span class="at-insp-wx-icon" data-bind="at-insp-wx-icon" aria-hidden="true">\u26C5</span>' +
        '<div>' +
          '<div class="at-insp-wx-temp" data-bind="at-insp-wx-temp">--\u00B0C <span class="lo" data-bind="at-insp-wx-lo">/ --\u00B0C</span></div>' +
          '<div class="at-insp-wx-desc" data-bind="at-insp-wx-desc">Loading conditions\u2026</div>' +
        '</div>' +
      '</div>' +
      '<div class="at-insp-wx-days" id="at-insp-wx-days"></div>' +
      '<div class="at-insp-wx-meta">' +
        '<div class="at-insp-wx-metacell"><div class="k">Wind</div><div class="v" data-bind="at-insp-wx-wind">--</div></div>' +
        '<div class="at-insp-wx-metacell"><div class="k">Rain</div><div class="v" data-bind="at-insp-wx-rain">--</div></div>' +
        '<div class="at-insp-wx-metacell"><div class="k">UV</div><div class="v" data-bind="at-insp-wx-uv">--</div></div>' +
      '</div>' +
      '<div class="at-insp-wx-warn" id="at-insp-wx-warn" data-bind="at-insp-wx-warn">' +
        '<strong data-bind="at-insp-wx-warn-title">--</strong> <span data-bind="at-insp-wx-warn-body">--</span>' +
      '</div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try {
      var el = slotEl.querySelector('[data-bind="' + key + '"]');
      if (el) el.textContent = String(value);
    } catch (_) {}
  }

  function mountWeatherFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft) return;

    var wxIntensity = draft.intensity || 'mod';
    var wxSource = draft.forecastSource || 'live';
    var wx = null;
    try {
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          window.__tdWeatherService.getWeatherData) {
        wx = window.__tdWeatherService.getWeatherData(draft.origin || '', 'detail', wxSource);
      }
    } catch (_) {}

    var wxTemp, wxLo, wxFeel, wxWind, wxRain, wxUvi, wxIcon, wxMonth;
    try {
      if (typeof window.atGetDraftMonth === 'function') wxMonth = window.atGetDraftMonth(draft);
    } catch (_) {}
    if (!wxMonth) wxMonth = 6;

    if (wx && wx.current) {
      wxTemp = wx.current.temp || '--';
      wxLo = wx.current.lo || (typeof wxTemp === 'number' ? (wxTemp - 8) : '--');
      wxFeel = wx.current.feel || (typeof wxTemp === 'number' ? (wxTemp - 4) + '\u00B0C' : '--');
      wxWind = wx.current.wind || '--';
      wxRain = wx.current.rain || '--';
      wxUvi = wx.current.uvi || '--';
      wxIcon = wx.icon || '\u26C5';
    } else {
      var bT = { high: 12, mod: 15, low: 20 }[wxIntensity] || 15;
      wxTemp = bT; wxLo = bT - 8; wxFeel = (bT - 4) + '\u00B0C';
      wxWind = wxSource === 'live' ? 32 : 24;
      wxRain = wxSource === 'live' ? 30 : 20;
      wxUvi = (wxMonth >= 5 && wxMonth <= 8) ? 8 : (wxMonth <= 2 || wxMonth >= 11 ? 2 : 5);
      wxIcon = '\u26C5';
    }

    setBind(slotEl, 'at-insp-weather-badge', (draft.region || draft.origin || '--') + ' \u00B7 ' + (draft.durationDays || '--') + ' day');
    setBind(slotEl, 'at-insp-wx-icon', wxIcon);
    setBind(slotEl, 'at-insp-wx-temp', (typeof wxTemp === 'number' ? wxTemp + '\u00B0C' : wxTemp));
    setBind(slotEl, 'at-insp-wx-lo', '/ ' + (typeof wxLo === 'number' ? wxLo + '\u00B0C' : wxLo));
    setBind(slotEl, 'at-insp-wx-desc', 'feels like ' + wxFeel + ' \u00B7 wind ' + (typeof wxWind === 'number' ? wxWind + ' km/h' : wxWind));
    setBind(slotEl, 'at-insp-wx-wind', typeof wxWind === 'number' ? wxWind + ' km/h' : wxWind);
    setBind(slotEl, 'at-insp-wx-rain', typeof wxRain === 'number' ? wxRain + '%' : wxRain);
    setBind(slotEl, 'at-insp-wx-uv', String(wxUvi));

    // Forecast days
    var wxDaysEl = slotEl.getElementById ? slotEl.getElementById('at-insp-wx-days') : null;
    if (!wxDaysEl) try { wxDaysEl = slotEl.querySelector('#at-insp-wx-days'); } catch (_) {}
    if (wxDaysEl) {
      var dN = ['Wed', 'Thu', 'Fri', 'Sat'];
      var dI = ['\u26C5', '\u2600\uFE0F', '\uD83C\uDF26', '\u2744\uFE0F'];
      var dH = [wxTemp, typeof wxTemp === 'number' ? wxTemp + 3 : wxTemp, typeof wxTemp === 'number' ? wxTemp - 3 : wxTemp, typeof wxTemp === 'number' ? wxTemp - 10 : wxTemp];
      var dL = [wxLo, typeof wxLo === 'number' ? wxLo + 3 : wxLo, typeof wxLo === 'number' ? wxLo - 3 : wxLo, typeof wxLo === 'number' ? wxLo - 10 : wxLo];
      var h = '';
      for (var di = 0; di < 4; di++) {
        h += '<div class="ov-wx-day"><div class="d">' + dN[di] + '</div><div class="i">' + dI[di] + '</div><div class="h">' + (typeof dH[di] === 'number' ? dH[di] + '\u00B0' : dH[di]) + '</div><div class="l">' + (typeof dL[di] === 'number' ? dL[di] + '\u00B0' : dL[di]) + '</div></div>';
      }
      wxDaysEl.innerHTML = h;
    }

    // Warnings
    var wxHigh = 0, wxMed = 0;
    if (typeof wxWind === 'number' && wxWind > 25) wxHigh++;
    if (typeof wxUvi === 'number' && wxUvi > 6) wxHigh++;
    if (typeof wxRain === 'number' && wxRain > 40) wxMed++;
    var wP = [];
    if (wxHigh > 0 || wxMed > 0) {
      if (typeof wxWind === 'number' && wxWind > 25) wP.push('High wind (' + wxWind + ' km/h gusts on exposed ridge)');
      if (typeof wxUvi === 'number' && wxUvi > 6) wP.push('Dangerous UV (index ' + wxUvi + ')');
      if (typeof wxRain === 'number' && wxRain > 40) wP.push('Rain (' + wxRain + '% probability)');
    }
    setBind(slotEl, 'at-insp-wx-warn-title', wP.length > 0 ? (wxHigh + wxMed) + ' warnings:' : 'No warnings');
    setBind(slotEl, 'at-insp-wx-warn-body', wP.length > 0 ? wP.join(' \u00B7 ') + '. Acknowledge in the overview to unlock Start.' : 'Conditions look favorable.');
  }

  function unmountWeatherFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.WeatherFullTemplate = TEMPLATE;
    window.mountWeatherFull = mountWeatherFull;
    window.unmountWeatherFull = unmountWeatherFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('WeatherFull', {
        mount: mountWeatherFull,
        unmount: unmountWeatherFull
      });
    }
  }
})();
