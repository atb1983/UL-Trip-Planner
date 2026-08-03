'use strict';

const assert = require('node:assert/strict');
const {
  logOperationalEvent,
  safeOperationalEntry,
} = require('./operational-log');

const entry = safeOperationalEntry({
  event: 'provider_failure',
  requestId: 'req-123',
  code: 'TIMEOUT',
  data: {
    email: 'person@example.com',
    userId: 'user-123',
    latitude: 40.123456,
    message: 'provider timed out',
  },
});
assert.equal(entry.event, 'provider_failure');
assert.equal(entry.requestId, 'req-123');
assert.equal(entry.code, 'TIMEOUT');
assert.equal(entry.data.email, '[REDACTED]');
assert.equal(entry.data.userId, '[REDACTED]');
assert.equal(entry.data.latitude, '[REDACTED]');
assert.equal(entry.data.message, 'provider timed out');

let emitted = '';
const line = logOperationalEvent({
  event: 'db_write_failed',
  data: { password: 'never-log-this', collection: 'trip_logs' },
}, (value) => { emitted = value; });
assert.equal(line, emitted);
assert.match(line, /^\[OPERATIONAL\] /);
assert.ok(!line.includes('never-log-this'));
assert.ok(line.includes('trip_logs'));
assert.doesNotThrow(() => JSON.parse(line.replace(/^\[OPERATIONAL\] /, '')));

const stringRedaction = safeOperationalEntry({
  data: {
    query: 'https://example.test/?api_key=do-not-log&lat=40.1234',
    note: 'contact person@example.com',
  },
});
assert.equal(stringRedaction.data.query, 'https://example.test/?api_key=[REDACTED]&lat=[LOCATION]');
assert.equal(stringRedaction.data.note, 'contact [EMAIL]');

const deep = safeOperationalEntry({ data: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } });
assert.equal(deep.data.a.b.c.d.e.f.g, '[MAX_DEPTH]');

console.log('operational-log.tests.js: all assertions passed');
