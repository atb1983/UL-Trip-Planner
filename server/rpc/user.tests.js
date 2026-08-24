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

  assert.deepEqual([...USER_METHODS], ['getUserProfileStats']);
  assert.equal(userHandler.canHandle('getUserProfileStats'), true);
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

  console.log('user.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('user.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };