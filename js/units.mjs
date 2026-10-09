/**
 * js/units.mjs — Canonical distance/elevation unit formatting.
 * ============================================================================
 *
 * Single source of truth for "how far / how high" rendering across the
 * app's trip-planning surfaces. Reads the user's distance-unit preference
 * (`pref_dist_unit`: 'metric' | 'imperial') and formats accordingly. The
 * weight-unit preference (`pref_unit`: g/oz) is orthogonal and already
 * has its own well-established seams — this module deliberately does NOT
 * touch it.
 *
 * Conversion happens ONLY at display time. Stored user data stays in the
 * canonical metre system (the ORS/route data is metres); formatting maps it
 * to miles/feet for imperial users. No stored value is ever re-written in
 * a different unit.
 *
 * API (all return display-ready strings unless noted):
 *   Units.formatDistance(metresOrKm, opts) → e.g. "14.2 km" | "8.8 mi"
 *   Units.formatElevation(metres, opts)    → e.g. "480 m" | "1,575 ft"
 *   Units.formatPace(kph, opts)            → e.g. "4.5 km/h" | "2.8 mph"
 *   Units.formatVolume(ml, opts)           → e.g. "1.5 L" | "50.7 fl oz"
 *   Units.isMetric() / isImperial()        → booleans
 *   Units.system()                         → 'metric' | 'imperial'
 *
 * opts:
 *   { decimals, unit (override), compact (true → "14.2k"/"8.8"), noUnit }
 *   `metric`/`imperial` can be forced via the `unit` opt (tests, previews).
 *   formatVolume adds `opts.inLitres` (input is litres, not ml).
 *
 * VOLUME is a second quantity on the SAME preference, not a new one: the
 * distance-unit pref already answers "is this user metric or imperial?", and a
 * hydration target of "1.5 L" is meaningless to a US hiker reading fl oz. It
 * reads `pref_dist_unit` deliberately rather than inventing a second setting —
 * two toggles that must agree are one toggle plus a bug. The WEIGHT pref stays
 * separate (`pref_unit`, g/oz), as above.
 *
 * Change notification: dispatches a `units:changed` CustomEvent on window
 * so mounted widgets can re-render without a reload. Listener-detach is the
 * caller's job.
 *
 * Keep this file free of `import`/`export` statements — the GAS
 * include-pipeline inlines it (same contract as js/elevation-profile.mjs).
 */

