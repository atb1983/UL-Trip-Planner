'use strict';

const assert = require('node:assert/strict');
const { USER_METHODS, createUserHandler } = require('./user');

async function run() {
  const db = {
    collection(name) {
      return {
        async countDocuments(filter) {
          if (name === 'gear_logic_rules') return 5;
          if (name === 'trip_logs') return 3;
          return 0;
        },
        async updateOne(filter, update) {
          return { modifiedCount: 1 };
        },
      };
    },
  };
  const favoritesRepo = { async getAll() { return [{ name: 'A' }, { name: 'B' }]; } };
  const gearRepo = { async getGearLibraryFull() { return [{ item: 'Tent' }]; } };

  const userHandler = createUserHandler({
    getDb: () => db,
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });

  assert.deepEqual([...USER_METHODS], ['getUserProfileStats', 'getTripLogs', 'saveTripLog', 'syncRecentLocations']);
  assert.equal(userHandler.canHandle('getUserProfileStats'), true);
  assert.equal(userHandler.canHandle('getTripLogs'), true);
  assert.equal(userHandler.canHandle('saveTripLog'), true);
  assert.equal(userHandler.canHandle('syncRecentLocations'), true);
  assert.equal(userHandler.canHandle('nope'), false);

  const stats = await userHandler.execute('getUserProfileStats', [], 'user-a');
  assert.equal(stats.engineRulesCount, 5, 'rules count from gear_logic_rules');
  assert.equal(stats.tripsCount, 3, 'trips from trip_logs');
  assert.equal(stats.favoritesCount, 2, 'favorites from repo');
  assert.equal(stats.gearCount, 1, 'gear from gear repo');

  // Unauthenticated → zeros
  const anonHandler = createUserHandler({
    getDb: () => db,
    getCurrentUser: () => null,
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  assert.deepEqual(await anonHandler.execute('getUserProfileStats', [], 'user-a'),
    { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 });

  // Error → zeros
  const errDb = {
    collection() { return { async countDocuments() { throw new Error('boom'); } }; },
  };
  const errHandler = createUserHandler({
    getDb: () => errDb,
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  assert.deepEqual(await errHandler.execute('getUserProfileStats', [], 'user-a'),
    { engineRulesCount: 0, tripsCount: 0, favoritesCount: 0, gearCount: 0 });

  await assert.rejects(() => userHandler.execute('nope', [], 'user-a'), /Unsupported user RPC method/);
  assert.throws(() => createUserHandler({}), /requires getDb/);

  // getTripLogs — authenticated, user-scoped, DTO-safe, bounded
  const tripDb = {
    collection(name) {
      if (name !== 'trip_logs') return { async countDocuments() { return 0; }, async updateOne() { return { modifiedCount: 1 }; } };
      return {
        find(filter, options) {
          assert.deepEqual(filter, { userId: 'user-a' }, 'getTripLogs scopes by current user');
          assert.ok(options && options.projection && options.projection.userId === 0, 'getTripLogs excludes userId from payload');
          return {
            sort(spec) { assert.ok(spec && spec.timestamp === -1, 'getTripLogs sorts newest-first'); return this; },
            limit(n) { assert.equal(n, 200, 'getTripLogs is bounded'); return this; },
            async toArray() {
              return [{ _id: { toString: () => 'log1' }, userId: 'user-a', title: 'Trip One', timestamp: 123, secret: undefined }];
            },
          };
        },
      };
    },
  };
  const tripHandler = createUserHandler({
    getDb: () => tripDb,
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  const logs = await tripHandler.execute('getTripLogs', [], 'user-a');
  assert.equal(Array.isArray(logs), true);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].id, 'log1', 'maps _id to id');
  assert.equal(logs[0].title, 'Trip One');
  assert.equal(Object.prototype.hasOwnProperty.call(logs[0], 'userId'), false, 'does not leak userId');
  assert.deepEqual(await anonHandler.execute('getTripLogs', [], 'user-a'), [], 'getTripLogs unauthenticated returns empty array');
  const errTripHandler = createUserHandler({
    getDb: () => ({ collection() { return { find() { throw new Error('boom'); } }; } }),
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  assert.deepEqual(await errTripHandler.execute('getTripLogs', [], 'user-a'), [], 'getTripLogs fails closed to empty array');

  // saveTripLog — the archive entry reaches the account, sanitized and
  // idempotent by the client's archiveId (an outbox replay must not duplicate)
  const writes = { updates: [], inserts: [] };
  const logDb = {
    collection(name) {
      assert.equal(name, 'trip_logs', 'saveTripLog writes the trip_logs collection');
      return {
        async updateOne(filter, update, opts) {
          writes.updates.push({ filter, update, opts });
          return { upsertedId: 'new-1' };
        },
        async insertOne(doc) {
          writes.inserts.push(doc);
          return { insertedId: { toString: () => 'ins-1' } };
        },
      };
    },
  };
  const saveHandler = createUserHandler({
    getDb: () => logDb,
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  const saved = await saveHandler.execute('saveTripLog', [{
    archiveId: 'trip-1',
    title: 'Ridge',
    userId: 'attacker',
    _id: 'client-id',
    '$set': { evil: true },
    'a.b': 1,
    createdAt: '1999-01-01',
  }], 'user-a');
  assert.equal(saved.saved, true);
  assert.equal(saved.archiveId, 'trip-1');
  assert.equal(writes.updates.length, 1, 'one upsert, keyed by archiveId');
  assert.deepEqual(writes.updates[0].filter, { userId: 'user-a', archiveId: 'trip-1' });
  assert.equal(writes.updates[0].opts.upsert, true);
  const setDoc = writes.updates[0].update.$set;
  assert.equal(setDoc.userId, 'user-a', 'userId is the session user, never the payload');
  assert.equal(setDoc.title, 'Ridge', 'the real trip fields are stored');
  assert.equal(Object.prototype.hasOwnProperty.call(setDoc, '$set'), false, 'operator keys are stripped');
  assert.equal(Object.prototype.hasOwnProperty.call(setDoc, 'a.b'), false, 'dotted paths are stripped');
  assert.equal(Object.prototype.hasOwnProperty.call(setDoc, '_id'), false, '_id is never client-controlled');
  assert.ok(writes.updates[0].update.$setOnInsert.createdAt, 'createdAt is server-stamped');

  await saveHandler.execute('saveTripLog', [{ title: 'No id' }], 'user-a');
  assert.equal(writes.inserts.length, 1, 'an entry without an archiveId is inserted');
  assert.equal(writes.inserts[0].userId, 'user-a');
  assert.ok(writes.inserts[0].createdAt, 'the insert is timestamped server-side');

  assert.equal((await anonHandler.execute('saveTripLog', [{ title: 'x' }], null)).saved, false,
    'unauthenticated saves fail closed');
  assert.equal((await saveHandler.execute('saveTripLog', [{ notes: 'x'.repeat(70 * 1024) }], 'user-a')).saved, false,
    'an oversized entry is rejected, not stored');
  const brokenSave = createUserHandler({
    getDb: () => ({ collection() { return { async updateOne() { throw new Error('boom'); } }; } }),
    getCurrentUser: () => ({ id: 'user-a' }),
    getFavoritesRepo: () => favoritesRepo,
    getGearRepo: () => gearRepo,
  });
  assert.equal((await brokenSave.execute('saveTripLog', [{ archiveId: 't' }], 'user-a')).saved, false,
    'a DB failure is reported, never thrown at the transport');

  // syncRecentLocations — persists user's recent locations
  const syncResult = await userHandler.execute('syncRecentLocations', [[{ name: 'Madrid', lat: 40.4, lon: -3.7 }]], 'user-a');
  assert.equal(syncResult.success, true, 'syncRecentLocations returns success');
  assert.equal(syncResult.count, 1, 'syncRecentLocations counts synced locations');

  // syncRecentLocations — unauthenticated
  const anonSync = await anonHandler.execute('syncRecentLocations', [[{ name: 'Madrid', lat: 40.4, lon: -3.7 }]], 'user-a');
  assert.equal(anonSync.success, false, 'syncRecentLocations fails for unauthenticated user');

  console.log('user.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('user.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };