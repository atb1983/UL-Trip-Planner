/**
 * HydrationScenario.mjs — single source of truth for hydration & nutrition
 * scenario math and the derived pack rows it feeds.
 * =============================================================================
 * Extracted from HydrationTrackerFullWidget.mjs so every consumer shares ONE
 * calculation: the Hydration & Nutrition planner (full + compact), the Gear
 * Pack companion card, and the Gear Pack checklist's derived Water Carry /
 * Food Rations / Electrolyte Tabs rows all call this module.
 *
 * This module is a real ESM module mirrored to /js/services/HydrationScenario.mjs
 * (the services glob in vite.config.mjs). It attaches NO window globals;
 * consumers import the named exports (AGENTS.md §8). The nutrition rate
 * configuration is read from the same window.NUTRITION_CONFIG global the
 * planner used, so fixtures and behavior are unchanged.
 */

'use strict';

import { effortGrade, normalizeGrade } from './EffortGrade.mjs';

var DEFAULTS = {
  duration: 4,
  activity: 'hike',
  intensity: 'moderate',
  temperature: 'mild',
  userWeight: 68
};

// Scenario-side aliases so legacy scenario vocabulary continues to resolve.
// The scenario model used to stop at `hard`; the promoted top tier is now
// `veryHard`, and `hard` itself is the middle tier owned by `cycle`.
var SCENARIO_ALIASES = {
  hard: 'hard',
  veryHard: 'veryHard',
  severe: 'veryHard'
};
// NOTE: SCENARIO_ALIASES is exported via the canonical export block near the end of this module.

// Currently selected effort grade:
//   cycle -> high
//   run -> veryHigh
// Current tier behavior:
//   veryHigh == high (promoted top tier until a dedicated veryHigh math row is added)
//   high (cycle) gets its own middle-tier math.


//
// Currently selected effort grade:
//   cycle -> high
//   run -> veryHigh
// Current tier behavior:
//   veryHigh == high (promoted top tier until a dedicated veryHigh math row is added)
//   high (cycle) gets its own middle-tier math.


// Per-leg carry capacity defaults (liters of water, kg of food). A long trip
// is broken into legs between resupply points; if a leg's need exceeds the
// carry capacity, the scenario flags a resupply stop. The user can override
// these in the full planner (waterCarryCapacityL, foodCarryCapacityKg) or they
// derive from gear (backpack capacity − base weight) in a later pass.
var DEFAULT_WATER_CARRY_L = 3;
var DEFAULT_FOOD_CARRY_KG = 1.5;

// ── CARRY LIMITS: the user's own per-leg capacity ────────────────────────────
//
// A leg whose need exceeds what the bag carries is what triggers a resupply
// stop, and those caps were two constants — every user carried 3 L and 1.5 kg
// whether they wanted to or not. They are a SETTING now (`td_hnp_carry_limits`),
// owned by this module, edited in the Hydration & Nutrition extension's own
// configuration card (Preferences → the plugin), and read by `calculateScenario`
// as the default cap for every surface (an explicit `waterCarryCapacityL` /
// `foodCarryCapacityKg` input still wins, which is the planner's own slider).
//
// `null` means UNLIMITED: nothing is over a cap that does not exist, so that axis
// never triggers a resupply stop and no carry bar is drawn for it.
var CARRY_LIMITS_KEY = 'td_hnp_carry_limits';
var CARRY_WATER_MIN = 0.5;
var CARRY_WATER_MAX = 20;
var CARRY_FOOD_MIN = 0.1;
var CARRY_FOOD_MAX = 10;
var _carryLimitSubscribers = [];
// One parse per stored value: `calculateScenario` asks on every paint, and a
// settings read must not become a per-leg JSON.parse.
var _carryLimitsCache = { raw: null, value: null };
// Parsed-document caches keyed by the store and its raw text: one parse per
// stored value, so a paint that asks several surfaces for the same plan does
// not JSON.parse the same snapshot or stepped-amount map again. A write changes
// the raw text and invalidates the entry; readers never mutate the cached data.
var _frozenDocCache = { store: null, raw: undefined, value: null };
var _planAdjustDocCache = { store: null, raw: undefined, value: null };
function _parseCachedDoc(cache, store, raw) {
  if (cache.store === store && cache.raw === raw) return cache.value;
  var parsed = null;
  try { parsed = raw ? JSON.parse(raw) : null; } catch (_) { parsed = null; }
  cache.store = store;
  cache.raw = raw;
  cache.value = parsed;
  return parsed;
}

function _carryLimitStore(store) {
  try {
    if (store) return store;
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) { /* storage blocked */ }
  return null;
}

/** One axis: a bounded number, or null for UNLIMITED. */
function _carryLimitAxis(raw, min, max, fallback, decimals) {
  if (raw === null || raw === 'unlimited') return null;
  var n = toNumber(raw, fallback);
  if (!isFinite(n)) return fallback;
  // A zero or negative cap is not "carry nothing" — it is the honest "no cap".
  if (n <= 0) return null;
  var k = Math.pow(10, decimals);
  return Math.round(clamp(n, min, max) * k) / k;
}

/**
 * The user's carry limits: `{ waterL, foodKg }`, each a number or `null`
 * (unlimited). Missing or malformed storage reads as the engine's defaults, so a
 * broken key can never leave the plan measuring against nothing.
 */
function readCarryLimits(store) {
  var defaults = { waterL: DEFAULT_WATER_CARRY_L, foodKg: DEFAULT_FOOD_CARRY_KG };
  try {
    var st = _carryLimitStore(store);
    if (!st) return defaults;
    var raw = st.getItem(CARRY_LIMITS_KEY);
    if (!store && _carryLimitsCache.raw === raw && _carryLimitsCache.value) {
      return Object.assign({}, _carryLimitsCache.value);
    }
    var out = Object.assign({}, defaults);
    var data = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') {
      if (Object.prototype.hasOwnProperty.call(data, 'waterL')) {
        out.waterL = _carryLimitAxis(data.waterL, CARRY_WATER_MIN, CARRY_WATER_MAX, DEFAULT_WATER_CARRY_L, 1);
      }
      if (Object.prototype.hasOwnProperty.call(data, 'foodKg')) {
        out.foodKg = _carryLimitAxis(data.foodKg, CARRY_FOOD_MIN, CARRY_FOOD_MAX, DEFAULT_FOOD_CARRY_KG, 2);
      }
    }
    if (!store) _carryLimitsCache = { raw: raw, value: Object.assign({}, out) };
    return out;
  } catch (_) { return defaults; }
}

/**
 * Write one or both carry limits (merging the other), persist, and announce on
 * `td:hydration-changed` so every surface repaints from the new caps.
 *
 * The values are bounded here, not in the control that sent them: this is the
 * contract every caller gets, and a hand-edited key degrades to the same bounds.
 */
function writeCarryLimits(patch, store) {
  var next = readCarryLimits(store);
  var p = (patch && typeof patch === 'object') ? patch : {};
  if (Object.prototype.hasOwnProperty.call(p, 'waterL')) {
    next.waterL = _carryLimitAxis(p.waterL, CARRY_WATER_MIN, CARRY_WATER_MAX, DEFAULT_WATER_CARRY_L, 1);
  }
  if (Object.prototype.hasOwnProperty.call(p, 'foodKg')) {
    next.foodKg = _carryLimitAxis(p.foodKg, CARRY_FOOD_MIN, CARRY_FOOD_MAX, DEFAULT_FOOD_CARRY_KG, 2);
  }
  try {
    var st = _carryLimitStore(store);
    if (st) st.setItem(CARRY_LIMITS_KEY, JSON.stringify(next));
  } catch (_) { /* the in-memory value still answers this session */ }
  _carryLimitsCache = { raw: null, value: Object.assign({}, next) };
  for (var i = 0; i < _carryLimitSubscribers.length; i++) {
    try { _carryLimitSubscribers[i](next); } catch (_) { /* one listener is not the others' problem */ }
  }
  _dispatchScenarioChanged({ carryLimits: Object.assign({}, next) });
  return next;
}

/** Subscribe to carry-limit writes. Returns the unsubscribe function. */
function subscribeCarryLimits(fn) {
  if (typeof fn !== 'function') return function () {};
  _carryLimitSubscribers.push(fn);
  return function () {
    var at = _carryLimitSubscribers.indexOf(fn);
    if (at !== -1) _carryLimitSubscribers.splice(at, 1);
  };
}

// A leg is "long" when its need exceeds carry capacity. With no user-tagged
// resupply stops we split the trip into legs of up to `LEG_DAYS_MAX` days, then
// check each leg against the carry capacity. A 1-day trip is a single leg.
// With tagged stops the legs are the segments BETWEEN them and this constant is
// not consulted at all — the plan is then the user's, not the app's.
var LEG_DAYS_MAX = 2;

// How many tagged resupply stops one trip's plan will honour. Mirrors the
// store's own per-route cap (js/waypoint-checkins.mjs RESUPPLY_MAX): a plan
// past this is not a plan, and the cap keeps a hand-edited scenario from
// making the leg loop iterate without bound.
var MAX_RESUPPLY_STOPS = 20;

var ACTIVITIES = {
  walk:  { label: 'Walk', icon: '🚶', profile: 'low' },
  hike:  { label: 'Hike', icon: '🥾', profile: 'standard' },
  run:   { label: 'Run', icon: '🏃', profile: 'aerobic' },
  cycle: { label: 'Cycle', icon: '🚵', profile: 'aerobic' }
};

var INTENSITIES = {
  easy:     { label: 'Easy', icon: '🌿', multiplier: 0.78 },
  moderate: { label: 'Moderate', icon: '💪', multiplier: 1 },
  // Two bands must not share a glyph: `hard` and `veryHard` both carried 🔥, so
  // the top band was invisible on both surfaces that render this table.
  hard:     { label: 'Hard', icon: '🔥', multiplier: 1.1 },
  veryHard: { label: 'Very hard', icon: '⚡', multiplier: 1.2 }
};

// The scenario's vocabulary is easy|moderate|hard|veryHard; the trip's ONE
// shared effort grade is low|mod|high|veryHigh (js/services/EffortGrade.mjs).
// ONE mapping, applied both to a real draft and to the bounds check below — it
// used to live inline in tripDraftScenario only, so a scenario built from the
// grade could be re-bounded into a different level on the way through
// normalizeScenario.
//
// Current contract: the old top-tier `high` math was promoted to `veryHigh`
// (run), and `cycle` moves onto the vacated `high` tier, so `high` now has its
// own middle multiplier (hard) instead of sharing the top tier with `run`.
var GRADE_TO_INTENSITY = { low: 'easy', mod: 'moderate', high: 'hard', veryHigh: 'veryHard' };

// Scenario-side aliases so legacy scenario vocabulary continues to resolve.
// The scenario model used to stop at `hard`; the promoted top tier is now
// `veryHard`, and `hard` itself is the middle tier owned by `cycle`.
var SCENARIO_ALIASES = {
  hard: 'hard',
  veryHard: 'veryHard',
  severe: 'veryHard'
};
// NOTE: this variable is referenced by the canonical export block near the end of this module.

/** Any spelling of an effort (scenario, canonical or legacy) → scenario key. */
function _scenarioIntensityOf(raw) {
  var key = String(raw == null ? '' : raw).toLowerCase().trim();
  if (INTENSITIES[key]) return key;
  if (SCENARIO_ALIASES[key]) return SCENARIO_ALIASES[key];
  var level = normalizeGrade(key);
  return (level && GRADE_TO_INTENSITY[level]) || DEFAULTS.intensity;
}

/**
 * The scenario vocabulary now has a dedicated very-hard band for the promoted
 * top tier. The `hard` band is therefore the middle tier (the old `high` row,
 * now owned by `cycle`).
 */
var SCENARIO_HARD_MULTIPLIER = INTENSITIES.hard && INTENSITIES.hard.multiplier;
var SCENARIO_VERY_HARD_MULTIPLIER = INTENSITIES.veryHard && INTENSITIES.veryHard.multiplier;

// Temperature tiers (restored — the `var TEMPERATURES = {` declaration line was
// dropped in the veryHard pass, leaving the body orphaned after the export
// statement and breaking the module at parse time). cool/mild/warm/hot are
// read by DEFAULT_TRIP_TEMP_C and the scenario's temperature resolution.
var TEMPERATURES = {
  cool: { label: 'Cool · 12°C', tempC: 12, icon: '❄️' },
  mild: { label: 'Mild · 22°C', tempC: 22, icon: '🌤️' },
  warm: { label: 'Warm · 30°C', tempC: 30, icon: '☀️' },
  hot:  { label: 'Hot · 35°C', tempC: 35, icon: '🔥' }
};

function toNumber(value, fallback) {
  var n = Number(value);
  return isFinite(n) && !isNaN(n) ? n : (fallback || 0);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * A duration in HALF hours (user request 2026-11-19: a 1.7h route was planned
 * as a rounded-up 2h). The scenario's vocabulary is hours, so nearest 0.5 is
 * the finest step a card can state without becoming a stopwatch.
 */
function halfHours(value) {
  var n = Number(value);
  if (!isFinite(n)) return 0;
  return Math.round(n * 2) / 2;
}

/**
 * The trip's real DAY count, from the draft — the unit the resupply plan works
 * in. `durationSource: 'overnight'` is a single night (2 days); explicit
 * `nights` wins over `durationDays` (one more day than nights); an hours-only
 * draft rounds up. Returns 0 when the draft states nothing, which lets callers
 * tell "no answer" from "one day" — the resupply math falls back to the
 * scenario's own hours in that case rather than inventing a trip length.
 */
/**
 * A date+time pair as milliseconds, or 0 when the draft does not state one.
 * The designer writes `startDate`/`startTime` and `endDate`/`endTime` as two
 * fields each, and a date-only value is a midnight start.
 */
function _dateTimeMs(dateStr, timeStr) {
  if (!dateStr) return 0;
  var date = String(dateStr).trim();
  var time = String(timeStr == null ? '' : timeStr).trim();
  var iso = date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    var t = /^\d{1,2}:\d{2}/.test(time) ? (time.length === 4 ? '0' + time : time) : '00:00';
    iso = date + 'T' + t + ':00';
  }
  var ms = Date.parse(iso);
  return isFinite(ms) ? ms : 0;
}

/**
 * The hours the draft's OWN WINDOW spans — start to end — or 0 when it states
 * no usable window.
 *
 * `window.tdTripEndDate` is the app's canonical end (the next sunrise for an
 * overnight, the stated return for a round trip), so it is preferred; the
 * draft's own `endDate`/`endTime` is the plain fallback. Nothing is invented:
 * a start with no end has no window.
 */
function draftWindowHours(draft) {
  var d = draft || {};
  var startMs = _dateTimeMs(d.startDate, d.startTime);
  if (!(startMs > 0)) return 0;
  var endMs = 0;
  try {
    if (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function') {
      var canon = window.tdTripEndDate(d);
      if (canon && typeof canon.getTime === 'function') endMs = canon.getTime();
    }
  } catch (_) { endMs = 0; }
  if (!(endMs > 0)) endMs = _dateTimeMs(d.endDate, d.endTime);
  if (!(endMs > startMs)) return 0;
  return (endMs - startMs) / 3600000;
}

function tripDayCount(draft) {
  if (!draft) return 0;
  // A STATED LENGTH WINS. This used to answer 2 for anything tagged
  // `overnight` before reading the draft's own length, so a five-day trek was
  // planned as two days: every per-day number (kcal a day, the meal plan's day
  // sections, the hydration legs) was computed against half the trip. The
  // overnight tag is now only the fallback for a draft that states no length.
  var stated = 0;
  var nights = Math.round(Number(draft.nights) || 0);
  if (nights > 0) stated = nights + 1;
  else {
    var days = Number(draft.durationDays) || 0;
    if (days > 0) stated = Math.max(1, Math.ceil(days));
    else {
      var hrs = Number(draft.durationHours) || 0;
      if (hrs > 0) stated = Math.max(1, Math.ceil(hrs / 24));
      else if (draft.durationSource === 'overnight' || draft.tripType === 'overnight') stated = 2;
    }
  }
  // THE DATES ARE A LENGTH TOO, and the longer one wins. A draft that states
  // both ends of its window but still carries the duration control's default
  // (0.1 d, or the 1 d it was left on) planned a two-day walk — Fri 22:15 →
  // Sun 07:00 — as a single ~8 h outing: 1.5 L of water, 2 tabs and 1,475 kcal
  // for 33 hours out in the cold (user report 2026-12-04: "for this trip seem
  // super low"). The window is what the trip facts, the countdown and the
  // schedule already state, so it may RAISE the day count — never lower a
  // length the user set.
  var windowDays = 0;
  var windowHrs = draftWindowHours(draft);
  if (windowHrs > 0) windowDays = Math.max(1, Math.ceil(windowHrs / 24));
  return Math.max(stated, windowDays);
}

/**
 * The route's own MOVING time, in hours — what the trip is estimated to take at
 * its activity's pace, priced from the distance (and climb) the draft carries.
 *
 * User report 2026-11-19: a 15.1 km run sitting in an 8h window was planned as
 * eight hours of running (6.4 L and 7,700 kcal) because `tripDraftScenario`
 * read the WINDOW. A window is how long the user has; the effort is the route.
 *
 * The price comes from the route helpers' ONE estimator
 * (`estimateRouteDurationSec`: the pace engine's gradient-adjusted time, or the
 * activity's base pace when there is no profile), so the card cannot disagree
 * with the route's own duration figure. A draft that states only `ascent` (no
 * profile) gets the same Naismith allowance the engine's model is built on:
 * 600 m of climb ≈ one extra hour.
 *
 * Returns 0 when nothing can be priced — never a guessed duration.
 */
function draftRoutePricing(draft) {
  var d = draft || {};
  var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
  if (!RH || typeof RH.estimateRouteDurationSec !== 'function') return null;
  var resolved = null;
  try {
    resolved = (typeof RH.resolveActiveRoute === 'function') ? RH.resolveActiveRoute(d) : null;
  } catch (_) { resolved = null; }
  // The TRIP's activity prices the route, never the saved route's own label: a
  // saved walking loop ridden as a run must be priced at the run's pace, or the
  // estimate silently reverts to a walker's hours.
  if (resolved && d.activity) resolved = Object.assign({}, resolved, { activity: d.activity });

  var stats = null;
  if (resolved && typeof RH.computeRouteStats === 'function') {
    try { stats = RH.computeRouteStats(resolved); } catch (_) { stats = null; }
  }
  var km = toNumber(d.distance, 0);
  if (!(km > 0) && stats && isFinite(stats.dist) && stats.dist > 0) km = stats.dist;
  var ascent = toNumber(d.ascent, 0);
  if (!(ascent > 0) && stats && isFinite(stats.ascent) && stats.ascent > 0) ascent = stats.ascent;

  // A resolved route WITH elevations is priced by its profile (segment grades).
  // Otherwise the draft's own measured distance is the authority: a stop chain's
  // haversine length is the stops as the crow flies, not the route.
  var hasProfile = false;
  try {
    hasProfile = !!(resolved && typeof RH.routeElevationProfile === 'function'
      && RH.routeElevationProfile(resolved));
  } catch (_) { hasProfile = false; }

  var route = null;
  if (resolved && hasProfile) route = resolved;
  else if (km > 0) route = { activity: d.activity, distance: km, ascent: ascent > 0 ? ascent : null };
  if (!route) return null;

  var est = null;
  try { est = RH.estimateRouteDurationSec(route, null); } catch (_) { est = null; }
  if (!est || !(est.sec > 0)) return null;
  var hours = est.sec / 3600;
  if (ascent > 0 && est.source !== 'profile') hours += ascent / 600;
  if (!isFinite(hours) || hours <= 0) return null;
  return { hours: hours, km: km > 0 ? km : 0, ascent: ascent > 0 ? ascent : 0 };
}

/**
 * Bound the plan's own day count. An explicit `resupplyDays` on the input wins;
 * otherwise the hours describe ONE day's window (a 17h overnight is 10 active +
 * 7 rest of the same day), so they count as the day they span. The old 8h
 * divisor counted a 24h window as three trail days and split a single outing
 * into legs it never had — the divisor only agreed while hours were clamped at
 * 12.
 */
function _resupplyDayCount(input, scenario) {
  var explicit = toNumber(input && input.resupplyDays, 0);
  if (explicit > 0) return clamp(Math.round(explicit), 1, 60);
  return clamp(Math.max(1, Math.ceil(toNumber(scenario.duration, 0) / 24)), 1, 60);
}

/**
 * Bound + order the user's tagged resupply stops: the leg boundaries of their
 * own plan.
 *
 * Accepts raw fractions (`[0.4, 0.75]`) or the store's records
 * (`[{ fraction, wpId, index }]` — see js/waypoint-checkins.mjs
 * `resupplyStopFractions`), keeps only finite values strictly inside (0, 1),
 * collapses near-duplicates, sorts ascending and caps the list. Two stops
 * within half a percent of the route are the same stop — the boundary they
 * describe is one stop, and two zero-length legs either side of it would make
 * the plan report a leg the user cannot carry anything for. A malformed or
 * absent list yields [] — the derived split — never a throw: persisted drafts
 * and scenario objects can be hand-edited.
 */
function _normalizeResupplyStops(raw) {
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var entry = raw[i];
    var fraction = (entry && typeof entry === 'object') ? Number(entry.fraction) : Number(entry);
    if (!isFinite(fraction) || fraction <= 0 || fraction >= 1) continue;
    var rounded = Math.round(fraction * 1000) / 1000;
    var dup = false;
    for (var j = 0; j < out.length; j++) {
      if (Math.abs(out[j].fraction - rounded) < 0.005) { dup = true; break; }
    }
    if (dup) continue;
    var rec = { fraction: rounded };
    if (entry && typeof entry === 'object') {
      if (entry.wpId != null && String(entry.wpId)) rec.wpId = String(entry.wpId);
      if (typeof entry.index === 'number' && isFinite(entry.index)) rec.index = Math.round(entry.index);
      // The stop's NAME, bounded. It is what lets the plan say "gather 2 L before
      // Fuente de los Navarros" instead of only where along the route it sits;
      // it reaches the UI as text, escaped at that surface's own boundary.
      if (entry.label != null && String(entry.label)) rec.label = String(entry.label).slice(0, 80);
    }
    out.push(rec);
  }
  out.sort(function (a, b) { return a.fraction - b.fraction; });
  return out.slice(0, MAX_RESUPPLY_STOPS);
}

/**
 * The trip's tagged resupply stops, through the store that owns them
 * (js/waypoint-checkins.mjs → `resupplyPlanFor`, which resolves the route and
 * weights each stop by its position along it).
 *
 * Read as a guarded BRIDGE, like this module's other window reads, because the
 * store is a classic include and this module is ESM; an absent bridge (Node
 * tests, partial bootstrap) or a device with no tags answers [] and the plan
 * falls back to the derived legs exactly as it did before. The cheap raw-key
 * gate in front of the lookup matters: the real lookup resolves a route and
 * computes its per-waypoint stats, and `tripDraftScenario` runs on every render
 * of several widgets.
 */
function _bridgeResupplyStops(draft) {
  try {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.resupplyPlanFor !== 'function') return [];
    var store = (typeof window !== 'undefined') ? window.localStorage : null;
    var raw = null;
    try { raw = store ? store.getItem(WC.RESUPPLY_KEY || 'td_resupply_stops') : null; } catch (_) { raw = null; }
    if (!raw || raw === '[]') return [];
    var plan = WC.resupplyPlanFor(draft);
    return (plan && Array.isArray(plan.stops)) ? plan.stops : [];
  } catch (_) { /* no store — the derived plan stands */ }
  return [];
}

function _nutritionConfig() {
  return (typeof window !== 'undefined' && window.NUTRITION_CONFIG) || null;
}

function _environmentMultiplier(tempC, config) {
  var tiers = config && config.environment && config.environment.tiers;
  if (!Array.isArray(tiers)) return 1;
  for (var i = 0; i < tiers.length; i++) {
    var tier = tiers[i];
    if ((tier.exclusive && tempC > tier.tempC) || (!tier.exclusive && tempC >= tier.tempC)) return Number(tier.envMult) || 1;
  }
  return 1;
}

/**
 * The altitude tier's multiplier for a trip's mean elevation, 1 when the
 * scenario states no elevation or the config lists no tiers.
 *
 * The fixture has carried `altitude.tiers` since before this engine existed and
 * nothing read them, so every trip at height was watered as a sea-level one.
 * Respiratory water loss rises measurably above 2,500 m, so the tier rides the
 * water demand — and only the water: the calorie side keeps its own
 * `stressCal` rule, which is deliberately 1.0 because a body self-regulates
 * pace in thin air the way it does in heat.
 */
function _altitudeMultiplier(altitudeM, config) {
  var m = toNumber(altitudeM, 0);
  var tiers = config && config.altitude && config.altitude.tiers;
  if (!(m > 0) || !Array.isArray(tiers)) return 1;
  for (var i = 0; i < tiers.length; i++) {
    var tier = tiers[i];
    var at = Number(tier && tier.altitudeM);
    if (!isFinite(at)) continue;
    if ((tier.exclusive && m > at) || (!tier.exclusive && m >= at)) return Number(tier.altMult) || 1;
  }
  return 1;
}

/**
 * Normalize a raw draft/scenario object to a fully-typed scenario. Every
 * field is bounded and falls back to DEFAULTS — never throws on partial
 * or malformed input (persisted drafts can be hand-edited).
 */
