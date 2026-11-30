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
  // Half-hour precision (2026-11-19): the floor is 30 minutes, not a whole
  // hour, so a short run is not planned as an hour of effort.
  assert(short.scenario.duration === 0.5, 'duration clamps to a half-hour minimum');
  // THE WINDOW IS A CALENDAR DAY, NOT A 12-HOUR DAY (resolved 2026-11-20):
  // `HydrationScenario.normalizeScenario` already bounds an outing at 24h and
  // `HydrationScenario.tests.js` pins that ("a 56h input clamps to the 24h
  // window"), while this assertion demanded 12 AND explicitly rejected 24 —
  // the same planner stating two maxima. 24 is the correct one: the WALKING
  // hours inside the window are capped separately by the config
  // (`dayWindowActiveMaxHrs`, 10), so a long window carries its rest instead of
  // becoming a 24h hike.
  assert(long.scenario.duration === 24,
    'duration clamps to the 24h day window (got ' + long.scenario.duration + ')');
  assert(long.scenario.duration > 0 && long.scenario.duration <= 24,
    'and no window longer than a day is ever presented');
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
  assert(source.indexOf('_inActiveTrip() ? _mountTripBody(slotEl, props) : _mountDashboardBody(slotEl, props)') !== -1
    || source.indexOf('_mountTripBody(slotEl, props) : _mountDashboardBody(slotEl, props)') !== -1,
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

  // A ROUTE-PRICED trip states both the effort and its source (user request
  // 2026-11-19): 15.1 km at the run pace is 1.5h, and the chip says the
  // estimate came from the route, not the 8h window it sits in.
  const routeWindow = Object.assign({}, window, {
    globalShellMode: { currentMode: 'deployed' },
    RouteUiHelpers: {
      resolveActiveRoute: () => null,
      estimateRouteDurationSec: (route) => ({
        sec: Math.round(((Number(route && route.distance) || 0) / 9) * 3600), source: 'pace',
      }),
    },
    localStorage: {
      getItem: (k) => (k === 'td_shell_designer_draft'
        ? JSON.stringify({ origin: 'Sierra', activity: 'run', durationDays: 1, distance: 15.1 })
        : null),
    },
  });
  const routeSandbox = { window: routeWindow, console, isFinite, isNaN, Math, String, Number, Object, Array };
  vm.createContext(routeSandbox);
  vm.runInContext(source, routeSandbox);
  const routeSlot = makeSlot();
  routeSandbox.window.mountHydrationTrackerFull(routeSlot, {});
  const routePills = (routeSlot.innerHTML.match(/htfp-ctx-pill">[^<]*</g) || []).join('|');
  assert(routeSlot.innerHTML.indexOf('Route time · 15.1 km') !== -1,
    'active trip: a route-priced estimate names the route it was priced from (pills: ' + routePills + ')');
  assert(routeSlot.innerHTML.indexOf('htfp-ctx-pill">1.5h<') !== -1,
    'active trip: and states the half-hour moving time, not the 8h window (pills: ' + routePills + ')');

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

// ── A resume re-inits the card in the ACTIVE TRIP body (user request
// 2026-11-30: "when we resume the trip we initiate correctly the hydration and
// simulator active trip mode"). The body is chosen from the shell's mode at
// mount, and the dashboard's own mount normalises the workspace to 'dashboard'
// — so a card composed during that first paint kept the SIMULATOR's meal plan
// inside a running trip until something unrelated re-mounted it. The card now
// follows the shell's mode flip instead of freezing the one it first saw.
(function resumeRecomposesTheActiveTripBody() {
  const listeners = [];
  const shell = {
    currentMode: 'dashboard',
    onChange(cb) { listeners.push(cb); return function () { const i = listeners.indexOf(cb); if (i !== -1) listeners.splice(i, 1); }; },
    flip(mode) { shell.currentMode = mode; listeners.slice().forEach(function (cb) { cb(mode); }); },
  };
  const w = Object.assign({}, window, {
    globalShellMode: shell,
    globalIsPluginEnabled: () => true,
    globalShowToast: function () {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
  vm.createContext(sb);
  vm.runInContext(source, sb);
  let html = '';
  const slot = {
    set innerHTML(v) { html = String(v); },
    get innerHTML() { return html; },
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    __htfpCleanup: null,
  };
  sb.window.mountHydrationTrackerFull(slot, {});
  assert(html.indexOf('data-htfp-meals-panel') !== -1,
    'precondition: the dashboard paint composes the simulator body (the meal planner door)');
  assert(html.indexOf('data-results="true"') === -1,
    'precondition: and not the active-trip body');
  assert(listeners.length === 1, 'the card follows the shell mode (one subscription, got ' + listeners.length + ')');

  shell.flip('deployed');
  assert(html.indexOf('data-results="true"') !== -1,
    'a resume re-composes the ACTIVE TRIP body without an unrelated remount');
  assert(html.indexOf('data-htfp-meals-panel') === -1,
    'and the simulator body is gone');
  assert(listeners.length === 1,
    'the re-composition re-arms ONE subscription instead of accumulating them (got ' + listeners.length + ')');

  shell.flip('dashboard');
  assert(html.indexOf('data-htfp-meals-panel') !== -1,
    'returning to the dashboard brings the meal plan back');

  // A torn-down card ignores the flip: the rail reuses one element for every
  // panel, so re-mounting a dead slot would paint over whoever owns it now.
  sb.window.unmountHydrationTrackerFull(slot);
  assert(html === '', 'precondition: unmount cleared the slot');
  assert(listeners.length === 0, 'and released the mode subscription');
  shell.flip('deployed');
  assert(html === '', 'a mode flip after unmount never repaints the slot');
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
  assert(planned.html.indexOf('class="htfp-dash-stat htfp-dash-stat--sky"><span class="ico" aria-hidden="true">') !== -1 &&
    /htfp-dash-stat--amber/.test(planned.html) && /htfp-dash-stat--green/.test(planned.html),
    'the stat tiles carry an icon and their own accent, so “Favourites” is not a bare number');
  // A zero beside an empty section says nothing twice: only a real count gets
  // the pill, while the populated card still states 1 (above) in the shop row.
  assert(empty.html.indexOf('<span class="htfp-dash-sec-count">') === -1,
    'empty sections drop their redundant zero count pill');
  assert(/\.htfp-dash-stat \.ico\{[^}]*width:24px;height:24px/.test(source) &&
    /\.htfp-dash-cta\{[^}]*linear-gradient\(180deg,rgba\(251,191,36/.test(source) &&
    /\.htfp-dash-empty\{[^}]*border:1px dashed/.test(source),
    'stat icons share one chip, the door has depth, and empty states read as placeholders');
  // The My meals tile is a FIXED icon slot, and U+1F37D is Emoji_Presentation=No:
  // at 12px the platform can answer with the text glyph or a boxed code (user
  // report: the plate in that tile). It paints the shared svgMeal drawing, the
  // same mark the planner's Meals stage wears, with the emoji only as the
  // fallback for a surface that never loaded the UiKit registry.
  assert(/htfp-dash-stat[^\n]*UL_ICONS[^\n]*svgMeal/.test(source),
    'the My meals stat paints the shared meal SVG, not the plate glyph');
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

// ── The card's door belongs to the SHEET when the sheet offers a strip ──────
// The sheet's footer (`.rail-sheet-foot`) is a SIBLING below the scrollable
// body, so a control there never scrolls away. The card's one action — "Open
// the meal planner" — used to close the body, which put it under a long
// shopping list (user request: move it to the footer). The strip is the
// SHELL's, so the card writes INTO the element it is handed, on every repaint,
// and takes the door back when it is torn down. A host without a strip (unit
// harness, pre-rendered page) still gets the door at the end of the body.
(function dashboardDoorLivesInTheSheetFooter() {
  const doc = {
    version: 1,
    meals: [{
      id: 'u_1', slot: 'dinner', kind: 'cold', kcal: 700, grams: 160, temps: [], tags: [],
      en: { name: 'My noodles', desc: '', ingredients: ['120 g noodles'], steps: [] },
    }],
    favorites: {}, selection: {}, pantry: {}, extras: {},
  };

  function mount(opts) {
    opts = opts || {};
    const opened = [];
    const winListeners = {};
    const w = Object.assign({}, window, {
      localStorage: {
        getItem: (k) => (k === 'td_meal_library' ? JSON.stringify(doc) : null),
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
    let footHtml = '';
    const footListeners = {};
    const foot = {
      set innerHTML(v) { footHtml = String(v); },
      get innerHTML() { return footHtml; },
      addEventListener(type, fn) { footListeners[type] = fn; },
      removeEventListener(type) { delete footListeners[type]; },
    };
    const props = opts.foot === false ? {} : { footerEl: foot };
    sb.window.mountHydrationTrackerFull(slot, props);
    const doorClick = (type, fn) => fn({
      target: { closest: (sel) => (sel === '[data-htfp-meals-panel]' ? {} : null) },
      stopPropagation() {},
    });
    return {
      get html() { return markup; },
      get footHtml() { return footHtml; },
      get footWired() { return typeof footListeners.click === 'function'; },
      opened,
      clickBody() { if (listeners.click) doorClick('click', listeners.click); },
      announce() { if (winListeners['td:meals-changed']) winListeners['td:meals-changed']({}); },
      cleanup() { if (typeof slot.__htfpCleanup === 'function') slot.__htfpCleanup(); },
    };
  }

  // The door closes the CARD'S OWN BODY, directly under the sections it opens
  // (user request: "move this just below the .htfp-dash-sec"). It used to be
  // handed to the sheet's footer strip, which put it in the chrome instead of
  // under the rows it is a door to.
  const sheet = mount();
  assert(/<\/details><button type="button" class="htfp-dash-cta"/.test(sheet.html),
    'the door renders at the end of the body, immediately after the sections (got '
      + sheet.html.slice(-420) + ')');
  assert(sheet.html.indexOf('Open the meal planner') !== -1,
    'labelled for where it goes');
  assert(sheet.footHtml === '', 'and the sheet strip is left to the shell');
  assert(!sheet.footWired, 'with no listener bound to a strip this card does not use');
  assert(/\.htfp-dash-cta\{/.test(sheet.html),
    'the rule that paints the door still ships with the card');

  sheet.clickBody();
  assert(sheet.opened[0] === 'hydration-and-nutrition',
    'a press opens the planner (got ' + JSON.stringify(sheet.opened) + ')');

  // A store write repaints the body, door included — it is part of that string.
  sheet.announce();
  assert(sheet.html.indexOf('data-htfp-meals-panel') !== -1 && sheet.footHtml === '',
    'a repaint keeps the door in the body and out of the strip');

  // Teardown leaves the shell's strip alone: this card never filled it.
  sheet.cleanup();
  assert(sheet.footHtml === '', 'teardown never writes to a strip it did not fill');

  // No strip on the host (the unit harness, a pre-rendered page) → same door,
  // same place.
  const noStrip = mount({ foot: false });
  assert(noStrip.html.indexOf('data-htfp-meals-panel') !== -1,
    'a host without a strip gets the same door in the same place');
  assert(noStrip.footHtml === '', 'and nothing is written to a strip it does not have');
})();
// User request: Gear Pack sync is a TWO-WAY component. The strip in the
// ACTIVE TRIP (gearManager enabled) keeps the derived consumables (Water
// Carry / Food Rations / Electrolyte Tabs) in the LIVE checklist: AUTO mode
// syncs them automatically as UNPACKED rows (never auto-packing anything),
// MANUAL mode exposes adjust steppers + an Add CTA. Pack mutations announce
// td:gear-closet-changed (GearPackCore._writeChecklist) and the planner
// re-reads the checklist live. Mount-level contract with the slot mock.
(function packSyncIsThePlannerSCard() {
  // User request: the widget's whole "Gear Pack sync" block is gone - the
  // checklist's rows, its AUTO/MANUAL switch and its bulk writes are the meal
  // planner's subject, and this card states the estimate.
  // `widgetSource` (this file's own text), not `source`: the harness inlines
  // GearPackCore, whose comments still name the strip this card used to draw.
  assert(widgetSource.indexOf('_packStatusHtml') === -1 &&
    widgetSource.indexOf('htfp-pack-sync') === -1 &&
    widgetSource.indexOf('data-htfp-pack-mode') === -1 &&
    widgetSource.indexOf('data-htfp-pack-add') === -1 &&
    widgetSource.indexOf('data-htfp-open-gear') === -1 &&
    widgetSource.indexOf('data-htfp-adj-dir') === -1,
    'the card draws no pack-sync strip and keeps none of its controls');

  // What STAYS is behaviour, not chrome: AUTO still writes the plan's derived
  // rows into the live checklist, through the shared derivation and the pack's
  // own writer.
  assert(source.indexOf('deriveHydrationRows') !== -1 &&
    source.indexOf('_syncDerivedRowsToChecklist') !== -1 &&
    source.indexOf('_readGearChecklist') !== -1 &&
    source.indexOf("_writeGearChecklist(map)") !== -1,
    'the AUTO sync keeps its two-way contract with the live checklist');
  assert(source.indexOf('_readPackMode') !== -1 &&
    source.indexOf('htfp_pack_mode') !== -1,
    'and still reads the AUTO/MANUAL mode from its owner (htfp_pack_mode)');

  // The rendered card carries no strip, in any surface the body mounts on.
  function store(seed) {
    const map = Object.assign({}, seed || {});
    return {
      getItem(k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
      setItem(k, v) { map[k] = String(v); },
      removeItem(k) { delete map[k]; },
    };
  }
  const surfaces = [
    ['deployed', { globalShellMode: { currentMode: 'deployed' }, globalIsPluginEnabled: () => true }],
    ['dashboard', { globalIsPluginEnabled: (id) => id === 'gearManager' }],
  ];
  surfaces.forEach(function (pair) {
    const w = Object.assign({}, window, pair[1], {
      globalShowToast: function () {},
      globalUpdateTripUI: function () {},
      localStorage: store({}),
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
    assert(html.indexOf('htfp-pack-sync') === -1,
      pair[0] + ': the rendered card carries no pack-sync strip');
  });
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
  // A DISCLOSURE, NOT A SECTION (user request 2026-11-20: "simplify this and
  // only show the important things"): the estimates are one tap away behind a
  // native <details>, so the card's flow ends at its action.
  assert(pmHtml.indexOf('class="htfp-more"') !== -1
    && pmHtml.indexOf('🧺 Packing math</span>') !== -1
    && pmHtml.indexOf('>estimates</span>') !== -1,
  'mount: the packing math is a collapsed disclosure, labelled and marked as estimates');
  // The food figure must follow the heuristic the card printed its kcal
  // target under (125 kcal per 100 g packed → 0.8 g/kcal), computed here from
  // the kcal the CARD rendered, not from the module under test.
  // The number now carries its unit (`3,550 kcal`), so the reading stops at the
  // digits rather than at the tag.
  const kcalMatch = /data-htfp-kcal="([\d,]+)"/.exec(pmHtml);
  const kcal = kcalMatch ? Number(kcalMatch[1].replace(/,/g, '')) : 0;
  const foodGrams = Math.round(kcal * 0.8);
  assert(kcal > 0 && foodGrams < 1000 &&
    pmHtml.indexOf('htfp-pm-val">' + foodGrams + ' g</div><div class="htfp-pm-lbl">Food (packed)<') !== -1,
    'mount: food weight follows the packed-density heuristic (' + foodGrams + ' g for ' + kcal + ' kcal)');
  // ONE kcal figure in the estimate: the tile and the nutrition row printed the
  // same number in two boxes, which taught the reader to check whether they
  // agreed (user: "can we remove duplicated info?").
  assert((pmHtml.match(/data-htfp-kcal="/g) || []).length === 1,
    'mount: the kcal total is stated once, in its own tile');
  assert(/htfp-stat-label">kcal</.test(pmHtml) && pmHtml.indexOf('protein') === -1,
    'mount: the kcal tile states its unit and no invented protein');
  // The nutrition row (icon + progress bar + a third copy of the number) is gone.
  assert(pmHtml.indexOf('class="htfp-fuel"') === -1,
    'mount: no nutrition-load row survives the simplification');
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

// ── The meals door is actually wired ───────────────────────────────
// User report 2026-11-20: "fix the open meal planner that it doesn't seem to do
// anything that CTA". The trip card rendered `data-htfp-meals-open` with NO
// handler — every other control on that body is delegated from one listener on
// the slot, and this one was simply missing.
(function mealsDoorWiring() {
  assert(/\[data-htfp-meals-open\]/.test(source),
    'the trip card delegates a handler for its meal-planner button');
  assert(/_mountTripBody[\s\S]*?\[data-htfp-meals-open\][\s\S]{0,500}openMealsPanel\(\)/.test(source),
    'and the handler is the shared meal-plan doorway, not a second panel lookup');
  assert(source.indexOf("data-htfp-meals-open" ) !== -1 &&
    source.indexOf("data-htfp-meals-panel") !== -1,
  'both modes reach the planner through their own hook');
})();

// ── Per person, pets, and the trip's real length ────────────────────
// The trip's length is now a real input (a 4-day draft is four days of demand,
// not one 12h outing), a party sees what EACH head needs, and the animals get
// their own line AND their own pack rows under Companion — while the people's
// water row stays the people's, so the animal's share is not carried twice.
(function perPersonPetsAndTripDays() {
  assert(source.indexOf('_memberBreakdownHtml(result)') !== -1,
    'the results card renders the per-member block');
  // The people's row stays the people's (the animals' water and food are their
  // own lines and their own pack rows), read from the ONE split. The card no
  // longer carries steppers: the split still reaches the checklist through the
  // derived rows the AUTO sync writes.
  assert(source.indexOf('_syncDerivedRowsToChecklist') !== -1 &&
    source.indexOf('deriveHydrationRows') !== -1 &&
    widgetSource.indexOf('data-htfp-adj-dir') === -1,
    'the human/pet split reaches the checklist through the derived rows, not steppers');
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

  // One card, one statement per fact (user request: "simplify this, remove
  // duplications"). The water total is the HEAD's number; the meter that drew
  // the same 53% the carry-limit bar draws is gone, and so is the per-day
  // consumption table that repeated the list's items with dates on top.
  assert(solo.html.indexOf('htfp-meter') === -1 && solo.html.indexOf('htfp-water-pct') === -1,
    'the card draws no second water bar — the carry-limit bar owns that proportion');
  assert(solo.html.indexOf('htfp-consumption-table') === -1 &&
    solo.html.indexOf('htfp-cell-not-consumed') === -1,
    'and no per-day summary table under the day\'s own consumption list');
  assert(solo.html.indexOf('data-htfp-limit="water"') !== -1,
    'while the limit bar still states the demand against its cap');
  // The food estimate has ONE home too. It used to be a tile ("0.48 kg — Food
  // to pack") directly above a bar stating the same 0.48 against its cap.
  assert(solo.html.indexOf('htfp-stat-label">Food to pack') === -1,
    'the food kilogramme is no longer a tile — "' + (/htfp-stat-value">[\d.]+ kg</.exec(solo.html) || ['no kg tile'])[0] + '"');
  assert(solo.html.indexOf('data-htfp-limit="food"') !== -1,
    'because the food carry bar states it against the cap');
  assert(solo.html.indexOf('htfp-consumption-note') === -1,
    'and the day\'s totals carry no second sentence restating "x of y"');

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
