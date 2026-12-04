/**
 * MealCatalog.tests.js — the bundled library's own contracts.
 * ============================================================================
 *
 * The catalog is DATA, so it cannot fail like code does: a wrong number is not
 * an exception, it is a meal that quietly under-reports what you carry. Three
 * rules are therefore asserted over every bundled entry:
 *
 *   1. THE CARRIED-WEIGHT RULE — `grams` is everything you carry for ONE
 *      serving, and the only weight not counted is water drawn at camp. The
 *      check parses the EN ingredient lines, converts the units, skips water and
 *      unquantified lines, divides by `portions`, and requires the ratio to be
 *      inside a band. It is a band, not equality: the lines are free text and
 *      rounded, and seasonings are unquantified. The band catches the 4× class
 *      of error (a carried liquid hiding under a dry-weight claim) without
 *      flagging honest rounding.
 *   2. THE TAG VOCABULARY — closed, and a tag never duplicates a field. `hot`
 *      IS `kind`, `cold-morning`/`warm-day` ARE `temps`, `ultra` IS `grams`,
 *      `no-cook` IS `kind === 'cold'`: a tag that duplicates a field goes stale
 *      the moment the field changes.
 *   3. THE TEMP BANDS — `temps` must name keys GearKit actually defines
 *      (`MealPlanner` matches `temps.indexOf(tempKey)`), so a typo does not make
 *      a meal invisible in the weather it was written for.
 *
 * Run: node src/services/MealCatalog.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const { BUNDLED_MEALS, MEAL_SLOTS, MEAL_ACTIVITY_KINDS, weightBand } = await import('./MealCatalog.mjs');
  // The derivation `prep` is measured against (hot ⇒ cook, cold-soak tag ⇒ soak,
  // otherwise ready) is the planner's, not a second copy of the rule here.
  const { mealPrep } = await import('./MealPlanner.mjs');

  // ── The unit table ─────────────────────────────────────────────────────
  // Grams per unit. Liquids are 1 g/ml; the countable units are the ones the
  // catalog writes as a count ("2 tortillas", "1 tin tuna in olive oil") and
  // whose weight is not derivable from a mass unit.
  const UNIT_G = {
    g: 1, gr: 1, gramo: 1, gramos: 1,
    kg: 1000,
    ml: 1, l: 1000,
    tbsp: 15, tsp: 5, cda: 15, cdta: 5,
    cup: 200, taza: 200,
  };
  const COUNT_G = {
    tortilla: 60, tortillas: 60,
    'rice cake': 10, 'rice cakes': 10,
    tin: 120, lata: 120,
    pouch: 100, sobre: 100,
  };
  // Anything whose carried weight is water: not counted. (Milk POWDER is a `g`
  // line and IS counted — that is the whole point of the chia fix.)
  const WATER = /\b(water|agua)\b/i;

  function gramsOf(line) {
    const text = String(line || '').trim();
    if (!text) return 0;
    if (WATER.test(text)) return 0;
    // "60 g rolled oats" / "3 tbsp chia seeds" / "2 tortillas" /
    // "1 tin tuna in olive oil" — a leading quantity, then either a known mass
    // unit or one of the countable units (which may be multi-word).
    const m = text.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
    if (!m) return 0;
    const n = Number(m[1].replace(',', '.'));
    const rest = m[2].toLowerCase();
    const firstWord = (rest.match(/^([A-Za-záéíóúñ]+)/) || [])[1];
    if (firstWord && Object.prototype.hasOwnProperty.call(UNIT_G, firstWord)) {
      return n * UNIT_G[firstWord];
    }
    for (const key of Object.keys(COUNT_G)) {
      if (new RegExp('^' + key.replace(/ /g, '\\s') + '\\b').test(rest)) return n * COUNT_G[key];
    }
    // A count with no table entry is UNQUANTIFIED, not zero: skipped, never
    // guessed (a guess here would be a made-up weight in a weight rule).
    return 0;
  }

  // ── 1. The carried-weight guard ────────────────────────────────────────
  const BAND = [0.55, 1.35];
  const unchecked = [];
  for (const meal of BUNDLED_MEALS) {
    const lines = (meal.en && meal.en.ingredients) || [];
    let sum = 0;
    let counted = 0;
    for (const line of lines) {
      const g = gramsOf(line);
      if (g > 0) { sum += g; counted++; }
    }
    if (!counted) { unchecked.push(meal.id); continue; }
    const perServing = sum / Math.max(1, Number(meal.portions) || 1);
    const ratio = meal.grams / perServing;
    assert.ok(ratio >= BAND[0] && ratio <= BAND[1],
      `${meal.id}: grams ${meal.grams} vs ${Math.round(perServing)} g of carried ingredients `
      + `(ratio ${ratio.toFixed(2)}, band ${BAND.join('–')}) — either the recipe carries more `
      + 'than the weight claims, or `portions` is missing');
  }
  // An entry whose lines cannot be parsed is REPORTED, never silently passing.
  assert.deepStrictEqual(unchecked, [],
    'every bundled meal must be checkable — an unparseable recipe hides the bug this test exists for');

  // The three numbers the audit fixed, pinned so they cannot regress silently.
  const byId = (id) => BUNDLED_MEALS.filter((m) => m.id === id)[0];
  assert.strictEqual(byId('b_chia_cold').grams, 80,
    'chia pudding carries its coconut-milk powder (80 g, not the 70 g of a water-based claim)');
  assert.strictEqual(byId('d_couscous_cold').grams, 190,
    'couscous carries the tin of tuna (190 g)');
  assert.strictEqual(byId('t_wrap_cold').portions, 2,
    'the wrap list is a two-wrap batch');
  assert.strictEqual(byId('t_bites_cold').portions, 4, 'the bites list is a four-portion batch');

  // ── 2. The closed tag vocabulary ───────────────────────────────────────
  // Suitability for an activity is NOT a tag (user request 2026-11-19: a real
  // parameter, not an ad-hoc rule per meal): it is the `bestFor` field asserted
  // below. A tag that repeated it would be a second place for the same fact.
  const ALLOWED_TAGS = ['cold-soak', 'one-pot', 'high-carb', 'quick-energy', 'one-hand', 'freeze-dried',
    'electrolyte', 'caffeine', 'sweet'];
  for (const meal of BUNDLED_MEALS) {
    for (const tag of meal.tags || []) {
      assert.ok(ALLOWED_TAGS.indexOf(tag) !== -1,
        `${meal.id}: "${tag}" is not in the closed vocabulary (${ALLOWED_TAGS.join(', ')})`);
    }
  }

  // ── 3. Temp bands are REAL GearKit keys ────────────────────────────────
  // Read from GearKit rather than copying the list: one source, and a rename
  // there fails here instead of silently emptying a shelf.
  const gearKit = fs.readFileSync(path.join(__dirname, 'GearKit.mjs'), 'utf8');
  const tempsBlock = gearKit.slice(gearKit.indexOf('var TEMPS = ['), gearKit.indexOf('var TEMP_IDX'));
  const gearKeys = [];
  // Both quote styles: GearKit's TEMPS moved to double quotes, and a parser that
  // only accepted single ones silently found ZERO bands and failed the gate with
  // a message about GearKit rather than about itself (2026-12-04).
  tempsBlock.replace(/\{\s*key:\s*['"]([a-z0-9_]+)['"]/g, (_, k) => { gearKeys.push(k); return _; });
  assert.ok(gearKeys.length >= 6, 'GearKit TEMPS was parsed (got ' + gearKeys.length + ' bands)');
  for (const meal of BUNDLED_MEALS) {
    for (const band of meal.temps || []) {
      assert.ok(gearKeys.indexOf(band) !== -1,
        `${meal.id}: temps "${band}" is not a GearKit temp key (${gearKeys.join(', ')}) — `
        + 'MealPlanner matches it exactly, so the meal would be invisible in that weather');
    }
  }

  // ── 4. Coverage floor ──────────────────────────────────────────────────
  // A slot × kind pair needs at least two meals, except trail × hot: a trail
  // snack is eaten on the move and is never cooked.
  const count = {};
  for (const meal of BUNDLED_MEALS) {
    const key = meal.slot + '×' + meal.kind;
    count[key] = (count[key] || 0) + 1;
  }
  for (const slot of MEAL_SLOTS) {
    for (const kind of ['cold', 'hot']) {
      const key = slot + '×' + kind;
      if (slot === 'trail' && kind === 'hot') {
        assert.strictEqual(count[key] || 0, 0, 'trail × hot must stay empty');
        continue;
      }
      assert.ok((count[key] || 0) >= 2,
        `${key} has ${count[key] || 0} meal(s) — a slot with one option is a slot with no choice`);
    }
  }

  // ── 5. The four meals the audit added ──────────────────────────────────
  // The floor above says "two per pair"; this says WHICH meals fill the gaps,
  // so a deletion reads as a deletion and not as a slot that was always thin.
  const added = {
    b_porridge_cup_hot: ['breakfast', 'hot'],
    d_couscous_hot: ['dinner', 'hot'],
    d_bolognese_hot: ['dinner', 'hot'],
    d_noodles_cold: ['dinner', 'cold'],
  };
  for (const id of Object.keys(added)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.strictEqual(meal.slot, added[id][0], `${id} is a ${added[id][0]}`);
    assert.strictEqual(meal.kind, added[id][1], `${id} is ${added[id][1]}`);
  }
  // 18: the two NO-COOK meals (trail mix & jerky, cheese & crackers) joined the
  // library so a trip that needs no stove and no soak has an honest option.
  // 22: four ACTIVITY meals (user request 2026-11-19: "for running you don't want
  // anything heavy or to cook … for cycling more or less the same, perhaps a big
  // break meal") — a run breakfast, two trail snacks and one ride's hot stop.
  // 29: seven ACTIVITY meals joined (user request 2026-11-19: "more special
  // meals for other activities — running, cycling"): a run\u2019s cold-soak
  // breakfast, four trail foods eaten on the move, a ride\u2019s one hot stop and a
  // run\u2019s recovery dinner.
  // 40: eleven RUNNING-FUEL meals joined (user request 2026-11-20: "add more
  // running meals"). Gels, chews, pretzels, trail mix, dried fruit, rice cakes,
  // the tortilla wrap and PB&J were already here, so these are the gaps around
  // them — a drink a run mixes itself, a natural gel, cheap sweets, savoury
  // starch for sugar fatigue, and the late-run cola.
  // 46: six CYCLING meals joined (user request 2026-11-20: "the following ones
  // are for cycling especially") — the pocket-sized solid food that survives a
  // jersey and the high-carb bottle mix for technical terrain.
  assert.strictEqual(BUNDLED_MEALS.length, 46, 'the bundled library holds 46 meals');
  const runningFuel = {
    t_diy_drink_nocook: ['trail', 'nocook'],
    t_maple_nocook: ['trail', 'nocook'],
    t_gummies_nocook: ['trail', 'nocook'],
    t_fig_bars_nocook: ['trail', 'nocook'],
    t_stroopwafel_nocook: ['trail', 'nocook'],
    t_rice_balls_nocook: ['trail', 'nocook'],
    t_potatoes_nocook: ['trail', 'nocook'],
    t_fruit_pouch_nocook: ['trail', 'nocook'],
    t_crackers_nocook: ['trail', 'nocook'],
    t_cola_nocook: ['trail', 'nocook'],
    b_banana_ricecake_nocook: ['breakfast', 'nocook'],
  };
  for (const id of Object.keys(runningFuel)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.strictEqual(meal.slot, runningFuel[id][0], `${id} is a ${runningFuel[id][0]}`);
    assert.strictEqual(meal.kind, runningFuel[id][1], `${id} is ${runningFuel[id][1]}`);
    assert.ok((meal.bestFor || []).indexOf('run') !== -1,
      `${id} states run in its bestFor list`);
  }
  // The cycling shelf: solid pocket food a bike can chew, and the bottle mix —
  // none of it advertised to a run, where the same food is the one that fails.
  const cyclingFuel = {
    t_ricecakes_bike_nocook: ['trail', 'nocook'],
    t_panini_nocook: ['trail', 'nocook'],
    t_flapjack_nocook: ['trail', 'nocook'],
    t_croissant_nocook: ['trail', 'nocook'],
    t_savory_wrap_nocook: ['trail', 'nocook'],
    t_carb_bottle_nocook: ['trail', 'nocook'],
  };
  for (const id of Object.keys(cyclingFuel)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.strictEqual(meal.slot, cyclingFuel[id][0], `${id} is a ${cyclingFuel[id][0]}`);
    assert.strictEqual(meal.kind, cyclingFuel[id][1], `${id} is ${cyclingFuel[id][1]}`);
    assert.ok((meal.bestFor || []).indexOf('bike') !== -1,
      `${id} states bike in its bestFor list`);
  }
  assert.ok(byId('t_potatoes_nocook').bestFor.indexOf('bike') !== -1,
    'the boiled potatoes suit a ride too (cycling guide), without a second copy of the recipe');

  // Salt and caffeine are TAGS (user request 2026-11-20: "we have tags if we
  // need them to"): the planner ranks on kcal, grams and temps, so a claim that
  // only the recipe prose carries is invisible to it — and to the panel's
  // trait row, which renders the vocabulary in the reader's language.
  const carryTags = {
    t_diy_drink_nocook: 'electrolyte',
    t_carb_bottle_nocook: 'electrolyte',
    t_potatoes_nocook: 'electrolyte',
    t_rice_balls_nocook: 'electrolyte',
    t_ricecakes_bike_nocook: 'electrolyte',
    t_pretzels_nocook: 'electrolyte',
    t_crackers_nocook: 'electrolyte',
    t_gummies_nocook: 'electrolyte',
    t_cola_nocook: 'caffeine',
  };
  for (const id of Object.keys(carryTags)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.ok((meal.tags || []).indexOf(carryTags[id]) !== -1,
      `${id} states its ${carryTags[id]} claim as a tag, not only in prose`);
  }
  const activitySlotMeals = {
    b_muesli_cold: ['breakfast', 'cold', 'run'],
    t_gels_nocook: ['trail', 'nocook', 'run'],
    t_pretzels_nocook: ['trail', 'nocook', 'bike'],
    t_pbj_nocook: ['trail', 'nocook', 'bike'],
    t_fruitcake_nocook: ['trail', 'nocook', 'run'],
    d_mash_hot: ['dinner', 'hot', 'bike'],
    d_recovery_nocook: ['dinner', 'nocook', 'run'],
  };
  for (const id of Object.keys(activitySlotMeals)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.strictEqual(meal.slot, activitySlotMeals[id][0], `${id} is a ${activitySlotMeals[id][0]}`);
    assert.strictEqual(meal.kind, activitySlotMeals[id][1], `${id} is ${activitySlotMeals[id][1]}`);
    assert.ok((meal.bestFor || []).indexOf(activitySlotMeals[id][2]) !== -1,
      `${id} states ${activitySlotMeals[id][2]} in its bestFor list`);
  }
  const activityMeals = {
    b_bar_nocook: ['breakfast', 'nocook', 'run'],
    t_chews_nocook: ['trail', 'nocook', 'run'],
    t_dried_fruit: ['trail', 'nocook', 'run'],
    d_couscous_cup_hot: ['dinner', 'hot', 'bike'],
  };
  for (const id of Object.keys(activityMeals)) {
    const meal = byId(id);
    assert.ok(meal, `${id} is in the bundled library`);
    assert.strictEqual(meal.slot, activityMeals[id][0], `${id} is a ${activityMeals[id][0]}`);
    assert.strictEqual(meal.kind, activityMeals[id][1], `${id} is ${activityMeals[id][1]}`);
    assert.ok((meal.bestFor || []).indexOf(activityMeals[id][2]) !== -1,
      `${id} states ${activityMeals[id][2]} in its bestFor list`);
  }

  // ── 5b. `bestFor` is a closed, honest vocabulary ──────────────────────
  // Every bundled meal states the activities it suits, and every value is one
  // of MEAL_ACTIVITY_KINDS: `MealPlanner.suitabilityFor` filters autofill on
  // this field, so a typo would quietly make a meal unusable on every trip.
  for (const meal of BUNDLED_MEALS) {
    assert.ok(Array.isArray(meal.bestFor), `${meal.id} states the activities it suits`);
    for (const kind of meal.bestFor) {
      assert.ok(MEAL_ACTIVITY_KINDS.indexOf(kind) !== -1,
        `${meal.id}: "${kind}" is not an activity kind (${MEAL_ACTIVITY_KINDS.join(', ')})`);
    }
  }
  // The soup that started this: a hot sit-down breakfast does not claim a run.
  assert.deepStrictEqual(byId('b_noodle_hot').bestFor, ['hike', 'walk'],
    'the noodle soup names the activities it suits (a sit-down hot breakfast, not a run)');
  assert.ok(byId('t_gels_nocook').bestFor.indexOf('run') !== -1 && byId('t_gels_nocook').tags.indexOf('run') === -1,
    'activity suitability lives in bestFor, never in a tag');

  // ── 6. The weight band is DERIVED, never stored ─────
  // A stored band (the retired `ultra` tag) goes stale the moment the weight
  // changes; this one cannot, and every bundled meal gets a band at all.
  assert.strictEqual(weightBand(45), 'ultra', '45 g is ultra light');
  assert.strictEqual(weightBand(60), 'ultra', 'the 60 g edge is still ultra light');
  assert.strictEqual(weightBand(61), 'light', '61 g is light');
  assert.strictEqual(weightBand(100), 'light', 'the 100 g edge is still light');
  assert.strictEqual(weightBand(140), 'standard', 'the 140 g edge is standard');
  assert.strictEqual(weightBand(141), 'heavy', '141 g is heavy');
  assert.strictEqual(weightBand(0), '', 'no weight, no band — never a guessed one');
  assert.strictEqual(weightBand('nonsense'), '', 'and a non-number is not a band either');
  for (const meal of BUNDLED_MEALS) {
    assert.ok(weightBand(meal.grams) !== '', `${meal.id} has a band (${meal.grams} g)`);
    assert.ok((meal.tags || []).indexOf('ultra') === -1,
      `${meal.id}: the band is derived — \`ultra\` must not be stored as a tag`);
  }

  // ── 6. `prep` matches what the RECIPE asks you to do ─────────────────
  // Catalogue audit 2026-12-04: `prep` defaults to `ready` when absent, and
  // `ready` is the planner's "open it and eat it". Four entries described work
  // their own steps require and declared none, so the fill offered night-before
  // and kitchen food as if it were an energy gel.
  const prepOf = (id) => byId(id).prep;
  assert.strictEqual(prepOf('b_oats_cold'), 'soak',
    'overnight oats are mixed the night before — a soak, not a ready breakfast');
  assert.strictEqual(prepOf('b_chia_cold'), 'soak',
    'the chia pudding rests ten minutes before it is edible');
  assert.strictEqual(prepOf('t_bites_cold'), 'home',
    'date bites are blitzed and rolled at home');
  assert.strictEqual(prepOf('t_ricecakes_bike_nocook'), 'home',
    'sticky rice cakes are cooked, pressed and cut at home');
  // The other side of the same line, so a later sweep cannot over-declare:
  // assembling a sandwich WHILE PACKING is not kitchen work. Marking these
  // `home` would take the one-hand ride food off every day ride.
  for (const id of ['t_pbj_nocook', 't_savory_wrap_nocook', 't_panini_nocook',
    't_crackers_nocook', 't_cheese_crackers']) {
    assert.strictEqual(prepOf(id), undefined,
      `${id} is assembled while packing, so it states no prep and derives ${mealPrep(byId(id))}`);
  }
  // And the generic half: a COLD meal whose own steps leave it overnight is a
  // soak, whatever its tags say. This is the assertion that would have caught
  // the overnight oats (`cold`, no `cold-soak` tag, therefore `ready`).
  for (const meal of BUNDLED_MEALS) {
    if (meal.kind !== 'cold') continue;
    const steps = ((meal.en && meal.en.steps) || []).join(' ');
    if (!/overnight|the night before/i.test(steps)) continue;
    assert.strictEqual(mealPrep(meal), 'soak',
      `${meal.id}: a cold meal left overnight is a soak, not a ready meal`);
  }

  console.log('✓ MealCatalog: carried weight, tag vocabulary, temp bands and coverage all hold');
})().catch((err) => {
  console.error('✗ MealCatalog: ' + (err && err.message));
  process.exit(1);
});
