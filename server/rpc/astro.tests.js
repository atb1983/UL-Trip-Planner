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
 *   5. getStarlinkData — claimed by ASTRO_METHODS, delegates to the
 *      injected StarlinkDataService, fails closed when the service is
 *      missing, and returns a graceful error on upstream failure.
 */

const assert = require('node:assert/strict');

const { ASTRO_METHODS, createAstroHandler } = require('./astro');

async function run() {
  // ── 1. Method set + canHandle ─────────────────────────────────────
  assert.deepEqual([...ASTRO_METHODS].sort(), ['getAstroEventsData', 'getLunarForecastData', 'getStarlinkData', 'getTrackedSatellites'],
    'ASTRO_METHODS owns the astro DATA methods (PR-A8 slice 7 + Starlink + tracked satellites)');

  const fakePresenter = {
    getLunarForecastData(locationInfo, mode) {
      return {
        location: (locationInfo && locationInfo.name) || (locationInfo || 'Madrid'),
        weatherMode: mode || 'live',
        forecast: [{ date: '2026-08-10', phase: 0.5 }],
      };
    },
    getForecast(locationInfo, mode, forceRefresh) {
      return {
        events: [{ id: 'e1' }],
        location: (locationInfo && locationInfo.name) || (locationInfo || 'Madrid'),
        weatherMode: mode || 'live',
        coords: { lat: 40.41, lon: -3.70 },
        lastUpdated: 1700000000000,
      };
    },
  };
  const handler = createAstroHandler({ getLunarPresenter: () => fakePresenter, getAstroPresenter: () => fakePresenter });

  assert.equal(handler.canHandle('getLunarForecastData'), true);
  assert.equal(handler.canHandle('getAstroEventsData'), true,
    'astro-events data is claimed by the astro handler (PR-A8 slice 7)');
  assert.equal(handler.canHandle('showLunarPhaseDialog'), false,
    'dialog render bridges stay with the render handler — not the astro data handler');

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

  // ── 2b. getAstroEventsData delegation + failure ─────────────────
  const events = await handler.execute('getAstroEventsData', ['Daimiel', 'live'], 'user-a');
  assert.ok(Array.isArray(events.events) && events.events.length === 1, 'events array returned');
  assert.equal(events.location, 'Daimiel', 'location forwarded to astro presenter');
  assert.equal(events.coords.lat, 40.41, 'default coords shape');
  assert.ok(events.lastUpdated, 'lastUpdated present');

  const eventsMissingHandler = createAstroHandler({ getLunarPresenter: () => fakePresenter, getAstroPresenter: () => null });
  const eventsFallback = await eventsMissingHandler.execute('getAstroEventsData', [], 'user-a');
  assert.deepEqual(eventsFallback, { error: 'Could not load celestial events.' }, 'missing astro presenter returns graceful error');

  // ── 2c. getStarlinkData delegation + failure ────────────────────
  const starlinkService = {
    async getStarlinkData({ lat, lon }) {
      return { fleet: { total: 1, inOrbit: 1, reEntered: 0 }, reEntries: [], passes: { passes: [] } };
    },
  };
  const starlinkHandler = createAstroHandler({
    getLunarPresenter: () => fakePresenter,
    getAstroPresenter: () => fakePresenter,
    getStarlinkService: () => starlinkService,
  });
  assert.equal(starlinkHandler.canHandle('getStarlinkData'), true,
    'getStarlinkData is claimed by the astro handler');
  const starlinkResult = await starlinkHandler.execute('getStarlinkData', [40.41, -3.70], 'user-a');
  assert.equal(starlinkResult.fleet.total, 1, 'fleet stats returned from the service');
  assert.ok(Array.isArray(starlinkResult.passes.passes), 'passes array shape');

  const starlinkMissing = createAstroHandler({
    getLunarPresenter: () => fakePresenter,
    getStarlinkService: () => null,
  });
  await assert.rejects(
    () => starlinkMissing.execute('getStarlinkData', [40.41, -3.70], 'user-a'),
    (error) => error.code === 'METHOD_NOT_REGISTERED',
    'missing Starlink service fails closed with METHOD_NOT_REGISTERED'
  );

  const starlinkFailing = createAstroHandler({
    getLunarPresenter: () => fakePresenter,
    getStarlinkService: () => ({
      getStarlinkData() { return Promise.reject(new Error('CelesTrak down')); },
    }),
  });
  const starlinkFailResult = await starlinkFailing.execute('getStarlinkData', [40.41, -3.70], 'user-a');
  assert.deepEqual(starlinkFailResult, { error: 'Could not load Starlink data.' },
    'upstream failure returns a graceful error object');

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
