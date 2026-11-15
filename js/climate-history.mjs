/**
 * js/climate-history.mjs — the app's own 14-day temperature memory.
 * ===================================================================
 *
 * The effective-temperature engine biases the perceived temperature toward
 * cold after a cold fortnight (its `acclimationC` term). That needs a recent
 * mean the app can actually stand behind — OpenWeather 2.5 states no history,
 * so this module remembers what the app itself saw:
 *
 *   'weather' — the day mean of a LIVE forecast payload (WeatherService).
 *   'trip'    — the weather snapshot archived with a finished trip, whose
 *               `weather.days[]` rows are dated readings (HistoryPanel).
 *
 * Persistence: `td_climate_history` — JSON array of
 *   { d: 'YYYY-MM-DD', c: number, src: 'weather' | 'trip' }
 * newest last, ONE row per date, capped at MAX_DAYS. Malformed / missing / a
 * blocked storage → []. Same convention as `td_pressure_history`: direct
 * localStorage under a documented key owned by this module, with no second
 * reader or writer anywhere else.
 *
 * Honesty rules:
 *   - `recentMean()` answers null until MIN_SAMPLES distinct days inside the
 *     window exist. A two-day fragment is not an acclimatization claim.
 *   - Demo / mock payloads are never recorded (WeatherService guards this);
 *     plotting invented weather as the user's climate is the failure mode the
 *     whole `available` flag exists to prevent.
 *   - The mean is returned rounded to 0.1 °C and the sample count rides with
 *     it, so a surface can explain the number instead of asserting it.
 *
 * Exposed as ESM named exports AND as `window.ClimateHistory` (the classic
 * bridge the History panel calls, same pattern as BarometricTrend).
 */

'use strict';

var STORAGE_KEY = 'td_climate_history';
var MAX_DAYS = 60;
var WINDOW_DAYS = 14;
var MIN_SAMPLES = 7;
var DAY_MS = 86400000;

function _storage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch (_) { /* blocked storage */ }
  return null;
}

function _keyOf(ms) {
  var d = new Date(Number(ms));
  return isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}

function _msOf(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return NaN;
  return Date.parse(String(key) + 'T00:00:00Z');
}

/** Valid, date-sorted rows. Anything malformed is dropped, never repaired. */
function _read() {
  var store = _storage();
  if (!store) return [];
  var raw = null;
  try { raw = store.getItem(STORAGE_KEY); } catch (_) { return []; }
  if (!raw) return [];
  var arr;
  try { arr = JSON.parse(raw); } catch (_) { return []; }
  if (!Array.isArray(arr)) return [];
  var byDate = {};
  for (var i = 0; i < arr.length; i++) {
    var row = arr[i];
    if (!row || typeof row !== 'object') continue;
    var key = row.d;
    if (!isFinite(_msOf(key))) continue;
    var c = Number(row.c);
    if (!isFinite(c) || c < -90 || c > 60) continue;
    byDate[key] = { d: key, c: c, src: row.src === 'trip' ? 'trip' : 'weather' };
  }
  var out = [];
  for (var k in byDate) {
    if (Object.prototype.hasOwnProperty.call(byDate, k)) out.push(byDate[k]);
  }
  out.sort(function (a, b) { return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });
  return out;
}

function _write(rows) {
  var store = _storage();
  if (!store) return;
  try { store.setItem(STORAGE_KEY, JSON.stringify(rows)); } catch (_) { /* full / blocked */ }
}

/**
 * Remember one day's mean temperature. Re-stating a date REPLACES it (a
 * refreshed forecast for the same day is the same day), and only the newest
 * MAX_DAYS survive. Returns true when the reading was storable.
 */
function recordDailyMean(dateKey, tempC, source) {
  var key = String(dateKey || '');
  if (!isFinite(_msOf(key))) return false;
  var c = Number(tempC);
  if (!isFinite(c) || c < -90 || c > 60) return false;
  var src = source === 'trip' ? 'trip' : 'weather';
  var rows = _read();
  var replaced = false;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].d === key) {
      rows[i] = { d: key, c: c, src: src };
      replaced = true;
      break;
    }
  }
  if (!replaced) rows.push({ d: key, c: c, src: src });
  rows.sort(function (a, b) { return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });
  if (rows.length > MAX_DAYS) rows = rows.slice(rows.length - MAX_DAYS);
  _write(rows);
  return true;
}

