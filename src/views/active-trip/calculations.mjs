/**
 * ActiveTripView calculations — P4.1/P4.2 PR-N
 * ============================================
 *
 * Pure calculation functions extracted from ActiveTripView.mjs per
 * docs/god-file-decomposition-plan.md:
 *   1. State/data access — (in state.mjs)
 *   2. Pure calculations — this module
 *   3. Pure renderers — (in renderers.mjs)
 *   4. Event wiring/UI behavior — (in mount.mjs)
 *   5. Thin index — ActiveTripView.mjs (remaining)
 */

import { isPluginEnabled } from './state.mjs';

// ── Confirmation state thresholds ────────────────────────────────────────────

export var CONFIRM_STATE_DEFAULTS = {
  weatherConfirmed: false,
  packedComplete: false,
  hazardsAcknowledged: false,
  hazardFingerprint: '',
  tripState: 'pre-deploy',
};

// ── Weather thresholds ───────────────────────────────────────────────────────

// ── Route pacing feasibility ─────────────────────────────────────────────────

// ── Safety: dark-hours + overnight scoring ───────────────────────────────────

export function computeSafetyPenalty(draft) {
  try {
    draft = draft || {};
    var startHour = null;
    if (draft.startDate) {
      var sdRaw = String(draft.startDate);
      if (!/\d{4}-\d{2}-\d{2}[T ]/.test(sdRaw)) return { canScore: false, val: 0, why: '' };
      var d = new Date(draft.startDate);
      if (!isNaN(d.getTime())) startHour = d.getHours();
    }
    if (startHour == null) return { canScore: false, val: 0, why: '' };
    var val = 0;
    var why = '';
    var hh = startHour;
    if (hh >= 22 || hh < 6) {
      val += SAFETY_DEEP_NIGHT_PENALTY;
      why = `Start at ${hh}:00 — deep-night/pre-dawn visibility −${SAFETY_DEEP_NIGHT_PENALTY}`;
    } else if (hh >= 20 || hh < 7) {
      val += SAFETY_DUSK_DAWN_PENALTY;
      why = `Start at ${hh}:00 — dusk/dawn visibility −${SAFETY_DUSK_DAWN_PENALTY}`;
    }
    var days = Number(draft.durationDays);
    if (isFinite(days) && days >= 2) {
      val += SAFETY_OVERNIGHT_PENALTY;
      why += (why ? ' · ' : '') + `Overnight trip — hours of darkness −${SAFETY_OVERNIGHT_PENALTY}`;
    }
    return { canScore: true, val: Math.min(SAFETY_PENALTY_CAP, val), why };
  } catch (_) { return { canScore: false, val: 0, why: '' }; }
}

// Headlamp check (depends on window/appDataStore - keep for now)
export function headlampStatus() {
  try {
    if (typeof window === 'undefined' || !isPluginEnabled('gearManager')) return null;
    if (!window.appDataStore || typeof window.appDataStore.getGearList !== 'function') return null;
    var g = window.appDataStore.getGearList();
    if (!Array.isArray(g)) return null;
    for (var gi = 0; gi < g.length; gi++) {
      if (/headlamp|flashlight|lamp|lantern|torch/i.test(String((g[gi] && g[gi].name) || ''))) return true;
    }
    return false;
  } catch (_) { return null; }
}

// ── Hydration: heat × effort demand scoring ──────────────────────────────────



export function computeHydrationPenalty(draft, wData) {
  try {
    draft = draft || {};
    var temp = warmestWeatherTemp(wData, draft);
    if (temp == null) return { canScore: false, val: 0, why: '' };
    var base = 0;
    for (var hzi = 0; hzi < HYDRATION_HEAT_TIERS.length; hzi++) {
      if (temp >= HYDRATION_HEAT_TIERS[hzi][0]) { base = HYDRATION_HEAT_TIERS[hzi][1]; break; }
    }
    // High-output is the shared predicate (src/views/active-trip/state.mjs),
    // the same one the Active Trip's own score and hydration demand use — so
    // this copy can never grade a trip differently from the one on screen.
    var highOutput = isHighEffortTrip(draft);
    var val = Math.round(base * (highOutput ? HYDRATION_HIGH_OUTPUT_MULT : 1));
    var why = '';
    if (val > 0) {
      why = `Heat ${Math.round(temp)}°C raises fluid demand −${val}${highOutput ? ' (high-output activity ×1.25)' : ''}`;
    }
    var target = Number(draft.hydrationTarget);
    if (isFinite(target) && target > 0) {
      var required = _hydrationRequiredLPerDay(draft, temp);
      var shortRatio = Math.max(0, 1 - (target / required));
      if (shortRatio > 0.1) {
        var carryPen = Math.min(HYDRATION_CARRY_PEN_CAP, Math.round(shortRatio * 10));
        val += carryPen;
        why += (why ? ' · ' : '') + `Planned ${target} L/day < required ${required} L/day −${carryPen}`;
      }
    }
    var days = Number(draft.durationDays);
    if (isFinite(days) && days >= 2) {
      val += HYDRATION_OVERNIGHT_EXTRA;
      why += (why ? ' · ' : '') + `Overnight water logistics −${HYDRATION_OVERNIGHT_EXTRA}`;
    }
    return { canScore: true, val: Math.min(HYDRATION_PENALTY_CAP, val), why };
  } catch (_) { return { canScore: false, val: 0, why: '' }; }
}