function normalizeScenario(draft) {
  draft = draft || {};
  return {
    // The window an outing spans, up to a day. The ACTIVE hours inside it are
    // a separate, smaller bound (`_durationSplit` → dayWindowActiveMaxHrs), so
    // a 17h overnight walks the config's 10h and rests the other 7 instead of
    // being flattened into an outing that never happened.
    duration: clamp(halfHours(toNumber(draft.duration, DEFAULTS.duration)), 0.5, 24),
    activity: ACTIVITIES[draft.activity] ? draft.activity : DEFAULTS.activity,
    intensity: _scenarioIntensityOf(draft.intensity),
    temperature: TEMPERATURES[draft.temperature] ? draft.temperature : DEFAULTS.temperature,
    // Mean elevation of the trip, metres — the only input the altitude tiers
    // need. Absent means "not stated": the multiplier stays 1 rather than
    // assuming sea level OR inventing a height.
    altitudeM: clamp(toNumber(
      draft.altitudeM != null ? draft.altitudeM
        : (draft.meanElevationM != null ? draft.meanElevationM : draft.elevationM), 0), 0, 9000),
    userWeight: clamp(toNumber(draft.userWeight, DEFAULTS.userWeight), 35, 200),
    // The OPTIONAL resting-rate refinement for "You" — absent unless stated, and
    // absent is a valid answer that keeps the flat rate (see `_humanRestRate`).
    userHeight: _optionalNumber(draft.userHeight, OPTIONAL_FIELDS.height.min, OPTIONAL_FIELDS.height.max),
    userAge: _optionalNumber(draft.userAge, OPTIONAL_FIELDS.age.min, OPTIONAL_FIELDS.age.max),
    userSex: _optionalSex(draft.userSex),
    participants: Array.isArray(draft.participants) ? draft.participants : []
  };
}

/**
 * A numeric config value, or `fallback` when it is absent OR unusable.
 * `Number(null)` is 0 and `isFinite(0)` is true, so a config field set to null
 * (or to an empty string) would otherwise read as a real ZERO — a multi-day
 * trip with no walking hours, or one with no rest.
 */
function _hours(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  var n = Number(value);
  return isFinite(n) ? n : fallback;
}

/**
 * The trip's day count when the INPUT states one, else 0.
 *
 * Only an explicit day count engages the day model: a scenario built by the
 * interactive planner states HOURS (one outing), and inferring "2 days" from a
 * 12h window would restructure every day-trip estimate in the app. The draft
 * owns the trip's length (`tripDayCount`) and hands it over as `resupplyDays`.
 */
function _statedTripDays(input) {
  var days = toNumber(input && input.resupplyDays, 0);
  return days > 0 ? Math.round(days) : 0;
}

/**
 * Split a trip into walking hours and resting hours.
 *
 * TWO models, chosen by whether the input states a day count:
 *
 *   • Single outing (no stated day count, or one day) — the duration IS the
 *     window, bounded as it always was: ≤ quickWindowMaxHrs walks all but the
 *     offset, a longer day walks at most dayWindowActiveMaxHrs and rests the
 *     rest.
 *
 *   • Overnight / multi-day (days ≥ 2) — a trip that is days long is NOT one
 *     long outing: nobody walks 24h, and the plan has to carry the rest/night
 *     hours too. Every counted day is a 24h clock: the first and last day are
 *     part-days (`tripEdgeDayActiveHrs` walking, the remainder resting), the
 *     days between walk `overnightActiveHrsPerDay` and rest
 *     `overnightRestHrsPerDay`. The config has always specified this branch;
 *     before it existed, a 7-day draft was mapped to 12 hours and a week-long
 *     trip was planned as a single day.
 */
function _durationSplit(dur, durationHours, statedDays) {
  dur = dur || {};
  if (!(statedDays >= 2)) {
    if (durationHours <= _hours(dur.quickWindowMaxHrs, 6)) {
      return {
        activeHours: Math.max(1, durationHours - _hours(dur.quickWindowActiveOffsetHrs, 1)),
        restHours: 0,
        days: 1
      };
    }
    var dayActive = Math.min(durationHours, _hours(dur.dayWindowActiveMaxHrs, 10));
    return { activeHours: dayActive, restHours: Math.max(0, durationHours - dayActive), days: 1 };
  }
  var fullActive = Math.max(0, _hours(dur.overnightActiveHrsPerDay, 10));
  var fullRest = Math.max(0, _hours(dur.overnightRestHrsPerDay, 14));
  // An edge day never walks MORE than a full day; the hours it does not walk it
  // rests, so both kinds of day still add up to the same 24h clock.
  var edgeActive = clamp(_hours(dur.tripEdgeDayActiveHrs, 8), 0, fullActive);
  var edgeRest = fullRest + (fullActive - edgeActive);
  var interior = Math.max(0, statedDays - 2);
  return {
    activeHours: edgeActive * 2 + fullActive * interior,
    restHours: edgeRest * 2 + fullRest * interior,
    days: statedDays
  };
}

/**
 * The bounded ranges of the OPTIONAL personal fields, in ONE place.
 *
 * The Profile panel and the Crew editor render their number inputs from these
 * and the engine clamps against them, so a form cannot offer a value the engine
 * would clamp away — the two used to be free to drift apart.
 */
var OPTIONAL_FIELDS = {
  height: { min: 50, max: 250 },
  age: { min: 1, max: 120 }
};

/**
 * A bounded number, or null when the field is absent or unusable.
 *
 * Optional PERSONAL fields (height, age) go through this rather than
 * `toNumber` because "not stated" and "stated as zero" must stay
 * distinguishable: `toNumber('', 0)` is 0, and a 0 cm / 0 year old would
 * quietly enter a resting-rate equation.
 */
function _optionalNumber(value, min, max) {
  if (value === undefined || value === null || value === '') return null;
  var n = Number(value);
  if (!isFinite(n)) return null;
  return clamp(n, min, max);
}

/** The sex values the resting-rate model knows; anything else is "not stated". */
function _optionalSex(value) {
  return (value === 'male' || value === 'female') ? value : null;
}

/** One person's at-rest calorie rate (kcal/kg/hr) + whether it was refined. */
function _humanRestRate(weight, source, human) {
  var flat = toNumber(human && human.restCal, 0);
  var model = (human && human.restModel) || null;
  var mifflin = model && model.mifflin;
  var fallback = { perKgHr: flat, refined: false };
  if (!mifflin || !(weight > 0)) return fallback;
  // ALL THREE inputs or none: a half-filled profile must not half-change an
  // estimate, so a missing field falls back to the same flat rate as no data.
  var height = _optionalNumber(source && source.height, OPTIONAL_FIELDS.height.min, OPTIONAL_FIELDS.height.max);
  var age = _optionalNumber(source && source.age, OPTIONAL_FIELDS.age.min, OPTIONAL_FIELDS.age.max);
  var sex = _optionalSex(source && source.sex);
  if (height === null || age === null || !sex) return fallback;
  // Mifflin-St Jeor is an ADULT equation. A child keeps the flat rate rather
  // than being handed an adult equation's answer (see the config block).
  if (age < toNumber(model.adultMinAge, 18)) return fallback;
  var offset = mifflin.sexOffset && mifflin.sexOffset[sex];
  if (typeof offset !== 'number' || !isFinite(offset)) return fallback;
  var perDay = (toNumber(mifflin.weightCoef, 10) * weight)
    + (toNumber(mifflin.heightCoef, 6.25) * height)
    - (toNumber(mifflin.ageCoef, 5) * age)
    + offset;
  var perKgHr = perDay / toNumber(mifflin.hoursPerDay, 24) / weight;
  if (!isFinite(perKgHr) || perKgHr <= 0) return fallback;
  // Fail closed on a hand-edited or absurd answer: a rate outside the config's
  // band is a typo, not a trip, so it falls back instead of scaling the pack.
  var min = toNumber(model.minRestCalPerKgHr, 0.5);
  var max = toNumber(model.maxRestCalPerKgHr, 1.6);
  if (perKgHr < min || perKgHr > max) return fallback;
  return { perKgHr: perKgHr, refined: true };
}

/** One dog's at-rest calorie rate (kcal/kg/hr) + whether it was refined. */
function _dogRestRate(source, dog) {
  var flat = toNumber(dog && dog.restCal, 0);
  var factors = dog && dog.stageFactors;
  if (!factors || typeof factors !== 'object') return { perKgHr: flat, refined: false };
  var stage = source && source.lifeStage;
  if (stage !== 'puppy' && stage !== 'adult' && stage !== 'senior') return { perKgHr: flat, refined: false };
  var raw = factors[stage];
  var factor = (raw === undefined || raw === null || raw === '') ? null : Number(raw);
  if (factor === null || !isFinite(factor) || factor <= 0) return { perKgHr: flat, refined: false };
  return { perKgHr: flat * factor, refined: true };
}

/**
 * Calculate a realistic outing, not a 24-hour hiking day.
 * Rates are ml/kg/hour and kcal/kg/hour. The window is bounded to a day (24h)
 * while the WALKING hours inside it are capped separately by the config
 * (dayWindowActiveMaxHrs, 10 by default), so a long window carries its rest
 * rather than becoming a long hike; unusually high per-hour water requests are
 * flagged instead of presented as a normal daily target. Output shape is identical to the
 * historical HydrationTrackerFullWidget.calculateScenario (the planner, the
 * pack rows, and the AT companion all consume this one implementation).
 */
