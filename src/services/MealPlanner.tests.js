/**
 * MealPlanner.tests.js — the activity ranking's own contracts.
 * ============================================================================
 *
 * The shelf is ranked, never filtered (see the module header): a hot dinner on
 * a run is still listed, lower. These assertions pin the one POSITIVE signal
 * the planner has — a meal tagged for the trip's activity leads its fit band —
 * without turning a tag into a hidden filter.
 *
 * Run: node src/services/MealPlanner.tests.js
 */

'use strict';

const assert = require('node:assert');

(async () => {
  const { BUNDLED_MEALS } = await import('./MealCatalog.mjs');
  const { rankIdeas, deriveMealPlan, slotSharesFor } = await import('./MealPlanner.mjs');

  const ids = (list) => list.map((r) => r.meal.id);
  const tagsOf = (list, i) => (list[i] && list[i].meal && list[i].meal.tags) || [];

  // A RUN: the trail shelf leads with a run-tagged snack.
  const runTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'run', hotAvailable: false, limit: 4 });
  assert.ok(runTrail.length > 0, 'the trail slot has ideas');
  assert.ok(tagsOf(runTrail, 0).indexOf('run') !== -1,
    'running leads with a run-tagged snack (got ' + runTrail[0].meal.id + ': ' + tagsOf(runTrail, 0).join(',') + ')');

  // A RIDE: the same trail shelf leads with a bike-tagged snack.
  const rideTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'cycling', hotAvailable: false, limit: 4 });
  assert.ok(tagsOf(rideTrail, 0).indexOf('bike') !== -1,
    'a ride leads with a bike-tagged snack (got ' + rideTrail[0].meal.id + ')');

  // A RUN carries no stove: a cook meal can never lead the slot, however well
  // its kcal fits (user report 2026-11-19: "you are still recommending me miso
  // soup for a run").
  const runBreakfast = rankIdeas({ key: 'breakfast', kcalTarget: 610 }, BUNDLED_MEALS,
    { activity: 'run', hotAvailable: false, limit: 6 });
  assert.ok(runBreakfast[0].meal.kind !== 'hot',
    'a run breakfast leads with something that needs no stove (got ' + runBreakfast[0].meal.id + ')');

  // A RIDE carries a stove but stops once: breakfast is eaten in the saddle.
  const bikeBreakfast = rankIdeas({ key: 'breakfast', kcalTarget: 610 }, BUNDLED_MEALS,
    { activity: 'bike', hotAvailable: true, limit: 6 });
  assert.ok(bikeBreakfast[0].meal.kind !== 'hot',
    'a ride breakfast also leads with no-cook food, even with a stove available (got ' + bikeBreakfast[0].meal.id + ')');

  // A RIDE may stop for one hot meal: the tagged cup is offered and near the top.
  const rideDinner = rankIdeas({ key: 'dinner', kcalTarget: 520 }, BUNDLED_MEALS,
    { activity: 'bike', hotAvailable: true, limit: 4 });
  assert.ok(ids(rideDinner).indexOf('d_couscous_cup_hot') !== -1,
    'a bike dinner offers the tagged couscous cup (got ' + ids(rideDinner).join(', ') + ')');

  // A RUN is not handed only snacks: the hot dinner is listed, just never as
  // the answer (a run carries no stove).
  const runDinner = rankIdeas({ key: 'dinner', kcalTarget: 520 }, BUNDLED_MEALS,
    { activity: 'run', hotAvailable: true, limit: BUNDLED_MEALS.length });
  assert.ok(runDinner.some((r) => r.meal.kind === 'hot'),
    'a hot dinner is still listed on a run (got ' + ids(runDinner).join(', ') + ')');
  assert.ok(runDinner[0].meal.kind !== 'hot',
    'but it never leads a run dinner (got ' + runDinner[0].meal.id + ')');

  // Unknown activity: the activity bonus changes nothing.
  const hikeTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'hike', hotAvailable: false, limit: 4 });
  assert.strictEqual(hikeTrail.length, runTrail.length, 'hiking sees the same shelf');

  // ACTIVITY SHARES (user request 2026-11-19: "for running you don't want
  // anything heavy or to cook … for cycling more or less the same, perhaps you
  // could have a big break"): the DAY's split follows the trip. A run eats on
  // the move; a ride keeps one real stop; a hike is unchanged.
  const targetsOf = (plan) => {
    const out = {};
    for (const slot of plan.slots) out[slot.key] = slot.kcalTarget;
    return out;
  };
  const runPlan = deriveMealPlan({ totalCalories: 3000, tripDays: 1, activity: 'run', library: BUNDLED_MEALS });
  const runTargets = targetsOf(runPlan);
  assert.strictEqual(runPlan.activityShare, 'run', 'a run states the split it used');
  assert.ok(runTargets.trail > runTargets.breakfast && runTargets.trail > runTargets.dinner,
    'a run puts most of the day on the move (got ' + JSON.stringify(runTargets) + ')');

  const bikePlan = deriveMealPlan({ totalCalories: 3000, tripDays: 1, activity: 'cycling', library: BUNDLED_MEALS });
  const bikeTargets = targetsOf(bikePlan);
  assert.strictEqual(bikePlan.activityShare, 'bike', 'a ride states the split it used');
  assert.ok(bikeTargets.trail > bikeTargets.breakfast,
    'a ride also eats most on the move (got ' + JSON.stringify(bikeTargets) + ')');
  assert.ok(bikeTargets.dinner > runTargets.dinner,
    'but a ride keeps a bigger stop than a run (got ' + bikeTargets.dinner + ' vs ' + runTargets.dinner + ')');

  const hikePlan = deriveMealPlan({ totalCalories: 3000, tripDays: 1, activity: 'hike', library: BUNDLED_MEALS });
  const hikeTargets = targetsOf(hikePlan);
  assert.strictEqual(hikePlan.activityShare, 'default', 'a hike keeps the default split');
  assert.strictEqual(hikeTargets.breakfast, 900, '30 % breakfast on a hike');
  assert.strictEqual(hikeTargets.trail, 750, '25 % trail on a hike');
  assert.strictEqual(hikeTargets.dinner, 1350, '45 % dinner on a hike');

  // The split NEVER changes the trip's total — only where it is spent.
  const sumOfTargets = (t) => t.breakfast + t.trail + t.dinner;
  assert.ok(Math.abs(sumOfTargets(runTargets) - 3000) <= 1,
    'a run still spends the trip\u2019s own kcal (got ' + sumOfTargets(runTargets) + ')');
  assert.ok(Math.abs(sumOfTargets(bikeTargets) - 3000) <= 1,
    'and so does a ride (got ' + sumOfTargets(bikeTargets) + ')');

  // No activity, an unknown one, or a partial label: the hiking split stands.
  assert.strictEqual(slotSharesFor('').key, 'default', 'no activity is the default split');
  assert.strictEqual(slotSharesFor('swimming').key, 'default', 'an unlisted activity is the default split');
  assert.strictEqual(slotSharesFor('trail running').key, 'run', 'a labelled variant still resolves to its activity');

  console.log('✓ MealPlanner: activity tags lead the ranking and the day\u2019s split follows the trip');
})().catch((err) => {
  console.error('✗ MealPlanner: ' + (err && err.message));
  process.exit(1);
});
