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

const STORAGE_KEY = 'td_hnp_consumption_state';
const EVENT_NAME = 'td:hnp-consumption-changed';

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

/** Read the full consumption document. Malformed/torn data reads as {} — a
 *  corrupt day must not wipe the whole trip's log. */
function _read() {
  var store = _storage();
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
  if (!_storeSet(store, STORAGE_KEY, state || {})) return false;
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

/** Read one day's consumption map. */
export function getConsumption(dateISO) {
  if (!dateISO) return {};
  var state = _read();
  var day = state[String(dateISO)];
  return (day && typeof day === 'object' && !Array.isArray(day)) ? day : {};
}

/** Set one item's consumed flag for a day. Returns the stored boolean. */
export function setConsumption(dateISO, itemName, consumed) {
  if (!dateISO || !itemName) return undefined;
  var state = _read();
  var key = _normName(itemName);
  if (!(state[String(dateISO)] && typeof state[String(dateISO)] === 'object')) {
    state[String(dateISO)] = {};
  }
  state[String(dateISO)][key] = consumed === true;
  _write(state);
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
  _write(state);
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
export function logConsumption(opts) {
  var o = opts && typeof opts === 'object' ? opts : {};
  var day = String(o.dateISO || '');
  var name = _normName(o.itemName);
  if (!day || !name) return null;
  var wasOn = getConsumption(day)[name] === true;
  var consumed = (o.consumed === undefined) ? !wasOn : o.consumed === true;
  var flag = setConsumption(day, name, consumed) === true;
  var amountMl = Math.round(Number(o.amountMl) || 0);
  var logged = 0;
  if (amountMl > 0) {
    var J = (typeof window !== 'undefined') ? window.JournalService : null;
    var label = _normName(o.underName) || name;
    var source = _normName(o.source) || 'hnp';
    try {
      if (J && consumed && typeof J.appendIntake === 'function') {
        J.appendIntake({ kind: 'water', amountMl: amountMl, source: source, label: label });
        logged = amountMl;
      } else if (J && !consumed && typeof J.removeIntake === 'function') {
        // Removing a press takes back the drink it logged — one entry, so a
        // second press walks back a second press rather than the whole day.
        J.removeIntake({ kind: 'water', amountMl: amountMl, source: source, label: label, limit: 1 });
        logged = -amountMl;
      }
    } catch (_) { logged = 0; }
  }
  return { consumed: flag, amountMl: logged };
}

/** Read the entire document (callers that need every day). */
export function getConsumptionState() {
  return _read();
}

/** Replace the entire document. Used by tests and migration. */
export function setConsumptionState(state) {
  _write(state || {});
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
    setConsumption: setConsumption,
    toggleConsumption: toggleConsumption,
    getConsumptionState: getConsumptionState,
    setConsumptionState: setConsumptionState,
    getConsumedItems: getConsumedItems,
    getNotConsumedItems: getNotConsumedItems,
    getConsumptionCount: getConsumptionCount,
    logConsumption: logConsumption,
    resetConsumption: resetConsumption,
    subscribe: subscribe,
  };
}
