/**
 * MealPlanBrief.mjs — how far the meal plan has got, for surfaces that are not
 * the planner itself.
 * ============================================================================
 *
 * WHY THIS EXISTS
 * ---------------
 * Two surfaces outside the panel state facts about the same meal plan: the
 * compact Hydration & Nutrition card and its full widget. Both used to report
 * only the REQUIREMENT ("3,240 kcal and 1.8 kg of food to cover"), which is the
 * planner's target and says nothing about the user's own work — a trip with a
 * complete meal list and a shopping list read exactly like an empty one.
 *
 * The arithmetic that answers "how much is planned" already exists in the panel:
 * the scenario sizes the day, `MealPlanner.deriveMealPlan` allocates the kcal
 * across meal times, and the difference between `chosen.kcalPerDay` and
 * `kcalPerDay` is the coverage bar. Recomputing any of that here would be a
 * second answer to the same question, so this module CALLS those seams with the
 * panel's own inputs and returns their numbers:
 *
 *   1. the scenario — `HydrationScenario.calculateScenario` over the draft (or
 *      the caller's already-computed result, so a surface showing 2,400 kcal
 *      measures coverage against those same 2,400);
 *   2. the plan — the SAME `deriveMealPlan` call the panel makes;
 *   3. the picks — `MealLibrary.getSelection` under the ONE bucket rule
 *      (`surfaceTripKey`), so the panel and both widgets read one list.
 *
 * Reads only: nothing here is stored and nothing is written. A surface that
 * cannot reach a seam (engine not loaded, partial boot) gets `null` and must
 * say nothing rather than showing 0% as if it were a measurement.
 *
 * The bridges are resolved at CALL time: the shell publishes `MealLibrary` and
 * `MealPlanner` in its module block, after the widgets are imported.
 */

import { calculateScenario, tripDraftScenario } from './HydrationScenario.mjs';

/**
 * The plan's progress in ONE line of words: "3 servings · 50% of the day", or
 * "No meals picked yet".
 *
 * This is the sentence both hydration surfaces say about the meal plan — the
 * compact card's doorway line and the full widget's dashboard badge — and it is
 * extracted here, next to the numbers it states, because two copies of a
 * sentence about a number drift the moment the number's meaning changes (the
 * widget used to restate the kcal and the kg it had already printed above the
 * card). Callers supply their own `t`; there is no second translator here.
 *
 * An EMPTY plan says so plainly rather than reporting "0%", which reads like a
 * measured shortfall instead of a step not taken yet.
 *
 * @param {?{servings: number, coveragePct: number, hasPicks: boolean}} brief
 * @param {function(string, string=): string=} t
 * @returns {string} the sentence, or '' when there is no plan to state
 */
export function mealPlanSummaryText(brief, t) {
  if (!brief) return '';
  var tr = typeof t === 'function' ? t : function (key, fallback) { return fallback; };
  if (!brief.hasPicks) return String(tr('widget.hydration.mealsNone', 'No meals picked yet'));
  // ONE serving is not "1 servings": the count and its noun agree, the same way
  // every row that states a number does. Two keys rather than a suffix rule,
  // because Spanish does not pluralise the same way (`ración` / `raciones`).
  var one = Number(brief.servings) === 1;
  return String(tr(one ? 'widget.hydration.mealsLineOne' : 'widget.hydration.mealsLine',
    one ? '{n} serving · {pct}% of the day' : '{n} servings · {pct}% of the day'))
    .replace('{n}', String(brief.servings))
    .replace('{pct}', String(brief.coveragePct));
}

/**
 * @param {Object} draft — the trip draft (any shape the designer writes)
 * @param {Object=} scenario — the caller's own scenario result; omitted, the
 *   draft is measured through the shared engine
 * @returns {?{tripKey: string, days: number, servings: number,
 *   kcalPerDay: number, chosenKcalPerDay: number, coveragePct: number,
 *   hasPicks: boolean, cooks: boolean}}
 */
