/**
 * ForecastWidget.mjs — dashboard multi-day weather forecast widget.
 * ===================================================================
 *
 * Shows 5-day compact forecast chips with:
 *   - Day name
 *   - Weather condition emoji
 *   - High / Low temps (scanned from hourly slots)
 *   - Rain probability
 *
 * Mount contract:
 *   window.mountForecastWidget(slotEl, props)
 *   window.unmountForecastWidget(slotEl)
 *   window.refreshForecastWidget(slotEl, data)
 *
 * Pattern: renders UI structure first with -- placeholders, then fills
 * data from __tdWeatherService.getWeatherData() (mirrors TodayWeatherWidget).
 * Only shows the "Set your home location" empty state when location is
 * truly missing — not when weather data hasn't loaded yet.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  // ─── Self-contained widget CSS ────────────────────────────────
  var FORECAST_CSS = ''
    + '.fc-card-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}'
    + '.fc-day-card{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 2px 10px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2)}'
    + '.fc-day-today{background:rgba(6,182,212,0.08);border-color:rgba(6,182,212,0.25)}'
    + '.fc-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.4px;line-height:1;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.fc-day-emoji{font-size:18px;line-height:1;margin:1px 0}'
    + '.fc-day-high{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.fc-day-low{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.2}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1}'
    + '.fc-grade-freezing{color:#7dd3fc}.fc-grade-cold{color:#60a5fa}.fc-grade-mild{color:#2dd4bf}.fc-grade-warm{color:#fbbf24}.fc-grade-hot{color:#f87171}'
    + '.fc-mini-preview{display:none;gap:10px}'
    + '[data-widget-state="mini"] .fc-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important}'
    + '.fc-empty-body{padding:4px 0;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '@media (prefers-reduced-motion:reduce){.fc-day-card{transition:none!important}}';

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
    var h = window.BaseWidget.header('📅', 'Forecast', null, { titleId: 'forecast-widget-title', i18nKey: 'widget.title.forecast' });
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="fc-empty-body">' +
        '<p class="fc-empty-text">Set your home location to see the weather forecast.</p>' +
        '<button type="button" class="dashboard-qa-btn" id="forecast-set-location-btn" ' +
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
    var h = window.BaseWidget.header('📅', 'Forecast', null, { titleId: 'forecast-widget-title', i18nKey: 'widget.title.forecast' });

    // Mini-preview: shown when widget is collapsed
    var miniPreview = '<div class="widget-mini-preview fc-mini-preview" id="fc-mini-preview">' +
      '<span style="font-size:18px;" aria-hidden="true" data-bind="fc-mp-emoji">⛅</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">Today</span>' +
      '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);" data-bind="fc-mp-high">--</span>' +
      '<span style="font-size:11px;color:var(--text-tertiary,#64748b);" data-bind="fc-mp-low">--</span>' +
    '</div>';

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

    var body = h + miniPreview + '<div class="fc-card-strip" id="fc-cards-row">' + cardsHtml + '</div>';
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
          var hs = day.hourly[hi];
          if (hs.slot) {
            if (typeof hs.slot.temp === 'number') {
              if (high === null || hs.slot.temp > high) high = hs.slot.temp;
              if (low === null || hs.slot.temp < low) low = hs.slot.temp;
            }
            if (typeof hs.slot.rain === 'number' && hs.slot.rain > maxRain) {
              maxRain = hs.slot.rain;
            }
            if (hi >= 11 && hi <= 13 && hs.slot && hs.slot.condition && !middayCond) {
              middayCond = hs.slot.condition;
            }
          }
        }
      }

      var isToday = di === 0;
      var dayLabel = isToday ? 'Today' : _esc(day.weekday || '');
      var grade = _tempGradeClass(high);

      setText('fc-name-' + di, dayLabel);
      setText('fc-emoji-' + di, _conditionEmoji(middayCond || (day.start && day.start.condition) || ''));
      setText('fc-high-' + di, high != null ? Math.round(high) + '°' : '--');
      setAttr('fc-high-' + di, 'class', 'fc-day-high fc-grade-' + grade);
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

    // Seed the weather cache via cachedRpc first (mirrors TodayWeatherWidget
    // pattern: cachedRpc populates the cache, then getWeatherData reads it).
    var doFetch = function () {
      if (!slotEl || !slotEl.isConnected) return;
      try {
        if (typeof window !== 'undefined' && window.__tdWeatherService &&
            typeof window.__tdWeatherService.getWeatherData === 'function') {
          var weather = window.__tdWeatherService.getWeatherData(homeLocation, forceRefresh, 'live');
          if (weather && weather.days && weather.days.length > 0) {
            _renderData(slotEl, weather);
            return;
          }
        }
      } catch (_) {}
      // Retry once more after a longer delay (cache may need more time)
      setTimeout(function () {
        if (!slotEl || !slotEl.isConnected) return;
        try {
          if (typeof window !== 'undefined' && window.__tdWeatherService &&
              typeof window.__tdWeatherService.getWeatherData === 'function') {
            var retry = window.__tdWeatherService.getWeatherData(homeLocation, forceRefresh, 'live');
            _renderData(slotEl, retry);
          }
        } catch (_) {}
      }, 500);
    };

    // First, seed the cache by fetching current weather (async).
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getCurrentWeather',
          { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' },
          'live', false,
          { forceRefresh: forceRefresh }
        ).then(function () {
          doFetch();
        }).catch(function () {
          doFetch();
        });
      } else {
        setTimeout(doFetch, 200);
      }
    } catch (_) {
      setTimeout(doFetch, 200);
    }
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
      if (homeLoc && typeof window !== 'undefined' && window.__tdWeatherService &&
          typeof window.__tdWeatherService.getWeatherData === 'function') {
        var weather = window.__tdWeatherService.getWeatherData(homeLoc, false, 'live');
        if (weather && weather.days && weather.days.length > 0) {
          var slots = document.querySelectorAll('[data-widget="Forecast"]');
          for (var si = 0; si < slots.length; si++) {
            _renderData(slots[si], weather);
          }
        }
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
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Forecast', {
        mount: mountForecastWidget,
        unmount: unmountForecastWidget
      });
    }
  }
})();
