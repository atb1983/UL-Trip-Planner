/**
 * GearTempBands.mjs — THE gear temperature-band table.
 *
 * One table, one vocabulary. Every surface that grades, labels or filters gear
 * by temperature reads this module's rows — directly when it can import,
 * otherwise through a block generated from it by
 * `scripts/build-temp-bands.mjs`. `npm run audit:temp-bands` fails when a
 * mirror drifts and when a band label is written by hand anywhere else.
 *
 * ── Windows ──────────────────────────────────────────────────────────────
 * `min` is INCLUSIVE. `max` is inclusive too unless `maxExclusive` says
 * otherwise, which is how the table states today's behaviour exactly:
 *
 *   lt0        < 0 °C          (max 0, exclusive)
 *   range0_2   0–2 °C
 *   range2_5   2–5 °C
 *   range5_8   5–8 °C
 *   range8_12  8–12 °C
 *   range12_15 12–15 °C
 *   range15_18 15–18 °C
 *   range18_20 18–20 °C        (max 20, exclusive — 20 starts the hot band)
 *   gt18       20 °C and above
 *
 * The KEYS are stable identifiers carried by stored gear and saved plans, not
 * a statement about the window; the window lives in `min`/`max` and the label
 * states the degrees the band covers. Flipping a shared boundary (to integer
 * windows such as 2–4) is a table edit plus a re-render, not a hunt through
 * nine call sites.
 *
 * ── Enabled ──────────────────────────────────────────────────────────────
 * The ENGINE never disables a band: a trip at 5 °C needs that band's kit
 * whether or not the user hides the chip. `enabled` is a DISPLAY preference —
 * it hides a band from pickers/filters, and every list helper returns the flag
 * so a caller can show the state. Defaults: every band enabled. The stored
 * override lists the DISABLED keys under
 * `tripdialed.storage.v1.gear.bands.disabled`, so a band added later arrives
 * enabled.
 */

/** Storage key owning the user's per-band display preference (disabled keys). */
export var STORAGE_KEY = 'tripdialed.storage.v1.gear.bands.disabled';

/** The canonical table, coldest → warmest. */
export var BANDS = [
  { key: 'lt0',        label: '<0°C',    min: null, max: 0,  maxExclusive: true,  icon: '🏔️', color: '#fca5a5', tone: 'extreme-cold', description: 'Sub-zero deep winter conditions requiring full thermal insulation, wind barrier, and four-season camp gear.' },
  { key: 'range0_2',   label: '0–2°C',   min: 0,    max: 2,  maxExclusive: false, icon: '🧊', color: '#d8b4fe', tone: 'freezing',     description: 'Near-freezing mountain conditions requiring high-loft static insulation and freeze-protected hydration.' },
  { key: 'range2_5',   label: '2–5°C',   min: 2,    max: 5,  maxExclusive: false, icon: '❄️', color: '#c4b5fd', tone: 'cold',         description: 'Cold conditions requiring moisture-wicking base layers, active grid fleece, and weather-resistant outer shells.' },
  { key: 'range5_8',   label: '5–8°C',   min: 5,    max: 8,  maxExclusive: false, icon: '🥶', color: '#a5b4fc', tone: 'chilly',       description: 'Chilly conditions requiring warm merino socks, light fleece gloves, and packable wind protection.' },
  { key: 'range8_12',  label: '8–12°C',  min: 8,    max: 12, maxExclusive: false, icon: '🌤️', color: '#67e8f9', tone: 'mild-cool',    description: 'Mild cool conditions; comfortable active layer and lightweight packable shell for variable mountain weather.' },
  { key: 'range12_15', label: '12–15°C', min: 12,   max: 15, maxExclusive: false, icon: '🍃', color: '#5eead4', tone: 'mild',         description: 'Ideal hiking weather; light sun hoody or synthetic t-shirt with optional windshirt for ridge exposure.' },
  { key: 'range15_18', label: '15–18°C', min: 15,   max: 18, maxExclusive: false, icon: '☀️', color: '#fcd34d', tone: 'warm',         description: 'Warm conditions; breathable shorts, sun protection, light footwear, and increased hydration allowance.' },
  { key: 'range18_20', label: '18–20°C', min: 18,   max: 20, maxExclusive: true,  icon: '🌞', color: '#f59e0b', tone: 'warm',         description: 'Warm, sun-exposed conditions: breathable layers and sun protection, without the full-heat allowance.' },
  { key: 'gt18',       label: '>20°C',   min: 20,   max: null, maxExclusive: false, icon: '🔥', color: '#fb923c', tone: 'hot',        description: 'Hot summer conditions; maximum ventilation, active UV protection, insect defense, and comprehensive hydration.' }
];

