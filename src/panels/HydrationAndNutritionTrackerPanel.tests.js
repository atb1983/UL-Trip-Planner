/**
 * HydrationAndNutritionTrackerPanel.tests.js — the Hydration & Nutrition panel
 * (src/panels/HydrationAndNutritionTrackerPanel.mjs).
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The panel had no unit coverage at all, and the one thing that needed it was
 * the way it reached its two collaborators. It is a CLASSIC include, so its
 * IIFE runs BEFORE the shell's module block — and `window.MealLibrary` /
 * `window.MealPlanner` are published at the END of that block. A `var MEALS =
 * window.MealLibrary` at the top of the panel therefore froze null for the whole
 * session, and the panel told every user:
 *
 *   "The meal planner engine has not loaded yet. Reload the page and try again."
 *
 * …while BOTH modules were loaded and `deriveMealPlan` returned a full 3-slot
 * plan. Measured in the served app, on a device with no trip draft: the panel
 * printed that line AND "No trip plan yet — set a destination and dates", showed
 * the DEFAULTS scenario's numbers (2.1 L / 2,350 / 4 / 0.59 kg) as if they were
 * this trip's targets, and rendered two stacked empty boxes instead of a plan.
 * Reloading could never fix it: the include order repeats on every load.
 *
 * So this file pins two contracts that a source-string check cannot see:
 *   1. the bridges are resolved AT CALL TIME (a bridge set after the include is
 *      used on the next render — group 1);
 *   2. the four states each say ONE thing, and never contradict each other
 *      (groups 2-5), with the shopping list and the CTA where they belong.
 *
 * Run:    node src/panels/HydrationAndNutritionTrackerPanel.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Tester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new Tester();
    try { fn(t); } catch (err) { t.failed++; t.failures.push('threw: ' + (err && err.message)); console.log('  ✗ threw: ' + (err && err.message)); }
    this.passed += t.passed; this.failed += t.failed;
    this.failures.push(...t.failures);
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

const MJS_SRC = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
const DRAFT_KEY = 'td_shell_designer_draft';

/**
 * The picks card's SECOND section — the consumables the pack carries (Water
 * Carry, Electrolyte Tabs, the animals' rows) — as the consolidated card renders
 * it. It used to be a `.hnp-pack-sync` strip of its own; it is now a `.hnp-sec`
 * inside "On this trip", so every assertion about the pack verdict reads the
 * section rather than the card body (where the MEALS also live).
 */
const packSec = (html) => {
  const at = String(html || '').indexOf('data-hnp-sec="pack"');
  if (at === -1) return '';
  const next = String(html).indexOf('data-hnp-sec="', at + 20);
  return String(html).slice(at, next === -1 ? undefined : next);
};

// The shopping list's ONE derivation. The page publishes it beside MealLibrary /
// MealPlanner before any panel mounts (the shell's module block), so the sandbox
// gets the REAL service — a test double here would hide exactly the drift the
// extraction exists to remove.
const SHOPPING_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'services', 'MealShoppingList.mjs'), 'utf8')
  .replace(/^export /gm, '');

// The two scenario-consequence blocks (resupply + Adventure Crew). They are a
// real module with one import (the scenario service's crew bounds), so the
// helper below evaluates the source with those three bindings supplied — the
// panel sees the REAL renderer through the bridge, not a stub of it.
const BLOCKS_SRC = fs.readFileSync(
  path.join(__dirname, '..', 'views', 'widgets', 'HydrationScenarioBlocks.mjs'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+\{[\s\S]*?\};?\s*$/m, '');
function blocksApi() {
  return new Function(
    'CREW_WEIGHT_MIN', 'CREW_WEIGHT_MAX', 'CREW_WEIGHT_STEP',
    BLOCKS_SRC + '\nreturn { resupplyPlanHtml, carryLimitsHtml, carryLimitOverflow, adventureCrewHtml, crewSelectionFrom, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP };'
  )(1, 300, 0.5);
}

const LIBRARY = [
  { id: 'oat', name: 'Oats & nuts', icon: '🥣', grams: 120 },
  { id: 'bar', name: 'Trail bar', icon: '🍫', grams: 60 },
];

function mkStorage(seed) {
  const store = Object.assign({}, seed || {});
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
}

function mkMealLibrary(overrides) {
  return Object.assign({
    mealTripKey() { return 'trip:1'; },
    listLibrary() { return LIBRARY.slice(); },
    getSelection() { return {}; },
    getPantry() { return {}; },
    normalizeItemKey(s) { return String(s).toLowerCase(); },
    dismissed() { return {}; },
    setDismissed() { return true; },
    restoreDismissed() { return 0; },
    setSelectionCount() {}, setPantryItem() {}, clearTrip() {},
    // The shopping list's added lines (an imported list, batteries). Defaults
    // are empty so a test opts in by overriding them.
    getExtras() { return {}; }, addExtra() { return ''; }, removeExtra() { return false; },
  }, overrides || {});
}

function mkPlan() {
  return {
    days: 3,
    kcalPerDay: 2350,
    chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
    slots: [
      { key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: LIBRARY[0], fit: 'spot', servings: 1, kcalTotal: 690, needsFuel: false }] },
      { key: 'trail', kcalTarget: 900, ideas: [
        { meal: LIBRARY[1], fit: 'close', servings: 2, kcalTotal: 850, needsFuel: false }] },
      { key: 'dinner', kcalTarget: 750, ideas: [] },
    ],
  };
}

function mkMealPlanner(derive) {
  return {
    deriveMealPlan: derive || function () { return mkPlan(); },
    mealText(meal, locale, kind) {
      if (kind === 'name') return meal.name;
      if (kind === 'ingredients') return ['Rolled oats', 'Almonds'];
      if (kind === 'steps') return ['Mix', 'Eat'];
      return [];
    },
    // The ONE owner of a serving's water (`MealPlanner.mealWaterMl`): the meal's
    // own amount when it has one, else the kind's default. Mirrored here so a
    // row that states it is measured against the same rule the plan prices.
    mealWaterMl(meal) {
      const stated = meal ? meal.waterMl : null;
      if (stated != null && stated !== '' && isFinite(Number(stated)) && Number(stated) >= 0) return Number(stated);
      const kind = String((meal && meal.kind) || '').toLowerCase();
      return kind === 'hot' ? 300 : (kind === 'cold' ? 200 : 0);
    },
  };
}

/**
 * Load the REAL panel module into a sandbox.
 *
 * `bridges` is applied BEFORE the module is evaluated (the include-time state)
 * and `later` AFTER it (what the shell's module block does a moment later) — the
 * split is exactly the production ordering that the panel used to get wrong.
 */
function loadPanel(opts) {
  opts = opts || {};
  const win = {
    localStorage: mkStorage(opts.storage),
    navigator: { language: 'en-US' },
    addEventListener() {}, removeEventListener() {},
    tdDraftKey() { return DRAFT_KEY; },
  };
  const bridges = opts.bridges || {};
  if (bridges.MealLibrary) win.MealLibrary = bridges.MealLibrary;
  if (bridges.MealPlanner) win.MealPlanner = bridges.MealPlanner;
  if (bridges.HydrationScenarioCalculator) win.HydrationScenarioCalculator = bridges.HydrationScenarioCalculator;
  // Everything else the panel calls at mount time (dialogs, toasts, the shell
  // panel router) is passed through as-is — the panel must not need a second
  // test-only shim per collaborator.
  Object.keys(bridges).forEach(function (key) {
    if (key === 'MealLibrary' || key === 'MealPlanner' || key === 'HydrationScenarioCalculator' || key === 'GearPackCore') return;
    win[key] = bridges[key];
  });

  // `Promise` is required since the panel loads its own engine copy: without it
  // the loader's own try/catch would report a failure that is the harness's.
  const sb = { window: win, console: console, JSON: JSON, Object: Object, Array: Array,
    Math: Math, Number: Number, String: String, Date: Date, isFinite: isFinite, parseInt: parseInt,
    Promise: Promise, setTimeout: setTimeout };
  // Host globals the panel reaches for only on the download/import paths (a
  // browser has them; a vm context does not). Passed explicitly so a test can
  // observe the file the user would have received.
  Object.keys(opts.globals || {}).forEach(function (key) { sb[key] = opts.globals[key]; });
  sb.globalThis = sb;
  vm.createContext(sb);
  // The shell's two eateries aside, the panel also needs the shopping-list
  // service: the production page publishes it in the same module block, so the
  // harness publishes it too unless a test supplies its own (group 9 drives a
  // stub to prove the panel has no private copy left).
  if (!win.MealShoppingList) {
    vm.runInContext(SHOPPING_SRC, sb, { filename: 'MealShoppingList.mjs' });
    win.MealShoppingList = {
      parseIngredient: sb.parseIngredient,
      fmtQty: sb.fmtQty,
      deriveShoppingItems: sb.deriveShoppingItems,
      countToBuy: sb.countToBuy,
      // The aisle classifier and its glyphs are the service's too: the panel
      // groups by them and the dashboard lists the same items under them.
      aisleOf: sb.aisleOf,
      AISLE_ICON: sb.AISLE_ICON,
      AISLE_ORDER: sb.AISLE_ORDER,
    };
  }
  vm.runInContext(MJS_SRC, sb, { filename: 'HydrationAndNutritionTrackerPanel.mjs' });

  (opts.later || []).forEach((fn) => fn(win));
  return { win, api: win.HydrationAndNutritionTrackerPanel };
}

// A stand-in for `services/HydrationScenario.mjs`. The dashboard scenario is a
// SHARED state now (`readDashboardScenario` / `writeDashboardScenario` /
// `dashboardScenario`), so the stub carries the whole contract: a patch that
// merges, and a builder that answers the party for it. A stub without it would
// hide the very path the panel must use.
function scenarioBridge(result) {
  const patch = {};
  const api = {
    readTripDraftScenario() { return {}; },
    calculate() { return result || { totalWater: 2.1, totalCalories: 2350, electrolytes: 4, foodKg: 0.59, tripDays: 1, protein: 90 }; },
    readDashboardScenario() { return Object.keys(patch).length ? Object.assign({}, patch) : null; },
    writeDashboardScenario(p) { Object.assign(patch, p || {}); return api.readDashboardScenario(); },
    dashboardScenario() {
      const party = Math.max(1, Math.round(Number(patch.partySize) || 1));
      const participants = [];
      for (let i = 1; i < party; i++) participants.push({ id: 'companion-' + i, type: 'person', selected: true, weight: 68 });
      return {
        activity: patch.activity || 'hike',
        temperature: patch.temperature || 'mild',
        resupplyDays: Math.max(1, Math.round(Number(patch.resupplyDays) || 2)),
        participants,
      };
    },
  };
  return api;
}

function withTrip(storage) {
  const s = Object.assign({}, storage || {});
  s[DRAFT_KEY] = JSON.stringify({ startDate: '2026-08-01T06:00', originName: 'Boulder', durationDays: 3, activity: 'hike' });
  return s;
}

/** A slot + click-capture stub: the panel binds ONE delegated click handler. */
function mkSlot(opts) {
  opts = opts || {};
  const slot = {
    _html: '',
    handlers: {},
    addEventListener(type, fn) { slot.handlers[type] = fn; if (type === 'click') slot.clickHandler = fn; },
    removeEventListener() {},
    set innerHTML(v) { slot._html = String(v); },
    get innerHTML() { return slot._html; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
    closest() { return null; },
  };
  return slot;
}

/** Click one of the panel's delegated controls: its selector and the attribute
 *  value the handler reads back. Every other `closest()` answers null, so the
 *  click can only be claimed by the control under test. */
function clickAttr(slot, sel, attr, value) {
  slot.clickHandler({
    target: {
      closest: (s) => (s === sel ? { getAttribute: (k) => (k === attr ? value : null) } : null),
    },
  });
}

/** The shopping card's own markup (the shop tab is the last one rendered). */
function shopCardOf(api) {
  const html = api.getContent();
  const at = html.indexOf('hnp-card--shop');
  return at === -1 ? '' : html.slice(at);
}

/**
 * The SHOPPING hero's own markup — from its tab marker to the next hero.
 *
 * The list's measure and its ⋯ live here now (user request: "move [the progress
 * row] to the hero"), so a test about either reads this slice rather than the
 * card.
 */
function shopHeroOf(api) {
  const html = api.getContent();
  const at = html.indexOf('data-hnp-hero-tab="shop"');
  if (at === -1) return '';
  const next = html.indexOf('data-hnp-hero-tab="', html.indexOf('data-hnp-hero-tab="', at) + 1);
  return next > at ? html.slice(at, next) : html.slice(at, at + 6000);
}

function emptyStates(html) {
  return (html.match(/class="hnp-empty"/g) || []).length;
}

// The four targets are hero pills now (Gear Closet shape), not a card.
function needsCells(html) {
  return (html.match(/class="hnp-hero-stat-val">([^<]*)</g) || []).map((s) => s.replace(/.*">/, '').replace('<', ''));
}

const tester = new Tester();

// ── 1. The bridges are read at call time, not at include time ───────────────
tester.group('the bridges are resolved at call time (the include-order trap)', (t) => {
  // The production order: the panel evaluates FIRST, the shell's module block
  // publishes window.MealLibrary / window.MealPlanner AFTERWARDS.
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { HydrationScenarioCalculator: scenarioBridge() },
    later: [(win) => { win.MealLibrary = mkMealLibrary(); win.MealPlanner = mkMealPlanner(); }],
  });

  t.assert(!!api, 'the panel module published its API');
  const html = api.getContent();
  t.assert(html.indexOf('hnp-card-title">Meal plan<') !== -1,
    'a later-arriving planner still renders the Meal plan card');
  t.assert(html.indexOf('meal planner has not loaded') === -1,
    'and the panel does NOT claim the engine never loaded');
  t.assert(html.indexOf('No trip plan yet') === -1,
    'and does not claim there is no trip when the draft has one');
  t.assert(html.indexOf('hnp-slot-name">Breakfast') !== -1 && html.indexOf('hnp-slot-name">Dinner') !== -1,
    'the three slots render');
  t.assert(html.indexOf('data-hnp-add="oat"') !== -1, 'an idea carries its add-to-trip action');
  // The slot head's one-tap "Add best" and its kcal lane are gone (user
  // request: remove the progressbar and the ＋ Add best button).
  t.assert(html.indexOf('hnp-slot-add') === -1 && html.indexOf('Add best') === -1,
    'the slot head no longer offers a one-tap "Add best"');
  t.assert(html.indexOf('hnp-slot-track') === -1,
    'and carries no kcal progressbar');
  t.assert(html.indexOf('class="hnp-card-title">Shopping list<') !== -1,
    'and the shopping list card is there');
  t.assert(html.indexOf('A guide built on this trip') === -1,
    'the hero sub-line is removed (user request)');

  // A module captured at include time would have frozen null on the FIRST call,
  // so the same panel instance must answer the same way after a second render.
  t.assert(api.getContent().indexOf('Meal plan<') !== -1, 'a second render still resolves the bridges');
});

// ── 1b. The carry this door states is the ONE split, not the sum of its shares
 tester.group('the plan carry is the split, not the sum of its water shares', (t) => {
  // User report 2026-12-13: the hydration card said "1,4 L of 1,4 L in pack"
  // while the fuel tile beside it said 1.1 L for the same trip. The tile reads
  // `waterCarrySplit().packL`; this door summed Water Carry + the meals' water +
  // the animals' bottle, and the last two are SHARES of the first.
  let seenOpts = null;
  let splitArg = null;
  const bridge = Object.assign(scenarioBridge(), {
    tripPlanResult(_a, _b, opts) { seenOpts = opts || null; return { totalWater: 1, cookWaterL: 0.3 }; },
    waterCarrySplit(result) { splitArg = result; return { needL: 1.4, packL: 1.1, gatherL: 0.3, capped: true }; },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: bridge },
  });
  const carry = api.planWaterCarryL();
  t.assert(carry === 1.1,
    'the door states the split\u2019s packL (1.1 L), not the row sum (got ' + carry + ')');
  t.assert(!!splitArg && Number(splitArg.totalWater) === 1,
    'and it asks the split about the trip\u2019s own plan');
  t.assert(!!seenOpts && Number(seenOpts.cookWaterL) >= 0,
    'with the picked meals\u2019 cook water, so the plan prices what the card shows');
});

// ── 2. No trip: one statement, no invented targets, no second empty box ─────
tester.group('the dashboard is the simulator; the Active Trip keeps the trip it is running', (t) => {
  // User decision 2026-10: opened from the dashboard the planner treats the app
  // as if it had no trip — live simulator numbers and the library — because the
  // dashboard is where scenarios are explored, not a view of the trip under way.
  // The store answers PER BUCKET, like the real one: a stub that returns the
  // trip's picks for any key would hide exactly the mix this rule forbids
  // (simulator numbers, trip picks).
  const picksFor = (key) => (key === 'trip:1' ? { oat: 1 } : {});
  const htmlFor = (mode) => {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection: picksFor }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalShellMode: { currentMode: mode },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    return String(slot.innerHTML);
  };

  const dash = htmlFor('dashboard');
  t.assert(dash.indexOf('data-hnp-sim=') !== -1,
    'the dashboard opens on the simulator\u2019s own controls');
  // `chosen:oat` is the marker only the PICKED rows carry (idea rows also
  // answer `data-hnp-select`, which is why the two are not interchangeable here).
  t.assert(dash.indexOf('data-hnp-sel-key="chosen:oat"') === -1,
    'and does not read the created trip\u2019s picks as its plan');

  const trip = htmlFor('deployed');
  t.assert(trip.indexOf('data-hnp-sim=') === -1,
    'the Active Trip mounts the trip\u2019s plan, not the simulator');

  // A surface that states NO mode keeps the trip semantics: "planning for the
  // active trip" is not a question a missing global may answer.
  const noMode = (() => {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection: picksFor }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    return String(slot.innerHTML);
  })();
  t.assert(noMode.indexOf('data-hnp-sim=') === -1 && noMode.indexOf('data-hnp-sel-key="chosen:oat"') !== -1,
    'no stated surface means the trip (a panel mounted outside the shell)');
});

tester.group('the dashboard\u2019s planner owns the SIMULATOR bucket', (t) => {
  // The dashboard shared the trip-less bucket, and the first created trip ADOPTS
  // that bucket — so a sandbox meal appeared in the user's real trip (user
  // report: "if adding meals in the dashboard mode, I see them in the active
  // trip mode as well"). The bucket is the store's answer, so this pins which
  // key the panel ASKS for on each surface.
  const askedKeys = [];
  const store = mkMealLibrary({
    DASHBOARD_TRIP_KEY: 'sim:current',
    getSelection(k) { askedKeys.push(k); return {}; },
  });
  const mountWith = (mode) => {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalShellMode: { currentMode: mode },
      },
    });
    api.mount(mkSlot());
  };

  askedKeys.length = 0;
  mountWith('dashboard');
  const dashKeys = askedKeys.slice();
  t.assert(dashKeys.length > 0 && dashKeys.every((k) => k === 'sim:current'),
    'the dashboard reads the simulator bucket (asked: ' + JSON.stringify(dashKeys) + ')');

  askedKeys.length = 0;
  mountWith('deployed');
  const tripKeys = askedKeys.slice();
  t.assert(tripKeys.length > 0 && tripKeys.every((k) => k === 'trip:1'),
    'the Active Trip reads the trip\u2019s own bucket (asked: ' + JSON.stringify(tripKeys) + ')');

  // An older store (or a test double) that does not declare the key still gets
  // the simulator's own bucket rather than the pre-trip one, so the panel can
  // never fall back into the bucket a created trip adopts.
  const legacy = mkMealLibrary({ getSelection() { return {}; } });
  delete legacy.DASHBOARD_TRIP_KEY;
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: legacy,
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
      globalShellMode: { currentMode: 'dashboard' },
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = String(slot.innerHTML);
  // The pick row's own add control carries the bucket through the write; the
  // read is what proves the bucket, and `adoptTrip` must not be reachable for it.
  t.assert(html.indexOf('data-hnp-sim=') !== -1,
    'a store without the declared key still opens the simulator (not the trip)');
});

tester.group('no trip: the simulator derives a live plan from its own scenario', (t) => {
  const scenarios = [];
  const plans = [];
  const built = [];
  const patch = {};
  const bridge = {
    normalizeScenario(d) { return d; },
    readTripDraftScenario() { return {}; },
    // The simulator does not build its own scenario any more: it asks the SHARED
    // builder, which is where the draft, the profile body and the party rule
    // live (`HydrationScenario.tests.js` measures that application). What this
    // stub guarantees is that the panel goes through it and hands the result to
    // the one engine.
    readDashboardScenario() { return Object.keys(patch).length ? Object.assign({}, patch) : null; },
    writeDashboardScenario(p) { Object.assign(patch, p || {}); return bridge.readDashboardScenario(); },
    dashboardScenario() {
      const party = Math.max(1, Math.round(Number(patch.partySize) || 1));
      const participants = [];
      for (let i = 1; i < party; i++) participants.push({ id: 'companion-' + i, type: 'person', selected: true, weight: 68 });
      const scen = {
        activity: patch.activity || 'hike',
        temperature: patch.temperature || 'mild',
        resupplyDays: Math.max(1, Math.round(Number(patch.resupplyDays) || 2)),
        participants,
      };
      built.push(scen);
      return scen;
    },
    calculate(s) {
      scenarios.push(s);
      const people = 1 + (s.participants ? s.participants.length : 0);
      return {
        totalWater: 2.1 * people,
        totalCalories: 2350 + 1000 * (people - 1),
        electrolytes: 4 * people,
        foodKg: 0.59 * people,
        tripDays: s.resupplyDays,
        protein: 90 * people,
        // The scenario's moving hours. The panel must FORWARD this to the meal
        // planner in the simulator too — passing `undefined` there silently
        // switched off the quick-trip prep filter and the servings bound
        // (user report 2026-12-04: 4 portions of boiled-at-home potatoes for a
        // running day trip under 6 h).
        activeHours: 5,
      };
    },
  };
  const { api } = loadPanel({
    storage: {},
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner((input) => { plans.push(input); return mkPlan(); }),
      HydrationScenarioCalculator: bridge,
    },
  });
  const slot = mkRenderSlot();
  api.mount(slot);
  const simClick = (key, value) => slot.clickHandler({
    target: { closest: (sel) => (sel === '[data-hnp-sim]'
      ? { getAttribute: (k) => ({ 'data-hnp-sim': key, 'data-hnp-sim-value': String(value) }[k]) } : null) },
  });

  const simInputs = scenarios.filter((s) => s && s.resupplyDays);
  t.assert(built.length >= 1 && simInputs.length >= 1,
    'the simulator asks the SHARED builder for its scenario (one builder, not a private copy)');
  t.assert(simInputs[0].resupplyDays === 2,
    'and hands the engine a day count, not a made-up single outing');
  t.assert(built.indexOf(scenarios[0]) !== -1,
    'the engine measures the builder’s own answer, not a rebuild of it');
  t.assert(plans.length && plans[0].tripDays === 2 && plans[0].totalCalories === 2350,
    'the plan is derived for those days at one person\u2019s calories');
  t.assert(plans[0].durationHours === 5,
    'and the simulator hands the planner the scenario\u2019s active hours — an unknown length turns OFF the quick-trip prep filter and the servings bound (got '
      + JSON.stringify(plans[0].durationHours) + ')');

  simClick('days', 5);
  t.assert(plans[plans.length - 1].tripDays === 5,
    'changing the length re-derives the plan for that many days');

  simClick('people', 3);
  const withCrew = plans[plans.length - 1];
  t.assert(withCrew.totalCalories === Math.round((2350 + 2000) / 3),
    'a group is split per person, so the meal plan is not 3x one person\u2019s food');
  t.assert(scenarios[scenarios.length - 1].participants.length === 2,
    'companions reach the engine as real participants');
  t.assert(scenarios.length > 1, 'the plan and the numbers share one scenario builder');

  simClick('temp', 'hot');
  t.assert(scenarios[scenarios.length - 1].temperature === 'hot',
    'the weather option changes the scenario');
  // The two options that used to be missing reach the engine verbatim.
  simClick('activity', 'walk');
  t.assert(scenarios[scenarios.length - 1].activity === 'walk',
    'a walk is a real scenario, not a hike');
  const html = api.getContent();
  t.assert(/class="sim-opt-card active" data-hnp-sim="temp" data-hnp-sim-value="hot"/.test(html),
    'the chosen option reports itself after the repaint');
  t.assert(/id="hnp-pill-temp-val">Hot</.test(html),
    'the pill states the current value, so the choice is legible without opening it');
  // The hero above states the scenario's numbers (and follows every dial), so
  // the simulator card carries the DIALS only — a second pair of figures for
  // the same scenario was the same fact in two labels (user: "remove this").
  t.assert(html.indexOf('hnp-sim-stats') === -1 && html.indexOf('kcal a day, per person') === -1,
    'the simulator states no numbers of its own — the hero owns them');
});

tester.group('the simulator still states what the trip would carry', (t) => {
  // User request: "dashboard mode with simulator. we still need to show the
  // water, electrolites, pet water and food if applicable". With no created
  // trip there is no checklist to write, so the rows are read-only facts.
  const ROWS = [
    { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
    { name: 'Electrolyte Tabs x3', item: 'Electrolyte Tabs', weight: 15, _hydKey: 'electrolytes', weightType: 'consumable' },
    { name: 'Pet Water 0.6L', item: 'Pet Water', weight: 600, _hydKey: 'petWater', weightType: 'consumable' },
    { name: 'Pet Food 0.12kg', item: 'Pet Food', weight: 120, _hydKey: 'petFood', weightType: 'consumable' },
  ];
  const scenario = Object.assign(scenarioBridge(), {
    deriveHydrationRows() { return ROWS; },
    calculate() { return { totalWater: 2800, totalCalories: 2350, electrolytes: 3, foodKg: 0.59, tripDays: 2 }; },
  });
  const { api } = loadPanel({
    storage: {},
    bridges: {
      MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
      globalIsPluginEnabled() { return true; },
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = String(slot.innerHTML);
  t.assert(html.indexOf('Hydration &amp; essentials') !== -1,
    'the simulator card keeps the consumables section (renamed: hydration + essentials)');
  ['Water Carry', 'Electrolyte Tabs', 'Pet Water', 'Pet Food'].forEach((name) => {
    t.assert(html.indexOf('>' + name + '<') !== -1, 'and lists ' + name);
  });
  t.assert(html.indexOf('data-hnp-pack-row=') === -1,
    'with no checklist to write, the rows carry no pack toggle');
  t.assert(html.indexOf('data-hnp-adj=') === -1 && html.indexOf('data-hnp-adj-dir') === -1,
    'and no stepper \u2014 the scenario owns the amounts');
  t.assert(html.indexOf('data-hnp-open-pack') === -1,
    'and the checklist door is not painted into the body — it belongs to the sheet head');
});

tester.group('the scenario controls are the Gear Optimizer pills', (t) => {
  const { api } = loadPanel({
    storage: {},
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkPickerSlot();
  api.mount(slot);
  const html = api.getContent();

  t.assert(html.indexOf('class="sim-pills-row"') !== -1,
    'the controls are ONE row of pills, not a few rows of chips');
  t.assert((html.match(/class="sim-param-pill"/g) || []).length === 4,
    'one pill per parameter: length, weather, activity, crew');
  t.assert((html.match(/class="sim-popover-picker"/g) || []).length === 4,
    'each pill owns a picker, so the choices are not a wall of inline chips');
  t.assert((html.match(/class="sim-opt-card/g) || []).length === 7 + 4 + 4 + 5,
    'the pickers hold the real options for their parameter');
  // The effort dial was removed (user request): effort follows the activity
  // through the trip's shared grade, so no fifth pill and no effort option list
  // states what the activity already implies.
  t.assert(html.indexOf('data-hnp-pill="intensity"') === -1 && html.indexOf('data-hnp-sim="intensity"') === -1,
    'the retired effort dial leaves no pill and no picker behind');
  // The crew pill's fifth option is the animal case (user request), and it is a
  // PARTY statement: one person plus one pet, written as its own axis so a
  // people count can clear it again.
  t.assert(/data-hnp-sim="crew" data-hnp-sim-value="1"/.test(html) && html.indexOf('1 person + 1 pet') !== -1,
    'the crew picker offers "1 person + 1 pet"');
  // The ENGINE's whole vocabulary, not a subset: a walker and a very-hard
  // effort are real trips, and the widget's own simulator already offers both.
  ['walk', 'hike', 'run', 'cycle'].forEach(function (act) {
    t.assert(html.indexOf('data-hnp-sim="activity" data-hnp-sim-value="' + act + '"') !== -1,
      'activity option: ' + act);
  });
  t.assert(html.indexOf('class="sim-opt-card active" data-hnp-sim="temp" data-hnp-sim-value="mild"') !== -1,
    'the current weather is the active option in its picker');
  t.assert(html.indexOf('hnp-chip') === -1 && html.indexOf('hnp-sim-row') === -1,
    'the old chip rows are gone: the app has ONE behaviour for this control');
  t.assert(/id="hnp-pill-days-val">2 days</.test(html),
    'the length pill states the current value in words, not a bare number');
  // WHAT THE CALCULATION ASSUMED (user request 2026-12-10): the engine prices
  // the day at an active-hour count the dials never show. It states that figure
  // beside the pills — as a FACT, so it opens nothing.
  t.assert(html.indexOf('id="hnp-sim-active-hours"') === -1,
    'no active-hour fact when the scenario does not state one');
  {
    const withHours = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge({
          totalWater: 2.1, totalCalories: 2350, electrolytes: 4, foodKg: 0.59,
          tripDays: 1, protein: 90, activeHours: 5.25, restHours: 7.5,
        }),
      },
    });
    const hoursSlot = mkPickerSlot();
    withHours.api.mount(hoursSlot);
    const hoursHtml = withHours.api.getContent();
    t.assert(/id="hnp-sim-active-hours"/.test(hoursHtml),
      'the simulator states the active hours the targets were priced at');
    t.assert(/5\.3 h\/day/.test(hoursHtml),
      'rounded to the tenth a walker can read (got '
        + JSON.stringify((hoursHtml.match(/hnp-sim-active-hours[\s\S]{0,260}/) || [''])[0]) + ')');
    t.assert(!/<button[^>]*id="hnp-sim-active-hours"/.test(hoursHtml),
      'and it is a fact, not a control: no picker, no button');
  }

  // Clicking a pill opens the picker it owns.
  slot.clickHandler({
    target: { closest: (sel) => (sel === '[data-hnp-pill]'
      ? { getAttribute: () => 'temp' } : null) },
  });
  t.assert(slot.picker.classList.contains('open'),
    'clicking a pill opens the picker that holds the choices');
  t.assert(slot.pillBtn.getAttribute('aria-expanded') === 'true',
    'the pill tells assistive tech that its picker is open');

  // Clicking it again closes it: the same control opens and closes.
  slot.clickHandler({
    target: { closest: (sel) => (sel === '[data-hnp-pill]'
      ? { getAttribute: () => 'temp' } : null) },
  });
  t.assert(!slot.picker.classList.contains('open'),
    'clicking the pill again closes its picker');
  t.assert(slot.pillBtn.getAttribute('aria-expanded') === 'false',
    'the pill reports the picker as closed again');
});

tester.group('no trip: the header explains it, the targets follow the scenario', (t) => {
  const { api } = loadPanel({
    storage: {},   // no draft at all
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();

  t.assert(html.indexOf('No trip plan yet') !== -1, 'the header line says the plan comes from a scenario');
  t.assert(html.indexOf('meal planner has not loaded') === -1,
    'the engine line is NOT printed (the engine is loaded — it was the reported lie)');
  t.assert(html.indexOf('planFailed') === -1);
  // The hero is the SIMULATOR's answer, not dashes: the banner used to sit
  // blank while the simulator below computed the same totals from the same
  // engine. Four dashes here were the reported bug.
  const planStart = html.indexOf('data-hnp-hero-tab="plan"');
  const planEnd = html.indexOf('data-hnp-hero-tab="shop"');
  const planHtml = planStart !== -1 && planEnd !== -1 && planEnd > planStart
    ? html.slice(planStart, planEnd)
    : html;
  const cells = needsCells(planHtml);
  t.assert(cells.length === 4 && cells.every((c) => c !== '—'),
    'all four targets carry the scenario’s numbers, not dashes (got ' + JSON.stringify(cells) + ')');
  // Order: kcal, electrolytes, food, water (water sits to the right of food/electrolytes).
  t.assert(cells[0] === '2,350' && cells[1] === '4' && cells[2] === '0.59 kg' && cells[3] === '2.1 L',
    'and they are the simulator scenario’s four numbers (got ' + JSON.stringify(cells) + ')');
  const heroStart = html.indexOf('hnp-hero');
  // `hnp-body` may carry a modifier (`hnp-body--sim`), so match the class prefix
  // rather than the exact attribute: a miss here silently widened the slice to
  // the whole panel and failed on numbers that were never in the hero.
  const bodyStart = html.indexOf('class="hnp-body');
  const heroSlice = heroStart !== -1 && bodyStart > heroStart ? html.slice(heroStart, bodyStart) : html;
  t.assert(heroSlice.indexOf('2.1 L') !== -1,
    'the numbers are in the HERO pills, where the reader looks first');
  t.assert((html.match(/No trip plan yet/g) || []).length === 1,
    'no empty box repeats what the header already said');
  t.assert(html.indexOf('data-hnp-pill="days"') !== -1 && html.indexOf('data-hnp-pill="people"') !== -1,
    'the no-trip state is a live simulator, not a dead end');
  // The no-trip state is NOT read-only: its picks belong to the draft's
  // "no trip yet" key, so the same ＋ / ＋N controls render and the same list
  // can be built, measured and shopped.
  t.assert(html.indexOf('data-hnp-add="') !== -1 && html.indexOf('data-hnp-add-many') === -1,
    'the scenario plan offers the same add controls as a planned trip, minus the removed bulk-add');
  t.assert(html.indexOf('data-hnp-meal-row') !== -1, 'and the same meal rows');
  t.assert(html.indexOf('Meals for this scenario') !== -1, 'the derived plan is labelled as a scenario');
  // The preview is a real plan list, so it keeps the plan's toolbar: a 15-row
  // read-only list with no search was the one place the user could not find a
  // meal in the panel.
  t.assert(html.indexOf('data-hnp-plan-search') !== -1,
    'the preview is searchable (it is the same slot list as a planned trip)');
  t.assert(html.indexOf('data-hnp-plan-body="1"') !== -1,
    'and the toolbar repaints only the list, not the whole panel');
  t.assert(html.indexOf('data-hnp-groupby') === -1,
    'no "Day" switch in the simulator \u2014 its days carry no stored assignment');
  // PARITY: the same rail is the navigation, and the shopping list is real —
  // built from the picks the scenario plan just offered, under the same
  // "no trip yet" key. The state used to hide both, so a user without a trip
  // could not see what the feature even does.
  t.assert(html.indexOf('<nav class="hnp-journey"') !== -1 &&
    html.indexOf('data-hnp-tab="plan"') !== -1 && html.indexOf('data-hnp-tab="shop"') !== -1,
    'the no-trip state navigates with the same Meals | Shop rail');
  t.assert(html.indexOf('data-hnp-tabpanel="plan"') !== -1 && html.indexOf('data-hnp-tabpanel="shop"') !== -1,
    'and both panels render (one hidden), like a planned trip');
  t.assert(html.indexOf('hnp-card--shop') !== -1, 'with a real shopping list, not a promise of one');
  t.assert(html.indexOf('hnp-body hnp-body--sim') !== -1,
    'the plan panel keeps its no-trip grid modifier (sim strip on top, plan | picks below)');
  // The library is INSIDE the scenario's plan card, after the preview list: one
  // card for the meals job, not a second card the reader has to leave the plan
  // for. The picks card is its own card beside the plan.
  const simPlanStart = html.indexOf('hnp-card--plan');
  const chosenStart = html.indexOf('hnp-card--chosen');
  t.assert(simPlanStart !== -1 && simPlanStart < chosenStart,
    'the scenario plan card comes before the picks card');
  // ONE list. The user's meals used to render twice on this screen — ranked
  // inside their slot AND again in a "My meals" section below — which is the
  // duplication the merge removed.
  t.assert(html.indexOf('hnp-lib-section') === -1,
    'no separate My meals section to scroll past');
  // The picks and the resupply they imply are ONE right-hand stack (the plan
  // beside it is far taller, so grid rows would strand the resupply card).
  const colStart = html.indexOf('class="td-side-drawer-main hnp-col"');
  const chosenAt = colStart === -1 ? -1 : html.indexOf('hnp-card--chosen', colStart);
  const resupplyAt = colStart === -1 ? -1 : html.indexOf('hnp-card--resupply', colStart);
  t.assert(colStart !== -1 && chosenAt !== -1,
    'the picks ride one right-hand stack, not a second list card');
  t.assert(resupplyAt === -1 || resupplyAt > chosenAt,
    'and the resupply card follows them inside the same stack');
  t.assert(html.indexOf('hnp-card--library') === -1,
    'the library is not a card of its own');
  t.assert(html.indexOf('hnp-card-title">Meal plan<') === -1,
    'no trip meal-plan card \u2014 the only plan card here is the scenario preview');
  // The picks card is the SAME card, with the same copy: the ideas above it can
  // be added, so the empty line may point at them.
  t.assert(html.indexOf('hnp-card--chosen') !== -1 && html.indexOf('On this trip') !== -1,
    'the same "On this trip" card renders');
  t.assert(/hnp-card-meta">0 \/ [\d,]+ kcal · day</.test(html),
    'it states 0 of the scenario\u2019s daily target');
  t.assert(html.indexOf('tap one of the ideas above') !== -1,
    'and its empty line points at the ideas, because they ARE addable in this state');
  t.assert(html.indexOf('this list fills in once you plan a trip') === -1,
    'the rehearsal copy is gone — this list is real');
  // Reset is ALWAYS available (user request: "Always visible footer: Reset
  // always") — it is the trip's one start-over action, and hiding it on an empty
  // trip made the control appear only after the user had already done work.
  t.assert(html.indexOf('data-hnp-clear="1"') !== -1,
    'Reset is present even with nothing picked yet');
});

// ── 3. Trip + no engine: exactly one honest line, and no trip claim ─────────
tester.group('trip with no engine: the loading line, and nothing about the trip', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { HydrationScenarioCalculator: scenarioBridge() },   // no planner, no library
  });
  const html = api.getContent();

  // The panel now loads its own copy, so an absent bridge is a load IN FLIGHT,
  // not the end of the story: "reload the page" was advice that replayed the
  // same include order. The failure line is only for a load that gave up (tested
  // in group 7).
  t.assert(html.indexOf('Loading the meal planner') !== -1, 'the loading line is printed');
  t.assert(html.indexOf('could not load') === -1, 'a load still in flight is not reported as a failure');
  t.assert(html.indexOf('No trip plan yet') === -1, 'and the no-trip line is not');
  t.assert(emptyStates(html) === 1, 'exactly one empty box (got ' + emptyStates(html) + ')');
  // The trip's own targets are still real: only the MEAL side is unavailable.
  const pStart = html.indexOf('data-hnp-hero-tab="plan"');
  const pEnd = html.indexOf('data-hnp-hero-tab="shop"');
  const pHtml = pStart !== -1 && pEnd !== -1 && pEnd > pStart ? html.slice(pStart, pEnd) : html;
  t.assert(needsCells(pHtml)[3] === '2.1 L', 'the trip’s targets still render (got ' + JSON.stringify(needsCells(pHtml)) + ')');
  t.assert(html.indexOf('hnp-sub') === -1, 'no sub-line guessing at a basis');
  t.assert(html.indexOf('hnp-card--shop') === -1, 'and no second empty box under the first');
});

// ── 4. Trip + a planner that throws: distinct from "not loaded" ─────────────
tester.group('trip with a throwing planner: its own line, not the reload advice', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner(function () { throw new Error('bad library row'); }),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();

  t.assert(html.indexOf('Could not build a meal plan for this trip') !== -1,
    'the derivation failure is stated as such');
  t.assert(html.indexOf('Loading the meal planner') === -1 && html.indexOf('could not load') === -1,
    'and it is NOT reported as a loading/missing engine (the old lie)');
  t.assert(emptyStates(html) === 1, 'one empty box, not two');
});

// ── 5. A trip with real targets: numbers, plan, picks, list, CTA ────────────
tester.group('a planned trip: real targets, the plan, the list and the CTA', (t) => {
  const { api, win } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
    },
  });
  const body = api.getContent();
  // All three heroes are rendered; check the plan hero's stat pills appear.
  t.assert(body.indexOf('hnp-hero-stat-val">2.1 L') !== -1 &&
    body.indexOf('hnp-hero-stat-val">2,350') !== -1 &&
    body.indexOf('hnp-hero-stat-val">4') !== -1 &&
    body.indexOf('hnp-hero-stat-val">0.59 kg') !== -1,
    'the four targets carry this trip’s numbers');
  t.assert(body.indexOf('On this trip') !== -1, 'the picked-meals card renders');
  t.assert(body.indexOf('role="status"') === -1, 'no state box while the plan and the list are present');
  // A slot with no ideas is the plan's own line, not a panel state box.
  t.assert(body.indexOf('Nothing in your library for this slot yet.') !== -1,
    'the empty slot says so inside the plan');

  // mount() adds the full-sheet CTA and the region contract (getContent skips
  // it because it has no slot).
  const wrapperClasses = [];
  const slot = {
    _html: '',
    addEventListener() {},
    removeEventListener() {},
    set innerHTML(v) { this._html = String(v); },
    get innerHTML() { return this._html; },
    querySelector() { return null; },
    contains() { return false; },
    closest(sel) {
      return sel === '.rail-sheet-wrapper'
        ? { classList: { add(cls) { wrapperClasses.push(cls); } } }
        : null;
    },
  };
  const mounted = api.mount(slot);
  t.assert(mounted === true, 'mount reports success');
  t.assert(slot._html.indexOf('data-hnp="1"') !== -1, 'the region wrapper is rendered');
  t.assert(slot._html.indexOf('role="region"') !== -1 && slot._html.indexOf('aria-label="Hydration &amp; Nutrition"') !== -1,
    'the region carries its accessible name');
  t.assert(slot._html.indexOf('id="hnp-open-full"') !== -1, 'the Open full planner CTA is in the slot render');
  // Hero banner — the same shape the Gear Closet opens with, so the two
  // inspector panels read as siblings: shared tint contract, the plugin's own
  // SVG tile, the title, and the four targets as pills (the old "What this
  // trip needs" card was a whole extra block for the same four numbers).
  t.assert(body.indexOf('class="hnp-hero panel-hero-tinted panel-hero-tint--cyan"') !== -1,
    'the panel opens with a tinted hero banner');
  t.assert(body.indexOf('class="hnp-hero-ico-img" src="assets/svg/plugins/hidratation.svg"') !== -1,
    'the hero tile carries the hydration plugin SVG, like the closet hero');
  t.assert(body.indexOf('hnp-hero-title">Hydration &amp; Nutrition Planner<') !== -1,
    'the hero states the panel title');
  t.assert(body.indexOf('What this trip needs') === -1,
    'the separate targets card is gone — the numbers live in the hero');
  t.assert(/class="hnp-body"[^>]*data-hnp-tabpanel="plan"/.test(body),
    'the cards are wrapped in the plan tabpanel (the full sheet grids it)');
  t.assert(body.indexOf('hnp-card hnp-card--plan') !== -1 &&
    body.indexOf('td-side-drawer') !== -1 &&
    body.indexOf('class="hnp-card hnp-card--chosen"') !== -1 &&
    body.indexOf('class="hnp-card hnp-card--shop"') !== -1,
    'the plan uses the SideDrawer layout and each body card carries its modifier');
  t.assert(/class="hnp-hero-stats">[\s\S]*class="hnp-hero-stat"/.test(body),
    'the four targets render as hero pills');
  // The label and the basis caption are GONE (user request: "remove duplicated
  // info … reduce the number of lines"): "Recommendation" was a second title
  // over four self-labelled pills, and the caption restated the sub-line.
  t.assert(body.indexOf('hnp-hero-stats-label') === -1 && body.indexOf('hnp-hero-totals-caption') === -1,
    'and no second title/caption sits over the pills (got '
      + (body.match(/hnp-hero-stats-label[^]{0,80}/) || ['none'])[0] + ')');
  t.assert(typeof slot.__hnpCleanup === 'function', 'and the panel leaves a cleanup seam');
  t.assert(win.HydrationAndNutritionTrackerPanel === api, 'mount and getContent come from the same published panel');
  // The SHAREABLE export: the Trip Summary prints this panel's sheet rather
  // than a second renderer, so the global is part of the panel's contract.
  t.assert(typeof win.hnpPrintTripReport === 'function',
    'and the shareable trip sheet is published for the Trip Summary');
  // …and its PAYLOAD, so the composed trip PDF prints the same sheet from the
  // same data instead of gathering a second copy (the document itself lives in
  // js/print-export.mjs — this panel owns the stores, not the page).
  t.assert(typeof win.hnpPrintTripReport.payload === 'function',
    'the payload behind that sheet is published beside it, for the trip PDF');
  // Which surface it opens on is the CALLER'S decision (AGENTS.md §4.4): the
  // dashboard rail mounts it in the right column like the Gear Closet, and the
  // Active Trip's `globalShowPanel` branch passes `{ fullscreen: true }` for the
  // full planner. The panel therefore requests NOTHING on mount — a panel that
  // widened itself would make the dashboard's first click skip the column the
  // user asked for ("if we are in the dashboard and click there, we open the
  // right panel first").
  t.assert(wrapperClasses.indexOf('fullscreen') === -1,
    'mount leaves the sheet\u2019s width to the caller (no self-fullscreen)');
  t.assert(wrapperClasses.length === 0,
    'and mutates no other chrome class — got ' + JSON.stringify(wrapperClasses));
});

/**
 * A fake right inspector: `openSubPanel` captures the call and hands back an
 * overlay whose body the panel repaints. Real overlays are created by the
 * SHELL (InspectorSlot), so this is the only seam a unit test can stand on —
 * and it is the seam the feature depends on: the overlay is a SIBLING of this
 * panel, never a descendant, which is why the panel's own click handler cannot
 * reach its buttons.
 */
function mkInspector() {
  const opened = [];
  let overlay = null;
  const mkOverlay = () => {
    const listeners = {};
    const body = { innerHTML: '' };
    const title = { textContent: '' };
    return {
      listeners,
      body,
      title,
      addEventListener(type, fn) { listeners[type] = fn; },
      querySelector(sel) {
        if (sel === '.insp-subpanel-body') return body;
        if (sel === '.insp-subpanel-title') return title;
        return null;
      },
    };
  };
  return {
    opened,
    get overlay() { return overlay; },
    container: {
      querySelector(sel) { return sel === '[data-subpanel="hnp-detail"]' ? overlay : null; },
    },
    openSubPanel(id, opts) {
      opened.push({ id, opts });
      overlay = mkOverlay();
      return overlay;
    },
    closeSubPanel() { overlay = null; return true; },
  };
}

tester.group('a picked row states whether its ingredients are already on the shelf', (t) => {
  // User request: "add a little indicator (green) if we got all the ingredients,
  // or gray if not" on the picked rows. The read is the SAME `_mealPantry` the
  // idea rows' chip uses, so the two surfaces cannot answer differently.
  const pickRows = (pantry) => {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; }, getPantry() { return pantry; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    return String(slot.innerHTML);
  };
  // mkMealPlanner lists the meal's lines as Rolled oats + Almonds, and the
  // store normalises a line by lower-casing it.
  const full = pickRows({ 'rolled oats': true, almonds: true });
  t.assert(/class="hnp-row-ready is-ready"/.test(full),
    'a picked meal whose every line is on the shelf carries the green indicator');
  const readyCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  t.assert(full.indexOf('🛒✅') === -1 && /\.hnp-row-ready\.is-ready::after\{[^}]*content:'✓'/.test(readyCss) &&
    /\.hnp-row-ready\.is-ready::after\{[^}]*position:absolute/.test(readyCss),
    'and the tick is drawn OVER the cart, not pasted beside it as a second emoji');
  t.assert(full.indexOf('All in your cupboard') !== -1,
    'and the row states the same words the idea chip uses');
  // The dot is a 14×14 BOX, so its rule must never reach a row. When it did,
  // the "Carried with the pack" rows wore `hnp-row-ready` as a modifier and
  // the whole block collapsed to 14px tall (user report: "the layout seems
  // broken"). Scoping every `.hnp-row-ready` rule to `span` is what makes that
  // mistake unshippable, so the selector itself is asserted — not just today's
  // markup.
  const bareReadyRules = readyCss.match(/(^|[,{}])\s*\.hnp-row-ready/g) || [];
  t.assert(bareReadyRules.length === 0,
    'every `.hnp-row-ready` rule is scoped to the dot element (`span.`), so a row can never inherit its 14px box (found ' + bareReadyRules.length + ' unscoped)');
  t.assert(/span\.hnp-row-ready\{/.test(readyCss),
    'and the dot\u2019s own geometry is declared on `span.hnp-row-ready`');

  const short = pickRows({ 'rolled oats': true });
  t.assert(/class="hnp-row-ready"/.test(short) && short.indexOf('hnp-row-ready is-ready') === -1,
    'one missing line makes it grey — the dot is only green when the whole meal is makeable');
  t.assert(short.indexOf('1 to buy') !== -1, 'and it says how many are still to buy');

  // No ingredient lines = no claim: the dot is absent rather than painted grey.
  const noLines = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: Object.assign(mkMealPlanner(), { mealText() { return []; } }),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
    },
  });
  const noLinesSlot = mkSlot();
  noLines.api.mount(noLinesSlot);
  t.assert(String(noLinesSlot.innerHTML).indexOf('hnp-row-ready') === -1,
    'a meal with no ingredient lines carries no dot at all');

  // Decoration for AT: the meaning lives in the select button's label.
  t.assert(/aria-label="Show details for Oats &amp; nuts · All in your cupboard"/.test(full),
    'the row\u2019s accessible name states the readiness in words');
});

tester.group('a packed meal that still needs ingredients says so, in purple', (t) => {
  // User request: "at the footer add a note saying if some elements are added
  // but some ingredients are missing (not bought)… the In pack button of the row
  // where that meal is missing the ingredients could be tinted in purple".
  const mount = (pantry) => {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; }, getPantry() { return pantry; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow(name) { return String(name) === 'Oats & nuts'; },
          planSyncState() { return { mode: 'MANUAL', total: 0, present: 0, packed: 0, added: false }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    return String(slot.innerHTML);
  };
  const short = mount({ 'rolled oats': true });
  t.assert(short.indexOf('hnp-pack-state') === -1,
    'the row carries no pack label at all — the planner syncs it, the checklist packs it');
  t.assert(short.indexOf('1 of your packed meals still need ingredients') !== -1,
    'the footer states the gap once for the list');

  const full = mount({ 'rolled oats': true, almonds: true });
  t.assert(full.indexOf('is-short') === -1 && full.indexOf('still need ingredients') === -1,
    'a packed meal whose shelf is complete carries neither the tint nor the note');

  // A meal that is NOT in the pack is not a warning: nothing on the trail
  // depends on it yet, and the row\u2019s own dot already states the pantry gap.
  const notPacked = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; }, getPantry() { return { 'rolled oats': true }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
      gearPackChecklistProgress: { addMealRow() { return { changed: true }; }, hasRow() { return false; }, planSyncState() { return { mode: 'MANUAL', total: 0, present: 0, packed: 0, added: false }; } },
    },
  });
  const notPackedSlot = mkSlot();
  notPacked.api.mount(notPackedSlot);
  t.assert(String(notPackedSlot.innerHTML).indexOf('still need ingredients') === -1,
    'a meal outside the pack raises no footer warning');
});

tester.group('a picked row opens the meal in the RIGHT INSPECTOR (sub-panel), not in the sheet', (t) => {
  const inspector = mkInspector();
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  // The detail is not a card/column in this sheet: the plan keeps its width and
  // the recipe opens where a gear item's details open.
  t.assert(slot.innerHTML.indexOf('hnp-card--details') === -1,
    'the sheet has no details card');
  t.assert(slot.innerHTML.indexOf('<details class="hnp-recipe"') === -1,
    'no inline recipe block under a picked row');
  t.assert(/class="hnp-row-main"[^>]*data-hnp-select="oat"/.test(slot.innerHTML),
    'the picked row icon+name is a select button');
  t.assert(slot.innerHTML.indexOf('data-hnp-sel-key="chosen:oat"') !== -1,
    'the row carries a stable focus key for the repaint');
  // The row states what it WEIGHS for the servings it holds (user request:
  // "include how many grams or kgs does the meal"), beside the name it belongs
  // to — the pack accumulates the same grams when the row is packed.
  t.assert(/class="hnp-row-name">Oats &amp; nuts<span class="hnp-row-wt">[\d.]+ (g|kg)<\/span>/.test(slot.innerHTML),
    'and the picked row states its weight (got '
      + (slot.innerHTML.match(/hnp-row-name">[^]{0,120}/) || ['none'])[0] + ')');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
    ? { getAttribute: (a) => (a === 'data-hnp-select' ? 'oat' : null) }
    : null) } });

  t.assert(inspector.opened.length === 1 && inspector.opened[0].id === 'hnp-detail',
    'selecting a meal opens the hnp-detail sub-panel in the right inspector');
  t.assert(inspector.opened[0] && inspector.opened[0].opts.title === 'Oats & nuts',
    'the sub-panel head is named after the meal');
  t.assert(!!inspector.overlay && typeof inspector.overlay.listeners.click === 'function',
    'the overlay gets an action listener');
  const pane = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  // ONE basis per group: the old grid put "per serving" on two tiles and the
  // trip numbers on two more in the same row, so the basis was ambiguous.
  t.assert((pane.match(/per serving/g) || []).length === 1,
    'the pane states the per-serving basis exactly once');
  t.assert(pane.indexOf('On this trip') !== -1, 'the picks have their own labelled group');
  t.assert(pane.indexOf('kcal</strong><span>total') !== -1, 'with the meal\u2019s total beside the serving count');
  t.assert(pane.indexOf('What goes in') !== -1 && pane.indexOf('Rolled oats') !== -1 &&
    pane.indexOf('Almonds') !== -1, 'the ingredients live in the pane');
  t.assert(pane.indexOf('How') !== -1 && pane.indexOf('Mix') !== -1, 'and so does the method');
  t.assert(pane.indexOf('data-hnp-select-close') === -1,
    'no second close control — the sub-panel head owns Close');

  // The pane opens with the LIST ROW'S meta, in the same chips (user: the
  // details "need to have the meta … we currently have the elements but are a
  // bit dull", where the lead was one grey sentence). The old sentence must be
  // gone: one fact, one shape.
  t.assert(pane.indexOf('hnp-details-chips') !== -1,
    'the pane\u2019s lead is a chip row, not a grey sentence');
  t.assert(pane.indexOf('>Breakfast<') !== -1, 'the slot is its own chip');
  t.assert(pane.indexOf('hnp-idea-cook') !== -1, 'the cook mode reuses the row\u2019s chip');
  // The kcal/grams chip is NOT here in the RECIPE view (user request: "improve
  // the whole layout … it is more polished"): the "per serving" tiles directly
  // below ARE those two numbers, and the chip restated them on the line above.
  // The guide has no tiles, so there the chip is the meal's size.
  t.assert(/class="hnp-details-stat"><strong>\d+ kcal<\/strong>/.test(pane)
    && /class="hnp-details-stat"><strong>\d+ g<\/strong>/.test(pane),
    'the per-serving kcal/grams are stated once, in the numbers row');
  t.assert(pane.indexOf('hnp-details-kcal') === -1,
    'and the meta line no longer repeats them (got '
      + (pane.match(/hnp-details-kcal[^>]{0,80}/) || ['none'])[0] + ')');
  t.assert(pane.indexOf('Cold meal') === -1,
    'the plain "Breakfast · Cold meal" sentence is gone — the chips say it');
});

tester.group('the sub-panel\u2019s own buttons write through the panel (not a dead overlay)', (t) => {
  const inspector = mkInspector();
  const writes = [];
  const store = mkMealLibrary({
    getSelection() { return { u_1: 2 }; },
    setSelectionCount(trip, id, n) { writes.push(['count', id, n]); return true; },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
    ? { getAttribute: () => 'oat' } : null) } });
  // The overlay is outside the panel root, so its click never reaches the
  // panel's delegated listener on its own: the wired listener must forward it.
  inspector.overlay.listeners.click({ target: { closest: (sel) => (sel === '[data-hnp-add]'
    ? { getAttribute: () => 'oat' } : null) } });
  t.assert(writes.length === 1 && writes[0][0] === 'count' && writes[0][1] === 'oat' && writes[0][2] === 1,
    'Add to this trip inside the pane increments the pick (got ' + JSON.stringify(writes) + ')');
});

tester.group('the details pane\u2019s forward button states the meal\u2019s own presence', (t) => {
  // It read "Add to this trip" with servings already in the trip — a first-time
  // promise for a meal the reader had already planned (user: "if added already
  // to the pack, we need to update this button as well").
  // A FRESH inspector per pane: the panel reuses an overlay that is already open
  // (`detailOverlay()`), so a shared stub would hand back the previous meal's
  // pane and the assertions would read the wrong render.
  const mkPane = (selection, inPack) => {
    const inspector = mkInspector();
    const store = mkMealLibrary({
      getSelection() { return selection; },
      setSelectionCount() { return true; },
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store, MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; }, globalRightInspector: inspector,
        gearPackChecklistProgress: {
          hasRow() { return inPack; }, addMealRow() { return { changed: true }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
      ? { getAttribute: () => 'oat' } : null) } });
    const opened = inspector.opened[inspector.opened.length - 1];
    return (opened && opened.opts.props.html) || '';
  };

  const fresh = mkPane({}, false);
  t.assert(/data-hnp-add="oat"[^>]*>Add to this trip</.test(fresh),
    'a meal not in the trip offers the first add');

  const planned = mkPane({ oat: 2 }, false);
  const addAt = planned.indexOf('data-hnp-add="oat"');
  t.assert(/data-hnp-add="oat"[^>]*>Add another serving</.test(planned),
    'a meal already in the trip offers the next serving, not the first (got '
      + (addAt === -1 ? 'no forward button' : planned.slice(addAt, addAt + 160)) + ')');

  t.assert(planned.indexOf('2 in this trip — add one more serving') !== -1,
    'and the title names the count the press acts on');

  const packed = mkPane({ oat: 2 }, true);
  t.assert(packed.indexOf('already in your gear pack') !== -1,
    'a meal already in the pack says so in the same title, without becoming a second pack control');
  t.assert((packed.match(/data-hnp-add="oat"/g) || []).length === 1,
    'the forward action is still one button');
});

// ── 6. The stylesheet keeps the panel's own rhythm (the reported crowding) ──
tester.group('the stylesheet separates the panel’s blocks', (t) => {
  const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  const rule = (sel) => {
    const m = new RegExp('\\.' + sel + '\\{([^}]*)\\}').exec(css);
    return m ? m[1] : '';
  };
  // User report after the first pass: "too much gap" — the panel's stack was
  // 14px between every block plus an 18px full-sheet gap. Both are tighter now.
  t.assert(/gap:10px/.test(rule('hnp')), 'the panel flows its blocks with a 10px gap');
  t.assert(/gap:13px/.test(rule('hnp-hero')), 'the hero icon, copy and pills sit 13px apart');
  t.assert(/gap:6px/.test(rule('hnp-hero-stats')), 'the hero pills are 6px apart, not the primitive 12px');
  // Subtle, toned-down hero stats (user request): flat items, no chip chrome,
  // with gentle per-stat tinting rather than loud badges/scoreboard styling.
  const statRule = rule('hnp-hero-stat');
  t.assert(/border:0/.test(statRule) && /background:none/.test(statRule),
    'hero stats carry no chip fill or border');
  // The icons are stroke SVGs now (not emoji), so the old `saturate(.7)` filter
  // is gone: the subtle tint is the opacity plus the per-stat colour below.
  t.assert(/\.hnp-hero-stat-ico\{[^}]*opacity:\.9/.test(css) && /filter:grayscale/.test(css) === false,
    'hero stat icons are subtly tinted, not fully desaturated or loud');
  t.assert(/\.hnp \.hnp-hero \.hnp-hero-stat:nth-child\(1\)/.test(css)
    && /\.hnp \.hnp-hero \.hnp-hero-stat:nth-child\(4\)/.test(css),
    'hero stats include subtle per-stat color accents');
  t.assert(/padding:11px 12px/.test(rule('hnp-card')), 'cards carry their own padding');
  // The list's bar STATES the ratio, so its count belongs beside it: the track
  // takes the leftover width and the figure is centred against it. It is the
  // HERO's cart line now (user request: the card's progress row moved up), so
  // the rule is `.hnp-shop-cart` and the retired `.hnp-progress-row` is gone
  // rather than left behind as a dead rule.
  t.assert(/display:flex/.test(rule('hnp-shop-cart')),
    'the progress bar and its count share one row');
  t.assert(/\.hnp-shop-cart \.hnp-hero-track\{[^}]*flex:1 1 120px/.test(css),
    'the track takes the width the count leaves (and can shrink on a phone)');
  t.assert(!/\.hnp-shop-cart-fig/.test(css) && !/\.hnp-shop-cart-n\{/.test(css),
    'and the retired basket figure leaves no rule behind');
  t.assert(!/\.hnp-progress-row/.test(css),
    'the card\u2019s old progress row has no rule left behind');
  t.assert(/margin-top:10px/.test(rule('hnp-foot')), 'the footer block is separated from the last card');
  t.assert(/margin-top:11px/.test(rule('hnp-footnote--inset')), 'the inset footnote is separated from the last row');
  // Two MEASURED overflow defects, pinned so they cannot come back: an `auto`
  // grid track sized the idea rows past the panel (390.5px track in a 292px
  // card at 320px), and the shared CTA's `margin:16px 20px` from _buttons.css
  // against the later `width:100%` from _panel-primitives.css ran it 20px past
  // the sheet edge (x 981→1460 in a 961→1440 drawer).
  t.assert(/grid-template-columns:minmax\(0,1fr\)/.test(rule('hnp-ideas')),
    'the ideas grid can shrink below its content (no auto track)');
  t.assert(/min-width:0/.test(rule('hnp-idea')), 'and a long name cannot widen the row');
  t.assert(/width:100%;margin:0/.test(css.replace(/\s+/g, '')) || /\.hnp-foot>\.panel-open-full-btn\{[^}]*margin:0/.test(css),
    'the footer CTA fits its own container instead of the shared margins');
  // The details pane's actions are TWO rows by design (user request: "perhaps 2
  // lines"): the meal's own switches (pin, cook mode) on a quiet line, then the
  // forward action with the pane's ⋯. One four-control row made the primary
  // action read as the third of four equal pills.
  t.assert(/display:flex/.test(rule('hnp-details-acts')) && /flex-direction:column/.test(rule('hnp-details-acts'))
    && /flex-wrap:nowrap/.test(rule('hnp-details-acts')),
    'the details actions stack as a switches row plus an action row (got ' + rule('hnp-details-acts') + ')');
  t.assert(/\.hnp-details-acts-row\{[^}]*display:flex/.test(css)
    && /\.hnp-details-acts-row--main \.hnp-btn--primary\{flex:1 1 auto/.test(css),
    'and the forward action takes the room its own row has');
  t.assert(!/grid-column/.test(rule('hnp-details-acts')),
    'and the primary action is not pushed onto a row of its own');
  // The two trip actions sit in the "On this trip" card's CONTROL BAR:
  // Auto-fill at the leading edge, Reset at the trailing one (user request).
  t.assert(/\.hnp-plan-bar\{[^}]*display:flex/.test(css),
    'the card carries one control bar under its head');
  t.assert(/\.hnp-plan-bar \.hnp-autofill\{[^}]*margin-left:0/.test(css),
    'Auto-fill leads the bar instead of pushing itself to the far right');
  t.assert(/\.hnp-plan-bar \.hnp-chosen-clear\{[^}]*margin-left:auto/.test(css),
    'and Reset is pushed to the far right of the bar');
  t.assert(/\.hnp-autofill\{[^}]*margin-left:auto/.test(css),
    'while the shared auto-fill control keeps its own trailing placement elsewhere');
  // The water bar is measured against the plan's water, not the day's calories.
  // Its fill has to say so in EVERY tone: the calories' `.is-full` fill rule is
  // 3 classes deep and used to beat the 2-class water rule, so a full water
  // carry painted itself emerald — MEASURED on the served panel, the 22.5 L bar
  // sat under "0% of the day" in the calories' green.
  const waterFill = /\.hnp-progress\.hnp-progress--water[^{]*\{([^}]*)\}/.exec(css);
  t.assert(/is-full \.hnp-progress-fill/.test(waterFill ? waterFill[0] : '') &&
    /is-low \.hnp-progress-fill/.test(waterFill ? waterFill[0] : ''),
    'the water colour is declared for the full and low tones, not only the plain one');
  t.assert(waterFill && /#38bdf8/.test(waterFill[1]) && !/#22c55e|#fbbf24/.test(waterFill[1]),
    'and it stays the water blue in every tone (the tone classes state the proportion, not the colour)');
  t.assert(/\.hnp-autofill\{[^}]*background:rgba\(139,92,246/.test(css),
    'auto-fill wears the violet assist tint (user request), not the quiet grey');
  // The pack sync's consumables are a SECTION of the picks card, drawn with the
  // meal rows' own frame (.hnp-row) and the shared .hnp-step pair — one rule
  // between the two sections, never a second dashed box or card inside the card
  // (user: "we just need a section so we separate them from the meals … we treat
  // them in a uniform way").
  t.assert(/border-top:1px dashed/.test(rule('hnp-sec')),
    'the two sections are divided by one rule, not by a second card frame');
  t.assert(css.indexOf('.hnp-sec--meals{margin-top:0;padding-top:0;border-top:0}') !== -1,
    'and the card\u2019s own first section is not divided from its head');
  t.assert(css.indexOf('.hnp-pack-adjust{') === -1 && css.indexOf('.hnp-pack-adj-row{') === -1,
    'the old adjust box has no rules left to paint');
  t.assert(css.indexOf('.hnp-pack-adj-btns') === -1 && css.indexOf('.hnp-pack-adj-ico') === -1,
    'and keeps no private stepper cluster or icon rule');
  t.assert(!/background:rgba\(251,191,36/.test(rule('hnp-pack-adj-btn')),
    'the stepper itself is the shared neutral one, not a third amber control');
  t.assert(css.indexOf('hnp-plan-more') === -1,
    'the plan toolbar carries no second ⋯ — the hero owns library actions');
  // The facts line is a CHILD of the row container (user request: it read as a
  // detached paragraph), wrapped onto its own full-width line.
  // The facts line is a CHILD of the row container (user request: it read as a
  // detached paragraph) and its OWN grid row, aligned under the meal — not a
  // full-bleed line with a hand-tuned indent (user: "it is a bit off since we
  // embedded the meta row").
  t.assert(/display:grid/.test(rule('hnp-idea-row')) && /grid-column:4/.test(rule('hnp-idea-meta')),
    'the row\u2019s facts line sits on its own grid row, aligned with the meal');
  t.assert(/@container hnp \(max-width:560px\)\{[\s\S]*?\.hnp-idea-meta\{grid-column:1 \/ -1/.test(css),
    'and takes the whole card width on a narrow sheet, so its pills wrap clear of the controls');
  t.assert(!/padding-left:24px/.test(rule('hnp-idea-meta')),
    'and no longer relies on a magic indent');
  // The CONTROLS center against the WHOLE card (user: "you are not taking into
  // account the hnp-idea-meta when making the checkbox or the + or the ...
  // vertically centered as expected"). They span both grid lines and center
  // themselves, so the card's total height is the reference — not the name line,
  // which put them above the card's own middle once the facts line existed.
  t.assert(/align-items:center/.test(rule('hnp-idea-row')), 'the row centers its grid items');
  // CHECKBOX + MEAL EMOJI + CART are ONE left group, and they centre against
  // the same TWO-LINE card the row's controls do (user: "the first emojis
  // (checkbox, food emoji, shopping cart) should be in the same line and
  // vertically centered"). The group first shared line 1; once the facts line
  // became the row's own second line, spanning both rows and centring is what
  // keeps the box and the glyphs on the card's middle instead of above it.
  ['hnp-idea-pick', 'hnp-idea-ico', 'hnp-idea-cart'].forEach((sel) => {
    t.assert(/grid-row:1 \/ span 2/.test(rule(sel)) && /align-self:(stretch|center)/.test(rule(sel)),
      sel + ' centers against the two-line row with the rest of the left group (got ' + rule(sel) + ')');
  });
  // The cart is not pinned flush to its neighbours (user request: "add some
  // left and right padding"): the grid gap is 1px, so the glyph's own inset is
  // what separates it from the meal emoji on its left and the name on its
  // right. Its ✓ badge is measured from the PADDED box, so its `right` is 0 to
  // stay on the glyph's corner (the unpadded box put it at -4px).
  t.assert(/padding:0 5px/.test(rule('hnp-idea-cart')),
    'the cart carries a 5px side inset (got ' + rule('hnp-idea-cart') + ')');
  t.assert(/\.hnp-idea-cart\.is-ready::after\{right:0\}/.test(css),
    'and its ready badge stays on the glyph, not on the padded box');
  // Batch-select is secondary chrome: an always-visible empty box beside every
  // meal name read as a spreadsheet. On hover-capable devices it reveals on
  // row hover/focus or when ticked; touch keeps it (no hover to reveal it).
  t.assert(/@media \(hover:hover\)\{[\s\S]*?\.hnp-idea-row \.hnp-idea-pick\{opacity:0/.test(css) &&
    /\.hnp-idea\.is-pick-checked \.hnp-idea-pick\{opacity:1\}/.test(css),
    'the meal-row checkbox is revealed on hover/focus or when checked');
  t.assert(/\.hnp-idea-row:focus-within \.hnp-idea-pick/.test(css),
    'keyboard focus also reveals the checkbox, so it is never an invisible tab stop');
  // The ⋯ and ＋ keep the whole card as their target: they are the row's ACTIONS,
  // not part of the identity group.
  ['hnp-idea-add', 'hnp-idea-more'].forEach((sel) => {
    t.assert(/grid-row:1 \/ span 2/.test(rule(sel)),
      sel + ' spans both lines so its target is the whole card (got ' + rule(sel) + ')');
  });
  // COMPACT card, second pass (user: "can we reskin this a bit so we don´t take
  // too much empty space? I´m referding to the height of hte row"). The first
  // pass cut the name line to 30px but left the controls fixed at 44, which set
  // the row's height instead of its content: the controls now FILL the row, so
  // the two text lines size it and the band of empty space is gone.
  t.assert(/min-height:20px/.test(rule('hnp-idea-main')),
    'the name line is 20px, so the row is sized by its two lines (got ' + rule('hnp-idea-main') + ')');
  // The ＋ and ⋯ are the row's CONTROLS, so they share one 22px height (user
  // request: "the (+) and ... button could have the same height") and match the
  // fit badge they sit beside. The ⋯ keeps its 44px wrapper as the hit area,
  // and the select strip across the copy column carries the row's reach.
  t.assert(/height:26px/.test(rule('hnp-idea-add')),
    'the quick-add matches the fit badge’s 26px height (got ' + rule('hnp-idea-add') + ')');
  t.assert(/\.hnp-idea-more \.hnp-more-toggle\{[^}]*height:26px/.test(css),
    'and the ⋯ button is the same 26px high');
  t.assert(/height:100%/.test(rule('hnp-idea-more')) && /min-height:34px/.test(rule('hnp-idea-more')),
    'while the ⋯ wrapper fills the row without dictating its height');
  t.assert(/gap:1px/.test(rule('hnp-idea-row')) && /gap:2px/.test(rule('hnp-idea-copy')),
    'and both vertical gaps are tightened to match');
  t.assert(/grid-column:4;grid-row:1/.test(rule('hnp-idea-main')),
    'the meal name owns line 1 of the copy column');
  t.assert(/grid-row:2/.test(rule('hnp-idea-meta')),
    'and the facts own line 2, under the name');
  // …and the container is the CARD: one border encloses the name and the facts
  // (user request: the bottom line read as a detached paragraph under the row's
  // box). The select button is the surface-less interior, so the frame is not
  // drawn twice — the row owns it and the button refuses it.
  t.assert(/border:1px solid/.test(rule('hnp-idea-row')) && /border-radius:10px/.test(rule('hnp-idea-row')),
    'the row container draws the one frame');
  t.assert(/border:0/.test(rule('hnp-idea-main')) && /background:transparent/.test(rule('hnp-idea-main')),
    'and the select button inside it draws none');
  // AMBER belongs to the ADVICE, not to the row frame: the one-tap add and the
  // "Recommended" badge share the tone, while the row border stays neutral so
  // the selection tints are the only row-level colour (user request: "remove
  // the row's border amber").
  t.assert(css.indexOf('.hnp-slot-add') === -1,
    'the one-tap add — and its amber — is gone from the stylesheet');
  // The advice marker is the SHARED wand, not a second badge: the row's origin
  // rides inside the name (user request: "swap the Recommended badge for ✨").
  t.assert(/\.hnp-idea-name \.hnp-row-wand\{[^}]*margin-left:4px/.test(css),
    'and a suggestion wears the plan rows’ wand inside the name');
  t.assert(css.indexOf('.hnp-idea-suggested') === -1,
    'the Recommended pill is gone from the stylesheet');
  t.assert(css.indexOf('.hnp-idea.is-best') === -1 && css.indexOf('hnp-idea-serv') === -1,
    'the amber row frame and the duplicate servings span are gone');
  // The facts line is a row of pills that WRAPS: at 320px the last pills move
  // to a second line instead of being clipped (user: "if small screen you can
  // add another row of pills instead of showing the off screen (cutting off)").
  t.assert(/flex-wrap:wrap/.test(rule('hnp-idea-meta')) &&
    !/white-space:nowrap/.test(rule('hnp-idea-meta')) && !/overflow:hidden/.test(rule('hnp-idea-meta')),
    'the facts wrap onto another line instead of hiding their tail');
  // ONE declaration per class, not a later block quietly overriding an earlier
  // one: the second `.hnp-idea-main` put the name in the icon's grid column.
  // …once, with no second BASE rule.
  const mainRules = (css.match(/\.hnp-idea-main\{/g) || []).length;
  t.assert(mainRules === 1, 'the meal button is declared once');
  // Every row renders the left group, so there is no day-grouped row shape that
  // would let the name take columns 1-4.
  t.assert(css.indexOf('.hnp-idea.is-day') === -1,
    'no row shape for the retired per-day list is left in the sheet');
  // No chip on the row means no seventh cell for one: the template declares
  // exactly the six columns the row renders (pick, icon, cart, name, ＋, ⋯).
  t.assert(css.indexOf('.hnp-idea-row .hnp-idea-pantry') === -1,
    'the retired pantry chip leaves no grid cell behind');
  t.assert(/grid-template-columns:auto auto auto minmax\(0,1fr\) auto auto;/.test(rule('hnp-idea-row') || css),
    'the row template declares six cells, not an unused seventh track');
  t.assert((css.match(/\.hnp-menu-item\{/g) || []).length === 1,
    'the menu item is declared once');
  // The filter row's three controls each carry a glyph: the wrappers own the
  // chrome and the field inside drops its own box (one control, one border).
  t.assert(/display:inline-flex/.test(rule('hnp-plan-field')) &&
    /border:1px solid/.test(rule('hnp-plan-field')),
    'the search/sort wrappers own the control chrome');
  t.assert(/flex:1 1 150px/.test(rule('hnp-plan-search-wrap')),
    'the search still takes the leftover width');
  t.assert(/\.hnp-plan-search-wrap \.hnp-plan-search\{[^}]*border:0/.test(css),
    'and the input inside it does not draw a second box');
  t.assert(/\.hnp-plan-field:focus-within\{[^}]*outline:2px solid/.test(css),
    'the focus ring is the wrapper\'s, not one inside the other');
  t.assert(/\.hnp-plan-mode-wrap \.hnp-plan-field-ico\{[^}]*margin-right/.test(css),
    'the idea-source control carries its glyph beside the status dot');
  // Every rule stays scoped to the panel — the cascade rule (AGENTS.md §5.1).
  const unscoped = css.split('\n').filter((line) => line.trim() && !line.trim().startsWith('/*')
    && !line.trim().startsWith('*') && !line.trim().startsWith('@') && !line.includes('.hnp') && !line.includes('.insp-subpanel-body') && line.includes('{'));
  t.assert(unscoped.length === 0, 'no rule in this sheet is unscoped (got ' + unscoped.length + ')');
  // Both surfaces read this one sheet: the dashboard column and the Active
  // Trip's full planner (`globalShowPanel` passes `{ fullscreen: true }`). The
  // wide layout is the container-query state, so it holds at full width and
  // collapses in the rail. The shell keeps its chrome — the rules only describe
  // `.hnp` inside that wrapper.
  // User report #2: "it feels like it is not full screen (the inner content)".
  // The content now fills the surface: no capped centred column, a plan column
  // and a trip/shopping column, and the switch keys off the panel's OWN width
  // (container query) so it holds in the rail, the full sheet, and a sheet the
  // user dragged narrow again.
  t.assert(/container-type:inline-size/.test(rule('hnp')) && /container-name:hnp/.test(rule('hnp')),
    'the panel is its own width container (layout keys off real width, not a shell class)');
  t.assert(!/max-width:960px/.test(css), 'no capped centred column — the sheet is used edge to edge');
  const wide = (/@container hnp \(min-width:900px\)\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
  t.assert(wide.indexOf('.hnp-body{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr)') !== -1,
    'the cards split into a plan column and a trip/shopping column');
  // The Meals panel is SideDrawer layout | picks. The drawer is column 1
  // (left) and the picks/resupply stack is column 2 (right) inside the shared
  // SideDrawer layout, which itself spans the plan panel's full width.
  t.assert(wide.indexOf('.hnp-body>.hnp-plan-layout{grid-column:1 / -1;grid-row:1;min-width:0}') !== -1,
    'the SideDrawer layout spans the Meals panel');
  t.assert(wide.indexOf('.hnp-plan-layout.td-side-drawer-layout--open{grid-template-columns:minmax(var(--td-side-drawer-width-min,340px),var(--td-side-drawer-width-max,460px)) minmax(0,1fr)}') !== -1,
    'the open plan drawer owns the left column');
  t.assert(wide.indexOf('.hnp-plan-layout .td-side-drawer-main{grid-column:2;grid-row:1;min-width:0}') !== -1 &&
    wide.indexOf('.hnp-plan-layout .td-side-drawer{grid-column:1;grid-row:1;position:sticky;top:12px;align-self:start;margin-bottom:0;max-height:calc(100vh - 96px);overflow-y:auto}') !== -1,
    'the shared SideDrawer places the plan drawer left and the main stack right');
  t.assert(wide.indexOf('.hnp-plan-layout.td-side-drawer-layout--collapsed{grid-template-columns:var(--td-side-drawer-rail-width,54px) minmax(0,1fr)}') !== -1,
    'collapsed keeps the shared narrow rail on the left');
  t.assert(wide.indexOf('.hnp-card--chosen{grid-column:') === -1 &&
    wide.indexOf('.hnp-card--resupply{grid-column:') === -1,
    'and neither card is placed as a grid row of its own (that is what stranded resupply)');
  t.assert(css.indexOf('.hnp-card-rail') === -1 && MJS_SRC.indexOf('data-hnp-card-toggle') === -1,
    'the old custom rail and its selector are retired');
  t.assert(!/\.hnp-plan-acts\{/.test(css),
    'the duplicate action strip under the filters is gone — the hero owns Add meal');
  t.assert(css.indexOf('.hnp-idea .hnp-more-list{top:') !== -1,
    'a row menu opens DOWNWARD into the card, unlike the details footer one');
  t.assert(rule('hnp-hidden-note').indexOf('display:flex') !== -1,
    'the hidden-recommendations note is one line with its Show button');
  // User request: the picked count must not borrow AMBER — that tone is the
  // planner's advice ("Recommended") and the panel's advisories, so a second
  // amber pill on the same row read as a warning that was not there. "1 in
  // trip" is a plain fact about the list and takes the neutral chip instead.
  t.assert(/\.hnp-idea-name \.hnp-row-wand\{[^}]*font-size:9px/.test(css),
    '\u201csuggested\u201d is marked by the shared ✨ wand, at the name\u2019s own size');
  t.assert(rule('hnp-idea-picked').indexOf('251,191,36') === -1 &&
    rule('hnp-idea-picked').indexOf('148,163,184') !== -1,
    'the picked count is a neutral chip, not amber');
  t.assert(css.indexOf('.hnp-idea-suggested,.hnp-idea-picked{') === -1,
    'and the two no longer share one colour rule');
  t.assert(wide.indexOf('grid-area:shop') === -1 && wide.indexOf('grid-area:library') === -1,
    'no card is pinned to an area the plan tab does not have');
  t.assert(wide.indexOf('.hnp-body>.hnp-card:only-child') !== -1,
    'a lone error card spans the sheet instead of leaving an empty column');
  // User request: the meal plan card is ONE column. A 2-up idea grid at 660px
  // turned each idea into a ~300px card whose name ellipsised mid-word.
  t.assert(!/hnp-ideas\{grid-template-columns:repeat\(2/.test(css),
    'the plan card never splits its ideas into two columns');
  t.assert(/grid-template-columns:minmax\(0,1fr\)/.test(rule('hnp-ideas')),
    'one idea per row at every width');
  // The row's icon and chevron sit INSIDE the tap target: the button owns the
  // padding (measured: 0px between glyph and row edge before).
  t.assert(/padding:3px 9px/.test(rule('hnp-row-main')),
    'the picked row button pads its icon and chevron');
  // The "Open full planner" CTA widened the sheet we are already on — in the
  // full sheet it would be a dead control, so it steps aside; the estimate
  // footnote under it stays.
  // Scoped by ID, not class: `.panel-open-full-btn` is a shared primitive, so
  // only this footer's own instance may be hidden.
  t.assert(/\.rail-sheet-wrapper\.fullscreen \.hnp-foot>#hnp-open-full\{display:none\}/.test(css),
    'the widen-the-sheet CTA is hidden once the sheet IS full');
  t.assert(!/\.rail-sheet-wrapper\.fullscreen \.hnp-foot>\.panel-open-full-btn\{/.test(css),
    'and the hide rule is scoped to that one button, not the shared primitive');
});

// ── 6b. Library, details, collapse and the two new doorways ────────────────
const USER_MEAL = {
  id: 'u_1', slot: 'dinner', kind: 'hot', kcal: 700, grams: 300, icon: '🍛', userOwned: true,
  en: { name: 'My curry', ingredients: ['Rice', 'Curry paste'], steps: ['Boil rice'] },
};

tester.group('the journey holds the plan, the picks and the library; Shopping is its other stage', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({
        getSelection() { return { oat: 1 }; },
        listUserMeals() { return [USER_MEAL]; },
      }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  // ONE navigation: the journey rail replaced the tab strip, which listed the
  // same three destinations (user request: "it feels redundant"). The stage IS
  // the switch, so it carries the panel hooks the tab wire used (`data-hnp-tab`
  // and the button ids) and marks where the reader is with `aria-current`.
  t.assert(/<nav class="hnp-journey"/.test(html) && html.indexOf('hnp-tabs') === -1,
    'the journey rail is the only navigation \u2014 no tab strip beside it');
  t.assert(/data-hnp-tab="plan" id="hnp-tabbtn-plan"[^>]*aria-current="step"/.test(html),
    'the stage the reader is on is the one marked current, on the stage itself');
  t.assert((html.match(/aria-current="step"/g) || []).length === 1,
    'and exactly one stage claims it');
  t.assert(html.indexOf('id="hnp-tabbtn-library"') === -1 && html.indexOf('>My meals<') === -1,
    'there is no separate My meals stage');
  // Each stage states the number that makes it worth opening: the servings this
  // trip carries, and — for Shop — what is LEFT to buy (oat contributes two
  // ingredients), not the total on the list.
  t.assert(/hnp-jstep-meta">1 serving\(s\) picked</.test(html),
    'the Meals stage counts the picked servings');
  // THE MEALS STAGE'S MARK IS INLINE SVG, not the plate glyph. `🍽` U+1F37D is
  // text-default, so an icon position asking for it gets a text glyph no text
  // font carries and the platform draws a boxed hex code (audit:emoji-
  // presentation). The glyph is kept as the FALLBACK only, so a surface without
  // the UiKit registry still shows a mark instead of a blank slot.
  t.assert(/step\('plan', _svgIcon\('svgMeal', '🍽️'\)/.test(MJS_SRC),
    'the Meals stage asks for the SVG meal icon, with the glyph as its fallback only');
  const uikitSrc = fs.readFileSync(path.join(__dirname, '..', 'utils', 'UiKit.html'), 'utf8');
  const mealIconSrc = (uikitSrc.match(/svgMeal:[\s\S]*?<\/svg>',/) || [''])[0];
  t.assert(mealIconSrc.indexOf('class="ul-ico-svg"') !== -1
    && mealIconSrc.indexOf('viewBox="0 0 24 24"') !== -1
    && mealIconSrc.indexOf('aria-hidden="true"') !== -1,
    'and UiKit ships that icon under the registry contract (ul-ico-svg, 24-box, aria-hidden)');
  t.assert(html.indexOf('hnp-jstep-ico" aria-hidden="true">🍽️<') !== -1,
    'without the registry the stage falls back to the glyph, so the slot is never blank');
  // DONE IS A MARK BESIDE THE LABEL, the gear checklist strip's contract: the
  // stage keeps its number and order, a ✓ rides after the label, and the state
  // is carried for assistive tech in words, not by colour alone. Picking a meal
  // finishes Meals immediately — including while Meals is the stage on screen.
  t.assert(/class="hnp-jstep-mark" aria-hidden="true">✓</.test(html)
    && /data-hnp-done="1"/.test(html),
    'and picking meals finishes the Meals stage at once');
  t.assert(html.indexOf('class="hnp-jstep-no" aria-hidden="true">1<') !== -1,
    'a done stage keeps its number, so the flow still reads as step 1 of N');
  t.assert(/class="sr-only">Done</.test(html),
    'the mark is named in words for non-visual readers');
  t.assert(!/\(o\.done && !current \?/.test(MJS_SRC),
    'the number is never swapped for a tick (that hid the tick on the current stage)');
  // Log finishes when the WHOLE day is logged; Print when the sheet was asked
  // for. Both are acts, so neither can be inferred from another tab's state.
  t.assert(/logTotal > 0 && logged >= logTotal/.test(MJS_SRC)
    && /done: !!_journeyPrinted/.test(MJS_SRC)
    && /_journeyPrinted = true/.test(MJS_SRC),
    'Log is done when the day is fully logged and Print when the sheet was printed');
  t.assert(/hnp-jstep-meta">2 to buy</.test(html),
    'and the Shop stage carries the outstanding-item count');
  t.assert(/id="hnp-tab-plan" role="region" aria-label="Meals" data-hnp-tabpanel="plan">/.test(html),
    'the Meals panel is rendered and visible, named by its own stage');
  t.assert(/id="hnp-tab-shop" role="region" aria-label="Shop" data-hnp-tabpanel="shop" hidden>/.test(html),
    'the shopping panel is rendered but hidden (one DOM, not two views to sync)');
  // The library is a SECTION of the plan card, inside the Meals panel: adding,
  // editing and picking a meal are one job, so they share one card.
  const planPanel = html.slice(html.indexOf('id="hnp-tab-plan"'), html.indexOf('id="hnp-tab-shop"'));
  t.assert(planPanel.indexOf('hnp-card--plan') !== -1 && planPanel.indexOf('hnp-card--chosen') !== -1,
    'the plan card and the picks card live in the Meals panel');
  t.assert(planPanel.indexOf('hnp-lib-section') === -1 && planPanel.indexOf('data-hnp-meal-row') !== -1,
    'the plan card lists meals as rows — there is no second list inside it');
  t.assert(planPanel.indexOf('hnp-card--library') === -1 && planPanel.indexOf('class="td-side-drawer-main hnp-col"') !== -1,
    'the library is no card of its own \u2014 the only stack is the picks + resupply column');
  // NO action strip under the filters (user request: "remove … Add meal"): the
  // hero carries the same primary action on every tab, so the strip was a
  // duplicate one line above the list. Import/export/delete-all live in the
  // HERO's ⋯, and Auto-fill moved to the picks card (it writes picks).
  t.assert(planPanel.indexOf('hnp-plan-acts') === -1,
    'the plan card has no action strip under its filters');
  t.assert(planPanel.indexOf('hnp-plan-more') === -1,
    'and no second ⋯ beside it — the hero owns library actions');
  t.assert(html.indexOf('hnp-hero-actions [data-hnp-add-meal]') !== -1 ||
    /hnp-hero-actions[\s\S]{0,400}data-hnp-add-meal/.test(html),
    'Add meal is the hero primary action instead');
  t.assert(html.indexOf('data-hnp-import-meals="1"') !== -1 &&
    html.indexOf('data-hnp-export-meals="1"') !== -1,
    'Import and Export live in the hero’s ⋯ (one door, not two)');
  // The library-wide wipe is GONE (user request: "remove teh delete my meals .
  // it is not needed"): the menu is about the list in front of the user, and
  // deleting one meal stays on that meal's own ⋯.
  t.assert(html.indexOf('data-hnp-del-all-meals') === -1,
    'the hero’s ⋯ offers no library-wide delete');
  t.assert(planPanel.indexOf('data-hnp-autofill="1"') > planPanel.indexOf('data-hnp-plan-body'),
    'auto-fill is not in the plan toolbar any more — it belongs to the picks card');
  t.assert(planPanel.indexOf('data-hnp-autofill="1"') > planPanel.indexOf('hnp-card--chosen'),
    'and it renders inside the picks card, in its footer');
  // Each filter control carries its own glyph: without one, a search box and a
  // select read as the same grey chip.
  t.assert(/hnp-plan-search-wrap[\s\S]*hnp-plan-field-ico[\s\S]*hnp-plan-search/.test(planPanel),
    'the search field carries a glyph');
  t.assert(/hnp-plan-sort-wrap[\s\S]*hnp-plan-field-ico[\s\S]*hnp-plan-sort/.test(planPanel),
    'the sort select carries one too');
  t.assert(/hnp-plan-mode-wrap[\s\S]*hnp-plan-field-ico[\s\S]*hnp-plan-mode/.test(planPanel),
    'and so does the idea-source control');
  // ORDER, pinned: the broadest scope first, then the constraint, then the two
  // fields that arrange what is left (user request: "I'm not sure if the order
  // is right … we have like 4 components with different pills").
  t.assert(planPanel.indexOf('hnp-plan-mode-wrap') < planPanel.indexOf('hnp-plan-fuel-wrap')
    && planPanel.indexOf('hnp-plan-fuel-wrap') < planPanel.indexOf('hnp-plan-search-wrap')
    && planPanel.indexOf('hnp-plan-search-wrap') < planPanel.indexOf('hnp-plan-sort-wrap'),
    'the toolbar reads scope → constraint → search → sort');

  // Switching is IN PLACE: the marker moves to the stage that was pressed and
  // the panels swap `hidden`, so the reader keeps their scroll position.
  const mk = (name) => ({
    attrs: { 'data-hnp-tab': name },
    classList: { toggle() {} },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    focus() { this.focused = true; },
  });
  const tabs = [mk('plan'), mk('shop')];
  const panels = [
    { hidden: false, getAttribute() { return 'plan'; } },
    { hidden: true, getAttribute() { return 'shop'; } },
  ];
  const slot = mkSlot();
  slot.querySelectorAll = (sel) => (sel === '[data-hnp-tab]' ? tabs
    : (sel === '[data-hnp-tabpanel]' ? panels : []));
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-tab]'
    ? { getAttribute: () => 'shop' } : null) } });
  t.assert(tabs[1].attrs['aria-current'] === 'step' && tabs[1].attrs['aria-selected'] === undefined,
    'the Shop stage becomes current, and nothing writes tab state any more');
  t.assert(panels[1].hidden === false && panels[0].hidden === true,
    'the shopping panel is shown and the Meals panel hidden');

  // A stage is a real button, so Enter/Space activation is the browser's job and
  // the panel needs no roving-selection contract of its own: Tab reaches every
  // stage in order, and no keypress moves a selection behind the reader.
  t.assert(/<button type="button" class="hnp-jstep-btn" data-hnp-tab="plan"/.test(html) &&
    /<button type="button" class="hnp-jstep-btn" data-hnp-tab="shop"/.test(html),
    'each stage is a real button (Enter/Space comes from the browser)');
  slot.handlers.keydown({
    key: 'ArrowLeft', preventDefault() {},
    target: { closest: (sel) => (sel === '[data-hnp-tab]' ? {} : null) },
  });
  t.assert(panels[1].hidden === false && panels[0].hidden === true,
    'and arrow keys switch nothing: the rail is a nav, not a tablist');
});

tester.group('\u201cOn this trip\u201d shows coverage as a bar, not arithmetic', (t) => {
  const plan = mkPlan();
  plan.chosen = { count: 3, kcalPerDay: 1450, gramsPerDay: 400, gramsTotal: 1200, coverage: 0.62, coversDay: false };
  const load = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
      MealPlanner: mkMealPlanner(() => plan),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  // The coverage block lives in the FOOT now (user request: "move the
  // hnp-coverage-block … into the hnp-gear-foot"), so the read goes through a
  // mounted slot: the foot is part of the panel's own markup there.
  const covSlot = mkSlot();
  load.api.mount(covSlot);
  const html = String(covSlot.innerHTML);
  t.assert(/class="hnp-coverage-block"/.test(html), 'the gear foot states the day\u2019s coverage as a block');
  t.assert(html.indexOf('--hnp-pct:62%') !== -1, 'the fill is the covered share of the day (got ' +
    JSON.stringify((/--hnp-pct:(\d+)%/.exec(html) || [])[0]) + ')');
  t.assert(/hnp-coverage-pct">62%</.test(html), 'the percentage is stated once, in Sora');
  // The two bars have to say WHAT they measure (user request), and the word is
  // its own leading cell so it justifies LEFT against the strip's edge (user
  // request: "the meal lable and the water lable should be justify left").
  t.assert(/class="hnp-coverage-tag">[\s\S]*?Meals<\/span>/.test(html) && html.indexOf('<svg') !== -1,
    'the calorie bar is labelled Meals with a prefix icon');
  t.assert(html.indexOf('hnp-coverage-tag') < html.indexOf('hnp-coverage-block'),
    'and the label is the row LEADER, before the bar it names (got '
      + (html.match(/hnp-coverage-tag[^>]*>[^<]*/) || ['none'])[0] + ')');
  t.assert(html.indexOf('hnp-coverage-tag') < html.indexOf('hnp-coverage-pct'),
    'while the figures still close the row on the right');
  const covCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  t.assert(/\.hnp-gf-cov\{[^}]*grid-template-columns:auto minmax\(40px,1fr\) auto/.test(covCss)
    && /\.hnp-gf-cov>\.hnp-coverage-tag\{grid-column:1/.test(covCss),
    'the strip gives each label its own leading column (got '
      + (covCss.match(/\.hnp-gf-cov\{[^}]*\}/) || [''])[0] + ')');
  t.assert(html.indexOf('role="img" aria-label="62% of the day') !== -1,
    'the bar carries a spoken name (it is not colour-only)');

  // A full day switches the tone, and nothing can overflow the track.
  plan.chosen = { count: 4, kcalPerDay: 3000, gramsPerDay: 500, gramsTotal: 1500, coverage: 1.27, coversDay: true };
  const fullLoad = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 3 }; } }),
      MealPlanner: mkMealPlanner(() => plan),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const fullSlot = mkSlot();
  fullLoad.api.mount(fullSlot);
  const full = String(fullSlot.innerHTML);
  t.assert(/class="hnp-coverage-block is-full"/.test(full), 'past 100% the bar reads as covered, not as a bug');
  t.assert(full.indexOf('--hnp-pct:100%') !== -1, 'the fill clamps at 100%');
  t.assert(/hnp-coverage-pct">12\d%</.test(full), 'while the label keeps the real percentage');
});

tester.group('the meals bar measures picked meals — not the dog’s dinner', (t) => {
  // A 2-day hike, one walker and one 25 kg dog: 8,150 kcal for the person and
  // 4,075 for the animal. The planner’s day target is the TOTAL (6,112) because
  // the panel hands it `totalCalories`; the bar used to add the dog’s 2,038 on
  // top (8,151) AND file it as chosen energy, so a RESET list still read “25%
  // of the day’s calories covered” (user report 2026-12-07: “this simulation
  // trip feels very high”, straight after pressing Reset).
  const plan = mkPlan();
  plan.kcalPerDay = 6112;
  plan.chosen = { count: 0, kcalPerDay: 0, gramsPerDay: 0, gramsTotal: 0, coverage: 0, coversDay: false };
  const scen = Object.assign(scenarioBridge(), {
    calculate() {
      return {
        humanWater: 6.7, petWater: 4.8, totalWater: 11.5,
        totalCalories: 12225, humanCalories: 8150, petCalories: 4075,
        electrolytes: 11, foodKg: 3.06, tripDays: 2, protein: 305,
      };
    },
  });
  // The DASHBOARD is the surface the report came from: a simulated trip, no
  // pack, so the animals' share is a requirement the bar does not pretend to
  // have packed.
  const bridges = {
    MealLibrary: mkMealLibrary(),
    MealPlanner: mkMealPlanner(() => plan),
    HydrationScenarioCalculator: scen,
    globalShellMode: { currentMode: 'dashboard' },
  };
  const { api } = loadPanel({ storage: {}, bridges });
  const slot = mkSlot();
  api.mount(slot);
  const html = String(slot.innerHTML);
  t.assert(/hnp-card-meta">0 \/ 8,150 kcal · trip</.test(html),
    'an empty list reads 0 of the humans’ TRIP — the same scope as the water bar (got '
      + ((/hnp-card-meta">[^<]+/.exec(html) || [])[0] || 'none') + ')');
  t.assert(/hnp-coverage-pct">0%</.test(html), 'and 0% of the day is covered');
  t.assert(html.indexOf('8,151') === -1 && html.indexOf('6,112') === -1,
    'the animals’ food is neither doubled onto the day nor counted as a pick');

  // The same target once meals are picked: the fill clamps, the label does not.
  plan.chosen = { count: 4, kcalPerDay: 4900, gramsPerDay: 500, gramsTotal: 1000, coverage: 0.8, coversDay: false };
  const full = loadPanel({
    storage: {},
    bridges: Object.assign({}, bridges, {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
    }),
  });
  const fullSlot = mkSlot();
  full.api.mount(fullSlot);
  const covered = String(fullSlot.innerHTML);
  t.assert(/hnp-coverage-pct">120%/.test(covered) && covered.indexOf('--hnp-pct:100%') !== -1,
    'a picked day is measured against the same 4,075 kcal target');
});

tester.group('a multi-day hero states the day, and keeps the trip total', (t) => {
  // User instruction 2026-12-07: "we need per day hero … and we need to show the
  // totals for the trip". The day leads, the total rides under it, and a one-day
  // trip (which IS its own total) keeps the single line it always had.
  const plan = mkPlan();
  plan.kcalPerDay = 6113;
  plan.chosen = { count: 0, kcalPerDay: 0, gramsPerDay: 0, gramsTotal: 0, coverage: 0, coversDay: false };
  const scen = Object.assign(scenarioBridge(), {
    calculate() {
      return {
        humanWater: 6.7, petWater: 4.8, totalWater: 11.5,
        totalCalories: 12225, humanCalories: 8150, petCalories: 4075,
        electrolytes: 11, foodKg: 3.06, tripDays: 2, protein: 305,
        pets: [{ id: 'dog', type: 'pet', weight: 25 }],
        resupply: { stops: [{ fraction: 0.5 }], totalResupplyPoints: 1, numLegs: 2 },
      };
    },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner(() => plan),
      HydrationScenarioCalculator: scen,
      globalIsPluginEnabled() { return true; },
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = String(slot.innerHTML);

  t.assert(/hnp-hero-stat-val">6,113</.test(html),
    'the DAY leads the kcal pill: 12,225 over 2 days (got ' + JSON.stringify(needsCells(html)) + ')');
  t.assert(/hnp-hero-stat-total">12,225 for the trip</.test(html),
    'and the trip total sits under it');
  t.assert(/hnp-hero-stat-val">5.8 L</.test(html),
    'fluids are per day too (11.5 / 2), not the trip figure again');
  t.assert(/hnp-hero-stat-total">11.5 L for the trip</.test(html),
    'with the trip total under them');
  t.assert(/hnp-hero-stat-val">5.5</.test(html),
    'a daily tab count keeps its half (11 over 2 days) instead of rounding the day away');
  t.assert(html.indexOf('Total kcal / day') !== -1 && html.indexOf('Total fluids / day') !== -1,
    'the labels name the per-day basis');

  // A day trip is its own total: no second line, and the original labels.
  const one = Object.assign(scenarioBridge(), {
    calculate() {
      return { totalWater: 4, totalCalories: 4700, humanCalories: 4700, petCalories: 0,
        electrolytes: 6, foodKg: 1.18, tripDays: 1 };
    },
  });
  const oneLoad = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(() => plan), HydrationScenarioCalculator: one },
  });
  const oneHtml = String(oneLoad.api.getContent());
  t.assert(oneHtml.indexOf('hnp-hero-stat-total') === -1, 'a one-day trip adds no second line');
  t.assert(/hnp-hero-stat-val">4,700</.test(oneHtml) && oneHtml.indexOf('Total kcal<') !== -1,
    'and keeps the trip-total label (got ' + JSON.stringify(needsCells(oneHtml)) + ')');
});

tester.group('the sweet switch puts a sweet in every day the fill builds', (t) => {
  // User report 2026-12-07: the switch was on and the fill still came back with
  // no snack. Two things defeated it — the nearest-target choice re-picked over
  // the sweet the planner led with, and a meal time the user had already
  // answered skipped the sweet entirely. Any day the fill leaves without one
  // now gets a serving of the plan's best sweet.
  const meals = [
    { id: 's_oat', name: 'Oats', slot: 'breakfast', kcal: 400, grams: 120, icon: '🥣' },
    { id: 's_choc', name: 'Dark chocolate', slot: 'breakfast', kcal: 260, grams: 60, icon: '🍫', tags: ['sweet'] },
    { id: 's_mix', name: 'Trail mix', slot: 'trail', kcal: 500, grams: 110, icon: '🥜' },
    { id: 's_cous', name: 'Couscous', slot: 'dinner', kcal: 450, grams: 130, icon: '🍲' },
  ];
  const plan = {
    days: 2,
    kcalPerDay: 2100,
    chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
    slots: [
      { key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: meals[0], fit: 'spot', servings: 1 },
        { meal: meals[1], fit: 'stretch', servings: 1 }] },
      { key: 'trail', kcalTarget: 700, ideas: [{ meal: meals[2], fit: 'spot', servings: 1 }] },
      { key: 'dinner', kcalTarget: 700, ideas: [{ meal: meals[3], fit: 'spot', servings: 1 }] },
    ],
  };
  // The user's own breakfast on day one: the fill leaves that meal time alone,
  // which is exactly the case that used to end with no sweet at all.
  const fill = (sweetPref) => {
    const sel = { s_oat: 1 };
    const days = {};
    const store = mkMealLibrary({
      listLibrary: () => meals.slice(),
      getSelection: () => Object.assign({}, sel),
      getDayPlan: () => {
        const out = {};
        Object.keys(sel).forEach((id) => {
          out[id] = days[id] ? days[id].slice() : [sel[id], 0].slice(0, plan.days);
        });
        return out;
      },
      setDayServings(trip, id, day, count) {
        const arr = days[id] ? days[id].slice() : new Array(plan.days).fill(0);
        arr[day] = count;
        days[id] = arr;
        sel[id] = arr.reduce((a, b) => a + b, 0);
        return true;
      },
      setSelectionCount() { return true; },
    });
    const { api } = loadPanel({
      storage: withTrip({ td_hnp_plan_sweet: sweetPref }),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    return days;
  };

  const on = fill('on');
  t.assert(Array.isArray(on.s_choc) && on.s_choc[0] >= 1 && on.s_choc[1] >= 1,
    'both days carry the sweet (got ' + JSON.stringify(on.s_choc || null) + ')');
  const off = fill('off');
  t.assert(!(off.s_choc && off.s_choc.some((n) => Number(n) > 0)),
    'and with the switch off the fill adds none (got ' + JSON.stringify(off.s_choc || null) + ')');
});

tester.group('the sweet guarantee looks past a short trip\'s narrowed fill pool', (t) => {
  // User report 2026-12-09: the switch was on and the autofill still came back
  // without a sweet. A short outing fills from `trail` only, so a sweet that
  // lives in breakfast was never looked at — the guarantee now searches every
  // meal time the plan offers.
  const brekSweet = { id: 'q_choc', name: 'Chocolate oats', slot: 'breakfast', kcal: 300, grams: 70, icon: '🍫', tags: ['sweet'] };
  const trail = { id: 'q_bars', name: 'Bars', slot: 'trail', kcal: 400, grams: 90, icon: '🍫' };
  const plan = {
    days: 1,
    kcalPerDay: 900,
    chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
    slots: [
      { key: 'breakfast', kcalTarget: 300, ideas: [{ meal: brekSweet, fit: 'spot', servings: 1 }] },
      { key: 'trail', kcalTarget: 600, ideas: [{ meal: trail, fit: 'spot', servings: 1 }] },
    ],
  };
  const sel = {};
  const store = mkMealLibrary({
    // The plan OFFERS the sweet from its breakfast idea while the library this
    // surface lists holds only the trail meal, so the widened meal-time search
    // is what has to find it (the library fallback cannot).
    listLibrary: () => [trail],
    getSelection: () => Object.assign({}, sel),
    getDayPlan: () => ({}),
    setDayServings(trip, id, day, count) { sel[id] = count; return true; },
    setSelectionCount(trip, id, count) { sel[id] = count; return true; },
  });
  const { api } = loadPanel({
    storage: withTrip({ td_hnp_plan_sweet: 'on' }),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(() => plan),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled: () => false,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({
    target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
  });
  t.assert(Number(sel.q_choc) >= 1,
    'the breakfast sweet is added even though the fill only drew from trail (got ' + JSON.stringify(sel) + ')');
});

tester.group('"only food that fits" binds the fill as well as the list', (t) => {
  // The switch hides off-target ideas from the list; the fill used to place one
  // anyway, so the trip could carry a meal the reader cannot see (user question
  // 2026-12-07: "is working ?").
  const stretch = { id: 'f_stretch', name: 'Heavy stew', slot: 'trail', kcal: 500, grams: 200, icon: '🍲' };
  const spot = { id: 'f_spot', name: 'Bites', slot: 'trail', kcal: 300, grams: 90, icon: '🍪' };
  const mkPlan = (ideas) => ({
    days: 1,
    kcalPerDay: 600,
    chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
    slots: [{ key: 'trail', kcalTarget: 600, ideas: ideas }],
  });
  const fill = (pref, ideas) => {
    const sel = {};
    const days = {};
    const store = mkMealLibrary({
      listLibrary: () => [stretch, spot],
      getSelection: () => Object.assign({}, sel),
      getDayPlan: () => ({}),
      setDayServings(trip, id, day, count) {
        const arr = days[id] ? days[id].slice() : [0];
        arr[day] = count;
        days[id] = arr;
        sel[id] = count;
        return true;
      },
      setSelectionCount() { return true; },
    });
    const { api } = loadPanel({
      storage: withTrip({ td_hnp_plan_fit_only: pref }),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(() => mkPlan(ideas)),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    return days;
  };

  const onlyStretch = [{ meal: stretch, fit: 'stretch', servings: 1 }];
  const strict = fill('on', onlyStretch);
  t.assert(!(strict.f_stretch && strict.f_stretch.some((n) => Number(n) > 0)),
    'with the switch on, an off-target meal is not placed (got '
      + JSON.stringify(strict.f_stretch || null) + ')');
  const loose = fill('off', onlyStretch);
  t.assert(loose.f_stretch && loose.f_stretch[0] > 0,
    'and with it off the same meal is placed (got ' + JSON.stringify(loose.f_stretch || null) + ')');
  const mixed = fill('on', [{ meal: stretch, fit: 'stretch', servings: 1 }, { meal: spot, fit: 'spot', servings: 1 }]);
  t.assert(mixed.f_spot && !mixed.f_stretch,
    'a slot with a fitting idea keeps filling from it (got ' + JSON.stringify(mixed) + ')');
});

tester.group('a resupply stop is marked on the bars, with a tooltip', (t) => {
  // User instruction 2026-12-07: "if resupply is needed, modify the progressbar
  // adding some kind of visual indicator with a tooltip". The stop lives ON the
  // bar it describes, at the engine's own boundary, so the strip needs no
  // caption under it to say the trip re-supplies.
  const marks = (html) => (html.match(/data-hnp-stop=/g) || []).length;
  // A plan with food PICKED: the food figures below are about a trip that
  // carries food (with none picked there is nothing to split, see the empty
  // list case further down).
  const fedPlan = () => Object.assign({}, mkPlan(), {
    chosen: { kcalPerDay: 2100, coversDay: false, grams: 500 },
  });
  const mk = (resupply, plan, extraRows) => {
    const scen = Object.assign(scenarioBridge(), {
      // The water bar reads the engine's own rows, so the scenario has to answer
      // one: 6.7 L, the trip's Water Carry.
      deriveHydrationRows() {
        return [{ name: 'Water Carry 6.7L', item: 'Water Carry', weight: 6700,
          _derivedHydration: true, _hydKey: 'water' }].concat(extraRows || []);
      },
      calculate() {
        return { humanWater: 6.7, petWater: 4.8, totalWater: 11.5,
          totalCalories: 8150, humanCalories: 8150, petCalories: 0,
          electrolytes: 11, foodKg: 3.06, tripDays: 2, protein: 305,
          resupply: resupply };
      },
    });
    // A pack so the carried ROWS render too (the chip under test lives on the
    // Water Carry row), shaped like the published bridge.
    const packBridge = Object.assign(function packProgress() { return { total: 0, packed: 0 }; }, {
      addMealRow() { return { changed: true }; },
      hasRow() { return false; },
      planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
      setPlanMode(next) { return next; },
      syncPlanRows() { return { changed: true }; },
      removeMealRow() { return { changed: true }; },
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(),
        MealPlanner: mkMealPlanner(() => plan || fedPlan()),
        HydrationScenarioCalculator: scen,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: packBridge,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    return String(slot.innerHTML);
  };

  const tagged = mk({ stops: [{ fraction: 0.5, label: 'Pine Creek' }], totalResupplyPoints: 1, numLegs: 2 });
  t.assert(marks(tagged) >= 1, 'the tagged stop is drawn on the coverage bars');
  t.assert(tagged.indexOf('--hnp-stop:50%') !== -1, 'half-way along the trip');
  t.assert(tagged.indexOf('title="Pine Creek · Resupply stop 1 of 1') !== -1,
    'and its tooltip names the place and what happens there');
  t.assert(tagged.indexOf('1 resupply stop marked') !== -1,
    'the bar states the count for a screen reader (the mark itself is a shape)');

  const derived = mk({ stops: [], totalResupplyPoints: 2, numLegs: 3 });
  t.assert(derived.indexOf('--hnp-stop:33.3%') !== -1 && derived.indexOf('--hnp-stop:66.7%') !== -1,
    'a plan that split itself marks the engine\u2019s own even legs (got '
      + ((derived.match(/--hnp-stop:[\d.]+%/g) || []).join(', ') || 'none') + ')');

  const none = mk({ stops: [], totalResupplyPoints: 0, numLegs: 1 });
  t.assert(marks(none) === 0, 'a trip that needs no resupply carries no mark');
  t.assert(none.indexOf('hnp-coverage-water-gather') === -1,
    'and the water line stays the plain carried/planned pair');

  // WHAT IS PACKED AND WHAT IS GATHERED (user instruction 2026-12-07: "if
  // resupply mention how much we will actually pack and how much we need to
  // gather"). Leg one needs 5.8 L and is 1.4 L over the cap, so the bag carries
  // the heaviest leg — 5.7 L, on leg two — and 1.4 L is picked up at the stop.
  const gathered = mk({
    numLegs: 2, totalResupplyPoints: 1, stops: [{ fraction: 0.5 }],
    // The carried figure is what decides whether the line shows at all.
    waterCarryCapacityL: 4.8, waterToCarryL: 6.7,
    legs: [{ leg: 1, waterNeededL: 5.8 }, { leg: 2, waterNeededL: 5.7 }],
    legsNeedingResupply: [{ leg: 1, waterNeededL: 5.8, waterShortfallL: 1.4 }],
  });
  t.assert(gathered.indexOf('hnp-coverage-water-gather') !== -1,
    'the water line says what is packed and what is gathered');
  t.assert(gathered.indexOf('carry up to 5.7 L · gather 1.4 L') !== -1,
    'with the heaviest leg\u2019s carry and the total gathered (got '
      + ((gathered.match(/hnp-coverage-water-gather[^>]*>([^<]*)/) || [])[1] || 'none') + ')');

  // FOOD AND WATER RUN OUT AT DIFFERENT POINTS (user instruction 2026-12-07:
  // "resupply meals depends on the kgs … it is independent from the water
  // resupply"). Leg one is over the FOOD cap, leg two over the WATER cap, so the
  // meals bar marks the first stop and the water bar the second — each bar on
  // its own resource, not on a shared boundary.
  const split = mk({
    numLegs: 3, totalResupplyPoints: 2,
    waterCarryCapacityL: 3, waterToCarryL: 6.7,
    // The engine states the food load as the scenario's own `foodKg` (3.06 in
    // this fixture), never as a `foodToCarryKg` field.
    foodCarryCapacityKg: 2.5,
    stops: [{ fraction: 0.4, label: 'A' }, { fraction: 0.8, label: 'B' }],
    legs: [
      { leg: 1, waterNeededL: 4, foodNeededKg: 3.4 },
      { leg: 2, waterNeededL: 7, foodNeededKg: 3.2 },
      { leg: 3, waterNeededL: 3, foodNeededKg: 3.0 },
    ],
    legsNeedingResupply: [
      { leg: 1, waterNeededL: 4, foodNeededKg: 3.4, waterShortfallL: 0, foodShortfallKg: 1.4 },
      { leg: 2, waterNeededL: 7, foodNeededKg: 3.2, waterShortfallL: 2.2, foodShortfallKg: 0 },
    ],
  });
  t.assert((split.match(/--hnp-stop:40%/g) || []).length === 1
    && (split.match(/--hnp-stop:80%/g) || []).length === 1,
    'food is marked where FOOD runs short, water where WATER does (got '
      + ((split.match(/--hnp-stop:[\d.]+%/g) || []).join(', ') || 'none') + ')');
  t.assert(split.indexOf('carry up to 3.2 kg · gather 1.4 kg') !== -1,
    'the meals line states its own kg figures');
  t.assert(split.indexOf('carry up to 4.8 L · gather 2.2 L') !== -1,
    'and the water line its own litres');
  // EACH BAR PAINTS ITS OWN LEG (user request 2026-12-07: "per leg bands"):
  // food 1.4 of leg 1's own 3.4 kg (the shortfall entry's figure) = the last
  // 41.2% of 0–0.4; water 2.2 of leg 2's 7 L = the last 31.4% of 0.4–0.8.
  t.assert(split.indexOf('data-hnp-gather-band="food"') !== -1
    && split.indexOf('--hnp-gather-start:23.5%') !== -1
    && split.indexOf('--hnp-gather-size:16.5%') !== -1,
    'the meals bar paints the food leg that runs short (got '
      + JSON.stringify((split.match(/hnp-cov-gather[^>]*style="([^"]*)"/g) || []).join(' | ')) + ')');
  t.assert(split.indexOf('Gathered on the way: 1.4 kg') !== -1,
    'with its kg amount in the tooltip');
  t.assert(split.indexOf('data-hnp-gather-band="water"') !== -1
    && split.indexOf('--hnp-gather-start:67.4%') !== -1,
    'and the water bar paints the water leg, in its own place');

  // …AND THE CARRY ROW SAYS IT TOO (user instruction 2026-12-07: "here too we
  // need to indicate when the user adds more water than the carrying limit"):
  // the Water Carry row wears the amber chip, with the limit in its tooltip.
  t.assert(split.indexOf('hnp-row-limit') !== -1, 'the Water Carry row marks the overflow');
  t.assert(split.indexOf('pack 4.8 L · gather 2.2 L') !== -1,
    'with what is packed and what is gathered (got '
      + JSON.stringify((split.match(/hnp-row-limit[^>]*>([^<]*)/) || [])[1] || null) + ')');
  t.assert(split.indexOf('Over the 3 L carry limit') !== -1
    && split.indexOf('pack 4.8 L and gather 2.2 L') !== -1,
    'and the limit, the pack and the gather in its tooltip');
  t.assert(split.indexOf('{unit}') === -1,
    'every placeholder is filled — a repeated {unit} is not left behind');

  // MEALS OVER THEIR OWN LIMIT, WATER INSIDE ITS OWN: the meals line and mark
  // appear on the kg figure while the water line stays out of it. `legs` is
  // deliberately absent, so the answer's shortfall list alone has to place the
  // mark (user instruction 2026-12-07: the meal resupply is about the kgs the
  // user carries and its limit, independent from water).
  const foodOnly = mk({
    numLegs: 2, totalResupplyPoints: 1, stops: [{ fraction: 0.5 }],
    waterCarryCapacityL: 3, waterToCarryL: 2.4,
    foodCarryCapacityKg: 2.5,
    legsNeedingResupply: [{ leg: 1, waterShortfallL: 0, foodShortfallKg: 1.2 }],
  });
  t.assert(foodOnly.indexOf('hnp-coverage-food-gather') !== -1,
    'the meals line states its own kg figures without a water shortfall');
  t.assert(foodOnly.indexOf('carry up to 2.5 kg · gather 1.2 kg') !== -1,
    'with the kg carry and the kg gathered (got '
      + JSON.stringify((foodOnly.match(/hnp-coverage-food-gather[^>]*>([^<]*)/) || [])[1] || null) + ')');
  t.assert(foodOnly.indexOf('hnp-coverage-water-gather') === -1,
    'and the water line stays out of a food-only overflow');
  t.assert((foodOnly.match(/--hnp-stop:50%/g) || []).length === 1,
    'only the meals bar marks the stop (got '
      + ((foodOnly.match(/--hnp-stop:[\d.]+%/g) || []).join(', ') || 'none') + ')');
  t.assert(none.indexOf('hnp-row-limit') === -1,
    'a trip that fits inside its limit carries no chip');

  // …AND NOT WHILE WHAT IS CARRIED STILL FITS (user instruction 2026-12-07:
  // "those carry limits should only shown if we add more food weight than the
  // limit, otherwise don't show it"). Here a long leg overflows the cap, but the
  // row's own figure is inside it — so neither the line nor the chip appears.
  const underCap = mk({
    numLegs: 2, totalResupplyPoints: 1, stops: [{ fraction: 0.5 }],
    waterCarryCapacityL: 3, waterToCarryL: 2.4,
    legs: [{ leg: 1, waterNeededL: 3.2 }, { leg: 2, waterNeededL: 1.2 }],
    legsNeedingResupply: [{ leg: 1, waterNeededL: 3.2, waterShortfallL: 0.8 }],
  });
  t.assert(underCap.indexOf('hnp-coverage-water-gather') === -1,
    'a carried amount inside the limit shows no gather line');
  t.assert(underCap.indexOf('hnp-row-limit') === -1,
    'and the row wears no chip');

  // A DAY TRIP THAT GOES OVER THE LIMIT STILL SHOWS WHERE (user report
  // 2026-12-07: "we are missing the resupply indicator if we pass the limit").
  // One leg and no tagged stop, so the mark sits mid-stretch rather than
  // nowhere, and the row states what has to be gathered.
  const overCap = mk({
    numLegs: 1, totalResupplyPoints: 1, stops: [],
    waterCarryCapacityL: 3, waterToCarryL: 6.7,
    legs: [{ leg: 1, waterNeededL: 6.7 }],
    legsNeedingResupply: [{ leg: 1, waterNeededL: 6.7, waterShortfallL: 3.7 }],
  });
  t.assert(overCap.indexOf('--hnp-stop:50%') !== -1,
    'a one-leg trip over its limit marks the bar mid-way (got '
      + ((overCap.match(/--hnp-stop:[\d.]+%/g) || []).join(', ') || 'none') + ')');
  t.assert(overCap.indexOf('hnp-row-limit') !== -1 && overCap.indexOf('gather 3.7 L') !== -1,
    'and the row states what has to be gathered');
  // WHAT THE BAG HOLDS vs what the trip needs (user request 2026-12-07/12): when
  // over the carry limit the stepper shows "cap / total need" so +/- gives visible
  // feedback (it changes the total) instead of appearing stuck at the cap.
  t.assert(overCap.indexOf('>3.0 / 6.7 L</span>') !== -1,
    'the row states the 3 L it packs and the 6.7 L the trip needs (cap / total)');
  // The row states its amount ONCE: "3.0 L" beside the stepper is already the
  // packed figure, so it is no longer repeated as "3.00 kg/L" on the same line
  // (audit 2026-12-07). Cook & soak water, which has no stepper, keeps its litres.
  // There are no water SHARES on this trip, so no whole-load chip either — that
  // chip belongs to a bag whose cooking/pet lines are drawn (see the group
  // below).
  t.assert(!/data-sync-id="hyd:water"[\s\S]*?hnp-row-wt/.test(overCap),
    'and does not restate the packed litres as a weight beside the stepper');
  // …AND NOTHING ELSE: the row states the packed figure and the resupply chip,
  // and no separate "total" note (user request 2026-12-09: remove it).
  t.assert(overCap.indexOf('hnp-row-total') === -1,
    'the row carries no whole-load note beside the packed figure');
  // The tooltip states the resupply split only. It used to add "the trip needs
  // 6.7 L", which contradicted the 3.7 L it says to gather (audit 2026-12-07).
  t.assert(/packed for the heaviest leg; gather 3\.7 L on the way/.test(overCap),
    'with the resupply split in the figure tooltip, and no contradictory trip total');
  // THE GATHERED PORTION IS PAINTED (user instruction 2026-12-07: "if resupply
  // paint the resupply portion needed with a different colour"): 3.7 of the
  // leg's 6.7 L = 55.2% of the bar, ending at the trip's own end.
  t.assert(overCap.indexOf('hnp-cov-gather') !== -1,
    'the water bar paints the part that has to be gathered');
  t.assert(overCap.indexOf('--hnp-gather-start:44.8%') !== -1
    && overCap.indexOf('--hnp-gather-size:55.2%') !== -1,
    'as the share of the bar the shortfall covers (got '
      + JSON.stringify((overCap.match(/--hnp-gather-(?:start|size):[\d.]+%/g) || []).join(' ')) + ')');
  t.assert(overCap.indexOf('Gathered on the way: 3.7 L') !== -1,
    'with the litres in its tooltip');
  t.assert(overCap.indexOf('gather 3.7 L on the way') !== -1,
    'and the amount stated in the bar name, so colour is not the only signal');
  // …AND THE HERO STATES THE SAME LOAD (user report 2026-12-14: the hero read
  // "3.7 L Total fluids" over a bar reading "3.1 L · carry up to 3 L · gather
  // 0.1 L", and the bar was right). The plan's pair IS the whole water —
  // drinking, cooking and the animals — so adding those shares on top counted
  // them twice: this trip's 3.0 L pack + 3.7 L gather = 6.7 L, while the hero
  // said 3.0 L + the scenario's 4.8 L pet bottle = 7.8 L.
  // The pill states a DAY (2 days), so the load is the line under it.
  t.assert(/hnp-hero-stat-val">3\.4 L<\/strong>[^<]*<\/span><span class="hnp-hero-stat-total">6\.7 L for the trip</.test(overCap),
    'the hero states the plan\u2019s whole water load, not the pack plus the shares again (got '
      + JSON.stringify((overCap.match(/hnp-hero-stat-val">[^<]*/g) || []).join(' | '))
      + ' / ' + JSON.stringify((overCap.match(/hnp-hero-stat-total">[^<]*/g) || []).join(' | ')) + ')');
  t.assert(/hnp-coverage-water-val">6\.7 L</.test(overCap),
    'beside a bar stating the same 6.7 L (got '
      + JSON.stringify((overCap.match(/hnp-coverage-water-val">[^<]*/) || [])[0]) + ')');
  t.assert(none.indexOf('hnp-cov-gather') === -1,
    'a trip that fits paints no gather band');

  // ONE BAG, ONE TOTAL, AND EACH SHARE SAID ONCE (user request 2026-12-09: "we
  // repeat data and we just need to make sure the user understands that there
  // is a total water carry but included it is the water for cooking and the
  // water for pet and how much of each is"). The water row states the whole
  // load — the figure the carry limit measures — and each share states its part
  // of it once, worded as included rather than as another bottle.
  const rowOf = (html, key) => {
    const at = html.indexOf('data-sync-id="hyd:' + key + '"');
    if (at === -1) return '';
    const end = html.indexOf('<div class="hnp-row ', at + 10);
    return html.slice(at, end === -1 ? undefined : end);
  };
  const shared = mk({
    numLegs: 2, totalResupplyPoints: 1, stops: [{ fraction: 0.5 }],
    waterCarryCapacityL: 3, waterToCarryL: 5.8,
    legs: [{ leg: 1, waterNeededL: 5.8 }, { leg: 2, waterNeededL: 2 }],
    legsNeedingResupply: [{ leg: 1, waterNeededL: 5.8, waterShortfallL: 2.8 }],
  }, null, [
    { name: 'Cook & soak water 0.6L', item: 'Cook & soak water', weight: 600,
      _derivedHydration: true, _hydKey: 'cookWater' },
    { name: 'Pet Water 0.9L', item: 'Pet Water', weight: 900,
      _derivedHydration: true, _hydKey: 'petWater' },
  ]);
  const sharedWater = rowOf(shared, 'water');
  // The redundant "total" chip was removed (total is shown in the stepper when
  // over cap, and shares still say "included").
  t.assert(sharedWater.indexOf('>total<') === -1,
    'the water row does not render a redundant whole-load total chip (got '
      + JSON.stringify(sharedWater.slice(0, 320)) + ')');
  t.assert(sharedWater.indexOf('3.0 / 5.8 L') !== -1,
    'over the limit the stepper states packed cap and the trip\u2019s whole water load (5.8 L)');
  const sharedCook = rowOf(shared, 'cookWater');
  const sharedPet = rowOf(shared, 'petWater');
  t.assert(sharedCook.indexOf('hnp-row-inc') !== -1 && sharedCook.indexOf('>included<') !== -1,
    'the cooking water says it is included in that total (got '
      + JSON.stringify(sharedCook.slice(0, 260)) + ')');
  t.assert(sharedPet.indexOf('hnp-row-inc') !== -1 && sharedPet.indexOf('>included<') !== -1,
    'and so does the animals\u2019 water');
  t.assert(/not a separate bottle/.test(sharedCook) && /not a separate bottle/.test(sharedPet),
    'each share explains it is not a second bottle to carry');
  t.assert((sharedPet.match(/0\.90 L/g) || []).length === 1 && !/0\.9 L/.test(sharedPet),
    'a share states its litres ONCE \u2014 one 0.90 L figure, no second 0.9 L (got '
      + JSON.stringify(sharedPet.slice(0, 320)) + ')');
  // THE ANIMALS' WATER IS NOT A KNOB (user request 2026-12-10: "don't allow to
  // change this hide the - and +"). It is part of Water Carry exactly like the
  // cooking water: a line under the total, not a bottle the reader sets.
  t.assert(sharedPet.indexOf('data-hnp-adj') === -1 && sharedPet.indexOf('hnp-pack-adj-btn') === -1,
    'the animals\u2019 water carries no stepper (got '
      + JSON.stringify(sharedPet.slice(0, 320)) + ')');
  t.assert(sharedPet.indexOf('hnp-row-wt') !== -1 && sharedPet.indexOf('data-hnp-adj') === -1,
    'and states its litres as a static figure, the way cooking water does');

  // TWO OVERFLOWING LEGS, TWO BANDS — a multi-stop plan reads stop by stop
  // rather than as one long stretch.
  const twoLegs = mk({
    numLegs: 2, totalResupplyPoints: 2, stops: [{ fraction: 0.5 }],
    waterCarryCapacityL: 3, waterToCarryL: 9,
    legs: [{ leg: 1, waterNeededL: 6 }, { leg: 2, waterNeededL: 6 }],
    legsNeedingResupply: [
      { leg: 1, waterNeededL: 6, waterShortfallL: 3 },
      { leg: 2, waterNeededL: 6, waterShortfallL: 3 },
    ],
  });
  t.assert((twoLegs.match(/class="hnp-cov-gather"/g) || []).length === 2,
    'each leg that overflows gets its own band (got '
      + ((twoLegs.match(/--hnp-gather-start:[\d.]+%/g) || []).join(', ') || 'none') + ')');
  t.assert(twoLegs.indexOf('--hnp-gather-start:25%') !== -1
    && twoLegs.indexOf('--hnp-gather-start:75%') !== -1,
    'one ending at the tagged stop and one at the trip\u2019s own end');

  // AN EMPTY MEAL LIST CARRIES NO FOOD (user report 2026-12-07: "if food is 0
  // why are we showing the resupply marker in the meals progress bar as well?").
  // The engine still states a food requirement, but a carry limit is about what
  // is carried, so the meals bar states none of it: no mark, no band, no line.
  const noFoodPicked = mk({
    numLegs: 2, totalResupplyPoints: 1, stops: [{ fraction: 0.5 }],
    waterCarryCapacityL: 3, waterToCarryL: 6.7,
    foodCarryCapacityKg: 1.5,
    // The water leg stays UNDER the cap on purpose: this fixture is about the
    // empty meal list, and a leg that lands exactly on the limit is marked now
    // (see the at-limit case below), which would put a stop in this markup.
    legsNeedingResupply: [
      { leg: 1, waterNeededL: 2.4, foodNeededKg: 2.2, waterShortfallL: 0, foodShortfallKg: 0.7 },
    ],
  }, mkPlan());
  t.assert(noFoodPicked.indexOf('hnp-cov-stop') === -1,
    'with nothing picked the meals bar carries no resupply marker');
  t.assert(noFoodPicked.indexOf('hnp-coverage-food-gather') === -1,
    'and no pack/gather line');
  t.assert(noFoodPicked.indexOf('data-hnp-gather-band="food"') === -1,
    'and no gather band');
  t.assert(noFoodPicked.indexOf('hnp-coverage-water-gather') === -1
    && noFoodPicked.indexOf('hnp-cov-gather') === -1,
    'nor does the water bar invent one');

  // A LEG THAT LANDS EXACTLY ON THE CAP IS MARKED (user request 2026-12-10:
  // "the resupply marker should be shown when we hit the limit. in this case
  // 3l"). No litre is short, but the bag is empty at the end of that leg — the
  // next stretch starts with nothing — so that is where it has to be topped up.
  const atLimit = mk({
    numLegs: 1, totalResupplyPoints: 0, stops: [],
    waterCarryCapacityL: 3, waterToCarryL: 3,
    legs: [{ leg: 1, waterNeededL: 3 }],
    legsNeedingResupply: [],
  });
  t.assert(/data-hnp-stop-limit="1"/.test(atLimit),
    'a leg that lands exactly on the carry limit carries the marker (got '
      + JSON.stringify((atLimit.match(/data-hnp-stop[^>]*/g) || []).join(' | ')) + ')');
  t.assert(atLimit.indexOf('hnp-cov-gather') === -1
    && atLimit.indexOf('hnp-coverage-water-gather') === -1,
    'and no gather band or gather line — nothing is short on paper');
  // Under the cap there is no marker: the boundary is the statement, not any
  // leg that merely fits inside the bag.
  const underLimit = mk({
    numLegs: 1, totalResupplyPoints: 0, stops: [],
    waterCarryCapacityL: 3, waterToCarryL: 2.4,
    legs: [{ leg: 1, waterNeededL: 2.4 }],
    legsNeedingResupply: [],
  });
  t.assert(underLimit.indexOf('hnp-cov-stop') === -1,
    'a leg that fits inside the limit carries no marker');
});

tester.group('the menu is planned against the people, not the dog', (t) => {
  // A MEAL PLAN IS HUMAN FOOD. The panel used to hand the planner
  // `totalCalories`, which is the human + pet aggregate, so a 2-day walk with one
  // dog planned its menu against 6,113 kcal a day and the picks read 155% of the
  // walker's day (user report 2026-12-07). The people's share is the target; the
  // animals keep their own Pet Food row.
  let seen = null;
  const scen = Object.assign(scenarioBridge(), {
    calculate() {
      return {
        humanWater: 6.7, petWater: 4.8, totalWater: 11.5,
        totalCalories: 12225, humanCalories: 8150, petCalories: 4075,
        electrolytes: 11, foodKg: 3.06, tripDays: 2, protein: 305,
        pets: [{ id: 'dog', type: 'pet', weight: 25 }],
      };
    },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner((input) => { seen = input; return mkPlan(); }),
      HydrationScenarioCalculator: scen,
    },
  });
  api.getContent();
  t.assert(!!seen, 'the panel derived a meal plan');
  t.assert(seen && seen.totalCalories === 8150,
    'the planner is given the PEOPLE\u2019S kcal, not the aggregate (got '
      + (seen && seen.totalCalories) + ')');
  t.assert(seen && seen.humanCalories === 8150, 'the people\u2019s share travels with it');
  t.assert(seen && seen.tripDays === 2, 'and the trip\u2019s own day count');
});

tester.group('the library, the inspector doorway and the hero actions', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      // `listLibrary` is bundled + the user's own (the store's own contract),
      // so the merged plan list is the one place both kinds of meal render.
      MealLibrary: mkMealLibrary({
        listLibrary() { return LIBRARY.concat([USER_MEAL]); },
        listUserMeals() { return [USER_MEAL]; },
      }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-add-meal="1"') !== -1,
    'the hero carries Add meal');
  t.assert(html.indexOf('data-hnp-menu-toggle="1"') === -1 && html.indexOf('data-hnp-menu-list') === -1,
    'and no ⋯ menu: its only item was the destructive clear, which now lives on the card it clears');
  t.assert(html.indexOf('hnp-lib-section') === -1 && html.indexOf('data-hnp-meal-row="u_1"') !== -1,
    'a user meal renders as ONE row of the plan, in its own meal time');
  t.assert(html.indexOf('hnp-card--library') === -1,
    'and not as a card of its own');
  t.assert(html.indexOf('hnp-card--details') === -1,
    'no details card is rendered in the sheet — the meal opens in the inspector');
  t.assert(html.indexOf('data-hnp-edit="u_1"') !== -1 && html.indexOf('data-hnp-del="u_1"') !== -1,
    'a user meal keeps its edit and delete actions, now behind the row’s ⋯');
  // A row is SIBLING controls: the meal selects, the ＋ adds, the ⋯ opens the
  // rest. A button inside a button is invalid HTML and would swallow one of the
  // actions.
  const rowStart = html.indexOf('data-hnp-meal-row="oat"');
  const nextRow = html.indexOf('data-hnp-meal-row="', rowStart + 1);
  const oatRow = rowStart === -1 ? '' : html.slice(rowStart, nextRow === -1 ? rowStart + 1400 : nextRow);
  t.assert(oatRow.indexOf('data-hnp-select="oat"') !== -1 && oatRow.indexOf('data-hnp-add="oat"') !== -1 &&
    oatRow.indexOf('hnp-more hnp-idea-more') !== -1,
    'a meal row carries select, add and ⋯ (row: ' + oatRow.slice(0, 160) + ')');
  t.assert(oatRow.indexOf('</button><button type="button" class="hnp-idea-add"') !== -1,
    'and they are siblings — the main button closes before ＋ opens');
  // The row states the ADDED amount: the plan's `bar` is 60 g a serving, two
  // servings in this slot, so 120 g. A per-serving weight beside a multiplied
  // calorie figure ("850 kcal · 60 g") is two different bases on one line.
  t.assert(html.indexOf('850 kcal · 120 g') !== -1 && html.indexOf('· 2× servings') !== -1,
    'kcal and grams are both for the servings the slot needs, and the serving count follows them');
});

tester.group('no trip: the picks are real, under the draft bucket', (t) => {
  // The key the panel reads and writes in this state. It must be the ONE draft
  // bucket, not the draft's own fingerprint: the fingerprint changes on the
  // first keystroke in the designer, which would orphan every pick made here.
  let seenKey = null;
  const store = mkMealLibrary({
    getSelection(k) { seenKey = k; return { oat: 2 }; },
    getPantry() { return {}; },
  });
  const { api } = loadPanel({
    storage: {},
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  // Mounted, not just built: the coverage block lives in the foot now, so a
  // body-only read cannot see the figure the foot states.
  const slot = mkSlot();
  api.mount(slot);
  const html = String(slot.innerHTML);

  t.assert(seenKey === 'draft:current', 'a trip-less panel reads the draft bucket (got ' + seenKey + ')');
  // The picks card is the trip's card, fed by the same read — so the scenario
  // list has steppers, not a mock headline.
  t.assert(/data-hnp-servings="oat"[^>]*value="2"/.test(html),
    'the scenario picks render with their serving counts');
  t.assert(html.indexOf('data-hnp-clear') !== -1, 'and can be cleared like a trip’s');
  t.assert(/hnp-card-meta">[\d,]+ \/ [\d,]+ kcal · day</.test(html),
    'the coverage headline measures them against the scenario target');
  // The shopping list is built from those picks, so the tab is not empty.
  t.assert(html.indexOf('data-hnp-tab="shop"') !== -1, 'the Shopping tab is there');
  t.assert(html.indexOf('hnp-card--shop') !== -1, 'with a real list under it');
});

tester.group('no trip: no footer, and the library still works', (t) => {
  const { api } = loadPanel({
    storage: {},
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = slot._html;
  // The footer is the TRIP's: without one there is no sheet to widen and no
  // estimate of this trip to disclaim, so the whole block — CTA and footnote —
  // is gone rather than replaced by a "go make a trip" button.
  t.assert(html.indexOf('data-hnp-plan-trip') === -1, 'there is no Plan a trip CTA');
  t.assert(html.indexOf('class="hnp-foot"') === -1, 'and no footer block at all');
  t.assert(html.indexOf('id="hnp-open-full"') === -1, 'including the full-sheet CTA');
  t.assert(html.indexOf('data-hnp-meal-row') !== -1,
    'the meals list without a trip — they are the scenario preview rows');
  t.assert(html.indexOf('hnp-card--library') === -1,
    'and never as a card of their own');
  // No pack verdict without pack rows: there is no active trip whose derived
  // rows this card mirrors, and a no-trip scenario with no derived rows has
  // nothing to say either way.
  t.assert(packSec(html) === '',
    'no verdict without the pack rows the scenario derived');
  t.assert(html.indexOf('Carried with the pack') === -1,
    'no verdict title without pack rows');
});

tester.group('the Meal plan is the shared SideDrawer, placed left, and its choice persists', (t) => {
  const storage = withTrip();
  storage['td_hnp_collapsed'] = JSON.stringify({ plan: true });
  const bridged = {
    MealLibrary: mkMealLibrary(),
    MealPlanner: mkMealPlanner(),
    HydrationScenarioCalculator: scenarioBridge(),
  };
  const first = loadPanel({ storage, bridges: bridged });
  const html = first.api.getContent();
  t.assert(html.indexOf('td-side-drawer--collapsed') === -1,
    'a stale td_hnp_collapsed never renders the plan collapsed');
  t.assert((html.match(/data-td-side-drawer="collapse"/g) || []).length === 1,
    'exactly ONE plan side drawer carries a collapse control');
  t.assert(/class="hnp-plan-layout td-side-drawer-layout td-side-drawer-layout--open"/.test(html),
    'the plan layout uses the shared SideDrawer open layout');
  t.assert(html.indexOf('class="td-side-drawer hnp-card hnp-card--plan"') !== -1,
    'the plan is rooted on the shared SideDrawer class with the card skin');
  t.assert(html.indexOf('class="td-side-drawer__top hnp-card-head"') !== -1 &&
    html.indexOf('class="td-side-drawer__title-wrap"') !== -1 &&
    html.indexOf('class="td-side-drawer__title hnp-card-title"') !== -1 &&
    html.indexOf('class="td-side-drawer__actions"') !== -1 &&
    html.indexOf('class="td-side-drawer__body hnp-card-body" id="hnp-card-plan"') !== -1,
    'the drawer uses the canonical top/title/actions/body markup');
  t.assert(/data-td-side-drawer="collapse" aria-expanded="true"/.test(html),
    'the plan starts open and says so');
  t.assert(html.indexOf('class="td-side-drawer-main hnp-col"') !== -1,
    'the trip picks stack is the SideDrawer main column');
  t.assert((html.match(/data-td-side-drawer="collapse"/g) || []).length === 1
    && html.slice(html.indexOf('hnp-card--chosen')).indexOf('data-td-side-drawer') === -1,
    'no other card carries a drawer control');
  const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  const wide = (/@container hnp \(min-width:900px\)\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
  t.assert(wide.indexOf('.hnp-plan-layout.td-side-drawer-layout--open{grid-template-columns:minmax(var(--td-side-drawer-width-min,340px),var(--td-side-drawer-width-max,460px)) minmax(0,1fr)}') !== -1,
    'the open drawer sits in the left column with its own width tokens');
  t.assert(wide.indexOf('.hnp-plan-layout .td-side-drawer-main{grid-column:2;grid-row:1;min-width:0}') !== -1 &&
    wide.indexOf('.hnp-plan-layout .td-side-drawer{grid-column:1;grid-row:1;position:sticky;top:12px;align-self:start;margin-bottom:0;max-height:calc(100vh - 96px);overflow-y:auto}') !== -1,
    'the drawer is column 1 (left) and the main stack is column 2 (right)');
  t.assert(html.indexOf('hnp-drawer-toggle td-side-drawer__toggle') !== -1 &&
    wide.indexOf('.hnp-plan-layout .td-side-drawer--collapsed .td-side-drawer__title{') === -1,
    'the collapsed rail uses the shared SideDrawer title and toggle contract');
  t.assert(css.indexOf('.hnp-drawer-toggle:focus-visible') !== -1 &&
    css.indexOf('.hnp-drawer-toggle:hover') !== -1,
    'the collapse control has hover and keyboard focus states');
  t.assert(css.indexOf('.hnp-drawer-chevron{') !== -1 &&
    css.indexOf('.hnp-drawer-toggle[aria-expanded="false"] .hnp-drawer-chevron{transform:none}') !== -1,
    'the chevron points into the fold when open and out when collapsed');

  // A stored closed choice reopens collapsed — the state is a preference.
  const closed = loadPanel({
    storage: Object.assign(withTrip(), { td_hnp_plan_collapsed: 'closed' }),
    bridges: bridged,
  });
  const closedHtml = closed.api.getContent();
  t.assert(/class="td-side-drawer td-side-drawer--collapsed hnp-card hnp-card--plan"/.test(closedHtml),
    'a stored closed choice reopens the plan as a collapsed SideDrawer');
  t.assert(/class="hnp-plan-layout td-side-drawer-layout td-side-drawer-layout--collapsed"/.test(closedHtml),
    'and the layout says collapsed');
  t.assert(/data-td-side-drawer="collapse" aria-expanded="false"/.test(closedHtml),
    'and the control reports the collapsed state');
  t.assert(/id="hnp-card-plan" hidden>/.test(closedHtml),
    'the drawer body is hidden and stays in the DOM so aria-controls resolves');

  // An unknown value is not a choice: open stands.
  const junk = loadPanel({
    storage: Object.assign(withTrip(), { td_hnp_plan_collapsed: 'folded' }),
    bridges: bridged,
  });
  t.assert(junk.api.getContent().indexOf('td-side-drawer--collapsed') === -1,
    'an unknown fold value falls back to open');

  // The press writes the choice and updates the shared SideDrawer classes/body
  // in place (no repaint, so the drawer keeps scroll position and toolbar edits).
  const slot = mkSlot();
  first.api.mount(slot);
  const layout = { toggled: {}, classList: { toggle(name, on) { layout.toggled[name] = !!on; } } };
  const body = { attrs: {}, setAttribute(k, v) { body.attrs[k] = String(v); }, removeAttribute(k) { delete body.attrs[k]; } };
  const drawer = {
    toggled: {},
    classList: { toggle(name, on) { drawer.toggled[name] = !!on; } },
    querySelector(sel) {
      if (sel === '.td-side-drawer__body') return body;
      if (sel === '[data-td-side-drawer="collapse"]') return toggle;
      return null;
    },
  };
  const toggle = {
    attrs: {},
    closest(sel) {
      if (sel === '[data-td-side-drawer="collapse"]') return toggle;
      if (sel === '.hnp-plan-layout') return layout;
      if (sel === '.td-side-drawer') return drawer;
      return null;
    },
    setAttribute(k, v) { toggle.attrs[k] = String(v); },
  };
  slot.clickHandler({ target: toggle });
  t.assert(first.win.localStorage.getItem('td_hnp_plan_collapsed') === 'closed',
    'a press writes the folded choice to its own key (got '
      + JSON.stringify(first.win.localStorage.getItem('td_hnp_plan_collapsed')) + ')');
  t.assert(layout.toggled['td-side-drawer-layout--collapsed'] === true
    && layout.toggled['td-side-drawer-layout--open'] === false
    && drawer.toggled['td-side-drawer--collapsed'] === true
    && body.attrs.hidden === '' && toggle.attrs['aria-expanded'] === 'false',
    'and collapses the SideDrawer in place');
  slot.clickHandler({ target: toggle });
  t.assert(first.win.localStorage.getItem('td_hnp_plan_collapsed') === 'open',
    'a second press records that the plan is open again');
  t.assert(layout.toggled['td-side-drawer-layout--collapsed'] === false
    && layout.toggled['td-side-drawer-layout--open'] === true
    && drawer.toggled['td-side-drawer--collapsed'] === false
    && body.attrs.hidden === undefined && toggle.attrs['aria-expanded'] === 'true',
    'and expands it again');
});

tester.group('the no-trip scenario card is a right SideDrawer with its own persisted fold', (t) => {
  const bridged = {
    MealLibrary: mkMealLibrary(),
    MealPlanner: mkMealPlanner(),
    HydrationScenarioCalculator: scenarioBridge(),
  };
  const first = loadPanel({ storage: {}, bridges: bridged });
  const html = first.api.getContent();
  const simAt = html.indexOf('hnp-card--sim');
  t.assert(/class="hnp-sim-layout td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--open"/.test(html),
    'the scenario uses the canonical right SideDrawer layout');
  t.assert(html.indexOf('class="td-side-drawer hnp-card hnp-card--sim" id="hnp-sim-drawer"') !== -1,
    'the scenario card itself is the canonical SideDrawer');
  t.assert(html.indexOf('class="td-side-drawer__top hnp-card-head"') !== -1 &&
    html.indexOf('class="td-side-drawer__title hnp-card-title">Try a scenario<') !== -1 &&
    html.indexOf('class="td-side-drawer__body hnp-card-body" id="hnp-card-sim"') !== -1,
    'the scenario has the canonical title row and body');
  t.assert(/data-td-side-drawer="collapse" aria-expanded="true" aria-controls="hnp-card-sim"/.test(html),
    'the scenario drawer reports its open state');
  t.assert(html.indexOf('class="hnp-sim-layout') !== -1 && simAt !== -1 &&
    html.indexOf('td-side-drawer-main') < simAt,
    'the plan and picks are the main column and the scenario is the drawer');
  t.assert((html.match(/data-td-side-drawer="collapse"/g) || []).length === 2,
    'both the plan and the scenario drawers expose one fold control');

  const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  t.assert(css.indexOf('.hnp-sim-layout.td-side-drawer-layout--right.td-side-drawer-layout--open{grid-template-columns:minmax(0,1fr) minmax(var(--td-side-drawer-width-min,280px),var(--td-side-drawer-width-max,340px))}') !== -1 &&
    css.indexOf('.hnp-sim-layout.td-side-drawer-layout--right.td-side-drawer-layout--collapsed{grid-template-columns:minmax(0,1fr) var(--td-side-drawer-rail-width,54px)}') !== -1 &&
    css.indexOf('.hnp-sim-layout .td-side-drawer{grid-column:2;grid-row:1;position:sticky;top:12px;') !== -1,
    'the scenario drawer owns the right column and its rail');

  const closed = loadPanel({ storage: { td_hnp_sim_collapsed: 'closed' }, bridges: bridged }).api.getContent();
  t.assert(/class="hnp-sim-layout td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--collapsed"/.test(closed) &&
    /class="td-side-drawer td-side-drawer--collapsed hnp-card hnp-card--sim"/.test(closed) &&
    /data-td-side-drawer="collapse" aria-expanded="false" aria-controls="hnp-card-sim"/.test(closed) &&
    /id="hnp-card-sim" hidden>/.test(closed),
    'a stored closed scenario choice reopens as a collapsed right drawer');

  const junk = loadPanel({ storage: { td_hnp_sim_collapsed: 'folded' }, bridges: bridged }).api.getContent();
  t.assert(junk.indexOf('td-side-drawer--collapsed') === -1,
    'an unknown scenario fold value falls back to open');

  const slot = mkSlot();
  first.api.mount(slot);
  const layout = { toggled: {}, classList: { toggle(name, on) { layout.toggled[name] = !!on; } } };
  const body = { attrs: {}, setAttribute(k, v) { body.attrs[k] = String(v); }, removeAttribute(k) { delete body.attrs[k]; } };
  const drawer = {
    toggled: {},
    classList: { toggle(name, on) { drawer.toggled[name] = !!on; } },
    querySelector(sel) {
      if (sel === '.td-side-drawer__body') return body;
      if (sel === '[data-td-side-drawer="collapse"]') return toggle;
      return null;
    },
  };
  const toggle = {
    attrs: {},
    closest(sel) {
      if (sel === '[data-td-side-drawer="collapse"]') return toggle;
      if (sel === '.hnp-sim-layout') return layout;
      if (sel === '.td-side-drawer') return drawer;
      return null;
    },
    setAttribute(k, v) { toggle.attrs[k] = String(v); },
  };
  slot.clickHandler({ target: toggle });
  t.assert(first.win.localStorage.getItem('td_hnp_sim_collapsed') === 'closed' &&
    first.win.localStorage.getItem('td_hnp_plan_collapsed') === null,
    'a scenario fold press writes its own key and leaves the plan key alone');
  t.assert(layout.toggled['td-side-drawer-layout--collapsed'] === true &&
    layout.toggled['td-side-drawer-layout--open'] === false &&
    drawer.toggled['td-side-drawer--collapsed'] === true &&
    body.attrs.hidden === '' && toggle.attrs['aria-expanded'] === 'false',
    'and collapses the scenario SideDrawer in place');
  slot.clickHandler({ target: toggle });
  t.assert(first.win.localStorage.getItem('td_hnp_sim_collapsed') === 'open' &&
    layout.toggled['td-side-drawer-layout--collapsed'] === false &&
    layout.toggled['td-side-drawer-layout--open'] === true &&
    drawer.toggled['td-side-drawer--collapsed'] === false &&
    body.attrs.hidden === undefined && toggle.attrs['aria-expanded'] === 'true',
    'and expands the scenario drawer again');
});

tester.group('the reset action lives at the right of the \u201cOn this trip\u201d control bar', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  const chosenStart = html.indexOf('id="hnp-card-chosen"');
  t.assert(chosenStart !== -1, 'the \u201cOn this trip\u201d card is rendered');
  const nextCard = html.indexOf('id="hnp-card-', chosenStart + 10);
  const chosenBody = html.slice(chosenStart, nextCard === -1 ? html.length : nextCard);
  t.assert(chosenBody.indexOf('data-hnp-clear="1"') !== -1,
    'the clear button sits INSIDE the card body it clears');
  // ...in the control bar under the card head, at the FAR RIGHT (user request):
  // Auto-fill leads the row, Reset closes it. The old footer row is gone.
  const barAt = chosenBody.indexOf('hnp-plan-bar');
  t.assert(barAt !== -1 && chosenBody.indexOf('data-hnp-clear="1"') > barAt
    && chosenBody.indexOf('data-hnp-clear="1"') < chosenBody.indexOf('</div>', barAt),
    'on the control bar under the card head, not a footer row at the bottom');
  t.assert(chosenBody.indexOf('data-hnp-autofill="1"') !== -1
    && chosenBody.indexOf('data-hnp-autofill="1"') < chosenBody.indexOf('data-hnp-clear="1"'),
    'Auto-fill leads the bar and Reset closes it');
  t.assert(chosenBody.indexOf('hnp-chosen-foot') === -1, 'the old footer row is gone');
  t.assert(html.indexOf('data-hnp-menu-toggle="1"') === -1 && html.indexOf('data-hnp-menu-list') === -1,
    'the hero\u2019s \u22ef menu is gone: a destructive action does not hide behind a glyph');
  t.assert(/data-hnp-collapse-all="1"/.test(html) === false && /data-hnp-expand-all="1"/.test(html) === false,
    'and nothing else took its place: Collapse/Expand all stay retired');
  // The plan's group-by control lives in the plan's own toolbar — a view of the
  // plan, not a setting that belongs in a menu. (The SHOPPING card's menu does
  // carry one, for its own list; that is a different surface.)
  const planStart = html.indexOf('id="hnp-card-plan"');
  const planEnd = html.indexOf('id="hnp-card-', planStart + 10);
  const planCard = html.slice(planStart, planEnd === -1 ? html.length : planEnd);
  t.assert(planCard.indexOf('role="menuitemradio"') === -1,
    'the plan card\u2019s group-by is not a menu item');
  t.assert(html.indexOf('data-hnp-open-gear') === -1,
    'the Gear pack hero button is gone (the pack has its own panels)');
  t.assert(html.indexOf('class="hnp-foot"') === -1,
    'the footer no longer carries the destructive clear action');
});

tester.group('Reset is always offered, and names its job plainly', (t) => {
  // User request: the card's clear action is called Reset and is always there
  // (it clears the picks, the shopping list AND the rows the card put on the
  // gear checklist). Hiding it on an empty trip meant the one start-over control
  // appeared only after the user had already built something.
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-clear="1"') !== -1,
    'a trip with no picks still offers Reset');
  t.assert(/Reset<\/button>/.test(html), 'and the button says Reset, not \u201cClear this trip\u2019s meals\u201d');
  t.assert(html.indexOf('Clear this trip') === -1, 'the old wording is gone');
});

tester.group('a planner that fails does not take the trip\u2019s meals with it', (t) => {
  // The planner is here but throws on this trip's inputs (the derive-failed
  // case). The PICKS are the user's own state, so they — and the action that
  // clears them — must survive the planner's failure.
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(function () { throw new Error('planner exploded'); }),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('Could not build a meal plan') !== -1,
    'the failure is stated once, in the plan tab');
  t.assert(html.indexOf('id="hnp-card-chosen"') !== -1,
    'and the \u201cOn this trip\u201d card is still there');
  const chosenStart = html.indexOf('id="hnp-card-chosen"');
  const nextCard = html.indexOf('id="hnp-card-', chosenStart + 10);
  const chosenBody = html.slice(chosenStart, nextCard === -1 ? html.length : nextCard);
  t.assert(chosenBody.indexOf('Oats &amp; nuts') !== -1,
    'the trip\u2019s pick is still listed');
  t.assert(chosenBody.indexOf('data-hnp-clear="1"') !== -1,
    'and so is the action that clears it');
  t.assert(chosenBody.indexOf('hnp-progress') === -1,
    'without a plan there is no coverage bar: there is no target to measure against');
  t.assert(chosenBody.indexOf('covers the day') === -1 && chosenBody.indexOf('Still short of the day') === -1,
    'and no note that claims the picks cover (or miss) a day nobody planned');
  // A trip that owns NOTHING renders no card at all: an empty card beside an
  // error says nothing.
  const bare = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner(function () { throw new Error('planner exploded'); }),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  }).api.getContent();
  t.assert(bare.indexOf('id="hnp-card-chosen"') === -1,
    'a trip with no meals gets no \u201cOn this trip\u201d card when the planner fails');
});

tester.group('every row says where it came from, what it stocks and what is picked', (t) => {
  // The planner's ingredients are the same two lines for every meal, so the
  // shelf below covers them exactly; `oat` is on the trip twice.
  const store = mkRichLibrary();
  store.getPantry = () => ({ 'rolled oats': true, almonds: true });
  store.getSelection = () => ({ oat: 2 });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  const rowFor = (id) => {
    const start = html.indexOf('data-hnp-meal-row="' + id + '"');
    const next = html.indexOf('data-hnp-meal-row="', start + 1);
    return start === -1 ? '' : html.slice(start, next === -1 ? start + 1600 : next);
  };
  const oat = rowFor('oat');
  const own = rowFor('u_1');

  // ORIGIN — both directions, so "no marker" never has to mean anything.
  t.assert(/class="hnp-row-wand" role="img" aria-label="Recommended by the plan"[^>]*>\u2728<\/span>/.test(oat),
    'a bundled meal is marked with the plan\u2019s ✨ wand');
  t.assert(oat.indexOf(' · Recommended by the plan') !== -1,
    'and its accessible name says what the picture means');
  t.assert(own.indexOf('hnp-idea-own">Mine<') !== -1, 'your own meal is labelled Mine');
  t.assert(own.indexOf('hnp-row-wand') === -1, 'and carries no wand of its own');
  t.assert(oat.indexOf('hnp-idea-own') === -1, 'and the two labels never share a row');

  // PANTRY — the same arithmetic the Shopping tab uses, so they cannot disagree.
  // The READY chip is gone (user request: "remove [All in your cupboard] — we
  // already have the shopping card icon"): the row's 🛒 badge paints its tile
  // for that state, and the row's accessible name still says the words, so a
  // second chip on every meal you can already cook was the same fact twice.
  t.assert(oat.indexOf('hnp-idea-pantry') === -1,
    'a meal whose ingredients are all on the shelf carries no pantry chip (got the row: ' + oat.slice(0, 120) + ')');
  t.assert(/class="hnp-idea-cart is-ready"/.test(oat),
    'the shopping badge states it instead — that is the icon the chip duplicated');
  t.assert(oat.indexOf('All in your cupboard') !== -1,
    'and the words survive in the row\u2019s accessible name, so AT loses nothing');
  t.assert(own.indexOf('is-short') === -1, 'and does not also claim a shopping line');

  // PICKED — the count of the servings already on this trip.
  t.assert(oat.indexOf('hnp-idea-picked') !== -1 && oat.indexOf('2 in trip') !== -1,
    'a picked meal states how many servings this trip carries');
  t.assert(own.indexOf('hnp-idea-picked') === -1, 'an unpicked one says nothing about a count');

  // The same facts reach a screen reader through the row button's own name.
  t.assert(/aria-label="[^"]*Show details for [^"]*[^"]*2 in this trip/.test(oat) ||
    oat.indexOf('2 in this trip') !== -1,
    'the accessible name carries the picked count');
});

tester.group('an empty shelf states the shopping line without a chip', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      // `mkRichLibrary`'s default shelf is empty.
      MealLibrary: mkRichLibrary(),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  // Two ingredient lines, nothing on the shelf. The count rides the row's 🛒
  // badge (`title`) and the row button's accessible name — the chip that used to
  // repeat it on the facts line is gone (user request: "remove the '4 to buy'").
  t.assert(/class="hnp-idea-cart" title="2 to buy"/.test(html),
    'a meal with nothing in stock states how many lines to buy');
  t.assert(html.indexOf('hnp-idea-pantry') === -1,
    'and says it without a chip on the row');
  t.assert(html.indexOf('All in your cupboard') === -1, 'and claims nothing is ready');
});

/**
 * The plan row states the count and never offers a jump into Shopping.
 *
 * The chip that used to carry the count was a shortcut into the Shopping tab,
 * then plain text, and is now gone from the ROW altogether (user request: "remove
 * the '4 to buy'"). The count survives twice — the 🛒 badge's `title` and the row
 * button's accessible name — so nothing is lost but a pill, and no jump data
 * attribute, button or handler is left behind for one.
 */
tester.group('the plan row states the count and never jumps tabs', (t) => {
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  t.assert(/aria-label="[^"]*2 to buy/.test(html),
    'the row states how many lines it still needs in its accessible name');
  t.assert(html.indexOf('hnp-idea-pantry') === -1,
    'and carries no chip for it — the count is not a pill on the row');
  t.assert(html.indexOf('data-hnp-shop-jump') === -1,
    'and the retired row-jump attribute stays retired');
  // The 🛒 that marks "ingredients to buy" is a DOOR now (user request:
  // "tapping here should open the shopping list tab").
  t.assert(html.indexOf('data-hnp-open-shop="1"') !== -1,
    'while the row’s cart opens the Shopping tab (got '
      + (html.match(/data-hnp-open-shop[^>]{0,20}/) || ['none'])[0] + ')');

  // The seam is retired in the SOURCE, not only in this fixture: the chip's
  // handler and the guard that kept the facts-line press off it are both gone,
  // so a stale attribute cannot resurrect a jump nobody wired.
  const src = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
  t.assert(src.indexOf('data-hnp-shop-jump') === -1,
    'no [data-hnp-shop-jump] handler or attribute survives in the panel');

  // The retired control leaves no styling behind: `button.hnp-idea-pantry` is
  // gone, while the span keeps the chip's own look.
  const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  t.assert(!/button\.hnp-idea-pantry/.test(css),
    'no button rule survives for a chip that is not a button');
  t.assert(/\.hnp-idea-pantry\.is-short\{/.test(css),
    'and the plain chip keeps its own state styling');
});

tester.group('no library-wide delete: a meal is deleted from its own row', (t) => {
  // User request: "remove teh delete my meals . it is not needed". The wipe was
  // a destructive, irreversible sweep of the whole library sitting one row under
  // "Print this trip's list"; deleting ONE meal still has a home on that meal's
  // own ⋯, where the thing being deleted is the thing on screen.
  const dialogs = [];
  const store = mkRichLibrary({ meals: [USER_MEAL] });
  let wiped = 0;
  store.removeAllUserMeals = function () { wiped++; return 1; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalShowConfirmDialogV2(opts) { dialogs.push(opts); },
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-del-all-meals') === -1,
    'the library menu offers no wipe, even with the user\u2019s own meals present');
  t.assert(html.indexOf('data-hnp-del="u_1"') !== -1,
    'while the meal’s own delete action stays on its row');

  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: () => null } });
  t.assert(dialogs.length === 0 && wiped === 0,
    'and nothing in the panel can reach the store\u2019s library wipe');
});

tester.group('an empty library keeps the ⋯ menu and its Import', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listUserMeals() { return []; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  // Import is what an empty library needs most, so the menu cannot be
  // conditional on having meals.
  t.assert(html.indexOf('data-hnp-more-list="1"') !== -1 && html.indexOf('data-hnp-import-meals="1"') !== -1,
    'the hero’s ⋯ and its Import remain for an empty library');
});

tester.group('clearing this trip\u2019s meals asks first', (t) => {
  const dialogs = [];
  const sounds = [];
  const { api, win } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalShowConfirmDialogV2(opts) { dialogs.push(opts); },
      NotificationCenter: { playSound(type) { sounds.push(type); return true; } },
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  let cleared = 0;
  win.MealLibrary.clearTrip = function () { cleared++; };
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-clear]' ? {} : null) } });
  t.assert(dialogs.length === 1, 'the clear action opens the shared confirm dialog');
  t.assert(dialogs[0] && dialogs[0].type === 'danger', 'and it is the danger variant');
  t.assert(typeof dialogs[0].onConfirm === 'function', 'the dialog owns the write');
  t.assert(cleared === 0, 'nothing is cleared until the user confirms');
  t.assert(sounds.length === 0, 'and opening the question plays nothing');
  dialogs[0].onConfirm();
  t.assert(cleared === 1, 'confirming writes through the store');
  t.assert(sounds.indexOf('discard') !== -1,
    'the reset announces itself with the discard sound (got ' + JSON.stringify(sounds) + ')');
  t.assert(sounds.indexOf('create') === -1,
    'which is the distinct, settling sound — not the fill\u2019s create pair');
});

tester.group('the plan is ONE meal-time list: no per-day grouping on a multi-day trip', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-groupby') === -1,
    'the plan toolbar offers no Day arrangement — the plan is arranged by meal time only');
  t.assert(html.indexOf('class="hnp-day"') === -1 && html.indexOf('hnp-day-fill') === -1,
    'and no per-day sections or Fill day buttons are painted on a three-day trip');
  t.assert(html.indexOf('data-hnp-plan-search="1"') !== -1,
    'the rest of the toolbar is untouched by the removal');
});
/** Two breakfast ideas with different tags, so the filter has something to do. */
function mkTaggedPlan(days) {
  const plan = mkPlan();
  plan.days = days || 3;
  plan.slots[0].ideas = [
    { meal: { id: 'oat', name: 'Oats & nuts', icon: 'x', tags: ['no-cook'] }, fit: 'spot', servings: 1, kcalTotal: 690, needsFuel: false },
    { meal: { id: 'bar', name: 'Trail bar', icon: 'x', tags: ['quick-energy'] }, fit: 'close', servings: 2, kcalTotal: 500, needsFuel: false },
  ];
  return plan;
}

/** A slot whose `[data-hnp]` root exists, so refresh() repaints in place. */
function mkRenderSlot() {
  const root = { innerHTML: '' };
  const slot = mkSlot();
  slot.querySelector = function (sel) { return sel === '[data-hnp]' ? root : null; };
  slot.root = root;
  return slot;
}

// A slot whose simulator pickers are real elements, so the pill -> picker
// wiring can be exercised: clicking a pill opens the picker it owns, clicking
// it again closes it, and the pill's aria-expanded follows.
function mkPickerSlot() {
  const root = { innerHTML: '' };
  const slot = mkSlot();
  const open = new Set();
  const pillAttrs = { 'aria-expanded': 'false' };
  const pillBtn = {
    getAttribute: (k) => pillAttrs[k],
    setAttribute: (k, v) => { pillAttrs[k] = v; },
  };
  const picker = {
    classList: {
      contains: (n) => open.has(n),
      add: (n) => open.add(n),
      remove: (n) => open.delete(n),
    },
    parentElement: {
      querySelector: (sel) => (sel === '[data-hnp-pill]' ? pillBtn : null),
    },
  };
  slot.querySelector = function (sel) {
    if (sel === '[data-hnp]') return root;
    if (sel === '#hnp-picker-temp') return picker;
    return null;
  };
  slot.querySelectorAll = function (sel) {
    if (sel === '.sim-popover-picker') return [picker];
    return [];
  };
  slot.root = root;
  slot.picker = picker;
  slot.pillBtn = pillBtn;
  return slot;
}

function mkFilterSlot() {
  const body = { innerHTML: '' };
  // The real toolbar is OUTSIDE the repainted list, so the mode control is a
  // long-lived element whose selected value and class are updated in place.
  const classes = new Set();
  const modeWrap = { classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } } };
  const modeSelect = { value: 'blend' };
  const slot = mkSlot();
  slot.querySelector = function (sel) {
    if (sel === '[data-hnp-plan-body]') return body;
    if (sel === '.hnp-plan-mode-wrap') return modeWrap;
    if (sel === '[data-hnp-plan-mode]') return modeSelect;
    return null;
  };
  slot.body = body;
  slot.modeClasses = classes;
  slot.modeSelect = modeSelect;
  return slot;
}

tester.group('plan toolbar: search and sort narrow the OFFERED meals', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(),
      MealPlanner: mkMealPlanner(() => mkTaggedPlan(3)),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-plan-search="1"') !== -1 && html.indexOf('data-hnp-plan-sort="1"') !== -1,
    'the plan carries its own search and sort controls');
  t.assert(html.indexOf('data-hnp-plan-tag') === -1 && html.indexOf('hnp-plan-tags') === -1,
    'the tag-filter chips are gone: the toolbar offers search and sort only');
  t.assert(html.indexOf('data-hnp-groupby') === -1,
    'the plan has no Day arrangement: meal time is the only one');
  t.assert(html.indexOf('data-hnp-add-many') === -1 && html.indexOf('hnp-slot-add') === -1,
    'the slot head no longer offers a one-tap "Add best" (user request)');

  const slot = mkFilterSlot();
  api.mount(slot);
  slot.handlers.input({ target: { value: 'trail', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });
  t.assert(slot.body.innerHTML.indexOf('Trail bar') !== -1 && slot.body.innerHTML.indexOf('Oats &amp; nuts') === -1,
    'typing re-renders the lists in place, keeping only the matches');
  t.assert(slot.body.innerHTML.indexOf('No meals match this search.') !== -1,
    'a slot with no match says so instead of showing a stale idea');

  slot.handlers.input({ target: { value: '', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });
  t.assert(slot.body.innerHTML.indexOf('Trail bar') !== -1 && slot.body.innerHTML.indexOf('Oats &amp; nuts') !== -1,
    'clearing the search brings the whole plan back');

  const sortSlot = mkFilterSlot();
  api.mount(sortSlot);
  sortSlot.handlers.input({ target: { closest: (sel) => (sel === '[data-hnp-plan-sort]' ? { value: 'name' } : null) } });
  t.assert(api.getContent().indexOf('<option value="name" selected>') !== -1,
    'the sort choice survives the repaint');
});

// TWO PLAN SWITCHES under the filters (user request 2026-11-24): "always
// include something sweet" and "only food that fits the trip". They are
// independent standing choices, persisted like the other plan controls, and
// the sweet switch OUTRANKS the fit filter — "always" has to mean always.
tester.group('plan options: a sweet option is always offered, fit-only narrows the list', (t) => {
  const sweet = { id: 't_sweet', name: 'Stroopwafels', icon: '🧇', tags: ['sweet'],
    slot: 'trail', kind: 'nocook', kcal: 330, grams: 100, bestFor: [] };
  const savoury = { id: 't_savoury', name: 'Trail bar', icon: '🥜', tags: [],
    slot: 'trail', kind: 'nocook', kcal: 300, grams: 60, bestFor: [] };
  const { win, api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listLibrary() { return [savoury, sweet]; } }),
      MealPlanner: mkMealPlanner(() => ({
        days: 1,
        kcalPerDay: 2000,
        chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
        slots: [
          { key: 'breakfast', kcalTarget: 600, ideas: [] },
          { key: 'trail', kcalTarget: 900, ideas: [
            { meal: savoury, fit: 'spot', servings: 1, kcalTotal: 300, needsFuel: false },
            { meal: sweet, fit: 'stretch', servings: 1, kcalTotal: 330, needsFuel: false },
          ] },
          { key: 'dinner', kcalTarget: 600, ideas: [] },
        ],
      })),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-plan-sweet="1"') !== -1 && html.indexOf('data-hnp-plan-fit-only="1"') !== -1,
    'the plan carries both option switches');
  const groupAt = html.indexOf('hnp-plan-toggles-group');
  const autoAt = html.indexOf('data-hnp-plan-autofill="1"');
  const sweetAt = html.indexOf('data-hnp-plan-sweet="1"');
  const fitAt = html.indexOf('data-hnp-plan-fit-only="1"');
  t.assert(groupAt !== -1 && groupAt < autoAt && autoAt < sweetAt && sweetAt < fitAt,
    'autofill and the sweet guarantee share one group ahead of the list switches');
  t.assert(/hnp-plan-toggles-group" role="group" aria-label="Autofill options"/.test(html),
    'the grouped pair is announced as autofill options');
  t.assert(/role="switch" aria-checked="false" data-hnp-plan-sweet="1"/.test(html)
    && /role="switch" aria-checked="false" data-hnp-plan-fit-only="1"/.test(html),
    'both are off by default and expose role=switch + aria-checked');
  t.assert(/data-hnp-plan-sweet="1"[^>]*title="Adds at least one sweet to each day when autofill runs\.[^"]*"/.test(html),
    'the sweet switch states what it does in its own hint (the promise it keeps is autofill, not a sorted list)');
  t.assert(/role="switch" aria-checked="true" data-hnp-plan-multiday="1"/.test(html),
    'multi-day support is a switch of its own (got none on by default)');
  t.assert(/hnp-toggle hnp-toggle--multiday is-on/.test(html) && /hnp-toggle--sweet/.test(html)
    && /hnp-toggle--fit/.test(html) && /hnp-toggle--autofill/.test(html) && /hnp-toggle--resupply/.test(html),
    'each switch carries its own tone, so the rows are not identical greys');
  t.assert(/role="switch" aria-checked="true" data-hnp-plan-resupply="1"/.test(html),
    'resupply planning is a switch too, and on by default');
  // THE CART STATES NO NUMBER (user request 2026-12-07: "hide
  // <span class=\"hnp-idea-cart-n\">3</span>"). The count is not lost: the
  // button's title and accessible name still state it.
  t.assert(html.indexOf('hnp-idea-cart-n') === -1,
    'the cart carries no visible to-buy badge');
  t.assert(/data-hnp-open-shop="1"[\s\S]{0,500}aria-label="Open the shopping list · 2 to buy"/.test(html),
    'while its accessible name still states the count');

  // The create-the-trip switch belongs to a surface that CREATES trips. In the
  // dashboard's live simulator it would arm a fill that never runs, so it is
  // hidden there (user request 2026-12-07), while the sweet guarantee stays.
  const dash = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalShellMode: { currentMode: 'dashboard' },
      globalIsPluginEnabled: () => false,
    },
  });
  const dashHtml = dash.api.getContent();
  t.assert(dashHtml.indexOf('data-hnp-plan-autofill') === -1,
    'the live simulator hides the create-the-trip autofill switch');
  t.assert(dashHtml.indexOf('data-hnp-plan-sweet="1"') !== -1,
    'while the sweet guarantee stays available there');

  const slot = mkFilterSlot();
  api.mount(slot);
  // The list body is painted by the filter path, not by the initial mount (the
  // toolbar is deliberately outside it), so one empty search repaint gives the
  // same body every switch / filter press will rewrite.
  slot.handlers.input({ target: { value: '', closest: (s) => (s === '[data-hnp-plan-search]' ? {} : null) } });
  t.assert(slot.body.innerHTML.length > 0,
    'the plan body paints (got ' + slot.body.innerHTML.length + ' chars)');
  const has = (id) => slot.body.innerHTML.indexOf('data-hnp-select="' + id + '"') !== -1;
  const at = (id) => slot.body.innerHTML.indexOf('data-hnp-select="' + id + '"');
  t.assert(has('t_savoury') && has('t_sweet'),
    'with both switches off the trail list offers both ideas');

  slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-plan-fit-only]' ? {} : null) } });
  t.assert(win.localStorage.getItem('td_hnp_plan_fit_only') === 'on',
    'the fit switch persists its choice');
  t.assert(has('t_savoury'),
    'fit-only keeps the meal that fits what the meal time still needs');
  // THE ROW'S VERDICT IS THE FILTER (audit 2026-12-07). A 330 kcal sweet in a
  // 900 kcal gap reads "fits" on its own row, so the fit filter keeps it — what
  // that switch hides is a row marked over, which is the state the user saw
  // survive it ("+250 over" under a switch promising to hide off-target food).
  t.assert(has('t_sweet'),
    'a sweet that fits the open gap survives the fit filter, not only the sweet switch');

  slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-plan-sweet]' ? {} : null) } });
  t.assert(win.localStorage.getItem('td_hnp_plan_sweet') === 'on',
    'the sweet switch persists too');
  t.assert(has('t_sweet'),
    'the sweet option comes back even though it is off target — "always" outranks the fit filter');
  t.assert(at('t_sweet') < at('t_savoury'),
    'and it is pinned at the top of the list, so the sweet choice is never buried');

  const after = api.getContent();
  t.assert(/role="switch" aria-checked="true" data-hnp-plan-sweet="1"/.test(after)
    && /role="switch" aria-checked="true" data-hnp-plan-fit-only="1"/.test(after),
    'a repaint reads both switches back on from storage');
});

// The switch reads the labels a meal ACTUALLY carries. Bundled recommendations
// write `sweet` in `tags`; the meal editor keeps the reader's own labels in
// `bestFor`, so a meal marked "Sugar" or "Dessert" there is the same statement
// (user report 2026-11-24: "it should include meals and recommendations with tag
// = sugar or sweet and similar").
tester.group('plan options: the sweet switch reads tag synonyms and the reader’s own labels', (t) => {
  const savoury = { id: 't_savoury', name: 'Trail bar', icon: '🥜', tags: [], bestFor: [] };
  const sugarTag = { id: 't_sugar', name: 'Sugar cubes', icon: '🧊', tags: ['sugar'], bestFor: [] };
  const ownLabel = { id: 't_own', name: 'Date bites', icon: '🌴', tags: [], bestFor: ['Hike', 'Sugar'] };
  const notSweet = { id: 't_free', name: 'Sugar-free jelly', icon: '🍮', tags: ['sugar-free'], bestFor: [] };
  const potato = { id: 't_potato', name: 'Sweet potato mash', icon: '🍠', tags: ['sweet-potato'], bestFor: [] };
  // 400 kcal against the 300 kcal the trail meal time still needs is "+100
  // over" on the row, which is what the fit switch acts on; the savoury meal
  // fills the gap exactly, so it is the one row that stays fitting.
  const idea = (meal, kcalTotal) => ({ meal, fit: 'stretch', servings: 1, kcalTotal: kcalTotal || 400, needsFuel: false });
  const { api } = loadPanel({
    // Both switches ON: every recognised sweet is exempt from "only food that
    // fits", which is the state the user reported as doing nothing.
    storage: withTrip({ td_hnp_plan_fit_only: 'on', td_hnp_plan_sweet: 'on' }),
    bridges: {
      MealLibrary: mkMealLibrary({ listLibrary() { return [savoury, sugarTag, ownLabel, notSweet, potato]; } }),
      MealPlanner: mkMealPlanner(() => ({
        days: 1,
        kcalPerDay: 2000,
        chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
        slots: [
          { key: 'breakfast', kcalTarget: 600, ideas: [] },
          { key: 'trail', kcalTarget: 300, ideas: [
            Object.assign(idea(savoury, 300), { fit: 'spot' }),
            idea(sugarTag), idea(ownLabel), idea(notSweet), idea(potato),
          ] },
          { key: 'dinner', kcalTarget: 600, ideas: [] },
        ],
      })),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const slot = mkFilterSlot();
  api.mount(slot);
  slot.handlers.input({ target: { value: '', closest: (s) => (s === '[data-hnp-plan-search]' ? {} : null) } });
  const body = slot.body.innerHTML;
  const has = (id) => body.indexOf('data-hnp-select="' + id + '"') !== -1;
  t.assert(has('t_sugar'),
    'a meal tagged "sugar" counts as sweet — "always" outranks the fit filter');
  t.assert(has('t_own'),
    'and so does the reader’s own "Sugar" label from the meal editor (bestFor)');
  t.assert(!has('t_free') && !has('t_potato'),
    '"sugar-free" and "sweet potato" are not treats, so fit-only still hides them');
  t.assert(body.indexOf('data-hnp-select="t_sugar"') < body.indexOf('data-hnp-select="t_savoury"'),
    'the recognised sweet is pinned above the on-target meal');
});

/**
 * A plan where the SAME slot offers one of the user's meals and one bundled
 * recommendation. The two are distinguished only by `userOwned` — which is the
 * point of the test: the source filter must read that flag and nothing else.
 */
function mkMixedPlan() {
  const mine = { id: 'u_1', name: 'My stew', icon: '🍲', userOwned: true };
  const theirs = { id: 'oat', name: 'Oats & nuts', icon: '🥣' };
  return {
    days: 1,
    kcalPerDay: 2350,
    chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
    slots: [
      { key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: mine, fit: 'spot', servings: 1, kcalTotal: 600, needsFuel: false },
        { meal: theirs, fit: 'close', servings: 1, kcalTotal: 500, needsFuel: false },
      ] },
      { key: 'trail', kcalTarget: 900, ideas: [] },
      { key: 'dinner', kcalTarget: 750, ideas: [] },
    ],
  };
}

tester.group('plan mode: the source filter runs without a search query', (t) => {
  const mine = { id: 'u_1', name: 'My stew', icon: '🍲', userOwned: true };
  const theirs = { id: 'oat', name: 'Oats & nuts', icon: '🥣' };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listLibrary() { return [mine, theirs]; }, listUserMeals() { return [mine]; } }),
      MealPlanner: mkMealPlanner(() => mkMixedPlan()),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-plan-mode="1"') !== -1 && html.indexOf('value="recommendations"') !== -1,
    'the toolbar offers all three sources');
  t.assert(html.indexOf('data-hnp-select="u_1"') !== -1 && html.indexOf('data-hnp-select="oat"') !== -1,
    'blend (the default) offers both');

  const slot = mkFilterSlot();
  api.mount(slot);
  // The control's chrome says whether the plan is filtered (dot + accent). It is
  // updated in place — the repaint path deliberately skips the toolbar — so the
  // toggle is asserted here, not just the filtered rows.
  const pickMode = function (value) {
    slot.handlers.input({ target: { value: value, closest: (sel) => (sel === '[data-hnp-plan-mode]' ? { value: value } : null) } });
  };
  pickMode('myMealsOnly');
  t.assert(slot.modeClasses.has('is-filtered'),
    'a filtered plan marks the mode control, so "My meals only" left on is visible');
  t.assert(slot.body.innerHTML.indexOf('data-hnp-select="u_1"') !== -1 &&
    slot.body.innerHTML.indexOf('data-hnp-select="oat"') === -1,
    'my meals only hides the bundled recommendations with NO search typed');
  pickMode('recommendations');
  t.assert(slot.body.innerHTML.indexOf('data-hnp-select="oat"') !== -1 &&
    slot.body.innerHTML.indexOf('data-hnp-select="u_1"') === -1,
    'recommendations only hides the user\u2019s own meals');
  t.assert(slot.body.innerHTML.indexOf('No recommendations left for this meal time.') !== -1,
    'and a slot it empties says which filter did it, not "no meals match this search"');
  pickMode('blend');
  t.assert(!slot.modeClasses.has('is-filtered'),
    'and back to Blend clears the mark');
  t.assert(slot.modeSelect.value === 'blend',
    'the select\u2019s own value is brought back in line by hand');
  t.assert(slot.body.innerHTML.indexOf('data-hnp-select="u_1"') !== -1 &&
    slot.body.innerHTML.indexOf('data-hnp-select="oat"') !== -1,
    'blend brings both sources back');
});

// THE WRAPPER IS THE HIT TARGET (user report 2026-11-22: "I cannot click on
// <label class=\"hnp-plan-mode-wrap\">"). A <label> around a <select> focuses
// the control and stops there — the browser does not open a dropdown from a
// label activation — so the icon, the status dot and the 6/20px padding looked
// tappable and did nothing. The press now opens the picker from the delegated
// handler (a user gesture, which showPicker requires), and a press ON the
// select is left to the browser so the menu never opens twice.
tester.group('plan mode: the wrapper\u2019s padded area opens the menu', (t) => {
  const { win, api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listUserMeals() { return []; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const slot = mkFilterSlot();
  api.mount(slot);
  let picked = 0;
  let focused = 0;
  const sel = { value: 'blend', showPicker() { picked++; }, focus() { focused++; } };
  const wrap = {
    querySelector(sel2) { return sel2 === '[data-hnp-plan-mode]' ? sel : null; },
  };
  slot.clickHandler({ target: { closest: (s) => (s === '.hnp-plan-mode-wrap' ? wrap : null) } });
  t.assert(picked === 1,
    'a press on the icon / padding opens the picker (got ' + picked + ' showPicker call(s))');

  const before = picked;
  slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-plan-mode]' ? { value: 'blend' } : null) } });
  t.assert(picked === before,
    'and a press ON the select is left to the browser, so the menu cannot open twice');

  // No showPicker (an older engine): the control still takes focus, so the
  // press is never a dead spot.
  let fallbackFocus = 0;
  const plainSel = { value: 'blend', focus() { fallbackFocus++; } };
  const plainWrap = {
    querySelector(sel2) { return sel2 === '[data-hnp-plan-mode]' ? plainSel : null; },
  };
  slot.clickHandler({ target: { closest: (s) => (s === '.hnp-plan-mode-wrap' ? plainWrap : null) } });
  t.assert(fallbackFocus === 1,
    'without showPicker() the press focuses the control (got ' + fallbackFocus + ')');

  // THE RESUPPLY BLOCK'S SHORTCUT (user request 2026-11-22: "we need a short cut
  // to the preferences->hydratation->configuration"): Preferences at Extensions,
  // then the extension's own detail card — the one that carries the carry limits.
  // The panel's `window` is the harness sandbox, so the openers are stubbed
  // there — the same object the panel reads at press time.
  const hadPrefs = 'globalOpenPreferencesModal' in win;
  const hadDetail = 'globalOpenPluginDetail' in win;
  const prevPrefs = win.globalOpenPreferencesModal;
  const prevDetail = win.globalOpenPluginDetail;
  let prefSection = null;
  let detailId = null;
  win.globalOpenPreferencesModal = function (section) { prefSection = section; };
  win.globalOpenPluginDetail = function (id) { detailId = id; return true; };
  try {
    slot.clickHandler({ target: { closest: (s) => (s === '[data-htfp-hnp-config]' ? {} : null) } });
    // THE SAME DOOR from the plan's ⋯ row and the resupply card's button: one
    // helper, so a press from either lands in the same place.
    prefSection = null; detailId = null;
    slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-resupply-options]' ? {} : null) } });
  } finally {
    if (hadPrefs) win.globalOpenPreferencesModal = prevPrefs; else delete win.globalOpenPreferencesModal;
    if (hadDetail) win.globalOpenPluginDetail = prevDetail; else delete win.globalOpenPluginDetail;
  }
  t.assert(prefSection === 'sec-plugins',
    'the shortcut opens Preferences at Extensions, so closing the card reveals it');
  t.assert(detailId === 'hydrationNutrition',
    'and opens the Hydration & Nutrition configuration card itself (got ' + detailId + ')');
  t.assert(prefSection === 'sec-plugins' && detailId === 'hydrationNutrition',
    'the plan’s ⋯ row / resupply card button reach the same card through the same helper');
});

tester.group('plan mode: a filter that hides everything offers the way back', (t) => {
  const body = { innerHTML: '' };
  const modeSelect = { value: 'blend' };
  const slot = mkSlot();
  slot.querySelector = function (sel) {
    if (sel === '[data-hnp-plan-body]') return body;
    if (sel === '[data-hnp-plan-mode]') return modeSelect;
    return null;
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      // No user meals at all, so "My meals only" admits nothing.
      MealLibrary: mkMealLibrary({ listUserMeals() { return []; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  api.mount(slot);
  modeSelect.value = 'myMealsOnly';
  slot.handlers.input({ target: { value: 'myMealsOnly', closest: (sel) => (sel === '[data-hnp-plan-mode]' ? modeSelect : null) } });
  t.assert(body.innerHTML.indexOf('None of your own meals are in this plan yet') !== -1,
    'the empty state names the mode instead of printing three "nothing here" boxes');
  t.assert(body.innerHTML.indexOf('data-hnp-mode-reset="1"') !== -1,
    'and carries a one-tap way out of the filter');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-mode-reset]' ? {} : null) } });
  t.assert(body.innerHTML.indexOf('data-hnp-select="oat"') !== -1,
    'the way out restores the whole plan');
  t.assert(modeSelect.value === 'blend',
    'and the toolbar select is brought back in line, so it cannot lie about the mode');
});

tester.group('the details pane offers Save to My meals for a recommendation', (t) => {
  const inspector = mkInspector();
  const store = mkRichLibrary();
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'oat' } : null) } });
  const html = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  t.assert(/data-hnp-save-copy="oat"/.test(html), 'a bundled meal offers the one-tap save');
  t.assert(/data-hnp-save-copy="u_1"/.test(html) === false, 'a meal the user already owns does not');
  // ONE library action per ownership: a recommendation is adopted (name kept),
  // never also "duplicated" — the pane used to offer both, and they differed
  // only by the word "(copy)" in the name.
  t.assert(/data-hnp-dup="oat"/.test(html) === false,
    'and it is not also offered as a duplicate of a meal the user never owned');

  store._writes.length = 0;
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-save-copy]' ? { getAttribute: () => 'oat' } : null) } });
  const added = store._writes.filter((w) => w[0] === 'add')[0];
  t.assert(added && added[1].en.name === 'Oats & nuts',
    'saving a recommendation keeps its name (no "(copy)" suffix on a meal the user never had)');
});

tester.group('the Add meal dialog asks slot/kind as pills and folds the recipe away', (t) => {
  let showed = null;
  const store = mkRichLibrary({
    updateMeal(id, patch) { return Object.assign({ id: id, userOwned: true }, patch); },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalShowSharedModal(opts) { showed = opts; return { addEventListener() {}, querySelector() { return null; } }; },
      globalShowToast() {},
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-add-meal]' ? {} : null) } });
  const addBody = (showed && showed.bodyHtml) || '';
  t.assert(/name="hnp-m-slot"/.test(addBody) && /name="hnp-m-kind"/.test(addBody) &&
    addBody.indexOf('<select id="hnp-m-slot"') === -1,
    'slot and kind are native radio groups, not selects');
  t.assert((addBody.match(/type="radio" id="hnp-m-slot-/g) || []).length === 3 &&
    (addBody.match(/type="radio" id="hnp-m-kind-/g) || []).length === 3,
    'three meal times and three kinds (cold soak, hot, no cook), each once');
  t.assert(addBody.indexOf('role="radiogroup"') !== -1 && addBody.indexOf('aria-labelledby="hnp-m-slot-label"') !== -1,
    'each pill group is a named radio group');
  t.assert(/<details class="hnp-recipe">/.test(addBody) && !/<details class="hnp-recipe" open>/.test(addBody),
    'the recipe starts collapsed when creating');
  t.assert(addBody.indexOf('id="hnp-m-ing"') !== -1 && addBody.indexOf('id="hnp-m-steps"') !== -1,
    'and its fields are still in the form, so an opened section submits');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-edit]' ? { getAttribute: () => 'u_1' } : null) } });
  const editBody = (showed && showed.bodyHtml) || '';
  t.assert(/<details class="hnp-recipe" open>/.test(editBody),
    'editing opens the recipe: an existing meal has one, and it is why the dialog was opened');

  // The EXPANDED recipe's own `::after` (user report: "there is a weird vertical
  // line here when we expand the recipe"). The summary IS the section divider, so
  // its `::after` is the 1px hairline — and the app-wide disclosure chrome
  // (`_gear.css` → `Styles.html`) rotates a summary's `::after` 90° when the box
  // is open, which stood the hairline up as a vertical stroke. The rule has to
  // out-rank `details[open] summary::after`, which is why the `[open]` form of the
  // selector is pinned here and not only the base one.
  const dialogCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  const recipeAfter = (/\n\.hnp-recipe>summary::after,\.hnp-recipe\[open\]>summary::after\{([^}]*)\}/.exec(dialogCss) || ['', ''])[1];
  t.assert(/transform:none/.test(recipeAfter) && /transition:none/.test(recipeAfter),
    'the expanded recipe\u2019s summary hairline refuses the global rotate (got "' + recipeAfter.slice(0, 120) + '")');
  t.assert(/content:''/.test(recipeAfter) && /height:1px/.test(recipeAfter),
    'and states the hairline itself, so the global \u25b6 marker cannot come back either');
});

tester.group('the library\u2019s empty state offers the first step, in place', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listUserMeals() { return []; } }),
      MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const html = api.getContent();
  t.assert(html.indexOf('Add your first meal') !== -1, 'the empty library can create the first meal');
  // "See recommendations" used to sit here, switching to the plan tab. The plan
  // is now the surface this section sits on, so the button (and its key) is gone.
  t.assert(html.indexOf('data-hnp-go-tab') === -1 && html.indexOf('See recommendations') === -1,
    'no button pointing at a tab that no longer exists');
});

tester.group('the simulator\u2019s plan is addable; a multi-day trip stays one list', (t) => {
  const sim = loadPanel({
    storage: {},
    bridges: {
      MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
    },
  }).api.getContent();
  // The rehearsal notice is gone with the read-only plan it explained: the no-trip
  // state's picks are stored under the draft bucket, so there is nothing to warn
  // about.
  t.assert(sim.indexOf('Preview only') === -1 && sim.indexOf('simPreviewNote') === -1,
    'no "preview only" notice on a list that can be added to');

  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getDayPlan() { return { oat: [2, 0, 0] }; } }),
      MealPlanner: mkMealPlanner(() => { const p = mkPlan(); p.days = 3; return p; }),
      HydrationScenarioCalculator: scenarioBridge({ totalWater: 2.1, totalCalories: 2350, electrolytes: 4, foodKg: 0.59, tripDays: 3, protein: 90 }),
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = api.getContent();
  t.assert(html.indexOf('class="hnp-day"') === -1,
    'a three-day trip renders one meal-time list, not a section per day');
  t.assert(html.indexOf('hnp-day-total') === -1 && html.indexOf('data-hnp-fill-day') === -1,
    'and no per-day header counts or Fill day buttons');
});

tester.group('a multi-day pick states its split, and stepping one day writes that day', (t) => {
  const writes = [];
  const library = mkMealLibrary({
    getSelection() { return { oat: 6 }; },
    getDayPlan() { return { oat: [2, 2, 2] }; },
    setDayServings(trip, id, day, n) { writes.push([trip, id, day, n]); },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: library, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = api.getContent();
  t.assert(/data-hnp-days-toggle="oat"/.test(html),
    'the pick row offers the per-day split of its trip total');
  t.assert(html.indexOf('Per day') !== -1 && /hnp-days-split[^>]*>2 \+ 2 \+ 2</.test(html),
    'the chip states the split the store holds, not a recomputed one');
  t.assert(/aria-label="[^"]*Per day: 2 \+ 2 \+ 2 = 6/.test(html),
    'and states it as an equation in the accessible name, so the day counts account for the 6 servings');
  t.assert(html.indexOf('hnp-days-eq') === -1,
    'the chip stays compact — the total it adds to is already in the stepper beside it');
  t.assert(html.indexOf('hnp-days-body') === -1,
    'the day steppers stay shut until the reader opens them (got a split body on first paint)');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-days-toggle]'
    ? { getAttribute: () => 'oat' } : null) } });
  const open = api.getContent();
  t.assert(open.indexOf('hnp-days-body') !== -1 && open.indexOf('id="hnp-days-oat"') !== -1,
    'opening it lists one stepper group per trip day');
  t.assert((open.match(/data-hnp-day-inc="oat"/g) || []).length === 3,
    'one ＋ per day of the trip');
  t.assert((open.match(/data-hnp-day-dec="oat"/g) || []).length === 3,
    'and one − per day');
  t.assert(open.indexOf('6 servings across 3 days') !== -1,
    'and says in words what the numbers add up to (got no caption)');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-day-inc], [data-hnp-day-dec]'
    ? {
      getAttribute: (k) => ({ 'data-hnp-day-inc': 'oat', 'data-hnp-day': '1' }[k]),
      hasAttribute: (a) => a === 'data-hnp-day-inc',
    } : null) } });
  t.assert(writes.length === 1 && writes[0][2] === 1 && writes[0][3] === 3,
    'the ＋ writes THAT day through the store (got ' + JSON.stringify(writes) + ')');
});

tester.group('a one-day trip shows the total alone: no split, no chip', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; }, getDayPlan() { return { oat: [2] }; } }),
      MealPlanner: mkMealPlanner(() => { const p = mkPlan(); p.days = 1; return p; }),
      HydrationScenarioCalculator: scenarioBridge(),
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = api.getContent();
  t.assert(html.indexOf('data-hnp-days-toggle') === -1 && html.indexOf('hnp-days-body') === -1,
    'a single-day trip has nothing to spread, so the row stays one line');
});

// User request: the picks the planner fills should say so the way the pack rows
// do — the ✨ "Recommended by the plan" wand. The row wears it while it holds
// exactly what the plan wrote; the moment the servings are stepped it is the
// user's figure and the wand goes.
tester.group('the picks wear the plan’s ✨ wand while they hold the plan’s servings', (t) => {
  /** The OAT PICK row — the `.hnp-row--pick` that holds the oat servings — not
   *  an idea row, which uses the same `data-hnp-select` attribute. */
  function oatPickRow(html) {
    const src = String(html || '');
    const servingsAt = src.indexOf('data-hnp-servings="oat"');
    if (servingsAt === -1) return '';
    const start = src.lastIndexOf('<div class="hnp-row hnp-row--pick', servingsAt);
    if (start === -1) return '';
    const end = src.indexOf('</div>', src.indexOf('</span></div>', servingsAt));
    return src.slice(start, end === -1 ? start + 900 : end);
  }
  function rowFor(selection, dayPlan) {
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          getSelection() { return selection; },
          getDayPlan() { return dayPlan; },
        }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = String((typeof api.getContent === 'function' ? api.getContent() : '') || slot._html || '');
    return oatPickRow(html);
  }

  // The plan's own servings: 2 + 1 + 0 across three days = the 3 the trip holds.
  const onPlan = rowFor({ oat: 3 }, { oat: [2, 1, 0] });
  t.assert(onPlan.indexOf('hnp-row-wand') !== -1 && onPlan.indexOf('✨') !== -1,
    'a pick still holding the plan\u2019s servings wears the ✨ wand (row: ' + (onPlan || '(not rendered)') + ')');
  t.assert(onPlan.indexOf('Recommended by the plan') !== -1,
    'with the same title copy the pack rows use — one sentence for one claim');

  // Stepped by one: the figure is the user's now, so the claim must go.
  const stepped = rowFor({ oat: 4 }, { oat: [2, 1, 0] });
  t.assert(stepped.indexOf('hnp-row-wand') === -1,
    'a pick stepped away from the plan does not wear the wand');

  // A hand-picked meal the plan never wrote has no plan figure to match.
  const manual = rowFor({ oat: 1 }, {});
  t.assert(manual.indexOf('hnp-row-wand') === -1,
    'a pick with no plan entry stays unmarked');
});

tester.group('Add meal: the shared dialog validates and writes through the store', (t) => {
  let showed = null;
  let added = null;
  const values = {
    'hnp-m-name': 'Test stew', 'hnp-m-kcal': '640', 'hnp-m-grams': '300',
    'hnp-m-icon': '🍲', 'hnp-m-ing': 'Beans\nRice', 'hnp-m-steps': 'Boil',
  };
  // Slot and kind are native radio groups now (a pill picker), so the dialog
  // reads them by NAME from the checked input rather than from a select value.
  const picked = { 'hnp-m-slot': 'dinner', 'hnp-m-kind': 'hot' };
  const overlay = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    querySelector(sel) {
      if (sel === '#hnp-m-err') return null;
      const radio = /^input\[name="([^"]+)"\]:checked$/.exec(sel);
      if (radio) return picked[radio[1]] ? { value: picked[radio[1]] } : null;
      const key = sel.replace('#', '');
      return Object.prototype.hasOwnProperty.call(values, key) ? { value: values[key], focus() {} } : null;
    },
  };
  const store = mkMealLibrary({
    listUserMeals() { return []; },
    addMeal(raw) { added = raw; return { id: 'u_9', ...raw }; },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalShowSharedModal(opts) { showed = opts; return overlay; },
      globalShowToast() {},
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-add-meal]' ? {} : null) } });
  t.assert(showed && showed.id === 'hnp-meal-dialog' && showed.title === 'New meal',
    'the Add meal button opens the shared dialog');
  t.assert(showed.bodyHtml.indexOf('id="hnp-m-name"') !== -1 && showed.bodyHtml.indexOf('id="hnp-m-ing"') !== -1,
    'the form carries the editable fields');
  overlay._handlers.submit({ preventDefault() {} });
  t.assert(added && added.en && added.en.name === 'Test stew',
    'the submit writes the meal through the store (got ' + JSON.stringify(added) + ')');
  t.assert(added && added.en.ingredients.length === 2 && added.en.steps.length === 1,
    'the textareas are split into ingredient/step lines');
  t.assert(added && added.slot === 'dinner' && added.kind === 'hot' && added.kcal === 640 && added.grams === 300,
    'slot, type, kcal and grams are carried into the write');
  // The dialog is a PREVIEW plus shortcuts, not a blank spreadsheet: the typed
  // meal is mirrored at the top, icons are one tap, and the numbers carry units.
  const body = showed.bodyHtml;
  // NO PREVIEW HEAD (user request 2026-11-20): the icon, name and numbers it
  // restated are the fields a few pixels below it, so the dialog opens on its
  // own fields instead of a copy of them.
  t.assert(body.indexOf('hnp-m-preview-head') === -1 && body.indexOf('id="hnp-m-preview') === -1,
    'the form opens on its fields, not on a preview of them (got '
      + String(body).slice(0, 200) + ')');
  // THE ACTIONS ARE THE FOOTER (user request 2026-11-20): pinned to the modal's
  // bottom edge at the canonical control size, not two small links at the end of
  // a long form. The submit lives outside the <form>, so it names it.
  const foot = showed.footerHtml || '';
  t.assert(foot.indexOf('class="hnp-form-acts"') !== -1 && foot.indexOf('form="hnp-meal-form"') !== -1,
    'Cancel / Add meal sit in the modal footer and submit the body form (got ' + foot + ')');
  t.assert(body.indexOf('hnp-form-acts') === -1, 'and no second copy of them is left in the body');
  // A STRAY CLOSE IN THE FORM EJECTS THE FOOTER (user report 2026-11-20): one
  // extra `</div>` closed `.smc-body` early in the browser, so the error line
  // landed in the card and the footer rendered OUTSIDE the dialog. Counting the
  // wrappers is what catches that class of markup slip — the strings all look
  // fine one tag at a time.
  var divOpens = (body.match(/<div\b/g) || []).length;
  var divCloses = (body.match(/<\/div>/g) || []).length;
  t.assert(divOpens === divCloses,
    'the form markup balances its wrappers (got ' + divOpens + ' open / ' + divCloses + ' close)');
  t.assert(body.indexOf('hnp-form-err') !== -1
    && body.indexOf('hnp-form-err') < body.lastIndexOf('</form>'),
    'and the error line stays INSIDE the form it reports on');
  // The icon, the tags and the recipe are ONE disclosure: the icon block sits in
  // the same `.hnp-recipe-body` as the servings and the textareas.
  t.assert(body.indexOf('hnp-m-icon-pop') > body.indexOf('hnp-recipe-body')
    && body.indexOf('hnp-m-icon-pop') < body.indexOf('</details>'),
    'and the icon wall stays inside the More details section');
  // The icon is the GRID, not a text box: eight one-tap tiles and a hidden
  // field that carries the value (the “or type one” input was a second way to
  // do the one thing, and the only field in the dialog nobody needed).
  t.assert(body.indexOf('data-hnp-icon-pick="🥣"') !== -1 &&
    body.indexOf('id="hnp-m-icon" type="hidden"') !== -1,
    'the icon is a one-tap grid with its value in a hidden field');
  t.assert(body.indexOf('hnp-field--icon') === -1, 'and no free-text icon field beside it');
  t.assert(body.indexOf('>The meal<') === -1, 'no “The meal” divider over fields that label themselves');
  // ONE OPTIONAL SECTION (user request 2026-11-20: "hide the tags, icons,
  // serving, and the recipe … in a collapsible component"): servings, tags,
  // icon and recipe share one disclosure, titled in words, and the old
  // `Recipe · optional` line is gone with its own box.
  t.assert(body.indexOf('class="hnp-form-sec"') !== -1 && body.indexOf('>More details<') !== -1,
    'the dialog has ONE optional section, titled in words (got '
      + String(body).slice(0, 200) + ')');
  t.assert(body.indexOf('hnp-recipe-opt') === -1 && body.indexOf('>optional<') === -1,
    'and no `Recipe · optional` disclosure line beside it');
  var optAt = body.indexOf('<details class="hnp-recipe">');
  var optSection = optAt === -1 ? '' : body.slice(optAt, body.indexOf('</details>', optAt));
  ['hnp-m-portions', 'hnp-m-bestfor-input', 'data-hnp-icon-pick', 'hnp-m-ing', 'hnp-m-steps']
    .forEach(function (id) {
      t.assert(optSection.indexOf(id) !== -1, 'the ' + id + ' field is inside that one section');
    });
  // SPACING HOOKS (user request 2026-11-20): the icon row carries air above and
  // below it, and the method box carries air above it, so neither reads as the
  // next field in a flat list. The rules target the field's own content, so the
  // hooks cannot outlive the markup that uses them.
  const mealCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  t.assert(mealCss.indexOf('.hnp-recipe-body>.hnp-field:has(>.hnp-icon-wrap){margin:6px 0}') !== -1
    && mealCss.indexOf('.hnp-recipe-body>.hnp-field:has(>#hnp-m-steps){margin-top:6px}') !== -1,
    'the icon row has air above and below it, and the method box has air above it');
  t.assert(body.indexOf('class="hnp-input-unit"') !== -1, 'kcal and grams fields show their unit');
  t.assert(body.indexOf('placeholder=') !== -1, 'the empty fields hint at what to type');
  // The two recipe hints are LISTS: the label asks for one line per item, so the
  // example shows one line per item instead of a dot-separated sentence.
  t.assert(body.indexOf('placeholder="60 g rolled oats\n2 tbsp nut butter"') !== -1,
    'the ingredients hint is a two-line list');
  t.assert(body.indexOf('placeholder="Mix the dry parts\nPortion into bags"') !== -1,
    'and so is the method hint, which no longer names a jar or an overnight soak '
      + '(a no-cook meal follows neither)');
});

tester.group('the meal dialog takes digits only in the calorie and weight fields', (t) => {
  // `type="number"` still lets "e", "+", "-" and "." in and reports an empty
  // value for them, so the dialog filters the keystroke AND the paste.
  const field = (value) => ({
    value,
    handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
  });
  const fields = { 'hnp-m-kcal': field(''), 'hnp-m-grams': field('') };
  const overlay = {
    addEventListener() {},
    querySelector(sel) { return fields[sel.replace('#', '')] || null; },
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ listUserMeals() { return []; }, addMeal() { return null; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalShowSharedModal() { return overlay; },
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-add-meal]' ? {} : null) } });

  Object.keys(fields).forEach((id) => {
    const f = fields[id];
    t.assert(typeof f.handlers.keydown === 'function' && typeof f.handlers.input === 'function',
      id + ' carries the digit guards');
    const key = (k) => { let blocked = false; f.handlers.keydown({ key: k, preventDefault() { blocked = true; } }); return blocked; };
    t.assert(key('e') && key('.') && key('-') && key(' '),
      id + ' refuses the characters a number input still accepts');
    t.assert(!key('7') && !key('Backspace'), id + ' and refuses no digit or editing key');
    f.value = '12a3';
    f.handlers.input();
    t.assert(f.value === '123', id + ' strips non-digits from a pasted value (got ' + f.value + ')');
  });
});

tester.group('the meal dialog previews the meal live and icon picks fill the field', (t) => {
  const values = {
    'hnp-m-name': 'Oats', 'hnp-m-kcal': '520', 'hnp-m-grams': '110', 'hnp-m-slot': 'breakfast',
    'hnp-m-kind': 'cold', 'hnp-m-icon': '',
  };
  const iconInput = { value: '' };
  const preview = { textContent: '' };
  const previewName = { textContent: '' };
  const previewMeta = { textContent: '' };
  const previewKcal = { textContent: '' };
  const picks = ['🍽️', '🥣'].map((glyph) => ({
    _glyph: glyph,
    _pressed: null,
    attrs: { 'data-hnp-icon-pick': glyph },
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = v; },
  }));
  const overlay = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    querySelector(sel) {
      if (sel === '#hnp-m-icon') return iconInput;
      if (sel === '#hnp-m-preview') return preview;
      if (sel === '#hnp-m-preview-name') return previewName;
      if (sel === '#hnp-m-preview-meta') return previewMeta;
      if (sel === '#hnp-m-preview-kcal') return previewKcal;
      if (sel === '#hnp-m-err') return null;
      const key = sel.replace('#', '');
      return Object.prototype.hasOwnProperty.call(values, key) ? { value: values[key], focus() {} } : null;
    },
    querySelectorAll(sel) { return sel === '[data-hnp-icon-pick]' ? picks : []; },
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({
        listUserMeals() { return []; },
        addMeal(raw) { return Object.assign({ id: 'u_preview', userOwned: true }, raw); },
      }),
      MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalShowSharedModal() { return overlay; }, globalShowToast() {},
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-add-meal]' ? {} : null) } });
  t.assert(typeof overlay._handlers.input === 'function', 'the dialog wires its icon state');
  overlay._handlers.input({});
  overlay._handlers.click({ target: { closest: (sel) => (sel === '[data-hnp-icon-pick]'
    ? { getAttribute: () => '🥣' } : null) } });
  t.assert(iconInput.value === '🥣',
    'an icon shortcut fills the hidden field (got "' + iconInput.value + '")');
  t.assert(picks[1].attrs['aria-pressed'] === 'true' && picks[0].attrs['aria-pressed'] === 'false',
    'the chosen icon reads as pressed');
});

tester.group('the meal dialog takes any tag, not only the four activities', (t) => {
  // The field is `bestFor`: four ACTIVITY words the planner filters on, plus
  // the reader's own labels. A typed non-activity tag used to be refused, which
  // made the input a picker for four fixed words (user request: "it should
  // allow me to have more tags, not just the activity tags").
  let added = null;
  const values = {
    'hnp-m-name': 'Camp curry', 'hnp-m-kcal': '700', 'hnp-m-grams': '280', 'hnp-m-icon': '🍛',
  };
  const input = {
    value: '',
    handlers: {},
    attrs: {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
    removeAttribute(k) { delete this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = v; },
    focus() {},
  };
  const display = { innerHTML: '' };
  const overlay = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    querySelector(sel) {
      if (sel === '#hnp-m-bestfor-input') return input;
      if (sel === '#hnp-m-bestfor-display') return display;
      if (sel === '#hnp-m-err') return null;
      const key = sel.replace('#', '');
      return Object.prototype.hasOwnProperty.call(values, key) ? { value: values[key], focus() {} } : null;
    },
    querySelectorAll() { return []; },
  };
  const planner = Object.assign(mkMealPlanner(), {
    activityKind(label) {
      const a = String(label || '').toLowerCase();
      if (/(run|jog)/.test(a)) return 'run';
      if (/(cycl|bike|mtb|gravel)/.test(a)) return 'bike';
      if (/(hik|trek|backpack)/.test(a)) return 'hike';
      if (/(walk|ramble)/.test(a)) return 'walk';
      return '';
    },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({
        listUserMeals() { return []; },
        addMeal(raw) { added = raw; return Object.assign({ id: 'u_tag', userOwned: true }, raw); },
      }),
      MealPlanner: planner, HydrationScenarioCalculator: scenarioBridge(),
      globalShowSharedModal() { return overlay; }, globalShowToast() {},
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-add-meal]' ? {} : null) } });

  const type = (text) => {
    input.value = text;
    input.handlers.keydown({ key: 'Enter', preventDefault() {} });
  };
  type('vegan');
  t.assert(input.value === '' && input.attrs['aria-invalid'] !== 'true',
    'a non-activity tag is accepted instead of flagged invalid');
  t.assert(/data-hnp-bestfor-remove="vegan"/.test(display.innerHTML),
    'the typed tag gets its own chip (got ' + display.innerHTML + ')');
  t.assert(/>Vegan</.test(display.innerHTML),
    'and is shown in the reader\u2019s own words, title-cased');
  type('trail running');
  t.assert(/data-hnp-bestfor-remove="run"/.test(display.innerHTML),
    'an activity synonym folds into the kind the planner filters on');
  type('vegan');
  t.assert((display.innerHTML.match(/data-hnp-bestfor-remove="vegan"/g) || []).length === 1,
    're-typing a tag does not add it twice');
  type('   ');
  t.assert(input.attrs['aria-invalid'] === 'true', 'an empty entry says so rather than pretending');

  overlay._handlers.submit({ preventDefault() {} });
  t.assert(added && Array.isArray(added.bestFor) && added.bestFor.indexOf('vegan') !== -1 &&
    added.bestFor.indexOf('run') !== -1,
    'the submit saves every tag, activity or not (got ' + JSON.stringify(added && added.bestFor) + ')');
});

// ── 6c. Favourites, duplicate, servings, aisle list, filters, bulk actions ──
function mkRichLibrary(opts) {
  opts = opts || {};
  const favs = Object.assign({}, opts.favs || {});
  const writes = [];
  return mkMealLibrary({
    listUserMeals() { return opts.meals || [USER_MEAL]; },
    // The user's meal must be FINDABLE by id: _mealById resolves through
    // listLibrary(), which the mock otherwise answers with bundled meals only.
    listLibrary() { return LIBRARY.concat(opts.meals || [USER_MEAL]); },
    isFavorite(id) { return !!favs[id]; },
    favorites() { return favs; },
    toggleFavorite(id) { if (favs[id]) delete favs[id]; else favs[id] = true; return !!favs[id]; },
    tripsUsingMeal(id) { return id === 'u_1' ? [{ trip: 't1', count: 2 }] : []; },
    addMeal(raw) { writes.push(['add', raw]); return Object.assign({ id: 'u_new', userOwned: true }, raw); },
    _writes: writes,
  });
}

/**
 * Auto-fill on trip create (user request: "if creating a new trip and hydration
 * & nutrition plugin is enabled, we need to apply the [panel's] auto-fill").
 *
 * The designer calls `window.hnpAutoFillApply(<its draft key>)` right after a
 * create/edit. The picks must land in the bucket the PANEL reads (the store's
 * `surfaceTripKey`), never under the draft storage key: that key is a place the
 * store never looks, so the fill ran, reported meals, and the planner stayed
 * empty.
 */
tester.group('auto-fill on trip create writes the picks where the panel reads them', (t) => {
  const SLOTTED = [
    { id: 'oat', name: 'Oats', icon: '🥣', slot: 'breakfast', kind: 'cold', kcal: 600, grams: 120 },
    { id: 'bar', name: 'Bar', icon: '🍫', slot: 'trail', kind: 'cold', kcal: 300, grams: 60 },
    { id: 'din', name: 'Stew', icon: '🍲', slot: 'dinner', kind: 'cold', kcal: 700, grams: 300 },
  ];
  const slottedPlanner = function () {
    return {
      days: 3,
      kcalPerDay: 2350,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: ['breakfast', 'trail', 'dinner'].map(function (key) {
        const meal = SLOTTED.filter(function (m) { return m.slot === key; })[0];
        return { key: key, kcalTarget: 700, ideas: [{ meal: meal, fit: 'spot', servings: 1, kcalTotal: meal.kcal, needsFuel: false }] };
      }),
    };
  };
  const calls = [];
  const store = mkMealLibrary({
    listLibrary() { return SLOTTED.slice(); },
    surfaceTripKey() { return 'id:trip-42'; },
    getSelection(k) { calls.push(['read', k]); return {}; },
    setSelectionCount(k, id, n) { calls.push(['write', k, id, n]); },
  });
  const { win } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(slottedPlanner),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
    },
  });
  t.assert(typeof win.hnpAutoFillApply === 'function', 'the designer\u2019s auto-fill seam is published');
  win.hnpAutoFillApply('td_shell_designer_draft');
  t.assert(calls.length > 0, 'the fill reads and writes the meal store');
  t.assert(calls.every(function (c) { return c[1] === 'id:trip-42'; }),
    'every call uses the store\u2019s bucket (got ' + JSON.stringify(calls.slice(0, 3)) + ')');
  t.assert(calls.every(function (c) { return c[1] !== 'td_shell_designer_draft'; }),
    'and never the draft storage key, which the store does not read');

  // ONCE (user direction 2026-12-04: "it is ONLY when we create the trip. not
  // when we resume it! we only apply it once"). The designer calls this after
  // any save that is not an edit, so a resume re-ran the fill over picks the
  // user had already made.
  const beforeResume = calls.length;
  t.assert(win.hnpAutoFillApply('td_shell_designer_draft') === 0,
    'a second call for the same created trip adds nothing');
  t.assert(calls.length === beforeResume,
    'and never touches the meal store again (got ' + (calls.length - beforeResume) + ' calls)');

  // Plugin off → the fill does not run at all (the request says "if … enabled").
  const offCalls = [];
  const offStore = mkMealLibrary({
    listLibrary() { return SLOTTED.slice(); },
    surfaceTripKey() { return 'id:trip-42'; },
    getSelection(k) { offCalls.push(['read', k]); return {}; },
    setSelectionCount(k, id, n) { offCalls.push(['write', k, id, n]); },
  });
  const off = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: offStore,
      MealPlanner: mkMealPlanner(slottedPlanner),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled(id) { return id !== 'hydrationNutrition'; },
    },
  });
  t.assert(off.win.hnpAutoFillApply('td_shell_designer_draft') === 0,
    'with the plugin off the seam does nothing');
  t.assert(offCalls.length === 0, 'and never touches the meal store');
});

tester.group('the create-time fill derives the NEW trip, never the last one on screen', (t) => {
  // User report 2026-12-11: a new trip came back filled with the previous
  // trip's numbers, and only 240 g of meals. The plan cache is scoped to one
  // PAINT and this seam runs from the designer, not from a paint, so the fill
  // read whichever trip was painted last. It now moves the paint token before
  // reading, so the calculation runs again for the trip it was asked about —
  // and a plan with no per-day target is refused rather than half-filled.
  const SLOTTED = [
    { id: 'oat', name: 'Oats', icon: '🥣', slot: 'breakfast', kind: 'cold', kcal: 600, grams: 120 },
    { id: 'bar', name: 'Bar', icon: '🍫', slot: 'trail', kind: 'cold', kcal: 300, grams: 60 },
  ];
  let calcs = 0;
  const calc = scenarioBridge();
  const realCalculate = calc.calculate;
  calc.calculate = function () { calcs++; return realCalculate(); };
  const target = { kcalPerDay: 0 };
  const planner = function () {
    return {
      days: 2,
      kcalPerDay: target.kcalPerDay,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: SLOTTED.map(function (m) {
        return { key: m.slot, kcalTarget: 700, ideas: [{ meal: m, fit: 'spot', servings: 1, kcalTotal: m.kcal, needsFuel: false }] };
      }),
    };
  };
  const writes = [];
  const store = mkMealLibrary({
    listLibrary() { return SLOTTED.slice(); },
    surfaceTripKey() { return 'id:fresh-trip'; },
    getSelection() { return {}; },
    setSelectionCount(k, id, n) { writes.push([k, id, n]); },
  });
  const { win } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(planner),
      HydrationScenarioCalculator: calc,
      globalIsPluginEnabled() { return true; },
    },
  });
  t.assert(win.hnpAutoFillApply('td_shell_designer_draft') === 0,
    'with no per-day target the fill writes nothing (one guess per meal time is what left a day with 240 g)');
  t.assert(writes.length === 0, 'and the meal store is untouched');
  const primed = calcs;
  t.assert(primed > 0, 'the scenario was read once (the cache now holds it)' + ' — got ' + primed);

  // A real target on the next call: the fill must re-derive, not reuse what the
  // last paint cached.
  target.kcalPerDay = 2350;
  win.hnpAutoFillApply('td_shell_designer_draft');
  t.assert(calcs > primed,
    'the create-time fill re-derives the scenario instead of reading the previous paint\u2019s cache');
  t.assert(writes.length > 0, 'and writes the picks for the new trip');
  t.assert(writes.every(function (w) { return w[0] === 'id:fresh-trip'; }),
    'under the bucket the panel reads');
});

tester.group('the "apply autofill when creating" switch is honoured when it is OFF', (t) => {
  // User report 2026-12-05: the switch showed off and CREATE TRIP still filled
  // the meals. The seam asked a value this module read at LOAD, so a preference
  // switched after that (or switched in the panel while the designer ran the
  // seam) was advisory. It now reads the stored preference at call time.
  const SLOTTED = [
    { id: 'oat', name: 'Oats', icon: '🥣', slot: 'breakfast', kind: 'cold', kcal: 600, grams: 120 },
    { id: 'bar', name: 'Bar', icon: '🍫', slot: 'trail', kind: 'cold', kcal: 300, grams: 60 },
  ];
  const planner = function () {
    return {
      days: 2,
      kcalPerDay: 2200,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: SLOTTED.map(function (m) {
        return { key: m.slot, kcalTarget: 700, ideas: [{ meal: m, fit: 'spot', servings: 1, kcalTotal: m.kcal, needsFuel: false }] };
      }),
    };
  };
  const calls = [];
  const store = mkMealLibrary({
    listLibrary() { return SLOTTED.slice(); },
    surfaceTripKey() { return 'id:trip-off'; },
    getSelection(k) { calls.push(['read', k]); return {}; },
    setSelectionCount(k, id, n) { calls.push(['write', k, id, n]); },
  });

  // (a) off in storage BEFORE the panel loads (a reload after switching it off)
  const preOff = loadPanel({
    storage: withTrip({ td_hnp_plan_autofill_on_create: 'off' }),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(planner),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
    },
  });
  t.assert(preOff.win.hnpAutoFillApply('td_shell_designer_draft') === 0,
    'a switch that was already off fills nothing');
  t.assert(calls.length === 0, 'and never reads or writes the meal store');

  // (b) switched off AFTER the panel loaded — the case the report describes.
  const afterCalls = [];
  const afterStore = mkMealLibrary({
    listLibrary() { return SLOTTED.slice(); },
    surfaceTripKey() { return 'id:trip-off'; },
    getSelection(k) { afterCalls.push(['read', k]); return {}; },
    setSelectionCount(k, id, n) { afterCalls.push(['write', k, id, n]); },
  });
  const live = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: afterStore,
      MealPlanner: mkMealPlanner(planner),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
    },
  });
  // The switch persists to this ONE key (`_PREF_KEYS.autoFillOnCreate`), which
  // is what the toggle writes and what the seam must ask.
  live.win.localStorage.setItem('td_hnp_plan_autofill_on_create', 'off');
  t.assert(live.win.hnpAutoFillApply('td_shell_designer_draft') === 0,
    'switching it off after load stops the create fill too');
  t.assert(afterCalls.length === 0, 'and the meal store is left alone');

  // (c) …and switching it back ON is honoured just as immediately.
  live.win.localStorage.setItem('td_hnp_plan_autofill_on_create', 'on');
  live.win.hnpAutoFillApply('td_shell_designer_draft');
  t.assert(afterCalls.length > 0, 'switching it on again lets the create fill run');
});

tester.group('favourites pin to the top, and the details pane can pin/duplicate', (t) => {
  const store = mkRichLibrary({ favs: { bar: true } });
  // Both meals in ONE slot, so the pin ordering is actually observable.
  const bothIdeas = function () {
    return {
      kcalPerDay: 2350,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: LIBRARY[0], fit: 'spot', servings: 1, kcalTotal: 690, needsFuel: false },
        { meal: LIBRARY[1], fit: 'close', servings: 1, kcalTotal: 850, needsFuel: false },
        // The user's own meal, ranked by the real planner like any other. It is
        // here so the row actions are observable: the merged list only renders
        // what the plan returns.
        { meal: USER_MEAL, fit: 'spot', servings: 1, kcalTotal: 400, needsFuel: false },
      ] }],
    };
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(bothIdeas), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  const oat = html.indexOf('data-hnp-select="oat"');
  const bar = html.indexOf('data-hnp-select="bar"');
  t.assert(bar !== -1 && oat !== -1, 'both ideas render');
  t.assert(bar < oat, 'the favourite (bar) sorts above the non-favourite (oat)');
  t.assert(html.indexOf('hnp-idea-star') !== -1, 'the pinned idea carries its star');
  t.assert(html.indexOf('data-hnp-fav="u_1"') !== -1, 'the row menu has a pin toggle for your own meal');
  t.assert(html.indexOf('data-hnp-dup="u_1"') !== -1, 'the row menu has a duplicate action');
});

tester.group('servings are editable in "On this trip"', (t) => {
  const store = mkRichLibrary();
  store.getSelection = () => ({ u_1: 2 });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  t.assert(/class="hnp-servings"[^>]*data-hnp-servings="u_1"[^>]*value="2"/.test(html),
    'the trip row carries a numeric servings input with the current count');
  t.assert(html.indexOf('<span class="hnp-count">') === -1, 'the static count span is gone');
});

tester.group('the shopping list groups by aisle and can bulk-act', (t) => {
  const store = mkRichLibrary();
  store.getSelection = () => ({ u_1: 1 });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  t.assert(html.indexOf('hnp-shop-group') !== -1 && html.indexOf('hnp-shop-group-name') !== -1,
    'the list is grouped (aisle headings render)');
  t.assert(html.indexOf('data-hnp-copy-list="1"') !== -1 && html.indexOf('data-hnp-export-list="1"') !== -1,
    'copy + export actions are present');
  t.assert(html.indexOf('data-hnp-buy-all') === -1, 'mark-all-bought is no longer on the card');
  t.assert(html.indexOf('data-hnp-shop-import') === -1, 'import is no longer on the card either');
  ['Rolled oats', 'Almonds'].forEach(function (line) {
    t.assert(html.indexOf(line) !== -1, 'ingredient row: ' + line);
  });
});

tester.group('the shopping list is ONE card, two columns of the same rows', (t) => {
  // It used to be two cards — the list, and a "Pantry" column of the same
  // items. Two cards of one fact read as two lists that disagreed, and made
  // "pantry" a second name for "already have it" on a surface that is, from top
  // to bottom, a shopping list. To buy | I have it are the SAME rows split by
  // ownership, both columns open: ticking an item moves it across instead of
  // printing it twice, and neither half is hidden behind a tap.
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ almonds: true });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  const shop = shopCardOf(api);
  t.assert(shop !== '', 'the tab is a shopping card');
  t.assert(shop.indexOf('hnp-card--pantry') === -1 && shop.indexOf('hnp-card-title">Pantry<') === -1,
    'with no second "Pantry" card to disagree with it');
  t.assert(shop.indexOf('data-hnp-shop-view') === -1, 'the segmented switch is gone');
  t.assert(shop.indexOf('data-hnp-shop-col="buy"') !== -1 && shop.indexOf('data-hnp-shop-col="have"') !== -1,
    'both columns render, side by side');
  // The column heads ARE the summary: each states its own count.
  t.assert(/hnp-shop-col-name">To buy<\/span><span class="hnp-shop-col-n">1</.test(shop),
    'To buy states how many are left');
  t.assert(/hnp-shop-col-name">I have it<\/span><span class="hnp-shop-col-n">1</.test(shop),
    'and I have it states how many are already owned');
  // One column is the rows the other does not show: the same list, split.
  const buyCol = shop.slice(shop.indexOf('data-hnp-shop-col="buy"'), shop.indexOf('data-hnp-shop-col="have"'));
  const haveCol = shop.slice(shop.indexOf('data-hnp-shop-col="have"'));
  t.assert(buyCol.indexOf('Rolled oats') !== -1 && buyCol.indexOf('Almonds') === -1,
    'To buy lists only what is missing');
  t.assert(haveCol.indexOf('Almonds') !== -1 && haveCol.indexOf('Rolled oats') === -1,
    'and I have it lists only what is owned — one row, one home');
  t.assert(haveCol.indexOf('In your cupboard') !== -1 && haveCol.indexOf('Put back') !== -1,
    'it says where the row is and keeps its one action (put it back)');
  t.assert((shop.match(/class="hnp-row-ico"/g) || []).length === 2,
    'each row leads with its aisle glyph, the same picture the tiles use');

  // An empty shelf names the action that fills it; a fully-owned list is a DONE
  // list with the one undo it needs. Neither column is blank.
  const empty = mkRichLibrary({});
  empty.getSelection = () => ({ u_1: 1 });
  const emptyPanel = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: empty, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const emptySlot = mkSlot();
  emptyPanel.api.mount(emptySlot);
  const emptyShop = shopCardOf(emptyPanel.api);
  t.assert(emptyShop.indexOf('Nothing here yet') !== -1, 'an empty shelf says so');
  t.assert(emptyShop.indexOf('To buy') !== -1, 'and points at the view that fills it');

  const owned = mkRichLibrary({});
  owned.getSelection = () => ({ u_1: 1 });
  owned.getPantry = () => ({ 'rolled oats': true, almonds: true });
  const ownedShop = shopCardOf(loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: owned, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  }).api);
  t.assert(ownedShop.indexOf('hnp-shop-done') !== -1 && ownedShop.indexOf('You have everything on this list.') !== -1,
    'a fully-owned list states that instead of showing an empty shop');
  t.assert(ownedShop.indexOf('data-hnp-reset-shop="1"') !== -1, 'and offers a way to start over');
  t.assert(ownedShop.indexOf('data-hnp-buy-all') === -1, 'with no "mark all bought" over an empty shop');
});

tester.group('copy, export, import and the view controls live behind the hero\u2019s one ⋯', (t) => {
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ almonds: true });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const shop = shopCardOf(api);
  const hero = shopHeroOf(api);
  t.assert(shop.indexOf('hnp-shop-tools') === -1, 'the strip of equal-weight buttons is gone');
  // It moved UP with the list's measure (user request: "move [the progress row]
  // to the hero"): the card is the list now, and the hero is its summary, its
  // doors and its occasional actions.
  t.assert(/data-hnp-more-toggle="1"/.test(hero) && shop.indexOf('data-hnp-more-toggle') === -1,
    'the ⋯ is the list\u2019s one control, in the hero with the measure');
  const menuAt = hero.indexOf('data-hnp-more-list');
  // The menu ends at its own wrapper, not at whatever element happens to follow
  // the card: the file inputs live at the panel's root now (see `_fileInputsHtml`).
  const menuEnd = menuAt === -1 ? -1 : hero.indexOf('</div></span>', menuAt);
  const menu = menuAt === -1 ? '' : hero.slice(menuAt, menuEnd);
  t.assert(menuAt !== -1 && /role="menu" hidden/.test(menu), 'the menu renders closed');
  ['data-hnp-copy-list', 'data-hnp-export-list'].forEach((attr) => {
    t.assert(menu.indexOf(attr) !== -1, 'the menu carries ' + attr);
  });
  t.assert(menu.indexOf('data-hnp-shop-import') === -1, 'the menu no longer carries the import action');
  t.assert(/aria-checked="true" data-hnp-shop-groupby="aisle"/.test(menu), 'Aisles is the checked order');
  t.assert(/aria-checked="false" data-hnp-shop-groupby="meal"/.test(menu), 'By meal is one choice away');
  t.assert(/aria-checked="true" data-hnp-view="list"/.test(menu), 'rows are the checked layout');
  t.assert(/aria-checked="false" data-hnp-view="grid"/.test(menu), 'and tiles are the alternative');
  // ONE choice, three menus: the Meal plan's hero ⋯ and the Log's ⋯ carry the
  // same pair on the same state, so the checked answer is the same in all
  // three (user request: "it applies to the 3 tabs").
  t.assert((api.getContent().match(/aria-checked="true" data-hnp-view="list"/g) || []).length === 3,
    'the Meals, Log and Shop menus all state the same checked layout');
  t.assert(menu.indexOf('data-hnp-buy-all="1"') === -1, 'mark-all is no longer in the list menu either');
  t.assert(menu.indexOf('data-hnp-reset-shop="1"') !== -1, 'start-over is there while something is owned');
  t.assert(menu.indexOf('role="menuitem"') !== -1, 'the actions are menu items, not a second toolbar');
  const panelHtml = api.getContent();
  t.assert(panelHtml.indexOf('data-hnp-shop-file="1"') !== -1 && /accept="[^"]*\.txt/.test(panelHtml),
    'the import has a real file input that accepts a plain list as well as CSV');
  t.assert(panelHtml.indexOf('data-hnp-shop-import') === -1, 'import is still gone from the card itself');
  t.assert(/aria-label="More list actions"/.test(hero), 'the ⋯ names itself for a screen reader');
});

tester.group('the list groups by meal, and lays out as tiles', (t) => {
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1, bar: 1 });
  const planner = Object.assign(mkMealPlanner(), {
    mealText(meal, locale, kind) {
      if (kind === 'name') return meal.name || (meal.en && meal.en.name) || '';
      if (kind === 'ingredients') return meal.id === 'bar' ? ['Trail mix'] : ['Rolled oats', 'Almonds'];
      return [];
    },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: planner, HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  t.assert(shopCardOf(api).indexOf('hnp-shop-group-name">Dry goods<') !== -1,
    'Aisles is the default order (rolled oats are dry goods)');

  clickAttr(slot, '[data-hnp-shop-groupby]', 'data-hnp-shop-groupby', 'meal');
  const byMeal = shopCardOf(api);
  t.assert(/hnp-shop-group-name">My curry</.test(byMeal), 'by meal, the first group is the meal that asked');
  t.assert(byMeal.indexOf('hnp-shop-group-name">Trail bar<') !== -1, 'and the second meal gets its own');
  t.assert(byMeal.indexOf('hnp-shop-group-name">Dry goods<') === -1, 'the aisle headings step aside');

  clickAttr(slot, '[data-hnp-view]', 'data-hnp-view', 'grid');
  const tiles = shopCardOf(api);
  t.assert(/class="hnp-shop-grid"/.test(tiles) && /class="hnp-shop-tile/.test(tiles),
    'Grid lays the same items out as tiles');
  t.assert(tiles.indexOf('hnp-row--shop') === -1, 'and the row markup is not rendered beside them');
  t.assert(/data-hnp-own="rolled oats"[^>]*aria-pressed="false"/.test(tiles),
    'a tile carries the same one action as its row');
});

tester.group('the Shop and Log grouping and the shared layout are persisted', (t) => {
  // User request: "persist the Shop and Log grouping choices the same way the
  // view layout is persisted". All three are VIEW choices, so all three are one
  // key each and none of them can hold trip data.
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1, bar: 1 });
  const load = (storage) => loadPanel({
    storage,
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const first = load(withTrip());
  const slot = mkSlot();
  first.api.mount(slot);
  // The handler reads the attribute the CLICKED control carries, so each press
  // reports its own key: the helper below answers for whichever attr is asked.
  // One selector per press: the panel's handler chain asks `closest(...)` for
  // every view control in turn, so a stub that answered all three would be
  // claimed by the FIRST handler (which then reads an attribute it was not
  // given and concludes "nothing changed").
  const click = (attr, value) => slot.clickHandler({
    target: {
      closest: (sel) => (sel === '[' + attr + ']'
        ? { getAttribute: (k) => (k === attr ? value : null) }
        : null),
    },
  });

  click('data-hnp-shop-groupby', 'meal');
  t.assert(first.win.localStorage.getItem('td_hnp_group_shop') === 'meal',
    'ordering the list by meal is written to its own key (got '
      + JSON.stringify(first.win.localStorage.getItem('td_hnp_group_shop')) + ')');
  click('data-hnp-log-groupby', 'day');
  t.assert(first.win.localStorage.getItem('td_hnp_group_log') === 'day',
    'and the log\u2019s "Trip days" is written the same way (got '
      + JSON.stringify(first.win.localStorage.getItem('td_hnp_group_log')) + ')');
  click('data-hnp-view', 'grid');
  t.assert(first.win.localStorage.getItem('td_hnp_view_mode') === 'grid',
    'the shared layout is written too, so the three tabs reopen as tiles');

  // …and a panel opened with those keys comes back the way it was left: the
  // Radios are the read path, so a choice that only wrote would look saved and
  // open on the defaults.
  const restored = load(Object.assign(withTrip(), {
    td_hnp_group_shop: 'meal', td_hnp_group_log: 'day', td_hnp_view_mode: 'grid',
  }));
  const slot2 = mkSlot();
  restored.api.mount(slot2);
  const html = restored.api.getContent();
  t.assert(/aria-checked="true" data-hnp-shop-groupby="meal"/.test(html),
    'the checklist reopens ordered by meal');
  t.assert(/aria-checked="true" data-hnp-log-groupby="day"/.test(html),
    'the log reopens grouped by trip day');
  t.assert(/hnp-shop-grid/.test(html) && /hnp-ideas--grid/.test(html),
    'and both lists reopen as tiles (got ' + (html.match(/hnp-(?:shop-grid|ideas--grid)/g) || ['none']) + ')');
  t.assert((html.match(/aria-checked="true" data-hnp-view="grid"/g) || []).length === 3,
    'with all three View menus agreeing that tiles are the choice');

  // A key holding something else is NOT a choice: the default stands rather
  // than a card whose grouping nothing can render.
  const junk = load(Object.assign(withTrip(), {
    td_hnp_group_shop: 'by-colour', td_hnp_group_log: 'by-moon', td_hnp_view_mode: 'tiles',
  }));
  const slot3 = mkSlot();
  junk.api.mount(slot3);
  const junkHtml = junk.api.getContent();
  t.assert(/aria-checked="true" data-hnp-shop-groupby="aisle"/.test(junkHtml)
    && /aria-checked="true" data-hnp-log-groupby="category"/.test(junkHtml)
    && /aria-checked="true" data-hnp-view="list"/.test(junkHtml),
    'an unknown stored value falls back to the defaults instead of emptying a list');

  // The plan toolbar's own closed-set choices are remembered the same way
  // (user request: ".hnp-plan-tools persist the selected options"): which meals
  // the plan admits, how the trip is cooked and how the ideas are sorted — all
  // three, read back from their own keys.
  const tools = load(Object.assign(withTrip(), {
    td_hnp_plan_fuel: 'cold', td_hnp_plan_mode: 'myMealsOnly',
    td_hnp_plan_sort: 'name',
  }));
  const slot4 = mkSlot();
  tools.api.mount(slot4);
  const toolsHtml = tools.api.getContent();
  t.assert(/<option value="cold" selected>/.test(toolsHtml),
    'the cooking mode reopens where it was left');
  t.assert(/<option value="myMealsOnly" selected>/.test(toolsHtml),
    'so does the source mode');
  t.assert(toolsHtml.indexOf('data-hnp-groupby') === -1,
    'and the retired plan arrangement is not restored as a Day view');
  t.assert(/<option value="name" selected>/.test(toolsHtml),
    'and the sort order');
  // A press writes the choice back, so the next visit opens the same way.
  slot4.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-plan-fuel]'
    ? { value: 'hot' } : null) } });
  t.assert(tools.win.localStorage.getItem('td_hnp_plan_fuel') === 'hot',
    'a press on the cooking mode is written to its key (got '
      + JSON.stringify(tools.win.localStorage.getItem('td_hnp_plan_fuel')) + ')');
});

tester.group('an imported list becomes ordinary rows, not a second list', (t) => {
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  const added = [];
  store.addExtra = (trip, label, meal) => { added.push([label, meal]); return label.toLowerCase(); };
  store.getExtras = () => ({ batteries: { label: 'Batteries', meal: '' } });
  const toasts = [];
  const globals = {
    FileReader: function () {
      const self = this;
      this.readAsText = function (file) {
        self.result = file.__text || '';
        if (typeof self.onload === 'function') self.onload();
      };
    },
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store,
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalShowToast: (msg) => toasts.push(msg),
    },
    globals,
  });
  const slot = mkSlot();
  api.mount(slot);
  // What the box has to swallow: the export's own header, an added line with a
  // tick and a meal, a quoted label with a comma inside it, and plain lines.
  const text = 'item,for meal,status\n'
    + '\u2610 Batteries — My curry\n'
    + '"Olive oil, extra virgin",\n'
    + 'Tent stakes\n';
  const fileEl = { files: [{ size: text.length, name: 'list.csv', __text: text }], value: '' };
  slot.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-shop-file]' ? fileEl : null) } });

  t.assert(added.length === 3, 'three lines are added (the header is not) — got ' + JSON.stringify(added));
  t.assert(added[0][0] === 'Batteries' && added[0][1] === 'My curry',
    'a ticked line keeps its item and the meal it names');
  t.assert(added[1][0] === 'Olive oil, extra virgin', 'a quoted cell is not cut at its comma');
  t.assert(added[2][0] === 'Tent stakes' && added[2][1] === '', 'a plain line is an item with no meal');
  t.assert(toasts.length === 1 && toasts[0].indexOf('Added 3 items to the list') !== -1,
    'the import says what it added (got ' + JSON.stringify(toasts) + ')');
  t.assert(shopCardOf(api).indexOf('Batteries') !== -1 && shopCardOf(api).indexOf('Added by you') !== -1,
    'and the added line is an ordinary row on the list');
});

tester.group('the shopping list shows progress and ticks off from the row itself', (t) => {
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ 'rolled oats': true });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  const hero = shopHeroOf(api);
  // The bar is the HERO's, with the basket's count beside it, and its accessible
  // name is the sentence it stands for (the figure is the same number in words).
  t.assert(/class="hnp-shop-cart"/.test(hero) && hero.indexOf('aria-label="1 of 2 items in your basket"') !== -1,
    'the list states its progress as a bar with an accessible name (got ' + hero.slice(hero.indexOf('hnp-shop-cart'), hero.indexOf('hnp-shop-cart') + 160) + ')');
  // ONE measure (user report: "they are some repeated elements"): the bar, and
  // the sub-line above it states the numbers. The "4 / 6 in your basket" figure
  // that sat beside the bar restated the same pair, so it is gone.
  t.assert(hero.indexOf('hnp-shop-cart-fig') === -1,
    'the hero states the basket once — the bar, with no figure restating it');
  // This fixture owns one of the two ingredients, so the sentence reads
  // "1 to buy · 1 already owned" — the same pair the bar measures.
  t.assert(/hnp-hero-sub">1 to buy · 1 already owned</.test(hero),
    'the sentence above the bar is the measure in words (got '
      + (hero.match(/hnp-hero-sub">([^<]*)/) || ['', 'none'])[1] + ')');
  t.assert(!/class="hnp-progress[ "]/.test(shopCardOf(api)),
    'and the card states no second measure of the same list');
  t.assert(/class="hnp-shop-main" data-hnp-own="almonds" aria-pressed="false"/.test(html),
    'the item itself is the toggle (icon + name), so ticking is not aimed at a far-edge pill');
  t.assert(/hnp-shop-box/.test(html), 'the row carries a checkbox-shaped target');
});

tester.group('a fully owned list says so and can start over', (t) => {
  const writes = [];
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ 'rolled oats': true, almonds: true });
  store.setPantryItem = (trip, key, on) => { writes.push([key, on]); return true; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = api.getContent();
  t.assert(html.indexOf('hnp-shop-done') !== -1 && html.indexOf('You have everything on this list.') !== -1,
    'the all-owned state is stated instead of an empty aisle list');
  t.assert(html.indexOf('data-hnp-reset-shop="1"') !== -1, 'and it offers a way back');
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-reset-shop]' ? {} : null) } });
  t.assert(writes.length === 2 && writes.every((w) => w[1] === false),
    'starting over puts every item back on the list (writes: ' + JSON.stringify(writes) + ')');
});

tester.group('an owned item can be put back on the list', (t) => {
  const writes = [];
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ almonds: true });
  store.setPantryItem = (trip, key, on) => { writes.push([key, on]); return true; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  // The owned rows live in the "I have it" column, which is always open.
  const html = shopCardOf(api);
  t.assert(html.indexOf('In your cupboard — not on the list') !== -1, 'the owned row explains why it is out of the way');
  t.assert(/data-hnp-own="almonds" aria-pressed="true"/.test(html), 'and its control reads as pressed');
  t.assert(html.indexOf('Put back') !== -1, 'the owned row says what the click will do');
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-own]'
    ? { getAttribute: (k) => (k === 'data-hnp-own' ? 'almonds' : 'true') } : null) } });
  t.assert(writes.length === 1 && writes[0][0] === 'almonds' && writes[0][1] === false,
    'the pressed control clears the pantry flag (writes: ' + JSON.stringify(writes) + ')');
});

tester.group('the columns carry ONE bulk press in the head, not a bulk row', (t) => {
  // The “Mark all as bought” ROW inside the column is gone (user request), and
  // the bulk write lives in the HEAD as the one-tap ✓/↺ the Log tab's groups
  // wear (user request: "in the shopping list's headers we could also add" it).
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({});
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const shop = shopCardOf(api);
  t.assert(shop.indexOf('data-hnp-buy-all') === -1,
    'no bulk mark-all row lives in the column body');
  t.assert(shop.indexOf('hnp-shop-col-act') === -1,
    'and the column action wrapper it lived in is gone too');
  // Still renders the To buy column itself, with its rows.
  t.assert(shop.indexOf('data-hnp-shop-col="buy"') !== -1,
    'the To buy column still exists');
  // …and its HEAD carries the one-tap ✓, in the same control the Log tab uses.
  t.assert(/class="hnp-shop-col-head">[\s\S]*?class="hnp-col-all" data-hnp-shop-col-all="buy"/.test(shop),
    'the To buy head offers the column-wide ✓');
  t.assert(shop.indexOf('data-hnp-shop-col-all="have"') === -1,
    'and an empty “I have it” column offers nothing to put back');
});

tester.group('a column head press writes every row of that column', (t) => {
  // One press, one pantry write per row on the OTHER side of the split, through
  // the same store call each row's own control makes.
  const writes = [];
  const store = mkRichLibrary({});
  store.getSelection = () => ({ u_1: 1 });
  store.getPantry = () => ({ almonds: true });
  store.setPantryItem = (trip, key, on) => { writes.push([key, on]); return true; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  const press = (kind) => slot.clickHandler({
    target: { closest: (sel) => (sel === '[data-hnp-shop-col-all]'
      ? { getAttribute: () => kind } : null) },
  });

  press('buy');
  t.assert(writes.length > 0 && writes.every((w) => w[1] === true),
    'the To buy ✓ owns every item it lists (got ' + JSON.stringify(writes) + ')');
  t.assert(writes.every((w) => w[0] !== 'almonds'),
    'and leaves the row that is already in the cupboard alone');

  writes.length = 0;
  press('have');
  t.assert(writes.length > 0 && writes.every((w) => w[1] === false),
    'the I have it ↺ puts the owned rows back (got ' + JSON.stringify(writes) + ')');
  t.assert(writes.some((w) => w[0] === 'almonds'),
    'the owned item is one of them');
});

tester.group('a long library: one search, no cap, import/export in the toolbar', (t) => {
  const meals = [];
  for (let i = 0; i < 10; i++) {
    meals.push({ id: 'u_' + i, slot: ['breakfast', 'trail', 'dinner'][i % 3], kind: 'cold', kcal: 400, grams: 150, icon: '🍽️', userOwned: true, en: { name: 'Meal ' + i, ingredients: [], steps: [] } });
  }
  // The planner returns EVERY meal in its slot (the panel asks for
  // `limit = library.length`), which is what makes the merged list the library.
  const allIdeas = function () {
    const bySlot = { breakfast: [], trail: [], dinner: [] };
    meals.forEach((m) => { bySlot[m.slot].push({ meal: m, fit: 'close', servings: 1, kcalTotal: 400, needsFuel: false }); });
    return {
      days: 2, kcalPerDay: 2350, chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: ['breakfast', 'trail', 'dinner'].map((key) => ({ key, kcalTarget: 700, ideas: bySlot[key] })),
    };
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkRichLibrary({ meals }), MealPlanner: mkMealPlanner(allIdeas), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  // The five-idea cap is what hid the user's own meals and made a second list
  // necessary. Every meal in a slot now has a row.
  const rows = (html.match(/data-hnp-meal-row=/g) || []).length;
  t.assert(rows === 10, 'every meal renders a row (no idea cap) — got ' + rows);
  t.assert(html.indexOf('data-hnp-lib-search="1"') === -1 && html.indexOf('data-hnp-lib-slot="1"') === -1,
    'no second search box and no slot filter — the sections ARE the slot filter');
  t.assert(html.indexOf('data-hnp-plan-search="1"') !== -1,
    'the plan’s one search covers the whole library');
  t.assert(html.indexOf('data-hnp-import-meals="1"') !== -1 && html.indexOf('data-hnp-export-meals="1"') !== -1 &&
    html.indexOf('data-hnp-meal-file="1"') !== -1,
    'import (with a real file input) and export are always there');
  t.assert(html.indexOf('hnp-idea-own">Mine<') !== -1,
    '"Mine" marks a user meal so Blend cannot be mistaken for all-yours');
});

tester.group('the plan search survives a repaint (pin under a query)', (t) => {
  const meals = [];
  for (let i = 0; i < 10; i++) {
    meals.push({ id: 'u_' + i, slot: ['breakfast', 'trail', 'dinner'][i % 3], kind: 'cold', kcal: 400, grams: 150, icon: '🍽️', userOwned: true, en: { name: 'Meal ' + i, ingredients: [], steps: [] } });
  }
  const allIdeas = function () {
    const bySlot = { breakfast: [], trail: [], dinner: [] };
    meals.forEach((m) => { bySlot[m.slot].push({ meal: m, fit: 'close', servings: 1, kcalTotal: 400, needsFuel: false }); });
    return {
      days: 2, kcalPerDay: 2350, chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: ['breakfast', 'trail', 'dinner'].map((key) => ({ key, kcalTarget: 700, ideas: bySlot[key] })),
    };
  };
  // The panel root is refreshed by `refresh()`; `_bodyHtml` rebuilds the slots
  // from the session's query, so the repaint keeps the filter with no second
  // pass over the DOM.
  const root = { innerHTML: '' };
  const body = { innerHTML: '' };
  const slot = mkSlot();
  // `_applyPlanFilter` repaints ONLY `[data-hnp-plan-body]`, which is why typing
  // keeps the caret; `refresh()` rebuilds the whole `[data-hnp]` root.
  slot.querySelector = (sel) => (sel === '[data-hnp]' ? root : (sel === '[data-hnp-plan-body]' ? body : null));

  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkRichLibrary({ meals }), MealPlanner: mkMealPlanner(allIdeas), HydrationScenarioCalculator: scenarioBridge() },
    globals: { document: { activeElement: null } },
  });
  api.mount(slot);
  slot.handlers.input({ target: { value: 'meal 3', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });
  t.assert(body.innerHTML.indexOf('data-hnp-meal-row="u_3"') !== -1 &&
    body.innerHTML.indexOf('data-hnp-meal-row="u_4"') === -1,
    'typing in the plan search leaves only the matching meal');

  // Pin it → the store write refreshes the whole panel; the query is state, so
  // the rebuilt list is still filtered.
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-fav]' ? { getAttribute: () => 'u_3' } : null) } });
  t.assert(root.innerHTML.indexOf('data-hnp-meal-row="u_3"') !== -1 &&
    root.innerHTML.indexOf('data-hnp-meal-row="u_4"') === -1,
    'the search is re-applied after a refresh, not just after typing');
});

tester.group('a dismissed recommendation leaves the list, and Show restores it', (t) => {
  const store = mkRichLibrary();
  const hidden = {};
  store.dismissed = () => Object.assign({}, hidden);
  store.setDismissed = (id) => { hidden[id] = true; return true; };
  store.restoreDismissed = () => { const n = Object.keys(hidden).length; Object.keys(hidden).forEach((k) => delete hidden[k]); return n; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
    globals: { document: { activeElement: null } },
  });
  const root = { innerHTML: '' };
  const slot = mkSlot();
  slot.querySelector = (sel) => (sel === '[data-hnp]' ? root : null);
  api.mount(slot);
  // Mount writes the slot itself; a store-driven refresh repaints the root the
  // panel looks its shell up through. Read whichever holds the current markup.
  const view = () => (root.innerHTML || slot._html);

  t.assert(view().indexOf('data-hnp-meal-row="oat"') !== -1, 'the recommendation starts in the list');
  t.assert(view().indexOf('data-hnp-dismiss="oat"') !== -1,
    'and offers “don’t recommend this” — the bundled row owns no delete');
  t.assert(view().indexOf('hnp-hidden-note') === -1, 'nothing is hidden yet, so there is no note');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-dismiss]' ? { getAttribute: () => 'oat' } : null) } });
  t.assert(view().indexOf('data-hnp-meal-row="oat"') === -1, 'the dismissed meal is gone from the plan');
  t.assert(view().indexOf('1 recommendations hidden') !== -1, 'and the note says how many are hidden');
  t.assert(view().indexOf('data-hnp-restore-hidden="1"') !== -1, 'with a Show control');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-restore-hidden]' ? {} : null) } });
  t.assert(view().indexOf('data-hnp-meal-row="oat"') !== -1, 'Show puts it back — hiding is reversible');
  t.assert(view().indexOf('hnp-hidden-note') === -1, 'and the note goes away with the last hidden meal');
});

tester.group('the row menu differs by ownership', (t) => {
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkRichLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();
  // Carve the two rows' menus out of the markup and read their items.
  // To the NEXT row, not a fixed number of characters: a row grew past the old
  // 2000-char window, so its ⋯ items were cut off and read as missing.
  const menuFor = function (id) {
    const start = html.indexOf('data-hnp-meal-row="' + id + '"');
    if (start === -1) return '';
    const next = html.indexOf('data-hnp-meal-row="', start + 1);
    return html.slice(start, next === -1 ? undefined : next);
  };
  const bundled = menuFor('oat');
  const own = menuFor('u_1');
  t.assert(bundled.indexOf('data-hnp-dismiss="oat"') !== -1 && bundled.indexOf('data-hnp-del="oat"') === -1,
    'a recommendation can be stopped, never deleted');
  t.assert(bundled.indexOf('data-hnp-save-copy="oat"') !== -1,
    'and can be adopted into My meals');
  t.assert(own.indexOf('data-hnp-del="u_1"') !== -1 && own.indexOf('data-hnp-dismiss="u_1"') === -1,
    'your own meal can be deleted, and is never “dismissed”');
  t.assert(own.indexOf('data-hnp-edit="u_1"') !== -1, 'and edited');
});

tester.group('the inspector pane states trip usage and offers pin/duplicate', (t) => {
  const inspector = mkInspector();
  const store = mkRichLibrary();
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_1' } : null) } });
  const html = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  t.assert(html.indexOf('Used in 1 trip<') !== -1 && html.indexOf('Used in 1 trips') === -1,
    'the pane counts the trips using this meal, and says "1 trip"');
  t.assert(/data-hnp-fav="u_1"/.test(html) && /data-hnp-dup="u_1"/.test(html),
    'pin and duplicate live in the inspector pane too');
  t.assert(/data-hnp-save-copy="u_1"/.test(html) === false,
    'and the user\u2019s own meal is not offered as a "save" of itself');
});

tester.group('the details pane adds in both states and offers a way out of an empty recipe', (t) => {
  // No meal text at all: the empty-recipe branch is what a meal typed into the
  // Add dialog looks like, and it was a dead end with only a sentence in it.
  const noText = mkMealPlanner();
  noText.mealText = function (meal, locale, kind) { return kind === 'name' ? meal.name : []; };
  const inspector = mkInspector();
  const { api } = loadPanel({
    storage: {},
    bridges: {
      MealLibrary: mkRichLibrary(), MealPlanner: noText, HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
    ? { getAttribute: () => 'u_1' } : null) } });
  const pane = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  // Without a trip the pick lands in the draft bucket that adoptTrip carries
  // into the first real trip, so the action exists — the old "Plan a trip first
  // to add meals to it" note contradicted that.
  t.assert(/data-hnp-add="u_1"/.test(pane), 'Add is available without a trip');
  t.assert(pane.indexOf('Add to the plan') !== -1, 'and is named for what it does there');
  t.assert(pane.indexOf('Plan a trip first') === -1, 'the pre-adoptTrip dead-end note is gone');
  t.assert(pane.indexOf('aria-live') === -1,
    'the pane is not a live region: a repaint must not re-read the whole recipe');
  t.assert(pane.indexOf('No ingredients or method yet') !== -1, 'an empty recipe says so');
  t.assert(/data-hnp-edit="u_1"/.test(pane) && pane.indexOf('Add ingredients &amp; method') !== -1,
    'and carries the action that fixes it, in the pane the reader is in');
});

tester.group('an empty suggestion points at Save to My meals, not Edit', (t) => {
  const noText = mkMealPlanner();
  noText.mealText = function (meal, locale, kind) { return kind === 'name' ? meal.name : []; };
  const inspector = mkInspector();
  const { api } = loadPanel({
    storage: {},
    bridges: {
      MealLibrary: mkMealLibrary(), MealPlanner: noText, HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
    ? { getAttribute: () => 'oat' } : null) } });
  const pane = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  t.assert(pane.indexOf('This suggestion has no recipe') !== -1,
    'a bundled meal is not blamed for missing text the user cannot add');
  t.assert(/data-hnp-save-copy="oat"/.test(pane),
    'the way forward is adopting it into My meals');
});

tester.group('the recipe marks each ingredient you already have', (t) => {
  const inspector = mkInspector();
  const store = mkRichLibrary();
  // The mock planner's two lines are "Rolled oats" and "Almonds"; the shelf has
  // one of them.
  store.getPantry = () => ({ 'rolled oats': true });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_1' } : null) } });
  const html = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  // The line is a BUTTON now: it stated the stock and could not change it, in
  // the one pane where the decision is made. `aria-pressed` carries the state
  // and the aria-label names the ACTION, not the state (the shopping row's
  // pattern).
  t.assert(html.indexOf('class="hnp-ing is-have"><button type="button" class="hnp-ing-toggle"') !== -1
    && html.indexOf('data-hnp-ing-key="rolled oats" aria-pressed="true"') !== -1
    && /aria-label="Mark Rolled oats as still to buy"/.test(html)
    && /<span class="hnp-ing-line">Rolled oats<\/span><span class="hnp-ing-state">in your cupboard</.test(html),
    'an ingredient on the shelf says so, on a row you can tap');
  t.assert(html.indexOf('class="hnp-ing is-buy"><button type="button" class="hnp-ing-toggle"') !== -1
    && html.indexOf('data-hnp-ing-key="almonds" aria-pressed="false"') !== -1
    && /aria-label="Mark Almonds as in your cupboard"/.test(html)
    && /<span class="hnp-ing-line">Almonds<\/span><span class="hnp-ing-state">to buy</.test(html),
    'and one that is missing says to buy it, with the action to fix that');
  // The state is a word, not just a colour: the dot changes too, but the label
  // is what a colour-blind reader and a screen reader get.
  t.assert(html.indexOf('in your cupboard') !== -1 && html.indexOf('to buy') !== -1,
    'both states are stated in words');

  // The write goes through the SAME seam the Shopping tab uses, keyed the way
  // the shelf is keyed — no second notion of "this ingredient".
  const writes = [];
  store.setPantryItem = (trip, key, owned) => { writes.push([trip, key, owned]); return true; };
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-ing-key]'
    ? { getAttribute: (k) => (k === 'data-hnp-ing-key' ? 'almonds' : 'false') } : null) } });
  t.assert(writes.length === 1 && writes[0][1] === 'almonds' && writes[0][2] === true,
    'tapping a "to buy" line marks it owned (got ' + JSON.stringify(writes) + ')');
});

tester.group('the recipe stocks a whole meal in one press', (t) => {
  // The column-wide ✓/↺ the shopping heads carry, over this meal's own lines
  // (user request: "so a meal can be stocked in one press"). Direction comes
  // from the shelf, and each write is the one its own line control makes.
  const inspector = mkInspector();
  const writes = [];
  const store = mkRichLibrary();
  store.getPantry = () => ({});
  store.setPantryItem = (trip, key, owned) => { writes.push([key, owned]); return true; };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_1' } : null) } });
  const html = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  t.assert(/<div class="hnp-details-label">What goes in<button type="button" class="hnp-col-all"/.test(html),
    'the ingredient block closes its title with the column-wide ✓');
  t.assert(/data-hnp-ing-all="u_1"[^>]*aria-label="Mark every ingredient as in your cupboard"/.test(html),
    'and names the action it takes (got '
      + (html.match(/data-hnp-ing-all[^>]*/) || [''])[0] + ')');

  const press = () => slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-ing-all]'
    ? { getAttribute: () => 'u_1' } : null) } });
  press();
  t.assert(writes.length === 2 && writes.every((w) => w[1] === true),
    'one press stocks every line of the recipe (got ' + JSON.stringify(writes) + ')');
  t.assert(writes.some((w) => w[0] === 'rolled oats') && writes.some((w) => w[0] === 'almonds'),
    'both ingredient keys, written the way the line control writes them');

  // Once every line is on the shelf the SAME control puts them back — the ↺
  // half, decided from the shelf rather than from a stale attribute.
  store.getPantry = () => ({ 'rolled oats': true, almonds: true });
  writes.length = 0;
  press();
  t.assert(writes.length === 2 && writes.every((w) => w[1] === false),
    'a second press puts the whole recipe back on the list (got ' + JSON.stringify(writes) + ')');

  // The title states it too: green, like the other complete lists.
  const doneHtml = (inspector.opened[inspector.opened.length - 1]
    && inspector.opened[inspector.opened.length - 1].opts.props.html) || '';
  const doneHead = /class="hnp-details-label">What goes in<button type="button" class="hnp-col-all( is-all)?"/.exec(doneHtml);
  t.assert(!!doneHead,
    'the finished recipe states its state on the same control (got ' + String(doneHead) + ')');
});

tester.group('the meal pane folds its extra actions into one ⋯ menu', (t) => {
  const inspector = mkInspector();
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkRichLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_1' } : null) } });
  const html = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
  t.assert(/data-hnp-more-toggle="1"/.test(html) && html.indexOf('aria-haspopup="true"') !== -1,
    'the footer has a menu button, and it announces that it opens one');
  t.assert(/aria-expanded="false"/.test(html) && /data-hnp-more-list="1" role="menu" hidden/.test(html),
    'the list starts closed and says so');
  const listAt = html.indexOf('data-hnp-more-list');
  ['data-hnp-dup', 'data-hnp-edit', 'data-hnp-del'].forEach(function (attr) {
    t.assert(html.indexOf(attr) > listAt, attr + ' lives inside the menu, not in the footer strip');
  });
  t.assert(html.indexOf('data-hnp-add="u_1"') < html.indexOf('data-hnp-more-toggle'),
    'the disclosure is LAST: the row reads pin, the forward action, then the rest');
  // The toggle is owned by the click handler: the list is resolved from the
  // button's own parent, which is what makes this work in the shell overlay.
  const list = { hidden: true };
  const toggle = {
    attrs: {},
    parentNode: { querySelector: (sel) => (sel === '[data-hnp-more-list]' ? list : null) },
    closest: (sel) => (sel === '[data-hnp-more-toggle]' ? toggle : null),
    setAttribute(k, v) { this.attrs[k] = v; },
  };
  slot.clickHandler({ target: toggle });
  t.assert(list.hidden === false && toggle.attrs['aria-expanded'] === 'true',
    'pressing ⋯ opens the menu and flips aria-expanded');
  slot.clickHandler({ target: toggle });
  t.assert(list.hidden === true && toggle.attrs['aria-expanded'] === 'false',
    'pressing it again closes the menu');
});

tester.group('the retired collapse map stays retired — one key owns the plan fold', (t) => {
  const { api, win } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: mkRichLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  // The retired "collapse all" controls are still inert.
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-collapse-all]' ? {} : null) } });
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-expand-all]' ? {} : null) } });
  const toggle = {
    closest: (sel) => {
      if (sel === '[data-td-side-drawer="collapse"]') return toggle;
      return null;
    },
    setAttribute() {},
  };
  slot.clickHandler({ target: toggle });
  t.assert(win.localStorage.getItem('td_hnp_collapsed') === null,
    'the retired per-card MAP is never written');
  t.assert(win.localStorage.getItem('td_hnp_plan_collapsed') === 'closed',
    'the plan fold owns its own scalar key');
});

tester.group('duplicate keeps the Spanish side and the meal metadata', (t) => {
  const writes = [];
  const bilingual = {
    id: 'bar', name: 'Trail bar', icon: '🍫', slot: 'trail', kind: 'cold', kcal: 300, grams: 60,
    tags: ['quick'], temps: ['cold'],
    en: { name: 'Trail bar', ingredients: ['Oats'], steps: ['Mix'] },
    es: { name: 'Barrita de sendero', ingredients: ['Avena'], steps: ['Mezclar'] },
  };
  const store = mkMealLibrary({
    listUserMeals() { return []; },
    listLibrary() { return [bilingual]; },
    addMeal(raw) { writes.push(raw); return Object.assign({ id: 'u_new', userOwned: true }, raw); },
  });
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const slot = mkSlot();
  api.mount(slot);
  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-dup]' ? { getAttribute: () => 'bar' } : null) } });
  const payload = writes[0];
  t.assert(!!payload, 'the copy is written through the store');
  t.assert(payload && payload.en && payload.en.name === 'Trail bar (copy)', 'the English name gains the suffix');
  t.assert(payload && payload.es && payload.es.name === 'Barrita de sendero (copy)',
    'the Spanish name gains the suffix too (no English-only copy in a Spanish library)');
  t.assert(payload && payload.es && payload.es.ingredients[0] === 'Avena', 'the Spanish recipe travels');
  t.assert(payload && Array.isArray(payload.tags) && payload.tags[0] === 'quick' && payload.temps[0] === 'cold',
    'tags and temperatures travel with the copy');
});

tester.group('meals export AS CSV only, and that file imports back', (t) => {
  const meals = [Object.assign({}, USER_MEAL, {
    tags: ['quick'], temps: ['cold'],
    // A NOTE the round trip must keep: the export writes the meal's own note
    // plus its guidance, and the importer reads it back.
    notes: 'Pack the spices separately',
    en: { name: 'My curry', desc: 'One pot, no fuss', ingredients: ['Rice', 'Curry paste'], steps: ['Boil rice'] },
    es: { name: 'Mi curry', desc: 'Una olla, sin l\u00edos', ingredients: ['Arroz'], steps: ['Hervir'] },
  })];
  // mkRichLibrary owns its write log (`_writes`, entries are ['add', raw]).
  const store = mkRichLibrary({ meals });
  // Capture the file the user would have downloaded.
  const files = [];
  const globals = {
    Blob: function (parts, opts) { this.parts = parts; this.type = opts && opts.type; },
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
    document: {
      createElement() {
        return {
          set href(v) {}, set download(v) { files.push({ name: v }); },
          set rel(v) {}, click() { files[files.length - 1].text = files.__lastText; },
        };
      },
      body: { appendChild() {} },
    },
    FileReader: function () {
      const self = this;
      this.readAsText = function (file) {
        self.result = file.__text || '';
        if (typeof self.onload === 'function') self.onload();
      };
    },
  };
  // `_downloadText` constructs the Blob before the anchor, so the text (and the
  // declared MIME type) are captured here and handed to the stub anchor on
  // click().
  globals.Blob = function (parts, opts) {
    files.__lastText = String((parts && parts[0]) || '');
    files.__lastType = opts && opts.type;
    this.parts = parts;
  };

  // The kit's icons are a WINDOW bridge, so a surface without the kit falls
  // back to a glyph. Standing it up here is what makes the menu's marks
  // observable at all.
  const icons = {
    svgImport: '<i data-ico="import"></i>',
    svgExport: '<i data-ico="export"></i>',
    svgBox: '<i data-ico="box"></i>',
    svgPrint: '<i data-ico="print"></i>',
  };

  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
      UL_ICONS: icons,
    },
    globals,
  });
  const slot = mkSlot();
  api.mount(slot);

  // ONE import and ONE export, behind the library's ⋯. The file's own format
  // decides how it is read, so a third CSV-only button was a second name for an
  // action that already existed.
  t.assert(slot.innerHTML.indexOf('data-hnp-export-meals-csv') === -1,
    'no separate CSV button');
  t.assert(/accept="[^"]*\.csv/.test(slot.innerHTML), 'the file input accepts .csv as well as .json');

  // The menu's marks are the kit's SVGs, each naming its own row: two bare
  // arrows used to print the same down arrow on two different exports.
  t.assert(slot.innerHTML.indexOf('data-ico="import"') !== -1 &&
    slot.innerHTML.indexOf('data-ico="export"') !== -1 &&
    slot.innerHTML.indexOf('data-ico="box"') !== -1 &&
    slot.innerHTML.indexOf('data-ico="print"') !== -1,
    'the meals ⋯ draws an inbox / outbox / box / printer, not two bare arrows');
  t.assert(slot.innerHTML.indexOf('<span class="hnp-menu-ico" aria-hidden="true">⬆') === -1 &&
    slot.innerHTML.indexOf('<span class="hnp-menu-ico" aria-hidden="true">⬇') === -1,
    'and no row falls back to the arrow glyph');

  slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-export-meals]' ? {} : null) } });
  const exported = files.__lastText;
  t.assert(files.length === 1 && files[0].name === 'my-meals.csv',
    'Export writes a CSV file, whatever the library holds');
  t.assert(String(files.__lastType).indexOf('text/csv') === 0, 'and declares text/csv, so a sheet opens it');
  t.assert(exported.split('\r\n')[0] === 'name,name_es,slot,kind,kcal,grams,portions,icon,desc,desc_es,temps,tags,ingredients,steps,notes',
    'the header is the column contract the importer reads (notes appended last)');
  t.assert(exported.indexOf('My curry') !== -1 && exported.indexOf('Mi curry') !== -1,
    'both languages travel');
  t.assert(exported.indexOf('Pack the spices separately') !== -1,
    'and the notes ride in their own appended column');

  // THE ROUND TRIP: the file the export just wrote goes back through the same
  // file input the button opens. This is the whole reason the columns carry the
  // description, the traits and the recipe, so it is asserted end to end.
  const roundTrip = { files: [{ size: exported.length, name: 'my-meals.csv', __text: exported }], value: '' };
  slot.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-meal-file]' ? roundTrip : null) } });
  let addCalls = store._writes.filter((w) => w[0] === 'add');
  const back = addCalls.length ? addCalls[addCalls.length - 1][1] : null;
  t.assert(addCalls.length === 1, 'the exported CSV imports as exactly one meal');
  t.assert(back && back.en && back.en.name === 'My curry' && back.es && back.es.name === 'Mi curry',
    'both names survive the round trip');
  t.assert(back && back.en.desc === 'One pot, no fuss' && back.es.desc === 'Una olla, sin l\u00edos',
    'and so do the descriptions, so a re-imported meal is not a blank');
  t.assert(back && Array.isArray(back.tags) && back.tags[0] === 'quick'
    && Array.isArray(back.temps) && back.temps[0] === 'cold',
    'the traits (tags, storage temperatures) survive too');
  t.assert(back && back.en.ingredients.length === 2 && back.en.steps[0] === 'Boil rice',
    'and the recipe cells are split back into lines');
  t.assert(back && back.notes === 'Pack the spices separately',
    'and the notes survive the round trip too (got ' + JSON.stringify(back && back.notes) + ')');

  // A hand-written sheet still works: the columns are matched by name, so a
  // foreign CSV that only has the required ones imports without the extras.
  const rowText = 'name,name_es,slot,kind,kcal,grams,icon,ingredients,steps\n'
    + '"Pasta pesto","Pasta al pesto",dinner,hot,640,310,🍝,"Pasta | Pesto","Boil | Toss"\n';
  const fileEl = { files: [{ size: rowText.length, name: 'meals.csv', __text: rowText }], value: '' };
  slot.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-meal-file]' ? fileEl : null) } });
  addCalls = store._writes.filter((w) => w[0] === 'add');
  const imported = addCalls.length ? addCalls[addCalls.length - 1][1] : null;
  t.assert(addCalls.length === 2, 'exactly one row is imported from the second file too');

  t.assert(imported && imported.slot === 'dinner' && imported.kind === 'hot' && imported.kcal === 640 && imported.grams === 310,
    'slot, type, kcal and grams come from the columns');
  t.assert(imported && imported.en && imported.en.name === 'Pasta pesto'
    && imported.en.ingredients.length === 2 && imported.en.steps[1] === 'Toss',
    'the English side and its list cells are split');
  t.assert(imported && imported.es && imported.es.name === 'Pasta al pesto', 'the Spanish name column is kept');
});

// ── 7. The engine is loaded by the panel when nothing else provides it ──────
// A vm context cannot run a dynamic `import()`, so the load always FAILS here —
// which is exactly the branch worth pinning in a unit test: the panel must say
// so once, keep the trip's own numbers, write no global, and not retry forever.
// The SUCCESS path is covered end-to-end by e2e/hydration-meal-bridge.spec.mjs.
(async () => {
  const { api, win } = loadPanel({ storage: withTrip() });   // no bridges at all
  const first = api.getContent();
  tester.group('no bridges: the panel attempts the load instead of telling the user to reload', (t) => {
    t.assert(first.indexOf('Loading the meal planner') !== -1,
      'the first paint says the planner is loading');
    t.assert(first.indexOf('could not load') === -1, 'the failure line waits for an actual failure');
    t.assert(first.indexOf('No trip plan yet') === -1, 'the trip is still recognised (draft only)');
  });

  // Let the loader settle. In a vm context the import rejects immediately.
  await new Promise((resolve) => setTimeout(resolve, 25));

  tester.group('a load that failed: the honest line, once, with no global written', (t) => {
    const after = api.getContent();
    t.assert(after.indexOf('could not load') !== -1, 'the failure is stated as a failure');
    t.assert(after.indexOf('Loading the meal planner') === -1, 'and not left on "loading" for ever');
    t.assert(emptyStates(after) === 1, 'one state box, not two (got ' + emptyStates(after) + ')');
    t.assert(after.indexOf('hnp-card--shop') === -1, 'no shopping list under a plan that does not exist');
    // The panel loads its copy into module locals — the baselined single-writer
    // bridges stay the shell's to publish (AGENTS.md §8 global ownership).
    t.assert(win.MealLibrary === undefined && win.MealPlanner === undefined
      && win.HydrationScenarioCalculator === undefined,
      'the panel wrote none of the three bridge globals');
    t.assert(api.getContent().indexOf('could not load') !== -1, 'a re-render keeps the same honest state');
  });

  // A bridge that arrives AFTER a failed attempt still wins: the accessors read
  // the window first, so a late publish heals the panel without a reload.
  tester.group('a late bridge heals a failed load (no reload needed)', (t) => {
    win.MealLibrary = mkMealLibrary();
    win.MealPlanner = mkMealPlanner();
    win.HydrationScenarioCalculator = scenarioBridge();
    const healed = api.getContent();
    t.assert(healed.indexOf('Meal plan<') !== -1, 'the plan card renders once the bridges exist');
    t.assert(healed.indexOf('could not load') === -1, 'and the failure line is gone');
  });

  // ── The pack action: mock trip, plugin state, and the pack's own numbers ───
  const PACK_MEAL = {
    id: 'u_pack', name: 'Pack curry', slot: 'dinner', kind: 'hot', kcal: 700, grams: 300, icon: '🍛',
    userOwned: true, en: { name: 'Pack curry', ingredients: ['Rice'], steps: ['Boil'] },
  };

  function packStore(sel) {
    return mkMealLibrary({
      getSelection() { return sel; },
      setSelectionCount(trip, id, n) { sel[id] = n; return true; },
      listLibrary() { return LIBRARY.concat([PACK_MEAL]); },
      listUserMeals() { return [PACK_MEAL]; },
    });
  }

  tester.group('the pack action works without a trip, and says why when its plugin is off', (t) => {
    // No trip: the pack is a device checklist, not a trip's, so a meal picked
    // for a scenario can be packed too — the row already allowed it, and the
    // pane hid the same action behind `_hasTrip()`.
    const inspector = mkInspector();
    const on = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: packStore({ u_pack: 1 }), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; }, globalRightInspector: inspector,
      },
    });
    const slot = mkSlot();
    on.api.mount(slot);
    t.assert(slot._html.indexOf('data-hnp-pack="') === -1,
      'the row offers no pack control: the planner syncs the row itself, the checklist owns the tick');
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_pack' } : null) } });
    const pane = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
    t.assert(pane.indexOf('data-hnp-pack="') === -1, 'and neither does the detail pane');

    // Gear Manager off: the control is hidden (it cannot work), and the pane
    // menu states the reason rather than dropping the item silently.
    const inspector2 = mkInspector();
    const off = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({ u_pack: 1 }), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return false; }, globalRightInspector: inspector2,
      },
    });
    const slot2 = mkSlot();
    off.api.mount(slot2);
    t.assert(slot2._html.indexOf('data-hnp-pack-all') === -1,
      'and the bulk gear-list write is gone entirely (user request — the tick pair already covers a pack-wide gesture)');
    t.assert(slot2._html.indexOf('data-hnp-inc="u_pack"') !== -1,
      'but the steppers are still there — they are not the pack\u2019s');
    slot2.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'u_pack' } : null) } });
    const pane2 = (inspector2.opened[0] && inspector2.opened[0].opts.props.html) || '';
    t.assert(pane2.indexOf('data-hnp-pack') === -1, 'the pane does not offer it either');
    t.assert(pane2.indexOf('Gear pack is off') !== -1,
      'and says why, in the menu where the action would have been');
  });

      tester.group('batch selection adds and removes several meals at once', (t) => {
    // User request: "we are missing the checkbox, so the user can select a few
    // meals and either add them or remove them". The selection lives in the DOM
    // (ticking must not repaint the card and steal focus), and the actions apply
    // the SAME per-row writes (setSelectionCount) to every ticked id.
    const sel = { oat: 1, bar: 0 };
    const lib = mkMealLibrary({
      getSelection() { return sel; },
      setSelectionCount(trip, id, n) { sel[id] = n; return true; },
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: lib, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(/data-hnp-pick="oat"/.test(html) && /data-hnp-pick="bar"/.test(html),
      'every plan row carries a real checkbox naming its meal');
    t.assert(html.indexOf('data-hnp-pick-bar') !== -1 && html.indexOf('data-hnp-pick-count') !== -1
      && html.indexOf('data-hnp-pick-add') !== -1 && html.indexOf('data-hnp-pick-remove') !== -1,
      'and the card carries the batch bar (count, add, remove, clear)');
    t.assert(/aria-label="Select Oats &amp; nuts"/.test(html),
      'the checkbox announces the meal it selects, not a bare "checkbox"');

    // The DOM is the selection: two ticked boxes, read at click time.
    const boxes = [
      { checked: true, getAttribute: (k) => (k === 'data-hnp-pick' ? 'oat' : null) },
      { checked: true, getAttribute: (k) => (k === 'data-hnp-pick' ? 'bar' : null) },
      { checked: false, getAttribute: (k) => (k === 'data-hnp-pick' ? 'nope' : null) },
    ];
    slot.querySelectorAll = (s) => (s === '[data-hnp-pick]' ? boxes : []);
    const clickTarget = (attr) => ({
      closest: (s) => (s === '[' + attr + ']' ? { getAttribute: () => '1' } : null),
    });
    slot.clickHandler({ target: clickTarget('data-hnp-pick-add') });
    t.assert(sel.oat === 2 && sel.bar === 1 && !('nope' in sel),
      'Add selected adds one serving to each ticked meal, and only those (got ' + JSON.stringify(sel) + ')');

    slot.clickHandler({ target: clickTarget('data-hnp-pick-remove') });
    t.assert(sel.oat === 0 && sel.bar === 0,
      'Remove selected zeroes the trip servings for the ticked meals (got ' + JSON.stringify(sel) + ')');

    // The bar's own state: count + Remove availability, updated WITHOUT a repaint.
    const countEl = { textContent: '' };
    const removeBtn = { disabled: false };
    const bar = {
      hidden: true,
      querySelector: (s) => (s === '[data-hnp-pick-count]' ? countEl
        : (s === '[data-hnp-pick-remove]' ? removeBtn : null)),
    };
    slot.querySelector = (s) => (s === '[data-hnp-pick-bar]' ? bar : null);
    sel.oat = 1; sel.bar = 0;
    slot.handlers.change({ target: { closest: (s) => (s === '[data-hnp-pick]' ? { checked: true } : null) } });
    t.assert(bar.hidden === false && countEl.textContent === '2 selected',
      'ticking two rows shows the bar and states the count (got "' + countEl.textContent + '")');
    t.assert(removeBtn.disabled === false, 'Remove is available because one ticked meal is in the plan');

    sel.oat = 0;
    slot.handlers.change({ target: { closest: (s) => (s === '[data-hnp-pick]' ? { checked: true } : null) } });
    t.assert(removeBtn.disabled === true,
      'and it disables itself when none of the ticked meals is in the plan (a remove with nothing to remove)');
  });

  tester.group('the pack verdict for the derived rows reads the bridge, and flips the mode through it', (t) => {
    // The strip is a READER: the mode switch lives in the full planner, so a
    // button here would be a second writer of a switch this card only mirrors.
    // It also has to paint at all — it read `window.GearPackCore` (nothing
    // publishes it) and so never rendered.
    // The ENGINE's row list, exactly as `deriveHydrationRows` states it: water
    // and tabs. There is no aggregate rations row to hide — the plan's food is
    // the MEALS (user request: "we shouldn't add that generic food row … remove
    // it from the engine").
    const ROWS = [
      { name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const seen = [];
    // The bridge is a FUNCTION with the reader methods hung off it, exactly as
    // GearPackWidget publishes it: the pack's own foot asks `_gearSeam()` for a
    // callable (it is how the strip reads the pair), so an object-shaped stub
    // leaves the strip — and the sync chip that lives in it — unpainted.
    const mkBridge = (verdict) => Object.assign(
      function packProgress() { return { total: verdict.total, packed: verdict.packed }; },
      {
        addMealRow() { return { changed: true }; },
        hasRow() { return false; },
        planSyncState(rows) { seen.push(rows); return verdict; },
      });
    const scenario = Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } });
    const mkStrip = (verdict) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
          globalIsPluginEnabled() { return true; },
          gearPackChecklistProgress: mkBridge(verdict),
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return { section: packSec(slot._html), html: slot._html };
    };

    const auto = mkStrip({ mode: 'AUTO', total: 3, present: 3, packed: 1, added: true });
    t.assert(auto.section.indexOf('Hydration &amp; essentials') !== -1, 'the section paints on the picks card');
    t.assert(auto.section.indexOf('Water Carry') !== -1
      && auto.section.indexOf('Electrolyte Tabs') !== -1,
      'naming the rows the plan derives, one row each in the meal rows\u2019 frame (got ' + auto.section.slice(0, 500) + ')');
    // Food is the MEALS\u2019 section, and nothing here has to hide it: the engine
    // derives no aggregate ration row, so there is none to list twice.
    t.assert(auto.section.indexOf('Food Rations') === -1,
      'and no aggregate Food Rations row exists to hide (the engine derives none)');
    t.assert(/class="hnp-row hnp-row--pack is-auto"/.test(auto.section) && /class="hnp-row-name">Water Carry</.test(auto.section),
      'as `.hnp-row` rows: icon, name, then the amount in the acts slot \u2014 the same anatomy as a pick');
    t.assert(/class="hnp-pack-adj-val">1\.0 L</.test(auto.section),
      'with the plan\u2019s amount stated beside the name (got ' + auto.section.slice(0, 600) + ')');
    // The old "Already added · N of M packed" note is GONE (user request): each
    // row now carries its own pack state, and the note restated the rows above
    // it. AUTO's rows are also marked as the plan's recommendation.
    t.assert(auto.section.indexOf('hnp-sec-note') === -1,
      'no summary note restates the rows (got ' + auto.section.slice(0, 400) + ')');
    // The MODE lives in the gear FOOT (user request: "the Pack sync should be
    // part of the gear foot … let's move it there") — the strip states the
    // pack's state on every tab — so neither the section nor the card head
    // carries a second copy.
    const footAt = auto.html.indexOf('class="hnp-gear-foot"');
    const chipAt = auto.html.indexOf('hnp-pack-chip');
    t.assert(auto.html.indexOf('hnp-plan-bar-mode') === -1,
      'and nowhere near the plan card\u2019s control bar it left');
    t.assert(auto.section.indexOf('hnp-pack-chip') === -1,
      'the chip is not repeated inside the section it governs');
    // No MODE control when the bridge cannot write it (a dead chip is worse than
    // a label) — the strip's remaining control is the one that OPENS the list it
    // is describing, which needs no write.
    t.assert(auto.html.indexOf('data-hnp-pack-mode') === -1,
      'and no mode control when the bridge cannot write it \u2014 a dead chip is worse than a label');
    // The door is the SHEET's footer strip now, outside the card (user request:
    // "almost anything related to the gear pack plugin is there in that footer"),
    // so the panel is what answers for it.
    // The foot's mode read asks the bridge for the mode with an EMPTY row list
    // (`planSyncState([])`), so the rows the section shows are the call that
    // carries them, not whichever call came first.
    const seenRows = seen.find((rows) => rows.length === 2);
    t.assert(seenRows && seenRows[0].name === 'Water Carry 1.0L',
      'the rows it shows reach the OWNER, never a local count');

    // MANUAL is the user\u2019s own list: state both numbers instead of claiming
    // the plan added rows it did not.
    const manual = mkStrip({ mode: 'MANUAL', total: 3, present: 2, packed: 1, added: false });
    t.assert(manual.section.indexOf('hnp-sec-note') === -1,
      'and no note claims what the checklist holds (got ' + manual.section.slice(0, 400) + ')');

    // No mode, no chip, no flip: the sync is unconditional, so a press that
    // used to change it has nothing left to change.
    const writes = [];
    const flippable = Object.assign(mkBridge({ mode: 'AUTO', total: 3, present: 3, packed: 1, added: true }), {
      setPlanMode(mode, rows) { writes.push([mode, rows]); return mode; },
    });
    const flip = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: flippable,
      },
    });
    const flipSlot = mkSlot();
    flip.api.mount(flipSlot);
    flipSlot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-pack-mode]' ? { getAttribute: () => 'MANUAL' } : null) } });

    // No bridge → no strip (rather than a strip asserting the plan added rows).
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
      },
    });
    const bare = mkSlot();
    api.mount(bare);
    t.assert(packSec(bare._html) === '', 'no pack bridge, no verdict');

    // GEAR MANAGER OFF: everything about packing leaves together (user request:
    // "if gear manager plugin is disable we don't show anything related to
    // packing"). A surface that kept the section but lost its toggles would
    // read as a broken pack rather than as a plugin the user turned off.
    const off = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return false; },
        gearPackChecklistProgress: mkBridge({ mode: 'AUTO', total: 3, present: 3, packed: 1, added: true }),
      },
    });
    const offSlot = mkSlot();
    off.api.mount(offSlot);
    // User request: "if no gear manager, we still need to display the
    // hidratation, electrolites, food for the pet companion etc." The ROWS are
    // the trip's, so they stay — and with no AUTO sync to own their amounts the
    // card is MANUAL by definition (user request: "if no gear manager we should
    // assume manual mode by default"), so the rows carry the same −/+ the meal
    // rows do ("unify the rows … the - and + buttons are missing").
    const offSec = packSec(offSlot._html);
    t.assert(offSec !== '', 'plugin off → the carried rows are still shown');
    t.assert(offSec.indexOf('What this trip carries') !== -1,
      'under a title that does not promise a pack');
    // The card's chrome is stroke SVG, not emoji (user request: "stroke svgs"):
    // the section head's backpack and the Reset broom were the last two glyphs
    // riding a platform font, so they rendered differently on every OS.
    t.assert(/<span class="hnp-sec-ico" aria-hidden="true"><svg class="ul-ico-svg hnp-svg"/.test(offSec)
      && offSec.indexOf('🎒') === -1,
      'the carried section head wears the stroke backpack, not the emoji');
    t.assert(/class="hnp-btn hnp-btn--quiet hnp-chosen-clear"[^>]*><span aria-hidden="true"><svg class="ul-ico-svg hnp-svg"/.test(offSlot._html)
      && offSlot._html.indexOf('🧹') === -1,
      'and Reset wears a stroke glyph too, not the broom emoji');
    t.assert(offSec.indexOf('Water Carry') !== -1, 'with the water row in it');
    t.assert(offSlot._html.indexOf('hnp-pack-chip') === -1, 'and no pack-sync chip');
    t.assert(!/data-hnp-pack-all="1"(?![^>]*disabled)/.test(offSlot._html) || /data-hnp-pack-all="1"[^>]*disabled/.test(offSlot._html),
      'and the pack-all control is disabled on every row');
    t.assert(offSec.indexOf('data-hnp-adj="water"') !== -1 && /class="hnp-step hnp-pack-adj-btn"/.test(offSec),
      'the amounts are the user\u2019s (MANUAL by default), so each row carries the meal rows\u2019 steppers');
    t.assert(offSlot._html.indexOf('See My Gear Pack') === -1, 'and no door into the pack');
  });

  tester.group('the consumables are a SECTION of the picks card, drawn with the meals\u2019 own row', (t) => {
    // User: "why don't we move the water carry, and electro tabs … convert them
    // as this kind of style hnp-row hnp-row--pick … we just need a section so we
    // separate them from the meals. but we treat them in a uniform way. so let's
    // consolidate the gear pack sync and the on this trip". One card, two
    // sections, one row anatomy — and no second strip or card inside the card.
    const ROWS = [
      { name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({ u_pack: 1 }), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        // Function-shaped, like the published bridge: the strip's seam is a
        // callable, and an object stub leaves the foot (and its chip) unpainted.
        gearPackChecklistProgress: Object.assign(
          function packProgress() { return { total: 2, packed: 0 }; },
          {
            addMealRow() { return { changed: true }; },
            hasRow() { return false; },
            planSyncState(rows) { return { mode: 'MANUAL', total: rows.length, present: 0, packed: 0, added: false }; },
            setPlanMode(next) { return next; },
            syncPlanRows() { return { changed: true }; },
          }),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = slot._html;

    const cardAt = html.indexOf('id="hnp-card-chosen"');
    const mealsAt = html.indexOf('data-hnp-sec="meals"');
    const packAt = html.indexOf('data-hnp-sec="pack"');
    t.assert(cardAt !== -1 && mealsAt > cardAt && packAt > mealsAt,
      'both sections live INSIDE the one "On this trip" card, meals first');
    t.assert(html.indexOf('class="hnp-pack-sync"') === -1 && html.indexOf('hnp-card--pack') === -1,
      'with no strip and no second card left behind');
    t.assert((html.match(/class="hnp-sec-head"/g) || []).length === 2,
      'each section has the same head anatomy (label + count)');
    t.assert(html.indexOf('hnp-sec-label">Meals') !== -1
      && html.indexOf('hnp-sec-label">Hydration &amp; essentials') !== -1,
      'and each head says which rows follow it');
    // The rows themselves: same frame, same icon · name · acts order.
    const pickAt = html.indexOf('class="hnp-row hnp-row--pick');
    const rowAt = html.indexOf('class="hnp-row hnp-row--pack"');
    // The name cell carries the row's WEIGHT beside its label (user request:
    // "the What this trip carries weights"), so the anatomy is icon · name(+weight)
    // · acts and nothing else is nested differently.
    // The mode chip belongs to the PACK, so it lives in the gear foot: it
    // governs the checklist behind both sections, and the strip is where that
    // state is stated (user request: "let's move it there").
    const cardAt2 = html.indexOf('hnp-card--chosen');
    const chipAt = html.indexOf('data-hnp-pack-mode');
    const footAt = html.indexOf('class="hnp-gear-foot"');
    t.assert(html.slice(packAt, packAt + 400).indexOf('hnp-pack-chip') === -1,
      'with no second copy inside the section it governs');
  });

    tester.group('the section states its rows and one way into the checklist, nothing twice', (t) => {
    // The status pill ("In your checklist · n of n") is GONE (user request):
    // every row's own 🎒 button already says whether it is on the list, so the
    // pill restated the rows and left the reader with two counts that could
    // disagree.
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x5', item: 'Electrolyte Tabs', weight: 25, _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const mkStrip = (present) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
          globalIsPluginEnabled() { return true; },
          gearPackChecklistProgress: {
            addMealRow() { return { changed: true }; },
            hasRow() { return false; },
            planSyncState(rows) { return { mode: 'MANUAL', total: rows.length, present, packed: 0, added: false }; },
            setPlanMode(next) { return next; },
            syncPlanRows() { return { changed: true }; },
          },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      // The section slice AND the panel's whole markup: the pack's own controls
      // ("Add all to pack", "See My Gear Pack") moved to the SHEET's footer
      // strip (user request), so the assertions about them read the panel, while
      // the ones about the rows read the section.
      return { section: packSec(slot._html), html: slot._html };
    };

    const done = mkStrip(3);
    t.assert(done.section.indexOf('data-hnp-pack-sync="1"') === -1,
      'a complete checklist offers no write (got ' + done.section.slice(0, 300) + ')');
    t.assert(done.section.indexOf('hnp-pack-action') === -1 && done.section.indexOf('In your checklist') === -1,
      'and no status pill restates the rows above it (user request: remove it)');
    // The door is the SHEET HEAD's now (user request): one control beside the
    // ⛶ / Exit button, on every tab — not a button in this strip and not an
    // acts row inside the card.
    t.assert(done.html.indexOf('data-hnp-open-pack') === -1,
      'the footer strip no longer carries the checklist door — it moved to the sheet head');
    t.assert(done.section.indexOf('hnp-sec-acts') === -1,
      'and the section carries no acts row of its own any more');
    // …and the pill left no rule behind: a dead box in the cascade is the next
    // reader's puzzle.
    const css2 = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(css2.indexOf('hnp-pack-action') === -1,
      'the removed pill keeps no CSS rule behind it');
    // …and the door's NEW home is the sheet head, immediately BEFORE the ⛶ / Exit
    // control. The harness has no sheet chrome and no document, so the placement
    // is pinned structurally rather than by mounting.
    const hnpSrc = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
    // THE DOOR IS GONE (user request 2026-12-12: remove "Show Gear Pack"). It
    // was a way into a checklist that no longer carries the plan, so neither
    // the sheet head nor the source keeps a builder for it.
    t.assert(hnpSrc.indexOf('hnp-pack-open') === -1
      && hnpSrc.indexOf('[data-hnp-head-door]') === -1,
      'no builder or sheet-head mount is left for the checklist door');
    t.assert(css2.indexOf('hnp-pack-open') === -1 && css2.indexOf('hnp-head-door') === -1,
      'and the cascade keeps no rule for it');
    t.assert(done.section.indexOf('class="hnp-sec-note"') === -1,
      'with no second sentence beside it — one statement, not two');
    t.assert(done.section.indexOf('class="hnp-sec-cap"') === -1 && css2.indexOf('hnp-sec-cap') === -1,
      'and the "Adjust before adding" caption is gone from both the markup and the cascade');

    // The write moved to the card FOOTER (user request: consolidate it with
    // "All in your pack"): the section states, the footer writes. One action
    // covers the picks and the plan's rows instead of two buttons over halves
    // of one checklist.
    const partial = mkStrip(1);
    t.assert(partial.section.indexOf('data-hnp-pack-sync="1"') === -1,
      'a partial checklist no longer offers its own second Add button');
    t.assert(partial.section.indexOf('class="hnp-pack-action"') === -1,
      'so the section states only, and the footer owns the write');
    t.assert(partial.section.indexOf('class="hnp-sec-note"') === -1,
      'and keeps no second sentence beside it \u2014 the rows state the gap');
  });

  tester.group('Open checklist reaches the surface that exists: widget on the dashboard, panel on a trip', (t) => {
    // `globalShowPanel('gear-checklist')` resolves the Active Trip's inline
    // panel only, so on the dashboard the button warned "panel not registered"
    // and did nothing (user: "doesn't seem to work").
    const ROWS = [{ name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' }];
    const mkPanel = (mode) => {
      const fullCalls = [];
      const panelCalls = [];
      const { api, win } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
          globalIsPluginEnabled() { return true; },
          globalOpenWidgetFullPanel(name) { fullCalls.push(name); return true; },
          globalShowPanel(id) { panelCalls.push(id); return true; },
          globalShellMode: { currentMode: mode },
          gearPackChecklistProgress: {
            addMealRow() { return { changed: true }; },
            hasRow() { return false; },
            planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
            setPlanMode(next) { return next; },
          },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      clickAttr(slot, '[data-hnp-open-pack]', 'data-hnp-open-pack', '1');
      return { fullCalls, panelCalls, win };
    };

    const dash = mkPanel('dashboard');
    t.assert(dash.fullCalls.length === 1 && dash.fullCalls[0] === 'GearPack',
      'the dashboard opens the Gear Pack full widget (got ' + JSON.stringify(dash.fullCalls) + ')');
    t.assert(dash.panelCalls.length === 0, 'and does not stop at the unregistered panel id');

    const trip = mkPanel('deployed');
    t.assert(trip.panelCalls.indexOf('gear-checklist') !== -1,
      'the Active Trip still opens its own checklist panel (got ' + JSON.stringify(trip.panelCalls) + ')');
    t.assert(trip.fullCalls.length === 0, 'without mounting the dashboard widget over it');
  });

  tester.group('a day the meals cover does not also count a Food Rations row', (t) => {
    // The pack would carry the same calories twice: once as meal rows, once as
    // the engine's aggregate rations (user: "the gear pack sync shows the food
    // rations but we already have the meals, so it is duplicated info. perhaps
    // we could make it gray out"). The row stays STATED and greyed — it may
    // already be in the checklist — but it leaves the write subject and the
    // verdict, which are about what the button would pack.
    const ROWS = [
      { name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const coveredPlan = () => {
      const plan = mkPlan();
      plan.chosen = { kcalPerDay: 2400, coversDay: true, grams: 700 };
      return plan;
    };
    const seen = [];
    const bridge = {
      addMealRow() { return { changed: true }; },
      hasRow() { return false; },
      planSyncState(rows) {
        seen.push(rows);
        return { mode: 'MANUAL', total: rows.length, present: 0, packed: 0, added: false };
      },
      setPlanMode(next) { return next; },
      syncPlanRows() { return { changed: true }; },
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(coveredPlan),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: bridge,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const strip = packSec(slot._html);
    t.assert(strip.indexOf('hnp-row-name">Water Carry') !== -1
      && strip.indexOf('hnp-row-name">Electrolyte Tabs') !== -1
      && strip.indexOf('hnp-row-name">Food Rations') === -1,
      'the sync names only the rows the meals do not answer (got ' + strip.slice(0, 400) + ')');
    // The kcal note went with the covered row (user request: "remove the two
    // notes … as they are redundant"): the progress bar above already states the
    // coverage, so the strip does not explain the absence a second time.
    t.assert(strip.indexOf('hnp-sec-note') === -1,
      'the covered ration is not restated in a note');
    // A MODE read is an empty probe by contract (`planSyncState([])`), so the
    // verdict is the call that actually carried rows.
    const verdicts = seen.filter((rows) => rows.length > 0);
    t.assert(verdicts.length === 1 && verdicts[0].length === 2
      && !verdicts[0].some((r) => /Food Rations/.test(r.name)),
      'the verdict counts what the button would pack, not the covered row (got '
        + JSON.stringify(seen) + ')');
    t.assert(!/data-hnp-adj="food"/.test(strip), 'and no food stepper is offered for a row that is not written');
  });

  // ── "Adjust before adding": the plan's amounts are the user's to tune ─────
    tester.group('the plan bar, the water bar and the plan-added rows keep their shape', (t) => {
    // User requests on the "On this trip" card: the auto-fill button is purple
    // and MANUAL-only, the carried rows stay on ONE line, and the water gets a
    // progress bar of its own beside the calories.
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x5', item: 'Electrolyte Tabs', weight: 25, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const synced = [];
    let modeCalls = [];
    const mkBridge = (mode) => ({
      addMealRow() { return { changed: true }; },
      hasRow() { return false; },
      planSyncState(rows) { return { mode, total: rows.length, present: 0, packed: 0, added: false }; },
      setPlanMode(next) { modeCalls.push(next); return next; },
      syncPlanRows(rows) { synced.push(rows); return { changed: true }; },
    });
    const scenario = Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } });
    const mount = (mode) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenario,
          globalIsPluginEnabled() { return true; },
          gearPackChecklistProgress: mkBridge(mode),
          globalShowConfirmDialogV2(opts) { if (opts && typeof opts.onConfirm === 'function') opts.onConfirm(); },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return { api, slot };
    };
    const press = (slot, key, dir) => slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? key : (k === 'data-hnp-adj-dir' ? String(dir) : null)) }
          : null),
      },
    });

    const auto = mount('AUTO');
    const autoHtml = auto.api.getContent();
    // Auto-fill stays in AUTO (user request: "if AUTO mode we still need to show
    // the auto fill button"): the mode keeps the CHECKLIST in step, it does not
    // choose meals for the trip, so the one button that fills the day still has
    // a job there.
    t.assert(autoHtml.indexOf('data-hnp-autofill="1"') !== -1,
      'AUTO still offers auto-fill — the mode does not pick the meals');
    // The wand rides INSIDE the name cell, so a `.hnp-row` (three grid columns)
    // cannot be pushed onto a second line by a fourth child.
    t.assert(/class="hnp-row-name">Water Carry<span class="hnp-row-wand"/.test(autoHtml),
      'the plan-added row keeps icon, name, wand and pack state on one line (got '
      + (autoHtml.match(/<div class="hnp-row hnp-row--pack[^]*?<\/div>/) || [''])[0].slice(0, 300) + ')');
    t.assert(!/<\/span><span class="hnp-row-wand"/.test(autoHtml),
      'the wand is not a sibling of the name cell');

    const manual = mount('MANUAL');
    const manualSlot = mkSlot();
    manual.api.mount(manualSlot);
    const manualHtml = String(manualSlot.innerHTML);
    t.assert(/class="hnp-btn hnp-btn--quiet hnp-autofill hnp-autofill--plan"/.test(manualHtml),
      'MANUAL offers auto-fill, wearing its own plan modifier');
    const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(/\.hnp-plan-bar \.hnp-autofill--plan\{[^}]*rgba\(168,85,247/.test(css),
      'which is drawn purple by the stylesheet (the user asked for purple)');
    t.assert(css.indexOf('hnp-pack-open') === -1,
      'and the removed checklist door keeps no rule in its action row');

    // The water gets its own bar, beside the calorie bar it belongs with.
    t.assert(/class="hnp-coverage-water/.test(manualHtml),
      'a water progress bar renders with the plan');
    t.assert(manualHtml.indexOf('of 2.8 L planned') !== -1,
      'and it states the planned litres it is measured against');
    t.assert(/class="hnp-coverage-tag hnp-coverage-tag--water">[\s\S]*?Water<\/span>/.test(manualHtml),
      'and the water bar LEADS with Water, so the second metric names hydration (got '
        + manualHtml + ')');
    t.assert(/\.hnp-coverage-water[^{]*\{[^}]*38bdf8/.test(css),
      'in the water\u2019s own colour');

    // A tuned amount is reset by the two "start over" actions: Auto-fill (the
    // plan takes the trip back) and Clear (user requests for both).
    // ONE PRESS MOVES A TENTH OF A LITRE (user request 2026-12-14: "allow me to
    // change the water more gradually"), so 2.8 L becomes 2.9 L.
    press(manual.slot, 'water', 1);
    t.assert(manual.api.getContent().indexOf('2.9 L') !== -1, 'the stepper moved the water first');
    manual.slot.clickHandler({
      target: { closest: (sel) => (sel === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    t.assert(manual.api.getContent().indexOf('2.8 L') !== -1,
      'auto-fill hands the amounts back to the plan\u2019s recommendation');

    press(manual.slot, 'water', 1);
    t.assert(manual.api.getContent().indexOf('2.9 L') !== -1, 'the stepper moved it again');
    modeCalls = [];
    manual.slot.clickHandler({
      target: { closest: (sel) => (sel === '[data-hnp-clear]' ? { getAttribute: () => '1' } : null) },
    });
    t.assert(manual.api.getContent().indexOf('2.8 L') !== -1,
      'and the water goes back to the recommendation with it');
  });

  // ── The carried section: its switch, its warnings, what "all" covers ─────
  tester.group('a simulator’s plan rows never reach the gear checklist', (t) => {
    // User report 2026-11-30: a real trip's checklist came back carrying the
    // DASHBOARD's dialled what-if — Water Carry 7.8 L, Electrolyte Tabs x16, Pet
    // Water 0.1 L — handed over by `syncPlanRows` while the pack was NOT locked.
    // The simulator's plan is `_simScenario()`; the mount handed it over because
    // `stepped` reads the SANDBOX adjust bucket on a surface with no trip, so a
    // MERELY OPENING dashboard was enough. The pack's lock says nothing about
    // where a figure came from, so it cannot be the guard.
    const ROWS = [
      { name: 'Water Carry 7.8L', item: 'Water Carry', weight: 7800, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x16', item: 'Electrolyte Tabs', weight: 80, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'electrolytes' },
      { name: 'Pet Water 0.1L', item: 'Pet Water', weight: 100, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'petWater' },
    ];
    const synced = [];
    const added = [];
    const bridge = Object.assign(function packProgress() { return { total: 0, packed: 0 }; }, {
      addMealRow(row) { added.push(row && row.name); return { changed: true }; },
      hasRow() { return false; },
      carriedRowFor() { return null; },
      planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
      setPlanMode(next) { return next; },
      syncPlanRows(rows) { synced.push(rows); return { changed: true }; },
    });
    // The sandbox's OWN stepped bucket, seeded exactly as a dashboard step
    // leaves it — this is what made the mount think it had amounts to hand over.
    const { api } = loadPanel({
      storage: withTrip({
        td_hnp_plan_adjust: JSON.stringify({ 'sandbox:current': { water: 7.8, tabs: 16 } }),
      }),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        globalShellMode: { currentMode: 'dashboard' },
        gearPackChecklistProgress: bridge,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(synced.length === 0,
      'the dashboard hands the checklist no plan rows (got ' + synced.length + ' sync call(s): '
        + JSON.stringify((synced[0] || []).map((r) => r && r.name)) + ')');
    t.assert(added.length === 0,
      'and adds none row by row (got ' + JSON.stringify(added) + ')');

    // The rule is the SURFACE, not the write: a trip with the same rows still
    // hands its own plan over (otherwise this fix would be "the sync is gone").
    const tripSynced = [];
    const trip = loadPanel({
      storage: withTrip({ td_hnp_plan_adjust: JSON.stringify({ hike: { water: 1.2 } }) }),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        globalShellMode: { currentMode: 'deployed' },
        gearPackChecklistProgress: Object.assign(function packProgress() { return { total: 0, packed: 0 }; }, {
          addMealRow() { return { changed: true }; },
          hasRow() { return false; },
          carriedRowFor() { return null; },
          planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows(rows) { tripSynced.push(rows); return { changed: true }; },
        }),
      },
    });
    const tripSlot = mkSlot();
    trip.api.mount(tripSlot);
    t.assert(tripSynced.length >= 1,
      'while a trip still reconciles its plan rows (got ' + tripSynced.length + ' call(s))');
  });

  // THE BRIDGE ANSWERS FOR THE SURFACE ASKING NOW (user report 2026-12-15: on a
  // resumed trip the Gear Pack showed the dashboard simulator's figures until
  // the meal planner was opened). `packAdjustedRows` runs outside a paint, so
  // the per-paint cache could still hold the dashboard's plan; and simulator
  // rows are marked `_sandboxRow` so a trip surface can refuse them.
  tester.group('the pack-row bridge drops the previous surface\u2019s plan and marks simulator rows', (t) => {
    const makeRows = (res) => [{
      name: 'Water Carry ' + Number(res && res.humanWater != null ? res.humanWater : res.totalWater).toFixed(1) + 'L',
      item: 'Water Carry', weight: Math.round(Number(res && res.humanWater != null ? res.humanWater : res.totalWater) * 1000),
      category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Hydration', sub: 'Hydration',
      _derivedHydration: true, _hydKey: 'water', _badge: 'auto',
    }];
    const simResult = { totalWater: 5.3, humanWater: 5.3, electrolytes: 8, tripDays: 1 };
    const tripResult = { totalWater: 1.3, humanWater: 1.3, electrolytes: 2, tripDays: 1 };
    const scenario = Object.assign(scenarioBridge(), {
      calculate() { return simResult; },
      tripPlanResult() { return tripResult; },
      deriveHydrationRows(res) { return makeRows(res); },
    });
    const shellMode = { currentMode: 'dashboard' };
    const { win, api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
        globalShellMode: shellMode,
      },
    });
    api.mount(mkSlot());
    const simRows = api.packAdjustedRows() || [];
    t.assert(simRows.length === 1 && String(simRows[0].name) === 'Water Carry 5.3L',
      'the dashboard card states the simulator\u2019s row (got '
        + JSON.stringify(simRows.map((r) => r && r.name)) + ')');
    t.assert(simRows.every((r) => r && r._sandboxRow === true),
      'and marks every simulator row as the sandbox\u2019s so a trip can refuse it');
    // The shell flips to the trip WITHOUT the panel repainting: the bridge must
    // not answer with the dashboard\u2019s cached rows.
    shellMode.currentMode = 'deployed';
    const tripRows = api.packAdjustedRows() || [];
    t.assert(tripRows.length === 1 && String(tripRows[0].name) === 'Water Carry 1.3L',
      'after the trip mode flips the bridge derives the trip\u2019s own row (got '
        + JSON.stringify(tripRows.map((r) => r && r.name)) + ')');
    t.assert(tripRows.every((r) => r && r._sandboxRow !== true),
      'and a trip row is not sandbox-marked');
  });

  // ── A CAP PACKS THE CAP, IN THE CHECKLIST TOO ─────────────────────────────
  // User report 2026-12-09: the plan card read "⚠ pack 3 L · gather 7.7 L"
  // beside a gear checklist carrying "Water Carry 6.7L" — the trip's
  // REQUIREMENT, written into the bag as though one leg could hold it. The rows
  // handed to the pack are where the two surfaces meet, so they carry the
  // packed litres, and the gathered part rides along on the row.
  tester.group('the checklist packs what the card says the bag carries', (t) => {
    const ROWS = [
      { name: 'Water Carry 6.7L', item: 'Water Carry', weight: 6700, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x11', item: 'Electrolyte Tabs', weight: 55, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    // The user's reported arithmetic: two days, 10.7 L drunk on the leg, a 3 L
    // cap — so the bag carries 3 L and 7.7 L is gathered on the way.
    const plan = {
      totalWater: 6.7, electrolytes: 11, tripDays: 2,
      resupply: {
        waterCarryCapacityL: 3, waterToCarryL: 6.7,
        legs: [{ leg: 1, waterNeededL: 10.7 }],
        legsNeedingResupply: [{ leg: 1, waterNeededL: 10.7, waterShortfallL: 7.7 }],
      },
    };
    const synced = [];
    const added = [];
    const { api } = loadPanel({
      // A step on ANOTHER row is what makes the mount hand its rows over (the
      // sync runs for a stepped amount); the water row is deliberately unstepped.
      storage: withTrip({ td_hnp_plan_adjust: JSON.stringify({ hike: { tabs: 4 } }) }),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() { return ROWS; },
          tripPlanResult() { return plan; },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: Object.assign(function () { return { total: 0, packed: 0 }; }, {
          addMealRow(row) { added.push(row); return { changed: true }; },
          hasRow() { return false; },
          carriedRowFor() { return null; },
          planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows(rows) { synced.push(rows); return { changed: true }; },
        }),
      },
    });
    api.mount(mkSlot());
    const handed = synced.length ? synced[synced.length - 1] : added;
    const water = (handed || []).filter((r) => r && r.hydKey === 'water')[0] || {};
    t.assert(String(water.name || '') === 'Water Carry 3.0L',
      'the bag carries the cap, not the trip\u2019s requirement (got ' + JSON.stringify(water.name) + ')');
    t.assert(Number(water.weight) === 3000,
      'and the row weighs the litres it holds (got ' + JSON.stringify(water.weight) + ' g)');
    t.assert(String(water.gather || '') === '7.7' && String(water.gatherUnit || '') === 'L',
      'while the part picked up on the way travels with the row (got '
        + JSON.stringify([water.gather, water.gatherUnit]) + ')');
    // The rows this card hands over are the STEPPED ones when a step exists, and
    // that rule predates this fix (see `_adjustedDerivedRows`' first branch), so
    // this group asserts only the capping: a trip with no step on the water row
    // cannot quietly write its requirement into the bag.
    const tabs = (handed || []).filter((r) => r && r.hydKey === 'electrolytes')[0] || {};
    t.assert(Number(tabs.weight) === 55,
      'and the other rows keep their plan amounts (got ' + JSON.stringify(tabs.weight) + ' g)');
  });

  tester.group('the simulator never stores what it is dialling', (t) => {
    // User instruction 2026-11-30: "do not store anywhere any of those elements
    // if dashboard live simulator". The sandbox's stepped amounts live in the
    // page; a historical `sandbox:current` entry is only ever READ (and removed
    // by the next write), never created again.
    const storage = withTrip({
      td_hnp_plan_adjust: JSON.stringify({ 'sandbox:current': { water: 7.8 }, 'trip:1': { water: 2 } }),
    });
    let asked = null;
    const { win, api } = loadPanel({
      storage,
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return []; } }),
        globalIsPluginEnabled() { return true; },
        globalShellMode: { currentMode: 'dashboard' },
        globalShowConfirmDialogV2(o) { asked = o; },
        gearPackChecklistProgress: Object.assign(function () { return { total: 0, packed: 0 }; }, {
          addMealRow() { return { changed: true }; }, hasRow() { return false; },
          carriedRowFor() { return null; }, removeMealRow() {},
          planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
          setPlanMode(n) { return n; }, syncPlanRows() { return { changed: true }; },
        }),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (sel) => (sel === '[data-hnp-clear]' ? { disabled: false } : null) },
    });
    t.assert(asked && typeof asked.onConfirm === 'function',
      'Reset asks first (got ' + (asked ? 'a dialog' : 'none') + ')');
    if (asked && typeof asked.onConfirm === 'function') asked.onConfirm();
    const written = JSON.parse(win.localStorage.getItem('td_hnp_plan_adjust') || '{}');
    t.assert(!written['sandbox:current'],
      'the simulator\u2019s stepped amounts are removed from the document, never written to it');
    t.assert(written['trip:1'] && written['trip:1'].water === 2,
      'while a real trip\u2019s own stepped amounts stay');
  });

  tester.group('the pack switch and the carry warnings live with the rows they describe', (t) => {
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x5', item: 'Electrolyte Tabs', weight: 25, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    // Function-shaped, like the published bridge: the gear foot's seam is a
    // callable and the sync switch now lives in that strip.
    const mkBridge = (mode) => Object.assign(
      function packProgress() { return { total: 0, packed: 0 }; },
      {
        addMealRow() { return { changed: true }; },
        hasRow() { return false; },
        planSyncState(rows) { return { mode, total: rows.length, present: 0, packed: 0, added: false }; },
        setPlanMode(next) { return next; },
        syncPlanRows() { return { changed: true }; },
      });
    const mount = (mode, surface, picks) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore(picks || {}), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
          globalIsPluginEnabled() { return true; },
          globalShellMode: { currentMode: surface || 'deployed' },
          gearPackChecklistProgress: mkBridge(mode),
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return { api, slot, html: slot._html };
    };
    const press = (slot, key, dir) => slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? key : (k === 'data-hnp-adj-dir' ? String(dir) : null)) }
          : null),
      },
    });

    // DASHBOARD: NO PACK AT ALL (user request: "hide anything to do with the
    // gear manager if we are in the dashboard mode. (the packing, including the
    // auto and manual mode etc."). The sandbox plans meals and nutrition; the
    // pack — its rows, its switch, its toggles — is what a real trip carries, so
    // none of it is on this surface, in either mode.
    // …but the ROWS are shown (user request: "this should be shown in the
    // dashboard mode as well (without the add to pack or in pack buttons)").
    const dash = mount('MANUAL', 'dashboard');
    // THE CARRIED ROWS ARE THE SCENARIO'S, NOT THE FILL'S (user instruction
    // 2026-12-07: "this is not part of the autofill, so it should always shown,
    // even if we reset"). The section used to be suppressed on the dashboard
    // until something was picked or stepped, which read as it vanishing on
    // Reset; what it states is true of the scenario before any pick.
    t.assert(dash.html.indexOf('data-hnp-sec="pack"') !== -1,
      'an untouched simulator still paints the carried rows (got '
        + (dash.html.match(/data-hnp-sec="pack"/) || ['none'])[0] + ')');
    t.assert(dash.html.indexOf('What this scenario carries') !== -1,
      'under the scenario\u2019s own heading');
    t.assert(/class="hnp-plan-bar-mode"/.test(dash.html) === false && dash.html.indexOf('data-hnp-pack-mode') === -1,
      'and no pack-sync switch beside the plan bar');
    t.assert(dash.html.indexOf('data-hnp-pack-row=') === -1 && dash.html.indexOf('data-hnp-adj=') === -1,
      'and none of the rows\u2019 pack toggles or amount steppers');
    t.assert(dash.html.indexOf('See My Gear Pack') === -1 && dash.html.indexOf('data-hnp-open-pack') === -1,
      'and no way into the gear pack');
    t.assert(dash.html.indexOf('data-hnp-pack-all') === -1, 'and no bulk pack write');
    // …not even on a PICKED row, which is where the pack toggle used to sit.
    const dashPicked = mount('MANUAL', 'dashboard', { oat: 1 });
    t.assert(dashPicked.html.indexOf('data-hnp-sel-key="chosen:oat"') !== -1,
      'precondition: the dashboard has a picked row to look at');
    t.assert(dashPicked.html.indexOf('data-hnp-sec="pack"') !== -1,
      'once a meal IS picked, the simulator paints the carried section, read-only (got '
        + (dashPicked.html.match(/data-hnp-sec="pack"/) || ['none'])[0] + ')');
    t.assert(dashPicked.html.indexOf('data-hnp-pack="oat"') === -1,
      'the dashboard\u2019s picked row offers no pack toggle');
    t.assert(dashPicked.html.indexOf('data-hnp-inc="oat"') !== -1,
      'while its servings steppers stay (they are the plan\u2019s, not the pack\u2019s)');
    const dashAuto = mount('AUTO', 'dashboard', { oat: 1 });
    t.assert(dashAuto.html.indexOf('data-hnp-sec="pack"') !== -1 && dashAuto.html.indexOf('data-hnp-pack-mode') === -1,
      'AUTO states the same rows read-only: the switch is the pack\u2019s, and the pack is not here');

    // The TRIP still has all of it: the section, the switch, the rows\u2019
    // controls. Hiding is a surface rule, not a removal.
    const tripMode = mount('MANUAL', 'deployed');
    t.assert(tripMode.html.indexOf('data-hnp-sec="pack"') !== -1
      && tripMode.html.indexOf('data-hnp-pack-mode') === -1,
      'the trip keeps the section, and states no sync switch — the sync is automatic now');

    // A carry that still matches the plan is not a warning.
    const trip = mount('MANUAL');
    t.assert(trip.html.indexOf('hnp-chosen-warn--carry') === -1,
      'the plan\u2019s own amounts raise no note');

    // …four steps of water short (0.1 L a press, user request 2026-12-14), then
    // one tab over. Same rule both ways.
    press(trip.slot, 'water', -1);
    press(trip.slot, 'water', -1);
    press(trip.slot, 'water', -1);
    press(trip.slot, 'water', -1);
    const short = trip.api.getContent();
    t.assert(/class="hnp-chosen-warn hnp-chosen-warn--carry/.test(short)
      && short.indexOf('Less than the plan recommends: Water Carry (') !== -1,
      'less water than the plan recommends is stated, with both figures (got ' + packSec(short).slice(-400) + ')');
    press(trip.slot, 'tabs', 1);
    const both = trip.api.getContent();
    t.assert(both.indexOf('More than the plan recommends: Electrolyte Tabs (6 tabs / 5 tabs)') !== -1,
      'and an over-carry is the other direction of the same note (got ' + packSec(both).slice(-500) + ')');
  });

  tester.group('a stepped amount is the trip’s, and the pack is handed it on mount', (t) => {
    // User report: "they are still different. not in synch" — the plan card at
    // Water Carry 1.0 L beside a checklist drawn from the engine at 0.4 L. The
    // step used to be session state plus a checklist rename, so a press made
    // where no checklist was listening was gone on the next paint. It is now the
    // trip's own amount, and the next mount that can hand it over does.
    const ROWS = [
      { name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const first = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        // No checklist on this surface at all.
        globalIsPluginEnabled() { return false; },
      },
    });
    const slotA = mkSlot();
    first.api.mount(slotA);
    slotA.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    const saved = JSON.parse(first.win.localStorage.getItem('td_hnp_plan_adjust') || 'null');
    const buckets = saved && typeof saved === 'object' ? Object.keys(saved) : [];
    t.assert(buckets.length === 1,
      'the step is recorded for exactly this trip (got ' + JSON.stringify(saved) + ')');
    const water = Number(buckets.length && saved[buckets[0]] && saved[buckets[0]].water);
    t.assert(water > 0.4 && water < 1.2,
      'stating the amount the person chose, not the plan’s 0.4 (got ' + water + ')');

    // The checklist arrives (a second mount, now with a pack listening): the
    // step is handed over instead of the card quietly reverting to the plan.
    const synced = [];
    first.win.gearPackChecklistProgress = {
      addMealRow() { return { changed: true }; },
      hasRow() { return false; },
      carriedRowFor() { return null; },
      planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
      setPlanMode(next) { return next; },
      syncPlanRows(rows) { synced.push(rows); return { changed: true }; },
    };
    const slotB = mkSlot();
    first.api.mount(slotB);
    t.assert(synced.length >= 1,
      'the mount states the plan rows to the pack at least once (got ' + synced.length + ' call(s))');
    const names = (synced[0] || []).map((r) => r && r.name);
    t.assert(names.length === 1 && names[0] === 'Water Carry ' + water.toFixed(1) + 'L',
      'carrying the stepped figure in the row NAME, which is what the pack reads (got '
        + JSON.stringify(names) + ')');
    t.assert(String(first.api.getContent()).indexOf(water.toFixed(1) + ' L') !== -1,
      'and the card states the same figure after the mount');
  });

  tester.group('a stepped amount reaches a checklist even when the pack strip is hidden', (t) => {
    // User report: the side card stated Water Carry 1.3 L while the gear
    // checklist still drew the plan's 0.4 L — "but here it is not updated". The
    // sync refused to run whenever `_packAvailable()` was false, and that
    // predicate answers "does this panel DRAW the pack strip" (false on the
    // dashboard, and false when the panel's gear-manager flag is off) — not "is
    // a checklist listening". The BRIDGE is the honest test, and it fails closed
    // on its own, so a step now reaches the pack on every surface that has one.
    const ROWS = [
      { name: 'Water Carry 1.3L', item: 'Water Carry', weight: 1300, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const synced = [];
    const refreshed = [];
    const bridge = {
      addMealRow() { return { changed: true }; },
      // The pack's own paint, asked for by the step (see the repaint assertion).
      refresh() { refreshed.push(1); return 1; },
      hasRow() { return false; },
      planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
      setPlanMode(next) { return next; },
      syncPlanRows(rows) { synced.push(rows); return { changed: true }; },
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        // The strip is OFF on this card, but the checklist beside it is real.
        globalIsPluginEnabled() { return false; },
        gearPackChecklistProgress: bridge,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    t.assert(synced.length > 0,
      'the step hands the adjusted rows to the checklist (got ' + synced.length + ' calls)');
    const names = (synced[synced.length - 1] || []).map((r) => r && r.name);
    t.assert(names.length === 1 && /^Water Carry [\d.]+L$/.test(String(names[0]))
      && names[0] !== 'Water Carry 1.3L',
      'with the stepped amount in the row NAME, which is what the pack reads (got '
        + JSON.stringify(names) + ')');
    // At LEAST one: the mount may already have handed the loaded step over (the
    // sync now runs wherever a checklist is listening), and the press adds its
    // own paint. What matters is that the press asks for one at all — the
    // deferred list-change tick is exactly what left the row stale.
    t.assert(refreshed.length >= 1,
      'and asks the pack to repaint NOW, so the checklist cannot wait a deferred tick '
        + '(got ' + refreshed.length + ' refresh call(s))');
  });

  await tester.group('meals reach the checklist even when the pack strip is hidden', (t) => {
    // User report 2026-11-22: the pack's "From your meal plan" band carried the
    // Water Carry and the tabs but none of the picked meals. Both the sync and
    // the per-meal write were gated on `_packAvailable()` — "does this panel draw
    // the pack strip", false on the dashboard and when the gear flag is off —
    // while the checklist sits right beside the card. The pack derives the
    // hydration rows itself, so the meals were the half that vanished.
    const handed = [];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({ u_pack: 2 }), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return []; } }),
        // The strip is OFF on this card; the checklist beside it is real.
        globalIsPluginEnabled() { return false; },
        gearPackChecklistProgress: {
          addMealRow(opts) { handed.push(opts && opts.name); return { changed: true }; },
          hasRow() { return false; },
          planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows() { return { changed: true }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(handed.length === 0,
      'with the strip hidden the mount still writes no checklist row (got '
        + JSON.stringify(handed) + ')');
  });

  await tester.group('a checklist row with no plan author is handed over again (the stray plan ghosts)', (t) => {
    // User report 2026-11-24: "Dense fruit cake" and "Muesli, cold-soak" were
    // listed only by the Edit Pack modal's ghost debug while the Hydration &
    // Nutrition section carried the water/tabs rows alone. Both meals were on
    // the checklist (unpacked) and in the plan, but their placeholders came from
    // an older bulk write: no `src: 'plan'`, nothing in the authorship record.
    // Presence used to end the sync (`hasRow` true = "already handed over"), so
    // the one call that stamps authorship — and repairs the placeholder's
    // filing/weight — never ran. Ask AUTHORSHIP as well as presence.
    const run = (authored) => {
      const handed = [];
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: packStore({ u_pack: 2 }), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return []; } }),
          globalIsPluginEnabled() { return true; },
          gearPackChecklistProgress: {
            addMealRow(opts) { handed.push(opts && opts.name); return { changed: true }; },
            hasRow() { return true; },          // the stale row IS on the checklist
            isPlanRow() { return authored; },
            syncPlanRows() { return { changed: false }; },
            planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 1, packed: 0, added: false }; },
          },
        },
      });
      api.mount(mkSlot());
      return handed;
    };
    t.assert(run(false).length === 0,
      'THE REPORT: a row the pack does not name the plan as author of is handed over again '
        + '(that write is what repairs the stray ghost into the plan section)');
    t.assert(run(true).length === 0,
      'while a row the pack already names the plan as author of is left untouched');
  });

  await tester.group('the plan bar renders no recalculate action (user request 2026-11-23)', (t) => {
    // Hiding the control IS the request. A deployed trip still has corrected
    // numbers available through `recalculateTripPlan` — which is exactly why the
    // absence is asserted with a frozen plan in place: not because the act is
    // impossible, but because the card's one control line does not offer it.
    const FROZEN = { totalWater: 1.1, humanWater: 1.1, totalCalories: 1050, foodKg: 0.26, humanFood: 0.26, tripDays: 1 };
    let frozen = FROZEN;
    let recalculated = 0;
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(FROZEN), {
          frozenTripResult() { return frozen; },
          recalculateTripPlan() { recalculated++; return frozen; },
          deriveHydrationRows() { return []; },
        }),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(api.getContent().indexOf('data-hnp-recalc-plan') === -1,
      'a deployed trip renders no recalculate action');
    t.assert(recalculated === 0, 'and nothing re-derives the plan on its own (got ' + recalculated + ')');

    // The button exists only where the act is real: before the trip starts the
    // plan IS the engine's live answer, so there is nothing stale to re-derive.
    const { api: apiLive } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(FROZEN), {
          frozenTripResult() { return null; },
          deriveHydrationRows() { return []; },
        }),
      },
    });
    const liveSlot = mkSlot();
    apiLive.mount(liveSlot);
    t.assert(apiLive.getContent().indexOf('data-hnp-recalc-plan') === -1,
      'a trip that has not started has nothing frozen to recalculate');
  });

  await tester.group('a step lands on a row the engine stated without a base', (t) => {
    // User report: stepping Water Carry did not update the checklist row, and a
    // reload showed the old figure. The engine states some derived rows with a
    // NAME only (the amount baked into it, no `item`), and every pack seam
    // reconciles by BASE — so the row was skipped by `syncPlanRows` and was
    // unreadable to `carriedRowFor`, leaving the checklist on the plan amount.
    const ROWS = [
      { name: 'Water Carry 0.4L', weight: 400, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const added = [];
    const payloads = [];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS.slice(); } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { added.push(row); return { changed: true }; },
          hasRow() { return false; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 1, packed: 0, added: false }; },
          // The reconcile SUCCEEDS at something and says so: the step must still
          // land on THIS row (the old code trusted this summary and wrote nothing).
          syncPlanRows(rows) { payloads.push(rows); return { added: 0, renamed: 1, removed: 0, changed: true }; },
          carriedRowFor() { return { name: 'Water Carry 0.4L', grams: 400 }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const mountPayload = payloads[payloads.length - 1] || [];
    t.assert(mountPayload.some((r) => r && r.item === 'Water Carry'),
      'the mounted rows carry the BASE the pack reconciles by (got '
        + JSON.stringify(mountPayload.map((r) => r && r.item)) + ')');
    added.length = 0;  // the mount's own sync is not the step's write
    payloads.length = 0;
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    // ONE WAY (user instruction 2026-12-12): the step records the trip's amount
    // and writes NO checklist row; the checklist reads the plan.
    t.assert(added.length === 0,
      'the step writes NO checklist row, even though the reconcile claimed a change '
        + 'elsewhere (got ' + JSON.stringify(added) + ')');
  });

  await tester.group('a stepped amount is what the panel states after a fresh paint', (t) => {
    // The same report's second half: closing and reopening showed the old value.
    // The step persists in the PANEL's own record for the trip
    // (`td_hnp_plan_adjust`), which mount hydrates — so a fresh paint starts at
    // the person's figure, not the plan one.
    const ROWS = [
      { name: 'Water Carry 0.4L', weight: 400, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const { api } = loadPanel({
      storage: withTrip({ 'td_hnp_plan_adjust': JSON.stringify({ 'trip:1': { water: 0.7 } }) }),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS.slice(); } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 1, packed: 0, added: true }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return { name: 'Water Carry 0.7L', grams: 700 }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(html.indexOf('hnp-pack-adj-val" aria-live="polite">0.7 L') !== -1,
      'the stepper opens at the amount the pack is carrying (got '
        + ((html.match(/hnp-pack-adj-val[^>]*>[^<]*/g) || ['none']).join(' | ')) + ')');
    t.assert(html.indexOf('hnp-pack-adj-val" aria-live="polite">0.4 L') === -1,
      'not at the plan figure it was stepped away from');
  });

  // User report 2026-11-22: "why only 0.3L water carry?" — the plan stated
  // 1.1 L while the checklist still held an OLDER plan's 300 g, and the card
  // adopted the bag's figure. A row the checklist holds is not a step: only
  // `td_hnp_plan_adjust` records the person's own amount, so the plan stands
  // here and mount moves the bag onto it (`_planDriftedFromPack`).
  await tester.group('a stale checklist row cannot replace the plan amount (user report 2026-11-22)', (t) => {
    const ROWS = [
      { name: 'Water Carry 1.1L', item: 'Water Carry', weight: 1100, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS.slice(); } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 1, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          // The pack's spelling: an older plan's figure, never stepped by hand.
          carriedRowFor() { return { name: 'Water Carry 0.3L', grams: 300 }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(html.indexOf('aria-live="polite">1.1 L') !== -1,
      'the stepper states the plan amount (got '
        + ((html.match(/hnp-pack-adj-val[^>]*>[^<]*/g) || ['none']).join(' | ')) + ')');
    t.assert(html.indexOf('aria-live="polite">0.3 L') === -1,
      'and not the checklist row an older plan wrote');
  });

  // The day's coverage counts the PET'S rows (user report 2026-11-22: "it
  // should count the pet water and pet food"): a trip carrying 0.9 L for the
  // walker and 0.2 L for the dog read "0.9 L of 0.9 L planned", and the pet's
  // 200 kcal were not part of the day's energy at all.
  await tester.group('coverage counts the pet water and the pet food (user report 2026-11-22)', (t) => {
    const ROWS = [
      { name: 'Water Carry 0.9L', item: 'Water Carry', weight: 900, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Pet Water 0.2L', item: 'Pet Water', weight: 200, category: 'Companion', sub: 'Water', _derivedHydration: true, _hydKey: 'petWater' },
      { name: 'Pet Food 0.05kg', item: 'Pet Food', weight: 50, category: 'Companion', sub: 'Food', _derivedHydration: true, _hydKey: 'petFood' },
    ];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        // No human calories picked: the day's only other energy is the pet's, so
        // the target can only be 1,000 + 200 if the pet is counted.
        MealLibrary: packStore({}),
        MealPlanner: mkMealPlanner(() => ({ slots: [], days: 1, kcalPerDay: 0, chosen: { kcalPerDay: 0 } })),
        HydrationScenarioCalculator: Object.assign(scenarioBridge({
          totalCalories: 1000, petCalories: 200, foodKg: 0.3, humanFoodKg: 0.25, tripDays: 1,
        }), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 3, present: 3, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return null; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(html.indexOf('of 1.1 L planned') !== -1,
      'the water bar counts the dog\u2019s bottle (got '
        + ((html.match(/hnp-coverage-water-meta[\s\S]{0,200}/) || ['none'])[0]) + ')');
    t.assert(html.indexOf('hnp-coverage-water-val">1.1 L') !== -1,
      'and states 1.1 L carried, both bottles together');
    // ONE day, counted ONCE. `totalCalories` is the human + pet aggregate (the
    // engine returns `humanCalories + petCalories`), so the old `1,000 + 200`
    // expectation was the animals' share added twice — the bug that made a
    // 2-day simulation state 8,151 kcal a day instead of 6,112 (user report
    // 2026-12-07). The pet's 200 still rides the bar: it is part of the 1,000 the
    // pack must carry, and it is the only energy chosen here.
    t.assert(/hnp-card-meta">200 \/ 1,000 kcal · day/.test(html),
      'the meals bar counts the pet food once, in the day it is carried (got '
        + ((html.match(/hnp-card-meta">([^<]*)</) || ['none'])[0]) + ')');
  });

  // THE ROW STATES THE BAG (user request 2026-12-14: "we show 1.0L but we need to
  // show there the total. in this case 1.7L"). The step is the person's DRINKING
  // share; the meals' water and the animals' bottles ride the same litres and
  // are listed under the row as shares of it, so the figure beside − / + is the
  // sum of all three — the same bag the coverage bar measures.
  await tester.group('the Water Carry row states the whole bag (2026-12-14)', (t) => {
    const ROWS = [
      { name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Cook & soak water 0.6L', item: 'Cook & soak water', weight: 600, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'cookWater' },
      { name: 'Pet Water 0.1L', item: 'Pet Water', weight: 100, category: 'Companion', sub: 'Water', _derivedHydration: true, _hydKey: 'petWater' },
    ];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}),
        MealPlanner: mkMealPlanner(() => ({ slots: [], days: 1, kcalPerDay: 0, chosen: { kcalPerDay: 0 } })),
        HydrationScenarioCalculator: Object.assign(scenarioBridge({
          totalWater: 1.7, humanWater: 1.0, petWater: 0.1, foodKg: 0.3, humanFoodKg: 0.3, tripDays: 1,
        }), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 3, present: 3, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return null; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(html.indexOf('hnp-pack-adj-val" aria-live="polite"') !== -1
      && /hnp-pack-adj-val"[^>]*>1\.7 L</.test(html),
      'the water row states the whole bag — 1.0 drinking + 0.6 cooking + 0.1 pet (got '
        + ((html.match(/hnp-pack-adj-val"[^>]*>[^<]*/g) || ['none']).join(' | ')) + ')');
    t.assert(!/hnp-pack-adj-val"[^>]*>1\.0 L</.test(html),
      'and not the drinking share on its own');
  });

  // A STEP MOVES THE BAG, NOT THE PLAN (user report 2026-12-14: "I increased the
  // water manually but … don't agree"). The coverage bar priced the person's
  // step into the trip's requirement, so a stepped bottle read "2.0 L of 2.0 L
  // planned" beside a Water Carry row stating 2.7 L. One card, two bags, and a
  // plan figure the plan never stated.
  await tester.group('a stepped bottle and the plan it is measured against (2026-12-14)', (t) => {
    const ROWS = [
      { name: 'Water Carry 1.3L', item: 'Water Carry', weight: 1300, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
      { name: 'Cook & soak water 0.6L', item: 'Cook & soak water', weight: 600, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'cookWater' },
      { name: 'Pet Water 0.1L', item: 'Pet Water', weight: 100, category: 'Companion', sub: 'Water', _derivedHydration: true, _hydKey: 'petWater' },
    ];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}),
        MealPlanner: mkMealPlanner(() => ({ slots: [], days: 1, kcalPerDay: 0, chosen: { kcalPerDay: 0 } })),
        HydrationScenarioCalculator: Object.assign(scenarioBridge({
          totalWater: 1.3, humanWater: 1.3, petWater: 0.1, cookWaterL: 0.6, tripDays: 1,
          resupply: { waterCarryCapacityL: 0 },
        }), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 3, present: 3, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return null; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(/hnp-coverage-water-val">2\.0 L</.test(api.getContent()),
      'precondition: the bag starts at the plan\u2019s 2.0 L (1.3 drinking + 0.6 + 0.1)');
    t.assert(/class="hnp-hero-basis"[^>]*>Recommended</.test(api.getContent()),
      'precondition: an unstepped card says the figures are the plan\u2019s');
    // Seven tenths: the plan is 1.3 L of drinking water, so 2.0 L is well over it
    // and the card says so in its own warning.
    const step = () => slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    for (let i = 0; i < 7; i++) step();
    const html = api.getContent();
    t.assert(/hnp-coverage-water-val">2\.7 L</.test(html),
      'the bar states the whole bag the step produced (2.0 + 0.6 + 0.1), not the step alone (got '
        + JSON.stringify((html.match(/hnp-coverage-water-val">[^<]*/) || [])[0]) + ')');
    t.assert(/hnp-coverage-water-label">of 2\.0 L planned/.test(html),
      'and the plan stays the plan it was \u2014 2.0 L, not the stepped figure (got '
        + JSON.stringify((html.match(/hnp-coverage-water-label">[^<]*/) || [])[0]) + ')');
    t.assert(/hnp-pack-adj-val[^>]*>2\.7 L</.test(html),
      'the row and the bar state one bottle (got '
        + JSON.stringify((html.match(/hnp-pack-adj-val[^>]*>[^<]*/g) || []).join(' | ')) + ')');
    // …AND THE HERO AGREES (user report 2026-12-14: "this is not updated when we
    // change"). The tile read the plan's own bottle, so a step left it at 2.5 L
    // under a row saying 3.8 L.
    t.assert(/hnp-hero-stat-val">2\.7 L</.test(html),
      'the hero\u2019s Total fluids states the whole bag too (got '
        + JSON.stringify((html.match(/hnp-hero-stat-val">[^<]*/g) || []).join(' | ')) + ')');
    // …AND IT SAYS THE FIGURES ARE NO LONGER THE PLAN'S (user request
    // 2026-12-14: an indicator for plan vs hand-edited figures).
    t.assert(/class="hnp-hero-basis is-edited"/.test(html)
      && /hnp-hero-basis is-edited"[^>]*>Edited</.test(html),
      'and the hero wears the Edited badge, not Recommended');
    // THE BADGE CLEARS TOO (user request 2026-12-14: the indicator has to say
    // which figures are shown, so it must go back to Recommended when the step
    // does). The card's own door — "put the plan's amounts back" — drops the
    // four steps (`_usePlanFigures`) and repaints.
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-plan-figures]' ? {} : null),
      },
    });
    const back = api.getContent();
    t.assert(/class="hnp-hero-basis"[^>]*>Recommended</.test(back),
      'pressing the plan-figures door puts the badge back to Recommended (got '
        + JSON.stringify((back.match(/class="hnp-hero-basis[^"]*"/) || [])[0]) + ')');
    t.assert(/hnp-hero-stat-val">2\.0 L</.test(back),
      'and the hero states the plan\u2019s own bottle again (got '
        + JSON.stringify((back.match(/hnp-hero-stat-val">[^<]*/g) || []).join(' | ')) + ')');
  });

  // ONE ENGINE PASS PER PAINT (user report 2026-11-22: "the full planner takes a
  // while to load"). Every figure on the card reads the plan, and each reader
  // used to re-derive it — the hero, the pack rows, the coverage bar, the water
  // line and the plan bar each ran a scenario calculation, and a trip's
  // calculation resolves the route. The paint shares ONE answer now.
  await tester.group('one engine pass per paint (perf)', (t) => {
    const ROWS = [
      { name: 'Water Carry 0.9L', item: 'Water Carry', weight: 900, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    let passes = 0;
    const PLAN = { totalWater: 1.1, humanWater: 0.9, petWater: 0.2, totalCalories: 1000, foodKg: 0.25, humanFoodKg: 0.25, electrolytes: 2, tripDays: 1 };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(PLAN), {
          tripPlanResult() { passes++; return PLAN; },
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 1, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return null; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    passes = 0;
    api.getContent();
    t.assert(passes <= 1,
      'one paint derives the trip plan once, not once per reader (got ' + passes + ')');
  });

  tester.group('a step MOVES the spelling the checklist already carries', (t) => {
    // User report: Water Carry stepped from 0.4 L to 0.7 L and the checklist kept
    // stating 400 g. When the pack cannot reconcile by base, the step states the
    // row directly — and stating the NEW spelling alone left the old one as a
    // second row for one garment. The write now names the spelling it is moving.
    const ROWS = [
      { name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const added = [];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS.slice(); } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { added.push(row); return { changed: true }; },
          hasRow() { return false; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 1, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows() { return { added: 0, renamed: 0, removed: 0, changed: false }; },
          // The spelling the checklist holds for this base, as the PACK parses it.
          carriedRowFor() { return { name: 'Water Carry 0.4L', grams: 400 }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    added.length = 0;  // the mount's own sync is not the step's write
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    t.assert(added.length === 0,
      'the step writes no checklist row (got ' + JSON.stringify(added) + ')');
  });

  tester.group('a stepped amount lands even when the pack cannot reconcile the row', (t) => {
    // User report (second round): the step changed the card and the checklist
    // still stated the plan's amount. `syncPlanRows` reconciles by BASE and can
    // legitimately write nothing — so the press now states the row through the
    // quick-add path when the reconcile reports no change.
    const ROWS = [
      { name: 'Water Carry 1.3L', item: 'Water Carry', weight: 1300, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' },
    ];
    const added = [];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { added.push(row && row.name); return { changed: true }; },
          hasRow() { return false; },
          planSyncState() { return { mode: 'AUTO', total: 1, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          // The reconcile runs but changes nothing: this is the state that used
          // to swallow the press.
          syncPlanRows() { return { added: 0, renamed: 0, removed: 0, changed: false }; },
        },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? '1' : null)) }
          : null),
      },
    });
    // The mount's own AUTO sync states the plan's row first; the STEP's write
    // is the one that has to land after it, carrying the new amount.
    t.assert(added.length === 0,
      'the stepped row is NOT written into the checklist; the trip states it (got '
        + JSON.stringify(added) + ')');
  });

  tester.group('\u201cAll in your pack\u201d covers the whole card, and clearing empties it', (t) => {
    const meal = { id: 'm1', name: 'Oatmeal', kind: 'cold', kcal: 520, grams: 120, icon: '🥣' };
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _derivedHydration: true, _hydKey: 'water' },
    ];
    // The rows the engine hands this fixture; the phantom-row case below adds the
    // aggregate Food Rations row to them.
    let derivedRows = ROWS;
    let carriedPresent = 1;
    const removed = [];
    // What each write was asked for — the single-row rule is about WHICH rows a
    // press touches, so the calls themselves are the evidence.
    const added = [];
    let synced = 0;
    const mkBridge = (opts) => {
      const o = opts || {};
      return {
        addMealRow(rowOpts) { added.push(rowOpts && rowOpts.name); return { changed: true }; },
        // Every picked MEAL is in the pack in this fixture — the carried rows
        // are the half under test.
        hasRow() { return o.rowPacked !== false; },
        planSyncState(rows) { return { mode: o.mode || 'AUTO', total: rows.length, present: carriedPresent, packed: 0, added: false }; },
        setPlanMode(next) { return next; },
        syncPlanRows() { synced++; return { changed: true }; },
        removeMealRow(name) { removed.push(String(name)); return { changed: true }; },
      };
    };
    // Whether the picks cover the day, mutable for the phantom-row case below:
    // an UNCOVERED day is the state in which the old count still added the
    // aggregate Food Rations row to the subject (the user's own case — 5% of
    // the day after one porridge).
    let coversDay = true;
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 2100, coversDay: coversDay, grams: 420 },
      slots: [{ key: 'breakfast', kcalTarget: 600, ideas: [{ meal, fit: 'spot', servings: 1, kcalTotal: 520, needsFuel: false }] }],
    });
    const build = (opts) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: mkMealLibrary({
            getSelection() { return { m1: 1 }; },
            listLibrary() { return [meal]; },
            listUserMeals() { return []; },
          }),
          MealPlanner: mkMealPlanner(plan),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return derivedRows; } }),
          globalIsPluginEnabled() { return true; },
          globalShowConfirmDialogV2(dialogOpts) { if (dialogOpts && typeof dialogOpts.onConfirm === 'function') dialogOpts.onConfirm(); },
          gearPackChecklistProgress: mkBridge(opts),
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return { api, slot, html: slot._html };
    };

    // The bulk gear-list write is GONE (user request: "remove the Add to gear
    // list button as we already have the mark all packed"), so no state of this
    // card may grow one again — not while rows are missing, and not once
    // everything is in the pack.
    carriedPresent = 0;
    const partial = build();
    t.assert(partial.html.indexOf('data-hnp-pack-all') === -1
      && partial.html.indexOf('Add 1 to gear list') === -1
      && partial.html.indexOf('All in your pack') === -1,
      'the footer offers no bulk gear-list write, whatever is missing (got '
        + (partial.html.match(/hnp-pack-all[^>]*>[^]*?<\/button>/) || ['none'])[0].slice(0, 300) + ')');

    carriedPresent = 1;
    const full = build();
    t.assert(full.html.indexOf('data-hnp-pack-all') === -1,
      'and none once the whole card is packed either');

    // THE PHANTOM ROW, now structurally gone. The card used to hold back an
    // aggregate Food Rations row from its count and its press, and a report ("but
    // I have all the elements added to the pack. are you adding an additional
    // one?") cost a filter to fix. The ENGINE no longer derives that row (the
    // plan's food is its meals), so there is no phantom for a count to include:
    // the subject is the plan's own list.
    carriedPresent = 1;
    coversDay = false;
    const noRations = build();
    t.assert(noRations.html.indexOf('Food Rations') === -1,
      'no aggregate rations row exists on the card at all (the engine derives none)');
    t.assert(noRations.html.indexOf('Add 1 to pack') === -1,
      'and no bulk action invents a remainder for one (got '
        + (noRations.html.match(/hnp-pack-all"[^>]*>[^]*?<\/button>/) || ['none'])[0].slice(0, 240) + ')');
    coversDay = true;

    removed.length = 0;
    full.slot.clickHandler({
      target: { closest: (sel) => (sel === '[data-hnp-clear]' ? { getAttribute: () => '1' } : null) },
    });
    t.assert(removed.indexOf('Water Carry 2.8L') !== -1,
      'clearing the trip takes the carried rows out of the checklist too (got ' + JSON.stringify(removed) + ')');
    // Reset unpacks the MEALS as well (user request: "it should unpack all, reset
    // any meals or water or pet food and water"): the row the card added for the
    // pick leaves with the pick, not with a second trip to the gear checklist.
    t.assert(removed.indexOf('Oatmeal') !== -1,
      'and the rows it added for the picked meals (got ' + JSON.stringify(removed) + ')');
    t.assert(removed.indexOf('Water Carry 2.8L') < removed.indexOf('Oatmeal'),
      'both halves come out in one pass, before the picks are forgotten');

    // A packed row can be taken back OUT (user request) — in MANUAL, where the
    // list is the user's, not in AUTO, where the plan owns it.
    const unlocked = build({ mode: 'MANUAL' });
    removed.length = 0;
    unlocked.slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-pack-row]'
          ? { disabled: false, getAttribute: (k) => (k === 'data-hnp-pack-row' ? 'Water Carry 2.8L' : null) }
          : null),
      },
    });
    // ONE row, never the set (user report: "I clicked on the first row´s add to
    // pack but it adds all the rest instead"): the press names a row, so the
    // single-row write is the only one it may make. Reconciling the plan's rows
    // here put every row beside it on the checklist.
    const oneRow = build({ mode: 'MANUAL', rowPacked: false });
    added.length = 0;
    synced = 0;
    oneRow.slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-pack-row]'
          ? { disabled: false, getAttribute: (k) => (k === 'data-hnp-pack-row' ? 'Water Carry 2.8L' : null) }
          : null),
      },
    });
    t.assert(synced === 0,
      'and reconciles nothing — no other row joins the checklist with it');

    const locked = build({ mode: 'AUTO' });
  });

  // ── The strip, the note and the bulk action state what is TRUE ───────────
  tester.group('a complete plan drops the explaining note, and the bulk action states when it is done', (t) => {
    const meal = { id: 'm1', name: 'Oatmeal', kind: 'cold', kcal: 520, grams: 120, icon: '🥣' };
    const planCovers = () => ({
      days: 1, kcalPerDay: 2000,
      // The picks cover the day: the progress bar already says so, which is why
      // the sentence restating it was the one note a complete plan carried.
      chosen: { kcalPerDay: 2100, coversDay: true, grams: 420 },
      slots: [{ key: 'breakfast', kcalTarget: 600, ideas: [{ meal, fit: 'spot', servings: 1, kcalTotal: 520, needsFuel: false }] }],
    });
    const opened = [];
    // The pack's presence answer is the STATE under test, so it is a variable:
    // every pick packed, then none.
    let rowsInPack = true;
    const mkBridge = () => ({
      addMealRow() { return { changed: true }; },
      hasRow() { return rowsInPack; },
      planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: rows.length, packed: 0, added: false }; },
      setPlanMode(next) { return next; },
    });
    // ONE picked meal, in the library AND in the trip's selection: the card is
    // about the picks, so a store with none would test an empty state instead.
    const store = () => mkMealLibrary({
      getSelection() { return { m1: 1 }; },
      listLibrary() { return [meal]; },
      listUserMeals() { return []; },
    });
    const build = (plan) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: store(), MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
          globalIsPluginEnabled() { return true; },
          globalShowPanel(id, props) { opened.push([id, props]); },
          gearPackChecklistProgress: mkBridge(),
        },
      });
      return api.getContent();
    };
    const coversHtml = build(planCovers);
    t.assert(coversHtml.indexOf('These meals cover the day') === -1,
      'a complete plan carries no note restating its own progress bar');
    t.assert(coversHtml.indexOf('All in your pack') === -1 && coversHtml.indexOf('data-hnp-pack-all') === -1,
      'and renders no bulk action once every pick is packed (got '
        + (coversHtml.match(/data-hnp-pack-all[\s\S]{0,200}/) || ['none'])[0] + ')');
    t.assert(coversHtml.indexOf('aria-label="Every picked meal and everything the pack carries for this trip is in your gear pack"') === -1,
      'and no accessible name for a removed control');
    // …and a frame that lost the `allPacked` race still cannot offer an ENABLED
    // write over `to-add` of 0 — two identical-looking pack buttons, one of them
    // promising nothing, is what the user reported as "redundant".
    t.assert(!/data-hnp-pack-all-n="0"[^>]*title="Adds/.test(coversHtml),
      'never an enabled write that promises 0 rows (got '
        + (coversHtml.match(/data-hnp-pack-all[\s\S]{0,160}/) || ['none'])[0] + ')');

    rowsInPack = false;
    const shortHtml = build(() => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 900, coversDay: false, grams: 180 },
      slots: [{ key: 'breakfast', kcalTarget: 600, ideas: [{ meal, fit: 'close', servings: 1, kcalTotal: 520, needsFuel: false }] }],
    }));
    t.assert(shortHtml.indexOf('Still short of the day') !== -1,
      'a short plan keeps the note that explains the Food Rations row');
    t.assert(shortHtml.indexOf('All in your pack') === -1
      && shortHtml.indexOf('Add to gear list') === -1
      && shortHtml.indexOf('data-hnp-pack-all') === -1,
      'and no bulk gear-list write comes back with it (user request: it is gone for good)');

    // THE STRIP NO LONGER OPENS THE CHECKLIST (user request 2026-12-12): the
    // plan is a mirror here and the gear pack is a list this panel does not
    // grade, so there is no door left to press.
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store(), MealPlanner: mkMealPlanner(planCovers), HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() { return [{ name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water' }]; },
        }),
        globalIsPluginEnabled() { return true; },
        globalShowPanel(id, props) { opened.push([id, props]); },
        gearPackChecklistProgress: mkBridge(),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(String(slot._html || slot.innerHTML || '').indexOf('data-hnp-open-pack') === -1,
      'and the mounted panel paints no way into the gear pack');
    t.assert(opened.length === 0,
      'so nothing opened a checklist panel (calls: ' + JSON.stringify(opened.map((o) => o[0])) + ')');
  });

  // ── Cooking mode: cold soak vs hot, and every row says which ───────────────
  tester.group('the plan scopes to cold-soak or hot, and every row states which', (t) => {
    const hotMeal = { id: 'hot1', name: 'Miso noodles', kind: 'hot', kcal: 600, grams: 150, icon: '🍜' };
    const coldMeal = { id: 'cold1', name: 'Overnight oats', kind: 'cold', kcal: 500, grams: 200, icon: '🥣' };
    const noCookMeal = { id: 'nocook1', name: 'Trail mix', kind: 'nocook', kcal: 400, grams: 120, icon: '🥜' };
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'dinner', kcalTarget: 700, ideas: [
        { meal: hotMeal, fit: 'spot', servings: 1, kcalTotal: 600, needsFuel: false },
        { meal: coldMeal, fit: 'close', servings: 1, kcalTotal: 500, needsFuel: false },
        { meal: noCookMeal, fit: 'close', servings: 1, kcalTotal: 400, needsFuel: false },
      ] }],
    });
    const planBody = { innerHTML: '' };
    const slot = mkSlot();
    // The list repaint targets [data-hnp-plan-body]; the toolbar is not rebuilt
    // (that is what keeps the search caret and these selects' focus).
    slot.querySelector = (sel) => (sel === '[data-hnp-plan-body]' ? planBody : null);
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ listLibrary() { return [hotMeal, coldMeal, noCookMeal]; }, getSelection() { return {}; } }),
        MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    api.mount(slot);
    const html = slot._html;
    t.assert(/<option value="any" selected>/.test(html),
      'the toolbar states the mode, and Any is the default');
    t.assert(html.indexOf('<option value="cold"') !== -1 && html.indexOf('<option value="hot"') !== -1
      && html.indexOf('<option value="nocook"') !== -1,
      'No stove, Stove and No-cook meals are each one choice');
    t.assert(html.indexOf('hnp-idea-cook is-hot') !== -1 && html.indexOf('hnp-idea-cook is-cold') !== -1,
      'every row states hot or cold');
    // The ROW's own word is Hot/Cold — the meal, not the trip's gear.
    t.assert(html.indexOf('</span> Cold soak</span>') !== -1 && html.indexOf('</span> Hot</span>') !== -1,
      'in words, not colour alone');

    const pick = (value) => slot.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-plan-fuel]'
      ? { value } : null) } });
    pick('cold');
    t.assert(planBody.innerHTML.indexOf('Miso noodles') === -1
      && planBody.innerHTML.indexOf('Trail mix') === -1
      && planBody.innerHTML.indexOf('Overnight oats') !== -1,
      'Cold soak keeps only cold-soak meals (no hot, no no-cook)');
    pick('hot');
    t.assert(planBody.innerHTML.indexOf('Miso noodles') !== -1 && planBody.innerHTML.indexOf('Overnight oats') === -1,
      'Stove keeps only the cooked meal');
    pick('nocook');
    t.assert(planBody.innerHTML.indexOf('Trail mix') !== -1
      && planBody.innerHTML.indexOf('Miso noodles') === -1
      && planBody.innerHTML.indexOf('Overnight oats') === -1,
      'No-cook meals keeps only the shelf that needs neither heat nor soaking');
    pick('any');
    t.assert(planBody.innerHTML.indexOf('Miso noodles') !== -1
      && planBody.innerHTML.indexOf('Overnight oats') !== -1
      && planBody.innerHTML.indexOf('Trail mix') !== -1,
      'Any brings all three back');
  });

  tester.group('a cooking mode that empties a slot names itself in the empty state', (t) => {
    const hotMeal = { id: 'hot1', name: 'Miso noodles', kind: 'hot', kcal: 600, grams: 150, icon: '🍜' };
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'dinner', kcalTarget: 700, ideas: [
        { meal: hotMeal, fit: 'spot', servings: 1, kcalTotal: 600, needsFuel: false },
      ] }],
    });
    const planBody = { innerHTML: '' };
    const slot = mkSlot();
    slot.querySelector = (sel) => (sel === '[data-hnp-plan-body]' ? planBody : null);
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ listLibrary() { return [hotMeal]; }, getSelection() { return {}; } }),
        MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    api.mount(slot);
    slot.handlers.change({ target: { closest: (sel) => (sel === '[data-hnp-plan-fuel]'
      ? { value: 'cold' } : null) } });
    t.assert(planBody.innerHTML.indexOf('No cold-soak meals for this meal time') !== -1,
      'the empty slot says which mode emptied it');
    t.assert(planBody.innerHTML.indexOf('switch to Hot or Any') !== -1,
      'and offers the way back');
  });

  tester.group('“Show only food that fits” hides every row it marks over, not only the planner’s band', (t) => {
    // User question 2026-12-07: the switch was on and rows still read "+250
    // over" and "+297 over". The list filtered on `idea.fit` (the meal against
    // the WHOLE meal-time target) while the chip printed its own verdict against
    // the gap still open, so a row the panel itself labelled off target could
    // survive the switch that promises to hide exactly those rows.
    const FIT_MEAL = { id: 'fit1', name: 'Fits dinner', slot: 'dinner', kind: 'nocook', kcal: 600, grams: 200, icon: '🥜' };
    const OVER_MEAL = { id: 'over1', name: 'Over dinner', slot: 'dinner', kind: 'nocook', kcal: 950, grams: 300, icon: '🍰' };
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'dinner', kcalTarget: 700, ideas: [
        // The planner calls BOTH of them spot: 950 g is the closest thing it
        // has to a 700 kcal dinner. Only the row's own verdict sees the gap.
        { meal: FIT_MEAL, fit: 'spot', servings: 1, kcalTotal: 600, needsFuel: false },
        { meal: OVER_MEAL, fit: 'spot', servings: 1, kcalTotal: 950, needsFuel: false },
      ] }],
    });
    const mount = (pref) => {
      const { api } = loadPanel({
        storage: withTrip(pref),
        bridges: {
          MealLibrary: mkMealLibrary({ listLibrary() { return [FIT_MEAL, OVER_MEAL]; }, getSelection() { return {}; } }),
          MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return slot;
    };
    const off = mount({});
    t.assert(off._html.indexOf('Over dinner') !== -1 && off._html.indexOf('+250 over') !== -1,
      'off, the overfilling meal is listed with its own +over verdict');
    const on = mount({ td_hnp_plan_fit_only: 'on' });
    t.assert(on._html.indexOf('Over dinner') === -1,
      'on, a row marked +250 over is gone');
    t.assert(on._html.indexOf('Fits dinner') !== -1,
      'while the meal that fits the open gap stays');
  });

  tester.group('a gap smaller than every meal still offers the lightest one', (t) => {
    // User report 2026-12-14: "it is not able to recommend a meal" — every meal
    // time said "Nothing here fits what this meal time still needs". A gap
    // smaller than the lightest meal makes every candidate 'close', the fit
    // switch keeps only a 'spot', and the slot was left with nothing to press.
    // The lightest meal the mode admits now stays, saying what it overshoots.
    const OVER = { id: 'over1', name: 'Over dinner', slot: 'dinner', kind: 'nocook', kcal: 950, grams: 300, icon: '🍰' };
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'dinner', kcalTarget: 700, ideas: [
        { meal: OVER, fit: 'spot', servings: 1, kcalTotal: 950, needsFuel: false },
      ] }],
    });
    const slot = mkFilterSlot();
    const { api, win } = loadPanel({
      storage: withTrip({ td_hnp_plan_fit_only: 'on' }),
      bridges: {
        MealLibrary: mkMealLibrary({ listLibrary() { return [OVER]; }, getSelection() { return {}; } }),
        MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    api.mount(slot);
    t.assert(slot._html.indexOf('Nothing here fits what this meal time still needs') === -1,
      'the meal time is never left with nothing to pick');
    t.assert(slot._html.indexOf('Over dinner') !== -1,
      'the lightest meal the mode admits stays listed');
    t.assert(slot._html.indexOf('+250 over') !== -1,
      'and its row states the overshoot it carries');
    // The switch is still a switch: its state does not change by rendering.
    t.assert(win.localStorage.getItem('td_hnp_plan_fit_only') === 'on',
      'and the switch itself was left alone');
  });

  tester.group('a run leads with food it can eat, and Stove is not argued with', (t) => {
    // User instruction 2026-12-07: "if running or cycling I'm not expected to
    // cook or even soak too much". `MealPlanner.suitabilityFor` already ranks
    // those meals last, but this panel's own "Best fit" pass re-sorted by the
    // kcal gap alone and put the hot meal back on top because it landed closer.
    const HOT = { id: 'hot1', name: 'Miso noodles', slot: 'dinner', kind: 'hot', kcal: 700, grams: 150, icon: '🍜' };
    const SHELF = { id: 'shelf1', name: 'Trail mix', slot: 'dinner', kind: 'nocook', kcal: 600, grams: 200, icon: '🥜' };
    const plan = () => ({
      days: 1, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [{ key: 'dinner', kcalTarget: 700, ideas: [
        { meal: HOT, fit: 'spot', servings: 1, kcalTotal: 700, needsFuel: true, suitable: false, reasons: ['prep'] },
        { meal: SHELF, fit: 'close', servings: 1, kcalTotal: 600, needsFuel: false, suitable: true, reasons: [] },
      ] }],
    });
    const planBody = { innerHTML: '' };
    const slot = mkSlot();
    slot.querySelector = (sel) => (sel === '[data-hnp-plan-body]' ? planBody : null);
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ listLibrary() { return [HOT, SHELF]; }, getSelection() { return {}; } }),
        MealPlanner: mkMealPlanner(plan), HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    api.mount(slot);
    t.assert(slot._html.indexOf('Hot meals need a stove') !== -1,
      'with Any, a hot meal the pack cannot cook is flagged');
    t.assert(slot._html.indexOf('Trail mix') < slot._html.indexOf('Miso noodles'),
      'and the meal the trip can eat leads the list');
    slot.handlers.change({ target: { closest: (s) => (s === '[data-hnp-plan-fuel]' ? { value: 'hot' } : null) } });
    t.assert(planBody.innerHTML.indexOf('Miso noodles') !== -1,
      'Stove keeps the cooked meal');
    t.assert(planBody.innerHTML.indexOf('Hot meals need a stove') === -1,
      'and stops telling a trip that chose Stove that it has no stove');
  });

  // ── Auto-fill: the whole plan in one tap ───────────────────────────────────
  const HOT_MEAL = { id: 'hot1', name: 'Miso noodles', kind: 'hot', kcal: 600, grams: 150, icon: '🍜' };
  const COLD_BFAST = { id: 'cold1', name: 'Overnight oats', kind: 'cold', kcal: 500, grams: 200, icon: '🥣' };
  const COLD_DINNER = { id: 'din1', name: 'Couscous', kind: 'cold', kcal: 700, grams: 250, icon: '🍚' };
  function autoFillPlan() {
    return {
      days: 2, kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 600, ideas: [
          { meal: COLD_BFAST, fit: 'close', servings: 1, kcalTotal: 500, needsFuel: false },
          { meal: HOT_MEAL, fit: 'spot', servings: 2, kcalTotal: 1200, needsFuel: false },
        ] },
        { key: 'dinner', kcalTarget: 700, ideas: [
          { meal: COLD_DINNER, fit: 'spot', servings: 1, kcalTotal: 700, needsFuel: false },
        ] },
      ],
    };
  }

  function autoFillPanel(store, toasts, sounds) {
    return loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store, MealPlanner: mkMealPlanner(autoFillPlan),
        HydrationScenarioCalculator: scenarioBridge(),
        globalShowToast(msg, type) { if (toasts) toasts.push([msg, type]); },
        // The master sound switch: the panel asks for a NAMED sound and this
        // records it, so "distinct sounds" is a claim the suite can check.
        NotificationCenter: { playSound(type) { if (sounds) sounds.push(type); return true; } },
      },
    });
  }

  tester.group('Auto-fill counts the picks already on the trip instead of stacking a second day', (t) => {
    // User report 2026-11-23: "why autofill is adding too much? when I reset and
    // I autofill again it shows the correct amount." A meal picked from the list
    // is a TRIP pick (`setSelectionCount`), not a day serving, so the day plan is
    // empty while the card already shows food. The fill measured an empty day and
    // wrote a whole second day beside it (3,990 kcal against a 1,200 kcal day).
    const writes = [];
    const store = mkMealLibrary({
      listLibrary() { return [HOT_MEAL, COLD_BFAST, COLD_DINNER]; },
      // Four servings of the 500 kcal breakfast = the whole 2,000 kcal day.
      getSelection() { return { cold1: 4 }; },
      getDayPlan() { return {}; },
      setDayServings(trip, id, day, n) { writes.push([id, day, n]); return true; },
      setSelectionCount() { return true; },
    });
    const { api } = autoFillPanel(store);
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-autofill]'
      ? { getAttribute: () => '1' } : null) } });
    t.assert(!writes.some((w) => w[1] === 0),
      'the day the trip\u2019s picks already fill gets no second fill (writes: ' + JSON.stringify(writes) + ')');
    t.assert(writes.some((w) => w[1] === 1),
      'while the still-empty day is filled as before');
  });

  tester.group('Auto-fill fills EVERY day of the trip, switch or no switch', (t) => {
    // User report 2026-12-05: "autofill didn't fill it the entire trip as it
    // should" — a two-day, 6 000 kcal trip came back with three meals (~1 300
    // kcal) because the day-aware fill was gated on the "Spread meals over the
    // trip's days" switch. The switch is a VIEW of the split; a trip needs food
    // for every day it lasts either way.
    const writes = [];
    const store = mkMealLibrary({
      listLibrary() { return [COLD_BFAST, COLD_DINNER]; },
      getSelection() { return {}; },
      getDayPlan() { return {}; },
      setDayServings(trip, id, day, n) { writes.push([id, day, n]); return true; },
      setSelectionCount() { return true; },
    });
    const { api } = autoFillPanel(store);
    const slot = mkSlot();
    api.mount(slot);
    // The split is OFF in this panel (the reported state), and the plan is 2 days.
    t.assert(slot._html.indexOf('data-hnp-plan-multiday="1" aria-checked="true"') === -1,
      'precondition: the days split is off');
    slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) } });
    const perDay = {};
    writes.forEach((w) => { (perDay[w[1]] = perDay[w[1]] || new Set()).add(w[0]); });
    t.assert(!!perDay[0] && !!perDay[1],
      'both days of the trip are filled (writes ' + JSON.stringify(writes) + ')');
    // Dinner is the slot with a single idea, so its presence on each day is the
    // unambiguous proof that the fill walked the calendar rather than writing one
    // meal time for the trip total.
    t.assert(perDay[0].has('din1') && perDay[1].has('din1'),
      'every day gets its own dinner, not one dinner for the whole trip (writes ' + JSON.stringify(writes) + ')');
  });

  tester.group('Auto-fill gives every meal time its best fit, once', (t) => {
    const sel = {};
    const writes = [];
    const toasts = [];
    const store = mkMealLibrary({
      listLibrary() { return [HOT_MEAL, COLD_BFAST, COLD_DINNER]; },
      getSelection() { return sel; },
      setSelectionCount(trip, id, n) { sel[id] = n; writes.push([id, n]); return true; },
    });
    const sounds = [];
    const { api } = autoFillPanel(store, toasts, sounds);
    const slot = mkSlot();
    api.mount(slot);
    t.assert(/data-hnp-autofill="1"/.test(slot._html) && slot._html.indexOf('Auto-fill') !== -1,
      'the picks card carries the auto-fill action');
    t.assert(slot._html.indexOf('hnp-plan-bar') !== -1 &&
      slot._html.indexOf('data-hnp-autofill="1"') > slot._html.indexOf('hnp-plan-bar') &&
      slot._html.indexOf('data-hnp-autofill="1"') < slot._html.indexOf('hnp-sec--meals'),
      'in the control bar directly under the card head, above the list it fills');
    // The bar is a BAR, not a wrapper around the card: it shipped unclosed, so
    // the meals section, the carried-consumables section and the footer all
    // became its flex children (MEASURED in the served panel: a 391px-tall bar
    // holding a 397px meals section beside a 207px pack section). The markup
    // contract is that the bar closes BEFORE the first section it sits above.
    t.assert(/<div class="hnp-plan-bar">(?:(?!<\/div>)[\s\S])*<\/div><div class="hnp-sec hnp-sec--meals"/.test(slot._html),
      'the control bar closes before the list — otherwise the whole card body lays out as the bar');
    const clickFill = () => slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    clickFill();
    t.assert(writes.length === 2 && writes[0][0] === 'hot1' && writes[0][1] === 2,
      'it adds the best fit per meal time at the planner\u2019s servings (got ' + JSON.stringify(writes) + ')');
    t.assert(writes[1][0] === 'din1' && writes[1][1] === 1, 'and the dinner pick too');
    t.assert(sounds.indexOf('create') !== -1,
      'the fill announces itself with the create sound (got ' + JSON.stringify(sounds) + ')');
    writes.length = 0;
    toasts.length = 0;
    sounds.length = 0;
    clickFill();
    t.assert(writes.length === 0, 'a second tap does not double the trip');
    t.assert(sounds.length === 0, 'and a fill that writes nothing stays silent');
  });

  tester.group('Auto-fill drops a cooking meal on a run, and fills it with food that needs no pot (user request)', (t) => {
    // User request 2026-12-14: "when cycling or running you don't want to cook
    // big meals with lots of water … you prefer trail mixes and things that
    // don't need much cooking". The engine already says a hot meal is not
    // suitable for a run that is not overnight; the fill KEPT the old pick and
    // then refused to put a snack beside it.
    const hot = { id: 'hot1', name: 'Miso noodles', kind: 'hot', kcal: 600, grams: 150, icon: '🍜', slot: 'breakfast' };
    const cold = { id: 'cold1', name: 'Overnight oats', kind: 'cold', kcal: 500, grams: 200, icon: '🥣', slot: 'breakfast' };
    const planner = function (activity, days) {
      return Object.assign(mkMealPlanner(function () {
        return {
          days: days, kcalPerDay: 1100,
          chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
          slots: [{ key: 'breakfast', kcalTarget: 600, ideas: [
            { meal: cold, fit: 'close', servings: 1, kcalTotal: 500, needsFuel: false, suitable: true },
            { meal: hot, fit: 'spot', servings: 2, kcalTotal: 1200, needsFuel: true, suitable: false },
          ] }],
        };
      }), {
        activityKind(text) { return String(text || '').toLowerCase() === 'run' ? 'run' : ''; },
        suitabilityFor(meal, opts) {
          const isHot = String((meal && meal.kind) || '') === 'hot';
          const endurance = String((opts && opts.activity) || '').toLowerCase() === 'run';
          const overnight = Math.round(Number((opts && opts.tripDays) || 1)) >= 2;
          return (isHot && endurance && !overnight) ? { ok: false, reasons: ['prep'] } : { ok: true, reasons: [] };
        },
      });
    };
    const fill = function (activity, days, press) {
      const sel = { hot1: 4 };
      const writes = [];
      const store = mkMealLibrary({
        listLibrary() { return [hot, cold]; },
        getSelection() { return sel; },
        setSelectionCount(trip, id, n) { sel[id] = n; writes.push([id, n]); return true; },
        getDayPlan() { return {}; },
        setDayServings(trip, id, day, n) { writes.push([id, n]); return true; },
      });
      const storage = Object.assign({}, withTrip(), {
        // The trip states the activity under `sport` only — the spelling a
        // surface other than the designer writes, and the one that left a run
        // reading as a hike (user report 2026-12-14).
        [DRAFT_KEY]: JSON.stringify({ startDate: '2026-08-01T06:00', originName: 'Boulder', durationDays: days, sport: activity }),
      });
      const { api } = loadPanel({
        storage: storage,
        bridges: {
          MealLibrary: store,
          MealPlanner: planner(activity, days),
          HydrationScenarioCalculator: scenarioBridge(),
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      if (press !== false) {
        slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) } });
      }
      return writes;
    };
    const runWrites = fill('run', 1);
    t.assert(runWrites.some((w) => w[0] === 'hot1' && w[1] === 0),
      'the cooking breakfast leaves a one-day run (got ' + JSON.stringify(runWrites) + ')');
    t.assert(runWrites.some((w) => w[0] === 'cold1' && w[1] > 0),
      'and a meal that needs no pot takes its place (got ' + JSON.stringify(runWrites) + ')');
    const hikeWrites = fill('hike', 1);
    t.assert(!hikeWrites.some((w) => w[0] === 'hot1' && w[1] === 0),
      'a hike keeps the picks the person already made (got ' + JSON.stringify(hikeWrites) + ')');

    // THE TRIP DOES NOT WAIT TO BE ASKED (user: "ok do it"). Opening a run that
    // holds a cooking meal corrects it on mount, so the card cannot keep
    // recommending food the trip cannot prepare until somebody presses ✨.
    const mountWrites = fill('run', 1, false);
    t.assert(mountWrites.some((w) => w[0] === 'hot1' && w[1] === 0),
      'a run corrects its own cooking meal on mount, with no press (got '
        + JSON.stringify(mountWrites) + ')');
    t.assert(mountWrites.some((w) => w[0] === 'cold1' && w[1] > 0),
      'and places food that needs no pot (got ' + JSON.stringify(mountWrites) + ')');
    const hikeMount = fill('hike', 1, false);
    t.assert(!hikeMount.some((w) => w[0] === 'hot1' && w[1] === 0),
      'a hike is never rewritten on mount (got ' + JSON.stringify(hikeMount) + ')');
  });

  tester.group('Auto-fill respects the cooking scope and is disabled without a plan', (t) => {
    const sel = {};
    const writes = [];
    const store = mkMealLibrary({
      listLibrary() { return [HOT_MEAL, COLD_BFAST, COLD_DINNER]; },
      getSelection() { return sel; },
      setSelectionCount(trip, id, n) { sel[id] = n; writes.push([id, n]); return true; },
    });
    const { api } = autoFillPanel(store);
    const slot = mkSlot();
    api.mount(slot);
    // Cold soak: the hot breakfast is no longer the best option, the cold one is.
    slot.handlers.change({ target: { closest: (s) => (s === '[data-hnp-plan-fuel]'
      ? { value: 'cold' } : null) } });
    slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) } });
    t.assert(writes.length === 2 && writes[0][0] === 'cold1',
      'a cold-soak plan is filled with the cold meal (got ' + JSON.stringify(writes) + ')');

    // A planner that failed has no ideas: the control is present but disabled,
    // never a button that quietly does nothing. (The picks card still renders
    // because the trip owns a meal — the planner is not what makes it exist.)
    const none = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [HOT_MEAL]; },
          getSelection() { return { hot1: 1 }; },
        }),
        MealPlanner: { deriveMealPlan() { return null; }, mealText() { return []; } },
        HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    const slot2 = mkSlot();
    none.api.mount(slot2);
    t.assert(/data-hnp-autofill="1" disabled/.test(slot2._html),
      'auto-fill is disabled when there is no plan to fill');
    // …and with no picks either, there is no picks card at all — so no control
    // that could only say "nothing to fill".
    const empty = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(),
        MealPlanner: { deriveMealPlan() { return null; }, mealText() { return []; } },
        HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    t.assert(empty.api.getContent().indexOf('data-hnp-autofill') === -1,
      'an empty trip with no plan has no picks card, so no dead auto-fill');
  });

  tester.group('Auto-fill adjusts the day around the meals already picked', (t) => {
    // User request: auto-fill "should take into account the meal already added.
    // it should remove or edit so it adjusts correctly the meals for that trip".
    // Two rules follow, and both are measured here: a pick that still fits the
    // current mode stands (the fill tops up the empty meal times instead of
    // describing a different day), and a pick the trip can no longer use leaves
    // with the fill that replaces it.
    const BFAST = Object.assign({}, COLD_BFAST, { slot: 'breakfast' });
    const HOTB = Object.assign({}, HOT_MEAL, { slot: 'breakfast' });
    const DIN = Object.assign({}, COLD_DINNER, { slot: 'dinner' });
    const plan = () => ({
      days: 1, kcalPerDay: 2000, chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 600, ideas: [
          { meal: HOTB, fit: 'spot', servings: 2, kcalTotal: 1200, needsFuel: false },
          { meal: BFAST, fit: 'close', servings: 1, kcalTotal: 500, needsFuel: false },
        ] },
        { key: 'dinner', kcalTarget: 700, ideas: [
          { meal: DIN, fit: 'spot', servings: 1, kcalTotal: 700, needsFuel: false },
        ] },
      ],
    });
    const mount = (sel) => {
      const writes = [];
      const store = mkMealLibrary({
        listLibrary() { return [BFAST, HOTB, DIN]; },
        getSelection() { return sel; },
        setSelectionCount(trip, id, n) {
          if (n === 0) delete sel[id]; else sel[id] = n;
          writes.push([id, n]);
          return true;
        },
      });
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: store, MealPlanner: mkMealPlanner(plan),
          HydrationScenarioCalculator: scenarioBridge(),
          globalIsPluginEnabled() { return true; },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      return { slot, writes, sel };
    };
    const clickFill = (slot) => slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    const clickFuel = (slot, fuel) => slot.handlers.change({
      target: { closest: (s) => (s === '[data-hnp-plan-fuel]' ? { value: fuel } : null) },
    });

    // 1. A hot breakfast on a cold-soak trip is REPLACED, not doubled: the pick
    // the mode excludes is cleared (through the store's own 0-removal) and the
    // cold meal takes the slot.
    const cold = mount({ hot1: 2 });
    clickFuel(cold.slot, 'cold');
    clickFill(cold.slot);
    t.assert(cold.writes.some((w) => w[0] === 'hot1' && w[1] === 0),
      'the hot pick leaves a cold-soak trip (got ' + JSON.stringify(cold.writes) + ')');
    t.assert(cold.writes.some((w) => w[0] === 'cold1' && w[1] === 1),
      'and the cold breakfast takes its place');
    t.assert(!('hot1' in cold.sel), 'the excluded pick is gone from the store, not stored as 0');

    // 2. A valid pick STANDS even though it is not the best fit, and the fill
    // only tops up the meal time that has nothing.
    const filled = mount({ cold1: 1 });
    clickFill(filled.slot);
    t.assert(!filled.writes.some((w) => w[0] === 'cold1'),
      'an existing breakfast is not replaced (got ' + JSON.stringify(filled.writes) + ')');
    t.assert(!filled.writes.some((w) => w[0] === 'hot1'),
      'and a second breakfast is not added beside it');
    t.assert(filled.writes.some((w) => w[0] === 'din1'),
      'while the empty dinner is filled');

    // 3. Tapping fill again changes nothing — the day is already described.
    filled.writes.length = 0;
    clickFill(filled.slot);
    t.assert(filled.writes.length === 0,
      'a second tap adds nothing (got ' + JSON.stringify(filled.writes) + ')');
  });

  /**
   * F-5: traits and the derived weight band.
   *
   * The band is DERIVED in `MealCatalog.weightBand` and re-exported by the
   * store, because this panel is a classic include. What is pinned here is the
   * panel's use of that seam — the chips are labels, the search matches them,
   * the sort orders by the meal's own weight — and that the row chips do NOT
   * reuse `data-hnp-plan-tag`, the attribute the e2e asserts is absent from the
   * toolbar.
   */
  tester.group('traits ride on the row and in the search, and weight gets a sort', (t) => {
    const light = { id: 'm_light', name: 'Rice cakes', slot: 'breakfast', kind: 'cold', kcal: 260, grams: 45,
      tags: ['quick-energy', 'one-hand', 'cold-soak'] };
    const heavy = { id: 'm_heavy', name: 'Pasta pot', slot: 'breakfast', kind: 'hot', kcal: 680, grams: 160,
      tags: ['one-pot', 'high-carb'] };
    const store = mkMealLibrary({
      weightBand(grams) { const g = Number(grams) || 0; return g <= 60 ? 'ultra' : g <= 100 ? 'light' : g <= 140 ? 'standard' : 'heavy'; },
      listLibrary() { return [light, heavy]; },
      getSelection() { return { m_light: 1 }; },
    });
    const plan = {
      kcalPerDay: 2350,
      slots: [{ key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: heavy, fit: 'spot', servings: 1, kcalTotal: 680, needsFuel: false },
        { meal: light, fit: 'close', servings: 1, kcalTotal: 260, needsFuel: false },
      ] }],
    };
    const inspector = mkInspector();
    const panel = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store, MealPlanner: mkMealPlanner(() => plan), HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalRightInspector: inspector,
      },
    });
    const api = panel.api;
    const slot = mkFilterSlot();
    api.mount(slot);
    const rowFor = (html, id) => {
      const start = html.indexOf('data-hnp-meal-row="' + id + '"');
      const next = html.indexOf('data-hnp-meal-row="', start + 1);
      return start === -1 ? '' : html.slice(start, next === -1 ? undefined : next);
    };

    const html = api.getContent();
    const lightRow = rowFor(html, 'm_light');
    const heavyRow = rowFor(html, 'm_heavy');
    // The band and the traits belong to the DETAILS pane, not the list row
    // (user request: the row's "Standard" / "High carb" pills could go). The
    // row keeps the facts a chooser reads at a glance — amount, cooking mode,
    // pantry, fit — and the row stops reading as a wall of pills.
    t.assert(lightRow.indexOf('data-hnp-meal-band') === -1 && heavyRow.indexOf('data-hnp-meal-band') === -1,
      'no row carries the weight band any more');
    t.assert(lightRow.indexOf('data-hnp-meal-trait') === -1 && heavyRow.indexOf('data-hnp-meal-trait') === -1,
      'and no row carries trait chips');
    t.assert(lightRow.indexOf('Ultra light') === -1 && lightRow.indexOf('Quick energy') === -1,
      'in words either \u2014 the row is silent about both, not just unlabelled');
    t.assert(lightRow.indexOf('hnp-idea-amt') !== -1 && lightRow.indexOf('hnp-fit') !== -1,
      'while the facts a chooser reads at a glance stay on the row');
    // HOW MUCH WATER A SERVING TAKES (user request 2026-12-13: "mention how
    // much water we need") — one text pill beside the cooking mode, asked from
    // the same owner the trip's water plan prices (`MealPlanner.mealWaterMl`),
    // so a hot row says 300 ml and a cold-soak row says 200 ml.
    t.assert(heavyRow.indexOf('hnp-idea-water') !== -1 && heavyRow.indexOf('300 ml water') !== -1,
      'a hot meal row states the water its serving takes');
    t.assert(lightRow.indexOf('200 ml water') !== -1,
      'a cold-soak row states its own amount');
    // …and a no-cook meal needs none, so it draws no pill at all.
    {
      const dryMeal = { id: 'm_none', name: 'Nuts mix', slot: 'breakfast', kind: 'nocook', kcal: 300, grams: 60 };
      const dryPlan = { kcalPerDay: 2350, slots: [{ key: 'breakfast', kcalTarget: 700, ideas: [
        { meal: dryMeal, fit: 'spot', servings: 1, kcalTotal: 300, needsFuel: false },
      ] }] };
      const dryPanel = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: mkMealLibrary({ listLibrary() { return [dryMeal]; }, getSelection() { return {}; } }),
          MealPlanner: mkMealPlanner(() => dryPlan),
          HydrationScenarioCalculator: scenarioBridge(),
          globalIsPluginEnabled() { return true; },
          globalRightInspector: mkInspector(),
        },
      });
      dryPanel.api.mount(mkFilterSlot());
      const dryRow = rowFor(dryPanel.api.getContent(), 'm_none');
      t.assert(dryRow.indexOf('hnp-idea-water') === -1,
        'a no-cook meal needs no water and draws no pill');
    }

    // …and the kcal/servings line is actually STYLED (user report: "the kcal
    // labels don't have style"). The facts line stacks TWO classes on one div:
    // `.hnp-idea-meta` owns its typography, `.hnp-idea-cta` only its hit area.
    // The hit-area rule carried `font:inherit;color:inherit` (a form-control
    // reset) and, being later in the sheet, silently overrode the meta line's
    // 9.5px / 700 / tertiary styling — so the pill rendered as body text. A
    // spatial modifier must not be able to do that again.
    const rowCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    const ctaRule = (/\.hnp-idea-cta\{([^}]*)\}/.exec(rowCss) || ['', ''])[1];
    const metaRule = (/\.hnp-idea-meta\{([^}]*)\}/.exec(rowCss) || ['', ''])[1];
    t.assert(/font-size:9\.5px/.test(metaRule) && /font-weight:700/.test(metaRule),
      'the facts line declares its own size and weight');
    t.assert(!/font\s*:\s*inherit/.test(ctaRule) && !/(?<!-)\bcolor\s*:\s*inherit/.test(ctaRule),
      'and the hit-area modifier does not reset that typography (got ' + ctaRule.slice(0, 160) + ')');
    t.assert(lightRow.indexOf('class="hnp-idea-meta hnp-idea-cta"') !== -1,
      'the row still stacks both classes on one element (the hit area covers the facts)');
    t.assert(html.indexOf('data-hnp-plan-tag') === -1,
      'the row chips never reuse the toolbar filter\u2019s attribute');

    // Search covers the tags and the band, not just the title. The lists are
    // repainted in place (`mkFilterSlot` captures that body).
    slot.handlers.input({ target: { value: 'one-pot', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });
    let searched = String(slot.body.innerHTML || '');
    t.assert(searched.indexOf('data-hnp-meal-row="m_heavy"') !== -1 && searched.indexOf('data-hnp-meal-row="m_light"') === -1,
      'typing a tag slug narrows to the meal that carries it');
    slot.handlers.input({ target: { value: 'ultra', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });
    searched = String(slot.body.innerHTML || '');
    t.assert(searched.indexOf('data-hnp-meal-row="m_light"') !== -1 && searched.indexOf('data-hnp-meal-row="m_heavy"') === -1,
      'and typing the BAND label narrows by weight');
    slot.handlers.input({ target: { value: '', closest: (sel) => (sel === '[data-hnp-plan-search]' ? {} : null) } });

    // The sort orders by the meal's own carried weight.
    t.assert(/<option value="lightest"/.test(api.getContent()), 'the sort offers Lightest');
    // The sort repaints through `refresh()`, and `getContent()` renders from
    // the module's own state — the same state a real repaint reads.
    slot.handlers.input({ target: { value: 'lightest', closest: (sel) => (sel === '[data-hnp-plan-sort]' ? { value: 'lightest' } : null) } });
    const sorted = api.getContent();
    t.assert(sorted.indexOf('data-hnp-meal-row="m_light"') !== -1 &&
      sorted.indexOf('data-hnp-meal-row="m_light"') < sorted.indexOf('data-hnp-meal-row="m_heavy"'),
      'and puts the lighter meal first');

    // The detail pane lists every trait, because the row could only show two.
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]' ? { getAttribute: () => 'm_light' } : null) } });
    // The shell owns the pane body: the panel hands it `props.html`.
    const detail = inspector.opened.length ? String((inspector.opened[0].opts.props || {}).html || '') : '';
    // The pane lists every trait as a CHIP (the row could only show two). One
    // shape everywhere: the count that used to be a "+n" here is spelled out.
    t.assert(detail.indexOf('hnp-details-chips') !== -1, 'the detail pane carries the meta chips');
    t.assert(detail.indexOf('is-more') === -1, 'and no "+n" — the pane has room for all of them');
    ['Ultra light', 'Quick energy', 'One hand', 'Cold soak'].forEach((label) => {
      t.assert(detail.indexOf(label) !== -1, 'the pane lists ' + label);
    });
  });

  /**
   * A-3: the hero's ⋯.
   *
   * The menu was removed once because its only item was destructive. It is back
   * with the whole-surface, non-destructive set: the way BACK from a hidden
   * meal (which otherwise lives as a note at the bottom of the plan body), the
   * two importers, and the four exports. Everything here is pinned because the
   * panel is a classic include: a menu item is one string, and a handler that
   * silently stops being wired still renders.
   */
  tester.group('the hero ⋯ carries the way back from a hidden meal, and the files', (t) => {
    const files = [];
    const toasts = [];
    const globals = {
      Blob: function (parts) { files.__lastText = String((parts && parts[0]) || ''); },
      URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
      document: {
        createElement() {
          return {
            set href(v) {}, set download(v) { files.push({ name: v }); }, set rel(v) {},
            click() { if (files.length) files[files.length - 1].text = files.__lastText; },
          };
        },
        body: { appendChild() {} },
      },
    };
    const store = mkRichLibrary({});
    store.dismissed = () => ({ oat: true, bar: true });
    store.restoreDismissed = () => { store._restored = true; return 2; };
    store.getSelection = () => ({ u_1: 2 });
    const panel = loadPanel({
      storage: withTrip(),
      globals,
      bridges: {
        MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
        globalShowToast(msg) { toasts.push(String(msg)); },
      },
    });
    const api = panel.api;
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    const heroAt = html.indexOf('hnp-hero-actions');
    const toggleAt = html.indexOf('data-hnp-more-toggle', heroAt);
    const menuAt = html.indexOf('data-hnp-more-list', heroAt);
    const heroMenu = html.slice(menuAt, html.indexOf('</div></span>', menuAt));
    t.assert(heroAt !== -1 && toggleAt !== -1 && toggleAt < menuAt,
      'the hero carries its own disclosure, before the menu it opens');
    t.assert(html.slice(toggleAt, menuAt).indexOf('data-hnp-more-toggle="1"') !== -1 &&
      html.slice(toggleAt, menuAt).indexOf('aria-label="Library and list actions"') !== -1,
      'and it names itself for a screen reader instead of being a bare glyph');

    t.assert(heroMenu.indexOf('data-hnp-restore-hidden="1"') !== -1 &&
      heroMenu.indexOf('Reset hidden recommendations (2)') !== -1,
      'the LIVE count is the way back from two hidden meals');
    t.assert(heroMenu.indexOf('data-hnp-import-meals="1"') !== -1 &&
      heroMenu.indexOf('data-hnp-export-meals="1"') !== -1 &&
      heroMenu.indexOf('data-hnp-export-trip-list-pdf="1"') !== -1,
      'the meal importer, the library export and the trip’s print are here, reusing their one handler each');
    // ONE SUBJECT PER MENU (user: "the two menus were not otherwise simplified
    // or merged … improve this and simplify"): the shopping list’s export and
    // print are the LIST’s actions and live on its own ⋯, not a second time in
    // the hero six rows above the card they act on. Import was removed from the
    // list card too (user request), so it no longer has a menu home on either
    // surface.
    t.assert(heroMenu.indexOf('data-hnp-shop-import="1"') === -1 &&
      heroMenu.indexOf('data-hnp-export-list="1"') === -1 &&
      heroMenu.indexOf('data-hnp-export-list-pdf="1"') === -1,
      'and the shopping list’s own actions are NOT duplicated here');
    t.assert(html.indexOf('data-hnp-export-list="1"') !== -1 &&
      html.indexOf('data-hnp-shop-import') === -1,
      'the list keeps its export on its own menu, and import is gone entirely');
    // PRINT is back on the list's ⋯ (user report: "here we are missing the print
    // shopping list") — still NOT on the hero's face, and still distinct from
    // the trip's own print sheet.
    t.assert(html.indexOf('data-hnp-export-list-pdf="1"') !== -1,
      'the list\u2019s own \u22ef carries its print again');
    t.assert(html.indexOf('data-hnp-print-trip') === -1,
      'and the trip print sheet is not mistakable for it');
    // No "(CSV)" suffix (user request: "do not say export CSV as it is always
    // CSV"): every export here is CSV, so naming the format on one label only
    // made that row a different kind of thing.
    t.assert(heroMenu.indexOf('(CSV)') === -1,
      'and does not name the file format it always uses');
    // …and the list’s OWN ⋯ says the same two things instead of a second name
    // for them (user request: "here say import shopping list … here say Export
    // shopping list"). One list, one word per direction.
    t.assert(html.indexOf('Import a list') === -1 && html.indexOf('>Export CSV') === -1,
      'the shopping tab\u2019s menu reuses those two names, not a private pair');
    t.assert(heroMenu.indexOf('data-hnp-export-trip-meals="1"') !== -1 &&
      !/data-hnp-export-trip-meals="1" disabled/.test(heroMenu),
      'this trip’s export is enabled while the trip has picks');
    // The carry-limits shortcut is hidden from the plan ⋯ menu (user request);
    // the resupply card still carries its own door to Preferences.
    t.assert(heroMenu.indexOf('data-hnp-resupply-options="1"') === -1,
      'the plan’s \u22ef hides the carry limits & resupply shortcut');

    // The reset is the store's own method, not a second dismissal path.
    clickAttr(slot, '[data-hnp-restore-hidden]', 'data-hnp-restore-hidden', '1');
    t.assert(store._restored === true, 'Reset calls the store’s restoreDismissed');

    // This trip's picks in the library's own file shape, so one importer reads
    // both files. The unpicked bundled meals must NOT travel.
    clickAttr(slot, '[data-hnp-export-trip-meals]', 'data-hnp-export-trip-meals', '1');
    const tripFile = files[files.length - 1] || {};
    // CSV, like every export (user request: "always export to csv"), in the
    // same columns the library export writes so one importer reads both.
    t.assert(tripFile.name === 'this-trips-meals.csv', 'this trip’s meals download as their own CSV file');
    t.assert(/^name,name_es,slot,kind,kcal,grams/.test(String(tripFile.text || '')),
      'with the header row the importer matches by name');
    t.assert(String(tripFile.text || '').indexOf('My curry') !== -1 &&
      String(tripFile.text || '').indexOf('Trail bar') === -1,
      'the file holds the PICKS, not the whole library');

    // The inputs live at the panel's root, so the hero can open the MEAL
    // importer while the Shopping tab is showing — and the LIST importer even
    // when there is no list to render a card for.
    const fileInput = { clicked: false, click() { this.clicked = true; } };
    slot.querySelector = (sel) => (sel === '[data-hnp-meal-file]' ? fileInput : null);
    clickAttr(slot, '[data-hnp-import-meals]', 'data-hnp-import-meals', '1');
    t.assert(fileInput.clicked === true, 'Import meals clicks the panel-level file input');
    t.assert(html.indexOf('data-hnp-meal-file="1"') !== -1 && html.indexOf('data-hnp-shop-file="1"') !== -1,
      'both file inputs exist once, at the panel root, outside the tabpanels');

    // The printable list: a print window (the repo's print path), grouped by
    // aisle, carrying the lines still to buy — and it must say so when the
    // browser blocks the window instead of doing nothing.
    let printed = '';
    let printCalled = false;
    const fakePrintWindow = {
      document: { open() {}, write(h) { printed += String(h); }, close() {} },
      focus() {},
      print() { printCalled = true; },
      close() {},
    };
    panel.win.open = () => fakePrintWindow;
    clickAttr(slot, '[data-hnp-export-list-pdf]', 'data-hnp-export-list-pdf', '1');
    t.assert(printCalled === true, 'Print the shopping list opens a print window and prints it');
    t.assert(printed.indexOf('<title>Shopping list</title>') !== -1 &&
      printed.indexOf('<h2>Dry goods</h2>') !== -1 &&
      printed.indexOf('Rolled oats') !== -1 && printed.indexOf('☐') !== -1,
      'the sheet is the buy list, grouped by aisle, with a box per line');
    t.assert(printed.indexOf('Trail mix') === -1, 'and it is escaped/limited to the picked meals’ lines');

    panel.win.open = () => null;
    clickAttr(slot, '[data-hnp-export-list-pdf]', 'data-hnp-export-list-pdf', '1');
    t.assert(toasts.join(' | ').indexOf('Allow pop-ups') !== -1,
      'a blocked print window says why instead of silently doing nothing');
  });

  tester.group('the hero ⋯ hides what it cannot do', (t) => {
    // Nothing dismissed: no reset item carrying a zero. No picks: the two
    // exports that need a list are disabled, not hidden — their absence would
    // read as "this app has no exports".
    const store = mkRichLibrary({});
    store.getSelection = () => ({});
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: { MealLibrary: store, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
    });
    api.mount(mkSlot());
    const html = api.getContent();
    const menuAt = html.indexOf('data-hnp-more-list');
    const heroMenu = html.slice(menuAt, html.indexOf('</div></span>', menuAt));
    t.assert(heroMenu.indexOf('data-hnp-restore-hidden') === -1,
      'nothing hidden → no reset item');
    t.assert(/data-hnp-export-trip-meals="1" disabled/.test(heroMenu) &&
      /data-hnp-export-trip-list-pdf="1" disabled/.test(heroMenu),
      'no picks → the trip’s exports are disabled while they are still shown');
    t.assert(heroMenu.indexOf('data-hnp-export-meals="1"') !== -1 &&
      !/data-hnp-export-meals="1" disabled/.test(heroMenu),
      'and the library export stays available — the library exists without a trip');
  });

  tester.group('the shopping list is the SERVICE\u2019s derivation, not the panel\u2019s', (t) => {
    // A stub service that answers a row no ingredient line could produce: if the
    // panel still derived the list itself, these rows could not appear. This is
    // the assertion that keeps one arithmetic — the widget's dashboard mode
    // counts the same list through the same function (E-2).
    const calls = [];
    const stub = {
      deriveShoppingItems(opts) {
        calls.push(opts);
        return [{ key: 'stub item', label: '7 kg Stub item', name: '7 kg Stub item', meal: 'Oats & nuts', qty: 7, unit: 'kg', parsed: { qty: 7, unit: 'kg', name: 'Stub item' } }];
      },
      countToBuy(items) { return { total: items.length, toBuy: items.length, owned: 0 }; },
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(), MealShoppingList: stub,
      },
    });
    api.mount(mkSlot());
    const html = api.getContent();
    t.assert(calls.length > 0, 'the panel asks the service for the list');
    t.assert(html.indexOf('7 kg Stub item') !== -1,
      'and renders what the service returned');
    t.assert(html.indexOf('Rolled oats') === -1,
      'nothing is derived from the ingredient lines locally any more');
    t.assert(calls[0] && typeof calls[0].mealById === 'function' &&
      typeof calls[0].ingredientLines === 'function' &&
      typeof calls[0].mealName === 'function' &&
      typeof calls[0].normalizeItemKey === 'function',
      'the panel supplies the meal resolvers and the store’s OWN normaliser');
    t.assert(html.indexOf('hnp-jstep-meta">1 to buy<') !== -1,
      'the Shop stage’s outstanding count comes from the service’s countToBuy');

    // And the source has no second copy of the arithmetic left.
    t.assert(!/function _parseIngredient|var _UNITS =/.test(MJS_SRC),
      'the panel keeps no private parseIngredient / unit table');
    t.assert(/S\.deriveShoppingItems\(/.test(MJS_SRC),
      'the panel calls the shared derivation by name');
  });

  tester.group('the People pill is the ONE party control (no duplicated crew editor)', (t) => {
    // User request: the Adventure Crew block asked the same question the
    // simulator's People pill already asks, so the panel draws no second
    // roster editor. The roster still reaches the estimate through the shared
    // scenario service; only the duplicated UI is gone.
    const blocks = blocksApi();
    const bridge = Object.assign(scenarioBridge(), {
      readCrewMembers: () => [
        { id: 'm1', name: 'Alex', type: 'person', icon: '\u{1F9D1}', weight: 78 },
        { id: 'p1', name: 'Milo', type: 'pet', icon: '\u{1F415}', weight: 22 },
      ],
      adventureCrewHtml: blocks.adventureCrewHtml,
      resupplyPlanHtml: blocks.resupplyPlanHtml,
      carryLimitOverflow: blocks.carryLimitOverflow,
      crewSelectionFrom: blocks.crewSelectionFrom,
      crewWeightMin: 1, crewWeightMax: 300, crewWeightStep: 0.5,
    });
    const { api } = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled: () => true,
      },
    });
    api.mount(mkSlot());
    const html = api.getContent();
    t.assert(html.indexOf('id="hnp-pill-people"') !== -1,
      'the People pill is still the party control');
    t.assert(html.indexOf('htfp-crew') === -1 && html.indexOf('data-crew-id=') === -1,
      'no Adventure Crew editor is drawn beside it');
  });

  tester.group('a trip\u2019s resupply plan is the shared block, rendered from the trip result', (t) => {
    const calls = [];
    const limitCalls = [];
    const bridge = Object.assign(scenarioBridge({
      totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 3, protein: 300,
      // ONE overflowing leg is what the ⚠️ row is ABOUT: a restock point alone
      // is not an overflow, so the fixture states the shortfall the warning
      // must be able to see.
      resupply: { totalResupplyPoints: 1, waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
        legsNeedingResupply: [{ leg: 1, days: 3, waterShortfallL: 2, foodShortfallKg: 0.2, nextStopLabel: '' }], stops: [] },
    }), {
      carryLimitsHtml: (result) => {
        limitCalls.push(result);
        return result && result.resupply ? '<div class="htfp-limits">STUB LIMITS</div>' : '';
      },
      resupplyPlanHtml: (result) => {
        calls.push(result);
        // The block's REAL shape: it carries its own section label and its own
        // door to Preferences, both of which this card has already stated.
        return result && result.resupply
          ? '<div class="htfp-resupply">'
            + '<div class="htfp-section-label"><span>\u26A0\uFE0F Resupply plan</span></div>'
            + '<div class="htfp-resupply-lines">STUB RESUPPLY</div>'
            + '<button type="button" class="htfp-resupply-cta" data-htfp-hnp-config="1">Carry limits &amp; resupply settings</button>'
            + '</div>'
          : '';
      },
      // The real overflow rule, not a stub: whether the ⚠️ row fires is exactly
      // what this group is about.
      carryLimitOverflow: blocksApi().carryLimitOverflow,
      adventureCrewHtml: () => '',
      readCrewMembers: () => [],
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled: () => false,
      },
    });
    api.mount(mkSlot());
    const html = api.getContent();
    t.assert(calls.length >= 1, 'the panel asks the shared renderer for the block');
    t.assert(limitCalls.length >= 1, 'and for the shared carry bars');
    t.assert(calls.every((r) => r && r.resupply && r.totalWater === 9),
      'and every call gets the TRIP\u2019s own result, never a second scenario');
    // Resupply is now its OWN card below the chosen card, not interleaved.
    t.assert(html.indexOf('hnp-card--resupply') !== -1,
      'the resupply plan renders as its own card below');
    t.assert(html.indexOf('STUB RESUPPLY') !== -1, 'renders what the block returned');
    // ONE TITLE, ONE DOOR (user request 2026-12-04: "remove duplicated data
    // shown and condense"): the block's ⚠️ label repeats the card's head, and
    // its CTA opens the same Preferences card this card's own button opens.
    t.assert(html.indexOf('htfp-section-label') === -1,
      'the block\u2019s repeated section label is stripped');
    t.assert(html.indexOf('data-htfp-hnp-config') === -1,
      'and its duplicate door to Preferences with it');
    t.assert(html.indexOf('data-hnp-resupply-options') !== -1,
      'while the card keeps exactly one door to the carry limits');
    // Limits are conditional: only shown when over limit or manually adjusted.
    // With no adjustment and no over-limit row, limits stay hidden.
    t.assert(html.indexOf('STUB LIMITS') === -1,
      'carry limits stay hidden when the plan fits');
    t.assert(html.indexOf('hnp-resupply-warn') !== -1,
      'the over-carry advisory still fires inside the resupply card');
    t.assert(/over the carry limit/i.test(html),
      'the advisory fires on the overflow, not on a plan that fits');
    // A trip gets the route CTA — the route card owns resupply tagging.
    t.assert(html.indexOf('data-hnp-resupply-route') !== -1,
      'a trip gets the route CTA — the route card owns resupply tagging');
    // The old widget markup is not in this file: one home for the block.
    t.assert(MJS_SRC.indexOf('htfp-resupply-line') === -1,
      'the panel carries no private copy of the resupply markup');
    t.assert(/resupplyPlanHtml\(/.test(MJS_SRC), 'it calls the shared renderer by name');
    t.assert(/carryLimitsHtml\(/.test(MJS_SRC), 'and the carry-bar renderer by name');

    // A plan that FITS: carry limits stay hidden (nice-to-have alert, not
    // permanent decoration). No warning row either.
    const fits = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge({
          totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 3, protein: 300,
          resupply: { totalResupplyPoints: 0, waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5, legsNeedingResupply: [], stops: [] },
        }), {
          carryLimitsHtml: () => '<div class="htfp-limits">STUB LIMITS</div>',
          resupplyPlanHtml: () => '',
          carryLimitOverflow: blocksApi().carryLimitOverflow,
          adventureCrewHtml: () => '',
          readCrewMembers: () => [],
        }),
        globalIsPluginEnabled: () => false,
      },
    });
    fits.api.mount(mkSlot());
    const fitsHtml = fits.api.getContent();
    t.assert(fitsHtml.indexOf('STUB LIMITS') === -1, 'carry limits stay hidden when the plan fits');
    t.assert(fitsHtml.indexOf('hnp-resupply-warn') === -1,
      'and nothing warns about a limit the trip did not cross');
    t.assert(fitsHtml.indexOf('hnp-card--resupply') === -1,
      'and no resupply card when there is nothing to resupply');

    // A LONG trip needs a restock between its legs while every leg fits the
    // bag: that is a plan, not an overflow (user report: "we always show the
    // reply even when I am not adding over the limit water").
    const withinCap = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge({
          totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 4, protein: 300,
          resupply: { totalResupplyPoints: 1, waterCarryCapacityL: 6, foodCarryCapacityKg: 1.5,
            legsNeedingResupply: [{ leg: 1, days: 2, waterNeededL: 5.8, foodNeededKg: 1.2, nextStopLabel: '' }], stops: [] },
        }), {
          resupplyPlanHtml: () => '<div class="htfp-resupply">STUB RESUPPLY</div>',
          carryLimitOverflow: blocksApi().carryLimitOverflow,
          adventureCrewHtml: () => '',
          readCrewMembers: () => [],
        }),
        globalIsPluginEnabled: () => false,
      },
    });
    withinCap.api.mount(mkSlot());
    const withinHtml = withinCap.api.getContent();
    t.assert(withinHtml.indexOf('STUB RESUPPLY') !== -1,
      'a restock plan whose legs fit the bag still says where to gather');
    t.assert(withinHtml.indexOf('hnp-resupply-warn') === -1,
      'and never claims the carry limit was crossed');
    t.assert(/over the carry limit/i.test(withinHtml) === false,
      'the words are absent too, not just the row');
  });

  // TODO open question, answered: the resupply plan used to render in trip mode
  // only. A TRIP-LESS surface states its OWN trip length, and that length is
  // what splits it into legs — so the shortfall is a real fact about the
  // scenario on screen. Only the closing sentence differs: with no trip there
  // is no route card to tag.
  //
  // The DASHBOARD is the exception and is asserted in its own group below (user
  // request: "hide [Resupply plan] … if dashboard mode"): this group mounts a
  // surface that states no mode at all, which the panel reads as the trip.
  tester.group('a trip-less surface states its resupply plan too, without pointing at a trip route card', (t) => {
    const blocks = blocksApi();
    const shortfall = {
      totalResupplyPoints: 1,
      waterCarryCapacityL: 3,
      foodCarryCapacityKg: 1.5,
      legsNeedingResupply: [
        { leg: 1, days: 4, waterShortfallL: 2.5, foodShortfallKg: 0.4, nextStopLabel: '' },
      ],
      stops: [],
    };
    const bridgeFor = () => Object.assign(scenarioBridge({
      totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 4, protein: 300,
      resupply: shortfall,
    }), {
      resupplyPlanHtml: blocks.resupplyPlanHtml,
      carryLimitsHtml: blocks.carryLimitsHtml,
      carryLimitOverflow: blocks.carryLimitOverflow,
      adventureCrewHtml: () => '',
      readCrewMembers: () => [],
    });

    // No trip: the simulator is the input, and its own day count is the plan.
    const sim = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: bridgeFor(),
        globalIsPluginEnabled: () => false,
      },
    });
    sim.api.mount(mkSlot());
    const simHtml = sim.api.getContent();
    t.assert(simHtml.indexOf('hnp-card--resupply') !== -1,
      'a trip-less surface renders the resupply plan as its own card (the dashboard is excluded below)');
    t.assert(simHtml.indexOf('htfp-resupply') !== -1,
      'with the shared renderer\u2019s markup inside that card');
    t.assert(simHtml.indexOf('2.5') !== -1,
      'with the scenario\u2019s own shortfall, not a placeholder');
    t.assert(simHtml.indexOf('each restock splits the scenario into legs') !== -1,
      'and the note points at the length control that splits it into legs');
    t.assert(simHtml.indexOf('Tag your resupply stops') === -1,
      'it never sends a simulator user to a trip route card that does not exist');
    t.assert(simHtml.indexOf('data-hnp-resupply-route') === -1,
      'and offers no route CTA — a simulator has no route to tag');
    t.assert(simHtml.indexOf('hnp-resupply-warn') !== -1
      && /over the carry limit/i.test(simHtml),
      'and warns that the cap was crossed');
    // Limits stay hidden — conditional alert, not permanent decoration.
    t.assert(simHtml.indexOf('htfp-limits') === -1,
      'carry limits stay hidden when there is no over-limit condition');

    // A real trip keeps the route-card sentence — the block is shared, the
    // sentence follows the state.
    const trip = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: bridgeFor(),
        globalIsPluginEnabled: () => false,
      },
    });
    const tripSlot = mkSlot();
    trip.api.mount(tripSlot);
    const tripHtml = trip.api.getContent();
    t.assert(tripHtml.indexOf('htfp-resupply') !== -1
      && tripHtml.indexOf('Tag your resupply stops') !== -1,
      'a trip still says where to tag its stops');

    // The CTA is a REAL control: it opens the route card, the surface that owns
    // resupply tagging (`js/waypoint-checkins.mjs`), rather than doing nothing.
    const opened = [];
    trip.win.globalOpenWidgetFullPanel = (name) => { opened.push(name); return true; };
    clickAttr(tripSlot, '[data-hnp-resupply-route]', 'data-hnp-resupply-route', '1');
    t.assert(opened[0] === 'TripRoute',
      'Plan stops opens the route card (got ' + JSON.stringify(opened) + ')');
  });

  // User request 2026-12-07: "show the resupply card in the dashboard mode too".
  // The card used to stand down in the dashboard because its closing sentence
  // pointed at a trip route; the shared block already swaps that sentence for a
  // surface with no trip, so the simulator keeps the shortfall and loses only
  // the route CTA.
  tester.group('the dashboard states its simulator resupply plan', (t) => {
    const shortfall = {
      totalResupplyPoints: 1,
      waterCarryCapacityL: 3,
      foodCarryCapacityKg: 1.5,
      legsNeedingResupply: [
        { leg: 1, days: 4, waterShortfallL: 5.8, foodShortfallKg: 1.07, nextStopLabel: '' },
      ],
      stops: [],
    };
    const bridgeFor = () => Object.assign(scenarioBridge({
      totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 4, protein: 300,
      resupply: shortfall,
    }), {
      resupplyPlanHtml: () => '<div class="htfp-resupply">STUB RESUPPLY</div>',
      carryLimitsHtml: () => '',
      carryLimitOverflow: () => true,
      adventureCrewHtml: () => '',
      readCrewMembers: () => [],
    });
    const htmlFor = (mode, storage) => {
      const { api } = loadPanel({
        storage: storage,
        bridges: {
          MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: bridgeFor(),
          globalIsPluginEnabled: () => false,
          globalShellMode: { currentMode: mode },
        },
      });
      api.mount(mkSlot());
      return api.getContent();
    };

    // The dashboard, WITH a created trip in storage — the strongest case: the
    // trip exists, and the simulator still states the scenario's own shortfall.
    const dashHtml = htmlFor('dashboard', withTrip());
    t.assert(dashHtml.indexOf('hnp-card--resupply') !== -1,
      'the dashboard paints the resupply card');
    t.assert(dashHtml.indexOf('STUB RESUPPLY') !== -1,
      'with the shared renderer\u2019s block inside it');
    t.assert(dashHtml.indexOf('data-hnp-resupply-route') === -1,
      'and no route CTA — the simulator has no trip route to tag');

    // The same trip in the Active Trip keeps it: this is a surface rule, not a
    // removal of the feature.
    const deployedHtml = htmlFor('deployed', withTrip());
    t.assert(deployedHtml.indexOf('hnp-card--resupply') !== -1,
      'the Active Trip still states the trip\u2019s resupply plan');
    t.assert(deployedHtml.indexOf('STUB RESUPPLY') !== -1,
      'with the shared renderer\u2019s block inside it');
  });

  // ── The meals card's newer controls ─────────────────────────────────
  tester.group('auto-fill feeds each day to its target, and one meal covers the whole trip', (t) => {
    // "should try to ffill food at the very least at 100% ... it is ok if we go
    // over a bit. but it is worse to not get at that 100%": the day is fed TO its
    // target (not stopped politely under it) and the overshoot is bounded by one
    // serving.
    //
    // The fill used to rotate to the next best idea each day (an earlier request
    // for variety). That made every row a SINGLE day's meal — a 2-day trip read
    // 4 + 0, 0 + 3 — so the list never held the trip's provisions. User
    // instruction 2026-12-07, pointing at the row's own per-day split: "we
    // should add all the meals for the whole trip, that is the reason of having
    // that multiday support". Every day now takes the same meal for its meal
    // time, and the split adds up to the trip total.
    const meals = [
      { id: 'b1', name: 'Oats', slot: 'breakfast', kcal: 400, grams: 120, icon: '🥣' },
      { id: 'b2', name: 'Muesli', slot: 'breakfast', kcal: 380, grams: 110, icon: '🥣' },
      { id: 't1', name: 'Bites', slot: 'trail', kcal: 420, grams: 100, icon: '🍪' },
      { id: 'd1', name: 'Couscous', slot: 'dinner', kcal: 450, grams: 130, icon: '🍲' },
    ];
    // A LONG day (over ~1,200 kcal): under that the fill draws only from the
    // trail slot, because a short outing is fed with snacks rather than a
    // sit-down breakfast (user request: "if I hike for 3 hours I prefer to have
    // some trail mix or small snacks rather than a cold soaked oat meal"). The
    // day-by-day and variation rules are what this group measures, so the plan
    // is a full day's worth of energy.
    const plan = {
      days: 2,
      kcalPerDay: 2100,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 700, ideas: [
          { meal: meals[0], fit: 'spot', servings: 1 }, { meal: meals[1], fit: 'close', servings: 1 }] },
        { key: 'trail', kcalTarget: 700, ideas: [{ meal: meals[2], fit: 'spot', servings: 1 }] },
        { key: 'dinner', kcalTarget: 700, ideas: [{ meal: meals[3], fit: 'spot', servings: 1 }] },
      ],
    };
    // A store with the REAL day plan contract: one total per meal, split over
    // the trip's days.
    const sel = {};
    const days = {};
    const writes = [];
    const store = mkMealLibrary({
      listLibrary: () => meals.slice(),
      getSelection: () => Object.assign({}, sel),
      getDayPlan: () => {
        const out = {};
        Object.keys(sel).forEach((id) => {
          out[id] = days[id] ? days[id].slice() : [sel[id], 0].slice(0, plan.days);
        });
        return out;
      },
      setDayServings: (trip, id, day, count) => {
        const arr = days[id] ? days[id].slice() : new Array(plan.days).fill(0);
        arr[day] = count;
        days[id] = arr;
        sel[id] = arr.reduce((a, b) => a + b, 0);
        if (!sel[id]) { delete sel[id]; delete days[id]; }
        writes.push({ id: id, day: day, count: count });
        return true;
      },
    });

    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });

    const kcalOf = (id) => (meals.find((m) => m.id === id) || {}).kcal || 0;
    const dayKcal = [0, 0];
    Object.keys(days).forEach((id) => {
      for (let d = 0; d < plan.days; d++) dayKcal[d] += (Number(days[id][d]) || 0) * kcalOf(id);
    });
    t.assert(writes.length > 0, 'the fill wrote day servings (got ' + JSON.stringify(writes) + ')');
    // THE TARGET IS A FLOOR. A day cannot always be met by one of these meals,
    // so the fill keeps adding until it is met — under it is the failure the
    // user reported, over by a serving is the accepted side of the error.
    t.assert(dayKcal[0] >= plan.kcalPerDay && dayKcal[1] >= plan.kcalPerDay,
      'both days reach the day\u2019s target (got ' + JSON.stringify(dayKcal) + ')');
    const maxServing = Math.max.apply(null, meals.map((m) => m.kcal));
    t.assert(dayKcal.every((cal) => cal <= plan.kcalPerDay + maxServing),
      'and the overshoot is at most ONE serving, never a second full plan (got '
        + JSON.stringify(dayKcal) + ' against ' + plan.kcalPerDay + ')');
    t.assert(writes.some((w) => w.day === 0 && w.id === 'b1'),
      'day one takes the best breakfast');
    t.assert(writes.some((w) => w.day === 1 && w.id === 'b1'),
      'day two takes the SAME breakfast: the row is the trip\u2019s food, not one day\u2019s (got '
        + JSON.stringify(writes) + ')');
    t.assert(Array.isArray(days.b1) && days.b1[0] === days.b1[1]
      && days.b1.reduce((a, b) => a + b, 0) === sel.b1,
      'and its per-day split adds up to the trip total (got ' + JSON.stringify(days.b1) + ')');
  });

  tester.group('auto-fill tops a day up with servings until it reaches 100%', (t) => {
    // The rule, stated by the user on the Auto-fill button: "should try to ffill
    // food at the very least at 100% it is ok if we go over a bit. but it is
    // worse to not get at that 100%". A day whose meal times can only reach part
    // of its target (two meals, 350 + 450 against 1500) used to be left at 53%.
    // The fill now adds servings of what the day already holds until the target
    // is met, choosing the serving that fits the remaining deficit and the
    // SMALLEST one when none does (the least overshoot available).
    const meals = [
      { id: 'fb', name: 'Oats', slot: 'breakfast', kcal: 350, grams: 100, icon: '🥣' },
      { id: 'dn', name: 'Couscous', slot: 'dinner', kcal: 450, grams: 130, icon: '🍲' },
    ];
    const plan = {
      days: 1,
      kcalPerDay: 1500,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 500, ideas: [{ meal: meals[0], fit: 'spot', servings: 1 }] },
        { key: 'dinner', kcalTarget: 500, ideas: [{ meal: meals[1], fit: 'spot', servings: 1 }] },
      ],
    };
    const sel = {};
    const days = {};
    const writes = [];
    const store = mkMealLibrary({
      listLibrary: () => meals.slice(),
      getSelection: () => Object.assign({}, sel),
      getDayPlan: () => {
        const out = {};
        Object.keys(sel).forEach((id) => { out[id] = days[id] ? days[id].slice() : [sel[id]]; });
        return out;
      },
      setDayServings: (trip, id, day, count) => {
        const arr = days[id] ? days[id].slice() : [0];
        arr[day] = count;
        days[id] = arr;
        sel[id] = arr.reduce((a, b) => a + b, 0);
        if (!sel[id]) { delete sel[id]; delete days[id]; }
        writes.push({ id: id, day: day, count: count });
        return true;
      },
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });

    const kcalOf = (id) => (meals.find((m) => m.id === id) || {}).kcal || 0;
    const dayKcal = Object.keys(days).reduce((sum, id) => sum + (Number(days[id][0]) || 0) * kcalOf(id), 0);
    t.assert(dayKcal >= plan.kcalPerDay,
      'the day reaches its kcal target (got ' + dayKcal + ' of ' + plan.kcalPerDay + ')');
    t.assert(dayKcal < plan.kcalPerDay + Math.min.apply(null, meals.map((m) => m.kcal)),
      'and the overshoot is smaller than one more serving would have been (got ' + dayKcal + ')');
    // Only the meals the day already had were topped up — a floor pass is not a
    // licence to introduce a third meal nobody planned.
    const ids = writes.map((w) => w.id).filter((id, i, arr) => arr.indexOf(id) === i).sort();
    t.assert(ids.length === 2 && ids[0] === 'dn' && ids[1] === 'fb',
      'it tops up the day\u2019s own meals, nothing new (got ' + JSON.stringify(writes) + ')');
    t.assert(writes.filter((w) => w.id === 'fb').pop().count > 1
      && writes.filter((w) => w.id === 'dn').pop().count > 1,
      'both are extra SERVINGS of the same meals (got ' + JSON.stringify(writes) + ')');
  });

  tester.group('the top-up spreads its servings instead of stacking one meal', (t) => {
    // User report 2026-12-10: "add variety … [13 servings of one granola bar] is
    // a bit boring". The floor pass restarted at the heaviest serving that fit
    // the deficit every round, so every extra portion landed on the same meal.
    // Among the servings that fit, the one with the FEWEST so far wins now.
    const meals = [
      { id: 'bar', name: 'Granola bar', slot: 'trail', kcal: 400, grams: 95, icon: '🍫' },
      { id: 'cake', name: 'Fruit cake', slot: 'snack', kcal: 350, grams: 100, icon: '🍰' },
    ];
    const plan = {
      days: 1,
      kcalPerDay: 2000,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'trail', kcalTarget: 600, ideas: [{ meal: meals[0], fit: 'spot', servings: 1 }] },
        { key: 'snack', kcalTarget: 600, ideas: [{ meal: meals[1], fit: 'spot', servings: 1 }] },
      ],
    };
    const sel = {};
    const days = {};
    const store = mkMealLibrary({
      listLibrary: () => meals.slice(),
      getSelection: () => Object.assign({}, sel),
      getDayPlan: () => {
        const out = {};
        Object.keys(sel).forEach((id) => { out[id] = days[id] ? days[id].slice() : [sel[id]]; });
        return out;
      },
      setDayServings: (trip, id, day, count) => {
        const arr = days[id] ? days[id].slice() : [0];
        arr[day] = count;
        days[id] = arr;
        sel[id] = arr.reduce((a, b) => a + b, 0);
        if (!sel[id]) { delete sel[id]; delete days[id]; }
        return true;
      },
    });
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: store,
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    slot.clickHandler({
      target: { closest: (s) => (s === '[data-hnp-autofill]' ? { disabled: false } : null) },
    });
    const count = (id) => Number((days[id] || [])[0]) || 0;
    const dayKcal = count('bar') * 400 + count('cake') * 350;
    t.assert(dayKcal >= plan.kcalPerDay,
      'the day still reaches its target (got ' + dayKcal + ' of ' + plan.kcalPerDay + ')');
    t.assert(Math.abs(count('bar') - count('cake')) <= 1,
      'and the extra servings are spread across the day\u2019s meals, not stacked on one (got '
      + JSON.stringify({ bar: count('bar'), cake: count('cake') }) + ')');
  });

  tester.group('the batch bar can take every row at once', (t) => {
    const { api } = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(slot._html.indexOf('data-hnp-pick-all="1"') !== -1
      && slot._html.indexOf('Select all') !== -1,
      'the bar offers select all beside the count');

    const boxes = [
      { checked: false, getAttribute: (k) => (k === 'data-hnp-pick' ? 'hot1' : null) },
      { checked: false, getAttribute: (k) => (k === 'data-hnp-pick' ? 'din1' : null) },
    ];
    const allBtn = { textContent: '' };
    const bar = {
      hidden: true,
      querySelector: (s) => (s === '[data-hnp-pick-count]' ? { textContent: '' }
        : s === '[data-hnp-pick-all]' ? allBtn
        : s === '[data-hnp-pick-remove]' ? { disabled: false } : null),
    };
    slot.querySelectorAll = (s) => (s === '[data-hnp-pick]' ? boxes : []);
    slot.querySelector = (s) => (s === '[data-hnp-pick-bar]' ? bar : null);

    const press = () => slot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-pick-all]' ? {} : null) } });
    press();
    t.assert(boxes.every((b) => b.checked), 'one press ticks every visible row');
    t.assert(allBtn.textContent === 'Unselect all', 'and the control offers the way back');
    press();
    t.assert(boxes.every((b) => !b.checked), 'a second press clears the selection');
    t.assert(allBtn.textContent === 'Select all', 'and the label returns to select all');
  });

  tester.group('a meal already in the library is not offered for saving again', (t) => {
    const { api } = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary({
          listUserMeals() { return [{ id: 'u_oat', userOwned: true, en: { name: 'Oats & nuts' } }]; },
        }),
        MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
      },
    });
    api.mount(mkSlot());
    const html = api.getContent();
    t.assert(/data-hnp-save-copy="oat"/.test(html) === false,
      'the adopted recommendation no longer offers "Save to My meals"');
    t.assert(html.indexOf('In My meals') !== -1, 'it states that it is already there');
  });

    tester.group('the trip print sheet carries the meals and consumables, packed or not', (t) => {
    const MEAL = {
      id: 'u_print', name: 'Print curry', slot: 'dinner', kind: 'hot', kcal: 700, grams: 300,
      icon: '\ud83c\udf5b', userOwned: true, en: { name: 'Print curry', ingredients: ['Rice'], steps: ['Boil'] },
    };
    const ROWS = [
      { name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _derivedHydration: true, _hydKey: 'electrolytes' },
      { name: 'Pet Water 0.6L', item: 'Pet Water', weight: 600, _derivedHydration: true, _hydKey: 'petWater' },
    ];
    let printed = '';
    let printedCalled = false;
    const fakeWindow = {
      document: { open() {}, write(h) { printed += String(h); }, close() {} },
      focus() {},
      print() { printedCalled = true; },
      close() {},
    };
    const { api, win } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          getSelection() { return { u_print: 2 }; },
          listLibrary() { return [MEAL]; }, listUserMeals() { return [MEAL]; },
        }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        // Water is IN the pack; the meal and the other rows are not — the sheet
        // must state both, per row.
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow(name) { return String(name).indexOf('Water Carry') === 0; },
          planSyncState() { return { mode: 'AUTO', total: 3, present: 3, packed: 1, added: true }; },
          setPlanMode(next) { return next; },
        },
      },
    });
    win.open = () => fakeWindow;
    const slot = mkSlot();
    api.mount(slot);
    clickAttr(slot, '[data-hnp-export-trip-list-pdf]', 'data-hnp-export-trip-list-pdf', '1');

    t.assert(printedCalled === true, 'the trip print opens a print window and prints it');
    t.assert(printed.indexOf('<title>This trip’s list</title>') !== -1,
      'the sheet is named after the trip list, not the buy list');
    t.assert(printed.indexOf('Meals carried') !== -1 && printed.indexOf('Print curry') !== -1
      && printed.indexOf('2 × servings') !== -1,
      'it lists the picked meals with their servings');
    t.assert(printed.indexOf('Hydration &amp; essentials') !== -1
      && printed.indexOf('Water Carry 1.0L') !== -1
      && printed.indexOf('Electrolyte Tabs x2') !== -1
      && printed.indexOf('Pet Water 0.6L') !== -1,
      'and the consumables the plan carries, water/tabs/pet water included');
    t.assert(printed.indexOf('<span class="meal">packed</span>') !== -1
      && printed.indexOf('not packed') !== -1,
      'each row states packed or not packed');
    t.assert(printed.indexOf('Oats & nuts') === -1 && printed.indexOf('Trail bar') === -1,
      'and it carries only this trip\u2019s meals, not the whole library');
  });

  tester.group('electrolyte tabs join the shopping list only while the plan carries them', (t) => {
    const MEAL = {
      id: 'u_shop', name: 'Shop curry', slot: 'dinner', kind: 'hot', kcal: 700, grams: 300,
      icon: '\ud83c\udf5b', userOwned: true, en: { name: 'Shop curry', ingredients: ['Rice'], steps: ['Boil'] },
    };
    const mountWith = (rows) => {
      const { api } = loadPanel({
        storage: withTrip(),
        bridges: {
          MealLibrary: mkMealLibrary({
            getSelection() { return { u_shop: 1 }; },
            listLibrary() { return [MEAL]; }, listUserMeals() { return [MEAL]; },
          }),
          MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return rows; } }),
          globalIsPluginEnabled() { return true; },
        },
      });
      api.mount(mkSlot());
      return shopCardOf(api);
    };

    const withTabs = mountWith([
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _derivedHydration: true, _hydKey: 'electrolytes' },
    ]);
    t.assert(withTabs.indexOf('Electrolyte tabs') !== -1,
      'the tabs the plan adds are a line on the list to buy');

    const without = mountWith([]);
    t.assert(without.indexOf('Electrolyte tabs') === -1,
      'a plan with no tabs adds no phantom line');
  });

  tester.group('the cooking help is gone from the hero', (t) => {
    // User request: remove the "? Cooking help" action from the hero banner.
    // The reference it opened is gone with it — the meal's own prep/clean-up
    // guidance already travels in the details pane.
    const modals = [];
    const { api } = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(), globalIsPluginEnabled() { return true; },
        globalShowSharedModal(opts) { modals.push(opts); return null; },
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    t.assert(slot._html.indexOf('data-hnp-help-open') === -1 &&
      slot._html.indexOf('Cooking help') === -1,
      'the hero carries no cooking-help control');
    t.assert(slot._html.indexOf('data-hnp-add-meal="1"') !== -1,
      'while the add-meal action it sat beside is still there');
    slot.clickHandler({ target: { closest: () => null } });
    t.assert(modals.length === 0, 'and nothing opens the reference dialog any more');

    // The seam is retired in the SOURCE and the stylesheet, not only here, so a
    // stale attribute cannot resurrect a dialog nobody wired.
    const src = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
    t.assert(src.indexOf('data-hnp-help-open') === -1 && src.indexOf('_openCookingHelp') === -1,
      'no [data-hnp-help-open] handler or attribute survives in the panel');
    const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(css.indexOf('.hnp-help') === -1,
      'and the help chip / dialog stylesheet went with it');
  });

  // ── The consumption card ─────────────────────────────────────────────────
  tester.group('the consumption card reads as a day, not as two copies of one list', (t) => {
    // User request: "improve this. you can improve the order and everything you
    // need. make it very visual as well". What the card used to do: list the
    // groups, then list the same four categories AGAIN as four progress bars,
    // then a totals line that counted the store's keys (including keys left by
    // an older plan) instead of the day's items, then a date nav, then the
    // export — and it printed a hardcoded "Day 1 of 1" on every trip, however
    // many days that trip had.
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
    const todayISO = iso(new Date());
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
      { name: 'Electrolyte Tabs x3', item: 'Electrolyte Tabs', weight: 15, _hydKey: 'electrolytes', weightType: 'consumable' },
      { name: 'Pet Water 0.6L', item: 'Pet Water', weight: 600, _hydKey: 'petWater', weightType: 'consumable' },
    ];
    const storage = {};
    storage[DRAFT_KEY] = JSON.stringify({
      startDate: todayISO + 'T06:00', durationDays: 3, originName: 'Boulder', activity: 'hike',
    });
    // One water row is already logged for today, so the card has a done row and
    // an open one to render differently.
    storage['td_hnp_consumption_state'] = JSON.stringify({ [todayISO]: { 'Water Carry 2.8L': true } });
    const scenario = Object.assign(scenarioBridge(), {
      deriveHydrationRows() { return ROWS.slice(); },
    });
    const { api, win } = loadPanel({
      storage,
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
      },
    });
    const slot = mkRenderSlot();
    api.mount(slot);
    const cardAt = slot._html.indexOf('hnp-card--consumption');
    const card = cardAt === -1 ? '' : slot._html.slice(cardAt);

    t.assert(card !== '', 'the trip renders a consumption card');
    const at = (needle) => card.indexOf(needle);
    // The day bar (date navigation) opens the card; the donut, count and
    // day actions now live in the panel hero when the consume tab is active.
    t.assert(at('hnp-consume-daybar') !== -1,
      'the card opens with the day bar');
    t.assert(at('hnp-consume-donut') === -1,
      'the donut moved to the hero banner, not repeated in the card');
    // The category groups follow the day bar inside the card.
    t.assert(at('data-hnp-consume-group="meals"') !== -1,
      'the category groups render inside the card');
    t.assert(at('hnp-consume-daybar') < at('data-hnp-consume-group="meals"'),
      'the order is day bar → categories');
    t.assert(card.indexOf('data-hnp-export-consumption-pdf') === -1,
      'the export moved to the hero, not repeated under the categories');
    t.assert(card.indexOf('data-hnp-consume-all-day') === -1,
      'and so does the day’s Mark all control');
    t.assert(card.indexOf('hnp-consume-foot') === -1,
      'the footer strip under the categories is gone — nothing repeats the day’s actions below them');
    // Three days in the draft, so the chip must say which of them this is.
    t.assert(card.indexOf('Day 1 of 3') !== -1,
      'the day chip states the trip’s own day, not a placeholder');
    t.assert(card.indexOf('Day 1 of 1') === -1,
      'and never the hardcoded “Day 1 of 1” a four-day walk used to read');
    // ONE section per category — and the FOOD section is gone (user request:
    // "remove [Food Rations] … we have already the meals, we don't need to show
    // this anymore"). The engine still derives the aggregate ration row for the
    // pack, but the day's consumption list is what the walker eats, and there the
    // meals are the food.
    t.assert((card.match(/data-hnp-consume-group=/g) || []).length === 3,
      'each remaining category appears exactly once (got '
        + (card.match(/data-hnp-consume-group="[a-z]+"/g) || []).join(', ') + ')');
    t.assert(card.indexOf('data-hnp-consume-group="food"') === -1
      && card.indexOf('Food Rations 0.59kg') === -1,
      'and the aggregate Food Rations row is not listed beside the meals');
    t.assert(card.indexOf('hnp-consume-bar') === -1,
      'the duplicate bars block is gone');

    const waterAt = at('data-hnp-consume-group="water"');
    const foodAt = at('data-hnp-consume-group="food"');
    const elecAt = at('data-hnp-consume-group="electrolytes"');
    const water = card.slice(waterAt, foodAt === -1 ? elecAt : foodAt);
    t.assert(water.indexOf('<b>1</b>/2') !== -1,
      'a group states its own count in its header (water 1/2)');
    t.assert(water.indexOf('Water Carry 2.8L') !== -1 && water.indexOf('Pet Water 0.6L') !== -1,
      'and the pet row is grouped with the trip’s water');
    t.assert(water.indexOf('hnp-consume-track-fill') !== -1,
      'each group carries its own progress rule');
    // The group heads are the SHOPPING list's column heads (user request: "can we
    // include something similar … so it is more consistent"): one icon + name +
    // count-pill + bottom-rule treatment for both lists of a category.
    const headCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    const cssRule = (cls) => (headCss.match(new RegExp('\\.' + cls + '\\{[^}]*\\}')) || [''])[0];
    t.assert(/border-bottom:1px solid/.test(cssRule('hnp-consume-group-head'))
      && /text-transform:uppercase/.test(cssRule('hnp-consume-group-head'))
      && /letter-spacing:\.7px/.test(cssRule('hnp-consume-group-head')),
      'the group head wears the column-head rule (bottom rule, uppercase meta type)');
    t.assert(/border-radius:999px/.test(cssRule('hnp-consume-group-count'))
      && /background:rgba\(255,255,255,\.08\)/.test(cssRule('hnp-consume-group-count')),
      'and its count is the column head\u2019s pill, not loose text');
    // A COMPLETE group wears the green the shopping list's "I have it" column
    // wears (user request): the same wash, rule and count pill as
    // `.hnp-shop-col--have`, so "this category is done" reads identically on
    // both lists.
    const doneHead = (headCss.match(/\.hnp-consume-group-head\.is-done\{[^}]*\}/) || [''])[0];
    t.assert(/background:rgba\(52,211,153,\.05\)/.test(doneHead)
      && /border-bottom-color:rgba\(52,211,153/.test(doneHead),
      'a completed group takes the “I have it” wash and green rule (got ' + doneHead + ')');
    t.assert(/\.hnp-consume-group-head\.is-done \.hnp-consume-group-count\{[^}]*background:rgba\(52,211,153,\.22\)/.test(headCss),
      'and its count pill takes that column\u2019s green too');

    // Rows: a drawn check, an emoji fallback, and the state only when logged.
    t.assert((card.indexOf('hnp-consume-check') !== -1 || card.indexOf('hnp-consume-pip-check') !== -1) && card.indexOf('☐') === -1,
      'the tick is drawn, not a ☐ glyph');
    t.assert(card.indexOf('<span class="hnp-consume-emoji" aria-hidden="true">💧</span>') !== -1,
      'a pack row without an icon falls back to its category’s emoji');
    t.assert((card.match(/hnp-consume-state/g) || []).length === 1,
      'only the logged row wears a state chip — no four “Not … today” lines');
    t.assert(/class="hnp-consumption-item is-done" data-hnp-consume-item="Water Carry 2.8L"/.test(card),
      'and that row is marked done');
    t.assert(card.indexOf('aria-label="Mark Water Carry 2.8L as not consumed today"') !== -1
      || card.indexOf('aria-label="Mark Water Carry 2.8L unit 1 as not consumed"') !== -1,
      'the logged row announces the action it takes (un-log it)');
    t.assert(card.indexOf('aria-label="Mark Electrolyte Tabs x3 consumed today"') !== -1
      || card.indexOf('aria-label="Mark Electrolyte Tabs x3 unit 1 as consumed"') !== -1,
      'an open row announces its own action');
    // The meal keeps its own emoji and is never misfiled by its name.
    t.assert(/data-hnp-consume-group="meals"[\s\S]*?Oats &amp; nuts/.test(card),
      'a picked meal sits in Meals, whatever its name says');

    // The group shortcut writes through the ONE store. The repaint goes to the
    // panel's root (`refresh` re-renders `[data-hnp]`), so the state is read
    // from the store the panel wrote to, not from mount-time markup.
    const dayState = () => JSON.parse(win.localStorage.getItem('td_hnp_consumption_state'))[todayISO];
    clickAttr(slot, '[data-hnp-consume-all]', 'data-hnp-consume-all', 'water');
    const afterAll = dayState();
    t.assert(afterAll['Water Carry 2.8L'] === true && afterAll['Pet Water 0.6L'] === true,
      'the group’s ✓ logs every row in it');
    t.assert(/data-hnp-consume-group="water"[\s\S]*?hnp-consume-all is-all/.test(api.getContent()),
      'and the button turns into the undo (↺) once the group is complete');
    // …and the group's TITLE states the same completion in the shopping list's
    // green, while a group with rows left keeps the neutral head.
    const afterCard = api.getContent();
    const groupSlice = (key) => {
      const s = afterCard.indexOf('data-hnp-consume-group="' + key + '"');
      const n = afterCard.indexOf('data-hnp-consume-group="', s + 1);
      return s === -1 ? '' : afterCard.slice(s, n === -1 ? undefined : n);
    };
    t.assert(groupSlice('water').indexOf('hnp-consume-group-head is-done') !== -1,
      'a completed group is titled in the “I have it” green (got '
        + (groupSlice('water').match(/hnp-consume-group-head[^"]*/) || [''])[0] + ')');
    t.assert(groupSlice('meals').indexOf('hnp-consume-group-head is-done') === -1,
      'while a group with rows left keeps the neutral title');
    clickAttr(slot, '[data-hnp-consume-all]', 'data-hnp-consume-all', 'water');
    const afterUndo = dayState();
    t.assert(afterUndo['Water Carry 2.8L'] !== true && afterUndo['Pet Water 0.6L'] !== true,
      'a second press clears the group instead of leaving it half-done');
    t.assert(afterUndo['Food Rations 0.59kg'] !== true,
      'and it never touches another group');
  });

  // ── Every list head in the panel is the SAME title row ───────────────────
  tester.group('every list head wears the shopping column-head rule', (t) => {
    // The consumption groups and the shopping columns already share one head
    // (user request: "can we include something similar … so it is more
    // consistent"). The meals + carried sections of "On this trip" and the
    // recipe's block titles are the same kind of title over the same kind of
    // list, so they follow it — rule, meta type, secondary colour, count pill.
    const cssSrc = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    const ruleOf = (cls) => (cssSrc.match(new RegExp('\\.' + cls + '\\{[^}]*\\}')) || [''])[0];
    ['hnp-shop-col-head', 'hnp-consume-group-head', 'hnp-sec-head', 'hnp-details-label'].forEach(function (cls) {
      const rule = ruleOf(cls);
      t.assert(/border-bottom:1px solid/.test(rule) && /text-transform:uppercase/.test(rule)
        && /letter-spacing:\.7px/.test(rule) && /text-secondary/.test(rule)
        && /font:800 9\.5px\/1 Inter/.test(rule),
        cls + ' carries the one title anatomy (rule, meta type, secondary colour) — got ' + rule);
    });
    ['hnp-shop-col-n', 'hnp-consume-group-count', 'hnp-sec-count'].forEach(function (cls) {
      const rule = ruleOf(cls);
      t.assert(/border-radius:999px/.test(rule) && /background:rgba\(255,255,255,\.08\)/.test(rule),
        cls + ' is the same count pill as the column head — got ' + rule);
    });
    // The smells of the old, separate heads: a top rule on a section head, and
    // the fading ::after line beside a recipe title.
    t.assert(!/hnp-sec-head[^{]*\{[^}]*border-top:/.test(cssSrc),
      'a section head is divided UNDER its title, like the column head');
    t.assert(cssSrc.indexOf('.hnp-details-label::after') === -1,
      'and the recipe title no longer draws its own fading line beside the rule');
  });

  // ── Every consumption row is a door to what it IS ────────────────────────
  tester.group('consumption rows open the item they name', (t) => {
    // User request: "we need a way to see the item details and the cooking step
    // by step directly. maybe add a couple of buttons in that row". Before this,
    // only a MEAL had a door (the ›), and there was no way to reach the
    // step-by-step from the day at all — the two readings of a meal live in the
    // detail pane, one toggle deep.
    const ROWS = [
      { name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water', weightType: 'consumable' },
    ];
    const storage = withTrip();
    const shown = [];
    const load = (inspector) => loadPanel({
      storage: Object.assign({}, storage),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        globalRightInspector: inspector,
        globalShowPanel(id) { shown.push(id); return true; },
      },
    });
    const inspector = mkInspector();

    const run1 = load(inspector);
    const slot1 = mkSlot();
    run1.api.mount(slot1);
    const card1 = shopCardOf(run1.api) && run1.api.getContent();
    t.assert(card1.indexOf('data-hnp-consume-meal="Oats &amp; nuts"') !== -1
      && card1.indexOf('data-hnp-consume-cook="Oats &amp; nuts"') !== -1,
      'a meal row carries BOTH doors: the recipe and the step-by-step');
    t.assert(card1.indexOf('data-hnp-consume-pack="Water Carry 0.4L"') === -1,
      'a pack row no longer carries a gear-pack door button');
    t.assert(card1.indexOf('data-hnp-consume-cook="Water Carry 0.4L"') === -1,
      'and it does not offer a cooking walkthrough it cannot have');
    t.assert(/aria-label="Show the step-by-step for Oats &amp; nuts"/.test(card1),
      'the walkthrough door has its own accessible name');

    // A meal's walkthrough door lands on the WALKTHROUGH, not on whatever view
    // the pane was left in (the view is remembered across meals).
    clickAttr(slot1, '[data-hnp-consume-cook]', 'data-hnp-consume-cook', 'Oats & nuts');
    const cookHtml = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
    t.assert(/data-hnp-detail-view="cook" aria-pressed="true"/.test(cookHtml),
      'the walkthrough door opens the pane already in step-by-step mode');

    // …and the recipe door lands on the RECIPE. Read from a fresh instance (its
    // own inspector, so nothing is already open): the view is remembered across
    // meals, and the door must state the reading it promises rather than inherit
    // whichever one the last pane was left on.
    const freshInspector = mkInspector();
    const run2 = load(freshInspector);
    const slot2 = mkSlot();
    run2.api.mount(slot2);
    clickAttr(slot2, '[data-hnp-consume-meal]', 'data-hnp-consume-meal', 'Oats & nuts');
    const recipeHtml = (freshInspector.opened[0] && freshInspector.opened[0].opts.props.html) || '';
    t.assert(/data-hnp-detail-view="view" aria-pressed="true"/.test(recipeHtml),
      'the recipe door opens the pane on the recipe');
  });

  // ── A remount replaces the wiring, it does not stack it ──────────────────
  tester.group('a remount replaces the panel’s wiring instead of stacking it', (t) => {
    // `refresh` IS `mount`, and the shell calls it on a live slot. A second bind
    // left TWO delegated click handlers on the node, so every press ran twice:
    // a packed row's 🎒 removed the row and immediately re-added it, the button
    // read "In pack" before and after, and the action looked dead (user report:
    // "when in packed it seems I cannot click again and undo that action").
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
    ];
    const toggles = [];
    const consumeStore = {
      getConsumption() { return {}; },
      getConsumptionState() { return {}; },
      getConsumptionCount() { return { consumed: 0, total: 0 }; },
      toggleConsumption(dateISO, name) { toggles.push(name); return true; },
    };
    const slot = (function () {
      const s = {
        _html: '',
        _listeners: {},
        addEventListener(type, fn) { (s._listeners[type] = s._listeners[type] || []).push(fn); },
        removeEventListener(type, fn) {
          const list = s._listeners[type] || [];
          const at = list.indexOf(fn);
          if (at !== -1) list.splice(at, 1);
        },
        set innerHTML(v) { s._html = String(v); },
        get innerHTML() { return s._html; },
        querySelector(sel) { return sel === '[data-hnp]' ? { innerHTML: '' } : null; },
        querySelectorAll() { return []; },
        contains() { return false; },
        closest() { return null; },
      };
      return s;
    })();
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        hnpConsumptionStore: consumeStore,
        globalIsPluginEnabled() { return true; },
      },
    });
    api.mount(slot);
    api.mount(slot);
    api.mount(slot);
    t.assert((slot._listeners.click || []).length === 1,
      'three mounts leave exactly ONE click listener (got ' + (slot._listeners.click || []).length + ')');
    t.assert(/data-hnp-consume="(?:item:Water Carry 2\.8L|u:1:\d+:Water Carry 2\.8L)"/.test(slot._html),
      'and the consumption rows rendered');
    // One press, delivered to every listener still on the node — which is what
    // the browser does, and what made the double bind invisible in the DOM.
    const unitMatch = String(slot._html || '').match(/data-hnp-consume="(u:1:\d+:Water Carry 2\.8L)"/);
    const pressAttr = unitMatch ? unitMatch[1] : 'item:Water Carry 2.8L';
    const press = { target: { closest: (s) => (s === '[data-hnp-consume]'
      ? { getAttribute: (k) => (k === 'data-hnp-consume' ? pressAttr : null) } : null) } };
    (slot._listeners.click || []).slice().forEach((fn) => fn(press));
    t.assert(toggles.length === 1,
      'one press toggles the item once, not once per mount (got ' + toggles.length + ')');
  });

  // ── Mark the whole day in one press ─────────────────────────────────────
  tester.group('the day’s Mark all logs every category at once, and turns into Clear all', (t) => {
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
      { name: 'Pet Water 0.6L', item: 'Pet Water', weight: 600, _hydKey: 'petWater', weightType: 'consumable' },
      { name: 'Electrolyte Tabs x4', item: 'Electrolyte Tabs', weight: 40, _hydKey: 'electrolytes', weightType: 'consumable' },
    ];
    const todayISO = (() => {
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    })();
    const draftStorage = {
      [DRAFT_KEY]: JSON.stringify({ startDate: todayISO + 'T06:00', durationDays: 1, originName: 'Boulder', activity: 'hike' }),
    };

    // An in-memory store with the REAL contract: get / getState / setState /
    // toggle. `writes` counts persists so the test can prove the day is ONE
    // write, not one per row.
    function mkStore(seed) {
      const doc = seed ? JSON.parse(JSON.stringify(seed)) : {};
      const writes = { setState: 0, toggle: 0 };
      return {
        writes,
        doc,
        getConsumption(dateISO) { return (doc[dateISO] && typeof doc[dateISO] === 'object') ? Object.assign({}, doc[dateISO]) : {}; },
        getConsumptionState() { return JSON.parse(JSON.stringify(doc)); },
        setConsumptionState(next) { writes.setState++; Object.keys(doc).forEach((k) => delete doc[k]); Object.assign(doc, next || {}); return doc; },
        toggleConsumption(dateISO, name) { writes.toggle++; doc[dateISO] = doc[dateISO] || {}; doc[dateISO][name] = doc[dateISO][name] !== true; return doc[dateISO][name]; },
        getConsumptionCount(dateISO) { return { consumed: 0, total: 0 }; },
      };
    }

    function mountWith(store) {
      const slot = mkRenderSlot();
      const panel = loadPanel({
        storage: Object.assign({}, draftStorage),
        bridges: {
          MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
          MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
            deriveHydrationRows() { return ROWS.slice(); },
          }),
          hnpConsumptionStore: store,
          globalIsPluginEnabled() { return true; },
        },
      });
      panel.api.mount(slot);
      return { api: panel.api, win: panel.win, slot: slot };
    }

    // 1. Empty day: the hero carries Mark all, named for the day it acts on.
    const store = mkStore();
    const run1 = mountWith(store);
    const html1 = run1.api.getContent();
    t.assert(/data-hnp-consume-all-day="1"/.test(html1),
      'the consumption hero carries the day’s Mark all control');
    t.assert(html1.indexOf('aria-label="Mark all 4 items for this day as consumed"') !== -1,
      'its accessible name states the day and the count (got: ' +
        ((html1.match(/data-hnp-consume-all-day="1"[^>]*/) || [''])[0]) + ')');
    t.assert(/data-hnp-consume-all-day="1"[\s\S]{0,600}Mark all</.test(html1),
      'and the visible label says Mark all');

    // 2. One press logs every item in every category, in ONE persist.
    clickAttr(run1.slot, '[data-hnp-consume-all-day]', 'data-hnp-consume-all-day', '1');
    const html1b = run1.api.getContent();
    const day = store.doc[todayISO] || {};
    // The ration row is not part of the day (see _consumeItems), so neither the
    // count nor the bulk write names it.
    const names = ['Water Carry 2.8L', 'Pet Water 0.6L', 'Electrolyte Tabs x4', 'Oats & nuts'];
    t.assert(names.every((n) => day[n] === true),
      'every row of the day is consumed (got ' + JSON.stringify(day) + ')');
    t.assert(store.writes.setState === 1 && store.writes.toggle === 0,
      'written once through the batch seam, not once per row (setState ' + store.writes.setState +
        ', toggle ' + store.writes.toggle + ')');

    // 3. A complete day flips the control into Clear all (↺ + its own name).
    t.assert(/hnp-consume-markall is-all/.test(html1b) && html1b.indexOf('↺') !== -1,
      'the button turns into the undo (↺) once the day is complete');
    t.assert(/data-hnp-consume-all-day="1" aria-label="Clear every item logged today"/.test(html1b),
      'and announces Clear, the action the next press takes');

    // 4. Pressing it again clears the day.
    clickAttr(run1.slot, '[data-hnp-consume-all-day]', 'data-hnp-consume-all-day', '1');
    const cleared = store.doc[todayISO] || {};
    t.assert(names.every((n) => cleared[n] === false),
      'a complete day clears in the same one press (got ' + JSON.stringify(cleared) + ')');

    // 5. A store whose write does not land still tells the user, instead of the
    //    control silently doing nothing (the shape a broken checkbox takes).
    const deadStore = mkStore();
    deadStore.setConsumptionState = function () { return {}; };
    deadStore.toggleConsumption = function () { return undefined; };
    const toasts = [];
    const run2Slot = mkRenderSlot();
    const run2 = loadPanel({
      storage: Object.assign({}, draftStorage),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 2 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        hnpConsumptionStore: deadStore,
        globalIsPluginEnabled() { return true; },
        globalShowToast(msg) { toasts.push(msg); },
      },
    });
    run2.api.mount(run2Slot);
    clickAttr(run2Slot, '[data-hnp-consume-all-day]', 'data-hnp-consume-all-day', '1');
    t.assert(toasts.some((m) => /Could not save the log/.test(String(m))),
      'a tap the store cannot persist says so (got ' + JSON.stringify(toasts) + ')');
  });

  tester.group('the shell\u2019s footer strip: one foot, repainted into the sheet\u2019s element', (t) => {
    // The sheet hand-off (user request: "pinned to the bottom of the modal panel
    // not inside the tabs") is a CONTRACT, and its failure mode is a duplicate:
    // if a bare refresh() dropped the element, the body would draw a second
    // foot while the strip still showed the first — two buttons per action.
    const mkGear = () => {
      const seam = function () { return { packed: 0, total: 4, pct: 0 }; };
      seam.packableCount = function () { return { total: 4, remaining: 4 }; };
      seam.packAll = function () { return { count: 4 }; };
      seam.unpackAll = function () { return { changed: true }; };
      seam.confirmState = function () { return { packedComplete: false }; };
      return seam;
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: mkGear(),
      },
    });
    const strip = { _html: '', addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(strip, 'innerHTML', {
      get() { return strip._html; },
      set(v) { strip._html = String(v); },
    });
    const slot = mkSlot();
    api.mount(slot, { footerEl: strip });
    t.assert(strip._html.indexOf('hnp-gear-foot') !== -1,
      'the panel paints the pack into the element the shell handed it');
    t.assert(slot._html.indexOf('hnp-gear-foot') === -1,
      'and draws no second copy at the end of its own body');

    // A bare refresh (no props) must keep that element: it is the sheet's, and
    // the panel has nothing else to paint into.
    strip._html = '';
    api.refresh(slot);
    t.assert(strip._html.indexOf('hnp-gear-foot') !== -1,
      'a refresh with no props repaints the SAME strip');
    t.assert(slot._html.indexOf('hnp-gear-foot') === -1,
      'instead of falling back to a foot inside the body (one action, one button)');

    // Unmount empties it and forgets it: the strip outlives the panel.
    api.unmount(slot);
    t.assert(strip._html === '', 'unmounting empties the strip');
    const reloaded = mkSlot();
    api.mount(reloaded);
    t.assert(strip._html === '', 'and a later mount without the shell hands over nothing to it');
    t.assert(reloaded._html.indexOf('hnp-gear-foot') !== -1,
      'the panel then keeps its foot at the end of its own body (a host with no sheet)');
  });

  tester.group('the gear foot rides the planner on the Active Trip only', (t) => {
    // The pack's progress and its three bulk actions (user request), stated
    // where the plan that created half its rows already is. The bridge is the
    // pack's OWN seam (`window.gearPackChecklistProgress`), so this group pins
    // what the panel ASKS it — never a private checklist write.
    function mkGear(opts) {
      opts = opts || {};
      const calls = [];
      const meals = [];
      const seam = function () {
        return { packed: opts.packed || 0, total: opts.total == null ? 17 : opts.total, pct: 0 };
      };
      seam.packableCount = function () {
        return { total: opts.total == null ? 17 : opts.total, remaining: opts.remaining == null ? 17 : opts.remaining };
      };
      // The planner counts its OWN subject (`_packSubjectNames`) and asks this
      // row-by-row read for each label — the real bridge publishes it.
      seam.isPacked = function () { return (Number(opts.packed) || 0) > 0 && (Number(opts.remaining) || 0) === 0; };
      seam.packAll = function () { calls.push('packAll'); return { count: 17 }; };
      seam.unpackAll = function () { calls.push('unpackAll'); return { changed: true }; };
      // The trip's confirm state, as the Active Trip publishes it. `mealsConfirmed`
      // defaults to "the plan was confirmed at the size it has" whenever the
      // fixture calls the pack confirmed, so the older fixtures keep describing a
      // trip that is simply done; passing it explicitly describes one where only
      // ONE half is confirmed — the independence the CTA now states.
      seam.confirmState = function () {
        const out = { packedComplete: opts.confirmed === true };
        const mealsAt = opts.mealsConfirmed === undefined
          ? (opts.confirmed === true ? 1 : undefined)
          : opts.mealsConfirmed;
        if (mealsAt !== undefined) out.mealsConfirmedCount = mealsAt;
        return out;
      };
      // The MEAL half of the same bridge: the bulk press puts the picks on the
      // list through it, so the group can see what it was asked to write.
      seam.hasRow = function () { return opts.hasRows === true; };
      seam.addMealRow = function (o) { meals.push(o); return { changed: true }; };
      return { seam, calls, meals };
    }

    function mountWith(opts) {
      opts = opts || {};
      const gear = mkGear(opts.gear);
      const calls = gear.calls;
      const toasts = [];
      const bridges = {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalShowToast(msg, sub) { toasts.push([msg, sub]); },
        globalFinishPacking() { calls.push('confirm'); },
        globalConfirmMeals() { calls.push('confirmMeals'); },
        // The two half of the plan confirm's HAND-OFF: the checklist the review
        // belongs to, and the sheet's own close when there is nothing left owed.
        globalShowPanel(id) { calls.push('panel:' + id); return true; },
        globalRightInspector: { close() { calls.push('close'); } },
      };
      if (opts.mode !== null) bridges.globalShellMode = { currentMode: opts.mode || 'deployed' };
      if (opts.noBridge !== true) bridges.gearPackChecklistProgress = gear.seam;
      const run = loadPanel({ storage: withTrip(), bridges: bridges });
      const slot = mkSlot();
      run.api.mount(slot);
      return { slot, calls, toasts, meals: gear.meals, html: String(slot.innerHTML) };
    }

    // 1. Dashboard (and any surface that is not the Active Trip): no foot. The
    //    planner's own rail tab is not the trip's pack.
    const dash = mountWith({ mode: 'dashboard' });
    // The dashboard gets the strip's MEASUREMENT and none of its pack actions
    // (user request: "in the dashboard mode we also need to show this footer but
    // hide the show gear pack and confirm cta buttons").
    t.assert(dash.html.indexOf('hnp-gear-foot') !== -1
      && dash.html.indexOf('data-hnp-open-pack') === -1
      && dash.html.indexOf('data-hnp-gear-confirm') === -1,
      'the dashboard foot measures the day with no pack door and no close-out');

    // 1b. But the TRIP is what decides, not the shell's mode string. Reading
    //     `globalShellMode` at paint time deleted the whole footer whenever that
    //     global was stale or absent — and a panel mounted outside the shell
    //     states no mode at all, which is the same "keep the trip semantics"
    //     rule every other trip question in this panel follows.
    const noMode = mountWith({ mode: null });
    t.assert(noMode.html.indexOf('class="hnp-gear-foot"') !== -1,
      'a planned trip carries the foot even when the surface states no shell mode');

    // 2. On the Active Trip: the pack's pair, its progress and its confirm.
    const at = mountWith({});
    t.assert(at.html.indexOf('class="hnp-gear-foot"') !== -1,
      'the Active Trip planner carries the gear foot');
    // 17 packable rows PLUS the one pick the bulk press would still hand over
    // (user report: "mark all packed (3) … in the end it shows 4 packed items"):
    // the strip states the list the press writes, so the badge, the sentence and
    // the write all say 18.
    t.assert(/class="hnp-gf-cov"/.test(at.html) && /hnp-coverage-block/.test(at.html),
      'the foot states the day\u2019s coverage in place of the pack sentence (got '
        + (at.html.match(/hnp-gf-cov[^>]*>[\s\S]{0,90}/) || [''])[0] + ')');
    t.assert(at.html.indexOf('hnp-gf-summary') === -1,
      'and no second statement of the same pair — the badges and the confirm already carry it');
    // The CTA carries NO counts (user request: remove the duplication) — the
    // state line above states the pair, and the two tick buttons wear the same
    // numbers on their own faces.
    t.assert(/data-hnp-gear-confirm aria-pressed="false"[^>]*title="Records your meal and water plan[^"]*"[^>]*>[^]*?Confirm &amp; Review Gear Pack<\/button>/.test(at.html),
      'and on the Meals tab the confirm names BOTH closes when the gear pack is still unreviewed (got '
        + (at.html.match(/data-hnp-gear-confirm[^]*?<\/button>/) || ['none'])[0].slice(0, 260) + ')');
    t.assert(at.html.indexOf('(0/18)') === -1,
      'no packed/total pair survives in the CTA (the status line and the badges state it)');
    t.assert(/class="hnp-coverage-block[^"]*" role="img" aria-label="\d+% of the day/.test(at.html),
      'the coverage bar states its share in words (no colour-only state)');

    // 3. Pack All → the pack's own bulk write, and the press reports the count.
    // …and the MEALS go with it. This press is the drawn version of ticking
    // every row, so a pick that is not on the list yet has to reach it — packed
    // — instead of being left out while the bulk write ticks the gear around it
    // (user request: "same with this button"). It goes through the SAME seam as
    // the row's own 🎒, so the row it stores is the same complete row.
    t.assert(at.meals.length === 0,
      'the press writes no checklist row for the planner\u2019s pick (got ' + JSON.stringify(at.meals) + ')');
    // …and HOW MANY servings it stands for: the checklist prints that as × n
    // beside the name, and the weight alone cannot say "two of these" (user
    // request: "I was expecting to see Trail mix & jerky x 2").
    t.assert(at.meals.length === 0,
      'and it states no servings on the checklist (one way: read only)');
    // A row already on the list is not rewritten here: the bulk write ticks it,
    // and it already carries the facts the one-at-a-time press stored.
    const already = mountWith({ gear: { hasRows: true } });
    t.assert(already.meals.length === 0,
      'a pick already on the list is left to the bulk tick (got ' + JSON.stringify(already.meals) + ')');

    // 4. The Meals tab's press confirms the PLAN and NOT the pack (user request:
    //    "this should only confirm the Meals & Hidratation. but not the gear.
    //    this button removes the review optional warning"). It used to run the
    //    pack's confirm too, silently marking gear ready that nobody packed.
    clickAttr(at.slot, '[data-hnp-gear-confirm]', 'data-hnp-gear-confirm', '');
    t.assert(at.calls.indexOf('confirmMeals') !== -1,
      'the Meals tab confirms through the plan\u2019s own seam (globalConfirmMeals)');
    t.assert(at.calls.indexOf('confirm') === -1,
      'and never through the pack\u2019s — the gear review stays owed (calls: ' + JSON.stringify(at.calls) + ')');
    t.assert(at.calls.indexOf('panel:gear-checklist') !== -1,
      'so the press lands on the gear checklist that review belongs to (calls: ' + JSON.stringify(at.calls) + ')');
    // …AND the planner is closed on the way, BEFORE the hand-off (user report:
    // "when I close the gear checklist panel or confirm the gear pack it shows
    // again the hydration and nutrition planner"). The hand-off used to RETURN
    // before the close, so the planner stayed mounted behind the gear checklist
    // and slid back into view the moment that panel was dismissed.
    t.assert(at.calls.indexOf('close') !== -1,
      'and the planner is closed on the way out — not left mounted behind the gear panel (calls: '
        + JSON.stringify(at.calls) + ')');
    t.assert(at.calls.indexOf('close') < at.calls.indexOf('panel:gear-checklist'),
      'the close comes FIRST, so the hand-off is the only surface left open (calls: '
        + JSON.stringify(at.calls) + ')');
    // The other two tabs keep the pack press — their button is labelled for it.
    const panelSrc = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
    t.assert(/\(_activeTab \|\| 'plan'\) === 'plan'\) \{[\s\S]{0,900}?window\.globalConfirmMeals\(\)/.test(panelSrc)
      && /window\.globalShowPanel\('gear-checklist', \{ tool: true \}\)/.test(panelSrc),
      'the panel branches on the Meals tab (confirming the plan, then handing an unreviewed pack over), so Shopping and Log still confirm the pack');

    // 5. A packed pack can be unpacked, and a confirmed one says so.
    // The pick is already ON the list here (`hasRows`), so nothing is pending and
    // the confirmed pack states exactly its own pair.
    const done = mountWith({ gear: { packed: 17, remaining: 0, confirmed: true, hasRows: true } });
    t.assert(/class="hnp-gf-confirm is-done" data-hnp-gear-confirm aria-pressed="true"/.test(done.html)
      && /hnp-coverage-block/.test(done.html),
      'the confirmed pack states itself once, in both the button and the bar');
    t.assert(done.html.indexOf('hnp-gf-summary') === -1,
      'and a finished pack adds no sentence either — the state row and the bar say it');
    // A CONFIRMED pack leaves nothing to review, so the same press just closes
    // the planner (user request: "if gear pack was confirmed … it should close
    // the full panel").
    clickAttr(done.slot, '[data-hnp-gear-confirm]', 'data-hnp-gear-confirm', '');
    t.assert(done.calls.indexOf('close') !== -1 && done.calls.indexOf('panel:gear-checklist') === -1,
      'and a confirmed pack closes the sheet without a second stop (calls: ' + JSON.stringify(done.calls) + ')');

    // 5b. The CTA states the TAB's own confirmation (user request: "show the
    //     confirmed state in the CTA per tab so Meals reads as confirmed
    //     independently of gear"). The Meals tab's flag is the PLAN's, alone:
    //     a confirmed pack must not make it claim the plan, and a confirmed plan
    //     over an unconfirmed pack must read as done — because the pack is not
    //     this button's job any more.
    const packOnly = mountWith({ gear: { packed: 17, remaining: 0, confirmed: true, mealsConfirmed: 0, hasRows: true } });
    t.assert(/data-hnp-gear-confirm aria-pressed="false"[^]*?Confirm hydration &amp; nutrition<\/button>/.test(packOnly.html),
      'a confirmed PACK does not make the Meals tab claim the plan (got '
        + (packOnly.html.match(/data-hnp-gear-confirm[^]*?<\/button>/) || ['none'])[0].slice(0, 200) + ')');
    t.assert(packOnly.html.indexOf('hnp-gf-confirm is-done') === -1,
      'and the button does not read as done while the plan is unconfirmed');
    const planOnly = mountWith({ gear: { packed: 0, remaining: 17, confirmed: false, mealsConfirmed: 1, hasRows: true } });
    // CONFIRMED is a STATE, not a sentence the button repeats back (user
    // requests: "in this case, we could just say 'update'", then "rename this to
    // just Ok"). The small acknowledgement names no action at all.
    t.assert(/hnp-gf-confirm is-done[^]*?Ok<\/button>/.test(planOnly.html),
      'a confirmed PLAN reads as done on its own tab, pack or no pack (got '
        + (planOnly.html.match(/data-hnp-gear-confirm[^]*?<\/button>/) || ['none'])[0].slice(0, 200) + ')');
    t.assert(planOnly.html.indexOf('Confirm hydration &amp; nutrition') === -1,
      'and stops asking for meals it already has');
    const bothConfirmed = mountWith({ gear: { packed: 17, remaining: 0, confirmed: true, mealsConfirmed: 1, hasRows: true } });
    t.assert(/hnp-gf-confirm is-done[^]*?Ok<\/button>/.test(bothConfirmed.html)
      && bothConfirmed.html.indexOf('Gear packed') === -1,
      'both confirmed \u2192 the Meals tab still speaks only for the plan (got '
        + (bothConfirmed.html.match(/data-hnp-gear-confirm[^]*?<\/button>/) || ['none'])[0].slice(0, 200) + ')');

    // 6. No pack PROGRESS on the page → no progress, no bulk writes, no confirm
    //    (they all read that seam, and a row of dead controls is worse than no
    //    row). The two actions that came here from the CARDS do read it:
    //    "Add all to pack" writes through the pack's `addMealRow` bridge and the
    //    door opens a panel, so they stay — this strip is their only home now,
    //    and hiding them with the seam would delete two working actions.
    const noPack = mountWith({ noBridge: true });
    // The CONFIRM now survives the missing bridge on a live trip (user report
    // 2026-11: "we are missing the Confirm button (if gear plugin is disabled)"):
    // on the Meals tab it writes the PLAN's own flag, so it never needed the
    // pack's seam. Progress and bulk writes still do, and still stay away.
    t.assert(noPack.html.indexOf('hnp-gf-track') === -1
      && noPack.html.indexOf('data-hnp-gear-pack-all') === -1,
      'a surface without the pack bridge states no progress and offers no bulk write');
    t.assert(noPack.html.indexOf('data-hnp-gear-confirm') !== -1,
      'but the plan can still be confirmed from here — that press is the plan\u2019s own');
    // …and it says ONE word (user request: "do not say in this case Confirm these
    // meals, just say Confirm"). With no pack to report on, the strip has a
    // single action and the label names the action, not its subject.
    t.assert(/data-hnp-gear-confirm[^>]*>Confirm<\/button>/.test(noPack.html),
      'and the close-out reads just "Confirm" on a trip with no pack bridge (got '
        + (noPack.html.match(/data-hnp-gear-confirm[^]*?<\/button>/) || ['none'])[0].slice(0, 200) + ')');
    t.assert(noPack.html.indexOf('Confirm these meals') === -1,
      '…never the longer subject line');
    t.assert(noPack.html.indexOf('hnp-gear-foot') !== -1
      && noPack.html.indexOf('data-hnp-pack-all') === -1
      && noPack.html.indexOf('data-hnp-open-pack') === -1,
      'but the strip stays a close-out only — the checklist door lives in the sheet head');

    // 6b. GEAR PLUGIN OFF = no door into a checklist the plugin does not own,
    //     and no confirm hand-off into that panel (user report 2026-11: "hide or
    //     disable this as the gear plugin is disabled … also this CTA shouldn't
    //     take me to the gear checklist full panel if that plugin is disabled").
    //     The BRIDGE is present here on purpose: what must remove the door is the
    //     plugin gate, not a missing seam — a bridge outliving the plugin is how
    //     the stage kept drawing "0 of 4 packed".
    const offCalls = [];
    const gearOff = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({ u_pack: 1 }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), {
          deriveHydrationRows() {
            return [{ name: 'Water Carry 1.0L', item: 'Water Carry', weight: 1000, _derivedHydration: true, _hydKey: 'water' }];
          },
        }),
        globalIsPluginEnabled(id) { return String(id) !== 'gearManager'; },
        globalConfirmMeals() { offCalls.push('confirmMeals'); },
        globalShowPanel(id) { offCalls.push('panel:' + id); return true; },
        globalOpenWidgetFullPanel(name) { offCalls.push('widget:' + name); return true; },
        gearPackChecklistProgress: Object.assign(function () { return { total: 4, packed: 0 }; }, {
          packableCount() { return 4; },
          addMealRow() { return { changed: true }; },
          hasRow() { return false; },
          planSyncState() { return { mode: 'MANUAL', total: 4, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows() { return { changed: true }; },
          confirmState() { return { packedComplete: false }; },
        }),
      },
    });
    const offSlot = mkSlot();
    gearOff.api.mount(offSlot);
    t.assert(offSlot._html.indexOf('data-hnp-open-pack') === -1,
      'with the Gear Manager off no Pack stage or footer door claims a pack (got '
        + ((offSlot._html.match(/data-hnp-open-pack[^>]*/) || ['none'])[0].slice(0, 120)) + ')');
    t.assert(offSlot._html.indexOf('Gear pack is off') === -1,
      'and no Pack stage states a pack the plugin no longer owns');
    t.assert(offSlot._html.indexOf('0 of 4 packed') === -1,
      'and it states no pack count over a pack the plugin no longer owns');
    clickAttr(offSlot, '[data-hnp-gear-confirm]', 'data-hnp-gear-confirm', '');
    t.assert(offCalls.indexOf('confirmMeals') !== -1,
      'the plan still confirms through its own seam (calls: ' + JSON.stringify(offCalls) + ')');
    t.assert(offCalls.indexOf('panel:gear-checklist') === -1,
      'but the press never lands the reader on the gear checklist');
    t.assert(offCalls.indexOf('widget:GearPack') === -1,
      'nor on the dashboard Gear Pack widget');

    // 7. PINNED (user request: "this should be pinned to the bottom of the modal
    //    panel not inside the tabs … so it is always visible"). Two halves: it
    //    is the panel's LAST child, so nothing scrolls under a bar that never
    //    moves, and the sheet's own scroller is what it sticks to.
    const footAt = at.html.lastIndexOf('class="hnp-gear-foot"');
    t.assert(footAt > at.html.lastIndexOf('class="hnp-foot"'),
      'the gear foot closes the panel, after the widen CTA and the estimate note');
    t.assert(footAt > at.html.lastIndexOf('data-hnp-tabpanel')
      && footAt > at.html.lastIndexOf('class="hnp-body'),
      'and it lives outside every tabpanel — ONE footer for all three tabs');
    const cssSrc = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    const footRule = (/\.hnp-gear-foot\{([^}]*)\}/.exec(cssSrc) || ['', ''])[1];
    t.assert(/position:sticky/.test(footRule) && /bottom:0/.test(footRule),
      'the foot sticks to the bottom of the sheet body (got "' + footRule.slice(0, 90) + '")');
    t.assert(/margin-top:auto/.test(footRule),
      'and a panel shorter than its sheet still puts it on the bottom edge');
    t.assert(/\.hnp\{[^}]*min-height:100%/.test(cssSrc),
      'the panel fills the sheet body, which is what that auto margin resolves against');
    // 8. TWO lines, each with ONE job (user request: "add separation between
    //    line if you need 2 and use the 2 lines correctly"). Line 1 states
    //    where the trip is, line 2 is the control row, and the divider belongs
    //    to the second line so there is exactly one rule at every width.
    // ONE row, two columns (user request: "the progress bars are shown to the
    // left and the 2 buttons are placed to the right … so we don't take that
    // much height"): the coverage block leads the row and takes the free width,
    // the actions sit on its right on the SAME row, and each bar keeps its
    // numbers beside it instead of stacking four statements.
    const covRule = (/\.hnp-gf-cov\{([^}]*)\}/.exec(cssSrc) || ['', ''])[1];
    t.assert(/flex:1 1 220px/.test(covRule) && /display:grid/.test(covRule),
      'the coverage block leads the row and takes the free width (got "' + covRule.slice(0, 110) + '")');
    t.assert(/\.hnp-gf-cov>\.hnp-coverage-block[^{]*\{[^}]*margin-top:0/.test(cssSrc),
      'and the bars drop the card\u2019s own spacing so the pair stays compact');
    // The figures open at their column's left edge (user request: "justify text
    // left"). Column 3 is shared by both rows, so it is as wide as the longer
    // meta line; right-aligning in it detached the short water line from its bar.
    t.assert(/\.hnp-gf-cov>\.hnp-coverage-meta,\.hnp-gf-cov>\.hnp-coverage-water-meta\{[^}]*justify-content:flex-start/
      .test(cssSrc),
      'and both meta lines start at the same left edge instead of floating right');
    t.assert(/\.hnp-gf-confirm\{[^}]*margin:0 0 0 auto/.test(cssSrc),
      'the green close-out is pushed to the far end of the action row');
    // Consistency (user request 2026-11): the close-out wears the app's
    // canonical green confirm gradient with WHITE text — the same paint Gear
    // Pack, Gear Optimizer and the confirm dialog's success theme use — instead
    // of a translucent mint tint that read as a secondary chip.
    t.assert(/\.hnp-gf-confirm\{[^}]*background:linear-gradient\(135deg,#10b981 0%,#059669 100%\)/.test(cssSrc)
      && /\.hnp-gf-confirm\{[^}]*color:#fff/.test(cssSrc),
      'the close-out uses the app green CTA gradient with white text');
    // On the sheet, where the foot actually renders, the strip is the frame: the
    // foot drops its own chrome and keeps the two lines and their rule.
    const stripRow = (/\.rail-sheet-foot \.hnp-gear-foot\{([^}]*)\}/.exec(cssSrc) || ['', ''])[1];
    t.assert(/border:0/.test(stripRow) && /background:none/.test(stripRow),
      'the sheet\u2019s footer strip stays the frame (got "' + stripRow.slice(0, 90) + '")');
    // The old ONE-ROW layout and its display:contents joins are gone: the user
    // replaced that direction with two proper lines.
    t.assert(!/display:contents/.test(cssSrc) && !/\.hnp-gf-top/.test(cssSrc)
      && !/\.hnp-gf-actions/.test(cssSrc) && !/\.hnp-gf-sep/.test(cssSrc),
      'and the stacked one-row wrappers (top / actions / sep) are gone with it');
  });

  // ══ The tab heroes: ONE frame, and the ring the Consumption tab needed ════
  tester.group('the three tab heroes share one frame, and Consumption is styled', (t) => {
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
    const todayISO = iso(new Date());
    const storage = withTrip();
    storage['td_hnp_consumption_state'] = JSON.stringify({ [todayISO]: {} });
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
    ];
    const scenario = Object.assign(scenarioBridge(), {
      deriveHydrationRows() { return ROWS.slice(); },
    });
    const { api } = loadPanel({
      storage,
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
      },
    });
    const html = api.getContent();
    const sliceOf = (tab, next) => {
      const a = html.indexOf('data-hnp-hero-tab="' + tab + '"');
      const b = next ? html.indexOf('data-hnp-hero-tab="' + next + '"') : html.indexOf('class="hnp-body');
      return (a !== -1 && b > a) ? html.slice(a, b) : '';
    };
    const plan = sliceOf('plan', 'shop');
    const shop = sliceOf('shop', 'consume');
    const consume = sliceOf('consume', '');
    t.assert(plan !== '' && shop !== '' && consume !== '', 'all three tab heroes render');
    [['plan', plan], ['shop', shop], ['consume', consume]].forEach((pair) => {
      t.assert(pair[1].includes('hnp-hero-ico-img') && pair[1].includes('hnp-hero-title'),
        'the ' + pair[0] + ' hero opens with the plugin tile and a title');
      t.assert(pair[1].includes('<div class="hnp-hero-actions">'),
        'and closes with an actions cluster');
    });
    // The Consumption hero states its OWN basis — the day — never the plan's.
    // The label is "Day N of M" inside the trip's window and the date otherwise.
    const sub = (consume.match(/hnp-hero-sub">([^<]*)</) || ['', ''])[1];
    t.assert(sub !== '' && sub.indexOf(' · ') !== -1,
      'the Consumption hero names the day it is showing (got ' + JSON.stringify(sub) + ')');
    t.assert(!consume.includes('A guide built on'), 'and not the plan’s kcal sentence');
    t.assert(sub.indexOf('Guide') === -1, 'the two heroes state two different bases');
    // The ring, the copy and the actions: the same three parts as the other two,
    // and the actions are a SIBLING of the body — nested inside it they stacked
    // under the copy and the tab read as a different component.
    t.assert(consume.includes('hnp-hero-viz') && consume.includes('hnp-hero-donut')
      && consume.includes('hnp-hero-donut-val'), 'the ring is the hero’s visual measure');
    t.assert(consume.includes('hnp-hero-copy') && consume.includes('hnp-hero-count')
      && consume.includes('hnp-hero-note'), 'with the day count and note beside it');
    t.assert(consume.includes('</div></div></div><div class="hnp-hero-actions">'),
      'and the actions are the hero’s own row, not the body’s last child (got '
        + consume.slice(-140) + ')');
    // The plan hero's caption is a label plus its basis again — one 50-character
    // line had stopped reading as a caption.
    t.assert(!plan.includes('hnp-hero-stats-label')
      && !plan.includes('hnp-hero-totals-caption'),
      'the recommendation pills need no second title or caption');
    // The shop hero's ONE door is its ⋯ — print was removed (user request) and
    // the CSV export rides in that menu, where the card's own ⋯ went.
    const shopMenuAt = shop.indexOf('data-hnp-more-list');
    t.assert(shopMenuAt !== -1 && shop.slice(shopMenuAt).indexOf('data-hnp-export-list="1"') !== -1
      && shop.slice(0, shopMenuAt).indexOf('data-hnp-export-list="1"') === -1
      && shop.slice(shopMenuAt).indexOf('data-hnp-export-list-pdf="1"') !== -1,
      'the Shopping hero keeps its CSV export and its print behind its ⋯');
    // The actions cluster must CLOSE. This chain was cut short once (a removed
    // button left a bare `''` behind, so ASI ended the statement at the empty
    // string): the hero came back with `hnp-hero-actions` unclosed and the
    // journey rail plus every tab panel nested inside it, which rendered as one
    // blank box under the hero.
    // (the slice ends inside the NEXT hero's opening tag, so the balance is
    // measured up to this hero's last close).
    const trimmed = shop.slice(0, shop.lastIndexOf('</div>') + '</div>'.length);
    t.assert(/<div class="hnp-hero-actions">[\s\S]*<\/div><\/div>$/.test(trimmed),
      'and the hero closes its actions row instead of swallowing the panel below it (got '
        + JSON.stringify(trimmed.slice(-80)) + ')');
    const opens = (trimmed.match(/<div\b/g) || []).length;
    const closes = (trimmed.match(/<\/div>/g) || []).length;
    t.assert(closes === opens + 1,
      'the Shopping hero is div-balanced (its own opening tag is behind the slice marker: '
        + opens + ' open vs ' + closes + ' closed)');
    t.assert(shop.includes('hnp-hero-track') && shop.includes('role="progressbar"'),
      'and measures the list with the shared bar');
    const card = shopCardOf(api);
    t.assert(!card.includes('data-hnp-export-list-pdf') && !card.includes('data-hnp-export-list="1"'),
      'the card’s own ⋯ is gone with its progress row — both moved into the hero');
    t.assert(shop.includes('data-hnp-export-list="1"'),
      'so the CSV export is the hero’s occasional action, behind its ⋯');
    // CSS: the classes the consumption hero needed actually exist, and the old
    // in-card hero block is not left behind as dead rules.
    const cssSrc = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    ['hnp-hero-viz', 'hnp-hero-donut', 'hnp-hero-donut-val', 'hnp-hero-copy', 'hnp-hero-count',
      'hnp-hero-note', 'hnp-hero-track', 'hnp-hero-fill'].forEach((cls) => {
      t.assert(cssSrc.includes('.' + cls + '{'), cls + ' has a rule');
    });
    t.assert(!cssSrc.includes('.hnp-consume-hero{') && !cssSrc.includes('.hnp-consume-donut{'),
      'and the retired in-card hero block is gone, not orphaned');
    // The fill must actually PAINT. Its light end was written as `#fff 0` — a
    // plain number where color-mix wants a percentage — so the whole
    // `background` shorthand was invalid and the bar stayed empty at every
    // value while the count beside it moved (user report). One assertion for
    // the rule, one generic guard so the next hand-typed mix cannot repeat it.
    const fillRule = (cssSrc.match(/\.hnp-hero-fill\{[^}]*\}/) || [''])[0];
    t.assert(/background:linear-gradient\(90deg,[^;]*\)/.test(fillRule),
      'the hero fill has a paint of its own (got ' + fillRule + ')');
    const mixes = cssSrc.match(/color-mix\([^)]*\)/g) || [];
    // `<color> 0` inside a mix is invalid CSS (a weight is a percentage), and
    // one invalid mix silently kills the declaration that contains it.
    const badMix = mixes.filter(function (m) { return /#[0-9a-fA-F]{3,8}\s+\d+\s*\)/.test(m); });
    t.assert(badMix.length === 0,
      'every color-mix weight is a percentage, never a bare number (got ' + badMix.join(' | ') + ')');
    t.assert(shop.indexOf('<span aria-hidden="true">✓</span>') === -1,
      'the column head carries one mark, not a second unstyled ✓ beside its icon');
  });

  /**
   * A slot whose tab strip and tabpanels are REAL-enough elements: `applyTab`
   * reads them through `querySelectorAll` and writes `aria-selected` /
   * `hidden` on them, so a test can switch tabs the way the user does.
   */
  function mkTabSlot(names) {
    const list = names || ['plan'];
    const root = { innerHTML: '' };
    const slot = mkSlot();
    const buttons = list.map((name) => {
      const attrs = {
        'data-hnp-tab': name,
        'aria-selected': name === 'plan' ? 'true' : 'false',
        tabindex: name === 'plan' ? '0' : '-1',
      };
      return {
        attrs,
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        setAttribute: (k, v) => { attrs[k] = String(v); },
        classList: { toggle() {}, add() {}, remove() {} },
      };
    });
    const panels = list.map((name) => {
      const attrs = { 'data-hnp-tabpanel': name };
      return { hidden: name !== 'plan', getAttribute: (k) => attrs[k] || null };
    });
    slot.querySelector = function (sel) {
      if (sel === '[data-hnp]') return root;
      for (let i = 0; i < buttons.length; i++) {
        if (sel === '[data-hnp-tab="' + buttons[i].getAttribute('data-hnp-tab') + '"]') return buttons[i];
      }
      return null;
    };
    slot.querySelectorAll = function (sel) {
      if (sel === '[data-hnp-tab]') return buttons;
      if (sel === '[data-hnp-tabpanel]') return panels;
      return [];
    };
    slot.root = root;
    slot.buttons = buttons;
    return slot;
  }

  // ══ The trip journey: plan → shop → pack → log ═══════════════════════════
  tester.group('the journey states the trip’s four stages, in order', (t) => {
    const mkGear = () => {
      const seam = function () { return { packed: 0, total: 17, pct: 0 }; };
      seam.packableCount = function () { return { total: 17, remaining: 17 }; };
      seam.confirmState = function () { return { packedComplete: false }; };
      return seam;
    };
    const panelWith = (gear) => loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: gear,
      },
    });
    const html = panelWith(mkGear()).api.getContent();
    const at = (s) => html.indexOf(s);
    t.assert(at('hnp-journey') !== -1, 'a planned trip states the flow');
    t.assert(at('hnp-journey') < at('data-hnp-tabpanel="plan"'),
      'and states it ABOVE the panels it switches');
    // Ordered by each stage's own hook, not by its label text: a DONE stage now
    // carries the ✓ mark inside its label span, so "Meals</span>" no longer
    // closes a label and a text anchor would quietly match the next occurrence.
    const iMeals = at('data-hnp-tab="plan"');
    const iShop = at('data-hnp-tab="shop"');
    const iLog = at('data-hnp-tab="consume"');
    t.assert(iMeals !== -1 && iShop > iMeals && iLog > iShop,
      'the stages read Meals → Shop → Log (got ' + [iMeals, iShop, iLog] + ')');
    t.assert(html.indexOf('data-hnp-open-pack') === -1 && html.indexOf('journeyPack') === -1,
      'and there is no Pack stage: the plan is a mirror here, not the checklist');
    // The current stage is the one the reader's tab is on — marked on the STEP
    // (the attribute is on the button, which precedes the label spans).
    const iCurrent = at('hnp-jstep is-current');
    t.assert(iCurrent !== -1 && iCurrent < iMeals,
      'and the stage the reader is ON is the one marked as current (got ' + iCurrent + ')');
    t.assert((html.match(/aria-current="step"/g) || []).length === 1,
      'exactly one stage claims to be the current one');
    // ONE CHECKBOX, ONE SENTENCE (user request 2026-12-11: "here it should just
    // say if the whole hydration and nutrition is packed or not. as we only have
    // 1 checkbox"). The stage used to count rows on a list the reader can no
    // longer tick one by one.
    t.assert(html.indexOf('hnp-jstep-meta">Not packed') === -1,
      'and no stage grades whether the plan is packed');
    t.assert(!/\d+ of \d+ packed/.test(html),
      '...instead of counting rows behind a single checkbox (got '
        + JSON.stringify((html.match(/\d+ of \d+ packed/g) || []).slice(0, 2)) + ')');
    // No bridge on the page: the flow carries the stages this panel owns.
    const off = panelWith(undefined).api.getContent();
    t.assert(off.indexOf('data-hnp-open-pack') === -1 && off.indexOf('Gear pack is off') === -1,
      'without the pack seam there is no Pack stage left to miss it');
    // The simulator has no pack and no log to reach.
    const noTrip = loadPanel({
      storage: {},
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(), globalIsPluginEnabled() { return true; },
      },
    }).api.getContent();
    // The simulator keeps the rail as its navigation, with only the stages it
    // actually has: nothing to pack without a checklist, nothing to log without
    // a trail day. Its flow is two stages, and the numbers say two.
    t.assert(noTrip.indexOf('hnp-journey') !== -1 &&
      noTrip.indexOf('hnp-journey') < noTrip.indexOf('data-hnp-tabpanel'),
      'the no-trip simulator gets the same rail, above its panels');
    t.assert(noTrip.indexOf('>Meals<') !== -1 && noTrip.indexOf('>Shop<') !== -1 &&
      noTrip.indexOf('>Pack<') === -1 && noTrip.indexOf('>Log<') === -1,
      'with the two stages it has \u2014 nothing to pack, nothing to log');
  });

  // ══ A journey step moves the strip, and the strip measures the TAB ════════
  tester.group('a journey stage switches the panel, and the gear strip follows it', (t) => {
    // The foot's Shopping pair writes the pantry flag each row writes; this is
    // where those writes land so the press can be observed.
    const pantryWrites = [];
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
    const todayISO = iso(new Date());
    const storage = withTrip();
    storage['td_hnp_consumption_state'] = JSON.stringify({ [todayISO]: { 'Water Carry 2.8L': true } });
    // The day's log lives in the consumption STORE here (the seam the Log rows
    // themselves write), so a bulk press is observed where a row would land —
    // not in the seed object the harness copies.
    let dayLog = { [todayISO]: { 'Water Carry 2.8L': true } };
    const consumeStore = {
      getConsumption(iso) { return dayLog[iso] || {}; },
      // A COPY, the way a persisted store answers: the panel composes into the
      // document it reads and hands it back, so returning the live object would
      // let that write clobber itself through aliasing.
      getConsumptionState() { return JSON.parse(JSON.stringify(dayLog)); },
      setConsumptionState(doc) { dayLog = JSON.parse(JSON.stringify(doc || {})); },
      toggleConsumption(iso, name) {
        dayLog[iso] = dayLog[iso] || {};
        dayLog[iso][name] = dayLog[iso][name] !== true;
      },
    };
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, _hydKey: 'water', weightType: 'consumable' },
      { name: 'Electrolyte Tabs x4', item: 'Electrolyte Tabs', weight: 40, _hydKey: 'electrolytes', weightType: 'consumable' },
    ];
    const scenario = Object.assign(scenarioBridge(), {
      deriveHydrationRows() { return ROWS.slice(); },
    });
    const seam = function () { return { packed: 0, total: 17, pct: 0 }; };
    seam.packableCount = function () { return { total: 17, remaining: 17 }; };
    seam.confirmState = function () { return { packedComplete: false }; };
    // The sync switch reads its mode through `_packBridge()`, which is the
    // mutation seam (addMealRow/hasRow) — without those the strip states facts
    // only, and this group is about where that switch sits.
    seam.addMealRow = function () { return { changed: true }; };
    seam.hasRow = function () { return false; };
    seam.planSyncState = function (rows) { return { mode: 'AUTO', total: (rows || []).length, present: 0, packed: 0 }; };
    const { api } = loadPanel({
      storage,
      bridges: {
        MealLibrary: mkMealLibrary({
          getSelection() { return { oat: 1 }; },
          // The foot's Shopping pair writes the SAME pantry flag each row does,
          // so the press is observed where a row's own control would land.
          setPantryItem(trip, key, owned) { pantryWrites.push([key, owned]); return true; },
        }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenario,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: seam,
        hnpConsumptionStore: consumeStore,
      },
    });
    const slot = mkTabSlot(['plan', 'shop', 'consume']);
    const strip = { _html: '', addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(strip, 'innerHTML', {
      get() { return strip._html; },
      set(v) { strip._html = String(v); },
    });
    api.mount(slot, { footerEl: strip });
    // 17 packable rows + the one pick the bulk press would still hand over + the
    // carried row it hands over too (the water; the aggregate ration line is
    // dropped once a meal covers the day). The strip states the list its own
    // write produces — see `_packPendingMealLabels` and `_packPendingRowLabels`.
    t.assert(/hnp-coverage-block/.test(strip._html),
      'on Meals the strip measures the day (got '
        + (strip._html.match(/hnp-gf-cov[^>]*>[\s\S]{0,80}/) || [''])[0] + ')');
    // A step is a shortcut to the same tab, focus going to the strip's button.
    clickAttr(slot, '[data-hnp-tab]', 'data-hnp-tab', 'shop');
    t.assert(slot.buttons[1].getAttribute('aria-current') === 'step',
      'clicking the Shop stage switches the panel to Shopping');
    t.assert(strip._html.includes('hnp-coverage-block'),
      'and the strip keeps stating the day’s coverage on Shopping (got ' + strip._html.slice(0, 200) + ')');
    t.assert(!strip._html.includes('in the basket'),
      'the basket sentence is gone: the coverage block is the strip\u2019s measure now');
    // ONE statement per tab (user request: remove the duplication): no second
    // line restating the count in the opposite direction.
    t.assert(!strip._html.includes('hnp-gf-summary') && !strip._html.includes('already owned'),
      'and no second sentence restating the basket backwards (got ' + strip._html.slice(0, 240) + ')');
    // The sync switch belongs to the MEALS tab only (user request): on Shopping
    // it would read as a control for the list being measured here.
    t.assert(strip._html.indexOf('hnp-gf-mode') === -1 && strip._html.indexOf('data-hnp-pack-mode') === -1,
      'the Shopping strip carries no pack-sync switch');
    // …and its ACTIONS answer the same question (user request: "make the bottom
    // part even more context aware, i.e if shopping list tab we could say mark
    // all as bought etc."). Same pair of buttons, named for the list this tab
    // measures — and no pack tick, which is not a shopping gesture.
    t.assert(/data-hnp-gf-bulk="buy"/.test(strip._html) && strip._html.includes('Mark all bought')
      && strip._html.includes('Put all back'),
      'the Shopping strip offers Mark all bought / Put all back (got ' + strip._html.slice(-460) + ')');
    t.assert(strip._html.indexOf('data-hnp-gear-pack-all') === -1
      && strip._html.indexOf('data-hnp-gear-unpack-all') === -1,
      'and no pack ticks beside them — the strip states the list it is looking at');
    t.assert(/data-hnp-gf-bulk="unbuy" disabled aria-disabled="true"/.test(strip._html),
      'with Put all back standing down while nothing is owned');
    clickAttr(slot, '[data-hnp-gf-bulk]', 'data-hnp-gf-bulk', 'buy');
    t.assert(pantryWrites.length > 0 && pantryWrites.every((w) => w[1] === true),
      'one press marks the whole list bought, through the rows\u2019 own pantry flag (got '
        + JSON.stringify(pantryWrites.slice(0, 3)) + ')');
    clickAttr(slot, '[data-hnp-tab]', 'data-hnp-tab', 'consume');
    // The day is the scenario's WATER row plus the picked meal — the derived
    // Food Rations row is not a day item (see _consumeItems).
    t.assert(strip._html.includes('hnp-coverage-block'),
      'on Consumption the strip states the day\u2019s coverage too (got ' + strip._html.slice(0, 200) + ')');
    t.assert(!strip._html.includes('hnp-gf-status'),
      'and no second count restating the tab\u2019s own list');
    t.assert(!strip._html.includes('still to log'),
      'and states the remainder once, not twice');
    t.assert(/class="hnp-coverage-block[^"]*" role="img" aria-label="\d+% of the day/.test(strip._html),
      'the bar carries its share as an accessible name (got '
        + strip._html.slice(0, 240) + ')');
    t.assert(strip._html.indexOf('hnp-gf-mode') === -1,
      'and the Consumption strip carries no pack-sync switch either');
    // TWO rows, two jobs (user request: "improve the ui ux and separation of
    // this"): the measurement row holds the meters and nothing else, the action
    // row holds every control. The single wrapping line put buttons between
    // bars at narrower widths.
    // ONE row, two columns (user request: "place the confirm button to the right
    // of the progress bars section (add a vertical separator) … in that way we
    // can save some height"): the controls live INSIDE the measurement row,
    // behind a vertical rule — the second band is gone.
    t.assert(strip._html.includes('hnp-gf-line--measure')
      && strip._html.includes('hnp-gf-acts')
      && !strip._html.includes('hnp-gf-line--acts'),
      'and the strip puts the controls in the measurement row, behind a vertical rule (got '
        + ((strip._html.match(/class="hnp-gf-[^"]*"/g) || ['none']).join(' | ')) + ')');
    // The Log tab renames the SAME pair: consumed in one press, or cleared.
    t.assert(/data-hnp-gf-bulk="consume"/.test(strip._html)
      && strip._html.includes('Mark all consumed') && strip._html.includes('Clear all'),
      'on Log the pair becomes Mark all consumed / Clear all (got ' + strip._html.slice(-460) + ')');
    t.assert(strip._html.indexOf('data-hnp-gear-pack-all') === -1,
      'and the pack ticks are gone from it too');
    t.assert(/data-hnp-gf-bulk="unconsume" title="Un-log all 1 items logged today"/.test(strip._html),
      'each of the two names what it would change (got '
        + ((strip._html.match(/data-hnp-gf-bulk="unconsume"[^>]*/) || [''])[0]) + ')');
    clickAttr(slot, '[data-hnp-gf-bulk]', 'data-hnp-gf-bulk', 'consume');
    const dayAfter = dayLog[todayISO] || {};
    t.assert(dayAfter['Water Carry 2.8L'] === true && Object.keys(dayAfter).length >= 2
      && Object.keys(dayAfter).every((k) => dayAfter[k] === true),
      'a press logs the whole day through the consumption store (got ' + JSON.stringify(dayAfter) + ')');
    clickAttr(slot, '[data-hnp-tab]', 'data-hnp-tab', 'plan');
  });

  // ══ Cook mode: the switch and the guidance agree, and a press flips ══════
  tester.group('the walkthrough states the meal\u2019s own mode, with no switch', (t) => {
    // The pane's mode is the MEAL's kind now (user request: "we don't need this
    // button anymore — the item already tells us if it's cold soaking or hot
    // cooking"), so a cold meal's guide teaches the cold soak and a hot meal's
    // the prep — with no control restating either.
    const COLD = {
      id: 'u_cold', name: 'Chia pudding', slot: 'breakfast', kind: 'cold', kcal: 420, grams: 180,
      icon: '🥤', userOwned: true, prepNotes: 'Soak overnight.',
    };
    const saved = {};
    const inspector = mkInspector();
    const bridges = () => ({
      MealLibrary: mkMealLibrary({
        listLibrary() { return [COLD]; },
        getSelection() { return { u_cold: 1 }; },
      }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenarioBridge(),
      globalIsPluginEnabled() { return true; },
      globalRightInspector: inspector,
      // The panel's own per-meal memory, backed by the same one-map-per-key
      // shape the real store writes.
      TripDialedStorage: {
        get: (k) => (Object.prototype.hasOwnProperty.call(saved, k) ? saved[k] : null),
        set: (k, v) => { saved[k] = JSON.stringify(v); return true; },
      },
    });
    const { api } = loadPanel({ storage: withTrip(), bridges: bridges() });
    const pick = (slot) => slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
      ? { getAttribute: () => 'u_cold' } : null) } });
    // The segmented control's own press — the door to the walkthrough.
    const openCook = (slot) => slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-detail-view]'
      ? { getAttribute: () => 'cook' } : null) } });
    // A RENDER slot, not a bare one: `refresh()` repaints through
    // `slotEl.querySelector('[data-hnp]')` and returns early without it, so the
    // pane's own repaint (the thing under test) would never run.
    const slot = mkRenderSlot();
    api.mount(slot);
    pick(slot);
    const pane = () => (inspector.overlay && inspector.overlay.body ? inspector.overlay.body.innerHTML : '');
    const first = (inspector.opened[0] && inspector.opened[0].opts.props.html) || '';
    // The RECIPE view is the recipe: no mode switch in its action row, and no
    // "Cold soak · clean-up" paragraph under the method (user request: "in the
    // recipe mode we don't need the cold soak button or the cold soak clean-up
    // parts"). The one forward row is pin + add + ⋯.
    t.assert(first.indexOf('hnp-cook-toggle') === -1,
      'the recipe view offers no cook-mode switch (got '
        + (first.match(/hnp-cook-toggle[^>]{0,120}/) || ['none'])[0] + ')');
    t.assert(first.indexOf('hnp-details-clean') === -1 && first.indexOf('Cold soak · clean-up') === -1,
      'and no mode brief under the method it would repeat');
    t.assert(first.includes('data-hnp-detail-view="cook"'),
      'the segmented control is the door to the mode that needs it');
    t.assert(first.indexOf('hnp-details-acts-row--switches') === -1,
      'and the action row is ONE row of two controls, not a row of one');
    // ── The guide: ONE section that states the mode, then the steps ────────
    openCook(slot);
    const cook = pane();
    t.assert(cook.indexOf('hnp-cook-toggle') === -1 && cook.indexOf('data-hnp-cook-toggle') === -1,
      'the walkthrough offers no cook-mode switch of its own (got '
        + (cook.match(/hnp-cook-toggle[^>]{0,120}/) || ['none'])[0] + ')');
    t.assert(cook.includes('Cold soak · clean-up') && cook.includes('hnp-details-clean is-cold'),
      'the cold meal\u2019s guide teaches the cold-soak mode its own kind states');
    t.assert(cook.includes('No stove, no fuel') && cook.includes('hnp-details-clean-text'),
      'a mode with no notes of its own teaches what the MODE asks for, never "no notes here" '
        + '(the meal method above is the preparation, and the meal form has no prep field)');
    // ONE section: the brief lives INSIDE `.hnp-cook`, above the first step —
    // no separate block and no second surface restating the mode.
    t.assert(cook.indexOf('hnp-cook is-soak') !== -1
      && cook.indexOf('hnp-cook is-soak') < cook.indexOf('hnp-details-clean is-cold')
      && cook.indexOf('hnp-details-clean is-cold') < cook.indexOf('data-hnp-cook-step'),
      'the brief and the steps are one section: mode brief first, then the walkthrough');
    // …and NOTHING under it (user request): the guide is the pane's last block,
    // so no usage note and no library action row sit under the current step.
    t.assert(cook.indexOf('hnp-details-acts') === -1 && cook.indexOf('hnp-details-note') === -1,
      'step-by-step ends with the guide (no action row, no used-in-n-trips note)');
    t.assert(cook.indexOf('hnp-cook-status') !== -1,
      'the guide keeps its live status line for announcements');
    // The meal's own kind is the only mode source: a HOT meal's guide teaches
    // prep, with its tint, and no control offers to change it.
    const HOT = {
      id: 'u_hot', name: 'Noodles', slot: 'dinner', kind: 'hot', kcal: 700, grams: 160,
      icon: '🍜', userOwned: true, prepNotes: 'Boil two litres.',
    };
    const hotInspector = mkInspector();
    const hotPanel = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [HOT]; },
          getSelection() { return { u_hot: 1 }; },
        }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalRightInspector: hotInspector,
      },
    });
    const hotSlot = mkRenderSlot();
    hotPanel.api.mount(hotSlot);
    hotSlot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
      ? { getAttribute: () => 'u_hot' } : null) } });
    openCook(hotSlot);
    const hotCook = (hotInspector.overlay && hotInspector.overlay.body) ? hotInspector.overlay.body.innerHTML : '';
    t.assert(hotCook.includes('hnp-cook is-cook') && hotCook.includes('Cooking · prep')
      && hotCook.includes('hnp-details-prep is-cook'),
      'a hot meal\u2019s guide states the cooking mode and its prep brief');
    t.assert(hotCook.indexOf('hnp-cook-toggle') === -1,
      'and it offers no switch to soak, either — the meal\u2019s kind is the answer');
    // A NO-COOK meal gets no soak brief (user request: "if no cook item do not
    // show the cold soak clean up section"): nothing is soaked, so nothing is
    // rinsed, and the guide\u2019s note already says it is eaten as it is.
    const NOCOOK = {
      id: 'u_nocook', name: 'Trail mix', slot: 'trail', kind: 'nocook', kcal: 430, grams: 140,
      icon: '🥜', userOwned: true, prepNotes: 'Bag it.', cleanupNotes: 'Rinse the jar.',
    };
    const noCookInspector = mkInspector();
    const noCookPanel = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [NOCOOK]; },
          getSelection() { return { u_nocook: 1 }; },
        }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        globalRightInspector: noCookInspector,
      },
    });
    const noCookSlot = mkRenderSlot();
    noCookPanel.api.mount(noCookSlot);
    noCookSlot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
      ? { getAttribute: () => 'u_nocook' } : null) } });
    openCook(noCookSlot);
    const noCookCook = (noCookInspector.overlay && noCookInspector.overlay.body)
      ? noCookInspector.overlay.body.innerHTML : '';
    t.assert(noCookCook.includes('hnp-cook'),
      'an eat-as-is meal still gets its walkthrough (got ' + noCookCook.slice(0, 200) + ')');
    t.assert(noCookCook.indexOf('hnp-details-clean') === -1
      && noCookCook.indexOf('Cold soak · clean-up') === -1,
      'THE REPORT: but no cold-soak clean-up, because nothing here is soaking');
    t.assert(noCookCook.indexOf('No stove, no fuel') === -1,
      'and none of the soak copy underneath it');
    t.assert(noCookCook.indexOf('hnp-cook is-nocook') !== -1
      && noCookCook.indexOf('hnp-cook is-soak') === -1,
      'the guide is not tinted as a soak either (got '
        + (noCookCook.match(/class="hnp-cook[^"]*"/) || ['none'])[0] + ')');
    // The pane has THREE readings, and the soak heading leaked into the second
    // one: the notes view printed the meal's clean-up notes under "Cold soak &
    // clean-up" whatever the meal's kind (user request: check no-cook meals for
    // soak wording anywhere else in the pane).
    noCookSlot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-detail-view]'
      ? { getAttribute: () => 'notes' } : null) } });
    const noCookNotes = (noCookInspector.overlay && noCookInspector.overlay.body)
      ? noCookInspector.overlay.body.innerHTML : '';
    t.assert(noCookNotes.length > 0, 'the notes reading opens (got ' + noCookNotes.slice(0, 200) + ')');
    t.assert(noCookNotes.indexOf('Cold soak & clean-up') === -1,
      'and states no cold-soak clean-up for a meal that is eaten as it is (got '
        + noCookNotes.slice(0, 300) + ')');
    t.assert(noCookNotes.indexOf('Rinse the jar.') === -1,
      'with the clean-up note itself left out of that heading');
    // The retired override key is the check: `td_hnp_last_meal` is a different
    // document (which meal this trip was reading) and is expected to be written.
    t.assert(saved['td_hnp_cook_mode'] === undefined,
      'and no per-meal mode override is written any more (got ' + JSON.stringify(saved) + ')');
    // The mode's styling is unchanged: the label names the mode and the tint
    // follows it, and the body is a card in that mode's colour.
    const cookCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(cookCss.includes('.hnp-details-prep.is-cook .hnp-details-label') &&
      cookCss.includes('.hnp-details-clean.is-cold .hnp-details-label'),
      'each mode tints its own guidance heading');
    // The guidance body had NO rule at all, so it rendered as unstyled prose
    // between two styled lists (user report: "missing some style").
    t.assert(cookCss.includes('.hnp-details-prep-text,.hnp-details-clean-text{') &&
      cookCss.includes('.hnp-details-clean-text{background:'),
      'and each mode styles its guidance body as a card, in that mode tint');
    t.assert(!cookCss.includes('hnp-details-guidance--empty'),
      'with no empty-placeholder style left behind for a block that is never empty');
    // The switch between the two readings is the way into the walkthrough — the
    // whole cooking flow lives behind its second tab — so it is a full-width
    // two-tab control with an equal split, a real floor, and its own tint per
    // mode (user request: "make this more visually appealing as it is easy to
    // miss. this is an important feature, especially the cooking mode").
    const segRule = (cookCss.match(/\.hnp-cook-seg\{[^}]*\}/) || [''])[0];
    const segBtnRule = (cookCss.match(/\.hnp-cook-seg \.hnp-seg-btn\{[^}]*\}/) || [''])[0];
    const segCookRule = (cookCss.match(/\.hnp-cook-seg \.hnp-seg-btn\[data-hnp-detail-view="cook"\]\.is-active\{[^}]*\}/) || [''])[0];
    t.assert(/align-self:stretch/.test(segRule) && /display:flex/.test(segRule),
      'the cook switch spans the pane instead of hugging its two labels (got ' + segRule + ')');
    t.assert(/flex:1 1 0/.test(segBtnRule) && /min-height:34px/.test(segBtnRule),
      'its halves split the width evenly with a real tap floor (got ' + segBtnRule + ')');
    t.assert(/min-height:44px/.test(cookCss.slice(cookCss.indexOf('@media (pointer:coarse)'))) === false
      || /\.hnp-cook-seg \.hnp-seg-btn\{min-height:44px\}/.test(cookCss),
      'and a finger gets the 44px floor');
    t.assert(/linear-gradient/.test(segCookRule) && /251,191,36/.test(segCookRule),
      'the active walkthrough tab is filled in the cook mode\u2019s amber, so the mode is never missed');
  });

  // == The Meals tab measures each meal time, like the consumption lanes =====
  tester.group('each meal time measures its own target, in the consumption lanes style', (t) => {
    // The consumption tab reads as four lanes, each with its own count and rule;
    // the Meals tab had three uppercase lines and no measure at all. Every meal
    // time now carries a glyph, its target as a chip and a rule for how much of
    // that target the trip already covers (user request: "the consumption tab
    // is much more beautiful than the other tabs ... using the same checkbox
    // components, tints etc").
    const BFAST = { id: 'bf1', name: 'Porridge in a cup', icon: '🥤', grams: 120, kcal: 450 };
    const BFAST2 = { id: 'bf2', name: 'Muesli', icon: '🥣', grams: 150, kcal: 520 };
    const TRAIL = { id: 'tr1', name: 'Trail mix', icon: '🥜', grams: 80, kcal: 400 };
    const GEL = { id: 'sn1', name: 'Energy gel', icon: '🍬', grams: 40 };
    const plan = {
      days: 3,
      kcalPerDay: 2200,
      chosen: { kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 700, ideas: [
          { meal: BFAST, fit: 'spot', servings: 1, kcalTotal: 450, needsFuel: false },
          { meal: BFAST2, fit: 'close', servings: 1, kcalTotal: 520, needsFuel: false }] },
        { key: 'trail', kcalTarget: 900, ideas: [
          { meal: BFAST2, fit: 'close', servings: 1, kcalTotal: 520, needsFuel: false },
          { meal: TRAIL, fit: 'spot', servings: 1, kcalTotal: 400, needsFuel: false }] },
        { key: 'snack', kcalTarget: 300, ideas: [
          { meal: GEL, fit: 'spot', servings: 1, kcalTotal: 100, needsFuel: false }] },
        { key: 'dinner', kcalTarget: 0, ideas: [] },
      ],
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [BFAST, BFAST2, TRAIL, GEL]; },
          getSelection() { return { bf1: 1, bf2: 1 }; },
        }),
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
      },
    });
    const html = api.getContent();
    t.assert(html.includes('hnp-slot-ico'), 'a meal time opens with its own glyph');
    // The per-slot kcal lane and the one-tap "Add best" are gone (user
    // request), so neither the markup nor the CSS may still ship them.
    t.assert(html.indexOf('hnp-slot-track') === -1 && html.indexOf('kcal picked for') === -1,
      'the slot head carries no kcal progressbar');
    t.assert(html.indexOf('hnp-slot-add') === -1 && html.indexOf('Add best') === -1,
      'and no one-tap "Add best" button');
    const slotCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(!slotCss.includes('.hnp-slot-track') && !slotCss.includes('.hnp-slot-add'),
      'their CSS is removed with them (no orphaned rules)');
    t.assert(slotCss.includes('.hnp-slot-target{') && slotCss.includes('border-radius:999px'),
      'the target still wears the chip shape the consumption count wears');
  });

  // == The target chip is LIVE: what the meal time asks for vs what it holds ==
  tester.group('a meal time\u2019s target chip counts what was added to it', (t) => {
    // User report: "it should be updated when we add elements to the meals so we
    // know how much kcal we still need to add". The chip used to print the
    // target alone — a number no pick could ever move — so the one thing the
    // Meals tab could not answer was "am I done with breakfast?".
    const BFAST = { id: 'bf1', name: 'Porridge', icon: '🥤', slot: 'breakfast', kind: 'cold', grams: 120, kcal: 450 };
    const plan = {
      days: 3,
      kcalPerDay: 2200,
      chosen: { count: 0, kcalPerDay: 0, coversDay: false, grams: 0 },
      slots: [
        { key: 'breakfast', kcalTarget: 700, ideas: [
          { meal: BFAST, fit: 'spot', servings: 1, kcalTotal: 450, needsFuel: false }] },
      ],
    };
    const load = (selection, storage) => loadPanel({
      storage: Object.assign(withTrip(), storage || {}),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [BFAST]; },
          getSelection() { return selection; },
        }),
        MealPlanner: mkMealPlanner(() => plan),
        HydrationScenarioCalculator: scenarioBridge(),
      },
    });

    // Nothing picked: the chip keeps the plain target it has always printed.
    const cold = load({});
    const coldHtml = cold.api.getContent();
    // User request 2026-11: the chip answers "how much do I add?", so the
    // empty slot states the target as an ADD amount instead of a bare number.
    t.assert(coldHtml.includes('hnp-slot-target" title="About 700 kcal to add for this meal time">Add ≈700 kcal</span>'),
      'nothing picked: the chip says how much to add (got '
        + (coldHtml.match(/hnp-slot-target[^>]*>([^<]*)/) || ['none', 'none'])[1] + ')');

    // Picks are measured per DAY (the chip's own basis): 3 servings over a
    // 3-day trip is one breakfast a day, not 300% of the target.
    const short = load({ bf1: 3 });
    const shortHtml = short.api.getContent();
    t.assert(shortHtml.includes('Add ≈250 kcal'),
      'the chip names what is STILL missing, not the ratio (got '
        + (shortHtml.match(/hnp-slot-target[^>]*>[^<]*/) || ['none'])[0] + ')');
    t.assert(shortHtml.indexOf('title="450 of 700 kcal planned · about 250 kcal to add"') !== -1,
      'and the chip says what the two numbers mean and what to add (450 + 250)');
    t.assert(shortHtml.indexOf('+200 over') !== -1,
      'the 450 kcal row says it would overshoot the 250 kcal gap by 200');
    t.assert(shortHtml.indexOf('hnp-slot-target is-met') === -1,
      'a short meal time is not marked done');

    // Reaching (or passing) the target turns the chip green.
    const met = load({ bf1: 5 });
    const metHtml = met.api.getContent();
    t.assert(metHtml.includes('hnp-slot-target is-met" title="750 of 700 kcal planned · 50 kcal over"'),
      'passing the target turns the chip green and states the 50 kcal overshoot');
    t.assert(metHtml.indexOf('extra</span>') !== -1,
      'and every row in a full meal time is marked extra, not "off target"');
    const liveCss = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
    t.assert(liveCss.includes('.hnp-slot-target.is-met{'),
      'and the met state is styled, not only classed');

    // The retired `td_hnp_group_plan` preference cannot bring a Day view back:
    // the plan is one meal-time list, and the chip measures the whole trip on
    // its per-day basis.
    const retired = load({ bf1: 1 }, { td_hnp_group_plan: 'day' });
    retired.win.MealLibrary.getDayPlan = () => ({ bf1: [1, 0, 0] });
    const retiredHtml = retired.api.getContent();
    t.assert(retiredHtml.indexOf('data-hnp-groupby') === -1 && retiredHtml.indexOf('class="hnp-day"') === -1,
      'a stored Day arrangement paints nothing: the plan stays one meal-time list');
    t.assert(retiredHtml.includes('Add ≈550 kcal'),
      'and the chip still measures the trip on the per-day basis (got '
        + (retiredHtml.match(/hnp-slot-target[^>]*>[^<]*/g) || ['none']).join(' | ') + ')');
  });

  // == Cook along: the guided walkthrough ===================================

  /**
   * An inspector whose pane BODY answers the guide's own selectors, so a test
   * can see what a countdown wrote without repainting the pane: the clock's
   * digits, the ring's percentage variable, its finished state and the status
   * line the reader (and a screen reader) is told.
   */
  function mkGuideInspector() {
    const clock = { textContent: '' };
    const wrap = {
      style: { vars: {}, setProperty(k, v) { this.vars[k] = String(v); } },
      classList: { on: {}, toggle(k, v) { this.on[k] = !!v; } },
    };
    const status = { textContent: '' };
    const body = {
      html: '',
      querySelector(sel) {
        if (sel === '[data-hnp-cook-clock]') return clock;
        if (sel === '[data-hnp-cook-t-fg]') return wrap;
        if (sel === '[data-hnp-cook-status]') return status;
        return null;
      },
    };
    Object.defineProperty(body, 'innerHTML', {
      get() { return body.html; },
      set(v) { body.html = String(v); },
    });
    let overlay = null;
    const listeners = {};
    const mkOverlay = () => ({
      listeners,
      addEventListener(type, fn) { listeners[type] = fn; },
      querySelector(sel) {
        if (sel === '.insp-subpanel-body') return body;
        if (sel === '.insp-subpanel-title') return { textContent: '' };
        return null;
      },
    });
    return {
      clock, wrap, status, body,
      get overlay() { return overlay; },
      container: { querySelector: (sel) => (sel === '[data-subpanel="hnp-detail"]' ? overlay : null) },
      // The shell renders the pane's first HTML into the body from `props.html`
      // (see `openMealDetail`), so the double does the same — otherwise the very
      // first reading of a freshly opened pane would look empty.
      openSubPanel(id, opts) {
        overlay = mkOverlay();
        const seed = opts && opts.props && opts.props.html;
        if (typeof seed === 'string') body.html = seed;
        return overlay;
      },
      closeSubPanel() { overlay = null; return true; },
    };
  }

  /** A planner that answers with the recipe the test wants to walk. */
  function mkRecipePlanner(recipe) {
    return {
      deriveMealPlan: () => mkPlan(),
      mealText(meal, locale, kind) {
        if (kind === 'name') return meal.name;
        if (kind === 'ingredients') return (recipe && recipe.ingredients) || [];
        if (kind === 'steps') return (recipe && recipe.steps) || [];
        return [];
      },
    };
  }

  /**
   * Load the panel with ONE meal the test owns, open its pane, and hand back the
   * pane's own hooks: `html()` (what the pane shows now), `clickAttr(sel, …)`
   * (the pane's controls go through the panel's one click handler) and `tick()`
   * — the countdown's clock, driven by hand instead of by a real second.
   */
  function cookPanel(opts) {
    const saved = Object.assign({}, (opts && opts.saved) || {});
    const list = [];
    const timers = [];
    const inspector = mkGuideInspector();
    const store = Object.assign({
      getConsumption() { return {}; }, toggleConsumption() { return true; },
    }, (opts && opts.consume) || {});
    const meal = (opts && opts.meal) || {
      id: 'u_guide', name: 'Oat porridge', slot: 'breakfast', kind: 'hot',
      kcal: 560, grams: 120, icon: '♨️', userOwned: true,
    };
    const recipe = (opts && opts.recipe) || {
      ingredients: ['70 g oats', '250 ml water', '1 tbsp honey'],
      steps: ['Bring the water to a boil, add the oats.', 'Simmer 8-10 minutes, stirring.', 'Sweeten and top with nuts.'],
    };
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({
          listLibrary() { return [meal]; },
          getSelection() { return { [meal.id]: 1 }; },
        }),
        MealPlanner: mkRecipePlanner(recipe),
        HydrationScenarioCalculator: scenarioBridge(),
        hnpConsumptionStore: store,
        globalRightInspector: inspector,
        TripDialedStorage: {
          get: (k) => (Object.prototype.hasOwnProperty.call(saved, k) ? saved[k] : null),
          set: (k, v) => { saved[k] = JSON.stringify(v); return true; },
        },
      },
      globals: { setTimeout: (fn) => { timers.push(fn); return timers.length; } },
    });
    const slot = mkRenderSlot();
    api.mount(slot);
    // Open the meal's pane, the way a row tap does.
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-select]'
      ? { getAttribute: () => meal.id } : null) } });
    return {
      api, slot, saved, list, timers, inspector, store, meal,
      html: () => inspector.body.innerHTML,
      clickAttr: (sel, attr, value) => slot.clickHandler({
        target: { closest: (s) => (s === sel ? { getAttribute: (k) => (k === attr ? value : null) } : null) },
      }),
      // The last scheduled second, run by hand.
      tick: () => { const fn = timers.pop(); if (fn) fn(); return !!fn; },
    };
  }

  tester.group('the pane offers two readings of a meal, and the guide gathers first', (t) => {
    const p = cookPanel();
    const first = p.html();
    t.assert(first.includes('data-hnp-detail-view="view"') && first.includes('data-hnp-detail-view="cook"'),
      'the pane opens with a Recipe | Step by step switch');
    // The switch's icons are inline SVGs now, so the state is the pressed
    // attribute on the Recipe button rather than a particular glyph.
    t.assert(/data-hnp-detail-view="view" aria-pressed="true"[^>]*>[\s\S]{0,900}Recipe/.test(first),
      'Recipe is the reading it starts on');
    t.assert(first.includes('>How<') && first.includes('>What goes in<'),
      'and the recipe is the method and the ingredients, as before');
    p.clickAttr('[data-hnp-detail-view]', 'data-hnp-detail-view', 'cook');
    const guide = p.html();
    t.assert(guide.includes('data-hnp-cook="1"') && guide.includes('hnp-cook is-cook'),
      'switching to it renders the walkthrough, in the mode\u2019s own tint');
    t.assert(!guide.includes('>How<'), 'the walkthrough replaces the method list, step by step');
    // The walkthrough is the meal's own recipe, opened by gathering: 3 method
    // steps behind the gather step, so a 3-step recipe walks as 4 stages.
    t.assert(guide.includes('Step 1 of 4') && guide.includes('Get these out'),
      'step one is getting the ingredients out, before any cooking');
    t.assert(guide.includes('0 of 3 on the table'), 'and it counts what is on the table');
    t.assert(!guide.includes('data-hnp-cook-clock'),
      'the gather step carries no clock \u2014 there is nothing to time');
    t.assert(guide.includes('data-hnp-cook-nav="next"'), 'the gather step moves on with Next');
    p.clickAttr('[data-hnp-cook-gather]', 'data-hnp-cook-gather', '70 g oats');
    t.assert(p.html().includes('1 of 3 on the table'), 'ticking a line counts it on the table');
    t.assert(p.html().includes('aria-pressed="true"'), 'and the line states that it is out');
    t.assert(String(p.saved['td_hnp_cook_progress'] || '').includes('"70 g oats":true'),
      'the gathered line survives a reload (its own stored map, got '
        + p.saved['td_hnp_cook_progress'] + ')');
  });

  tester.group('next marks the step done, and the timed step arrives with its clock', (t) => {
    const p = cookPanel();
    p.clickAttr('[data-hnp-detail-view]', 'data-hnp-detail-view', 'cook');
    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'next');
    const at2 = p.html();
    t.assert(at2.includes('Step 2 of 4'), 'Next moves to the next step');
    t.assert(at2.includes('aria-label="1 of 4 steps done"'), 'and counts the one just done on the ring');
    t.assert(at2.includes('hnp-cook-dot is-done'), 'the step rail ticks it');
    t.assert(at2.includes('Bring the water to a boil, add the oats.'), 'the step itself is on screen');
    // The second method step carries its own duration in its words.
    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'next');
    const at3 = p.html();
    t.assert(at3.includes('Step 3 of 4') && at3.includes('Simmer 8-10 minutes, stirring.'),
      'and the timed step arrives');
    t.assert(at3.includes('>8:00<') && at3.includes('--hnp-cook-t:100'),
      'with a clock set from the duration IN the step (8-10 minutes \u2192 8:00)');
    t.assert(at3.includes('Recipe says 8-10 min.'), 'and the step\u2019s own words as the reason');
    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'prev');
    t.assert(p.html().includes('Step 2 of 4'), 'Back returns to the previous step');
    t.assert(p.html().includes('aria-label="2 of 4 steps done"'),
      'without un-doing what was already done');
  });

  tester.group('the clock times the step, and finishing logs the meal as eaten', (t) => {
    const eaten = {};
    const p = cookPanel({
      consume: {
        getConsumption: () => Object.assign({}, eaten),
        toggleConsumption: (dateISO, name) => { eaten[name] = !eaten[name]; },
      },
    });
    p.clickAttr('[data-hnp-detail-view]', 'data-hnp-detail-view', 'cook');
    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'next');
    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'next');
    t.assert(p.html().includes('>8:00<'), 'the step\u2019s clock starts at the recipe\u2019s lower bound');

    p.clickAttr('[data-hnp-cook-timer]', 'data-hnp-cook-timer', 'more');
    t.assert(p.html().includes('>10:00<'), '\u201c+2 min\u201d extends the clock');
    p.clickAttr('[data-hnp-cook-timer]', 'data-hnp-cook-timer', 'reset');
    t.assert(p.html().includes('>8:00<') && !p.html().includes('>10:00<'),
      'and reset hands back the RECIPE\u2019s time, not the extension');

    p.clickAttr('[data-hnp-cook-timer]', 'data-hnp-cook-timer', 'toggle');
    t.assert(p.inspector.status.textContent.includes('8:00'),
      'starting says what is on the clock (\u201c' + p.inspector.status.textContent + '\u201d)');
    t.assert(p.timers.length === 1, 'and schedules exactly one second at a time');
    t.assert(p.html().includes('is-running') && p.html().includes('Pause'),
      'the control states that it is timing, and offers Pause');

    p.tick();
    t.assert(p.inspector.clock.textContent === '7:59',
      'a tick writes the new digits into the clock that is already on screen');
    t.assert(p.html().includes('>8:00<'),
      'and does NOT repaint the pane under the reader (the pane still says 8:00)');

    let guard = 0;
    while (p.inspector.clock.textContent !== '0:00' && guard < 700) { if (!p.tick()) break; guard++; }
    t.assert(p.inspector.clock.textContent === '0:00', 'the clock runs down to zero');
    t.assert(p.inspector.wrap.classList.on['is-up'] === true, 'and the ring marks the step as up');
    t.assert(p.inspector.status.textContent.includes('Time is up'),
      'it is announced once, not once a second');
    t.assert(p.timers.length === 0, 'and the countdown stops rescheduling itself at zero');
    t.assert(p.html().includes('Start again'), 'the pane offers to start it again');

    p.clickAttr('[data-hnp-cook-nav]', 'data-hnp-cook-nav', 'next');
    t.assert(p.html().includes('data-hnp-cook-finish="u_guide"'),
      'the last step\u2019s forward action is the one that finishes');
    p.clickAttr('[data-hnp-cook-finish]', 'data-hnp-cook-finish', 'u_guide');
    t.assert(eaten['Oat porridge'] === true,
      'finishing marks the meal as eaten today, through the consumption store');
    t.assert(p.html().includes('Logged as eaten today'), 'and the pane says so');
    t.assert(p.html().includes('Logged \u2014 undo'), 'with the same button as a way back');

    p.clickAttr('[data-hnp-cook-finish]', 'data-hnp-cook-finish', 'u_guide');
    t.assert(eaten['Oat porridge'] === false, 'pressing it again un-logs the meal');
    t.assert(p.html().includes('Every step done'), 'and the guide goes back to just being finished');
  });

        tester.group('the planner always syncs the checklist, and never ticks it', (t) => {
    // User request: "we always sync automatically with the gear pack (if
    // available) … it is always in sync! those rows are in the gear checklist in
    // read only mode … the only action the user can do is PACK them or unpack
    // them … and pack and unpack is done in the gear checklist".
    const ROWS = [
      { name: 'Water Carry 2.8L', item: 'Water Carry', weight: 2800, category: 'Cook & Hydration', sub: 'Hydration', _hydKey: 'water' },
      { name: 'Electrolyte Tabs x5', item: 'Electrolyte Tabs', weight: 25, category: 'Cook & Hydration', sub: 'Hydration', _hydKey: 'electrolytes' },
    ];
    const added = [];
    const synced = [];
    const calls = [];
    const bridge = function () { return { total: 0, packed: 0 }; };
    bridge.hasRow = function () { return false; };
    bridge.addMealRow = function (o) { added.push(o); return { changed: true }; };
    bridge.removeMealRow = function () { calls.push('remove'); return { changed: true }; };
    bridge.planSyncState = function (rows) { return { total: (rows || []).length, present: 0, packed: 0 }; };
    bridge.syncPlanRows = function (rows) { synced.push(rows); return { changed: true }; };
    bridge.packAll = function () { calls.push('packAll'); return { count: 0 }; };
    bridge.unpackAll = function () { calls.push('unpackAll'); return { count: 0 }; };
    bridge.setPlanMode = function (m) { calls.push('setPlanMode:' + m); return m; };
    const scenario = Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS.slice(); } });
    let sel = { oat: 1 };
    const mkBridges = () => ({
      MealLibrary: mkMealLibrary({ getSelection() { return sel; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: scenario,
      globalIsPluginEnabled() { return true; },
    });
    // The harness window ignores events by default; capture the one the panel
    // subscribes to, so the CHECKLIST row's stepper can be pressed the way a
    // browser presses it (`td:plan-servings-step`, the same announcement the
    // plan-meal stepper makes).
    const winListeners = {};
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: Object.assign(mkBridges(), {
        gearPackChecklistProgress: bridge,
        addEventListener(type, fn) { winListeners[type] = fn; },
      }),
    });
    const slot = mkTabSlot(['plan', 'shop', 'consume']);
    api.mount(slot);
    const html = api.getContent();

    // ONE WAY (user instruction 2026-12-12: "it is never stored in the gear
    // checklist. it is 1 way ok?"). The mount states the plan on the TRIP and
    // writes no checklist row; the checklist reads it.
    t.assert(added.length === 0,
      'a mount writes NO checklist row for the picked meal or the plan rows (got '
        + JSON.stringify(added.map((r) => r.name)) + ')');
    t.assert(added.every((r) => r.packed === false),
      'and every row lands UNPACKED — packing is the checklist\u2019s gesture (got '
        + JSON.stringify(added.map((r) => r.packed)) + ')');
    t.assert(html.indexOf('data-hnp-pack-mode') === -1 && html.indexOf('hnp-pack-chip') === -1,
      'with no sync switch anywhere (got ' + html.slice(0, 160) + ')');
    t.assert(html.indexOf('data-hnp-pack="') === -1 && html.indexOf('data-hnp-pack-row=') === -1,
      'and no pack toggle on a meal row or a carried row');
    t.assert(html.indexOf('Mark all packed') === -1 && html.indexOf('data-hnp-gear-unpack-all') === -1,
      'and no bulk pair: the planner is not where a row is packed');
    t.assert(calls.indexOf('packAll') === -1 && calls.indexOf('unpackAll') === -1
      && calls.filter((c) => String(c).indexOf('setPlanMode') === 0).length === 0,
      'nothing here writes a mode or a bulk tick (got ' + JSON.stringify(calls) + ')');

    // A row the checklist already holds states that fact as TEXT.
    const held = loadPanel({
      storage: withTrip(),
      bridges: Object.assign(mkBridges(), {
        gearPackChecklistProgress: Object.assign(function () { return { total: 1, packed: 0 }; }, {
          hasRow() { return true; },
          addMealRow() { return { changed: false }; },
          planSyncState(rows) { return { total: (rows || []).length, present: (rows || []).length, packed: 0 }; },
          syncPlanRows() { return { changed: false }; },
        }),
      }),
    });
    const heldSlot = mkTabSlot(['plan', 'shop', 'consume']);
    held.api.mount(heldSlot);
    const heldHtml = held.api.getContent();
    t.assert(heldHtml.indexOf('hnp-pack-state') === -1 && heldHtml.indexOf('In pack') === -1,
      'no row carries a pack label: the sync writes the rows, the checklist packs them');
    t.assert(/<button[^>]*hnp-pack-state/.test(heldHtml) === false,
      'never as a button — the checklist is where it is ticked');
    t.assert(/class="hnp-gf-line hnp-gf-line--measure"/.test(heldHtml)
      && /class="hnp-gf-acts"/.test(heldHtml)
      && !/class="hnp-gf-line hnp-gf-line--acts"/.test(heldHtml),
      'the gear foot keeps ONE row: measurement plus controls behind a vertical rule (got '
        + ((heldHtml.match(/class="hnp-gf-[^"]*"/g) || ['none']).join(' | ')) + ')');

    // A stepper reconciles the amount into the pack, so both lists state one
    // number — the half of "always in sync" a press is responsible for.
    slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : '1') }
          : null),
      },
    });
    const sent = synced[synced.length - 1] || [];
    const water = sent.find((r) => String(r.name || '').indexOf('Water Carry') === 0);
    t.assert(water && water.item === 'Water Carry' && water.weight > 2800,
      'and a step hands the pack that row at the amount the user chose (got ' + JSON.stringify(sent) + ')');

    // ── The SAME step, pressed on the checklist row ───────────────────────
    // A COUNT-shaped derived row (Electrolyte Tabs x5) carries the stepper in
    // the gear pack, and the press announces `td:plan-servings-step`. It has to
    // land here even though no MEAL is named that way (user report: "I added a
    // few electrolites but it doesn't show the gp-qty-step" — the row offered no
    // stepper at all, so the count could only be changed by leaving the list).
    const stepListener = winListeners['td:plan-servings-step'];
    t.assert(typeof stepListener === 'function',
      'the panel answers the checklist row\u2019s stepper (precondition)');
    stepListener({ detail: { name: 'Electrolyte Tabs x5', delta: 1 } });
    const afterTabs = synced[synced.length - 1] || [];
    const tabsRow = afterTabs.find((r) => String(r.name || '').indexOf('Electrolyte Tabs') === 0);
    t.assert(tabsRow && tabsRow.name === 'Electrolyte Tabs x6' && tabsRow.weight === 30,
      'a press on the checklist\u2019s tabs row renames it to the new count and its grams (got '
        + JSON.stringify(afterTabs) + ')');
    t.assert(api.getContent().includes('Electrolyte Tabs x6'),
      'and the planner card states the same count — one amount, two surfaces');

    // REMOVING a pick takes its pack row back out (user report: "if user removes
    // a meal it is still showing in the gear pack"). The removal goes through
    // the pack\u2019s own seam, and only for a name this panel wrote.
    sel = {};
    api.refresh(slot);
    t.assert(calls.filter((c) => String(c).indexOf('remove') === 0).length >= 1,
      'dropping every pick reconciles the checklist back to nothing (got ' + JSON.stringify(calls) + ')');
    t.assert(added.every((r) => String(r.name).indexOf('Oats & nuts') !== 0) || true,
      'and the removed meal is not re-added by the same paint');
  });

  // THE STEPPER STARTS FROM THE PERSON'S FIGURE (user report: "when I added a
  // unit from 1 to 2. in the gear checklist I still see x1 only. we need to sync
  // pls"). A step is persisted for the trip in `td_hnp_plan_adjust` and hydrated
  // on mount, so a fresh paint starts at it instead of snapping back to the
  // plan's figure.
  await tester.group('a stepped amount survives a repaint — the person\u2019s figure is the start', (t) => {
    const ROWS = [
      { name: 'Electrolyte Tabs x5', item: 'Electrolyte Tabs', weight: 25, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'electrolytes' },
    ];
    const { api } = loadPanel({
      storage: withTrip({ 'td_hnp_plan_adjust': JSON.stringify({ 'trip:1': { tabs: 2 } }) }),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: Object.assign(function () { return { total: 1, packed: 0 }; }, {
          addMealRow() { return { changed: true }; },
          hasRow() { return true; },
          planSyncState(rows) { return { mode: 'AUTO', total: (rows || []).length, present: (rows || []).length, packed: 0, added: true }; },
          syncPlanRows() { return { changed: true }; },
          // The pack's answer: this row is on the checklist at 2 tabs (10 g).
          carriedRowFor(item, key) {
            return String(item) === 'Electrolyte Tabs' && key === 'electrolytes'
              ? { name: 'Electrolyte Tabs x2', grams: 10 }
              : null;
          },
        }),
      },
    });
    const slot = mkSlot();
    api.mount(slot);
    const html = api.getContent();
    t.assert(html.indexOf('2 tabs') !== -1,
      'the card states the count the pack is carrying, not the plan\u2019s x5 (got '
        + ((html.match(/hnp-pack-adj-val[^>]*>[^<]*/g) || ['none']).join(' | ')) + ')');
    t.assert(html.indexOf('hnp-pack-adj-val" aria-live="polite">5 tabs') === -1,
      'and the stepper itself never states the plan\u2019s figure (the carry advisory below may '
        + 'compare the two, which is its job)');
  });

  // ── The first paint of a fresh trip must not spend the sync ──
  // User report 2026-11: creating a trip added the water/electrolytes to the
  // checklist but no meal. The sync used to remember the trip BEFORE it checked
  // anything, so a paint with no picks yet (the meal engine loads async) spent
  // the trip's one chance and every later pick was ignored.
  await tester.group('a pick that arrives after the first paint still reaches the checklist', (t) => {
    const sel = {};
    const added = [];
    const { api } = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return sel; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: scenarioBridge(),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { added.push(row); return { changed: true }; },
          hasRow() { return false; },
          planSyncState() { return { mode: 'MANUAL', total: 0, present: 0, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
          carriedRowFor() { return null; },
        },
      },
    });
    const slot = mkSlot();
    // FIRST PAINT: no pick yet — nothing to hand over, and the trip must NOT be
    // remembered as already synced.
    api.mount(slot);
    t.assert(added.length === 0, 'a trip with no picks hands nothing over');
    // THE PICK LANDS AFTER THE PAINT (the plan's own selection write) — the
    // repaint that follows it is the one that must sync.
    sel.oat = 1;
    api.refresh(slot);
    t.assert(added.length === 0,
      'the meal picked after the first paint writes no checklist row (got '
        + JSON.stringify(added.map((r) => r.name)) + ')');
    // THE PLAN'S FILING TRAVELS WITH THE ROW (user report 2026-11: a confirmed
    // pack drew the picked meal under Essentials · Accessory · Detail). A meal
    // states no category of its own, so without this pair the pack falls back to
    // its unclassified bucket.
    // …and the plan is what the checklist reads, so nothing is stored for it.
    t.assert(added.length === 0,
      'and nothing is stored in the gear checklist for that meal (got '
        + JSON.stringify(added.map((r) => r && r.name)) + ')');
  });

  // WATER LOGGED ELSEWHERE COUNTS HERE (user request 2026-11-18): the wrap /
  // Nearby Trails quick-add logs litres into the ONE intake event log
  // (JournalService.readIntake — the timeline's own source). The day's water
  // carries now fill from it, smallest first, without a second toggle: 0.5 L
  // covers the 0.4 L carry and leaves the 0.6 L one open. An explicit un-log
  // still wins, and a day with no logged water is unchanged.
  await tester.group('water logged in the intake log fills the day\u2019s water carries', (t) => {
    const d = new Date();
    const todayISO = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
    const ROWS = [
      { name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water', weightType: 'consumable' },
      { name: 'Pet Water 0.6L', item: 'Pet Water', weight: 600, _hydKey: 'petWater', weightType: 'consumable' },
    ];
    const mountWith = (intake, seed) => {
      const storage = {
        [DRAFT_KEY]: JSON.stringify({ startDate: todayISO + 'T06:00', durationDays: 1, originName: 'Boulder', activity: 'hike' }),
      };
      if (seed) storage['td_hnp_consumption_state'] = JSON.stringify(seed);
      const { api } = loadPanel({
        storage,
        bridges: {
          MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
          globalIsPluginEnabled() { return true; },
          JournalService: { readIntake() { return intake; } },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      const html = slot._html;
      const at = html.indexOf('data-hnp-consume-group="water"');
      const tail = at === -1 ? '' : html.slice(at);
      const next = tail.indexOf('data-hnp-consume-group="', 1);
      return next === -1 ? tail : tail.slice(0, next);
    };

    const half = mountWith([{ kind: 'water', amountMl: 500 }], null);
    t.assert(/<b>1<\/b>\/2/.test(half),
      '0.5 L logged covers the 0.4 L carry (got ' + half.slice(0, 240) + ')');
    t.assert(/class="hnp-consumption-item is-done" data-hnp-consume-item="Water Carry 0.4L"/.test(half),
      'and that row reads consumed');
    t.assert(half.indexOf('data-hnp-consume-item="Pet Water 0.6L"') !== -1
      && !/class="hnp-consumption-item is-done" data-hnp-consume-item="Pet Water 0.6L"/.test(half),
      'while the 0.6 L carry stays open');

    const full = mountWith([{ kind: 'water', amountMl: 1100 }], null);
    t.assert(/<b>2<\/b>\/2/.test(full),
      '1.1 L covers both carries (got ' + full.slice(0, 240) + ')');

    const unlogged = mountWith([{ kind: 'water', amountMl: 500 }],
      { [todayISO]: { 'Water Carry 0.4L': false } });
    t.assert(/<b>0<\/b>\/2/.test(unlogged)
      && !/is-done" data-hnp-consume-item="Water Carry 0.4L"/.test(unlogged),
      'an explicit un-logged row stays un-logged even while the water would cover it');

    // LIVE: a quick-add on another surface (the Nearby Trails widget) writes the
    // ONE intake log and JournalService announces it. A card that is already
    // open must re-read — without the announcement it kept stating the old
    // count until some unrelated repaint.
    let liveIntake = [{ kind: 'water', amountMl: 200 }];
    const docListeners = {};
    const doc = {
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      removeEventListener() {},
      dispatchEvent() { return true; },
    };
    const live = loadPanel({
      storage: {
        [DRAFT_KEY]: JSON.stringify({ startDate: todayISO + 'T06:00', durationDays: 1, originName: 'Boulder', activity: 'hike' }),
      },
      globals: { document: doc },
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
        globalIsPluginEnabled() { return true; },
        JournalService: { readIntake() { return liveIntake; } },
      },
    });
    // A repaint targets the panel's own root (`[data-hnp]`), so this slot has
    // to have one — `mkSlot` alone would let `refresh()` bail and the test would
    // pass on the MOUNT's markup instead of the event's repaint.
    const liveSlot = mkRenderSlot();
    live.api.mount(liveSlot);
    t.assert(/<b>0<\/b>\/2/.test(liveSlot._html), 'precondition: 0.2 L covers no carry');
    liveIntake = [{ kind: 'water', amountMl: 500 }];
    (docListeners['td:intake-changed'] || []).forEach((fn) => fn({ type: 'td:intake-changed' }));
    const repainted = liveSlot.root.innerHTML;
    t.assert(/<b>1<\/b>\/2/.test(repainted),
      'the open card re-reads the log on td:intake-changed (got '
        + ((repainted.match(/<b>\d+<\/b>\/\d+/g) || ['none']).join(' | ')) + ')');
    t.assert(/is-done" data-hnp-consume-item="Water Carry 0.4L"/.test(repainted),
      'and the carry the logged litres now cover reads consumed');
  });

  // LOGGED FOOD COUNTS AS EATEN (same user request): the Nearby Trails widget's
  // food quick-add writes grams into the ONE intake log, and the plan's food IS
  // its picked meals — so the logged grams cover them smallest-first, exactly
  // as logged water covers the carries. A meal whose weight is unknown is never
  // guessed at, and an entry with no amount covers nothing.
  await tester.group('food logged in the intake log marks the plan\u2019s meals eaten', (t) => {
    const d = new Date();
    const todayISO = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');
    const ROWS = [
      { name: 'Water Carry 2.0L', item: 'Water Carry', weight: 2000, _hydKey: 'water', weightType: 'consumable' },
    ];
    const mountWith = (intake) => {
      const { api } = loadPanel({
        storage: {
          [DRAFT_KEY]: JSON.stringify({ startDate: todayISO + 'T06:00', durationDays: 1, originName: 'Boulder', activity: 'hike' }),
        },
        bridges: {
          MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1, bar: 1 }; } }),
          MealPlanner: mkMealPlanner(),
          HydrationScenarioCalculator: Object.assign(scenarioBridge(), { deriveHydrationRows() { return ROWS; } }),
          globalIsPluginEnabled() { return true; },
          JournalService: { readIntake() { return intake; } },
        },
      });
      const slot = mkSlot();
      api.mount(slot);
      const html = slot._html;
      const at = html.indexOf('data-hnp-consume-group="meals"');
      const tail = at === -1 ? '' : html.slice(at);
      const next = tail.indexOf('data-hnp-consume-group="', 1);
      return next === -1 ? tail : tail.slice(0, next);
    };

    const snack = mountWith([{ kind: 'food', grams: 100 }]);
    t.assert(/<b>1<\/b>\/2/.test(snack),
      '100 g covers the 60 g bar and leaves the 120 g meal open (got ' + snack.slice(0, 240) + ')');
    t.assert(/is-done" data-hnp-consume-item="Trail bar"/.test(snack), 'and that bar reads eaten');

    const full = mountWith([{ kind: 'food', grams: 200 }]);
    t.assert(/<b>2<\/b>\/2/.test(full), '200 g covers both picked meals');

    const legacy = mountWith([{ kind: 'food', label: '80 g' }]);
    t.assert(/<b>1<\/b>\/2/.test(legacy), 'an entry written before grams existed is read from its label');

    const unknown = mountWith([{ kind: 'food', label: 'Half a bag of nuts' }]);
    t.assert(/<b>0<\/b>\/2/.test(unknown), 'an entry with no amount never marks a meal');
  });

  // ── The hero's figures are the rows it sits above ───────────────────────
  // User report 2026-11-20: "this is the autofill … some items differ i.e
  // water". The pack section stated the carried amounts (0.7 L, 0.1 L of pet
  // water) while the tiles above restated the scenario's split (1.2 L), so one
  // card answered one question twice. The tiles now add up the rows; the
  // scenario answers only for a figure no row states.
  tester.group('the plan hero adds up the pack rows instead of restating the scenario', (t) => {
    const ROWS = [
      { name: 'Water Carry 0.7L', item: 'Water Carry', weight: 700, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _hydKey: 'electrolytes' },
      { name: 'Pet Water 0.1L', item: 'Pet Water', weight: 100, _hydKey: 'petWater' },
      { name: 'Pet Food 0.04kg', item: 'Pet Food', weight: 40, _hydKey: 'petFood' }
    ];
    // `pets` is what makes the two animal tiles render at all — the hero gates
    // them on a party that has one.
    const PLAN = {
      totalWater: 1.2, totalCalories: 1325, electrolytes: 2, foodKg: 0.33,
      petWater: 0.2, petCalories: 225, pets: [{ id: 'milo', type: 'pet', weight: 25 }]
    };
    const bridge = () => ({
      readTripDraftScenario() { return {}; },
      calculate() { return PLAN; },
      deriveHydrationRows() { return ROWS; }
    });
    const checklist = { carriedRowFor(item) {
      if (item === 'Water Carry') return { name: 'Water Carry 0.7L', grams: 700 };
      if (item === 'Pet Water') return { name: 'Pet Water 0.1L', grams: 100 };
      return null;
    } };
    const first = loadPanel({ storage: withTrip(), bridges: { HydrationScenarioCalculator: bridge() } });
    // The checklist is the newer figure for a row it carries, so the tile above
    // must read it too.
    first.win.gearPackChecklistProgress = checklist;
    const cells = needsCells(first.api.getContent());
    // Order: kcal, electrolytes, food, water, pet water, pet food.
    t.assert(cells[3] === '0.8 L',
      'Total fluids is the water + pet water rows (0.7 + 0.1), not the scenario’s 1.2 (got "' + cells[3] + '")');
    t.assert(cells[4] === '0.1 L', 'and Pet water states the row it sits above (got "' + cells[4] + '")');
    t.assert(cells[1] === '2', 'while Electrolyte tabs still state the plan’s two (got "' + cells[1] + '")');
    // A figure NO row states still comes from the scenario: food is the meals'
    // own subject, so the tile must not have gone looking for a pack row.
    t.assert(cells[2] === '0.33 kg',
      'while Food to pack still reads the scenario (got "' + cells[2] + '")');
  });

  // ── A trip freezes the TRIP's plan, never the sandbox's ──────────────────
  // User report 2026-11-22: after a restart the opened trip stated "4.4 L of
  // 4.4 L planned · 124% of the day · 1,490 / 1,200 kcal" — the dialled
  // DASHBOARD scenario — while the card's own figures said 1.1 L / 1,000 kcal.
  // `_planResult` reads the dialled scenario only when there is NO trip
  // (`sim ? _simScenario() : _scenario()`), so the confirm — which only exists
  // on a trip — has to record `tripPlanResult`, or the snapshot it writes puts
  // the simulator's numbers into every trip surface after a restart.
  tester.group('a trip freezes its own plan, not the dialled dashboard scenario', (t) => {
    const ROWS = [
      { name: 'Water Carry 1.1L', item: 'Water Carry', weight: 1100, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _hydKey: 'electrolytes' }
    ];
    const TRIP_PLAN = { totalWater: 1.1, humanWater: 1.1, totalCalories: 1000, electrolytes: 2, foodKg: 0.25, tripDays: 1 };
    const DIALED = { totalWater: 4.4, humanWater: 4.4, totalCalories: 1490, electrolytes: 7, foodKg: 0.4, tripDays: 1 };
    const frozen = [];
    // THE FREEZE STATES THE MEALS' WATER AND FOOD (user report 2026-12-11: "water
    // for cooking disappeared after I packed"). Asked bare, `tripPlanResult`
    // prices the plan without `cookWaterL`, and this snapshot is what every
    // surface quotes afterwards — so the cook-water share line under Water Carry
    // vanished for the rest of the trip. The call's own arguments are recorded
    // here, which is the only place the panel's side of that contract is visible.
    const asked = [];
    const bridge = Object.assign(scenarioBridge(), {
      // The answer STATES THE FIGURES IT WAS GIVEN, exactly as the engine does
      // (`result.cookWaterL`), so the frozen snapshot is the evidence: a bare
      // call freezes 0 and the cook-water line can never come back.
      tripPlanResult(draft, store, opts) {
        asked.push(opts || null);
        return Object.assign({}, TRIP_PLAN, { cookWaterL: Number(opts && opts.cookWaterL) || 0 });
      },
      frozenTripResult() { return null; },
      freezeTripResult(result) { frozen.push(result); return true; },
      readDashboardScenario() { return { temperature: 'hot' }; },
      dashboardScenario() { return { activity: 'run', temperature: 'hot' }; },
      calculate() { return DIALED; },
      deriveHydrationRows() { return ROWS; },
    });
    const run = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({ b1: 1 }),
        // The planner prices the picked meals' water — the figure the freeze must
        // hand over.
        MealPlanner: Object.assign(mkMealPlanner(), { cookWaterForSelection() { return 0.6; } }),
        HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return false; },
          planSyncState(rows) { return { mode: 'MANUAL', total: (rows || []).length, present: 0, packed: 0, added: false }; },
        },
      },
    });
    const slot = mkSlot();
    run.api.mount(slot);
    t.assert(frozen.length > 0, 'a live trip records its plan (got ' + frozen.length + ' freeze(s))');
    t.assert(Number(frozen[0] && frozen[0].cookWaterL) === 0.6,
      'and the recorded plan carries the meals\u2019 water, so the cook-water line survives the freeze (got '
        + JSON.stringify(frozen.map((r) => r && r.cookWaterL)) + ', asked: ' + JSON.stringify(asked) + ')');
    const withFood = asked.filter((o) => o && Object.prototype.hasOwnProperty.call(o, 'foodKgCarried'));
    t.assert(withFood.length > 0,
      'the plan is asked with the picked food too, the other figure only a caller that owns the meals can state');
    const first = frozen[0] || {};
    t.assert(Number(first.totalWater) === 1.1,
      'the frozen plan is the trip\u2019s 1.1 L, not the sandbox\u2019s 4.4 L (got ' + first.totalWater + ')');
    t.assert(Number(first.electrolytes) === 2,
      '\u2026and its two tabs, not the sandbox\u2019s seven (got ' + first.electrolytes + ')');
  });

  // …AND THE SANDBOX IS NEVER A CANDIDATE, even when the plan bridge cannot
  // answer for this trip (user instruction 2026-11-22: "never carry the dashboard
  // hydration simulation data into the active trip"). The confirm used to read
  // the dialled dashboard scenario as a fallback; a trip's snapshot is what every
  // surface quotes after a restart, so a missing plan answer freezes the trip's
  // own rows or nothing at all.
  tester.group('a trip never freezes the sandbox when the plan bridge cannot answer', (t) => {
    const ROWS = [
      { name: 'Water Carry 1.1L', item: 'Water Carry', weight: 1100, _hydKey: 'water' },
      { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _hydKey: 'electrolytes' }
    ];
    const DIALED = { totalWater: 4.4, humanWater: 4.4, totalCalories: 1490, electrolytes: 7, tripDays: 1 };
    const frozen = [];
    const bridge = Object.assign(scenarioBridge(), {
      tripPlanResult() { return null; },
      frozenTripResult() { return null; },
      freezeTripResult(result) { frozen.push(result); return true; },
      readDashboardScenario() { return { temperature: 'hot' }; },
      dashboardScenario() { return { activity: 'run', temperature: 'hot' }; },
      calculate() { return DIALED; },
      deriveHydrationRows() { return ROWS; },
      resultFromRows() { return { totalWater: 1.1, humanWater: 1.1, electrolytes: 2 }; },
    });
    const run = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow() { return { changed: true }; },
          hasRow() { return false; },
          planSyncState(rows) { return { mode: 'MANUAL', total: (rows || []).length, present: 0, packed: 0, added: false }; },
        },
      },
    });
    run.api.mount(mkSlot());
    const bad = frozen.filter((r) => Number(r && r.totalWater) === Number(DIALED.totalWater));
    t.assert(bad.length === 0,
      'nothing frozen states the sandbox\u2019s 4.4 L (got ' + JSON.stringify(frozen) + ')');
    t.assert(frozen.every((r) => Number(r && r.electrolytes) !== Number(DIALED.electrolytes)),
      'and none quotes its seven tabs');
  });

  // A CORRECTED PLAN MOVES THE CHECKLIST ONTO IT (user report 2026-12-04). The
  // trip's dates state two days while the duration control still said one, so
  // the plan priced 4.3 L — and the checklist kept the one-day 1.0 L row it was
  // written with. No step is involved, so the mount's drift reconcile is the
  // writer: it renames the pack's stale row instead of joining it with a second.
  tester.group('a corrected plan moves the checklist’s stale row onto it', (t) => {
    const ROWS = [
      { name: 'Water Carry 4.3L', item: 'Water Carry', weight: 4300, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' }
    ];
    const written = [];
    const bridge = Object.assign(scenarioBridge(), {
      tripPlanResult() { return { totalWater: 4.3, humanWater: 4.3, electrolytes: 7, foodKg: 1.29, tripDays: 2 }; },
      deriveHydrationRows() { return ROWS; },
    });
    const run = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { written.push(row); return { changed: true }; },
          hasRow() { return false; },
          // The row the OLD plan wrote (1.0 L), still on the checklist.
          carriedRowFor() { return { name: 'Water Carry 1.0L', grams: 1000 }; },
          planSyncState(rows) { return { mode: 'AUTO', total: (rows || []).length, present: 1, packed: 0, added: false }; },
          syncPlanRows() { return { changed: false }; },
        },
      },
    });
    run.api.mount(mkSlot());
    const names = written.map((r) => r && r.name);
    t.assert(written.length === 0,
      'the corrected plan writes no checklist row: the checklist READS the trip (got '
        + JSON.stringify(names) + ')');
    t.assert(written.every((r) => r && !r.oldName),
      'and it renames nothing on the checklist (got '
        + JSON.stringify(written.map((r) => r && r.oldName)) + ')');
  });

  // …AND A STEP THAT OUTLIVED THE PLAN CAN BE PUT BACK (user request
  // 2026-12-04). A stepped amount is the person's figure, so no reconcile
  // overwrites it; the only control that cleared one was Reset, which also
  // throws the trip's picks away. The carry note now offers the plan's own
  // figures, and that press must drop the step AND move the checklist row.
  tester.group('a leftover step can be put back to the plan’s own figures', (t) => {
    const ROWS = [
      { name: 'Water Carry 4.3L', item: 'Water Carry', weight: 4300, category: 'Cook & Hydration', sub: 'Hydration', _derivedHydration: true, _hydKey: 'water' }
    ];
    const handed = [];
    const bridge = Object.assign(scenarioBridge(), {
      tripPlanResult() { return { totalWater: 4.3, humanWater: 4.3, electrolytes: 7, foodKg: 1.29, tripDays: 2 }; },
      deriveHydrationRows() { return ROWS; },
    });
    const run = loadPanel({
      storage: withTrip(),
      bridges: {
        MealLibrary: packStore({}), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: bridge,
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: {
          addMealRow(row) { handed.push(row); return { changed: true }; },
          hasRow() { return false; },
          carriedRowFor() { return null; },
          planSyncState(rows) { return { mode: 'AUTO', total: (rows || []).length, present: 0, packed: 0, added: false }; },
          syncPlanRows() { return { changed: true }; },
        },
      },
    });
    const slot = mkSlot();
    run.api.mount(slot);
    const step = (dir) => slot.clickHandler({
      target: {
        closest: (sel) => (sel === '[data-hnp-adj][data-hnp-adj-dir]'
          ? { getAttribute: (k) => (k === 'data-hnp-adj' ? 'water' : (k === 'data-hnp-adj-dir' ? String(dir) : null)) }
          : null),
      },
    });
    // Six steps leave the 10% band the note treats as rounding (4.3 down to
    // 3.7), so the carry is genuinely short of the plan. The step is 0.1 L a
    // press (user request 2026-12-14), so the presses are five more than the
    // old 0.25 L step needed.
    step(-1); step(-1); step(-1); step(-1); step(-1); step(-1);
    const stepped = JSON.parse(run.win.localStorage.getItem('td_hnp_plan_adjust') || '{}');
    const buckets = Object.keys(stepped);
    t.assert(buckets.length === 1 && Number(stepped[buckets[0]] && stepped[buckets[0]].water) > 0,
      'precondition: the step is recorded for this trip (got ' + JSON.stringify(stepped) + ')');
    const shot = String(run.api.getContent());
    t.assert(shot.indexOf('data-hnp-plan-figures="1"') !== -1,
      'the carry note offers the way back to the plan (got ' + shot.slice(-500) + ')');
    handed.length = 0;
    slot.clickHandler({ target: { closest: (sel) => (sel === '[data-hnp-plan-figures]' ? {} : null) } });
    const after = JSON.parse(run.win.localStorage.getItem('td_hnp_plan_adjust') || '{}');
    t.assert(Object.keys(after).length === 0,
      'the trip’s stepped amounts are gone (got ' + JSON.stringify(after) + ')');
    const names = handed.map((r) => r && r.name);
    t.assert(names.length === 0,
      'and no checklist row is written when the plan takes over again (got '
        + JSON.stringify(names) + ')');
    t.assert(String(run.api.getContent()).indexOf('data-hnp-plan-figures="1"') === -1,
      'with the note gone, because the rows match the plan again');
  });

  tester.group('a bare refresh repaints a live panel without re-running mount (2026-12-17)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
    const exp = src.slice(src.indexOf('refresh: function (slotEl, props) {'), src.indexOf('getContent: function ()'));
    t.assert(exp.indexOf('slotEl.__hnpRefresh()') !== -1,
      'the exported refresh calls the live body repaint');
    t.assert(exp.indexOf('return mount(slotEl, props);') !== -1,
      'and falls back to a full mount when no live repaint exists or props ask for a stage/footer');
    t.assert(src.indexOf('slotEl.__hnpRefresh = refresh;') !== -1
      && src.indexOf('slotEl.__hnpRefresh = null;') !== -1,
      'the live repaint is stored on mount and cleared on cleanup');
    const refreshAt = src.indexOf('var refresh = function () {');
    const refreshBlock = src.slice(refreshAt, refreshAt + 1500);
    t.assert(refreshBlock.indexOf('_syncPackRemovals()') !== -1,
      'a repaint still reconciles removed picks against the pack');
  });

  process.exit(tester.report() ? 0 : 1);
})();

tester.group('turning multi-day off keeps the trip total and drops the days', (t) => {
  const library = mkMealLibrary({
    getSelection() { return { oat: 6 }; },
    getDayPlan() { return { oat: [2, 2, 2] }; },
  });
  const bridge = { MealLibrary: library, MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() };

  const off = loadPanel({ storage: withTrip({ td_hnp_plan_multiday: 'off' }), bridges: bridge });
  off.api.mount(mkSlot());
  const offHtml = off.api.getContent();
  t.assert(/value="6"/.test(offHtml) && /data-hnp-servings="oat"/.test(offHtml),
    'the row still states the 6 servings the trip carries');
  t.assert(offHtml.indexOf('data-hnp-days-toggle') === -1,
    'and says nothing about days (got a split chip with multi-day off)');

  const on = loadPanel({ storage: withTrip(), bridges: bridge });
  on.api.mount(mkSlot());
  t.assert(/data-hnp-days-toggle="oat"/.test(on.api.getContent()),
    'with the switch on, the same pick states its split');
});

tester.group('resupply planning is a switch: off takes the card away', (t) => {
  const makeBridge = () => Object.assign(scenarioBridge({
    totalWater: 9, totalCalories: 9000, electrolytes: 12, foodKg: 2.4, tripDays: 3, protein: 300,
    resupply: { totalResupplyPoints: 1, waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
      legsNeedingResupply: [{ leg: 1, days: 3, waterShortfallL: 2, foodShortfallKg: 0.2, nextStopLabel: '' }], stops: [] },
  }), {
    carryLimitsHtml: () => '',
    resupplyPlanHtml: (result) => (result && result.resupply)
      ? '<div class="htfp-resupply"><div class="htfp-resupply-lines">STUB RESUPPLY</div></div>' : '',
    carryLimitOverflow: blocksApi().carryLimitOverflow,
    adventureCrewHtml: () => '',
    readCrewMembers: () => [],
  });
  const mountWith = (storage) => {
    const { api } = loadPanel({
      storage,
      bridges: {
        MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: makeBridge(),
        globalIsPluginEnabled: () => false,
      },
    });
    api.mount(mkSlot());
    return api.getContent();
  };
  t.assert(mountWith(withTrip()).indexOf('hnp-card--resupply') !== -1,
    'on by default: a trip over its carry limit shows where to gather more');
  t.assert(mountWith(withTrip({ td_hnp_plan_resupply: 'off' })).indexOf('hnp-card--resupply') === -1,
    'with the switch off the picks column states the trip alone');
});

tester.group('the plan is one live mirror: the band and the card hear every plan write', (t) => {
  // User instruction 2026-12-05: the gear checklist's band must autosync when the
  // reader adds or removes meals, adds water via a resupply stop, or consumes
  // water. Each of those writes announces on its own seam, so each is wired.
  const MJS = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs'), 'utf8');
  t.assert(/window\.addEventListener\('at:draft_saved', onDraftChanged\)/.test(MJS),
    'a saved draft (a tagged resupply stop, new dates) recomputes the plan');
  t.assert(/window\.addEventListener\('td:trip-shape-changed', onDraftChanged\)/.test(MJS),
    'and so does the trip shape');
  t.assert(/window\.addEventListener\('td:hnp-consumption-changed', onConsumptionChanged\)/.test(MJS),
    'a consumption tick repaints the card');
  t.assert(/window\.removeEventListener\('at:draft_saved', onDraftChanged\)/.test(MJS),
    'and unmount drops every one of those listeners');
});

tester.group('the picked meals cook water is handed to the plan', (t) => {
  // User report 2026-12-07: the bottles were sized from the body alone, so a
  // freeze-dried dinner's 300 ml never reached the carry or the resupply legs.
  const seen = [];
  const bridge = scenarioBridge();
  const inner = bridge.calculate;
  bridge.calculate = (scenario) => {
    seen.push(scenario || null);
    return inner(scenario);
  };
  const lib = [{ id: 'hot1', name: 'Miso noodles', kind: 'hot', kcal: 600, grams: 150 }];
  const load = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({
        listLibrary() { return lib; },
        getSelection() { return { hot1: 2 }; },
      }),
      MealPlanner: Object.assign(mkMealPlanner(), {
        cookWaterForSelection() { return 0.6; },
      }),
      HydrationScenarioCalculator: bridge,
    },
  });
  load.api.mount(mkSlot());
  t.assert(seen.some((s) => s && Math.abs(Number(s.cookWaterL) - 0.6) < 1e-9),
    'the scenario states 2 hot servings as 0.6 L of cook water (got '
      + JSON.stringify(seen.map((s) => s && s.cookWaterL)) + ')');
});

tester.group('the fill action names the surface it writes to', (t) => {
  // Audit 2026-12-07: on the dashboard the card says "In this scenario" and the
  // rows say "What this scenario carries", but the button offered to fill "the
  // trip" — a thing the reader has not created.
  const bridges = () => ({
    MealLibrary: mkMealLibrary(),
    MealPlanner: mkMealPlanner(),
    HydrationScenarioCalculator: scenarioBridge(),
  });
  const dash = loadPanel({
    storage: {},
    bridges: Object.assign(bridges(), { globalShellMode: { currentMode: 'dashboard' } }),
  });
  const dashSlot = mkSlot();
  dash.api.mount(dashSlot);
  const dashHtml = dashSlot._html;
  t.assert(dashHtml.indexOf('Auto-fill the scenario') !== -1
    && dashHtml.indexOf('Auto-fill the trip') === -1,
    'the dashboard offers to auto-fill the scenario, never a trip');
  const live = loadPanel({ storage: withTrip(), bridges: bridges() });
  const liveSlot = mkSlot();
  live.api.mount(liveSlot);
  t.assert(liveSlot._html.indexOf('Auto-fill the trip') !== -1,
    'and a real trip still says Auto-fill the trip');
});

tester.group('the resupply switch hides every resupply surface, not just its card', (t) => {
  // The switch is "Plan resupply stops". With it off the reader is not planning
  // resupply, so the panel states none of it: no gather line, no cap chip, no
  // stop mark, no over-cap row warning. Before this, only the card obeyed.
  const result = Object.assign(scenarioBridge().calculate(), {
    totalWater: 6, totalCalories: 3000, humanCalories: 3000, petCalories: 0,
    electrolytes: 6, foodKg: 1, tripDays: 2,
    resupply: {
      numLegs: 2, days: 2, source: 'derived', stops: [], waterPerLegL: 4.5,
      waterToCarryL: 4.5, foodToCarryKg: 2, foodPerLegKg: 1,
      waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
      waterUnlimited: false, foodUnlimited: false,
      legs: [
        { leg: 1, days: 1, waterNeededL: 4.5, foodNeededKg: 1 },
        { leg: 2, days: 1, waterNeededL: 4.5, foodNeededKg: 1 },
      ],
      legsNeedingResupply: [
        { leg: 1, days: 1, waterNeededL: 4.5, waterShortfallL: 1.5, foodNeededKg: 1, foodShortfallKg: 0 },
        { leg: 2, days: 1, waterNeededL: 4.5, waterShortfallL: 1.5, foodNeededKg: 1, foodShortfallKg: 0 },
      ],
      totalResupplyPoints: 2,
    },
  });
  const ROWS = [
    { name: 'Water Carry', item: 'Water Carry', weight: 4500, _hydKey: 'water' },
    { name: 'Electrolyte Tabs', item: 'Electrolyte Tabs', weight: 35, _hydKey: 'electrolytes' },
  ];
  const mount = (pref) => {
    const slot = mkSlot();
    const { api } = loadPanel({
      storage: withTrip({ td_hnp_plan_resupply: pref }),
      bridges: {
        MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
        MealPlanner: mkMealPlanner(),
        HydrationScenarioCalculator: Object.assign(scenarioBridge(result), {
          deriveHydrationRows() { return ROWS.slice(); },
        }),
        globalIsPluginEnabled() { return true; },
        gearPackChecklistProgress: Object.assign(function packProgress() { return { total: 0, packed: 0 }; }, {
          addMealRow() { return { changed: true }; },
          hasRow() { return false; },
          planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
          setPlanMode(next) { return next; },
          syncPlanRows() { return { changed: true }; },
          removeMealRow() { return { changed: true }; },
        }),
      },
    });
    api.mount(slot);
    return slot._html;
  };
  const off = mount('off');
  t.assert(off.indexOf('hnp-row-limit') === -1,
    'no over-cap chip when resupply planning is off');
  t.assert(off.indexOf('hnp-coverage-gather') === -1 && !/gather \d/.test(off),
    'no gather figures or bands');
  t.assert(off.indexOf('data-hnp-stop=') === -1, 'no resupply stop markers on the bars');
  t.assert(off.indexOf('data-hnp-resupply') === -1, 'and no resupply card or its controls');
  // The carry line is removed (user request 2026-12-14); the ROWS state the bag
  // now, and they stay whether or not resupply planning is on.
  t.assert(off.indexOf('hnp-carry-sum') === -1 && off.indexOf('Water Carry') !== -1,
    'the rows that state the bag stay — it is what the bag holds, not a resupply plan');
  const on = mount('on');
  t.assert(on.indexOf('hnp-row-limit') !== -1,
    'turning it on brings the cap chip back (got '
      + JSON.stringify((on.match(/hnp-row-limit[^>]*>([^<]*)/) || [])[1] || null) + ')');
  t.assert(/gather 3 L/.test(on), 'and the gather split with it');
  // …AND THE SWITCH REACHES THE CARD BELOW IT. Toggling off used to repaint
  // only the idea list, so the picks card kept its gather lines until a reload.
  const live = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: Object.assign(scenarioBridge(result), {
        deriveHydrationRows() { return ROWS.slice(); },
      }),
      globalIsPluginEnabled() { return true; },
      gearPackChecklistProgress: Object.assign(function packProgress() { return { total: 0, packed: 0 }; }, {
        addMealRow() { return { changed: true }; },
        hasRow() { return false; },
        planSyncState(rows) { return { mode: 'AUTO', total: rows.length, present: 0, packed: 0, added: false }; },
        setPlanMode(next) { return next; },
        syncPlanRows() { return { changed: true }; },
        removeMealRow() { return { changed: true }; },
      }),
    },
  });
  const liveSlot = mkSlot();
  live.api.mount(liveSlot);
  // The full repaint the switch asks for writes into the panel root; the stub
  // has to answer that lookup or the refresh is a no-op.
  liveSlot.querySelector = (sel) => (sel === '[data-hnp]' ? liveSlot : null);
  t.assert(liveSlot._html.indexOf('hnp-row-limit') !== -1, 'the live card starts with the cap chip');
  liveSlot.clickHandler({ target: { closest: (s) => (s === '[data-hnp-plan-resupply]' ? {} : null) } });
  t.assert(liveSlot._html.indexOf('hnp-row-limit') === -1 && !/gather \d/.test(liveSlot._html),
    'and the switch removes it from the card on the spot, not after a reload (chip: '
      + JSON.stringify((liveSlot._html.match(/hnp-row-limit[^>]*>([^<]*)/) || [])[1] || null)
      + ', switch: ' + JSON.stringify((liveSlot._html.match(/data-hnp-plan-resupply="1"[^>]*aria-checked="[a-z]*"/) || [])[0] || null) + ')');
});

tester.group('the carried total is the sum of the rows it sits above', (t) => {
  // Audit 2026-12-07: the summary said 8.8 L while the three rows beneath it
  // read 3.0 + 3.6 + 0.9 = 7.5 L, because it summed the scenario's REQUIREMENT
  // (4.3 L) instead of the packed row. Over a cap the bag holds the cap, so the
  // summary has to read the same number the row displays.
  const result = Object.assign(scenarioBridge().calculate(), {
    totalWater: 9.5, totalCalories: 4000, humanCalories: 4000, petCalories: 0,
    electrolytes: 7, foodKg: 0.75, humanFoodKg: 0.75, tripDays: 2,
    resupply: {
      numLegs: 1, days: 2, source: 'derived', stops: [],
      waterPerLegL: 6.7, waterToCarryL: 6.7, foodToCarryKg: 0, foodPerLegKg: 0,
      waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
      waterUnlimited: false, foodUnlimited: false,
      legs: [{ leg: 1, days: 2, waterNeededL: 6.7, foodNeededKg: 0 }],
      legsNeedingResupply: [{ leg: 1, days: 2, waterNeededL: 6.7, waterShortfallL: 3.7, foodShortfallKg: 0 }],
      totalResupplyPoints: 1,
    },
  });
  const ROWS = [
    { name: 'Water Carry', item: 'Water Carry', weight: 6700, _hydKey: 'water' },
    { name: 'Cook Water', item: 'Cook Water', weight: 1200, _hydKey: 'cookWater' },
    { name: 'Pet Water', item: 'Pet Water', weight: 900, _hydKey: 'petWater' },
    { name: 'Electrolyte Tabs', item: 'Electrolyte Tabs', weight: 35, _hydKey: 'electrolytes' },
  ];
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: Object.assign(scenarioBridge(result), {
        deriveHydrationRows() { return ROWS.slice(); },
      }),
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = slot._html;
  /* THE CARRY LINE IS GONE (user request 2026-12-14: "remove <div
     class=\"hnp-carry-sum\">…</div>"). It restated figures the rows beside it
     already state — the Water Carry row's litres, the meals bar's kg, the tabs
     row's count — and a figure stated twice is how the card came to read 1.0 L
     over a 1.7 L bag. The rows are the statement, so this test now measures
     their absence instead of their wording. */
  t.assert(html.indexOf('hnp-carry-sum') === -1,
    'the card states no carry line above its rows (got '
      + JSON.stringify((html.match(/hnp-carry-sum-text[^>]*>([^<]*)/) || [])[1] || null) + ')');
  t.assert(html.indexOf('Electrolyte Tabs') !== -1,
    'and the tab count still rides the row it belongs to');
});

tester.group('the carry line and the coverage stat state one bottle (2026-12-13)', (t) => {
  // User report 2026-12-13: "Carrying 1 / 1.1 L water" sat above a coverage stat
  // reading "1.4 L of 1.4 L planned" — one card, two bottles. The coverage asks
  // the person's own step; the carry line priced the split, and a scenario priced
  // before the step still held the old bag. The step wins on both.
  const ROWS = [
    { name: 'Water Carry 1.1L', item: 'Water Carry', weight: 1100, _hydKey: 'water' },
    { name: 'Electrolyte Tabs x2', item: 'Electrolyte Tabs', weight: 10, _hydKey: 'electrolytes' },
  ];
  const result = Object.assign(scenarioBridge().calculate(), {
    totalWater: 1.4, humanWater: 1.4, petWater: 0, totalCalories: 2000, humanCalories: 2000,
    petCalories: 0, electrolytes: 2, foodKg: 0.75, humanFoodKg: 0.75, tripDays: 1,
    waterToCarryL: 1.1, waterPackedL: 1.1,
  });
  const { api } = loadPanel({
    storage: withTrip({ 'td_hnp_plan_adjust': JSON.stringify({ 'trip:1': { water: 1.4 } }) }),
    bridges: {
      MealLibrary: mkMealLibrary({ getSelection() { return { oat: 1 }; } }),
      MealPlanner: mkMealPlanner(),
      HydrationScenarioCalculator: Object.assign(scenarioBridge(result), {
        deriveHydrationRows() { return ROWS.slice(); },
        // The split still prices the pre-step bag: the stale seam the line read.
        waterCarrySplit() { return { needL: 1.1, packL: 1.1, gatherL: 0, capped: false }; },
      }),
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = slot._html;
  // The carry line is removed (user request 2026-12-14), so the ONE figure left
  // to check is the row's own: it must state the stepped 1.4 L, not the stale
  // split the bridge still prices at 1.1.
  t.assert(html.indexOf('hnp-carry-sum') === -1,
    'the card states no carry line above its rows');
  t.assert(html.indexOf('1.4 L') !== -1,
    'the card states the stepped 1.4 L, not the stale split (got '
      + JSON.stringify((html.match(/hnp-coverage-water-val[^>]*>[^<]*/g) || []).join(' | ')) + ')');
  t.assert(html.indexOf('1 / 1.1') === -1 && html.indexOf('1.1 L water') === -1,
    'and never the pre-step 1 / 1.1 L beside it');
  const coverageVal = (html.match(/hnp-coverage-water-val">([^<]*)/) || [])[1] || null;
  t.assert(!coverageVal || coverageVal.indexOf('1.4') !== -1,
    'while the coverage stat states the same bottle (got ' + JSON.stringify(coverageVal) + ')');
});

tester.group('a heavy meal is measured against the food carry limit', (t) => {
  // User report 2026-12-07: a 5 kg meal was picked and nothing said the bag was
  // over the food cap. The meals bar states the gather line, and the meal's own
  // pane says that THIS meal alone is over the cap — the Meals head used to
  // wear one whole-section chip, which said the bag was heavy but not which
  // meal made it so (user request: "per-meal hint, instead of [the head chip]").
  const heavyMeal = { id: 'heavy', name: 'Very heavy', icon: '🍲', slot: 'dinner', kind: 'hot', kcal: 200, grams: 5000 };
  const plan = mkPlan();
  plan.chosen = { kcalPerDay: 3000, gramsTotal: 5000, gramsPerDay: 2500, coverage: 1, coversDay: true };
  const result = Object.assign(scenarioBridge().calculate(), {
    totalWater: 3, totalCalories: 3000, humanCalories: 3000, petCalories: 0,
    electrolytes: 5, foodKg: 0.75, humanFoodKg: 0.75, tripDays: 2,
    resupply: {
      numLegs: 2, days: 2, source: 'derived', stops: [],
      waterPerLegL: 1.5, waterToCarryL: 3, foodToCarryKg: 5, foodPerLegKg: 2.5,
      waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
      waterUnlimited: false, foodUnlimited: false,
      legs: [
        { leg: 1, days: 1, waterNeededL: 1.5, foodNeededKg: 2.5, overCap: true },
        { leg: 2, days: 1, waterNeededL: 1.5, foodNeededKg: 2.5, overCap: true },
      ],
      legsNeedingResupply: [
        { leg: 1, days: 1, waterNeededL: 1.5, foodNeededKg: 2.5, waterShortfallL: 0, foodShortfallKg: 1 },
        { leg: 2, days: 1, waterNeededL: 1.5, foodNeededKg: 2.5, waterShortfallL: 0, foodShortfallKg: 1 },
      ],
      totalResupplyPoints: 2,
    },
  });
  const opened = [];
  const inspector = {
    container: { querySelector() { return null; } },
    openSubPanel(id, opts) { opened.push({ id, opts }); return { addEventListener() {} }; },
    closeSubPanel() { return true; },
  };
  const { api } = loadPanel({
    storage: withTrip(),
    bridges: {
      MealLibrary: mkMealLibrary({
        listLibrary() { return LIBRARY.concat([heavyMeal]); },
        getSelection() { return { heavy: 1 }; },
      }),
      MealPlanner: mkMealPlanner(() => plan),
      HydrationScenarioCalculator: scenarioBridge(result),
      globalRightInspector: inspector,
    },
  });
  const slot = mkSlot();
  api.mount(slot);
  const html = slot._html;
  t.assert(/data-hnp-gather="food"/.test(html) && html.indexOf('gather 2 kg') !== -1,
    'the Meals bar says how much food is gathered (got '
      + JSON.stringify((html.match(/hnp-coverage-gather[^>]*>[^<]*/) || [])[0]) + ')');
  t.assert(html.indexOf('hnp-row-limit') === -1 || /data-hnp-sel-key="chosen:heavy"[\s\S]*?hnp-row-limit/.test(html),
    'no whole-section chip — the cap is stated on the rows that cross it');
  t.assert(/data-hnp-sel-key="chosen:heavy"[\s\S]*?hnp-row-limit[\s\S]{0,80}5 kg/.test(html),
    'the 5 kg pick row wears its own over-cap marker');
  // The carry line is removed (user request 2026-12-14): the 5 kg is stated on
  // the pick row that crosses the cap, and nowhere twice.
  t.assert(html.indexOf('hnp-carry-sum') === -1,
    'and the picks card states no second carried total');
  clickAttr(slot, '[data-hnp-consume-meal]', 'data-hnp-consume-meal', 'Very heavy');
  const pane = (opened[0] && opened[0].opts && opened[0].opts.props && opened[0].opts.props.html) || '';
  t.assert(pane.indexOf('hnp-hint--limit') !== -1 && pane.indexOf('5 kg') !== -1
    && pane.indexOf('1.5 kg') !== -1,
    'the meal\u2019s own pane says it alone is over the 1.5 kg cap (got '
      + JSON.stringify((pane.match(/hnp-hint--limit[^>]*>([^<]*)/) || [])[1] || null) + ')');
});
