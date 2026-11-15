/**
 * tripLifecycle.abort.tests.js — abort is a transition, not a delete (§3.12).
 *
 * Run: node src/stores/tripLifecycle.abort.tests.js
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); }
}

function fakeStorage(seed) {
  const map = Object.assign({}, seed || {});
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
    setItem(k, v) { map[k] = String(v); },
    removeItem(k) { delete map[k]; },
    _map: map
  };
}

(async function main() {
  const mod = await import(pathToFileURL(path.join(__dirname, 'tripLifecycle.mjs')).href);
  const create = mod.createTripLifecycle;

  function make(seed) {
    const target = {};
    const storage = fakeStorage(seed);
    const store = create({ target, storage });
    store.restoreFromStorage();
    return { target, storage, store };
  }

  console.log('\nabort: completed + stamped, nothing cleared');
  {
    const { target, storage, store } = make();
    store.lock();
    const state = store.abort(1700000000000);
    assert(state === 'aborted', 'state is aborted (got ' + state + ')');
    assert(target.isMissionCompleted === true, 'completion projection is true for readers');
    assert(target.isMissionLocked === false, 'deployment ended');
    assert(storage.getItem('is_mission_aborted') === 'true', 'abort key persisted');
    assert(storage.getItem('mission_aborted_at') === '1700000000000', 'abort timestamp persisted');
    assert(store.isAborted() === true, 'isAborted()');
  }

  console.log('\nreopen: active again, abort stamp gone');
  {
    const { target, storage, store } = make();
    store.abort(1700000000000);
    const state = store.reopen();
    assert(state === 'locked', 'reopen → locked (got ' + state + ')');
    assert(target.isMissionLocked === true && target.isMissionCompleted === false, 'projections flipped');
    assert(storage.getItem('is_mission_aborted') === null, 'abort key removed');
    assert(storage.getItem('mission_aborted_at') === null, 'abort stamp removed');
    assert(store.isAborted() === false, 'isAborted() false');
  }

  console.log('\ncomplete clears an earlier abort');
  {
    const { store } = make();
    store.abort(1700000000000);
    const state = store.complete();
    assert(state === 'completed', 'a real finish is completed, not aborted (got ' + state + ')');
    assert(store.isAborted() === false, 'the abort stamp does not outlive the finish');
  }

  console.log('\nclear clears everything');
  {
    const { storage, store } = make();
    store.abort(1);
    store.clear();
    assert(store.state() === 'none', 'none');
    assert(storage.getItem('is_mission_aborted') === null
      && storage.getItem('mission_aborted_at') === null, 'no abort keys left');
  }

  console.log('\nrestoreFromStorage adopts an aborted trip');
  {
    const { store } = make({ is_mission_completed: 'true', is_mission_aborted: 'true' });
    assert(store.state() === 'aborted', 'a reload still reads aborted');
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();
