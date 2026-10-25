/**
 * HydrationTrackerFullWidget.tests.js
 *
 * Covers the pure scenario calculator exposed by the full planner. The UI
 * delegates to this same function, so formula regressions are caught without
 * requiring a browser DOM.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// The widget imports the shared scenario math from the services module; the
// sandbox injects raw source, so inline the service (minus its export line and
// its OWN imports) in place of the import — same pattern as the GearPack test
// harnesses. HydrationScenario pulls the effort grade from the shared service
// (src/services/EffortGrade.mjs), which has no module loader here either, so
// that module is inlined AHEAD of it: the grade is what water/calorie bands
// are scaled by, and a missing binding would silently fall back to mod.
const effortGradeSource = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'EffortGrade.mjs'), 'utf8')
  .replace(/^\s*export\s+/gm, '');
const scenarioSource = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+\{[^}]+\};?\s*$/m, '');
// The widget's gear writes go through GearPackCore's canonical seam
// (_writeChecklist): inline the real module source (minus its export line) in
// place of the import, the same way the scenario service is inlined below.
const gearCoreSource = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8')
  .replace(/^\s*export\s+\{[^}]+\};?\s*$/m, '');
// The meal-plan progress summary: inlined in place of its import (its own
// import of the scenario service is dropped — that service is already in the
// sandbox scope by then). Without the seams it reads (`MealLibrary`,
// `MealPlanner`) it answers null, which is exactly the fallback the card takes.
const mealPlanBriefSource = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'MealPlanBrief.mjs'), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');
// The meal planner's doorway, shared with the compact card (the canonical
// opener and the line's markup live there, so a surface cannot drift).
const mealPlanDoorwaySource = fs.readFileSync(path.join(__dirname, 'MealPlanDoorway.mjs'), 'utf8');
/**
 * A module's source as a classic IIFE body: its own imports are dropped (the
 * harness has no module loader) and every `export` keyword goes, so the
 * functions land in the wrapper's scope and can be handed back explicitly.
 */
const inlineModule = (rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+\{[^}]+\}\s*(?:from\s+'[^']+')?;?[ \t]*$/gm, '')
  .replace(/^\s*export\s+default\s+\{[\s\S]*?\n\};?[ \t]*$/m, '')
  .replace(/^\s*export\s+/gm, '');
// The dashboard mode states the meal store's own facts, so the harness inlines
// the REAL catalog, store, planner text and shopping derivation rather than
// stubbing them: a stub would let the widget keep a fact the store disagrees
// with. The store's storage access is lazy and guarded, which is why a
// null-storage window is a valid host here.
const mealCatalogSource = inlineModule('../../services/MealCatalog.mjs');
const mealPlannerSource = inlineModule('../../services/MealPlanner.mjs');
const mealLibrarySource = inlineModule('../../stores/mealLibraryStore.mjs');
const mealShoppingSource = inlineModule('../../services/MealShoppingList.mjs');
// The scenario-consequence blocks (the resupply plan and the Adventure Crew
// editor) — the same source the panel renders through the bridge, so a test
// that mounts the trip body exercises the shared renderer, not a copy.
const scenarioBlocksSource = inlineModule('HydrationScenarioBlocks.mjs');
const widgetSource = fs.readFileSync(path.join(__dirname, 'HydrationTrackerFullWidget.mjs'), 'utf8');
// The scenario inline publishes ONLY the names the widget's own import
// statement declares. A whole-module inline makes EVERY export a global, which
// hid a real browser failure: `_scenarioControls` used DEFAULT_WATER_CARRY_L /
// DEFAULT_FOOD_CARRY_KG, which the import list omitted, so every dashboard
// mount of the full planner died with ReferenceError before rendering a byte
// (the ⛶ expand button then opened an empty inspector). A real ES module binds
// exactly what is imported — so the sandbox must too, or this class of bug is
// invisible here and only shows up after a build.
const scenarioImported = ((widgetSource.match(
  /import\s+\{([^}]*)\}\s+from\s+'\/js\/services\/HydrationScenario\.mjs'/
) || [, ''])[1]).split(',').map((n) => n.trim()).filter(Boolean);
const scenarioInline =
  '(function () {\n' + scenarioSource + '\nreturn {' +
  scenarioImported.map((n) => n + ': ' + n).join(', ') + '};\n})()';
const scenarioBindings = scenarioImported
  .map((n) => 'var ' + n + ' = __scenarioExports.' + n + ';').join('\n');
const source = widgetSource
  .replace(/import\s+\{[^}]*\}\s+from\s+'[^']+'\s*;?\s*/m,
    effortGradeSource + '\nvar __scenarioExports = ' + scenarioInline + ';\n' + scenarioBindings + '\n')
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/widgets\/GearPackCore\.mjs'\s*;?\s*/m, gearCoreSource + '\n')
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/services\/MealPlanBrief\.mjs'\s*;?\s*/m, 'var __mealPlanBrief = (function () {\n'
    + mealPlanBriefSource + '\nreturn { mealPlanBrief: mealPlanBrief, mealPlanSummaryText: mealPlanSummaryText };\n})();\nvar mealPlanBrief = __mealPlanBrief.mealPlanBrief;\nvar mealPlanSummaryText = __mealPlanBrief.mealPlanSummaryText;\n')
  // The shared doorway (line markup + canonical opener) — no imports of its own.
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/widgets\/MealPlanDoorway\.mjs'\s*;?\s*/m, '\n'
    + mealPlanDoorwaySource.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '') + '\n')
  // The meal store as a namespace (the widget reads counts, picks, the trip
  // bucket rule and the user's own meals — all of them the store's answers).
  .replace(/import\s+\*\s+as\s+MealLibrary\s+from\s+'[^']+';?\s*/m, 'var MealLibrary = (function () {\n'
    + mealCatalogSource + '\n' + mealLibrarySource + '\nreturn { listLibrary: listLibrary, listUserMeals: listUserMeals,\n'
    + '  favorites: favorites, surfaceTripKey: surfaceTripKey, getSelection: getSelection,\n'
    + '  getPantry: getPantry, normalizeItemKey: normalizeItemKey };\n})();\n')
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/services\/MealPlanner\.mjs'\s*;?\s*/m,
    'var mealText = (function () {\n' + mealCatalogSource + '\n' + mealPlannerSource + '\nreturn mealText;\n})();\n')
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/services\/MealShoppingList\.mjs'\s*;?\s*/m,
    'var __mealShopping = (function () {\n' + mealShoppingSource
    + '\nreturn { deriveShoppingItems: deriveShoppingItems, countToBuy: countToBuy, aisleOf: aisleOf, AISLE_ICON: AISLE_ICON };\n})();\n'
    + 'var deriveShoppingItems = __mealShopping.deriveShoppingItems;\nvar countToBuy = __mealShopping.countToBuy;\n'
    + 'var aisleOf = __mealShopping.aisleOf;\nvar AISLE_ICON = __mealShopping.AISLE_ICON;\n')
  // The consequence blocks, inlined the same way (no imports of their own).
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/widgets\/HydrationScenarioBlocks\.mjs'\s*;?\s*/m,
    'var __scenarioBlocks = (function () {\n' + scenarioBlocksSource + '\nreturn { resupplyPlanHtml: resupplyPlanHtml, carryLimitsHtml: carryLimitsHtml, adventureCrewHtml: adventureCrewHtml, crewSelectionFrom: crewSelectionFrom };\n})();\n'
    + 'var resupplyPlanHtml = __scenarioBlocks.resupplyPlanHtml;\nvar carryLimitsHtml = __scenarioBlocks.carryLimitsHtml;\nvar adventureCrewHtml = __scenarioBlocks.adventureCrewHtml;\nvar crewSelectionFrom = __scenarioBlocks.crewSelectionFrom;\n')
  // The HNP Consumption Store — an in-memory stand-in with the REAL contract
  // (tests cover the store separately). `getConsumption` is the per-DAY read
  // the widget's rows depend on; a harness without it would make every row
  // throw, which is how the widget's own `getConsumptionState(dateISO)` misuse
  // stayed invisible. `window.__consumeState` is the document a test seeds.
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/stores\/hnpConsumptionStore\.mjs'\s*;?\s*/m,
    'var getConsumption = function (dateISO) {\n'
    + '  var doc = window.__consumeState || {};\n'
    + '  var day = doc[String(dateISO)];\n'
    + '  return (day && typeof day === \'object\') ? day : {};\n'
    + '};\n'
    + 'var getConsumptionState = function () { return window.__consumeState || {}; };\n'
    + 'var getConsumptionCount = function (dateISO) {\n'
    + '  var day = getConsumption(dateISO);\n'
    + '  var consumed = 0;\n'
    + '  var total = 0;\n'
    + '  for (var k in day) { if (Object.prototype.hasOwnProperty.call(day, k)) { total++; if (day[k] === true) consumed++; } }\n'
    + '  return { consumed: consumed, total: total };\n'
    + '};\n'
    + 'var toggleConsumption = function (dateISO, name) {\n'
    + '  window.__consumeState = window.__consumeState || {};\n'
    + '  window.__consumeState[String(dateISO)] = window.__consumeState[String(dateISO)] || {};\n'
    + '  var day = window.__consumeState[String(dateISO)];\n'
    + '  day[name] = day[name] !== true;\n'
    + '  return day[name];\n'
    + '};\n'
    + 'var _consumeSubscribe = function () { return function () {}; };\n')
  .replace(/^\s*export\s+\{[^}]+\};?\s*$/m, '');
const window = {
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  WidgetRegistry: { register: () => {} },
  globalIsPluginEnabled: () => false,
  NUTRITION_CONFIG: {
    intensity: { rates: {
      low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
      standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
      aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
    } },
    environment: { tiers: [
      { tempC: 35, envMult: 1.5, exclusive: false },
      { tempC: 28, envMult: 1.3, exclusive: false },
      { tempC: 25, envMult: 1.1, exclusive: true }
    ] },
    electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
    // The at-rest baselines as the fixture ships them, INCLUDING the two
    // optional refinement blocks. Every pre-existing assertion in this file
    // states no stature and no life stage, so they must all still see the
    // flat-rate numbers — that is what makes them a fallback test.
    human: {
      restWater: 0.6,
      restCal: 1,
      restModel: {
        mifflin: { weightCoef: 10, heightCoef: 6.25, ageCoef: 5, sexOffset: { male: 5, female: -161 }, hoursPerDay: 24 },
        adultMinAge: 18,
        minRestCalPerKgHr: 0.5,
        maxRestCalPerKgHr: 1.6
      }
    },
    dog: { restWater: 0.9, restCal: 1.6, stageFactors: { puppy: 1.5, adult: 1.0, senior: 0.85 } },
    consumables: { kcalPerKg: 4000 }
  }
};
const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

