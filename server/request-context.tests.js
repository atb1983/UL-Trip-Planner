'use strict';

const assert = require('node:assert/strict');
const { createRequestIdMiddleware, logSecurityEvent } = require('./request-context');

function makeRes() {
  const headers = {};
  return {
    headers,
    setHeader(name, value) { headers[name] = value; },
  };
}

(async () => {
  // 1. Middleware sets req.requestId and the X-Request-Id response header.
  {
    const middleware = createRequestIdMiddleware();
    const req = {};
    const res = makeRes();
    let nextCalls = 0;
    middleware(req, res, () => { nextCalls += 1; });

    assert.equal(nextCalls, 1, 'middleware calls next');
    assert.equal(typeof req.requestId, 'string');
    assert.match(req.requestId, /^[0-9a-f-]{36}$/, 'requestId is a UUID');
    assert.equal(res.headers['X-Request-Id'], req.requestId, 'header echoes the request ID');
  }

  // 2. Every request gets a distinct ID.
  {
    const middleware = createRequestIdMiddleware();
    const ids = new Set();
    for (let i = 0; i < 5; i += 1) {
      const req = {};
      const res = makeRes();
      middleware(req, res, () => {});
      ids.add(req.requestId);
    }
    assert.equal(ids.size, 5, 'no two requests share an ID');
  }

  // 3. Structured logger emits a single JSON line with the event + requestId.
  {
    const originalWarn = console.warn;
    const lines = [];
    console.warn = (line) => { lines.push(String(line)); };
    try {
      logSecurityEvent({ event: 'test_event', requestId: 'req-123' });
      logSecurityEvent({ event: 'test_event_2', code: 'RATE_LIMITED' });
    } finally {
      console.warn = originalWarn;
    }

    assert.equal(lines.length, 2);
    const first = JSON.parse(lines[0].replace(/^\[SECURITY\] /, ''));
    assert.equal(first.event, 'test_event');
    assert.equal(first.requestId, 'req-123');
    assert.ok(first.ts, 'log line carries a timestamp');
    const second = JSON.parse(lines[1].replace(/^\[SECURITY\] /, ''));
    assert.equal(second.code, 'RATE_LIMITED');
  }

  console.log('request-context.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
