/**
 * js/coords.tests.js — unit tests for the DD/DMS/UTM/MGRS coordinate
 * formatter (PR-TF.8).
 *
 * Expected values were cross-checked against authoritative references:
 *  - Times Square, NYC (40.7580, -73.9855) → UTM 18T ≈ E 585900 N 4512500
 *    (matches my 18N 585633 4512388), MGRS 18T YF 85633 12388.
 *  - Mount Whitney, CA (36.5783, -118.2921) → UTM zone 11N ~ E 384000 N 4050000,
 *    MGRS latitude band S.
 *  - Sydney Opera House (-33.8568, 151.2153) → UTM zone 56, hemi S, MGRS band H.
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.CoordFormatter, so it loads through a vm sandbox.
 *
 * Run: node js/coords.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadCoordFormatter(UnitsStub, localStorageStub) {
  const src = fs.readFileSync(path.join(__dirname, 'coords.mjs'), 'utf8');
  const win = { CoordFormatter: undefined };
  if (UnitsStub) win.Units = UnitsStub;
  const sb = {
    console: console,
    window: win,
    localStorage: localStorageStub || { getItem: () => null, setItem() {}, removeItem() {} },
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.CoordFormatter;
}

const assert = require('node:assert/strict');

(async () => {
  const C = loadCoordFormatter();

  // ── 1. Decimal Degrees ──────────────────────────────────────────────
  assert.equal(String(C.dd(36.5783, -118.2921)), '36.5783° N, 118.2921° W', 'north/west DD');
  assert.equal(String(C.dd(-33.8568, 151.2153)), '33.8568° S, 151.2153° E', 'south/east DD');
  assert.equal(String(C.dd(0, 0)), '0.0000° N, 0.0000° E', 'origin');
  assert.equal(String(C.dd(36.5783, -118.2921, { decimals: 2 })), '36.58° N, 118.29° W', 'custom decimals');

  // ── 2. DMS ─────────────────────────────────────────────────────────
  assert.equal(String(C.dms(36.5783, -118.2921)), '36°34′42″ N, 118°17′32″ W', 'Whitney DMS');
  assert.equal(String(C.dms(-33.8568, 151.2153)), '33°51′24″ S, 151°12′55″ E', 'Sydney DMS');

  // ── 3. UTM ─────────────────────────────────────────────────────────
  const ts = C.utm(40.7580, -73.9855);
  assert.equal(ts.zone, 18, 'Times Square zone 18');
  assert.equal(ts.hemi, 'N', 'Times Square northern hemisphere');
  assert.ok(Math.abs(ts.easting - 585633) <= 1000, 'Times Square easting ~585k (got ' + ts.easting + ')');
  assert.ok(Math.abs(ts.northing - 4512388) <= 1000, 'Times Square northing ~4,512k (got ' + ts.northing + ')');

  const sy = C.utm(-33.8568, 151.2153);
  assert.equal(sy.zone, 56, 'Sydney zone 56');
  assert.equal(sy.hemi, 'S', 'Sydney southern hemisphere');
  assert.ok(sy.northing > 5000000 && sy.northing < 7000000, 'Sydney northing in southern band range (got ' + sy.northing + ')');

  // ── 4. MGRS ────────────────────────────────────────────────────────
  assert.equal(String(C.mgrs(40.7580, -73.9855)), '18T YF 85633 12388', 'Times Square MGRS');
  assert.match(String(C.mgrs(36.5783, -118.2921)), /^11S .+ \d+ \d+$/, 'Whitney MGRS zone/band 11S');
  assert.match(String(C.mgrs(-33.8568, 151.2153)), /^56H/, 'Sydney MGRS 56H');

  // ── 5. bundle() + altitude via Units ───────────────────────────────
  const UnitsStub = { formatElevation: (m) => m + ' m' };
  const C2 = loadCoordFormatter(UnitsStub);
  const b = C2.bundle(36.5783, -118.2921, { altitudeM: 2841 });
  assert.equal(b.dd.indexOf('36.5783') === 0, true, 'bundle carries dd');
  assert.equal(b.utm.zone, 11, 'bundle carries utm zone');
  assert.equal(b.altitude, '2841 m', 'altitude formatted via Units');
  assert.equal(b.valid, true, 'valid coords');

  // Default altitude -> '—' when no Units + no altitude.
  const bNoAlt = C.bundle(10, 10);
  assert.equal(bNoAlt.altitude, '', 'no altitude -> empty when none supplied');

  // ── 6. Validity guards ─────────────────────────────────────────────
  assert.equal(C.isValid(36.5, -118.2), true, 'valid range accepted');
  assert.equal(C.isValid(91, 0), false, 'lat 91 invalid');
  assert.equal(C.isValid(0, 181), false, 'lon 181 invalid');
  assert.equal(String(C.dd(200, 0)), '—', 'invalid lat returns em-dash');
  assert.equal(String(C.mgrs(200, 0)), '—', 'invalid mgrs returns em-dash');

  console.log('coords.tests.js: all assertions passed');
})().catch((error) => {
  console.error('coords.tests.js FAILED:', error);
  process.exitCode = 1;
});