const calculate = window.HydrationScenarioCalculator.calculate;
// The bridge is what classic surfaces read the scenario through, and the meal
// planner's simulator plans the USER's body through it: a bridge without this
// reader silently plans a default stranger.
if (typeof window.HydrationScenarioCalculator.readProfileBody !== 'function') {
  throw new Error('HydrationScenarioCalculator must publish readProfileBody');
}
// Part B: ONE dashboard scenario — its stored patch, its builder and its change
// signal — published on the same bridge, because the Hydration & Nutrition panel
// is a classic include and cannot import the service. Each member must be the
// IMPORTED function: a name the module never imported resolves to nothing in a
// real browser, and the panel's own `catch` would swallow the failure.
['dashboardScenario', 'readDashboardScenario', 'writeDashboardScenario', 'subscribeDashboardScenario']
  .forEach((name) => {
    if (typeof window.HydrationScenarioCalculator[name] !== 'function') {
      throw new Error('HydrationScenarioCalculator must publish ' + name);
    }
  });
(function bridgeBuildsTheSharedScenario() {
  const built = window.HydrationScenarioCalculator.dashboardScenario({});
  if (!built || typeof built !== 'object' || !built.resupplyDays) {
    throw new Error('dashboardScenario must answer a scenario with a length');
  }
})();
// Part C: the panel draws the resupply plan and the crew editor through this
// bridge, so each renderer must be the IMPORTED function — a name the module
// never imported resolves to nothing in a real browser, and the panel's own
// `catch` swallows the failure (the A-1 lesson).
['resupplyPlanHtml', 'adventureCrewHtml', 'crewSelectionFrom', 'readCrewMembers']
  .forEach((name) => {
    if (typeof window.HydrationScenarioCalculator[name] !== 'function') {
      throw new Error('HydrationScenarioCalculator must publish ' + name);
    }
  });
(function theBlocksComeFromOneFile() {
  const source = fs.readFileSync(path.join(__dirname, 'HydrationTrackerFullWidget.mjs'), 'utf8');
  if (/function _resupplyHtml\s*\(/.test(source)) {
    throw new Error('the resupply markup has one home (HydrationScenarioBlocks); the widget must not keep a copy');
  }
  if (!/from '\/js\/widgets\/HydrationScenarioBlocks\.mjs'/.test(source)) {
    throw new Error('the widget must IMPORT the blocks module');
  }
})();
let passed = 0;
let failed = 0;
function assert(condition, message) {
  if (condition) passed++;
  else { failed++; console.error('FAIL: ' + message); }
}

// A symbol the service EXPORTS is not a symbol the module HAS: it only gets
// what its import statement names, so a use without an import is a
// ReferenceError at mount time and nowhere else. Asserted up front, and named,
// so the failure says which constant is missing instead of surfacing as a raw
// stack from whichever mount runs first.
(function everyScenarioSymbolIsImported() {
  const serviceExports = fs.readFileSync(
    path.join(__dirname, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8')
    .match(/export\s+\{([^}]*)\}/)[1]
    .split(',').map((n) => n.trim()).filter(Boolean);
  // Comments are PROSE about these symbols ("`rows` is the caller's own
  // deriveHydrationRows(result, t) output"), and prose is not a use — so they
  // come out before the scan. Block comments and whole-line `//` comments only:
  // a trailing-comment strip would have to guess at regex literals
  // (`/^https?:\/\//i`), and a false positive here is a wrong failure.
  const codeOnly = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, '');
  const body = codeOnly(widgetSource.replace(/import\s+\{[^}]*\}\s+from\s+'[^']+'\s*;?\s*/g, ''));
  const unimported = serviceExports.filter((n) =>
    scenarioImported.indexOf(n) === -1 && new RegExp('\\b' + n + '\\b').test(body));
  assert(unimported.length === 0,
    'HydrationTrackerFullWidget.mjs: every HydrationScenario symbol it uses is in its import list' +
    (unimported.length ? ' (used but not imported: ' + unimported.join(', ') + ')' : ''));
})();

(function defaultScenarioIsRealistic() {
  const result = calculate({ duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  assert(result.scenario.duration === 4, 'default scenario uses a four-hour outing');
  assert(result.totalWater === 1, 'four-hour moderate hike calculates 1.0L for a 68kg person after the active/rest split');
  assert(result.totalCalories === 1100, 'four-hour moderate hike calculates rounded human calories after the active/rest split');
  assert(result.waterRate < 1, 'normal scenario stays below the high-demand warning threshold');
})();

(function durationIsBounded() {
  const short = calculate({ duration: -3, userWeight: 68 });
  const long = calculate({ duration: 99, userWeight: 68 });
  assert(short.scenario.duration === 1, 'duration clamps to a one-hour minimum');
  assert(long.scenario.duration === 12, 'duration clamps to a twelve-hour maximum');
  assert(long.scenario.duration !== 24, 'planner never presents a 24-hour hiking default');
})();

(function scenarioControlsChangeResults() {
  const easy = calculate({ duration: 4, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 68 });
  const demanding = calculate({ duration: 4, activity: 'run', intensity: 'hard', temperature: 'hot', userWeight: 68 });
  assert(demanding.totalWater > easy.totalWater, 'hard hot running requires more fluid than an easy cool walk');
  assert(demanding.totalCalories > easy.totalCalories, 'hard running requires more energy than an easy walk');
  assert(demanding.electrolytes >= easy.electrolytes, 'hot scenario does not reduce electrolyte guidance');
})();

(function participantsUseSeparateHumanAndPetRates() {
  const solo = calculate({ duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68 });
  const group = calculate({
    duration: 4, activity: 'hike', intensity: 'moderate', temperature: 'mild', userWeight: 68,
    participants: [
      { id: 'alex', name: 'Alex', type: 'person', weight: 70, selected: true, icon: '🧍' },
      { id: 'milo', name: 'Milo', type: 'pet', weight: 25, selected: true, icon: '🐕' }
    ]
  });
  assert(group.people.length === 2, 'selected person is included in human participants');
  assert(group.pets.length === 1, 'selected pet is included in pet participants');
  assert(group.humanWater > solo.humanWater, 'additional person increases human water requirement');
  assert(group.petWater > 0 && group.petCalories > 0, 'pet receives separate water and calorie requirements');
  assert(group.totalWater > group.humanWater, 'total fluid includes pet water separately');
  assert(group.totalCalories > group.humanCalories, 'total calories include pet food separately');
})();

(function unselectedParticipantsAreIgnored() {
  const result = calculate({
    duration: 4, userWeight: 68,
    participants: [{ id: 'milo', name: 'Milo', type: 'pet', weight: 25, selected: false }]
  });
  assert(result.pets.length === 0, 'unselected pet is excluded');
  assert(result.totalWater === result.humanWater, 'excluded pet does not change total water');
})();

// The crew editor and the scenario pickers are NOT this widget's any more:
// both live in the Hydration & Nutrition panel (the panel suite pins the five
// pills and their option cards), and the widget's dashboard body is the meal
// plan. The regression that matters here is the widget keeping a private copy:
// two editors over one selection is how a party and its estimate diverge.
(function theWidgetKeepsNoPrivateScenarioEditor() {
  ['_scenarioControls', '_membersControls', '_closePickers', '_refreshPickerPills',
    '_readScenarioState', '_writeScenarioState', '_readScenarioCollapse',
    '_profileStatureFields', '_refreshCrewSection'].forEach(function (name) {
    assert(source.indexOf(name) === -1, 'the widget carries no private ' + name);
  });
  // Asserted against the WIDGET's source: `source` has the whole scenario
  // service inlined (which legitimately names both keys).
  assert(widgetSource.indexOf("'htfp_scenario_state'") === -1 &&
    widgetSource.indexOf("'htfp_scenario_collapsed'") === -1,
    'and owns neither of the scenario keys (the service owns the state, one migrated key)');
  assert(source.indexOf('padding:12px 14px 16px') !== -1,
    'the root still carries real padding');
})();

// ── The mode switch is ONE explicit branch (E-4) ────────────────────────────
// The Active Trip states the trip's own estimate; the dashboard states the meal
// plan. The scenario card, its pickers and the Adventure Crew editor live in the
// Hydration & Nutrition panel now, so this widget renders neither — the
// regression here is a dashboard mount that quietly brings the simulator back
// (two scenario surfaces again, which is what Part E removed).
(function theModeBranchPicksTheSurface() {
  assert(source.indexOf('return _inActiveTrip() ? _mountTripBody(slotEl, props) : _mountDashboardBody(slotEl, props);') !== -1,
    'one explicit mode branch picks the body');
  assert(source.indexOf('_scenarioControls') === -1 && source.indexOf('_membersControls') === -1,
    'the widget carries no private scenario/crew editor (the panel owns both)');
  assert(source.indexOf('currentMode === \'deployed\'') !== -1,
    'in-trip detection reads the shell mode deployed flag');

  function makeSlot() {
    let html = '';
    const listeners = {};
    return {
      set innerHTML(v) { html = String(v); },
      get innerHTML() { return html; },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      listeners,
      __htfpCleanup: null,
    };
  }

  // Deployed (active trip): the estimate, and no scenario chrome at all.
  const tripWindow = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
  });
  const tripSandbox = { window: tripWindow, console, isFinite, isNaN, Math, String, Number, Object, Array };
  vm.createContext(tripSandbox);
  vm.runInContext(source, tripSandbox);
  const tripSlot = makeSlot();
  tripSandbox.window.mountHydrationTrackerFull(tripSlot, {});
  // The injected <style> block legitimately contains .htfp-scenario CSS, so
  // assert on the RENDERED controls markup (which only exists when the
  // simulator blocks are emitted).
  assert(tripSlot.innerHTML.indexOf('id="htfp-scenario-controls"') === -1 &&
    tripSlot.innerHTML.indexOf('data-scenario-activity') === -1 &&
    tripSlot.innerHTML.indexOf('data-crew-id') === -1,
    'active trip: no scenario simulators render (no controls, no crew toggles)');
  assert(tripSlot.innerHTML.indexOf('htfp-results') !== -1,
    'active trip: the estimate results still render');

  // The active trip shows REAL trip data (designer draft vocabulary) instead of
  // sandbox defaults — duration from durationDays, mod intensity, live weather
  // temp, profile weight. The sandbox window has no __tdWeatherService, so
  // temperature falls back to the mild default; duration + intensity still map.
  const realWindow = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    localStorage: {
      getItem: (k) => (k === 'td_shell_designer_draft'
        ? JSON.stringify({ origin: 'Sierra', activity: 'hike', intensity: 'mod', durationDays: 1 })
        : (k === 'td_user_profile' ? JSON.stringify({ name: 'Alex', weight: 82 }) : null)),
    },
  });
  const realSandbox = { window: realWindow, console, isFinite, isNaN, Math, String, Number, Object, Array };
  vm.createContext(realSandbox);
  vm.runInContext(source, realSandbox);
  const realSlot = makeSlot();
  realSandbox.window.mountHydrationTrackerFull(realSlot, {});
  assert(realSlot.innerHTML.indexOf('Trip estimate') !== -1,
    'active trip: results kicker says Trip estimate');
  assert(realSlot.innerHTML.indexOf('htfp-ctx-pill">8h<') !== -1,
    'active trip: duration comes from durationDays (1 day → 8h pill), not the 4h default');
  assert(realSlot.innerHTML.indexOf('Mild · 22°C') !== -1,
    'active trip: no live weather in sandbox → mild band fallback');

  // Dashboard: the MEAL plan. No scenario, no crew editor, and no hydration
  // estimate — the panel's hero carries that, and a second copy here is how the
  // two surfaces came to disagree.
  const dashSlot = makeSlot();
  let dashThrew = null;
  try { window.mountHydrationTrackerFull(dashSlot, {}); } catch (err) { dashThrew = err; }
  assert(dashThrew === null,
    'dashboard mount throws nothing' + (dashThrew ? ' (got: ' + dashThrew.message + ')' : ''));
  assert(dashSlot.innerHTML.indexOf('id="htfp-scenario-controls"') === -1 &&
    dashSlot.innerHTML.indexOf('data-scenario-activity') === -1 &&
    dashSlot.innerHTML.indexOf('data-crew-id') === -1,
    'dashboard: no scenario card and no crew editor (the panel owns the scenario)');
  assert(dashSlot.innerHTML.indexOf('data-results="true"') === -1,
    'dashboard: no hydration estimate — the panel hero is the one place it exists');
})();

