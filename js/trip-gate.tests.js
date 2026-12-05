/**
 * Unit tests for `js/trip-gate.mjs` — the trip record's shared sections.
 *
 * Pins the contract every surface relies on:
 *   1. the plan section round-trips (meals with servings/grams, hydration rows)
 *   2. it is BOUNDED and deduplicated on the way in
 *   3. an EMPTY plan is not a section (a caller keeps its own derivation)
 *   4. reserved sections REFUSE reads and writes — no second source of truth
 *   5. a write merges into the stored draft without dropping other fields
 *   6. a write republishes `td:trip-gate-changed` once, with the section name
 *   7. a trip saved before the gate answers null (fallback, not an error)
 *   8. `persist: false` never calls the server, and the debounced save is one
 *
 * Run with:    node js/trip-gate.tests.js   (also wired into npm test)
 */

'use strict';

const path = require('path');
const fs = require('fs');

const SRC = fs.readFileSync(path.join(__dirname, 'trip-gate.mjs'), 'utf8');
const DATA_URL = 'data:text/javascript;base64,' + Buffer.from(SRC, 'utf8').toString('base64');

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) { this.passed++; return; }
    this.failed++;
    this.failures.push(msg);
    console.log('  \u2717 ' + msg);
  }

  equal(actual, expected, msg) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    this.assert(a === e, msg + (a === e ? '' : ' (got ' + a + ', want ' + e + ')'));
  }

  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed) {
      console.log('\nFailures:');
      for (const f of this.failures) console.log('  - ' + f);
    }
    return this.failed ? 1 : 0;
  }
}

/** A `window` with the pieces the gate writes through. */
function buildWindow(initial) {
  const storage = Object.assign({}, initial || {});
  const events = [];
  const rpc = [];
  const timers = [];
  const timersApi = [];
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; },
    },
    API: {
      rpc: (...args) => { rpc.push(args); return Promise.resolve({ success: true }); },
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) { this.type = type; this.detail = init && init.detail; }
    },
    dispatchEvent: (ev) => { events.push(ev); return true; },
    setTimeout: (fn, ms) => {
      // Recorded, not run: a test that wants the save flushes it by hand, so the
      // debounce is observable instead of a race.
      timers.push({ fn, ms });
      return timers.length;
    },
    tdDraftKey: () => 'td_shell_designer_draft',
  };
  return { win, storage, events, rpc, timers, timersApi };
}

