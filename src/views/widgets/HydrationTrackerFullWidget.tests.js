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
    + mealPlanBriefSource + '\nreturn { mealPlanBrief: mealPlanBrief };\n})();\nvar mealPlanBrief = __mealPlanBrief.mealPlanBrief;\n')
  // The shared doorway (line markup + canonical opener) — no imports of its own.
  .replace(/import\s+\{[^}]*\}\s+from\s+'\/js\/widgets\/MealPlanDoorway\.mjs'\s*;?\s*/m, '\n'
    + mealPlanDoorwaySource.replace(/^\s*export\s+/gm, '') + '\n')
  .replace(/^\s*export\s+\{[^}]+\};?\s*$/m, '');
const window = {
  localStorage: { getItem: () => null },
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

(function phase3CrewSubscriptionWiring() {
  assert(source.includes("appDataStore.subscribe('crew'"),
    'Phase 3: widget subscribes to keyed crew notifications');
  assert(source.includes('crewUnsub'),
    'Phase 3: subscription handle is captured for cleanup');
  assert(source.includes('crewUnsub();'),
    'Phase 3: cleanup detaches the store subscription');
  assert(source.includes('_refreshCrewSection'),
    'Phase 3: crew refresh helper exists');
})();

// User request: the results card renders ABOVE the scenario simulator, the
// root carries real padding, and the scenario card is condensed (tighter
// card padding, controls gap, and pill height). Source-level contract — the
// sandbox has no DOM, so these assert the emitted markup/CSS strings.
(function resultsAboveSimulatorAndCondensedLayout() {
  assert(/_\(inTrip \? '' : _scenarioControls\(scenario\) \+ _membersControls\(scenario, members\)\)/.test(source) ||
    source.indexOf('_resultsHtml(result, inTrip, packAdjust, true)') !== -1,
    'results render ABOVE the scenario simulator (scenario blocks gated after them)');
  assert(source.indexOf('padding:12px 14px 16px') !== -1,
    'htfp-root carries real padding');
  assert(source.indexOf('.htfp-scenario{border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:14px;background:linear-gradient(145deg,rgba(255,255,255,.055),rgba(255,255,255,.018));padding:10px') !== -1,
    'scenario card padding tightened to 10px');
  assert(source.indexOf('.htfp-controls{display:grid;gap:8px}') !== -1,
    'controls grid gap tightened to 8px');
  assert(source.indexOf('.htfp-picker-pill{width:100%;min-height:40px') !== -1,
    'scenario picker pills condensed to a 40px min-height');
})();

// User request: the scenario controls are PICKERS — a compact pill per
// attribute (Activity / Intensity / Conditions) that opens an option menu
// on click, instead of a full grid of radio-style pills. Source-level
// contract: pill + menu markup, aria wiring, open/close + select behavior.
(function scenarioControlsArePickers() {
  assert(source.indexOf('data-htfp-picker') !== -1,
    'each attribute renders a picker pill (data-htfp-picker)');
  assert(source.indexOf('data-htfp-menu') !== -1 && source.indexOf('role="listbox"') !== -1,
    'each pill opens an option menu (data-htfp-menu listbox)');
  assert(source.indexOf('aria-haspopup="listbox"') !== -1 && source.indexOf('aria-expanded="false"') !== -1,
    'picker pill exposes listbox semantics + collapsed state');
  assert(source.indexOf('class="htfp-opt') !== -1 && source.indexOf('role="option"') !== -1,
    'menu options are real option buttons');
  assert(source.indexOf('.htfp-pickers{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}') !== -1,
    'pickers sit in one compact 3-across row');
  assert(source.indexOf('data-bind="htfp-picker-') !== -1,
    'pill value label is bound so selections refresh it');
  assert(source.indexOf('menu.hidden = false') !== -1 && source.indexOf('_closePickers()') !== -1,
    'clicking a pill opens its menu and closes the others');
  assert(source.indexOf('event.key === \'Escape\'') !== -1,
    'Escape closes any open picker menu');
  assert(source.indexOf('document.addEventListener(\'click\', onDocClick)') !== -1 &&
    source.indexOf('document.removeEventListener(\'click\', onDocClick)') !== -1,
    'outside clicks close open pickers and cleanup detaches the listener');
})();

// User request: in the ACTIVE TRIP (shell mode 'deployed') the interactive
// .htfp-scenario simulators ("Try a scenario" + Adventure Crew) are NOT
// rendered — the estimate comes straight from the trip plan, so only the
// results stay. Mount-level contract with a minimal slot mock.
(function inTripHidesScenarioSimulators() {
  assert(source.indexOf('currentMode === \'deployed\'') !== -1,
    'in-trip detection reads the shell mode deployed flag');
  assert(source.indexOf('(inTrip ? \'\' : _scenarioControls(scenario) + _membersControls(scenario, members))') !== -1,
    'mount hides BOTH .htfp-scenario blocks (scenario + crew) in-trip');

  function makeSlot() {
    let html = '';
    return {
      set innerHTML(v) { html = String(v); },
      get innerHTML() { return html; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      __htfpCleanup: null,
    };
  }

  // Deployed (active trip): scenario hidden, results present.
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
    'active trip: no .htfp-scenario simulators render (no controls, no crew toggles)');
  assert(tripSlot.innerHTML.indexOf('htfp-results') !== -1,
    'active trip: the estimate results still render');

  // User request: the active trip shows REAL trip data (designer draft
  // vocabulary) instead of the sandbox defaults — duration from
  // durationDays, mod intensity, live weather temp, profile weight. The
  // sandbox window has no __tdWeatherService, so temperature falls back to
  // the mild default; duration + intensity + weight still map.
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
    'active trip: results kicker says Trip estimate, not Your scenario');
  assert(realSlot.innerHTML.indexOf('htfp-ctx-pill">8h<') !== -1,
    'active trip: duration comes from durationDays (1 day → 8h pill), not the 4h default');
  assert(realSlot.innerHTML.indexOf('Mild · 22°C') !== -1,
    'active trip: no live weather in sandbox → mild band fallback');

  // Dashboard (no shell mode): scenario controls render as before.
  // The scenario block is the SANDBOX (what the plan would look like under a
  // different outing). Carry capacity per leg is NOT one of its controls
  // (user request: the block was removed) — the estimate still reads a carry
  // capacity, it just isn't a dial here — so this mount is the regression for
  // the sliders coming back.
  const dashSlot = makeSlot();
  let dashThrew = null;
  try { window.mountHydrationTrackerFull(dashSlot, {}); } catch (err) { dashThrew = err; }
  assert(dashThrew === null,
    'dashboard mount throws nothing — every scenario-service symbol it uses is imported' +
    (dashThrew ? ' (got: ' + dashThrew.message + ')' : ''));
  assert(dashSlot.innerHTML.indexOf('id="htfp-scenario-controls"') !== -1 &&
    dashSlot.innerHTML.indexOf('data-scenario-activity') !== -1,
    'dashboard: the .htfp-scenario simulators still render');
  assert(dashSlot.innerHTML.indexOf('htfp-controls--capacity') === -1 &&
    dashSlot.innerHTML.indexOf('htfp-water-cap') === -1 &&
    dashSlot.innerHTML.indexOf('htfp-food-cap') === -1 &&
    dashSlot.innerHTML.indexOf('htfp-capacity-title') === -1,
    'dashboard: the carry-capacity-per-leg block is gone (no sliders, no section label)');

  // User request: the dashboard mock scenario's settings are PERSISTED so
  // the planner reopens at the user's last picks (and the compact widget +
  // mini show the same scenario). The Full widget owns the key, restores it
  // on dashboard mounts, writes it on every update, and exposes it through
  // the shared bridge for the compact widget.
  (function dashboardScenarioPersistence() {
    assert(source.indexOf("SCENARIO_STATE_KEY = 'htfp_scenario_state'") !== -1,
      'dashboard scenario persisted under the htfp_scenario_state key');
    assert(source.indexOf('readSavedScenario: _readScenarioState') !== -1,
      'bridge exposes readSavedScenario so the compact widget + mini agree');
    assert(source.indexOf('normalizeScenario: normalizeScenario') !== -1,
      'bridge exposes normalizeScenario for the compact widget to bound saved values');
    assert(source.indexOf('_writeScenarioState(next)') !== -1 &&
      source.indexOf('if (!inTrip) _writeScenarioState(next);') !== -1,
      'update() persists the scenario only in dashboard (non-trip) mode');
    // The persisted scenario still overlays the draft defaults; the profile's
    // OPTIONAL stature is merged in as well, because the sandbox has a control
    // for body weight but none for height/age/sex (see _profileStatureFields).
    assert(source.indexOf(': normalizeScenario(Object.assign({}, _getDraft(props), _profileStatureFields(), _readScenarioState() || {}));') !== -1,
      'dashboard mount restores the persisted scenario over the draft defaults');
    assert(source.indexOf('function _profileStatureFields()') !== -1,
      'and merges the profile stature so "You" rests at the same rate in both modes');

    // Mount-time restore: a persisted dashboard scenario (walk / easy /
    // cool / 2h / 55 kg) must re-populate the pickers + results instead of
    // the defaults (hike/moderate/mild/4h/68kg).
    const savedWindow = Object.assign({}, window, {
      localStorage: {
        getItem: (k) => (k === 'htfp_scenario_state'
          ? JSON.stringify({ duration: 2, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 55 })
          : null),
      },
    });
    const savedSandbox = { window: savedWindow, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(savedSandbox);
    vm.runInContext(source, savedSandbox);
    const savedSlot = makeSlot();
    savedSandbox.window.mountHydrationTrackerFull(savedSlot, {});
    assert(savedSlot.innerHTML.indexOf('data-bind="htfp-picker-activity">Walk<') !== -1,
      'persisted dashboard scenario restores the Activity picker (Walk)');
    assert(savedSlot.innerHTML.indexOf('data-bind="htfp-picker-intensity">Easy<') !== -1,
      'persisted dashboard scenario restores the Intensity picker (Easy)');
    assert(savedSlot.innerHTML.indexOf('value="2"') !== -1 &&
      savedSlot.innerHTML.indexOf('data-bind="htfp-duration-value">2h<') !== -1,
      'persisted dashboard scenario restores the duration slider (2h)');
    assert(savedSlot.innerHTML.indexOf('value="55"') !== -1 &&
      savedSlot.innerHTML.indexOf('data-bind="htfp-user-weight-value">55 kg<') !== -1,
      'persisted dashboard scenario restores the user-weight slider (55 kg)');

    // Active-trip mounts must NOT clobber (nor be clobbered by) the saved
    // dashboard scenario — the trip derivation stays primary.
    const tripW = Object.assign({}, savedWindow, { globalShellMode: { currentMode: 'deployed' } });
    const tripSandbox2 = { window: tripW, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON };
    vm.createContext(tripSandbox2);
    vm.runInContext(source, tripSandbox2);
    const tripSlot2 = makeSlot();
    tripSandbox2.window.mountHydrationTrackerFull(tripSlot2, {});
    assert(tripSlot2.innerHTML.indexOf('Trip estimate') !== -1 &&
      tripSlot2.innerHTML.indexOf('id="htfp-scenario-controls"') === -1,
      'active trip with a saved dashboard scenario still shows the trip estimate, not the sandbox');
  })();

  // User request: picker pills — three compact pills (Activity / Intensity /
  // Conditions) with the CURRENT value + caret, each opening an option menu
  // on click instead of a 4-across grid of radio pills.
  assert((dashSlot.innerHTML.match(/data-htfp-picker="/g) || []).length === 3,
    'dashboard: exactly three picker pills render (activity/intensity/temperature)');
  // Count only real option BUTTONS (role="option"). A naive /class="htfp-opt/g
  // over-counts because each option also carries .htfp-opt-ico and
  // .htfp-opt-label child spans (would yield 11 * 3 = 33).
  assert((dashSlot.innerHTML.match(/role="option"/g) || []).length ===
    (4 + 4 + 4),
    'dashboard: all options live inside the picker menus (4 activities + 4 intensities + 4 temps)');
  assert(dashSlot.innerHTML.indexOf('class="htfp-picker-pill" data-htfp-picker="activity"') !== -1 &&
    dashSlot.innerHTML.indexOf('aria-haspopup="listbox"') !== -1 &&
    dashSlot.innerHTML.indexOf('aria-expanded="false"') !== -1,
    'dashboard: the activity pill shows the current Hike value + collapsed listbox semantics');
  assert(dashSlot.innerHTML.indexOf('htfp-picker-val" data-bind="htfp-picker-activity">Hike<') !== -1,
    'dashboard: activity pill value shows the current selection (Hike)');
  assert(dashSlot.innerHTML.indexOf('data-htfp-menu="activity" hidden') !== -1,
    'dashboard: option menus start closed (hidden)');
  assert(dashSlot.innerHTML.indexOf('role="option" aria-selected="true" data-scenario-activity="hike"') !== -1 &&
    dashSlot.innerHTML.indexOf('role="option" aria-selected="false" data-scenario-activity="run"') !== -1,
    'dashboard: menu options are option buttons with data-scenario-* values');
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
  assert(source.indexOf("_resultsHtml(result, inTrip, packAdjust, true)") !== -1 &&
    source.indexOf("_resultsHtml(nextResult, inTrip, packAdjust)") !== -1 &&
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
  const kcalMatch = /htfp-fuel-value">([\d,]+)</.exec(pmHtml);
  const kcal = kcalMatch ? Number(kcalMatch[1].replace(/,/g, '')) : 0;
  const foodGrams = Math.round(kcal * 0.8);
  assert(kcal > 0 && foodGrams < 1000 &&
    pmHtml.indexOf('htfp-pm-val">' + foodGrams + ' g</div><div class="htfp-pm-lbl">Food (packed)<') !== -1,
    'mount: food weight follows the packed-density heuristic (' + foodGrams + ' g for ' + kcal + ' kcal)');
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
  window.mountHydrationTrackerFull(noPmSlot, {});
  // Assert on the RENDERED element, not the class name: the injected <style>
  // block always carries the .htfp-packmath / .htfp-pm-* CSS rules.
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
  // On a real trip the draft carries no participant records, so the planner
  // reads the crew list and the user ticks who is coming. Drive that actual
  // path — crew list → tick → announced estimate — rather than only the
  // snapshot shape above, because the crew list is what the Crew editor writes.
  function mountCrewTrip(crewStore) {
    const dispatched = [];
    const listeners = {};
    // Dashboard mode, not a live trip: the crew section (and so the tickable
    // rows) is only rendered outside the trip, which is where a member is
    // chosen. No profile record in the store → "You" stays on the flat rate.
    const w = Object.assign({}, window, {
      globalIsPluginEnabled: (id) => id === 'gearManager' || id === 'adventureTeam',
      globalShowToast: function () {}, globalUpdateTripUI: function () {},
      localStorage: makeStore(Object.assign(
        { td_shell_designer_draft: JSON.stringify({ activity: 'hike', durationDays: 3 }) }, crewStore)),
      CustomEvent: function (type, init) { return { type: type, detail: init && init.detail }; },
    });
    const doc = {
      addEventListener: function () {}, removeEventListener: function () {},
      createElement: function () {
        return { innerHTML: '', firstChild: null, setAttribute: function () {}, classList: { add: function () {}, toggle: function () {} } };
      },
      dispatchEvent: function (e) {
        if (e && e.type === 'td:hydration-changed') dispatched.push(e.detail.result);
        return true;
      },
    };
    const sb = { window: w, console, isFinite, isNaN, Math, String, Number, Object, Array, JSON, document: doc };
    vm.createContext(sb);
    vm.runInContext(source, sb);
    let html = '';
    const slot = {
      set innerHTML(v) { html = String(v); }, get innerHTML() { return html; },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      removeEventListener: function () {},
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      __htfpCleanup: null,
    };
    sb.window.mountHydrationTrackerFull(slot, {});
    return {
      html: html,
      last: () => dispatched[dispatched.length - 1],
      select: function (id) {
        listeners.input({
          target: {
            id: '',
            hasAttribute: (a) => a === 'data-crew-id',
            getAttribute: () => id,
            checked: true,
            closest: () => null,
          },
        });
      },
    };
  }

  const crewTrip = mountCrewTrip({
    crew_explorers_list: JSON.stringify([
      { memberId: 'ada', name: 'Ada', type: 'crew', weight: 80, height: 160, age: 45, sex: 'female' },
      { memberId: 'bo', name: 'Bo', type: 'crew', weight: 80 },
    ]),
    crew_partners_list: JSON.stringify([
      { memberId: 'rex', name: 'Rex', type: 'partner', weight: 25, lifeStage: 'puppy' },
      { memberId: 'bud', name: 'Bud', type: 'partner', weight: 25 },
    ]),
  });
  assert(crewTrip.html.indexOf('data-crew-id="ada"') !== -1,
    'the crew list renders its members as tickable rows');
  crewTrip.select('ada');
  crewTrip.select('bo');
  crewTrip.select('rex');
  crewTrip.select('bud');
  const announced = crewTrip.last();
  assert(announced && Array.isArray(announced.people),
    'ticking a member announces a recomputed estimate');
  const announcedBy = {};
  announced.people.concat(announced.pets).forEach((m) => { announcedBy[m.name] = m; });
  assert(announcedBy.Ada && announcedBy.Ada.restRefined === true,
    'the crew record\'s height/age/sex reach the estimate (Ada refined)');
  assert(announcedBy.Bo && announcedBy.Bo.restRefined === false,
    'and a member who stated nothing keeps the flat rate');
  assert(announcedBy.Ada.restCalPerKgHr < announcedBy.Bo.restCalPerKgHr,
    'so the two equal-weight members are no longer interchangeable ('
    + announcedBy.Ada.restCalPerKgHr + ' < ' + announcedBy.Bo.restCalPerKgHr + ')');
  assert(announcedBy.Rex && announcedBy.Rex.restRefined === true && announcedBy.Bud.restRefined === false,
    'and a pet\'s life stage rides its crew record too (puppy refined, stage-less flat)');

  // "You" is refined from the PROFILE, in both modes. The sandbox keeps its own
  // body weight as the what-if control, but there is no sandbox control for
  // height/age/sex, so those ride the profile (see _profileStatureFields).
  const profileTrip = mountCrewTrip({
    td_user_profile: JSON.stringify({ name: 'Alex', weight: 82, height: 171, age: 41, sex: 'female' }),
  });
  profileTrip.select('nobody');
  const soloResult = profileTrip.last();
  assert(soloResult && soloResult.people[0] && soloResult.people[0].restRefined === true,
    'the sandbox refines "You" from the profile stature');
  // The exact arithmetic is pinned by the service suite (0.998 male / 0.793
  // female for a 68 kg adult); what matters HERE is that the profile's numbers
  // reached the estimate and moved it off the flat 1.0 baseline.
  assert(soloResult.people[0].restCalPerKgHr > 0 && soloResult.people[0].restCalPerKgHr < 1,
    'at her own rate, below the flat baseline (got ' + soloResult.people[0].restCalPerKgHr + ')');

  // …and with no profile record at all, "You" stays on the flat rate.
  assert(crewTrip.last().people[0].restRefined === false,
    'no stated stature leaves "You" on the flat rate');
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
  assert(tagged.indexOf('carry limit 3L \u00b7 1.5kg') !== -1,
    'and it states the LIMIT the leg exceeded, not only the shortfall');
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
  assert(planned.indexOf('4 servings picked, 75% of the day') !== -1,
    'the meal card states the planner’s servings and coverage');
  assert(planned.indexOf('of food to cover') !== -1,
    'and keeps the requirement it is progress against');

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
  assert(unplanned.indexOf('servings picked') === -1,
    'no picks → no progress claim (the invitation copy stays)');
  assert(unplanned.indexOf('plan the meals, shop for them') !== -1,
    'and the card keeps the one action it is for');

  // Without the meal seams the card must not invent progress.
  const bare = mountMeals(undefined, undefined);
  assert(bare.indexOf('servings picked') === -1, 'no store/planner → no progress claim');
})();

console.log('HydrationTrackerFullWidget tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
