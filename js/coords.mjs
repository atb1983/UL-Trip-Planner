/**
 * js/coords.mjs — Raw coordinate formatting (DD / DMS / UTM / MGRS).
 * ============================================================================
 *
 * Powering the Emergency SOS card (PR-TF.8): converts a lat/lon into the four
 * coordinate formats a rescue / dispatcher can read straight off the phone,
 * plus an altitude string. Pure math — no I/O, no globals, no network.
 *
 * Formats returned (all display-ready strings):
 *   CoordFormatter.dd(lat, lon)             → "36.5783° N, 118.2921° W"
 *   CoordFormatter.dms(lat, lon)            → "36°34′42″ N, 118°17′31″ W"
 *   CoordFormatter.utm(lat, lon)            → { zone, hemi, eastingUtm, northing, easting, northingRaw, label }
 *   CoordFormatter.mgrs(lat, lon)           → "11S NU 41828 51872"
 *   CoordFormatter.bundle(lat, lon, opts)   → { dd, dms, utm, mgrs, altitude }
 *
 * The `bundle` call wires altitude through `Units.formatElevation` (km/m vs
 * mi/ft) when available, else falls back to "N m".
 *
 * Numeric conventions (standard cartography, not warned):
 *   - lat ∈ [-90, 90], lon ∈ [-180, 180]
 *   - DMS seconds round to whole seconds.
 *   - UTM: zone 1..60, hemi N/S, easting ~100k..900k (central meridian
 *     ~500k), northing metres from the equator (S-hemisphere offset 10Mm).
 *   - MGRS: zone + latitude band + 100km grid square + 5-digit easting/
 *     northing ("11S NU 41828 51872").
 *
 * Keep this file free of `import`/`export` statements — the GAS
 * include-pipeline inlines it (same contract as js/units.mjs and
 * js/elevation-profile.mjs).
 */

(function () {
  'use strict';

  var DEG = Math.PI / 180;
  var K0 = 0.9996;
  var A = 6378137.0;          // WGS84 semi-major axis (m)
  var E2 = 0.00669438;        // WGS84 first eccentricity squared
  var E4 = E2 * E2;
  var E6 = E4 * E2;
  // MGRS 100km-grid letter sets per UTM zone band (row letter 'V'=set A, etc.)
  var MGRS_E_SET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  var MGRS_N_SET = 'ABCDEFGHJKLMNPQRSTUV';

  function _num(v) {
    var n = Number(v);
    return (v != null && isFinite(n)) ? n : NaN;
  }

  function _pad(v, len) {
    var s = String(v);
    while (s.length < len) s = '0' + s;
    return s;
  }

  function _formatDec(n, dec) {
    if (!isFinite(n)) return '—';
    return n.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  /** True only for a plausible geographic lat/lon. */
  function isValid(lat, lon) {
    var la = _num(lat), lo = _num(lon);
    return isFinite(la) && isFinite(lo) && la >= -90 && la <= 90 && lo >= -180 && lo <= 180;
  }

  function _hemiDir(v, pos, neg) {
    return v < 0 ? neg : pos;
  }

  /** [lat, lon] → "36.5783° N, 118.2921° W" (default 4 decimals). */
  function dd(lat, lon, opts) {
    opts = opts || {};
    var la = _num(lat), lo = _num(lon);
    if (!isValid(la, lo)) return '—';
    var dec = (typeof opts.decimals === 'number' && opts.decimals >= 0) ? opts.decimals : 4;
    return _formatDec(Math.abs(la), dec) + '° ' + _hemiDir(la, 'N', 'S')
      + ', ' + _formatDec(Math.abs(lo), dec) + '° ' + _hemiDir(lo, 'E', 'W');
  }

  /** [lat, lon] → "36°34′42″ N, 118°17′31″ W". */
  function dms(lat, lon) {
    var la = _num(lat), lo = _num(lon);
    if (!isValid(la, lo)) return '—';
    function fmt(v) {
      var abs = Math.abs(v);
      var d = Math.floor(abs);
      var mFloat = (abs - d) * 60;
      var m = Math.floor(mFloat);
      var s = Math.round((mFloat - m) * 60);
      if (s === 60) { s = 0; m += 1; }
      if (m === 60) { m = 0; d += 1; }
      return d + '°' + _pad(m, 2) + '′' + _pad(s, 2) + '″';
    }
    return fmt(la) + ' ' + _hemiDir(la, 'N', 'S') + ', ' + fmt(lo) + ' ' + _hemiDir(lo, 'E', 'W');
  }

  /**
   * [lat, lon] → UTM. Returns an object with zone/hemi/easting/northing and a
   * ready-to-display `label` ("11S 341828 4051872"). easting/northing are
   * rounded to whole metres.
   */
  function utm(lat, lon) {
    var la = _num(lat), lo = _num(lon);
    if (!isValid(la, lo)) return { zone: '—', hemi: '—', easting: '—', northing: '—', label: '—' };
    var zone = Math.floor((lo + 180) / 6) + 1;
    var hemi = la >= 0 ? 'N' : 'S';

    var latRad = la * DEG, lonRad = lo * DEG;
    var zoneCM = ((zone - 1) * 6 - 180 + 3) * DEG;
    var cosLat = Math.cos(latRad), sinLat = Math.sin(latRad), tanLat = Math.tan(latRad);
    var N = A / Math.sqrt(1 - E2 * sinLat * sinLat);
    var T = tanLat * tanLat;
    var C = E4 * cosLat * cosLat / (1 - E2);
    var Acoef = cosLat * (lonRad - zoneCM);

    var M = A * (
      (1 - E2 / 4 - 3 * E4 / 64 - 5 * E6 / 256) * latRad
      - (3 * E2 / 8 + 3 * E4 / 32 + 45 * E6 / 1024) * Math.sin(2 * latRad)
      + (15 * E4 / 256 + 45 * E6 / 1024) * Math.sin(4 * latRad)
      - (35 * E6 / 3072) * Math.sin(6 * latRad)
    );
    var M0 = hemi === 'N' ? 0 : 10000000;

    var easting = K0 * N * (Acoef + (1 - T + C) * Acoef * Acoef * Acoef / 6
      + (5 - 18 * T + T * T + 72 * C - 58 * E4) * Acoef * Acoef * Acoef * Acoef * Acoef / 120) + 500000;
    var northing = K0 * (M + N * tanLat * (
      Acoef * Acoef / 2
      + (5 - T + 9 * C + 4 * C * C) * Acoef * Acoef * Acoef * Acoef / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * E4) * Acoef * Acoef * Acoef * Acoef * Acoef * Acoef / 720
    ));

    if (hemi === 'S') northing += M0;
    // Keep northing within the 0..10,000,000 band (no 100km zone letter shift).
    northing = northing % 10000000;

    var eastingR = Math.round(easting);
    var northingR = Math.round(northing);
    var label = zone + hemi + ' ' + eastingR + ' ' + northingR;
    return { zone: zone, hemi: hemi, easting: eastingR, northing: northingR, label: label };
  }

  /** MGRS 100km grid column letter for an easting within a zone. */
  function _mgrsEastingLetter(easting, zone) {
    // Column letters repeat every 3 zones starting from zone-derived offset.
    var idx = (Math.floor(easting / 100000) + (zone - 1)) % MGRS_E_SET.length;
    var lit = MGRS_E_SET.charAt(idx < 0 ? idx + MGRS_E_SET.length : idx);
    return lit;
  }

  /** MGRS 100km grid row letter for a northing within a hemisphere. */
  function _mgrsNorthingLetter(northing, hemi) {
    var band = Math.floor(northing / 100000);
    // Row set alternates by 2 for southern hemisphere; use the full set once
    // per 200k so we land on the same letters the standard grid uses.
    var offset = (hemi === 'N') ? 0 : 5;
    var idx = (band + offset) % MGRS_N_SET.length;
    var lit = MGRS_N_SET.charAt(idx < 0 ? idx + MGRS_N_SET.length : idx);
    return lit;
  }

  /** [lat, lon] → MGRS 100km-style "11S NU 41828 51872". */
  function mgrs(lat, lon) {
    var u = utm(_num(lat), _num(lon));
    if (!isFinite(u.easting) || !isFinite(u.northing)) return '—';
    var bandLetter = _latBand(Number(lat));
    var eastLetter = _mgrsEastingLetter(u.easting, u.zone);
    var northLetter = _mgrsNorthingLetter(u.northing, u.hemi);
    var e = String(u.easting % 100000);
    var n = String(u.northing % 100000);
    return u.zone + bandLetter + ' ' + eastLetter + northLetter + ' ' + _pad(e, 5) + ' ' + _pad(n, 5);
  }

  /** Latitude-to-MGRS latitude band letter (C..X, excluding I and O). */
  function _latBand(lat) {
    if (!isFinite(lat)) return '?';
    var bands = [
      { max: 72, l: 'X' }, { max: 64, l: 'W' }, { max: 56, l: 'V' }, { max: 48, l: 'U' },
      { max: 40, l: 'T' }, { max: 32, l: 'S' }, { max: 24, l: 'R' }, { max: 16, l: 'Q' },
      { max: 8, l: 'P' }, { max: 0, l: 'N' }, { max: -8, l: 'M' }, { max: -16, l: 'L' },
      { max: -24, l: 'K' }, { max: -32, l: 'J' }, { max: -40, l: 'H' }, { max: -48, l: 'G' },
      { max: -56, l: 'F' }, { max: -64, l: 'E' }, { max: -72, l: 'D' }, { max: -80, l: 'C' }
    ];
    for (var i = 0; i < bands.length; i++) {
      if (lat > bands[i].max) return bands[i].l;
    }
    return 'C';
  }

  /**
   * [lat, lon, opts] → all four formats + altitude. opts.altitudeM is metres;
   * opts.Units (default window.Units) formats it. Returns display strings.
   */
  function bundle(lat, lon, opts) {
    opts = opts || {};
    var Units = opts.Units || (typeof window !== 'undefined' ? window.Units : null);
    var alt = '';
    var altM = _num(opts.altitudeM);
    if (isFinite(altM)) {
      alt = (Units && typeof Units.formatElevation === 'function')
        ? Units.formatElevation(altM)
        : _formatDec(Math.round(altM), 0) + ' m';
    }
    return {
      dd: dd(lat, lon),
      dms: dms(lat, lon),
      utm: utm(lat, lon),
      mgrs: mgrs(lat, lon),
      altitude: alt,
      valid: isValid(lat, lon)
    };
  }

  var CoordFormatter = {
    isValid: isValid,
    dd: dd,
    dms: dms,
    utm: utm,
    mgrs: mgrs,
    bundle: bundle
  };

  if (typeof window !== 'undefined') {
    window.CoordFormatter = CoordFormatter;
  }

  // CommonJS export for Node test harnesses.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CoordFormatter;
  }
})();