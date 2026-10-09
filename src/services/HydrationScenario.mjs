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

// Per-leg carry capacity defaults (liters of water, kg of food). A long trip
// is broken into legs between resupply points; if a leg's need exceeds the
// carry capacity, the scenario flags a resupply stop. The user can override
// these in the full planner (waterCarryCapacityL, foodCarryCapacityKg) or they
// derive from gear (backpack capacity − base weight) in a later pass.
var DEFAULT_WATER_CARRY_L = 3;
var DEFAULT_FOOD_CARRY_KG = 1.5;

// A leg is "long" when its need exceeds carry capacity. We split a multi-day
// trip into legs of up to `LEG_DAYS_MAX` days between resupply points, then
// check each leg against the carry capacity. A 1-day trip is a single leg.
var LEG_DAYS_MAX = 2;

var ACTIVITIES = {
  walk:  { label: 'Walk', icon: '🚶', profile: 'low' },
  hike:  { label: 'Hike', icon: '🥾', profile: 'standard' },
  run:   { label: 'Run', icon: '🏃', profile: 'aerobic' },
  cycle: { label: 'Cycle', icon: '🚵', profile: 'aerobic' }
};

var INTENSITIES = {
  easy:     { label: 'Easy', icon: '🌿', multiplier: 0.78 },
  moderate: { label: 'Moderate', icon: '⚡', multiplier: 1 },
  hard:     { label: 'Hard', icon: '🔥', multiplier: 1.2 }
};

// The scenario's vocabulary is easy|moderate|hard; the trip's ONE shared effort
// grade is low|mod|high (js/services/EffortGrade.mjs). ONE mapping, applied both
// to a real draft and to the bounds check below — it used to live inline in
// tripDraftScenario only, so a scenario built from the grade could be re-bounded
// into a different level on the way through normalizeScenario.
var GRADE_TO_INTENSITY = { low: 'easy', mod: 'moderate', high: 'hard' };

/** Any spelling of an effort (scenario, canonical or legacy) → scenario key. */
function _scenarioIntensityOf(raw) {
  var key = String(raw == null ? '' : raw).toLowerCase().trim();
  if (INTENSITIES[key]) return key;
  var level = normalizeGrade(key);
  return (level && GRADE_TO_INTENSITY[level]) || DEFAULTS.intensity;
}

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
 * Normalize a raw draft/scenario object to a fully-typed scenario. Every
 * field is bounded and falls back to DEFAULTS — never throws on partial
 * or malformed input (persisted drafts can be hand-edited).
 */
function normalizeScenario(draft) {
  draft = draft || {};
  return {
    duration: clamp(Math.round(toNumber(draft.duration, DEFAULTS.duration)), 1, 12),
    activity: ACTIVITIES[draft.activity] ? draft.activity : DEFAULTS.activity,
    intensity: _scenarioIntensityOf(draft.intensity),
    temperature: TEMPERATURES[draft.temperature] ? draft.temperature : DEFAULTS.temperature,
    userWeight: clamp(toNumber(draft.userWeight, DEFAULTS.userWeight), 35, 200),
    participants: Array.isArray(draft.participants) ? draft.participants : []
  };
}

