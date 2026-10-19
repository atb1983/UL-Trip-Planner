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

  console.log('mealLibraryStore.trips: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.trips: FAILED —', err && err.message);
  process.exit(1);
});
