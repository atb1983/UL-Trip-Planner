/**
 * Utils/UserContext.tests.js — PR-R1.8 companion test for the browser-safe
 * current-user accessor.
 *
 * Two resolution paths are covered:
 *  1. Bridge path: when the server's AsyncLocalStorage bridge
 *     (`globalThis.__tdGetCurrentUser`) is installed, the accessor returns
 *     the ALS-bound user (installed via server/user-context.js runWithUser).
 *  2. Fallback path: with no bridge, it reads the legacy
 *     `globalThis.currentUser` mirror (browser bundles / unscoped paths),
 *     and returns null when neither is present.
 */

import { getCurrentUser, getCurrentUserId } from './UserContext.mjs';
import { runWithUser } from '../server/user-context.js';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/UserContext.tests.js FAILED:', message);
    process.exit(1);
  }
};

const userA = { id: 'aaa', email: 'a@example.com' };
const legacyUser = { id: 'legacy', email: 'legacy@example.com' };

// 1. Bridge path — the ALS store wins inside a runWithUser context.
(async () => {
  let inside = null;
  let insideId = null;
  await runWithUser(userA, async () => {
    inside = getCurrentUser();
    insideId = getCurrentUserId();
  });
  assert(inside && inside.id === 'aaa', 'bridge path returns the ALS-bound user');
  assert(insideId === 'aaa', 'bridge path returns the ALS user id');

  // 2. Fallback path — no bridge present, legacy mirror is read.
  // Temporarily remove the bridge to simulate a browser bundle, set the
  // legacy mirror, and confirm the accessor falls back to it.
  const bridge = globalThis.__tdGetCurrentUser;
  try {
    delete globalThis.__tdGetCurrentUser;
    const before = getCurrentUser();
    assert(before === null, 'no bridge + no mirror → null');
    globalThis.currentUser = legacyUser;
    const fallback = getCurrentUser();
    assert(fallback && fallback.id === 'legacy', 'no bridge → legacy mirror fallback');
    assert(getCurrentUserId() === 'legacy', 'no bridge → legacy id fallback');
    delete globalThis.currentUser;
    assert(getCurrentUser() === null, 'mirror removed → null again');
  } finally {
    if (bridge) globalThis.__tdGetCurrentUser = bridge;
    else delete globalThis.__tdGetCurrentUser;
  }

  console.log('Utils/UserContext.tests.js: all assertions passed');
})().catch((err) => {
  console.error('Utils/UserContext.tests.js FAILED:', err);
  process.exit(1);
});