/** Older spellings of a band key, folded at lookup (stored gear, saved plans). */
export var LEGACY_KEYS = {
  range_lt0: 'lt0',
  range_gt18: 'gt18',
  cold: 'lt0',
  cool: 'range0_2',
  moderate: 'range5_8',
  mild: 'range8_12',
  warm: 'range15_18',
  hot: 'gt18'
};

function clone(list) {
  return list.map(function (b) {
    return { key: b.key, label: b.label, min: b.min, max: b.max, maxExclusive: b.maxExclusive === true, icon: b.icon, color: b.color, tone: b.tone, description: b.description };
  });
}

function storage() {
  try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (_) { return null; }
}

/** Every band, coldest → warmest, as a copy (callers cannot mutate the table). */
export function bands() { return clone(BANDS); }

/** The engine view: the same rows, window included. */
export var TEMPS = BANDS.map(function (b) {
  return { key: b.key, label: b.label, icon: b.icon, color: b.color, min: b.min, max: b.max, maxExclusive: b.maxExclusive === true };
});

export function normalizeKey(key) {
  var k = String(key == null ? '' : key).trim().toLowerCase();
  if (LEGACY_KEYS[k]) return LEGACY_KEYS[k];
  for (var i = 0; i < BANDS.length; i++) if (BANDS[i].key === k) return k;
  return 'any';
}

export function byKey(key) {
  var k = normalizeKey(key);
  for (var i = 0; i < BANDS.length; i++) if (BANDS[i].key === k) return BANDS[i];
  return null;
}

export function labelFor(key) {
  var b = byKey(key);
  return b ? b.label : '';
}

export function iconFor(key) {
  var b = byKey(key);
  return b ? b.icon : '';
}

/** True when `t` falls inside `band` under the window the table states. */
function inWindow(band, t) {
  var lo = band.min == null ? -Infinity : band.min;
  var hi = band.max == null ? Infinity : band.max;
  if (t < lo) return false;
  return band.maxExclusive ? t < hi : t <= hi;
}

/**
 * The band containing `temp`. A blank/absent reading is missing data, not zero
 * degrees, so it answers the mild default (the answer every consumer already
 * had).
 */
export function bandForTemp(temp) {
  var t = Number(temp);
  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;
  if (isNaN(t)) return 'range5_8';
  for (var i = 0; i < BANDS.length; i++) if (inWindow(BANDS[i], t)) return BANDS[i].key;
  return BANDS[BANDS.length - 1].key;
}

function disabledSet() {
  var s = storage();
  if (!s) return {};
  var raw = null;
  try { raw = s.getItem(STORAGE_KEY); } catch (_) { return {}; }
  if (!raw) return {};
  var parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return {}; }
  var out = {};
  if (Array.isArray(parsed)) {
    for (var i = 0; i < parsed.length; i++) {
      var k = normalizeKey(parsed[i]);
      if (k !== 'any') out[k] = true;
    }
  }
  return out;
}

/** Is this band shown in the pickers/filters that honour the preference? */
export function isEnabled(key) {
  var k = normalizeKey(key);
  if (!byKey(k)) return false;
  return !disabledSet()[k];
}

/**
 * Turn a band's display on/off. Returns the canonical key (or '' when the key
 * is unknown), so a caller cannot silently persist a typo.
 */
export function setEnabled(key, enabled) {
  var k = normalizeKey(key);
  if (!byKey(k)) return '';
  var s = storage();
  if (!s) return k;
  var off = disabledSet();
  if (enabled === false) off[k] = true; else delete off[k];
  var keys = Object.keys(off);
  try {
    if (keys.length) s.setItem(STORAGE_KEY, JSON.stringify(keys));
    else s.removeItem(STORAGE_KEY);
  } catch (_) {}
  return k;
}