/**
 * Ingest archived trip logs' weather snapshots. Each entry contributes the
 * days it actually states: `weather.days[]` rows are dated, and a snapshot
 * with only `current` lands on the trip's own timestamp. Bounded and
 * best-effort — a malformed entry contributes nothing. Returns the number of
 * days recorded.
 */
function ingestTripLogs(logs) {
  if (!Array.isArray(logs)) return 0;
  var recorded = 0;
  var limit = Math.min(logs.length, 200);
  for (var i = 0; i < limit; i++) {
    var log = logs[i];
    if (!log || typeof log !== 'object') continue;
    var wx = log.weather || (log.missionParams && log.missionParams.weather) || null;
    if (!wx || typeof wx !== 'object') continue;
    var days = Array.isArray(wx.days) ? wx.days : null;
    if (days) {
      for (var di = 0; di < days.length; di++) {
        var day = days[di];
        if (!day || typeof day !== 'object') continue;
        var ms = day.dt != null && isFinite(Number(day.dt)) ? Number(day.dt) * 1000
          : (day.date != null ? _msOf(day.date) : NaN);
        var key = _keyOf(ms);
        var lo = Number(day.actualLow != null ? day.actualLow : day.lo);
        var hi = Number(day.actualHigh != null ? day.actualHigh : day.hi);
        var mean = (isFinite(lo) && isFinite(hi)) ? (lo + hi) / 2
          : (day.temp != null && isFinite(Number(day.temp)) ? Number(day.temp) : null);
        if (key && mean != null && recordDailyMean(key, mean, 'trip')) recorded++;
      }
      continue;
    }
    var cur = (wx.current && typeof wx.current === 'object') ? wx.current : wx;
    var lo2 = Number(cur.lo != null ? cur.lo : cur.tempMin);
    var hi2 = Number(cur.hi != null ? cur.hi : cur.tempMax);
    var mean2 = (isFinite(lo2) && isFinite(hi2)) ? (lo2 + hi2) / 2
      : (isFinite(Number(cur.temp)) ? Number(cur.temp) : null);
    var at = log.timestamp || log.date || log.createdAt;
    var tripKey = at ? _keyOf(Date.parse(at)) : null;
    if (tripKey && mean2 != null && recordDailyMean(tripKey, mean2, 'trip')) recorded++;
  }
  return recorded;
}

/**
 * Mean of the recorded days inside the last `windowDays`, or null when fewer
 * than `minSamples` distinct days are known. `samples` and `windowDays` ride
 * with the answer so a surface can state the basis.
 */
function recentMean(nowMs, opts) {
  var now = Number(nowMs);
  if (!isFinite(now)) now = Date.now();
  var windowDays = (opts && Number(opts.windowDays) > 0) ? Number(opts.windowDays) : WINDOW_DAYS;
  var minSamples = (opts && Number(opts.minSamples) > 0) ? Number(opts.minSamples) : MIN_SAMPLES;
  var from = now - windowDays * DAY_MS;
  var rows = _read();
  var sum = 0, n = 0;
  for (var i = 0; i < rows.length; i++) {
    var ms = _msOf(rows[i].d);
    if (!isFinite(ms) || ms < from || ms > now + DAY_MS) continue;
    sum += rows[i].c;
    n++;
  }
  if (n < minSamples) return null;
  return {
    meanC: Math.round((sum / n) * 10) / 10,
    samples: n,
    windowDays: windowDays,
  };
}

function clearHistory() {
  _write([]);
}

var ClimateHistory = {
  STORAGE_KEY: STORAGE_KEY,
  WINDOW_DAYS: WINDOW_DAYS,
  MIN_SAMPLES: MIN_SAMPLES,
  MAX_DAYS: MAX_DAYS,
  recordDailyMean: recordDailyMean,
  ingestTripLogs: ingestTripLogs,
  recentMean: recentMean,
  clearHistory: clearHistory,
};

export {
  STORAGE_KEY,
  WINDOW_DAYS,
  MIN_SAMPLES,
  MAX_DAYS,
  recordDailyMean,
  ingestTripLogs,
  recentMean,
  clearHistory,
};

export default ClimateHistory;

if (typeof window !== 'undefined') {
  window.ClimateHistory = ClimateHistory;
}
