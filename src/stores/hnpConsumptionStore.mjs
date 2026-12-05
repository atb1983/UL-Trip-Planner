/**
 * hnpConsumptionStore.mjs — the ONE owner of per-day HNP consumption state.
 * ============================================================================
 *
 * Persistence, and nothing else: whether each HNP item (meal, water, food,
 * electrolyte) was consumed on a given calendar day. One document keyed by
 * ISO date, so a 7-day trip stores 7 independent day entries.
 *
 * WHY ONE OWNER (AGENTS.md §4.3)
 * ------------------------------
 * Three surfaces read and write this — the Active Trip HNP panel, the compact
 * dashboard card, the full widget — and a second writer with its own key is how
 * the app ends up with two consumption logs that disagree about what the user
 * ate on day 3. Every read and every write goes through the functions below.
 *
 * THE KEY
 * -------
 * `td_hnp_consumption_state` — a NEW key, distinct from every `td_gear_*`
 * key owned by GearPackCore. Consumption data is boolean-per-item-per-day,
 * which GearPackCore's binary used/worn seams cannot carry (they are per-item
 * name, not per-day, and their shape is locked by `audit:gear-storage-ownership`).
 *
 *   {
   *     '2026-06-15': { 'Overnight Oats': true, 'Water Carry 2.8L': true },
   *     '2026-06-16': { 'Overnight Oats': false, 'Trail Mix': true },
   * }
   *
 * Stored under `td_` namespace. `resetOwned()` clears it at sign-out — a
 * sign-out must not leave another account's consumption log behind.
 *
 * SHAPE RULES
 * -----------
 * • Keys are ISO date strings (`YYYY-MM-DD`) — one per calendar day.
 * • Values are maps of item name → boolean (`true` = consumed).
 * • Item names are stored verbatim (the plan's row names already carry the
 *   disambiguating amount: `Water Carry 2.8L` vs `Water Carry 1.5L`).
 * • Reads normalise (trim) so ` Overnight Oats ` finds `Overnight Oats`.
 *
 * CHANGE CHANNEL
 * --------------
 * Every write dispatches `td:hnp-consumption-changed` (CustomEvent) so all
 * surfaces re-read from one announcement rather than each polling localStorage.
 * In-process subscribers are also supported for test harnesses without window.
 */

'use strict';

import { currentTripStamp, isForeignStamp } from './tripGate.mjs';

const STORAGE_KEY = 'td_hnp_consumption_state';
// WHICH TRIP THESE FLAGS WERE EATEN ON (create-trip gate, `src/stores/tripGate.mjs`).
//
// The document is day-keyed and says nothing about the trip it belongs to, so
// the ONLY thing keeping a previous trip's log out of a new one was the create
// path's key-clearing — and every path that skipped it (a restored tab, a
// server-hydrated draft, a trip finished and replaced without CREATE TRIP) read
// yesterday's ticks as today's. The stamp is written BESIDE the document on
// every write and compared on every read: a document stamped for another trip
// reads as empty, so the leak is unreadable rather than merely deleted.
//
// Absent stamp (a log written before this existed) = cannot say = used as
// always. Losing a user's log to a guess is worse than showing a stale one.
const TRIP_KEY = 'td_hnp_consumption_trip';
// WHEN IT WAS LOGGED (user request 2026-11-28: "if the user logs this, we should
// update the date time of this to when the user logged it, not when it is
// suggested"). A press is an act with its own time, and the timeline has to
// print that time beside the tick — so the time is stored NEXT TO the flag, by
// the same writer, under its own key:
//
//   { '2026-06-15': { 'advice-electrolyte-1795885200000-0': 1795886421000 } }
//
// Why a second key and not a second field in the day map: every reader of that
// map treats each value as a boolean (counts, "eaten today" lists, `=== true`
// checks), so a timestamp hidden in it would read as consumed everywhere it was
// not expected to. Same owner, same document lifetime — one module writes both.
// Absent for flags written before this existed: an old log simply prints the
// plan's suggestion, which is honest, because nobody recorded an act time.
const CONSUMED_AT_KEY = 'td_hnp_consumption_at';
const EVENT_NAME = 'td:hnp-consumption-changed';
/** Presses storage refused, waiting to be replayed (see `flushIntakeQueue`). */
const QUEUE_KEY = 'td_hnp_intake_queue';
const QUEUE_MAX = 200;

