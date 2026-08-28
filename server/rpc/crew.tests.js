'use strict';

const assert = require('node:assert/strict');
const { CREW_METHODS, createCrewHandler } = require('./crew');
const { rpcSchemas } = require('../rpc-schemas');

async function run() {
  const docs = new Map();
  const calls = [];
  const keyFor = (userId, memberId) => `${userId}:${memberId}`;
  const db = {
    collection(name) {
      assert.equal(name, 'crew_members');
      return {
        find(filter) {
          calls.push(['find', filter]);
          const values = [...docs.values()].filter((doc) => doc.userId === filter.userId);
          return {
            sort(sortSpec) {
              assert.deepEqual(sortSpec, { sortOrder: 1 });
              return this;
            },
            limit(max) {
              assert.equal(max, 500);
              return this;
            },
            async toArray() { return values.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)); },
          };
        },
        async updateOne(filter, update, options = {}) {
          calls.push(['updateOne', filter, update, options]);
          const key = keyFor(filter.userId, filter.memberId);
          const current = docs.get(key) || {};
          docs.set(key, {
            ...current,
            ...(update.$setOnInsert && !docs.has(key) ? update.$setOnInsert : {}),
            ...(update.$set || {}),
          });
          return { modifiedCount: 1, upsertedCount: options.upsert ? 1 : 0 };
        },
        async deleteOne(filter) {
          calls.push(['deleteOne', filter]);
          const deleted = docs.delete(keyFor(filter.userId, filter.memberId));
          return { deletedCount: deleted ? 1 : 0 };
        },
        async bulkWrite(operations) {
          calls.push(['bulkWrite', operations]);
          for (const operation of operations) {
            const { filter, update } = operation.updateOne;
            const key = keyFor(filter.userId, filter.memberId);
            docs.set(key, { ...(docs.get(key) || { userId: filter.userId, memberId: filter.memberId }), ...update.$set });
          }
          return { modifiedCount: operations.length };
        },
      };
    },
  };
  let tick = 1700000000000;
  const handler = createCrewHandler({ getDb: () => db, now: () => new Date(++tick) });

  assert.deepEqual([...CREW_METHODS].sort(), [
    'deleteCrewMember', 'getCrewMembers', 'reorderCrewMembers', 'saveCrewMember',
  ].sort());
  assert.equal(handler.canHandle('saveCrewMember'), true);
  assert.equal(handler.canHandle('getGearItems'), false);
  assert.equal(rpcSchemas.saveCrewMember.safeParse([{ memberId: 'explorer-1', name: 'Alex' }]).success, true);
  assert.equal(rpcSchemas.saveCrewMember.safeParse([{ memberId: { $ne: null }, name: 'Alex' }]).success, false);
  assert.equal(rpcSchemas.deleteCrewMember.safeParse([{ $ne: 'explorer-1' }]).success, false);
  assert.equal(rpcSchemas.reorderCrewMembers.safeParse([[{ $gt: 'explorer-1' }]]).success, false);

  const saved = await handler.execute('saveCrewMember', [{
    memberId: 'explorer-1', name: 'Alex', type: 'explorer', sortOrder: 4,
    userId: 'attacker', _id: 'fake-id', createdAt: 'fake-time', updatedAt: 'fake-time',
  }], 'user-a');
  assert.deepEqual(saved, { success: true, persisted: true, memberId: 'explorer-1' });
  assert.equal(docs.get('user-a:explorer-1').userId, 'user-a');
  assert.equal(docs.get('user-a:explorer-1').name, 'Alex');
  assert.equal(docs.get('user-a:explorer-1')._id, undefined);
  assert.notEqual(docs.get('user-a:explorer-1').updatedAt, 'fake-time');

  await handler.execute('saveCrewMember', [{ memberId: 'explorer-2', name: 'Sam', type: 'explorer', sortOrder: 1 }], 'user-a');
  await handler.execute('saveCrewMember', [{ memberId: 'other-1', name: 'Other', type: 'explorer' }], 'user-b');
  const members = await handler.execute('getCrewMembers', [], 'user-a');
  assert.deepEqual(members.map((member) => member.memberId), ['explorer-2', 'explorer-1']);
  assert.equal(members.every((member) => member.type === 'explorer'), true, 'DTO keeps client-facing type field');
  assert.equal(members.every((member) => member.userId === undefined), true, 'DTO never leaks userId');
  assert.equal(members.every((member) => member.createdAt === undefined && member.updatedAt === undefined), true, 'DTO never leaks timestamps');
  assert.equal(members.every((member) => member._id === undefined && typeof member.id === 'string'), true, 'DTO exposes string id, never raw _id');

  // Avatar round-trip: CrewPanel saves/reads imgUrl; the DTO must preserve it
  // (and mirror it into the legacy imageUrl field) so avatars survive reload.
  await handler.execute('saveCrewMember', [{
    memberId: 'img-1', name: 'Pup', type: 'partner', sortOrder: 9,
    imgUrl: '/assets/svg/adventure%20crew/pet/adventure%20crew%20-%20full%20pet.svg',
    petSize: 'large',
  }], 'user-a');
  const withImg = await handler.execute('getCrewMembers', [], 'user-a');
  const pup = withImg.find((member) => member.memberId === 'img-1');
  assert.equal(pup.imgUrl, '/assets/svg/adventure%20crew/pet/adventure%20crew%20-%20full%20pet.svg', 'DTO preserves imgUrl across save → get');
  assert.equal(pup.imageUrl, pup.imgUrl, 'DTO mirrors imgUrl into the legacy imageUrl field');
  assert.equal(pup.petSize, 'large', 'DTO preserves petSize across save → get');

  const reordered = await handler.execute('reorderCrewMembers', [['explorer-1', 'explorer-2']], 'user-a');
  assert.deepEqual(reordered, { success: true, persisted: true, count: 2 });
  assert.equal(docs.get('user-a:explorer-1').sortOrder, 0);
  assert.equal(docs.get('user-a:explorer-2').sortOrder, 1);
  assert.equal(docs.get('user-b:other-1').sortOrder, undefined);

  const deleted = await handler.execute('deleteCrewMember', ['explorer-2'], 'user-a');
  assert.deepEqual(deleted, { success: true, persisted: true, memberId: 'explorer-2' });
  assert.equal(docs.has('user-a:explorer-2'), false);
  assert.equal(docs.has('user-b:other-1'), true);

  assert.deepEqual(await handler.execute('reorderCrewMembers', [[]], 'user-a'), { success: true, persisted: true, count: 0 });
  await assert.rejects(() => handler.execute('saveCrewMember', [{ memberId: 'missing-name' }], 'user-a'), (error) => error.code === 'VALIDATION_ERROR');
  await assert.rejects(() => handler.execute('deleteCrewMember', ['explorer-1'], ''), /user ID is required/);
  await assert.rejects(() => handler.execute('unknown', [], 'user-a'), /Unsupported crew RPC method/);

  assert.ok(calls.some(([name]) => name === 'find'));
  const scopedCalls = calls.filter(([name]) => ['find', 'updateOne', 'deleteOne'].includes(name));
  assert.ok(scopedCalls.every((call) => {
    const candidate = call[1];
    return !candidate || typeof candidate !== 'object' || candidate.userId === 'user-a' || candidate.userId === 'user-b';
  }));
  console.log('crew.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('crew.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