function calculateScenario(input) {
  var scenario = normalizeScenario(input);
  var activity = ACTIVITIES[scenario.activity];
  var intensity = INTENSITIES[scenario.intensity];
  var temperature = TEMPERATURES[scenario.temperature];
  var config = _nutritionConfig();
  var rates = config && config.intensity && config.intensity.rates && config.intensity.rates[activity.profile];
  var human = config && config.human || {};
  var dog = config && config.dog || {};
  var durationConfig = (config && config.duration) || {};
  var consumables = config && config.consumables || {};
  if (!rates) return { scenario: scenario, activity: activity, intensity: intensity, temperature: temperature, people: [], pets: [], humanWater: 0, petWater: 0, totalWater: 0, humanCalories: 0, petCalories: 0, totalCalories: 0, waterRate: 0, perPersonWaterRate: 0, electrolytes: 0, foodKg: 0, protein: 0, tripDays: 1, distanceKm: 0, caloriesSource: 'rate', warning: 'Nutrition configuration is unavailable.' };
  var temperatureMultiplier = _environmentMultiplier(temperature.tempC, config);
  // ALTITUDE tiers ride the water demand (see `_altitudeMultiplier`): the
  // config has specified them all along, and nothing read them until now.
  var altitudeMultiplier = _altitudeMultiplier(scenario.altitudeM, config);
  // The trip's real shape: a single outing keys off its HOURS, an overnight or
  // multi-day trip off its DAYS (see _durationSplit).
  var split = _durationSplit(durationConfig, scenario.duration, _statedTripDays(input));
  var activeHours = split.activeHours;
  var restHours = split.restHours;
  // A STATED WINDOW IS THE HOURS THE TRIP SPANS (user report 2026-12-09: a
  // 24.6 h window across midnight is two CALENDAR days, and the day model
  // charged two full 24 h clocks — 48 h of intake and 16 h of walking for an
  // 11.5 km trip). The day model still gives the active/rest SHAPE; the window
  // bounds the total, so the plan cannot price hours the user is not out.
  // `tripWindowHours` is the TRIP's own start→end span, not the single-day
  // `windowHours` (which a day out uses for its resting hours). Only the draft
  // mapper states it, and only for a multi-day trip.
  var statedWindow = toNumber(input && input.tripWindowHours, 0);
  if (split.days >= 2 && statedWindow > 0) {
    var modeledHours = activeHours + restHours;
    if (modeledHours > statedWindow) {
      var windowScale = statedWindow / modeledHours;
      activeHours = Math.max(0.5, Math.round(activeHours * windowScale * 10) / 10);
      restHours = Math.max(0, Math.round((statedWindow - activeHours) * 10) / 10);
    }
  }
  // A route-priced duration states the EFFORT itself: see tripDraftScenario.
  // Single-day, the moving time replaces the window's walking hours. MULTI-DAY,
  // it replaces the day model's walking-per-day ASSUMPTION, capped by it — the
  // route is evidence and may only LOWER a walking estimate, never invent more
  // (user report 2026-12-09: an 11.5 km two-day trip priced as 16 h of hiking).
  var statedActive = toNumber(input && input.activeHours, 0);
  if (statedActive > 0) {
    if (split.days < 2) {
      if (statedActive <= scenario.duration) {
        activeHours = statedActive;
        restHours = Math.max(0, scenario.duration - activeHours);
      }
    } else {
      var pricedActive = Math.min(statedActive, activeHours);
      if (pricedActive > 0) {
        // The hours the route does not walk are still hours out, at the rest
        // rate: the body does not stop existing when the legs do.
        restHours = Math.max(0, Math.round((restHours + (activeHours - pricedActive)) * 10) / 10);
        activeHours = pricedActive;
      }
    }
  }
  // THE HOURS YOU ARE OUT ARE NOT THE HOURS YOU MOVE (user request 2026-11-21:
  // "an 8h day trip but only 1h of a walk ... we need a baseline of consumption
  // of kcals and water even if just resting"). The route prices the EFFORT; the
  // window prices the SPAN — waiting at the trailhead, sitting at the summit,
  // eating lunch. The difference is rest at the resting rate, or a short walk
  // in a long day is planned as though the body stopped when the legs did.
  // Single-day only: a multi-day trip already models its nights.
  var windowHours = toNumber(input && input.windowHours, 0);
  if (split.days < 2 && windowHours > activeHours + restHours) {
    // A WINDOW LONGER THAN AN AWAKE DAY CONTAINS A NIGHT. The ceiling used to
    // be a flat 16h of rest, so a 24h window was priced as 21 awake hours —
    // sleep was charged as resting water and calories. The night comes out of
    // the window first; the remainder is rest, bounded by the awake day. A
    // normal day out (window ≤ the awake max) is unchanged.
    var awakeMax = _hours(durationConfig.singleDayAwakeMaxHrs, 16);
    var sleepMax = _hours(durationConfig.singleDaySleepHrs, 8);
    var nightHours = Math.min(sleepMax, Math.max(0, windowHours - awakeMax));
    restHours = Math.min(awakeMax, Math.max(0, windowHours - activeHours - nightHours));
  }
  // DISTANCE-PRICED CALORIES (user request 2026-11-19: "calibrate running and
  // cycling against measured energy expenditure"). Running and riding have a
  // well-measured NET cost per kilogram per kilometre, which is a better
  // estimate than an intensity multiplier stacked on an hourly rate — the
  // multiplier is what made a 15.1 km run read 7,700 kcal. Applied only when the
  // route's length is known and the trip is a single outing; climbs are added
  // per 100 m. Trips without a route keep the hourly model exactly.
  var distCal = (config && config.distanceCalories) || null;
  var distKm = (split.days < 2) ? toNumber(input && input.distanceKm, 0) : 0;
  var climbM = distKm > 0 ? toNumber(input && input.ascentM, 0) : 0;
  var perKgKm = 0;
  var climbPerKg100m = 0;
  if (distCal) {
    var perKgTable = distCal.kcalPerKgKm || {};
    perKgKm = Number(perKgTable[scenario.activity]);
    if (!(perKgKm > 0)) perKgKm = Number(perKgTable.fallback) || 0;
    climbPerKg100m = Number(distCal.kcalPerKgPer100mAscent) || 0;
  }
  var distancePriced = !!(distKm > 0 && perKgKm > 0);
  var people = [{
    id: '__self__', name: 'You', type: 'person', weight: scenario.userWeight, icon: '🧍',
    height: scenario.userHeight, age: scenario.userAge, sex: scenario.userSex
  }];
  var pets = [];
  (scenario.participants || []).forEach(function (member) {
    if (!member || !member.selected) return;
    var isPet = member.type === 'pet';
    var clean = {
      id: String(member.id || member.name || 'member'),
      name: String(member.name || 'Crew member'),
      type: isPet ? 'pet' : 'person',
      weight: clamp(toNumber(member.weight, isPet ? 25 : 68), 1, 300),
      icon: member.icon || (isPet ? '🐾' : '🧍')
    };
    // Each member's OWN optional stats travel with them: a crew of four can
    // answer these one at a time, and each keeps the flat rate until they do.
    if (isPet) {
      clean.lifeStage = member.lifeStage || null;
    } else {
      clean.height = _optionalNumber(member.height, OPTIONAL_FIELDS.height.min, OPTIONAL_FIELDS.height.max);
      clean.age = _optionalNumber(member.age, OPTIONAL_FIELDS.age.min, OPTIONAL_FIELDS.age.max);
      clean.sex = _optionalSex(member.sex);
    }
    if (isPet) pets.push(clean); else people.push(clean);
  });

  // Per MEMBER as well as per species: the card states what each person and each
  // animal needs ("per person" is what a group actually packs against), while
  // the totals below stay the authoritative aggregate.
  var humanWater = 0;
  var humanCalories = 0;
  people.forEach(function (member) {
    var rest = _humanRestRate(member.weight, member, human);
    var w = ((rates.hWR * intensity.multiplier * member.weight * activeHours) + (human.restWater * member.weight * restHours)) * temperatureMultiplier * altitudeMultiplier / 1000;
    var c = distancePriced
      ? (perKgKm * member.weight * distKm)
        + (climbPerKg100m > 0 ? climbPerKg100m * member.weight * (climbM / 100) : 0)
        + (rest.perKgHr * member.weight * restHours)
      : (rates.hCR * intensity.multiplier * member.weight * activeHours) + (rest.perKgHr * member.weight * restHours);
    // Which rate produced this member's figure, so a surface can say whether a
    // number is the flat estimate or the refined one without re-deriving it.
    member.restCalPerKgHr = Math.round(rest.perKgHr * 1000) / 1000;
    member.restRefined = rest.refined;
    member.waterL = Math.round(w * 10) / 10;
    member.calories = Math.round(c);
    humanWater += w;
    humanCalories += c;
  });
  // A LONG DAY OUT HAS A WATER FLOOR (user report 2026-11-23: "the water
  // calculation is not realistic — it is dangerously low for a full day out
  // without resupply"). Pricing the window is most of that answer; this is the
  // rest of it. The per-member formula is an EFFORT rate, so a short walk inside
  // a long day still lands near the walk's own litres even though the person
  // breathes, eats dry rations and stands about for ten more hours. For a
  // single day of at least `minAwakeDayHours` awake, each person's share is at
  // least `minAwakeDayWaterL` — a floor, never a reduction (trip days and quick
  // outings keep the computed figure). The numbers are the config's, so this is
  // a calibration decision the owner can move without touching the engine.
  // …AND THE FLOOR RIDES THE TRIP'S CONDITIONS (user request 2026-11-23: "let
  // the water floor scale with heat, altitude and no-resupply days instead of a
  // flat 1.5 L"). A flat floor answered the same for a cool ridge and the same
  // ridge at 35 °C, at sea level and at 4,000 m, on the first day out of town
  // and on the fifth day with no refill — which is not a floor anyone should
  // plan against. Three multipliers ride it:
  //   heat       — the SAME `environment.tiers` envMult the rates use,
  //   altitude   — the SAME `altitude.tiers` altMult,
  //   no resupply — the LONGEST stretch of days the plan must carry without a
  //                tagged stop, +`minAwakeDayNoResupplyPerDay` per day beyond
  //                the first, capped by `minAwakeDayNoResupplyMaxMult`.
  // Reading the tiers rather than adding new heat numbers is the point: the
  // floor and the estimate price one day through one set of numbers, so they
  // cannot disagree about how hot the day was. The floor is measured per DAY and
  // applies to every day of the trip (a multi-day day is still a long day out
  // with no refill in it) — never as a reduction.
  var minDayWaterL = toNumber(human.minAwakeDayWaterL, 0);
  var minDayHours = toNumber(human.minAwakeDayHours, 0);
  var awakeHours = activeHours + restHours;
  var floorDays = split.days >= 2 ? split.days : 1;
  var dayAwakeHours = (activeHours + restHours) / floorDays;
  var floorTripDays = Math.max(1, _resupplyDayCount(input, scenario));
  var floorStops = _normalizeResupplyStops(input && input.resupplyStops);
  var floorStretchDays = floorTripDays;
  if (floorStops.length) {
    floorStretchDays = 0;
    var floorFrom = 0;
    for (var fsi = 0; fsi < floorStops.length; fsi++) {
      floorStretchDays = Math.max(floorStretchDays, floorStops[fsi].fraction - floorFrom);
      floorFrom = floorStops[fsi].fraction;
    }
    floorStretchDays = Math.max(floorStretchDays, 1 - floorFrom) * floorTripDays;
  }
  var noResupplyPerDay = toNumber(human.minAwakeDayNoResupplyPerDay, 0);
  var noResupplyMaxMult = toNumber(human.minAwakeDayNoResupplyMaxMult, 1);
  var noResupplyMult = 1 + noResupplyPerDay * Math.max(0, floorStretchDays - 1);
  if (noResupplyMaxMult > 0 && noResupplyMult > noResupplyMaxMult) noResupplyMult = noResupplyMaxMult;
  if (!(noResupplyMult >= 1)) noResupplyMult = 1;
  var floorMult = temperatureMultiplier * altitudeMultiplier * noResupplyMult;
  // Exposed beside the total so a surface can SAY which factor raised the floor
  // (a "×1.1" with no source read as a pet modifier — user report 2026-12-09).
  var minDayWaterScaledL = Math.round(minDayWaterL * floorMult * 10) / 10;
  var waterFloorApplied = false;
  if (minDayWaterScaledL > 0 && dayAwakeHours >= (minDayHours > 0 ? minDayHours : 6)) {
    var floorTotalL = minDayWaterScaledL * floorDays;
    var flooredWater = 0;
    // `waterFloorApplied` reports whether the FLOOR decided a figure, so it is
    // set only when a member was actually raised. It used to be set from
    // `flooredWater > humanWater`, which compared the members' ROUNDED shares
    // against the unrounded total — so a figure a hundredth of a litre above
    // the floor still reported a floor that was not deciding anything (caught by
    // the scaling group's multi-day case: 11.96 L planned, 12.0 L rounded, flag
    // true).
    var floorRaised = false;
    people.forEach(function (member) {
      if (member.waterL < floorTotalL) {
        member.waterL = Math.round(floorTotalL * 10) / 10;
        floorRaised = true;
      }
      flooredWater += member.waterL;
    });
    if (floorRaised) {
      if (flooredWater > humanWater) humanWater = flooredWater;
      waterFloorApplied = true;
    }
  }
  var petWater = 0;
  var petCalories = 0;
  // CANINE ENERGY IS ALLOMETRIC (user request 2026-12-07: "calculate correctly
  // the pet water and pet food"). A dog's requirement scales as `kg^0.75`, not
  // linearly: NRC RER = 70 · kg^0.75, so a 5 kg dog needs ~1.95 kcal/kg/h at
  // rest while a 25 kg dog needs ~1.30 — the old flat `dCR · kg` priced both at
  // the same per-kilo rate and overstated small dogs while understating large
  // ones. Water follows the same metabolism at ~1 ml per kcal (the veterinary
  // rule of thumb), so both figures now track the animal the crew actually
  // states. The linear rates remain as the fallback for a config that predates
  // this block, so a partial deployment is not silently repriced.
  var rerCfg = dog && dog.rer;
  var rerCoef = rerCfg ? toNumber(rerCfg.kcalPerDayCoef, 0) : 0;
  var rerExp = rerCfg ? toNumber(rerCfg.exponent, 0.75) : 0.75;
  var dogFactors = dog && dog.activeFactor;
  var dogWaterPerKcal = toNumber(dog && dog.waterMlPerKcal, 1);
  pets.forEach(function (member) {
    var rest = _dogRestRate(member, dog);
    var pw;
    var pc;
    if (rerCoef > 0 && rerExp > 0 && member.weight > 0) {
      var perHour = (rerCoef * Math.pow(member.weight, rerExp)) / 24;
      var factor = Number(dogFactors && dogFactors[activity.profile]);
      if (!(factor > 0)) factor = 2.6;   // a working dog's day, the hiking case
      // The life-stage factor refines REST only — it is a metabolic-rate claim
      // about an animal at rest, exactly as the human Mifflin model is.
      var stage = (dog.restCal > 0 && rest.refined) ? (rest.perKgHr / Number(dog.restCal)) : 1;
      var activeKcal = perHour * factor * activeHours;
      var restKcal = perHour * stage * restHours;
      pc = activeKcal + restKcal;
      pw = (activeKcal + restKcal) * dogWaterPerKcal * temperatureMultiplier * altitudeMultiplier / 1000;
    } else {
      pw = ((rates.dWR * intensity.multiplier * member.weight * activeHours) + (dog.restWater * member.weight * restHours)) * temperatureMultiplier * altitudeMultiplier / 1000;
      pc = (rates.dCR * intensity.multiplier * member.weight * activeHours) + (rest.perKgHr * member.weight * restHours);
    }
    member.restCalPerKgHr = Math.round(rest.perKgHr * 1000) / 1000;
    member.restRefined = rest.refined;
    member.waterL = Math.round(pw * 10) / 10;
    member.calories = Math.round(pc);
    petWater += pw;
    petCalories += pc;
  });
  // THE SAME FLOOR FOR THE DOG, STATED PER KILOGRAM (user request 2026-11-23:
  // "give dogs a species-aware water floor for long days out"). The human floor
  // above is litres per person, which is meaningless for an animal: 1.5 L is a
  // day's water for a large dog and a week's for a small one. Water need scales
  // with body mass, so the dog's floor is `dog.minAwakeDayMlPerKg` per kg on the
  // same terms — a single day of at least `dog.minAwakeDayHours` awake, a floor
  // and never a reduction. It follows the animal's own weight, so the 8 kg dog
  // and the 32 kg dog each get their own figure. Rounded UP to the 0.1 L the
  // planner prints: a floor may not round itself below the animal's need.
  var minDogMlPerKg = toNumber(dog.minAwakeDayMlPerKg, 0);
  var minDogHours = toNumber(dog.minAwakeDayHours, 0);
  if (minDogMlPerKg > 0 && dayAwakeHours >= (minDogHours > 0 ? minDogHours : 6)) {
    var flooredPetWater = 0;
    pets.forEach(function (member) {
      // The SAME multipliers the people's floor rides (`floorMult` — heat,
      // altitude, the un-resupplied stretch): a dog on a hot, high, refill-less
      // day needs more than on a cool one, and one floor rule for the whole
      // party is what keeps the plan coherent.
      var floorL = Math.ceil(minDogMlPerKg * member.weight * floorMult / 100) / 10 * floorDays;
      if (member.waterL < floorL) member.waterL = floorL;
      flooredPetWater += member.waterL;
    });
    if (flooredPetWater > petWater) petWater = flooredPetWater;
  }

  humanWater = Math.round(humanWater * 10) / 10;
  petWater = Math.round(petWater * 10) / 10;
  humanCalories = Math.round(humanCalories / 50) * 50;
  petCalories = Math.round(petCalories / 25) * 25;
  var totalWater = Math.round((humanWater + petWater) * 10) / 10;
  var totalCalories = humanCalories + petCalories;
  // The "per hour" figures divide by the trip's own clock: a day outing by its
  // hours (unchanged), a multi-day trip by the hours it actually covers — not by
  // the day's 12h window, which would report a week of demand as one day's rate.
  // The hourly figure divides by the hours the plan actually covers — the span,
  // not the moving time — or a resting hour would inflate the "per hour" rate
  // it was not spent at.
  var rateHours = split.days >= 2 ? (activeHours + restHours) : Math.max(scenario.duration, activeHours + restHours);
  if (!(rateHours > 0)) rateHours = scenario.duration;
  var waterRate = totalWater / rateHours;
  var electrolyteConfig = config.electrolyte || {};
  var tabsPerLiter = temperatureMultiplier >= electrolyteConfig.intenseHeatEnvMult ? electrolyteConfig.intenseHeatTabsPerL : electrolyteConfig.normalTabsPerL;
  var electrolytes = Math.ceil(humanWater * tabsPerLiter);
  var foodKg = Math.round((totalCalories / (Number(consumables.kcalPerKg) || 4000)) * 100) / 100;
  var protein = Math.round(((humanCalories * 0.15) / 4) / 5) * 5;
  var perPersonWaterRate = humanWater / people.length / rateHours;
  var warning = perPersonWaterRate > 1 ? 'This scenario is demanding: spread fluids steadily and follow local heat, altitude, and medical guidance.' : '';

  // Resupply planning: the trip's legs and where the user must gather more
  // water / food along them.
  //
  // KEYED OFF THE USER'S OWN STOPS when they have tagged any
  // (`input.resupplyStops`, attached by tripDraftScenario from
  // js/waypoint-checkins.mjs): each tagged waypoint ENDS a leg, and a leg is
  // flagged when the food/water it needs exceeds what can be CARRIED out of the
  // previous stop — which is the question a real plan answers ("can I get from
  // here to the next town on what is on my back?"). With no tags the trip
  // splits into even legs of at most LEG_DAYS_MAX days, as before.
  //
  // The unit is DAYS, and it used to be the scenario's active HOURS divided by
  // `LEG_DAYS_MAX * 8` (16) against a 1–12 h clamp: `numLegs` was therefore
  // ALWAYS 1, and the leg boundaries this plan reported were an artifact of the
  // clamp rather than anything about the trip. Days come from the draft
  // (`tripDayCount`) or from an explicit `resupplyDays`.
  var tripDays = floorTripDays;
  var userStops = floorStops;
  var boundaries = [0];
  // The tagged stop each boundary came from (null for the trip's own ends), so a
  // leg can NAME the place it ends at. The plan answers "where do I restock?",
  // and a fraction of the route cannot name a place — the store hands the
  // waypoint's own label over with the stop (js/waypoint-checkins.mjs).
  var boundaryStops = [null];
  var numLegs;
  if (userStops.length) {
    for (var ui = 0; ui < userStops.length; ui++) {
      boundaries.push(userStops[ui].fraction);
      boundaryStops.push(userStops[ui]);
    }
    boundaries.push(1);
    boundaryStops.push(null);
    numLegs = boundaries.length - 1;
  } else {
    numLegs = Math.max(1, Math.ceil(tripDays / LEG_DAYS_MAX));
    for (var bi = 1; bi < numLegs; bi++) {
      boundaries.push(bi / numLegs);
      boundaryStops.push(null);
    }
    boundaries.push(1);
    boundaryStops.push(null);
  }
  // ── WHAT THE BAG ACTUALLY CARRIES vs WHAT THE BODY NEEDS ──────────────
  // `totalWater` is the trip's REQUIREMENT, computed from the body. When a
  // surface states how much water the plan will really carry (`carriedWaterL` —
  // the planner's Water Carry row, stepped by the user), that is the number the
  // legs have to survive: carrying 8 L on a trip is not evidence that the trip
  // needs 8 L, it is evidence the user is trying to hump more than one leg's
  // carry limit, which is EXACTLY what resupply exists to flag. Without this,
  // stepping the water up changed a row's grams and left the resupply plan
  // untouched, so "I added too much water" produced no advice at all (user
  // report: "if I add too much water, I don't see anything related to
  // resupply").
  //
  // It can only ever RAISE the per-leg need: a plan carrying less than the
  // requirement is the coverage question, not a resupply one, and the legs are
  // a statement about the load.
  var carriedWater = toNumber(
    input && (input.carriedWaterL != null ? input.carriedWaterL : input.waterCarryL), 0);
  // THE WATER THE MEALS NEED IS CARRIED TOO (user report 2026-12-07: meals add
  // weight but their cooking/rehydration water was in neither the target nor
  // the pack). It is a supply figure, not a body one: `totalWater` stays the
  // drinking estimate the bars and the floor are priced from, while the LOAD
  // the legs must survive — and the caps they are measured against — include
  // it. A caller that cannot price the meals leaves it at 0.
  var cookWater = Math.max(0, toNumber(input && input.cookWaterL, 0));
  // AND THE ANIMALS' BOTTLES ARE IN THAT BAG TOO (user question 2026-12-07:
  // "what about water for a dog companion? currently we are counting it
  // separately"). The stated carry is the PERSON's Water Carry row — the one
  // the planner and the pack both step — so the load the legs must survive is
  // that row PLUS the animals' share, not the row measured against a total the
  // animals already sit inside. Without this, stepping the person's water up to
  // 8 L priced the bag at 8 L while the rows beside it said 8 L + 0.5 L for the
  // dog: the dog's bottle was drawn but never counted in the carry.
  var bagWater = carriedWater > 0 ? carriedWater + petWater : totalWater;
  var waterToCarry = (bagWater > totalWater ? bagWater : totalWater) + cookWater;
  var waterPerDay = waterToCarry / tripDays;
  var foodPerDay = foodKg / tripDays;
  // WHAT THE FOOD ACTUALLY WEIGHS IS NOT WHAT THE CALORIES SAY (user report
  // 2026-12-07: a 5 kg meal was added and no food carry limit was flagged).
  // `foodKg` is the REQUIREMENT — kcal ÷ the packed-density constant — so a
  // heavy, low-energy meal never moved it: 3,400 kcal is 0.85 kg of food whatever
  // the bag holds, and the cap compared the estimate against itself. The caller
  // that owns the picks states their real dry weight here, exactly as the water
  // row states its litres; the legs then measure the LOAD, and `foodKg` stays the
  // requirement the meals are chosen against.
  var carriedFoodKg = Math.max(0, toNumber(input && input.foodKgCarried, 0));
  // THE ANIMALS EAT TOO (user question 2026-12-12: "it is not counting the pet
  // food perhaps"). `foodKg` is the HUMAN + PET requirement, and the picks state
  // the PEOPLE's dry weight only. Taking the larger of the two therefore dropped
  // the pet's share whenever the picks outweighed the requirement — a 1.40 kg bag
  // of human meals hid the dog's 0.13 kg. The bag's load is the people's picks
  // PLUS the animals' share; with no picks stated the requirement is already the
  // whole figure and nothing is added.
  var humanFoodReq = foodKg;
  try {
    var _allKcal = Number(totalCalories) || 0;
    var _humanKcal = Number(humanCalories) || 0;
    if (_allKcal > 0 && _humanKcal > 0) humanFoodReq = Math.round(foodKg * (_humanKcal / _allKcal) * 100) / 100;
  } catch (_) { humanFoodReq = foodKg; }
  var petFoodKg = Math.max(0, Math.round((foodKg - humanFoodReq) * 100) / 100);
  var foodToCarry = carriedFoodKg > 0
    ? Math.max(carriedFoodKg, humanFoodReq) + petFoodKg
    : foodKg;
  var foodCarryPerDay = foodToCarry / tripDays;
  // THE CAP COMES FROM THE USER'S SETTING (see `readCarryLimits`), unless the
  // caller states its own — the planner's slider is an input, and an input beats
  // a stored default. `null` is UNLIMITED: `Infinity` keeps every comparison
  // below false, so no leg is short and no resupply stop is triggered for it.
  var storedLimits = readCarryLimits();
  var waterCarryCap = (input && input.waterCarryCapacityL != null)
    ? toNumber(input.waterCarryCapacityL, DEFAULT_WATER_CARRY_L)
    : storedLimits.waterL;
  var foodCarryCap = (input && input.foodCarryCapacityKg != null)
    ? toNumber(input.foodCarryCapacityKg, DEFAULT_FOOD_CARRY_KG)
    : storedLimits.foodKg;
  var waterUnlimited = !(waterCarryCap > 0);
  var foodUnlimited = !(foodCarryCap > 0);
  var capWater = waterUnlimited ? Infinity : waterCarryCap;
  var capFood = foodUnlimited ? Infinity : foodCarryCap;
  var resupplyLegs = [];
  // EVERY leg, not only the ones over the cap. A surface that draws the carry
  // bars needs the heaviest leg's need to measure against the cap, and leg
  // splitting is this function's rule — re-deriving it in a renderer would be a
  // second copy that drifts the first time a boundary changes. The overflowing
  // subset stays `legsNeedingResupply`, which is what the plan text reads.
  var resupplyAllLegs = [];
  // A LEG IS MEASURED AGAINST THE WHOLE BAG, not the drinking figure (user
  // report 2026-12-14: the resupply block said "gather 1.9 L" while its own tile
  // and the pack's band said 0.1 L for one trip). `waterPerDay` prices DRINKING
  // only, so a cook-and-soak trip's 1.80 L of cooking water was never restocked:
  // a 4.9 L bag under a 3 L cap has 1.9 L to find, and the legs priced 0.1 L.
  // `waterToCarry` is the load the caps above are compared with (drinking +
  // cooking + the animals' bottles), and the food legs already read the same
  // way (`foodToCarry / tripDays`), so the split prices one bag.
  var waterCarryPerDay = (tripDays > 0) ? (waterToCarry / tripDays) : 0;
  for (var li = 0; li < numLegs; li++) {
    var legDays = tripDays * (boundaries[li + 1] - boundaries[li]);
    var needWater = waterCarryPerDay * legDays;
    var needFood = foodCarryPerDay * legDays;
    resupplyAllLegs.push({
      leg: li + 1,
      days: Math.round(legDays * 10) / 10,
      waterNeededL: Math.round(needWater * 10) / 10,
      foodNeededKg: Math.round(needFood * 100) / 100,
      overCap: needWater > capWater || needFood > capFood
    });
    if (needWater > capWater || needFood > capFood) {
      // The stop this leg ENDS at is where the shortfall has to be gathered
      // before — i.e. the next place the plan resumes. Null when the leg runs to
      // the trip's own end and nothing is tagged there.
      var legEndStop = boundaryStops[li + 1] || null;
      resupplyLegs.push({
        leg: li + 1,
        days: Math.round(legDays * 10) / 10,
        waterNeededL: Math.round(needWater * 10) / 10,
        foodNeededKg: Math.round(needFood * 100) / 100,
        waterShortfallL: Math.round(Math.max(0, needWater - capWater) * 10) / 10,
        foodShortfallKg: Math.round(Math.max(0, needFood - capFood) * 100) / 100,
        nextStopLabel: (legEndStop && legEndStop.label) ? legEndStop.label : '',
        nextStopWpId: (legEndStop && legEndStop.wpId) ? legEndStop.wpId : ''
      });
    }
  }
  /* WHAT THE BAG ACTUALLY PACKS, stated by the engine that split the legs.
     A leg that needs more than the cap is carried in TWO parts: what the bag
     holds on that leg and what is gathered before the next stop. So the bag's
     own load is the heaviest leg's carry, not `waterToCarry` — which is the
     trip's whole need and, over a cap, a number no one ever carries at once
     (user report 2026-12-11: "we only carry 3 L. not 3.8 L. 3.8 L is the total
     planned water"). Derived here rather than in each renderer because the leg
     split is this function's rule, and a second copy of it is how two surfaces
     came to state two different carries for one bag. */
  var packedWaterL = 0;
  var packedFoodKg = 0;
  for (var wk = 0; wk < resupplyAllLegs.length; wk++) {
    packedWaterL = Math.max(packedWaterL, Math.min(Number(resupplyAllLegs[wk].waterNeededL) || 0, capWater));
    packedFoodKg = Math.max(packedFoodKg, Math.min(Number(resupplyAllLegs[wk].foodNeededKg) || 0, capFood));
  }
  // …and with no leg split the trip is one leg, so the cap is still the answer.
  if (!(packedWaterL > 0)) packedWaterL = Math.min(waterToCarry, capWater);
  if (!(packedFoodKg > 0)) packedFoodKg = Math.min(foodToCarry, capFood);
  var waterPerLeg = waterToCarry / numLegs;
  var foodPerLeg = foodToCarry / numLegs;

  return {
    scenario: scenario,
    activity: activity,
    intensity: intensity,
    temperature: temperature,
    people: people,
    pets: pets,
    humanWater: humanWater,
    petWater: petWater,
    totalWater: totalWater,
    // The cooking/rehydration water the meal picks need, in litres. `totalWater`
    // remains the drinking figure; `waterToCarryL` (below) is the bag's load and
    // includes this one.
    cookWaterL: Math.round(cookWater * 100) / 100,
    humanCalories: humanCalories,
    petCalories: petCalories,
    totalCalories: totalCalories,
    waterRate: Math.round(waterRate * 100) / 100,
    perPersonWaterRate: Math.round(perPersonWaterRate * 100) / 100,
    electrolytes: electrolytes,
    foodKg: foodKg,
    // THE BAG'S FOOD, SPLIT LIKE THE WATER: the people's share of the
    // requirement and the animals'. A surface that adds the picks' dry weight
    // adds `petFoodKg` on top, so the pet's food is never dropped (see
    // `foodToCarry` above).
    humanFoodKg: humanFoodReq,
    petFoodKg: petFoodKg,
    protein: protein,
    // The trip's shape, so a surface can say "7 days" instead of showing the
    // day window (12h) as though it were the trip.
    tripDays: split.days,
    // The temperature the plan was priced at, and the multiplier the heat tiers
    // gave it (1 = no heat adjustment — the tiers start at 25 °C), so a "priced"
    // band can state its own contribution instead of implying one.
    temperatureC: Number(temperature && temperature.tempC) || 0,
    // …and the READING it was mapped from (0 = the band was chosen or defaulted,
    // so the band's midpoint is all anyone knows). `temperatureC` above is the
    // band's canonical figure, not the weather.
    sourceTemperatureC: Math.round(toNumber(input && input.sourceTempC, 0) * 10) / 10,
    temperatureMultiplier: Math.round(temperatureMultiplier * 100) / 100,
    // PER-DAY targets. `totalWater` is a TRIP total, so a check-in card that
    // compares one day's log against it would report "behind" for every day of
    // a five-day trip. These are the same locals the resupply legs use.
    waterPerDay: Math.round(waterPerDay * 100) / 100,
    foodPerDay: Math.round(foodPerDay * 100) / 100,
    activeHours: Math.round(activeHours * 10) / 10,
    restHours: Math.round(restHours * 10) / 10,
    // The ROUTE's own claim, when it made one (0 = no route): the priced hours
    // can be lower because the trip's window overrides a longer route, so a
    // surface that prints one as the other is lying about its source.
    // Read from the INPUT: `normalizeScenario` keeps the normalized vocabulary,
    // and these ride beside it (the same reason `resupplyDays` is read raw).
    routeEstimateHours: Math.round(toNumber(input && input.routeEstimateHours, 0) * 10) / 10,
    routeEstimateKm: Math.round(toNumber(input && input.routeEstimateKm, 0) * 10) / 10,
    routePriced: !!(input && input.routePriced),
    // The route the estimate was priced from, and which model produced the
    // calories — so a surface can state the source instead of implying one.
    distanceKm: Math.round(distKm * 10) / 10,
    caloriesSource: distancePriced ? 'distance' : 'rate',
    // The elevation the altitude tier was read from (0 = not stated), so a
    // surface can state the number its multiplier came from.
    altitudeM: Math.round(toNumber(scenario.altitudeM, 0)),
    altitudeMultiplier: Math.round(altitudeMultiplier * 100) / 100,
    // The water floor this trip planned against, stated rather than applied
    // silently: the per-day figure (0 = no floor), the multiplier the tiers and
    // the un-resupplied stretch produced, and whether it actually raised a
    // person's share. A surface can explain the number instead of asserting it.
    waterFloorPerDayL: minDayWaterScaledL,
    waterFloorMult: Math.round(floorMult * 100) / 100,
    waterFloorNoResupplyMult: Math.round(noResupplyMult * 100) / 100,
    waterFloorApplied: waterFloorApplied,
    warning: warning,
    resupply: {
      numLegs: numLegs,
      days: tripDays,
      // 'user' when the legs are the user's own tagged stops, 'derived' when
      // the app split the trip itself. Surfaces read it to say WHICH plan they
      // are showing instead of presenting the fallback as the user's choice.
      source: userStops.length ? 'user' : 'derived',
      stops: userStops.map(function (s) {
        var out = { fraction: s.fraction };
        if (s.wpId) out.wpId = s.wpId;
        if (typeof s.index === 'number') out.index = s.index;
        if (s.label) out.label = s.label;
        return out;
      }),
      waterPerLegL: Math.round(waterPerLeg * 10) / 10,
      // The load the legs were measured against, so a surface can say whether
      // the overflow came from the trip's need or from what the plan carries.
      waterToCarryL: Math.round(waterToCarry * 10) / 10,
      // WHAT THE BAG HOLDS ON ITS HEAVIEST LEG — the gathered part is not in it.
      // A surface that says "water to carry" reads this one; `waterToCarryL`
      // above is the trip's whole need and is the right figure for the caps.
      waterPackedL: Math.round(packedWaterL * 10) / 10,
      // The bag's food load (the picked meals' real weight when the surface
      // states it), which is what every cap and leg above was measured against.
      foodToCarryKg: Math.round(foodToCarry * 100) / 100,
      foodPackedKg: Math.round(packedFoodKg * 100) / 100,
      foodPerLegKg: Math.round(foodPerLeg * 100) / 100,
      // `null` = UNLIMITED, and that is a different statement from "no cap was
      // measured": a bar is drawn only for an axis that HAS a cap.
      waterCarryCapacityL: waterUnlimited ? null : Math.round(waterCarryCap * 10) / 10,
      foodCarryCapacityKg: foodUnlimited ? null : Math.round(foodCarryCap * 100) / 100,
      waterUnlimited: waterUnlimited,
      foodUnlimited: foodUnlimited,
      // The whole leg split, so a carry bar can state the HEAVIEST leg against
      // the cap without repeating the boundary rule. `legsNeedingResupply`
      // remains the overflowing subset the plan text is built from.
      legs: resupplyAllLegs,
      legsNeedingResupply: resupplyLegs,
      totalResupplyPoints: resupplyLegs.length
    }
  };
}

/**
 * The crew roster members who are ON a trip — the two stores the Crew editor
 * writes (crew_explorers_list + crew_partners_list), mapped to scenario
 * participants.
 *
 * ONE reader, because "who is coming" was answered in two places and they did
 * not agree: the planner mapped the roster itself, while the real-trip mapper
 * (`tripDraftScenario`) read `draft.participants` — a field NOTHING in the app
 * writes — so a deployed trip with a crew of four planned for ONE person
 * everywhere else (the Active Trip status card, the Gear Pack's Water Carry /
 * Food Rations rows, the trip's consumables summary). The roster is the record
 * that actually exists, so it is the one that decides the party.
 *
 * Excluded on purpose: the leader (`__self__`, who is "You" — the profile's own
 * body stats are read separately) and anyone marked Away (`isActive === false`,
 * the Crew editor's own toggle, which is how a member opts out of a trip).
 * A member's name is returned as stored and may be ''; the caller localizes its
 * own fallback label.
 */
function readCrewMembers() {
  var out = [];
  var keys = ['crew_explorers_list', 'crew_partners_list'];
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
  } catch (_) { return out; }
  for (var i = 0; i < keys.length; i++) {
    var raw = null;
    try { raw = window.localStorage.getItem(keys[i]); } catch (_) { raw = null; }
    if (!raw) continue;
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (_) { parsed = null; }
    if (!Array.isArray(parsed)) continue;
    for (var j = 0; j < parsed.length; j++) {
      var member = parsed[j];
      if (!member || typeof member !== 'object') continue;
      if (member.memberId === '__self__' || member.isActive === false) continue;
      var isPet = member.type === 'partner';
      var clean = {
        id: String(member.memberId || member.name || 'member'),
        name: String(member.name || ''),
        type: isPet ? 'pet' : 'person',
        weight: clamp(toNumber(member.weight, isPet ? 25 : 68), 1, 300),
        icon: member.emoji || (isPet ? '🐾' : '🧍')
      };
      if (isPet) {
        clean.lifeStage = member.lifeStage || null;
      } else {
        clean.height = member.height;
        clean.age = member.age;
        clean.sex = member.sex;
      }
      out.push(clean);
    }
  }
  return out;
}

/**
 * WHO IS COMING ON THIS TRIP — the roster narrowed by the trip's own crew
 * statement.
 *
 * The roster is the record that exists; `draft.crew` is the statement about
 * THIS trip, and the two used to be conflated: every deployed trip planned for
 * the whole roster, so a solo hike carried a dog that stayed home — its water
 * and food in the estimate, a `Companion → Dog Gear` block in the Gear Pack
 * (with a recommended bowl), and a "pack the dog's bowl" row for an animal that
 * was never going to be there.
 *
 * `draft.crew` is the Trip Designer's "Who" list: a CSV of member ids, written
 * by `wiring.mjs` and already honoured by the Briefing crew cell, the Trip
 * Dialer companion card and the Trip Summary chip. The estimate did not read
 * it, which is why those surfaces disagreed with the pack.
 *
 *   • no `crew` field → the whole roster (the app's historical answer; a draft
 *     that never went through the designer states nothing, and inventing a
 *     smaller party there would silently shrink a real trip's numbers)
 *   • `crew === 'solo'` → nobody but you (the designer's solo mode — a trip
 *     MODE, not a member id, so it matches no roster entry)
 *   • otherwise → roster members whose id is in the list
 *
 * ONE resolver, because "is the dog on this trip" was answered independently
 * by the estimate (whole roster) and by the Gear Pack's Companion gate (any
 * active partner on the roster); two answers is how the pack grew a dog the
 * estimate had already been told about, or the reverse.
 *
 * @param {Object} [draft] — the trip draft (any subset; only `crew` is read)
 * @returns {Array<Object>} — readCrewMembers() entries that are on this trip
 */
function resolveTripParticipants(draft) {
  var members = readCrewMembers();
  var crew = '';
  try { crew = String((draft && draft.crew) || '').trim(); } catch (_) { crew = ''; }
  // A STARTED TRIP'S PARTY IS THE ONE IT STARTED WITH.
  // A draft that states none — a restore that has not landed yet, an older
  // server copy — must not be answered with the WHOLE roster: the roster can have
  // grown since the trip began, and the reader then gets four people's water in a
  // solo trip's checklist while the plan they started with sits on the card (user
  // report 2026-11-29: after starting the trip, restarting the app and resuming,
  // the gear checklist read "Agua para llevar 7.8L" against the card's 1.5 L).
  // Before the trip starts the roster IS the party the designer is asking about.
  if (!crew) {
    if (tripRunning()) return [];
    return members;
  }
  if (crew.toLowerCase() === 'solo') return [];
  var ids = crew.split(',').map(function (id) { return id.trim(); }).filter(Boolean);
  return members.filter(function (member) { return ids.indexOf(member.id) !== -1; });
}

/**
 * A member's stated OPTIONAL inputs as a short human list ('' when they stated
 * nothing): '160 cm · 45 years · Female' for a person, 'Puppy' for an animal.
 *
 * Lives here, in the module that OWNS those fields, because two surfaces print
 * the same sentence — the Trip Stats card and the Active Trip status card — and
 * a private copy in each is how the two end up describing the same member
 * differently. The translator is passed in (the `closetTagToastBody` pattern:
 * the words live in one file while each caller keeps its own i18n bridge).
 *
 * @param {Object} member — a people[]/pets[] entry from calculateScenario
 * @param {Function} t — (key, fallback) => string
 */
function memberStatureLabel(member, t) {
  var tr = (typeof t === 'function') ? t : function (_k, fallback) { return fallback || ''; };
  if (!member || typeof member !== 'object') return '';
  var bits = [];
  if (member.type === 'pet' || member.lifeStage) {
    var stage = member.lifeStage;
    if (stage === 'puppy') bits.push(tr('panel.crew.lifeStagePuppy', 'Puppy'));
    else if (stage === 'adult') bits.push(tr('panel.crew.lifeStageAdult', 'Adult'));
    else if (stage === 'senior') bits.push(tr('panel.crew.lifeStageSenior', 'Senior'));
    return bits.join(' · ');
  }
  var height = parseFloat(member.height);
  if (isFinite(height) && height > 0) bits.push(Math.round(height) + ' ' + tr('panel.profile.cm', 'cm'));
  var age = parseFloat(member.age);
  if (isFinite(age) && age > 0) bits.push(Math.round(age) + ' ' + tr('panel.profile.years', 'years'));
  if (member.sex === 'female') bits.push(tr('panel.profile.sexFemale', 'Female'));
  else if (member.sex === 'male') bits.push(tr('panel.profile.sexMale', 'Male'));
  return bits.join(' · ');
}

/**
 * The badge a member's figure deserves — '' when they stated nothing (an
 * unanswered question keeps the standard estimate and is not nagged about),
 * 'personalised' when their own resting rate produced the figure, and 'standard
 * estimate' when they stated inputs the model could NOT use (Mifflin-St Jeor is
 * an adult equation, so an under-18 keeps the average rate). The third state is
 * the honest one: a listed age must never imply it moved the number.
 */
function memberEstimateBadge(member, t) {
  var tr = (typeof t === 'function') ? t : function (_k, fallback) { return fallback || ''; };
  if (!member || typeof member !== 'object') return '';
  if (member.restRefined) return tr('hydration.member.personalised', 'personalised');
  if (memberStatureLabel(member, tr)) return tr('hydration.member.standardEstimate', 'standard estimate');
  return '';
}

/**
 * The temperature stated for "this trip" when NOTHING states one.
 *
 * It needs one owner because two surfaces used to invent their own and
 * disagree: the full planner fell back to the `mild` band's 22 °C while the
 * compact widget hard-coded 20 °C, so the same trip with no weather answered
 * two different environment multipliers — and that card is required to state
 * the SAME number as the planner and the pack's Water Carry row.
 */
var DEFAULT_TRIP_TEMP_C = TEMPERATURES.mild.tempC;

/** The widest high across a forecast's day rows, over the trip's own days. */
function _worstDayHigh(days) {
  var hi = null;
  for (var i = 0; i < days.length; i++) {
    var day = days[i] || {};
    var v = null;
    if (typeof day.actualHigh === 'number' && isFinite(day.actualHigh)) v = day.actualHigh;
    else if (day.peak && typeof day.peak.temp === 'number' && isFinite(day.peak.temp)) v = day.peak.temp;
    else if (typeof day.max === 'number' && isFinite(day.max)) v = day.max;
    else if (typeof day.tempMax === 'number' && isFinite(day.tempMax)) v = day.tempMax;
    if (v == null) continue;
    if (hi == null || v > hi) hi = v;
  }
  return hi;
}

/**
 * The trip's WORST HOUR across the whole route, in °C — the warmest reading
 * the trip will actually be walked in, not the origin's temperature right now.
 *
 * Water is sized by heat, and a day's peak is when you drink. Sizing from
 * `current.temp` under-counted every trip whose warm part was not at the
 * trailhead — a route climbing into a hot valley, a late start from a cool
 * origin — and the shortfall was silent, because the maths is a smooth curve
 * and the pack simply carried less than the walk needed.
 *
 * Sources, in order:
 *   1. The trip weather ENVELOPE's `actionable.hi`. It samples the route and
 *      reads each point at its own ETA day, and its `actionable` half already
 *      excludes the far days whose forecast skill no longer justifies
 *      re-packing for. The whole-trip `hi` is the fallback when no sample was
 *      actionable: a wider band still beats one place's reading.
 *   2. The origin forecast's own day rows, widest over the trip's window.
 *   3. null — never a guess. Callers fall back to DEFAULT_TRIP_TEMP_C rather
 *      than having a temperature invented here.
 *
 * Read through the published envelope rather than imported from GearPackCore
 * because the pack already imports THIS module; importing back would close a
 * cycle. Same envelope, so hydration and the pack's weather band cannot
 * describe different trips.
 */
function resolveTripWorstHourC(draft) {
  draft = draft || {};
  try {
    var env = (typeof window !== 'undefined') ? window.__tdTripEnvelope : null;
    if (env && typeof env === 'object') {
      var act = env.actionable;
      if (act && typeof act.hi === 'number' && isFinite(act.hi)) return act.hi;
      if (typeof env.hi === 'number' && isFinite(env.hi)) return env.hi;
    }
  } catch (_) { /* fall through to the forecast rows */ }
  try {
    var ws = (typeof window !== 'undefined') && (
      window.__tdWeatherService ||
      window.WeatherInteractor ||
      (typeof window.WeatherService === 'function' && window.MockWeatherProvider
        ? new window.WeatherService(new window.MockWeatherProvider()) : null));
    if (ws && typeof ws.getWeatherData === 'function') {
      var data = ws.getWeatherData(draft.origin || '', false, draft.forecastSource || 'live');
      var days = (data && Array.isArray(data.days) && data.days.length)
        ? data.days
        : ((data && Array.isArray(data.daily) && data.daily.length) ? data.daily : null);
      if (days) {
        var wanted = tripDayCount(draft);
        var limit = (wanted > 0 && wanted < days.length) ? wanted : days.length;
        var hi = _worstDayHigh(days.slice(0, limit));
        if (hi != null) return hi;
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Resolve the real temperature (°C) a trip draft carries — THE owner of that
 * question for the full planner, the compact widget and the pack's derived
 * rows. They used to carry two copies that could disagree; see
 * DEFAULT_TRIP_TEMP_C for the concrete case.
 *
 * When opts.weatherPrimary is true (Active Trip mode), the weather service
 * takes precedence over the draft's temperature picker. The draft's
 * tempC/temperature fields are still honored as explicit overrides, but
 * the string-based temperature buckets (cool/mild/warm/hot) are skipped
 * in favor of live weather.
 *
 * When opts.weatherPrimary is false or absent (Dashboard mode), the
 * draft's temperature picker is the primary source and weather is only
 * a fallback.
 *
 * Returns null when no source is available (the caller falls back to the mild
 * default / DEFAULT_TRIP_TEMP_C — one answer, two spellings).
 */
/**
 * Has this trip's own window already passed?
 *
 * A trip that is resumed long after it was planned (user report 2026-11-29: "we
 * restart the app and resume a trip and that trip is stale … the hydration and
 * nutrition is generating crazy rows … like 8 liters of water") is still priced
 * from the draft — which is right, that draft IS the trip — but the WEATHER it is
 * priced with must be the window's, not today's. `resolveTripTempC` falls back to
 * the origin's CURRENT reading when no forecast survives, and for a window in the
 * past that reading is the weather of a different day: the trip is re-planned for
 * a heatwave it never saw.
 *
 * The window is the draft's own start plus its stated length (days for a
 * multi-day trip, the hours for a single outing). When neither is stated there is
 * no window to be stale, and every caller keeps its previous behaviour.
 */
function tripWindowEnded(draft, nowMs) {
  var d = _adjustDraft(draft);
  var startMs = Date.parse(String(d.startDate || d.start || ''));
  if (!isFinite(startMs) || startMs <= 0) return false;
  var spanMs = 0;
  var days = tripDayCount(d);
  var hrs = toNumber(d.durationHours, 0);
  if (days >= 2) spanMs = days * 24 * 3600e3;
  else if (hrs > 0) spanMs = hrs * 3600e3;
  else if (toNumber(d.durationDays, 0) > 0) spanMs = toNumber(d.durationDays, 0) * 24 * 3600e3;
  if (!(spanMs > 0)) return false;
  var now = Number(nowMs) || Date.now();
  return now > startMs + spanMs;
}

function resolveTripTempC(draft, opts) {
  opts = opts || {};
  draft = draft || {};
  if (typeof draft.tempC === 'number' && !isNaN(draft.tempC)) return draft.tempC;
  if (typeof draft.temperature === 'number' && !isNaN(draft.temperature)) return draft.temperature;
  // THE PICKER'S BAND, resolved here and ANSWERED LAST when the weather is the
  // primary source: a band is a real answer when nothing better exists, and it
  // must not swallow the trip's own forecast on the way (see the fallback below).
  var bandC = null;
  if (typeof draft.temperature === 'string') {
    var tempMap = { cool: 12, mild: 22, warm: 30, hot: 35 };
    var lower = draft.temperature.toLowerCase();
    if (typeof tempMap[lower] === 'number') bandC = tempMap[lower];
    else {
      var num = parseFloat(draft.temperature);
      if (!isNaN(num)) bandC = num;
    }
  }
  if (!opts.weatherPrimary && bandC !== null) return bandC;
  // The trip's worst hour across the whole route, BEFORE the origin's current
  // temperature: `current.temp` is NOW and only where the trailhead is, which
  // is the narrower question. Order matters — an origin reading would
  // otherwise always win and this band would never be reached.
  var worstHour = resolveTripWorstHourC(draft);
  if (worstHour != null) return worstHour;
  // …AND A TRIP ALREADY UNDER WAY HAS NO "NOW" ONCE ITS WINDOW HAS PASSED.
  // Everything below reads TODAY at the trailhead, which is the trip's condition
  // only while the trip is ahead of the reader. For a RUNNING trip whose window
  // is in the past it is another day's weather, and it used to re-plan the trip
  // for it (user report 2026-11-29: resuming a stale trip inflated the water
  // rows). Scoped to a running trip on purpose: a draft being DESIGNED for a
  // past date still previews today's forecast, which is the only reading it has.
  // The trip's own stated condition (above) and its own window forecast
  // (`resolveTripWorstHourC`) still answer; with neither, the engine's default
  // band is the honest "we no longer know this day".
  if (tripRunning() && tripWindowEnded(draft)) return null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      var wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
      if (wData && wData.current && typeof wData.current.temp === 'number') return wData.current.temp;
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.lastApiResult && window.lastApiResult.weather) {
      var lw = window.lastApiResult.weather;
      if (typeof lw.temp === 'number') return lw.temp;
      if (typeof lw.temperature === 'number') return lw.temperature;
    }
  } catch (_) {}
  // NO FORECAST, BUT THE READER STILL PICKED A BAND: the picker is the only
  // condition anyone stated, so it answers. («No weather» must not blank the
  // trip's temperature — the band's midpoint is a weaker answer than a reading,
  // not a wrong one, and dropping it planned the trip at the engine's default.)
  if (bandC !== null) return bandC;
  return null;
}

/**
 * Map a real temperature (°C) to the nearest scenario band. Band midpoints
 * between the TEMPERATURES entries (12/22/30/35°C) pick the closest tier.
 */
function _tempCToBand(tempC) {
  if (tempC >= 32.5) return 'hot';
  if (tempC >= 26) return 'warm';
  if (tempC >= 17) return 'mild';
  return 'cool';
}

/**
 * The user's own body stats from the Profile panel (td_user_profile) — the
 * canonical weight picker plus the OPTIONAL height / age / sex that unlock the
 * refined resting rate.
 *
 * ONE reader for all four fields: they live in the same record, are written by
 * the same form, and a trip estimate must not read weight from here and
 * stature from somewhere else. `weight` keeps the historical contract (null
 * when unset, bounded 35–200 kg); the optional three are null when unset and
 * are bounded here so a hand-edited localStorage value cannot leave the module.
 *
 * Exported because BOTH consumers of "what is this user's body" need the same
 * answer: the real-trip mapper below, and the planner's sandbox mode (which
 * keeps its own weight as the what-if control but has no control for stature).
 */
function readProfileBody() {
  var out = { weight: null, height: null, age: null, sex: null };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
    var raw = window.localStorage.getItem('td_user_profile');
    if (!raw) return out;
    var profile = JSON.parse(raw);
    if (!profile || typeof profile !== 'object') return out;
    var n = toNumber(profile.weight, 0);
    out.weight = n > 0 ? clamp(n, 35, 200) : null;
    out.height = _optionalNumber(profile.height, OPTIONAL_FIELDS.height.min, OPTIONAL_FIELDS.height.max);
    out.age = _optionalNumber(profile.age, OPTIONAL_FIELDS.age.min, OPTIONAL_FIELDS.age.max);
    out.sex = _optionalSex(profile.sex);
  } catch (_) { /* malformed profile — treat every field as unstated */ }
  return out;
}

/**
 * Map a REAL trip designer draft onto the scenario vocabulary so the Active
 * Trip planner shows the trip's actual data instead of the interactive
 * sandbox defaults. The designer draft stores durationDays (days), intensity
 * as low/mod/high, no temperature (real weather comes from the weather
 * service) and no user weight (comes from the profile). An explicit
 * draft.duration (hours) is honored when present (older drafts / tests).
 * Returns a fully bounded scenario — never throws on partial drafts.
 *
 * @param {Object} [opts] — resolution options
 * @param {boolean} [opts.weatherPrimary=false] — when true, the weather
 *   service is the primary temperature source (Active Trip mode); the
 *   draft's temperature picker is skipped.
 */
function tripDraftScenario(draft, opts) {
  draft = draft || {};
  opts = opts || {};
  var durationHrs = null;
  var durationStated = false;
  if (draft.duration !== undefined && draft.duration !== null && draft.duration !== '') {
    var explicit = toNumber(draft.duration, 0);
    if (explicit > 0) { durationHrs = explicit; durationStated = true; }
  }
  if (durationHrs === null) {
    if (draft.durationDays === undefined || draft.durationDays === null || draft.durationDays === '') {
      // The designer keeps a sub-day trip as HOURS (`durationHours`), so a
      // draft with no day count can still state its window.
      var statedHrs = toNumber(draft.durationHours, 0);
      durationHrs = statedHrs > 0 ? clamp(halfHours(statedHrs), 0.5, 24) : DEFAULTS.duration;
    } else {
      var days = toNumber(draft.durationDays, DEFAULTS.duration / 8);
      // A SUB-DAY DRAFT'S OWN LENGTH IS ITS HOURS. `durationDays` is fractional
      // for every trip shorter than a day — an overnight window is the distance
      // to tomorrow morning's sunrise (17h ≈ 0.71) — and this used to answer a
      // flat 3 for all of them, so a 17h overnight was planned as a 3h walk and
      // the card read "Walk · 3h" beside the Overnight · 17h pill (user report
      // 2026-11-18). A day or longer keeps the 8h/day active estimate.
      //
      // A ONE-DAY TRIP THAT STATES ITS HOURS STATES ITS WINDOW. The designer
      // writes `durationDays: 1` beside `durationHours` (08:00 → 17:34 is 9.57),
      // and this read the placeholder 1 as 8h — so an hour and a half of the day
      // was priced as though nobody was out in it, and the plan was short of the
      // rest water that window carries (user report 2026-11-22). Multi-day keeps
      // the 8h/day model: there the day count is the trip's shape.
      durationHrs = days < 1
        ? clamp(halfHours(days * 24), 0.5, 24)
        : (days < 2 && toNumber(draft.durationHours, 0) > 0
          ? clamp(halfHours(toNumber(draft.durationHours, 0)), 0.5, 24)
          : clamp(halfHours(days * 8), 0.5, 12));
    }
  }
  // THE ROUTE'S OWN TIME BEATS THE WINDOW (user report 2026-11-19): a 15.1 km
  // run in an 8h window is a ~2h effort, not eight hours of running. A multi-day
  // trip keeps the day model for its SHAPE (days, nights, rest) but not for its
  // walking hours: a known route states the effort there too (user report
  // 2026-12-09 — 11.5 km priced as 16 h of hiking). A single outing still never
  // prices over an explicitly stated duration; a multi-day draft's stated length
  // is the trip's shape, not an effort claim, so it does not block this.
  var routeActiveHours = 0;
  var routeKm = 0;
  var routeAscent = 0;
  // WHAT THE ROUTE SAYS, independent of what the window allows (user report
  // 2026-12-10): a route whose estimate ran past the trip's own window was
  // dropped, so the plan priced the day-model ceiling and the basis still said
  // "Route · 10 h active" — the ceiling, printed as the route's figure. The
  // estimate is carried either way so the dialog can state both.
  var routeEstimateHours = 0;
  var routeEstimateKm = 0;
  // The window the trip OCCUPIES, kept beside the effort it prices: the route
  // answers how long the walking takes, the window answers how long the person
  // is out (see `calculateScenario` — a short walk in a long day still rests).
  //
  // THE WINDOW IS THE DRAFT'S OWN LENGTH, ALWAYS — not a by-product of route
  // pricing. It used to be set only when a route shortened the EFFORT, so a
  // draft that stated its duration explicitly (or whose window was the same as
  // its walk) priced no rest at all: a 1 h walk inside a ~11 h day planned 0.5 L
  // for the whole day out (user report 2026-11-23: "the water calculation is
  // not realistic — it is dangerously low for a full day out without resupply").
  var windowHrs = durationHrs;
  var daysForPricing = tripDayCount(draft);
  if (!durationStated || daysForPricing >= 2) {
    var priced = draftRoutePricing(draft);
    if (priced && priced.hours > 0) {
      // A multi-day route's moving time is the WHOLE trip's effort, so it is not
      // clamped to one day. The window stays the trip's shape (see below); the
      // engine caps the route hours at the day model's walking sum, because the
      // route is evidence and may only lower an estimate (user report
      // 2026-12-09: an 11.5 km two-day trip priced as 16 h of hiking).
      var routeHours = clamp(halfHours(priced.hours), 0.5, daysForPricing >= 2 ? 24 * 60 : 24);
      routeEstimateHours = routeHours;
      routeEstimateKm = priced.km > 0 ? Math.round(priced.km * 10) / 10 : 0;
      if (daysForPricing >= 2) {
        routeActiveHours = routeHours;
        routeKm = priced.km;
        routeAscent = priced.ascent;
      } else if (priced.hours < durationHrs) {
        routeActiveHours = routeHours;
        durationHrs = routeActiveHours;
        routeKm = priced.km;
        routeAscent = priced.ascent;
      }
    }
  }
  // A MULTI-DAY TRIP'S WINDOW IS ITS DATES, not `days × 8`: the day model charges
  // whole 24 h clocks, and only the draft's own start→end says how many hours the
  // trip really spans (a 24.6 h window across midnight is two calendar days —
  // 48 charged hours, user report 2026-12-09).
  var tripWindowStatedHrs = 0;
  if (daysForPricing >= 2) {
    var statedWindowHrs = draftWindowHours(draft);
    if (statedWindowHrs > 0) {
      // ONLY a real start→end is a window. `durationHrs` for a multi-day draft
      // is the day model's `days × 8` guess, and treating that as the span is
      // what made a two-day trip price as twelve hours (caught by the two- and
      // three-day part-day tests).
      windowHrs = clamp(statedWindowHrs, 1, 24 * 40);
      tripWindowStatedHrs = windowHrs;
    }
  }
  var activityRaw = String(draft.activity || '').toLowerCase();
  var activity = ACTIVITIES[activityRaw] ? activityRaw : DEFAULTS.activity;
  // The effort comes from the trip's ONE shared grade, not from the stored
  // `intensity` mirror: the mirror is blank on a preset/deploy path that never
  // touched it (a run was watered as a moderate hike) and can be stale beside a
  // renamed activity. See js/services/EffortGrade.mjs.
  var intensity = _scenarioIntensityOf(effortGrade(draft));
  var tempC = resolveTripTempC(draft, opts);
  var temperature = tempC === null ? DEFAULTS.temperature : _tempCToBand(tempC);
  var body = readProfileBody();
  var userWeight = body.weight || toNumber(draft.userWeight, DEFAULTS.userWeight);
  // WHO IS COMING. A draft that states its own participants is authoritative (a
  // caller that has already resolved the party, e.g. the interactive planner
  // with the user's ticks). Otherwise the trip's CREW decides: the roster
  // narrowed by the draft's own "Who" list (`resolveTripParticipants` — see
  // there for why reading only the roster planned every solo trip for the whole
  // crew). The draft's `participants` field still has no writer in the app.
  var participants = Array.isArray(draft.participants) ? draft.participants : [];
  if (!participants.length) {
    participants = resolveTripParticipants(draft).map(function (member) {
      return Object.assign({}, member, { selected: true });
    });
  }
  var scenario = normalizeScenario({
    duration: durationHrs,
    activity: activity,
    intensity: intensity,
    temperature: temperature,
    userWeight: userWeight,
    // The route/draft's mean elevation, when it states one — the altitude
    // tiers read it (see `_altitudeMultiplier`); absent leaves 1.
    altitudeM: toNumber(
      draft.altitudeM != null ? draft.altitudeM
        : (draft.meanElevationM != null ? draft.meanElevationM : draft.elevationM), 0),
    // Stated only when the profile states it; `normalizeScenario` keeps the
    // null/absent distinction, and an absent value is the flat rate.
    userHeight: body.height,
    userAge: body.age,
    userSex: body.sex,
    participants: participants
  });
  // The resupply plan's two inputs ride the mapped scenario so EVERY existing
  // consumer (both hydration surfaces, the Gear Pack's derived rows, the Trip
  // Dialer's live strip, the Active Trip companion) keys its plan off the
  // user's own tagged stops with no call-site change:
  //   • `resupplyStops` — the tagged waypoints' position along the route
  //     (js/waypoint-checkins.mjs owns the tags and the position rule);
  //   • `resupplyDays` — the trip's real day count. The mapped `duration` is
  //     HOURS clamped to 12, so it cannot tell a 2-day trip from a half-day
  //     one, and the leg maths needs days.
  // Neither is part of the normalized scenario vocabulary (both are read from
  // the raw input by calculateScenario), so the scenario shape stays what it
  // was; a draft with no tags leaves them empty and the plan derives its own.
  scenario.resupplyDays = tripDayCount(draft);
  scenario.resupplyStops = _bridgeResupplyStops(draft);
  // The route-priced effort rides along for the same reason the resupply
  // fields do: it is not part of the normalized vocabulary, but the split must
  // not discount it again (the quick-outing offset subtracts an hour of prep
  // from a WINDOW, and that hour is already gone from a MOVING time).
  if (routeEstimateHours > 0) {
    scenario.routeEstimateHours = routeEstimateHours;
    if (routeEstimateKm > 0) scenario.routeEstimateKm = routeEstimateKm;
    // Whether the EFFORT was priced from the route or from the day model. The
    // two can differ: a route longer than the stated window is evidence the
    // window overrides, so the hours are the model's while the route's own
    // estimate stays readable (see the basis dialog).
    scenario.routePriced = routeActiveHours > 0;
  }
  // THE REAL TEMPERATURE THE BAND WAS CHOSEN FROM, beside the band itself.
  // A band states its own midpoint (cool = 12 °C), and that midpoint was being
  // printed as though it were the trip's weather: a trip whose own banner read
  // 0–8 °C showed "cool · 12°C" in the calculation basis (user report
  // 2026-12-11: "why if for the trip I got 12º degrees here? … the later is
  // wrong"). The band decides the multiplier; the reading decides what the
  // figure is, so both ride the scenario and the basis can state the real one.
  if (tempC !== null && isFinite(Number(tempC))) scenario.sourceTempC = Number(tempC);
  if (routeActiveHours > 0) {
    scenario.activeHours = routeActiveHours;
    // The route's own length and climb, so the calorie model can be priced per
    // kilometre instead of per hour (see calculateScenario's distance branch).
    if (routeKm > 0) { scenario.distanceKm = routeKm; scenario.ascentM = routeAscent; }
  }
  // THE HOURS THE TRIP OCCUPIES RIDE ON EVERY SINGLE-DAY SCENARIO, route or no
  // route: the hours it does not walk are REST, not time the body is assumed to
  // have stopped (user request 2026-11-21, and the 2026-11-23 water report — an
  // 11 h day out with 1 h of walking is still eleven hours of breathing, eating
  // dry rations and carrying a pack). A multi-day trip models its nights in
  // `_durationSplit`, so it states no window here.
  if (tripWindowStatedHrs > 0) {
    // Multi-day: the hours the trip spans, for the day model's window bound.
    scenario.tripWindowHours = tripWindowStatedHrs;
  } else if (daysForPricing < 2 && windowHrs > 0) {
    scenario.windowHours = windowHrs;
  }
  return scenario;
}

/**
 * Read the trip designer draft (the same td_shell_designer_draft key the
 * planner and the Gear Pack use) and map it to a real-data scenario via
 * tripDraftScenario. Returns the DEFAULTS scenario when no usable draft
 * exists, so consumers always get a bounded scenario.
 */
function readTripDraftScenario() {
  var draft = null;
  // THE TRIP RUNNING IS THE TRIP PRICED, NOT WHATEVER THE DESIGNER HOLDS.
  // This read exists for callers that pass no draft (`tripPlanResult()`), and it
  // took the designer blob — the same key a real trip is stored under, but also
  // the one a half-started new trip overwrites. A resume that read a scratch
  // draft priced a different walk (user report 2026-12-08: "after restarting the
  // app and resuming a trip these rows had changed … why the values changed ? it
  // should never happened!"). The trip's own CREATED record answers first.
  try {
    if (typeof window !== 'undefined' && typeof window.tdReadCreatedDraft === 'function') {
      var created = window.tdReadCreatedDraft();
      if (created && typeof created === 'object') draft = created;
    }
  } catch (_) { /* no seam — the stored key below answers */ }
  try {
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') draft = parsed;
      }
    }
  } catch (_) { /* malformed JSON — fall back to defaults */ }
  return tripDraftScenario(draft);
}