/** Resolve the storage backend: TripDialedStorage (namespaced, has .get/.set)
 *  preferred, raw localStorage fallback (has .getItem/.setItem), null when
 *  neither exists (Node/sandbox). Returns { kind, api }. */
function _storage() {
  if (typeof window === 'undefined') return null;
  if (window.TripDialedStorage) return { kind: 'tds', api: window.TripDialedStorage };
  if (window.localStorage) return { kind: 'ls', api: window.localStorage };
  return null;
}

function _storeGet(store, key) {
  if (!store) return null;
  if (store.kind === 'tds') return store.api.get(key);
  if (store.kind === 'ls') return store.api.getItem(key);
  return null;
}

function _storeSet(store, key, value) {
  if (!store) return false;
  try {
    if (store.kind === 'tds') store.api.set(key, value);
    else if (store.kind === 'ls') store.api.setItem(key, JSON.stringify(value || {}));
    return true;
  } catch (_) { return false; }
}

/** Write/remove a RAW string value (the trip stamp is not JSON: a quoted copy
 *  would never equal the stamp it was written from). */
function _storeSetRaw(store, key, value) {
  if (!store) return false;
  try {
    if (store.kind === 'tds') store.api.set(key, String(value));
    else if (store.kind === 'ls') store.api.setItem(key, String(value));
    return true;
  } catch (_) { return false; }
}

function _storeRemove(store, key) {
  if (!store) return false;
  try {
    if (store.kind === 'tds') {
      if (typeof store.api.remove === 'function') store.api.remove(key);
      else if (typeof store.api.removeItem === 'function') store.api.removeItem(key);
    } else if (store.kind === 'ls') {
      store.api.removeItem(key);
    }
    return true;
  } catch (_) { return false; }
}

/** The stamp the stored document was written under ('' when it carries none). */
function _storedTripStamp(store) {
  try {
    var raw = _storeGet(store, TRIP_KEY);
    return (raw === null || raw === undefined) ? '' : String(raw);
  } catch (_) { return ''; }
}

/**
 * Were these flags eaten on a DIFFERENT trip?
 *
 * Only a stamp that can be PROVED foreign refuses the document (see
 * `isForeignStamp`): a log from before the stamp existed, or a draft with no
 * creation time, reads exactly as it did.
 */
function _foreignDoc(store) {
  var stored = _storedTripStamp(store);
  if (!stored) return false;
  try { return isForeignStamp(stored, currentTripStamp()); } catch (_) { return false; }
}

/** The stamp to write beside a document: this trip's, or '' when there is no
 *  created trip to name (a dashboard mount, a harness). */
function _tripStampNow() {
  try { return currentTripStamp() || ''; } catch (_) { return ''; }
}

/** Read the full consumption document. Malformed/torn data reads as {} — a
 *  corrupt day must not wipe the whole trip's log. */
function _read() {
  var store = _storage();
  // A PREVIOUS TRIP'S LOG IS NOT THIS TRIP'S (create-trip gate). The bytes stay
  // on disk until this trip writes — the reader simply refuses to answer with
  // them, so no surface can paint them beside the new trip's plan.
  if (_foreignDoc(store)) return {};
  try {
    var raw = _storeGet(store, STORAGE_KEY);
    if (raw === null || raw === undefined) return {};
    var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    return {};
  } catch (_) { return {}; }
}

/** Write the full document and announce the change. Single writer — no
 *  surface writes localStorage directly. */
function _write(state) {
  var store = _storage();
  // Writing is where a foreign document is DROPPED (its days and their clocks
  // are one record): the new trip's first press replaces it rather than merging
  // onto it, and the stamp is re-written for the trip doing the writing.
  var foreign = false;
  try { foreign = _foreignDoc(store); } catch (_) { foreign = false; }
  if (foreign) {
    try { _storeSet(store, CONSUMED_AT_KEY, {}); } catch (_) { /* the flags matter more than the clocks */ }
  }
  if (!_storeSet(store, STORAGE_KEY, state || {})) return false;
  var stamp = _tripStampNow();
  if (stamp) _storeSetRaw(store, TRIP_KEY, stamp);
  _announce();
  return true;
}

var _subscribers = [];

function _announce() {
  // Cross-tab broadcast.
  try {
    if (typeof window !== 'undefined' &&
        typeof window.dispatchEvent === 'function' &&
        typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent(EVENT_NAME));
    }
  } catch (_) { /* sandbox without window events — readers re-read on mount */ }
  // In-process subscribers (tests, same-page modules).
  const subs = _subscribers.slice();
  for (var i = 0; i < subs.length; i++) {
    try { subs[i](); } catch (_) {}
  }
}

/** Trim a name; empty names are rejected by callers. */
function _normName(name) {
  return String(name || '').trim();
}

function _readAt() {
  var store = _storage();
  if (_foreignDoc(store)) return {};
  try {
    var raw = _storeGet(store, CONSUMED_AT_KEY);
    if (raw === null || raw === undefined) return {};
    var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    return {};
  } catch (_) { return {}; }
}

/** Record (or forget) the instant an item was logged. Best effort: losing the
 *  time must not lose the flag, which is the fact the log is about. */
function _stampConsumedAt(dateISO, itemName, atMs) {
  var day = String(dateISO || '');
  var name = _normName(itemName);
  if (!day || !name) return;
  try {
    var all = _readAt();
    var dayMap = (all[day] && typeof all[day] === 'object' && !Array.isArray(all[day])) ? all[day] : {};
    if (atMs > 0) dayMap[name] = Math.round(atMs);
    else delete dayMap[name];
    if (atMs > 0 || Object.keys(dayMap).length) all[day] = dayMap;
    else delete all[day];
    _storeSet(_storage(), CONSUMED_AT_KEY, all);
  } catch (_) { /* the flag is the record; the clock is a nicety */ }
}

/**
 * When an item was logged, in ms. `0` means "no time was recorded" — either it
 * was logged before this existed, or it is not logged at all. Callers must
 * treat 0 as "say nothing", never as the epoch.
 */
export function getConsumedAt(dateISO, itemName) {
  var day = String(dateISO || '');
  var name = _normName(itemName);
  if (!day || !name) return 0;
  var all = _readAt();
  var dayMap = all[day];
  if (!dayMap || typeof dayMap !== 'object') return 0;
  var at = Number(dayMap[name]);
  return isFinite(at) && at > 0 ? at : 0;
}

/** Read one day's consumption map. */
export function getConsumption(dateISO) {
  if (!dateISO) return {};
  var state = _read();
  var day = state[String(dateISO)];
  return (day && typeof day === 'object' && !Array.isArray(day)) ? day : {};
}

/**
 * Set one item's consumed flag for a day. Returns the stored boolean.
 *
 * `atMs` is when the act happened — a press that was queued while the device
 * refused storage is replayed later, and its record must carry the moment the
 * walker pressed, not the moment the disk accepted it. Omitted = now.
 */
export function setConsumption(dateISO, itemName, consumed, atMs) {
  if (!dateISO || !itemName) return undefined;
  var state = _read();
  var key = _normName(itemName);
  if (!(state[String(dateISO)] && typeof state[String(dateISO)] === 'object')) {
    state[String(dateISO)] = {};
  }
  var wasOn = state[String(dateISO)][key] === true;
  state[String(dateISO)][key] = consumed === true;
  // A REFUSED WRITE SAID SO: `undefined` means storage would not hold it (quota,
  // private window) — the caller queues the press instead of believing it was
  // recorded. Returning the value regardless is how a press could look logged
  // and be gone on the next read.
  if (!_write(state)) return undefined;
  // The press's own clock. A flag that was ALREADY on keeps its original time
  // (a re-press is the same act, not a second one); un-logging forgets it, which
  // is what makes an undo put the suggested time back on the row.
  var actMs = Number(atMs);
  if (consumed === true && !wasOn) _stampConsumedAt(dateISO, key, isFinite(actMs) && actMs > 0 ? actMs : Date.now());
  else if (consumed !== true) _stampConsumedAt(dateISO, key, 0);
  return state[String(dateISO)][key];
}

/** Toggle one item's consumed flag for a day. Returns the new boolean. */
export function toggleConsumption(dateISO, itemName) {
  if (!dateISO || !itemName) return undefined;
  var state = _read();
  var key = _normName(itemName);
  if (!(state[String(dateISO)] && typeof state[String(dateISO)] === 'object')) {
    state[String(dateISO)] = {};
  }
  var prev = state[String(dateISO)][key] === true;
  state[String(dateISO)][key] = !prev;
  if (!_write(state)) return undefined;
  // Every door to the flag stamps it: a toggle is the same act as a set, and a
  // surface that toggles must not be the one whose log prints a wrong time.
  if (state[String(dateISO)][key] === true && !prev) _stampConsumedAt(dateISO, key, Date.now());
  else if (state[String(dateISO)][key] !== true) _stampConsumedAt(dateISO, key, 0);
  return state[String(dateISO)][key];
}

/**
 * LOG ONE THING THE READER ATE OR DRANK — the ONE composer for a press.
 *
 * A press has always been two facts: the day's plan row is now complete (this
 * store's flag) and the day's intake log holds what went in
 * (`JournalService`). Surfaces were each writing their own half — the timeline's
 * advice row flipped the flag and never logged the drink, while a widget wrote
 * the log and the flag as two separate steps — so "what I drank today" depended
 * on which button was pressed (user request 2026-11-22: "make sure we update
 * the 1 source of truth place regarding logging water or food … i.e marking a
 * complete").
 *
 * opts:
 *   dateISO    the day (required)
 *   itemName   the plan row this press answers (required — it is the flag's key)
 *   consumed   the target state; omitted = toggle
 *   amountMl   what the row states, so the intake log counts it (water only)
 *   underName  the row's name in the intake log (defaults to itemName)
 *   source     the writing surface's own tag (defaults to `hnp`)
 *
 * Returns `{ consumed, amountMl }`: the flag as stored, and the millilitres the
 * log actually gained (0 when the row states no volume or the log is absent).
 */
/**
 * Apply ONE press, and say whether storage took it.
 *
 * `stored: false` means the device refused the write; the press still answers
 * with the state the reader asked for (`consumed`), and the caller queues it for
 * the replay — the reader is never told a press was lost at the moment of the
 * press.
 */
function _applyPress(op) {
  var day = String((op && op.dateISO) || '');
  var name = _normName(op && op.itemName);
  if (!day || !name) return null;
  var wasOn = getConsumption(day)[name] === true;
  var explicit = (op.consumed === true || op.consumed === false);
  var want = explicit ? op.consumed === true : !wasOn;
  // APPLY TWICE, COUNT ONCE: a replayed press states the state it wants, so a
  // press that finds it already there writes nothing — no second drink, no
  // second flag. A toggle (`consumed` omitted) is a live press and always moves.
  if (explicit && want === wasOn) return { consumed: wasOn, amountMl: 0, stored: true };
  // THE PRESS'S CLOCK, not the replay's: a queued press keeps the moment the
  // walker pressed it (`op.at`), so a late replay does not rewrite history.
  var pressAt = Number(op && op.at);
  var flag = setConsumption(day, name, want, isFinite(pressAt) && pressAt > 0 ? pressAt : undefined);
  if (flag === undefined) return { consumed: want, amountMl: 0, stored: false };
  var amountMl = Math.round(Number(op.amountMl) || 0);
  var logged = 0;
  if (amountMl > 0) {
    var J = (typeof window !== 'undefined') ? window.JournalService : null;
    var label = _normName(op.underName) || name;
    var source = _normName(op.source) || 'hnp';
    try {
      if (J && want && typeof J.appendIntake === 'function') {
        J.appendIntake({ kind: 'water', amountMl: amountMl, source: source, label: label });
        logged = amountMl;
      } else if (J && !want && typeof J.removeIntake === 'function') {
        // Removing a press takes back the drink it logged — one entry, so a
        // second press walks back a second press rather than the whole day.
        var taken = J.removeIntake({ kind: 'water', amountMl: amountMl, source: source, label: label, limit: 1 });
        // ONLY WHAT WAS ACTUALLY REMOVED (bug 2026-11-28): `removeIntake` matches
        // its label exactly, so a surface that names the drink differently takes
        // back nothing — and reporting -amountMl anyway told the toast and the
        // callers a number the intake list never lost.
        logged = (typeof taken === 'number') ? (taken > 0 ? -amountMl : 0) : -amountMl;
      }
    } catch (_) { logged = 0; }
  }
  return { consumed: flag === true, amountMl: logged, stored: true };
}

