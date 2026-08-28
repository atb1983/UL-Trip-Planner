/**
 * js/pace-engine.tests.js — unit tests for the gradient-adjusted pace engine.
 *
 * Covers:
 *   1. paceForGrade — flat base, ascent slowdown, descent ease, steep-
 *      descent taper, hard floor, custom base.
 *   2. timeAtDistance — per-profile walking time, flat fallback, guards.
 *   3. etaForProfile — full-route time + average pace.
 *   4. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading mirrors js/elevation-profile.tests.js: the module is a plain
 * `.mjs` IIFE, so tests load it through a vm sandbox with a window stub.
 *
 * Run: node js/pace-engine.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPaceEngine() {
  const src = fs.readFileSync(path.join(__dirname, 'pace-engine.mjs'), 'utf8');
  const win = {};
  const sb = {
    console: console,
    window: win,
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.PaceEngine;
}

const PaceEngine = loadPaceEngine();
const { paceForGrade, timeAtDistance, etaForProfile, checkInPace } = PaceEngine;

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => {
    if (cond) { passed++; }
    else { failed++; console.log('  ✗ ' + msg); }
  });
}
function assert(t, cond, msg) { t(cond, msg); }

// ── paceForGrade ─────────────────────────────────────────────────
group('paceForGrade: flat base + ascent slowdown', (t) => {
  assert(t, Math.abs(paceForGrade(0) - 5) < 1e-9, 'flat grade → base 5 km/h');
  // +5% → 1 − 0.10 = 0.9 → 4.5
  assert(t, Math.abs(paceForGrade(5) - 4.5) < 1e-9, '+5% grade → 4.5 km/h (got ' + paceForGrade(5) + ')');
  // +25% → 1 − 0.5 = 0.5 → 2.5
  assert(t, Math.abs(paceForGrade(25) - 2.5) < 1e-9, '+25% grade → 2.5 km/h (got ' + paceForGrade(25) + ')');
  // Custom base scales the model: 6 km/h base at +5% → 5.4
  assert(t, Math.abs(paceForGrade(5, 6) - 5.4) < 1e-9, 'custom base scales the reduction (6 → 5.4 at +5%)');
});

group('paceForGrade: descent ease + steep-downhill taper', (t) => {
  // −5% → 1 + 0.06 = 1.06 → 5.3
  assert(t, Math.abs(paceForGrade(-5) - 5.3) < 1e-9, '−5% descent → 5.3 km/h (got ' + paceForGrade(-5) + ')');
  // −12% → 1 + 0.144 = 1.144 → 5.72
  assert(t, Math.abs(paceForGrade(-12) - 5.72) < 1e-9, '−12% descent → 5.72 km/h (got ' + paceForGrade(-12) + ')');
  // −20% → taper back toward base (slower than −12%)
  const d20 = paceForGrade(-20);
  assert(t, d20 < paceForGrade(-12), '−20% is slower than −12% (taper)');
  assert(t, d20 >= 0.5, '−20% stays above the floor');
});

group('paceForGrade: guards', (t) => {
  assert(t, paceForGrade(NaN) === 5, 'NaN grade → base');
  assert(t, paceForGrade(undefined) === 5, 'undefined grade → base');
  assert(t, paceForGrade(999) >= 0.5, 'extreme ascent hits the floor, never ≤ 0');
  assert(t, paceForGrade(0, 0) === 5, 'non-positive base falls back to default');
  assert(t, paceForGrade(0, -2) === 5, 'negative base falls back to default');
});

// ── timeAtDistance ───────────────────────────────────────────────
group('timeAtDistance: profile-aware walking time', (t) => {
  // 5 points over 4 km → 1 km segments. Grades: +10%, +10%, −10%, −10%.
  // Pace per segment: +10% → 4.0; −10% → 5.6.
  const pts = [100, 200, 300, 200, 100].map((elev, dist) => ({ dist, elev }));
  const half = timeAtDistance(pts, 4, 2);
  // Two +10% segments (2 km at 4.0 km/h) = 0.5 h
  assert(t, Math.abs(half.hours - 0.5) < 1e-6, 'first 2 km (two +10% segments) = 0.5 h (got ' + half.hours + ')');
  const full = timeAtDistance(pts, 4, 4);
  // 2 km at 4.0 + 2 km at 5.6 = 0.5 + 0.35714… ≈ 0.85714 h
  const expected = 0.5 + (2 / 5.6);
  assert(t, Math.abs(full.hours - expected) < 1e-6, 'full profile hours match hand math (got ' + full.hours + ')');
  assert(t, Math.abs(full.avgKph - (4 / full.hours)) < 1e-6, 'avgKph = distance/hours');
});

group('timeAtDistance: guards + flat fallback', (t) => {
  const pts = [{ elev: 100 }, { elev: 200 }];
  assert(t, Math.abs(timeAtDistance(null, 4, 2).hours - 0.4) < 1e-9, 'null pts → flat fallback (2 km @ 5 = 0.4 h)');
  assert(t, Math.abs(timeAtDistance(pts, 0, 2).hours - 0.4) < 1e-9, 'zero totalKm → flat fallback');
  assert(t, Math.abs(timeAtDistance(pts, 4, 0).hours) < 1e-9, 'zero distKm → 0 hours');
  assert(t, timeAtDistance(pts, 4, 99).hours >= 0, 'distKm beyond total clamps, never negative');
  const r = timeAtDistance(null, 4, 2, 4);
  assert(t, Math.abs(r.hours - 0.5) < 1e-9, 'flat fallback respects custom base (2 km @ 4 = 0.5 h)');
});

// ── etaForProfile ────────────────────────────────────────────────
group('etaForProfile: full-route ETA + average pace', (t) => {
  const pts = [100, 200, 300, 200, 100].map((elev, dist) => ({ dist, elev }));
  const full = etaForProfile(pts, 4);
  const expected = 0.5 + (2 / 5.6);
  assert(t, Math.abs(full.hours - expected) < 1e-6, 'matches timeAtDistance full-profile hours');
  assert(t, full.avgKph < 5, 'average pace slower than flat base on a net-uphill profile');
  const flat = etaForProfile(null, 4);
  assert(t, Math.abs(flat.hours - 0.8) < 1e-9, 'null pts → flat fallback (4 km @ 5 = 0.8 h)');
  const empty = etaForProfile(pts, 0);
  assert(t, empty.hours === 0, 'no distance → 0 hours');
});

// ── PR-TF.9: checkInPace (real vs planned) ───────────────────────
group('checkInPace: real pace from first/last check-in vs plan', (t) => {
  // ~1.11 km apart (1° lat); 30 min elapsed → ~2.22 km/h real.
  const checkins = [
    { timestamp: '2026-08-28T08:00:00Z', lat: 40, lon: 0 },
    { timestamp: '2026-08-28T08:30:00Z', lat: 40.01, lon: 0 },
  ];
  const res = checkInPace(checkins, {});
  assert(t, res.ok === true, 'ok with 2 coordinate check-ins');
  assert(t, res.realKph > 2.1 && res.realKph < 2.3, 'real pace ≈2.2 km/h, got ' + res.realKph);
  assert(t, res.plannedKph === 5, 'flat plan defaults to base 5 km/h');
  // 1.11 km @ 5 = 0.222h planned vs 0.5h actual → 16-17 min behind.
  assert(t, res.minutesAhead < 0, 'slower than plan → behind');
  assert(t, /behind/.test(res.label), 'label says behind');
  assert(t, Math.abs(res.minutesAhead) >= 16 && Math.abs(res.minutesAhead) <= 17, 'behind by ~16-17 min, got ' + res.minutesAhead);
});
group('checkInPace: ahead when faster, elevation-aware plan', (t) => {
  const checkins = [
    { timestamp: '2026-08-28T08:00:00Z', lat: 40, lon: 0 },
    { timestamp: '2026-08-28T08:10:00Z', lat: 40.01, lon: 0 }, // ~6.7 km/h
  ];
  const res = checkInPace(checkins, {});
  assert(t, res.minutesAhead > 0, 'faster than plan → ahead');
  assert(t, /ahead/.test(res.label), 'label says ahead');
  // Steep ascent plan → slower planned pace → ahead widens.
  const steep = checkInPace(checkins, {
    elevPts: [{ elev: 0 }, { elev: 600 }],
    totalKm: 1.11,
  });
  assert(t, steep.ok === true, 'elevation-aware plan computes');
  assert(t, steep.plannedKph < 5, 'ascent lowers planned pace below flat base');
});
group('checkInPace: never fabricates without 2 coordinate check-ins', (t) => {
  assert(t, checkInPace([], {}).ok === false, 'no check-ins → not ok');
  assert(t, checkInPace([{ timestamp: 'x', lat: 1, lon: 1 }], {}).ok === false, 'single check-in → not ok');
  assert(t, checkInPace([
    { timestamp: '2026-08-28T08:00:00Z', lat: 1, lon: 1 },
    { timestamp: '2026-08-28T08:30:00Z' }, // no coords
  ], {}).ok === false, 'missing coords → not ok');
});

// ── Exposure contract ────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof PaceEngine.paceForGrade === 'function', 'paceForGrade exported');
  assert(t, typeof PaceEngine.timeAtDistance === 'function', 'timeAtDistance exported');
  assert(t, typeof PaceEngine.etaForProfile === 'function', 'etaForProfile exported');
  const src = fs.readFileSync(path.join(__dirname, 'pace-engine.mjs'), 'utf8');
  assert(t, /window\.PaceEngine\s*=/.test(src), 'attaches window.PaceEngine');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