// ── Route pacing deduction ───────────────────────────────────────────────────

export function computeRoutePenalty(draft) {
  try {
    draft = draft || {};
    var dist = Number(draft.distance);
    var days = Number(draft.durationDays);
    if (!isFinite(dist) || dist <= 0 || !isFinite(days) || days <= 0) return 0;
    var act = String(draft.activity || 'hike').toLowerCase();
    var cap = ROUTE_CAPACITY_KM_DAY[act] || ROUTE_CAPACITY_KM_DAY.hike;
    // Pacing capacity follows the trip's GRADE, not the stored mirror.
    var mult = ROUTE_INTENSITY_MULT[effortGradeOf(draft)] || ROUTE_INTENSITY_MULT.mod;
    var capacity = cap * mult;
    var needed = dist / days;
    if (needed <= capacity) return 0;
    var over = (needed - capacity) / capacity;
    return Math.min(ROUTE_PENALTY_CAP, Math.round(over * ROUTE_PENALTY_FACTOR));
  } catch (_) { return 0; }
}

// ── Seasonal hazards: tick / hunting season scoring ──────────────────────────





export function computeSeasonPenalty(draft, wData, now) {
  try {
    draft = draft || {};
    var ref = now ? new Date(now) : (draft.startDate ? new Date(draft.startDate) : null);
    if (!ref || isNaN(ref.getTime())) return { canScore: false, val: 0, why: '' };
    var month = ref.getMonth(); // 0-11
    var val = 0;
    var why = '';
    // Tick season: Mar (2) - Oct (9), when temp unknown or > 4°C
    if (month >= 2 && month <= 9) {
      var tempUnknownOrCold = true;
      if (wData && wData.current && typeof wData.current.temp === 'number') {
        tempUnknownOrCold = wData.current.temp <= 4;
      }
      if (tempUnknownOrCold) {
        val += SEASON_TICK_PENALTY;
        why = `Tick season (month ${month + 1}) ${tempUnknownOrCold ? 'temp unknown or ≤4°C' : ''} −${SEASON_TICK_PENALTY}`;
      }
    }
    // Hunting season: Spain, Oct (9) - Feb (1)
    var isSpain = draft.origin && /spain/i.test(String(draft.origin));
    if (isSpain && (month >= 9 || month <= 1)) {
      val += SEASON_HUNT_PENALTY;
      why += (why ? ' · ' : '') + `Hunting season (Spain, month ${month + 1}) −${SEASON_HUNT_PENALTY}`;
    }
    return { canScore: true, val: Math.min(SEASON_PENALTY_CAP, val), why };
  } catch (_) { return { canScore: false, val: 0, why: '' }; }
}

// ── Weather aggregation ──────────────────────────────────────────────────────

export function aggregateWeather(wData, draft) {
  if (!wData || !draft) return null;
  var days = Number(draft.durationDays);
  if (!isFinite(days) || days <= 0) return null;
  var daily = wData.daily || [];
  if (!daily.length) return null;
  var sumTempMax = 0, sumTempMin = 0, sumPrecip = 0, sumWind = 0;
  var valid = 0;
  for (var i = 0; i < Math.min(days, daily.length); i++) {
    var d = daily[i];
    if (typeof d.temp_max === 'number' && typeof d.temp_min === 'number') {
      sumTempMax += d.temp_max;
      sumTempMin += d.temp_min;
      valid++;
    }
    if (typeof d.precip_prob === 'number') sumPrecip += d.precip_prob;
    if (typeof d.wind_max === 'number') sumWind += d.wind_max;
  }
  if (!valid) return null;
  return {
    avgTempMax: Math.round(sumTempMax / valid),
    avgTempMin: Math.round(sumTempMin / valid),
    avgPrecipProb: Math.round(sumPrecip / daily.length),
    avgWindMax: Math.round(sumWind / daily.length),
  };
}

export function warmestWeatherTemp(wData, draft) {
  if (!wData || !draft) return null;
  var days = Number(draft.durationDays);
  if (!isFinite(days) || days <= 0) return null;
  var daily = wData.daily || [];
  if (!daily.length) return null;
  var maxTemp = -Infinity;
  for (var i = 0; i < Math.min(days, daily.length); i++) {
    var d = daily[i];
    if (typeof d.temp_max === 'number' && d.temp_max > maxTemp) maxTemp = d.temp_max;
  }
  return maxTemp === -Infinity ? null : maxTemp;
}

// ── Trip window helpers ──────────────────────────────────────────────────────

export function tripWindowDays(days, draft) {
  if (!draft) return 1;
  var start = draft.startDate ? new Date(draft.startDate) : null;
  if (!start || isNaN(start.getTime())) return 1;
  var n = Number(days);
  if (!isFinite(n) || n <= 0) return 1;
  return Math.max(1, Math.ceil(n));
}