/**
 * Record the press so it can be replayed (bounded, newest kept).
 *
 * The queued press carries the TARGET state, not a toggle, which is what makes
 * the replay idempotent: applying it twice lands once.
 */
function _queuePush(op) {
  try {
    var list = _queueRead();
    list.push({
      dateISO: String(op.dateISO || ''),
      itemName: _normName(op.itemName),
      consumed: op.consumed === true,
      amountMl: Math.round(Number(op.amountMl) || 0),
      underName: _normName(op.underName),
      source: _normName(op.source),
      at: Date.now(),
    });
    return _queueWrite(list);
  } catch (_) { return false; }
}

function _queueRead() {
  try {
    var raw = _storeGet(_storage(), QUEUE_KEY);
    var list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? list : [];
  } catch (_) { return []; }
}

function _queueWrite(list) {
  var keep = Array.isArray(list) ? list.slice(-QUEUE_MAX) : [];
  return _storeSet(_storage(), QUEUE_KEY, keep);
}

/** Presses still waiting for the device to hold them. */
export function pendingIntakePresses() {
  return _queueRead().length;
}

/**
 * Replay the presses storage refused — on reconnect, and after any successful
 * write (user request 2026-11-22: "make intake logging survive an offline
 * press: queue it and replay when the connection returns").
 *
 * The log itself is DEVICE state (`JournalService` + this store both write local
 * storage), so connectivity never blocks a press; what can is storage — a full
 * quota, a private window, a WebView with persistence off. Those presses wait
 * here and are applied when the device can hold them again, instead of leaving
 * a tick on screen for a drink no surface can read back afterwards.
 *
 * Returns how many presses were applied.
 */
export function flushIntakeQueue() {
  var list = _queueRead();
  if (!list.length) return 0;
  var left = [];
  var applied = 0;
  for (var i = 0; i < list.length; i++) {
    var op = list[i];
    var res = op ? _applyPress({
      dateISO: op.dateISO, itemName: op.itemName, consumed: op.consumed,
      amountMl: op.amountMl, underName: op.underName, source: op.source,
      // The press time travels with the press (see `_queuePush`).
      at: op.at,
    }) : null;
    if (res && res.stored) applied++;
    else if (op) left.push(op);
  }
  _queueWrite(left);
  if (applied > 0) _announce();
  return applied;
}

/**
 * LOG ONE THING THE READER ATE OR DRANK — the ONE composer for a press.
 *
 * A press has always been two facts: the day's plan row is now complete (this
 * store's flag) and the day's intake log holds what went in
 * (`JournalService`). Surfaces were each writing their own half — the timeline's
 * advice row flipped the flag and never logged the drink, while a widget wrote
 * the log and the flag as two separate steps — so "what I drank today" depended
 * on which button was pressed (user request 2026-11-22: "make sure we update
 * the 1 source of truth place regarding logging water or food … i.e marking a
 * complete").
 *
 * opts:
 *   dateISO    the day (required)
 *   itemName   the plan row this press answers (required — it is the flag's key)
 *   consumed   the target state; omitted = toggle
 *   amountMl   what the row states, so the intake log counts it (water only)
 *   underName  the row's name in the intake log (defaults to itemName)
 *   source     the writing surface's own tag (defaults to `hnp`)
 *
 * Returns `{ consumed, amountMl }`: the state the reader asked for, and the
 * millilitres the log actually gained (0 when the row states no volume or the
 * log is absent). A press storage refused is queued, never dropped.
 */
export function logConsumption(opts) {
  var o = opts && typeof opts === 'object' ? opts : {};
  var res = _applyPress(o);
  if (!res) return null;
  if (!res.stored) {
    _queuePush({
      dateISO: o.dateISO, itemName: o.itemName, consumed: res.consumed === true,
      amountMl: o.amountMl, underName: o.underName, source: o.source,
    });
  } else if (pendingIntakePresses() > 0) {
    // A successful write is the cheapest moment to drain what was waiting: the
    // device just proved it can hold a press.
    try { flushIntakeQueue(); } catch (_) { /* the next one retries */ }
  }
  return { consumed: res.consumed, amountMl: res.amountMl };
}

