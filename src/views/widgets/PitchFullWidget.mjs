import { isPluginEnabled } from '/js/plugin-enabled.mjs';
/**
 * PitchFullWidget.mjs — Pitch Guide inspector panel (mockup drawer parity, v2).
 * ===========================================================================
 *
 * Renders the v2 mockup's right-inspector drawer 1:1:
 *   - status row (camp location + pitch-score badge)
 *   - compact D1–D4 day scrubber with per-day scores
 *   - weather & wind bar with ⚡ Auto-Align
 *   - compact campsite blueprint canvas (top-down tent that rotates,
 *     door annotation that tracks the heading, compass with wind arrow)
 *   - manual heading slider (orientation dial) with ⚡ Auto-Align beside it
 *   - generic shelter quick-selector (Bivy / Tarp / Normal / Big)
 *   - tactical advice (derived, full-panel parity) + staking-kit collapsibles
 *
 * Mount contract:
 *   window.mountPitchFull(slotEl) -> fills slot.innerHTML with the drawer
 *                                    (template body if present, else slot)
 *   window.unmountPitchFull(slotEl) -> clears slot
 *   window.mountPitchSubPanel(bodyEl, props) -> fills a subpanel overlay body
 *
 * Reads from:
 *   - window.atReadTripDraft() for trip context (origin, intensity, startDate)
 *   - window.__tdWeatherService for live wind/direction/temp data
 *   - window.atComputeLunarPhase for moon illumination
 *
 * CSS lives in PitchGuidePanel.css (.pg-drawer-* + shared .pg-* primitives),
 * which is included globally in index-shell.html so the drawer renders on both
 * the Active Trip screen and the dashboard widget subpanel.
 */

  'use strict';

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _pgIco(name, fallbackKey) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
    if (name && icons[name]) return icons[name];
    if (fallbackKey && icons[fallbackKey]) return icons[fallbackKey];
    return '';
  }

  function _pgIcoSpan(svg, cls, style, color) {
    if (!svg) return '';
    var c = color || 'var(--accent,#06b6d4)';
    return '<span class="' + (cls || 'pg-ico') + '" aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;color:' + c + ';' + (style || '') + '">' + svg + '</span>';
  }

  function _pgShelterIcon(key) {
    if (key === 'bivy') return _pgIco('svgMoon', 'svgCamp');
    if (key === 'tarp') return _pgIco('svgLayers', 'svgCamp');
    if (key === 'big') return _pgIco('svgCamp', 'svgMountain');
    return _pgIco('svgCamp', 'svgMountain');
  }

  function _pgShelterTint(key) {
    if (key === 'bivy') return '#a78bfa';
    if (key === 'tarp') return '#f59e0b';
    if (key === 'big') return '#34d399';
    return '#06b6d4';
  }

  // Overnight gate: Pitch Guide is overnight-only. A day trip has none of
  // the standard overnight signals.
  function _pfIsOvernightTrip(draft) {
    if (!draft) return false;
    if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
    if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
    if (typeof draft.nights === 'number' && draft.nights > 0) return true;
    if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
    if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
    return false;
  }

  // ─── Wind direction helpers ─────────────────────────────────────
  var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

  function _windDirName(deg) {
    if (deg == null) return '—';
    return WIND_DIR_NAMES[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  }

  // ─── Multiday itinerary (weather-backed only) ────────────────────
  var _activeFullDay = 0;
  // Shelter quick-selector state — persists across re-renders (day scrubber
  // clicks, rotation, data refresh) so a selected shelter is never silently
  // reset to Normal (user report: "the shelter grid doesn't seem to work").
  var _activeShelter = 'normal';

  function _pitchConditionsFromCurrent(current) {
    if (!current || typeof current !== 'object') return null;
    var windSpeed = typeof current.wind === 'number' ? current.wind : null;
    var windDeg = typeof current.windDeg === 'number' ? current.windDeg :
      (typeof current.windDirection === 'number' ? current.windDirection : null);
    var temp = typeof current.temp === 'number' ? current.temp : null;
    var rain = typeof current.rain === 'number' ? current.rain : null;
    if (windSpeed === null || windDeg === null || temp === null || rain === null) return null;
    return {
      windSpeed: Math.round(windSpeed),
      windDeg: windDeg,
      gust: typeof current.gust === 'number' ? Math.round(current.gust) : null,
      temp: Math.round(temp),
      rain: Math.round(rain)
    };
  }

  function _fetchPitchWeather() {
    var draft = null;
    if (typeof window !== 'undefined' && window.atReadTripDraft) {
      try { draft = window.atReadTripDraft(); } catch (_) {}
    }
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var dRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (dRaw) draft = JSON.parse(dRaw);
      } catch (_) {}
    }
    var wx = null;
    // Route through the canonical AT weather accessor when loaded (same as
    // the compact widget + full panel): it installs/re-claims the live
    // bridge (real server forecast with a valid key; honest unavailable
    // otherwise) and never silently serves mock through a legacy keyless
    // service left on the seam. Legacy chain only as the standalone-sandbox
    // fallback when the AT module isn't loaded.
    var ws = null;
    if (typeof window !== 'undefined') {
      try {
        if (typeof window.atWxService === 'function') ws = window.atWxService();
      } catch (_) { /* fall through to the legacy chain */ }
    }
    if (!ws && typeof window !== 'undefined') {
      ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
    }
    if (ws && typeof ws.getWeatherData === 'function') {
      try { wx = ws.getWeatherData((draft && draft.origin) || 'Current Location', false, 'live'); } catch (_) {}
    }
    return { draft: draft, weather: wx };
  }

  // Minute-of-day (0-1439) of a forecast row timestamp.
  function _pwMinutesOfDay(date) {
    return date.getHours() * 60 + date.getMinutes();
  }

  // Sunset of a forecast day in minutes-of-day (sunsetRaw epoch seconds or
  // "HH:MM" string). Null when the day has no sun data.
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

  // Hourly row nearest to a target minute-of-day (round-the-clock distance).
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


  // ── Camp checklist ────────────────────────────────────────────────
  // Shared implementation lives in js/camp-checklist.mjs. Open with active day
  // context; mode is derived per-day from schedule (overnightCamps) inside the
  // module, so no-camp/lift days get the break-camp checklist automatically.
  function _openCampChecklist(trigger) {
    var api = (typeof window !== 'undefined') ? window.CampChecklist : null;
    if (!api || typeof api.open !== 'function') return false;
    var from = trigger || null;
    if (!from) {
      try {
        from = (typeof document !== 'undefined' && document.activeElement) ? document.activeElement : null;
      } catch (_) { from = null; }
    }
    try {
      return api.open({ trigger: from, day: _activeFullDay });
    } catch (_) {
      return false;
    }
  }

  function _pfCampDaySet(draft) {
    // ONE resolver (js/trip-itinerary-schedule.mjs → campDaySet): the saved
    // schedule when there is one, else the one the trip's window derives — so
    // the guide, the card and the camp checklist agree about departure days.
    try {
      var api = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
      if (api && typeof api.campDaySet === 'function') return api.campDaySet(draft);
    } catch (_) { /* fall through to the local read */ }
    var camps = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.overnightCamps))
      ? draft.itinerarySchedule.overnightCamps : null;
    if (!camps || !camps.length) return null;
    var set = {};
    for (var i = 0; i < camps.length; i++) {
      var c = camps[i]; if (!c) continue;
      var day = Number(c.dayIndex);
      if (!isFinite(day)) day = Number(c.nightIndex);
      if (isFinite(day)) set[day] = true;
    }
    return set;
  }

  // Camp-hour preference (parity with the full modal + trip-score blend):
  // grade the night you pitch — the hourly row nearest sunset + 30' (19:00
  // fallback) — never the hot daytime peak, so a 35° afternoon does not
  // ding a cool 21:00 campout (user reports: heat double-counted, surfaces
  // disagreeing). Falls back to the daily summary when the payload has no
  // usable hourly coverage (legacy behavior preserved).
  function _pitchConditionsFromDay(day) {
    if (!day || typeof day !== 'object') return null;
    if (Array.isArray(day.hourly) && day.hourly.length) {
      var setMin = _pwSunsetMin(day);
      var target = (setMin != null) ? (setMin + 30) % 1440 : 19 * 60;
      var slotRow = _pwNearestHourly(day.hourly, target);
      var slot = slotRow && (slotRow.slot || slotRow);
      if (slot) {
        var c = {};
        if (typeof slot.wind === 'number') c.wind = slot.wind;
        if (typeof slot.windDeg === 'number') c.windDeg = slot.windDeg;
        else if (typeof slot.windDirection === 'number') c.windDirection = slot.windDirection;
        if (typeof slot.temp === 'number') c.temp = slot.temp;
        if (typeof slot.rain === 'number') c.rain = slot.rain;
        if (typeof slot.gust === 'number') c.gust = slot.gust;
        var cc = _pitchConditionsFromCurrent(c);
        if (cc) return cc;
      }
    }
    return _pitchConditionsFromCurrent(day.current || day.peak || day.start);
  }

  // Trip-window scoping (user report: "Pitch widget shows multiple days
  // but the trip is only a 1 day trip"): the itinerary/day scrubber must
  // only offer forecast days inside the trip's own range. Uses the SAME
  // canonical calendar-day window the Trip Score + advisories use —
  // atTripWindowDays (duration = max(1, round(durationDays)), aligned to
  // local midnight of the start date), so a 1-day trip shows one day.
  // No usable start date / seam unavailable → keep every forecast day.
  function _fetchItineraryDays(weather, draft) {
    var days = [];
    if (!weather || !Array.isArray(weather.days)) return days;
    var windowed = weather.days;
    try {
      if (typeof window !== 'undefined' && typeof window.atTripWindowDays === 'function') {
        windowed = window.atTripWindowDays(weather.days, draft || null) || weather.days;
      }
    } catch (_) { windowed = weather.days; }
    for (var i = 0; i < windowed.length; i++) {
      var rawDay = windowed[i];
      var conditions = _pitchConditionsFromDay(rawDay);
      if (!conditions) continue;
      var windDeg = conditions.windDeg;
      // Per-day lunar phase (celestial-gated) — same day-0 + offset as the
      // full panel, so the selected day's moon feeds its own score.
      var dayMoon = null;
      if (isPluginEnabled('celestial') && draft && draft.startDate && typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
        try {
          var mStart = new Date(draft.startDate);
          if (!isNaN(mStart.getTime())) {
            var mD = new Date(mStart.getTime() + i * 86400000);
            var mIso = mD.getFullYear() + '-' + String(mD.getMonth() + 1).padStart(2, '0') + '-' + String(mD.getDate()).padStart(2, '0');
            dayMoon = window.atComputeLunarPhase({ startDate: mIso + 'T12:00' }) || null;
          }
        } catch (_) { dayMoon = null; }
      }
      if (dayMoon) {
        conditions.moonPhase = dayMoon.phaseName || null;
        conditions.moonIllum = (dayMoon.illumination != null) ? dayMoon.illumination : null;
      }
      // Derived tactical advice mirrors the full panel's _pgDerivedAnalysis
      // (same thresholds + copy keys), so the drawer accordion can never be
      // empty: calm conditions yield the settled-night fallback, and risky
      // nights list wind/gust/freeze/rain/moon in severity order.
      var advice = _drawerDerivedAdvice(conditions);
      days.push({
        campName: _pfPlaceLabel(draft, _t('widget.pitch.day', 'Day {n}', { n: days.length + 1 })),
        elev: null,
        exposure: null,
        windSpeed: conditions.windSpeed,
        windDeg: windDeg,
        gust: conditions.gust,
        temp: conditions.temp,
        rain: conditions.rain,
        moonPhase: conditions.moonPhase != null ? conditions.moonPhase : null,
        moonIllum: conditions.moonIllum != null ? conditions.moonIllum : null,
        optimalHeading: windDeg == null ? 0 : (windDeg + 180) % 360,
        advice: advice,
        score: _computePitchScore(conditions)
      });
    }
    return days;
  }

  // ─── Fetch data ─────────────────────────────────────────────────
  // A place as a NAME, never a bare coordinate pair (user request: "if we have
  // the location name, it is better if we try to show it"). The designer keeps
  // the name BESIDE the raw origin — `originName` / `cityInput` — and the
  // drawer read `origin` alone, so a trip pinned to a map point printed
  // "38.9840,-3.9298" in its header even when the trip carried a name. Same
  // precedence the Active Trip view's own place label uses (originName →
  // cityInput → origin) and the same canonical seam the full Pitch Guide panel
  // uses: tdFormatLocation renders the stored home coords as "My location" and
  // shortens any raw pair to 2 decimals. Seam absent (standalone) → the raw
  // value, which is what this module always did.
  function _pfPlaceLabel(draft, fallback) {
    var fb = fallback || 'Current Location';
    var candidates = draft ? [draft.originName, draft.cityInput, draft.origin] : [];
    for (var i = 0; i < candidates.length; i++) {
      var raw = candidates[i] == null ? '' : String(candidates[i]).trim();
      if (!raw) continue;
      if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
        try {
          var out = window.tdFormatLocation(raw);
          if (out) return String(out);
        } catch (_) { /* keep the raw value */ }
      }
      return raw;
    }
    return fb;
  }

  function _fetchPitchData(dayIndex) {
    var fetched = _fetchPitchWeather();
    var draft = fetched.draft;
    var wx = fetched.weather;
    var current = _pitchConditionsFromCurrent(wx && wx.current);
    var locName = _pfPlaceLabel(draft);

    // Single source of truth: atActiveTripOverdue() derives from the
    // planned window (startDate + durationDays) + 60-min grace in
    // ActiveTripView.mjs — never hand-roll the window math here.
    var isOverdue = false;
    try {
      if (typeof window !== 'undefined' && window.atActiveTripOverdue) {
        isOverdue = window.atActiveTripOverdue();
      }
    } catch (_) {}

    if (!current || isOverdue) {
      return {
        draft: draft,
        windDeg: null,
        windSpeed: null,
        windDirName: '—',
        gust: null,
        temp: null,
        rain: null,
        moonPhase: null,
        moonIllum: null,
        locName: locName,
        intensity: (draft && draft.intensity) || 'mod',
        elev: null,
        exposure: null,
        optimalHeading: null,
        advice: null,
        hasWeather: false,
        weather: wx,
        outOfRange: !!isOverdue
      };
    }

    var result = {
      draft: draft,
      windDeg: current.windDeg,
      windSpeed: current.windSpeed,
      windDirName: _windDirName(current.windDeg),
      gust: current.gust,
      temp: current.temp,
      rain: current.rain,
      moonPhase: null,
      moonIllum: null,
      locName: locName,
      intensity: (draft && draft.intensity) || 'mod',
      elev: null,
      exposure: null,
      optimalHeading: current.windDeg == null ? 0 : (current.windDeg + 180) % 360,
      advice: null,
      hasWeather: true,
      weather: wx
    };

    if (isPluginEnabled('celestial') && typeof window !== 'undefined' && window.atComputeLunarPhase) {
      try {
        var moon = window.atComputeLunarPhase(draft);
        if (moon) {
          result.moonPhase = moon.phaseName;
          result.moonIllum = moon.illumination;
        }
      } catch (_) {}
    }

    var itDays = _fetchItineraryDays(wx, draft);
    var day = itDays[dayIndex];
    if (day) {
      result.windSpeed = day.windSpeed;
      result.windDeg = day.windDeg;
      result.windDirName = _windDirName(day.windDeg);
      result.gust = day.gust;
      result.temp = day.temp;
      result.rain = day.rain;
      result.moonPhase = day.moonPhase;
      result.moonIllum = day.moonIllum;
      // A real itinerary row carries no campName of its own — the trip's place
      // is the trip's place, so fall back to the resolved label rather than
      // blanking the drawer header.
      result.locName = day.campName || locName;
      result.elev = day.elev;
      result.exposure = day.exposure;
      result.optimalHeading = day.optimalHeading;
      result.advice = day.advice;
    }

    // Never an empty tactical accordion: when no itinerary day matched (or
    // the payload had no usable day rows), derive advice from the active
    // conditions exactly as the full panel does (calm fallback included).
    if (result.advice == null || !result.advice.length) {
      result.advice = _drawerDerivedAdvice(result);
    }

    return result;
  }

  // ─── Compute pitch quality score (0-100) ────────────────────────
  // Canonical thresholds live with the compact widget (window._computePitchScore);
  // keep one inline fallback for standalone hosts where it is not loaded yet.
  function _computePitchScoreFallback(d) {
    var score = 100;
    if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
    else if (d.windSpeed > 15) score -= 8;
    if (d.rain > 50) score -= 20;
    else if (d.rain > 30) score -= 10;
    else if (d.rain > 15) score -= 4;
    if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
    else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
    if (d.temp < 0) score -= 15;
    else if (d.temp < 5) score -= 8;
    if (d.temp > 36) score -= 22;
    else if (d.temp > 32) score -= 14;
    else if (d.temp > 28) score -= 7;
    return Math.max(15, Math.min(100, Math.round(score)));
  }

  function _computePitchScore(d) {
    try {
      var ext = (typeof window !== 'undefined') ? window._computePitchScore : null;
      if (typeof ext === 'function' && ext !== _computePitchScore) return ext(d);
    } catch (_) {}
    return _computePitchScoreFallback(d);
  }

  // ─── Derived tactical advice (full-panel parity) ─────────────────
  // Mirrors the full Pitch Guide's _pgDerivedAnalysis advice rules so the
  // drawer's tactical accordion shows the SAME derived items the modal
  // shows for the same conditions — and is never empty (calm conditions
  // yield the settled-night fallback). Localized through the same
  // widget.pitch.adv.* keys both surfaces share.
  function _drawerDerivedAdvice(d) {
    var wind = (d && typeof d.windSpeed === 'number') ? d.windSpeed : 0;
    var gust = (d && typeof d.gust === 'number') ? d.gust : null;
    var temp = (d && typeof d.temp === 'number') ? d.temp : 10;
    var rain = (d && typeof d.rain === 'number') ? d.rain : 0;
    var moon = (d && typeof d.moonIllum === 'number') ? d.moonIllum : null;
    var gustDelta = (gust != null && gust > wind) ? (gust - wind) : 0;

    var advice = [];
    function push(sev, item) { advice.push({ sev: sev, item: item }); }
    function advItem(iconName, type, key, titleFb, descFb) {
      return {
        icon: _pgIco(iconName, 'svgSparkle'),
        type: type,
        title: _t('widget.pitch.adv.' + key + '.title', titleFb),
        desc: _t('widget.pitch.adv.' + key + '.desc', descFb)
      };
    }

    if (wind >= 25) {
      push(3, advItem('svgWind', 'rose', 'windHigh', 'High wind', 'Use the storm pitch — lowest taper into the wind, fly flush, all guylines tensioned.'));
    } else if (wind >= 15) {
      push(2, advItem('svgWind', 'amber', 'windMod', 'Breezy evening', 'Orient the taper into the wind and lock the windward vestibule.'));
    }
    if (gustDelta >= 15) {
      push(2, advItem('svgBolt', 'amber', 'gust', 'Gust risk', 'Gusts run well above the steady wind — weight guylines and drop pole height.'));
    }
    if (temp <= 0) {
      push(3, advItem('svgSnowflake', 'rose', 'freeze', 'Freezing night', 'Below-zero campout — keep the apex vent open but seal the bathtub floor against drafts.'));
    } else if (temp <= 4 && wind >= 15) {
      push(2, advItem('svgThermometer', 'amber', 'chill', 'Cold wind-chill', 'Cold plus wind — pitch in the lee of the chosen surface and face the door away from the breeze.'));
    }
    if (rain >= 40) {
      push(2, advItem('svgCloudRain', 'amber', 'rain', 'Rain soak', 'Heavy rain forecast — bathtub floor staked taut, vestibule sealed, drip line clear.'));
    } else if (rain >= 15 && temp < 10) {
      push(1, advItem('svgDroplet', 'blue', 'damp', 'Cold and damp', 'Cool with showers — keep the vestibule flaps cracked for airflow.'));
    }
    if (moon != null && moon >= 85) {
      push(1, advItem('svgMoon', 'blue', 'moon', 'Bright moon', 'Nearly full moon overnight — pack a sleep mask.'));
    }
    // Settled-night fallback. The full modal always has content (it appends
    // surface tips), so the drawer needs its own guarantee: a night with no
    // wind/rain/cold trigger and wind below the breezy rung (15 km/h) is
    // "settled" — claim calm, never leave the accordion body empty.
    if (!advice.length && wind < 15 && rain < 15) {
      push(0, advItem('svgSparkle', 'green', 'calm', 'Calm night', 'Settled conditions — a standard pitch with full headroom is fine.'));
    }
    advice.sort(function (a, b) { return b.sev - a.sev; });
    return advice.slice(0, 4).map(function (a) { return a.item; });
  }

  function _scoreColor(score) {
    if (score >= 80) return '#10b981';
    if (score >= 55) return '#f59e0b';
    return '#ef4444';
  }

  function _gradeSpec(score) {
    if (score >= 80) return { key: 'widget.pitch.grade.excellent', fb: 'Excellent' };
    if (score >= 65) return { key: 'widget.pitch.grade.good', fb: 'Good' };
    if (score >= 45) return { key: 'widget.pitch.grade.fair', fb: 'Fair' };
    return { key: 'widget.pitch.grade.poor', fb: 'Poor' };
  }

  function _scoreLabel(score) {
    var spec = _gradeSpec(score);
    return _t(spec.key, spec.fb);
  }

  // ─── Demo / API-key strategy (mirrors InsightsFullWidget / ScoreFullWidget) ─
  // The pitch guide is only trustworthy with live weather. When the weather
  // provider key is missing (or no live data came back), label the panel
  // honestly and offer an Add API key CTA that jumps straight to the
  // API-key configuration (right panel). Pitch shares Weather's OpenWeather
  // key (GlobalCore PLUGIN_KEYS).
  function _t(key, fallback, vars) {
    var s = fallback || key;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (g && g !== key) s = g;
      } else if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var lang = 'en';
        try { lang = (window.localStorage && window.localStorage.getItem('td_locale')) || (navigator && navigator.language && navigator.language.slice(0, 2)) || 'en'; } catch (_) {}
        if (lang !== 'en' && lang !== 'es') lang = 'en';
        s = window.i18nDict[key][lang] || window.i18nDict[key].en || fallback || key;
      }
    } catch (_) {}
    if (vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) {
          s = s.split('{' + vk + '}').join(String(vars[vk]));
        }
      }
    }
    return s;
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
    // Demo only from a demo seam: a stale/missing forecast is a data gap and
    // must not render the demo banner or its "add API key" CTA.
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

  // ════════════════════════════════════════════════════════════════
  // Drawer render — 1:1 port of the mockup's right-inspector drawer.
  // ════════════════════════════════════════════════════════════════

  // Mockup score badge: >=80 excellent (green), >=60 caution (amber), else warning (red).
  function _drawerBadgeClass(score) {
    return score >= 80 ? 'pg-drawer-badge--good' : score >= 60 ? 'pg-drawer-badge--warn' : 'pg-drawer-badge--bad';
  }

  // ─── Status row: location + score badge ─────────────────────────
  function _renderDrawerStatus(d, score) {
    var badgeIcon = score >= 80 ? _pgIco('svgSparkle', 'svgCheck') : _pgIco('svgAlert', 'svgAlert');
    var badgeColor = score >= 80 ? 'var(--success,#34d399)' : (score >= 60 ? 'var(--warning,#f59e0b)' : 'var(--critical,#f87171)');
    // The title already names the place, so the sub-line carries only facts
    // the title does not (elevation / exposure) and is omitted entirely when
    // there are none. It used to repeat the location under itself, which is
    // what the drawer showed on every ordinary trip.
    var subParts = [];
    if (d.elev) subParts.push(_esc(_t('widget.pitch.full.elev', 'Elev {e}', { e: d.elev })));
    if (d.exposure) subParts.push(_esc(d.exposure));
    var sub = subParts.join(' · ');
    var statusTitleText = _t('widget.pitch.full.title', 'Pitch Guide');
    return '' +
      '<div class="pg-drawer-status">' +
        '<div class="pg-drawer-status-txt">' +
          '<div class="pg-drawer-status-title">' + _pgIcoSpan(_pgIco('svgPin', 'svgCamp'), 'pg-title-ico', 'margin-right:6px;font-size:14px;', 'var(--accent,#06b6d4)') + '<span>' + _esc(d.locName || statusTitleText) + '</span><span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;">' + _esc(statusTitleText) + '</span></div>' +
          (sub ? '<div class="pg-drawer-status-sub">' + sub + '</div>' : '') +
        '</div>' +
        '<span class="pg-drawer-badge ' + _drawerBadgeClass(score) + '">' + _pgIcoSpan(badgeIcon, 'pg-badge-ico', 'margin-right:4px;font-size:12px;', badgeColor) + score + '/100</span>' +
      '</div>';
  }

  // ─── Day scrubber (mockup widget-day-scrubber) ──────────────────
  // Native buttons with aria-pressed (AGENTS.md §5.2): a single-select day
  // switcher, not a tabpanel, so aria-pressed is the honest semantic.
  // ── Day scrubber (tabstrip) ─────────────────────────────────────
  function _dayWeekdayLabel(draft, dayIndex) {
    if (!draft || !draft.startDate) return '';
    try {
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return '';
      var d = new Date(start.getTime() + dayIndex * 86400000);
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return days[d.getDay()];
    } catch (_) { return ''; }
  }

  function _renderDayScrubber(days, activeIdx, draft) {
    var campSet = _pfCampDaySet(draft);
    var html = '<div class="wt-mn-tabs" role="tablist" aria-label="' + _esc(_t('widget.pitch.daysAria', 'Trekking Day')) + '">';
    for (var i = 0; i < days.length; i++) {
      var dd = days[i] || {};
      var wd = _dayWeekdayLabel(draft, i);
      var dayScore = Math.round(Number(dd.score) || 0);
      var dayTip = _t('widget.pitch.dayScoreTip', 'Pitch score {n}/100', { n: dayScore });
      var isCamp = campSet ? !!campSet[i] : true;
      if (campSet && !isCamp) dayTip += ' · ' + _t('widget.pitch.tabNoCamp', 'no camp');
      html += '<button type="button" class="wt-mn-tab' + (i === activeIdx ? ' active' : '') + '" data-wt-day="' + (i + 1) + '" data-wt-score="' + dayScore + '" data-pw-camp="' + (isCamp ? '1' : '0') + '" title="' + _esc(dayTip) + '" role="tab" aria-selected="' + (i === activeIdx ? 'true' : 'false') + '">' +
        'D' + (i + 1) + (wd ? ' &middot; ' + _esc(wd) : '') +
      '</button>';
    }
    return html + '</div>';
  }

  // ─── Weather & wind bar (the Auto-Align control lives beside the
  // orientation slider strip below).
  function _renderWindBar(d) {
    var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
    var speedColor = _WG.windColor
      ? 'var(--' + (_WG.windGrade && _WG.windGrade(d.windSpeed) === 'wx-calm' ? 'success' : _WG.windGrade && _WG.windGrade(d.windSpeed) === 'wx-moderate' ? 'warning' : 'critical') + ', ' + _WG.windColor(d.windSpeed) + ')'
      : (d.windSpeed > 25 ? 'var(--critical, #ef4444)' : d.windSpeed > 15 ? 'var(--warning, #f59e0b)' : 'var(--success, #10b981)');
    var gustTxt = (d.gust != null ? d.gust : '—');
    var tempVal = (d.temp != null ? Math.round(d.temp) : '—');
    var tempColor = '#ffffff';
    try {
      if (_WG.tempColor) tempColor = _WG.tempColor(d.temp);
      else if (window.GearKit && window.GearKit.tempColorForDisplay) tempColor = window.GearKit.tempColorForDisplay(d.temp);
    } catch (_) {}
    var thermSvg = _pgIcoSpan(_pgIco('svgThermometer', ''), 'pg-inline-ico', 'margin:0 4px 0 0;font-size:12px;vertical-align:-2px;', tempColor);
    var windSvg = _pgIcoSpan(_pgIco('svgWind', 'svgCloudSun'), 'pg-drawer-windbar-ico', 'font-size:16px;', speedColor);
    var gustTxtStr = _t('widget.pitch.full.gusts', 'Gusts {g} km/h', { g: gustTxt });
    var gustTempKey = 'widget.pitch.full.gustsTemp';
    var gustTempRaw = _t(gustTempKey, '', { g: gustTxt, t: tempVal });
    var gustSubHtml = '';
    if (gustTempRaw && gustTempRaw !== gustTempKey) {
      if (gustTempRaw.indexOf('🌡️') !== -1) {
        gustSubHtml = _esc(gustTempRaw).replace(/🌡️\s*/g, thermSvg);
      } else {
        gustSubHtml = _esc(gustTempRaw);
      }
    } else {
      gustSubHtml = _esc(gustTxtStr) + ' · ' + thermSvg + '<span style="color:' + tempColor + ';font-weight:700;">' + _esc(tempVal) + '°C</span>';
    }
    return '' +
      '<div class="pg-drawer-windbar">' +
        '<div class="pg-drawer-windbar-left">' +
          windSvg +
          '<div class="pg-drawer-windbar-copy">' +
            '<div class="pg-drawer-windbar-main"><span style="color:' + speedColor + ';font-weight:800;">' + _esc(d.windSpeed) + '</span> <span>km/h</span> <span class="pg-drawer-windbar-dir">' + _esc(d.windDirName) + ' · ' + Math.round(d.windDeg) + '°</span></div>' +
            '<div class="pg-drawer-windbar-sub">' + gustSubHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  // ─── Compact campsite blueprint canvas ──────────────────────────
  // Ported from the mockup's drawerCampsiteSvg (viewBox 0 0 400 260).
  // The tent unit rotates with the heading; the door annotation tracks it;
  // the compass wind arrow points at the live wind direction.
  var _pgdSvgSeq = 0;

  function _renderDrawerCanvas(d) {
    var seq = ++_pgdSvgSeq;
    var windMark = 'pgd-m-wind-' + seq;
    var doorMark = 'pgd-m-door-' + seq;
    var rot = ((Math.round(d.optimalHeading || 0) % 360) + 360) % 360;
    var radDoor = (rot - 90) * Math.PI / 180;
    var doorX = 200 + Math.cos(radDoor) * 55;
    var doorY = 155 + Math.sin(radDoor) * 55;

    return '' +
      '<div class="pg-canvas-wrap pg-drawer-canvas">' +
        '<svg class="pg-canvas-svg pg-drawer-svg" viewBox="0 0 400 260" role="img" aria-label="' + _esc(_t('widget.pitch.full.canvasAria', 'Campsite blueprint — tent orientation simulator')) + '">' +
          '<defs>' +
            '<marker id="' + windMark + '" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">' +
              '<path d="M0,1 L5,3 L0,5" fill="#f87171"/>' +
            '</marker>' +
            '<marker id="' + doorMark + '" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto">' +
              '<path d="M0,1 L4,2.5 L0,4" fill="#22d3ee"/>' +
            '</marker>' +
          '</defs>' +

          // Terrain bands
          '<rect width="100%" height="100%" fill="#14223d"/>' +
          '<path d="M 0 0 L 400 0 L 400 70 Q 200 50 0 60 Z" fill="#1b3252"/>' +
          '<path d="M 0 60 Q 200 50 400 70 L 400 160 Q 220 140 0 150 Z" fill="#182e4c"/>' +

          // Natural windbreak
          '<g transform="translate(180, 65)">' +
            '<ellipse cx="10" cy="20" rx="35" ry="14" fill="rgba(0,0,0,0.5)"/>' +
            '<path d="M -15 5 Q 15 25 50 12 Q 65 -5 45 -22 Q 10 -25 -15 -8 Z" fill="#475569" stroke="#94a3b8" stroke-width="1.5"/>' +
          '</g>' +

          // Tree cluster
          '<g transform="translate(70, 80)">' +
            '<circle cx="0" cy="0" r="16" fill="rgba(6, 78, 59, 0.85)" stroke="#10b981" stroke-width="1.5"/>' +
            '<circle cx="16" cy="12" r="12" fill="rgba(6, 78, 59, 0.85)" stroke="#10b981" stroke-width="1.5"/>' +
          '</g>' +

          // Creek + LNT buffer line
          '<path d="M 0 200 Q 60 190 100 260" fill="none" stroke="rgba(56, 189, 248, 0.35)" stroke-width="1.5" stroke-dasharray="4 3"/>' +

          // Dynamic shelter unit (rotates with the heading)
          '<g class="pg-drawer-tent" data-pg-tent transform="translate(200, 155) rotate(' + rot + ')">' +
            _shelterSvgInner(_activeShelter, doorMark) +
          '</g>' +

          // Upright door annotation (tracks the rotated door)
          '<g class="pg-drawer-door" data-pg-door transform="translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')">' +
            '<rect x="-32" y="-9" width="64" height="18" rx="3" fill="rgba(14, 116, 144, 0.95)" stroke="#22d3ee" stroke-width="1"/>' +
            '<text x="0" y="3" fill="#ffffff" font-size="8" font-weight="800" text-anchor="middle">' + _esc(_t('widget.pitch.cv.door', 'Sheltered door')) + '</text>' +
          '</g>' +

          // Compass + live wind arrow
          '<g transform="translate(360, 45)">' +
            '<circle cx="0" cy="0" r="20" fill="rgba(11, 18, 33, 0.9)" stroke="rgba(255,255,255,0.15)" stroke-width="1"/>' +
            '<text x="0" y="-10" fill="#f87171" font-size="8" font-weight="900" text-anchor="middle">N</text>' +
            '<text x="0" y="14" fill="rgba(255,255,255,0.5)" font-size="7" font-weight="700" text-anchor="middle">S</text>' +
            '<g transform="rotate(' + d.windDeg + ')">' +
              '<line x1="0" y1="16" x2="0" y2="-14" stroke="#f87171" stroke-width="2" marker-end="url(#' + windMark + ')"/>' +
            '</g>' +
          '</g>' +
        '</svg>' +
      '</div>';
  }

  // ─── Shelter quick-selector ─────────────────────────────────────
  var _SHELTERS = [
    { key: 'bivy', tkey: 'widget.pitch.full.shelter.bivy', fb: 'Bivy' },
    { key: 'tarp', tkey: 'widget.pitch.full.shelter.tarp', fb: 'Tarp' },
    { key: 'normal', tkey: 'widget.pitch.full.shelter.normal', fb: 'Normal' },
    { key: 'big', tkey: 'widget.pitch.full.shelter.big', fb: 'Dome' }
  ];

  // ─── Shelter-specific tent SVG (top-down view) ──────────────────
  // Each shelter type renders a distinct footprint so the canvas
  // provides immediate visual feedback when the picker is used.
  function _shelterSvgInner(key, doorMark) {
    if (key === 'bivy') {
      // Bivy sack — small, narrow rectangular profile
      return '<polygon points="-8,-18 8,-18 10,18 -10,18" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
        '<rect x="-6" y="-14" width="12" height="28" rx="2" fill="rgba(168, 162, 212, 0.3)"/>' +
        '<line x1="0" y1="-4" x2="0" y2="-18" stroke="#a78bfa" stroke-width="1.5"/>' +
        '<circle cx="0" cy="-4" r="2.5" fill="#7c3aed" stroke="#ffffff" stroke-width="1"/>' +
        '<line x1="0" y1="-18" x2="0" y2="-30" stroke="#a78bfa" stroke-width="2" marker-end="url(#' + doorMark + ')"/>';
    }
    if (key === 'tarp') {
      // Tarp — wide A-frame, two trekking-pole peaks
      return '<polygon points="-30,-18 0,-28 30,-18 24,22 -24,22" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
        '<polygon points="-28,-16 0,-26 28,-16 22,20 -22,20" fill="rgba(251, 191, 36, 0.2)" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="-18" y1="-8" x2="-18" y2="-22" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<line x1="18" y1="-8" x2="18" y2="-22" stroke="#fbbf24" stroke-width="1.5"/>' +
        '<circle cx="-18" cy="-8" r="2" fill="#f59e0b" stroke="#ffffff" stroke-width="1"/>' +
        '<circle cx="18" cy="-8" r="2" fill="#f59e0b" stroke="#ffffff" stroke-width="1"/>' +
        '<line x1="0" y1="-4" x2="0" y2="-28" stroke="#fbbf24" stroke-width="1"/>' +
        '<line x1="0" y1="-28" x2="0" y2="-42" stroke="#fbbf24" stroke-width="2" marker-end="url(#' + doorMark + ')"/>';
    }
    if (key === 'big') {
      // Big geodesic dome — larger, more struts, DAC poles
      return '<polygon points="-28,-36 12,-36 16,36 -28,36" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
        '<rect x="-22" y="-32" width="22" height="64" rx="2" fill="rgba(6, 182, 212, 0.3)"/>' +
        '<polygon points="-34,-42 0,-56 34,-42 40,0 34,42 -34,42 -40,0" fill="rgba(6, 182, 212, 0.25)" stroke="#06b6d4" stroke-width="1.5"/>' +
        '<line x1="0" y1="-4" x2="-34" y2="-42" stroke="#22d3ee" stroke-width="1"/>' +
        '<line x1="0" y1="-4" x2="0" y2="-56" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<line x1="0" y1="-4" x2="34" y2="-42" stroke="#22d3ee" stroke-width="1"/>' +
        '<line x1="0" y1="-4" x2="34" y2="42" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<line x1="0" y1="-4" x2="-34" y2="42" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<line x1="-34" y1="-42" x2="34" y2="42" stroke="#22d3ee" stroke-width="0.7" stroke-dasharray="3 2"/>' +
        '<line x1="34" y1="-42" x2="-34" y2="42" stroke="#22d3ee" stroke-width="0.7" stroke-dasharray="3 2"/>' +
        '<circle cx="0" cy="-4" r="4" fill="#0891b2" stroke="#ffffff" stroke-width="1"/>' +
        '<line x1="0" y1="-56" x2="0" y2="-70" stroke="#22d3ee" stroke-width="2" marker-end="url(#' + doorMark + ')"/>';
    }
    // Normal (Lanshan) — default geodesic dome
    return '<polygon points="-20,-28 8,-28 12,28 -20,28" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
      '<rect x="-16" y="-24" width="16" height="48" rx="2" fill="rgba(6, 182, 212, 0.3)"/>' +
      '<polygon points="-26,-34 0,-46 26,-34 32,0 26,34 -26,34 -32,0" fill="rgba(6, 182, 212, 0.3)" stroke="#06b6d4" stroke-width="1.5"/>' +
      '<line x1="0" y1="-4" x2="-26" y2="-34" stroke="#22d3ee" stroke-width="1"/>' +
      '<line x1="0" y1="-4" x2="0" y2="-46" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="0" y1="-4" x2="26" y2="-34" stroke="#22d3ee" stroke-width="1"/>' +
      '<line x1="0" y1="-4" x2="26" y2="34" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="0" y1="-4" x2="-26" y2="34" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<circle cx="0" cy="-4" r="3.5" fill="#0891b2" stroke="#ffffff" stroke-width="1"/>' +
      '<line x1="0" y1="-46" x2="0" y2="-60" stroke="#22d3ee" stroke-width="2" marker-end="url(#' + doorMark + ')"/>';
  }

  function _shelterSummary(key) {
    var fallbacks = {
      bivy: '• 4× Corner Stakes · 1× Hooped Arch Wire · No trekking poles needed.',
      tarp: '• 6× Guyline Stakes · 2× Trekking Poles (125cm front / 85cm rear).',
      normal: '• 6× Total Stakes: 4 Corners + 1 Windward Apex + 1 Vestibule Peak.',
      big: '• 10-12× Heavy-Duty Stakes · 3-4 Crossing Geodesic DAC Aluminum Poles.'
    };
    var k = fallbacks[key] ? key : 'normal';
    return _t('widget.pitch.full.kit.' + k, fallbacks[k]);
  }

  // ── Live canvas shelter swap ────────────────────────────────────
  // When the shelter picker changes, replace just the inner SVG of the
  // tent group so the canvas immediately reflects the new shelter type
  // without a full re-render (preserving rotation + door position).
  function _updateCanvasShelter(body) {
    if (!body || typeof body.querySelector !== 'function') return;
    var tent = body.querySelector('[data-pg-tent]');
    if (!tent) return;
    var doorMark = tent.closest('svg') ? (tent.closest('svg').querySelector('[marker-end]') || {}).getAttribute && '' : '';
    // Extract the door marker ID from the existing SVG so the new SVG
    // fragment references the correct defs marker.
    var doorLine = body.querySelector('[data-pg-tent] ~ [data-pg-door]');
    var markerId = '';
    var allLines = tent.querySelectorAll('line[marker-end]');
    for (var k = 0; k < allLines.length; k++) {
      var m = allLines[k].getAttribute('marker-end');
      if (m) { markerId = m.replace(/^url\(#/, '').replace(/\)$/, ''); break; }
    }
    tent.innerHTML = _shelterSvgInner(_activeShelter, markerId);
  }

  function _renderShelterPicker() {
    var html = '<div class="pg-drawer-shelter">' +
      '<div class="pg-drawer-shelter-label">' + _pgIcoSpan(_pgIco('svgCamp', ''), 'pg-inline-ico', 'margin-right:6px;font-size:13px;', 'var(--accent,#06b6d4)') + _esc(_t('widget.pitch.full.activeShelter', 'Shelter')) + '</div>' +
      '<div class="pg-drawer-shelter-grid" role="group" aria-label="' + _esc(_t('widget.pitch.shelterAria', 'Shelter model')) + '">';
    for (var i = 0; i < _SHELTERS.length; i++) {
      var s = _SHELTERS[i];
      var on = s.key === _activeShelter;
      var tint = _pgShelterTint(s.key);
      // Selection is stated by the shared .active class, not by a per-button
      // inline style (the icon already carries the shelter's own tint).
      html += '<button type="button" class="pg-drawer-shelter-btn' + (on ? ' active' : '') + '" data-pg-shelter="' + s.key + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        _pgIcoSpan(_pgShelterIcon(s.key), 'pg-shelter-ico', 'margin-right:5px;font-size:12px;', tint) + _esc(_t(s.tkey, s.fb)) + '</button>';
    }
    return html + '</div>' +
      // The kit belongs to the shelter that just chose it, so it sits in the
      // same card and is always visible — instead of a second accordion the
      // user had to open to see the effect of picking a shelter.
      '<div class="pg-drawer-kit" data-pg-staking>' + _esc(_shelterSummary(_activeShelter)) + '</div>' +
    '</div>';
  }

  function _pgAdviceTint(a) {
    var type = String((a && a.type) || '').toLowerCase();
    var t = String((a && a.title) || '').toLowerCase();
    var d = String((a && a.desc) || '').toLowerCase();
    var text = t + ' ' + d;
    if (/shelter|bivy|tarp|tent|mismatch|inadequate|marginal|risky/.test(text)) return { fg: '#f87171', bg: 'rgba(248,113,113,0.14)', bd: 'rgba(248,113,113,0.28)' };
    if (/wind|gust|breez|storm|aero|crosswind/.test(text)) return { fg: '#38bdf8', bg: 'rgba(56,189,248,0.14)', bd: 'rgba(56,189,248,0.28)' };
    if (/rain|wet|damp|soak|drip|shower|precip|snow load|flood|drain/.test(text)) return { fg: '#60a5fa', bg: 'rgba(96,165,250,0.14)', bd: 'rgba(96,165,250,0.28)' };
    if (/freez|cold|chill|snow|ice|frost|winter/.test(text)) return { fg: '#67e8f9', bg: 'rgba(103,232,249,0.14)', bd: 'rgba(103,232,249,0.28)' };
    if (/heat|hot|warm|sun|uv/.test(text)) return { fg: '#fb923c', bg: 'rgba(251,146,60,0.14)', bd: 'rgba(251,146,60,0.28)' };
    if (/moon|dark|night|stargaz|sleep mask/.test(text)) return { fg: '#a78bfa', bg: 'rgba(167,139,250,0.14)', bd: 'rgba(167,139,250,0.28)' };
    if (/calm|clear|settled|excellent|good/.test(text) || type === 'green') return { fg: '#34d399', bg: 'rgba(52,211,153,0.14)', bd: 'rgba(52,211,153,0.28)' };
    if (type === 'rose') return { fg: '#f87171', bg: 'rgba(248,113,113,0.14)', bd: 'rgba(248,113,113,0.28)' };
    if (type === 'amber') return { fg: '#f59e0b', bg: 'rgba(245,158,11,0.14)', bd: 'rgba(245,158,11,0.28)' };
    if (type === 'blue') return { fg: '#60a5fa', bg: 'rgba(96,165,250,0.14)', bd: 'rgba(96,165,250,0.28)' };
    return { fg: '#06b6d4', bg: 'rgba(6,182,212,0.14)', bd: 'rgba(6,182,212,0.28)' };
  }

  // ─── Tactical advice (full-panel parity: derived day advice) ────
  function _renderDrawerAdvice(d) {
    // Only ACTIONABLE advice belongs in the compact drawer. A calm-night
    // reassurance (type 'green') restates the score badge, so it is dropped
    // here and the whole section is omitted when nothing is left (see
    // _buildPanelHtml). Risky nights still list every warning, in order.
    var list = (d.advice || []).filter(function (a) {
      return a && String(a.type || '').toLowerCase() !== 'green';
    }).slice(0, 4);
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      var ico = a.icon || _pgIco('svgSparkle', 'svgAlert');
      var tint = _pgAdviceTint(a);
      html += '<div class="pg-advice-item" style="border-left:3px solid ' + tint.fg + ';background:' + tint.bg + ';border-color:' + tint.bd + ';">' +
        '<div class="pg-advice-ico pg-adv-' + _esc(a.type || 'blue') + '" style="color:' + tint.fg + ';background:rgba(255,255,255,0.04);">' + _pgIcoSpan(ico, 'pg-advice-svg', 'font-size:14px;', tint.fg) + '</div>' +
        '<div class="pg-advice-body">' +
          '<div class="pg-advice-title">' + _esc(a.title) + '</div>' +
          '<div class="pg-advice-desc">' + _esc(a.desc) + '</div>' +
        '</div>' +
      '</div>';
    }
    return html;
  }

  // ─── Assemble the drawer HTML ───────────────────────────────────
  function _buildPanelHtml(d, demoReason) {
    var score = _computePitchScore(d);
    var rot = ((Math.round(d.optimalHeading || 0) % 360) + 360) % 360;
    var adviceHtml = _renderDrawerAdvice(d);

    return '<div class="pg-drawer">' +
      // Status row (location + score badge)
      _renderDrawerStatus(d, score) +

      // Compact day scrubber (D1–D4 with per-day scores)
      _renderDayScrubber(_fetchItineraryDays(d.weather, d.draft), _activeFullDay, d.draft) +

      // Weather & wind bar
      _renderWindBar(d) +

      // Compact campsite blueprint canvas
      _renderDrawerCanvas(d) +

      // Manual heading slider (orientation dial) + Auto-Align
      '<div class="pg-slider-strip pg-drawer-orient">' +
        '<span class="pg-slider-label">' + _pgIcoSpan(_pgIco('svgRefresh', 'svgCompass'), 'pg-inline-ico', 'margin-right:4px;font-size:12px;', '#94a3b8') + _esc(_t('widget.pitch.full.heading', 'Heading')) + '</span>' +
        '<input type="range" class="pg-drawer-range" data-pg-rotate min="0" max="359" step="1" value="' + rot + '" aria-label="' + _esc(_t('widget.pitch.angleAria', 'Manual tent heading')) + '">' +
        '<strong class="pg-slider-deg pg-drawer-angle" data-pg-angle>' + rot + '° (' + _windDirName(rot) + ')</strong>' +
        '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn pg-drawer-align" data-pg-align>' + _pgIcoSpan(_pgIco('svgBolt', 'svgSparkle'), 'pg-inline-ico', 'margin-right:4px;font-size:12px;', '#f59e0b') + _esc(_t('widget.pitch.autoAlign', 'Auto-Align')) + '</button>' +
      '</div>' +

      // Shelter quick-selector
      _renderShelterPicker() +

      // Actionable advice only. On a settled night nothing is rendered here:
      // the score badge already says the pitch is fine, and a collapsed
      // section the user has to open to read "calm night" is not content.
      (adviceHtml
        ? '<div class="pg-accordion open">' +
            '<button type="button" class="pg-accordion-head" data-pg-collapse aria-expanded="true">' +
              '<span class="pg-accordion-title">' + _pgIcoSpan(_pgIco('svgTarget', 'svgSparkle'), 'pg-inline-ico', 'margin-right:6px;font-size:13px;', '#34d399') + _esc(_t('widget.pitch.tactical', 'Recommendations')) + '</span>' +
              '<span class="pg-caret">▼</span>' +
            '</button>' +
            '<div class="pg-accordion-body">' + adviceHtml + '</div>' +
          '</div>'
        : '') +
    '</div>';
  }

  // ─── Skeleton renderer (loading state) ──────────────────────────
  function _renderSkeleton(body) {
    if (!body) return;
    body.innerHTML = '<div class="pg-skeleton" role="status" aria-live="polite" aria-label="' + _esc(_t('widget.pitch.loading', 'Loading pitch conditions…')) + '">' +
      '<div class="pg-skeleton-header">' +
        '<div class="pg-skeleton-ring"></div>' +
        '<div style="flex:1;display:flex;flex-direction:column;gap:8px">' +
          '<div class="pg-skeleton-line pg-skeleton-line--short"></div>' +
          '<div class="pg-skeleton-line"></div>' +
          '<div class="pg-skeleton-line pg-skeleton-line--medium"></div>' +
        '</div>' +
      '</div>' +
      '<div class="pg-skeleton-block" style="height:180px"></div>' +
      '<div class="pg-skeleton-block" style="height:100px"></div>' +
    '</div>' + _renderFullGuideCta();
  }

  // ─── Rotation — rotate tent, track door annotation, sync readouts ─
  function _setDrawerRotation(body, deg) {
    if (!body || typeof body.querySelector !== 'function') return;
    var rot = ((Math.round(deg) % 360) + 360) % 360;
    var range = body.querySelector('[data-pg-rotate]');
    var angle = body.querySelector('[data-pg-angle]');
    var tent = body.querySelector('[data-pg-tent]');
    var door = body.querySelector('[data-pg-door]');
    if (range) range.value = rot;
    if (angle) angle.textContent = rot + '° (' + _windDirName(rot) + ')';
    // SVG-native attribute transform (like the initial markup): CSS
    // transforms on SVG children rotate around the viewBox centre because
    // no transform-box/origin is set, so a style.transform would swing the
    // tent off the anchor. Clear any stale inline style that would
    // override the attribute.
    if (tent) {
      tent.setAttribute('transform', 'translate(200, 155) rotate(' + rot + ')');
      if (tent.style) tent.style.transform = '';
    }
    if (door) {
      var radDoor = (rot - 90) * Math.PI / 180;
      var doorX = 200 + Math.cos(radDoor) * 55;
      var doorY = 155 + Math.sin(radDoor) * 55;
      door.setAttribute('transform', 'translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')');
      if (door.style) door.style.transform = '';
    }
  }

  // ─── Wire the interactive controls ──────────────────────────────
  function _bindDayScrubber(body) {
    if (!body || typeof body.querySelectorAll !== 'function') return;
    var dayBtns = body.querySelectorAll('[data-wt-day]');
    for (var i = 0; i < dayBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _activeFullDay = (parseInt(btn.getAttribute('data-wt-day'), 10) || 1) - 1;
          _renderInto(body);
          if (typeof btn.scrollIntoView === 'function') {
            btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        });
      })(dayBtns[i]);
    }
  }

  function _bindDrawer(body, data) {
    if (!body || typeof body.querySelectorAll !== 'function') return;
    _bindDayScrubber(body);

    var range = body.querySelector('[data-pg-rotate]');
    var aligns = body.querySelectorAll('[data-pg-align]');
    var shelters = body.querySelectorAll('[data-pg-shelter]');
    var colls = body.querySelectorAll('[data-pg-collapse]');
    var i;

    // Auto-Align (wind bar) → optimal door heading for the active day.
    for (i = 0; i < aligns.length; i++) {
      aligns[i].addEventListener('click', function () {
        _setDrawerRotation(body, data.optimalHeading || 0);
      });
    }

    // Manual heading slider → rotate tent + door annotation live.
    if (range) {
      range.addEventListener('input', function () {
        _setDrawerRotation(body, parseInt(range.value, 10) || 0);
      });
    }

    // Shelter quick-selector → single-select toggle + staking summary.
    // The selection is persisted to _activeShelter so re-renders keep it,
    // and picking a shelter auto-opens the staking accordion so the change
    // is actually visible (it was previously hidden in a collapsed section,
    // making the grid feel dead — user report).
    for (i = 0; i < shelters.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _activeShelter = btn.getAttribute('data-pg-shelter') || 'normal';
          for (var j = 0; j < shelters.length; j++) {
            var on = shelters[j] === btn;
            if (shelters[j].classList) shelters[j].classList.toggle('active', on);
            shelters[j].setAttribute('aria-pressed', on ? 'true' : 'false');
          }
          _updateCanvasShelter(body);
          // The kit line is already visible in the shelter card — it just
          // follows the new pick.
          var kit = body.querySelector('[data-pg-staking]');
          if (kit) kit.textContent = _shelterSummary(_activeShelter);
        });
      })(shelters[i]);
    }

    // Collapsibles (advice / staking) → toggle open + aria-expanded.
    for (i = 0; i < colls.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var card = btn.parentNode;
          var open = card && typeof card.classList === 'object' ? card.classList.toggle('open') : false;
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
      })(colls[i]);
    }
  }

  // ── Full-guide CTA (user request) ───────────────────────────────
  // The compact drawer footer offers an explicit "Open full pitch guide"
  // button that mounts the FULL Campsite Simulator in the established
  // full-screen modal (window.pitchGuideOpenFullPanel — the same modal the
  // AT sidebar Pitch Guide tab opens). Native button, 44px target
  // (AGENTS.md §5.2), wired in both the live and no-data states.
  function _renderFullGuideCta() {
    return '<div class="pg-open-full-cta-row">' +
      '<button type="button" class="pg-open-full-cta" data-pg-camp-checklist aria-label="' + _esc(_t('widget.pitch.campChecklist', 'Camp Checklist')) + '">' +
        _pgIcoSpan(_pgIco('svgCheck', 'svgCamp'), 'pg-inline-ico', 'margin-right:6px;font-size:13px;', 'var(--success,#34d399)') + _esc(_t('widget.pitch.campChecklist', 'Camp Checklist')) +
      '</button>' +
      '<button type="button" class="pg-open-full-cta" data-pg-open-full>' +
        _pgIcoSpan(_pgIco('svgCamp', 'svgExpand'), 'pg-inline-ico', 'margin-right:6px;font-size:13px;', 'var(--accent,#06b6d4)') + _esc(_t('widget.pitch.openFullCta', 'Full guide')) +
      '</button>' +
    '</div>';
  }

  // ONE delegated click listener per drawer BODY, not one listener per
  // freshly-created button. Every render path rewrites `body.innerHTML`,
  // which destroys listeners attached to the nodes inside it — so a render
  // that produced the footer markup WITHOUT re-binding left the buttons
  // visible, focusable and completely inert ("this is not working"). The
  // body element itself survives every innerHTML write, so a listener on it
  // cannot be orphaned: whatever markup is currently in the drawer answers
  // the click. The flag keeps re-binding idempotent (each render calls this).
  function _bindFullGuideCta(body) {
    if (!body || typeof body.addEventListener !== 'function') return;
    if (body._pgDrawerClickBound) return;
    body._pgDrawerClickBound = true;
    body.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      if (!t || typeof t.closest !== 'function') return;
      var stop = function () {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      };
      // Camp Checklist → the shared body dialog (the reported dead button).
      if (t.closest('[data-pg-camp-checklist]')) { stop(); _openCampChecklist(t.closest('[data-pg-camp-checklist]')); return; }
      // Escalate to the full-screen Campsite Simulator modal.
      if (t.closest('[data-pg-open-full]')) {
        stop();
        if (typeof window !== 'undefined' && typeof window.pitchGuideOpenFullPanel === 'function') {
          try { window.pitchGuideOpenFullPanel(body, {}); } catch (_) { /* best-effort */ }
        }
        return;
      }
      // No-data state's "Add API key" action — same orphan class as the two
      // footer CTAs, so it rides the same delegated owner.
      if (t.closest('[data-wf-demo-action]')) { stop(); _openApiKeys(); }
    });
  }

  // ─── Shared render entry ────────────────────────────────────────
  // Fills the body with the drawer HTML, wires the controls, and renders
  // an honest no-data state when live weather is unavailable. The
  // full-guide CTA footer is always present so the compact drawer can
  // escalate to the full-screen simulator.
  function _renderInto(body, data) {
    if (!body) return;
    var d = data || _fetchPitchData(_activeFullDay);
    var demoReason = d.hasWeather === false ? _demoReason(d.weather) : null;

    if (d.hasWeather !== true) {
      var isOverdue = d.outOfRange === true;
      var emptyTitle = isOverdue ? _t('widget.pitch.stale.title', 'Pitch unavailable — trip window has passed') : _t('widget.pitch.noData.title', 'Live pitch conditions unavailable');
      var emptyBody = isOverdue ? _t('widget.pitch.stale.body', 'Forecast data is from the original trip window.') : _t('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.');
      var emptyCta = demoReason === 'api-key'
        ? '<button type="button" class="pg-demo-action" data-wf-demo-action="apikeys">' + _t('widget.pitch.demo.action.apiKey', 'Add API key') + '</button>'
        : '';
      body.innerHTML = '<div class="pg-panel-wrap pg-no-data" role="status" aria-live="polite">' +
        '<div class="pg-empty-title">' + _esc(emptyTitle) + '</div>' +
        '<div class="pg-empty-body">' + _esc(emptyBody) + '</div>' +
        emptyCta +
      '</div>' +
      _renderFullGuideCta();
      _bindFullGuideCta(body);
      return;
    }

    body.innerHTML = _buildPanelHtml(d, demoReason) + _renderFullGuideCta();
    _bindDrawer(body, d);
    _bindFullGuideCta(body);
  }

  // Export PDF (user request 2026-09): the pitch plugin's own export — ONE
  // page through the shared PrintExport.buildPitchPageHtml/openPitchPdf,
  // the same renderer the composed trip summary pack uses. The payload is
  // the live pitch snapshot (score, best depart, wind/rain/temp). Bound
  // against the panel HEAD (the button lives in the inspector chrome, not
  // the body _renderInto replaces).
  function _bindPdfExport(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = slotEl.querySelector('[data-pg-export-pdf]');
    if (!btn || typeof btn.addEventListener !== 'function') return;
    btn.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      try {
        var d = null;
        try { d = _fetchPitchData(_activeFullDay); } catch (_) { d = null; }
        var payload = {
          score: (d && d.score != null) ? d.score : null,
          depart: (d && d.optimalDeparture) || (d && d.departure) || null,
          wind: (d && d.windSpeed != null) ? d.windSpeed : null,
          rain: (d && d.rain != null) ? d.rain : null,
          temp: (d && d.temp != null) ? d.temp : null
        };
        var opened = false;
        if (typeof window !== 'undefined' && window.PrintExport && typeof window.PrintExport.openPitchPdf === 'function') {
          opened = window.PrintExport.openPitchPdf(payload);
        }
        if (!opened && typeof window !== 'undefined' && typeof window.print === 'function') {
          try { window.print(); } catch (_) {}
        }
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.gearpack.pdfHint', 'Use the print dialog to save as PDF.')) || 'Use the print dialog to save as PDF.').replace(/^🖨️\s*/, ''), 'info'); } catch (_) {}
        }
      } catch (_) { /* cosmetic */ }
    });
  }

  // ─── Mount ──────────────────────────────────────────────────────
  // Mark the Pitch Guide as SHOWN for this trip (td_pitch_guide_shown —
  // consumed by atComposeArchiveEntry + the PDF export): the composed PDF
  // only includes the Pitch & Camp Comfort page when the user actually
  // opened the guide (user report: it always exported a pitch section).
  function _pfMarkShown() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('td_pitch_guide_shown', '1');
      }
    } catch (_) { /* best-effort */ }
  }

  function mountPitchFull(slotEl) {
    if (!slotEl) return;
    var pfDraft = (typeof window !== 'undefined' && window.atReadTripDraft) ? window.atReadTripDraft() : null;
    if (pfDraft && !_pfIsOvernightTrip(pfDraft)) {
      if (typeof slotEl === 'object' && slotEl && typeof slotEl.innerHTML === 'string') slotEl.innerHTML = '';
      return;
    }
    _pfMarkShown();
    var body = typeof slotEl.querySelector === 'function' ? slotEl.querySelector('#at-insp-pitch-body') : null;
    if (!body) body = slotEl;
    if (typeof body === 'object' && body && typeof body.innerHTML === 'string') {
      // _renderSkeleton(body) — it renders INTO the body it is handed. Called
      // with no argument it returned undefined, so the mount wrote the literal
      // text "undefined" into the panel for one frame before _renderInto
      // replaced it.
      _renderSkeleton(body);
      // Bind CTA click handler immediately so footer buttons work even if
      // _renderInto is delayed or the skeleton is shown for a frame.
      _bindFullGuideCta(body);
    }
    _renderInto(body);
    _bindPdfExport(slotEl);
  }

  function unmountPitchFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ─── Generic subpanel mount (right-side modal overlay) ──────────
  // Used by openWidgetSubPanel / globalRightInspector.openSubPanel so
  // the full Pitch Guide can appear as a stacked overlay without
  // replacing the inspector content beneath it.
  function mountPitchSubPanel(bodyEl, props) {
    if (!bodyEl) return;
    var pfDraft2 = (typeof window !== 'undefined' && window.atReadTripDraft) ? window.atReadTripDraft() : null;
    if (pfDraft2 && !_pfIsOvernightTrip(pfDraft2)) {
      if (typeof bodyEl === 'object' && bodyEl && typeof bodyEl.innerHTML === 'string') bodyEl.innerHTML = '';
      return;
    }
    _pfMarkShown();
    if (typeof bodyEl === 'object' && bodyEl && typeof bodyEl.innerHTML === 'string') {
      _renderSkeleton(bodyEl); // renders into the body it is handed (see mountPitchFull)
    }
    _renderInto(bodyEl);
    _bindPdfExport(bodyEl);
  }

  function unmountPitchSubPanel(bodyEl) {
    if (bodyEl) bodyEl.innerHTML = '';
  }

  // ─── Template exposure ──────────────────────────────────────────
  // Build a static template string for AT_INSPECTOR_TEMPLATE (runtime-hydrated via mount)
  var HEADER_TEMPLATE = '' +
    '<div class="at-insp-panel" id="at-insp-pitch">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span>' +
        '<span class="at-insp-panel-title">Pitch Guide</span>' +
        '<span class="at-insp-panel-badge">Conditions</span>' +
        '<button type="button" class="pg-export-pdf-btn" data-pg-export-pdf aria-label="' + _esc(_t('widget.pitch.exportPdf', 'Export Pitch Guide as PDF')) + '" title="' + _esc(_t('widget.pitch.exportPdf', 'Export Pitch Guide as PDF')) + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9V4h12v5"></path><rect x="3" y="9" width="18" height="7" rx="2"></rect><path d="M6 16h12v4H6z"></path></svg></button>' +
      '</div>' +
      '<div id="at-insp-pitch-body"></div>' +
    '</div>';

  if (typeof window !== 'undefined') {
    window._computePitchScore = _computePitchScore;
    window.PitchFullTemplate = HEADER_TEMPLATE;
    window.mountPitchFull = mountPitchFull;
    window.unmountPitchFull = unmountPitchFull;
    window.mountPitchSubPanel = mountPitchSubPanel;
    window.unmountPitchSubPanel = unmountPitchSubPanel;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('PitchFull', {
        mount: mountPitchFull,
        unmount: unmountPitchFull
      });
    }
    if (window.globalRightInspector && typeof window.globalRightInspector.registerIfReady === 'function') {
      window.globalRightInspector.registerIfReady('pitch', function () {
        return {
          mount: mountPitchSubPanel,
          unmount: unmountPitchSubPanel
        };
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { HEADER_TEMPLATE, mountPitchFull, unmountPitchFull };
