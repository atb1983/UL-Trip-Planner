/**
 * TrailProgress.tests.js — the one progress projection.
 *
 * Pins the cases that used to disagree across surfaces: a finished round trip,
 * a one-way with no return, a one-point round trip at 50%, unknown distance,
 * a camp-in that must not tick a stop, and an early finish that must not round
 * to 100%.
 *
 * Run: node src/services/TrailProgress.tests.js
 */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; } else { failed++; console.log('  ✗ ' + msg); }
}
function group(name, fn) { console.log('\n' + name); fn(); }

function at(iso) { return new Date(iso).getTime(); }

(async function main() {
  const mod = await import(pathToFileURL(path.join(__dirname, 'TrailProgress.mjs')).href);
  const build = mod.buildTrailProgress;

  const stops = [
    { id: 'a', name: 'Trailhead' },
    { id: 'b', name: 'Fuente' },
    { id: 'c', name: 'Collado' },
    { id: 'd', name: 'Refugio' }
  ];
  const legs = [5.1, 5.7, 3.4, 4.2];

  group('round trip: the return is a checkpoint, not a waypoint', () => {
    const base = { waypoints: stops, legsKm: legs, returnWpId: 'ret', returnName: 'Trailhead' };

    const none = build(base);
    assert(none.total === 5, 'four stops + return role = five checkpoints (got ' + none.total + ')');
    assert(none.percent === 0, 'nothing checked → 0%');
    assert(none.next && none.next.id === 'a' && none.next.role === 'stop', 'next is the first stop');
    assert(none.lastArrival === null, 'no arrival before the first check-in');
    assert(none.complete === false, 'not complete');

    const atTrailhead = build(Object.assign({}, base, {
      checkins: [{ wpId: 'a', timestamp: at('2026-11-15T07:44:00Z') }]
    }));
    assert(atTrailhead.percent === 0, 'standing at the trailhead is 0%');
    assert(atTrailhead.lastArrival && atTrailhead.lastArrival.name === 'Trailhead',
      'lastArrival answers where I am');

    const throughRefugio = build(Object.assign({}, base, {
      checkins: ['a', 'b', 'c', 'd'].map((id, i) => ({
        wpId: id, timestamp: at('2026-11-15T07:44:00Z') + i * 3600000
      }))
    }));
    assert(throughRefugio.percent === 77,
      'last outbound stop is not the end of a round trip (got ' + throughRefugio.percent + '%)');
    assert(throughRefugio.complete === false, 'still not complete without the return');
    assert(throughRefugio.next && throughRefugio.next.role === 'return', 'next is the return role');

    const done = build(Object.assign({}, base, {
      checkins: ['a', 'b', 'c', 'd', 'ret'].map((id, i) => ({
        wpId: id, timestamp: at('2026-11-15T07:44:00Z') + i * 3600000
      }))
    }));
    assert(done.percent === 100, 'returned → 100% (got ' + done.percent + '%)');
    assert(done.complete === true && done.terminalReached === true, 'return recorded → complete');
    assert(done.next === null, 'nothing left to check in');
  });

  group('one-way: no return is invented', () => {
    const one = build({
      waypoints: [{ id: 'a', name: 'Start' }, { id: 'b', name: 'Finish' }],
      legsKm: [10],
      checkins: [{ wpId: 'a', timestamp: at('2026-11-15T08:00:00Z') },
        { wpId: 'b', timestamp: at('2026-11-15T11:00:00Z') }]
    });
    assert(one.total === 2, 'two stops, no +1 (got ' + one.total + ')');
    assert(one.percent === 100, 'destination checked → 100%');
    assert(one.next === null, 'no return offered');
    assert(one.shape === 'minimal', 'two stops is the minimal shape');
  });

  group('one-point round trip: 0 / 50 / 100', () => {
    const base = { waypoints: [{ id: 'a', name: 'Ciudad Real' }], returnWpId: 'ret' };
    assert(build(base).percent === 0, 'before departure → 0%');
    const out = build(Object.assign({}, base, {
      checkins: [{ wpId: 'a', timestamp: at('2026-11-15T08:00:00Z') }]
    }));
    assert(out.percent === 50, 'outbound check-in → 50% (got ' + out.percent + '%)');
    assert(out.complete === false, 'the turn is not the finish');
    const back = build(Object.assign({}, base, {
      checkins: [{ wpId: 'a', timestamp: at('2026-11-15T08:00:00Z') },
        { wpId: 'ret', timestamp: at('2026-11-15T09:00:00Z') }]
    }));
    assert(back.percent === 100 && back.complete === true, 'return → 100% and complete');
  });

  group('unknown distance falls back to checkpoints and says so', () => {
    const p = build({
      waypoints: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
      returnWpId: 'ret',
      checkins: [{ wpId: 'wp-0', timestamp: 1 }]
    });
    assert(p.distanceKnown === false, 'distanceKnown is false');
    assert(p.totalKm === null && p.doneKm === null, 'no invented kilometres');
    assert(p.percent === 0, 'first stop is still 0%');
    assert(p.total === 4, 'three stops + return = four checkpoints');
  });

  group('camp records do not move the progress pointer', () => {
    const p = build({
      waypoints: [{ id: 'a' }, { id: 'b' }],
      legsKm: [4],
      checkins: [
        { wpId: 'a', timestamp: at('2026-11-15T08:00:00Z') },
        { wpId: 'b', kind: 'camp-in', timestamp: at('2026-11-15T18:00:00Z') }
      ]
    });
    assert(p.percent === 0, 'camp-in at b does not tick b (got ' + p.percent + '%)');
    assert(p.next && p.next.id === 'b', 'b is still next');
    assert(p.lastArrival && p.lastArrival.id === 'a', 'last arrival is still a');
  });

  group('an early finish keeps the reached percentage', () => {
    const p = build({
      waypoints: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      legsKm: [4, 4],
      finishedEarly: true,
      checkins: [{ wpId: 'a', timestamp: 1 }, { wpId: 'b', timestamp: 2 }]
    });
    assert(p.percent === 50, 'half the distance is half the trip');
    assert(p.complete === false, 'early finish is not completion');
    assert(p.finishedEarly === true, 'the flag is carried, not inferred');
  });

  group('empty input is a refusal, not a zero', () => {
    const p = build({ waypoints: [] });
    assert(p.ok === false && p.reason === 'no-waypoints', 'no route → ok:false');
  });

  // ── A new trip must not inherit the previous trip's check-ins ──────────
// Start-only trips share the 'default' bucket and the ids 'wp-0'/'wp-return',
// so a stale pair from the trip that just ended read as a complete loop.
{
  const started = Date.parse('2026-11-15T22:02:00Z');
  const stale = [
    { wpId: 'wp-0', timestamp: started - 86400000 },
    { wpId: 'wp-return', timestamp: started - 86400000 + 60000 }
  ];
  const fresh = [{ wpId: 'wp-0', timestamp: started + 60000 }];
  const shape = {
    waypoints: [{ id: 'wp-0', name: 'ciudad real', lat: 38.9, lon: -3.9 }],
    returnWpId: 'wp-return',
    returnName: 'Return to ciudad real'
  };
  const inherited = build(Object.assign({}, shape, { checkins: stale, since: started }));
  assert(inherited.complete === false, 'yesterday\'s records do not close today\'s loop');
  assert(inherited.percent === 0, 'and they contribute no progress (got ' + inherited.percent + '%)');
  const once = build(Object.assign({}, shape, {
    checkins: stale.concat(fresh), since: started
  }));
  assert(once.complete === false, 'the start alone is not the return');
  assert(once.next && once.next.id === 'wp-return', 'the return is still waiting');
  const closed = build(Object.assign({}, shape, {
    checkins: stale.concat(fresh, [{ wpId: 'wp-return', timestamp: started + 120000 }]),
    since: started
  }));
  assert(closed.complete === true && closed.percent === 100, 'only an explicit return check-in closes the loop');
  const legacy = build(Object.assign({}, shape, { checkins: stale.concat(fresh) }));
  assert(legacy.complete === true, 'without a stated start the old behaviour remains: records are trusted');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) process.exitCode = 1;
})();
