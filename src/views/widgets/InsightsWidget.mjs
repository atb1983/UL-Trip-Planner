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

// D18 (audit PR-SEP-11): the pitch scorers moved to insightsPitchScoring.mjs,
// shared with InsightsFullWidget. They existed in both files verbatim, so a
// one-sided edit to a threshold or a fallback would have shown two different
// scores for one pitch — each surface internally correct, the two disagreeing,
// and nothing to catch it.
import { isPluginEnabled } from '/js/plugin-enabled.mjs';
// The ONE owner of "does this trip bring a pet" (draft flags, the companion
// roster, the last mission result). The processionary advisory below is gated on
// it, and a second copy of that rule would let the warning and the gear pack
// disagree about whether a dog is on the trip at all.
import { _hasCompanionPet } from '/js/widgets/GearPackCore.mjs';
import {
  _pwSunsetMin,
  _pwMinutesOfDay,
  _pwNearestHourly,
  _pitchWorstNight,
  _pitchScoreFor,
  _pitchDrivers,
} from '/js/widgets/insightsPitchScoring.mjs';

  /** Does this trip bring a pet? Resolved through GearPackCore's `_hasCompanionPet`
   *  (draft flags, the companion roster, the last mission result) so the warning
   *  and the gear pack can never disagree. Guarded because a host that strips
   *  module imports (the widget suites) simply has no answer to the question. */
  function _tripBringsPet(draft) {
    try {
      return typeof _hasCompanionPet === 'function' && _hasCompanionPet(draft) === true;
    } catch (_) { return false; }
  }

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
        // The counts read the STATUS TOKENS, not their day literals (user
        // request 2026-12-11: "in night mode … tone down … yellows"): an
        // inline hex cannot follow a night flip, so the compact preview kept
        // its day amber and emerald while the card beside it muted.
        '<span data-bind="ov-insight-high" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--critical,#ef4444);">--</span>' +
        '<span style="color:var(--text-tertiary,#64748b);">·</span>' +
        '<span data-bind="ov-insight-med" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-warning,#f59e0b);">--</span>' +
        '<span style="color:var(--text-tertiary,#64748b);">·</span>' +
        '<span data-bind="ov-insight-low" style="font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-success,#10b981);">--</span>' +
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
          '<div class="ov-insight-sub" id="ov-insight-sub" data-bind="ov-insight-sub">' + _t('widget.insights.loading', 'Loading advisories…') + '</div>' +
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
          '<span aria-hidden="true">' + ((window.UL_ICONS || {}).svgFlag || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 3v18"></path><path d="M5 4h11l-2 4 2 4H5"></path></svg>') + '</span> Review serious hazards' +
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
      var dsKey = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft');
      var raw = window.localStorage && window.localStorage.getItem(dsKey);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function fetchWeatherData(draft) {
    try {
      // Weather-plugin gate (user request): the widget must not surface
      // weather-derived advisories when the weather plugin is disabled —
      // forecast/demo data is plugin-owned.
      if (!isPluginEnabled('weather')) return null;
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
            var dRaw = window.localStorage.getItem((typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
        ? window.tdDraftKey()
        : (window.__tdDesignerDraftKey || window.AT_DRAFT_KEY || 'td_shell_designer_draft'));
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
      if (isPluginEnabled('celestial') && typeof window !== 'undefined' && window.atComputeLunarPhase) {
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
  // Returns { score, wind, rain, temp } of the WORST camp-hour night across
  // the windowed forecast days, or null when nothing can be scored.
  // Localized list of the penalty factors that fired (for the advisory sub).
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

  // The time an out-of-window advisory fires AT. "Later today" with no clock
  // time was the report this replaces: a stack of cards reading "Later today:
  // Heavy rain up to 86%" told the user nothing about WHEN to worry, only that
  // they should. The label comes from the hazards owner itself
  // (WeatherHazards.hazardTimeLabel, e.g. "Wed 18:00" — day AND clock, which
  // "later today" also got wrong on a multi-day trip), because a second time
  // formatter here would drift from it. Returns '' when nothing trustworthy is
  // resolvable: a wrong time is worse than none, and the caller then uses the
  // time-less copy rather than inventing one.
  function _outWindowTimeLabel(hEntry, hs, ms, wh) {
    if (wh && typeof wh.hazardTimeLabel === 'function' && typeof ms === 'number' && isFinite(ms) && ms > 0) {
      try { var lbl = wh.hazardTimeLabel({ whenMs: ms }) || ''; if (lbl) return lbl; } catch (_) {}
    }
    var raw = '';
    try {
      raw = String((hEntry && (hEntry.time || hEntry.label)) || (hs && (hs.time || hs.label)) || '');
    } catch (_) { raw = ''; }
    var m = /(\d{1,2})\s*[:h]/.exec(raw);
    return m ? (m[1].length === 1 ? '0' : '') + m[1] + ':00' : '';
  }

  /** The steady-vs-peak sentence, or '' when there is nothing to clarify.
   *
   *  `peak` is the wind window's worst slot (what the advisory title names),
   *  `steady` the reading the window starts at. Only a MEANINGFUL gap (4 km/h+)
   *  earns a sentence: repeating two near-identical numbers is noise, and a row
   *  that says "stead 19" under "19 km/h" would be worse than saying nothing. */
  function _windSteadyNote(peak, steady) {
    var p = Number(peak);
    var s = Number(steady);
    if (!isFinite(p) || !isFinite(s)) return '';
    if (s <= 0 || p - s < 4) return '';
    return ' ' + _t('widget.insights.adv.windSteadyNote', 'Steady wind is {m} km/h.', { m: Math.round(s) });
  }

  /** The provider's feels-like on a SLOT, rounded, or null.
   *
   *  Providers state it as a number or a string ("-8°C"); both spellings end
   *  up as one number so a title can pair the reading with its air
   *  temperature. `parseFeel` is the app's canonical parser when it is loaded;
   *  the local list is the same set of spellings for sandboxes that are not. */
  function _wxProviderFeelC(slot) {
    if (!slot || typeof slot !== 'object') return null;
    var cands = [slot.feel, slot.feelsC, slot.feelsLike, slot.feels_like, slot.apparentTemperature, slot.apparentTemp];
    if (slot.main && slot.main.feels_like != null) cands.push(slot.main.feels_like);
    // A slot that states NO feel must answer null, not its air temperature:
    // `parseFeel(feel, fallback)` returns the fallback when feel is absent, and
    // that fallback (the air reading) would then be printed as a feels-like.
    var stated = false;
    for (var s = 0; s < cands.length; s++) {
      if (cands[s] != null && cands[s] !== '') { stated = true; break; }
    }
    if (!stated) return null;
    var f = null;
    if (typeof window !== 'undefined' && typeof window.parseFeel === 'function') {
      try { f = window.parseFeel(slot.feel, null); } catch (_) { f = null; }
    }
    if (typeof f !== 'number' || !isFinite(f)) {
      f = null;
      for (var i = 0; i < cands.length && (typeof f !== 'number' || !isFinite(f)); i++) {
        var v = cands[i];
        if (typeof v === 'number' && isFinite(v)) f = v;
        else if (typeof v === 'string') {
          var m = v.match(/-?\d+(?:[.,]\d+)?/);
          if (m) { var n = parseFloat(m[0].replace(',', '.')); if (isFinite(n)) f = n; }
        }
      }
    }
    return (typeof f === 'number' && isFinite(f)) ? Math.round(f) : null;
  }

  /** The Trip Dialed Real Feel the weather pipeline attached to a slot
   *  (`effectiveC`, js/effective-temperature.mjs), rounded, or null. */
  function _wxEffectiveC(slot) {
    if (!slot || typeof slot !== 'object' || slot.effectiveC == null) return null;
    var v = Number(slot.effectiveC);
    return isFinite(v) ? Math.round(v) : null;
  }

  /** The cold-family title, stating BOTH readings the row is judged on.
   *
   *  User report: the hazards review read "Cold temperatures — feels like
   *  4°C" and there was no way to tell what the thermometer said, or whether
   *  4°C was the air or the real feel. The row now names the air temperature
   *  and then the feel, under the label that feel actually is: the Trip
   *  Dialer Real Feel when the payload carries the engine's `effectiveC`, the
   *  provider's "feels like" when it does not. A claim that a provider wind
   *  chill IS the app's real feel would be the same class of mistake as the
   *  number itself being wrong.
   *
   *  Degenerate pairs are not printed: with no distinct feel, or with a feel
   *  WARMER than the air low (the air is what made the row fire), the title
   *  states the air reading alone rather than advertising a warmer number
   *  under a warning. */
  function _coldTitleBoth(kind, airC, feelC, realC) {
    var air = (typeof airC === 'number' && isFinite(airC)) ? Math.round(airC) : null;
    var feel = (typeof feelC === 'number' && isFinite(feelC)) ? Math.round(feelC) : null;
    var real = (typeof realC === 'number' && isFinite(realC)) ? Math.round(realC) : null;
    var freezing = (kind === 'freezing');
    if (air != null && real != null && real < air) {
      return freezing
        ? _t('widget.insights.adv.freezingBothReal', 'Freezing conditions — {t}°C, real feel {n}°C', { t: air, n: real })
        : _t('widget.insights.adv.coldBothReal', 'Cold temperatures — {t}°C, real feel {n}°C', { t: air, n: real });
    }
    if (air != null && feel != null && feel < air) {
      return freezing
        ? _t('widget.insights.adv.freezingBoth', 'Freezing conditions — {t}°C, feels like {n}°C', { t: air, n: feel })
        : _t('widget.insights.adv.coldBoth', 'Cold temperatures — {t}°C, feels like {n}°C', { t: air, n: feel });
    }
    if (air != null) {
      return freezing
        ? _t('widget.insights.adv.freezingAir', 'Freezing conditions — {t}°C', { t: air })
        : _t('widget.insights.adv.coldAir', 'Cold temperatures — {t}°C', { t: air });
    }
    // No air reading at all: the feel-only copy still says exactly what it knows.
    return freezing
      ? _t('widget.insights.adv.freezing', 'Freezing conditions — feels like {n}°C', { n: feel })
      : _t('widget.insights.adv.cold', 'Cold temperatures — feels like {n}°C', { n: feel });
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
      // The START-of-window reading, kept before `wind` is folded up to the
      // window's worst slot below. A peak must never read as a constant (user
      // report: the card states "Wind 8 km/h · Gusts 19 km/h" while this list
      // says "Breezy 19 km/h" — "we think that the wind is 19 km/h all the
      // time"). `_windSteadyNote` says so in its own sentence.
      var windNow = wind;
      var temp = cur.temp != null ? Math.round(cur.temp) : null;
      var feel = window.parseFeel ? window.parseFeel(cur.feel, temp) : temp;
      // The PROVIDER's feels-like, kept before the fold below (which uses the
      // same variable as a hazard TRIGGER). A title may only print a number as
      // "feels like" when it came from the provider, or as "real feel" when it
      // came from the engine, so the two roles stop sharing one variable.
      var feelProvider = (cur.feel == null || cur.feel === '') ? null : feel;
      var tempMin = cur.tempMin != null ? Math.round(cur.tempMin) : null;
      var tempMax = cur.tempMax != null ? Math.round(cur.tempMax) : temp;
      var rain = cur.rain != null ? parseInt(cur.rain, 10) : 0;
      // Precipitation AMOUNT (mm per 3h block) + visibility (metres), the two
      // readings a probability cannot express. 0 / null until a slot in the
      // trip window states one, so an unmeasured payload raises no amount or
      // fog advisory.
      var precipMm = (typeof cur.precipMm === 'number' && isFinite(cur.precipMm)) ? cur.precipMm : 0;
      var snowMm = (typeof cur.snowMm === 'number' && isFinite(cur.snowMm)) ? cur.snowMm : 0;
      var visibility = (typeof cur.visibility === 'number' && isFinite(cur.visibility)) ? cur.visibility : null;
      var humidity = cur.humidity != null ? parseInt(cur.humidity, 10) : null;
      var uvi = cur.uvi != null ? parseFloat(cur.uvi) : null;

      // Sustained vs gust: an aggregate payload's `current.wind` is the WORST
      // of wind and gust (the hazard the score charges for), not a speed that
      // blew all window — so quoting it as "Breezy 21 km/h" beside a header
      // reading Wind 8 / Gusts 18 claimed a constant wind that never happened
      // (user report). The two numbers are recovered from the in-window slots
      // here so the advisory can name which is which.
      var windAtStart = null, gustAtStart = null, gustPeak = null;
      // WHEN the window's worst rain lands (ms). The rain advisory quotes it so
      // "High rain probability 84%" can never appear without saying when
      // (user request 2026-11) — the hazards-review dialog reads it as `time`.
      // Stays null when no slot time is resolvable: a wrong time is worse than
      // none, and the dialog then simply omits the chip.
      var rainPeakMs = null;
      // WHEN the window's peak wind/gust lands (ms), so wind advisories can
      // show a "when" badge in review/confirm surfaces.
      var windPeakMs = null;
      // WHEN the window's coldest and hottest readings land (ms). Same rule as
      // rain and wind: a temperature advisory names a condition, and the review
      // dialog's rows answer "what" AND "when" (user request 2026-11-23: the
      // cold row needs the same 🕐 date/time badge the other rows carry). Null
      // when no slot time resolves — a wrong moment is worse than none, and the
      // dialog then simply omits the chip.
      var coldPeakMs = null;
      var heatPeakMs = null;
      // The feel readings belonging to the SAME moment as `tempMin`: the
      // provider's feels-like and the app's own Real Feel. Captured beside the
      // minimum so a title pairs two numbers from one reading instead of the
      // window's low next to the current hour's feel.
      var coldFeelPeakC = null;
      var coldRealFeelC = null;
      // The coldest Trip Dialed Real Feel across the trip window's own slots —
      // the SAME minimum the Conditions banner and Trip rules quote. Keeping it
      // scope-wide (not tied to whichever hour happens to own the air low)
      // stops the hazard row from naming a third Real Feel value for one trip.
      var scopeMinEffectiveC = null;
      var _noteScopeEffective = function (slot) {
        var e = _wxEffectiveC(slot);
        if (e != null && (scopeMinEffectiveC == null || e < scopeMinEffectiveC)) scopeMinEffectiveC = e;
      };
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
        // When the day states hourly rows inside the trip window, the hourly
        // loop below reads the window's own cold moment. Folding the whole-day
        // actualLow / cold here paired an out-of-window low with the cold
        // slot's Real Feel (and let a dawn low outside a 2h walk stand in for
        // the trip). Day rows are the fallback only when no in-window hour
        // exists.
        var _hasInWinHourly = false;
        if (_whI && _tWinI && Array.isArray(d.hourly)) {
          for (var _hiWin = 0; _hiWin < d.hourly.length; _hiWin++) {
            var _hwEntry = d.hourly[_hiWin];
            var _hwMs = (_whI && typeof _whI.resolveSlotWhen === 'function')
              ? _whI.resolveSlotWhen(_hwEntry, dKey) : null;
            if (_hwMs != null && _whI.relationForTime(_hwMs, _tWinI) === 'in') {
              _hasInWinHourly = true;
              break;
            }
          }
        }
        if (coldInWin && !_hasInWinHourly) {
          if (typeof d.actualLow === 'number' && (tempMin === null || d.actualLow < tempMin)) {
            tempMin = Math.round(d.actualLow);
            coldPeakMs = (d.cold && _whI && typeof _whI.resolveSlotWhen === 'function')
              ? _whI.resolveSlotWhen(d.cold, dKey) : null;
            // Pair the Real Feel only when the cold slot states the same air
            // reading; otherwise the row would quote two different moments.
            var _coldSameAir = (d.cold && typeof d.cold.temp === 'number'
              && Math.round(d.cold.temp) === tempMin);
            coldFeelPeakC = _coldSameAir ? _wxProviderFeelC(d.cold) : null;
            coldRealFeelC = _coldSameAir ? _wxEffectiveC(d.cold) : null;
            if (_coldSameAir) _noteScopeEffective(d.cold);
          }
          if (d.cold && typeof d.cold.temp === 'number' && (tempMin === null || d.cold.temp < tempMin)) {
            tempMin = Math.round(d.cold.temp);
            coldPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function')
              ? _whI.resolveSlotWhen(d.cold, dKey) : null;
            coldFeelPeakC = _wxProviderFeelC(d.cold);
            coldRealFeelC = _wxEffectiveC(d.cold);
            _noteScopeEffective(d.cold);
          }
        }
        if (peakInWin) {
          if (typeof d.actualHigh === 'number' && (tempMax === null || d.actualHigh > tempMax)) {
            tempMax = Math.round(d.actualHigh);
            heatPeakMs = (d.peak && _whI && typeof _whI.resolveSlotWhen === 'function')
              ? _whI.resolveSlotWhen(d.peak, dKey) : null;
          }
          if (d.peak) {
            if (typeof d.peak.temp === 'number' && (tempMax === null || d.peak.temp > tempMax)) {
              tempMax = Math.round(d.peak.temp);
              heatPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function')
                ? _whI.resolveSlotWhen(d.peak, dKey) : null;
            }
            if (typeof d.peak.wind === 'number' && d.peak.wind > wind) {
              wind = parseInt(d.peak.wind, 10);
              windPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.peak, dKey) : null;
            }
            if (typeof d.peak.gust === 'number' && isFinite(d.peak.gust) && (gustPeak === null || d.peak.gust > gustPeak)) {
              gustPeak = d.peak.gust;
              if (windPeakMs == null && _whI && typeof _whI.resolveSlotWhen === 'function') windPeakMs = _whI.resolveSlotWhen(d.peak, dKey);
            }
            if (typeof d.peak.rain === 'number' && d.peak.rain > rain) {
              rain = parseInt(d.peak.rain, 10);
              rainPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.peak, dKey) : null;
            } else if (rainPeakMs == null && rain > 0 && typeof d.peak.rain === 'number' && Math.round(d.peak.rain) === rain) {
              // An EQUAL reading carries the clock the current block cannot
              // (same rule as the cold row): adopt it rather than leave
              // "High rain probability 75%" without its moment.
              rainPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.peak, dKey) : null;
            }
            if (typeof d.peak.precipMm === 'number' && d.peak.precipMm > precipMm) precipMm = d.peak.precipMm;
            if (typeof d.peak.snowMm === 'number' && d.peak.snowMm > snowMm) snowMm = d.peak.snowMm;
            if (typeof d.peak.visibility === 'number' && isFinite(d.peak.visibility) && (visibility == null || d.peak.visibility < visibility)) visibility = d.peak.visibility;
            if (typeof d.peak.uvi === 'number' && (uvi === null || d.peak.uvi > uvi)) uvi = parseFloat(d.peak.uvi);
          }
        }
        if (d.start) {
          if (windAtStart === null && typeof d.start.wind === 'number' && isFinite(d.start.wind)) windAtStart = d.start.wind;
          if (gustAtStart === null && typeof d.start.gust === 'number' && isFinite(d.start.gust)) gustAtStart = d.start.gust;
          if (typeof d.start.wind === 'number' && d.start.wind > wind) {
            wind = parseInt(d.start.wind, 10);
            windPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.start, dKey) : null;
          }
          if (typeof d.start.rain === 'number' && d.start.rain > rain) {
            rain = parseInt(d.start.rain, 10);
            rainPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.start, dKey) : null;
          } else if (rainPeakMs == null && rain > 0 && typeof d.start.rain === 'number' && Math.round(d.start.rain) === rain) {
            rainPeakMs = (_whI && typeof _whI.resolveSlotWhen === 'function') ? _whI.resolveSlotWhen(d.start, dKey) : null;
          }
          if (typeof d.start.uvi === 'number' && (uvi === null || d.start.uvi > uvi)) uvi = parseFloat(d.start.uvi);
        }
        // Out-of-window hazards collapse to ONE card per kind per day, naming
        // the WORST out-of-window hour and its clock time. They used to push one
        // per hourly slot: nine cards reading "Later today: Heavy rain up to
        // 86%", "…77%", "…61%" — and the title dedupe further down could not
        // help, because it keys on the title and the title carried the varying
        // number. Same shape as the Quick-risks owner
        // (js/views/trip-designer/environment.mjs), which has always reduced
        // its out-of-window hours this way.
        var oRainPeak = 0, oRainH = '', oWindPeak = 0, oWindH = '';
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
              // Out-of-window extremes: keep the peak, remember WHEN it peaks.
              var oWind = typeof hs.wind === 'number' ? hs.wind : 0;
              var oRain = typeof hs.rain === 'number' ? hs.rain : 0;
              if (oWind >= 40 && oWind > oWindPeak) { oWindPeak = oWind; oWindH = _outWindowTimeLabel(hEntry, hs, hMs, _whI); }
              if (oRain >= 60 && oRain > oRainPeak) { oRainPeak = oRain; oRainH = _outWindowTimeLabel(hEntry, hs, hMs, _whI); }
              continue;
            }
            if (windAtStart === null && typeof hs.wind === 'number' && isFinite(hs.wind)) windAtStart = hs.wind;
            if (gustAtStart === null && typeof hs.gust === 'number' && isFinite(hs.gust)) gustAtStart = hs.gust;
            if (typeof hs.gust === 'number' && isFinite(hs.gust) && (gustPeak === null || hs.gust > gustPeak)) {
              gustPeak = hs.gust;
              if (windPeakMs == null && typeof hMs === 'number' && isFinite(hMs)) windPeakMs = hMs;
            }
            if (typeof hs.wind === 'number' && hs.wind > wind) {
              wind = parseInt(hs.wind, 10);
              windPeakMs = (typeof hMs === 'number' && isFinite(hMs)) ? hMs : windPeakMs;
            }
            if (typeof hs.rain === 'number' && hs.rain > rain) {
              rain = parseInt(hs.rain, 10);
              rainPeakMs = (typeof hMs === 'number' && isFinite(hMs)) ? hMs : rainPeakMs;
            } else if (rainPeakMs == null && rain > 0 && typeof hs.rain === 'number'
                && Math.round(hs.rain) === rain && typeof hMs === 'number' && isFinite(hMs)) {
              // An hour that MATCHES the current reading is the same condition
              // with a clock the current block lacks — adopt it so the rain
              // advisory can state its date/time instead of dropping the chip.
              rainPeakMs = hMs;
            }
            if (typeof hs.precipMm === 'number' && hs.precipMm > precipMm) precipMm = hs.precipMm;
            if (typeof hs.snowMm === 'number' && hs.snowMm > snowMm) snowMm = hs.snowMm;
            if (typeof hs.visibility === 'number' && isFinite(hs.visibility) && (visibility == null || hs.visibility < visibility)) visibility = hs.visibility;
            if (typeof hs.uvi === 'number' && (uvi === null || hs.uvi > uvi)) uvi = parseFloat(hs.uvi);
            if (typeof hs.temp === 'number') {
              _noteScopeEffective(hs);
              var hTempR = Math.round(hs.temp);
              var hHasMs = (typeof hMs === 'number' && isFinite(hMs));
              if (tempMin === null || hs.temp < tempMin) {
                tempMin = hTempR;
                if (hHasMs) coldPeakMs = hMs;
                coldFeelPeakC = _wxProviderFeelC(hs);
                coldRealFeelC = _wxEffectiveC(hs);
              } else if (hHasMs && coldPeakMs == null && hTempR === tempMin) {
                // An EQUAL-TO-THE-MINIMUM hour is the same reading with a clock
                // time the day-level aggregate could not resolve (`d.cold` /
                // `d.actualLow` name a value, not an hour). Adopt the hour
                // rather than leave a known condition without its moment.
                coldPeakMs = hMs;
                coldFeelPeakC = _wxProviderFeelC(hs);
                coldRealFeelC = _wxEffectiveC(hs);
              }
              if (tempMax === null || hs.temp > tempMax) {
                tempMax = hTempR;
                if (hHasMs) heatPeakMs = hMs;
              } else if (hHasMs && heatPeakMs == null && hTempR === tempMax) {
                heatPeakMs = hMs;
              }
            }
          }
        }
        // One card per kind per day, at the peak hour, titled by THAT time. The
        // old leading "Later today" is gone: it claimed a day it cannot know
        // (a day-3 peak is not "later today") and it carried no clock. With no
        // resolvable time the title drops the time rather than printing one.
        if (oWindPeak >= 40) {
          outWinAdvisories.push({
            icon: '🚩',
            title: oWindH
              ? _t('widget.insights.adv.laterGustsAt', 'High gusts to {n} km/h at {t}', { n: Math.round(oWindPeak), t: oWindH })
              : _t('widget.insights.adv.laterGusts', 'High gusts to {n} km/h', { n: Math.round(oWindPeak) }),
            sub: _t('widget.insights.adv.laterGustsSub', 'Peak wind after your trip window.'),
            outsideTrip: true, severity: 'med'
          });
        }
        if (oRainPeak >= 60) {
          outWinAdvisories.push({
            icon: '🌧️',
            title: oRainH
              ? _t('widget.insights.adv.laterRainAt', 'Heavy rain up to {n}% at {t}', { n: Math.round(oRainPeak), t: oRainH })
              : _t('widget.insights.adv.laterRain', 'Heavy rain up to {n}%', { n: Math.round(oRainPeak) }),
            sub: _t('widget.insights.adv.laterRainSub', 'Rain peaks after your trip window.'),
            outsideTrip: true, severity: 'med'
          });
        }
      }
      // TRIGGER ONLY: when the air low is colder than the stated feel, that is
      // the reading the advisory has to answer for. `feelProvider` (and the
      // per-reading pair captured above) stay honest for the title, so the row
      // never calls the air temperature a feel.
      if (tempMin != null && (feel == null || tempMin < feel)) feel = tempMin;

      // Wind advisories
      if (wind >= 40) {
        advisories.push({ icon: '🚩', title: _t('widget.insights.adv.gale', 'Gale-force winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.galeSub', 'Expect stability issues. Avoid exposed ridges and secure all gear.') + _windSteadyNote(wind, windNow), whenMs: windPeakMs });
      } else if (wind >= 25) {
        advisories.push({ icon: '🌬️', title: _t('widget.insights.adv.strongWinds', 'Strong winds {n} km/h', { n: wind }), sub: _t('widget.insights.adv.strongWindsSub', 'Wind-blocking layers recommended. Secure tent with extra stakes.') + _windSteadyNote(wind, windNow), whenMs: windPeakMs });
      } else if (wind >= 15) {
        // `wind` is the PEAK the window reaches, so a 6 km/h afternoon with 15
        // km/h gusts read "Breezy 15 km/h" right beside a card stating Wind 6
        // km/h (user report: "the real conditions are Wind 6 km/ Gusts 15 km/h").
        // The rung still fires on the peak — that is the number a wind shell
        // answers — but the title names the sustained reading and the gust
        // separately, and NEVER calls the peak a gust (user report: a plain
        // "Breezy 21 km/h" reads as 21 km/h all day). With no gust in the
        // payload the plain title keeps its "Steady wind is …" note.
        var breezyPeak = Math.round(wind);
        var breezySteady = (windAtStart != null && isFinite(Number(windAtStart)))
          ? Math.round(Number(windAtStart))
          : ((typeof windNow === 'number' && isFinite(windNow)) ? Math.round(windNow) : breezyPeak);
        var breezyGust = (gustPeak != null && isFinite(Number(gustPeak)))
          ? Math.round(Number(gustPeak))
          : ((gustAtStart != null && isFinite(Number(gustAtStart))) ? Math.round(Number(gustAtStart)) : null);
        // A pair is only worth stating when the gust is the bigger number: two
        // near-identical readings are noise, and a gust BELOW the steady wind
        // is a data quirk, not something to print.
        var breezyPair = (breezyGust != null && breezyGust > breezySteady + 2);
        advisories.push({
          icon: '🍃',
          title: breezyPair
            ? _t('widget.insights.adv.breezyGusts', 'Breezy \u2014 {n} km/h wind, gusts to {g} km/h', { n: breezySteady, g: breezyGust })
            : _t('widget.insights.adv.breezy', 'Breezy {n} km/h', { n: breezyPeak }),
          sub: _t('widget.insights.adv.breezySub', 'Mild wind. Comfortable for hiking but bring a wind shell.') + (breezyPair ? '' : _windSteadyNote(breezyPeak, breezySteady)),
          whenMs: windPeakMs
        });
      }

      // Cold temperature advisories
      var coldFeelC = (coldFeelPeakC != null) ? coldFeelPeakC : feelProvider;
      var coldTitleRealC = (scopeMinEffectiveC != null) ? scopeMinEffectiveC : coldRealFeelC;
      if (feel != null && feel <= 0) {
        advisories.push({ icon: '🧊', title: _coldTitleBoth('freezing', tempMin, coldFeelC, coldTitleRealC), sub: _t('widget.insights.adv.freezingSub', 'Risk of rapid energy loss and hypothermia. Pack insulated layers + warm hat.'), whenMs: coldPeakMs });
      } else if (feel != null && feel <= 5) {
        advisories.push({ icon: '❄️', title: _coldTitleBoth('cold', tempMin, coldFeelC, coldTitleRealC), sub: _t('widget.insights.adv.coldSub', 'Pack insulated jacket + warm hat. Temps dropping to {low} at night.', { low: tempMin != null ? tempMin + '°C' : _t('widget.insights.adv.coldLow', 'low') }), whenMs: coldPeakMs });
      } else if (tempMin != null && tempMin <= 2) {
        advisories.push({ icon: '❄️', title: _t('widget.insights.adv.nearFreezing', 'Near-freezing overnight — low of {n}°C', { n: tempMin }), sub: _t('widget.insights.adv.nearFreezingSub', 'Insulated jacket + warm sleep system recommended for camp.'), whenMs: coldPeakMs });
      }

      // Heat advisories
      if (tempMax != null && tempMax >= 35) {
        advisories.push({ icon: '🌡️', title: _t('widget.insights.adv.extremeHeat', 'Extreme heat {n}°C', { n: tempMax }), sub: _t('widget.insights.adv.extremeHeatSub', 'High risk of exhaustion. Pack 3L+ water, avoid midday exertion, seek shade.'), whenMs: heatPeakMs });
      } else if (tempMax != null && tempMax >= 30) {
        advisories.push({ icon: '☀️', title: _t('widget.insights.adv.highTemps', 'High temperatures {n}°C', { n: tempMax }), sub: _t('widget.insights.adv.highTempsSub', 'Stay hydrated, use sun protection, plan activity for cooler hours.'), whenMs: heatPeakMs });
      }

      // Rain advisories — probability first, then AMOUNT. They answer
      // different questions, so each fires on its own evidence: a 20% chance
      // of 12 mm/3h is a soaking ("Heavy rain — 12 mm per 3h") that the
      // probability rows never mention, and 90% of 0.3 mm is a drizzle the
      // amount rows stay quiet about.
      if (rain >= 60) {
        advisories.push({ icon: '🌧️', title: _t('widget.insights.adv.highRain', 'High rain probability {n}%', { n: rain }), sub: _t('widget.insights.adv.highRainSub', 'Waterproof layers essential. Expect wet conditions and reduced visibility.'), whenMs: rainPeakMs });
      } else if (rain >= 30) {
        advisories.push({ icon: '🌧️', title: _t('widget.insights.adv.moderateRain', 'Moderate rain chance {n}%', { n: rain }), sub: _t('widget.insights.adv.moderateRainSub', 'Pack waterproof shell. Check for updates before departure.'), whenMs: rainPeakMs });
      }
      if (precipMm >= 5) {
        advisories.push({ icon: '🌧️', title: _t('widget.insights.adv.heavyRain', 'Heavy rain — up to {n} mm per 3h', { n: Math.round(precipMm * 10) / 10 }), sub: _t('widget.insights.adv.heavyRainSub', 'That is more water than a shower: waterproof shell, pack liner and a dry layer.') });
      }
      if (snowMm >= 2) {
        advisories.push({ icon: '🌨️', title: _t('widget.insights.adv.snow', 'Snow — up to {n} mm per 3h', { n: Math.round(snowMm * 10) / 10 }), sub: _t('widget.insights.adv.snowSub', 'Traction and a bail-out route: microspikes, gaiters and a snow line on the map.') });
      }
      if (visibility != null && visibility < 1000) {
        advisories.push({ icon: '🌫️', title: _t('widget.insights.adv.fog', 'Fog — visibility down to {n} m', { n: Math.round(visibility) }), sub: _t('widget.insights.adv.fogSub', 'Navigation slows sharply. Carry a map and compass and name a fallback route.') });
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

    // Starlink passes moved to the Trip Dialer suggestion feed (user request
    // 2026-11). A satellite pass is an opportunity, not a condition warning,
    // so it no longer competes with the trip's real advisories on this card.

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
    if (hasLive && isPluginEnabled('pitch')) {
      var _pitchIllum = (lunar && lunar.illumination != null) ? lunar.illumination : null;
      var _night = _pitchWorstNight(wData, _pitchIllum, wind, rain, temp);
      if (_night && _night.score < 55) {
        // The shared scorer takes this surface's translate function (D18): the
        // thresholds are shared, the words belong to whoever renders them.
        var _pitchParts = _pitchDrivers(_t, _night.wind, _night.rain, _night.temp, _pitchIllum);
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

    // Pine processionary caterpillar season, for a trip that BRINGS A DOG (user
    // request: "pine processionary caterpillar season should be added to the trip
    // insight as a warning. we have tick warnings so we need another for this kind
    // of issues when a pet companion is coming"). The pet gate is the whole point:
    // the tick row above applies to everyone, while this hazard is the dog's nose
    // in a caterpillar line under a pine — February to June in Spain and the
    // Mediterranean, months before anyone thinks of the trip as warm, which is why
    // it is season-gated rather than temperature-gated.
    if (month >= 0 && month <= 5 && _tripBringsPet(draft)) {
      advisories.push({
        icon: '🐛',
        title: _t('widget.insights.adv.caterpillar', 'Processionary caterpillars are out'),
        sub: _t('widget.insights.adv.caterpillarSub', 'Keep the dog out of pine lines and off the ground under the trees: the hairs blow in the wind and swell the muzzle in minutes. Rinse with water, do not rub, and get to a vet.'),
        severity: 'med'
      });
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
          isCelestialEnabled: isPluginEnabled('celestial')
        });
        if (Array.isArray(opps) && opps.length > 0) {
          for (var oi = 0; oi < opps.length; oi++) {
            var opp = opps[oi];
            // Balanced Light moved to the Trip Dialer suggestion feed (user
            // request 2026-11): it is a photography/lighting opportunity, not
            // a warning for the warning card. The engine still computes it so
            // the Trip Dialer can surface it as a suggestion.
            if (opp && opp.id === 'opp_overcast_diffuse') continue;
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
    // Trip-window partition (user report 2026-11): the FULL panel has always
    // separated advisories flagged `outsideTrip` — peaks before or after the
    // trip's own dates — from the trip's real risks; the compact card counted
    // and drew every advisory together, so ONE payload read "9 advisories
    // found for your trip window" here and "4 for your trip window · 5
    // outside" in the panel. The counts, the sub-line and the list now read
    // the same partition, so the two surfaces cannot disagree.
    var _part = partitionAdvisories(advisories);
    var inWinAdv = _part.inWin;
    var outWinAdv = _part.outWin;
    var highCount = _part.high;
    var medCount = _part.med;
    var lowCount = _part.low;

    setBind(slotEl, 'ov-insight-high', highCount + ' ' + _t('widget.insights.sev.high', 'HIGH'));
    setBind(slotEl, 'ov-insight-med', medCount + ' ' + _t('widget.insights.sev.med', 'MED'));
    setBind(slotEl, 'ov-insight-low', lowCount + ' ' + _t('widget.insights.sev.low', 'LOW'));
    // The sub-line states BOTH scopes whenever the list is split, so a count
    // can never disagree with the divider under it (the panel's contract).
    if (!inWinAdv.length) {
      setBind(slotEl, 'ov-insight-sub', _t('widget.insights.summary.noneInWindow', 'No advisories for your trip window.'));
    } else if (outWinAdv.length) {
      setBind(slotEl, 'ov-insight-sub', inWinAdv.length + ' '
        + _t('widget.insights.summary.inWindowCount', 'for your trip window') + ' \u00B7 '
        + outWinAdv.length + ' ' + _t('widget.insights.outside.unit', 'outside'));
    } else {
      setBind(slotEl, 'ov-insight-sub', _t('widget.insights.summary.found', '{n} advisories found for your trip window').replace('{n}', String(advisories.length)));
    }

    // Populate advice list. All advisories render (no silent cap); when
    // the list grows long the container becomes a scroll region (max-height
    // + overflow-y: auto) so the card stays compact and every advisory
    // stays reachable (user request: scrollview for long hazard lists).
    var list = slotEl.querySelector('#ov-advice-list');
    if (list && typeof list.innerHTML !== 'undefined') {
      var html = '';
      // In-window risks first, then the out-of-window context under the same
      // dashed divider the panel draws — never mixed into one risk list.
      var ordered = inWinAdv.concat(outWinAdv);
      var outsideHeadDone = false;
      var outsideHeadHtml = '<div style="margin-top:14px;padding-top:12px;border-top:1px dashed rgba(148,163,184,0.22);">' +
        '<div style="font-family:\'Sora\',sans-serif;font-size:10px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:rgba(148,163,184,0.95);margin-bottom:8px;">\u23F3 ' + _t('widget.insights.outside.title', 'Outside your trip window') + '</div>';
      var maxItems = ordered.length;
      for (var j = 0; j < maxItems; j++) {
        var a = ordered[j];
        var sev = a.severity || advisorySeverity(a.icon);
        var isOpp = a.isOpportunity;
        // An out-of-window row drops the red/amber risk wash for neutral grey:
        // the colour says "informational" before a word is read.
        var isOut = a.outsideTrip === true;
        if (isOut && !outsideHeadDone) { outsideHeadDone = true; html += outsideHeadHtml; }
        var cls = isOpp ? 'opportunity' : (sev === 'high' ? 'critical' : (sev === 'low' ? 'advisory-low' : 'advisory'));
        var iconColor = isOut ? '#94a3b8' : (isOpp ? '#10b981' : (sev === 'high' ? '#ef4444' : (sev === 'low' ? '#10b981' : '#f59e0b')));
        var badgeHtml = a.badge ? '<span class="ov-opp-badge' + (a.isTacticalShift ? ' tactical' : '') + '">' + a.badge + '</span> ' : '';
        // Best-window label (TripOpportunityEngine window scan): "🕗 08:30 – 11:00"
        // shown next to the badge so the card names WHEN to go, not just that
        // conditions are good. Generated from slot timestamps — never user input.
        if (a.windowLabel) badgeHtml += '<span class="ov-opp-window">\uD83D\uDD57 ' + a.windowLabel + '</span> ';
        html += '<div class="ov-advice-item ' + cls + '"' + (isOut
          ? ' style="background:rgba(148,163,184,0.06);border-color:rgba(148,163,184,0.16);"'
          : '') + '>' +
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
      valuation: tripInsightValuation,
      partition: partitionAdvisories
    };
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountInsightsWidget, unmountInsightsWidget };

// ONE trip-window partition for the advisory surfaces (see the call site in
// mountInsightsWidget): in-window risks vs informational out-of-window peaks,
// with the severity profile counted over the IN-WINDOW list only. Exported on
// the shared seam so tests and sibling surfaces read the same rule instead of
// re-deriving it.
function partitionAdvisories(advisories) {
  var inWin = [];
  var outWin = [];
  var sev = { high: 0, med: 0, low: 0 };
  var list = Array.isArray(advisories) ? advisories : [];
  for (var i = 0; i < list.length; i++) {
    var a = list[i];
    if (a && a.outsideTrip === true) {
      outWin.push(a);
      continue;
    }
    inWin.push(a);
    var s = (a && a.severity) || advisorySeverity(a && a.icon);
    if (s === 'high') sev.high++;
    else if (s === 'med') sev.med++;
    else sev.low++;
  }
  return { inWin: inWin, outWin: outWin, high: sev.high, med: sev.med, low: sev.low };
}
