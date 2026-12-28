/**
 * Unit + integration tests for `js/rpc-db-resume.mjs` and the resume policy
 * wired into `API.rpc` (js/api.service.mjs).
 *
 * The contract under test: a READ that meets the server's retryable
 * `503 DATABASE_UNAVAILABLE` waits for the database (one shared probe behind
 * every waiting call) and then re-issues itself, so the panel awaiting it
 * renders instead of staying half-loaded. Writes and every non-outage error
 * still fail exactly once, immediately.
 *
 * Run with: node --test js/rpc-db-resume.tests.js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const resumeMod = import('file://' + path.join(__dirname, 'rpc-db-resume.mjs'));
const apiMod = import('file://' + path.join(__dirname, 'api.service.mjs'));

const realFetch = globalThis.fetch;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: async function () { return body; }
  };
}

const OUTAGE = { error: 'The service is temporarily unavailable.', code: 'DATABASE_UNAVAILABLE', retryable: true };

function installFetch(sequence) {
  const seen = [];
  globalThis.fetch = async function (url, options) {
    let payload = null;
    try { payload = JSON.parse(options && options.body); } catch (_) { payload = null; }
    seen.push({ url: String(url), method: payload && payload.method, options: options });
    const next = sequence.length > 1 ? sequence.shift() : sequence[0];
    return typeof next === 'function' ? next(url, options) : next;
  };
  return seen;
}

function restoreFetch() {
  globalThis.fetch = realFetch;
}

/** A recovery fake that records the budget it was asked to honor. */
function fakeRecovery(outcome) {
  const calls = [];
  return {
    calls: calls,
    waitForAvailable: async function (timeoutMs) {
      calls.push(timeoutMs);
      if (outcome === 'expire') {
        const err = new Error('API.rpc: the database did not come back within ' + timeoutMs + 'ms');
        err.code = 'DATABASE_UNAVAILABLE';
        err.retryable = true;
        throw err;
      }
      return true;
    }
  };
}

// ── isDatabaseUnavailableError ─────────────────────────────────────────

test('only the server’s coded retryable 503 is a database outage', async () => {
  const { isDatabaseUnavailableError } = await resumeMod;

  assert.equal(isDatabaseUnavailableError({ code: 'DATABASE_UNAVAILABLE' }), true);
  assert.equal(isDatabaseUnavailableError({ status: 503, retryable: true }), true);

  assert.equal(isDatabaseUnavailableError({ status: 503 }), false,
    'a bare 503 (proxy/gateway) carries no outage contract and is not retried');
  assert.equal(isDatabaseUnavailableError({ status: 401, code: 'AUTHENTICATION_REQUIRED' }), false);
  assert.equal(isDatabaseUnavailableError({ code: 'OFFLINE' }), false);
  assert.equal(isDatabaseUnavailableError({ code: 'NETWORK' }), false);
  assert.equal(isDatabaseUnavailableError({ status: 500, code: 'RPC_EXECUTION_ERROR' }), false);
  assert.equal(isDatabaseUnavailableError(null), false);
  assert.equal(isDatabaseUnavailableError(undefined), false);
});

// ── isResumableRead ────────────────────────────────────────────────────

test('reads resume, writes never do', async () => {
  const { isResumableRead } = await resumeMod;

  const reads = [
    'getTripDraft', 'getCrewMembers', 'listPlannedTrips', 'listSavedRoutes',
    'getTripLogs', 'hasUserGearData', 'validateLocation', 'getAstroEventsData',
    'reverseGeocode', 'searchUnsplash', 'getUserProfileStats', 'getSyncRevisions'
  ];
  reads.forEach(function (method) {
    assert.equal(isResumableRead(method), true, method + ' is a read');
  });

  const writes = [
    'saveTripDraft', 'deleteCrewMember', 'importGearBatch', 'setGearWeightTypeServer',
    'toggleMultipleItemsPacked', 'seedCategoryServer', 'bulkModifyGearLibraryCsvServer',
    'addLogicRule', 'editGearItemServer', 'markTripComplete', 'clearMissionState',
    'saveMissionState', 'updateFavoriteNote'
  ];
  writes.forEach(function (method) {
    assert.equal(isResumableRead(method), false, method + ' is a write');
  });

  assert.equal(isResumableRead(''), false);
  assert.equal(isResumableRead(null), false);
});

// ── createDbRecovery ───────────────────────────────────────────────────

test('waits until the probe reports the database is back', async () => {
  const { createDbRecovery } = await resumeMod;
  const answers = [false, false, true];
  let probes = 0;
  const recovery = createDbRecovery({
    probe: function () { return Promise.resolve(answers[Math.min(probes++, answers.length - 1)]); },
    intervalMs: 5
  });

  const resolved = await recovery.waitForAvailable(300);
  assert.equal(resolved, true);
  assert.ok(probes >= 3, 'probed until it saw the database (got ' + probes + ')');
});

test('one probe loop serves every waiting call in the same outage', async () => {
  const { createDbRecovery } = await resumeMod;
  let probes = 0;
  const recovery = createDbRecovery({
    probe: function () { probes += 1; return Promise.resolve(probes >= 3); },
    intervalMs: 5
  });

  const results = await Promise.all([
    recovery.waitForAvailable(300),
    recovery.waitForAvailable(300),
    recovery.waitForAvailable(300)
  ]);
  assert.deepEqual(results, [true, true, true]);
  assert.ok(probes <= 4, 'three waiters must not mean three probe schedules (got ' + probes + ')');
});

test('a probe that throws is not proof of recovery', async () => {
  const { createDbRecovery } = await resumeMod;
  let probes = 0;
  const recovery = createDbRecovery({
    probe: function () {
      probes += 1;
      if (probes === 1) throw new Error('health probe exploded');
      return true;
    },
    intervalMs: 5
  });

  assert.equal(await recovery.waitForAvailable(300), true);
  assert.ok(probes >= 2);
});

test('a waiter that outlives its budget rejects with the retryable code', async () => {
  const { createDbRecovery } = await resumeMod;
  const recovery = createDbRecovery({
    probe: function () { return Promise.resolve(false); },
    intervalMs: 5
  });

  const err = await recovery.waitForAvailable(30).then(function () { return null; }, function (e) { return e; });
  assert.ok(err, 'must reject after the budget');
  assert.equal(err.code, 'DATABASE_UNAVAILABLE');
  assert.equal(err.retryable, true);
  recovery._resetForTest();
});

// ── API.rpc integration ────────────────────────────────────────────────

test('a read that meets the outage resumes once the database is back', async () => {
  const api = await apiMod;
  const seen = installFetch([
    jsonResponse(503, OUTAGE),
    jsonResponse(200, { result: { trip: 'ok' } })
  ]);
  const recovery = fakeRecovery('ok');
  api._setDbRecoveryForTest(recovery);
  try {
    const result = await api.rpc('getTripDraft');
    assert.deepEqual(result, { trip: 'ok' });
    assert.equal(seen.length, 2, 'one failed attempt + one resumed attempt');
    assert.equal(seen[0].method, 'getTripDraft');
    assert.equal(seen[1].method, 'getTripDraft');
    assert.equal(recovery.calls.length, 1, 'waited exactly once for the reconnect');
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('a resumed read that meets the outage again keeps waiting, then succeeds', async () => {
  const api = await apiMod;
  const seen = installFetch([
    jsonResponse(503, OUTAGE),
    jsonResponse(503, OUTAGE),
    jsonResponse(200, { result: 42 })
  ]);
  const recovery = fakeRecovery('ok');
  api._setDbRecoveryForTest(recovery);
  try {
    assert.equal(await api.rpc('getCrewMembers'), 42);
    assert.equal(seen.length, 3);
    assert.equal(recovery.calls.length, 2);
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('a write keeps its retryable error and is never replayed', async () => {
  const api = await apiMod;
  const seen = installFetch([jsonResponse(503, OUTAGE)]);
  const recovery = fakeRecovery('ok');
  api._setDbRecoveryForTest(recovery);
  try {
    await assert.rejects(
      api.rpc('saveTripDraft', { name: 'x' }),
      function (err) {
        return err.code === 'DATABASE_UNAVAILABLE' && err.status === 503 && err.retryable === true;
      }
    );
    assert.equal(seen.length, 1, 'a failed write is not re-issued');
    assert.equal(recovery.calls.length, 0, 'a failed write does not wait for a reconnect');
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('a read arriving during an outage waits for recovery instead of hitting /api/rpc', async () => {
  const api = await apiMod;
  const seen = installFetch([
    jsonResponse(503, OUTAGE),
    jsonResponse(200, { result: 'one' }),
    jsonResponse(200, { result: 'two' })
  ]);
  let release;
  const gate = new Promise(function (resolve) { release = resolve; });
  const calls = [];
  const recovery = {
    calls: calls,
    waitForAvailable: async function (timeoutMs) {
      calls.push(timeoutMs);
      await gate;
      return true;
    }
  };
  api._setDbRecoveryForTest(recovery);
  try {
    const p1 = api.rpc('getTripDraft');
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    const p2 = api.rpc('getCrewMembers');
    await new Promise(function (resolve) { setTimeout(resolve, 0); });
    assert.equal(seen.length, 1, 'a read during the outage waits instead of sending another failing RPC');
    release();
    assert.equal(await p1, 'one');
    assert.equal(await p2, 'two');
    assert.equal(seen.length, 3, 'both reads resume once after recovery');
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('a 503 without the outage contract is not resumed', async () => {
  const api = await apiMod;
  const seen = installFetch([jsonResponse(503, { error: 'bad gateway' })]);
  const recovery = fakeRecovery('ok');
  api._setDbRecoveryForTest(recovery);
  try {
    await assert.rejects(api.rpc('getTripDraft'), function (err) {
      return err.status === 503 && !err.retryable && !err.code;
    });
    assert.equal(seen.length, 1);
    assert.equal(recovery.calls.length, 0);
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('a non-outage error from the resumed attempt propagates immediately', async () => {
  const api = await apiMod;
  const seen = installFetch([
    jsonResponse(503, OUTAGE),
    jsonResponse(403, { error: 'Forbidden', code: 'FORBIDDEN' })
  ]);
  const recovery = fakeRecovery('ok');
  api._setDbRecoveryForTest(recovery);
  try {
    await assert.rejects(api.rpc('listPlannedTrips'), function (err) {
      return err.code === 'FORBIDDEN' && err.status === 403;
    });
    assert.equal(seen.length, 2);
    assert.equal(recovery.calls.length, 1);
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});

test('the default recovery watches /api/health and resumes on db:true', async () => {
  const api = await apiMod;
  const methods = [];
  let healthPolls = 0;
  globalThis.fetch = async function (url, options) {
    const target = String(url);
    if (target.indexOf('/health') !== -1) {
      healthPolls += 1;
      return jsonResponse(200, { ok: true, db: healthPolls >= 2, ready: healthPolls >= 2 });
    }
    methods.push(JSON.parse(options.body).method);
    return methods.length === 1 ? jsonResponse(503, OUTAGE) : jsonResponse(200, { result: 'resumed' });
  };
  api._setDbRecoveryForTest(null); // the real probe, not a fake
  try {
    assert.equal(await api.rpc('getCrewMembers'), 'resumed');
    assert.equal(methods.length, 2);
    assert.ok(healthPolls >= 2, 'polled health until db:true (got ' + healthPolls + ')');
  } finally {
    restoreFetch();
  }
});

test('when the budget runs out the server’s own outage error is what surfaces', async () => {
  const api = await apiMod;
  const seen = installFetch([jsonResponse(503, OUTAGE)]);
  const recovery = fakeRecovery('expire');
  api._setDbRecoveryForTest(recovery);
  try {
    await assert.rejects(api.rpc('getTripDraft'), function (err) {
      return err.code === 'DATABASE_UNAVAILABLE' && err.status === 503
        && /temporarily unavailable/i.test(err.message);
    });
    assert.equal(seen.length, 1, 'no pointless re-issue after the wait expired');
  } finally {
    api._setDbRecoveryForTest(null);
    restoreFetch();
  }
});
