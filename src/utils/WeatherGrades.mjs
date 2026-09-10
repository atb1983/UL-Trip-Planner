/**
 * WeatherGrades — canonical color grading for weather metrics.
 *
 * Single source of truth for wind, rain, humidity, and temperature
 * color thresholds used across the designer env card, Active Trip
 * conditions, Pitch widgets, and Forecast telemetry.
 *
 * Thresholds match the inspector.mjs env-card palette (the most
 * recent, user-reviewed grading). Consumers that previously
 * re-implemented inline grading should migrate here.
 *
 * Two output formats:
 *   - hexColor(metric)  → raw hex string for inline styles / CSS vars
 *   - gradeClass(metric) → CSS class suffix (e.g. 'wx-calm', 'wx-strong')
 *
 * Temperature delegates to GearKit.tempColorForDisplay for the
 * canonical hex palette; gradeClass uses the ForecastWidget class
 * set (freezing/cold/mild/warm/hot/warn/severe/extreme).
 *
 * Exposed on `window.WeatherGrades` for classic-include consumers
 * and as named ESM exports for module consumers.
 */

/* ── Wind (km/h) ──────────────────────────────────────────────── */
function windColor(w) {
  if (typeof w !== 'number' || !isFinite(w)) return null;
  if (w < 12) return '#6ee7b7';   // green  — calm
  if (w < 25) return '#fcd34d';   // amber  — moderate
  if (w < 40) return '#fb923c';   // orange — strong
  return '#f87171';                // red    — extreme
}

function windGrade(w) {
  if (typeof w !== 'number' || !isFinite(w)) return '';
  if (w < 12) return 'wx-calm';
  if (w < 25) return 'wx-moderate';
  if (w < 40) return 'wx-strong';
  return 'wx-extreme';
}

/* ── Rain (probability %) ─────────────────────────────────────── */
function rainColor(r) {
  if (typeof r !== 'number' || !isFinite(r)) return null;
  if (r <= 10) return '#93c5fd';   // light blue — low chance
  if (r < 30)  return '#60a5fa';   // blue       — possible
  if (r < 60)  return '#38bdf8';   // sky blue   — likely
  return '#2563eb';                 // deep blue  — heavy
}

function rainGrade(r) {
  if (typeof r !== 'number' || !isFinite(r)) return '';
  if (r <= 10) return 'wx-low';
  if (r < 30)  return 'wx-possible';
  if (r < 60)  return 'wx-likely';
  return 'wx-heavy';
}

/* ── Humidity (%) ─────────────────────────────────────────────── */
function humidityColor(h) {
  if (typeof h !== 'number' || !isFinite(h)) return null;
  return h > 80 ? '#38bdf8' : '#7dd3fc';
}

function humidityGrade(h) {
  if (typeof h !== 'number' || !isFinite(h)) return '';
  return h > 80 ? 'wx-humid' : '';
}

/* ── Temperature (°C) ─────────────────────────────────────────── */
function tempColor(t) {
  if (typeof t !== 'number' || !isFinite(t)) return null;
  if (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.tempColorForDisplay === 'function') {
    return window.GearKit.tempColorForDisplay(t);
  }
  // Minimal fallback when GearKit isn't loaded yet.
  if (t <= 0)  return '#93c5fd';
  if (t <= 8)  return '#67e8f9';
  if (t < 15)  return '#6ee7b7';
  if (t <= 30) return '#ffffff';
  if (t <= 34) return '#facc15';
  if (t <= 36) return '#fb923c';
  if (t <= 38) return '#ef4444';
  return '#dc2626';
}

function tempGrade(t) {
  if (typeof t !== 'number' || !isFinite(t)) return '';
  // Delegate to the canonical ForecastWidget class set when available.
  if (typeof window !== 'undefined' && typeof window.forecastTempGrade === 'function') {
    var g = window.forecastTempGrade(t);
    return g === 'mild' ? '' : g;
  }
  // Inline fallback matching the ForecastWidget thresholds.
  if (t <= 0) return 'freezing';
  if (t <= 8) return 'cold';
  if (t <= 14) return '';
  if (t <= 30) return 'warm';
  if (t <= 34) return 'hot';
  if (t <= 36) return 'warn';
  if (t <= 38) return 'severe';
  return 'extreme';
}

/* ── Public API ───────────────────────────────────────────────── */
export const WeatherGrades = {
  windColor,
  windGrade,
  rainColor,
  rainGrade,
  humidityColor,
  humidityGrade,
  tempColor,
  tempGrade,
};

// Classic-include bridge (window.WeatherGrades).
if (typeof window !== 'undefined') {
  window.WeatherGrades = WeatherGrades;
}
