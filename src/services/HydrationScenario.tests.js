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
  // The altitude tiers the engine reads (fixtures/ config carries the same
  // shape); a scenario that states no elevation keeps the 1.0 multiplier.
  altitude: { tiers: [
    { altitudeM: 4000, altMult: 1.25, exclusive: false },
    { altitudeM: 2500, altMult: 1.10, exclusive: false }
  ] },
  environment: { tiers: [
    { tempC: 35, envMult: 1.5, exclusive: false },
    { tempC: 28, envMult: 1.3, exclusive: false },
    { tempC: 25, envMult: 1.1, exclusive: true }
  ] },
  // The day-distribution block as the fixture ships it. The engine falls back to
  // the same numbers when a config omits it, so declaring it here keeps these
  // tests honest about the values the shipped app actually plans with.
  duration: {
    quickWindowMaxHrs: 6,
    quickWindowActiveOffsetHrs: 1,
    dayWindowMaxHrs: 18,
    dayWindowActiveMaxHrs: 10,
    overnightActiveHrsPerDay: 10,
    overnightRestHrsPerDay: 14,
    tripEdgeDayActiveHrs: 8
  },
  electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
  // The at-rest baselines as the fixture ships them, including the two OPTIONAL
  // refinement blocks. Declaring them here is what proves the fallback: none of
  // the pre-existing assertions in this file state a height/age/sex or a life
  // stage, so every one of them still has to produce the flat-rate numbers.
  human: {
    restWater: 0.6,
    restCal: 1,
    restModel: {
      mifflin: { weightCoef: 10, heightCoef: 6.25, ageCoef: 5, sexOffset: { male: 5, female: -161 }, hoursPerDay: 24 },
      adultMinAge: 18,
      minRestCalPerKgHr: 0.5,
      maxRestCalPerKgHr: 1.6
    }
  },
  dog: { restWater: 0.9, restCal: 1.6, stageFactors: { puppy: 1.5, adult: 1.0, senior: 0.85 } },
  consumables: { kcalPerKg: 4000 },
  // The measured per-km energy costs the route branch prices with (see the
  // fixture's block). Declared here so these tests exercise the shipped model.
  distanceCalories: {
    kcalPerKgKm: { run: 1.0, cycle: 0.35, hike: 0.6, walk: 0.5, fallback: 0.55 },
    kcalPerKgPer100mAscent: 0.9,
  },
};

let passed = 0;
let failed = 0;
function assert(condition, message) {
  if (condition) passed++;
  else { failed++; console.error('FAIL: ' + message); }
}

// The planner's stepped amounts are PLAN FIGURES, so the plan answer states
// them (user report 2026-11-22: the hydration card said "1,1 L" while the gear
// pack drew "Water Carry 4.4L"). The step lives in `td_hnp_plan_adjust`, which
// only the card read — the pack learned it from the planner panel's in-memory
// bridge, so with the planner closed one trip stated two amounts. `tripPlanResult`
// applies it now, which is why every surface gets one answer.
(function tripPlanStatesTheUsersSteppedAmounts() {
  const store = {
    'mission_deployed_at': '1700000000000',
    'td_hnp_frozen_plan': JSON.stringify({
      // A hand-written fixture must carry the CURRENT shape version, or it is
      // not a plan to quote at all (see FROZEN_PLAN_VERSION): this block is
      // about the stepped overlay, not about version handling.
      v: 7, deployStamp: 1700000000000, at: 1700000000000,
      result: { humanWater: 4.4, totalWater: 4.4, electrolytes: 6, foodKg: 0.8, cookWaterL: 0 },
    }),
    'td_hnp_plan_adjust': JSON.stringify({ 'trip:1': { water: 1.1 } }),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    MealLibrary: { surfaceTripKey: () => 'trip:1' },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const base = sandbox.frozenTripResult();
  assert(base && base.totalWater === 4.4,
    'precondition: the trip started on the engine\u2019s 4.4 L requirement');
  const plan = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(plan && plan.humanWater === 1.1 && plan.totalWater === 1.1,
    'the plan states the amount the user stepped, not the requirement (got '
      + JSON.stringify(plan && plan.totalWater) + ')');
  assert(plan.electrolytes === 6 && plan.foodKg === 0.8,
    'and leaves every figure the user did not touch alone');
  const rows = sandbox.deriveHydrationRows(plan);
  assert(rows[0] && rows[0].name === 'Water Carry 1.1L' && rows[0].weight === 1100,
    'so the row every surface draws is the stepped amount (got '
      + (rows[0] && rows[0].name) + ')');

  const twice = sandbox.applyPlanAdjust(plan, sandbox.readPlanAdjust());
  assert(twice.totalWater === 1.1 && twice.humanWater === 1.1,
    'applying the overlay twice changes nothing (the plan and the card cannot drift by re-reading)');

  // A trip that never stepped an amount keeps its plan's figure.
  delete store['td_hnp_plan_adjust'];
  const untouched = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(untouched && untouched.totalWater === 4.4,
    'with no step recorded the plan\u2019s own 4.4 L still stands (got '
      + JSON.stringify(untouched && untouched.totalWater) + ')');
})();

// THE STEPPED WATER IS THE LOAD THE RESUPPLY PLAN MEASURES (user report
// 2026-11-22: the resupply block "needs to be updated if I change"). The
// sandbox plan applied the step AFTER the engine ran, so the headline stated the
// new litres while the legs kept measuring the body's requirement — stepping
// Water Carry up produced no resupply advice at all, and the block went on
// saying "gather 0.3 L" whatever the row carried.
(function steppedWaterMovesTheResupplyPlan() {
  const store = {
    'td_hydration_scenario': JSON.stringify({ partySize: 1 }),
    // The step is the SANDBOX's (user instruction 2026-11-22: "save this in a
    // sandbox and never associated with a trip") — the bucket the panel writes
    // when there is no trip, not the trip's own `trip:1`.
    'td_hnp_plan_adjust': JSON.stringify({ 'sandbox:current': { water: 8 } }),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    MealLibrary: { surfaceTripKey: () => 'trip:1' },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const plan = sandbox.sandboxPlanResult();
  assert(plan && plan.humanWater === 8,
    'the sandbox plan states the stepped 8 L (got ' + JSON.stringify(plan && plan.humanWater) + ')');
  assert(plan.resupply.waterToCarryL === 8,
    'and the resupply legs are measured against that load, not the requirement (got '
      + (plan.resupply && plan.resupply.waterToCarryL) + ')');
  assert(plan.resupply.totalResupplyPoints === 1
    && plan.resupply.legsNeedingResupply[0].waterShortfallL === 5,
    'so 8 L against the 3 L cap is a 5 L stop (got '
      + JSON.stringify(plan.resupply && plan.resupply.legsNeedingResupply) + ')');

  // The control: the same sandbox with no step still fits, so the block is
  // evidence of the load rather than a warning that always fires.
  delete store['td_hnp_plan_adjust'];
  const plain = sandbox.sandboxPlanResult();
  assert(plain && plain.resupply.totalResupplyPoints === 0,
    'without a step the same scenario needs no stop (got '
      + JSON.stringify(plain && plain.resupply && plain.resupply.totalResupplyPoints) + ')');
})();

// THE SANDBOX AND A TRIP NEVER SHARE A STEP (user instruction 2026-11-22:
// "save this in a sandbox and never associated with a trip"). Both used to file
// the stepped amounts under the trip bucket, so a 70.9 L what-if became the
// starting plan of the next trip; the sandbox now has its own bucket, and each
// reader refuses the other's.
(function sandboxStepsAreNotTripSteps() {
  const store = {
    'td_hydration_scenario': JSON.stringify({ partySize: 1 }),
    'td_hnp_plan_adjust': JSON.stringify({ 'trip:1': { water: 3 }, 'sandbox:current': { water: 5 } }),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    MealLibrary: { surfaceTripKey: () => 'trip:1' },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const simPlan = sandbox.sandboxPlanResult();
  assert(simPlan && simPlan.humanWater === 5,
    'the sandbox states ITS stepped amount (5 L), not the trip\u2019s 3 L (got '
      + JSON.stringify(simPlan && simPlan.humanWater) + ')');

  const tripPlan = sandbox.tripPlanResult({ startDate: '2026-11-23', destination: 'Ridge' });
  assert(tripPlan && tripPlan.humanWater === 3,
    'and the trip states ITS own amount (3 L), not the sandbox\u2019s 5 L (got '
      + JSON.stringify(tripPlan && tripPlan.humanWater) + ')');

  // A trip's read never resolves the sandbox bucket, even when the store's
  // surface rule answers it for a not-yet-dated trip.
  assert(sandbox.readPlanAdjust({}, null, null).water === 3,
    'a default read answers the trip bucket');
  store['td_hnp_plan_adjust'] = JSON.stringify({ 'sandbox:current': { water: 5 } });
  window.MealLibrary = { surfaceTripKey: () => 'sandbox:current' };
  assert(sandbox.readPlanAdjust({}).water === null,
    'and refuses the sandbox bucket when no sandbox asked for it');

  // No dialled scenario = no sandbox plan at all, never zeros dressed as one.
  delete store['td_hydration_scenario'];
  assert(sandbox.sandboxPlanResult() === null,
    'with nothing dialled the sandbox answers null');
})();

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
  assert(s.duration === 0.5, 'duration clamps to a half-hour minimum');
  assert(s.activity === 'hike', 'unknown activity falls back to hike');
  assert(s.userWeight === 200, 'user weight clamps to 200 max');
  const d = sandbox.normalizeScenario(null);
  assert(d.duration === 4 && d.intensity === 'moderate', 'null draft yields defaults');
})();

// THE ROUTE'S OWN TIME BEATS THE WINDOW (user report 2026-11-19): a 15.1 km run
// in an 8h window was planned as eight hours of running — 6.4 L and 7,700 kcal
// for a 1–2h effort. The window is how long the user has; the effort is the
// route at its activity's pace.
(function routeMovingTimeBeatsTheWindow() {
  const routeHelpers = {
    // An associated saved route answers with its own profile label (a walk),
    // which the scenario must OVERRIDE with the trip's activity.
    resolveActiveRoute: (draft) => (draft && draft.routeId
      ? { activity: '', transportMode: 'walk', waypoints: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] }
      : null),
    computeRouteStats: () => ({ dist: 18, ascent: 0 }),
    routeElevationProfile: () => null,
    // The shared estimator's contract: seconds for the route at its pace.
    // `source: 'pace'` means no elevation profile, so a stated ascent is priced
    // with the same Naismith allowance the engine's model is built on.
    estimateRouteDurationSec: (route) => {
      const km = Number(route && route.distance) || 18;
      const kph = (route && route.activity === 'run') ? 9 : 5;
      return km > 0 ? { sec: Math.round((km / kph) * 3600), source: 'pace', estimated: true } : null;
    },
  };
  const load = () => {
    const window = { NUTRITION_CONFIG, RouteUiHelpers: routeHelpers, localStorage: { getItem: () => null } };
    const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sandbox);
    loadScenario(sandbox);
    return sandbox;
  };

  const run = load().tripDraftScenario({ activity: 'run', durationDays: 1, durationHours: 8, distance: 15.1 });
  assert(run.duration === 1.5, 'a 15.1 km run is planned for its ~1.5h moving time, not the 8h window (got ' + run.duration + ')');
  assert(Math.abs((run.activeHours || 0) - 1.5) < 0.05,
    'and the moving time is the ACTIVE time, not discounted again by the quick-outing offset (got ' + run.activeHours + ')');
  assert(run.distanceKm === 15.1, 'and the route\u2019s own length rides along for the calorie model (got ' + run.distanceKm + ')');

  const res = load().calculateScenario(run);
  assert(res.totalWater < 2, 'so the water is the run\u2019s, not the window\u2019s 6.4 L (got ' + res.totalWater + ')');
  assert(res.caloriesSource === 'distance', 'and the fuel is priced from the DISTANCE (got ' + res.caloriesSource + ')');
  // The distance price is still the measured cost; the 6.5 h this 8 h window
  // spends NOT running are added on top at the resting rate (see the day-out
  // baseline below), so the effort is asserted apart from the rest.
  const restKcal = res.people[0] ? res.people[0].restCalPerKgHr * res.people[0].weight * res.restHours : 0;
  assert(res.totalCalories - restKcal >= 900 && res.totalCalories - restKcal <= 1200,
    'a 15.1 km run burns the measured ~900\u20131,200 kcal, not 7,700 (got '
      + Math.round(res.totalCalories - restKcal) + ' kcal of effort, ' + Math.round(restKcal) + ' at rest)');

  // THE HOURS OUT, NOT JUST THE HOURS MOVING (user request 2026-11-21: "an 8h
  // day trip but only 1h of a walk ... we need a baseline of consumption of
  // kcals and water even if just resting"). A short walk inside a long day
  // rests the remainder instead of planning as if the body stopped with the
  // legs.
  const dayOut = load().tripDraftScenario({ activity: 'hike', durationDays: 1, durationHours: 8, distance: 8 });
  const dayOutRes = load().calculateScenario(dayOut);
  assert(dayOutRes.restHours > 0,
    'a short walk in a long day rests the rest of it (got ' + dayOutRes.restHours + 'h)');
  assert(Math.abs((dayOutRes.activeHours + dayOutRes.restHours) - 8) < 0.2,
    'and walking plus resting is the hours the trip occupies (got '
      + (dayOutRes.activeHours + dayOutRes.restHours) + 'h)');
  const walkOnly = load().calculateScenario(load().tripDraftScenario({ activity: 'hike', duration: 2, distance: 8 }));
  assert(dayOutRes.totalWater > walkOnly.totalWater,
    'so the day out drinks more than the same walk alone (got ' + dayOutRes.totalWater + 'L vs ' + walkOnly.totalWater + 'L)');
  assert(dayOutRes.totalCalories > walkOnly.totalCalories,
    'and eats more, because a body at rest still burns (got ' + dayOutRes.totalCalories + ' vs ' + walkOnly.totalCalories + ')');
  // The hourly figure is the SPAN's, not the moving time's: resting hours must
  // not inflate the rate a reader compares against.
  assert(dayOutRes.perPersonWaterRate < 0.5,
    'the "per hour" rate is spread over the whole day out (got ' + dayOutRes.perPersonWaterRate + ' L/h)');

  // ALTITUDE (`altitude.tiers` in the fixture): 3,000 m is the 2,500 m tier's
  // ×1.10 on the WATER demand; no stated elevation leaves the sea-level number.
  const seaLevel = load().calculateScenario(load().tripDraftScenario({ activity: 'hike', durationDays: 1, durationHours: 8, distance: 8 }));
  const highAlt = load().calculateScenario(load().tripDraftScenario({ activity: 'hike', durationDays: 1, durationHours: 8, distance: 8, altitudeM: 3000 }));
  assert(seaLevel.altitudeMultiplier === 1,
    'a trip with no stated elevation keeps the sea-level multiplier (got ' + seaLevel.altitudeMultiplier + ')');
  assert(highAlt.altitudeMultiplier === 1.1,
    'a 3,000 m trip reads the 2,500 m altitude tier (got ' + highAlt.altitudeMultiplier + ')');
  assert(Math.abs(highAlt.totalWater - seaLevel.totalWater * 1.1) < 0.15,
    'and drinks ×1.10 of the sea-level water (got ' + highAlt.totalWater + 'L vs ' + seaLevel.totalWater + 'L)');

  // A WINDOW LONGER THAN AN AWAKE DAY CONTAINS A NIGHT: a 24h window is not 21
  // awake hours of resting intake, it is an awake day plus sleep.
  const longWindow = load().calculateScenario(load().tripDraftScenario({ activity: 'hike', durationHours: 24, distance: 8 }));
  assert(longWindow.restHours < 16 && longWindow.restHours > 10,
    'the night is not charged as resting hours (got ' + longWindow.restHours + 'h, the old cap was 16)');

  // The same run with 300 m of climb: the distance price plus the climb cost.
  const climbed = load().tripDraftScenario({ activity: 'run', durationDays: 1, durationHours: 8, distance: 15.1, ascent: 300 });
  const climbedRes = load().calculateScenario(climbed);
  assert(climbedRes.totalCalories > res.totalCalories,
    'climbing adds energy on top of the distance (got ' + climbedRes.totalCalories + ' vs ' + res.totalCalories + ')');

  // Climb is priced: 900 m adds 1.5 h of Naismith time to the same 15.1 km.
  // Priced at the stub's run pace (9 km/h): 1.68h + 1.5h of Naismith climb = 3h.
  const hilly = load().tripDraftScenario({ activity: 'run', durationDays: 1, durationHours: 8, distance: 15.1, ascent: 900 });
  assert(hilly.duration === 3, '900 m of climb is priced into the route\u2019s time (got ' + hilly.duration + ')');

  // A ROUTE LONGER THAN THE WINDOW IS STATED, NOT DROPPED (user report
  // 2026-12-10: "10 h active inside a 12.3 h window" — the plan priced the day
  // model's ceiling while the basis printed it as the route's own figure, and
  // the route's estimate had been discarded for running past the window).
  const over = load().tripDraftScenario({ activity: 'hike', durationDays: 1, durationHours: 2, routeId: 'r-over' });
  assert(over.routeEstimateHours > over.duration,
    'the route\u2019s own estimate rides on the scenario even when the window overrides it (got '
      + over.routeEstimateHours + 'h against a ' + over.duration + 'h window)');
  assert(over.routeEstimateKm === 18, 'with the route\u2019s own length (got ' + over.routeEstimateKm + ')');
  assert(over.routePriced === false, 'and the priced hours are marked as the model\u2019s, not the route\u2019s');
  const overRes = load().calculateScenario(over);
  assert(overRes.routeEstimateHours > 0 && overRes.routePriced === false,
    'the result echoes both facts for the basis dialog');
  assert(overRes.caloriesSource === 'rate',
    'and the calories say they are rate-priced (got ' + overRes.caloriesSource + ')');
  const inside = load().tripDraftScenario({ activity: 'hike', durationDays: 1, durationHours: 8, distance: 18, routeId: 'r-inside' });
  assert(inside.routePriced === true && inside.distanceKm === 18,
    'a route that fits the window is the one that prices the effort');

  // A SAVED ROUTE is priced at the TRIP's activity, not the route's own label:
  // 18 km as a run is 2h, not the 3.5h a walking profile would answer.
  const saved = load().tripDraftScenario({ routeId: 'r1', activity: 'run', durationDays: 1, durationHours: 8 });
  assert(saved.duration === 2, 'a saved route is priced at the trip\u2019s activity (got ' + saved.duration + ')');
  assert(saved.distanceKm === 18, 'and its own length is read when the draft states none (got ' + saved.distanceKm + ')');

  // No route figures: the window still decides, and nothing pretends otherwise.
  const noRoute = load().tripDraftScenario({ activity: 'run', durationDays: 1, durationHours: 8 });
  assert(noRoute.duration === 8, 'a draft with no distance keeps its window (got ' + noRoute.duration + ')');
  assert(!noRoute.activeHours, 'and states no route-priced effort');
  assert(load().calculateScenario(noRoute).caloriesSource === 'rate',
    'a draft with no route keeps the hourly calorie model');

  // A multi-day trip keeps the day model; an explicit duration is honoured.
  const multi = load().tripDraftScenario({ activity: 'hike', durationDays: 2, distance: 30 });
  assert(multi.duration === 12, 'a multi-day trip keeps its day model (got ' + multi.duration + ')');
  const stated = load().tripDraftScenario({ activity: 'run', duration: 6, distance: 15.1 });
  assert(stated.duration === 6, 'an explicitly stated duration is honoured (got ' + stated.duration + ')');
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

// THE PLAN FREEZES WHEN THE TRIP STARTS (user request 2026-11-21): the waters
// and food a trip started with are the recommendation every surface reads, so a
// draft that moves mid-trip cannot split the planner from the gear checklist.
(function frozenTripPlan() {
  const memory = new Map();
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  assert(sandbox.frozenTripResult() === null, 'a trip that has not started freezes no plan');
  assert(sandbox.freezeTripResult({ totalWater: 3 }) === false,
    'and nothing can be frozen without a deploy stamp');

  store.setItem('mission_deployed_at', String(Date.now()));
  assert(sandbox.frozenTripResult() === null, 'a started trip with no snapshot falls back to the live plan');
  const started = sandbox.deriveHydrationRows({ totalWater: 1.6, humanWater: 1.2, electrolytes: 2, foodKg: 0.5, humanFoodKg: 0.4 });
  assert(sandbox.freezeTripResult(sandbox.resultFromRows(started)) === true, 'the first paint freezes the plan');
  const frozen = sandbox.frozenTripResult();
  assert(frozen && frozen.totalWater === 1.6,
    'the frozen water is the water the trip started with (got ' + (frozen && frozen.totalWater) + ')');
  assert(sandbox.freezeTripResult({ totalWater: 9 }) === false,
    'a later paint cannot move the recommendation');
  const rows = sandbox.deriveHydrationRows(frozen);
  const byKey = (k) => rows.filter((r) => r._hydKey === k)[0] || {};
  assert(byKey('water').weight === 1200,
    'the pack row states the frozen human water (got ' + byKey('water').weight + ')');
  assert(byKey('petWater').weight === 400,
    'the animals share survives the split (got ' + byKey('petWater').weight + ')');
  assert(byKey('electrolytes').weight === 10,
    'tabs come back as tabs (got ' + byKey('electrolytes').weight + ')');
  assert(byKey('petFood').weight === 100,
    'pet food comes back as grams (got ' + byKey('petFood').weight + ')');

  // A NEW trip carries a new deploy stamp, so the previous plan is not its plan.
  store.setItem('mission_deployed_at', String(Date.now() + 60000));
  assert(sandbox.frozenTripResult() === null, 'a new deploy stamp ignores the previous trip plan');

  // A v1 SNAPSHOT IS INCOMPLETE (user report 2026-11-22): it held only the four
  // pack amounts, so it stated "0.4 L / — kcal" beside the card's 1.1 L. It is
  // ignored, and the trip re-freezes a complete plan on its next paint.
  const stampNow = String(Date.now() + 120000);
  store.setItem('mission_deployed_at', stampNow);
  store.setItem('td_hnp_frozen_plan', JSON.stringify({
    deployStamp: Number(stampNow), at: Date.now(), result: { totalWater: 0.3, humanWater: 0.3, electrolytes: 2 },
  }));
  assert(sandbox.frozenTripResult() === null, 'an unversioned (v1) snapshot is not a plan to quote');
  assert(sandbox.freezeTripResult({ totalWater: 1.1, totalCalories: 1000 }) === true,
    'so the next paint records a complete plan');
  const stored = JSON.parse(store.getItem('td_hnp_frozen_plan'));
  assert(Number(stored.v) === Number(sandbox.FROZEN_PLAN_VERSION),
    'the new snapshot carries the current shape version (got ' + stored.v + ')');
  assert(sandbox.frozenTripResult().totalCalories === 1000, 'and its calories survive');
})();

// A CREATED TRIP IS PRICED ON ITS OWN FORECAST, NOT ON THE PICKER'S BAND
// (user report 2026-12-11, the calculation basis beside the environment banner:
// "why if for the trip I got 12º degrees here? … the later is wrong"). A band
// states its own midpoint, so the saved `temperature: 'cool'` priced the trip at
// 12 °C while its own window read 0–8 °C — and the basis printed the midpoint as
// the weather.
(function aTripPricesItsOwnForecast() {
  const DRAFT = {
    created: true, origin: 'Ciudad Real', destination: 'Ciudad Real',
    activity: 'hike', durationDays: 1, durationHours: 11.2,
    startDate: '2026-12-11', startTime: '20:23', temperature: 'cool',
  };
  function sandboxWith(envelope) {
    const win = {
      NUTRITION_CONFIG,
      localStorage: { getItem: () => null },
      __tdTripEnvelope: envelope || null,
    };
    const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
    vm.createContext(sb);
    loadScenario(sb);
    return sb;
  }

  const trip = sandboxWith({ hi: 8, actionable: { hi: 8, entries: 2 } });
  const plan = trip.tripPlanResult(DRAFT, null, {});
  assert(plan && Number(plan.sourceTemperatureC) === 8,
    'the trip\u2019s plan states the reading it priced (got '
      + (plan && plan.sourceTemperatureC) + ')');
  assert(Number(plan.temperatureC) === 12,
    'while the band keeps its own midpoint — the band is what sets the multiplier (got '
      + (plan && plan.temperatureC) + ')');
  assert(Number(plan.temperatureMultiplier) === 1,
    'and a cool reading adds no heat adjustment (got ' + (plan && plan.temperatureMultiplier) + ')');

  // The DASHBOARD's what-if keeps the picker: there is no trip window, so the
  // saved band is the only condition the reader stated.
  const sim = trip.calculateScenario(trip.tripDraftScenario(DRAFT));
  assert(Number(sim.sourceTemperatureC) === 12 && Number(sim.temperatureC) === 12,
    'the simulator prices the band the reader chose (got '
      + sim.sourceTemperatureC + ' / ' + sim.temperatureC + ')');

  // A band with no forecast behind it still has an answer: the midpoint.
  const bare = sandboxWith(null);
  const barePlan = bare.tripPlanResult(DRAFT, null, {});
  assert(Number(barePlan.temperatureC) === 12 && Number(barePlan.sourceTemperatureC) === 12,
    'with no forecast the band\u2019s midpoint is stated, and it is not invented as weather');
})();

// A SNAPSHOT IS BOUND TO THE TRIP THAT FROZE IT (user instruction 2026-12-11:
// "can you make sure the hydration & nutrition plugin doesn't include data from
// any other trips or simulator for when we create trips or resume trips?").
// `td_hnp_frozen_plan` is ONE record, proven until now by a deploy stamp and the
// window it priced — and the next trip down a familiar walk is the same window,
// so a NEW trip quoted the LAST trip's water, food and tabs as its own
// recommendation. The trip's creation time is the identity the stepped amounts
// already carry (`planAdjustKey`), so the snapshot records it.
(function aSnapshotBelongsToOneTrip() {
  const PLAN = {
    totalWater: 1.9, humanWater: 1.6, petWater: 0.3,
    electrolytes: 4, foodKg: 0.6, humanFoodKg: 0.5, petFoodKg: 0.1, tripDays: 1,
  };
  const draft = () => ({
    created: true, createdAt: '2026-12-11T20:02:26.724Z', origin: 'Ciudad Real',
    activity: 'hike', durationDays: 1, durationHours: 4, distance: 6, ascent: 200,
  });
  const memory = new Map([['td_shell_designer_draft', JSON.stringify(draft())]]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: store,
    tdReadCreatedDraft() { return JSON.parse(memory.get('td_shell_designer_draft') || 'null'); },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  store.setItem('mission_deployed_at', String(Date.now()));

  // A LEGACY RECORD (no id) TAKEN BEFORE THIS TRIP EXISTED is not its plan.
  store.setItem('td_hnp_frozen_plan', JSON.stringify({
    v: sandbox.FROZEN_PLAN_VERSION, deployStamp: Number(store.getItem('mission_deployed_at')),
    at: Date.parse('2026-12-11T19:00:00.000Z'), windowDays: 1, result: PLAN,
  }));
  assert(sandbox.frozenTripResult() === null,
    'a snapshot taken before the trip was created is not its starting plan');

  assert(sandbox.freezeTripResult(PLAN) === true, 'the trip records its own plan');
  const recorded = JSON.parse(store.getItem('td_hnp_frozen_plan'));
  assert(recorded.tripId === '2026-12-11T20:02:26.724Z',
    'the snapshot names the trip that took it (got ' + recorded.tripId + ')');
  assert(sandbox.frozenTripResult() && sandbox.frozenTripResult().totalWater === 1.9,
    'so resuming THAT trip still quotes its plan');

  // A NEW TRIP OF THE SAME SHAPE — the normal next walk — must not inherit it.
  memory.set('td_shell_designer_draft', JSON.stringify(Object.assign(draft(), {
    createdAt: '2026-12-11T21:30:00.000Z',
  })));
  assert(sandbox.frozenTripResult() === null,
    'a new trip of the same activity, days and distance does not inherit the previous plan');
  assert(sandbox.freezeTripResult(PLAN) === true,
    'and the new trip records its OWN plan, rather than being refused');
  assert(JSON.parse(store.getItem('td_hnp_frozen_plan')).tripId === '2026-12-11T21:30:00.000Z',
    'the record moved to the new trip');
})();

// A SNAPSHOT A PRE-GATE BUILD FROZE FROM THE SIMULATION IS NOT THIS TRIP'S PLAN
// (user report 2026-11-22, after restarting the app: the checklist "shows those
// dashboard simulator data" — Pet Water 41.4L, Water Carry 70.9L, Electrolyte
// Tabs x142). A snapshot OUTLIVES the build that wrote it, so the gate that
// stops a new sandbox freeze cannot unsay a stored one: the shape version does,
// and the trip re-derives the plan from its own draft on the next paint.
(function aSimulationFrozenByAnOlderBuildIsNotQuoted() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4,
      distance: 6, ascent: 200,
    })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const stamp = String(Date.now());
  store.setItem('mission_deployed_at', stamp);
  store.setItem('td_hnp_frozen_plan', JSON.stringify({
    v: 2, deployStamp: Number(stamp), at: Date.now(),
    // The dashboard's dialled what-if: four people, two pets, seven days.
    result: {
      totalWater: 70.9, humanWater: 29.5, petWater: 41.4,
      electrolytes: 142, foodKg: 6.96, humanFoodKg: 5.2, petFoodKg: 1.76,
    },
  }));
  assert(sandbox.frozenTripResult() === null,
    'a v2 snapshot is not a plan to quote, whatever it holds');
  // The CALLER states the meals' water (`opts.cookWaterL`), because this is the
  // answer that gets recorded as the trip's plan — see the rule above.
  const plan = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(plan && plan.totalWater > 0 && plan.totalWater < 10,
    'the trip states the plan its own draft asks for (got '
      + JSON.stringify(plan && plan.totalWater) + ')');
  assert(Number(plan.electrolytes) < 142 && Number(plan.foodKg) < 6.96,
    'and none of the simulator\u2019s figures survive it');
  // The READ ITSELF records it now (see `tripPlanResult`): the first answer a
  // deployed trip states is its plan, so a resumed trip cannot be re-derived
  // from conditions that moved in the meantime.
  assert(sandbox.frozenTripResult() && sandbox.frozenTripResult().totalWater === plan.totalWater,
    'the trip\u2019s own plan is recorded by the answer that stated it');
  assert(sandbox.freezeTripResult(plan) === false,
    'so a later paint cannot move the recommendation');

  // …AND THE ROW BUILDER REFUSES THE SIMULATOR'S FIGURES BY ITSELF (user report
  // 2026-11-22, again: the Active Trip drew "Water Carry 70.9L"). A trip's
  // carry has a ceiling no pack exceeds, so a plan handed in from the dashboard
  // — by a snapshot, a stepped amount or an announcement — cannot become a
  // checklist row whatever path it takes.
  const simRows = sandbox.deriveHydrationRows({
    totalWater: 70.9, humanWater: 29.5, petWater: 41.4,
    electrolytes: 142, foodKg: 6.96, humanFoodKg: 5.2, petFoodKg: 1.76,
  });
  assert(simRows.length === 0, 'a simulation-sized carry derives NO pack rows (got '
    + JSON.stringify(simRows.map((r) => r.name)) + ')');
  const tripRows = sandbox.deriveHydrationRows({
    totalWater: 2.2, humanWater: 2, petWater: 0.2,
    electrolytes: 4, foodKg: 1.1, humanFoodKg: 1, petFoodKg: 0.1,
  });
  assert(tripRows.length === 4, 'while a trip-sized plan still derives all four rows (got '
    + JSON.stringify(tripRows.map((r) => r.name)) + ')');
  assert(tripRows[0].name === 'Water Carry 2.0L', 'and states the litres it was given');
})();

