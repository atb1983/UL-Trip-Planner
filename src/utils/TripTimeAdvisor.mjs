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

  function _parseTimeToMinutes(t) {
    if (!t || typeof t !== 'string') return null;
    var parts = t.split(':');
    if (parts.length < 2) return null;
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return null;
    return (h * 60 + m) % 1440;
  }

  // Convert weather-service sunriseRaw (Unix seconds) to minutes-from-midnight.
  function _rawToMins(raw) {
    if (typeof raw !== 'number') return null;
    return (Math.floor(raw / 60) % 1440);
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
    var activity = (state && state.activity) || '';
    var intensity = (state && state.intensity) || 'mod';
    var highEffort = (activity === 'run' || activity === 'cycle'
      || (activity === 'custom' && intensity === 'high'));
    var buffer = highEffort ? 0 : (hot ? 15 : 60);

    var sun = sunTimes || computeSunTimes(base);
    var sunriseMins = (typeof sun === 'object' && sun.sunrise != null) ? sun.sunrise : sun;
    var sunsetMins = (typeof sun === 'object' && sun.sunset != null) ? sun.sunset : null;
    if (typeof sunriseMins !== 'number') sunriseMins = 380;

    var dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    var recMs = dayStart.getTime() + sunriseMins * 60000 + buffer * 60000;
    var minMs = now.getTime() + 5 * 60 * 1000;
    var sunsetMs = sunsetMins != null ? dayStart.getTime() + sunsetMins * 60000 : null;

    if (recMs < minMs) {
      if (sunsetMs && now.getTime() < sunsetMs - 30 * 60000) {
        recMs = Math.max(minMs, now.getTime());
      } else {
        var tmrw = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
        var sun2 = sunTimes || computeSunTimes(tmrw);
        var sr2 = (typeof sun2 === 'object' && sun2.sunrise != null) ? sun2.sunrise : 380;
        var tmrwStart = new Date(tmrw.getFullYear(), tmrw.getMonth(), tmrw.getDate());
        recMs = tmrwStart.getTime() + sr2 * 60000 + buffer * 60000;
      }
    }

    var isoTime = _fmtTime(sunriseMins + buffer);
    var label = _fmtTime12(sunriseMins + buffer);

    return {
      time: label,
      iso: isoTime,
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
    var returnDate = new Date(dayStart.getTime() + (dur - 1) * 86400000 + sunsetMins * 60000);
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
    formatTime: _fmtTime,
    formatTime12: _fmtTime12,
    parseTimeToMinutes: _parseTimeToMinutes,
    rawToMinutes: _rawToMins,
    recommendedDepart: recommendedDepart,
    recommendedCamp: recommendedCamp,
    recommendedReturn: recommendedReturn,
    recommendedDepartFromRaw: recommendedDepartFromRaw,
    recommendedCampFromRaw: recommendedCampFromRaw,
    recommendedReturnFromRaw: recommendedReturnFromRaw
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
