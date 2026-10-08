'use strict';

/**
 * server/services/StarlinkDataService.tests.js
 * =====================================================================
 * Contract tests for the CelesTrak/SGP4 Starlink service.
 *
 * Covers:
 *   1. Fleet stats — payload-only counts from the SATCAT feed (in-orbit
 *      vs. decayed by DECAY_DATE presence).
 *   2. Re-entries — Starlink objects from the DECAYING feed, capped at 8.
 *   3. Pass predictions — SGP4 scan returns bounded, well-shaped passes
 *      (min elevation, darkness/sunlit filters applied).
 *   4. Caching — fleet cache (12h) and per-cell pass cache (6h) serve
 *      subsequent calls without re-fetching.
 *   5. Failure handling — non-JSON / upstream errors surface stable codes.
 *   6. Constructor validation.
 *   7. Time budget — the RPC always ANSWERS before the browser's 60s
 *      API.rpc abort (bounded transport opts + UPSTREAM_TIMEOUT on a
 *      stalled upstream), so the client can degrade to its snapshot
 *      instead of timing out after a full minute.
 *
 * Uses a stubbed externalFetch so no network access is required.
 */

const assert = require('node:assert/strict');

const { StarlinkDataService, FETCH_TIMEOUT_MS, FETCH_RETRIES, SERVICE_BUDGET_MS } = require('./StarlinkDataService');

// A tiny real TLE so SGP4 has something to propagate (STARLINK-1008).
const TLE_TEXT = [
  'STARLINK-1008           ',
  '1 44714U 19074B   26252.59199772  .00054670  00000+0  56767-3 0  9992',
  '2 44714  53.1486  20.3866 0002669  67.4256 292.7042 15.64120146377369',
  '',
].join('\n');

function makeSatcatRows() {
  return [
    // 3 payloads: 2 in orbit, 1 decayed.
    { OBJECT_NAME: 'STARLINK-1008', OBJECT_TYPE: 'PAY', NORAD_CAT_ID: '44714', DECAY_DATE: null },
    { OBJECT_NAME: 'STARLINK-1012', OBJECT_TYPE: 'PAY', NORAD_CAT_ID: '44718', DECAY_DATE: null },
    { OBJECT_NAME: 'STARLINK-1024', OBJECT_TYPE: 'PAY', NORAD_CAT_ID: '44730', DECAY_DATE: '2025-01-01' },
    // Rocket body — must NOT be counted.
    { OBJECT_NAME: 'FALCON 9 R/B', OBJECT_TYPE: 'R/B', NORAD_CAT_ID: '44719', DECAY_DATE: null },
  ];
}

function makeDecayingRows() {
  return [
    { OBJECT_NAME: 'STARLINK-1067', NORAD_CAT_ID: '44755', EPOCH: '2026-09-09T00:00:00Z' },
    { OBJECT_NAME: 'STARLINK-1068', NORAD_CAT_ID: '44756', EPOCH: '2026-09-10T00:00:00Z' },
    { OBJECT_NAME: 'COSMOS 1707', NORAD_CAT_ID: '16103', EPOCH: '2026-09-10T07:32:07Z' },
  ];
}

function makeService(fetchImpl, deps) {
  return new StarlinkDataService({
    externalFetch: fetchImpl,
    logger: { log() {}, warn() {} },
    ...deps,
  });
}

async function run() {
  let satcatCalls = 0;
  let decayingCalls = 0;
  let tleCalls = 0;

  const service = makeService(async (url) => {
    if (url.includes('records.php')) {
      satcatCalls += 1;
      const rows = makeSatcatRows();
      return { text: JSON.stringify(rows), json: () => rows };
    }
    if (url.includes('SPECIAL=DECAYING')) {
      decayingCalls += 1;
      const rows = makeDecayingRows();
      return { text: JSON.stringify(rows), json: () => rows };
    }
    if (url.includes('gp.php?GROUP')) {
      tleCalls += 1;
      return { text: TLE_TEXT, json: () => { throw new Error('not json'); } };
    }
    throw new Error('unexpected url ' + url);
  });

  // ── 1. Fleet stats ────────────────────────────────────────────────
  const { fleet } = await service.getFleet();
  assert.equal(fleet.total, 3, 'only payloads counted');
  assert.equal(fleet.inOrbit, 2, 'payloads without DECAY_DATE');
  assert.equal(fleet.reEntered, 1, 'payloads with DECAY_DATE');
  assert.ok(fleet.lastUpdated > 0, 'lastUpdated timestamp');

  // ── 2. Re-entries (DECAYING feed, Starlink only, capped 8) ────────
  const reEntries = await service.getFleet();
  assert.ok(Array.isArray(reEntries.reEntries), 'reEntries array');
  assert.equal(reEntries.reEntries.length, 2, 'only STARLINK objects from the DECAYING feed');
  assert.equal(reEntries.reEntries[0].name, 'STARLINK-1067', 're-entry name preserved');

  // ── 3. Pass predictions ───────────────────────────────────────────
  const passes = await service.getPasses({ lat: 39.7392, lon: -104.9903 });
  assert.ok(Array.isArray(passes.passes), 'passes array');
  for (const p of passes.passes) {
    assert.ok(p.name.startsWith('STARLINK'), 'pass name');
    assert.ok(typeof p.maxElev === 'number' && p.maxElev >= 10, 'pass above 10°');
    assert.ok(p.timeMs > 0 && p.timeMs < Date.now() + 26 * 3600 * 1000, 'pass within the next 24h+');
    assert.ok(p.azimuth >= 0 && p.azimuth < 360, 'azimuth in range');
  }

  // ── 4. Caching ────────────────────────────────────────────────────
  const satcatBefore = satcatCalls;
  const decayingBefore = decayingCalls;
  const tleBefore = tleCalls;
  await service.getFleet();
  await service.getPasses({ lat: 39.7392, lon: -104.9903 });
  assert.equal(satcatCalls, satcatBefore, 'fleet stats served from the 12h cache');
  assert.equal(decayingCalls, decayingBefore, 'decaying feed served from the fleet cache');
  assert.equal(tleCalls, tleBefore, 'TLE group served from the in-process cache');

  // Different location cell → recompute passes (TLEs still cached).
  await service.getPasses({ lat: 40.41, lon: -3.70 });
  assert.equal(tleCalls, tleBefore, 'TLE cache reused across location cells');

  // ── 5. Failure handling ───────────────────────────────────────────
  const brokenService = makeService(async () => {
    throw Object.assign(new Error('boom'), { code: 'NETWORK' });
  });
  await assert.rejects(() => brokenService.getFleet(), (err) => err.code === 'NETWORK',
    'upstream network failure propagates the stable code');

  const badJsonService = makeService(async () => ({ text: '<html>404</html>', json: () => { throw new Error('bad json'); } }));
  await assert.rejects(() => badJsonService.getFleet(), (err) => err.code === 'BAD_JSON',
    'non-JSON SATCAT response → BAD_JSON');

  // ── 6. Constructor validation ─────────────────────────────────────
  assert.throws(() => new StarlinkDataService({}), /requires externalFetch/);

  // ── 7. Time budget — the RPC answers before the client's 60s abort ────
  // Regression: [API.rpc] request timed out after 60000ms for
  // getStarlinkData. The browser aborts API.rpc at 60s
  // (js/api.service.mjs); the old transport (3 × 20s per feed) could exceed
  // that on its own. Contract: constants keep one feed's worst case inside
  // the service budget, the budget under the abort, and a stalled upstream
  // rejects UPSTREAM_TIMEOUT at ~budgetMs.
  {
    assert.ok(SERVICE_BUDGET_MS < 60000,
      'service budget (' + SERVICE_BUDGET_MS + 'ms) stays under the browser 60s API.rpc abort');
    assert.ok(FETCH_TIMEOUT_MS * (1 + FETCH_RETRIES) < SERVICE_BUDGET_MS,
      'one feed at worst (attempts × per-attempt timeout) fits inside the service budget');

    const optsSeen = [];
    const stalled = makeService((_url, opts) => {
      optsSeen.push(opts);
      return new Promise(() => {}); // never settles — a stalled CelesTrak
    }, { budgetMs: 60 });
    const startedAt = Date.now();
    await assert.rejects(() => stalled.getStarlinkData({ lat: 1, lon: 2 }),
      (err) => err && err.code === 'UPSTREAM_TIMEOUT',
      'stalled upstream rejects with the stable UPSTREAM_TIMEOUT code');
    const elapsed = Date.now() - startedAt;
    assert.ok(elapsed >= 55 && elapsed < 3000,
      'the budget fires at ~budgetMs instead of hanging (got ' + elapsed + 'ms)');
    assert.ok(optsSeen.length >= 1, 'fetches were attempted before the budget fired');
    for (const opts of optsSeen) {
      assert.equal(opts.timeoutMs, 15000, 'per-attempt timeout stays bounded');
      assert.equal(opts.retries, 1, 'retries stay bounded so the worst case fits the budget');
    }
  }

  console.log('StarlinkDataService.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('StarlinkDataService.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };