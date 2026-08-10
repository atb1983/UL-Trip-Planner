'use strict';

/**
 * server/rpc-concurrency.tests.js — PR-R5.5 concurrency matrix (foundation).
 *
 * Runs two authenticated users through OVERLAPPING RPC handler operations on
 * a shared in-memory database fake with artificial per-operation latency, and
 * proves:
 *
 *   1. Concurrent writes from user A and user B never bleed into each other.
 *   2. Each user's reads return only their own rows (no cross-read), even
 *      though the async operations interleave.
 *   3. The user-scoped handler boundary — an explicit authenticated userId
 *      resolved from the AsyncLocalStorage request context, never a shared
 *      ambient global — is what makes isolation hold under overlap.
 *   4. PR-A4: the legacy `globalThis.currentUser` mirror is retired — the
 *      RPC transport resolves identity exclusively from the ALS store (see
 *      server.js `/api/rpc` + server/user-context.js), and the ambient
 *      mirror stays undefined throughout (asserted below).
 *
 * This is the server-side foundation of the R5.5 matrix. Browser-level
 * logout/login and offline/retry flows remain tracked separately in the
 * roadmap (they require a browser/E2E environment).
 */

const assert = require('node:assert/strict');
const { runWithUser, getCurrentUser } = require('./user-context');
const { createFavouritesHandler } = require('./rpc/favourites');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Build an in-memory favourite_places fake with per-operation latency so the
 * two users' work genuinely overlaps. Storage is keyed by `${userId}:${id}` —
 * a mirror of what real MongoDB rows look like (userId-scoped documents).
 */
function createLatentFakeDb() {
  const store = new Map();
  const keyFor = (userId, id) => `${userId}:${id}`;
  const db = {
    collection(name) {
      assert.equal(name, 'favourite_places');
      return {
        find(filter) {
          // Synchronous cursor shape (as the real driver returns); the async
          // latency lives in toArray() so the handler's chain works.
          const rows = [...store.values()]
            .filter((doc) => doc.userId === filter.userId)
            .sort((a, b) => b.createdAt - a.createdAt);
          return {
            sort() { return this; },
            limit() { return this; },
            async toArray() {
              await delay(12); // force overlap with the other user's operations
              return rows;
            },
          };
        },
        async updateOne(filter, update, options = {}) {
          await delay(15);
          const key = keyFor(filter.userId, filter.id);
          const current = store.get(key) || {};
          store.set(key, {
            ...current,
            ...(update.$setOnInsert && !store.has(key) ? update.$setOnInsert : {}),
            ...(update.$set || {}),
          });
          return { modifiedCount: 1, upsertedCount: options.upsert ? 1 : 0 };
        },
        async deleteOne(filter) {
          await delay(10);
          return { deletedCount: store.delete(keyFor(filter.userId, filter.id)) ? 1 : 0 };
        },
      };
    },
    // Test hook — not part of the handler contract.
    _countByUser(userId) {
      return [...store.values()].filter((doc) => doc.userId === userId).length;
    },
  };
  return db;
}

const userA = { id: 'user-a', email: 'a@example.com' };
const userB = { id: 'user-b', email: 'b@example.com' };

async function run() {
  const db = createLatentFakeDb();
  let tick = 1700000000000;
  const handler = createFavouritesHandler({
    getDb: () => db,
    now: () => new Date(++tick),
  });

  // Emulate the transport: resolve userId from the ALS request context, then
  // delegate to the handler. This is the shape server.js uses for extracted
  // RPC slices (runWithUser(currentUser, ...) around the handler call).
  async function save(user, id, name) {
    return runWithUser(user, async () => {
      const userId = getCurrentUser().id;
      assert.equal(userId, user.id, 'ALS resolves the correct user for this request');
      return handler.execute('saveFavouritePlace', [{ id, name }], userId);
    });
  }
  async function readAll(user) {
    return runWithUser(user, () => {
      const userId = getCurrentUser().id;
      return handler.execute('getFavouritePlaces', [], userId);
    });
  }

  // Two users save several places concurrently, interleaving their awaits.
  const [a1, a2, b1, b2] = await Promise.all([
    save(userA, 'a-1', 'A first'),
    save(userA, 'a-2', 'A second'),
    save(userB, 'b-1', 'B first'),
    save(userB, 'b-2', 'B second'),
  ]);
  assert.deepEqual(a1, { success: true, persisted: true, id: 'a-1' });
  assert.deepEqual(a2, { success: true, persisted: true, id: 'a-2' });
  assert.deepEqual(b1, { success: true, persisted: true, id: 'b-1' });
  assert.deepEqual(b2, { success: true, persisted: true, id: 'b-2' });

  // No cross-write: each user owns exactly its own rows.
  assert.equal(db._countByUser('user-a'), 2, 'user A owns exactly 2 rows');
  assert.equal(db._countByUser('user-b'), 2, 'user B owns exactly 2 rows');

  // No cross-read: concurrent reads return only the caller's rows, and the
  // read of A never surfaces B's data (and vice versa) even under overlap.
  const [readsA, readsB] = await Promise.all([readAll(userA), readAll(userB)]);
  assert.deepEqual(readsA.map((p) => p.id).sort(), ['a-1', 'a-2']);
  assert.deepEqual(readsB.map((p) => p.id).sort(), ['b-1', 'b-2']);
  // The RPC DTO strips the internal userId (PR-R1.2 safe projection) — rows
  // must NOT carry it, and the id-list checks above already prove isolation.
  // Also assert the two callers' result sets are disjoint (no cross-read).
  for (const row of [...readsA, ...readsB]) {
    assert.equal(row.userId, undefined, 'userId is stripped from RPC responses (safe DTO)');
  }
  const idsA = new Set(readsA.map((p) => p.id));
  for (const row of readsB) assert.ok(!idsA.has(row.id), 'B never reads A rows');

  // Mixed interleave: A saves a new place while B deletes one, then both read
  // again — the shared fake must still keep them fully isolated.
  await Promise.all([
    save(userA, 'a-3', 'A third'),
    runWithUser(userB, () => handler.execute('deleteFavouritePlace', ['b-1'], 'user-b')),
  ]);
  assert.equal(db._countByUser('user-a'), 3);
  assert.equal(db._countByUser('user-b'), 1);
  const [finalA, finalB] = await Promise.all([readAll(userA), readAll(userB)]);
  assert.deepEqual(finalA.map((p) => p.id).sort(), ['a-1', 'a-2', 'a-3']);
  assert.deepEqual(finalB.map((p) => p.id).sort(), ['b-2']);

  // Outside any ALS run, getCurrentUser() is null — the handler path cannot
  // accidentally read a stale shared user.
  assert.equal(getCurrentUser(), null, 'no user context leaks outside a request');

  // PR-A4: the legacy ambient `globalThis.currentUser` mirror is retired —
  // the transport must never write it, so it stays undefined across the
  // entire overlapping run (a regression gate against re-introducing the
  // cross-user hazard). The ALS bridge remains the only identity source.
  assert.equal(globalThis.currentUser, undefined,
    'globalThis.currentUser mirror is never written (PR-A4 retirement)');

  console.log('rpc-concurrency.tests.js: all assertions passed');
}

run().catch((err) => {
  console.error('rpc-concurrency.tests.js FAILED:', err);
  process.exit(1);
});