export function mealPlanBrief(draft, scenario) {
  var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
  var P = (typeof window !== 'undefined') ? window.MealPlanner : null;
  if (!M || !P) return null;
  if (typeof M.surfaceTripKey !== 'function'
    || typeof M.getSelection !== 'function'
    || typeof M.listLibrary !== 'function') return null;
  if (typeof P.deriveMealPlan !== 'function') return null;

  var d = draft && typeof draft === 'object' ? draft : {};
  var key = '';
  try { key = M.surfaceTripKey(d); } catch (_) { return null; }
  if (!key) return null;

  var scen = scenario && typeof scenario === 'object' ? scenario : null;
  if (!scen) {
    try {
      // The trip's plan, not a fresh derivation of it: a started trip recommends
      // the plan it started with, and a coverage bar measured against a moved
      // draft would disagree with the card that states the litres (user report
      // 2026-11-22). `tripPlanResult` also covers the dashboard simulator.
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      scen = (hsc && typeof hsc.tripPlanResult === 'function')
        ? hsc.tripPlanResult(d)
        : calculateScenario(tripDraftScenario(d));
    } catch (_) { scen = null; }
  }
  // A scenario carrying a warning did not measure anything (`calculateScenario`
  // answers a missing nutrition config with zeros and a warning). Those zeros
  // are not a target, so the planner's own defaults are used instead of a
  // coverage of 0% against nothing.
  // The PEOPLE'S calories: a menu feeds the walkers, and `totalCalories` is the
  // human + pet aggregate on every scenario the engine answers, so measuring a
  // dog trip's menu against it reported a coverage the list could never reach
  // (or, with the fills, one it overshot).
  var calories = (scen && typeof scen.humanCalories === 'number' && scen.humanCalories > 0)
    ? scen.humanCalories
    : ((scen && typeof scen.totalCalories === 'number' && scen.totalCalories > 0)
      ? scen.totalCalories : undefined);

  var lib = [];
  try { lib = M.listLibrary() || []; } catch (_) { return null; }

  var plan = null;
  try {
    plan = P.deriveMealPlan({
      totalCalories: calories,
      humanCalories: scen && scen.humanCalories,
      protein: scen && scen.protein,
      tripDays: (scen && scen.tripDays) || 1,
      library: lib,
      chosen: M.getSelection(key),
      // Coverage is a property of the picks, not of what could be cooked: the
      // stove question belongs to which IDEAS are offered, not to how much of
      // the day the user's own meals already cover.
      hotAvailable: true,
      activity: d.activity || d.sport || d.type,
      durationHours: Number(d.durationHours) || Number(d.hours) || Number(d.totalHours) || (scen && Number(scen.activeHours)),
      limit: Math.max(1, lib.length || 1),
    });
  } catch (_) { return null; }
  if (!plan || !plan.chosen) return null;

  var target = Math.round(Number(plan.kcalPerDay) || 0);
  var chosenKcal = Math.round(Number(plan.chosen.kcalPerDay) || 0);
  var servings = Math.round(Number(plan.chosen.count) || 0);
  var pct = target > 0 ? Math.round((chosenKcal / target) * 100) : 0;

  // Does this trip COOK? A PICKED meal whose kind is `hot` has to be cooked, and
  // that is a fact about the user's own list — an offer the planner ranked is
  // not one. The Gear Pack asks it: Ultralight drops the kitchen (stove, fuel,
  // a pot) because its premise is "nothing is cooked", and a planned hot dinner
  // is the fact that premise cannot survive (user request: "if adding hot meals,
  // we need to recommend a hot stove, fuel etc. regardless of if using
  // ultralight mode would usually recommend cold soak items").
  var picked = {};
  try { picked = M.getSelection(key) || {}; } catch (_) { picked = {}; }
  var cooks = false;
  for (var mi = 0; mi < lib.length; mi++) {
    var entry = lib[mi];
    if (!entry || entry.kind !== 'hot') continue;
    if (Number(picked[entry.id]) > 0) { cooks = true; break; }
  }

  return {
    tripKey: key,
    days: Math.max(1, Number(plan.days) || 1),
    servings: servings,
    kcalPerDay: target,
    chosenKcalPerDay: chosenKcal,
    coveragePct: Math.max(0, pct),
    hasPicks: servings > 0,
    cooks: cooks,
  };
}

/**
 * The plan's picked MEALS as pack rows — one per meal, weighing its servings.
 *
 * The Gear Pack's plan section used to show only the rows the planner's own
 * sync had already written into the checklist, so a pack opened before the
 * panel showed the water and tabs and none of the food (user report
 * 2026-11-24: "meals are missing, only show when I open the meal planner").
 * The PICKS are the plan's, not the panel's: this reads them from the one
 * store (`MealLibrary`, under the same `surfaceTripKey` bucket the panel uses)
 * and states the row the planner's `addMealRow` would have written. Read-only;
 * the pack never writes a row from here.
 *
 * @param {Object} draft — the trip draft
 * @returns {Array<Object>} pack-shaped rows (empty without the seams)
 */
