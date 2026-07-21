/**
 * OverviewWeatherWidget.mjs — active trip Weather Snapshot overview card.
 * ========================================================================
 *
 * Shows current conditions, 4-day forecast tiles, sparkline, and
 * wind/rain/UV metrics. Reads live data from __tdWeatherService.
 *
 * Mount contract:
 *   window.mountOverviewWeatherWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountOverviewWeatherWidget(slotEl) → clears slot
 *
 * Conventions:
 *   - NO `import` / `export` statements
 *   - Window-attached; tests use vm.runInContext
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="ov-card" id="ov-weather-card">' +
      '<div class="ov-card-head">' +
        '<div class="ov-card-title"><span aria-hidden="true">🌡</span> Weather Snapshot</div>' +
        '<span class="ov-badge warning" id="ov-weather-badge" data-bind="ov-weather-badge">--</span>' +
      '</div>' +
      '<div class="ov-wx-hero">' +
        '<div class="big" aria-hidden="true"><span id="ov-wx-icon">⛅</span></div>' +
        '<div style="flex:1">' +
          '<div class="temp"><span id="ov-wx-temp" data-bind="ov-wx-temp">--</span><span class="lo" id="ov-wx-lo" data-bind="ov-wx-lo">--</span></div>' +
          '<div class="desc" id="ov-wx-desc" data-bind="ov-wx-desc">Loading conditions…</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-wx-spark" id="ov-wx-spark" aria-hidden="true">' +
        '<svg viewBox="0 0 100 48" preserveAspectRatio="none">' +
          '<defs>' +
            '<linearGradient id="wxHiFill" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#06b6d4" stop-opacity="0.35"/>' +
              '<stop offset="100%" stop-color="#06b6d4" stop-opacity="0"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<path id="ov-wx-fill" d="M6,17 L37,7 L68,19 L99,34 L99,48 L6,48 Z" fill="url(#wxHiFill)"/>' +
          '<polyline class="line" id="ov-wx-hi-line" points="6,17 37,7 68,19 99,34" fill="none" stroke="#06b6d4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<polyline id="ov-wx-lo-line" points="6,31 37,27 68,34 99,44" fill="none" stroke="#64748b" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2" opacity="0.8"/>' +
          '<circle class="hi-dot" cx="37" cy="7" r="2.4" fill="#06b6d4"/>' +
          '<circle cx="99" cy="34" r="2.2" fill="#ef4444"/>' +
        '</svg>' +
      '</div>' +
      '<div class="ov-wx-days" id="ov-wx-days">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      '<div class="ov-wx-meta" id="ov-wx-meta">' +
        '<div class="ov-wx-metacell"><div class="k">Wind</div><div class="v" id="ov-wx-wind" data-bind="ov-wx-wind">--</div></div>' +
        '<div class="ov-wx-metacell"><div class="k">Rain</div><div class="v" id="ov-wx-rain" data-bind="ov-wx-rain">--</div></div>' +
        '<div class="ov-wx-metacell"><div class="k">UV</div><div class="v" id="ov-wx-uv" data-bind="ov-wx-uv">--</div></div>' +
      '</div>' +
      '<button id="ov-confirm-weather" class="ov-ack-btn"><span class="ack-ic" aria-hidden="true">✓</span> Acknowledge forecast &amp; warnings</button>' +
      '<button type="button" class="ov-open-link" id="ov-weather-expand">Open weather detail <span class="arw" aria-hidden="true">→</span></button>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function mountOverviewWeatherWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // Fetch live weather data
    var wData = null;
    try {
      if (typeof window !== 'undefined' && window.__tdWeatherService &&
          typeof window.__tdWeatherService.getWeatherData === 'function') {
        var origin = draft.origin || '';
        var fcSource = draft.forecastSource || 'live';
        wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
      }
    } catch (_) {}

    var hasLive = !!(wData && wData.current);
    var nowTemp, nowLow;

    // Hero temp + description
    if (hasLive) {
      nowTemp = Math.round(wData.current.temp);
      nowLow = wData.current.tempMin != null ? wData.current.tempMin
        : ((wData.daily && wData.daily[0] && wData.daily[0].tempMin != null) ? wData.daily[0].tempMin : null);
      setBind(slotEl, 'ov-wx-temp', (nowTemp != null ? nowTemp : '--') + '°C');
      setBind(slotEl, 'ov-wx-lo', nowLow != null ? ' / ' + Math.round(nowLow) + '°C' : '');
      var feel = wData.current.feel != null ? Math.round(wData.current.feel) : nowTemp;
      setBind(slotEl, 'ov-wx-desc', 'feels like ' + feel + '°C');
      setBind(slotEl, 'ov-wx-wind', (wData.current.wind || '--') + ' km/h');
      setBind(slotEl, 'ov-wx-rain', (wData.current.rain || '--') + '%');
      setBind(slotEl, 'ov-wx-uv', wData.current.uvi != null ? wData.current.uvi : '--');
      setBind(slotEl, 'ov-weather-badge', 'Live');
      var badge = slotEl.querySelector('#ov-weather-badge');
      if (badge && badge.classList) {
        badge.classList.remove('warning', 'success');
        badge.classList.add('success');
      }
    } else {
      setBind(slotEl, 'ov-wx-temp', '--°C');
      setBind(slotEl, 'ov-wx-lo', '');
      setBind(slotEl, 'ov-wx-desc', 'Weather data unavailable');
      setBind(slotEl, 'ov-wx-wind', '-- km/h');
      setBind(slotEl, 'ov-wx-rain', '--%');
      setBind(slotEl, 'ov-wx-uv', '--');
      setBind(slotEl, 'ov-weather-badge', 'Unconfirmed');
    }

    // 4-day forecast tiles
    var daysEl = slotEl.querySelector('#ov-wx-days');
    if (daysEl && typeof daysEl.innerHTML !== 'undefined') {
      var daily = (wData && wData.daily) ? wData.daily : [];
      var dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      var html = '';
      for (var d = 0; d < 4; d++) {
        var day = daily[d] || {};
        var hi = day.tempMax != null ? Math.round(day.tempMax) + '°' : '--';
        var lo = day.tempMin != null ? Math.round(day.tempMin) + '°' : '--';
        var icon = day.icon || '⛅';
        var now = new Date();
        now.setDate(now.getDate() + d);
        var name = dayNames[now.getDay()];
        html += '<div class="ov-wx-tile"><div class="d">' + name + '</div><div class="i" aria-hidden="true">' + icon + '</div><div class="h">' + hi + '</div><div class="l">' + lo + '</div></div>';
      }
      daysEl.innerHTML = html;
    }

    // Border accent
    var card = slotEl.querySelector('#ov-weather-card');
    if (card && card.style) card.style.borderLeft = '4px solid #06b6d4';

    // ── Wire: Acknowledge button ────────────────────────────────────
    var ack = slotEl.querySelector('#ov-confirm-weather');
    if (ack && typeof ack.getAttribute === 'function' && ack.getAttribute('data-wired-wx-ack') === null) {
      ack.setAttribute('data-wired-wx-ack', '');
      ack.addEventListener('click', function () {
        if (typeof window.globalConfirmWeather === 'function') {
          try { window.globalConfirmWeather(); } catch (_) {}
        }
      });
    }

    // ── Wire: Open weather detail button ────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-weather-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-wx-detail') === null) {
      expandBtn.setAttribute('data-wired-wx-detail', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('weather');
        } catch (_) {}
        try {
          if (typeof window.atToggleBriefingCard === 'function') window.atToggleBriefingCard('weather', true);
        } catch (_) {}
      });
    }
  }

  function unmountOverviewWeatherWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountOverviewWeatherWidget = mountOverviewWeatherWidget;
    window.unmountOverviewWeatherWidget = unmountOverviewWeatherWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('OverviewWeather', {
        mount: mountOverviewWeatherWidget,
        unmount: unmountOverviewWeatherWidget
      });
    }
  }
})();
