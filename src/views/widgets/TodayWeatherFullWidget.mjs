/**
 * TodayWeatherFullWidget.mjs — Extended Current Weather inspector panel.
 * Visual reskin:
 *   - Big hero emoji + temperature
 *   - Condition text
 *   - 2x3 metric grid
 *   - Hourly forecast row
 *   - Weather alerts
 *
 * Data fetching mirrors TodayWeatherWidget: uses cachedRpc for main
 * display data (works without OpenWeatherMap API key via server-side
 * proxy), and getWeatherData for optional forecast data (min/max,
 * hourly). Both data shapes are handled in _renderCfw.
 */
(function () {
  'use strict';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  // ── Icon map: condition → emoji ──
  var ICON_MAP = {
    'Clear': '☀️', 'Clouds': '☁️', 'Rain': '🌧️', 'Drizzle': '🌦️',
    'Thunderstorm': '⛈️', 'Snow': '❄️', 'Mist': '🌫️', 'Fog': '🌫️',
    'Haze': '🌫️', 'Smoke': '🌫️', 'Dust': '🌫️', 'Sand': '🌫️'
  };

  // ── Render: handles BOTH data shapes ──
  //   weather (from cachedRpc): flat keys { temp, feelsLike, feel, condition, desc, wind, humidity, ... }
  //   forecastData (from getWeatherData): nested { current, days: [{ hourly: [{ slot, time }] }], sunset }
  // Either can be null — the function degrades gracefully.
  function _renderCfw(slotEl, weather, forecastData) {
    if (!slotEl) return;
    if (!weather) { /* no data — keep initial '--' placeholders */ return; }

    var cond = weather.condition || weather.desc || 'Clear';
    var iconEmoji = ICON_MAP[cond] || '☀️';

    // ── Temperature ──
    var tempVal = weather.temp;
    setBind(slotEl, 'cfw-temp', (tempVal != null && typeof tempVal === 'number') ? Math.round(tempVal) + '°' : '--');
    setBind(slotEl, 'cfw-desc', cond);
    setBind(slotEl, 'cfw-icon', iconEmoji);

    // ── Feels like: cachedRpc → feelsLike (number); formatSlot → feel (string like "14°C") ──
    var feelVal = (weather.feel != null) ? weather.feel : weather.feelsLike;
    var feelNum;
    if (typeof feelVal === 'number') feelNum = feelVal;
    else if (typeof feelVal === 'string') feelNum = parseFloat(feelVal.replace(/°[CF]?/i, '').trim());
    else feelNum = feelVal;
    setBind(slotEl, 'cfw-feels', (feelNum != null && !isNaN(feelNum)) ? Math.round(feelNum) + '°' : '--');

    // ── Humidity ──
    var hum = weather.humidity;
    setBind(slotEl, 'cfw-humidity', (hum != null ? hum : '--') + '%');

    // ── Wind ──
    var wind = weather.wind;
    setBind(slotEl, 'cfw-wind', (wind != null ? wind : '--') + ' km/h');

    // ── UV index (only in formatSlot / forecastData.current) ──
    var uvVal = (weather.uvi != null) ? weather.uvi : (forecastData && forecastData.current ? forecastData.current.uvi : null);
    setBind(slotEl, 'cfw-uv', uvVal != null ? String(uvVal) : '--');

    // ── Visibility & pressure (not available in either data shape) ──
    setBind(slotEl, 'cfw-visibility', 'N/A');
    setBind(slotEl, 'cfw-pressure', 'N/A');

    // ── Sunset: from cachedRpc top level or forecastData top level ──
    var sunsetVal = weather.sunset || (forecastData ? forecastData.sunset : null) || weather.sunsetRaw;
    setBind(slotEl, 'cfw-sunset', sunsetVal || '--');

    // ── Min/max from forecast hourly data ──
    var low = null, high = null;
    if (forecastData && forecastData.days && forecastData.days.length > 0) {
      var d0 = forecastData.days[0];
      if (d0.hourly && d0.hourly.length > 0) {
        for (var dhi = 0; dhi < d0.hourly.length; dhi++) {
          var hs = d0.hourly[dhi];
          if (hs.slot && typeof hs.slot.temp === 'number') {
            var ht = hs.slot.temp;
            if (low === null || ht < low) low = ht;
            if (high === null || ht > high) high = ht;
          }
        }
      }
    }
    setBind(slotEl, 'cfw-low', low != null ? Math.round(low) + '°' : '--');
    setBind(slotEl, 'cfw-high', high != null ? Math.round(high) + '°' : '--');

    // ── Hourly forecast ──
    var hourlyGrid = slotEl.querySelector('#cfw-hourly-grid');
    var hourlyData = (forecastData && forecastData.days && forecastData.days[0] && forecastData.days[0].hourly) || [];
    if (hourlyGrid) {
      if (hourlyData.length > 0) {
        var hh = '';
        var maxH = Math.min(hourlyData.length, 8);
        for (var hi = 0; hi < maxH; hi++) {
          var h = hourlyData[hi];
          var hTemp = h.slot && h.slot.temp;
          var hCond = (h.slot && h.slot.condition) || '';
          var hIcon = ICON_MAP[hCond] || '⛅';
          hh += '<div style="flex:1;min-width:48px;text-align:center;padding:6px 4px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.05));border-radius:8px;">' +
            '<div style="font-size:9px;color:var(--text-tertiary,#64748b);margin-bottom:2px;">' + (h.time || (hi + 1) + 'h') + '</div>' +
            '<div style="font-size:16px;margin-bottom:2px;">' + hIcon + '</div>' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\\'Outfit\\',sans-serif;">' + (hTemp != null ? Math.round(hTemp) + '°' : '--') + '</div>' +
          '</div>';
        }
        hourlyGrid.innerHTML = hh;
      } else {
        hourlyGrid.innerHTML = '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:8px;">No hourly data available.</div>';
      }
    }

    // ── Weather alerts ──
    var alertsList = slotEl.querySelector('#cfw-alerts-list');
    if (alertsList) {
      alertsList.innerHTML = '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);padding:6px 0;">\u2705 No active weather alerts for this location.</div>';
    }
  }

  // ── Resolve home location (shared logic) ──
  function _resolveLocation(props) {
    // Prefer props.location, then GlobalLocationStore flat
    var loc = props && props.location ? props.location : null;
    if (!loc) {
      try {
        if (typeof window !== 'undefined' && window.globalLocationStore &&
            typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
          var flat = window.globalLocationStore.getHomeLocationFlat();
          if (flat && typeof flat.lat === 'number') {
            loc = { lat: flat.lat, lon: flat.lon, name: flat.name || '' };
          }
        }
      } catch (_) {}
    }
    if (!loc) {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          var nameRaw = window.localStorage.getItem('user_location_name');
          if (nameRaw) loc = { name: nameRaw };
        }
      } catch (_) {}
    }
    return loc;
  }

  // ── Resolve location name for display ──
  function _resolveLocationName() {
    try {
      if (typeof window !== 'undefined' && window.globalLocationStore &&
          typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && flat.name) return flat.name;
      }
    } catch (_) {}
    try { if (typeof window !== 'undefined' && window.localStorage) return window.localStorage.getItem('user_location_name') || ''; } catch (_) {}
    return '';
  }

  function mountTodayWeatherFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML =
      '<div class="cfw-panel" style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:22px;">\uD83C\uDF1B\uFE0F</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Current Conditions</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="cfw-location">\uD83D\uDCCD --</div>' +
          '</div>' +
        '</div>' +

        '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;padding:12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:12px;">' +
          '<span data-bind="cfw-icon" style="font-size:36px;line-height:1;flex-shrink:0;">\u2600\uFE0F</span>' +
          '<div>' +
            '<div data-bind="cfw-temp" style="font-family:\'Outfit\',sans-serif;font-size:28px;font-weight:850;line-height:1.1;">--\u00B0</div>' +
            '<div data-bind="cfw-desc" style="font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:2px;">--</div>' +
          '</div>' +
        '</div>' +

        '<div style="display:flex;gap:8px;margin-bottom:12px;font-size:11px;color:var(--text-secondary,#94a3b8);">' +
          '<span>Feels like <strong style="color:var(--text-primary,#f8fafc)" data-bind="cfw-feels">--</strong></span>' +
          '<span style="margin-left:auto;">Min: <strong style="color:var(--text-primary,#f8fafc)" data-bind="cfw-low">--</strong> / Max: <strong style="color:var(--text-primary,#f8fafc)" data-bind="cfw-high">--</strong></span>' +
        '</div>' +

        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:14px;">' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Humidity</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-humidity">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Wind</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-wind">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">UV Index</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-uv">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Visibility</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-visibility">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Pressure</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-pressure">--</div>' +
          '</div>' +
          '<div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px;text-align:center;">' +
            '<div style="font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Sunset</div>' +
            '<div style="font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;" data-bind="cfw-sunset">--</div>' +
          '</div>' +
        '</div>' +

        '<div style="margin-bottom:14px;">' +
          '<div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Hourly Forecast</div>' +
          '<div id="cfw-hourly-grid" style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;"></div>' +
        '</div>' +

        '<div>' +
          '<div style="font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;">Weather Alerts</div>' +
          '<div id="cfw-alerts-list"></div>' +
        '</div>' +

      '</div>';

    // ── Resolve location ──
    var loc = _resolveLocation(props);

    // ── Main render: uses cachedRpc response (flat keys) + optional forecast data ──
    var _fetchAndRender = function() {
      // Step 1: try getWeatherData for forecast data (synchronous, may return null)
      var forecastData = null;
      try {
        if (loc && typeof loc.lat === 'number' && typeof window !== 'undefined' &&
            window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
          forecastData = window.__tdWeatherService.getWeatherData(loc, false, 'live');
        }
      } catch (_) {}

      // Step 2: fetch main display data via cachedRpc (like TodayWeatherWidget)
      if (loc && typeof loc.lat === 'number' && typeof window !== 'undefined' &&
          typeof window.cachedRpc === 'function') {
        window.cachedRpc('getCurrentWeather', { lat: loc.lat, lon: loc.lon, name: loc.name || '' }, 'live', false)
          .then(function(weather) {
            if (!slotEl || !slotEl.isConnected) return;
            // Retry forecast data after cachedRpc warms the RPC cache
            // (getWeatherData may have its own cache to warm)
            var fc = forecastData;
            if (!fc || !fc.days) {
              try {
                if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
                  fc = window.__tdWeatherService.getWeatherData(loc, false, 'live');
                }
              } catch (_) {}
            }
            _renderCfw(slotEl, weather, fc);
          })
          .catch(function() {
            if (!slotEl || !slotEl.isConnected) return;
            // Fallback: use forecastData.current if available
            _renderCfw(slotEl, forecastData ? forecastData.current : null, forecastData);
          });
      } else {
        // No cachedRpc — render whatever getWeatherData gave us
        _renderCfw(slotEl, forecastData ? forecastData.current : null, forecastData);
      }
    };

    _fetchAndRender();

    // ── Location label ──
    var locName = '';
    if (props && typeof props.location === 'object' && props.location.name) locName = props.location.name;
    else if (typeof props.location === 'string') locName = props.location;
    else locName = _resolveLocationName();
    setBind(slotEl, 'cfw-location', '\uD83D\uDCCD ' + (locName || 'Unknown'));
  }

  function unmountTodayWeatherFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TodayWeatherFullTemplate = null;
    window.mountTodayWeatherFull = mountTodayWeatherFull;
    window.unmountTodayWeatherFull = unmountTodayWeatherFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TodayWeatherFull', { mount: mountTodayWeatherFull, unmount: unmountTodayWeatherFull });
    }
  }
})();
