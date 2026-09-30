/**
 * FavouritesPanel.pending-sync.tests.js — the favourites delete's two gaps.
 *
 * WHY THIS EXISTS. The favourites panel already keeps an outstanding-change
 * queue (`td_fav_pending_sync`: `{type:'save'|'delete', data}`) and prunes the
 * local copy the moment the user deletes. Two halves of the contract were
 * still missing, and both are the same defect the gear closet shipped:
 *
 *   1. THE READ FILTER. A delete whose request did not land stays in the
 *      queue — but `_loadPlaces` applied the cloud answer unfiltered, and the
 *      cloud still had the row. The next mount/refresh (and a mount is a rail
 *      click away) put it back, with only the earlier warning toast to explain
 *      it. `_withoutPendingDeletes` hides exactly the ids with a pending
 *      delete; the same success that clears the queue entry releases the row.
 *   2. THE BOOT DRAIN. `_retrySync` ran from the window's `online` event and
 *      nowhere else, so a failure that happened while the browser WAS online
 *      had no event to wait for — it sat pending for the rest of the session.
 *      The queue is now attempted once per page load (silent on the way in;
 *      the outcome toast is kept).
 *
 * The queue key is also user-owned state: replaying a pending save into the
 * next account pushes the previous user's places into their list, so it is
 * pinned into both account-boundary wipe lists alongside the gear queue
 * (`offline_mutations_v1`), which had the same hole.
 *
 * Run: node src/panels/FavouritesPanel.pending-sync.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'FavouritesPanel.mjs'), 'utf8');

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

function loadFilter(pending, options) {
  const opts = options || {};
  let source = fnSource('_withoutPendingDeletes');
  if (opts.disableFilter) {
    const before = source;
    source = source.replace(
      /return places\.filter\(function \(p\) \{ return !\(p && deleted\[p\.id\]\); \}\);/,
      'return places;',
    );
    assert.notEqual(source, before, 'mutation: the filter return was replaceable');
  }
  const sandbox = { _loadPendingFromLocal: () => pending };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'FavouritesPanel.extracted.mjs' });
  return sandbox._withoutPendingDeletes;
}

const PLACES = [
  { id: 'fav-1', name: 'Whitney Portal' },
  { id: 'fav-2', name: 'Blue Lake' },
  { id: 'fav-3', name: 'Sierra Camp' },
];

test('a pending delete drops exactly its row from the cloud answer', () => {
  const filter = loadFilter([{ type: 'delete', data: 'fav-2' }]);
  const kept = filter(PLACES);
  assert.deepEqual(kept.map((p) => p.id), ['fav-1', 'fav-3'],
    'the row whose delete has not landed is not painted back');
});

test('pending saves and empty queues do not hide anything', () => {
  const withSave = loadFilter([{ type: 'save', data: { id: 'fav-9', name: 'New spot' } }]);
  assert.equal(withSave(PLACES).length, PLACES.length, 'a pending save is not a delete');
  const empty = loadFilter([]);
  assert.equal(empty(PLACES), PLACES, 'with no pending changes the same array is returned (no copy)');
  assert.deepEqual(empty([]), [], 'empty input is safe');
});

test('malformed queue entries and id-less rows are safe', () => {
  const filter = loadFilter([null, { type: 'delete' }, { type: 'delete', data: '' }]);
  assert.equal(filter(PLACES).length, PLACES.length, 'entries without a usable id filter nothing');
  const withNullRow = loadFilter([{ type: 'delete', data: 'fav-1' }]);
  const nullRows = withNullRow([null, { id: 'fav-1' }, undefined]);
  assert.equal(nullRows.length, 2, 'non-object rows are kept; only the matching id is dropped');
  assert.equal(nullRows[0], null, 'the first non-object row is untouched');
  assert.equal(nullRows[1], undefined, 'the second non-object row is untouched');
});

test('mutation proof: without the filter the deleted row is painted back', () => {
  const filter = loadFilter([{ type: 'delete', data: 'fav-2' }], { disableFilter: true });
  const kept = filter(PLACES);
  assert.equal(kept.length, 3, 'the mutant resurrects fav-2 — the assertion above depends on the filter');
});

test('wiring: the cloud answer passes through the filter before it is cached and saved', () => {
  const body = fnSource('_loadPlaces');
  const filterAt = body.indexOf('_withoutPendingDeletes(members)');
  const saveAt = body.indexOf('_saveLocal(_allPlaces)');
  assert.notEqual(filterAt, -1, '_loadPlaces applies the pending-delete filter to the server answer');
  assert.notEqual(saveAt, -1, '_loadPlaces still caches the answer locally');
  assert.ok(filterAt < saveAt, 'the filter runs before the local copy is written');
});

test('wiring: the pending queue is attempted once per page load, silently', () => {
  const mountBody = fnSource('mount');
  assert.ok(mountBody.indexOf('_bootDrained') !== -1, 'mount gates the drain on the boot flag');
  assert.ok(mountBody.indexOf('_retrySync(true)') !== -1, 'the boot drain calls the silent retry');
  assert.ok(/if \(!_bootDrained\)/.test(mountBody), 'the gate is a one-shot guard');
  const retrySrc = fnSource('_retrySync');
  assert.ok(retrySrc.indexOf('function _retrySync(silent)') !== -1, '_retrySync takes the silent flag');
  assert.ok(retrySrc.indexOf('if (!silent && typeof globalShowToast') !== -1,
    'the opening "Syncing…" toast is suppressed on the silent path, the outcome toast is not');
});

test('the pending queue and the gear/trip queue are wiped at both account boundaries', () => {
  const storageSrc = fs.readFileSync(path.join(ROOT, 'js', 'trip-dialed-storage.mjs'), 'utf8');
  const loginSrc = fs.readFileSync(path.join(ROOT, 'src', 'auth', 'Login.html'), 'utf8');
  assert.ok(storageSrc.indexOf("'td_fav_pending_sync'") !== -1,
    'USER_OWNED_KEYS carries the favourites pending queue');
  assert.ok(loginSrc.indexOf("'td_fav_pending_sync'") !== -1,
    'LOGIN_RESET_OWNED_KEYS carries it too');
  assert.ok(storageSrc.indexOf("'offline_mutations_v1'") !== -1,
    'USER_OWNED_KEYS carries the gear/trip offline queue');
  assert.ok(loginSrc.indexOf("'offline_mutations_v1'") !== -1,
    'LOGIN_RESET_OWNED_KEYS carries the gear/trip offline queue too');
});