/**
 * Calculate a realistic outing, not a 24-hour hiking day.
 * Rates are ml/kg/hour and kcal/kg/hour. The output is deliberately bounded
 * at 12 hours and flags unusually high per-hour water requests instead of
 * presenting them as a normal daily target. Output shape is identical to the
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
  var durationConfig = config && config.duration || {
    quickWindowMaxHrs: 6,
    quickWindowActiveOffsetHrs: 1,
    dayWindowActiveMaxHrs: 10
  };
  var consumables = config && config.consumables || {};
  if (!rates) return { scenario: scenario, activity: activity, intensity: intensity, temperature: temperature, people: [], pets: [], humanWater: 0, petWater: 0, totalWater: 0, humanCalories: 0, petCalories: 0, totalCalories: 0, waterRate: 0, perPersonWaterRate: 0, electrolytes: 0, foodKg: 0, protein: 0, warning: 'Nutrition configuration is unavailable.' };
  var temperatureMultiplier = _environmentMultiplier(temperature.tempC, config);
  var activeHours;
  var restHours;
  if (scenario.duration <= durationConfig.quickWindowMaxHrs) {
    activeHours = Math.max(1, scenario.duration - durationConfig.quickWindowActiveOffsetHrs);
    restHours = 0;
  } else {
    activeHours = Math.min(scenario.duration, durationConfig.dayWindowActiveMaxHrs);
    restHours = Math.max(0, scenario.duration - activeHours);
  }
  var people = [{ id: '__self__', name: 'You', type: 'person', weight: scenario.userWeight, icon: '🧍' }];
  var pets = [];
  (scenario.participants || []).forEach(function (member) {
    if (!member || !member.selected) return;
    var clean = {
      id: String(member.id || member.name || 'member'),
      name: String(member.name || 'Crew member'),
      type: member.type === 'pet' ? 'pet' : 'person',
      weight: clamp(toNumber(member.weight, member.type === 'pet' ? 25 : 68), 1, 300),
      icon: member.icon || (member.type === 'pet' ? '🐾' : '🧍')
    };
    if (clean.type === 'pet') pets.push(clean); else people.push(clean);
  });

  var humanWater = 0;
  var humanCalories = 0;
  people.forEach(function (member) {
    humanWater += ((rates.hWR * intensity.multiplier * member.weight * activeHours) + (human.restWater * member.weight * restHours)) * temperatureMultiplier / 1000;
    humanCalories += (rates.hCR * intensity.multiplier * member.weight * activeHours) + (human.restCal * member.weight * restHours);
  });
  var petWater = 0;
  var petCalories = 0;
  pets.forEach(function (member) {
    petWater += ((rates.dWR * intensity.multiplier * member.weight * activeHours) + (dog.restWater * member.weight * restHours)) * temperatureMultiplier / 1000;
    petCalories += (rates.dCR * intensity.multiplier * member.weight * activeHours) + (dog.restCal * member.weight * restHours);
  });

  humanWater = Math.round(humanWater * 10) / 10;
  petWater = Math.round(petWater * 10) / 10;
  humanCalories = Math.round(humanCalories / 50) * 50;
  petCalories = Math.round(petCalories / 25) * 25;
  var totalWater = Math.round((humanWater + petWater) * 10) / 10;
  var totalCalories = humanCalories + petCalories;
  var waterRate = totalWater / scenario.duration;
  var electrolyteConfig = config.electrolyte || {};
  var tabsPerLiter = temperatureMultiplier >= electrolyteConfig.intenseHeatEnvMult ? electrolyteConfig.intenseHeatTabsPerL : electrolyteConfig.normalTabsPerL;
  var electrolytes = Math.ceil(humanWater * tabsPerLiter);
  var foodKg = Math.round((totalCalories / (Number(consumables.kcalPerKg) || 4000)) * 100) / 100;
  var protein = Math.round(((humanCalories * 0.15) / 4) / 5) * 5;
  var perPersonWaterRate = humanWater / people.length / scenario.duration;
  var warning = perPersonWaterRate > 1 ? 'This scenario is demanding: spread fluids steadily and follow local heat, altitude, and medical guidance.' : '';

  // Resupply planning: break the trip into legs and flag where the user must
  // gather more water / food. A leg's need is `totalNeed / numLegs` (even split
  // — a simpler model than terrain-based pacing, and good enough for planning).
  // When a leg's need exceeds carry capacity, that leg needs a resupply point.
  var numLegs = Math.max(1, Math.ceil(scenario.duration / (LEG_DAYS_MAX * 8)));
  var waterPerLeg = totalWater / numLegs;
  var foodPerLeg = totalCalories / numLegs / (Number(consumables.kcalPerKg) || 4000);
  var waterCarryCap = toNumber(input && input.waterCarryCapacityL, DEFAULT_WATER_CARRY_L);
  var foodCarryCap = toNumber(input && input.foodCarryCapacityKg, DEFAULT_FOOD_CARRY_KG);
  var resupplyLegs = [];
  for (var li = 0; li < numLegs; li++) {
    var needWater = waterPerLeg * (li === numLegs - 1 ? (scenario.duration % (LEG_DAYS_MAX * 8) || LEG_DAYS_MAX * 8) / (LEG_DAYS_MAX * 8) : 1);
    var needFood = foodPerLeg * (li === numLegs - 1 ? (scenario.duration % (LEG_DAYS_MAX * 8) || LEG_DAYS_MAX * 8) / (LEG_DAYS_MAX * 8) : 1);
    if (needWater > waterCarryCap || needFood > foodCarryCap) {
      resupplyLegs.push({
        leg: li + 1,
        waterNeededL: Math.round(needWater * 10) / 10,
        foodNeededKg: Math.round(needFood * 100) / 100,
        waterShortfallL: Math.round(Math.max(0, needWater - waterCarryCap) * 10) / 10,
        foodShortfallKg: Math.round(Math.max(0, needFood - foodCarryCap) * 100) / 100
      });
    }
  }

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
    humanCalories: humanCalories,
    petCalories: petCalories,
    totalCalories: totalCalories,
    waterRate: Math.round(waterRate * 100) / 100,
    perPersonWaterRate: Math.round(perPersonWaterRate * 100) / 100,
    electrolytes: electrolytes,
    foodKg: foodKg,
    protein: protein,
    warning: warning,
    resupply: {
      numLegs: numLegs,
      waterPerLegL: Math.round(waterPerLeg * 10) / 10,
      foodPerLegKg: Math.round(foodPerLeg * 100) / 100,
      waterCarryCapacityL: Math.round(waterCarryCap * 10) / 10,
      foodCarryCapacityKg: Math.round(foodCarryCap * 100) / 100,
      legsNeedingResupply: resupplyLegs,
      totalResupplyPoints: resupplyLegs.length
    }
  };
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
 * How many forecast days this trip actually covers — the same window
 * GearPackCore reads, so both scan the same rows instead of one spanning a
 * 7-day forecast for a 1-day trip (which would size water for a week-long
 * heatwave the user will never walk in).
 */
