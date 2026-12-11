/**
 * js/trip-lap-timer.tests.js — the trip's lap clock.
 *
 * The lap is the trip's own measure: it starts with the trip, RESETS on a
 * check-in (staying running), and is PAUSED — not restarted — by a break
 * (user request 2026-12-11).
 */
'use strict';

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

let deriveLaps;
let tripLapSnapshot;
let persistTripLaps;
let qualified = false;

function ok(cond, msg) {
  assert(cond, msg);
  console.log('  ✓ ' + msg);
}

(async () => {
  const mod = await import(pathToFileURL(path.join(__dirname, 'trip-lap-timer.mjs')).href);
  deriveLaps = mod.deriveLaps;
  tripLapSnapshot = mod.tripLapSnapshot;
  persistTripLaps = mod.persistTripLaps;
  qualified = true;
})().then(run, (err) => {
  console.error('✗ could not load js/trip-lap-timer.mjs: ' + (err && err.message));
  process.exit(1);
});

function run() {
  const MIN = 60 * 1000;
  const T0 = Date.UTC(2026, 11, 11, 10, 0, 0);

  // ── start → now, nothing else ────────────────────────────────────────────
  {
    const s = deriveLaps({ startMs: T0, nowMs: T0 + 30 * MIN, checkins: [], breaks: [] });
    ok(s.ok && s.laps.length === 1, 'a started trip states ONE lap');
    ok(s.laps[0].reason === 'start', 'and that lap began with the trip');
    ok(s.lapMs === 30 * MIN && s.totalMs === 30 * MIN,
      'a 30-minute walk reads 30 minutes (got ' + s.lapMs + ')');
    ok(!s.paused, 'and it is running');
    ok(s.laps[0].endedAt === null, 'the current lap is open');
  }

  // ── a check-in RESETS the lap and keeps it running ───────────────────────
  {
    const s = deriveLaps({
      startMs: T0,
      nowMs: T0 + 50 * MIN,
      checkins: [{ timestamp: T0 + 30 * MIN, name: 'Saddle' }],
      breaks: [],
    });
    ok(s.laps.length === 2, 'a check-in closes lap 1 and opens lap 2');
    ok(s.laps[0].ms === 30 * MIN && s.laps[0].endedAt === T0 + 30 * MIN,
      'lap 1 ran to the check-in (got ' + s.laps[0].ms + ')');
    ok(s.laps[1].reason === 'checkin' && s.laps[1].place === 'Saddle',
      'lap 2 states the check-in that started it, by name');
    ok(s.lapMs === 20 * MIN, 'and the lap clock restarted at the check-in (got ' + s.lapMs + ')');
    ok(s.totalMs === 50 * MIN, 'while the trip\'s own walking total keeps counting');
    ok(!s.paused, 'a check-in does not pause the lap');
  }

  // ── a break PAUSES the lap (it never resets it) ──────────────────────────
  {
    const s = deriveLaps({
      startMs: T0,
      nowMs: T0 + 45 * MIN,
      checkins: [],
      breaks: [{ startedAt: T0 + 20 * MIN }],
    });
    ok(s.paused && s.pausedSince === T0 + 20 * MIN, 'an open break pauses the lap');
    ok(s.lapMs === 20 * MIN, 'the lap freezes at the moment the rest began (got ' + s.lapMs + ')');
    ok(s.laps.length === 1, 'and a break does not start a new lap');
  }

  // ── a finished break costs the lap its minutes, not its identity ─────────
  {
    const s = deriveLaps({
      startMs: T0,
      nowMs: T0 + 60 * MIN,
      checkins: [],
      breaks: [{ startedAt: T0 + 20 * MIN, endedAt: T0 + 35 * MIN }],
    });
    ok(!s.paused, 'a closed break leaves the lap running');
    ok(s.lapMs === 45 * MIN, '15 minutes of rest are removed from a 60-minute lap (got ' + s.lapMs + ')');
    ok(s.totalMs === 45 * MIN, 'and from the trip\'s walking total');
    ok(s.laps.length === 1, 'with the lap still the same lap');
  }

  // ── break + check-in interleaved ─────────────────────────────────────────
  {
    const s = deriveLaps({
      startMs: T0,
      nowMs: T0 + 60 * MIN,
      checkins: [{ timestamp: T0 + 30 * MIN, name: 'Col' }],
      breaks: [{ startedAt: T0 + 10 * MIN, endedAt: T0 + 20 * MIN }],
    });
    ok(s.laps[0].ms === 20 * MIN, 'lap 1 excludes its own rest (30 min minus 10 min, got ' + s.laps[0].ms + ')');
    ok(s.laps[1].ms === 30 * MIN, 'lap 2 starts clean at the check-in (got ' + s.laps[1].ms + ')');
  }

  // ── nothing started, nothing stated ──────────────────────────────────────
  {
    const s = deriveLaps({ startMs: 0, nowMs: T0, checkins: [], breaks: [] });
    ok(!s.ok && s.lapMs === 0 && s.laps.length === 0, 'an unstarted trip states no lap');
    const bad = deriveLaps({ startMs: T0, nowMs: T0 + MIN, checkins: [null, {}, { timestamp: NaN }], breaks: 'nope' });
    ok(bad.ok && bad.laps.length === 1, 'malformed records are ignored, not fatal');
  }

  // ── the storage facade reads through the OWNER's API ─────────────────────
  {
    const T = Date.UTC(2026, 11, 12, 7, 0, 0);
    const store = {};
    const fake = {
      loadCheckins: (s, key) => (key === 'route-1' ? [{ timestamp: T + 10 * MIN, name: 'Pass' }] : []),
      loadBreaks: () => [{ startedAt: T + 25 * MIN }],
    };
    const snap = tripLapSnapshot({ routeId: 'route-1', tripStartAt: T }, {
      window: { WaypointCheckins: fake, localStorage: store },
      nowMs: T + 40 * MIN,
    });
    ok(snap.ok && snap.routeKey === 'route-1', 'the snapshot reads the ROUTE bucket the trip states');
    ok(snap.laps.length === 2 && snap.paused, 'and folds its check-ins and open break into the lap clock');
    ok(snap.lapMs === 15 * MIN, 'the running lap stops at the break (got ' + snap.lapMs + ')');
  }

  // ── the log is published into the trip record ────────────────────────────
  {
    const T = Date.UTC(2026, 11, 12, 7, 0, 0);
    let written = null;
    const win = {
      localStorage: {},
      WaypointCheckins: { loadCheckins: () => [{ timestamp: T + 5 * MIN, name: 'Cairn' }], loadBreaks: () => [] },
      TripGate: { writeGateSection: (name, value) => { written = { name, value }; return value; } },
    };
    persistTripLaps({ routeId: 'r', tripStartAt: T }, { window: win, nowMs: T + 20 * MIN });
    ok(written && written.name === 'laps', 'the lap log is written as the trip\'s own `laps` section');
    ok(written.value.laps.length === 2
      && written.value.laps[0].reason === 'start'
      && written.value.laps[1].reason === 'checkin'
      && written.value.laps[1].place === 'Cairn',
      'each row carries the reason it began, so an export can say why the lap reset');

    // A surface with no gate module is not an error: the clock still shows.
    const bare = persistTripLaps({ routeId: 'r', tripStartAt: T }, { window: { localStorage: {} }, nowMs: T + MIN });
    ok(bare === null, 'a host with no gate module leaves the derived clock as the answer');
  }

  console.log('\ntrip-lap-timer: ' + (qualified ? 'all lap-time checks passed' : 'NOT QUALIFIED'));
}
