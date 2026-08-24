/**
 * BriefingPanel.mjs — inspector-slote panel for the 📋 Briefing rail tab.
 * ======================================================================
 *
 * Shows a comprehensive trip briefing in the right inspector slot:
 *   1. Route Map       — origin → destination with distance/duration
 *   2. Sun             — sunrise/sunset for trip start date
 *   3. Start Conditions— min/max temp, feels-like, wind, condition
 *   4. Lunar & Celestial— moon phase & illumination, best stargazing night
 *   5. Quick Risks     — severity-badged advisories (HIGH/MED/LOW)
 *
 * Has an overview → detail drill-down pattern (detail view replaces
 * overview when a section is tapped, back button returns to overview).
 *
 * Reads trip draft from localStorage (td_shell_designer_draft) and
 * enriches with live weather + lunar data when available.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Panel contract: { mount(slotEl, props), unmount(), refresh() }
 */

var BRIEFING_PANEL_ID = 'briefing';

// ── Helpers ──────────────────────────────────────────────────────────────

// HTML-text escape for user-controlled values crossing into innerHTML
// (the recommended-times row escapes depart/camp strings — a draft
// date/time can carry arbitrary text).
function _brEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _brReadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (d && typeof d === 'object' && d.origin) return d;
  } catch (_) {}
  return null;
}

/**
 * Extract coordinates for the briefing, prioritising:
 *   1. Trip draft originLat / originLon (explicit fields)
 *   2. Trip draft origin parsed as "lat, lon" string
 *   3. Home location from localStorage (fallback)
 */
function _brReadCoords() {
  // Try trip draft's explicit lat/lon fields first.
  var draft = _brReadDraft();
  if (draft) {
    if (typeof draft.originLat === 'number' && typeof draft.originLon === 'number') {
      return { lat: draft.originLat, lon: draft.originLon };
    }
    // Try parsing origin as "lat, lon" string.
    if (typeof draft.origin === 'string') {
      var m = draft.origin.match(/^(-?\d{1,2}\.?\d*)\s*[,;\s]\s*(-?\d{1,3}\.?\d*)$/);
      if (m) {
        var lat = parseFloat(m[1]);
        var lon = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lon)) return { lat: lat, lon: lon };
      }
    }
  }
  // Fall back to home coordinates.
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}

// Format trip duration — delegate to the canonical tdFormatDuration (sub-24h
// durations render as hours, e.g. 0.1 days → "2h"). Self-contained fallback
// mirrors it so the panel works before the designer bridge loads (same
// pattern as _brFormatLocation / tdFormatLocation).
function _brFormatDuration(days) {
  if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function') {
    return window.tdFormatDuration(days);
  }
  if (typeof days !== 'number' || days <= 0) return '';
  if (days < 1) return Math.round(days * 24) + 'h';
  return days + 'd';
}

function _brFormatLocation(value, fallback) {
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    return window.tdFormatLocation(value, fallback);
  }
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) return lat.toFixed(2) + ', ' + lon.toFixed(2);
  }
  return s;
}

// Simple haversine for distance display
function _brHaversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var toRad = function (deg) { return deg * Math.PI / 180; };
  var dLat = toRad(lat2 - lat1);
  var dLon = toRad(lon2 - lon1);
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
          Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Compute sunrise/sunset (approx) for a given date + coords
function _brSunTimes(lat, lon, date) {
  try {
    var rad = Math.PI / 180;
    var start = new Date(date.getFullYear(), 0, 0);
    var dayOfYear = Math.floor((date - start) / 86400000);
    var decl = -23.45 * Math.cos(rad * 360 / 365 * (dayOfYear + 10));
    var latRad = lat * rad;
    var declRad = decl * rad;
    var cosHA = -Math.tan(latRad) * Math.tan(declRad);
    var haHours;
    if (cosHA < -1) haHours = 0;
    else if (cosHA > 1) haHours = 12;
    else haHours = Math.acos(cosHA) / rad / 15;
    var tzOffset = -date.getTimezoneOffset() / 60;
    var sunriseH = 12 - haHours + (tzOffset - lon / 15);
    var sunsetH = 12 + haHours + (tzOffset - lon / 15);
    var fmt = function (h) {
      while (h < 0) h += 24; while (h >= 24) h -= 24;
      var hours = Math.floor(h);
      var mins = Math.round((h - hours) * 60);
      return (hours < 10 ? '0' : '') + hours + ':' + (mins < 10 ? '0' : '') + mins;
    };
    var daylightH = sunsetH - sunriseH;
    if (daylightH < 0) daylightH += 24;
    var dh = Math.floor(daylightH);
    var dm = Math.round((daylightH - dh) * 60);
    return {
      sunrise: fmt(sunriseH),
      sunset: fmt(sunsetH),
      daylight: dh + 'h ' + dm + 'm'
    };
  } catch (_) {
    return { sunrise: '--:--', sunset: '--:--', daylight: '--' };
  }
}

// Compute lunar phase for a given date
function _brMoonPhase(date) {
  try {
    var ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    var tripMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var daysSince = (tripMs - ref) / 86400000;
    var frac = ((daysSince / 29.53059) % 1 + 1) % 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
                 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    var idx = Math.round(frac * 8) % 8;
    var illumination = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
    return { phaseName: names[idx], illumination: illumination, fraction: frac };
  } catch (_) {
    return { phaseName: '--', illumination: 0, fraction: 0 };
  }
}

// Try to get weather data
function _brGetWeather(lat, lon) {
  if (lat == null || lon == null) return null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      var wd = window.__tdWeatherService.getWeatherData({ lat: lat, lon: lon }, false, 'live');
      if (wd && wd.current) return wd.current;
    }
  } catch (_) {}
  return null;
}

// User request: the Start Conditions card now also shows the recommended
// depart + recommended return (or camp for overnight trips). Times derive
// from the draft only — the briefing panel doesn't carry hourly data, so
// we use a stable heuristic that pairs well with the rest of the card:
//
//   • Recommended Depart = startDate's HH:MM (or 06:30 AM when unset)
//   • Recommended Return = end-of-day (18:00) of the last day for
//     day / multi-day trips
//   • Recommended Camp   = end-of-day (18:00) of the start day when the
//     draft is overnight (one push, then you sleep under tarp/tent)
//
// Returns an empty string when the card is suppressed (no draft at all)
// so the caller can drop it cleanly.
function _brRenderRecommendedTimesHtml(draft, startDate) {
  if (!draft) return '';
  var isOvernight = !!(draft.overnight || draft.isOvernight || draft.durationType === 'overnight');
  var depart = _brFormatTimeOfDay(startDate) || '06:30 AM';
  var recTime = '';
  var recLabel = '';
  if (isOvernight) {
    recLabel = 'Recommended Camp';
    recTime = _brCampTimeFromStart(startDate);
  } else {
    recLabel = 'Recommended Return';
    recTime = _brReturnTimeFromDraft(draft, startDate);
  }
  if (!recTime) return '';
  return ''
    + '<div class="br-cond-times">'
    +   '<div class="br-cond-time">'
    +     '<span class="br-cond-time-ico" aria-hidden="true">🚀</span>'
    +     '<span class="br-cond-time-lbl">Recommended Depart</span>'
    +     '<span class="br-cond-time-val">' + _brEsc(depart) + '</span>'
    +   '</div>'
    +   '<div class="br-cond-time">'
    +     '<span class="br-cond-time-ico" aria-hidden="true">' + (isOvernight ? '⛺' : '↩️') + '</span>'
    +     '<span class="br-cond-time-lbl">' + recLabel + '</span>'
    +     '<span class="br-cond-time-val">' + _brEsc(recTime) + '</span>'
    +   '</div>'
    + '</div>';
}

function _brFormatTimeOfDay(date) {
  if (!date || isNaN(date.getTime())) return '';
  try {
    var h = date.getHours();
    var m = date.getMinutes();
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + (m < 10 ? '0' + m : m) + ' ' + ampm;
  } catch (_) { return ''; }
}

// Recommended Camp = end of hiking day on day 1 of an overnight trip.
// Delegates to TripTimeAdvisor so the sunset-adjusted rule is consistent
// with TripDesigner + ActiveTrip + WeatherTimeline.
function _brCampTimeFromStart(startDate) {
  try {
    return window.TripTimeAdvisor.recommendedCamp(startDate);
  } catch (_) {}
  if (!startDate || isNaN(startDate.getTime())) return '06:00 PM';
  var camp = new Date(startDate.getTime() + 12 * 3600 * 1000);
  return _brFormatTimeOfDay(camp) || '06:00 PM';
}

// Recommended Return = end of last hiking day for day / multi-day trips.
// Delegates to TripTimeAdvisor for consistent sunset-adjusted end-of-day.
function _brReturnTimeFromDraft(draft, startDate) {
  try {
    return window.TripTimeAdvisor.recommendedReturn(draft, startDate);
  } catch (_) {}
  var dur = (draft && typeof draft.durationDays === 'number') ? draft.durationDays : 1;
  if (!startDate || isNaN(startDate.getTime())) return '06:00 PM';
  var returnDate = new Date(startDate.getTime() + (dur - 1) * 86400000 + 12 * 3600 * 1000);
  return _brFormatTimeOfDay(returnDate) || '06:00 PM';
}

// Derive advisories from draft
function _brDeriveAdvisories(draft) {
  if (!draft) return [];
  var intensity = draft.intensity || 'mod';
  var month = null;
  try {
    if (draft.startDate) {
      var parts = String(draft.startDate).split('T');
      var ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
      if (ymd.length >= 2) month = ymd[1];
    }
  } catch (_) {}
  var crew = draft.crew || 'solo';
  var out = [];

  if (intensity === 'high') {
    out.push({ icon: '🚩', label: 'High wind on ridges', severity: 'high' });
  } else if (intensity === 'mod') {
    out.push({ icon: '🌬️', label: 'Moderate gusts forecast', severity: 'med' });
  } else {
    out.push({ icon: '🌤', label: 'Mild conditions', severity: 'low' });
  }

  if (month && (month === 12 || month <= 2)) {
    out.push({ icon: '⚠️', label: 'Black-ice risk on trail', severity: 'high' });
  } else if (month && (month >= 3 && month <= 5)) {
    out.push({ icon: '🌊', label: 'Spring runoff — high creek crossings', severity: 'med' });
  } else if (month && (month >= 6 && month <= 9)) {
    out.push({ icon: '☀️', label: 'UV exposure peak hours', severity: 'med' });
  } else {
    out.push({ icon: '❄️', label: 'Cold snap possible at elevation', severity: 'med' });
  }

  if (draft.durationDays >= 5) {
    out.push({ icon: '🎒', label: 'Multi-day resupply planning', severity: 'low' });
  }
  if (crew === 'team' || crew === 'group') {
    out.push({ icon: '🐻', label: 'Bear canister required', severity: 'med' });
  }

  return out.slice(0, 4);
}

