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

  assert.deepEqual([...USER_METHODS], ['getUserProfileStats', 'getTripLogs', 'syncRecentLocations']);
  assert.equal(userHandler.canHandle('getUserProfileStats'), true);
  assert.equal(userHandler.canHandle('getTripLogs'), true);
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