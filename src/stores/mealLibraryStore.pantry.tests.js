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

  // ── shoppingToBuy: the read the Trip Dialer's nudge uses ───────────────
  // The dialer is outside the panel and must not re-derive the list, so the
  // store exposes ONE projection over the same picks, pantry and derivation.
  // Pinned here: the counts move when the shelf does, and an unknown trip
  // answers zeros so "could not look" can never read as "all owned".
  const draft = { origin: 'Chamonix', destination: 'Zermatt', startDate: '2026-11-10' };
  const shopKey = M.surfaceTripKey(draft);
  assert.ok(shopKey, 'the draft resolves a surface trip key');
  const added = M.addMeal({
    slot: 'breakfast', kind: 'cold', kcal: 380, grams: 100,
    en: { name: 'Oats', ingredients: ['60 g rolled oats', '2 tbsp nut butter'] },
  });
  const mealId = (added && added.id) || (M.listUserMeals()[0] || {}).id;
  assert.ok(mealId, 'the meal landed in the library');
  M.setSelectionCount(shopKey, mealId, 2);

  const before = M.shoppingToBuy(draft);
  assert.ok(before.total >= 2, 'the list carries the picked meal\u2019s ingredient lines');
  assert.strictEqual(before.toBuy, before.total, 'an empty cupboard means everything is still to buy');
  assert.strictEqual(before.owned, 0, 'and nothing is counted as owned');

  const oatRow = before.items.filter((it) => /oats/i.test(String(it.label || it.name || '')))[0];
  assert.ok(oatRow, 'the oats are one of the derived rows');
  M.setPantryItem(shopKey, oatRow.key, true);
  const after = M.shoppingToBuy(draft);
  assert.strictEqual(after.toBuy, before.toBuy - 1, 'owning one line takes exactly one off the list');
  assert.strictEqual(after.owned, 1, 'and exactly one is owned');
  assert.strictEqual(after.total, before.total, 'the size of the list itself does not move');

  // A draft with nothing in it still resolves the store's current-surface
  // bucket, so the KEY is not the test — the counts are: no picks means no
  // list, and a caller must read zeros as "nothing to buy or could not look",
  // never as "everything is owned".
  const empty = M.shoppingToBuy({});
  assert.strictEqual(empty.total, 0, 'a draft with no picks has no ingredients');
  assert.strictEqual(empty.toBuy, 0, 'and nothing is to buy');
  assert.strictEqual(empty.owned, 0, 'and nothing is owned');
  assert.deepStrictEqual(empty.items, [], 'and the item list is empty, not a guess');

  console.log('mealLibraryStore.pantry: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.pantry: FAILED —', err && err.message);
  process.exit(1);
});
