/**
 * pace-engine-projection.tests.js — the projected-return seam (§3.9, §3.10).
 *
 * Run: node js/pace-engine-projection.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, 'pace-engine.mjs'), 'utf8');
const win = {};
const sb = { console, window: win, module: { exports: {} } };
vm.createContext(sb);
vm.runInContext(src, sb);
const PE = win.PaceEngine;

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); }
}
function group(n, fn) { console.log('\n' + n); fn(); }

group('remainingMinutes: the activity base, never a hidden default', () => {
  const hike = PE.remainingMinutes(4.4, { baseKph: 4.4 });
  assert(hike.ok === true && hike.minutes === 60, '4.4 km at 4.4 km/h = 60 min (got ' + hike.minutes + ')');
  const ride = PE.remainingMinutes(15, { baseKph: 15 });
  assert(ride.minutes === 60, '15 km at 15 km/h = 60 min — a ride is not a walk');
  assert(PE.remainingMinutes(5).minutes === 60, 'no opts → the engine default, stated not guessed');
  assert(PE.remainingMinutes(-1).ok === false, 'negative distance → ok:false');
  assert(PE.remainingMinutes('nope').ok === false, 'non-numeric → ok:false');
  assert(PE.remainingMinutes(0).minutes === 0, 'zero distance → zero minutes');
});

group('projectReturn: ahead / on plan / behind, with a dead band', () => {
  const now = Date.UTC(2026, 10, 15, 9, 7);
  const planned = Date.UTC(2026, 10, 15, 15, 10);
  // 12 km remaining at 4 km/h = 180 min + 20 min allowance → 12:27, 163 min early.
  const ahead = PE.projectReturn({
    nowMs: now, plannedAtMs: planned, remainingKm: 12, baseKph: 4,
    breakAllowanceMin: 20
  });
  assert(ahead.ok === true && ahead.movingMin === 180, 'moving minutes come from remaining km');
  assert(ahead.breakAllowanceMin === 20, 'allowance is carried, not folded into pace');
  assert(ahead.state === 'ahead', 'well before the plan is ahead (got ' + ahead.state + ')');
  assert(ahead.deltaMin === -163, 'delta is projected minus planned (got ' + ahead.deltaMin + ')');

  const behind = PE.projectReturn({
    nowMs: now, plannedAtMs: Date.UTC(2026, 10, 15, 9, 30),
    remainingKm: 12, baseKph: 2
  });
  assert(behind.state === 'behind' && behind.deltaMin > 5, 'slow pace is behind');

  // 0.2 km at 4 km/h = 3 min, planned 3 min from now → delta 0, inside the band.
  const noise = PE.projectReturn({
    nowMs: now, plannedAtMs: now + 3 * 60000, remainingKm: 0.2, baseKph: 4
  });
  assert(noise.state === 'on-plan', '3 minutes is noise, not progress (got ' + noise.state + ')');

  const unknown = PE.projectReturn({ nowMs: now, remainingKm: 12 });
  assert(unknown.ok === true && unknown.deltaMin === null && unknown.state === 'unknown',
    'no planned time → unknown, not ahead');
  assert(PE.projectReturn({ remainingKm: 12 }).ok === false, 'no clock → ok:false');
  assert(PE.projectReturn({ nowMs: now }).ok === false, 'no distance → ok:false');
});

group('breakMinutesBetween: breaks are excluded from moving time', () => {
  const t0 = Date.UTC(2026, 10, 15, 8, 0);
  const t1 = t0 + 2 * 3600000; // two hours
  const breaks = [
    { startedAt: t0 + 30 * 60000, endedAt: t0 + 45 * 60000 }, // 15
    { startedAt: t1 - 10 * 60000 }                             // open → 10
  ];
  assert(PE.breakMinutesBetween(breaks, t0, t1) === 25, 'overlapping breaks sum (got ' + PE.breakMinutesBetween(breaks, t0, t1) + ')');
  assert(PE.breakMinutesBetween([], t0, t1) === 0, 'no breaks → 0');
  assert(PE.breakMinutesBetween(null, t0, t1) === 0, 'missing list → 0');
  assert(PE.breakMinutesBetween(breaks, t1, t0) === 0, 'inverted window → 0');
  assert(PE.breakMinutesBetween([{ startedAt: t0 - 3600000, endedAt: t0 - 1800000 }], t0, t1) === 0,
    'a break outside the window does not count');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
