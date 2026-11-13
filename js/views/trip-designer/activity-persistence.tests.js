// activity-persistence.tests.js — the Trip Designer remembers the activity the
// reader picked last, and a FRESH plan preselects it.
//
// The user report: "persist the previously selected activity" — every new plan
// reopened with nothing checked and the same tile had to be picked again. The
// memory is a PREFERENCE, not trip state, so three rules matter and are pinned
// here: a restored draft always wins (it carries its own activity), an activity
// switched off in Preferences is not offered back, and Reset clears the key the
// same way it clears the crew memory.
//
// activity.mjs is evaluated whole (its only ESM import is stripped — every
// helper under test is local), because slicing one function would let a broken
// key or a second writer slip through.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEY = 'td_designer_activity_selection';

function mkStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

/** Evaluate the real module in a browser-shaped context with the designer
 *  collaborators it calls stubbed (state, grid sync, completion refresh). */
function build(seed) {
  const src = fs.readFileSync(path.join(__dirname, 'activity.mjs'), 'utf8')
    // The EffortGrade import is ESM-only and none of these helpers use it.
    .replace(/^import .*$/gm, '');
  const storage = mkStorage(seed);
  const state = { activity: '', intensity: '', customActivityName: '', customIntensity: '' };
  const synced = [];
  const sb = { console };
  sb.window = sb;
  sb.localStorage = storage;
  vm.createContext(sb);
  vm.runInContext(src, sb, { filename: 'activity.mjs' });
  sb.tdGetState = () => state;
  sb.tdSyncActivityGrid = (canvas, activity) => synced.push(activity);
  sb.tdRefreshCompletion = () => {};
  sb.tdIntensityFor = (a) => (a === 'hike' ? 'mod' : (a === 'run' ? 'veryHigh' : 'low'));
  return { sb, storage, state, synced };
}

test('the last selection round-trips through the persistence key', () => {
  const { sb, storage } = build();
  sb.tdPersistActivitySelection('hike', 'mod');
  const raw = storage.getItem(KEY);
  assert.ok(raw, 'the key is written');
  const doc = JSON.parse(raw);
  assert.equal(doc.activity, 'hike');
  assert.equal(doc.intensity, 'mod');

  const back = sb.tdReadPersistedActivitySelection();
  assert.ok(back, 'the selection reads back');
  assert.equal(back.activity, 'hike');
  assert.equal(back.intensity, 'mod');
});

test('an id that is not a grid option is refused instead of half-restored', () => {
  const { sb, storage } = build();
  storage.setItem(KEY, JSON.stringify({ activity: 'paragliding', intensity: 'high' }));
  assert.equal(sb.tdReadPersistedActivitySelection(), null,
    'an unknown activity must not come back and must never be selected');

  storage.setItem(KEY, JSON.stringify({ activity: 'walk' }));
  const walk = sb.tdReadPersistedActivitySelection();
  assert.equal(walk.activity, 'walk', 'a known id still reads');
  assert.equal(walk.intensity, '', 'a missing intensity is empty, not guessed here');
});

test('malformed storage is ignored, not thrown', () => {
  const { sb, storage } = build();
  storage.setItem(KEY, '{not json');
  assert.equal(sb.tdReadPersistedActivitySelection(), null);
  storage.setItem(KEY, JSON.stringify(['walk']));
  assert.equal(sb.tdReadPersistedActivitySelection(), null);
});

test('a fresh plan adopts the remembered activity and re-syncs the grid', () => {
  const { sb, storage, state, synced } = build();
  storage.setItem(KEY, JSON.stringify({ activity: 'run', intensity: 'veryHigh' }));
  assert.equal(sb.tdAdoptPersistedActivity({}), true, 'an empty plan adopts it');
  assert.equal(state.activity, 'run');
  assert.equal(state.intensity, 'veryHigh');
  assert.equal(synced.length, 1);
  assert.equal(synced[0], 'run', 'the grid is told, so aria-checked follows');
});

test('a restored draft always wins over the memory', () => {
  const { sb, storage, state } = build();
  storage.setItem(KEY, JSON.stringify({ activity: 'run' }));
  state.activity = 'walk';
  assert.equal(sb.tdAdoptPersistedActivity({}), false, 'a plan with its own answer is untouched');
  assert.equal(state.activity, 'walk');
});

test('an activity switched off in Preferences is not offered back', () => {
  const { sb, storage, state } = build({ activity_Run: 'false' });
  storage.setItem(KEY, JSON.stringify({ activity: 'run' }));
  assert.equal(sb.tdAdoptPersistedActivity({}), false);
  assert.equal(state.activity, '', 'nothing selected');
});

test('clearing the memory removes the key', () => {
  const { sb, storage } = build();
  sb.tdPersistActivitySelection('cycle', 'high');
  assert.ok(storage.getItem(KEY));
  sb.tdClearPersistedActivitySelection();
  assert.equal(storage.getItem(KEY), null);
});

test('the wiring persists, adopts, and reset forgets — the seams are real', () => {
  const what = fs.readFileSync(path.join(__dirname, 'what.mjs'), 'utf8');
  const form = fs.readFileSync(path.join(__dirname, 'form.mjs'), 'utf8');
  const activity = fs.readFileSync(path.join(__dirname, 'activity.mjs'), 'utf8');

  assert.ok(/tdPersistActivitySelection\(a, intensity\)/.test(what),
    'a pick is written to the memory');
  assert.ok(/tdPersistActivitySelection\('', ''\)/.test(what),
    'an explicit deselect forgets it');
  assert.ok(/tdAdoptPersistedActivity\(canvasEl\)/.test(what),
    'a fresh mount adopts it');
  assert.ok(/!tdGetState\(\)\.activity/.test(what),
    'and only when the plan has no activity of its own');
  assert.ok(/tdClearPersistedActivitySelection/.test(form),
    'Reset clears the memory');
  assert.equal((activity.match(/TD_ACTIVITY_PERSIST_KEY/g) || []).length >= 2, true,
    'the key has ONE owner in the activity module');

  const storageSrc = fs.readFileSync(path.join(__dirname, '../../trip-dialed-storage.mjs'), 'utf8');
  assert.ok(new RegExp("'" + KEY + "'").test(storageSrc),
    'the key is account-scoped in the storage registry');
  const loginSrc = fs.readFileSync(path.join(__dirname, '../../../src/auth/Login.html'), 'utf8');
  assert.ok(new RegExp("'" + KEY + "'").test(loginSrc),
    'and in the sign-out reset list');
});