// ── Dashboard mode: the meal plan (E-1) ─────────────────────────────────────
// Every figure is the STORE's own (counts of library entries, picks and list
// items) or the ONE shopping derivation (E-2), and the progress sentence is
// `mealPlanSummaryText` — the same wording the compact card's meal line states.
(function dashboardModeIsTheMealPlan() {
  const TRIP = 'draft:current';
  function mealDoc() {
    return {
      version: 1,
      meals: [{
        id: 'u_1', slot: 'dinner', kind: 'cold', kcal: 700, grams: 160, temps: [], tags: [],
        en: { name: 'My noodles', desc: '', ingredients: ['120 g noodles', '2 tbsp soy sauce'], steps: [] },
      }],
      favorites: { b_oats_cold: true },
      selection: { [TRIP]: { u_1: 2 } },
      pantry: { [TRIP]: { '120 g noodles': true } },
      extras: {},
    };
  }
  function mountDash(doc, opts) {
    opts = opts || {};
    const opened = [];
    // The store's announcements arrive on WINDOW events. Collected here so a
    // test can fire one at a card that has been torn down (the rail reuses one
    // body element for every panel, which is exactly how a stale listener ends
    // up painting over the panel that replaced it).
    const winListeners = {};
    const w = Object.assign({}, window, {
      localStorage: {
        getItem: (k) => (doc && k === 'td_meal_library' ? JSON.stringify(doc) : null),
        setItem: () => {},
      },
      addEventListener(type, fn) { winListeners[type] = fn; },
      removeEventListener(type) { delete winListeners[type]; },
      globalShowPanel(id) { opened.push(id); return true; },
      MealPlanner: {
        deriveMealPlan() {
          return { days: 1, kcalPerDay: 2000, chosen: { count: 2, kcalPerDay: 1500, coverage: 0.75 } };
        },
      },
    });
    const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    sb.window.MealLibrary = sb.MealLibrary;
    let markup = '';
    const listeners = {};
    const slot = {
      set innerHTML(v) { markup = String(v); },
      get innerHTML() { return markup; },
      addEventListener(type, fn) { listeners[type] = fn; },
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      __htfpCleanup: null,
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    if (opts.click) listeners.click({ target: { closest: (sel) => (sel === '[data-htfp-meals-panel]' ? {} : null) }, stopPropagation() {} });
    return {
      get html() { return markup; },
      opened,
      cleanup() { if (typeof slot.__htfpCleanup === 'function') slot.__htfpCleanup(); },
      announce() { if (typeof winListeners['td:meals-changed'] === 'function') winListeners['td:meals-changed']({}); },
    };
  }

  const planned = mountDash(mealDoc());
  assert(planned.html.indexOf('Meal Planner') !== -1,
    'the head names the meal planner, not the hydration planner');
  assert(planned.html.indexOf('2 servings · 75% of the day') !== -1,
    'the badge states the SAME sentence the compact card does (one wording, two surfaces)');
  // Stats: the store's own counts, and the shared list split.
  assert(/class="v">1<\/span><span class="k">My meals</.test(planned.html),
    'the "My meals" stat counts the user’s own meals from the store');
  assert(/class="v">1<\/span><span class="k">Favourites</.test(planned.html),
    'the "Favourites" stat counts the store’s favourites');
  assert(/class="v">1<\/span><span class="k">To buy</.test(planned.html),
    'the "To buy" stat is countToBuy’s own number (2 items, 1 on the shelf)');
  // Sections. There is NO "Meals for this trip" section on the dashboard
  // (user request: "hide this if dashboard mode"): it listed the picks of a
  // trip this surface does not have. The servings are counted in the head's
  // summary and the picks are their ingredients, below.
  assert(planned.html.indexOf('data-htfp-dash-sec="picks"') === -1 && planned.html.indexOf('Meals for this trip') === -1,
    'the dashboard carries no "Meals for this trip" section');
  assert(planned.html.indexOf('2 servings · 75% of the day') !== -1,
    'the picks are stated once, in the head\u2019s summary line');
  // Two servings scale the AMOUNT, not the key (E-2's own rule): 2 × 120 g.
  assert(planned.html.indexOf('240 g noodles') !== -1 && planned.html.indexOf('1 already on the shelf') !== -1,
    'the shopping section renders the shared derivation and how much is owned');
  // The list's rows lead with their AISLE, from the same classifier the
  // planner's list groups under (user report: "it is not using the right
  // emojis" about 23 identical 🧾 rows). Noodles are dry goods.
  assert(/<span class="htfp-dash-ico" aria-hidden="true">\uD83E\uDD6B<\/span><span class="htfp-dash-name">240 g noodles<\/span>/.test(planned.html),
    'a shopping row leads with its own aisle glyph, not a generic receipt');
  assert(/<details class="htfp-dash-sec" data-htfp-dash-sec="mine">/.test(planned.html),
    'the user\u2019s own meals are the section the card opens with');
  assert(/<details class="htfp-dash-sec" data-htfp-dash-sec="shop" open>/.test(planned.html),
    'the shopping section is open when there is something to buy');

  const opened = mountDash(mealDoc(), { click: true });
  assert(opened.opened[0] === 'hydration-and-nutrition',
    'the CTA opens the meal planner panel (got ' + JSON.stringify(opened.opened) + ')');

  // A STALE MOUNT MUST NOT PAINT. The rail mounts every panel into ONE body
  // element, so a card listener left behind after a swap repaints the card over
  // the panel on screen — measured in the app: the planner's first pick
  // announced `td:meals-changed`, this card answered, and "Add best" looked like
  // it closed the planner.
  const live = mountDash(mealDoc());
  live.announce();
  assert(live.html.indexOf('Meal Planner') !== -1,
    'an announcement repaints the card while it is still mounted');
  live.cleanup();
  const frozen = live.html;
  live.announce();
  assert(live.html === frozen,
    'and a torn-down card never paints again — the sheet belongs to the next panel');

  // Empty library: the sections say so instead of showing a measured zero.
  const empty = mountDash(null);
  assert(empty.html.indexOf('No meals of your own yet') !== -1,
    'an empty plan says so plainly, in the section the card now opens with');
  assert(empty.html.indexOf('No meals of your own yet') !== -1, 'and so does an empty My meals');
  assert(empty.html.indexOf('Nothing to buy yet') !== -1, 'and an empty shopping list');
  assert(/<details class="htfp-dash-sec" data-htfp-dash-sec="shop">/.test(empty.html),
    'the shopping section is closed when there is nothing to buy');

  // Functional report: the dashboard "is not using some canon elements, i.e.
  // collapsable toggles. lacks of visuals or icons." The section head now
  // carries the app's chevron chip + its own icon, and the stat strip an icon
  // per tile — while the disclosure stays the NATIVE `<details>` (no custom
  // expander, no second aria-expanded to keep in sync).
  assert(planned.html.indexOf('<summary><span class="htfp-dash-sec-ico" aria-hidden="true">\u{1F4DA}</span>') !== -1,
    'each section head carries its own icon (My meals = the books)');
  assert(planned.html.indexOf('class="htfp-dash-chev" aria-hidden="true"') !== -1,
    'and the chevron chip that shows the open state');
  assert(planned.html.indexOf('class="htfp-dash-stat"><span class="ico" aria-hidden="true">') !== -1,
    'the stat tiles carry an icon too, so “Favourites” is not a bare number');
  const summaryTags = planned.html.match(/<summary[^>]*>/g) || [];
  assert(/<details class="htfp-dash-sec"/.test(planned.html) && summaryTags.length > 0
    && summaryTags.every((tag) => tag.indexOf('aria-expanded') === -1),
    'the disclosure is still the native <details>, not a custom aria-expanded button');
  assert(/\[open\] > summary \.htfp-dash-chev\{transform:rotate\(180deg\)\}/.test(source),
    'and the chip rotates with the open state');
  // The gear sheet's bare `summary::after` chevron is still in the global
  // cascade, so every <details> was drawing a SECOND marker beside the widget'
  // own chip (user: "remove the duplicated ::after button"). The section
  // cancels it locally — the chip is the only chevron here.
  assert(/\.htfp-dash-sec>summary::after\{content:none;display:none\}/.test(source),
    'the section suppresses the inherited summary::after chevron');
})();
// User request: Gear Pack sync is a TWO-WAY component. The strip in the
// ACTIVE TRIP (gearManager enabled) keeps the derived consumables (Water
// Carry / Food Rations / Electrolyte Tabs) in the LIVE checklist: AUTO mode
// syncs them automatically as UNPACKED rows (never auto-packing anything),
// MANUAL mode exposes adjust steppers + an Add CTA. Pack mutations announce
// td:gear-closet-changed (GearPackCore._writeChecklist) and the planner
// re-reads the checklist live. Mount-level contract with the slot mock.
(function gearPackSyncStrip() {
  assert(source.indexOf('deriveHydrationRows') !== -1,
    'pack sync uses the shared deriveHydrationRows service');
  assert(source.indexOf('_syncDerivedRowsToChecklist') !== -1 &&
    source.indexOf('_readGearChecklist') !== -1 &&
    source.indexOf("_writeGearChecklist(map)") !== -1,
    'pack sync owns the two-way contract: sync helpers read + write the live checklist');
  assert(source.indexOf('_readPackMode') !== -1 &&
    source.indexOf("htfp_pack_mode") !== -1,
    'pack sync mode (AUTO/MANUAL) persists under htfp_pack_mode');
  // The "is the plan in the pack?" verdict has ONE owner (GearPackCore): the
  // strip reads it, so this bar and the compact Active Trip card can never
  // state different things about the same checklist.
  assert(source.indexOf('gearPackPlanSyncState(') !== -1 &&
    /var sync = gearPackPlanSyncState\(/.test(source) &&
    /var packed = sync\.packed;/.test(source) &&
    /var added = sync\.added;/.test(source) &&
    source.indexOf('present === names.length') === -1,
    'the sync strip reads GearPackCore\'s verdict instead of re-deriving mode + presence');
  assert(source.indexOf('data-htfp-pack-mode') !== -1 &&
    source.indexOf('data-htfp-pack-add') !== -1 &&
    source.indexOf('data-htfp-open-gear') !== -1 &&
    source.indexOf('data-htfp-adj-dir') !== -1 &&
    source.indexOf('data-htfp-pack-list-box') === -1 &&
    source.indexOf('data-htfp-pack-list aria-expanded') === -1 &&
    source.indexOf('htfp-pack-status') === -1,
    'strip exposes: mode chip toggle, MANUAL Add CTA, adjust steppers + the open-Gear-Pack shortcut; no status line, no caret/popover');
  // The CTA opens the SAME surface as the Active Trip hero's Gear chip
  // (sc-gear → gear-checklist tool): globalShowPanel('gear-checklist',
  // { tool: true }) — NOT the GearPackFull inspector widget (user request:
  // "same as when we click on the Gear chip").
  assert(source.indexOf("globalShowPanel('gear-checklist', { tool: true, opener: openGearBtn })") !== -1 &&
    source.indexOf('__atHeroToolOpener = openGearBtn') !== -1 &&
    source.indexOf("mountPanel('gear-checklist')") !== -1 &&
    source.indexOf('[data-htfp-open-gear]') !== -1 &&
    source.indexOf("globalOpenWidgetFullPanel('GearPack')") === -1,
    'open-Gear-Pack CTA mirrors the hero Gear chip (globalShowPanel gear-checklist tool), not GearPackFull');
  // The producer side fires window.dispatchEvent (TripDialer / GearOptimizer /
  // GearPackCore._writeChecklist all use window) — so the planner listener
  // MUST bind on window too. A document listener would never fire: an event
  // dispatched on window only reaches window listeners. This pin caught the
  // original doc-listener bug.
  assert(source.indexOf('window.addEventListener(\'td:gear-closet-changed\'') !== -1 &&
    source.indexOf("document.addEventListener('td:gear-closet-changed'") === -1,
    'two-way: planner listens for the pack\'s gear-change event on WINDOW (producer target), not document');
  assert(source.indexOf('_refreshAdjustView') !== -1 &&
    source.indexOf('_fmtAdjustValue') !== -1,
    'steppers refresh IN PLACE (_refreshAdjustView) — no full re-render on +/- taps');
  assert(source.indexOf('function _refreshAdjustView() {') !== -1 &&
    source.indexOf('rowsEl.textContent') !== -1 &&
    source.indexOf('data-htfp-adj-val="') !== -1 &&
    source.indexOf('_refreshAdjustView();') !== -1,
    'steppers refresh in place — no full re-render on +/- taps');
  // User request: scenario edits must NOT invalidate/re-animate the results
  // card. There is no pulse anywhere; the meter/fuel fill animation is
  // gated behind .htfp-fill-init which ONLY the first mount adds, so every
  // later update swaps values silently.
  assert(source.indexOf('.htfp-results.htfp-pulse') === -1 &&
    source.indexOf('@keyframes htfp-pulse') === -1 &&
    source.indexOf("nextEl.classList.add('htfp-pulse')") === -1 &&
    source.indexOf('nextEl.classList.add') === -1,
    'no pulse/resize animation exists anymore (scenario edits do not re-animate)');
  assert(source.indexOf('_resultsHtml(result, packAdjust, true)') !== -1 &&
    source.indexOf('_resultsHtml(nextResult, packAdjust)') !== -1 &&
    source.indexOf("animFirst ? ' htfp-fill-init' : ''") !== -1,
    'fill animation plays once (mount passes animFirst → htfp-fill-init); updates re-render with zero animation');
  assert(source.indexOf("_writePackMode('MANUAL')") === -1,
    'the user\'s choice is never rewritten: nothing forces MANUAL behind their back');
  assert(source.indexOf('_packedDerivedConflicts') !== -1 &&
    source.indexOf('data-htfp-pack-adopt') !== -1 &&
    source.indexOf('packAutoConflict') !== -1,
    'AUTO is kept, and what it could not reconcile is stated with a one-click resolve');
  assert(source.indexOf('map[key] !== true') !== -1,
    'ownership: AUTO sync never prunes a PACKED derived row (user owns it)');
  assert(source.indexOf('_pluginEnabled(\'gearManager\')') !== -1,
    'pack sync is gated on the gearManager plugin');

  function makeStore(entries) {
    const store = {};
    for (const k in entries) store[k] = String(entries[k]);
    return {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      _store: store
    };
  }

  function mountWith(opts) {
    const w = Object.assign({}, window, {
      globalShellMode: { currentMode: 'deployed' },
      // gearManager ON → the pack sync strip may render (trips only).
      globalIsPluginEnabled: (id) => id === 'gearManager',
      globalShowToast: function () {},
      globalUpdateTripUI: function () {},
      localStorage: makeStore(opts.storage || {})
    });
    const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    let html = '';
    const slot = {
      set innerHTML(v) { html = String(v); },
      get innerHTML() { return html; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      __htfpCleanup: null,
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return { html, store: w.localStorage._store };
  }

  // AUTO (default): the planner keeps the derived rows in the LIVE checklist
  // as UNPACKED (false) entries — nothing is auto-packed, but the rows are
  // there for the user to tick in the pack. The strip then reads the
  // checklist back and reports the packed count.
  const trip = mountWith({ storage: {} });
  assert(trip.html.indexOf('class="htfp-pack-sync') !== -1,
    'active trip + gearManager: pack sync strip renders');
  assert(trip.html.indexOf('Already added') !== -1 &&
    trip.html.indexOf('0 of ') !== -1 &&
    trip.html.indexOf('htfp-pack-status') === -1,
    'auto mode: the CTA carries the packed count (Already added · 0 of 3) — no separate status line');
  const autoChecklist = JSON.parse(trip.store['td_gear_checklist']);
  assert(autoChecklist && typeof autoChecklist === 'object' &&
    Object.keys(autoChecklist).length === 3 &&
    Object.keys(autoChecklist).every((k) => autoChecklist[k] === false),
    'auto mode: derived rows land in td_gear_checklist as UNPACKED entries (3 rows, all false)');
  assert(trip.html.indexOf('data-htfp-open-gear') !== -1 &&
    trip.html.indexOf('data-htfp-pack-list-box') === -1,
    'auto mode: already-added CTA opens the Gear Pack — no compact popover');
  assert(trip.html.indexOf('data-htfp-pack-adjust') === -1 &&
    trip.html.indexOf('data-htfp-adj=') === -1,
    'auto mode: no MANUAL steppers');
  assert(/data-htfp-pack-mode[^>]*aria-pressed="true"/.test(trip.html) &&
    trip.html.indexOf('>AUTO<') !== -1,
    'chip is a BUTTON toggle labeled AUTO when auto mode is active');

  // OWNERSHIP (user report: "we should persist this — if the user switches to
  // auto especially"). Packing a derived row means the user OWNS it: AUTO must
  // never delete or rewrite it. It must ALSO not cancel the user's choice —
  // the previous one-way latch rewrote the stored mode to MANUAL at mount, so
  // the chip read MANUAL for a trip whose mode was AUTO and tapping it to AUTO
  // did nothing visible. Now the choice persists, the packed row survives, and
  // the one case AUTO cannot finish (a packed row the plan no longer names) is
  // stated with a button that resolves it.
  // The plan's own row names, read from the strip the app itself rendered, so
  // these fixtures stay honest whatever the scenario resolves to (the water
  // figure moves with the weather seam).
  function planNamesOf(html) {
    const m = /htfp-pack-rows">([^<]*)</.exec(html);
    return (m ? m[1] : '').split(' · ').filter(Boolean);
  }
  const planNames = planNamesOf(mountWith({ storage: {} }).html);
  const waterRow = planNames.filter(function (n) { return n.indexOf('Water Carry') === 0; })[0];
  assert(!!waterRow, 'precondition: the strip rendered the plan\'s water row (' + JSON.stringify(planNames) + ')');

  // Fixture 1: the packed row IS the plan's row → nothing to reconcile at all.
  const owned = {}; owned[waterRow] = true;
  const tripOwnedLs = mountWith({ storage: { td_gear_checklist: JSON.stringify(owned) } });
  assert(tripOwnedLs.store['htfp_pack_mode'] !== 'MANUAL',
    'a user-packed derived row no longer rewrites the persisted mode');
  assert(tripOwnedLs.html.indexOf('>AUTO<') !== -1 &&
    /data-htfp-pack-mode[^>]*aria-pressed="true"/.test(tripOwnedLs.html),
    'the chip keeps the mode the user chose');
  assert(tripOwnedLs.html.indexOf('class="htfp-pack-conflict"') === -1,
    'the packed row IS the plan\'s row, so there is nothing for AUTO to report');
  assert(tripOwnedLs.html.indexOf('1 of ') !== -1,
    'the strip keeps the packed count');
  const ownedChecklist = JSON.parse(tripOwnedLs.store['td_gear_checklist']);
  assert(ownedChecklist[waterRow] === true &&
    Object.keys(ownedChecklist).indexOf(waterRow) !== -1,
    'the user-packed row survives (no AUTO prune/overwrite)');

  // Fixture 2: a packed row for the same thing with a STALE amount. AUTO keeps
  // the mode, keeps the pack, and says what it could not do.
  const staleRow = waterRow.replace(/[\d.]+L$/, '9.9L');
  assert(staleRow !== waterRow, 'precondition: the stale row name differs from the plan\'s');
  const stale = {}; stale[staleRow] = true;
  const staleLs = mountWith({ storage: { td_gear_checklist: JSON.stringify(stale) } });
  assert(staleLs.store['htfp_pack_mode'] !== 'MANUAL',
    'a stale packed row still does not rewrite the mode');
  assert(staleLs.html.indexOf('class="htfp-pack-conflict"') !== -1 &&
    staleLs.html.indexOf('data-htfp-pack-adopt="' + staleRow + '"') !== -1,
    'AUTO states the exception and offers the resolve button for the stale row');
  assert(staleLs.html.indexOf(waterRow) !== -1,
    'and it names the row the plan actually wants');
  // User report (same defect as the Active Trip conditions note): the copy
  // NAMES a value, so the call's vars must be interpolated — the literal
  // '{new}' token must never ship to the user.
  assert(staleLs.html.indexOf('the plan now says ' + waterRow) !== -1 &&
    staleLs.html.indexOf('{new}') === -1,
    'the AUTO conflict line fills its {new} placeholder with the plan row name');
  assert(/data-htfp-pack-mode[^>]*aria-pressed="true"/.test(staleLs.html),
    'and the chip still reads AUTO — the user\'s choice persisted');
  const staleChecklist = JSON.parse(staleLs.store['td_gear_checklist']);
  assert(staleChecklist[staleRow] === true,
    'the stale row is NOT removed behind the user\'s back; the button asks first');

  // A derived row that is merely PRESENT but unpacked (false) is still AUTO-
  // owned — no flip; the planner keeps syncing it.
  const tripUnpackedLs = mountWith({ storage: { td_gear_checklist: JSON.stringify({ 'Water Carry 1.0L': false }) } });
  assert(tripUnpackedLs.store['htfp_pack_mode'] === undefined ||
    tripUnpackedLs.store['htfp_pack_mode'] === 'AUTO',
    'auto mode: an unpacked (false) derived row does NOT trigger the hand-over');
  assert(tripUnpackedLs.html.indexOf('>AUTO<') !== -1,
    'auto mode: chip stays AUTO with an unpacked derived row');

  // The PET rows are derived from the trip's PARTY, so leaving the dog at home
  // makes them stale exactly as a changed water figure does — and they must
  // leave the checklist with it (user report: a solo trip's Gear Pack still
  // listed "Pet Water 0.3L" and "Pet Food 0.06kg" for a dog at home). An
  // UNPACKED stale row is AUTO-owned, so AUTO prunes it; a PACKED one is the
  // user's tick and survives to be resolved by hand, like any other.
  const petStaleLs = mountWith({ storage: { td_gear_checklist: JSON.stringify({
    'Pet Water 0.3L': false, 'Pet Food 0.06kg': false,
  }) } });
  const petStaleChecklist = JSON.parse(petStaleLs.store['td_gear_checklist']);
  assert(Object.keys(petStaleChecklist).filter((k) => /^Pet (Water|Food)/.test(k)).length === 0,
    'unpacked Pet Water / Pet Food rows are pruned once the plan no longer derives them (got '
    + JSON.stringify(Object.keys(petStaleChecklist)) + ')');
  const petPackedLs = mountWith({ storage: { td_gear_checklist: JSON.stringify({ 'Pet Water 0.3L': true }) } });
  assert(JSON.parse(petPackedLs.store['td_gear_checklist'])['Pet Water 0.3L'] === true,
    'a PACKED pet row survives the prune — the user owns that tick');

  // MANUAL: no auto-write; the strip shows adjust steppers + an Add CTA, and
  // the checklist stays untouched until the user taps Add.
  const manualW = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    globalIsPluginEnabled: (id) => id === 'gearManager',
    globalShowToast: function () {},
    globalUpdateTripUI: function () {},
    localStorage: makeStore({ htfp_pack_mode: 'MANUAL' })
  });
  const manualSb = { window: manualW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(manualSb);
  vm.runInContext(source, manualSb);
  let manualHtml = '';
  const manualSlot = {
    set innerHTML(v) { manualHtml = String(v); },
    get innerHTML() { return manualHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  manualSb.window.mountHydrationTrackerFull(manualSlot, {});
  assert(manualHtml.indexOf('data-htfp-pack-adjust') === -1 &&
    manualHtml.indexOf('data-htfp-adj-dir') !== -1,
    'manual mode: adjust steppers render (water/food/tabs have +/- buttons)');
  assert(manualHtml.indexOf('data-htfp-pack-add') !== -1 &&
    manualHtml.indexOf('htfp-pack-status') === -1 &&
    manualHtml.indexOf('data-htfp-open-gear') === -1,
    'manual mode: nothing added yet → plain Add CTA (no status line, no open-Gear-Pack button yet)');
  assert(manualW.localStorage.getItem('td_gear_checklist') === null,
    'manual mode: mount does NOT auto-write the checklist (user controls the add)');
  assert(manualHtml.indexOf('>MANUAL<') !== -1 &&
    /data-htfp-pack-mode[^>]*aria-pressed="false"/.test(manualHtml),
    'chip reads MANUAL when manual mode is active (aria-pressed false)');

  // MANUAL + already added (names present from a previous tap): the Add CTA
  // becomes the already-added button with the element list behind it.
  const manualAddedW = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    globalIsPluginEnabled: (id) => id === 'gearManager',
    globalShowToast: function () {},
    globalUpdateTripUI: function () {},
    localStorage: makeStore({
      htfp_pack_mode: 'MANUAL',
      // Names must equal the trip scenario's derived rows (8h trip): the
      // mock checklist reflects a previous "Add" tap.
      td_gear_checklist: JSON.stringify({ 'Water Carry 1.0L': false, 'Food Rations 0.28kg': false, 'Electrolyte Tabs x2': false })
    })
  });
  const manualAddedSb = { window: manualAddedW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(manualAddedSb);
  vm.runInContext(source, manualAddedSb);
  let manualAddedHtml = '';
  const manualAddedSlot = {
    set innerHTML(v) { manualAddedHtml = String(v); },
    get innerHTML() { return manualAddedHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  manualAddedSb.window.mountHydrationTrackerFull(manualAddedSlot, {});
  assert(manualAddedHtml.indexOf('data-htfp-pack-add') === -1 &&
    manualAddedHtml.indexOf('data-htfp-open-gear') !== -1 &&
    manualAddedHtml.indexOf('data-htfp-pack-list-box') === -1 &&
    manualAddedHtml.indexOf('Already added') !== -1,
    'manual mode + already added: Add CTA becomes the already-added button that opens the Gear Pack');

  // Result context renders as PILLS (user request) — not one long sentence.
  assert(trip.html.indexOf('htfp-ctx-pill') !== -1 &&
    (trip.html.match(/htfp-ctx-pill"/g) || []).length >= 5,
    'result context renders as pills (activity/intensity/duration/conditions/group)');

  // The rows' NAMES are the checklist KEYS this widget writes, and the Gear
  // Pack derives the same rows (from the same service) to decide whether they
  // are in the pack — so both sides must resolve the label through the dict.
  // English-based keys on a Spanish device would make the two surfaces
  // disagree about the same three rows: a MANUAL add would never appear in the
  // pack, and AUTO would leave a second, English-named trio behind.
  const esDict = {
    'widget.gearPack.waterCarry': { en: 'Water Carry', es: 'Agua para llevar' },
    'widget.gearPack.foodRations': { en: 'Food Rations', es: 'Raciones de comida' },
    'widget.gearPack.electrolyteTabs': { en: 'Electrolyte Tabs', es: 'Pastillas de electrolitos' }
  };
  const esW = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    globalIsPluginEnabled: (id) => id === 'gearManager',
    globalShowToast: function () {},
    globalUpdateTripUI: function () {},
    i18nDict: esDict,
    localStorage: makeStore({ td_locale: 'es' })
  });
  const esSb = { window: esW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(esSb);
  vm.runInContext(source, esSb);
  let esHtml = '';
  const esSlot = {
    set innerHTML(v) { esHtml = String(v); },
    get innerHTML() { return esHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  esSb.window.mountHydrationTrackerFull(esSlot, {});
  assert(esHtml.indexOf('Agua para llevar') !== -1,
    'localized: the strip lists the derived rows under the active locale');
  const esKeys = Object.keys(JSON.parse(esW.localStorage.getItem('td_gear_checklist') || '{}'));
  assert(esKeys.length === 3 && esKeys.every((k) => /^(Agua|Raciones|Pastillas)/.test(k)),
    'localized: the checklist keys the planner writes carry the same localized names the pack derives (got ' + esKeys.join(' | ') + ')');

  // Ownership + stale-amount pruning both recognize a derived row BY NAME, so
  // they must see the localized names too: this is the same hand-over fixture
  // as the English case above, with the Spanish labels.
  const esOwnedW = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    globalIsPluginEnabled: (id) => id === 'gearManager',
    globalShowToast: function () {},
    globalUpdateTripUI: function () {},
    i18nDict: esDict,
    localStorage: makeStore({
      td_locale: 'es',
      td_gear_checklist: JSON.stringify({
        'Agua para llevar 1.0L': true, 'Raciones de comida 0.28kg': false, 'Pastillas de electrolitos x2': false
      })
    })
  });
  const esOwnedSb = { window: esOwnedW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(esOwnedSb);
  vm.runInContext(source, esOwnedSb);
  let esOwnedHtml = '';
  const esOwnedSlot = {
    set innerHTML(v) { esOwnedHtml = String(v); },
    get innerHTML() { return esOwnedHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  esOwnedSb.window.mountHydrationTrackerFull(esOwnedSlot, {});
  assert(esOwnedW.localStorage.getItem('htfp_pack_mode') !== 'MANUAL',
    'localized: a user-packed localized row never rewrites the mode (the name pattern is locale-aware)');
  assert(esOwnedHtml.indexOf('>AUTO<') !== -1 && esOwnedHtml.indexOf('1 of ') !== -1,
    'localized: the strip keeps AUTO and still reports the real packed count');

  // Gear manager disabled → nothing to report, strip gone.
  const offW = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    globalIsPluginEnabled: () => false,
    localStorage: makeStore({})
  });
  const offSb = { window: offW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(offSb);
  vm.runInContext(source, offSb);
  let offHtml = '';
  const offSlot = {
    set innerHTML(v) { offHtml = String(v); },
    get innerHTML() { return offHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  offSb.window.mountHydrationTrackerFull(offSlot, {});
  assert(offHtml.indexOf('class="htfp-pack-sync') === -1,
    'gearManager off: pack sync strip never renders');

  // Dashboard (no trip): the strip never renders even with gearManager on.
  const dashW = Object.assign({}, window, {
    globalIsPluginEnabled: (id) => id === 'gearManager',
    globalShowToast: function () {},
    globalUpdateTripUI: function () {},
    localStorage: makeStore({})
  });
  const dashSb = { window: dashW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(dashSb);
  vm.runInContext(source, dashSb);
  let dashHtml = '';
  const dashSlot = {
    set innerHTML(v) { dashHtml = String(v); },
    get innerHTML() { return dashHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  dashSb.window.mountHydrationTrackerFull(dashSlot, {});
  // (The injected <style> always contains `.htfp-pack-sync`/`.htfp-pack-rows`
  // CSS rules — assert on the RENDERED element node only.)
  assert(dashHtml.indexOf('class="htfp-pack-sync') === -1,
    'dashboard: pack sync strip never renders (trip-only contract)');
})();


// ── Packing math (js/packing-math.mjs) ──────────────────────────────
// The card's newest section: what the kcal target weighs PACKED and which
// gas canister to buy. Two things matter and are asserted here — that it
// renders through the ONE module (so the card and the maths cannot drift),
// and that it SAYS it is an estimate (a food weight derived from a kcal
// target is a planning figure, not a measurement).
(function packingMathSection() {
  const src = source;   // the widget source, read once at the top of this file
  assert(/window\.PackingMath/.test(src) && /_packingMathHtml\(result\)/.test(src),
    'the card renders the packing-math section through window.PackingMath');
  assert(/htfp-packmath-note/.test(src),
    'the section carries its own note (the estimate disclaimer)');

  // Degraded env: the module absent must LOSE the section, never print zeros.
  assert(/_packingMathHtml[\s\S]{0,400}if \(!PM \|\| typeof PM\.packingMath !== 'function'\) return '';/.test(src),
    'with no PackingMath the section renders nothing rather than empty figures');
  // A scenario with no calories needs no packing math either.
  assert(/if \(!\(out\.food && out\.food\.grams\) && !\(out\.fuel && out\.fuel\.grams\)\) return '';/.test(src),
    'a scenario that needs neither food nor fuel renders no section');
  // The over-limit canister must be disclosed, not presented as sufficient.
  assert(/fitsAllSizes === false/.test(src) && /widget\.hydration\.packTooMuch/.test(src),
    'a need beyond every canister size is disclosed in the card copy');
  // The days come from the REAL resupply day count (now user-tagged), not a
  // fresh approximation that could disagree with the plan above it.
  assert(/result\.resupply && typeof result\.resupply\.days === 'number'/.test(src),
    'fuel is sized from the plan\'s own day count');

  // Mount-level: the section must actually RENDER through the real module. The
  // source regexes above would still pass if the wiring passed the wrong kcal
  // target or dropped a cell, so mount the widget in a sandbox that has the
  // SAME js/packing-math.mjs the page loads (and the shipped heuristics on
  // NUTRITION_CONFIG) and read the markup the user would see.
  const pmSource = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'packing-math.mjs'), 'utf8');
  const pmWindow = Object.assign({}, window, {
    // The packing-math section is a TRIP card (the dashboard states the meal
    // plan), so the mount must be the Active Trip's.
    globalShellMode: { currentMode: 'deployed' },
    NUTRITION_CONFIG: Object.assign({}, window.NUTRITION_CONFIG, {
      packingMath: {
        kcalPer100g: 125, gramsPerKcal: 0.8, fuelGramsPerBoil: 4,
        defaultBoilsPerDay: 2, canisterSizesGrams: [100, 230, 450], fuelHeadroomFraction: 0.1
      }
    })
  });
  const pmSandbox = { window: pmWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(pmSandbox);
  vm.runInContext(pmSource, pmSandbox);
  vm.runInContext(source, pmSandbox);
  assert(pmSandbox.window.PackingMath && typeof pmSandbox.window.PackingMath.packingMath === 'function',
    'precondition: the real js/packing-math.mjs is installed in the mount sandbox');
  let pmHtml = '';
  const pmSlot = {
    set innerHTML(v) { pmHtml = String(v); },
    get innerHTML() { return pmHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  pmSandbox.window.mountHydrationTrackerFull(pmSlot, {});
  assert(pmHtml.indexOf('class="htfp-packmath"') !== -1,
    'mount: the packing-math section renders inside the results card');
  assert(pmHtml.indexOf('htfp-section-label"><span>🧺 Packing math</span><strong>estimates</strong>') !== -1,
    'mount: the section is labelled and marked as estimates');
  // The food figure must follow the heuristic the card printed its kcal
  // target under (125 kcal per 100 g packed → 0.8 g/kcal), computed here from
  // the kcal the CARD rendered, not from the module under test.
  // The number now carries its unit (`3,550 kcal`), so the reading stops at the
  // digits rather than at the tag.
  const kcalMatch = /htfp-fuel-value">\s*([\d,]+)/.exec(pmHtml);
  const kcal = kcalMatch ? Number(kcalMatch[1].replace(/,/g, '')) : 0;
  const foodGrams = Math.round(kcal * 0.8);
  assert(kcal > 0 && foodGrams < 1000 &&
    pmHtml.indexOf('htfp-pm-val">' + foodGrams + ' g</div><div class="htfp-pm-lbl">Food (packed)<') !== -1,
    'mount: food weight follows the packed-density heuristic (' + foodGrams + ' g for ' + kcal + ' kcal)');
  // ONE kcal figure in the estimate: the tile and the nutrition row printed the
  // same number in two boxes, which taught the reader to check whether they
  // agreed (user: "can we remove duplicated info?").
  assert((pmHtml.match(/class="htfp-fuel-value"/g) || []).length === 1 &&
    pmHtml.indexOf('htfp-stat-label">Total kcal') === -1,
    'mount: the kcal total is stated once, in the nutrition row that gives it context');
  assert(pmHtml.indexOf('htfp-fuel-unit">kcal<') !== -1,
    'mount: and that one figure carries its unit');
  assert(/htfp-pm-val">\d+ g<\/div><div class="htfp-pm-lbl">Fuel</.test(pmHtml),
    'mount: the fuel cell states a weight');
  assert(pmHtml.indexOf('htfp-pm-lbl">Canister to buy<') !== -1 &&
    /htfp-pm-val">(100|230|450) g<\/div><div class="htfp-pm-lbl">Canister to buy</.test(pmHtml),
    'mount: the canister cell names a canister a user can actually buy');
  assert(pmHtml.indexOf('Estimates from packed-food density and fuel per boil') !== -1,
    'mount: the section carries its estimate note');

  // Degraded boot: no module → no section at all (never zeroed figures).
  let noPmHtml = '';
  const noPmSlot = {
    set innerHTML(v) { noPmHtml = String(v); },
    get innerHTML() { return noPmHtml; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  const noPmWindow = Object.assign({}, window, { globalShellMode: { currentMode: 'deployed' } });
  const noPmSandbox = { window: noPmWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(noPmSandbox);
  vm.runInContext(source, noPmSandbox);
  noPmSandbox.window.mountHydrationTrackerFull(noPmSlot, {});
  // Assert on the RENDERED element, not the class name: the injected <style>
  // block always carries the .htfp-packmath / .htfp-pm-* CSS rules.
  assert(noPmHtml.indexOf('data-results="true"') !== -1,
    'precondition: the trip card rendered its results');
  assert(noPmHtml.indexOf('class="htfp-packmath"') === -1,
    'mount: with no PackingMath the section is absent (no empty figures)');
})();

// ── Per person, pets, and the trip's real length ────────────────────
// The trip's length is now a real input (a 4-day draft is four days of demand,
// not one 12h outing), a party sees what EACH head needs, and the animals get
// their own line AND their own pack rows under Companion — while the people's
// water row stays the people's, so the animal's share is not carried twice.
(function perPersonPetsAndTripDays() {
  assert(source.indexOf('_memberBreakdownHtml(result)') !== -1,
    'the results card renders the per-member block');
  assert(source.indexOf('splitConsumables(eff).humanWaterL') !== -1 &&
    source.indexOf('splitConsumables(eff).humanFoodKg') !== -1 &&
    source.indexOf('var splitBase = splitConsumables(base)') !== -1,
    'the MANUAL steppers read and write the HUMAN share, not the aggregate');
  assert(source.indexOf('widget.hydration.tripDaysPill') !== -1,
    'a multi-day trip states its length in days');

  function makeStore(entries) {
    const store = {};
    for (const k in entries) store[k] = String(entries[k]);
    return {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      _store: store,
    };
  }

  // Mount the planner in the ACTIVE TRIP with a real designer draft, so the
  // draft's days (and any participants it carries) are what the card plans.
  function mountTrip(draft, extraStore) {
    const entries = Object.assign({ td_shell_designer_draft: JSON.stringify(draft) }, extraStore || {});
    const w = Object.assign({}, window, {
      globalShellMode: { currentMode: 'deployed' },
      // gearManager → the pack rows exist at all; adventureTeam → the crew list
      // (which is where a "partner" pet comes from).
      globalIsPluginEnabled: (id) => id === 'gearManager' || id === 'adventureTeam',
      globalShowToast: function () {},
      globalUpdateTripUI: function () {},
      localStorage: makeStore(entries),
    });
    const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    let html = '';
    const slot = {
      set innerHTML(v) { html = String(v); },
      get innerHTML() { return html; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      __htfpCleanup: null,
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return { html: html, store: w.localStorage._store };
  }

  // A SOLO four-day trip: the card states the trip's length (not the 12h day
  // window), it plans four days of demand, and it adds no per-person noise.
  const solo = mountTrip({ activity: 'hike', durationDays: 4 });
  assert(solo.html.indexOf('htfp-ctx-pill">4 days<') !== -1,
    'the card states the trip length in days');
  assert(solo.html.indexOf('>12h<') === -1,
    'and never presents the 12h day window as the trip length');
  assert(solo.html.indexOf('class="htfp-breakdown"') === -1,
    'a solo trip shows no per-member block (the totals describe it fully)');
  assert(solo.html.indexOf('htfp-total-value">14.7L<') !== -1,
    'four days is four days of water (14.7L), not one day\'s — the total on the card is '
    + (/htfp-total-value">([^<]*)</.exec(solo.html) || [])[1]);

  // A trip with a PET: the animal gets its own line, and its own pack rows —
  // while the people's water row stays the people's share.
  const withPet = mountTrip({
    activity: 'hike', durationDays: 3,
    participants: [{ id: 'milo', name: 'Milo', type: 'pet', weight: 30, selected: true, icon: '🐾' }],
  });
  assert(withPet.html.indexOf('class="htfp-breakdown"') !== -1,
    'a party (people + animal) shows the per-member block');
  assert(withPet.html.indexOf('🐾 Milo') !== -1,
    'and the block names the animal on its own line');
  assert(/htfp-pmbr-val">\d+\.\d L · [\d,]+ kcal</.test(withPet.html),
    'each line states that member\'s own litres and kcal');
  assert(withPet.html.indexOf('htfp-pmbr-name">🧍 You') !== -1,
    'and the person appears beside it');
  // The pack: the human row is the humans' water (unchanged by the animal), the
  // animal contributes its OWN rows, and they land in the checklist under
  // Companion — not folded into the people's numbers.
  assert(withPet.html.indexOf('Water Carry 10.7L') !== -1,
    'Water Carry stays the PEOPLE\'S share (10.7L), not people + animal');
  assert(withPet.html.indexOf('Pet Water ') !== -1 && withPet.html.indexOf('Pet Food ') !== -1,
    'the animal has its own pack rows');
  const checklistKeys = Object.keys(JSON.parse(withPet.store['td_gear_checklist'] || '{}'));
  assert(checklistKeys.some((k) => k.indexOf('Pet Water ') === 0) &&
    checklistKeys.some((k) => k.indexOf('Pet Food ') === 0),
    'and they are written into the live checklist (got ' + JSON.stringify(checklistKeys) + ')');
  assert(checklistKeys.some((k) => k.indexOf('Water Carry ') === 0),
    'beside the people\'s rows');

  // A DAY HIKE is untouched by all of this: 8h, one day, and no per-member block.
  const dayHike = mountTrip({ activity: 'hike', durationDays: 1 });
  assert(dayHike.html.indexOf('htfp-ctx-pill">8h<') !== -1,
    'a day hike still states its hours');
  assert(dayHike.html.indexOf('htfp-total-value">2.7L<') !== -1,
    'and its numbers are the planner-parity ones (2.7L)');

  // ── The OPTIONAL per-member stats refine that member's line ──────────────
  // Height + age + sex on a person, a life stage on a dog, both stored on the
  // crew record the Crew editor owns. Two members of the SAME weight are the
  // honest test: without the refinement they are interchangeable, and with it
  // they are not.
  function memberKcal(html, name) {
    const m = new RegExp('htfp-pmbr-name">[^<]*' + name + '</span><span class="htfp-pmbr-val">[\\d.]+ L · ([\\d,]+) kcal').exec(html);
    return m ? Number(m[1].replace(/,/g, '')) : null;
  }

  const refinedParty = mountTrip({
    activity: 'hike', durationDays: 3,
    participants: [
      { id: 'ada', name: 'Ada', type: 'person', weight: 80, selected: true, height: 160, age: 45, sex: 'female' },
      { id: 'bo', name: 'Bo', type: 'person', weight: 80, selected: true },
      { id: 'rex', name: 'Rex', type: 'pet', weight: 25, selected: true, lifeStage: 'puppy', icon: '🐾' },
      { id: 'bud', name: 'Bud', type: 'pet', weight: 25, selected: true, icon: '🐾' },
    ],
  });
  const ada = memberKcal(refinedParty.html, 'Ada');
  const bo = memberKcal(refinedParty.html, 'Bo');
  const rex = memberKcal(refinedParty.html, 'Rex');
  const bud = memberKcal(refinedParty.html, 'Bud');
  assert(ada !== null && bo !== null && rex !== null && bud !== null,
    'all four crew members render their own line (got ' + [ada, bo, rex, bud].join('/') + ')');
  assert(ada < bo,
    'a member who stated height/age/sex rests lower than one who did not, at equal weight (' + ada + ' < ' + bo + ')');
  assert(rex > bud,
    'a puppy rests higher than the same-weight dog with no stated life stage (' + rex + ' > ' + bud + ')');

  // The refinement moves CALORIES only. The very same party, planned once with
  // Ada's stature on her crew record and once without it: identical water
  // total, and her own line is the one that moved.
  const twoPeople = {
    activity: 'hike', durationDays: 3,
    participants: [{ id: 'ada', name: 'Ada', type: 'person', weight: 80, selected: true }, { id: 'bo', name: 'Bo', type: 'person', weight: 80, selected: true }],
  };
  const statureless = mountTrip(twoPeople);
  const withStature = mountTrip(Object.assign({}, twoPeople, {
    participants: [
      { id: 'ada', name: 'Ada', type: 'person', weight: 80, selected: true, height: 160, age: 45, sex: 'female' },
      { id: 'bo', name: 'Bo', type: 'person', weight: 80, selected: true },
    ],
  }));
  const total = (html) => (/htfp-total-value">([\\d.]+)L</.exec(html) || [])[1];
  assert(total(withStature.html) === total(statureless.html),
    'the refinement never moves water (' + total(withStature.html) + ' both ways)');
  assert(memberKcal(withStature.html, 'Ada') < memberKcal(statureless.html, 'Ada'),
    'but Ada\'s own calorie line drops once she states her stature ('
    + memberKcal(statureless.html, 'Ada') + ' → ' + memberKcal(withStature.html, 'Ada') + ')');
  assert(memberKcal(withStature.html, 'Bo') === memberKcal(statureless.html, 'Bo'),
    'and the member who stated nothing is untouched');

  // ── The crew RECORD is where a member's stats come from ──────────────────
  // …and that mapping is the SERVICE's: the panel is the ONE crew editor now
  // (the widget's dashboard crew block left with its simulator), so ticking a
  // member and watching the estimate refine is driven in
  // HydrationScenario.tests.js — resolveTripParticipants over the crew stores,
  // with the stature / life-stage refinement pinned there. What this
  // surface still owns is the DRAFT's own participants, asserted above.
})();


// ── The carry-limit plan, end to end: store → scenario → rendered block ──────
// User request: "we need a limit of how much liters of water and kg of food the
// user can carry at once … maybe some integration with the trip dialer or
// waypoint widget so the user knows that needs to get more water". The stops the
// user tags on the route card ARE the plan's legs, and a leg that breaks the
// carry limit now names the stop it ends at. This drives the real store, the
// real route bridge and the real widget, because the naming is the point — a
// hand-built result would prove nothing about that path.
(function resupplyPlanNamesTheStopsItUses() {
  const waypointSource = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'js', 'waypoint-checkins.mjs'), 'utf8');
  // A 4-day high-intensity hike: the trip is FOUR days (the draft's own
  // length — the overnight tag no longer collapses it to two), split in half by
  // the tagged stop, so each 2-day leg exceeds the 3 L / 1.5 kg carry limit.
  const draft = { origin: 'Sierra', activity: 'hike', intensity: 'high', durationDays: 4, durationSource: 'overnight' };
  function mountWith(storage) {
    const win = Object.assign({}, window, {
      globalShellMode: { currentMode: 'deployed' },
      localStorage: { getItem: (k) => (k in storage ? storage[k] : null) },
      // The route the stops sit on, resolved through the SAME bridge the route
      // card uses: 20 km long, with the tagged stop exactly halfway.
      RouteUiHelpers: {
        resolveActiveRoute: () => ({ waypoints: [
          { id: 'wp-1', name: 'Trailhead' },
          { id: 'wp-2', name: 'Fuente de los Navarros' },
          { id: 'wp-3', name: 'Refugio' }
        ] }),
        activeRouteKey: () => 'default',
        computeRouteStats: () => ({ legs: [0, 10, 20] })
      },
      CustomEvent: function () {},
      dispatchEvent: function () {},
      addEventListener: function () {}
    });
    const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, Date };
    vm.createContext(sb);
    vm.runInContext(waypointSource, sb);  // attaches window.WaypointCheckins
    vm.runInContext(source, sb);          // the widget, with the service inlined
    // A local slot stub: the fixture above declares its own inside a closure.
    let markup = '';
    const slot = {
      set innerHTML(v) { markup = String(v); },
      get innerHTML() { return markup; },
      addEventListener() {}, removeEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
      __htfpCleanup: null
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return slot.innerHTML;
  }

  const tagged = mountWith({
    'td_shell_mode': 'deployed',
    'td_shell_designer_draft': JSON.stringify(draft),
    'td_resupply_stops': JSON.stringify([{ routeKey: 'default', wpId: 'wp-2' }])
  });
  assert(tagged.indexOf('htfp-resupply') !== -1,
    'a trip whose leg exceeds the carry limit renders the resupply block');
  // The caps are BARS (user request: "use the progress bars to indicate the
  // limits as well"), so the block states the shortfall and the bar states the
  // 3 L / 1.5 kg they are measured against — one fact, one home.
  assert(tagged.indexOf('htfp-limits') !== -1,
    'the carry limits are drawn as bars on every plan');
  assert(/data-htfp-limit="water"/.test(tagged) && /data-htfp-limit="food"/.test(tagged),
    'one bar per cap');
  assert(tagged.indexOf('/ 3 L') !== -1 && tagged.indexOf('/ 1.5 kg') !== -1,
    'each bar states the heaviest leg against its cap');
  assert(tagged.indexOf('carry limit 3L') === -1,
    'and the block no longer repeats the cap as a sentence');
  const legLine = (tagged.match(/Leg 1[^<]*/) || [''])[0];
  assert(/Leg 1 \(2d\) \u2014 gather [\d.]+L water(?: \u00b7 [\d.]+kg food)? before Fuente de los Navarros/.test(legLine),
    'the leg that ends at the tagged stop NAMES it (got "' + legLine + '")');
  assert(tagged.indexOf('restock at Fuente de los Navarros') !== -1,
    'the note states the plan is built from the user\'s own tagged stops');
  assert(tagged.indexOf('Tag your resupply stops on the trip route card') === -1,
    'rather than asking for tags that already exist');

  // No tags: the plan is the app's derived split, it names no place, and it says
  // so — the difference the copy must never blur.
  const derived = mountWith({
    'td_shell_mode': 'deployed',
    'td_shell_designer_draft': JSON.stringify(draft)
  });
  assert(derived.indexOf('Tag your resupply stops on the trip route card') !== -1,
    'an untagged trip is asked for stops instead');
  assert(!/Leg 1[^<]*before/.test(derived),
    'and no leg names a stop that does not exist');
})();

// ── The food card states the plan's PROGRESS, not just its requirement ──────
// The card used to name only what the trip NEEDS ("3,240 kcal and 1.8 kg to
// cover"), so a trip whose meals were all picked and shopped looked identical to
// an empty one. The progress numbers are MealPlanBrief's — the panel's planner
// over the same picks — and they are measured against THIS result's scenario, so
// the card and the panel's coverage bar cannot disagree.
(function () {
  function mountMeals(lib, planner) {
    const w = Object.assign({}, window, {
      globalShellMode: { currentMode: 'deployed' },
      globalIsPluginEnabled: () => false,
      globalShowToast: function () {},
      globalUpdateTripUI: function () {},
      localStorage: { getItem: () => null, setItem: () => {} },
      MealLibrary: lib,
      MealPlanner: planner
    });
    const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    sb.window.MealLibrary = sb.MealLibrary;
    let markup = '';
    const slot = {
      set innerHTML(v) { markup = String(v); },
      get innerHTML() { return markup; },
      addEventListener() {}, removeEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
      __htfpCleanup: null
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return markup;
  }

  const planned = mountMeals(
    {
      surfaceTripKey() { return 'trip:1'; },
      getSelection() { return { u_1: 1 }; },
      listLibrary() { return [{ id: 'u_1', slot: 'breakfast', kcal: 400, grams: 150 }]; }
    },
    {
      deriveMealPlan() {
        return { days: 1, kcalPerDay: 2000, chosen: { count: 4, kcalPerDay: 1500, coverage: 0.75 } };
      }
    }
  );
  assert(planned.indexOf('4 servings · 75% of the day') !== -1,
    'the meal card states the planner’s servings and coverage, in the ONE shared sentence');
  assert(planned.indexOf('of food to cover') === -1,
    'and does NOT restate the estimate’s own kcal/kg (the duplicate B.5 removed)');

  const unplanned = mountMeals(
    {
      surfaceTripKey() { return 'trip:1'; },
      getSelection() { return {}; },
      listLibrary() { return [{ id: 'u_1', slot: 'breakfast', kcal: 400, grams: 150 }]; }
    },
    {
      deriveMealPlan() {
        return { days: 1, kcalPerDay: 2000, chosen: { count: 0, kcalPerDay: 0, coverage: 0 } };
      }
    }
  );
  assert(unplanned.indexOf('servings ·') === -1,
    'no picks → no progress claim');
  assert(unplanned.indexOf('No meals picked yet') !== -1,
    'and the empty plan says so plainly, like the compact card');

  // Without the meal seams the card must not invent progress.
  const bare = mountMeals(undefined, undefined);
  assert(bare.indexOf('servings ·') === -1, 'no store/planner → no progress claim');
  assert(bare.indexOf('Plan the meals this trip needs') !== -1,
    'and the doorway keeps the one action it is for');
})();

// ── On-trip consumption: day first, then the list, with emoji and a hit area ──
// User request: put `htfp-consume-date-nav` BEFORE `htfp-consumption`, improve
// it, give the rows the right emojis and make the list clickable. All four are
// markup facts, so they are asserted on a real deployed-mode mount — and the
// day label / totals are the TRIP's, not the "Day 1 of 1" placeholder the block
// used to print whatever the trip's length.
(function theOnTripConsumptionListIsADay() {
  const today = new Date();
  const todayISO = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  const meal = { id: 'u_con', slot: 'breakfast', kind: 'cold', kcal: 500, grams: 200, icon: '🥛', userOwned: true, en: { name: 'Chia pudding' }, es: {} };
  const stored = {
    td_shell_designer_draft: JSON.stringify({ startDate: todayISO + 'T06:00', durationDays: 3, activity: 'hike', intensity: 'mod' }),
    td_meal_library: JSON.stringify({ version: 1, meals: [meal], favorites: {}, selection: {}, pantry: {}, shopping: {}, days: {} })
  };
  function mountWith(consumed) {
    const win = Object.assign({}, window, {
      globalShellMode: { currentMode: 'deployed' },
      __consumeState: consumed || {},
      localStorage: { getItem: (k) => (stored[k] != null ? stored[k] : null), setItem: () => {}, removeItem: () => {} },
      MealLibrary: null,
    });
    const sb = { window: win, console, isFinite, isNaN, Math, String, Number, Object, Array };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    let html = '';
    const slot = {
      set innerHTML(v) { html = String(v); },
      get innerHTML() { return html; },
      addEventListener() {}, removeEventListener() {},
      querySelector() { return null; }, querySelectorAll() { return []; },
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return { html: slot.innerHTML, win: sb.window };
  }

  const first = mountWith({});
  const html = first.html;
  assert(html.indexOf('htfp-consume-block') !== -1,
    'the on-trip card renders its consumption block');
  assert(html.indexOf('htfp-consume-date-nav') < html.indexOf('class="htfp-consumption"'),
    'the date nav comes BEFORE the list (user request)');
  assert(html.indexOf('Day 1 of 3') !== -1,
    'the day chip states the trip’s own day, not a hardcoded "Day 1 of 1"');
  assert(html.indexOf('0 of 4 items consumed today') !== -1 || /0 of \d+ items consumed today/.test(html),
    'the totals count the day’s items (got ' + ((html.match(/\d+ of \d+ items consumed today/) || ['none'])[0]) + ')');
  assert(/class="htfp-consume-arrow" data-htfp-consume-date="prev"/.test(html)
    && /data-htfp-consume-date="next"/.test(html),
    'and the nav is a prev/next pair of real buttons');
  // Emojis: the water row wears 💧, not a ☐/☑ glyph in front of the name.
  assert(/data-htfp-consume="item:Water Carry[^"]*"[\s\S]{0,220}?htfp-consume-ico" aria-hidden="true">💧/.test(html),
    'a water row wears the water emoji');
  assert(/htfp-consume-ico" aria-hidden="true">🥫/.test(html) || html.indexOf('Food Rations') === -1,
    'a food row wears the ration emoji (or there is no ration row)');
  assert(/htfp-consume-ico" aria-hidden="true">⚡/.test(html) || html.indexOf('Electrolyte') === -1,
    'an electrolyte row wears the bolt');
  assert(html.indexOf('☐') === -1 && html.indexOf('☑') === -1,
    'the ☐/☑ stand-ins are gone — the row has a picture and a state, not a box');
  // Clickable: every row is a button carrying the item key the delegated
  // handler reads, and it spans the row.
  assert(/<button type="button" class="htfp-consume-toggle" data-htfp-consume="item:/.test(html),
    'each row is a button that spans the line');
  assert(/\.htfp-consume-toggle\{[^}]*width:100%/.test(html),
    'and the button is full width, so the whole row is the target');

  // A logged item renders done, with its state word and a group count.
  const rows = html.match(/data-htfp-consume="item:([^"]+)"/g) || [];
  const firstName = rows.length ? rows[0].replace(/.*item:/, '').replace(/"$/, '') : null;
  assert(firstName !== null, 'the block lists at least one item');
  const second = mountWith({ [todayISO]: { [firstName]: true } });
  assert(/class="htfp-consumption-item is-done" data-htfp-consume-item="/.test(second.html),
    'a logged row is marked done');
  assert(/htfp-consume-group-count"><b>1<\/b>/.test(second.html),
    'and its category header counts it (1 of n)');
})();

console.log('HydrationTrackerFullWidget tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
