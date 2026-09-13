/**
 * GearLogicCore.mjs — Pure business-logic module for the Gear Logic Manager.
 *
 * Contains ONLY data-processing helpers: temperature label normalisation,
 * temp-range lookups, rule sorting, and unique-item extraction.
 *
 * NO UI HTML generation, NO CSS color/style maps, NO window.global* calls,
 * NO template literals. This is a data layer — the UI panel calls these
 * functions and handles its own rendering.
 *
 * Pure module: consumers import { GearLogicCore } — no window/globalThis
 * attachment (the app has no legacy consumers).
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
    { val: 'any',        label: 'ANY TEMP (default)', i: '🌡️' },
    { val: 'gt18',       label: '>18º',               i: '🔥' },
    { val: 'range15_18', label: '15–18°C',             i: '☀️' },
    { val: 'range12_15', label: '12–15°C',             i: '🍃' },
    { val: 'range8_12',  label: '8–12°C',              i: '🌤️' },
    { val: 'range5_8',   label: '5–8°C',               i: '🥶' },
    { val: 'range2_5',   label: '2–5°C',               i: '❄️' },
    { val: 'range0_2',   label: '0–2°C',               i: '🧊' },
    { val: 'lt0',        label: '<0°C',                i: '🏔️' }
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
 * Compute pack weight summary from gear items and a packed-status map.
 *
 * @param {Array<Object>} items - Gear items (from totalList / window.lastApiResult.totalList)
 * @param {Object} packedMap - { [itemName]: true } lookup of packed items
 * @returns {{ carryWt: number, wornWt: number, consWt: number, totalWt: number,
 *             packedCount: number, totalCount: number, over: number, delta: number, pct: number }}
 */
function computePackWeightSummary(items, packedMap) {
  if (!items || !Array.isArray(items)) {
    return { carryWt: 0, wornWt: 0, consWt: 0, totalWt: 0, packedCount: 0, totalCount: 0, over: 0, delta: -UL_TARGET_GRAMS, pct: 0 };
  }
  // Packed state is read through the canonical name key (audit O4): the
  // checklist keys by the name the item was packed under, so an emoji/case/
  // punctuation twin on the item list used to read as unpacked here while the
  // checklist row showed ticked.
  var packedKeys = packedKeySet(packedMap);
  var carryWt = 0, wornWt = 0, consWt = 0;
  var packedCount = 0;
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (!item) continue;
    var name = item.name || item.item || '';
    if (!name) continue;
    if (packedKeys[gearNameKey(name)] !== true) continue;
    var wt = item.weight != null ? Number(item.weight) : 0;
    var wtType = (item.weightType || item.markedAsWeightType || '').toString().toLowerCase();
    if (wtType === '1') wtType = 'worn';
    else if (wtType === '2') wtType = 'consumable';
    else if (!wtType && item.isWorn === true) wtType = 'worn';
    else if (!wtType && item.isConsumable === true) wtType = 'consumable';
    if (wtType === 'worn') wornWt += wt;
    else if (wtType === 'consumable') consWt += wt;
    else carryWt += wt;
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

