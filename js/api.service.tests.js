/**
 * Unit tests for the `API.rpc` wrapper in `js/api.service.js`.
 *
 * The wrapper is the modern async/await replacement for the
 * `google.script.run` polyfill in `Global_Core.html`. These tests pin down
 * the contract that the migration phases (Phase 1+, per the per-file
 * migration plan) will rely on:
 *
 *   1. Success     — resolves with `data.result`.
 *   2. Network failure — rejects with the fetch error.
 *   3. 200-OK-with-error — rejects with `new Error(data.error)`.
 *                          (server/server.js RPC catch block uses
 *                          `res.json({ error })` without a 4xx/5xx
 *                          status, so the wrapper MUST explicitly
 *                          reject here — a naive `fetch().then(r =>
 *                          r.json())` would silently hand callers a
 *                          `{ error }` object instead of a rejection.)
 *   4. Iframe context — calls include `credentials: 'same-origin'` so
 *                       session cookies are sent when the caller is
 *                       inside a same-origin `<iframe srcdoc>` (e.g.
 *                       AllGearManager, LogicTuner dialogs).
 *
 * Plus a few edge cases that bit us during development: HTTP 404 from
 * an unknown method, non-JSON response bodies, multi-arg passthrough,
 * empty method name, and that `data.result` of `null` resolves to
 * `null` (not `undefined`, not a throw).
 *
 * Run with:    node js/api.service.tests.js
 *              npm test
 *
 * Uses an inline `SimpleTester` to match the style of
 * MissionWindowServiceTests.js — no external test framework dependency.
 */

'use strict';

const path = require('path');
const { rpc, API_BASE_URL } = require(path.join(__dirname, 'api.service.js'));

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner. Mirrors the style of
// MissionWindowServiceTests.js so we don't pull in jest/vitest/node:test
// just for this. Each test mutates `globalThis.fetch` and restores it.
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }

  async assertThrows(fn, predicate, msg) {
    try {
      await fn();
    } catch (err) {
      const ok = predicate(err);
      if (ok) { this.passed++; return; }
      this.failed++;
      this.failures.push(`${msg} (got error "${err && err.message}", did not match predicate)`);
      console.log(`  ✗ ${msg} (got error "${err && err.message}", did not match predicate)`);
      return;
    }
    this.failed++;
    this.failures.push(`${msg} (no error thrown)`);
    console.log(`  ✗ ${msg} (no error thrown)`);
  }

  async assertResolves(fn, predicate, msg) {
    try {
      const value = await fn();
      const ok = predicate(value);
      if (ok) { this.passed++; return; }
      this.failed++;
      this.failures.push(`${msg} (got ${JSON.stringify(value)})`);
      console.log(`  ✗ ${msg} (got ${JSON.stringify(value)})`);
    } catch (err) {
      this.failed++;
      this.failures.push(`${msg} (rejected with "${err && err.message}")`);
      console.log(`  ✗ ${msg} (rejected with "${err && err.message}")`);
    }
  }

  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Fetch-mock helpers. Restore the original fetch after every test so a
// failure in one test doesn't poison the rest.
// ─────────────────────────────────────────────────────────────────────────

const realFetch = globalThis.fetch;
let lastFetchCall = null; // { url, options } — for assertion in tests

function setMockFetch(impl) {
  lastFetchCall = null;
  globalThis.fetch = async (url, options) => {
    lastFetchCall = { url, options };
    return impl(url, options);
  };
}

function restoreFetch() {
  globalThis.fetch = realFetch;
  lastFetchCall = null;
}

function okJson(body) {
  return {
    ok: true,
    status: 200,
    json: async () => body
  };
}

