/**
 * pendingDeletes.tests.js — the ONE pending-delete record.
 *
 * WHY THIS EXISTS. Every bulk-delete surface has two halves: the local prune
 * the user sees, and the server/feed answer that confirms it. Any read that
 * lands between them still carries the row, and applying it undoes the delete:
 *
 *   - the gear closet repainted a deleted item until `td_gear_closet_tombstones`
 *     existed (audit D85);
 *   - Discovery re-added a deleted landmark under a fresh id until
 *     `td_discovery_dismissed` existed (audit D92);
 *   - Favourites applied the cloud answer unfiltered until
 *     `_withoutPendingDeletes` existed, and the Logic Tuner removed rows for
 *     deletes the server refused (D92 / D96).
 *
 * The first two are the SAME record — a keyed set of "this key's delete is
 * owed" with the same prune-on-read and clear-on-confirmation rules — and they
 * were implemented twice. `src/stores/pendingDeletes.mjs` is the one
 * implementation; these tests cover its contract and pin that the two adopters
 * actually use it (a silent third copy is the failure mode this file exists to
 * end).
 *
 * Run: node src/stores/pendingDeletes.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'pendingDeletes.mjs'), 'utf8');
const CLOSET_STORE_SRC = fs.readFileSync(path.join(__dirname, 'gearClosetStore.mjs'), 'utf8');
const DISCOVERY_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'panels', 'DiscoveryPanel.mjs'), 'utf8');
const INDEX_SHELL_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'views', 'index-shell.html'), 'utf8');
const STORAGE_LIB_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'js', 'trip-dialed-storage.mjs'), 'utf8');
const LOGIN_SRC = fs.readFileSync(path.join(__dirname, '..', 'auth', 'Login.html'), 'utf8');

/** ESM → classic-script source, exactly the include pipeline's transform. */
const stripEsm = (src) => src
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * The helper in a vm sandbox with a localStorage mock, loaded the way
 * index-shell.html loads it (classic script, `window` bridge). `seed` seeds the
 * backing store; `writes` records every setItem so a test can prove a no-op
 * change did not rewrite storage.
 */
function loadHelper(options) {
  const opts = options || {};
  const backing = Object.assign({}, opts.seed || {});
  const writes = [];
  const sandbox = {
    console, Promise, Error, TypeError, Object, JSON, Array, String, Number, Math, Date,
  };
  if (opts.withStorage !== false) {
    sandbox.localStorage = {
      getItem(k) { return hasOwn(backing, k) ? backing[k] : null; },
      setItem(k, v) { writes.push([k, String(v)]); backing[k] = String(v); },
      removeItem(k) { delete backing[k]; },
    };
  }
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(SRC), sandbox, { filename: 'pendingDeletes.mjs' });
  return { pd: sandbox.window.PendingDeletes, backing, writes, sandbox };
}

const DAY = 24 * 60 * 60 * 1000;

