/**
 * DiscoveryPanel.dismissed.tests.js — the discovery delete's READ half.
 *
 * WHY THIS EXISTS. Every other panel in the app deletes against a server, so
 * "the row is gone" and "the server still has it" are two different states a
 * tombstone can distinguish. The discovery feed has the opposite shape: the
 * places live ONLY in `td_discovery_places`, and the thing that puts a spot
 * back is the FEED RPC — `fetchNearbyLocations` answers with the same
 * landmarks every time, and `_mergeLandmarks`' contract is "adds only NEW
 * spots — landmarks whose approx lat/lon (~110 m cell) already exist in the
 * feed are IGNORED". A deleted spot is absent locally, so it reads as new,
 * and the next refresh or search re-adds it under a fresh id with no saved
 * state. Delete looked complete and was not.
 *
 * The fix is the dismissed-cell record (`td_discovery_dismissed`): keyed by
 * the merge's own dedupe cell, written in the same block as the local prune,
 * consulted before a landmark is added, never cleared on a later fetch (there
 * is no server row to confirm) and deliberately kept across "Clear all"
 * (emptying the feed is not an undo of the spots the user deleted).
 *
 * Two halves are pinned:
 *   1. BEHAVIOUR — the real `_mergeLandmarks` (extracted and executed) must
 *      refuse a dismissed cell while still adding every other new spot, and
 *      the real `_dismissPlaces` must record exactly the coordinate-bearing
 *      rows. The suite re-runs the merge with the filter line REMOVED to prove
 *      the assertion is load-bearing (mutation proof).
 *   2. WIRING — where the record is written relative to the prune, and that
 *      both account-boundary wipe lists carry the key.
 *
 * Run: node src/panels/DiscoveryPanel.dismissed.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'DiscoveryPanel.mjs'), 'utf8');
const PENDING_DELETES_RAW = fs.readFileSync(
  path.join(ROOT, 'src', 'stores', 'pendingDeletes.mjs'), 'utf8');

/**
 * ESM source → classic-script source, the include pipeline's own transform.
 * `export default <expression>;` is dropped whole (AGENTS §1.3 — stripping
 * only the keyword leaves `default pendingDeletes;`, which does not parse).
 */
const stripEsm = (src) => src
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');
const PENDING_DELETES_SRC = stripEsm(PENDING_DELETES_RAW);

/** Source with comments blanked, so assertions see code, not prose about code. */
function code(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const two = src.slice(i, i + 2);
    if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; out += ' '; continue; }
    if (two === '//' && src[i - 1] !== ':' && src[i - 1] !== '"' && src[i - 1] !== "'") {
      const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue;
    }
    out += src[i];
  }
  return out;
}
const SRC = code(RAW);

/** The balanced `function NAME(...) {…}` declaration, as source text. */
function fnSource(name, from = 0) {
  const at = SRC.indexOf('function ' + name + '(', from);
  assert.notEqual(at, -1, 'not found: function ' + name);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) return SRC.slice(at, i + 1);
    }
  }
  throw new Error('unbalanced block for ' + name);
}

function makeStorage(seed) {
  const store = Object.assign({}, seed || {});
  return {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    dump: () => store,
  };
}

/**
 * The real helpers + the real merge, executed. `_readPlaces` and `_catImage`
 * are the merge's only dependencies that are not extracted here, so they are
 * supplied as the feed reader / image picker they are in the panel.
 */