function _tripForecastDayCount(draft) {
  if (!draft) return 0;
  if (draft.durationSource === 'overnight' || draft.tripType === 'overnight') return 2;
  var nights = Math.round(Number(draft.nights) || 0);
  if (nights > 0) return nights + 1;
  var days = Number(draft.durationDays) || 0;
  if (days > 0) return Math.max(1, Math.ceil(days));
  var hrs = Number(draft.durationHours) || 0;
  if (hrs > 0) return Math.max(1, Math.ceil(hrs / 24));
  return 0;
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
        var wanted = _tripForecastDayCount(draft);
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
function resolveTripTempC(draft, opts) {
  opts = opts || {};
  draft = draft || {};
  if (typeof draft.tempC === 'number' && !isNaN(draft.tempC)) return draft.tempC;
  if (typeof draft.temperature === 'number' && !isNaN(draft.temperature)) return draft.temperature;
  if (!opts.weatherPrimary && typeof draft.temperature === 'string') {
    var tempMap = { cool: 12, mild: 22, warm: 30, hot: 35 };
    var lower = draft.temperature.toLowerCase();
    if (typeof tempMap[lower] === 'number') return tempMap[lower];
    var num = parseFloat(draft.temperature);
    if (!isNaN(num)) return num;
  }
  // The trip's worst hour across the whole route, BEFORE the origin's current
  // temperature: `current.temp` is NOW and only where the trailhead is, which
  // is the narrower question. Order matters — an origin reading would
  // otherwise always win and this band would never be reached.
  var worstHour = resolveTripWorstHourC(draft);
  if (worstHour != null) return worstHour;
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
 * Read the user's profile body weight (td_user_profile.weight, kg — the
 * canonical weight picker in the Profile panel) or null when unset.
 */
function _profileUserWeight() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('td_user_profile');
    if (!raw) return null;
    var profile = JSON.parse(raw);
    var w = profile && profile.weight;
    if (w === undefined || w === null || w === '') return null;
    var n = toNumber(w, 0);
    return n > 0 ? clamp(n, 35, 200) : null;
  } catch (_) { /* malformed profile — fall through */ }
  return null;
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
  if (draft.duration !== undefined && draft.duration !== null && draft.duration !== '') {
    var explicit = toNumber(draft.duration, 0);
    if (explicit > 0) durationHrs = explicit;
  }
  if (durationHrs === null) {
    if (draft.durationDays === undefined || draft.durationDays === null || draft.durationDays === '') {
      durationHrs = DEFAULTS.duration;
    } else {
      var days = toNumber(draft.durationDays, DEFAULTS.duration / 8);
      durationHrs = days < 1 ? 3 : clamp(Math.round(days * 8), 1, 12);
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
  var userWeight = _profileUserWeight() || toNumber(draft.userWeight, DEFAULTS.userWeight);
  return normalizeScenario({
    duration: durationHrs,
    activity: activity,
    intensity: intensity,
    temperature: temperature,
    userWeight: userWeight,
    participants: draft.participants
  });
}

/**
 * Read the trip designer draft (the same td_shell_designer_draft key the
 * planner and the Gear Pack use) and map it to a real-data scenario via
 * tripDraftScenario. Returns the DEFAULTS scenario when no usable draft
 * exists, so consumers always get a bounded scenario.
 */
function readTripDraftScenario() {
  var draft = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') draft = parsed;
      }
    }
  } catch (_) { /* malformed JSON — fall back to defaults */ }
  return tripDraftScenario(draft);
}

