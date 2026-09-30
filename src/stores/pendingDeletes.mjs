/**
 * pendingDeletes.mjs — ONE owner of the "a delete the next read must not undo"
 * record.
 *
 * ============================================================================
 * THE CLASS THIS EXISTS TO REMOVE
 * ============================================================================
 * Every bulk-delete surface has two halves: the LOCAL prune the user sees, and
 * the SERVER answer that confirms it. Any fetch that runs between them sees a
 * server that still has the row, and a delete is then undone by the next read:
 *
 *   - the gear closet's fetch painted a deleted item back until
 *     `td_gear_closet_tombstones` existed (audit D85);
 *   - Discovery's feed re-added a deleted landmark under a fresh id until
 *     `td_discovery_dismissed` existed (audit D92);
 *   - Favourites applied the cloud answer unfiltered until
 *     `_withoutPendingDeletes` existed (audit D92);
 *   - the Logic Tuner removed rows for deletes the server refused (audit D96).
 *
 * The first two are the SAME record: a keyed set of "this key's delete is owed"
 * with an epoch stamp. That record was implemented twice — once inside
 * `gearClosetStore` and once inside `DiscoveryPanel` — with the same shape, the
 * same prune-on-read rule and the same clear-on-confirmation rule, and the
 * third surface's defect is the same class one step over. This module is the
 * one implementation. Surfaces still own their KEY, their SHAPE of key and
 * whether the record ages; they no longer own the algorithm.
 *
 * ============================================================================
 * WHAT IS AND IS NOT SHARED
 * ============================================================================
 * ADOPTED HERE (a keyed set, `{ [callerKey]: epochMs }`):
 *   - Gear Closet — `td_gear_closet_tombstones`, 7-day TTL; the record lives
 *     in `gearClosetStore`, which delegates to this module.
 *   - Discovery — `td_discovery_dismissed`, NO ttl (there is no server row to
 *     confirm a landmark's delete, so the dismissal is remembered until the
 *     user clears site data; `ttlMs: null` says exactly that).
 *
 * NOT ADOPTED, and deliberately: Favourites' `td_fav_pending_sync` is an
 * OPERATION QUEUE (`[{ type: 'save' | 'delete', data }]`) — it carries payloads
 * to REPLAY, not just keys to hide, so it is a different record with a
 * different lifecycle. Its read half (`_withoutPendingDeletes`) is registered
 * with the `audit:pending-deletes` gate like every other delete path, so the
 * cross-surface property is enforced even where the storage shape differs.
 *
 * ============================================================================
 * THE CONTRACT
 * ============================================================================
 * - KEYS ARE THE CALLER'S. This module never normalizes: the closet panel owns
 *   `GearNameKey.normGearName`, Discovery owns `lat.toFixed(3),lon.toFixed(3)`.
 *   A second normalizer here is exactly how two readers of one record start
 *   disagreeing (AGENTS §4.1).
 * - PRUNE-ON-READ. An entry older than `ttlMs` is dropped by `read()` (and the
 *   prune is persisted), so a delete that can never be confirmed — the offline
 *   queue drops an intent after three failed attempts — stops hiding the row
 *   after a bounded time instead of forever. `ttlMs: null` opts out.
 * - CLEARED ON CONFIRMATION. `release(keys)` is called by the same success that
 *   clears the surface's own queue entry, so a key is hidden exactly while its
 *   delete is owed. It reports `changed` because a caller can own extra
 *   semantics on a REAL change only (the closet store bumps its mutation epoch
 *   when a tombstone is cleared, and bumps nothing on a no-op clear — a no-op
 *   must not discard a legitimate in-flight fetch).
 * - THE RECORD IS ITS OWN KEY. One flat object, never folded into the data it
 *   describes: an empty closet and an unreadable one must stay distinguishable.
 * - STORAGE IS RESOLVED LAZILY (`storage` is a getter) because these records
 *   are created at module load, before a test — or a privacy mode — has decided
 *   whether localStorage exists.
 *
 * The bridge at the bottom (`window.PendingDeletes`) is how the CLASSIC
 * include-pipeline panels reach this module: `GearClosetPanel.mjs` and
 * `DiscoveryPanel.mjs` are IIFEs with no imports by design (their headers say
 * so), so a module-level factory is published the same way `window.GearKit` and
 * `window.GearTaxonomy` are. It is recorded in
 * `scripts/window-namespace-repo-baseline.json`.
 */

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** localStorage, resolved at call time — never captured at module load. */
function defaultStorage() {
  try {
    return (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
  } catch (_) {
    return null; // privacy mode / blocked storage
  }
}

/**
 * Build a pending-delete record.
 *
 * @param {object} options
 * @param {string} options.key      storage key (the CALLER's; never renamed here)
 * @param {number|null} [options.ttlMs] entries older than this age out on read.
 *                                 Defaults to the 7-day bound; `null`/`0` =
 *                                 never age (see Discovery, which passes null)
 * @param {function} [options.storage] () => Storage-like | null (lazy)
 * @param {function} [options.now]  () => epochMs (tests)
 */
export function createPendingDeletes(options) {
  const opts = options || {};
  const key = String(opts.key || '');
  if (!key) throw new Error('pendingDeletes: a storage key is required');
  // Omitted → the 7-day default (a surface that forgets the option still gets
  // the bounded safety valve). Explicit null/0/negative → never age.
  const ttlMs = opts.ttlMs === undefined
    ? DEFAULT_TTL_MS
    : (Number.isFinite(Number(opts.ttlMs)) && Number(opts.ttlMs) > 0 ? Number(opts.ttlMs) : null);
  const storage = typeof opts.storage === 'function' ? opts.storage : defaultStorage;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();

  function _ls() {
    try { return storage() || null; } catch (_) { return null; }
  }

  function _write(map) {
    try {
      const ls = _ls();
      if (ls) ls.setItem(key, JSON.stringify(map || {}));
    } catch (_) { /* best-effort — never break the caller */ }
    return map || {};
  }

  /** The live entries, pruned by age. Pruning is part of the read. */
  function read() {
    const ls = _ls();
    if (!ls) return {};
    let map = {};
    try {
      const raw = ls.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) map = parsed;
    } catch (_) { map = {}; }
    if (!ttlMs) return map;
    const at = now();
    const live = {};
    let aged = false;
    for (const k of Object.keys(map)) {
      const stamp = Number(map[k]) || 0;
      if (stamp > 0 && at - stamp > ttlMs) { aged = true; continue; }
      live[k] = stamp;
    }
    if (aged) _write(live);
    return live;
  }

  const _asList = (keys) => (Array.isArray(keys) ? keys : [keys]);

  /** Record keys (already normalized by the caller) as owed a hiding. */
  function record(keys) {
    const map = read();
    const at = now();
    for (const raw of _asList(keys)) {
      const k = String(raw == null ? '' : raw);
      if (k) map[k] = at;
    }
    return _write(map);
  }

  /**
   * The delete is done (server-confirmed) or void (back in the data).
   *
   * Returns `{ changed, map }`: `changed` is true only when at least one
   * recorded key was actually released, because a caller can hang extra
   * semantics on a real change (see the contract above).
   */
  function release(keys) {
    const map = read();
    let changed = false;
    for (const raw of _asList(keys)) {
      const k = String(raw == null ? '' : raw);
      if (k && Object.prototype.hasOwnProperty.call(map, k)) { delete map[k]; changed = true; }
    }
    if (!changed) return { changed: false, map };
    return { changed: true, map: _write(map) };
  }

  /** True when this key is still owed a hiding. */
  function has(k) {
    const s = String(k == null ? '' : k);
    if (!s) return false;
    return Object.prototype.hasOwnProperty.call(read(), s);
  }

  /** Forget everything (account boundary, or "start over" diagnostics). */
  function clear() {
    return _write({});
  }

  return { key, ttlMs, read, record, release, has, clear, _write };
}

export const PENDING_DELETE_DEFAULT_TTL_MS = DEFAULT_TTL_MS;

/** The sanctioned bridge for classic include-pipeline panels (see header). */
export const pendingDeletes = {
  create: createPendingDeletes,
  DEFAULT_TTL_MS,
};
export default pendingDeletes;

try {
  if (typeof window !== 'undefined') window.PendingDeletes = pendingDeletes;
} catch (_) { /* non-browser (tests) — importers use the named seam */ }
