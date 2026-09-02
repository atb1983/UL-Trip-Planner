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
// sandbox injects raw source, so inline the service (minus its export line)
// in place of the import — same pattern as the GearPack test harnesses.
const scenarioSource = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8')
  .replace(/^\s*export\s+\{[^}]+\};?\s*$/m, '');
const source = fs.readFileSync(path.join(__dirname, 'HydrationTrackerFullWidget.mjs'), 'utf8')
  .replace(/import\s+\{[^}]*\}\s+from\s+'[^']+'\s*;?\s*/m, scenarioSource + '\n')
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

// User request: the results card renders ABOVE the scenario simulator, the
// root carries real padding, and the scenario card is condensed (tighter
// card padding, controls gap, and pill height). Source-level contract — the
// sandbox has no DOM, so these assert the emitted markup/CSS strings.
(function resultsAboveSimulatorAndCondensedLayout() {
  assert(/_\(inTrip \? '' : _scenarioControls\(scenario\) \+ _membersControls\(scenario, members\)\)/.test(source) ||
    source.indexOf('_resultsHtml(result, inTrip)') !== -1,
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
  assert(realSlot.innerHTML.indexOf('8h ·') !== -1,
    'active trip: duration comes from durationDays (1 day → 8h outing), not the 4h default');
  assert(realSlot.innerHTML.indexOf('Mild · 22°C') !== -1,
    'active trip: no live weather in sandbox → mild band fallback');

  // Dashboard (no shell mode): scenario controls render as before.
  const dashSlot = makeSlot();
  window.mountHydrationTrackerFull(dashSlot, {});
  assert(dashSlot.innerHTML.indexOf('id="htfp-scenario-controls"') !== -1 &&
    dashSlot.innerHTML.indexOf('data-scenario-activity') !== -1,
    'dashboard: the .htfp-scenario simulators still render');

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
    assert(source.indexOf(': normalizeScenario(Object.assign({}, _getDraft(props), _readScenarioState() || {}));') !== -1,
      'dashboard mount restores the persisted scenario over the draft defaults');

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
    (4 + 3 + 4),
    'dashboard: all options live inside the picker menus (4 activities + 3 intensities + 4 temps)');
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

// User request: Gear Pack sync strip in the ACTIVE TRIP (gearManager
// enabled) — the full widget INFORMS the user that the recommended
// consumables (Water Carry / Food Rations / Electrolyte Tabs) are always
// carried as AUTO rows in the Gear Pack. It only reports — it never packs,
// un-packs or writes to the checklist (no auto-packing anything by design).
// Mount-level contract with the slot mock.
(function gearPackSyncStrip() {
  assert(source.indexOf('deriveHydrationRows') !== -1,
    'pack sync uses the shared deriveHydrationRows service');
  assert(source.indexOf('data-htfp-pack-now') === -1 &&
    source.indexOf('_packRecommendedHydration') === -1 &&
    source.indexOf('_readGearChecklist') === -1,
    'pack sync is informational only — no auto-pack action, no checklist writes');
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

  // The strip renders whenever the trip scenario produces consumable rows —
  // the recommendation is ALWAYS carried as AUTO rows (nothing to pack).
  const trip = mountWith({ storage: {} });
  assert(trip.html.indexOf('class="htfp-pack-sync') !== -1,
    'active trip + gearManager: pack sync strip renders');
  assert(trip.html.indexOf('htfp-pack-rows') !== -1,
    'strip lists the recommended consumable rows');
  assert(/htfp-pack-rows">[^<]+/.test(trip.html),
    'strip rows carry the derived consumable names');
  assert(trip.html.indexOf('Recommended consumables') !== -1,
    'strip presents the consumables as recommendations to pack (nothing auto-packed)');
  assert(trip.html.indexOf('htfp-pack-chip ok">AUTO<') !== -1,
    'strip shows the AUTO badge chip');
  // The info is independent of the checklist: packing nothing and packing
  // everything produce the SAME informational strip (no state, no CTA).
  const tripEmptyLs = mountWith({ storage: {} });
  const tripFullLs = mountWith({ storage: { td_gear_checklist: JSON.stringify({ 'Water Carry 1.0L': true }) } });
  assert(tripEmptyLs.html === tripFullLs.html,
    'strip is info-only: identical regardless of checklist contents');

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

console.log('HydrationTrackerFullWidget tests: ' + passed + ' passed / ' + failed + ' failed');
process.exit(failed ? 1 : 0);
