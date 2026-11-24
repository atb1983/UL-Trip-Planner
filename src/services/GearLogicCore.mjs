/**
 * GearLogicCore.mjs — Pure business-logic module for the Gear Logic Manager.
 *
 * Contains ONLY data-processing helpers: temperature label normalisation,
 * temp-range lookups, rule sorting, and unique-item extraction.
 *
 * NO UI HTML generation, NO CSS color/style maps, NO template literals.
 *
 * PURE WITH RESPECT TO STORAGE: this module reads no localStorage key and
 * writes none. In particular it does NOT read `td_gear_worn_state` — the pack
 * owns that key (`audit:gear-storage-ownership`), and the Counts-As question
 * that key answers is injected from the widget layer via
 * `computePackWeightSummary(items, packed, { resolveCountsAs })` rather than
 * resolved here. That is why the classifier is a PARAMETER and not an import.
 *
 * It DOES attach `window.GearLogicCore` (bottom of file) for the surfaces that
 * reach it as classic includes. Earlier revisions of this header claimed there
 * was no attachment and "no legacy consumers"; both were false and the comment
 * outlived them, so the bridge is documented here instead of denied.
 *
 * Located in:
 *   - src/services/GearLogicCore.mjs
 */

// ═══════════════════════════════════════════════════════════════════════════
// 1. Temperature label normalisation
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Normalize a temperature label string to a comparable key.
 * "15–18°C" → "15_18c", ">18º" → ">18", "<0°C" → "<0c"
 */
function normalizeTempLabel(lbl) {
  if (!lbl) return '';
  return lbl.toString()
    .toLowerCase()
    .replace(/°c|°|º|c/g, '')
    .replace(/–|-/g, '_')
    .replace(/\s+/g, '')
    .trim();
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Temperature ranges (lazy-init from globalThis or defaults)
// ═══════════════════════════════════════════════════════════════════════════

var _tempRanges = null;

function _initTempRanges() {
  _tempRanges = (typeof globalThis !== 'undefined' && globalThis.UNIFIED_TEMP_RANGES) || [
    { val: "any", label: "ANY TEMP (default)", i: "🌡️", enabled: true },
    { val: "gt18", label: ">20°C", i: "🔥", enabled: true },
    { val: "range18_20", label: "18–20°C", i: "🌞", enabled: true },
    { val: "range15_18", label: "15–18°C", i: "☀️", enabled: true },
    { val: "range12_15", label: "12–15°C", i: "🍃", enabled: true },
    { val: "range8_12", label: "8–12°C", i: "🌤️", enabled: true },
    { val: "range5_8", label: "5–8°C", i: "🥶", enabled: true },
    { val: "range2_5", label: "2–5°C", i: "❄️", enabled: true },
    { val: "range0_2", label: "0–2°C", i: "🧊", enabled: true },
    { val: "lt0", label: "<0°C", i: "🏔️", enabled: true }
  ];
}

/**
 * Resolve a temperature label to its canonical value key.
 * "5–8°C" → "range5_8", ">18º" → "gt18", "<0°C" → "lt0"
 */
function getTempValueFromLabel(label) {
  if (!_tempRanges) _initTempRanges();
  const normLabel = normalizeTempLabel(label);
  const match = _tempRanges.find(function (tr) {
    if (normLabel.includes('any')) return tr.val === 'any';
    if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
    if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
    return normalizeTempLabel(tr.label) === normLabel;
  });
  return match ? match.val : 'any';
}

/**
 * Resolve a temperature label to its icon emoji.
 * "5–8°C" → "🥶", ">18º" → "🔥"
 */
function getTempIconFromLabel(label) {
  if (!_tempRanges) _initTempRanges();
  const normLabel = normalizeTempLabel(label);
  const match = _tempRanges.find(function (tr) {
    if (normLabel.includes('any')) return tr.val === 'any';
    if (normLabel.includes('>18') || normLabel.includes('gt18')) return tr.val === 'gt18';
    if (normLabel.includes('<0') || normLabel.includes('lt0')) return tr.val === 'lt0';
    return normalizeTempLabel(tr.label) === normLabel;
  });
  return match ? match.i : '🌡️';
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. Data extraction
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Extract unique item names from a column across a set of rules.
 * Splits on " + ", ", ", and " or " delimiters.
 *
 * @param {string} key - Column key (e.g. 'active', 'pad', 'shell')
 * @param {string} [overrideKey] - Override key (defaults to key)
 * @param {Array<Object>} rulesList - Array of rule objects
 * @returns {Array<string>} Sorted array of unique item names
 */
function getUniqueItemsForCol(key, overrideKey, rulesList) {
  if (!overrideKey) overrideKey = key;
  if (!rulesList) return [];
  var items = new Set();
  rulesList.forEach(function (r) {
    var val = r[key] || '';
    var overriddenVal = r.override && r.override[overrideKey] ? r.override[overrideKey] : null;
    var activeVal = (overriddenVal || val).replace(/<[^>]*>?/gm, '').trim();
    if (activeVal && activeVal !== "-") {
      activeVal.split(/(?:\s*\+\s*|\s*,\s*|\s+or\s+)/).forEach(function (token) {
        var trimmed = token.trim();
        if (trimmed) items.add(trimmed);
      });
    }
  });
  return Array.from(items).sort();
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. Sort functions
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Sort clothing rules: descending by temperature, then by activity name.
 * Returns a new sorted array (does not mutate input).
 *
 * @param {Array<Object>} rules - Clothing rules array
 * @returns {Array<Object>} Sorted copy
 */
function sortRules(rules) {
  return rules.slice().sort(function (a, b) {
    var tempValA = parseFloat(getTempValueFromLabel(a.temp));
    var tempValB = parseFloat(getTempValueFromLabel(b.temp));
    if (a.temp === '<0º') tempValA = -1;
    if (b.temp === '<0º') tempValB = -1;
    var tA = isNaN(tempValA) ? -999 : tempValA;
    var tB = isNaN(tempValB) ? -999 : tempValB;
    if (tA !== tB) return tB - tA; // Descending (highest temp first)
    var actA = (a.activity || '').toLowerCase();
    var actB = (b.activity || '').toLowerCase();
    return actA.localeCompare(actB);
  });
}

/**
 * Sort sleep rules: by mode (ultralight vs comfort), then by temperature ascending.
 * Returns a new sorted array (does not mutate input).
 *
 * @param {Array<Object>} sleepRules - Sleep rules array
 * @returns {Array<Object>} Sorted copy
 */
function sortSleepRules(sleepRules) {
  return sleepRules.slice().sort(function (a, b) {
    var modeA = (a.loadout || '').toLowerCase();
    var modeB = (b.loadout || '').toLowerCase();
    if (modeA !== modeB) return modeA.localeCompare(modeB);
    var tempValA = parseFloat(getTempValueFromLabel(a.temp));
    var tempValB = parseFloat(getTempValueFromLabel(b.temp));
    if (a.temp === '<0º') tempValA = -1;
    if (b.temp === '<0º') tempValB = -1;
    var tA = isNaN(tempValA) ? -999 : tempValA;
    var tB = isNaN(tempValB) ? -999 : tempValB;
    return tA - tB; // Ascending (coldest first)
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. Pack weight aggregation
// ═══════════════════════════════════════════════════════════════════════════

/**
 * The two ultralight targets — ONE home for both numbers, because they measure
 * different quantities and surfaces that compare different quantities under
 * the same "UL target" label contradict each other:
 *
 *  - UL_TARGET_GRAMS (5.0 kg): TOTAL packed weight (carry + worn +
 *    consumables). Used by computePackWeightSummary, so the Pack Weight cards
 *    and the AT inspector's weight card.
 *  - UL_BASE_TARGET_GRAMS (4.5 kg): BASE PACK WEIGHT — carry only, worn and
 *    consumables excluded. Used by the Gear Weight side card's BPW hero.
 *
 * They are not interchangeable: a pack can be under the 4.5 kg base target and
 * over the 5.0 kg total target at the same time (worn + consumables weigh more
 * than 0.5 kg), which is why each surface must name the quantity it measures.
 */
var UL_TARGET_GRAMS = 5000;
var UL_BASE_TARGET_GRAMS = 4500;

/**
 * Canonical gear-name key. Two names that differ only by case, punctuation or a
 * decoration suffix are the SAME item for packing purposes
 * ('Puffy Jacket 🧥' ≡ 'Puffy Jacket'), which is why the packed map has to be
 * read through this key and never by raw name: the checklist stores the name an
 * item was packed under, while a weight surface may be listing the item's twin
 * name.
 *
 * It MUST stay identical to the checklist key rule the pack owns
 * (`GearPackCore._normGearName`); src/views/widgets/GearPackCore.tests.js pins
 * the two against a shared corpus so they cannot drift apart silently.
 */
function gearNameKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** { [gearNameKey]: true } index of the true entries in a packed map. */
function packedKeySet(packedMap) {
  var set = {};
  var map = packedMap || {};
  for (var k in map) {
    if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
    if (map[k] !== true) continue;
    var key = gearNameKey(k);
    if (key) set[key] = true;
  }
  return set;
}

/**
 * Canonical ITEM-ONLY Counts-As normalizer: the three weight buckets out of the
 * fields a single gear item carries on its own (`weightType` / `markedAsWeightType`
 * numeric flags, or the `isWorn` / `isConsumable` booleans a plan emits).
 *
 * This is the DEFAULT classifier, and it is the ONLY copy of these four branches
 * allowed to exist in the services layer — it is the same precedence
 * GearPackCore._wtType states, kept here so this service stays usable with no
 * widget present.
 *
 * IT IS NOT THE PACK'S ANSWER. A closet row frequently states nothing at all:
 * a Clothing `Static` (insulation) layer, a base layer, a pair of socks — all
 * worn, none of them saying so. Reading only these fields put every one of them
 * in the CARRY bucket, which is how a puffy jacket you are wearing inflated the
 * Base Pack Weight and got named "Heaviest carry". A row that says nothing is
 * a question for the pack's layer classifier, not a declaration of carry.
 *
 * @param {Object} item
 * @returns {'worn'|'consumable'|'carry'|''} '' = the item states nothing
 */
function itemCountsAs(item) {
  var t = ((item && (item.weightType || item.markedAsWeightType)) || '').toString().toLowerCase();
  // Three spellings of the same two answers, and all three are real: the
  // numeric closet flags (server normalizeSheetWeightType), and the WORDS —
  // which are what the pack's own Counts-As cycle WRITES into `weightType`
  // (`_setCountsAs` persists 'carry' / 'worn' / 'consumable'). Handling only
  // the numbers is how this service came to answer CARRY for a row the user
  // had personally set to worn, while the row beside it in the same list said
  // Worn. GearPackCore._wtType already answers all three.
  if (t === '1' || t === 'worn') return 'worn';
  if (t === '2' || t === 'consumable') return 'consumable';
  // Any OTHER non-empty value ('carry', 'base', 'wear') is the item DECLARING
  // carry — which outranks the booleans, hence the early return rather than
  // falling through to them.
  if (t) return 'carry';
  if (item && item.isWorn === true) return 'worn';
  if (item && item.isConsumable === true) return 'consumable';
  return '';
}

/**
 * Compute pack weight summary from gear items and a packed-status map.
 *
 * @param {Array<Object>} items - Gear items (from totalList / window.lastApiResult.totalList).
 *   MUST keep the item's classification fields (`category`, `subcategory`,
 *   `layer`, `weightType`, …) — a caller that projects the row down to
 *   `{name, weight}` has already thrown away the only evidence there is.
 * @param {Object} packedMap - { [itemName]: true } lookup of packed items
 * @param {{ resolveCountsAs?: (name: string, item: Object) => 'worn'|'consumable'|'carry' }} [opts] -
 *   `resolveCountsAs` is the pack's ONE classifier
 *   (`GearPackCore._rowCountsAs`) INJECTED by the widget-layer caller. It is
 *   injected rather than imported on purpose: this module is the services layer,
 *   it is loaded before any widget (index-shell.html:1734 vs 2020), and the
 *   resolver reads `td_gear_worn_state` — which `audit:gear-storage-ownership`
 *   attributes to GearPackCore alone, so touching that key from here is a hard
 *   gate failure, not a style note. Dependency inversion: the services layer
 *   states the question, the widget layer supplies the answer.
 *   Omitted → `itemCountsAs`, the item-only fallback above.
 * `carryCount` exists because a ZERO carry weight has two very different
 * causes and the surfaces advise differently: no carry-classified row is packed
 * at all (nothing to weigh yet), or carry rows ARE packed and none of them
 * carries a weight (a placeholder written without a `wt`, a closet row with no
 * grams entered). "Only worn / consumable gear packed" is false in the second
 * case — measured on a pack of twelve packed placeholders, which is the report
 * that added this field.
 *
 * @returns {{ carryWt: number, wornWt: number, consWt: number, totalWt: number,
 *             carryCount: number, packedCount: number, totalCount: number, over: number,
 *             delta: number, pct: number }}
 */
function computePackWeightSummary(items, packedMap, opts) {
  opts = opts || {};
  var resolveCountsAs = typeof opts.resolveCountsAs === 'function' ? opts.resolveCountsAs : null;
  if (!items || !Array.isArray(items)) {
    return { carryWt: 0, wornWt: 0, consWt: 0, totalWt: 0, carryCount: 0, packedCount: 0, totalCount: 0, over: 0, delta: -UL_TARGET_GRAMS, pct: 0 };
  }
  // Packed state is read through the canonical name key (audit O4): the
  // checklist keys by the name the item was packed under, so an emoji/case/
  // punctuation twin on the item list used to read as unpacked here while the
  // checklist row showed ticked.
  var packedKeys = packedKeySet(packedMap);
  var carryWt = 0, wornWt = 0, consWt = 0;
  var carryCount = 0;
  var packedCount = 0;
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (!item) continue;
    var name = item.name || item.item || '';
    if (!name) continue;
    if (packedKeys[gearNameKey(name)] !== true) continue;
    var wt = item.weight != null ? Number(item.weight) : 0;
    var countsAs = resolveCountsAs ? resolveCountsAs(name, item) : itemCountsAs(item);
    if (!countsAs || (countsAs !== 'worn' && countsAs !== 'consumable')) countsAs = 'carry';
    if (countsAs === 'worn') wornWt += wt;
    else if (countsAs === 'consumable') consWt += wt;
    else { carryWt += wt; carryCount++; }
    packedCount++;
  }
  var totalWt = carryWt + wornWt + consWt;
  var delta = totalWt - UL_TARGET_GRAMS;
  var over = Math.max(0, delta);
  var pct = Math.min(150, Math.round((totalWt / UL_TARGET_GRAMS) * 100));
  return {
    carryWt: carryWt,
    wornWt: wornWt,
    consWt: consWt,
    totalWt: totalWt,
    carryCount: carryCount,
    packedCount: packedCount,
    totalCount: items.length,
    over: over,
    delta: delta,
    pct: pct
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. Public API — GearLogicCore object
// ═══════════════════════════════════════════════════════════════════════════

export const GearLogicCore = {
  // Temperature
  normalizeTempLabel: normalizeTempLabel,
  getTempValueFromLabel: getTempValueFromLabel,
  getTempIconFromLabel: getTempIconFromLabel,

  // Data extraction
  getUniqueItemsForCol: getUniqueItemsForCol,

  // Sort
  sortRules: sortRules,
  sortSleepRules: sortSleepRules,

  // Pack weight
  computePackWeightSummary: computePackWeightSummary,
  gearNameKey: gearNameKey,
  // The item-only fallback classifier, exported so a caller can SEE which
  // answer it is about to get (and assert on it) rather than inferring it from
  // the absence of an injected resolver. The pack's full resolver
  // (GearPackCore._rowCountsAs) is NOT re-exported here and must not be: this
  // module must not hold a reference to the widget layer or to the worn-state
  // key that layer owns.
  itemCountsAs: itemCountsAs,

  // Targets (see the block above for which quantity each one measures)
  UL_TARGET_GRAMS: UL_TARGET_GRAMS,
  UL_BASE_TARGET_GRAMS: UL_BASE_TARGET_GRAMS,
};

// ═══════════════════════════════════════════════════════════════════════════
// 7. Window bridge — GAS-include consumers access via window.GearLogicCore
// ═══════════════════════════════════════════════════════════════════════════

if (typeof window !== 'undefined') {
  window.GearLogicCore = GearLogicCore;
}

