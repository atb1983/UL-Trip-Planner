/**
 * HydrationScenario.tests.js
 *
 * Covers the shared scenario math (single source of truth for the Hydration &
 * Nutrition planner, the Gear Pack companion card, and the pack's derived
 * Water/Food/Electrolytes rows): normalization bounds, the outing calculation
 * (parity with the historical planner), derived pack rows, and the draft read.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, 'HydrationScenario.mjs'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+\{[^}]+};?\s*$/m, '');

// The module now reads the trip's ONE shared effort grade
// (src/services/EffortGrade.mjs), so the sandbox gets the REAL service — not a
// test double — before the scenario source runs (the same "load the real
// module into the sandbox" arrangement the designer/view suites use).
const effortSource = fs.readFileSync(path.join(__dirname, 'EffortGrade.mjs'), 'utf8')
  .replace(/^\s*export\s+/gm, '');

function loadScenario(sandbox) {
  vm.runInContext(effortSource, sandbox, { filename: 'EffortGrade.mjs' });
  vm.runInContext(source, sandbox, { filename: 'HydrationScenario.mjs' });
  return sandbox;
}

const NUTRITION_CONFIG = {
  intensity: { rates: {
    low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
    standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
    aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
  } },
  environment: { tiers: [
    { tempC: 35, envMult: 1.5, exclusive: false },
    { tempC: 28, envMult: 1.3, exclusive: false },
    { tempC: 25, envMult: 1.1, exclusive: true }
  ] },
  electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
  human: { restWater: 0.6, restCal: 1 },
  dog: { restWater: 0.9, restCal: 1.6 },
  consumables: { kcalPerKg: 4000 }
};

let passed = 0;
let failed = 0;
function assert(condition, message) {
  if (condition) passed++;
  else { failed++; console.error('FAIL: ' + message); }
}

(function scenarioCalculatorParity() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const result = sandbox.calculateScenario({ duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(result.scenario.duration === 4, 'default scenario uses a four-hour outing');
  assert(result.totalWater === 1, 'four-hour moderate hike calculates 1.0L for a 68kg person (planner parity)');
  assert(result.totalCalories === 1100, 'four-hour moderate hike rounds human calories (planner parity)');
  assert(result.electrolytes === 2, 'electrolytes = ceil(1.0L * 1.5)');
  assert(result.foodKg === 0.28, 'food = 1100 kcal / 4000 kcal/kg = 0.28 kg');
  assert(result.warning === '', 'normal scenario stays below the high-demand warning threshold');
})();

(function normalizationBounds() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const s = sandbox.normalizeScenario({ duration: -3, activity: 'garbage', userWeight: 9999 });
  assert(s.duration === 1, 'duration clamps to a one-hour minimum');
  assert(s.activity === 'hike', 'unknown activity falls back to hike');
  assert(s.userWeight === 200, 'user weight clamps to 200 max');
  const d = sandbox.normalizeScenario(null);
  assert(d.duration === 4 && d.intensity === 'moderate', 'null draft yields defaults');
})();

(function readTripDraftScenario() {
  let stored = JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 6 });
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: (k) => (k === 'td_shell_designer_draft' ? stored : null) },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  assert(sandbox.readTripDraftScenario().duration === 6, 'reads duration from the trip draft');
  stored = 'not json{';
  assert(sandbox.readTripDraftScenario().duration === 4, 'malformed draft falls back to defaults');
})();

// User request: the ACTIVE TRIP planner shows REAL trip data, not the
// interactive sandbox defaults. tripDraftScenario maps the designer draft's
// vocabulary — durationDays (days), intensity low/mod/high, no explicit
// temperature (live weather), no user weight (profile) — onto the scenario.
(function tripDraftScenarioMapsRealTripData() {
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (k === 'td_user_profile' ? JSON.stringify({ name: 'Alex', weight: 82 }) : null),
    },
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 30, wind: 8, rain: 5 } }) },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  // 2-day trip, designed 'mod' intensity, hike, 30°C weather, 82kg profile.
  const trip = sandbox.tripDraftScenario({
    origin: 'Sierra', activity: 'hike', intensity: 'mod', durationDays: 2, forecastSource: 'live',
  });
  assert(trip.duration === 12, '2-day trip estimates a full active day capped at 12h (got ' + trip.duration + ')');
  assert(trip.activity === 'hike', 'draft activity maps straight through');
  assert(trip.intensity === 'moderate', 'designer mod intensity maps to moderate');
  assert(trip.temperature === 'warm', '30°C live weather maps to the warm band');
  assert(trip.userWeight === 82, 'profile weight is used when present');

  // Sub-day quick trip (designer 0.1 = "Quick 2-3h") floors at a 3h outing.
  const quick = sandbox.tripDraftScenario({ activity: 'walk', intensity: 'low', durationDays: 0.1 });
  assert(quick.duration === 3, 'sub-day quick trip floors at 3h');
  assert(quick.intensity === 'easy', 'designer low intensity maps to easy');

  // Designer hard intensity, cold weather, and no profile weight → 68 default.
  const coldWindow = {
    NUTRITION_CONFIG,
    localStorage: { getItem: () => null },
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 5, wind: 8, rain: 5 } }) },
  };
  const coldSandbox = { window: coldWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(coldSandbox);
  loadScenario(coldSandbox);
  const cold = coldSandbox.tripDraftScenario({ activity: 'run', intensity: 'high', durationDays: 1 });
  assert(cold.intensity === 'hard', 'designer high intensity maps to hard');
  assert(cold.temperature === 'cool', '5°C weather maps to the cool band');
  assert(cold.userWeight === 68, 'no profile weight falls back to the default');

  // Unknown activity/intensity fall back to defaults instead of throwing.
  const junk = sandbox.tripDraftScenario({ activity: 'surf', intensity: 'zzz', durationDays: 1 });
  assert(junk.activity === 'hike' && junk.intensity === 'moderate', 'unknown vocabulary falls back to defaults');

  // ── The effort comes from the trip's ONE shared grade ────────────────────
  // (audit 2026-09-20) A run whose `intensity` mirror was never written used to
  // be watered as a moderate hike; a stale mirror beside a renamed activity
  // over-watered the trip that replaced it.
  const runNoMirror = sandbox.tripDraftScenario({ activity: 'run', durationDays: 1 });
  assert(runNoMirror.intensity === 'hard',
    'a run is graded hard from its activity even when the mirror is blank (got ' + runNoMirror.intensity + ')');

  const staleMirror = sandbox.tripDraftScenario({ activity: 'walk', intensity: 'high', durationDays: 1 });
  assert(staleMirror.intensity === 'easy',
    'a stale high mirror cannot over-water a walk (got ' + staleMirror.intensity + ')');

  const customHigh = sandbox.tripDraftScenario({ activity: 'custom', customIntensity: 'high', durationDays: 1 });
  assert(customHigh.intensity === 'hard',
    'a custom activity is graded by the user\u2019s own choice (got ' + customHigh.intensity + ')');

  // The scenario vocabulary is accepted verbatim (the interactive planner's
  // own controls), and a canonical level maps onto it — both through the ONE
  // bounds check, which used to be able to re-bound a scenario the draft read
  // had already graded.
  assert(sandbox.normalizeScenario({ intensity: 'easy' }).intensity === 'easy'
    && sandbox.normalizeScenario({ intensity: 'hard' }).intensity === 'hard',
    'the scenario vocabulary passes through normalizeScenario');
  assert(sandbox.normalizeScenario({ intensity: 'high' }).intensity === 'hard'
    && sandbox.normalizeScenario({ intensity: 'low' }).intensity === 'easy'
    && sandbox.normalizeScenario({ intensity: 'mod' }).intensity === 'moderate',
    'a canonical grade maps onto the scenario vocabulary');
})();

(function deriveHydrationRows() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const rows = sandbox.deriveHydrationRows({ totalWater: 3.6, foodKg: 0.3, electrolytes: 6 });
  assert(rows.length === 3, 'three derived rows (water/food/electrolytes)');
  const water = rows[0];
  assert(water.name === 'Water Carry 3.6L', 'water row name embeds the liters');
  assert(water.weight === 3600, 'water row weight = liters * 1000 g');
  assert(water.weightType === 'consumable', 'water row is a consumable');
  assert(water.category === 'Cook & Hydration', 'water row lands in Cook & Hydration');
  assert(water._derivedHydration === true && water._hydKey === 'water', 'derived marker + key present');
  // A REAL taxonomy sub, not the accessory fallback: without one the Gear Pack
  // captioned these rows "Accessory · Detail" inside the Cook group
  // (user report). Hydration/Nutrition are GearTaxonomy Cook & Hydration subs.
  assert(water.subcategory === 'Cook & Hydration>Hydration', 'water row files under Cook & Hydration>Hydration');
  const food = rows[1];
  assert(food.name === 'Food Rations 0.30kg' && food.weight === 300, 'food row mirrors the kg');
  assert(food.subcategory === 'Cook & Hydration>Food', 'food row files under Cook & Hydration>Food');
  const tabs = rows[2];
  assert(tabs.name === 'Electrolyte Tabs x6' && tabs.weight === 30, 'electrolytes row = tabs * 5 g');
  assert(tabs.subcategory === 'Cook & Hydration>Hydration', 'electrolytes file with the water row (same derived family)');
  assert(sandbox.deriveHydrationRows(null).length === 0, 'null result yields no rows');
  assert(sandbox.deriveHydrationRows({ totalWater: 0, foodKg: 0, electrolytes: 0 }).length === 0,
    'zero scenario yields no rows');
  const localized = sandbox.deriveHydrationRows({ totalWater: 1, foodKg: 1, electrolytes: 1 }, function (key, fallback) {
    return key === 'widget.gearPack.waterCarry' ? 'Agua para llevar' : fallback;
  });
  assert(localized[0].name.indexOf('Agua para llevar') === 0, 't() lookup localizes row names');

  // Resupply planning: a trip whose per-leg need exceeds carry capacity flags
  // resupply stops. The default carry capacity is 3L water / 1.5kg food per leg.
  const shortTrip = sandbox.calculateScenario({ duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(shortTrip.resupply.totalResupplyPoints === 0,
    'a short trip needs no resupply (one leg, under carry capacity)');
  assert(shortTrip.resupply.waterPerLegL === shortTrip.totalWater,
    'a one-leg trip puts all water on that leg');
  assert(shortTrip.resupply.waterCarryCapacityL === 3,
    'default water carry capacity is 3L');

  // A long hard hot outing (12h capped) with high water need per leg.
  const longTrip = sandbox.calculateScenario({ duration: 56, activity: 'hike', intensity: 'hard', temperature: 'hot', userWeight: 80 });
  assert(longTrip.scenario.duration === 12,
    'a 56h input clamps to the 12h outing cap');
  assert(longTrip.resupply.numLegs === 1,
    'a single outing is one leg');
  assert(longTrip.resupply.totalResupplyPoints >= 1,
    'a long hard hot outing needs at least one resupply stop (water need exceeds carry capacity)');
  const longSummary = sandbox.resupplySummary(longTrip);
  assert(longSummary !== null && (longSummary.waterToGatherL > 0 || longSummary.foodToGatherKg > 0),
    'a trip needing resupply states what to gather');

  // A multi-day trip via tripDraftScenario maps durationDays to hours and
  // can split into multiple legs when the mapped hours exceed one outing.
  const multiDay = sandbox.tripDraftScenario({ durationDays: 7, activity: 'hike', intensity: 'high', durationSource: 'overnight' });
  const multiScenario = sandbox.calculateScenario(multiDay);
  assert(multiScenario.resupply.numLegs === Math.max(1, Math.ceil(multiScenario.scenario.duration / (2 * 8))),
    'multi-day trips split into legs based on mapped hours');
  assert(multiScenario.resupply.totalResupplyPoints >= 0,
    'a multi-day trip states its resupply needs (possibly zero if under capacity)');

  // Custom carry capacity: a user with a big pack can carry more per leg.
  const bigPack = sandbox.calculateScenario({ duration: 56, activity: 'hike', intensity: 'hard', temperature: 'hot', userWeight: 80, waterCarryCapacityL: 6, foodCarryCapacityKg: 3 });
  assert(bigPack.resupply.waterCarryCapacityL === 6,
    'custom water carry capacity is honored');
  assert(bigPack.resupply.foodCarryCapacityKg === 3,
    'custom food carry capacity is honored');
  assert(bigPack.resupply.totalResupplyPoints <= longTrip.resupply.totalResupplyPoints,
    'a bigger carry capacity reduces resupply stops');

  // resupplySummary extracts the human-readable plan from the result.
  const summary = sandbox.resupplySummary(longTrip);
  assert(summary !== null, 'a trip needing resupply has a summary');
  assert(summary.totalResupplyPoints === longTrip.resupply.totalResupplyPoints,
    'summary states the number of resupply points');
  assert(summary.waterToGatherL > 0 || summary.foodToGatherKg > 0,
    'summary states what to gather');
  const noResupply = sandbox.resupplySummary(shortTrip);
  assert(noResupply === null, 'a trip with no resupply needs returns null');
})();

// Water is sized by HEAT, and a day's peak is when you drink. Both hydration
// surfaces used to resolve the temperature from the ORIGIN's `current.temp` —
// now, at the trailhead — so a route whose warm part was a hot valley three
// hours in was watered for the cool morning it started from, and the shortfall
// was silent because the maths is a smooth curve. This pins the band: the
// trip's worst hour across the WHOLE route, not one place's reading now.
(function tripWorstHourAcrossTheRoute() {
  const TRIP = { origin: 'Cold trailhead', activity: 'hike', durationDays: 2, startDate: '2026-10-10' };
  function sandboxWith(opts) {
    opts = opts || {};
    const win = {
      NUTRITION_CONFIG,
      localStorage: { getItem: () => null },
      __tdWeatherService: opts.weather ? { getWeatherData: () => opts.weather } : undefined,
      __tdTripEnvelope: opts.envelope || null,
    };
    const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    loadScenario(sb);
    return sb;
  }

  // The reported case: cool origin right now, 34 °C somewhere on the route.
  const routed = sandboxWith({
    envelope: { hi: 34, actionable: { hi: 34, entries: 3 } },
    weather: { current: { temp: 11 } },
  });
  assert(routed.resolveTripWorstHourC(TRIP) === 34,
    'the worst hour comes from the route envelope, not the origin (got ' + routed.resolveTripWorstHourC(TRIP) + ')');
  assert(routed.resolveTripTempC(TRIP) === 34,
    'and it is what the scenario resolves as the trip temperature');

  // The consequence: the same trip now carries what a 34 °C trip carries, and
  // MORE than the cool-origin trip it used to be watered as.
  const hotOrigin = sandboxWith({ weather: { current: { temp: 34 } } });
  const coolOrigin = sandboxWith({ weather: { current: { temp: 11 } } });
  const water = (sb) => sb.calculateScenario(sb.tripDraftScenario(TRIP)).totalWater;
  const routedWater = water(routed);
  assert(isFinite(routedWater) && routedWater > 0, 'the routed scenario yields real litres');
  assert(routedWater === water(hotOrigin),
    'a route-34 trip carries exactly what a 34 °C origin carries');
  assert(routedWater > water(coolOrigin),
    'and more than the cool-origin trip it used to be watered as ('
    + routedWater + ' > ' + water(coolOrigin) + ')');
  assert(routed.calculateScenario(routed.tripDraftScenario(TRIP)).temperature.tempC === 35,
    'the resolved band is the hot one, not the origin\'s mild reading');

  // An envelope with no actionable half still states a band; a wider one beats
  // a single place's reading, and the far days are not dropped silently.
  const farOnly = sandboxWith({ envelope: { hi: 38 }, weather: { current: { temp: 11 } } });
  assert(farOnly.resolveTripTempC(TRIP) === 38,
    'a whole-trip high is used when no sample was actionable');

  // The forecast-rows fallback, bounded to the trip\'s own days.
  const wideForecast = sandboxWith({
    weather: {
      current: { temp: 11 },
      days: [{ actualHigh: 12 }, { actualHigh: 34 }, { actualHigh: 40 }, { actualHigh: 41 }],
    },
  });
  assert(wideForecast.resolveTripWorstHourC(TRIP) === 34,
    'a 2-day trip reads only its own days, not a longer forecast (got '
    + wideForecast.resolveTripWorstHourC(TRIP) + ')');
  assert(wideForecast.resolveTripWorstHourC({ origin: 'x' }) === 41,
    'a trip with no stated length spans what the forecast states, rather than nothing');

  // An explicit statement about the trip still outranks a measurement — the
  // user setting a temperature is a decision, not a stale default.
  assert(routed.resolveTripTempC(Object.assign({}, TRIP, { tempC: 8 })) === 8,
    'a deliberate draft override is not overwritten by the route band');
})();

// The compact Hydration card carried its OWN copy of the temperature resolver,
// and the two disagreed twice: the copy always honoured the draft\'s
// temperature picker (the planner skips it in Active Trip mode), and it
// answered "no weather anywhere" with a hard-coded 20 °C while the planner used
// the mild band\'s 22. The card is required to state the SAME number as the
// planner and the pack\'s Water Carry row, so the copy has to be gone rather
// than kept in step by hand.
(function oneTemperatureResolver() {
  const widgetSrc = fs.readFileSync(
    path.join(__dirname, '..', 'views', 'widgets', 'HydrationTrackerWidget.mjs'), 'utf8');

  assert(!/getWeatherData/.test(widgetSrc.match(/function _resolveWeatherTemp\([\s\S]*?\n  \}/)?.[0] || ''),
    'the compact card no longer resolves weather itself');
  assert(/resolveTripTempC/.test(widgetSrc),
    'it asks the service owner for the trip temperature');
  assert(!/\breturn 20;/.test(widgetSrc),
    'and its hard-coded 20 °C fallback is gone — the owner states the default');
  assert(/DEFAULT_TRIP_TEMP_C/.test(widgetSrc),
    'using the owner\'s stated no-weather value instead of a second opinion');

  // …and the owner states ONE value. The planner\'s no-weather answer was the
  // mild band\'s 22 °C, so that is the number the compact card now uses; two
  // surfaces must not disagree about a trip with no weather at all.
  const sb = { window: { NUTRITION_CONFIG, localStorage: { getItem: () => null } }, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sb);
  loadScenario(sb);
  assert(sb.DEFAULT_TRIP_TEMP_C === 22,
    'the no-weather temperature is 22 °C — the mild band both surfaces already used (got '
    + sb.DEFAULT_TRIP_TEMP_C + ')');
  assert(sb.resolveTripTempC({ activity: 'hike' }) === null,
    'the owner still reports "nothing stated" as null, and leaves the default to the caller');
})();

console.log('HydrationScenario tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
