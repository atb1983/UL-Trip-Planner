/**
 * ForecastWidget.mjs — dashboard multi-day weather forecast widget.
 * ===================================================================
 *
 * Shows 4-5 day forecast cards with:
 *   - Day name + date
 *   - Weather condition emoji
 *   - High / Low temps (scanned from hourly slots)
 *   - Rain probability
 *   - Brief condition text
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
    + '.fc-cards-row{display:flex;gap:8px;overflow-x:auto;padding:0 0 4px;scrollbar-width:thin}'
    + '.fc-day-card{display:flex;flex-direction:column;align-items:center;gap:5px;flex:1;min-width:72px;padding:10px 8px 12px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.06);border-radius:12px;transition:background 0.15s ease,border-color 0.15s ease}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2)}'
    + '.fc-day-today{background:rgba(6,182,212,0.08);border-color:rgba(6,182,212,0.25)}'
    + '.fc-day-head{display:flex;flex-direction:column;align-items:center;gap:1px}'
    + '.fc-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.3px}'
    + '.fc-day-date{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.fc-day-emoji{font-size:28px;line-height:1;margin:2px 0}'
    + '.fc-day-temps{display:flex;flex-direction:column;align-items:center;gap:0}'
    + '.fc-day-high{font-family:Outfit,sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.fc-day-low{font-size:11px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.2}'
    + '.fc-day-cond{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:600;text-transform:capitalize;letter-spacing:0.2px}'
    + '.fc-day-rain{font-size:10px;color:#60a5fa;font-weight:700}'
    + '.fc-empty-body{padding:12px 4px;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '[data-widget-state="mini"] .fc-cards-row{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important;gap:10px}';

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

    // Build 5 placeholder day cards
    var cardsHtml = '';
    var dayLabels = ['Today', 'Tue', 'Wed', 'Thu', 'Fri'];
    for (var di = 0; di < 5; di++) {
      var isToday = di === 0;
      cardsHtml +=
        '<div class="fc-day-card' + (isToday ? ' fc-day-today' : '') + '" data-bind="fc-day-' + di + '">' +
          '<div class="fc-day-head">' +
            '<span class="fc-day-name" data-bind="fc-name-' + di + '">' + dayLabels[di] + '</span>' +
            '<span class="fc-day-date" data-bind="fc-date-' + di + '">--</span>' +
          '</div>' +
          '<span class="fc-day-emoji" data-bind="fc-emoji-' + di + '">⛅</span>' +
          '<div class="fc-day-temps">' +
            '<span class="fc-day-high" data-bind="fc-high-' + di + '">--</span>' +
            '<span class="fc-day-low" data-bind="fc-low-' + di + '">--</span>' +
          '</div>' +
          '<span class="fc-day-cond" data-bind="fc-cond-' + di + '">--</span>' +
          '<span class="fc-day-rain" data-bind="fc-rain-' + di + '"></span>' +
        '</div>';
    }

    var body = h + miniPreview + '<div class="fc-cards-row" id="fc-cards-row">' + cardsHtml + '</div>';
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(body, null, { labelledBy: 'forecast-widget-title' });
  })();

  // ── Fill in real data into the already-rendered template ──────
  function _renderData(slotEl, weather) {
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };

    if (!weather || !weather.days || weather.days.length === 0) {
      // No forecast data yet — leave placeholders, show loading
      return;
    }

    var days = weather.days.slice(0, 5);

    // Mini-preview
    if (days.length > 0) {
      var d0 = days[0];
      var mpHigh = null, mpLow = null, mpEmoji = '⛅';
      if (d0.hourly && d0.hourly.length > 0) {
        for (var mphi = 0; mphi < d0.hourly.length; mphi++) {
          var mphs = d0.hourly[mphi];
          if (mphs.slot && typeof mphs.slot.temp === 'number') {
            if (mpHigh === null || mphs.slot.temp > mpHigh) mpHigh = mphs.slot.temp;
            if (mpLow === null || mphs.slot.temp < mpLow) mpLow = mphs.slot.temp;
          }
          if (mphi >= 11 && mphi <= 13 && mphs.slot && mphs.slot.condition && mpEmoji === '⛅') {
            mpEmoji = _conditionEmoji(mphs.slot.condition);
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
          }
          if (hi >= 11 && hi <= 13 && hs.slot && hs.slot.condition && !middayCond) {
            middayCond = hs.slot.condition;
          }
        }
      }

      var isToday = di === 0;
      var dayLabel = isToday ? 'Today' : _esc(day.weekday || '');
      var dateLabel = _esc(day.dateLabel || '');

      setText('fc-name-' + di, dayLabel);
      setText('fc-date-' + di, dateLabel);
      setText('fc-emoji-' + di, _conditionEmoji(middayCond || (day.start && day.start.condition) || ''));
      setText('fc-high-' + di, high != null ? Math.round(high) + '°' : '--');
      setText('fc-low-' + di, low != null ? Math.round(low) + '°' : '--');
      setText('fc-cond-' + di, _shortCondition(middayCond || (day.start && day.start.condition) || ''));
      setText('fc-rain-' + di, maxRain > 0 ? '🌧️ ' + Math.round(maxRain) + '%' : '');
    }
  }

  // ─── Mount ───────────────────────────────────────────────────
  function mountForecastWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var homeLocation = props.homeLocation || getHomeLocation();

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
          var weather = window.__tdWeatherService.getWeatherData(homeLocation, false, 'live');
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
            var retry = window.__tdWeatherService.getWeatherData(homeLocation, false, 'live');
            _renderData(slotEl, retry);
          }
        } catch (_) {}
      }, 500);
    };

    // First, seed the cache by fetching current weather (async).
    // This is what TodayWeatherWidget does — cachedRpc populates the
    // shared weather cache, then getWeatherData reads from it synchronously.
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getCurrentWeather',
          { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' },
          'live', false
        ).then(function () {
          // Cache is now seeded — try getWeatherData immediately
          doFetch();
        }).catch(function () {
          // cachedRpc failed — try getWeatherData directly anyway
          doFetch();
        });
      } else {
        // No cachedRpc available — try getWeatherData directly
        setTimeout(doFetch, 200);
      }
    } catch (_) {
      setTimeout(doFetch, 200);
    }
  }

  function unmountForecastWidget(slotEl) {
    if (slotEl) {
      // Unsubscribe from plugin events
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
    // Re-read from the weather service to get full forecast data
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
