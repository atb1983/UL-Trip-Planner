import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimpleRateLimit, resetSimpleRateLimits } from './rate-limit.mjs';

function invoke(mw, req) {
  const state = { status: 200, body: null, headers: {}, next: false };
  const res = {
    setHeader(k, v) { state.headers[k] = v; },
    status(code) {
      state.status = code;
      return { json(body) { state.body = body; } };
    },
  };
  mw(req, res, () => { state.next = true; });
  return state;
}

test('rate limiter allows up to max then returns 429 with Retry-After', () => {
  resetSimpleRateLimits();
  const mw = createSimpleRateLimit({ windowMs: 60_000, max: 2, keyPrefix: 'test' });
  assert.equal(invoke(mw, { ip: '1.1.1.1' }).next, true);
  assert.equal(invoke(mw, { ip: '1.1.1.1' }).next, true);
  const blocked = invoke(mw, { ip: '1.1.1.1' });
  assert.equal(blocked.next, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);
  assert.equal(invoke(mw, { ip: '2.2.2.2' }).next, true);
  resetSimpleRateLimits();
});
