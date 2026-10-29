/**
 * MealPlanBrief.tests.js — the ONE meal-plan summary the hydration surfaces read.
 * ============================================================================
 *
 * The brief exists so the compact card, its full widget and the panel cannot
 * disagree about how much of the day the user has planned. These assertions pin
 * the parts that disagreement would come from:
 *
 *   1. the seam gate — no store/planner means `null`, never "0% planned";
 *   2. the bucket — reads the store's `surfaceTripKey`, not a private key rule;
 *   3. the scenario — a caller's own result is what coverage is measured
 *      against, and a warning result (no nutrition config) is NOT a target;
 *   4. the arithmetic — coverage is the planner's `chosen / target`, servings
 *      are the planner's own count.
 *
 * `MealPlanner` is a stub here on purpose: the brief must not re-derive what the
 * planner allocates, so the test hands it known output and checks the brief
 * reports those numbers unchanged.
 *
 * Run: node src/services/MealPlanBrief.tests.js
 */

'use strict';

const assert = require('node:assert');

const memory = {};
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

(async () => {
  const { mealPlanBrief, mealPlanSummaryText } = await import('./MealPlanBrief.mjs');

  // ── 1. A missing seam says nothing ──────────────────────────────────────
  assert.strictEqual(mealPlanBrief({ startDate: '2026-08-01' }), null,
    'no store and no planner → null (the card then shows no plan claim)');

  const selection = { u_1: 2, u_2: 1 };
  const library = [
    { id: 'u_1', slot: 'breakfast', kcal: 400, grams: 150 },
    { id: 'u_2', slot: 'dinner', kcal: 600, grams: 250 },
  ];
  window.MealLibrary = {
    surfaceTripKey(draft) { return 'id:' + (draft.tripId || 'none'); },
    getSelection(key) { return key === 'id:42' ? selection : {}; },
    listLibrary() { return library; },
  };
  assert.strictEqual(mealPlanBrief({ tripId: '42', startDate: '2026-08-01' }), null,
    'a store without a planner is still no plan');

  // ── 2/4. The planner's numbers, reported unchanged ──────────────────────
  let seen = null;
  window.MealPlanner = {
    deriveMealPlan(input) {
      seen = input;
      return {
        days: 2,
        kcalPerDay: 2400,
        chosen: { count: 5, kcalPerDay: 1200, coverage: 0.5, coversDay: false },
      };
    },
  };

  const brief = mealPlanBrief({ tripId: '42', startDate: '2026-08-01' });
  assert.strictEqual(seen.totalCalories, undefined,
    'no scenario anywhere → the planner is asked without calories (its own defaults)');
  assert.strictEqual(seen.tripDays, 1, 'no scenario → a one-day plan, the planner’s floor');
  assert.strictEqual(seen.hotAvailable, true,
    'the stove question narrows the IDEAS; it never shrinks the user’s coverage');
  assert.strictEqual(seen.limit, 2, 'the whole library is ranked, as in the panel');
  assert.deepStrictEqual(seen.chosen, selection, 'the picks come from the store bucket');

  assert.deepStrictEqual(brief, {
    tripKey: 'id:42',
    days: 2,
    servings: 5,
    kcalPerDay: 2400,
    chosenKcalPerDay: 1200,
    coveragePct: 50,
    hasPicks: true,
    cooks: false,
  }, 'coverage is the planner’s chosen/target, rounded');

  // ── 5. Does the plan COOK? ─────────────────────────────────────────────
  // The one fact the Gear Pack reads from here: a PICKED meal that has to be
  // cooked (Ultralight's no-cook premise cannot survive it). A hot meal the
  // planner merely offered is not a meal in the pack, so it must not count.
  const originalPlanner = window.MealPlanner.deriveMealPlan;
  window.MealLibrary.listLibrary = () => [
    { id: 'u_1', slot: 'breakfast', kcal: 400, kind: 'cold' },
    { id: 'u_2', slot: 'dinner', kcal: 600, kind: 'hot' },
    { id: 'u_3', slot: 'dinner', kcal: 700, kind: 'hot' },
  ];
  window.MealPlanner.deriveMealPlan = () => ({
    days: 1, kcalPerDay: 1800,
    chosen: { count: 2, kcalPerDay: 1000, coverage: 0.5 },
  });
  assert.strictEqual(mealPlanBrief({ tripId: '42' }).cooks, true,
    'a picked hot meal says the trip cooks (u_2 is picked)');
  selection.u_1 = 1;
  delete selection.u_2;
  assert.strictEqual(mealPlanBrief({ tripId: '42' }).cooks, false,
    'a cold pick alone does not — u_3 is hot but nothing picked it');
  window.MealLibrary.listLibrary = () => library;
  window.MealPlanner.deriveMealPlan = originalPlanner;

  // The bucket is the STORE's rule — a private key rule here would give the
  // widgets a different meal list than the panel for the same trip.
  assert.strictEqual(mealPlanBrief({ tripId: 'none', startDate: '2026-08-01' }).tripKey, 'id:none',
    'the key is whatever surfaceTripKey answers');
  assert.strictEqual(mealPlanBrief({ tripId: '99', startDate: '' }).tripKey, 'id:99',
    'the brief does not second-guess the key rule (no date test of its own)');

  // ── 3. A caller's own scenario is what the plan is sized by ─────────────
  mealPlanBrief({ tripId: '42' }, { totalCalories: 3000, protein: 120, tripDays: 3 });
  assert.strictEqual(seen.totalCalories, 3000, 'the surface’s own scenario sizes the plan');
  assert.strictEqual(seen.protein, 120, 'and its protein target');
  assert.strictEqual(seen.tripDays, 3, 'and its day count');

  mealPlanBrief({ tripId: '42' }, { totalCalories: 0, tripDays: 1, warning: 'Nutrition configuration is unavailable.' });
  assert.strictEqual(seen.totalCalories, undefined,
    'a warning scenario measured nothing — zeros are not a target');

  // ── 4. Nothing picked ───────────────────────────────────────────────────
  window.MealPlanner.deriveMealPlan = () => ({
    days: 1,
    kcalPerDay: 1800,
    chosen: { count: 0, kcalPerDay: 0, coverage: 0 },
  });
  const empty = mealPlanBrief({ tripId: '42' });
  assert.strictEqual(empty.hasPicks, false, 'no picks is stated as no picks');
  assert.strictEqual(empty.coveragePct, 0, 'and covers none of the day');
  assert.strictEqual(empty.servings, 0, 'with no servings');

  // ── 5. The sentence's own plural ────────────────────────────────────────
  // The line is the panel's headline in both widgets, so the count and its noun
  // are decided HERE — one serving is "1 serving", not "1 servings".
  const say = (n) => mealPlanSummaryText(
    { servings: n, coveragePct: 12, hasPicks: true },
    (key, fallback) => fallback
  );
  assert.strictEqual(say(1), '1 serving · 12% of the day', 'one serving is singular');
  assert.strictEqual(say(2), '2 servings · 12% of the day', 'two are plural');
  assert.strictEqual(say(0), '0 servings · 12% of the day', 'and zero keeps the plural noun');

  // A planner that throws is a failure to measure, not an empty plan.
  window.MealPlanner.deriveMealPlan = () => { throw new Error('planner exploded'); };
  assert.strictEqual(mealPlanBrief({ tripId: '42' }), null, 'a throwing planner yields null');

  console.log('MealPlanBrief: all assertions passed');
})().catch((err) => {
  console.error('MealPlanBrief: FAILED —', err && err.message);
  process.exit(1);
});
