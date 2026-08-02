'use strict';

const assert = require('node:assert/strict');
const { TRIP_STATE_METHODS, createTripStateHandler } = require('./trip-state');
const { rpcSchemas } = require('../rpc-schemas');

async function run() {
  const drafts = new Map();
  const missions = new Map();
  const calls = [];
  const db = {
    collection(name) {
      assert.ok(name === 'trip_drafts' || name === 'mission_states');
      const store = name === 'trip_drafts' ? drafts : missions;
      return {
        async updateOne(filter, update, options = {}) {
          calls.push(['updateOne', name, filter, update, options]);
          const key = name === 'trip_drafts'
            ? `${filter.userId}:${filter.draftKey}`
            : filter.userId;
          const current = store.get(key) || {};
          store.set(key, {
            ...current,
            ...(update.$setOnInsert && !store.has(key) ? update.$setOnInsert : {}),
            ...(update.$set || {}),
          });
          return { modifiedCount: 1, upsertedCount: options.upsert ? 1 : 0 };
        },
        async findOne(filter) {
          calls.push(['findOne', name, filter]);
          const key = name === 'trip_drafts'
            ? `${filter.userId}:${filter.draftKey}`
            : filter.userId;
          return store.get(key) || null;
        },
      };
    },
  };

  let tick = 1700000000000;
  const handler = createTripStateHandler({ getDb: () => db, now: () => new Date(++tick) });

  assert.deepEqual([...TRIP_STATE_METHODS].sort(), [
    'getMissionState', 'getTripDraft', 'saveMissionState', 'saveTripDraft',
  ].sort());
  assert.equal(handler.canHandle('saveTripDraft'), true);
  assert.equal(handler.canHandle('saveFavouritePlace'), false);
  assert.equal(rpcSchemas.saveTripDraft.safeParse(['active', { destination: 'Lake' }]).success, true);
  assert.equal(rpcSchemas.getTripDraft.safeParse([]).success, true);
  assert.equal(rpcSchemas.saveMissionState.safeParse([{ isMissionLocked: true }]).success, true);
  assert.equal(rpcSchemas.getMissionState.safeParse([]).success, true);

  const draft = await handler.execute('saveTripDraft', ['active', {
    destination: 'Lake',
    crew: ['Alex'],
    userId: 'attacker',
    createdAt: 'attacker-created',
    updatedAt: 'attacker-updated',
  }], 'user-a');
  assert.deepEqual(draft, { success: true, persisted: true, draftKey: 'active' });
  const savedDraft = drafts.get('user-a:active');
  assert.equal(savedDraft.userId, 'user-a');
  assert.equal(savedDraft.data.destination, 'Lake');
  assert.equal(savedDraft.data.userId, 'attacker', 'draft data remains application data, not document identity');
  assert.notEqual(savedDraft.createdAt, 'attacker-created');
  assert.notEqual(savedDraft.updatedAt, 'attacker-updated');

  await handler.execute('saveTripDraft', [undefined, { destination: 'Ridge' }], 'user-b');
  assert.deepEqual(await handler.execute('getTripDraft', [], 'user-a'), {
    destination: 'Lake', crew: ['Alex'], userId: 'attacker', createdAt: 'attacker-created', updatedAt: 'attacker-updated',
  });
  assert.deepEqual(await handler.execute('getTripDraft', [], 'user-b'), { destination: 'Ridge' });

  const mission = await handler.execute('saveMissionState', [{
    isMissionLocked: true,
    missionDeployedAt: '2026-08-02T10:00:00.000Z',
    userId: 'attacker',
  }], 'user-a');
  assert.deepEqual(mission, { success: true, persisted: true });
  assert.equal(missions.get('user-a').userId, 'user-a');
  assert.deepEqual(await handler.execute('getMissionState', [], 'user-a'), {
    isMissionLocked: true,
    missionDeployedAt: '2026-08-02T10:00:00.000Z',
    userId: 'attacker',
  });
  assert.equal(await handler.execute('getMissionState', [], 'user-b'), null);

  await assert.rejects(
    () => handler.execute('saveTripDraft', ['active', null], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /Draft data/.test(error.message),
  );
  await assert.rejects(
    () => handler.execute('saveMissionState', [null], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /Mission state/.test(error.message),
  );
  await assert.rejects(
    () => handler.execute('getMissionState', [], ''),
    /user ID is required/,
  );
  await assert.rejects(
    () => handler.execute('unknown', [], 'user-a'),
    /Unsupported trip-state RPC method/,
  );

  assert.ok(calls.length >= 5);
  assert.ok(calls.every((call) => {
    const filter = call[2];
    return filter.userId === 'user-a' || filter.userId === 'user-b';
  }));
  console.log('trip-state.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('trip-state.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
