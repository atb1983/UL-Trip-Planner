/**
 * gearClosetStore.mjs — the ONE owner of the gear closet.
 *
 * WHY THIS EXISTS. The closet was one logical list living in FOUR places:
 *   - `window.cachedGearItems`      (in-memory global, read by 7 modules)
 *   - `localStorage.td_gear_closet`
 *   - `localStorage.trip_dialed_master_gear_cache`
 *   - a server resolve that wrote the global on arrival
 * with reads and writes disagreeing about which was current. Three separate
 * user-visible bugs came out of that, in a row:
 *
 *   1. A confirmed delete came BACK. The delete paths cleared both storage
 *      keys, then a background resolve and an item-merge wrote only
 *      `td_gear_closet` — the key the read PREFERS — so the resurrected half
 *      won on the next boot. (67 items deleted, 53 back.)
 *   2. The CSV export reported "nothing to export" while 41 items were on
 *      screen, because the read fast-path was `Array.isArray(cachedGearItems)`
 *      and `[]` passes it: an emptied global shadowed storage forever.
 *   3. The export could not work AT ALL from the panel, because it delegated to
 *      a global installed only by the classic `AllGearManager.html` include,
 *      which is absent from the built output.
 *
 * WHAT THIS DOES — and deliberately does not do. It collapses the AUTHORITY:
 * one module decides what the closet is, one function writes it, and it keeps
 * `window.cachedGearItems` in sync as a DERIVED CACHE so the 34 existing reader
 * call sites across 7 modules keep working untouched. Rewriting every reader is
 * a separate, larger piece of work; this removes the ability for them to
 * disagree about WHICH list is current, which is what caused the bugs.
 *
 * The server resolve is NOT folded in here: it is an async fetch owned by the
 * closet panel, and it enters through `write()` like any other arrival, so it
 * can no longer write a divergent key.
 *
 * Read policy (one rule, stated once): a non-empty in-memory list is current;
 * otherwise the persisted pair is, and an empty result is only final when
 * storage is empty too. Storage precedence stays `td_gear_closet` first, which
 * is what every reader already assumed.
 */
'use strict';

const KEY = 'td_gear_closet';
const MIRROR_KEY = 'trip_dialed_master_gear_cache';
const GLOBAL = 'cachedGearItems';
// PR-SEP-6c (audit D7): the LEGACY key, read as a last resort and then
// migrated forward exactly once.
//
// Seven surfaces used to fall back to `td_all_gear`, a key **nothing in the app
// or the server writes any more**. That is not a harmless legacy fallback — it
// is a stale-read hazard: whenever `td_gear_closet` is legitimately empty, those
// surfaces would surface whatever ancient value that dead key happened to hold
// while the closet, the optimizer and ChromeMounts correctly showed empty. Two
// answers to one question, which is the whole shape of D7 and D8.
//
// It cannot simply be deleted, though: a device whose only copy of the closet
// ever lived under `td_all_gear` would lose it, and that is data loss traded for
// tidiness. So the key is read LAST, and the moment it answers, it is written
// forward to the canonical pair — after which the legacy key is no longer
// load-bearing for anything. Reading it here, once, is what lets the seven
// readers below stop reading it individually and forever.
const LEGACY_KEY = 'td_all_gear';

function _ls() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) { /* no storage */ }
  return null;
}

function _parse(raw) {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p : null;
  } catch (_) { return null; }
}

/** The persisted copy, without touching the global. */
function readPersisted() {
  const ls = _ls();
  if (!ls) return null;
  let raw = null;
  let fromLegacy = false;
  try {
    raw = ls.getItem(KEY) || ls.getItem(MIRROR_KEY);
    if (!raw) { raw = ls.getItem(LEGACY_KEY); fromLegacy = !!raw; }
  } catch (_) { return null; }
  const parsed = _parse(raw);
  // Migrate forward, once. A device still living on the legacy key gets it
  // written into the canonical pair the first time it is read, so the seven
  // former readers of `td_all_gear` can stop reading it without losing anyone.
  if (fromLegacy && parsed && parsed.length) {
    try {
      const json = JSON.stringify(parsed);
      ls.setItem(KEY, json);
      ls.setItem(MIRROR_KEY, json);
    } catch (_) { /* best-effort — the read still answers */ }
  }
  return parsed;
}

/**
 * The current closet. A NON-EMPTY global wins; otherwise storage is consulted
 * and cached back into the global. An empty global never shadows a populated
 * store - that guard is bug 2 above and it is the reason `isArray` is not
 * enough here.
 */
