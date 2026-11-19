/**
 * MealPlanner.mjs — the meal GUIDANCE engine (pure; no DOM, no storage).
 * =============================================================================
 * Answers one question: given what this trip needs, what should the user be
 * eating, and which library meals come close?
 *
 * WHAT IT IS NOT
 * --------------
 * It is not a second nutrition model. The scenario owns the numbers
 * (`calculateScenario` → kcal, protein, food kg); this module ALLOCATES them
 * across the day and matches the library against those targets. It never
 * recomputes a requirement, and it never changes the estimate — a meal plan that
 * re-derived calories would put a second food number in the app arguing with the
 * first (the app already has one such pair: the optimizer's flat 800 g/day and
 * the scenario's kcal-derived kg, which is its own ticket).
 *
 * WHY IT IS A GUIDE AND NOT A CONSTRAINT
 * --------------------------------------
 * Every suggestion here is a starting point the user may ignore. The one place
 * the app already insists is on COLD SOAK: the engine's trip-shape policy drops
 * stove + cookware on a day trip (`GearKit`, "the trip you cook on is an
 * overnight one"), so a hot meal on a day trip contradicts a gear decision made
 * somewhere else. Rather than silently drop hot meals, a slot states it — the
 * hot ideas are still listed, marked as needing fuel and a stove the pack does
 * not currently carry. The user can take one and go buy the stove; that is their
 * decision to make, and the app's job is to have said it out loud.
 */

import { BUNDLED_MEALS, MEAL_SLOTS } from './MealCatalog.mjs';

/**
 * How a day's energy splits across the three slots. Fractions of the DAILY
 * total, and they are a starting distribution rather than a doctrine: an
 * early-start day moves energy to breakfast, a long day to trail. Documented
 * here because it is the one number in this module that is a judgement rather
 * than a derivation.
 */
export const SLOT_SHARE = Object.freeze({
  breakfast: 0.30,
  trail: 0.25,
  dinner: 0.45,
});

/**
 * The AWAKE-share splits for moving activities (user request 2026-11-19).
 *
 * The default split describes a hiking day: three sittings, dinner the biggest
 * because you stop. A run has no dinner sitting — the day is eaten on the move —
 * and a ride has one stop, so dinner is real but smaller than the trail.
 *
 * Judgement, stated: these are starting distributions like SLOT_SHARE itself,
 * not physiology. They move TARGETS, never the day's total — `dailyTargets`
 * still owns that number, so an activity-aware split cannot inflate the trip's
 * kcal.
 */
export const ACTIVITY_SLOT_SHARE = Object.freeze({
  run: Object.freeze({ breakfast: 0.20, trail: 0.65, dinner: 0.15 }),
  bike: Object.freeze({ breakfast: 0.20, trail: 0.50, dinner: 0.30 }),
});

/**
 * The split this trip's day uses, and the activity that chose it.
 *
 * The classifier is the SAME `_activityTags` the meal ranking uses, so the
 * targets and the shelf cannot disagree about what kind of trip this is (a tag
 * boosting a snack into a slot whose target still says "thirty percent
 * breakfast" is how the two surfaces would argue).
 *
 * @returns {{key:string, shares:{breakfast:number, trail:number, dinner:number}}}
 */
export function slotSharesFor(activity) {
  const tags = _activityTags(activity);
  for (let i = 0; i < tags.length; i++) {
    const share = ACTIVITY_SLOT_SHARE[tags[i]];
    if (share) return { key: tags[i], shares: Object.assign({}, share) };
  }
  return { key: 'default', shares: Object.assign({}, SLOT_SHARE) };
}

/** Fit bands: how close a meal's kcal sits to the slot's target. */
export const FIT = Object.freeze({ spot: 'spot', close: 'close', stretch: 'stretch' });

const SPOT_MAX = 0.15;
const CLOSE_MAX = 0.35;

/** kcal for a serving, defensively: a library entry with junk must not NaN the plan. */
function _kcalOf(meal) {
  const n = Number(meal && meal.kcal);
  return isFinite(n) && n > 0 ? n : 0;
}

function _gramsOf(meal) {
  const n = Number(meal && meal.grams);
  return isFinite(n) && n > 0 ? n : 0;
}

/** The meal's words in the active locale, English as the fallback (every entry has it). */
export function mealText(meal, locale, field) {
  if (!meal) return '';
  const loc = locale === 'es' ? meal.es : meal.en;
  const fallback = meal.en;
  if (field === 'name') return (loc && loc.name) || (fallback && fallback.name) || '';
  if (field === 'desc') return (loc && loc.desc) || (fallback && fallback.desc) || '';
  if (field === 'ingredients') return (loc && loc.ingredients) || (fallback && fallback.ingredients) || [];
  if (field === 'steps') return (loc && loc.steps) || (fallback && fallback.steps) || [];
  return '';
}

/** How close a meal's kcal sits to a slot target, as one of FIT. */
export function fitBand(mealKcal, targetKcal) {
  const k = Number(mealKcal);
  const t = Number(targetKcal);
  if (!(k > 0) || !(t > 0)) return FIT.stretch;
  const off = Math.abs(k - t) / t;
  if (off <= SPOT_MAX) return FIT.spot;
  if (off <= CLOSE_MAX) return FIT.close;
  return FIT.stretch;
}

/**
 * How many servings of a meal come nearest to filling a slot target.
 *
 * A slot target is the WHOLE slot for the day (breakfast ≈ 30 % of it) and a
 * library entry is ONE serving, so comparing the two directly marks every meal
 * "stretch" and ranks nothing. The unit that answers the user's question is the
 * number of servings they would actually eat — "3 × overnight oats covers your
 * breakfast" — so the multiple is chosen here and stated, rather than left for
 * the reader to work out from two numbers.
 *
 * @param {number} mealKcal — kcal per serving
 * @param {number} targetKcal — kcal the whole slot needs
 * @param {number} [maxServings=4]
 * @returns {number} servings (≥ 1)
 */
export function servingsFor(mealKcal, targetKcal, maxServings) {
  const k = Number(mealKcal);
  const t = Number(targetKcal);
  const max = Math.max(1, Math.round(Number(maxServings) || 4));
  if (!(k > 0) || !(t > 0)) return 1;
  let best = 1;
  let bestOff = Infinity;
  for (let n = 1; n <= max; n++) {
    const off = Math.abs(k * n - t) / t;
    if (off < bestOff - 1e-9) { bestOff = off; best = n; }
  }
  return best;
}

/** A meal's fit for a slot, measured in servings rather than one serving vs the whole slot. */
export function fitForSlot(mealKcal, targetKcal, maxServings) {
  const k = Number(mealKcal);
  const t = Number(targetKcal);
  if (!(k > 0) || !(t > 0)) return FIT.stretch;
  return fitBand(k * servingsFor(k, t, maxServings), t);
}

/**
 * The trip's per-day nutrition targets, from the scenario's own totals.
 *
 * @param {Object} input
 * @param {number} input.totalCalories — the scenario's kcal for the whole trip
 * @param {number} [input.protein] — grams, for the per-slot protein hint
 * @param {number} [input.tripDays=1]
 * @returns {{days:number, kcalPerDay:number, proteinPerDay:number}}
 */
export function dailyTargets(input) {
  const in_ = input || {};
  const days = Math.max(1, Math.round(Number(in_.tripDays) || 1));
  const kcal = Number(in_.totalCalories);
  const protein = Number(in_.protein);
  return {
    days: days,
    kcalPerDay: isFinite(kcal) && kcal > 0 ? Math.round(kcal / days) : 0,
    proteinPerDay: isFinite(protein) && protein > 0 ? Math.round(protein / days) : 0,
  };
}

function _mobilityStyle(activity) {
  const a = String(activity == null ? '' : activity).toLowerCase();
  if (!a) return 'default';
  // High-mobility / on-the-move activities: favor no-cook, one-hand, quick carbs,
  // small/light options. Cycling and running share this need.
  if (/(run|trail\s*run|jog|cycl|bike|bik|mtb|gravel)/.test(a)) return 'mobile';
  // Hiking/backpacking tolerates heavier/cooked meals, especially multi-day.
  if (/(hik|trek|backpack|walk|mountain)/.test(a)) return 'hike';
  return 'default';
}

