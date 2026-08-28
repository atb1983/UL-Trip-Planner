/**
 * js/barometric-trend.mjs — Barometric pressure trend engine (PR-TF.7).
 * =========================================================================
 * Canonical pressure-history + trend logic for the Alpine Conditions widget
 * (replaces the single static hPa pill with a time-series sparkline and a
 * trend/storm signal). Pure, unit-tested, no DOM assumptions.
 *
 * Persistence: `td_pressure_history` — a JSON array of samples
 *   { t: epochMs, hpa: number, source?: string } (newest LAST), capped at
 *   MAX_SAMPLES (96). Malformed / missing → []. Same convention as the
 *   other `td_*` client keys (camp-checklist, waypoint check-ins): direct
 *   localStorage with a documented, versioned key. Versioned via the
 *   TripDialedStorage convention when the storage helper is present, with a
 *   direct localStorage fallback.
 *
 * Trend classification (meteorologically conservative):
 *   - stormRisk:   Δ3h ≤ −2.5 hPa or Δ6h ≤ −4.0 hPa (classic fast-fall
 *                  approach-of-low signal; advisory only — the app has no
 *                  barometric altimeter, samples come from conditions
 *                  checks, so this flags *consistency*, never predicts).
 *   - direction:   rising-fast (Δ3h ≥ +2.5), rising (≥ +0.8), steady,
 *                  dropping (≤ −0.8), dropping-fast (≤ −2.5)
 *
 * Exposed as ESM named exports AND as `window.BarometricTrend` (classic
 * bridge, same pattern as CampChecklist / CoordFormatter / PaceEngine).
 */

'use strict';

var STORAGE_KEY = 'td_pressure_history';
var MAX_SAMPLES = 96;
// Skip near-identical samples within this window — prevents slider / mount
// churn from polluting the history with flat duplicates.
var DEDUPE_MS = 2 * 60 * 60 * 1000;
var DEDUPE_HPA = 0.5;
var HOUR_MS = 60 * 60 * 1000;

function _read() {
  var raw = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(STORAGE_KEY);
    }
  } catch (_) { /* ignore */ }
  if (!raw) return [];
  try {
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i];
      if (s && typeof s.t === 'number' && typeof s.hpa === 'number' &&
          isFinite(s.t) && isFinite(s.hpa)) {
        out.push({ t: s.t, hpa: s.hpa, source: s.source || undefined });
      }
    }
    return out;
  } catch (_) {
    return [];
  }
}

function _write(arr) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
    }
  } catch (_) { /* storage full / unavailable — history is best-effort */ }
}

/**
 * Append a pressure sample. Dedupes near-identical recent samples (same
 * value within DEDUPE_MS), caps the history, oldest-first order preserved.
 * Returns the new sample count (0 when rejected).
 */
function recordSample(hpa, opts) {
  if (typeof hpa !== 'number' || !isFinite(hpa)) return 0;
  opts = opts || {};
  var now = (typeof opts.t === 'number' && isFinite(opts.t)) ? opts.t : Date.now();
  var arr = _read();
  var last = arr.length ? arr[arr.length - 1] : null;
  if (last && (now - last.t) < DEDUPE_MS && Math.abs(hpa - last.hpa) < DEDUPE_HPA) {
    // Same reading as the most recent sample — update timestamp, keep
    // freshness without duplicating.
    last.t = now;
    if (opts.source) last.source = opts.source;
    _write(arr);
    return arr.length;
  }
  var sample = { t: now, hpa: hpa };
  if (opts.source) sample.source = opts.source;
  arr.push(sample);
  if (arr.length > MAX_SAMPLES) {
    arr = arr.slice(arr.length - MAX_SAMPLES);
  }
  _write(arr);
  return arr.length;
}

/** Returns the parsed history (newest last). Never throws. */
function getSamples() {
  return _read();
}

/** Wipes the pressure history (used by tests + a reset affordance). */
function clearSamples() {
  _write([]);
}

/**
 * Delta over a window: nearest sample at-or-before `now - windowMs`,
 * compared against the newest sample. Returns null when the history is too
 * short / sparse to cover the window.
 */
function _deltaOver(samples, now, windowMs) {
  if (!samples || samples.length < 2) return null;
  var newest = samples[samples.length - 1];
  var cutoff = now - windowMs;
  var base = null;
  for (var i = samples.length - 2; i >= 0; i--) {
    if (samples[i].t <= cutoff) {
      base = samples[i];
      break;
    }
  }
  if (!base) return null;
  return newest.hpa - base.hpa;
}

