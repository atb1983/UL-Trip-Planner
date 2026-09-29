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
  try { raw = ls.getItem(KEY) || ls.getItem(MIRROR_KEY); } catch (_) { return null; }
  return _parse(raw);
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

// The sanctioned `window` bridge, matching `appDataStore`. `GearClosetPanel.mjs`
// is a CLASSIC IIFE with no ESM imports (its header forbids them), so this is
// how it reaches the store - the same shape the panel already uses for
// `window.appDataStore`. Recorded in scripts/window-namespace-repo-baseline.json.
try { if (typeof window !== 'undefined') window.gearClosetStore = gearClosetStore; } catch (_) { /* noop */ }

export const gearClosetStore = { read, write, readPersisted, count, announce, KEY, MIRROR_KEY, GLOBAL };
export default gearClosetStore;