/**
 * The ACTIVITY tags a trip's label asks the shelf to carry.
 *
 * Separate from `_mobilityStyle` on purpose: the style is a coarse penalty
 * (mobile vs hike), while a tag is a positive match — a run and a ride both
 * want "nothing heavy", and the trail mix that suits both is still a different
 * answer from the couscous cup only a rider stops for.
 */
function _activityTags(activity) {
  const a = String(activity == null ? '' : activity).toLowerCase();
  const out = [];
  if (!a) return out;
  if (/(run|trail\s*run|jog)/.test(a)) out.push('run');
  if (/(cycl|bike|bik|mtb|gravel)/.test(a)) out.push('bike');
  return out;
}

/**
 * Is this meal one the trip CANNOT cook at all — not merely one it ranks lower?
 *
 * User report 2026-11-19: a 15.1 km run was still handed "Noodle soup, miso
 * style" because a spot-on kcal fit outweighed the stove penalty. A run carries
 * no stove and no pot; a ride carries one but stops once (dinner). On those
 * trips a cook meal is not a worse fit, it is unmakeable, so it sorts below every
 * meal that can actually be eaten — still listed, never hidden (see the module
 * header), just never claimed as the answer.
 */
function _stoveOnTheMove(meal, slotKey, opts) {
  if (!meal || meal.kind !== 'hot') return false;
  const tags = _activityTags(opts && opts.activity);
  if (tags.indexOf('run') !== -1) return true;
  if (_isQuickTrip(opts || {})) return true;
  // A ride stops ONCE: breakfast and the trail are eaten in the saddle.
  if (tags.indexOf('bike') !== -1 && slotKey !== 'dinner') return true;
  return false;
}

function _isQuickTrip(opts) {
  const days = Math.round(Number(opts && opts.tripDays) || 1);
  const hours = Number(opts && opts.durationHours);
  if (isFinite(hours) && hours > 0) return hours <= 4;
  return days <= 1 && opts && opts.quickTrip === true;
}

function _activityRankPenalty(meal, slotKey, opts) {
  const style = _mobilityStyle(opts && opts.activity);
  const quick = _isQuickTrip(opts || {});
  if (style === 'default' && !quick) return 0;

  const tags = Array.isArray(meal && meal.tags) ? meal.tags : [];
  const has = function (t) { return tags.indexOf(t) !== -1; };
  const kind = meal && meal.kind;
  const grams = _gramsOf(meal);
  let penalty = 0;

  // A meal TAGGED for this activity leads its fit band. The bonus is the one
  // positive signal here; the rest are penalties that only ever reorder, and a
  // tagged meal is still ranked rather than forced (see the note above).
  const wanted = _activityTags(opts && opts.activity);
  for (let wi = 0; wi < wanted.length; wi++) {
    if (tags.indexOf(wanted[wi]) !== -1) { penalty -= 3; break; }
  }

  if (style === 'mobile' || quick) {
    // Prefer no-cook / easy-to-eat / quick-energy / one-hand / compact items.
    if (kind === 'nocook') penalty -= 2;
    if (kind === 'cold') penalty -= 1;
    if (kind === 'hot') penalty += 1;
    if (has('quick-energy') || has('one-hand')) penalty -= 1;
    if (has('high-carb')) penalty -= 1;
    if (has('cold-soak') || has('one-pot') || has('freeze-dried')) penalty += 1;
    if (grams > 0 && grams <= 90) penalty -= 1;
    else if (grams >= 170) penalty += 1;
    // During movement, trail slot especially benefits from grab-and-go food.
    if (slotKey === 'trail') {
      if (kind === 'nocook' || has('quick-energy') || has('one-hand')) penalty -= 1;
      if (kind === 'hot') penalty += 1;
    }
    // Very quick outings: avoid anything that needs cooking/setup.
    if (quick && (kind === 'hot' || has('cold-soak') || has('one-pot'))) penalty += 1;
  } else if (style === 'hike') {
    // Hiking is fine with heavier/cooked meals; gently prefer substantial options
    // when appropriate without excluding light/no-cook choices.
    if (kind === 'hot' || has('one-pot') || has('freeze-dried')) penalty -= 1;
    if (grams >= 140) penalty -= 1;
  }

  return penalty;
}

