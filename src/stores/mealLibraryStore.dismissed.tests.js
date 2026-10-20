/**
 * mealLibraryStore.dismissed.tests.js — “don’t recommend this anymore”.
 * ============================================================================
 *
 * The meal plan is one list of bundled recommendations plus the user’s own
 * meals, and the row menu lets a user silence a recommendation they will never
 * eat. That has to be STORED (a preference, not a page-lifetime filter) and it
 * has to be REVERSIBLE (the panel’s “N recommendations hidden · Show” line), or
 * the control is a one-way door with no way back.
 *
 * Three contracts are pinned here:
 *   1. only a BUNDLED meal can be dismissed — a user’s own meal has delete, and a
 *      second quieter delete would leave a row that says it will never appear;
 *   2. the choice survives a re-read of the document (a real reload), and a
 *      document written before the field existed simply has nothing hidden;
 *   3. restoring clears every entry — the one action the note offers.
 *
 * Run: node src/stores/mealLibraryStore.dismissed.tests.js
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
  const key = M.MEAL_LIBRARY_KEY;

  // A bundled id, taken from the store's own catalogue view rather than
  // hard-coded: a renamed catalogue entry must not silently turn this test into
  // "everything is a user meal".
  const bundled = M.listLibrary().filter((m) => !m.userOwned);
  assert.ok(bundled.length > 0, 'the catalogue has bundled meals to dismiss');
  const bundledId = bundled[0].id;

  assert.deepStrictEqual(M.dismissed(), {}, 'nothing is hidden in a fresh document');
  assert.strictEqual(M.isDismissed(bundledId), false, 'a bundled meal starts offered');

  // ── 1. Only a bundled meal can be hidden ────────────────────────────────
  M.addMeal({ slot: 'dinner', kind: 'cold', kcal: 620, grams: 240, en: { name: 'My own dinner' } });
  const ownId = M.listUserMeals()[0].id;
  assert.strictEqual(M.setDismissed(ownId, true), null,
    'a user meal is refused: it has delete, and hiding it would leave a ghost row');
  assert.deepStrictEqual(M.dismissed(), {}, 'and the refusal writes nothing');
  assert.strictEqual(M.setDismissed('not-a-meal', true), null, 'an unknown id is refused too');

  // ── 2. The choice is stored, and survives a re-read (a reload) ──────────
  assert.strictEqual(M.setDismissed(bundledId, true), true, 'a bundled meal can be hidden');
  assert.strictEqual(M.isDismissed(bundledId), true, 'and reads back as hidden');
  const doc = JSON.parse(memory[key]);
  assert.deepStrictEqual(doc.dismissed, { [bundledId]: true },
    'it lives in the one library document, under its own map');
  assert.ok(doc.dismissed !== undefined, 'the field is written even when the caller is new');

  // The panel reads the whole map once per render (a per-row `isDismissed` would
  // re-parse the document once per meal).
  assert.deepStrictEqual(M.dismissed(), { [bundledId]: true }, 'the map reads back');
  // listLibrary stays HONEST: dismissal is a preference of the panel, not a
  // deletion from the library the planner ranks.
  assert.ok(M.listLibrary().some((m) => m.id === bundledId),
    'a hidden meal is still in the library — hiding is not deleting');

  // ── 3. A document written before the field existed ──────────────────────
  const legacy = JSON.parse(memory[key]);
  delete legacy.dismissed;
  memory[key] = JSON.stringify(legacy);
  assert.deepStrictEqual(M.dismissed(), {}, 'a document with no dismissal field reads as nothing hidden');
  assert.strictEqual(M.isDismissed(bundledId), false, 'and nothing is hidden');
  assert.strictEqual(M.listUserMeals().length, 1, 'while the user’s own meals survive the migration');

  // A torn value is dropped rather than coerced into a hidden meal.
  memory[key] = JSON.stringify({ version: 1, meals: [], dismissed: 'nope' });
  assert.deepStrictEqual(M.dismissed(), {}, 'a malformed map is ignored, never thrown');
  memory[key] = JSON.stringify({ version: 1, meals: [], dismissed: { [bundledId]: 0 } });
  assert.deepStrictEqual(M.dismissed(), {}, 'only a truthy entry counts as hidden');

  // ── 4. Restoring is the way back ────────────────────────────────────────
  memory[key] = JSON.stringify({ version: 1, meals: [], dismissed: { [bundledId]: true, [bundled[1].id]: true } });
  assert.strictEqual(Object.keys(M.dismissed()).length, 2, 'two meals are hidden');
  assert.strictEqual(M.restoreDismissed(), 2, 'Show restores them all');
  assert.deepStrictEqual(M.dismissed(), {}, 'and the map is empty again');
  assert.strictEqual(M.restoreDismissed(), 0, 'a second Show is a no-op, not an error');

  // Removing a single dismissal (setDismissed(id, false)) is the quiet path the
  // note does not use but the store still owns.
  assert.strictEqual(M.setDismissed(bundledId, true), true);
  assert.strictEqual(M.setDismissed(bundledId, false), false, 'it can be restored one id at a time');
  assert.deepStrictEqual(M.dismissed(), {}, 'and the entry is gone');

  // ── 5. resetLibrary drops the preference with the rest of the document ───
  assert.strictEqual(M.setDismissed(bundledId, true), true);
  M.resetLibrary();
  assert.strictEqual(M.isDismissed(bundledId), false,
    'an app-owned reset clears hidden meals with the library it belongs to');

  console.log('mealLibraryStore.dismissed: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