(async () => {
  const tester = new SimpleTester();

  await tester.group('the record is its own key and its own shape', (t) => {
    const { pd, backing } = loadHelper();
    t.assert(pd && typeof pd.create === 'function',
      'the window bridge must expose create() (this is how the classic IIFE panels reach it)');
    t.assert(pd.DEFAULT_TTL_MS === 7 * DAY,
      'the default TTL is a documented bound: long enough for a queued delete to land offline, ' +
      'short enough that a name cannot hide forever');
    t.assert(/pendingDeletes: a storage key is required/.test(SRC),
      'create() without a key must fail loudly rather than write into a shared key');
    const rec = pd.create({ key: 'td_test_pending' });
    rec.record(['a', 'b']);
    const raw = backing.td_test_pending;
    t.assert(typeof raw === 'string',
      'recording must persist a JSON value under the caller\'s key');
    const parsed = JSON.parse(raw);
    t.assert(parsed && typeof parsed === 'object' && !Array.isArray(parsed),
      'the shape is one flat object keyed by the caller\'s key (an array cannot answer "is this owed?" in one read)');
    t.assert(typeof parsed.a === 'number' && parsed.a > 0 && typeof parsed.b === 'number',
      'each entry carries the epoch it was recorded — the TTL cannot be computed without it');
  });

  await tester.group('record → read → release, keys passed through unchanged', (t) => {
    const { pd } = loadHelper();
    const rec = pd.create({ key: 'td_test_pending' });
    rec.record(['rainshell']);
    t.assert(rec.has('rainshell'), 'a recorded key reads back as owed');
    t.assert(!rec.has('puffyjacket'), 'an unrecorded key is not owed');
    t.assert(hasOwn(rec.read(), 'rainshell'), 'read() exposes the live map the surfaces filter with');
    // The module must NOT normalize: the caller owns the key space (the closet
    // panel owns GearNameKey.normGearName, Discovery owns the approx cell).
    rec.record(['Rain Shell']);
    t.assert(rec.has('Rain Shell') && rec.has('rainshell'),
      'the record re-normalized a key — a second key space here would silently orphan half the record');
    const rel = rec.release(['rainshell']);
    t.assert(rel.changed === true, 'releasing a recorded key reports the change');
    t.assert(!rec.has('rainshell'), 'a confirmed (or void) delete must stop filtering the key');
    t.assert(rec.has('Rain Shell'), 'releasing one key must not release another');
    t.assert(Object.keys(rec.read()).length === 1, 'exactly the still-owed key remains');
    rec.record('single-string');
    t.assert(rec.has('single-string'), 'a bare string is accepted like a one-element list');
    t.assert(rec.has('') === false, 'an empty key is never recorded (it would hide everything a blank answer maps to)');
    rec.clear();
    t.assert(Object.keys(rec.read()).length === 0, 'clear() forgets the whole record (account boundary)');
  });

  await tester.group('release reports changed — a no-op clear must not look like a change', (t) => {
    const { pd, writes } = loadHelper();
    const rec = pd.create({ key: 'td_test_pending' });
    rec.record(['a']);
    const before = writes.length;
    const noop = rec.release(['never-recorded']);
    t.assert(noop.changed === false,
      'releasing nothing must report changed: false — the closet store hangs its mutation epoch on ' +
      'a REAL change, and a no-op that looked real would discard a legitimate in-flight fetch');
    t.assert(writes.length === before,
      'a no-op release must not rewrite storage either');
    const real = rec.release(['a']);
    t.assert(real.changed === true && writes.length === before + 1,
      'a real release rewrites the record exactly once');
    t.assert(!hasOwn(real.map, 'a'), 'the released key is gone from the returned map');
  });

  await tester.group('an aged key expires, is rewritten out of storage, and ttlMs: null never ages', (t) => {
    const now = Date.now();
    const seed = {
      td_test_pending: JSON.stringify({ stale: now - 8 * DAY, fresh: now - 60 * 1000 }),
    };
    const { pd, backing } = loadHelper({ seed });
    const aging = pd.create({ key: 'td_test_pending' });
    const live = aging.read();
    t.assert(!hasOwn(live, 'stale'),
      'an entry older than the TTL must not filter anything — the safety valve for a delete that can ' +
      'never be confirmed');
    t.assert(hasOwn(live, 'fresh'), 'a fresh entry survives the prune');
    t.assert(aging.has('fresh') && !aging.has('stale'), 'has() must agree with read(), prune included');
    const persisted = JSON.parse(backing.td_test_pending);
    t.assert(!hasOwn(persisted, 'stale'),
      'the aged entry must be REWRITTEN out of storage, not merely ignored on read — otherwise it ' +
      'comes back to life on every read and never actually expires');
    t.assert(hasOwn(persisted, 'fresh'), 'pruning must not drop the live entries with it');

    // Discovery's policy: null (or 0) = the dismissal is remembered until the
    // user clears site data, because a landmark has no server row to confirm.
    const ancient = { old: now - 400 * DAY };
    const { pd: pd2 } = loadHelper({ seed: { td_test_forever: JSON.stringify(ancient) } });
    const never = pd2.create({ key: 'td_test_forever', ttlMs: null });
    t.assert(hasOwn(never.read(), 'old'),
      'ttlMs: null must never age an entry out (Discovery\'s no-server-row policy)');
    t.assert(never.ttlMs === null && pd.create({ key: 'td_test_zero', ttlMs: 0 }).ttlMs === null,
      'ttlMs: 0 means never age too — there is no "expire immediately" reading of this record');
  });

  await tester.group('malformed, absent and hostile storage all read as "nothing owed"', (t) => {
    for (const bad of ['', 'not json', '[]', '"a string"', 'null', '42']) {
      const { pd } = loadHelper({ seed: { td_test_pending: bad } });
      const map = pd.create({ key: 'td_test_pending' }).read();
      t.assert(map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length === 0,
        'malformed storage (' + JSON.stringify(bad) + ') must read as an empty record');
    }
    const { pd } = loadHelper({});
    t.assert(Object.keys(pd.create({ key: 'td_test_absent' }).read()).length === 0,
      'absent storage means nothing is owed');
    // No storage at all (privacy mode, or a pre-boot caller): the record must
    // stay usable and quiet — this runs on boot paths next to a fresh delete.
    const { pd: pdNoStore } = loadHelper({ withStorage: false });
    const rec = pdNoStore.create({ key: 'td_test_nostore' });
    let threw = null;
    try {
      rec.record(['a']);
      rec.release(['a']);
      rec.clear();
      t.assert(Object.keys(rec.read()).length === 0, 'no storage must read as empty, not throw');
    } catch (e) { threw = e; }
    t.assert(threw === null, 'a missing storage escaped a record call: ' + (threw && threw.message));
    // And a storage that throws on every operation must not break the caller's
    // delete — it is the same best-effort contract the call sites had.
    const { pd: pdHostile } = loadHelper({});
    const hostileStorage = {
      getItem() { throw new Error('storage disabled'); },
      setItem() { throw new Error('storage disabled'); },
      removeItem() { throw new Error('storage disabled'); },
    };
    const hostile = pdHostile.create({ key: 'td_test_hostile', storage: () => hostileStorage });
    threw = null;
    try {
      hostile.record(['a']);
      hostile.release(['a']);
      hostile.clear();
      t.assert(Object.keys(hostile.read()).length === 0, 'a throwing storage must read as empty');
    } catch (e) { threw = e; }
    t.assert(threw === null, 'storage failure escaped a record call: ' + (threw && threw.message));
  });

  await tester.group('storage is resolved lazily, at CALL time — not captured at load', (t) => {
    // These records are created during boot, before a test (or a privacy mode)
    // has decided whether localStorage exists; capturing it at creation is how
    // one surface silently stops persisting.
    const { pd, backing } = loadHelper({});
    let store = null;
    const rec = pd.create({ key: 'td_test_lazy', storage: () => store });
    rec.record(['early']);
    t.assert(Object.keys(rec.read()).length === 0,
      'precondition: with no storage yet, the record is empty');
    store = {
      getItem(k) { return hasOwn(backing, k) ? backing[k] : null; },
      setItem(k, v) { backing[k] = String(v); },
      removeItem(k) { delete backing[k]; },
    };
    rec.record(['late']);
    t.assert(rec.has('late'),
      'a storage that appears after creation must be used — the getter, not the value, is the contract');
    t.assert(/storage/.test(SRC) && /typeof opts\.storage === 'function'/.test(SRC),
      'the storage option must be a getter function');
  });

  await tester.group('both adopters construct through this module, and the shell loads it first', (t) => {
    // Adoption is the point of the extraction. A surface that keeps a private
    // copy of the algorithm is the bug class this module removes, so each one
    // is pinned here as well as in its own suite.
    t.assert(/window\.PendingDeletes/.test(CLOSET_STORE_SRC),
      'gearClosetStore no longer reaches the shared record');
    t.assert(!/function _writeTombstones\b/.test(CLOSET_STORE_SRC),
      'gearClosetStore kept a private tombstone writer');
    t.assert(/window\.PendingDeletes/.test(DISCOVERY_SRC),
      'DiscoveryPanel no longer reaches the shared record');
    t.assert(!/function _saveDismissed\b/.test(DISCOVERY_SRC),
      'DiscoveryPanel kept a private dismissed-record writer');
    const inc = INDEX_SHELL_SRC.indexOf("include('src/stores/pendingDeletes.mjs')");
    const closet = INDEX_SHELL_SRC.indexOf("include('src/stores/gearClosetStore.mjs')");
    const discovery = INDEX_SHELL_SRC.indexOf("include('src/panels/DiscoveryPanel.mjs')");
    t.assert(inc !== -1 && closet !== -1 && discovery !== -1,
      'index-shell must include the record and both consumers');
    t.assert(inc < closet && inc < discovery,
      'the shared record must load BEFORE both consumers — the bridge is what they reach it through, ' +
      'and a missing bridge must throw (it is not allowed to silently forget the deletes)');
  });

  await tester.group('both adopted keys are wiped at the account boundary', (t) => {
    // A pending delete is user data by derivation. Left behind, it hides a row
    // from the NEXT account's first read — an item that never arrives, with
    // nothing on screen to explain it.
    for (const key of ['td_gear_closet_tombstones', 'td_discovery_dismissed']) {
      t.assert(STORAGE_LIB_SRC.indexOf("'" + key + "'") !== -1,
        'js/trip-dialed-storage.mjs USER_OWNED_KEYS does not list ' + key);
      t.assert(LOGIN_SRC.indexOf("'" + key + "'") !== -1,
        'src/auth/Login.html LOGIN_RESET_OWNED_KEYS does not list ' + key);
    }
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();
