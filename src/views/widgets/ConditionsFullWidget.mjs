/**
 * ConditionsFullWidget.mjs — Extended Current Conditions inspector panel.
 * Visual reskin:
 *   - Big hero emoji + temperature
 *   - Condition text
 *   - 2x3 metric grid
 *   - Hourly forecast row
 *   - Weather alerts
 */
(function () {
  'use strict';

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function mountConditionsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML =
      '<div class="cfw-panel" style="padding:16px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">' +
        '<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:22px;">🌡️</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);">Current Conditions</div>' +
            '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;" data-bind="cfw-location">📍 --</div>' +
          '</div>' +
        '</div>' +

        '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;padding:12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:12px;">' +
          '<span data-bind="cfw-icon" style="font-size:36px;line-height:1;flex-shrink:0;">☀️</span>' +
          '<div>' +
            '<div data-bind="cfw-temp" style="font-family:\'Outfit\',sans-serif;font-size:28px;font-weight:850;line-height:1.1;">--°</div>' +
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

    // Resolve location: prefer props.location, then GlobalLocationStore flat (canonical)
    var loc = props.location || null;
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
          if (nameRaw) loc = nameRaw;
        }
      } catch (_) {}
    }

    // Render helper — populates DOM bindings from weather object.
    var _renderCfw = function(weatherData) {
      if (!weatherData || !weatherData.current) return;
      var c = weatherData.current;
      var c = weather.current;
      setBind(slotEl, 'cfw-temp', (c.temp != null ? Math.round(c.temp) : '--') + '°');
      setBind(slotEl, 'cfw-desc', c.desc || c.condition || 'Clear');
      setBind(slotEl, 'cfw-icon', c.icon || '☀️');
      setBind(slotEl, 'cfw-feels', (c.feel != null ? Math.round(c.feel) : '--') + '°');
      setBind(slotEl, 'cfw-humidity', (c.humidity != null ? c.humidity : '--') + '%');
      setBind(slotEl, 'cfw-wind', (c.wind != null ? c.wind : '--') + ' km/h');
      setBind(slotEl, 'cfw-uv', c.uvi != null ? String(c.uvi) : (c.uv != null ? String(c.uv) : '--'));
      setBind(slotEl, 'cfw-visibility', (c.visibility != null ? c.visibility : '--') + ' km');
      setBind(slotEl, 'cfw-pressure', (c.pressure != null ? c.pressure : '--') + ' hPa');
      setBind(slotEl, 'cfw-sunset', c.sunset != null ? (typeof c.sunset === 'string' ? c.sunset.slice(0, 5) : new Date(c.sunset * 1000).toTimeString().slice(0, 5)) : '--');

      var low = null, high = null;
      try {
        if (weather.days && weather.days.length > 0) {
          var d0 = weather.days[0];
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
      } catch (_) {}
      setBind(slotEl, 'cfw-low', low != null ? Math.round(low) + '°' : '--');
      setBind(slotEl, 'cfw-high', high != null ? Math.round(high) + '°' : '--');

      // Hourly forecast
      var hourlyGrid = slotEl.querySelector('#cfw-hourly-grid');
      if (hourlyGrid && weatherData.hourly && weatherData.hourly.length) {
        var hh = '';
        var maxH = Math.min(weatherData.hourly.length, 8);
        for (var hi = 0; hi < maxH; hi++) {
          var h = weatherData.hourly[hi];
          hh += '<div style="flex:1;min-width:48px;text-align:center;padding:6px 4px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.05));border-radius:8px;">' +
            '<div style="font-size:9px;color:var(--text-tertiary,#64748b);margin-bottom:2px;">' + (h.time || (hi + 1) + 'h') + '</div>' +
            '<div style="font-size:16px;margin-bottom:2px;">' + (h.icon || '⛅') + '</div>' +
            '<div style="font-size:11px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + (h.temp != null ? Math.round(h.temp) + '°' : '--') + '</div>' +
          '</div>';
        }
        hourlyGrid.innerHTML = hh;
      } else if (hourlyGrid) {
        hourlyGrid.innerHTML = '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:8px;">No hourly data available.</div>';
      }

      // Weather alerts
      var alertsList = slotEl.querySelector('#cfw-alerts-list');
      if (alertsList && weatherData.alerts && weatherData.alerts.length) {
        var ah = '';
        for (var ai = 0; ai < weatherData.alerts.length; ai++) {
          var a = weatherData.alerts[ai];
          ah += '<div style="display:flex;align-items:flex-start;gap:8px;padding:8px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);border-radius:8px;margin-bottom:6px;">' +
            '<span style="font-size:14px;flex-shrink:0;">⚠️</span>' +
            '<div style="flex:1;min-width:0;">' +
              '<div style="font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);">' + (a.title || 'Alert') + '</div>' +
              '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + (a.description || '') + '</div>' +
            '</div>' +
          '</div>';
        }
        alertsList.innerHTML = ah;
      } else if (alertsList) {
        alertsList.innerHTML = '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);padding:6px 0;">✅ No active weather alerts for this location.</div>';
      }
    };

    // ── Fetch weather data ──────────────────────────────────────
    // Seed the shared weather cache via cachedRpc first (same pattern
    // as ConditionsWidget + ForecastWidget), then read from
    // __tdWeatherService.getWeatherData() which reads from cache.
    var _doCfwFetch = function() {
      var weather = null;
      try {
        if (typeof window !== 'undefined' && window.__tdWeatherService &&
            typeof window.__tdWeatherService.getWeatherData === 'function' &&
            loc && typeof loc.lat === 'number') {
          weather = window.__tdWeatherService.getWeatherData(loc, 'detail', 'live');
        }
      } catch (_) {}
      _renderCfw(weather);
    };

    if (loc && typeof loc.lat === 'number' &&
        typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
      window.cachedRpc('getCurrentWeather', {lat: loc.lat, lon: loc.lon, name: loc.name || ''}, 'live', false)
        .then(function() { if (slotEl && slotEl.isConnected) _doCfwFetch(); })
        .catch(function() { if (slotEl && slotEl.isConnected) _doCfwFetch(); });
    } else {
      _doCfwFetch();
    }

    var locName = '';
    try {
      if (typeof window !== 'undefined' && window.globalLocationStore &&
          typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        var flatLoc = window.globalLocationStore.getHomeLocationFlat();
        if (flatLoc && flatLoc.name) locName = flatLoc.name;
      }
    } catch (_) {}
    if (!locName) {
      try { if (typeof window !== 'undefined' && window.localStorage) locName = window.localStorage.getItem('user_location_name') || ''; } catch (_) {}
    }
    var labelLoc = (typeof props.location === 'object' && props.location)
      ? (props.location.name || '')
      : (props.location || '');
    setBind(slotEl, 'cfw-location', '📍 ' + (labelLoc || locName || 'Unknown'));
  }

  function unmountConditionsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.ConditionsFullTemplate = null;
    window.mountConditionsFull = mountConditionsFull;
    window.unmountConditionsFull = unmountConditionsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ConditionsFull', { mount: mountConditionsFull, unmount: unmountConditionsFull });
    }
  }
})();
