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
    + '.fcf-hero{position:relative;display:flex;align-items:center;gap:14px;padding:14px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(59,130,246,0.06));border:1px solid rgba(6,182,212,0.22);}'
    + '.fcf-hero-ico{display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;font-size:30px;line-height:1;filter:drop-shadow(0 0 14px rgba(6,182,212,0.4));}'
    + '.fcf-hero-main{flex:1;min-width:0;}'
    + '.fcf-hero-cond{font-family:Sora,sans-serif;font-weight:850;font-size:34px;line-height:1;color:var(--text-primary,#f8fafc);letter-spacing:-0.5px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-grade-freezing{color:#7dd3fc}.fcf-grade-cold{color:#60a5fa}.fcf-grade-mild{color:#2dd4bf}.fcf-grade-warm{color:#fbbf24}.fcf-grade-hot{color:#f87171}'
    + '.fcf-hero-desc{font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;text-transform:capitalize;}'
    + '.fcf-hero-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;margin-top:2px;}'
    + '.fcf-hero-warn{position:absolute;top:8px;right:8px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;font-size:10px;line-height:1;z-index:1;cursor:default;box-sizing:border-box;}'
    + '.fcf-hero-warn.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fcf-hero-warn.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fcf-range{font-size:11px;color:var(--text-tertiary,#64748b);font-weight:700;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-range b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '.fcf-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
    + '.fcf-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;}'
    + '.fcf-cell:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2);}'
    + '.fcf-cell-ico{font-size:18px;line-height:1;}'
    + '.fcf-cell-k{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-cell-v{font-family:Sora,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-trend-wrap{padding:14px 10px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    + '.fcf-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;padding-top:10px;}'
    + '.fcf-metrics{margin:2px 0;}'
    + '.fcf-day-list{display:flex;flex-direction:column;gap:6px;}'
    + '.fcf-day-row{border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);overflow:hidden;}'
    + '.fcf-day-row.today{border-color:rgba(6,182,212,0.28);background:rgba(6,182,212,0.05);}'
    // User request: highlight the trip's day range in the full panel too
    // (same green tint + Trip chip as the compact widget's day cards).
    + '.fcf-day-row.trip{border-color:rgba(16,185,129,0.42);background:rgba(16,185,129,0.07);}'
    + '.fcf-day-row.trip .fcf-day-name{color:var(--success,#10b981);}'
    + '.fcf-trip-chip{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;font-size:8px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--success,#10b981);}'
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
    + '.fcf-day-head{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:9px 12px;background:transparent;border:none;cursor:pointer;color:inherit;font-family:inherit;text-align:left;transition:background 0.12s ease;}'
    + '.fcf-day-head:hover{background:rgba(6,182,212,0.07);}'
    + '.fcf-day-head:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-1px;}'
    + '.fcf-day-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);min-width:64px;text-transform:uppercase;letter-spacing:0.4px;}'
    + '.fcf-day-emoji{display:flex;align-items:center;justify-content:center;width:24px;height:24px;flex-shrink:0;font-size:16px;line-height:1;}'
    + '.fcf-day-cond{flex:1;min-width:0;font-size:10.5px;color:var(--text-secondary,#94a3b8);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.fcf-day-temps{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;flex-shrink:0;}'
    + '.fcf-day-temps .lo{color:var(--text-tertiary,#64748b);font-weight:700;}'
    + '.fcf-day-rain{font-size:10px;color:var(--accent,#06b6d4);font-weight:700;flex-shrink:0;}'
    + '.fcf-day-row.haz-yellow{border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.05);}'
    + '.fcf-day-row.haz-red{border-color:rgba(239,68,68,0.42);background:rgba(239,68,68,0.06);}'
    + '.fcf-day-haz{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;padding:2px 6px;border-radius:999px;font-size:9px;font-weight:800;line-height:1;}'
    + '.fcf-day-haz b{font-family:var(--font-mono,monospace);font-weight:800;}'
    + '.fcf-day-haz.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fcf-day-haz.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fcf-day-rain.fc-rain-red{color:#ff6b6b}'
    + '.fcf-day-rain.fc-rain-yellow{color:var(--warning,#f59e0b)}'
    + '.fcf-day-chevron{font-size:9px;color:var(--text-tertiary,#64748b);flex-shrink:0;transition:transform 0.2s ease;}'
    + '.fcf-day-row.open .fcf-day-chevron{transform:rotate(180deg);}'
    + '.fcf-day-row.selected{box-shadow:0 0 0 1px rgba(6,182,212,0.22);}'
    + '.fcf-hourly{display:none;padding:2px 12px 12px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-day-row.open .fcf-hourly{display:block;}'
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
    + '@media (max-width:420px){.fcf-h-card{flex-basis:96px;min-width:96px;padding-left:5px;padding-right:5px;}}'
    + '.fcf-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '.fcf-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px;}'
    + '@media (prefers-reduced-motion:reduce){.fcf-cell,.fcf-day-head{transition:none!important}.fcf-day-chevron{transition:none!important}}';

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
      : '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    return badgeHtml;
  }

  // ── Build the current-conditions hero ─────────────────────────
  function _buildHero(wx) {
    var cur = wx && wx.current;
    var d0 = wx && wx.days && wx.days[0];
    if (!cur && !d0) {
      return '<div class="fcf-hero">' +
        '<span class="fcf-hero-ico" aria-hidden="true">⛅</span>' +
        '<div class="fcf-hero-main">' +
          '<div class="fcf-hero-cond">--°</div>' +
          '<div class="fcf-hero-desc">Fetching live conditions…</div>' +
        '</div>' +
      '</div>';
    }

    // Temp: prefer current.temp, else today's high
    var temp = (cur && typeof cur.temp === 'number') ? cur.temp
      : (d0 && typeof d0.actualHigh === 'number') ? d0.actualHigh : null;
    var cond = (cur && cur.condition) || (d0 && d0.start && d0.start.condition) || '';
    var feel = (cur && typeof cur.feel === 'number') ? cur.feel : null;
    var high = (d0 && typeof d0.actualHigh === 'number') ? d0.actualHigh
      : (typeof temp === 'number' ? temp : null);
    var low = (d0 && typeof d0.actualLow === 'number') ? d0.actualLow : null;
    var grade = _tempGrade(temp);

    // Hero hazard badge (user request 2026-08): when TODAY has hazards the
    // hero carries the same red/yellow ⚠ as the compact widget hero, with
    // a tooltip listing each hazard + its time. Same forecastDayHazard
    // detection as the per-day chips + Hazards section, so the hero can
    // never disagree with them.
    var heroHaz = null;
    try { heroHaz = d0 ? forecastDayHazard(d0) : null; } catch (_) { heroHaz = null; }
    var heroWarnHtml = '';
    if (heroHaz && heroHaz.severity && heroHaz.hazards.length) {
      var heroTip = heroHaz.hazards.map(function (hz) {
        return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
      }).join(' · ');
      heroWarnHtml = '<span class="fcf-hero-warn ' + heroHaz.severity + '" title="' + _esc(heroTip) + '" aria-label="' + _esc(heroTip) + '">⚠</span>';
    }

    return '<div class="fcf-hero">' +
      '<span class="fcf-hero-ico" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
      '<div class="fcf-hero-main">' +
        '<div class="fcf-hero-cond fcf-grade-' + grade + '">' + (temp != null ? Math.round(temp) + '°' : '--°') + '</div>' +
        '<div class="fcf-hero-desc">' + _esc(_shortCond(cond) || '--') + '</div>' +
        '<div class="fcf-hero-sub">' +
          (feel != null ? 'Feels like ' + Math.round(feel) + '°' : '') +
          (high != null && low != null ? (feel != null ? ' · ' : '') + 'Today ' + Math.round(high) + '° / ' + Math.round(low) + '°' : '') +
        '</div>' +
      '</div>' +
      heroWarnHtml +
    '</div>';
  }

  // ── Metric cells ──────────────────────────────────────────────
  function _buildMetrics(wx) {
    var cur = wx && wx.current;
    var d0 = wx && wx.days && wx.days[0];

    var wind = (cur && typeof cur.wind === 'number') ? cur.wind : null;
    var rain = (cur && typeof cur.rain === 'number') ? cur.rain : null;
    var humidity = (cur && typeof cur.humidity === 'number') ? cur.humidity : null;
    var uvi = (cur && typeof cur.uvi === 'number') ? cur.uvi : null;
    var clouds = (cur && typeof cur.clouds === 'number') ? cur.clouds : null;
    var sunrise = (d0 && d0.sunrise) || (wx && wx.sunrise) || null;
    var sunset = (d0 && d0.sunset) || (wx && wx.sunset) || null;

    // Fallback: scan today's hourly for wind / rain if current missing
    if (wind === null && d0 && d0.hourly && d0.hourly.length) {
      for (var i = 0; i < d0.hourly.length; i++) {
        var s = d0.hourly[i] && d0.hourly[i].slot;
        if (s && typeof s.wind === 'number' && (wind === null || s.wind > wind)) wind = s.wind;
      }
    }
    if (rain === null && d0 && d0.hourly && d0.hourly.length) {
      var maxRain = 0;
      for (var r = 0; r < d0.hourly.length; r++) {
        var rs = d0.hourly[r] && d0.hourly[r].slot;
        if (rs && typeof rs.rain === 'number' && rs.rain > maxRain) maxRain = rs.rain;
      }
      if (maxRain > 0) rain = maxRain;
    }

    function cell(ico, key, val) {
      return '<div class="fcf-cell">' +
        '<span class="fcf-cell-ico" aria-hidden="true">' + ico + '</span>' +
        '<div class="fcf-cell-v">' + val + '</div>' +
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
      ? cell('☀️', 'UV Index', String(Math.round(uvi)))
      : cell('☁️', 'Clouds', clouds != null ? Math.round(clouds) + '%' : '--');

    return '<div class="fcf-grid">' +
      cell('💨', 'Wind', wind != null ? Math.round(wind) + ' km/h' : '--') +
      cell('🌧️', 'Rain', rain != null ? Math.round(rain) + '%' : '--') +
      cell('💧', 'Humidity', humidity != null ? Math.round(humidity) + '%' : '--') +
      uvCell +
      cell('🌅', 'Sunrise', _esc(sunrise || '--')) +
      cell('🌇', 'Sunset', _esc(sunset || '--')) +
    '</div>';
  }

  // ── Per-day rows with expandable hourly strips ────────────────
  // Trip day-range highlight (user request: same as the compact widget —
  // days inside the trip window get the green tint + Trip chip).
  function _tripWindowFor(wx) {
    try {
      return _readTripWindow(wx && wx.days);
    } catch (_) { return null; }
  }

  function _buildDayList(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var tripWin = _tripWindowFor(wx);
    var html = '<div class="fcf-section-title">5-Day Outlook</div><div class="fcf-day-list">';

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;
      var inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(di));

      var high = (typeof day.actualHigh === 'number') ? day.actualHigh : null;
      var low = (typeof day.actualLow === 'number') ? day.actualLow : null;
      var cond = '';
      var maxRain = 0;
      if (day.hourly && day.hourly.length) {
        for (var hi = 0; hi < day.hourly.length; hi++) {
          var hs = day.hourly[hi] && day.hourly[hi].slot;
          if (!hs) continue;
          if (hi >= 11 && hi <= 13 && hs.condition && !cond) cond = hs.condition;
          if (typeof hs.rain === 'number' && hs.rain > maxRain) maxRain = hs.rain;
        }
      }
      if (!cond && day.start && day.start.condition) cond = day.start.condition;
      var isToday = di === 0;
      var name = isToday ? 'Today' : (day.weekday || '');

      // Render every hourly record for the selected day. The API currently
      // returns up to 24 records per day; keeping the full series here makes
      // the panel useful for choosing a departure or camp time.
      var hourlyHtml = '';
      var hourlyCount = 0;
      if (day.hourly && day.hourly.length) {
        var cards = '';
        for (var h2 = 0; h2 < day.hourly.length; h2++) {
          var hd = day.hourly[h2];
          if (!hd || !hd.slot) continue;
          hourlyCount++;
          var hs2 = hd.slot;
          var hTemp = (typeof hs2.temp === 'number') ? Math.round(hs2.temp) + '°' : '--';
          var hRain = (typeof hs2.rain === 'number') ? Math.round(hs2.rain) + '%' : '--';
          var hWind = (typeof hs2.wind === 'number') ? Math.round(hs2.wind) + ' km/h' : '--';
          var hHumidity = (typeof hs2.humidity === 'number') ? Math.round(hs2.humidity) + '%' : '--';
          var hTime = hd.time || hs2.time || '--';
          var hCond = _shortCond(hs2.condition) || '--';
          cards += '<article class="fcf-h-card" aria-label="' + _esc(hTime + ' · ' + hCond + ' · ' + hTemp) + '">' +
            '<span class="fcf-h-time">' + _esc(hTime) + '</span>' +
            '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(hs2.condition) + '</span>' +
            '<span class="fcf-h-temp">' + hTemp + '</span>' +
            '<span class="fcf-h-cond">' + _esc(hCond) + '</span>' +
            '<span class="fcf-h-metrics">' +
              '<span class="fcf-h-metric"><span>🌧️</span><b>' + _esc(hRain) + '</b></span>' +
              '<span class="fcf-h-metric"><span>💨</span><b>' + _esc(hWind) + '</b></span>' +
              '<span class="fcf-h-metric"><span>💧</span><b>' + _esc(hHumidity) + '</b></span>' +
            '</span>' +
          '</article>';
        }
        if (cards) {
          hourlyHtml = '<div class="fcf-hourly-title">' + _esc(_t('widget.forecastFull.hourlyTitle', 'Hourly forecast')) + '</div>' +
            '<div class="fcf-hourly-grid" data-fcf-hour-count="' + hourlyCount + '">' + cards + '</div>';
        }
      }
      if (!hourlyHtml) {
        hourlyHtml = '<div class="fcf-hourly-empty" role="status">' +
          _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) +
        '</div>';
      }

      var haz;
      try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
      var hazCls = (haz && haz.severity && haz.hazards.length) ? ' haz-' + haz.severity : '';
      var hazChip = '';
      if (hazCls) {
        var hazTip = haz.hazards.map(function (hz) {
          return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
        }).join(' · ');
        var firstTime = haz.hazards[0].time || '';
        hazChip = '<span class="fcf-day-haz ' + haz.severity + '" title="' + _esc(hazTip) + '" aria-label="' + _esc(hazTip) + '">⚠' +
          (firstTime ? ' <b>' + _esc(firstTime) + '</b>' : '') + '</span>';
      }

      html += '<div class="fcf-day-row' + (isToday ? ' today' : '') + (isToday ? ' selected open' : '') + (inTrip ? ' trip' : '') + hazCls + '">' +
        '<button type="button" class="fcf-day-head" aria-expanded="' + (isToday ? 'true' : 'false') + '" aria-controls="fcf-hourly-' + di + '">' +
          '<span class="fcf-day-name">' + _esc(name) + '</span>' +
          (inTrip ? '<span class="fcf-trip-chip" aria-label="Trip day">🎒 Trip</span>' : '') +
          '<span class="fcf-day-emoji" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
          '<span class="fcf-day-cond">' + _esc(_shortCond(cond) || '--') + '</span>' +
          (maxRain > 0 ? '<span class="fcf-day-rain' + (hazCls ? ' fc-rain-' + haz.severity : '') + '">🌧️ ' + Math.round(maxRain) + '%</span>' : '') +
          hazChip +
          '<span class="fcf-day-temps">' + (high != null ? Math.round(high) + '°' : '--') + ' <span class="lo">' + (low != null ? Math.round(low) + '°' : '--') + '</span></span>' +
          '<span class="fcf-day-chevron" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="fcf-hourly" id="fcf-hourly-' + di + '" role="region" aria-label="' + _esc(name) + ' hourly forecast">' + hourlyHtml + '</div>' +
      '</div>';
    }

    return html + '</div>';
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

  function _buildHazards(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var any = false;
    var html = '<div class="fcf-section-title">⚠️ Hazards</div><div class="fcf-haz-list">';
    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;
      var haz;
      try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
      if (!haz || !haz.hazards.length) continue;
      any = true;
      var isToday = di === 0;
      var name = isToday ? 'Today' : (day.weekday || 'Day ' + (di + 1));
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
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ demo: opts.demo, locName: locName }),
      i18nKey: 'widget.title.forecastFull'
    });

    var body = _buildHero(wx) +
      '<div class="fcf-metrics">' + _buildMetrics(wx) + '</div>';

    // Trend chart (shared builder, bigger canvas for the full panel)
    if (typeof window !== 'undefined' && typeof window.forecastTrendSvg === 'function' &&
        wx && wx.days && wx.days.length >= 2) {
      var trendSvg = window.forecastTrendSvg(wx.days, { prefix: 'fcfTrend', w: 560, h: 132 });
      if (trendSvg) {
        body += '<div class="fcf-trend-wrap"><div class="fcf-section-title">Temperature Trend</div>' +
          trendSvg.replace('fc-trend-svg', 'fc-trend-svg fcf-trend-svg') +
        '</div>';
      }
    }

    body += _buildDayList(wx);
    // Hazards section (user request): per-day unified red/yellow rows with
    // the hazard time; tapping reveals Remind / Add-to-calendar actions.
    body += _buildHazards(wx);

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    // User request: the Forecast Full panel must NOT mount the shared
    // Conditions Preview card (the #td-forecast-env surface) — the panel is
    // the deep-dive forecast; conditions live in the designer + briefing.

    _wireHazards(slotEl);

    // Wire expand/collapse of day rows (event delegation)
    var rows = slotEl.querySelectorAll('.fcf-day-head');
    for (var ri = 0; ri < rows.length; ri++) {
      (function (headBtn) {
        headBtn.addEventListener('click', function () {
          var row = headBtn.closest ? headBtn.closest('.fcf-day-row') : null;
          if (!row) return;
          var isOpen = row.classList.contains('open');
          var list = headBtn.closest ? headBtn.closest('.fcf-day-list') : null;
          if (list && typeof list.querySelectorAll === 'function') {
            var openRows = list.querySelectorAll('.fcf-day-row.open');
            for (var oi = 0; oi < openRows.length; oi++) {
              openRows[oi].classList.remove('open', 'selected');
              var openHead = openRows[oi].querySelector ? openRows[oi].querySelector('.fcf-day-head') : null;
              if (openHead) openHead.setAttribute('aria-expanded', 'false');
            }
          }
          if (!isOpen) {
            row.classList.add('open', 'selected');
            headBtn.setAttribute('aria-expanded', 'true');
          }
        });
      })(rows[ri]);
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