// ═══ The dashboard scenario: ONE stored state, ONE builder ════════════════
//
// Outside a trip the app still has to answer "what would this outing need?".
// That answer used to come from TWO states: the full widget kept its own
// persisted sandbox (`htfp_scenario_state`) and the Hydration & Nutrition panel
// kept five module vars. The compact card read the widget's copy and rebuilt the
// scenario itself, with no draft base and no profile, so the SAME "what if"
// answered differently on the card, the panel and the widget.
//
// Now the state lives here, the builder lives here, and every surface reads
// both:
//
//     var result = calculateScenario(dashboardScenario(draft));
//
// One stored patch, one builder, one change signal (`td:hydration-changed`,
// dispatched by `writeDashboardScenario`). The PANEL is the only writer (it owns
// the scenario pills); the compact card, Nearby Trails and the Active Trip read.
//
// The state is a PATCH, not a scenario: only the axes that have a control are
// stored, and the builder overlays them on the draft. A field with no writer
// (the old `duration` and `userWeight`) is not stored at all — a number the user
// can no longer change would be a number that lies.

var DASHBOARD_SCENARIO_KEY = 'td_hydration_scenario';
// The key the full widget owned until Part E. Read ONCE as a migration source,
// then written forward; never read again after that.
var LEGACY_DASHBOARD_SCENARIO_KEY = 'htfp_scenario_state';

// A day of active time in the dashboard scenario. It is a constant because the
// widget's hours slider (its only writer) is gone; the trip's LENGTH rides
// `resupplyDays`, which the engine splits into nights and edges.
var DASHBOARD_ACTIVE_HOURS = 8;
// The party's synthetic extras plan at this weight. It used to be the literal 68
// in the panel's simulator (and in the widget's crew rows), so a "what if we
// were four" answer was four copies of a magic number.
var DEFAULT_COMPANION_WEIGHT = 68;
// A synthetic pet plans at this weight — the roster's own default for a partner
// (`readCrewMembers` falls back to 25kg), so a pet the simulator adds weighs
// what a pet the user created weighs.
var DEFAULT_PET_WEIGHT = 25;
var DASHBOARD_PARTY_MAX = 4;
// How many pets the scenario may add beyond the roster's crew. The engine states
// one pack line for the pets' TOTAL water and food, so a second animal changes
// the numbers rather than the shape.
var DASHBOARD_PET_MAX = 2;
var DASHBOARD_DAYS_MAX = 7;
// The crew row's bounds. They are the CONTRACT for the row, so they live with
// the state and the renderer rather than in each surface's markup.
var CREW_WEIGHT_MIN = 1;
var CREW_WEIGHT_MAX = 300;
var CREW_WEIGHT_STEP = 0.5;

var _dashboardSubscribers = [];

function _boundedNumber(value, min, max, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  var n = Number(value);
  if (!isFinite(n)) return fallback;
  return clamp(n, min, max);
}

/**
 * The stored patch, sanitised. Unknown fields are dropped and every known field
 * is bounded here, so a hand-edited localStorage value can never reach the
 * engine — the same rule `normalizeScenario` applies to a draft.
 *
 * `opts.legacy` keeps only the three axes the OLD key could carry that still
 * have a control: its `duration` and `userWeight` sliders are gone (Part E),
 * and migrating them would preserve a number nothing can change.
 */
function _sanitizeDashboardPatch(raw, opts) {
  var o = (raw && typeof raw === 'object') ? raw : {};
  var legacy = !!(opts && opts.legacy);
  var out = {};
  if (ACTIVITIES[o.activity]) out.activity = o.activity;
  // No `intensity` axis: the dashboard's effort dial was removed, so the level
  // follows the activity through `effortGrade` in `dashboardScenario`. A stored
  // value from the retired dial is dropped on the next read/write, the same way
  // the dead duration and weight sliders are — a value no control can change
  // would be a value that lies.
  if (TEMPERATURES[o.temperature]) out.temperature = o.temperature;
  if (legacy) return out;
  if (o.resupplyDays !== undefined && o.resupplyDays !== null && o.resupplyDays !== '') {
    out.resupplyDays = Math.round(_boundedNumber(o.resupplyDays, 1, DASHBOARD_DAYS_MAX, 1));
  }
  if (o.partySize !== undefined && o.partySize !== null && o.partySize !== '') {
    out.partySize = Math.round(_boundedNumber(o.partySize, 1, DASHBOARD_PARTY_MAX, 1));
  }
  // Pets do NOT consume a party slot: `partySize` counts people, and the pill's
  // "1 person + 1 pet" writes 1 + 1 (user request). 0 means "no pets added".
  if (o.petCount !== undefined && o.petCount !== null && o.petCount !== '') {
    out.petCount = Math.round(_boundedNumber(o.petCount, 0, DASHBOARD_PET_MAX, 0));
  }
  if (o.companionWeight !== undefined && o.companionWeight !== null && o.companionWeight !== '') {
    out.companionWeight = _boundedNumber(o.companionWeight, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, DEFAULT_COMPANION_WEIGHT);
  }
  if (o.crew && typeof o.crew === 'object' && !Array.isArray(o.crew)) {
    var crew = {};
    Object.keys(o.crew).forEach(function (id) {
      var rec = o.crew[id];
      if (!rec || typeof rec !== 'object') return;
      var clean = {};
      if (rec.selected !== undefined) clean.selected = !!rec.selected;
      if (rec.weight !== undefined) {
        clean.weight = _boundedNumber(rec.weight, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, DEFAULT_COMPANION_WEIGHT);
      }
      crew[id] = clean;
    });
    if (Object.keys(crew).length) out.crew = crew;
  }
  return out;
}

function _dashboardStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch (_) { return null; }
}

function _readDashboardPatchRaw() {
  var store = _dashboardStorage();
  if (!store) return null;
  var raw = null;
  try { raw = store.getItem(DASHBOARD_SCENARIO_KEY); } catch (_) { raw = null; }
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) { return null; }
}

/**
 * The stored dashboard scenario patch, or null when the user never dialled one.
 *
 * MIGRATION (never a silent rename, AGENTS.md §4.3): when the new key is absent
 * the old widget key is read, reduced to the axes that still have a control, and
 * written forward. The old document is left in place — a downgrade reads it
 * again, and nothing is lost by keeping it.
 *
 * @returns {?Object} the patch (possibly `{}` when the user only ever stored
 *   legacy fields); null means "never customised"
 */
function readDashboardScenario() {
  var raw = _readDashboardPatchRaw();
  if (raw) return _sanitizeDashboardPatch(raw);
  var store = _dashboardStorage();
  if (!store) return null;
  var legacyRaw = null;
  try { legacyRaw = store.getItem(LEGACY_DASHBOARD_SCENARIO_KEY); } catch (_) { legacyRaw = null; }
  if (!legacyRaw) return null;
  var legacy = null;
  try { legacy = JSON.parse(legacyRaw); } catch (_) { legacy = null; }
  if (!legacy || typeof legacy !== 'object') return null;
  var migrated = _sanitizeDashboardPatch(legacy, { legacy: true });
  // Write forward even when every legacy field was unusable: the migration is
  // one-way, and leaving the old key as the only source would migrate again on
  // every read.
  try { store.setItem(DASHBOARD_SCENARIO_KEY, JSON.stringify(migrated)); } catch (_) { /* storage blocked */ }
  return migrated;
}

/**
 * Merge a patch into the stored scenario, persist it, and announce it.
 *
 * MERGE, not replace: a pill that touches one axis must not clobber the others
 * (the crew editor writes `crew` while the weather pill writes `temperature`).
 * `crew` merges per member for the same reason — ticking one person must not
 * erase the other's stored weight.
 *
 * This is the ONE dispatcher of `td:hydration-changed`. Consumers re-read the
 * state; they never re-dispatch, which is what keeps the signal loop-free.
 *
 * @param {Object} patch
 * @returns {Object} the merged, sanitised patch
 */
function writeDashboardScenario(patch) {
  var current = readDashboardScenario() || {};
  var next = _sanitizeDashboardPatch(current);
  var p = (patch && typeof patch === 'object') ? patch : {};
  var clean = _sanitizeDashboardPatch(p);
  Object.keys(clean).forEach(function (key) {
    if (key === 'crew') {
      var merged = {};
      var have = next.crew || {};
      Object.keys(have).forEach(function (id) { merged[id] = Object.assign({}, have[id]); });
      Object.keys(clean.crew).forEach(function (id) {
        merged[id] = Object.assign({}, merged[id] || {}, clean.crew[id]);
      });
      next.crew = merged;
    } else {
      next[key] = clean[key];
    }
  });
  var store = _dashboardStorage();
  if (store) {
    try { store.setItem(DASHBOARD_SCENARIO_KEY, JSON.stringify(next)); } catch (_) { /* storage blocked */ }
  }
  for (var i = 0; i < _dashboardSubscribers.length; i++) {
    try { _dashboardSubscribers[i](next); } catch (_) { /* one bad listener is not the others' problem */ }
  }
  _dispatchScenarioChanged(next);
  return next;
}

/** Subscribe to dashboard-scenario writes. Returns the unsubscribe function. */
function subscribeDashboardScenario(fn) {
  if (typeof fn !== 'function') return function () {};
  _dashboardSubscribers.push(fn);
  return function () {
    var at = _dashboardSubscribers.indexOf(fn);
    if (at !== -1) _dashboardSubscribers.splice(at, 1);
  };
}

function _dispatchScenarioChanged(patch) {
  try {
    if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function' &&
        typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      document.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { scenario: patch || {} } }));
    }
  } catch (_) { /* no event support (test sandboxes) — subscribers already ran */ }
}

/**
 * The ONE dashboard scenario builder: base draft → profile stature → stored
 * patch → a party, normalised and ready for `calculateScenario`.
 *
 * The party rule is the part that cannot live in a surface. `partySize` counts
 * PEOPLE including the user; the selected crew fill those slots first, the rest
 * are synthetic companions at `companionWeight`. If the user selected more crew
 * than the party has room for, the CREW WIN and the party grows — a dog the user
 * ticked is never silently dropped to keep a number the pill showed.
 *
 * `resupplyDays` is attached to the returned object (NOT to `normalizeScenario`,
 * which drops fields it does not model) because that is how the engine learns
 * the trip's length. `calculateScenario` reads it from its raw input.
 *
 * @param {Object=} draft — the trip draft (any shape; only real-trip fields read)
 * @param {Object=} opts — `{ patch }` to build from an explicit patch (tests and
 *   callers that just wrote one); omitted, the stored patch is read
 * @returns {Object} a normalised scenario + `resupplyDays` (+ `participants`)
 */
function dashboardScenario(draft, opts) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  var patch = (opts && opts.patch && typeof opts.patch === 'object')
    ? _sanitizeDashboardPatch(opts.patch)
    : (readDashboardScenario() || {});
  var body = readProfileBody();

  var activityId = patch.activity || d.activity || DEFAULTS.activity;
  var scenario = normalizeScenario({
    // A constant: the hours slider is gone, and the trip's length is days.
    duration: DASHBOARD_ACTIVE_HOURS,
    activity: activityId,
    // Effort has no dial on this surface: it follows the activity through the
    // trip's ONE shared grade (`effortGrade`), exactly as a deployed draft does
    // in `tripDraftScenario`. A simulated run therefore plans as `veryHard`
    // instead of the neutral `moderate` the removed pill used to leave behind,
    // and a stale stored intensity is never consulted.
    intensity: _scenarioIntensityOf(effortGrade({ activity: activityId, customIntensity: d.customIntensity })),
    temperature: patch.temperature || d.temperature || DEFAULTS.temperature,
    userWeight: body.weight || toNumber(d.userWeight, DEFAULTS.userWeight),
    userHeight: body.height,
    userAge: body.age,
    userSex: body.sex,
    participants: []
  });

  var partySize = Math.round(_boundedNumber(patch.partySize, 1, DASHBOARD_PARTY_MAX, 1));
  var companionWeight = _boundedNumber(patch.companionWeight, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, DEFAULT_COMPANION_WEIGHT);
  var crewPatch = patch.crew || {};
  var roster = readCrewMembers();
  var participants = [];
  var onTripIds = {};
  roster.forEach(function (member) {
    var rec = crewPatch[member.id];
    if (!rec || !rec.selected) return;
    onTripIds[member.id] = true;
    participants.push(Object.assign({}, member, {
      selected: true,
      weight: rec.weight != null ? rec.weight : member.weight
    }));
  });
  // Synthetic companions for the PEOPLE the party states beyond the user and the
  // selected crew. Pets are not people: a ticked dog does not consume a slot.
  var crewPeople = participants.filter(function (m) { return m.type !== 'pet'; }).length;
  var people = Math.max(partySize, 1 + crewPeople);
  // …AND THE CREW'S OWN BODIES FILL THE SLOTS FIRST (user request 2026-12-07:
  // "the same with the water and food for the person, if the user has added the
  // kgs, height and sex"). A what-if for three people should price the people
  // the roster records — their kg, and the stature that refines their resting
  // rate — before falling back to a generic 68 kg companion. Selected crew are
  // already in; these are the remaining roster people, in roster order.
  var sparePeople = roster.filter(function (m) { return m.type !== 'pet' && !onTripIds[m.id]; });
  for (var i = 1 + crewPeople; i < people; i++) {
    var sparePerson = sparePeople.shift();
    if (sparePerson) {
      participants.push(Object.assign({}, sparePerson, { selected: true }));
      continue;
    }
    participants.push({
      id: 'companion-' + i,
      name: 'Companion ' + i,
      type: 'person',
      selected: true,
      weight: companionWeight
    });
  }
  // The party's animals: the scenario may add pets beyond the roster's crew
  // (the simulator's "1 person + 1 pet" case). A pet is not a person: it takes
  // no party slot, but it does drink and eat, which is what puts the pet rows on
  // the plan and gives them something to count.
  //
  // THE CREW'S OWN DOG IS THE REFERENCE (user request 2026-12-07: "if the user
  // has added a crew member dog, we can use that as reference"). A pet the
  // roster records arrives with its REAL weight and life stage, so a what-if
  // with a terrier is not priced as a 25 kg retriever. Only when the roster has
  // no animal left to plate does the simulator invent one at the default — and
  // a ticked crew pet already counts toward the requested total instead of
  // being repeated beside a synthetic twin.
  var petCount = Math.round(_boundedNumber(patch.petCount, 0, DASHBOARD_PET_MAX, 0));
  var selectedPets = participants.filter(function (m) { return m.type === 'pet'; }).length;
  var petsWanted = Math.max(petCount, selectedPets);
  var sparePets = roster.filter(function (m) { return m.type === 'pet' && !onTripIds[m.id]; });
  var syntheticPet = 1;
  var petsNow = participants.filter(function (m) { return m.type === 'pet'; }).length;
  while (petsNow < petsWanted) {
    var spare = sparePets.shift();
    if (spare) {
      participants.push(Object.assign({}, spare, { selected: true }));
    } else {
      participants.push({
        id: 'pet-' + syntheticPet,
        name: 'Pet ' + syntheticPet,
        type: 'pet',
        selected: true,
        weight: DEFAULT_PET_WEIGHT
      });
      syntheticPet++;
    }
    petsNow++;
  }
  scenario.participants = participants;
  // THE CARD'S DAY OCCUPIES ITS DRAFT'S WINDOW TOO. The dashboard prices a flat
  // eight active hours, which is the effort; a longer day out is REST on top of
  // it, at the resting rate — the same rule the trip path states (user report
  // 2026-11-23: an ~11 h day out planned as 0.5 L). A multi-day trip models its
  // nights in `_durationSplit`, so it states no window here.
  if (tripDayCount(d) < 2) {
    var statedWindowHrs = toNumber(d.durationHours, 0);
    if (statedWindowHrs > DASHBOARD_ACTIVE_HOURS) {
      scenario.windowHours = clamp(statedWindowHrs, DASHBOARD_ACTIVE_HOURS, 24);
    }
  }

  var statedDays = patch.resupplyDays;
  if (statedDays === undefined || statedDays === null) {
    // No stored length: the draft's own day count is the answer when it states
    // one, else a single day. Never the panel's old hardcoded 2.
    var draftDays = tripDayCount(d);
    statedDays = draftDays > 0 ? Math.min(DASHBOARD_DAYS_MAX, draftDays) : 1;
  }
  scenario.resupplyDays = Math.round(_boundedNumber(statedDays, 1, DASHBOARD_DAYS_MAX, 1));
  return scenario;
}

/**
 * The consumables split by species — the humans' share and the animals' share
 * of the same totals.
 *
 * ONE owner for this arithmetic, because the pack's AUTO rows depend on it:
 * `totalWater` and `foodKg` are the HUMAN + PET aggregate, so deriving the
 * human rows from them and then adding pet rows would carry the animals' share
 * twice. The food split is proportional — `foodKg` is one kcal total over one
 * density, so the parts divide by the same ratio and always add back up to it.
 *
 * An explicit `humanWater` / `humanFoodKg` on the result WINS over the
 * proportional split: that is how the pack's MANUAL steppers adjust the human
 * rows while the animals' rows stay computed.
 */
function splitConsumables(result) {
  result = result || {};
  var totalWater = toNumber(result.totalWater, 0);
  var totalFoodKg = toNumber(result.foodKg, 0);
  var humanWaterL = (typeof result.humanWater === 'number' && isFinite(result.humanWater))
    ? result.humanWater
    : totalWater;
  var totalKcal = toNumber(result.totalCalories, 0);
  var humanFoodKg;
  if (typeof result.humanFoodKg === 'number' && isFinite(result.humanFoodKg)) {
    humanFoodKg = result.humanFoodKg;
  } else if (totalKcal > 0 && typeof result.humanCalories === 'number' && isFinite(result.humanCalories)) {
    humanFoodKg = totalFoodKg * (result.humanCalories / totalKcal);
  } else {
    humanFoodKg = totalFoodKg;
  }
  // THE ANIMALS' SHARE IS STATED WHEN THE RESULT STATES IT (user report
  // 2026-11-23: "missing pet water"). It used to be inferred ALWAYS as
  // `totalWater − humanWater`, and both sides are rounded to 0.1 L upstream —
  // so a plan whose aggregates had lost the pets' litres (a stepped Water
  // Carry, a total rounded to one decimal, a snapshot that published only the
  // total) derived NO Pet Water row while its Pet Food survived, because food
  // splits at 0.01 kg. The engine carries `petWater` explicitly; honour it.
  var statedPetWaterL = (typeof result.petWater === 'number' && isFinite(result.petWater)
    && result.petWater >= 0) ? result.petWater : null;
  // THE ANIMALS' OWN SHARES ARE A STATEMENT TOO (user report 2026-11-23, again:
  // "still not showing the pet water separated row"). A plan can state Pet Food
  // and no Pet Water when its AGGREGATE lost the animals' litres — a total
  // rounded to one decimal, a human figure stepped up to the whole carry, a
  // snapshot that published only the totals — and the aggregates are all this
  // split had to work from. The engine result also carries `pets: [{ weight,
  // waterL }]`: the per-animal figures it priced, at 0.01 L, and they survive
  // that rounding. Reading them is not a second model — it is the same answer at
  // the precision the animals were priced at, and it can only speak when the
  // result actually carries animals.
  if (!(statedPetWaterL > 0) && Array.isArray(result.pets)) {
    var petsStatedL = 0;
    for (var pi = 0; pi < result.pets.length; pi++) {
      var petMember = result.pets[pi];
      var petMemberL = Number(petMember && petMember.waterL);
      if (isFinite(petMemberL) && petMemberL > 0) petsStatedL += petMemberL;
    }
    if (petsStatedL > 0) statedPetWaterL = Math.round(petsStatedL * 100) / 100;
  }
  humanWaterL = clamp(humanWaterL, 0, Math.max(0, totalWater));
  // THE ANIMALS' FOOD SURVIVES A HUMAN FIGURE THAT COVERS THE BAG (user report
  // 2026-12-13: the on-trail dialog listed no Pet Food row while the plan fed a
  // pet). The split below is `foodKg − humanFoodKg`, so a human figure that
  // reached the whole bag (a stepped human mass, a snapshot that published only
  // the people's picks) left the pet at ZERO and the row vanished — while the
  // pet's kcal still produced a "Feed your pet" advice row. The pets' own priced
  // energy states their share, at the same `kcal → kg` rate the bag was priced
  // at, and it is the FLOOR: a remainder larger than it still wins, and the
  // people keep the rest of the same bag (the two parts never sum past it).
  var statedPetFoodKg = 0;
  try {
    if (typeof result.petFoodKg === 'number' && isFinite(result.petFoodKg) && result.petFoodKg > 0) {
      statedPetFoodKg = result.petFoodKg;
    } else if (Array.isArray(result.pets) && totalFoodKg > 0 && totalKcal > 0) {
      var petsKcalStated = 0;
      for (var pfi = 0; pfi < result.pets.length; pfi++) {
        var petFoodMember = result.pets[pfi];
        var petKcal = Number(petFoodMember && petFoodMember.calories);
        if (isFinite(petKcal) && petKcal > 0) petsKcalStated += petKcal;
      }
      if (petsKcalStated > 0) statedPetFoodKg = totalFoodKg * (petsKcalStated / totalKcal);
    }
  } catch (_) { statedPetFoodKg = 0; }
  var petFoodKgStated = Math.round(Math.max(0, Math.max(0, totalFoodKg) - humanFoodKg, statedPetFoodKg) * 100) / 100;
  humanFoodKg = clamp(humanFoodKg, 0, Math.max(0, totalFoodKg - petFoodKgStated));
  return {
    humanWaterL: Math.round(humanWaterL * 10) / 10,
    // 0.01 L granularity: tens of millilitres are a real amount on a short
    // outing, and rounding them to 0.1 L is how the row disappeared.
    //
    // THE REMAINDER STILL WINS when it is larger: an explicit human figure (the
    // pack's steppers) leaves the animals the rest of the SAME total, so the
    // parts cannot sum past the plan. The stated figure is the floor — a share
    // the totals lost is not rounded out of existence.
    petWaterL: Math.round((statedPetWaterL != null
      ? Math.max(statedPetWaterL, Math.max(0, Math.max(0, totalWater) - humanWaterL))
      : Math.max(0, Math.max(0, totalWater) - humanWaterL)) * 100) / 100,
    humanFoodKg: Math.round(humanFoodKg * 100) / 100,
    petFoodKg: petFoodKgStated
  };
}

// ── THE PLAN FREEZES WHEN THE TRIP STARTS ──────────────────────────────────
//
// The water and food a trip recommends are the ones it STARTED with (user
// request 2026-11-21: "when the trip starts, we need to freeze the water and
// food recommendations … the user can add/log or remove water and food but the
// system should recommend the same as when the trip starts the first time").
// The scenario is derived from the draft, and the draft moves while a trip is
// live (weather, crew, an edit), so the planner and the gear checklist drifted
// apart mid-trip — one trip stating 1.0 L in the card and 0.7 L in the pack.
//
// The snapshot is anchored to `mission_deployed_at`, the stamp START TRIP
// writes, so a NEW trip's stamp stops matching the stored one and the stale
// snapshot is ignored without needing a teardown hook.
var FROZEN_PLAN_KEY = 'td_hnp_frozen_plan';
// The snapshot's SHAPE version. v1 stored only the four pack amounts (the rows
// it was derived from), so a v1 plan has no calorie figure and can state 0.3 L
// beside the card's 1.1 L — v2 stores the WHOLE plan with stepped amounts on
// top. `frozenTripResult` ignores a snapshot that is not the current version,
// so an affected trip re-freezes a complete plan on its next paint instead of
// quoting the incomplete one forever (user report 2026-11-22: "0.4 L … — Total
// kcal" beside the card's 1.1 L).
//
// v2 SNAPSHOTS ARE NOT TRUSTWORTHY, and the version is what unsays them (user
// report 2026-11-22, after an app restart: the checklist "shows those dashboard
// simulator data" — Pet Water 41.4L, Water Carry 70.9L, Electrolyte Tabs x142,
// the four people and two pets of a dialled what-if). A build that predates the
// sandbox gates froze the DASHBOARD's simulation as a trip's recommendation, and
// a snapshot OUTLIVES the build that wrote it: the gate stops a new sandbox
// freeze and cannot invalidate a stored one, so the app restarted and the trip
// quoted the simulator again. Moving the shape version discards every v2
// snapshot, and the trip re-derives its own plan from the trip draft on the next
// paint — the figures in the bag are the ones the trip itself asks for.
// v3 SNAPSHOTS DID NOT STATE THE ANIMALS' WATER, and the version is what
// unsays them (user report 2026-11-23: "missing pet water" — a trip whose
// snapshot carried `humanWater` and the aggregate but no `petWater` could only
// infer the pets' share from two figures rounded to 0.1 L, so Pet Food drew and
// Pet Water did not). Moving the shape version discards those snapshots and the
// trip re-derives a complete plan, animals included, on the next paint.
// Version 5: a snapshot that lost the animals' water (Pet Food drawn, Pet Water
// missing) cannot state the animals' shares at all — it only has the totals — so
// those snapshots are discarded and re-derived from the trip. Same remedy, same
// reason as 3 -> 4; the stated per-animal figures that make the loss visible are
// what `splitConsumables` reads now.
// Version 6: a v5 snapshot could be recorded by a caller that never stated the
// meals' water (`opts.cookWaterL`), so it carries `cookWaterL: 0` and the
// "Cooking & soaking water" line under Water Carry vanishes as soon as the trip
// freezes — and `tripPlanResult` returns a frozen plan as is, so no later caller
// can put the figure back (user report 2026-12-11: "water for cooking
// disappeared after I packed"). `tripPlanResult` no longer records a plan whose
// cook figure was never stated; this version discards the snapshots taken while
// it did, and each trip re-derives a complete plan — meals' water included — on
// its next paint.
// Version 7: a v6 snapshot's resupply legs were priced from the DRINKING figure
// alone, so a cook-and-soak trip's cooking water was never restocked — the block
// said "gather 1.9 L" while the tile and the pack's band said 0.1 L for the same
// trip (user report 2026-12-14). The legs are measured against the whole bag
// now, and this version discards the snapshots priced the old way so each trip
// re-derives legs that state what it really has to pick up.
var FROZEN_PLAN_VERSION = 7;

function deployedStamp(store) {
  try {
    var st = store || (typeof window !== 'undefined' ? window.localStorage : null);
    if (!st) return null;
    var raw = st.getItem('mission_deployed_at');
    if (raw == null || raw === '') return null;
    var s = String(raw).trim();
    var n = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
    return (isFinite(n) && n > 0) ? n : null;
  } catch (_) { return null; }
}

/**
 * Is a TRIP running — a trip started, whatever screen is showing?
 *
 * This is the question the SANDBOX must ask before it answers (see
 * `sandboxScenario`). It is NOT "which screen is up": the dashboard card and the
 * planner still render over a running trip, and the figures they state are the
 * trip's (`tripPlanResult`), not a simulation's.
 *
 * Three sources, in the order that needs the least trust: the deploy stamp the
 * trip itself wrote, then the shell's mode, then the same stamp read straight
 * from storage.
 */
function tripRunning(store) {
  try { if (deployedStamp(store)) return true; } catch (_) { /* ask the surface */ }
  // THE TRIP'S OWN CONFIRM STATE ANSWERS TOO — and it has to, because the local
  // deploy stamp is written by the Active Trip's MOUNT, which can land after the
  // gear pack has already derived its rows. The pack then asked "is a trip
  // running?" of a key nobody had written yet, was told no, and priced the WHOLE
  // ROSTER into a resumed trip: 7.8 L of water in a checklist whose card read
  // 0.4 L (user report 2026-11-29 — still after the crew resolver landed: "we
  // still got the issue with the resuming a trip … adding crazy water amounts
  // instead of respecting the previously shown and confirmed pack"). The confirm
  // state and the mission lock are the two markers the Active Trip itself trusts
  // to call a trip active (see its stamp-healing `isActiveTrip`), so they answer
  // the same question here with the same evidence.
  try {
    var w0 = (typeof window !== 'undefined') ? window : null;
    var cs = (w0 && w0.tdTripConfirmState) || null;
    if (cs && typeof cs === 'object') {
      if (cs.tripState === 'active') return true;
      if (cs.startedAt != null && String(cs.startedAt).trim() !== '') return true;
      if (cs.mission_deployed_at != null && String(cs.mission_deployed_at).trim() !== '') return true;
    }
    if (w0 && w0.localStorage && w0.localStorage.getItem('is_mission_locked') === 'true') return true;
  } catch (_) { /* no confirm state → the surface answers below */ }
  try {
    var w = (typeof window !== 'undefined') ? window : null;
    // A SHELL THAT STILL SAYS 'dashboard' DOES NOT UN-START THE TRIP (user
    // report 2026-11-30: a freshly created trip's checklist was "pre filled
    // with dashboard hydration and nutrition mock meals and water values", and
    // opening the planner — which writes the shell's mode — "fixed" it). The
    // live mode is written by the mount that paints the trip, so the trip's
    // first paint could read 'dashboard' while the deploy stamp and the
    // persisted mode already said otherwise; this branch then answered "no
    // trip" and priced the ROSTER's water into a bag that was already packed.
    // The durable evidence below outlives that gap, so the mode only SHORTENS
    // the answer when it says a trip is running — it never overrules the stamp.
    if (w && w.globalShellMode && w.globalShellMode.currentMode === 'deployed') return true;
    var st = store || (w && w.localStorage) || null;
    if (st) {
      var raw = st.getItem('mission_deployed_at');
      if (raw != null && String(raw).trim() !== '') return true;
      return st.getItem('td_shell_mode') === 'deployed';
    }
  } catch (_) { /* unknown → not a trip */ }
  return false;
}

/** The plan this trip started with, or null while it has not started. */
/**
 * THE TRIP'S CONDITIONS — one derivation, read by every surface that states
 * them (user instruction 2026-12-05: "1 composer … 1 source of trip").
 *
 * Two readers of the same draft had drifted apart: the Active Trip's conditions
 * card read top-level fields (so a trip whose kilometres live on its route read
 * "Distance: Not set"), while the engine resolved a route and an effort grade
 * (and priced 22.3 km). They were not wrong about different things — they were
 * answering the same question twice. This is the answer they both read now:
 * the facts a plan is priced from, derived through the ENGINE's own resolvers
 * (`tripDraftScenario`, `tripDayCount`, `draftRoutePricing`, `tdTripEndDate`),
 * never a second copy of the rules.
 *
 * It states facts only. It does not price anything and holds no cached state,
 * so a surface can call it on every paint.
 *
 * @returns {{activity:string, intensity:string, temperature:string, days:number,
 *   windowHours:number, startAt:number|null, endAt:number|null,
 *   distanceKm:number, ascentM:number, altitudeM:number, people:number,
 *   pets:number}}
 */
function tripConditions(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  var scen = null;
  // The SAME temperature preference the plan priced with (`tripPlanResult`), or
  // this dialog would describe a different trip than the one it just priced.
  try { scen = tripDraftScenario(d, { weatherPrimary: true }); } catch (_) { scen = null; }
  var startMs = _dateTimeMs(d.startDate, d.startTime);
  var endMs = 0;
  try {
    if (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function') {
      var canon = window.tdTripEndDate(d);
      if (canon && typeof canon.getTime === 'function') endMs = canon.getTime();
    }
  } catch (_) { endMs = 0; }
  if (!(endMs > 0)) endMs = _dateTimeMs(d.endDate, d.endTime);
  var km = 0;
  try {
    var priced = draftRoutePricing(d);
    if (priced && priced.km > 0) km = priced.km;
  } catch (_) { km = 0; }
  if (!(km > 0)) km = toNumber(d.distance, 0);
  var days = 0;
  try { days = tripDayCount(d); } catch (_) { days = Math.round(toNumber(d.durationDays, 0)); }
  var participants = (scen && Array.isArray(scen.participants)) ? scen.participants : [];
  var pets = (scen && Array.isArray(scen.pets)) ? scen.pets : [];
  return {
    activity: String((scen && scen.activity) || d.activity || ''),
    intensity: String((scen && scen.intensity) || ''),
    temperature: String((scen && scen.temperature) || ''),
    days: days,
    windowHours: (endMs > startMs) ? Math.round(((endMs - startMs) / 3600000) * 10) / 10 : 0,
    startAt: startMs > 0 ? startMs : null,
    endAt: (endMs > startMs) ? endMs : null,
    distanceKm: Math.round(km * 10) / 10,
    ascentM: Math.round(toNumber(d.ascent, 0)),
    altitudeM: Math.round(toNumber((scen && scen.altitudeM) || 0, 0)),
    people: participants.length,
    pets: pets.length
  };
}

/**
 * THE SHAPE A PLAN WAS PRICED FOR — the three inputs that move every figure
 * (activity · day count · distance).
 *
 * `tripDraftScenario` prices a plan from the trip's ACTIVITY (which picks the
 * rate profile), its DAY COUNT (the multiplier behind every per-day number) and
 * its DISTANCE (the calorie model's per-kilometre branch). Nothing else in the
 * draft can move a figure by more than a rounding, so these three are what a
 * snapshot has to be able to prove it was taken for.
 *
 * Read through the engine's own resolvers — `tripDraftScenario`,
 * `tripDayCount` and `draftRoutePricing` — never the raw fields: the route may
 * be the thing that states the kilometres, and the effort grade may be the thing
 * that names the activity.
 */
function _tripShape(draft) {
  var d = (draft && typeof draft === 'object') ? draft : null;
  if (!d) return null;
  var activity = '';
  try {
    var scen = tripDraftScenario(d);
    activity = String((scen && scen.activity) || '');
  } catch (_) { activity = ''; }
  if (!activity) activity = String(d.activity || '').toLowerCase();
  var days = 0;
  try { days = Math.round(tripDayCount(d)); } catch (_) { days = Math.round(toNumber(d.durationDays, 0)); }
  var km = 0;
  try {
    var priced = draftRoutePricing(d);
    if (priced && priced.km > 0) km = priced.km;
  } catch (_) { km = 0; }
  if (!(km > 0)) km = toNumber(d.distance, 0);
  return { activity: activity, days: days, km: Math.round(km * 10) / 10 };
}

function frozenTripResult(store) {
  try {
    var stamp = deployedStamp(store);
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return null;
    var raw = st.getItem(FROZEN_PLAN_KEY);
    var data = _parseCachedDoc(_frozenDocCache, st, raw);
    if (!data || !data.result) return null;
    if (!stamp) {
      // THE SNAPSHOT REMEMBERS THE STAMP IT WAS TAKEN UNDER, so a restart that
      // lost the local stamp can still read the plan the trip STARTED with
      // instead of re-deriving one from whatever the app can see now (user
      // report 2026-11-29: a resumed trip's checklist said 7.8 L of water beside
      // a card stating 0.4 L — "instead of respecting the previously shown and
      // confirmed pack"). Trusted only while the app still says a trip is
      // running: a snapshot outlives the trip that wrote it, and a fresh draft
      // must not inherit the previous trip's plan.
      if (!tripRunning(st)) return null;
      stamp = Number(data.deployStamp);
      if (!isFinite(stamp) || stamp <= 0) return null;
    }
    if (Number(data.deployStamp) !== stamp || !data.result) return null;
    if (Number(data.v) !== FROZEN_PLAN_VERSION) return null;
    // A SNAPSHOT TAKEN FOR ANOTHER TRIP IS NOT THIS TRIP'S PLAN.
    if (!_snapshotBelongsToThisTrip(data, store)) return null;
    // A SNAPSHOT THAT LOST THE ANIMALS IS NOT THIS TRIP'S PLAN. Version 5 retired
    // the snapshots that kept the totals only; this is the same loss one
    // generation later — the snapshot records the animals' food and not their
    // water, so every surface that quotes it draws Pet Food and no Pet Water
    // (the shape of the 2026-12-03 report: the plan band lost its Pet Water row
    // when a repaint switched it onto the stored plan). Refused here rather than
    // repaired, because the trip can answer for itself: `tripPlanResult`
    // re-derives from the trip and records a complete plan on the same paint.
    if (_planLostItsAnimals(data.result)) return null;
    // A SNAPSHOT PRICED FOR A SHORTER TRIP IS NOT THIS TRIP'S PLAN (see
    // `_snapshotPricesTheWholeWindow`). Refused rather than repaired, for the
    // same reason as the animals above: the trip can answer for itself, and the
    // next read records a plan for the whole window — so the pack, the planner
    // and the dialer all go back to stating one set of figures.
    if (!_snapshotPricesTheWindowItWasTakenFor(data, store)) return null;
    return data.result;
  } catch (_) { return null; }
}

/**
 * Forget the plan a trip started with — the SNAPSHOT ITSELF, and nothing else.
 *
 * The one call for a trip that is being discarded (user report 2026-12-05: "we
 * do need to discard!!! anything related to a previous trip"). A snapshot is
 * trusted whenever the shell still reports a trip running, so one left behind
 * answers the NEXT trip with the PREVIOUS one's figures. The owner removes it;
 * no surface names the key outside this module.
 *
 * @returns {boolean} whether a snapshot was there to remove
 */
function resetTripPlan(store) {
  try {
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return false;
    var had = st.getItem(FROZEN_PLAN_KEY);
    st.removeItem(FROZEN_PLAN_KEY);
    return !!(had && had !== 'null');
  } catch (_) { return false; }
}

/**
 * Record the plan a just-started trip recommends. Idempotent: this trip's
 * first snapshot wins, so a late repaint cannot move the recommendation.
 */
function freezeTripResult(result, store) {
  try {
    if (!result || typeof result !== 'object') return false;
    // A SIMULATION IS NEVER A TRIP'S PLAN (user instruction 2026-11-22).
    // `sandboxPlanResult` marks what the dashboard dialled, so even a caller
    // that later forgets the surface gate cannot record one as this trip's
    // recommendation — the snapshot every trip surface quotes.
    if (result._sandbox === true) return false;
    // …AND A PLAN THAT HAS LOST ITS ANIMALS IS NOT RECORDED (`frozenTripResult`
    // refuses such a snapshot on read for the same reason). A row-built
    // recommendation can keep the animals' food and lose their water, and
    // recording it would leave the trip quoting the loss — and re-freezing it —
    // on every paint. Refused here, the engine answers instead.
    if (_planLostItsAnimals(result)) return false;
    var stamp = deployedStamp(store);
    if (!stamp) return false;
    if (frozenTripResult(store)) return false;
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return false;
    // THE WINDOW IT WAS PRICED FOR, recorded beside the plan (see
    // `_snapshotPricesTheWindowItWasTakenFor`): `result.tripDays` is the
    // multiplier behind every figure in here, so a later read can tell a plan
    // that outlived a corrected engine from one the trip has simply outgrown.
    var draftAtFreeze = _draftForPlanLength(store);
    var windowDays = 0;
    try { windowDays = tripDayCount(draftAtFreeze); } catch (_) { windowDays = 0; }
    // …and the SHAPE it priced, so a later read can tell "the recommendation has
    // not moved" from "the trip has become a different trip" (see
    // `frozenTripResult`).
    var shape = _tripShape(draftAtFreeze);
    st.setItem(FROZEN_PLAN_KEY, JSON.stringify({
      v: FROZEN_PLAN_VERSION, deployStamp: stamp, at: Date.now(),
      // WHICH TRIP THIS WAS TAKEN FOR (see `_snapshotBelongsToThisTrip`).
      tripId: _tripCreationTime(draftAtFreeze) || '',
      windowDays: windowDays, shape: shape || null, result: result
    }));
    return true;
  } catch (_) { return false; }
}

// ── The user's STEPPED amounts are part of the plan answer ─────────────────
//
// The planner lets the user step Water Carry / Electrolyte Tabs / the pets'
// amounts before (and after) a trip starts, and records those figures in
// `td_hnp_plan_adjust`, keyed by the trip bucket the meal picks use. That key was
// read by ONE surface — the hydration card — and by the pack only through the
// planner panel's in-memory bridge, which exists while the panel is open. So with
// the planner closed the pack fell back to the engine's requirement while the
// card stated the stepped amount: one trip, "Water Carry 4.4L" in the gear
// checklist and "1,1 L" on the card beside it (user report 2026-11-22).
//
// The step IS a plan figure, so it belongs in the plan answer: `tripPlanResult`
// applies it, and every surface that asks the plan states the same amount with
// the planner open or closed. The key still has ONE writer (the planner's
// stepper); this module is a reader, and the resolution of the bucket is the
// same `MealLibrary` chain the card already used.
var PLAN_ADJUST_KEY = 'td_hnp_plan_adjust';

/**
 * The bucket a SANDBOX's stepped amounts live in (user instruction 2026-11-22:
 * "save this in a sandbox and never associated with a trip").
 *
 * A stepped amount was filed under the same bucket as the picks, so a figure
 * dialled with no trip (or on the dashboard) sat under the key `tripPlanResult`
 * reads before a trip's dates exist — which is how 70.9 L of simulator water
 * became the starting plan of a real trip. This bucket is not a trip bucket: a
 * trip's read never returns it, and only `sandboxPlanResult` asks for it.
 *
 * Keep in step with `_SANDBOX_ADJUST_KEY` in the HNP panel.
 */
var SANDBOX_ADJUST_BUCKET = 'sandbox:current';

// ── A SINGLE TRIP'S CARRY HAS A CEILING ──────────────────────────────────
//
// The dashboard simulator asks what-if questions (four people, two pets, seven
// days) and answers in ITS units — 70.9 L of water, 41.4 L for the animals, 142
// tabs. Those figures have leaked into a trip twice already: once as a frozen
// snapshot (unsaid by the shape version) and once as a MR. These are not
// recommendation targets, they are CARRY envelopes: no pack holds more, so a
// figure above one cannot be a trip's plan whatever path produced it. Enforced
// at the two exits a trip reads — a stepped amount (`readPlanAdjust`) and the
// pack row builder (`deriveHydrationRows`) — so the guarantee does not depend on
// every upstream writer being correct.
var CARRY_ENVELOPE = { water: 12, tabs: 30, petWater: 8, petFood: 5 };

/** Say, once, which figure was refused — and that it is a simulation's. */
function _logRejectedPlanFigure(what, value) {
  try {
    var lg = (typeof globalThis !== 'undefined') ? globalThis._Logger : null;
    if (lg && typeof lg.warn === 'function') {
      lg.warn('[hydration] refused ' + what + ' = ' + value
        + ' — no single trip carries that; the dashboard simulation is not a trip plan');
    }
  } catch (_) { /* logging is never worth a failed plan */ }
}

function _adjustDraft(draft) {
  if (draft && typeof draft === 'object') return draft;
  try {
    var st = (typeof window !== 'undefined') ? window.localStorage : null;
    var raw = st ? st.getItem('td_shell_designer_draft') : null;
    var parsed = raw ? JSON.parse(raw) : null;
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (_) { return {}; }
}

/**
 * The creation time that distinguishes one created trip from another, or ''.
 *
 * Read through the create-trip gate when it is published (one identity rule for
 * every plugin, `src/stores/tripGate.mjs`), with the same rule inline for a
 * sandbox that has no gate. `startDate` is deliberately not the identity: it
 * moves when a trip is rescheduled, and `savedAt` moves on every write.
 */
function _tripCreationTime(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  try {
    var G = (typeof window !== 'undefined') ? window.TripGate : null;
    if (G && typeof G.tripStampOf === 'function' && typeof G.creationTimeOf === 'function') {
      var viaGate = G.creationTimeOf(G.tripStampOf(d));
      if (viaGate) return String(viaGate);
    }
  } catch (_) { /* the gate threw → the field itself decides */ }
  var raw = String(d.createdAt || '');
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(raw) ? raw : '';
}

/**
 * The bucket the stepped amounts are stored under ('' when unresolvable).
 *
 * A STEPPED AMOUNT BELONGS TO ONE TRIP, and the bucket rule alone cannot say
 * which one: `fp:origin|destination|startDate` is the same string for the next
 * trip down the same route on the same day, and `id:<tripId>` is reused by a
 * duplicated trip. So a CREATED trip's bucket carries its creation time
 * (`…::c2026-08-01T10:00:00.000Z`): two trips can no longer share the Water
 * Carry one of them stepped.
 *
 * Only a created trip is scoped — the simulator's buckets (`sim:current`,
 * `sandbox:current`) and a draft the user has not created keep the bare key
 * they have always used, because neither is a trip and neither has an identity
 * to scope by.
 *
 * A stepped amount written before this existed lives under the bare key and is
 * no longer read: the trip it belonged to is not addressable any more, and the
 * alternative (falling back to the bare bucket) is exactly the leak this ends.
 * The figure a trip starts from is the plan's own, which is also what the next
 * trip should start from.
 */
function planAdjustKey(draft) {
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    var d = _adjustDraft(draft);
    var base = '';
    if (M && typeof M.surfaceTripKey === 'function') {
      base = String(M.surfaceTripKey(d) || '');
    }
    if (!base && M && typeof M.mealTripKey === 'function') {
      base = String(M.mealTripKey(d) || '');
    }
    if (!base) return '';
    var isTrip = false;
    try { isTrip = !!(M && typeof M.hasSurfaceTrip === 'function' && M.hasSurfaceTrip(d)); }
    catch (_) { isTrip = false; }
    if (!isTrip) return base;
    var created = _tripCreationTime(d);
    return created ? (base + '::c' + created) : base;
  } catch (_) { /* no store seam — no stepped amounts */ }
  return '';
}

/**
 * This trip's stepped amounts, in the stepper's own units, or nulls.
 *
 * Only the four adjustable numbers are ever read; a malformed or foreign
 * bucket answers nulls, so a bad key can never invent a plan figure.
 */
function readPlanAdjust(draft, store, bucket) {
  var out = { water: null, tabs: null, petWater: null, petFood: null };
  try {
    var explicit = (typeof bucket === 'string' && bucket) ? bucket : '';
    var key = explicit || planAdjustKey(draft);
    if (!key) return out;
    // A TRIP NEVER READS THE SANDBOX. `planAdjustKey` resolves through the store's
    // surface rule, so a no-trip bucket can be the key a not-yet-dated trip is
    // read with; refusing the sandbox here makes the separation a property of the
    // reader, not of every caller remembering to pass the right key.
    if (!explicit && key === SANDBOX_ADJUST_BUCKET) return out;
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    var raw = st ? String(st.getItem(PLAN_ADJUST_KEY) || '') : '';
    var all = raw ? _parseCachedDoc(_planAdjustDocCache, st, raw) : null;
    var mine = (all && typeof all === 'object' && !Array.isArray(all)) ? all[key] : null;
    if (!mine || typeof mine !== 'object') return out;
    var names = ['water', 'tabs', 'petWater', 'petFood'];
    for (var i = 0; i < names.length; i++) {
      var n = Number(mine[names[i]]);
      if (!(isFinite(n) && n > 0)) continue;
      // A stepped figure beyond a single trip's carry envelope is a leftover
      // from a simulation's controls, not a step this trip can take: the plan's
      // own figure stands and the refusal is sayable (2026-11-22).
      if (n > CARRY_ENVELOPE[names[i]]) { _logRejectedPlanFigure(names[i], n); continue; }
      out[names[i]] = n;
    }
  } catch (_) { /* malformed storage — the plan's own figures stand */ }
  return out;
}

/**
 * Forget the stepped amounts entirely — the plan's own figures stand again.
 *
 * A step is a decision about ONE trip, but the bucket it lives in is the same
 * name for the next trip, so a new trip has to start from the engine's figures
 * (user instruction 2026-11-22: "everything saved during an active trip should
 * have its own sandbox and should be associated to that trip"). The CREATE TRIP
 * path calls this through the sanctioned bridge rather than naming the key
 * itself — the key has ONE owner (`readPlanAdjust`), and the reader gate exists
 * because a second copy of it is how the card and the pack drifted apart.
 *
 * Returns true when something was removed.
 */
function resetPlanAdjust(store) {
  try {
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return false;
    var had = st.getItem(PLAN_ADJUST_KEY);
    st.removeItem(PLAN_ADJUST_KEY);
    return !!(had && had !== '{}');
  } catch (_) { return false; }
}

/**
 * A TRIP THAT GAINED AN ID ADOPTS ITS STEPPED AMOUNTS.
 *
 * Before trips carried an id, a bucket was named by the fingerprint
 * (`fp:origin|destination|startDate::c…`). The first edit after that change
 * mints the id, so the same trip is now addressed as `id:<uuid>::c…` and its
 * stepped Water Carry would be left in the bucket nothing reads — the trip would
 * open at the engine's figure and the user's step would look lost (the same
 * migration the meal store makes; user request 2026-12-05: "migrate legacy
 * buckets"). The fingerprint source and the id target ARE the migration: an id
 * has no place inside it, so this cannot be confused with a different trip.
 *
 * A move, not a copy: the old bucket is deleted once the new one holds the step.
 *
 * @returns {boolean} whether anything moved
 */
function carryPlanAdjustIdentity(prevDraft, nextDraft, store) {
  try {
    var from = planAdjustKey(prevDraft);
    var to = planAdjustKey(nextDraft);
    if (!from || !to || from === to) return false;
    if (!/^fp:/.test(from) || !/^id:/.test(to)) return false;
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return false;
    var raw = st.getItem(PLAN_ADJUST_KEY);
    var all = raw ? JSON.parse(raw) : null;
    if (!all || typeof all !== 'object' || Array.isArray(all)) return false;
    if (!all[from] || typeof all[from] !== 'object' || all[to]) return false;
    all[to] = all[from];
    delete all[from];
    st.setItem(PLAN_ADJUST_KEY, JSON.stringify(all));
    return true;
  } catch (_) { return false; }
}

/**
 * Drop the stepped amounts still filed under a FINGERPRINT bucket.
 *
 * Those buckets are the ones that could be shared by two trips started from the
 * same place on the same day, so once the trip being created has an identity of
 * its own nothing can legitimately read them: they are the leftovers of trips
 * that will never be edited (and so never migrate, see
 * `carryPlanAdjustIdentity`). The CURRENT trip's bucket is always kept, whatever
 * shape it has, and the simulator's own buckets are not fingerprints and are
 * never touched.
 *
 * Refuses unless the draft is a CREATED trip: a scratch draft has no identity to
 * judge any other bucket against.
 *
 * @returns {number} how many buckets were removed
 */
function pruneLegacyPlanAdjust(draft, store) {
  try {
    var d = (draft && typeof draft === 'object') ? draft : null;
    if (!d || d.created !== true) return 0;
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return 0;
    var keep = planAdjustKey(d);
    var ownPlace = String(d.origin || '') + '|' + String(d.destination || '');
    var raw = st.getItem(PLAN_ADJUST_KEY);
    var all = raw ? JSON.parse(raw) : null;
    if (!all || typeof all !== 'object' || Array.isArray(all)) return 0;
    // This trip's own stepped amounts live under the id bucket now: only then is
    // the fingerprint of the SAME place a leftover rather than the trip's work.
    var idOwns = !!all[keep];
    var keys = Object.keys(all);
    var removed = 0;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!/^fp:/.test(k) || k === keep) continue;
      var base = String(k).split('::c')[0].replace(/^fp:/, '');
      if (base.split('|').slice(0, 2).join('|') === ownPlace && !idOwns) continue;
      delete all[k];
      removed += 1;
    }
    if (!removed) return 0;
    if (!Object.keys(all).length) st.removeItem(PLAN_ADJUST_KEY);
    else st.setItem(PLAN_ADJUST_KEY, JSON.stringify(all));
    return removed;
  } catch (_) { return 0; }
}

