/**
 * js/gps-mock-prefs.mjs — the developer GPS simulator's own settings, persisted.
 * =========================================================================
 * The footer's GPS popover lets a developer point the app at a simulated fix
 * (`Mock`) and walk/run/cycle it around. Those choices lived only in
 * `window.__tdGpsState`, so every reload put the source back on `Device` and the
 * simulated position back to nothing — the same trip had to be re-seeded each
 * time (user request 2026-11-29: "persist options"). This module is the ONE
 * owner of that store, so the popover, and any future surface, read and write
 * the same validated shape.
 *
 * Versioned key: `td_gps_mock_v1`. A malformed row is never fatal — every field
 * falls back on its own, and an "enabled" mock with no usable fix reads back as
 * DISABLED, because a mock source with no position would leave the app claiming
 * a simulated fix it cannot place.
 *
 * Exposed as ESM named exports AND `window.GpsMockPrefs` (the same classic
 * bridge `js/gps-trail.mjs` uses, so the shell's chrome can call it).
 */

'use strict';

var STORAGE_KEY = 'td_gps_mock_v1';
var DEV_OPEN_KEY = 'td_gps_dev_open';
var MOVEMENTS = ['none', 'walk', 'run', 'cycle'];
var DEFAULT_ACCURACY_M = 12;

function _store(storage) {
  if (storage && typeof storage.getItem === 'function') return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (_) { /* private mode → no store */ }
  return null;
}

function _finite(value) {
  var n = Number(value);
  return (typeof value !== 'undefined' && value !== null && value !== '' && isFinite(n)) ? n : null;
}

/** A latitude/longitude pair, or nulls — never a half-set position. */
function _coords(lat, lon) {
  var la = _finite(lat);
  var lo = _finite(lon);
  if (la === null || lo === null) return { lat: null, lon: null };
  if (la < -90 || la > 90 || lo < -180 || lo > 180) return { lat: null, lon: null };
  return { lat: la, lon: lo };
}

function _accuracy(value) {
  var a = _finite(value);
  if (a === null || a <= 0) return DEFAULT_ACCURACY_M;
  return a;
}

function normalize(raw) {
  var src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  var pos = _coords(src.lat, src.lon);
  var movement = MOVEMENTS.indexOf(String(src.movement || 'none')) !== -1
    ? String(src.movement || 'none')
    : 'none';
  return {
    // A simulated source is only a source when it has somewhere to point.
    enabled: src.enabled === true && pos.lat !== null && pos.lon !== null,
    movement: movement,
    lat: pos.lat,
    lon: pos.lon,
    accuracyM: _accuracy(src.accuracyM)
  };
}

/** The stored simulator settings, validated. Always an object, never a throw. */
function read(storage) {
  var st = _store(storage);
  if (!st) return normalize(null);
  var raw = null;
  try { raw = st.getItem(STORAGE_KEY); } catch (_) { return normalize(null); }
  if (!raw) return normalize(null);
  try { return normalize(JSON.parse(raw)); } catch (_) { return normalize(null); }
}

/** Store the simulator settings. Returns what was written (the normalized row).
 *  `mock` first, the store optional — the caller that names a store is the
 *  test, not the shell. */
function write(mock, storage) {
  var row = normalize(mock);
  var st = _store(storage);
  if (!st) return row;
  try { st.setItem(STORAGE_KEY, JSON.stringify(row)); } catch (_) { /* quota — the session keeps its state */ }
  return row;
}

/** Whether the developer-tools disclosure was left open. */
function readDevOpen(storage) {
  var st = _store(storage);
  if (!st) return false;
  try { return st.getItem(DEV_OPEN_KEY) === '1'; } catch (_) { return false; }
}

function writeDevOpen(open, storage) {
  var st = _store(storage);
  if (!st) return;
  try { st.setItem(DEV_OPEN_KEY, open ? '1' : '0'); } catch (_) { /* quota */ }
}

export { STORAGE_KEY, DEV_OPEN_KEY, MOVEMENTS, DEFAULT_ACCURACY_M, normalize, read, write, readDevOpen, writeDevOpen };

if (typeof window !== 'undefined') {
  window.GpsMockPrefs = {
    STORAGE_KEY: STORAGE_KEY,
    DEV_OPEN_KEY: DEV_OPEN_KEY,
    MOVEMENTS: MOVEMENTS,
    normalize: normalize,
    read: read,
    write: write,
    readDevOpen: readDevOpen,
    writeDevOpen: writeDevOpen
  };
}
