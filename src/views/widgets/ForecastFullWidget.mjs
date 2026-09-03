/**
 * ForecastFullWidget.mjs — full Forecast inspector panel.
 * ===================================================================
 *
 * Renders the complete multi-day weather forecast in the right
 * inspector panel (opened by clicking the Forecast dashboard widget):
 *   - Current conditions hero (temp, condition, feels-like)
 *   - Metric cells: wind, rain, humidity, UV, sunrise, sunset
 *   - Large SVG high/low temperature-trend band chart (reuses the
 *     shared window.forecastTrendSvg builder from ForecastWidget)
 *   - Per-day cards with expandable hourly breakdowns
 *
 * Mount contract:
 *   window.mountForecastFull(slotEl, props)
 *   window.unmountForecastFull(slotEl)
 *
 * props.weather — optional pre-fetched weather data ({ days: [...] }).
 * When absent, fetches via cachedRpc('getWeatherForecast') using the
 * home location (globalLocationStore / user_location_coords).
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

import { _buildDemoWeather, _readTripWindow } from '/js/widgets/ForecastWidget.mjs';
import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  // Demo fallback chrome (bottom) mirrors the compact widget's gold
  // warning notice.
  var FCF_CSS = ''
    + '.fcf-panel{display:flex;flex-direction:column;gap:12px;padding:2px 0 0;}'
    + '.fcf-day-tabs{display:flex;gap:6px;overflow-x:auto;padding:2px 1px 4px;scrollbar-width:thin;}'
    + '.fcf-day-tab{position:relative;display:flex;flex:0 0 92px;flex-direction:column;align-items:center;gap:3px;min-height:76px;margin:0;padding:8px 6px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;background:rgba(255,255,255,0.025);color:var(--text-secondary,#94a3b8);cursor:pointer;font-family:inherit;text-align:center;}'
    + '.fcf-day-tab:hover{background:rgba(6,182,212,0.08);}'
    + '.fcf-day-tab:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-day-tab[aria-selected="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);color:var(--text-primary,#f8fafc);box-shadow:inset 0 -2px var(--accent,#06b6d4);}'
    + '.fcf-day-tab.trip{border-color:rgba(16,185,129,0.42);background:rgba(16,185,129,0.07);}'
    + '.fcf-day-tab.trip[aria-selected="true"]{border-color:var(--success,#10b981);box-shadow:inset 0 -2px var(--success,#10b981);}'
    + '.fcf-day-tab-name{font-size:10px;font-weight:800;text-transform:uppercase;}'
    + '.fcf-day-tab-date{font-size:9px;color:var(--text-tertiary,#64748b);white-space:nowrap;}'
    + '.fcf-day-tab-ico{font-size:18px;line-height:1;}'
    + '.fcf-day-tab-temps{font-family:Sora,sans-serif;font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;}'
    + '.fcf-day-tab-temps .lo{color:#60a5fa;}'
    + '.fcf-day-tab-haz{position:absolute;top:5px;right:5px;font-size:10px;}'
    + '.fcf-day-tab-haz.yellow{color:var(--warning,#f59e0b)}.fcf-day-tab-haz.red{color:var(--critical,#ef4444)}'
    + '.wt-haz-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:default;border:1px solid transparent;background:transparent;width:auto;margin:0 0 0 auto;box-sizing:border-box;flex-shrink:0;}'
    + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:var(--warning-soft,rgba(245,158,11,0.12));border-color:var(--warning-border,rgba(245,158,11,0.35));}'
    + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:var(--critical-soft,rgba(239,68,68,0.12));border-color:var(--critical-border,rgba(239,68,68,0.35));box-shadow:0 0 12px rgba(239,68,68,0.25);}'
    + '.fcf-selected{display:flex;align-items:center;gap:12px;min-width:0;padding:14px;border:1px solid rgba(6,182,212,0.28);border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(59,130,246,0.06));}'
    + '.fcf-selected-ico{display:flex;align-items:center;justify-content:center;width:48px;height:48px;flex-shrink:0;font-size:32px;line-height:1;}'
    + '.fcf-selected-main{flex:1;min-width:0;}'
    + '.fcf-selected-date{font-size:11px;color:var(--text-secondary,#94a3b8);font-weight:800;}'
    + '.fcf-selected-cond{font-family:Sora,sans-serif;font-weight:850;font-size:22px;line-height:1.15;color:var(--text-primary,#f8fafc);}'
    + '.fcf-selected-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700;margin-top:3px;}'
    + '.fcf-selected-range{font-family:Sora,sans-serif;font-weight:850;font-size:18px;white-space:nowrap;font-variant-numeric:tabular-nums;}'
    + '.fcf-selected-range .hi{color:#fbbf24}.fcf-selected-range .lo{color:#60a5fa;}'
    + '.fcf-selected-warn{align-self:flex-start;flex-shrink:0;font-size:14px;}'
    + '.fcf-now{display:flex;align-items:center;gap:8px;min-width:0;padding:8px 10px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:8px;background:rgba(255,255,255,0.02);}'
    + '.fcf-now-main{display:flex;align-items:center;gap:6px;min-width:0;flex:1;}'
    + '.fcf-now-ico{font-size:18px;line-height:1;flex-shrink:0}.fcf-now-temp{font-family:Sora,sans-serif;font-size:16px;font-weight:850;white-space:nowrap;}'
    + '.fcf-now-copy{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-now-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;min-width:0;}'
    + '.fcf-now-cell{display:flex;align-items:center;justify-content:center;gap:3px;min-width:0;font-size:9px;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-now-cell b{font-family:var(--font-mono,monospace);font-size:9px;color:var(--text-primary,#f8fafc);}'
    + '.fcf-hero-warn,.fcf-selected-warn{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;flex-shrink:0;border-radius:50%;font-size:10px;line-height:1;cursor:default;box-sizing:border-box;}'
    + '.fcf-hero-warn{position:absolute;top:8px;right:8px;z-index:1;}'
    + '.fcf-hero-warn.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fcf-hero-warn.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fcf-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
    + '.fcf-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;}'
    + '.fcf-cell:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2);}'
    + '.fcf-cell-ico{font-size:18px;line-height:1;}'
    + '.fcf-cell-k{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-cell-v{font-family:Sora,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-trend-wrap{padding:14px 10px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    + '.fcf-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;padding-top:4px;}'
    + '.fcf-selected-detail{display:flex;flex-direction:column;gap:10px;min-width:0;}'
    + '.fcf-day-trip{font-size:9px;color:var(--success,#10b981);font-weight:800;}'
    + '.fcf-metrics{margin:2px 0;}'
    + '.fcf-haz-list{display:flex;flex-direction:column;gap:6px;}'
    + '.fcf-haz-day{display:flex;flex-direction:column;gap:4px;}'
    + '.fcf-haz-day-name{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-haz-item{display:flex;align-items:center;gap:8px;width:100%;margin:0;box-sizing:border-box;padding:7px 10px;border-radius:8px;border:1px solid rgba(245,158,11,0.28);background:rgba(245,158,11,0.07);color:var(--text-primary,#f8fafc);font-family:inherit;font-size:11px;font-weight:600;cursor:pointer;text-align:left;transition:background .15s ease,filter .15s ease;}'
    + '.fcf-haz-item.red{border-color:rgba(239,68,68,0.4);background:rgba(239,68,68,0.1);}'
    + '.fcf-haz-item:hover{filter:brightness(1.15);}'
    + '.fcf-haz-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-haz-ico{font-size:13px;flex-shrink:0;}'
    + '.fcf-haz-txt{flex:1;min-width:0;line-height:1.35;}'
    + '.fcf-haz-time{font-family:var(--font-mono,monospace);font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);flex-shrink:0;}'
    + '.fcf-haz-actions{display:none;gap:6px;padding:6px 10px 8px;}'
    + '.fcf-haz-item[aria-expanded="true"] + .fcf-haz-actions{display:flex;}'
    + '.fcf-haz-act{flex-shrink:0;margin:0;padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;cursor:pointer;width:auto;box-sizing:border-box;transition:all .15s ease;}'
    + '.fcf-haz-act:hover{background:rgba(255,255,255,0.1);color:var(--text-primary,#f8fafc);}'
    + '.fcf-haz-act.scheduled{color:var(--success,#10b981);border-color:rgba(16,185,129,0.4);}'
    // margin:0 neutralizes the legacy _forms.css `button { margin-top: 25px }`
    // leak (AGENTS.md §5.2) — without it the day-head row is pushed down.
    + '.fcf-hourly-title{padding-top:9px;font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.7px;}'
    + '.fcf-hourly-grid{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto;padding:8px 2px 4px;scrollbar-width:thin;}'
    + '.fcf-h-card{flex:0 0 104px;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:104px;padding:8px 6px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;}'
    + '.fcf-h-time{font-family:var(--font-mono,monospace);font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-h-ico{display:flex;align-items:center;justify-content:center;width:20px;height:20px;font-size:15px;line-height:1;}'
    + '.fcf-h-temp{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);}'
    + '.fcf-h-cond{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9px;color:var(--text-secondary,#94a3b8);}'
    + '.fcf-h-metrics{display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;width:100%;font-size:8px;color:var(--text-tertiary,#64748b);}'
    + '.fcf-h-metric{display:flex;justify-content:space-between;gap:4px;min-width:0;}'
    + '.fcf-h-metric b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-hourly-empty{padding:10px 0 2px;color:var(--text-secondary,#94a3b8);font-size:11px;}'
    + '@media (max-width:560px){.fcf-now{align-items:flex-start;flex-direction:column}.fcf-now-main{width:100%}.fcf-now-grid{width:100%}.fcf-selected-range{font-size:15px}}'
    + '@media (max-width:420px){.fcf-h-card{flex-basis:96px;min-width:96px;padding-left:5px;padding-right:5px;}}'
    + '.fcf-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '.fcf-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px;}'
    + '@media (prefers-reduced-motion:reduce){.fcf-cell,.fcf-day-tab{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // i18n (mirrors the compact ForecastWidget): resolve via window.i18nDict
  // (DashboardView inline dict merged into the bridge at runtime).
  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') return entry[_detectLocale()] || entry.en || fallback;
    } catch (_) {}
    return fallback || key;
  }
  function _detectLocale() {
    try {
      if (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) {
        return window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
      }
    } catch (_) {}
    return (typeof navigator !== 'undefined' && /^es(?:-|$)/i.test(navigator.language || '')) ? 'es' : 'en';
  }

  // USER REQUEST (2026-08): forecast icons use the SYSTEM emoji font instead
  // of the custom-drawn SVG tiles — consistent with the app's other weather
  // surfaces (globalGetWeatherEmoji) and immune to torn-artifact rebuilds.
  // Sizing is handled by the .fcf-* CSS classes; condition detection is
  // unchanged from the retired SVG map.
  var _WEATHER_EMOJI = {
    'sun': '☀️',
    'partly-cloudy': '⛅',
    'cloud': '☁️',
    'rain': '🌧️',
    'heavy-rain': '🌧️',
    'snow': '❄️',
    'thunder': '⛈️',
    'wind': '💨',
    'fog': '🌫️',
    'hail': '🌨️',
    'rainbow': '🌈'
  };

  function _condEmoji(c, size) {
    var str = String(c || '').toLowerCase();
    var key = 'partly-cloudy';
    if (str.indexOf('thunder') !== -1 || str.indexOf('storm') !== -1) key = 'thunder';
    else if (str.indexOf('heavy') !== -1 && str.indexOf('rain') !== -1) key = 'heavy-rain';
    else if (str.indexOf('rain') !== -1 || str.indexOf('drizzle') !== -1 || str.indexOf('shower') !== -1) key = 'rain';
    else if (str.indexOf('hail') !== -1) key = 'hail';
    else if (str.indexOf('snow') !== -1 || str.indexOf('sleet') !== -1 || str.indexOf('ice') !== -1) key = 'snow';
    else if (str.indexOf('mist') !== -1 || str.indexOf('fog') !== -1 || str.indexOf('haze') !== -1) key = 'fog';
    else if (str.indexOf('wind') !== -1 || str.indexOf('breeze') !== -1 || str.indexOf('gust') !== -1) key = 'wind';
    else if (str.indexOf('cloud') !== -1 || str.indexOf('overcast') !== -1) key = 'cloud';
    else if (str.indexOf('clear') !== -1 || str.indexOf('sun') !== -1) key = 'sun';
    return _WEATHER_EMOJI[key] || _WEATHER_EMOJI['partly-cloudy'];
  }

  function _shortCond(c) {
    if (typeof window !== 'undefined' && typeof window.forecastShortCondition === 'function') {
      return window.forecastShortCondition(c);
    }
    if (!c) return '';
    var s = String(c).toLowerCase();
    if (s.indexOf('rain') !== -1 || s.indexOf('drizzle') !== -1 || s.indexOf('shower') !== -1) return 'Rain';
    if (s.indexOf('snow') !== -1 || s.indexOf('sleet') !== -1) return 'Snow';
    if (s.indexOf('thunder') !== -1 || s.indexOf('storm') !== -1) return 'Storm';
    if (s.indexOf('mist') !== -1 || s.indexOf('fog') !== -1 || s.indexOf('haze') !== -1) return 'Fog';
    if (s.indexOf('cloud') !== -1 || s.indexOf('overcast') !== -1) return 'Cloudy';
    if (s.indexOf('clear') !== -1) return 'Sunny';
    return c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
  }

  function _tempGrade(t) {
    if (typeof window !== 'undefined' && typeof window.forecastTempGrade === 'function') {
      return window.forecastTempGrade(t);
    }
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  function getHomeLocation() {
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') return flat;
      } catch (_) {}
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var coordRaw = window.localStorage.getItem('user_location_coords');
        if (coordRaw) {
          var c = JSON.parse(coordRaw);
          if (c && typeof c.lat === 'number' && typeof c.lon === 'number') {
            var name = window.localStorage.getItem('user_location_name') || '';
            return { lat: c.lat, lon: c.lon, name: name };
          }
        }
      }
    } catch (_) {}
    return null;
  }

  // Canonical key for a home location (rounded coords, ~11 m precision) so
  // the location subscription can tell a REAL move from a same-location
  // restore broadcast (boot preferences sync re-writes identical coords and
  // emits an empty location:changed payload). Mirrors the compact widget.
  function _fcfHomeKey(location) {
    if (!location || typeof location.lat !== 'number' ||
        (typeof location.lon !== 'number' && typeof location.lng !== 'number')) return null;
    var lon = typeof location.lon === 'number' ? location.lon : location.lng;
    var r = function (n) { return Math.round(n * 10000) / 10000; };
    return r(location.lat) + ',' + r(lon);
  }
  function _fcfHeaderMeta(hOpts) {
    hOpts = hOpts || {};
    var locName = hOpts.locName || '';
    var hazHtml = '';
    if (hOpts.hazInfo && hOpts.hazInfo.count > 0 && !hOpts.demo) {
      hazHtml = '<span class="wt-haz-chip show ' + hOpts.hazInfo.severity + '" title="' + hOpts.hazInfo.count + ' hazard' + (hOpts.hazInfo.count > 1 ? 's' : '') + ' detected" role="img" aria-label="' + hOpts.hazInfo.count + ' hazard' + (hOpts.hazInfo.count > 1 ? 's' : '') + ' detected">⚠️ ' + hOpts.hazInfo.count + '</span>';
    }
    var badgeHtml = hOpts.demo
      // Canonical demo-data badge (same .plugin-demo-badge + data-gp-action
      // contract as the dashboard widgets, Active Trip hero + Conditions
      // card): gold capsule with ⚠ icon, deep-links to the API-key config.
      // Wired in _render (click + Enter/Space → _openFullApiKeySetup).
      ? '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
        ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'Demo data — add API key')) + '"' +
        ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
        '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' +
        _esc(_t('widget.forecastFull.demoBadge', 'Demo data')) +
        '</span>'
      : (hazHtml ? hazHtml + ' ' : '') + '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    return badgeHtml;
  }

  // ── Selected-day and current-condition surfaces ───────────────
  function _dayName(day, index) {
    return index === 0 ? _t('widget.forecast.today', 'Today') : ((day && day.weekday) || _t('widget.forecastFull.day', 'Day ' + (index + 1)));
  }

  function _dayDate(day, index) {
    return (day && day.dateLabel) || _dayName(day, index);
  }

  function _dayCondition(day) {
    var condition = '';
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (slot && slot.condition) { condition = slot.condition; break; }
    }
    return condition || (day && day.start && day.start.condition) || '';
  }

  function _dayStats(day) {
    var stats = { rain: null, wind: null, humidity: null, clouds: null };
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (!slot) continue;
      if (typeof slot.rain === 'number' && (stats.rain === null || slot.rain > stats.rain)) stats.rain = slot.rain;
      if (typeof slot.wind === 'number' && (stats.wind === null || slot.wind > stats.wind)) stats.wind = slot.wind;
      if (typeof slot.humidity === 'number' && (stats.humidity === null || slot.humidity > stats.humidity)) stats.humidity = slot.humidity;
      if (typeof slot.clouds === 'number' && (stats.clouds === null || slot.clouds > stats.clouds)) stats.clouds = slot.clouds;
    }
    return stats;
  }

  function _hazardForDay(day) {
    try { return forecastDayHazard(day); } catch (_) { return null; }
  }

  function _hazardBadge(haz, className) {
    if (!haz || !haz.severity || !haz.hazards || !haz.hazards.length) return '';
    var tip = haz.hazards.map(function (item) {
      return (item.time ? item.time + ' · ' : '') + String(item.text).replace(/<[^>]+>/g, '');
    }).join(' · ');
    return '<span class="' + (className || 'fcf-hero-warn') + ' ' + haz.severity + '" title="' + _esc(tip) + '" aria-label="' + _esc(tip) + '">⚠</span>';
  }

  function _buildSelectedHero(wx, day, index) {
    if (!day) return '<div class="fcf-empty" role="status">No forecast day is available.</div>';
    var high = typeof day.actualHigh === 'number' ? day.actualHigh : null;
    var low = typeof day.actualLow === 'number' ? day.actualLow : null;
    var condition = _dayCondition(day);
    var haz = _hazardForDay(day);
    var tripWin = _tripWindowFor(wx);
    var tripCopy = tripWin && tripWin.hasTrip && tripWin.inTrip(index)
      ? '<span class="fcf-day-trip">🎒 ' + _esc(_t('widget.forecastFull.tripDay', 'Trip day')) + '</span>' : '';
    return '<section class="fcf-selected" aria-labelledby="fcf-selected-title-' + index + '">' +
      '<span class="fcf-selected-ico" aria-hidden="true">' + _condEmoji(condition) + '</span>' +
      '<div class="fcf-selected-main">' +
        '<div class="fcf-selected-date" id="fcf-selected-title-' + index + '">' + _esc(_dayDate(day, index)) + '</div>' +
        '<div class="fcf-selected-cond">' + _esc(_shortCond(condition) || '--') + '</div>' +
        '<div class="fcf-selected-sub">' + tripCopy + (haz && haz.hazards.length ? (tripCopy ? ' · ' : '') + _esc(_t('widget.forecastFull.alertCount', haz.hazards.length + ' alerts')) : '') + '</div>' +
      '</div>' +
      '<div class="fcf-selected-range" aria-label="' + _esc((high !== null ? 'High ' + Math.round(high) + ' degrees' : 'High unavailable') + ', ' + (low !== null ? 'low ' + Math.round(low) + ' degrees' : 'low unavailable')) + '">' +
        '<span class="hi fcf-grade-' + _tempGrade(high) + '">' + _esc(high !== null ? Math.round(high) + '°' : '--') + '</span>' +
        '<span aria-hidden="true"> / </span>' +
        '<span class="lo fcf-grade-' + _tempGrade(low) + '">' + _esc(low !== null ? Math.round(low) + '°' : '--') + '</span>' +
      '</div>' +
      _hazardBadge(haz) +
    '</section>';
  }

  function _buildNow(wx) {
    var cur = wx && wx.current || {};
    var day = wx && wx.days && wx.days[0];
    var stats = _dayStats(day);
    var temp = typeof cur.temp === 'number' ? cur.temp : null;
    var feel = typeof cur.feel === 'number' ? cur.feel : null;
    var rain = typeof cur.rain === 'number' ? cur.rain : stats.rain;
    var wind = typeof cur.wind === 'number' ? cur.wind : stats.wind;
    var humidity = typeof cur.humidity === 'number' ? cur.humidity : stats.humidity;
    var clouds = typeof cur.clouds === 'number' ? cur.clouds : stats.clouds;
    var copy = _shortCond(cur.condition || _dayCondition(day)) || '--';
    function metric(ico, value) {
      return '<span class="fcf-now-cell"><span aria-hidden="true">' + ico + '</span><b>' + _esc(value == null ? '--' : String(Math.round(value)) + '%') + '</b></span>';
    }
    return '<section class="fcf-now" aria-label="' + _esc(_t('widget.forecastFull.now', 'Current conditions')) + '">' +
      '<div class="fcf-now-main"><span class="fcf-now-ico" aria-hidden="true">' + _condEmoji(cur.condition || _dayCondition(day)) + '</span>' +
        '<span class="fcf-now-temp fcf-grade-' + _tempGrade(temp) + '">' + _esc(temp == null ? '--°' : Math.round(temp) + '°') + '</span>' +
        '<span class="fcf-now-copy">' + _esc(copy) + (feel == null ? '' : ' · feels ' + Math.round(feel) + '°') + '</span></div>' +
      '<div class="fcf-now-grid">' + metric('🌧️', rain) + metric('💨', wind) + metric('💧', humidity) + metric('☁️', clouds) + '</div>' +
    '</section>';
  }

  // ── Selected-day metric cells ────────────────────────────────
  function _buildMetrics(wx, selectedDay) {
    var cur = wx && wx.current;
    var d0 = selectedDay || (wx && wx.days && wx.days[0]);
    var stats = _dayStats(d0);
    var wind = stats.wind;
    var rain = stats.rain;
    var humidity = stats.humidity;
    var uvi = (cur && typeof cur.uvi === 'number') ? cur.uvi : null;
    var clouds = stats.clouds;
    var sunrise = (d0 && d0.sunrise) || (wx && wx.sunrise) || null;
    var sunset = (d0 && d0.sunset) || (wx && wx.sunset) || null;

    function cell(ico, key, val, grade) {
      return '<div class="fcf-cell">' +
        '<span class="fcf-cell-ico" aria-hidden="true">' + ico + '</span>' +
        '<div class="fcf-cell-v' + (grade ? ' fcf-grade-' + grade : '') + '">' + val + '</div>' +
        '<div class="fcf-cell-k">' + key + '</div>' +
      '</div>';
    }

    // UV index is only available from the OWM One Call API (a separate
    // product) — the standard endpoints never return uvi, so the server
    // now carries null instead of a fabricated 0. When UV is genuinely
    // present (future One Call support) show it; otherwise swap the cell
    // to REAL cloud cover, which the API does provide (user request:
    // swap to other available info when UV can't be fetched).
    var uvCell = uvi != null
      ? cell('☀️', 'UV Index', String(Math.round(uvi)), _tempGrade(uvi * 5))
      : cell('☁️', 'Clouds', clouds != null ? Math.round(clouds) + '%' : '--', clouds > 70 ? 'warm' : 'mild');

    return '<div class="fcf-grid">' +
      cell('💨', 'Wind', wind != null ? Math.round(wind) + ' km/h' : '--', wind > 40 ? 'hot' : 'mild') +
      cell('🌧️', 'Rain', rain != null ? Math.round(rain) + '%' : '--', rain >= 60 ? 'hot' : (rain >= 25 ? 'warm' : 'mild')) +
      cell('💧', 'Humidity', humidity != null ? Math.round(humidity) + '%' : '--', humidity >= 80 ? 'cold' : 'mild') +
      uvCell +
      cell('🌅', 'Sunrise', _esc(sunrise || '--'), 'mild') +
      cell('🌇', 'Sunset', _esc(sunset || '--'), 'warm') +
    '</div>';
  }

  function _buildHourly(day) {
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    if (!hours.length) return '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>';
    var cards = '', count = 0;
    for (var i = 0; i < hours.length; i++) {
      var entry = hours[i], slot = entry && entry.slot;
      if (!slot) continue;
      count++;
      var temp = typeof slot.temp === 'number' ? Math.round(slot.temp) + '°' : '--';
      var rain = typeof slot.rain === 'number' ? Math.round(slot.rain) + '%' : '--';
      var wind = typeof slot.wind === 'number' ? Math.round(slot.wind) + ' km/h' : '--';
      var humidity = typeof slot.humidity === 'number' ? Math.round(slot.humidity) + '%' : '--';
      var time = entry.time || slot.time || '--';
      var condition = _shortCond(slot.condition) || '--';
      cards += '<article class="fcf-h-card" aria-label="' + _esc(time + ' · ' + condition + ' · ' + temp) + '">' +
        '<span class="fcf-h-time">' + _esc(time) + '</span>' +
        '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(slot.condition) + '</span>' +
        '<span class="fcf-h-temp fcf-grade-' + _tempGrade(slot.temp) + '">' + _esc(temp) + '</span>' +
        '<span class="fcf-h-cond">' + _esc(condition) + '</span>' +
        '<span class="fcf-h-metrics">' +
          '<span class="fcf-h-metric"><span aria-hidden="true">🌧️</span><b>' + _esc(rain) + '</b></span>' +
          '<span class="fcf-h-metric"><span aria-hidden="true">💨</span><b>' + _esc(wind) + '</b></span>' +
          '<span class="fcf-h-metric"><span aria-hidden="true">💧</span><b>' + _esc(humidity) + '</b></span>' +
        '</span>' +
      '</article>';
    }
    if (!cards) return '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>';
    return '<div class="fcf-hourly-title">' + _esc(_t('widget.forecastFull.hourlyTitle', 'Hourly forecast')) + '</div>' +
      '<div class="fcf-hourly-grid" data-fcf-hour-count="' + count + '">' + cards + '</div>';
  }

  function _buildDayTrend(day, index) {
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    var points = [], min = Infinity, max = -Infinity;
    for (var i = 0; i < hours.length; i++) {
      var item = hours[i], slot = item && item.slot;
      if (!slot || typeof slot.temp !== 'number') continue;
      var time = item.time || slot.time || '';
      var match = String(time).match(/(\\d{1,2}):(\\d{2})/);
      var minutes = match ? parseInt(match[1], 10) * 60 + parseInt(match[2], 10) : i * 60;
      points.push({ x: minutes, temp: slot.temp, label: time });
      min = Math.min(min, slot.temp); max = Math.max(max, slot.temp);
    }
    if (points.length < 2) return '';
    if (typeof day.actualLow === 'number') min = Math.min(min, day.actualLow);
    if (typeof day.actualHigh === 'number') max = Math.max(max, day.actualHigh);
    min = Math.floor(min - 2); max = Math.ceil(max + 2);
    if (min >= max) max = min + 2;
    var w = 560, h = 132, left = 30, right = 8, top = 12, bottom = 22;
    var plotW = w - left - right, plotH = h - top - bottom;
    function x(value) { return left + (value / 1440) * plotW; }
    function y(value) { return top + plotH - ((value - min) / (max - min)) * plotH; }
    var path = '', dots = '', labels = '';
    for (var p = 0; p < points.length; p++) {
      var px = x(points[p].x).toFixed(1), py = y(points[p].temp).toFixed(1);
      path += (p ? ' L ' : 'M ') + px + ',' + py;
      if (p === 0 || p === points.length - 1 || p === Math.floor(points.length / 2)) {
        dots += '<circle cx="' + px + '" cy="' + py + '" r="3" fill="#fbbf24"><title>' + _esc(points[p].label + ' · ' + Math.round(points[p].temp) + '°') + '</title></circle>';
      }
    }
    for (var tick = 0; tick < 4; tick++) {
      var value = min + ((max - min) * tick / 3);
      var gy = y(value).toFixed(1);
      labels += '<line x1="' + left + '" y1="' + gy + '" x2="' + (w - right) + '" y2="' + gy + '" stroke="rgba(255,255,255,0.06)"/>' +
        '<text x="' + (left - 6) + '" y="' + (Number(gy) + 3) + '" fill="#64748b" font-size="8" text-anchor="end">' + Math.round(value) + '°</text>';
    }
    labels += '<text x="' + left + '" y="' + (h - 7) + '" fill="#64748b" font-size="8">00:00</text>' +
      '<text x="' + (w - right) + '" y="' + (h - 7) + '" fill="#64748b" font-size="8" text-anchor="end">24:00</text>';
    return '<section class="fcf-trend-wrap" aria-labelledby="fcf-trend-title-' + index + '">' +
      '<div class="fcf-section-title" id="fcf-trend-title-' + index + '">' + _esc(_t('widget.forecastFull.dayTrend', 'Temperature trend')) + '</div>' +
      '<svg class="fc-trend-svg fcf-trend-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + _esc(_dayDate(day, index) + ' temperature trend') + '">' + labels +
      '<path d="' + path + '" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' + dots + '</svg></section>';
  }

  function _buildDayTabs(wx) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, 5), tripWin = _tripWindowFor(wx), html = '<section aria-label="Forecast days"><div class="fcf-section-title">' + _esc(_t('widget.forecastFull.daysTitle', 'Forecast days')) + '</div><div class="fcf-day-tabs" role="tablist">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var haz = _hazardForDay(day), inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(i));
      var cls = inTrip ? ' trip' : '';
      html +=        '<button type="button" id="fcf-day-tab-' + i + '" class="fcf-day-tab' + cls + '" role="tab" aria-selected="' + (i === 0 ? 'true' : 'false') + '" aria-controls="fcf-day-detail-' + i + '" tabindex="' + (i === 0 ? '0' : '-1') + '" data-fcf-day-tab="' + i + '">' +
        '<span class="fcf-day-tab-name">' + _esc(_dayName(day, i)) + '</span>' +
        '<span class="fcf-day-tab-date">' + _esc(_dayDate(day, i)) + '</span>' +
        '<span class="fcf-day-tab-ico" aria-hidden="true">' + _condEmoji(_dayCondition(day)) + '</span>' +
        '<span class="fcf-day-tab-temps"><span class="hi fcf-grade-' + _tempGrade(day.actualHigh) + '">' + _esc(typeof day.actualHigh === 'number' ? Math.round(day.actualHigh) + '°' : '--') + '</span> <span class="lo">' + _esc(typeof day.actualLow === 'number' ? Math.round(day.actualLow) + '°' : '--') + '</span></span>' +
        (inTrip ? '<span class="fcf-trip-chip" aria-label="Trip day">🎒</span>' : '') +
        _hazardBadge(haz, 'fcf-day-tab-haz') +
      '</button>';
    }
    return html + '</div></section>';
  }

  function _buildDayDetails(wx) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, 5), html = '<div class="fcf-selected-detail">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var tripWin = _tripWindowFor(wx), inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(i));
      html += '<section class="fcf-day-detail" id="fcf-day-detail-' + i + '" role="tabpanel" aria-labelledby="fcf-day-tab-' + i + '" data-fcf-day-detail="' + i + '"' + (i === 0 ? '' : ' hidden') + '>' +
        _buildSelectedHero(wx, day, i) +
        (inTrip ? '<div class="fcf-day-trip">🎒 ' + _esc(_t('widget.forecastFull.tripDay', 'Trip day')) + '</div>' : '') +
        '<div class="fcf-section-title">' + _esc(_t('widget.forecastFull.dayDetails', 'Day details')) + '</div>' +
        _buildMetrics(wx, day) +
        '<section class="fcf-hourly" aria-label="' + _esc(_dayName(day, i) + ' hourly forecast') + '">' + _buildHourly(day) + '</section>' +
        _buildDayTrend(day, i) +
        _buildHazards(wx, i) +
      '</section>';
    }
    return html + '</div>';
  }

  function _tripWindowFor(wx) {
    try {
      return _readTripWindow(wx && wx.days);
    } catch (_) { return null; }
  }

  function _buildDayList(wx) {
    return _buildDayTabs(wx) + _buildDayDetails(wx);
  }

  function _hazardAtMs(day, timeStr) {
    var base = null;
    if (day && typeof day.dt === 'number') base = new Date(day.dt * 1000);
    else if (day && day.dateISO) { try { base = new Date(day.dateISO); } catch (_) {} }
    if (!base || isNaN(base.getTime())) return '';
    var m = String(timeStr || '').match(/^(\d{2}):(\d{2})/);
    if (!m) return '';
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate(),
      parseInt(m[1], 10), parseInt(m[2], 10), 0);
    return String(d.getTime());
  }

  function _notificationsPluginReady() {
    try {
      if (typeof window === 'undefined') return false;
      if (!window.NotificationCenter || typeof window.NotificationCenter.scheduleEvent !== 'function') return false;
      var v = window.localStorage && window.localStorage.getItem('plugin_notifications');
      return v !== 'false';
    } catch (_) { return false; }
  }

  function _buildHazards(wx, selectedIndex) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    if (typeof selectedIndex === 'number') {
      days = days.slice(selectedIndex, selectedIndex + 1);
    }
    var any = false;
    var html = '<div class="fcf-section-title">⚠️ Hazards</div><div class="fcf-haz-list">';
    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;
      var originalIndex = typeof selectedIndex === 'number' ? selectedIndex : di;
      var haz;
      try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
      if (!haz || !haz.hazards.length) continue;
      any = true;
      var isToday = originalIndex === 0;
      var name = _dayName(day, originalIndex);
      html += '<div class="fcf-haz-day"><span class="fcf-haz-day-name">' + _esc(name) + '</span>';
      for (var j = 0; j < haz.hazards.length; j++) {
        var hz = haz.hazards[j];
        var txt = String(hz.text).replace(/<[^>]+>/g, '');
        var atMs = _hazardAtMs(day, hz.time);
        html += '<button type="button" class="fcf-haz-item ' + haz.severity + '" aria-expanded="false" data-fcf-haz-toggle="1"'
          + ' data-fcf-haz-name="' + _esc(name + ' · ' + txt) + '"'
          + ' data-fcf-haz-at="' + atMs + '"'
          + ' data-fcf-haz-sub="' + _esc(txt) + '">'
          + '<span class="fcf-haz-ico" aria-hidden="true">⚠️</span>'
          + '<span class="fcf-haz-txt">' + _esc(txt) + '</span>'
          + (hz.time ? '<span class="fcf-haz-time">' + _esc(hz.time) + '</span>' : '')
          + '</button>'
          + '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(txt) + ' actions">'
          + (_notificationsPluginReady()
              ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1">🔔 Remind me</button>'
              : '')
          + '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1">📅 Add to calendar</button>'
          + '</div>';
      }
      html += '</div>';
    }
    return any ? html + '</div>' : '';
  }

  // Remind action: schedule through NotificationCenter (same seam as the
  // timeline widget). Flips the button to a ✓ scheduled state on success.
  function _scheduleForecastReminder(item, button) {
    var nc = typeof window !== 'undefined' ? window.NotificationCenter : null;
    if (!nc || typeof nc.scheduleEvent !== 'function') return;
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Hazard alert';
    var sub = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    var scheduled = nc.scheduleEvent({
      id: 'forecast-hazard|' + name,
      atMs: isFinite(atMs) ? atMs : Date.now() + 3600000,
      title: 'Weather hazard: ' + name,
      body: sub,
      icon: '⚠️'
    });
    if (!scheduled) return;
    button.classList.add('scheduled');
    button.textContent = '✓ Reminder set';
  }

  // Add-to-calendar: canonical Google Calendar seam with an ICS download
  // fallback (same pattern as CelestialOutlookPanel / timeline widget).
  function _addForecastToCalendar(item) {
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Weather hazard';
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    if (!isFinite(atMs)) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Hazard time unavailable — try another day', 'warning');
      }
      return;
    }
    var description = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    try {
      if (typeof window !== 'undefined' && typeof window.globalExecuteCalendarAdd === 'function') {
        window.globalExecuteCalendarAdd(null, name, new Date(atMs).toISOString(), {
          type: 'weather', description: description, location: ''
        });
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Event added to calendar', 'success');
        }
      } else {
        _downloadHazardIcs(name, atMs, description);
      }
    } catch (_) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Failed to add event to calendar', 'error');
      }
    }
  }

  function _downloadHazardIcs(name, atMs, description) {
    try {
      var dt = new Date(atMs);
      var pad = function (n) { return n < 10 ? '0' + n : n; };
      var dtStr = dt.getFullYear() + pad(dt.getMonth() + 1) + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + pad(dt.getMinutes()) + '00';
      var desc = description ? '\nDESCRIPTION:' + String(description).replace(/\n/g, '\\n') : '';
      var ics = 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nDTSTART:' + dtStr + '\nSUMMARY:' + String(name).replace(/[\r\n]/g, ' ') + desc + '\nEND:VEVENT\nEND:VCALENDAR';
      var blob = new Blob([ics], { type: 'text/calendar' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = String(name).replace(/[^a-z0-9]/gi, '_') + '.ics';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Calendar event downloaded', 'success');
      }
    } catch (_) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Failed to create calendar event', 'error');
      }
    }
  }

  // Wire the hazard rows: tap toggles the actions popover; action clicks
  // delegate to remind / calendar (no per-row listeners — re-render safe).
  function _wireHazards(slotEl) {
    var list = slotEl.querySelector('.fcf-haz-list');
    if (!list || typeof list.addEventListener !== 'function') return;
    list.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var toggle = target.closest('[data-fcf-haz-toggle]');
      if (toggle) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
        return;
      }
      var remind = target.closest('[data-fcf-haz-remind]');
      if (remind) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item = remind.closest ? remind.closest('.fcf-haz-item') : null;
        if (item) _scheduleForecastReminder(item, remind);
        return;
      }
      var cal = target.closest('[data-fcf-haz-cal]');
      if (cal) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item2 = cal.closest ? cal.closest('.fcf-haz-item') : null;
        if (item2) _addForecastToCalendar(item2);
      }
    });
  }

  // ── Render into the slot ──────────────────────────────────────
  // Demo fallback entry point (user request: the compact widget's card tap
  // opens THIS panel, so the no-key state must render demo data instead of
  // an eternal "Loading forecast…" shell). Mirrors the compact demo chrome:
  // gold badge + warning notice with an Add API key deep-link.
  function _openFullApiKeySetup() {
    if (typeof window === 'undefined') return;
    try {
      if (window.DemoDataDialog && typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
        window.DemoDataDialog.openApiKeyConfig('openweather');
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) { /* best-effort */ }
  }

  // Demo-mode detection (mirrors the compact widget's WeatherDemoState
  // seam): true when the weather provider key is unavailable, so the shared
  // demo forecast drives both widgets identically.
  function _isWeatherDemo() {
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function') {
        return !!window.WeatherDemoState.isWeatherDemo();
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        return !!(st && (st.available === false || st.demo === true));
      }
    } catch (_) { /* seam unavailable — treat as live */ }
    return false;
  }

  function _renderDemo(slotEl, homeLocation) {
    if (!slotEl) return;
    // Demo content is not live — a later refresh rebuilds the shell.
    slotEl.__fcfRendered = false;
    var demoWx;
    try { demoWx = _buildDemoWeather(); } catch (_) {}
    if (!demoWx || !demoWx.days || !demoWx.days.length) {
      slotEl.innerHTML = '';
      return;
    }
    _render(slotEl, demoWx, homeLocation, { demo: true });
  }

  // Live-fetch failure state (user rule: valid key ⇒ real data or an
  // explicit failure — NEVER demo/sample). Only reached after the demo
  // pre-check passed (the account HAS a weather key), so a failed/empty
  // live fetch must not swap in sample data. Retry re-mounts with a forced
  // refresh.
  function _renderLiveError(slotEl, homeLocation) {
    if (!slotEl) return;
    // The error card replaces live content — a later retry rebuilds.
    slotEl.__fcfRendered = false;
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '' }),
      i18nKey: 'widget.title.forecastFull'
    });
    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
      headerHtml + '<div class="fcf-empty" role="status" aria-live="polite">' +
        '<p class="fcf-empty-text">⚠️ ' + _esc(_t('widget.forecast.liveFail.body', 'Your weather key is connected, but live conditions could not be reached right now. No sample data is shown — retry in a moment.')) + '</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="fcf-live-retry" aria-label="' + _esc(_t('widget.forecast.liveFail.retryAria', 'Retry fetching live forecast')) + '">' + _esc(_t('widget.forecast.liveFail.retry', 'Retry')) + '</button>' +
      '</div>', 'forecast-full-widget'
    );
    var retry = slotEl.querySelector('#fcf-live-retry');
    if (retry && typeof retry.addEventListener === 'function') {
      retry.addEventListener('click', function () {
        mountForecastFull(slotEl, { forceRefresh: true });
      });
    }
  }

  function _render(slotEl, wx, homeLocation, opts) {
    if (!slotEl) return;
    opts = opts || {};

    var locName = (homeLocation && homeLocation.name) || '';
    var hazInfo = null;
    if (!opts.demo && wx && Array.isArray(wx.days) && wx.days.length) {
      try {
        var fh = forecastDayHazard(wx.days[0]);
        if (fh && fh.hazards && fh.hazards.length) {
          hazInfo = { count: fh.hazards.length, severity: fh.severity };
        }
      } catch (_) {}
    }
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ demo: opts.demo, locName: locName, hazInfo: hazInfo }),
      i18nKey: 'widget.title.forecastFull'
    });

    // The day tabs are the single forecast navigation state. Keep the
    // current reading compact and render only the selected day's detail.
    var body = _buildDayTabs(wx) + _buildNow(wx) + _buildDayDetails(wx);

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    // User request: the Forecast Full panel must NOT mount the shared
    // Conditions Preview card (the #td-forecast-env surface) — the panel is
    // the deep-dive forecast; conditions live in the designer + briefing.

    _wireHazards(slotEl);

    // Day tabs re-render only the detail panels, preserving the tablist
    // contract and keeping a single selected day in the accessibility tree.
    var tabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
    for (var ti = 0; ti < tabs.length; ti++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          var selected = Number(tab.getAttribute('data-fcf-day-tab'));
          var allTabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
          var panels = slotEl.querySelectorAll('[data-fcf-day-detail]');
          for (var ai = 0; ai < allTabs.length; ai++) {
            var active = Number(allTabs[ai].getAttribute('data-fcf-day-tab')) === selected;
            allTabs[ai].setAttribute('aria-selected', active ? 'true' : 'false');
            allTabs[ai].setAttribute('tabindex', active ? '0' : '-1');
          }
          for (var pi = 0; pi < panels.length; pi++) {
            var visible = Number(panels[pi].getAttribute('data-fcf-day-detail')) === selected;
            if (visible) panels[pi].removeAttribute('hidden');
            else panels[pi].setAttribute('hidden', '');
          }
          if (tab.focus) tab.focus();
        });
        tab.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End')) return;
          var allTabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
          if (!allTabs.length) return;
          var current = Array.prototype.indexOf.call(allTabs, tab);
          var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? allTabs.length - 1 : current + (ev.key === 'ArrowRight' ? 1 : -1);
          if (next < 0) next = allTabs.length - 1;
          if (next >= allTabs.length) next = 0;
          if (ev.preventDefault) ev.preventDefault();
          allTabs[next].click();
        });
      })(tabs[ti]);
    }

    // Demo state: wire the canonical demo badge (same data-gp-action
    // contract as the dashboard widgets + Conditions card) → API-key config.
    if (opts.demo) {
      var demoBadge = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
      if (demoBadge && typeof demoBadge.addEventListener === 'function') {
        var openKeys = function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          _openFullApiKeySetup();
        };
        demoBadge.addEventListener('click', openKeys);
        // Keyboard operation (role=button + tabindex=0): Enter / Space open
        // the API-key config, same as the click path.
        demoBadge.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          openKeys(ev);
        });
      }
    }

  }

  // ── Mount ─────────────────────────────────────────────────────
  // Location-change subscription (user request: clearing the location left
  // the mounted widget stale). Same canonical store signal + re-mount
  // pattern as the compact Forecast widget — one subscription per slot,
  // torn down on unmount.
  function _wireLocationChange(slotEl) {
    try {
      if (typeof window === 'undefined' || !window.globalLocationStore ||
          typeof window.globalLocationStore.onChange !== 'function') return;
      if (slotEl.__fcfLocUnsub) return; // already wired for this slot
      slotEl.__fcfLocUnsub = window.globalLocationStore.onChange(function () {
        if (!slotEl || !slotEl.parentNode) return;
        // Skip no-op broadcasts: a same-location restore (empty payload)
        // must not wipe the panel into the Loading shell + refetch for zero
        // change (mirrors the compact widget's guard). Real changes remount
        // through NORMAL cache semantics (new coords = fresh cache key; a
        // warm location must HIT, not bypass caches).
        try {
          var cur = getHomeLocation();
          if (cur && typeof cur.lat === 'number') {
            var k = _fcfHomeKey({ lat: cur.lat, lon: cur.lon || cur.lng });
            if (k && k === slotEl.__fcfHomeKey) return;
          }
        } catch (_) { /* best-effort */ }
        mountForecastFull(slotEl);
      });
    } catch (_) { /* best-effort */ }
  }

  function mountForecastFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    _wireLocationChange(slotEl);

    var homeLocation = props.homeLocation || getHomeLocation();
    // Mount-time location key — the current on-screen state (same-location
    // restore broadcasts must not remount the panel, see _wireLocationChange).
    var locKey = _fcfHomeKey(homeLocation);
    slotEl.__fcfHomeKey = locKey;

    if (!homeLocation || typeof homeLocation.lat !== 'number' ||
        (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
      slotEl.__fcfRendered = false;
      var h = window.BaseWidget.header('🌤️', 'Forecast Detail', null, { i18nKey: 'widget.title.forecastFull' });
      slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
        h + '<div class="fcf-empty">' +
          '<p class="fcf-empty-text">Set your home location to see the weather forecast.</p>' +
          '<button type="button" class="ul-cta ul-cta--primary" id="fcf-set-location-btn" aria-label="Set home location to enable forecast"><span>📍 Set Location</span></button>' +
        '</div>', 'forecast-full-widget'
      );
      var cta = slotEl.querySelector('#fcf-set-location-btn');
      if (cta && typeof cta.addEventListener === 'function') {
        cta.addEventListener('click', function () {
          if (typeof window !== 'undefined' && typeof window.globalHandleLocationBadgeClick === 'function') {
            try { window.globalHandleLocationBadgeClick(); } catch (_) {}
          }
        });
      }
      return;
    }

    // Use props.weather immediately if provided. Demo-tagged payloads
    // (the compact widget's fallback shape) render through the demo chrome.
    if (props.weather) {
      if (props.weather.demo === true) {
        _renderDemo(slotEl, homeLocation);
      } else {
        _render(slotEl, props.weather, homeLocation);
        slotEl.__fcfRendered = true;
      }
      return;
    }

    // Demo pre-check (user request: hazards missing in Forecast Detail):
    // when the weather provider key is unavailable, render the shared demo
    // forecast — whose deterministic per-location scenario can include
    // rainy/windy days — instead of fetching the server's 'clear' mock,
    // which never crosses a hazard threshold. This keeps the Detail panel's
    // hazard data identical to the dashboard widget's demo data.
    if (_isWeatherDemo()) {
      _renderDemo(slotEl, homeLocation);
      return;
    }

    // Render a loading shell first — the header shows the location/demo
    // badge (aria-busy marks the re-fetch state). A forced refresh of a
    // panel that ALREADY shows live data keeps the current content on
    // screen and swaps in the fresh payload on arrival (no Loading flash).
    var isRefresh = !!props.forceRefresh && slotEl.__fcfRendered === true;
    if (!isRefresh) {
      var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
        metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '' }),
        i18nKey: 'widget.title.forecastFull'
      });
      slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
        headerHtml + '<div class="fcf-empty">Loading forecast…</div>', 'forecast-full-widget'
      );
    }

    // Fetch via server-side RPC (same path as the compact widget)
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        var locInfo = { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' };
        // Mock scenarios are DEMO-ONLY (user rule): the dev scenario override
        // (td_weather_mock_scenario) shapes the no-key demo fallback, never a
        // valid key — this fetch only runs after the demo pre-check passed,
        // so it always requests live mode.
        window.cachedRpc('getWeatherForecast',
          locInfo, 'live', false,
          { forceRefresh: !!props.forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0 && data.isDemo !== true) {
            _render(slotEl, data, homeLocation);
            slotEl.__fcfRendered = true;
          } else {
            // A key is present here (the demo pre-check returned early
            // otherwise), so a failed/empty/silently-mock live fetch shows
            // an explicit failure state — never sample data (user rule).
            _renderLiveError(slotEl, homeLocation);
          }
        }).catch(function () {
          _renderLiveError(slotEl, homeLocation);
        });
      }
    } catch (_) {
      try { _renderLiveError(slotEl, homeLocation); } catch (_) { /* best-effort */ }
    }
  }

  // Refresh hook (user request): re-mounts with forceRefresh so the header
  // ⟳ button re-fetches live data. Same contract as the compact widget's
  // refreshForecastWidget — ChromeMounts + the ⋯ menu already look for
  // window.refresh{WidgetName}Widget.
  function refreshForecastFullWidget(slotEl, data) {
    if (!slotEl) return;
    var props = { forceRefresh: true };
    if (data) {
      if (data.homeLocation) props.homeLocation = data.homeLocation;
      if (data.weather && data.weather.demo === undefined) props.weather = data.weather;
    }
    mountForecastFull(slotEl, props);
  }

  function unmountForecastFull(slotEl) {
    if (slotEl) {
      if (slotEl.__fcfLocUnsub) {
        try { slotEl.__fcfLocUnsub(); } catch (_) { /* best-effort */ }
        slotEl.__fcfLocUnsub = null;
      }
      slotEl.__fcfRendered = false;
      slotEl.__fcfHomeKey = null;
      slotEl.innerHTML = '';
    }
  }

  // ── Window + registry wiring ──────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountForecastFull = mountForecastFull;
    window.unmountForecastFull = unmountForecastFull;
    window.refreshForecastFullWidget = refreshForecastFullWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ForecastFull', {
        mount: mountForecastFull,
        unmount: unmountForecastFull
      });
    }
    if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
      window.WidgetRegistry.registerMeta('ForecastFull', {
        label: 'Forecast Detail', icon: '🌤️', accent: '#3b82f6',
        category: 'cond', type: 'grid',
        desc: 'Full multi-day forecast with temperature trend graph.',
        pluginId: 'weather'
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountForecastFull, unmountForecastFull, refreshForecastFullWidget };
