/**
 * InsightsFullWidget.mjs — Trip Insights & Warnings inspector panel.
 * Extracted from ActiveTripView.mjs AT_INSPECTOR_INSIGHTS_TEMPLATE + hydration.
 *
 * Shows the FULL advisory list (weather, lunar, seasonal, proactive
 * opportunities) — the EXACT same derivation as the compact InsightsWidget,
 * just rendered extended (every advisory, richer cards).
 *
 * Parity contract (user request): the compact widget owns the single
 * source of truth (window.InsightsWidgetAdvisories = { derive, fetch,
 * valuation }). This panel delegates fetch + derive + valuation to that
 * seam so it can never drift from the card; a local fallback covers
 * standalone mounts / tests where the compact module hasn't loaded.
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
          '<div style="font-family:\'Sora\',sans-serif;font-size:13px;font-weight:800;color:var(--text-primary,#f8fafc);">' +
            '<span style="color:#ef4444;" id="at-insp-high-count" data-bind="at-insp-high-count">--</span>' +
            ' &middot; ' +
            '<span style="color:#f59e0b;" id="at-insp-med-count" data-bind="at-insp-med-count">--</span>' +
            ' &middot; ' +
            // Green (low) count — user request: the panel includes how many
            // low-severity advisories there are, matching the widget card.
            '<span style="color:#10b981;" id="at-insp-low-count" data-bind="at-insp-low-count">--</span>' +
          '</div>' +
          '<div id="at-insp-insights-sub" data-bind="at-insp-insights-sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);">Loading advisories\u2026</div>' +
        '</div>' +
        // Trip-window badge (user request): the analysis covers the trip's
        // own range — start → start + duration — and the badge states it
        // (same range the Trip Score uses). Hidden when no start date.
        '<span class="ov-range-chip" id="at-insp-insights-range" data-bind="at-insp-insights-range" hidden></span>' +
      '</div>' +
      '<div id="at-insp-insights-list" style="padding-top:8px;"></div>' +
    '</div>';

  function setBind(slotEl, key, value) {
    if (value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  // Canonical trip-draft key (window.__tdDesignerDraftKey pinned by the
  // Trip Designer, mirrored as window.AT_DRAFT_KEY by ActiveTripView) —
  // never hardcode the draft key on a new read.
  function readTripDraft() {
    try {
      var dsKey = window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft';
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function isWeatherPluginEnabled() {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled('weather');
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_weather');
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  function isCelestialPluginEnabled() {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled('celestial');
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_celestial');
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  function isPitchPluginEnabled() {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled('pitch');
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_pitch');
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  // ── Pitch-conditions scoring (shared campsite scorer) ─────────────
  // Mirror of the compact widget's helpers (same math, same camp-hour
  // rule, same keys): grades each windowed day's CAMP-HOUR slot (sunset +
  // 30', nearest hourly row) with the shared _computePitchScore when the
  // bridge is loaded — weather AND moon phase included — and feeds the
  // WORST night into a "Poor pitch conditions" advisory. Local copy keeps
  // the standalone path honest without a bridge.
  function _pwMinutesOfDay(date) {
    return date.getHours() * 60 + date.getMinutes();
  }

  function _pwSunsetMin(day) {
    try {
      if (!day) return null;
      var set = null;
      if (typeof day.sunsetRaw === 'number') set = _pwMinutesOfDay(new Date(day.sunsetRaw * 1000));
      else if (typeof day.sunset === 'string') {
        var p = day.sunset.split(':').map(Number);
        if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && p[0] >= 0 && p[0] < 24) set = p[0] * 60 + p[1];
      }
      return (set == null || !isFinite(set)) ? null : set;
    } catch (_) { return null; }
  }

  function _pwNearestHourly(hourly, targetMin) {
    if (!Array.isArray(hourly) || !hourly.length) return null;
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < hourly.length; i++) {
      var hs = hourly[i];
      if (!hs || typeof hs.dt !== 'number') continue;
      var slotMin = _pwMinutesOfDay(new Date(hs.dt * 1000));
      var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
      if (dist < bestDist) { bestDist = dist; best = hs; }
    }
    return best;
  }

  function _pitchScoreFor(wind, rain, temp, illum) {
    try {
      if (typeof window !== 'undefined' && window._computePitchScore && typeof window._computePitchScore === 'function') {
        return window._computePitchScore({ windSpeed: wind, rain: rain, temp: temp, moonIllum: illum });
      }
    } catch (_) {}
    return 100;
  }

  function _pitchWorstNight(wData, illum, aggWind, aggRain, aggTemp) {
    var days = (wData && Array.isArray(wData.days)) ? wData.days : [];
    var worst = null;
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (!d || !Array.isArray(d.hourly) || !d.hourly.length) continue;
      var setMin = _pwSunsetMin(d);
      var target = (setMin != null) ? (setMin + 30) % 1440 : 19 * 60;
      var row = _pwNearestHourly(d.hourly, target);
      var slot = row && (row.slot || row);
      if (!slot) continue;
      var t = Number(slot.temp);
      var w = Number(slot.wind);
      var r = Number(slot.rain);
      if (!isFinite(t) || !isFinite(w) || !isFinite(r)) continue;
      var sc = _pitchScoreFor(w, r, t, illum);
      if (worst == null || sc < worst.score) worst = { score: sc, wind: w, rain: r, temp: t };
    }
    if (worst == null && aggTemp != null) {
      worst = { score: _pitchScoreFor(aggWind, aggRain, aggTemp, illum), wind: aggWind, rain: aggRain, temp: aggTemp };
    }
    return worst;
  }

  function _pitchDrivers(wind, rain, temp, illum) {
    var parts = [];
    if (wind > 15) parts.push(_t('widget.insights.adv.pitchWind', 'wind {n} km/h', { n: Math.round(wind) }));
    if (rain > 15) parts.push(_t('widget.insights.adv.pitchRain', 'rain {n}%', { n: Math.round(rain) }));
    if (illum != null && illum > 65) parts.push(_t('widget.insights.adv.pitchMoon', 'bright moon {n}%', { n: Math.round(illum) }));
    if (temp != null && temp < 5) parts.push(_t('widget.insights.adv.pitchCold', 'cold {n}°C', { n: Math.round(temp) }));
    else if (temp != null && temp > 28) parts.push(_t('widget.insights.adv.pitchHeat', 'heat {n}°C', { n: Math.round(temp) }));
    return parts;
  }

  function fetchWeatherData(draft) {
    // Canonical fetch seam (user request): the compact widget's weather
    // fetch (same source, same trip-window aggregation) is the single
    // source of truth; fall back to the local resolver for standalone
    // mounts / tests.
    var seam = _seam();
    if (seam && typeof seam.fetch === 'function') {
      try {
        var seamW = seam.fetch(draft);
        if (seamW) return seamW;
      } catch (_) { /* local fallback below */ }
    }
    try {
      // Weather-plugin gate (user request): the panel must not surface
      // weather-derived advisories when the weather plugin is disabled —
      // forecast/demo data is plugin-owned. Mirrors the compact widget.
      if (!isWeatherPluginEnabled()) return null;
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
        var wData = ws.getWeatherData(target, false, fcSource);
        // Score parity + trip-window scoping (user requests): the Trip
        // Score covers ONLY the trip's own range (start → start + duration)
        // and reads the worst real day of that range (atAggregateWeather).
        // The advisory list must read the SAME window data — a rain/wind
        // day inside the trip shows in both; days outside the trip show in
        // neither. When the shared helper is not loaded yet (standalone
        // mounts), fall back to the raw payload — single-day behavior is
        // unchanged.
        if (wData && typeof window !== 'undefined' &&
            typeof window.atAggregateWeather === 'function') {
          try { return window.atAggregateWeather(wData, draft); } catch (_) { /* keep raw below */ }
        }
        return wData;
      }
    } catch (_) {}
    return null;
  }

  function fetchLunarData(draft) {
    try {
      // Celestial-plugin gate (user request): moon-phase advisories are
      // celestial-owned — they must not surface when the celestial
      // plugin is disabled. Mirrors the compact widget.
      if (isCelestialPluginEnabled() && typeof window !== 'undefined' && window.atComputeLunarPhase) {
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
  function _t(key, fallback, vars) {
    var s = fallback || key;
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      try { s = window.globalT(key) || fallback || key; } catch (_) {}
    }
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = s.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
  }

  // ── Canonical derivation seam (user request) ──────────────────────
  // The compact InsightsWidget owns the single source of truth
  // (window.InsightsWidgetAdvisories = { derive, fetch, valuation }) — the
  // full panel MUST show the exact same advisories (localized, trip-window
  // scoped, proactive opportunities included) just rendered in full. When
  // the compact module hasn't loaded (standalone mounts / tests), fall
  // back to the local copy below.
  function _seam() {
    try {
      if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories) {
        return window.InsightsWidgetAdvisories;
      }
    } catch (_) {}
    return null;
  }

  // 5-level valuation of the advisory severity profile (mirrors the
  // compact widget's header badge: excellent / good / ok / careful / avoid).
  function tripInsightValuation(advisories) {
    var high = 0, med = 0, opportunities = 0;
    advisories = advisories || [];
    for (var i = 0; i < advisories.length; i++) {
      if (advisories[i].isOpportunity) opportunities++;
      var sev = advisories[i].severity || advisorySeverity(advisories[i].icon);
      if (sev === 'high') high++;
      else if (sev === 'med') med++;
    }
    if (high >= 2) return 'avoid';
    if (high === 1 || med >= 3) return 'careful';
    if (med === 2) return opportunities >= 1 ? 'good' : 'ok';
    if (med === 1) return opportunities >= 1 ? 'excellent' : 'good';
    return 'excellent';
  }

  var VALUATION_STYLE = {
    excellent: { bg: 'rgba(16,185,129,0.15)',  fg: '#34d399', border: 'rgba(16,185,129,0.45)' },
    good:      { bg: 'rgba(52,211,153,0.15)',  fg: '#10b981', border: 'rgba(52,211,153,0.45)' },
    ok:        { bg: 'rgba(245,158,11,0.15)',  fg: '#f59e0b', border: 'rgba(245,158,11,0.45)' },
    careful:   { bg: 'rgba(249,115,22,0.15)',  fg: '#f97316', border: 'rgba(249,115,22,0.45)' },
    avoid:     { bg: 'rgba(239,68,68,0.15)',   fg: '#ef4444', border: 'rgba(239,68,68,0.45)' }
  };

  function valuationLabel(key) {
    var cap = key.charAt(0).toUpperCase() + key.slice(1);
    return _t('widget.insights.valuation.' + key, cap);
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

  // Providers format feels-like as a string ("-8°C") — the canonical
  // window.parseFeel helper parses it so cold advisories fire in demo/live
  // data alike (NaN would silently drop every temperature advisory).

  // Canonical severity classifier — mirrors the compact widget. Keep in
  // sync with advisorySeverity in InsightsWidget.mjs.
  function advisorySeverity(icon) {
    var i = String(icon || '');
    if (/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B|\uD83E\uDDCA|\uD83C\uDF21\uFE0F|\uD83C\uDF27\uFE0F/.test(i)) return 'high';
    if (/\uD83D\uDCA1|\u2601\uFE0F|\uD83C\uDF24/.test(i)) return 'low';
    return 'med';
  }

  function deriveAdvisories(draft, wData) {
    // Canonical path: the compact widget's derivation (localized, trip-window
    // scoped, proactive opportunities merged) is the single source of truth.
    var seam = _seam();
    if (seam && typeof seam.derive === 'function') {
      try { return seam.derive(draft, wData); } catch (_) { /* local fallback below */ }
    }
    return _deriveFallback(draft, wData);
  }

  // Local fallback — standalone mounts / tests where the compact module has
  // not loaded. Mirrors the compact widget's copy (localized through the
  // same flat keys) but WITHOUT the trip-window day scoping and proactive
  // opportunity merge; the canonical seam path above is the app behavior.
  function _deriveFallback(draft, wData) {
    draft = draft || {};
    var advisories = [];
    var lunar = fetchLunarData(draft);
    var hasLive = !!(wData && wData.current);

    // ── Weather-based advisories (real data) ────────────────────────
    if (hasLive) {
      var cur = wData.current;
      var wind = cur.wind != null ? parseInt(cur.wind, 10) : 0;
      var temp = cur.temp != null ? Math.round(cur.temp) : null;
      var feel = window.parseFeel ? window.parseFeel(cur.feel, temp) : temp;
      var tempMin = cur.tempMin != null ? Math.round(cur.tempMin) : null;
      var tempMax = cur.tempMax != null ? Math.round(cur.tempMax) : temp;
      var rain = cur.rain != null ? parseInt(cur.rain, 10) : 0;
      var humidity = cur.humidity != null ? parseInt(cur.humidity, 10) : null;
      var uvi = cur.uvi != null ? parseFloat(cur.uvi) : null;

      // Wind advisories
      if (wind >= 40) {
        advisories.push({ icon: '\uD83D\uDEA9', title: _t('widget.insights.adv.gale', 'Gale-force winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.galeSub', 'Expect stability issues. Avoid exposed ridges and secure all gear.') });
      } else if (wind >= 25) {
        advisories.push({ icon: '\uD83C\uDF2C\uFE0F', title: _t('widget.insights.adv.strongWinds', 'Strong winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.strongWindsSub', 'Wind-blocking layers recommended. Secure tent with extra stakes.') });
      } else if (wind >= 15) {
        advisories.push({ icon: '\uD83C\uDF43', title: _t('widget.insights.adv.breezy', 'Breezy {n} km/h', { n: wind }), sub: _t('widget.insights.adv.breezySub', 'Mild wind. Comfortable for hiking but bring a wind shell.') });
      }

      // Cold temperature advisories
      if (feel != null && feel <= 0) {
        advisories.push({ icon: '\uD83E\uDDCA', title: _t('widget.insights.adv.freezing', 'Freezing conditions \u2014 feels like {n}\u00B0C', { n: feel }), sub: _t('widget.insights.adv.freezingSub', 'Risk of rapid energy loss and hypothermia. Pack insulated layers + warm hat.') });
      } else if (feel != null && feel <= 5) {
        advisories.push({ icon: '\u2744\uFE0F', title: _t('widget.insights.adv.cold', 'Cold temperatures \u2014 feels like {n}\u00B0C', { n: feel }), sub: _t('widget.insights.adv.coldSub', 'Pack insulated jacket + warm hat. Temps dropping to {low} at night.', { low: tempMin != null ? tempMin + '\u00B0C' : _t('widget.insights.adv.coldLow', 'low') }) });
      } else if (tempMin != null && tempMin <= 2) {
        advisories.push({ icon: '\u2744\uFE0F', title: _t('widget.insights.adv.nearFreezing', 'Near-freezing overnight \u2014 low of {n}\u00B0C', { n: tempMin }), sub: _t('widget.insights.adv.nearFreezingSub', 'Insulated jacket + warm sleep system recommended for camp.') });
      }

      // Heat advisories
      if (tempMax != null && tempMax >= 35) {
        advisories.push({ icon: '\uD83C\uDF21\uFE0F', title: _t('widget.insights.adv.extremeHeat', 'Extreme heat {n}\u00B0C', { n: tempMax }), sub: _t('widget.insights.adv.extremeHeatSub', 'High risk of exhaustion. Pack 3L+ water, avoid midday exertion, seek shade.') });
      } else if (tempMax != null && tempMax >= 30) {
        advisories.push({ icon: '\u2600\uFE0F', title: _t('widget.insights.adv.highTemps', 'High temperatures {n}\u00B0C', { n: tempMax }), sub: _t('widget.insights.adv.highTempsSub', 'Stay hydrated, use sun protection, plan activity for cooler hours.') });
      }

      // Rain advisories
      if (rain >= 60) {
        advisories.push({ icon: '\uD83C\uDF27\uFE0F', title: _t('widget.insights.adv.highRain', 'High rain probability {n}%', { n: rain }), sub: _t('widget.insights.adv.highRainSub', 'Waterproof layers essential. Expect wet conditions and reduced visibility.') });
      } else if (rain >= 30) {
        advisories.push({ icon: '\uD83C\uDF27\uFE0F', title: _t('widget.insights.adv.moderateRain', 'Moderate rain chance {n}%', { n: rain }), sub: _t('widget.insights.adv.moderateRainSub', 'Pack waterproof shell. Check for updates before departure.') });
      }

      // Humidity advisory (when hot + humid)
      if (humidity != null && humidity >= 70 && tempMax != null && tempMax >= 28) {
        advisories.push({ icon: '\uD83D\uDCA7', title: _t('widget.insights.adv.highHumidity', 'High humidity {n}% with heat', { n: humidity }), sub: _t('widget.insights.adv.highHumiditySub', 'Sweat evaporation impaired. Heat stroke risk elevated \u2014 pace yourself.') });
      }

      // UV advisory
      if (uvi != null && uvi >= 8) {
        advisories.push({ icon: '\u2600\uFE0F', title: _t('widget.insights.adv.extremeUv', 'Extreme UV index {n}', { n: uvi }), sub: _t('widget.insights.adv.extremeUvSub', 'SPF 50+ critical. Wear sun-protective clothing + sunglasses.') });
      } else if (uvi != null && uvi >= 5) {
        advisories.push({ icon: '\uD83D\uDD76\uFE0F', title: _t('widget.insights.adv.moderateUv', 'Moderate UV index {n}', { n: uvi }), sub: _t('widget.insights.adv.moderateUvSub', 'Sunscreen and eye protection recommended.') });
      }

      // Variable weather pattern — only when no strong wind or rain advisory fired
      var hasWindAdvisory = wind >= 25;
      var hasRainAdvisory = rain >= 30;
      if (wind > 20 && rain > 0 && !(hasWindAdvisory || hasRainAdvisory)) {
        advisories.push({ icon: '\u2601\uFE0F', title: _t('widget.insights.adv.variable', 'Variable weather window'), sub: _t('widget.insights.adv.variableSub', 'Wind + precipitation risk. Weather may shift \u2014 check forecast daily.') });
      }
    }

    // ── Stale-trip guard (user request): when the active trip's planned
    // window has passed, the windowed payload is empty — surface a single
    // stale advisory instead of falling back to today's weather. The copy
    // is overdue-aware: when atDeriveTripOverdue resolves (the same
    // 60-min-grace source the hero banner uses) the title names the exact
    // overdue span ("Trip planned end passed · 1h 20m") instead of the
    // generic window-passed line.
    if (wData && wData.outOfRange) {
      var staleTitle = _t('widget.insights.stale.title', 'Trip window has passed');
      var staleSub = _t('widget.insights.stale.sub', 'Insights are from the original trip window.');
      try {
        if (typeof window !== 'undefined' && typeof window.atDeriveTripOverdue === 'function') {
          var od = window.atDeriveTripOverdue();
          if (od && od.label) {
            staleTitle = _t('widget.insights.stale.overdueTitle', 'Trip planned end passed · {ago}', { ago: od.label });
            staleSub = _t('widget.insights.stale.overdueSub', 'Insights are from the original trip window — the planned window has ended.');
          }
        }
      } catch (_) { /* keep the generic stale copy */ }
      // Severity is MED (amber/yellow), not low: a passed trip window is a
      // warning the user must act on, not a green tip (user report — the
      // stale row rendered with the low/green advisory-low class). It also
      // sorts to the TOP of the list (see SORT below): it reframes every
      // other advisory ("the window is over"), so it leads the panel.
      advisories.push({
        icon: '⏰',
        title: staleTitle,
        sub: staleSub,
        severity: 'med',
        isStale: true
      });
    }

    // ── Lunar-based advisories (real data) ──────────────────────────
    if (lunar && lunar.illumination != null) {
      var illum = lunar.illumination;
      if (illum <= 15) {
        advisories.push({ icon: '\uD83C\uDF11', title: _t('widget.insights.adv.darkSkies', 'Dark skies \u2014 {n}% moonlight', { n: illum }), sub: _t('widget.insights.adv.darkSkiesSub', 'New moon window. Excellent for stargazing. Headlamp with fresh batteries required for night hiking.') });
      } else if (illum >= 80) {
        advisories.push({ icon: '\uD83C\uDF15', title: _t('widget.insights.adv.brightMoon', 'Bright moonlight \u2014 {n}% illumination', { n: illum }), sub: _t('widget.insights.adv.brightMoonSub', 'Good natural visibility for night hiking. Reduced headlamp needed on open trails.') });
      }
    } else {
      // Fallback: lunar data unavailable. Advice only — must NOT read as a
      // yellow warning in the review dialog / warning counts.
      advisories.push({ icon: '\uD83C\uDF12', title: _t('widget.insights.adv.checkMoon', 'Check moonlight conditions'), sub: _t('widget.insights.adv.checkMoonSub', 'Headlamp with fresh batteries recommended for any night hiking.') });
      advisories[advisories.length - 1]._adviceOnly = true;
    }

    // ── Pitch conditions (shared campsite scorer) ───────────────────
    // Mirror of the compact widget: grade each windowed day's CAMP-HOUR
    // slot with the shared scorer (weather + moon) and warn on the worst
    // night < 55/100. Gated on the pitch plugin like the trip-score blend.
    if (hasLive && isPitchPluginEnabled()) {
      var _pitchIllum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var _night = _pitchWorstNight(wData, _pitchIllum, wind, rain, temp);
      if (_night && _night.score < 55) {
        var _pitchParts = _pitchDrivers(_night.wind, _night.rain, _night.temp, _pitchIllum);
        advisories.push({
          icon: '\u26FA',
          title: _t('widget.insights.adv.pitchPoor', 'Poor pitch conditions \u2014 {n}/100', { n: _night.score }),
          sub: _t('widget.insights.adv.pitchPoorSub', 'Campsite estimate for the worst night: {drivers}. Check the Pitch Guide for storm-pitch and staking setup.', { drivers: _pitchParts.join(' \u00B7 ') }),
          severity: _night.score < 45 ? 'high' : 'med'
        });
      }
    }

    // ── Seasonal / regional advisories (date-based, real) ───────────
    var now = new Date();
    var month = now.getMonth(); // 0\u201311
    var day = now.getDay(); // 0=Sun, 6=Sat

    // Tick season (Mar\u2013Oct, temp > 4\u00B0C)
    if (month >= 2 && month <= 9 && (temp == null || temp > 4)) {
      advisories.push({ icon: '\uD83D\uDD77\uFE0F', title: _t('widget.insights.adv.tickSeason', 'Tick season is active'), sub: _t('widget.insights.adv.tickSeasonSub', 'Perform regular body checks. Treat clothing with Permethrin if passing through brush or tall grass.') });
    }

    // Hunting season Spain (Oct\u2013Feb, weekends)
    var isSpain = (draft.origin || '').toLowerCase().indexOf('spain') !== -1 ||
                  (draft.country || '').toUpperCase() === 'ES';
    if (isSpain && (month >= 9 || month <= 1)) {
      if (day === 0 || day === 6) {
        advisories.push({ icon: '\uD83C\uDFF9', title: _t('widget.insights.adv.huntingWeekend', 'Hunting season \u2014 weekend activity'), sub: _t('widget.insights.adv.huntingWeekendSub', 'Stay on established paths. Wear bright colors. Activity peaks at sunrise/sunset.') });
      } else {
        advisories.push({ icon: '\uD83C\uDFF9', title: _t('widget.insights.adv.huntingActive', 'Hunting season active'), sub: _t('widget.insights.adv.huntingActiveSub', 'Respect "Coto Privado de Caza" signs. Make noise and wear visible clothing.') });
      }
    }

    // Flood risk (autumn/spring + rain)
    var isFloodMonth = [2, 3, 4, 8, 9, 10].indexOf(month) !== -1;
    if (isFloodMonth && rain >= 40) {
      advisories.push({ icon: '\uD83C\uDF0A', title: _t('widget.insights.adv.floodRisk', 'Flash flood risk'), sub: _t('widget.insights.adv.floodRiskSub', 'Avoid camping in dry riverbeds or ravines. Storms upstream can cause sudden water surges.') });
    }

    // ── Fallback: no data at all ────────────────────────────────────
    if (advisories.length === 0) {
      advisories.push({ icon: '\uD83D\uDCA1', title: _t('widget.insights.adv.noWarnings', 'No active warnings'), sub: _t('widget.insights.adv.noWarningsSub', 'Conditions look clear for your trip window. Check back before departure.') });
    }

    // Tag every advisory with the canonical severity (mirrors the compact
    // widget) so consumers classify without re-guessing from icons.
    // Advice-only items (generic moon tip) are forced to 'low'.
    for (var si = 0; si < advisories.length; si++) {
      // An explicitly-set severity (e.g. the poor-pitch advisory grades
      // high/med by score) is honored; everything else classifies from its
      // icon. Advice-only items are forced to 'low'.
      advisories[si].severity = advisories[si]._adviceOnly ? 'low' : (advisories[si].severity || advisorySeverity(advisories[si].icon));
      try { delete advisories[si]._adviceOnly; } catch (_) { advisories[si]._adviceOnly = null; }
    }

    // Sort by severity: high -> med -> low, with the stale/overdue
    // advisory forced to the top so the user reads "the window has ended"
    // before the windowed advisories it reframes (user request).
    var severityOrder = { high: 3, med: 2, low: 1 };
    advisories.sort(function(a, b) {
      if (!!a.isStale !== !!b.isStale) return a.isStale ? -1 : 1;
      var sevA = severityOrder[a.severity] || 0;
      var sevB = severityOrder[b.severity] || 0;
      return sevB - sevA;
    });

    // Ensure low-severity advisories (advice/tips) use a green icon
    // when the original icon is generic (e.g., moon phase check)
    for (var li = 0; li < advisories.length; li++) {
      if (advisories[li].severity === 'low' && advisories[li].icon === '\uD83C\uDF12') { // 🌒
        advisories[li].icon = '\uD83D\uDFE2'; // 🟢 green circle
      }
    }

    return advisories;
  }

  function mountInsightsFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    var wData = fetchWeatherData(draft);
    var advisories = deriveAdvisories(draft, wData);

    // Trip-window badge (user request): “Aug 23 – Aug 25” from the draft's
    // start + duration — the exact range the advisories + score cover.
    // Canonical label from the AT seam (silently hidden when absent).
    try {
      var rangeEl = slotEl.querySelector('#at-insp-insights-range');
      if (rangeEl) {
        var rl = null;
        if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
          try { rl = window.atTripRangeLabel(draft); } catch (_) {}
        }
        if (rl) {
          rangeEl.textContent = '\uD83D\uDDD3\uFE0F ' + rl;
          rangeEl.hidden = false;
        }
      }
    } catch (_) {}

    // Trip-insight valuation badge (user request): the panel head carries
    // the same 5-level valuation as the compact card (excellent / good /
    // ok / careful / avoid) derived from the advisory severity profile —
    // the old data-quality "LIVE Data" badge stays gone.
    var badgeEl = slotEl.querySelector('#at-insp-insights-badge');
    if (badgeEl && badgeEl.style) {
      var seamV = _seam();
      var valKey = (seamV && typeof seamV.valuation === 'function')
        ? seamV.valuation(advisories)
        : tripInsightValuation(advisories);
      var valStyle = VALUATION_STYLE[valKey] || VALUATION_STYLE.excellent;
      badgeEl.textContent = valuationLabel(valKey);
      badgeEl.style.background = valStyle.bg;
      badgeEl.style.color = valStyle.fg;
      badgeEl.style.border = '1px solid ' + valStyle.border;
      badgeEl.title = valuationLabel(valKey) + ' \u2014 ' + _t('widget.insights.valuation.tooltip', 'Conditions rating for this trip window');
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
      setBind(slotEl, 'at-insp-low-count', '0 LOW');
      setBind(slotEl, 'at-insp-insights-sub', 'No advisories available.');
      return;
    }

    // Classify severity — prefer the canonical severity tag, fall back to
    // the icon classifier (advisorySeverity) for legacy payloads. The low
    // (green) count shows too (user request: match the widget card).
    var highCount = 0;
    var medCount = 0;
    var lowCount = 0;
    for (var i = 0; i < advisories.length; i++) {
      var sevI = advisories[i].severity || advisorySeverity(advisories[i].icon);
      if (sevI === 'high') highCount++;
      else if (sevI === 'med') medCount++;
      else lowCount++;
    }

    setBind(slotEl, 'at-insp-high-count', highCount + ' HIGH');
    setBind(slotEl, 'at-insp-med-count', medCount + ' MED');
    setBind(slotEl, 'at-insp-low-count', lowCount + ' LOW');
    setBind(slotEl, 'at-insp-insights-sub', advisories.length + ' advisories found for your trip window');

    // Localize the panel title (same flat key the compact card header uses).
    var titleEl = slotEl.querySelector('#at-insp-insights-title');
    if (titleEl && typeof titleEl.textContent !== 'undefined') {
      titleEl.textContent = _t('widget.title.tripInsights', 'Trip Insights & Warnings');
    }

    // Populate advice list — show ALL advisories (full panel), same visual
    // language as the compact card: opportunity badges + best-window chips.
    var listEl = slotEl.querySelector('#at-insp-insights-list');
    if (listEl && typeof listEl.innerHTML !== 'undefined') {
      var html = '';
      for (var j = 0; j < advisories.length; j++) {
        var a = advisories[j];
        var sev = a.severity || 'med';
        var isOpp = a.isOpportunity;
        var isHigh = sev === 'high';
        var isLow = sev === 'low';
        var accentColor = isOpp ? '#10b981' : (isHigh ? '#ef4444' : (isLow ? '#10b981' : '#f59e0b'));
        var accentBg = isOpp ? 'rgba(16,185,129,0.08)' : (isHigh ? 'rgba(239,68,68,0.08)' : (isLow ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)'));
        var accentBorder = isOpp ? 'rgba(16,185,129,0.18)' : (isHigh ? 'rgba(239,68,68,0.18)' : (isLow ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)'));
        // Opportunity badge + best-window chip (same chips the compact card
        // renders next to its badge).
        var chips = '';
        if (a.badge) {
          var chipStyle = a.isTacticalShift
            ? { bg: 'rgba(245,158,11,0.15)', fg: '#fbbf24', border: 'rgba(245,158,11,0.35)' }
            : { bg: 'rgba(16,185,129,0.15)', fg: '#34d399', border: 'rgba(16,185,129,0.35)' };
          chips += '<span style="display:inline-block;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;padding:1px 6px;border-radius:4px;background:' + chipStyle.bg + ';color:' + chipStyle.fg + ';border:1px solid ' + chipStyle.border + ';white-space:nowrap;">' + a.badge + '</span> ';
        }
        if (a.windowLabel) {
          chips += '<span style="display:inline-block;font-size:9px;font-weight:700;letter-spacing:0.3px;padding:1px 6px;border-radius:4px;background:rgba(6,182,212,0.12);color:#22d3ee;border:1px solid rgba(6,182,212,0.30);white-space:nowrap;font-family:JetBrains Mono,monospace;">\uD83D\uDD57 ' + a.windowLabel + '</span> ';
        }
        html += '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;margin-bottom:6px;background:' + accentBg + ';border:1px solid ' + accentBorder + ';border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;color:' + accentColor + ';" aria-hidden="true">' + (a.icon || '\u26A0\uFE0F') + '</span>' +
          '<div style="min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.3;">' + chips + (a.title || '') + '</div>' +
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
