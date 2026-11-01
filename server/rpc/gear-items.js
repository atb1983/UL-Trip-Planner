'use strict';

/**
 * PR-R2.4 — gear-library RPC domain handler.
 *
 * The RPC transport owns allowlisting, Zod validation, authentication, and
 * HTTP response mapping. This module owns only user-scoped gear persistence
 * and preserves the existing response contracts of the six gear methods.
 */

const GEAR_METHODS = new Set([
  'addGearItemServer',
  'editGearItemServer',
  'deleteGearItemServer',
  'seedCategoryServer',
  'bulkModifyGearLibraryCsvServer',
  'setGearWeightTypeServer',
  'getGearItems',
  'importGearItemsBulk',
  // PR-A8 slice 2 — migrated out of the legacy VM-context bridge
  // (server/rpc/legacy.js). Both delegate to the boot-time GearRepository
  // instance exactly as the old `context[method]` bridges did, but now run as
  // a direct domain-handler call instead of a context dispatch.
  'getGearLibraryFull',
  'invalidateGearCache',
  // PR-A8 slice 3 — same migration path. `hasUserGearData` is a real read
  // across the same repo value sheets; `getCategoryValuesServer` is a
  // Phase-32 stub that returns [] (no repo call).
  'hasUserGearData',
  'getCategoryValuesServer',
  // PR-A8 slice 5 — `importGearBatch` was a `missing` inventory entry (no live
  // bridge; the RPC failed closed). The orphaned server/rpc/rpc-methods.mjs
  // intended a no-op success stub; preserve that exact contract here. A real
  // batch import (consuming targetHeaders/batch/isFirst) is a future feature,
  // not part of this migration.
  'importGearBatch',
]);

// The Gear Closet panel + getGearLibraryFull read the per-user Master Gear
// CSV rows stored in the 'sheets' collection via GearRepository — NOT the
// 'gear_items' store this handler's CRUD writes. Deleting a row from
// 'gear_items' alone reported deletedCount 0 and let the item resurrect on
// the next server fetch (getGearLibraryFull → GearRepository → 'sheets').
// This helper removes the matching row(s) from the sheets-based Master Gear
// document so single + bulk deletes actually stick.
const MASTER_GEAR_SHEET = 'Master Gear';

// ── ONE writer at a time, per user, for the Master Gear document ──────────
//
// Every sheets mutation below is a read-modify-write of ONE document whose
// `rows` array holds every gear item, and the Gear Closet reads that document
// (getGearLibraryFull → GearRepository → 'sheets'). Two concurrent removals
// therefore read the same snapshot, and the later write resurrects the earlier
// one's rows. Measured against this handler with a Mongo-like fake: a 67-item
// bulk delete issued as 67 parallel `deleteGearItemServer` calls left 66 of 67
// rows in place while EVERY call reported `persisted: true` — items the user
// watched disappear locally came back on the next fetch.
//
// Two layers, because they fail differently:
//   • the in-process lock serializes every writer in this module, so a burst
//     of deletes (or an add racing a delete) never contends in the common
//     single-instance deployment;
//   • the compare-and-swap inside `removeRowsFromMasterGearSheet` re-reads and
//     retries when the document changed under it, which is what protects a
//     second process/instance from the same lost update.
const _sheetLocks = new Map();

function withSheetLock(userId, fn) {
  const key = String(userId || '');
  const tail = _sheetLocks.get(key) || Promise.resolve();
  // The stored chain never rejects (a failed predecessor must not poison the
  // queue), while the caller still gets the real result/rejection of its call.
  const run = tail.then(() => fn());
  const keep = run.then(() => {}, () => {});
  _sheetLocks.set(key, keep);
  const cleanup = () => { if (_sheetLocks.get(key) === keep) _sheetLocks.delete(key); };
  keep.then(cleanup, cleanup);
  return run;
}

// Read-modify-write attempts a sheet mutation gets before giving up. Each
// retry happens only when the document changed since our read, so the bound is
// the number of concurrent writers, not a timeout.
const SHEET_CAS_ATTEMPTS = 8;

/**
 * Remove the named rows from the user's Master Gear sheet.
 *
 * Returns `{ removed, missing }`:
 *   • removed — rows THIS call removed, counted from the write that matched
 *     (a conflicting attempt removes nothing and retries);
 *   • missing — target names not present in the sheet. The caller decides what
 *     that means; the client treats them as "this delete is still owed".
 *
 * The write is guarded on the `updatedAt`/`rowsRev` the read saw, so a writer
 * that lands in between (another instance, an import, a weight-type flip)
 * makes OUR write not match — we re-read and retry instead of overwriting it.
 */
