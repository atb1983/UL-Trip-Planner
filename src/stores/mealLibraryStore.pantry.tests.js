/**
 * mealLibraryStore.pantry.tests.js — the pantry is the ONLY "I have this" state.
 * =============================================================================
 *
 * The shopping tab shows two columns: the list (what is still to get) and the
 * pantry (what is in the cupboard). Ticking a row off the list used to write a
 * SECOND document (`shopping: { [item]: 'got' }`), so "I bought it" and "I have
 * it" were two answers to one question — the list could say "everything bought"
 * while the Pantry card said "nothing here yet".
 *
 * Now a purchase is ownership: the tick writes the pantry, and the list is the
 * items the pantry does not name. This file pins that, and pins the migration of
 * documents written before the change (their 'got' marks become shelf entries;
 * the field is dropped by the next write).
 *
 * Run: node src/stores/mealLibraryStore.pantry.tests.js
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

  // ── One state: owning an item, and giving it back ──────────────────────
  assert.strictEqual(M.setPantryItem('trip:a', 'Rolled oats', true), true);
  assert.deepStrictEqual(M.getPantry('trip:a'), { 'rolled oats': true },
    'the item is in the cupboard');
  assert.strictEqual(M.getShopping, undefined,
    'and there is no second "bought" map to disagree with it');

  // Idempotent, normalised keys: the same line from two meals is one row.
  M.setPantryItem('trip:a', 'rolled  oats', true);
  assert.deepStrictEqual(M.getPantry('trip:a'), { 'rolled oats': true }, 'still one entry');

  M.setPantryItem('trip:a', 'rolled oats', false);
  assert.deepStrictEqual(M.getPantry('trip:a'), {},
    'giving it back puts the item on the list again');

  // ── Migration: an old document's bought marks become shelf entries ─────
  // Shape written before the change: the pantry AND a `shopping` map of ticks.
  memory[M.MEAL_LIBRARY_KEY] = JSON.stringify({
    version: 1,
    meals: [],
    favorites: {},
    dismissed: {},
    selection: { 'trip:old': { u_1: 1 } },
    pantry: { 'trip:old': { almonds: true } },
    shopping: { 'trip:old': { 'rolled oats': 'got', 'olive oil': 'need' } },
  });
  assert.deepStrictEqual(M.getPantry('trip:old'), { almonds: true, 'rolled oats': true },
    'every bought mark is folded onto the shelf (and "need" is still just absent)');

  // The field is not carried forward: the next write drops it.
  M.setPantryItem('trip:old', 'olive oil', true);
  const written = JSON.parse(memory[M.MEAL_LIBRARY_KEY]);
  assert.strictEqual(written.shopping, undefined, 'the retired field is gone from the document');
  assert.deepStrictEqual(written.pantry['trip:old'],
    { almonds: true, 'rolled oats': true, 'olive oil': true },
    'and the shelf it was folded into is what got written');

  // ── The shelf is per trip ──────────────────────────────────────────────
  assert.deepStrictEqual(M.getPantry('trip:other'), {}, 'another trip starts empty');

  // ── Clearing a trip drops the shelf with the picks ─────────────────────
  M.setSelectionCount('trip:old', 'u_1', 1);
  assert.strictEqual(M.clearTrip('trip:old'), true);
  assert.deepStrictEqual(M.getPantry('trip:old'), {}, 'clearing the trip clears the shelf');

  // ── `portions` survives the store ──────────────────────────────────────
  // The carried-weight rule says a batch recipe's weight is ONE portion, so the
  // count that divides it has to round-trip — a dropped `portions` silently
  // turns a four-bite batch into four times the claimed weight.
  const batched = M.normalizeMeal({ slot: 'trail', kind: 'cold', kcal: 240, grams: 60, portions: 4, en: { name: 'Bites' } });
  assert.strictEqual(batched.portions, 4, 'portions is kept');
  const plain = M.normalizeMeal({ slot: 'trail', kind: 'cold', kcal: 240, grams: 60, en: { name: 'Bites' } });
  assert.strictEqual(plain.portions, 1, 'and defaults to one serving');
  const broken = M.normalizeMeal({ slot: 'trail', kind: 'cold', kcal: 240, grams: 60, portions: 'lots', en: { name: 'Bites' } });
  assert.strictEqual(broken.portions, 1, 'a nonsense value falls back to one, never to NaN');

  console.log('mealLibraryStore.pantry: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.pantry: FAILED —', err && err.message);
  process.exit(1);
});
