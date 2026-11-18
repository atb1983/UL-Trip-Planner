/**
 * TrailTimeline.tests.js — the chronology projection is pure and ordered.
 *
 * Run: node src/services/TrailTimeline.tests.js
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The module is ESM; load it into a sandbox the same way the browser build
// resolves it (its only import is the sibling id rule, inlined here).
const here = __dirname;
const tpSrc = fs.readFileSync(path.join(here, 'TrailProgress.mjs'), 'utf8')
  .replace(/^export default[\s\S]*$/m, '')
  .replace(/^export /gm, '');
const ttlSrc = fs.readFileSync(path.join(here, 'TrailTimeline.mjs'), 'utf8')
  .replace(/^import\s+[^;]+;\s*$/gm, '')
  .replace(/^export default[\s\S]*$/m, '')
  .replace(/^export /gm, '');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(tpSrc + '\n' + ttlSrc + '\nmodule.exports = { waypointId: waypointId, buildTrailTimeline: buildTrailTimeline };', sandbox);
const { buildTrailTimeline } = sandbox.module.exports;

let passed = 0;
const failures = [];
function check(cond, msg) {
  if (cond) { passed++; } else { failures.push(msg); console.log('  ✗ ' + msg); }
}

const WPS = [
  { id: 'a', name: 'Trailhead' },
  { id: 'b', name: 'Fuente' },
  { id: 'c', name: 'Refugio' },
];

// 1. Arrivals are ordered by time, never by storage order.
{
  const out = buildTrailTimeline({
    waypoints: WPS,
    checkins: [
      { wpId: 'b', timestamp: 2000 },
      { wpId: 'a', timestamp: 1000 },
    ],
  });
  check(out.past.length === 2, 'two rows (got ' + out.past.length + ')');
  check(out.past[0].name === 'Trailhead' && out.past[1].name === 'Fuente',
    'rows follow the clock, not the record order');
  check(out.past[0].kind === 'arrive', 'a record with no kind is an arrival');
}

// 2. A record whose stop is not in THIS route is not an arrival here (user
//    report 2026-11: an orphan record rendered as "Arrived " with no place).
{
  const out = buildTrailTimeline({ waypoints: WPS, checkins: [{ wpId: 'zz', timestamp: 5 }] });
  check(out.past.length === 0,
    'an unplaceable arrival is dropped, never an arrival with no place');
  const ret = buildTrailTimeline({
    waypoints: WPS,
    checkins: [{ wpId: 'wp-return', timestamp: 5 }],
    returnId: 'wp-return',
    returnName: 'Trailhead',
  });
  check(ret.past.length === 1 && ret.past[0].kind === 'return' && ret.past[0].name === 'Trailhead',
    'the synthetic return role is named and reads as a return, not an arrival');
  const orphanReturn = buildTrailTimeline({ waypoints: WPS, checkins: [{ wpId: 'wp-return', timestamp: 5 }] });
  check(orphanReturn.past.length === 0,
    'a return record on a one-way trip is dropped too');
}

// 3. Camp records keep their kind (they never become arrivals).
{
  const out = buildTrailTimeline({
    waypoints: WPS,
    checkins: [
      { wpId: 'b', timestamp: 100, kind: 'camp-in' },
      { wpId: 'b', timestamp: 200, kind: 'camp-out' },
    ],
  });
  check(out.past.map((r) => r.kind).join(',') === 'camp-in,camp-out',
    'camp kinds survive the projection');
}

// 4. Breaks: a closed one states its minutes, a running one states none.
{
  const out = buildTrailTimeline({
    waypoints: WPS,
    checkins: [{ wpId: 'a', timestamp: 1000 }],
    breaks: [
      { startedAt: 1000, endedAt: 1000 + 7 * 60000 },
      { startedAt: 5000 },
    ],
  });
  const br = out.past.filter((r) => r.kind === 'break');
  check(br.length === 2, 'both break records become rows');
  check(br[0].minutes === 7, 'a closed break states its minutes (got ' + br[0].minutes + ')');
  check(br[1].minutes === null, 'a running break invents no duration');
  check(out.past[0].kind === 'arrive' && out.past[1].kind === 'break',
    'the rows stay chronological across kinds');
}

// 5. next/complete come from the projection, and nothing else is derived.
{
  const progress = {
    next: { id: 'b', name: 'Fuente', role: 'stop', index: 1 },
    complete: false,
  };
  const out = buildTrailTimeline({ waypoints: WPS, checkins: [], progress });
  check(out.next && out.next.name === 'Fuente' && out.next.role === 'stop',
    'the next row is the projection next');
  check(out.complete === false, 'complete is the projection answer');
  const done = buildTrailTimeline({ waypoints: WPS, checkins: [], progress: { next: null, complete: true } });
  check(done.complete === true && done.next === null, 'a completed trip has no next row');
}

// 6. Every row carries the selector its own correction needs (§3.13), so the
//    renderer can call removeCheckin / removeBreak without re-reading storage
//    and guessing which record the row came from.
{
  const out = buildTrailTimeline({
    waypoints: WPS,
    checkins: [{ wpId: 'b', timestamp: 2000 }],
    breaks: [{ startedAt: 3000, endedAt: 3000 + 60000 }],
  });
  check(out.past[0].wpId === 'b' && out.past[0].timestamp === 2000,
    'an arrival row names its record (wpId + timestamp)');
  check(out.past[1].startedAt === 3000,
    'a break row names its start, the only key removeBreak matches on');
}

// 7. Empty input is an empty chronology, never a fabricated row.
{
  const out = buildTrailTimeline({});
  check(out.past.length === 0 && out.next === null && out.complete === false,
    'no waypoints, no records, no rows');
}

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
