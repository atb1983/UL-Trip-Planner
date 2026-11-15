/**
 * js/climate-history.tests.js — 14-day climate memory.
 *
 * Pins the contract the acclimatization term depends on: one row per date,
 * a bounded window, a minimum sample count, and an honest null until enough
 * of the user's own days are known.
 *
 * Run: node js/climate-history.tests.js
 */

'use strict';

const assert = require('assert');

// Minimal localStorage stand-in — the module only needs getItem/setItem.
function memoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    _dump() { return Array.from(map.entries()); },
  };
}

globalThis.localStorage = memoryStorage();

function fresh() {
  globalThis.localStorage = memoryStorage();
  delete require.cache[require.resolve('./climate-history.mjs')];
  return require('./climate-history.mjs');
}

const DAY = 86400000;
const NOW = Date.parse('2026-11-15T12:00:00Z');
const key = (offsetDays) => new Date(NOW + offsetDays * DAY).toISOString().slice(0, 10);

let passed = 0, failed = 0;
function t(name, fn) {
  try { fn(); passed++; }
  catch (e) { failed++; console.log('  ✗ ' + name + ' — ' + e.message); }
}

t('nothing recorded → no acclimatization claim', () => {
  const CH = fresh();
  assert.strictEqual(CH.recentMean(NOW), null);
});

t('a short fragment is not a claim — seven distinct days are', () => {
  const CH = fresh();
  for (let i = 1; i <= 6; i++) CH.recordDailyMean(key(-i), 4, 'weather');
  assert.strictEqual(CH.recentMean(NOW), null, 'six days must not answer');
  CH.recordDailyMean(key(-7), 4, 'weather');
  const r = CH.recentMean(NOW);
  assert.ok(r && r.meanC === 4, 'seven days answer their mean');
  assert.strictEqual(r.samples, 7);
  assert.strictEqual(r.windowDays, 14);
});

t('one row per date — a re-stated day replaces it, it does not double-count', () => {
  const CH = fresh();
  for (let i = 1; i <= 7; i++) CH.recordDailyMean(key(-i), 10, 'weather');
  CH.recordDailyMean(key(-1), 20, 'weather');
  const r = CH.recentMean(NOW);
  assert.strictEqual(r.samples, 7, 'still seven days');
  assert.strictEqual(r.meanC, 11.4, '(6×10 + 20)/7 = 11.4 (got ' + r.meanC + ')');
});

t('only days inside the window count', () => {
  const CH = fresh();
  for (let i = 1; i <= 7; i++) CH.recordDailyMean(key(-i), 12, 'weather');
  CH.recordDailyMean(key(-20), -20, 'weather');
  const r = CH.recentMean(NOW);
  assert.strictEqual(r.samples, 7, 'the day outside 14 is not averaged in');
  assert.strictEqual(r.meanC, 12);
});

t('malformed storage is read as empty, never as weather', () => {
  const CH = fresh();
  globalThis.localStorage.setItem(CH.STORAGE_KEY, '{not json');
  assert.strictEqual(CH.recentMean(NOW), null);
  globalThis.localStorage.setItem(CH.STORAGE_KEY, JSON.stringify([
    { d: 'junk', c: 12 }, { d: key(-1), c: 'NaN' }, { d: key(-2), c: 900 },
  ]));
  assert.strictEqual(CH.recentMean(NOW), null, 'invalid rows are dropped');
});

t('archived trip logs contribute their dated days', () => {
  const CH = fresh();
  const logs = [{
    timestamp: '2026-11-05T08:00:00Z',
    missionParams: {
      weather: {
        days: [
          { dt: Math.floor(Date.parse('2026-11-05T00:00:00Z') / 1000), actualLow: 2, actualHigh: 8 },
          { dt: Math.floor(Date.parse('2026-11-06T00:00:00Z') / 1000), actualLow: 4, actualHigh: 10 },
        ],
      },
    },
  }, {
    timestamp: '2026-11-07T09:00:00Z',
    weather: { current: { temp: 6, lo: 3, hi: 9 } },
  }];
  const n = CH.ingestTripLogs(logs);
  assert.strictEqual(n, 3, 'two dated days + one current snapshot');
  const rows = JSON.parse(globalThis.localStorage.getItem(CH.STORAGE_KEY));
  assert.deepStrictEqual(rows.map((r) => r.d), ['2026-11-05', '2026-11-06', '2026-11-07']);
  assert.deepStrictEqual(rows.map((r) => r.c), [5, 7, 6]);
  assert.ok(rows.every((r) => r.src === 'trip'));
});

t('ingest refuses junk input instead of throwing', () => {
  const CH = fresh();
  CH.ingestTripLogs(null);
  CH.ingestTripLogs([null, 'x', { weather: 'nope' }, { weather: { current: {} } }]);
  assert.strictEqual(CH.recentMean(NOW), null);
});

t('a live forecast mean is recorded and survives re-reads', () => {
  const CH = fresh();
  assert.strictEqual(CH.recordDailyMean(key(0), 14.5, 'weather'), true);
  assert.strictEqual(CH.recordDailyMean(key(0), 'x'), false, 'an unusable reading is refused');
  const rows = JSON.parse(globalThis.localStorage.getItem(CH.STORAGE_KEY));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].c, 14.5);
  assert.strictEqual(rows[0].src, 'weather');
});

t('the store is capped, newest kept', () => {
  const CH = fresh();
  for (let i = 0; i < CH.MAX_DAYS + 10; i++) CH.recordDailyMean(key(-i), 5, 'weather');
  const rows = JSON.parse(globalThis.localStorage.getItem(CH.STORAGE_KEY));
  assert.strictEqual(rows.length, CH.MAX_DAYS);
  assert.strictEqual(rows[rows.length - 1].d, key(0));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
