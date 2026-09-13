/**
 * InsightsWidget.mjs — active trip Insights & Warnings overview card.
 * ============================================================================
 *
 * Shows advisory count (HIGH/MED), the full advisory list (a scroll
 * region when the list is long), and a "Full report" button. Reads
 * draft + derives advisories internally.
 *
 * Mount contract:
 *   window.mountInsightsWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountInsightsWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var _getOppEngine = function() {
    if (typeof window !== 'undefined' && window.TripOpportunityEngine) return window.TripOpportunityEngine;
    if (typeof globalThis !== 'undefined' && globalThis.TripOpportunityEngine) return globalThis.TripOpportunityEngine;
    return null;
  };

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('🛡️', 'Trip Insights & Warnings', null, {
        titleId: 'insights-title',
        metaHtml: '<span class="w-meta" id="ov-insight-badge" data-bind="ov-insight-badge" style="background:rgba(16,185,129,0.15);color:#34d399;border:1px solid rgba(16,185,129,0.45);">Live data</span>',
        i18nKey: 'widget.title.tripInsights'
      }) +
      '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:20px;" aria-hidden="true">⚠️</span>' +
        '<span data-bind="ov-insight-high" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:#ef4444;">--</span>' +
        '<span style="color:var(--text-tertiary,#64748b);">·</span>' +
        '<span data-bind="ov-insight-med" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:#f59e0b;">--</span>' +
        '<span style="color:var(--text-tertiary,#64748b);">·</span>' +
        '<span data-bind="ov-insight-low" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:#10b981;">--</span>' +
        '<span data-bind="ov-insight-sub" style="margin-left:auto;font-size:10px;color:var(--text-secondary,#94a3b8);">--</span>' +
      '</div>' +
      '<div class="ov-insight-summary" id="ov-insight-summary">' +
        '<div class="big" aria-hidden="true">⚠️</div>' +
        '<div style="flex:1">' +
          '<div class="ov-insight-count" id="ov-insight-count">' +
            '<span class="high" id="ov-insight-high" data-bind="ov-insight-high">--</span>' +
            '&nbsp;·&nbsp;' +
            '<span class="med" id="ov-insight-med" data-bind="ov-insight-med">--</span>' +
            '&nbsp;·&nbsp;' +
            '<span class="low" id="ov-insight-low" data-bind="ov-insight-low">--</span>' +
          '</div>' +
          '<div class="ov-insight-sub" id="ov-insight-sub" data-bind="ov-insight-sub">Loading advisories…</div>' +
        '</div>' +
        // Trip-window badge (user request): the analysis covers the trip's
        // own range — start → start + duration — and the badge states it
        // (same range the Trip Score uses). Hidden when the draft has no
        // start date.
        '<span class="ov-range-chip" id="ov-insight-range" data-bind="ov-insight-range" hidden></span>' +
      '</div>' +
      '<div class="ov-advice-list" id="ov-advice-list">' +
        '<!-- Populated by mount -->' +
      '</div>' +
      // Review CTA (user request): when serious (high-severity) hazards
      // exist, the card carries the same review button the hero footer's
      // confirm-weather CTA does — it opens the shared hazard-review
      // dialog (warnings list + "Acknowledge & Continue"), so the
      // review flow is reachable right where the warnings are listed.
      '<div class="ov-review-row" id="ov-review-row" hidden>' +
        '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm" id="ov-review-hazards-btn">' +
          '<span aria-hidden="true">🚩</span> Review serious hazards' +
        '</button>' +
      '</div>',
      'insights-widget span-1',
      { labelledBy: 'insights-title' }
    );

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var els = slotEl.querySelectorAll('[data-bind="' + key + '"]');
    for (var i = 0; i < els.length; i++) els[i].textContent = value;
  }

  function _t(key, fallback, vars) {
    var s = fallback;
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

  // ── Trip-insight valuation (user request) ───────────────────────────
  // The header badge carries the 5-level valuation of the trip window
  // (excellent / good / ok / careful / avoid) instead of a data-source
  // label — derived from the severity profile of the derived advisories
  // (the same high/med/low counts the summary row shows).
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

  function fetchWeatherData(draft) {
    try {
      // Weather-plugin gate (user request): the widget must not surface
      // weather-derived advisories when the weather plugin is disabled —
      // forecast/demo data is plugin-owned.
      if (!isWeatherPluginEnabled()) return null;
      var ws = typeof window !== 'undefined' ? (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)) : null;
      if (ws && typeof ws.getWeatherData === 'function') {
        // Canonical forecast location (unification): read the SAME selection
        // the Conditions card and the Forecast widget use — the trip's
        // envForecastLoc, resolved through the shared tdForecastLocForDraft
        // helper — instead of hard-coding the raw origin. Falls back to the
        // draft origin (and then the stored draft) when the helper isn't
        // loaded (standalone mount).
        var origin = '';
        try {
          if (typeof window !== 'undefined' && typeof window.tdForecastLocForDraft === 'function') {
            var _sel = window.tdForecastLocForDraft(draft);
            if (_sel && _sel.label) origin = _sel.label;
          }
        } catch (_) { /* fall through to the raw draft origin */ }
        if (!origin) origin = (draft && draft.origin) || '';
        if (!origin && typeof window.localStorage !== 'undefined') {
          try {
            var dRaw = window.localStorage.getItem(window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
            if (dRaw) {
              var d = JSON.parse(dRaw);
              if (d && d.origin) origin = d.origin;
            }
          } catch (_) {}
        }
        var fcSource = (draft && draft.forecastSource) || 'live';
        var wData = ws.getWeatherData(origin || 'Mock City', false, fcSource);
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
          try {
            var agg = window.atAggregateWeather(wData, draft);
            if (agg && agg.current) return agg;
            if (agg && agg.outOfRange) return agg;
          } catch (_) { /* keep raw below */ }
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
      // plugin is disabled.
      if (isCelestialPluginEnabled() && typeof window !== 'undefined' && window.atComputeLunarPhase) {
        return window.atComputeLunarPhase(draft || {});
      }
    } catch (_) {}
    return null;
  }

  // Providers format feels-like as a string ("-8°C") — the canonical
  // window.parseFeel helper parses it so cold advisories fire in demo/live
  // data alike (NaN would silently drop every temperature advisory).

  // ── Pitch-conditions scoring (shared campsite scorer) ─────────────
  // The trip insight is made aware of poor pitch conditions through the
  // SAME weather + moon math the pitch surfaces grade (_computePitchScore:
  // wind/rain/moon/cold/heat). Prefer the shared bridge when the Pitch
  // surfaces are loaded; a local copy keeps the standalone/sandbox path
  // honest. The insight scans each windowed day's CAMP-HOUR slot (sunset +
  // 30', nearest hourly row — the exact rule the full modal and the trip
  // score blend use) and feeds the WORST night, so a hot afternoon never
  // dings the campsite estimate. Payloads without hourly rows fall back to
  // the aggregated worst-day values (same as the blend's fallback).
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

  function _pwMinutesOfDay(date) {
    return date.getHours() * 60 + date.getMinutes();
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

  // Returns { score, wind, rain, temp } of the WORST camp-hour night across
  // the windowed forecast days, or null when nothing can be scored.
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
    // No day carried usable hourly rows — fall back to the aggregated
    // worst-day values (parity with the trip-score blend's fallback).
    if (worst == null && aggTemp != null) {
      worst = { score: _pitchScoreFor(aggWind, aggRain, aggTemp, illum), wind: aggWind, rain: aggRain, temp: aggTemp };
    }
    return worst;
  }

  function _pitchScoreFor(wind, rain, temp, illum) {
    try {
      if (typeof window !== 'undefined' && window._computePitchScore && typeof window._computePitchScore === 'function') {
        return window._computePitchScore({ windSpeed: wind, rain: rain, temp: temp, moonIllum: illum });
      }
    } catch (_) {}
    return 100;
  }

  // Localized list of the penalty factors that fired (for the advisory sub).
  function _pitchDrivers(wind, rain, temp, illum) {
    var parts = [];
    if (wind > 15) parts.push(_t('widget.insights.adv.pitchWind', 'wind {n} km/h', { n: Math.round(wind) }));
    if (rain > 15) parts.push(_t('widget.insights.adv.pitchRain', 'rain {n}%', { n: Math.round(rain) }));
    if (illum != null && illum > 65) parts.push(_t('widget.insights.adv.pitchMoon', 'bright moon {n}%', { n: Math.round(illum) }));
    if (temp != null && temp < 5) parts.push(_t('widget.insights.adv.pitchCold', 'cold {n}°C', { n: Math.round(temp) }));
    else if (temp != null && temp > 28) parts.push(_t('widget.insights.adv.pitchHeat', 'heat {n}°C', { n: Math.round(temp) }));
    return parts;
  }

  // Canonical severity classifier — shared by the compact card, the full
  // panel, and every surface that consumes InsightsWidgetAdvisories
  // (review-hazards dialog, hero warning counts, briefing risks card).
  // Keep in sync with _brSeverityFromIcon in BriefingPanel.mjs.
  function advisorySeverity(icon) {
    var i = String(icon || '');
    if (/\uD83D\uDEA9|\u26A0\uFE0F|\u2744\uFE0F|\uD83D\uDC3B|\uD83E\uDDCA|\uD83C\uDF21\uFE0F|\uD83C\uDF27\uFE0F/.test(i)) return 'high';
    if (/\uD83D\uDCA1|\u2601\uFE0F|\uD83C\uDF24/.test(i)) return 'low';
    return 'med';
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
      var feel = window.parseFeel ? window.parseFeel(cur.feel, temp) : temp;
      var tempMin = cur.tempMin != null ? Math.round(cur.tempMin) : null;
      var tempMax = cur.tempMax != null ? Math.round(cur.tempMax) : temp;
      var rain = cur.rain != null ? parseInt(cur.rain, 10) : 0;
      var humidity = cur.humidity != null ? parseInt(cur.humidity, 10) : null;
      var uvi = cur.uvi != null ? parseFloat(cur.uvi) : null;

      var days = Array.isArray(wData.days) ? wData.days : [];
      var _whI = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
      var _tWinI = (_whI && typeof _whI.tripWindowFromDraft === 'function') ? _whI.tripWindowFromDraft(draft) : null;
      var outWinAdvisories = [];

      for (var di = 0; di < days.length; di++) {
        var d = days[di];
        if (!d || typeof d !== 'object') continue;
        var dKey = (_whI && typeof _whI.dateKeyOfDate === 'function' && typeof d.dt === 'number')
          ? _whI.dateKeyOfDate(new Date(d.dt * 1000))
          : (_tWinI ? _tWinI.startKey : null);
        // Trip-window gating (user report): a day's PEAK temp can land hours
        // outside the trip (a 38°C 15:00 peak on a morning trip) — only fold
        // the day-level extremes/wind/rain/UV when the peak/cold timestamps
        // fall INSIDE the trip window. Slots without a resolvable time are
        // treated conservatively (counted). The hourly loop below already
        // filters in-window slots only.
        var peakInWin = true;
        var coldInWin = true;
        if (_whI && _tWinI) {
          if (d.peak && typeof _whI.resolveSlotWhen === 'function') {
            var pkMsI = _whI.resolveSlotWhen(d.peak, dKey);
            if (pkMsI != null) peakInWin = _whI.relationForTime(pkMsI, _tWinI) === 'in';
          }
          if (d.cold && typeof _whI.resolveSlotWhen === 'function') {
            var cMsI = _whI.resolveSlotWhen(d.cold, dKey);
            if (cMsI != null) coldInWin = _whI.relationForTime(cMsI, _tWinI) === 'in';
          }
        }
        if (coldInWin) {
          if (typeof d.actualLow === 'number' && (tempMin === null || d.actualLow < tempMin)) tempMin = Math.round(d.actualLow);
          if (d.cold && typeof d.cold.temp === 'number' && (tempMin === null || d.cold.temp < tempMin)) tempMin = Math.round(d.cold.temp);
        }
        if (peakInWin) {
          if (typeof d.actualHigh === 'number' && (tempMax === null || d.actualHigh > tempMax)) tempMax = Math.round(d.actualHigh);
          if (d.peak) {
            if (typeof d.peak.temp === 'number' && (tempMax === null || d.peak.temp > tempMax)) tempMax = Math.round(d.peak.temp);
            if (typeof d.peak.wind === 'number' && d.peak.wind > wind) wind = parseInt(d.peak.wind, 10);
            if (typeof d.peak.rain === 'number' && d.peak.rain > rain) rain = parseInt(d.peak.rain, 10);
            if (typeof d.peak.uvi === 'number' && (uvi === null || d.peak.uvi > uvi)) uvi = parseFloat(d.peak.uvi);
          }
        }
        if (d.start) {
          if (typeof d.start.wind === 'number' && d.start.wind > wind) wind = parseInt(d.start.wind, 10);
          if (typeof d.start.rain === 'number' && d.start.rain > rain) rain = parseInt(d.start.rain, 10);
          if (typeof d.start.uvi === 'number' && (uvi === null || d.start.uvi > uvi)) uvi = parseFloat(d.start.uvi);
        }
        if (Array.isArray(d.hourly)) {
          for (var hi = 0; hi < d.hourly.length; hi++) {
            var hEntry = d.hourly[hi];
            var hs = hEntry && (hEntry.slot || hEntry);
            if (!hs) continue;
            var hMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(hEntry, dKey) : null;
            var isOutWin = false;
            if (_whI && _tWinI && hMs != null) {
              var rel = _whI.relationForTime(hMs, _tWinI);
              if (rel === 'before' || rel === 'after') isOutWin = true;
            }
            if (isOutWin) {
              // Out-of-window extreme checks for informational alert
              var oWind = typeof hs.wind === 'number' ? hs.wind : 0;
              var oRain = typeof hs.rain === 'number' ? hs.rain : 0;
              if (oWind >= 40) {
                outWinAdvisories.push({ icon: '🚩', title: _t('widget.insights.adv.laterGusts', 'Later today: High gusts to {n} km/h', { n: Math.round(oWind) }), sub: _t('widget.insights.adv.laterGustsSub', 'Peak wind expected after your trip window — informational.'), outsideTrip: true, severity: 'med' });
              }
              if (oRain >= 60) {
                outWinAdvisories.push({ icon: '🌧️', title: _t('widget.insights.adv.laterRain', 'Later today: Heavy rain up to {n}%', { n: Math.round(oRain) }), sub: _t('widget.insights.adv.laterRainSub', 'Precipitation peaks after your trip window — informational.'), outsideTrip: true, severity: 'med' });
              }
              continue;
            }
            if (typeof hs.wind === 'number' && hs.wind > wind) wind = parseInt(hs.wind, 10);
            if (typeof hs.rain === 'number' && hs.rain > rain) rain = parseInt(hs.rain, 10);
            if (typeof hs.uvi === 'number' && (uvi === null || hs.uvi > uvi)) uvi = parseFloat(hs.uvi);
            if (typeof hs.temp === 'number') {
              if (tempMin === null || hs.temp < tempMin) tempMin = Math.round(hs.temp);
              if (tempMax === null || hs.temp > tempMax) tempMax = Math.round(hs.temp);
            }
          }
        }
      }
      if (tempMin != null && (feel == null || tempMin < feel)) feel = tempMin;

      // Wind advisories
      if (wind >= 40) {
        advisories.push({ icon: '🚩', title: _t('widget.insights.adv.gale', 'Gale-force winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.galeSub', 'Expect stability issues. Avoid exposed ridges and secure all gear.') });
      } else if (wind >= 25) {
        advisories.push({ icon: '🌬️', title: _t('widget.insights.adv.strongWinds', 'Strong winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.strongWindsSub', 'Wind-blocking layers recommended. Secure tent with extra stakes.') });
      } else if (wind >= 15) {
        advisories.push({ icon: '🍃', title: _t('widget.insights.adv.breezy', 'Breezy {n} km/h', { n: wind }), sub: _t('widget.insights.adv.breezySub', 'Mild wind. Comfortable for hiking but bring a wind shell.') });
      }

      // Cold temperature advisories
      if (feel != null && feel <= 0) {
        advisories.push({ icon: '🧊', title: _t('widget.insights.adv.freezing', 'Freezing conditions — feels like {n}°C', { n: feel }), sub: _t('widget.insights.adv.freezingSub', 'Risk of rapid energy loss and hypothermia. Pack insulated layers + warm hat.') });
      } else if (feel != null && feel <= 5) {
        advisories.push({ icon: '❄️', title: _t('widget.insights.adv.cold', 'Cold temperatures — feels like {n}°C', { n: feel }), sub: _t('widget.insights.adv.coldSub', 'Pack insulated jacket + warm hat. Temps dropping to {low} at night.', { low: tempMin != null ? tempMin + '°C' : _t('widget.insights.adv.coldLow', 'low') }) });
      } else if (tempMin != null && tempMin <= 2) {
        advisories.push({ icon: '❄️', title: _t('widget.insights.adv.nearFreezing', 'Near-freezing overnight — low of {n}°C', { n: tempMin }), sub: _t('widget.insights.adv.nearFreezingSub', 'Insulated jacket + warm sleep system recommended for camp.') });
      }

      // Heat advisories
      if (tempMax != null && tempMax >= 35) {
        advisories.push({ icon: '🌡️', title: _t('widget.insights.adv.extremeHeat', 'Extreme heat {n}°C', { n: tempMax }), sub: _t('widget.insights.adv.extremeHeatSub', 'High risk of exhaustion. Pack 3L+ water, avoid midday exertion, seek shade.') });
      } else if (tempMax != null && tempMax >= 30) {
        advisories.push({ icon: '☀️', title: _t('widget.insights.adv.highTemps', 'High temperatures {n}°C', { n: tempMax }), sub: _t('widget.insights.adv.highTempsSub', 'Stay hydrated, use sun protection, plan activity for cooler hours.') });
      }

      // Rain advisories
      if (rain >= 60) {
        advisories.push({ icon: '🌧️', title: _t('widget.insights.adv.highRain', 'High rain probability {n}%', { n: rain }), sub: _t('widget.insights.adv.highRainSub', 'Waterproof layers essential. Expect wet conditions and reduced visibility.') });
      } else if (rain >= 30) {
        advisories.push({ icon: '🌧️', title: _t('widget.insights.adv.moderateRain', 'Moderate rain chance {n}%', { n: rain }), sub: _t('widget.insights.adv.moderateRainSub', 'Pack waterproof shell. Check for updates before departure.') });
      }

      // Humidity advisory (when hot + humid)
      if (humidity != null && humidity >= 70 && tempMax != null && tempMax >= 28) {
        advisories.push({ icon: '💧', title: _t('widget.insights.adv.highHumidity', 'High humidity {n}% with heat', { n: humidity }), sub: _t('widget.insights.adv.highHumiditySub', 'Sweat evaporation impaired. Heat stroke risk elevated — pace yourself.') });
      }

      // UV advisory
      if (uvi != null && uvi >= 8) {
        advisories.push({ icon: '☀️', title: _t('widget.insights.adv.extremeUv', 'Extreme UV index {n}', { n: uvi }), sub: _t('widget.insights.adv.extremeUvSub', 'SPF 50+ critical. Wear sun-protective clothing + sunglasses.') });
      } else if (uvi != null && uvi >= 5) {
        advisories.push({ icon: '🕶️', title: _t('widget.insights.adv.moderateUv', 'Moderate UV index {n}', { n: uvi }), sub: _t('widget.insights.adv.moderateUvSub', 'Sunscreen and eye protection recommended.') });
      }

      // Variable weather pattern — only when no strong wind or rain advisory fired
      var hasWindAdvisory = wind >= 25;
      var hasRainAdvisory = rain >= 30;
      if (wind > 20 && rain > 0 && !(hasWindAdvisory || hasRainAdvisory)) {
        advisories.push({ icon: '☁️', title: _t('widget.insights.adv.variable', 'Variable weather window'), sub: _t('widget.insights.adv.variableSub', 'Wind + precipitation risk. Weather may shift — check forecast daily.') });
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
      // other advisory ("the window is over"), so it leads the card.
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
        advisories.push({ icon: '🌑', title: _t('widget.insights.adv.darkSkies', 'Dark skies — {n}% moonlight', { n: illum }), sub: _t('widget.insights.adv.darkSkiesSub', 'New moon window. Excellent for stargazing. Headlamp with fresh batteries required for night hiking.') });
      } else if (illum >= 80) {
        advisories.push({ icon: '🌕', title: _t('widget.insights.adv.brightMoon', 'Bright moonlight — {n}% illumination', { n: illum }), sub: _t('widget.insights.adv.brightMoonSub', 'Good natural visibility for night hiking. Reduced headlamp needed on open trails.') });
      }
    } else {
      // Fallback: lunar data unavailable — give generic moon advice.
      // Severity 'low' (set below): it is a tip, NOT a warning — it must
      // not surface in the review-hazards dialog or the warning counts.
      advisories.push({ icon: '🌒', title: _t('widget.insights.adv.checkMoon', 'Check moonlight conditions'), sub: _t('widget.insights.adv.checkMoonSub', 'Headlamp with fresh batteries recommended for any night hiking.') });
      advisories[advisories.length - 1]._adviceOnly = true;
    }

    // ── Starlink satellite passes (best-effort, cached server data) ─
    // A positive "tonight's sky" tip when the StarlinkDataService reports
    // passes over the trip location. Never a hazard: advice-only so it
    // stays out of the warning counts and review-hazards dialog.
    try {
      if (typeof window !== 'undefined' && window.StarlinkDataService) {
        var _slSnapshot = (typeof window.StarlinkDataService.getCached === 'function')
          ? window.StarlinkDataService.getCached()
          : null;
        var _slPasses = (_slSnapshot && _slSnapshot.passes && Array.isArray(_slSnapshot.passes.passes))
          ? _slSnapshot.passes.passes
          : [];
        if (_slPasses.length) {
          var _nextPass = _slPasses[0];
          var _when = '';
          try {
            _when = new Date(_nextPass.timeMs || _nextPass.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } catch (_) { _when = ''; }
          advisories.push({
            icon: '🛰️',
            title: _t('widget.insights.adv.satellitePass', 'Starlink pass tonight {n}', { n: _when ? '· ' + _when : '' }),
            sub: _t('widget.insights.adv.satellitePassSub', '{n} passes predicted. Look up after dusk — trains of satellites may be visible.', { n: _slPasses.length }),
            _adviceOnly: true
          });
        }
      }
    } catch (_) {}

    // ── Pitch conditions (shared campsite scorer) ───────────────────
    // The trip score already blends campsite quality (15%) when the Pitch
    // surfaces are loaded; this advisory makes the trip insight aware of
    // the same signal — a poor worst-night pitch estimate (< 55/100)
    // surfaces as a warning with the driving factors. Grades each windowed
    // day's CAMP-HOUR slot (sunset + 30', the exact rule the full modal
    // and score blend use) with the shared scorer — weather AND moon phase
    // included — and reports the WORST night. Gated on the pitch plugin
    // exactly like the score blend, so score and insight agree: pitch
    // plugin off ⇒ neither penalizes nor warns.
    if (hasLive && isPitchPluginEnabled()) {
      var _pitchIllum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var _night = _pitchWorstNight(wData, _pitchIllum, wind, rain, temp);
      if (_night && _night.score < 55) {
        var _pitchParts = _pitchDrivers(_night.wind, _night.rain, _night.temp, _pitchIllum);
        advisories.push({
          icon: '⛺',
          title: _t('widget.insights.adv.pitchPoor', 'Poor pitch conditions — {n}/100', { n: _night.score }),
          sub: _t('widget.insights.adv.pitchPoorSub', 'Campsite estimate for the worst night: {drivers}. Check the Pitch Guide for storm-pitch and staking setup.', { drivers: _pitchParts.join(' · ') }),
          severity: _night.score < 45 ? 'high' : 'med'
        });
      }
    }

    // ── Seasonal / regional advisories (date-based, real) ───────────
    var now = new Date();
    var month = now.getMonth(); // 0–11
    var day = now.getDay(); // 0=Sun, 6=Sat

    // Tick season (Mar–Oct, temp > 4°C)
    if (month >= 2 && month <= 9 && (temp == null || temp > 4)) {
      advisories.push({ icon: '🕷️', title: _t('widget.insights.adv.tickSeason', 'Tick season is active'), sub: _t('widget.insights.adv.tickSeasonSub', 'Perform regular body checks. Treat clothing with Permethrin if passing through brush or tall grass.') });
    }

    // Hunting season Spain (Oct–Feb, weekends)
    var isSpain = (draft.origin || '').toLowerCase().indexOf('spain') !== -1 ||
                  (draft.country || '').toUpperCase() === 'ES';
    if (isSpain && (month >= 9 || month <= 1)) {
      if (day === 0 || day === 6) {
        advisories.push({ icon: '🏹', title: _t('widget.insights.adv.huntingWeekend', 'Hunting season — weekend activity'), sub: _t('widget.insights.adv.huntingWeekendSub', 'Stay on established paths. Wear bright colors. Activity peaks at sunrise/sunset.') });
      } else {
        advisories.push({ icon: '🏹', title: _t('widget.insights.adv.huntingActive', 'Hunting season active'), sub: _t('widget.insights.adv.huntingActiveSub', 'Respect "Coto Privado de Caza" signs. Make noise and wear visible clothing.') });
      }
    }

    // Flood risk (autumn/spring + rain)
    var isFloodMonth = [2, 3, 4, 8, 9, 10].includes(month);
    if (isFloodMonth && rain >= 40) {
      advisories.push({ icon: '🌊', title: _t('widget.insights.adv.floodRisk', 'Flash flood risk'), sub: _t('widget.insights.adv.floodRiskSub', 'Avoid camping in dry riverbeds or ravines. Storms upstream can cause sudden water surges.') });
    }

    // ── Proactive Opportunities & Tactical Shifts (TripOpportunityEngine) ───
    try {
      var oppEngine = _getOppEngine();
      if (oppEngine && typeof oppEngine.evaluateOpportunities === 'function') {
        var opps = oppEngine.evaluateOpportunities(draft, wData, {
          lunar: lunar,
          isCelestialEnabled: isCelestialPluginEnabled()
        });
        if (Array.isArray(opps) && opps.length > 0) {
          for (var oi = 0; oi < opps.length; oi++) {
            var opp = opps[oi];
            advisories.push({
              icon: opp.icon,
              title: opp.title,
              sub: opp.sub,
              badge: opp.badge,
              severity: opp.severity || 'low',
              isOpportunity: opp.type === 'opportunity',
              isTacticalShift: opp.type === 'tactical_shift',
              opportunityTag: opp.tag,
              windowLabel: opp.windowLabel || null
            });
          }
        }
      }
    } catch (_) {}

    // ── Fallback: no data at all ────────────────────────────────────
    if (advisories.length === 0) {
      advisories.push({ icon: '💡', title: _t('widget.insights.adv.noWarnings', 'No active warnings'), sub: _t('widget.insights.adv.noWarningsSub', 'Conditions look clear for your trip window. Check back before departure.') });
    }

    if (outWinAdvisories && outWinAdvisories.length) {
      var seenOutTitles = {};
      for (var owi = 0; owi < outWinAdvisories.length; owi++) {
        var oItem = outWinAdvisories[owi];
        if (!seenOutTitles[oItem.title]) {
          seenOutTitles[oItem.title] = true;
          advisories.push(oItem);
        }
      }
    }

    // Tag every advisory with the canonical severity so the review-hazards
    // dialog and hero warning counts can classify them without re-guessing
    // from icons (single source of truth). Advice-only items (e.g. the
    // generic "Check moonlight conditions" tip) are forced to 'low' so they
    // never read as a yellow warning. Opportunities and tactical shifts
    // (TripOpportunityEngine) are POSITIVE/advisory — never hazards — so
    // they are forced to 'low' too: the icon classifier (e.g. 🌅 golden
    // hour → med) must never turn a benefit into a yellow warning in the
    // risks card, review dialog, or hero warning counts (user report:
    // "Golden hour light window" flagged as a MED risk).
    for (var si = 0; si < advisories.length; si++) {
      // An explicitly-set severity (e.g. the poor-pitch advisory grades
      // high/med by score) is honored; everything else classifies from its
      // icon. Advice-only items and opportunities/tactical shifts are
      // forced to 'low' so a benefit never reads as a yellow warning.
      advisories[si].severity = (advisories[si]._adviceOnly || advisories[si].isOpportunity || advisories[si].isTacticalShift)
        ? 'low' : (advisories[si].severity || advisorySeverity(advisories[si].icon));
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

  // ── Card tap → full version in the right inspector ────────────────
  // Mirrors the Forecast widget contract: tapping the card background
  // opens the FULL Insights & Warnings panel (InsightsFull, registered in
  // the WidgetRegistry) in the right inspector. Interactive controls
  // inside the card (⋯ menu trigger, buttons) keep their own actions.
  function _openInsightsFullPanel() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel('Insights'); return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountInsightsFull === 'function') {
        var fullName = 'InsightsFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (slotEl2, props) { window.mountInsightsFull(slotEl2, props || {}); },
            unmount: function (slotEl2) { if (typeof window.unmountInsightsFull === 'function') window.unmountInsightsFull(slotEl2); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  function _clearFullPanelTap(slotEl) {
    if (slotEl && slotEl.__insightsFullTap && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__insightsFullTap); } catch (_) {}
    }
    try { delete slotEl.__insightsFullTap; } catch (_) { slotEl.__insightsFullTap = null; }
  }

  function _wireFullPanelTap(slotEl) {
    _clearFullPanelTap(slotEl);
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var handler = function (event) {
      var target = event && event.target;
      // Interactive controls own their taps (⋯ menu trigger, buttons,
      // links, the demo badge) — only card-background taps open the full
      // version in the right panel.
      var interactive = target && target.closest
        ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]')
        : null;
      if (interactive) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      _openInsightsFullPanel();
    };
    slotEl.__insightsFullTap = handler;
    slotEl.addEventListener('click', handler);
  }

  // ── Demo / API-key strategy (mirrors ForecastWidget) ───────────────
  // The advisory synthesis is only trustworthy with live weather. When the
  // provider key is missing, the card badge reads "Demo data" and tapping
  // it jumps straight to the API-key configuration (right panel).
  function mountInsightsWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // Compute advisories from the trip window data (severity profile
    // drives the valuation badge + summary counts).
    var wData = fetchWeatherData(draft);
    var advisories = deriveAdvisories(draft, wData);

    // Trip-window badge (user request): “Aug 23 – Aug 25” from the draft's
    // start + duration — the exact range the advisories + score cover.
    // Canonical label from the AT seam; local fallback for standalone.
    try {
      var rangeEl = slotEl.querySelector('#ov-insight-range');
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

    // Trip-insight valuation badge (user request): the header chip shows
    // the 5-level valuation of the trip window (excellent / good / ok /
    // careful / avoid) derived from the severity profile of the derived
    // advisories — green→red color grading matches the severity counts.
    var badgeEl = slotEl.querySelector('#ov-insight-badge');
    if (badgeEl && badgeEl.style) {
      var valKey = tripInsightValuation(advisories);
      var valStyle = VALUATION_STYLE[valKey] || VALUATION_STYLE.excellent;
      badgeEl.textContent = valuationLabel(valKey);
      badgeEl.style.background = valStyle.bg;
      badgeEl.style.color = valStyle.fg;
      badgeEl.style.border = '1px solid ' + valStyle.border;
      // Tooltip (user request): the badge is just a word ('OK'), so the
      // title explains what the valuation means — the trip-window
      // conditions vs the advisory severity profile.
      badgeEl.title = valuationLabel(valKey) + ' \u2014 ' + _t('widget.insights.valuation.tooltip', 'Conditions rating for this trip window');
    }

    if (!advisories || !advisories.length) {
      var widgetRoot = slotEl.querySelector('.widget');
      if (widgetRoot && widgetRoot.style) widgetRoot.style.display = 'none';
      return;
    }

    // Classify severity — prefer the canonical severity tag, fall back to
    // the icon classifier (advisorySeverity) for legacy payloads. The low
    // (green) count is shown too (user request: “include how many greens”).
    var highCount = 0;
    var medCount = 0;
    var lowCount = 0;
    for (var i = 0; i < advisories.length; i++) {
      var sevI = advisories[i].severity || advisorySeverity(advisories[i].icon);
      if (sevI === 'high') highCount++;
      else if (sevI === 'med') medCount++;
      else lowCount++;
    }

    setBind(slotEl, 'ov-insight-high', highCount + ' HIGH');
    setBind(slotEl, 'ov-insight-med', medCount + ' MED');
    setBind(slotEl, 'ov-insight-low', lowCount + ' LOW');
    setBind(slotEl, 'ov-insight-sub', advisories.length + ' advisories found for your trip window');

    // Populate advice list. All advisories render (no silent cap); when
    // the list grows long the container becomes a scroll region (max-height
    // + overflow-y: auto) so the card stays compact and every advisory
    // stays reachable (user request: scrollview for long hazard lists).
    var list = slotEl.querySelector('#ov-advice-list');
    if (list && typeof list.innerHTML !== 'undefined') {
      var html = '';
      var maxItems = advisories.length;
      for (var j = 0; j < maxItems; j++) {
        var a = advisories[j];
        var sev = a.severity || advisorySeverity(a.icon);
        var isOpp = a.isOpportunity;
        var cls = isOpp ? 'opportunity' : (sev === 'high' ? 'critical' : (sev === 'low' ? 'advisory-low' : 'advisory'));
        var iconColor = isOpp ? '#10b981' : (sev === 'high' ? '#ef4444' : (sev === 'low' ? '#10b981' : '#f59e0b'));
        var badgeHtml = a.badge ? '<span class="ov-opp-badge' + (a.isTacticalShift ? ' tactical' : '') + '">' + a.badge + '</span> ' : '';
        // Best-window label (TripOpportunityEngine window scan): "🕗 08:30 – 11:00"
        // shown next to the badge so the card names WHEN to go, not just that
        // conditions are good. Generated from slot timestamps — never user input.
        if (a.windowLabel) badgeHtml += '<span class="ov-opp-window">\uD83D\uDD57 ' + a.windowLabel + '</span> ';
        html += '<div class="ov-advice-item ' + cls + '">' +
          '<div class="ai" aria-hidden="true" style="color:' + iconColor + ';">' + (a.icon || '⚠️') + '</div>' +
          '<div>' +
            '<div class="at">' + badgeHtml + (a.title || '') + '</div>' +
            '<div class="as">' + (a.sub || '') + '</div>' +
          '</div>' +
        '</div>';
      }
      list.innerHTML = html;
      // Long list → scroll container (user request). A max-height scroll
      // region keeps the span-1 card compact while keeping every advisory
      // reachable; it gets region semantics + a focusable tabindex so
      // keyboard users can scroll it (AGENTS.md §5.2).
      if (advisories.length > 5) {
        try {
          list.className = (list.className ? list.className + ' ' : '') + 'ov-advice-list--scroll';
          list.setAttribute('role', 'region');
          list.setAttribute('tabindex', '0');
          list.setAttribute('aria-label', _t('widget.insights.scrollAria',
            'Scrollable list of {n} advisories', { n: advisories.length }));
        } catch (_) { /* best-effort — the class alone already scrolls */ }
      }
    }

    // Review CTA: shown only when high-severity advisories exist. Routes
    // to the shared hazard-review dialog (atReviewHazards on the AT
    // bridge) — the same warnings list + confirm-forecast dialog the hero
    // footer CTA opens — so the review flow lives where the warnings are
    // listed. Stop propagation so the tap doesn't also open the full panel.
    var reviewRow = slotEl.querySelector('#ov-review-row');
    var reviewBtn = slotEl.querySelector('#ov-review-hazards-btn');
    var reviewHandler = null;
    if (reviewRow && reviewBtn) {
      if (highCount > 0) {
        reviewRow.hidden = false;
        reviewHandler = function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
            try { window.atReviewHazards(); } catch (_) {}
          } else if (typeof window !== 'undefined' && typeof window.globalReviewHazards === 'function') {
            try { window.globalReviewHazards(); } catch (_) {}
          }
        };
        reviewBtn.onclick = reviewHandler;
        if (typeof reviewBtn.addEventListener === 'function') {
          reviewBtn.addEventListener('click', reviewHandler);
        }
      } else {
        reviewRow.hidden = true;
      }
    }
    // Keep the handler reachable for re-mounts and tests (the slot-level
    // contract mirrors __insightsFullTap).
    if (slotEl.__insightsReviewHandler && reviewHandler === null && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__insightsReviewHandler); } catch (_) {}
    }
    slotEl.__insightsReviewHandler = reviewHandler;

    // Card tap → full version in the right inspector (user request),
    // wired on every mount so re-renders keep the tap working.
    _wireFullPanelTap(slotEl);
  }

  function unmountInsightsWidget(slotEl) {
    _clearFullPanelTap(slotEl);
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountInsightsWidget = mountInsightsWidget;
    window.unmountInsightsWidget = unmountInsightsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Insights', {
        mount: mountInsightsWidget,
        unmount: unmountInsightsWidget
      });
    }
    // Shared advisory seam (user request): the AT Briefing "Quick Risks"
    // card must show the SAME advisories as this widget — expose the
    // canonical derivation + weather fetch so other surfaces consume the
    // exact same source instead of duplicating heuristics.
    window.InsightsWidgetAdvisories = {
      derive: deriveAdvisories,
      fetch: fetchWeatherData,
      valuation: tripInsightValuation
    };
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountInsightsWidget, unmountInsightsWidget };
