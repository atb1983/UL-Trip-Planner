/**
 * insightsPitchScoring.mjs — ONE owner for the pitch scorers (audit D18,
 * PR-SEP-11).
 *
 * These six functions existed TWICE, verbatim, in `InsightsWidget.mjs` and
 * `InsightsFullWidget.mjs`: `_pwMinutesOfDay`, `_pwSunsetMin`,
 * `_pwNearestHourly`, `_pitchWorstNight`, `_pitchScoreFor` and
 * `_pitchDrivers`. Measured, the two copies are byte-identical once comments
 * are stripped — the audit filed them as "a second copy of the pitch scorers",
 * and the drift had simply not happened yet.
 *
 * That is the whole hazard. The compact card and the full inspector render the
 * SAME advisory from the SAME numbers, so a one-sided edit to a threshold or a
 * fallback would show two different scores for one pitch with nothing to catch
 * it — the two surfaces would disagree, and each would look internally correct.
 *
 * Both files are real ESM modules (explicit `export`s, window bridge kept only
 * for legacy callers), so the fix is a plain import rather than a relocation
 * that would need a window bridge — the same shape `ForecastWidget` and
 * `ForecastFullWidget` already use.
 *
 * `_pitchDrivers` takes the caller's translate function rather than resolving
 * i18n itself: both files have their own `_t` with their own dictionary, and
 * passing it in keeps the dictionary choice with the surface that renders it,
 * while the THRESHOLDS — the part that has to agree — live here.
 */
'use strict';


/**
 * ONE owner for the pitch scorers (audit D18, PR-SEP-11).
 *
 * These six functions existed TWICE, verbatim, in `InsightsWidget.mjs` and
 * `InsightsFullWidget.mjs`: `_pwSunsetMin`, `_pwMinutesOfDay`,
 * `_pwNearestHourly`, `_pitchWorstNight`, `_pitchScoreFor` and
 * `_pitchDrivers`. Measured, the two copies are byte-identical once comments
 * are stripped — the audit filed them as "a second copy of the pitch scorers",
 * and the drift had simply not happened yet.
 *
 * That is the whole hazard. The compact card and the full inspector render the
 * SAME advisory from the SAME numbers, so a one-sided edit to a threshold or a
 * fallback would show two different scores for one pitch with nothing to catch
 * it: each surface would look internally correct and they would disagree.
 *
 * Both files are real ESM modules (explicit `export`s; the window bridge is
 * kept only for legacy callers), so this is a plain import rather than a
 * relocation that would need a new window bridge — the same shape
 * `ForecastWidget` and `ForecastFullWidget` already use.
 *
 * `_pitchDrivers` takes the CALLER's translate function rather than resolving
 * i18n itself: each surface owns its own dictionary, and resolving here would
 * have picked one surface's dictionary for the other. The THRESHOLDS — the part
 * that has to agree — live here; the words do not.
 */

function _pwSunsetMin(day) {
  try {
    if (!day) return null;
    var set = null;
    if (typeof day.sunsetRaw === 'number') set = _pwMinutesOfDay(new Date(day.sunsetRaw * 1000));
    else if (typeof day.sunset === 'string') {
      var p = day.sunset.split(':').map(Number);
      if (p.length === 2 && !isNaN(p[0]) && !isNaN(p[1]) && p[0] >= 0 && p[0] < 24) set = p[0] * 60 + p[1];
    }
    return (set == null || !isFinite(set)) ? null : set;
  } catch (_) { return null; }
}

function _pwMinutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

function _pwNearestHourly(hourly, targetMin) {
  if (!Array.isArray(hourly) || !hourly.length) return null;
  var best = null;
  var bestDist = Infinity;
  for (var i = 0; i < hourly.length; i++) {
    var hs = hourly[i];
    if (!hs || typeof hs.dt !== 'number') continue;
    var slotMin = _pwMinutesOfDay(new Date(hs.dt * 1000));
    var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
    if (dist < bestDist) { bestDist = dist; best = hs; }
  }
  return best;
}

// Returns { score, wind, rain, temp } of the WORST camp-hour night across
// the windowed forecast days, or null when nothing can be scored.
function _pitchWorstNight(wData, illum, aggWind, aggRain, aggTemp) {
  var days = (wData && Array.isArray(wData.days)) ? wData.days : [];
  var worst = null;
  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    if (!d || !Array.isArray(d.hourly) || !d.hourly.length) continue;
    var setMin = _pwSunsetMin(d);
    var target = (setMin != null) ? (setMin + 30) % 1440 : 19 * 60;
    var row = _pwNearestHourly(d.hourly, target);
    var slot = row && (row.slot || row);
    if (!slot) continue;
    var t = Number(slot.temp);
    var w = Number(slot.wind);
    var r = Number(slot.rain);
    if (!isFinite(t) || !isFinite(w) || !isFinite(r)) continue;
    var sc = _pitchScoreFor(w, r, t, illum);
    if (worst == null || sc < worst.score) worst = { score: sc, wind: w, rain: r, temp: t };
  }
  // No day carried usable hourly rows — fall back to the aggregated
  // worst-day values (parity with the trip-score blend's fallback).
  if (worst == null && aggTemp != null) {
    worst = { score: _pitchScoreFor(aggWind, aggRain, aggTemp, illum), wind: aggWind, rain: aggRain, temp: aggTemp };
  }
  return worst;
}

function _pitchScoreFor(wind, rain, temp, illum) {
  try {
    if (typeof window !== 'undefined' && window._computePitchScore && typeof window._computePitchScore === 'function') {
      return window._computePitchScore({ windSpeed: wind, rain: rain, temp: temp, moonIllum: illum });
    }
  } catch (_) {}
  return 100;
}

// Localized list of the penalty factors that fired (for the advisory sub).
function _pitchDrivers(t, wind, rain, temp, illum) {
  var parts = [];
  if (!t) t = function (key, fallback) { return fallback; };
  if (wind > 15) parts.push(t('widget.insights.adv.pitchWind', 'wind {n} km/h', { n: Math.round(wind) }));
  if (rain > 15) parts.push(t('widget.insights.adv.pitchRain', 'rain {n}%', { n: Math.round(rain) }));
  if (illum != null && illum > 65) parts.push(t('widget.insights.adv.pitchMoon', 'bright moon {n}%', { n: Math.round(illum) }));
  if (temp != null && temp < 5) parts.push(t('widget.insights.adv.pitchCold', 'cold {n}°C', { n: Math.round(temp) }));
  else if (temp != null && temp > 28) parts.push(t('widget.insights.adv.pitchHeat', 'heat {n}°C', { n: Math.round(temp) }));
  return parts;
}

// ONE LINE, and no trailing comma — deliberately.
//
// The harnesses that load widget modules use a naive `stripEsm` that deletes
// the word `export` and leaves the rest. A multi-line list with a TRAILING
// COMMA therefore becomes `{ a, b, c, };` — a block whose body is a comma
// expression, and a trailing comma in an expression is a SyntaxError, so the
// whole module fails to load. This is the same family as the `export default`
// trap the include pipeline's strip helper hit: any ESM form that is legal in a
// module can be illegal once the keyword is gone, and the harnesses strip
// naively rather than parsing.
export { _pwSunsetMin, _pwMinutesOfDay, _pwNearestHourly, _pitchWorstNight, _pitchScoreFor, _pitchDrivers };
