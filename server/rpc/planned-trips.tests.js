'use strict';

/**
 * server/rpc/planned-trips.tests.js — the user's future trips.
 *
 * What is worth asserting here, and why:
 *
 *  1. THE ALLOWLIST/SHAPE CONTRACT. The three methods exist, an unknown method
 *     is refused, and the Zod schema is precise: a wrong-typed field, an
 *     unknown key, a non-ISO date and an out-of-range number all fail BEFORE
 *     the handler runs. These are the "server-side bounding" half of §3.5.
 *  2. OWNERSHIP. `userId` comes from the transport, never the body: a payload
 *     naming `userId`/`_id`/`createdAt`/`updatedAt` cannot set them, and one
 *     user's list never contains another's rows. This is the authz half.
 *  3. IDEMPOTENT UPSERT. A replayed save (the offline outbox re-sends the same
 *     item) updates one document and keeps the ORIGINAL createdAt — otherwise
 *     reconnecting would duplicate the user's trip.
 *  4. UNSTATED STAYS UNSTATED. Clearing an optional field must clear it: a
 *     vanished distance must not be resurrected by the DTO or the update.
 */

const assert = require('node:assert/strict');
const {
  PLANNED_TRIP_METHODS,
  PLANNED_TRIPS_COLLECTION,
  createPlannedTripsHandler,
  toPlannedTripDto,
} = require('./planned-trips');
const { rpcSchemas } = require('../rpc-schemas');

