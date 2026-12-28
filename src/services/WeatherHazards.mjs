/**
 * WeatherHazards.mjs — SINGLE SOURCE OF TRUTH for weather hazard handling
 * =========================================================================
 *
 * Every surface that grades weather hazards (Active Trip hero + stepper,
 * Trip Score, Insights & Warnings, briefing risks, Weather Timeline and
 * Forecast widgets) must answer one question identically:
 *
 *   "A hazard was detected, but is it INSIDE the trip's range?"
 *
 * RULE (user request 2026-09): when conditions detect a hazard that falls
 * OUTSIDE the trip's range, it is a YELLOW warning ONLY — informational.
 * The user is told the hazard's time and that it lies outside the trip
 * duration. Out-of-window hazards must NEVER behave like in-window ones:
 * no red severity, no launch-blocking acknowledgement gate, no score
 * deduction, no red stepper step. In-window hazards keep their native
 * severity (red stays red).
 *
 * ACTIVITY RULE (user decision 2026-09): the heat/cold SEVERE lines move
 * with the trip's effort intensity — the same temperature is not equally
 * dangerous to a walker and a runner. Heat: intense effort produces body
 * heat, so the severe line DROPS (36° low / 34° mod / 30° high — e.g. a
 * hike at 34°C is severe, a run at 30°C is severe). Cold: intense effort
 * in the cold means sweat + wind chill (cycling/running), so the severe
 * line RISES (−3° low / −1° mod / +1° high). The MED "Hot day" / freeze
 * lines move a half-step in the same directions. Consumers without a trip
 * context (forecast cards, timeline) use the unadjusted baselines via
 * activityAdjustedThresholds(undefined).
 *
 * WINDOW DEFINITION (user decision 2026-09): the trip window is REAL
 * hours — [startMs, startMs + durationDays·86400000). A quick trip that
 * starts 06:11 with durationDays 0.1 ends 08:35 the SAME day; a hazard at
 * 18:00 that day is AFTER the trip and downgrades to yellow. Hazards
 * before startMs (e.g. pre-dawn before a 06:11 start) downgrade too.
 *
 * CONTEXT RULE (user decision 2026-09): the downgrade applies EVERYWHERE
 * a trip draft exists — forecast/timeline widgets included. With NO draft
 * (pure forecast browsing) there is no window: native severity applies.
 *
 * CONSUMPTION:
 *   - Pure ESM: `import { … } from '/js/services/WeatherHazards.mjs'`.
 *   - Legacy/no-import surfaces (ActiveTripView include pipeline) reach
 *     the same functions through a widget-owned window bridge (the bridge
 *     lives in the module that loads first for those surfaces and is
 *     recorded in scripts/window-namespace-repo-baseline.json).
 *
 * NOTE ON COPY: hazard list copy in this app is hardcoded English at the
 * render sites; this module keeps message building here so surfaces can't
 * drift, and consumers append the fragment to their existing row text.
 *
 * This module is pure: NO window.* writes, NO imports. Tests:
 *   node src/services/WeatherHazards.tests.js
 */

'use strict';

const DAY_MS = 86400000;

/**
 * The canonical red/yellow hazard thresholds — the single home of the
 * values previously hand-duplicated as `WT_HAZ` in WeatherTimelineWidget
 * (rain ≥60 heavy / ≥80 severe, wind ≥40 high / ≥45 severe, freeze ≤0 /
 * ≤-3 severe, heat ≥30 hot / ≥36 heatwave). Consumers import this; the
 * timeline module re-exports it under the legacy WT_HAZ name so older
 * importers keep working against one constant set.
 */
export const HAZARD_THRESHOLDS = Object.freeze({
  rainHeavy: 60,
  rainSevere: 80,
  windHigh: 40,
  windSevere: 45,
  freeze: 0,
  freezeSevere: -3,
  heatHigh: 30,
  heatSevere: 36,
});

// ── Activity-aware severity (user decision 2026-09) ─────────────────────
// Effort scales how dangerous a temperature is: intense exercise produces
// body heat (heat risk starts LOWER) but sweats + wind-chills in the cold
// (cold risk starts HIGHER). See the ACTIVITY RULE in the header.
//
// Current contract: the old top-tier `high` values were promoted to `veryHigh`
// (run). `cycle` now sits on the vacated `high` tier, so `high` has its own
// middle adjustment between `mod` and `veryHigh`.
export const EFFORT_HEAT_DROP = Object.freeze({ low: 0, mod: 2, high: 4, veryHigh: 6 });
export const EFFORT_COLD_RISE = Object.freeze({ low: 0, mod: 2, high: 3, veryHigh: 4 });