(function () {
  'use strict';

  var DIST_KEY = 'pref_dist_unit';
  var DEFAULT_UNIT = 'metric';
  var METRES_PER_KM = 1000;
  var METRES_PER_MILE = 1609.344;
  var METRES_PER_FOOT = 0.3048;
  // US fluid ounce. NOT the imperial one (28.4131 ml): pack-size bottles a US
  // hiker measures against are US fl oz, and the two differ by ~4% (mixing them
  // silently inflates every volume by ~12% the other way).
  var ML_PER_US_FLOZ = 29.5735;

  function _getStoredUnit() {
    try {
      var raw = (typeof localStorage !== 'undefined' && localStorage.getItem) ? localStorage.getItem(DIST_KEY) : null;
      if (raw === 'imperial') return 'imperial';
    } catch (_) { /* storage unavailable */ }
    return DEFAULT_UNIT;
  }

  /** Resolve the effective unit: explicit opt wins, else the stored pref. */
  function _resolveUnit(optUnit) {
    if (optUnit === 'imperial' || optUnit === 'metric') return optUnit;
    return _getStoredUnit();
  }

  function _fmtNumber(n, decimals) {
    if (!isFinite(n)) return '—';
    var d = (typeof decimals === 'number' && decimals >= 0) ? decimals : 1;
    return n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  /** Distance: input is metres OR km (opts.inKm). Returns e.g. "14.2 km". */
  function formatDistance(value, opts) {
    opts = opts || {};
    var unit = _resolveUnit(opts.unit);
    var baseM = (value == null || !isFinite(Number(value))) ? 0 : Number(value);
    if (opts.inKm) baseM = baseM * METRES_PER_KM;
    if (unit === 'imperial') {
      var mi = baseM / METRES_PER_MILE;
      var dec = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : (mi < 100 ? 1 : 0);
      if (opts.noUnit) return _fmtNumber(mi, dec);
      return _fmtNumber(mi, dec) + ' mi';
    }
    var km = baseM / METRES_PER_KM;
    var decM = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : (km < 100 ? 1 : 0);
    if (opts.noUnit) return _fmtNumber(km, decM);
    return _fmtNumber(km, decM) + ' km';
  }

  /** Elevation: input is metres. Returns e.g. "480 m" or "1,575 ft". */
  function formatElevation(value, opts) {
    opts = opts || {};
    var unit = _resolveUnit(opts.unit);
    var m = (value == null || !isFinite(Number(value))) ? 0 : Number(value);
    if (unit === 'imperial') {
      var ft = m / METRES_PER_FOOT;
      var dec = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : 0;
      if (opts.noUnit) return _fmtNumber(ft, dec);
      return _fmtNumber(Math.round(ft), dec) + ' ft';
    }
    var decM = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : 0;
    if (opts.noUnit) return _fmtNumber(m, decM);
    return _fmtNumber(Math.round(m), decM) + ' m';
  }

  /** Pace: input km/h. Returns e.g. "4.5 km/h" or "2.8 mph". */
  function formatPace(kph, opts) {
    opts = opts || {};
    var unit = _resolveUnit(opts.unit);
    var k = (kph == null || !isFinite(Number(kph))) ? 0 : Number(kph);
    if (unit === 'imperial') {
      // km/h → mph: divide by the km-per-mile factor (1 mph = 1.609344 km/h).
      var mph = k / (METRES_PER_MILE / METRES_PER_KM);
      if (opts.noUnit) return _fmtNumber(mph, 1);
      return _fmtNumber(mph, 1) + ' mph';
    }
    if (opts.noUnit) return _fmtNumber(k, 1);
    return _fmtNumber(k, 1) + ' km/h';
  }

  /**
   * Volume: input is millilitres (opts.inLitres for a litre input). Returns
   * e.g. "1.5 L" or "50.7 fl oz".
   *
   * US fluid ounces (29.5735 ml), NOT imperial ones (28.4131) — the pack-size
   * bottles a US hiker measures against are US fl oz, and mixing the two puts
   * a 12% error on every number.
   *
   * The thresholds mirror formatDistance/formatPace rather than inventing their
   * own: under a litre, no decimals (a "0.5 L" target is precision enough);
   * from a litre up, one decimal (a hydration target reads "1.5 L", not
   * "1.53 L"). Imperial gets one decimal throughout because fl oz is a much
   * smaller unit — 500 ml is 16.9 fl oz, and "17 fl oz" would lose the shape of
   * the number.
   */
  function formatVolume(ml, opts) {
    opts = opts || {};
    var unit = _resolveUnit(opts.unit);
    var baseMl = (ml == null || !isFinite(Number(ml))) ? 0 : Number(ml);
    if (opts.inLitres) baseMl = baseMl * 1000;
    if (unit === 'imperial') {
      var floz = baseMl / ML_PER_US_FLOZ;
      var decI = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : 1;
      if (opts.noUnit) return _fmtNumber(floz, decI);
      return _fmtNumber(floz, decI) + ' fl oz';
    }
    var litres = baseMl / 1000;
    var decL = (typeof opts.decimals === 'number' && opts.decimals >= 0)
      ? opts.decimals
      : (litres < 1 ? 2 : 1);
    if (opts.noUnit) return _fmtNumber(litres, decL);
    return _fmtNumber(litres, decL) + ' L';
  }

  function isMetric(optUnit) { return _resolveUnit(optUnit) === 'metric'; }
  function isImperial(optUnit) { return _resolveUnit(optUnit) === 'imperial'; }
  function system(optUnit) { return _resolveUnit(optUnit); }

  function setSystem(unit, opts) {
    opts = opts || {};
    var value = unit === 'imperial' ? 'imperial' : 'metric';
    try {
      if (typeof localStorage !== 'undefined' && localStorage.setItem) localStorage.setItem(DIST_KEY, value);
    } catch (_) { /* storage unavailable */ }
    // Announce so mounted surfaces can re-render (best-effort).
    try {
      if (typeof document === 'undefined' || typeof document.dispatchEvent !== 'function') return;
      var evt = new CustomEvent('units:changed', { detail: { system: value } });
      document.dispatchEvent(evt);
    } catch (_) { /* older browsers / tests without CustomEvent */ }
  }

  var Units = {
    formatDistance: formatDistance,
    formatElevation: formatElevation,
    formatPace: formatPace,
    formatVolume: formatVolume,
    isMetric: isMetric,
    isImperial: isImperial,
    system: system,
    setSystem: setSystem
  };

  if (typeof window !== 'undefined') {
    window.Units = Units;
  }

  // CommonJS export for Node test harnesses (same convention as
  // js/elevation-profile.mjs and js/pace-engine.mjs).
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Units;
  }
})();