/**
 * The animals' share of a plan's water, in litres.
 *
 * ONE rule, because the short one deleted an animal twice: an explicit
 * `petWater`, else the per-animal figures the engine actually priced
 * (`pets[].waterL`, kept at 0.01 L), else the remainder `totalWater − human`.
 *
 * The remainder alone is what lost the row: both sides of the subtraction are
 * rounded to 0.1 L, and a plan whose human figure is the whole carry (a stepped
 * Water Carry, a total the animals do not appear in) leaves exactly zero — so a
 * surface that re-stated the plan drew Pet Food and no Pet Water (user report
 * 2026-11-23, and again 2026-12-03 with packing: "when I pack something … some
 * of the elements of the list disappeared"). `splitConsumables` already reads
 * the stated shares; this is the same rule for the two writers that RE-STATE a
 * plan (`applyPlanAdjust` here, the planner's freeze), so a re-statement can
 * never delete an animal the plan records.
 */
function petsWaterShare(result, humanWaterL) {
  result = result || {};
  var total = toNumber(result.totalWater, 0);
  var human = (typeof humanWaterL === 'number' && isFinite(humanWaterL))
    ? humanWaterL
    : toNumber(result.humanWater, total);
  var share = 0;
  var stated = Number(result.petWater);
  if (isFinite(stated) && stated > 0) {
    share = stated;
  } else if (Array.isArray(result.pets)) {
    var sum = 0;
    for (var i = 0; i < result.pets.length; i++) {
      var l = Number(result.pets[i] && result.pets[i].waterL);
      if (isFinite(l) && l > 0) sum += l;
    }
    if (sum > 0) share = sum;
  }
  return Math.round(Math.max(share, Math.max(0, total - human)) * 100) / 100;
}

/**
 * Did this plan record animals' FOOD and lose their WATER?
 *
 * The one loss a snapshot can still carry into a trip: Pet Food drawn at 0.01 kg
 * and no Pet Water row, because food splits finely enough to survive what the
 * water split rounds away. A plan with no animals states no animal food, so a
 * solo trip never reads as a loss. Refusing it is what lets `tripPlanResult`
 * re-derive the trip's plan and record a complete one on the same paint.
 */
function _planLostItsAnimals(result) {
  try {
    if (!result || typeof result !== 'object') return false;
    var petWater = Number(result.petWater);
    if (isFinite(petWater) && petWater > 0) return false;
    if (Array.isArray(result.pets)) {
      for (var i = 0; i < result.pets.length; i++) {
        var l = Number(result.pets[i] && result.pets[i].waterL);
        if (isFinite(l) && l > 0) return true;
      }
    }
    // The REMAINDER can state them too (`totalWater − humanWater`), which is how
    // a snapshot that published only the two totals still carries its animals.
    // Only a plan where that subtraction is ALSO empty has lost them.
    var totalW = toNumber(result.totalWater, 0);
    var humanW = (typeof result.humanWater === 'number' && isFinite(result.humanWater))
      ? result.humanWater
      : totalW;
    if ((totalW - humanW) > 0.0005) return false;
    // No per-animal figures and no remainder: the animals' FOOD is the remaining
    // evidence of them. Only a plan that states BOTH sides of the food split can
    // be judged — a solo snapshot carries no `humanFoodKg`, and absence is not a
    // loss.
    var humanFood = Number(result.humanFoodKg);
    var foodKg = Number(result.foodKg);
    if (isFinite(humanFood) && isFinite(foodKg) && (foodKg - humanFood) > 0.0005) return true;
    return false;
  } catch (_) { return false; }
}

/**
 * The draft a snapshot's LENGTH claim is judged against — the trip's own dates.
 *
 * `readTripDraftScenario` prices from `td_shell_designer_draft`, while other
 * surfaces resolve the live key through `tdDraftKey()`. A length is only ever
 * compared to something the trip stated, so both keys are tried and the first
 * that parses answers; no draft at all judges nothing.
 */
function _draftForPlanLength(store) {
  try {
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return null;
    // A RESUMED TRIP IS MEASURED BY ITS OWN DRAFT OR BY NOTHING (user report
    // 2026-12-08: resuming "doesn't mean recalculate the hydration and nutrition
    // … and change the values by itself"). This witness decides whether the
    // snapshot is refused as "priced for a shorter trip", and it used to fall
    // through to the designer blob — which on a resume can be a scratch draft of
    // a longer walk. A longer scratch draft then refused a plan the user had
    // already packed for, and the re-derivation restated its own amounts (2.7 L
    // beside a packed 1.8 L). While a trip is running the CREATED record is the
    // only draft that may speak for it; when it has not landed yet, the answer
    // is "no witness", and the window recorded at freeze time decides.
    try {
      if (tripRunning(st) && typeof window !== 'undefined'
          && typeof window.tdReadCreatedDraft === 'function') {
        var own = window.tdReadCreatedDraft();
        return (own && typeof own === 'object') ? own : null;
      }
    } catch (_) { /* no seam → the stored keys below answer */ }
    var keys = [];
    try {
      if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function') {
        var live = window.tdDraftKey();
        if (live) keys.push(String(live));
      }
    } catch (_) { /* no seam — the stored key below answers */ }
    keys.push('td_shell_designer_draft');
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = st.getItem(keys[i]);
        if (!raw) continue;
        var d = JSON.parse(raw);
        if (d && typeof d === 'object') return d;
      } catch (_) { /* try the next key */ }
    }
  } catch (_) { /* no draft → nothing to judge the snapshot against */ }
  return null;
}

/**
 * Does this snapshot price the window it was taken for?
 *
 * `tripDays` is the multiplier behind every per-day figure in a snapshot, so a
 * plan recorded for ONE day and quoted by a TWO-day trip states 1.2 L of water,
 * 2 electrolyte tabs and 0.37 kg of food for 33 hours out — exactly the figures
 * the gear checklist drew beside the hydration planner's own litres (user
 * report 2026-12-04: "the gear checklist seem to be showing different data than
 * hydratation and nutrition, that should never happen"). Two surfaces quoting
 * one trip cannot disagree, and the dates are the witness this reads through the
 * same `tripDayCount` the engine prices with.
 *
 * The witness is the window the snapshot was TAKEN for, recorded beside it
 * (`windowDays`) — never today's draft, because a draft edited after the trip
 * started must not move its plan (that is what the snapshot is FOR; see the
 * pinned "a later read states the SAME plan, whatever the app sees now").
 *
 * A snapshot written before the window was recorded has no such witness, so it
 * is judged ONCE against the trip's own dates: that is the migration that stops
 * a plan priced under the old one-day rule from being quoted forever. After
 * that read the snapshot either re-derives (and records its window) or stands.
 *
 * Only the RAISING direction is judged: a snapshot for more days than its own
 * witness is left alone, because a plan is never shrunk by a draft it did not
 * come from (a resumed trip can legitimately quote the window it started with).
 */
/**
 * Was this snapshot taken for the trip that is asking for it?
 *
 * `td_hnp_frozen_plan` is ONE record, and it used to be bound to the running
 * app rather than to a trip: a deploy stamp, the window it priced, and the
 * trip's SHAPE (activity · days · km). Two trips of the same shape therefore
 * passed every witness — and the very next trip down a familiar walk is exactly
 * that shape (hike, one day, no distance yet). A new trip then quoted the old
 * trip's water, food and electrolytes as its own recommendation, which reads as
 * "the planner is stuck on the last trip" (user report 2026-12-11).
 *
 * The trip's creation time is the identity the stepped amounts already use
 * (`planAdjustKey` appends `::c<createdAt>` for the same reason), so the
 * snapshot records it and a reader compares it. Legacy records carry no id:
 * they are refused when the trip asking was CREATED AFTER the snapshot was
 * taken — a snapshot cannot be the starting plan of a trip that did not exist
 * yet. When no creation time can be read for the current draft (a partial boot,
 * a resume before the created record lands) the recorded witnesses still decide,
 * because refusing on absence would recompute a resumed trip's confirmed plan.
 */
function _snapshotBelongsToThisTrip(data, store) {
  try {
    var d = _draftForPlanLength(store);
    var mine = _tripCreationTime(d);
    var recorded = String((data && data.tripId) || '');
    if (recorded && mine) return recorded === mine;
    if (recorded) return true;              // no identity to compare — witnesses decide
    if (!mine) return true;
    var at = Number(data && data.at) || 0;
    var mineAt = Date.parse(mine);
    if (at > 0 && isFinite(mineAt) && mineAt > at + 1000) return false;
    return true;
  } catch (_) { return true; }
}

function _snapshotPricesTheWindowItWasTakenFor(data, store) {
  try {
    var stated = Number(data && data.result && data.result.tripDays);
    if (!(stated > 0)) return true;            // it claims no length
    var witness = Number(data && data.windowDays);
    if (!(witness > 0)) {
      var draft = _draftForPlanLength(store);
      witness = draft ? tripDayCount(draft) : 0;
    }
    if (!(witness > 0)) return true;
    return stated >= witness;
  } catch (_) { return true; }
}

/**
 * The plan with the user's stepped amounts stated, as a NEW object.
 *
 * Idempotent: the figures it sets are the ones it read, so applying it to an
 * already-adjusted plan changes nothing. The animals' share is the one the plan
 * states (`petsWaterShare`), so stepping the human row never drops — or
 * duplicates — the pet row.
 */
function applyPlanAdjust(result, adj) {
  if (!result || typeof result !== 'object') return result;
  adj = adj || {};
  var hasWater = adj.water > 0 || adj.petWater > 0;
  var hasTabs = adj.tabs > 0;
  var hasPetFood = adj.petFood > 0;
  if (!hasWater && !hasTabs && !hasPetFood) return result;
  var out = {};
  for (var k in result) {
    if (Object.prototype.hasOwnProperty.call(result, k)) out[k] = result[k];
  }
  if (hasWater) {
    var totalW = toNumber(result.totalWater, 0);
    // The people's figure is the plan's own; when it is missing it is what the
    // animals leave, not the whole total (which is how they were deleted).
    var human = (typeof result.humanWater === 'number' && isFinite(result.humanWater) && result.humanWater > 0)
      ? result.humanWater
      : Math.max(0, totalW - petsWaterShare(result, totalW));
    var pet = petsWaterShare(result, human);
    if (adj.water > 0) human = Number(adj.water);
    if (adj.petWater > 0) pet = Number(adj.petWater);
    out.humanWater = human;
    out.petWater = pet;
    out.totalWater = Math.round((human + pet) * 100) / 100;
    // THE STEPPED BOTTLE IS THE LOAD (user report 2026-12-13: the hydration card
    // read "Carrying 1 / 1.1 L water" beside its own coverage stat "1.4 L of
    // 1.4 L planned"). The step restated the totals and left `waterToCarryL` /
    // `waterPackedL` at the figures they held BEFORE it — the frozen snapshot's,
    // or the un-stepped engine's — so `waterCarrySplit` kept pricing the old bag
    // while every surface that read the step stated the new one. The load is now
    // the stepped total plus the cooking water, held inside the cap when one is
    // stated; the split then states one bottle, with or without resupply.
    var cookStepped = Math.max(0, toNumber(result.cookWaterL, 0));
    var loadStepped = Math.round((out.totalWater + cookStepped) * 100) / 100;
    var capStepped = toNumber(result.resupply && result.resupply.waterCarryCapacityL, 0);
    out.waterToCarryL = loadStepped;
    out.waterPackedL = capStepped > 0 ? Math.min(loadStepped, capStepped) : loadStepped;
  }
  if (hasTabs) out.electrolytes = Math.round(Number(adj.tabs));
  if (hasPetFood) {
    var humanFood = Number(result.humanFoodKg || result.foodKg || 0);
    out.foodKg = Math.round((humanFood + Number(adj.petFood)) * 1000) / 1000;
  }
  return out;
}

/**
 * The plan THIS trip states — one answer for every surface that quotes it.
 *
 * A started trip recommends the plan it started with (`frozenTripResult`), so a
 * draft that moves mid-trip cannot split the checklist from the card. Before the
 * trip starts there is nothing frozen, and the engine's calculation of the trip
 * draft IS the plan.
 *
 * This exists because the surfaces were reading the second half only: the Gear
 * Pack and the planner honoured the frozen plan, while the Active Trip's status
 * chips, the Trip Dialer's water cell, the Water Radar and the journal prefill
 * recomputed the engine from the live draft and could therefore state a
 * different trip total (user report 2026-11-22). Callers must ask THIS function,
 * not decide the precedence themselves.
 */
/**
 * The scenario with the user's stepped Water Carry as its LOAD.
 *
 * `calculateScenario` prices the trip's requirement from the body, so a stepped
 * Water Carry row used to change a pack row and nothing else: the resupply legs
 * kept measuring the body's need against the cap while the bag held a different
 * load, so the plan said "gather 0.3 L" no matter how much water the row
 * carried (user report 2026-11-22: the resupply block "needs to be updated if I
 * change"). `carriedWaterL` is the engine's own input for exactly this — it
 * raises the per-leg need to the load and flags the legs that cannot hold it.
 *
 * Applied BEFORE the engine runs, because the shortfall is a child of that run;
 * `applyPlanAdjust` can only restate the totals afterwards, which is why the
 * stepped amount used to move the headline and leave the plan behind.
 */
function _carriedScenario(scenario, adj, cookWaterL, foodKgCarried) {
  try {
    if (!scenario || typeof scenario !== 'object') return scenario;
    var litres = Number(adj && adj.water);
    var cook = Number(cookWaterL);
    var foodKg = Number(foodKgCarried);
    var hasWater = litres > 0;
    var hasCook = cook > 0;
    var hasFood = foodKg > 0;
    if (!hasWater && !hasCook && !hasFood) return scenario;
    var out = {};
    for (var k in scenario) {
      if (Object.prototype.hasOwnProperty.call(scenario, k)) out[k] = scenario[k];
    }
    if (hasWater) out.carriedWaterL = litres;
    if (hasCook) out.cookWaterL = cook;
    if (hasFood) out.foodKgCarried = foodKg;
    return out;
  } catch (_) { return scenario; }
}

/**
 * Is this plan's PARTY a guess?
 *
 * `resolveTripParticipants` answers a draft that states no `crew` with the WHOLE
 * roster — the right answer while a designer is asking about a trip, and the
 * wrong one the moment a trip is running with its own (smaller) party. A
 * resumed trip whose draft has not landed yet hits exactly that: the pack prices
 * every crew member, and `tripPlanResult` RECORDS the result as the trip's plan
 * (user report 2026-11-30: "after restarting … my packed and confirmed hydration
 * and nutrition elements [were] replaced with … simulated … items from the
 * dashboard", 7.8 L of water beside a card stating 1.5 L).
 *
 * A guess is never frozen: the plan stays live until the draft states who is
 * coming, so the answer follows the restore instead of outliving it.
 */
function _planPartyIsGuessed(draft) {
  try {
    var d = _adjustDraft(draft);
    var crew = String((d && d.crew) || '').trim();
    if (crew) return false;                 // the draft states who is coming
    return readCrewMembers().length > 0;    // no statement + a roster = the roster
  } catch (_) { return false; }
}

/**
 * The picked meals' own figures, read through the seam the planner owns:
 * `cookWaterForSelection` (the meals' water) and `pickedFoodKg` (their dry
 * weight). Null when the meal library is not on the page, so a caller keeps its
 * own figures rather than pricing from an empty library.
 */