// A ONE-DAY DRAFT THAT STATES ITS HOURS STATES ITS WINDOW (user report
// 2026-11-22): the designer writes `durationDays: 1` beside `durationHours`
// (08:00 → 17:34 is 9.57). Reading the placeholder 1 as 8h dropped an hour and a
// half of the outing, and with it the rest water that window carries — a 10 km
// day out planned 0.4 L where the same trip on its route planned 1.1 L.
(function singleDayDurationHoursIsTheWindow() {
  const window = {
    NUTRITION_CONFIG,
    RouteUiHelpers: {
      resolveActiveRoute: () => null,
      computeRouteStats: () => ({ dist: 10, ascent: 300 }),
      routeElevationProfile: () => null,
      estimateRouteDurationSec: () => ({ sec: 2.2 * 3600, source: 'pace' }),
    },
    localStorage: { getItem: () => null },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const day = sandbox.tripDraftScenario({
    activity: 'hike', durationDays: 1, durationHours: 9.57, distance: 10, ascent: 300,
  });
  assert(day.windowHours === 9.5,
    'the stated hours are the window (got ' + day.windowHours + ')');
  const result = sandbox.calculateScenario(day);
  assert(result.restHours > 6,
    'the hours not walked are REST, not time the body stopped (got ' + result.restHours + ')');
  assert(result.humanWater > 0.9,
    'so the plan carries the whole day’s water, not the walking half (got ' + result.humanWater + ')');

  // A MULTI-DAY trip keeps the day model: its day count is the shape, and its
  // `durationHours` is the first day's span, not the trip's window.
  const multi = sandbox.tripDraftScenario({
    activity: 'hike', durationDays: 3, durationHours: 9.57, distance: 40, ascent: 1200,
  });
  assert(multi.duration !== 9.5, 'a 3-day trip is not replanned as one 9.5 h outing');
})();

// ONE ANSWER FOR EVERY SURFACE (user request 2026-11-22): `tripPlanResult` is
// the frozen plan a started trip recommends, else the engine on the trip draft.
// The Active Trip chips, the Trip Dialer's water cell, the Water Radar and the
// journal prefill used to recompute the engine themselves and could state a
// different trip total than the planner and the pack.
(function tripPlanResultIsTheOneAnswer() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 6 })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const live = sandbox.tripPlanResult();
  const direct = sandbox.calculateScenario(sandbox.readTripDraftScenario());
  assert(live && live.totalWater === direct.totalWater,
    'before the trip starts, the plan is the engine on the trip draft (got '
      + (live && live.totalWater) + ' vs ' + direct.totalWater + ')');

  store.setItem('mission_deployed_at', String(Date.now()));
  assert(sandbox.freezeTripResult({ totalWater: 4.2, humanWater: 3.8 }) === true,
    'precondition: the started trip records its plan');
  const plan = sandbox.tripPlanResult();
  assert(plan && plan.totalWater === 4.2,
    'a started trip states the frozen plan, not a live recomputation (got '
      + (plan && plan.totalWater) + ')');

  // The draft moving mid-trip changes nothing: that is the whole point of the
  // freeze, and it is the answer every caller of this function now receives.
  store.setItem('td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'run', duration: 12, temperature: 32 }));
  const afterEdit = sandbox.tripPlanResult();
  assert(afterEdit && afterEdit.totalWater === 4.2,
    'a mid-trip draft edit cannot move the plan the trip states (got '
      + (afterEdit && afterEdit.totalWater) + ')');
})();

// A DEPLOYED TRIP CAN BE RE-PLANNED ON PURPOSE (user request 2026-11-22): the
// freeze keeps the recommendation steady mid-trip, but it must not make a
// corrected engine unreachable for a trip already running. One explicit act
// re-derives the plan and rewrites this trip's snapshot — the deploy stamp is
// untouched, so the snapshot still belongs to THIS trip.
(function recalculateTripPlanRefreshesTheFreeze() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6, ascent: 200 })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  assert(sandbox.recalculateTripPlan() === null,
    'a trip that has not started has no frozen plan to recalculate');

  const live = sandbox.calculateScenario(sandbox.readTripDraftScenario());
  store.setItem('mission_deployed_at', String(Date.now()));
  assert(sandbox.freezeTripResult(live) === true, 'precondition: the started trip froze its plan');
  const stamp = store.getItem('mission_deployed_at');

  // The engine's numbers are corrected (a longer, harder day), and the freeze
  // would normally keep the trip on the old figure forever.
  store.setItem('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 9,
    distance: 24, ascent: 1400, intensity: 'high',
  }));
  const corrected = sandbox.recalculateTripPlan();
  assert(corrected && corrected.totalWater > live.totalWater,
    'the recalculated plan is the engine\'s current answer (got '
      + (corrected && corrected.totalWater) + ' vs ' + live.totalWater + ')');
  assert(sandbox.frozenTripResult().totalWater === corrected.totalWater,
    'the snapshot holds the recalculated plan');
  assert(sandbox.tripPlanResult().totalWater === corrected.totalWater,
    'tripPlanResult states the recalculated plan');
  assert(store.getItem('mission_deployed_at') === stamp,
    'recalculating does not re-stamp the deploy (the snapshot stays this trip\'s)');

  // A new trip still ignores the previous snapshot.
  store.setItem('mission_deployed_at', String(Date.now() + 60000));
  assert(sandbox.frozenTripResult() === null,
    'a new deploy still ignores the recalculated snapshot');
})();

// A GUESSED PARTY IS NEVER RECORDED AS THE TRIP'S PLAN (user report 2026-11-30:
// "after restarting … my packed and confirmed hydration and nutrition elements
// [were] replaced with … simulated … items"). A resumed trip whose draft has
// not landed yet states no crew, so the resolver prices the WHOLE roster — and
// the first `tripPlanResult` used to freeze that figure into the trip.
(function aGuessedPartyIsNeverFrozen() {
  const memory = new Map([
    ['mission_deployed_at', String(Date.now())],
    ['td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6, ascent: 200,
    })],
    ['crew_explorers_list', JSON.stringify([
      { memberId: 'm1', name: 'Ana', weight: 70 },
      { memberId: 'm2', name: 'Bo', weight: 75 },
      { memberId: 'm3', name: 'Cy', weight: 68 },
    ])],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  assert(sandbox.tripRunning() === true, 'precondition: the trip is running');

  const guessed = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(guessed && guessed.totalWater > 0,
    'the trip still states a plan (got ' + JSON.stringify(guessed && guessed.totalWater) + ')');
  assert(store.getItem('td_hnp_frozen_plan') == null,
    'but a plan whose party the draft never stated is NOT recorded as the trip\'s');

  // The draft states its party → the plan it answers IS the trip's, and it is
  // the party's figure rather than the whole roster's.
  memory.set('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6, ascent: 200, crew: 'solo',
  }));
  const solo = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(solo && solo.totalWater > 0, 'a stated party still answers a plan');
  const frozen = sandbox.frozenTripResult();
  assert(frozen && frozen.totalWater === solo.totalWater,
    'and THAT is the figure the trip records ('
      + JSON.stringify(frozen && frozen.totalWater) + ' L vs the guessed party of '
      + JSON.stringify(guessed && guessed.totalWater) + ' L)');
})();

// A SIMULATION IS NEVER A TRIP'S PLAN (user instruction 2026-11-22: "never carry
// the dashboard hydration simulation data into the active trip"). The dialled
// dashboard scenario has ONE home — `sandboxPlanResult` — which refuses while a
// trip runs and MARKS what it answers, so even a caller that forgets the surface
// gate cannot freeze a simulation as the trip's recommendation.
(function theSandboxNeverAnswersForATrip() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6, ascent: 200 })],
    ['td_hydration_scenario', JSON.stringify({ activity: 'run', intensity: 'hard', temperature: 'hot', resupplyDays: 1 })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const dash = sandbox.sandboxPlanResult();
  assert(dash && dash.totalWater > 0,
    'with no trip the sandbox answers (got ' + JSON.stringify(dash && dash.totalWater) + ')');
  assert(dash._sandbox === true, 'and MARKS what it answered, so no freeze can adopt it');
  assert(sandbox.freezeTripResult(dash) === false, 'nothing freezes without a deploy stamp');

  store.setItem('mission_deployed_at', String(Date.now()));
  assert(sandbox.sandboxPlanResult() === null, 'a running trip has no sandbox to answer for');
  assert(sandbox.sandboxScenario() === null, '…neither the raw scenario');
  const live = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(live && live.totalWater > 0,
    'while the trip states its own plan (got ' + JSON.stringify(live && live.totalWater) + ')');
  assert(!live._sandbox, 'which is not marked as a simulation');

  // …AND A MARKED RESULT IS REFUSED EVEN WHEN IT IS HANDED OVER DIRECTLY.
  const marked = Object.assign({}, live);
  Object.defineProperty(marked, '_sandbox', { value: true });
  assert(sandbox.freezeTripResult(marked) === false, 'the snapshot refuses a simulation');
  const kept = sandbox.frozenTripResult();
  assert(kept && kept.totalWater === live.totalWater && kept._sandbox !== true,
    'so the trip keeps its OWN plan — the answer that stated it, never the simulation');
  assert(sandbox.freezeTripResult(live) === false,
    'and a second snapshot cannot overwrite the first answer');
})();

