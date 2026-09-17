/**
 * js/offline-readiness.tests.js — unit tests for the shared offline-readiness
 * measurement seam (offline-readiness §1).
 *
 * Pure Node. The module reads browser globals (window.AppCache,
 * window.mapLeaflet, window.OfflineMapAction) at CALL time, so this suite
 * installs a fake window per group and imports the real ESM module (no source
 * munging — the browser gets exactly what is tested here).
 *
 * Pinned contracts:
 *   1. readForecast measures the STORE entry (its ts), not the fetch clock —
 *      and tells saved vs outdated vs none apart
 *   2. readTripData counts local-first rows through TripDialedStorage, with the
 *      flat-key fallback
 *   3. estimateArea prices tiles with the download CTA's own average tile size
 *   4. readMapArea maps the coverage seam's vocabulary (cached → ready) and
 *      fails soft (unknown) when the seam is missing
 *   5. verdict names exactly what is missing, per level
 *   6. fetchStamp prefers the device copy's store time
 *
 * Run with:    node js/offline-readiness.tests.js   (also wired into npm test)
 */

'use strict';

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

// ── SimpleTester — same no-deps pattern as js/offline-cache.tests.js ──
let passed = 0;
let failed = 0;
const failures = [];

async function group(name, fn) {
  console.log(`\n${name}`);
  const before = failed;
  await fn();
  if (failed === before) console.log('  ✓ all assertions passed');
}

function t(label, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    failures.push(label + ' — ' + e.message);
    console.log(`  ✗ ${label} — ${e.message}`);
  }
}

// ── fake window ───────────────────────────────────────────────────────
function makeWindow(opts) {
  opts = opts || {};
  const store = Object.assign({}, opts.storage || {});
  return {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; },
      _store: store
    },
    AppCache: opts.AppCache || undefined,
    mapLeaflet: opts.mapLeaflet || undefined,
    OfflineMapAction: opts.OfflineMapAction || undefined,
    TripDialedStorage: opts.TripDialedStorage || undefined
  };
}

const MOD_URL = pathToFileURL(path.join(__dirname, 'offline-readiness.mjs')).href;
let R = null;

const NOW = 1_700_000_000_000;
const HOUR = 3600 * 1000;

/** Minimal AppCache stand-in: peek returns the raw entry (no TTL filtering). */
function fakeAppCache(entriesByKey) {
  return {
    _calls: [],
    peek(method, params) {
      this._calls.push({ method, params });
      const key = method + '::' + JSON.stringify(params || {});
      return Object.prototype.hasOwnProperty.call(entriesByKey, key) ? entriesByKey[key] : null;
    }
  };
}

