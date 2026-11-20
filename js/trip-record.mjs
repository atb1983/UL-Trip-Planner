/**
 * js/trip-record.mjs — ONE source of truth for a trip's SCORE and HAZARDS.
 * ============================================================================
 *
 * Why this module exists
 * ----------------------
 * The finished-trip surfaces each answered "what did this trip score, and what
 * was flagged on it" for themselves, and they answered differently. Measured
 * before this module:
 *
 *   • `JournalFullWidget` read `trip.score` for the Trip Insight card, then fell
 *     back to `atComputeWeatherScore` — a WEATHER-ONLY number that knows nothing
 *     about route pacing, darkness or water demand, and answers 100 when it has
 *     a forecast and no weather penalty. A trip whose record said 64 was painted
 *     "100/100 · Well dialed" (user report: "here it is not showing the real trip
 *     score").
 *   • `SummaryFullWidget` read `atComputeWeatherScore(draft)` for an in-flight
 *     trip and `draft.score` for a complete one — two different questions in the
 *     same card, and neither of them asked "did the record state a number".
 *   • `print-export` read `mission.score`, then `missionParams.briefing.score.value`
 *     — a third order, so a PDF could disagree with the screen it was printed from.
 *   • The hazard list had the same shape of problem: archived
 *     `trip.advisories` when present, a live derivation otherwise, resolved
 *     separately per surface.
 *
 * So the DECISION moved here, once: a RECORDED number always outranks a
 * DERIVATION, a derivation is only made from a captured forecast, and the
 * hazard list prefers the trip's own snapshot. Callers keep their own rendering
 * (words, colours, i18n keys); they no longer keep their own opinion.
 *
 * Contract
 * --------
 *   recordedScore(trip)            → number|null   the trip's OWN number, whatever shape stored it
 *   weatherScore(mp, opts)         → number|null   a weather-only derivation (null without a forecast)
 *   resolve(trip, opts)            → { score, source:'record'|'derived'|null, band }
 *   band(score)                    → 'great'|'ok'|'tough'|null   (the ONE three-band scale)
 *   hazards(trip, liveAdvisories)  → { all, serious }
 *
 * No score is ever INVENTED: a trip with neither a recorded number nor a
 * captured forecast answers `null`, and every caller already renders that as
 * its empty state.
 *
 * Loaded like `js/print-export.mjs` — a plain IIFE attached to `window` (and
 * `globalThis`, so Node-hosted tests see the same bridge) by a module script in
 * `index-shell.html`. No import/export keywords, so it also survives the GAS
 * include pipeline and `stripEsm`.
 */