// User request: the Quick Risks card must show the SAME hazard list as
// the review-hazards dialog (atReviewHazards in ActiveTripView): the
// canonical atDeriveAdvisories seam over the live trip draft, filtered to
// the high (serious) + med (advisory) tiers, deduped by title. When that
// seam is unavailable it falls back to the Trip Insights & Warnings
// widget's derivation (window.InsightsWidgetAdvisories), then to the
// local heuristic below. Every fallback produces the same {icon,label,
// severity} shape so the card can never render an empty list when hazards
// exist.
function _brSeverityFromIcon(icon) {
  // Keep in sync with advisorySeverity in InsightsWidget.mjs — the
  // canonical classifier for InsightsWidgetAdvisories consumers.
  var i = String(icon || '');
  if (/🚩|⚠️|❄️|🐻|🧊|🌡️|🌧️|🌡/.test(i)) return 'high';
  if (/💡|☁️|🌤/.test(i)) return 'low';
  return 'med';
}

function _brResolveRisks(draft) {
  var out = [];
  var seen = {};
  var push = function (a) {
    if (!a) return;
    var sev = a.severity;
    if (sev !== 'high' && sev !== 'med') return;
    var t = String(a.title || a.label || '').trim();
    if (!t || seen[t]) return;
    seen[t] = true;
    out.push({ icon: a.icon || (sev === 'high' ? '🚩' : '⚠️'), label: t, severity: sev });
  };
  try {
    // Same source as the review dialog: canonical AT advisory derivation.
    if (typeof window !== 'undefined' && typeof window.atDeriveAdvisories === 'function' &&
        typeof window.atReadTripDraft === 'function') {
      var adv = window.atDeriveAdvisories(window.atReadTripDraft());
      if (Array.isArray(adv)) {
        for (var i = 0; i < adv.length; i++) push(adv[i]);
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through to the Insights seam */ }
  try {
    if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories &&
        typeof window.InsightsWidgetAdvisories.derive === 'function') {
      var wData = null;
      if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
        try { wData = window.InsightsWidgetAdvisories.fetch(draft); } catch (_) {}
      }
      var adv2 = window.InsightsWidgetAdvisories.derive(draft, wData);
      if (Array.isArray(adv2)) {
        for (var j = 0; j < adv2.length; j++) {
          push({ title: adv2[j].title, icon: adv2[j].icon, severity: _brSeverityFromIcon(adv2[j].icon) });
        }
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through to the local heuristic */ }
  var local = _brDeriveAdvisories(draft);
  for (var k = 0; k < local.length; k++) push(local[k]);
  return out;
}

// Weather-only hazards for the Quick Risks card when the insights plugin
// is OFF (user request): factual weather safety (Wind/Cold/UV/Rain) is
// core trip safety and must surface even without the insights plugin — but
// without the insights widget/score and without insights narrative ("the
// only thing is that we don't have the trip insights widget nor the score.
// so don't mention features from that plugin if it is disabled"). Mirrors
// the ActiveTripView hero hazard chips (WX_THRESH) + the same weather seam
// so the briefing and the hero can never disagree.
var _BR_WX_THRESH = { WIND: 30, RAIN: 30, COLD: 2, UV: 8 };
function _brWeatherRisks(draft) {
  var out = [];
  try {
    if (typeof window === 'undefined' || !window.__tdWeatherService ||
        typeof window.__tdWeatherService.getWeatherData !== 'function') return out;
    var origin = (draft && draft.origin) || 'Mock City';
    var fcSource = (draft && draft.forecastSource) || 'live';
    var wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
    var cur = (wData && wData.current) ? wData.current : null;
    if (!cur) return out;
    var wind = cur.wind != null ? Math.round(cur.wind) : null;
    var temp = cur.temp != null ? Math.round(cur.temp) : null;
    if (wind != null && wind >= _BR_WX_THRESH.WIND) {
      out.push({ icon: '🚩', label: 'High winds — gust risk on exposed ridges', severity: 'high' });
    }
    if (temp != null && temp <= _BR_WX_THRESH.COLD) {
      out.push({ icon: '❄️', label: 'Multi-day cold snap — pack warm layers', severity: 'high' });
    }
    if (cur.uvi != null && cur.uvi >= _BR_WX_THRESH.UV) {
      out.push({ icon: '☀️', label: 'High UV at altitude — use SPF 50+', severity: 'med' });
    }
    if (cur.rain != null && cur.rain >= _BR_WX_THRESH.RAIN) {
      out.push({ icon: '🌧️', label: 'Rain likely — pack the shell', severity: 'high' });
    }
  } catch (e) { /* never block the briefing render on weather issues */ }
  return out;
}

function _brSeverityClass(s) {
  if (s === 'high') return 'color:var(--critical, #ef4444);background:rgba(239,68,68,0.06)';
  if (s === 'med')  return 'color:var(--warning, #f59e0b);background:rgba(245,158,11,0.06)';
  return 'color:var(--accent);background:rgba(6,182,212,0.06)';
}

function _brSeverityBadge(s) {
  if (s === 'high') return 'HIGH';
  if (s === 'med')  return 'MED';
  return 'LOW';
}
function _brSeverityColor(s) {
  if (s === 'high') return 'var(--critical, #ef4444)';
  if (s === 'med')  return 'var(--warning, #f59e0b)';
  return 'var(--accent)';
}

// ── Trip Prep companion card ───────────────────────────────────────────
// Same data seams as TripPrepWidget.mjs: phase from atDeriveTripState
// (canonical seam first, legacy mission flags fallback), gear from
// td_gear_checklist, milestone from draft.startDate + durationDays. The
// card renders the READINESS state the widget shows, so the side briefing
// and the Focus-grid widget can never disagree on the phase/readiness.

function _brTripPrepPhase() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    var isComplete = !!(window.isMissionCompleted === true ||
      (window.localStorage && window.localStorage.getItem('mission_completed_at')));
    if (isComplete) return 'wrap';
    var isLocked = !!(window.isMissionLocked === true ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')));
    if (isLocked) return 'active';
  } catch (_) {}
  return 'prep';
}

function _brTripPrepGear() {
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0 };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0 };
    var packed = 0;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) packed++; }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length };
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) if (data[keys[k]]) packed++;
    return { packed: packed, total: keys.length };
  } catch (_) { return { packed: 0, total: 0 }; }
}

