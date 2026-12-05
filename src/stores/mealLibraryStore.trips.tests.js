/**
 * mealLibraryStore.trips.tests.js — `tripsUsingMeal` (the details pane's
 * "Used in N trips" line).
 * ============================================================================
 *
 * The reader exists so the meal details pane can state a meal's trip usage
 * WITHOUT a second index: it projects the same `selection` document every other
 * read and write uses. This test pins the projection itself — a meal that no
 * trip carries must be absent, a meal in two trips must list both, and the
 * counts must be the servings the user set (not booleans).
 *
 * Run: node src/stores/mealLibraryStore.trips.tests.js
 */

'use strict';

const assert = require('node:assert');

// The store reads its document from window.localStorage (guarded so an embed
// without one reads empty). Give it a real in-memory store before importing.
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

  assert.deepStrictEqual(M.tripsUsingMeal('u_1'), [], 'an unused meal lists no trips');

  M.setSelectionCount('trip:a', 'u_1', 2);
  M.setSelectionCount('trip:b', 'u_1', 1);
  M.setSelectionCount('trip:b', 'u_2', 3);

  assert.deepStrictEqual(
    M.tripsUsingMeal('u_1'),
    [{ trip: 'trip:a', count: 2 }, { trip: 'trip:b', count: 1 }],
    'both trips are listed, with their own serving counts',
  );
  assert.deepStrictEqual(M.tripsUsingMeal('u_2'), [{ trip: 'trip:b', count: 3 }], 'per-meal projection');
  assert.deepStrictEqual(M.tripsUsingMeal(''), [], 'an empty id is not a meal');
  assert.deepStrictEqual(M.tripsUsingMeal(null), [], 'null is not a meal');

  // Setting a count to 0 deletes the pick; the projection must follow.
  M.setSelectionCount('trip:a', 'u_1', 0);
  assert.deepStrictEqual(M.tripsUsingMeal('u_1'), [{ trip: 'trip:b', count: 1 }], 'a cleared trip drops out');

  // Deleting the meal prunes every trip's pick (existing contract) — the
  // projection must not outlive it.
  M.addMeal({ slot: 'dinner', kind: 'cold', kcal: 500, grams: 200, en: { name: 'Test meal' } });
  const mine = M.listUserMeals();
  assert.strictEqual(mine.length, 1, 'the meal was added');
  M.setSelectionCount('trip:c', mine[0].id, 1);
  assert.strictEqual(M.tripsUsingMeal(mine[0].id).length, 1, 'the new meal is in one trip');
  M.removeMeal(mine[0].id);
  assert.deepStrictEqual(M.tripsUsingMeal(mine[0].id), [], 'deleting the meal clears its usage');

  // ── Day assignments ────────────────────────────────────────────────────
  // A trip total opens as an EVEN split without anything being written, so a
  // selection made before day plans existed already has a day view.
  M.setSelectionCount('trip:d', 'u_1', 5);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 2],
    'an untouched total splits evenly, earliest day taking the remainder');
  assert.deepStrictEqual(M.getDayPlan('trip:d', 1)['u_1'], [5], 'a one-day trip holds the whole total');
  assert.deepStrictEqual(M.getDayPlan('trip:empty', 3), {}, 'a trip with no picks has no day plan');

  // Assigning a day seeds from that split, changes one entry, and keeps the
  // trip total equal to the sum — one quantity, shown two ways.
  M.setDayServings('trip:d', 'u_1', 1, 4, 2);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 4],
    'the edited day keeps the other day\u2019s derived servings');
  assert.strictEqual(M.getSelection('trip:d')['u_1'], 7, 'the trip total is the sum of the days');

  // Editing the TOTAL with an assigned plan adjusts the last day rather than
  // re-splitting (which would silently undo the user\u2019s arrangement).
  M.setSelectionCount('trip:d', 'u_1', 9);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 6], 'a bigger total lands on the last day');
  M.setSelectionCount('trip:d', 'u_1', 4);
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2)['u_1'], [3, 1],
    'a smaller total is taken off the last day first (got ' +
    JSON.stringify(M.getDayPlan('trip:d', 2)['u_1']) + ')');
  assert.strictEqual(M.getSelection('trip:d')['u_1'], 4, 'the total still matches the days');

  // A trip that grows keeps the days the user set and folds the rest in.
  M.setDayServings('trip:d', 'u_1', 0, 1, 2);
  M.setDayServings('trip:d', 'u_1', 1, 3, 2);
  const grown = M.getDayPlan('trip:d', 4)['u_1'];
  assert.deepStrictEqual(grown, [1, 3, 0, 0], 'a longer trip pads the plan with empty days');
  assert.strictEqual(grown.reduce((a, b) => a + b, 0), M.getSelection('trip:d')['u_1'],
    'padding never invents servings');

  // Zeroing every day clears the pick entirely — no empty plan lingers.
  M.setDayServings('trip:d', 'u_1', 0, 0, 2);
  M.setDayServings('trip:d', 'u_1', 1, 0, 2);
  assert.strictEqual(M.getSelection('trip:d')['u_1'], undefined, 'the pick is gone at zero');
  assert.deepStrictEqual(M.getDayPlan('trip:d', 2), {}, 'and so is its day plan');

  // Clearing the trip drops the days too (they are the same fact).
  M.setSelectionCount('trip:e', 'u_2', 2);
  M.setDayServings('trip:e', 'u_2', 0, 2, 2);
  M.clearSelection('trip:e');
  assert.deepStrictEqual(M.getDayPlan('trip:e', 2), {}, 'clearing the trip clears the day plan');

  // ── Which bucket a SURFACE reads (`surfaceTripKey`) ──────────────────────
  // ONE rule for the panel, the compact card and its full widget. The failure
  // it prevents: a draft the user has typed into but never created has no
  // dates yet, so `mealTripKey` answers with a fingerprint that changes as
  // they type — the picks made a second ago would vanish from the card while
  // the panel (which uses the shared bucket) still listed them.
  const typed = { origin: 'Sierra', destination: 'Whitney', startDate: '' };
  assert.strictEqual(M.hasSurfaceTrip(typed), false, 'an undated draft is not a trip');
  assert.strictEqual(M.surfaceTripKey(typed), 'draft:current',
    'an undated draft reads the ONE shared trip-less bucket, not a fingerprint');

  const dated = { origin: 'Sierra', destination: 'Whitney', startDate: '2026-08-01' };
  assert.strictEqual(M.hasSurfaceTrip(dated), true, 'a date is what the planner needs');
  assert.strictEqual(M.surfaceTripKey(dated), M.mealTripKey(dated),
    'a dated trip uses the same identity every meal write already used');
  assert.strictEqual(M.surfaceTripKey(dated), 'fp:Sierra|Whitney|2026-08-01', 'the fingerprint is unchanged');
  assert.strictEqual(M.surfaceTripKey({ tripId: '42', startDate: '2026-08-01' }), 'id:42',
    'a created trip rides its real id');

  // The CREATED marker is the other half of the question: a prefilled or merely
  // viewed form carries dates without being the user's trip.
  globalThis.window.tdDraftIsCreated = () => false;
  assert.strictEqual(M.hasSurfaceTrip(dated), false, 'the created marker vetoes a dated draft');
  assert.strictEqual(M.surfaceTripKey(dated), 'draft:current', 'and the bucket follows it');
  globalThis.window.tdDraftIsCreated = () => true;
  assert.strictEqual(M.surfaceTripKey(dated), 'fp:Sierra|Whitney|2026-08-01', 'a created trip keeps its bucket');
  globalThis.window.tdDraftIsCreated = () => { throw new Error('seam failed'); };
  assert.strictEqual(M.hasSurfaceTrip(dated), true, 'a throwing seam degrades to the date test');
  delete globalThis.window.tdDraftIsCreated;
  assert.strictEqual(M.surfaceTripKey(null), 'draft:current', 'no draft at all is the trip-less bucket');

  // ── The DASHBOARD is the simulator, and a simulator is not a trip ────────
  // The dashboard used to share the trip-less bucket with the panel, and the
  // first created trip ADOPTS that bucket — so a meal picked in the sandbox
  // turned up in the user's real trip (user report: "if adding meals in the
  // dashboard mode, I see them in the active trip mode as well"). The bucket
  // rule answers for the surface, so no caller has to remember the difference.
  globalThis.window.globalShellMode = { currentMode: 'dashboard' };
  assert.strictEqual(M.isDashboardSurface(), true, 'the dashboard states its mode');
  assert.strictEqual(M.surfaceTripKey(dated), M.DASHBOARD_TRIP_KEY,
    'the dashboard reads the SIMULATOR bucket even while a created trip exists');
  assert.strictEqual(M.surfaceTripKey(null), M.DASHBOARD_TRIP_KEY,
    'and with no draft at all — the sandbox is one bucket');

  // THE SIMULATOR STARTS EMPTY (user instruction 2026-11-30: "if dashboard
  // simulator start this empty. always! never remember the live simulator
  // meals"): the first read that knows it is the dashboard drops the bucket a
  // previous page load left behind. This read is what sets that once-per-load
  // flag, so everything below is a pick made in THIS session and survives.
  assert.deepStrictEqual(M.getSelection(M.DASHBOARD_TRIP_KEY), {},
    'the simulator opens with no meals from a previous session');

  M.setSelectionCount(M.DASHBOARD_TRIP_KEY, 'u_9', 2);
  assert.strictEqual(M.adoptTrip('draft:current', 'id:42'), false,
    'a created trip adopts the PRE-TRIP bucket, which the sandbox no longer fills');
  assert.deepStrictEqual(Object.keys(M.getSelection(M.DASHBOARD_TRIP_KEY)), ['u_9'],
    'the sandbox pick is still the sandbox\u2019s');
  assert.deepStrictEqual(M.getSelection('id:42'), {}, 'and the new trip owns nothing');

  // …and the trip's own picks never leak back into the sandbox.
  M.setSelectionCount('id:42', 'u_10', 1);
  assert.deepStrictEqual(Object.keys(M.getSelection(M.DASHBOARD_TRIP_KEY)), ['u_9'],
    'the simulator does not read a trip\u2019s picks');

  globalThis.window.globalShellMode = { currentMode: 'deployed' };
  assert.strictEqual(M.isDashboardSurface(), false, 'the Active Trip is not the simulator');
  assert.strictEqual(M.surfaceTripKey(dated), 'fp:Sierra|Whitney|2026-08-01',
    'and reads the trip\u2019s own bucket again');
  globalThis.window.globalShellMode = { currentMode: 'designing' };
  assert.strictEqual(M.surfaceTripKey(dated), 'fp:Sierra|Whitney|2026-08-01',
    'designing is a real surface too — the designer is not the sandbox');
  delete globalThis.window.globalShellMode;
  assert.strictEqual(M.surfaceTripKey(dated), 'fp:Sierra|Whitney|2026-08-01',
    'no stated mode keeps the trip semantics (a panel outside the shell)');

  // ── Editing a trip's START TIME keeps its picks ────────────────────────
  // User report 2026-12-03: "if we change the time of start (we edit a trip)
  // the meals disappear!". The identity of a trip with no id is its place and
  // its start, so the edit renamed the trip; `carryTripIdentity` is the write
  // that hands the picks over to the new name.
  const beforeEdit = { origin: 'Sierra', destination: 'Whitney', startDate: '2026-08-01T06:00' };
  const afterEdit = { origin: 'Sierra', destination: 'Whitney', startDate: '2026-08-01T09:30' };
  const fromKey = M.mealTripKey(beforeEdit);
  const toKey = M.mealTripKey(afterEdit);
  assert.notStrictEqual(fromKey, toKey, 'precondition: the start time is part of a trip\u2019s identity');
  M.setSelectionCount(fromKey, 'u_11', 2);
  assert.strictEqual(M.carryTripIdentity(beforeEdit, afterEdit), true,
    'the edit carries the trip\u2019s picks');
  assert.deepStrictEqual(M.getSelection(toKey), { u_11: 2 },
    'they are filed under the trip\u2019s new identity (got '
      + JSON.stringify(M.getSelection(toKey)) + ')');
  assert.deepStrictEqual(M.getSelection(fromKey), {}, 'and not left under the old one');
  assert.strictEqual(M.carryTripIdentity(beforeEdit, afterEdit), false,
    'a second carry has nothing to move');

  // A DIFFERENT PLACE is a different trip: its predecessor's picks stay its own.
  M.setSelectionCount(fromKey, 'u_12', 1);
  assert.strictEqual(M.carryTripIdentity(beforeEdit, {
    origin: 'Sierra', destination: 'Whitney Portal', startDate: '2026-08-01T06:00',
  }), false, 'another destination is another trip');
  assert.deepStrictEqual(M.getSelection(fromKey), { u_12: 1 }, 'and its picks stay put');

  // An empty bucket carries nothing (the move never invents a list).
  assert.strictEqual(M.carryTripIdentity(
    { origin: 'Sierra', destination: 'Whitney', startDate: '2026-08-03T06:00' },
    { origin: 'Sierra', destination: 'Whitney', startDate: '2026-08-04T06:00' },
  ), false, 'a bucket with no picks moves nothing');

  // ── A NEW TRIP IS NOT THE TRIP BEFORE IT ────────────────────────────────
  // The bucket used to be `fp:origin|destination|startDate` for every trip the
  // designer created without a `tripId`, so two trips started from the same
  // place on the same day shared one meal list (user report 2026-12-05: a
  // brand-new trip opened with another trip's meals). CREATE TRIP now mints a
  // `tripId`, and `mealTripKey` prefers it.
  const tripA = { created: true, tripId: 'a1b2', origin: '38.98,-3.93', destination: '', startDate: '2026-12-05T18:16' };
  const tripB = { created: true, tripId: 'c3d4', origin: '38.98,-3.93', destination: '', startDate: '2026-12-05T18:16' };
  assert.strictEqual(M.mealTripKey(tripA), 'id:a1b2', 'a trip with an id files under that id');
  assert.notStrictEqual(M.mealTripKey(tripA), M.mealTripKey(tripB),
    'two trips from the same place on the same day are two buckets');
  M.setSelectionCount(M.mealTripKey(tripA), 'u_20', 2);
  assert.deepStrictEqual(M.getSelection(M.mealTripKey(tripB)), {},
    'the next trip does not open with the last one\u2019s meals');
  assert.deepStrictEqual(M.getSelection(M.mealTripKey(tripA)), { u_20: 2 },
    'and the trip that chose them keeps them');

  // A trip created before ids existed keeps its own bucket (no migration, no
  // rename): its picks are still where the reader looks for them.
  const legacy = { created: true, origin: 'Ridge', destination: 'Whitney', startDate: '2026-08-01T06:00' };
  assert.strictEqual(M.mealTripKey(legacy), 'fp:Ridge|Whitney|2026-08-01T06:00',
    'a draft with no id keeps the fingerprint bucket it always had');

  // ── A LEGACY TRIP ADOPTS ITS ID ON ITS NEXT EDIT ─────────────────────────
  // Trips created before ids existed file their picks under
  // `fp:origin|destination|startDate`. The first edit after the migration mints
  // the id, and the picks must move WITH the trip — otherwise every legacy trip
  // keeps the shared fingerprint bucket the ids were added to end.
  const legacyDraft = { created: true, origin: 'Ridge', destination: 'Whitney', startDate: '2026-08-01T06:00' };
  const legacyKey = M.mealTripKey(legacyDraft);
  M.setSelectionCount(legacyKey, 'u_30', 2);
  const withId = Object.assign({}, legacyDraft, { tripId: 'migrated-1' });
  assert.strictEqual(M.carryTripIdentity(legacyDraft, withId), true,
    'editing a legacy trip hands its picks to the new id');
  assert.deepStrictEqual(M.getSelection('id:migrated-1'), { u_30: 2 },
    'the picks are under the trip\u2019s id now');
  assert.deepStrictEqual(M.getSelection(legacyKey), {},
    'and the fingerprint bucket is gone (a move, not a copy)');
  assert.strictEqual(M.carryTripIdentity(withId, withId), false, 'a no-op edit moves nothing');

  // The place rule still holds for two trips that both have ids: a different
  // place is a different trip.
  M.setSelectionCount('id:migrated-1', 'u_31', 1);
  assert.strictEqual(M.carryTripIdentity(
    { created: true, tripId: 'migrated-1', origin: 'Ridge', destination: 'Whitney' },
    { created: true, tripId: 'someone-else', origin: 'Sierra', destination: 'Portal' },
  ), false, 'two ids are two trips, whatever the place says');
  assert.deepStrictEqual(M.getSelection('id:migrated-1'), { u_30: 2, u_31: 1 },
    'and the original trip keeps its picks');

  // ── ORPHANED FINGERPRINT BUCKETS ARE CLEANED ────────────────────────────
  // A fingerprint bucket that no trip can address any more is a leftover of a
  // trip that will never be edited (so never migrated). The create prunes them,
  // keeping the current trip's own bucket and every `id:` one.
  M.setSelectionCount('fp:Elsewhere|Nowhere|2026-01-01T06:00', 'u_40', 1);
  M.setSelectionCount('fp:Ridge|Whitney|2026-08-01T06:00', 'u_41', 1);  // this trip's place
  M.setSelectionCount('fp:Spare|Spot|2026-02-02T06:00', 'u_42', 1);      // another orphan
  M.setSelectionCount('sim:current', 'u_43', 1);
  const createdTrip = { created: true, tripId: 'prune-1', origin: 'Ridge', destination: 'Whitney', startDate: '2026-08-01T06:00' };
  assert.ok(M.pruneLegacyBuckets(createdTrip) >= 2, 'the orphaned fingerprints are removed');
  assert.deepStrictEqual(M.getSelection('fp:Elsewhere|Nowhere|2026-01-01T06:00'), {}, 'another place\u2019s bucket is gone');
  assert.deepStrictEqual(M.getSelection('fp:Spare|Spot|2026-02-02T06:00'), {}, 'and so is the other orphan\u2019s');
  assert.deepStrictEqual(M.getSelection('fp:Ridge|Whitney|2026-08-01T06:00'), { u_41: 1 },
    'the current place\u2019s bucket survives while this trip has no picks of its own');
  assert.strictEqual(M.getSelection('sim:current').u_43, 1, 'the simulator\u2019s bucket is never touched');
  assert.deepStrictEqual(M.getSelection('id:prune-1'), {}, 'and nothing was invented');

  // Once this trip HAS its own picks, its fingerprint is a leftover too.
  M.setSelectionCount('id:prune-1', 'u_44', 2);
  assert.ok(M.pruneLegacyBuckets(createdTrip) >= 1, 'the migrated trip\u2019s old fingerprint is cleaned');
  assert.deepStrictEqual(M.getSelection('fp:Ridge|Whitney|2026-08-01T06:00'), {}, 'gone');
  assert.deepStrictEqual(M.getSelection('id:prune-1'), { u_44: 2 }, 'and the trip keeps its own work');

  // A scratch draft has no identity to judge another bucket against.
  M.setSelectionCount('fp:Other|Place|2026-03-03T06:00', 'u_45', 1);
  assert.strictEqual(M.pruneLegacyBuckets({ origin: 'Ridge' }), 0, 'an un-created draft prunes nothing');
  assert.deepStrictEqual(M.getSelection('fp:Other|Place|2026-03-03T06:00'), { u_45: 1 }, 'and nothing was deleted');

  console.log('mealLibraryStore.trips: all assertions passed');
})().catch((err) => {
  console.error('mealLibraryStore.trips: FAILED —', err && err.message);
  process.exit(1);
});
