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

  // ── The classic-script bridge ──
  assert.ok(globalThis.window.TripGate && globalThis.window.TripGate.isCreatedDraft === G.isCreatedDraft,
    'window.TripGate publishes the same functions the module exports');

  console.log('tripGate.tests.js: all assertions passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
