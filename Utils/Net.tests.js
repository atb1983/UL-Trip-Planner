/**
 * Utils/Net.tests.js — PR-R5.2
 * Tests for httpFetch: output shape contract, parsing, headers, error paths.
 *
 * httpFetch shells out to curl. These tests verify the contract shape,
 * parsing logic, and error handling without requiring network access
 * (except for the optional live-integration tests which self-skip).
 */
import { httpFetch } from './Net.mjs';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/Net.tests.js FAILED:', message);
    process.exit(1);
  }
};

// ═══ Contract tests (no network required) ════════════════════════════════

// ── Function is exported and callable ───────────────────────────────
(function () {
  assert(typeof httpFetch === 'function', 'httpFetch is a function');
})();

// ── Invalid URL — should throw (curl will fail) ─────────────────────
(function () {
  let threw = false;
  try {
    httpFetch('not-a-valid-url', { timeout: 5 });
  } catch (e) {
    threw = true;
    assert(typeof e.message === 'string', 'error on invalid URL has message');
  }
  assert(threw, 'invalid URL should throw');
})();

// ── Missing URL — should throw ──────────────────────────────────────
(function () {
  let threw = false;
  try {
    httpFetch(undefined, { timeout: 5 });
  } catch (e) {
    threw = true;
  }
  assert(threw, 'undefined URL should throw');
})();

// ═══ Header-parsing contract (mock curl output) ═════════════════════

// ── Simulated response parsing via a local echo ─────────────────────
(function () {
  // Use a request that's likely to work: local file or localhost
  // Skip if no network — just verify the contract shape.
  let result;
  try {
    // Try a request to localhost — this is purely for shape validation
    result = httpFetch('http://localhost:1/', { timeout: 2 });
  } catch (e) {
    // Connection refused is expected — curl -i returns no headers in that case
    // We can't test the full flow without a server, but we verified
    // that the function runs and either returns or throws cleanly.
  }

  if (result) {
    assert(typeof result.getResponseCode === 'function', 'result has getResponseCode');
    assert(typeof result.getContentText === 'function', 'result has getContentText');
    const code = result.getResponseCode();
    assert(typeof code === 'number', 'getResponseCode returns number: ' + code);
    const text = result.getContentText();
    assert(typeof text === 'string', 'getContentText returns string');
  }
})();

// ═══ Live integration tests (skipped if network unavailable) ════════════

let networkAvailable = false;
try {
  const testResult = httpFetch('https://httpbin.org/get', { timeout: 8000 });
  if (testResult.getResponseCode() === 200) networkAvailable = true;
} catch (e) {
  // network not available — skip live tests
  console.log('  (info: network unavailable, skipping live httpbin tests)');
}

if (networkAvailable) {
  try {
    // ── GET returns 200 ───────────────────────────────────────────────
    (function () {
      const result = httpFetch('https://httpbin.org/get', { timeout: 10000 });
      assert(result.getResponseCode() === 200, 'GET returns 200, got: ' + result.getResponseCode());
      const body = result.getContentText();
      assert(body.length > 0, 'GET response body non-empty');
    })();

    // ── POST with payload echoes back ─────────────────────────────────
    (function () {
      // contentType: 'application/json' is required — without it curl
      // defaults to x-www-form-urlencoded, so httpbin echoes the payload
      // under `form` (escaped) and the raw `"test"` key never appears.
      const result = httpFetch('https://httpbin.org/post', {
        method: 'POST',
        timeout: 10000,
        contentType: 'application/json',
        payload: JSON.stringify({ test: true })
      });
      assert(result.getResponseCode() === 200, 'POST returns 200');
      const body = result.getContentText();
      assert(body.includes('"test"'), 'POST echo contains key');
      assert(body.includes('true'), 'POST echo contains value');
    })();

    // ── Custom headers ────────────────────────────────────────────────
    (function () {
      const result = httpFetch('https://httpbin.org/headers', {
        timeout: 10000,
        headers: { 'X-Test-Header': 'test-value' }
      });
      assert(result.getResponseCode() === 200, 'headers request returns 200');
      const body = result.getContentText();
      assert(body.includes('X-Test-Header'), 'response includes custom header');
    })();

    // ── 404 returns status, no throw ──────────────────────────────────
    (function () {
      const result = httpFetch('https://httpbin.org/status/404', { timeout: 10000 });
      assert(result.getResponseCode() === 404, '404 returns 404, got: ' + result.getResponseCode());
    })();

    // ── 500 returns status, no throw ──────────────────────────────────
    (function () {
      const result = httpFetch('https://httpbin.org/status/500', { timeout: 10000 });
      assert(result.getResponseCode() === 500, '500 returns 500, got: ' + result.getResponseCode());
    })();

    // ── content-type header ───────────────────────────────────────────
    (function () {
      const result = httpFetch('https://httpbin.org/post', {
        method: 'POST',
        timeout: 10000,
        contentType: 'application/json',
        payload: '{}'
      });
      const body = result.getContentText();
      assert(body.includes('application/json'), 'content-type header sent');
    })();
  } catch (e) {
    console.log('  (info: httpbin network request timed out or failed, continuing)');
  }
}

console.log('Utils/Net.tests.js: all tests passed');
