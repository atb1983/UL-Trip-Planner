/**
 * Utils/UserContext.mjs — browser-safe current-user accessor (PR-R1.8).
 *
 * Server-side ESM modules (repositories, services, legacy components) that
 * run inside the /api/rpc dispatch need the per-request user. They cannot
 * `require` server/user-context.js (CJS + async_hooks), so the dispatcher
 * installs a bridge: `globalThis.__tdGetCurrentUser` returns the
 * AsyncLocalStorage store. This module reads that bridge first and falls
 * back to the legacy `globalThis.currentUser` mirror for:
 *
 *   - browser bundles (no bridge installed, and the shell may still set
 *     `window.currentUser` for legacy UI consumers), and
 *   - unscoped boot/admin-seeding paths (no dispatch, no context) where the
 *     legacy mirror is intentionally absent and callers guard for null.
 *
 * The legacy mirror is retained as a compatibility fallback only; the ALS
 * store is authoritative during a dispatch, which is what fixes the
 * cross-user interleaving hazard.
 */

/**
 * @returns {Object|null} the current per-request user, or null
 */
export function getCurrentUser() {
  if (typeof globalThis !== 'undefined') {
    const bridge = globalThis.__tdGetCurrentUser;
    if (typeof bridge === 'function') {
      const user = bridge();
      if (user) return user;
    }
    return globalThis.currentUser || null;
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