async function run() {
  const docs = new Map();
  const calls = [];
  const keyFor = (userId, id) => `${userId}:${id}`;
  const db = {
    collection(name) {
      assert.equal(name, PLANNED_TRIPS_COLLECTION);
      return {
        find(filter) {
          calls.push(['find', filter]);
          let values = [...docs.values()].filter((doc) => doc.userId === filter.userId);
          return {
            sort(spec) {
              calls.push(['sort', spec]);
              values = values.sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
              return this;
            },
            limit(max) { calls.push(['limit', max]); return this; },
            async toArray() { return values; },
          };
        },
        async updateOne(filter, update, options = {}) {
          calls.push(['updateOne', filter, update, options]);
          const key = keyFor(filter.userId, filter.id);
          const existed = docs.has(key);
          docs.set(key, {
            ...(existed ? docs.get(key) : (update.$setOnInsert || {})),
            ...(update.$set || {}),
          });
          return { modifiedCount: existed ? 1 : 0, upsertedCount: existed ? 0 : 1 };
        },
        async deleteOne(filter) {
          calls.push(['deleteOne', filter]);
          const deleted = docs.delete(keyFor(filter.userId, filter.id));
          return { deletedCount: deleted ? 1 : 0 };
        },
      };
    },
  };

  let tick = 1700000000000;
  const handler = createPlannedTripsHandler({ getDb: () => db, now: () => new Date(++tick) });

  // ── 1. allowlist + shape ────────────────────────────────────────────────
  assert.deepEqual([...PLANNED_TRIP_METHODS].sort(), [
    'deletePlannedTrip', 'listPlannedTrips', 'savePlannedTrip',
  ].sort());
  assert.equal(handler.canHandle('savePlannedTrip'), true);
  assert.equal(handler.canHandle('saveTripDraft'), false, 'the draft store is a different owner');
  assert.equal(handler.canHandle('getCrewMembers'), false);
  await assert.rejects(() => handler.execute('nope', [], 'user-a'), /Unsupported planned-trip RPC method/);

  const good = { id: 'pt-1', name: 'Picos traverse', activity: 'hiking', startDate: '2026-11-02', durationDays: 4, distanceKm: 41.5, elevationGain: 1200, location: 'Picos de Europa', notes: 'late season' };
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([good]).success, true, 'the real form shape validates');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([Object.assign({}, good, { name: 7 })]).success, false, 'a non-string name is rejected');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([Object.assign({}, good, { startDate: '02/11/2026' })]).success, false, 'a non-ISO date is rejected');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([Object.assign({}, good, { durationDays: -1 })]).success, false, 'a negative span is rejected');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([Object.assign({}, good, { elevationGain: 1e9 })]).success, false, 'an out-of-range elevation is rejected');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([Object.assign({}, good, { junk: true })]).success, false, 'an unknown key is rejected, not tolerated');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([{ id: 'pt-1', name: 'x', startDate: '2026-11-02' }]).success, true, 'the optional fields really are optional');
  assert.equal(rpcSchemas.listPlannedTrips.safeParse([]).success, true);
  assert.equal(rpcSchemas.listPlannedTrips.safeParse(['x']).success, false, 'the list read takes no arguments');
  assert.equal(rpcSchemas.deletePlannedTrip.safeParse(['  pt-1  ']).data[0], 'pt-1', 'the id is trimmed');
  assert.equal(rpcSchemas.deletePlannedTrip.safeParse([{ $ne: 'pt-1' }]).success, false, 'a filter object is not an id');

  // ── 2. ownership ────────────────────────────────────────────────────────
  const saved = await handler.execute('savePlannedTrip', [Object.assign({}, good, {
    userId: 'attacker', _id: 'fake', createdAt: 'fake-time', updatedAt: 'fake-time',
  })], 'user-a');
  assert.deepEqual(saved, { success: true, persisted: true, id: 'pt-1' });
  const stored = docs.get('user-a:pt-1');
  assert.equal(stored.userId, 'user-a', 'the document identity is the transport user');
  assert.equal(stored._id, undefined, 'a client-supplied _id never lands');
  assert.notEqual(stored.updatedAt, 'fake-time');
  assert.notEqual(stored.createdAt, 'fake-time');
  const originalCreatedAt = stored.createdAt;

  await handler.execute('savePlannedTrip', [{ id: 'pt-2', name: 'Someone else', startDate: '2026-12-01' }], 'user-b');

  const listA = await handler.execute('listPlannedTrips', [], 'user-a');
  const listB = await handler.execute('listPlannedTrips', [], 'user-b');
  assert.equal(listA.length, 1, "a user's list contains only their own rows");
  assert.equal(listB.length, 1, 'and so does the other user\'s');
  assert.equal(listA[0].id, 'pt-1');
  assert.equal(listA[0].userId, undefined, 'userId never leaves the server');
  await assert.rejects(() => handler.execute('listPlannedTrips', [], ''), /user ID is required/);
  await assert.rejects(() => handler.execute('listPlannedTrips', [], null), /user ID is required/);

  // ── 3. idempotent upsert (the outbox replay) ─────────────────────────────
  const replay = await handler.execute('savePlannedTrip', [Object.assign({}, good, { name: 'Picos traverse (revised)' })], 'user-a');
  assert.equal(replay.persisted, true);
  assert.equal(docs.size, 2, 'a replayed save updates one document — it does not add a second trip');
  assert.equal(docs.get('user-a:pt-1').name, 'Picos traverse (revised)');
  assert.equal(docs.get('user-a:pt-1').createdAt, originalCreatedAt, 'createdAt survives the replay');
  assert.notEqual(docs.get('user-a:pt-1').updatedAt, originalCreatedAt, 'updatedAt moves');

  // ── 4. unstated stays unstated ──────────────────────────────────────────
  await handler.execute('savePlannedTrip', [{ id: 'pt-1', name: 'Picos traverse (revised)', startDate: '2026-11-02' }], 'user-a');
  const cleared = docs.get('user-a:pt-1');
  assert.equal(cleared.distanceKm == null, true, 'a cleared distance is cleared, not left behind');
  assert.equal(cleared.elevationGain == null, true);
  const clearedDto = toPlannedTripDto(cleared);
  assert.equal('distanceKm' in clearedDto, false, 'and the DTO omits it rather than reporting a zero');
  assert.equal('durationDays' in clearedDto, false);

  // ── delete is scoped, and idempotent ────────────────────────────────────
  assert.deepEqual(await handler.execute('deletePlannedTrip', ['pt-1'], 'user-a'),
    { success: true, persisted: true, id: 'pt-1' });
  assert.equal(docs.has('user-a:pt-1'), false);
  assert.equal(docs.has('user-b:pt-2'), true, "a delete cannot reach another user's row");
  assert.deepEqual(await handler.execute('deletePlannedTrip', ['pt-1'], 'user-a'),
    { success: true, persisted: true, id: 'pt-1' }, 'a second delete is a no-op, not an error');
  await assert.rejects(() => handler.execute('deletePlannedTrip', [''], 'user-a'), /id is required/);

  // ── the DTO is an allowlist, not a spread ───────────────────────────────
  assert.deepEqual(toPlannedTripDto({
    _id: 'mongo', userId: 'user-a', id: 'pt-9', name: 'Ridge', activity: 'walk',
    startDate: '2026-11-02', durationDays: 2, distanceKm: 12, elevationGain: 300,
    location: 'Ridge', notes: 'note', createdAt: 'x', updatedAt: 'y', secret: 'nope',
  }), {
    id: 'pt-9', name: 'Ridge', type: 'trip', activity: 'walk', startDate: '2026-11-02',
    // Always-present strings (the planner row's colour, reminder, status and
    // recurrence), mirroring `name`/`activity`: empty is a value, not a gap.
    color: '', remind: '', status: '', recurrence: null,
    // The optional MEASUREMENTS stay absent when unstated (see §4 above).
    // Legacy `notes` is read as canonical `description`.
    durationDays: 2, distanceKm: 12, elevationGain: 300, location: 'Ridge', description: 'note',
  });
  assert.equal(toPlannedTripDto({ name: 'no id' }), null, 'a row with no id is dropped, not rendered');
  assert.equal(toPlannedTripDto(null), null);

  // A handler with no database fails closed rather than pretending to save.
  const noDb = createPlannedTripsHandler({ getDb: () => null });
  await assert.rejects(() => noDb.execute('listPlannedTrips', [], 'user-a'), /Database is temporarily unavailable/);

  // ── schema: a null recurrence is a stated "no rule" ──────────────────────
  // The calendar's whole-record save sends `recurrence: null` for a trip that
  // does not repeat — the same shape `toPlannedTripDto` returns. Validation
  // rejected it while the handler was already ready for null, so the save
  // failed with VALIDATION_ERROR before it ever reached the database.
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([{
    id: 'pt-1', name: 'test', type: 'trip', startDate: '2026-11-11', recurrence: null,
  }]).success, true, 'a null recurrence passes validation');
  assert.equal(rpcSchemas.savePlannedTrip.safeParse([{
    id: 'pt-1', name: 'test', startDate: '2026-11-11', recurrence: { freq: 'hourly' },
  }]).success, false, 'an unknown frequency is still rejected');

  console.log('planned-trips.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('planned-trips.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
