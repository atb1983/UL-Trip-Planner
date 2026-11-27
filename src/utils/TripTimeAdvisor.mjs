/**
 * TripTimeAdvisor — single source of truth for sunrise/sunset and
 * recommended depart / camp / return times.
 *
 * Consumers: TripDesignerView, BriefingPanel, WeatherTimelineWidget,
 * ActiveTripView. All surfaces must route through here so the numbers
 * never drift.
 *
 * Sun-time inputs:
 *   - "minutes" format: minutes from midnight (e.g. 390 = 06:30).
 *     Used by the internal computeSunTimes() and by BriefingPanel.
 *   - "raw" format: Unix timestamp seconds (weather service sunriseRaw/sunsetRaw).
 *     Used by ActiveTripFullWidget, MissionPlanner, etc.
 *
 * All recommend* helpers accept an optional sunTimes override so callers
 * with real weather data can pass precise sunrise/sunset instead of the
 * deterministic approximation.
 */

var TripTimeAdvisor = (function () {
  'use strict';

  // ── Helpers ────────────────────────────────────────────────────────

  function _fmtTime(mins) {
    var h = Math.floor(mins / 60) % 24;
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  function _fmtTime12(mins) {
    var h = Math.floor(mins / 60) % 24;
    var m = mins % 60;
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ampm;
  }

  // ── TimeFormat — single source of truth for app-wide time formatting ──
  // Prefers the global `window.TimeFormat` (src/utils/TimeFormat.mjs) when
  // available so all surfaces share one implementation and `td_clock_24h` owner.
  var TimeFormat = (function () {
    function _globalTF() {
      try {
        if (typeof window !== 'undefined' && window.TimeFormat) return window.TimeFormat;
      } catch (_) {}
      try {
        if (typeof globalThis !== 'undefined' && globalThis.TimeFormat) return globalThis.TimeFormat;
      } catch (_) {}
      return null;
    }
    var CLOCK_24H_KEY = 'td_clock_24h';
    function is24h() {
      var tf = _globalTF();
      if (tf && typeof tf.is24h === 'function') return tf.is24h();
      try {
        if (typeof window === 'undefined' || !window.localStorage) return true;
        return window.localStorage.getItem(CLOCK_24H_KEY) !== '0';
      } catch (_) { return true; }
    }
    function format(mins) {
      var tf = _globalTF();
      if (tf && typeof tf.formatMinutes === 'function') return tf.formatMinutes(mins);
      return is24h() ? _fmtTime(mins) : _fmtTime12(mins);
    }
    function formatHM(h, m) {
      var tf = _globalTF();
      if (tf && typeof tf.formatHM === 'function') return tf.formatHM(h, m);
      if (is24h()) {
        return String(h % 24).padStart(2, '0') + ':' + String(m).padStart(2, '0');
      }
      var ampm = h >= 12 ? 'PM' : 'AM';
      var h12 = h % 12; if (h12 === 0) h12 = 12;
      return h12 + ':' + String(m).padStart(2, '0') + ' ' + ampm;
    }
    function formatHMS(h, m, s) {
      var tf = _globalTF();
      if (tf && typeof tf.formatHMS === 'function') return tf.formatHMS(h, m, s);
      var mm = String(m).padStart(2, '0');
      var ss = String(s).padStart(2, '0');
      if (is24h()) return String(h % 24).padStart(2, '0') + ':' + mm + ':' + ss;
      var ampm = h >= 12 ? 'PM' : 'AM';
      var h12 = h % 12; if (h12 === 0) h12 = 12;
      return h12 + ':' + mm + ':' + ss + ' ' + ampm;
    }
    function formatHours(decimalHr) {
      var tf = _globalTF();
      if (tf && typeof tf.formatHours === 'function') return tf.formatHours(decimalHr);
      var h = Math.floor(decimalHr) % 24;
      var m = Math.round((decimalHr - Math.floor(decimalHr)) * 60) % 60;
      return formatHM(h, m);
    }
    function formatClock(ms) {
      var tf = _globalTF();
      if (tf && typeof tf.formatClock === 'function') return tf.formatClock(ms);
      if (!ms && ms !== 0) return '';
      var d = new Date(ms);
      return formatHM(d.getHours(), d.getMinutes());
    }
    function formatClockSeconds(ms) {
      var tf = _globalTF();
      if (tf && typeof tf.formatClockSeconds === 'function') return tf.formatClockSeconds(ms);
      if (!ms && ms !== 0) return '';
      var d = new Date(ms);
      return formatHMS(d.getHours(), d.getMinutes(), d.getSeconds());
    }
    return { is24h: is24h, format: format, formatHM: formatHM, formatHMS: formatHMS, formatHours: formatHours, formatClock: formatClock, formatClockSeconds: formatClockSeconds };
  })();

  // ── End TimeFormat ──────────────────────────────────────────────────

  // Reads BOTH clocks this engine hands out: the 24-hour `iso` string
  // ("18:13") and the 12-hour label `recommendedCamp`/`recommendedReturn`
  // return ("6:13 PM"). The meridiem used to be dropped — `parseInt('13 PM')`
  // is 13, so an evening camp read as 06:13, a morning (user report 2026-11-18:
  // the pitch row for the first night was nowhere in the log because its clock
  // landed before the trip started and was folded into "Earlier").
  function _parseTimeToMinutes(t) {
    if (!t || typeof t !== 'string') return null;
    var m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var mins = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(mins)) return null;
    var pm = /p\.?m\.?/i.test(t);
    var am = /a\.?m\.?/i.test(t);
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    return (h * 60 + mins) % 1440;
  }

  // Convert weather-service sunriseRaw (Unix seconds) to minutes-from-midnight.
  function _rawToMins(raw) {
    if (typeof raw !== 'number') return null;
    return (Math.floor(raw / 60) % 1440);
  }

  // ── True sun times for a PLACE (not just a date) ────────────────────
  /**
   * Sunrise/sunset for a latitude, longitude and date, as minutes from LOCAL
   * midnight. NOAA declination + hour angle, then the two corrections that turn
   * the solar answer into a clock reading:
   *   - the sun's solar noon at a given longitude is 12:00 LOCAL SOLAR time, so
   *     the longitude term shifts it into the zone (15° west = one hour later);
   *   - the zone offset converts that into the clock the user is reading.
   * Without both terms the result is UTC/solar time — which is how the Trip
   * Designer's Environment card and the Skyline widget came to report
   * 05:55/18:05 while the topbar weather pill (which applied them inline) said
   * 08:10/20:20 for the same place and day (user report).
   *
   * `tzOffsetHours` defaults to the device offset for `date`; pass the place's
   * known offset (e.g. a weather provider's `timezone_offset`) when planning
   * somewhere in another zone. Returns minutes, nulls in polar cases, and the
   * polarDay/polarNight flags so callers do not read a wrapped 0:00 as dawn.
   */
  function sunTimesFor(lat, lon, date, tzOffsetHours) {
    // Realm-safe date check: `instanceof Date` is false for a Date built in
    // another realm (a vm sandbox in the tests, an iframe in the app), which
    // silently substituted TODAY for the requested day.
    var d = (date && typeof date.getTime === 'function' && !isNaN(date.getTime())) ? date : new Date();
    var latDeg = (typeof lat === 'number' && isFinite(lat)) ? lat : 40;
    var lonDeg = (typeof lon === 'number' && isFinite(lon)) ? lon : 0;
    var rad = Math.PI / 180;
    var doy = _dayOfYear(d);
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (doy + 10));
    var cosHA = -Math.tan(latDeg * rad) * Math.tan(decl * rad);
    if (cosHA < -1) return { sunrise: null, sunset: null, polarDay: true, polarNight: false };
    if (cosHA > 1) return { sunrise: null, sunset: null, polarDay: false, polarNight: true };
    var haHours = (Math.acos(cosHA) / rad) / 15;
    var tz = (typeof tzOffsetHours === 'number' && isFinite(tzOffsetHours))
      ? tzOffsetHours
      : -d.getTimezoneOffset() / 60;
    var shift = tz - lonDeg / 15;
    return {
      sunrise: _wrapMinutes(Math.floor((12 - haHours + shift) * 60)),
      sunset: _wrapMinutes(Math.floor((12 + haHours + shift) * 60)),
      polarDay: false,
      polarNight: false
    };
  }

  /** Minutes since midnight, wrapped into one day (a 25:40 sunset is 1:40 the
   *  next morning, not a negative reading). */
  function _wrapMinutes(mins) {
    return ((mins % 1440) + 1440) % 1440;
  }

  // ── Sun times (deterministic sine-wave approximation) ──────────────

  function computeSunTimes(date) {
    try {
      var start = new Date(date.getFullYear(), 0, 0);
      var diff = date - start;
      var dayOfYear = Math.floor(diff / 86400000);
      var season = Math.sin((dayOfYear - 80) / 365 * 2 * Math.PI);
      var sunrise = Math.round(6 * 60 + 30 - season * 75);
      var sunset = Math.round(19 * 60 + 30 + season * 90);
      return { sunrise: sunrise, sunset: sunset };
    } catch (_) {
      return { sunrise: 6 * 60 + 20, sunset: 19 * 60 + 46 };
    }
  }

  // ── Civil twilight (PR-TF.6) ──────────────────────────────────────
  // Civil twilight runs from when the sun sets until it sits ~6° below the
  // horizon (and the symmetric window before sunrise). Deterministic
  // approximation consistent with the sine-model sun times used across the
  // app: civil dusk ≈ sunset + CIVIL_OFFSET, civil dawn ≈ sunrise − offset,
  // where the offset scales modestly with the day's twilight span. Surface
  // consumers (SkytimePanel) can call civilTwilightWindow(date) to get both
  // endpoints, or civilTwilightCountdown(date) for the live "time until /
  // since" readout.

  var CIVIL_BASE_OFFSET = 36;   // minutes past sunset / before sunrise

  // Offset grows slightly when the sun path is more oblique high in summer,
  // shrinks near the equinoxes — a small fidelity improvement without
  // needing a full solar-position solver.
  function _civilOffset(dayOfYear) {
    var season = Math.sin((dayOfYear - 80) / 365 * 2 * Math.PI);
    // 32 min at equinox, ~40 min at solstice.
    return Math.round(CIVIL_BASE_OFFSET + season * 4);
  }

  function _dayOfYear(date) {
    var start = new Date(date.getFullYear(), 0, 0);
    return Math.floor((date - start) / 86400000);
  }

  /**
   * Right edge of the civil-twilight window for a date.
   * @returns minutesFromMidnight for civil dawn (start of day) and civil dusk
   *          (end of daylight). Falls back to the app's sine-model sun times.
   */
  function civilTwilightWindow(date, sunTimes) {
    var base = (typeof date === 'object' && date.getTime) ? date : new Date();
    var sun = sunTimes || computeSunTimes(base);
    var offset = _civilOffset(_dayOfYear(base));
    var sunriseMins = (typeof sun === 'object' && sun.sunrise != null) ? sun.sunrise : 380;
    var sunsetMins = (typeof sun === 'object' && sun.sunset != null) ? sun.sunset : 1170;
    return {
      dawnStartMinutes: sunriseMins - offset, // civil dawn begins before sunrise
      dawnMinutes: sunriseMins - offset,      // alias
      duskMinutes: sunsetMins + offset,       // civil dusk ends after sunset
      sunriseMinutes: sunriseMins,
      sunsetMinutes: sunsetMins
    };
  }

  /**
   * Live civil-twilight status: is it dawn, day, dusk, or night right now,
   * and how far from the next twilight boundary (minutes + human label).
   *
   * @param {Date} [now]
   * @param {object} [sunTimes] optional { sunrise, sunset } minutes override
   * @returns {{ phase: 'dawn'|'day'|'dusk'|'night', minsToDusk, minsToDawn,
   *            label, cssClass }}
   */
  function civilTwilightCountdown(now, sunTimes) {
    var base = (typeof now === 'object' && now.getTime) ? now : new Date();
    var win = civilTwilightWindow(base, sunTimes);
    var mins = base.getHours() * 60 + base.getMinutes();

    var inDawn = mins >= win.dawnMinutes && mins < win.sunriseMinutes;
    var inDay = mins >= win.sunriseMinutes && mins <= win.sunsetMinutes;
    var inDusk = mins > win.sunsetMinutes && mins <= win.duskMinutes;

    var phase, minsToDusk = null, minsToDawn = null;
    if (inDay) {
      phase = 'day';
      minsToDusk = win.duskMinutes - mins;
    } else if (inDusk) {
      phase = 'dusk';
      minsToDusk = win.duskMinutes - mins;
      // next dawn is tomorrow morning
      minsToDawn = (24 * 60 - mins) + win.dawnMinutes;
    } else if (inDawn) {
      phase = 'dawn';
      minsToDusk = (win.sunsetMinutes - mins) + 0;
      minsToDawn = win.sunriseMinutes - mins;
    } else {
      // night
      phase = 'night';
      minsToDusk = (24 * 60 - mins) + win.duskMinutes; // reference: next dusk (for the chart)
      minsToDawn = (24 * 60 - mins) + win.dawnMinutes;
    }

    // Human label centering the most useful next boundary for trail safety.
    var label, cssClass;
    if (phase === 'day') {
      label = _tt('tripTime.countdown.day', 'Civil twilight in {time} — wrap up the trail before full dark').replace('{time}', _fmtDuration(minsToDusk));
      cssClass = 'sky-tw-countdown--day';
    } else if (phase === 'dusk') {
      label = _tt('tripTime.countdown.dusk', "It's civil twilight — {time} of usable light left").replace('{time}', _fmtDuration(minsToDusk));
      cssClass = 'sky-tw-countdown--dusk';
    } else if (phase === 'dawn') {
      label = _tt('tripTime.countdown.dawn', 'Civil dawn — first light in {time}').replace('{time}', _fmtDuration(minsToDawn));
      cssClass = 'sky-tw-countdown--dawn';
    } else {
      label = _tt('tripTime.countdown.night', 'Full dark now — next light in {time}').replace('{time}', _fmtDuration(minsToDawn));
      cssClass = 'sky-tw-countdown--night';
    }

    return { phase: phase, minsToDusk: minsToDusk, minsToDawn: minsToDawn, label: label, cssClass: cssClass };
  }

  function _tt(key, fallback) {
    try { if (typeof window !== 'undefined' && window.globalT) { var v = window.globalT(key, fallback); if (v && v !== key) return v; } } catch (_) {}
    return fallback;
  }

  function _fmtDuration(n) {
    n = typeof n === 'number' ? Math.max(0, Math.round(n)) : 0;
    var h = Math.floor(n / 60);
    var m = n % 60;
    var hUnit = _tt('tripTime.duration.h', 'h');
    var mUnit = _tt('tripTime.duration.min', 'min');
    if (h > 0) return h + ' ' + hUnit + ' ' + m + ' ' + mUnit;
    return m + ' ' + mUnit;
  }

  // ── The trip's effort grade and its departure buffer ──────────────────
  //
  // Both come from the ONE shared module (js/services/EffortGrade.mjs via its
  // window bridge), which this file used to re-implement: it derived
  // `highEffort` from the raw `state.intensity` mirror (so a custom activity
  // graded High through `customIntensity` read as low-effort here and got the
  // 60-minute buffer instead of starting at first light) and carried its own
  // copy of the 0 / 15 / 60 buffer rule that js/views/trip-designer/activity.mjs
  // states for the designer's own chip. One rule, one answer, both surfaces.
  //
  // A partial boot without the bridge degrades to the resolver's own defaults
  // (not-high → the full daylight buffer) rather than guessing from the
  // activity, so the advice never contradicts a bridge-loaded surface.
  function _effortApi() {
    try {
      var g = (typeof window !== 'undefined') ? window.EffortGrade : null;
      if (g && typeof g.isHighEffort === 'function') return g;
    } catch (_) { /* not loaded */ }
    return null;
  }

  /**
   * The tier that starts AT first light. That is EffortGrade's TOP tier
   * (`veryHigh`, i.e. a run); `high` is the middle tier (cycle) since the
   * promotion, and it keeps a daylight buffer. Asking `isHighEffort` here graded
   * a run as not-high while the buffer it reads said 0 — the advice then
   * recommended sunrise for the wrong reason.
   */
  function _isHighEffort(state) {
    var g = _effortApi();
    if (!g) return false;
    if (typeof g.isVeryHighEffort === 'function') return !!g.isVeryHighEffort(state);
    return !!g.isHighEffort(state);
  }

  function _sunriseBuffer(state, hot) {
    var g = _effortApi();
    return g ? g.sunriseBufferMinutes(state, { hot: hot }) : (hot ? 15 : 60);
  }

  // ── Recommended depart (sunrise-aware, activity-aware, heat-aware) ──

  function recommendedDepart(state, sunTimes) {
    var now = new Date();
    var base = (state && state.startDate) ? new Date(state.startDate) : now;
    if (isNaN(base.getTime())) base = now;

    var temp = null;
    try {
      if (typeof window !== 'undefined' && window.__tdLastWeatherData &&
          typeof window.__tdLastWeatherData.temp === 'number') {
        temp = window.__tdLastWeatherData.temp;
      }
    } catch (_) {}

    var hot = (temp !== null && temp >= 28);
    var highEffort = _isHighEffort(state);
    var buffer = _sunriseBuffer(state, hot); // minutes after sunrise

    var sun = sunTimes || computeSunTimes(base);
    var sunriseMins = (typeof sun === 'object' && sun.sunrise != null) ? sun.sunrise : sun;
    var sunsetMins = (typeof sun === 'object' && sun.sunset != null) ? sun.sunset : null;
    if (typeof sunriseMins !== 'number') sunriseMins = 380;

    var dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    var idealMs = dayStart.getTime() + sunriseMins * 60000 + buffer * 60000;
    var sunsetMs = sunsetMins != null ? dayStart.getTime() + sunsetMins * 60000 : null;
    var nowMs = now.getTime();
    // THE RECOMMENDED INSTANT, returned as a real clock (user report 2026-11-20):
    // the dawn window while it is still ahead, otherwise the trip's OWN planned
    // start. It used to clamp `recMs` to `now + 5 min` and then format the ISO
    // from `sunrise + buffer` anyway, so the clamp was dead and the answer was a
    // pre-trip dawn — the on-trail log dropped its Best start row for falling
    // before the trip, while the forecast timeline re-pinned the same row to the
    // wall clock. A surface may not invent a moving minute: two of them rendered
    // four minutes apart then stated two different "best" times.
    var recMs = idealMs;
    if (idealMs < nowMs) {
      if (sunsetMs != null && nowMs >= sunsetMs - 30 * 60000) {
        // The day is over: the next dawn is the only advice left.
        var tmrw = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
        var sun2 = sunTimes || computeSunTimes(tmrw);
        var sr2 = (typeof sun2 === 'object' && sun2.sunrise != null) ? sun2.sunrise : 380;
        var tmrwStart = new Date(tmrw.getFullYear(), tmrw.getMonth(), tmrw.getDate());
        recMs = tmrwStart.getTime() + sr2 * 60000 + buffer * 60000;
      } else {
        // Daylight left but the window is behind us: state the plan's own clock
        // ("as soon as you are ready"), the one value every surface can agree on.
        recMs = Math.max(base.getTime(), idealMs);
      }
    }
    var recDate = new Date(recMs);
    var recMins = recDate.getHours() * 60 + recDate.getMinutes();

    return {
      time: _fmtTime12(recMins),
      iso: _fmtTime(recMins),
      reason: _departReason(buffer, hot, highEffort, temp)
    };
  }

  function _departReason(buffer, hot, highEffort, temp) {
    if (highEffort && buffer === 0) {
      return hot
        ? 'Start at sunrise to beat the midday heat — effort generates body heat.'
        : 'Start at sunrise — high-effort activity generates body heat.';
    }
    if (hot && buffer === 15) {
      return 'Start 15 min after sunrise to avoid peak heat.';
    }
    return 'Start after sunrise for full daylight.';
  }

  // ── Recommended camp / return ──────────────────────────────────────

  function recommendedCamp(startDate, sunTimes) {
    if (!startDate || isNaN(startDate.getTime())) return '06:00 PM';
    var sun = sunTimes || computeSunTimes(startDate);
    var sunsetMins = (typeof sun === 'object' && sun.sunset != null) ? sun.sunset : (typeof sun === 'number' ? sun : 1170);
    var dayStart = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    var camp = new Date(dayStart.getTime() + sunsetMins * 60000);
    return _fmtTime12(camp.getHours() * 60 + camp.getMinutes());
  }

  function recommendedReturn(draft, startDate, sunTimes) {
    var dur = (draft && typeof draft.durationDays === 'number') ? draft.durationDays : 1;
    if (!startDate || isNaN(startDate.getTime())) return '06:00 PM';
    var sun = sunTimes || computeSunTimes(startDate);
    var sunsetMins = (typeof sun === 'object' && sun.sunset != null) ? sun.sunset : (typeof sun === 'number' ? sun : 1170);
    var dayStart = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    // WHOLE days (user report 2026-11-20): `(dur - 1)` is a FRACTION for any
    // plan that stores hours — a 1.1-day trip added 2h24m to the sunset and the
    // on-trail log advertised "Best return 20:36" against the forecast
    // timeline's own 18:0x. The last day is a calendar question, and
    // `tdTripEndDate` already answers it with Math.round; the return uses the
    // same count so the two rules cannot state different evenings.
    var dayOffset = Math.max(0, Math.round(dur) - 1);
    var returnDate = new Date(dayStart.getTime() + dayOffset * 86400000 + sunsetMins * 60000);
    return _fmtTime12(returnDate.getHours() * 60 + returnDate.getMinutes());
  }

  // ── Weather-data convenience: pass sunriseRaw/sunsetRaw directly ───

  function recommendedDepartFromRaw(state, sunriseRaw) {
    var mins = _rawToMins(sunriseRaw);
    if (mins == null) mins = 380;
    return recommendedDepart(state, { sunrise: mins, sunset: mins + 660 });
  }

  function recommendedCampFromRaw(startDate, sunsetRaw) {
    var mins = _rawToMins(sunsetRaw);
    if (mins == null) mins = 1170;
    return recommendedCamp(startDate, { sunset: mins });
  }

  function recommendedReturnFromRaw(draft, startDate, sunsetRaw) {
    var mins = _rawToMins(sunsetRaw);
    if (mins == null) mins = 1170;
    return recommendedReturn(draft, startDate, { sunset: mins });
  }

  // ── Public API ─────────────────────────────────────────────────────

  return {
    computeSunTimes: computeSunTimes,
    sunTimesFor: sunTimesFor,
    formatTime: _fmtTime,
    formatTime12: _fmtTime12,
    formatTimeFromHours: TimeFormat.formatHours,
    parseTimeToMinutes: _parseTimeToMinutes,
    rawToMinutes: _rawToMins,
    TimeFormat: TimeFormat,
    recommendedDepart: recommendedDepart,
    recommendedCamp: recommendedCamp,
    recommendedReturn: recommendedReturn,
    recommendedDepartFromRaw: recommendedDepartFromRaw,
    recommendedCampFromRaw: recommendedCampFromRaw,
    recommendedReturnFromRaw: recommendedReturnFromRaw,
    civilTwilightWindow: civilTwilightWindow,
    civilTwilightCountdown: civilTwilightCountdown,
    dayOfYear: _dayOfYear
  };
})();

// Bridge: legacy include-pipeline consumers (TripDesignerView,
// BriefingPanel, WeatherTimelineWidget, ActiveTripFullWidget) read
// through window.TripTimeAdvisor.
if (typeof window !== 'undefined') {
  window.TripTimeAdvisor = TripTimeAdvisor;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TripTimeAdvisor;
}
