'use strict';

/**
 * server/user-context.js — PR-R1.8 per-request user context.
 *
 * Replaces the mutable `globalThis.currentUser` mirror that the /api/rpc
 * dispatcher used to write before each call and delete in a finally block.
 * That mirror was a cross-user isolation hazard: two concurrent requests
 * could interleave and one handler's await could read the other request's
 * user. The comment in server.js already named the fix — AsyncLocalStorage
 * (Node 14+, built into async_hooks) — and this module is that fix.
 *
 * Usage in server.js:
 *   const { runWithUser } = require('./user-context');
 *   const result = await runWithUser(currentUser, () => context[method](...validArgs));
 *
 * Browser-safe ESM readers (src/repositories/*.mjs, Utils/EnvKey.mjs,
 * DEPRECATED/src/legacy/Component_Inspiration.mjs) cannot `require` this Node module.
 * They read the current user through Utils/UserContext.mjs, which calls the
 * bridge installed here (`globalThis.__tdGetCurrentUser`). The legacy
 * `globalThis.currentUser` mirror was retired in PR-A4; Utils/UserContext.mjs
 * is bridge-only, so unscoped paths (browser bundles, unit tests,
 * admin-seeding) resolve to null and callers guard for it. The ALS store is
 * the only request identity source.
 */

const { AsyncLocalStorage } = require('async_hooks');

const userContext = new AsyncLocalStorage();

/**
 * Run `fn` with `user` bound to the current async execution context.
 * The user is visible to every getCurrentUser() call in `fn`'s async chain —
 * including across awaits — and is isolated from other concurrent runs.
 *
 * @param {Object|null} user Immutable per-request user object
 * @param {Function} fn
 * @returns {*} fn's return value (promises are awaited by the caller)
 */
function runWithUser(user, fn) {
  return userContext.run(user || null, fn);
}

/**
 * Return the user bound to the current async execution context, or null
 * when no context is active (e.g. a boot-time path or browser bundle).
 *
 * @returns {Object|null}
 */
function getCurrentUser() {
  return userContext.getStore() || null;
}

// Bridge for browser-safe ESM modules that cannot import this CJS module.
// They call `globalThis.__tdGetCurrentUser()` via Utils/UserContext.mjs.
// Installed at module load — NOT per request — so it is always present on
// the server and returns the ALS store (or null) for the active context.
if (typeof globalThis !== 'undefined') {
  globalThis.__tdGetCurrentUser = getCurrentUser;
}

module.exports = {
  runWithUser,
  getCurrentUser,
};