/** Every band with its display flag — what a picker renders. */
export function bandList() {
  var off = disabledSet();
  return clone(BANDS).map(function (b) {
    b.enabled = !off[b.key];
    return b;
  });
}

/** The bands a picker/filter should OFFER (enabled ones, in canonical order). */
export function enabledBands() { return bandList().filter(function (b) { return b.enabled; }); }

/** The bands the user hid from pickers — shown in the config surface. */
export function disabledBands() { return bandList().filter(function (b) { return !b.enabled; }); }

/** Drop the display preference (all bands visible again). */
export function resetEnabled() {
  var s = storage();
  try { if (s) s.removeItem(STORAGE_KEY); } catch (_) {}
  return bandList();
}

/** A degree inside the window, for a manual-weather pick. */
function representativeTemp(b) {
  if (b.min == null) return -1;
  if (b.max == null) return b.min + 1;
  var last = b.maxExclusive ? b.max - 1 : b.max;
  return Math.floor((b.min + last) / 2);
}

/** `MANUAL_TEMP_BUCKETS` view: key → { label, temp } (manual weather picker). */
export function manualTempBuckets() {
  var out = {};
  for (var i = 0; i < BANDS.length; i++) {
    var b = BANDS[i];
    out[b.key] = { label: b.label, temp: representativeTemp(b) };
  }
  return out;
}

/**
 * `THRESHOLDS` view: upper bound + label, coldest → warmest, for consumers
 * that resolve with `temp <= max`. An exclusive window is stated as a bound
 * just under `max`, so the degree that starts the next band never borrows this
 * label.
 */
export function thresholds() {
  return BANDS.map(function (b) {
    if (b.max == null) return { max: 99, label: b.label };
    return { max: b.maxExclusive ? b.max - 1e-6 : b.max, label: b.label };
  });
}

/**
 * `UNIFIED_TEMP_RANGES` view: the picker rows, warmest first (the order the
 * closet chips and the optimizer filters already use), with `enabled` stated.
 * `any` leads and is never hidden by a band preference.
 */
export function unifiedTempRanges() {
  var list = bandList().slice().reverse();
  var out = [{ val: 'any', label: 'ANY TEMP (default)', i: '🌡️', enabled: true }];
  for (var i = 0; i < list.length; i++) {
    out.push({ val: list[i].key, label: list[i].label, i: list[i].icon, enabled: list[i].enabled });
  }
  return out;
}

/** `TEMP_LABELS` view: '❄️ 2–5°C' keyed by canonical key and legacy spelling. */
export function tempLabels() {
  var out = {};
  for (var i = 0; i < BANDS.length; i++) out[BANDS[i].key] = BANDS[i].icon + ' ' + BANDS[i].label;
  for (var k in LEGACY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(LEGACY_KEYS, k) && out[LEGACY_KEYS[k]]) out[k] = out[LEGACY_KEYS[k]];
  }
  return out;
}

/**
 * A saved table is only usable when it is contiguous and ascending: no gap (a
 * temperature with no band) and no overlap (two answers for one reading).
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
      var prevLast = prev.maxExclusive === true ? prev.max - 1 : prev.max;
      if (b.min > prevLast + 1) return { ok: false, reason: 'gap', index: i };
      if (b.min <= prevLast) return { ok: false, reason: 'overlap', index: i };
    } else if (b.min != null) {
      return { ok: false, reason: 'coldest-open', index: i };
    }
    prev = b;
  }
  return { ok: true, reason: '', index: -1 };
}

export default {
  STORAGE_KEY: STORAGE_KEY,
  BANDS: BANDS,
  TEMPS: TEMPS,
  LEGACY_KEYS: LEGACY_KEYS,
  bands: bands,
  byKey: byKey,
  normalizeKey: normalizeKey,
  bandForTemp: bandForTemp,
  labelFor: labelFor,
  iconFor: iconFor,
  isEnabled: isEnabled,
  setEnabled: setEnabled,
  bandList: bandList,
  enabledBands: enabledBands,
  disabledBands: disabledBands,
  resetEnabled: resetEnabled,
  manualTempBuckets: manualTempBuckets,
  thresholds: thresholds,
  unifiedTempRanges: unifiedTempRanges,
  tempLabels: tempLabels,
  validate: validate
};
