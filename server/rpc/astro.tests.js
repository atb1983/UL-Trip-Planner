'use strict';

/**
 * server/rpc/astro.tests.js — PR-A8 astro domain handler contract tests.
 *
 * Covers:
 *   1. canHandle — only getLunarForecastData is claimed.
 *   2. Delegation — args are forwarded to the injected LunarPhasePresenter
 *      and the presenter result is returned unchanged.
 *   3. Fail-closed — presenter missing → METHOD_NOT_REGISTERED; unknown
 *      method → generic error.
 *   4. Factory validation — getLunarPresenter is required.
 */

const assert = require('node:assert/strict');

const { ASTRO_METHODS, createAstroHandler } = require('./astro');

async function run() {
  // ── 1. Method set + canHandle ─────────────────────────────────────
  assert.deepEqual([...ASTRO_METHODS].sort(), ['getLunarForecastData'],
    'ASTRO_METHODS owns exactly getLunarForecastData (PR-A8 migration)');

  const fakePresenter = {
    getLunarForecastData(locationInfo, mode) {
      return {
        location: (locationInfo && locationInfo.name) || (locationInfo || 'Madrid'),
        weatherMode: mode || 'live',
        forecast: [{ date: '2026-08-10', phase: 0.5 }],
      };
    },
  };
  const handler = createAstroHandler({ getLunarPresenter: () => fakePresenter });

  assert.equal(handler.canHandle('getLunarForecastData'), true);
  assert.equal(handler.canHandle('showLunarPhaseDialog'), false,
    'dialog render bridges stay legacy — not claimed by the astro handler');
  assert.equal(handler.canHandle('getAstroEventsData'), false,
    'astro-events stays in the legacy inventory');

  // ── 2. Delegation ─────────────────────────────────────────────────
  const result = await handler.execute(
    'getLunarForecastData',
    [{ lat: 38.9838, lon: -3.9306, name: 'Daimiel' }, 'live'],
    'user-a'
  );
  assert.equal(result.location, 'Daimiel', 'locationInfo.name forwarded to presenter');
  assert.equal(result.weatherMode, 'live', 'mode forwarded to presenter');
  assert.ok(Array.isArray(result.forecast) && result.forecast.length === 1,
    'presenter forecast array returned unchanged');

  // 1-arg form (location string) — the LunarPhaseDialog cold path.
  const result1 = await handler.execute('getLunarForecastData', ['Toledo', 'mock'], 'user-b');
  assert.equal(result1.location, 'Toledo', 'string location forwarded');
  assert.equal(result1.weatherMode, 'mock', 'mock mode forwarded');

  // ── 3. Fail-closed ────────────────────────────────────────────────
  const missingHandler = createAstroHandler({ getLunarPresenter: () => null });
  await assert.rejects(
    () => missingHandler.execute('getLunarForecastData', [], 'user-a'),
    (error) => {
      assert.equal(error.code, 'METHOD_NOT_REGISTERED');
      assert.match(error.message, /not available on the server runtime/);
      return true;
    }
  );

  const presenterWithoutFn = { getLunarForecastData: undefined };
  const partialHandler = createAstroHandler({ getLunarPresenter: () => presenterWithoutFn });
  await assert.rejects(
    () => partialHandler.execute('getLunarForecastData', [], 'user-a'),
    (error) => error.code === 'METHOD_NOT_REGISTERED',
    'presenter object without the method fails closed too'
  );

  await assert.rejects(
    () => handler.execute('not-an-astro-method', [], 'user-a'),
    /Unsupported astro RPC method/,
    'unknown method is rejected'
  );

  // ── 4. Factory validation ─────────────────────────────────────────
  assert.throws(() => createAstroHandler({}), /requires getLunarPresenter/);
  assert.throws(() => createAstroHandler({ getLunarPresenter: 'nope' }), /requires getLunarPresenter/);

  console.log('astro.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('astro.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };
