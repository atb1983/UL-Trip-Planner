/**
 * src/services/TripOpportunityEngine.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Canonical opportunity & tactical conditions engine for Trip Dialed.
 *
 * Evaluates metabolic activity demand against ambient temperature bands,
 * wind, UV, lunar phase, and companion modifiers to uncover high-value
 * trail windows (proactive coaching) alongside tactical adjustments.
 *
 * Single Source of Truth Alignment:
 *   • Canonical Activities: UNIFIED_ACTIVITIES (walk, hike, cycle, run)
 *   • Canonical Temperature Bands: UNIFIED_TEMP_RANGES & GearKit.TEMPS
 *   • Canonical Thermal Thresholds: fixtures/score-thresholds.json5
 *     (THERMAL_CRITICAL_HIGH 35, THERMAL_ADVISORY_HIGH_NORMAL 30,
 *     THERMAL_ADVISORY_HIGH_INTENSITY 25, THERMAL_ADVISORY_LOW 10,
 *     THERMAL_CRITICAL_LOW 0) — mirrored here as constants so the browser
 *     engine never needs to parse the build-time fixture; keep in sync.
 *   • Dual Units: dynamic {temp} interpolation via window.Units
 *   • Decision matrix: proposal/trip_insights_system_guide.md §2–§4
 *     (the engine thresholds ARE the guide thresholds — reconcile both
 *     together, never one side alone).
 *   • i18n: flat keys in js/i18n-dict.mjs (EN + ES) resolved through
 *     window.globalT with English fallbacks — never hardcode a string.
 *
 * Consumed by:
 *   - InsightsWidget.mjs (#slot-insights-at on Active Trip canvas)
 *   - TripDesignerView.html / activity.mjs (Pre-Trip Feasibility Preview)
 *   - TripDialerWidget.mjs (#slot-trip-dialer-at suggestion carousel)
 *
 * Window scanning: when the weather payload carries hourly slots inside
 * the trip window, the engine locates the best contiguous "go" window
 * (e.g. "08:30 – 11:00") and attaches it to the timing opportunities so
 * surfaces can show WHEN to go, not just that conditions are good.
 *
 * This module is pure: no DOM writes. It reads window.* only through
 * documented bridges (GearKit, Units, globalT, TripTimeAdvisor,
 * WeatherHazards, atComputeLunarPhase) with local fallbacks so node tests
 * and vm sandboxes run identically.
 */

import { effortGrade } from './EffortGrade.mjs';

// ── Canonical thresholds (mirror of fixtures/score-thresholds.json5) ────
var TH = {
  THERMAL_CRITICAL_HIGH: 35,
  THERMAL_ADVISORY_HIGH_NORMAL: 30,
  THERMAL_ADVISORY_HIGH_INTENSITY: 25,
  THERMAL_ADVISORY_LOW: 10,
  THERMAL_CRITICAL_LOW: 0,
  // Decision-matrix bands (guide §2): prime aerobic / brisk window is the
  // canonical range5_8 + range8_12 pair (5–12°C).
  PRIME_LOW: 5,
  PRIME_HIGH: 12,
  OPTIMAL_WALK_MIN: 28,     // radiant-heat cutoff for the shaded-walk rule
  OPTIMAL_WALK_UV: 6,       // UV > 6 with temps above 18°C
  OPTIMAL_WALK_TEMP: 18,    // > 18°C (gt18 band) for the shaded-walk rule
  WIND_ADVISORY: 25,        // ≥ 25 km/h strong-wind / drag threshold
  GLASS_CALM_WIND: 10,      // < 10 km/h = glass calm
  CLEAR_SKY_CLOUDS: 30,     // clouds % ceiling for the summit window
  DARK_SKY_CLOUDS: 20,      // < 20% cloud for stargazing
  NIGHT_VISION_CLOUDS: 35,  // < 35% cloud for moonlight
  OVERCAST_MIN_CLOUDS: 80,  // 80–100% high cloud = balanced light
  DOG_PAW_UV: 6,
  DOG_PAW_TEMP: 25,
  DOG_PAW_TEMP_MAX: 30,     // max temp > 30 triggers paw warning regardless of UV
  DOG_OUTPUT_MOD: 16,       // RealFeel 16–20 moderate caution
  DOG_OUTPUT_HIGH: 20,      // RealFeel 20–24 high risk (humidity ≥ 70 impairs panting)
  DOG_OUTPUT_DANGER: 24,    // RealFeel > 24 danger zone
  DOG_COLD_TEMP: 6,         // < 6°C with wet terrain
  SHELTER_WIND: 30,         // ≥ 30 km/h high wind exposure
  SHELTER_HUMIDITY: 85,     // ≥ 85% + low wind = condensation
  SHELTER_CALM_WIND: 5,     // < 5 km/h for the condensation rule
  SHELTER_COLD_TEMP: 5      // tempMin < 5°C cold night
};

export const OPPORTUNITY_TAGS = {
  PRIME_CONDITIONS: 'Prime Conditions',
  OPTIMAL_WINDOW: 'Optimal Window',
  TACTICAL_SHIFT: 'Tactical Shift',
  PACING_COMFORT: 'Pacing & Comfort',
  ROUTE_STRATEGY: 'Route Strategy',
  SCENIC_HIGHLIGHT: 'Scenic Highlight',
  DARK_SKY: 'Dark Sky Window',
  NIGHT_VISION: 'Night Vision Window',
  PAW_SAFETY: 'Paw Protection',
  PHOTO: 'Photo Opportunity',
  BALANCED: 'Balanced Light',
  SHELTER: 'Shelter Strategy'
};

