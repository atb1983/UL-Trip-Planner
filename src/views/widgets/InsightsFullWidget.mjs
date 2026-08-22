/**
 * InsightsFullWidget.mjs — Trip Insights & Warnings inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_INSIGHTS_TEMPLATE + hydration.
 *
 * Shows the full advisory list (weather, lunar, seasonal) derived from the
 * active trip draft + live weather data — matching the compact InsightsWidget.
 *
 * Mount contract:
 *   window.mountInsightsFull(slotEl, props) -> fills slot.innerHTML + hydrates
 *   window.unmountInsightsFull(slotEl) -> clears slot
 */

  'use strict';

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="insights" id="at-insp-insights" role="region" aria-labelledby="at-insp-insights-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDEE1\uFE0F</span>' +
        '<span class="at-insp-panel-title" id="at-insp-insights-title">Trip Insights &amp; Warnings</span>' +
        '<span class="at-insp-panel-badge" id="at-insp-insights-badge" data-bind="at-insp-insights-badge">\u2014</span>' +
      '</div>' +
      '<div class="at-insp-summary" id="at-insp-insights-summary" style="display:flex;align-items:center;gap:12px;padding:8px 0 12px;border-bottom:1px solid rgba(255,255,255,0.06);margin-bottom:0;">' +
        '<span style="font-size:28px;" aria-hidden="true">\u26A0\uFE0F</span>' +
        '<div style="flex:1;">' +
          '<div style="font-family:\'Outfit\',sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);">' +
            '<span style="color:#ef4444;" id="at-insp-high-count" data-bind="at-insp-high-count">--</span>' +
            ' &middot; ' +
            '<span style="color:#f59e0b;" id="at-insp-med-count" data-bind="at-insp-med-count">--</span>' +
          '</div>' +
          '<div id="at-insp-insights-sub" data-bind="at-insp-insights-sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);">Loading advisories\u2026</div>' +
        '</div>' +
      '</div>' +
      '<div id="at-insp-insights-list" style="padding-top:8px;"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function fetchWeatherData(draft) {
    try {
      var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
      if (ws && typeof ws.getWeatherData === 'function') {
        var fcSource = (draft && draft.forecastSource) || 'live';
        var loc = null;
        if (draft && typeof draft.lat === 'number' && typeof draft.lon === 'number') {
          loc = { lat: draft.lat, lon: draft.lon, name: draft.origin || '' };
        } else if (typeof window !== 'undefined' && window.globalLocationStore &&
                   typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
          loc = window.globalLocationStore.getHomeLocationFlat();
        }
        if (!loc || typeof loc.lat !== 'number') {
          try {
            var raw = window.localStorage && window.localStorage.getItem('user_location_coords');
            if (raw) {
              var c = JSON.parse(raw);
              if (c && typeof c.lat === 'number') {
                var name = (draft && draft.origin) || window.localStorage.getItem('user_location_name') || '';
                loc = { lat: c.lat, lon: c.lon, name: name };
              }
            }
          } catch (_) {}
        }
        var target = (loc && typeof loc.lat === 'number') ? loc : ((draft && draft.origin) || 'Mock City');
        return ws.getWeatherData(target, false, fcSource);
      }
    } catch (_) {}
    return null;
  }

  function fetchLunarData(draft) {
    try {
      if (typeof window !== 'undefined' && window.atComputeLunarPhase) {
        return window.atComputeLunarPhase(draft || {});
      }
    } catch (_) {}
    return null;
  }

  // ─── Demo / API-key strategy (mirrors ForecastWidget) ───────────────
  // The advisory synthesis below is only trustworthy with live weather.
  // When the provider key is missing (or no live data came back), label
  // the panel honestly and offer an Add API key CTA that jumps straight
  // to the API-key configuration (right panel).
  function _t(key, fallback) {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
    return fallback || key;
  }

  function _demoReason(wData) {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        if (st && st.available === false) return 'api-key';
      }
    } catch (_) {}
    if (!wData || !wData.current) return 'unavailable';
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

  function deriveAdvisories(draft, wData) {
    draft = draft || {};
    var advisories = [];
    var lunar = fetchLunarData(draft);
    var hasLive = !!(wData && wData.current);

    // ── Weather-based advisories (real data) ────────────────────────
    if (hasLive) {
      var cur = wData.current;
      var wind = cur.wind != null ? parseInt(cur.wind, 10) : 0;
      var temp = cur.temp != null ? Math.round(cur.temp) : null;
      var feel = cur.feel != null ? Math.round(cur.feel) : temp;
      var tempMin = cur.tempMin != null ? Math.round(cur.tempMin) : null;
      var tempMax = cur.tempMax != null ? Math.round(cur.tempMax) : temp;
      var rain = cur.rain != null ? parseInt(cur.rain, 10) : 0;
      var humidity = cur.humidity != null ? parseInt(cur.humidity, 10) : null;
      var uvi = cur.uvi != null ? parseFloat(cur.uvi) : null;

      // Wind advisories
      if (wind >= 40) {
        advisories.push({ icon: '\uD83D\uDEA9', title: 'Gale-force winds ' + wind + ' km/h', sub: 'Expect stability issues. Avoid exposed ridges and secure all gear.' });
      } else if (wind >= 25) {
        advisories.push({ icon: '\uD83C\uDF2C\uFE0F', title: 'Strong winds ' + wind + ' km/h', sub: 'Wind-blocking layers recommended. Secure tent with extra stakes.' });
      } else if (wind >= 15) {
        advisories.push({ icon: '\uD83C\uDF43', title: 'Breezy ' + wind + ' km/h', sub: 'Mild wind. Comfortable for hiking but bring a wind shell.' });
      }

      // Cold temperature advisories
      if (feel != null && feel <= 0) {
        advisories.push({ icon: '\uD83E\uDDCA', title: 'Freezing conditions \u2014 feels like ' + feel + '\u00B0C', sub: 'Risk of rapid energy loss and hypothermia. Pack insulated layers + warm hat.' });
      } else if (feel != null && feel <= 5) {
        advisories.push({ icon: '\u2744\uFE0F', title: 'Cold temperatures \u2014 feels like ' + feel + '\u00B0C', sub: 'Pack insulated jacket + warm hat. Temps dropping to ' + (tempMin != null ? tempMin + '\u00B0C' : 'low') + ' at night.' });
      } else if (tempMin != null && tempMin <= 2) {
        advisories.push({ icon: '\u2744\uFE0F', title: 'Near-freezing overnight \u2014 low of ' + tempMin + '\u00B0C', sub: 'Insulated jacket + warm sleep system recommended for camp.' });
      }

      // Heat advisories
      if (tempMax != null && tempMax >= 35) {
        advisories.push({ icon: '\uD83C\uDF21\uFE0F', title: 'Extreme heat ' + tempMax + '\u00B0C', sub: 'High risk of exhaustion. Pack 3L+ water, avoid midday exertion, seek shade.' });
      } else if (tempMax != null && tempMax >= 30) {
        advisories.push({ icon: '\u2600\uFE0F', title: 'High temperatures ' + tempMax + '\u00B0C', sub: 'Stay hydrated, use sun protection, plan activity for cooler hours.' });
      }

      // Rain advisories
      if (rain >= 60) {
        advisories.push({ icon: '\uD83C\uDF27\uFE0F', title: 'High rain probability ' + rain + '%', sub: 'Waterproof layers essential. Expect wet conditions and reduced visibility.' });
      } else if (rain >= 30) {
        advisories.push({ icon: '\uD83C\uDF27\uFE0F', title: 'Moderate rain chance ' + rain + '%', sub: 'Pack waterproof shell. Check for updates before departure.' });
      }

      // Humidity advisory (when hot + humid)
      if (humidity != null && humidity >= 70 && tempMax != null && tempMax >= 28) {
        advisories.push({ icon: '\uD83D\uDCA7', title: 'High humidity ' + humidity + '% with heat', sub: 'Sweat evaporation impaired. Heat stroke risk elevated \u2014 pace yourself.' });
      }

      // UV advisory
      if (uvi != null && uvi >= 8) {
        advisories.push({ icon: '\u2600\uFE0F', title: 'Extreme UV index ' + uvi, sub: 'SPF 50+ critical. Wear sun-protective clothing + sunglasses.' });
      } else if (uvi != null && uvi >= 5) {
        advisories.push({ icon: '\uD83D\uDD76\uFE0F', title: 'Moderate UV index ' + uvi, sub: 'Sunscreen and eye protection recommended.' });
      }

      // Variable weather pattern — only when no strong wind or rain advisory fired
      var hasWindAdvisory = wind >= 25;
      var hasRainAdvisory = rain >= 30;
      if (wind > 20 && rain > 0 && !(hasWindAdvisory || hasRainAdvisory)) {
        advisories.push({ icon: '\u2601\uFE0F', title: 'Variable weather window', sub: 'Wind + precipitation risk. Weather may shift \u2014 check forecast daily.' });
      }
    }

    // ── Lunar-based advisories (real data) ──────────────────────────
    if (lunar && lunar.illumination != null) {
      var illum = lunar.illumination;
      if (illum <= 15) {
        advisories.push({ icon: '\uD83C\uDF11', title: 'Dark skies \u2014 ' + illum + '% moonlight', sub: 'New moon window. Excellent for stargazing. Headlamp with fresh batteries required for night hiking.' });
      } else if (illum >= 80) {
        advisories.push({ icon: '\uD83C\uDF15', title: 'Bright moonlight \u2014 ' + illum + '% illumination', sub: 'Good natural visibility for night hiking. Reduced headlamp needed on open trails.' });
      }
    } else {
      // Fallback: lunar data unavailable
      advisories.push({ icon: '\uD83C\uDF12', title: 'Check moonlight conditions', sub: 'Headlamp with fresh batteries recommended for any night hiking.' });
    }

    // ── Seasonal / regional advisories (date-based, real) ───────────
    var now = new Date();
    var month = now.getMonth(); // 0\u201311
    var day = now.getDay(); // 0=Sun, 6=Sat

    // Tick season (Mar\u2013Oct, temp > 4\u00B0C)
    if (month >= 2 && month <= 9 && (temp == null || temp > 4)) {
      advisories.push({ icon: '\uD83D\uDD77\uFE0F', title: 'Tick season is active', sub: 'Perform regular body checks. Treat clothing with Permethrin if passing through brush or tall grass.' });
    }

    // Hunting season Spain (Oct\u2013Feb, weekends)
    var isSpain = (draft.origin || '').toLowerCase().indexOf('spain') !== -1 ||
                  (draft.country || '').toUpperCase() === 'ES';
    if (isSpain && (month >= 9 || month <= 1)) {
      if (day === 0 || day === 6) {
        advisories.push({ icon: '\uD83C\uDFF9', title: 'Hunting season \u2014 weekend activity', sub: 'Stay on established paths. Wear bright colors. Activity peaks at sunrise/sunset.' });
      } else {
        advisories.push({ icon: '\uD83C\uDFF9', title: 'Hunting season active', sub: 'Respect "Coto Privado de Caza" signs. Make noise and wear visible clothing.' });
      }
    }

    // Flood risk (autumn/spring + rain)
    var isFloodMonth = [2, 3, 4, 8, 9, 10].indexOf(month) !== -1;
    if (isFloodMonth && rain >= 40) {
      advisories.push({ icon: '\uD83C\uDF0A', title: 'Flash flood risk', sub: 'Avoid camping in dry riverbeds or ravines. Storms upstream can cause sudden water surges.' });
    }

    // ── Fallback: no data at all ────────────────────────────────────
    if (advisories.length === 0) {
      advisories.push({ icon: '\uD83D\uDCA1', title: 'No active warnings', sub: 'Conditions look clear for your trip window. Check back before departure.' });
    }

    return advisories;
  }

  function mountInsightsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // Compute hasLive BEFORE deriveAdvisories so the badge can use it
    var wData = fetchWeatherData(draft);
    var hasLive = !!(wData && wData.current);
    var advisories = deriveAdvisories(draft, wData);

    // Update badge to reflect data quality
    var badgeEl = slotEl.querySelector('#at-insp-insights-badge');
    if (badgeEl) {
      if (hasLive) {
        badgeEl.textContent = 'Live data';
        badgeEl.style.color = '#34d399';
        badgeEl.style.background = 'rgba(16,185,129,0.12)';
      } else {
        badgeEl.textContent = 'Demo data';
        badgeEl.style.color = '#fbbf24';
        badgeEl.style.background = 'rgba(245,158,11,0.12)';
      }
    }

    // Demo/API-key strategy: honest labeling + setup CTA when the provider
    // key is missing (or no live data came back).
    var demoReason = _demoReason(wData);
    if (demoReason) {
      var demoHost = slotEl.querySelector('#at-insp-insights-list');
      if (demoHost && demoHost.parentNode && typeof demoHost.insertAdjacentHTML === 'function') {
        try { demoHost.insertAdjacentHTML('beforebegin', _demoBannerHtml(demoReason)); } catch (_) {}
      }
      var demoBtn = slotEl.querySelector('[data-wf-demo-action]');
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openApiKeys();
        });
      }
    }

    if (!advisories || !advisories.length) {
      setBind(slotEl, 'at-insp-high-count', '0 HIGH');
      setBind(slotEl, 'at-insp-med-count', '0 MED');
      setBind(slotEl, 'at-insp-insights-sub', 'No advisories available.');
      return;
    }

    // Classify severity
    var highCount = 0;
    var medCount = 0;
    for (var i = 0; i < advisories.length; i++) {
      if (/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B/.test(advisories[i].icon)) highCount++;
      else medCount++;
    }

    setBind(slotEl, 'at-insp-high-count', highCount + ' HIGH');
    setBind(slotEl, 'at-insp-med-count', medCount + ' MED');
    setBind(slotEl, 'at-insp-insights-sub', advisories.length + ' advisories found for your trip window');

    // Populate advice list — show ALL advisories (full panel)
    var listEl = slotEl.querySelector('#at-insp-insights-list');
    if (listEl && typeof listEl.innerHTML !== 'undefined') {
      var html = '';
      for (var j = 0; j < advisories.length; j++) {
        var a = advisories[j];
        var isHigh = /\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B/.test(a.icon);
        var accentColor = isHigh ? '#ef4444' : '#f59e0b';
        var accentBg = isHigh ? 'rgba(239,68,68,0.08)' : 'rgba(245,158,11,0.08)';
        var accentBorder = isHigh ? 'rgba(239,68,68,0.18)' : 'rgba(245,158,11,0.14)';
        html += '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;margin-bottom:6px;background:' + accentBg + ';border:1px solid ' + accentBorder + ';border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;" aria-hidden="true">' + (a.icon || '\u26A0\uFE0F') + '</span>' +
          '<div style="min-width:0;">' +
            '<div style="font-family:\'Outfit\',sans-serif;font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.3;">' + (a.title || '') + '</div>' +
            '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px;line-height:1.5;">' + (a.sub || '') + '</div>' +
          '</div>' +
        '</div>';
      }
      listEl.innerHTML = html;
    }
  }

  function unmountInsightsFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.InsightsFullTemplate = TEMPLATE;
    window.mountInsightsFull = mountInsightsFull;
    window.unmountInsightsFull = unmountInsightsFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('InsightsFull', {
        mount: mountInsightsFull,
        unmount: unmountInsightsFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountInsightsFull, unmountInsightsFull };
