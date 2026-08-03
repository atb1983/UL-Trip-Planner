'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { redact, redactObject } = await import('./Logger.mjs');

  assert.equal(redact('token=secret-value'), 'credential=[REDACTED]');
  assert.equal(redact('lat=40.123456 lon=-3.987654'), '[LOCATION] [LOCATION]');
  assert.equal(redact('contact person@example.com'), 'contact [EMAIL]');

  const safe = redactObject({
    email: 'person@example.com',
    userId: 'user-123',
    nested: { password: 'not-for-logs', count: 2 },
  });
  assert.equal(safe.email, '[REDACTED]');
  assert.equal(safe.userId, '[REDACTED]');
  assert.equal(safe.nested.password, '[REDACTED]');
  assert.equal(safe.nested.count, 2);

  console.log('Logger.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
