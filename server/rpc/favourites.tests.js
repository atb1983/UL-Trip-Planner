'use strict';

const assert = require('node:assert/strict');
const { FAVOURITE_METHODS, createFavouritesHandler } = require('./favourites');
const { rpcSchemas } = require('../rpc-schemas');

async function run() {
  const docs = new Map();
  const calls = [];
  const keyFor = (userId, id) => `${userId}:${id}`;
  const db = {
    collection(name) {
      assert.equal(name, 'favourite_places');
      return {
        find(filter) {
          calls.push(['find', filter]);
          const values = [...docs.values()]
            .filter((doc) => doc.userId === filter.userId)
            .sort((a, b) => b.createdAt - a.createdAt);
          return {
            sort(sortSpec) {
              assert.deepEqual(sortSpec, { createdAt: -1 });
              return this;
            },
            limit(max) {
              assert.equal(max, 1000);
              return this;
            },
            async toArray() { return values; },
          };
        },
        async updateOne(filter, update, options = {}) {
          calls.push(['updateOne', filter, update, options]);
          const key = keyFor(filter.userId, filter.id);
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
          const existed = docs.delete(keyFor(filter.userId, filter.id));
          return { deletedCount: existed ? 1 : 0 };
        },
      };
    },
  };

  let tick = 1700000000000;
  const handler = createFavouritesHandler({
    getDb: () => db,
    now: () => new Date(++tick),
  });

  assert.deepEqual([...FAVOURITE_METHODS].sort(), [
    'deleteFavouritePlace', 'getFavouritePlaces', 'saveFavouritePlace',
  ].sort());
  assert.equal(handler.canHandle('saveFavouritePlace'), true);
  assert.equal(handler.canHandle('getFavoritePlaces'), false);
  assert.equal(rpcSchemas.saveFavouritePlace.safeParse([{
    id: 'place-1', name: 'Lake View', lat: 51.05, lon: -3.1,
  }]).success, true);
  assert.equal(rpcSchemas.getFavouritePlaces.safeParse([]).success, true);
  assert.equal(rpcSchemas.deleteFavouritePlace.safeParse(['place-1']).success, true);

  const saved = await handler.execute('saveFavouritePlace', [{
    id: 'place-1',
    name: 'Lake View',
    lat: 51.05,
    lon: -3.1,
    note: 'Good sunrise spot',
    userId: 'attacker',
    _id: 'attacker-id',
    createdAt: 'attacker-created',
    updatedAt: 'attacker-updated',
    '$where': 'malicious',
    'profile.secret': 'malicious',
  }], 'user-a');
  assert.deepEqual(saved, { success: true, persisted: true, id: 'place-1' });
  const savedDoc = docs.get('user-a:place-1');
  assert.equal(savedDoc.userId, 'user-a');
  assert.equal(savedDoc.name, 'Lake View');
  assert.equal(savedDoc.note, 'Good sunrise spot');
  assert.equal(savedDoc._id, undefined);
  assert.equal(savedDoc['$where'], undefined);
  assert.equal(savedDoc['profile.secret'], undefined);
  assert.notEqual(savedDoc.createdAt, 'attacker-created');
  assert.notEqual(savedDoc.updatedAt, 'attacker-updated');

  await handler.execute('saveFavouritePlace', [{ id: 'place-2', name: 'Ridge Camp', lat: 52, lon: -2 }], 'user-a');
  await handler.execute('saveFavouritePlace', [{ id: 'place-1', name: 'Other User Place' }], 'user-b');
  const userAPlaces = await handler.execute('getFavouritePlaces', [], 'user-a');
  assert.deepEqual(userAPlaces.map((place) => place.id), ['place-2', 'place-1']);
  assert.equal(userAPlaces.every((place) => place.userId === undefined), true, 'DTO never leaks userId');
  assert.equal(userAPlaces.every((place) => place.createdAt === undefined && place.updatedAt === undefined), true, 'DTO never leaks timestamps');
  assert.equal(userAPlaces.every((place) => place._id === undefined), true, 'DTO never leaks raw _id');
  assert.equal(userAPlaces[0].name, 'Ridge Camp', 'DTO keeps client-facing fields');

  const otherUserDelete = await handler.execute('deleteFavouritePlace', ['place-1'], 'user-b');
  assert.deepEqual(otherUserDelete, { success: true, persisted: true, id: 'place-1' });
  assert.equal(docs.has('user-a:place-1'), true);
  assert.equal(docs.has('user-b:place-1'), false);

  const deleted = await handler.execute('deleteFavouritePlace', ['place-1'], 'user-a');
  assert.deepEqual(deleted, { success: true, persisted: true, id: 'place-1' });
  assert.equal(docs.has('user-a:place-1'), false);

  await assert.rejects(
    () => handler.execute('saveFavouritePlace', [{ id: 'missing-name' }], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /id and name/.test(error.message),
  );
  await assert.rejects(
    () => handler.execute('deleteFavouritePlace', [''], 'user-a'),
    (error) => error.code === 'VALIDATION_ERROR' && /id is required/.test(error.message),
  );
  await assert.rejects(
    () => handler.execute('deleteFavouritePlace', ['place-2'], ''),
    /user ID is required/,
  );
  await assert.rejects(
    () => handler.execute('unknown', [], 'user-a'),
    /Unsupported favourite-place RPC method/,
  );

  const scopedCalls = calls.filter(([name]) => ['find', 'updateOne', 'deleteOne'].includes(name));
  assert.ok(scopedCalls.every((call) => call[1].userId === 'user-a' || call[1].userId === 'user-b'));
  console.log('favourites.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('favourites.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
