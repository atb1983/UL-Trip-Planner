/**
 * ForecastWidget.mjs — dashboard multi-day weather forecast widget.
 * ===================================================================
 *
 * Shows 4-5 day forecast cards with:
 *   - Day name + date
 *   - Weather condition emoji
 *   - High / Low temps (scanned from hourly slots, not feels-like)
 *   - Rain probability
 *   - Brief condition text
 *
 * Mount contract:
 *   window.mountForecastWidget(slotEl, props)
 *   window.unmountForecastWidget(slotEl)
 *   window.refreshForecastWidget(slotEl, data)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: none yet.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Weather condition → emoji ──────────────────────────────────────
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
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocationFlat(); } catch (_) { return null; }
  }

  var EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📅', 'Forecast', null, { titleId: 'forecast-widget-title' });
    return window.BaseWidget.container(
      h +
      '<div class="fc-empty-body">' +
        '<p class="fc-empty-text">Set your home location to see the weather forecast.</p>' +
      '</div>',
      null,
      { labelledBy: 'forecast-widget-title' }
    );
  })();

  function mountForecastWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var homeLocation = props.homeLocation || getHomeLocation();
    if (!homeLocation) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      return;
    }

    var weather = props.weather || null;
    if (!weather) {
      try {
        if (typeof window !== 'undefined' && window.__tdWeatherService &&
            typeof window.__tdWeatherService.getWeatherData === 'function') {
          weather = window.__tdWeatherService.getWeatherData(homeLocation, false, 'live');
        }
      } catch (_) {}
    }

    if (!weather || !weather.days || weather.days.length === 0) {
      slotEl.innerHTML = EMPTY_TEMPLATE;
      return;
    }

    var days = weather.days.slice(0, 5);

    // Build header
    var h = window.BaseWidget.header('📅', 'Forecast', null, { titleId: 'forecast-widget-title' });

    // Mini-preview: today's summary
    var miniPreview = '';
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
      var mpHighStr = mpHigh != null ? Math.round(mpHigh) + '°' : '--';
      var mpLowStr = mpLow != null ? Math.round(mpLow) + '°' : '--';
      miniPreview = '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:18px;" aria-hidden="true">' + mpEmoji + '</span>' +
        '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">Today</span>' +
        '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">' + mpHighStr + '</span>' +
        '<span style="font-size:11px;color:var(--text-tertiary,#64748b);">' + mpLowStr + '</span>' +
      '</div>';
    }

    // Build day cards
    var cardsHtml = '';
    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

      // Scan hourly for real min/max temps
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
          // Midday condition (around noon, slot 12-13h)
          if (hi >= 11 && hi <= 13 && hs.slot && hs.slot.condition && !middayCond) {
            middayCond = hs.slot.condition;
          }
        }
      }

      var emoji = _conditionEmoji(middayCond || (day.start && day.start.condition) || '');
      var condText = _shortCondition(middayCond || (day.start && day.start.condition) || '');
      var highStr = high != null ? Math.round(high) + '°' : '--';
      var lowStr = low != null ? Math.round(low) + '°' : '--';
      var rainStr = maxRain > 0 ? Math.round(maxRain) + '%' : '';

      var isToday = di === 0;
      var dayLabel = isToday ? 'Today' : _esc(day.weekday || '');
      var dateLabel = _esc(day.dateLabel || '');

      cardsHtml +=
        '<div class="fc-day-card' + (isToday ? ' fc-day-today' : '') + '">' +
          '<div class="fc-day-head">' +
            '<span class="fc-day-name">' + dayLabel + '</span>' +
            '<span class="fc-day-date">' + dateLabel + '</span>' +
          '</div>' +
          '<span class="fc-day-emoji">' + emoji + '</span>' +
          '<div class="fc-day-temps">' +
            '<span class="fc-day-high">' + highStr + '</span>' +
            '<span class="fc-day-low">' + lowStr + '</span>' +
          '</div>' +
          '<span class="fc-day-cond">' + _esc(condText) + '</span>' +
          (rainStr ? '<span class="fc-day-rain">🌧️ ' + rainStr + '</span>' : '') +
        '</div>';
    }

    var body = h + miniPreview + '<div class="fc-cards-row">' + cardsHtml + '</div>';
    var html = window.BaseWidget.container(body, null, { labelledBy: 'forecast-widget-title' });
    slotEl.innerHTML = html;
  }

  function unmountForecastWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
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