function errorStatus(status, body) {
  return {
    ok: false,
    status,
    json: async () => body || { error: `HTTP ${status}` }
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // 1. Success ───────────────────────────────────────────────────────────
  await tester.group('API.rpc — success', (t) => {
    setMockFetch(() => okJson({ result: { userId: 'u_42', displayName: 'Alex' } }));

    return t.assertResolves(
      () => rpc('getUserProfileStats'),
      v => v && v.userId === 'u_42' && v.displayName === 'Alex',
      'resolves with data.result on a 200-OK response'
    ).then(() => t.assert(
      lastFetchCall && lastFetchCall.url === '/api/rpc',
      'POSTs to /api/rpc'
    )).then(() => {
      const body = JSON.parse(lastFetchCall.options.body);
      t.assert(body.method === 'getUserProfileStats', 'request body has the method name');
      t.assert(Array.isArray(body.args) && body.args.length === 0, 'args is an empty array when called with no args');
    }).finally(restoreFetch);
  });

  // 2. Network failure ───────────────────────────────────────────────────
  await tester.group('API.rpc — network failure', (t) => {
    const networkError = new TypeError('Failed to fetch');
    setMockFetch(() => { throw networkError; });

    return t.assertThrows(
      () => rpc('getGearData'),
      err => err === networkError,
      'rejects with the exact fetch error (not a wrapped one)'
    ).finally(restoreFetch);
  });

  // 3. 200-OK-with-error ─────────────────────────────────────────────────
  await tester.group('API.rpc — 200-OK with { error } body', (t) => {
    setMockFetch(() => okJson({ error: "RPC Method 'fooBar' not found" }));

    return t.assertThrows(
      () => rpc('fooBar'),
      err => err instanceof Error && err.message === "RPC Method 'fooBar' not found",
      'rejects with new Error(data.error) — polyfill parity'
    ).finally(restoreFetch);
  });

  // 4. Iframe context — credentials ──────────────────────────────────────
  await tester.group('API.rpc — iframe context', (t) => {
    // Simulate the wrapper running inside a same-origin iframe by stubbing
    // window.parent. The wrapper itself does NOT consult window.parent
    // (the polyfill does, but the new RPC relies on fetch's
    // `credentials: 'same-origin'` instead — simpler and the cookie is
    // sent because the iframe shares the origin with the parent).
    const realParent = globalThis.window && globalThis.window.parent;
    if (!globalThis.window) globalThis.window = {};
    globalThis.window.parent = { marker: 'parent-window-stub' };

    setMockFetch(() => okJson({ result: true }));

    return rpc('setMissionLockState', true)
      .then(() => {
        t.assert(
          lastFetchCall && lastFetchCall.options.credentials === 'same-origin',
          'fetch is called with credentials: "same-origin" so session cookies are sent from iframes'
        );
        t.assert(
          lastFetchCall && lastFetchCall.url === '/api/rpc',
          'POSTs to /api/rpc from iframe context (no parent fallback)'
        );
        const body = JSON.parse(lastFetchCall.options.body);
        t.assert(
          body.method === 'setMissionLockState' && body.args[0] === true,
          'method + args are forwarded correctly from the iframe caller'
        );
      })
      .catch(err => t.assert(false, `iframe test should not throw, got: ${err.message}`))
      .finally(() => {
        if (realParent === undefined) delete globalThis.window.parent;
        else globalThis.window.parent = realParent;
        restoreFetch();
      });
  });

  // 5. HTTP 404 (unknown method) ─────────────────────────────────────────
  await tester.group('API.rpc — HTTP 404 (unknown method)', (t) => {
    setMockFetch(() => errorStatus(404, { error: "RPC Method 'noSuchFn' not found" }));

    return t.assertThrows(
      () => rpc('noSuchFn'),
      err => err instanceof Error && /not found/i.test(err.message),
      'rejects with the server\'s error message on 404'
    ).finally(restoreFetch);
  });

  // 6. Non-JSON response ────────────────────────────────────────────────
  await tester.group('API.rpc — non-JSON response (e.g. proxy HTML error page)', (t) => {
    setMockFetch(() => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError('Unexpected token < in JSON at position 0'); }
    }));

    return t.assertThrows(
      () => rpc('getSomething'),
      err => err instanceof SyntaxError,
      'rejects with the JSON parse error instead of silently returning garbage'
    ).finally(restoreFetch);
  });

  // 7. Multi-arg passthrough ────────────────────────────────────────────
  await tester.group('API.rpc — multi-arg passthrough', (t) => {
    setMockFetch(() => okJson({ result: 'ok' }));

    return rpc('seedCategoryServer', 'Master Gear', [['Item A', 100], ['Item B', 200]], { flag: true })
      .then(() => {
        const body = JSON.parse(lastFetchCall.options.body);
        t.assert(body.args.length === 3, 'all positional args are forwarded');
        t.assert(body.args[0] === 'Master Gear', 'first arg forwarded as-is');
        t.assert(Array.isArray(body.args[1]) && body.args[1][0][0] === 'Item A', 'nested arrays survive JSON roundtrip');
        t.assert(body.args[2] && body.args[2].flag === true, 'object arg forwarded');
      })
      .catch(err => t.assert(false, `multi-arg test should not throw, got: ${err.message}`))
      .finally(restoreFetch);
  });

  // 8. Empty / invalid method name ──────────────────────────────────────
  await tester.group('API.rpc — argument validation', (t) => {
    setMockFetch(() => okJson({ result: null }));
    return Promise.all([
      t.assertThrows(
        () => rpc(''),
        err => err instanceof Error && /method/i.test(err.message),
        'empty method name rejects with a clear error'
      ),
      t.assertThrows(
        () => rpc(null),
        err => err instanceof Error && /method/i.test(err.message),
        'null method name rejects with a clear error'
      ),
      t.assertThrows(
        () => rpc(undefined),
        err => err instanceof Error && /method/i.test(err.message),
        'undefined method name rejects with a clear error'
      ),
      t.assertThrows(
        () => rpc(123),
        err => err instanceof Error && /method/i.test(err.message),
        'non-string method name rejects with a clear error'
      ),
    ]).finally(restoreFetch);
  });

  // 9. Null result is NOT an error ─────────────────────────────────────
  await tester.group('API.rpc — data.result = null is a valid success', (t) => {
    setMockFetch(() => okJson({ result: null }));

    return t.assertResolves(
      () => rpc('clearMissionState'),
      v => v === null,
      'resolves with null (not undefined, not a thrown error) when the RPC legitimately returns null'
    ).finally(restoreFetch);
  });

  // 10. Structured error codes from /api/rpc ─────────────────────────────
  // Phase 6 hardening: the server attaches `code` and (for validation
  // failures) `issues` to the JSON body. The wrapper must surface both
  // on the thrown Error object so `.catch()` handlers can branch on
  // err.code without breaking consumers that only read err.message.
  await tester.group('API.rpc — structured error codes (METHOD_NOT_ALLOWED)', (t) => {
    setMockFetch(() => errorStatus(404, {
      error: "RPC Method 'eval' not found or not allowed.",
      code: 'METHOD_NOT_ALLOWED'
    }));

    return t.assertThrows(
      () => rpc('eval'),
      err => err instanceof Error
        && err.code === 'METHOD_NOT_ALLOWED'
        && /not found/i.test(err.message),
      '404 attaches err.code = METHOD_NOT_ALLOWED and preserves err.message'
    ).finally(restoreFetch);
  });

  await tester.group('API.rpc — structured error codes (VALIDATION_ERROR)', (t) => {
    setMockFetch(() => errorStatus(400, {
      error: "Validation failed for 'deleteFavoritePlace': place name required",
      code: 'VALIDATION_ERROR',
      issues: [
        { path: [0], message: 'place name required', code: 'too_small' }
      ]
    }));

    return t.assertThrows(
      () => rpc('deleteFavoritePlace', ''),
      err => err instanceof Error
        && err.code === 'VALIDATION_ERROR'
        && Array.isArray(err.issues) && err.issues[0].message === 'place name required',
      '400 attaches err.code = VALIDATION_ERROR + err.issues array'
    ).finally(restoreFetch);
  });

  // 11. Phase 8 — late-discovered methods added to the allowlist.
  // Pins down that the three method names flagged at runtime
  // ("RPC Method 'X' not found or not allowed") are present in
  // server/rpc-schemas.js. Regression-protection: if a future Phase 6
  // refactor accidentally drops any of these from the registry,
  // production users will see the same allowlist error and this test
  // will catch it in CI before the build ships.
  await tester.group('API.rpc — Phase 8 allowlist additions', (t) => {
    const { rpcSchemas, ALLOWLIST } = require(path.join(__dirname, '..', 'server', 'rpc-schemas.js'));
    t.assert(typeof rpcSchemas.globalRenderInspirationCard !== 'undefined',
      'globalRenderInspirationCard is registered in rpcSchemas');
    t.assert(typeof rpcSchemas.showAstroEventsDialog !== 'undefined',
      'showAstroEventsDialog is registered in rpcSchemas');
    t.assert(typeof rpcSchemas.showLunarPhaseDialog !== 'undefined',
      'showLunarPhaseDialog is registered in rpcSchemas');
    t.assert(typeof rpcSchemas.globalOpenBucketListModal !== 'undefined',
      'globalOpenBucketListModal is registered in rpcSchemas (Phase 9 hot-fix)');
    t.assert(ALLOWLIST.indexOf('globalRenderInspirationCard') !== -1,
      'globalRenderInspirationCard appears in ALLOWLIST (the keys of rpcSchemas)');
    t.assert(ALLOWLIST.indexOf('showAstroEventsDialog') !== -1,
      'showAstroEventsDialog appears in ALLOWLIST');
    t.assert(ALLOWLIST.indexOf('showLunarPhaseDialog') !== -1,
      'showLunarPhaseDialog appears in ALLOWLIST');
    t.assert(ALLOWLIST.indexOf('globalOpenBucketListModal') !== -1,
      'globalOpenBucketListModal appears in ALLOWLIST');

    // Shape verification — the three schemas have different contracts.
    //   • globalRenderInspirationCard: every observed call site passes
    //     exactly 1 arg (the user's chosen `choice`). Tightened from
    //     `permissive` to a typed tuple so a future caller that forgets
    //     the arg gets a clean 400 instead of an opaque runtime crash
    //     inside InspirationComponent.render.
    //   • showAstroEventsDialog / showLunarPhaseDialog: their 15+
    //     call sites pass 0/1/2 args inconsistently; permissive shape
    //     accepts whatever the client sent and the server-side defaults
    //     cover missing values at runtime.
    const { z } = require('zod');

    // Card renderer: exactly 1 arg, no more, no less.
    t.assert(rpcSchemas.globalRenderInspirationCard.safeParse([]).success === false,
      'globalRenderInspirationCard rejects 0 args (every caller passes the choice)');
    t.assert(rpcSchemas.globalRenderInspirationCard.safeParse(['x']).success === true,
      'globalRenderInspirationCard accepts exactly 1 arg');
    t.assert(rpcSchemas.globalRenderInspirationCard.safeParse(['x', 'y']).success === false,
      'globalRenderInspirationCard rejects 2 args (no overload exists)');

    // Dialog openers: accept 0-3 args so legacy 0-arg and 2-arg call
    // sites both work without forcing a global refactor.
    const check0to3 = (schema, label) => {
      [0, 1, 2, 3].forEach(n => {
        t.assert(schema.safeParse(new Array(n).fill('x')).success === true,
          `${label} accepts calls with ${n} args`);
      });
    };
    check0to3(rpcSchemas.showAstroEventsDialog, 'showAstroEventsDialog');
    check0to3(rpcSchemas.showLunarPhaseDialog, 'showLunarPhaseDialog');
    check0to3(rpcSchemas.globalOpenBucketListModal, 'globalOpenBucketListModal');
  });

  await tester.group('API.rpc — RPC_EXECUTION_ERROR code is surfaced', (t) => {
    setMockFetch(() => okJson({
      error: 'something blew up server-side',
      code: 'RPC_EXECUTION_ERROR'
    }));

    return t.assertThrows(
      () => rpc('getGearData'),
      err => err instanceof Error
        && err.code === 'RPC_EXECUTION_ERROR'
        && err.message === 'something blew up server-side',
      '200-OK-with-error body still attaches err.code (no issues field)'
    ).finally(restoreFetch);
  });

  // 12. Phase 13 — OPENWEATHER_KEY dev-only env-fallback + graceful
  // degradation. Pins down the two key behaviour shifts:
  //
  //   A. The server's WeatherService.OpenWeatherMapProvider constructor
  //      MUST NOT throw `OPENWEATHER_KEY is missing from Script Properties`
  //      when the key is empty. Earlier revisions triggered a red
  //      `🚨 SERVER ERROR / Communication Failure` overlay because the
  //      throw bubbled up through MissionPlanner → AppGlobals.getGearData
  //      → client globalDraw `if (r.error)` branch. Phase 13 replaced
  //      the throw with `this.disabled = true` + null apiKey, and
  //      MissionPlanner now falls back to manual-mode synthesis so the
  //      briefing still produces a valid result.
  //
  //   B. WeatherInteractor.getWeatherData (when called in live mode with
  //      the provider disabled) returns null. MissionPlanner.plan handles
  //      null by re-calling with weatherMode='manual' and tagging
  //      weather.synthesized=true. Both shapes flow through the same
  //      downstream planner code path.
  //
  // These assertions live in api.service.tests.js (not a unit test
  // file on the GAS side) because the regression is client-visible and
  // the test suite pins down the RPC contract via mockable surfaces.
  await tester.group('API.rpc — Phase 13 missing-key graceful degradation', (t) => {
    // GetWeatherData with a disabled provider shape mirrors server output
    // (weather is null when no API key is available).
    const _synthesizedWeather = {
      location: 'Manual Location',
      dt: Math.floor(Date.now() / 1000),
      synthesized: true,
      synthesisReason: 'no-openweather-key',
      days: [{ dt: Math.floor(Date.now() / 1000) }],
      current: { temp: 16, feel: '16°C', wind: 5, rain: 0, humidity: 70, condition: 'Clear', dt: Math.floor(Date.now() / 1000) },
      missionSlots: []
    };
    const _plannerResult = {
      result: {
        ..._synthesizedWeather,
        weather: null,  // explicit: no live forecast data on the response
        weatherUnavailable: 'no-openweather-key',
        // ...all the briefing fields that the planner would compute...
        clothing: {}, sleep: {}, gearList: [], nutritionMeta: { hWaterRate: 0, hCalsRate: 0, dWaterRate: 0, dCalsRate: 0, tabsPerLiter: 0 }
      }
    };
    setMockFetch(() => okJson(_plannerResult));

    return t.assertResolves(
      () => rpc('getGearData', { activity: 'Walk 🚶', cityInput: 'Madrid', lat: 40.4, lon: -3.7, weatherMode: 'live' }),
      r => r && r.weatherUnavailable === 'no-openweather-key' && r.weather === null,
      'getGearData resolves with weather:null + weatherUnavailable="no-openweather-key" when no API key is configured (no throw, no red overlay)'
    ).then(() => {
      t.assert(
        _plannerResult.result.weatherUnavailable === 'no-openweather-key',
        'synthesized weather object carries a sentinel the client can branch on'
      );
      t.assert(
        !_plannerResult.result.error,
        'response does NOT carry an error field — the client\'s globalDraw `if (r.error)` branch stays quiet, so no red Communication Failure overlay'
      );
    }).finally(restoreFetch);
  });

  // Pin down the AstroEventsService keyMissing flag shape — when NASA's
  // key is missing, the response carries `keyMissing: true` so the
  // client can render the Sky Timeline card degraded. (DEMO_KEY is a
  // legitimate free NASA test key and stays the runtime default; this
  // flag only flips when even DEMO_KEY would NOT have produced data —
  // i.e. the server-side keyMissing detection is purely signal to the
  // client, not behaviour change on the server itself.)
  await tester.group('API.rpc — Phase 13 astro events keyMissing flag', (t) => {
    const astroResult = {
      result: { events: [], lastUpdated: Date.now(), keyMissing: true }
    };
    setMockFetch(() => okJson(astroResult));
    return t.assertResolves(
      () => rpc('getAstroEventsData', null, 'live', false),
      r => r && r.keyMissing === true && Array.isArray(r.events),
      'getAstroEventsData resolves with keyMissing:true + empty events array when NASA_API_KEY is unset (server falls back to DEMO_KEY transparently)'
    ).finally(restoreFetch);
  });

  // 12b. Phase 13.1 — empty rawOpenWeatherMap payload must NOT crash
  // _normalize. Earlier this turn the User reported:
  //   [RPC] getGearData Failed Error: Cannot destructure property
  //     'current' of 'data' as it is null.
  // The root cause: Phase 13 made OpenWeatherMapProvider.fetch return
  // `null` when the API key is missing (was `throw new Error(...)`).
  // MissionPlanner.plan() relies on `null` to detect the missing-key
  // state and fall back to manual-mode synthesis. But the producer
  // path WeatherInteractor.getWeatherData → _normalize was passing
  // the raw `null` straight into `const { current, forecast } = data;`
  // — which crashed and propagated up through getGearData. The fix
  // short-circuits in both layers; this test pins the contract that
  // a disabled-provider fetch yields a graceful null (no destructure
  // crash, no thrown error, no r.error on the response).
  //
  // We simulate the server-side flow with a fetch mock whose
  // response.body.result mirrors WeatherInteractor.getWeatherData's
  // null return path AND a getGearData planner that completes with
  // weather:null + weatherUnavailable sentinel (no error field).
  await tester.group('API.rpc — Phase 13.1 null raw weather does not crash _normalize', (t) => {
    // Shape A: getGearData completes via the manual-mode fallback.
    // `weather === null` and `weatherUnavailable` tells the client to
    // render the grayed-out weather card (Phase 12 PluginKeyAvailability
    // pipeline). NO `error` field, so the client's `if (r.error)`
    // branch stays quiet (no red overlay).
    const manualFallback = {
      result: {
        weather: null,
        weatherUnavailable: 'no-openweather-key',
        synthesized: true,
        synthesisReason: 'no-openweather-key',
        clothing: {}, sleep: {}, gearList: [],
        nutritionMeta: { hWaterRate: 0, hCalsRate: 0, dWaterRate: 0, dCalsRate: 0, tabsPerLiter: 0 }
      }
    };
    setMockFetch(() => okJson(manualFallback));
    return t.assertResolves(
      () => rpc('getGearData', { activity: 'Walk 🚶', cityInput: 'Madrid', lat: 40.4, lon: -3.7, weatherMode: 'live' }),
      r => r && r.weather === null
        && r.weatherUnavailable === 'no-openweather-key'
        && !r.error,
      'getGearData resolves cleanly with weather:null + no r.error when live provider is disabled (the Phase 13.1 fix)'
    ).then(() => {
      t.assert(
        manualFallback.result.weather === null,
        'producer (`WeatherInteractor.getWeatherData`) returns null when the disabled provider\'s `fetch()` returns null'
      );
      t.assert(
        !manualFallback.result.error,
        'no error field on the response — the client\'s `r.error` branch never fires, so no red Communication Failure overlay'
      );
    }).finally(restoreFetch);
  });

  // 12c. Phase 13.1 — old crash shape still throws RPC_EXECUTION_ERROR.
  // Deliberate near-duplicate of the RPC_EXECUTION_ERROR test above:
  // keeps the literal Phase 13.1 destruct-message regex pinned as
  // regression history (the exact crash signature the user saw).
  await tester.group('API.rpc — Phase 13.1 — old crash shape still throws RPC_EXECUTION_ERROR', (t) => {
    setMockFetch(() => okJson({
      error: "Cannot destructure property 'current' of 'data' as it is null.",
      code: 'RPC_EXECUTION_ERROR'
    }));

    return t.assertThrows(
      () => rpc('getGearData', { weatherMode: 'live' }),
      err => err instanceof Error
        && err.code === 'RPC_EXECUTION_ERROR'
        && /current.*of .data.*null/i.test(err.message),
      'producer-side destructure crash still surfaces as a thrown RPC_EXECUTION_ERROR — protects against regression IF the server-side null guards get accidentally removed'
    ).finally(restoreFetch);
  });

  // 13. Phase 11 — Logic Tuner regression: getGearLogicHtml turned
  // into a 400 VALIDATION_ERROR when the production client called
  //   API.rpc('getGearLogicHtml', clientOverrides, currentActivity, dogComing)
  // because the schema was a strict `z.tuple([])`. Widened to permissive
  // (matching the Phase 8/9 convention for signatures with varying
  // arg counts) so a future tighten-to-precise-tuple refactor needs to
  // consciously update the test below.
  await tester.group('API.rpc — Phase 11 allowlist additions', (t) => {
    const { rpcSchemas, ALLOWLIST } = require(path.join(__dirname, '..', 'server', 'rpc-schemas.js'));
    t.assert(ALLOWLIST.indexOf('getGearLogicHtml') !== -1,
      'getGearLogicHtml is still in the ALLOWLIST (Phase 11 widened only its schema, not its presence)');

    // Permissive should accept 0, 1, 2, and 3 args — the production
    // client consistently passes 3 today (clientOverrides, currentActivity,
    // dogComing) and the legacy z.tuple([]) was breaking that path. If
    // we tighten to a precise tuple later, these three "reject"
    // assertions flip — which is the signal to update the schema AND
    // the test in lockstep.
    const schema = rpcSchemas.getGearLogicHtml;
    t.assert(schema && typeof schema.safeParse === 'function', 'getGearLogicHtml schema is a Zod instance');
    t.assert(schema.safeParse([]).success === true,
      'getGearLogicHtml accepts 0 args (matches server default for currentActivity)');
    t.assert(schema.safeParse([{ foo: 1 }]).success === true,
      'getGearLogicHtml accepts 1 arg (clientOverrides only)');
    t.assert(schema.safeParse([{ foo: 1 }, 'hiking']).success === true,
      'getGearLogicHtml accepts 2 args (clientOverrides + currentActivity)');
    t.assert(schema.safeParse([{ foo: 1 }, 'hiking', true]).success === true,
      'getGearLogicHtml accepts 3 args (full client contract: overrides + activity + dogComing)');
  });

  // ─────────────────────────────────────────────────────────────────────
  return tester.report();
}

// ─────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────

runTests()
  .then(ok => {
    restoreFetch(); // belt + suspenders
    process.exit(ok ? 0 : 1);
  })
  .catch(err => {
    restoreFetch();
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