export function mealPlanRows(draft, opts) {
  var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
  var P = (typeof window !== 'undefined') ? window.MealPlanner : null;
  if (!M || typeof M.getSelection !== 'function'
    || typeof M.listLibrary !== 'function' || typeof M.surfaceTripKey !== 'function') return [];
  var d = draft && typeof draft === 'object' ? draft : {};
  var key = '';
  try { key = M.surfaceTripKey(d); } catch (_) { return []; }
  if (!key) return [];
  // A TRIP NEVER QUOTES THE SIMULATOR (user report 2026-11-30: "the gear
  // checklist is pre filled with dashboard hydration and nutrition mock meals
  // and water values … when we create a trip, never should the active trip
  // contain any data related to MOCK dashboard data").
  //
  // `surfaceTripKey` decides "dashboard or trip" from the SHELL's mode, and that
  // mode is written by the mount that paints the trip — so the FIRST paint of a
  // created trip can still be told 'dashboard' and listed the simulator's demo
  // meals in the bag. A caller that knows it is painting a trip asks for the
  // trip's own identity (`opts.trip` → `mealTripKey`, the key the planner files
  // the trip's picks under), and the simulator's bucket is then refused
  // outright: picks filed under `sim:current` belong to a what-if, never to a
  // backpack.
  if (opts && opts.trip === true && typeof M.mealTripKey === 'function') {
    try { key = M.mealTripKey(d) || key; } catch (_) { /* keep the surface's answer */ }
  }
  var simKey = (typeof M.DASHBOARD_TRIP_KEY === 'string') ? M.DASHBOARD_TRIP_KEY : '';
  // THE SIMULATOR IS REFUSED AS A PACKING LIST AND MIRRORED AS A SURFACE.
  //
  // A trip's pack must never read `sim:current` (user report 2026-11-30), and a
  // `trip` caller overrides the key so that holds even on the first paint of a
  // created trip, when the shell's mode still says 'dashboard'. But a caller may
  // BE the simulator's own surface: the Hydration & Nutrition card lists the
  // scenario's picks there, so a checklist that refused them stated a plan of
  // two rows (water + tabs) beside a card of three — water, tabs and the meal
  // (user report 2026-12-01: "is not matching . we need 1 source of truth").
  //
  // `opts.sandbox` is that caller saying which surface it is painting. The rows
  // it yields carry `_sandboxRow`, and the checklist draws them WITHOUT a tick:
  // the band mirrors the scenario, and a simulation never becomes a packed row
  // (AGENTS.md §8 — the dashboard is the simulator, its plan is not a checklist).
  var isSim = !!(simKey && key === simKey);
  if (isSim && !(opts && opts.sandbox === true)) return [];
  var picked = {};
  try { picked = M.getSelection(key) || {}; } catch (_) { return []; }
  // AN EMPTY BUCKET IS NOT AN EMPTY PLAN (report 2026-12-05: the pack's band
  // listed the trip's four hydration rows and none of its seven meals). The
  // caller's surface key can still answer the simulator or the trip-less bucket
  // — the shell's mode lags a created trip's first paint — while the planner
  // filed those picks under the trip's own identity. When the bucket that was
  // asked holds no picks and the draft IS a created trip, ask the trip's own
  // bucket before concluding there is nothing in the bag. Still ONE bucket
  // answers; the simulator is never read to fill a trip's gap.
  var _hasPick = function (sel) {
    for (var _k in sel) {
      if (!Object.prototype.hasOwnProperty.call(sel, _k)) continue;
      if (Math.max(0, Math.round(Number(sel[_k]) || 0)) > 0) return true;
    }
    return false;
  };
  if (!_hasPick(picked)) {
    // The panel and the pack can name DIFFERENT keys for one trip: a plan the
    // panel filed under the trip-less bucket was asked for under the draft's
    // fingerprint, and vice versa. Both are the same trip's plan — only the key
    // drifted — so an empty answer is retried on every bucket this trip can
    // legitimately own. ONE of them answers; the simulator's bucket is never one
    // of them unless the caller paints the sandbox itself, which the guard above
    // already enforced.
    var altKeys = [];
    var _pushKey = function (k) {
      k = String(k || '');
      if (!k || k === key || k === simKey) return;
      if (altKeys.indexOf(k) !== -1) return;
      altKeys.push(k);
    };
    try { if (typeof M.mealTripKey === 'function') _pushKey(M.mealTripKey(d)); } catch (_) { /* no trip identity */ }
    try { if (typeof M.surfaceTripKey === 'function') _pushKey(M.surfaceTripKey(d)); } catch (_) { /* no surface answer */ }
    // The trip-less bucket is the one a created trip ADOPTS from, and the panel
    // writes it whenever its own draft carries no created-trip marker — asking it
    // is what makes the pack state the plan the reader can see on the card.
    _pushKey('draft:current');
    for (var _ai = 0; _ai < altKeys.length; _ai++) {
      var altPick = null;
      try { altPick = M.getSelection(altKeys[_ai]) || {}; } catch (_) { altPick = null; }
      if (altPick && _hasPick(altPick)) { picked = altPick; key = altKeys[_ai]; break; }
    }
  }
  var lib = [];
  try { lib = M.listLibrary() || []; } catch (_) { return []; }
  if (!lib.length) return [];
  // The meal's name is user-facing copy, so it follows the ONE persisted locale
  // (`td_locale`), exactly as the planner's own rows do.
  var locale = 'en';
  try {
    var saved = (window.localStorage && window.localStorage.getItem('td_locale')) || '';
    if (saved === 'es' || saved === 'en') locale = saved;
  } catch (_) { /* English is the catalog's fallback */ }
  var rows = [];
  for (var i = 0; i < lib.length; i++) {
    var entry = lib[i];
    if (!entry || !entry.id) continue;
    var count = Math.max(0, Math.round(Number(picked[entry.id]) || 0));
    if (count <= 0) continue;
    var name = '';
    try {
      name = (P && typeof P.mealText === 'function') ? P.mealText(entry, locale, 'name') : '';
    } catch (_) { name = ''; }
    if (!name) name = (entry[locale] && entry[locale].name) || (entry.en && entry.en.name) || '';
    if (!name) continue;
    // THE WATER THIS SERVING ASKS FOR, in ml through the planner's own reading
    // (`mealWaterMl`: the meal's override, else its kind). It rides the row so
    // the row and the water figure can only ever describe the same picks —
    // `mealCookWaterL` below sums exactly these.
    var perWaterMl = 0;
    try {
      perWaterMl = (P && typeof P.mealWaterMl === 'function') ? (Number(P.mealWaterMl(entry)) || 0) : 0;
    } catch (_) { perWaterMl = 0; }
    var row = {
      name: name,
      item: name,
      weight: Math.round((Number(entry.grams) || 0) * count),
      _waterMl: perWaterMl * count,
      category: 'Cook & Hydration',
      subcategory: 'Cook & Hydration>Food',
      sub: 'Food',
      weightType: 'consumable',
      icon: String(entry.icon || ''),
      servings: count,
      _planQty: count,
      _planSource: true,
      _derivedPlanMeal: true,
      _mealId: String(entry.id || ''),
      _badge: 'auto',
    };
    // Read from the SCENARIO's bucket: a mirror of the card, not a packing
    // instruction. The marker is what tells the checklist to draw it untickable.
    if (isSim) row._sandboxRow = true;
    rows.push(row);
  }
  return rows;
}