/**
 * Rank the library for one slot.
 *
 * Ranking is preference, never exclusion. A hot meal on a no-stove trip and a
 * cold meal on a freezing morning both stay in the list — they sort lower and
 * carry the reason, because a user with a stove and a mild forecast should see
 * them and a user without one should see WHY they are ranked low.
 *
 * @param {Object} slotSpec — { key, kcalTarget }
 * @param {Array<Object>} library — meal entries (bundled + the user's own)
 * @param {Object} [opts]
 * @param {boolean} [opts.hotAvailable] — the pack carries a stove; undefined = unknown
 * @param {string} [opts.tempKey] — GearKit temp band of the day, for `temps` matching
 * @param {string} [opts.activity] — trip activity label (e.g. hike/run/bike) for meal suitability hints
 * @param {number} [opts.durationHours] — trip duration in hours (quick outings favor easy/no-cook meals)
 * @param {number} [opts.tripDays] — trip length in days
 * @param {number} [opts.limit=4]
 * @returns {Array<{meal:Object, fit:string, kcalTarget:number, needsFuel:boolean, tempFit:boolean}>}
 */
export function rankIdeas(slotSpec, library, opts) {
  const o = opts || {};
  const spec = slotSpec || {};
  const target = Number(spec.kcalTarget) || 0;
  const items = Array.isArray(library) ? library : [];
  const hotAvailable = o.hotAvailable === true;
  const tempKey = o.tempKey ? String(o.tempKey) : '';
  const scored = [];
  for (let i = 0; i < items.length; i++) {
    const meal = items[i];
    if (!meal || meal.slot !== spec.key) continue;
    const kcal = _kcalOf(meal);
    const isHot = meal.kind === 'hot';
    const temps = Array.isArray(meal.temps) ? meal.temps : [];
    const tempFit = !temps.length || !tempKey || temps.indexOf(tempKey) !== -1;
    // Rank: fit first, then a hot meal the pack cannot cook, then a meal whose
    // temperature band does not match the day, then activity/quick-trip suitability.
    // Fit is measured in SERVINGS (see servingsFor) — a slot is filled by a number
    // of portions, not by one.
    const servings = servingsFor(kcal, target, o.maxServings);
    const fit = fitBand(kcal * servings, target);
    const fitRank = fit === FIT.spot ? 0 : (fit === FIT.close ? 1 : 2);
    const fuelRank = (isHot && !hotAvailable) ? 1 : 0;
    const tempRank = tempFit ? 0 : 1;
    const activityRank = _activityRankPenalty(meal, spec.key, o);
    // 12 outweighs any fit/fuel/temp combination: an unmakeable meal can never
    // lead, however exactly its calories match the slot.
    const stovePenalty = _stoveOnTheMove(meal, spec.key, o) ? 12 : 0;
    scored.push({
      meal: meal,
      fit: fit,
      kcalTarget: target,
      servings: servings,
      kcalTotal: Math.round(kcal * servings),
      needsFuel: isHot && !hotAvailable,
      tempFit: tempFit,
      _rank: (fitRank * 4) + (fuelRank * 2) + tempRank + stovePenalty,
      _activityRank: activityRank,
    });
  }
  scored.sort(function (a, b) {
    if (a._rank !== b._rank) return a._rank - b._rank;
    if (a._activityRank !== b._activityRank) return a._activityRank - b._activityRank;
    // Stable, readable order inside a rank band: closest fill first.
    const ad = Math.abs(a.kcalTotal - target);
    const bd = Math.abs(b.kcalTotal - target);
    if (ad !== bd) return ad - bd;
    return String(a.meal.id || '').localeCompare(String(b.meal.id || ''));
  });
  const limit = Math.max(0, Math.round(Number(o.limit == null ? 4 : o.limit)));
  return scored.slice(0, limit).map(function (entry) {
    return {
      meal: entry.meal,
      fit: entry.fit,
      kcalTarget: entry.kcalTarget,
      servings: entry.servings,
      kcalTotal: entry.kcalTotal,
      needsFuel: entry.needsFuel,
      tempFit: entry.tempFit,
    };
  });
}