function _brTripPrepDaysLeft(iso) {
  if (!iso) return null;
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return null;
    var diff = ms - Date.now();
    if (diff <= 0) return 0;
    return Math.max(1, Math.round(diff / 86400000));
  } catch (_) { return null; }
}

// Trip weather data — mirrors TripPrepWidget.readWeatherData (same service
// seam + plugin gate) so the weather pillar verdict matches the widget's.
function _brTripWeatherData(draft) {
  try {
    if (!_isPluginEnabled('weather')) return null;
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor));
    if (ws && typeof ws.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src) || null;
    }
  } catch (_) {}
  return null;
}

function _brPeakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function _brEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

// Active crew composition (humans + pets) — the same crew lists and
// `type:'partner'` convention as TripPrepWidget.readCrewMembers, so the card
// and the widget's crew-aware suggestions never disagree (spec §4.2 crew_pets
// / crew_size rules).
function _brCrewStats() {
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  var humans = 0, pets = 0;
  if (Array.isArray(members)) {
    for (var i = 0; i < members.length; i++) {
      var cm = members[i];
      if (!cm || cm.isActive === false) continue;
      if (cm.type === 'partner') pets++; else humans++;
    }
  }
  return { humans: humans, pets: pets };
}

// ── Trip Prep readiness verdict ─────────────────────────────────────────
// Mirrors TripPrepWidget.buildReadiness EXACTLY (5 pillars: Route & Timing,
// Weather Window, Gear, Campsite Pitch, Crew & SOS; plugin-off pillars are
// n/a and excluded) so the briefing card and the widget can never disagree
// on the %. ALSO synthesizes the single highest-priority UNDONE pillar as
// the "top blocker" line — the widget drives the interactive suggestions;
// the briefing card answers "what's holding me back?" in one line. Blocker
// priority follows the widget's RULE_PRIORITIES tiers: route (start passed)
// → gear → crew → pitch → weather.
function _brTripPrepReadiness(draft, gear) {
  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var wData = _brTripWeatherData(draft);
  var wind = _brPeakWind(wData);
  var contact = _brEmergencyContact();
  // Serious (RED) hazards awaiting acknowledgement — same seam as the hero
  // CTA and the widget's weather pillar, so the card never claims 100%
  // while the review gate is open.
  var hazNeedAck = _brHazardsNeedAck();
  var pillars = [
    // Route & Timing (blocking: a passed start date blocks departure)
    { icon: '🚀', label: 'Start date passed — update it', done: hasRoute && !startPassed, na: false },
    // Gear Checklist (n/a when gearManager off)
    { icon: '🎒', label: (gear.total > 0 ? gear.packed + ' of ' + gear.total + ' gear packed' : 'Pack your checklist'), done: gear.total > 0 && gear.packed === gear.total, na: !_isPluginEnabled('gearManager') },
    // Crew & Satellite SOS (always applicable — emergency contact)
    { icon: '📡', label: 'Set an emergency contact', done: !!(contact.name || contact.phone), na: false },
    // Campsite Pitch (n/a when pitch off)
    { icon: '🏕️', label: wind != null ? 'Wind ' + wind + ' km/h at camp' : 'Verify camp pitch', done: wind != null && wind <= 20, na: !_isPluginEnabled('pitch') },
    // Weather Window (n/a when weather off) — requires forecast loaded AND
    // serious hazards acknowledged
    { icon: '🌤️', label: hazNeedAck ? 'Review serious hazards' : 'Review the forecast', done: !!wData && !hazNeedAck, na: !_isPluginEnabled('weather') }
  ];
  var done = 0, pending = 0, blocker = null;
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    if (pillars[i].done) done++; else pending++;
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  for (var b = 0; b < pillars.length && !blocker; b++) {
    if (!pillars[b].na && !pillars[b].done) blocker = pillars[b];
  }
  return { pct: pct, blocker: blocker };
}

