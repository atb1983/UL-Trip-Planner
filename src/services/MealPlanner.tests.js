/**
 * MealPlanner.tests.js — the activity ranking's own contracts.
 * ============================================================================
 *
 * The shelf is ranked, never filtered (see the module header): a hot dinner on
 * a run is still listed, lower. These assertions pin the DECLARATIVE model —
 * a meal states `bestFor` (activities), its kind states whether it needs a
 * stove, its `temps` state the weather — and the planner derives suitability
 * from those fields instead of special-casing a recipe.
 *
 * Run: node src/services/MealPlanner.tests.js
 */

'use strict';

const assert = require('node:assert');

(async () => {
  const { BUNDLED_MEALS } = await import('./MealCatalog.mjs');
  const { rankIdeas, deriveMealPlan, dailyTargets, slotSharesFor, activityKind, suitabilityFor,
    mealWaterMl, cookWaterForSelection, pickedFoodKg } = await import('./MealPlanner.mjs');

  // THE PEOPLE'S CALORIES ARE THE TARGET. `totalCalories` is the human + pet
  // aggregate on every scenario the engine answers, so a menu planned against it
  // fed a dog trip its kibble a second time as meals: a 2-day walk with one dog
  // planned 6,113 kcal a day for a walker who needs 4,075, and the picks read
  // 155% of the day (user report 2026-12-07).
  assert.strictEqual(
    dailyTargets({ totalCalories: 12225, humanCalories: 8150, tripDays: 2 }).kcalPerDay, 4075,
    'a menu covers the people on the trip, not the animals');
  assert.strictEqual(dailyTargets({ totalCalories: 4700, tripDays: 1 }).kcalPerDay, 4700,
    'and a caller that states only the aggregate is unchanged');

  const ids = (list) => list.map((r) => r.meal.id);
  const bestForOf = (list, i) => (list[i] && list[i].meal && list[i].meal.bestFor) || [];

  // THE DECLARATIVE SEAM (user request 2026-11-19: "don't make ad hoc miso soup
  // logic … have some tag or special param that allows the autofill to filter
  // better meals depending on the activity and condition"). A free-text label
  // normalises to one kind; suitability is then read from the meal's own fields.
  assert.strictEqual(activityKind('Trail running'), 'run', 'a label normalises to its kind');
  assert.strictEqual(activityKind('gravel ride'), 'bike');
  assert.strictEqual(activityKind('swimming'), '', 'an unlisted activity has no kind');

  const miso = BUNDLED_MEALS.filter((m) => m.id === 'b_noodle_hot')[0];
  // …and a RUN does not cook at all on a day trip (user report 2026-12-03), so
  // the stove it could carry is beside the point: 'prep' joins 'activity'.
  assert.deepStrictEqual(suitabilityFor(miso, { activity: 'run', hotAvailable: true }),
    { ok: false, reasons: ['activity', 'prep'] },
    'a hot sit-down soup does not claim a run — no per-recipe rule, it is the meal\u2019s bestFor');
  assert.deepStrictEqual(suitabilityFor(miso, { activity: 'hike', hotAvailable: false }),
    { ok: false, reasons: ['stove'] },
    'and without a stove it cannot be made, whatever the activity');
  const chia = BUNDLED_MEALS.filter((m) => m.id === 'b_chia_cold')[0];
  assert.deepStrictEqual(suitabilityFor(chia, { activity: 'hike', hotAvailable: true, tempKey: 'gt18' }).reasons,
    ['temp'], 'a cold-weather breakfast is not offered for a hot day');
  assert.deepStrictEqual(suitabilityFor(miso, { activity: 'hike', hotAvailable: true }).reasons,
    [], 'the same soup on a hike, with a stove, is suitable');

  // A RUN: the trail shelf leads with a snack that states `run`.
  const runTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'run', hotAvailable: false, limit: 4 });
  assert.ok(runTrail.length > 0, 'the trail slot has ideas');
  assert.strictEqual(runTrail[0].suitable, true, 'and the first is suitable');
  assert.ok(bestForOf(runTrail, 0).indexOf('run') !== -1,
    'running leads with a snack that states run (got ' + runTrail[0].meal.id + ': ' + bestForOf(runTrail, 0).join(',') + ')');

  // A RIDE: the same trail shelf leads with a bike-stated snack.
  const rideTrail = rankIdeas({ key: 'trail', kcalTarget: 260 }, BUNDLED_MEALS,
    { activity: 'cycling', hotAvailable: false, limit: 4 });
  assert.ok(bestForOf(rideTrail, 0).indexOf('bike') !== -1,
    'a ride leads with a snack that states bike (got ' + rideTrail[0].meal.id + ')');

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

  // ── PREP IS A CONSTRAINT, NOT A TASTE (user report 2026-12-03) ────────────
  // "in running or cycling I don't want a baked potato … you won't cook that
  // much unless it is not a short trip". `kind` could only say whether a meal
  // needs a stove; potatoes boiled at home and a cold-soak bowl read as "no
  // cook" and were offered as if they were gels.
  const potatoes = BUNDLED_MEALS.filter((m) => m.id === 't_potatoes_nocook')[0];
  const muesli = BUNDLED_MEALS.filter((m) => m.id === 'b_muesli_cold')[0];
  assert.deepStrictEqual(suitabilityFor(potatoes, { activity: 'run', hotAvailable: false, durationHours: 2.4, tripDays: 1 }).reasons,
    ['prep'], 'boiled potatoes are not a 2h24 run\u2019s food (home prep, short outing)');
  assert.strictEqual(suitabilityFor(potatoes, { activity: 'hike', hotAvailable: true, durationHours: 12, tripDays: 2 }).ok,
    true, 'an overnight hike may still pack them');
  assert.ok(suitabilityFor(muesli, { activity: 'run', hotAvailable: false, durationHours: 2.4, tripDays: 1 }).reasons.indexOf('prep') !== -1,
    'a cold-soak bowl needs ten minutes the outing does not have');
  // ── AN UNKNOWN LENGTH IS NOT A LONG TRIP (user report 2026-12-04) ─────────
  // "I don't think the meals suggested are correct for a running quick trip":
  // the dashboard panel handed the planner NO hours, so every duration rule
  // above went quiet and a run got four servings of boiled-at-home potatoes.
  // A run that states no length still gets no night-before prep.
  assert.ok(suitabilityFor(potatoes, { activity: 'run', hotAvailable: false, tripDays: 1 }).reasons.indexOf('prep') !== -1,
    'a run with no stated hours is not offered home-boiled potatoes');
  assert.ok(suitabilityFor(muesli, { activity: 'riding', hotAvailable: false, tripDays: 1 }).reasons.indexOf('prep') !== -1,
    'and a ride is offered no cold-soak bowl either');
  // The QUICK window is the app's own: <= 6 h, the pack's "Quick trip — Under
  // 6 h" chip and `duration.quickWindowMaxHrs`. 5.5 h is still quick; 7 h is not.
  assert.deepStrictEqual(suitabilityFor(potatoes, { activity: 'run', hotAvailable: false, durationHours: 5.5, tripDays: 1 }).reasons,
    ['prep'], 'a 5h30 running day trip is a quick trip and gets no boiled potatoes');
  assert.strictEqual(suitabilityFor(potatoes, { activity: 'hike', hotAvailable: true, durationHours: 7, tripDays: 1 }).ok,
    true, 'an ordinary 7h hike with a stove is past the quick window');
  const shortRun = deriveMealPlan({
    totalCalories: 2400, tripDays: 1, activity: 'Running', durationHours: 2.4,
    hotAvailable: false, library: BUNDLED_MEALS, chosen: {}
  });
  const shortIds = shortRun.slots.reduce((acc, sl) => acc.concat(ids(sl.ideas)), []);
  assert.strictEqual(shortIds.indexOf('t_potatoes_nocook') === -1 || shortRun.slots[1].ideas.filter((i) => i.meal.id === 't_potatoes_nocook')[0].suitable === false, true,
    'a short run never leads with the potatoes');
  assert.ok(shortRun.slots.every((sl) => sl.ideas.every((i) => !i.suitable || i.servings <= 2)),
    'and no slot asks for more than two portions of one thing (got '
      + shortRun.slots.map((sl) => sl.ideas.filter((i) => i.suitable).map((i) => i.servings).join('/')).join(' , ') + ')');

  // ── THE SWEET SWITCH IS A PICK ────────────────────────────────────────────
  // The panel promised "one sweet option at the top of each meal time"; the
  // ranking never moved one, so the autofill (first idea) never chose it.
  const sweetPlan = deriveMealPlan({
    totalCalories: 2400, tripDays: 1, activity: 'Running', durationHours: 2.4,
    hotAvailable: false, library: BUNDLED_MEALS, chosen: {}, sweet: true
  });
  const trailSlot = sweetPlan.slots.filter((sl) => sl.key === 'trail')[0];
  assert.ok(trailSlot && trailSlot.ideas.length && trailSlot.ideas[0].suitable,
    'the trail slot leads with a suitable idea');
  assert.strictEqual(trailSlot.ideas[0].sweet, true,
    'and a generic suggestion on a calm day leads with a sweet the switch was on (got '
      + (trailSlot.ideas[0] && trailSlot.ideas[0].meal.id) + ')');
  const plainPlan = deriveMealPlan({
    totalCalories: 2400, tripDays: 1, activity: 'Running', durationHours: 2.4,
    hotAvailable: false, library: BUNDLED_MEALS, chosen: {}
  });
  const plainTrail = plainPlan.slots.filter((sl) => sl.key === 'trail')[0];
  assert.ok(plainTrail.ideas[0].sweet !== true || plainTrail.ideas[0].kcalTotal >= trailSlot.ideas[0].kcalTotal,
    'with the switch off the fit order is untouched');

  // ── THE WATER THE MEALS NEED ────────────────────────────────────────────
  // User report 2026-12-07: a hot dinner adds its dry weight but the water it
  // takes to cook was counted nowhere, so the trip's bottles were sized as if
  // every meal were a bar. The KIND supplies the default and an explicit figure
  // (the editor's own) always wins, including an explicit zero.
  assert.strictEqual(mealWaterMl({ kind: 'hot' }), 300, 'a hot meal defaults to 300 ml a serving');
  assert.strictEqual(mealWaterMl({ kind: 'cold' }), 200, 'a cold-soak meal defaults to 200 ml');
  assert.strictEqual(mealWaterMl({ kind: 'nocook' }), 0, 'a no-cook snack needs none');
  assert.strictEqual(mealWaterMl({ kind: 'hot', waterMl: 450 }), 450, 'an explicit amount wins over the kind');
  assert.strictEqual(mealWaterMl({ kind: 'hot', waterMl: 0 }), 0, 'including an explicit zero');
  assert.strictEqual(mealWaterMl({ kind: 'hot', waterMl: null }), 300,
    'a cleared field falls back to the kind rather than pinning the meal at zero');
  assert.strictEqual(
    cookWaterForSelection(
      [{ id: 'a', kind: 'hot' }, { id: 'b', kind: 'cold' }, { id: 'c', kind: 'nocook' }],
      { a: 2, b: 1, c: 5 }),
    0.8, 'two hot servings and one cold-soak serving are 0.8 L');
  assert.strictEqual(pickedFoodKg([{ id: 'heavy', grams: 5000 }, { id: 'oats', grams: 240 }], { heavy: 1, oats: 2 }), 5.48,
    'the picked meals state their real dry weight (5 kg + 2 x 240 g)');
  assert.strictEqual(pickedFoodKg([{ id: 'none', grams: 100 }], {}), 0, 'no picks carry no food');
  const hotMeal = BUNDLED_MEALS.filter((m) => m.kind === 'hot')[0];
  const cookPlan = deriveMealPlan({
    totalCalories: 2000, tripDays: 2, activity: 'Hike', durationHours: 6,
    hotAvailable: true, library: BUNDLED_MEALS, chosen: { [hotMeal.id]: 2 }
  });
  assert.strictEqual(cookPlan.chosen.cookWaterL, 0.6,
    'the plan states the picks\u2019 cook water (2 hot servings = 0.6 L)');
  assert.strictEqual(cookPlan.chosen.cookWaterPerDayL, 0.3,
    'and spreads it over the trip\u2019s days');
  const noPick = deriveMealPlan({
    totalCalories: 2000, tripDays: 2, activity: 'Hike', durationHours: 6,
    hotAvailable: true, library: BUNDLED_MEALS, chosen: {}
  });
  assert.strictEqual(noPick.chosen.cookWaterL, 0, 'no picks carry no cook water');

  console.log('✓ MealPlanner: meal suitability is declarative and the day\u2019s split follows the trip');
})().catch((err) => {
  console.error('✗ MealPlanner: ' + (err && err.message));
  process.exit(1);
});
