/**
 * ClimateTrendsRepository.mjs — P4.4 PR-N — climate-trend delta estimator.
 * ===========================================================================
 *
 * Returns an 8-year-windows climate trend delta (°C above long-term average)
 * for a given region + month + intensity window. Today the data is a
 * deterministic synthesis (the codebase has no real historical climate
 * series); the seam is set up so that a future P4.X PR can swap the
 * implementation here without changing the call site in ActiveTripView.
 *
 * Public API:
 *   ClimateTrendsRepository.get({ region, windowYears, month, intensity })
 *       → sync — returns a frozen snapshot for the given context
 *   ClimateTrendsRepository.refresh(opts)
 *       → async — same shape as get(), wrapped in a Promise (future-proofs
 *         the call site when real MongoDB aggregation lands)
 *   ClimateTrendsRepository.computeFromContext(ctx)
 *       → pure fn for tests
 *
 * Return shape:
 *   {
 *     region:        string,    // location label or 'unknown'
 *     windowYears:   number,    // trend window length (4-12 supported)
 *     windowLabel:   string,    // "Aug 2018–2025 trend for this region"
 *     deltaC:        number,    // °C above long-term average (rounded to 1 dp)
 *     dataPoints: [
 *       { year, deltaC }        // year-by-year accumulation (windowYears rows)
 *     ],
 *     month, intensity          // echo of input context
 *   }
 *
 * Storage: caches the LATEST result in localStorage 'td_climate_trends' so
 * the AT_CARD_TRENDS hydrator can read it synchronously on mount.
 *
 * Conventions (per AGENTS.md + sibling repos):
 *   - NO import/export (GAS include-pipeline gotcha)
 *   - Attached to globalThis + window at module init
 *   - computeFromContext() is pure → testable without mock DOM
 *
 * Tests: src/repositories/ClimateTrendsRepository.tests.js
 */

(function () {
  'use strict';

  var CACHE_KEY = 'td_climate_trends';

  // ─── Deterministic synthesis (placeholder for real historical series) ──────
  //
  // The seasonal trend amplification signals are mock-deterministic:
  //   Summer (Jun-Aug)        → higher deltaC (faster warming signal)
  //   Winter (Dec-Feb)        → lower deltaC (already-warm regions coolest)
  //   Shoulder (Mar-May, Sep-Nov) → mid-range
  //   high intensity          → +0.4°C on top of seasonal (heat-amplifying)
  //   low intensity           → -0.2°C on top (cooler impact)
  //
  // When real climate-history wiring lands (P4.X with ClimateTrendsArchive),
  // only the body of _deltaFor() + _buildDataPoints() changes — the public
  // API stays identical so ActiveTripView's atHydrateTrendsCard is unaffected.

  var SEASONAL_BASE_DELTA = {
    1: 1.4,  2: 1.4,  3: 1.7,  4: 1.7,
    5: 1.8,  6: 2.0,  7: 2.0,  8: 2.1,
    9: 1.9,  10: 1.7, 11: 1.5, 12: 1.4,
  };
  var HIGH_INTENSITY_BONUS = 0.4;
  var LOW_INTENSITY_BONUS = -0.2;
  var DEFAULT_WINDOW_YEARS = 8;
  var WINDOW_YEAR_START = 2018;

  function _deltaFor(month, intensity) {
    var base = SEASONAL_BASE_DELTA[month] || 1.7;
    var bonus = 0;
    if (intensity === 'high') bonus = HIGH_INTENSITY_BONUS;
    else if (intensity === 'low') bonus = LOW_INTENSITY_BONUS;
    return Math.round((base + bonus) * 10) / 10;
  }

  function _buildDataPoints(deltaC, windowYears) {
    var points = [];
    var yStart = WINDOW_YEAR_START;
    for (var i = 0; i < windowYears; i++) {
      // Progressive accumulation — each year carries fraction deltaC/windowYears.
      var frac = (i + 1) / windowYears;
      points.push({
        year: yStart + i,
        deltaC: Math.round(deltaC * frac * 10) / 10,
      });
    }
    return points;
  }

  // ─── Pure computation ─────────────────────────────────────────────────────

  /**
   * computeFromContext(ctx) — pure function. Returns a frozen snapshot
   * of the trend for the given context. Used by both get() and tests.
   *
   * @param {object} ctx — { region?: string, windowYears?: number, month?: number(1-12), intensity?: 'low'|'mod'|'high' }
   * @returns {object} — frozen trend snapshot
   */
  function computeFromContext(ctx) {
    ctx = ctx || {};
    var month = (typeof ctx.month === 'number' && ctx.month >= 1 && ctx.month <= 12) ? ctx.month : 8;
    var intensity = ctx.intensity || 'mod';
    var windowYears = (typeof ctx.windowYears === 'number' && ctx.windowYears >= 1 && ctx.windowYears <= 12)
      ? Math.round(ctx.windowYears)
      : DEFAULT_WINDOW_YEARS;
    var region = typeof ctx.region === 'string' && ctx.region.length > 0 ? ctx.region : 'unknown';

    var deltaC = _deltaFor(month, intensity);
    var dataPoints = _buildDataPoints(deltaC, windowYears);
    var monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var windowLabel = monthNames[month] + ' ' + WINDOW_YEAR_START + '–' + (WINDOW_YEAR_START + windowYears - 1)
      + ' trend for ' + (region === 'unknown' ? 'this region' : region);

    return Object.freeze({
      region: region,
      windowYears: windowYears,
      windowLabel: windowLabel,
      deltaC: deltaC,
      dataPoints: Object.freeze(dataPoints),
      month: month,
      intensity: intensity,
    });
  }

  // ─── Sync get (returns cached or fresh-computed snapshot) ─────────────────

  /**
   * get(opts) — synchronous resolution of the trend snapshot for opts.
   * Tries in order:
   *   1. localStorage 'td_climate_trends' (written by refresh() or test setup)
   *   2. computeFromContext(opts) (the synthesis path)
   *
   * Returns a frozen snapshot either way; never throws.
   */
  function get(opts) {
    if (typeof window === 'undefined') return computeFromContext(opts || {});
    try {
      var cached = window.localStorage && window.localStorage.getItem(CACHE_KEY);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object' && typeof parsed.deltaC === 'number' && Array.isArray(parsed.dataPoints)) {
          return parsed;
        }
      }
    } catch (_) { /* fall through to synthesis */ }
    var snapshot = computeFromContext(opts || {});
    _cache(snapshot);
    return snapshot;
  }

  // ─── Async refresh (future-proofs MongoDB aggregation seam) ───────────────

  /**
   * refresh(opts) — async analogue of get(). Today it's effectively sync
   * (Promise.resolve(snapshot)) but the async signature means the call
   * site can await real MongoDB aggregation when ClimateTrendsArchive
   * ships (P4.X). Returns the fresh snapshot.
   */
  function refresh(opts) {
    var snapshot = computeFromContext(opts || {});
    _cache(snapshot);
    return Promise.resolve(snapshot);
  }

  function _cache(snapshot) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        // Use a plain object copy so JSON.stringify works (snapshot is frozen).
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
      }
    } catch (_) { /* quota — swallow */ }
  }

  // ─── Window attachment ────────────────────────────────────────────────────

  var API = {
    get: get,
    refresh: refresh,
    computeFromContext: computeFromContext,
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.ClimateTrendsRepository = API;
  }
  if (typeof window !== 'undefined') {
    window.ClimateTrendsRepository = API;
  }
})();
