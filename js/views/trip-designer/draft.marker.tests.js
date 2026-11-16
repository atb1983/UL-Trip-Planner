// draft.marker.tests.js — "no CREATE TRIP, no trip".
//
// The defect this pins (user report: a trip draft must not be saved unless the
// user pressed the CREATE TRIP CTA): nothing in the draft blob said WHICH kind
// of draft it was, so every reader guessed from its own key — the dashboard
// offered "Resume draft", the designer could come back prefilled, and panels
// derived targets / a meal plan / gear for a trip the user had merely looked at.
// The guesses disagreed, and the user could not delete the phantom.
//
// The contract now lives in exactly one place (the marker block in draft.mjs):
//   - the CREATE TRIP writer (wiring.mjs) stamps `created: true`;
//   - the hand-off seeds (Replan / Plan similar / the Inspiration widget) never
//     touch the shared key at all — they travel in `__tdInspirationDraft`;
//   - readers ask `tdDraftIsCreated` / `tdReadCreatedDraft`;
//   - leaving the designer discards an un-created blob.
//
// Whole-module evaluation, not sliced functions: draft.mjs is a plain script of
// globalThis assignments, so running its real source is what proves the seam is
// published AND that the loaders actually consult it. Slicing one function
// would let a broken predicate pass.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const draftSrc = fs.readFileSync(path.join(__dirname, 'draft.mjs'), 'utf8');
const wiringSrc = fs.readFileSync(path.join(__dirname, 'wiring.mjs'), 'utf8');
const mountSrc = fs.readFileSync(path.join(__dirname, 'mount.mjs'), 'utf8');
// The canonical trip-state list, parsed from its ONE owner. The sandbox stands
// in for the shell, which has already evaluated ActiveTripView and published
// this array — so the discard tests exercise the real key set without a copy
// of their own to keep in step.
const OWNER_TRIP_KEYS = (function () {
  const atSrc = fs.readFileSync(path.join(__dirname, '../../../src/views/ActiveTripView.mjs'), 'utf8');
  const consts = {};
  for (const m of atSrc.matchAll(/var (AT_[A-Z_]+)\s*=\s*'([^']+)'/g)) consts[m[1]] = m[2];
  const block = atSrc.match(/var AT_ACTIVE_TRIP_KEYS\s*=\s*\[([\s\S]*?)\n\];/);
  if (!block) throw new Error('AT_ACTIVE_TRIP_KEYS not found in ActiveTripView.mjs');
  const out = [];
  for (const raw of block[1].replace(/\/\/[^\n]*/g, '').split(',')) {
    const tok = raw.trim().replace(/^'|'$/g, '');
    if (tok) out.push(consts[tok] || tok);
  }
  return out;
})();

const KEY = 'td_shell_designer_draft';

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

function mkStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _map: map,
  };
}

/**
 * Evaluate the REAL draft.mjs in a browser-shaped context. `window` is the
 * global object (what a browser gives you — the seam's `typeof window ===
 * 'undefined'` guards would otherwise refuse every write and the checks below
 * would pass for the wrong reason). Every collaborator the restore paths call
 * is a no-op that COUNTS, so "did this path run at all" is measurable.
 */
function build(seedDraft, extra) {
  const storage = mkStorage(Object.assign(seedDraft === undefined ? {} : { [KEY]: seedDraft }, extra || {}));
  const calls = { getState: 0, toasts: [], rpc: 0, restored: [] };
  const sb = { console };
  sb.window = sb;
  sb.localStorage = storage;
  sb.tdDraftKey = () => KEY;
  sb.DESIGNER_DRAFT_KEY = KEY;
  sb.TD_FORM_SECTION_IDS = [];
  // The owner's published list, as the shell would already have it.
  sb.AT_ACTIVE_TRIP_KEYS = OWNER_TRIP_KEYS.slice();
  sb.tdGetState = () => { calls.getState++; return sb.__state; };
  sb.__state = { origin: '', destination: '', activity: '' };
  // The field/length writers the module's OWN helpers call: draft.mjs defines
  // tdRestorePlaceLabel and tdRestoreDuration itself, so they cannot be stubbed
  // away — and without these the restore would throw before reaching the
  // refresh calls under test.
  sb.tdSetField = () => {};
  sb.tdSetDuration = () => {};
  sb.tdOvernightDays = () => 0.5;
  sb.globalShowToast = (msg) => { calls.toasts.push(String(msg)); };
  sb.cachedRpc = () => { calls.rpc++; return Promise.resolve(null); };
  // The restore collaborators. None of them is what this suite is about — the
  // question is always WHETHER the path ran, never what it painted.
  for (const fn of ['tdRestorePointCoords', 'tdRestorePlaceLabel', 'tdSyncActivityGrid',
    'tdHydrateCustomPack', 'tdRenderCrewMembers', 'tdRestoreDuration', 'tdSetWeatherService',
    'tdRefreshCompletion', 'tdPlaceNamedTripPoints', 'tdScheduleInspectorRefresh',
    'tdSetStartingPoint', 'tdRestoreTripName', 'tdMapInspirationActivity', 'tdIntensityFor',
    'tdSetDistanceValue', 'tdSaveDraft']) {
    sb[fn] = (...args) => { calls.restored.push(fn); return args.length > 1 ? args[1] : args[0]; };
  }
  sb.tdSuppressFlash = false;
  vm.createContext(sb);
  vm.runInContext(draftSrc, sb, { filename: 'draft.mjs' });
  return { sb, storage, calls };
}

const canvas = { querySelector: () => null };

// A CREATED trip: what the CREATE TRIP writer stamps.
const CREATED = JSON.stringify({ created: true, createdAt: '2026-09-01T00:00:00.000Z', origin: 'Madrid', startDate: '2026-09-20T08:00' });
// A LEGACY deployed trip: written before the marker existed. The deployed
// writer is the only one that ever wrote `savedAt`.
const LEGACY_DEPLOYED = JSON.stringify({ origin: 'Madrid', activity: 'hike', startDate: '2026-09-20T08:00', savedAt: '2026-08-01T10:00:00.000Z' });
// A prefill/scratch draft: WHERE/WHAT/WHEN only — the shape the hand-off seeds
// carry, and the shape of anything a user typed without pressing CREATE TRIP.
const SCRATCH = JSON.stringify({ origin: 'Madrid', destination: 'Sierra Loop', activity: 'hike', durationDays: 2 });

async function run() {
  process.stdout.write('\ndraft.mjs: the created-trip marker\n');

  await check('the module publishes the marker seam', () => {
    const { sb } = build();
    assert.equal(typeof sb.tdDraftIsCreated, 'function', 'window.tdDraftIsCreated');
    assert.equal(typeof sb.tdReadCreatedDraft, 'function', 'window.tdReadCreatedDraft');
    assert.equal(typeof sb.tdDiscardUncreatedDraft, 'function', 'window.tdDiscardUncreatedDraft');
    assert.equal(typeof sb.tdDiscardFinishedTripDraft, 'function', 'window.tdDiscardFinishedTripDraft');
  });

  await check('a new-trip prefill carries the start point, never the route', () => {
    const { sb } = build();
    assert.equal(typeof sb.tdStartPointOnlyPrefill, 'function', 'window.tdStartPointOnlyPrefill');
    const seed = {
      origin: 'Madrid', originName: 'Madrid', originLat: 40.4168, originLon: -3.7038,
      destination: 'Sierra Loop', destinationName: 'Sierra Loop',
      destinationLat: 40.9, destinationLon: -3.9,
      destinations: [{ name: 'Sierra Loop' }],
      routeId: 'sr-1', routeName: 'Loop', route: { waypoints: [{ name: 'Puerto' }] },
      routeFeature: { type: 'Feature' }, waypoints: [{ name: 'Puerto' }],
      stops: [{ name: 'Puerto' }], roundTrip: true,
      itinerarySchedule: { stops: [{ name: 'Puerto' }] },
      activity: 'hike', durationDays: 2, startDate: '2026-11-20T08:00'
    };
    const out = sb.tdStartPointOnlyPrefill(seed);
    // The start point survives intact — label AND position.
    assert.equal(out.origin, 'Madrid');
    assert.equal(out.originName, 'Madrid');
    assert.equal(out.originLat, 40.4168);
    assert.equal(out.originLon, -3.7038);
    // Planning inputs that are not the previous trip's route survive too.
    assert.equal(out.activity, 'hike');
    assert.equal(out.durationDays, 2);
    assert.equal(out.startDate, '2026-11-20T08:00');
    // The previous trip's destination / route is NOT part of a new trip.
    for (const k of ['destination', 'destinationName', 'destinationLat', 'destinationLon',
      'destinations', 'route', 'routeId', 'routeName', 'routeFeature', 'waypoints',
      'stops', 'roundTrip', 'itinerarySchedule']) {
      assert.equal(out[k], undefined, k + ' must not be prefilled');
    }
    // The writer's seed is not mutated — a hand-off may be reused.
    assert.equal(seed.destination, 'Sierra Loop');
    assert.equal(seed.routeId, 'sr-1');
    // A legacy boolean flag passes through unchanged.
    assert.equal(sb.tdStartPointOnlyPrefill(true), true);
  });

  await check('a new-trip prefill starts from the HOME BASE, never the seed\'s origin', () => {
    // User decision 2026-11: "the start point is always the home base
    // location" — so it is resolved from the store, not copied from the trip
    // that was planned last (which may have begun at a trailhead).
    const { sb } = build(undefined, {
      user_location_coords: JSON.stringify({ lat: 38.984, lon: -3.9298 }),
      user_location_name: 'Villanueva de los Infantes'
    });
    const out = sb.tdStartPointOnlyPrefill({
      origin: 'Trailhead', originName: 'Trailhead', originLat: 40.1, originLon: -3.2,
      activity: 'hike', durationDays: 2
    });
    assert.equal(out.originName, 'Villanueva de los Infantes', 'the home name labels the start point');
    assert.equal(out.origin, 'Villanueva de los Infantes', 'and is what the pill prints');
    assert.equal(out.originLat, 38.984, 'the home latitude wins');
    assert.equal(out.originLon, -3.9298, 'the home longitude wins');
    assert.equal(out.activity, 'hike', 'planning inputs still ride along');
  });

  await check('with no home base the seed\'s start point is kept', () => {
    // Nothing to derive from: dropping it would leave a new trip with no start
    // point at all, and the mount's own seeding / CTA still applies.
    const { sb } = build(undefined, {});
    const out = sb.tdStartPointOnlyPrefill({
      origin: 'Trailhead', originName: 'Trailhead', originLat: 40.1, originLon: -3.2
    });
    assert.equal(out.originName, 'Trailhead');
    assert.equal(out.originLat, 40.1);
  });

  await check('the mount routes the prefill seed through the start-only seam', () => {
    assert.match(mountSrc, /tdStartPointOnlyPrefill\(inspirationPending\)/,
      'mount.mjs must sanitize the prefill before hydrating it');
  });

  // A FINISHED trip's plan is not a plan to resume. The designer mounts blank
  // when this seam says it dropped one — otherwise the previous trip's draft
  // re-expanded every section and restored its collapsed Quick Presets banner.
  await check('a finished trip\'s created draft is dropped, and only then', async () => {
    const done = build(CREATED, { is_mission_completed: 'true' });
    assert.equal(done.sb.tdDiscardFinishedTripDraft(), true, 'the completed flag says finished');
    assert.equal(done.storage.getItem(KEY), null, 'and the finished plan is gone');

    // `mission_completed_at` alone (older finishes), and the confirm state's
    // `tripState`, are the same fact in another place.
    const stamped = build(CREATED, { mission_completed_at: '1700000000000' });
    assert.equal(stamped.sb.tdDiscardFinishedTripDraft(), true, 'the completion timestamp counts');
    const cs = build(CREATED, { td_active_trip_confirm_state: JSON.stringify({ tripState: 'complete' }) });
    assert.equal(cs.sb.tdDiscardFinishedTripDraft(), true, 'the confirm state counts');

    // The control: an in-progress trip's draft is NOT touched. That draft IS the
    // deployed trip every other surface reads.
    const live = build(CREATED, { is_mission_locked: 'true' });
    assert.equal(live.sb.tdDiscardFinishedTripDraft(), false, 'a live trip is not finished');
    assert.equal(live.storage.getItem(KEY), CREATED, 'the live trip keeps its draft');

    // Nothing to drop: no draft at all, and a draft with no completion behind it.
    assert.equal(build(undefined, { is_mission_completed: 'true' }).sb.tdDiscardFinishedTripDraft(), false,
      'no draft to drop');
    assert.equal(build(CREATED).sb.tdDiscardFinishedTripDraft(), false,
      'no completion facts → nothing is dropped');
  });

  await check('a created blob is a trip, a legacy deployed blob is too, a seed is not', () => {
    const { sb } = build();
    assert.equal(sb.tdDraftIsCreated({ created: true }), true, 'the marker wins');
    assert.equal(sb.tdDraftIsCreated({ origin: 'Madrid', savedAt: '2026-08-01T10:00:00.000Z' }), true,
      'legacy migration: the deployed writer is the ONLY writer that ever wrote savedAt');
    assert.equal(sb.tdDraftIsCreated({ origin: 'Madrid', activity: 'hike', durationDays: 2 }), false,
      'a prefill seed is not a trip');
    assert.equal(sb.tdDraftIsCreated({ created: false, savedAt: '2026-08-01T10:00:00.000Z' }), false,
      'an explicit false is never overridden by the legacy rule');
    assert.equal(sb.tdDraftIsCreated(null), false, 'null');
    assert.equal(sb.tdDraftIsCreated(undefined), false, 'undefined');
    assert.equal(sb.tdDraftIsCreated('2026-09-01'), false, 'a string is not a draft');
  });

  await check('the read seam answers null for absent, malformed and un-created blobs', () => {
    assert.equal(build().sb.tdReadCreatedDraft(), null, 'nothing stored');
    assert.equal(build(SCRATCH).sb.tdReadCreatedDraft(), null, 'a scratch draft is not a trip');
    assert.equal(build('{not json').sb.tdReadCreatedDraft(), null, 'malformed bytes');
    const created = build(CREATED).sb.tdReadCreatedDraft();
    assert.equal(created && created.origin, 'Madrid', 'a created trip comes back parsed');
    const legacy = build(LEGACY_DEPLOYED).sb.tdReadCreatedDraft();
    assert.equal(legacy && legacy.origin, 'Madrid', 'so does a legacy deployed trip');
  });

  await check('"load draft" refuses an un-created draft instead of adopting it', () => {
    const { sb, calls } = build(SCRATCH);
    sb.tdLoadMostRecentDraft(canvas);
    assert.equal(calls.getState, 0,
      'no restore ran at all — the form must not adopt a draft the user never created');
    assert.ok(calls.toasts.some((m) => /No saved draft found/.test(m)),
      'and the user is told there is no draft (got ' + JSON.stringify(calls.toasts) + ')');
  });

  await check('"load draft" still loads a CREATED trip', () => {
    const { sb, calls } = build(CREATED);
    sb.tdLoadMostRecentDraft(canvas);
    assert.ok(calls.getState > 0, 'the restore path ran');
    assert.equal(sb.__state.origin, 'Madrid', 'the created trip reached the state store');
    assert.ok(calls.restored.includes('tdRefreshCompletion'),
      'and the form was refreshed (got ' + JSON.stringify(calls.restored) + ')');
    assert.ok(!calls.toasts.some((m) => /No saved draft found/.test(m)),
      'no "no draft" toast for a trip that exists');
  });

  await check('editing a trip refuses an un-created draft', () => {
    const { sb, calls } = build(SCRATCH);
    sb.tdHydrateEditDraft(canvas);
    assert.equal(calls.getState, 0, 'no edit restore ran');
    assert.ok(calls.toasts.some((m) => /No active trip found/.test(m)),
      'the user is told there is no active trip (got ' + JSON.stringify(calls.toasts) + ')');
  });

  await check('the prefill hydrates the PAYLOAD and writes nothing', () => {
    const { sb, storage, calls } = build();
    sb.tdHydrateInspirationDraft(canvas, { origin: 'Malagon', activity: 'Hiking', durationDays: 3, estimatedDistance: 42.5 });
    assert.equal(sb.__state.origin, 'Malagon', 'the seed reached the state store');
    assert.equal(sb.__state.distance, 42.5, 'and carried its distance');
    assert.equal(storage.getItem(KEY), null,
      'the shared trip key stays EMPTY — a prefill is not a created trip');
    assert.ok(calls.restored.length > 0, 'the hydrator ran (this is not a pass by inaction)');
  });

  await check('a prefill seed keeps the intent it was started from', () => {
    const { sb } = build();
    sb.tdHydrateInspirationDraft(canvas, {
      origin: 'Malagon', activity: 'Hiking', startDate: '2026-10-02',
      sourcePlannedTripId: 'pt-9', sourceOccurrenceDate: '2026-10-02',
      sourceLoggedTripId: 'log-4',
    });
    // The created draft has to carry these back, or the calendar can only
    // guess which row the running trip belongs to from its name.
    assert.equal(sb.__state.sourcePlannedTripId, 'pt-9',
      'the planned link reached the state store');
    assert.equal(sb.__state.sourceOccurrenceDate, '2026-10-02',
      '…with its occurrence date');
    assert.equal(sb.__state.sourceLoggedTripId, 'log-4', 'the logged link too');
  });

  await check('the prefill with no payload does nothing at all', () => {
    const { sb, storage, calls } = build();
    sb.tdHydrateInspirationDraft(canvas);
    assert.equal(calls.getState, 0, 'no state was touched');
    assert.equal(storage.getItem(KEY), null, 'and nothing was written');
  });

  await check('an older boolean flag still uses the stored draft (compat)', () => {
    const { sb } = build(CREATED);
    sb.tdHydrateInspirationDraft(canvas, true);
    assert.equal(sb.__state.origin, 'Madrid', 'the boolean form still hydrates the stored draft');
  });

  await check('the trip-state list has ONE home: every door consumes it', () => {
    // ActiveTripView declares the list and publishes it; every other teardown
    // door reads that array. A copy drifts silently — the dashboard's had 11 of
    // the owner's 32 keys, and the designer's 32 had to be kept in step by hand.
    assert.ok(OWNER_TRIP_KEYS.length > 20,
      'the owner list resolved (' + OWNER_TRIP_KEYS.length + ' keys)');
    const dashSrc = fs.readFileSync(path.join(__dirname, '../../../src/views/DashboardView.mjs'), 'utf8');
    for (const [label, src] of [['draft.mjs', draftSrc], ['DashboardView.mjs', dashSrc]]) {
      assert.equal(/'td_wp_checkins'/.test(src), false,
        label + ' keeps no private copy of the list');
      assert.equal(/AT_ACTIVE_TRIP_KEYS/.test(src), true,
        label + ' consumes the published list');
    }
    assert.equal(/TD_TRIP_SCOPED_FALLBACK/.test(draftSrc), false,
      'the designer fallback copy is gone, not merely unused');
    // The four on-trail stores the copies used to lose are in the ONE list.
    for (const k of ['td_wp_checkins', 'td_trip_breaks', 'td_resupply_stops', 'td_camp_stops']) {
      assert.equal(OWNER_TRIP_KEYS.indexOf(k) !== -1, true, k + ' is published by the owner');
    }
    // Preferences live OUTSIDE the trip bucket (user decision 2026-11): the
    // crew you usually go with and the activity you usually do are remembered
    // across trips, so no teardown may name them.
    for (const pref of ['td_designer_crew_selection', 'td_designer_activity_selection', 'td_custom_activity']) {
      assert.equal(OWNER_TRIP_KEYS.indexOf(pref), -1,
        pref + ' is a preference, not trip state — it must stay out of the teardown');
    }
  });

  await check('discarding a scratch draft clears the trip-scoped state too', () => {
    // A CREATE clears the canonical set (wiring.mjs); a DISCARD must clear the
    // same set, or the abandoned attempt's pack ticks and on-trail records are
    // inherited by the next trip (user request 2026-11).
    const { sb, storage } = build(SCRATCH, {
      td_gear_checklist: JSON.stringify({ Pack: true }),
      td_wp_checkins: JSON.stringify([{ routeKey: 'default', wpId: 'wp-1', timestamp: 1 }]),
      td_active_trip_confirm_state: JSON.stringify({ packedComplete: true, tripState: 'pre-deploy' }),
      td_pitch_guide_shown: '1'
    });
    assert.equal(sb.tdDiscardUncreatedDraft(), true, 'the scratch draft is discarded');
    for (const k of ['td_gear_checklist', 'td_wp_checkins',
      'td_active_trip_confirm_state', 'td_pitch_guide_shown']) {
      assert.equal(storage.getItem(k), null, k + ' cleared with the discarded draft');
    }
  });

  await check('refusing a created trip leaves its trip state alone', () => {
    const { sb, storage } = build(CREATED, {
      td_gear_checklist: JSON.stringify({ Pack: true })
    });
    assert.equal(sb.tdDiscardUncreatedDraft(), false, 'a created trip is not a discard');
    assert.equal(storage.getItem('td_gear_checklist'), JSON.stringify({ Pack: true }),
      'its pack state survives the refusal');
  });

  await check('leaving a finished draft behind clears the trip-scoped state too', () => {
    const { sb, storage } = build(CREATED, {
      is_mission_completed: 'true',
      td_gear_checklist: JSON.stringify({ Pack: true }),
      td_wp_checkins: JSON.stringify([{ routeKey: 'default', wpId: 'wp-1', timestamp: 1 }])
    });
    assert.equal(sb.tdDiscardFinishedTripDraft(), true, 'the finished plan is dropped');
    assert.equal(storage.getItem('td_gear_checklist'), null, 'pack state goes with it');
    assert.equal(storage.getItem('td_wp_checkins'), null, 'on-trail records go with it');
  });

  await check('leaving the designer discards an un-created draft', () => {
    const { sb, storage } = build(SCRATCH);
    assert.equal(sb.tdDiscardUncreatedDraft(), true, 'something was discarded');
    assert.equal(storage.getItem(KEY), null, 'the scratch blob is gone');
  });

  await check('the discard leaves unparsable bytes out of the way too', () => {
    const { sb, storage } = build('{not json');
    assert.equal(sb.tdDiscardUncreatedDraft(), true, 'unreadable scratch is discarded');
    assert.equal(storage.getItem(KEY), null, 'nothing can read it as a trip again');
  });

  await check('the discard NEVER removes a created trip', () => {
    for (const blob of [CREATED, LEGACY_DEPLOYED]) {
      const { sb, storage } = build(blob);
      assert.equal(sb.tdDiscardUncreatedDraft(), false, 'refused for ' + blob.slice(0, 30));
      assert.equal(storage.getItem(KEY), blob, 'the deployed trip is left byte-for-byte');
    }
  });

  await check('the discard is a no-op when nothing is stored', () => {
    const { sb, storage } = build();
    assert.equal(sb.tdDiscardUncreatedDraft(), false, 'nothing to discard');
    assert.equal(storage.getItem(KEY), null, 'and nothing appears');
  });

  process.stdout.write('\nwiring.mjs: the writer stamps the marker\n');

  await check('the CREATE TRIP writer is the ONLY place that sets `created`', () => {
    // Code lines only: the marker's own contract comment names the field, and
    // counting prose would make this check pass on a comment alone.
    const code = wiringSrc.split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const stamps = (code.match(/created:\s*true/g) || []).length;
    assert.equal(stamps, 1, 'exactly one `created: true` in the deployed-draft builder (got ' + stamps + ')');
    assert.ok(/createdAt:\s*new Date\(\)\.toISOString\(\)/.test(wiringSrc),
      'the stamp records when the trip was created');
    // The non-owner writer (tdPatchDeployedDraft) patches fields over an
    // existing blob and never mints one: the marker survives an in-place edit
    // because the patch copies onto the parsed object.
    assert.ok(/if \(!raw\) return false; \/\/ not deployed — nothing to correct/.test(wiringSrc),
      'the patch seam still refuses to mint a draft when none exists');
  });

  process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n');
  if (failures.length) {
    failures.forEach((f) => process.stdout.write('  - ' + f + '\n'));
    process.exitCode = 1;
  }
}

run();
