/**
 * server/db-outage-middleware.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Pins the outage-as-HTTP contract measured against a stopped mongod:
 *
 *   - a request that arrives while the database is ALREADY known down answers
 *     503 in the same tick (not after the 15s selection timeout);
 *   - the FIRST request after the loss — the one whose session-store read
 *     throws MongoServerSelectionError — answers the same retryable 503 body
 *     instead of Express's default 500 stack page;
 *   - health probes and static assets are never gated (the shell must still
 *     boot and the reconnect banner must still poll);
 *   - an unrelated handler error is NOT laundered into "temporarily
 *     unavailable".
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDatabaseOutageGate,
  createSessionStoreErrorHandler,
  isSessionStoreFailure,
} from './db-outage-middleware.mjs';
import { DATABASE_UNAVAILABLE_CODE } from './db-availability.mjs';

function fakeReq(over = {}) {
  return {
    method: 'GET',
    path: '/',
    accepts(types) {
      if (over.accept) return over.accept;
      return Array.isArray(types) ? types[0] : types;
    },
    ...over,
  };
}

function fakeRes() {
  const out = { status: null, body: null, contentType: null, ended: false };
  return {
    out,
    status(code) { out.status = code; return this; },
    json(body) { out.body = body; return this; },
    type(t) { out.contentType = t; return this; },
    send(body) { out.body = body; out.ended = true; return this; },
  };
}

const mongoError = (name = 'MongoServerSelectionError', message = 'connect ECONNREFUSED 127.0.0.1:27099') => {
  const err = new Error(message);
  err.name = name;
  return err;
};

test('the store-failure detector recognises driver errors and nothing else', () => {
  assert.equal(isSessionStoreFailure(mongoError()), true, 'MongoServerSelectionError is a database loss');
  assert.equal(isSessionStoreFailure(mongoError('MongooseServerSelectionError')), true);
  const refused = new Error('connect failed');
  refused.code = 'ECONNREFUSED';
  assert.equal(isSessionStoreFailure(refused), true, 'a socket-level refusal is the same outage');
  assert.equal(isSessionStoreFailure(new TypeError('bad argument')), false,
    'a handler bug must keep its 500 — masking it is how outages become undiagnosable');
  assert.equal(isSessionStoreFailure(null), false);
});

test('the gate passes everything while the database is healthy', () => {
  const gate = createDatabaseOutageGate({ isUnavailable: () => false });
  const res = fakeRes();
  let nexted = false;
  gate(fakeReq({ path: '/api/trips' }), res, () => { nexted = true; });
  assert.equal(nexted, true);
  assert.equal(res.out.status, null);
});

test('a known outage answers /api with the retryable 503 body, immediately', () => {
  const gate = createDatabaseOutageGate({ isUnavailable: () => true });
  const res = fakeRes();
  let nexted = false;
  gate(fakeReq({ path: '/api/trips' }), res, () => { nexted = true; });
  assert.equal(nexted, false, 'the request must not reach the session store');
  assert.equal(res.out.status, 503);
  assert.equal(res.out.body.code, DATABASE_UNAVAILABLE_CODE);
  assert.equal(res.out.body.retryable, true);
});

test('a known outage still lets health probes and static assets through', () => {
  const gate = createDatabaseOutageGate({ isUnavailable: () => true });
  for (const path of ['/api/health', '/api/health/live', '/api/health/ready', '/js/app.mjs', '/assets/logo.svg']) {
    const res = fakeRes();
    let nexted = false;
    gate(fakeReq({ path }), res, () => { nexted = true; });
    assert.equal(nexted, true, path + ' must not be replaced by the outage page');
    assert.equal(res.out.status, null);
  }
});

test('a known outage answers a document navigation with the maintenance page', () => {
  const gate = createDatabaseOutageGate({ isUnavailable: () => true });
  const res = fakeRes();
  let nexted = false;
  gate(fakeReq({ path: '/', accept: 'html' }), res, () => { nexted = true; });
  assert.equal(nexted, false, 'a page load must not wait out the session-store timeout');
  assert.equal(res.out.status, 503);
  assert.equal(res.out.contentType, 'html');
  assert.match(String(res.out.body), /Reconnecting to your data/);
});

test('a JSON caller on a non-/api path is not handed the HTML page', () => {
  const gate = createDatabaseOutageGate({ isUnavailable: () => true });
  const res = fakeRes();
  let nexted = false;
  gate(fakeReq({ path: '/runtime/config', accept: 'json' }), res, () => { nexted = true; });
  assert.equal(nexted, true, 'only document navigations get the page');
  assert.equal(res.out.status, null);
});

test('the first failure after the loss: a store error becomes 503 and records the flag', () => {
  const marked = [];
  const handler = createSessionStoreErrorHandler({ markUnavailable: (why) => marked.push(why) });
  const res = fakeRes();
  let nextedWith = null;
  handler(mongoError(), fakeReq({ path: '/api/auth/check' }), res, (err) => { nextedWith = err; });
  assert.equal(nextedWith, null, 'the store error is answered, not forwarded');
  assert.equal(res.out.status, 503);
  assert.equal(res.out.body.code, DATABASE_UNAVAILABLE_CODE);
  assert.equal(res.out.body.retryable, true);
  assert.deepEqual(marked, ['session store: MongoServerSelectionError'],
    'the flag is recorded with the error NAME only — never the message, which can carry the host');
  assert.equal(String(marked[0]).indexOf('127.0.0.1'), -1);
});

test('the first failure on a navigation gets the same page, not a stack trace', () => {
  const handler = createSessionStoreErrorHandler({ markUnavailable: () => {} });
  const res = fakeRes();
  handler(mongoError(), fakeReq({ path: '/', accept: 'html' }), res, () => {});
  assert.equal(res.out.status, 503);
  assert.equal(res.out.contentType, 'html');
  assert.match(String(res.out.body), /Your trip is safe/);
  assert.equal(String(res.out.body).indexOf('MongoServerSelectionError'), -1,
    'the page must not leak the driver error');
});

test('an unrelated error keeps its own path (no 503 laundering)', () => {
  const handler = createSessionStoreErrorHandler({ markUnavailable: () => { throw new Error('must not mark'); } });
  const res = fakeRes();
  const boom = new Error('a handler is broken');
  let forwarded = null;
  handler(boom, fakeReq({ path: '/api/trips' }), res, (err) => { forwarded = err; });
  assert.equal(forwarded, boom);
  assert.equal(res.out.status, null, 'no status was written');
});
