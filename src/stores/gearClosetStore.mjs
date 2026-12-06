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
 * Normalize a category/subcategory pair that disagrees about which category
 * owns the sub (`Essentials 🧭` + `Essentials 🧭>Hygiene` after Hygiene moved
 * to Other). The rule is the taxonomy's own (`correctedCategoryPair` — the
 * write side of `resolveCategory`), applied to the SHARED objects so every
 * reader of the one list sees the corrected pair.
 *
 * Why here and not only in the one-pass heal: `appDataStore.getGearList()`
 * heals and persists, but the panel and the pack read THIS store, which does
 * not pass through it. A closet fetched from the server therefore kept showing
 * a moved sub under its old category until something else happened to rewrite
 * storage (user report 2026-11-25: a Hygiene item still listed under
 * Essentials although the taxonomy had moved it to Other). Dirty-detecting per
 * item, so a clean list is returned byte-identical and a second read is a
 * no-op.
 */
function _healPairs(items) {
  if (!Array.isArray(items) || !items.length) return items;
  let tax = null;
  try { tax = (typeof window !== 'undefined') ? window.GearTaxonomy : null; } catch (_) { tax = null; }
  if (!tax || typeof tax.correctedCategoryPair !== 'function') return items;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    let pair = null;
    try { pair = tax.correctedCategoryPair(item); } catch (_) { pair = null; }
    if (!pair) continue;
    item.category = pair.category;
    if (item.subcategory != null) item.subcategory = pair.subcategory;
  }
  return items;
}

/**
 * A ROW A DESCRIPTION KEYWORD REFILED.
 *
 * The ONE owner of the rule is `globalGearDetection.repairTextRefiledRows`,
 * beside the classifier whose old importer input caused it: a row detected from
 * name + description + brand took its category from any single keyword in a
 * product blurb, so a "Tick card" and a Kiprun trail running T-SHIRT became
 * Backpack › Pack ("this was imported as a backpack, which is not correct. it
 * is a shirt") — and that category is the pack's CARRY role, so a shirt stood
 * in for the trip's backpack. A pair of running tights whose notes mentioned "an
 * elastic belt with a cord" became Shelter › Stakes.
 *
 * The repair has to reach THIS store and not only the boot heal: the closet
 * panel, the optimizer and the pack read the one list here, while
 * `appDataStore.getGearList()` runs the same rule and persists the stored copy.
 * Fail-open: without the detector bridge the rows are left exactly as they are.
 */
function _healTextRefiledRows(items) {
  if (!Array.isArray(items) || !items.length) return items;
  let det = null;
  try { det = (typeof window !== 'undefined') ? window.globalGearDetection : null; } catch (_) { det = null; }
  if (!det || typeof det.repairTextRefiledRows !== 'function') return items;
  try { det.repairTextRefiledRows(items); } catch (_) { /* fail open */ }
  return items;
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
  if (Array.isArray(cur) && cur.length) return _healTextRefiledRows(_healPairs(cur));
  const persisted = readPersisted();
  if (persisted && persisted.length) {
    try { window[GLOBAL] = persisted; } catch (_) { /* noop */ }
    return _healTextRefiledRows(_healPairs(persisted));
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
 *
 * TWO silences, both load-bearing:
 *
 *   • Identical bytes are NOT a change. Storing what is already stored writes
 *     nothing, bumps no epoch and announces nothing. Without this, any caller
 *     that persists a list it did not actually alter (a read-side heal that
 *     found something already fixed, a refresh that fetched the same rows)
 *     woke every listener for no reason.
 *   • `{ silent: true }` persists WITHOUT announcing. That is for the read
 *     path: `appDataStore.getGearList()` canonicalizes storage while answering
 *     a read, and the caller already has the healed rows, so there is nothing
 *     for a listener to repaint. Announcing there closed a loop that froze the
 *     boot: the announce re-mounted the Trip Dialer, the mount read the closet
 *     for its gear count, the read persisted and announced again — "too much
 *     recursion" in Firefox (user report 2026-12-06). A read must never
 *     announce.
 */
function write(items, opts) {
  if (!Array.isArray(items)) return false;
  const silent = !!(opts && opts.silent);
  let json = null;
  try { json = JSON.stringify(items); } catch (_) { json = null; }
  const ls = _ls();
  let same = false;
  try { same = !!(json != null && ls && ls.getItem(KEY) === json); } catch (_) { same = false; }
  if (same) {
    // Same contents, possibly a different array: keep the global pointing at
    // the caller's list, but this is not a change.
    try { window[GLOBAL] = items; } catch (_) { /* noop */ }
    return true;
  }
  // A mutation invalidates every read that is already in flight. See the epoch
  // note above the token helpers.
  epoch += 1;
  try { window[GLOBAL] = items; } catch (_) { /* noop */ }
  try {
    if (ls && json != null) {
      ls.setItem(KEY, json);
      ls.setItem(MIRROR_KEY, json);
    }
  } catch (_) { /* best-effort - never break the write */ }
  if (!silent) announce(items.length);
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
    // …and the DOM half of the same announcement. The Gear Pack reads the
    // closet through `read()` and invalidates its caches on
    // `td:gear-closet-changed` (GearPackCore's listener), so a write announced
    // only on the plugin bus left that surface showing the pre-write closet
    // until something else happened to repaint it.
    if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('td:gear-closet-changed', { detail: { count: count } }));
    }
  } catch (_) { /* noop */ }
}