function _mealPickedFigures(draft) {
  try {
    if (typeof window === 'undefined') return null;
    var M = window.MealLibrary || null;
    var P = window.MealPlanner || null;
    if (!M || !P) return null;
    var key = null;
    try {
      key = (typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey(draft)
        : (typeof M.mealTripKey === 'function' ? M.mealTripKey(draft) : null);
    } catch (_) { key = null; }
    var chosen = (typeof M.getSelection === 'function') ? (M.getSelection(key) || {}) : {};
    var lib = (typeof M.listLibrary === 'function') ? (M.listLibrary() || []) : [];
    var out = { cookWaterL: 0, foodKgCarried: 0 };
    if (typeof P.cookWaterForSelection === 'function') {
      out.cookWaterL = Math.max(0, Number(P.cookWaterForSelection(lib, chosen)) || 0);
    }
    if (typeof P.pickedFoodKg === 'function') {
      out.foodKgCarried = Math.max(0, Number(P.pickedFoodKg(lib, chosen)) || 0);
    }
    return out;
  } catch (_) { return null; }
}

// Per-render memo for the one plan answer. Every view mounts several cards
// that ask for the trip's plan in the same paint; each one used to re-read the
// draft, meals and regulators and recompute the scenario. The cache holds the
// last answer keyed by the draft version + stepped amounts + frozen snapshot
// (+ the live inputs the engine prices from). A write changes the key, so the
// next paint recomputes; callers in one paint get the same answer once.
var _tripPlanCache = null;
var _planDraftIdSeq = 0;
var _planDraftIds = (typeof WeakMap === 'function') ? new WeakMap() : null;
function _tripPlanSafeJson(value) {
  try { return JSON.stringify(value); } catch (_) { return String(value); }
}
function _tripPlanDraftVersion(draft, store) {
  try {
    if (draft && typeof draft === 'object') {
      try { return 'o:' + JSON.stringify(draft); } catch (_) {
        if (_planDraftIds) {
          var id = _planDraftIds.get(draft);
          if (!id) { id = ++_planDraftIdSeq; _planDraftIds.set(draft, id); }
          return 'w:' + id;
        }
        return 'o:' + String(draft);
      }
    }
    var w = (typeof window !== 'undefined') ? window : null;
    try {
      if (w && typeof w.tdReadCreatedDraft === 'function') {
        var created = w.tdReadCreatedDraft();
        if (created && typeof created === 'object') return 'c:' + JSON.stringify(created);
      }
    } catch (_) {}
    var st = store || (w && w.localStorage) || null;
    return 'r:' + String(st ? (st.getItem('td_shell_designer_draft') || '') : '');
  } catch (_) { return ''; }
}

function tripPlanResult(draft, store, opts) {
  try {
    var adj = readPlanAdjust(draft, store);
    var frozen = frozenTripResult(store);
    // A FROZEN PLAN IS ALREADY COMPLETE. Return it before the meal seam below
    // reads the meal library and planner — those reads cannot change a frozen
    // answer, and they were paid on every mount of a started trip.
    if (frozen) {
      var fKey = 'F|' + _tripPlanSafeJson(frozen) + '|' + _tripPlanSafeJson(adj);
      if (_tripPlanCache && _tripPlanCache.key === fKey) return _tripPlanCache.value;
      var frozenOut = applyPlanAdjust(frozen, adj);
      _tripPlanCache = { key: fKey, value: frozenOut };
      return frozenOut;
    }
    // `opts.cookWaterL` is the meal picks' water (see `MealPlanner`): the caller
    // that owns the meal list states it, and the plan then prices the bottles
    // and the resupply legs with it.
    //
    // WAS IT STATED AT ALL? A figure of 0 and "this caller does not know the
    // meals' water" are different answers, and the snapshot below cannot tell
    // them apart once recorded — which is how a plan priced without the cook
    // water became the trip's recommendation and the "Cooking & soaking water"
    // line under Water Carry disappeared the moment a trip froze (user report
    // 2026-12-11: "water for cooking disappeared after I packed").
    var cookStated = !!(opts && Object.prototype.hasOwnProperty.call(opts, 'cookWaterL'));
    var cook = Number(opts && opts.cookWaterL) || 0;
    var foodKg = Number(opts && opts.foodKgCarried) || 0;
    /* WHOEVER ASKS, THE PLAN KNOWS THE MEALS. Only the planner stated the picked
       meals and their cooking water, so every other caller priced a plan without
       them: the hydration card said "3,0 / 4,3 L" and "1.18 kg" while the
       planner said "3 L water · 3.1 L to gather" and "1.40 kg" for the SAME trip
       (user report 2026-12-12: "we should have 1 source of truth for this").
       The seam read here is the planner's own (`window.MealPlanner` over
       `window.MealLibrary`), which is what the planner passes explicitly — so a
       caller that states nothing now gets the same plan, not a smaller one. */
    var foodStated = !!(opts && Object.prototype.hasOwnProperty.call(opts, 'foodKgCarried'))
      && Number(opts.foodKgCarried) > 0;
    if (!cookStated || !foodStated) {
      var seam = _mealPickedFigures(draft);
      if (seam) {
        if (!cookStated && seam.cookWaterL > 0) cook = seam.cookWaterL;
        if (!foodStated && seam.foodKgCarried > 0) foodKg = seam.foodKgCarried;
      }
    }
    // Live cache key: draft version + plan adjust (the requested pair) plus
    // the other live inputs that can move a figure (meal water/food, weather,
    // body profile, crew roster). All are cheap reads; none is the scenario.
    var keyDraft = (draft && typeof draft === 'object') ? draft : _adjustDraft(draft);
    var tempSig = '';
    try { tempSig = String(resolveTripTempC(keyDraft, { weatherPrimary: true })); } catch (_) { tempSig = ''; }
    var profileSig = '';
    try { profileSig = _tripPlanSafeJson(readProfileBody()); } catch (_) { profileSig = ''; }
    var crewSig = '';
    try { crewSig = _tripPlanSafeJson(readCrewMembers()); } catch (_) { crewSig = ''; }
    var cacheKey = 'L|' + _tripPlanDraftVersion(draft, store)
      + '|' + _tripPlanSafeJson(adj)
      + '|cs' + (cookStated ? '1' : '0') + ':' + cook
      + '|fs' + (foodStated ? '1' : '0') + ':' + foodKg
      + '|t:' + tempSig + '|p:' + profileSig + '|c:' + crewSig;
    var cached = (_tripPlanCache && _tripPlanCache.key === cacheKey) ? _tripPlanCache.value : null;
    var out = cached;
    if (!out) {
      var base = null;
      // A CREATED TRIP IS PRICED ON ITS OWN FORECAST, not on the designer's band
      // picker. The picker is the dashboard's what-if ("price it as if it were
      // hot"); the trip has a window and a forecast over it, and that is the
      // condition the plan states. Without the flag the picker's saved band won
      // and a 0–8 °C trip was priced at cool's 12 °C (user report 2026-12-11,
      // showing the basis beside the environment banner).
      if (draft && typeof draft === 'object') base = calculateScenario(_carriedScenario(tripDraftScenario(draft, { weatherPrimary: true }), adj, cook, foodKg));
      else base = calculateScenario(_carriedScenario(readTripDraftScenario(), adj, cook, foodKg));
      // The user's own stepped amounts outrank the engine's requirement and the
      // snapshot alike (see `applyPlanAdjust`): they are the figure every surface
      // has to state, with the planner open or closed.
      out = applyPlanAdjust(base, adj);
      if (out && typeof out === 'object') _tripPlanCache = { key: cacheKey, value: out };
    }
    // A CREATED TRIP RECORDS ITS PLAN HERE — NOT ONLY WHEN THE PLANNER HAPPENS TO
    // OPEN. The snapshot existed so a mid-trip draft edit could not move the
    // recommendation, but it was written by the planner's own confirm: a trip
    // that was started and then resumed after a restart (the planner never
    // opened in between) had no snapshot at all, so every surface re-derived the
    // plan from whatever the app could see at that moment — new weather, a new
    // body weight, a crew list that had moved since (user report 2026-11-29: a
    // stale trip's gear checklist "generating crazy rows … like 8 liters of
    // water"; "once the trip is created, the hydration recommendations should be
    // based on the original window and conditions, not new ones"). The first
    // answer a deployed trip states IS its plan; recording it makes the next read
    // — after a restart, after the window passes — the same answer.
    //
    // `freezeTripResult` refuses an unstarted trip (no deploy stamp) and a
    // simulation (`_sandbox`), so only a real trip is recorded.
    // …AND A PLAN BUILT ON A GUESSED PARTY IS NOT RECORDED (see
    // `_planPartyIsGuessed`): a resume whose draft still lacks its crew would
    // otherwise freeze the roster's water into the trip for good, and every
    // later read — the pack, the card, the dialer — would quote it.
    // …AND NEITHER IS A PLAN THAT DOES NOT KNOW THE MEALS' WATER. The snapshot
    // is a promise, and the figure it lacks is the one no later caller can add:
    // a frozen plan is returned AS IS, so `opts.cookWaterL` handed in afterwards
    // is ignored and the meals' share reads 0 for the life of the trip. A caller
    // that states the figure (the planner panel, the gear pack — the surfaces
    // that own the meal picks) still records the trip's plan; one that does not
    // simply answers live and leaves the recording to them.
    try {
      if (cookStated && out && typeof out === 'object' && !_planPartyIsGuessed(draft)) {
        freezeTripResult(out, store);
      }
    } catch (_) { /* the answer stands whether or not it could be recorded */ }
    return out;
  } catch (_) { return null; }
}

/**
 * The DASHBOARD's plan: the shared dialled scenario through the engine, with the
 * user's stepped amounts on top.
 *
 * ONE HOME FOR THE SANDBOX. A surface used to build this itself
 * (`calculateScenario(dashboardScenario(draft))`), which is how the Gear Pack and
 * the planner's confirm could import the simulator's figures into a trip: the
 * expression says nothing about whether a trip is running (user instruction
 * 2026-11-22: "never carry the dashboard hydration simulation data into the
 * active trip"). This refuses while a trip runs, so a caller that forgets the
 * gate gets nothing instead of a simulation, and the result it returns is MARKED
 * so `freezeTripResult` can refuse it too.
 *
 * Returns null when there is no sandbox to answer for (a running trip) or the
 * engine is absent — never zeros dressed as a plan.
 */
function sandboxPlanResult(draft, store) {
  if (tripRunning(store)) return null;
  try {
    // No dialled scenario = no sandbox. The dashboard's "what if" IS the stored
    // patch; without one the draft's own plan answers (`tripPlanResult`), which
    // is what this surface stated before it had a sandbox branch at all.
    if (!readDashboardScenario()) return null;
    var adj = readPlanAdjust(draft, store, SANDBOX_ADJUST_BUCKET);
    // The stepped Water Carry is the LOAD the sandbox legs are measured
    // against, not only a figure to restate afterwards (see `_carriedScenario`).
    var plan = applyPlanAdjust(calculateScenario(_carriedScenario(dashboardScenario(draft), adj)), adj);
    if (!plan || typeof plan !== 'object') return null;
    try { Object.defineProperty(plan, '_sandbox', { value: true, enumerable: false, configurable: true }); }
    catch (_) { plan._sandbox = true; }
    return plan;
  } catch (_) { return null; }
}

/**
 * The sandbox SCENARIO, for the one surface that needs the engine's own inputs
 * rather than a plan (the dashboard card, which states it per day and applies
 * the stepped amounts itself). Refuses while a trip runs, for the reason above.
 */
function sandboxScenario(draft, store) {
  if (tripRunning(store)) return null;
  try {
    if (!readDashboardScenario()) return null;   // nothing dialled → no sandbox
    return dashboardScenario(draft);
  } catch (_) { return null; }
}

/**
 * Re-record this trip's plan from the trip's CURRENT details.
 *
 * The freeze above exists so a draft that moves mid-trip cannot silently move
 * the recommendation. It must not also make a CORRECTED engine unreachable: a
 * trip already running would keep quoting numbers a rate fix has superseded,
 * with no way back short of ending the trip. This is that way — one explicit
 * act, from the plan's own owner, that re-derives the plan and rewrites this
 * trip's snapshot. The deploy stamp is untouched, so the snapshot still belongs
 * to THIS trip and a new deploy still ignores it.
 *
 * Returns the new result, or null when there is nothing to recalculate (the
 * trip has not started, or no plan was ever recorded for it).
 */
function recalculateTripPlan(draft, store, opts) {
  try {
    var st = store || ((typeof window !== 'undefined') ? window.localStorage : null);
    if (!st) return null;
    var stamp = deployedStamp(store);
    if (!stamp) return null;
    var data = null;
    try { data = JSON.parse(st.getItem(FROZEN_PLAN_KEY) || 'null'); } catch (_) { data = null; }
    // THE RECORD, NOT THE QUOTABLE ANSWER. This used to require
    // `frozenTripResult()` — which refuses a snapshot whose trip has since
    // changed shape (see there), so the explicit re-price refused to run on
    // exactly the trip that needed it. What this action needs is a snapshot the
    // CURRENT DEPLOY wrote: that is the thing it is re-deriving and replacing.
    if (!data || !data.result || Number(data.deployStamp) !== Number(stamp)
        || Number(data.v) !== FROZEN_PLAN_VERSION) return null;
    var adj = readPlanAdjust(draft, store);
    var cook = Number(opts && opts.cookWaterL) || 0;
    var foodKg = Number(opts && opts.foodKgCarried) || 0;
    var next = (draft && typeof draft === 'object')
      ? calculateScenario(_carriedScenario(tripDraftScenario(draft, { weatherPrimary: true }), adj, cook, foodKg))
      : calculateScenario(_carriedScenario(readTripDraftScenario(), adj, cook, foodKg));
    next = applyPlanAdjust(next, adj);
    if (!next || typeof next !== 'object') return null;
    // `at` stays the freeze's own stamp — when the trip's plan was recorded.
    // `recalculatedAt` is when it was last re-derived, so a reader can tell the
    // two facts apart.
    var frozenAt = (data && Number(data.at)) || Date.now();
    // …AND THE WITNESSES GO WITH IT. A re-derived plan is still bound to the
    // shape and window it prices (see `frozenTripResult`); writing the figures
    // without them made the refreshed snapshot unbound, which is how a
    // recalculated plan could outlive the trip that asked for it.
    var draftForWitness = _draftForPlanLength(store);
    var windowDays = 0;
    try { windowDays = tripDayCount(draftForWitness); } catch (_) { windowDays = 0; }
    var shape = _tripShape(draftForWitness);
    st.setItem(FROZEN_PLAN_KEY, JSON.stringify({
      v: FROZEN_PLAN_VERSION,
      deployStamp: stamp,
      tripId: _tripCreationTime(draftForWitness) || '',
      at: frozenAt,
      recalculatedAt: Date.now(),
      windowDays: windowDays,
      shape: shape || null,
      result: next,
    }));
    return next;
  } catch (_) { return null; }
}

/**
 * A scenario result that reproduces the GIVEN rows.
 *
 * The snapshot stores NUMBERS, not names: a name carries a locale and an amount
 * baked together, so freezing the rows would freeze the language too. Every
 * surface re-derives the names from these figures instead.
 */
function resultFromRows(rows, base) {
  var out = {};
  for (var k in (base || {})) {
    if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
  }
  var water = null;
  var petWater = null;
  var tabs = null;
  var petFood = null;
  for (var i = 0; i < (rows || []).length; i++) {
    var row = rows[i] || {};
    var weight = toNumber(row.weight, 0);
    if (row._hydKey === 'water') water = weight / 1000;
    else if (row._hydKey === 'cookWater') out.cookWaterL = weight / 1000;
    else if (row._hydKey === 'petWater') petWater = weight / 1000;
    else if (row._hydKey === 'electrolytes') tabs = Math.round(weight / 5);
    else if (row._hydKey === 'petFood') petFood = weight / 1000;
  }
  if (tabs != null) out.electrolytes = tabs;
  // `splitConsumables` splits the TOTALS, so they have to carry both halves: the
  // animals' share is the difference the given rows already state.
  var human = (water != null) ? water : toNumber(out.humanWater, toNumber(out.totalWater, 0));
  var pets = (petWater != null) ? petWater : Math.max(0, toNumber(out.totalWater, 0) - human);
  out.humanWater = human;
  // THE SNAPSHOT STATES THE ANIMALS' SHARE TOO. `splitConsumables` can only
  // infer it as `totalWater − humanWater`, so a snapshot that published the
  // human figure and the total and nothing else made that inference the ONLY
  // record of the pets' water: a stepped or rounded total then left the plan
  // with no Pet Water row while its Pet Food stayed (user report 2026-11-23).
  out.petWater = pets;
  out.totalWater = human + pets;
  if (petFood != null) {
    var humanFood = toNumber(out.humanFoodKg, toNumber(out.foodKg, 0));
    out.humanFoodKg = humanFood;
    out.foodKg = humanFood + petFood;
  }
  return out;
}

/**
 * Derive the Gear Pack's AUTO consumable rows from a scenario result —
 * Water Carry and Electrolyte Tabs for the humans, plus Pet Water and Pet Food
 * for the animals — as plain pack items the checklist renders like any other
 * consumable row. `t(key, fallback)` is an optional i18n lookup; when omitted
 * the English fallbacks are used. The returned rows carry
 * `_derivedHydration: true` so the pack can mark them AUTO and keep them out of
 * persisted checklist storage.
 *
 * THERE IS NO HUMAN "Food Rations" ROW, and its absence is the decision (user
 * request: "we shouldn't add that generic food row … remove it from the
 * engine"). The plan's food is the MEALS it lists; an aggregate rations line
 * beside them states the same food twice, under a name the walker cannot eat,
 * and it was the one row the planner already refused to draw, count or write
 * (see `_carryRowsForDisplay` in the hydration panel). The trip's food WEIGHT
 * is unaffected: the meals are the rows, and the requirement side still comes
 * from `GearKit.consumableLoad` — a row is a surface, not a source of grams.
 * The animals' rows stay because a pet's food has no meal rows of its own.
 *
 * Humans and animals are SEPARATE rows (`splitConsumables`): the totals include
 * both, so a pack that listed the aggregate AND the animals would carry the
 * animals' water and food twice. Pets file under Companion, which is where the
 * pack already keeps their gear, so "what the dog carries" is one section.
 *
 * Every row states BOTH halves of its filing: the rendered `subcategory`
 * (`Category>Sub`) and the leaf `sub`. The leaf is not decoration — the
 * surfaces that write these rows into the checklist pass it on, and a writer
 * that received only `subcategory` fell back to its own meal default. Measured:
 * a plan-added Pet Food was stored as `Companion` + `Food`, and the taxonomy
 * resolves a sub that belongs to another category IN THE SUB'S FAVOUR, so the
 * row was listed under Cook & Hydration (user report).
 */
/**
 * A litres figure as a plan row names it: one decimal when that is enough, two
 * when the amount is small enough to need them ("Pet Water 0.04L" beside
 * "Pet Water 0.4L"). Rounding every figure to 0.1 L is what made a short
 * outing's animals' water vanish from the plan entirely.
 */
function _litresTxt(litres) {
  var v = Math.round((Number(litres) || 0) * 100) / 100;
  return v.toFixed(2).replace(/0$/, '') + 'L';
}

function deriveHydrationRows(result, t) {
  t = t || function (key, fallback) { return fallback; };
  if (!result) return [];
  var split = splitConsumables(result);
  var rows = [];
  // THE ROW BUILDER IS ITS OWN GATE. Every surface that draws plan rows comes
  // through here, so a simulation-sized carry cannot reach a checklist even if
  // an upstream path hands it over (2026-11-22: the Active Trip drew "Water
  // Carry 70.9L" again).
  //
  // THE PLAN IS REFUSED AS A WHOLE, not figure by figure: a simulation is one
  // plan, so its 1.76 kg of pet food beside its 29.5 L of people's water is just
  // as much the what-if as the litres are (measured: refusing only the oversized
  // figures still emitted "Pet Food 1.76kg" from the dialled scenario). One
  // figure outside a single trip's carry means the plan is not this trip's.
  var over = [];
  var check = function (kind, value) {
    if (value > CARRY_ENVELOPE[kind]) over.push(kind + '=' + value);
  };
  check('water', split.humanWaterL);
  check('tabs', Number(result.electrolytes) || 0);
  check('petWater', split.petWaterL);
  check('petFood', split.petFoodKg);
  if (over.length) {
    _logRejectedPlanFigure('plan rows', over.join(', '));
    return [];
  }
  if (split.humanWaterL > 0) {
    rows.push({
      name: t('widget.gearPack.waterCarry', 'Water Carry') + ' ' + split.humanWaterL.toFixed(1) + 'L',
      item: t('widget.gearPack.waterCarry', 'Water Carry'),
      weight: Math.round(split.humanWaterL * 1000),
      category: 'Cook & Hydration',
      // Carried water is a BOTTLE role, filed under its own sub: without a
      // subcategory the row fell through to the accessory caption
      // ("Accessory · Detail") and rendered flat inside the Cook group.
      subcategory: 'Cook & Hydration>Hydration',
      sub: 'Hydration',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'water',
      _badge: 'auto'
    });
  }
  // THE COOK WATER IS A PACK ROW, NOT A SECOND WATER BOTTLE. One bag carries
  // both, so the row rides beside Water Carry under Hydration and states only
  // the meal share — the reader can see what the food asked for without
  // reading it as extra drinking water.
  var cookWaterL = Math.round((Number(result.cookWaterL) || 0) * 100) / 100;
  if (cookWaterL > 0) {
    rows.push({
      name: t('widget.gearPack.cookWater', 'Cook & soak water') + ' ' + _litresTxt(cookWaterL),
      item: t('widget.gearPack.cookWater', 'Cook & soak water'),
      weight: Math.round(cookWaterL * 1000),
      category: 'Cook & Hydration',
      subcategory: 'Cook & Hydration>Hydration',
      sub: 'Hydration',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'cookWater',
      _badge: 'auto'
    });
  }
  // THE ANIMALS' WATER RIDES UNDER THE COOK WATER (user request 2026-12-09:
  // "place the pet water below the cook / cook water row"). One bag holds the
  // person's water, the meals' water and the animal's bottles, so the two
  // shares that are not the drinking row sit together under Water Carry, ahead
  // of the tabs. Filed with the animal gear, ONE row for the whole party of
  // pets (their total): a pack line per animal would be the per-animal
  // backpack the plan deliberately does not model.
  if (split.petWaterL > 0) {
    rows.push({
      name: t('widget.gearPack.petWater', 'Pet Water') + ' ' + _litresTxt(split.petWaterL),
      item: t('widget.gearPack.petWater', 'Pet Water'),
      weight: Math.round(split.petWaterL * 1000),
      category: 'Companion',
      subcategory: 'Companion>Dog Gear',
      sub: 'Dog Gear',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'petWater',
      _badge: 'auto'
    });
  }
  // Electrolytes are HUMAN-only (the config has no pet electrolyte rate), so
  // this row is already the people's share and must not be split.
  if ((result.electrolytes || 0) > 0) {
    rows.push({
      // ONE tab is the row, not a quantity: "Electrolyte Tabs x1" read as a
      // count the user had to decode (user request: rename it to plain
      // "Electrolyte tabs"). The suffix appears only when it says something.
      name: t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs')
        + (Math.round(Number(result.electrolytes)) > 1 ? ' x' + result.electrolytes : ''),
      item: t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'),
      weight: Math.round(result.electrolytes * 5),
      category: 'Cook & Hydration',
      // Electrolytes travel with Water Carry under Hydration (same
      // water-planning family), so they file the same way.
      subcategory: 'Cook & Hydration>Hydration',
      sub: 'Hydration',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'electrolytes',
      _badge: 'auto'
    });
  }
  if (split.petFoodKg > 0) {
    rows.push({
      name: t('widget.gearPack.petFood', 'Pet Food') + ' ' + split.petFoodKg.toFixed(2) + 'kg',
      item: t('widget.gearPack.petFood', 'Pet Food'),
      weight: Math.round(split.petFoodKg * 1000),
      category: 'Companion',
      subcategory: 'Companion>Dog Gear',
      sub: 'Dog Gear',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'petFood',
      _badge: 'auto'
    });
  }
  return rows;
}

/**
 * Resupply summary copy for the full planner — how many resupply stops the
 * trip needs, and what the user must gather along the way.
 */
function resupplySummary(result, t) {
  t = t || function (key, fallback) { return fallback; };
  if (!result || !result.resupply) return null;
  var rs = result.resupply;
  if (rs.totalResupplyPoints === 0) return null;
  var waterShort = 0, foodShort = 0;
  for (var i = 0; i < rs.legsNeedingResupply.length; i++) {
    waterShort += rs.legsNeedingResupply[i].waterShortfallL;
    foodShort += rs.legsNeedingResupply[i].foodShortfallKg;
  }
  return {
    totalResupplyPoints: rs.totalResupplyPoints,
    waterToGatherL: Math.round(waterShort * 10) / 10,
    foodToGatherKg: Math.round(foodShort * 100) / 100,
    // What the carry limit IS, so a surface can say which number the leg
    // exceeded rather than only how much is missing (user request: the plan
    // states the cap, not just the shortfall).
    waterCarryCapacityL: rs.waterCarryCapacityL,
    foodCarryCapacityKg: rs.foodCarryCapacityKg,
    // 'user' when the legs are the user's tagged stops, 'derived' when the app
    // split the trip itself — the difference between "your restock stops" and
    // "tag some stops", which the copy must not blur.
    source: rs.source,
    needsStops: rs.source !== 'user',
    stopLabels: (rs.stops || []).map(function (s) { return s.label || ''; }).filter(function (l) { return !!l; }),
    legs: rs.legsNeedingResupply.map(function (leg) {
      return {
        leg: leg.leg,
        days: leg.days,
        waterL: leg.waterNeededL,
        foodKg: leg.foodNeededKg,
        waterShortfallL: leg.waterShortfallL,
        foodShortfallKg: leg.foodShortfallKg,
        nextStopLabel: leg.nextStopLabel || ''
      };
    })
  };
}

/**
 * THE BAG'S WATER, SPLIT ONE WAY FOR EVERY SURFACE (user report 2026-12-12: the
 * hydration card said "4.3 L needed · 1.3 L to gather" while the planner said
 * "3.0 / 6.1 L · gather 3.1 L" for the same trip — "we should have 1 source of
 * truth for this"). The engine already states both halves: `waterToCarryL` is
 * the WHOLE load (drinking + cooking + the animals' bottles) and `waterPackedL`
 * is what the bag can hold against the carry cap. A surface that does its own
 * subtraction reads `totalWater` (drinking only) and loses the cooking water,
 * which is exactly what the card did.
 *
 * Returns `{ needL, packL, gatherL, capped }` — the load, what the bag holds,
 * and the rest to pick up. `capped` is true when the stops must supply some.
 */
function waterCarrySplit(result) {
  var r = result || {};
  var one = function (n) { return Math.round((Number(n) || 0) * 10) / 10; };
  // THE WHOLE LOAD: the engine's own figure, else the parts it is made of.
  var need = Number(r.waterToCarryL);
  if (!(need > 0)) {
    need = (Number(r.totalWater) || 0) + (Number(r.cookWaterL) || 0);
  }
  need = Math.max(0, need);
  var cap = Math.max(0, Number(r.resupply && r.resupply.waterCarryCapacityL) || 0);
  // A STORED STEP CAN OUTLIVE THE BAG THAT PACKED IT (user report 2026-12-14:
  // the pack's plan band said "gather 4.1 L" while the resupply block said
  // 8.9 L for the same trip — 7.8 L of water in a 3 L bag). The top-level
  // `waterPackedL` is what a stepped bottle left behind (`applyPlanAdjust`), and
  // a frozen plan keeps it. The engine's own figure is `resupply.waterPackedL`
  // — the pack the heaviest leg can hold — and the carry cap is a ceiling over
  // both, so no stored litre can win over the bag it must fit in.
  var engPacked = Number(r.resupply && r.resupply.waterPackedL);
  var packed = (engPacked > 0) ? engPacked : Number(r.waterPackedL);
  if (!(packed > 0)) packed = (cap > 0 && need > cap) ? cap : need;
  if (cap > 0 && packed > cap) packed = cap;
  packed = Math.min(Math.max(0, packed), need);
  var gather = Math.max(0, Math.round((need - packed) * 100) / 100);
  return { needL: one(need), packL: one(packed), gatherL: one(gather), capped: gather > 0 };
}

/**
 * THE BAG'S WATER, ONE STATEMENT (user request 2026-12-14: "audit the whole
 * thing … so it is not too complex").
 *
 * Four surfaces stated the trip's water and each picked its own definition of
 * it: the drinking step (`planAdjust.water`), the engine's Water Carry row, the
 * bag total (the rows added up) and the carry split (pack / need / gather).
 * They agreed only because every one of them was corrected by hand, and each
 * correction moved the next surface out of line.
 *
 * This is the one answer: the three shares, the whole bag, and what one stretch
 * can carry. `opts` may state any figure the caller already owns (a stepped
 * amount, a capped pack, the trip's total) — a stated figure wins over the
 * engine's, so a caller never has to re-do the arithmetic it is asking for.
 *
 * Returns `{ drinkingL, cookL, petL, totalL, packL, gatherL, capped }`, in
 * litres at two decimals. `waterPhrase()` turns it into the sentence a surface
 * prints, so the WORDS are owned here too and no two surfaces word it
 * differently.
 */
function waterStatement(result, opts) {
  var r = result || {};
  var o = opts || {};
  var two = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  var stated = function (v) {
    if (v == null) return null;
    var n = Number(v);
    return (isFinite(n) && n >= 0) ? n : null;
  };
  var split = splitConsumables(r);
  var drinking = stated(o.drinkingL);
  if (drinking == null) drinking = stated(split && split.humanWaterL);
  if (drinking == null) drinking = Math.max(0, Number(r.humanWater != null ? r.humanWater : r.totalWater) || 0);
  var cook = stated(o.cookL);
  if (cook == null) cook = Math.max(0, Number(r.cookWaterL) || 0);
  var pet = stated(o.petL);
  // A zero from the split is not a statement that there are no animals — it is
  // the split saying it does not know. Only a positive share answers here.
  if (pet == null) {
    var splitPet = stated(split && split.petWaterL);
    if (splitPet > 0) pet = splitPet;
  }
  // A caller that states the animals' litres without the splits speaks it
  // either way round: `petWater` is the engine's own field, `petWaterL` is how
  // a plan's rows spell the same thing.
  if (pet == null) pet = stated(r.petWater != null ? r.petWater : r.petWaterL);
  if (pet == null) pet = Math.max(0, (Number(r.totalWater) || 0) - drinking);
  // THE WHOLE BAG: the caller's total if it states one, else the three shares.
  // Never below the part the bag holds, or a capped plan would read short.
  var total = stated(o.totalL);
  var sum = drinking + cook + pet;
  if (total == null) total = sum;
  if (total < sum) total = sum;
  var carry = waterCarrySplit(r);
  var pack = stated(o.packL);
  if (pack == null) pack = carry.packL;
  var gather = stated(o.gatherL);
  if (gather == null) gather = carry.gatherL;
  if (pack > total) pack = total;
  // A BAG WITH NOTHING TO GATHER IS CARRIED WHOLE. `waterCarrySplit` prices the
  // load from the drinking figure and the cooking water, and it does not add the
  // animals' bottle — so its pack can sit a litre below this statement's total
  // and read as a stop that does not exist. Only a stated cap may hold the bag
  // back; otherwise the rest is carried, and what the plan needs beyond it is
  // gathered by whatever the split says.
  if (gather <= 0) pack = total;
  else if (total - pack > gather) gather = Math.round((total - pack) * 100) / 100;
  return {
    drinkingL: two(drinking),
    cookL: two(cook),
    petL: two(pet),
    totalL: two(total),
    packL: two(pack),
    gatherL: two(gather),
    capped: gather > 0
  };
}

/**
 * The bag's FOOD mass, stated once — the same seam as `waterCarrySplit`.
 *
 * `pickedKg` is the people's picks (their own dry weight, the grams the
 * planner's meal rows state). The animals' share (`petFoodKg`) is added to it,
 * never compared against it: a 1.40 kg bag of human meals used to hide the
 * dog's 0.13 kg (user question 2026-12-12: "it is not counting the pet food
 * perhaps"). With no picks stated the plan's own carried mass answers, and the
 * requirement is the last resort.
 */
function foodCarrySplit(result, pickedKg) {
  var r = result || {};
  var rp = r.resupply || {};
  var two = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  // A stated 0 is UNKNOWN, not an empty bag: a result built from rows can carry
  // `humanFoodKg: 0` beside a real `foodKg`, and reading it literally priced the
  // bag at nothing.
  var human = Number(r.humanFoodKg);
  if (!isFinite(human) || !(human > 0)) human = Number(r.foodKg) || 0;
  var pet = Math.max(0, Number(r.petFoodKg) || 0);
  var picks = Math.max(0, Number(pickedKg) || 0);
  var stated = Number(rp.foodToCarryKg);
  var packed;
  if (picks > 0) packed = Math.max(picks, human) + pet;
  else if (isFinite(stated) && stated > 0) packed = stated;
  else packed = human + pet;
  return { packedKg: two(packed), humanKg: two(human), petKg: two(pet), pickedKg: two(picks) };
}

export { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, DEFAULT_TRIP_TEMP_C, OPTIONAL_FIELDS, toNumber, clamp, normalizeScenario, calculateScenario, tripDraftScenario, tripDayCount, tripWindowEnded, readTripDraftScenario, readProfileBody, deriveHydrationRows, splitConsumables, deployedStamp, frozenTripResult, freezeTripResult, tripPlanResult, tripRunning, sandboxScenario, sandboxPlanResult, recalculateTripPlan, resultFromRows, FROZEN_PLAN_KEY, FROZEN_PLAN_VERSION, resolveTripTempC, resolveTripWorstHourC, resupplySummary, readCrewMembers, resolveTripParticipants, memberStatureLabel, memberEstimateBadge, DEFAULT_WATER_CARRY_L, DEFAULT_FOOD_CARRY_KG, LEG_DAYS_MAX, MAX_RESUPPLY_STOPS, SCENARIO_HARD_MULTIPLIER,  SCENARIO_VERY_HARD_MULTIPLIER,  SCENARIO_ALIASES, PLAN_ADJUST_KEY, planAdjustKey, readPlanAdjust, draftWindowHours, tripConditions, resetTripPlan, applyPlanAdjust, petsWaterShare, resetPlanAdjust, carryPlanAdjustIdentity, pruneLegacyPlanAdjust, SANDBOX_ADJUST_BUCKET, CARRY_LIMITS_KEY, waterCarrySplit, waterStatement, foodCarrySplit, readCarryLimits, writeCarryLimits, subscribeCarryLimits,
  DASHBOARD_SCENARIO_KEY, LEGACY_DASHBOARD_SCENARIO_KEY, DASHBOARD_ACTIVE_HOURS, DASHBOARD_PARTY_MAX, DASHBOARD_DAYS_MAX, DEFAULT_COMPANION_WEIGHT, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP,
  readDashboardScenario, writeDashboardScenario, subscribeDashboardScenario, dashboardScenario };
// NOTE: DEFAULTS and ACTIVITIES are re-exported by the service bootstrap layer (window.NUTRITION_CONFIG path).