// A SANDBOX SCENARIO NEVER REACHES A TRIP THROUGH THE CARD'S OWN BRANCH either:
// `sandboxScenario` is the resolver the compact card asks, and it refuses on the
// same terms as the plan answer above.
(function sandboxScenarioRefusesWhileATripRuns() {
  const memory = new Map([
    ['td_hydration_scenario', JSON.stringify({ activity: 'run', temperature: 'hot' })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  assert(sandbox.tripRunning() === false, 'precondition: no trip is running');
  assert(sandbox.sandboxScenario({}) && sandbox.sandboxScenario({}).temperature === 'hot',
    'the dialled scenario is the answer with no trip');
  memory.set('td_shell_mode', 'deployed');
  assert(sandbox.tripRunning() === true, 'the shell mode is enough to know a trip runs');
  assert(sandbox.sandboxScenario({}) === null, 'and then the sandbox is not asked at all');
})();

// CARRY LIMITS ARE A SETTING (user request 2026-11-22): the user sets how much
// water and food they can carry at once — a leg that needs more is what triggers
// the resupply plan — and either axis can be UNLIMITED, in which case it never
// triggers one.
(function carryLimitsDriveTheResupplyPlan() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', durationDays: 4, durationHours: 8, distance: 60, ascent: 2000 })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const defaults = sandbox.readCarryLimits();
  assert(defaults.waterL === 3 && defaults.foodKg === 1.5,
    'a user who never set them carries the engine\'s defaults (got ' + JSON.stringify(defaults) + ')');

  const capped = sandbox.calculateScenario(sandbox.readTripDraftScenario());
  assert(capped.resupply.waterCarryCapacityL === 3,
    'precondition: the plan measures against the default 3 L');

  // A TIGHTER CAP is the user's own statement about their bag.
  const tight = sandbox.writeCarryLimits({ waterL: 2 });
  assert(tight.waterL === 2 && tight.foodKg === 1.5, 'the written cap reads back, and the other axis is kept');
  const tightPlan = sandbox.calculateScenario(sandbox.readTripDraftScenario());
  assert(tightPlan.resupply.waterCarryCapacityL === 2,
    'the engine measures the legs against the user\'s cap (got ' + tightPlan.resupply.waterCarryCapacityL + ')');
  assert(tightPlan.resupply.totalResupplyPoints >= capped.resupply.totalResupplyPoints,
    'and a tighter bag cannot ask for fewer restock stops');

  // UNLIMITED: no water cap, so water never triggers a stop or a shortfall.
  const open = sandbox.writeCarryLimits({ waterL: null });
  assert(open.waterL === null, 'null is the stored "unlimited"');
  const openPlan = sandbox.calculateScenario(sandbox.readTripDraftScenario());
  assert(openPlan.resupply.waterCarryCapacityL === null, 'the summary states no water cap');
  assert(openPlan.resupply.waterUnlimited === true, 'and says why');
  assert(openPlan.resupply.legsNeedingResupply.every((l) => !(l.waterShortfallL > 0)),
    'no leg is short of water');
  assert(openPlan.resupply.foodCarryCapacityKg === 1.5, 'while food keeps its own cap');

  // Untrusted / broken state is bounded, never adopted.
  memory.set('td_hnp_carry_limits', JSON.stringify({ waterL: 999, foodKg: -4 }));
  const bounded = sandbox.readCarryLimits();
  assert(bounded.waterL === 20, 'an out-of-range cap is clamped (got ' + bounded.waterL + ')');
  assert(bounded.foodKg === null, 'a negative cap is "no limit", never "carry nothing"');
  memory.set('td_hnp_carry_limits', 'not json{');
  const broken = sandbox.readCarryLimits();
  assert(broken.waterL === 3 && broken.foodKg === 1.5, 'malformed state reads as the defaults');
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

  // Sub-day trip: its OWN hours, not a flat 3h outing (user report 2026-11-18:
  // a 17h overnight was planned as a 3h walk). 0.1 day ≈ 2h; 17/24 ≈ 17h.
  const quick = sandbox.tripDraftScenario({ activity: 'walk', intensity: 'low', durationDays: 0.1 });
  assert(quick.duration === 2.5, 'a sub-day draft keeps its own hours in half-hour steps (0.1 day ≈ 2.5h, got ' + quick.duration + ')');
  assert(quick.intensity === 'easy', 'designer low intensity maps to easy');
  const overnight17 = sandbox.tripDraftScenario({ activity: 'walk', durationDays: 17 / 24, durationSource: 'overnight' });
  assert(overnight17.duration === 17, 'a 17h overnight window maps to 17h (got ' + overnight17.duration + ')');
  const quickHours = sandbox.tripDraftScenario({ activity: 'walk', durationHours: 2.4 });
  assert(quickHours.duration === 2.5, 'a draft stating only hours uses them, to the nearest half hour (got ' + quickHours.duration + ')');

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
  // A run is the promoted top tier (EffortGrade veryHigh → scenario veryHard);
  // the activity owns the grade, so the mirror saying 'high' does not lower it.
  assert(cold.intensity === 'veryHard', 'a run is graded veryHard, whatever the mirror says');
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
  assert(runNoMirror.intensity === 'veryHard',
    'a run is graded veryHard from its activity even when the mirror is blank (got ' + runNoMirror.intensity + ')');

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

// ── The day model (overnight / multi-day trips) ─────────────────────────────
// A trip that states its LENGTH in DAYS is walked per day: part-day edges
// (tripEdgeDayActiveHrs), full days between (overnightActiveHrsPerDay walking +
// overnightRestHrsPerDay resting), each a 24h clock. Nobody walks 24h, and a
// week's water and food are NOT one 12h outing — which is what the mapping used
// to collapse every multi-day draft into, because the scenario vocabulary caps
// its hours at 12.
(function overnightTripsAreWalkedPerDay() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const calc = (draft) => sandbox.calculateScenario(sandbox.tripDraftScenario(draft));

  // A DAY HIKE is untouched: 8h of walking, no rest hours, one day, 2.7L.
  const day = calc({ durationDays: 1, activity: 'hike' });
  assert(day.tripDays === 1, 'a one-day draft is one day (got ' + day.tripDays + ')');
  assert(day.activeHours === 8 && day.restHours === 0,
    'a day hike walks its 8h window and rests none of it (got ' + day.activeHours + 'h + ' + day.restHours + 'h)');
  assert(day.totalWater === 2.7 && day.totalCalories === 3000,
    'and its numbers are the planner-parity ones (got ' + day.totalWater + 'L / ' + day.totalCalories + ' kcal)');

  // A SHORT WALK IN A LONG DAY DRINKS ALL DAY (user report 2026-11-23: a 1 h
  // walk inside a ~11 h day planned 0.5 L for the whole outing — "dangerously
  // low for a full day out without resupply"). The route prices the EFFORT; the
  // window prices the SPAN, so the hours not walked are REST at the resting
  // rate. The window used to be stated only when a route shortened the effort,
  // so a draft that priced its route and stated its own window carried no rest
  // hours at all. Route pricing needs the route helpers, so this case builds
  // its own sandbox with them.
  (function aShortWalkInALongDayDrinksAllDay() {
    const window = {
      NUTRITION_CONFIG,
      RouteUiHelpers: {
        resolveActiveRoute: () => null,
        computeRouteStats: () => ({ dist: 3.8, ascent: 0 }),
        routeElevationProfile: () => null,
        estimateRouteDurationSec: () => ({ sec: 1.1 * 3600, source: 'pace' }),
      },
      localStorage: { getItem: () => null },
    };
    const sb = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    loadScenario(sb);

    const walk = sb.tripDraftScenario({ durationDays: 1, durationHours: 11, activity: 'hike', distance: 3.8 });
    assert(walk.duration === 1, 'the route prices the EFFORT (1 h of walking, got ' + walk.duration + ' h)');
    assert(walk.windowHours === 11, 'and the draft\u2019s own window rides the scenario (got ' + walk.windowHours + ' h)');
    const longDay = sb.calculateScenario(walk);
    assert(longDay.activeHours === 1 && longDay.restHours === 10,
      'so the hours not walked are rest (got ' + longDay.activeHours + 'h active + ' + longDay.restHours + 'h rest)');
    assert(longDay.humanWater > 0.6,
      'an 11 h day out costs more than its one walking hour (got ' + longDay.humanWater + ' L)');
    // …and the window is what adds it: the same plan without its span is the
    // walk alone, which is the figure the report called dangerously low.
    const walkOnly = sb.calculateScenario(Object.assign({}, walk, { windowHours: 0 }));
    assert(walkOnly.humanWater < longDay.humanWater,
      'the window is what states the rest of the day (walk only ' + walkOnly.humanWater
        + ' L vs day out ' + longDay.humanWater + ' L)');
  })();

  // A LONG DAY OUT HAS A WATER FLOOR (user report 2026-11-23: 0.5 L "is
  // dangerously low for a full day out without resupply"). The rates price
  // EFFORT, so a short walk in a long day lands near the walk's litres; a single
  // day of six or more awake hours plans at least the configured floor per
  // person. The floor never lowers a figure, and a config that states none is
  // unchanged — which is what keeps every other suite's numbers stable.
  (function aLongDayOutHasAWaterFloor() {
    const floorConfig = Object.assign({}, NUTRITION_CONFIG, {
      human: Object.assign({}, NUTRITION_CONFIG.human, {
        minAwakeDayWaterL: 1.5, minAwakeDayHours: 6,
      }),
    });
    const flooredWindow = { NUTRITION_CONFIG: floorConfig, localStorage: { getItem: () => null } };
    const floored = { window: flooredWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(floored);
    loadScenario(floored);
    const longDay = floored.calculateScenario(
      floored.tripDraftScenario({ durationDays: 1, durationHours: 11, activity: 'hike' }));
    assert(longDay.humanWater >= 1.5,
      'an 11 h day out plans at least the floor (got ' + longDay.humanWater + ' L)');
    const quick = floored.calculateScenario(
      floored.tripDraftScenario({ durationDays: 1, durationHours: 1.5, activity: 'hike' }));
    assert(quick.humanWater < 1.5,
      'a quick outing is priced by its effort, not the floor (got ' + quick.humanWater + ' L)');

    const plainWindow = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
    const plain = { window: plainWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(plain);
    loadScenario(plain);
    const unfloored = plain.calculateScenario(
      plain.tripDraftScenario({ durationDays: 1, durationHours: 11, activity: 'hike' }));
    const flooredSame = floored.calculateScenario(
      floored.tripDraftScenario({ durationDays: 1, durationHours: 11, activity: 'hike' }));
    assert(Math.abs(unfloored.humanWater - flooredSame.humanWater) < 0.05,
      'a figure already above the floor is unchanged by it (no floor ' + unfloored.humanWater
        + ' L vs floor ' + flooredSame.humanWater + ' L)');
  })();

  // THE ANIMALS' SHARES ARE READ FROM THE PLAN THAT STATES THEM (user report
  // 2026-11-23: "still not showing the pet water separated row" — the pack drew
  // Pet Food 0.02kg and no Pet Water). A plan whose AGGREGATE lost the pets'
  // litres (a total rounded to one decimal, a human figure stepped up to the
  // whole carry, a snapshot that published only the totals) still carries the
  // per-animal figures the engine priced. The split reads them instead of
  // reporting zero animals' water under a plan that plainly has a dog in it.
  (function theAnimalsSharesAreReadFromThePlanThatStatesThem() {
    const sb = { window: { NUTRITION_CONFIG, localStorage: { getItem: () => null } }, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    loadScenario(sb);
    // The shape the report measured: 0.4 L of people's water with the total lost,
    // a 0.02 kg Pet Food row, and a 12 kg dog priced at 0.1 L.
    const lost = {
      totalWater: 0.4, humanWater: 0.4, electrolytes: 1,
      foodKg: 0.13, humanFoodKg: 0.11,
      pets: [{ id: 'sora', weight: 12, waterL: 0.1, calories: 100 }],
    };
    const split = sb.splitConsumables(lost);
    assert(split.petWaterL === 0.1,
      'the aggregate lost the animals\u2019 litres; their own shares state 0.1 L (got ' + split.petWaterL + ')');
    const names = sb.deriveHydrationRows(lost, (k, f) => f).map((r) => r.name);
    assert(names.indexOf('Pet Water 0.1L') !== -1,
      'so the pack draws the separated Pet Water row beside Pet Food (got ' + JSON.stringify(names) + ')');
    const petRow = sb.deriveHydrationRows(lost, (k, f) => f).filter((r) => r._hydKey === 'petWater')[0];
    assert(!!petRow && petRow.category === 'Companion' && petRow.weight === 100,
      'filed with the animal gear at the stated weight (got ' + JSON.stringify(petRow && [petRow.category, petRow.weight]) + ')');

    // IT CANNOT INVENT ANIMALS: a result with no `pets` and no stated share keeps
    // the remainder rule, so a solo trip still has no Pet Water.
    const solo = sb.splitConsumables({ totalWater: 0.4, humanWater: 0.4 });
    assert(solo.petWaterL === 0,
      'without animals the animals\u2019 share stays 0 (got ' + solo.petWaterL + ')');

    // …and the snapshot that could not state them is retired, so the trip
    // re-derives instead of quoting the loss forever.
    assert(sb.FROZEN_PLAN_VERSION === 7,
      'the frozen plan version moved to 7 (got ' + sb.FROZEN_PLAN_VERSION + ')');
  })();

  // A RE-STATEMENT MUST NOT DELETE AN ANIMAL THE PLAN RECORDS (user report
  // 2026-12-03: "when I pack something … some of the elements of the list
  // disappeared" — the plan band lost its Pet Water row and kept Pet Food).
  // Stepping the people's water re-stated the plan as `total - human` for the
  // animals, which is exactly 0 once the human figure IS the carry; the freeze
  // then stored that zero as the trip's plan, so every later paint drew the
  // animals' food and none of their water. Both writers read the share the plan
  // states now, and a snapshot that still lost it is not quotable.
  (function aRestatementNeverDeletesTheAnimals() {
    const memory = new Map();
    const store = {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => memory.set(k, String(v)),
      removeItem: (k) => memory.delete(k),
    };
    const sb = { window: { NUTRITION_CONFIG, localStorage: store }, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
    vm.createContext(sb);
    loadScenario(sb);

    // The plan states the people's 0.4 L, the animals' own 0.1 L, and no
    // `petWater` aggregate — the shape a snapshot publishes when the totals
    // rounded the animals away.
    const plan = {
      humanWater: 0.4, totalWater: 0.4, electrolytes: 1,
      foodKg: 0.13, humanFoodKg: 0.12,
      pets: [{ weight: 12, waterL: 0.1 }],
    };
    const stepped = sb.applyPlanAdjust(plan, { water: 0.3 });
    assert(stepped.petWater === 0.1,
      'the animals keep their own 0.1 L when the people step their carry (got ' + stepped.petWater + ')');
    assert(Math.abs(stepped.totalWater - 0.4) < 0.001,
      'and the total still adds both shares up (got ' + stepped.totalWater + ')');
    const names = sb.deriveHydrationRows(stepped, (k, f) => f).map((r) => r.name);
    assert(names.indexOf('Pet Water 0.1L') !== -1,
      'so the plan band still draws the Pet Water row after a step (got ' + JSON.stringify(names) + ')');
    // Idempotent: the same step again changes nothing (the walked-in path).
    const twice = sb.applyPlanAdjust(stepped, { water: 0.3 });
    assert(twice.petWater === 0.1 && Math.abs(twice.totalWater - 0.4) < 0.001,
      'and re-applying it is a no-op (got ' + JSON.stringify([twice.petWater, twice.totalWater]) + ')');

    // A SNAPSHOT THAT KEPT THE ANIMALS' FOOD AND LOST THEIR WATER is refused, so
    // the trip re-derives a complete plan instead of quoting the loss.
    const stamp = Date.now();
    store.setItem('mission_deployed_at', String(stamp));
    const snap = (result) => store.setItem(sb.FROZEN_PLAN_KEY, JSON.stringify({
      v: sb.FROZEN_PLAN_VERSION, deployStamp: stamp, at: 1, result,
    }));
    snap({ humanWater: 0.3, petWater: 0, totalWater: 0.3, foodKg: 0.02, humanFoodKg: 0.01 });
    assert(sb.frozenTripResult() === null,
      'a snapshot with the animals\u2019 food and none of their water is not a plan to quote');
    snap({ humanWater: 0.3, petWater: 0.1, totalWater: 0.4, foodKg: 0.02, humanFoodKg: 0.01 });
    assert(sb.frozenTripResult() && sb.frozenTripResult().petWater === 0.1,
      'a complete snapshot is still the trip\u2019s plan');
    // A snapshot that states the animals only as the REMAINDER (its two totals)
    // is still whole — the subtraction carries them.
    snap({ humanWater: 0.3, totalWater: 0.4, foodKg: 0.02, humanFoodKg: 0.01 });
    assert(sb.frozenTripResult() && sb.frozenTripResult().totalWater === 0.4,
      'a snapshot whose remainder states the animals is still quotable');
    // A trip with no animals states no animal food, so absence is not a loss.
    snap({ humanWater: 0.3, petWater: 0, totalWater: 0.3, foodKg: 0.12 });
    assert(sb.frozenTripResult() && sb.frozenTripResult().totalWater === 0.3,
      'and a solo trip keeps its snapshot');
    // …and such a plan is never RECORDED in the first place: a row-built
    // recommendation that lost the animals cannot become the trip's plan.
    store.removeItem(sb.FROZEN_PLAN_KEY);
    assert(sb.freezeTripResult({ humanWater: 0.3, totalWater: 0.3, foodKg: 0.02, humanFoodKg: 0.01 }) === false,
      'a plan with the animals\u2019 food and none of their water is never frozen');
    assert(sb.freezeTripResult({ humanWater: 0.3, totalWater: 0.4, foodKg: 0.02, humanFoodKg: 0.01 }) === true,
      'while one whose remainder states them is');
  })();

  // A LONG DAY OUT HAS A WATER FLOOR FOR THE DOG TOO, IN THE DOG'S OWN UNIT (user
  // request 2026-11-23: "give dogs a species-aware water floor for long days
  // out"). The human floor is litres PER PERSON — 1.5 L is a large dog's whole
  // day and a terrier's week — so giving it to an animal would plan for a dog
  // that is not on the trip. Water need scales with body mass, so the dog's
  // floor is millilitres per KILOGRAM of the animal's own weight, on the same
  // terms otherwise: a single day of six or more awake hours, a floor and never
  // a reduction, and each animal carries its own figure.
  (function aLongDayOutHasASpeciesAwareDogFloor() {
    const dogFloorConfig = Object.assign({}, NUTRITION_CONFIG, {
      dog: Object.assign({}, NUTRITION_CONFIG.dog, {
        minAwakeDayMlPerKg: 45, minAwakeDayHours: 6,
      }),
    });
    const run = (config, scenario) => {
      const sb = { window: { NUTRITION_CONFIG: config, localStorage: { getItem: () => null } }, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
      vm.createContext(sb);
      loadScenario(sb);
      return sb.calculateScenario(scenario);
    };
    const dog = (kg) => ({ id: 'sora-' + kg, name: 'Sora', type: 'pet', weight: kg, selected: true });
    // A REST-HEAVY DAY: one walking hour inside an eleven-hour outing, which is
    // the shape the per-hour rates answer worst — they price the walk, not the
    // ten hours the animal is still panting, drinking and eating.
    const longDay = (config, kg, extra) => run(config, Object.assign({
      duration: 11, activeHours: 1, activity: 'hike', intensity: 'low', temperature: 'mild', userWeight: 68,
      participants: [dog(kg)],
    }, extra || {}));

    const plainSmall = longDay(NUTRITION_CONFIG, 8);
    assert(plainSmall.petWater < 0.4,
      'precondition: with no floor stated the 8 kg dog plans under 0.4 L for the day (got ' + plainSmall.petWater + ')');
    const flooredSmall = longDay(dogFloorConfig, 8);
    assert(flooredSmall.petWater === 0.4,
      'the floor lifts an 8 kg dog to 45 ml/kg, rounded UP to the printed 0.1 L (got ' + flooredSmall.petWater + ')');
    assert(flooredSmall.pets[0].waterL === 0.4,
      'and the animal\u2019s own share is the floored figure, not only the total (got ' + flooredSmall.pets[0].waterL + ')');

    // SPECIES-AWARE, not per head: the floor follows the animal's weight, so two
    // dogs on the same trip get two different floors — and neither is the
    // person's.
    const flooredBig = longDay(dogFloorConfig, 32);
    assert(flooredBig.petWater === 1.5,
      'a 32 kg dog gets its own floor, scaled to its own kg (got ' + flooredBig.petWater + ')');
    assert(flooredSmall.petWater < 1.5 && flooredBig.petWater > flooredSmall.petWater,
      'the floor tracks the animal (8 kg ' + flooredSmall.petWater + ' L vs 32 kg ' + flooredBig.petWater + ' L)');

    // A SHORT OUTING and a TRIP DAY keep their per-hour figures: the floor is
    // for a long day out, exactly like the person's.
    const quick = longDay(dogFloorConfig, 8, { duration: 1.5, activeHours: 1.5 });
    const quickPlain = longDay(NUTRITION_CONFIG, 8, { duration: 1.5, activeHours: 1.5 });
    assert(quick.petWater === quickPlain.petWater && quick.petWater < 0.4,
      'a quick outing is priced by its effort, not the floor (got ' + quick.petWater + ')');
    // `activeHours: 0` keeps the MULTI-DAY day model's own walking hours: a
    // scenario that states one active hour across two days is taken literally
    // now (the route may lower a multi-day estimate), which would let the floor
    // decide this case without testing it.
    const tripDay = longDay(dogFloorConfig, 8, { resupplyDays: 2, activeHours: 0 });
    const tripDayPlain = longDay(NUTRITION_CONFIG, 8, { resupplyDays: 2, activeHours: 0 });
    assert(tripDay.tripDays >= 2,
      'precondition: the scenario is a multi-day trip (got ' + tripDay.tripDays + ' days)');
    assert(tripDay.petWater === tripDayPlain.petWater,
      'a trip DAY keeps its per-hour figure — the floor is for a day OUT (floor '
        + tripDay.petWater + ' L vs no floor ' + tripDayPlain.petWater + ' L)');

    // A figure already above the floor is untouched: it is a floor, never a cap.
    const aboveFloor = longDay(dogFloorConfig, 25, { activeHours: 10 });
    const aboveFloorPlain = longDay(NUTRITION_CONFIG, 25, { activeHours: 10 });
    assert(aboveFloor.petWater === aboveFloorPlain.petWater,
      'a dog already drinking more than its floor is unchanged by it (floor ' + aboveFloor.petWater
        + ' L vs no floor ' + aboveFloorPlain.petWater + ' L)');
    assert(aboveFloor.petWater > Math.ceil(45 * 25 / 100) / 10,
      'precondition: that figure really is above the 25 kg floor, so the case is a real one (got '
        + aboveFloor.petWater + ' L)');

    // …and the SHIPPED fixture states it, so the app plans with it.
    const fixtureText = fs.readFileSync(path.join(__dirname, '../../fixtures/nutrition-config.json5'), 'utf8');
    assert(/minAwakeDayMlPerKg:\s*45\b/.test(fixtureText),
      'the shipped config states the dog floor (dog.minAwakeDayMlPerKg: 45)');
    assert(/\bdog:\s*\{[\s\S]*?minAwakeDayHours:\s*6\b/.test(fixtureText),
      'and the awake-hours threshold, in the dog block (dog.minAwakeDayHours: 6)');
  })();

  // THE FLOOR RIDES THE TRIP'S CONDITIONS (user request 2026-11-23: "let the
  // water floor scale with heat, altitude and no-resupply days instead of a flat
  // 1.5 L"). Heat and altitude come from the SAME tiers the per-hour rates read;
  // the no-resupply term is the longest stretch the plan carries without a
  // tagged stop. The floor is measured per DAY, applies to every day of a trip,
  // and still never lowers a computed figure.
  (function theWaterFloorScalesWithConditions() {
    const baseHuman = Object.assign({}, NUTRITION_CONFIG.human, {
      minAwakeDayWaterL: 1.5, minAwakeDayHours: 6,
      minAwakeDayNoResupplyPerDay: 0.1, minAwakeDayNoResupplyMaxMult: 1.3,
    });
    const withHuman = (noFloor) => Object.assign({}, NUTRITION_CONFIG, {
      human: Object.assign({}, baseHuman, noFloor ? { minAwakeDayWaterL: 0 } : {}),
    });
    const run = (config, input) => {
      const sb = { window: { NUTRITION_CONFIG: config, localStorage: { getItem: () => null } }, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
      vm.createContext(sb);
      loadScenario(sb);
      return sb.calculateScenario(input);
    };
    // A REST-HEAVY day: one walking hour inside eleven, so the per-hour rate
    // prices the walk and the floor is what answers for the day.
    const LONG_DAY = {
      duration: 11, activeHours: 1, activity: 'hike', intensity: 'low',
      temperature: 'mild', userWeight: 68,
    };

    const mild = run(withHuman(), LONG_DAY);
    assert(mild.waterFloorPerDayL === 1.5 && mild.waterFloorMult === 1,
      'at 1.0\u00d7 conditions the floor is the configured base (got ' + mild.waterFloorPerDayL
        + ' L \u00d7 ' + mild.waterFloorMult + ')');

    // HEAT — the 1.5\u00d7 tier the rates already read.
    const hot = run(withHuman(), Object.assign({}, LONG_DAY, { temperature: 'hot' }));
    assert(hot.waterFloorMult === 1.5,
      'a 35\u00b0C day scales the floor by the environment tier (got ' + hot.waterFloorMult + ')');
    assert(hot.waterFloorPerDayL === 2.3,
      'so that day\u2019s floor is 2.3 L, not 1.5 L (got ' + hot.waterFloorPerDayL + ')');
    assert(hot.humanWater === 2.3 && hot.waterFloorApplied === true,
      'and the person is planned at the scaled floor (got ' + hot.humanWater + ' L)');
    assert(hot.humanWater > mild.humanWater,
      'which is more than the cool day plans (hot ' + hot.humanWater + ' L vs mild ' + mild.humanWater + ' L)');

    // ALTITUDE — the 4,000 m tier, same rule, no new constant.
    const high = run(withHuman(), Object.assign({}, LONG_DAY, { altitudeM: 4000 }));
    assert(high.waterFloorMult === 1.25 && high.waterFloorPerDayL === 1.9,
      'a 4,000 m day scales the floor by the altitude tier (got ' + high.waterFloorPerDayL
        + ' L \u00d7 ' + high.waterFloorMult + ')');

    // NO RESUPPLY — four days carried with no tagged stop is a 1.3\u00d7 stretch;
    // a stop halfway leaves two days, and the plan says which it saw.
    const noStops = run(withHuman(), { duration: 11, resupplyDays: 4, activity: 'hike', intensity: 'low', temperature: 'mild', userWeight: 68 });
    assert(noStops.waterFloorMult === 1.3,
      'four un-resupplied days cap the stretch multiplier (got ' + noStops.waterFloorMult + ')');
    assert(noStops.waterFloorPerDayL === 2,
      'so the per-day floor is 1.5 \u00d7 1.3, to the printed 0.1 L (got ' + noStops.waterFloorPerDayL + ')');
    const halves = run(withHuman(), {
      duration: 11, resupplyDays: 4, activity: 'hike', intensity: 'low', temperature: 'mild', userWeight: 68,
      resupplyStops: [{ fraction: 0.5, wpId: 'wp-1' }],
    });
    assert(halves.waterFloorMult === 1.1,
      'a stop halfway leaves a two-day stretch, not four (got ' + halves.waterFloorMult + ')');
    assert(halves.tripDays === 4 && halves.waterFloorApplied === false,
      'and a multi-day figure already above that floor is unchanged by it ('
        + halves.tripDays + ' days, ' + halves.humanWater + ' L vs floor '
        + halves.waterFloorPerDayL + ' L/day, applied ' + halves.waterFloorApplied + ')');

    // …AND IT IS STILL A FLOOR: a figure above it is exactly the figure it was.
    const plainFour = run(withHuman(true), { duration: 11, resupplyDays: 4, activity: 'hike', intensity: 'low', temperature: 'mild', userWeight: 68 });
    assert(noStops.humanWater === plainFour.humanWater,
      'a figure above the scaled floor is untouched (floor ' + noStops.humanWater
        + ' L vs no floor ' + plainFour.humanWater + ' L)');

    // THE DOG RIDES THE SAME MULTIPLIERS — one floor rule for the party.
    const dogFloorConfig = Object.assign({}, NUTRITION_CONFIG, {
      human: baseHuman,
      dog: Object.assign({}, NUTRITION_CONFIG.dog, { minAwakeDayMlPerKg: 45, minAwakeDayHours: 6 }),
    });
    const dogRun = (extra) => run(dogFloorConfig, Object.assign({
      duration: 11, activeHours: 1, activity: 'hike', intensity: 'low', temperature: 'mild', userWeight: 68,
      participants: [{ id: 'sora', name: 'Sora', type: 'pet', weight: 8, selected: true }],
    }, extra || {}));
    const dogMild = dogRun();
    const dogHot = dogRun({ temperature: 'hot' });
    assert(dogMild.petWater === 0.4 && dogHot.petWater === 0.6,
      'a dog\u2019s floor scales with the same heat tier (mild ' + dogMild.petWater
        + ' L vs hot ' + dogHot.petWater + ' L)');
  })();

  // In-trip: an overnight trip is TWO days, and BOTH are part-days (walk in,
  // walk out) on a full 24h clock — 16h walking, 32h resting.
  const twoDays = calc({ durationDays: 2, activity: 'hike', durationSource: 'overnight' });
  assert(twoDays.tripDays === 2, 'an overnight trip is two days (got ' + twoDays.tripDays + ')');
  assert(twoDays.activeHours === 16 && twoDays.restHours === 32,
    'two part-days: 8h walking and 16h resting each (got ' + twoDays.activeHours + 'h + ' + twoDays.restHours + 'h)');

  // Three days: part-day + FULL day (10 walking / 14 resting) + part-day.
  const threeDays = calc({ durationDays: 3, activity: 'hike' });
  assert(threeDays.tripDays === 3, 'three days states three days');
  assert(threeDays.activeHours === 26 && threeDays.restHours === 46,
    'three days = 8 + 10 + 8 walking and 16 + 14 + 16 resting (got ' + threeDays.activeHours + 'h + ' + threeDays.restHours + 'h)');

  // The whole point of the model: totals scale with the TRIP, and the rest/night
  // hours are carried too. Before it, 2 days, 3 days and 7 days all read the
  // same 3.5L / 3,900 kcal — one outing — while the resupply plan divided that
  // single day across the trip's real length.
  assert(day.totalWater < twoDays.totalWater && twoDays.totalWater < threeDays.totalWater,
    'water grows with the trip (' + [day.totalWater, twoDays.totalWater, threeDays.totalWater].join(' / ') + ')');
  assert(twoDays.totalWater === 6.7 && threeDays.totalWater === 10.7,
    'two days is 6.7L and three days 10.7L (got ' + twoDays.totalWater + ' / ' + threeDays.totalWater + ')');
  assert(day.totalCalories < twoDays.totalCalories && twoDays.totalCalories < threeDays.totalCalories,
    'calories grow with the trip too');
  assert(threeDays.totalCalories === 12850,
    'three days is 12,850 kcal — about 4,300 a day, which is a backpacking day, not a day hike (got '
    + threeDays.totalCalories + ')');

  // A week of walking is a week of demand, not one outing's.
  const week = calc({ durationDays: 7, activity: 'hike' });
  assert(week.tripDays === 7 && week.totalWater === 26.6,
    '7 days is 26.6L (got ' + week.tripDays + ' days / ' + week.totalWater + 'L)');
  assert(Math.abs((week.totalWater / 7) - 3.8) < 0.05,
    'which is ~3.8L a day, the per-day figure the resupply legs work in (got ' + (week.totalWater / 7).toFixed(2) + ')');
  // …and that per-day figure rides the RESULT. A check-in card that compared
  // one day's log against `totalWater` would report "behind" on every day of a
  // long trip, so the division is the service's, not each surface's.
  assert(Math.abs(week.waterPerDay - (week.totalWater / 7)) < 0.02,
    'waterPerDay is the trip total over its days (got ' + week.waterPerDay + ' vs ' + (week.totalWater / 7).toFixed(2) + ')');
  assert(Math.abs(week.foodPerDay - (week.foodKg / 7)) < 0.02,
    'and foodPerDay divides the same way (got ' + week.foodPerDay + ' vs ' + (week.foodKg / 7).toFixed(2) + ')');
  assert(week.waterPerDay < week.totalWater,
    'a per-day figure that equals the trip total is the bug it exists to prevent');

  // The "per hour" pace divides by the trip's own clock, not by the day window —
  // otherwise a week of demand would report as one 12h day's rate.
  assert(threeDays.perPersonWaterRate < 0.2,
    'the per-hour pace is over the whole trip (got ' + threeDays.perPersonWaterRate + ')');
  assert(threeDays.warning === '', 'and a normal multi-day hike is not flagged demanding');

  // A trip of DISTINCT days: 2.5 days rounds to 3 counted days (the day count
  // owner already ceils a fractional length — 6.59 days is 7 days out).
  assert(calc({ durationDays: 2.5, activity: 'hike' }).tripDays === 3,
    'a fractional length counts the days it spans');

  // The interactive planner states HOURS, not days: it stays a single outing, so
  // nothing about the sandbox simulator changes.
  const outing = sandbox.calculateScenario({ duration: 12, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(outing.tripDays === 1 && outing.activeHours === 10 && outing.restHours === 2,
    'an hours-only scenario is still one outing of at most 10 walking hours (got '
    + outing.tripDays + ' day / ' + outing.activeHours + 'h + ' + outing.restHours + 'h)');
})();

// ── Per-member figures (the "per person" readout) ───────────────────────────
(function everyMemberCarriesItsOwnNumbers() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const result = sandbox.calculateScenario(Object.assign({}, sandbox.tripDraftScenario({ durationDays: 3, activity: 'hike' }), {
    participants: [
      { id: 'alex', name: 'Alex', type: 'person', weight: 80, selected: true },
      { id: 'milo', name: 'Milo', type: 'pet', weight: 30, selected: true },
      { id: 'rex', name: 'Rex', type: 'pet', weight: 12, selected: true },
    ],
  }));
  assert(result.people.length === 2 && result.pets.length === 2,
    'the party is two people and two animals');
  assert(result.people.every((m) => typeof m.waterL === 'number' && typeof m.calories === 'number'),
    'every person carries its own litre + kcal figures');
  assert(result.pets.every((m) => typeof m.waterL === 'number' && typeof m.calories === 'number'),
    'every animal does too');
  assert(result.people[1].weight === 80 && result.people[1].waterL > result.people[0].waterL,
    'the heavier person needs more (got ' + result.people[1].waterL + 'L vs ' + result.people[0].waterL + 'L)');
  // The per-member figures are the members' own; the totals stay the aggregate.
  const peopleWater = result.people.reduce((s, m) => s + m.waterL, 0);
  const petWater = result.pets.reduce((s, m) => s + m.waterL, 0);
  assert(Math.abs(peopleWater - result.humanWater) < 0.3,
    'the people sum to the human total (' + peopleWater.toFixed(1) + ' vs ' + result.humanWater + ')');
  assert(Math.abs(petWater - result.petWater) < 0.3,
    'the animals sum to the pet total (' + petWater.toFixed(1) + ' vs ' + result.petWater + ')');
  assert(Math.abs((result.humanWater + result.petWater) - result.totalWater) < 0.05,
    'and the two totals are the headline total');
  assert(result.electrolytes === Math.ceil(result.humanWater * 1.5),
    'electrolytes are computed from the PEOPLE\'S water only (got ' + result.electrolytes + ')');
  assert(result.protein === Math.round(((result.humanCalories * 0.15) / 4) / 5) * 5,
    'and protein is a people figure too (got ' + result.protein + ')');
})();

(function deriveHydrationRows() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const rows = sandbox.deriveHydrationRows({ totalWater: 3.6, foodKg: 0.3, electrolytes: 6 });
  // TWO human rows, not three: the aggregate "Food Rations" row is gone (user
  // request: "we shouldn't add that generic food row … remove it from the
  // engine"). The plan's food is its MEALS; a rations line beside them states
  // the same food twice under a name nobody eats.
  assert(rows.length === 2, 'two derived rows (water/electrolytes)');
  assert(!rows.some((r) => r._hydKey === 'food' || /Food Rations/.test(r.name)),
    'no human food-rations row is derived');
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
  const tabs = rows[1];
  assert(tabs.name === 'Electrolyte Tabs x6' && tabs.weight === 30, 'electrolytes row = tabs * 5 g');
  // ONE tab is the row, not a quantity: "Electrolyte Tabs x1" read as a count
  // the user had to decode (user request: rename it to plain "Electrolyte tabs").
  const oneTab = sandbox.deriveHydrationRows({ totalWater: 1, electrolytes: 1 });
  assert(oneTab[1].name === 'Electrolyte Tabs' && oneTab[1].weight === 5,
    'a single tab is named without a quantity suffix (got "' + oneTab[1].name + '")');
  assert(tabs.subcategory === 'Cook & Hydration>Hydration', 'electrolytes file with the water row (same derived family)');
  assert(sandbox.deriveHydrationRows(null).length === 0, 'null result yields no rows');
  assert(sandbox.deriveHydrationRows({ totalWater: 0, foodKg: 0, electrolytes: 0 }).length === 0,
    'zero scenario yields no rows');
  const localized = sandbox.deriveHydrationRows({ totalWater: 1, foodKg: 1, electrolytes: 1 }, function (key, fallback) {
    return key === 'widget.gearPack.waterCarry' ? 'Agua para llevar' : fallback;
  });
  assert(localized[0].name.indexOf('Agua para llevar') === 0, 't() lookup localizes row names');

  // ── Humans and animals are SEPARATE rows ────────────────────────────────
  // `totalWater`/`foodKg` are the aggregate, so deriving the human rows from
  // them and then adding pet rows would carry the dog's water and food TWICE.
  // The rows must therefore add back up to the plan's own totals, exactly.
  const withPet = sandbox.calculateScenario({
    duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68,
    participants: [{ id: 'milo', name: 'Milo', type: 'pet', weight: 25, selected: true }],
  });
  assert(withPet.pets.length === 1 && withPet.petWater > 0, 'a selected pet contributes its own water');
  const petRows = sandbox.deriveHydrationRows(withPet, null);
  assert(petRows.length === 4, 'two human rows become four with an animal (water/tabs + pet water/food, got ' + petRows.length + ')');
  const petWaterRow = petRows.filter((r) => r._hydKey === 'petWater')[0];
  const petFoodRow = petRows.filter((r) => r._hydKey === 'petFood')[0];
  assert(!!petWaterRow && !!petFoodRow, 'both pet rows derive');
  assert(petWaterRow.category === 'Companion' && petWaterRow.subcategory === 'Companion>Dog Gear',
    'pet water files with the animal gear (Companion>Dog Gear, got ' + petWaterRow.subcategory + ')');
  assert(petFoodRow.category === 'Companion' && petFoodRow.subcategory === 'Companion>Dog Gear',
    'pet food files with the animal gear');
  assert(petWaterRow.name === 'Pet Water ' + withPet.petWater.toFixed(1) + 'L',
    'the pet water row states the animals\' share (got ' + petWaterRow.name + ')');
  assert(petWaterRow.weightType === 'consumable' && petWaterRow._derivedHydration === true && petWaterRow._badge === 'auto',
    'pet rows are AUTO consumables like the human rows');
  // PET WATER RIDES DIRECTLY UNDER THE COOK WATER (user request 2026-12-09):
  // one bag holds the person's water, the meals' water and the animal's
  // bottle, so the two shares that are not the drinking row are listed as a
  // pair under Water Carry — ahead of the electrolyte tabs.
  const withCookKeys = sandbox.deriveHydrationRows({
    totalWater: 3.4, humanWater: 3.4, petWater: 0.8, cookWaterL: 1, electrolytes: 6, foodKg: 0,
  }, null).map((r) => r._hydKey);
  assert(withCookKeys.indexOf('petWater') === withCookKeys.indexOf('cookWater') + 1,
    'pet water follows the cook water row (got ' + JSON.stringify(withCookKeys) + ')');
  assert(withCookKeys.indexOf('petWater') < withCookKeys.indexOf('electrolytes'),
    'and both sit ahead of the electrolyte tabs');
  const waterGrams = petRows.reduce((s, r) => s + (r._hydKey === 'water' || r._hydKey === 'petWater' ? r.weight : 0), 0);
  const petFoodGrams = petRows.reduce((s, r) => s + (r._hydKey === 'petFood' ? r.weight : 0), 0);
  assert(Math.abs(waterGrams - withPet.totalWater * 1000) < 60,
    'the rows add up to the plan\'s water, not more (rows ' + waterGrams + ' g vs plan ' + Math.round(withPet.totalWater * 1000) + ' g)');
  // Food is the MEALS' row family now, so the derived rows state only the
  // animals' share — never the humans' (which would be the row we removed).
  const petShareKg = sandbox.splitConsumables(withPet).petFoodKg;
  assert(petShareKg > 0, 'precondition: the animal has a food share of its own');
  assert(Math.abs(petFoodGrams - petShareKg * 1000) < 20,
    'the derived FOOD rows are the animals\' share alone (rows ' + petFoodGrams + ' g vs pets ' + Math.round(petShareKg * 1000) + ' g)');
  assert(petFoodGrams < withPet.foodKg * 1000,
    'and the plan\'s food total is not claimed by a derived row');
  // The humans' row is the HUMANS' share — the animal is not folded into it.
  assert(petRows[0].weight === Math.round(withPet.humanWater * 1000),
    'Water Carry is the people\'s share (got ' + petRows[0].weight + ' g vs ' + Math.round(withPet.humanWater * 1000) + ' g)');
  // Electrolytes stay human-only: the config defines no pet rate.
  const tabsRow = petRows.filter((r) => r._hydKey === 'electrolytes')[0];
  assert(tabsRow.category === 'Cook & Hydration' && tabsRow.name.indexOf('Electrolyte Tabs') === 0,
    'electrolytes remain the people\'s row');
  // A pet-free trip states the people's water and tabs and nothing else.
  const noPet = sandbox.calculateScenario({ duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(sandbox.deriveHydrationRows(noPet, null).length === 2, 'no animals → no pet rows');
  assert(petRows[0].name === 'Water Carry ' + noPet.humanWater.toFixed(1) + 'L',
    'a solo trip\'s water row is its own water (unchanged behaviour)');

  // An explicit human amount (the pack's MANUAL steppers) WINS over the
  // proportional split, and the animals take the remainder of the same total —
  // which is what makes the parts unable to sum past the plan. The widget's
  // stepper path also keeps the aggregate in step by adding the animals' share
  // back; that half is asserted in the widget suite.
  const overridden = sandbox.splitConsumables(Object.assign({}, withPet, { humanWater: 1.5 }));
  assert(overridden.humanWaterL === 1.5, 'an explicit human amount is honoured (got ' + overridden.humanWaterL + ')');
  assert(Math.abs(overridden.humanWaterL + overridden.petWaterL - withPet.totalWater) < 0.05,
    'and the animals take the remainder of the same total (got ' + JSON.stringify(overridden) + ')');

  // THE ANIMALS' SHARE IS STATED, NOT INFERRED (user report 2026-11-23:
  // "missing pet water": the checklist drew Pet Food and no Pet Water). The
  // split was the ONLY record of the pets' litres, and both sides of the
  // subtraction are rounded to 0.1 L — so a result whose totals had lost the
  // pets' share drew one row and not the other.
  const lostTotal = {
    totalWater: 0.5, humanWater: 0.5, petWater: 0.1,
    electrolytes: 1, foodKg: 0.3, humanFoodKg: 0.27
  };
  assert(sandbox.splitConsumables(lostTotal).petWaterL === 0.1,
    'a stated animals\' share survives a total that does not carry it (got '
      + sandbox.splitConsumables(lostTotal).petWaterL + ')');
  const lostRows = sandbox.deriveHydrationRows(lostTotal, null);
  assert(lostRows.some((r) => r._hydKey === 'petWater'),
    'so the pack still derives its Pet Water row (got ' + JSON.stringify(lostRows.map((r) => r.name)) + ')');
  // …and tens of millilitres are an amount, not a rounding error.
  const tinyRows = sandbox.deriveHydrationRows(
    { totalWater: 1.04, humanWater: 1, petWater: 0.04, foodKg: 0.3, humanFoodKg: 0.27 }, null);
  const tinyWaterRow = tinyRows.filter((r) => r._hydKey === 'petWater')[0];
  assert(!!tinyWaterRow && tinyWaterRow.name === 'Pet Water 0.04L',
    'a 40 ml share is a row too (got ' + (tinyWaterRow && tinyWaterRow.name) + ')');
  // The frozen snapshot publishes the animals' share, so re-deriving from it
  // cannot lose the row the freeze was holding.
  const petSnapshot = sandbox.resultFromRows(sandbox.deriveHydrationRows(withPet, null));
  assert(Math.abs(petSnapshot.petWater - withPet.petWater) < 0.05,
    'the frozen snapshot states petWater (got ' + petSnapshot.petWater + ' vs ' + withPet.petWater + ')');

  // Resupply planning: a trip whose per-leg need exceeds carry capacity flags
  // resupply stops. The default carry capacity is 3L water / 1.5kg food per leg.
  const shortTrip = sandbox.calculateScenario({ duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(shortTrip.resupply.totalResupplyPoints === 0,
    'a short trip needs no resupply (one leg, under carry capacity)');
  assert(shortTrip.resupply.waterPerLegL === shortTrip.totalWater,
    'a one-leg trip puts all water on that leg');
  assert(shortTrip.resupply.waterCarryCapacityL === 3,
    'default water carry capacity is 3L');

  // ── WHAT THE PLAN CARRIES, not only what the body needs ────────────────
  // The legs used to measure the BODY's requirement alone, so stepping the
  // Water Carry row up changed a pack row and left resupply silent — "I added
  // too much water" produced no advice at all (user report). `carriedWaterL` is
  // the load, so a plan carrying more than one leg's cap is exactly the case
  // resupply exists to flag.
  const carriedTrip = sandbox.calculateScenario({
    duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild',
    userWeight: 68, resupplyDays: 1, carriedWaterL: 8
  });
  assert(carriedTrip.waterPerDay === 8,
    'the per-day need is the LOAD when the plan carries more than the body needs (got '
      + carriedTrip.waterPerDay + ')');
  assert(carriedTrip.resupply.waterToCarryL === 8,
    'the resupply plan states the load it measured (got ' + carriedTrip.resupply.waterToCarryL + ')');
  assert(carriedTrip.resupply.totalResupplyPoints === 1,
    'carrying 8 L against the 3 L cap needs a resupply point (got '
      + carriedTrip.resupply.totalResupplyPoints + ')');
  assert(carriedTrip.resupply.legsNeedingResupply[0].waterShortfallL === 5,
    'and the shortfall is the amount over the cap (8 − 3 = 5, got '
      + carriedTrip.resupply.legsNeedingResupply[0].waterShortfallL + ')');
  const uncarriedTrip = sandbox.calculateScenario({
    duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild',
    userWeight: 68, resupplyDays: 1
  });
  assert(uncarriedTrip.resupply.totalResupplyPoints === 0,
    'without a stated load the same trip still fits — the flag is evidence, not a default');
  assert(uncarriedTrip.resupply.waterToCarryL === uncarriedTrip.totalWater,
    'and an unstated load is the trip\u2019s own requirement');
  // A SMALLER stated load never lowers the need: the trip still needs what it
  // needs, and a bag under that is the coverage question, not a resupply one.
  const underCarried = sandbox.calculateScenario({
    duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild',
    userWeight: 68, resupplyDays: 1, carriedWaterL: 0.5
  });
  assert(underCarried.resupply.waterToCarryL === underCarried.totalWater,
    'a load under the requirement does not shrink the need it is measured against');
  // The ENGINE's whole leg split, for the carry bars: every leg states its need
  // and whether it crossed a cap, so a surface can draw "heaviest leg vs cap"
  // without re-deriving the boundary rule.
  assert(Array.isArray(shortTrip.resupply.legs) && shortTrip.resupply.legs.length === shortTrip.resupply.numLegs,
    'the plan states every leg, not only the overflowing ones');
  assert(shortTrip.resupply.legs[0].overCap === false,
    'a leg that fits is marked as fitting (got ' + JSON.stringify(shortTrip.resupply.legs[0]) + ')');
  assert(typeof shortTrip.resupply.legs[0].waterNeededL === 'number'
    && typeof shortTrip.resupply.legs[0].foodNeededKg === 'number',
    'each leg states what it needs of both resources');

  // A long hard hot outing with high water need per leg. The window is capped
  // at a DAY (the walking hours inside it are capped separately at 10), so a
  // 56h input still carries its rest instead of becoming a 56h hike.
  const longTrip = sandbox.calculateScenario({ duration: 56, activity: 'hike', intensity: 'hard', temperature: 'hot', userWeight: 80 });
  assert(longTrip.scenario.duration === 24,
    'a 56h input clamps to the 24h window (got ' + longTrip.scenario.duration + ')');
  assert(longTrip.resupply.numLegs === 1,
    'a single outing is one leg (got ' + longTrip.resupply.numLegs + ' over ' + longTrip.scenario.duration + 'h)');
  assert(longTrip.resupply.totalResupplyPoints >= 1,
    'a long hard hot outing needs at least one resupply stop (water need exceeds carry capacity)');
  assert(longTrip.resupply.legs.some(function (leg) { return leg.overCap; }),
    'and the overflowing leg is flagged in the whole split');
  assert(longTrip.resupply.legsNeedingResupply[0].waterShortfallL > 0,
    'the overflowing subset still states its shortfall');
  const longSummary = sandbox.resupplySummary(longTrip);
  assert(longSummary !== null && (longSummary.waterToGatherL > 0 || longSummary.foodToGatherKg > 0),
    'a trip needing resupply states what to gather');

  // A multi-day trip via tripDraftScenario states its REAL day count
  // (`resupplyDays`), and the legs follow the days. The mapped `duration` is
  // HOURS clamped to 12, so it cannot answer this: the old expectation was
  // computed from those clamped hours, which only agreed while a 7-day draft
  // was counted as the 2-day overnight fallback.
  const multiDay = sandbox.tripDraftScenario({ durationDays: 7, activity: 'hike', intensity: 'high', durationSource: 'overnight' });
  const multiScenario = sandbox.calculateScenario(multiDay);
  assert(multiScenario.resupply.days === 7, 'a 7-day draft is planned as 7 days (got ' + multiScenario.resupply.days + ')');
  assert(multiScenario.resupply.numLegs === Math.max(1, Math.ceil(7 / 2)),
    'multi-day trips split into legs by DAYS, not by the capped hours');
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

  // ── Tagged restock stops: the user's own plan, BY NAME ──────────────────
  // User request: "we need a limit of how much liters of water and kg of food
  // the user can carry at once … maybe some integration with the trip dialer or
  // waypoint widget so the user knows that needs to get more water". Each
  // tagged stop ENDS a leg, so the leg that broke the carry limit has to be able
  // to name the place its shortfall is gathered before. A deliberately tiny cap
  // guarantees both legs break it, so the shape is asserted rather than hoped
  // for.
  const tagged = sandbox.calculateScenario({
    duration: 56, activity: 'hike', intensity: 'hard', temperature: 'hot', userWeight: 80,
    resupplyDays: 4, waterCarryCapacityL: 1, foodCarryCapacityKg: 0.5,
    resupplyStops: [{ fraction: 0.5, wpId: 'wp-2', index: 2, label: 'Fuente de los Navarros' }]
  });
  assert(tagged.resupply.source === 'user',
    'tagged stops make the plan the user\'s own rather than the derived split (got ' + tagged.resupply.source + ')');
  assert(tagged.resupply.numLegs === 2, 'one tagged stop splits the trip into two legs');
  assert(tagged.resupply.stops[0].label === 'Fuente de los Navarros',
    'the plan keeps the stop\'s name, not just its position');
  const taggedSummary = sandbox.resupplySummary(tagged);
  assert(taggedSummary.source === 'user' && taggedSummary.needsStops === false,
    'a plan built from tagged stops does not ask the user to tag stops');
  assert(taggedSummary.stopLabels[0] === 'Fuente de los Navarros',
    'and it states those stops by name');
  assert(taggedSummary.waterCarryCapacityL === 1 && taggedSummary.foodCarryCapacityKg === 0.5,
    'the summary states the carry LIMIT the legs were measured against');
  assert(taggedSummary.legs[0].nextStopLabel === 'Fuente de los Navarros',
    'the leg that ends at a tagged stop names it (got ' + taggedSummary.legs[0].nextStopLabel + ')');
  assert(taggedSummary.legs[taggedSummary.legs.length - 1].nextStopLabel === '',
    'the leg running to the trip\'s own end names no stop, rather than inventing one');
  // The derived split names nothing and says so — the difference the copy must
  // not blur ("your stops" vs "tag some stops").
  assert(summary.needsStops === true && summary.stopLabels.length === 0,
    'the derived plan asks for stops and names none');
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

// ── The resupply plan is the USER'S ──────────────────────────────────────────
// It used to be app-guessed: legs came from the scenario's active HOURS divided
// by LEG_DAYS_MAX * 8 (16) against a 1–12 h clamp, so numLegs was always 1 and
// the "legs" the plan reported were an artifact of the clamp. The plan is now
// keyed off the user's tagged waypoints (js/waypoint-checkins.mjs) and works in
// DAYS, with the derived even split kept as the fallback.
(function resupplyPlanIsKeyedOffTaggedStops() {
  function sandboxWith(opts) {
    opts = opts || {};
    const win = {
      NUTRITION_CONFIG,
      localStorage: { getItem: () => null, setItem: () => {} },
      WaypointCheckins: opts.store || undefined,
    };
    const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    loadScenario(sb);
    return sb;
  }
  const empty = sandboxWith();

  // tripDayCount — the ONE day-count owner the resupply legs and the weather
  // window both read.
  assert(empty.tripDayCount({ nights: 2 }) === 3, 'nights+1 days (got ' + empty.tripDayCount({ nights: 2 }) + ')');
  assert(empty.tripDayCount({ durationSource: 'overnight' }) === 2, 'an overnight trip with no stated length is 2 days');
  assert(empty.tripDayCount({ durationDays: 3 }) === 3, 'durationDays is honoured');
  assert(empty.tripDayCount({ durationHours: 30 }) === 2, 'hour-only drafts round up to days');
  assert(empty.tripDayCount({}) === 0, 'a draft with no length states 0, not a guess');
  // A STATED length beats the overnight tag. It used to lose to it, so a 5-day
  // trek was planned as 2 days and every per-day number was doubled.
  assert(empty.tripDayCount({ durationSource: 'overnight', durationDays: 5 }) === 5,
    'a 5-day overnight trip is 5 days (got ' + empty.tripDayCount({ durationSource: 'overnight', durationDays: 5 }) + ')');
  assert(empty.tripDayCount({ tripType: 'overnight', nights: 2 }) === 3,
    'nights decide before the overnight tag (got ' + empty.tripDayCount({ tripType: 'overnight', nights: 2 }) + ')');
  assert(empty.tripDayCount({ durationSource: 'overnight', durationHours: 36 }) === 2,
    'hours decide before the overnight tag too');

  // A long hard hot outing: ~3.65 L of water a DAY, so ONE day already exceeds
  // the 3 L carry capacity and a 2-day leg must be flagged.
  const TRIP = { duration: 12, activity: 'hike', intensity: 'hard', temperature: 'hot', userWeight: 80 };
  const derived = empty.calculateScenario(Object.assign({}, TRIP, { resupplyDays: 2 }));
  assert(derived.resupply.source === 'derived', 'no tags → the plan is the app-derived one');
  assert(derived.resupply.days === 2, 'the plan works in days (got ' + derived.resupply.days + ')');
  assert(derived.resupply.numLegs === 1, '2 days at LEG_DAYS_MAX=2 is one derived leg');
  assert(derived.resupply.totalResupplyPoints === 1, 'the derived day-long leg exceeds capacity');
  assert(derived.resupply.stops.length === 0, 'a derived plan reports no user stops');

  // Two tagged stops → three legs, boundaries exactly at the tags. The carry
  // capacity is raised to 5 L so the fixture isolates the LEG LENGTH, which is
  // what this asserts: the trip's per-day need is 6.9 L (the day model gives a
  // 2-day trek 8h + 8h walking, not one 12h outing), so at the 3 L default every
  // leg including the half-day ones would flag and the assertion would prove
  // nothing. 0.5-day legs need 3.5 L (under 5), the whole-day leg 6.9 L (over).
  const tagged = empty.calculateScenario(Object.assign({}, TRIP, {
    resupplyDays: 2,
    waterCarryCapacityL: 5,
    resupplyStops: [{ fraction: 0.25, wpId: 'wp-1' }, { fraction: 0.5, wpId: 'wp-2' }],
  }));
  assert(tagged.resupply.source === 'user', 'tagged stops make the plan the user\'s');
  assert(tagged.resupply.numLegs === 3, 'two stops split the trip into three legs');
  assert(tagged.resupply.stops.length === 2 && tagged.resupply.stops[1].wpId === 'wp-2',
    'the plan carries the tagged waypoint ids');
  assert(tagged.resupply.legsNeedingResupply.length === 1
    && tagged.resupply.legsNeedingResupply[0].leg === 3
    && tagged.resupply.legsNeedingResupply[0].days === 1,
    'only the leg whose own day length exceeds what can be carried is flagged (got '
    + JSON.stringify(tagged.resupply.legsNeedingResupply) + ')');

  // Unsorted input is ordered; near-duplicates collapse; junk is dropped.
  const messy = empty.calculateScenario(Object.assign({}, TRIP, {
    resupplyDays: 2,
    resupplyStops: [0.8, 0.4, 0.4005, 0, 1, -0.2, 1.5, 'x', null, undefined],
  }));
  assert(messy.resupply.numLegs === 3,
    'only finite interior fractions survive, ordered and de-duplicated (legs ' + messy.resupply.numLegs + ')');
  assert(messy.resupply.stops[0].fraction === 0.4 && messy.resupply.stops[1].fraction === 0.8,
    'boundaries are sorted ascending');

  // A plain-number list is accepted too (the scenario vocabulary the widgets map to).
  const numeric = empty.calculateScenario(Object.assign({}, TRIP, { resupplyDays: 2, resupplyStops: [0.5] }));
  assert(numeric.resupply.numLegs === 2 && numeric.resupply.source === 'user',
    'raw fractions are accepted as stops');

  // Without an explicit day count the plan counts the DAY the hours span: a 12h
  // window is one day on the trail (it used to divide by 8 and answer 2).
  assert(empty.calculateScenario(Object.assign({}, TRIP)).resupply.days === 1,
    'an hours-only input counts the day it spans (got '
      + empty.calculateScenario(Object.assign({}, TRIP)).resupply.days + ')');
})();

// tripDraftScenario hands the resupply plan its two inputs (the trip's real day
// count and the user's tagged stops) so every existing consumer keys its plan
// off them without a call-site change.
(function tripDraftCarriesTheResupplyInputs() {
  const stops = [{ fraction: 0.5, wpId: 'wp-1', index: 1 }];
  const win = {
    NUTRITION_CONFIG,
    localStorage: { getItem: () => null, setItem: () => {} },
    WaypointCheckins: {
      RESUPPLY_KEY: 'td_resupply_stops',
      resupplyPlanFor: () => ({ routeKey: 'default', ids: ['wp-1'], waypoints: [], stops: stops }),
    },
  };
  // The raw-key gate in front of the lookup: a device with no stored tags skips
  // the (route-resolving) plan lookup entirely.
  win.localStorage.getItem = (k) => (k === 'td_resupply_stops' ? '[]' : null);
  const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sb);
  loadScenario(sb);

  const untagged = sb.tripDraftScenario({ durationDays: 2, activity: 'hike' });
  assert(Array.isArray(untagged.resupplyStops) && untagged.resupplyStops.length === 0,
    'an empty tag store contributes no stops');
  assert(untagged.resupplyDays === 2, 'the mapped scenario still states the trip day count');

  win.localStorage.getItem = (k) => (k === 'td_resupply_stops' ? '[{"routeKey":"default","wpId":"wp-1"}]' : null);
  const taggedDraft = sb.tripDraftScenario({ durationDays: 2, activity: 'hike' });
  assert(taggedDraft.resupplyStops.length === 1 && taggedDraft.resupplyStops[0].fraction === 0.5,
    'stored tags ride the mapped scenario');
  const plan = sb.calculateScenario(taggedDraft);
  assert(plan.resupply.source === 'user' && plan.resupply.numLegs === 2,
    'so the plain calculate() call is already keyed off the user\'s stops');
})();

// ── OPTIONAL resting-rate refinement ────────────────────────────────────────
// Height + age + sex on a person, a life stage on a dog. Every field is
// optional on purpose: an unanswered question must keep the flat estimate, and
// these tests pin BOTH halves of that — the refined rate when the data is
// there, and byte-identical flat numbers when it is not.
(function optionalRestModelRefinesRestOnly() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const calc = sandbox.calculateScenario;
  // A multi-day trip is where the rest term lives at all: a single outing caps
  // its walking at 10h and reports no rest hours, so the resting rate has
  // nothing to scale.
  const trip = { duration: 24, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68, resupplyDays: 3 };

  const flat = calc(trip);
  assert(flat.people[0].restCalPerKgHr === 1 && flat.people[0].restRefined === false,
    'no stature stated → the flat 1.0 kcal/kg/hr rest rate');

  // Mifflin-St Jeor for 68 kg / 175 cm / 30 y male = 1629 kcal/day
  // → 1629 / 24 / 68 = 0.998 kcal/kg/hr.
  const male = calc(Object.assign({}, trip, { userHeight: 175, userAge: 30, userSex: 'male' }));
  assert(Math.abs(male.people[0].restCalPerKgHr - 0.998) < 0.002 && male.people[0].restRefined === true,
    'a stated adult male refines to his Mifflin-St Jeor rate (got ' + male.people[0].restCalPerKgHr + ')');

  // …and 68 kg / 160 cm / 45 y female = 1294 kcal/day → 0.793 kcal/kg/hr, ~21%
  // below the flat rate. This is the case the refinement exists for.
  const female = calc(Object.assign({}, trip, { userHeight: 160, userAge: 45, userSex: 'female' }));
  assert(Math.abs(female.people[0].restCalPerKgHr - 0.793) < 0.002 && female.people[0].restRefined === true,
    'a stated adult female refines to her Mifflin-St Jeor rate (got ' + female.people[0].restCalPerKgHr + ')');
  assert(female.humanCalories < flat.humanCalories,
    'and her trip carries fewer calories than the flat estimate (' + female.humanCalories + ' < ' + flat.humanCalories + ')');

  // Water is NOT refined: no published equation ties sweat to stature, and the
  // active term is already the trip's own intensity.
  assert(female.humanWater === flat.humanWater,
    'the refinement moves calories only — water at rest is unchanged');

  // Partial data must not half-change an estimate.
  const noSex = calc(Object.assign({}, trip, { userHeight: 175, userAge: 30 }));
  const noAge = calc(Object.assign({}, trip, { userHeight: 175, userSex: 'male' }));
  const noHeight = calc(Object.assign({}, trip, { userAge: 30, userSex: 'male' }));
  assert(noSex.people[0].restRefined === false && noAge.people[0].restRefined === false && noHeight.people[0].restRefined === false,
    'height + age + sex are all-or-nothing');

  // Mifflin-St Jeor is validated on ADULTS. A child keeps the flat rate rather
  // than being handed an adult equation's answer.
  const child = calc(Object.assign({}, trip, { userHeight: 140, userAge: 12, userSex: 'male' }));
  assert(child.people[0].restRefined === false && child.people[0].restCalPerKgHr === 1,
    'an under-18 person keeps the flat rate');

  // Fail closed on input that computes to an implausible rate: a 35 kg, 250 cm
  // 18-year-old male lands at 2.18 kcal/kg/hr, well outside the band, so the
  // flat rate stands rather than scaling the trip by a hand-edited combination.
  const absurd = calc(Object.assign({}, trip, { userWeight: 35, userHeight: 250, userAge: 18, userSex: 'male' }));
  assert(absurd.people[0].restRefined === false,
    'a rate outside min/maxRestCalPerKgHr falls back to the flat rate');

  // The band must not swallow the plausible extremes: 68 kg / 250 cm / 120 y
  // female is 0.91 kcal/kg/hr, inside it, and stays refined.
  const tall = calc(Object.assign({}, trip, { userHeight: 250, userAge: 120, userSex: 'female' }));
  assert(tall.people[0].restRefined === true,
    'an in-band extreme still refines rather than being clamped to the flat rate');
  const junk = calc(Object.assign({}, trip, { userHeight: 'tall', userAge: 'old', userSex: 'unspecified' }));
  assert(junk.people[0].restRefined === false, 'unusable stature values fall back rather than throwing');

  // The bounds are stated ONCE and the forms render from them.
  assert(sandbox.OPTIONAL_FIELDS.height.min === 50 && sandbox.OPTIONAL_FIELDS.height.max === 250
    && sandbox.OPTIONAL_FIELDS.age.min === 1 && sandbox.OPTIONAL_FIELDS.age.max === 120,
    'OPTIONAL_FIELDS publishes the bounded height/age ranges');
})();

(function optionalRestModelPerMemberAndPets() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const calc = sandbox.calculateScenario;
  const trip = {
    duration: 24, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68, resupplyDays: 3,
    participants: [
      { id: 'a', name: 'Ada', type: 'person', weight: 80, selected: true, height: 160, age: 45, sex: 'female' },
      { id: 'b', name: 'Bo', type: 'person', weight: 80, selected: true },
      { id: 'd', name: 'Rex', type: 'pet', weight: 25, selected: true, lifeStage: 'puppy' },
      { id: 'e', name: 'Meg', type: 'pet', weight: 25, selected: true, lifeStage: 'senior' },
      { id: 'f', name: 'Bud', type: 'pet', weight: 25, selected: true }
    ]
  };
  const r = calc(trip);
  const byName = {};
  r.people.concat(r.pets).forEach((m) => { byName[m.name] = m; });

  // Each member answers for themselves: two people of the SAME weight, one with
  // a stated stature, are no longer assumed to rest at the same rate.
  assert(byName.Ada.restRefined === true && byName.Bo.restRefined === false,
    'one crew member can be refined while another keeps the flat rate');
  assert(byName.Ada.restCalPerKgHr < byName.Bo.restCalPerKgHr,
    'the refined member rests lower than the flat-rate member at equal weight');
  assert(byName.Ada.calories < byName.Bo.calories,
    'and their own figures differ (' + byName.Ada.calories + ' vs ' + byName.Bo.calories + ')');

  // A life stage is a multiplier on the SAME baseline, so a dog with no stage
  // is exactly what this engine produced before stages existed.
  assert(byName.Bud.restRefined === false && byName.Bud.restCalPerKgHr === 1.6,
    'a dog with no stated life stage keeps the flat 1.6 kcal/kg/hr');
  assert(Math.abs(byName.Rex.restCalPerKgHr - 2.4) < 0.001 && byName.Rex.restRefined === true,
    'a puppy rests at 1.5× the baseline (got ' + byName.Rex.restCalPerKgHr + ')');
  assert(Math.abs(byName.Meg.restCalPerKgHr - 1.36) < 0.001 && byName.Meg.restRefined === true,
    'a senior rests at 0.85× the baseline (got ' + byName.Meg.restCalPerKgHr + ')');
  assert(byName.Rex.calories > byName.Bud.calories && byName.Meg.calories < byName.Bud.calories,
    'and the stage moves that dog\'s own calorie figure in the right direction');

  // An unknown stage is not a stage.
  const weird = calc(Object.assign({}, trip, { participants: [{ id: 'z', name: 'Zip', type: 'pet', weight: 20, selected: true, lifeStage: 'vampire' }] }));
  assert(weird.pets[0].restRefined === false && weird.pets[0].restCalPerKgHr === 1.6,
    'an unknown life stage falls back to the flat rate');
})();

(function profileBodyReader() {
  let stored = JSON.stringify({ weight: 82, height: 180, age: 41, sex: 'female' });
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => stored } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const body = sandbox.readProfileBody();
  assert(body.weight === 82 && body.height === 180 && body.age === 41 && body.sex === 'female',
    'reads the whole body record from the profile');

  // Weight-only profile (every user today): the optional three are null, and
  // null is what keeps the flat rate.
  stored = JSON.stringify({ name: 'Alex', weight: 82 });
  const weightOnly = sandbox.readProfileBody();
  assert(weightOnly.weight === 82 && weightOnly.height === null && weightOnly.age === null && weightOnly.sex === null,
    'a weight-only profile states nothing about stature');

  stored = JSON.stringify({ height: 9999, age: -4, sex: 'other' });
  const bounded = sandbox.readProfileBody();
  assert(bounded.height === 250 && bounded.age === 1 && bounded.sex === null && bounded.weight === null,
    'hand-edited profile values are bounded, and an unknown sex is "not stated"');

  stored = 'not json{';
  const broken = sandbox.readProfileBody();
  assert(broken.weight === null && broken.height === null,
    'a malformed profile reads as "nothing stated" instead of throwing');

  // The real-trip mapper carries all four onto the scenario.
  stored = JSON.stringify({ weight: 82, height: 180, age: 41, sex: 'female' });
  const mapped = sandbox.tripDraftScenario({ activity: 'hike', durationDays: 2 });
  assert(mapped.userWeight === 82 && mapped.userHeight === 180 && mapped.userAge === 41 && mapped.userSex === 'female',
    'tripDraftScenario carries the profile stature onto the scenario');
});

// ── WHO IS COMING ───────────────────────────────────────────────────────────
// The draft's `participants` field has no writer anywhere in the app, so a
// deployed trip with a crew of four used to plan for ONE person on every
// surface that maps a real draft (the Active Trip status card, the Gear Pack's
// Water Carry / Food Rations rows, the trip's consumables summary). The crew
// roster is the record that exists, so it decides the party.
(function crewRosterDecidesTheParty() {
  const crew = {
    crew_explorers_list: JSON.stringify([
      { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
      { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80, height: 160, age: 45, sex: 'female' },
      { memberId: 'exp-2', name: 'Away Sam', type: 'explorer', weight: 90, isActive: false },
    ]),
    crew_partners_list: JSON.stringify([
      { memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 25, lifeStage: 'puppy' },
    ]),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: (k) => (Object.prototype.hasOwnProperty.call(crew, k) ? crew[k] : null) },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const mapped = sandbox.tripDraftScenario({ activity: 'hike', durationDays: 3 });
  const names = mapped.participants.map((m) => m.name);
  assert(names.indexOf('Ada') !== -1 && names.indexOf('Rex') !== -1,
    'a draft with no participants plans the roster (got ' + JSON.stringify(names) + ')');
  assert(names.indexOf('Alex') === -1, 'the leader is not a second participant (they are "You")');
  assert(names.indexOf('Away Sam') === -1, 'a member marked Away is not on the trip');
  assert(mapped.participants.every((m) => m.selected === true),
    'roster members arrive selected — a real trip brings the people on it');
  const rex = mapped.participants.filter((m) => m.name === 'Rex')[0];
  assert(rex && rex.type === 'pet' && rex.lifeStage === 'puppy',
    'a pet keeps its type and life stage through the roster mapping');
  const ada = mapped.participants.filter((m) => m.name === 'Ada')[0];
  assert(ada && ada.height === 160 && ada.age === 45 && ada.sex === 'female',
    'and a person keeps the optional stature the Crew editor recorded');

  // …and the party CHANGES the plan, which is the whole point.
  const withCrew = sandbox.calculateScenario(Object.assign(mapped, { resupplyDays: 3 }));
  const soloWindow = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const soloSandbox = { window: soloWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(soloSandbox);
  loadScenario(soloSandbox);
  const solo = soloSandbox.calculateScenario(Object.assign(soloSandbox.tripDraftScenario({ activity: 'hike', durationDays: 3 }), { resupplyDays: 3 }));
  assert(withCrew.totalWater > solo.totalWater && withCrew.totalCalories > solo.totalCalories,
    'a trip with crew needs more water and food than the same trip alone ('
    + withCrew.totalWater + 'L vs ' + solo.totalWater + 'L)');
  assert(withCrew.people.length === 2 && withCrew.pets.length === 1,
    'and the per-member split lists the leader, the crew member and the animal');
  assert(withCrew.people[1].restRefined === true && withCrew.pets[0].restRefined === true,
    'with the refined rates the roster recorded (Ada\'s stature, Rex\'s puppy stage)');

  // A draft that STATES its own participants is authoritative: a caller that has
  // already resolved the party (the interactive planner, with the user's ticks)
  // must not have the roster added behind it.
  const stated = sandbox.tripDraftScenario({
    activity: 'hike', durationDays: 3,
    participants: [{ id: 'bo', name: 'Bo', type: 'person', weight: 80, selected: false }],
  });
  assert(stated.participants.length === 1 && stated.participants[0].name === 'Bo'
    && stated.participants[0].selected === false,
    'a stated participant list wins over the roster, ticks and all');

  // A roster with only the leader (or none) yields no party, not a phantom one.
  const soloRoster = { crew_explorers_list: JSON.stringify([{ memberId: '__self__', name: 'Alex', type: 'explorer' }]) };
  const soloWin = { NUTRITION_CONFIG, localStorage: { getItem: (k) => soloRoster[k] || null } };
  const soloSb = { window: soloWin, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(soloSb);
  loadScenario(soloSb);
  assert(soloSb.tripDraftScenario({ activity: 'hike', durationDays: 2 }).participants.length === 0,
    'a roster holding only the leader contributes no participants');

  // A malformed roster is a solo trip, never a throw.
  const junkWin = { NUTRITION_CONFIG, localStorage: { getItem: () => 'not json{' } };
  const junkSb = { window: junkWin, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(junkSb);
  loadScenario(junkSb);
  assert(junkSb.tripDraftScenario({ activity: 'hike', durationDays: 2 }).participants.length === 0,
    'a malformed roster is a solo trip');
})();

// ── WHO IS COMING ON THIS TRIP (the draft's own "Who" list) ───────────────
// The roster is who you HAVE; `draft.crew` is who is COMING. They used to be
// the same answer, so a solo hike carried a dog that stayed home: its water
// and food in the estimate, and (through GearPackCore's Companion gate) a
// Companion gear block with a "pack the dog's bowl" recommendation. The
// designer already wrote `crew` for exactly this, and the Briefing crew cell,
// the Trip Dialer companion card and the Trip Summary chip already honoured it.
(function theDraftsCrewListNarrowsTheParty() {
  const crew = {
    crew_explorers_list: JSON.stringify([
      { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
      { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80 },
    ]),
    crew_partners_list: JSON.stringify([
      { memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 25 },
    ]),
  };
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: (k) => (Object.prototype.hasOwnProperty.call(crew, k) ? crew[k] : null) },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  // The user's trip: solo, the dog left at home.
  const soloTrip = sandbox.tripDraftScenario({ activity: 'hike', durationDays: 1, crew: 'exp-1' });
  const soloNames = soloTrip.participants.map((m) => m.name);
  assert(soloNames.indexOf('Rex') === -1,
    'a dog on the roster who is not in the draft crew is NOT on the trip (got ' + JSON.stringify(soloNames) + ')');

  // …and the pet's consumables leave the plan with it.
  const soloResult = sandbox.calculateScenario(Object.assign(sandbox.tripDraftScenario({
    activity: 'hike', durationDays: 1, crew: 'exp-1',
  }), { resupplyDays: 1 }));
  assert(soloResult.pets.length === 0 && soloResult.petWater === 0 && soloResult.petCalories === 0,
    'a solo trip plans no pet water and no pet calories');
  const soloRows = sandbox.deriveHydrationRows(soloResult, (k, f) => f).map((r) => r.name);
  assert(soloRows.filter((n) => /^Pet (Water|Food)/.test(n)).length === 0,
    'and derives no Pet Water / Pet Food gear rows (got ' + JSON.stringify(soloRows) + ')');

  // The whole roster still comes when the draft states nothing — a draft that
  // never went through the designer must not silently shrink a real trip.
  assert(sandbox.tripDraftScenario({ activity: 'hike', durationDays: 1 }).participants.length === 2,
    'a draft with no crew statement still plans the whole roster');
  assert(sandbox.resolveTripParticipants({ crew: '   ' }).length === 2,
    'a blank crew string is not a statement');

  // The designer's solo MODE: a trip shape, not a member id, so it matches no
  // roster entry and resolves to nobody but you.
  assert(sandbox.tripDraftScenario({ activity: 'hike', durationDays: 1, crew: 'solo' }).participants.length === 0,
    'crew="solo" is a solo trip — the leader alone');

  // Selecting the dog brings it back: the resolver narrows, it does not ban.
  const dogTrip = sandbox.tripDraftScenario({ activity: 'hike', durationDays: 1, crew: 'exp-1,prt-1' });
  assert(dogTrip.participants.map((m) => m.name).indexOf('Rex') !== -1,
    'a pet IN the crew list is on the trip');

  // Ids that no longer exist on the roster contribute nobody (a stale CSV must
  // not invent a phantom member).
  assert(sandbox.resolveTripParticipants({ crew: 'exp-1,ghost-9' }).map((m) => m.name).join(',') === 'Ada',
    'an unknown id in the crew list contributes nobody');
})();

// ── The shared member wording (two surfaces print it) ──────────────────────
(function memberWordingIsShared() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const t = (key, fallback) => fallback;

  assert(sandbox.memberStatureLabel({ type: 'person', weight: 80 }, t) === '',
    'a member who stated nothing states nothing');
  assert(sandbox.memberStatureLabel({ height: 160, age: 45, sex: 'female' }, t) === '160 cm · 45 years · Female',
    'a person reads back their height, age and sex (got ' + sandbox.memberStatureLabel({ height: 160, age: 45, sex: 'female' }, t) + ')');
  assert(sandbox.memberStatureLabel({ lifeStage: 'puppy' }, t) === 'Puppy',
    'an animal reads back its life stage');
  assert(sandbox.memberStatureLabel({ type: 'pet', weight: 25 }, t) === '',
    'an animal with no stage states nothing');

  // The badge has THREE states, and the third is the honest one: inputs that
  // were recorded but could not be used (an under-18) must not read as if they
  // moved the number.
  assert(sandbox.memberEstimateBadge({ restRefined: true }, t) === 'personalised',
    'a refined member reads personalised');
  assert(sandbox.memberEstimateBadge({ restRefined: false, age: 12, height: 140, sex: 'male' }, t) === 'standard estimate',
    'a stated-but-unusable member reads standard estimate');
  assert(sandbox.memberEstimateBadge({ restRefined: false }, t) === '',
    'and a member who stated nothing gets no badge at all');

  // Every intensity band must be identifiable: `hard` and `veryHard` used to
  // share 🔥, so the top band was indistinguishable on both surfaces that
  // render this table.
  (function () {
    const sb = { window: {}, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    loadScenario(sb);
    const icons = Object.keys(sb.INTENSITIES).map((k) => sb.INTENSITIES[k].icon);
    assert(icons.length === 4, 'four intensity bands (got ' + icons.length + ')');
    assert(new Set(icons).size === icons.length,
      'each band has its own glyph (got ' + icons.join(' ') + ')');
  })();
})();

// ── Part B: the dashboard scenario (ONE stored state, ONE builder) ──────────
//
// Outside a trip the "what if" had TWO states: the full widget persisted its own
// sandbox under `htfp_scenario_state` and the panel kept five module vars. The
// compact card read the widget's copy and rebuilt the scenario itself with no
// draft base and no profile, so the same question got three answers. The service
// now owns the key, the patch, the party rule and the change signal.

function dashboardStore(seed) {
  const map = Object.assign({}, seed || {});
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: (k) => { delete map[k]; },
    _map: map,
  };
}

function loadDashboardSandbox(store, extraWindow) {
  const window = Object.assign({ NUTRITION_CONFIG, localStorage: store }, extraWindow || {});
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  return sandbox;
}

(function dashboardScenarioDefaults() {
  const sb = loadDashboardSandbox(dashboardStore());
  assert(sb.readDashboardScenario() === null,
    'no stored scenario reads as "never customised", not as zeroes');
  const scen = sb.dashboardScenario({});
  assert(scen.duration === 8,
    'a dashboard day is 8 h of active time (the constant the dead hours slider left behind, got ' + scen.duration + ')');
  assert(scen.activity === 'hike' && scen.intensity === 'moderate' && scen.temperature === 'mild',
    'the neutral outing is the default, not the draft\'s leftovers');
  assert(scen.resupplyDays === 1,
    'one day by default — NOT the old panel\'s hardcoded 2 (got ' + scen.resupplyDays + ')');
  assert(scen.participants.length === 0, 'solo until a party is stated');
  const result = sb.calculateScenario(scen);
  assert(result.tripDays === 1 && result.people.length === 1,
    'and the engine plans one day for one person (got ' + result.tripDays + ' day / ' + result.people.length + ' people)');
})();

(function dashboardScenarioPatchIsTheOnlyOverride() {
  const store = dashboardStore();
  const sb = loadDashboardSandbox(store);
  const merged = sb.writeDashboardScenario({ activity: 'run', intensity: 'mod', temperature: 'hot', resupplyDays: 3, partySize: 2 });
  assert(merged.intensity === undefined,
    'the retired effort dial stores nothing (got ' + merged.intensity + ')');
  assert(merged.resupplyDays === 3 && merged.partySize === 2, 'the stated axes are stored');
  assert(store._map[sb.DASHBOARD_SCENARIO_KEY], 'and persisted under the ONE key');
  const scen = sb.dashboardScenario({ activity: 'walk', temperature: 'cool' });
  assert(scen.activity === 'run' && scen.temperature === 'hot',
    'the stored patch beats the draft (' + scen.activity + '/' + scen.temperature + ')');
  assert(scen.resupplyDays === 3, 'the stored length survives');
  assert(scen.intensity === 'veryHard',
    'effort follows the activity through the shared grade \u2014 a simulated run waters like a run (got ' + scen.intensity + ')');
  assert(sb.calculateScenario(scen).tripDays === 3,
    'resupplyDays rides the RAW input into the engine (normalizeScenario drops it)');
  assert(scen.participants.length === 1 &&
    scen.participants[0].weight === sb.DEFAULT_COMPANION_WEIGHT,
    'partySize 2 is you plus one synthetic companion at the default weight');
})();

(function dashboardScenarioPartyNeverDropsACrewMember() {
  const roster = JSON.stringify([
    { memberId: 'sam', name: 'Sam', type: 'explorer', weight: 74 },
    { memberId: 'milo', name: 'Milo', type: 'partner', weight: 30 },
  ]);
  const sb = loadDashboardSandbox(dashboardStore({ crew_explorers_list: roster }));

  let scen = sb.dashboardScenario({}, { patch: { partySize: 1, crew: { sam: { selected: true } } } });
  assert(scen.participants.length === 1 && scen.participants[0].id === 'sam',
    'a selected crew member fills the party instead of a synthetic stand-in');

  scen = sb.dashboardScenario({}, { patch: { partySize: 2, crew: { sam: { selected: true, weight: 90 } } } });
  assert(scen.participants.length === 1 && scen.participants[0].weight === 90,
    'the crew row\'s own weight overrides the roster (got ' + scen.participants[0].weight + ')');

  scen = sb.dashboardScenario({}, { patch: { partySize: 1, crew: { sam: { selected: true }, milo: { selected: true } } } });
  assert(scen.participants.length === 2, 'an unticked member stays home, a ticked animal comes along');
  assert(sb.calculateScenario(scen).people.length === 2,
    'the animal does not consume a PEOPLE slot (you + Sam)');

  scen = sb.dashboardScenario({}, { patch: { partySize: 1, crew: { sam: { selected: true }, milo: { selected: true }, 'alex-b': { selected: true } } } });
  assert(scen.participants.length === 2,
    'only roster members can be selected; a stale id adds nobody');

  // The simulator's own animal case: a party that states a pet the roster does
  // not hold (the "1 person + 1 pet" option). The pet is planned, takes no
  // person slot, and gives the engine something to put pet rows on.
  scen = sb.dashboardScenario({}, { patch: { partySize: 1, petCount: 1 } });
  // `participants` is everyone BESIDES the user (the party is the user + this
  // list), so the animal case adds exactly one entry here.
  assert(scen.participants.length === 1 && scen.participants[0].type === 'pet',
    'the stated pet joins the party (got ' + JSON.stringify(scen.participants.map((m) => m.type)) + ')');
  const answered = sb.calculateScenario(scen);
  assert(answered.people.length === 1 && answered.pets.length === 1,
    'and it plans as an animal beside one person, not as a second person');
  assert(answered.petWater > 0 && answered.petCalories > 0,
    'so it drinks and eats (water ' + answered.petWater + ' L, ' + answered.petCalories + ' kcal)');

  // A people count CLEARS the animal: the options are alternatives, so the
  // panel writes petCount back to 0 with the count it picked.
  scen = sb.dashboardScenario({}, { patch: { partySize: 2, petCount: 0 } });
  assert(scen.participants.every((m) => m.type === 'person'),
    'no pet lingers after a people count is picked');
})();

(function dashboardScenarioMigratesTheWidgetKeyOnce() {
  const store = dashboardStore({
    htfp_scenario_state: JSON.stringify({
      duration: 4, activity: 'run', intensity: 'hard', temperature: 'hot', userWeight: 90,
    }),
  });
  const sb = loadDashboardSandbox(store);
  const migrated = sb.readDashboardScenario();
  assert(migrated.activity === 'run' && migrated.temperature === 'hot',
    'the axes that still have a control come across');
  assert(migrated.intensity === undefined,
    'the retired effort dial does not \u2014 effort follows the activity');
  assert(migrated.duration === undefined && migrated.userWeight === undefined,
    'duration and userWeight do NOT — their controls are gone (Part E)');
  const written = JSON.parse(store._map[sb.DASHBOARD_SCENARIO_KEY]);
  assert(written.activity === 'run' && written.duration === undefined,
    'the patch is written forward once');
  assert(store._map.htfp_scenario_state !== undefined,
    'and the legacy document is left in place for a downgrade');
  store._map.htfp_scenario_state = JSON.stringify({ activity: 'walk' });
  assert(sb.readDashboardScenario().activity === 'run',
    'a later read comes from the new key, not the legacy one');
})();

(function dashboardScenarioBoundsUntrustedState() {
  const sb = loadDashboardSandbox(dashboardStore({
    td_hydration_scenario: JSON.stringify({
      activity: 'teleport', intensity: 'nope', temperature: 'boiling',
      resupplyDays: 99, partySize: 0, companionWeight: 0,
      crew: { sam: { selected: 1, weight: 9999 }, bad: 'x' },
    }),
  }));
  const patch = sb.readDashboardScenario();
  assert(patch.activity === undefined,
    'an unknown activity is dropped, not forced back to the default');
  assert(patch.intensity === undefined, 'same for an unknown intensity');
  assert(patch.temperature === undefined, 'and an unknown temperature band');
  assert(patch.resupplyDays === sb.DASHBOARD_DAYS_MAX,
    'the day count is bounded (got ' + patch.resupplyDays + ')');
  assert(patch.partySize === 1, 'the party is bounded at one person');
  assert(patch.companionWeight === sb.CREW_WEIGHT_MIN,
    'a zero weight is clamped up to the row minimum (got ' + patch.companionWeight + ')');
  assert(patch.crew.sam.weight === sb.CREW_WEIGHT_MAX && patch.crew.sam.selected === true,
    'a crew weight is bounded and a truthy tick normalises');
  assert(patch.crew.bad === undefined, 'a non-object crew record is dropped');

  const broken = loadDashboardSandbox(dashboardStore({ td_hydration_scenario: 'not json{' }));
  assert(broken.readDashboardScenario() === null, 'malformed JSON reads as "never customised"');
})();

(function dashboardScenarioOneWriterOneSignal() {
  const store = dashboardStore();
  const events = [];
  const window = {
    NUTRITION_CONFIG,
    localStorage: store,
    CustomEvent: function (type, init) {
      this.type = type;
      this.detail = (init || {}).detail;
    },
  };
  const sandbox = {
    window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON,
    document: { dispatchEvent: (e) => events.push(e) },
  };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const seen = [];
  const off = sandbox.subscribeDashboardScenario((patch) => seen.push(patch));
  sandbox.writeDashboardScenario({ temperature: 'hot', crew: { sam: { selected: true, weight: 80 } } });
  sandbox.writeDashboardScenario({ crew: { sam: { weight: 84 } }, activity: 'run' });
  assert(seen.length === 2, 'every write notifies once (got ' + seen.length + ')');
  assert(seen[1].temperature === 'hot' && seen[1].activity === 'run',
    'a write MERGES: the activity pill does not clobber the weather');
  assert(seen[1].crew.sam.weight === 84 && seen[1].crew.sam.selected === true,
    'and the crew merge keeps the tick when only the weight moves');
  assert(events.length === 2 && events[0].type === 'td:hydration-changed',
    'the writer is the ONE dispatcher of the change signal');
  assert(events[0].detail.scenario.temperature === 'hot',
    'and the signal carries the merged patch');
  off();
  sandbox.writeDashboardScenario({ temperature: 'cool' });
  assert(seen.length === 2, 'unsubscribe stops the notifications');
  assert(events.length === 3, 'but the document signal still fires for the other surfaces');
})();

(function dashboardScenarioLengthComesFromTheDraft() {
  const sb = loadDashboardSandbox(dashboardStore());
  assert(sb.dashboardScenario({ nights: 3 }).resupplyDays === 4,
    'a 3-night draft plans 4 days when the user has not stated one');
  assert(sb.dashboardScenario({ nights: 3 }, { patch: { resupplyDays: 1 } }).resupplyDays === 1,
    'but a stated day count wins over the draft');
  assert(sb.dashboardScenario({}, { patch: { resupplyDays: 0 } }).resupplyDays === 1,
    'a zero-length day count is not a plan');
})();

(function dashboardScenarioAppliesTheProfile() {
  const sb = loadDashboardSandbox(dashboardStore({
    td_user_profile: JSON.stringify({ weight: 82, height: 180, age: 40, sex: 'male' }),
  }));
  const scen = sb.dashboardScenario({});
  assert(scen.userWeight === 82, 'the profile weight is the scenario weight (got ' + scen.userWeight + ')');
  assert(scen.userHeight === 180 && scen.userAge === 40 && scen.userSex === 'male',
    'and the optional stature travels, so the card gets the SAME refinement the profile earns');
  const result = sb.calculateScenario(scen);
  assert(result.people[0].restRefined === true,
    'which is what makes the resting rate personalised rather than flat');
})();

// ── A RESUMED, STALE TRIP KEEPS ITS OWN CONDITIONS ────────────────────────
// User report 2026-11-29: after restarting the app and resuming a trip whose
// window had passed, the Hydration & Nutrition rows went crazy ("like 8 liters
// of water"), and the requirement is explicit: "once the trip is created, the
// hydration recommendations should be based on the original window and
// conditions, not new ones". Two rules keep that true — a running trip whose
// window has passed never reads today's weather, and the first answer a created
// trip states records THAT plan.
(function aStaleRunningTripNeverReadsTodaysWeather() {
  const mem = new Map([
    ['td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4,
      startDate: '2026-10-10', distance: 6,
    })],
  ]);
  const store = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  // TODAY is a heatwave at the trailhead: 35 °C. Nothing about that is this
  // trip's weather — its window is three weeks gone.
  const win = {
    NUTRITION_CONFIG,
    localStorage: store,
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 35 } }) },
  };
  const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  const draft = JSON.parse(mem.get('td_shell_designer_draft'));
  assert(sb.tripWindowEnded(draft) === true, 'precondition: the trip\u2019s window has passed');
  // Before deployment (a draft being DESIGNED for a past date) the live reading
  // is the only forecast there is, so the preview keeps it.
  assert(sb.resolveTripTempC(draft) === 35,
    'a draft still being planned previews today\u2019s reading (got ' + sb.resolveTripTempC(draft) + ')');

  store.setItem('mission_deployed_at', String(Date.now() - 3 * 24 * 3600e3));
  assert(sb.tripRunning() === true, 'precondition: the trip is running');
  assert(sb.resolveTripTempC(draft) === null,
    'a running trip whose window passed reads no temperature from today (got '
      + sb.resolveTripTempC(draft) + ')');
  assert(sb.tripDraftScenario(draft).temperature !== 'hot',
    'so the stale trip is not re-planned for today\u2019s heatwave (got '
      + sb.tripDraftScenario(draft).temperature + ')');

  // …and the plan it states is a four-hour hike's, not a heatwave day's.
  const plan = sb.tripPlanResult(draft);
  assert(plan && plan.totalWater > 0 && plan.totalWater < 4,
    'the resumed trip\u2019s water stays a day out\u2019s (got '
      + JSON.stringify(plan && plan.totalWater) + ')');
})();

(function theFirstAnswerACreatedTripStatesIsRecorded() {
  const mem = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6 })],
  ]);
  const store = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const win = {
    NUTRITION_CONFIG,
    localStorage: store,
    __tdWeatherService: { getWeatherData: () => ({ current: { temp: 9 } }) },
  };
  const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  store.setItem('mission_deployed_at', String(Date.now()));
  const first = sb.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(first && first.totalWater > 0, 'the created trip states a plan');
  assert(sb.frozenTripResult() && sb.frozenTripResult().totalWater === first.totalWater,
    'and the answer itself recorded it, with no planner confirm in between');

  // Conditions move after the restart: a different draft and a heatwave.
  mem.set('td_shell_designer_draft', JSON.stringify({
    origin: 'Sierra', activity: 'run', durationDays: 3, durationHours: 9, distance: 40,
  }));
  win.__tdWeatherService = { getWeatherData: () => ({ current: { temp: 35 } }) };
  const after = sb.tripPlanResult();
  assert(after && after.totalWater === first.totalWater && after.totalCalories === first.totalCalories,
    'a later read states the SAME plan, whatever the app sees now (got '
      + (after && after.totalWater) + ' vs ' + first.totalWater + ')');
})();

// A PLAN THAT DOES NOT KNOW THE MEALS' WATER IS NEVER RECORDED (user report
// 2026-12-11: "water for cooking disappeared after I packed"). The snapshot is a
// promise and a frozen plan is returned AS IS, so a caller that never stated
// `opts.cookWaterL` used to freeze `cookWaterL: 0` into the trip — and the
// "Cooking & soaking water" line under Water Carry could never come back,
// because no later caller's figure is read once a snapshot exists.
(function aPlanWithoutTheMealsWaterIsNotRecorded() {
  const mem = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', durationDays: 1, durationHours: 4, distance: 6 })],
    ['mission_deployed_at', String(Date.now())],
  ]);
  const store = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
  const win = { NUTRITION_CONFIG, localStorage: store };
  const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  // A caller that owns no meal picks states no figure: it still gets an answer
  // (the drinking estimate), but it may not pin the trip to it.
  const bare = sb.tripPlanResult();
  assert(bare && bare.totalWater > 0, 'the plan still answers a bare caller');
  assert(store.getItem('td_hnp_frozen_plan') == null,
    'but a plan that never stated the meals\u2019 water is NOT recorded as the trip\u2019s');

  // A caller that owns the picks states them — that answer IS the trip's plan.
  const cooked = sb.tripPlanResult(null, null, { cookWaterL: 0.6 });
  assert(cooked && Number(cooked.cookWaterL) === 0.6,
    'the stated cook water is what the plan prices (got ' + JSON.stringify(cooked && cooked.cookWaterL) + ')');
  const frozen = sb.frozenTripResult();
  assert(frozen && Number(frozen.cookWaterL) === 0.6,
    'and the recorded plan carries it, so a later read cannot lose it (got '
      + JSON.stringify(frozen && frozen.cookWaterL) + ')');

  // The line the reader sees under Water Carry is derived from that figure.
  const names = sb.deriveHydrationRows(frozen, (k, f) => f).map((r) => r.name);
  assert(names.some((n) => /Cook & soak water/.test(n)),
    'so the pack still draws the cooking-water share (got ' + JSON.stringify(names) + ')');

  // …and the snapshots written while a bare call could record one are retired:
  // a v5 plan may carry `cookWaterL: 0` whatever the meals asked for.
  store.setItem('td_hnp_frozen_plan', JSON.stringify({
    v: 5, deployStamp: Number(store.getItem('mission_deployed_at')), at: 1,
    result: { totalWater: 4.4, humanWater: 4.4, electrolytes: 6, foodKg: 0.8, cookWaterL: 0 },
  }));
  assert(sb.frozenTripResult() === null,
    'a v5 snapshot is not a plan to quote (it may have lost the meals\u2019 water)');
})();

// A STARTED TRIP PRICES THE PARTY IT STARTED WITH, NEVER THE WHOLE ROSTER.
// (user report 2026-11-29: after starting a trip, restarting the app and
// resuming, the gear checklist read "Agua para llevar 7.8L" while the plan card
// beside it read 1.5 L.) A resumed draft that states no `crew` yet used to be
// answered with EVERY roster member, so the crew list decided a solo walk's
// water. Choosing a party explicitly must still win.
(function startedTripDoesNotPriceTheWholeRoster() {
  const mem = new Map();
  const store = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => mem.delete(k),
  };
  store.setItem('crew_explorers_list', JSON.stringify([
    { memberId: 'exp-1', name: 'Ana', weight: 65 },
    { memberId: 'exp-2', name: 'Luis', weight: 80 },
    { memberId: 'exp-3', name: 'Marta', weight: 58 },
    { memberId: 'exp-4', name: 'Pau', weight: 72 },
  ]));
  store.setItem('crew_partners_list', JSON.stringify([
    { memberId: 'prt-1', name: 'Sora', type: 'partner', weight: 25 },
  ]));
  const win = { NUTRITION_CONFIG, localStorage: store };
  const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  const draft = { origin: 'Sierra', activity: 'walk', intensity: 'suave', durationHours: 8,
    startDate: '2026-11-30T08:00', tempLow: 6, tempHigh: 11 };
  const priced = () => sb.calculateScenario(sb.tripDraftScenario(draft));

  // Before the trip starts the roster IS the party the designer is asking about.
  const design = priced();
  assert(design.humanWater > 4,
    'precondition: planning the four-person roster is a big carry (got ' + design.humanWater + ')');

  // The trip starts; the resumed draft states no party (a restore that has not
  // landed, an older server copy).
  store.setItem('mission_deployed_at', String(Date.now()));
  const resumed = priced();
  assert(resumed.humanWater > 0, 'the resumed trip still states a plan (got ' + resumed.humanWater + ')');
  assert(resumed.humanWater < design.humanWater / 2,
    'and it is not the whole roster\u2019s (got ' + resumed.humanWater + ' vs ' + design.humanWater + ')');

  // AFTER A RESTART the local deploy stamp may be missing: the Active Trip's
  // mount writes it, and the gear pack can derive its rows first (user report
  // 2026-11-29: "we still got the issue with the resuming a trip … adding crazy
  // water amounts", 7.8 L beside a card stating 0.4 L). The trip's own confirm
  // state is the app's other "this trip is running" marker, so it answers too.
  store.removeItem('mission_deployed_at');
  win.tdTripConfirmState = { tripState: 'active', startedAt: Date.now() };
  const afterRestart = priced();
  assert(afterRestart.humanWater > 0 && afterRestart.humanWater < design.humanWater / 2,
    'a restart without the local stamp still reads the trip as running (got '
      + afterRestart.humanWater + ' vs ' + design.humanWater + ')');

  // THE TRIP'S OWN SNAPSHOT OUTRANKS A RE-DERIVATION: it records the stamp it
  // was taken under, so a restart that lost the local stamp still states the
  // plan the trip started with (user report 2026-11-29: "instead of respecting
  // the previously shown and confirmed pack").
  store.setItem(sb.FROZEN_PLAN_KEY, JSON.stringify({
    v: sb.FROZEN_PLAN_VERSION, deployStamp: 111, result: { waterCarryL: 0.4, foodCarryKg: 0.3 }
  }));
  const snap = sb.frozenTripResult();
  assert(snap && Number(snap.waterCarryL) === 0.4,
    'a lost local stamp still reads the trip\u2019s own plan snapshot (got '
      + (snap && snap.waterCarryL) + ')');
  store.removeItem(sb.FROZEN_PLAN_KEY);

  // …and with no evidence of a trip at all, the roster IS the party: a designer
  // planning an outing is asking about the people on the roster.
  win.tdTripConfirmState = null;
  const designAgain = priced();
  assert(Math.abs(designAgain.humanWater - design.humanWater) < 0.01,
    'no trip evidence keeps the roster answer (got ' + designAgain.humanWater + ')');

  // A SHELL THAT STILL SAYS 'dashboard' DOES NOT UN-START THE TRIP (user report
  // 2026-11-30: a freshly created trip's checklist was "pre filled with
  // dashboard hydration and nutrition mock meals and water values", and opening
  // the planner "fixed" it). The live mode is written by the mount that paints
  // the trip, so the trip's first paint could read 'dashboard' while the deploy
  // stamp already said otherwise — and the roster was priced into the bag.
  store.setItem('mission_deployed_at', String(Date.now()));
  win.globalShellMode = { currentMode: 'dashboard' };
  assert(sb.tripRunning() === true,
    'a live dashboard mode does not un-start a deployed trip');
  const firstPaint = priced();
  assert(firstPaint.humanWater < design.humanWater / 2,
    'so a created trip\u2019s first paint is not priced with the roster (got '
      + firstPaint.humanWater + ' vs ' + design.humanWater + ')');
  win.globalShellMode = null;

  // A party the draft DOES state still wins.
  store.setItem('mission_deployed_at', String(Date.now()));
  const chosen = sb.calculateScenario(sb.tripDraftScenario(Object.assign({}, draft, { crew: 'exp-1,prt-1' })));
  assert(chosen.humanWater > resumed.humanWater,
    'and a stated party is priced above the solo fallback (got ' + chosen.humanWater + ')');
})();

// A TRIP THAT STATES ITS WINDOW IS AS LONG AS ITS WINDOW (user report
// 2026-12-04: "for this trip seem super low" — a 2-day walk, Fri 22:15 →
// Sun 07:00, priced as a single ~8 h outing: 1.2 L of fluids, 2 tabs and
// 1,475 kcal for 33 hours out). The draft's duration control can still say one
// day; the dates say two, and the dates are what every other surface states.
(function theWindowIsALength() {
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: () => null },
    // The app's canonical end; the draft's own endDate/endTime is the fallback.
    tdTripEndDate: (d) => new Date(String(d.endDate) + 'T' + (d.endTime || '00:00') + ':00'),
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const weekend = { activity: 'walk', startDate: '2026-12-04', startTime: '22:15', endDate: '2026-12-06', endTime: '07:00' };
  assert(sandbox.tripDayCount(weekend) === 2,
    'a 33 h window is two days (got ' + sandbox.tripDayCount(weekend) + ')');

  // The duration control left on its default does not shrink the trip.
  const leftOnOneDay = Object.assign({}, weekend, { durationDays: 1, durationHours: 7.75 });
  const priced = sandbox.calculateScenario(sandbox.tripDraftScenario(leftOnOneDay));
  assert(priced.tripDays === 2, 'the plan prices both days (got ' + priced.tripDays + ')');
  // THE WINDOW BOUNDS THE DAY MODEL (user report 2026-12-09): two calendar days
  // are not necessarily 48 hours, so a 33 h window is priced as 33 h — the old
  // figures here (4.7 L / 12,850 kcal) charged two whole 24 h clocks. The point
  // of the assertions is unchanged: this is a trip, not the 1.2 L single outing
  // the report was about.
  assert(priced.totalWater >= 2.5, 'two days out needs litres, not one (got ' + priced.totalWater + ')');
  assert(priced.electrolytes >= 4, 'and the tabs follow the water (got ' + priced.electrolytes + ')');
  assert(priced.totalCalories >= 3000, 'and two days of food energy (got ' + priced.totalCalories + ')');
  assert(priced.foodKg >= 0.7, 'which is a carried kilogram, not 0.37 (got ' + priced.foodKg + ')');
  assert(priced.activeHours + priced.restHours <= 33.5,
    'and the plan prices the 33 h it spans, not two full 24 h days (got '
      + (priced.activeHours + priced.restHours) + ' h)');

  // A DAY OUT IS STILL ONE DAY, and the window never invents a night.
  const dayOut = { activity: 'walk', startDate: '2026-12-04', startTime: '08:00', endDate: '2026-12-04', endTime: '17:34' };
  assert(sandbox.tripDayCount(dayOut) === 1,
    'a 9.5 h day trip is one day (got ' + sandbox.tripDayCount(dayOut) + ')');
  const dayPriced = sandbox.calculateScenario(sandbox.tripDraftScenario(dayOut));
  assert(dayPriced.tripDays === 1 && dayPriced.totalWater < 4,
    'and it keeps its single-outing plan (got ' + dayPriced.totalWater + ' L)');

  // A STATED LENGTH STILL WINS WHEN IT IS THE LONGER ONE.
  assert(sandbox.tripDayCount(Object.assign({}, dayOut, { durationDays: 3 })) === 3,
    'a three-day control over a one-day window stays three days');
  // …and a draft with no window at all still answers "no length stated".
  assert(sandbox.tripDayCount({}) === 0, 'no dates and no length is still no answer');
})();

