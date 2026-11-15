/**
 * waypoint-checkins-corrections.tests.js — undo, not a rewrite (§3.13).
 *
 * Run: node js/waypoint-checkins-corrections.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, 'waypoint-checkins.mjs'), 'utf8');
const sb = { console, module: { exports: {} } };
vm.createContext(sb);
vm.runInContext(src, sb);
const WC = sb.module.exports;

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); }
}
function group(n, fn) { console.log('\n' + n); fn(); }

const A = { wpId: 'a', routeKey: 'r1', timestamp: 1000 };
const B = { wpId: 'b', routeKey: 'r1', timestamp: 2000 };

group('the API exists (the store owns corrections)', () => {
  assert(typeof WC.removeCheckin === 'function', 'removeCheckin');
  assert(typeof WC.updateCheckin === 'function', 'updateCheckin');
  assert(typeof WC.removeBreak === 'function', 'removeBreak');
});

group('removeCheckin removes exactly the matching record', () => {
  const list = [A, B];
  const next = WC.removeCheckin(list, { wpId: 'a', routeKey: 'r1' });
  assert(next.length === 1 && next[0].wpId === 'b', 'only a is gone');
  assert(list.length === 2, 'input list is not mutated');
  assert(WC.removeCheckin(next, { wpId: 'a' }).length === 1, 'removing an absent record is a no-op');
  assert(WC.removeCheckin(list, {}).length === 2, 'an empty selector matches nothing');
  assert(WC.removeCheckin(list).length === 2, 'no selector matches nothing');
  assert(WC.removeCheckin(null, { wpId: 'a' }).length === 0, 'non-array → []');
  // Timestamp disambiguates two visits to the same stop.
  const twice = [A, Object.assign({}, A, { timestamp: 3000 })];
  const one = WC.removeCheckin(twice, { wpId: 'a', timestamp: 3000 });
  assert(one.length === 1 && one[0].timestamp === 1000, 'timestamp selector removes one visit');
});

group('updateCheckin corrects without deleting', () => {
  const list = [A, B];
  const fixed = WC.updateCheckin(list, { wpId: 'a' }, { timestamp: 1500 });
  assert(fixed.length === 2, 'record count unchanged');
  assert(fixed[0].timestamp === 1500 && fixed[0].wpId === 'a', 'timestamp corrected in place');
  assert(list[0].timestamp === 1000, 'input not mutated');
  assert(WC.updateCheckin(list, { wpId: 'a' }, { timestamp: -5 })[0].timestamp === 1000,
    'invalid timestamp refused, not half-applied');
  assert(WC.updateCheckin(list, { wpId: 'a' }, { lat: 40 })[0].lat === undefined,
    'lat without lon is refused');
  const coords = WC.updateCheckin(list, { wpId: 'a' }, { lat: 40, lon: -3 });
  assert(coords[0].lat === 40 && coords[0].lon === -3, 'a complete coordinate pair is accepted');
  assert(WC.updateCheckin(list, { wpId: 'zz' }, { timestamp: 9 })[0].timestamp === 1000,
    'no match → unchanged');
});

group('removeBreak matches by startedAt (and route)', () => {
  const breaks = [
    { routeKey: 'r1', startedAt: 100 },
    { routeKey: 'r1', startedAt: 200, endedAt: 260 }
  ];
  const next = WC.removeBreak(breaks, { startedAt: 100 });
  assert(next.length === 1 && next[0].startedAt === 200, 'only the first break is removed');
  assert(WC.removeBreak(breaks, { startedAt: 100, routeKey: 'other' }).length === 2,
    'route mismatch keeps the record');
  assert(WC.removeBreak(breaks, {}).length === 2, 'empty selector keeps everything');
  assert(WC.removeBreak(breaks).length === 2, 'missing selector keeps everything');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