// i18n keys for the badge labels (EN + ES in js/i18n-dict.mjs).
var BADGE_KEYS = {
  PRIME_CONDITIONS: 'widget.insights.opp.badge.prime',
  OPTIMAL_WINDOW: 'widget.insights.opp.badge.optimal',
  TACTICAL_SHIFT: 'widget.insights.opp.badge.tactical',
  PACING_COMFORT: 'widget.insights.opp.badge.pacing',
  ROUTE_STRATEGY: 'widget.insights.opp.badge.strategy',
  SCENIC_HIGHLIGHT: 'widget.insights.opp.badge.highlight',
  DARK_SKY: 'widget.insights.opp.badge.darkSky',
  NIGHT_VISION: 'widget.insights.opp.badge.nightVision',
  PAW_SAFETY: 'widget.insights.opp.badge.paw',
  PHOTO: 'widget.insights.opp.badge.photo',
  BALANCED: 'widget.insights.opp.badge.balanced',
  SHELTER: 'widget.insights.opp.badge.shelter'
};

// ── i18n seam ───────────────────────────────────────────────────────────
// Resolves a flat key through window.globalT (the canonical browser
// translation seam) with the English fallback — node tests and sandboxes
// without a window always get the fallback.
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

function _badge(tagKey) {
  return _t(BADGE_KEYS[tagKey], OPPORTUNITY_TAGS[tagKey]);
}

/**
 * Normalizes activity to standard canonical ID: walk, hike, cycle, run.
 * Falls back to intensity tier: low, mod, high.
 */
export function normalizeActivity(activityRaw) {
  var act = String(activityRaw || '').toLowerCase().trim();
  if (act.includes('run')) return { id: 'run', label: 'Running' };
  if (act.includes('cycl') || act.includes('bik')) return { id: 'cycle', label: 'Cycling' };
  if (act.includes('hik') || act.includes('pack')) return { id: 'hike', label: 'Hiking' };
  if (act.includes('walk') || act.includes('stroll')) return { id: 'walk', label: 'Walking' };
  return { id: 'walk', label: 'Walking' };
}
// This used to carry its own `intensity` per id (run/cycle high, hike mod,
// and so on). It now asks the trip's ONE shared resolver. The current contract
// is: cycle -> high, run -> veryHigh; they are no longer identical grades.
// walk low) — a THIRD copy of the activity→grade table, re-derived from a
// substring of the activity name, and wrong for a custom activity (it fell
// through to walk/low while the user may have graded it High). The grade now
// comes from the ONE resolver (js/services/EffortGrade.mjs); `normalizeActivity`
// answers the ID and the label only, so no caller can take a second opinion
// from it.

/**
 * Maps Celsius temperature to canonical band key (the SAME 8 bands as the one
 * table in `src/services/GearTempBands.mjs`): lt0 = ≤−5, range0_2 = −4–0,
 * range2_5 = 1–4, range5_8 = 5–8, range8_12 = 9–12, range12_15 = 13–16,
 * range15_18 = 17–20, gt18 = 21+. Kept local because this module is imported
 * by sandboxes without the GearKit bridge; the windows must move with the table.
 */
export function bandForTemp(t) {
  if (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.bandForTemp === 'function') {
    return window.GearKit.bandForTemp(t);
  }
  var n = Number(t);
  if (t == null || (typeof t === 'string' && t.trim() === '') || isNaN(n)) return 'range5_8';
  if (n <= -5) return 'lt0';
  if (n <= 0) return 'range0_2';
  if (n <= 4) return 'range2_5';
  if (n <= 8) return 'range5_8';
  if (n <= 12) return 'range8_12';
  if (n <= 16) return 'range12_15';
  if (n <= 20) return 'range15_18';
  return 'gt18';
}

/**
 * Formats a temperature number with the user's unit system (°C vs °F).
 */
export function formatTemp(tempC) {
  if (tempC == null || isNaN(tempC)) return '';
  var c = Math.round(Number(tempC));
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatTemp === 'function') {
    try { return window.Units.formatTemp(c); } catch (_) {}
  }
  var isImperial = false;
  if (typeof localStorage !== 'undefined') {
    try { isImperial = localStorage.getItem('pref_unit') === 'oz'; } catch (_) {}
  }
  if (isImperial) {
    var f = Math.round((c * 9) / 5 + 32);
    return f + '°F';
  }
  return c + '°C';
}

// ── Local helpers (window-bridged with local fallbacks) ─────────────────

function _num(v) {
  if (v == null) return null;
  var n = Number(v);
  return isFinite(n) ? n : null;
}

function _pad2(n) { return (n < 10 ? '0' : '') + n; }
function _fmtClock(ms) {
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
        typeof window.TripTimeAdvisor.TimeFormat.formatClock === 'function') {
      return window.TripTimeAdvisor.TimeFormat.formatClock(ms);
    }
  } catch (_) { /* fallback */ }
  var d = new Date(ms);
  return _pad2(d.getHours()) + ':' + _pad2(d.getMinutes());
}

function _dateKey(d) {
  return d.getFullYear() + '-' + _pad2(d.getMonth() + 1) + '-' + _pad2(d.getDate());
}

// Trip hours from a draft (durationDays → ×24, durationHours, then the
// legacy duration token fallback). Used for overnight detection + windows.
function _tripHours(draft) {
  var h = _num(draft.durationHours);
  if (h != null) return h;
  var days = _num(draft.durationDays);
  if (days != null) return days * 24;
  return draft.duration === 'overnight' ? 32 : (draft.duration === 'day' ? 14 : 4);
}

function _isOvernight(draft) {
  var h = _tripHours(draft);
  return h >= 18 || draft.duration === 'overnight' || (_num(draft.nights) || 0) > 0;
}

// Trip window { startMs, endMs } when the draft has a start date.
function _tripMs(draft) {
  if (!draft || !draft.startDate) return null;
  var s = new Date(draft.startDate);
  if (isNaN(s.getTime())) return null;
  return { startMs: s.getTime(), endMs: s.getTime() + _tripHours(draft) * 3600000 };
}

// Resolve one hourly slot to epoch ms (local fallback of
// WeatherHazards.resolveSlotWhen — dt/ISO/clock-string + dayKey).
function _slotMs(slot, dayKey) {
  if (!slot) return null;
  var s = (typeof slot === 'object' && slot.slot && typeof slot.slot === 'object') ? slot.slot : slot;
  var dt = _num(s.dt != null ? s.dt : slot.dt);
  if (dt != null) return dt * 1000;
  var whenMs = _num(s.whenMs != null ? s.whenMs : slot.whenMs);
  if (whenMs != null) return whenMs;
  var t = s.time != null ? s.time : slot.time;
  if (typeof t === 'number' && isFinite(t)) return t;
  if (typeof t === 'string' && t.trim() && dayKey) {
    var m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
    if (m) {
      var p = new Date(dayKey + 'T' + m[1] + ':' + m[2] + ':00');
      if (!isNaN(p.getTime())) return p.getTime();
    }
  }
  return null;
}

/**
 * Collect hourly slots that fall inside the trip window, each as
 * { ms, slot }. Delegates to window.WeatherHazards when loaded (canonical
 * window math), otherwise a local resolver. Slots without a resolvable
 * time are skipped.
 */
function _inWindowSlots(draft, weatherData) {
  if (!weatherData || !Array.isArray(weatherData.days)) return [];
  var wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
  var win = null;
  if (wh && typeof wh.tripWindowFromDraft === 'function') {
    try { win = wh.tripWindowFromDraft(draft); } catch (_) {}
  }
  var tms = win ? null : _tripMs(draft);
  var out = [];
  for (var di = 0; di < weatherData.days.length; di++) {
    var d = weatherData.days[di];
    if (!d || typeof d !== 'object' || !Array.isArray(d.hourly)) continue;
    var dKey = null;
    if (wh && typeof wh.dateKeyOfDate === 'function' && typeof d.dt === 'number') {
      try { dKey = wh.dateKeyOfDate(new Date(d.dt * 1000)); } catch (_) {}
    } else if (tms) {
      dKey = _dateKey(new Date(tms.startMs));
    }
    for (var hi = 0; hi < d.hourly.length; hi++) {
      var h = d.hourly[hi];
      var ms = null;
      if (wh && typeof wh.resolveSlotWhen === 'function') {
        try { ms = wh.resolveSlotWhen(h, dKey); } catch (_) {}
      }
      if (ms == null) ms = _slotMs(h, dKey);
      if (ms == null) continue;
      if (win && wh && typeof wh.relationForTime === 'function') {
        if (wh.relationForTime(ms, win) !== 'in') continue;
      } else if (tms && (ms < tms.startMs || ms >= tms.endMs)) {
        continue;
      }
      var hs = (h && h.slot && typeof h.slot === 'object') ? h.slot : h;
      out.push({ ms: ms, slot: hs });
    }
  }
  out.sort(function (a, b) { return a.ms - b.ms; });
  return out;
}

/**
 * Fill condition metrics the payload's `current` block may be missing
 * (humidity / clouds / tempMin / tempMax — the atAggregateWeather summary
 * drops them) from the in-window hourly slots.
 */
function _enrich(cur, slots) {
  var out = {
    temp: cur.temp, feel: cur.feel, tempMin: cur.tempMin, tempMax: cur.tempMax,
    wind: cur.wind, rain: cur.rain, humidity: cur.humidity, uvi: cur.uvi, clouds: cur.clouds
  };
  for (var i = 0; i < slots.length; i++) {
    var s = slots[i].slot || {};
    var t = _num(s.temp);
    if (t != null) {
      if (out.tempMax == null || t > out.tempMax) out.tempMax = t;
      if (out.tempMin == null || t < out.tempMin) out.tempMin = t;
    }
    var h = _num(s.humidity);
    if (h != null && (out.humidity == null || h > out.humidity)) out.humidity = h;
    var c = _num(s.clouds);
    if (c != null && (out.clouds == null || c > out.clouds)) out.clouds = c;
    var w = _num(s.wind);
    if (w != null && (out.wind == null || w > out.wind)) out.wind = w;
    var r = _num(s.rain);
    if (r != null && (out.rain == null || r > out.rain)) out.rain = r;
    var u = _num(s.uvi);
    if (u != null && (out.uvi == null || u > out.uvi)) out.uvi = u;
  }
  if (out.temp == null && out.tempMax != null) out.temp = out.tempMax;
  if (out.feel == null && out.tempMin != null) out.feel = out.tempMin;
  return out;
}

// Per-slot suitability 0–100 for the activity (used by window scanning).
function _scoreSlot(slot, actId, intensity) {
  if (!slot || typeof slot !== 'object') return 0;
  var score = 60;
  var t = _num(slot.temp);
  var w = _num(slot.wind);
  var r = _num(slot.rain);
  var u = _num(slot.uvi);
  // Both effort tiers above `mod` share the heat-strain band: a run is the
  // TOP tier (`veryHigh`) and a cycle the middle one (`high`). The veryHigh
  // flag used to be computed and never read, which fell a run through to the
  // walking branch: at 27° a run scored as a shaded walk (28° cut-off), so the
  // "best window" kept extending into the hot part of the day.
  var highEffort = intensity === 'high' || intensity === 'veryHigh' || actId === 'cycle' || actId === 'run';
  if (t != null) {
    if (highEffort) {
      if (t >= TH.PRIME_LOW && t <= TH.PRIME_HIGH) score += 25;        // prime band
      else if (t > TH.PRIME_HIGH && t < TH.THERMAL_ADVISORY_HIGH_INTENSITY) score += 10;
      else if (t >= TH.THERMAL_ADVISORY_HIGH_INTENSITY) score -= 35;   // heat strain
      else score -= 15;                                                 // crisp-but-cold
    } else if (actId === 'hike') {
      if (t >= TH.PRIME_LOW && t <= 20) score += 20;
      else if (t > 20 && t < TH.OPTIMAL_WALK_MIN) score += 8;
      else if (t >= TH.OPTIMAL_WALK_MIN) score -= 25;
      else score -= 12;
    } else { // walk
      if (t >= 10 && t <= 22) score += 20;
      else if (t > 22 && t < TH.OPTIMAL_WALK_MIN) score += 8;
      else if (t >= TH.OPTIMAL_WALK_MIN) score -= 20;
      else score -= 10;
    }
  }
  if (w != null) {
    if (w < TH.GLASS_CALM_WIND) score += 12;
    else if (w < TH.SHELTER_WIND) score += 0;
    else if (w < 40) score -= 20;
    else score -= 35;
  }
  if (r != null) {
    if (r <= 10) score += 10;
    else if (r <= 30) score -= 5;
    else if (r <= 60) score -= 20;
    else score -= 35;
  }
  if (u != null && (actId === 'run' || actId === 'walk')) {
    if (u >= 8) score -= 15;
    else if (u >= TH.OPTIMAL_WALK_UV) score -= 5;
  }
  if (score < 0) score = 0;
  if (score > 100) score = 100;
  return score;
}

var WINDOW_GOOD_MIN = 60;   // slots ≥ 60 are "go" hours
var WINDOW_MIN_SLOTS = 2;   // a window needs ≥ 2 consecutive good hours

/**
 * Best contiguous "go" window from in-window hourly slots.
 * Returns { startMs, endMs, startLabel, endLabel, label } or null when
 * the payload has no hourly data / no ≥2 consecutive good hours.
 */
export function findOpportunityWindow(draft, weatherData, opts) {
  var actInfo = normalizeActivity((draft || {}).activity || (draft || {}).customActivityName);
  var intensity = effortGrade(draft || {});
  var slots = _inWindowSlots(draft || {}, weatherData);
  return _scanWindow(slots, actInfo.id, intensity);
}

function _scanWindow(slots, actId, intensity) {
  if (!slots || slots.length < WINDOW_MIN_SLOTS) return null;
  var scored = [];
  for (var i = 0; i < slots.length; i++) {
    scored.push({ ms: slots[i].ms, score: _scoreSlot(slots[i].slot, actId, intensity) });
  }
  var best = null;
  var i2 = 0;
  while (i2 < scored.length) {
    if (scored[i2].score < WINDOW_GOOD_MIN) { i2++; continue; }
    var j = i2;
    var sum = 0;
    var n = 0;
    while (j < scored.length && scored[j].score >= WINDOW_GOOD_MIN) {
      sum += scored[j].score; n++; j++;
    }
    if (n >= WINDOW_MIN_SLOTS) {
      var cand = { startMs: scored[i2].ms, endMs: scored[j - 1].ms, avg: sum / n, n: n };
      if (!best || cand.n > best.n ||
          (cand.n === best.n && (cand.avg > best.avg ||
            (cand.avg === best.avg && cand.startMs < best.startMs)))) {
        best = cand;
      }
    }
    i2 = j;
  }
  if (!best) return null;
  return {
    startMs: best.startMs,
    endMs: best.endMs,
    startLabel: _fmtClock(best.startMs),
    endLabel: _fmtClock(best.endMs),
    label: _fmtClock(best.startMs) + ' – ' + _fmtClock(best.endMs)
  };
}

// Sun times (minutes from midnight) — delegates to the canonical
// TripTimeAdvisor.computeSunTimes sine model.
function _sunTimes(date) {
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.computeSunTimes === 'function') {
      return window.TripTimeAdvisor.computeSunTimes(date);
    }
  } catch (_) { /* best-effort */ }
  return { sunrise: 6 * 60 + 20, sunset: 19 * 60 + 46 };
}

// ── Core opportunity evaluator ──────────────────────────────────────────

/**
 * Cross-references draft metadata with weather and celestial metrics.
 * Returns opportunities sorted by priority (highest first).
 */
export function evaluateOpportunities(draft, weatherData, opts) {
  draft = draft || {};
  opts = opts || {};
  var opportunities = [];
  var cur = (weatherData && (weatherData.current || weatherData)) || {};

  var actInfo = normalizeActivity(draft.activity || draft.customActivityName);
  var actId = actInfo.id;
  var intensity = effortGrade(draft);

  // In-window hourly slots: used for metric enrichment AND window scanning.
  var slots = _inWindowSlots(draft, weatherData);
  var en = _enrich(cur, slots);

  // Temperature extraction (enriched from in-window hours when needed)
  var temp = en.temp != null && !isNaN(en.temp) ? Math.round(en.temp) : null;
  var feel = en.feel != null && !isNaN(parseFloat(en.feel)) ? Math.round(parseFloat(en.feel)) : temp;
  var tempMin = en.tempMin != null && !isNaN(en.tempMin) ? Math.round(en.tempMin) : null;
  var tempMax = en.tempMax != null && !isNaN(en.tempMax) ? Math.round(en.tempMax) : temp;
  var wind = en.wind != null && !isNaN(en.wind) ? parseInt(en.wind, 10) : 0;
  var rain = en.rain != null && !isNaN(en.rain) ? parseInt(en.rain, 10) : 0;
  var humidity = en.humidity != null && !isNaN(en.humidity) ? parseInt(en.humidity, 10) : null;
  var uvi = en.uvi != null && !isNaN(en.uvi) ? parseFloat(en.uvi) : 0;
  var clouds = en.clouds != null && !isNaN(en.clouds) ? parseInt(en.clouds, 10) : 0;

  var hasCelestialPlugin = opts.isCelestialEnabled !== false;
  if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
    try { hasCelestialPlugin = window.globalIsPluginEnabled('celestial'); } catch (_) {}
  }
  var lunar = opts.lunar || null;
  if (!lunar && typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
    try { lunar = window.atComputeLunarPhase(draft); } catch (_) {}
  }

  var isOvernight = _isOvernight(draft);
  var hasDog = !!(draft.dogComing || draft.hasDog || draft.companionPet || draft.hasPet);
  var durationHours = _tripHours(draft);

  // The seasonally-aware reading when the payload carries one (sun, wind,
  // ground, trend, terrain already accounted for), else the provider's
  // apparent temperature, else the air. ONE preference order for every rule
  // below, so the insight cannot grade one rule on a different reading than
  // the next.
  var effectiveTemp = (en.effectiveC != null && isFinite(Number(en.effectiveC)))
    ? Number(en.effectiveC)
    : (feel != null ? feel : temp);

  // Best "go" window from hourly data (attached to timing rules below).
  var win = _scanWindow(slots, actId, intensity);

  // ── 1. Metabolic Demand vs Ambient Temperature ──────────────────────

  // Rule 1.1: High Intensity (Run / Cycle) in Crisp Air (5–12°C) → PRIME AEROBIC WINDOW
  if ((intensity === 'high' || intensity === 'veryHigh' || actId === 'cycle' || actId === 'run') && effectiveTemp != null) {
    if (effectiveTemp >= TH.PRIME_LOW && effectiveTemp <= TH.PRIME_HIGH && rain <= 25 && wind <= 25) {
      opportunities.push({
        id: 'opp_prime_aerobic',
        icon: actId === 'cycle' ? '🚴' : '🏃',
        badge: _badge('PRIME_CONDITIONS'),
        tag: 'prime',
        title: _t('widget.insights.opp.primeAerobic', 'Peak aerobic performance window'),
        sub: _t('widget.insights.opp.primeAerobicSub', 'Crisp {temp} air dissipates metabolic heat during sustained effort. Start comfortably cool in a light windshell; keep static pauses under 2 min.', { temp: formatTemp(effectiveTemp) }),
        valuation: 'excellent',
        type: 'opportunity',
        severity: 'low',
        priority: 10,
        windowLabel: win ? win.label : null,
        windowMs: win ? win.startMs : null
      });
    }
  }

  // Rule 1.2: High Intensity in Warm/Hot Conditions (≥ 25°C) → TACTICAL SHIFT
  if ((intensity === 'high' || intensity === 'veryHigh' || actId === 'cycle' || actId === 'run') && tempMax != null && tempMax >= TH.THERMAL_ADVISORY_HIGH_INTENSITY) {
    opportunities.push({
      id: 'opp_tactical_heat_shift',
      icon: '☀️',
      badge: _badge('TACTICAL_SHIFT'),
      tag: 'tactical',
      title: _t('widget.insights.opp.tacticalHeat', 'High thermal strain for {activity}', { activity: actInfo.label.toLowerCase() }),
      sub: _t('widget.insights.opp.tacticalHeatSub', 'High metabolic output in {temp} heat accelerates cardiac drift. Shift session to early morning (< 08:30) or post-sunset, or convert to a relaxed walk.', { temp: formatTemp(tempMax) }),
      valuation: 'careful',
      type: 'tactical_shift',
      severity: 'med',
      priority: 9
    });
  }

  // Rule 1.3: Low Intensity (Walk) in Sun / Warmth (> 18°C + UV > 6 or radiant ≥ 28°C) → OPTIMAL SHADED WINDOW
  if ((intensity === 'low' || actId === 'walk') && effectiveTemp != null &&
      effectiveTemp > TH.OPTIMAL_WALK_TEMP && (uvi > TH.OPTIMAL_WALK_UV || effectiveTemp >= TH.OPTIMAL_WALK_MIN)) {
    opportunities.push({
      id: 'opp_optimal_shaded_walk',
      icon: '🚶',
      badge: _badge('OPTIMAL_WINDOW'),
      tag: 'optimal',
      title: _t('widget.insights.opp.optimalWalk', 'Ideal for a relaxed, shaded walk'),
      sub: _t('widget.insights.opp.optimalWalkSub', 'Low metabolic demand keeps core temperature stable. Stick to tree-lined canopy paths, wear a loose UPF 50+ sun hoodie, and carry cool hydration.'),
      valuation: 'good',
      type: 'opportunity',
      severity: 'low',
      priority: 7,
      windowLabel: win ? win.label : null,
      windowMs: win ? win.startMs : null
    });
  }

  // Rule 1.4: Low Intensity (Walk) in Crisp Conditions (5–12°C) → PACING & COMFORT
  if ((intensity === 'low' || actId === 'walk') && effectiveTemp != null &&
      effectiveTemp >= TH.PRIME_LOW && effectiveTemp <= TH.PRIME_HIGH) {
    opportunities.push({
      id: 'opp_brisk_walk_pacing',
      icon: '🧣',
      badge: _badge('PACING_COMFORT'),
      tag: 'comfort',
      title: _t('widget.insights.opp.briskWalk', 'Brisk walking conditions'),
      sub: _t('widget.insights.opp.briskWalkSub', 'Low internal heat generation requires sustained insulation in {temp} air. Prioritize an active fleece or lightweight synthetic loft layer over base layers.', { temp: formatTemp(effectiveTemp) }),
      valuation: 'good',
      type: 'opportunity',
      severity: 'low',
      priority: 6,
      windowLabel: win ? win.label : null,
      windowMs: win ? win.startMs : null
    });
  }

  // Rule 1.5: Cycling in Strong Wind (≥ 25 km/h) → ROUTE STRATEGY
  if (actId === 'cycle' && wind >= TH.WIND_ADVISORY) {
    opportunities.push({
      id: 'opp_cycling_aero_drag',
      icon: '🚴',
      badge: _badge('ROUTE_STRATEGY'),
      tag: 'strategy',
      title: _t('widget.insights.opp.cyclingDrag', 'High aerodynamic drag ahead'),
      sub: _t('widget.insights.opp.cyclingDragSub', 'Wind at {wind} km/h significantly increases drag. Target sheltered valley routes or tackle open headwind segments early while leg power is fresh.', { wind: wind }),
      valuation: 'ok',
      type: 'opportunity',
      severity: 'med',
      priority: 8
    });
  }

  // Rule 1.6: Hiking with Glass-Calm Wind (< 10 km/h) & Clear Skies → SCENIC SUMMIT WINDOW
  if ((actId === 'hike' || actId === 'walk') && wind < TH.GLASS_CALM_WIND && clouds <= TH.CLEAR_SKY_CLOUDS && rain <= 10) {
    opportunities.push({
      id: 'opp_summit_calm_window',
      icon: '🏔️',
      badge: _badge('SCENIC_HIGHLIGHT'),
      tag: 'highlight',
      title: _t('widget.insights.opp.summitCalm', 'Glass-still summit window'),
      sub: _t('widget.insights.opp.summitCalmSub', 'Rare low-turbulence window (< 10 km/h wind). Excellent for exposed ridge traverses, photography, and panoramic viewpoint rests without windchill.'),
      valuation: 'excellent',
      type: 'opportunity',
      severity: 'low',
      priority: 8
    });
  }

  // ── 2. Celestial & Astronomical Opportunities (Plugin-Gated) ────────

  if (hasCelestialPlugin && lunar && lunar.illumination != null) {
    var illum = lunar.illumination;

    // Rule 2.1: New Moon / Crescent (≤ 15%) + Clear Skies (< 20% cloud) → DARK SKY STARGAZING
    if (illum <= 15 && clouds < TH.DARK_SKY_CLOUDS && isOvernight) {
      opportunities.push({
        id: 'opp_dark_sky_stargazing',
        icon: '✨',
        badge: _badge('DARK_SKY'),
        tag: 'dark_sky',
        title: _t('widget.insights.opp.stargazing', 'Optimal window for stargazing'),
        sub: _t('widget.insights.opp.stargazingSub', 'Minimal lunar illumination ({illum}%) and clear skies offer prime visibility for constellations, satellite passes, and camp astrophotography.', { illum: illum }),
        valuation: 'excellent',
        type: 'opportunity',
        severity: 'low',
        priority: 7
      });
    }

    // Rule 2.2: Full Moon (≥ 80%) + Light Clouds (< 35% cover) → NIGHT VISION WINDOW
    if (illum >= 80 && clouds < TH.NIGHT_VISION_CLOUDS && (isOvernight || draft.isNight)) {
      opportunities.push({
        id: 'opp_bright_moon_hiking',
        icon: '🌕',
        badge: _badge('NIGHT_VISION'),
        tag: 'night_vision',
        title: _t('widget.insights.opp.nightVision', 'High natural moonlight illumination'),
        sub: _t('widget.insights.opp.nightVisionSub', 'Strong lunar light ({illum}% illumination) allows clear night visibility on open trails with reduced headlamp dependence.', { illum: illum }),
        valuation: 'good',
        type: 'opportunity',
        severity: 'low',
        priority: 6
      });
    }
  }

  // Rule 2.3: Golden Hour / Twilight overlap → PHOTO OPPORTUNITY
  if (draft.startDate) {
    var _startD = new Date(draft.startDate);
    if (!isNaN(_startD.getTime()) && rain <= 20) {
      var _sun = _sunTimes(_startD);
      var _dayStart = new Date(_startD.getFullYear(), _startD.getMonth(), _startD.getDate());
      var _ghStartMs = _dayStart.getTime() + (_sun.sunset - 60) * 60000;
      var _ghEndMs = _dayStart.getTime() + _sun.sunset * 60000;
      var _tripStartMs = _startD.getTime();
      var _tripEndMs = _tripStartMs + durationHours * 3600000;
      if (_tripStartMs <= _ghEndMs && _tripEndMs >= _ghStartMs) {
        // The advisory is only useful if it says WHEN. It already computes the
        // window it tested against — sunset−60min → sunset — and then threw
        // both numbers away, so the card said "plan to reach viewpoints 45
        // minutes before local sunset" without ever naming a clock time the
        // user could act on (user report: "cool but we don't know when").
        //
        // The window is stated in the TITLE, next to the badge, because that is
        // the line the card scans; the `sub` keeps the advice. Both labels come
        // from the same two milliseconds the overlap test used, so the sentence
        // cannot disagree with the rule that produced it.
        var _ghFrom = _fmtClock(_ghStartMs);
        var _ghTo = _fmtClock(_ghEndMs);
        opportunities.push({
          id: 'opp_golden_hour',
          icon: '🌅',
          badge: _badge('PHOTO'),
          tag: 'photo',
          // A window that starts before the trip is clipped to the trip's own
          // start, so the pair is a time the user is actually on the trail for
          // rather than a window the rule merely overlapped.
          title: _t('widget.insights.opp.goldenHour', 'Golden trail light window ({from}–{to})', {
            from: _tripStartMs > _ghStartMs ? _fmtClock(_tripStartMs) : _ghFrom,
            to: _ghTo
          }),
          sub: _t('widget.insights.opp.goldenHourSub', 'Soft, directional light creates warm relief. Plan to reach scenic viewpoints 45 minutes before local sunset ({sunset}).', { sunset: _ghTo }),
          // The window travels with the advisory so a surface can place it
          // without re-deriving the rule (and so a second surface can never
          // state a different one).
          windowFromMs: _tripStartMs > _ghStartMs ? _tripStartMs : _ghStartMs,
          windowToMs: _ghEndMs,
          valuation: 'good',
          type: 'opportunity',
          severity: 'low',
          priority: 5
        });
      }
    }
  }

  // Rule 2.4: Overcast Diffuse (80–100% high cloud, no rain) → BALANCED LIGHT
  if (clouds >= TH.OVERCAST_MIN_CLOUDS && rain <= 10) {
    opportunities.push({
      id: 'opp_overcast_diffuse',
      icon: '☁️',
      badge: _badge('BALANCED'),
      tag: 'balanced',
      title: _t('widget.insights.opp.overcast', 'Even, shadow-free daylight'),
      sub: _t('widget.insights.opp.overcastSub', 'Natural cloud diffusion eliminates harsh midday shadows and squint glare. Great for trail portraits and high-contrast terrain navigation.'),
      valuation: 'good',
      type: 'opportunity',
      severity: 'low',
      priority: 4
    });
  }

  // ── 3. Companion & Context Modifiers ────────────────────────────────

  // Rule 3.1: Canine Paw Heat Protection (ambient ≥ 25°C in direct sun or max > 30°C)
  if (hasDog && ((tempMax != null && tempMax > TH.DOG_PAW_TEMP_MAX) || (uvi >= TH.DOG_PAW_UV && temp != null && temp >= TH.DOG_PAW_TEMP))) {
    opportunities.push({
      id: 'opp_paw_heat_protection',
      icon: '🐾',
      badge: _badge('PAW_SAFETY'),
      tag: 'paw_safety',
      title: _t('widget.insights.opp.pawHeat', 'Ground heats up quickly in direct sun'),
      sub: _t('widget.insights.opp.pawHeatSub', 'Asphalt and dry rock reach > 45°C. Perform the 7-second hand test, stick to soft forest soil or grass, and carry dedicated dog hydration.'),
      valuation: 'careful',
      type: 'companion_advisory',
      severity: 'med',
      priority: 9
    });
  }

  // Rule 3.2: High-Intensity Dog Output (run/cycle with dog, by RealFeel)
  if (hasDog && (intensity === 'high' || intensity === 'veryHigh' || actId === 'cycle' || actId === 'run') && feel != null) {
    if (feel > TH.DOG_OUTPUT_DANGER) {
      opportunities.push({
        id: 'opp_dog_heat_danger',
        icon: '🐕',
        badge: _badge('PAW_SAFETY'),
        tag: 'paw_safety',
        title: _t('widget.insights.opp.dogOutputDanger', 'Danger zone for your dog'),
        sub: _t('widget.insights.opp.dogOutputDangerSub', 'RealFeel {feel} exceeds safe dog output. Swap the run for a shaded walk.', { feel: formatTemp(feel) }),
        valuation: 'avoid',
        type: 'companion_advisory',
        severity: 'high',
        priority: 10
      });
    } else if (feel >= TH.DOG_OUTPUT_HIGH) {
      opportunities.push({
        id: 'opp_dog_heat_high',
        icon: '🐕',
        badge: _badge('PAW_SAFETY'),
        tag: 'paw_safety',
        title: _t('widget.insights.opp.dogOutputHigh', 'High heat risk for your dog'),
        sub: _t('widget.insights.opp.dogOutputHighSub', 'RealFeel {feel} with humidity {humidity}% impairs panting cooling. Keep sessions short and shaded.', { feel: formatTemp(feel), humidity: humidity != null ? humidity : '—' }),
        valuation: 'careful',
        type: 'companion_advisory',
        severity: 'med',
        priority: 8
      });
    } else if (feel >= TH.DOG_OUTPUT_MOD) {
      opportunities.push({
        id: 'opp_dog_heat_moderate',
        icon: '🐕',
        badge: _badge('PAW_SAFETY'),
        tag: 'paw_safety',
        title: _t('widget.insights.opp.dogOutputMod', 'Moderate heat for your dog'),
        sub: _t('widget.insights.opp.dogOutputModSub', 'RealFeel {feel}. Monitor hydration and take frequent shaded breaks.', { feel: formatTemp(feel) }),
        valuation: 'good',
        type: 'companion_advisory',
        severity: 'low',
        priority: 6
      });
    }
  }

  // Rule 3.3: Cold & Wet Trail (< 6°C with wet terrain) for dogs
  if (hasDog && temp != null && temp < TH.DOG_COLD_TEMP && rain > 10) {
    opportunities.push({
      id: 'opp_dog_cold_wet',
      icon: '🐕',
      badge: _badge('PAW_SAFETY'),
      tag: 'paw_safety',
      title: _t('widget.insights.opp.dogColdWet', 'Cold and wet trail for your dog'),
      sub: _t('widget.insights.opp.dogColdWetSub', 'Low clearance accelerates heat loss in {temp}°C with wet terrain. Pack an insulated dog coat or a sit-pad for pauses.', { temp: Math.round(temp) }),
      valuation: 'good',
      type: 'companion_advisory',
      severity: 'low',
      priority: 6
    });
  }

  // ── 4. Overnight Shelter Modifiers ──────────────────────────────────

  if (isOvernight) {
    // Rule 4.1: High Wind Exposure (≥ 30 km/h)
    if (wind >= TH.SHELTER_WIND) {
      opportunities.push({
        id: 'opp_shelter_wind',
        icon: '⛺',
        badge: _badge('SHELTER'),
        tag: 'shelter',
        title: _t('widget.insights.opp.shelterWind', 'High wind exposure at camp'),
        sub: _t('widget.insights.opp.shelterWindSub', 'Wind {wind} km/h. Pitch shelter broadside against natural terrain breaks and verify stake security in loose soil.', { wind: wind }),
        valuation: 'careful',
        type: 'shelter_advisory',
        severity: 'med',
        priority: 8
      });
    }

    // Rule 4.2: High Humidity (≥ 85%) + Low Wind (< 5 km/h) → condensation
    if (humidity != null && humidity >= TH.SHELTER_HUMIDITY && wind < TH.SHELTER_CALM_WIND) {
      opportunities.push({
        id: 'opp_shelter_condensation',
        icon: '💧',
        badge: _badge('SHELTER'),
        tag: 'shelter',
        title: _t('widget.insights.opp.shelterCondensation', 'High condensation risk overnight'),
        sub: _t('widget.insights.opp.shelterCondensationSub', 'Humidity {humidity}% with little wind favors condensation. Maximize apex and vestibule venting.', { humidity: humidity }),
        valuation: 'careful',
        type: 'shelter_advisory',
        severity: 'med',
        priority: 7
      });
    }

    // Rule 4.3: Cold Night (tempMin < 5°C) → keep electronics warm
    if (tempMin != null && tempMin < TH.SHELTER_COLD_TEMP) {
      opportunities.push({
        id: 'opp_shelter_cold',
        icon: '🔋',
        badge: _badge('SHELTER'),
        tag: 'shelter',
        title: _t('widget.insights.opp.shelterCold', 'Cold night — keep electronics warm'),
        sub: _t('widget.insights.opp.shelterColdSub', 'Low of {temp}°C. Keep electronics, powerbanks, and hollow-fiber water filters inside your sleep system.', { temp: formatTemp(tempMin) }),
        valuation: 'good',
        type: 'shelter_advisory',
        severity: 'low',
        priority: 5
      });
    }
  }

  // Sort by priority descending
  opportunities.sort(function (a, b) { return (b.priority || 0) - (a.priority || 0); });

  return opportunities;
}

/**
 * Pre-Trip Feasibility Preview for the Trip Designer Stepper.
 * Returns a concise guidance snippet for the What (Step 3) stage.
 */
export function getDesignerOpportunityPreview(state, weatherData) {
  var opps = evaluateOpportunities(state, weatherData);
  if (!opps || !opps.length) return null;
  var top = opps[0];
  return {
    badge: top.badge,
    title: top.title,
    sub: top.sub,
    icon: top.icon,
    isTacticalShift: top.type === 'tactical_shift',
    windowLabel: top.windowLabel || null
  };
}

export const TripOpportunityEngine = {
  OPPORTUNITY_TAGS,
  THRESHOLDS: TH,
  normalizeActivity,
  bandForTemp,
  formatTemp,
  evaluateOpportunities,
  findOpportunityWindow,
  getDesignerOpportunityPreview
};

if (typeof globalThis !== 'undefined') {
  globalThis.TripOpportunityEngine = TripOpportunityEngine;
}