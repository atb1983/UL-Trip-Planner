/**
 * Utils/UserContext.mjs — browser-safe current-user accessor (PR-R1.8).
 *
 * Server-side ESM modules (repositories, services, legacy components) that
 * run inside the /api/rpc dispatch need the per-request user. They cannot
 * `require` server/user-context.js (CJS + async_hooks), so the dispatcher
 * installs a bridge: `globalThis.__tdGetCurrentUser` returns the
 * AsyncLocalStorage store. This module reads that bridge and returns null
 * when no context is active.
 *
 * PR-A4: the legacy `globalThis.currentUser` mirror was retired — this
 * accessor no longer falls back to it. The bridge is installed on the
 * server at module load (server/user-context.js), so server readers inside
 * a dispatch resolve the ALS-bound user; unscoped boot/admin-seeding paths
 * get null (callers guard for it). Browser bundles have no bridge and no
 * mirror writer, so they get null too — browser UI identity comes from
 * `window.__userIdentity` (set from /api/auth/check), not this accessor.
 *
 * @returns {Object|null} the current per-request user, or null
 */
export function getCurrentUser() {
  if (typeof globalThis !== 'undefined') {
    const bridge = globalThis.__tdGetCurrentUser;
    if (typeof bridge === 'function') {
      const user = bridge();
      if (user) return user;
    }
  }
  return null;
}

/**
 * @returns {string|null} the current user's id, or null
 */
export function getCurrentUserId() {
  const user = getCurrentUser();
  return user ? (user.id || user._id || null) : null;
}
