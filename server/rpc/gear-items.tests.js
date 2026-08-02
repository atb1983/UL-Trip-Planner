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
  console.log('gear-items.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gear-items.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