function _brHazardsNeedAck() {
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      if (window.atHazardsNeedAcknowledgement()) return true;
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

function _brTripPrepCompanionHtml(draft) {
  if (!draft) return '';
  var phase = _brTripPrepPhase();
  var gear = _brTripPrepGear();
  var verdict = _brTripPrepReadiness(draft, gear);
  var d = _brTripPrepDaysLeft(draft.startDate);
  var departs = '—';
  if (d === 0) departs = 'Today';
  else if (typeof d === 'number') departs = d + 'd left';
  var gearTxt = gear.total > 0
    ? gear.packed + '/' + gear.total + ' pkd'
    : (phase === 'prep' ? 'Pack checklist' : '—');
  // Crew cell (spec §10.2): reflects the real active crew composition —
  // humans (canonical count semantics: configured humans ARE the crew) and
  // pets — so the briefing card and the widget's crew-aware suggestions
  // agree. Solo + no pets ⇒ no cell (keeps the card compact).
  var crewStats = _brCrewStats();
  var crewTxt = '';
  if (crewStats.humans > 1 && crewStats.pets > 0) crewTxt = crewStats.humans + ' · ' + crewStats.pets + ' pet' + (crewStats.pets > 1 ? 's' : '');
  else if (crewStats.humans > 1) crewTxt = String(crewStats.humans);
  else if (crewStats.pets > 0) crewTxt = crewStats.pets + ' pet' + (crewStats.pets > 1 ? 's' : '');

  // Phase pill — same labels as TripPrepWidget (Idle / X% Ready / On Trail
  // / Completed).
  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = 'Completed'; pillClass = 'success'; }
  else if (phase === 'active') { pill = '\uD83D\uDFE2 On Trail'; pillClass = 'live'; }
  else { pill = (verdict.pct === 100 ? '100%' : verdict.pct + '%') + ' Ready'; pillClass = verdict.pct === 100 ? 'success' : 'warn'; }

  // Top-blocker line — the read-only "what's holding me back?" synthesis
  // (spec §10). The widget owns the interactive suggestion carousel; this
  // card shows ONLY the single highest-priority undone pillar, or the
  // all-clear verdict when everything is done.
  var blockerHtml = '<div class="br-tp-blocker' + (verdict.blocker ? '' : ' ok') + '">'
    + (verdict.blocker
        ? '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> '
          + _brEsc(verdict.blocker.label)
        : '✅ No blockers — ready to depart')
    + '</div>';

  return ''
    + '<div class="br-card br-card--tripprep br-clickable" onclick="if(window.globalOpenWidgetFullPanel)window.globalOpenWidgetFullPanel(\'TripPrep\');else if(window.globalShowPanel)window.globalShowPanel(\'activetrip\')">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">🚀</span> Trip Dialer' + (phase === 'active' ? '<span class="br-card-sub"> · Live</span>' : '') + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="Toggle Trip Dialer details" title="Collapse/Expand">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   '<div class="br-tp-row">'
    +     '<span class="br-tp-pill ' + pillClass + '">' + _brEsc(pill) + '</span>'
    +     '<span class="br-tp-pct">' + verdict.pct + '%</span>'
    +   '</div>'
    +   '<div class="br-tp-track" aria-hidden="true"><i style="width:' + verdict.pct + '%;"></i></div>'
    +   blockerHtml
    +   '<div class="br-tp-grid">'
    +     '<div class="br-tp-cell"><span class="br-tp-ico" aria-hidden="true">🚀</span><span class="br-tp-lbl">Departs</span><strong class="br-tp-val">' + _brEsc(departs) + '</strong></div>'
    +     (crewTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">👥</span> Crew</span><strong class="br-tp-val">' + _brEsc(crewTxt) + '</strong></div>' : '')
    +     (_isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🎒</span> Gear</span><strong class="br-tp-val">' + _brEsc(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

// ── Build HTML ──────────────────────────────────────────────────────────

function _brBuildOverview(draft, opts) {
  if (!draft) draft = _brReadDraft();

  var originName = _brFormatLocation(draft ? draft.origin : null, 'Origin');
  var destName = _brFormatLocation(draft ? draft.destination : null, 'Destination');
  var startDateStr = '';
  var sunrise = '--:--', sunset = '--:--', daylight = '--';
  var maxTemp = '--', minTemp = '--', condition = '--', feelsLike = '--', windSpd = '--';
  var moonName = '--', moonIllum = '--';
  var risks = [];

  // Parse start date
  var startDate = null;
  if (draft && draft.startDate) {
    try {
      startDate = new Date(draft.startDate);
      if (!isNaN(startDate.getTime())) {
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        startDateStr = months[startDate.getUTCMonth()] + ' ' + startDate.getUTCDate();
      } else {
        startDate = null;
      }
    } catch (_) { startDate = null; }
  }

  var durStr = '';
  if (draft && typeof draft.durationDays === 'number') {
    var durTxt = _brFormatDuration(draft.durationDays);
    if (durTxt && (draft.origin || draft.destination)) durStr = ' · ' + durTxt;
    else if (durTxt) durStr = durTxt;
  }

  // Sun times from origin coords
  var coords = _brReadCoords();
  if (startDate && coords) {
    var sun = _brSunTimes(coords.lat, coords.lon, startDate);
    sunrise = sun.sunrise;
    sunset = sun.sunset;
    daylight = sun.daylight;
  }

  // Weather data
  if (draft && coords && typeof coords.lat === 'number') {
    var w = _brGetWeather(coords.lat, coords.lon);
    if (w) {
      maxTemp = (w.tempMax != null ? Math.round(w.tempMax) : (w.temp != null ? Math.round(w.temp) : '--')) + '°C';
      minTemp = (w.tempMin != null ? Math.round(w.tempMin) : '--') + '°C';
      condition = w.condition || w.desc || condition;
      feelsLike = (w.feel != null ? (typeof w.feel === 'number' ? Math.round(w.feel) + '°C' : w.feel) : '--');
      windSpd = (w.wind != null ? Math.round(w.wind) + ' km/h' : '--');
    }
  }

  // Use simulated demo weather when the weather API key is missing
  // (WeatherDemoState — single source of truth) or demo mode is explicitly
  // enabled (legacy td_demo_mode flag).
  var isDemo = false;
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.isWeatherDemo === 'function') {
      isDemo = window.WeatherDemoState.isWeatherDemo();
    }
  } catch (_) {}
  if (!isDemo && typeof window !== 'undefined') {
    isDemo = !!(window.__tdDemoMode || (window.localStorage && window.localStorage.getItem('td_demo_mode') === 'true'));
  }
  if (maxTemp === '--' && isDemo && draft) {
    var intensity = draft.intensity || 'mod';
    if (intensity === 'low') { maxTemp = '18°C'; minTemp = '6°C'; condition = 'Partly cloudy (Demo)'; feelsLike = '14°C'; windSpd = '32 km/h'; }
    else if (intensity === 'high') { maxTemp = '10°C'; minTemp = '-2°C'; condition = 'Cloudy (Demo)'; feelsLike = '3°C'; windSpd = '45 km/h'; }
    else { maxTemp = '15°C'; minTemp = '4°C'; condition = 'Partly cloudy (Demo)'; feelsLike = '12°C'; windSpd = '28 km/h'; }
  }

  // Moon phase from start date
  if (startDate) {
    var moon = _brMoonPhase(startDate);
    moonName = moon.phaseName;
    moonIllum = moon.illumination + '%';
  }

  // Advisories — shared with the Trip Insights & Warnings widget
  // (window.InsightsWidgetAdvisories, with a local heuristic fallback).
  if (draft) risks = _brResolveRisks(draft);

  var routeFrom = originName;
  var routeTo = destName;

  var mapOn = _isPluginEnabled('map');
  var weatherOn = _isPluginEnabled('weather');
  var celestialOn = _isPluginEnabled('celestial');
  // User request: the Quick Risks section is the Trip Insights & Warnings
  // surface — but ONLY the insights-owned parts (narrative advisories,
  // mission score) disappear with the plugin. Factual weather hazards
  // (Wind/Cold/UV/Rain) still show because weather safety is core trip
  // safety, not insights-owned (see _brWeatherRisks).
  var insightsOn = _isPluginEnabled('insights');

  // Review-hazards trigger in the card head (user request): same unified
  // red/yellow ⚠ affordance as the Forecast hero warning — red when serious
  // (high) hazards exist, yellow when only caution (med) advisories exist.
  // Tapping it opens the shared "Review serious hazards" dialog
  // (window.atReviewHazards), the same review flow the hero footer CTA
  // uses — regardless of the insights plugin (weather hazards are core
  // trip safety, see atDeriveWeatherOnlyAdvisories).
  var risksHigh = 0;
  var risksMed = 0;
  var riskList = insightsOn ? risks : (_brWeatherRisks(draft));
  for (var rk = 0; rk < riskList.length; rk++) {
    if (riskList[rk].severity === 'high') risksHigh++;
    else if (riskList[rk].severity === 'med') risksMed++;
  }
  var reviewTxt = 'Review serious hazards';
  var reviewTriggerHtml = (risksHigh > 0 || risksMed > 0)
    ? '<button type="button" class="br-review-hazards ' + (risksHigh > 0 ? 'red' : 'yellow') + '" data-br-review-hazards="1" aria-label="' + _brEsc(reviewTxt) + '" title="' + _brEsc(reviewTxt) + '">⚠</button>'
    : '';

  // Quick Risks card HTML. Insights ON → full advisory list (tappable).
  // Insights OFF + weather ON → weather-only hazards (not tappable, no
  // score/narrative mentions). Neither → no card. The head always carries
  // the review trigger when hazards exist.
  var risksCardHtml = '';
  if (insightsOn) {
    risksCardHtml = '<div class="br-card br-card--risks br-clickable" onclick="if(window.globalOpenWidgetFullPanel)window.globalOpenWidgetFullPanel(\'Insights\');else if(window.globalShowPanel)window.globalShowPanel(\'insights\')">'
      + '<div class="br-card-head">'
      + '<span class="br-card-title"><span class="br-chip">🚩</span> Quick Risks</span>'
      + reviewTriggerHtml
      + '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="Toggle Quick Risks details" title="Collapse/Expand">▾</button>'
      + '</div>'
      + '<div class="br-risks-list">'
      + (risks.length > 0
        ? risks.map(function (r) {
            return '<div class="br-risk-item" style="' + _brSeverityClass(r.severity) + '">'
              + '<span>' + r.icon + ' ' + r.label + '</span>'
              + '<span class="br-risk-badge" style="color:' + _brSeverityColor(r.severity) + '">' + _brSeverityBadge(r.severity) + '</span>'
              + '</div>';
          }).join('')
        : '<div class="br-risk-item" style="color:var(--text-secondary);background:rgba(255,255,255,0.02)"><span>ℹ️ No advisories for this trip</span></div>')
      + '</div>'
      + '</div>';
  } else if (weatherOn) {
    var wxRisks = _brWeatherRisks(draft);
    if (wxRisks.length) {
      risksCardHtml = '<div class="br-card br-card--risks">'
        + '<div class="br-card-head">'
        + '<span class="br-card-title"><span class="br-chip">🚩</span> Quick Risks<span class="br-card-sub"> weather</span></span>'
        + reviewTriggerHtml
        + '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="Toggle Quick Risks details" title="Collapse/Expand">▾</button>'
        + '</div>'
        + '<div class="br-risks-list">'
        + wxRisks.map(function (r) {
            return '<div class="br-risk-item" style="' + _brSeverityClass(r.severity) + '">'
              + '<span>' + r.icon + ' ' + r.label + '</span>'
              + '<span class="br-risk-badge" style="color:' + _brSeverityColor(r.severity) + '">' + _brSeverityBadge(r.severity) + '</span>'
              + '</div>';
          }).join('')
        + '</div>'
        + '</div>';
    }
  }

  // User request: a Trip Prep companion card — the most important parts of
  // the Trip Preparation widget (phase pill, readiness bar, depart
  // countdown, gear check, milestone) rendered as a briefing card so the
  // side panel reads as a companion to the Focus-grid TripPrep widget.
  // Same data seams as TripPrepWidget.mjs (draft startDate/durationDays,
  // td_gear_checklist, mission flags via atDeriveTripState fallbacks) so
  // the two surfaces can never disagree.
  var tripPrepHtml = _brTripPrepCompanionHtml(draft);

  var routeMapAction = mapOn
    ? '<span class="br-card-action" onclick="if(window.globalRightInspector)window.globalRightInspector.mountPanel(\'map\')">Full map →</span>'
    : '';

  var sunCardHtml = celestialOn
    ? '<div class="br-card br-card--sun">'
      +   '<div class="br-card-head">'
      +     '<span class="br-card-title"><span class="br-chip">☀️</span> Sun' + (startDateStr ? '<span class="br-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
      +   '</div>'
      +   '<div class="br-sun-row">'
      +     '<span class="br-sun-item"><span class="br-sun-ico">🌅</span> <span class="br-sun-val amber">' + sunrise + '</span></span>'
      +     '<span class="br-sun-sep" aria-hidden="true">→</span>'
      +     '<span class="br-sun-item"><span class="br-sun-ico">🌇</span> <span class="br-sun-val purple">' + sunset + '</span></span>'
      +     '<span class="br-sun-daylight">☀️ ' + daylight + '</span>'
      +   '</div>'
      + '</div>'
    : '';

  // User request (TODO): the Forecast action opens the FULL Forecast
  // version in the modal right panel (globalOpenWidgetFullPanel resolves
  // to the ForecastFull registry variant), falling back to the weather
  // panel when the full-panel helper is absent.
  var startConditionsHtml = weatherOn
    ? '<div class="br-card br-card--conditions br-clickable" onclick="if(window.globalOpenWidgetFullPanel)window.globalOpenWidgetFullPanel(\'Forecast\');else if(window.globalShowPanel)window.globalShowPanel(\'weather\')">'
      +   '<div class="br-card-head">'
      +     '<span class="br-card-title"><span class="br-chip">⛅</span> Start Conditions' + (startDateStr ? '<span class="br-card-sub"> · ' + startDateStr + '</span>' : '') + '</span>'
      +     '<span class="br-card-action">Forecast →</span>'
      +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="Toggle Start Conditions details" title="Collapse/Expand">▾</button>'
      +   '</div>'
      +   '<div class="br-cond-grid">'
      +     '<div class="br-cond-box hot">'
      +       '<div class="br-cond-label">Max</div>'
      +       '<div class="br-cond-value hot">' + maxTemp + '</div>'
      +     '</div>'
      +     '<div class="br-cond-box cool">'
      +       '<div class="br-cond-label">Min</div>'
      +       '<div class="br-cond-value cool">' + minTemp + '</div>'
      +     '</div>'
      +   '</div>'
      // User request: surface the recommended depart + recommended return
      // (or camp for overnight trips) right inside the conditions card so
      // the start conditions + time windows live next to each other. Times
      // derive from the draft (no hourly scan available in this panel).
      +   _brRenderRecommendedTimesHtml(draft, startDate)
      +   '<div class="br-cond-desc">' + condition + ' · feels like ' + feelsLike + ' · wind ' + windSpd + '</div>'
      + '</div>'
    : '';

  var lunarCardHtml = celestialOn
    ? '<div class="br-card br-card--lunar br-clickable" onclick="if(window.globalShowPanel)window.globalShowPanel(\'lunar\')">'
      +   '<div class="br-card-head">'
      +     '<span class="br-card-title"><span class="br-chip">🌙</span> Lunar &amp; Celestial</span>'
      +     '<span class="br-card-action">View details →</span>'
      +   '</div>'
      +   '<div class="br-lunar-row">'
      +     '<div class="br-moon-icon" style="background:linear-gradient(135deg,var(--br-moon1, #f5f3ce) 0%,var(--br-moon2, #c9c5a0) 50%,var(--br-moon3, #1a1a1a) 50%)"></div>'
      +     '<div class="br-lunar-info">'
      +       '<div class="br-lunar-name">' + moonName + '</div>'
      +       '<div class="br-lunar-illum">' + moonIllum + ' illumination</div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="br-lunar-tip">'
      +     '<strong>Best night:</strong> Check lunar calendar for optimal stargazing conditions.'
      +   '</div>'
      + '</div>'
    : '';

  return ''
    + '<div id="briefing-overview">'

    // 0) Trip Prep companion — leads the briefing when a draft exists
    // (the Focus grid's highest-priority widget, mirrored here).
    + tripPrepHtml

    // 1) Route Map — the card IS a map surface: hidden when the map plugin
    // is disabled (a Route Map without the map plugin is a dead card — same
    // rule as the gear-derived cards) or when no destination is set.
    + (mapOn && draft && draft.destination ? ''
    + '<div class="br-card br-card--route">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">🌍</span> Route Map' + (durStr ? '<span class="br-card-sub">' + durStr + '</span>' : '') + '</span>'
    +     routeMapAction
    +   '</div>'
    +   '<div class="br-route-mini">'
    +     '<div class="br-route-from"><span class="br-route-dot start">🅰️</span>' + routeFrom + '</div>'
    +     '<div class="br-route-line"><span class="br-route-arrow">↓</span></div>'
    +     '<div class="br-route-to"><span class="br-route-dot end">🏁</span>' + routeTo + '</div>'
    +   '</div>'
    + '</div>'
    : '')

    // 2) Sun
    + sunCardHtml

    // 3) Start Conditions
    + startConditionsHtml

    // 4) Lunar & Celestial
    + lunarCardHtml

    // 5) Quick Risks. With the insights plugin ON: the FULL advisory list
    // (same hazard list as the review-hazards dialog — no "View details"
    // action, the card carries the whole list), tappable → the FULL
    // Insights & Warnings version in the modal right panel. With insights
    // OFF but weather ON: only the factual weather hazards render (no
    // score, no insights narrative, no tap-through) — see _brWeatherRisks.
    + risksCardHtml

    + '</div>';
}

// ── Mount ────────────────────────────────────────────────────────────────

// Shared collapse/expand toggle for briefing cards (user request): the
// canonical .br-card-toggle ▾/▸ switch hides every card child except the
// head (+ separator) and persists under a per-card key (missing key =
// expanded). stopPropagation keeps the card's own tap-to-full-panel onclick
// from firing when the user collapses/expands.
function _wireBrCardToggle(slotEl, cardSel, key) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var card = slotEl.querySelector(cardSel);
    var btn = card && typeof card.querySelector === 'function' ? card.querySelector('.br-card-toggle') : null;
    if (!card || !btn) return;
    var stored = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) stored = window.localStorage.getItem(key);
    } catch (_) {}
    var expanded = stored === null ? true : stored !== '0';
    var apply = function (exp) {
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      btn.textContent = exp ? '▾' : '▸';
      var children = card.children;
      for (var i = 0; i < children.length; i++) {
        if (children[i].classList && (children[i].classList.contains('br-card-head') || children[i].classList.contains('br-card-sep'))) continue;
        children[i].style.display = exp ? '' : 'none';
      }
    };
    apply(expanded);
    if (typeof btn.addEventListener === 'function') {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        expanded = !expanded;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(key, expanded ? '1' : '0');
          }
        } catch (_) { /* storage unavailable — state still applies in-memory */ }
        apply(expanded);
      });
    }
  } catch (_) { /* best-effort */ }
}