/** How many degrees the heat-SEVERE line drops for an effort level. */
export function effortHeatDrop(intensity) {
  return EFFORT_HEAT_DROP[intensity] || 0;
}

/** How many degrees the cold-SEVERE line rises for an effort level. */
export function effortColdRise(intensity) {
  return EFFORT_COLD_RISE[intensity] || 0;
}

/**
 * Activity-adjusted heat/cold thresholds for a trip's effort intensity
 * ('low' | 'mod' | 'high'; anything else, incl. no context, returns the
 * baselines). Wind/rain thresholds are effort-blind and stay on
 * HAZARD_THRESHOLDS. MED lines move a half-step with effort; SEVERE lines
 * move the full drop/rise.
 */
export function activityAdjustedThresholds(intensity) {
  const drop = effortHeatDrop(intensity);
  const rise = effortColdRise(intensity);
  return {
    heatMed: HAZARD_THRESHOLDS.heatHigh,                      // 30 — flat
    heatSevere: HAZARD_THRESHOLDS.heatSevere - drop,          // 36 / 34 / 30
    coldMed: HAZARD_THRESHOLDS.freeze + Math.round(rise / 2), // 0 / 1 / 2
    coldSevere: HAZARD_THRESHOLDS.freezeSevere + rise,        // -3 / -1 / +1
    intensity: intensity || '',
  };
}

// ── Trip window (real hours) ────────────────────────────────────────────

function _pad(n) {
  return (n < 10 ? '0' : '') + n;
}

/** Local calendar-day key "YYYY-MM-DD" for a Date. */
export function dateKeyOfDate(d) {
  return d.getFullYear() + '-' + _pad(d.getMonth() + 1) + '-' + _pad(d.getDate());
}

/**
 * Real-hours trip window from a draft.
 * Returns { startMs, endMs, startKey, endKey } or null when there is no
 * usable start date / positive duration. endMs = startMs + durationDays
 * (fractional sub-day trips end the same day at the exact time).
 */
export function tripWindowFromDraft(draft) {
  if (!draft) return null;
  const start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return null;
  let dur = Number(draft.durationDays);
  // A sub-day trip is authored in HOURS (`durationHours`), and a draft can
  // still carry the whole-day `durationDays` it was shaped from — taking the
  // day value there widened a 09:32–17:35 walk into a 24-hour window, so a
  // 22:00 downpour counted as "on route" (user report). Hours win ONLY against
  // that whole-day placeholder; an explicit multi-day span (days: 2) still
  // wins, which is the documented rule the designer's score draft follows.
  const hours = Number(draft.durationHours);
  if (dur === 1 && isFinite(hours) && hours > 0 && hours < 24) dur = hours / 24;
  if (!isFinite(dur) || dur <= 0) return null;
  const startMs = start.getTime();
  const endMs = startMs + dur * DAY_MS;
  return {
    startMs,
    endMs,
    startKey: dateKeyOfDate(start),
    endKey: dateKeyOfDate(new Date(endMs)),
    // Sub-day trips (durationDays < 1, e.g. a 2–3h quick loop) — consumers
    // skip calendar days whose hours all fall outside the window.
    subDay: dur < 1,
  };
}

/**
 * Normalize a hazard time to epoch ms. Accepts:
 *   - a number (epoch ms)
 *   - an ISO string / date-only string
 *   - { dt } / { time, dateKey } convenience shapes
 * Returns null when no time can be resolved (callers then fall back to
 * date-key classification via relationByDateKey).
 */
export function resolveHazardWhen(hazard) {
  if (hazard == null) return null;
  let v = hazard;
  if (typeof hazard === 'object') {
    if (hazard.whenMs != null) v = hazard.whenMs;
    else if (hazard.dt != null) v = hazard.dt * 1000;
    else if (hazard.timeMs != null) v = hazard.timeMs;
    else if (typeof hazard.time === 'number') v = hazard.time;
    else if (typeof hazard.time === 'string') {
      const ms = Date.parse(hazard.time);
      if (!isNaN(ms)) return ms;
      v = hazard; // cannot combine with a dateKey here
    } else return null;
  }
  const n = Number(v);
  if (!isFinite(n)) {
    const parsed = Date.parse(String(v));
    return isNaN(parsed) ? null : parsed;
  }
  return n;
}

/**
 * Time-level classification: 'in' | 'before' | 'after' | 'noWindow'.
 * 'noWindow' = no trip window (pure browsing) — native severity applies.
 */
