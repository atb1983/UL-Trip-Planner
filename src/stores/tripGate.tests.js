/**
 * src/stores/tripGate.tests.js — the create-trip gate.
 * ============================================================================
 *
 * Pins the two questions every plugin asks before it touches trip-owned data:
 *   - is this draft a trip the user CREATED (never a typed-into form, never a
 *     prefill seed)?
 *   - which trip wrote these bytes (`tripStampOf` / `isForeignStamp`)?
 *
 * Run: node src/stores/tripGate.tests.js
 */

'use strict';

const assert = require('node:assert');

const memory = {};
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

const SEED = { origin: 'Sierra', activity: 'hike', durationDays: 2 };
const CREATED = { created: true, createdAt: '2026-08-01T10:00:00.000Z', startDate: '2026-08-02T08:00', origin: 'Sierra', destination: 'Whitney' };

(async () => {
  const G = await import('./tripGate.mjs');

  // ── Is this a trip the user CREATED? ──
  assert.strictEqual(G.isCreatedDraft({ created: true }), true, 'the marker wins');
  assert.strictEqual(G.isCreatedDraft({ created: false, savedAt: '2026-08-01T10:00:00.000Z' }), false,
    'an explicit false is never overridden by the legacy rule');
  assert.strictEqual(G.isCreatedDraft({ origin: 'Madrid', savedAt: '2026-08-01T10:00:00.000Z' }), true,
    'legacy migration: the deployed writer is the only writer that ever wrote savedAt');
  assert.strictEqual(G.isCreatedDraft(SEED), false, 'a prefill seed is not a trip');
  assert.strictEqual(G.isCreatedDraft(null), false, 'null');
  assert.strictEqual(G.isCreatedDraft(undefined), false, 'undefined');
  assert.strictEqual(G.isCreatedDraft('2026-09-01'), false, 'a string is not a draft');
  assert.strictEqual(G.isCreatedDraft([{ created: true }]), false, 'an array is not a draft');

  // ── The published marker seam decides when it exists ──
  assert.strictEqual(G.markerSeamAvailable(), false, 'no seam in this sandbox');
  globalThis.window.tdDraftIsCreated = function () { return false; };
  assert.strictEqual(G.markerSeamAvailable(), true, 'the seam is published');
  assert.strictEqual(G.isCreatedDraft(CREATED), false, 'a seam that says no vetoes a created-looking blob');
  globalThis.window.tdDraftIsCreated = function () { return true; };
  assert.strictEqual(G.isCreatedDraft(SEED), true, 'and a seam that says yes decides for a seed too');
  globalThis.window.tdDraftIsCreated = function () { throw new Error('seam failed'); };
  assert.strictEqual(G.isCreatedDraft(CREATED), true, 'a throwing seam degrades to the legacy rule');
  delete globalThis.window.tdDraftIsCreated;

  // ── Is there a trip to PLAN for? (marker + a date) ──
  assert.strictEqual(G.hasTrip(CREATED), true, 'a created, dated trip');
  assert.strictEqual(G.hasTrip({ created: true, origin: 'Sierra' }), false, 'a created trip with no window is not a plan');
  // Without a marker to ask, the DATE alone decides — the degradation every
  // caller had before this gate existed (a partial boot must not declare every
  // trip destroyed).
  assert.strictEqual(G.hasTrip(SEED), false, 'a seed with no date is not a trip even without a marker');
  assert.strictEqual(G.hasTrip({ startDate: '2026-08-02T08:00' }), true, 'no marker to ask → the date decides');
  globalThis.window.tdDraftIsCreated = function (d) { return !!d && d.created === true; };
  assert.strictEqual(G.hasTrip({ startDate: '2026-08-02T08:00' }), false,
    'once the marker answers, a dated form the user never created is not a trip');
  delete globalThis.window.tdDraftIsCreated;

  // ── Which trip wrote these bytes? ──
  assert.strictEqual(G.tripStampOf(CREATED), '2026-08-01T10:00:00.000Z|2026-08-02T08:00|Sierra|Whitney',
    'the stamp is createdAt|startDate|origin|destination');
  assert.strictEqual(G.tripStampOf({ createdAt: '2026-08-01T10:00:00.000Z' }), '2026-08-01T10:00:00.000Z',
    'empty fields are dropped');
  assert.strictEqual(G.tripStampOf(null), '', 'no draft = no stamp');
  assert.strictEqual(G.creationTimeOf('2026-08-01T10:00:00.000Z|Sierra'), '2026-08-01T10:00:00.000Z',
    'the creation time is the first field when it IS one');
  assert.strictEqual(G.creationTimeOf('2026-08-02T08:00|Sierra'), '',
    'a start date (no seconds) is not a creation time');
  assert.strictEqual(G.creationTimeOf(''), '', 'empty stamp');

  assert.strictEqual(G.isForeignStamp('2026-08-01T10:00:00.000Z|x', '2026-08-09T10:00:00.000Z|y'), true,
    'two different creation times are two different trips');
  assert.strictEqual(G.isForeignStamp('2026-08-01T10:00:00.000Z|x', '2026-08-01T10:00:00.000Z|y'), false,
    'the same creation time is the same trip, whatever else moved');
  assert.strictEqual(G.isForeignStamp('', '2026-08-01T10:00:00.000Z|y'), false,
    'an unstamped document cannot be proved foreign');
  assert.strictEqual(G.isForeignStamp('2026-08-01T10:00:00.000Z|x', ''), false,
    'a draft with no creation time cannot prove anything either');
  assert.strictEqual(G.isForeignStamp('2026-08-02T08:00|Sierra', '2026-08-09T10:00:00.000Z|Alps'), false,
    'a legacy stamp (no creation time) is used, not thrown away');

  // ── The trip loaded now ──
  memory['td_shell_designer_draft'] = JSON.stringify(SEED);
  assert.strictEqual(G.readCreatedDraft(), null, 'a scratch draft is not a trip');
  assert.strictEqual(G.currentTripStamp(), '', 'and names no trip');
  memory['td_shell_designer_draft'] = JSON.stringify(CREATED);
  assert.strictEqual(G.readCreatedDraft().origin, 'Sierra', 'a created draft is read back');
  assert.strictEqual(G.currentTripStamp(), G.tripStampOf(CREATED), 'and its stamp names it');
  assert.strictEqual(G.foreignToCurrent('2026-08-09T10:00:00.000Z|Alps'), true,
    'bytes stamped for another trip are foreign to the loaded one');
  assert.strictEqual(G.foreignToCurrent(G.tripStampOf(CREATED)), false, 'its own bytes are not');

  // The read seam is preferred when published (the designer owns the key).
  globalThis.window.tdReadCreatedDraft = function () { return null; };
  assert.strictEqual(G.readCreatedDraft(), null, 'the seam answers when it exists');
  delete globalThis.window.tdReadCreatedDraft;

  delete memory['td_shell_designer_draft'];

  // ── The fresh-trip reset: one list, every plugin ──
  assert.deepStrictEqual(G.createResetIds(), ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption', 'camp.checklist', 'at.keys'],
    'the gate names every reset a new trip runs — including the plan snapshot the discarded trip started with');

  // Nothing published (a partial boot, a suite with no plugins loaded): the two
  // entries the gate can perform itself still run, the rest are reported so the
  // caller can fall back.
  var bare = G.runCreateResets();
  assert.deepStrictEqual(bare.ran, ['camp.checklist'], 'the camp routine needs no owner: its key is the gate’s to clear');
  assert.deepStrictEqual(bare.missing, ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption', 'at.keys'],
    'an owner that never published is reported, not guessed at');
  assert.deepStrictEqual(bare.failed, [], 'and nothing failed');

  // The owners answer: each plugin is asked through its OWN bridge, in order,
  // and the Active Trip’s published key list is emptied without the gate naming
  // a single key of its own.
  var order = [];
  memory['td_at_a'] = '1';
  memory['td_at_b'] = '1';
  globalThis.window.gearPackChecklistProgress = {
    resetTripPack: function () { order.push('pack'); },
    clearTripScoped: function () { order.push('ghost'); },
  };
  globalThis.window.HydrationScenarioCalculator = {
    resetTripPlan: function () { order.push('plan'); },
    resetPlanAdjust: function () { order.push('adjust'); },
  };
  globalThis.window.hnpConsumptionStore = { resetConsumption: function () { order.push('consume'); } };
  globalThis.window.AT_ACTIVE_TRIP_KEYS = ['td_at_a', 'td_at_b'];
  var full = G.runCreateResets();
  assert.deepStrictEqual(full.missing, [], 'every plugin answered');
  assert.deepStrictEqual(full.failed, [], 'and none threw');
  assert.deepStrictEqual(order, ['pack', 'ghost', 'plan', 'adjust', 'consume'],
    'each owner is asked once, through its own bridge');
  assert.ok(!Object.prototype.hasOwnProperty.call(memory, 'td_at_a')
    && !Object.prototype.hasOwnProperty.call(memory, 'td_at_b'),
    'the Active Trip’s published key set is cleared');

  // THE DRAFT IS NEVER PART OF THE RESET: it is `AT_ACTIVE_TRIP_KEYS[0]`, and a
  // fresh create is about to write it (a reset that walked the whole list would
  // delete the trip being created — the Trip Dialer's "No draft" beside a saved
  // trip).
  memory['td_shell_designer_draft'] = JSON.stringify({ created: true, origin: 'Ridge' });
  memory['td_at_other'] = '1';
  globalThis.window.AT_ACTIVE_TRIP_KEYS = ['td_shell_designer_draft', 'td_at_other'];
  G.runCreateResets();
  assert.ok(Object.prototype.hasOwnProperty.call(memory, 'td_shell_designer_draft'),
    'the create reset leaves the deployed draft alone');
  assert.ok(!Object.prototype.hasOwnProperty.call(memory, 'td_at_other'),
    '...and still clears the rest of the Active Trip set');
  delete memory['td_shell_designer_draft'];

  // A throwing owner is reported and does not stop the others.
  globalThis.window.hnpConsumptionStore.resetConsumption = function () { throw new Error('store failed'); };
  var partial = G.runCreateResets();
  assert.deepStrictEqual(partial.failed, ['hnp.consumption'], 'the failure is named');
  assert.ok(partial.ran.indexOf('hnp.planAdjust') !== -1, 'and the remaining plugins still ran');

  // A plugin may register its own reset (an ESM store that imports this module);
  // the registration replaces the built-in and can be withdrawn.
  var custom = 0;
  var off = G.registerCreateReset('hnp.consumption', function () { custom++; });
  var afterRegister = G.runCreateResets();
  assert.ok(afterRegister.ran.indexOf('hnp.consumption') !== -1, 'the registered hook ran');
  assert.strictEqual(custom, 1, 'the plugin’s own reset was the one called');
  off();
  assert.deepStrictEqual(G.runCreateResets().failed, ['hnp.consumption'],
    'withdrawing it restores the owner bridge (which is failing here)');
  delete globalThis.window.gearPackChecklistProgress;
  delete globalThis.window.HydrationScenarioCalculator;
  delete globalThis.window.hnpConsumptionStore;
  delete globalThis.window.AT_ACTIVE_TRIP_KEYS;

  // ── The classic-script bridge ──
  assert.ok(globalThis.window.TripGate && globalThis.window.TripGate.isCreatedDraft === G.isCreatedDraft,
    'window.TripGate publishes the same functions the module exports');

  console.log('tripGate.tests.js: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
