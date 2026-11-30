/**
 * mealLibraryStore.adopt.tests.js — the draft bucket moves into the first trip.
 * ============================================================================
 *
 * The panel lets a user plan before a trip exists: the scenario plan is a real
 * list, with picks, per-day splits, a pantry and a shopping list, all stored
 * under the `draft:current` bucket. The moment they create the trip that work
 * belongs to it.
 *
 * The interesting cases are the refusals. A migration that guesses is worse than
 * one that does nothing, so:
 *   • nothing to move            → no write at all;
 *   • same key both ways         → refused (no self-copy);
 *   • a trip that ALREADY has picks → never merged into or overwritten;
 *   • the source bucket is emptied only after the move succeeds.
 *
 * Run: node src/stores/mealLibraryStore.adopt.tests.js
 */

'use strict';

const assert = require('node:assert');

const memory = {};
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

(async () => {
  const M = await import('./mealLibraryStore.mjs');
  const MOCK = 'draft:current';
  const TRIP = 'id:e2e-first-trip';

  // ── Nothing to move ─────────────────────────────────────────────────────
  assert.strictEqual(M.adoptTrip(MOCK, TRIP), false, 'an empty draft bucket moves nothing');
  assert.strictEqual(M.adoptTrip('', TRIP), false, 'an empty source key is refused');
  assert.strictEqual(M.adoptTrip(MOCK, ''), false, 'an empty target key is refused');
  assert.strictEqual(M.adoptTrip(MOCK, MOCK), false, 'a key cannot adopt itself');

  // ── The simulator bucket is never a party to the move ───────────────────
  // The dashboard's picks belong to a what-if. The panel refuses to hand them
  // over, but the STORE is the one owner: a second caller must not be able to
  // resurrect the leak the separate bucket exists to prevent (user instruction
  // 2026-11-30: simulator data is never carried into a created trip).
  M.setSelectionCount(M.DASHBOARD_TRIP_KEY, 'sim_meal', 2);
  assert.strictEqual(M.adoptTrip(M.DASHBOARD_TRIP_KEY, TRIP), false,
    'a trip never adopts the simulator bucket');
  assert.deepStrictEqual(M.getSelection(TRIP), {}, 'and nothing reaches the trip');
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), { sim_meal: 2 },
    'the sandbox keeps its own pick');
  assert.strictEqual(M.adoptTrip(MOCK, M.DASHBOARD_TRIP_KEY), false,
    'a trip-less bucket is never moved into the simulator either');
  M.clearSelection(M.DASHBOARD_TRIP_KEY);

  // ── A full draft bucket moves ───────────────────────────────────────────
  M.setSelectionCount(MOCK, 'oat', 2);
  M.setSelectionCount(MOCK, 'bar', 1);
  // A 1-day split writes a `days` entry while keeping the total at 2 — the point
  // is that an explicit split travels, not just the totals.
  M.setDayServings(MOCK, 'oat', 0, 2, 1);
  M.setPantryItem(MOCK, 'rolled oats', true);
  M.setPantryItem(MOCK, 'almonds', true);

  assert.strictEqual(M.adoptTrip(MOCK, TRIP), true, 'the draft bucket moves into the trip');
  assert.deepStrictEqual(M.getSelection(TRIP), { oat: 2, bar: 1 }, 'the picks arrive with their servings');
  assert.deepStrictEqual(M.getDayPlan(TRIP, 1), { oat: [2], bar: [1] }, 'and the per-day split comes too');
  assert.deepStrictEqual(M.getPantry(TRIP), { 'rolled oats': true, almonds: true },
    'the shelf comes too — it is the only "have it" state');

  // The source is emptied, so a second mount cannot replay the migration.
  assert.deepStrictEqual(M.getSelection(MOCK), {}, 'the draft bucket is empty afterwards');
  assert.strictEqual(M.adoptTrip(MOCK, TRIP), false, 'a second call is a no-op');

  // ── A trip that already owns picks is never overwritten ─────────────────
  M.setSelectionCount(MOCK, 'dinner', 3);
  M.setSelectionCount(TRIP, 'soup', 1);
  assert.strictEqual(M.adoptTrip(MOCK, TRIP), false, 'a trip with its own picks refuses the migration');
  assert.deepStrictEqual(M.getSelection(TRIP), { oat: 2, bar: 1, soup: 1 }, 'its picks are untouched');
  assert.deepStrictEqual(M.getSelection(MOCK), { dinner: 3 }, 'and the draft bucket keeps its own');

  // ── An unknown pair keeps working after the refusal ─────────────────────
  const OTHER = 'id:second-trip';
  assert.strictEqual(M.adoptTrip(MOCK, OTHER), true, 'a different, empty trip still adopts');
  assert.deepStrictEqual(M.getSelection(OTHER), { dinner: 3 }, 'the picks land on the new trip');

  console.log('mealLibraryStore.adopt: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
