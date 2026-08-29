/**
 * TodayWeatherFullWidget.mjs — Extended Current Weather inspector panel.
 * ======================================================================
 *
 * Visual reskin:
 *   - Hero emoji + temperature + condition
 *   - Feels like + min/max temperature range
 *   - 3x2 metric grid (humidity, wind, UV, visibility, pressure, sunset)
 *   - Hourly forecast row
 *   - Weather alerts
 *
 * Mount contract:
 *   window.mountTodayWeatherFull(slotEl, props)
 *   window.unmountTodayWeatherFull(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ─── Self-contained widget CSS ─────────────────────────────────
  var CFW_CSS = ''
    + '.cfw-data-status{margin-bottom:8px;padding:6px 8px;border-radius:6px;color:var(--text-tertiary,#94a3b8);background:rgba(148,163,184,.08);font-size:10px;font-weight:700;}'
    + '.cfw-data-status[data-state="unavailable"]{color:var(--warning,#f59e0b);}'
    + '.cfw-data-status[data-state="ready"]{color:var(--success,#10b981);}'
    + '.cfw-panel{display:flex;flex-direction:column;gap:12px;padding:4px 0 0;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc);}'
    + '.cfw-hero{display:flex;align-items:center;gap:14px;padding:14px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius,12px);}'
    + '.cfw-hero-ico{font-size:44px;line-height:1;flex-shrink:0;width:64px;height:64px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.04);border-radius:var(--radius-sm,8px);border:1px solid rgba(255,255,255,0.07);}'
    + '.cfw-hero-body{flex:1;min-width:0;}'
    + '.cfw-hero-temp{font-family:Sora,sans-serif;font-weight:850;font-size:32px;line-height:1.1;letter-spacing:-0.5px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;transition:color 0.3s ease;display:inline-flex;align-items:baseline}'
    + '.cfw-hero-temp[data-temp-grade="freezing"]{color:#7dd3fc}'
    + '.cfw-hero-temp[data-temp-grade="cold"]{color:#60a5fa}'
    + '.cfw-hero-temp[data-temp-grade="mild"]{color:#2dd4bf}'
    + '.cfw-hero-temp[data-temp-grade="warm"]{color:#fbbf24}'
    + '.cfw-hero-temp[data-temp-grade="hot"]{color:#f87171}'
    + '.cfw-hero-desc{font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;letter-spacing:0.2px;text-transform:capitalize;}'
    + '.cfw-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px;}'
    + '.cfw-meta-left{font-size:11px;color:var(--text-secondary,#94a3b8);font-weight:600;}'
    + '.cfw-meta-left b{color:var(--text-primary,#f8fafc);font-weight:700;}'
    + '.cfw-range{font-size:11px;color:var(--text-tertiary,#64748b);font-weight:700;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.cfw-range b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '.cfw-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
    + '.cfw-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;}'
    + '.cfw-cell:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2);}'
    + '.cfw-cell-ico{font-size:18px;line-height:1;}'
    + '.cfw-cell-k{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.cfw-cell-v{font-family:Sora,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.cfw-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;}'
    + '.cfw-hourly{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;scrollbar-width:thin;}'
    + '.cfw-hourly-card{flex:1;min-width:52px;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;}'
    + '.cfw-hourly-time{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;}'
    + '.cfw-hourly-ico{font-size:16px;line-height:1;}'
    + '.cfw-hourly-temp{font-family:Sora,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);}'
    + '.cfw-alert{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:var(--radius-sm,8px);}'
    + '.cfw-alert-ico{font-size:14px;line-height:1;flex-shrink:0;}'
    + '.cfw-alert-body{flex:1;min-width:0;}'
    + '.cfw-alert-title{font-size:10px;font-weight:700;}'
    + '.cfw-alert-sub{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-top:2px;}'
    + '.cfw-alert.ok{background:linear-gradient(135deg,rgba(16,185,129,0.08),rgba(5,150,105,0.04));border:1px solid rgba(16,185,129,0.15);}'
    + '.cfw-alert.ok .cfw-alert-title{color:var(--success,#10b981);}'
    + '.cfw-alert.warn{background:linear-gradient(135deg,rgba(245,158,11,0.08),rgba(217,119,6,0.04));border:1px solid rgba(245,158,11,0.15);}'
    + '.cfw-alert.warn .cfw-alert-title{color:var(--warning,#f59e0b);}'
    + '.cfw-alert.crit{background:linear-gradient(135deg,rgba(239,68,68,0.08),rgba(220,38,38,0.04));border:1px solid rgba(239,68,68,0.15);}'
    + '.cfw-alert.crit .cfw-alert-title{color:var(--critical,#ef4444);}'
    + '.cfw-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '@media (prefers-reduced-motion:reduce){.cfw-hero,.cfw-cell{transition:none!important}}';

  // ── Icon map ──────────────────────────────────────────────────
  var ICON_MAP = {
    'Clear': '☀️', 'Clouds': '☁️', 'Rain': '🌧️', 'Drizzle': '🌦️',
    'Thunderstorm': '⛈️', 'Snow': '❄️', 'Mist': '🌫️', 'Fog': '🌫️',
    'Haze': '🌫️', 'Smoke': '🌫️', 'Dust': '🌫️', 'Sand': '🌫️'
  };

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function _tempGrade(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  function _formatTemp(t) {
    if (typeof t !== 'number' || !isFinite(t)) return '—';
    return Math.round(t) + '°';
  }

  function _resolveLocation(props) {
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

  // ─── Mount ─────────────────────────────────────────────────────
  function mountTodayWeatherFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var forceRefresh = !!props.forceRefresh;

    slotEl.innerHTML = '<style>' + CFW_CSS + '</style>' +
      '<div class="cfw-panel">' +
        '<div class="cfw-data-status" data-weather-status role="status" aria-live="polite">Loading current conditions…</div>' +
        '<div class="cfw-hero" id="cfw-hero">' +
          '<div class="cfw-hero-ico" id="cfw-hero-ico">🌡️</div>' +
          '<div class="cfw-hero-body">' +
            '<div class="cfw-hero-temp" data-temp-grade="mild" id="cfw-hero-temp">--°</div>' +
            '<div class="cfw-hero-desc" id="cfw-hero-desc">--</div>' +
          '</div>' +
        '</div>' +

        '<div class="cfw-meta-row">' +
          '<span class="cfw-meta-left">Feels like <b id="cfw-feels">--</b></span>' +
          '<span class="cfw-range">Low <b id="cfw-low">--</b> / High <b id="cfw-high">--</b></span>' +
        '</div>' +

        '<div class="cfw-grid" id="cfw-metrics">' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">💧</span><span class="cfw-cell-v" id="cfw-humidity">--%</span><span class="cfw-cell-k">Humidity</span></div>' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">💨</span><span class="cfw-cell-v" id="cfw-wind">--</span><span class="cfw-cell-k">Wind</span></div>' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">☀️</span><span class="cfw-cell-v" id="cfw-uv">--</span><span class="cfw-cell-k">UV Index</span></div>' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">👁️</span><span class="cfw-cell-v" id="cfw-vis">--</span><span class="cfw-cell-k">Visibility</span></div>' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">🔵</span><span class="cfw-cell-v" id="cfw-pressure">--</span><span class="cfw-cell-k">Pressure</span></div>' +
          '<div class="cfw-cell"><span class="cfw-cell-ico">🌅</span><span class="cfw-cell-v" id="cfw-sunset">--</span><span class="cfw-cell-k">Sunset</span></div>' +
        '</div>' +

        '<div>' +
          '<div class="cfw-section-title">Hourly Forecast</div>' +
          '<div class="cfw-hourly" id="cfw-hourly-grid"></div>' +
        '</div>' +

        '<div>' +
          '<div class="cfw-section-title">Weather Alerts</div>' +
          '<div id="cfw-alerts-list"><div class="cfw-empty">Loading…</div></div>' +
        '</div>' +
      '</div>';

    var loc = _resolveLocation(props);

    var _fetchAndRender = function() {
      var forecastData = null;
      var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
      var locTarget = loc || 'Mock City';
      try {
        if (ws && typeof ws.getWeatherData === 'function') {
          forecastData = ws.getWeatherData(locTarget, forceRefresh, 'live');
        }
      } catch (_) {}

      if (loc && typeof loc.lat === 'number' && typeof window !== 'undefined' &&
          typeof window.cachedRpc === 'function') {
        window.cachedRpc('getCurrentWeather', { lat: loc.lat, lon: loc.lon, name: loc.name || '' }, 'live', false, { forceRefresh: forceRefresh })
          .then(function(weather) {
            if (!slotEl || !slotEl.isConnected) return;
            var fc = forecastData;
            if (!fc || !fc.days) {
              try {
                if (ws && typeof ws.getWeatherData === 'function') {
                  fc = ws.getWeatherData(locTarget, forceRefresh, 'live');
                }
              } catch (_) {}
            }
            _renderCfw(slotEl, weather, fc);
          })
          .catch(function() {
            if (!slotEl || !slotEl.isConnected) return;
            _renderCfw(slotEl, forecastData ? forecastData.current : null, forecastData);
          });
      } else {
        _renderCfw(slotEl, forecastData ? forecastData.current : null, forecastData);
      }
    };

    _fetchAndRender();

    var locName = '';
    if (props && typeof props.location === 'object' && props.location.name) locName = props.location.name;
    else if (typeof props.location === 'string') locName = props.location;
    else locName = _resolveLocationName();

    var locEl = slotEl.querySelector('#cfw-location');
    if (locEl) locEl.textContent = '📍 ' + (locName || 'Unknown');
  }

  function refreshTodayWeatherFull(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) {
      if (data.weather) props.weather = data.weather;
      if (data.homeLocation) props.homeLocation = data.homeLocation;
    }
    props.forceRefresh = true;
    mountTodayWeatherFull(slotEl, props);
  }

  function _renderCfw(slotEl, weather, forecastData) {
    if (!slotEl) return;
    var statusEl = slotEl.querySelector('[data-weather-status]');
    if (statusEl) {
      var updatedAt = weather && (weather.lastUpdated || weather.updatedAt || weather.timestamp || weather.fetchedAt);
      if (updatedAt) {
        var parsedUpdatedAt = typeof updatedAt === 'number' ? updatedAt : Date.parse(updatedAt);
        if (isFinite(parsedUpdatedAt)) {
          statusEl.textContent = 'Updated ' + new Date(parsedUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } else {
          statusEl.textContent = weather ? 'Current conditions loaded' : 'Weather unavailable — showing available cached data';
        }
      } else {
        statusEl.textContent = weather ? 'Current conditions loaded' : 'Weather unavailable — showing available cached data';
      }
      statusEl.dataset.state = weather ? 'ready' : 'unavailable';
    }
    if (!weather) {
      var alertsList = slotEl.querySelector('#cfw-alerts-list');
      if (alertsList) alertsList.innerHTML = '<div class="cfw-empty">Weather data unavailable.</div>';
      return;
    }

    var cond = weather.condition || weather.desc || 'Clear';
    var iconEmoji = ICON_MAP[cond] || '⛅';

    // ── Temperature ──
    var tempVal = weather.temp;
    var tempEl = slotEl.querySelector('#cfw-hero-temp');
    if (tempEl) {
      tempEl.textContent = (tempVal != null && typeof tempVal === 'number') ? Math.round(tempVal) + '°' : '--°';
      if (typeof tempVal === 'number') tempEl.setAttribute('data-temp-grade', _tempGrade(tempVal));
    }

    var descEl = slotEl.querySelector('#cfw-hero-desc');
    if (descEl) descEl.textContent = cond;

    var icoEl = slotEl.querySelector('#cfw-hero-ico');
    if (icoEl) icoEl.textContent = iconEmoji;

    // ── Feels like ──
    var feelVal = weather.feel != null ? weather.feel : weather.feelsLike;
    var feelNum;
    if (typeof feelVal === 'number') feelNum = feelVal;
    else if (typeof feelVal === 'string') feelNum = parseFloat(feelVal.replace(/°[CF]?/i, '').trim());
    else feelNum = feelVal;
    var feelsEl = slotEl.querySelector('#cfw-feels');
    if (feelsEl) feelsEl.textContent = (feelNum != null && !isNaN(feelNum)) ? Math.round(feelNum) + '°' : '--';

    // ── Min/max: use full day peak/cold from forecastData (includes past + future blocks),
    //    then fall back to hourly scan, then current temp ──
    var low = null, high = null;
    if (forecastData && forecastData.days && forecastData.days.length > 0) {
      var d0 = forecastData.days[0];
      if (typeof d0.actualLow === 'number') low = d0.actualLow;
      if (typeof d0.actualHigh === 'number') high = d0.actualHigh;
    }
    if (high === null && typeof tempVal === 'number') high = tempVal;
    if (low === null && typeof tempVal === 'number') low = tempVal;
    var lowEl = slotEl.querySelector('#cfw-low');
    var highEl = slotEl.querySelector('#cfw-high');
    if (lowEl) lowEl.textContent = low != null ? Math.round(low) + '°' : '--';
    if (highEl) highEl.textContent = high != null ? Math.round(high) + '°' : '--';

    // ── Metrics ──
    var hum = weather.humidity;
    var wind = weather.wind;
    var uv = weather.uvi;
    var vis = weather.visibility;
    var press = weather.pressure;
    var sunset = weather.sunset || (forecastData ? forecastData.sunset : null) || weather.sunsetRaw;

    var bind = function(id, val) {
      var el = slotEl.querySelector('#' + id);
      if (el) el.textContent = val;
    };
    bind('cfw-humidity', (hum != null ? hum : '--') + '%');
    bind('cfw-wind', (wind != null ? wind : '--') + ' km/h');
    bind('cfw-uv', uv != null ? String(uv) : '--');
    bind('cfw-vis', vis != null ? String(vis) : 'N/A');
    bind('cfw-pressure', press != null ? String(press) : 'N/A');
    bind('cfw-sunset', sunset || '--');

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
          var hTime = h.time || (hi + 1) + 'h';
          hh += '<div class="cfw-hourly-card">' +
            '<div class="cfw-hourly-time">' + _esc(hTime) + '</div>' +
            '<div class="cfw-hourly-ico">' + hIcon + '</div>' +
            '<div class="cfw-hourly-temp">' + (hTemp != null ? Math.round(hTemp) + '°' : '--') + '</div>' +
          '</div>';
        }
        hourlyGrid.innerHTML = hh;
      } else {
        hourlyGrid.innerHTML = '<div class="cfw-empty">No hourly data available.</div>';
      }
    }

    // ── Weather alerts ──
    var alertsList = slotEl.querySelector('#cfw-alerts-list');
    if (alertsList) {
      var windVal = (typeof wind === 'number') ? wind : 0;
      var uviVal = (typeof uv === 'number') ? uv : 0;
      var rainVal = (typeof weather.rain === 'number') ? weather.rain : 0;
      var warnings = [];
      if (windVal > 25) warnings.push({ icon: '⚠️', title: 'High wind', sub: windVal + ' km/h gusts expected.' });
      if (uviVal > 6) warnings.push({ icon: '☀️', title: 'High UV', sub: 'Index ' + uviVal + ' — use protection.' });
      if (rainVal > 40) warnings.push({ icon: '🌧️', title: 'Rain likely', sub: rainVal + '% probability.' });

      if (warnings.length === 0) {
        alertsList.innerHTML = '' +
          '<div class="cfw-alert ok">' +
            '<span class="cfw-alert-ico">✅</span>' +
            '<div class="cfw-alert-body">' +
              '<div class="cfw-alert-title">All clear</div>' +
              '<div class="cfw-alert-sub">Conditions look favorable.</div>' +
            '</div>' +
          '</div>';
      } else {
        var cls = 'warn';
        if (windVal > 35 || rainVal > 70) cls = 'crit';
        alertsList.innerHTML = '' +
          '<div class="cfw-alert ' + cls + '">' +
            '<span class="cfw-alert-ico">' + warnings[0].icon + '</span>' +
            '<div class="cfw-alert-body">' +
              '<div class="cfw-alert-title">' + warnings.length + ' alert' + (warnings.length !== 1 ? 's' : '') + '</div>' +
              '<div class="cfw-alert-sub">' + warnings.map(function(w) { return w.sub; }).join(' · ') + '</div>' +
            '</div>' +
          '</div>';
      }
    }
  }

  function unmountTodayWeatherFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.TodayWeatherFullTemplate = null;
    window.mountTodayWeatherFull = mountTodayWeatherFull;
    window.unmountTodayWeatherFull = unmountTodayWeatherFull;
    window.refreshTodayWeatherFull = refreshTodayWeatherFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TodayWeatherFull', { mount: mountTodayWeatherFull, unmount: unmountTodayWeatherFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTodayWeatherFull, refreshTodayWeatherFull, unmountTodayWeatherFull };
