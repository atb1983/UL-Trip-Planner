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
    getShopping() { return {}; },
    normalizeItemKey(s) { return String(s).toLowerCase(); },
    setSelectionCount() {}, setShoppingItem() {}, setPantryItem() {}, clearTrip() {},
  }, overrides || {});
}

function mkPlan() {
  return {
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
  if (bridges.GearPackCore) win.GearPackCore = bridges.GearPackCore;
  if (bridges.globalIsPluginEnabled) win.globalIsPluginEnabled = bridges.globalIsPluginEnabled;

  // `Promise` is required since the panel loads its own engine copy: without it
  // the loader's own try/catch would report a failure that is the harness's.
  const sb = { window: win, console: console, JSON: JSON, Object: Object, Array: Array,
    Math: Math, Number: Number, String: String, Date: Date, isFinite: isFinite, parseInt: parseInt,
    Promise: Promise, setTimeout: setTimeout };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(MJS_SRC, sb, { filename: 'HydrationAndNutritionTrackerPanel.mjs' });

  (opts.later || []).forEach((fn) => fn(win));
  return { win, api: win.HydrationAndNutritionTrackerPanel };
}

function scenarioBridge(result) {
  return {
    readTripDraftScenario() { return {}; },
    calculate() { return result || { totalWater: 2.1, totalCalories: 2350, electrolytes: 4, foodKg: 0.59, tripDays: 1, protein: 90 }; },
  };
}

function withTrip(storage) {
  const s = Object.assign({}, storage || {});
  s[DRAFT_KEY] = JSON.stringify({ startDate: '2026-08-01T06:00', originName: 'Boulder', durationDays: 3, activity: 'hike' });
  return s;
}

function emptyStates(html) {
  return (html.match(/class="hnp-empty"/g) || []).length;
}

function needsCells(html) {
  return (html.match(/class="hnp-need-val">([^<]*)</g) || []).map((s) => s.replace(/.*">/, '').replace('<', ''));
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
  t.assert(html.indexOf('class="hnp-card-label"><span>Meal plan<') !== -1,
    'a later-arriving planner still renders the Meal plan card');
  t.assert(html.indexOf('meal planner has not loaded') === -1,
    'and the panel does NOT claim the engine never loaded');
  t.assert(html.indexOf('No trip plan yet') === -1,
    'and does not claim there is no trip when the draft has one');
  t.assert(html.indexOf('hnp-slot-name">Breakfast') !== -1 && html.indexOf('hnp-slot-name">Dinner') !== -1,
    'the three slots render');
  t.assert(html.indexOf('data-hnp-add="oat"') !== -1, 'an idea carries its add-to-trip action');
  t.assert(html.indexOf('class="hnp-card-label"><span>Shopping list<') !== -1,
    'and the shopping list card is there');
  t.assert(html.indexOf('A guide built on this trip') !== -1,
    'the sub-line states the day the plan is built on');

  // A module captured at include time would have frozen null on the FIRST call,
  // so the same panel instance must answer the same way after a second render.
  t.assert(api.getContent().indexOf('Meal plan<') !== -1, 'a second render still resolves the bridges');
});

// ── 2. No trip: one statement, no invented targets, no second empty box ─────
tester.group('no trip: the header explains it, the targets are dashes, nothing contradicts', (t) => {
  const { api } = loadPanel({
    storage: {},   // no draft at all
    bridges: { MealLibrary: mkMealLibrary(), MealPlanner: mkMealPlanner(), HydrationScenarioCalculator: scenarioBridge() },
  });
  const html = api.getContent();

  t.assert(html.indexOf('No trip plan yet') !== -1, 'the header line asks for a destination and dates');
  t.assert(html.indexOf('meal planner has not loaded') === -1,
    'the engine line is NOT printed (the engine is loaded — it was the reported lie)');
  t.assert(html.indexOf('planFailed') === -1);
  const cells = needsCells(html);
  t.assert(cells.length === 4 && cells.every((c) => c === '—'),
    'all four targets are dashes, not the DEFAULTS scenario (got ' + JSON.stringify(cells) + ')');
  t.assert(html.indexOf('2,350') === -1 && html.indexOf('2.1 L') === -1,
    'and none of the default scenario numbers leak into the panel');
  t.assert(emptyStates(html) === 0, 'no empty box repeats what the header already said');
  t.assert(html.indexOf('Shopping list<') === -1,
    'no shopping list for a trip that does not exist');
  t.assert(html.indexOf('Meal plan<') === -1, 'no meal plan card either');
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
  t.assert(needsCells(html)[0] === '2.1 L', 'the trip’s targets still render (got ' + JSON.stringify(needsCells(html)) + ')');
  t.assert(html.indexOf('hnp-sub') === -1, 'no sub-line guessing at a basis');
  t.assert(html.indexOf('Shopping list<') === -1, 'and no second empty box under the first');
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
  const cells = needsCells(body);
  t.assert(cells[0] === '2.1 L' && cells[1] === '2,350' && cells[2] === '4' && cells[3] === '0.59 kg',
    'the four targets carry this trip’s numbers (got ' + JSON.stringify(cells) + ')');
  t.assert(body.indexOf('On this trip') !== -1, 'the picked-meals card renders');
  t.assert(body.indexOf('data-hnp-pack="oat"') !== -1, 'a pick can be added to the pack');
  t.assert(body.indexOf('role="status"') === -1, 'no state box while the plan and the list are present');
  // A slot with no ideas is the plan's own line, not a panel state box.
  t.assert(body.indexOf('Nothing in your library for this slot yet.') !== -1,
    'the empty slot says so inside the plan');

  // mount() adds the full-sheet CTA and the region contract (getContent skips
  // it because it has no slot).
  const slot = {
    _html: '',
    addEventListener() {},
    removeEventListener() {},
    set innerHTML(v) { this._html = String(v); },
    get innerHTML() { return this._html; },
    querySelector() { return null; },
    contains() { return false; },
  };
  const mounted = api.mount(slot);
  t.assert(mounted === true, 'mount reports success');
  t.assert(slot._html.indexOf('data-hnp="1"') !== -1, 'the region wrapper is rendered');
  t.assert(slot._html.indexOf('role="region"') !== -1 && slot._html.indexOf('aria-label="Hydration &amp; Nutrition"') !== -1,
    'the region carries its accessible name');
  t.assert(slot._html.indexOf('id="hnp-open-full"') !== -1, 'the Open full planner CTA is in the slot render');
  t.assert(typeof slot.__hnpCleanup === 'function', 'and the panel leaves a cleanup seam');
  t.assert(win.HydrationAndNutritionTrackerPanel === api, 'mount and getContent come from the same published panel');
});

// ── 6. The stylesheet keeps the panel's own rhythm (the reported crowding) ──
tester.group('the stylesheet separates the panel’s blocks', (t) => {
  const css = fs.readFileSync(path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css'), 'utf8');
  const rule = (sel) => {
    const m = new RegExp('\\.' + sel + '\\{([^}]*)\\}').exec(css);
    return m ? m[1] : '';
  };
  t.assert(/gap:14px/.test(rule('hnp')), 'the panel flows its blocks with a 14px gap');
  t.assert(/gap:10px/.test(rule('hnp-needs')), 'the target cells are 10px apart');
  t.assert(/padding:12px 13px/.test(rule('hnp-card')), 'cards carry their own padding');
  t.assert(/margin-top:12px/.test(rule('hnp-foot')), 'the footer block is separated from the last card');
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
  // Every rule stays scoped to the panel — the cascade rule (AGENTS.md §5.1).
  const unscoped = css.split('\n').filter((line) => line.trim() && !line.trim().startsWith('/*')
    && !line.trim().startsWith('*') && !line.trim().startsWith('@') && !line.includes('.hnp') && line.includes('{'));
  t.assert(unscoped.length === 0, 'no rule in this sheet is unscoped (got ' + unscoped.length + ')');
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
    t.assert(after.indexOf('Shopping list<') === -1, 'no shopping list under a plan that does not exist');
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

  process.exit(tester.report() ? 0 : 1);
})();
