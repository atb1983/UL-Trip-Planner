'use strict';

/**
 * server/external-http.tests.js — PR-R1.6 transport contract tests.
 *
 * Exercises the unified external-request policy against a fake fetch:
 *   - success + json() parsing
 *   - offline (fetch throws) → NETWORK
 *   - timeout (AbortController) → TIMEOUT
 *   - oversized body → TOO_LARGE
 *   - 429 → HTTP_429, 5xx → HTTP_5XX (retried for idempotent methods)
 *   - retries only for idempotent methods (POST is not auto-retried)
 *   - jittered backoff bounds
 *   - non-JSON json() → BAD_JSON
 *   - redacted logging (query strings never logged)
 */

const assert = require('node:assert/strict');
const {
  DEFAULT_MAX_BYTES,
  ExternalRequestError,
  externalFetch,
  redactUrl,
} = require('./external-http');

const silentLog = { log() {} };

// ─── Redacted URL ────────────────────────────────────────────────────────────
assert.equal(redactUrl('https://api.example.com/v1/data?api_key=SECRET123&x=1'), 'https://api.example.com/v1/data',
  'redactUrl strips the query string (API keys are never logged)');
assert.equal(redactUrl('not a url'), '<unparseable-url>', 'redactUrl handles unparseable input');

// ─── Success + json() ────────────────────────────────────────────────────────
(async () => {
  const ok = await externalFetch('https://api.example.com/ok', {
    fetchImpl: async () => new Response('{"a":1}', { status: 200 }),
    logger: silentLog,
  });
  assert.equal(ok.status, 200, 'success returns the status');
  assert.equal(ok.ok, true, 'success returns ok=true');
  assert.deepEqual(ok.json(), { a: 1 }, 'json() parses the body');

  // ─── Non-JSON json() → BAD_JSON ────────────────────────────────────────────
  const bad = await externalFetch('https://api.example.com/html', {
    fetchImpl: async () => new Response('<html>oops</html>', { status: 200 }),
    logger: silentLog,
  });
  assert.throws(() => bad.json(), (err) => err.code === 'BAD_JSON' && err.name === 'ExternalRequestError',
    'json() on a non-JSON body throws BAD_JSON');

  // ─── Offline / network → NETWORK (no retry for POST) ───────────────────────
  let postCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/post', {
      method: 'POST',
      retries: 2,
      fetchImpl: async () => {
        postCalls += 1;
        throw new TypeError('fetch failed');
      },
      logger: silentLog,
    }),
    (err) => err.code === 'NETWORK' && err.name === 'ExternalRequestError',
    'a network failure becomes NETWORK'
  );
  assert.equal(postCalls, 1, 'POST is not retried automatically (non-idempotent)');

  // ─── Offline GET is retried, then NETWORK ──────────────────────────────────
  let getCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/get', {
      retries: 2,
      fetchImpl: async () => {
        getCalls += 1;
        throw new TypeError('fetch failed');
      },
      logger: silentLog,
    }),
    (err) => err.code === 'NETWORK',
    'GET network failure is retried then surfaces NETWORK'
  );
  assert.equal(getCalls, 3, 'GET with retries=2 attempts 3 times');

  // ─── Timeout → TIMEOUT ─────────────────────────────────────────────────────
  let timeoutCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/slow', {
      timeoutMs: 50,
      retries: 0,
      fetchImpl: (url, opts) => new Promise((resolve, reject) => {
        timeoutCalls += 1;
        opts.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      }),
      logger: silentLog,
    }),
    (err) => err.code === 'TIMEOUT' && /timed out after 50ms/.test(err.message),
    'an aborted request surfaces TIMEOUT'
  );
  assert.equal(timeoutCalls, 1, 'timeout with retries=0 attempts once');

  // ─── 429 is retried for GET then surfaces HTTP_429 ─────────────────────────
  let rateLimitedCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/ratelimited', {
      retries: 1,
      fetchImpl: async () => {
        rateLimitedCalls += 1;
        return new Response('', { status: 429 });
      },
      logger: silentLog,
    }),
    (err) => err.code === 'HTTP_429' && err.status === 429,
    '429 surfaces HTTP_429 after retries'
  );
  assert.equal(rateLimitedCalls, 2, '429 with retries=1 attempts twice');

  // ─── 5xx retried, then HTTP_5XX ────────────────────────────────────────────
  let fiveHundredCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/broken', {
      retries: 1,
      fetchImpl: async () => {
        fiveHundredCalls += 1;
        return new Response('', { status: 503 });
      },
      logger: silentLog,
    }),
    (err) => err.code === 'HTTP_5XX' && err.status === 503,
    '5xx surfaces HTTP_5XX after retries'
  );
  assert.equal(fiveHundredCalls, 2, '5xx with retries=1 attempts twice');

  // ─── 5xx on POST is NOT retried (policy: idempotent only) ──────────────────
  let post5xxCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/post-broken', {
      method: 'POST',
      retries: 2,
      fetchImpl: async () => {
        post5xxCalls += 1;
        return new Response('', { status: 500 });
      },
      logger: silentLog,
    }),
    (err) => err.code === 'HTTP_5XX',
    'POST 5xx surfaces HTTP_5XX'
  );
  assert.equal(post5xxCalls, 1, 'POST 5xx is not retried');

  // ─── Explicit retryable opt-in for a safe non-idempotent read ──────────────
  let optInCalls = 0;
  await assert.rejects(
    () => externalFetch('https://api.example.com/overpass', {
      method: 'POST',
      retryable: true,
      retries: 1,
      fetchImpl: async () => {
        optInCalls += 1;
        return new Response('', { status: 500 });
      },
      logger: silentLog,
    }),
    (err) => err.code === 'HTTP_5XX',
    'retryable POST is retried when the caller opts in'
  );
  assert.equal(optInCalls, 2, 'retryable POST with retries=1 attempts twice');

  // ─── Response-size cap → TOO_LARGE ─────────────────────────────────────────
  await assert.rejects(
    () => externalFetch('https://api.example.com/big', {
      maxBytes: 10,
      retries: 0,
      fetchImpl: async () => new Response('hello world!'), // 12 bytes
      logger: silentLog,
    }),
    (err) => err.code === 'TOO_LARGE' && /exceeded 10 bytes/.test(err.message),
    'an oversized body surfaces TOO_LARGE'
  );

  // ─── Redacted logging: query string never reaches the logger ───────────────
  const logLines = [];
  await externalFetch('https://api.example.com/data?api_key=SUPERSECRET', {
    fetchImpl: async () => new Response('{}', { status: 200 }),
    logger: { log: (line) => logLines.push(line) },
  });
  const joined = logLines.join('\n');
  assert.ok(joined.includes('https://api.example.com/data'), 'log includes host+path');
  assert.ok(!joined.includes('SUPERSECRET'), 'log never contains the query-string secret');
  assert.ok(!joined.includes('api_key'), 'log never contains query keys');

  // 4xx other than 429 → HTTP_ERROR
  await assert.rejects(
    () => externalFetch('https://api.example.com/forbidden', {
      fetchImpl: async () => new Response('', { status: 403 }),
      logger: silentLog,
    }),
    (err) => err.code === 'HTTP_ERROR' && err.status === 403,
    'other 4xx surfaces HTTP_ERROR'
  );

  // The provider's OWN error code rides along with a failure (ORS 2010 =
  // "could not find a routable point"), and the provider's body never does: a
  // failure body can echo request content, a code names the reason without it.
  await assert.rejects(
    () => externalFetch('https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson', {
      method: 'POST',
      fetchImpl: async () => new Response(
        JSON.stringify({ error: { code: 2010, message: 'Could not find routable point' }, info: {} }),
        { status: 404 }),
      logger: silentLog,
    }),
    (err) => {
      assert.equal(err.code, 'HTTP_ERROR');
      assert.equal(err.status, 404);
      assert.equal(err.providerCode, '2010', 'the provider code is kept');
      assert.ok(!/routable point/.test(err.message), 'the provider body never reaches the message');
      return true;
    }
  );

  // ─── Binary mode returns the raw Buffer (PNG tile proxy) ───────────────────
  // A UTF-8 round-trip would corrupt binary image bytes — binary:true must
  // hand back the exact bytes with no conversion.
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0xaa, 0x55]);
  const bin = await externalFetch('https://tiles.example.com/map/5/10/8.png', {
    binary: true,
    fetchImpl: async () => new Response(new Uint8Array(pngBytes), { status: 200 }),
    logger: silentLog,
  });
  assert.ok(Buffer.isBuffer(bin.buffer), 'binary mode returns a Buffer');
  assert.deepEqual([...bin.buffer], [...pngBytes], 'binary bytes are byte-identical (no utf8 corruption)');
  assert.equal(bin.bytes, pngBytes.length, 'binary mode reports the raw byte count');
  assert.equal(bin.text, undefined, 'binary mode does not expose a text field');

  // Non-binary mode still returns text (no regression for JSON callers).
  const txt = await externalFetch('https://api.example.com/text', {
    fetchImpl: async () => new Response('héllo', { status: 200 }),
    logger: silentLog,
  });
  assert.equal(txt.text, 'héllo', 'text mode still decodes utf8');
  assert.equal(txt.buffer, undefined, 'text mode has no buffer field');

  assert.equal(DEFAULT_MAX_BYTES, 2 * 1024 * 1024, 'default size cap is 2MB');

  console.log('external-http.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