/**
 * The closet MINUS the names whose delete is still owed.
 *
 * `read()` answers "what is stored"; this answers "what may be shown". Every
 * surface that COUNTS or PAINTS the closet must use it — the panel's first
 * paint, the dashboard card, the rail badge. Without it the delete that the
 * server has not confirmed yet is invisible to the panel but still counted by
 * the badge: the rail read `99+` over a closet the panel showed as empty (user
 * report), and the panel itself painted those rows for the ~500ms before its
 * fetch resolved and filtered them out.
 *
 * Normalization is the canonical key (`GearNameKey.normGearName`), because the
 * tombstone record is keyed by it and this module deliberately keeps no second
 * normalizer. When that module is not loaded (a bare harness, a pre-boot call)
 * the list is returned untouched: fail OPEN, never hide a real item because a
 * dependency is missing.
 */
function readVisible() {
  const items = read();
  if (!items.length) return items;
  return items.filter((it) => !_isPendingDeleteName(it && (it.name || it.item || it.displayName)));
}

/**
 * Is this raw item NAME still owed a hiding? The ONE name→record lookup.
 *
 * Tombstones are keyed by the CALLER's normalized name (`GearNameKey`), so a
 * lookup with the raw name silently misses. `refresh()` did exactly that, and a
 * `getGearLibraryFull` issued between a bulk delete's local prune and its server
 * commit therefore wrote every deleted row straight back: success toast, the
 * deleted rows still in the table, and only a reload clearing them (user report,
 * 104 items). Normalizing here, once, is what makes "the record decides what is
 * visible" true for every reader instead of only for the ones that remembered.
 *
 * Fail OPEN when the key module is absent: hiding a real item because a
 * dependency is missing is worse than showing one whose delete is owed.
 */
function _isPendingDeleteName(name) {
  const raw = String(name == null ? '' : name);
  const nk = (typeof window !== 'undefined' && window.GearNameKey) || null;
  const normalized = (nk && typeof nk.normGearName === 'function') ? nk.normGearName(raw) : '';
  try {
    // The record is keyed by the caller's name, and the closet's caller
    // normalizes — but a caller that already holds the key (a migrated record,
    // a test) passes it verbatim, so both spellings are tried, never guessed.
    if (raw && hasTombstone(raw)) return true;
    if (normalized && normalized !== raw && hasTombstone(normalized)) return true;
  } catch (_) { /* no bridge / storage failure reads as "nothing owed" */ }
  return false;
}

function count() { return readVisible().length; }

/**
 * Re-read the AUTHORITATIVE closet (the server's `getGearLibraryFull`) and write
 * it through `write()` — the one path that keeps both storage keys, the
 * in-memory global and the announcement in step.
 *
 * Why it lives here: a closet write made anywhere (the Gear Edit dialog, an
 * import, a queued replay) only reaches the surfaces that ask the SERVER again.
 * Every local reader — Gear Pack, Gear Weight, Pitch, the optimizer — resolves
 * through this store, so an add that never came back through here left the pack
 * with a ghost row reading NOT IN CLOSET and the "Not in your closet" modal
 * still listing the item the user had just created (user report).
 *
 * Tombstoned names are dropped, exactly as a delete owes: the server may still
 * answer with a row the user has thrown away. A newer local write wins over an
 * answer this request did not see (`isTokenCurrent`), for the same reason the
 * closet panel guards its own fetch.
 *
 * @returns {Promise<boolean>} true when the store was rewritten from the answer.
 */
