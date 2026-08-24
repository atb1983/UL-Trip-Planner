'use strict';

const assert = require('node:assert/strict');
const { FAVOURITE_METHODS, createFavouritesHandler } = require('./favourites');
const { rpcSchemas } = require('../rpc-schemas');

/**
 * PR-A8 slice 6 — the six American-spelling favourite-place RPCs migrated
 * out of the legacy VM-context bridge into this handler. They delegate to
 * the boot-time FavoritePlacesRepository; this fake mirrors its contract
 * (getAll / add / deleteByName / updateByName / addMany) so the delegation
 * and fallback behavior is proven without a database.
 */

/** Build a repo fake with introspection. */
function makeRepoFake(state = {}) {
  const calls = [];
  const places = state.places || [];
  const repo = {
    calls,
    places, // exposed so tests can seed state directly
    async getAll() {
      calls.push(['getAll']);
      return places.slice();
    },
    async add(place) {
      calls.push(['add', place]);
      return 'inserted-id-1';
    },
    async deleteByName(name) {
      calls.push(['deleteByName', name]);
      const idx = places.findIndex((p) => p.name === name);
      if (idx === -1) return false;
      places.splice(idx, 1);
      return true;
    },
    async updateByName(name, updates) {
      calls.push(['updateByName', name, updates]);
      const place = places.find((p) => p.name === name);
      if (!place) return false;
      Object.assign(place, updates);
      return true;
    },
    async addMany(list) {
      calls.push(['addMany', list]);
      places.push(...list);
      return { insertedCount: list.length };
    },
  };
  return repo;
}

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
  const repo = makeRepoFake();
  const handler = createFavouritesHandler({
    getDb: () => db,
    now: () => new Date(++tick),
    getFavouritePlacesRepo: () => repo,
  });

  assert.deepEqual([...FAVOURITE_METHODS].sort(), [
    'addFavoritePlaceEnriched',
    'deleteFavoritePlace',
    'deleteFavouritePlace',
    'getFavoritePlaces',
    'getFavouritePlaces',
    'saveFavouritePlace',
    'saveMultipleFavoritePlaces',
    'updateFavoriteNote',
    'updateFavoritePlace',
  ].sort());
  assert.equal(handler.canHandle('saveFavouritePlace'), true);
  assert.equal(handler.canHandle('getFavoritePlaces'), true, 'American spelling now domain-handled');
  assert.equal(handler.canHandle('addFavoritePlaceEnriched'), true);
  assert.equal(handler.canHandle('not-a-method'), false);
  assert.equal(rpcSchemas.saveFavouritePlace.safeParse([{
    id: 'place-1', name: 'Lake View', lat: 51.05, lon: -3.1,
  }]).success, true);
  assert.equal(rpcSchemas.getFavouritePlaces.safeParse([]).success, true);
  assert.equal(rpcSchemas.deleteFavouritePlace.safeParse(['place-1']).success, true);

  // ── British-spelling methods (canonical favourite_places store) ──────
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
    (error) => error.code === 'VALIDATION_ERROR' && /id and name/.test(error.message)
  );

  const scopedCalls = calls.filter(([name]) => ['find', 'updateOne', 'deleteOne'].includes(name));
  assert.ok(scopedCalls.every((call) => call[1].userId === 'user-a' || call[1].userId === 'user-b'));

  // ── PR-A8 slice 6: American-spelling repository delegates ───────────
  // getFavoritePlaces → repo.getAll()
  const all = await handler.execute('getFavoritePlaces', [], 'user-a');
  assert.deepEqual(repo.calls.at(-1), ['getAll']);
  assert.ok(Array.isArray(all));

  // addFavoritePlaceEnriched → repo.add()
  const added = await handler.execute('addFavoritePlaceEnriched', [{ name: 'New Spot', lat: 1 }], 'user-a');
  assert.deepEqual(added, { success: true, place: { name: 'New Spot', lat: 1, _id: 'inserted-id-1' } });
  assert.deepEqual(repo.calls.at(-1), ['add', { name: 'New Spot', lat: 1 }]);

  // Seed the fake so delete/update have a target (mirrors a real user's
  // existing saved favorite).
  repo.places.push({ name: 'Old Spot', note: '' });

  // deleteFavoritePlace → repo.deleteByName()
  const delRes = await handler.execute('deleteFavoritePlace', ['Old Spot'], 'user-a');
  assert.deepEqual(repo.calls.at(-1), ['deleteByName', 'Old Spot']);
  assert.equal(delRes, true);

  // updateFavoritePlace → repo.updateByName()
  repo.places.push({ name: 'Old Spot 2', note: '' });
  const updRes = await handler.execute('updateFavoritePlace', ['Old Spot 2', { note: 'x' }], 'user-a');
  assert.deepEqual(repo.calls.at(-1), ['updateByName', 'Old Spot 2', { note: 'x' }]);
  assert.equal(updRes, true);

  // updateFavoriteNote → repo.updateByName(name, { note })
  const noteRes = await handler.execute('updateFavoriteNote', ['Old Spot 2', 'new note'], 'user-a');
  assert.deepEqual(repo.calls.at(-1), ['updateByName', 'Old Spot 2', { note: 'new note' }]);
  assert.equal(noteRes.success, true);
  assert.equal(noteRes.persisted, true);

  // saveMultipleFavoritePlaces → repo.addMany()
  const multiRes = await handler.execute('saveMultipleFavoritePlaces', [[{ name: 'A' }, { name: 'B' }]], 'user-a');
  assert.deepEqual(repo.calls.at(-1), ['addMany', [{ name: 'A' }, { name: 'B' }]]);
  assert.equal(multiRes.success, true);
  assert.equal(multiRes.count, 2);

  // ── Fallback behavior (no repo) ─────────────────────────────────────
  const noRepoHandler = createFavouritesHandler({
    getDb: () => db,
    getFavouritePlacesRepo: () => null,
  });

  assert.deepEqual(await noRepoHandler.execute('getFavoritePlaces', [], 'user-a'), []);
  const noRepoAdd = await noRepoHandler.execute('addFavoritePlaceEnriched', [{ name: 'X' }], 'user-a');
  assert.equal(noRepoAdd.success, true);
  assert.equal(noRepoAdd.persisted, false);
  assert.match(noRepoAdd.note, /no repo/);
  assert.equal(await noRepoHandler.execute('deleteFavoritePlace', ['X'], 'user-a'), true);
  assert.equal(await noRepoHandler.execute('updateFavoritePlace', ['X', {}], 'user-a'), false);
  const noRepoNote = await noRepoHandler.execute('updateFavoriteNote', ['X', 'n'], 'user-a');
  assert.equal(noRepoNote.success, true);
  assert.equal(noRepoNote.persisted, false);
  const noRepoMulti = await noRepoHandler.execute('saveMultipleFavoritePlaces', [[{ name: 'Y' }]], 'user-a');
  assert.equal(noRepoMulti.success, true);
  assert.equal(noRepoMulti.persisted, false);
  assert.equal(noRepoMulti.count, 1);

  // ── Repo error → graceful contract (never throws to the client) ────
  const failingRepo = {
    getAll: async () => { throw new Error('boom getAll'); },
    add: async () => { throw new Error('boom add'); },
    deleteByName: async () => { throw new Error('boom del'); },
    updateByName: async () => { throw new Error('boom upd'); },
    addMany: async () => { throw new Error('boom many'); },
  };
  const failingHandler = createFavouritesHandler({
    getDb: () => db,
    getFavouritePlacesRepo: () => failingRepo,
  });
  assert.deepEqual(await failingHandler.execute('getFavoritePlaces', [], 'user-a'), []);
  const failAdd = await failingHandler.execute('addFavoritePlaceEnriched', [{ name: 'X' }], 'user-a');
  assert.equal(failAdd.success, false);
  assert.match(failAdd.error, /boom add/);
  assert.equal(await failingHandler.execute('deleteFavoritePlace', ['X'], 'user-a'), false);
  assert.equal(await failingHandler.execute('updateFavoritePlace', ['X', {}], 'user-a'), false);
  const failNote = await failingHandler.execute('updateFavoriteNote', ['X', 'n'], 'user-a');
  assert.equal(failNote.success, false);
  const failMulti = await failingHandler.execute('saveMultipleFavoritePlaces', [[{ name: 'Y' }]], 'user-a');
  assert.equal(failMulti.success, false);

  console.log('favourites.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('favourites.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };