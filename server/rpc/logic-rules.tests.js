'use strict';

const assert = require('node:assert/strict');
const {
  LOGIC_RULE_METHODS,
  createLogicRulesHandler,
  defaultBuildRuleKey,
} = require('./logic-rules');

async function run() {
  const documents = [];
  const calls = [];
  const db = {
    collection(name) {
      assert.equal(name, 'gear_logic_rules');
      return {
        async findOne(filter) {
          calls.push(['findOne', filter]);
          return documents.find((doc) => Object.entries(filter).every(([key, value]) => doc[key] === value)) || null;
        },
        async insertOne(document) {
          calls.push(['insertOne', document]);
          documents.push({ ...document });
          return { insertedId: `${documents.length}` };
        },
        async deleteOne(filter) {
          calls.push(['deleteOne', filter]);
          const index = documents.findIndex((doc) => Object.entries(filter).every(([key, value]) => doc[key] === value));
          if (index >= 0) documents.splice(index, 1);
          return { deletedCount: index >= 0 ? 1 : 0 };
        },
      };
    },
  };
  let tick = 1700000000000;
  const handler = createLogicRulesHandler({
    getDb: () => db,
    now: () => new Date(++tick),
    buildRuleKey: defaultBuildRuleKey,
  });

  assert.deepEqual([...LOGIC_RULE_METHODS].sort(), [
    'addLogicRule', 'copyLogicRule', 'deleteLogicRule', 'duplicateLogicRule',
  ].sort());
  assert.equal(handler.canHandle('addLogicRule'), true);
  assert.equal(handler.canHandle('getGearItems'), false);

  const added = await handler.execute('addLogicRule', ['clothing', {
    activity: 'Hiking', temp: 'Cold', loadout: 'Comfort',
    gear: ['Rain jacket'],
    // These fields must never override the authenticated/domain-owned values.
    userId: 'attacker', section: 'attacker-section', key: 'attacker-key',
    createdAt: 'attacker-time', updatedAt: 'attacker-time',
  }], 'user-a');
  assert.equal(added.success, true);
  assert.equal(added.persisted, true);
  assert.equal(added.key, 'hiking_cold_comfort');
  assert.equal(documents[0].userId, 'user-a');
  assert.equal(documents[0].section, 'clothing');
  assert.equal(documents[0].key, 'hiking_cold_comfort');
  assert.notEqual(documents[0].createdAt, 'attacker-time');
  assert.notEqual(documents[0].updatedAt, 'attacker-time');
  assert.deepEqual(documents[0].gear, ['Rain jacket']);

  const missingForOtherUser = await handler.execute('copyLogicRule', ['clothing', 'hiking_cold_comfort'], 'user-b');
  assert.equal(missingForOtherUser.persisted, false);
  assert.equal(documents.length, 1, 'user-b cannot copy user-a rule');

  const copied = await handler.execute('copyLogicRule', ['clothing', 'hiking_cold_comfort'], 'user-a');
  assert.equal(copied.persisted, true);
  assert.equal(copied.newKey, 'hiking_cold_comfort_1700000000002');
  assert.equal(documents.length, 2);
  assert.equal(documents[1].userId, 'user-a');
  assert.equal(documents[1]._id, undefined, 'Mongo identity is not copied');

  const duplicated = await handler.execute('duplicateLogicRule', ['clothing', 'hiking_cold_comfort'], 'user-a');
  assert.equal(duplicated, true, 'duplicateLogicRule preserves the legacy boolean result');
  assert.equal(documents.length, 3);
  assert.equal(documents[2].userId, 'user-a');

  const deleted = await handler.execute('deleteLogicRule', ['clothing', 'hiking_cold_comfort'], 'user-a');
  assert.deepEqual(deleted, { success: true, persisted: true });
  assert.equal(documents.some((doc) => doc.userId === 'user-a' && doc.key === 'hiking_cold_comfort'), false);
  assert.equal(documents.some((doc) => doc.userId === 'user-a' && doc.key === 'hiking_cold_comfort_1700000000002'), true);

  await assert.rejects(
    () => handler.execute('deleteLogicRule', ['clothing', 'hiking_cold_comfort_1700000000002'], ''),
    /user ID is required/
  );
  await assert.rejects(
    () => handler.execute('unknown', [], 'user-a'),
    /Unsupported logic-rule RPC method/
  );

  const failingHandler = createLogicRulesHandler({
    getDb: () => ({ collection: () => ({
      findOne: async () => { throw new Error('storage unavailable'); },
    }) }),
  });
  await assert.rejects(
    () => failingHandler.execute('copyLogicRule', ['clothing', 'missing'], 'user-a'),
    /storage unavailable/
  );

  const addCall = calls.find(([name]) => name === 'insertOne');
  assert.equal(addCall[1].userId, 'user-a');
  assert.ok(calls.every(([, filterOrDocument]) => filterOrDocument.userId === 'user-a' || filterOrDocument.userId === 'user-b'));
  console.log('logic-rules.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('logic-rules.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
