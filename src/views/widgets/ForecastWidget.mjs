/**
 * ForecastWidget.mjs — dashboard multi-day weather forecast widget.
 * ===================================================================
 *
 * Shows a 5-day forecast with:
 *   - "Today" hero: condition emoji + text, high/low, rain chance
 *   - SVG temperature-trend band chart (highs vs lows across the week)
 *   - Compact 5-day card strip (weekday, emoji, high/low, rain)
 *   - Collapsed mini-preview with today's emoji + temps
 *
 * Mount contract:
 *   window.mountForecastWidget(slotEl, props)
 *   window.unmountForecastWidget(slotEl)
 *   window.refreshForecastWidget(slotEl, data)
 *
 * Pattern: renders UI structure first with -- placeholders, then fills
 * data from cachedRpc('getWeatherForecast') (server-side RPC that has
 * access to the OpenWeatherMap API key).
 * Only shows the "Set your home location" empty state when location is
 * truly missing — not when weather data hasn't loaded yet.
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  var FORECAST_CSS = ''
    + '.fc-hero{display:flex;align-items:center;gap:12px;margin:4px 0 10px;padding:10px 12px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(59,130,246,0.05));border:1px solid rgba(6,182,212,0.22);}'
    + '.fc-hero-ico{font-size:32px;line-height:1;flex-shrink:0;filter:drop-shadow(0 0 12px rgba(6,182,212,0.35));}'
    + '.fc-hero-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}'
    + '.fc-hero-today{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fc-hero-cond{font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);text-transform:capitalize;line-height:1.15;}'
    + '.fc-hero-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.3;}'
    + '.fc-hero-right{flex-shrink:0;text-align:right;}'
    + '.fc-hero-temp{font-family:Outfit,sans-serif;font-weight:850;font-size:24px;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;letter-spacing:-0.5px;}'
    + '.fc-hero-range{font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);margin-top:3px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fc-trend-wrap{margin:0 0 10px;}'
    + '.fc-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    + '.fc-card-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}'
    + '.fc-day-card{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 2px 10px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.07);border-color:rgba(6,182,212,0.25);transform:translateY(-1px)}'
    + '.fc-day-today{background:rgba(6,182,212,0.10);border-color:rgba(6,182,212,0.28)}'
    + '.fc-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.4px;line-height:1;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.fc-day-emoji{font-size:18px;line-height:1;margin:1px 0}'
    + '.fc-day-high{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.fc-day-low{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.2}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1}'
    + '.fc-grade-freezing{color:#7dd3fc}.fc-grade-cold{color:#60a5fa}.fc-grade-mild{color:#2dd4bf}.fc-grade-warm{color:#fbbf24}.fc-grade-hot{color:#f87171}'
    + '.fc-mini-preview{display:none;gap:10px;align-items:center}'
    + '.fc-mp-emoji{font-size:20px;line-height:1}'
    + '.fc-mp-txt{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-secondary,#94a3b8)}'
    + '.fc-mp-high{font-family:Outfit,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc)}'
    + '.fc-mp-low{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700}'
    + '[data-widget-state="mini"] .fc-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .fc-hero{display:none!important}'
    + '[data-widget-state="mini"] .fc-trend-wrap{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important}'
    + '.fc-empty-body{padding:4px 0;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    // ── Compact header (Forecast first pilot) ────────────────────────
    // The shared .w-h chrome reserves ~28px for the WAM trigger + 6px
    // padding + 10px margin ≈ 45px before content. Scoped override for
    // this widget: tighter card padding, slim header row, smaller trigger.
    + '[data-widget="Forecast"] .widget{padding:12px 14px}'
    + '[data-widget="Forecast"] .widget .w-h{padding-bottom:3px;border-bottom-color:rgba(255,255,255,0.08);margin-bottom:6px}'
    + '[data-widget="Forecast"] .widget .w-h .w-emoji{font-size:13px}'
    + '[data-widget="Forecast"] .widget .w-h .w-title{font-size:10px;letter-spacing:0.8px}'
    // UA vertical-margin reset promoted to shared WAM_CSS
    + '[data-widget="Forecast"] .widget .w-h .wam-trigger{width:22px;height:22px;border-radius:5px}'
    // Keep the collapsed mini state flush (overrides the compact padding).
    + '[data-widget="Forecast"] .widget[data-widget-state="mini"]{padding:10px 14px}'
    + '[data-widget="Forecast"] .widget[data-widget-state="mini"] .w-h{padding-bottom:0;margin-bottom:0;border-bottom:none}'
    + '@media (prefers-reduced-motion:reduce){.fc-day-card{transition:none!important}.fc-hero,.fc-trend-svg{animation:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _conditionEmoji(cond) {
    if (!cond) return '⛅';
    var c = String(cond).toLowerCase();
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return '⛈️';
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return '🌧️';
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1 || c.indexOf('ice') !== -1) return '❄️';
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return '🌫️';
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return '☁️';
    if (c.indexOf('clear') !== -1) return '☀️';
    return '⛅';
  }

  function _shortCondition(cond) {
    if (!cond) return '';
    var c = String(cond).toLowerCase();
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return 'Rain';
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1) return 'Snow';
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return 'Storm';
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return 'Fog';
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return 'Cloudy';
    if (c.indexOf('clear') !== -1) return 'Sunny';
    return cond.charAt(0).toUpperCase() + cond.slice(1).toLowerCase();
  }

  function _tempGradeClass(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  // ── SVG high/low band chart across the forecast days ──────────
  // Builds an area band between the daily highs (amber) and lows
  // (blue) with gridlines, endpoint dots and weekday labels.
  // opts: { prefix?: string, w?: number, h?: number }
  function _buildTrendSvg(days, opts) {
    if (typeof opts === 'string') opts = { prefix: opts }; // legacy callers
    opts = opts || {};
    var idPrefix = opts.prefix || 'fcTrend';
    if (!days || days.length < 2) return '';
    var w = opts.w || 340, h = opts.h || 96;
    var padL = 30, padR = 8, padT = 12, padB = 22;
    var highs = [], lows = [];
    var n = Math.min(days.length, 5);
    for (var i = 0; i < n; i++) {
      var d = days[i];
      highs.push((d && typeof d.actualHigh === 'number') ? d.actualHigh : null);
      lows.push((d && typeof d.actualLow === 'number') ? d.actualLow : null);
    }
    var min = null, max = null;
    for (var j = 0; j < n; j++) {
      if (highs[j] !== null && (max === null || highs[j] > max)) max = highs[j];
      if (lows[j] !== null && (min === null || lows[j] < min)) min = lows[j];
    }
    if (min === null || max === null) return '';
    min = Math.floor(min - 2); max = Math.ceil(max + 2);
    if (min >= max) { min -= 1; max += 1; }
    var span = max - min;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var stepX = n > 1 ? plotW / (n - 1) : 0;
    function y(v) { return padT + plotH - ((v - min) / span) * plotH; }
    function x(idx) { return padL + idx * stepX; }

    var grid = '';
    var gridStep = Math.max(1, Math.round(span / 4));
    for (var g = Math.ceil(min / gridStep) * gridStep; g <= max; g += gridStep) {
      var gy = y(g);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>';
      grid += '<text x="' + (padL - 6) + '" y="' + (gy + 3).toFixed(1) + '" fill="#64748b" font-size="8" font-weight="700" text-anchor="end" font-family="Outfit,sans-serif">' + g + '°</text>';
    }

    var hiPts = [], loPts = [], dots = '', labels = '';
    for (var i2 = 0; i2 < n; i2++) {
      var xi = x(i2).toFixed(1);
      var label = (i2 === 0 ? 'Today' : (days[i2].weekday || ''));
      labels += '<text x="' + xi + '" y="' + (h - 7) + '" fill="' + (i2 === 0 ? 'var(--accent,#06b6d4)' : 'var(--text-tertiary,#64748b)') + '" font-size="9" font-weight="800" text-anchor="middle" font-family="Outfit,sans-serif">' + _esc(label) + '</text>';
      if (highs[i2] !== null) {
        var yh = y(highs[i2]).toFixed(1);
        hiPts.push(xi + ',' + yh);
        dots += '<circle cx="' + xi + '" cy="' + yh + '" r="3" fill="#fbbf24" stroke="rgba(11,15,25,0.7)" stroke-width="1"/>';
      }
      if (lows[i2] !== null) {
        var yl = y(lows[i2]).toFixed(1);
        loPts.push(xi + ',' + yl);
        dots += '<circle cx="' + xi + '" cy="' + yl + '" r="2.6" fill="#60a5fa" stroke="rgba(11,15,25,0.7)" stroke-width="1"/>';
      }
    }
    var hiPath = hiPts.length > 1 ? 'M ' + hiPts.join(' L ') : '';
    var loPath = loPts.length > 1 ? 'M ' + loPts.join(' L ') : '';
    var area = '';
    if (hiPts.length > 1 && loPts.length > 1) {
      area = 'M ' + hiPts.join(' L ') + ' L ' + loPts.slice().reverse().join(' L ') + ' Z';
    }
    var gradId = idPrefix + 'Area';
    return '<svg class="fc-trend-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Temperature trend chart">' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.22"/>' +
      '<stop offset="100%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.02"/>' +
      '</linearGradient></defs>' +
      grid +
      (area ? '<path d="' + area + '" fill="url(#' + gradId + ')"/>' : '') +
      (loPath ? '<path d="' + loPath + '" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' : '') +
      (hiPath ? '<path d="' + hiPath + '" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' : '') +
      dots + labels +
      '</svg>';
  }

  function getHomeLocation() {
    // Canonical path: globalLocationStore.
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') return flat;
      } catch (_) {}
    }
    // Fallback: read directly from localStorage.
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

  // ── Empty state: NO location set ────────────────────────────
  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌤️', 'Forecast', null, { titleId: 'forecast-widget-title', i18nKey: 'widget.title.forecast' });
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="fc-empty-body">' +
        '<p class="fc-empty-text">Set your home location to see the weather forecast.</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="forecast-set-location-btn" ' +
                'aria-label="Set home location to enable forecast">' +
          '<span>📍 Set Location</span>' +
        '</button>' +
      '</div>',
      null,
      { labelledBy: 'forecast-widget-title' }
    );
  })();

  // ── Populated template: renders UI structure, data filled later ──
  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌤️', 'Forecast', null, { titleId: 'forecast-widget-title', i18nKey: 'widget.title.forecast' });

    // Mini-preview: shown when widget is collapsed
    var miniPreview = '<div class="widget-mini-preview fc-mini-preview" id="fc-mini-preview">' +
      '<span class="fc-mp-emoji" aria-hidden="true" data-bind="fc-mp-emoji">⛅</span>' +
      '<span class="fc-mp-txt">Today</span>' +
      '<span class="fc-mp-high" data-bind="fc-mp-high">--</span>' +
      '<span class="fc-mp-low" data-bind="fc-mp-low">--</span>' +
    '</div>';

    // Today hero strip
    var heroHtml =
      '<div class="fc-hero">' +
        '<span class="fc-hero-ico" aria-hidden="true" data-bind="fc-hero-emoji">⛅</span>' +
        '<div class="fc-hero-main">' +
          '<span class="fc-hero-today">Today</span>' +
          '<span class="fc-hero-cond" data-bind="fc-hero-cond">--</span>' +
          '<span class="fc-hero-sub" data-bind="fc-hero-sub"></span>' +
        '</div>' +
        '<div class="fc-hero-right">' +
          '<div class="fc-hero-temp" data-bind="fc-hero-temp">--</div>' +
          '<div class="fc-hero-range" data-bind="fc-hero-range">-- / --</div>' +
        '</div>' +
      '</div>';

    // Temperature trend band chart (filled in by _renderData)
    var trendHtml = '<div class="fc-trend-wrap" id="fc-trend-chart"></div>';

    // Build 5 placeholder day cards in a compact 5-column grid
    var cardsHtml = '';
    var dayLabels = ['Today', 'Tue', 'Wed', 'Thu', 'Fri'];
    for (var di = 0; di < 5; di++) {
      var isToday = di === 0;
      cardsHtml +=
        '<div class="fc-day-card' + (isToday ? ' fc-day-today' : '') + '" data-bind="fc-day-' + di + '">' +
          '<span class="fc-day-name" data-bind="fc-name-' + di + '">' + dayLabels[di] + '</span>' +
          '<span class="fc-day-emoji" data-bind="fc-emoji-' + di + '">⛅</span>' +
          '<span class="fc-day-high fc-grade-mild" data-bind="fc-high-' + di + '">--</span>' +
          '<span class="fc-day-low" data-bind="fc-low-' + di + '">--</span>' +
          '<span class="fc-day-rain" data-bind="fc-rain-' + di + '"></span>' +
        '</div>';
    }

    var body = h + miniPreview + heroHtml + trendHtml + '<div class="fc-card-strip" id="fc-cards-row">' + cardsHtml + '</div>';
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(body, null, { labelledBy: 'forecast-widget-title' });
  })();

  // ── Fill in real data into the already-rendered template ─────
  function _renderData(slotEl, weather) {
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };
    var setAttr = function (bind, attr, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].setAttribute(attr, String(val)); }
    };

    if (!weather || !weather.days || weather.days.length === 0) {
      return;
    }

    var days = weather.days.slice(0, 5);

    // Mini-preview
    if (days.length > 0) {
      var d0 = days[0];
      var mpHigh = null, mpLow = null, mpEmoji = '⛅';
      if (typeof d0.actualHigh === 'number') mpHigh = d0.actualHigh;
      if (typeof d0.actualLow === 'number') mpLow = d0.actualLow;
      if (d0.hourly && d0.hourly.length > 0) {
        for (var mphi = 0; mphi < d0.hourly.length; mphi++) {
          var mphs = d0.hourly[mphi];
          if (mphs.slot) {
            if (typeof mphs.slot.temp === 'number') {
              if (mpHigh === null || mphs.slot.temp > mpHigh) mpHigh = mphs.slot.temp;
              if (mpLow === null || mphs.slot.temp < mpLow) mpLow = mphs.slot.temp;
            }
            if (mphi >= 11 && mphi <= 13 && mphs.slot && mphs.slot.condition && mpEmoji === '⛅') {
              mpEmoji = _conditionEmoji(mphs.slot.condition);
            }
          }
        }
      }
      setText('fc-mp-emoji', mpEmoji);
      setText('fc-mp-high', mpHigh != null ? Math.round(mpHigh) + '°' : '--');
      setText('fc-mp-low', mpLow != null ? Math.round(mpLow) + '°' : '--');
    }

    // Today hero
    var hero = days[0];
    if (hero) {
      var hHigh = null, hLow = null, hRain = 0, hCond = '', hEmoji = '⛅';
      if (typeof hero.actualHigh === 'number') hHigh = hero.actualHigh;
      if (typeof hero.actualLow === 'number') hLow = hero.actualLow;
      if (hero.hourly && hero.hourly.length > 0) {
        for (var hhi = 0; hhi < hero.hourly.length; hhi++) {
          var hs = hero.hourly[hhi];
          if (hs.slot) {
            if (typeof hs.slot.temp === 'number') {
              if (hHigh === null || hs.slot.temp > hHigh) hHigh = hs.slot.temp;
              if (hLow === null || hs.slot.temp < hLow) hLow = hs.slot.temp;
            }
            if (typeof hs.slot.rain === 'number' && hs.slot.rain > hRain) hRain = hs.slot.rain;
            if (hhi >= 11 && hhi <= 13 && hs.slot && hs.slot.condition && !hCond) hCond = hs.slot.condition;
          }
        }
      }
      if (!hCond && hero.start && hero.start.condition) hCond = hero.start.condition;
      hEmoji = _conditionEmoji(hCond);
      var temp = (weather.current && typeof weather.current.temp === 'number') ? weather.current.temp : hHigh;
      setText('fc-hero-emoji', hEmoji);
      setText('fc-hero-cond', _shortCondition(hCond) || '--');
      var grade = _tempGradeClass(temp);
      setAttr('fc-hero-cond', 'class', 'fc-hero-cond fc-grade-' + grade);
      setText('fc-hero-sub', hRain > 0 ? '🌧️ ' + Math.round(hRain) + '% rain chance' : (hCond ? 'Mostly ' + _shortCondition(hCond) : ''));
      setText('fc-hero-temp', temp != null ? Math.round(temp) + '°' : '--');
      setText('fc-hero-range', (hHigh != null ? Math.round(hHigh) + '°' : '--') + ' / ' + (hLow != null ? Math.round(hLow) + '°' : '--'));
    }

    // Temperature trend band chart
    var chartEl = slotEl.querySelector('#fc-trend-chart');
    if (chartEl && typeof chartEl.innerHTML !== 'undefined') {
      chartEl.innerHTML = _buildTrendSvg(days, 'fcTrend');
    }

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

      var high = null, low = null;
      if (typeof day.actualHigh === 'number') high = day.actualHigh;
      if (typeof day.actualLow === 'number') low = day.actualLow;

      var maxRain = 0;
      var middayCond = '';
      if (day.hourly && day.hourly.length > 0) {
        for (var hi = 0; hi < day.hourly.length; hi++) {
          var hs2 = day.hourly[hi];
          if (hs2.slot) {
            if (typeof hs2.slot.temp === 'number') {
              if (high === null || hs2.slot.temp > high) high = hs2.slot.temp;
              if (low === null || hs2.slot.temp < low) low = hs2.slot.temp;
            }
            if (typeof hs2.slot.rain === 'number' && hs2.slot.rain > maxRain) {
              maxRain = hs2.slot.rain;
            }
            if (hi >= 11 && hi <= 13 && hs2.slot && hs2.slot.condition && !middayCond) {
              middayCond = hs2.slot.condition;
            }
          }
        }
      }

      var isToday = di === 0;
      var dayLabel = isToday ? 'Today' : _esc(day.weekday || '');
      var grade2 = _tempGradeClass(high);

      setText('fc-name-' + di, dayLabel);
      setText('fc-emoji-' + di, _conditionEmoji(middayCond || (day.start && day.start.condition) || ''));
      setText('fc-high-' + di, high != null ? Math.round(high) + '°' : '--');
      setAttr('fc-high-' + di, 'class', 'fc-day-high fc-grade-' + grade2);
      setText('fc-low-' + di, low != null ? Math.round(low) + '°' : '--');
      setText('fc-rain-' + di, maxRain > 0 ? '🌧️ ' + Math.round(maxRain) + '%' : '');
    }
  }

  // ─── Mount ───────────────────────────────────────────────────
  function mountForecastWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var homeLocation = props.homeLocation || getHomeLocation();
    var forceRefresh = !!props.forceRefresh;

    // Only show "Set location" when location is truly missing
    if (!homeLocation || typeof homeLocation.lat !== 'number' ||
        (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      var ctaBtn = slotEl.querySelector('#forecast-set-location-btn');
      if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
        ctaBtn.addEventListener('click', function () {
          if (typeof window === 'undefined') return;
          if (typeof window.globalHandleLocationBadgeClick === 'function') {
            try { window.globalHandleLocationBadgeClick(); } catch (_) {}
          }
        });
      }
      return;
    }

    // Render the UI structure first with placeholders
    slotEl.innerHTML = POPULATED_TEMPLATE;

    // Use props.weather immediately if provided.
    if (props.weather) {
      _renderData(slotEl, props.weather);
      return;
    }

    // Fetch forecast data via server-side RPC (cachedRpc goes through
    // the GAS backend which has access to the OpenWeatherMap API key).
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' },
          'live', false,
          { forceRefresh: forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0) {
            _renderData(slotEl, data);
          }
        }).catch(function () {
          // Silently fail — widget keeps placeholder state
        });
      }
    } catch (_) {}
  }

  function unmountForecastWidget(slotEl) {
    if (slotEl) {
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.off === 'function') {
        try { window.PluginEventBus.off('weather', 'data:updated', _handleWeatherUpdate); } catch (_) {}
      }
      slotEl.innerHTML = '';
    }
  }

  // Plugin event handler — re-render when weather data arrives
  function _handleWeatherUpdate(evt) {
    if (!evt || !evt.data) return;
    try {
      var homeLoc = getHomeLocation();
      if (homeLoc && typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          { lat: homeLoc.lat, lon: homeLoc.lon, name: homeLoc.name || '' },
          'live', false
        ).then(function (weather) {
          if (weather && weather.days && weather.days.length > 0) {
            var slots = document.querySelectorAll('[data-widget="Forecast"]');
            for (var si = 0; si < slots.length; si++) {
              _renderData(slots[si], weather);
            }
          }
        }).catch(function () {});
      }
    } catch (_) {}
  }

  function refreshForecastWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) {
      if (data.weather) props.weather = data.weather;
      if (data.homeLocation) props.homeLocation = data.homeLocation;
    }
    props.forceRefresh = true;
    mountForecastWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountForecastWidget = mountForecastWidget;
    window.unmountForecastWidget = unmountForecastWidget;
    window.refreshForecastWidget = refreshForecastWidget;
    // Expose the trend chart builder for the full variant + preview reuse
    window.forecastTrendSvg = _buildTrendSvg;
    window.forecastConditionEmoji = _conditionEmoji;
    window.forecastShortCondition = _shortCondition;
    window.forecastTempGrade = _tempGradeClass;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Forecast', {
        mount: mountForecastWidget,
        unmount: unmountForecastWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { _buildTrendSvg, _conditionEmoji, _shortCondition, _tempGradeClass, mountForecastWidget, refreshForecastWidget, unmountForecastWidget };
