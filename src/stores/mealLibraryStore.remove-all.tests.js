/**
 * mealLibraryStore.remove-all.tests.js — “delete all my meals”.
 * ============================================================================
 *
 * The panel offers it behind the library's ⋯, and the label is the whole
 * contract: it deletes the meals the USER wrote, and nothing else. Not the
 * bundled catalogue (which is not the user's to delete), not their favourites on
 * a recommendation, not the trip's picks of a recommendation, not the pantry or
 * the shopping list (those are items, not recipes).
 *
 * Picks and day splits that pointed at a removed meal go with it, exactly as
 * `removeMeal` does — a trip must not keep a serving of a recipe that no longer
 * exists.
 *
 * Run: node src/stores/mealLibraryStore.remove-all.tests.js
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
  const M = await import('./mealLibraryStore.mjs');
  const TRIP = 'id:remove-all-trip';

  const bundled = M.listLibrary().filter((m) => !m.userOwned);
  assert.ok(bundled.length >= 2, 'the catalogue has bundled meals');
  const b1 = bundled[0].id;
  const b2 = bundled[1].id;

  assert.strictEqual(M.removeAllUserMeals(), 0, 'nothing to delete is not an error');
  assert.strictEqual(M.listLibrary().filter((m) => m.userOwned).length, 0, 'and writes nothing');

  // Two of the user's own, one bundled pick, a favourite on each kind, and a
  // shelf + buy list that must survive.
  M.addMeal({ slot: 'breakfast', kind: 'cold', kcal: 500, grams: 180, en: { name: 'Mine one' } });
  M.addMeal({ slot: 'dinner', kind: 'hot', kcal: 700, grams: 300, en: { name: 'Mine two' } });
  const mine = M.listUserMeals().map((m) => m.id);
  assert.strictEqual(mine.length, 2, 'two meals were written');

  M.setSelectionCount(TRIP, mine[0], 2);
  M.setSelectionCount(TRIP, mine[1], 1);
  M.setSelectionCount(TRIP, b1, 3);
  M.setDayServings(TRIP, mine[0], 0, 2, 1);
  M.toggleFavorite(mine[0]);
  M.toggleFavorite(b1);
  M.setPantryItem(TRIP, 'rolled oats', true);
  M.setShoppingItem(TRIP, 'almonds', 'got');

  assert.strictEqual(M.removeAllUserMeals(), 2, 'both of the user’s meals are deleted');
  assert.strictEqual(M.listUserMeals().length, 0, 'and the library holds none of them');
  assert.strictEqual(M.removeAllUserMeals(), 0, 'a second call is a no-op');

  // The catalogue is not the user's to delete.
  const after = M.listLibrary().filter((m) => !m.userOwned).map((m) => m.id);
  assert.ok(after.indexOf(b1) !== -1 && after.indexOf(b2) !== -1,
    'the bundled meals are all still there');

  // Picks: the removed meals' servings are gone, the bundled pick stays.
  assert.deepStrictEqual(M.getSelection(TRIP), { [b1]: 3 },
    'only the removed meals’ servings are pruned from the trip');
  assert.deepStrictEqual(M.getDayPlan(TRIP, 1), { [b1]: [3] },
    'and their day splits with them');

  // Favourites: theirs goes, the recommendation's stays.
  assert.strictEqual(M.isFavorite(mine[0]), false, 'a favourite on a deleted meal goes with it');
  assert.strictEqual(M.isFavorite(b1), true, 'a favourite on a recommendation stays');

  // The shelf and the buy list are items, not recipes.
  assert.deepStrictEqual(M.getPantry(TRIP), { 'rolled oats': true }, 'the pantry survives');
  assert.deepStrictEqual(M.getShopping(TRIP), { almonds: 'got' }, 'and the buy list');

  console.log('mealLibraryStore.remove-all: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
