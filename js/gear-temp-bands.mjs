/**
 * gear-temp-bands.mjs — ONE source of truth for the gear temperature ranges.
 *
 * The ranges were previously written four times: `TEMPS` in GearKit, the band
 * list in fixtures/gear-optimizer-engine.json5, the optimizer's numeric floors,
 * and the edit dialog's picker. Adding a range meant editing all four, and a
 * mismatch silently dropped gear from the recommendations.
 *
 * This module owns the table. Any surface that needs "which range is this
 * temperature in?" or "what is this range called?" reads it here:
 *
 *   GearTempBands.bands()          the ranges, coldest → warmest
 *   GearTempBands.bandForTemp(19)  the key containing a temperature
 *   GearTempBands.labelFor(key)    the human label
 *   GearTempBands.save(list)       persist a user-edited table (validated)
 *   GearTempBands.reset()          back to the shipped table
 *
 * A saved table must be CONTIGUOUS and ASCENDING: no gaps (a temperature with
 * no range) and no overlaps (two answers for one reading). `validate()` reports
 * both with the range that breaks them, so the panel can name the row instead
 * of rejecting the save silently.
 *
 * The shipped table carries the 18–20 window and moves the hot band's floor to
 * 20 °C. Ranges are half-open, so 18 belongs to 18–20 and 20 to >20 — the same
 * boundaries GearKit's TEMPS and the optimizer fixture declare. A band with no
 * catalogue rows of its own borrows the nearest warmer rating (GearKit's
 * BAND_ROW_ALIAS), which is how 18–20 recommends the hot gear instead of
 * emptying the list.
 */

export var STORAGE_KEY = 'td_gear_temp_bands';

// key, label, min (inclusive °C), max (EXCLUSIVE, null = unbounded).
// Half-open is the only convention that lets two neighbouring ranges share a
// boundary without both claiming it: 15–18 is [15,18) and >18 starts at 18.
var DEFAULT_BANDS = [
  { key: 'lt0',        label: '<0°C',    min: null, max: 0 },
  { key: 'range0_2',   label: '0–2°C',   min: 0,    max: 2 },
  { key: 'range2_5',   label: '2–5°C',   min: 2,    max: 5 },
  { key: 'range5_8',   label: '5–8°C',   min: 5,    max: 8 },
  { key: 'range8_12',  label: '8–12°C',  min: 8,    max: 12 },
  { key: 'range12_15', label: '12–15°C', min: 12,   max: 15 },
  { key: 'range15_18', label: '15–18°C', min: 15,   max: 18 },
  { key: 'range18_20', label: '18–20°C', min: 18,   max: 20 },
  { key: 'gt18',       label: '>20°C',   min: 20,   max: null }
];

function clone(list) {
  return list.map(function (b) { return { key: b.key, label: b.label, min: b.min, max: b.max }; });
}

function store() {
  try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (_) { return null; }
}

/** A saved table, or the shipped one. A malformed save never wins. */
export function bands() {
  var s = store();
  if (!s) return clone(DEFAULT_BANDS);
  var raw = null;
  try { raw = s.getItem(STORAGE_KEY); } catch (_) { return clone(DEFAULT_BANDS); }
  if (!raw) return clone(DEFAULT_BANDS);
  var parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return clone(DEFAULT_BANDS); }
  if (!Array.isArray(parsed) || validate(parsed).ok !== true) return clone(DEFAULT_BANDS);
  return clone(parsed);
}

/**
 * Why a table cannot be used. `ok:false` names the first problem and the row it
 * belongs to, so the panel can point at it.
 */
export function validate(list) {
  if (!Array.isArray(list) || list.length === 0) return { ok: false, reason: 'empty', index: -1 };
  var prev = null;
  for (var i = 0; i < list.length; i++) {
    var b = list[i] || {};
    if (!b.key || typeof b.key !== 'string') return { ok: false, reason: 'key', index: i };
    if (b.min != null && typeof b.min !== 'number') return { ok: false, reason: 'min', index: i };
    if (b.max != null && typeof b.max !== 'number') return { ok: false, reason: 'max', index: i };
    if (b.min != null && b.max != null && b.max <= b.min) return { ok: false, reason: 'inverted', index: i };
    if (prev) {
      if (b.min == null) return { ok: false, reason: 'open-two-ends', index: i };
      if (prev.max == null) return { ok: false, reason: 'after-unbounded', index: i };
      if (b.min > prev.max) return { ok: false, reason: 'gap', index: i };
      if (b.min < prev.max) return { ok: false, reason: 'overlap', index: i };
    } else if (b.min != null) {
      return { ok: false, reason: 'coldest-open', index: i };
    }
    prev = b;
  }
  return { ok: true, reason: '', index: -1 };
}

/** The band key containing `temp`, through the same table every surface reads. */
export function bandForTemp(temp) {
  var t = Number(temp);
  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;
  if (isNaN(t)) return 'range5_8';
  var list = bands();
  for (var i = 0; i < list.length; i++) {
    var b = list[i];
    var lo = b.min == null ? -Infinity : b.min;
    var hi = b.max == null ? Infinity : b.max;
    if (t >= lo && t < hi) return b.key;
  }
  return list[list.length - 1].key;
}

export function labelFor(key) {
  var list = bands();
  for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].label;
  return '';
}

/** Persist a user table. Returns the validation result, so a bad edit is reported. */
export function save(list) {
  var v = validate(list);
  if (!v.ok) return v;
  var s = store();
  if (!s) return { ok: false, reason: 'no-storage', index: -1 };
  try { s.setItem(STORAGE_KEY, JSON.stringify(clone(list))); } catch (_) {
    return { ok: false, reason: 'write-failed', index: -1 };
  }
  return { ok: true, reason: '', index: -1 };
}

export function reset() {
  var s = store();
  try { if (s) s.removeItem(STORAGE_KEY); } catch (_) {}
  return bands();
}

export default { bands: bands, bandForTemp: bandForTemp, labelFor: labelFor, validate: validate, save: save, reset: reset, DEFAULT_BANDS: DEFAULT_BANDS, STORAGE_KEY: STORAGE_KEY };