(async () => {
  const tester = new SimpleTester();
  const mod = await import(DATA_URL);
  const {
    readGate,
    readGateSection,
    withGateSection,
    writeGateSection,
    normalizePlanMealRow,
    TRIP_GATE_FIELD,
    gateSnapshot,
    TRIP_GATE_EVENT,
    _resetGateSave,
  } = mod;

  await tester.group('the plan section round-trips', (t) => {
    const draft = withGateSection({}, 'plan', {
      meals: [{ id: 'oats', name: 'Oat porridge', servings: 2, grams: 240, icon: '\u{1F963}' }],
      hydration: [{ key: 'water', name: 'Water Carry 4.3L', grams: 4300, amount: 4.3 }],
    });
    const plan = readGateSection(draft, 'plan');
    t.equal(plan.meals.map((m) => [m.name, m.servings, m.grams]), [['Oat porridge', 2, 240]],
      'the meal states its servings and grams');
    t.equal(plan.hydration.map((h) => [h.key, h.name, h.grams, h.amount]),
      [['water', 'Water Carry 4.3L', 4300, 4.3]], 'and the water row states key, name, grams, amount');
    t.equal(plan.owner, 'hydrationAndNutrition', 'the section names its owner');
    t.assert(typeof plan.updatedAt === 'string' && plan.updatedAt.length > 10, 'and stamps when it was written');
    t.equal(draft.tripGate.v, 1, 'the document is versioned');
  });

  await tester.group('a section is bounded and deduplicated', (t) => {
    const meals = [];
    for (let i = 0; i < 80; i++) meals.push({ id: 'm' + i, name: 'Meal ' + i, servings: 1, grams: 100 });
    meals.push({ id: 'm0', name: 'Meal 0 again', servings: 1, grams: 100 });
    const plan = readGateSection(withGateSection({}, 'plan', { meals }), 'plan');
    t.equal(plan.meals.length, 60, 'the meal list is capped at 60');
    t.equal(plan.meals.filter((m) => m.id === 'm0').length, 1, 'and one id states one row');

    const huge = normalizePlanMealRow({ name: 'x'.repeat(400), grams: 1e9, servings: -3 });
    t.equal(huge.name.length, 160, 'a name is clipped to 160 characters');
    t.equal(huge.grams, 200000, 'and grams are capped');
    t.equal(huge.servings, 1, 'a nonsense servings count becomes one');
    t.equal(normalizePlanMealRow({ name: 'No weight', grams: 0 }), null, 'a row with no weight is not a row');
  });

  await tester.group('an empty plan is the absence of a section', (t) => {
    t.equal(withGateSection({}, 'plan', { meals: [], hydration: [] }).tripGate.sections.plan, undefined,
      'nothing to state leaves the section empty');
    const prior = withGateSection({}, 'plan', { meals: [{ id: 'a', name: 'A', servings: 1, grams: 10 }] });
    const cleared = withGateSection(prior, 'plan', { meals: [] });
    t.equal(readGateSection(cleared, 'plan'), null,
      'and a plan that empties out clears the section rather than leaving a stale one');
  });

  await tester.group('the gear section is a bounded snapshot of the list', (t) => {
    const rows = [];
    for (let i = 0; i < 700; i++) rows.push({ name: 'Item ' + i, weight: 100, category: 'Shelter', sub: 'Tent', packed: i % 2 === 0 });
    rows.push({ name: '', weight: 10 });
    const draft = withGateSection({}, 'gear', { rows });
    const gear = readGateSection(draft, 'gear');
    t.equal(gear.rows.length, 500, 'the list is capped at 500 rows');
    t.equal(gear.count, 500, 'and states how many it holds');
    t.equal(gear.rows[0].packed, true, 'packed state travels with the row');
    t.equal(gear.rows[1].packed, false, 'and an unpacked row says so');
    t.equal(gear.owner, 'gearPackCore', 'the section names its owner');
    t.equal(withGateSection({}, 'gear', { rows: [{ name: '' }] }).tripGate.sections.gear, undefined,
      'a list with no named row states nothing');
  });

  await tester.group('the route section keeps only real coordinates', (t) => {
    const draft = withGateSection({}, 'route', {
      start: { name: 'Sierra', lat: 37.7, lng: -119.5 },
      end: 'Whitney',
      waypoints: [
        { name: 'Camp 1', lat: 37.8, lng: -119.3 },
        { name: 'Nowhere', lat: 999, lng: 0 },
        [37.9, -119.2],
        'Trailhead',
      ],
      distanceKm: 42.123,
      shape: 'loop',
    });
    const route = readGateSection(draft, 'route');
    t.equal(route.start, { name: 'Sierra', lat: 37.7, lng: -119.5 }, 'the start point keeps its coordinates');
    t.equal(route.waypoints[0].name, 'Camp 1', 'a named waypoint survives');
    t.equal(route.waypoints[1].name, 'Nowhere', 'a waypoint with impossible coordinates keeps only its name');
    t.equal([route.waypoints[1].lat, route.waypoints[1].lng], [null, null], 'and states no position');
    t.equal([route.waypoints[2].lat, route.waypoints[2].lng], [37.9, -119.2], 'a [lat, lng] pair is understood');
    t.equal(route.waypoints[3].name, 'Trailhead', 'a bare name is a waypoint');
    t.equal(route.distanceKm, 42.12, 'the distance is rounded');
    t.equal(route.shape, 'loop', 'and the shape is kept');
    t.equal(withGateSection({}, 'route', { waypoints: [] }).tripGate.sections.route, undefined,
      'a route with no points states nothing');
  });

  await tester.group('the timeline section groups stops and camps by day', (t) => {
    const draft = withGateSection({}, 'timeline', {
      days: [
        { date: '2026-12-05', items: [{ title: 'Trailhead', at: '08:00', kind: 'stop' }, { name: 'Camp A', kind: 'camp' }] },
        { date: '2026-12-06', items: [{ title: '' }] },
        { items: [] },
      ],
    });
    const timeline = readGateSection(draft, 'timeline');
    t.equal(timeline.days.length, 2, 'two days with something in them');
    t.equal(timeline.days[0].items.map((i) => [i.title, i.at, i.kind]),
      [['Trailhead', '08:00', 'stop'], ['Camp A', '', 'camp']], 'each item states title, time and kind');
    t.equal(timeline.days[1].items.length, 0, 'a day whose items state no title keeps the day, not the row');
  });

  await tester.group('gateSnapshot states only the sections the trip has', (t) => {
    const draft = withGateSection(withGateSection({}, 'plan', {
      meals: [{ id: 'oats', name: 'Oat porridge', servings: 2, grams: 240 }],
    }), 'route', { start: { name: 'Sierra' } });
    const snap = gateSnapshot(draft);
    t.equal(Object.keys(snap).sort(), ['plan', 'route'], 'the two stated sections appear, the rest do not');
    t.equal(snap.plan.meals[0].name, 'Oat porridge', 'with their content');
    t.equal(gateSnapshot({ origin: 'Sierra' }), {}, 'a trip with no gate states nothing at all');
  });

  await tester.group('an unknown section is refused', (t) => {
    const env = buildWindow({ td_shell_designer_draft: JSON.stringify({ origin: 'Sierra' }) });
    t.equal(writeGateSection('nonsense', {}, { window: env.win, persist: false }), null,
      'a write to an unknown section is refused');
    t.equal(readGateSection({ tripGate: { sections: { nonsense: { x: 1 } } } }, 'nonsense'), null,
      'and an unknown section never reads back');
  });

  await tester.group('a write merges into the stored draft', (t) => {
    _resetGateSave();
    const env = buildWindow({
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', destination: 'Whitney', tripId: 'T1' }),
    });
    const written = writeGateSection('plan', {
      meals: [{ id: 'oats', name: 'Oat porridge', servings: 2, grams: 240 }],
    }, { window: env.win, persist: false });
    t.equal(written.meals.length, 1, 'the section is written');
    const stored = JSON.parse(env.storage.td_shell_designer_draft);
    t.equal([stored.origin, stored.destination, stored.tripId], ['Sierra', 'Whitney', 'T1'],
      'every field this module does not own survives');
    t.equal(stored[TRIP_GATE_FIELD].sections.plan.meals[0].name, 'Oat porridge',
      'and the plan rides in the draft');
    t.equal(readGateSection(stored, 'plan').meals[0].grams, 240, 'a reader of the stored draft sees it');
    t.equal(env.events.length, 1, 'the change is published once');
    t.equal([env.events[0].type, env.events[0].detail.section], [TRIP_GATE_EVENT, 'plan'],
      'and it names the section that changed');
    t.equal(env.timers.length, 0, 'persist:false schedules no server save');
  });

  await tester.group('the server save is one debounced write', (t) => {
    _resetGateSave();
    const env = buildWindow({ td_shell_designer_draft: JSON.stringify({ origin: 'Sierra' }) });
    writeGateSection('plan', { meals: [{ id: 'a', name: 'A', servings: 1, grams: 10 }] }, { window: env.win });
    writeGateSection('plan', {
      meals: [{ id: 'a', name: 'A', servings: 3, grams: 30 }],
    }, { window: env.win });
    t.equal(env.timers.length, 1, 'two writes in a row schedule ONE save');
    t.equal(env.rpc.length, 0, 'and nothing is sent before it fires');
    env.timers[0].fn();
    t.equal(env.rpc.length, 1, 'the debounced save sends the draft once');
    t.equal(env.rpc[0][0], 'saveTripDraft', 'through the existing draft writer');
    t.equal(env.rpc[0][1], 'active', 'for the active trip');
    t.equal(env.rpc[0][2].tripGate.sections.plan.meals[0].grams, 30,
      'carrying the LATEST section, not the first');
  });

  await tester.group('an offline save is QUEUED, never dropped', (t) => {
    _resetGateSave();
    const env = buildWindow({ td_shell_designer_draft: JSON.stringify({ origin: 'Sierra' }) });
    const queued = [];
    env.win.API.rpc = () => Promise.reject(new Error('Failed to fetch'));
    env.win.OfflineOutbox = {
      enqueue(kind, payload, opts) { queued.push({ kind, payload, opts }); return Promise.resolve({}); },
    };
    writeGateSection('plan', { meals: [{ id: 'oats', name: 'Oat porridge', servings: 2, grams: 240 }] }, { window: env.win });
    t.equal(env.timers.length, 1, 'the save is scheduled');
    env.timers[0].fn();
    return Promise.resolve().then(() => Promise.resolve()).then(() => {
      t.equal(queued.length, 1, 'a rejected save enqueues one outbox item');
      t.equal(queued[0].kind, 'trip.save', 'as a trip save');
      t.equal(queued[0].opts.idempotencyKey, 'trip.save::active',
        'under the designer\u2019s own key, so the two collapse into one item');
      t.equal(queued[0].payload[1].tripGate.sections.plan.meals[0].grams, 240,
        'carrying the merged draft (the plan rides with the trip fields)');
      t.equal(JSON.parse(env.storage.td_shell_designer_draft).tripGate.sections.plan.meals[0].name,
        'Oat porridge', 'and the local draft is already written');
    });
  });

  await tester.group('a save with no outbox still keeps the local draft', (t) => {
    _resetGateSave();
    const env = buildWindow({ td_shell_designer_draft: JSON.stringify({ origin: 'Sierra' }) });
    env.win.API.rpc = () => Promise.reject(new Error('Failed to fetch'));
    writeGateSection('plan', { meals: [{ id: 'a', name: 'A', servings: 1, grams: 10 }] }, { window: env.win });
    env.timers[0].fn();
    t.equal(JSON.parse(env.storage.td_shell_designer_draft).tripGate.sections.plan.meals[0].name, 'A',
      'the draft on disk is the answer when nothing can queue it');
  });

  await tester.group('a trip saved before the gate answers null', (t) => {
    const legacy = { origin: 'Sierra', destination: 'Whitney', tripId: 'legacy' };
    t.equal(readGate(legacy), null, 'no gate document');
    t.equal(readGateSection(legacy, 'plan'), null, 'no plan section');
    t.equal(readGate(null), null, 'and no draft is not an error');
    t.equal(readGate('not a draft'), null, 'nor is a nonsense value');
    t.equal(readGateSection({ tripGate: { sections: {} } }, 'plan'), null,
      'a gate that states nothing still answers null for its empty section');
  });

  process.exitCode = tester.report();
})();