/**
 * The water the picked meals need to be cooked or rehydrated, in litres.
 *
 * The hydrate/cook share of the trip's water is a SUPPLY figure, not a body
 * one: `HydrationScenario.calculate` prices the drinking estimate from the
 * body and takes this figure as an input (`cookWaterL`) for what the bag
 * carries, and the Gear Pack lists it as its own row — otherwise the meals add
 * dry weight to the pack and the water they drink disappears into the drinking
 * estimate (or is missing from the pack entirely, user report 2026-12-07: "add
 * an extra line with the water that is for food").
 *
 * It is the SAME sum as `MealPlanner.cookWaterForSelection` — the planner's own
 * reading of an override, else the meal kind — taken over the rows this module
 * already resolved, so the water line and the meal lines can never describe
 * different picks (§4.3 one owner per domain: the picks are the store's, the
 * millilitres are the planner's).
 *
 * @param {Object} draft — the trip draft
 * @returns {number} litres (0 without the seams or without picks)
 */
export function mealCookWaterL(draft, opts) {
  var rows = mealPlanRows(draft, opts);
  var ml = 0;
  for (var i = 0; i < rows.length; i++) {
    var w = Number(rows[i] && rows[i]._waterMl);
    if (isFinite(w) && w > 0) ml += w;
  }
  return Math.max(0, Math.round(ml) / 1000);
}

