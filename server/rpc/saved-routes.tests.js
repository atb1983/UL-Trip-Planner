'use strict';

/**
 * server/rpc/saved-routes.tests.js — account-backed saved-route library.
 *
 * Covers ownership, the DTO allowlist, idempotent upsert (client-generated id),
 * delete scoping, and the Zod boundary. No database is required: the fake
 * collection records the calls and behaves like the two operations the handler
 * uses.
 */

const assert = require('node:assert/strict');
const {
  SAVED_ROUTE_METHODS,
  SAVED_ROUTE_LIMIT,
  createSavedRoutesHandler,
} = require('./saved-routes');
const { rpcSchemas } = require('../rpc-schemas');

function makeDb(seed = []) {
  const docs = seed.map((doc) => ({ ...doc }));
  const calls = [];
  return {
    docs,
    calls,
    collection(name) {
      assert.equal(name, 'saved_routes', 'the handler owns the saved_routes collection');
      return {
        find(filter) {
          calls.push(['find', filter]);
          return {
            sort(spec) {
              calls.push(['sort', spec]);
              return {
                limit(limit) {
                  calls.push(['limit', limit]);
                  return {
                    async toArray() {
                      return docs
                        .filter((doc) => doc.userId === filter.userId)
                        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
                        .slice(0, limit)
                        .map((doc) => ({ ...doc }));
                    },
                  };
                },
              };
            },
          };
        },
        async updateOne(filter, update, options) {
          calls.push(['updateOne', filter, update, options]);
          const index = docs.findIndex(
            (doc) => doc.userId === filter.userId && doc.id === filter.id,
          );
          if (index === -1) {
            docs.push({ ...filter, ...(update.$setOnInsert || {}), ...(update.$set || {}) });
          } else {
            docs[index] = { ...docs[index], ...(update.$set || {}) };
          }
          return { acknowledged: true };
        },
        async deleteOne(filter) {
          calls.push(['deleteOne', filter]);
          const before = docs.length;
          const kept = docs.filter(
            (doc) => !(doc.userId === filter.userId && doc.id === filter.id),
          );
          docs.length = 0;
          docs.push(...kept);
          return { deletedCount: before - kept.length };
        },
      };
    },
  };
}

const ROUTE = {
  id: 'sr-1',
  name: 'Ridge loop',
  activity: 'hiking',
  distance: 12.5,
  ascent: 640,
  duration: 16200,
  createdAt: 1700000000000,
  waypoints: [{ lat: 47.1, lon: 11.2, name: 'Trailhead' }],
  routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[11.2, 47.1], [11.3, 47.2]] } },
};

async function main() {
  assert.deepEqual([...SAVED_ROUTE_METHODS].sort(),
    ['deleteSavedRoute', 'listSavedRoutes', 'saveSavedRoute'], 'the allowlist is explicit');

  // Schema boundary: a route needs an id + name, and the list/delete shapes are
  // positional and tight.
  assert.equal(rpcSchemas.saveSavedRoute.safeParse([ROUTE]).success, true);
  assert.equal(rpcSchemas.saveSavedRoute.safeParse([{ name: 'no id' }]).success, false,
    'a route without an id is rejected');
  assert.equal(rpcSchemas.saveSavedRoute.safeParse([{ id: 'x', name: '' }]).success, false,
    'an empty name is rejected');
  assert.equal(rpcSchemas.listSavedRoutes.safeParse([]).success, true);
  assert.equal(rpcSchemas.listSavedRoutes.safeParse(['x']).success, false);
  assert.equal(rpcSchemas.deleteSavedRoute.safeParse(['sr-1']).success, true);
  assert.equal(rpcSchemas.getSyncRevisions.safeParse([]).success, true);

  // 1. Save is scoped by the authenticated user and ignores identity fields in
  // the payload.
  {
    const db = makeDb();
    const handler = createSavedRoutesHandler({ getDb: () => db, now: () => new Date('2026-01-01T00:00:00Z') });
    const evil = { ...ROUTE, userId: 'someone-else', _id: 'hacked' };
    const result = await handler.execute('saveSavedRoute', [evil], 'user-a');
    assert.deepEqual(result, { success: true, persisted: true, id: 'sr-1' });
    assert.equal(db.docs.length, 1);
    assert.equal(db.docs[0].userId, 'user-a', 'the transport identity owns the document');
    assert.equal(db.docs[0]._id, undefined, 'a payload _id is not copied');
    assert.equal(db.docs[0].name, 'Ridge loop');
  }

  // 2. Replaying the same save updates one document and keeps createdAt.
  {
    const db = makeDb();
    const handler = createSavedRoutesHandler({ getDb: () => db });
    await handler.execute('saveSavedRoute', [ROUTE], 'user-a');
    await handler.execute('saveSavedRoute', [{ ...ROUTE, name: 'Renamed', createdAt: 1800000000000 }], 'user-a');
    assert.equal(db.docs.length, 1, 'client id is the upsert key, not a new row');
    assert.equal(db.docs[0].name, 'Renamed');
    assert.equal(db.docs[0].createdAt, ROUTE.createdAt, 'the original createdAt survives an edit');
  }

  // 3. List returns only the caller's routes, newest first, and the DTO never
  // leaks storage identity.
  {
    const db = makeDb([
      { ...ROUTE, userId: 'user-b', id: 'sr-b' },
      { ...ROUTE, userId: 'user-a', id: 'sr-a', createdAt: 1000 },
      { ...ROUTE, userId: 'user-a', id: 'sr-c', createdAt: 3000 },
    ]);
    const handler = createSavedRoutesHandler({ getDb: () => db });
    const rows = await handler.execute('listSavedRoutes', [], 'user-a');
    assert.deepEqual(rows.map((r) => r.id), ['sr-c', 'sr-a']);
    assert.equal(rows[0].userId, undefined);
    assert.equal(rows[0]._id, undefined);
    assert.equal(rows[0].waypoints.length, 1);
    const limitCall = db.calls.find((c) => c[0] === 'limit');
    assert.equal(limitCall[1], SAVED_ROUTE_LIMIT);
  }

  // 4. Delete is scoped: the same id under another user is untouched.
  {
    const db = makeDb([
      { ...ROUTE, userId: 'user-a', id: 'sr-1' },
      { ...ROUTE, userId: 'user-b', id: 'sr-1' },
    ]);
    const handler = createSavedRoutesHandler({ getDb: () => db });
    await handler.execute('deleteSavedRoute', ['sr-1'], 'user-a');
    assert.equal(db.docs.length, 1);
    assert.equal(db.docs[0].userId, 'user-b');
  }

  // 5. Fail closed: no user, no database, unknown method.
  {
    const handler = createSavedRoutesHandler({ getDb: () => makeDb() });
    await assert.rejects(() => handler.execute('listSavedRoutes', [], ''), /user ID is required/);
    await assert.rejects(() => handler.execute('listSavedRoutes', [], null), /user ID is required/);
    await assert.rejects(() => handler.execute('nope', [], 'user-a'), /Unsupported/);
    const noDb = createSavedRoutesHandler({ getDb: () => null });
    await assert.rejects(() => noDb.execute('listSavedRoutes', [], 'user-a'), /Database is temporarily unavailable/);
  }

  console.log('saved-routes.tests.js: all assertions passed');
}

main().catch((error) => {
  console.error('saved-routes.tests.js FAILED:', error);
  process.exit(1);
});
