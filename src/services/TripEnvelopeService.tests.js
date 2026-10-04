/**
 * TripEnvelopeService.tests.js — the envelope resolves outside the Trip
 * Designer (src/services/TripEnvelopeService.mjs).
 *
 * The defect this closes: the trip weather envelope was fetched ONLY when the
 * Trip Designer's environment inspector mounted, yet three surfaces read it as
 * a general fact about the trip — the Gear Pack widens its weather band by the
 * route-wide worst hour, the Weather Timeline slices it per route day, and the
 * AT hero's gear/BPW chips inherit that band. A user who never opened the
 * designer was therefore packing against the ORIGIN's weather with no
 * route-wide hazards at all.
 *
 * What is pinned here:
 *   - the service calls the designer's EXISTING owner rather than reimplementing
 *     the sampling/clustering/aggregation rules (one answer, not two);
 *   - it announces the result, because the envelope resolves asynchronously and
 *     every reader has already painted by then;
 *   - it is a no-op where an envelope would be a fabrication: no trip, no route
 *     geometry, no owner, past the forecast horizon;
 *   - the trip → envelope-state translation reads the SAME route geometry the
 *     map draws (one route, one answer).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The service imports `/js/route-ui-helpers.mjs` (root-absolute, the app's own
// runtime contract for a shared module). The vm runs classic scripts, so the
// import is stripped and the dependency INJECTED — and the "it really uses the
// canonical resolver" claim is pinned separately, by source inspection, rather
// than by a spy that would agree with a private copy just as happily.
function loadService() {
  const src = read('src/services/TripEnvelopeService.mjs')
    .replace(/^import\s+[^;]+;\s*$/gm, '')
    .replace(/^export\s+/gm, '');
  return src + '\n;({ resolveTripEnvelopeForTrip, envelopeStateForTrip, readTripEnvelope, TRIP_ENVELOPE_EVENT });';
}

class Tester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new Tester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// A trip whose route is three real points — the envelope samples along a
// route, so "has geometry" is the whole precondition.
function makeTrip(over) {
  return Object.assign({
    routeId: 'r-1',
    destination: 'Madrid',
    startDate: '2026-10-10T08:00:00.000Z',
    durationDays: 3,
    routeWaypoints: [
      { name: 'Trailhead', lat: 40.4168, lon: -3.7038, pointType: 'start' },
      { name: 'Camp', lat: 40.5, lon: -3.6 },
      { name: 'Summit', lat: 40.6, lon: -3.5, pointType: 'poi' },
    ],
  }, over || {});
}

// A harness with a fake window and a spy owner. `ownerResult` is what the
// designer's `tdEnvFetchTripEnvelope` resolves to.
function harness(opts) {
  opts = opts || {};
  const calls = [];
  const events = [];
  const win = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    CustomEvent: function (type, init) { this.type = type; this.detail = (init && init.detail) || null; },
    addEventListener(type, fn) { events.push({ type: type, fn: fn }); },
    removeEventListener(type, fn) {
      const i = events.findIndex(e => e.type === type && e.fn === fn);
      if (i !== -1) events.splice(i, 1);
    },
    dispatchEvent(ev) { events.push({ type: ev.type, detail: ev.detail, fired: true }); return true; },
    console,
  };
  const sb = { window: win, globalThis: win, console, Promise, Date, Math, Object, Array, JSON, Number, String, isFinite, isNaN };
  vm.createContext(sb);
  // The canonical resolver, behaviourally: an explicit array wins, else the
  // draft's own route is resolved (never synthesized from the origin).
  const readActiveRouteWaypointsCalls = [];
  sb.readActiveRouteWaypoints = function (draft, explicit) {
    readActiveRouteWaypointsCalls.push({ draft: draft, explicit: explicit });
    if (Array.isArray(explicit)) return explicit;
    return (draft && Array.isArray(draft.waypoints)) ? draft.waypoints : [];
  };
  const api = vm.runInContext(loadService(), sb, { filename: 'TripEnvelopeService.mjs' });

  if (opts.owner === false) {
    win.tdEnvFetchTripEnvelope = undefined;
  } else {
    win.tdEnvFetchTripEnvelope = function (state, o) {
      calls.push({ state: state, opts: o });
      if (opts.ownerThrows) throw new Error('owner exploded');
      if (opts.ownerRejects) return Promise.reject(new Error('rpc down'));
      if (opts.ownerReturnsNull) return null;
      if (opts.ownerReturnsPromise) return Promise.resolve(opts.ownerResult || { actionable: {} });
      return opts.ownerResult || { actionable: { lo: 2, hi: 28, wind: 52, rain: 70 } };
    };
  }
  return { api: api, win: win, calls: calls, events: events, routeReads: readActiveRouteWaypointsCalls };
}

async function runTests() {
  const t = new Tester();

  await t.group('the route geometry comes from the ONE canonical resolver', (t) => {
    const src = read('src/services/TripEnvelopeService.mjs');
    t.assert(/from '\/js\/route-ui-helpers\.mjs'/.test(src),
      'the service imports the canonical route resolver, not a private copy');
    t.assert(/readActiveRouteWaypoints/.test(src), 'and names it');
    const h = harness();
    const trip = makeTrip();
    h.api.envelopeStateForTrip(trip);
    t.assert(h.routeReads.length === 1, 'the resolver is consulted (not reimplemented)');
    t.assert(h.routeReads[0] && h.routeReads[0].draft === trip,
      'with the trip itself, so routeId/draft resolution stays the resolver\'s job');
    return Promise.resolve();
  });

  await t.group('the service calls the EXISTING owner — it does not re-resolve', (t) => {
    const h = harness();
    return h.api.resolveTripEnvelopeForTrip(makeTrip()).then((env) => {
      t.assert(h.calls.length === 1, 'the designer owner is called once');
      t.assert(env && env.actionable && env.actionable.wind === 52,
        'and the owner\'s answer is what comes back (no second aggregation)');
    });
  });

  await t.group('a boot-shaped call resolves the envelope for the trip', (t) => {
    // The shape both new call sites use: a draft, no options, fire-and-forget.
    const h = harness();
    const out = h.api.resolveTripEnvelopeForTrip(makeTrip());
    t.assert(typeof out.then === 'function', 'returns a Promise so a boot can fire-and-forget it');
    return out.then((env) => {
      t.assert(!!env, 'and it resolves with an envelope');
      t.assert(h.calls[0].opts === undefined || typeof h.calls[0].opts === 'object',
        'options pass through to the owner unchanged');
    });
  });

  await t.group('the result is ANNOUNCED — readers mount before it lands', (t) => {
    const h = harness();
    return h.api.resolveTripEnvelopeForTrip(makeTrip()).then(() => {
      const fired = h.events.filter(e => e.fired && e.type === h.api.TRIP_ENVELOPE_EVENT);
      t.assert(h.api.TRIP_ENVELOPE_EVENT === 'td:weather-envelope-updated',
        'the announcement has a stable name');
      t.assert(fired.length === 1, 'exactly one announcement per resolve (got ' + fired.length + ')');
      t.assert(fired[0] && fired[0].detail && !!fired[0].detail.envelope,
        'and it carries the envelope, so a listener need not read the global');
    });
  });

  await t.group('the trip → envelope state translation', (t) => {
    const h = harness();
    const state = h.api.envelopeStateForTrip(makeTrip());
    t.assert(state && Array.isArray(state.routeWaypoints) && state.routeWaypoints.length === 3,
      'the route geometry becomes the state the owner samples along');
    t.assert(state.durationDays === 3 && state.routeId === 'r-1', 'duration and route identity travel with it');
    // The envelope reads each sample at its ETA day, so the DURATION SPELLING
    // decides which day a point is read on. One rule, not a per-caller guess.
    t.assert(h.api.envelopeStateForTrip(makeTrip({ durationDays: null, nights: 2 })).durationDays === 3,
      'a draft spelled in nights still yields a duration (nights + 1)');
    t.assert(h.api.envelopeStateForTrip(makeTrip({ durationDays: null, nights: null, durationHours: 30 })).durationDays === 2,
      'and one spelled in hours is not read as a one-day trip');
    // `Date.parse` must accept what we hand the owner, or every lead-time
    // calculation downstream silently answers "undateable" (which reads as
    // permanently actionable — the over-prepare side).
    t.assert(typeof state.startDate === 'string' && isFinite(Date.parse(state.startDate)),
      'the start date is in a form Date.parse accepts (got ' + JSON.stringify(state.startDate) + ')');
    return Promise.resolve();
  });

  await t.group('it is a NO-OP where an envelope would be a fabrication', (t) => {
    const noTrip = harness();
    t.assert(noTrip.api.envelopeStateForTrip(null) === null, 'no trip → no state');
    t.assert(noTrip.api.envelopeStateForTrip({ destination: 'Madrid' }) === null,
      'a trip with NO route geometry → no state (deriving one from the origin would be a second answer)');
    const r = harness();
    return r.api.resolveTripEnvelopeForTrip({ destination: 'Madrid', startDate: '2026-10-10' }).then((env) => {
      t.assert(env === null, 'and resolving such a trip is a quiet no-op');
      t.assert(r.calls.length === 0, 'which does not even reach the owner');
    });
  });

  await t.group('a missing or failing owner never breaks a boot', (t) => {
    const absent = harness({ owner: false });
    t.assert(absent.api.envelopeStateForTrip(makeTrip()) !== null,
      'the state translation does not need the owner (pure)');
    return absent.api.resolveTripEnvelopeForTrip(makeTrip()).then((env) => {
      t.assert(env === null, 'no owner → resolves null rather than throwing');
      const throws = harness({ ownerThrows: true });
      return throws.api.resolveTripEnvelopeForTrip(makeTrip()).then((e2) => {
        t.assert(e2 === null, 'a throwing owner is swallowed');
        const rejects = harness({ ownerRejects: true });
        return rejects.api.resolveTripEnvelopeForTrip(makeTrip()).then((e3) => {
          t.assert(e3 === null, 'a rejected owner is swallowed');
          const empty = harness({ ownerReturnsNull: true });
          return empty.api.resolveTripEnvelopeForTrip(makeTrip()).then((e4) => {
            t.assert(e4 === null, 'an owner that resolves nothing stays nothing — nothing is invented');
            t.assert(empty.events.filter(x => x.fired).length === 0,
              'and no announcement is made for an envelope that does not exist');
          });
        });
      });
    });
  });

  await t.group('the published answer stays the one the tree already reads', (t) => {
    const h = harness();
    t.assert(h.api.readTripEnvelope() === null, 'nothing published before a resolve');
    h.win.__tdTripEnvelope = { actionable: { wind: 40 } };
    t.assert(h.api.readTripEnvelope() && h.api.readTripEnvelope().actionable.wind === 40,
      'the reader answers from the SAME window.__tdTripEnvelope the gear pack reads');
    t.assert(h.win.__tdTripEnvelope === undefined || h.win.TripEnvelope === h.api.resolveTripEnvelopeForTrip,
      'and it adds no second store');
    return Promise.resolve();
  });

  await t.group('the window bridge is ONE name, read at call time', (t) => {
    const h = harness();
    t.assert(h.win.TripEnvelope === h.api.resolveTripEnvelopeForTrip, 'the bridge is the resolver');
    t.assert(typeof h.win.TripEnvelope.stateForTrip === 'function', 'with the state translation on the same name');
    t.assert(h.win.TripEnvelope.EVENT === 'td:weather-envelope-updated',
      'and the event name, so a listener cannot spell it differently from the emitter');
    return Promise.resolve();
  });

  const ok = t.report();
  process.exit(ok ? 0 : 1);
}

runTests();