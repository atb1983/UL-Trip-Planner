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
  const { rankIdeas } = await import('./MealPlanner.mjs');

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

  // A RIDE may stop for one hot meal: the tagged cup is offered and near the top.
  const rideDinner = rankIdeas({ key: 'dinner', kcalTarget: 520 }, BUNDLED_MEALS,
    { activity: 'bike', hotAvailable: true, limit: 4 });
  assert.ok(ids(rideDinner).indexOf('d_couscous_cup_hot') !== -1,
    'a bike dinner offers the tagged couscous cup (got ' + ids(rideDinner).join(', ') + ')');

  // A RUN is not handed only snacks: the hot dinner is ranked, not removed.
  const runDinner = rankIdeas({ key: 'dinner', kcalTarget: 520 }, BUNDLED_MEALS,
    { activity: 'run', hotAvailable: true, limit: 4 });
  assert.ok(runDinner.some((r) => r.meal.kind === 'hot'),
    'a hot dinner is ranked, not hidden, on a run (got ' + ids(runDinner).join(', ') + ')');

  // Unknown activity: the activity bonus changes nothing.
  const hikeTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'hike', hotAvailable: false, limit: 4 });
  assert.strictEqual(hikeTrail.length, runTrail.length, 'hiking sees the same shelf');

  console.log('✓ MealPlanner: activity tags lead the ranking without hiding anything');
})().catch((err) => {
  console.error('✗ MealPlanner: ' + (err && err.message));
  process.exit(1);
});
