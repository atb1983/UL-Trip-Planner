import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
  DATABASE_UNAVAILABLE_CODE,
  databaseUnavailableBody,
  databaseUnavailablePageHtml,
  isDatabaseUnavailable,
  markDatabaseAvailable,
  markDatabaseUnavailable,
  resetDatabaseAvailability,
  watchDatabaseAvailability,
} from './db-availability.mjs';

test('a process that never connected is NOT "unavailable"', () => {
  resetDatabaseAvailability();
  // The flag is about a connection this app ESTABLISHED and LOST. Unit tests
  // never open one, and neither has a boot that has not connected yet, so both
  // must keep the existing 401 / login-redirect contract.
  assert.equal(isDatabaseUnavailable(), false);
});

test("the flag trips on the driver's own loss and clears on reconnect", () => {
  resetDatabaseAvailability();
  const connection = new EventEmitter();
  connection.readyState = 0;
  assert.equal(watchDatabaseAvailability(connection), true);

  connection.emit('disconnected', 'server selection timed out');
  assert.equal(isDatabaseUnavailable(), true, 'a dropped pool means the session store cannot be read');

  connection.emit('connected');
  assert.equal(isDatabaseUnavailable(), false, 'reconnecting restores the 401 contract');

  connection.emit('error', new Error('ECONNREFUSED 127.0.0.1:27017'));
  assert.equal(isDatabaseUnavailable(), true, 'a pool error counts as loss');

  markDatabaseAvailable();
  assert.equal(isDatabaseUnavailable(), false);
});

test('watching an already-ready connection clears a stale flag', () => {
  markDatabaseUnavailable('stale');
  const connection = new EventEmitter();
  connection.readyState = 1;
  watchDatabaseAvailability(connection);
  assert.equal(isDatabaseUnavailable(), false);
});

test('a connection that cannot be watched is ignored, not thrown over', () => {
  resetDatabaseAvailability();
  assert.equal(watchDatabaseAvailability(null), false);
  assert.equal(watchDatabaseAvailability({ readyState: 1 }), false);
  assert.equal(isDatabaseUnavailable(), false);
});

test('the 503 body is retryable, coded, and names no internals', () => {
  const body = databaseUnavailableBody();
  assert.equal(body.code, DATABASE_UNAVAILABLE_CODE);
  assert.equal(body.retryable, true);
  assert.match(body.error, /temporarily unavailable/i);
  assert.doesNotMatch(body.error, /mongodb|ECONNREFUSED|27017|collection|stack/i,
    'the client learns the state, not the driver text');
});

test('the browser page is static, self-retrying, and makes no auth claim', () => {
  const html = databaseUnavailablePageHtml();
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /http-equiv="refresh"/);
  assert.match(html, /Reconnecting/);
  assert.doesNotMatch(html, /login/i,
    'a signed-in user is not sent to the sign-in page by an outage');
  assert.doesNotMatch(html, /<script/i, 'a failure page carries no script');
});