/**
 * Derive the Gear Pack's AUTO consumable rows from a scenario result —
 * Water Carry, Food Rations and Electrolyte Tabs — as plain pack items the
 * checklist renders like any other consumable row. `t(key, fallback)` is an
 * optional i18n lookup; when omitted the English fallbacks are used. The
 * returned rows carry `_derivedHydration: true` so the pack can mark them
 * AUTO and keep them out of persisted checklist storage.
 */
function deriveHydrationRows(result, t) {
  t = t || function (key, fallback) { return fallback; };
  if (!result) return [];
  var rows = [];
  if (result.totalWater > 0) {
    rows.push({
      name: t('widget.gearPack.waterCarry', 'Water Carry') + ' ' + result.totalWater.toFixed(1) + 'L',
      item: t('widget.gearPack.waterCarry', 'Water Carry'),
      weight: Math.round(result.totalWater * 1000),
      category: 'Cook & Hydration',
      // Carried water is a BOTTLE role, filed under its own sub: without a
      // subcategory the row fell through to the accessory caption
      // ("Accessory · Detail") and rendered flat inside the Cook group.
      subcategory: 'Cook & Hydration>Hydration',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'water',
      _badge: 'auto'
    });
  }
  if (result.foodKg > 0) {
    rows.push({
      name: t('widget.gearPack.foodRations', 'Food Rations') + ' ' + result.foodKg.toFixed(2) + 'kg',
      item: t('widget.gearPack.foodRations', 'Food Rations'),
      weight: Math.round(result.foodKg * 1000),
      category: 'Cook & Hydration',
      // Plan-computed rations file under Food (the canonical Cook &
      // Hydration sub that already exists in the taxonomy) — not the
      // legacy Nutrition label, so the row renders beside other Food items.
      subcategory: 'Cook & Hydration>Food',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'food',
      _badge: 'auto'
    });
  }
  if ((result.electrolytes || 0) > 0) {
    rows.push({
      name: t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs') + ' x' + result.electrolytes,
      item: t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'),
      weight: Math.round(result.electrolytes * 5),
      category: 'Cook & Hydration',
      // Electrolytes travel with Water Carry under Hydration (same
      // water-planning family), so they file the same way.
      subcategory: 'Cook & Hydration>Hydration',
      weightType: 'consumable',
      _derivedHydration: true,
      _hydKey: 'electrolytes',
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
    legs: rs.legsNeedingResupply.map(function (leg) {
      return {
        leg: leg.leg,
        waterL: leg.waterNeededL,
        foodKg: leg.foodNeededKg,
        waterShortfallL: leg.waterShortfallL,
        foodShortfallKg: leg.foodShortfallKg
      };
    })
  };
}

export { DEFAULTS, ACTIVITIES, INTENSITIES, TEMPERATURES, DEFAULT_TRIP_TEMP_C, toNumber, clamp, normalizeScenario, calculateScenario, tripDraftScenario, readTripDraftScenario, deriveHydrationRows, resolveTripTempC, resolveTripWorstHourC, resupplySummary, DEFAULT_WATER_CARRY_L, DEFAULT_FOOD_CARRY_KG, LEG_DAYS_MAX };