// A KNOWN ROUTE PRICES A MULTI-DAY TRIP TOO, AND THE WINDOW BOUNDS ITS HOURS
// (user report 2026-12-09: an 11.5 km two-day trip — 24.6 h, 07:00 → 07:36 —
// was priced as 16 h of hiking and 9,175 kcal, and the "cool · 12°C" band
// looked like it had been priced when the heat tiers make it a no-op).
(function aRoutePricesTheTripItIsOn() {
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: () => null },
    tdTripEndDate: (d) => new Date(String(d.endDate) + 'T' + (d.endTime || '00:00') + ':00'),
    // The route's moving time at a hiker's pace: 3.6 km/h, priced by the one
    // estimator the app's route UI uses.
    RouteUiHelpers: {
      estimateRouteDurationSec: (route) => ({ sec: ((Number(route && route.distance) || 0) / 3.6) * 3600, source: 'pace' }),
      resolveActiveRoute: () => null,
    },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const draft = {
    activity: 'hike', intensity: 'moderate', temperature: 'cool',
    startDate: '2026-12-10', startTime: '07:00',
    endDate: '2026-12-11', endTime: '07:36',
    durationDays: 2, distance: 11.5,
  };
  assert(sandbox.tripDayCount(draft) === 2, 'precondition: the draft spans two calendar days');
  const scen = sandbox.tripDraftScenario(draft);
  assert(scen.activeHours > 2 && scen.activeHours < 5,
    'the ROUTE states the effort — 11.5 km is ~3 h of walking, not the day model\u2019s 16 (got '
      + scen.activeHours + ' h)');
  assert(scen.tripWindowHours > 24 && scen.tripWindowHours < 25,
    'and the hours the trip spans ride beside it (got ' + scen.tripWindowHours + ' h)');

  const plan = sandbox.calculateScenario(scen);
  assert(plan.activeHours > 2 && plan.activeHours < 5,
    'the plan prices that effort (got ' + plan.activeHours + ' h active)');
  assert(Math.abs((plan.activeHours + plan.restHours) - 24.6) < 0.6,
    'and the hours it prices are the hours the trip spans, not two 24 h clocks (got '
      + (plan.activeHours + plan.restHours) + ' h)');
  assert(plan.totalCalories < 5500,
    'so the fuel is the trip\u2019s, not the 9,175 kcal the day model charged (got ' + plan.totalCalories + ')');
  assert(plan.distanceKm === 0 && plan.caloriesSource === 'rate',
    'a multi-day trip keeps the hourly calorie model (distance pricing is a single-outing rule)');

  // THE BAND IS NOT THE MULTIPLIER. The heat tiers start at 25 °C, so a cool
  // trip is priced at 1.0 — and the result says so instead of leaving the reader
  // to guess whether 12 °C was accounted for.
  assert(plan.temperatureC === 12 && plan.temperatureMultiplier === 1,
    'a cool 12 °C trip states its band AND its ×1 multiplier (got '
      + plan.temperatureC + ' °C ×' + plan.temperatureMultiplier + ')');
  const hotPlan = sandbox.calculateScenario(sandbox.tripDraftScenario(Object.assign({}, draft, { temperature: 'hot' })));
  assert(hotPlan.temperatureMultiplier === 1.5,
    'and a hot trip carries the tier\u2019s real multiplier (got ×' + hotPlan.temperatureMultiplier + ')');
  assert(hotPlan.totalWater > plan.totalWater,
    'which is what makes heat cost water (hot ' + hotPlan.totalWater + ' L vs cool ' + plan.totalWater + ' L)');
})();