function refresh() {
  if (typeof window === 'undefined' || !window.API || typeof window.API.rpc !== 'function') {
    return Promise.resolve(false);
  }
  // ONE request at a time: several callers react to the same save (the dialog
  // itself, and the surface that opened it), and two parallel reads of the same
  // list would race each other's `write()` for no gain.
  if (inflight) return inflight;
  const token = mutationToken();
  inflight = window.API.rpc('getGearLibraryFull').then((items) => {
    if (!Array.isArray(items)) return false;
    if (!isTokenCurrent(token)) return false;
    // Through the same name→record lookup the paint uses. The filter used to
    // pass the RAW name to `hasTombstone()`, which reads the record verbatim,
    // so it matched nothing: a refresh that resolved between a delete's local
    // prune and its server commit rewrote the deleted rows and undid it.
    const kept = items.filter((it) => !_isPendingDeleteName(it && (it.name || it.item || it.displayName)));
    return write(kept);
  }).catch(() => false).then((ok) => { inflight = null; return ok; });
  return inflight;
}

/**
 * THE DELETE TOMBSTONES — "this name is deleted; do not let a read put it back".
 * (The ALGORITHM lives in the shared record — `src/stores/pendingDeletes.mjs`,
 * include-loaded just above this file; this store keeps what is its own: the
 * key, the TTL, the local-closet void rule and the mutation epoch.)
 *
 * Reported as: "we delete items locally but not on the server … if I restart,
 * the app fetches again and I see a few remaining items." The local prune is
 * immediate and persisted; the server delete is a request that can be queued,
 * in flight, or aborted by the app being closed mid-write. For as long as the
 * delete is OWED, the server still answers `getGearLibraryFull` with rows the
 * user has already thrown away — and the boot fetch applies them, which is the
 * resurrection half of that report.
 *
 * Two records, one intent, written together:
 *   - `OfflineQueueService` is the DELIVERY record: it retries until the server
 *     confirms (drained on boot, on handler registration and on the online
 *     transition), so the delete lands eventually;
 *   - this is the READ record: a filter over server-derived lists, so nothing
 *     paints a name whose delete is still owed.
 * They are written at the same site and cleared on the same answer, which is
 * what keeps them from disagreeing about what is owed.
 *
 * THREE ways a tombstone ends — all bounded, so no name can stay hidden
 * forever:
 *   1. the server confirms the row is gone (the delete's own response, or the
 *      replay's) — the normal path;
 *   2. the name is written back into the closet by the user (an add, an edit to
 *      that name, an import, or the refusal restore that puts a refused item
 *      back on screen). "Back in the local closet" IS the statement that it is
 *      not deleted, and it is what makes a missed clear site impossible to
 *      turn into an item the user can never see again;
 *   3. it ages past `TOMBSTONE_TTL_MS` — the safety valve for a delete that can
 *      never be confirmed (the queue drops an intent after 3 failed attempts).
 *
 * SHAPE. Its own key, one flat `{ [key]: epochMs }` object: NOT part of the
 * closet's pair. `td_gear_closet` and `trip_dialed_master_gear_cache` are the
 * closet itself and must stay byte-identical to each other; this is bookkeeping
 * ABOUT the closet, and folding it in would make "an empty closet" and "an
 * unreadable closet" indistinguishable.
 *
 * KEYS ARE THE CALLER'S. The store never re-normalizes: the closet panel
 * already has the canonical key (`_normItemName` → `GearNameKey.normGearName`),
 * and a SECOND normalizer here is exactly how two readers of one record start
 * disagreeing — the failure mode this file exists to remove. Callers pass
 * normalized keys and get them back unchanged.
 */
const TOMBSTONE_KEY = 'td_gear_closet_tombstones';
// 7 days. Long enough that a delete queued on a flight without signal still
// lands when the device comes back; short enough that a name whose delete can
// never be confirmed stops hiding.
const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The shared record, built LAZILY rather than at module load: the
 * `window.PendingDeletes` bridge is guaranteed to exist before this file runs
 * (index-shell.html includes `src/stores/pendingDeletes.mjs` immediately above
 * this include), and a lazy build keeps the store loadable in consumers that
 * never touch a tombstone.
 *
 * Storage is passed as the getter, not the value: this module is created before
 * a test — or a privacy mode — has decided whether localStorage exists.
 */
