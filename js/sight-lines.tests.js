/**
 * js/sight-lines.tests.js — unit tests for the bearing / sight-line compass
 * module (PR-TF.3).
 *
 * Covers:
 *   1. bearingBetween — known cardinal bearings (N/E/S/W).
 *   2. distanceKm — haversine on a known 1°-lat separation.
 *   3. relativeBearing — left/right turn sign + dead-ahead.
 *   4. compassCardinal — 8-point mapping + wraparound.
 *   5. sightLine — the full descriptor (bearing, distance, cardinal, turn).
 *   6. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.SightLines, so it loads through a vm sandbox.
 *
 * Run: node js/sight-lines.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadSightLines() {
  const src = fs.readFileSync(path.join(__dirname, 'sight-lines.mjs'), 'utf8');
  const win = { SightLines: undefined };
  const sb = { console: console, window: win, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: {}, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.SightLines;
}

const SL = loadSightLines();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

function near(a, b, tol) { tol = tol === undefined ? 1e-6 : tol; return Math.abs(a - b) <= tol; }

const ORIGIN = { lat: 0, lon: 0 };
const NORTH = { lat: 1, lon: 0 };   // due north
const EAST  = { lat: 0, lon: 1 };   // due east (equator)
const SOUTH = { lat: -1, lon: 0 };  // due south
const WEST  = { lat: 0, lon: -1 };  // due west

// ── bearingBetween ────────────────────────────────────────────────
group('bearingBetween: cardinal headings', (t) => {
  assert(t, near(SL.bearingBetween(ORIGIN, NORTH), 0), 'due north → 0°');
  assert(t, near(SL.bearingBetween(ORIGIN, EAST), 90), 'due east → 90°');
  assert(t, near(SL.bearingBetween(ORIGIN, SOUTH), 180), 'due south → 180°');
  assert(t, near(SL.bearingBetween(ORIGIN, WEST), 270), 'due west → 270°');
  // A NE target sits between 0 and 90.
  assert(t, SL.bearingBetween(ORIGIN, { lat: 1, lon: 1 }) > 0 && SL.bearingBetween(ORIGIN, { lat: 1, lon: 1 }) < 90,
    'NE target is between 0° and 90°');
});

// ── distanceKm ────────────────────────────────────────────────────
group('distanceKm: haversine', (t) => {
  // 1° of latitude ≈ 111.19 km.
  const d = SL.distanceKm(ORIGIN, NORTH);
  assert(t, near(d, 111.195, 0.5), '1° lat ≈ 111.2 km (got ' + d.toFixed(2) + ')');
  // Same point → 0.
  assert(t, near(SL.distanceKm(ORIGIN, ORIGIN), 0), 'zero distance for identical points');
});

// ── relativeBearing ───────────────────────────────────────────────
group('relativeBearing: turn sign + dead-ahead', (t) => {
  // Heading north (0°), target due east → turn right +90°.
  assert(t, near(SL.relativeBearing(0, ORIGIN, EAST), 90), 'face N, target E → turn +90° (right)');
  // Heading east (90°), target due north → turn left −90°.
  assert(t, near(SL.relativeBearing(90, ORIGIN, NORTH), -90), 'face E, target N → turn −90° (left)');
  // Heading north (0°), target due north → 0° dead ahead.
  assert(t, near(SL.relativeBearing(0, ORIGIN, NORTH), 0), 'face N, target N → turn 0°');
  // Wrap-around: heading 350°, target due north(0°) → +10; heading 10°, target 350° → −20.
  assert(t, near(SL.relativeBearing(350, ORIGIN, NORTH), 10), 'wrap: 350° → 0° is +10°');
  assert(t, near(SL.relativeBearing(10, { lat: 10, lon: 0 }, { lat: 10, lon: -1 }), -99.9), 'head 10° → ~west is a −99.9° left turn');
});

// ── compassCardinal ───────────────────────────────────────────────
group('compassCardinal: 8-point + wraparound', (t) => {
  assert(t, SL.compassCardinal(0) === 'N', '0 → N');
  assert(t, SL.compassCardinal(45) === 'NE', '45 → NE');
  assert(t, SL.compassCardinal(90) === 'E', '90 → E');
  assert(t, SL.compassCardinal(180) === 'S', '180 → S');
  assert(t, SL.compassCardinal(270) === 'W', '270 → W');
  assert(t, SL.compassCardinal(360) === 'N', '360 wraps to N');
  assert(t, SL.compassCardinal(350) === 'N', '-near-north (350) → N');
  assert(t, SL.compassCardinal(-90) === 'W', 'negative −90 → W');
  assert(t, SL.compassCardinal(225) === 'SW', '225 → SW');
});

// ── sightLine descriptor ──────────────────────────────────────────
group('sightLine: full descriptor', (t) => {
  // Heading north (0°), target due east, 1° away.
  const s = SL.sightLine(ORIGIN, 0, Object.assign({ name: 'Peak' }, EAST));
  assert(t, s.name === 'Peak', 'name carried through');
  assert(t, near(s.bearing, 90), 'effective bearing 90°');
  assert(t, near(s.turn, 90), 'turn +90° (right)');
  assert(t, near(s.distanceKm, 111.2, 0.5), 'distance ~111 km');
  assert(t, s.cardinal === 'E', 'cardinal E');
  assert(t, s.isDeadAhead === false, 'not dead ahead');
  // Dead-ahead check: heading = bearing.
  const dead = SL.sightLine(ORIGIN, 90, EAST);
  assert(t, dead.isDeadAhead === true, 'facing the target is dead ahead');
  assert(t, dead.turn === 0, 'turn 0 when facing target');
  // No heading → turn/isDeadAhead null (degraded gracefully).
  const noHdg = SL.sightLine(ORIGIN, null, EAST);
  assert(t, noHdg.turn === null && noHdg.isDeadAhead === null, 'no heading → null turn/dead-ahead');
});

// ── PR-TF.3: sightLinesFor (chain geometry for the map layer) ────
group('sightLinesFor: bearings between every waypoint pair', (t) => {
  const chain = [
    { lat: 40, lon: 0, name: 'Start' },
    { lat: 40.01, lon: 0, name: 'Mid' },
    { lat: 40, lon: 0.01, name: 'End' },
  ];
  const lines = SL.sightLinesFor(chain);
  assert(t, lines.length === 3, '3 pairs from 3 waypoints');
  assert(t, lines[0].from.name === 'Start' && lines[0].to.name === 'Mid', 'first line Start→Mid');
  assert(t, Math.abs(lines[0].bearing - 0) < 0.1, 'Start→Mid bears north, got ' + lines[0].bearing);
  assert(t, lines[0].cardinal === 'N', 'cardinal N');
  assert(t, lines[1].to.name === 'End' && lines[2].to.name === 'End', 'both later targets from Start and Mid');
  assert(t, SL.sightLinesFor([]).length === 0, 'empty chain → no lines');
  assert(t, SL.sightLinesFor([{ lat: 1, lon: 1 }]).length === 0, 'single waypoint → no lines');
  const bad = SL.sightLinesFor([{ lat: 1, lon: 1 }, { name: 'no coords' }]);
  assert(t, bad.length === 0, 'skips waypoints without coordinates');
});

// ── Exposure contract ─────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof SL.bearingBetween === 'function', 'bearingBetween exported');
  assert(t, typeof SL.sightLine === 'function', 'sightLine exported');
  assert(t, typeof SL.compassCardinal === 'function', 'compassCardinal exported');
  assert(t, typeof SL.sightLinesFor === 'function', 'sightLinesFor exported');
  const src = fs.readFileSync(path.join(__dirname, 'sight-lines.mjs'), 'utf8');
  assert(t, /window\.SightLines\s*=/.test(src), 'attaches window.SightLines');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);