// A SNAPSHOT PRICED FOR A SHORTER TRIP IS NOT THIS TRIP'S PLAN (user report
// 2026-12-04: "the gear checklist seem to be showing different data than
// hydratation and nutrition, that should never happen"). The trip was frozen
// while the engine still priced its window as one day, so the checklist quoted
// Water Carry 1.0L / Electrolyte Tabs x2 beside a planner stating the two-day
// plan. `tripDays` is the multiplier behind every figure, so a snapshot that
// prices fewer days than the trip's own dates state is refused and re-derived.
(function aSnapshotPricedForAShorterTripIsRefused() {
  const memory = new Map();
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  const window = { NUTRITION_CONFIG, localStorage: store };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const STAMP = 4242;
  store.setItem('mission_deployed_at', String(STAMP));
  store.setItem('td_shell_designer_draft', JSON.stringify({
    activity: 'walk', startDate: '2026-12-04', startTime: '22:15',
    endDate: '2026-12-06', endTime: '07:00', durationDays: 0.1,
  }));
  const snap = (result) => store.setItem('td_hnp_frozen_plan', JSON.stringify({
    v: sandbox.FROZEN_PLAN_VERSION, deployStamp: STAMP, at: 1, result,
  }));
  assert(sandbox.tripDayCount({ startDate: '2026-12-04', startTime: '22:15', endDate: '2026-12-06', endTime: '07:00' }) === 2,
    'precondition: the trip\u2019s dates state two days');

  // The one-day plan the checklist was really frozen with.
  snap({ totalWater: 1.2, humanWater: 1.0, electrolytes: 2, foodKg: 0.37, totalCalories: 1475, tripDays: 1 });
  assert(sandbox.frozenTripResult() === null,
    'a snapshot priced for one day is refused by a two-day window');
  const plan = sandbox.tripPlanResult(null, null, { cookWaterL: 0 });
  assert(plan && Number(plan.tripDays) >= 2,
    'so the trip re-derives a plan for its whole window (got ' + (plan && plan.tripDays) + ')');
  const names = sandbox.deriveHydrationRows(plan, (k, f) => f).map((r) => r.name);
  assert(names.indexOf('Water Carry 1.0L') === -1,
    'and no surface draws the one-day row (got ' + JSON.stringify(names) + ')');
  const reFrozen = sandbox.frozenTripResult();
  assert(reFrozen && Number(reFrozen.tripDays) >= 2,
    'the corrected plan is what the next read quotes (got ' + (reFrozen && reFrozen.tripDays) + ')');
  const recorded = JSON.parse(store.getItem('td_hnp_frozen_plan')) || {};
  assert(Number(recorded.windowDays) === 2,
    'and it records the window it was priced for (got ' + recorded.windowDays + ')');

  // …AND A DRAFT THAT MOVES AFTERWARDS DOES NOT MOVE IT: the witness is the
  // snapshot's own window, not today\u2019s draft. This is the mid-trip rule the
  // snapshot exists for, kept intact by recording the window beside the plan.
  store.setItem('td_shell_designer_draft', JSON.stringify({
    activity: 'run', startDate: '2026-12-04', startTime: '22:15',
    endDate: '2026-12-08', endTime: '07:00', durationDays: 3,
  }));
  const afterEdit = sandbox.frozenTripResult();
  assert(afterEdit && Number(afterEdit.tripDays) >= 2,
    'a longer draft after the start leaves the trip\u2019s plan alone (got '
      + (afterEdit && afterEdit.tripDays) + ')');
  store.setItem('td_shell_designer_draft', JSON.stringify({
    activity: 'walk', startDate: '2026-12-04', startTime: '22:15',
    endDate: '2026-12-06', endTime: '07:00', durationDays: 0.1,
  }));

  // A snapshot that prices the WHOLE window is still the trip's plan…
  snap({ totalWater: 4.3, humanWater: 4.3, electrolytes: 7, foodKg: 1.29, totalCalories: 5150, tripDays: 2 });
  const kept = sandbox.frozenTripResult();
  assert(kept && Number(kept.totalWater) === 4.3, 'a snapshot for the whole window is kept');
  // …and a LONGER one is never shrunk by a shorter draft: a plan is not moved
  // by a draft it did not come from.
  snap({ totalWater: 9, tripDays: 3 });
  const longer = sandbox.frozenTripResult();
  assert(longer && Number(longer.tripDays) === 3, 'a three-day snapshot survives a two-day draft');
})();

