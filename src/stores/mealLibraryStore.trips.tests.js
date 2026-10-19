/**
 * mealLibraryStore.trips.tests.js — `tripsUsingMeal` (the details pane's
 * "Used in N trips" line).
 * ============================================================================
 *
 * The reader exists so the meal details pane can state a meal's trip usage
 * WITHOUT a second index: it projects the same `selection` document every other
 * read and write uses. This test pins the projection itself — a meal that no
 * trip carries must be absent, a meal in two trips must list both, and the
 * counts must be the servings the user set (not booleans).
 *
 * Run: node src/stores/mealLibraryStore.trips.tests.js
 */

'use strict';

const assert = require('node:assert');

// The store reads its document from window.localStorage (guarded so an embed
// without one reads empty). Give it a real in-memory store before importing.
const memory = {};
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

(async () => {
  const M = await import('./mealLibraryStore.mjs');

  assert.deepStrictEqual(M.tripsUsingMeal('u_1'), [], 'an unused meal lists no trips');

  M.setSelectionCount('trip:a', 'u_1', 2);
  M.setSelectionCount('trip:b', 'u_1', 1);
  M.setSelectionCount('trip:b', 'u_2', 3);

  assert.deepStrictEqual(
    M.tripsUsingMeal('u_1'),
    [{ trip: 'trip:a', count: 2 }, { trip: 'trip:b', count: 1 }],
    'both trips are listed, with their own serving counts',
  );
  assert.deepStrictEqual(M.tripsUsingMeal('u_2'), [{ trip: 'trip:b', count: 3 }], 'per-meal projection');
  assert.deepStrictEqual(M.tripsUsingMeal(''), [], 'an empty id is not a meal');
  assert.deepStrictEqual(M.tripsUsingMeal(null), [], 'null is not a meal');

  // Setting a count to 0 deletes the pick; the projection must follow.
  M.setSelectionCount('trip:a', 'u_1', 0);
  assert.deepStrictEqual(M.tripsUsingMeal('u_1'), [{ trip: 'trip:b', count: 1 }], 'a cleared trip drops out');

  // Deleting the meal prunes every trip's pick (existing contract) — the
  // projection must not outlive it.
  M.addMeal({ slot: 'dinner', kind: 'cold', kcal: 500, grams: 200, en: { name: 'Test meal' } });
  const mine = M.listUserMeals();
  assert.strictEqual(mine.length, 1, 'the meal was added');
  M.setSelectionCount('trip:c', mine[0].id, 1);
  assert.strictEqual(M.tripsUsingMeal(mine[0].id).length, 1, 'the new meal is in one trip');
  M.removeMeal(mine[0].id);
  assert.deepStrictEqual(M.tripsUsingMeal(mine[0].id), [], 'deleting the meal clears its usage');

  // ── Day assignments ────────────────────────────────────────────────────
  // A trip total opens as an EVEN split without anything being written, so a
  // selection made before day plans existed already has a day view.
  M.setSelectionCount('trip:d', 'u_1', 5);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 2],
    'an untouched total splits evenly, earliest day taking the remainder');
  assert.deepStrictEqual(M.getDayPlan('trip:d', 1)['u_1'], [5], 'a one-day trip holds the whole total');
  assert.deepStrictEqual(M.getDayPlan('trip:empty', 3), {}, 'a trip with no picks has no day plan');

  // Assigning a day seeds from that split, changes one entry, and keeps the
  // trip total equal to the sum — one quantity, shown two ways.
  M.setDayServings('trip:d', 'u_1', 1, 4, 2);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 4],
    'the edited day keeps the other day\u2019s derived servings');
  assert.strictEqual(M.getSelection('trip:d')['u_1'], 7, 'the trip total is the sum of the days');

  // Editing the TOTAL with an assigned plan adjusts the last day rather than
  // re-splitting (which would silently undo the user\u2019s arrangement).
  M.setSelectionCount('trip:d', 'u_1', 9);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 6], 'a bigger total lands on the last day');
  M.setSelectionCount('trip:d', 'u_1', 4);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 1],
    'a smaller total is taken off the last day first (got ' +
    JSON.stringify(M.getDayPlan('trip:d', 2)['u_1']) + ')');
  assert.strictEqual(M.getSelection('trip:d')['u_1'], 4, 'the total still matches the days');

  // A trip that grows keeps the days the user set and folds the rest in.
  M.setDayServings('trip:d', 'u_1', 0, 1, 2);
  M.setDayServings('trip:d', 'u_1', 1, 3, 2);
  const grown = M.getDayPlan('trip:d', 4)['u_1'];
  assert.deepStrictEqual(grown, [1, 3, 0, 0], 'a longer trip pads the plan with empty days');
  assert.strictEqual(grown.reduce((a, b) => a + b, 0), M.getSelection('trip:d')['u_1'],
    'padding never invents servings');

  // Zeroing every day clears the pick entirely — no empty plan lingers.
  M.setDayServings('trip:d', 'u_1', 0, 0, 2);
  M.setDayServings('trip:d', 'u_1', 1, 0, 2);
  assert.strictEqual(M.getSelection('trip:d')['u_1'], undefined, 'the pick is gone at zero');
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2), {}, 'and so is its day plan');

  // Clearing the trip drops the days too (they are the same fact).
  M.setSelectionCount('trip:e', 'u_2', 2);
  M.setDayServings('trip:e', 'u_2', 0, 2, 2);
  M.clearSelection('trip:e');
  assert.deepStrictEqual(M.getDayPlan('trip:e', 2), {}, 'clearing the trip clears the day plan');

  console.log('mealLibraryStore.trips: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.trips: FAILED —', err && err.message);
  process.exit(1);
});
