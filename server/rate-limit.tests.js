'use strict';

const assert = require('node:assert/strict');
const { createRateLimiter, defaultKeyFn } = require('./rate-limit');

function makeReq(overrides = {}) {
  return {
    ip: '10.0.0.1',
    requestId: 'req-test-1',
    socket: { remoteAddress: '10.0.0.1' },
    ...overrides,
  };
}

function makeRes() {
  const state = { statusCode: 200, headers: {}, body: null };
  return {
    _state: state,
    setHeader(name, value) { state.headers[name] = value; },
    status(code) { state.statusCode = code; return this; },
    json(body) { state.body = body; return this; },
  };
}

function run(middleware, req) {
  const res = makeRes();
  let nextCalls = 0;
  return new Promise((resolve) => {
    middleware(req, res, () => { nextCalls += 1; resolve({ res, nextCalls }); });
    // Middleware is synchronous; also resolve immediately after the sync
    // pass so rejections (which do not call next) settle too.
    setImmediate(() => resolve({ res, nextCalls }));
  });
}

// Keep the structured security logger quiet during tests.
function makeLimiter(options) {
  return createRateLimiter({ log: () => {}, ...options });
}

(async () => {
  // 1. Requests under the limit pass; the next one is rejected.
  {
    const limiter = makeLimiter({ name: 'test:basic', windowMs: 60_000, max: 2, keyFn: defaultKeyFn });
    const first = await run(limiter, makeReq());
    assert.equal(first.nextCalls, 1, 'first request passes');
    assert.equal(first.res._state.statusCode, 200);

    const second = await run(limiter, makeReq());
    assert.equal(second.nextCalls, 1, 'second request passes');

    const third = await run(limiter, makeReq());
    assert.equal(third.nextCalls, 0, 'third request is rejected');
    assert.equal(third.res._state.statusCode, 429);
    assert.equal(third.res._state.body.code, 'RATE_LIMITED');
    assert.match(third.res._state.body.error, /Too many requests/i);
    assert.ok(!JSON.stringify(third.res._state.body).includes('10.0.0.1'),
      '429 body never exposes the bucket key (IP)');
    limiter.clear();
  }

  // 2. Rate-limit headers are emitted with correct remaining counts.
  {
    const limiter = makeLimiter({ name: 'test:headers', windowMs: 60_000, max: 3, keyFn: defaultKeyFn });
    const first = await run(limiter, makeReq());
    assert.equal(first.res._state.headers['X-RateLimit-Limit'], '3');
    assert.equal(first.res._state.headers['X-RateLimit-Remaining'], '2');

    const second = await run(limiter, makeReq());
    assert.equal(second.res._state.headers['X-RateLimit-Remaining'], '1');

    const third = await run(limiter, makeReq());
    assert.equal(third.res._state.headers['X-RateLimit-Remaining'], '0');

    const fourth = await run(limiter, makeReq());
    assert.equal(fourth.res._state.statusCode, 429);
    assert.equal(fourth.res._state.headers['Retry-After'], '60');
    limiter.clear();
  }

  // 3. Keys are independent — two IPs never share a bucket.
  {
    const limiter = makeLimiter({ name: 'test:keys', windowMs: 60_000, max: 1, keyFn: defaultKeyFn });
    const a1 = await run(limiter, makeReq({ ip: '10.0.0.1' }));
    assert.equal(a1.nextCalls, 1);
    const b1 = await run(limiter, makeReq({ ip: '10.0.0.2' }));
    assert.equal(b1.nextCalls, 1, 'second IP is not throttled by the first');
    const a2 = await run(limiter, makeReq({ ip: '10.0.0.1' }));
    assert.equal(a2.nextCalls, 0, 'first IP hits its own limit');
    const b2 = await run(limiter, makeReq({ ip: '10.0.0.2' }));
    assert.equal(b2.nextCalls, 0, 'second IP also hits its own limit');
    limiter.clear();
  }

  // 4. skip() bypasses the limiter entirely.
  {
    const limiter = makeLimiter({
      name: 'test:skip',
      windowMs: 60_000,
      max: 0,
      keyFn: defaultKeyFn,
      skip: (req) => req.ip === '10.99.0.1',
    });
    const skipped = await run(limiter, makeReq({ ip: '10.99.0.1' }));
    assert.equal(skipped.nextCalls, 1, 'skipped request passes even with max 0');
    const normal = await run(limiter, makeReq({ ip: '10.0.0.1' }));
    assert.equal(normal.nextCalls, 0, 'non-skipped request is rejected');
    limiter.clear();
  }

  // 5. Window expiry resets the bucket.
  {
    const limiter = makeLimiter({ name: 'test:window', windowMs: 40, max: 1, keyFn: defaultKeyFn });
    const first = await run(limiter, makeReq());
    assert.equal(first.nextCalls, 1);
    const second = await run(limiter, makeReq());
    assert.equal(second.nextCalls, 0, 'second request rejected inside the window');
    await new Promise((resolve) => setTimeout(resolve, 60));
    const third = await run(limiter, makeReq());
    assert.equal(third.nextCalls, 1, 'window expiry resets the count');
    limiter.clear();
  }

  // 6. clear() empties all buckets.
  {
    const limiter = makeLimiter({ name: 'test:clear', windowMs: 60_000, max: 1, keyFn: defaultKeyFn });
    await run(limiter, makeReq());
    limiter.clear();
    assert.equal(limiter.buckets.size, 0, 'clear() empties the bucket map');
    const again = await run(limiter, makeReq());
    assert.equal(again.nextCalls, 1, 'request passes after clear()');
    limiter.clear();
  }

  // 7. User-keyed limiter falls back to IP when unauthenticated.
  {
    const limiter = makeLimiter({ name: 'test:user', windowMs: 60_000, max: 1, keyFn: defaultKeyFn });
    const req = makeReq({ ip: '10.0.0.9' });
    // defaultKeyFn uses IP when req.user is absent.
    await run(limiter, req);
    const second = await run(limiter, req);
    assert.equal(second.nextCalls, 0, 'IP key is used for unauthenticated requests');
    limiter.clear();
  }

  // 8. onReject hook fires with retry seconds.
  {
    let hookCalls = 0;
    let hookRetryAfter = null;
    const limiter = makeLimiter({
      name: 'test:hook',
      windowMs: 60_000,
      max: 1,
      keyFn: defaultKeyFn,
      onReject: (_req, _res, info) => { hookCalls += 1; hookRetryAfter = info.retryAfterSeconds; },
    });
    await run(limiter, makeReq());
    const rejected = await run(limiter, makeReq());
    assert.equal(rejected.nextCalls, 0);
    assert.equal(hookCalls, 1, 'onReject fires once per rejection');
    assert.equal(hookRetryAfter, 60);
    limiter.clear();
  }

  // 9. Anonymous/deterministic key derivation never includes secrets.
  assert.equal(defaultKeyFn(makeReq({ ip: '10.0.0.5' })), 'ip:10.0.0.5');
  assert.equal(defaultKeyFn(makeReq({ ip: undefined, socket: { remoteAddress: '::1' } })), 'ip:::1');

  console.log('rate-limit.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