// User request: the briefing's compact Start Conditions card is replaced by
// the FULL Conditions Preview component (the same card the Trip Designer
// renders) via the shared window.ConditionsPreview bridge — one reusable
// component, two surfaces. The static compact card stays in
// _brBuildOverview()/getContent() as the pre-bridge + test fallback; the
// bridge swaps it in place on mount. Returns the mounted card or null when
// the bridge is unavailable / weather is off.
function _brMountConditionsPreview(slotEl) {
  try {
    if (typeof window === 'undefined' || !window.ConditionsPreview ||
        typeof window.ConditionsPreview.mount !== 'function') return null;
    if (!_isPluginEnabled('weather')) return null;
    return window.ConditionsPreview.mount(slotEl, {});
  } catch (_) { return null; }
}

function _brMount(slotEl) {
  if (!slotEl) return;

  // Styles live in src/panels/BriefingPanel.css (included globally via
  // index-shell.html) so both mount() and getContent() render styled.
  slotEl.innerHTML = '<div class="br-panel">' + _brBuildOverview() + '</div>';

  // Swap the compact Start Conditions card for the full Conditions Preview
  // component (reusable bridge — see _brMountConditionsPreview above).
  _brMountConditionsPreview(slotEl);

  // Wire the Trip Prep card collapse/expand toggle.
  try {
    var toggleBtn = slotEl.querySelector('.br-card--tripprep .br-card-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var card = toggleBtn.closest('.br-card--tripprep');
        if (!card) return;
        var expanded = toggleBtn.getAttribute('aria-expanded') !== 'false';
        toggleBtn.setAttribute('aria-expanded', String(!expanded));
        toggleBtn.textContent = expanded ? '▸' : '▾';
        // Hide everything after the header + separator
        var children = card.children;
        for (var i = 0; i < children.length; i++) {
          if (children[i].classList && (children[i].classList.contains('br-card-head') || children[i].classList.contains('br-card-sep'))) continue;
          children[i].style.display = expanded ? 'none' : '';
        }
      });
    }
  } catch (_) {}

  // Quick Risks + Start Conditions collapse/expand toggles (user request):
  // the same canonical .br-card-toggle pattern as the Trip Prep card,
  // persisted per card.
  _wireBrCardToggle(slotEl, '.br-card--risks', 'td_br_risks_visible');
  _wireBrCardToggle(slotEl, '.br-card--conditions', 'td_br_conditions_visible');

  // Wire the Quick Risks head ⚠ trigger → the shared "Review serious
  // hazards" dialog (window.atReviewHazards — the same review flow the
  // hero footer CTA opens). stopPropagation keeps the insights card's
  // own tap-to-full-panel onclick from also firing.
  try {
    var reviewTriggers = slotEl.querySelectorAll('[data-br-review-hazards]');
    for (var rt = 0; rt < reviewTriggers.length; rt++) {
      (function (triggerBtn) {
        triggerBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
            try { window.atReviewHazards(); } catch (_) {}
          } else if (typeof window !== 'undefined' && typeof window.globalReviewHazards === 'function') {
            try { window.globalReviewHazards(); } catch (_) {}
          }
        });
      })(reviewTriggers[rt]);
    }
  } catch (_) {}
}

function _brUnmount() { /* no-op */ }

function _brRefresh(slotEl) {
  if (slotEl) _brMount(slotEl);
}

// ── Panel object ─────────────────────────────────────────────────────────

var BriefingPanel = {
  _isBridge: true,
  mount: _brMount,
  unmount: _brUnmount,
  refresh: _brRefresh,
  getContent: function (opts) { return _brBuildOverview(null, opts); }
};

if (typeof window !== 'undefined') {
  window.BriefingPanel = BriefingPanel;
}
