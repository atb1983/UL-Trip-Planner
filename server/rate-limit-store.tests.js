'use strict';

const assert = require('node:assert/strict');
const { createRateLimiter } = require('./rate-limit');
const { createRateLimitStore, createMongoRateLimitStore } = require('./rate-limit-store');

function makeReq(overrides = {}) {
  return {
    ip: '10.0.0.1',
    requestId: 'req-store-test',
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

async function run(middleware, req) {
  const res = makeRes();
  let passed = false;
  await new Promise((resolve) => {
    middleware(req, res, () => { passed = true; resolve(); });
    setTimeout(resolve, 20);
  });
  return { res, passed };
}

function createFakeStore() {
  const buckets = new Map();
  return {
    buckets,
    calls: [],
    async increment(key, { windowMs, now }) {
      this.calls.push(key);
      const current = buckets.get(key);
      if (!current || current.resetAt <= now) {
        const next = { count: 1, resetAt: now + windowMs };
        buckets.set(key, next);
        return next;
      }
      current.count += 1;
      return current;
    },
    async reset() {
      buckets.clear();
    },
  };
}

const quiet = () => {};

(async () => {
  // 1. Shared store is opt-in via RATE_LIMIT_STORE=mongo.
  assert.equal(createRateLimitStore({}), null, 'default is in-memory');
  assert.equal(createRateLimitStore({ RATE_LIMIT_STORE: 'memory' }), null);
  assert.ok(createRateLimitStore({ RATE_LIMIT_STORE: 'mongo' }, {
    getCollection: () => ({ createIndex: async () => {}, findOneAndUpdate: async () => null }),
  }), 'mongo mode returns a store');

  // 2. Two limiter instances (simulating two app instances) share the same
  //    counter through the store, and keys carry the limiter name.
  {
    const store = createFakeStore();
    const a = createRateLimiter({ name: 'auth:login', windowMs: 60_000, max: 2, store, log: quiet });
    const b = createRateLimiter({ name: 'auth:login', windowMs: 60_000, max: 2, store, log: quiet });
    assert.equal((await run(a, makeReq())).passed, true);
    assert.equal((await run(b, makeReq())).passed, true);
    const third = await run(a, makeReq());
    assert.equal(third.passed, false, 'third request across instances is rejected');
    assert.equal(third.res._state.statusCode, 429);
    assert.equal(third.res._state.body.code, 'RATE_LIMITED');
    assert.ok(store.calls.every((k) => k.startsWith('auth:login:')), 'store key includes limiter name');
  }

  // 3. Different limiter names never share a bucket.
  {
    const store = createFakeStore();
    const login = createRateLimiter({ name: 'auth:login', windowMs: 60_000, max: 1, store, log: quiet });
    const rpc = createRateLimiter({ name: 'rpc', windowMs: 60_000, max: 1, store, log: quiet });
    assert.equal((await run(login, makeReq())).passed, true);
    const other = await run(rpc, makeReq());
    assert.equal(other.passed, true, 'separate limiter name has its own bucket');
  }

  // 4. Store failure falls back to in-memory buckets instead of allowing all.
  {
    const brokenStore = {
      async increment() { throw new Error('RATE_LIMIT_STORE_UNAVAILABLE'); },
    };
    const limiter = createRateLimiter({ name: 'fallback', windowMs: 60_000, max: 1, store: brokenStore, log: quiet });
    const first = await run(limiter, makeReq());
    assert.equal(first.passed, true, 'first request passes despite store outage');
    const second = await run(limiter, makeReq());
    assert.equal(second.passed, false, 'memory fallback still enforces the limit');
    assert.equal(second.res._state.statusCode, 429);
  }

  // 5. Mongo store increment builds an atomic counter and reports count/resetAt.
  {
    let updateArgs = null;
    const collection = {
      async createIndex() {},
      async findOneAndUpdate(filter, pipeline, options) {
        updateArgs = { filter, pipeline, options };
        return { count: 3, resetAt: new Date(1_700_000_060_000) };
      },
      async deleteMany() { return { deletedCount: 1 }; },
    };
    const mongoStore = createMongoRateLimitStore({ getCollection: () => collection });
    const result = await mongoStore.increment('auth:login:ip:1.2.3.4', { windowMs: 60_000, now: 1_700_000_000_000 });
    assert.equal(result.count, 3);
    assert.equal(result.resetAt, 1_700_000_060_000);
    assert.equal(updateArgs.filter._id, 'auth:login:ip:1.2.3.4');
    assert.deepEqual(updateArgs.options, { upsert: true, returnDocument: 'after' });
    assert.ok(Array.isArray(updateArgs.pipeline), 'atomic pipeline update');
  }

  // 6. A missing collection surfaces as a store error (triggering fallback).
  {
    const mongoStore = createMongoRateLimitStore({ getCollection: () => null });
    await assert.rejects(
      () => mongoStore.increment('k', { windowMs: 1000, now: 1 }),
      /RATE_LIMIT_STORE_UNAVAILABLE/
    );
  }

  console.log('rate-limit-store.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
