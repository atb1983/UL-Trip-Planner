'use strict';

const assert = require('node:assert/strict');
const { GEAR_LOGIC_METHODS, createGearLogicHandler } = require('./gear-logic');
const { rpcSchemas } = require('../rpc-schemas');

async function run() {
  const docs = new Map();
  const calls = [];
  const keyFor = (userId, section, key) => `${userId}:${section}:${key}`;
  const db = {
    collection(name) {
      assert.equal(name, 'gear_logic_rules');
      return {
        async updateOne(filter, update) {
          calls.push(['updateOne', filter, update]);
          const id = keyFor(filter.userId, filter.section, filter.key);
          docs.set(id, { ...(docs.get(id) || { userId: filter.userId, section: filter.section, key: filter.key }), ...(update.$set || {}) });
          return { modifiedCount: 1 };
        },
        find(filter) {
          calls.push(['find', filter]);
          const values = [...docs.values()].filter((doc) => Object.entries(filter).every(([key, value]) => doc[key] === value));
          return {
            limit(max) { assert.equal(max, 2000); return this; },
            async toArray() { return values; },
          };
        },
        async insertMany(documents, options) {
          calls.push(['insertMany', documents, options]);
          for (const document of documents) {
            const id = keyFor(document.userId, document.section, document.key);
            if (docs.has(id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
            docs.set(id, { ...document });
          }
          return { insertedCount: documents.length };
        },
      };
    },
  };
  let tick = 1700000000000;
  const handler = createGearLogicHandler({
    getDb: () => db,
    getGearLogicService: () => ({
      async getClothingLogicData(overrides) {
        assert.deepEqual(overrides, {});
        return [{ key: 'default-clothing', active: 'jacket' }];
      },
      async getSleepLogicData(overrides, activity) {
        assert.deepEqual(overrides, {});
        assert.equal(activity, 'hiking');
        return [{ key: 'default-sleep', pad: 'foam' }];
      },
    }),
    now: () => new Date(++tick),
  });

  assert.deepEqual([...GEAR_LOGIC_METHODS].sort(), [
    'exportLogicRules', 'getClothingLogicData', 'getSleepLogicData', 'getUserLogicRules',
    'importCSVRules', 'importDefaultRules', 'resetGearOverride', 'updateGearOverride',
  ].sort());
  assert.equal(handler.canHandle('getClothingLogicData'), true);
  assert.equal(handler.canHandle('saveTripDraft'), false);
  assert.equal(rpcSchemas.updateGearOverride.safeParse(['clothing', 'cold', { active: 'Rain jacket' }]).success, true);
  assert.equal(rpcSchemas.importCSVRules.safeParse(['Logic', [{ key: 'cold' }]]).success, true);
  assert.equal(rpcSchemas.exportLogicRules.safeParse([]).success, true);
  assert.equal(rpcSchemas.getUserLogicRules.safeParse([]).success, true);

  assert.deepEqual(await handler.execute('getClothingLogicData', [{}], 'user-a'), [{ key: 'default-clothing', active: 'jacket' }]);
  assert.deepEqual(await handler.execute('getSleepLogicData', [{}, null], 'user-a'), [{ key: 'default-sleep', pad: 'foam' }]);
  const importedDefaults = await handler.execute('importDefaultRules', ['sleep'], 'user-a');
  assert.deepEqual(importedDefaults, { success: true, persisted: true, count: 1 });
  assert.equal(docs.get('user-a:sleep:default-sleep').userId, 'user-a');
  assert.equal(docs.get('user-a:sleep:default-sleep').pad, 'foam');

  await handler.execute('updateGearOverride', ['clothing', 'cold', {
    active: 'Rain jacket', shell: 'Wind shirt', userId: 'attacker', _id: 'bad', createdAt: 'bad',
  }], 'user-a');
  const updated = docs.get('user-a:clothing:cold');
  assert.equal(updated.userId, 'user-a');
  assert.equal(updated.active, 'Rain jacket');
  assert.equal(updated.userId, 'user-a');
  assert.equal(updated._id, undefined);
  assert.notEqual(updated.updatedAt, undefined);
  assert.equal(updated.createdAt, undefined);

  await handler.execute('updateGearOverride', ['clothing', 'other', { userId: 'user-a', key: 'attacker-key', updatedAt: 'bad', $where: 'bad' }], 'user-b');
  const other = docs.get('user-b:clothing:other');
  assert.equal(other.userId, 'user-b');
  assert.equal(other.key, 'other');
  assert.equal(other.updatedAt instanceof Date, true);
  assert.equal(other.$where, undefined);

  await handler.execute('resetGearOverride', ['clothing', 'cold'], 'user-a');
  assert.equal(docs.get('user-a:clothing:cold').active, '-');
  assert.equal(docs.get('user-a:clothing:cold').base, '-');

  const imported = await handler.execute('importCSVRules', ['sleep', [{
    section: 'clothing', key: 'sleep-1', activity: 'hiking', active: 'bag', userId: 'attacker', _id: 'bad',
  }]], 'user-a');
  assert.deepEqual(imported, { success: true, persisted: true, count: 1 });
  assert.equal(docs.get('user-a:clothing:sleep-1').userId, 'user-a');
  assert.equal(docs.get('user-a:clothing:sleep-1').section, 'clothing');
  assert.equal(docs.get('user-a:clothing:sleep-1')._id, undefined);

  const all = await handler.execute('getUserLogicRules', [], 'user-a');
  assert.equal(all.clothing.length, 2);
  assert.equal(all.sleep.length, 1, 'imported default sleep rule remains user-scoped');
  assert.equal((await handler.execute('getUserLogicRules', [], 'user-b')).clothing.length, 1);
  // PR-R1.2: rule DTOs never leak persistence fields.
  assert.equal(all.clothing.every((r) => r.userId === undefined), true, 'rule DTO never leaks userId');
  assert.equal(all.clothing.every((r) => r.createdAt === undefined && r.updatedAt === undefined), true, 'rule DTO never leaks timestamps');
  assert.equal(all.clothing.every((r) => r._id === undefined && typeof r.id === 'string'), true, 'rule DTO exposes string id, never raw _id');
  const coldRule = all.clothing.find((r) => r.key === 'cold');
  assert.equal(coldRule.active, '-', 'rule DTO reflects the reset state, rule fields preserved');
  assert.equal(coldRule.section, 'clothing', 'rule DTO keeps section');

  const csv = await handler.execute('exportLogicRules', ['clothing'], 'user-a');
  assert.equal(csv[0][0], 'section');
  assert.equal(csv[0][1], 'key');
  assert.equal(csv.length, 3);
  assert.equal(csv[1][1], 'cold');

  await assert.rejects(() => handler.execute('updateGearOverride', ['clothing', 'cold', {}], ''), /user ID is required/);
  await assert.rejects(() => handler.execute('unknown', [], 'user-a'), /Unsupported gear-logic RPC method/);
  const scopedCalls = calls.filter(([name]) => name === 'updateOne' || name === 'find');
  assert.ok(scopedCalls.every((call) => call[1].userId === 'user-a' || call[1].userId === 'user-b'));
  const importCall = calls.find(([name]) => name === 'insertMany');
  assert.ok(importCall[1].every((document) => document.userId === 'user-a'));
  console.log('gear-logic.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('gear-logic.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
