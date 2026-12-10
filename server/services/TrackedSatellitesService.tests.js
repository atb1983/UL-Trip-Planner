/**
 * TrackedSatellitesService.tests.js — the tracked-satellite pass scan.
 * ====================================================================
 *
 * This file exists because the service shipped three calls that do not exist in
 * the `sgp4` package it depends on, and one query CelesTrak rejects. Nothing
 * threw loudly: every row became `null`, `passes` was always `[]`, and the
 * Celestial Outlook panel's "Tracked satellites" block (ISS, HST, CSS,
 * BlueWalker 3, ACS 3) simply never rendered — while the config panel kept
 * offering toggles for it.
 *
 *   sgp4.twoline2satrec(l1, l2)         → does not exist; it is twoline2rv(l1, l2, gravity)
 *   sgp4.propagate(satrec, date)        → does not exist; it is propogate(satrec, y, m, d, h, min, sec)
 *   topocentric(...).elevation          → undefined; look angles come from topocentricToLookAngles(...)
 *   gp.php?CATNR=1,2&FORMAT=JSON        → "Invalid query … is not an integer", and JSON carries no TLE lines
 *
 * The TLE below was fetched from CelesTrak for this test. The propagation date is
 * FIXED to a moment near that TLE's epoch, so the expected angles stay exact
 * forever instead of drifting with wall-clock time.
 *
 * Run with:  node server/services/TrackedSatellitesService.tests.js
 */

'use strict';

const assert = require('assert');
const { TrackedSatellitesService, TRACKED } = require('./TrackedSatellitesService');

const ISS_TLE = [
  '1 25544U 98067A   26343.84114906  .00007229  00000+0  13536-3 0  9991',
  '2 25544  51.6298 150.7633 0007239 112.8990 247.2764 15.49809537598981',
].join('\n');

const OBSERVER = { lat: 51.5, lon: -0.1 };
const FIXED_DATE = new Date('2026-12-10T10:30:00Z'); // an ISS pass over the observer

/** A fake `externalFetch` that answers every CelesTrak request with one TLE. */
function fakeFetch({ failFor = null, capture = [] } = {}) {
  return async function (url) {
    capture.push(url);
    if (failFor && url.indexOf('CATNR=' + failFor) !== -1) throw new Error('feed down');
    return { status: 200, ok: true, text: ISS_TLE, bytes: ISS_TLE.length, json() { return null; } };
  };
}

function service(opts) {
  return new TrackedSatellitesService({ externalFetch: fakeFetch(opts), logger: { warn() {} } });
}

// ─── Orbital maths: the API calls the package actually has ─────────────────

{
  const svc = service();
  const rows = [{ NORAD_CAT_ID: '25544', TLE_LINE1: ISS_TLE.split('\n')[0], TLE_LINE2: ISS_TLE.split('\n')[1] }];
  const row = svc._findRow(rows, '25544');
  assert(row, 'the ISS row is found by catalog number');

  // toSatrec is module-private; drive it through _computePasses' own path by
  // asking the service to propagate the parsed satrec.
  const satrec = require('sgp4').twoline2rv(row.TLE_LINE1, row.TLE_LINE2, require('sgp4').wgs84());
  const pv = svc._propagate(satrec, FIXED_DATE);
  assert(pv && pv.position && Number.isFinite(pv.position.x),
    '_propagate returns a position (regression: sgp4.propagate is not a function)');

  const observerGd = { latitude: OBSERVER.lat * Math.PI / 180, longitude: OBSERVER.lon * Math.PI / 180, height: 0 };
  const look = svc._lookAnglesAt(pv.position, observerGd, FIXED_DATE);
  assert(look, '_lookAnglesAt returns look angles');
  assert(Number.isFinite(look.elevation),
    'elevation is a number (regression: topocentric() alone has no .elevation → NaN)');
  assert(Number.isFinite(look.azimuth) && look.azimuth >= 0 && look.azimuth < 360,
    'azimuth is a finite bearing in [0, 360)');
  // Pinned to the real ISS geometry for this observer at this instant (~82.7°).
  assert(look.elevation > 75 && look.elevation < 88,
    'ISS is high over 51.5N/-0.1E at the fixed instant (got ' + look.elevation.toFixed(1) + ')');

  // The rotation angle must come from gstimeFromDate(date parts): handing
  // gstime() a Date (it wants a Julian date) produced nonsense elevations. A
  // satellite overhead in London is below the horizon on the far side of the
  // planet at the SAME instant — longitude has to matter.
  const farSideGd = { latitude: OBSERVER.lat * Math.PI / 180, longitude: 179.9 * Math.PI / 180, height: 0 };
  const farLook = svc._lookAnglesAt(pv.position, farSideGd, FIXED_DATE);
  assert(farLook.elevation < 0,
    'the same instant is below the horizon on the far side of the planet (got ' + farLook.elevation.toFixed(1) + ')');
}

