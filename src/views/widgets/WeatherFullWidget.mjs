/**
 * WeatherFullWidget.mjs — Weather Detail inspector panel.
 * ========================================================
 *
 * Renders current weather conditions with forecast in the right inspector
 * panel. Works in two modes:
 *   - No trip draft (dashboard): shows current conditions for user's location
 *   - Trip draft (active trip): shows trip-specific weather detail
 *
 * Uses app design tokens (var(--token)) instead of ActiveTripView-specific
 * CSS classes so it renders correctly in any shell context.
 *
 * Mount contract:
 *   window.mountWeatherFull(slotEl, props) -> fills slot.innerHTML + hydrates
 *     props.draft: optional trip draft override
 *     props.weatherData: optional weather data override
 *   window.unmountWeatherFull(slotEl) -> clears slot
 *
 * Reads from:
 *   - props.draft || window.atReadTripDraft() for trip context
 *   - window.__tdWeatherService for live weather data
 *   - _resolveHomeCoords for dashboard context
 */

  'use strict';

  // ─── Escaping helper ────────────────────────────────────────────────
  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  // ─── Resolve home coords from localStorage ─────────────────────────
  function _resolveHomeCoords() {
    var out = { lat: null, lon: null, name: '' };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) {
        var coord = JSON.parse(coordRaw);
        if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
          out.lat = coord.lat;
          out.lon = coord.lon;
        }
      }
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (nameRaw) out.name = String(nameRaw);
      if (out.lat !== null) return out;
    } catch (_) { /* fall through */ }
    try {
      var locRaw = window.localStorage.getItem('td_home_location');
      if (locRaw) {
        var loc = JSON.parse(locRaw);
        if (loc && typeof loc.lat === 'number' && typeof loc.lon === 'number') {
          out.lat = loc.lat;
          out.lon = loc.lon;
          if (!out.name) out.name = loc.city || loc.name || '';
        }
      }
    } catch (_) { /* swallow */ }
    return out;
  }

  // ─── Get weather data from available service ────────────────────────
  function _fetchWeatherData(draft) {
    try {
      var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
      if (ws && typeof ws.getWeatherData === 'function') {
        var origin = (draft && draft.origin) || '';
        if (!origin && typeof window.localStorage !== 'undefined') {
          try {
            var dRaw = window.localStorage.getItem('td_shell_designer_draft');
            if (dRaw) {
              var d = JSON.parse(dRaw);
              if (d && d.origin) origin = d.origin;
            }
          } catch (_) {}
        }
        var source = (draft && draft.forecastSource) || 'live';
        return ws.getWeatherData(origin || 'Mock City', false, source);
      }
    } catch (_) {}
    // Fallback: read from cached lastApiResult
    try {
      if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.weather) {
        return window.lastApiResult.weather;
      }
    } catch (_) {}
    return null;
  }

  // ─── Demo / API-key strategy (mirrors ForecastWidget) ───────────────
  // When the weather provider has no configured key (or no live data came
  // back), the panel shows honest "Demo data" labeling + an Add API key
  // CTA that jumps straight to the API-key configuration (right panel).
  // Detection goes through the canonical PluginKeyAvailability status seam
  // — no raw key is ever read by this widget.
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  function _demoReason(wx) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    // A missing/stale reading is a data gap, not demo data (user request
    // 2026-11-25): the status line already says what is unavailable, and the
    // demo banner's API-key CTA would misdiagnose it.
    return null;
  }

  function _openApiKeys() {
    // User request: "Add API key" lands the user directly on the relevant
    // API-key configuration right panel (Preferences → API Keys → provider
    // form). The shared DemoDataDialog module owns that deep-link; fall back
    // to the legacy modal path when the module isn't loaded.
    if (typeof window !== 'undefined' && window.DemoDataDialog &&
        typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
        return;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector &&
          typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  function _demoBannerHtml(reason) {
    if (!reason) return '';
    var msg = reason === 'api-key'
      ? _t('widget.forecast.demo.apiKey', 'Add an OpenWeather API key to unlock live forecasts.')
      : _t('widget.forecast.demo.unavailable', 'Live forecast is unavailable right now. Sample data is shown.');
    var action = reason === 'api-key'
      ? _t('widget.forecast.demo.action.apiKey', 'Add API key')
      : '';
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;margin-bottom:12px;border-radius:10px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);font-size:10px;font-weight:600;color:#fcd34d;">' +
      '<span>🎭 ' + msg + '</span>' +
      // margin:0 neutralizes the legacy _forms.css `button { margin-top: 25px }`
      // leak (AGENTS.md §5.2) so the Add API key CTA stays centered in the
      // demo banner row — mirrors the shared .panel-view-chip fix.
      (action ? '<button type="button" data-wf-demo-action="apikeys" style="margin:0;padding:4px 10px;border-radius:6px;border:1px solid rgba(245,158,11,0.4);background:rgba(245,158,11,0.12);color:#fcd34d;font-size:9px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s;">' + action + '</button>' : '') +
    '</div>';
  }

  // ─── Compute next 4 days ────────────────────────────────────────────
  function _nextDayNames() {
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var out = [];
    var now = new Date();
    for (var i = 0; i < 4; i++) {
      var d = new Date(now);
      d.setDate(d.getDate() + i);
      out.push(days[d.getDay()]);
    }
    return out;
  }

  // ─── Build current conditions block ──────────────────────────────────
  function _buildCurrentHtml(wx, draft) {
    if (!wx || !wx.current) {
      return '' +
        '<div style="display:flex;align-items:center;gap:14px;padding:14px 0;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));margin-bottom:12px;">' +
          '<span style="font-size:40px;line-height:1;flex-shrink:0;">⛅</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-size:13px;font-weight:600;color:var(--text-primary,#f8fafc);">' + (draft ? _esc(draft.origin || ((window.globalT&&window.globalT('dashboard.widget.weather.tripLocation','Trip location'))||'Trip location')) : ((window.globalT&&window.globalT('dashboard.widget.weather.yourLocation','Your location'))||'Your location')) + '</div>' +
            '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">' + ((window.globalT&&window.globalT('dashboard.widget.weather.fetchingConditions','Fetching live conditions…'))||'Fetching live conditions…') + '</div>' +
          '</div>' +
        '</div>';
    }

    var c = wx.current;
    var temp = (typeof c.temp === 'number') ? Math.round(c.temp) + '°C' : (c.temp || '--°C');
    var lo = (typeof c.lo === 'number') ? '/ ' + Math.round(c.lo) + '°C' : (c.lo || '');
    var wind = (typeof c.wind === 'number') ? c.wind + ' km/h' : (c.wind || '--');
    var rain = (typeof c.rain === 'number') ? c.rain + '%' : (c.rain || '--');
    var uvi = (typeof c.uvi === 'number') ? String(c.uvi) : (c.uvi || '--');
    var icon = wx.icon || '⛅';

    var _feelNum = function (v) {
      if (typeof v === 'number' && isFinite(v)) return Math.round(v);
      if (typeof v === 'string') { var m = v.match(/-?\d+(?:[.,]\d+)?/); if (m) return Math.round(parseFloat(m[0].replace(',', '.'))); }
      return null;
    };
    var airN = _feelNum(c.temp);
    var providerFeelN = _feelNum((c.feel != null ? c.feel : (c.feelsC != null ? c.feelsC : (c.feels_like != null ? c.feels_like : (c.main && c.main.feels_like)))));
    var activeN = _feelNum(c.effectiveC);
    var feelMode = 'tripdialer';
    try { if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') feelMode = 'openweather'; } catch (_) {}
    var showActive = feelMode === 'tripdialer' && activeN != null;
    var feelLabel = showActive ? 'Real feel' : 'feels like';
    var feelValue = showActive ? activeN : (providerFeelN != null ? providerFeelN : activeN);
    var feelHtml = '';
    if (feelValue != null) {
      if (showActive) {
        var explain = encodeURIComponent(JSON.stringify({ airC: airN, feelsC: providerFeelN, activeC: activeN, effectiveMeta: c.effectiveMeta || null }));
        feelHtml = '<span class="wfw-feel-badge" data-feel-kind="active" data-feel-explain="' + explain + '" role="button" tabindex="0" aria-label="' + _esc(_t('widget.weatherFull.feelAria', 'Trip Dialed Real Feel: {temp}°. Tap to learn why.').replace('{temp}', String(feelValue))) + '" title="' + _esc(_t('widget.weatherFull.feelTitle', 'Tap to learn why this is the Trip Dialed Real Feel temperature')) + '" style="cursor:pointer;border-bottom:1px dotted rgba(148,163,184,0.45);">' + _esc(feelLabel) + ' ' + feelValue + '°C</span>';
      } else {
        feelHtml = '<span class="wfw-feel-badge">' + _esc(feelLabel) + ' ' + feelValue + '°C</span>';
      }
    } else {
      feelHtml = '<span class="wfw-feel-badge">feels like --</span>';
    }

    return '' +
      '<div style="display:flex;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));margin-bottom:12px;">' +
        '<span style="font-size:44px;line-height:1;flex-shrink:0;">' + _esc(icon) + '</span>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="display:flex;align-items:baseline;gap:6px;">' +
            '<span style="font-size:26px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;letter-spacing:-0.5px;">' + _esc(temp) + ' </span>' +
            (lo ? '<span style="font-size:14px;font-weight:600;color:var(--text-tertiary,#64748b);">' + _esc(lo) + '</span>' : '') +
          '</div>' +
          '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:1px;">' + feelHtml + ' · wind ' + _esc(wind) + '</div>' +
        '</div>' +
      '</div>' +

      // Meta cells
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px;">' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">Wind</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + _esc(wind) + '</span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">Rain</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + _esc(rain) + '</span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">UV</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + _esc(uvi) + '</span>' +
        '</div>' +
      '</div>';
  }

  // ─── Build forecast days ────────────────────────────────────────────
  function _buildForecastHtml(wx) {
    var days = _nextDayNames();
    var html = '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:14px;">';

    if (!wx || !wx.current) {
      // Placeholder forecast
      for (var pi = 0; pi < 4; pi++) {
        html += '' +
          '<div style="display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 4px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));">' +
            '<span style="font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;">' + _esc(days[pi]) + '</span>' +
            '<span style="font-size:18px;line-height:1;opacity:0.4;">--</span>' +
            '<span style="font-size:9px;font-weight:600;color:var(--text-tertiary,#64748b);">--°</span>' +
          '</div>';
      }
      html += '</div>';
      return html;
    }

    // Use daily forecast or generate synthetic data
    var forecast = (wx.daily && wx.daily.length >= 4) ? wx.daily.slice(0, 4) : null;
    var fIcons = ['☀️', '⛅', '🌤️', '🌦️'];

    for (var di = 0; di < 4; di++) {
      var dayHigh, dayLow, dayIcon;
      if (forecast && forecast[di]) {
        dayHigh = (typeof forecast[di].high === 'number') ? Math.round(forecast[di].high) : '--';
        dayLow = (typeof forecast[di].low === 'number') ? Math.round(forecast[di].low) : '--';
        dayIcon = forecast[di].icon || fIcons[di];
      } else {
        // Generate synthetic data from current
        var baseTemp = (wx.current && typeof wx.current.temp === 'number') ? wx.current.temp : 15;
        dayHigh = baseTemp + [3, 6, 2, -2][di];
        dayLow = (wx.current && typeof wx.current.lo === 'number') ? wx.current.lo + [3, 5, 1, -3][di] : baseTemp - 5 + [3, 5, 1, -3][di];
        dayIcon = fIcons[di % fIcons.length];
      }

      html += '' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:3px;padding:10px 4px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));">' +
          '<span style="font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;">' + _esc(days[di]) + '</span>' +
          '<span style="font-size:18px;line-height:1;">' + _esc(dayIcon) + '</span>' +
          '<span style="font-size:9px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Sora\',sans-serif;">' + dayHigh + '°</span>' +
          '<span style="font-size:8px;font-weight:600;color:var(--text-tertiary,#64748b);">' + dayLow + '°</span>' +
        '</div>';
    }
    html += '</div>';
    return html;
  }

  // ─── Build dry/wet warning banner ──────────────────────────────────
  function _buildWarningsHtml(wx) {
    if (!wx || !wx.current) return '';

    var c = wx.current;
    var windVal = (typeof c.wind === 'number') ? c.wind : 0;
    var uviVal = (typeof c.uvi === 'number') ? c.uvi : 0;
    var rainVal = (typeof c.rain === 'number') ? c.rain : 0;

    // Precipitation AMOUNT (mm per 3h block) — the half a probability cannot
    // state. "12 mm / 3h — heavy" is what decides the shell + pack liner;
    // "60% chance" alone left a soaking block looking like a shower.
    function _mm(v) { return (Math.round(v * 10) / 10) + ''; }
    function _heavyWord(mm) {
      if (mm < 1) return 'light';
      if (mm < 5) return 'rain';
      if (mm < 10) return 'heavy';
      return 'very heavy';
    }
    var precipMm = (typeof c.precipMm === 'number' && isFinite(c.precipMm)) ? c.precipMm : null;
    var snowMm = (typeof c.snowMm === 'number' && isFinite(c.snowMm)) ? c.snowMm : null;
    var visM = (typeof c.visibility === 'number' && isFinite(c.visibility)) ? c.visibility : null;

    var warnings = [];
    if (windVal > 25) warnings.push('High wind (' + windVal + ' km/h gusts)');
    if (uviVal > 6) warnings.push('High UV (index ' + uviVal + ')');
    if (rainVal > 40) warnings.push('Rain (' + rainVal + '% probability)');
    // Amount line, separate from the probability: both can be true, and a
    // heavy block at low probability is the case this exists for.
    if (precipMm != null && precipMm >= 1) {
      warnings.push('Rain amount ' + _mm(precipMm) + ' mm / 3h \u2014 ' + _heavyWord(precipMm));
    }
    if (snowMm != null && snowMm >= 1) {
      warnings.push('Snow ' + _mm(snowMm) + ' mm / 3h \u2014 traction advised');
    }
    if (visM != null && visM < 1000) {
      warnings.push('Fog (visibility ' + Math.round(visM) + ' m)');
    }

    if (warnings.length === 0) {
      return '' +
        '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(16,185,129,0.08),rgba(5,150,105,0.04));border:1px solid rgba(16,185,129,0.15);">' +
          '<span style="font-size:12px;line-height:1;flex-shrink:0;">✅</span>' +
          '<div style="flex:1;min-width:0;">' +
            '<span style="font-size:10px;font-weight:700;color:var(--accent-green,#10b981);">All clear</span>' +
            '<span style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-left:4px;">— conditions look favorable.</span>' +
          '</div>' +
        '</div>';
    }

    var icon = windVal > 25 ? '⚠️' : '🌧️';
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var color = _WG.windColor
      ? 'var(--' + (_WG.windGrade && _WG.windGrade(windVal) === 'wx-extreme' ? 'critical' : 'warning') + ',' + _WG.windColor(windVal) + ')'
      : (windVal > 25 ? 'var(--critical,#ef4444)' : 'var(--warning,#f59e0b)');
    return '' +
      '<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(239,68,68,0.08),rgba(245,158,11,0.04));border:1px solid rgba(239,68,68,0.15);">' +
        '<span style="font-size:12px;line-height:1.3;flex-shrink:0;">' + icon + '</span>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:10px;font-weight:700;color:' + color + ';">' + warnings.length + ' alert' + (warnings.length !== 1 ? 's' : '') + ':</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-top:2px;">' + _esc(warnings.join(' · ')) + '.</div>' +
        '</div>' +
      '</div>';
  }

  // ─── PR-AT.1 card styles (design tokens, wf- prefix) ─────────────
  var WF_P1_CSS = ''
    + '.wf-alp,.wf-tl{display:flex;flex-direction:column;gap:10px;padding:14px;margin-top:14px;border-radius:var(--radius,12px);background:linear-gradient(180deg,rgba(255,255,255,0.03),rgba(255,255,255,0.01));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));}'
    + '.wf-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}'
    + '.wf-card-title{font-family:Sora,sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);letter-spacing:0.2px;}'
    + '.wf-card-badge{font-size:8px;font-weight:900;letter-spacing:0.6px;text-transform:uppercase;padding:2px 7px;border-radius:999px;}'
    + '.wf-card-badge.cyan{color:#22d3ee;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);}'
    + '.wf-card-badge.amber{color:#fbbf24;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);}'
    + '.wf-card-badge.critical{color:#fca5a5;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);}'
    + '.wf-mono-chip{font-family:var(--font-mono,ui-monospace,monospace);font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.05);padding:2px 8px;border-radius:4px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));}'
    // Alpine dual-station grid
    + '.wf-alp-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}'
    + '.wf-alp-box{padding:12px;border-radius:var(--radius-sm,10px);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.02);}'
    + '.wf-alp-box.base{border-color:rgba(56,189,248,0.18);}'
    + '.wf-alp-box.summit{border-color:rgba(245,158,11,0.22);}'
    + '.wf-alp-box-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;}'
    + '.wf-alp-box-head .k{font-size:10.5px;font-weight:800;color:var(--text-secondary,#94a3b8);}'
    + '.wf-tag{font-size:8px;font-weight:900;letter-spacing:0.5px;text-transform:uppercase;padding:1px 6px;border-radius:999px;}'
    + '.wf-tag.green{color:#34d399;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.3);}'
    + '.wf-tag.amber{color:#fbbf24;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.3);}'
    + '.wf-alp-temp{font-family:Sora,sans-serif;font-size:26px;font-weight:850;line-height:1;color:#38bdf8;margin-bottom:8px;font-variant-numeric:tabular-nums;}'
    + '.wf-alp-temp.warm{color:#fcd34d;}'
    + '.wf-alp-chill{font-size:10px;font-weight:600;color:var(--text-secondary,#94a3b8);margin-bottom:8px;}'
    + '.wf-alp-chill strong{color:var(--text-primary,#f8fafc);font-family:var(--font-mono,ui-monospace,monospace);}'
    + '.wf-alp-pills{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;}'
    + '.wf-alp-pill{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);}'
    + '.wf-alp-pill .pl{font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);}'
    + '.wf-alp-pill .pv{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;}'
    + '.wf-alp-pill .pv.ok{color:#34d399;}'
    + '.wf-alp-pill .pv.warn{color:#fbbf24;}'
    + '.wf-alp-advisory{font-size:10px;font-weight:700;color:#fca5a5;margin-top:8px;line-height:1.4;}'
    // Scrubber + chips
    + '.wf-alp-controls{margin-top:4px;}'
    + '.wf-alp-scrub-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}'
    + '.wf-alp-scrub-lbl{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.wf-alp-scrub-row input[type=range]{flex:1;min-width:120px;accent-color:var(--accent,#06b6d4);margin:0;}'
    + '.wf-alp-chips{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;}'
    + '.wf-alp-chip{margin:0;padding:4px 10px;font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:999px;cursor:pointer;transition:all 0.15s ease;}'
    + '.wf-alp-chip:hover{color:var(--text-primary,#f8fafc);border-color:rgba(6,182,212,0.4);background:rgba(6,182,212,0.08);}'
    + '.wf-alp-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wf-alp-toggle-row{margin-top:8px;}'
    + '.wf-alp-view-btn{margin:0;padding:5px 12px;font-size:9.5px;font-weight:800;color:#22d3ee;background:rgba(6,182,212,0.08);border:1px solid rgba(6,182,212,0.28);border-radius:7px;cursor:pointer;transition:background 0.15s ease;}'
    + '.wf-alp-view-btn:hover{background:rgba(6,182,212,0.16);}'
    + '.wf-alp-view-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wf-alp-profile{margin-top:8px;}'
    + '.wf-alp-profile[hidden]{display:none;}'
    + '.wf-alp-svg{width:100%;height:100px;display:block;background:linear-gradient(180deg,rgba(6,182,212,0.05),rgba(7,11,20,0.6));border-radius:10px;border:1px solid rgba(255,255,255,0.07);}'
    + '.wf-alp-marker{transition:cx 0.2s ease,cy 0.2s ease;}'
    // 24h timeline
    + '.wf-tl{gap:12px;}'
    + '.wf-day-selector{display:flex;gap:6px;flex-wrap:wrap;}'
    + '.wf-day-tab{margin:0;padding:6px 12px;font-size:10px;font-weight:800;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;cursor:pointer;transition:all 0.15s ease;}'
    + '.wf-day-tab.active{color:#22d3ee;background:rgba(6,182,212,0.12);border-color:rgba(6,182,212,0.35);}'
    + '.wf-day-tab:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wf-glance-hud{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}'
    + '.wf-glance{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));}'
    + '.wf-glance .ic{font-size:16px;line-height:1;}'
    + '.wf-glance .lbl{font-size:8px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-tertiary,#64748b);}'
    + '.wf-glance .val{font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;margin-top:2px;}'
    + '.wf-glance.depart .lbl{color:#34d399;}'
    + '.wf-glance.camp .lbl{color:#a78bfa;}'
    + '.wf-glance.cold .val{color:#7dd3fc;}'
    + '.wf-glance.hot .val{color:#fbbf24;}'
    + '.wf-glance .at{font-size:9px;font-weight:600;color:var(--text-tertiary,#64748b);}'
    + '.wf-tl-wrap{position:relative;margin-top:4px;}'
    + '.wf-trek-band{position:absolute;top:8px;bottom:44%;left:27%;right:24%;background:linear-gradient(180deg,rgba(6,182,212,0.14),rgba(6,182,212,0.05));border:1px dashed rgba(6,182,212,0.3);border-radius:6px;display:flex;align-items:center;justify-content:center;pointer-events:none;}'
    + '.wf-trek-band .lbl{font-size:8.5px;font-weight:800;letter-spacing:0.5px;color:rgba(103,232,249,0.85);text-transform:uppercase;}'
    + '.wf-tl-pin{position:absolute;top:2px;z-index:2;font-size:8.5px;font-weight:900;padding:2px 7px;border-radius:999px;pointer-events:none;white-space:nowrap;}'
    + '.wf-tl-pin.dep{color:#34d399;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.4);}'
    + '.wf-tl-pin.camp{color:#c4b5fd;background:rgba(139,92,246,0.16);border:1px solid rgba(139,92,246,0.4);}'
    + '.wf-curve-dot{position:absolute;width:8px;height:8px;border-radius:50%;pointer-events:none;z-index:2;}'
    + '.wf-curve-dot.cold{background:#7dd3fc;box-shadow:0 0 8px rgba(125,211,252,0.8);}'
    + '.wf-curve-dot.hot{background:#fbbf24;box-shadow:0 0 8px rgba(251,191,36,0.8);}'
    + '.wf-tl-svg{width:100%;height:88px;display:block;}'
    + '.wf-tl-line{transition:stroke-dashoffset 0.3s ease;}'
    + '.wf-hourly-grid{display:grid;grid-template-columns:repeat(24,minmax(34px,1fr));gap:2px;margin-top:6px;overflow-x:auto;padding-bottom:4px;}'
    + '.wf-tl-hour{display:flex;flex-direction:column;align-items:center;gap:1px;padding:4px 2px;border-radius:6px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);cursor:pointer;}'
    + '.wf-tl-hour:hover,.wf-tl-hour:focus-visible{background:rgba(6,182,212,0.1);border-color:rgba(6,182,212,0.35);outline:none;}'
    + '.wf-tl-hour.dep{border-color:rgba(16,185,129,0.45);}'
    + '.wf-tl-hour.camp{border-color:rgba(139,92,246,0.45);}'
    + '.wf-tl-h-time{font-size:7.5px;font-weight:800;color:var(--text-tertiary,#64748b);}'
    + '.wf-tl-h-ico{font-size:11px;line-height:1;}'
    + '.wf-tl-h-temp{font-size:9px;font-weight:800;color:var(--text-primary,#f8fafc);}'
    + '.wf-tl-h-rain{font-size:8px;color:#38bdf8;font-weight:700;}'
    + '.wf-tl-h-gust{font-size:8px;color:var(--warning,#f59e0b);font-weight:700;}'
    + '.wf-scrub-hud{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));font-size:9.5px;font-weight:600;color:var(--text-secondary,#94a3b8);}'
    + '.wf-scrub-hud strong{color:var(--text-primary,#f8fafc);}'
    + '.wf-status{margin-left:auto;font-size:8px;font-weight:900;letter-spacing:0.6px;text-transform:uppercase;color:#22d3ee;background:rgba(6,182,212,0.12);padding:2px 8px;border-radius:999px;border:1px solid rgba(6,182,212,0.3);}'
    + '@media (max-width:520px){.wf-alp-grid{grid-template-columns:1fr}.wf-glance-hud{grid-template-columns:repeat(2,1fr)}}'
    + '@media (prefers-reduced-motion:reduce){.wf-tl-line,.wf-alp-marker{transition:none!important}}';

  // ═══════════════════════════════════════════════════════════════════
  // PR-AT.1 — Alpine Conditions & Summit Lapse Rate engine
  // ═══════════════════════════════════════════════════════════════════
  // Deterministic, dependency-free formulas (mockup contract):
  //   ELR lapse:         ΔT = -6.5°C per 1000 m
  //   Barometric P:      1013.25 * (1 - 2.25577e-5*h)^5.25588 (h in m)
  //   Effective O2:      P(h) / 1013.25 (fraction of sea-level O2)
  //   Wind chill (C, km/h): 13.12 + 0.6215*T - 11.37*v^0.16 + 0.3965*T*v^0.16
  // All helpers exposed for unit tests through the rendered bindings; no
  // new window.* globals (ActiveTripView/AGENTS.md §4.6 boundary).
  function _wfNum(v, dflt) {
    var n = Number(v);
    return (typeof v === 'number' && isFinite(n)) ? n : dflt;
  }

  function _wfPressureAt(elev) {
    var e = _wfNum(elev, 0);
    return 1013.25 * Math.pow(1 - 2.25577e-5 * e, 5.25588);
  }

  function _wfO2At(elev) {
    return Math.max(0, Math.min(100, Math.round(100 * _wfPressureAt(elev) / 1013.25)));
  }

  function _wfWindChill(tempC, windKmh) {
    var t = _wfNum(tempC, 10);
    var v = _wfNum(windKmh, 0);
    // Standard metric wind-chill domain: T at or below 10°C and wind at least 4.8 km/h.
    if (t > 10 || v < 4.8) return t;
    return 13.12 + 0.6215 * t - 11.37 * Math.pow(v, 0.16) + 0.3965 * t * Math.pow(v, 0.16);
  }

  function _wfElrDelta(e0, e1) {
    return -6.5 * (_wfNum(e1, 0) - _wfNum(e0, 0)) / 1000;
  }

  // Elevation (m) at which the lapse-adjusted temperature reaches 0°C.
  function _wfFreezeElev(baseElev, baseTemp) {
    var be = _wfNum(baseElev, 1420);
    var bt = _wfNum(baseTemp, 16);
    if (bt <= 0) return be;
    return Math.round(be + (bt / 6.5) * 1000);
  }

  function _wfAlpineContext(draft, wx, props) {
    props = props || {};
    var c = (wx && wx.current) || {};
    var baseElev = _wfNum(props.baseElevation, 1420);
    var summitElev = _wfNum(props.summitElevation, 3240);
    if (summitElev <= baseElev) summitElev = baseElev + 100;
    var baseTemp = _wfNum(c.temp, 16);
    var baseWind = _wfNum(c.wind, 14);
    var summitWind = Math.max(24, Math.round(baseWind * 3));
    return {
      baseElev: baseElev, summitElev: summitElev,
      baseTemp: baseTemp, baseWind: baseWind,
      summitWind: summitWind,
      basePressure: Math.round(_wfPressureAt(baseElev)),
      summitPressure: Math.round(_wfPressureAt(summitElev)),
      baseO2: _wfO2At(baseElev), summitO2: _wfO2At(summitElev),
      summitTemp: baseTemp + _wfElrDelta(baseElev, summitElev),
      freezeElev: _wfFreezeElev(baseElev, baseTemp),
      region: (draft && (draft.region || draft.origin)) || ''
    };
  }

  // Card 1 markup — dual telemetry stations + altitude scrubber + toggleable
  // mountain profile (isotherm boundary). All dynamic cells carry ids so the
  // hydrator can re-render them without rebuilding the whole card.
  function _wfAlpineHtml(ctx) {
    var gain = ctx.summitElev - ctx.baseElev;
    var freezesBelow = ctx.freezeElev > ctx.baseElev && ctx.freezeElev < ctx.summitElev;
    return '<div class="wf-alp">' +
      '<div class="wf-card-head">' +
        '<span class="wf-card-title">⛰️ Alpine Conditions &amp; Summit Lapse Rate</span>' +
        '<span class="wf-card-badge cyan">LAPSE ENGINE</span>' +
        '<span class="wf-mono-chip">ELR: -6.5°C / 1,000m</span>' +
        '<span class="wf-card-badge critical" id="wf-alp-freeze">' + (freezesBelow ? '❄️ FREEZE: ' + ctx.freezeElev.toLocaleString() + 'M' : '❄️ NO FREEZE ON ROUTE') + '</span>' +
      '</div>' +
      '<div class="wf-alp-grid" id="wf-alp-tele">' +
        // Base station
        '<div class="wf-alp-box base">' +
          '<div class="wf-alp-box-head"><span class="k">🌲 Trailhead Base (<span id="wf-alp-base-elev">' + ctx.baseElev.toLocaleString() + 'm</span>)</span><span class="wf-tag green">VALLEY</span></div>' +
          '<div class="wf-alp-temp" id="wf-alp-base-temp">' + ctx.baseTemp.toFixed(1) + '°C</div>' +
          '<div class="wf-alp-pills">' +
            '<span class="wf-alp-pill"><span class="pl">Wind</span><span class="pv" id="wf-alp-base-wind">' + ctx.baseWind + ' km/h</span></span>' +
            '<span class="wf-alp-pill"><span class="pl">Pressure</span><span class="pv" id="wf-alp-base-press">' + ctx.basePressure + ' hPa</span></span>' +
            '<span class="wf-alp-pill"><span class="pl">Eff. O₂</span><span class="pv ok" id="wf-alp-base-o2">' + ctx.baseO2 + '%</span></span>' +
          '</div>' +
        '</div>' +
        // Target altitude station
        '<div class="wf-alp-box summit">' +
          '<div class="wf-alp-box-head"><span class="k">⛰️ Target Altitude (<span id="wf-alp-summit-elev">' + ctx.summitElev.toLocaleString() + 'm</span>)</span><span class="wf-tag amber" id="wf-alp-summit-delta">' + _wfElrDelta(ctx.baseElev, ctx.summitElev).toFixed(1) + '°C Δ</span></div>' +
          '<div class="wf-alp-temp warm" id="wf-alp-summit-temp">' + ctx.summitTemp.toFixed(1) + '°C</div>' +
          '<div class="wf-alp-chill">❄️ Apparent Wind Chill: <strong id="wf-alp-chill">' + _wfWindChill(ctx.summitTemp, ctx.summitWind).toFixed(1) + '°C</strong></div>' +
          '<div class="wf-alp-pills">' +
            '<span class="wf-alp-pill"><span class="pl">Gusts</span><span class="pv warn" id="wf-alp-summit-wind">' + ctx.summitWind + ' km/h</span></span>' +
            '<span class="wf-alp-pill"><span class="pl">Pressure</span><span class="pv" id="wf-alp-summit-press">' + ctx.summitPressure + ' hPa</span></span>' +
            '<span class="wf-alp-pill"><span class="pl">Eff. O₂</span><span class="pv warn" id="wf-alp-summit-o2">' + ctx.summitO2 + '%</span></span>' +
          '</div>' +
          '<div class="wf-alp-advisory" id="wf-alp-advisory">' + (freezesBelow ? '⚠️ Frost hazard above ' + ctx.freezeElev.toLocaleString() + 'm' : '🟢 No frost risk on route') + '</div>' +
        '</div>' +
      '</div>' +
      // Altitude scrubber + quick chips
      '<div class="wf-alp-controls">' +
        '<div class="wf-alp-scrub-row">' +
          '<label for="wf-alp-scrub" class="wf-alp-scrub-lbl">🏔️ ' + _esc(_t('widget.weatherFull.targetAltitude', 'Target altitude')) + '</label>' +
          '<input type="range" id="wf-alp-scrub" min="' + ctx.baseElev + '" max="' + ctx.summitElev + '" step="10" value="' + ctx.summitElev + '" aria-label="' + _esc(_t('widget.weatherFull.targetAltitudeScrubber', 'Target altitude scrubber')) + '">' +
          '<span class="wf-mono-chip" id="wf-alp-gain">+' + gain.toLocaleString() + 'm gain (Δ ' + _wfElrDelta(ctx.baseElev, ctx.summitElev).toFixed(1) + '°C)</span>' +
        '</div>' +
        '<div class="wf-alp-chips" role="group" aria-label="' + _esc(_t('widget.weatherFull.quickAltitudeTargets', 'Quick altitude targets')) + '">' +
          '<button type="button" class="wf-alp-chip" data-wf-alp-chip="' + Math.round(ctx.baseElev + (ctx.summitElev - ctx.baseElev) * 0.25) + '">' + _esc(_t('widget.weatherFull.valley', 'Valley')) + '</button>' +
          '<button type="button" class="wf-alp-chip" data-wf-alp-chip="' + Math.round(ctx.baseElev + (ctx.summitElev - ctx.baseElev) * 0.5) + '">' + _esc(_t('widget.weatherFull.midCamp', 'Mid-Camp')) + '</button>' +
          '<button type="button" class="wf-alp-chip" data-wf-alp-chip="' + Math.round(ctx.baseElev + (ctx.summitElev - ctx.baseElev) * 0.75) + '">' + _esc(_t('widget.weatherFull.highPass', 'High Pass')) + '</button>' +
          '<button type="button" class="wf-alp-chip" data-wf-alp-chip="' + ctx.summitElev + '">' + _esc(_t('widget.weatherFull.summit', 'Summit')) + '</button>' +
        '</div>' +
      '</div>' +
      // Toggleable mountain profile + isotherm view
      '<div class="wf-alp-toggle-row">' +
        '<button type="button" class="wf-alp-view-btn" id="wf-alp-toggle" aria-expanded="false">🏔️ ' + _esc(_t('widget.weatherFull.showMountainProfile', 'Show Mountain Profile')) + '</button>' +
      '</div>' +
      '<div class="wf-alp-profile" id="wf-alp-profile" hidden>' +
        '<svg viewBox="0 0 600 110" class="wf-alp-svg" preserveAspectRatio="none" role="img" aria-label="' + _esc(_t('widget.weatherFull.elevationProfileAria', 'Elevation profile from {from} m to {to} m with freezing isotherm').replace('{from}', ctx.baseElev.toLocaleString()).replace('{to}', ctx.summitElev.toLocaleString())) + '">' +
          '<defs>' +
            '<linearGradient id="wf-mtn-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(6,182,212,0.35)"/><stop offset="100%" stop-color="rgba(7,11,20,0.95)"/></linearGradient>' +
            '<linearGradient id="wf-ridge-grad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#10b981"/><stop offset="45%" stop-color="#06b6d4"/><stop offset="75%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#ef4444"/></linearGradient>' +
          '</defs>' +
          '<path class="wf-alp-area" d="M 0,105 Q 150,95 300,55 T 600,8 L 600,110 L 0,110 Z" fill="url(#wf-mtn-grad)"/>' +
          '<path class="wf-alp-ridge" d="M 0,105 Q 150,95 300,55 T 600,8" fill="none" stroke="url(#wf-ridge-grad)" stroke-width="2.5" stroke-linecap="round"/>' +
          '<line class="wf-alp-isotherm" id="wf-alp-isotherm" x1="0" x2="600" y1="40" y2="40" stroke="rgba(56,189,248,0.55)" stroke-width="1" stroke-dasharray="4 3"/>' +
          '<text class="wf-alp-isotherm-lbl" id="wf-alp-isotherm-lbl" x="6" y="35" fill="#7dd3fc" font-size="8">0°C isotherm · ' + (freezesBelow ? ctx.freezeElev.toLocaleString() + 'm' : '—') + '</text>' +
          '<circle class="wf-alp-marker" id="wf-alp-marker" cx="300" cy="55" r="4" fill="#fcd34d" stroke="#0f172a" stroke-width="1.5"/>' +
        '</svg>' +
      '</div>' +
    '</div>';
  }

  // Re-render the target station + profile marker for a scrubber/chip value.
  function _wfRenderAlpineTarget(slotEl, ctx, targetElev) {
    var te = Math.min(ctx.summitElev, Math.max(ctx.baseElev, Math.round(_wfNum(targetElev, ctx.summitElev))));
    var delta = _wfElrDelta(ctx.baseElev, te);
    var tTemp = ctx.baseTemp + delta;
    var tWind = Math.max(24, Math.round(ctx.baseWind * 3));
    var freeze = _wfFreezeElev(ctx.baseElev, ctx.baseTemp);
    var gain = te - ctx.baseElev;
    function set(id, v) {
      var el = slotEl.querySelector ? slotEl.querySelector('#' + id) : null;
      if (el && 'textContent' in el) { try { el.textContent = v; } catch (_) {} }
    }
    set('wf-alp-summit-elev', te.toLocaleString() + 'm');
    set('wf-alp-summit-delta', delta.toFixed(1) + '°C Δ');
    set('wf-alp-summit-temp', tTemp.toFixed(1) + '°C');
    set('wf-alp-chill', _wfWindChill(tTemp, tWind).toFixed(1) + '°C');
    set('wf-alp-summit-wind', tWind + ' km/h');
    set('wf-alp-summit-press', Math.round(_wfPressureAt(te)) + ' hPa');
    set('wf-alp-summit-o2', _wfO2At(te) + '%');
    set('wf-alp-gain', '+' + gain.toLocaleString() + 'm gain (Δ ' + delta.toFixed(1) + '°C)');
    set('wf-alp-freeze', (freeze > ctx.baseElev && freeze < ctx.summitElev)
      ? '❄️ FREEZE: ' + freeze.toLocaleString() + 'M' : '❄️ NO FREEZE ON ROUTE');
    set('wf-alp-advisory', (freeze > ctx.baseElev && freeze < ctx.summitElev)
      ? '⚠️ Frost hazard above ' + freeze.toLocaleString() + 'm' : '🟢 No frost risk on route');
    var pct = (te - ctx.baseElev) / (ctx.summitElev - ctx.baseElev);
    var isoPct = (freeze - ctx.baseElev) / (ctx.summitElev - ctx.baseElev);
    var isoTxt = slotEl.querySelector ? slotEl.querySelector('#wf-alp-isotherm-lbl') : null;
    if (isoTxt && 'textContent' in isoTxt) { try { isoTxt.textContent = '0°C isotherm · ' + (freeze > ctx.baseElev && freeze < ctx.summitElev ? freeze.toLocaleString() + 'm' : '—'); } catch (_) {} }
    var isoLine = slotEl.querySelector ? slotEl.querySelector('#wf-alp-isotherm') : null;
    if (isoLine && isoLine.setAttribute) {
      var isoY = Math.max(8, Math.min(102, 105 - isoPct * 97));
      try { isoLine.setAttribute('y1', String(isoY)); isoLine.setAttribute('y2', String(isoY)); } catch (_) {}
    }
    var marker = slotEl.querySelector ? slotEl.querySelector('#wf-alp-marker') : null;
    if (marker && marker.setAttribute) {
      var mX = 30 + pct * 540;
      var mY = Math.max(10, Math.min(103, 105 - pct * 97));
      try { marker.setAttribute('cx', String(mX)); marker.setAttribute('cy', String(mY)); } catch (_) {}
    }
  }

  function _wfHydrateAlpine(slotEl, ctx) {
    if (!slotEl || !slotEl.querySelector) return;
    var scrub = slotEl.querySelector('#wf-alp-scrub');
    if (scrub && scrub.addEventListener) {
      scrub.addEventListener('input', function (ev) {
        var el = ev && ev.target ? ev.target : scrub;
        _wfRenderAlpineTarget(slotEl, ctx, el.value);
      });
    }
    var chips = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-wf-alp-chip]') : [];
    for (var ci = 0; ci < chips.length; ci++) {
      (function (chip) {
        if (!chip.addEventListener) return;
        chip.addEventListener('click', function () {
          _wfRenderAlpineTarget(slotEl, ctx, chip.getAttribute('data-wf-alp-chip'));
          if (scrub) { try { scrub.value = chip.getAttribute('data-wf-alp-chip'); } catch (_) {} }
        });
      })(chips[ci]);
    }
    var toggle = slotEl.querySelector('#wf-alp-toggle');
    if (toggle && toggle.addEventListener) {
      toggle.addEventListener('click', function () {
        var prof = slotEl.querySelector('#wf-alp-profile');
        if (!prof) return;
        var hidden = prof.hasAttribute ? prof.hasAttribute('hidden') : prof.getAttribute('hidden') != null;
        if (hidden) { if (prof.removeAttribute) prof.removeAttribute('hidden'); toggle.setAttribute('aria-expanded', 'true'); toggle.textContent = '🗜️ Hide Mountain Profile'; }
        else { if (prof.setAttribute) prof.setAttribute('hidden', ''); toggle.setAttribute('aria-expanded', 'false'); toggle.textContent = '🏔️ Show Mountain Profile'; }
      });
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // PR-AT.1 — 24h Visual Weather & Trekking Timeline
  // ═══════════════════════════════════════════════════════════════════
  // Normalizes one day into 24 {time,temp,rain,gust,icon} hours. Uses live
  // hourly when the provider returns >= 8 entries; otherwise generates a
  // deterministic sine day from high/low (demo/manual mode) so the timeline
  // is never empty. Depart/camp come from sunrise/sunset when present
  // (depart = sunrise + 30min, camp = sunset − 90min, snapped to :00/:30),
  // else the mockup defaults (06:30 / 18:15).
  var WF_WX_ICONS = {
    clear: '☀️', sunny: '☀️', clouds: '⛅', overcast: '☁️', rain: '🌧️', drizzle: '🌦️',
    snow: '❄️', thunderstorm: '⛈️', fog: '🌫️', mist: '🌫️', haze: '🌫️', smoke: '🌫️', wind: '🌬️'
  };

  function _wfHourIcon(cond, temp, rain) {
    var k = String(cond || '').toLowerCase();
    if (WF_WX_ICONS[k]) return WF_WX_ICONS[k];
    if (_wfNum(rain, 0) >= 4) return '🌧️';
    if (_wfNum(temp, 15) <= 0) return '❄️';
    if (_wfNum(temp, 15) >= 25) return '☀️';
    return '⛅';
  }

  function _wfSnapHm(h, m) {
    var mins = h * 60 + m;
    var snapped = Math.round(mins / 30) * 30;
    var sh = Math.floor(snapped / 60) % 24;
    var sm = snapped % 60;
    return String(sh).padStart(2, '0') + ':' + String(sm).padStart(2, '0');
  }

  function _wfParseHm(s) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    return { h: parseInt(m[1], 10), min: parseInt(m[2], 10) };
  }

  function _wfDayTimeline(day, idx, highFallback, lowFallback) {
    var hours = [];
    var high = _wfNum(day && day.actualHigh, highFallback);
    var low = _wfNum(day && day.actualLow, lowFallback);
    if (low > high) { var tmp = high; high = low; low = tmp; }
    var live = day && Array.isArray(day.hourly) && day.hourly.length >= 8 ? day.hourly : null;
    if (live) {
      for (var li = 0; li < live.length && li < 24; li++) {
        var lh = live[li];
        var sl = lh.slot || lh || {};
        var t = _wfNum(sl.temp, low + (high - low) * 0.5);
        var rain = _wfNum(sl.rain, 0);
        hours.push({
          time: String(lh.time || ''),
          hour: li,
          temp: t,
          rain: rain,
          gust: _wfNum(sl.gust, Math.max(12, Math.round((high - low) * 3))),
          icon: _wfHourIcon(sl.condition, t, rain)
        });
      }
    }
    if (hours.length < 24) {
      var rainSpec = day && day.rain != null ? _wfNum(day.rain, 0) : (8 + idx * 3);
      for (var h = 0; h < 24; h++) {
        // Dawn-to-dusk sine, flat at the overnight low (deterministic).
        var curve = Math.max(0, Math.sin(Math.PI * (h - 5) / 14));
        var t2 = low + (high - low) * curve;
        var rain2 = (h >= 7 && h <= 10) ? rainSpec : Math.max(0, rainSpec - 12);
        hours.push({
          time: String(h).padStart(2, '0') + ':00',
          hour: h,
          temp: t2,
          rain: rain2,
          gust: Math.max(12, Math.round((high - low) * 3) + (h >= 13 && h <= 17 ? 14 : 0)),
          icon: _wfHourIcon(null, t2, rain2)
        });
      }
    }
    // Depart / camp pins
    var depart = '06:30', camp = '18:15';
    var sr = _wfParseHm(day && day.sunrise);
    var ss = _wfParseHm(day && day.sunset);
    if (sr) depart = _wfSnapHm(sr.h, sr.min + 30);
    if (ss) camp = _wfSnapHm(ss.h, ss.min - 90);
    // Coldest / hottest from the hourly series
    var coldI = 0, hotI = 0;
    for (var hi = 0; hi < hours.length; hi++) {
      if (hours[hi].temp < hours[coldI].temp) coldI = hi;
      if (hours[hi].temp > hours[hotI].temp) hotI = hi;
    }
    return {
      label: (day && day.weekday) || ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()],
      dateLabel: day && day.dateLabel ? day.dateLabel : '',
      hours: hours,
      depart: depart, camp: camp,
      departIdx: _wfHourIndexOf(hours, depart),
      campIdx: _wfHourIndexOf(hours, camp),
      coldest: hours[coldI], hottest: hours[hotI]
    };
  }

  function _wfHourIndexOf(hours, hm) {
    var p = _wfParseHm(hm);
    if (!p) return 6;
    var best = 0, bestDist = 1e9;
    for (var i = 0; i < hours.length; i++) {
      var hp = _wfParseHm(hours[i].time);
      if (!hp) continue;
      var dist = Math.abs(hp.h * 60 + hp.min - (p.h * 60 + p.min));
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return best;
  }

  function _wfTimelineDays(wx, draft) {
    var days = (wx && Array.isArray(wx.days) && wx.days.length) ? wx.days : [];
    var count = days.length || 1;
    var out = [];
    for (var i = 0; i < count; i++) {
      var d = days[i] || {};
      out.push(_wfDayTimeline(d, i, 18 + [3, 5, 1][i % 3], 9 + [3, 2, 4][i % 3]));
    }
    return out.slice(0, 3);
  }

  // Smooth path through 24 hourly points (quadratic midpoint smoothing).
  function _wfCurvePath(hours, w, h) {
    var n = hours.length;
    if (n < 2) return { line: '', area: '' };
    var minT = Infinity, maxT = -Infinity;
    for (var i = 0; i < n; i++) {
      if (hours[i].temp < minT) minT = hours[i].temp;
      if (hours[i].temp > maxT) maxT = hours[i].temp;
    }
    var padT = Math.max(2, (maxT - minT) * 0.15);
    minT -= padT; maxT += padT;
    var range = (maxT - minT) || 1;
    var px = function (i) { return (i / (n - 1)) * w; };
    var py = function (i) { return h - ((hours[i].temp - minT) / range) * (h - 8) - 4; };
    var d = 'M ' + px(0).toFixed(1) + ',' + py(0).toFixed(1);
    for (var i2 = 0; i2 < n - 1; i2++) {
      var mx = (px(i2) + px(i2 + 1)) / 2;
      d += ' Q ' + px(i2).toFixed(1) + ',' + py(i2).toFixed(1) + ' ' + mx.toFixed(1) + ',' + ((py(i2) + py(i2 + 1)) / 2).toFixed(1);
    }
    d += ' L ' + px(n - 1).toFixed(1) + ',' + py(n - 1).toFixed(1);
    var area = d + ' L ' + w + ',' + h + ' L 0,' + h + ' Z';
    return { line: d, area: area };
  }

  function _wfTimelineBodyHtml(day) {
    var p = _wfCurvePath(day.hours, 600, 90);
    var departPct = day.hours.length ? Math.round((day.departIdx / (day.hours.length - 1)) * 100) : 25;
    var campPct = day.hours.length ? Math.round((day.campIdx / (day.hours.length - 1)) * 100) : 75;
    var coldPct = day.hours.length ? Math.round((day.coldest.hour / (day.hours.length - 1)) * 100) : 23;
    var hotPct = day.hours.length ? Math.round((day.hottest.hour / (day.hours.length - 1)) * 100) : 58;
    function hm12(t) {
      var p2 = _wfParseHm(t);
      if (!p2) return t;
      var h12 = p2.h % 12 || 12;
      return h12 + ':' + String(p2.min).padStart(2, '0') + ' ' + (p2.h < 12 ? 'AM' : 'PM');
    }
    var cells = '';
    for (var i = 0; i < day.hours.length; i++) {
      var hr = day.hours[i];
      var isDep = i === day.departIdx, isCamp = i === day.campIdx;
      // Every dynamic value below lands in an ATTRIBUTE (aria-label/title).
      // They are numbers from the forecast payload, not user text, but an
      // attribute is an output boundary all the same: escape the assembled
      // value rather than interpolating it raw (audit:attr-escaping).
      cells += '<div class="wf-tl-hour' + (isDep ? ' dep' : '') + (isCamp ? ' camp' : '') + '" tabindex="0" data-wf-hour="' + i + '" role="button" aria-label="' + _esc(hr.time + ': ' + Math.round(hr.temp) + '°C, rain ' + hr.rain + ' mm/h, gusts ' + hr.gust + ' km/h') + '">' +
        '<span class="wf-tl-h-time">' + _esc(hr.time) + '</span>' +
        '<span class="wf-tl-h-ico" aria-hidden="true">' + _esc(hr.icon) + '</span>' +
        '<span class="wf-tl-h-temp">' + Math.round(hr.temp) + '°</span>' +
        '<span class="wf-tl-h-rain" title="' + _esc(hr.rain + ' mm/h') + '">💧' + (hr.rain >= 0.5 ? Math.round(hr.rain) : '0') + '</span>' +
        '<span class="wf-tl-h-gust" title="' + _esc('gusts ' + hr.gust + ' km/h') + '">💨' + _esc(hr.gust) + '</span>' +
      '</div>';
    }
    var coldestTxt = '—', coldestAt = '', hottestTxt = '—', hottestAt = '';
    if (day.coldest) { coldestTxt = Math.round(day.coldest.temp) + '°C'; coldestAt = hm12(day.coldest.time); }
    if (day.hottest) { hottestTxt = Math.round(day.hottest.temp) + '°C'; hottestAt = hm12(day.hottest.time); }
    return '' +
      '<div class="wf-glance-hud">' +
        '<div class="wf-glance depart"><span class="ic">🚀</span><div><div class="lbl">Recommended Depart</div><div class="val" data-wf-hud="depart">' + hm12(day.depart) + '</div></div></div>' +
        '<div class="wf-glance camp"><span class="ic">⛺</span><div><div class="lbl">Recommended Camp</div><div class="val" data-wf-hud="camp">' + hm12(day.camp) + '</div></div></div>' +
        '<div class="wf-glance cold"><span class="ic">🥶</span><div><div class="lbl">Coldest Dawn Dip</div><div class="val" data-wf-hud="cold">' + coldestTxt + ' <span class="at">(' + coldestAt + ')</span></div></div></div>' +
        '<div class="wf-glance hot"><span class="ic">☀️</span><div><div class="lbl">Hottest Peak</div><div class="val" data-wf-hud="hot">' + hottestTxt + ' <span class="at">(' + hottestAt + ')</span></div></div></div>' +
      '</div>' +
      '<div class="wf-tl-wrap" id="wf-tl-wrap" data-wf-day="' + day.depart + '">' +
        '<div class="wf-trek-band" id="wf-trek-band"><span class="lbl">🥾 Active Trekking Window</span></div>' +
        '<div class="wf-tl-pin dep" id="wf-pin-depart" style="left:' + departPct + '%">🚀 ' + day.depart + '</div>' +
        '<div class="wf-tl-pin camp" id="wf-pin-camp" style="left:' + campPct + '%">⛺ ' + day.camp + '</div>' +
        '<div class="wf-curve-dot cold" style="left:' + coldPct + '%; top:74%" title="Coldest Dawn Dip"></div>' +
        '<div class="wf-curve-dot hot" style="left:' + hotPct + '%; top:16%" title="Hottest Peak"></div>' +
        '<svg viewBox="0 0 600 90" class="wf-tl-svg" preserveAspectRatio="none" role="img" aria-label="24 hour temperature curve">' +
          '<defs><linearGradient id="wf-tl-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(245,158,11,0.45)"/><stop offset="60%" stop-color="rgba(6,182,212,0.2)"/><stop offset="100%" stop-color="rgba(56,189,248,0.0)"/></linearGradient></defs>' +
          '<path class="wf-tl-area" d="' + p.area + '" fill="url(#wf-tl-grad)"/>' +
          '<path class="wf-tl-line" d="' + p.line + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2.5" stroke-linecap="round"/>' +
        '</svg>' +
        '<div class="wf-hourly-grid">' + cells + '</div>' +
      '</div>' +
      '<div class="wf-scrub-hud" id="wf-scrub-hud" aria-live="polite">' +
        '<span>🕒 <strong id="wf-sh-time">' + hm12(day.hours[day.hottest.hour] ? day.hours[day.hottest.hour].time : '') + '</strong></span>' +
        '<span>' + ((window.UL_ICONS || {}).svgThermometer || '') + ' <strong id="wf-sh-temp">' + Math.round(day.hottest.temp) + '°C</strong></span>' +
        '<span>💧 Rain: <strong id="wf-sh-rain">' + day.hottest.rain + ' mm/h</strong></span>' +
        '<span>💨 Gusts: <strong id="wf-sh-gust">' + day.hottest.gust + ' km/h</strong></span>' +
        '<span class="wf-status" id="wf-sh-status">ON TRAIL</span>' +
      '</div>';
  }

  function _wfTimelineHtml(days, draft) {
    var tabs = '';
    for (var i = 0; i < days.length; i++) {
      tabs += '<button type="button" class="wf-day-tab' + (i === 0 ? ' active' : '') + '" data-wf-day="' + i + '" aria-pressed="' + (i === 0) + '">📅 Day ' + (i + 1) + ' · ' + _esc(days[i].label) + (days[i].dateLabel ? ' ' + _esc(days[i].dateLabel) : '') + '</button>';
    }
    return '<div class="wf-tl">' +
      '<div class="wf-card-head"><span class="wf-card-title">' + _t('widget.weatherFull.timelineTitle', '📊 24h Visual Weather &amp; Trekking Timeline') + '</span><span class="wf-card-badge amber">' + _t('widget.forecastFull.hourlyTelemetry', 'HOURLY TELEMETRY') + '</span></div>' +
      '<div class="wf-day-selector" role="tablist" aria-label="' + _esc(_t('widget.weatherFull.selectDay', 'Select day')) + '">' + tabs + '</div>' +
      '<div class="wf-tl-body" id="wf-tl-body">' + _wfTimelineBodyHtml(days[0]) + '</div>' +
    '</div>';
  }

  function _wfScrubHud(slotEl, day, idx) {
    var hr = day.hours[idx];
    if (!hr) return;
    function set(id, v) {
      var el = slotEl.querySelector ? slotEl.querySelector('#' + id) : null;
      if (el && 'textContent' in el) { try { el.textContent = v; } catch (_) {} }
    }
    set('wf-sh-time', hr.time);
    set('wf-sh-temp', Math.round(hr.temp) + '°C');
    set('wf-sh-rain', hr.rain + ' mm/h');
    set('wf-sh-gust', hr.gust + ' km/h');
    var status = 'PRE-DAWN';
    if (idx >= day.departIdx && idx <= day.campIdx) status = 'ON TRAIL';
    else if (idx > day.campIdx) status = 'AFTER CAMP';
    set('wf-sh-status', status);
  }

  function _wfWireTimeline(slotEl, days) {
    if (!slotEl || !slotEl.querySelector) return;
    var tabs = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-wf-day]') : [];
    for (var ti = 0; ti < tabs.length; ti++) {
      (function (tab) {
        if (!tab.addEventListener) return;
        tab.addEventListener('click', function () {
          var idx = Number(tab.getAttribute('data-wf-day')) || 0;
          var day = days[idx];
          if (!day) return;
          for (var i2 = 0; i2 < tabs.length; i2++) {
            if (tabs[i2].setAttribute) { try { tabs[i2].setAttribute('aria-pressed', String(i2 === idx)); } catch (_) {} }
            if (tabs[i2].classList) { try { tabs[i2].classList.toggle('active', i2 === idx); } catch (_) {} }
          }
          var body = slotEl.querySelector('#wf-tl-body');
          if (body) { try { body.innerHTML = _wfTimelineBodyHtml(day); } catch (_) {} }
          _wfWireScrub(slotEl, day);
        });
      })(tabs[ti]);
    }
    _wfWireScrub(slotEl, days[0]);
  }

  function _wfWireScrub(slotEl, day) {
    var wrap = slotEl.querySelector('#wf-tl-wrap');
    if (!wrap) return;
    var findHour = function (el) {
      while (el && el.getAttribute) {
        if (el.getAttribute('data-wf-hour') != null) return Number(el.getAttribute('data-wf-hour'));
        el = el.parentNode;
      }
      return -1;
    };
    // Delegated hover scrub — exposed on the element so tests can drive it.
    wrap._wfOnScrub = function (ev) {
      var idx = findHour(ev && ev.target ? ev.target : null);
      if (idx !== -1) _wfScrubHud(slotEl, day, idx);
    };
    wrap._wfOnScrubLeave = function () {
      if (day.hottest) _wfScrubHud(slotEl, day, day.hottest.hour);
    };
    if (wrap.addEventListener) {
      wrap.addEventListener('mousemove', wrap._wfOnScrub);
      wrap.addEventListener('mouseleave', wrap._wfOnScrubLeave);
    }
    var cells = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-wf-hour]') : [];
    for (var ci = 0; ci < cells.length; ci++) {
      (function (cell) {
        if (!cell.addEventListener) return;
        cell.addEventListener('focus', function () {
          var idx = Number(cell.getAttribute('data-wf-hour')) || 0;
          _wfScrubHud(slotEl, day, idx);
        });
      })(cells[ci]);
    }
  }

  function _bindFeelBadges(slotEl) {
    if (!slotEl || !slotEl.querySelectorAll) return;
    var badges = slotEl.querySelectorAll('.wfw-feel-badge[data-feel-kind="active"]');
    var open = function (el) {
      var raw = el && el.getAttribute ? el.getAttribute('data-feel-explain') : '';
      if (!raw) return;
      try {
        var data = JSON.parse(decodeURIComponent(raw));
        if (window.WeatherFeelDisplay && typeof window.WeatherFeelDisplay.showRealFeelExplanation === 'function') {
          window.WeatherFeelDisplay.showRealFeelExplanation(data);
          return;
        }
        if (typeof window.globalShowSharedModal === 'function') {
          window.globalShowSharedModal({ id: 'fc-active-temp-explain', title: 'Trip Dialed Real Feel', bodyHtml: '<div style="padding:8px 0;">Real feel ' + (data.activeC != null ? Math.round(data.activeC) + '°' : '—') + '</div>' });
        }
      } catch (_) {}
    };
    for (var i = 0; i < badges.length; i++) {
      (function (el) {
        el.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); open(el); });
        el.addEventListener('keydown', function (ev) { if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return; if (ev.preventDefault) ev.preventDefault(); open(el); });
      })(badges[i]);
    }
  }

  // ─── Mount ────────────────────────────────────────────────────────────
  function mountWeatherFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var draft = props.draft;
    if (!draft && typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }

    // Fetch weather data
    var wx = props.weatherData || _fetchWeatherData(draft);

    // Build location name
    var locName = '';
    if (draft && draft.origin) {
      locName = draft.origin;
    } else {
      var home = _resolveHomeCoords();
      locName = home.name || (home.lat != null ? home.lat.toFixed(2) + ', ' + home.lon.toFixed(2) : 'Unknown location');
    }

    // Location context for draft mode
    var locContext = '';
    if (draft) {
      var intensity = draft.intensity || 'mod';
      var source = draft.forecastSource || 'live';
      var duration = draft.durationDays || '--';
      var region = draft.region || draft.origin || '--';
      locContext = '' +
        '<div style="font-size:10px;color:var(--text-tertiary,#64748b);margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.06));">' +
          '<span style="font-weight:700;color:var(--text-secondary,#94a3b8);">' + _esc(region) + '</span> · ' + _esc(duration) + ' day trip · source: ' + _esc(source) +
        '</div>';
    }

    var currentHtml = _buildCurrentHtml(wx, draft);
    var forecastHtml = _buildForecastHtml(wx);
    var warningsHtml = _buildWarningsHtml(wx);

    // PR-AT.1 cards: alpine lapse-rate engine + 24h trekking timeline.
    // Deterministic from the same weather seam; demo/manual data flows
    // through the synthetic-hour fallback so the cards are never empty.
    var alpCtx = _wfAlpineContext(draft, wx, props);
    var alpHtml = _wfAlpineHtml(alpCtx);
    var tlDays = _wfTimelineDays(wx, draft);
    var tlHtml = _wfTimelineHtml(tlDays, draft);

    // Assemble using BaseWidget chrome for consistent styling
