'use strict';

const assert = require('node:assert/strict');
const { GEAR_METHODS, createGearItemsHandler } = require('./gear-items');

async function run() {
  const docs = new Map();
  const calls = [];
  const keyFor = (userId, name) => `${userId}:${name}`;
  const db = {
    collection(name) {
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
          return {
            limit() {
              return {
                async toArray() {
                  const out = [];
                  for (const [key, doc] of docs.entries()) {
                    if (key.startsWith(filter.userId + ':')) out.push({ ...doc });
                  }
                  return out;
                },
              };
            },
          };
        },
      };
    },
  };
  let tick = 1700000000000;
  const handler = createGearItemsHandler({ getDb: () => db, now: () => new Date(++tick) });

  assert.deepEqual([...GEAR_METHODS].sort(), [
    'addGearItemServer', 'bulkModifyGearLibraryCsvServer', 'deleteGearItemServer',
    'editGearItemServer', 'getGearItems', 'importGearItemsBulk',
    'seedCategoryServer', 'setGearWeightTypeServer',
  ].sort());
  assert.equal(handler.canHandle('getGearItems'), true, 'getGearItems is a gear-domain read');
  assert.equal(handler.canHandle('importGearItemsBulk'), true, 'importGearItemsBulk is a gear-domain write');

  const added = await handler.execute('addGearItemServer', [{
    name: 'Tent', brand: 'Acme', weight: 900, tags: 'shelter, three-season',
    userId: 'attacker', createdAt: 'attacker-time',
  }], 'user-a');
  assert.deepEqual(added, { success: true, persisted: true, name: 'Tent' });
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

  const seeded = await handler.execute('seedCategoryServer', [
    'Master Gear', [['Item', 'Weight', 'userId'], ['Bivy', '500', 'attacker'], ['Pad', '300', 'attacker']],
  ], 'user-a');
  assert.equal(seeded.count, 2);
  assert.equal(docs.has('user-a:Bivy'), true);
  assert.equal(docs.get('user-a:Bivy').userId, 'user-a', 'CSV userId cannot override authenticated ownership');
  assert.equal(docs.get('user-a:Bivy').name, 'Bivy');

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
  assert.equal(deleted.deletedCount, 2);

  await assert.rejects(
    () => handler.execute('addGearItemServer', [{ brand: 'Missing name' }], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /Item name/.test(error.message),
  );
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
  assert.equal(list.some((i) => i.userId !== undefined), false, 'no item in the list leaks userId');
  console.log('gear-items.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gear-items.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
