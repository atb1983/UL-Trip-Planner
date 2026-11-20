/**
 * mealLibraryStore.bestfor.tests.js — one field, two kinds of entry.
 * ============================================================================
 *
 * The meal editor's "Activities & tags it suits" list is `bestFor`. Four values
 * in it are the ACTIVITY vocabulary the planner filters autofill on (`run`,
 * `bike`, `hike`, `walk`); everything else is the reader's own label ("vegan",
 * "kids"). Both kinds must survive the store, because the editor can only show
 * what the store kept.
 *
 * Three contracts are pinned here:
 *   1. a free tag is stored, not pruned for not being an activity;
 *   2. it survives `updateMeal`, which re-normalizes the WHOLE document — the
 *      classic place a field silently disappears when the user changes one
 *      unrelated number;
 *   3. the planner still reads only the activity words, so a custom tag can
 *      never be mistaken for "this trip does not match".
 *
 * Run: node src/stores/mealLibraryStore.bestfor.tests.js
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
  const P = await import('../services/MealPlanner.mjs');

  // ── 1. A free tag is stored beside the activity ─────────────────────────
  const added = M.addMeal({
    slot: 'dinner', kind: 'hot', kcal: 700, grams: 280, en: { name: 'Camp curry' },
    bestFor: ['hike', 'Vegan', 'kids'],
  });
  assert.ok(added, 'the meal is stored');
  assert.deepStrictEqual(added.bestFor, ['hike', 'vegan', 'kids'],
    'the activity and the reader\u2019s own tags are all kept (got ' + JSON.stringify(added.bestFor) + ')');

  // ── 2. They survive an unrelated edit (update re-normalizes everything) ─
  const updated = M.updateMeal(added.id, { kcal: 720 });
  assert.ok(updated && updated.kcal === 720, 'the edit lands');
  assert.deepStrictEqual(updated.bestFor, ['hike', 'vegan', 'kids'],
    'the tags are still there after saving a changed number (got ' + JSON.stringify(updated.bestFor) + ')');

  // ── 3. Duplicates and blanks collapse; a pasted multi-word tag is one tag ─
  const messy = M.addMeal({
    slot: 'trail', kind: 'nocook', kcal: 300, grams: 60, en: { name: 'Mix' },
    bestFor: ['bike', 'bike', '', '   ', '  Trail   Mix  '],
  });
  assert.deepStrictEqual(messy.bestFor, ['bike', 'trail mix'],
    'one entry per tag, whitespace collapsed, blanks dropped (got ' + JSON.stringify(messy.bestFor) + ')');

  // ── 4. The planner reads the ACTIVITIES and ignores every other tag ─────
  assert.deepStrictEqual(P.mealBestFor({ bestFor: ['vegan', 'run', 'kids'] }), ['run'],
    'a free tag is no activity claim — it neither filters nor disqualifies');
  const suitability = P.suitabilityFor({ bestFor: ['vegan', 'run'] }, { activity: 'hike' });
  assert.strictEqual(suitability.ok, false, 'the named activity still excludes another kind');
  assert.deepStrictEqual(suitability.reasons, ['activity'], 'and it says why');
  assert.strictEqual(P.suitabilityFor({ bestFor: ['vegan'] }, { activity: 'hike' }).ok, true,
    'a meal with only free tags suits any trip');

  console.log('mealLibraryStore.bestfor: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
