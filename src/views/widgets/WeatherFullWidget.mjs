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
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          window.__tdWeatherService.getWeatherData) {
        var origin = (draft && draft.origin) || '';
        var source = (draft && draft.forecastSource) || 'live';
        return window.__tdWeatherService.getWeatherData(origin, 'detail', source);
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
    try {
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wx || !wx.current) return 'unavailable';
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
            '<div style="font-size:13px;font-weight:600;color:var(--text-primary,#f8fafc);">' + (draft ? _esc(draft.origin || 'Trip location') : 'Your location') + '</div>' +
            '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Fetching live conditions…</div>' +
          '</div>' +
        '</div>';
    }

    var c = wx.current;
    var temp = (typeof c.temp === 'number') ? Math.round(c.temp) + '°C' : (c.temp || '--°C');
    var lo = (typeof c.lo === 'number') ? '/ ' + Math.round(c.lo) + '°C' : (c.lo || '');
    var feel = (typeof c.feel === 'number') ? Math.round(c.feel) + '°C' : (c.feel || '--');
    var wind = (typeof c.wind === 'number') ? c.wind + ' km/h' : (c.wind || '--');
    var rain = (typeof c.rain === 'number') ? c.rain + '%' : (c.rain || '--');
    var uvi = (typeof c.uvi === 'number') ? String(c.uvi) : (c.uvi || '--');
    var icon = wx.icon || '⛅';

    return '' +
      '<div style="display:flex;align-items:center;gap:16px;padding:14px 0;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));margin-bottom:12px;">' +
        '<span style="font-size:44px;line-height:1;flex-shrink:0;">' + _esc(icon) + '</span>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="display:flex;align-items:baseline;gap:6px;">' +
            '<span style="font-size:26px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;letter-spacing:-0.5px;">' + _esc(temp) + ' </span>' +
            (lo ? '<span style="font-size:14px;font-weight:600;color:var(--text-tertiary,#64748b);">' + _esc(lo) + '</span>' : '') +
          '</div>' +
          '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:1px;">feels like ' + _esc(feel) + ' · wind ' + _esc(wind) + '</div>' +
        '</div>' +
      '</div>' +

      // Meta cells
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px;">' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">Wind</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(wind) + '</span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">Rain</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(rain) + '</span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 8px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));">' +
          '<span style="font-size:10px;font-weight:600;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;">UV</span>' +
          '<span style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + _esc(uvi) + '</span>' +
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
          '<span style="font-size:9px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + dayHigh + '°</span>' +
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

    var warnings = [];
    if (windVal > 25) warnings.push('High wind (' + windVal + ' km/h gusts)');
    if (uviVal > 6) warnings.push('High UV (index ' + uviVal + ')');
    if (rainVal > 40) warnings.push('Rain (' + rainVal + '% probability)');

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
    var color = windVal > 25 ? 'var(--critical,#ef4444)' : 'var(--warning,#f59e0b)';
    return '' +
      '<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(239,68,68,0.08),rgba(245,158,11,0.04));border:1px solid rgba(239,68,68,0.15);">' +
        '<span style="font-size:12px;line-height:1.3;flex-shrink:0;">' + icon + '</span>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:10px;font-weight:700;color:' + color + ';">' + warnings.length + ' alert' + (warnings.length !== 1 ? 's' : '') + ':</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin-top:2px;">' + _esc(warnings.join(' · ')) + '.</div>' +
        '</div>' +
      '</div>';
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

    // Assemble using BaseWidget chrome for consistent styling
var headerHtml = window.BaseWidget.header('\uD83C\uDF21', 'Weather Detail', null, {
  metaHtml: '<span class="w-meta" style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName) + '</span>',
  i18nKey: 'widget.title.weatherDetail'
});

    // Demo/API-key strategy: when the provider has no key (or no live
    // data), label the synthesized conditions honestly + offer the setup CTA.
    var demoReason = _demoReason(wx);

    var body = '' +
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
      warningsHtml;

    slotEl.innerHTML = window.BaseWidget.container(headerHtml + '<div class="widget-body" style="padding:2px 0 0;">' + body + '</div>', 'weather-full-widget');

    // Wire the demo "Add API key" CTA (if rendered).
    var demoBtn = slotEl.querySelector('[data-wf-demo-action]');
    if (demoBtn && typeof demoBtn.addEventListener === 'function') {
      demoBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openApiKeys();
      });
    }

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
        '<span class="at-insp-panel-icon">\uD83C\uDF21</span>' +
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
