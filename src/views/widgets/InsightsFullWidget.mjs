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

// D18 (audit PR-SEP-11): the pitch scorers moved to insightsPitchScoring.mjs,
// shared with InsightsFullWidget. They existed in both files verbatim, so a
// one-sided edit to a threshold or a fallback would have shown two different
// scores for one pitch — each surface internally correct, the two disagreeing,
// and nothing to catch it.
import { isPluginEnabled } from '/js/plugin-enabled.mjs';
import {
  _pwSunsetMin,
  _pwMinutesOfDay,
  _pwNearestHourly,
  _pitchWorstNight,
  _pitchScoreFor,
  _pitchDrivers,
} from '/js/widgets/insightsPitchScoring.mjs';
// The ONE owner of "does this trip bring a pet" — the processionary advisory in
// the seasonal block below is gated on it (see the comment there).
import { _hasCompanionPet } from '/js/widgets/GearPackCore.mjs';

  /** Does this trip bring a pet? GearPackCore's answer, guarded for hosts that
   *  strip module imports (the widget suites). */
  function _tripBringsPet(draft) {
    try {
      return typeof _hasCompanionPet === 'function' && _hasCompanionPet(draft) === true;
    } catch (_) { return false; }
  }

  var TEMPLATE =
    '<div class="at-insp-panel" data-panel-name="insights" id="at-insp-insights" role="region" aria-labelledby="at-insp-insights-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l7 3v6c0 4-3 7.5-7 9-4-1.5-7-5-7-9V6z"></path><path d="M9 12l2 2 4-4"></path></svg></span>' +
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
          '<div id="at-insp-insights-sub" data-bind="at-insp-insights-sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);">' + (((typeof window !== 'undefined' && window.globalT && window.globalT('widget.insights.loading', 'Loading advisories…')) || 'Loading advisories…')) + '</div>' +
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
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  // ── Pitch-conditions scoring (shared campsite scorer) ─────────────
  // Mirror of the compact widget's helpers (same math, same camp-hour
  // rule, same keys): grades each windowed day's CAMP-HOUR slot (sunset +
  // 30', nearest hourly row) with the shared _computePitchScore when the
  // bridge is loaded — weather AND moon phase included — and feeds the
  // WORST night into a "Poor pitch conditions" advisory. Local copy keeps
  // the standalone path honest without a bridge.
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
      if (!isPluginEnabled('weather')) return null;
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
      if (isPluginEnabled('celestial') && typeof window !== 'undefined' && window.atComputeLunarPhase) {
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
    // No data is NOT demo data (user report 2026-11-25): a stale or
    // out-of-window forecast is a data gap, and the demo banner's "add API key"
    // CTA would be a wrong diagnosis. Only a demo seam answers here.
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
    // 🌨 (snow) joins the high band: an amount measured in mm of snow is a
    // hazard, not a note. 🌫 (fog) stays in the medium band below.
    if (/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B|\uD83E\uDDCA|\uD83C\uDF21\uFE0F|\uD83C\uDF27\uFE0F|\uD83C\uDF28/.test(i)) return 'high';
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
  // The cold-family title states BOTH readings (mirrors `_coldTitleBoth` in
  // InsightsWidget.mjs): the air temperature, then the feel under the label
  // that feel actually is — the engine's Real Feel (`effectiveC`) when the
  // slot states one, the provider's "feels like" otherwise. A feel WARMER
  // than the air low made the row fire, so it is not printed.
  function _coldTitleBoth(kind, airC, feelC, realC) {
    var air = (typeof airC === 'number' && isFinite(airC)) ? Math.round(airC) : null;
    var feel = (typeof feelC === 'number' && isFinite(feelC)) ? Math.round(feelC) : null;
    var real = (typeof realC === 'number' && isFinite(realC)) ? Math.round(realC) : null;
    var freezing = (kind === 'freezing');
    if (air != null && real != null && real < air) {
      return freezing
        ? _t('widget.insights.adv.freezingBothReal', 'Freezing conditions \u2014 {t}\u00B0C, real feel {n}\u00B0C', { t: air, n: real })
        : _t('widget.insights.adv.coldBothReal', 'Cold temperatures \u2014 {t}\u00B0C, real feel {n}\u00B0C', { t: air, n: real });
    }
    if (air != null && feel != null && feel < air) {
      return freezing
        ? _t('widget.insights.adv.freezingBoth', 'Freezing conditions \u2014 {t}\u00B0C, feels like {n}\u00B0C', { t: air, n: feel })
        : _t('widget.insights.adv.coldBoth', 'Cold temperatures \u2014 {t}\u00B0C, feels like {n}\u00B0C', { t: air, n: feel });
    }
    if (air != null) {
      return freezing
        ? _t('widget.insights.adv.freezingAir', 'Freezing conditions \u2014 {t}\u00B0C', { t: air })
        : _t('widget.insights.adv.coldAir', 'Cold temperatures \u2014 {t}\u00B0C', { t: air });
    }
    return freezing
      ? _t('widget.insights.adv.freezing', 'Freezing conditions \u2014 feels like {n}\u00B0C', { n: feel })
      : _t('widget.insights.adv.cold', 'Cold temperatures \u2014 feels like {n}\u00B0C', { n: feel });
  }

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
      // Amount + visibility (mirrors the compact widget's canonical path).
      var precipMm = (typeof cur.precipMm === 'number' && isFinite(cur.precipMm)) ? cur.precipMm : 0;
      var snowMm = (typeof cur.snowMm === 'number' && isFinite(cur.snowMm)) ? cur.snowMm : 0;
      var visibility = (typeof cur.visibility === 'number' && isFinite(cur.visibility)) ? cur.visibility : null;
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
        advisories.push({ icon: '\uD83E\uDDCA', title: _coldTitleBoth('freezing', tempMin, cur.feel != null ? feel : null, cur.effectiveC), sub: _t('widget.insights.adv.freezingSub', 'Risk of rapid energy loss and hypothermia. Pack insulated layers + warm hat.') });
      } else if (feel != null && feel <= 5) {
        advisories.push({ icon: '\u2744\uFE0F', title: _coldTitleBoth('cold', tempMin, cur.feel != null ? feel : null, cur.effectiveC), sub: _t('widget.insights.adv.coldSub', 'Pack insulated jacket + warm hat. Temps dropping to {low} at night.', { low: tempMin != null ? tempMin + '\u00B0C' : _t('widget.insights.adv.coldLow', 'low') }) });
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
      // Amount-driven advisories — same thresholds and copy as the compact
      // widget (they answer how hard, not whether).
      if (precipMm >= 5) {
        advisories.push({ icon: '\uD83C\uDF27\uFE0F', title: _t('widget.insights.adv.heavyRain', 'Heavy rain \u2014 up to {n} mm per 3h', { n: Math.round(precipMm * 10) / 10 }), sub: _t('widget.insights.adv.heavyRainSub', 'That is more water than a shower: waterproof shell, pack liner and a dry layer.') });
      }
      if (snowMm >= 2) {
        advisories.push({ icon: '\uD83C\uDF28\uFE0F', title: _t('widget.insights.adv.snow', 'Snow \u2014 up to {n} mm per 3h', { n: Math.round(snowMm * 10) / 10 }), sub: _t('widget.insights.adv.snowSub', 'Traction and a bail-out route: microspikes, gaiters and a snow line on the map.') });
      }
      if (visibility != null && visibility < 1000) {
        advisories.push({ icon: '\uD83C\uDF2B\uFE0F', title: _t('widget.insights.adv.fog', 'Fog \u2014 visibility down to {n} m', { n: Math.round(visibility) }), sub: _t('widget.insights.adv.fogSub', 'Navigation slows sharply. Carry a map and compass and name a fallback route.') });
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
    if (hasLive && isPluginEnabled('pitch')) {
      var _pitchIllum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var _night = _pitchWorstNight(wData, _pitchIllum, wind, rain, temp);
      if (_night && _night.score < 55) {
        // The shared scorer takes this surface's translate function (D18): the
        // thresholds are shared, the words belong to whoever renders them.
        var _pitchParts = _pitchDrivers(_t, _night.wind, _night.rain, _night.temp, _pitchIllum);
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

    // Pine processionary season, gated on the trip BRINGING A DOG (user request).
    // Mirrors the compact widget's row exactly: the panel delegates to that
    // module's seam when it exists, but a standalone mount falls back to this
    // copy — and the fallback is the one surface that would otherwise miss the
    // warning.
    if (month >= 0 && month <= 5 && _tripBringsPet(draft)) {
      advisories.push({
        icon: '\uD83D\uDC1B',
        title: _t('widget.insights.adv.caterpillar', 'Processionary caterpillars are out'),
        sub: _t('widget.insights.adv.caterpillarSub', 'Keep the dog out of pine lines and off the ground under the trees: the hairs blow in the wind and swell the muzzle in minutes. Rinse with water, do not rub, and get to a vet.'),
        severity: 'med'
      });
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

    // Trip-window split (user request 2026-11): an advisory flagged
    // `outsideTrip` describes a peak BEFORE or AFTER the trip's own dates. It
    // is planning context, not a risk for this trip — it used to sit in the
    // same list wearing the same red/amber card, so "Heavy rain up to 87% at
    // Mon 13:00" read as a hazard for a trip ending at 10:03. Partition once;
    // the header counts and the list both read these two arrays.
    var inWinAdv = [];
    var outWinAdv = [];
    for (var ai = 0; ai < (advisories ? advisories.length : 0); ai++) {
      if (advisories[ai] && advisories[ai].outsideTrip === true) outWinAdv.push(advisories[ai]);
      else inWinAdv.push(advisories[ai]);
    }

    if (!inWinAdv.length && !outWinAdv.length) {
      setBind(slotEl, 'at-insp-high-count', '0 HIGH');
      setBind(slotEl, 'at-insp-med-count', '0 MED');
      setBind(slotEl, 'at-insp-low-count', '0 LOW');
      setBind(slotEl, 'at-insp-insights-sub', 'No advisories available.');
      return;
    }

    // Classify severity — prefer the canonical severity tag, fall back to
    // the icon classifier (advisorySeverity) for legacy payloads. The low
    // (green) count shows too (user request: match the widget card).
    // IN-WINDOW ONLY: these three counts are the risk profile of the trip
    // itself, so an informational out-of-window peak must not inflate them.
    var highCount = 0;
    var medCount = 0;
    var lowCount = 0;
    for (var i = 0; i < inWinAdv.length; i++) {
      var sevI = inWinAdv[i].severity || advisorySeverity(inWinAdv[i].icon);
      if (sevI === 'high') highCount++;
      else if (sevI === 'med') medCount++;
      else lowCount++;
    }

    setBind(slotEl, 'at-insp-high-count', highCount + ' ' + _t('widget.insights.sev.high', 'HIGH'));
    setBind(slotEl, 'at-insp-med-count', medCount + ' ' + _t('widget.insights.sev.med', 'MED'));
    setBind(slotEl, 'at-insp-low-count', lowCount + ' ' + _t('widget.insights.sev.low', 'LOW'));
    // The sub-line states BOTH scopes when the list is split, so a "4 found"
    // count can never disagree with the divider underneath it.
    if (!inWinAdv.length) {
      setBind(slotEl, 'at-insp-insights-sub', _t('widget.insights.summary.noneInWindow', 'No advisories for your trip window.'));
    } else if (outWinAdv.length) {
      setBind(slotEl, 'at-insp-insights-sub', inWinAdv.length + ' '
        + _t('widget.insights.summary.inWindowCount', 'for your trip window') + ' \u00B7 '
        + outWinAdv.length + ' ' + _t('widget.insights.outside.unit', 'outside'));
    } else {
      setBind(slotEl, 'at-insp-insights-sub', _t('widget.insights.summary.found', '{n} advisories found for your trip window').replace('{n}', String(advisories.length)));
    }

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
      // Out-of-window section header: dashed divider + muted title, so the block reads as context rather than
      // as more risks. Inserted the first time an outsideTrip row appears.
      var outsideHeadHtml = '<div style="margin-top:14px;padding-top:12px;border-top:1px dashed rgba(148,163,184,0.22);">' +
        '<div style="font-family:\'Sora\',sans-serif;font-size:10px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:rgba(148,163,184,0.95);margin-bottom:8px;">\u23F3 ' + _t('widget.insights.outside.title', 'Outside your trip window') + '</div>';
      var ordered = inWinAdv.concat(outWinAdv);
      var outsideHeadDone = false;
      for (var j = 0; j < ordered.length; j++) {
        var a = ordered[j];
        var isOut = !!(a && a.outsideTrip === true);
        if (isOut && !outsideHeadDone) { outsideHeadDone = true; html += outsideHeadHtml; }
        var sev = a.severity || 'med';
        var isOpp = a.isOpportunity;
        var isHigh = sev === 'high';
        var isLow = sev === 'low';
        // Out-of-window rows drop the red/amber risk wash for a neutral grey:
        // the colour says "informational" before a word is read.
        var accentColor = isOut ? '#94a3b8' : (isOpp ? '#10b981' : (isHigh ? '#ef4444' : (isLow ? '#10b981' : '#f59e0b')));
        var accentBg = isOut ? 'rgba(148,163,184,0.06)' : (isOpp ? 'rgba(16,185,129,0.08)' : (isHigh ? 'rgba(239,68,68,0.08)' : (isLow ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)')));
        var accentBorder = isOut ? 'rgba(148,163,184,0.16)' : (isOpp ? 'rgba(16,185,129,0.18)' : (isHigh ? 'rgba(239,68,68,0.18)' : (isLow ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.14)')));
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
        // WHEN it lands (user request 2026-11): the advisories that carry a
        // moment (rain probability, out-of-window peaks) print it here too, in
        // the same clock the hazards dialog quotes — an advisory that says
        // "high rain" without saying when is only half an answer. Resolved
        // through the WeatherHazards owner when loaded, else a local
        // "Mon 14:00" label; skipped when the advisory states no moment.
        if (a.whenMs != null && isFinite(Number(a.whenMs))) {
          var whenLbl = '';
          try {
            if (typeof window !== 'undefined' && window.WeatherHazards && typeof window.WeatherHazards.hazardTimeLabel === 'function') {
              whenLbl = String(window.WeatherHazards.hazardTimeLabel(a) || '');
            }
          } catch (_) { /* fall through to the local label */ }
          if (!whenLbl) {
            try {
              var _wd = new Date(Number(a.whenMs));
              if (!isNaN(_wd.getTime())) {
                var _wdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                var _whh = String(_wd.getHours());
                var _wmm = String(_wd.getMinutes());
                whenLbl = _wdays[_wd.getDay()] + ' ' + (_whh.length < 2 ? '0' + _whh : _whh) + ':' + (_wmm.length < 2 ? '0' + _wmm : _wmm);
              }
            } catch (_) {}
          }
          if (whenLbl) {
            chips += isOut
              ? '<span style="display:inline-block;font-size:9px;font-weight:700;letter-spacing:0.3px;padding:1px 6px;border-radius:4px;background:rgba(148,163,184,0.12);color:#cbd5e1;border:1px solid rgba(148,163,184,0.30);white-space:nowrap;">\uD83D\uDD50 ' + whenLbl + '</span> '
              : '<span style="display:inline-block;font-size:9px;font-weight:700;letter-spacing:0.3px;padding:1px 6px;border-radius:4px;background:rgba(6,182,212,0.12);color:#22d3ee;border:1px solid rgba(6,182,212,0.30);white-space:nowrap;">\uD83D\uDD50 ' + whenLbl + '</span> ';
          }
        }
        html += '<div style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;margin-bottom:6px;background:' + accentBg + ';border:1px solid ' + accentBorder + ';border-radius:10px;">' +
          '<span style="font-size:18px;line-height:1;flex-shrink:0;color:' + accentColor + ';" aria-hidden="true">' + (a.icon || '\u26A0\uFE0F') + '</span>' +
          '<div style="min-width:0;">' +
            '<div style="font-family:\'Sora\',sans-serif;font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.3;">' + chips + (a.title || '') + '</div>' +
            '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px;line-height:1.5;">' + (a.sub || '') + '</div>' +
          '</div>' +
        '</div>';
      }
      // Close the out-of-window wrapper opened by outsideHeadHtml.
      if (outsideHeadDone) html += '</div>';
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