// ─── Feed: one TLE request per object, fail-soft ───────────────────────────

(async function () {
  const capture = [];
  const svc = service({ capture });
  const rows = await svc._fetchRows();
  assert.equal(capture.length, TRACKED.length, 'one request per tracked object');
  assert(capture.every((u) => u.indexOf('FORMAT=TLE') !== -1),
    'every request asks for TLE text (FORMAT=JSON carries no TLE lines)');
  assert(capture.every((u) => /CATNR=\d+&/.test(u)),
    'each request names exactly ONE catalog number (a comma list is "not an integer")');
  assert.equal(rows.length, TRACKED.length, 'one parsed row per object');
  assert(rows.every((r) => /^1 /.test(r.TLE_LINE1) && /^2 /.test(r.TLE_LINE2)),
    'parsed rows carry both TLE lines');
  assert.equal(rows[0].NORAD_CAT_ID, '25544', 'the catalog number is read from line 1');

  // One dead feed keeps the other objects.
  const partial = service({ failFor: '20580' });
  const partialRows = await partial._fetchRows();
  assert.equal(partialRows.length, TRACKED.length - 1,
    'a single failing satellite feed does not empty the response');

  // Everything down → a clear error, not a silent empty list.
  const dead = new TrackedSatellitesService({
    externalFetch: async () => { throw new Error('offline'); },
    logger: { warn() {} },
  });
  await assert.rejects(() => dead._fetchRows(), /no TLEs/,
    'a total feed failure is an error, so the client can fall back to its snapshot');

  // ─── End to end: passes come back with the shape the panel reads ─────────
  const live = service();
  const data = await live.getTrackedSatellites({ lat: OBSERVER.lat, lon: OBSERVER.lon });
  assert(Array.isArray(data.passes), 'getTrackedSatellites returns a passes array');
  assert.equal(data.tracked.length, TRACKED.length, 'the tracked catalog is reported for the config UI');
  assert(data.passes.length > 0, 'the ISS fixture yields at least one pass in the next 24 h');
  const pass = data.passes[0];
  assert(typeof pass.name === 'string' && pass.name.length > 0, 'a pass names its object (ISS)');
  assert(typeof pass.noradId === 'string' && pass.noradId.length > 0, 'a pass carries its NORAD id (per-object toggle)');
  assert(Number.isFinite(pass.timeMs), 'a pass has a start instant');
  assert(Number.isFinite(pass.maxElev) && pass.maxElev >= 10, 'passes clear the 10 deg elevation gate');
  assert(Number.isFinite(pass.azimuth), 'a pass carries an azimuth');
  assert(Number.isFinite(pass.durationMin) && pass.durationMin >= 1, 'a pass carries a duration');
  assert(typeof pass.visible === 'boolean', 'a pass states whether it is visible (dark sky + sunlit)');

  console.log('TrackedSatellitesService pass-scan tests passed');
})();