// ── A STEPPED AMOUNT BELONGS TO ONE TRIP ─────────────────────────────────
// The bucket rule alone could not say which trip: `fp:origin|destination|startDate`
// is the same string for the next trip down the same route on the same day, so a
// Water Carry stepped for one trip became the next trip's starting amount. A
// created trip's bucket carries its creation time.
(() => {
  const memory = {};
  const store = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null),
    setItem: (k, v) => { memory[k] = String(v); },
    removeItem: (k) => { delete memory[k]; },
  };
  const window = {
    MealLibrary: {
      surfaceTripKey: () => 'fp:Ridge|Whitney|2026-08-01',
      hasSurfaceTrip: (d) => !!(d && d.startDate),
    },
    localStorage: store,
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const TRIP_A = { created: true, createdAt: '2026-08-01T10:00:00.000Z', startDate: '2026-08-01' };
  const TRIP_B = { created: true, createdAt: '2026-08-09T10:00:00.000Z', startDate: '2026-08-01' };
  assert(sandbox.planAdjustKey(TRIP_A) === 'fp:Ridge|Whitney|2026-08-01::c2026-08-01T10:00:00.000Z',
    'a created trip’s bucket carries its creation time (got ' + sandbox.planAdjustKey(TRIP_A) + ')');
  assert(sandbox.planAdjustKey(TRIP_A) !== sandbox.planAdjustKey(TRIP_B),
    'two trips at the same place and date do not share a bucket');

  // The trip that stepped it reads it; the next one starts from the plan.
  const doc = {};
  doc[sandbox.planAdjustKey(TRIP_A)] = { water: 4.4, tabs: 3 };
  store.setItem('td_hnp_plan_adjust', JSON.stringify(doc));
  assert(sandbox.readPlanAdjust(TRIP_A, store).water === 4.4,
    'the trip that stepped the amount still reads it');
  assert(sandbox.readPlanAdjust(TRIP_B, store).water === null,
    'the next trip does not inherit the stepped Water Carry');
  assert(sandbox.readPlanAdjust(TRIP_B, store).tabs === null,
    'nor the electrolyte count');

  // Cannot say is not a verdict: no creation time, or no trip at all, keeps the
  // bare bucket it has always used (and the simulator its own).
  assert(sandbox.planAdjustKey({ created: true, origin: 'Ridge', startDate: '2026-08-01' }) === 'fp:Ridge|Whitney|2026-08-01',
    'a trip with no creation time keeps the bare bucket');
  assert(sandbox.planAdjustKey({ startDate: '' }) === 'fp:Ridge|Whitney|2026-08-01',
    'a draft the user never created is not scoped to anything');
})();

