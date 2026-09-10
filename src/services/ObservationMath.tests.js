/**
 * ObservationMath.tests.js — low-precision astronomy contract tests.
 * ====================================================================
 * Pins the self-contained (no-engine, browser-safe) astronomy additions:
 *
 *   - getApproxPlanetRaDec(): RA/Dec for all 9 major solar-system bodies.
 *     Verified against the installed astronomy-engine v2 within tolerance
 *     (planets 0.01–0.7°, Sun ≈ 0°, Moon ≈ 0.5–1.7°; tolerance is set to
 *     cover seasonal drift + of-date vs J2000 frame differences).
 *   - computeAltAzDeg(): pure spherical alt/az/airmass.
 *   - computeMoonIlluminationPct(): synodic-phase illumination.
 *   - getNightWindow(): civil-dark hourly window.
 *   - getPlanetAltitudeCurve(): hourly night curve (Sun included — it must
 *     stay below −6° in every night sample by construction).
 *   - computeDeepSkyVisibility(): "visible tonight" sweep + moon advisory.
 *
 * Run: node src/services/ObservationMath.tests.js
 */

'use strict';

const assert = require('node:assert/strict');

async function run() {
  const math = await import('./ObservationMath.mjs');
  const astro = await import('astronomy-engine');

  const SEP10 = Date.UTC(2026, 8, 10, 21, 0, 0) / 1000;

  // ── 1. getApproxPlanetRaDec — all 9 bodies, sane ranges ────────────
  const NAMES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
  for (const name of NAMES) {
    const p = math.getApproxPlanetRaDec(name, SEP10);
    assert.ok(p, name + ' RA/Dec resolves');
    assert.ok(p.ra >= 0 && p.ra < 360, name + ' RA in [0,360): ' + p.ra);
    assert.ok(p.dec >= -90 && p.dec <= 90, name + ' Dec in [-90,90]: ' + p.dec);
  }
  assert.equal(math.getApproxPlanetRaDec('Pluto', SEP10), null, 'unknown body returns null');
  assert.equal(math.getApproxPlanetRaDec('', SEP10), null, 'empty name returns null');
  // Case-insensitive + partial normalization.
  assert.ok(math.getApproxPlanetRaDec('jupiter', SEP10), 'lowercase name works');

  // ── 2. Accuracy vs astronomy-engine v2 (geocentric J2000) ──────────
  const at = new astro.AstroTime(new Date(SEP10 * 1000));
  const angular = (truth, approx) => {
    let dRa = Math.abs(truth.ra - approx.ra);
    if (dRa > 180) dRa = 360 - dRa;
    const dDec = Math.abs(truth.dec - approx.dec);
    return Math.sqrt(Math.pow(dRa * Math.cos(truth.dec * Math.PI / 180), 2) + dDec * dDec);
  };
  const TOL = { Sun: 0.25, Moon: 2.0, Mercury: 1.0, Venus: 1.0, Mars: 1.0, Jupiter: 1.0, Saturn: 1.5, Uranus: 1.5, Neptune: 1.5 };
  for (const name of NAMES) {
    const eq = astro.Equator(astro.Body[name], at, new astro.Observer(0, 0, 0), false, false);
    const truth = { ra: eq.ra * 15, dec: eq.dec };
    const approx = math.getApproxPlanetRaDec(name, SEP10);
    const err = angular(truth, approx);
    assert.ok(err <= TOL[name], name + ' error ' + err.toFixed(2) + '° <= ' + TOL[name] + '°');
  }

  // ── 3. computeAltAzDeg — object at the local meridian ───────────────
  // An object with RA = local sidereal time and Dec = latitude transits
  // at the zenith → altitude ≈ 90°.
  const lat = 40.41;
  const lon = -3.7;
  const jd = SEP10 / 86400 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  const gst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T;
  const lst = ((((gst % 360) + 360) % 360) + lon + 360) % 360;
  const transit = math.computeAltAzDeg(lst, lat, lat, lon, SEP10);
  assert.ok(transit && transit.altitude > 88.5, 'meridian object near zenith, got ' + (transit && transit.altitude));
  const below = math.computeAltAzDeg(0, -89, lat, lon, SEP10);
  assert.ok(below && below.altitude < 0, 'south-polar object below horizon');
  assert.equal(math.computeAltAzDeg(null, 0, lat, lon, SEP10), null, 'null RA returns null');

  // ── 4. computeMoonIlluminationPct — known phases ────────────────────
  // New moon 2026-09-11 → 2026-09-10 must be dark; full moon ~2026-08-28 → bright.
  const nearNew = math.computeMoonIlluminationPct(SEP10);
  assert.ok(nearNew < 5, 'Sept 10 2026 (near new moon) illumination < 5%, got ' + nearNew);
  const fullRef = Date.UTC(2026, 7, 28, 0, 0, 0) / 1000;
  const nearFull = math.computeMoonIlluminationPct(fullRef);
  assert.ok(nearFull > 92, 'Aug 28 2026 (near full moon) illumination > 92%, got ' + nearFull);

  // ── 5. getNightWindow — civil-dark hours only ───────────────────────
  const night = math.getNightWindow(lat, lon, new Date(SEP10 * 1000));
  assert.ok(night, 'night window resolves for Madrid');
  assert.ok(night.start < night.end, 'start precedes end');
  const spanHours = (night.end - night.start) / 3600000;
  assert.ok(spanHours >= 6 && spanHours <= 16, 'September Madrid night spans ~6-16h, got ' + spanHours.toFixed(1) + 'h');
  assert.ok(night.samples.length >= 5, 'hourly sampling produces >= 5 samples');
  for (const s of night.samples) assert.ok(s.sunAlt < -6, 'every night sample has sun below −6°, got ' + s.sunAlt);

  // ── 6. getPlanetAltitudeCurve ───────────────────────────────────────
  const curve = math.getPlanetAltitudeCurve('Jupiter', lat, lon, new Date(SEP10 * 1000));
  assert.ok(curve && curve.points.length >= 5, 'Jupiter curve has >= 5 night points');
  assert.ok(curve.maxAlt >= -90 && curve.maxAlt <= 90, 'maxAlt bounded');
  assert.equal(curve.name, 'Jupiter', 'curve carries body name');
  assert.ok(typeof curve.above10 === 'number' && typeof curve.above30 === 'number', 'threshold hours present');
  // The Sun can never be "up" during a civil-dark night window.
  const sunCurve = math.getPlanetAltitudeCurve('Sun', lat, lon, new Date(SEP10 * 1000));
  assert.ok(sunCurve && sunCurve.maxAlt < 0, 'Sun stays below the horizon through the night curve');
  assert.equal(math.getPlanetAltitudeCurve('Pluto', lat, lon, new Date()), null, 'unknown body → null curve');

  // ── 7. computeDeepSkyVisibility ─────────────────────────────────────
  const m31 = { ra: 10.68, dec: 41.27, name: 'M31' };
  const vis = math.computeDeepSkyVisibility(m31, lat, lon, new Date(SEP10 * 1000));
  assert.ok(vis, 'deep-sky visibility resolves');
  assert.equal(vis.visibleTonight, true, 'Andromeda is well placed on a September night from Madrid');
  assert.ok(vis.bestAlt > 60, 'M31 reaches high altitude');
  assert.ok(vis.windowStart && vis.windowEnd && vis.windowStart < vis.windowEnd, 'visibility window present');
  // Moon-bright advisory: same geometry, bright moon → not recommended tonight.
  const bright = math.computeDeepSkyVisibility(m31, lat, lon, new Date(SEP10 * 1000), { moon: { illumination: 90 } });
  assert.equal(bright.visibleTonight, false, 'bright moon blocks the recommendation');
  assert.equal(bright.advisory, 'moon-bright', 'bright-moon advisory surfaced');
  assert.ok(bright.wellPlaced, 'object still geometrically well placed');
  // Object that never clears 30° (deep southern declination from Madrid).
  const low = math.computeDeepSkyVisibility({ ra: 300, dec: -70 }, lat, lon, new Date(SEP10 * 1000));
  assert.ok(low && low.wellPlaced === false && low.visibleTonight === false, 'southern object not visible tonight');
  assert.equal(low.advisory, null, 'no moon advisory when the object is not well placed');
  assert.equal(math.computeDeepSkyVisibility(null, lat, lon, new Date()), null, 'null entry returns null');
  assert.equal(math.computeDeepSkyVisibility({ ra: 10, dec: 10 }, null, lon, new Date()), null, 'null lat returns null');

  console.log('ObservationMath.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('ObservationMath.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };