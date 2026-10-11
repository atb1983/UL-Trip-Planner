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

  // ── The draft blob round-trips: create → UPDATE → read ────────────────
  // TODO item: "date-time round-trips survive a create / update / read cycle,
  // incl the empty form". The handler stores the draft as ONE opaque blob
  // (`$set: { data }`) and returns it verbatim, so nothing is coerced on the
  // way in or the way out. That is precisely what needs pinning: every layer
  // between the range picker and Mongo is a place a "helpful" normalization
  // could appear, and a normalization here would rewrite a value the caller
  // chose (an empty form is a USER ANSWER, not a missing one).
  const RT = 'user-rt';
  const roundTrip = async (value) => {
    await handler.execute('saveTripDraft', ['rt', value], RT);
    return handler.execute('getTripDraft', ['rt'], RT);
  };

  const RT_BLOB = {
    startDate: '2026-10-11T08:00',
    endDate: '',
    durationDays: 1.5,
    when: { startDate: '2026-10-11T08:00', durationKey: '' },
    optional: null,
    nested: { a: 1, b: { c: 2 } },
    list: [1, 'x', null],
  };
  assert.deepEqual(await roundTrip(RT_BLOB), RT_BLOB,
    'create → read: every value comes back exactly as sent — the empty form (\'\'), an explicit null, a fractional day count, a nested object and an array included');

  const updated = await roundTrip({
    startDate: '2026-12-24T06:30',
    endDate: '',
    when: { startDate: '2026-12-24T06:30' },
    nested: { a: 9 },
  });
  assert.equal(updated.startDate, '2026-12-24T06:30', 'update → read: the new date-time lands');
  assert.equal(updated.endDate, '', 'update → read: the empty form survives an update too (never rewritten to null)');
  assert.deepEqual(updated.nested, { a: 9 },
    'update → read: a nested object is REPLACED wholesale, never deep-merged — a merge would resurrect the fields a caller deliberately removed');
  assert.deepEqual(updated.when, { startDate: '2026-12-24T06:30' },
    'update → read: `when.durationKey` is gone because the sender did not include it — the blob is the whole draft, not a patch');
  assert.equal(Object.prototype.hasOwnProperty.call(updated, 'list'), false,
    'update → read: a field the sender omits is GONE, not carried over from the previous save');
  assert.equal(Object.prototype.hasOwnProperty.call(updated, 'optional'), false,
    'update → read: no default is injected for an optional field the draft never states');

  const minimal = await roundTrip({ startDate: '' });
  assert.deepEqual(Object.keys(minimal), ['startDate'],
    'a draft states only what it has: the handler injects no null/never-ever default anywhere');
  assert.equal(minimal.startDate, '',
    'and the empty form is a stated VALUE, not an absent one: it survives as an empty string rather than being normalized to null');
  assert.equal((await roundTrip({ startDate: null })).startDate, null,
    'an explicit null is the meaning the caller stated, preserved as null (the meaningful negative is the caller’s to state)');

  const asDate = await roundTrip({ startDate: new Date('2026-01-02T03:04:05Z') });
  assert.ok(asDate.startDate instanceof Date && asDate.startDate.toISOString() === '2026-01-02T03:04:05.000Z',
    'a Date object is neither stringified nor re-parsed by the handler: the RPC transport is JSON, so the string form is what a browser sends, and the server must not invent a second normalization');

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
  // Every db call is user-scoped, and the round-trip block above adds its own
  // third user — the check is that no call reaches Mongo without a userId in
  // the filter, not that only two users exist in the file.
  const SCOPED_USERS = new Set(['user-a', 'user-b', 'user-rt']);
  assert.ok(calls.every((call) => SCOPED_USERS.has(call[2].userId)));
  console.log('trip-state.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('trip-state.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