/**
 * The plan for a trip: per-day targets, and per slot the kcal target plus the
 * ideas that come near it.
 *
 * @param {Object} input
 * @param {number} input.totalCalories   — scenario kcal for the trip
 * @param {number} [input.protein]
 * @param {number} [input.tripDays=1]
 * @param {Array<Object>} [input.library] — the library to rank (bundled + user)
 * @param {Object} [input.chosen] — { [mealId]: count } the user already picked
 * @param {boolean} [input.hotAvailable]  — the pack carries a stove
 * @param {string}  [input.tempKey]
 * @param {string}  [input.activity] — activity label for suitability ranking (run/bike/hike, etc.)
 * @param {number}  [input.durationHours] — trip duration hint for quick/no-cook suitability
 * @param {number}  [input.limit=4]
 * @returns {Object} plan
 */
export function deriveMealPlan(input) {
  const in_ = input || {};
  const library = Array.isArray(in_.library) && in_.library.length ? in_.library : BUNDLED_MEALS;
  const targets = dailyTargets(in_);
  const chosen = in_.chosen && typeof in_.chosen === 'object' ? in_.chosen : {};

  const shareFor = slotSharesFor(in_.activity);
  const slots = [];
  let chosenKcal = 0;
  let chosenGrams = 0;
  for (let i = 0; i < MEAL_SLOTS.length; i++) {
    const key = MEAL_SLOTS[i];
    const kcalTarget = Math.round(targets.kcalPerDay * (shareFor.shares[key] || 0));
    const ideas = rankIdeas({ key: key, kcalTarget: kcalTarget }, library, {
      hotAvailable: in_.hotAvailable,
      tempKey: in_.tempKey,
      activity: in_.activity,
      durationHours: in_.durationHours,
      tripDays: in_.tripDays != null ? in_.tripDays : targets.days,
      limit: in_.limit,
    });
    slots.push({ key: key, kcalTarget: kcalTarget, ideas: ideas });
  }

  // What the user has actually picked, measured against the day it has to cover.
  // This is what decides whether the pack's aggregate `Food Rations` row is still
  // needed (see the note in the panel): a meal list that covers the day replaces
  // the single aggregate number, and one that does not must not pretend to.
  let chosenCount = 0;
  for (let ci = 0; ci < library.length; ci++) {
    const id = library[ci] && library[ci].id;
    const n = Number(chosen[id] || 0);
    if (!isFinite(n) || n <= 0) continue;
    chosenCount += n;
    chosenKcal += _kcalOf(library[ci]) * n;
    chosenGrams += _gramsOf(library[ci]) * n;
  }
  const chosenKcalPerDay = Math.round(chosenKcal / targets.days);
  const coverage = targets.kcalPerDay > 0 ? chosenKcalPerDay / targets.kcalPerDay : 0;

  return {
    days: targets.days,
    kcalPerDay: targets.kcalPerDay,
    proteinPerDay: targets.proteinPerDay,
    // Which split produced the slot targets ('default', 'run', 'bike') and the
    // shares themselves, so a surface can state the shape without re-deriving it.
    activityShare: shareFor.key,
    slotShares: shareFor.shares,
    slots: slots,
    chosen: {
      count: chosenCount,
      kcalPerDay: chosenKcalPerDay,
      gramsPerDay: Math.round(chosenGrams / targets.days),
      gramsTotal: Math.round(chosenGrams),
      // 1 = the chosen meals cover the day. The aggregate row is suppressed at
      // or above this, because below it the pack would be counting food twice
      // (the user's meals AND a total that no longer describes them).
      coverage: coverage,
      coversDay: coverage >= 1,
    },
  };
}

/** The one-line human summary of a slot, e.g. "≈780 kcal". Used by the panel. */
export function slotTargetText(kcalTarget) {
  const n = Math.round(Number(kcalTarget) || 0);
  return n > 0 ? '≈' + n + ' kcal' : '';
}

export default {
  ACTIVITY_SLOT_SHARE,
  SLOT_SHARE,
  FIT,
  dailyTargets,
  deriveMealPlan,
  fitBand,
  mealText,
  rankIdeas,
  slotSharesFor,
  slotTargetText,
};