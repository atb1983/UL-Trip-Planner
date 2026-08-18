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

import { _buildDemoWeather } from '/js/widgets/ForecastWidget.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  // Demo fallback chrome (bottom) mirrors the compact widget's gold
  // warning notice.
  var FCF_CSS = ''
    + '.fcf-panel{display:flex;flex-direction:column;gap:12px;padding:2px 0 0;}'
    + '.fcf-hero{display:flex;align-items:center;gap:14px;padding:14px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(59,130,246,0.06));border:1px solid rgba(6,182,212,0.22);}'
    + '.fcf-hero-ico{font-size:44px;line-height:1;flex-shrink:0;filter:drop-shadow(0 0 14px rgba(6,182,212,0.4));}'
    + '.fcf-hero-main{flex:1;min-width:0;}'
    + '.fcf-hero-cond{font-family:Outfit,sans-serif;font-weight:850;font-size:34px;line-height:1;color:var(--text-primary,#f8fafc);letter-spacing:-0.5px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-grade-freezing{color:#7dd3fc}.fcf-grade-cold{color:#60a5fa}.fcf-grade-mild{color:#2dd4bf}.fcf-grade-warm{color:#fbbf24}.fcf-grade-hot{color:#f87171}'
    + '.fcf-hero-desc{font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;text-transform:capitalize;}'
    + '.fcf-hero-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;margin-top:2px;}'
    + '.fcf-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px;}'
    + '.fcf-meta-left{font-size:11px;color:var(--text-secondary,#94a3b8);font-weight:600;}'
    + '.fcf-meta-left b{color:var(--text-primary,#f8fafc);font-weight:700;}'
    + '.fcf-meta-right{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-meta-right b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-range{font-size:11px;color:var(--text-tertiary,#64748b);font-weight:700;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-range b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '.fcf-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
    + '.fcf-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;}'
    + '.fcf-cell:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2);}'
    + '.fcf-cell-ico{font-size:18px;line-height:1;}'
    + '.fcf-cell-k{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-cell-v{font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-trend-wrap{padding:14px 10px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    // User request: breathing room above the "5-Day Outlook" title.
    + '.fcf-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;padding-top:10px;}'
    + '.fcf-metrics{margin:2px 0;}'
    + '.fcf-day-list{display:flex;flex-direction:column;gap:6px;}'
    + '.fcf-day-row{border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);overflow:hidden;}'
    + '.fcf-day-row.today{border-color:rgba(6,182,212,0.28);background:rgba(6,182,212,0.05);}'
    // margin:0 neutralizes the legacy _forms.css `button { margin-top: 25px }`
    // leak (AGENTS.md §5.2) — without it the day-head row is pushed down.
    + '.fcf-day-head{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:9px 12px;background:transparent;border:none;cursor:pointer;color:inherit;font-family:inherit;text-align:left;transition:background 0.12s ease;}'
    + '.fcf-day-head:hover{background:rgba(6,182,212,0.07);}'
    + '.fcf-day-head:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-1px;}'
    + '.fcf-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);min-width:64px;text-transform:uppercase;letter-spacing:0.4px;}'
    + '.fcf-day-emoji{font-size:20px;line-height:1;flex-shrink:0;}'
    + '.fcf-day-cond{flex:1;min-width:0;font-size:10.5px;color:var(--text-secondary,#94a3b8);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.fcf-day-temps{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;flex-shrink:0;}'
    + '.fcf-day-temps .lo{color:var(--text-tertiary,#64748b);font-weight:700;}'
    + '.fcf-day-rain{font-size:10px;color:var(--accent,#06b6d4);font-weight:700;flex-shrink:0;}'
    + '.fcf-day-chevron{font-size:9px;color:var(--text-tertiary,#64748b);flex-shrink:0;transition:transform 0.2s ease;}'
    + '.fcf-day-row.open .fcf-day-chevron{transform:rotate(180deg);}'
    + '.fcf-hourly{display:none;padding:2px 12px 12px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-day-row.open .fcf-hourly{display:block;}'
    + '.fcf-hourly-strip{display:flex;gap:6px;overflow-x:auto;padding-top:10px;scrollbar-width:thin;}'
    + '.fcf-h-card{flex:1;min-width:46px;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;}'
    + '.fcf-h-time{font-size:8.5px;color:var(--text-tertiary,#64748b);font-weight:600;}'
    + '.fcf-h-ico{font-size:14px;line-height:1;}'
    + '.fcf-h-temp{font-family:Outfit,sans-serif;font-weight:800;font-size:10.5px;color:var(--text-primary,#f8fafc);}'
    + '.fcf-h-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;}'
    + '.fcf-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '.fcf-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px;}'
    + '.fcf-demo-notice{display:flex;align-items:center;gap:9px;margin:0 0 12px;padding:8px 10px;border:1px solid rgba(241,196,15,0.35);border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(241,196,15,0.12),rgba(245,158,11,0.04));color:var(--text-secondary,#94a3b8);}'
    + '.fcf-demo-mark{display:inline-flex;align-items:center;justify-content:center;width:25px;height:25px;border-radius:7px;background:color-mix(in srgb,var(--warning,#f59e0b) 18%,transparent);color:var(--warning,#f59e0b);font-size:14px;flex-shrink:0;}'
    + '.fcf-demo-copy{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;}'
    + '.fcf-demo-text{font-size:10px;font-weight:600;line-height:1.3;}'
    + '.fcf-demo-action{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:auto;min-width:max-content;min-height:44px;box-sizing:border-box;margin:0;padding:8px 10px;border:1px solid color-mix(in srgb,var(--warning,#f59e0b) 45%,transparent);border-radius:7px;background:color-mix(in srgb,var(--warning,#f59e0b) 14%,transparent);color:var(--text-primary,#f8fafc);font:800 9px/1 Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap;transition:background .15s ease,transform .15s ease;}'
    + '.fcf-demo-action:hover{background:color-mix(in srgb,var(--warning,#f59e0b) 24%,transparent);transform:translateY(-1px)}'
    + '.fcf-demo-action:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.fcf-cell,.fcf-day-head{transition:none!important}.fcf-day-chevron{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _condEmoji(c) {
    if (typeof window !== 'undefined' && typeof window.forecastConditionEmoji === 'function') {
      return window.forecastConditionEmoji(c);
    }
    if (!c) return '⛅';
    var s = String(c).toLowerCase();
    if (s.indexOf('thunder') !== -1 || s.indexOf('storm') !== -1) return '⛈️';
    if (s.indexOf('rain') !== -1 || s.indexOf('drizzle') !== -1 || s.indexOf('shower') !== -1) return '🌧️';
    if (s.indexOf('snow') !== -1 || s.indexOf('sleet') !== -1 || s.indexOf('ice') !== -1) return '❄️';
    if (s.indexOf('mist') !== -1 || s.indexOf('fog') !== -1 || s.indexOf('haze') !== -1) return '🌫️';
    if (s.indexOf('cloud') !== -1 || s.indexOf('overcast') !== -1) return '☁️';
    if (s.indexOf('clear') !== -1) return '☀️';
    return '⛅';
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

  // User request: the full forecast shows when it was refreshed — the
  // data is fetched at render time, so "Updated at" is the render clock.
  function _fmtUpdatedAt() {
    try {
      var now = new Date();
      return String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    } catch (_) { return '--:--'; }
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

    return '<div class="fcf-grid">' +
      cell('💨', 'Wind', wind != null ? Math.round(wind) + ' km/h' : '--') +
      cell('🌧️', 'Rain', rain != null ? Math.round(rain) + '%' : '--') +
      cell('💧', 'Humidity', humidity != null ? Math.round(humidity) + '%' : '--') +
      cell('☀️', 'UV Index', uvi != null ? String(Math.round(uvi)) : '--') +
      cell('🌅', 'Sunrise', _esc(sunrise || '--')) +
      cell('🌇', 'Sunset', _esc(sunset || '--')) +
    '</div>';
  }

  // ── Per-day rows with expandable hourly strips ────────────────
  function _buildDayList(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var html = '<div class="fcf-section-title">5-Day Outlook</div><div class="fcf-day-list">';

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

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

      // Sample hourly to ~8 cards
      var hourlyHtml = '';
      if (day.hourly && day.hourly.length) {
        var step = Math.max(1, Math.round(day.hourly.length / 8));
        var cards = '';
        for (var h2 = 0; h2 < day.hourly.length; h2 += step) {
          var hd = day.hourly[h2];
          if (!hd || !hd.slot) continue;
          var hTemp = (typeof hd.slot.temp === 'number') ? Math.round(hd.slot.temp) + '°' : '--';
          var hRain = (typeof hd.slot.rain === 'number' && hd.slot.rain > 0) ? Math.round(hd.slot.rain) + '%' : '';
          var hTime = hd.time || hd.slot.time || '';
          if (typeof hTime === 'string' && hTime.length > 5) hTime = hTime.slice(0, 5);
          cards += '<div class="fcf-h-card">' +
            '<span class="fcf-h-time">' + _esc(hTime) + '</span>' +
            '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(hd.slot.condition) + '</span>' +
            '<span class="fcf-h-temp">' + hTemp + '</span>' +
            (hRain ? '<span class="fcf-h-rain">' + hRain + '</span>' : '') +
          '</div>';
        }
        if (cards) {
          hourlyHtml = '<div class="fcf-hourly-strip">' + cards + '</div>';
        }
      }

      html += '<div class="fcf-day-row' + (isToday ? ' today' : '') + '">' +
        '<button type="button" class="fcf-day-head" aria-expanded="false" aria-controls="fcf-hourly-' + di + '">' +
          '<span class="fcf-day-name">' + _esc(name) + '</span>' +
          '<span class="fcf-day-emoji" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
          '<span class="fcf-day-cond">' + _esc(_shortCond(cond) || '--') + '</span>' +
          '<span class="fcf-day-temps">' + (high != null ? Math.round(high) + '°' : '--') + ' <span class="lo">' + (low != null ? Math.round(low) + '°' : '--') + '</span></span>' +
          (maxRain > 0 ? '<span class="fcf-day-rain">🌧️ ' + Math.round(maxRain) + '%</span>' : '') +
          '<span class="fcf-day-chevron" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="fcf-hourly" id="fcf-hourly-' + di + '" role="region" aria-label="' + _esc(name) + ' hourly forecast">' + hourlyHtml + '</div>' +
      '</div>';
    }

    return html + '</div>';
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

  function _renderDemo(slotEl, homeLocation) {
    if (!slotEl) return;
    var demoWx;
    try { demoWx = _buildDemoWeather(); } catch (_) {}
    if (!demoWx || !demoWx.days || !demoWx.days.length) {
      slotEl.innerHTML = '';
      return;
    }
    _render(slotEl, demoWx, homeLocation, { demo: true });
  }

  function _render(slotEl, wx, homeLocation, opts) {
    if (!slotEl) return;
    opts = opts || {};

    var locName = (homeLocation && homeLocation.name) || '';
    var metaHtml = opts.demo
      // Gold "Demo data" badge (matches the compact widget's demo state).
      ? '<span class="w-meta warning">' + _esc('Demo data') + '</span>'
      : '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: metaHtml,
      i18nKey: 'widget.title.forecastFull'
    });

    var body = (opts.demo
      ? '<div class="fcf-demo-notice" role="status">' +
          '<span class="fcf-demo-mark" aria-hidden="true">🎭</span>' +
          '<div class="fcf-demo-copy"><span class="fcf-demo-text">' + _esc('Add an OpenWeather API key to unlock live forecasts.') + '</span></div>' +
          '<button type="button" class="fcf-demo-action" data-fcf-demo-action="1">' + _esc('Add API key') + '</button>' +
        '</div>'
      : '') +
      _buildHero(wx) +
      // User request: the full forecast shows WHERE it's for + when it was
      // refreshed (location · updated at), right under the hero.
      '<div class="fcf-meta-row">' +
        '<span class="fcf-meta-left">📍 <b>' + _esc(locName || '--') + '</b></span>' +
        '<span class="fcf-meta-right">Updated <b>' + _fmtUpdatedAt() + '</b></span>' +
      '</div>' +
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

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    // Wire expand/collapse of day rows (event delegation)
    var rows = slotEl.querySelectorAll('.fcf-day-head');
    for (var ri = 0; ri < rows.length; ri++) {
      (function (headBtn) {
        headBtn.addEventListener('click', function () {
          var row = headBtn.closest ? headBtn.closest('.fcf-day-row') : null;
          if (!row) return;
          var isOpen = row.classList.contains('open');
          row.classList.toggle('open', !isOpen);
          headBtn.setAttribute('aria-expanded', String(!isOpen));
        });
      })(rows[ri]);
    }

    // Demo state: wire the Add API key deep-link.
    if (opts.demo) {
      var demoBtn = slotEl.querySelector('[data-fcf-demo-action]');
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function () { _openFullApiKeySetup(); });
      }
    }
  }

  // ── Mount ─────────────────────────────────────────────────────
  function mountForecastFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var homeLocation = props.homeLocation || getHomeLocation();

    if (!homeLocation || typeof homeLocation.lat !== 'number' ||
        (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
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
      }
      return;
    }

    // Render a loading shell first
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, { i18nKey: 'widget.title.forecastFull' });
    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
      headerHtml + '<div class="fcf-empty">Loading forecast…</div>', 'forecast-full-widget'
    );

    // Fetch via server-side RPC (same path as the compact widget)
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' },
          'live', false,
          { forceRefresh: !!props.forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0) {
            _render(slotEl, data, homeLocation);
          } else {
            // No API key / provider unavailable → demo data with a gold
            // badge + Add API key CTA (never an eternal loading shell).
            _renderDemo(slotEl, homeLocation);
          }
        }).catch(function () {
          _renderDemo(slotEl, homeLocation);
        });
      }
    } catch (_) {}
  }

  function unmountForecastFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Window + registry wiring ──────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountForecastFull = mountForecastFull;
    window.unmountForecastFull = unmountForecastFull;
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
export { mountForecastFull, unmountForecastFull };