export function relationForTime(timeMs, window) {
  if (!window || !isFinite(timeMs)) return 'noWindow';
  if (timeMs < window.startMs) return 'before';
  if (timeMs >= window.endMs) return 'after';
  return 'in';
}

/**
 * Date-key-level classification used when a hazard has no resolvable time
 * (day summaries without slot hours). A day wholly before the start date
 * is 'before'; wholly after the end date is 'after'; anything else — the
 * start/end day itself, whose exact time is unknown — is conservatively
 * 'in' so a partially-overlapping day never downgrades a real red hazard.
 */
export function relationForDateKey(dateKey, window) {
  if (!window || !dateKey) return 'noWindow';
  if (String(dateKey) < window.startKey) return 'before';
  if (String(dateKey) > window.endKey) return 'after';
  return 'in';
}

/**
 * Pick the best relation for a hazard: time-level when a time resolves,
 * date-key-level otherwise.
 */
export function hazardRelation(hazard, window) {
  const timeMs = resolveHazardWhen(hazard);
  if (timeMs != null) return relationForTime(timeMs, window);
  const key = hazard && (hazard.dateKey || (hazard.dateISO && String(hazard.dateISO).slice(0, 10)));
  if (key) return relationForDateKey(key, window);
  return 'noWindow';
}

/**
 * THE RULE. Applies the trip-window downgrade to one hazard record.
 * hazard: { severity: 'red'|'yellow'|..., whenMs/dt/time/dateKey optional }
 * Returns { displaySeverity, relation, outsideTrip } — out-of-window
 * hazards are forced to 'yellow' and flagged outsideTrip:true.
 */
export function applyTripWindowRule(hazard, window) {
  const relation = hazardRelation(hazard, window);
  const sev = hazard && hazard.severity;
  if (relation === 'in' || relation === 'noWindow') {
    return { displaySeverity: sev || 'yellow', relation, outsideTrip: false };
  }
  // before / after — informational yellow only, NEVER red.
  return { displaySeverity: 'yellow', relation, outsideTrip: true };
}

// ── Human copy (out-of-window note) ─────────────────────────────────────

function _fmtClock(ms) {
  try {
    if (typeof window !== 'undefined' && window.TimeFormat && typeof window.TimeFormat.formatClock === 'function') {
      return window.TimeFormat.formatClock(ms);
    }
  } catch (_) { /* fallback */ }
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor &&
        typeof window.TripTimeAdvisor.TimeFormat === 'object' &&
        typeof window.TripTimeAdvisor.TimeFormat.formatClock === 'function') {
      return window.TripTimeAdvisor.TimeFormat.formatClock(ms);
    }
  } catch (_) { /* fallback */ }
  const d = new Date(ms);
  return _pad(d.getHours()) + ':' + _pad(d.getMinutes());
}

function _fmtDay(ms) {
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[d.getMonth()] + ' ' + d.getDate();
}

function _fmtDayTime(ms) {
  const d = new Date(ms);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  return wd + ' ' + _fmtDay(ms) + ' ' + _fmtClock(ms);
}

/**
 * Short time label for a hazard ("Wed 14:00", or "Sep 6" when only a date
 * is known) — the "inform the user of the time of those hazards" part.
 */
export function hazardTimeLabel(hazard) {
  const timeMs = resolveHazardWhen(hazard);
  if (timeMs != null) return _fmtDayTime(timeMs);
  const key = hazard && (hazard.dateKey || (hazard.dateISO && String(hazard.dateISO).slice(0, 10)));
  if (key) {
    const parsed = new Date(key + 'T00:00:00');
    return isNaN(parsed.getTime()) ? key : _fmtDay(parsed.getTime());
  }
  return '';
}

/**
 * The "outside the trip" fragment surfaces append to an out-of-window
 * hazard's copy — names the hazard time AND the direction, e.g.
 *   " · Wed 18:00 — after your trip ends (Sep 4, 08:35)"
 *   " · Wed 04:30 — before your trip starts (Sep 4, 06:11)"
 */
export function outsideTripNote(hazard, window) {
  if (!window) return '';
  const relation = hazardRelation(hazard, window);
  if (relation !== 'before' && relation !== 'after') return '';
  const timeLbl = hazardTimeLabel(hazard);
  if (relation === 'before') {
    return ' · ' + timeLbl + ' — before your trip starts (' + _fmtDay(new Date(window.startMs)) + ', '
      + _fmtClock(window.startMs) + ')';
  }
  return ' · ' + timeLbl + ' — after your trip ends (' + _fmtDay(new Date(window.endMs)) + ', '
    + _fmtClock(window.endMs) + ')';
}

