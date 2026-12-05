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

  // ── The ONE composer: a press sets the day's flag AND logs the intake ──
  // User request 2026-11-22: the timeline's advice row flipped the COMPLETE flag
  // only, while a widget wrote the log and the flag as two separate steps — so
  // "what I drank today" depended on which button was pressed.
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  var journal = {
    entries: [],
    appendIntake: function (e) { journal.entries.push(e); return e; },
    removeIntake: function (c) { journal.removed = c; journal.entries.pop(); return 1; },
  };
  window.JournalService = journal;
  var first = S.logConsumption({
    dateISO: '2026-06-15', itemName: 'advice-water-1-200', amountMl: 200,
    underName: 'Drink 200 ml', source: 'activeTripTimeline',
  });
  assert.deepStrictEqual(first, { consumed: true, amountMl: 200 },
    'one press completes the row and logs the drink');
  assert.strictEqual(S.getConsumption('2026-06-15')['advice-water-1-200'], true,
    'the day states the row complete');
  assert.deepStrictEqual(journal.entries[0], {
    kind: 'water', amountMl: 200, source: 'activeTripTimeline', label: 'Drink 200 ml',
  }, 'and the intake entry carries its row and its surface');

  var second = S.logConsumption({
    dateISO: '2026-06-15', itemName: 'advice-water-1-200', amountMl: 200,
    underName: 'Drink 200 ml', source: 'activeTripTimeline',
  });
  assert.strictEqual(second.consumed, false, 'a second press takes the row back');
  assert.strictEqual(second.amountMl, -200, 'and the drink it logged');
  assert.strictEqual(journal.removed.label, 'Drink 200 ml', 'scoped to the row it named');

  // ── Applied twice, counted once (the replay's own guarantee) ──
  var onceRes = S.logConsumption({
    dateISO: '2026-06-15', itemName: 'advice-water-9-500', consumed: true, amountMl: 500,
    underName: 'Drink 500 ml', source: 'activeTripTimeline',
  });
  assert.strictEqual(onceRes.amountMl, 500, 'the first explicit press logs its drink');
  var beforeReplay = journal.entries.length;
  var replay = S.logConsumption({
    dateISO: '2026-06-15', itemName: 'advice-water-9-500', consumed: true, amountMl: 500,
    underName: 'Drink 500 ml', source: 'activeTripTimeline',
  });
  assert.strictEqual(replay.amountMl, 0, 'a press already in its target state writes no second drink');
  assert.strictEqual(journal.entries.length, beforeReplay, 'and the log is untouched');

  // ── A REFUSED WRITE IS QUEUED, NOT LOST (user request 2026-11-22) ──
  // The log is device state, so connectivity never blocks a press; what can is
  // storage itself. A press storage refuses waits in `td_hnp_intake_queue` and
  // is replayed when the device can hold it again.
  var realSetItem = window.localStorage.setItem;
  var refuse = true;
  window.localStorage.setItem = function (k, v) {
    if (refuse && String(k) === 'td_hnp_consumption_state') throw new Error('quota');
    return realSetItem.call(window.localStorage, k, v);
  };
  var queued = S.logConsumption({
    dateISO: '2026-06-16', itemName: 'advice-water-2-300', consumed: true, amountMl: 300,
    underName: 'Drink 300 ml', source: 'nearbyTrails',
  });
  assert.deepStrictEqual(queued, { consumed: true, amountMl: 0 },
    'the press still answers with the state the reader asked for');
  assert.strictEqual(S.pendingIntakePresses(), 1, 'and the press waits for the device to hold it');
  assert.strictEqual(S.getConsumption('2026-06-16')['advice-water-2-300'], undefined,
    'nothing was claimed as stored');

  refuse = false;
  assert.strictEqual(S.flushIntakeQueue(), 1, 'the replay applies it when storage works again');
  assert.strictEqual(S.getConsumption('2026-06-16')['advice-water-2-300'], true, 'the flag lands');
  assert.strictEqual(S.pendingIntakePresses(), 0, 'and the queue is drained');
  assert.strictEqual(S.flushIntakeQueue(), 0, 'a second flush has nothing left to do');
  assert.strictEqual(S.getConsumption('2026-06-16')['advice-water-2-300'], true,
    'and replaying twice cannot un-set it');
  window.localStorage.setItem = realSetItem;

  var noVolume = S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-electrolyte-1-0' });
  assert.deepStrictEqual(noVolume, { consumed: true, amountMl: 0 },
    'a row with no volume is a complete-or-not fact, not a drink');
  assert.strictEqual(S.logConsumption({ dateISO: '', itemName: 'x' }), null, 'no day, no write');
  delete window.JournalService;


  // ── When it was logged ──
  // The plan suggests a time; the reader acts at another one. The timeline
  // prints the ACT's clock (user request 2026-11-28), so the store has to keep
  // it beside the flag — and forget it when the flag is taken back.
  memory['td_hnp_consumption_state'] = null;
  delete memory['td_hnp_consumption_state'];
  delete memory['td_hnp_consumption_at'];
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-2-0'), 0, 'nothing logged reads as no time, not the epoch');
  var beforeLog = Date.now();
  S.setConsumption('2026-06-15', 'advice-2-0', true);
  var stamped = S.getConsumedAt('2026-06-15', 'advice-2-0');
  assert.ok(stamped >= beforeLog && stamped <= Date.now(), 'logging records the moment it happened');
  var firstStamp = stamped;
  S.setConsumption('2026-06-15', 'advice-2-0', true);
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-2-0'), firstStamp,
    'a re-press of the same flag is the same act, not a second one');
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-other-0'), 0,
    'another item has no time of its own');
  S.setConsumption('2026-06-15', 'advice-2-0', false);
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-2-0'), 0,
    'un-logging forgets it, which is what puts the suggested time back on the row');
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), { 'advice-2-0': false },
    'and the flag itself is untouched by the time bookkeeping');
  assert.strictEqual(S.toggleConsumption('2026-06-15', 'advice-2-0'), true, 'toggling on again works');
  assert.ok(S.getConsumedAt('2026-06-15', 'advice-2-0') > 0, 'and stamps the new act');
  S.resetConsumption();
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-2-0'), 0,
    'a new trip starts with no act times, exactly like no flags');
  memory['td_hnp_consumption_at'] = '{not json';
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-2-0'), 0,
    'a torn time document reads as no time instead of throwing');
  delete memory['td_hnp_consumption_at'];
  assert.strictEqual(S.getConsumedAt('', 'x'), 0, 'no day, no time');
  assert.strictEqual(typeof S.getConsumedAt, 'function', 'the seam is exported for the timeline');


  // ── The undo must name what the press named ──
  // `removeIntake` matches a label exactly. Two surfaces naming the same drink
  // differently is how an untick leaves the water in the day's total, so this
  // pins the fact the renderer has to respect.
  (function () {
    var log = [];
    window.JournalService = {
      appendIntake: function (o) { log.push(o); },
      // Faithful to `JournalService.removeIntake`: label-exact, and `limit`
      // bounds the sweep so one press takes back one entry.
      removeIntake: function (c) {
        var limit = Math.round(Number(c.limit)) || 0;
        var removed = 0;
        log = log.filter(function (e) {
          var match = e.kind === c.kind && e.label === c.label && e.amountMl === c.amountMl;
          if (!match) return true;
          if (limit > 0 && removed >= limit) return true;
          removed++;
          return false;
        });
        return removed;
      },
    };
    memory['td_hnp_consumption_state'] = null;
    delete memory['td_hnp_consumption_state'];
    var press = S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-water-9-300', amountMl: 300, underName: 'Toma 300 ml de agua', source: 'activeTripTimeline' });
    assert.deepStrictEqual(press, { consumed: true, amountMl: 300 }, 'the press logs the drink');
    var undoTyped = S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-water-9-300', amountMl: 300, underName: 'Recomendado · Toma 300 ml de agua', source: 'activeTripTimeline' });
    assert.strictEqual(undoTyped.consumed, false, 'a differently-named undo still clears the flag');
    assert.strictEqual(undoTyped.amountMl, 0, 'but takes back no water it could not name — the reason both ends must share one string');
    assert.strictEqual(log.length, 1, 'and the drink is still in the day\u2019s intake');
    S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-water-9-300', amountMl: 300, underName: 'Toma 300 ml de agua', source: 'activeTripTimeline' });
    assert.strictEqual(log.length, 2, 'logging it again is a second drink');
    var undo = S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-water-9-300', amountMl: 300, underName: 'Toma 300 ml de agua', source: 'activeTripTimeline' });
    assert.strictEqual(undo.amountMl, -300, 'the same-named undo takes back exactly one drink');
    assert.strictEqual(log.length, 1, 'one entry, not the whole day');
    delete window.JournalService;
  })();


  // ── A queued press keeps ITS OWN moment ──
  // Storage refused the write, so the press waited; replaying it later must
  // record the moment the walker pressed, not the moment the disk recovered.
  (function () {
    memory['td_hnp_consumption_state'] = null;
    delete memory['td_hnp_consumption_state'];
    delete memory['td_hnp_consumption_at'];
    delete memory['td_hnp_intake_queue'];
    var realSet = window.localStorage.setItem;
    var refuse = true;
    window.localStorage.setItem = function (k, v) {
      if (refuse && k === 'td_hnp_consumption_state') throw new Error('quota');
      return realSet.call(window.localStorage, k, v);
    };
    S.logConsumption({ dateISO: '2026-06-15', itemName: 'advice-water-4-250' });
    var queued = JSON.parse(memory['td_hnp_intake_queue'] || '[]');
    assert.strictEqual(queued.length, 1, 'the press waited in the queue');
    assert.ok(Number(queued[0].at) > 0, 'and it recorded when it was pressed');
    refuse = false;
    var pressedAt = Number(queued[0].at);
    S.flushIntakeQueue();
    window.localStorage.setItem = realSet;
    var stampedAt = S.getConsumedAt('2026-06-15', 'advice-water-4-250');
    assert.ok(Math.abs(stampedAt - pressedAt) < 2000,
      'the replay stamps the PRESS, not the replay (got ' + (stampedAt - pressedAt) + 'ms apart)');
    delete memory['td_hnp_intake_queue'];
  })();

  // ── Replacing the whole document forgets the times too ──
  S.setConsumption('2026-06-15', 'advice-9-0', true);
  assert.ok(S.getConsumedAt('2026-06-15', 'advice-9-0') > 0, 'a flag has its moment');
  S.setConsumptionState({ '2026-06-15': { 'other': true } });
  assert.strictEqual(S.getConsumedAt('2026-06-15', 'advice-9-0'), 0,
    'an item the replacement document does not carry keeps no act time');
  assert.deepStrictEqual(S.getConsumption('2026-06-15'), { other: true }, 'and the document is exactly what was given');

  // ── Null/empty names rejected ──
  assert.strictEqual(S.setConsumption('2026-06-15', '', true), undefined, 'empty name rejected');
  assert.strictEqual(S.setConsumption('2026-06-15', null, true), undefined, 'null name rejected');
  assert.strictEqual(S.toggleConsumption('2026-06-15', '', true), undefined, 'toggle empty name rejected');
  assert.strictEqual(S.setConsumption('', 'Oats', true), undefined, 'empty dateISO rejected');

  // ── A PREVIOUS TRIP'S LOG IS NOT THIS TRIP'S (create-trip gate) ──
  // The document is day-keyed and used to name no trip, so the only thing
  // keeping a finished trip's ticks out of the next one was the CREATE TRIP
  // path's key-clearing: a restored tab, a server-hydrated draft or a trip
  // replaced without pressing CREATE TRIP read yesterday's flags as today's.
  (function () {
    var A = '2026-06-15T09:00:00.000Z';
    var B = '2026-06-20T09:00:00.000Z';
    function draft(createdAt) {
      return JSON.stringify({ created: true, createdAt: createdAt, startDate: '2026-06-16T08:00', origin: 'Sierra', destination: 'Whitney' });
    }
    function clearAll() {
      delete memory['td_hnp_consumption_state'];
      delete memory['td_hnp_consumption_at'];
      delete memory['td_hnp_consumption_trip'];
    }

    clearAll();
    memory['td_shell_designer_draft'] = draft(A);
    S.setConsumption('2026-06-16', 'Water Carry 2.8L', true);
    assert.deepStrictEqual(S.getConsumption('2026-06-16'), { 'Water Carry 2.8L': true },
      'the trip that logged it reads its own day');
    assert.strictEqual(memory['td_hnp_consumption_trip'], A + '|2026-06-16T08:00|Sierra|Whitney',
      'and the document names the trip that wrote it');

    // A new trip on the SAME calendar day: fresh log, no inheritance.
    memory['td_shell_designer_draft'] = draft(B);
    assert.deepStrictEqual(S.getConsumption('2026-06-16'), {},
      'a new trip does not inherit the previous trip\u2019s ticks');
    assert.strictEqual(S.getConsumedAt('2026-06-16', 'Water Carry 2.8L'), 0, 'nor their clocks');
    assert.strictEqual(S.getConsumptionCount('2026-06-16').consumed, 0, 'and the counts read zero');

    S.setConsumption('2026-06-16', 'Trail Mix', true);
    assert.deepStrictEqual(JSON.parse(memory['td_hnp_consumption_state'])['2026-06-16'], { 'Trail Mix': true },
      'the new trip\u2019s first press replaces the old document instead of merging onto it');
    assert.strictEqual(memory['td_hnp_consumption_trip'], B + '|2026-06-16T08:00|Sierra|Whitney',
      'and the stamp now names the new trip');

    // Cannot say is not a verdict: an unstamped log (written before this
    // existed) is used exactly as it always was.
    clearAll();
    memory['td_hnp_consumption_state'] = JSON.stringify({ '2026-06-16': { 'Overnight Oats': true } });
    assert.deepStrictEqual(S.getConsumption('2026-06-16'), { 'Overnight Oats': true },
      'an unstamped log is not a guess\u2019s casualty');

    // …and with no created trip at all, the stamp cannot prove anything.
    clearAll();
    delete memory['td_shell_designer_draft'];
    memory['td_hnp_consumption_trip'] = A + '|2026-06-16T08:00|Sierra|Whitney';
    memory['td_hnp_consumption_state'] = JSON.stringify({ '2026-06-16': { 'Trail Mix': true } });
    assert.deepStrictEqual(S.getConsumption('2026-06-16'), { 'Trail Mix': true },
      'with no trip loaded the log is readable (a dashboard mount names no trip to refuse)');

    // Reset forgets the trip as well as the document.
    memory['td_shell_designer_draft'] = draft(A);
    S.setConsumption('2026-06-16', 'Trail Mix', true);
    assert.ok(memory['td_hnp_consumption_trip'], 'a stamped document');
    S.resetConsumption();
    assert.strictEqual(memory['td_hnp_consumption_trip'], undefined, 'reset forgets the trip too');
    clearAll();
    delete memory['td_shell_designer_draft'];
  })();

  console.log('hnpConsumptionStore.tests.js: all assertions passed');
})();
