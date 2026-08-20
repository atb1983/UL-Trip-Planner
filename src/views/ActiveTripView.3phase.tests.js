/**
 * Focused production contract tests for ActiveTripView's three-phase hero.
 * Run with: node src/views/ActiveTripView.3phase.tests.js
 */
const fs = require('fs');
const vm = require('vm');

function makeSandbox(draft, confirm) {
  const store = {
    td_shell_designer_draft: JSON.stringify(draft || {}),
    td_active_trip_confirm_state: JSON.stringify(confirm || {
      weatherConfirmed: false,
      packedComplete: false,
      hazardsAcknowledged: false,
      tripState: 'pre-deploy',
    }),
  };
  const localStorage = {
    getItem: (key) => Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };
  const toasts = [];
  let modal = null;
  const window = {
    localStorage,
    __lsStore: store,
    __atListenerRegistered: true,
    globalShowToast: (title, message) => toasts.push({ title, message }),
    globalShowDeleteConfirmModal: (options) => { modal = options; },
    globalShowPanel: () => {},
    globalShellMode: null,
    addEventListener: () => {},
    matchMedia: () => ({ matches: true }),
    scrollTo: () => {},
  };
  const document = { getElementById: () => null, querySelector: () => null };
  const sandbox = { window, document, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  const source = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
  vm.runInContext(source.replace(/^\s*export\s+/gm, ''), sandbox);
  return { sandbox, window, store, toasts, get modal() { return modal; } };
}

function assert(condition, message) {
  if (!condition) throw new Error('FAIL: ' + message);
  process.stdout.write('✓ ' + message + '\n');
}

// The roadmap has exactly three mandatory phase labels in the source template.
const source = fs.readFileSync(__dirname + '/ActiveTripView.mjs', 'utf8');
assert(source.includes('1. Brief') && source.includes('2. On Trail') && source.includes('3. Wrap'),
  'hero template names Brief, On Trail, and Wrap');
assert(source.includes('packedComplete = true') && source.includes('Gear is a tool, not a phase gate'),
  'Gear remains a tool and its existing completion seam is retained');

let ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
assert(JSON.stringify(ctx.window.atStepOrderKeys()) === JSON.stringify(['weather', 'ontrail', 'summary']),
  'canonical roadmap order is Brief → On Trail → Wrap');
assert(ctx.window.atResolveActiveStep() === 'weather', 'pre-deploy trips resolve to Brief');
assert(!ctx.window.atIsStepBackLocked('weather'), 'current Brief is not back-locked');

ctx.window.globalConfirmWeather();
let state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.weatherConfirmed === true && state.tripState === 'pre-deploy',
  'forecast confirmation is explicit and does not start the trip');
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'active', 'Start Trip enters the active state');
assert(ctx.window.atResolveActiveStep() === 'ontrail', 'active trips resolve to On Trail');
assert(ctx.window.atIsStepBackLocked('weather'), 'completed Brief is back-locked after departure');
assert(!ctx.window.atIsStepBackLocked('ontrail'), 'current On Trail is not back-locked');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' });
ctx.window.globalDeployMission();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.tripState === 'pre-deploy', 'Start Trip cannot bypass forecast confirmation');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'high', durationDays: 1 });
assert(ctx.window.atDeriveAdvisories({ intensity: 'high' }).some((item) => item.severity === 'high'), 'high conditions derive a RED advisory');
assert(ctx.window.atHasRedHazards() === true, 'high conditions are classified as RED by the production gate');
assert(ctx.window.atHazardsNeedAcknowledgement() === true, 'RED conditions are unacknowledged initially');
ctx.window.atReviewHazards();
assert(ctx.modal && /hazards/i.test(ctx.modal.title), 'RED conditions open the hazard acknowledgment surface');
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).hazardsAcknowledged !== true,
  'opening RED review does not acknowledge hazards');
ctx.modal.onConfirm();
state = JSON.parse(ctx.store.td_active_trip_confirm_state);
assert(state.hazardsAcknowledged === true && state.hazardFingerprint,
  'hazard acknowledgment persists the reviewed advisory fingerprint');
assert(state.weatherConfirmed === true,
  'the combined RED action explicitly confirms the forecast too');
ctx.window.globalDeployMission();
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).tripState === 'active',
  'RED flow starts after the labeled acknowledge-and-confirm action');
assert(ctx.window.atIsStepBackLocked('weather'), 'RED departure still back-locks Brief');

ctx = makeSandbox({ origin: 'Alpine Basecamp', activity: 'hike', startDate: '2026-08-20', intensity: 'low' }, { weatherConfirmed: true, packedComplete: false, tripState: 'active' });
ctx.window.globalFinishMission = () => {};
assert(ctx.window.atResolveActiveStep() === 'ontrail', 'live state remains On Trail regardless of Gear readiness');
assert(JSON.parse(ctx.store.td_active_trip_confirm_state).packedComplete === false,
  'missing Gear readiness does not alter the phase state');

process.stdout.write('All focused three-phase Active Trip tests passed.\n');