/**
 * Classify every hazard in a list under the window rule (pure map).
 * Returns the same array length with displaySeverity / relation /
 * outsideTrip / note fields added. In-window + no-window records keep
 * their native severity untouched.
 */
export function classifyHazardList(hazards, window) {
  if (!Array.isArray(hazards)) return hazards;
  return hazards.map(function (hz) {
    const rule = applyTripWindowRule(hz, window);
    const out = Object.assign({}, hz, rule);
    if (rule.outsideTrip) out.note = outsideTripNote(hz, window);
    return out;
  });
}

/**
 * Resolve an hourly slot's epoch time in ms.
 * Supports explicit whenMs, dt (seconds), ISO time string, or clock string ("06:00")
 * combined with dayDateKey ("YYYY-MM-DD").
 */
export function resolveSlotWhen(slot, dayDateKey) {
  if (!slot) return null;
  const s = (typeof slot === 'object' && slot.slot && typeof slot.slot === 'object') ? slot.slot : slot;
  if (s.whenMs != null && isFinite(Number(s.whenMs))) return Number(s.whenMs);
  if (s.dt != null && isFinite(Number(s.dt))) return Number(s.dt) * 1000;
  if (slot.dt != null && isFinite(Number(slot.dt))) return Number(slot.dt) * 1000;
  const t = s.time != null ? s.time : slot.time;
  if (typeof t === 'number' && isFinite(t)) return t;
  if (typeof t === 'string' && t.trim()) {
    const str = t.trim();
    const parsed = Date.parse(str);
    if (!isNaN(parsed) && str.indexOf(':') !== -1 && str.length > 8) return parsed;
    // Clock time like "06:00" or "06:00:00"
    const hm = /^(\d{1,2}):(\d{2})/.exec(str);
    if (hm && dayDateKey) {
      const parsedDay = new Date(dayDateKey + 'T' + _pad(Number(hm[1])) + ':' + hm[2] + ':00');
      if (!isNaN(parsedDay.getTime())) return parsedDay.getTime();
    }
  }
  return null;
}

/**
 * Filter an array of hourly slots to those falling strictly inside [startMs, endMs].
 */
export function filterHourlySlotsInWindow(slots, window, dayDateKey) {
  if (!Array.isArray(slots) || !slots.length || !window) return [];
  const key = dayDateKey || window.startKey;
  return slots.filter(function (slot) {
    const whenMs = resolveSlotWhen(slot, key);
    if (whenMs == null) return false;
    return relationForTime(whenMs, window) === 'in';
  });
}

/**
 * Aggregate telemetry across in-window slots for sub-day trips.
 * Returns { temp, tempMin, tempMax, feel, feelMax, wind, windMin, gust, rain,
 *          rainMin, precipMm, snowMm, uvi, humidity, clouds }
 * or null when no slots have valid temperature.
 *
 * `rain`/`rainMin` are precipitation PROBABILITY %, while `precipMm`/`snowMm`
 * are the AMOUNT per 3h block (the WeatherSlot contract's millimetres, `null`
 * when the provider does not measure it). They are separate answers to separate
 * questions — a 20% chance of 12 mm is not a 80% chance of 0.4 mm — so a
 * surface that shows one must not read it as the other.
 *
 * `gust` is the scope's PEAK gust (km/h) and is `null` when no in-window slot
 * states one — a gust is a warning, so only its high is aggregated, and a
 * missing measurement must not become 0.
 */
