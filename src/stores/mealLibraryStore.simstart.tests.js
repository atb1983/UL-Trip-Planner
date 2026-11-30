/**
 * mealLibraryStore.simstart.tests.js — the simulator starts empty
 * ============================================================================
 *
 * User instruction 2026-11-30: "if dashboard simulator start this empty.
 * always! never remember the live simulator meals".
 *
 * `DASHBOARD_TRIP_KEY` (`sim:current`) is a sandbox with the lifecycle of one
 * visit. Keeping its picks in `td_meal_library` made the dashboard open on the
 * previous session's meal list. The store therefore drops the bucket the first
 * time it is read while the surface states the dashboard — once per page load,
 * because re-reads during the same session must keep whatever the user picks (a
 * repaint must never eat a pick).
 *
 * The document is seeded BEFORE the store is imported, which is what makes this
 * a test of "a previous page load" rather than of a setter.
 *
 * Run: node src/stores/mealLibraryStore.simstart.tests.js
 */

'use strict';

const assert = require('node:assert');

const memory = {};
memory['td_meal_library'] = JSON.stringify({
  version: 1,
  meals: [],
  favorites: {},
  dismissed: {},
  selection: {
    'sim:current': { u_1: 2 },
    'draft:current': { u_2: 1 },
  },
  pantry: {
    'sim:current': { oats: true },
    'draft:current': { rice: true },
  },
  extras: {
    'sim:current': { batteries: { label: 'Batteries', meal: '' } },
  },
  days: {
    'sim:current': { u_1: [2] },
  },
});

globalThis.window = {
  globalShellMode: { currentMode: 'dashboard' },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

(async () => {
  const M = await import('./mealLibraryStore.mjs');

  // The first read on the dashboard is "the simulator starts": the previous
  // session's meals, shelf and added lines are gone.
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), {},
    'a previous session\u2019s simulator meals are not remembered');
  assert.deepStrictEqual(M.getPantry(M.DASHBOARD_TRIP_KEY), {},
    'nor its shelf');
  assert.deepStrictEqual(M.getExtras(M.DASHBOARD_TRIP_KEY), {},
    'nor the lines it added by hand');
  assert.deepStrictEqual(M.getDayPlan(M.DASHBOARD_TRIP_KEY, 1), {},
    'nor its day split');

  // …and the bucket is gone from the DOCUMENT, not merely hidden from a reader.
  const written = JSON.parse(memory['td_meal_library']);
  assert.deepStrictEqual(Object.keys(written.selection), ['draft:current'],
    'the simulator bucket is dropped from the stored document');
  assert.deepStrictEqual(Object.keys(written.pantry), ['draft:current'],
    'the shelf goes with it');

  // The other buckets are untouched: this is the simulator's own reset, not a
  // library wipe.
  assert.deepStrictEqual(M.getSelection('draft:current'), { u_2: 1 },
    'the pre-trip bucket a created trip adopts survives');
  assert.deepStrictEqual(M.getPantry('draft:current'), { rice: true },
    'and so does its shelf');

  // A pick made in THIS session is kept — in MEMORY (user instruction
  // 2026-11-30: "do not store anywhere any of those elements if dashboard live
  // simulator"). A repaint (a fresh read) must not eat what the user just chose,
  // and the document must never learn about it.
  M.setSelectionCount(M.DASHBOARD_TRIP_KEY, 'u_3', 1);
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), { u_3: 1 },
    'a pick made during the session survives every later read');
  assert.deepStrictEqual(Object.keys(JSON.parse(memory['td_meal_library']).selection), ['draft:current'],
    'and the simulator\u2019s pick is NEVER written to the document');
  M.setPantryItem(M.DASHBOARD_TRIP_KEY, 'oats', true);
  assert.deepStrictEqual(M.getPantry(M.DASHBOARD_TRIP_KEY), { oats: true },
    'the sandbox shelf is readable while the page is open');
  assert.deepStrictEqual(Object.keys(JSON.parse(memory['td_meal_library']).pantry), ['draft:current'],
    'and it is never stored either');

  // A reset empties the memory too, so the next read is genuinely empty.
  M.clearTrip(M.DASHBOARD_TRIP_KEY);
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), {},
    'Reset empties the sandbox the user was dialling');
  assert.deepStrictEqual(M.getSelection('draft:current'), { u_2: 1 },
    'without touching the pre-trip bucket');

  // The rule is not the surface: a write from anywhere still keeps the sandbox
  // bucket in memory and out of the document, so the Active Trip's own save can
  // never turn a sandbox pick into stored data.
  globalThis.window.globalShellMode = { currentMode: 'deployed' };
  M.setSelectionCount(M.DASHBOARD_TRIP_KEY, 'u_4', 3);
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), { u_4: 3 },
    'the Active Trip reads the same store without purging it');
  assert.deepStrictEqual(Object.keys(JSON.parse(memory['td_meal_library']).selection), ['draft:current'],
    'and that write did not put the simulator bucket in the document');

  console.log('mealLibraryStore.simstart: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.simstart: FAILED —', err && err.message);
  process.exit(1);
});
