/**
 * Utils/Cache.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shared in-process TTL cache for .mjs modules. Replaces the inlined
 * `CacheService` shims that were copy-pasted into AstroEventsService.mjs
 * and LunarPhasePresenter.mjs (Phase 7 cleanup). Backed by a single
 * `Map`, entries auto-expire on read so the cache self-cleans.
 *
 * NOT a drop-in for the GAS `CacheService` — that's still on
 * server/gas-shim.js for the 17 remaining classic scripts. This is the
 * canonical helper for new .mjs code.
 *
 * Usage:
 *   import { createTtlCache } from './Utils/Cache.mjs';
 *   const cache = createTtlCache();
 *   cache.put('key', value, 43200); // 12h TTL
 *   const v = cache.get('key');
 */
export function createTtlCache() {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    put(key, value, ttlSeconds = 600) {
      store.set(key, { value, expiresAt: Date.now() + (ttlSeconds * 1000) });
    }
  };
}