function read() {
  if (typeof window === 'undefined') return [];
  let cur = window[GLOBAL];
  if (Array.isArray(cur) && cur.length) return cur;
  const persisted = readPersisted();
  if (persisted && persisted.length) {
    try { window[GLOBAL] = persisted; } catch (_) { /* noop */ }
    return persisted;
  }
  // Nothing anywhere. An empty closet is a real state, not a missing read.
  try { if (!Array.isArray(cur)) window[GLOBAL] = []; } catch (_) { /* noop */ }
  return Array.isArray(cur) ? cur : [];
}

/**
 * THE one writer. Sets the global AND both storage keys together, so the pair
 * cannot diverge again (bug 1), and announces the change once — every mutation
 * in the app now passes through here, which is what makes a single
 * `gear:closet:changed` event sufficient for the surfaces that mirror the
 * closet (the Gear Optimizer, the Gear Pack).
 */
function write(items) {
  if (!Array.isArray(items)) return false;
  // A mutation invalidates every read that is already in flight. See the epoch
  // note above the token helpers.
  epoch += 1;
  try { window[GLOBAL] = items; } catch (_) { /* noop */ }
  try {
    const ls = _ls();
    if (ls) {
      const json = JSON.stringify(items);
      ls.setItem(KEY, json);
      ls.setItem(MIRROR_KEY, json);
    }
  } catch (_) { /* best-effort - never break the write */ }
  announce(items.length);
  return true;
}

/**
 * Announce a closet change on the shared bus. `PluginEventBus` is optional: the
 * panels that listen degrade to their own refresh when it is absent, so this
 * must never throw. Listeners decide for themselves whether they are visible.
 */
function announce(count) {
  try {
    if (typeof window === 'undefined') return;
    const bus = window.PluginEventBus;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('gear', 'closet:changed', { count: count });
    }
  } catch (_) { /* noop */ }
}

function count() { return read().length; }

/**
 * THE MUTATION EPOCH — a read cannot land on top of a write that overtook it.
 *
 * Reported as: "the deleted gear closet shows 0 after restarting for a few
 * seconds, then a fetch happens and previously deleted items appear again."
 * That is not a failed delete. It is a read-after-write race, and it is
 * invisible to every guard that exists here, because the delete did succeed —
 * locally — and the SERVER delete was still in flight when the fetch resolved.
 *
 * The sequence, measured in the code:
 *   1. a panel mounts and fires `getGearLibraryFull`, setting `_gearFetched`
 *      so nothing else will re-fire it;
 *   2. the user deletes; the local copy is pruned at once and the server
 *      deletes are issued (the closet showed 0 — correctly, for now);
 *   3. the request from step 1 resolves with the rows it read BEFORE those
 *      deletes committed, and `updateWithItems` applies it unconditionally:
 *      `window.cachedGearItems = items; _persistCloset(items);`
 *   4. the deleted items are back, and the server has since agreed they should
 *      be gone — so nothing corrects it until the next full reload.
 *
 * So a fetch must be DISCARDED if the closet was mutated while it was in
 * flight. A token, not a timestamp: the ordering that matters is the ordering
 * of writes on this device, and there is one writer.
 *
 * The discard is safe, and is not a way to strand stale data: the mutation
 * that invalidated the fetch has already written the current state, and the
 * paths that mutate set `_gearFetched = false` where a re-read is wanted. A
 * fetch is only ever dropped when something BETTER than it is already on
 * screen.
 */
let epoch = 0;

/** Capture BEFORE issuing a read; pass the result to `isTokenCurrent`. */
function mutationToken() { return epoch; }

/** False once anything has been written since the token was taken. */
function isTokenCurrent(token) { return token === epoch; }

// The sanctioned `window` bridge, matching `appDataStore`. `GearClosetPanel.mjs`
// is a CLASSIC IIFE with no ESM imports (its header forbids them), so this is
// how it reaches the store - the same shape the panel already uses for
// `window.appDataStore`. Recorded in scripts/window-namespace-repo-baseline.json.
try { if (typeof window !== 'undefined') window.gearClosetStore = gearClosetStore; } catch (_) { /* noop */ }

export const gearClosetStore = {
  read, write, readPersisted, count, announce,
  mutationToken, isTokenCurrent,
  KEY, MIRROR_KEY, GLOBAL,
};
export default gearClosetStore;