// ── A TRIP THAT GAINED AN ID TAKES ITS STEPS WITH IT ─────────────────────
// Before trips carried an id, a stepped amount was filed under
// `fp:origin|destination|startDate::c…`. The first edit mints the id, so without
// this migration the trip would open at the engine's figure and the user's step
// would look lost. Leftovers of trips that never get edited are pruned with the
// create that proves ids are live.
(() => {
  const memory = {};
  const store = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null),
    setItem: (k, v) => { memory[k] = String(v); },
    removeItem: (k) => { delete memory[k]; },
  };
  const window = {
    localStorage: store,
    MealLibrary: {
      surfaceTripKey: (d) => (d && d.startDate ? ((d.tripId ? 'id:' + d.tripId : 'fp:' + [d.origin || '', d.destination || '', d.startDate || ''].join('|'))) : 'draft:current'),
      hasSurfaceTrip: (d) => !!(d && d.startDate),
      mealTripKey: (d) => (d && d.tripId ? 'id:' + d.tripId : 'fp:' + [d.origin || '', d.destination || '', d.startDate || ''].join('|')),
    },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const LEGACY = { created: true, origin: 'Ridge', destination: 'Whitney', createdAt: '2026-08-01T10:00:00.000Z', startDate: '2026-08-01' };
  const WITH_ID = Object.assign({}, LEGACY, { tripId: 'trip-9' });
  const fromKey = sandbox.planAdjustKey(LEGACY);
  const toKey = sandbox.planAdjustKey(WITH_ID);
  assert(fromKey.indexOf('fp:') === 0, 'the legacy bucket is a fingerprint (got ' + fromKey + ')');
  assert(toKey.indexOf('id:trip-9') === 0, 'the migrated bucket is the trip id (got ' + toKey + ')');

  const doc = {};
  doc[fromKey] = { water: 4.4, tabs: 3 };
  store.setItem('td_hnp_plan_adjust', JSON.stringify(doc));
  assert(sandbox.carryPlanAdjustIdentity(LEGACY, WITH_ID, store) === true,
    'the edit hands the stepped amounts to the new id');
  assert(sandbox.readPlanAdjust(WITH_ID, store).water === 4.4, 'the trip still reads its own step');
  assert(sandbox.readPlanAdjust(LEGACY, store).water === null, 'and the fingerprint bucket is gone (a move)');
  assert(sandbox.carryPlanAdjustIdentity(WITH_ID, WITH_ID, store) === false, 'a no-op edit moves nothing');

  // Pruning: another place\u2019s leftover goes, this trip\u2019s own is kept until it
  // has an id-bucket of its own, and the simulator is never touched.
  const doc2 = {};
  doc2['fp:Elsewhere|Nowhere|2026-01-01::c2026-01-01T08:00:00.000Z'] = { water: 2 };
  doc2['fp:Ridge|Whitney|2026-08-01::c2026-08-09T08:00:00.000Z'] = { water: 3 };
  doc2[sandbox.SANDBOX_ADJUST_BUCKET] = { water: 5 };
  store.setItem('td_hnp_plan_adjust', JSON.stringify(doc2));
  assert(sandbox.pruneLegacyPlanAdjust(WITH_ID, store) === 1, 'the other place\u2019s leftover is pruned');
  const afterPrune = JSON.parse(store.getItem('td_hnp_plan_adjust'));
  assert(!!afterPrune['fp:Ridge|Whitney|2026-08-01::c2026-08-09T08:00:00.000Z'],
    'a fingerprint of the SAME place survives while this trip has no step of its own');
  assert(!!afterPrune[sandbox.SANDBOX_ADJUST_BUCKET], 'the simulator keeps its figures');
  afterPrune[toKey] = { water: 4.4 };
  store.setItem('td_hnp_plan_adjust', JSON.stringify(afterPrune));
  assert(sandbox.pruneLegacyPlanAdjust(WITH_ID, store) === 1, 'once the trip has its own step, the old fingerprint goes');
  assert(sandbox.pruneLegacyPlanAdjust({ origin: 'Ridge' }, store) === 0, 'an un-created draft prunes nothing');
})();

// ── A SNAPSHOT IS BOUND TO THE SHAPE IT PRICED ──────────────────────────────
// User report 2026-12-05: "why the hydration and nutrition has such a drift?"
// A trip created as a one-day RUN kept quoting 1.6 L / 1,550 kcal / 3 tabs for
// 0.39 kg while the trip itself had become a two-day WALK of 47 hours. The
// deploy stamp said which trip wrote the snapshot; nothing said what the trip
// looked like when it did, and the window witness only refuses a snapshot that
// prices LESS than it claimed. An activity / day-count / distance the trip has
// since changed is a different trip shape, so the snapshot stops answering and
// the plan follows the trip (a repaint still cannot move it).
(function aReSavedTripIsRePricedAndARepaintIsNot() {
  const memory = new Map();
  const stamp = String(Date.now());
  memory.set('mission_deployed_at', stamp);
  const boot = (draft) => {
    memory.set('td_shell_designer_draft', JSON.stringify(draft));
    const window = {
      NUTRITION_CONFIG,
      localStorage: {
        getItem: (k) => (memory.has(k) ? memory.get(k) : null),
        setItem: (k, v) => { memory.set(k, String(v)); },
        removeItem: (k) => { memory.delete(k); },
      },
      MealLibrary: { surfaceTripKey: () => 'trip:1' },
    };
    const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
    vm.createContext(sandbox);
    loadScenario(sandbox);
    return sandbox;
  };
  const RUN = { activity: 'run', durationDays: 1, durationHours: 3.5, distance: 22.3, startDate: '2026-12-06T08:00' };
  const WALK = { activity: 'walk', durationDays: 2, nights: 1, startDate: '2026-12-06T08:00', endDate: '2026-12-08T06:00' };

  // The trip as it was created: a one-day run of 22.3 km.
  let sb = boot(RUN);
  const runPlan = sb.calculateScenario(sb.tripDraftScenario(RUN));
  assert(sb.freezeTripResult(runPlan) === true, 'precondition: the one-day run froze a plan');
  const recorded = JSON.parse(memory.get('td_hnp_frozen_plan'));
  assert(recorded.shape && recorded.shape.activity === 'run' && recorded.shape.days === 1,
    'the snapshot records the shape it priced (got ' + JSON.stringify(recorded.shape) + ')');

  // A DRAFT THAT MOVES IS STILL NOT THE PLAN MOVING: the snapshot is a promise
  // to whoever packed for it, and only an explicit act re-prices it.
  sb = boot(WALK);
  assert(sb.frozenTripResult() && Number(sb.frozenTripResult().totalWater) === Number(runPlan.totalWater),
    'a two-day walk still reads the plan it was promised while nobody re-saved it');

  // THE RE-SAVE IS THAT ACT (the designer's edit calls this). The plan follows
  // the trip's conditions, and the snapshot records what it now prices.
  const repriced = sb.recalculateTripPlan();
  assert(repriced && Number(repriced.totalWater) > Number(runPlan.totalWater),
    're-saving the trip re-prices it (walk ' + (repriced && repriced.totalWater)
      + ' L vs run ' + runPlan.totalWater + ' L)');
  const reRecorded = JSON.parse(memory.get('td_hnp_frozen_plan'));
  assert(reRecorded.shape && reRecorded.shape.activity === 'walk' && reRecorded.shape.days === 2,
    'and the snapshot now says what it prices (got ' + JSON.stringify(reRecorded.shape) + ')');
  assert(Number(sb.frozenTripResult().totalWater) === Number(repriced.totalWater),
    'the next read quotes the re-priced plan');

  // The re-price is still idempotent: asking again states the same plan.
  const again = sb.recalculateTripPlan();
  assert(again && Number(again.totalWater) === Number(repriced.totalWater),
    'a second re-save states the same figures');

  // No deploy, no record → there is nothing to re-price.
  memory.delete('mission_deployed_at');
  assert(sb.recalculateTripPlan() === null, 'an unstarted trip has no plan to re-price');
})();

// ── A RESUMED TRIP QUOTES THE PLAN IT PACKED ────────────────────────────────
// User report 2026-12-08: "after restarting the app and resuming a trip these
// rows had changed, even if I had previously packed them … why the values
// changed ? it should never happened! resuming a trip doesn't mean recalculate
// the hydration and nutrition and it doesn't mean to unpack a previously packed
// element and change the values by itself!".
//
// The snapshot is refused when it prices a SHORTER window than the draft it is
// judged against, and that witness used to be whatever the designer blob held.
// On a resume the designer blob can be a scratch draft of a longer walk, so the
// plan the user packed for was refused, re-derived from that other walk — and a
// row named "Water Carry 1.8L" came back as "Water Carry 2.7L" (a name the
// checklist no longer holds, so nothing was packed to it). The witness is the
// trip's OWN record now, and a trip whose record has not landed yet states no
// length at all: the window recorded at freeze time decides.
(function aResumedTripQuotesThePlanItPacked() {
  const memory = new Map();
  memory.set('mission_deployed_at', String(Date.now()));
  const TRIP = { activity: 'walk', durationDays: 1, durationHours: 6, startDate: '2026-12-06T08:00', endDate: '2026-12-06T16:00' };
  // The designer's scratch draft: a four-day hike nobody packed for.
  const SCRATCH = { activity: 'hike', durationDays: 4, nights: 3, startDate: '2026-12-06T08:00', endDate: '2026-12-10T16:00' };
  const boot = (createdDraft) => {
    memory.set('td_shell_designer_draft', JSON.stringify(SCRATCH));
    const window = {
      NUTRITION_CONFIG,
      localStorage: {
        getItem: (k) => (memory.has(k) ? memory.get(k) : null),
        setItem: (k, v) => { memory.set(k, String(v)); },
        removeItem: (k) => { memory.delete(k); },
      },
      MealLibrary: { surfaceTripKey: () => 'trip:1' },
      // The reproduced app: the opened designer holds a scratch draft, and the
      // trip's own created record sits behind its seam (null until it lands).
      tdReadCreatedDraft: () => createdDraft,
      tdTripConfirmState: { tripState: 'active', startedAt: 1 },
    };
    const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
    vm.createContext(sandbox);
    loadScenario(sandbox);
    return sandbox;
  };

  // The trip as it started: a one-day walk, frozen.
  let sb = boot(TRIP);
  const dayPlan = sb.calculateScenario(sb.tripDraftScenario(TRIP));
  assert(sb.freezeTripResult(dayPlan) === true, 'precondition: the one-day walk froze its plan');
  const packedWater = Number(dayPlan.totalWater);
  const packedTabs = Number(dayPlan.electrolytes);

  // Resume. The designer holds a longer scratch draft; the trip is the same one.
  sb = boot(TRIP);
  const resumed = sb.tripPlanResult();
  assert(resumed && Number(resumed.totalWater) === packedWater,
    'a resume quotes the plan it packed, not the scratch draft\u2019s (' + packedWater
      + ' L vs ' + (resumed && resumed.totalWater) + ' L)');
  assert(resumed && Number(resumed.electrolytes) === packedTabs,
    'and the tabs it packed (got ' + (resumed && resumed.electrolytes) + ')');

  // …AND IT STILL HOLDS BEFORE THE TRIP'S RECORD LANDS. A resume whose draft is
  // still arriving has no length to judge the snapshot by, so the window it was
  // frozen for answers — never the designer's four days.
  sb = boot(null);
  const early = sb.tripPlanResult();
  assert(early && Number(early.totalWater) === packedWater,
    'the first paint of a resume keeps the same figures (got '
      + (early && early.totalWater) + ' L)');

  // The control: a trip that really outgrew its plan is still repaired, because
  // the witness there IS its own record (two days against a one-day plan).
  const GROWN = { activity: 'walk', durationDays: 2, nights: 1, startDate: '2026-12-06T08:00', endDate: '2026-12-08T06:00' };
  assert(Number(dayPlan.tripDays) === 1, 'precondition: the frozen plan priced one day');
  // A record that grew is still the SAME promise: only an explicit re-save
  // re-prices (the designer's edit calls `recalculateTripPlan`), so the resumed
  // read states what was packed and the re-save is what moves it.
  sb = boot(GROWN);
  const grown = sb.tripPlanResult();
  assert(grown && Number(grown.totalWater) === packedWater,
    'a record that grew mid-trip does not move the packed figures on its own (got '
      + (grown && grown.totalWater) + ' L)');
  const repriced = sb.recalculateTripPlan();
  assert(repriced && Number(repriced.tripDays) === 2,
    'and the explicit re-save does re-price it (got '
      + (repriced && repriced.tripDays) + ' day(s))');
})();

// ── ONE COMPOSER, ONE SOURCE OF TRIP (user instruction 2026-12-05) ──────────
// The Active Trip's conditions card and the engine answered the same question
// twice: the card read `d.distance` (so it said "Not set") while the engine
// priced a resolved route's 22.3 km. `tripConditions` is the one derivation both
// now read, and it must state what the PRICING states — not a tidier set of
// numbers with different meanings.
(function tripConditionsIsTheOneSourceOfTripFacts() {
  const memory = new Map();
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => { memory.set(k, String(v)); },
      removeItem: (k) => { memory.delete(k); },
    },
  };
  const sb = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  const DRAFT = {
    activity: 'walk', durationDays: 2, nights: 1,
    startDate: '2026-12-06', startTime: '08:00',
    endDate: '2026-12-08', endTime: '06:00',
    distance: 22.3, ascent: 400,
  };
  const c = sb.tripConditions(DRAFT);
  assert(c.activity === 'walk', 'the activity is the one the trip states (got ' + c.activity + ')');
  assert(c.days === 2, 'the day count is the trip\u2019s (got ' + c.days + ')');
  assert(c.distanceKm === 22.3,
    'the distance is the one the ENGINE prices — `distance`, not a different field name (got ' + c.distanceKm + ')');
  assert(c.ascentM === 400, 'the climb rides along (got ' + c.ascentM + ')');
  assert(c.windowHours === 46, 'the window is start to end in hours (got ' + c.windowHours + ')');
  assert(c.startAt > 0 && c.endAt > c.startAt, 'and its two ends are stated');

  // It states the PRICED facts, not a parallel set: same activity and distance
  // the scenario the engine calculates from carries.
  const scen = sb.tripDraftScenario(DRAFT);
  assert(c.activity === scen.activity, 'the composer and the priced scenario name the same activity');
  assert(c.intensity === scen.intensity, 'and the same intensity');

  // Unstated facts are stated as numbers, never NaN.
  const bare = sb.tripConditions({ activity: 'walk', durationDays: 1 });
  assert(bare.distanceKm === 0 && bare.windowHours === 0 && bare.startAt === null,
    'a draft that states no distance or window says 0 / null (got '
      + bare.distanceKm + ' / ' + bare.windowHours + ' / ' + bare.startAt + ')');
  assert(sb.tripConditions(null).activity === 'hike',
    'and no draft at all is answered from the defaults, not thrown');
})();

// ── A DISCARDED TRIP'S PLAN GOES WITH IT (user report 2026-12-05) ───────────
// "we do need to discard!!! anything related to a previous trip". A snapshot is
// TRUSTED whenever the shell still reports a trip running, so one left behind
// answered the NEXT trip with the previous one's figures.
(function resetTripPlanRemovesTheSnapshotAndOnlyThat() {
  const memory = new Map([
    ['mission_deployed_at', String(Date.now())],
    ['td_hnp_frozen_plan', JSON.stringify({ v: 7, deployStamp: 1, at: 1, result: { totalWater: 9 } })],
    ['td_hnp_plan_adjust', JSON.stringify({ 'id:trip-1': { water: 2 } })],
  ]);
  const window = {
    NUTRITION_CONFIG,
    localStorage: {
      getItem: (k) => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => { memory.set(k, String(v)); },
      removeItem: (k) => { memory.delete(k); },
    },
  };
  const sb = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
  vm.createContext(sb);
  loadScenario(sb);

  assert(sb.resetTripPlan() === true, 'the discard removes a stored plan');
  assert(!memory.has('td_hnp_frozen_plan'), 'and the record is gone, not merely refused');
  assert(sb.frozenTripResult() === null, 'so nothing can quote it again');
  assert(memory.has('td_hnp_plan_adjust'),
    'the stepped amounts are a separate fact with their own reset (`resetPlanAdjust`)');
  assert(sb.resetTripPlan() === false, 'a second discard has nothing to remove');
})();

(function cookingWaterIsCarriedButNotDrunk() {
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const base = { duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 };
  const drank = sandbox.calculateScenario(base);
  const withCook = sandbox.calculateScenario(Object.assign({}, base, { cookWaterL: 0.9 }));
  assert(withCook.totalWater === drank.totalWater,
    'cooking water is not drinking water: the body estimate is unchanged (got '
      + withCook.totalWater + ' vs ' + drank.totalWater + ')');
  assert(withCook.cookWaterL === 0.9, 'the plan states the cook water it priced');
  assert(Math.abs(withCook.resupply.waterToCarryL - (drank.resupply.waterToCarryL + 0.9)) < 0.001,
    'and the load the legs must survive rises by exactly that (got '
      + withCook.resupply.waterToCarryL + ' vs ' + drank.resupply.waterToCarryL + ')');

  const rows = sandbox.deriveHydrationRows(withCook, (key, fallback) => fallback);
  const cookRow = rows.filter((r) => r._hydKey === 'cookWater')[0];
  assert(!!cookRow, 'the pack gets a Cook Water row beside Water Carry');
  assert(cookRow && cookRow.weight === 900, 'carrying the figure in grams');
  assert(cookRow && cookRow.category === 'Cook & Hydration' && cookRow._derivedHydration === true,
    'filed with the trip\u2019s other consumables');
  assert(sandbox.resultFromRows(rows, withCook).cookWaterL === 0.9,
    'and a plan rebuilt from those rows keeps the cook water');
  const plainRows = sandbox.deriveHydrationRows(drank, (key, fallback) => fallback);
  assert(!plainRows.some((r) => r._hydKey === 'cookWater'),
    'a trip with no cook water gets no phantom row');

  // ── THE DOG'S BOTTLE IS IN THE SAME BAG ────────────────────────────────
  // User question 2026-12-07: a stated carry is the PERSON's Water Carry row,
  // so measuring it as the whole bag dropped the animal's share from the load
  // while its own Pet Water row still said it was carried.
  const dogBase = {
    duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild',
    userWeight: 68, resupplyDays: 1,
    participants: [{ id: 'milo', name: 'Milo', type: 'pet', weight: 25, selected: true }],
  };
  const dog = sandbox.calculateScenario(dogBase);
  assert(dog.petWater > 0, 'precondition: the dog has a water share');
  const dogCarried = sandbox.calculateScenario(Object.assign({}, dogBase, { carriedWaterL: 8 }));
  assert(dogCarried.resupply.waterToCarryL === Math.round((8 + dog.petWater) * 10) / 10,
    'a stepped person carry loads the person and the dog (got '
      + dogCarried.resupply.waterToCarryL + ' for 8 L + ' + dog.petWater + ' L)');
  const dogCook = sandbox.calculateScenario(Object.assign({}, dogBase, { carriedWaterL: 8, cookWaterL: 0.6 }));
  assert(dogCook.resupply.waterToCarryL === Math.round((8 + dog.petWater + 0.6) * 10) / 10,
    'and the cook water rides on top of both (got ' + dogCook.resupply.waterToCarryL + ')');
  const dogPlain = sandbox.calculateScenario(dogBase);
  assert(dogPlain.resupply.waterToCarryL === Math.round(dogPlain.totalWater * 10) / 10,
    'with no stated carry the bag is still the plan\u2019s total, dog included');
})();

(function theBagStatesWhatItPacksNotTheWholeTripNeed() {
  // User report 2026-12-11: "we only carry 3 L. not 3.8 L. 3.8 L is the total
  // planned water." A leg over the cap is carried in two parts — what the bag
  // holds and what is gathered before the next stop — so the engine states the
  // packed figure itself rather than leaving every card to subtract it again.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const base = { origin: 'Sierra', activity: 'hike', intensity: 'high', durationDays: 4, distance: 40 };
  const over = sandbox.calculateScenario(sandbox.tripDraftScenario(base));
  assert(over.resupply.legsNeedingResupply.length > 0,
    'precondition: a 4-day high-intensity hike needs more than one carry');
  assert(over.resupply.waterPackedL === over.resupply.waterCarryCapacityL,
    'over the cap the bag packs the cap, not the need (got ' + over.resupply.waterPackedL
      + ' L against a ' + over.resupply.waterCarryCapacityL + ' L cap)');
  assert(over.resupply.waterPackedL < over.resupply.waterToCarryL,
    'and the gathered part is not in it (' + over.resupply.waterPackedL + ' of '
      + over.resupply.waterToCarryL + ' L)');
  const under = sandbox.calculateScenario(sandbox.tripDraftScenario(
    Object.assign({}, base, { durationDays: 0.25, durationHours: 3, activity: 'walk', intensity: 'low', distance: 2 })));
  assert(under.resupply.legsNeedingResupply.length === 0,
    'precondition: a short easy walk fits its cap');
  assert(under.resupply.waterPackedL === under.resupply.waterToCarryL,
    'a plan inside its cap packs its whole load (got ' + under.resupply.waterPackedL + ')');
})();

