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

const source = fs.readFileSync(path.join(__dirname, 'HydrationTrackerFullWidget.mjs'), 'utf8')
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
    human: { restWater: 0.6, restCal: 1 },
    dog: { restWater: 0.9, restCal: 1.6 },
    consumables: { kcalPerKg: 4000 }
  }
};
const sandbox = { window, console, isFinite, isNaN, Math, String, Number, Object, Array };
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

const calculate = window.HydrationScenarioCalculator.calculate;
let passed = 0;
let failed = 0;
function assert(condition, message) {
  if (condition) passed++;
  else { failed++; console.error('FAIL: ' + message); }
}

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

console.log('HydrationTrackerFullWidget tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
