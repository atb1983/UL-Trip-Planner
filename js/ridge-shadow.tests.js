/**
 * js/ridge-shadow.tests.js — RidgeShadow helpers (PR-TF.6).
 * Pure Node. Run: node js/ridge-shadow.tests.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'ridge-shadow.mjs'), 'utf8');

function load() {
  const sandbox = { window: {}, console, Date };
  sandbox.module = { exports: {} };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'ridge-shadow.mjs' });
  return sandbox.module.exports;
}

let passed = 0;
let failed = 0;
function t(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log(`  ✗ ${name} — ${e.message}`);
  }
}

const RS = load();

// Local noon on the March equinox, UTC+0 (lat 0 → sun overhead; lat 40 →
// altitude ≈ 50°, azimuth ≈ 180° from north).
const EQUINOX_NOON = new Date(Date.UTC(2026, 2, 20, 12, 0, 0));
// Note: Date is injected as the vm-realm Date; construct via the host Date
// but the module's new Date(...) uses its realm Date — same epoch math.

t('solarPosition: equinox noon sanity checks', () => {
  // Local noon, any machine TZ. On the equinox the equation of time is ~0,
  // so true solar noon ≈ clock noon when the longitude matches the clock's
  // meridian (lon = 15 × tz). Use that meridian for a TZ-independent
  // azimuth-south invariant; altitude checks are TZ-independent.
  const noon = new Date(2026, 2, 20, 12, 0, 0); // local noon
  const tz = -noon.getTimezoneOffset() / 60;
  const meridianLon = 15 * tz;
  const atEquator = RS.solarPosition(noon, 0, meridianLon);
  const at40 = RS.solarPosition(noon, 40, meridianLon);
  assert.ok(atEquator && typeof atEquator.altitudeDeg === 'number', 'equator position computed');
  assert.ok(atEquator.altitudeDeg > 60 && atEquator.altitudeDeg <= 90,
    `equator local-noon altitude high (got ${atEquator.altitudeDeg})`);
  assert.ok(at40.altitudeDeg > 40 && at40.altitudeDeg < 60,
    `lat-40 local-noon altitude ≈ 50 (got ${at40.altitudeDeg})`);
  assert.ok(at40.azimuthDeg > 160 && at40.azimuthDeg < 200,
    `lat-40 local-noon azimuth ≈ 180 (got ${at40.azimuthDeg})`);
});

t('solarPosition: rejects unusable inputs', () => {
  assert.strictEqual(RS.solarPosition(new Date(), NaN, 0), null);
  assert.strictEqual(RS.solarPosition(new Date(), 'x', 'y'), null);
  assert.strictEqual(RS.solarPosition(new Date('invalid'), 40, -3), null);
  assert.strictEqual(RS.solarPosition(null, 40, -3) !== null, true, 'null date → now');
});

t('horizonAngle: flat/curved/refraction', () => {
  // Same elevation, 1 km away → curvature dip −0.0045° mostly cancelled by
  // the ~0.48° near-horizontal refraction boost (line of sight appears
  // slightly above level).
  const flat = RS.horizonAngle(1000, 1000, 1000);
  assert.ok(flat > 0.3 && flat < 0.6, `refraction-dominated flat horizon (got ${flat})`);
  // A ridge 100 m above the observer at 1 km → ≈ atan(100/1000) ≈ 5.7° (+~0.15° refraction).
  const ridge = RS.horizonAngle(1000, 1100, 1000);
  assert.ok(ridge > 5 && ridge < 6.5, `100m/1km ridge ≈ 5.8° (got ${ridge})`);
  // Below the horizon → negative.
  assert.ok(RS.horizonAngle(1000, 500, 1000) < 0, 'lower terrain → negative angle');
  // Bad inputs → 0.
  assert.strictEqual(RS.horizonAngle(0, 0, 0), 0);
  assert.strictEqual(RS.horizonAngle('x', 'y', 'z'), 0);
});

t('sampleRayPoints: geometry along a bearing', () => {
  const pts = RS.sampleRayPoints({ lat: 40, lon: -3 }, 90, [1, 2]);
  assert.strictEqual(pts.length, 2);
  // Due-east ray: latitude stays ~constant, longitude increases.
  assert.ok(Math.abs(pts[0].lat - 40) < 0.02, `east ray keeps latitude (got ${pts[0].lat})`);
  assert.ok(pts[0].lon > -3 && pts[0].lon < -2.98, `east ray moves east (got ${pts[0].lon})`);
  assert.ok(pts[1].lon > pts[0].lon, 'farther sample farther east');
  // North ray: latitude increases, longitude constant.
  const north = RS.sampleRayPoints({ lat: 40, lon: -3 }, 0, [1]);
  assert.ok(north[0].lat > 40 && Math.abs(north[0].lon + 3) < 0.02, 'north ray geometry');
  // Bad inputs → [].
  assert.strictEqual(RS.sampleRayPoints(null, 90, [1]).length, 0);
  assert.strictEqual(RS.sampleRayPoints({ lat: 'x', lon: 1 }, 90, [1]).length, 0);
});

t('ridgeShadow: occlusion decision', () => {
  const base = { lat: 40, lon: -3, elevM: 1000, date: new Date(2026, 2, 20, 12, 0, 0) };
  // A tall ridge right on the ray path blocks the ~50° sun (700 m above the
  // observer at 300 m → ~67° horizon).
  const blocked = RS.ridgeShadow(Object.assign({}, base, {
    terrain: [
      { distKm: 0.3, elevM: 1700 },
      { distKm: 3, elevM: 1100 },
    ],
  }));
  assert.strictEqual(blocked.ok, true);
  assert.strictEqual(blocked.occluded, true, 'near tall ridge blocks the sun');
  assert.ok(blocked.blocker && blocked.blocker.distKm === 0.3, 'blocker identified (nearest tall sample)');
  assert.ok(blocked.horizonDeg > blocked.sunAltDeg, 'horizon above sun altitude');

  // Low terrain → sun clear.
  const clear = RS.ridgeShadow(Object.assign({}, base, {
    terrain: [
      { distKm: 0.3, elevM: 1050 },
      { distKm: 3, elevM: 1080 },
    ],
  }));
  assert.strictEqual(clear.ok, true);
  assert.strictEqual(clear.occluded, false, 'low terrain leaves the sun visible');
  assert.strictEqual(clear.blocker, undefined, 'no blocker when in sun');

  // Night / negative sun altitude → occluded (level ground blocks it).
  const night = RS.ridgeShadow({ lat: 40, lon: -3, date: new Date(2026, 2, 20, 1, 0, 0), terrain: [] });
  assert.strictEqual(night.ok, true);
  assert.strictEqual(night.occluded, true, 'sun below the local horizon is occluded');

  // Bad inputs → ok:false.
  assert.strictEqual(RS.ridgeShadow(null).ok, false);
  assert.strictEqual(RS.ridgeShadow({ lat: NaN, lon: 1 }).ok, false);
  assert.strictEqual(RS.ridgeShadow({ lat: 40, lon: 1, date: new Date('bad') }).ok, false);
});

t('elevationUrl + checkWithElevationApi', () => {
  const url = RS.elevationUrl([{ lat: 40.0, lon: -3.0 }, { lat: 40.01, lon: -3.0 }]);
  assert.ok(url.startsWith('https://api.open-meteo.com/v1/elevation?latitude='));
  assert.ok(url.includes('latitude=40.00000,40.01000'), 'comma-joined lats: ' + url);
  assert.strictEqual(RS.elevationUrl([]), '');
  assert.strictEqual(RS.elevationUrl(null), '');

  // Fake fetch returns flat terrain (all samples = observer elevation) →
  // sun clear at local noon.
  const fakeFetch = (u) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ elevation: Array(9).fill(1000) }),
  });
  return RS.checkWithElevationApi({
    lat: 40, lon: -3, date: new Date(2026, 2, 20, 12, 0, 0),
    fetchImpl: fakeFetch,
  }).then((r) => {
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.occluded, false, 'flat terrain → sun visible at noon');
    // Bad fetch → ok:false.
    return RS.checkWithElevationApi({
      lat: 40, lon: -3, fetchImpl: () => Promise.resolve({ ok: false }),
    });
  }).then((r2) => {
    assert.strictEqual(r2.ok, false);
    // Missing fetch impl → ok:false.
    return RS.checkWithElevationApi({ lat: 40, lon: -3, fetchImpl: null });
  }).then((r3) => {
    assert.strictEqual(r3.ok, false);
  });
});

t('exposure: window.RidgeShadow bridge, GAS-include safe', () => {
  assert.ok(/window\.RidgeShadow\s*=/.test(SRC));
  assert.ok(!/^\s*import\s+/m.test(SRC), 'no ESM imports');
  assert.ok(!/^\s*export\s+/m.test(SRC), 'no ESM exports');
  assert.strictEqual(typeof RS.openShadowDialog, 'function');
  assert.strictEqual(typeof RS.ridgeShadow, 'function');
});

t('regression: overlay CSS is injected (dialog must not render unstyled)', () => {
  // Without this the dialog opens with no fixed positioning and appears to
  // "do nothing" from the waypoint menu (user report).
  assert.ok(/function _ensureCss/.test(SRC) && /rs-css/.test(SRC),
    'a one-time _ensureCss injects the rs overlay stylesheet');
  assert.ok(/openShadowDialog[\s\S]{0,120}?_ensureCss\(\)/.test(SRC),
    'openShadowDialog calls _ensureCss before rendering');
  assert.ok(/style\.textContent = RS_CSS/.test(SRC),
    'the injected <style> carries RS_CSS');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
