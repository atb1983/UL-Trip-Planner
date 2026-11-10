/**
 * gearClosetStore.tombstones.tests.js — the closet's outstanding-delete record.
 *
 * User report that this exists for: "we delete items locally but not on the
 * server … if I restart, the app fetches again and I see a few remaining
 * items." The local prune is immediate; the server delete is a request that can
 * be queued, in flight, or aborted by the app closing mid-write. While it is
 * owed, `getGearLibraryFull` still answers with rows the user has already
 * thrown away, and the boot fetch used to apply them.
 *
 * A tombstone is the READ half of a delete (`OfflineQueueService` is the
 * DELIVERY half). These tests cover the store's own contract, because it is the
 * one owner of the key, the shape and the TTL:
 *
 *   • the record is its OWN key, in its own shape, and never touches the
 *     closet's pair (`td_gear_closet` / `trip_dialed_master_gear_cache` are the
 *     closet and must stay byte-identical to each other — the 67→53 incident);
 *   • keys are the CALLER'S normalized names, stored verbatim, so a second
 *     normalizer here cannot make two readers disagree about one record;
 *   • a tombstone ages out (the safety valve for a delete that can never be
 *     confirmed) and the aged entry is rewritten OUT of storage, not just
 *     ignored on read;
 *   • absent, malformed and non-object storage all read as "nothing owed"
 *     rather than throwing — this runs on the boot path of the closet.
 *
 * Run: node src/stores/gearClosetStore.tombstones.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (the repo's in-house, no-dependency pattern) ──────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const CLOSET_STORE_SRC = fs.readFileSync(
  path.join(__dirname, 'gearClosetStore.mjs'), 'utf8');
const PENDING_DELETES_SRC = fs.readFileSync(
  path.join(__dirname, 'pendingDeletes.mjs'), 'utf8');
const PANEL_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const STORAGE_LIB_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'js', 'trip-dialed-storage.mjs'), 'utf8');
const LOGIN_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'auth', 'Login.html'), 'utf8');

/**
 * ESM source → classic-script source, exactly as the repo's other harnesses do
 * it — with the one extra rule `export default` needs. Dropping only the
 * keyword leaves `default gearClosetStore;`, which is not a statement in any
 * context: the whole script fails to parse and every symbol in it disappears
 * (the failure AGENTS.md §1.3 records). A default export names no binding this
 * harness consumes (`window.gearClosetStore` is assigned by the module itself),
 * so the line is dropped whole.
 */
const stripEsm = (src) => src
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');

/**
 * A fresh store in a vm sandbox with a localStorage mock. `storage` seeds the
 * backing map; the returned handles let a test inspect what was WRITTEN.
 */
function loadStore(storage) {
  const backing = Object.assign({}, storage || {});
  const sandbox = {
    console, Promise, Date, Object, JSON, Array, String, Number, Math,
  };
  sandbox.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(backing, k) ? backing[k] : null; },
    setItem(k, v) { backing[k] = String(v); },
    removeItem(k) { delete backing[k]; },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  // The shared record loads FIRST, exactly as index-shell.html includes it:
  // the store reaches it through the window.PendingDeletes bridge and must
  // throw rather than forget if that bridge is absent.
  vm.runInContext(stripEsm(PENDING_DELETES_SRC), sandbox, { filename: 'pendingDeletes.mjs' });
  vm.runInContext(stripEsm(CLOSET_STORE_SRC), sandbox, { filename: 'gearClosetStore.mjs' });
  return { store: sandbox.window.gearClosetStore, backing, sandbox };
}

/** A storage mock whose every operation throws — the guarded-path check. */
function loadStoreWithHostileStorage() {
  const sandbox = { console, Promise, Date, Object, JSON, Array, String, Number, Math };
  sandbox.localStorage = {
    getItem() { throw new Error('storage disabled'); },
    setItem() { throw new Error('storage disabled'); },
    removeItem() { throw new Error('storage disabled'); },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(PENDING_DELETES_SRC), sandbox, { filename: 'pendingDeletes.mjs' });
  vm.runInContext(stripEsm(CLOSET_STORE_SRC), sandbox, { filename: 'gearClosetStore.mjs' });
  return sandbox.window.gearClosetStore;
}

const DAY = 24 * 60 * 60 * 1000;

(async () => {
  const tester = new SimpleTester();

  await tester.group('the record is its own key and its own shape', (t) => {
    const { store, backing } = loadStore();
    t.assert(store.TOMBSTONE_KEY === 'td_gear_closet_tombstones',
      'the tombstone key has drifted — every reader in the app looks for this one');
    store.addTombstones(['rainshell', 'puffyjacket']);
    const raw = backing[store.TOMBSTONE_KEY];
    t.assert(typeof raw === 'string',
      'adding tombstones must persist a JSON value under the tombstone key');
    const parsed = JSON.parse(raw);
    t.assert(parsed && typeof parsed === 'object' && !Array.isArray(parsed),
      'the shape is one flat object keyed by name (an array cannot answer "is this name owed?" in one read)');
    t.assert(typeof parsed.rainshell === 'number' && parsed.rainshell > 0,
      'each entry carries the epoch it was recorded — the TTL cannot be computed without it');
    // The pair is the closet. A tombstone must never be written into it, or an
    // item would look like the closet content itself.
    t.assert(backing.td_gear_closet === undefined && backing.trip_dialed_master_gear_cache === undefined,
      'recorded a tombstone into the closet pair — the pair IS the closet, this is a record ABOUT it');
  });

  await tester.group('add → read → clear, keyed exactly as the caller passes them', (t) => {
    const { store } = loadStore();
    store.addTombstones(['rainshell']);
    t.assert(store.hasTombstone('rainshell'), 'a recorded name reads back as owed');
    t.assert(!store.hasTombstone('puffyjacket'), 'an unrecorded name is not owed');
    t.assert(Object.prototype.hasOwnProperty.call(store.readTombstones(), 'rainshell'),
      'readTombstones exposes the live map the panel filters with');
    // The store must NOT re-normalize: a second normalizer is how two readers
    // of one record start disagreeing, which is the class of bug this file
    // exists to end. The key that goes in is the key that comes out.
    store.addTombstones(['Rain Shell']);
    t.assert(store.hasTombstone('Rain Shell') && store.hasTombstone('rainshell'),
      'the store re-normalized a key — the caller owns normalization, and a second key space ' +
      'here would silently orphan half the record');
    store.clearTombstones(['rainshell']);
    t.assert(!store.hasTombstone('rainshell'),
      'a confirmed (or void) delete must stop filtering the name');
    t.assert(store.hasTombstone('Rain Shell'),
      'clearing one name must not clear another');
    t.assert(Object.keys(store.readTombstones()).length === 1,
      'the map must contain exactly the name that is still owed');
  });

  await tester.group('a tombstone change invalidates a read that is already in flight', (t) => {
    // The CLEAR side is the dangerous one. A delete gets confirmed by a replay
    // while a fetch is in flight; that fetch was read before the delete
    // committed, so it still carries the row. With nothing invalidated, the
    // pending fetch applies and a deleted item is back on screen for the rest
    // of the session — the same read-after-write shape the epoch exists for,
    // reached through the tombstone record instead of through `write()`.
    const { store } = loadStore();
    store.addTombstones(['rainshell']);
    const token = store.mutationToken();
    t.assert(store.isTokenCurrent(token), 'precondition: nothing has been written yet');
    store.clearTombstones(['rainshell']);
    t.assert(!store.isTokenCurrent(token),
      'clearing a tombstone left an in-flight fetch valid — that fetch still carries the row the ' +
      'server just confirmed deleted, and applying it repaints the item');
    const token2 = store.mutationToken();
    store.addTombstones(['puffyjacket']);
    t.assert(!store.isTokenCurrent(token2),
      'recording a tombstone must invalidate an in-flight fetch too: the fetch may carry the very ' +
      'name being deleted');
    const token3 = store.mutationToken();
    store.clearTombstones(['nothing-owed']);
    t.assert(store.isTokenCurrent(token3),
      'a clear that changed nothing must NOT invalidate anything — otherwise every no-op clear ' +
      'throws away a legitimate fetch and the closet stops reflecting the server');
  });

  await tester.group('an aged tombstone expires AND is rewritten out of storage', (t) => {
    const old = Date.now() - 8 * DAY;
    const fresh = Date.now() - 60 * 1000;
    const { store, backing } = loadStore({
      td_gear_closet_tombstones: JSON.stringify({ stale: old, fresh }),
    });
    const live = store.readTombstones();
    t.assert(!Object.prototype.hasOwnProperty.call(live, 'stale'),
      'a tombstone older than its TTL must not filter anything — the safety valve that stops a ' +
      'delete which can never be confirmed from hiding a name forever');
    t.assert(Object.prototype.hasOwnProperty.call(live, 'fresh'),
      'a fresh tombstone must survive the prune');
    t.assert(store.hasTombstone('fresh') && !store.hasTombstone('stale'),
      'hasTombstone must agree with readTombstones, prune included');
    const persisted = JSON.parse(backing.td_gear_closet_tombstones);
    t.assert(!Object.prototype.hasOwnProperty.call(persisted, 'stale'),
      'the aged entry must be REWRITTEN out of storage, not merely ignored on read — otherwise ' +
      'it comes back to life on every read and never actually expires');
    t.assert(Object.prototype.hasOwnProperty.call(persisted, 'fresh'),
      'pruning must not drop the live entries with it');
    t.assert(store.TOMBSTONE_TTL_MS === 7 * DAY,
      'the TTL changed — it is a documented bound (long enough for a queued delete to land on a ' +
      'device that was offline, short enough that a name cannot hide indefinitely); update the ' +
      'doc comment in gearClosetStore.mjs with it');
  });

  await tester.group('readVisible(): the closet minus the names whose delete is still owed', (t) => {
    // The panel paints it, the dashboard card counts it, the rail badge counts
    // it. One answer — otherwise the rail says `99+` beside a closet the panel
    // has just drawn as empty (user report).
    const seed = {
      td_gear_closet: JSON.stringify([{ name: 'Rain Shell' }, { name: 'Puffy Jacket' }]),
      td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }),
    };
    const { store, sandbox } = loadStore(seed);
    sandbox.GearNameKey = {
      normGearName: (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
    };
    t.assert(store.read().length === 2, 'precondition: both rows are stored');
    t.assert(store.readVisible().length === 1, 'the owed name must not be visible');
    t.assert(store.readVisible()[0].name === 'Puffy Jacket', 'and the other row must still be');
    t.assert(store.count() === 1,
      'count() must answer the VISIBLE list — it is what the rail badge prints');
    store.clearTombstones(['rainshell']);
    t.assert(store.count() === 2,
      'the release restores the row: the record decides, not whatever the cache happens to hold');
    // Fail OPEN without the canonical key: a missing dependency must never hide
    // a real item (the tombstone keys are normalized, so guessing would hide the
    // wrong rows or none).
    const bare = loadStore(seed);
    t.assert(bare.store.readVisible().length === 2,
      'without GearNameKey the filtered read must return the closet untouched');
  });

  await tester.group('refresh() cannot write back a row whose delete is still owed', async (t) => {
    // User report: a 104-item bulk delete showed the success toast and the
    // gear table/grid still listed every item until a reload. The delete and
    // the server were fine; a domain refresh landed BETWEEN the local prune and
    // the server commit and wrote the pre-delete answer back. Its tombstone
    // filter looked names up unmormalized, so it matched nothing.
    const seed = {
      td_gear_closet: JSON.stringify([]),
      td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }),
    };
    const { store, sandbox } = loadStore(seed);
    sandbox.GearNameKey = {
      normGearName: (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
    };
    sandbox.API = {
      rpc: () => Promise.resolve([{ name: 'Rain Shell' }, { name: 'Puffy Jacket' }]),
    };
    const ok = await store.refresh();
    t.assert(ok === true, 'refresh() still applies the rows it may keep');
    const kept = store.read();
    t.assert(kept.length === 1 && kept[0].name === 'Puffy Jacket',
      'refresh() wrote back a row whose delete is still owed (got ' + kept.map((i) => i.name).join(',') +
      ') — an answer issued between the local prune and the server commit resurrects deleted items');

    // The filter must not become "never apply a refresh": a closet with nothing
    // owed still takes the server's answer whole.
    const clean = loadStore({ td_gear_closet: JSON.stringify([]) });
    clean.sandbox.GearNameKey = sandbox.GearNameKey;
    clean.sandbox.API = {
      rpc: () => Promise.resolve([{ name: 'Tent' }, { name: 'Rope' }]),
    };
    t.assert(await clean.store.refresh() === true && clean.store.read().length === 2,
      'a refresh with nothing owed must still write the server answer through');
  });

  await tester.group('malformed, absent and hostile storage all read as "nothing owed"', (t) => {
    for (const bad of ['', 'not json', '[]', '"a string"', 'null', '42']) {
      const { store } = loadStore({ td_gear_closet_tombstones: bad });
      const map = store.readTombstones();
      t.assert(map && typeof map === 'object' && !Array.isArray(map),
        'malformed storage (' + JSON.stringify(bad) + ') must read as an empty record');
      t.assert(Object.keys(map).length === 0,
        'malformed storage (' + JSON.stringify(bad) + ') must not report owed names');
    }
    const empty = loadStore({}).store;
    t.assert(Object.keys(empty.readTombstones()).length === 0, 'absent storage means nothing is owed');
    // And the mutators must not throw when storage refuses to work: this runs on
    // the closet's boot path, next to a delete the user just made.
    const hostile = loadStoreWithHostileStorage();
    let threw = null;
    try {
      hostile.addTombstones(['rainshell']);
      hostile.clearTombstones(['rainshell']);
      t.assert(Object.keys(hostile.readTombstones()).length === 0,
        'a storage that throws must read as empty rather than propagate');
    } catch (e) { threw = e; }
    t.assert(threw === null, 'storage failure escaped a tombstone call: ' + (threw && threw.message));
  });

  await tester.group('the record IS the shared pending-delete implementation', (t) => {
    // The store used to own a second copy of the prune/write/clear algorithm.
    // A second copy is how two readers of one record start disagreeing, so the
    // adoption is pinned — including the fail-loud half: a tombstone call with
    // no bridge must throw, never answer "nothing owed" (which would repaint
    // every deleted item on the next fetch).
    t.assert(/window\.PendingDeletes/.test(CLOSET_STORE_SRC),
      'the store no longer reaches the shared record (src/stores/pendingDeletes.mjs)');
    t.assert(!/function _writeTombstones\b/.test(CLOSET_STORE_SRC),
      'the store kept a local tombstone writer — that is the second implementation the extraction removed');
    const bare = { console, Date, Object, JSON, Array, String, Number, Math };
    bare.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    bare.window = bare;
    vm.createContext(bare);
    vm.runInContext(stripEsm(CLOSET_STORE_SRC), bare, { filename: 'gearClosetStore.mjs' });
    let threw = null;
    try { bare.window.gearClosetStore.readTombstones(); } catch (e) { threw = e; }
    t.assert(threw && /PendingDeletes/.test(threw.message),
      'a missing bridge must throw, not silently read as "nothing owed"');
  });

  await tester.group('the panel mirrors the same key and the same TTL', (t) => {
    // The panel has its own load-order fallback (the same exception
    // `_persistCloset`'s fallback covers). Two literals that must agree are two
    // literals that will drift, so they are pinned here.
    const panelKey = /var GC_TOMBSTONE_KEY = '([^']+)'/.exec(PANEL_SRC);
    t.assert(panelKey && panelKey[1] === 'td_gear_closet_tombstones',
      'the panel fallback writes a different key than the store — a delete recorded before the ' +
      'store loads would be invisible to every read after it');
    const panelTtl = /var GC_TOMBSTONE_TTL_MS = ([0-9 *]+);/.exec(PANEL_SRC);
    t.assert(panelTtl, 'the panel fallback has no TTL constant');
    if (panelTtl) {
      const value = Function('return (' + panelTtl[1] + ');')();
      const storeTtl = loadStore({}).store.TOMBSTONE_TTL_MS;
      t.assert(value === storeTtl,
        'the panel TTL is ' + value + ' and the store TTL is ' + storeTtl + ' — the two paths ' +
        'would expire the same record at different times');
    }
  });

  await tester.group('the record is wiped at the account boundary', (t) => {
    // A tombstone is user data by derivation. Left behind, it filters a name out
    // of the NEXT account's first fetch — which reads to that user as an item
    // that never arrived, with nothing on screen to explain it.
    t.assert(/USER_OWNED_KEYS = \[[\s\S]*?'td_gear_closet_tombstones'/.test(STORAGE_LIB_SRC),
      'js/trip-dialed-storage.mjs USER_OWNED_KEYS does not list the tombstone key, so a logout ' +
      'leaves one account\'s owed deletes hiding the next account\'s items');
    t.assert(/LOGIN_RESET_OWNED_KEYS = \[[\s\S]*?'td_gear_closet_tombstones'/.test(LOGIN_SRC),
      'src/auth/Login.html LOGIN_RESET_OWNED_KEYS does not list it — the standalone auth page ' +
      'mirrors that manifest and must stay in sync');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();
