/**
 * MealShoppingList.mjs — the ONE derivation of "what this trip's picks need,
 * and what is still to buy".
 * ============================================================================
 *
 * WHY THIS EXISTS
 * ---------------
 * The shopping list is DERIVED, never stored. It is the ingredient lines of the
 * meals the trip carries, scaled by the servings the trip carries, deduped by
 * the store's own `normalizeItemKey`, and then merged with the lines the user
 * added by hand (`extras`). Only the two USER DECISIONS are persisted — owned
 * (`getPantry`) and added (`getExtras`) — so adding or removing a meal changes
 * the list the next time it is derived, with no migration and no stale copy.
 *
 * The arithmetic answers one question, and every surface that asks it must get
 * the same answer: the panel renders the list, and the full widget's dashboard
 * mode states how many items are still to buy. Two implementations would be two
 * answers to "how many do I still need" — the exact disagreement the derived
 * list exists to prevent — so the derivation lives here and each caller supplies
 * only what IT knows (the locale-aware meal names and ingredient lines, and the
 * store's per-trip maps).
 *
 * NOTHING HERE RENDERS AND NOTHING HERE STORES. The panel's markup, the "I own
 * this" writes, the aisle NAMES (they are translated) — all of that belongs to
 * the caller. This module is pure: same inputs, same rows, no `window`, no
 * storage. It does own which aisle an item belongs to (`aisleOf`), because the
 * panel groups by aisle and the dashboard lists the same items under an icon:
 * two classifiers would draw two answers for one bottle of oil.
 *
 * The two functions the callers share beyond the list itself are the ingredient
 * line reader and its formatter. `parseIngredient` is also the shape the
 * catalog's carried-weight guard parses with, so an ingredient line means one
 * thing across the app.
 */

// Units an ingredient line can lead with. A line whose second token is not one
// of these keeps its words (`2 eggs`) instead of being read as "2 × eggs" with a
// bogus unit. Deliberately a vocabulary and not a dictionary: the unit is only
// ever echoed back next to a number, never converted here.
var UNITS = {
  g: 1, gr: 1, gram: 1, grams: 1, kg: 1, mg: 1, ml: 1, l: 1, lt: 1, litre: 1, liter: 1,
  tbsp: 1, tsp: 1, cup: 1, cups: 1, oz: 1, lb: 1, handful: 1, handfuls: 1, pinch: 1, pinches: 1,
  clove: 1, cloves: 1, can: 1, cans: 1, tin: 1, tins: 1, slice: 1, slices: 1, packet: 1, packets: 1,
  sachet: 1, sachets: 1, piece: 1, pieces: 1, scoop: 1, scoops: 1, sheet: 1, sheets: 1, sprig: 1, sprigs: 1,
};

/**
 * "3 tbsp chia seeds" → `{ qty: 3, unit: 'tbsp', name: 'chia seeds' }`.
 * Null when the line does not start with a number ("Salt to taste"): those
 * lines are listed once, unscaled, which is what they mean.
 */
export function parseIngredient(line) {
  var text = String(line || '').trim();
  var m = /^(\d+(?:[.,]\d+)?)\s+([^\s]+)\s+(.*)$/.exec(text);
  if (!m) return null;
  var qty = Number(String(m[1]).replace(',', '.'));
  if (!isFinite(qty) || qty <= 0) return null;
  var unit = String(m[2] || '').toLowerCase();
  if (!UNITS[unit]) return null;
  var name = String(m[3] || '').trim();
  if (!name) return null;
  return { qty: qty, unit: unit, name: name };
}

/** 3 → "3", 1.5 → "1.5", 0.333 → "0.33": no trailing zeros, no float noise. */
export function fmtQty(n) {
  var v = Math.round((Number(n) || 0) * 100) / 100;
  return String(v);
}

/**
 * Every ingredient line this trip's picks imply, deduped by normalised key and
 * **scaled by the servings the trip carries**. Two servings of a meal need twice
 * the oats; three days of the same meal need three times.
 *
 * The KEY stays the first raw line's normalised text (the same key the pantry
 * and shopping maps already store), so an "I own this" flag set before scaling
 * existed still matches. Only the DISPLAY label changes.
 *
 * Order is first-seen, which follows the slot order of the callers' picks — so
 * the list reads breakfast → trail → dinner rather than in library order.
 *
 * @param {Object} opts
 * @param {Object} opts.chosen — `{ [mealId]: servings }`, the trip's picks
 * @param {Function} opts.mealById — `(id) => meal|null`
 * @param {Function} opts.ingredientLines — `(meal) => string[]`, locale-aware
 * @param {Function} opts.mealName — `(meal) => string`, the name shown per row
 * @param {Object=} opts.extras — the trip's hand-added lines
 *   (`{ [key]: { label, meal } }`, the store's `getExtras` shape)
 * @param {Function=} opts.normalizeItemKey — the store's own key normaliser;
 *   omit only in a host that has no store, and the local lowercase fallback is
 *   used (the same fallback the panel used before this extraction).
 * @returns {Array<{key: string, label: string, name: string, meal: string,
 *   qty: number, unit: string, parsed: ?Object, extra?: boolean}>}
 */
export function deriveShoppingItems(opts) {
  var o = opts && typeof opts === 'object' ? opts : {};
  var chosen = o.chosen && typeof o.chosen === 'object' ? o.chosen : {};
  var mealById = typeof o.mealById === 'function' ? o.mealById : null;
  var ingredientLines = typeof o.ingredientLines === 'function' ? o.ingredientLines : null;
  var mealName = typeof o.mealName === 'function' ? o.mealName : null;
  var extras = o.extras && typeof o.extras === 'object' ? o.extras : {};
  var normalizeItemKey = typeof o.normalizeItemKey === 'function' ? o.normalizeItemKey : null;
  if (!mealById || !ingredientLines || !mealName) return [];

  function keyOf(raw) {
    try {
      return normalizeItemKey ? normalizeItemKey(raw) : String(raw || '').toLowerCase();
    } catch (_) {
      return String(raw || '').toLowerCase();
    }
  }

  var out = [];
  var byKey = {};
  var ids = Object.keys(chosen);
  for (var i = 0; i < ids.length; i++) {
    var meal = null;
    try { meal = mealById(ids[i]); } catch (_) { meal = null; }
    if (!meal) continue;
    var servings = Math.max(1, Math.round(Number(chosen[ids[i]]) || 1));
    var lines = [];
    try { lines = ingredientLines(meal) || []; } catch (_) { lines = []; }
    var name = '';
    try { name = String(mealName(meal) || ''); } catch (_) { name = ''; }
    for (var j = 0; j < lines.length; j++) {
      var raw = String(lines[j] || '').trim();
      if (!raw) continue;
      var key = keyOf(raw);
      if (!key) continue;
      var parsed = parseIngredient(raw);
      var hit = byKey[key];
      if (!hit) {
        hit = { key: key, meal: name, qty: 0, unit: '', name: raw, parsed: parsed };
        byKey[key] = hit;
        out.push(hit);
      }
      if (!hit.parsed) continue;
      hit.qty += hit.parsed.qty * servings;
    }
  }
  for (var k = 0; k < out.length; k++) {
    var it = out[k];
    it.label = it.parsed && it.qty > 0
      ? fmtQty(it.qty) + ' ' + it.parsed.unit + ' ' + it.parsed.name
      : it.name;
  }
  // …then the lines no meal named: added by hand or by an imported list. They
  // are ordinary items from here on — same checkbox, same aisles, same shelf —
  // so this is the ONE place that has to know they exist. A line that duplicates
  // a meal's ingredient joins that row instead of printing twice under two
  // different headings.
  var seen = {};
  for (var s = 0; s < out.length; s++) seen[out[s].key] = true;
  var extraKeys = Object.keys(extras);
  for (var x = 0; x < extraKeys.length; x++) {
    var xk = extraKeys[x];
    if (!xk || seen[xk]) continue;
    var rec = extras[xk] && typeof extras[xk] === 'object' ? extras[xk] : {};
    var xLabel = String(rec.label || xk);
    out.push({
      key: xk,
      label: xLabel,
      name: xLabel,
      meal: String(rec.meal || ''),
      qty: 0,
      unit: '',
      parsed: null,
      extra: true,
    });
  }
  return out;
}

