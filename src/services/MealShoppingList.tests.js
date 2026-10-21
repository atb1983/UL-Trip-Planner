/**
 * MealShoppingList.tests.js — the ONE shopping-list derivation.
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The list used to be derived inside the Hydration & Nutrition panel, and the
 * panel was its only reader. The full widget's dashboard mode now states how many
 * items are still to buy, so a second implementation would be a second answer to
 * the same question — and the two numbers would drift the first time either side
 * changed (scaling by servings, the dedupe key, hand-added lines).
 *
 * So this file pins the contract the callers rely on:
 *   1. the rows are the ingredient lines, scaled by the servings the trip
 *      carries, deduped by the caller's key normaliser (group 1-3);
 *   2. the hand-added lines join the list, and a duplicate joins its row instead
 *      of printing twice (group 4);
 *   3. a line that is not "qty unit name" is listed once, unscaled — never
 *      dropped and never invented into a number (group 5);
 *   4. the count is one arithmetic: `total = toBuy + owned` (group 6);
 *   5. the module is PURE — no window, no storage, no rendering (group 7).
 *
 * Run:    node src/services/MealShoppingList.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const MEALS = {
  oats: { id: 'oats', name: 'Oats & nuts' },
  wrap: { id: 'wrap', name: 'Tortilla wrap' },
  sauce: { id: 'sauce', name: 'Tomato sauce' },
};

const LINES = {
  oats: ['60 g Rolled oats', '20 g Almonds', 'Pinch of salt'],
  wrap: ['1 tin Tuna', '2 tbsp Olive oil'],
  sauce: ['400 g Chopped tomatoes', '20 g Almonds'],
};

// The panel's own normaliser shape (lowercase, punctuation → space) — the
// service must not invent a second one, so the caller's is what is tested here.
function normalizeItemKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1\u00fc%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function derive(chosen, extras) {
  return deriveShoppingItems({
    chosen: chosen || {},
    extras: extras || {},
    mealById: (id) => MEALS[id] || null,
    ingredientLines: (meal) => LINES[meal.id] || [],
    mealName: (meal) => meal.name,
    normalizeItemKey,
  });
}

let deriveShoppingItems;
let countToBuy;
let parseIngredient;
let fmtQty;

(async () => {
  ({ deriveShoppingItems, countToBuy, parseIngredient, fmtQty } = await import('./MealShoppingList.mjs'));

  // ── 1. One ingredient line → one row, with its quantity and unit ─────────
  {
    const rows = derive({ oats: 1 });
    assert.deepStrictEqual(rows.map((r) => r.key), ['60 g rolled oats', '20 g almonds', 'pinch of salt'],
      'one row per ingredient line, keyed by the caller’s normaliser');
    assert.strictEqual(rows[0].label, '60 g Rolled oats', 'a single serving keeps the written amount');
    assert.strictEqual(rows[0].meal, 'Oats & nuts', 'the row names the meal that asked for it');
    assert.strictEqual(rows[0].parsed.unit, 'g', 'the unit is parsed, not guessed');
    assert.strictEqual(rows[0].extra, undefined, 'an ingredient row is not a hand-added line');
  }

  // ── 2. Servings scale the amounts, and only the amounts ──────────────────
  {
    const rows = derive({ oats: 3 });
    assert.strictEqual(rows[0].label, '180 g Rolled oats', 'three servings carry three times the oats');
    assert.strictEqual(rows[0].key, '60 g rolled oats',
      'the key stays the FIRST written line, so an existing "I own this" flag still matches');
    const pinch = rows.find((r) => r.key === 'pinch of salt');
    assert.strictEqual(pinch.label, 'Pinch of salt', 'an unquantified line is listed once, unscaled');
    assert.strictEqual(pinch.parsed, null, 'and is not invented into a number');
  }

  // ── 3. Two meals asking for the same item are ONE row ────────────────────
  {
    const rows = derive({ oats: 1, sauce: 1 });
    const almonds = rows.filter((r) => r.key === '20 g almonds');
    assert.strictEqual(almonds.length, 1, 'the same normalised line is one row, not two');
    assert.strictEqual(almonds[0].label, '40 g Almonds', 'and the amounts add up across meals');
    assert.strictEqual(almonds[0].meal, 'Oats & nuts',
      'the row names the FIRST meal that asked for it (the list reads in plan order)');
  }

  // ── 4. Hand-added lines join the list; a duplicate joins its row ─────────
  {
    const rows = derive({ oats: 1 }, {
      '20 g almonds': { label: 'Also almonds', meal: '' },
      batteries: { label: 'Batteries (AAA)', meal: '' },
    });
    assert.strictEqual(rows.filter((r) => r.key === '20 g almonds').length, 1,
      'a hand-added line that duplicates an ingredient does not print twice');
    const extra = rows.find((r) => r.key === 'batteries');
    assert.deepStrictEqual(
      { label: extra.label, extra: extra.extra, qty: extra.qty, parsed: extra.parsed },
      { label: 'Batteries (AAA)', extra: true, qty: 0, parsed: null },
      'an added line is an ordinary row, flagged as the user’s own');
    assert.strictEqual(rows[rows.length - 1].key, 'batteries',
      'added lines come after the meal lines');
  }

  // ── 5. Unusable input lists nothing rather than inventing rows ───────────
  {
    assert.deepStrictEqual(derive({}), [], 'no picks → no list');
    assert.deepStrictEqual(derive({ ghost: 2 }), [], 'a pick whose meal is gone contributes nothing');
    assert.deepStrictEqual(
      deriveShoppingItems({ chosen: { oats: 1 } }), [],
      'without the meal resolvers there is nothing to derive (no throw)');
    assert.deepStrictEqual(deriveShoppingItems(), [], 'and no arguments is not an error');
    assert.deepStrictEqual(
      deriveShoppingItems({
        chosen: { oats: 1 },
        mealById: () => { throw new Error('store down'); },
        ingredientLines: () => LINES.oats,
        mealName: () => 'x',
      }), [],
      'a resolver that throws is treated as "no meal", not as a crash in the panel');
  }

  // ── 6. One count: total = toBuy + owned ─────────────────────────────────
  {
    const rows = derive({ oats: 1 });
    assert.deepStrictEqual(countToBuy(rows, {}), { total: 3, toBuy: 3, owned: 0 },
      'an empty shelf leaves the whole list to buy');
    const shelf = {}; shelf[rows[0].key] = true;
    assert.deepStrictEqual(countToBuy(rows, shelf), { total: 3, toBuy: 2, owned: 1 },
      'an owned item is off the list, not duplicated on it');
    assert.deepStrictEqual(countToBuy(null), { total: 0, toBuy: 0, owned: 0 },
      'no list → zeroes, not a throw');
  }

  // ── 7. The line reader and its formatter ────────────────────────────────
  {
    assert.deepStrictEqual(parseIngredient('3 tbsp chia seeds'),
      { qty: 3, unit: 'tbsp', name: 'chia seeds' }, 'a quantity, a unit the app knows, and a name');
    assert.deepStrictEqual(parseIngredient('1,5 kg rice'),
      { qty: 1.5, unit: 'kg', name: 'rice' }, 'a decimal comma is still a decimal');
    assert.strictEqual(parseIngredient('2 eggs'), null,
      'an unknown second token keeps the words ("2 eggs") instead of "2 × eggs"');
    assert.strictEqual(parseIngredient('Salt to taste'), null, 'no leading number → no parse');
    assert.strictEqual(parseIngredient('0 g yeast'), null, 'a zero amount is not a line to scale');
    assert.strictEqual(fmtQty(3), '3', 'no trailing zeros');
    assert.strictEqual(fmtQty(1.5), '1.5', 'a real decimal stays');
    assert.strictEqual(fmtQty(1 / 3), '0.33', 'float noise is rounded, not printed');
  }

  // ── 8. The module is pure: no window, no storage, no rendering ──────────
  {
    const src = fs.readFileSync(path.join(__dirname, 'MealShoppingList.mjs'), 'utf8');
    assert.ok(!/window\.|localStorage|document\./.test(src),
      'the derivation touches no browser state — the caller supplies the maps');
    assert.ok(!/import\s/.test(src), 'it imports nothing: it is arithmetic over its arguments');
  }

  console.log('\nMealShoppingList: all assertions passed');
})().catch((err) => {
  console.error('\nMealShoppingList: FAILED —', err && err.message);
  process.exit(1);
});