let _tombstoneRecord = null;
function _tombstones() {
  if (_tombstoneRecord) return _tombstoneRecord;
  const pd = (typeof window !== 'undefined' && window.PendingDeletes) || null;
  if (!pd || typeof pd.create !== 'function') {
    throw new Error('gearClosetStore: window.PendingDeletes is not loaded — include ' +
      'src/stores/pendingDeletes.mjs before this file (index-shell.html)');
  }
  _tombstoneRecord = pd.create({ key: TOMBSTONE_KEY, ttlMs: TOMBSTONE_TTL_MS, storage: _ls });
  return _tombstoneRecord;
}

/** The live tombstones, pruned by age. Pruning is part of the read. */
function readTombstones() {
  return _tombstones().read();
}

/** Record `names` (already normalized) as deleted-but-not-confirmed. */
function addTombstones(names) {
  const map = _tombstones().record(names);
  // A tombstone change alters what a fetched list is ALLOWED to paint, so a
  // read already in flight must be re-asked rather than applied — the same
  // reason `write()` bumps this. This matters most on the CLEAR side: the
  // delete is confirmed by a replay, the fetch in flight was read before that
  // delete committed and still carries the row, and applying it would put a
  // deleted item back on screen for the rest of the session.
  epoch += 1;
  return map;
}

/** The delete is done (server-confirmed) or void (back in the local closet). */
function clearTombstones(names) {
  const res = _tombstones().release(names);
  // See `addTombstones`: the in-flight fetch that already carries this row is
  // stale from here on, and discarding it is what keeps a confirmed delete from
  // being repainted by the answer that was already on its way. A clear that
  // released nothing is a no-op and must not invalidate anything.
  if (res.changed) epoch += 1;
  return res.map;
}

/** True when this key is still owed a hiding. */
function hasTombstone(name) {
  return _tombstones().has(name);
}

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
// The in-flight `refresh()` (see below). Reset when it settles.
let inflight = null;

/** Capture BEFORE issuing a read; pass the result to `isTokenCurrent`. */
function mutationToken() { return epoch; }

/** False once anything has been written since the token was taken. */
function isTokenCurrent(token) { return token === epoch; }

export const gearClosetStore = {
  read, readVisible, write, readPersisted, count, announce, refresh,
  mutationToken, isTokenCurrent,
  readTombstones, addTombstones, clearTombstones, hasTombstone,
  KEY, MIRROR_KEY, GLOBAL, TOMBSTONE_KEY, TOMBSTONE_TTL_MS,
};
export default gearClosetStore;

// The sanctioned `window` bridge, matching `appDataStore`. `GearClosetPanel.mjs`
// is a CLASSIC IIFE with no ESM imports (its header forbids them), so this is
// how it reaches the store - the same shape the panel already uses for
// `window.appDataStore`. Recorded in scripts/window-namespace-repo-baseline.json.
//
// IT MUST COME AFTER THE DECLARATION. It used to sit directly above it, one
// statement before the `const` it reads; a `const` is hoisted but uninitialised,
// so the assignment threw `Cannot access 'gearClosetStore' before
// initialization` and the `catch` swallowed it. The consequence was invisible
// and total: `window.gearClosetStore` was never assigned in the shipped app, so
// every caller's `_closetStore()` guard answered null and the closet fell back
// to raw per-site writes - including the code that reads the MUTATION EPOCH, so
// a fetch that resolved over a delete was applied instead of discarded (the
// "0 for a few seconds, then the deleted items come back" report the epoch
// exists for). Measured on the served app: the global is undefined before this
// move and the store object after it.
try { if (typeof window !== 'undefined') window.gearClosetStore = gearClosetStore; } catch (_) { /* noop */ }

// Session revalidation (user report 2026-11: a closet changed on the phone or
// another computer stayed invisible after a reload until the Gear Closet panel
// was opened, because the panel was the only caller of `getGearLibraryFull`).
// The domain-sync registry runs this at boot and when the tab returns to the
// foreground; it goes through `refresh()` so the mutation epoch and tombstones
// stay in charge. Optional: the store works without the registry.
try {
  if (typeof window !== 'undefined' && window.appDataStore
      && typeof window.appDataStore.registerDomain === 'function') {
    window.appDataStore.registerDomain({ id: 'gear', hydrate: refresh });
  }
} catch (_) { /* boot sync is progressive — the closet still reads locally */ }
