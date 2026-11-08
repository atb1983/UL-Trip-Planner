'use strict';

/**
 * gear-items-sheets.js — the Master Gear sheets mirror's pure row/header helpers.
 *
 * Extracted from server/rpc/gear-items.js (ESLint max-lines, AGENTS.md §4.2):
 * these read and write CSV rows and header lists only — no db handle, no lock,
 * no request state — so they are the half of the dual-store contract that can be
 * exercised on its own. The handler keeps the locked writers
 * (upsertRowToMasterGearSheet / setWeightTypeInMasterGearSheet) and imports
 * these.
 */

// ── Sheets Master Gear mirror helpers ─────────────────────────────────────
// The same dual-store contract as the delete path: the Gear Closet reads
// getGearLibraryFull → GearRepository → the 'sheets' collection, so adds,
// edits, and Worn/Consumable flips must land there too or they only survive
// until the next server fetch. Rows are CSV arrays aligned to the doc's
// header row; missing columns stay blank (mirroring GearRepository's own
// row-aligned writes).

// Header-key comparison for every sheets/CSV read below: lowercase, then strip
// everything that is not a letter or digit. The CSV interchange contract spells
// three columns with spaces ('Image URL', 'Best For Temp', 'Best For Activity')
// while the sheet library keys them space-free ('imageUrl', 'bestForTemp',
// 'bestForActivity'); an exact lowercase match found none of them, so a gear
// item exported and re-imported came back with no image and both ratings reset
// to 'any' (user report). Normalizing here fixes every caller at once — the
// same files also accept spreadsheets whose headers are 'Image URL', 'image_url'
// or 'ImageURL'.
function normHeaderKey(header) {
  return String(header == null ? '' : header).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sheetHeaderIndexes(rows) {
  const headers = rows[0].map(normHeaderKey);
  const find = (keys) => headers.findIndex((header) => keys.includes(header));
  return {
    name: find(['item', 'name']),
    brand: find(['brand']),
    category: find(['category']),
    subcategory: find(['subcategory']),
    description: find(['description', 'desc']),
    imageUrl: find(['imageurl', 'img', 'image']),
    listSubtitle: find(['listsubtitle', 'displayname', 'display']),
    listTitle: find(['listtitle']),
    markedAsWeightType: find(['markedasweighttype']),
    price: find(['price']),
    quantity: find(['quantity']),
    unit: find(['unit']),
    url: find(['url']),
    bestForTemp: find(['bestfortemp', 'temperature']),
    bestForActivity: find(['bestforactivity', 'activity']),
    weight: find(['weight']),
    tags: find(['tags', 'tag']),
    // Backpack-as-gear spec columns (mirror GearRepository's own header
    // contract — without these, an edit/add round-trip silently dropped
    // isBackpack/capacityL/comfortWeightG from the closet's sheets library).
    isBackpack: find(['isbackpack']),
    capacityL: find(['capacityl']),
    comfortWeightG: find(['comfortweightg']),
  };
}

// Canonical server-side tag normalization — the SAME flatten/split/dedupe
// contract the gear dialog's _normalizeGearTags implements (kept in lockstep;
// each seam normalizes so a legacy ';'-joined or duplicated list can never
// survive a round-trip):
//   • Flattens array elements AND strings that still carry ';'/','-joined
//     values (the sheet mirror writes ';'-joined; CSV imports use ',').
//   • Trims, lowercases (mirrors the dialog's canonical lowercase form),
//     drops empty/'-' entries and dedupes — so a one-sided read split can
//     never surface the whole list as one opaque element that defeats
//     downstream dedupe (duplicated tags on the next save — user request).
function normalizeTags(raw) {
  const parts = [];
  const pushParts = (t) => {
    const s = String(t == null ? '' : t);
    if (s.indexOf(';') !== -1 || s.indexOf(',') !== -1) {
      s.split(/[;,]/).forEach((p) => parts.push(p));
    } else {
      parts.push(s);
    }
  };
  if (Array.isArray(raw)) raw.forEach(pushParts);
  else if (raw) pushParts(raw);
  const seen = new Set();
  const out = [];
  parts.forEach((t) => {
    const clean = String(t).trim().toLowerCase();
    if (!clean || clean === '-' || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  });
  return out;
}

function normalizeSheetWeightType(item) {
  if (item && item.markedAsWeightType != null) return item.markedAsWeightType;
  if (item && item.isWorn) return 1;
  if (item && item.isConsumable) return 2;
  return 0;
}

function parseSheetWeightType(value) {
  const numeric = parseInt(String(value == null ? '' : value), 10);
  if (!isNaN(numeric)) return numeric;
  const s = String(value == null ? '' : value).toLowerCase().trim();
  if (s === 'worn') return 1;
  if (s === 'consumable') return 2;
  return 0;
}

function itemToSheetRow(item, itemName, idx, columnCount) {
  const row = new Array(columnCount).fill('');
  const set = (col, value) => { if (col >= 0) row[col] = value; };
  set(idx.name, itemName);
  set(idx.brand, item.brand || '');
  set(idx.category, item.category || '');
  set(idx.subcategory, Array.isArray(item.subcategory) ? item.subcategory.join(';') : (item.subcategory ? String(item.subcategory) : ''));
  set(idx.description, item.description || item.desc || '');
  set(idx.imageUrl, item.imageUrl || item.imgUrl || '');
  set(idx.listSubtitle, item.listSubtitle || item.displayName || '');
  set(idx.listTitle, item.listTitle || '');
  set(idx.markedAsWeightType, normalizeSheetWeightType(item));
  set(idx.price, item.price || '');
  set(idx.quantity, item.quantity != null ? item.quantity : 1);
  set(idx.unit, item.unit || 'g');
  set(idx.url, item.url || '');
  set(idx.bestForTemp, item.bestForTemp || 'any');
  set(idx.bestForActivity, item.bestForActivity || 'any');
  set(idx.weight, item.weight != null ? item.weight : 0);
  set(idx.tags, Array.isArray(item.tags) ? item.tags.join(';') : (item.tags ? String(item.tags) : ''));
  // Backpack-as-gear: mirror the specs into their own columns so the
  // closet's sheets library keeps them across a save round-trip.
  set(idx.isBackpack, item.isBackpack === true ? '1' : '');
  set(idx.capacityL, item.capacityL != null ? String(item.capacityL) : '');
  set(idx.comfortWeightG, item.comfortWeightG != null ? String(item.comfortWeightG) : '');
  return row;
}

// Canonical Master Gear header ROW used when a user has no sheets doc yet —
// mirrors the fallback header GearRepository.addGearItem creates so a
// mirrored row stays readable by getGearLibraryFull (which locates columns
// by name). It is a 2D array (rows[0] = header row), matching the shape
// sheetHeaderIndexes expects.
const MASTER_GEAR_HEADERS = [[
  'brand', 'category', 'description', 'imageUrl', 'item', 'listSubtitle',
  'listTitle', 'markedAsWeightType', 'price', 'quantity', 'unit', 'url',
  'bestForTemp', 'bestForActivity', 'weight', 'tags', 'subcategory',
  // Backpack-as-gear spec columns (kept in lockstep with the RPC mirror +
  // GearRepository's own findIdxOrCreate default names).
  'isBackpack', 'capacityL', 'comfortWeightG',
]];

// Build a normalized item object (the shape upsertRowToMasterGearSheet /
// itemToSheetRow expects) from a raw seed row + its header list. Header
// lookup is case-insensitive so arbitrary CSV seeds (ImportDialog) map onto
// the canonical sheet columns even when the file uses different casing.
// Used by seedCategoryServer's sheets mirror — the default-gear import must
// land in the sheets Master Gear library the Gear Closet reads, not only in
// 'gear_items' (dual-store contract, same as add/edit/delete/importGearBatch).
function seedRowToSheetItem(headers, row, itemName) {
  const find = (keys) => {
    for (let i = 0; i < headers.length && i < row.length; i += 1) {
      const h = normHeaderKey(headers[i]);
      if (keys.includes(h)) {
        const v = row[i];
        return (v === null || v === undefined) ? '' : v;
      }
    }
    return '';
  };
  return {
    name: itemName,
    item: itemName,
    brand: find(['brand']),
    category: find(['category']),
    subcategory: find(['subcategory', 'sub']),
    description: find(['description', 'desc']),
    imageUrl: find(['imageurl', 'imgurl', 'image', 'img']),
    listSubtitle: find(['listsubtitle', 'displayname', 'display']),
    listTitle: find(['listtitle']),
    markedAsWeightType: parseSheetWeightType(find(['markedasweighttype', 'weighttype'])),
    price: find(['price']),
    quantity: parseInt(String(find(['quantity'])), 10) || 1,
    unit: find(['unit']) || 'g',
    url: find(['url']),
    bestForTemp: find(['bestfortemp', 'bestfortemperature', 'temperature']) || 'any',
    bestForActivity: find(['bestforactivity', 'activity']) || 'any',
    weight: parseFloat(String(find(['weight']))) || 0,
    tags: find(['tags', 'tag']),
    // Backpack-as-gear specs: both the sheet library and the CSV carry these
    // columns, but this mapper never read them, so an owned pack came back as an
    // ordinary item with its capacity and comfort weight gone.
    isBackpack: (() => {
      const raw = String(find(['isbackpack'])).trim();
      return raw === '1' || /^true$/i.test(raw);
    })(),
    capacityL: (() => {
      const n = parseFloat(String(find(['capacityl'])));
      return Number.isFinite(n) ? n : null;
    })(),
    comfortWeightG: (() => {
      const n = parseFloat(String(find(['comfortweightg'])));
      return Number.isFinite(n) ? n : null;
    })(),
  };
}

module.exports = {
  MASTER_GEAR_HEADERS,
  itemToSheetRow,
  normHeaderKey,
  normalizeSheetWeightType,
  normalizeTags,
  parseSheetWeightType,
  seedRowToSheetItem,
  sheetHeaderIndexes,
};
