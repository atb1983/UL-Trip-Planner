/**
 * MealPlanBrief.mealRows.tests.js — the plan's picked meals as pack rows.
 *
 * The Gear Pack derives meal rows from the plan store so a pack opened before
 * the meal planner still lists its food (user report 2026-11-24: "meals are
 * missing, only show when I open the meal planner"). These assertions pin the
 * shape the pack consumes: the same bucket and names the panel writes, the
 * servings × grams weight, the plan-owned filing, and the locale.
 *
 * Run: node src/services/MealPlanBrief.mealRows.tests.js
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
  const { mealPlanRows } = await import('./MealPlanBrief.mjs');

  assert.deepStrictEqual(mealPlanRows({}), [],
    'no store and no planner → no rows (nothing to claim)');

  const library = [
    { id: 'oats', grams: 120, icon: '🥣', en: { name: 'Oat porridge' }, es: { name: 'Avena' } },
    { id: 'bar', grams: 60, icon: '🍫', en: { name: 'Trail bar' }, es: { name: 'Barrita' } },
  ];
  window.MealLibrary = {
    surfaceTripKey() { return 'draft:current'; },
    getSelection() { return { oats: 2, bar: 0 }; },
    listLibrary() { return library; },
  };
  window.MealPlanner = {
    mealText(meal, locale, field) { return (meal[locale] && meal[locale][field]) || ''; },
  };

  const rows = mealPlanRows({});
  assert.strictEqual(rows.length, 1, 'only picked meals become rows (a zero pick is not a row)');
  assert.strictEqual(rows[0].name, 'Oat porridge');
  assert.strictEqual(rows[0].weight, 240, 'the row weighs servings × grams');
  assert.strictEqual(rows[0].servings, 2);
  assert.strictEqual(rows[0]._planQty, 2, 'the count rides on the row for the × n chip');
  assert.strictEqual(rows[0].category, 'Cook & Hydration');
  assert.strictEqual(rows[0].sub, 'Food', 'a meal is filed in the plan\'s own food sub');
  assert.strictEqual(rows[0].weightType, 'consumable');
  assert.strictEqual(rows[0].icon, '🥣');
  assert.strictEqual(rows[0]._planSource, true, 'the row names its author (plan section)');
  assert.strictEqual(rows[0]._derivedPlanMeal, true);
  assert.strictEqual(rows[0]._derivedHydration, undefined,
    'a meal is not a hydration row — it belongs in the Meals block');

  memory.td_locale = 'es';
  assert.strictEqual(mealPlanRows({})[0].name, 'Avena', 'the row follows the one persisted locale');

  // A TRIP NEVER QUOTES THE SIMULATOR (user report 2026-11-30: a created trip's
  // checklist was "pre filled with dashboard hydration and nutrition mock meals
  // and water values"). The shell's mode can still say 'dashboard' on the first
  // paint of a created trip, and the pack then listed `sim:current`'s picks. A
  // caller that knows it is painting a trip asks for the TRIP key.
  memory.td_locale = 'en';
  const asked = [];
  window.MealLibrary = {
    DASHBOARD_TRIP_KEY: 'sim:current',
    surfaceTripKey() { return 'sim:current'; },
    mealTripKey() { return 'fp:Sierra|Whitney|2026-08-01'; },
    getSelection(key) {
      asked.push(key);
      return key === 'sim:current' ? { oats: 3 } : { bar: 2 };
    },
    listLibrary() { return library; },
  };
  assert.deepStrictEqual(mealPlanRows({}, { trip: true }).map((r) => r.name), ['Trail bar'],
    'a trip\u2019s pack reads the trip\u2019s own picks');
  assert.strictEqual(asked[asked.length - 1], 'fp:Sierra|Whitney|2026-08-01',
    'and asks for the trip key, not the simulator\u2019s bucket');

  // …and the simulator's bucket is refused even when the surface key is all it
  // could answer (no trip identity to fall back to).
  window.MealLibrary.mealTripKey = () => '';
  assert.deepStrictEqual(mealPlanRows({}, { trip: true }), [],
    'a trip\u2019s pack never lists the simulator\u2019s demo meals');

  // A SURFACE WITH NO TRIP MIRRORS THE SCENARIO IT PAINTS (user report
  // 2026-12-01: the pack's plan band listed the card's water and tabs and not
  // its meal — "is not matching . we need 1 source of truth"). The pack asks
  // for the bucket of the surface it is drawing; the rows answer marked, so the
  // checklist draws them without a tick.
  window.MealLibrary = {
    DASHBOARD_TRIP_KEY: 'sim:current',
    surfaceTripKey() { return 'sim:current'; },
    mealTripKey() { return 'fp:Sierra|Whitney|2026-08-01'; },
    getSelection(key) { return key === 'sim:current' ? { oats: 3 } : {}; },
    listLibrary() { return library; },
  };
  const mirror = mealPlanRows({}, { sandbox: true });
  assert.deepStrictEqual(mirror.map((r) => r.name), ['Oat porridge'],
    'a scenario surface lists the scenario\u2019s own picks');
  assert.strictEqual(mirror[0]._sandboxRow, true,
    'and marks them as a mirror the checklist must never write');
  assert.strictEqual(mirror[0]._planSource, true, 'the row is still the plan\u2019s');
  assert.deepStrictEqual(mealPlanRows({}), [],
    'without the flag the simulator\u2019s bucket is still refused outright');

  // THE TRIP'S OWN BUCKET ANSWERS AN EMPTY SURFACE BUCKET (report 2026-12-05: the
  // gear checklist's plan band listed the trip's hydration rows and none of its
  // seven meals). The shell calls a created trip's dashboard "dashboard", so the
  // pack can ask the simulator's bucket and get nothing while the planner filed
  // every pick under the trip's identity.
  window.MealLibrary = {
    DASHBOARD_TRIP_KEY: 'sim:current',
    surfaceTripKey() { return 'sim:current'; },
    mealTripKey() { return 'id:T1'; },
    hasSurfaceTrip(draft) { return !!(draft && draft.tripId); },
    getSelection(key) { return key === 'id:T1' ? { oats: 2, bar: 1 } : {}; },
    listLibrary() { return library; },
  };
  assert.deepStrictEqual(
    mealPlanRows({ tripId: 'T1', startDate: '2026-12-05' }, { trip: false, sandbox: true }).map((r) => r.name).sort(),
    ['Oat porridge', 'Trail bar'],
    'a created trip\u2019s own picks answer even when the surface asked the sandbox bucket');

  // …and THE KEYS CAN DRIFT THE OTHER WAY, which is the shape actually reported:
  // the panel files the picks under the trip-less bucket while the pack asks for
  // the draft's fingerprint (or vice versa). Both name the same trip's plan, so
  // the empty answer is retried on the trip's other buckets.
  window.MealLibrary = {
    DASHBOARD_TRIP_KEY: 'sim:current',
    surfaceTripKey() { return 'fp:Sierra|Whitney|2026-12-05'; },
    mealTripKey() { return 'fp:Sierra|Whitney|2026-12-05'; },
    hasSurfaceTrip() { return false; },
    getSelection(key) { return key === 'draft:current' ? { oats: 2 } : {}; },
    listLibrary() { return library; },
  };
  assert.deepStrictEqual(
    mealPlanRows({ origin: 'Sierra', destination: 'Whitney' }, { trip: true }).map((r) => r.name),
    ['Oat porridge'],
    'a plan filed under the trip-less bucket is still this trip\u2019s plan');

  // …and the simulator's bucket is STILL never one of those retries.
  window.MealLibrary.getSelection = (key) => (key === 'sim:current' ? { oats: 9 } : {});
  assert.deepStrictEqual(
    mealPlanRows({ origin: 'Sierra', destination: 'Whitney' }, { trip: true }),
    [],
    'the retry never reaches into the simulator\u2019s picks');

  console.log('MealPlanBrief meal rows: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