/** Read the entire document (callers that need every day). */
export function getConsumptionState() {
  return _read();
}

/** Replace the entire document. Used by tests and migration. */
export function setConsumptionState(state) {
  _write(state || {});
  // The times belong to the flags they were written for: a document that was
  // replaced wholesale must not leave a timestamp for an item it no longer has.
  try { _storeSet(_storage(), CONSUMED_AT_KEY, {}); } catch (_) {}
  return state || {};
}

/**
 * RESET the whole document: a new trip starts with nothing eaten or drunk.
 *
 * The document is day-keyed, but every day in it belongs to the trip that was
 * being lived — today's log is TRIP state, not calendar state (user request:
 * "today's consumption should be reset if we create a new trip. it is trip
 * related"). This is the one write that removes data instead of merging it, and
 * it announces like every other, so an open Log tab repaints to zero rather than
 * showing the previous trip's day.
 */
export function resetConsumption() {
  _write({});
  // The act times belong to the trip being lived, exactly like the flags: a new
  // trip's first drink must not inherit yesterday's clock.
  try { _storeSet(_storage(), CONSUMED_AT_KEY, {}); } catch (_) {}
  // The stamp goes with them: the document it named no longer exists, and
  // leaving it would let a LATER empty document claim a trip it was never
  // written for.
  try { _storeRemove(_storage(), TRIP_KEY); } catch (_) {}
  return {};
}

/** Item names consumed on a day (for "eaten today" lists). */
export function getConsumedItems(dateISO) {
  var day = getConsumption(dateISO);
  var out = [];
  for (var k in day) {
    if (Object.prototype.hasOwnProperty.call(day, k) && day[k] === true) out.push(k);
  }
  return out;
}

/** Item names NOT consumed on a day (for "still to do" lists). */
export function getNotConsumedItems(dateISO) {
  var day = getConsumption(dateISO);
  var out = [];
  for (var k in day) {
    if (Object.prototype.hasOwnProperty.call(day, k) && day[k] !== true) out.push(k);
  }
  return out;
}

/** { consumed, total } for a day (for "X of Y items" chips). */
export function getConsumptionCount(dateISO) {
  var day = getConsumption(dateISO);
  var consumed = 0, total = 0;
  for (var k in day) {
    if (Object.prototype.hasOwnProperty.call(day, k)) {
      total++;
      if (day[k] === true) consumed++;
    }
  }
  return { consumed: consumed, total: total };
}

/** Subscribe to consumption changes (returns unsubscribe). */
export function subscribe(fn) {
  if (typeof fn !== 'function') return function () {};
  _subscribers.push(fn);
  return function () {
    var at = _subscribers.indexOf(fn);
    if (at !== -1) _subscribers.splice(at, 1);
  };
}

// Publish for CLASSIC-include consumers (this panel is one). ESM importers use
// the named exports above directly.
if (typeof window !== 'undefined') {
  window.hnpConsumptionStore = {
    getConsumption: getConsumption,
    getConsumedAt: getConsumedAt,
    setConsumption: setConsumption,
    toggleConsumption: toggleConsumption,
    getConsumptionState: getConsumptionState,
    setConsumptionState: setConsumptionState,
    getConsumedItems: getConsumedItems,
    getNotConsumedItems: getNotConsumedItems,
    getConsumptionCount: getConsumptionCount,
    logConsumption: logConsumption,
    flushIntakeQueue: flushIntakeQueue,
    pendingIntakePresses: pendingIntakePresses,
    resetConsumption: resetConsumption,
    subscribe: subscribe,
  };
  // The replay's trigger: a device that was offline when storage refused a press
  // drains the queue the moment the connection returns. Guarded once per page,
  // and best-effort — a host without `online` events simply replays on the next
  // successful press.
  try {
    if (typeof window.addEventListener === 'function' && !window.__hnpIntakeQueueWired) {
      window.__hnpIntakeQueueWired = true;
      window.addEventListener('online', function () {
        try { flushIntakeQueue(); } catch (_) {}
      });
    }
  } catch (_) { /* no event seam — the next press drains it */ }
}
