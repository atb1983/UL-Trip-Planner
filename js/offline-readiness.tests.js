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
 *   3. estimateArea prices tiles with the download CTA's own average tile size,
 *      at the zoom window that FITS the area (fitZoomWindow + its warm budget)
 *   4. readMapArea maps the coverage seam's vocabulary (cached → ready) and
 *      fails soft (unknown) when the seam is missing — at the SAME window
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

    // The price states the WINDOW it was measured with, so a row can name the
    // zoom a download will store — the size alone is ~constant across trip
    // lengths (one warm is capped), which is how a multi-destination trip and a
    // short walk read the same "~11 MB" (user report: "it is not taking into
    // account if multidestination").
    t('the price travels with the zoom window it priced', () => {
      const win = R.fitZoomWindow([40, -3, 40.1, -3]);
      assert.strictEqual(est.minZoom, win.minZoom);
      assert.strictEqual(est.maxZoom, win.maxZoom);
      assert.strictEqual(est.fitZoom, win.fitZoom);
      assert.strictEqual(typeof est.minZoom, 'number');
      assert.strictEqual(typeof est.maxZoom, 'number');
    });

    t('a longer trip re-fits the window (the fact the size cannot state)', () => {
      const short = R.estimateArea([40, -3, 40.1, -3]);
      const long = R.estimateArea([37.7, -6.5, 41.5, -2.5]);   // ~400 km across
      assert.ok(long.maxZoom < short.maxZoom || long.minZoom < short.minZoom,
        'the long trip prices at shallower levels (got ' + JSON.stringify({
          short: [short.minZoom, short.maxZoom], long: [long.minZoom, long.maxZoom] }) + ')');
    });

    t('reads AVG_TILE_BYTES off the bridge, falling back to its own default', () => {
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 1 } });
      assert.strictEqual(R.estimateArea([1, 2, 3, 4]).bytes, R.FALLBACK_TILE_BYTES);
    });

    t('no map module / no bbox → an empty estimate, never a crash', () => {
      global.window = makeWindow({});
      assert.deepStrictEqual(R.estimateArea([1, 2, 3, 4]),
        { tiles: 0, bytes: 0, tooLarge: false, minZoom: null, maxZoom: null, fitZoom: null });
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 40 } });
      assert.strictEqual(R.estimateArea(null).tiles, 0);
    });

    t('an oversized area is flagged (the warm path would refuse it)', () => {
      global.window = makeWindow({ mapLeaflet: { countTilesForBbox: () => 200000 } });
      assert.strictEqual(R.estimateArea([1, 2, 3, 4]).tooLarge, true);
    });
  });

  await group('fitZoomWindow: an area is priced at the zoom levels that FIT it', async () => {
    // The reported bug: a fixed 12–16 window priced a 160 km trip at ~95,000
    // tiles (~1.7 GB) and the manual-trip area came back "Area too large —
    // zoom in or reduce distance", which the user could not act on.
    const small = [38.974, -3.941, 39.005, -3.849];   // a 7.7 km hop
    const mid = [38.959, -3.965, 39.175, -3.665];     // a 30 km leg
    const long = [38.772, -3.963, 40.631, -3.670];    // Madrid → Ciudad Real

    t('a small trip keeps the historical deep window (12–16)', () => {
      const win = R.fitZoomWindow(small);
      assert.strictEqual(win.minZoom, 12);
      assert.strictEqual(win.maxZoom, 16);
    });
    t('a bigger area slides DOWN, and never widens past the deep end', () => {
      const m = R.fitZoomWindow(mid);
      const l = R.fitZoomWindow(long);
      assert.ok(m.maxZoom < 16 && m.maxZoom > l.maxZoom,
        'max zoom falls as the area grows (mid ' + m.maxZoom + ', long ' + l.maxZoom + ')');
      assert.ok(l.fitZoom >= R.FIT_MIN_ZOOM && l.maxZoom <= R.FIT_MAX_ZOOM);
    });
    t('the window always carries its own fit level + at least one level deeper', () => {
      const l = R.fitZoomWindow(long);
      assert.ok(l.minZoom <= l.fitZoom && l.fitZoom < l.maxZoom,
        'window ' + l.minZoom + '-' + l.maxZoom + ' around fit ' + l.fitZoom);
      assert.ok(l.fitZoom <= 10 && l.fitZoom >= 6, 'a 160 km area fits around z7-10 (got ' + l.fitZoom + ')');
    });
    t('the deep end stops where one warm can still store the window', () => {
      // FIT_TILE_BUDGET is the download's own URL cap expressed in screen
      // tiles, so "deeper detail" can never price a download the warm gives up
      // on half way (which is what the card then had to call partial).
      [small, mid, long].forEach((b) => {
        const win = R.fitZoomWindow(b);
        let tiles = 0;
        for (let z = win.minZoom; z <= win.maxZoom; z++) tiles += R.tilesAtZoom(b, z);
        assert.ok(tiles <= R.FIT_TILE_BUDGET,
          'window ' + win.minZoom + '-' + win.maxZoom + ' is ' + tiles + ' tiles (budget ' + R.FIT_TILE_BUDGET + ')');
      });
    });
    t('explicit zooms win — a route with its own persisted window keeps it', () => {
      assert.deepStrictEqual(R.fitZoomWindow(long, { minZoom: 14, maxZoom: 15 }),
        { minZoom: 14, maxZoom: 15, fitZoom: 14 });
      assert.deepStrictEqual(R.fitZoomWindow(null, { minZoom: 10, maxZoom: 12 }),
        { minZoom: 10, maxZoom: 12, fitZoom: 10 });
    });
    t('no area / malformed bounds → the historical window, never a crash', () => {
      assert.strictEqual(R.fitZoomWindow(null).minZoom, 12);
      assert.strictEqual(R.fitZoomWindow([1, 2]).maxZoom, 16);
      assert.strictEqual(R.fitZoomWindow([NaN, 2, 3, 4]).maxZoom, 16);
    });

    // The price, the coverage probe and the download must read ONE window, or
    // the card can promise tiles the warm never stores.
    let priceOpts = null;
    let coverageOpts = null;
    global.window = makeWindow({
      mapLeaflet: {
        countTilesForBbox: (bbox, o) => { priceOpts = o; return 10; },
        checkCacheCoverage: (bbox, o) => { coverageOpts = o; return Promise.resolve({ state: 'cached' }); }
      }
    });
    R.estimateArea(long);
    await R.readMapArea(long);
    t('estimateArea prices at the fitted window', () => {
      const win = R.fitZoomWindow(long);
      assert.strictEqual(priceOpts.minZoom, win.minZoom);
      assert.strictEqual(priceOpts.maxZoom, win.maxZoom);
    });
    t('readMapArea probes the SAME window it was priced at', () => {
      assert.strictEqual(coverageOpts.minZoom, priceOpts.minZoom);
      assert.strictEqual(coverageOpts.maxZoom, priceOpts.maxZoom);
    });
    t('a caller with an explicit window still gets that window in both', async () => {
      R.estimateArea(long, { minZoom: 10, maxZoom: 12 });
      await R.readMapArea(long, { minZoom: 10, maxZoom: 12 });
      assert.deepStrictEqual([priceOpts.minZoom, priceOpts.maxZoom], [10, 12]);
      assert.deepStrictEqual([coverageOpts.minZoom, coverageOpts.maxZoom], [10, 12]);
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

  // A PARTIAL answer that cannot say HOW MUCH is missing can only quote the
  // area's whole size as missing — which is how a 95%-complete download read
  // "~11 MB missing" (user report). The counts travel with the state so the
  // notice can name the real share.
  await group('readMapArea: the coverage COUNTS travel with the state', async () => {
    const priced = (tiles, perTile) => {
      global.window = makeWindow({
        mapLeaflet: { countTilesForBbox: () => tiles },
        OfflineMapAction: { AVG_TILE_BYTES: perTile }
      });
      return global.window;
    };

    priced(100, 1000);
    global.window.mapLeaflet.checkCacheCoverage = () => Promise.resolve({
      state: 'partial', reason: 'partial', cached: 96, total: 100,
      missingUrls: ['a', 'b', 'c', 'd']
    });
    const partial = await R.readMapArea([40, -3, 40.1, -3]);
    t('a partial read reports how many tiles are missing', () => {
      assert.strictEqual(partial.state, 'partial');
      assert.strictEqual(partial.cached, 96);
      assert.strictEqual(partial.missing, 4);
    });
    t('and prices that share with the same average tile size as the total', () => {
      assert.strictEqual(partial.missingBytes, 4000);
      assert.ok(partial.missingBytes < partial.bytes,
        'the missing share is smaller than the whole area (got '
          + partial.missingBytes + ' of ' + partial.bytes + ')');
    });

    priced(10, 1000);
    global.window.mapLeaflet.checkCacheCoverage = () => Promise.resolve({
      state: 'partial', reason: 'partial', cached: 9, total: 10
    });
    const counted = await R.readMapArea([40, -3, 40.1, -3]);
    t('without a missingUrls list the count is derived from cached/total', () => {
      assert.strictEqual(counted.missing, 1);
      assert.strictEqual(counted.missingBytes, 1000);
    });

    priced(10, 1000);
    global.window.mapLeaflet.checkCacheCoverage = () => Promise.resolve({ state: 'cached' });
    const ready = await R.readMapArea([40, -3, 40.1, -3]);
    t('a ready area reports no missing share', () => {
      assert.strictEqual(ready.state, 'ready');
      assert.strictEqual(ready.missing, 0);
      assert.strictEqual(ready.missingBytes, 0);
    });

    priced(10, 1000);
    global.window.mapLeaflet.checkCacheCoverage = () => Promise.reject(new Error('no cache'));
    const unknown = await R.readMapArea([40, -3, 40.1, -3]);
    t('an unmeasured area claims no missing share at all', () => {
      assert.strictEqual(unknown.state, 'unknown');
      assert.strictEqual(unknown.missing, null);
      assert.strictEqual(unknown.missingBytes, null);
    });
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
