/**
 * travel-helper-first-aid-bridge.tests.js — the Travel Helper panel's read of the
 * ultralight first-aid kit plan.
 *
 * WHAT THIS TESTS
 * ----------------
 * The bridge is a thin seam: it adapts the travel helper context into a
 * FirstAidKit.mjs input, asks the kit rules for a plan, and returns a card
 * record the advice list can render.
 *
 * It is loaded the way the PAGE loads it — a real ESM `import` of the bridge
 * module, which imports the kit module itself — and read through the window
 * bridge the module publishes for the classic-include panel. That shape is the
 * regression this file exists for: the bridge used to compose the kit from
 * `window.__fa`, a global NOTHING in the app ever set (only this test faked it),
 * so every read answered "no kit" in production while the test stayed green —
 * the Travel Helper rendered no first-aid card at all. `window.__fa` is now
 * installed below as a TRAP, and the test asserts it was never touched.
 *
 * Run: node src/services/travel-helper-first-aid-bridge.tests.js
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bridgePath = path.join(__dirname, 'travel-helper-first-aid-bridge.mjs');
const kitPath = path.join(__dirname, 'FirstAidKit.mjs');

async function loadBridgeWithKit() {
  // The trap: reading window.__fa anywhere in the bridge is a defect, so the
  // read is recorded (and answered with undefined, so a resurrected read cannot
  // accidentally succeed).
  const faReads = [];
  globalThis.window = globalThis.window || {};
  Object.defineProperty(globalThis.window, '__fa', {
    configurable: true,
    get() { faReads.push('window.__fa read'); return undefined; }
  });

  const kit = await import(pathToFileURL(kitPath).href);
  const mod = await import(pathToFileURL(bridgePath).href);
  const bridge = globalThis.window.TravelHelperFirstAidKit;

  assert.ok(bridge && typeof bridge.readFirstAidKit === 'function',
    'travel-helper-first-aid-bridge.mjs loads and publishes window.TravelHelperFirstAidKit.readFirstAidKit');
  assert.equal(bridge.readFirstAidKit, mod.readFirstAidKit,
    'the published bridge is the module\u2019s own read, not a second copy of it');

  // The bridge forwards the kit module's canonical closet constants — the panel
  // reads them off the publication when it builds the card's Add-to-Closet
  // action, so they must be the kit module's own values, never a hardcoded pair.
  assert.equal(bridge.KIT_FIRST_AID_CATEGORY, kit.KIT_CATEGORY,
    'the bridge forwards the kit module KIT_CATEGORY');
  assert.equal(bridge.KIT_FIRST_AID_SUBCATEGORY, kit.KIT_SUBCATEGORY,
    'the bridge forwards the kit module KIT_SUBCATEGORY');
  assert.equal(bridge.KIT_CATEGORY, 'first-aid',
    'the card carries the lower-cased category the panel\u2019s pills filter on');

  // Composing the kit on the real import is the whole point: prove it before the
  // body runs, so a broken link fails as ONE clear assertion rather than as the
  // first hundred "no kit" assertions.
  const probe = bridge.readFirstAidKit({ hasTrip: true, durationDays: 1 });
  assert.ok(probe.cards.length === 1,
    'the bridge composes a kit from its own import of FirstAidKit.mjs');

  // ...and it never reached for the global. This is the assertion that would
  // have caught the dead link.
  assert.deepEqual(faReads, [],
    'the bridge never reads window.__fa (the global nothing in the app publishes)');

  return { bridge };
}

async function run() {
  const { bridge } = await loadBridgeWithKit();
  const read = bridge.readFirstAidKit;

  // ── 1. SHAPE ──────────────────────────────────────────────────────────
  // No trip at all: the bridge does not compose a kit, and it never throws.
  let r = read({});
  assert.ok(!r.available, 'no trip → no kit, not even an empty one');
  assert.ok(Array.isArray(r.cards) && r.cards.length === 0, 'no trip → empty card list');
  assert.equal(r.ctx.hasTrip, undefined, 'no-trip context keeps hasTrip absent');

  r = read(null);
  assert.ok(!r.available, 'null context → no kit');

  // A trip with no usable duration facts still gets a 1-day fallback kit.
  r = read({ hasTrip: true, durationDays: 0, crew: null, dogComing: false });
  assert.ok(r.available, 'a trip with no stated duration still gets a kit');
  assert.ok(r.cards.length === 1, 'one kit card');
  assert.equal(r.cards[0].category, bridge.KIT_CATEGORY, 'the card carries the bridge category');
  assert.equal(r.cards[0].id, 'first-aid-kit-plan', 'the card has the bridge id');
  assert.equal(typeof r.cards[0].kit.totalGrams, 'number', 'the card carries the plan as .kit');
  assert.ok(r.cards[0].kit.totalGrams > 0 && Number.isFinite(r.cards[0].kit.totalGrams),
    'the plan is finite and non-zero');

  // ── 2. KIT FACTS FLOW THROUGH ─────────────────────────────────────────
  const soloDay = read({
    hasTrip: true, durationDays: 1, activity: 'hike',
    crew: { people: 1 }, dogComing: false,
    cold: null, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  const plan = soloDay.cards[0].kit;
  assert.equal(plan.days, 1, 'one-day trip → 1 day in the plan');
  assert.equal(plan.people, 1, 'one person → 1 person in the plan');
  assert.equal(plan.pets, 0, 'no dog → 0 pets');
  assert.equal(plan.children, 0, 'no children → 0 children');

  const pairThreeDays = read({
    hasTrip: true, durationDays: 3, activity: 'hike',
    crew: { people: 2 }, dogComing: false,
    cold: null, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  assert.ok(pairThreeDays.cards[0].kit.totalGrams > soloDay.cards[0].kit.totalGrams,
    'a longer trip with more people weighs more');
  assert.equal(pairThreeDays.cards[0].kit.people, 2, 'two people flow into the plan');
  assert.equal(pairThreeDays.cards[0].kit.days, 3, 'three days flow into the plan');

  // ── 3. CONDITIONS FLOW THROUGH ────────────────────────────────────────
  const coldTrip = read({
    hasTrip: true, durationDays: 2, activity: 'hike',
    crew: { people: 2 }, dogComing: false,
    cold: 0, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  const coldPlan = coldTrip.cards[0].kit;
  assert.ok(coldPlan.conditions.cold === true, 'cold context → condition.cold true in the plan');
  assert.ok(coldPlan.items.some(i => i.name.indexOf('Emergency Blanket') !== -1),
    'a cold trip adds the exposure blanket');

  const hotRainyTrip = read({
    hasTrip: true, durationDays: 2, activity: 'hike',
    crew: { people: 1 }, dogComing: false,
    cold: null, heat: 30, hasRain: true, windSpeed: null, uvIndex: 7
  });
  const hotPlan = hotRainyTrip.cards[0].kit;
  assert.ok(hotPlan.conditions.hot === true, 'heat context → condition.hot true');
  assert.ok(hotPlan.conditions.wet === true, 'rain context → condition.wet true');
  assert.ok(hotPlan.conditions.uv === true, 'high UV context → condition.uv true');

  // ── 4. COMPANIONS FLOW THROUGH ────────────────────────────────────────
  const dogTrip = read({
    hasTrip: true, durationDays: 1, activity: 'hike',
    crew: { people: 1 }, dogComing: true,
    cold: null, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  const dogPlan = dogTrip.cards[0].kit;
  assert.equal(dogPlan.pets, 1, 'dogComing → 1 pet in the plan');
  assert.ok(dogPlan.items.some(i => i.name.indexOf('Vet Wrap') !== -1),
    'a dog adds the paw wrap');
  assert.ok(dogPlan.notes.some(n => n.key === 'panel.firstAidKit.notePets'),
    'a dog adds the nearest-vet reminder');

  const kidsTrip = read({
    hasTrip: true, durationDays: 1, activity: 'hike',
    crew: { people: 2, children: 1 }, dogComing: false,
    cold: null, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  assert.ok(kidsTrip.cards[0].kit.notes.some(n => n.key === 'panel.firstAidKit.noteChildren'),
    'a child on the trip adds the weight-based-dosing reminder');

  // ── 5. CARD RENDERING SHAPE ───────────────────────────────────────────
  const card = soloDay.cards[0];
  assert.ok(Array.isArray(card.steps) && card.steps.length > 0,
    'the kit card prints steps the advice list can render');
  assert.ok(typeof card.title === 'object' && card.title.en && card.title.es,
    'the card title is a locale pair');
  assert.ok(typeof card.summary === 'object' && card.summary.en && card.summary.es,
    'the card summary is a locale pair');
  assert.equal(card.emoji, '🩹', 'the card carries the first-aid glyph');
  assert.ok(card.priority !== undefined && card.priority <= 3,
    'the kit is a high-priority card');
  assert.ok(card.why && Array.isArray(card.why), 'the card carries its why keys');

  // The card's summary mentions grams and line count from the real plan.
  assert.ok(card.summary.en.indexOf(String(plan.totalGrams)) !== -1,
    'the card summary names the plan total');
  assert.ok(card.summary.en.indexOf(String(plan.items.length)) !== -1,
    'the card summary names the plan line count');

  // Emergency blanket on a cold solo 2-day trip.
  const coldSolo = read({
    hasTrip: true, durationDays: 2, activity: 'hike',
    crew: { people: 1 }, dogComing: false,
    cold: 0, heat: null, hasRain: false, windSpeed: null, uvIndex: null
  });
  assert.ok(coldSolo.cards[0].kit.items.some(i =>
    i.name.indexOf('Emergency Blanket') !== -1 && i.quantity === 1),
    'a cold solo trip gets one blanket, not one per person');

  // ── 6. THE LINES THE CARD LISTS (what to bring) ────────────────────────
  // The card's whole job is telling the user WHAT TO BRING, so the list is read
  // back against the plan it came from — arithmetic included, because the
  // closet sums `weight × quantity` and the card's summary and the hero button
  // both quote the number this list has to add up to.
  const pairCard = pairThreeDays.cards[0];
  assert.ok(Array.isArray(pairCard.lines), 'the card carries the plan\u2019s lines');
  assert.equal(pairCard.lines.length, pairCard.kit.items.length,
    'one list row per plan line');
  assert.ok(pairCard.lines.length > 3, 'a multi-day trip lists more than a token few lines');

  let listedGrams = 0;
  for (const line of pairCard.lines) {
    assert.ok(line.name && typeof line.name === 'string', 'every row names the item to bring');
    assert.ok(Number.isInteger(line.quantity) && line.quantity >= 1,
      line.name + ': the row carries a whole count');
    assert.ok(Number.isFinite(line.grams) && line.grams > 0,
      line.name + ': the row carries the grams it contributes');
    assert.ok(line.why && line.tier, line.name + ': the row keeps the kit\u2019s own why + tier vocabulary');
    listedGrams += line.grams;
  }
  assert.equal(listedGrams, pairCard.kit.totalGrams,
    'the rows add up to the plan total (' + listedGrams + 'g vs ' + pairCard.kit.totalGrams + 'g)');

  for (let i = 0; i < pairCard.lines.length; i++) {
    const item = pairCard.kit.items[i];
    assert.equal(pairCard.lines[i].grams, item.weight * item.quantity,
      pairCard.lines[i].name + ': row grams = packed weight × quantity');
    assert.equal(pairCard.lines[i].quantity, item.quantity,
      pairCard.lines[i].name + ': row count = the plan\u2019s count');
  }

  // The lines a trip fact adds are IN the list, not only in the totals.
  assert.ok(dogTrip.cards[0].lines.some(l => l.name.indexOf('Vet Wrap') !== -1),
    'the pet line is listed for a trip with a dog');
  assert.ok(coldTrip.cards[0].lines.some(l => l.name.indexOf('Emergency Blanket') !== -1),
    'the exposure blanket is listed for a cold trip');

  // ONE copy of the totals (the summary + the hero button): the sentence that
  // used to open the steps is gone, so a third copy cannot contradict them.
  assert.ok(!card.steps.some(s => /\d+ g/.test(s.en)),
    'no step restates the grams \u2014 the summary and the list own that number');

  console.log('\nAll travel-helper-first-aid-bridge assertions passed.');
}

// Top-level await: the harness imports the real modules, so the body has to run
// after they resolve. A rejection here is an unhandled top-level rejection, so
// the test still fails loudly (and with a non-zero exit) rather than passing.
await run();
