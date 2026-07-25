/**
 * Utils/Cache.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Shared in-process TTL cache for .mjs modules. Replaces the inlined
 * `CacheService` shims that were copy-pasted into src/services/AstroEventsService.mjs
 * and src/presenters/LunarPhasePresenter.mjs (Phase 7 cleanup). Backed by a single
 * `Map`, entries auto-expire on read so the cache self-cleans.
 *
 * NOT a drop-in for the GAS `CacheService` — gas-shim.js was retired
 * in Phase 24 / PR 5 (along with the rest of the GAS emulation layer);
 * classic-script consumers of the legacy inlined `_localCache` were
 * converted to .mjs shape and either ported to `createTtlCache()` here
 * or left with raw `Map()` sessions (see taxonomy below). This module
 * is the canonical helper for new .mjs code.
 *
 * Usage:
 *   import { createTtlCache } from './Utils/Cache.mjs';
 *   const cache = createTtlCache();
 *   cache.put('key', value, 43200); // 12h TTL
 *   const v = cache.get('key');
 *
 * ─── Cache vs session-state taxonomy ─────────────────────────────────
 * Use `createTtlCache()` when the Map's purpose is to memoize an
 * expensive remote call whose result is reusable across requests for a
 * bounded window (geocode / weather / astro-events / lunar-phase
 * lookups). Use a raw `new Map()` when the Map holds transient
 * per-request analysis state — e.g. the `getClothingAlternatives`
 * accumulator in `src/repositories/GearRepository.mjs` (built fresh on every
 * `compileGearList` call) or `nightMinsByDay` in
 * `src/services/MissionWindowService.mjs` (rebuilt per `getNightActivityBreakdown`
 * invocation). The discriminating question: does a future request want
 * to look up the same key? Yes → `createTtlCache()`. No → raw `Map`.
 *
 * Post-Phase-25 example: PR-Z migrated `src/repositories/GearRepository.mjs`'s
 * hand-rolled `_cache` (`Map<key, {val, expiry}>`) + `_cacheGet` /
 * `_cachePut` / `_cacheRemove` to createTtlCache. The semantic
 * change: the old wrapper returned `entry.val`; the new path returns
 * `entry.value` directly via `cache.get(key)` because createTtlCache's
 * `get` strips the wrapper. `put(key, val, ttl)` is forward — the
 * caller-side val/toStore reconciliation is gone. `delete(key)` was
 * added to support the post-Mongo-write invalidation that
 * `_cacheRemove` was doing.
 * ─────────────────────────────────────────────────────────────────────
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
    },
    // Phase 25: explicit invalidation. Used by GearRepository's
    // `_cacheRemove(key)` after a Mongo write so the next read sees
    // fresh values. Returns boolean (true if the key existed before).
    delete(key) {
      return store.delete(key);
    }
  };
}

// Also expose globally for the GAS include-pipeline
// (import/export is not resolved by the build bundler).
if (typeof window !== 'undefined') {
  window.createTtlCache = createTtlCache;
}
