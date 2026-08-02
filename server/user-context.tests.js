'use strict';

/**
 * server/user-context.tests.js — PR-R1.8 per-request user context tests.
 *
 * Proves the AsyncLocalStorage contract:
 *  1. runWithUser binds the user for the full async chain (across awaits).
 *  2. Concurrent runs are isolated — a slow request A can never observe
 *     request B's user (the exact race the old globalThis.currentUser
 *     mirror had).
 *  3. getCurrentUser() returns null outside any run.
 *  4. The globalThis bridge that browser-safe ESM readers use returns the
 *     ALS store, so Utils/UserContext.mjs resolves the right user.
 */

const assert = require('node:assert/strict');
const { runWithUser, getCurrentUser } = require('./user-context');

const userA = { id: 'aaa', email: 'a@example.com' };
const userB = { id: 'bbb', email: 'b@example.com' };

// 1. Synchronous + async binding
let seenSync = null;
runWithUser(userA, () => {
  seenSync = getCurrentUser();
});
assert.deepEqual(seenSync, userA, 'getCurrentUser inside runWithUser returns the bound user');

// 2. Context survives awaits
(async () => {
  let afterAwait = null;
  await runWithUser(userA, async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    afterAwait = getCurrentUser();
  });
  assert.deepEqual(afterAwait, userA, 'ALS store survives an await inside the run');

  // 3. Null outside any run (after the microtask completes, the store is
  // cleaned up automatically — no manual delete required).
  const outside = getCurrentUser();
  assert.equal(outside, null, 'getCurrentUser outside a run returns null');

  // 4. Concurrent isolation — the core regression test. Two requests run
  // interleaved; each must keep seeing its own user even though their
  // awaits resolve in a different order.
  const order = [];
  const promiseA = runWithUser(userA, async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    order.push('A:' + (getCurrentUser() && getCurrentUser().id));
    return getCurrentUser();
  });
  const promiseB = runWithUser(userB, async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    order.push('B:' + (getCurrentUser() && getCurrentUser().id));
    return getCurrentUser();
  });
  const [resultA, resultB] = await Promise.all([promiseA, promiseB]);
  assert.equal(resultA.id, 'aaa', 'request A observes user A');
  assert.equal(resultB.id, 'bbb', 'request B observes user B');
  assert.deepEqual(order.sort(), ['A:aaa', 'B:bbb'], 'each interleaved request saw only its own user');

  // 5. Bridge used by Utils/UserContext.mjs — the globalThis bridge
  // resolves to the ALS store for the current context.
  let bridgeUser = null;
  await runWithUser(userB, async () => {
    const bridge = globalThis.__tdGetCurrentUser;
    assert.equal(typeof bridge, 'function', 'bridge is installed as a function');
    bridgeUser = bridge();
  });
  assert.equal(bridgeUser && bridgeUser.id, 'bbb', 'globalThis bridge returns the ALS store');

  console.log('user-context.tests.js: all assertions passed');
})().catch((err) => {
  console.error('user-context.tests.js FAILED:', err);
  process.exit(1);
});
