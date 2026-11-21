'use strict';

const assert = require('node:assert/strict');
const { GEAR_METHODS, createGearItemsHandler } = require('./gear-items');

async function run() {
  const docs = new Map();
  const calls = [];
  const sheetsDocs = new Map(); // `${userId}:${category}` → { category, userId, rows }
  let sheetsWrites = 0; // every sheets updateOne, to prove the seed writes once
  const keyFor = (userId, name) => `${userId}:${name}`;
  const db = {
    collection(name) {
      if (name === 'sheets') {
        return {
          async findOne(filter) {
            return sheetsDocs.get(`${filter.userId}:${filter.category}`) || null;
          },
          async updateOne(filter, update) {
            sheetsWrites += 1;
            const key = `${filter.userId}:${filter.category}`;
            const current = sheetsDocs.get(key) || {};
            sheetsDocs.set(key, { ...current, ...(update.$set || {}) });
            return { modifiedCount: 1 };
          },
        };
      }
      assert.equal(name, 'gear_items');
      return {
        async createIndex(spec, options) { calls.push(['createIndex', spec, options]); },
        async updateOne(filter, update, options = {}) {
          calls.push(['updateOne', filter, update, options]);
          const name = filter.name;
          const key = keyFor(filter.userId, name);
          const current = docs.get(key) || {};
          docs.set(key, { ...current, ...(update.$set || {}), ...(update.$setOnInsert && !docs.has(key) ? update.$setOnInsert : {}) });
          return { modifiedCount: 1, upsertedCount: options.upsert ? 1 : 0 };
        },
        async insertOne(doc) {
          calls.push(['insertOne', doc]);
          const key = keyFor(doc.userId, doc.name);
          if (docs.has(key)) throw Object.assign(new Error('duplicate'), { code: 11000 });
          docs.set(key, { ...doc });
          return { insertedId: key };
        },
        async findOne(filter) {
          calls.push(['findOne', filter]);
          return docs.get(keyFor(filter.userId, filter.name)) || null;
        },
        async deleteOne(filter) {
          calls.push(['deleteOne', filter]);
          const key = keyFor(filter.userId, filter.name);
          const existed = docs.delete(key);
          return { deletedCount: existed ? 1 : 0 };
        },
        async deleteMany(filter) {
          calls.push(['deleteMany', filter]);
          let deletedCount = 0;
          for (const name of filter.name.$in) {
            if (docs.delete(keyFor(filter.userId, name))) deletedCount += 1;
          }
          return { deletedCount };
        },
        async updateMany(filter, update) {
          calls.push(['updateMany', filter, update]);
          let modifiedCount = 0;
          for (const name of filter.name.$in) {
            const key = keyFor(filter.userId, name);
            if (docs.has(key)) {
              docs.set(key, { ...docs.get(key), ...(update.$set || {}) });
              modifiedCount += 1;
            }
          }
          return { modifiedCount };
        },
        async bulkWrite(operations) {
          calls.push(['bulkWrite', operations]);
          for (const operation of operations) {
            const { filter, update } = operation.updateOne;
            const name = filter.name;
            const key = keyFor(filter.userId, name);
            docs.set(key, {
              ...(docs.get(key) || {}),
              ...(update.$set || {}),
              ...(update.$setOnInsert && !docs.has(key) ? update.$setOnInsert : {}),
            });
          }
          return { upsertedCount: operations.length };
        },
        find(filter) {
          calls.push(['find', filter]);
          // The handler uses BOTH shapes: getGearItems chains .limit().toArray()
          // while addGearItemServer's duplicate guard calls .toArray() directly.
          // A fake offering only the chained form made this suite throw at the
          // duplicate-guard assertion, which skipped every later assertion
          // (pre-existing test/fake drift, unrelated to the delete-race fix).
          const toArray = async () => {
            const out = [];
            for (const [key, doc] of docs.entries()) {
              if (key.startsWith(filter.userId + ':')) out.push({ ...doc });
            }
            return out;
          };
          return {
            toArray,
            limit() { return { toArray }; },
          };
        },
      };
    },
  };
  let tick = 1700000000000;
  const repoCalls = [];
  const gearRepository = {
    invalidateCache(sheetName) {
      repoCalls.push(['invalidateCache', sheetName]);
      return { invalidated: true, sheets: [sheetName] };
    },
    getGearLibraryFull(...args) {
      repoCalls.push(['getGearLibraryFull', ...args]);
      return [{ item: 'Tent', weight: 900 }, { item: 'Pad', weight: 300 }];
    },
    getClothingValues() { repoCalls.push(['getClothingValues']); return [['Header'], ['Puffy', '300']]; },
    getSleepValues() { repoCalls.push(['getSleepValues']); return [['Header'], ['Quilt', '500']]; },
    getMasterGearValues() { repoCalls.push(['getMasterGearValues']); return [['Header']]; },
  };
  const handler = createGearItemsHandler({
    getDb: () => db,
    now: () => new Date(++tick),
    getGearRepository: () => gearRepository,
  });

  assert.deepEqual([...GEAR_METHODS].sort(), [
    'addGearItemServer', 'bulkModifyGearLibraryCsvServer', 'deleteGearItemServer',
    'editGearItemServer', 'getGearItems', 'importGearItemsBulk',
    'seedCategoryServer', 'setGearWeightTypeServer',
    'getGearLibraryFull', 'invalidateGearCache',
    'hasUserGearData', 'getCategoryValuesServer', 'importGearBatch',
  ].sort());
  assert.equal(handler.canHandle('getGearItems'), true, 'getGearItems is a gear-domain read');
  assert.equal(handler.canHandle('importGearItemsBulk'), true, 'importGearItemsBulk is a gear-domain write');

  const added = await handler.execute('addGearItemServer', [{
    name: 'Tent', brand: 'Acme', weight: 900, tags: 'shelter, three-season',
    userId: 'attacker', createdAt: 'attacker-time',
  }], 'user-a');
  // No 'sheets' Master Gear doc exists yet: the mirror CREATES it with the
  // canonical header (regression fix) so the added item is readable by
  // getGearLibraryFull — without this, a fresh account's first save would
  // never appear in the Gear Closet.
  assert.deepEqual(added, { success: true, persisted: true, name: 'Tent', sheetPersisted: true });
  assert.equal(docs.get('user-a:Tent').userId, 'user-a');
  assert.equal(calls.find(([name]) => name === 'updateOne')[1].userId, 'user-a');
  assert.deepEqual(docs.get('user-a:Tent').tags, ['shelter', 'three-season']);
  assert.notEqual(docs.get('user-a:Tent').createdAt, 'attacker-time');

  const otherUserDelete = await handler.execute('deleteGearItemServer', ['Tent'], 'user-b');
  assert.equal(otherUserDelete.deletedCount, 0);
  assert.equal(docs.has('user-a:Tent'), true);

  const edited = await handler.execute('editGearItemServer', ['Tent', { name: 'Shelter', weight: 950 }], 'user-a');
  assert.equal(edited.name, 'Shelter');
  assert.equal(docs.has('user-a:Tent'), false);
  assert.equal(docs.has('user-a:Shelter'), true);

  // Regression: backpack specs survive the sheets mirror. The Gear Closet
  // reads the sheets Master Gear library (getGearLibraryFull), so an
  // add/edit that dropped isBackpack/capacityL/comfortWeightG at the mirror
  // boundary lost the user's capacity + comfort edits on the next fetch
  // (user report: "changing 🎒 Backpack Specs they are not saved").
  await handler.execute('addGearItemServer', [{
    name: 'Osprey Atmos 65', category: 'Backpack 🎒', weight: 1800,
    isBackpack: true, capacityL: 65, comfortWeightG: 12000,
  }], 'user-a');
  const bpDoc = docs.get('user-a:Osprey Atmos 65');
  assert.equal(bpDoc.isBackpack, true, 'gear_items doc keeps isBackpack');
  assert.equal(bpDoc.capacityL, 65, 'gear_items doc keeps capacityL');
  assert.equal(bpDoc.comfortWeightG, 12000, 'gear_items doc keeps comfortWeightG');
  const bpSheet = sheetsDocs.get('user-a:Master Gear');
  const bpHdr = bpSheet.rows[0].map((h) => String(h).toLowerCase().trim());
  const bpIdx = (name) => bpHdr.indexOf(name);
  const bpRow = bpSheet.rows.find((row) => String(row[bpIdx('item')]) === 'Osprey Atmos 65');
  assert.ok(bpRow, 'backpack row exists in the sheets mirror');
  assert.equal(bpRow[bpIdx('isbackpack')], '1', 'isBackpack mirrored as 1');
  assert.equal(bpRow[bpIdx('capacityl')], '65', 'capacityL mirrored as 65');
  assert.equal(bpRow[bpIdx('comfortweightg')], '12000', 'comfortWeightG mirrored as 12000');
  // Editing the specs updates the mirrored row (not just the gear_items doc).
  await handler.execute('editGearItemServer', ['Osprey Atmos 65', {
    name: 'Osprey Atmos 65', category: 'Backpack 🎒', weight: 1800,
    isBackpack: true, capacityL: 70, comfortWeightG: 15000,
  }], 'user-a');
  const bpSheet2 = sheetsDocs.get('user-a:Master Gear');
  const bpRow2 = bpSheet2.rows.find((row) => String(row[bpIdx('item')]) === 'Osprey Atmos 65');
  assert.equal(bpRow2[bpIdx('capacityl')], '70', 'edited capacityL mirrored (65 → 70)');
  assert.equal(bpRow2[bpIdx('comfortweightg')], '15000', 'edited comfortWeightG mirrored (12000 → 15000)');

  // Legacy sheets (created before the backpack columns existed) get the
  // columns appended on mirror — the specs must not be silently dropped.
  const legacyKey = 'user-b:Master Gear';
  sheetsDocs.set(legacyKey, {
    category: 'Master Gear', userId: 'user-b',
    rows: [['item', 'category', 'weight'], ['Legacy Pack', 'Essentials 🧭', '1500']],
  });
  await handler.execute('editGearItemServer', ['Legacy Pack', {
    name: 'Legacy Pack', category: 'Backpack 🎒', weight: 1500,
    isBackpack: true, capacityL: 50, comfortWeightG: 12000,
  }], 'user-b');
  const legacySheet = sheetsDocs.get(legacyKey);
  const legacyHdr = legacySheet.rows[0].map((h) => String(h).toLowerCase().trim());
  assert.ok(legacyHdr.includes('isbackpack') && legacyHdr.includes('capacityl') && legacyHdr.includes('comfortweightg'),
    'legacy sheet gets the backpack columns appended on mirror');
  const legacyRow = legacySheet.rows.find((row) => String(row[legacyHdr.indexOf('item')]) === 'Legacy Pack');
  assert.equal(legacyRow[legacyHdr.indexOf('capacityl')], '50', 'legacy row capacityL mirrored');
  assert.equal(legacyRow[legacyHdr.indexOf('comfortweightg')], '12000', 'legacy row comfortWeightG mirrored');

  const sheetWritesBefore = sheetsWrites;
  const seeded = await handler.execute('seedCategoryServer', [
    'Master Gear', [['Item', 'Weight', 'userId'], ['Bivy', '500', 'attacker'], ['Pad', '300', 'attacker']],
  ], 'user-a');
  assert.equal(seeded.count, 2);
  assert.equal(sheetsWrites - sheetWritesBefore, 1,
    'the seed mirrors the whole batch in ONE sheets write (a per-row write timed the RPC out at 60s)');
  assert.equal(docs.has('user-a:Bivy'), true);
  assert.equal(docs.get('user-a:Bivy').userId, 'user-a', 'CSV userId cannot override authenticated ownership');
  assert.equal(docs.get('user-a:Bivy').name, 'Bivy');

  // Regression: loading the default gear closet (seedCategoryServer) must ALSO
  // mirror the seeded rows into the sheets Master Gear library the Gear
  // Closet panel reads (getGearLibraryFull → GearRepository → 'sheets').
  // Before the fix, the seed wrote only 'gear_items', so after the import
  // toast the panel's re-fetch returned [] and stayed on the empty state.
  const seededSheet = sheetsDocs.get('user-a:Master Gear');
  assert.ok(seededSheet && Array.isArray(seededSheet.rows) && seededSheet.rows.length >= 3,
    'seedCategoryServer creates the sheets Master Gear doc with header + seeded rows');
  const seededHdr = seededSheet.rows[0].map((h) => String(h).toLowerCase().trim());
  const seededNameIdx = seededHdr.indexOf('item');
  assert.ok(seededNameIdx >= 0, 'sheets doc carries the canonical item column');
  const seededSheetNames = seededSheet.rows.slice(1).map((row) => String(row[seededNameIdx]));
  assert.ok(seededSheetNames.includes('Bivy') && seededSheetNames.includes('Pad'),
    'seeded default-gear rows appear in the sheets Master Gear library');
  assert.ok(
    repoCalls.some((call) => call[0] === 'invalidateCache' && call[1] === 'Master Gear'),
    'seedCategoryServer invalidates the GearRepository cache after the sheets mirror'
  );

  // Non-Master-Gear categories (Sleep / Clothing & Activities rule sheets)
  // must NOT touch the Master Gear sheets doc — the mirror is Master-Gear
  // specific, and rule-sheet seeds are read via their own category docs.
  const beforeRuleSeed = sheetsDocs.get('user-a:Master Gear');
  await handler.execute('seedCategoryServer', [
    'Sleep', [['Min Temp', 'System'], ['-5', 'Quilt + Pad']],
  ], 'user-a');
  assert.equal(sheetsDocs.get('user-a:Master Gear'), beforeRuleSeed,
    'non-Master-Gear seeds do not mutate the Master Gear sheets doc');

  const emptyHeaderSeed = await handler.execute('seedCategoryServer', [
    'Header Edge Cases', [['Item', 'Weight', '', '$unsafe', 'nested.path'], ['Socks', '50', 'stray-data', 'blocked', 'blocked']],
  ], 'user-a');
  assert.equal(emptyHeaderSeed.count, 1);
  assert.equal(docs.has('user-a:Socks'), true);
  assert.equal(docs.get('user-a:Socks').Weight, '50', 'valid CSV fields remain imported');
  assert.equal(docs.get('user-a:Socks')[''], undefined, 'empty CSV headers must not become MongoDB update paths');
  assert.equal(docs.get('user-a:Socks').$unsafe, undefined, 'dollar-prefixed headers must not become MongoDB update paths');
  assert.equal(docs.get('user-a:Socks')['nested.path'], undefined, 'dotted headers must not become MongoDB update paths');

  const reservedHeaderSeed = await handler.execute('seedCategoryServer', [
    'Reserved Header Edge Cases', [['Item', 'createdAt', '_id', 'name', 'item', 'userId'], ['Bottle', 'attacker-time', 'attacker-id', 'spoofed', 'spoofed', 'attacker']],
  ], 'user-a');
  assert.equal(reservedHeaderSeed.count, 1);
  assert.equal(docs.get('user-a:Bottle').userId, 'user-a', 'reserved ownership header cannot override authenticated ownership');
  assert.notEqual(docs.get('user-a:Bottle').createdAt, 'attacker-time', 'reserved timestamp header cannot override server timestamps');
  assert.equal(docs.get('user-a:Bottle').name, 'Bottle', 'reserved name headers cannot override the CSV item name');

  const weight = await handler.execute('setGearWeightTypeServer', ['Bivy', 'worn'], 'user-a');
  assert.equal(weight.weightType, 'worn');
  const bulk = await handler.execute('bulkModifyGearLibraryCsvServer', [['Bivy', 'Pad'], 'setWeightType:consumable'], 'user-a');
  assert.equal(bulk.modifiedCount, 2);
  const deleted = await handler.execute('bulkModifyGearLibraryCsvServer', [['Bivy', 'Pad'], 'delete'], 'user-a');
  // Dual-store contract: Bivy + Pad were mirrored into the sheets Master Gear
  // doc by the seed above, so the bulk delete removes them from BOTH stores
  // (2 gear_items + 2 sheets rows — same counting as deleteGearItemServer).
  assert.equal(deleted.deletedCount, 4, 'bulk delete removes mirrored rows from gear_items AND sheets');
  assert.equal(deleted.sheetRemoved, true, 'bulk delete reports the sheets-row removals');

  await assert.rejects(
    () => handler.execute('addGearItemServer', [{ brand: 'Missing name' }], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /Item name/.test(error.message),
  );
  // Regression: addGearItemServer accepts the (item, { allowDuplicate }) 2-arg
  // shape the clients send. The schema must not reject a 2-element args array
  // with "Too big: expected array to have at most 1 item".
  const dupAllowed = await handler.execute('addGearItemServer', [
    { name: 'Regression Dup', brand: 'Acme', weight: 100 },
    { allowDuplicate: true },
  ], 'user-a');
  assert.equal(dupAllowed.success, true, '2-arg add with allowDuplicate succeeds');
  assert.equal(dupAllowed.persisted, true, '2-arg add persists');
  // JSON.stringify turns an omitted second arg (undefined) into null on the wire,
  // so the schema must accept null as the opts element, not just undefined.
  const nullOpts = await handler.execute('addGearItemServer', [
    { name: 'Regression NullOpts', brand: 'Acme', weight: 100 },
    null,
  ], 'user-a');
  assert.equal(nullOpts.success, true, 'add with null opts succeeds');
  assert.equal(nullOpts.persisted, true, 'add with null opts persists');
  // The 1-arg shape still works (opts defaults to undefined → no dup opt-in).
  const oneArg = await handler.execute('addGearItemServer', [
    { name: 'Regression One', brand: 'Acme', weight: 100 },
  ], 'user-a');
  assert.equal(oneArg.success, true, '1-arg add succeeds');
  assert.equal(oneArg.persisted, true, '1-arg add persists');
  await assert.rejects(
    () => handler.execute('unknown', [], 'user-a'),
    /Unsupported gear RPC method/,
  );
  await assert.rejects(
    () => handler.execute('deleteGearItemServer', ['Tent'], ''),
    /user ID is required/,
  );

  const userScopedCalls = calls.filter(([name]) => ['updateOne', 'insertOne', 'findOne', 'deleteOne', 'deleteMany', 'updateMany'].includes(name));
  assert.ok(userScopedCalls.every((call) => {
    const candidate = call[1];
    return !candidate || typeof candidate !== 'object' || candidate.userId === 'user-a' || candidate.userId === 'user-b';
  }));

  // ── PR-R1.2: getGearItems returns explicit DTOs, never raw docs ──
  const seededItems = [
    { name: 'DtoTent', item: 'DtoTent', brand: 'Acme', weight: 1100, tags: ['shelter'] },
    { name: 'DtoPad', item: 'DtoPad', brand: 'Therm', weight: 350, tags: 'sleep' },
  ];
  for (const seeded of seededItems) {
    await handler.execute('addGearItemServer', [seeded], 'user-a');
  }
  await handler.execute('setGearWeightTypeServer', ['DtoTent', 'worn'], 'user-a');
  const list = await handler.execute('getGearItems', [], 'user-a');
  assert.ok(Array.isArray(list), 'getGearItems returns an array');
  const dtoTent = list.find((i) => i.name === 'DtoTent');
  assert.ok(dtoTent, 'DTO list contains the seeded item');
  assert.equal(dtoTent.brand, 'Acme', 'DTO keeps client-facing fields');
  assert.equal(dtoTent.weight, 1100, 'DTO keeps numeric weight');
  assert.equal(dtoTent.weightType, 'worn', 'DTO keeps weightType set via the weight-type write path');
  assert.deepEqual(dtoTent.tags, ['shelter'], 'DTO normalizes tags array');
  assert.equal(dtoTent.userId, undefined, 'DTO never leaks userId');
  assert.equal(dtoTent.createdAt, undefined, 'DTO never leaks createdAt');
  assert.equal(dtoTent.updatedAt, undefined, 'DTO never leaks updatedAt');
  assert.equal(dtoTent._id, undefined, 'DTO never leaks raw _id (uses string id instead)');
  assert.equal(typeof dtoTent.id, 'string', 'DTO exposes id as a string');
  const dtoPad = list.find((i) => i.name === 'DtoPad');
  assert.deepEqual(dtoPad.tags, ['sleep'], 'DTO normalizes comma-string tags');
  // Regression (user request): ';'-joined string tags (the sheet mirror
  // join(';') form) must split into separate tags — a one-sided comma split
  // used to surface the whole list as ONE opaque element and defeat
  // downstream dedupe (duplicated tags on the next save).
  await handler.execute('addGearItemServer', [{ name: 'DtoSemi', item: 'DtoSemi', tags: 'shelter;three-season;clothing;three-season' }], 'user-a');
  const semiList = await handler.execute('getGearItems', [], 'user-a');
  const dtoSemi = semiList.find((i) => i.name === 'DtoSemi');
  assert.deepEqual(dtoSemi.tags, ['shelter', 'three-season', 'clothing'], 'DTO splits ;-joined tags and dedupes');
  assert.equal(list.some((i) => i.userId !== undefined), false, 'no item in the list leaks userId');

  // ── Regression: delete paths must ALSO remove rows from the sheets-based
  // Master Gear library the Gear Closet reads (getGearLibraryFull →
  // GearRepository → 'sheets', not the 'gear_items' store), and invalidate
  // the repository cache so the item cannot resurrect on the next fetch.
  const sheetKey = 'user-a:Master Gear';
  sheetsDocs.set(sheetKey, {
    category: 'Master Gear', userId: 'user-a',
    rows: [['Item', 'Weight'], ['Camo Foldable Mat', '210'], ['Trail Runners', '380']],
  });

  const singleDel = await handler.execute('deleteGearItemServer', ['Camo Foldable Mat'], 'user-a');
  assert.equal(singleDel.deletedCount, 1, 'delete reports the sheets-row removal');
  assert.equal(singleDel.sheetRemoved, true, 'delete reports the sheets-row was removed');
  assert.deepEqual(
    sheetsDocs.get(sheetKey).rows,
    [['Item', 'Weight'], ['Trail Runners', '380']],
    'deleteGearItemServer removes the row from the sheets Master Gear library'
  );
  assert.ok(
    repoCalls.some((call) => call[0] === 'invalidateCache' && call[1] === 'Master Gear'),
    'deleteGearItemServer invalidates the GearRepository cache'
  );

  sheetsDocs.set(sheetKey, {
    category: 'Master Gear', userId: 'user-a',
    rows: [['Item', 'Weight'], ['Bivy', '500'], ['Pad', '300'], ['Socks', '50']],
  });
  const bulkDel2 = await handler.execute('bulkModifyGearLibraryCsvServer', [['Bivy', 'Pad'], 'delete'], 'user-a');
  assert.equal(bulkDel2.deletedCount, 2, 'bulk delete reports the sheets-row removals (gear_items copies were already deleted)');
  assert.equal(bulkDel2.sheetRemoved, true, 'bulk delete reports the sheets rows were removed');
  assert.deepEqual(
    sheetsDocs.get(sheetKey).rows,
    [['Item', 'Weight'], ['Socks', '50']],
    'bulk delete removes matching rows from the sheets Master Gear library'
  );

  // Edge cases: no matching sheets doc, header-only doc, and a missing
  // item/name column must all no-op without throwing and report
  // sheetRemoved false (the item may legitimately live only in gear_items
  // or only in the client-side cache).
  const noMatch = await handler.execute('deleteGearItemServer', ['Ghost Item'], 'user-a');
  assert.equal(noMatch.deletedCount, 0, 'no matching sheets row → deletedCount 0');
  assert.equal(noMatch.sheetRemoved, false, 'no matching sheets row → sheetRemoved false');
  sheetsDocs.set(sheetKey, { category: 'Master Gear', userId: 'user-a', rows: [['Weight', 'Brand']] });
  const missingCol = await handler.execute('deleteGearItemServer', ['Whatever'], 'user-a');
  assert.equal(missingCol.sheetRemoved, false, 'missing item/name column → no removal, no throw');
  sheetsDocs.set(sheetKey, { category: 'Master Gear', userId: 'user-a', rows: [['Item', 'Weight']] });
  const headerOnly = await handler.execute('deleteGearItemServer', ['Whatever'], 'user-a');
  assert.equal(headerOnly.sheetRemoved, false, 'header-only sheets doc → no removal');

  // ── Regression: add/edit/weight-type must ALSO mirror into the sheets
  // Master Gear library (the dual-store contract the Gear Closet reads via
  // getGearLibraryFull → GearRepository → 'sheets'). Without the mirror,
  // an added item, a renamed item, or a Worn/Consumable flip would revert
  // on the next server fetch — the sibling of the delete resurrection bug.
  sheetsDocs.set(sheetKey, {
    category: 'Master Gear', userId: 'user-a',
    rows: [['Item', 'Brand', 'Weight', 'markedAsWeightType'], ['Trail Runners', 'Altra', '380', '0']],
  });

  const addedMirror = await handler.execute('addGearItemServer', [
    { name: 'New Stove', brand: 'Jetboil', weight: 240, isWorn: false },
  ], 'user-a');
  assert.equal(addedMirror.sheetPersisted, true, 'add reports the sheets mirror write');
  let sheetRows = sheetsDocs.get(sheetKey).rows;
  assert.equal(sheetRows.length, 3, 'add appends a new Master Gear row (header + 2 data rows)');
  assert.equal(sheetRows[2][0], 'New Stove', 'mirrored row carries the new item name');
  assert.equal(sheetRows[2][1], 'Jetboil', 'mirrored row carries the brand');
  assert.equal(sheetRows[2][3], 0, 'mirrored row derives markedAsWeightType from isWorn/isConsumable');

  const editedMirror = await handler.execute('editGearItemServer', [
    'New Stove', { name: 'Rocket Stove', weight: 190 },
  ], 'user-a');
  assert.equal(editedMirror.sheetPersisted, true, 'edit reports the sheets mirror write');
  sheetRows = sheetsDocs.get(sheetKey).rows;
  assert.equal(sheetRows.length, 3, 'edit updates in place, does not append a duplicate');
  assert.equal(sheetRows[2][0], 'Rocket Stove', 'edit renames the Master Gear row (case-insensitive match)');

  const wornFlip = await handler.execute('setGearWeightTypeServer', ['Rocket Stove', 'worn'], 'user-a');
  assert.equal(wornFlip.sheetModified, 1, 'single weight-type flip updates the Master Gear row');
  sheetRows = sheetsDocs.get(sheetKey).rows;
  assert.equal(sheetRows[2][3], 1, 'markedAsWeightType column stores the flipped Worn value');

  const bulkFlip = await handler.execute('bulkModifyGearLibraryCsvServer', [
    ['Rocket Stove', 'Trail Runners'], 'setWeightType:consumable',
  ], 'user-a');
  assert.equal(bulkFlip.sheetModified, 2, 'bulk weight-type flip updates both Master Gear rows');
  sheetRows = sheetsDocs.get(sheetKey).rows;
  assert.equal(sheetRows[1][3], 2, 'Trail Runners row marked Consumable');
  assert.equal(sheetRows[2][3], 2, 'Rocket Stove row marked Consumable');
  assert.ok(
    repoCalls.filter((call) => call[0] === 'invalidateCache' && call[1] === 'Master Gear').length >= 5,
    'add/edit/weight-type mirrors invalidate the GearRepository cache so the next fetch is fresh'
  );

  // ── Regression: add on a user with NO sheets Master Gear doc must create
  // the doc (with the canonical readable header) instead of silently
  // dropping the mirrored row — otherwise a fresh account's first save
  // would never appear in the Gear Closet (getGearLibraryFull reads the
  // sheets library, not 'gear_items').
  const freshUser = 'user-fresh';
  assert.equal(sheetsDocs.has(`${freshUser}:Master Gear`), false, 'precondition: fresh user has no sheets doc');
  const freshAdd = await handler.execute('addGearItemServer', [
    { name: 'First Item', brand: 'Zpacks', weight: 120, markedAsWeightType: 0 },
  ], freshUser);
  assert.equal(freshAdd.sheetPersisted, true, 'add on a fresh user reports the sheets mirror write');
  const freshDoc = sheetsDocs.get(`${freshUser}:Master Gear`);
  assert.ok(freshDoc && Array.isArray(freshDoc.rows), 'missing sheets doc is created');
  assert.equal(freshDoc.rows.length, 2, 'created doc has header + 1 data row');
  assert.equal(String(freshDoc.rows[0][0]).toLowerCase(), 'brand', 'created doc uses the canonical header row');
  const freshNameIdx = freshDoc.rows[0].map((h) => String(h).toLowerCase()).indexOf('item');
  assert.notEqual(freshNameIdx, -1, 'created doc has an item/name column');
  assert.equal(freshDoc.rows[1][freshNameIdx], 'First Item', 'mirrored row carries the new item name');
  assert.ok(
    repoCalls.some((call) => call[0] === 'invalidateCache' && call[1] === 'Master Gear'),
    'fresh-user add invalidates the GearRepository cache so the next fetch is fresh'
  );

  // ── PR: subcategory persists through the dual-store chain ──
  // add → gear_items DTO carries the token array; the sheets mirror writes
  // the ';'-joined cell and even ADDS the column to pre-existing sheets.
  const subAdd = await handler.execute('addGearItemServer', [{
    name: 'Alpha Merino Hoody', category: 'Clothing 🧥',
    subcategory: ['Clothing 🧥>Active Layer'], weight: 180,
  }], 'user-a');
  assert.equal(subAdd.sheetPersisted, true, 'subcategory add reports the sheets mirror write');
  const subDto = (await handler.execute('getGearItems', [], 'user-a')).find((i) => i.name === 'Alpha Merino Hoody');
  assert.deepEqual(subDto.subcategory, ['Clothing 🧥>Active Layer'], 'DTO normalizes subcategory to a token array');
  let subSheet = sheetsDocs.get('user-a:Master Gear').rows;
  const subIdx = subSheet[0].map((h) => String(h).toLowerCase()).indexOf('subcategory');
  assert.notEqual(subIdx, -1, 'mirrored sheet gains a subcategory column');
  const subRow = subSheet.find((r) => String(r[0]).toLowerCase() === 'alpha merino hoody');
  assert.equal(subRow[subIdx], 'Clothing 🧥>Active Layer', 'mirrored row stores the subcategory cell');

  // edit updates the subcategory cell and normalizes a plain string input
  // into the DTO array.
  await handler.execute('editGearItemServer', ['Alpha Merino Hoody', {
    name: 'Alpha Merino Hoody', category: 'Clothing 🧥',
    subcategory: 'Clothing 🧥>Camp Layer',
  }], 'user-a');
  subSheet = sheetsDocs.get('user-a:Master Gear').rows;
  const subRow2 = subSheet.find((r) => String(r[0]).toLowerCase() === 'alpha merino hoody');
  assert.equal(subRow2[subIdx], 'Clothing 🧥>Camp Layer', 'edit updates the subcategory cell');
  const subDto2 = (await handler.execute('getGearItems', [], 'user-a')).find((i) => i.name === 'Alpha Merino Hoody');
  assert.deepEqual(subDto2.subcategory, ['Clothing 🧥>Camp Layer'], 'edit normalizes a string subcategory into the DTO array');

  // ── PR-A8 slice 2: getGearLibraryFull + invalidateGearCache migrated out of
  // the legacy VM-context bridge into this domain handler. They delegate to the
  // GearRepository instance, preserving the prior behavior (and the defensive
  // [] fallback when the repository is unavailable).
  const library = await handler.execute('getGearLibraryFull', [], 'user-a');
  assert.deepEqual(library, [{ item: 'Tent', weight: 900 }, { item: 'Pad', weight: 300 }], 'getGearLibraryFull delegates to GearRepository.getGearLibraryFull');
  assert.ok(repoCalls.some((c) => c[0] === 'getGearLibraryFull'), 'getGearLibraryFull reached the repository');

  const cacheResult = await handler.execute('invalidateGearCache', ['Master Gear'], 'user-a');
  assert.deepEqual(cacheResult, { invalidated: true, sheets: ['Master Gear'] }, 'invalidateGearCache delegates to repository.invalidateCache');
  assert.ok(repoCalls.some((c) => c[0] === 'invalidateCache' && c[1] === 'Master Gear'), 'invalidateGearCache reached the repository with the sheet name');

  // Graceful degradation: a missing repository method must not throw — the
  // prior bridge returned [] / a not-available object rather than 500ing.
  const bareHandler = createGearItemsHandler({ getDb: () => db, getGearRepository: () => null });
  assert.deepEqual(await bareHandler.execute('getGearLibraryFull', [], 'user-a'), [], 'getGearLibraryFull returns [] when the repository is unavailable');
  assert.deepEqual(
    await bareHandler.execute('invalidateGearCache', ['Master Gear'], 'user-a'),
    { invalidated: false, reason: 'GearRepository not available' },
    'invalidateGearCache reports unavailable when the repository is missing'
  );

  // ── PR-A8 slice 3: hasUserGearData + getCategoryValuesServer migrated out
  // of the legacy VM-context bridge into this domain handler.
  // hasUserGearData delegates to the three GearRepository value sheets and
  // returns true when any has more than the header row.
  const hasGear = await handler.execute('hasUserGearData', [], 'user-a');
  assert.equal(hasGear, true, 'hasUserGearData is true when any value sheet has data rows');
  assert.ok(repoCalls.some((c) => c[0] === 'getClothingValues'), 'hasUserGearData reached getClothingValues');
  assert.ok(repoCalls.some((c) => c[0] === 'getSleepValues'), 'hasUserGearData reached getSleepValues');
  assert.ok(repoCalls.some((c) => c[0] === 'getMasterGearValues'), 'hasUserGearData reached getMasterGearValues');

  // getCategoryValuesServer reads the rows for the named category sheet
  // (ImportDialog duplicate-check + seed-merge). Graceful [] on missing data.
  const categoryValues = await handler.execute('getCategoryValuesServer', ['Clothing'], 'user-a');
  assert.deepEqual(categoryValues, [], 'getCategoryValuesServer returns [] when the sheet has no rows');
  sheetsDocs.set('user-a:Clothing', {
    category: 'Clothing', userId: 'user-a', rows: [['Item'], ['Puffy', '300']],
  });
  const seededValues = await handler.execute('getCategoryValuesServer', ['Clothing'], 'user-a');
  assert.deepEqual(
    seededValues,
    [['Item'], ['Puffy', '300']],
    'getCategoryValuesServer returns the stored rows for the category sheet'
  );

  // Graceful degradation for the slice-3 read: a missing repository must not
  // throw — the prior bridge returned false rather than 500ing.
  assert.equal(
    await bareHandler.execute('hasUserGearData', [], 'user-a'),
    false,
    'hasUserGearData returns false when the repository is unavailable'
  );

  // importGearBatch persists targetHeaders+batch rows into gear_items AND
  // mirrors each row into the Master Gear sheet the Gear Closet reads
  // (previously a no-op that discarded every imported row).
  const targetHeaders = ['item', 'brand', 'category', 'weight', 'markedAsWeightType'];
  const imported = await handler.execute('importGearBatch', [targetHeaders, [['Tent', 'BigRock', 'Shelter', '900', '1']], true], 'user-a');
  assert.equal(imported.success, true, 'importGearBatch reports success');
  assert.equal(imported.persisted, true, 'importGearBatch reports persisted');
  assert.equal(imported.count, 1, 'importGearBatch processes 1 row');
  assert.equal(imported.sheetPersisted, 1, 'importGearBatch mirrors the row into the Master Gear sheet');
  // gear_items doc persisted with normalized fields
  const storedItem = docs.get('user-a:Tent');
  assert.ok(storedItem, 'importGearBatch persisted the item to gear_items');
  assert.equal(storedItem.weight, 900, 'importGearBatch normalized weight');
  assert.equal(storedItem.markedAsWeightType, 1, 'importGearBatch normalized markedAsWeightType');
  // Master Gear sheet got the mirrored row
  const masterSheet = sheetsDocs.get('user-a:Master Gear');
  assert.ok(masterSheet && Array.isArray(masterSheet.rows), 'Master Gear sheet doc created with rows');
  assert.ok(
    masterSheet.rows.some((r) => String(r[0]).toLowerCase() === 'tent' || (r[0] && String(r[0]).includes('Tent'))),
    'Master Gear sheet contains the imported item row'
  );

  console.log('gear-items.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gear-items.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