(function canineEnergyScalesWithTheAnimal() {
  // User request 2026-12-07: "calculate correctly the pet water and pet food".
  // NRC RER = 70 · kg^0.75, so the crew's own dog is priced as the animal it
  // is — a terrier is not a scaled-down retriever.
  const dogCfg = Object.assign({}, NUTRITION_CONFIG.dog, {
    rer: { kcalPerDayCoef: 70, exponent: 0.75 },
    activeFactor: { low: 2.0, standard: 2.6, aerobic: 3.5 },
    waterMlPerKcal: 1,
    minAwakeDayMlPerKg: 0,
  });
  const config = Object.assign({}, NUTRITION_CONFIG, { dog: dogCfg });
  const window = { NUTRITION_CONFIG: config, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const dog = (kg) => ({ id: 'dog-' + kg, name: 'Dog', type: 'pet', weight: kg, selected: true });
  const at = (kg) => sandbox.calculateScenario({
    duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68,
    participants: [dog(kg)],
  });
  const small = at(8);
  const big = at(25);
  assert(small.petCalories > 0 && big.petCalories > small.petCalories,
    'a heavier dog eats more (' + small.petCalories + ' vs ' + big.petCalories + ' kcal)');
  const ratio = big.petWater / small.petWater;
  assert(Math.abs(ratio - Math.pow(25 / 8, 0.75)) < 0.05,
    'but the scaling is allometric (kg^0.75), not linear (got ratio ' + ratio.toFixed(2) + ')');
  assert(small.petWater === 0.3 && big.petWater === 0.7,
    'an 8 kg dog plans 0.3 L and a 25 kg dog 0.7 L for the same eight-hour hike (got '
      + small.petWater + ' / ' + big.petWater + ')');
  assert(Math.abs(small.petWater * 1000 - small.petCalories) < 30,
    'dog water tracks energy at about 1 ml per kcal (got ' + small.petWater + ' L for '
      + small.petCalories + ' kcal)');
})();

(function simulatorPlatesTheCrewsOwnDog() {
  // User request 2026-12-07: a dog the user added to the crew is the reference
  // for the simulator's "+1 pet", not a generic 25 kg animal.
  const roster = {
    crew_partners_list: JSON.stringify([
      { memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 8, lifeStage: 'adult' },
    ]),
  };
  const window = { NUTRITION_CONFIG, localStorage: { getItem: (k) => roster[k] || null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const petsOf = (scen) => scen.participants.filter((m) => m.type === 'pet');

  const added = sandbox.dashboardScenario({}, { patch: { petCount: 1 } });
  assert(petsOf(added).length === 1 && petsOf(added)[0].name === 'Rex'
    && petsOf(added)[0].weight === 8,
    'the crew dog is plated with its own weight (got '
      + JSON.stringify(petsOf(added).map((m) => [m.name, m.weight])) + ')');

  const ticked = sandbox.dashboardScenario({}, { patch: { petCount: 1, crew: { 'prt-1': { selected: true } } } });
  assert(petsOf(ticked).length === 1,
    'a ticked dog counts toward the pet total instead of being duplicated (got '
      + petsOf(ticked).length + ')');

  // The same reference rule for PEOPLE: a what-if for two prices the roster's
  // own body (kg, plus the stature that refines its resting rate), not a
  // generic 68 kg companion.
  const crewPeople = {
    crew_explorers_list: JSON.stringify([
      { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80, height: 160, age: 45, sex: 'female' },
    ]),
  };
  const peopleWin = { NUTRITION_CONFIG, localStorage: { getItem: (k) => crewPeople[k] || null } };
  const peopleSb = { window: peopleWin, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(peopleSb);
  loadScenario(peopleSb);
  const two = peopleSb.dashboardScenario({}, { patch: { partySize: 2 } });
  const ada = two.participants.filter((m) => m.name === 'Ada')[0];
  assert(ada && ada.weight === 80 && ada.height === 160 && ada.sex === 'female',
    'the party slot borrows the crew person\u2019s own body (got '
      + JSON.stringify(two.participants.map((m) => [m.name, m.weight])) + ')');

  const empty = { crew_partners_list: JSON.stringify([]) };
  const emptyWin = { NUTRITION_CONFIG, localStorage: { getItem: (k) => empty[k] || null } };
  const emptySb = { window: emptyWin, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(emptySb);
  loadScenario(emptySb);
  const synthetic = emptySb.dashboardScenario({}, { patch: { petCount: 1 } });
  assert(petsOf(synthetic).length === 1 && petsOf(synthetic)[0].weight === 25,
    'with no crew animal the simulator still invents its default pet');
})();

(function thePlanReadsTheMealsEvenWhenTheCallerDoesNotStateThem() {
  // User report 2026-12-12: the hydration card said "3,0 / 4,3 L" and "1.18 kg"
  // while the planner said "3 L · 3.1 L to gather" and "1.40 kg" for the same
  // trip. Only the planner passed its picks and cook water; every other caller
  // priced a plan without them.
  const window = {
    NUTRITION_CONFIG,
    localStorage: { getItem: () => null },
    MealLibrary: {
      surfaceTripKey: () => 'trip-1',
      listLibrary: () => [
        { id: 'porridge', grams: 90, waterMl: 300 },
        { id: 'rice', grams: 120, waterMl: 400 },
      ],
      getSelection: () => ({ porridge: 4, rice: 4 }),
      // 4 x 90 + 4 x 120 = 840 g of picks; 4 x 300 + 4 x 400 = 2800 ml of water.
      pickedGrams: 840,
    },
    MealPlanner: {
      pickedFoodKg: () => 0.84,
      cookWaterForSelection: () => 2.8,
    },
  };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  // `tripPlanResult()` needs a store; an in-memory one is enough.
  const store = { getItem: () => null, setItem: () => {} };
  const bare = sandbox.tripPlanResult({ duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 }, store);
  const stated = sandbox.tripPlanResult({ duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 }, store,
    { cookWaterL: 2.8, foodKgCarried: 0.84 });
  assert(bare.cookWaterL > 0, 'the plan prices the meals\u2019 water even when the caller does not state it (got '
    + JSON.stringify(bare.cookWaterL) + ')');
  assert(Math.abs(Number(bare.cookWaterL) - Number(stated.cookWaterL)) < 0.001,
    'and states the SAME figure a caller that does pass it gets (bare ' + bare.cookWaterL
      + ' vs stated ' + stated.cookWaterL + ')');
  assert(Math.abs(Number(bare.resupply.foodToCarryKg) - Number(stated.resupply.foodToCarryKg)) < 0.001,
    'both plans carry the same food mass (bare ' + (bare.resupply && bare.resupply.foodToCarryKg)
      + ' vs stated ' + (stated.resupply && stated.resupply.foodToCarryKg) + ')');
})();

(function thePetsFoodIsAddedToThePicks() {
  // User question 2026-12-12: "it is not counting the pet food perhaps". The
  // people's picks state their OWN dry weight, and the requirement is the human +
  // pet aggregate — taking the larger of the two dropped the animals' share
  // whenever the picks outweighed it.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const trip = {
    duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild',
    userWeight: 68, resupplyDays: 2,
    participants: [{ id: 'sora', name: 'Sora', type: 'pet', weight: 25, selected: true }],
  };
  const withPet = sandbox.calculateScenario(trip);
  const picked = sandbox.calculateScenario(Object.assign({}, trip, { foodKgCarried: 1.4 }));
  assert(withPet.petFoodKg > 0 && withPet.humanFoodKg < withPet.foodKg,
    'the plan states the animals\u2019 food share beside the people\u2019s (got '
      + withPet.humanFoodKg + ' / ' + withPet.petFoodKg + ' of ' + withPet.foodKg + ')');
  assert(picked.resupply.foodToCarryKg === Math.round((Math.max(1.4, withPet.humanFoodKg) + withPet.petFoodKg) * 100) / 100,
    'the bag carries the people\u2019s share PLUS the animals\u2019, not the larger of them (got '
      + picked.resupply.foodToCarryKg + ', people ' + withPet.humanFoodKg + ', pet ' + withPet.petFoodKg + ')');
  // …and the animals' share survives a bag of picks that outweighs the
  // requirement, which is the case the old rule dropped.
  const heavyPicks = sandbox.calculateScenario(Object.assign({}, trip,
    { foodKgCarried: Math.round((withPet.humanFoodKg + 1) * 100) / 100 }));
  assert(heavyPicks.resupply.foodToCarryKg === Math.round((heavyPicks.humanFoodKg + 1 + withPet.petFoodKg) * 100) / 100,
    'a heavy bag keeps the animals\u2019 food on top of it (got ' + heavyPicks.resupply.foodToCarryKg + ')');
  const solo = sandbox.calculateScenario(Object.assign({}, trip, { participants: [] }));
  assert(solo.petFoodKg === 0 && solo.resupply.foodToCarryKg === Math.round(solo.foodKg * 100) / 100,
    'a solo trip states its requirement and nothing is invented (got ' + solo.resupply.foodToCarryKg + ')');
})();

(function heavyFoodMovesTheFoodCarry() {
  // User report 2026-12-07: a 5 kg meal was picked and no food carry limit was
  // flagged. `foodKg` is kcal ÷ density, so the meals' REAL weight has to be
  // stated by the caller that owns the picks.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const trip = { duration: 8, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68, resupplyDays: 2 };
  const plain = sandbox.calculateScenario(trip);
  const heavy = sandbox.calculateScenario(Object.assign({}, trip, { foodKgCarried: 5 }));
  assert(heavy.foodKg === plain.foodKg && heavy.foodKg < 5,
    'the calorie requirement does not grow because a meal is heavy (got ' + heavy.foodKg + ' kg)');
  assert(heavy.resupply.foodToCarryKg === 5,
    'the bag states the meals\u2019 real weight (got ' + heavy.resupply.foodToCarryKg + ')');
  assert(plain.resupply.foodToCarryKg === Math.round(plain.foodKg * 100) / 100,
    'and an unstated weight is still the trip\u2019s requirement');
  const foodShort = heavy.resupply.legsNeedingResupply.filter((l) => l.foodShortfallKg > 0);
  assert(foodShort.length > 0,
    'a 5 kg bag over the 1.5 kg cap needs a food stop (got '
      + JSON.stringify(heavy.resupply.legsNeedingResupply) + ')');
  assert(heavy.resupply.foodCarryCapacityKg === 1.5,
    'measured against the default food cap');
})();

(function aSteppedBottleRestatesTheLoad() {
  // User report 2026-12-13: the hydration card read "Carrying 1 / 1.1 L water"
  // beside its own coverage stat "1.4 L of 1.4 L planned". The step restated the
  // totals and left the LOAD at the figures it held before it.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const base = {
    totalWater: 1.1, humanWater: 1.1, petWater: 0, cookWaterL: 0,
    waterToCarryL: 1.1, waterPackedL: 1.1,
    resupply: { waterCarryCapacityL: 0 }
  };
  const stepped = sandbox.applyPlanAdjust(base, { water: 1.4 });
  assert(stepped.waterToCarryL === 1.4 && stepped.waterPackedL === 1.4,
    'a stepped bottle restates the load (got ' + stepped.waterPackedL + ' / ' + stepped.waterToCarryL + ')');
  const split = sandbox.waterCarrySplit(stepped);
  assert(split.needL === 1.4 && split.packL === 1.4,
    'so the one split states the stepped bottle (got ' + JSON.stringify(split) + ')');
  // A stated cap still holds the bag back: the rest is gathered on the way.
  const capped = sandbox.applyPlanAdjust(Object.assign({}, base,
    { resupply: { waterCarryCapacityL: 1.2 } }), { water: 1.4 });
  const cappedSplit = sandbox.waterCarrySplit(capped);
  assert(cappedSplit.packL === 1.2 && cappedSplit.needL === 1.4 && cappedSplit.capped === true,
    'and a cap still leaves the rest to the stops (got ' + JSON.stringify(cappedSplit) + ')');
  // The cooking water rides the same bag.
  const withCook = sandbox.waterCarrySplit(sandbox.applyPlanAdjust(
    Object.assign({}, base, { cookWaterL: 0.3 }), { water: 1.4 }));
  assert(withCook.needL === 1.7, 'cook water is inside the stepped load (got ' + withCook.needL + ')');
})();

(function theBagIsOneStatement() {
  // User request 2026-12-14: "audit the whole thing … so it is not too complex".
  // Four surfaces stated the trip's water and each added the shares its own
  // way, so they agreed only after every one was corrected by hand.
  // `waterStatement` is the one answer: the three shares, the whole bag, and
  // what one stretch can carry.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const bag = sandbox.waterStatement({
    totalWater: 1.0, humanWater: 1.0, cookWaterL: 0.6, petWater: 0.1,
    resupply: { waterCarryCapacityL: 0 }
  });
  assert(bag.totalL === 1.7,
    'the bag is drinking + cooking + the animals, not the drinking bottle (got ' + bag.totalL + ')');
  assert(bag.drinkingL === 1.0 && bag.cookL === 0.6 && bag.petL === 0.1,
    'and it states the three shares it is made of (got ' + JSON.stringify(bag) + ')');
  assert(bag.capped === false && bag.packL === 1.7 && bag.gatherL === 0,
    'a bag the plan can carry is gathered nowhere (got ' + JSON.stringify(bag) + ')');
  // A surface that already owns a figure states it and gets the rest back:
  // the panel's stepped bottle is exactly this case.
  const stepped = sandbox.waterStatement({ cookWaterL: 0.6, petWaterL: 0.1 }, { drinkingL: 1.4 });
  assert(stepped.totalL === 2.1,
    'a stated drinking step still adds the shares (got ' + stepped.totalL + ')');
  // Over the cap the statement holds the pair: what the bag takes, what it all
  // comes to, and the rest to pick up.
  const capped = sandbox.waterStatement({
    totalWater: 1.0, humanWater: 1.0, cookWaterL: 0.6, petWaterL: 0.1,
    resupply: { waterCarryCapacityL: 1.2 }
  });
  assert(capped.packL === 1.2 && capped.totalL === 1.7 && capped.capped === true,
    'a capped bag states the pair (got ' + JSON.stringify(capped) + ')');
  // A total the caller states wins, and the parts can never exceed it.
  const stated = sandbox.waterStatement({ cookWaterL: 0.6 }, { drinkingL: 1.0, totalL: 1.7 });
  assert(stated.totalL === 1.7, 'a stated total is kept (got ' + stated.totalL + ')');
  const short = sandbox.waterStatement({ cookWaterL: 0.6 }, { drinkingL: 1.0, totalL: 1.0 });
  assert(short.totalL === 1.6,
    'but a total below its own shares is raised to them (got ' + short.totalL + ')');
})();

(function petFoodSurvivesAHumanFigureThatCoversTheBag() {
  // User report 2026-12-13: the on-trail dialog listed no Pet Food row while the
  // plan fed a pet. `petFoodKg` was the remainder `foodKg − humanFoodKg`, so a
  // human figure that reached the whole bag left the animals at zero and their
  // row vanished — although their kcal still produced a "Feed your pet" row.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const plan = {
    foodKg: 1, totalCalories: 4000, humanCalories: 3600, humanFoodKg: 1,
    pets: [{ calories: 400, waterL: 0.4 }]
  };
  const split = sandbox.splitConsumables(plan);
  assert(split.petFoodKg === 0.1,
    'the animals keep their share of the bag (got ' + split.petFoodKg + ' of ' + plan.foodKg + ')');
  assert(split.humanFoodKg <= Math.round((plan.foodKg - split.petFoodKg) * 100) / 100,
    'and the people keep the rest, never more than the bag (got ' + split.humanFoodKg + ')');
  const rows = sandbox.deriveHydrationRows(plan, null);
  assert(rows.some((r) => r._hydKey === 'petFood'),
    'so the plan lists a Pet Food row (got ' + JSON.stringify(rows.map((r) => r._hydKey)) + ')');
  const petRow = rows.filter((r) => r._hydKey === 'petFood')[0];
  assert(petRow && petRow.weight === 100, 'at the animals\u2019 own mass (got ' + (petRow && petRow.weight) + ' g)');
  // A plan whose remainder still states the share is unchanged: the floor only
  // speaks when the remainder lost it.
  const plain = sandbox.splitConsumables({ foodKg: 0.6, humanFoodKg: 0.5, totalCalories: 2400, humanCalories: 2000 });
  assert(plain.petFoodKg === 0.1, 'a stated remainder still wins (got ' + plain.petFoodKg + ')');
})();

(function aStoredStepCannotOutgrowTheBag() {
  // User report 2026-12-14: the pack's plan band read "gather 4.1 L" beside the
  // resupply block's 8.9 L for the same trip. The band asks `waterStatement`,
  // which asks `waterCarrySplit`, which read the top-level `waterPackedL` a
  // stepped bottle left behind — 7.8 L of water in a 3 L bag — so the gather
  // came out 4.1 L what the trip really has to pick up is 8.9 L.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const stale = {
    totalWater: 11.9, waterToCarryL: 11.9, waterPackedL: 7.8,
    resupply: { waterCarryCapacityL: 3, waterPackedL: 3 }
  };
  const split = sandbox.waterCarrySplit(stale);
  assert(split.packL === 3, 'the bag holds its cap, not the stored step (got ' + split.packL + ')');
  assert(split.gatherL === 8.9, 'so the trip gathers the rest (got ' + split.gatherL + ')');
  // A stored step with no engine figure beside it is still held to the cap.
  const bare = sandbox.waterCarrySplit({ waterToCarryL: 11.9, waterPackedL: 7.8, resupply: { waterCarryCapacityL: 3 } });
  assert(bare.packL === 3 && bare.gatherL === 8.9,
    'a cap alone holds the step back too (got ' + JSON.stringify(bare) + ')');
  // And inside the cap the stored step still wins: it is the amount the user set.
  const ok = sandbox.waterCarrySplit({ waterToCarryL: 3.4, waterPackedL: 2.8, resupply: { waterCarryCapacityL: 3 } });
  assert(ok.packL === 2.8 && ok.gatherL === 0.6,
    'a step inside the cap is kept (got ' + JSON.stringify(ok) + ')');
  // The band's own sentence then states the same gather as the resupply block.
  const said = sandbox.waterStatement(stale);
  assert(said.gatherL === 8.9, 'the statement states it once (got ' + said.gatherL + ')');
})();

(function aLegPricesTheCookingWaterToo() {
  // User report 2026-12-14: the resupply block said "gather 1.9 L" while its own
  // tile and the pack's band said 0.1 L for one trip. The legs were priced from
  // `waterPerDay` — the DRINKING figure — so the cooking & soaking water a day
  // needs was never restocked: a 4.9 L bag under a 3 L cap has 1.9 L to find.
  const window = { NUTRITION_CONFIG, localStorage: { getItem: () => null } };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  const res = sandbox.calculateScenario(Object.assign(
    sandbox.tripDraftScenario({
      origin: 'Sierra', activity: 'hike', intensity: 'high', durationDays: 1,
      durationHours: 6, distance: 25, waterCarryCapacityL: 1.2
    }), { cookWaterL: 1.8 }));
  assert(res.cookWaterL === 1.8, 'precondition: the plan carries cooking water (got ' + res.cookWaterL + ')');
  const legs = res.resupply.legsNeedingResupply;
  assert(legs.length > 0, 'precondition: the day overflows its carry cap');
  const cap = Number(res.resupply.waterCarryCapacityL);
  const short = legs.reduce((a, l) => a + (Number(l.waterShortfallL) || 0), 0);
  // The DRINKING figure fits the bag on its own, so any shortfall at all is the
  // cooking water the old leg math left out.
  const cookFree = Math.max(0, res.totalWater - cap);
  assert(short > 0 && short > cookFree,
    'the leg restocks the cooking water, not the drinking figure alone (got ' + short
      + ' L against a drinking-only ' + Math.round(cookFree * 10) / 10 + ' L)');
  const expected = Math.round((res.resupply.waterToCarryL - cap) * 10) / 10;
  assert(Math.abs(short - expected) < 0.05,
    'and it is the bag minus the cap (got ' + short + ' L, expected ' + expected + ' L)');
  // The tile, the block and the pack's band all read this one answer.
  const summary = sandbox.resupplySummary(res);
  assert(summary && Math.abs(summary.waterToGatherL - expected) < 0.05,
    'so `resupplySummary` states the same figure (got ' + (summary && summary.waterToGatherL) + ')');
})();

(function planDocumentsParseOncePerStoredValue() {
  // Performance audit HNP-05: every read of the stepped-amount document did a
  // fresh JSON.parse. A raw-text cache keeps one parse per stored value and a
  // write (new raw text) re-parses.
  const store = {};
  const storage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const realParse = JSON.parse;
  let parses = 0;
  const jsonSpy = Object.create(JSON);
  jsonSpy.parse = function (s) { parses += 1; return realParse(s); };
  const window = { NUTRITION_CONFIG, localStorage: storage };
  const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON: jsonSpy };
  vm.createContext(sandbox);
  loadScenario(sandbox);
  store['td_hnp_plan_adjust'] = JSON.stringify({ 'trip:1': { water: 2 } });
  const before = parses;
  const first = sandbox.readPlanAdjust(null, null, 'trip:1');
  const second = sandbox.readPlanAdjust(null, null, 'trip:1');
  assert(first.water === 2 && second.water === 2,
    'both reads answer the stored stepped amount');
  assert(parses - before === 1,
    'two reads of the same document parse once (parsed ' + (parses - before) + ')');
  store['td_hnp_plan_adjust'] = JSON.stringify({ 'trip:1': { water: 3 } });
  const third = sandbox.readPlanAdjust(null, null, 'trip:1');
  assert(third.water === 3, 'a write is read at once');
  assert(parses - before === 2,
    'and re-parses once for the new raw value (parsed ' + (parses - before) + ')');
})();


// PER-RENDER PLAN CACHE (2026-12-23): several cards mount in one paint and each
// asked tripPlanResult for the same trip; the live path cached by draft
// version + stepped amounts, and a frozen trip skips the meal library read.
(function tripPlanResultCacheAndFrozenMealGate() {
  const memory = new Map([
    ['td_shell_designer_draft', JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 6 })],
  ]);
  const store = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: (k) => memory.delete(k),
  };
  let mealReads = 0;
  let mealLibrary = null;
  let mealPlanner = null;
  const window = { NUTRITION_CONFIG, localStorage: store };
  Object.defineProperty(window, 'MealLibrary', {
    configurable: true,
    get() { return mealLibrary; }
  });
  Object.defineProperty(window, 'MealPlanner', {
    configurable: true,
    get() { return mealPlanner; }
  });
  const sandbox = {
    window, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date,
    WeakMap, setTimeout, clearTimeout
  };
  vm.createContext(sandbox);
  loadScenario(sandbox);

  const draft = { origin: 'Sierra', activity: 'hike', duration: 6 };
  const first = sandbox.tripPlanResult(draft);
  const second = sandbox.tripPlanResult(draft);
  assert(first && second && first === second,
    'same draft + stepped amounts return the cached plan in one render');

  // A draft edit changes the version key and recomputes.
  const hotter = { origin: 'Sierra', activity: 'hike', duration: 6, temperature: 35 };
  const edited = sandbox.tripPlanResult(hotter);
  assert(edited && edited !== first && edited.totalWater > first.totalWater,
    'a draft change invalidates the cached plan');

  // A stepped amount changes the adjust key and recomputes.
  mealLibrary = {
    surfaceTripKey: () => 'trip:test',
    getSelection: () => { mealReads += 1; return {}; },
    listLibrary: () => { mealReads += 1; return []; }
  };
  mealPlanner = {
    cookWaterForSelection: () => { mealReads += 1; return 0; },
    pickedFoodKg: () => { mealReads += 1; return 0; }
  };
  const adjKey = sandbox.planAdjustKey(hotter);
  store.setItem('td_hnp_plan_adjust', JSON.stringify({ [adjKey]: { water: 7 } }));
  const stepped = sandbox.tripPlanResult(hotter);
  assert(stepped && stepped !== edited && Number(stepped.totalWater) === 7,
    'a stepped amount invalidates the cached plan');

  // A frozen plan is already complete: return it without reading meals.
  store.removeItem('td_hnp_plan_adjust');
  store.setItem('mission_deployed_at', String(Date.now()));
  assert(sandbox.freezeTripResult({ totalWater: 4.2, humanWater: 3.8 }, store) === true,
    'precondition: the started trip recorded its plan');
  const beforeMeals = mealReads;
  const frozen = sandbox.tripPlanResult(draft, store);
  assert(frozen && frozen.totalWater === 4.2,
    'the frozen plan answers before the meal seam');
  assert(mealReads === beforeMeals,
    'a frozen plan does not read the meal library/planner (reads: ' + (mealReads - beforeMeals) + ')');
})();

console.log('HydrationScenario tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