/**
 * How the list splits: everything, still to buy, already on the shelf.
 *
 * ONE count for both surfaces — the panel's tab badge and segmented control, and
 * the widget's "To buy" stat — so a number in a tab cannot disagree with the
 * number beside it. Ownership is the shelf and nothing else: an item is bought
 * when the pantry names its key (`setPantryItem`), which is why "to buy" is
 * literally "the items the map does not name".
 *
 * @param {Array} items — `deriveShoppingItems` output
 * @param {Object=} pantry — `{ [itemKey]: true }` for this trip
 * @returns {{total: number, toBuy: number, owned: number}}
 */
export function countToBuy(items, pantry) {
  var list = Array.isArray(items) ? items : [];
  var shelf = pantry && typeof pantry === 'object' ? pantry : {};
  var owned = 0;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it && it.key && shelf[it.key]) owned++;
  }
  return { total: list.length, toBuy: list.length - owned, owned: owned };
}

// ── Aisles ────────────────────────────────────────────────────────────────
// Which aisle of the shop an ingredient line belongs to, and the glyph that
// stands for it. The panel groups the list by aisle and the dashboard lists
// the same items with an icon, so the classification lives here: "oats is dry
// goods" must not be answered twice, and a new rule reaches both surfaces.
//
// The NAME of each aisle is NOT here — it is translated, and translating
// belongs to whichever caller paints it.

/** The order a shopper walks the shop in. */
export var AISLE_ORDER = ['produce', 'protein', 'dairy', 'bakery', 'pantry', 'other'];

/** Decorative glyph per aisle (`other` is also the fallback). */
export var AISLE_ICON = {
  produce: '\u{1F96C}',
  protein: '\u{1F357}',
  dairy: '\u{1F9C0}',
  bakery: '\u{1F956}',
  pantry: '\u{1F96B}',
  other: '\u{1F6D2}',
};

// First match wins, in the order the words are most specific (a "pepper" is
// produce before it is a spice) — the rule list is the whole classifier, and a
// line that matches nothing is "other" rather than guessed at.
var AISLE_RULES = [
  ['produce', /apple|banana|berr|carrot|onion|garlic|lettuce|spinach|tomato|potato|lemon|lime|pepper|avocado|fruit|veg|mushroom|cucumber|herb/],
  ['protein', /tuna|chicken|beef|pork|jerky|sausage|salmon|fish|egg|tofu|beans|lentil|chickpea/],
  ['dairy', /milk|cheese|yogurt|yoghurt|butter|cream/],
  ['bakery', /bread|tortilla|wrap|bagel|pita|bun|cracker/],
  ['pantry', /rice|pasta|oat|couscous|noodle|nut|seed|honey|oil|sauce|spice|flour|sugar|miso|chia|coconut|chocolate|coffee|tea|salt|stock|powder/],
];

/**
 * The aisle an ingredient line is bought in — always one of `AISLE_ORDER`.
 *
 * @param {string} label — the item's name as the list states it ("210 g oats")
 * @returns {string} aisle key
 */
export function aisleOf(label) {
  var text = String(label || '').toLowerCase();
  for (var i = 0; i < AISLE_RULES.length; i++) {
    if (AISLE_RULES[i][1].test(text)) return AISLE_RULES[i][0];
  }
  return 'other';
}
