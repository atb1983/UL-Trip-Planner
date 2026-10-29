/**
 * hnpConsumptionStore.tests.js — per-day HNP consumption state.
 * ============================================================================
 *
 * Pins the storage contract: read/write round-trip, toggle, multi-day
 * independence, malformed-data recovery, and the change channel.
 *
 * Run: node src/stores/hnpConsumptionStore.tests.js
 */

'use strict';

const assert = require('node:assert');

// ── Mock localStorage (TripDialedStorage absent → raw localStorage path) ───
const memory = {};
globalThis.window = {
  CustomEvent: function (type) { this.type = type; },
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null; },
    setItem(k, v) { memory[k] = String(v); },
    removeItem(k) { delete memory[k]; },
  },
};

(async () => {
  const S = await import('./hnpConsumptionStore.mjs');

  // ── Round-trip: set then read ──
  assert.strictEqual(S.setConsumption('2026-06-15', 'Overnight Oats', true), true, 'set returns stored boolean');
  assert.strictEqual(S.setConsumption('2026-06-15', 'Trail Mix', false), false, 'set returns false boolean');
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), { 'Overnight Oats': true, 'Trail Mix': false }, 'day map round-trips');

  // ── Empty day reads as {} ──
  assert.deepStrictEqual(S.getConsumption('2026-06-14'), {}, 'unset day reads empty');
  assert.deepStrictEqual(S.getConsumption(''), {}, 'empty dateISO reads empty');
  assert.deepStrictEqual(S.getConsumption(null), {}, 'null dateISO reads empty');

  // ── Toggle ──
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  assert.strictEqual(S.toggleConsumption('2026-06-15', 'Overnight Oats'), true, 'toggle empty→true');
  assert.strictEqual(S.toggleConsumption('2026-06-15', 'Overnight Oats'), false, 'toggle true→false');
  assert.strictEqual(S.toggleConsumption('2026-06-15', 'Overnight Oats'), true, 'toggle false→true');
  assert.strictEqual(S.toggleConsumption('2026-06-15', 'Water Carry 2.8L'), true, 'toggle new item starts true');
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), {
    'Overnight Oats': true,
    'Water Carry 2.8L': true,
  }, 'toggle accumulates items');

  // ── Multi-day independence ──
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  S.setConsumption('2026-06-15', 'Overnight Oats', true);
  S.setConsumption('2026-06-16', 'Overnight Oats', false);
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), { 'Overnight Oats': true }, 'day 1 keeps its own value');
  assert.deepStrictEqual(S.getConsumption('2026-06-16'), { 'Overnight Oats': false }, 'day 2 keeps its own value');
  assert.deepStrictEqual(S.getConsumption('2026-06-17'), {}, 'day 3 (untouched) reads empty');

  // ── Normalised reads (trim) ──
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  S.setConsumption('2026-06-15', '  Trail Mix  ', false);
  assert.strictEqual(S.getConsumption('2026-06-15')['Trail Mix'], false, 'trimmed lookup finds stored key');
  assert.strictEqual(S.getConsumption('2026-06-15')['  Trail Mix  '], undefined, 'raw padded name does not match');

  // ── Consumed / not-consumed lists ──
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  S.setConsumption('2026-06-15', 'Overnight Oats', true);
  S.setConsumption('2026-06-15', 'Trail Mix', false);
  S.setConsumption('2026-06-15', 'Water Carry 2.8L', true);
  assert.deepStrictEqual(S.getConsumedItems('2026-06-15').sort(), ['Overnight Oats', 'Water Carry 2.8L'], 'consumed list');
  assert.deepStrictEqual(S.getNotConsumedItems('2026-06-15'), ['Trail Mix'], 'not-consumed list');

  // ── Count chip ──
  assert.deepStrictEqual(S.getConsumptionCount('2026-06-15'), { consumed: 2, total: 3 }, 'count chip');
  assert.deepStrictEqual(S.getConsumptionCount('2026-06-14'), { consumed: 0, total: 0 }, 'empty day count');

  // ── Replace whole document ──
  S.setConsumptionState({ '2026-06-15': { 'Only Item': true } });
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), { 'Only Item': true }, 'replace keeps only new day');
  assert.deepStrictEqual(S.getConsumption('2026-06-16'), {}, 'replace drops old days');

  // ── Reset (a new trip starts with nothing logged) ──
  S.setConsumptionState({ '2026-06-15': { 'Overnight Oats': true }, '2026-06-16': { 'Trail Mix': true } });
  S.resetConsumption();
  assert.deepStrictEqual(S.getConsumptionState(), {}, 'reset clears every day');
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), {}, 'and the day reads empty');
  assert.strictEqual(S.getConsumptionCount('2026-06-15').total, 0, 'no row survives the reset');

  // ── Malformed data recovery ──
  memory['td_hnp_consumption_state'] = 'not json at all';
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), {}, 'corrupt JSON reads as empty');

  memory['td_hnp_consumption_state'] = JSON.stringify([1, 2, 3]);
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), {}, 'array document reads as empty');

  memory['td_hnp_consumption_state'] = JSON.stringify({ '2026-06-15': 'not a map' });
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), {}, 'non-map day reads as empty');

  // ── Change channel: CustomEvent ──
  var events = [];
  window.dispatchEvent = function (ev) { events.push(ev); return true; };
  S.setConsumption('2026-06-15', 'Overnight Oats', true);
  assert.strictEqual(events.length, 1, 'one CustomEvent dispatched');
  assert.strictEqual(events[0].type, 'td:hnp-consumption-changed', 'event name correct');

  // ── Change channel: in-process subscribers ──
  var calls = 0;
  var unsub = S.subscribe(function () { calls++; });
  S.setConsumption('2026-06-15', 'Trail Mix', true);
  assert.strictEqual(calls, 1, 'subscriber called once');
  unsub();
  S.setConsumption('2026-06-15', 'Trail Mix', false);
  assert.strictEqual(calls, 1, 'unsubscribed subscriber not called again');

  // ── Null/empty names rejected ──
  assert.strictEqual(S.setConsumption('2026-06-15', '', true), undefined, 'empty name rejected');
  assert.strictEqual(S.setConsumption('2026-06-15', null, true), undefined, 'null name rejected');
  assert.strictEqual(S.toggleConsumption('2026-06-15', '', true), undefined, 'toggle empty name rejected');
  assert.strictEqual(S.setConsumption('', 'Oats', true), undefined, 'empty dateISO rejected');

  console.log('hnpConsumptionStore.tests.js: all assertions passed');
})();
