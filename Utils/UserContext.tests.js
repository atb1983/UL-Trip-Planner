/**
 * Utils/UserContext.tests.js — PR-R1.8 companion test for the browser-safe
 * current-user accessor (updated for PR-A4).
 *
 * Resolution contract after the mirror retirement:
 *  1. Bridge path: when the server's AsyncLocalStorage bridge
 *     (`globalThis.__tdGetCurrentUser`) is installed, the accessor returns
 *     the ALS-bound user (installed via server/user-context.js runWithUser).
 *  2. No-bridge path: the accessor returns null — the legacy
 *     `globalThis.currentUser` mirror is RETIRED (PR-A4) and is never
 *     consulted, even if a stale copy exists. This is a regression gate
 *     against anyone re-introducing the ambient mirror read.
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
const staleMirrorUser = { id: 'legacy', email: 'legacy@example.com' };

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

  // 2. No-bridge path — PR-A4: the legacy `globalThis.currentUser` mirror
  // is retired and must NOT be consulted. Simulate a browser bundle by
  // removing the bridge and planting a stale mirror; the accessor must
  // still return null (the stale global is ignored, not read).
  const bridge = globalThis.__tdGetCurrentUser;
  try {
    delete globalThis.__tdGetCurrentUser;
    globalThis.currentUser = staleMirrorUser;
    const noBridge = getCurrentUser();
    assert(noBridge === null, 'no bridge → null even with a stale mirror present (mirror retired)');
    assert(getCurrentUserId() === null, 'no bridge → null id (mirror not consulted)');
    delete globalThis.currentUser;
    assert(getCurrentUser() === null, 'no bridge + no mirror → null');
  } finally {
    if (bridge) globalThis.__tdGetCurrentUser = bridge;
    else delete globalThis.__tdGetCurrentUser;
  }

  console.log('Utils/UserContext.tests.js: all assertions passed');
})().catch((err) => {
  console.error('Utils/UserContext.tests.js FAILED:', err);
  process.exit(1);
});