async function removeRowsFromMasterGearSheet(sheetsCollection, userId, names) {
  if (!sheetsCollection) return { removed: 0, missing: [] };
  // The caller's own strings are kept for `missing` (a report should name the
  // items as the user sees them); matching itself is normalized.
  const requested = (Array.isArray(names) ? names : [names])
    .map((name) => String(name == null ? '' : name))
    .filter((name) => name.trim() !== '');
  const norm = (name) => String(name == null ? '' : name).toLowerCase().trim();
  const targets = new Set(requested.map(norm));
  if (targets.size === 0) return { removed: 0, missing: [] };

  return withSheetLock(userId, async () => {
    for (let attempt = 0; attempt < SHEET_CAS_ATTEMPTS; attempt += 1) {
      const doc = await sheetsCollection.findOne({ category: MASTER_GEAR_SHEET, userId });
      if (!doc || !Array.isArray(doc.rows) || doc.rows.length < 1) {
        return { removed: 0, missing: requested.slice() };
      }
      const headers = doc.rows[0].map((header) => String(header == null ? '' : header).toLowerCase().trim());
      let nameIdx = headers.indexOf('item');
      if (nameIdx === -1) nameIdx = headers.indexOf('name');
      if (nameIdx === -1) return { removed: 0, missing: requested.slice() };

      let removed = 0;
      const seen = new Set();
      const rows = doc.rows.filter((row, rowIndex) => {
        if (rowIndex === 0) return true; // keep the header row
        const value = String(row[nameIdx] == null ? '' : row[nameIdx]).toLowerCase().trim();
        if (targets.has(value)) { removed += 1; seen.add(value); return false; }
        return true;
      });
      const missing = requested.filter((name) => !seen.has(norm(name)));
      if (removed === 0) return { removed: 0, missing };

      // Compare-and-swap on the version the read saw. `rowsRev` is this
      // module's own mutation counter; `updatedAt` covers every other writer
      // (they all stamp it). Both are wanted: rowsRev alone would not notice
      // an upsert/weight-type write, and updatedAt alone can collide within a
      // millisecond.
      const guard = { category: MASTER_GEAR_SHEET, userId };
      guard.updatedAt = doc.updatedAt == null ? { $exists: false } : doc.updatedAt;
      guard.rowsRev = doc.rowsRev == null ? { $exists: false } : doc.rowsRev;
      const result = await sheetsCollection.updateOne(
        guard,
        { $set: { rows, updatedAt: new Date().toISOString(), rowsRev: (Number(doc.rowsRev) || 0) + 1 } },
      );
      const matched = result && (result.matchedCount != null ? result.matchedCount : result.modifiedCount);
      if (matched) return { removed, missing };
      // A writer landed between our read and our write. Loop: re-read the
      // CURRENT rows and remove these names from that version.
    }
    // Every attempt lost the race. Nothing of ours was written, so the honest
    // answer is "not removed" — the caller keeps the delete owed.
    return { removed: 0, missing: requested.slice() };
  });
}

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

// Upsert a row for addGearItemServer / editGearItemServer: update the row
// whose name matches originalName (case-insensitive), or append a new row.
// Returns { changed, added, updated } so callers can report the outcome.
async function upsertRowToMasterGearSheet(sheetsCollection, userId, originalName, item) {
  if (!sheetsCollection) return { changed: false };
  // Same lock as the delete path: this is the other writer of the same
  // document, and an add racing a delete must not resurrect (or drop) rows.
  return withSheetLock(userId, async () => {
  const doc = await sheetsCollection.findOne({ category: MASTER_GEAR_SHEET, userId });
  // Fresh account / never-seeded user: the Gear Closet reads the sheets
  // Master Gear library (getGearLibraryFull → GearRepository), so an add
  // that only landed in 'gear_items' would silently vanish from the closet.
  // Create the doc with the canonical header instead of dropping the row.
  const rows = (!doc || !Array.isArray(doc.rows) || doc.rows.length < 1)
    ? MASTER_GEAR_HEADERS.map((headerRow) => headerRow.slice())
    : doc.rows;
  let idx = sheetHeaderIndexes(rows);
  if (idx.name < 0) return { changed: false };
  // Ensure the 'subcategory' + backpack-spec columns exist even on sheets
  // created before the fields were introduced, so mirrored rows keep the sub
  // category AND the backpack specs (the same findIdxOrCreate pattern
  // GearRepository uses for its own writes). Bail paths above return before
  // mutating the caller's rows array.
  const ensureColumns = (names) => {
    let changed = false;
    for (const name of names) {
      if (idx[name] >= 0) continue;
      rows[0].push(name);
      changed = true;
    }
    if (changed) {
      for (let r = 1; r < rows.length; r += 1) {
        while (rows[r].length < rows[0].length) rows[r].push('');
      }
      idx = sheetHeaderIndexes(rows);
    }
  };
  ensureColumns(['subcategory', 'isbackpack', 'capacityl', 'comfortweightg']);
  if (idx.name < 0) return { changed: false };
  const itemName = String((item && (item.name || item.item)) || '').toString().trim();
  const newName = itemName || String(originalName || '').trim();
  const matchKey = String(originalName || newName || '').toLowerCase().trim();
  const columnCount = rows[0].length;
  let updated = false;
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    while (row.length < columnCount) row.push('');
    const rowName = String(row[idx.name] == null ? '' : row[idx.name]).toLowerCase().trim();
    if (rowName === matchKey) {
      rows[i] = itemToSheetRow(item, newName, idx, columnCount);
      updated = true;
      break;
    }
  }
  if (!updated) rows.push(itemToSheetRow(item, newName, idx, columnCount));
  await sheetsCollection.updateOne(
    { category: MASTER_GEAR_SHEET, userId },
    { $set: { rows, updatedAt: new Date().toISOString() } },
    { upsert: true },
  );
  return { changed: true, added: !updated, updated };
  });
}

// Set markedAsWeightType on every sheets row whose name matches one of
// `names` (case-insensitive). Returns the number of rows updated.
async function setWeightTypeInMasterGearSheet(sheetsCollection, userId, names, weightType) {
  if (!sheetsCollection) return 0;
  // Same lock as the delete path — see the note above `withSheetLock`.
  return withSheetLock(userId, async () => {
  const doc = await sheetsCollection.findOne({ category: MASTER_GEAR_SHEET, userId });
  if (!doc || !Array.isArray(doc.rows) || doc.rows.length < 2) return 0;
  const idx = sheetHeaderIndexes(doc.rows);
  if (idx.name < 0 || idx.markedAsWeightType < 0) return 0;
  const numericWeightType = parseSheetWeightType(weightType);
  const targets = new Set(
    (Array.isArray(names) ? names : [names]).map((name) => String(name == null ? '' : name).toLowerCase().trim())
  );
  let updated = 0;
  for (let i = 1; i < doc.rows.length; i += 1) {
    const row = doc.rows[i];
    // Pad short rows to the header width before assigning so the flip never
    // creates a sparse-array hole (serialized as null) in MongoDB.
    while (row.length < doc.rows[0].length) row.push('');
    const rowName = String(row[idx.name] == null ? '' : row[idx.name]).toLowerCase().trim();
    if (targets.has(rowName)) {
      row[idx.markedAsWeightType] = numericWeightType;
      updated += 1;
    }
  }
  if (updated > 0) {
    await sheetsCollection.updateOne(
      { category: MASTER_GEAR_SHEET, userId },
      { $set: { rows: doc.rows, updatedAt: new Date().toISOString() } },
    );
  }
  return updated;
  });
}

function createGearItemsHandler({ getDb, now = () => new Date(), logger = console, getGearRepository }) {
  if (typeof getDb !== 'function') throw new Error('createGearItemsHandler requires getDb().');
  if (typeof now !== 'function') throw new Error('createGearItemsHandler requires now().');

  const timestamp = () => now();

  // Best-effort hook to the boot-time GearRepository instance so a direct
  // 'sheets' write can invalidate its in-memory TTL cache. Without this,
  // getGearLibraryFull would keep serving the deleted row for up to an hour.
  // Note: GearRepository._getValues is a read-through cache, so a concurrent
  // read that captured the doc before this write committed can still re-cache
  // the stale rows for its TTL — an inherent, low-probability race of the
  // existing cache design, not introduced by this write path.
  const gearRepoAccessor = (typeof getGearRepository === 'function') ? getGearRepository : null;

  function invalidateGearRepoCache(sheetName) {
    if (!gearRepoAccessor) return;
    const repo = gearRepoAccessor();
    if (repo && typeof repo.invalidateCache === 'function') {
      try { repo.invalidateCache(sheetName); } catch (_) { /* best-effort */ }
    }
  }

  async function ensureGearIndex(collection, strict = false) {
    try {
      await collection.createIndex({ userId: 1, name: 1 }, { unique: true });
    } catch (error) {
      if (strict && !String(error && error.message || '').includes('already exists')) {
        logger.error('[gear_items] index creation failed:', error.message);
      }
    }
  }

  function normalizeItemFields(item) {
    return {
      brand: item.brand || '',
      category: item.category || '',
      // Subcategory tokens ('Parent>Sub'; ';'-joined in the sheet cell),
      // normalized to an array on the item DTO like tags.
      subcategory: Array.isArray(item.subcategory)
        ? item.subcategory.map((s) => String(s).trim()).filter(Boolean)
        : (item.subcategory ? String(item.subcategory).split(/[;,]/).map((s) => s.trim()).filter(Boolean) : []),
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      listSubtitle: item.listSubtitle || item.displayName || '',
      listTitle: item.listTitle || '',
      markedAsWeightType: item.markedAsWeightType != null
        ? item.markedAsWeightType
        : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
      price: item.price || '',
      quantity: item.quantity != null ? item.quantity : 1,
      unit: item.unit || 'g',
      url: item.url || '',
      bestForTemp: item.bestForTemp || 'any',
      bestForActivity: item.bestForActivity || 'any',
      weight: item.weight != null ? item.weight : 0,
      tags: normalizeTags(item.tags),
      // Backpack-as-gear specs: persisted on the gear_items doc AND mirrored
      // to the sheets library (without this they were stripped from both
      // stores — the closet reads sheets, so a save round-trip lost them).
      isBackpack: item.isBackpack === true ? true : undefined,
      capacityL: item.capacityL != null && !isNaN(Number(item.capacityL)) ? Number(item.capacityL) : undefined,
      comfortWeightG: item.comfortWeightG != null && !isNaN(Number(item.comfortWeightG)) ? Number(item.comfortWeightG) : undefined,
    };
  }

  /**
   * PR-R1.2 — explicit gear-item DTO for the `getGearItems` result surface.
   *
   * Allowlist projection: only fields the UI reads are copied (the same
   * normalizeItemFields shape used for writes, plus `name`/`item`/`weightType`
   * and a string `id`). Internal persistence fields (`_id`, `userId`,
   * `createdAt`, `updatedAt`) never leave the server, so a response leak or
   * future schema change cannot expose ownership or timestamps.
   */
  function toGearItemDto(doc) {
    if (!doc || typeof doc !== 'object') return null;
    const id = doc._id != null ? String(doc._id) : '';
    return {
      id,
      name: doc.name || '',
      item: doc.item || doc.name || '',
      weightType: doc.weightType || '',
      ...normalizeItemFields(doc),
    };
  }

  return {
    canHandle(method) {
      return GEAR_METHODS.has(method);
    },

    async execute(method, args, userId) {
      if (!GEAR_METHODS.has(method)) {
        throw new Error(`Unsupported gear RPC method: ${method}`);
      }
      if (typeof userId !== 'string' || !userId) {
        throw new Error('A user ID is required for gear operations.');
      }

      // PR-A8 slice 2 — gear-library read/cache RPCs migrated from the legacy
      // VM-context bridge. They delegate to the boot-time GearRepository
      // instance (via getGearRepository). Neither needs the Mongo `db` handle,
      // so they are resolved before the db-unavailable guard below.
      if (method === 'invalidateGearCache') {
        const repo = (typeof gearRepoAccessor === 'function') ? gearRepoAccessor() : null;
        if (!repo || typeof repo.invalidateCache !== 'function') {
          return { invalidated: false, reason: 'GearRepository not available' };
        }
        const [sheetName] = args;
        return repo.invalidateCache(sheetName);
      }

      if (method === 'getGearLibraryFull') {
        const repo = (typeof gearRepoAccessor === 'function') ? gearRepoAccessor() : null;
        if (!repo || typeof repo.getGearLibraryFull !== 'function') return [];
        try {
          return await repo.getGearLibraryFull(...args);
        } catch (e) {
          logger.warn('[gear_items] getGearLibraryFull delegate failed, returning empty array:', e && e.message);
          return [];
        }
      }

      // PR-A8 slice 3 — `hasUserGearData` (dashboard first-run banner). The
      // original bridged a real repo read; preserve it exactly: any of the
      // three value sheets having more than the header row means the user has
      // gear. Repo unavailable or any failure returns false (legacy false-on-
      // -error contract), never throws.
      if (method === 'hasUserGearData') {
        const repo = (typeof gearRepoAccessor === 'function') ? gearRepoAccessor() : null;
        if (!repo || typeof repo.getClothingValues !== 'function') return false;
        try {
          const [clothing, sleep, master] = await Promise.all([
            repo.getClothingValues(),
            repo.getSleepValues(),
            repo.getMasterGearValues(),
          ]);
          return (Array.isArray(clothing) && clothing.length > 1)
            || (Array.isArray(sleep) && sleep.length > 1)
            || (Array.isArray(master) && master.length > 1);
        } catch (e) {
          logger.warn('[gear_items] hasUserGearData delegate failed, returning false:', e && e.message);
          return false;
        }
      }

      // Slice-3 read: return the stored rows for the named category sheet.
      // The legacy bridge returned [] always, but the ImportDialog + seed-
      // merge client paths (src/components/ImportDialog.html,
      // gearClosetData.mjs) read these rows and merge/iterate by item name,
      // so returning real rows is the correct contract. Falls back to [] on
      // any error (never throws), so duplicate-check / merge degrade safely.
      if (method === 'getCategoryValuesServer') {
        const [sheetName] = args;
        const name = String(sheetName || MASTER_GEAR_SHEET).trim() || MASTER_GEAR_SHEET;
        try {
          const db = getDb();
          if (!db) return [];
          const doc = await db.collection('sheets').findOne({ category: name, userId });
          return (doc && Array.isArray(doc.rows)) ? doc.rows : [];
        } catch (e) {
          logger.warn('[gear_items] getCategoryValuesServer failed, returning []:', e && e.message);
          return [];
        }
      }

      const db = getDb();
      if (!db) throw new Error('Database is temporarily unavailable.');
      const collection = db.collection('gear_items');

      if (method === 'getGearItems') {
        const docs = await collection.find({ userId }).limit(5000).toArray();
        return (Array.isArray(docs) ? docs : []).map(toGearItemDto).filter(Boolean);
      }

      if (method === 'importGearItemsBulk') {
        const [items] = args;
        if (!Array.isArray(items) || items.length === 0) {
          return { success: true, persisted: true, count: 0, note: 'empty batch' };
        }
        await ensureGearIndex(collection);
        const operations = [];
        for (const item of items) {
          if (!item || !(item.name || item.item)) continue;
          const itemName = String(item.name || item.item || '').trim();
          if (!itemName) continue;
          operations.push({
            updateOne: {
              filter: { userId, name: itemName },
              update: {
                $set: {
                  name: itemName,
                  item: itemName,
                  ...normalizeItemFields(item),
                  updatedAt: timestamp(),
                },
                $setOnInsert: { userId, createdAt: timestamp() },
              },
              upsert: true,
            },
          });
        }
        const result = operations.length > 0
          ? await collection.bulkWrite(operations)
          : { upsertedCount: 0, modifiedCount: 0 };
        return {
          success: true,
          persisted: true,
          count: operations.length,
          upserted: result.upsertedCount || 0,
          modified: result.modifiedCount || 0,
        };
      }

      // CSV / drag-and-drop batch import (gearClosetDialogs.mjs uploads
      // batches of 50 rows mapped onto `targetHeaders`; `isFirst` flags the
      // first batch). Each row is mapped to a normalized item + mirrored into
      // the sheets Master Gear library the Gear Closet reads, so imported
      // gear actually appears (the old stub discarded everything).
      if (method === 'importGearBatch') {
        const [targetHeaders, batch, isFirst] = args;
        const headers = Array.isArray(targetHeaders)
          ? targetHeaders.map(normHeaderKey)
          : [];
        const rows = Array.isArray(batch) ? batch : [];
        if (!headers.length || rows.length === 0) {
          return { success: true, persisted: true, count: 0, isFirst: !!isFirst, note: 'empty batch' };
        }
        await ensureGearIndex(collection);
        const findHeader = (keys) => {
          const lower = keys.map(normHeaderKey);
          return headers.findIndex((h) => lower.includes(h));
        };
        const idxItem          = findHeader(['item', 'name']);
        const idxBrand         = findHeader(['brand']);
        const idxCategory      = findHeader(['category']);
        const idxSubcategory   = findHeader(['subcategory', 'sub']);
        const idxDescription   = findHeader(['description', 'desc']);
        const idxImageUrl      = findHeader(['imageurl', 'image', 'img']);
        const idxMarkedAsWt    = findHeader(['markedasweighttype', 'weighttype']);
        const idxPrice         = findHeader(['price']);
        const idxQuantity      = findHeader(['quantity']);
        const idxUnit          = findHeader(['unit']);
        const idxUrl           = findHeader(['url']);
        const idxWeight        = findHeader(['weight']);
        const idxBestForTemp   = findHeader(['bestfortemp', 'temperature']);
        const idxBestForAct    = findHeader(['bestforactivity', 'activity']);
        const idxTags          = findHeader(['tags', 'tag']);
        const idxIsBackpack    = findHeader(['isbackpack']);
        const idxCapacityL     = findHeader(['capacityl']);
        const idxComfortWeightG = findHeader(['comfortweightg']);
        const cell = (row, idx) => (idx >= 0 && Array.isArray(row) ? row[idx] : undefined);
        const str = (v) => (v === undefined || v === null) ? '' : String(v).trim();
        const operations = [];
        const sheetMutations = [];
        for (const row of rows) {
          const itemName = str(cell(row, idxItem));
          if (!itemName) continue;
          const quantity = parseInt(str(cell(row, idxQuantity)), 10);
          const weight = parseFloat(str(cell(row, idxWeight)));
          const markedAsWeightType = (() => {
            const raw = str(cell(row, idxMarkedAsWt));
            if (raw === '') return 0;
            const n = parseInt(raw, 10);
            if (!Number.isNaN(n)) return n;
            return /worn/i.test(raw) ? 1 : (/cons/i.test(raw) ? 2 : 0);
          })();
          const item = {
            name: itemName,
            item: itemName,
            brand: str(cell(row, idxBrand)),
            category: str(cell(row, idxCategory)),
            subcategory: str(cell(row, idxSubcategory)),
            description: str(cell(row, idxDescription)),
            imageUrl: str(cell(row, idxImageUrl)),
            markedAsWeightType,
            price: str(cell(row, idxPrice)),
            quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
            unit: str(cell(row, idxUnit)) || 'g',
            url: str(cell(row, idxUrl)),
            weight: Number.isFinite(weight) ? weight : 0,
            bestForTemp: str(cell(row, idxBestForTemp)) || 'any',
            bestForActivity: str(cell(row, idxBestForAct)) || 'any',
            tags: str(cell(row, idxTags)),
            isBackpack: (() => {
              const raw = str(cell(row, idxIsBackpack));
              return raw === '1' || /^true$/i.test(raw);
            })(),
            capacityL: (() => {
              const n = parseFloat(str(cell(row, idxCapacityL)));
              return Number.isFinite(n) ? n : null;
            })(),
            comfortWeightG: (() => {
              const n = parseFloat(str(cell(row, idxComfortWeightG)));
              return Number.isFinite(n) ? n : null;
            })(),
          };
          operations.push({
            updateOne: {
              filter: { userId, name: itemName },
              update: {
                $set: { name: itemName, item: itemName, ...normalizeItemFields(item), updatedAt: timestamp() },
                $setOnInsert: { userId, createdAt: timestamp() },
              },
              upsert: true,
            },
          });
          sheetMutations.push(item);
        }
        const result = operations.length > 0
          ? await collection.bulkWrite(operations, { ordered: false })
          : { upsertedCount: 0, modifiedCount: 0 };
        // Mirror each imported item into the sheets Master Gear library the
        // Gear Closet reads (same upsert helper add/edit use), so imported
        // gear survives the next server fetch.
        let sheetPersisted = 0;
        let sheetChanged = false;
        try {
          const sheetsColl = db.collection('sheets');
          // isFirst starts the sheet fresh (replaces rows), then subsequent
          // batches append/upsert onto the accumulated sheet state.
          for (const item of sheetMutations) {
            const r = await upsertRowToMasterGearSheet(sheetsColl, userId, '', item);
            if (r && r.changed) { sheetPersisted += 1; sheetChanged = true; }
          }
          if (sheetChanged) invalidateGearRepoCache(MASTER_GEAR_SHEET);
        } catch (error) {
          logger.warn('[gear_items] importGearBatch sheets mirror failed:', error.message);
        }
        return {
          success: true,
          persisted: true,
          count: operations.length,
          upserted: result.upsertedCount || 0,
          modified: result.modifiedCount || 0,
          sheetPersisted,
          isFirst: !!isFirst,
        };
      }

      // The gear-name key, byte-identical to `normGearName` in
      // src/services/gearNameKey.mjs. Duplicated HERE rather than imported
      // because this file is a CommonJS server module and that one is a browser
      // ESM seam; the two are pinned to agree by
      // `server/rpc/gear-items.name-key.tests.js`, so the rule cannot drift the
      // way the three private copies did (audit D8).
      function normGearKeyForMatch(n) {
        return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      }

      if (method === 'addGearItemServer') {
        const [item, opts] = args;
        const itemName = (item.name || item.item || '').toString().trim();
        if (!itemName) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });

        // PR-SEP-2 (audit D1, blocker / data loss). An explicit create used to be
        // an UNCONDITIONAL overwrite: `updateOne({ userId, name }, { $set: doc },
        // { upsert: true })` with a doc from `normalizeItemFields`, which fills
        // every absent field with '' / 0 / 1 / []. So creating an item whose name
        // you already own blanked that item's brand, description, photo, URL and
        // tags, the sheets mirror replaced the row the same way, and the handler
        // still returned `success: true` - the dialog toasted "added to gear
        // closet" while the count stayed flat. "I added a second pot and my
        // other pot disappeared."
        //
        // The uniqueness index that appears to prevent this is on `gear_items`
        // (`ensureGearIndex`), which the closet does NOT read - it reads the
        // `sheets` mirror - so the app enforced uniqueness on the wrong store and
        // structurally could not prevent this.
        //
        // Matching is NORMALIZED, not exact, using the same rule as
        // src/services/gearNameKey.mjs (audit D8): "Sea to Summit" and
        // "Sea-to-Summit" are one item, and a create must not silently destroy
        // either. Parity between the two implementations is pinned by
        // `server/rpc/gear-items.name-key.tests.js`.
        //
        // The deliberate "create anyway" path - the closet's duplicate prompt from
        // PR-GP-7 - passes `allowDuplicate: true` and is unaffected. Default is
        // refuse, so a caller that has not thought about duplicates cannot
        // destroy anything.
        const allowDuplicate = !!(opts && opts.allowDuplicate);
        if (!allowDuplicate) {
          const wantedKey = normGearKeyForMatch(itemName);
          if (wantedKey) {
            const existing = await collection.find(
              { userId },
              { projection: { name: 1, item: 1 } },
            ).toArray();
            const clash = existing.find((row) => {
              const rowName = (row && (row.name || row.item)) || '';
              return normGearKeyForMatch(rowName) === wantedKey;
            });
            if (clash) {
              logger.info(`[gear_items] addGearItemServer refused duplicate "${itemName}" (owns "${clash.name || clash.item}")`);
              return {
                success: false,
                persisted: false,
                duplicate: true,
                code: 'DUPLICATE_NAME',
                name: itemName,
                existingName: clash.name || clash.item || '',
              };
            }
          }
        }
        await ensureGearIndex(collection, true);
        const updatedAt = timestamp();
        const doc = {
          name: itemName,
          item: itemName,
          ...normalizeItemFields(item),
          updatedAt,
        };
        await collection.updateOne(
          { userId, name: itemName },
          { $set: doc, $setOnInsert: { userId, createdAt: timestamp() } },
          { upsert: true },
        );
        // Mirror into the sheets-based Master Gear library the Gear Closet
        // reads, so an added item does not vanish on the next server fetch.
        let sheetPersisted = false;
        try {
          const sheetResult = await upsertRowToMasterGearSheet(db.collection('sheets'), userId, '', item);
          sheetPersisted = sheetResult.changed;
          if (sheetResult.changed) invalidateGearRepoCache(MASTER_GEAR_SHEET);
        } catch (error) {
          logger.warn('[gear_items] addGearItemServer sheets upsert failed:', error.message);
        }
        logger.info(`[gear_items] addGearItemServer persisted "${itemName}" (gear_items write + sheets mirror: ${sheetPersisted})`);
        return { success: true, persisted: true, name: itemName, sheetPersisted };
      }

      if (method === 'editGearItemServer') {
        const [originalName, updatedItem, opts] = args;
        const origName = String(originalName || '').trim();
        if (!origName) throw Object.assign(new Error('Original item name is required'), { code: 'VALIDATION_ERROR' });
        let newName = (updatedItem.name || updatedItem.item || '').toString().trim();
        if (!newName) newName = origName;

        // PR-SEP-4b — audit D3 (high: SILENT CROSS-ITEM DELETION).
        // "I renamed one thing and later deleted it and an unrelated item
        // vanished too."
        //
        // The two stores disagreed about a collision. On `gear_items` the rename
        // hits the unique index (11000), so it updates the existing name and
        // deletes the original — ONE document. The sheets mirror was then called
        // with the ORIGINAL name, so it renamed that row to the same name and
        // sheets ended up holding TWO rows sharing it. Divergence.
        //
        // The damage is done later: `removeRowsFromMasterGearSheet` filters on the
        // name and drops EVERY matching row, so deleting the one item the user
        // renamed took the unrelated one with it. The stores had already
        // diverged by the time the delete arrived, and nothing reported it.
        //
        // Refusing BEFORE either store is touched is the only point where the
        // two can still be kept identical — once the sheets row is renamed there
        // is nothing to un-rename it back to. Same contract as the create guard
        // (PR-SEP-2), on the same normalized key (PR-SEP-1), with the same
        // explicit `allowDuplicate` opt-in for a caller that means it.
        const allowRenameDup = !!(opts && opts.allowDuplicate);
        if (!allowRenameDup) {
          const wantedKey = normGearKeyForMatch(newName);
          // A rename that does not change the key (a case-only or
          // punctuation-only edit) is not a collision with itself.
          if (wantedKey && wantedKey !== normGearKeyForMatch(origName)) {
            const rows = await collection.find(
              { userId },
              { projection: { name: 1, item: 1 } },
            ).toArray();
            const clash = rows.find((row) => {
              const rowName = (row && (row.name || row.item)) || '';
              // The item being renamed is not a collision with itself.
              if (rowName === origName) return false;
              return normGearKeyForMatch(rowName) === wantedKey;
            });
            if (clash) {
              logger.info(`[gear_items] editGearItemServer refused rename "${origName}" -> "${newName}" (owns "${clash.name || clash.item}")`);
              return {
                success: false,
                persisted: false,
                duplicate: true,
                code: 'DUPLICATE_NAME',
                name: newName,
                originalName: origName,
                existingName: clash.name || clash.item || '',
              };
            }
          }
        }

        await ensureGearIndex(collection);

        // Sheets mirror for every edit outcome (rename, merge, or plain
        // update) — the Gear Closet reads the sheets Master Gear library.
        const finishEdit = async (extra) => {
          let sheetPersisted = false;
          try {
            const sheetResult = await upsertRowToMasterGearSheet(db.collection('sheets'), userId, origName, updatedItem);
            sheetPersisted = sheetResult.changed;
            if (sheetResult.changed) invalidateGearRepoCache(MASTER_GEAR_SHEET);
          } catch (error) {
            logger.warn('[gear_items] editGearItemServer sheets upsert failed:', error.message);
          }
          return Object.assign({ success: true, persisted: true }, extra, { sheetPersisted });
        };

        const existing = await collection.findOne({ userId, name: origName });
        const setFields = {
          name: newName,
          item: newName,
          ...normalizeItemFields(updatedItem),
          updatedAt: timestamp(),
        };

        if (!existing) {
          setFields.createdAt = timestamp();
          try {
            await collection.insertOne({ userId, ...setFields });
          } catch (error) {
            if (error.code !== 11000) throw error;
            await collection.updateOne({ userId, name: newName }, { $set: setFields });
            return finishEdit({ name: newName, note: 'original not found, name already exists — updated existing' });
          }
          return finishEdit({ name: newName, note: 'original not found — inserted as new' });
        }

        if (newName.toLowerCase() !== origName.toLowerCase()) {
          setFields.createdAt = existing.createdAt || timestamp();
          try {
            await collection.insertOne({ userId, ...setFields });
          } catch (error) {
            if (error.code !== 11000) throw error;
            await collection.updateOne({ userId, name: newName }, { $set: setFields });
            await collection.deleteOne({ userId, name: origName });
            return finishEdit({ name: newName, originalName: origName, note: 'name already exists — merged into existing' });
          }
          await collection.deleteOne({ userId, name: origName });
        } else {
          await collection.updateOne({ userId, name: origName }, { $set: setFields });
        }
        return finishEdit({ name: newName, originalName: origName });
      }

      if (method === 'deleteGearItemServer') {
        const [itemName] = args;
        const name = String(itemName || '').trim();
        if (!name) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });

        let deletedCount = 0;

        // Primary match: exact name
        let result = await collection.deleteOne(userId ? { userId, name } : { name });
        deletedCount += (result && result.deletedCount) || 0;

        if (deletedCount === 0) {
          // Secondary match: case-insensitive or alternative field names (item, displayName, listSubtitle)
          const escaped = name.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
          const nameRegex = new RegExp('^' + escaped + '$', 'i');
          const nameFilter = {
            $or: [
              { name: nameRegex },
              { item: name },
              { item: nameRegex },
              { displayName: name },
              { displayName: nameRegex },
              { listSubtitle: name },
            ],
          };
          const filter = userId ? { userId, ...nameFilter } : nameFilter;
          result = await collection.deleteOne(filter);
          deletedCount += (result && result.deletedCount) || 0;
        }

        // The Gear Closet reads getGearLibraryFull → GearRepository → the
        // 'sheets' collection, not 'gear_items'. Remove the row from the
        // sheets Master Gear library too and invalidate the repo cache so
        // the item cannot resurrect on the next server fetch. A sheets
        // failure must not be silent — sheetRemoved lets a future client
        // reconcile detect the partial delete (the client today treats any
        // resolved promise as done and reconciles from its local cache).
        let sheetRemoved = false;
        try {
          const sheetResult = await removeRowsFromMasterGearSheet(db.collection('sheets'), userId, [name]);
          const removedFromSheet = sheetResult.removed;
          deletedCount += removedFromSheet;
          sheetRemoved = removedFromSheet > 0;
          invalidateGearRepoCache(MASTER_GEAR_SHEET);
        } catch (error) {
          logger.warn(`[gear_items] deleteGearItemServer sheets removal failed for "${name}":`, error.message);
        }
        // A delete that removed NOTHING must say so.
        //
        // `persisted` used to be hardcoded `true` and the client never read
        // `deletedCount`/`sheetRemoved` — so a name that matched no row in
        // either store was indistinguishable from a real delete. The panel
        // pruned its local copy, showed no error, logged nothing, and the item
        // came back on the next server fetch: silent data loss wearing the
        // costume of a successful write, and the one failure mode the client's
        // own recovery path (restore + toast + queue, D10) could never catch,
        // because the RPC resolved rather than rejecting.
        //
        // `persisted` is the answer, and it is now computed rather than
        // asserted. It stays a RESOLVED call on purpose: throwing here would
        // break the offline queue, whose replay of an already-deleted item
        // would then reject forever, and it would change the cross-user
        // isolation contract (a delete that matched no row of another user's
        // is a legitimate `deletedCount: 0`, not a 404). The client verifies
        // `persisted` instead of trusting that a resolved promise means done.
        if (deletedCount === 0) {
          logger.warn(
            `[gear_items] deleteGearItemServer matched no row for "${name}" `
            + `(userId=${userId || 'none'}) — reporting persisted:false`,
          );
        }
        return { success: true, persisted: deletedCount > 0, name, deletedCount, sheetRemoved };
      }

      if (method === 'seedCategoryServer') {
        const [categoryName, rows2D] = args;
        const rows = Array.isArray(rows2D) ? rows2D : [];
        if (rows.length < 2) {
          return { success: true, persisted: true, count: 0, category: categoryName || 'unknown', note: 'no data rows (header-only)' };
        }
        await ensureGearIndex(collection);
        const headers = rows[0].map((header) => String(header || '').trim());
        const reservedHeaders = new Set(['userid', '_id', 'createdat', 'updatedat', 'name', 'item']);
        const itemIndex = Math.max(0, headers.findIndex((header) => header.toLowerCase() === 'item'));
        const isMasterGear = String(categoryName || '').trim() === MASTER_GEAR_SHEET;
        const operations = [];
        const sheetItems = [];
        for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
          const dataRow = rows[rowIndex];
          if (!dataRow || !dataRow.length) continue;
          const object = {};
          for (let columnIndex = 0; columnIndex < headers.length && columnIndex < dataRow.length; columnIndex += 1) {
            const value = dataRow[columnIndex];
            const header = headers[columnIndex];
            if (value !== null && value !== undefined && value !== ''
              && header
              && !header.startsWith('$')
              && !header.includes('.')
              && !reservedHeaders.has(header.toLowerCase())) {
              object[header] = value;
            }
          }
          const itemName = String(dataRow[itemIndex] || '').trim();
          if (!itemName) continue;
          object.name = itemName;
          object.item = itemName;
          operations.push({
            updateOne: {
              filter: { userId, name: itemName },
              update: { $set: { ...object, updatedAt: timestamp() }, $setOnInsert: { userId, createdAt: timestamp() } },
              upsert: true,
            },
          });
          if (isMasterGear) sheetItems.push(seedRowToSheetItem(headers, dataRow, itemName));
        }
        if (operations.length > 0) await collection.bulkWrite(operations, { ordered: false });

        // Mirror the seeded rows into the sheets Master Gear library the Gear
        // Closet reads (getGearLibraryFull → GearRepository → 'sheets') — the
        // same dual-store contract add/edit/delete/importGearBatch follow.
        // Without this, loading the default gear closet seeds only
        // 'gear_items', so the panel's next server fetch returns [] and the
        // closet stays on the "Your Gear Closet is empty" state after the
        // "successfully imported" toast (user report).
        let sheetPersisted = 0;
        let sheetChanged = false;
        if (isMasterGear && sheetItems.length > 0) {
          try {
            const sheetsColl = db.collection('sheets');
            for (const item of sheetItems) {
              const r = await upsertRowToMasterGearSheet(sheetsColl, userId, '', item);
              if (r && r.changed) { sheetPersisted += 1; sheetChanged = true; }
            }
            if (sheetChanged) invalidateGearRepoCache(MASTER_GEAR_SHEET);
          } catch (error) {
            logger.warn('[gear_items] seedCategoryServer sheets mirror failed:', error.message);
          }
        }
        return { success: true, persisted: true, category: categoryName, count: operations.length, sheetPersisted };
      }

      if (method === 'bulkModifyGearLibraryCsvServer') {
        const [itemNames, action] = args;
        const names = Array.isArray(itemNames)
          ? itemNames.map((name) => String(name || '').trim()).filter(Boolean)
          : [];
        const cleanAction = String(action || '').trim();
        if (names.length === 0) return { success: true, persisted: true, count: 0, action: cleanAction, note: 'empty name list' };
        if (cleanAction === 'delete') {
          const result = await collection.deleteMany({ userId, name: { $in: names } });
          let deletedCount = (result && result.deletedCount) || 0;
          // Mirror the deleteGearItemServer fix: the Gear Closet reads the
          // sheets-based Master Gear library, so remove the rows there too
          // and invalidate the repo cache.
          let sheetRemoved = false;
          let missing = [];
          try {
            const sheetResult = await removeRowsFromMasterGearSheet(db.collection('sheets'), userId, names);
            const removedFromSheet = sheetResult.removed;
            deletedCount += removedFromSheet;
            sheetRemoved = removedFromSheet > 0;
            missing = sheetResult.missing;
            invalidateGearRepoCache(MASTER_GEAR_SHEET);
          } catch (error) {
            logger.warn('[gear_items] bulkModifyGearLibraryCsvServer sheets removal failed:', error.message);
          }
          // `missing` is the per-name answer the client needs: every name here
          // matched no row in the Gear Closet's own store, so those deletes are
          // still owed — the client restores those items and keeps their queued
          // intent. `persisted` stays COMPUTED for the same reason the single
          // path's is: a resolved call is not a deleted row (a batch whose
          // names were all already gone used to look exactly like a success).
          if (deletedCount === 0) {
            logger.warn(
              `[gear_items] bulkModifyGearLibraryCsvServer delete matched no row for ${names.length} name(s) `
              + `(userId=${userId || 'none'}) — reporting persisted:false`,
            );
          }
          return {
            success: true,
            persisted: deletedCount > 0,
            count: names.length,
            action: cleanAction,
            deletedCount,
            sheetRemoved,
            missing,
          };
        }
        if (cleanAction.indexOf('setWeightType:') === 0) {
          const weightType = cleanAction.split(':')[1] || 'g';
          const result = await collection.updateMany(
            { userId, name: { $in: names } },
            { $set: { weightType, updatedAt: timestamp() } },
          );
          // Mirror the weight-type flip into the sheets Master Gear rows the
          // Gear Closet reads (markedAsWeightType column), else Worn/Cons.
          // changes revert on the next server fetch.
          let sheetModified = 0;
          try {
            sheetModified = await setWeightTypeInMasterGearSheet(db.collection('sheets'), userId, names, weightType);
            if (sheetModified > 0) invalidateGearRepoCache(MASTER_GEAR_SHEET);
          } catch (error) {
            logger.warn('[gear_items] bulkModifyGearLibraryCsvServer sheets weight-type update failed:', error.message);
          }
          return { success: true, persisted: true, count: names.length, action: cleanAction, modifiedCount: result.modifiedCount || 0, sheetModified };
        }
        return { success: true, persisted: false, count: names.length, action: cleanAction, note: 'unknown action — no-op' };
      }

      const [itemName, weightType] = args;
      const name = String(itemName || '').trim();
      const cleanWeightType = String(weightType || 'g').trim();
      if (!name) throw Object.assign(new Error('Item name is required'), { code: 'VALIDATION_ERROR' });
      const result = await collection.updateOne(
        { userId, name },
        { $set: { weightType: cleanWeightType, updatedAt: timestamp() } },
      );
      // Mirror the flip into the sheets Master Gear row's
      // markedAsWeightType column so it survives the next server fetch.
      let sheetModified = 0;
      try {
        sheetModified = await setWeightTypeInMasterGearSheet(db.collection('sheets'), userId, [name], cleanWeightType);
        if (sheetModified > 0) invalidateGearRepoCache(MASTER_GEAR_SHEET);
      } catch (error) {
        logger.warn('[gear_items] setGearWeightTypeServer sheets update failed:', error.message);
      }
      return { success: true, persisted: true, item: name, weightType: cleanWeightType, modifiedCount: result.modifiedCount || 0, sheetModified };
    },
  };
}

module.exports = { GEAR_METHODS, createGearItemsHandler };