function loadDismissedRuntime(storage, options) {
  const opts = options || {};
  const constDecl = (SRC.match(/var DISMISSED_KEY = '[^']+';/) || [])[0];
  const recDecl = (SRC.match(/var _dismissedRecord = null;/) || [])[0];
  assert.ok(constDecl, 'DISMISSED_KEY declaration found');
  assert.ok(recDecl, '_dismissedRecord declaration found');

  let merge = fnSource('_mergeLandmarks');
  if (opts.removeDismissedFilter) {
    const before = merge;
    merge = merge.replace(/if \(dismissed\[approxKey\]\) continue;\s*/, '');
    assert.notEqual(merge, before, 'mutation: the dismissed filter line was removable');
  }

  const sandbox = {
    window: { localStorage: storage },
    console,
    Date,
    // The merge's non-extracted dependencies, shaped like the panel's own.
    _readPlaces: function () {
      const raw = storage.getItem('td_discovery_places');
      try { const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; } catch (_) { return []; }
    },
    _catImage: function () { return 'stub.jpg'; },
  };
  vm.createContext(sandbox);
  // The shared record FIRST, exactly as index-shell.html includes it: the
  // panel's `_dismissed()` reaches it through the window.PendingDeletes bridge,
  // so a sandbox without it would be testing a load order the app never has.
  vm.runInContext(PENDING_DELETES_SRC, sandbox, { filename: 'pendingDeletes.mjs' });
  vm.runInContext(
    constDecl + '\n'
      + recDecl + '\n'
      + fnSource('_approxCell') + '\n'
      + fnSource('_dismissed') + '\n'
      + fnSource('_readDismissed') + '\n'
      + fnSource('_dismissPlaces') + '\n'
      + merge,
    sandbox,
    { filename: 'DiscoveryPanel.extracted.mjs' },
  );
  return sandbox;
}

const KEY = 'td_discovery_dismissed';
const FEED_KEY = 'td_discovery_places';

function landmark(name, lat, lon, category) {
  return { name: name, lat: lat, lon: lon, category: category || 'nature' };
}

test('_dismissPlaces records exactly the coordinate-bearing rows', () => {
  const storage = makeStorage({});
  const rt = loadDismissedRuntime(storage);
  rt._dismissPlaces([
    { name: 'North Peak', lat: 40.01, lon: -3.01 },
    { name: 'No coords' },
    null,
    { name: 'String coords', lat: '40.02', lon: '-3.02' },
  ]);
  const stored = JSON.parse(storage.getItem(KEY));
  assert.deepEqual(Object.keys(stored), ['40.010,-3.010'],
    'only the numeric-coordinate row is recorded (the merge reads coords the same way)');
  assert.equal(typeof stored['40.010,-3.010'], 'number', 'the record stores a timestamp');
});

test('a dismissed cell is never re-added by the feed merge', () => {
  const storage = makeStorage({
    [FEED_KEY]: JSON.stringify([
      { id: 'disc-1', name: 'Blue Lake', lat: 40.02, lon: -3.02, saved: true },
    ]),
  });
  const rt = loadDismissedRuntime(storage);
  // The user deletes North Peak: record the cell, prune the feed (what
  // _bulkDelete does in one block).
  rt._dismissPlaces([{ name: 'North Peak', lat: 40.01, lon: -3.01 }]);

  const result = rt._mergeLandmarks([
    landmark('North Peak', 40.01, -3.01),      // the deleted spot, unchanged
    landmark('East Ridge', 40.03, -3.03),      // genuinely new
    landmark('Blue Lake dupe', 40.02, -3.02),  // existing cell
  ]);
  assert.equal(result.added, 1, 'only the genuinely new landmark is added');
  const names = result.places.map((p) => p.name);
  assert.equal(names.indexOf('North Peak'), -1, 'the deleted spot does not come back');
  assert.equal(names.indexOf('East Ridge') !== -1, true, 'the new spot still merges');
  assert.equal(result.places.length, 2, 'feed = existing lake + one new spot');
});

test('mutation proof: without the dismissed filter the deleted spot IS re-added', () => {
  const storage = makeStorage({ [FEED_KEY]: JSON.stringify([]) });
  const rt = loadDismissedRuntime(storage, { removeDismissedFilter: true });
  rt._dismissPlaces([{ name: 'North Peak', lat: 40.01, lon: -3.01 }]);
  const result = rt._mergeLandmarks([landmark('North Peak', 40.01, -3.01)]);
  assert.equal(result.added, 1, 'the mutant re-adds the deleted spot — the assertion above depends on the filter');
});

test('clear-all does not retire the dismissals (delete is not undone by emptying the feed)', () => {
  assert.equal(SRC.indexOf('removeItem(DISMISSED_KEY)'), -1,
    'nothing removes the dismissed record wholesale');
  const clearBody = SRC.indexOf('_savePlaces([])');
  assert.notEqual(clearBody, -1, 'Clear all still empties the feed');
  assert.equal(SRC.indexOf('_dismissed().clear'), -1,
    'Clear all does not clear the dismissed record either — emptying the feed is not an undo');
});

test('the dismissal record IS the shared pending-delete implementation', () => {
  assert.ok(SRC.indexOf('window.PendingDeletes') !== -1,
    'the panel no longer reaches the shared record — a second implementation is how the two ' +
    'halves of this record start disagreeing (audit PR-SEP-70)');
  assert.equal(SRC.indexOf('localStorage.setItem(DISMISSED_KEY'), -1,
    'the panel kept a local writer for the record');
  // And without the bridge it must FAIL LOUDLY: silently answering "nothing owed" would
  // re-add every dismissed landmark on the next feed merge (the exact bug this file pins).
  const bare = { window: { localStorage: makeStorage({}) }, console, Date };
  vm.createContext(bare);
  const decl = (SRC.match(/var DISMISSED_KEY = '[^']+';/) || [])[0];
  const recDecl = (SRC.match(/var _dismissedRecord = null;/) || [])[0];
  assert.ok(decl && recDecl, 'the record declarations are extractable');
  vm.runInContext(decl + '\n' + recDecl + '\n' + fnSource('_dismissed'), bare,
    { filename: 'DiscoveryPanel.record-only.mjs' });
  assert.throws(() => bare._dismissed(), /PendingDeletes/,
    'a missing bridge must throw, not forget the dismissals');
});

test('wiring: the record is written with the local prune, before the save', () => {
  const body = fnSource('_bulkDelete');
  const dismissAt = body.indexOf('_dismissPlaces(removed)');
  const saveAt = body.indexOf('_savePlaces(places)');
  assert.notEqual(dismissAt, -1, '_bulkDelete records the deleted cells');
  assert.notEqual(saveAt, -1, '_bulkDelete still persists the pruned feed');
  assert.ok(dismissAt < saveAt, 'the record is written BEFORE the prune is persisted');
  assert.ok(body.indexOf('removed.push(places[ri])') !== -1,
    'the removed rows are collected from the pre-prune list');
});

test('wiring: the merge consults the record before it can add a landmark', () => {
  const body = fnSource('_mergeLandmarks');
  const readAt = body.indexOf('_readDismissed()');
  const checkAt = body.indexOf('dismissed[approxKey]) continue');
  const pushAt = body.indexOf('merged.push(');
  assert.notEqual(readAt, -1, 'the merge reads the dismissed record');
  assert.notEqual(checkAt, -1, 'the merge checks the landmark cell');
  assert.notEqual(pushAt, -1, 'the merge still appends genuinely new spots');
  assert.ok(readAt < checkAt && checkAt < pushAt,
    'read → check → append, so a dismissed cell is skipped before it is added');
});

test('the dismissed key is wiped at both account boundaries', () => {
  const storageSrc = fs.readFileSync(path.join(ROOT, 'js', 'trip-dialed-storage.mjs'), 'utf8');
  const loginSrc = fs.readFileSync(path.join(ROOT, 'src', 'auth', 'Login.html'), 'utf8');
  assert.ok(storageSrc.indexOf("'td_discovery_dismissed'") !== -1,
    'USER_OWNED_KEYS carries the dismissal record');
  assert.ok(loginSrc.indexOf("'td_discovery_dismissed'") !== -1,
    'LOGIN_RESET_OWNED_KEYS carries it too — a leftover cell would hide a spot from the next account');
});
