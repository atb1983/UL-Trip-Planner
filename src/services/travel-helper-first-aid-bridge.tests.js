/** travel-helper-first-aid-bridge.tests.js — the Travel Helper panel's read of the
 * ultralight first-aid kit plan.
 *
 * WHAT THIS TESTS
 * ----------------
 * The bridge is a thin seam: it adapts the travel helper context into a
 * FirstAidKit.mjs input, asks the kit rules for a plan, and returns a card
 * record the advice list can render. The kit module is a real ESM module, so
 * the test loads it through the same window bridge the app registers in
 * index-shell.html (window.__fa) and then points the bridge sandbox's
 * window.__fa at that same object at runtime — the same separation the real
 * boot uses, where the kit module is loaded independently of the bridge.
 *
 * Run: node src/services/travel-helper-first-aid-bridge.tests.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bridgePath = path.join(__dirname, 'travel-helper-first-aid-bridge.mjs');
const kitPath = path.join(__dirname, 'FirstAidKit.mjs');

function loadKitModuleBody() {
  // Load the real ESM module source, strip its single `export` keyword so it
  // can run inside a CJS VM script, and return the body. The kit declares its
  // own top-level names; this body must not be concatenated with the bridge
  // body in the same script, because those namespaces collide.
  return fs.readFileSync(kitPath, 'utf8')
    .replace(/^\s*export\s+/gm, '');
}

function seedKitBridge(sandbox) {
  // Publish the kit on window.__fa exactly the way index-shell.html publishes
  // it for classic include consumers.
  sandbox.window.__fa = {
    buildFirstAidKit: sandbox.window.buildFirstAidKit,
    normalizeInput: sandbox.window.normalizeInput,
    missingInputs: sandbox.window.missingInputs,
    KIT_CATEGORY: sandbox.window.KIT_CATEGORY,
    KIT_SUBCATEGORY: sandbox.window.KIT_SUBCATEGORY
  };
}

function loadKitSandbox() {
  const sandbox = { window: { window: {} }, console, __fa: null };
  vm.createContext(sandbox);
  const script = loadKitModuleBody() +
    ';window.__fa = { buildFirstAidKit: buildFirstAidKit,' +
    ' normalizeInput: normalizeInput, missingInputs: missingInputs,' +
    ' KIT_CATEGORY: KIT_CATEGORY, KIT_SUBCATEGORY: KIT_SUBCATEGORY };\n';
  vm.runInContext(script, sandbox, { filename: 'FirstAidKit.mjs' });
  assert.ok(sandbox.window.__fa && typeof sandbox.window.__fa.buildFirstAidKit === 'function',
    'FirstAidKit.mjs loads and publishes its named exports on window.__fa');
  return sandbox;
}

function loadBridgeSandbox(kitSandbox) {
  // In production the bridge module imports the kit's named exports directly
  // from the same module instance the app loads. In this Node test we drift
  // from that shape for two unavoidable reasons: the bridge is ESM and the
  // test harness is CJS, so we cannot import the kit module from the bridge, and
  // the kit and the bridge declare the same top-level name `KIT_CATEGORY`, so
  // inlining both bodies into one VM script redeclares that name and fails.
  // The tested behaviour is therefore run the same way the real app runs it: the
  // bridge reaches the kit through window.__fa. The bridge still imports the
  // kit's category constants in production, so we validate those constants
  // against the same window.__fa bridge the bridge reads at runtime.
  const sandbox = { window: { window: {} }, console };
  vm.createContext(sandbox);

  const src = fs.readFileSync(bridgePath, 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const script = src + '\n;globalThis.TravelHelperFirstAidKit = window.TravelHelperFirstAidKit;';
  vm.runInContext(script, sandbox, { filename: 'travel-helper-first-aid-bridge.mjs' });
  assert.ok(sandbox.window.TravelHelperFirstAidKit &&
    typeof sandbox.window.TravelHelperFirstAidKit.readFirstAidKit === 'function',
    'travel-helper-first-aid-bridge.mjs loads and publishes readFirstAidKit');
  return sandbox;
}

function loadBridgeWithKit() {
  const kitSandbox = loadKitSandbox();
  const bridgeSandbox = loadBridgeSandbox(kitSandbox);

  // The bridge reaches the kit through window.__fa once the lazy loader
  // fires. Point the bridge sandbox's window at the kit sandbox's bridge so
  // the runtime path matches the real app, then call the read once so the
  // lazy loader fires against the real kit module.
  bridgeSandbox.window.__fa = kitSandbox.window.__fa;
  bridgeSandbox.window.TravelHelperFirstAidKit.readFirstAidKit({
    hasTrip: true, durationDays: 1
  });

  // The bridge forwards the kit module's canonical closet constants. Validate
  // those against the same window.__fa bridge the bridge reads at runtime, since
  // that is the single source of truth for the pair the kit module declares.
  assert.equal(
    bridgeSandbox.window.TravelHelperFirstAidKit.KIT_FIRST_AID_CATEGORY,
    kitSandbox.window.__fa.KIT_CATEGORY,
    'the bridge forwards the kit module KIT_CATEGORY');
  assert.equal(
    bridgeSandbox.window.TravelHelperFirstAidKit.KIT_FIRST_AID_SUBCATEGORY,
    kitSandbox.window.__fa.KIT_SUBCATEGORY,
    'the bridge forwards the kit module KIT_SUBCATEGORY');

  return {
    bridge: bridgeSandbox.window.TravelHelperFirstAidKit,
    kit: kitSandbox.window.__fa
  };
}

function run() {
  const { bridge, kit } = loadBridgeWithKit();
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

  console.log('\nAll travel-helper-first-aid-bridge assertions passed.');
}

run();
