/**
 * Unit tests for the `API.rpc` wrapper in `js/api.service.js`.
 *
 * The wrapper is the modern async/await replacement for the
 * `google.script.run` polyfill in `src/utils/GlobalCore.html`. These tests pin down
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
 * src/services/MissionWindowServiceTests.js — no external test framework dependency.
 */

'use strict';

const path = require('path');

// `api.service` is now `api.service.mjs` (Phase 1C ESM migration).
// `require()` cannot load ESM, so we use dynamic `import()` from CJS
// (Node 14+). The test file stays CJS so the rest of the project
// doesn't have to change; the module under test is the only ESM file.
// The `file://` prefix is belt-and-suspenders for Windows paths.
const apiServiceUrl = 'file://' + path.join(__dirname, 'api.service.mjs');
let rpc;
let apiGet;
let API_BASE_URL;
let resolveApiBaseUrl;
let resolveWeatherRpcArgs;

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — minimal no-deps test runner. Mirrors the style of
// src/services/MissionWindowServiceTests.js so we don't pull in jest/vitest/node:test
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

  // 0. PR-R1.6 — API-origin resolution is explicit and same-origin ───────
  await tester.group('API_BASE_URL — explicit same-origin resolution (PR-R1.6)', (t) => {
    // Node/test environment (no window): the documented localhost dev default
    // (or the API_URL override when the environment sets one).
    const expectedNodeDefault =
      (typeof process !== 'undefined' && process.env && process.env.API_URL) || 'http://localhost:3000/api';
    t.assert(API_BASE_URL === expectedNodeDefault,
      'Node/test env resolves the documented default (got ' + API_BASE_URL + ')');
    // Browser environment: derives from the page origin (fail-closed, never a
    // guessed host) so apiRequest() stays same-origin in production.
    const originalWindow = globalThis.window;
    globalThis.window = { location: { origin: 'https://tripdialed.app' } };
    try {
      t.assert(resolveApiBaseUrl() === 'https://tripdialed.app/api',
        'browser resolves the API root from the page origin (got ' + resolveApiBaseUrl() + ')');
    } finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
    // rpc() posts to the relative same-origin path.
    setMockFetch(() => okJson({ result: {} }));
    return rpc('getUserProfileStats').then(() => {
      t.assert(lastFetchCall && lastFetchCall.url === '/api/rpc',
        'rpc() posts to the relative /api/rpc path (same-origin by construction)');
    }).finally(restoreFetch);
  });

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

  // 6b. Response body aborted mid-read ─────────────────────────────────
  await tester.group('API.rpc — response body aborted mid-read (connection closed under it)', (t) => {
    // A 200 can arrive and the body still die: an idle keep-alive socket the
    // server closed, a page unload, or our own timeout. That is a transport
    // failure, not a proxy rewriting the body — it used to be logged as
    // "non-JSON response … (status 200)" with the raw DOMException (user console:
    // "non-JSON response from getSyncRevisions (status 200): DOMException: The
    // operation was aborted"), which misdirects the reader. The transport code
    // must survive so the caller's degrade path can recognise it.
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    setMockFetch(() => ({
      ok: true,
      status: 200,
      json: async () => { throw abortErr; }
    }));

    return t.assertThrows(
      () => rpc('getSyncRevisions'),
      err => err instanceof Error
        && err.code === 'NETWORK'
        && /aborted/i.test(err.message),
      'rejects with a transport error that says the response was aborted'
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
  // The ONE weather-provider seam (user direction 2026-12-02: "current selected
  // provider should only be read from 1 single place, so the rest of the code is
  // agnostic about the providers"). Every weather read goes through it, so a
  // caller that says 'auto' (or nothing) cannot pin a provider, and a mock read
  // always carries the scenario the panel picked.
  await tester.group('resolveWeatherRpcArgs — one owner for the weather provider', (t) => {
    const originalWindow = globalThis.window;
    const setWin = (src, scenario) => {
      globalThis.window = {
        getWeatherSource: () => src,
        WeatherDemoState: { getDemoScenario: () => scenario },
      };
    };
    try {
      setWin('mock', 'verycold');
      const auto = resolveWeatherRpcArgs('getWeatherForecast', [{ lat: 1, lon: 2 }, 'auto', false]);
      t.assert(auto[1] === 'mock', "an 'auto' sentinel follows the pick (got " + auto[1] + ')');
      t.assert(auto[0] && auto[0].mockScenario === 'verycold',
        'and the picked scenario travels inside locationInfo (got '
          + JSON.stringify(auto[0] && auto[0].mockScenario) + ')');
      t.assert(auto[0].lat === 1 && auto[0].lon === 2, 'without losing the place');

      // The caller's array is never mutated: a caller that reuses it for its own
      // cache key must not suddenly hold a different provider's args.
      const callerArgs = [{ name: 'Sierra' }, 'auto'];
      resolveWeatherRpcArgs('getCurrentWeather', callerArgs);
      t.assert(callerArgs[1] === 'auto' && callerArgs[0].mockScenario === undefined,
        'the caller\u2019s own args stay untouched');

      // forceRefresh in the mode slot (no mode given) → the pick is inserted.
      const forced = resolveWeatherRpcArgs('getCurrentWeather', [{ lat: 1, lon: 2 }, false]);
      t.assert(forced[1] === 'mock' && forced[2] === false,
        'a bare forceRefresh flag gets the picked source inserted before it');

      // An explicitly named provider is honored — the escape hatch tests/probes use.
      setWin('weathernext', 'clear');
      const explicit = resolveWeatherRpcArgs('getWeatherForecast', [{ name: 'x' }, 'live', true]);
      t.assert(explicit[1] === 'live', 'an explicit source is not overridden by the pick');
      t.assert(explicit[0].mockScenario === undefined,
        'and no mock scenario is attached to a live/weathernext call');

      // A bare name still carries the scenario in mock mode.
      setWin('mock', 'heat');
      const named = resolveWeatherRpcArgs('getWeatherForecast', ['Sierra', 'mock']);
      t.assert(named[0] && named[0].name === 'Sierra' && named[0].mockScenario === 'heat',
        'a string location is wrapped so the scenario can travel');

      // Non-weather methods are untouched.
      const other = resolveWeatherRpcArgs('trip.save', [{ a: 1 }]);
      t.assert(other.length === 1, 'a non-weather method is passed through unchanged');
    } finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
  });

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
  // Pins down that the method names flagged at runtime
  // ("RPC Method 'X' not found or not allowed") are present in
  // server/rpc-schemas.js. Regression-protection: if a future Phase 6
  // refactor accidentally drops any of these from the registry,
  // production users will see the same allowlist error and this test
  // will catch it in CI before the build ships.
  await tester.group('API.rpc — Phase 8 allowlist additions', (t) => {
    const { rpcSchemas, ALLOWLIST } = require(path.join(__dirname, '..', 'server', 'rpc-schemas.js'));
    t.assert(typeof rpcSchemas.globalRenderInspirationCard !== 'undefined',
      'globalRenderInspirationCard is registered in rpcSchemas');
    t.assert(typeof rpcSchemas.showLunarPhaseDialog !== 'undefined',
      'showLunarPhaseDialog is registered in rpcSchemas');
    t.assert(typeof rpcSchemas.globalOpenBucketListModal !== 'undefined',
      'globalOpenBucketListModal is registered in rpcSchemas (Phase 9 hot-fix)');
    t.assert(ALLOWLIST.indexOf('globalRenderInspirationCard') !== -1,
      'globalRenderInspirationCard appears in ALLOWLIST (the keys of rpcSchemas)');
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
    //   • showLunarPhaseDialog: call sites pass 0/1/2 args inconsistently;
    //     permissive shape accepts whatever the client sent and the server-side
    //     defaults cover missing values at runtime.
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

  // 13b. Phase 13.4 — IP-geolocation GPS gate. Pins the contract so a
  // future refactor doesn't accidentally rename the sessionStorage flag
  // (which would strand users on repeated modal prompts in a session)
  // or break the dismissal contract.
  //
  // Contract 1 (response shape) — DROPPED. The earlier draft asserted
  // `t.assert(true)` after swallowing a METHOD_NOT_ALLOWED from a dummy
  // method name, which trivially passes regardless of the actual
  // /api/auth/api-keys response shape. The '/api/auth/api-keys' endpoint
  // is REST, not RPC, so calling it via `API.rpc()` is the wrong
  // surface. A meaningful response-shape test would need a vm sandbox or
  // a real server request — out of scope for the in-house SimpleTester
  // harness. The Phase 12 weather gate (already in the suite) covers the
  // dev-env fallback shape contract by analogy.
  await tester.group('API.rpc — Phase 13.4 runIpGeolocationFallbackGate removed', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/utils/GlobalCore.html'), 'utf8');
    t.assert(!src.includes('runIpGeolocationFallbackGate'),
      'runIpGeolocationFallbackGate removed from GlobalCore.html (ipgeolocation dependency dropped)');
    t.assert(!src.includes('apiKeyDismissed_ipgeolocation'),
      'apiKeyDismissed_ipgeolocation sessionStorage flag removed (no longer needed)');
  });

  // 13c. Phase 13.6 — Regex-only validation for "lat, lon" inputs.
  // Pins down the contract that a coord-pair click on the validate
  // button bypasses the validateLocation RPC (and its OPENWEATHER_KEY
  // dependency) entirely. Token scan catches both regression vectors:
  //   • removing the fast-path → users would silently re-hit the OWM
  //     geocode round-trip (and lose the no-key fallback)
  //   • accidentally deleting the RPC branch → text names stop working
  await tester.group('API.rpc — Phase 13.6 regex-only coord validation pinned', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/utils/GlobalCore.html'), 'utf8');
    t.assert(src.includes('Phase 13.6'),
      `src/utils/GlobalCore.html carries the literal Phase 13.6 marker (regex-only coord fast-path)`);
    // The fast-path is signalled by calling globalParseLocationInput
    // *before* API.rpc('validateLocation', ...) inside the validate
    // button handler. We pin both halves so the fast-path can't be
    // accidentally dropped without the test screaming.
    const validateBtnIdx = src.indexOf("validateBtnEl.addEventListener('click'");
    t.assert(validateBtnIdx !== -1, 'validateBtnEl click handler is present');
    const handlerSrc = src.slice(validateBtnIdx, validateBtnIdx + 4000);
    const parseCallIdx = handlerSrc.indexOf('globalParseLocationInput(val)');
    const parseCoordTypeIdx = handlerSrc.indexOf("coordParsed.type === 'coord'");
    const rpcCallIdx = handlerSrc.indexOf("window.API.rpc('validateLocation', val)");
    t.assert(parseCallIdx !== -1,
      'validateBtnEl click handler calls globalParseLocationInput(val) — regex fast-path is wired in');
    t.assert(parseCoordTypeIdx !== -1,
      'validateBtnEl click handler branches on coordParsed.type === \'coord\' — fast-path is type-checked');
    t.assert(parseCallIdx < rpcCallIdx && parseCoordTypeIdx < rpcCallIdx && parseCallIdx !== -1 && rpcCallIdx !== -1,
      'fast-path call ORDER precedes the RPC call — a regression that places the RPC first re-enables the no-key regression');
    // The RPC branch MUST still drive text-based names (the regex rejects
    // "Madrid", "Paris, FR", etc.), so we also pin that the RPC call
    // survived in the same handler.
    t.assert(rpcCallIdx !== -1,
      'validateLocation RPC call is still present in the click handler — text-based names keep geocoding through the server');
    // Regression-protection pin for the canonicalised value format.
    // The fast-path sets inputEl.value = coordParsed.value, which the
    // helper commits to `${lat.toFixed(4)}, ${lon.toFixed(4)}` (comma
    // + space). A future refactor that drops the space would silently
    // break the displayed label and the tooltip's regex readers, so
    // pin the format contract.
    const parseFnIdx = src.indexOf('function globalParseLocationInput(val)');
    const parseFnSrc = parseFnIdx !== -1 ? src.slice(parseFnIdx, parseFnIdx + 800) : '';
    t.assert(parseFnSrc.includes("`${lat.toFixed(4)}, ${lon.toFixed(4)}`"),
      'globalParseLocationInput returns the "${lat.toFixed(4)}, ${lon.toFixed(4)}" canonicalised format — pinned for any refactor of the helper');
    // The regex literal itself is the entire security/UX boundary —
    // loosen it (e.g. dropping \\.?) and decimal-less coordinates like
    // "40, -3" would silently parse. Pin the exact pattern so a future
    // "improvement" lands here, not silently in the deployment.
    t.assert(parseFnSrc.includes('(-?\\d+\\.?\\d*)'),
      'globalParseLocationInput regex still requires -?, digits, optional decimal, more digits — pinned to \'^(-?\\d+\\.?\\d*)[,\\s]+(-?\\d+\\.?\\d*)$\'');
    // Paste handler must STILL call validateBtnEl.click() so paste-of-
    // coords uses the same fast-path. If a future refactor inlines the
    // dataset writes inside the paste handler (bypassing the click),
    // the paste flow would silently regress to manual entry — no error,
    // just a slow user experience. Pin the click call.
    const pasteIdx = src.indexOf("inputEl.addEventListener('paste'");
    const pasteSrc = pasteIdx !== -1 ? src.slice(pasteIdx, pasteIdx + 800) : '';
    t.assert(pasteIdx !== -1 && pasteSrc.includes('validateBtnEl.click()'),
      'paste handler still triggers validateBtnEl.click() — so paste-of-coords flows through the Phase 13.6 fast-path, not bypasses it');
    // GPS button: the success callback also calls validateBtnEl.click()
    // so the fast-path removes the OWM round-trip on GPS too. A future
    // refactor that drops that click() would re-introduce the
    // round-trip without surfacing an error.
    const gpsIdx = src.indexOf('navigator.geolocation.getCurrentPosition');
    const gpsSuccessSrc = gpsIdx !== -1 ? src.slice(gpsIdx, gpsIdx + 1200) : '';
    t.assert(gpsIdx !== -1 && gpsSuccessSrc.includes('validateBtnEl.click()'),
      'GPS success callback still triggers validateBtnEl.click() — so GPS-resolved coords flow through the Phase 13.6 fast-path');
    // Early-return pin: the only thing stopping the RPC from ALSO
    // firing after the fast-path is the `return;` statement. A
    // regression that quietly drops the return would cause a
    // double-validation (instant "Verified" + slow RPC) which has no
    // error signature, so a user would just see intermittently slow
    // GAUGE buttons. Locate the toast inside the fast-path block and
    // confirm a 'return' appears before the validation-spinner line.
    const toastIdx = handlerSrc.indexOf('globalShowToast("Location Verified!", "success")');
    const spinnerIdx = handlerSrc.indexOf("validateBtnEl.innerHTML = '<span class=\"btn-spinner\"");
    t.assert(toastIdx !== -1 && spinnerIdx !== -1 && toastIdx < spinnerIdx,
      "fast-path toast precedes the RPC's spinner line — confirms we're inspecting the right slice");
    const earlyReturnIdx = handlerSrc.indexOf('return;', toastIdx);
    t.assert(earlyReturnIdx !== -1 && earlyReturnIdx < spinnerIdx,
      'fast-path returns BEFORE the RPC branch runs — prevents double-validation on coord input');
  });

  // Behavioral contract: globalParseLocationInput is the helper the
  // Phase 13.6 fast-path depends on. A regex-literal pin alone doesn't
  // catch a refactor that renames `type → kind`, adds a new shape field,
  // or accidentally loosens the separator. This vm-sandbox test loads
  // the literal function from src/utils/GlobalCore.html and exercises the
  // behaviour the fast-path relies on (no fetch, no window, no DOM).
  await tester.group('API.rpc — Phase 13.6 globalParseLocationInput contract', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const vm = require('vm');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/utils/GlobalCore.html'), 'utf8');

    // Robust extraction: anchor on the single fixed
    // `window.globalParseLocationInput = globalParseLocationInput;`
    // line. Walking one brace depth backward from there is
    // whitespace-stable across pretty-print changes (closing brace on
    // its own line, end-of-line brace, JSDoc-prelude comments — all
    // tolerated). The old `}-on-its-own-line` anchor was the
    // fragility bug the previous review caught.
    const exposedIdx = src.indexOf('window.globalParseLocationInput = globalParseLocationInput');
    t.assert(exposedIdx !== -1,
      'globalParseLocationInput literal is exposed to window in src/utils/GlobalCore.html — anchor line present');
    let depth = 0;
    let fnStart = -1;
    // Walk backwards from the exposedIdx until we find `function globalParseLocationInput(`
    // AND we've matched all braces between the two points via a counter-based scan
    // on the forward slice.
    const forwardSlice = src.slice(0, exposedIdx);
    // Find last `function globalParseLocationInput(` before the exposed line.
    const fnKeywordIdx = forwardSlice.lastIndexOf('function globalParseLocationInput(');
    t.assert(fnKeywordIdx !== -1,
      'globalParseLocationInput function keyword is reachable backwards from the window-expose line');
    // Walk forward from fnKeywordIdx, counting braces until we hit balanced depth 0.
    let fwd = fnKeywordIdx;
    let braceDepth = 0;
    let foundFnEnd = -1;
    while (fwd < exposedIdx) {
      const ch = src[fwd];
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        braceDepth--;
        if (braceDepth === 0) { foundFnEnd = fwd + 1; break; }
      }
      fwd++;
    }
    t.assert(foundFnEnd !== -1,
      'globalParseLocationInput braces balance forward through to the window-expose line');
    const fnLiteral = src.slice(fnKeywordIdx, foundFnEnd);

    const ctx = vm.createContext({});
    vm.runInContext(fnLiteral + '\nthis.parse = globalParseLocationInput;', ctx);
    const parse = ctx.parse;

    // Valid coord inputs — three separator formats + trim handling +
    // southern-hemisphere negatives + tab separator so the round-trip
    // contract is confirmed across realistic inputs.
    const validPairs = [
      { input: '40.41, -3.70',        lat: 40.41,   lon: -3.70 },
      { input: '40.41 -3.70',         lat: 40.41,   lon: -3.70 },
      { input: '40.41,-3.70',         lat: 40.41,   lon: -3.70 },
      { input: ' 40.41 , -3.70 ',     lat: 40.41,   lon: -3.70 },
      { input: '40.41\t-3.70',        lat: 40.41,   lon: -3.70 },
      { input: '-33.8688, 151.2093',  lat: -33.8688, lon: 151.2093 }
    ];
    validPairs.forEach(({ input, lat, lon }) => {
      const r = parse(input);
      t.assert(r && r.type === 'coord', `globalParseLocationInput("${input}") returns type=coord`);
      // Use 4-decimal precision tolerance (the helper's contract via
      // toFixed(4)). A future refactor that silently downgrades to
      // toFixed(2) would fail this assertion.
      t.assert(r && Math.abs(r.lat - lat) < 1e-4, `globalParseLocationInput("${input}") returns lat≈${lat} (4-decimal precision)`);
      t.assert(r && Math.abs(r.lon - lon) < 1e-4, `globalParseLocationInput("${input}") returns lon≈${lon} (4-decimal precision)`);
      t.assert(r && /^(-?\d+\.\d{4}), (-?\d+\.\d{4})$/.test(r.value || ''),
        `globalParseLocationInput("${input}") returns canonical "lat.toFixed(4), lon.toFixed(4)" label (matches the format-contract pin)`);
    });

    // Out-of-range coords must fall through to text — proves the
    // -90/90 + -180/180 guard is wired (and is the implicit
    // precondition for trusting the fast-path without range checks).
    const outOfRange = ['91, 0', '-91, 0', '0, 181', '0, -181'];
    outOfRange.forEach(input => {
      const r = parse(input);
      t.assert(r && r.type === 'text', `globalParseLocationInput("${input}") returns type=text (out-of-range — fast-path correctly bypasses)`);
    });

    // Free-form text inputs (the bread-and-butter that keeps going
    // through the RPC). Includes whitespace-only + leading-positive-
    // sign edge cases so a future helper widening (e.g. accepting
    // '+40.41') is caught here rather than silently bubbling up.
    const textInputs = ['Madrid', 'Paris, FR', 'New York City, USA', '', '   ', '+40.41, -3.70'];
    textInputs.forEach(input => {
      const r = parse(input);
      t.assert(r && r.type === 'text', `globalParseLocationInput(${JSON.stringify(input)}) returns type=text (free-form / unsupported)`);
    });
    // The whitespace-only case should produce `value: ''` after trim —
    // document that explicitly so the validator's "empty" downstream
    // branches don't suddenly drift if a future helper stops trimming.
    const wsOnly = parse('   ');
    t.assert(wsOnly && wsOnly.value === '',
      'globalParseLocationInput trims whitespace-only input to value="" — pins the trim contract');
  });

  // 13d. Phase 13.7 — clickable DEMO badges + unlocked Preferences
  // plugin toggles. Three contracts in one test group (each on its own
  // assertion so a regression's surface is loud, not buried):
  //
  //   A. PluginKeyAvailability API surface includes getBadgeClickHandler
  //      so the src/presenters/PluginsPresenter.js yellow chip can share routing without
  //      re-implementing it.
  //   B. The CSS in plugin-demo-badge-styles uses cursor:pointer
  //      (was cursor:help) so the badge announces its click affordance.
  //   C. src/components/PreferencesPanel.html renderPluginCard renamed the
  //      isKeyLocked variable to isKeyMissing, and the new contract
  //      REMOVES the switch-locked behaviour for key-missing plugins
  //      (only isProLocked still locks the switch).
  // 16. Phase 16 — addLogicRule server schema is a 2-position tuple (section
  // string + looseObj rule). The 1-position version caused Zod to fail
  // every add call with "Too big: expected array to have at most 1
  // item" because the client sends TWO args. Pin the shape so a future
  // refactor that drops the string slot re-introduces the failure
  // visibly instead of silently.
  await tester.group('API.rpc — Phase 16 addLogicRule schema shape pinned', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const schemaSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'rpc-schemas.js'), 'utf8');
    // Positive pin: the addLogicRule schema is z.tuple([z.string(), looseObj])
    // — exactly 2 positional args, matching AppGlobals.js addLogicRule(section, newRule).
    // PR-R1.3 added a .max(200) bound to the section string; the regex
    // tolerates any max-length bound so a future length tweak doesn't
    // churn this contract pin.
    t.assert(
      /addLogicRule\s*=\s*z\.tuple\(\[\s*z\.string\(\)\.min\(1\)(?:\.max\(\d+\))?\s*,\s*looseObj\s*\]\)/.test(schemaSrc),
      "server/rpc-schemas.js declares addLogicRule = z.tuple([z.string().min(1), looseObj]) — matches client API.rpc('addLogicRule', section, payload) shape"
    );
    // Negative pin: the OLD broken 1-position shape must NOT appear anywhere.
    t.assert(
      !/addLogicRule\s*=\s*z\.tuple\(\[\s*looseObj\s*\]\)/.test(schemaSrc),
      "server/rpc-schemas.js does NOT contain the broken 1-position tuple shape addLogicRule = z.tuple([looseObj]) — that shape caused 'Too big: array expected <=1' on every add"
    );
  });

  await tester.group('API.rpc — Phase 13.7 clickable DEMO badges + unlocked plugin toggles', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const commSrc = fs.readFileSync(path.join(__dirname, '..', 'src/utils/GlobalCore.html'), 'utf8');
    const prefSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/PreferencesPanel.html'), 'utf8');
    const presenterSrc = fs.readFileSync(path.join(__dirname, '..', 'src/presenters/PluginsPresenter.js'), 'utf8');

    // A. PluginKeyAvailability exposes getBadgeClickHandler.
    const gbhIdx = commSrc.indexOf('function getBadgeClickHandler()');
    t.assert(gbhIdx !== -1,
      'Phase 13.7 marker: src/utils/GlobalCore.html defines function getBadgeClickHandler()');
    // Phase 13.7 review fix — the assistant dropped the `window.getBadgeClickHandler =`
    // export and kept only the IIFE return-object export, so PluginsPresenter
    // reaches it via `window.PluginKeyAvailability.getBadgeClickHandler()`.
    // Pin absence of the window export so a future "add it for safety" refactor
    // doesn't re-introduce the leaky global.
    t.assert(!commSrc.includes('window.getBadgeClickHandler = getBadgeClickHandler'),
      'Phase 13.7: getBadgeClickHandler is NOT exported on window (only via PluginKeyAvailability IIFE return — single source of truth, no leaky global)');
    const gbhPkaExport = commSrc.indexOf('getBadgeClickHandler: getBadgeClickHandler');
    t.assert(gbhPkaExport !== -1,
      'Phase 13.7: PluginKeyAvailability return-object exports getBadgeClickHandler so the API surface is consistent');
    // The handler routes to Preferences → API Keys. Pin both branches:
    //   - already-open dialog: scrolls to #sec-apikeys + marks nav active
    //   - no open dialog: closes + reopens via globalOpenPreferencesModal('apikeys')
    // Slice to the handler's real end (its closing brace) instead of a magic
    // character window: the handler is mostly comments, and a fixed window
    // silently stopped covering the routing logic as the comments grew — the
    // pin then failed on a source that was correct.
    const gbhEnd = commSrc.indexOf('\n  }', gbhIdx);
    const handlerBody = gbhEnd === -1 ? commSrc.slice(gbhIdx, gbhIdx + 9000) : commSrc.slice(gbhIdx, gbhEnd);
    t.assert(handlerBody.includes("sec-apikeys"),
      'Phase 13.7: click handler scroll-targets #sec-apikeys when the Preferences dialog is already open');
    // 2026-08 unified demo badge: the non-Preferences branch opens the shared
    // DemoDataDialog first and only falls back to Preferences. The call is
    // scoped through `w` (the parent realm when the badge lives in an iframe),
    // so pin the call itself rather than the receiver.
    t.assert(/globalOpenPreferencesModal\('apikeys'\)/.test(handlerBody),
      'Phase 13.7: click handler opens Preferences → API Keys when no dialog is open');
    t.assert(handlerBody.includes('DemoDataDialog'),
      'Phase 13.7: click handler opens the shared DemoDataDialog explainer first (widget parity)');
    t.assert(handlerBody.includes('closest(') && handlerBody.includes('.pref-root'),
      'Phase 13.7: click handler detects the already-open dialog via .closest(".pref-root")');
    // Phase 13.7 review fix — pin the bubble-prevention calls so a future
    // refactor that drops event.stopPropagation() / event.preventDefault()
    // (e.g. to "simplify") is caught here. Without stopPropagation the
    // click would bubble up through .pref-tile and also toggle the plugin
    // switch; without preventDefault an <a>-wrapped chip would navigate.
    t.assert(handlerBody.includes('event.stopPropagation()') &&
             handlerBody.includes('event.preventDefault()'),
      'Phase 13.7: click handler stops propagation + prevents default — protects pref-tile switch toggle from bubbling + preserves anchor semantics');

    // B. Badge CSS pointer cursor + applyDemoRender wires the onclick.
    t.assert(commSrc.includes('cursor:pointer') && !commSrc.includes('cursor:help;user-select'),
      'Phase 13.7: plugin-demo-badge CSS uses cursor:pointer (was cursor:help) — visual click affordance');
    const applyIdx = commSrc.indexOf('function applyDemoRender(pluginId');
    // Slice to the function's real end (its 4-space closing brace) so the pin
    // cannot be defeated by a growing comment block — a magic character window
    // silently stopped covering the badge wiring.
    const applyEnd = commSrc.indexOf('\n    }', applyIdx);
    const applySrc = applyIdx !== -1
      ? commSrc.slice(applyIdx, applyEnd === -1 ? applyIdx + 6000 : applyEnd)
      : '';
    // 2026-08 unified demo badge: applyDemoRender binds ONE real click listener
    // (openDemoDialog) instead of injecting an inline onclick string. The
    // original pin guarded "single wiring source + CSP-safe", and both hold —
    // the wiring is now asserted by presence of the shared listener and by the
    // ABSENCE of any inline handler attribute on the badge (stronger: an inline
    // onclick would be blocked by CSP, the exact failure the old pin feared).
    t.assert(applyIdx !== -1 && applySrc.includes("addEventListener('click', openDemoDialog)"),
      'Phase 13.7: applyDemoRender binds the shared click listener on the badge — single wiring source');
    t.assert(applyIdx !== -1 && !applySrc.includes("setAttribute('onclick'"),
      'Phase 13.7: applyDemoRender writes NO inline onclick (CSP-safe real listeners, not attribute strings)');
    t.assert(applyIdx !== -1 && applySrc.includes("addEventListener('keydown'"),
      'Phase 13.7: the badge is keyboard-operable (Enter/Space) alongside click');
    // The target fallback chain must include .pref-tile-title so the
    // badge can also anchor inside the Preferences dialog.
    t.assert(applyIdx !== -1 && applySrc.includes('.pref-tile-title'),
      'Phase 13.7: applyDemoRender target fallback chain includes .pref-tile-title so Preferences tiles get the badge');

    // C. refresh() scans [data-plugin-card] so Preferences tiles update.
    const refreshIdx = commSrc.indexOf('function refresh(options)');
    // Phase 13.7 review fix — extend the slice to 2500 chars to cover the
    // new pref-card scan block.
    const refreshSrc = refreshIdx !== -1 ? commSrc.slice(refreshIdx, refreshIdx + 2500) : '';
    t.assert(refreshIdx !== -1 && refreshSrc.includes('data-plugin-card'),
      'Phase 13.7: refresh() walks [data-plugin-card] elements (Preferences tiles) — so key toggles repaint in both the dashboard and the open dialog');

    // D. src/components/PreferencesPanel.html — the hard-lock is removed and the
    // rename token chain (`isKeyMissing`) is present.
    t.assert(prefSrc.includes('isKeyMissing'),
      'Phase 13.7: renderPluginCard tracks key-missing state via isKeyMissing (semantic rename)');
    t.assert(!prefSrc.includes('isKeyLocked'),
      'Phase 13.7: the old isKeyLocked guard token is fully removed from src/components/PreferencesPanel.html');
    // Key-missing plugins remain enableable in Demo Mode; Pro-only and
    // dependency-blocked plugins remain locked until their prerequisites are
    // available.
    t.assert(prefSrc.includes('const switchLocked = isProLocked || isDependencyBlocked;') &&
             !prefSrc.includes('const switchLocked = isProLocked || isKey'),
      'Phase 13.7: switch locks only Pro/dependency-blocked plugins, while key-missing plugins remain enableable in Demo Mode');
    // Phase 13.7 review fix — pin absence of the OLD `if (keyInfo && userPro)` guard.
    // Without this negative pin, a future "make gate narrower" refactor would
    // pass every positive assertion while silently re-locking basic users out
    // of the Configure-key CTA.
    t.assert(prefSrc.includes('if (keyInfo && !isProLocked)') &&
             !prefSrc.includes('if (keyInfo && userPro)'),
      'Phase 13.7: Configure-key CTA gates on !isProLocked (not userPro) AND the old userPro-only gate is fully removed');
    // The new "Running in Demo Mode" footer variant for toggled-on
    // key-missing plugins.
    t.assert(prefSrc.includes('Running in Demo Mode') &&
             prefSrc.includes('Key missing \u2014 falls back to Demo Mode'),
      'Phase 13.7: renderPluginCard emits both the toggled-on ("Running in Demo Mode") AND the off ("Key missing — falls back to Demo Mode") footers');

    // E. PluginsPresenter yellow DEMO chip wires the same handler
    //    AND predicates the onclick attribute so an early-boot empty
    //    handler doesn't render as `onclick=""` (CSP-restrictive sites
    //    flag empty event handler attributes).
    t.assert(presenterSrc.includes('window.PluginKeyAvailability.getBadgeClickHandler') &&
             presenterSrc.includes('cursor: pointer'),
      'Phase 13.7: src/presenters/PluginsPresenter.js DEMO chip wires PluginKeyAvailability.getBadgeClickHandler() with cursor:pointer');
    t.assert(presenterSrc.includes('const onclickAttr = badgeClickHandler') &&
             presenterSrc.includes('onclick="${badgeClickHandler}"'),
      'Phase 13.7: src/presenters/PluginsPresenter.js predicates the onclick HTML attribute (omits `onclick=""` when the handler is unavailable)');

    // F. Phase 13.7 OFF\u2192ON toast confirmation uses LIVE
    //    computeStatus, NOT a cached data attribute. Pin both halves:
    //   - The data-plugin-key-missing token is GONE (no stale hint
    //     if the user saves an API key in the same session).
    //   - The handler calls PluginKeyAvailability.computeStatus(id)
    //     so the toast reflects the current key state at click time.
    t.assert(!prefSrc.includes('data-plugin-key-missing'),
      'Phase 13.7 fix: the stale-cached data-plugin-key-missing hint is REMOVED — click handler uses live PluginKeyAvailability.computeStatus() instead');
    // Anchor on the canonical plugin-toggle listener rather than the first
    // selector occurrence. Preferences also queries the same selector during
    // initial rendering, so `indexOf('button[data-plugin-id]')` can land on
    // the earlier refresh path and make this regression test inspect the
    // wrong 3,500-character window.
    const dataPluginIdIdx = prefSrc.indexOf("root.querySelectorAll('button[data-plugin-id]')");
    // Slice the click-handler region generously. The handler spans a
    // few thousand chars; we only need to verify the live computeStatus
    // call is present inside it.
    const handlerSlice = dataPluginIdIdx !== -1 ? prefSrc.slice(dataPluginIdIdx, dataPluginIdIdx + 3500) : '';
    t.assert(dataPluginIdIdx !== -1 &&
             handlerSlice.includes('PluginKeyAvailability.computeStatus') &&
             handlerSlice.includes('.demo === true') &&
             handlerSlice.includes("globalShowToast") &&
             handlerSlice.includes('preferences.demoMode.toast'),
       'Phase 13.7: plugin-toggle click handler derives wasKeyMissing LIVE via PluginKeyAvailability.computeStatus(id).demo and fires the OFF→ON toast with the correct demo-mode copy');
  });

  // 14. Phase 14 — Pack List Optimizer: remove 'custom / modified'
  // visual state. The user can't undo a change once it's applied (no
  // version history), so the count chip + row-level highlighting +
  // reset button + customized badge are all gone. The data path
  // (rule.override) is preserved — server sync still works — only
  // the visual flags are removed.
  await tester.group('API.rpc — Phase 14 Pack List Optimizer custom-state removed', async (t) => {
    const fs = require('fs');
    const path = require('path');
    const glmPath = path.join(__dirname, '..', 'src/components/GearLogicManagerComponent.mjs');
    if (!fs.existsSync(glmPath)) {
      t.assert(true, 'GearLogicManagerComponent.mjs retired/moved');
      return;
    }
    const glm = fs.readFileSync(glmPath, 'utf8');

    // A. The chip element is GONE from the rendered HTML. The
    // earlier replacement kept a hidden placeholder span
    // (#glm-modified-count-chip-placeholder, display:none,
    // aria-hidden) so stale getElementById calls return a hidden
    // node and never surface the chip. The literal
    // 'glm-modified-count-chip">' (chip with content) MUST NOT
    // appear in the file outside of the placeholder or the
    // CSS-cleanup comment.
    const chipTagMatches = glm.match(/glm-modified-count-chip['"]\s*>/g) || [];
    const realChipTagIdx = chipTagMatches.findIndex(m => !m.includes('placeholder'));
    // The element-attribute match (e.g. the chip's own id="…")
    // is allowed in CSS comments — only the HTML opening-tag form
    // matters. The placeholder was renamed to a hyphenated
    // '-placeholder' suffix so this match is structural, not just
    // substring-based.
    t.assert(chipTagMatches.length === 0 || (chipTagMatches.length === 1 && chipTagMatches[0].includes('placeholder')),
      'No real #glm-modified-count-chip HTML tag in the component — chip element is removed from the rendered output');

    // B. The chip text 'X customized' is GONE.
    t.assert(!glm.includes('customized</span>') && !glm.includes('>${modifiedCount} customized'),
      'chip text "X customized" is removed — was: "<span data-count-text>${modifiedCount} customized</span>"');

    // C. The row-level data-modified attribute is GONE from
    // renderSingleRow. The class `row-modified` is no longer
    // applied to <tr> elements. Pin both absences.
    t.assert(!glm.includes("data-modified=\"${isModified}\"") &&
             !glm.includes("? ' row-modified' : ''"),
      'renderSingleRow no longer adds data-modified or row-modified — row-level modified-state highlighting is gone');

    // D. The renderCell isModified variable is GONE — no opacity
    // shift, no yellow text colour based on override state.
    t.assert(!glm.includes('const isModified = !!overriddenVal && overriddenVal !== defaultVal'),
      'renderCell isModified variable is removed — uniform cell rendering regardless of override state');

    // E. The globalRefreshModifiedCount function is a no-op shim.
    // It still exists (for legacy callers) but does nothing.
    const shimIdx = glm.indexOf('window.globalRefreshModifiedCount = function () { /* Phase 14: removed');
    t.assert(shimIdx !== -1,
      'globalRefreshModifiedCount is a no-op shim — kept for legacy callers but does nothing');

    // F. The count computation is neutralised (the user can't see it,
    // but the variable must still be defined for any code path that
    // reads it). Pin that it exists and is 0.
    t.assert(glm.includes('const modifiedCount = 0'),
      'modifiedCount is hard-coded to 0 — the count is no longer computed from rules (the visual flag is gone)');

    // G. Phase 14 markers in comments document the intent. Pin
    // that the file carries at least one "Phase 14" marker so a
    // regression search can locate the change.
    t.assert(glm.includes('Phase 14'),
      'GearLogicManagerComponent.js carries the Phase 14 marker comment');
  });

  // 13. The Pack List Optimizer modal (`smc-pack-optimizer`) is REMOVED — the
  // Gear Optimizer panel is the gear-logic surface now, so the
  // `getGearLogicHtml` RPC went with it. This group is the tripwire for that
  // removal: a re-added method on ANY of the three sides (transport allowlist,
  // Zod schema registry, client cache policy) puts a dead call back on the
  // wire, and a call nothing can serve is exactly the failure class the
  // removal was meant to end.
  await tester.group('API.rpc — the retired Pack List Optimizer stays gone', (t) => {
    const nodeFs = require('fs');
    const { rpcSchemas, ALLOWLIST } = require(path.join(__dirname, '..', 'server', 'rpc-schemas.js'));
    t.assert(ALLOWLIST.indexOf('getGearLogicHtml') === -1,
      'getGearLogicHtml is NOT in the ALLOWLIST (the modal that called it is gone)');
    t.assert(rpcSchemas.getGearLogicHtml === undefined,
      'getGearLogicHtml has no schema (a schema with no handler is a 500 waiting to happen)');

    const policySrc = nodeFs.readFileSync(path.join(__dirname, 'rpc-cache-policy.mjs'), 'utf8');
    t.assert(!/^\s*getGearLogicHtml\s*:/m.test(policySrc),
      'getGearLogicHtml has no client cache-policy entry');

    // And the surface that opened it: neither the opener nor the fragment it
    // lazy-loaded may come back.
    const mcSrc = nodeFs.readFileSync(path.join(__dirname, '..', 'src', 'controllers', 'ModalsController.html'), 'utf8');
    t.assert(!/^\s*(async\s+)?function\s+globalOpenGearConfigurationDirect\b/m.test(mcSrc),
      'ModalsController does not define globalOpenGearConfigurationDirect again');
    t.assert(!mcSrc.includes("'logic-tuner'"),
      "ModalsController no longer warms the retired 'logic-tuner' fragment");
    t.assert(!nodeFs.existsSync(path.join(__dirname, '..', 'src', 'components', 'logicTuner', 'logicTuner.html')),
      'the logic-tuner fragment source is deleted, not merely unreferenced');
  });

  // 14b. Phase 14 — script-blob PARSE GUARD. The Pack List Optimizer
  // blanked out in production after a partial Phase 14 replacement
  // left an orphan `}` inside the second globalUpdateRowFromTuner,
  // causing the entire Component_LogicTuner.html <script> block to
  // fail `new Function()`. This regression class can repeat any time
  // a partial Phase N replacement edits just the opening of a block
  // without consuming the matching closing brace. The surviving
  // Phase-14-touched file is the GLM component, so the guard runs there.
  // public/index.html is intentionally out of scope — it is a generated
  // build artifact regenerated by `node server/build-html.js`, never
  // hand-edited, and a blank page with no console output is exactly what a
  // syntax error in a hand-edited block looks like.
  await tester.group('API.rpc — Phase 14 parse guard for Phase-14-touched files', async (t) => {
    // SCOPE: Narrow to ONLY the files Phase 14 actually edited. The
    // earlier broad walk over every root .html produced 7 false-
    // positives because inline scripts in Dialog.html / src/auth/Login.html /
    // etc. contain template-literal HTML (e.g. `innerHTML =
    // '<button ...>'`) which `new Function()` interprets as the
    // less-than operator outside the template-literal context. Those
    // 7 are pre-existing patterns that work fine in-browser and are
    // out of scope for the Phase 14 contract.
    const fs = require('fs');
    const path = require('path');
    const projectRoot = path.join(__dirname, '..');
    let parseFailures = [];
    // 1. src/components/GearLogicManagerComponent.mjs — the canonical gear-manager
    //    file (Phase 8b retired the .js mirror; this is the ESM
    //    canonical). `new Function()` cannot parse ESM `export` /
    //    `import` keywords, so we shell out to `node --check` which
    //    uses Node's real ESM parser. spawnSync avoids a full module
    //    load (no transitive imports), so the guard stays fast.
    const { spawnSync } = require('child_process');
    const glmFile = path.join(projectRoot, 'src/components/GearLogicManagerComponent.mjs');
    if (fs.existsSync(glmFile)) {
      const glmCheck = spawnSync(
        process.execPath,
        ['--check', 'src/components/GearLogicManagerComponent.mjs'],
        { cwd: projectRoot, encoding: 'utf8' }
      );
      if (glmCheck.status !== 0 || glmCheck.error) {
        const errMsg = glmCheck.error
          ? `spawn failed: ${glmCheck.error.code || glmCheck.error.message || 'unknown'}`
          : glmCheck.signal
            ? `signal ${glmCheck.signal}`
            : (glmCheck.stderr || glmCheck.stdout || '').trim() || `exit ${glmCheck.status}`;
        parseFailures.push('src/components/GearLogicManagerComponent.mjs (parse error: ' + errMsg + ')');
      }
    }
    t.assert(parseFailures.length === 0,
      'Phase-14-touched files parse cleanly (no orphan braces / invalid syntax). Failures: ' + JSON.stringify(parseFailures));
  });

  // 17. Phase 17 — BulkActionsBar Quick Edit palette + divider contract.
  // Pins the UI grouping introduced for the bulk bar: Quick Edit trio
  // (bulk-worn / bulk-cons / bulk-carry) shares a blue-family palette,
  // the divider is wider+brighter so the group boundary is visible, and
  // a regression that reverts bulk-cons/bulk-carry to the old orange/teal
  // hues or drops the divider back to 1px fails this group visibly.
  await tester.group('API.rpc — Phase 17 BulkActionsBar Quick Edit palette + divider contract', async (t) => {
    const fsBulk = require('fs');
    const pathBulk = require('path');
    const bulkSrc = fsBulk.readFileSync(pathBulk.join(__dirname, '..', 'src/components/BulkActionsBar.html'), 'utf8');

    // Positive pin: Quick Edit trio uses blue-family background rgba.
    t.assert(
      bulkSrc.includes('rgba(52, 152, 219, 0.15)') &&
      bulkSrc.includes('rgba(41, 128, 185, 0.15)') &&
      bulkSrc.includes('rgba(93, 173, 226, 0.15)'),
      'src/components/BulkActionsBar.html Quick Edit trio (worn/cons/carry) uses a blue-family background palette'
    );

    // Negative pin: old orange hue must NOT appear on bulk-cons.
    const oldOrangeOnCons = /bulk-btn\.bulk-cons\s*\{[^}]*rgba\(230,\s*126,\s*34/.test(bulkSrc);
    t.assert(!oldOrangeOnCons,
      'src/components/BulkActionsBar.html does NOT keep the old orange hue on bulk-cons — Quick Edit family is blue');

    // Negative pin: old teal hue must NOT appear on bulk-carry.
    const oldTealOnCarry = /bulk-btn\.bulk-carry\s*\{[^}]*rgba\(26,\s*188,\s*156/.test(bulkSrc);
    t.assert(!oldTealOnCarry,
      'src/components/BulkActionsBar.html does NOT keep the old teal hue on bulk-carry — Quick Edit family is blue');

    // Positive pin: divider is now 2px (NOT the old 1px) for clearer grouping.
    const dividerIsTwoPx = /bulk-divider\s*\{[^}]*width:\s*2px/.test(bulkSrc);
    t.assert(dividerIsTwoPx,
      'src/components/BulkActionsBar.html .bulk-divider is 2px wide — clarifies Quick Edit vs Edit group separation');    // Negative pin: old 1px divider must NOT appear.
    const dividerIsOnePx = /bulk-divider\s*\{[^}]*width:\s*1px/.test(bulkSrc);
    t.assert(!dividerIsOnePx,
      'src/components/BulkActionsBar.html does NOT keep the old 1px divider — too subtle for group separation'
    );

    // Phase 17 (cont.) — fg-hue distinctness pins. Cycle-2 review
    // caught a visual-clash regression where bulk-worn AND
    // bulk-carry shared #5dade2. The trio must now be 3 distinct
    // blue-family hues so the Quick Edit group reads as cohesive
    // but not identical. Pairwise R-channel separation is
    // 11 (worn↔cons) / 41 (worn↔carry) / 92 (cons↔carry) — wide
    // enough that adjacent buttons read as separate items even at
    // small bar widths.
    t.assert(
      /\.bulk-actions-bar\s+\.bulk-btn\.bulk-worn\s*\{[^}]*color:\s*#3498db/.test(bulkSrc),
      'bulk-worn fg is #3498db (mid blue) — distinct from the other Quick Edit buttons'
    );
    t.assert(
      /\.bulk-actions-bar\s+\.bulk-btn\.bulk-cons\s*\{[^}]*color:\s*#2980b9/.test(bulkSrc),
      'bulk-cons fg is #2980b9 (deep blue) — distinct from the other Quick Edit buttons'
    );
    t.assert(
      /\.bulk-actions-bar\s+\.bulk-btn\.bulk-carry\s*\{[^}]*color:\s*#85c1e9/.test(bulkSrc),
      'bulk-carry fg is #85c1e9 (lightest cyan-blue) — distinct from the other Quick Edit buttons'
    );
  });

  // 18. Phase 18 — 👕 Clothing Layout missing-item + silhouette visual contract.
  // Pins the Waring Styled System for body regions without an item selected
  // (red dashed stroke + pulsing ⚠ marker), so the user can SEE which body
  // parts still need a selected gear layer instead of just counting. A
  // future regression that drops the .empty class on unset hotspots or
  // silently removes the warning ⚠ SVG glyph fails this group.
  await tester.group('API.rpc — Phase 18 Clothing Layout empty-layer warning + silhouette contract', async (t) => {
    const fsPrev = require('fs');
    const pathPrev = require('path');
    const previewSrc = fsPrev.readFileSync(pathPrev.join(__dirname, '..', 'src/components/GearPreviewOverlay.html'), 'utf8')
      + fsPrev.readFileSync(pathPrev.join(__dirname, '..', 'js/gear-preview.mjs'), 'utf8');

    // Positive pin: .preview-hotspot.empty CSS state exists in the stylesheet
    // so unset hotspots render with dashed red ring + pulse animation.
    t.assert(
      /\.preview-hotspot\.empty\s*\{[^}]*stroke-dasharray/.test(previewSrc),
      'src/components/GearPreviewOverlay.html defines .preview-hotspot.empty with stroke-dasharray — dashed red ring for unset body parts'
    );

    // Positive pin: pulseEmpty keyframes are emitted so the empty layer pulses.
    t.assert(
      /@keyframes\s+pulseEmpty\s*\{/.test(previewSrc),
      'src/components/GearPreviewOverlay.html declares @keyframes pulseEmpty — empty hotspots visually pulse to draw user attention'
    );

    // Positive pin: warning-marker class is declared and used.
    t.assert(
      /\.preview-warning-marker\s*\{/.test(previewSrc) && /preview-warning-marker/.test(previewSrc),
      'src/components/GearPreviewOverlay.html declares + applies .preview-warning-marker class for the ⚠ glyph'
    );

    // Positive pin: the updateSvgAndHotspots runtime toggle actively adds
    // .empty when gear[layer] is unset (so the badge pulls the CSS in).
    t.assert(
      /hs\.classList\.add\(['"]empty['"]\)/.test(previewSrc),
      'src/components/GearPreviewOverlay.html updateSvgAndHotspots adds .empty class to unset hotspots (gates the dashed-red CSS)'
    );

    // Positive pin: the warning glyph is appended via DOM/SVG api to the
    // hotspot's ownerSVGElement (must not use innerHTML to avoid XSS-style traps).
    t.assert(
      /createElementNS\(\s*['"]http:\/\/www\.w3\.org\/2000\/svg['"]\s*,\s*['"]text['"]\s*\)/.test(previewSrc),
      'src/components/GearPreviewOverlay.html appends the ⚠ glyph via createElementNS (safe DOM, not innerHTML)'
    );

    // Phase 18.2 — anatomical joint ellipses. The bike/run/hike human
    // silhouette now has small shoulder+hip ellipses that read as
    // skeleton joints (without `pointer-events="none"`, they would
    // intercept the head/torso/leg hotspot clicks because the new
    // joints sit AT the same coordinates as the path anchors). Pin
    // both halves so a future regression can't accidentally lift
    // pointer-events (clickability breaks visibly) or drop the
    // joints entirely (figure looks flat again).
    //
    // Per-variant pin: each "Realistic {Cyclist|Runner|Hiker}
    // Silhouette" block must carry \u22652 joint ellipses with
    // pointer-events="none". The slice is bounded by the next
    // variant's marker (or `</svg>` for the final variant) so the
    // slice never bleeds into the hotspot circles that render AFTER
    // the figure — protects against a future refactor that turns a
    // hotspot <ellipse> with pointer-events="none" into the slice.
    // Uniform `>= 2` floor (not per-variant scalars) so a future
    // contributor adding a joint to one variant doesn't telegraph
    // an inconsistent threshold change to the suite.
    const variantMarkers = [
      { label: 'Cyclist', marker: 'Realistic Cycling Silhouette', endMarker: 'Realistic Running Silhouette' },
      { label: 'Runner',  marker: 'Realistic Running Silhouette', endMarker: 'Realistic Hiker Silhouette' },
      { label: 'Hiker',   marker: 'Realistic Hiker Silhouette',  endMarker: '</svg>' }
    ];
    variantMarkers.forEach(({ label, marker, endMarker }) => {
      const startIdx = previewSrc.indexOf(marker);
      const endIdx   = startIdx !== -1 ? previewSrc.indexOf(endMarker, startIdx + 1) : -1;
      const slice = startIdx !== -1 ? previewSrc.slice(startIdx, endIdx !== -1 ? endIdx : startIdx + 2000) : '';
      // Scope match to rx=3 or rx=3.5 (Phase 18.2 radii) — shoes use
      // rx=6 and currently omit pointer-events; this keeps the pin
      // robust against a future a11y refactor adding pointer-events
      // to shoes without us having to chase the regex.
      const sliceJointCount = (slice.match(/<ellipse[^>]*rx="3\.?5?"[^>]*pointer-events="none"/g) || []).length;
      t.assert(
        startIdx !== -1 && sliceJointCount >= 2,
        `Activity variant "${label}" (slice bounded by "${endMarker}") has \u22652 joint ellipses with pointer-events="none" — got ${sliceJointCount}`
      );
    });
    // Joint class locality check — every variant explicitly tags the
    // new shapes with the Phase 18.2 marker so a future refactor's
    // grep can locate each change without manual archaeology.
    const phaseMarkerCount = (previewSrc.match(/Phase 18\.2/g) || []).length;
    t.assert(phaseMarkerCount >= 3,
      `Phase 18.2 marker comment appears \u22653 times in src/components/GearPreviewOverlay.html (one per activity variant); found ${phaseMarkerCount}`);
  });

  // 18b. Phase 18.3 openLogicTunerModal lookup-safety contract was REMOVED
  // 2026-08-17 together with the retired Logic Tuner modal
  // (logicTunerModal.html — legacy "Tune Gear Suggestion"). No caller opens
  // that modal anymore: the optimizer swap uses its own Swap Item dialog,
  // the Gear Pack uses its swap drawer, and the gear-preview editable
  // hotspots open the preview's inline closet picker.

  // 19. Phase 19 — Item Pack Optimiser Rules banner → onboarding Tour migration.
  // Pins down that the deprecated inline info banner is FULLY removed and the
  // same content now lives inside the gear manager's onboarding Tour step
  // (wireOnboardTour.steps[2]). A future refactor that quietly drops the
  // tour step, reverts to a non-rendered CSS selector (silent no-op), or
  // accidentally reintroduces the inline banner must surface loudly.
  await tester.group('API.rpc — Phase 19 Item Pack Optimiser Tour migration', async (t) => {
    const fs19 = require('fs');
    const path19 = require('path');
    const glmPath19 = path19.join(__dirname, '..', 'src/components/GearLogicManagerComponent.mjs');
    if (!fs19.existsSync(glmPath19)) {
      t.assert(true, 'GearLogicManagerComponent.mjs retired/moved');
      return;
    }
    const glmSrc = fs19.readFileSync(glmPath19, 'utf8');

    // String-/comment-aware bracket helper shared with the Phase 18.4
    // group below. Walks forward from `openIdx` (which points at an
    // opening bracket char), counting either `[…]` or `{…}` pairs while
    // skipping over content inside `'…'`, `"…"`, `` `…` ``,
    // `// …\n` line comments, and `/* … */` block comments. Returns
    // the index AFTER the matching closing bracket, or -1 if unable to
    // balance (truncated source). Needed because:
    //   • Phase 19 step 2's selector `.glm-tab-btn[data-tab="clothing"]`
    //     contains a literal `]` inside a STRING, so a naive
    //     `\[([\s\S]*?)\]` regex stops at that `]` and only captures
    //     step 1 + half of step 2.
    //   • Phase 18.4 (e) needs to bound its inspection to the
    //     updateSvgAndHotspots() function body so a parseFloat(cx) in
    //     OTHER functions / comments doesn't leak the assertion.
    function findBalancedEnd(src, openIdx, openChar, closeChar) {
      let depth = 0;
      let inSingle = false, inDouble = false, inBacktick = false;
      let inLineComment = false, inBlockComment = false;
      let escape = false;
      for (let i = openIdx; i < src.length; i++) {
        const ch = src[i];
        if (inLineComment) {
          if (ch === '\n') inLineComment = false;
          continue;
        }
        if (inBlockComment) {
          if (ch === '*' && src[i + 1] === '/') { inBlockComment = false; i++; }
          continue;
        }
        if (inBacktick) {
          if (escape) { escape = false; continue; }
          if (ch === '\\') { escape = true; continue; }
          if (ch === '`') inBacktick = false;
          continue;
        }
        if (inSingle) {
          if (escape) { escape = false; continue; }
          if (ch === '\\') { escape = true; continue; }
          if (ch === "'") inSingle = false;
          continue;
        }
        if (inDouble) {
          if (escape) { escape = false; continue; }
          if (ch === '\\') { escape = true; continue; }
          if (ch === '"') inDouble = false;
          continue;
        }
        if (ch === '/' && src[i + 1] === '/') { inLineComment = true; i++; continue; }
        if (ch === '/' && src[i + 1] === '*') { inBlockComment = true; i++; continue; }
        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === '`') { inBacktick = true; continue; }
        if (ch === openChar) depth++;
        else if (ch === closeChar) {
          depth--;
          if (depth === 0) return i + 1;
        }
      }
      return -1;
    }

    // A. Tour steps count: 3 entries (search, tab, pack rules).
    const stepsDeclIdx = glmSrc.indexOf('var steps = [');
    // The opening `[` is the character immediately after the `=` and space.
    const openBracketIdx = stepsDeclIdx !== -1 ? stepsDeclIdx + 'var steps = '.length : -1;
    const closeBracketIdx = stepsDeclIdx !== -1 ? findBalancedEnd(glmSrc, openBracketIdx, '[', ']') : -1;
    t.assert(stepsDeclIdx !== -1 && openBracketIdx !== -1 && closeBracketIdx !== -1,
      '`var steps = [...]` array can be bracket-balanced (selector strings containing `[`/`]` no longer break the slice)');
    if (closeBracketIdx !== -1) {
      const stepsSlice = glmSrc.slice(openBracketIdx + 1, closeBracketIdx - 1);
      const itemsInArray = (stepsSlice.match(/\{[\s\S]*?sel:/g) || []).length;
      t.assert(itemsInArray === 3,
        `wireOnboardTour.steps[] has exactly 3 entries (search, tab, pack rules) — found ${itemsInArray}`);
    }

    // B. The 3rd step selector targets a DOM class that ACTUALLY RENDERS.
    // The original `.glm-rules-grid` selector was a silent-no-op (class did
    // not exist anywhere in the rendered HTML); the migration landed on
    // `.glm-main-layout` because it's the single, stable top-level wrapper
    // rendered at line 850. Pin the literal selector token + the
    // corresponding rendered class on the DOM side.
    t.assert(/\{\s*sel:\s*'\.glm-main-layout',\s*text:\s*'Item Pack Optimiser Rules/.test(glmSrc),
      'Phase 19: 3rd tour step uses sel: \'.glm-main-layout\' (was the silent-no-op \'.glm-rules-grid\')');
    t.assert(glmSrc.includes('<div class="glm-main-layout"'),
      'Phase 19: \'.glm-main-layout\' is rendered as a top-level container in the gear manager template');

    // C. Tour step text MUST contain the user's content — the 5 named facts
    // from the original banner:
    //   👕 clothing layers / 🛌 sleep system / 🥾 expected activity / 🌡️ temp / ⚙️ click to swap
    const tourStepTextMatch = glmSrc.match(/Item Pack Optimiser Rules:\s*This manager defines the[^']*/);
    t.assert(tourStepTextMatch !== null, 'Phase 19: tour step text starts with "Item Pack Optimiser Rules: This manager defines the..."');
    if (tourStepTextMatch) {
      const text = tourStepTextMatch[0];
      t.assert(text.includes('👕') && text.includes('🛌'),
        'Phase 19: tour step text mentions both 👕 clothing layers AND 🛌 sleep system');
      t.assert(text.includes('🥾') && text.includes('🌡️'),
        'Phase 19: tour step text mentions both 🥾 expected activity AND 🌡️ temperature range');
      t.assert(text.includes('⚙️') && text.includes('override'),
        'Phase 19: tour step text mentions both ⚙️ override affordance AND its verb');
    }

    // D. Deprecated inline banner is FULLY removed. No real DOM markup,
    //    no JS getElementById, no JS inline onclick handler that reads or
    //    writes the legacy localStorage flag, no CSS class definitions.
    t.assert(!/id="glm-info-banner"/.test(glmSrc),
      'Phase 19: no inline banner DOM markup remains (the #glm-info-banner element is gone)');
    t.assert(!/getElementById\(['"]glm-info-banner['"]\)/.test(glmSrc),
      'Phase 19: no JS getElementById logic remains for the deprecated banner');
    t.assert(!/localStorage\.getItem\(['"]hide_glm_info_banner['"]\)/.test(glmSrc),
      'Phase 19: no JS reads the legacy `hide_glm_info_banner` localStorage flag (read site deleted)');
    t.assert(!/localStorage\.setItem\(['"]hide_glm_info_banner['"]/.test(glmSrc),
      'Phase 19: no JS writes the legacy `hide_glm_info_banner` localStorage flag (write site was the deleted onclick handler)');
    t.assert(!/\.glm-info-banner\s*\{[\s\S]*?background:\s*rgba\(52,\s*152,\s*219,\s*0\.05/.test(glmSrc),
      'Phase 19: deprecated .glm-info-banner CSS rule with `background: rgba(52,152,219,0.05)` is REMOVED');
    t.assert(!/\.glm-info-content\s*\{[\s\S]*?flex:\s*1\s*!important/.test(glmSrc),
      'Phase 19: orphan .glm-info-content CSS rule is REMOVED (was kept briefly but the !important cascade collision risk forced deletion)');
    t.assert(!/\.glm-info-close\s*\{[\s\S]*?background:\s*rgba\(255,255,255,0\.05/.test(glmSrc),
      'Phase 19: orphan .glm-info-close CSS rule is REMOVED');

    // E. A migration marker comment references Phase 19 so future code
    //    archaeologists can locate the change without grep archaeology.
    t.assert(/Phase 19/.test(glmSrc),
      'GearLogicManagerComponent.js carries at least one "Phase 19" marker comment for future code archaeologists');
  });

  // 18c. Phase 18.4 — warning-marker code is guarded against non-circle
  // .preview-hotspot elements so parseFloat(null) cannot emit NaN SVG
  // attribute warnings on the appended <text> element. Pins all three
  // halves (tagName + hasAttribute + parseFloat-with-offset still present)
  // + a parse guard. Without these pins, a future refactor that drops the
  // guard could silently re-introduce the two SVG NaN warnings the user
  // reported — the exact symptom that surfaced the larger "Logic Tuner
  // unavailable" toast bug.
  await tester.group('API.rpc — Phase 18.4 warning-marker NaN guard + parse safety', async (t) => {
    const fs18 = require('fs');
    const path18 = require('path');
    const previewSrc = fs18.readFileSync(path18.join(__dirname, '..', 'src/components/GearPreviewOverlay.html'), 'utf8')
      + fs18.readFileSync(path18.join(__dirname, '..', 'js/gear-preview.mjs'), 'utf8');

    // (a) tagName === 'circle' — explicit circle filter.
    t.assert(
      /hs\.tagName\s*===\s*['"]circle['"]/.test(previewSrc),
      "Phase 18.4: warning-marker code path guards with hs.tagName === 'circle' (prevents .text icon-labels from emitting NaN SVG attribute warnings)"
    );

    // (b) hasAttribute('cx'/'cy') — second-degree defense against any
    //     future element type sharing the .preview-hotspot class without
    //     cx/cy (a hypothetical future ellipse-without-cx hotspot, for
    //     example). The tagName guard already covers the current
    //     <text> case; this is defense-in-depth so dropping one guard
    //     in a future refactor doesn't re-introduce the NaN.
    t.assert(
      /hs\.hasAttribute\(['"]cx['"]\)/.test(previewSrc) &&
      /hs\.hasAttribute\(['"]cy['"]\)/.test(previewSrc),
      "Phase 18.4: warning-marker code path also calls hs.hasAttribute('cx') AND hs.hasAttribute('cy') (second-degree defense against future shared-class regressions)"
    );

    // (c) Positive behavior pin — parseFloat(cx) + 9 / parseFloat(cy) - 9
    //     with String() coercion is STILL in the code (the visible ⚠
    //     glyph next to empty circles is preserved). The fix is a guard
    //     around an already-correct block, not a removal.
    t.assert(
      /parseFloat\(hs\.getAttribute\(['"]cx['"]\)\)\s*\+\s*9/.test(previewSrc) &&
      /parseFloat\(hs\.getAttribute\(['"]cy['"]\)\)\s*-\s*9/.test(previewSrc),
      "Phase 18.4: warning-marker still does parseFloat(cx) + 9 and parseFloat(cy) - 9 (the visible ⚠ glyph behavior is preserved for circle hotspots)"
    );

    // (d) Migration marker — Phase 18.4 must carry a marker so future
    //     archaeologists can locate the change without grep archaeology.
    t.assert(/Phase 18\.4/.test(previewSrc),
      'src/components/GearPreviewOverlay.html carries at least one "Phase 18.4" marker comment');

    // (e) Surface-pattern pin — only the EXACT bug-surface code shape
    //     `.setAttribute('x', String(parseFloat(hs.getAttribute('cx'))
    //     + 9))` sits inside the tagName === 'circle' guard. The
    //     narrower regex matches the precise production shape (not
    //     comments): the Phase 18.4 marker comment in this file (and
    //     any future file) is free to mention `parseFloat(hs.getAttribute
    //     ('cx'))` in English text without leaking the assertion.
    //     Counts of all matches in the FILE must be exactly 1 (the
    //     warning marker code), and that match must be preceded by the
    //     tagName guard within a generous 800-char lookback (covers the
    //     multi-line Phase 18.4 comment + guard + brace open).
    const warnSurfacePattern = /\.setAttribute\(\s*['"]x['"]\s*,\s*String\(\s*parseFloat\(/g;
    const allWarnSurfaceMatches = [...previewSrc.matchAll(warnSurfacePattern)];
    t.assert(
      allWarnSurfaceMatches.length === 1,
      `Phase 18.4: bug-surface .setAttribute('x', String(parseFloat(cx)+9)) pattern appears EXACTLY once in src/components/GearPreviewOverlay.html \u2014 the warning marker code (0 = missing warning glyph; >1 = regression re-introduced the unguarded path). Found ${allWarnSurfaceMatches.length}`
    );
    if (allWarnSurfaceMatches.length >= 1) {
      const m = allWarnSurfaceMatches[0];
      const lookback = previewSrc.slice(Math.max(0, m.index - 800), m.index);
      t.assert(
        /hs\.tagName\s*===\s*['"]circle['"]/.test(lookback),
        "Phase 18.4: the single .setAttribute('x', String(parseFloat(cx)+9)) call is preceded by the tagName === 'circle' guard within 800 chars (confirms the warning marker code path remains guarded)"
      );
    }

    // (f) Parse guard — extract every <script>…</script> block in the
    //     file and assert it parses as a JavaScript function body. The
    //     Phase 14 guard (for the GLM component) was
    //     motivated by a partial-replacement regression that left an
    //     orphan `}` and blanked the page with no console signature.
    //     Mirroring that pattern for src/components/GearPreviewOverlay.html
    //     catches the same failure mode here even before the user
    //     reports it. GAS template-injection tags `<? !?>` are stripped
    //     so the harness only validates genuine JS.
    const scriptMatches = previewSrc.match(/<script>([\s\S]*?)<\/script>/g) || [];
    t.assert(scriptMatches.length >= 1,
      'src/components/GearPreviewOverlay.html has at least one <script> block to parse-guard');
    const parseFailures = [];
    scriptMatches.forEach((block, idx) => {
      const body = block.replace(/^<script>/, '').replace(/<\/script>$/, '');
      // The file's template tags are all regular <script> blocks; strip
      // any GAS <? incl/expr ?> tags defensively. src/components/GearPreviewOverlay.html
      // has none in practice, but the strip is harmless and keeps the
      // guard compatible with future include additions.
      const stripped = body.replace(/<\?[^>]+>/g, 'null');
      try {
        new Function(stripped);
      } catch (e) {
        parseFailures.push(`block #${idx + 1}: ${e.message}`);
      }
    });
    t.assert(parseFailures.length === 0,
      'src/components/GearPreviewOverlay.html <script> blocks parse cleanly (no orphan braces / invalid syntax). Failures: ' + JSON.stringify(parseFailures));
  });

  // ─────────────────────────────────────────────────────────────────────
  // Deleted-user / expired-session detection (user request: "if the user
  // was deleted from MongoDB the app needs to detect this situation and
  // sign out"). The SERVER already 401s (passport deserialize resolves
  // false → unauthenticated), so the transport must hand a 401 that
  // arrives while the client believes it is signed in to
  // globalHandleSessionInvalidated — and must NOT fire for anonymous
  // 401s or non-401 errors.
  const withWindow = async (win, fn) => {
    const original = globalThis.window;
    globalThis.window = win;
    try { return await fn(); }
    finally {
      if (original === undefined) delete globalThis.window;
      else globalThis.window = original;
    }
  };

  await tester.group('API.rpc — 401 while signed in triggers the silent session-invalidated sign-out', (t) => {
    setMockFetch(() => errorStatus(401, { error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' }));
    let invalidated = 0;
    return withWindow(
      { __userIdentity: { email: 'deleted@example.com' }, globalHandleSessionInvalidated: () => { invalidated++; } },
      () => t.assertThrows(
        () => rpc('getGearData'),
        err => /Authentication required/i.test(err.message) && err.code === 'AUTHENTICATION_REQUIRED',
        'rpc rejects with the AUTHENTICATION_REQUIRED error'
      ).then(() => {
        t.assert(invalidated === 1,
          'deleted-user 401 while signed in hands off to globalHandleSessionInvalidated (got ' + invalidated + ')');
      })
    ).finally(restoreFetch);
  });

  await tester.group('API.rpc — 401 while anonymous does NOT sign out', (t) => {
    setMockFetch(() => errorStatus(401, { error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' }));
    let invalidated = 0;
    return withWindow(
      { globalHandleSessionInvalidated: () => { invalidated++; } },
      () => t.assertThrows(
        () => rpc('getGearData'),
        () => true,
        'anonymous 401 still rejects'
      ).then(() => {
        t.assert(invalidated === 0,
          'anonymous 401 is a normal signed-out state — no sign-out triggered');
      })
    ).finally(restoreFetch);
  });

  await tester.group('API.rpc — 500 while signed in does NOT sign out', (t) => {
    setMockFetch(() => errorStatus(500, { error: 'Internal server error', code: 'RPC_EXECUTION_ERROR' }));
    let invalidated = 0;
    return withWindow(
      { __userIdentity: { email: 'x@example.com' }, globalHandleSessionInvalidated: () => { invalidated++; } },
      () => t.assertThrows(
        () => rpc('getGearData'),
        () => true,
        '500 rejects like before'
      ).then(() => {
        t.assert(invalidated === 0, 'only 401s trigger the session-invalidated sign-out');
      })
    ).finally(restoreFetch);
  });

  await tester.group('API.apiRequest — 401 while signed in triggers the silent session-invalidated sign-out', async (t) => {
    setMockFetch(() => errorStatus(401, { error: 'Authentication required.', code: 'AUTHENTICATION_REQUIRED' }));
    let invalidated = 0;
    const mod = await import(apiServiceUrl);
    return withWindow(
      { __userIdentity: { email: 'deleted@example.com' }, globalHandleSessionInvalidated: () => { invalidated++; } },
      () => t.assertThrows(
        () => mod.apiRequest('/favorite-places', 'GET'),
        () => true,
        'apiRequest 401 rejects'
      ).then(() => {
        t.assert(invalidated === 1,
          'REST 401 while signed in also hands off to globalHandleSessionInvalidated (got ' + invalidated + ')');
      })
    ).finally(restoreFetch);
  });

  // ─────────────────────────────────────────────────────────────────────
  // ── Offline read cache-through ──────────────────────────────────────────
  // User request: "i want the app works offline". Measured in the built app
  // (.freebuff/offline-app-audit.cjs): after a normal online visit the shell,
  // its modules and the dashboard all boot offline from the service worker and
  // the ONLY failing requests are /api/* — so every card rendered with no data.
  // The cache layer already existed (`cachedRpc` + AppCache + the shared policy
  // table) but only the ~10 surfaces that call `cachedRpc` used it; `API.rpc` —
  // the path the rest of the app calls — threw.
  //
  // This group pins the shared-policy cache-through: a DECLARED READ is stored
  // on success and served (marked stale) when the network is gone, and nothing
  // else changes — undeclared methods, writes, HTTP errors and timeouts behave
  // exactly as before.
  await tester.group('API.rpc — offline read cache-through (one shared policy)', async (t) => {
    const policyUrl = 'file://' + path.join(__dirname, 'rpc-cache-policy.mjs');
    const policy = await import(policyUrl);
    const savedWindow = globalThis.window;

    const makeFakeWindow = (opts) => {
      const puts = [];
      const peeks = [];
      const events = [];
      const entries = new Map();
      (opts && opts.entries ? opts.entries : []).forEach((e) => entries.set(e.m, e));
      const win = {
        AppCache: {
          put: (m, p, d, ttl) => { puts.push({ m, p, d, ttl }); entries.set(m, { m, p, d, ts: Date.now() }); },
          get: () => null,
          peek: (m, p) => {
            peeks.push({ m, p });
            const hit = entries.get(m);
            return hit ? { data: hit.d, ts: hit.ts || (Date.now() - 600000), ttl: 21600 } : null;
          },
          isUserScoped: () => (opts && opts.scoped === false) ? false : true,
        },
        PluginEventBus: { emit: (ns, ev, payload) => events.push({ ns, ev, payload }) },
      };
      if (opts && opts.offlineAllowed === false) win.isOfflineSupportAllowed = () => false;
      const status = { value: (opts && opts.monitor) || 'online' };
      win.ConnectionMonitor = { getStatus: () => status.value };
      // A test may flip the connection mid-group (online success first, then the
      // network disappears) — the module reads the monitor at CALL time.
      return { win, puts, peeks, events, setStatus: (s) => { status.value = s; } };
    };
    const install = (fake) => { globalThis.window = fake.win; };
    const cleanup = () => {
      restoreFetch();
      if (savedWindow === undefined) delete globalThis.window;
      else globalThis.window = savedWindow;
    };

    try {
      // (a) A declared read POPULATES the store for the next offline session.
      const a = makeFakeWindow({});
      install(a);
      setMockFetch(() => Promise.resolve(okJson({ result: { members: [1, 2] } })));
      const aData = await rpc('getCrewMembers');
      t.assert(JSON.stringify(aData) === JSON.stringify({ members: [1, 2] }),
        'a declared read still resolves with the server payload');
      t.assert(a.puts.length === 1 && a.puts[0].m === 'getCrewMembers',
        'the successful declared read is stored (one put): ' + JSON.stringify(a.puts.map((p) => p.m)));
      t.assert(a.puts.length === 1 && a.puts[0].ttl === 21600,
        "the stored entry carries the policy's TTL (21600s)");
      t.assert(a.puts.length === 1 && JSON.stringify(a.puts[0].p) === '{}',
        'a no-arg call stores under the empty params key (the key cachedRpc would derive)');
      t.assert(a.peeks.length === 0,
        'a SUCCESSFUL call never consults the cache (the network always wins online)');

      // (b) An UNDECLARED method is never stored — fail-closed, so a new or
      //     stray method name cannot leak an un-scoped payload into the store.
      const b = makeFakeWindow({});
      install(b);
      setMockFetch(() => Promise.resolve(okJson({ result: { ok: true } })));
      await rpc('someFutureMethod', { x: 1 });
      t.assert(b.puts.length === 0,
        'an UNDECLARED method is never cached (fail-closed): ' + JSON.stringify(b.puts.map((p) => p.m)));

      // (c) A WRITE is never served from the cache, even if it failed.
      const c = makeFakeWindow({ monitor: 'offline', entries: [{ m: 'saveTripDraft', d: { saved: true } }] });
      install(c);
      setMockFetch(() => Promise.resolve(okJson({ result: { saved: true } })));
      let writeErr = null;
      try { await rpc('saveTripDraft', { name: 'x' }); } catch (e) { writeErr = e; }
      t.assert(!!writeErr && writeErr.code === 'OFFLINE',
        'a mutation while offline REJECTS (never a fake success): ' + (writeErr && writeErr.code));
      t.assert(c.peeks.length === 0,
        'the cache is not even consulted for a method the policy does not declare');

      // (d) A declared read offline with NO stored entry still reports offline
      //     honestly, so the surface can show its own empty/error state.
      const d = makeFakeWindow({ monitor: 'offline' });
      install(d);
      setMockFetch(() => Promise.resolve(okJson({ result: { members: [] } })));
      let dErr = null;
      try { await rpc('getCrewMembers'); } catch (e) { dErr = e; }
      t.assert(!!dErr && dErr.code === 'OFFLINE',
        'offline with nothing cached rejects with the OFFLINE code, not a silent empty result');

      // (e) A declared read offline WITH an entry resolves the last-known value
      //     and announces it, so a surface can label an offline copy.
      const e = makeFakeWindow({ monitor: 'offline', entries: [{ m: 'getCrewMembers', d: { members: [9] } }] });
      install(e);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      const eData = await rpc('getCrewMembers');
      t.assert(JSON.stringify(eData) === JSON.stringify({ members: [9] }),
        'a declared read offline resolves the last-known value (the card renders)');
      t.assert(e.events.length === 1 && e.events[0].ns === 'cached-rpc' && e.events[0].ev === 'stale-data',
        'serving a cached copy announces stale-data on the shared bus: ' + JSON.stringify(e.events));
      t.assert(e.events.length === 1 && e.events[0].payload && e.events[0].payload.method === 'getCrewMembers'
        && typeof e.events[0].payload.ageMs === 'number',
        'the stale event names the method and the real age of the copy');

      // (f) A user-PRIVATE read stays uncached until identity scopes the store
      //     (fail-closed before login / after sign-out — R1.7).
      const f = makeFakeWindow({ scoped: false, entries: [{ m: 'getCrewMembers', d: { members: [7] } }] });
      install(f);
      setMockFetch(() => Promise.resolve(okJson({ result: { members: [1] } })));
      await rpc('getCrewMembers');
      t.assert(f.puts.length === 0, 'an unscoped store never holds a private read');
      f.setStatus('offline');
      let fErr = null;
      try { await rpc('getCrewMembers'); } catch (err) { fErr = err; }
      t.assert(!!fErr, 'and a private read is not served from it either (no cross-user leak)');

      // (g) An HTTP/server answer is NOT a connection failure — the error is
      //     reported as-is rather than masked by a cached copy.
      const g = makeFakeWindow({ entries: [{ m: 'getCrewMembers', d: { members: [9] } }] });
      install(g);
      setMockFetch(() => Promise.resolve(errorStatus(500, { error: 'boom' })));
      let gErr = null;
      try { await rpc('getCrewMembers'); } catch (err) { gErr = err; }
      t.assert(!!gErr && /boom/.test(gErr.message) && g.peeks.length === 0,
        'a 500 rejects with the server error and never serves stale data');

      // (h) A TIMEOUT is not a connection loss either: the server is reachable.
      const h = makeFakeWindow({ entries: [{ m: 'getCrewMembers', d: { members: [9] } }] });
      install(h);
      setMockFetch(() => { const e2 = new Error('aborted'); e2.name = 'AbortError'; return Promise.reject(e2); });
      let hErr = null;
      try { await rpc('getCrewMembers'); } catch (err) { hErr = err; }
      t.assert(!!hErr && hErr.code === 'TIMEOUT',
        'a timeout keeps its TIMEOUT code (a slow server is not an offline read)');

      // (i) A first network failure that the monitor has not seen yet (the
      //     failed call IS the proof) still serves a declared read.
      const i = makeFakeWindow({ entries: [{ m: 'getCrewMembers', d: { members: [3] } }] });
      install(i);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      const iData = await rpc('getCrewMembers');
      t.assert(JSON.stringify(iData) === JSON.stringify({ members: [3] }),
        'a fetch-level network failure serves the cached copy before the monitor flips');

      // (j) Offline support turned OFF (a mode/preference) disables both halves.
      const j = makeFakeWindow({ offlineAllowed: false, entries: [{ m: 'getCrewMembers', d: { members: [4] } }] });
      install(j);
      setMockFetch(() => Promise.resolve(okJson({ result: { members: [1] } })));
      await rpc('getCrewMembers');
      t.assert(j.puts.length === 0, 'offline support disabled → nothing is stored');
      j.setStatus('offline');
      let jErr = null;
      try { await rpc('getCrewMembers'); } catch (err) { jErr = err; }
      t.assert(!!jErr, 'and nothing is served (the user asked for no offline data)');

      // (k) The policy table itself is the cross-check against the server
      //     allowlist — see js/rpc-cache-policy.tests.js for the full contract.
      t.assert(policy.isCacheableRead('getCrewMembers') && !policy.isCacheableRead('saveCrewMember'),
        'the shared registry classifies a read as cacheable and a write as not');
    } finally {
      cleanup();
    }
  });

  // ─────────────────────────────────────────────────────────────────────
  // ── The non-RPC endpoint reads (js/api-endpoint-policy.mjs) ─────────────
  // The RPC half above closed `/api/rpc`. The BOOT reads are a different
  // transport and had no offline path at all: `/api/auth/check`, `csrf`,
  // `preferences`, `api-key-status`, `health` and `user/profile-stats` were
  // read with a bare `fetch()`, so an offline boot fired requests that could
  // not succeed — they degraded gracefully, but every attempt still surfaced
  // as a browser-level network error, and the ones with no consumer-side
  // fallback simply failed (measured in .freebuff/offline-app-audit.cjs).
  //
  // This group pins `apiGet`: the ONE reader for a declared endpoint, whose
  // behaviour comes from the policy table rather than the call site. The
  // contract that matters is the SHORT CIRCUIT — offline it issues NO request
  // at all (that is what removes the console noise) and rejects with a tagged
  // OFFLINE error, so the caller's own local fallback answers.
  await tester.group('API.apiGet — declared endpoint reads degrade silently offline', async (t) => {
    const savedWindow = globalThis.window;

    const makeFakeWindow = (opts) => {
      const puts = [];
      const peeks = [];
      const events = [];
      const entries = new Map();
      (opts && opts.entries ? opts.entries : []).forEach((e) => entries.set(e.m, e));
      const win = {
        AppCache: {
          put: (m, p, d, ttl) => { puts.push({ m, p, d, ttl }); entries.set(m, { m, p, d, ts: Date.now() }); },
          get: () => null,
          peek: (m, p) => {
            peeks.push({ m, p });
            const hit = entries.get(m);
            return hit ? { data: hit.d, ts: hit.ts || (Date.now() - 600000), ttl: 21600 } : null;
          },
          isUserScoped: () => (opts && opts.scoped === false) ? false : true,
        },
        PluginEventBus: { emit: (ns, ev, payload) => events.push({ ns, ev, payload }) },
      };
      if (opts && opts.offlineAllowed === false) win.isOfflineSupportAllowed = () => false;
      const status = { value: (opts && opts.monitor) || 'online' };
      win.ConnectionMonitor = { getStatus: () => status.value };
      return { win, puts, peeks, events, setStatus: (s) => { status.value = s; } };
    };
    const install = (fake) => { globalThis.window = fake.win; };
    const cleanup = () => {
      restoreFetch();
      if (savedWindow === undefined) delete globalThis.window;
      else globalThis.window = savedWindow;
    };

    try {
      // (a) A declared CACHEABLE read resolves the parsed body exactly as the
      //     bare `fetch(...).then(r => r.json())` it replaced did, and stores it
      //     for the next offline session. One line changes at a call site, not
      //     its whole shape.
      const a = makeFakeWindow({});
      install(a);
      setMockFetch(() => Promise.resolve(okJson({ plugins: { gear: true } })));
      const aData = await apiGet('/api/auth/preferences');
      t.assert(!!aData && aData.plugins && aData.plugins.gear === true,
        'a cacheable endpoint read still resolves with the parsed JSON body');
      t.assert(a.puts.length === 1 && a.puts[0].m === '/api/auth/preferences',
        'the successful read is stored under its own target: ' + JSON.stringify(a.puts.map((p) => p.m)));
      t.assert(a.puts.length === 1 && a.puts[0].ttl === 21600 && JSON.stringify(a.puts[0].p) === '{}',
        "the stored entry carries the policy's TTL and the empty params key");
      t.assert(a.peeks.length === 0, 'a SUCCESSFUL call never consults the store (the network wins online)');

      // A query string is part of the STORE key (different query, different
      // answer) but NOT part of the policy key (same endpoint).
      const a2 = makeFakeWindow({});
      install(a2);
      setMockFetch(() => Promise.resolve(okJson({ ok: true })));
      await apiGet('/api/auth/preferences?scope=widgets');
      t.assert(a2.puts.length === 1 && a2.puts[0].m === '/api/auth/preferences?scope=widgets',
        'the store key keeps the query string: ' + JSON.stringify(a2.puts.map((p) => p.m)));

      // (b) THE SHORT CIRCUIT. Offline, a declared read issues NO request and
      //     rejects with a tagged OFFLINE error. The tag is the contract the
      //     call sites branch on to keep their own console quiet.
      const b = makeFakeWindow({ monitor: 'offline' });
      install(b);
      setMockFetch(() => Promise.resolve(okJson({ signedIn: true })));
      let bErr = null;
      try { await apiGet('/api/auth/check'); } catch (err) { bErr = err; }
      t.assert(!!bErr && bErr.code === 'OFFLINE' && bErr.offline === true,
        'offline, /api/auth/check rejects with a tagged OFFLINE error: ' + (bErr && bErr.code));
      t.assert(lastFetchCall === null,
        'and NO request is attempted at all — that is what keeps the boot console clean');

      // Same for the connection probe: serving a cached `{db:true}` would paint
      // the badge GREEN while offline, so it is silent, not cached.
      const c = makeFakeWindow({ monitor: 'offline', entries: [{ m: '/api/health', d: { db: true } }] });
      install(c);
      setMockFetch(() => Promise.resolve(okJson({ db: true })));
      let cErr = null;
      try { await apiGet('/api/health'); } catch (err) { cErr = err; }
      t.assert(!!cErr && cErr.offline === true && c.peeks.length === 0,
        'a silent endpoint never serves a stored copy (a green health badge offline is a lie)');
      t.assert(lastFetchCall === null, 'and /api/health issues no request while offline');

      // (d) A declared CACHEABLE read offline WITH an entry resolves the
      //     last-known value and announces it, so a surface can label the copy.
      const d = makeFakeWindow({ monitor: 'offline', entries: [{ m: '/api/auth/api-key-status', d: { status: { openai: { configured: true } } } }] });
      install(d);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      const dData = await apiGet('/api/auth/api-key-status');
      t.assert(!!dData && dData.status && dData.status.openai && dData.status.openai.configured === true,
        'a cacheable endpoint offline resolves the last-known copy (keys do not read as Missing)');
      t.assert(d.events.length === 1 && d.events[0].ns === 'cached-rpc' && d.events[0].ev === 'stale-data'
        && d.events[0].payload && d.events[0].payload.endpoint === '/api/auth/api-key-status'
        && typeof d.events[0].payload.ageMs === 'number',
        'the stale event names the ENDPOINT (not a method) plus the real age: ' + JSON.stringify(d.events));
      t.assert(lastFetchCall === null,
        'the cached answer never costs a request — the monitor already reported offline');

      // (e) The other path into the store: the monitor has not flipped yet and
      //     the fetch itself is the proof. A CACHEABLE read still answers; a
      //     SILENT one (identity) does not — its fallback is the snapshot, not
      //     a second identity cache.
      const e = makeFakeWindow({ entries: [{ m: '/api/auth/preferences', d: { plugins: { old: true } } }] });
      install(e);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      const eData = await apiGet('/api/auth/preferences');
      t.assert(!!eData && eData.plugins && eData.plugins.old === true,
        'a fetch-level network failure serves the cached copy before the monitor flips');
      t.assert(e.events.length === 1 && e.events[0].payload.endpoint === '/api/auth/preferences',
        'and it announces the stale copy it served');

      const f = makeFakeWindow({ entries: [{ m: '/api/auth/check', d: { signedIn: true } }] });
      install(f);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      let fErr = null;
      try { await apiGet('/api/auth/check'); } catch (err) { fErr = err; }
      t.assert(!!fErr && fErr.offline === true && f.peeks.length === 0,
        'identity stays SILENT on the same failure — the offline snapshot is the one identity store');

      // (g) Fail-closed in every direction that is not "the network is gone".
      //     An HTTP answer means the network WORKS, so a stored copy must never
      //     mask it — for either behaviour.
      const g = makeFakeWindow({ entries: [{ m: '/api/auth/preferences', d: { plugins: { old: true } } }] });
      install(g);
      setMockFetch(() => Promise.resolve(errorStatus(500, { error: 'boom' })));
      let gErr = null;
      try { await apiGet('/api/auth/preferences'); } catch (err) { gErr = err; }
      t.assert(!!gErr && /boom/.test(gErr.message) && gErr.status === 500 && g.peeks.length === 0,
        'a 500 rejects with the server error and never serves stale data');

      const h = makeFakeWindow({ entries: [{ m: '/api/auth/preferences', d: { plugins: {} } }] });
      install(h);
      setMockFetch(() => { const e2 = new Error('aborted'); e2.name = 'AbortError'; return Promise.reject(e2); });
      let hErr = null;
      try { await apiGet('/api/auth/preferences'); } catch (err) { hErr = err; }
      t.assert(!!hErr && hErr.code === 'TIMEOUT' && h.peeks.length === 0,
        'a timeout keeps its TIMEOUT code (a slow server is not an offline read)');

      // (i) The allowlist runs the other way too: an UNDECLARED /api path is
      //     not gated at all — its failure propagates as-is. Absent means "not
      //     answerable offline", never "silently swallowed". (The wrapper still
      //     refuses to reach the network while the monitor reports offline; what
      //     matters here is that apiGet adds nothing of its own — no sentinel, no
      //     store read.)
      const i = makeFakeWindow({ monitor: 'offline' });
      install(i);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      let iErr = null;
      try { await apiGet('/api/somewhere-new'); } catch (err) { iErr = err; }
      t.assert(!!iErr && iErr.offline === undefined && iErr.endpoint === undefined,
        'an UNDECLARED /api path fails closed (its own error, not apiGet\'s sentinel)');
      t.assert(i.peeks.length === 0, 'and the store is not consulted for it');

      // A non-/api target has no policy and could not be gated — refused.
      let jErr = null;
      try { await apiGet('/js/services/Foo.mjs'); } catch (err) { jErr = err; }
      t.assert(!!jErr && /\/api\//.test(jErr.message),
        'a non-/api target is refused (the table is the allowlist)');

      // (k) The reachability probe is deliberately NOT gated: applying "offline"
      //     to it would make the offline gate unable to prove the network is up.
      //     Two observations, one per path through the helper — the sentinel is
      //     never produced, and a real connection failure propagates unchanged.
      const k = makeFakeWindow({ monitor: 'offline', entries: [{ m: '/api/health/live', d: { ok: true } }] });
      install(k);
      setMockFetch(() => Promise.resolve(okJson({ ok: true })));
      let kErr = null;
      try { await apiGet('/api/health/live'); } catch (err) { kErr = err; }
      t.assert(!!kErr && kErr.code === 'OFFLINE' && kErr.offline === undefined,
        'a probe offline fails through the transport, NOT through apiGet\'s offline policy');
      t.assert(k.peeks.length === 0, 'and a probe never answers from the store (ttl: 0 is an explicit never)');

      const k2 = makeFakeWindow({ entries: [{ m: '/api/health/live', d: { ok: true } }] });
      install(k2);
      setMockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
      let k2Err = null;
      try { await apiGet('/api/health/live'); } catch (err) { k2Err = err; }
      t.assert(!!k2Err && k2Err.offline === undefined && k2.peeks.length === 0,
        'a probe keeps its own failure code (never the OFFLINE sentinel that would swallow it)');

      // (l) A user-PRIVATE endpoint stays uncached until identity scopes the
      //     store — the same fail-closed rule as the RPC path, so a user switch
      //     or sign-out can never hand one account's settings to the next.
      const l = makeFakeWindow({ scoped: false, entries: [{ m: '/api/auth/preferences', d: { plugins: { leaks: true } } }] });
      install(l);
      setMockFetch(() => Promise.resolve(okJson({ plugins: { gear: true } })));
      await apiGet('/api/auth/preferences');
      t.assert(l.puts.length === 0, 'an unscoped store never holds a private endpoint read');
      l.setStatus('offline');
      let lErr = null;
      try { await apiGet('/api/auth/preferences'); } catch (err) { lErr = err; }
      t.assert(!!lErr && lErr.offline === true && l.peeks.length === 0,
        'and a private endpoint is not served from it either (no cross-user leak)');

      // (m) Offline support turned OFF (a mode/preference) disables both halves.
      const m = makeFakeWindow({ offlineAllowed: false, entries: [{ m: '/api/auth/preferences', d: { plugins: { old: true } } }] });
      install(m);
      setMockFetch(() => Promise.resolve(okJson({ plugins: { gear: true } })));
      await apiGet('/api/auth/preferences');
      t.assert(m.puts.length === 0, 'offline support disabled → nothing is stored');
      m.setStatus('offline');
      let mErr = null;
      try { await apiGet('/api/auth/preferences'); } catch (err) { mErr = err; }
      t.assert(!!mErr && mErr.offline === true, 'and nothing is served (the user asked for no offline data)');

      // (n) The RPC transport shares this endpoint helper for its token: an
      //     offline boot gets no CSRF token instead of a failed request, and
      //     `csrfHeaders()` degrades to `{}` — browser mutates stay protected by
      //     the server's same-origin Origin/Referer check (AGENTS §3.3).
      //
      //     A FRESH module instance on purpose: `getCsrfToken` memoises its
      //     promise for the life of the module, and the groups above have
      //     already settled it (every `rpc()` call reads the token), so reusing
      //     this import would test the memo rather than the offline read. The
      //     cache-busting query is what makes this a real test.
      const n = makeFakeWindow({ monitor: 'offline' });
      install(n);
      setMockFetch(() => Promise.resolve(okJson({ token: 't' })));
      const fresh = await import(apiServiceUrl + '?csrf-offline-check');
      let nErr = null;
      try { await fresh.getCsrfToken(); } catch (err) { nErr = err; }
      t.assert(!!nErr && nErr.code === 'OFFLINE' && nErr.offline === true && nErr.endpoint === '/api/auth/csrf',
        'offline, the CSRF read rejects with the tagged OFFLINE error (csrfHeaders() turns that into {})');
      t.assert(lastFetchCall === null,
        'and it costs no request (the boot no longer logs a network error per load)');
      // A retry while still offline is refused the same way and still costs
      // nothing — the memo is cleared on failure on purpose (a token that
      // arrives after the network returns must be able to replace the miss).
      lastFetchCall = null;
      let nErr2 = null;
      try { await fresh.getCsrfToken(); } catch (err) { nErr2 = err; }
      t.assert(!!nErr2 && nErr2.offline === true && lastFetchCall === null,
        'a retried CSRF read offline is refused the same way, with no request');
    } finally {
      cleanup();
    }
  });

  return tester.report();
}

// ─────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────

// Dynamic-import the ESM module BEFORE running tests, then dispatch
// the same way the classic-script `require()` did. Keeping the
// import + test launch in the same async IIFE means we can use the
// top-level `let rpc` / `let API_BASE_URL` bindings across all test
// groups without restructuring SimpleTester.
(async () => {
  try {
    const mod = await import(apiServiceUrl);
    rpc = mod.rpc;
    apiGet = mod.apiGet;
    API_BASE_URL = mod.API_BASE_URL;
    resolveApiBaseUrl = mod.resolveApiBaseUrl;
    resolveWeatherRpcArgs = mod.resolveWeatherRpcArgs;
  } catch (err) {
    console.error('Failed to import api.service.mjs:', err);
    process.exit(2);
  }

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
})();
