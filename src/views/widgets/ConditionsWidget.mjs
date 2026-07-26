/**
 * ConditionsWidget.mjs — P2.1 PR-N — dashboard Conditions widget.
 * ===============================================================
 * Visual "Today's Conditions" card:
 *   - Big emoji + temperature with Outfit font
 *   - Condition text + feels like + min/max
 *   - 2x2 metric grid (wind, rain, UV, sunset)
 *   - Compact, clean, canonical fonts
 *
 * Mount contract:
 *   window.mountConditionsWidget(slotEl, props)
 *   window.unmountConditionsWidget(slotEl)
 *   window.refreshConditionsWidget(slotEl, data)
 *
 * Chrome ownership (P5.21):
 *   The Refresh + Collapse/Restore actions on this widget live in the
 *   canonical ⋯ dropdown (src/views/widgets/WidgetActionMenu.mjs). WAM is
 *   auto-attached by DashboardView/ActiveTripView AFTER this widget's
 *   mount() returns. WAM detects `window.refreshConditionsWidget` via
 *   the `window.refresh{WidgetName}Widget` naming convention and renders
 *   a ⋯ menu Refresh item automatically. ConditionsWidget contributes
 *   NO inline buttons — it is a pure data-binding consumer.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/views/widgets/ConditionsWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Templates ────────────────────────────────────────────────────────
  // The collapse/expand toggle is intentionally NOT rendered by this widget.
  // It is owned by the canonical src/views/widgets/WidgetActionMenu.mjs (the
  // chrome menu attached for every [data-widget] slot). That single source of
  // truth reads/writes td_widget_state, toggles the data-widget-state attr,
  // and updates its own glyph + aria-label per state. Previously this widget
  // rendered its own duplicate `.wam-collapse-btn` AND the CSS hid it on mini
  // state, leaving no expand affordance. See WidgetActionMenu.mjs#handleToggle.

  const POPULATED_TEMPLATE = (function () {
    // .w-meta badge for location text — keeps .w-h compact
    var metaHtml = '<span class="w-meta" data-bind="conditions-location">—</span>';
    var h = window.BaseWidget.header('🌡️', 'Today\'s Conditions', null,
      { titleId: 'conditions-widget-title', metaHtml: metaHtml });

    // Condensed view shown only when slot has data-widget-state="mini".
    var miniPreviewHtml = '<div class="widget-mini-preview cond-mini-preview" id="conditions-mini-preview">' +
      '<span class="cond-mp-emoji" data-bind="conditions-anim" data-anim="sun" aria-hidden="true">☀️</span>' +
      '<span class="cond-mp-cond" data-bind="conditions-condition">—</span>' +
      '<span class="cond-mp-temp" data-bind="conditions-temp">—</span>' +
      '</div>';

    // ── Visual hero: big animated emoji + temperature + condition ──
    var heroHtml =
      '<div class="cond-hero">' +
        '<div class="cond-visual">' +
          '<span class="cond-emoji" data-bind="conditions-anim" data-anim="sun" aria-hidden="true">☀️</span>' +
        '</div>' +
        '<div class="cond-main">' +
          '<span class="cond-temp" data-bind="conditions-temp" data-temp-grade="mild">—</span>' +
          '<span class="cond-desc" data-bind="conditions-condition">—</span>' +
          '<div class="cond-warnings" style="display:none"></div>' +
        '</div>' +
      '</div>';

    // ── Detail row: feels-like + min/max ──
    var detailHtml =
      '<div class="cond-detail-row">' +
        '<span class="cond-feels">' +
          '<span class="cond-feels-ico" aria-hidden="true">🤔</span>' +
          '<span class="cond-feels-lbl">Feels</span>' +
          '<span data-bind="conditions-feels">—</span>' +
        '</span>' +
        '<span class="cond-range">' +
          '<span class="cond-range-ico" aria-hidden="true">📊</span>' +
          '<span data-bind="conditions-temp-range">— / —</span>' +
        '</span>' +
      '</div>';

    // ── Metric icon grid: wind, rain, humidity ──
    var gridHtml =
      '<div class="cond-icon-grid">' +
        '<div class="cond-icon-cell">' +
          '<span class="cond-ic" aria-hidden="true">💨</span>' +
          '<div class="cond-ic-v" data-bind="conditions-wind">—</div>' +
          '<div class="cond-ic-k">Wind</div>' +
        '</div>' +
        '<div class="cond-icon-cell">' +
          '<span class="cond-ic" aria-hidden="true">🌧️</span>' +
          '<div class="cond-ic-v" data-bind="conditions-rain">—</div>' +
          '<div class="cond-ic-k">Rain</div>' +
        '</div>' +
        '<div class="cond-icon-cell">' +
          '<span class="cond-ic" aria-hidden="true">💧</span>' +
          '<div class="cond-ic-v" data-bind="conditions-humidity">—</div>' +
          '<div class="cond-ic-k">Humidity</div>' +
        '</div>' +
      '</div>';

    // ── Footer: updated timestamp ──
    var footerHtml =
      '<div class="cond-footer">' +
        '<span class="cond-updated" data-bind="conditions-updated">—</span>' +
      '</div>';

    return window.BaseWidget.container(
      h + miniPreviewHtml + heroHtml + detailHtml + gridHtml + footerHtml,
      null,
      { labelledBy: 'conditions-widget-title' }
    );
  })();

  const EMPTY_TEMPLATE = (function () {
    var h = window.BaseWidget.header('📍', 'Today\'s Conditions', null, { titleId: 'conditions-empty-title' });
    return window.BaseWidget.container(
      h +
      '<div class="conditions-empty-body">' +
        '<p class="conditions-empty-text" data-i18n="dashboard.widget.conditions.empty">Set your home location to see live weather</p>' +
        '<button type="button" class="dashboard-qa-btn" id="conditions-set-location-btn" ' +
                'aria-label="Set home location to enable weather conditions">' +
          '<span data-i18n="dashboard.widget.conditions.emptyCta">📍 Set Location</span>' +
        '</button>' +
      '</div>',
      null,
      { labelledBy: 'conditions-empty-title' }
    );
  })();

  var _conditionsRefreshTs = null;

  function formatTimeAgo(ts) {
    if (!ts) return '';
    var now = Date.now();
    var diff = now - ts;
    if (diff < 0) return 'Updated just now';
    if (diff < 10000) return 'Updated just now';
    var secs = Math.round(diff / 1000);
    if (secs < 60) return 'Updated ' + secs + 's ago';
    var mins = Math.round(diff / 60000);
    if (mins < 60) return 'Updated ' + mins + ' min ago';
    var hrs = Math.round(diff / 3600000);
    if (hrs < 24) return 'Updated ' + hrs + 'h ago';
    var days = Math.round(diff / 86400000);
    return 'Updated ' + days + 'd ago';
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  function getHomeLocation() {
    if (typeof window === 'undefined') return null;
    try {
      var coordsRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
      var nameRaw = window.localStorage && window.localStorage.getItem('user_location_name');
      var coords = null;
      if (coordsRaw) {
        try { coords = JSON.parse(coordsRaw); } catch (_) { coords = null; }
      }
      if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
        return { lat: coords.lat, lon: coords.lon, name: nameRaw || '' };
      }
      if (nameRaw) return { lat: null, lon: null, name: nameRaw };
    } catch (_) { /* fall through */ }
    return null;
  }

  function getWeather(loc) {
    if (typeof window === 'undefined' || !loc) return Promise.resolve(null);
    if (typeof window.API !== 'object' || typeof window.API.rpc !== 'function') {
      return Promise.resolve(null);
    }
    var args = (typeof loc.lat === 'number' && typeof loc.lon === 'number')
      ? { lat: loc.lat, lon: loc.lon, name: loc.name || '' }
      : (loc.name || loc);
    return Promise.resolve(
      window.cachedRpc('getCurrentWeather', args, 'live', false)
    ).then(function (res) {
      if (res === null || typeof res !== 'object' || res.error) return null;
      return res;
    }).catch(function () { return null; });
  }

  function getWeatherAnim(weather) {
    if (!weather) return { anim: 'sun', emoji: '☀️' };
    const cond = String(weather.desc || weather.condition || weather.text || '').toLowerCase();
    if (cond.indexOf('cloud') !== -1 || cond.indexOf('overcast') !== -1) {
      return { anim: 'cloud', emoji: '☁️' };
    }
    if (cond.indexOf('rain') !== -1 || cond.indexOf('drizzle') !== -1 || cond.indexOf('shower') !== -1) {
      return { anim: 'rain', emoji: '🌧️' };
    }
    if (cond.indexOf('snow') !== -1 || cond.indexOf('sleet') !== -1 || cond.indexOf('ice') !== -1) {
      return { anim: 'snow', emoji: '❄️' };
    }
    if (cond.indexOf('thunder') !== -1 || cond.indexOf('storm') !== -1) {
      return { anim: 'storm', emoji: '⛈️' };
    }
    if (cond.indexOf('night') !== -1 || cond.indexOf('dark') !== -1) {
      return { anim: 'moon', emoji: '🌙' };
    }
    return { anim: 'sun', emoji: '☀️' };
  }

  function formatTemp(t) {
    if (typeof t !== 'number' || !isFinite(t)) return '—';
    return Math.round(t) + '°';
  }

  function formatPct(p) {
    if (typeof p !== 'number' || !isFinite(p)) return '—';
    return Math.round(p) + '%';
  }

  function formatWind(w) {
    if (typeof w !== 'number' || !isFinite(w)) return '—';
    return Math.round(w) + ' km/h';
  }

  function formatTime(ts) {
    if (typeof ts === 'string' && /^\d{1,2}:\d{2}/.test(ts)) return ts.slice(0, 5);
    if (typeof ts !== 'number' || !isFinite(ts) || ts <= 0) return '—';
    try {
      const d = new Date(ts * (ts > 1e11 ? 1 : 1000));
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return hh + ':' + mm;
    } catch (_) {
      return '—';
    }
  }

  function formatFeel(feel) {
    if (typeof feel === 'number' && isFinite(feel)) return formatTemp(feel);
    if (typeof feel === 'string') {
      const n = parseFloat(String(feel).replace(/°[CF]?/i, '').trim());
      if (!isNaN(n)) return Math.round(n) + '°';
    }
    return '—';
  }

  function formatCondition(weather) {
    if (!weather) return '—';
    const raw = String(weather.desc || weather.condition || weather.text || '');
    if (!raw) return '—';
    const lower = raw.toLowerCase();
    if (lower.indexOf('rain') !== -1 || lower.indexOf('drizzle') !== -1 || lower.indexOf('shower') !== -1) return 'Rainy';
    if (lower.indexOf('snow') !== -1 || lower.indexOf('sleet') !== -1 || lower.indexOf('ice') !== -1) return 'Snowy';
    if (lower.indexOf('thunder') !== -1 || lower.indexOf('storm') !== -1) return 'Stormy';
    if (lower.indexOf('cloud') !== -1 || lower.indexOf('overcast') !== -1) return 'Cloudy';
    if (lower.indexOf('mist') !== -1 || lower.indexOf('fog') !== -1 || lower.indexOf('haze') !== -1) return 'Foggy';
    if (lower.indexOf('clear') !== -1) return 'Sunny';
    if (lower.indexOf('hot') !== -1) return 'Hot';
    if (lower.indexOf('cold') !== -1 || lower.indexOf('freez') !== -1) return 'Cold';
    if (lower.indexOf('night') !== -1 || lower.indexOf('dark') !== -1) return 'Clear night';
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }

  // Maps a numeric temperature to a CSS grade class for color coding.
  function tempGradeClass(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountConditionsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();

    const homeLocation = props.homeLocation || getHomeLocation();

    if (!homeLocation || typeof homeLocation.lat !== 'number' || (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
      slotEl.innerHTML = applyI18n(EMPTY_TEMPLATE, locale);
      const ctaBtn = slotEl.querySelector('#conditions-set-location-btn');
      if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
        ctaBtn.addEventListener('click', function () {
          if (typeof window === 'undefined') return;
          if (typeof window.globalHandleLocationBadgeClick === 'function') {
            try { window.globalHandleLocationBadgeClick(); } catch (_) { /* swallow */ }
          }
        });
      }
      return;
    }

    slotEl.innerHTML = applyI18n(POPULATED_TEMPLATE, locale);

    // (Collapsed-state wiring lives in WidgetActionMenu.mjs#handleToggle, not here.
    // The widget renders only its content; collapse is owned by the canonical chrome
    // that attached to this [data-widget="Conditions"] slot during mount.)

    const setText = function (sel, val) {
      const els = slotEl.querySelectorAll('[data-bind="' + sel + '"]');
      for (var i = 0; i < els.length; i++) {
        els[i].textContent = String(val);
      }
    };

    const resolvedLon = typeof homeLocation.lon === 'number' ? homeLocation.lon : homeLocation.lng;
    const locLabel = homeLocation.name || (homeLocation.lat.toFixed(2) + ', ' + resolvedLon.toFixed(2));
    setText('conditions-location', '📍 ' + locLabel);

    var renderWeather = function (weather) {
      if (!weather) { setText('conditions-temp', '—'); return; }

      var temp = weather.temp;
      setText('conditions-temp', formatTemp(temp));

      // Set temperature color grade on the temp element
      var grade = tempGradeClass(temp);
      var tempEls = slotEl.querySelectorAll('[data-bind="conditions-temp"]');
      for (var gi = 0; gi < tempEls.length; gi++) {
        if (typeof tempEls[gi].setAttribute === 'function') {
          tempEls[gi].setAttribute('data-temp-grade', grade);
        }
      }

      var animInfo = getWeatherAnim(weather);
      var animEls = slotEl.querySelectorAll('[data-bind="conditions-anim"]');
      for (var j = 0; j < animEls.length; j++) {
        animEls[j].textContent = animInfo.emoji;
        if (typeof animEls[j].setAttribute === 'function') {
          animEls[j].setAttribute('data-anim', animInfo.anim);
        }
      }

      setText('conditions-condition', formatCondition(weather));

      var feelVal = weather.feel != null ? weather.feel : (weather.feelsLike || temp);
      setText('conditions-feels', formatFeel(feelVal));

      setText('conditions-wind', formatWind(weather.wind));

      // ── Fetch forecast data once — used by rain fallback + min/max below ──
      var fc = null;
      try {
        if (typeof window !== 'undefined' && window.__tdWeatherService &&
            typeof window.__tdWeatherService.getWeatherData === 'function' && homeLocation) {
          fc = window.__tdWeatherService.getWeatherData(homeLocation, false, 'live');
        }
      } catch (_) {}

      // Rain: prefer weather.rain, then forecast first slot, then 0
      var rainVal = weather.rain;
      if ((rainVal == null || rainVal === 0) && fc && fc.days && fc.days[0] && fc.days[0].hourly && fc.days[0].hourly.length > 0) {
        var firstSlot = fc.days[0].hourly[0];
        if (firstSlot.slot && firstSlot.slot.rain != null) {
          rainVal = firstSlot.slot.rain;
        }
      }
      setText('conditions-rain', formatPct(rainVal));

      var hum = weather.humidity != null ? parseFloat(weather.humidity) : null;
      setText('conditions-humidity', (hum != null && !isNaN(hum)) ? Math.round(hum) + '%' : '—');

      // ── Min/max: scan all hourly forecast slots for real daily range ──
      var high = null, low = null;
      if (fc && fc.days && fc.days.length > 0) {
        var d0 = fc.days[0];
        if (d0.hourly && d0.hourly.length > 0) {
          for (var hi = 0; hi < d0.hourly.length; hi++) {
            var hs = d0.hourly[hi];
            if (hs.slot && typeof hs.slot.temp === 'number') {
              var ht = hs.slot.temp;
              if (high === null || ht > high) high = ht;
              if (low === null || ht < low) low = ht;
            }
          }
        }
      }
      if (high !== null && low !== null) {
        setText('conditions-temp-range', Math.round(low) + '° / ' + Math.round(high) + '°');
      } else if (typeof temp === 'number') {
        setText('conditions-temp-range', '— / —');
      } else {
        setText('conditions-temp-range', '— / —');
      }

      // ── Warnings: check for adverse conditions ──
      var warnings = [];
      var windWarn = parseFloat(weather.wind);
      if (!isNaN(windWarn) && windWarn > 30) {
        warnings.push({ icon: '💨', text: 'Strong winds: ' + Math.round(windWarn) + ' km/h' });
      }
      var rainWarn = parseFloat(weather.rain);
      if (!isNaN(rainWarn) && rainWarn > 60) {
        warnings.push({ icon: '🌧️', text: 'High rain probability: ' + Math.round(rainWarn) + '%' });
      }
      var condLower = String(weather.desc || weather.condition || weather.text || '').toLowerCase();
      if (condLower.indexOf('thunder') !== -1 || condLower.indexOf('storm') !== -1) {
        warnings.push({ icon: '⛈️', text: 'Thunderstorms expected' });
      }
      if (condLower.indexOf('snow') !== -1 || condLower.indexOf('ice') !== -1) {
        warnings.push({ icon: '❄️', text: 'Snow/ice conditions' });
      }
      if (temp != null && Number(temp) > 38) {
        warnings.push({ icon: '🔥', text: 'Extreme heat: ' + Math.round(Number(temp)) + '°C' });
      }
      if (temp != null && Number(temp) < -5) {
        warnings.push({ icon: '🥶', text: 'Extreme cold: ' + Math.round(Number(temp)) + '°C' });
      }
      // Render warning pill if any
      var warnEl = slotEl.querySelector('.cond-warnings');
      if (warnEl && typeof warnEl.innerHTML !== 'undefined') {
        if (warnings.length > 0) {
          var wHtml = '';
          for (var wi = 0; wi < warnings.length; wi++) {
            wHtml += '<span class="cond-warn-pill" role="img" aria-label="Warning: ' +
              warnings[wi].text.replace(/"/g, '&quot;') + '" title="' +
              warnings[wi].text.replace(/"/g, '&quot;') + '">' +
              warnings[wi].icon + '</span>';
          }
          warnEl.innerHTML = wHtml;
          warnEl.style.display = '';
        } else {
          warnEl.innerHTML = '';
          warnEl.style.display = 'none';
        }
      }

      _conditionsRefreshTs = weather.lastUpdatedRaw || Date.now();
      setText('conditions-updated', formatTimeAgo(_conditionsRefreshTs));

      try {
        if (typeof window !== 'undefined' && typeof window.globalRefreshTopbarData === 'function') {
          window.globalRefreshTopbarData({
            temperature: formatTemp(weather.temp),
            syncTime: Date.now(),
          });
        }
      } catch (_) { /* best-effort */ }
    };

    const weather = props.weather;
    if (weather) {
      renderWeather(weather);
    } else {
      getWeather(homeLocation).then(function (w) {
        if (w) renderWeather(w);
        else setText('conditions-updated', formatTimeAgo(_conditionsRefreshTs));
      }).catch(function () { /* swallow */ });
    }
  }

  function unmountConditionsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshConditionsWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data && data.weather) props.weather = data.weather;
    if (data && data.homeLocation) props.homeLocation = data.homeLocation;
    mountConditionsWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountConditionsWidget = mountConditionsWidget;
    window.unmountConditionsWidget = unmountConditionsWidget;
    window.refreshConditionsWidget = refreshConditionsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Conditions', {
        mount: mountConditionsWidget,
        unmount: unmountConditionsWidget
      });
    }
  }
})();