(function () {
  'use strict';

  function _clamp(n) {
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  // A stored number, or a numeric STRING (some exports round-trip the score
  // through JSON as text). Anything else is not an answer.
  function _numOrNull(v) {
    if (typeof v === 'number' && isFinite(v)) return _clamp(v);
    if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return _clamp(Number(v));
    return null;
  }

  /**
   * The score the trip RECORDED, wherever its shape put it.
   *
   * The archive writer (`atComposeArchiveEntry`) stores it as `entry.score`; a
   * prebuilt JournalView entry may carry it under `missionParams`; the finish
   * review keeps its own copy. Ordered most-specific-first, and a measured 0 is
   * a VALUE (a deprecated trip could legitimately score 0).
   */
  /**
   * The total of a record's ITEMIZED deduction rows (`val`), or null.
   *
   * The engine's arithmetic is stated on every score surface: base 100, each row
   * subtracted. So a list of rows is a reproducible statement of the total, not
   * just a decoration beside it.
   */
  function deductionTotal(list) {
    if (!Array.isArray(list) || !list.length) return null;
    var total = 0;
    var seen = false;
    for (var i = 0; i < list.length; i++) {
      var row = list[i] || {};
      var v = (typeof row.val === 'number') ? row.val : Number(row.val);
      if (!isFinite(v) || v <= 0) continue;
      total += v;
      seen = true;
    }
    return seen ? total : null;
  }

  function recordedScore(trip) {
    if (!trip || typeof trip !== 'object') return null;
    var candidates = [trip.score, trip.recordedScore, trip.missionScore];
    if (trip.missionParams && typeof trip.missionParams === 'object') {
      candidates.push(trip.missionParams.score, trip.missionParams.tripScore);
    }
    if (trip.review && typeof trip.review === 'object') candidates.push(trip.review.score);
    var stored = null;
    for (var i = 0; i < candidates.length; i++) {
      var n = _numOrNull(candidates[i]);
      if (n != null) { stored = n; break; }
    }
    // A stored total that its own itemized rows cannot reproduce is STALE, and
    // the rows are the evidence. Measured on a real entry: `score: 100` stored
    // next to deductions summing to 23, so every finished-trip surface said
    // 100/100 over a trip that scored 77. A stored number LOWER than the rows
    // still wins (the pitch blend and pack penalty move the total without
    // adding a row), so only the impossible direction is overruled.
    var itemized = deductionTotal(trip.deductions);
    if (itemized != null) {
      var reproduced = _clamp(100 - itemized);
      if (stored == null || stored > reproduced) return reproduced;
    }
    return stored;
  }

  /** The ONE three-band scale. Copy thresholds here, never in a renderer. */
  function band(score) {
    if (score == null || typeof score !== 'number' || !isFinite(score)) return null;
    return score >= 80 ? 'great' : (score >= 60 ? 'ok' : 'tough');
  }

  /**
   * A WEATHER-ONLY derivation, used only when the trip recorded no number.
   *
   * A forecast is required. `atComputeWeatherScore` answers 100 when it has
   * nothing to deduct from, so asking it about a trip whose snapshot never
   * arrived painted a perfect score on every summary (user report: "the trip
   * score seems to be always 100"). With no forecast this returns null and the
   * caller renders its empty state.
   *
   * The local fallback exists so the number still forms outside the Active Trip
   * context (HistoryPanel, PDF export, tests) — it applies the same wind / rain
   * / extreme-temperature penalties.
   */
  function weatherScore(mp, opts) {
    mp = mp || {};
    opts = opts || {};
    var fn = typeof opts.weatherScoreFn === 'function' ? opts.weatherScoreFn
      : ((typeof window !== 'undefined' && typeof window.atComputeWeatherScore === 'function') ? window.atComputeWeatherScore : null);
    var wx = (mp.weather && mp.weather.current) ? mp.weather.current : null;
    if (!wx) return null;
    if (typeof fn === 'function') {
      try {
        var sc = fn(mp);
        if (typeof sc === 'number' && !isNaN(sc)) return _clamp(sc);
      } catch (_) { /* fall through to the local math */ }
    }
    try {
      var score = mp.intensity === 'low' ? 92 : (mp.intensity === 'high' ? 72 : 82);
      var wind = typeof wx.wind === 'number' ? wx.wind : 0;
      var rain = typeof wx.rain === 'number' ? wx.rain : 0;
      var temp = typeof wx.temp === 'number' ? wx.temp : NaN;
      if (typeof window !== 'undefined' && typeof window.computeWindPenalty === 'function') score -= window.computeWindPenalty(wind, 30);
      else if (wind >= 30) score -= Math.max(0, Math.round((wind - 25) * 1.2));
      if (typeof window !== 'undefined' && typeof window.computeRainPenalty === 'function') score -= window.computeRainPenalty(rain, 30);
      else if (rain >= 20) score -= Math.round(rain / 5);
      if (!isNaN(temp) && (temp <= 0 || temp >= 35)) score -= 25;
      return _clamp(score);
    } catch (_) { return null; }
  }

  /**
   * The FULL score the app computes for a subject: weather AND route pacing AND
   * night safety AND headlamp AND hydration AND seasonal hazards AND pitch AND
   * pack weight (`atComputeTripScore`). This is the number the score widget
   * renders, so it is the number every other surface must agree with.
   *
   * `weatherScore` answers only the weather half, which is why it returned 100
   * for a trip whose real deductions were darkness, a missing headlamp and tick
   * season while the widget beside it read 77.
   *
   * An engine that states `score: null` (no captured forecast) is BELIEVED: the
   * caller renders its empty state rather than a weather-only guess. With no
   * engine available (HistoryPanel before Active Trip boots) the weather
   * derivation stands in.
   */
  function tripScore(mp, opts) {
    mp = mp || {};
    opts = opts || {};
    var fn = (typeof opts.tripScoreFn === 'function') ? opts.tripScoreFn
      : ((typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') ? window.atComputeTripScore : null);
    if (typeof fn === 'function') {
      try {
        var res = fn(mp);
        if (typeof res === 'number' && isFinite(res)) return _clamp(res);
        if (res && typeof res.score === 'number' && isFinite(res.score)) return _clamp(res.score);
        if (res && typeof res === 'object') return null;
      } catch (_) { /* engine threw - fall through to the weather half */ }
    }
    return weatherScore(mp, opts);
  }

  /**
   * THE answer: `{ score, source, band }`.
   *
   * RECORD FIRST. A derivation is a guess about a trip; the record IS the trip.
   * `source` is reported so a caller can say which it got when that matters
   * (and so a test can prove the record won rather than the numbers happening
   * to agree).
   *
   * `opts.missionParams` lets a caller name the plan object explicitly (the
   * title/weather facts often live there rather than on the entry itself);
   * `opts.weatherScoreFn` injects the weather engine.
   */
  function resolve(trip, opts) {
    opts = opts || {};
    trip = (trip && typeof trip === 'object') ? trip : {};
    var mp = (opts.missionParams && typeof opts.missionParams === 'object') ? opts.missionParams
      : ((trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : trip);
    var demo = isDemo(trip, { missionParams: mp });
    var rec = recordedScore(trip);
    if (rec != null) return { score: rec, source: 'record', band: band(rec), demo: demo };
    var der = tripScore(mp, { weatherScoreFn: opts.weatherScoreFn, tripScoreFn: opts.tripScoreFn });
    if (der != null) return { score: der, source: 'derived', band: band(der), demo: demo };
    return { score: null, source: null, band: null, demo: demo };
  }

  /**
   * Was this trip's weather a DEMO payload?
   *
   * The app synthesises deterministic conditions when no weather API key is
   * configured, and every live surface badges them ("Demo data"). A finished
   * trip's snapshot can be such a payload too — demo weather captured at finish,
   * then archived as if it were the day's forecast. The journal then printed
   * "91/100 · Well dialed" and "High rain probability 100%" over numbers the
   * weather provider never said (user report 2026-11-20: "are those real or
   * placeholders?"). This is the ONE test for that state, so a summary can label
   * the numbers instead of asserting them.
   *
   * The archive writer also persists `weatherIsDemo` (the key was missing when
   * the snapshot was taken); a payload that still carries `isDemo`/`demo` on
   * itself or on `.current` counts as well, so older records are not re-labelled
   * as real by omission.
   */
  function isDemo(trip, opts) {
    opts = opts || {};
    trip = (trip && typeof trip === 'object') ? trip : {};
    if (trip.weatherIsDemo === true || trip.demo === true || trip.isDemo === true) return true;
    var mp = (opts.missionParams && typeof opts.missionParams === 'object') ? opts.missionParams
      : ((trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : trip);
    var list = [trip.weather, trip.weatherData, mp.weather, mp.weatherData];
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      if (!w || typeof w !== 'object') continue;
      if (w.isDemo === true || w.demo === true) return true;
      var cur = w.current;
      if (cur && typeof cur === 'object' && (cur.isDemo === true || cur.demo === true)) return true;
    }
    return false;
  }

  /**
   * The trip's hazards: its own archived snapshot first, the live derivation as
   * the fallback, split into the serious (high-severity) ones the summary
   * surfaces show.
   *
   * A row needs a title or a label to be listed: an unlabelled advisory is a
   * severity with nothing to say, and it used to render as an empty bullet.
   */
  function hazards(trip, liveAdvisories) {
    var list = null;
    if (trip && Array.isArray(trip.advisories) && trip.advisories.length) list = trip.advisories;
    else if (Array.isArray(liveAdvisories) && liveAdvisories.length) list = liveAdvisories;
    list = list || [];
    var serious = [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i] || {};
      if (a.severity === 'high' && (a.title || a.label)) serious.push(a);
    }
    return { all: list, serious: serious };
  }

  var api = {
    recordedScore: recordedScore,
    deductionTotal: deductionTotal,
    tripScore: tripScore,
    weatherScore: weatherScore,
    resolve: resolve,
    band: band,
    hazards: hazards,
    isDemo: isDemo
  };

  if (typeof window !== 'undefined') window.TripRecord = api;
  if (typeof globalThis !== 'undefined') globalThis.TripRecord = api;
})();