export function aggregateSubDayWeather(slots) {
  if (!Array.isArray(slots) || !slots.length) return null;
  let maxTemp = -Infinity, minTemp = Infinity;
  let minFeel = Infinity, maxFeel = -Infinity;
  let minEffective = Infinity, minEffectiveMeta = null;
  let maxWind = -Infinity, minWind = Infinity;
  let maxGust = -Infinity;
  let maxRain = -Infinity, minRain = Infinity;
  let maxPrecip = -Infinity, maxSnow = -Infinity;
  let maxUvi = -Infinity;
  let maxHum = -Infinity, minHum = Infinity;
  let maxClouds = -Infinity;
  let count = 0;

  for (let i = 0; i < slots.length; i++) {
    const item = slots[i];
    const s = (item && item.slot && typeof item.slot === 'object') ? item.slot : item;
    if (!s) continue;
    count++;
    const t = Number(s.temp);
    if (isFinite(t)) {
      if (t > maxTemp) maxTemp = t;
      if (t < minTemp) minTemp = t;
    }
    const f = Number(s.feel != null ? (typeof s.feel === 'number' ? s.feel : parseFloat(String(s.feel))) : s.temp);
    if (isFinite(f)) {
      if (f < minFeel) minFeel = f;
      if (f > maxFeel) maxFeel = f;
    }
    // Trip Dialed Real Feel: the coldest effective reading in the same scope,
    // taken from the slots the WeatherService already enriched. Null when no
    // slot states one (older payloads) — the callers then keep their own
    // fallback instead of treating a missing reading as a number.
    if (s.effectiveC != null && isFinite(Number(s.effectiveC))) {
      const eff = Number(s.effectiveC);
      if (eff < minEffective) {
        minEffective = eff;
        minEffectiveMeta = (s.effectiveMeta && typeof s.effectiveMeta === 'object') ? s.effectiveMeta : null;
      }
    }
    const w = Number(s.wind != null ? s.wind : (s.g != null ? s.g : null));
    if (isFinite(w)) {
      if (w > maxWind) maxWind = w;
      if (w < minWind) minWind = w;
    }
    // Gusts: only the PEAK matters (a gust is a warning, and the low end of a
    // gust range is just the steady wind again). null stays null.
    const g = (s.gust == null) ? NaN : Number(s.gust);
    if (isFinite(g) && g > maxGust) maxGust = g;
    const r = Number(s.rain != null ? s.rain : (s.r != null ? s.r : null));
    if (isFinite(r)) {
      if (r > maxRain) maxRain = r;
      if (r < minRain) minRain = r;
    }
    // Amounts: `null` means "not measured" (Number(null) is 0, so the guard
    // has to be explicit — a missing reading must not enter the range as 0 mm).
    const p = (s.precipMm == null) ? NaN : Number(s.precipMm);
    if (isFinite(p) && p > maxPrecip) maxPrecip = p;
    const sn = (s.snowMm == null) ? NaN : Number(s.snowMm);
    if (isFinite(sn) && sn > maxSnow) maxSnow = sn;
    const u = Number(s.uvi);
    if (isFinite(u) && u > maxUvi) maxUvi = u;
    const h = Number(s.humidity);
    if (isFinite(h)) {
      if (h > maxHum) maxHum = h;
      if (h < minHum) minHum = h;
    }
    const c = Number(s.clouds);
    if (isFinite(c) && c > maxClouds) maxClouds = c;
  }

  if (!count || !isFinite(maxTemp)) return null;

  return {
    temp: maxTemp,
    tempMin: isFinite(minTemp) ? minTemp : maxTemp,
    tempMax: maxTemp,
    feel: isFinite(minFeel) ? minFeel : maxTemp,
    feelMax: isFinite(maxFeel) ? maxFeel : maxTemp,
    effective: isFinite(minEffective) ? minEffective : null,
    effectiveMeta: minEffectiveMeta,
    wind: isFinite(maxWind) ? maxWind : 0,
    windMin: isFinite(minWind) ? minWind : 0,
    gust: isFinite(maxGust) ? maxGust : null,
    rain: isFinite(maxRain) ? maxRain : 0,
    rainMin: isFinite(minRain) ? minRain : 0,
    // null (not 0) when no in-window slot carried an amount: an unmeasured
    // block must not read as "no rain".
    precipMm: isFinite(maxPrecip) ? maxPrecip : null,
    snowMm: isFinite(maxSnow) ? maxSnow : null,
    uvi: isFinite(maxUvi) ? maxUvi : 0,
    humidity: isFinite(maxHum) ? maxHum : null,
    humidityMin: isFinite(minHum) ? minHum : null,
    clouds: isFinite(maxClouds) ? maxClouds : null,
  };
}

// ── Legacy bridge (sanctioned window global) ─────────────────────────────
// No-import surfaces (ActiveTripView include pipeline, briefing fallbacks)
// cannot import ESM; they read the same rule functions from this bridge,
// mirroring the GearKit / GearTaxonomy precedent. Recorded in
// scripts/window-namespace-repo-baseline.json. Guarded so the module stays
// pure in Node/SSR contexts without a window.
if (typeof window !== 'undefined') {
  window.WeatherHazards = {
    HAZARD_THRESHOLDS,
    EFFORT_HEAT_DROP,
    EFFORT_COLD_RISE,
    effortHeatDrop,
    effortColdRise,
    activityAdjustedThresholds,
    tripWindowFromDraft,
    dateKeyOfDate,
    resolveHazardWhen,
    relationForTime,
    relationForDateKey,
    hazardRelation,
    applyTripWindowRule,
    hazardTimeLabel,
    outsideTripNote,
    classifyHazardList,
    resolveSlotWhen,
    filterHourlySlotsInWindow,
    aggregateSubDayWeather,
  };
}