/**
 * Classify the trend from a sample list (newest last).
 * Returns { delta1h, delta3h, delta6h, direction, stormRisk, label }.
 * deltas are null when the history doesn't span the window.
 */
function trendOf(samples) {
  var now = Date.now();
  var d1 = _deltaOver(samples, now, HOUR_MS);
  var d3 = _deltaOver(samples, now, 3 * HOUR_MS);
  var d6 = _deltaOver(samples, now, 6 * HOUR_MS);

  var direction = 'steady';
  if (d3 != null) {
    if (d3 >= 2.5) direction = 'rising-fast';
    else if (d3 >= 0.8) direction = 'rising';
    else if (d3 <= -2.5) direction = 'dropping-fast';
    else if (d3 <= -0.8) direction = 'dropping';
  } else if (d1 != null) {
    if (d1 >= 1.5) direction = 'rising';
    else if (d1 <= -1.5) direction = 'dropping';
  }

  var stormRisk = (d3 != null && d3 <= -2.5) || (d6 != null && d6 <= -4.0);

  var label = '';
  switch (direction) {
    case 'rising-fast': label = 'Rising fast'; break;
    case 'rising': label = 'Rising'; break;
    case 'steady': label = 'Steady'; break;
    case 'dropping': label = 'Dropping'; break;
    case 'dropping-fast': label = 'Dropping fast'; break;
  }
  if (stormRisk) label = label ? label + ' · storm signal' : 'Storm signal';

  return {
    delta1h: d1 != null ? round1(d1) : null,
    delta3h: d3 != null ? round1(d3) : null,
    delta6h: d6 != null ? round1(d6) : null,
    direction: direction,
    stormRisk: !!stormRisk,
    label: label
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/**
 * Minimal SVG sparkline (pure string builder — caller injects into trusted
 * markup; values are numbers, never user text). Returns an <svg> element
 * string with a polyline + min/max baseline gridline. Degrades to a flat
 * line for <2 samples.
 */
function sparklineSvg(samples, opts) {
  opts = opts || {};
  var w = opts.width || 120;
  var h = opts.height || 30;
  var pad = 3;
  var stroke = opts.stroke || '#38bdf8';
  var fill = opts.fill || 'rgba(56,189,248,0.18)';
  var samplesArr = Array.isArray(samples) ? samples : [];
  if (samplesArr.length < 2) {
    return '<svg class="ac-trend-svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true">'
      + '<line x1="' + pad + '" y1="' + (h / 2) + '" x2="' + (w - pad) + '" y2="' + (h / 2) + '" stroke="' + stroke + '" stroke-width="1.5" stroke-dasharray="3 3" opacity="0.5"/></svg>';
  }
  var min = Infinity, max = -Infinity;
  for (var i = 0; i < samplesArr.length; i++) {
    var v = samplesArr[i].hpa;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  var span = (max - min) || 1;
  var pts = [];
  for (var j = 0; j < samplesArr.length; j++) {
    var x = pad + (j / (samplesArr.length - 1)) * (w - 2 * pad);
    var y = pad + (1 - (samplesArr[j].hpa - min) / span) * (h - 2 * pad);
    pts.push(x.toFixed(1) + ',' + y.toFixed(1));
  }
  var poly = pts.join(' ');
  var midY = pad + (1 - ((min + max) / 2 - min) / span) * (h - 2 * pad);
  return '<svg class="ac-trend-svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true">'
    + '<line x1="' + pad + '" y1="' + midY.toFixed(1) + '" x2="' + (w - pad) + '" y2="' + midY.toFixed(1) + '" stroke="rgba(148,163,184,0.35)" stroke-width="1" stroke-dasharray="2 3"/>'
    + '<polyline points="' + poly + '" fill="none" stroke="' + stroke + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<polygon points="' + poly + ' ' + (w - pad) + ',' + (h - pad) + ' ' + pad + ',' + (h - pad) + '" fill="' + fill + '" stroke="none"/>'
    + '</svg>';
}

var BarometricTrend = {
  STORAGE_KEY: STORAGE_KEY,
  MAX_SAMPLES: MAX_SAMPLES,
  recordSample: recordSample,
  getSamples: getSamples,
  clearSamples: clearSamples,
  trendOf: trendOf,
  sparklineSvg: sparklineSvg
};

if (typeof window !== 'undefined' && typeof window !== 'undefined') {
  window.BarometricTrend = BarometricTrend;
}

export {
  BarometricTrend,
  recordSample,
  getSamples,
  clearSamples,
  trendOf,
  sparklineSvg
};
