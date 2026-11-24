/**
 * gear-temp-bands.mjs — GENERATED browser bridge to the one band table.
 *
 * Edit `src/services/GearTempBands.mjs` (with `scripts/build-temp-bands.mjs`),
 * never this file. It exists because classic includes cannot `import`; the
 * table below is rendered from the canonical module.
 */
export var STORAGE_KEY = "tripdialed.storage.v1.gear.bands.disabled";

export var DEFAULT_BANDS = [
  {"key":"lt0","label":"<0°C","min":null,"max":0,"maxExclusive":true,"icon":"🏔️","color":"#fca5a5"},
  {"key":"range0_2","label":"0–2°C","min":0,"max":2,"maxExclusive":false,"icon":"🧊","color":"#d8b4fe"},
  {"key":"range2_5","label":"2–5°C","min":2,"max":5,"maxExclusive":false,"icon":"❄️","color":"#c4b5fd"},
  {"key":"range5_8","label":"5–8°C","min":5,"max":8,"maxExclusive":false,"icon":"🥶","color":"#a5b4fc"},
  {"key":"range8_12","label":"8–12°C","min":8,"max":12,"maxExclusive":false,"icon":"🌤️","color":"#67e8f9"},
  {"key":"range12_15","label":"12–15°C","min":12,"max":15,"maxExclusive":false,"icon":"🍃","color":"#5eead4"},
  {"key":"range15_18","label":"15–18°C","min":15,"max":18,"maxExclusive":false,"icon":"☀️","color":"#fcd34d"},
  {"key":"range18_20","label":"18–20°C","min":18,"max":20,"maxExclusive":true,"icon":"🌞","color":"#f59e0b"},
  {"key":"gt18","label":">20°C","min":20,"max":null,"maxExclusive":false,"icon":"🔥","color":"#fb923c"}
];

export var LEGACY_KEYS = {
  "range_lt0": "lt0",
  "range_gt18": "gt18",
  "cold": "lt0",
  "cool": "range0_2",
  "moderate": "range5_8",
  "mild": "range8_12",
  "warm": "range15_18",
  "hot": "gt18"
};

export function bands() { return DEFAULT_BANDS.map(function (b) { return Object.assign({}, b); }); }

export function normalizeKey(key) {
  var k = String(key == null ? '' : key).trim().toLowerCase();
  if (LEGACY_KEYS[k]) return LEGACY_KEYS[k];
  for (var i = 0; i < DEFAULT_BANDS.length; i++) if (DEFAULT_BANDS[i].key === k) return k;
  return 'any';
}

export function bandForTemp(temp) {
  var t = Number(temp);
  if (temp == null || (typeof temp === 'string' && temp.trim() === '')) t = NaN;
  if (isNaN(t)) return 'range5_8';
  for (var i = 0; i < DEFAULT_BANDS.length; i++) {
    var b = DEFAULT_BANDS[i];
    var lo = b.min == null ? -Infinity : b.min;
    var hi = b.max == null ? Infinity : b.max;
    if (t < lo) continue;
    if (b.maxExclusive ? t < hi : t <= hi) return b.key;
  }
  return DEFAULT_BANDS[DEFAULT_BANDS.length - 1].key;
}

export function labelFor(key) {
  var k = normalizeKey(key);
  for (var i = 0; i < DEFAULT_BANDS.length; i++) if (DEFAULT_BANDS[i].key === k) return DEFAULT_BANDS[i].label;
  return '';
}

function _store() {
  try { return (typeof localStorage !== 'undefined') ? localStorage : null; } catch (_) { return null; }
}

function _disabled() {
  var s = _store();
  if (!s) return {};
  var raw = null;
  try { raw = s.getItem(STORAGE_KEY); } catch (_) { return {}; }
  if (!raw) return {};
  var parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return {}; }
  var out = {};
  if (Array.isArray(parsed)) for (var i = 0; i < parsed.length; i++) {
    var k = normalizeKey(parsed[i]);
    if (k !== 'any') out[k] = true;
  }
  return out;
}

export function isEnabled(key) { return !_disabled()[normalizeKey(key)]; }

export function setEnabled(key, enabled) {
  var k = normalizeKey(key);
  var s = _store();
  if (!s) return k;
  var off = _disabled();
  if (enabled === false) off[k] = true; else delete off[k];
  var keys = Object.keys(off);
  try {
    if (keys.length) s.setItem(STORAGE_KEY, JSON.stringify(keys));
    else s.removeItem(STORAGE_KEY);
  } catch (_) {}
  return k;
}

export function bandList() {
  var off = _disabled();
  return bands().map(function (b) { b.enabled = !off[b.key]; return b; });
}

export function enabledBands() { return bandList().filter(function (b) { return b.enabled; }); }

export default { STORAGE_KEY: STORAGE_KEY, bands: bands, bandForTemp: bandForTemp, labelFor: labelFor, isEnabled: isEnabled, setEnabled: setEnabled, bandList: bandList, enabledBands: enabledBands, LEGACY_KEYS: LEGACY_KEYS };
