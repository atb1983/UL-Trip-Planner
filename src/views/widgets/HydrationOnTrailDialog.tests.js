/**
 * HydrationOnTrailDialog.tests.js — the On-trail dialog's own rules.
 *
 * The dialog is a READER of the planner's row list and the consumption store;
 * what it owns, and what this suite pins, is: the litres a row's name states,
 * the grouping the plan uses, the two limit bars' arithmetic, and the markup
 * contract (one press per row, a guide door only on a meal, escaped names).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  onTrailBodyHtml, onTrailLegNoteHtml, onTrailGuideHtml, onTrailNotStartedHtml, onTrailGroups, onTrailTotals, onTrailLitres,
  onTrailCategory, onTrailCss, todayISO, onTrailPartAmounts, sumRowLitres,
  onTrailUnits, onTrailUnitAmounts, onTrailRowUnits, sumRowUnits, onTrailTripTotals, onTrailTripHtml,
  toggleOnTrailUnitsRow, toggleOnTrailItem, onTrailGrams, onTrailGramAmounts, sumRowGrams, logOnTrailGrams, onTrailCustomGrams,
  onTrailCustomMl, onTrailDayKeyFor, logOnTrailPart, logOnTrailUnits,
  logOnTrailRefill, logOnTrailUse,
  onTrailSupply, onTrailSupplyHtml, onTrailSupplyReplyText, sumLedgerMl,
  openOnTrailDialog, onTrailQuickAmounts, onTrailCardSummary,
} from './HydrationOnTrailDialog.mjs';

const ITEMS = [
  { name: 'Water Carry 0.4L', category: 'water', isMeal: false },
  { name: 'Water Carry 0.8L', category: 'water', isMeal: false },
  { name: 'Oats & nuts <b>bold</b>', category: 'meals', isMeal: true },
  { name: 'Electrolyte Tabs', category: 'electrolytes', isMeal: false },
];

// User request 2026-12-03: "in water it should allow to log partially water
// portions. in this case it would be 400 ml for instance". The chips offered
// the bottle's own quarter and half; a 400 ml drink out of a litre is neither.
test('a water row takes any typed amount, not only its fractions', () => {
  assert.equal(onTrailCustomMl(400, 1000), 400, '400 ml out of a litre is a real part');
  assert.equal(onTrailCustomMl('350', 1000), 350, 'a typed string is read as a number');
  assert.equal(onTrailCustomMl('0,4', 1000), 0, 'a decimal comma is not a millilitre count');
  assert.equal(onTrailCustomMl(0, 1000), 0, 'nothing typed logs nothing');
  assert.equal(onTrailCustomMl('abc', 1000), 0, 'text logs nothing');
  assert.equal(onTrailCustomMl(900, 400), 400, 'a part never exceeds the whole bottle');
  assert.equal(onTrailCustomMl(400, 0), 0, 'a row that holds nothing logs nothing');

  // NO TYPED AMOUNT ANY MORE (user request 2026-12-12: "don't need manual
  // entering amounts — fill the available width with suggested amounts"). The
  // open bottle row states every suggestion as one press: the negative ones
  // take water OUT, the positive ones put it back IN.
  const html = onTrailBodyHtml(ITEMS, {}, { openPart: 'Water Carry 0.4L' });
  assert.doesNotMatch(html, /data-htot-ml-input="Water Carry 0\.4L"/,
    'the open water row offers no millilitre field');
  assert.doesNotMatch(html, /data-htot-ml-go=/, 'and no press that would log a typed amount');
  // THREE PRESSES, NOT SIX (user request 2026-12-12: "condense it"): one usual
  // drink, the whole bottle, one refill.
  assert.match(html, /data-htot-use="500"/, 'it offers the usual drink');
  assert.match(html, /htot-ml-chip--out/, 'tinted as use');
  assert.match(html, /data-htot-refill="500"/, 'and the positive ones');
  assert.match(html, /htot-ml-chip--in/, 'tinted as refill');
  assert.match(html, /htot-partrow-sep/, 'with the divider between the two groups');
});

// User request 2026-12-06 (build step 1): the water card's resupply row opens
// this ledger "focused on that leg with its shortfall". The ledger logs the
// DAY, so the leg is stated as the reason the reader is here — the same figures
// the row carried, never a trip total re-derived at press time.
test('a resupply row opens the ledger with its leg and that leg’s shortfall', () => {
  const leg = { leg: 2, days: 3, stop: 'Refugio', waterShortfallL: 2.2, foodShortfallKg: 0.4 };
  const html = onTrailBodyHtml(ITEMS, {}, { leg: leg });
  assert.match(html, /data-htot-legnote="1"/, 'the leg is stated above the day’s rows');
  assert.match(html, /Leg 2/, 'the leg number');
  assert.match(html, /3 d to Refugio/, 'how long it runs and the stop it ends at');
  assert.match(html, /2\.2L water/);
  assert.match(html, /0\.40kg food/);

  // A leg with nothing short states no banner — a warning about nothing is not
  // a state this ledger has. A leg with no tagged stop still says its shortfall.
  assert.doesNotMatch(onTrailBodyHtml(ITEMS, {}, { leg: { leg: 1, days: 1 } }), /data-htot-legnote/);
  assert.doesNotMatch(onTrailBodyHtml(ITEMS, {}, {}), /data-htot-legnote/);
  assert.match(onTrailBodyHtml(ITEMS, {}, { leg: { leg: 4, days: 0.5, waterShortfallL: 1 } }),
    /Leg 4[\s\S]*gather/);

  // The stop comes from the plan (user data): it is TEXT, escaped once.
  const hostile = onTrailLegNoteHtml({ leg: 1, days: 1, stop: '<img src=x>', waterShortfallL: 1 });
  assert.doesNotMatch(hostile, /<img/);
  assert.match(hostile, /&lt;img/);
});

test('a row states its litres, never its share of a budget', () => {
  assert.equal(onTrailLitres('Water Carry 0.4L'), 0.4);
  assert.equal(onTrailLitres('Water 1,5 l'), 1.5);
  assert.equal(onTrailLitres('500ml bottle'), 0.5);
  assert.equal(onTrailLitres('Electrolyte Tabs'), 0, 'a row with no volume invents none');
  assert.equal(onTrailLitres(''), 0);
});

test('rows are grouped the way the planner files them', () => {
  const groups = onTrailGroups(ITEMS);
  assert.equal(groups.water.length, 2);
  assert.equal(groups.meals.length, 1);
  assert.equal(groups.electrolytes.length, 1);
  // A row that arrives without a category falls back to its name, and a meal
  // is a meal whatever its name says.
  assert.equal(onTrailCategory({ name: 'Water Carry 1L' }), 'water');
  assert.equal(onTrailCategory({ name: 'Electrolyte Tabs' }), 'electrolytes');
  assert.equal(onTrailCategory({ name: 'Anything', isMeal: true }), 'meals');
});

test('the bars count only what is stated and only what is logged', () => {
  const totals = onTrailTotals(ITEMS, { 'Water Carry 0.4L': true, 'Oats & nuts <b>bold</b>': true });
  assert.equal(totals.waterTotalL, 1.2);
  assert.equal(totals.waterLoggedL, 0.4);
  assert.equal(totals.mealsTotal, 1);
  assert.equal(totals.mealsLogged, 1);
  assert.equal(totals.logged, 2);
  assert.equal(totals.total, 4);
  // Nothing logged: the bars say zero, and no row is counted as eaten.
  const none = onTrailTotals(ITEMS, {});
  assert.equal(none.waterLoggedL, 0);
  assert.equal(none.logged, 0);
});

// THE PET'S SUPPLY IS ITS OWN (user report 2026-12-13: a "Feed your pet" row
// stated the walker's "3 of 3 meals left · 2,090 kcal left"). Pet rows are
// counted apart, and they are never folded into the human pair.
test('the animals\u2019 food is counted apart from the walker\u2019s', () => {
  const items = [
    { name: 'Porridge', category: 'meals', isMeal: true, kcal: 300, qty: 1 },
    { name: 'Trail mix', category: 'meals', isMeal: true, kcal: 500, qty: 1 },
    { name: 'Pet Food 0.02kg', category: 'food', kcal: 90, qty: 3 },
  ];
  const plan = onTrailTotals(items, {});
  assert.equal(plan.mealsTotal, 2, 'the walker\u2019s own meals are the human pair');
  assert.equal(plan.kcalTotal, 800, 'and their energy is the human figure');
  assert.equal(plan.petMealsTotal, 3, 'the pet\u2019s servings are counted on their own');
  assert.equal(plan.petKcalTotal, 270, 'and its energy too');
  const eaten = onTrailTotals(items, { 'Pet Food 0.02kg': true });
  assert.equal(eaten.petMealsLogged, 3, 'a ticked pet row spends the pet\u2019s servings');
  assert.equal(eaten.petKcalLogged, 270, 'and its energy');
  assert.equal(eaten.mealsLogged, 0, 'while the walker\u2019s meals stay untouched');
});

// User request 2026-12-02: on trail the card states the kcals still available,
// and that figure moves when a meal is logged. The energy rides the row's own
// serving kcal × its unit count, so two servings eaten cost two servings.
test('the totals carry energy, and a logged meal spends it', () => {
  const items = [
    { name: 'Muesli', category: 'meals', isMeal: true, kcal: 620, qty: 2 },
    { name: 'Oats', category: 'meals', isMeal: true, kcal: 400, qty: 1 },
    { name: 'Water Carry 0.4L', category: 'water', isMeal: false }
  ];
  const plan = onTrailTotals(items, {});
  assert.equal(plan.kcalTotal, 1640, 'the plan states every picked serving');
  assert.equal(plan.kcalLogged, 0, 'nothing eaten yet');
  const eaten = onTrailTotals(items, { Muesli: true });
  assert.equal(eaten.kcalLogged, 1240, 'a ticked two-serving meal spends both servings');
  assert.equal(eaten.mealsLogged, 1, 'and counts as one meal');
  // A row with no kcal figure (a pack line) contributes none — unknown is not
  // zero energy, and the card falls back to the plan's own total for those.
  const plain = onTrailTotals([{ name: 'Trail mix', category: 'meals', isMeal: true }], {});
  assert.equal(plain.kcalTotal, 0);
  assert.equal(plain.kcalLogged, 0);
});

test('every row is one press, and a state is spoken, not coloured', () => {
  const html = onTrailBodyHtml(ITEMS, { 'Water Carry 0.4L': true });
  // THE WATER LIVES IN ITS CARD (user request 2026-12-12: "combine them because
  // we only change the water supply itself"). The two bottles in ITEMS are not
  // listed again: the card owns the one tick, and each other row is one press.
  assert.equal((html.match(/data-htot-log="/g) || []).length, 2,
    'one log button per listed row — the water card is not a list');
  // ONE TICK, ON THE CARRY (user request 2026-12-12): the second bottle is a
  // share of the same bag, so it owns no tick of its own.
  assert.equal(html.indexOf('htot-supply-check'), -1, 'the card carries no tick');
  assert.equal((html.match(/data-htot-cook="/g) || []).length, 1,
    'only a meal carries the step-by-step door');
  assert.ok(/data-htot-cook="Oats &amp; nuts &lt;b&gt;bold&lt;\/b&gt;"/.test(html),
    'the meal door names the meal, escaped');
  assert.ok(html.indexOf('<b>bold</b>') === -1, 'a meal name is text, never markup');
  // The guide door is a STROKE glyph now (user report 2026-12-04: it rendered
  // as the literal text "U0001F463"): the shell's footprints, not an emoji.
  assert.ok(/data-htot-cook="[^"]*"[^>]*>[\s\S]{0,40}<span class="htot-cook-ico" aria-hidden="true"><svg class="ul-ico-svg"/.test(html),
    'the step-by-step door carries a stroke svg');
  assert.ok(html.indexOf('\u{1F463}') === -1, 'and no footprint emoji remains');
});

test('each row opens on its own mark, not a bare name', () => {
  // User report 2026-11-22: "we are missing the emojis of the meals and water
  // elements". The list stated names only, so a bottle, a pouch and a tab all
  // read as the same grey sentence while every other surface opened its rows on
  // the item's own emoji.
  const items = [
    { name: 'Water Carry 2.7L', category: 'water' },
    { name: 'Trail mix & jerky', category: 'meals', isMeal: true, icon: '🥜' },
    { name: 'Pet Food 0.11kg', category: 'food' },
    { name: 'Electrolyte Tabs x5', category: 'electrolytes' },
  ];
  const html = onTrailBodyHtml(items, {});
  // ONE BOTTLE, ONE COMPONENT (user request 2026-12-04): a lone water row is
  // folded into the water card, so its mark is the card's head, not a row's.
  assert.ok(/class="htot-supply-head"><span aria-hidden="true">💧<\/span>/.test(html),
    'the single bottle opens the water card on the drop');
  assert.ok(/class="htot-row-ico" aria-hidden="true">🥜<\/span>/.test(html),
    'a meal carries its own emoji');
  assert.ok(/class="htot-row-ico" aria-hidden="true">🥫<\/span>/.test(html),
    'a category without its own icon falls back to its group mark');
  assert.ok(/class="htot-row-ico" aria-hidden="true">⚡<\/span>/.test(html),
    'and so does a counted row');
  assert.equal((html.match(/class="htot-row-ico"/g) || []).length, 3,
    'every LISTED row opens on a mark — none is left bare');
  assert.ok(html.indexOf('aria-label="Log Trail mix &amp; jerky as consumed today"') !== -1,
    'the mark stays decorative: the button already names the item');
  assert.ok(/\.htot-row-ico\{flex:0 0 auto/.test(onTrailCss()),
    'and the mark has its own rule rather than borrowing the name cell');
});

test('a door can name a block instead of a single row', () => {
  // User request 2026-11-22: water and resupply rows open the same door, but a
  // water row names no single item — so it names its BLOCK and the dialog rings
  // that. One visual language for "this is the part you asked for".
  const css = onTrailCss();
  assert.ok(/\.htot-group\.is-focus,\.htot-supply\.is-focus\{/.test(css),
    'a named block is ringed like a named row');
  // The water rows live INSIDE the water card (user request 2026-12-03: the
  // list and the card stated the same litres twice), so the card is the block
  // a drink row names — still ringed by the same `.is-focus` rule.
  const html = onTrailBodyHtml(ITEMS, {});
  assert.ok(/data-htot-supply="1"/.test(html),
    'the water card is the block a drink row names');
  assert.equal(html.indexOf('data-htot-group="water"'), -1,
    'and the list no longer repeats the water in a second block');
});

test('a weighed row reads its portion in grams and offers half of it', () => {
  // User request 2026-12-04: a pet-food row ("Pet Food 0.04kg") could only be
  // logged whole — it is neither a bottle nor a count, so its part is grams.
  assert.equal(onTrailGrams('Pet Food 0.04kg'), 40, 'kg becomes grams');
  assert.equal(onTrailGrams('Oats 120 g'), 120, 'g stays grams');
  assert.equal(onTrailGrams('Pet Water 0.2L'), 0, 'a litre states no mass');
  assert.equal(onTrailGrams('Electrolyte Tabs x2'), 0, 'a count states no mass');
  assert.deepEqual(onTrailGramAmounts(40), [10, 20], 'a quarter and a half are the quick parts');
  assert.deepEqual(onTrailGramAmounts(4), [2], 'a tiny portion offers only its half, no quarter');
  assert.deepEqual(onTrailGramAmounts(1), [], 'a single gram has no part at all');
  assert.equal(onTrailCustomGrams('25', 40), 25, 'a typed weight is real');
  assert.equal(onTrailCustomGrams('99', 40), 40, 'and is capped at what is left');
  assert.equal(onTrailCustomGrams('', 40), 0, 'an empty field logs nothing');

  const rows = [{ name: 'Pet Food 0.04kg', category: 'food' }];
  const closed = onTrailBodyHtml(rows, {});
  assert.equal(closed.indexOf('data-htot-part'), -1, 'no part button on a row');
  const open = onTrailBodyHtml(rows, {}, { openPart: 'Pet Food 0.04kg' });
  assert.ok(/data-htot-g-input="Pet Food 0.04kg"/.test(open), 'and a grams field');
  assert.ok(/data-htot-gram-chip="Pet Food 0.04kg"[^>]*>20 g</.test(open),
    'with half the portion as a chip');
  assert.ok(/data-htot-g-go="Pet Food 0.04kg"/.test(open), 'and a Log press');
  const part = onTrailBodyHtml(rows, {}, { grams: { 'Pet Food 0.04kg': 20 } });
  assert.ok(/data-htot-prog="Pet Food 0.04kg"[^>]*>20 \/ 40 g</.test(part),
    'half eaten states its grams');
  assert.equal(/data-htot-log="Pet Food 0.04kg"[^>]*aria-pressed="true"/.test(part), false,
    'and half is not a finished portion');
  const full = onTrailBodyHtml(rows, {}, { grams: { 'Pet Food 0.04kg': 40 } });
  assert.ok(/data-htot-log="Pet Food 0.04kg"[^>]*aria-pressed="true"/.test(full),
    'the whole portion completes the row');
  // Only this surface's entries, and only this row's, count.
  const entries = [
    { source: 'onTrail', label: 'Pet Food 0.04kg', grams: 20 },
    { source: 'elsewhere', label: 'Pet Food 0.04kg', grams: 20 },
  ];
  assert.equal(sumRowGrams(entries, 'Pet Food 0.04kg'), 20, 'the row\u2019s own grams only');
});

test('a weighed row logs its grams to the intake log as food', () => {
  const prevWindow = globalThis.window;
  const entries = [];
  const store = { td_shell_designer_draft: JSON.stringify({ startDate: '2026-12-03' }) };
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: () => {},
    },
    JournalService: {
      readIntake: () => entries.slice(),
      appendIntake: (e) => { entries.push(e); return e; },
      removeIntake: () => 0,
    },
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([{ name: 'Pet Food 0.04kg', category: 'food' }]),
    },
  };
  try {
    logOnTrailGrams('Pet Food 0.04kg', 20, '2026-12-04');
  } finally {
    globalThis.window = prevWindow;
  }
  assert.equal(entries.length, 1, 'one entry for one part');
  assert.equal(entries[0].kind, 'food', 'the log keeps mass on a food entry');
  assert.equal(entries[0].grams, 20, 'and carries the grams eaten');
  assert.equal(entries[0].label, 'Pet Food 0.04kg', 'attributed to the row it came from');
});

test('a plain row\u2019s press lands even when the store refuses the write', () => {
  // User report 2026-12-04: "I click here, I see a toast, but nothing happens" —
  // the press went through the consumption store, the store refused the write
  // (quota, read-only storage) and the row was read back from the same store, so
  // it stayed unticked while the toast said it had landed.
  const prevWindow = globalThis.window;
  const doc = {};
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(doc, k) ? doc[k] : null),
      setItem: (k, v) => { doc[k] = String(v); },
      removeItem: () => {},
    },
    hnpConsumptionStore: {
      toggleConsumption: () => undefined, // storage would not hold it
      getConsumption: () => ({}),
    },
    JournalService: { readIntake: () => [], appendIntake: () => {}, removeIntake: () => 0 },
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([{ name: 'Granola bar & dried fruit', category: 'meals', isMeal: true }]),
    },
  };
  let nowOn;
  try {
    nowOn = toggleOnTrailItem('Granola bar & dried fruit', '2026-12-04');
  } finally {
    globalThis.window = prevWindow;
  }
  assert.equal(nowOn, true, 'the press answers with what it stored');
  const written = JSON.parse(doc.td_hnp_consumption_state || '{}');
  assert.equal(written['2026-12-04'] && written['2026-12-04']['Granola bar & dried fruit'], true,
    'and the flag is in the plain document the readers merge in');

  // The row itself, with that state, is pressed.
  const items = [{ name: 'Granola bar & dried fruit', category: 'meals', isMeal: true }];
  const html = onTrailBodyHtml(items, { 'Granola bar & dried fruit': true });
  assert.ok(/data-htot-log="Granola bar &amp; dried fruit"[^>]*aria-pressed="true"/.test(html),
    'the row reads as logged (got ' + html.slice(0, 300) + ')');
  // ...and a flag keyed with different case or padding is still this row.
  const loose = onTrailBodyHtml(items, { ' granola bar & dried fruit ': true });
  assert.ok(/data-htot-log="Granola bar &amp; dried fruit"[^>]*aria-pressed="true"/.test(loose),
    'a re-keyed flag still ticks its row');

  // A store that ACCEPTED the press but whose read has not caught up yet must not
  // untick the row it just ticked either.
  const prev2 = globalThis.window;
  const doc2 = {};
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(doc2, k) ? doc2[k] : null),
      setItem: (k, v) => { doc2[k] = String(v); },
      removeItem: () => {},
    },
    hnpConsumptionStore: {
      toggleConsumption: () => true,
      getConsumption: () => ({}), // still the old map
    },
    JournalService: { readIntake: () => [] },
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([{ name: 'Granola bar & dried fruit', category: 'meals', isMeal: true }]),
    },
  };
  let lagged;
  try {
    lagged = toggleOnTrailItem('Granola bar & dried fruit', '2026-12-04');
  } finally {
    globalThis.window = prev2;
  }
  assert.equal(lagged, true, 'a lagging read does not turn the accepted press into a removal');
  const written2 = JSON.parse(doc2.td_hnp_consumption_state || '{}');
  assert.equal(written2['2026-12-04'] && written2['2026-12-04']['Granola bar & dried fruit'], true,
    'and the flag is on the document the next paint reads');
});

test('one press logs one serving, not the whole pick', () => {
  // User request 2026-12-04: "we don't eat both at the same time". A pick of
  // two used to be written whole by one press, so the row could only ever read
  // 0 / 2 or 2 / 2; the press now takes one serving and the row states what is
  // left.
  const prevWindow = globalThis.window;
  const entries = [];
  const store = { td_shell_designer_draft: JSON.stringify({ startDate: '2026-12-03' }) };
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: () => {},
    },
    JournalService: {
      readIntake: () => entries.slice(),
      appendIntake: (e) => { entries.push(e); return e; },
      removeIntake: () => 0,
    },
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([{ name: 'Trail mix & jerky', category: 'meals', isMeal: true, qty: 2 }]),
    },
  };
  try {
    toggleOnTrailUnitsRow('Trail mix & jerky', '2026-12-04');
  } finally {
    globalThis.window = prevWindow;
  }
  assert.equal(entries.length, 1, 'one press writes one entry');
  assert.equal(entries[0].units, 1, 'and it takes ONE serving of the pick of two');
});

test('the supply bar moves for a day carried by the plan, and undos are icons', () => {
  // User report 2026-12-04: "the progress bar doesn't work" — a day whose water
  // rides the plan's carry has no water row, so the drunk fraction was 0/0 and
  // the bar sat empty beside "0.7 L left".
  const planOnly = onTrailSupplyHtml(
    { totalL: 1.2, leftL: 0.7, refillL: 0.5, usedL: 0.8, refillMl: 500 }, '', 0, 0);
  // The bar states what has GONE, and its name states what is left (the bar
  // read the log before, which said 0% over a full pack).
  assert.ok(/--htot-pct:4[12]/.test(planOnly),
    'the bar states what has gone (got ' + planOnly.slice(0, 400) + ')');
  assert.ok(/aria-label="0\.7 of 1\.2 L left/.test(planOnly),
    'and names what is still in the pack');
  // "(42%)" said nothing about which way the figure went; the word does.
  assert.ok(/left in the water you carry — 42% drunk/.test(planOnly),
    'and its label says which way round it is — ' + planOnly.slice(0, 500));
  // Two full-width undo bars took more room than the presses they undo.
  // …and the card carries NO undo row at all (user request 2026-12-04:
  // "remove [the two undo buttons]").
  assert.equal(planOnly.indexOf('data-htot-refill-undo'), -1, 'no refill undo on the card');
  assert.equal(planOnly.indexOf('data-htot-use-undo'), -1, 'and no drink undo either');
  // A day carried by its own rows keeps the logged-of-carried reading.
  const withRows = onTrailSupplyHtml(
    { totalL: 1.2, leftL: 0.8, refillL: 0, usedL: 0, refillMl: 0 }, '', 1.2, 0.4);
  assert.ok(/--htot-pct:33%/.test(withRows), 'a bottle\u2019s day states the drunk third');
});

test('the log card scrolls inside a viewport-capped dialog', () => {
  // User request 2026-12-04: "we need some scroll view". The compact confirm
  // card had no height cap, so the log ran off a phone screen with its Done
  // button and no way to reach either.
  const css = onTrailCss();
  assert.ok(/\.gconfirm-card:has\(\.htot\)\{[^}]*max-height:calc\(100dvh - 32px\)[^}]*overflow-y:auto/.test(css),
    'the card is capped to the viewport and scrolls (got ' + css.slice(0, 300) + ')');
  assert.ok(/\.gconfirm-card:has\(\.htot\) \.htot\{[^}]*max-height:none/.test(css),
    'and the list gives its inner scroll window up, so there is one scrollbar');
});

test('a consumed row is struck out, and the press answers with a toast', () => {
  // User request 2026-12-04: "tapping here should remove or at least strike out
  // this — strike out is a better option", and the reply is a toast instead of
  // a line under the list.
  const css = onTrailCss();
  assert.ok(/\.htot-log\[aria-pressed="true"\] \.htot-name\{[^}]*text-decoration:line-through/.test(css),
    'a logged row strikes its name through (got ' + css.slice(0, 200) + ')');
  const src = fs.readFileSync(new URL('./HydrationOnTrailDialog.mjs', import.meta.url), 'utf8');
  assert.ok(/globalShowToast\(msg, kind \|\| 'success'\)/.test(src),
    'the press answers with a toast');
  assert.ok(/NC\.playSound\('eat'\)/.test(src),
    'and a logged meal plays its own eating sound');
});

test('a meal whose emoji only the library states still shows it', () => {
  const prev = globalThis.window;
  globalThis.window = {
    MealLibrary: { listLibrary: () => ([{ id: 'm1', name: 'Noodle soup, miso style', icon: '🍜' }]) },
  };
  try {
    const html = onTrailBodyHtml([{ name: 'Noodle soup, miso style', category: 'meals', isMeal: true }], {});
    assert.ok(html.indexOf('🍜') !== -1,
      'a pick written before the icon travelled is still drawn with its meal emoji');
  } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
});

test('the dialog states the log against the plan in words', () => {
  // ONE water surface (user request 2026-12-03: "it shows duplicated info"):
  // the card states the plan's own litres once, and the count pill states how
  // many rows are done — the second pair of bars that repeated both is gone.
  const html = onTrailBodyHtml(ITEMS, { 'Water Carry 0.4L': true });
  assert.equal(html.indexOf('data-htot-limit='), -1,
    'the plan bars are gone — the water card and the group counts state them');
  assert.ok(/data-htot-supply="1"/.test(html), 'the water card is the water half');
  // AVAILABLE / TOTAL (user request 2026-12-12: "it should say 0.6 available /
  // 0.7L total"): 0.4 L of a 1.2 L pack is drunk, so 0.8 L is left.
  assert.ok(html.indexOf('0.8 available / 1.2 L planned') !== -1
    || html.indexOf('0.8 / 1.2 L') !== -1, 'and it states available against carried');
  assert.ok(/class="htot-supply-val[^"]*">0\.8 (available \/ 1\.2 L planned|\/ 1\.2 L)</.test(html),
    'as the card\u2019s one value, in words a reader can hear');
  // THE DAY HEAD STATES NO RUNNING TOTAL (user request 2026-12-04: "remove [the]
  // '0 of 4 logged'"): each group states its own count and every row its state.
  assert.equal(html.indexOf('data-htot-count'), -1, 'no count beside the day');
  assert.equal(html.indexOf(' logged'), -1, 'and no sentence restating it');
  assert.ok(html.indexOf('>0 of 1 eaten<') !== -1, 'each group states its own done count');
});

test('a day with no water row states the plan carry, never a measured zero', () => {
  // User report 2026-12-04: "why does it say 0L left? when we have 1.2L packed?"
  // The rows are how this dialog knows a day's water, and a surface where the
  // planner refuses a plan has none — the block then printed "0 L left" beside
  // a pack holding 1,2 L. The plan's own carry answers instead, and a block with
  // nothing to state is not drawn at all.
  const mealOnly = [{ name: 'Trail mix', category: 'meals', isMeal: true }];
  const carried = onTrailSupply(mealOnly, {}, {}, [], 1.2);
  assert.equal(carried.totalL, 1.2, 'the plan carry is the supply');
  assert.equal(carried.leftL, 1.2, 'and all of it is still in the pack');
  // THE PLAN'S BAG WINS (user report 2026-12-12: the pack read "2,7 L of 2,7 L"
  // over a 0.7 L plan, because the cook and pet shares were summed in again).
  const planWins = onTrailSupply(ITEMS, {}, {}, [], 9.9);
  assert.equal(planWins.totalL, 9.9, 'the plan states the bag, not the shares');
  const html = onTrailBodyHtml(mealOnly, {}, { supply: carried });
  assert.equal(html.indexOf('0 L left'), -1, 'no zero the dialog did not measure');
  assert.ok(/class="htot-supply-val[^"]*">(1\.2 L left|1\.2 available)/.test(html),
    'the pack figure is stated');
  assert.ok(/data-htot-supply="1"/.test(html), 'with its block');
  const none = onTrailSupply([], {}, {}, [], 0);
  assert.equal(onTrailSupplyHtml(none, '', 0, 0), '',
    'a block with nothing to state is not drawn');
});

test('a meal picked twice states how many, and a done row wears a stroke tick', () => {
  // User request 2026-12-04: "do we support multi units? perhaps we packed 2
  // chocolate milk & dried banana, it doesn't say how many".
  const rows = [{ name: 'Chocolate milk & dried banana', category: 'meals', isMeal: true, qty: 2 }];
  const planned = onTrailBodyHtml(rows, {}, {});
  assert.ok(/data-htot-log="Chocolate milk &amp; dried banana"[^>]*aria-pressed="false"/.test(planned));
  assert.ok(/class="htot-qty"[^>]*>\u00d72</.test(planned), 'the pick count rides the row');
  // One serving logged: the pill states WHAT IS LEFT (user request 2026-12-04:
  // "it should say 1/2 remaining — we don't eat both at the same time").
  const part = onTrailBodyHtml(rows, {}, { units: { 'Chocolate milk & dried banana': 1 } });
  assert.ok(/data-htot-prog="Chocolate milk &amp; dried banana"[^>]*>1 left</.test(part),
    'a logged serving leaves one to eat (got ' + part.slice(0, 200) + ')');
  assert.equal(/class="htot-qty"/.test(part), false, 'and the badge steps aside');
  // The consume mark is the shell's STROKE tick, not the \u2713 character.
  const done = onTrailBodyHtml(rows, { 'Chocolate milk & dried banana': true }, {});
  assert.ok(/aria-pressed="true"[^>]*><span class="htot-tick" aria-hidden="true"><svg class="ul-ico-svg"/.test(done),
    'the consume mark is a stroke svg');
  assert.equal(/class="htot-tick" aria-hidden="true">\u2713</.test(done), false,
    'and no check character sits in the circle');
});

test('a water row states what it has against what it holds, and offers its parts', () => {
  const row = { name: 'Water Carry 0.4L', category: 'water' };
  const html = onTrailBodyHtml([row], {}, { progress: { 'Water Carry 0.4L': 0.2 }, openPart: 'Water Carry 0.4L' });
  assert.ok(/class="htot-supply-val[^"]*">0\.2 \/ 0\.4 L</.test(html),
    'the card states the part inside the whole');
  assert.equal(html.indexOf('htot-supply-check'), -1, 'the card carries no tick');
  // The parts door is the AMOUNTS ROW now (user request 2026-12-12): the card
  // offers the part as a chip instead of a button that opened a field.
  assert.ok(/data-htot-use="500"/.test(html), 'the card offers the usual drink as a press');
  assert.ok(/data-htot-use="500"/.test(html) && /data-htot-use="400"/.test(html),
    'and it offers the usual drink and the whole row');
  assert.ok(/data-htot-refill="500"/.test(html),
    'and to restock half a litre, pressed again for more');
});

test('the parts door says CONSUME, not add', () => {
  // User report 2026-12-04: the `+` "looks like we are adding something but we
  // are consuming it". The door wears a stroke glyph — a glass with its level
  // for a bottle, the shell's fork and knife for a meal — and never the plus.
  const waterHtml = onTrailBodyHtml([{ name: 'Water Carry 0.4L', category: 'water' }], {});
  // The amount that takes water OUT wears a minus (user request 2026-12-12);
  // the plus is the restock, and it says so.
  const useChip = (waterHtml.match(/<button[^>]*data-htot-use="\d+"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
  const refillChip = (waterHtml.match(/<button[^>]*data-htot-refill="\d+"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
  assert.ok(useChip.indexOf('\u2212') !== -1, 'the use amount carries a minus (got ' + useChip + ')');
  assert.ok(refillChip.indexOf('+') !== -1, 'the restock amount carries a plus (got ' + refillChip + ')');
  assert.ok(/class="htot-ml-chip htot-ml-chip--out"/.test(waterHtml)
    && /htot-ml-chip--in"/.test(waterHtml), 'and each group has its own tint');

  // A MEAL HAS NO PARTS DOOR AT ALL (user request 2026-12-04): its row press
  // logs the serving, so there is no second control to mislabel.
  const foodHtml = onTrailBodyHtml(
    [{ name: 'Granola bar & dried fruit', category: 'food', qty: 2 }], {});
  assert.equal(foodHtml.indexOf('data-htot-part='), -1,
    'a meal row offers no parts door');
});

test('the parts are fractions of the row, never the whole row', () => {
  assert.deepEqual(onTrailPartAmounts(0.4), [100, 200]);
  assert.deepEqual(onTrailPartAmounts(1), [250, 500]);
  assert.deepEqual(onTrailPartAmounts(0.1), [50], 'a small bottle still offers one usable part');
  assert.deepEqual(onTrailPartAmounts(0), [], 'a row without a stated volume offers none');
});

test('a finished row offers no more parts, only its take-back', () => {
  // User report 2026-12-04: "this item is consumed, but it should be disabled if
  // I don't have more". The parts door now closes when the plan is spent; the
  // row's own press is the take-back, and it says so.
  const html = onTrailBodyHtml([{ name: 'Water Carry 0.4L', category: 'water' }], {},
    { progress: { 'Water Carry 0.4L': 0.4 } });
  assert.equal(html.indexOf('htot-supply-check'), -1, 'the card carries no tick');
  assert.equal(html.indexOf('data-htot-part="Water Carry 0.4L"'), -1,
    'and there is no more of it to log');
  // The card carries no tick at all now (user request 2026-12-12), so there is
  // no take-back to state either.
  assert.equal(html.indexOf('Take back Water Carry'), -1,
    'no take-back press on the card');
  // …and its face states that it is finished (user request 2026-12-04), while
  // the press stays live as the take-back.
  assert.equal(html.indexOf('htot-supply-check'), -1, 'no tick on the card at all');
  assert.ok(/\.htot-row\.is-spent \.htot-log\{opacity:\.[0-9]+\}/.test(onTrailCss()),
    'and the stylesheet dims it');
  // A plain one-serving meal has no amount to spend, so it is only ticked.
  const plain = onTrailBodyHtml([{ name: 'Granola bar', category: 'meals', isMeal: true }], { 'Granola bar': true });
  assert.equal(plain.indexOf('is-spent'), -1, 'a ticked single-serving row is not dimmed');
});

test('a bottle drunk past its carry states the figure it really drank', () => {
  // Over the plan is a fact, not an error: a second bottle from a fountain is
  // what a day does, so the row states `0.6 / 0.4 L` rather than capping the
  // figure back to the plan (user request 2026-12-03).
  const html = onTrailBodyHtml([{ name: 'Water Carry 0.4L', category: 'water' }], {},
    { progress: { 'Water Carry 0.4L': 0.6 } });
  // A bottle drunk past its carry is a fact, not an error: the bag reads empty
  // and the pill states what went out of it (the over accent on a capped bag
  // figure compared two different numbers).
  assert.ok(/class="htot-supply-val[^"]*">0 \/ 0\.4 L</.test(html),
    'the bag is stated empty — ' + html.slice(0, 500));
  assert.ok(/data-htot-delta="net"/.test(html), 'and the pill states the drink');
  assert.ok(/class="htot-supply-val[^"]*">\d+([.,]\d+)? \/ \d+([.,]\d+)? L</.test(html),
    'and states available against carried');
  assert.equal(html.indexOf('htot-supply-check'), -1, 'the card carries no tick');
});

test('another day of the trip logs in parts too', () => {
  // The strip switches the DAY's plan (user request 2026-12-03: "it should
  // support multiday"), while parts stay today's — so the dialog says which is
  // which instead of hiding the day's controls without a word.
  const days = [
    { iso: '2026-12-03', label: 'Thu, Dec 3', today: true, selected: false },
    { iso: '2026-12-04', label: 'Fri, Dec 4', today: false, selected: true },
  ];
  // EVERY day logs in parts (user request 2026-12-03: "it should support
  // multidays too"): the millilitres and the units go into that day's own
  // journal bucket, so the dialog no longer refuses the press off Today.
  const html = onTrailBodyHtml(ITEMS, {}, { days: days, dayLabel: 'Fri, Dec 4', supply: { leftL: 1 } });
  assert.ok(html.indexOf('data-htot-use=') !== -1, 'the amounts row is on another day too');
  assert.ok(html.indexOf('data-htot-supply=') !== -1, 'and so are the supply presses');
  assert.equal(html.indexOf('htot-day-note'), -1, 'no note about a limitation that no longer exists');
});

test('a trip day resolves to the journal bucket its intake belongs in', () => {
  // The log is keyed by DAY INDEX (`D0`, `D1`, ...) from the draft's start date.
  // One rule, exported, so the dialog and the journal cannot disagree about
  // which bucket a Day 2 drink goes into.
  assert.equal(onTrailDayKeyFor('2026-12-03', '2026-12-03'), 'D0', 'the first day is D0');
  assert.equal(onTrailDayKeyFor('2026-12-04', '2026-12-03'), 'D1', 'the next day is D1');
  assert.equal(onTrailDayKeyFor('2026-12-14', '2026-12-03'), 'D11', 'a week later keeps counting');
  assert.equal(onTrailDayKeyFor('2026-12-01', '2026-12-03'), 'D0',
    'a day before the start never names a negative bucket');
  assert.equal(onTrailDayKeyFor('2026-12-30', '2026-12-03'), 'D13',
    'past two weeks it stops at the log\u2019s last bucket');
  assert.equal(onTrailDayKeyFor('2026-12-04', ''), 'D0', 'no start date, no arithmetic');
  assert.equal(onTrailDayKeyFor('', '2026-12-03'), 'D0', 'no day, no arithmetic');
  assert.equal(onTrailDayKeyFor('not-a-date', '2026-12-03'), 'D0', 'garbage in, D0 out');
});

test('a press on Day 2 writes into Day 2\u2019s bucket, not Today\u2019s', () => {
  // The whole point of the multi-day log: the amount is written against the day
  // being looked at. The journal keys its days `D0`, `D1`, ... from the draft's
  // start, so the dialog asks the same rule (`onTrailDayKeyFor`) and must hand
  // that key to BOTH sides of the log — the read that measures progress and the
  // write that records it.
  const prevWindow = globalThis.window;
  const writes = [];
  const reads = [];
  const store = { 'td_shell_designer_draft': JSON.stringify({ startDate: '2026-12-03' }) };
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: () => {},
    },
    JournalService: {
      readIntake: (key) => { reads.push(String(key || '')); return []; },
      appendIntake: (entry) => { writes.push(entry); return entry; },
      removeIntake: () => 0,
    },
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([
        { name: 'Water Carry 1.0L', category: 'water' },
        { name: 'Electrolyte Tabs x4', category: 'electrolytes' },
      ]),
    },
  };
  try {
    logOnTrailPart('Water Carry 1.0L', 400, '2026-12-04');
    logOnTrailUnits('Electrolyte Tabs x4', 2, '2026-12-04');
    logOnTrailRefill(500, '2026-12-04');
    logOnTrailUse(250, '2026-12-03');
    // A ROW WHOSE LITRES LIVE IN ITS WEIGHT still takes a press (user report
    // 2026-12-14: "tapping here should consume the item directly without
    // opening any dialog" — the pet water row logged nothing, so the card fell
    // back to the sheet).
    logOnTrailPart('Pet Water', 200, '2026-12-04');
  } finally {
    globalThis.window = prevWindow;
  }
  assert.equal(writes.length, 5, 'every press wrote one entry');
  assert.equal(writes[4].amountMl, 200, 'the animals\u2019 drink is written');
  assert.equal(writes[4].label, 'Pet Water', 'against the row it came from');
  assert.equal(writes[0].dayKey, 'D1', 'the water part went to Day 2');
  assert.equal(writes[0].amountMl, 400, 'and carried the millilitres typed');
  assert.equal(writes[0].label, 'Water Carry 1.0L', 'attributed to the row it came from');
  assert.equal(writes[1].dayKey, 'D1', 'the units went to Day 2');
  assert.equal(writes[1].units, 2, 'and carried the units pressed');
  assert.equal(writes[2].dayKey, 'D1', 'the refill is Day 2\u2019s water, not Today\u2019s');
  assert.equal(writes[3].dayKey, 'D0', 'and Day 1 reads its own bucket');
  assert.ok(reads.indexOf('D1') !== -1, 'the progress read asked Day 2 for its log too');
});

test('a note opened before the start follows the trip when it begins', () => {
  // User report 2026-12-03: "the trip started, but this doesn't seem to be
  // notified". The dialog asked whether the trip had started ONCE, when it was
  // opened, so a note opened a moment before the start kept saying the trip had
  // not begun. The start is announced on `at:confirm-state-changed`
  // (`atSaveConfirmState`), so the note is dismissed and the log opens.
  const prevWindow = globalThis.window;
  const state = {};
  const shown = [];
  const listeners = {};
  const closes = [];
  globalThis.window = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(state, k) ? state[k] : null),
      setItem: (k, v) => { state[k] = String(v); },
      removeItem: (k) => { delete state[k]; },
    },
    globalShowConfirmDialogV2: (opts) => {
      shown.push(opts);
      return { close: () => closes.push(1), confirm() {}, extra() {} };
    },
    addEventListener: (type, fn) => { (listeners[type] || (listeners[type] = [])).push(fn); },
    removeEventListener: (type, fn) => {
      const list = listeners[type] || [];
      const at = list.indexOf(fn);
      if (at !== -1) list.splice(at, 1);
    },
    HydrationAndNutritionTrackerPanel: {
      planDays: () => ['2026-12-03'],
      itemsFor: () => ([{ name: 'Water Carry 0.4L', category: 'water' }]),
    },
  };
  try {
    const first = openOnTrailDialog({ focus: 'Water Carry 0.4L' });
    assert.ok(first && shown.length === 1, 'the note is stated while the trip has not started');
    assert.ok(/htot-not-started/.test(shown[0].messageHtml), 'and it is the not-started body');
    // The trip starts: the confirm state lands and the change is announced.
    state['td_active_trip_confirm_state'] = JSON.stringify({ tripState: 'active', startedAt: 1 });
    const fire = (listeners['at:confirm-state-changed'] || []).slice();
    assert.equal(fire.length, 1, 'the note listens for the start');
    fire[0]();
    assert.equal(closes.length, 1, 'the start dismisses the note');
    assert.equal(shown.length, 2, 'and the log opens in its place');
    assert.ok(/data-htot-body/.test(shown[1].messageHtml), 'the second dialog is the log');
    assert.ok(/data-htot-supply="1"/.test(shown[1].messageHtml),
      'with the plan’s own water card');
    assert.equal((listeners['at:confirm-state-changed'] || []).length, 0,
      'and the start listener is taken back');
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
  }
});

test('progress counts only the entries this row owns', () => {
  const entries = [
    { kind: 'water', amountMl: 200, source: 'onTrail', label: 'Water Carry 0.4L' },
    { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water Carry 0.8L' },
    { kind: 'water', amountMl: 250, source: 'nearbyTrails' },
    { kind: 'food', grams: 90, source: 'onTrail', label: 'Water Carry 0.4L' },
  ];
  assert.equal(sumRowLitres(entries, 'Water Carry 0.4L'), 0.2);
  assert.equal(sumRowLitres(entries, 'Water Carry 0.8L'), 0.5);
  assert.equal(sumRowLitres(entries, 'Water Carry 1.5L'), 0, 'a row nobody drank from is zero');
});

test('the water bar counts a part as the part drunk', () => {
  const totals = onTrailTotals([{ name: 'Water Carry 0.4L', category: 'water' }], {},
    { 'Water Carry 0.4L': 0.2 });
  assert.equal(totals.waterLoggedL, 0.2);
  assert.equal(totals.logged, 0, 'the row is not counted as finished');
});

test('an empty plan says so instead of showing an empty list', () => {
  const html = onTrailBodyHtml([], {});
  assert.ok(html.indexOf('htot-empty') !== -1);
  assert.ok(html.indexOf('data-htot-log=') === -1);
});

test('the controls keep a 44px target and a visible focus ring', () => {
  const css = onTrailCss();
  assert.ok(/\.htot-log\{[^}]*min-height:56px/.test(css),
    'the log row is a 56px target — ONE tap with a glove on');
  assert.ok(/\.htot-cook\{[^}]*width:48px/.test(css) && /\.htot-cook\{[^}]*min-height:56px/.test(css),
    'and the guide door matches its row');
  assert.ok(/:focus-visible/.test(css), 'keyboard focus is visible');
  assert.ok(/prefers-reduced-motion:reduce/.test(css), 'the bar transition respects reduced motion');
});

test('a row that states a count is taken one unit at a time', () => {
  // User report 2026-11-18: the trip carries four electrolyte tabs, and the row
  // offered one press for the lot — unlike the water rows, which can be part
  // logged. A counted row now states what is inside it and offers its units.
  assert.equal(onTrailUnits('Electrolyte Tabs x4'), 4);
  assert.equal(onTrailUnits('Electrolyte Tabs ×2'), 2);
  assert.equal(onTrailUnits('Electrolyte Tabs x1'), 0, 'one unit is not a part');
  assert.equal(onTrailUnits('Water Carry 2.1L'), 0, 'a volume is not a count');
  assert.deepEqual(onTrailUnitAmounts(4), [1, 2]);
  assert.deepEqual(onTrailUnitAmounts(2), [1]);

  const row = { name: 'Electrolyte Tabs x4', category: 'electrolytes' };
  const closed2 = onTrailBodyHtml([row], {}, { units: { 'Electrolyte Tabs x4': 2 } });
  const closed = closed2;
  assert.ok(/class="htot-prog"[^>]*>2 left</.test(closed), 'the row states two of four still to take');
  assert.ok(/data-htot-log="Electrolyte Tabs x4"[^>]*aria-pressed="false"/.test(closed),
    'two of four is not a whole row');
  assert.equal(closed.indexOf('data-htot-part'), -1, 'no part button on a row');
  assert.equal(closed.indexOf('data-htot-units='), -1, 'no parts list either');

  const open = onTrailBodyHtml([row], {}, {
    units: { 'Electrolyte Tabs x4': 2 }, openPart: 'Electrolyte Tabs x4'
  });
  assert.ok(/data-htot-units="1"/.test(open) && /data-htot-units="2"/.test(open),
    'one and two tabs are the parts on offer');
  assert.ok(/aria-label="Log 1 of Electrolyte Tabs x4"/.test(open), 'each part says what it logs');

  const done = onTrailBodyHtml([row], {}, { units: { 'Electrolyte Tabs x4': 4 } });
  assert.ok(/data-htot-log="Electrolyte Tabs x4"[^>]*aria-pressed="true"/.test(done),
    'four of four is the whole row');
  assert.equal(done.indexOf('data-htot-part="Electrolyte Tabs x4"'), -1,
    'and a fifth tab is NOT a press away — the plan is spent (user report 2026-12-04)');
  assert.deepEqual(onTrailUnitAmounts(1), [1],
    'a single serving is one unit, so a second one can be logged');

  const plain = onTrailBodyHtml([{ name: 'Electrolyte Tabs', category: 'electrolytes' }], {});
  assert.equal(plain.indexOf('data-htot-part='), -1, 'a row without a count keeps the plain press');

  const entries = [
    { kind: 'electrolytes', units: 1, source: 'onTrail', label: 'Electrolyte Tabs x4' },
    { kind: 'electrolytes', units: 2, source: 'onTrail', label: 'Electrolyte Tabs x4' },
    { kind: 'electrolytes', units: 1, source: 'nearbyTrails', label: 'Electrolyte Tabs x4' },
    { kind: 'electrolytes', units: 3, source: 'onTrail', label: 'Electrolyte Tabs x2' },
  ];
  assert.equal(sumRowUnits(entries, 'Electrolyte Tabs x4'), 3,
    'only this row and only its own tabs are counted');
});

test('a multi-day trip states its whole-trip progress beside the day', () => {
  // User request 2026-11-18: "we should also support multidays in that dialog …
  // the user logs in food and water for that day but also has some indication …
  // of the total". The day's bars stay the day's; the trip line is the whole plan.
  const day1 = {
    items: [{ name: 'Water Carry 2L', category: 'water' }, { name: 'Oats', category: 'meals' }],
    state: { 'Water Carry 2L': true }
  };
  const day2 = {
    items: [{ name: 'Water Carry 2L', category: 'water' }, { name: 'Oats', category: 'meals' }],
    state: { Oats: true }
  };
  const totals = onTrailTripTotals([day1, day2]);
  assert.equal(totals.days, 2);
  assert.equal(totals.waterTotalL, 4);
  assert.equal(totals.waterLoggedL, 2, 'only a carry marked done adds its litres');
  assert.equal(totals.mealsTotal, 2);
  assert.equal(totals.mealsLogged, 1);
  assert.equal(onTrailTripTotals([day1]), null, 'one day has no trip total to state');

  const html = onTrailTripHtml(totals);
  assert.ok(/data-htot-trip="1"/.test(html), 'the trip line is its own block');
  assert.ok(html.indexOf('2 / 4 L') !== -1, 'it states the trip water');
  assert.ok(html.indexOf('1 / 2 meals') !== -1, 'and the trip meals');
  assert.ok(/--htot-pct:50%/.test(html), 'the bar is the rows done over the whole plan');
  assert.ok(/aria-label="Whole trip: Whole trip · 2 days — 2 \/ 4 L · 1 \/ 2 meals"/.test(html),
    'and the same fact is in words');
  assert.equal(onTrailTripHtml(null), '', 'no totals, no line');

  // A DAY TRIP HAS NO TRIP TOTAL TO ADD (user request 2026-12-03: "it shows
  // duplicated info"): its day IS the trip, so the line appears only on a trip
  // with more than one day.
  const tripDays = [
    { iso: '2026-11-18', label: 'Wed, Nov 18', today: true, selected: true },
    { iso: '2026-11-19', label: 'Thu, Nov 19', today: false, selected: false },
  ];
  const body = onTrailBodyHtml([{ name: 'Oats', category: 'meals' }], {},
    { trip: totals, days: tripDays });
  assert.ok(body.indexOf('data-htot-trip') !== -1, 'a multi-day body carries the trip line');
  assert.equal(onTrailBodyHtml([{ name: 'Oats', category: 'meals' }], {}, { trip: totals })
    .indexOf('data-htot-trip'), -1, 'and a single-day body does not');
});

test('a multi-day dialog switches the day it logs', () => {
  // User request 2026-11-18: "let the On-trail dialog switch to another day of
  // the trip". One press per day; the chosen day is stated, today is marked.
  const days = [
    { iso: '2026-11-18', label: 'Wed, Nov 18', today: true, selected: false },
    { iso: '2026-11-19', label: 'Thu, Nov 19', today: false, selected: true },
  ];
  const html = onTrailBodyHtml([{ name: 'Oats', category: 'meals' }], {}, {
    days: days, dayLabel: 'Thu, Nov 19', parts: false
  });
  assert.ok(/class="htot-days"[^>]*role="group"/.test(html), 'the days are one group');
  assert.ok(/data-htot-day="2026-11-19"[^>]*aria-current="true"/.test(html),
    'the chosen day says so');
  assert.ok(/data-htot-day="2026-11-18"/.test(html) && /htot-day-now/.test(html),
    'today is marked without being chosen');
  assert.ok(/aria-label="Log for Thu, Nov 19"/.test(html), 'each day says what it logs');
  assert.ok(html.indexOf('<span class="htot-day">Thu, Nov 19</span>') !== -1,
    'the head names the chosen day');
  assert.equal(onTrailBodyHtml([], {}, { days: [days[0]] }).indexOf('htot-days'), -1,
    'one day needs no switcher');

  // A counted row is partly logged on ANOTHER day as well (user request
  // 2026-12-03: multi-day): the units live in that day's bucket, and the row
  // states the two it already has there.
  const counted = onTrailBodyHtml(
    [{ name: 'Electrolyte Tabs x4', category: 'electrolytes' }], {},
    { days: days, dayLabel: 'Thu, Nov 19', units: { 'Electrolyte Tabs x4': 2 } });
  assert.equal(counted.indexOf('data-htot-part'), -1, 'no part button on a row');
  assert.ok(/data-htot-prog="Electrolyte Tabs x4">2 left</.test(counted),
    'and the row states what is left on THAT day');
});

test('the step-by-step opens IN the dialog, with one way back to the list', () => {
  // User request 2026-11-18: "when the user taps … instead of showing the meal
  // panel and then the right panel with the step by step, let us embed it here …
  // and the user can cancel or go back then I will see the normal dialog again".
  const html = onTrailGuideHtml('Oats & nuts <b>bold</b>');
  assert.ok(/data-htot-guide="1"/.test(html), 'the guide shell replaces the list in place');
  assert.ok(/data-htot-guide-back="1"/.test(html), 'a Back control returns to the list');
  assert.ok(/data-htot-guide-host="1"/.test(html), 'and the panel renders its steps into the host');
  assert.ok(/Oats &amp; nuts &lt;b&gt;bold&lt;\/b&gt;/.test(html), 'the meal name is stated, escaped');
  assert.equal(html.indexOf('<b>bold</b>'), -1, 'a meal name is text, never markup');
  assert.equal((html.match(/data-htot-log="/g) || []).length, 0, 'the guide is not a second list');
  const css = onTrailCss();
  assert.ok(/\.htot-guide-back\{[^}]*min-height:44px/.test(css), 'Back keeps a 44px target');
  assert.ok(/\.htot-guide-back:focus-visible/.test(css), 'and shows keyboard focus');
});

test('today is the reader own date, not UTC', () => {
  assert.equal(todayISO(new Date(2026, 10, 18, 23, 30)), '2026-11-18');
  assert.equal(todayISO(new Date(2026, 0, 2, 0, 5)), '2026-01-02');
});

test('before the trip starts, on-trail logging shows a special unavailable state', () => {
  const html = onTrailNotStartedHtml();
  assert.ok(/data-htot-body="1"/.test(html), 'keeps the dialog body contract');
  assert.ok(/data-htot-not-started="1"/.test(html), 'marks the not-started state');
  assert.ok(html.indexOf('Trip not started yet') !== -1, 'states the trip has not started');
  assert.ok(html.indexOf('trip begins') !== -1, 'explains logging is unavailable before start');
  assert.equal(html.indexOf('data-htot-log='), -1, 'no log rows before start');
  assert.equal(html.indexOf('data-htot-part='), -1, 'no part controls before start');
  assert.equal(html.indexOf('data-htot-cook='), -1, 'no meal guide controls before start');
  assert.equal(html.indexOf('htot-days'), -1, 'no day switcher before start');
});

test('resupply: a refill adds water, a drink takes it out, and the block states both', () => {
  // User request 2026-11-21: "it should support resupply … you found a fountain
  // and you filled in your water supply. or you logged and use x water".
  const items = [{ name: 'Water Carry 1.2L', category: 'water' }];
  const entries = [
    { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water refill' },
    { kind: 'water', amountMl: 250, source: 'onTrail', label: 'Water used' },
  ];
  const supply = onTrailSupply(items, { 'Water Carry 1.2L': true }, {}, entries);
  assert.equal(supply.totalL, 1.2, 'the plan states what the pack carries');
  assert.equal(supply.loggedL, 1.2, 'the bottle counts as drunk');
  assert.equal(supply.refillL, 0.5);
  assert.equal(supply.usedL, 0.25);
  assert.equal(supply.leftL, 0.25, 'carry + refilled - drunk - used');

  // A refill is a pack event, not a bottle: no plan row's progress moves.
  assert.equal(sumRowLitres(entries, 'Water Carry 1.2L'), 0);
  // Another surface's water never lands in this ledger.
  assert.equal(sumLedgerMl([{ kind: 'water', amountMl: 900, source: 'elsewhere', label: 'Water refill' }], 'Water refill'), 0);
  assert.equal(sumLedgerMl([{ kind: 'food', amountMl: 900, source: 'onTrail', label: 'Water refill' }], 'Water refill'), 0);

  const html = onTrailSupplyHtml(supply);
  assert.ok(/data-htot-supply="1"/.test(html), 'the resupply block is its own block');
  // The change is a pill on the top line, not a second sentence (user request
  // 2026-12-12 removed the "found · drunk" line).
  // ONE PILL states the day's net (user request 2026-12-12: the two totals had
  // no start point). It wears the tint of the direction it went.
  assert.ok(/data-htot-delta="net"/.test(html), 'the change is one pill');
  assert.ok(/htot-delta--(in|out)/.test(html), 'and it is tinted');
  // THE AMOUNTS, NOT ONE SIZE (user request 2026-12-12: "fill the available
  // width with suggested amounts"): two restock sizes, and the drink sizes the
  // part rule offers.
  assert.equal((html.match(/data-htot-refill="/g) || []).length, 1,
    'one restock amount, pressed again for another');
  assert.ok((html.match(/data-htot-use="/g) || []).length >= 1, 'and at least one drink amount');
  assert.equal(html.indexOf('data-htot-refill-undo'), -1,
    'the card offers no undo row (user request 2026-12-04)');
  assert.ok(/aria-label="Restock 0\.5 L into/.test(html), 'a restock amount says what it does');
  assert.ok(/aria-label="Log [\d.]+ L of .* used"/.test(html), 'so does a drink amount');
  assert.equal(onTrailSupplyHtml(onTrailSupply(items, {}, {}, [])).indexOf('data-htot-refill-undo'), -1,
    'nothing to undo before a refill — and nothing after one either');
  assert.equal(onTrailSupplyHtml(null), '', 'no supply, no block');

  const body = onTrailBodyHtml(items, {}, { supply: supply });
  assert.ok(body.indexOf('data-htot-supply=') !== -1, 'the day body carries it');
  // The water card is the water surface on every day; what belongs to THIS day
  // is the found/drunk presses — another day has its own supply.
  assert.ok(/data-htot-refill="/.test(body), 'with the day\u2019s restock amounts');
  // Every day builds its own card from its own rows, so the amounts are always
  // the amounts of the day on screen — never a figure carried over.
  assert.ok(/data-htot-refill="/.test(onTrailBodyHtml(items, {})),
    'and a day with no supply record still offers its own amounts');

  const css = onTrailCss();
  // The found/drunk presses are the biggest target in the card: 52px clears
  // the 44px floor rather than stopping at it.
  assert.ok(/\.htot-supply-btn\{[^}]*min-height:52px/.test(css), 'the presses clear the 44px floor');
  assert.ok(/\.htot-supply-btn:focus-visible/.test(css), 'and show keyboard focus');
});

test('a meal picked twice is TWO units of one row, not a press that swallows both', () => {
  // User request 2026-11-22: "some meals and water could have multiple units".
  // The pick count the meal store already holds is the row's unit count, so a
  // serving can be logged on its own and the row states how far it has got.
  assert.equal(onTrailRowUnits({ name: 'Trail mix', qty: 2 }), 2);
  assert.equal(onTrailRowUnits({ name: 'Electrolyte Tabs x4' }), 4, 'a stated count still counts');
  assert.equal(onTrailRowUnits({ name: 'Oats & nuts', qty: 1 }), 1,
    'one serving is one unit — a second serving is a second press');
  // A STATED COUNT BEATS THE PICK COUNT (user report 2026-12-05: the parts door
  // on "Electrolyte Tabs x7" did nothing). The tab pack is PICKED once (`qty: 1`)
  // but the row holds seven tabs, and the name says so; reading `qty` first made
  // the row one unit while it printed ×7, so its door opened onto a single "×1"
  // that is the whole row.
  assert.equal(onTrailRowUnits({ name: 'Electrolyte Tabs x7', qty: 1 }), 7,
    'the count the name states is the row\u2019s count, whatever the pick says');
  assert.equal(onTrailRowUnits({ name: 'Electrolyte Tabs x7', qty: 3 }), 7,
    'and it wins over a larger pick count too — the label is what the log writes against');
  assert.equal(onTrailRowUnits({ name: 'Water Carry 0.4L', qty: 1 }), 0,
    'a water row is measured in litres, not units');

  // …and the seven-tab row's own door opens onto real choices, not an empty row.
  const tabsRow = { name: 'Electrolyte Tabs x7', category: 'electrolytes', qty: 1 };
  const closed = onTrailBodyHtml([tabsRow], {}, {});
  assert.equal(closed.indexOf('data-htot-part'), -1, 'no part button on a row');
  // THE BADGE RIDES EVERY COUNTED ROW (user request 2026-12-12: "we need the
  // same [×2 badge] for Electrolyte Tabs x5"). The badge is the plan's count.
  assert.ok(closed.indexOf('htot-qty') !== -1, 'the count row wears its count badge');
  const openedTabs = onTrailBodyHtml([tabsRow], {}, { openPart: 'Electrolyte Tabs x7' });
  assert.ok(openedTabs.indexOf('data-htot-units="1"') !== -1,
    'opening it offers a unit (the door is not empty)');
  const halfway = onTrailBodyHtml([tabsRow], {}, { units: { 'Electrolyte Tabs x7': 6 } });
  assert.ok(halfway.indexOf('1 left') !== -1, 'and six taken of seven states one left');

  const items = [{ name: 'Trail mix & jerky', category: 'meals', isMeal: true, qty: 2 }];
  const html = onTrailBodyHtml(items, {}, {
    openPart: 'Trail mix & jerky', units: { 'Trail mix & jerky': 1 }
  });
  // A MEAL HAS NO PARTS DOOR (user request 2026-12-04): the row press logs one
  // serving at a time, so the fork button beside it was a second door to the
  // same act.
  assert.equal(html.indexOf('data-htot-part="Trail mix &amp; jerky"'), -1,
    'the meal row offers no parts control (got ' + String(html).slice(0, 400) + ')');
  assert.ok(html.indexOf('1 left') !== -1, 'the row states what is still to eat');
  assert.ok(/data-htot-log="Trail mix &amp; jerky"[^>]*aria-pressed="false"/.test(html),
    'one of two servings is not pressed as done');

  const done = onTrailBodyHtml(items, {}, { units: { 'Trail mix & jerky': 2 } });
  assert.ok(/data-htot-log="Trail mix &amp; jerky"[^>]*aria-pressed="true"/.test(done),
    'both servings logged completes the row');
  assert.equal(done.indexOf('data-htot-part="Trail mix &amp; jerky"'), -1,
    'a finished meal still offers no parts door — one more serving is the row press');

  // A single-serving pick is one unit too, so a second serving can be logged.
  const single = onTrailBodyHtml(
    [{ name: 'Oats & nuts', category: 'meals', isMeal: true, qty: 1 }], {},
    { openPart: 'Oats & nuts', units: { 'Oats & nuts': 1 } });
  assert.equal(single.indexOf('data-htot-units='), -1, 'one serving offers no unit chips either');
  const over = onTrailBodyHtml(
    [{ name: 'Oats & nuts', category: 'meals', isMeal: true, qty: 1 }], {},
    { units: { 'Oats & nuts': 2 } });
  assert.ok(/class="htot-prog htot-prog--over"[^>]*>2 \/ 1</.test(over),
    'and a second helping states 2 / 1 in the over accent');

  // A counted row's log entries carry NO kind (the store keeps only water/food),
  // so they are matched by the row they name and the units they state.
  const entries = [
    { source: 'onTrail', label: 'Trail mix & jerky', units: 1 },
    { source: 'onTrail', label: 'Trail mix & jerky', units: 1 },
    { source: 'onTrail', label: 'Electrolyte Tabs x4', units: 2 },
    { source: 'elsewhere', label: 'Trail mix & jerky', units: 3 },
  ];
  assert.equal(sumRowUnits(entries, 'Trail mix & jerky'), 2,
    'only this surface\u2019s units count for the row they name');
  assert.equal(sumRowUnits(entries, 'Electrolyte Tabs x4'), 2);
});

test('each supply press answers in words, with the water it left behind', () => {
  assert.equal(onTrailSupplyReplyText('refill', 500, { leftL: 1.7 }),
    'Refilled 0.5 L at a fountain — 1.7 L left');
  assert.equal(onTrailSupplyReplyText('use', 250, { leftL: 1.45 }),
    'Logged 0.25 L of water used — 1.45 L left');
  assert.equal(onTrailSupplyReplyText('undo', 500, { leftL: 1.2 }),
    'Removed the last refill — 1.2 L left');
});

test('the quick press offers the recommendation first, then the usual sizes', () => {
  // User request 2026-12-03: "a small CTA that tapping there shows a quick
  // menu with the recommended consumption but also some other alternatives".
  // The recommendation leads (the fast press must be the advised drink), and
  // the sizes a day really drinks follow it.
  assert.deepEqual(onTrailQuickAmounts(400), [400, 250, 500, 750]);
  assert.deepEqual(onTrailQuickAmounts(250), [250, 500, 750],
    'the recommended size is not offered twice');
  assert.deepEqual(onTrailQuickAmounts(500), [500, 250, 750]);
  assert.deepEqual(onTrailQuickAmounts(0), [], 'no recommendation, no press');
  assert.deepEqual(onTrailQuickAmounts(''), [], 'and nothing to offer');
});

test('a drink can be taken back, the same way a refill can', () => {
  // Audit 2026-12-03: a mis-tapped drink was permanent while the refill beside
  // it was reversible. Both halves of one ledger now offer their own undo, and
  // the words say which half was taken back.
  const items = [{ name: 'Water Carry 1.2L', category: 'water' }];
  const entries = [
    { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water refill' },
    { kind: 'water', amountMl: 250, source: 'onTrail', label: 'Water used' },
  ];
  const supply = onTrailSupply(items, {}, {}, entries);
  const html = onTrailSupplyHtml(supply, '', supply.totalL, supply.loggedL);
  assert.equal(html.indexOf('data-htot-use-undo'), -1, 'the drink half offers no undo');
  assert.equal(html.indexOf('data-htot-refill-undo'), -1, 'and neither does the refill half');
  assert.equal(onTrailSupplyReplyText('useUndo', 250, { leftL: 0.25 }),
    'Removed the last drink — 0.25 L in pack');
  const none = onTrailSupply(items, {}, {}, []);
  assert.equal(onTrailSupplyHtml(none, '', none.totalL, none.loggedL).indexOf('data-htot-use-undo'), -1,
    'nothing drunk, nothing to take back');
});

// User request 2026-12-08: "we don't mention if we need water for cooking and
// how much we would need". The supply card said how much was in the pack and
// nothing about how much of it the stove had already spoken for, so a walker
// reading "2 L left" could not tell whether dinner was still in the bottle.
test('the water card states the stove’s share of the carry', () => {
  const supply = { totalL: 2.2, leftL: 2, refillL: 0, usedL: 0.2 };
  const rows = [{ name: 'Water Carry 2.2L', category: 'water' }];
  const ctx = { day: {}, progress: {}, unitsMap: {}, gramsMap: {}, partsOn: true, openPart: '' };
  const line = (cookWaterL) => onTrailSupplyHtml(supply, rows, 2.2, 0.2,
    Object.assign({}, ctx, cookWaterL === undefined ? {} : { cookWaterL: cookWaterL }));

  const withCook = line(0.3);
  assert.match(withCook, /data-htot-supply-shares="1"/, 'the card states its shares');
  assert.match(withCook, /0\.3 L for cooking/, 'with the litres the meals need');
  assert.match(withCook, /inside the total above/, 'and says they are in the total');

  // A bag with no cook water and no animals needs no line (user request
  // 2026-12-04: remove duplicated data). "No cook water" was a sentence about
  // nothing.
  assert.doesNotMatch(line(0), /data-htot-supply-shares/);

  // …and an unreadable pick list states nothing rather than inventing a zero.
  assert.doesNotMatch(line(undefined), /htot-supply-shares/);

  // It rides the body the dialog renders, not a private second card.
  const body = onTrailBodyHtml(rows, {}, { supply: supply, cookWaterL: 0.3, parts: true });
  assert.match(body, /0\.3 L for cooking/, 'the dialog body carries the same line');
});

test('the card states what the day needs, not the bag against itself', () => {
  // User report 2026-12-14: the on-trail card said "3 / 3 L" while the planner
  // said "3.0 / 4.9 L" for the same trip. Two defects made them disagree: the
  // need resolver read `split.need` (the split answers `needL`, so it always
  // said "no plan"), and the bar's own sentence carried a `{logged}` the
  // renderer never replaced, so it shipped as literal text.
  const html = onTrailBodyHtml(ITEMS, {});
  assert.ok(html.indexOf('{logged}') === -1 && html.indexOf('{left}') === -1
    && html.indexOf('{total}') === -1 && html.indexOf('{pct}') === -1,
    'no placeholder reaches the page (got '
      + JSON.stringify((html.match(/aria-label="[^"]*\{[^"]*"/) || [''])[0]) + ')');
  assert.equal(html.indexOf('data-htot-supply-gather'), -1,
    'and with no plan there is no gap to gather');

  // A plan that asks for more than the bag states the pair AND the gap.
  const before = globalThis.window;
  globalThis.window = { HydrationAndNutritionTrackerPanel: { planWaterNeedL: () => 4.9 } };
  try {
    const planned = onTrailBodyHtml(ITEMS, {});
    assert.match(planned, /available \/ 4\.9 L planned|available \/ 4[,.]9 L planned/,
      'the value is what is carried against what the day needs (got '
        + JSON.stringify((planned.match(/htot-supply-val[^>]*>([^<]*)/) || [])[1] || '') + ')');
    assert.match(planned, /data-htot-supply-gather="[\d.]+"/,
      'and the gap the walker must pick up is stated');
    assert.match(planned, /Gather [\d.]+ L on the way/,
      'in the plan\'s own words');
    // "3 of 3 L (0%)" said the same bottle twice with opposite meanings: the
    // litres are what REMAINS, the percentage is what is GONE.
    assert.match(planned, /left in the water you carry — \d+% drunk/,
      'the bar\u2019s sentence says which way the percentage went (got '
        + JSON.stringify((planned.match(/aria-label="([^"]*of [^"]*)"/) || [])[1] || '') + ')');

    // WHICH TOTAL THE SHARES ARE INSIDE, and the order they are read in: the
    // figure, the bar that draws it, what is inside that figure, then the gap
    // that lies beyond the bag (user report 2026-12-14: "we need to respect the
    // order").
    const withCook = onTrailBodyHtml(ITEMS, {}, { cookWaterL: 0.3 });
    assert.match(withCook, /inside 4\.9 L planned above/,
      'the shares name the total they sit inside');
    const barAt = withCook.indexOf('htot-track');
    const sharesAt = withCook.indexOf('data-htot-supply-shares');
    const gatherAt = withCook.indexOf('data-htot-supply-gather');
    assert.ok(barAt > -1 && sharesAt > barAt && gatherAt > sharesAt,
      'bar, then shares, then gather (got ' + [barAt, sharesAt, gatherAt].join(' / ') + ')');
  } finally {
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
});

test('a pet row whose litres live in its weight still fills the tank', () => {
  // User report 2026-12-14: the pet water card drew no progress at all. The
  // planner files the animals' bottle as "Pet Water" with 400 g beside it, and
  // the summary read only the name — where there is no volume to read.
  const before = globalThis.window;
  globalThis.window = {
    HydrationAndNutritionTrackerPanel: {
      itemsFor: () => ([{ name: 'Pet Water', category: 'water', weight: 400 }]),
      planWaterCarryL: () => 0,
      planCookWaterL: () => null,
    },
  };
  try {
    const sum = onTrailCardSummary();
    assert.equal(sum.petWaterTotalL, 0.4, 'the bottle is 400 g of water');
    assert.equal(sum.petWaterRowName, 'Pet Water', 'and the card knows the row to press');
    assert.equal(sum.petWaterLoggedL, 0, 'nothing given yet');
  } finally {
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
});

test('a press shows up before the consumption store catches up', () => {
  // User report 2026-12-14: a pressed row "is not updated … only after I reopen
  // the dialog". The store announces a write before its own read reflects it,
  // and the merged day state lets the store win — so the repaint after a press
  // drew the value from before it.
  const before = globalThis.window;
  globalThis.window = {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    // A store whose read lags its write: it never answers with the new value.
    hnpConsumptionStore: { toggleConsumption: () => undefined, getConsumption: () => ({}) },
  };
  try {
    assert.equal(toggleOnTrailItem('Oats & nuts', '2026-12-04'), true,
      'the first press logs the row');
    assert.equal(toggleOnTrailItem('Oats & nuts', '2026-12-04'), false,
      'and the next press takes it back, though the store still reads the old value');
  } finally {
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
});

test('one page-level live subscription and one repaint per frame (2026-12-17)', () => {
  // Performance audit HNP-01: every open used to add three listeners that were
  // never removed, and each event repainted the dialog body synchronously.
  const src = fs.readFileSync(new URL('./HydrationOnTrailDialog.mjs', import.meta.url), 'utf8');
  assert.match(src, /function _wireOnTrailLive\(\)/,
    'there is one page-level subscriber for the live signals');
  assert.match(src, /if \(_onTrailLiveWired\) return;/,
    'the subscriber binds once per load');
  const openStart = src.indexOf('onOpen: function (overlay)');
  const openEnd = src.indexOf('return api || null', openStart);
  assert.ok(openStart > -1 && openEnd > openStart, 'precondition: the open handler is present');
  const openBlock = src.slice(openStart, openEnd);
  assert.equal(openBlock.indexOf("addEventListener('at:confirm-state-changed'"), -1,
    'opening the dialog no longer binds a confirm-state listener of its own');
  assert.equal(openBlock.indexOf("addEventListener('td:intake-changed'"), -1,
    'opening the dialog no longer binds an intake listener of its own');
  assert.equal(openBlock.indexOf("addEventListener('td:hnp-consumption-changed'"), -1,
    'opening the dialog no longer binds a consumption listener of its own');
  assert.match(openBlock, /_onTrailRepaint = repaint;/,
    'the live subscriber repaints the current dialog');
  assert.match(openBlock, /requestAnimationFrame\(run\)/,
    'a burst of events paints once on the next frame');
});