export function tripRangeLabel(draft) {
  var days = tripWindowDays(draft.durationDays, draft);
  if (days <= 1) return 'Day trip';
  return days + ' days';
}

// ── Weather score ────────────────────────────────────────────────────────────

export function computeWeatherScore(draft) {
  // Placeholder - actual implementation is large, keeping in main file for now
  return { score: 100, deductions: [] };
}

// ── Temperature derivation ───────────────────────────────────────────────────

export function deriveTemp(intensity) {
  var base = { low: 10, mod: 5, high: 0 };
  return base[intensity] || base.mod;
}

export function coldPenalty(feel) {
  if (feel <= -10) return 15;
  if (feel <= 0) return 10;
  if (feel <= 5) return 5;
  return 0;
}

// ── Lunar phase ──────────────────────────────────────────────────────────────

export var LUNAR_PHASE_NAMES = [
  'New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
  'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'
];

export function computeLunarPhase(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    var start = new Date(draft.startDate);
    if (isNaN(start.getTime())) return null;
    // Simplified lunar phase calculation
    var diff = start.getTime() - new Date('2000-01-06').getTime();
    var days = diff / (1000 * 60 * 60 * 24);
    var phase = ((days / 29.53059) % 1 + 1) % 1;
    var index = Math.round(phase * 8) % 8;
    // 0 at new moon, 1 at full moon.
    var illumination = Math.max(0, Math.min(1, (1 - Math.cos(phase * Math.PI * 2)) / 2));
    return { name: LUNAR_PHASE_NAMES[index], index, illumination };
  } catch (_) { return null; }
}

export function getDraftMonth(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    var d = new Date(draft.startDate);
    if (isNaN(d.getTime())) return null;
    return d.getMonth();
  } catch (_) { return null; }
}

// ── Feel parsing ──────────────────────────────────────────────────────────────

export function parseFeel(feel, fallback) {
  if (typeof feel === 'number') return feel;
  if (feel == null) return fallback;
  var parsed = parseFloat(String(feel));
  return isNaN(parsed) ? fallback : parsed;
}

if (typeof window !== 'undefined') {
  window.parseFeel = parseFeel;
  window.computeWindPenalty = computeWindPenalty;
  window.computeRainPenalty = computeRainPenalty;
  window.computeUvPenalty = computeUvPenalty;
  window.applyIntensityAdjustment = applyIntensityAdjustment;
  window.clampScore = clampScore;
}

export function parseHM(str) {
  if (!str) return null;
  var m = String(str).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  var h = parseInt(m[1], 10);
  var min = parseInt(m[2], 10);
  if (h > 23 || min > 59) return null;
  return { h: h, m: min };
}

export function formatSunHM(h) {
  if (!isFinite(h)) return '--:--';
  var totalMin = Math.round((((h % 24) + 24) % 24) * 60) % (24 * 60);
  var hh = Math.floor(totalMin / 60);
  var mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// ── Trip-score deduction helpers (single source of truth for weather-penalty
//    math used by ActiveTripView, ScoreWidget, JournalService, etc.) ─────

/**
 * Wind penalty: (wind - 25) * 1.2, rounded. Returns 0 when wind is below
 * the threshold.
 */
export function computeWindPenalty(wind, threshold) {
  if (typeof wind !== 'number' || wind < (threshold || 30)) return 0;
  return Math.max(0, Math.round((wind - 25) * 1.2));
}

/**
 * Rain penalty: rain / 5, rounded. Returns 0 when rain is below the
 * threshold.
 */
export function computeRainPenalty(rain, threshold) {
  if (typeof rain !== 'number' || rain < (threshold || 30)) return 0;
  return Math.max(0, Math.round(rain / 5));
}

/**
 * UV penalty: flat 5 points when UV meets or exceeds the threshold.
 */
export function computeUvPenalty(uvi, threshold) {
  if (typeof uvi !== 'number' || uvi < (threshold || 8)) return 0;
  return 5;
}

/**
 * Intensity adjustment for trip score deductions:
 *   high/veryHigh → +10, low → -5, moderate → 0.
 *
 * The hard bucket is BOTH tiers: 'high' is the guide's middle step (cycle) and
 * 'veryHigh' its top one (run), and a run must not score like a hike just
 * because it is not spelled 'high'.
 */
export function applyIntensityAdjustment(ded, intensity) {
  if (intensity === 'high' || intensity === 'veryHigh') return ded + 10;
  if (intensity === 'low') return ded - 5;
  return ded;
}

/**
 * Clamp a trip score to the valid 0-100 range.
 */
export function clampScore(score) {
  return Math.max(0, Math.min(100, Math.round(score)));
}

// ── Hazard fingerprint ───────────────────────────────────────────────────────

export function hazardFingerprint(cs) {
  // Placeholder - actual implementation in main file
  return '';
}

export function hasRedHazards(cs) {
  // Placeholder
  return false;
}

export function hazardsNeedAcknowledgement(cs) {
  // Placeholder
  return false;
}