var headerHtml = window.BaseWidget.header('\uD83C\uDF21\uFE0F', 'Weather Detail', null, {
  metaHtml: '<span class="w-meta" style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName) + '</span>',
  i18nKey: 'widget.title.weatherDetail'
});

    // Demo/API-key strategy: when the provider has no key, label the demo
    // fixtures honestly + offer the setup CTA. No live data is a separate
    // state and never claims to be demo data.
    var demoReason = _demoReason(wx);

    var weatherStatusUpdated = wx && (wx.lastUpdated || wx.updatedAt || wx.timestamp || wx.fetchedAt);
    var weatherStatusLabel = wx ? 'Current conditions loaded' : 'Weather unavailable — showing available cached data';
    if (weatherStatusUpdated) {
      var weatherStatusMs = typeof weatherStatusUpdated === 'number' ? weatherStatusUpdated : Date.parse(weatherStatusUpdated);
      if (isFinite(weatherStatusMs)) {
        var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
        var wTime = (tf && typeof tf.formatClock === 'function')
          ? (tf.formatClock(weatherStatusMs) || '')
          : new Date(weatherStatusMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        weatherStatusLabel = 'Updated ' + wTime;
      }
    }
    var weatherStatusHtml = '<div class="cfw-data-status" data-state="' + (wx ? 'ready' : 'unavailable') + '" role="status" aria-live="polite">' + _esc(weatherStatusLabel) + '</div>';
    var body = '' +
      weatherStatusHtml +
      // Demo banner (missing key / no live data)
      _demoBannerHtml(demoReason) +

      // Location context strip
      locContext +

      // Current conditions
      currentHtml +

      // Forecast
      '<div style="font-size:10px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;">4-Day Outlook</div>' +
      forecastHtml +

      // Warnings
      warningsHtml +

      // PR-AT.1 — Alpine Conditions & Summit Lapse Rate
      alpHtml +

      // PR-AT.1 — 24h Visual Weather & Trekking Timeline
      tlHtml;

    slotEl.innerHTML = '<style>' + WF_P1_CSS + '</style>' + '<style>.cfw-data-status{margin-bottom:8px;padding:6px 8px;border-radius:6px;color:var(--text-tertiary,#94a3b8);background:rgba(148,163,184,.08);font-size:10px;font-weight:700}.cfw-data-status[data-state="unavailable"]{color:var(--warning,#f59e0b)}.cfw-data-status[data-state="ready"]{color:var(--success,#10b981)}</style>' + window.BaseWidget.container(headerHtml + '<div class="widget-body" style="padding:2px 0 0;">' + body + '</div>', 'weather-full-widget');

    // Wire the demo "Add API key" CTA (if rendered).
    var demoBtn = slotEl.querySelector('[data-wf-demo-action]');
    if (demoBtn && typeof demoBtn.addEventListener === 'function') {
      demoBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openApiKeys();
      });
    }

    // PR-AT.1 hydration: altitude scrubber/chips/profile toggle + day tabs
    // + hover scrub HUD. Best-effort — never block the panel on wiring.
    try { _wfHydrateAlpine(slotEl, alpCtx); } catch (_) {}
    try { _wfWireTimeline(slotEl, tlDays); } catch (_) {}
    try { _bindFeelBadges(slotEl); } catch (_) {}

    // Subscribe to weather plugin data updates (re-render when fresh data arrives)
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.on === 'function') {
      try { window.PluginEventBus.on('weather', 'data:updated', _handleWeatherRefresh); } catch (_) {}
    }
  }

  function unmountWeatherFull(slotEl) {
    if (slotEl) {
      // Unsubscribe from plugin events
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.off === 'function') {
        try { window.PluginEventBus.off('weather', 'data:updated', _handleWeatherRefresh); } catch (_) {}
      }
      slotEl.innerHTML = '';
    }
  }

  // Plugin event handler — re-render when weather data arrives
  function _handleWeatherRefresh(evt) {
    if (!evt || !evt.data) return;
    // Re-read from the weather service to get updated data
    try {
      var draft = (typeof window !== 'undefined' && window.atReadTripDraft)
        ? window.atReadTripDraft() : null;
      var fresh = _fetchWeatherData(draft);
      if (!fresh) return;
      // Find all mounted Weather slots and refresh them
      var slots = document.querySelectorAll('#at-insp-weather');
      for (var si = 0; si < slots.length; si++) {
        mountWeatherFull(slots[si], { weatherData: fresh, draft: draft });
      }
    } catch (_) {}
  }

  // ─── Template exposure ──────────────────────────────────────────
  // Provides the wrapper element (#at-insp-weather) that the inspector
  // template concatenates, plus mount/unmount for runtime hydration.
  var TEMPLATE = '' +
    '<div class="at-insp-panel" id="at-insp-weather">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon">' + ((window.UL_ICONS || {}).svgThermometer || '') + '</span>' +
        '<span class="at-insp-panel-title">Weather Detail</span>' +
        '<span class="at-insp-panel-badge">Conditions</span>' +
      '</div>' +
      '<div id="at-insp-weather-body"></div>' +
    '</div>';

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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountWeatherFull, unmountWeatherFull };
