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

  console.log('MealPlanBrief meal rows: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
