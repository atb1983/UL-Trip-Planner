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
 * The classifier is the SAME `activityKind` the meal suitability uses, so the
 * targets and the shelf cannot disagree about what kind of trip this is (a
 * snack suited to a run in a slot whose target still says "thirty percent
 * breakfast" is how the two surfaces would argue).
 *
 * @returns {{key:string, shares:{breakfast:number, trail:number, dinner:number}}}
 */
export function slotSharesFor(activity) {
  const kind = activityKind(activity);
  const share = kind ? ACTIVITY_SLOT_SHARE[kind] : null;
  if (share) return { key: kind, shares: Object.assign({}, share) };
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

/**
 * Water a serving takes to make, in millilitres.
 *
 * A meal's DRY weight says nothing about the water it needs: a freeze-dried
dinner is about 0.3 L of water a serving, a cold-soak breakfast about 0.2 L, a
bar none. Those amounts existed only as prose in the recipes, so the trip's
water plan never saw them and a hot-food trip priced its water as if it drank
nothing while cooking. The KIND supplies the default (the catalog's own
categories already say hot / cold / no-cook); an explicit `waterMl` from the
meal editor always wins, including an explicit 0.
 */
export const MEAL_WATER_ML = Object.freeze({ hot: 300, cold: 200, nocook: 0 });

export function mealWaterMl(meal) {
  const raw = meal ? meal.waterMl : null;
  const stated = raw == null || raw === '' ? NaN : Number(raw);
  if (isFinite(stated) && stated >= 0) return stated;
  const kind = String((meal && meal.kind) || '').toLowerCase();
  return MEAL_WATER_ML[kind] || 0;
}

/**
 * The cook water the PICKS add up to, in litres.
 *
 * ONE sum, called by the planner's own `chosen` figures and by the hydration
 * plan that has to size the bottles before (or without) a full plan render.
 * Servings are the trip's total, so the figure is the trip's total too.
 */
/**
 * The picked meals' DRY weight, in kilograms.
 *
 * The plan's `foodKg` is a REQUIREMENT (kcal ÷ density), so a heavy, low-energy
 * meal never moves it — a 5 kg dinner on a 3,000 kcal day still priced the bag at
 * 0.75 kg. This is what the pack actually weighs, which is what a carry limit
 * measures. Same sum as `deriveMealPlan`'s `gramsTotal`, exposed for a caller
 * that must size the bag before (or without) a plan render.
 */
export function pickedFoodKg(library, chosen) {
  const lib = Array.isArray(library) ? library : [];
  const sel = chosen && typeof chosen === 'object' ? chosen : {};
  let grams = 0;
  for (let i = 0; i < lib.length; i++) {
    const entry = lib[i];
    const n = Number(entry && entry.id != null ? sel[entry.id] : 0);
    if (!isFinite(n) || n <= 0) continue;
    grams += _gramsOf(entry) * n;
  }
  return Math.round(grams) / 1000;
}

export function cookWaterForSelection(library, chosen) {
  const lib = Array.isArray(library) ? library : [];
  const sel = chosen && typeof chosen === 'object' ? chosen : {};
  let ml = 0;
  for (let i = 0; i < lib.length; i++) {
    const entry = lib[i];
    const n = Number(entry && entry.id != null ? sel[entry.id] : 0);
    if (!isFinite(n) || n <= 0) continue;
    ml += mealWaterMl(entry) * n;
  }
  // 0.01 L: half a cup of rounding is a real mouthful over a week.
  return Math.round(ml) / 1000;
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
  // THE PEOPLE'S SHARE FIRST. A meal plan feeds the humans on the trip, and
  // every scenario the engine returns states `totalCalories` as the HUMAN + PET
  // aggregate — planning against it fed a trip its dog's kibble a second time
  // as meals (2-day walk with one dog: 6,113 kcal a day planned for a walker who
  // needs 4,075). Callers that pass only `totalCalories` are unchanged; the ones
  // that can split the parties now do.
  const humanKcal = Number(in_.humanCalories);
  const kcal = (isFinite(humanKcal) && humanKcal > 0) ? humanKcal : Number(in_.totalCalories);
  const protein = Number(in_.protein);
  return {
    days: days,
    kcalPerDay: isFinite(kcal) && kcal > 0 ? Math.round(kcal / days) : 0,
    proteinPerDay: isFinite(protein) && protein > 0 ? Math.round(protein / days) : 0,
  };
}

/** The activity vocabulary a meal's `bestFor` list is drawn from. */
export const ACTIVITY_KINDS = Object.freeze(['run', 'bike', 'hike', 'walk']);

/**
 * Normalise a trip's activity label to one of ACTIVITY_KINDS.
 *
 * The label is free text ("trail running", "gravel ride", the designer's own
 * chips), and the comparison happens ONCE, here, so no surface has to keep its
 * own regex list. An unlisted activity returns '' — no claim, which every
 * caller reads as "no activity constraint".
 */
export function activityKind(activity) {
  const a = String(activity == null ? '' : activity).toLowerCase().trim();
  if (!a) return '';
  if (/(run|jog)/.test(a)) return 'run';
  // "ride"/"riding" as well as the bike words: a designer draft labels the
  // activity "Road ride" or "Riding", and an unrecognised label silently
  // becomes "no activity constraint" for BOTH the slot split and the prep rules
  // (found while testing the quick-trip fix).
  if (/(cycl|bike|mtb|gravel|bik|rid(?:e|ing))/.test(a)) return 'bike';
  if (/(hik|trek|backpack|mountaineer)/.test(a)) return 'hike';
  if (/(walk|ramble|stroll)/.test(a)) return 'walk';
  return '';
}

/** A meal's declared activities, filtered to the vocabulary (so a typo is no claim). */
export function mealBestFor(meal) {
  const list = Array.isArray(meal && meal.bestFor) ? meal.bestFor : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const kind = String(list[i] || '').toLowerCase();
    if (ACTIVITY_KINDS.indexOf(kind) !== -1 && out.indexOf(kind) === -1) out.push(kind);
  }
  return out;
}

/**
 * HOW MUCH WORK A MEAL ASKS FOR BEFORE IT IS EATEN.
 *
 * `kind` only ever said whether a meal needs a STOVE. It could not say that a
 * bag of salted potatoes was boiled at home, or that a muesli bowl soaks for ten
 * minutes — so a 2h24 run was offered boiled potatoes and a cold-soak bowl as if
 * they were gels (user report 2026-12-03: "in running or cycling I don't want a
 * baked potato … you won't cook that much unless it is not a short trip").
 *
 * Declared on the meal where the recipe knows better, derived otherwise:
 * a hot meal cooks, a `cold-soak` tag soaks, everything else is ready to eat.
 */
export const PREP = Object.freeze({ READY: 'ready', SOAK: 'soak', HOME: 'home', COOK: 'cook' });

/**
 * Where a "quick trip" ends, in hours — the app's own boundary, not a second one.
 *
 * `fixtures/nutrition-config.json5` sets `duration.quickWindowMaxHrs: 6`, the
 * scenario splits a quick window by it, and the pack's rule chip says "Quick
 * trip — Under 6 h". This module used to test `<= 4`, so a 5-hour outing was a
 * quick trip to every surface except the one choosing its food (user report
 * 2026-12-04: a running day trip under 6 h still got night-before prep).
 */
export const QUICK_TRIP_MAX_HOURS = 6;

export function mealPrep(meal) {
  const declared = String((meal && meal.prep) || '').toLowerCase();
  if (declared === PREP.READY || declared === PREP.SOAK || declared === PREP.HOME || declared === PREP.COOK) return declared;
  const kind = String((meal && meal.kind) || '').toLowerCase();
  if (kind === 'hot' || kind === 'cook') return PREP.COOK;
  const tags = Array.isArray(meal && meal.tags) ? meal.tags : [];
  for (let i = 0; i < tags.length; i++) {
    const tag = String(tags[i] || '').toLowerCase();
    if (/soak|overnight/.test(tag)) return PREP.SOAK;
  }
  return PREP.READY;
}

/**
 * Is this a dessert / treat? The plan's "always include something sweet"
 * switch reads this tag (the catalog documents `sweet` as the fact that switch
 * owns), and the deny list keeps "sugar-free" from being read as sweet.
 */
export function isSweetMeal(meal) {
  const tags = Array.isArray(meal && meal.tags) ? meal.tags.map(function (t) { return String(t || '').toLowerCase(); }) : [];
  for (let i = 0; i < tags.length; i++) {
    if (/^(sugarless|sugarfree|sugar-free|unsweetened|zero)$/.test(tags[i])) return false;
  }
  for (let j = 0; j < tags.length; j++) {
    if (/^(sweet|sweets|sugary|dessert|treat)$/.test(tags[j])) return true;
  }
  return false;
}

/**
 * Can this trip eat this meal? Derived from the meal's OWN fields, never from
 * a rule about a particular recipe.
 *
 * Three conditions, each declared by data:
 *   • ACTIVITY — `bestFor` is non-empty and does not name the trip's kind. A
 *     soup that suits a hike says so; a run is then not offered it by the fill.
 *   • STOVE — a `hot` meal with no stove in the pack, or an outing too short to
 *     cook on (≤ 4 h). `kind` already means "needs a stove"; there is no
 *     per-meal exception.
 *   • TEMPERATURE — `temps` named and the day's band not among them.
 *
 * Unsuitable meals are RANKED LAST, never filtered out of the list (the module
 * header's guide-not-constraint rule); the autofill is the one caller that may
 * drop them, and it drops exactly what this returns `ok: false` for.
 *
 * @returns {{ok:boolean, reasons:string[]}}
 */
export function suitabilityFor(meal, opts) {
  const o = opts || {};
  const reasons = [];
  if (!meal) return { ok: false, reasons: ['missing'] };
  const kind = activityKind(o.activity);
  const best = mealBestFor(meal);
  if (kind && best.length && best.indexOf(kind) === -1) reasons.push('activity');
  if (meal.kind === 'hot') {
    const hours = Number(o.durationHours);
    const tooShort = isFinite(hours) && hours > 0 && hours <= 4;
    if (o.hotAvailable !== true || tooShort) reasons.push('stove');
  }
  // PREP IS ITS OWN CONSTRAINT (user report 2026-12-03). A short outing has no
  // kitchen and no ten minutes at the start: anything that must be boiled,
  // assembled at home or soaked is out. And a run or a ride of any length does
  // not cook at all unless the trip is an overnight one.
  const prep = mealPrep(meal);
  if (prep !== PREP.READY) {
    const hoursPrep = Number(o.durationHours);
    const shortTrip = isFinite(hoursPrep) && hoursPrep > 0 && hoursPrep <= QUICK_TRIP_MAX_HOURS;
    const endurance = kind === 'run' || kind === 'bike';
    const overnight = Math.round(Number(o.tripDays) || 1) >= 2;
    // A RUN OR A RIDE OF ANY LENGTH DOES NOT COOK unless the trip is overnight —
    // and that covers HOME prep too, not only a stove. "Boiled the night before"
    // is still a kitchen this trip does not have. And when the duration is
    // UNKNOWN (`hoursPrep` not a number) the answer must not default to "long
    // trip with a kitchen": the dashboard simulator used to pass no hours at
    // all, which is how a sub-6 h run on that surface was fed 4 servings of
    // salted boiled potatoes (user report 2026-12-04). COLD-SOAK is included
    // here for endurance because `prep` cannot tell a ten-minute bowl from an
    // overnight one; the quick-trip rule above already excluded both.
    if (shortTrip || (endurance && !overnight)) reasons.push('prep');
  }
  const temps = Array.isArray(meal.temps) ? meal.temps : [];
  const tempKey = o.tempKey ? String(o.tempKey) : '';
  if (temps.length && tempKey && temps.indexOf(tempKey) === -1) reasons.push('temp');
  return { ok: reasons.length === 0, reasons: reasons };
}

/**
 * A tiebreak, not a filter: a meal that NAMES the trip's activity leads a
 * generic one inside the same suitability and fit band.
 */
function _activityRank(meal, opts) {
  const kind = activityKind(opts && opts.activity);
  const best = mealBestFor(meal);
  if (!kind || !best.length) return 2;
  return best.indexOf(kind) !== -1 ? 0 : 1;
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
    const activityRank = _activityRank(meal, o);
    const suitability = suitabilityFor(meal, o);
    // 100 outweighs every fit/fuel/temp combination: a meal this trip cannot
    // eat sorts below every meal it can, however exactly its kcal matches.
    // Still listed (see the module header); only the autofill drops it.
    scored.push({
      meal: meal,
      fit: fit,
      kcalTarget: target,
      servings: servings,
      kcalTotal: Math.round(kcal * servings),
      needsFuel: isHot && !hotAvailable,
      tempFit: tempFit,
      suitable: suitability.ok,
      reasons: suitability.reasons,
      _rank: (suitability.ok ? 0 : 100) + (fitRank * 4) + (fuelRank * 2) + tempRank,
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
      suitable: entry.suitable,
      reasons: entry.reasons,
      prep: mealPrep(entry.meal),
      sweet: isSweetMeal(entry.meal),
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
  // A SHORT TRIP DOES NOT EAT FOUR PORTIONS OF ONE THING (user report
  // 2026-12-03: 680 g of boiled potatoes for a 2h24 run). The slot target for a
  // sub-day trip is still a day's share, so the serving count has to be bounded
  // by the window the trip actually has: two on a half-day outing, three on a
  // day's worth of moving, the usual four beyond that.
  const hoursIn = Number(in_.durationHours);
  const maxServings = (isFinite(hoursIn) && hoursIn > 0)
    ? (hoursIn <= 4 ? 2 : (hoursIn <= 8 ? 3 : 4))
    : 4;
  const sweetWanted = in_.sweet === true;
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
      maxServings: maxServings,
      limit: in_.limit,
    });
    // "ALWAYS INCLUDE SOMETHING SWEET" IS A PICK, NOT A FILTER (user report
    // 2026-12-03: the switch was on and no sweet came back). The panel promised
    // "one sweet option at the top of each meal time"; the ranking never moved
    // one, so a calm list could leave the sweet in fourth place and the
    // autofill — which takes the first idea — never chose it. The first
    // SUITABLE sweet now leads its slot, marked, so the pick and the row agree.
    if (sweetWanted) {
      let sweetAt = -1;
      for (let si = 0; si < ideas.length; si++) {
        if (ideas[si] && ideas[si].suitable && isSweetMeal(ideas[si].meal)) { sweetAt = si; break; }
      }
      if (sweetAt > 0) {
        const picked = ideas.splice(sweetAt, 1)[0];
        picked.sweet = true;
        ideas.unshift(picked);
      } else if (sweetAt === 0) {
        ideas[0].sweet = true;
      }
    }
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
  // THE WATER THE MEALS NEED (see `mealWaterMl`): stated with the picks, so the
  // hydration plan can add it to the trip's bottles and the resupply legs.
  const cookWaterL = cookWaterForSelection(library, chosen);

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
      // Cooking water, in litres for the whole trip and per day. It is not part
      // of the dry weight and not part of the drinking estimate — it is the
      // water poured into the bag.
      cookWaterL: cookWaterL,
      cookWaterPerDayL: Math.round((cookWaterL / targets.days) * 100) / 100,
    },
  };
}

/** The one-line human summary of a slot, e.g. "≈780 kcal". Used by the panel. */
export function slotTargetText(kcalTarget) {
  const n = Math.round(Number(kcalTarget) || 0);
  return n > 0 ? '≈' + n + ' kcal' : '';
}

export default {
  ACTIVITY_KINDS,
  PREP,
  mealPrep,
  isSweetMeal,
  ACTIVITY_SLOT_SHARE,
  SLOT_SHARE,
  activityKind,
  mealBestFor,
  suitabilityFor,
  FIT,
  dailyTargets,
  deriveMealPlan,
  fitBand,
  mealWaterMl,
  cookWaterForSelection,
  pickedFoodKg,
  MEAL_WATER_ML,
  mealText,
  rankIdeas,
  slotSharesFor,
  slotTargetText,
};