async function main() {
  R = await import(MOD_URL);

  await group('readForecast: measures the STORE, not the fetch clock', async () => {
    const params = { lat: 40, lon: -3, name: 'Madrid' };
    const key = 'getCurrentWeather::' + JSON.stringify(params);
    const win = makeWindow({ AppCache: fakeAppCache({ [key]: { ts: NOW - 2 * HOUR, ttl: 21600, data: { temp: 21 } } }) });
    global.window = win;

    const fresh = R.readForecast(params, { now: NOW });
    t('a 2h-old entry is SAVED (the device copy is still inside its 6h TTL)', () => {
      assert.strictEqual(fresh.state, 'saved');
    });
    t('age is measured from the entry ts, never from "now"', () => {
      assert.strictEqual(fresh.ageMs, 2 * HOUR);
      assert.strictEqual(fresh.ts, NOW - 2 * HOUR);
    });
    t('the payload rides along (callers may render it offline)', () => {
      assert.strictEqual(fresh.data.temp, 21);
    });

    const stale = R.readForecast(params, { now: NOW + 4 * HOUR });
    t('past the 5h outdated window → OUTDATED (still available, but not current)', () => {
      assert.strictEqual(stale.state, 'outdated');
    });

    t('no params / no AppCache / a missing entry all read NONE (never a guess)', () => {
      assert.strictEqual(R.readForecast(null, { now: NOW }).state, 'none');
      assert.strictEqual(R.readForecast(params, { now: NOW }).state, 'saved', 'sanity: still saved');
      global.window = makeWindow({});
      assert.strictEqual(R.readForecast(params, { now: NOW }).state, 'none');
      global.window = makeWindow({ AppCache: fakeAppCache({}) });
      assert.strictEqual(R.readForecast(params, { now: NOW }).state, 'none');
    });
  });

  await group('readTripData: local-first counts, with the flat-key fallback', async () => {
    global.window = makeWindow({
      storage: {
        td_saved_routes: JSON.stringify([{ id: 'a' }, { id: 'b' }]),
        td_poi_places: JSON.stringify([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }])
      }
    });
    const data = R.readTripData();
    t('counts both stores', () => {
      assert.strictEqual(data.routes, 2);
      assert.strictEqual(data.pois, 3);
      assert.strictEqual(data.saved, true);
    });

    global.window = makeWindow({
      storage: { td_saved_routes: JSON.stringify([{ id: 'a' }]) },
      TripDialedStorage: {
        get(k) {
          // The versioned helper owns user data; the module must prefer it.
          if (k === 'td_saved_routes') return [{ id: 'v1' }, { id: 'v2' }, { id: 'v3' }, { id: 'v4' }];
          return null;
        }
      }
    });
    t('the versioned storage helper wins over the flat key', () => {
      assert.strictEqual(R.readTripData().routes, 4);
    });

    global.window = makeWindow({});
    t('an empty device reads zero + saved:false (nothing to claim)', () => {
      const empty = R.readTripData();
      assert.strictEqual(empty.routes, 0);
      assert.strictEqual(empty.saved, false);
    });

    global.window = makeWindow({ storage: { td_saved_routes: '{not json' } });
    t('malformed JSON degrades to zero instead of throwing', () => {
      assert.strictEqual(R.readTripData().routes, 0);
    });
  });

  await group('estimateArea: one pricing formula (the download CTA\'s tile size)', async () => {
    global.window = makeWindow({
      mapLeaflet: { countTilesForBbox: (bbox, o) => (bbox ? 40 : 0) },
      OfflineMapAction: { AVG_TILE_BYTES: 18 * 1024 }
    });
    const est = R.estimateArea([40, -3, 40.1, -3]);
    t('tiles × the published average tile size', () => {
      assert.strictEqual(est.tiles, 40);
      assert.strictEqual(est.bytes, 40 * 18 * 1024);
      assert.strictEqual(est.tooLarge, false);
    });

    t('reads AVG_TILE_BYTES off the bridge, falling back to its own default', () => {
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 1 } });
      assert.strictEqual(R.estimateArea([1, 2, 3, 4]).bytes, R.FALLBACK_TILE_BYTES);
    });

    t('no map module / no bbox → an empty estimate, never a crash', () => {
      global.window = makeWindow({});
      assert.deepStrictEqual(R.estimateArea([1, 2, 3, 4]), { tiles: 0, bytes: 0, tooLarge: false });
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 40 } });
      assert.strictEqual(R.estimateArea(null).tiles, 0);
    });

    t('an oversized area is flagged (the warm path would refuse it)', () => {
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 200000 } });
      assert.strictEqual(R.estimateArea([1, 2, 3, 4]).tooLarge, true);
    });
  });

  await group('readMapArea: the real coverage read, one vocabulary', async () => {
    const withCoverage = (state) => {
      global.window = makeWindow({
        mapLeaflet: {
          countTilesForBbox: () => 12,
          checkCacheCoverage: () => Promise.resolve({ state })
        }
      });
      return R.readMapArea([40, -3, 40.1, -3]);
    };

    const ready = await withCoverage('cached');
    t("the seam's 'cached' becomes the card's 'ready'", () => {
      assert.strictEqual(ready.state, 'ready');
      assert.strictEqual(ready.tiles, 12);
    });
    const partial = await withCoverage('partial');
    t('partial passes through', () => assert.strictEqual(partial.state, 'partial'));
    const missing = await withCoverage('missing');
    t('missing passes through', () => assert.strictEqual(missing.state, 'missing'));

    global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 3 } });
    const unknown = await R.readMapArea([40, -3, 40.1, -3]);
    t('no coverage seam → unknown (never a fabricated "ready")', () => {
      assert.strictEqual(unknown.state, 'unknown');
    });

    global.window = makeWindow({
      mapLeaflet: {
        countTilesForBbox: () => 3,
        checkCacheCoverage: () => Promise.reject(new Error('cache unavailable'))
      }
    });
    const failed = await R.readMapArea([40, -3, 40.1, -3]);
    t('a thrown probe degrades to unknown', () => assert.strictEqual(failed.state, 'unknown'));

    global.window = makeWindow({});
    const none = await R.readMapArea(null);
    t('no area at all → none', () => assert.strictEqual(none.state, 'none'));
  });

  await group('verdict: names exactly what needs a signal', async () => {
    const v = (forecast, map) => R.verdict({ forecast: { state: forecast }, map: { state: map } });

    t('saved forecast + full coverage → ready, nothing missing', () => {
      const out = v('saved', 'ready');
      assert.strictEqual(out.level, 'ready');
      assert.deepStrictEqual(out.missing, []);
    });
    t('an outdated (but present) forecast → partial, and named as stale', () => {
      const out = v('outdated', 'ready');
      assert.strictEqual(out.level, 'partial');
      assert.deepStrictEqual(out.missing, ['forecastStale']);
      assert.strictEqual(out.outdated, true);
    });
    t('an outdated forecast with no tiles is STILL partial — the weather is on the device', () => {
      // 'none' is reserved for a trip that cannot reconstruct its weather at
      // all; a stale copy is old, not absent ("Needs connection" would be
      // wrong while the reading sits on the device).
      const out = v('outdated', 'missing');
      assert.strictEqual(out.level, 'partial');
      assert.deepStrictEqual(out.missing, ['forecastStale', 'map']);
    });
    t('an unsaved forecast + full coverage → partial, forecast missing', () => {
      const out = v('none', 'ready');
      assert.strictEqual(out.level, 'partial');
      assert.deepStrictEqual(out.missing, ['forecast']);
    });
    t('partial tiles are named too', () => {
      const out = v('saved', 'partial');
      assert.strictEqual(out.level, 'partial');
      assert.deepStrictEqual(out.missing, ['mapPartial']);
    });
    t('no forecast + no tiles → none, both named', () => {
      const out = v('none', 'missing');
      assert.strictEqual(out.level, 'none');
      assert.deepStrictEqual(out.missing, ['forecast', 'map']);
    });
    t('an unprobeable map (unknown) never counts as ready', () => {
      assert.strictEqual(v('saved', 'unknown').level, 'partial');
      assert.strictEqual(v('saved', 'none').level, 'partial');
    });
    t('missing input defaults to the honest low end', () => {
      const out = R.verdict();
      assert.strictEqual(out.level, 'none');
      assert.deepStrictEqual(out.missing, ['forecast', 'map']);
    });
  });

  await group('formatBytes: ONE size formatter for the card and the notice', async () => {
    t('KB under a megabyte, rounded MB above it', () => {
      assert.strictEqual(R.formatBytes(512 * 1024), '~512 KB');
      assert.strictEqual(R.formatBytes(3 * 1024 * 1024), '~3 MB');
      assert.strictEqual(R.formatBytes(3145728), '~3 MB');
      assert.strictEqual(R.formatBytes(212 * 1024 * 1024), '~212 MB');
    });
    t('absent / non-positive sizes render nothing (never "~0 MB")', () => {
      assert.strictEqual(R.formatBytes(0), '');
      assert.strictEqual(R.formatBytes(-1), '');
      assert.strictEqual(R.formatBytes(null), '');
      assert.strictEqual(R.formatBytes(NaN), '');
    });
  });

  await group('ageParts + fetchStamp: numbers + a unit KEY, never copy', async () => {
    t('buckets: now / min / h', () => {
      assert.deepStrictEqual(R.ageParts(30_000), { n: 0, unit: 'now' });
      assert.deepStrictEqual(R.ageParts(9 * 60_000), { n: 9, unit: 'min' });
      assert.deepStrictEqual(R.ageParts(3 * HOUR), { n: 3, unit: 'h' });
      assert.deepStrictEqual(R.ageParts(NaN), { n: 0, unit: 'now' });
      assert.deepStrictEqual(R.ageParts(null), { n: 0, unit: 'now' });
    });

    t('fetchStamp prefers the device copy\'s store time over the fetch clock', () => {
      assert.strictEqual(R.fetchStamp({ _storeTs: 111, _fetchedAt: 999 }), 111);
      assert.strictEqual(R.fetchStamp({ _fetchedAt: 999 }), 999);
      assert.strictEqual(R.fetchStamp({}), null);
      assert.strictEqual(R.fetchStamp(null), null);
    });
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) failures.forEach((f) => console.log('  - ' + f));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
