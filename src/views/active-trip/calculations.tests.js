'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function load() {
  return import(pathToFileURL(path.join(__dirname, 'calculations.mjs')).href);
}

test('tripWindowDays keeps the stated duration and rejects invalid values', async () => {
  const { tripWindowDays, tripRangeLabel } = await load();
  const draft = { startDate: '2026-06-13T08:00:00.000Z' };
  assert.equal(tripWindowDays(1, draft), 1);
  assert.equal(tripWindowDays(2, draft), 2);
  assert.equal(tripWindowDays(3, draft), 3);
  assert.equal(tripWindowDays('0', draft), 1);
  assert.equal(tripWindowDays(2, { startDate: 'bad' }), 1);
  assert.equal(tripRangeLabel({ startDate: '2026-06-13T08:00:00.000Z', durationDays: 2 }), '2 days');
});

test('formatSunHM never prints 23:60 and rounds into the next day', async () => {
  const { formatSunHM } = await load();
  assert.equal(formatSunHM(9.5), '09:30');
  assert.equal(formatSunHM(23.999), '00:00');
  assert.equal(formatSunHM(-0.5), '23:30');
  assert.equal(formatSunHM(NaN), '--:--');
});

test('parseHM rejects impossible clock times', async () => {
  const { parseHM } = await load();
  assert.deepEqual(parseHM('09:30'), { h: 9, m: 30 });
  assert.equal(parseHM('24:00'), null);
  assert.equal(parseHM('09:60'), null);
});

test('computeLunarPhase returns physical illumination from 0 to 1', async () => {
  const { computeLunarPhase } = await load();
  const newMoon = computeLunarPhase({ startDate: '2000-01-06T12:00:00Z' });
  const fullMoon = computeLunarPhase({ startDate: '2000-01-20T18:00:00Z' });
  assert.ok(newMoon && fullMoon);
  assert.ok(newMoon.illumination >= 0 && newMoon.illumination < 0.1);
  assert.ok(fullMoon.illumination > 0.9 && fullMoon.illumination <= 1);
});
