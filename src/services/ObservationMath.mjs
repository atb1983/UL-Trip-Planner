/**
 * src/services/ObservationMath.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Astronomy-engine wrappers for observation planning.
 *
 * Provides:
 *   - Planet altitude/azimuth for the 5 naked-eye planets + Uranus/Neptune
 *   - Sun/Moon altitude/azimuth
 *   - "Now" and "Tonight" visibility windows
 *   - Magnitude cutoff helpers
 *
 * Requires: astronomy-engine (npm) on the server/bundle build path.
 * In the browser bundle the astronomy-engine import line is stripped by
 * build-legacy-pipeline.js; guarded fallbacks keep this module parseable.
 */

'use strict';

// astronomy-engine is server-only; the build strips this line for browser bundles.
// Guard every usage so the inlined module still parses when Body is undefined.

/**
 * Compute RA/Dec for the Sun at a given UTC timestamp.
 *
 * @param {number} utcTimestamp - Unix timestamp in seconds
 * @returns {{ ra: number, dec: number, alt: number, az: number } | null}
 */
function getSunPosition(utcTimestamp, lat, lon) {
  try {
    if (typeof Body === 'undefined' || typeof Search === 'undefined') return null;
    var observer = new ObservationLocation(lat, lon);
    var sun = new Equator(Body.Sun, utcTimestamp, observer);
    var topo = new Topocentric(observer, sun);
    var eq = topo.equ;
    return {
      ra: eq.ra * 180 / Math.PI,
      dec: eq.dec * 180 / Math.PI,
      alt: eq.alt,
      az: eq.az
    };
  } catch (_) { return null; }
}

/**
 * Compute RA/Dec for the Moon at a given UTC timestamp.
 *
 * @param {number} utcTimestamp - Unix timestamp in seconds
 * @returns {{ ra: number, dec: number, alt: number, az: number } | null}
 */
function getMoonPosition(utcTimestamp, lat, lon) {
  try {
    if (typeof Body === 'undefined' || typeof Search === 'undefined') return null;
    var observer = new ObservationLocation(lat, lon);
    var moon = new Equator(Body.Moon, utcTimestamp, observer);
    var topo = new Topocentric(observer, moon);
    var eq = topo.equ;
    return {
      ra: eq.ra * 180 / Math.PI,
      dec: eq.dec * 180 / Math.PI,
      alt: eq.alt,
      az: eq.az
    };
  } catch (_) { return null; }
}

/**
 * Compute RA/Dec/alt/az for the Sun, Moon, and 7 planets at a given UTC
 * timestamp.  Returns an array of { name, ra, dec, alt, az, type } where
 * type is 'sun', 'moon', or 'planet'.
 *
 * Sun/Moon use astronomy-engine directly.  Planets reuse getPlanetPositions.
 * The caller (buildObservationRecommendations / Near Events) treats all
 * three types as "major solar system objects".
 */
function getSolarSystemPositions(utcTimestamp, lat, lon) {
  var out = [];
  try {
    var sun = getSunPosition(utcTimestamp, lat, lon);
    if (sun) {
      sun.name = 'Sun';
      sun.type = 'sun';
      out.push(sun);
    }
  } catch (_) {}
  try {
    var moon = getMoonPosition(utcTimestamp, lat, lon);
    if (moon) {
      moon.name = 'Moon';
      moon.type = 'moon';
      out.push(moon);
    }
  } catch (_) {}
  try {
    var planets = getPlanetPositions(utcTimestamp, lat, lon);
    for (var i = 0; i < planets.length; i++) {
      planets[i].type = 'planet';
      out.push(planets[i]);
    }
  } catch (_) {}
  return out;
}

/**
 * Compute altitude/azimuth for the 5 naked-eye planets + Uranus/Neptune.
 *
 * @param {number} utcTimestamp - Unix timestamp in seconds
 * @param {number} lat - Observer latitude in decimal degrees
 * @param {number} lon - Observer longitude in decimal degrees
 * @returns {Array<{ name: string, ra: number, dec: number, alt: number, az: number }>}
 */
function getPlanetPositions(utcTimestamp, lat, lon) {
  var out = [];
  try {
    if (typeof Body === 'undefined' || typeof Search === 'undefined') return out;
    var planets = [
      Body.Mercury, Body.Venus, Body.Mars,
      Body.Jupiter, Body.Saturn, Body.Uranus, Body.Neptune
    ];
    for (var i = 0; i < planets.length; i++) {
      try {
        var observer = new ObservationLocation(lat, lon);
        var eq = new Equator(planets[i], utcTimestamp, observer);
        var topo = new Topocentric(observer, eq);
        var pos = topo.equ;
        out.push({
          name: planets[i].name || planets[i].toString().replace('Body.', ''),
          ra: pos.ra * 180 / Math.PI,
          dec: pos.dec * 180 / Math.PI,
          alt: pos.alt,
          az: pos.az
        });
      } catch (_) { /* skip this planet */ }
    }
  } catch (_) {}
  return out;
}

/**
 * Compute the next astronomical-dark window start/end for a location/date.
 *
 * Uses simple twilight angle thresholds:
 *   - Astronomical dark: sun < -18°
 *
 * @param {number} lat - Observer latitude in decimal degrees
 * @param {number} lon - Observer longitude in decimal degrees
 * @param {number} dateTimestamp - Midnight of the target date (Unix seconds)
 * @returns {{ start: number, end: number, durationHours: number } | null}
 */
function getNextDarkWindow(lat, lon, dateTimestamp) {
  try {
    var startOfDay = new Date(dateTimestamp);
    startOfDay.setHours(0, 0, 0, 0);
    var dayStart = Math.floor(startOfDay.getTime() / 1000);

    // Sample every 10 minutes through the 24h window.
    var step = 600;
    var samples = 144;
    var darkStart = null;
    var darkEnd = null;
    var lastDark = false;

    for (var i = 0; i <= samples; i++) {
      var t = dayStart + i * step;
      var sun = getSunPosition(t, lat, lon);
      if (!sun) continue;
      var dark = sun.alt < -18 * Math.PI / 180;
      if (dark && !lastDark) {
        darkStart = t;
      } else if (!dark && lastDark && darkStart) {
        darkEnd = t;
        break;
      }
      lastDark = dark;
    }

    if (darkStart && !darkEnd) {
      darkEnd = dayStart + 86400;
    }

    if (darkStart && darkEnd && darkEnd > darkStart) {
      return {
        start: darkStart,
        end: darkEnd,
        durationHours: (darkEnd - darkStart) / 3600
      };
    }
  } catch (_) {}
  return null;
}

/**
 * Compute sun declination for a given UTC timestamp.
 *
 * @param {number} utcTimestamp - Unix timestamp in seconds
 * @returns {number | null} Declination in decimal degrees
 */
function getSunDeclination(utcTimestamp) {
  try {
    if (typeof Body === 'undefined' || typeof Search === 'undefined') return null;
    var observer = new ObservationLocation(0, 0);
    var sun = new Equator(Body.Sun, utcTimestamp, observer);
    return sun.dec * 180 / Math.PI;
  } catch (_) { return null; }
}

/**
 * Compute a composite visibility score for an observation target.
 *
 * Combines:
 *   - Astronomical suitability (altitude, airmass)
 *   - Weather (cloud cover %, humidity %)
 *   - Light pollution (Bortle class 1-9)
 *   - Moon interference (illumination %, altitude)
 *
 * @param {Object} opts
 * @param {number} opts.altDeg - Target altitude in degrees
 * @param {number} [opts.airmass] - Airmass (lower is better)
 * @param {number} [opts.cloudCoverPct=0] - Cloud cover percentage 0-100
 * @param {number} [opts.humidityPct=0] - Humidity percentage 0-100
 * @param {number} [opts.bortleClass=5] - Bortle class 1 (excellent) to 9 (inner city)
 * @param {number} [opts.moonIllumPct=0] - Moon illumination percentage 0-100
 * @param {number} [opts.moonAltDeg=0] - Moon altitude in degrees
 * @returns {{ score: number, label: string, band: string }}
 *   score is 0-100, label is "Excellent"/"Good"/"Moderate"/"Poor",
 *   band is "excellent"/"good"/"moderate"/"poor"
 */
function computeVisibilityScore(opts) {
  var altDeg = Math.max(0, opts.altDeg || 0);
  var cloudCoverPct = Math.min(100, Math.max(0, opts.cloudCoverPct || 0));
  var humidityPct = Math.min(100, Math.max(0, opts.humidityPct || 0));
  var bortleClass = Math.min(9, Math.max(1, opts.bortleClass || 5));
  var moonIllumPct = Math.min(100, Math.max(0, opts.moonIllumPct || 0));
  var moonAltDeg = opts.moonAltDeg || 0;

  // Astronomical component (0-100)
  var altScore = Math.min(100, Math.round((altDeg / 90) * 100));
  var airmassPenalty = 0;
  if (opts.airmass && opts.airmass > 1) {
    airmassPenalty = Math.min(25, Math.round((opts.airmass - 1) * 12));
  }
  var astroScore = Math.max(0, altScore - airmassPenalty);

  // Weather component (0-100)
  var cloudPenalty = cloudCoverPct * 0.6;
  var humidityPenalty = Math.max(0, humidityPct - 70) * 0.5;
  var weatherScore = Math.max(0, Math.min(100, 100 - cloudPenalty - humidityPenalty));

  // Light pollution component (0-100)
  // Bortle 1 = 100, Bortle 9 = 10
  var lightScore = Math.max(10, 100 - (bortleClass - 1) * 12);

  // Moon interference component (0-100)
  var moonPenalty = 0;
  if (moonAltDeg > 0) {
    moonPenalty = (moonIllumPct / 100) * 40;
  }
  var moonScore = Math.max(0, 100 - moonPenalty);

  // Weighted composite
  var score = Math.round(
    astroScore * 0.35 +
    weatherScore * 0.30 +
    lightScore * 0.20 +
    moonScore * 0.15
  );

  score = Math.max(0, Math.min(100, score));

  var label = 'Poor';
  var band = 'poor';
  if (score >= 80) { label = 'Excellent'; band = 'excellent'; }
  else if (score >= 65) { label = 'Good'; band = 'good'; }
  else if (score >= 50) { label = 'Moderate'; band = 'moderate'; }

  return { score: score, label: label, band: band };
}

/**
 * Build ranked observation recommendations for a location/preset.
 *
 * Data pipeline: location + preset → catalog + planet positions → alt/az →
 * visibility score → sorted top-N. Reuses ObservationCatalog for static
 * data and ObservationMath for positions/scoring. Falls back to window
 * bridges in the browser bundle where direct imports are stripped.
 *
 * @param {Object} opts
 * @param {number} opts.lat - Observer latitude
 * @param {number} opts.lon - Observer longitude
 * @param {string} [opts.preset='naked-eye'] - Magnitude preset key
 * @param {number} [opts.utcTimestamp] - Unix timestamp (seconds); defaults to now
 * @param {Object} [opts.enriched] - Enriched sky payload from AstroEventsService
 * @param {number} [opts.limit=20] - Max recommendations to return
 * @returns {Array<Object>} Ranked observable objects with visibility metadata
 */
function buildObservationRecommendations(opts) {
  opts = opts || {};
  var lat = opts.lat != null ? opts.lat : 40;
  var lon = opts.lon != null ? opts.lon : -3.7;
  var preset = opts.preset || 'naked-eye';
  var utcTimestamp = opts.utcTimestamp || Math.floor(Date.now() / 1000);
  var enriched = opts.enriched || null;
  var limit = opts.limit || 20;

  // Resolve preset config from window bridge (browser) or direct import (server).
  var presetConfig = null;
  try {
    if (typeof window !== 'undefined' && window.ObservationCatalog && window.ObservationCatalog.MAGNITUDE_PRESETS) {
      presetConfig = window.ObservationCatalog.MAGNITUDE_PRESETS[preset] || window.ObservationCatalog.MAGNITUDE_PRESETS['naked-eye'];
    }
  } catch (_) {}
  if (!presetConfig) {
    // Server-side fallback (direct import would be stripped in browser bundle).
    var defaults = { 'naked-eye': { maxMagnitude: 6.0 }, 'binoculars': { maxMagnitude: 9.5 }, 'telescope': { maxMagnitude: 13.0 } };
    presetConfig = defaults[preset] || defaults['naked-eye'];
  }
  var maxMag = presetConfig.maxMagnitude != null ? presetConfig.maxMagnitude : 6.0;

  // Collect candidates: static catalog + dynamic solar-system objects
  // (Sun, Moon, and planets).
  var staticObjects = [];
  try {
    if (typeof window !== 'undefined' && window.ObservationCatalog && typeof window.ObservationCatalog.getAllStaticObjects === 'function') {
      staticObjects = window.ObservationCatalog.getAllStaticObjects();
    }
  } catch (_) {}

  var solarSystemPositions = [];
  try {
    if (typeof window !== 'undefined' && window.ObservationMath && typeof window.ObservationMath.getSolarSystemPositions === 'function') {
      solarSystemPositions = window.ObservationMath.getSolarSystemPositions(utcTimestamp, lat, lon);
    }
  } catch (_) {}

  var solarSystemEntries = [];
  try {
    if (typeof window !== 'undefined' && window.ObservationCatalog && typeof window.ObservationCatalog.buildSolarSystemEntries === 'function') {
      solarSystemEntries = window.ObservationCatalog.buildSolarSystemEntries(solarSystemPositions);
    }
  } catch (_) {}

  var candidates = staticObjects.concat(solarSystemEntries);

  // Weather / moon / light-pollution context from enriched sky.
  var moonAlt = 0;
  var moonIllum = 0;
  var cloudCover = 0;
  var humidity = 0;
  var bortle = 5;
  try {
    if (enriched && enriched.moon) {
      if (typeof enriched.moon.altitude === 'number') moonAlt = enriched.moon.altitude;
      if (typeof enriched.moon.illumination === 'number') moonIllum = enriched.moon.illumination;
    }
    if (enriched && enriched.conditions) {
      if (typeof enriched.conditions.cloudCoverPct === 'number') cloudCover = enriched.conditions.cloudCoverPct;
      if (typeof enriched.conditions.humidityPct === 'number') humidity = enriched.conditions.humidityPct;
      if (typeof enriched.conditions.bortleClass === 'number') bortle = enriched.conditions.bortleClass;
    }
  } catch (_) {}

  // Compute alt/az, airmass, visibility score for each candidate.
  var results = [];
  for (var i = 0; i < candidates.length; i++) {
    var obj = candidates[i];
    if (obj.magnitude > maxMag) continue;

    var pos = null;
    try {
      if (typeof window !== 'undefined' && window.ObservationCatalog && typeof window.ObservationCatalog.computeAltAz === 'function') {
        pos = window.ObservationCatalog.computeAltAz(obj.ra, obj.dec, lat, lon, utcTimestamp);
      }
    } catch (_) {}

    if (!pos || pos.altitude < 0) continue;

    obj._alt = pos.altitude;
    obj._az = pos.azimuth;
    obj._airmass = pos.airmass;

    var visScore = computeVisibilityScore({
      altDeg: pos.altitude,
      airmass: pos.airmass,
      cloudCoverPct: cloudCover,
      humidityPct: humidity,
      bortleClass: bortle,
      moonIllumPct: moonIllum,
      moonAltDeg: moonAlt
    });

    obj.visibilityScore = visScore;
    results.push(obj);
  }

  // Sort by visibility score desc, then magnitude (brighter first).
  results.sort(function (a, b) {
    var va = a.visibilityScore ? a.visibilityScore.score : 0;
    var vb = b.visibilityScore ? b.visibilityScore.score : 0;
    if (vb !== va) return vb - va;
    return (a.magnitude || 99) - (b.magnitude || 99);
  });

  return results.slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────
// Self-contained low-precision astronomy (no engine, no API, browser-safe)
// ─────────────────────────────────────────────────────────────────────────
// The astronomy-engine import is stripped from the browser bundle, so the
// engine-backed functions above return null/[] on the client. The functions
// below are pure spherical/Keplerian math that run identically everywhere:
//
//   - getApproxPlanetRaDec(): JPL Keplerian elements ("Approximate Positions
//     of the Planets", Standish & Williams 1992, 1800-2050 AD validity) for
//     the 8 planets, the Sun (exact — it is the negation of Earth's
//     heliocentric vector), and the Moon (Schlyter low-precision theory with
//     the principal perturbations). Verified against astronomy-engine v2:
//     planets 0.01–0.7°, Sun ≈ 0°, Moon ≈ 0.5–1.7°.
//   - computeAltAzDeg(): spherical alt/az/airmass from RA/Dec + observer.
//   - computeMoonIlluminationPct(): synodic-phase illumination 0–100.
//   - getNightWindow(): local civil-dark (sun < −6°) hourly window.
//   - getPlanetAltitudeCurve(): hourly night altitude curve for any major
//     solar-system body (Sun, Moon, or the 7 planets).
//   - computeDeepSkyVisibility(): "visible tonight" sweep for one catalog
//     object (alt ≥ 30°, airmass ≤ 2.0) + moon-bright advisory.
// ─────────────────────────────────────────────────────────────────────────

/** Normalize an angle to [0, 360). */
function _obsRev(x) {
  return x - Math.floor(x / 360.0) * 360.0;
}

/** Solve Kepler's equation M = E − e·sinE (e dimensionless, M radians). */
function _obsKeplerE(Mrad, e) {
  var E = Mrad + e * Math.sin(Mrad);
  for (var i = 0; i < 30; i++) {
    var dM = Mrad - (E - e * Math.sin(E));
    var dE = dM / (1 - e * Math.cos(E));
    E += dE;
    if (Math.abs(dE) < 1e-9) break;
  }
  return E;
}

/**
 * JPL Keplerian elements + rates (1800–2050 AD validity), mean ecliptic
 * and equinox of J2000. Each entry: [value, rate-per-century].
 * Source: ssd.jpl.nasa.gov/planets/approx_pos.html (Standish & Williams).
 */
var _OBS_JPL_ELEMENTS = {
  Mercury: { a: [0.38709927, 0.00000037], e: [0.20563593, 0.00001906], I: [7.00497902, -0.00594749], L: [252.25032350, 149472.67411175], wbar: [77.45779628, 0.16047689], W: [48.33076593, -0.12534081] },
  Venus: { a: [0.72333566, 0.00000390], e: [0.00677672, -0.00004107], I: [3.39467605, -0.00078890], L: [181.97909950, 58517.81538729], wbar: [131.60246718, 0.00268329], W: [76.67984255, -0.27769418] },
  Earth: { a: [1.00000261, 0.00000562], e: [0.01671123, -0.00004392], I: [-0.00001531, -0.01294668], L: [100.46457166, 35999.37244981], wbar: [102.93768193, 0.32327364], W: [0.0, 0.0] },
  Mars: { a: [1.52371034, 0.00001847], e: [0.09339410, 0.00007882], I: [1.84969142, -0.00813131], L: [-4.55343205, 19140.30268499], wbar: [-23.94362959, 0.44441088], W: [49.55953891, -0.29257343] },
  Jupiter: { a: [5.20288700, -0.00011607], e: [0.04838624, -0.00013253], I: [1.30439695, -0.00183714], L: [34.39644051, 3034.74612775], wbar: [14.72847983, 0.21252668], W: [100.47390909, 0.20469106] },
  Saturn: { a: [9.53667594, -0.00125060], e: [0.05386179, -0.00050991], I: [2.48599187, 0.00193609], L: [49.95424423, 1222.49362201], wbar: [92.59887831, -0.41897216], W: [113.66242448, -0.28867794] },
  Uranus: { a: [19.18916464, -0.00196176], e: [0.04725744, -0.00004397], I: [0.77263783, -0.00242939], L: [313.23810451, 428.48202785], wbar: [170.95427630, 0.40805281], W: [74.01692503, 0.04240589] },
  Neptune: { a: [30.06992276, 0.00026291], e: [0.00859048, 0.00005105], I: [1.77004347, 0.00035372], L: [-55.12002969, 218.45945325], wbar: [44.96476227, -0.32241464], W: [131.78422574, -0.00508664] }
};

/** Optional M corrections for Jupiter–Neptune (JPL Table 2b). */
var _OBS_M_CORR = {
  Jupiter: { b: -0.00012452, c: 0.06064060, s: -0.35635438, f: 38.35125000 },
  Saturn: { b: 0.00025899, c: -0.13434469, s: 0.87320147, f: 38.35125000 },
  Uranus: { b: 0.00058331, c: -0.97731848, s: 0.17689245, f: 7.67025000 },
  Neptune: { b: -0.00041348, c: 0.68346318, s: -0.10162547, f: 7.67025000 }
};

/** Obliquity of the ecliptic at J2000 (degrees). */
var _OBS_EPS_J2000 = 23.43928;

/**
 * Heliocentric equatorial (J2000) vector for a JPL planet at time T
 * (Julian centuries past J2000.0). Internal — planets only.
 */
function _obsHelioEq(name, T) {
  var el = _OBS_JPL_ELEMENTS[name];
  if (!el) return null;
  var a = el.a[0] + el.a[1] * T;
  var e = el.e[0] + el.e[1] * T;
  var I = el.I[0] + el.I[1] * T;
  var L = el.L[0] + el.L[1] * T;
  var wbar = el.wbar[0] + el.wbar[1] * T;
  var W = el.W[0] + el.W[1] * T;
  var omega = _obsRev(wbar - W) * Math.PI / 180;
  var Mdeg = _obsRev(L - wbar);
  var mc = _OBS_M_CORR[name];
  if (mc) Mdeg = _obsRev(Mdeg + mc.b * T * T + mc.c * Math.cos(mc.f * T) + mc.s * Math.sin(mc.f * T));
  var Mraw = Mdeg > 180 ? Mdeg - 360 : Mdeg;
  var Mrad = Mraw * Math.PI / 180;
  // Kepler's equation with e* = 57.29578·e (JPL convention).
  var eStar = 57.29578 * e;
  var E = Mrad + eStar * Math.sin(Mrad) * Math.PI / 180;
  for (var i = 0; i < 30; i++) {
    var dM = Mrad - (E - eStar * Math.sin(E) * Math.PI / 180);
    var dE = dM / (1 - e * Math.cos(E));
    E += dE;
    if (Math.abs(dE) < 1e-9) break;
  }
  var xp = a * (Math.cos(E) - e);
  var yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  var cosW = Math.cos(W * Math.PI / 180);
  var sinW = Math.sin(W * Math.PI / 180);
  var cosI = Math.cos(I * Math.PI / 180);
  var sinI = Math.sin(I * Math.PI / 180);
  var cosw = Math.cos(omega);
  var sinw = Math.sin(omega);
  var xEcl = (cosw * cosW - sinw * sinW * cosI) * xp + (-sinw * cosW - cosw * sinW * cosI) * yp;
  var yEcl = (cosw * sinW + sinw * cosW * cosI) * xp + (-sinw * sinW + cosw * cosW * cosI) * yp;
  var zEcl = (sinw * sinI) * xp + (cosw * sinI) * yp;
  var epsR = _OBS_EPS_J2000 * Math.PI / 180;
  return {
    x: xEcl,
    y: Math.cos(epsR) * yEcl - Math.sin(epsR) * zEcl,
    z: Math.sin(epsR) * yEcl + Math.cos(epsR) * zEcl
  };
}

/**
 * Low-precision geocentric RA/Dec for the Moon (Schlyter, with the
 * principal longitude/latitude/distance perturbations). Returns degrees.
 */
function _obsMoonRaDec(utcTimestamp) {
  var jd = utcTimestamp / 86400 + 2440587.5;
  var d = jd - 2451543.5; // Schlyter day number (epoch 1999 Dec 31.0 TDT)
  var deg = Math.PI / 180;
  var N = _obsRev(125.1228 - 0.0529538083 * d) * deg;
  var i = 5.1454 * deg;
  var w = _obsRev(318.0634 + 0.1643573223 * d) * deg;
  var a = 60.2666;
  var e = 0.054900;
  var M = _obsRev(115.3654 + 13.0649929509 * d) * deg;
  // Sun mean anomaly + mean longitude (Schlyter Sun elements, same d).
  var Ms = _obsRev(356.0470 + 0.9856002585 * d) * deg;
  var Ls = _obsRev(282.9404 + 4.70935e-5 * d + Ms * 180 / Math.PI) * deg;
  var Lm = N + w + M;
  var D = _obsRev((Ls - Lm) * 180 / Math.PI) * deg; // mean elongation
  var F = _obsRev((Lm - N) * 180 / Math.PI) * deg;  // argument of latitude
  var lonCorr = (-1.274 * Math.sin(M - 2 * D) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(Ms)
    - 0.059 * Math.sin(2 * M - 2 * D) - 0.057 * Math.sin(M - 2 * D + Ms) + 0.053 * Math.sin(M + 2 * D)
    + 0.046 * Math.sin(2 * D - Ms) + 0.041 * Math.sin(M - Ms) - 0.035 * Math.sin(D)
    - 0.031 * Math.sin(M + Ms) - 0.015 * Math.sin(2 * F - 2 * D) + 0.011 * Math.sin(M - 4 * D)) * deg;
  var latCorr = (-0.173 * Math.sin(F - 2 * D) - 0.055 * Math.sin(M - F - 2 * D)
    - 0.046 * Math.sin(M + F - 2 * D) + 0.033 * Math.sin(F + 2 * D) + 0.017 * Math.sin(2 * M + F)) * deg;
  var distCorr = -0.58 * Math.cos(M - 2 * D) - 0.46 * Math.cos(2 * D);
  var E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
  var xv = a * (Math.cos(E) - e);
  var yv = a * Math.sqrt(1 - e * e) * Math.sin(E);
  var v = Math.atan2(yv, xv);
  var r = Math.sqrt(xv * xv + yv * yv);
  var xh = r * (Math.cos(N) * Math.cos(v + w) - Math.sin(N) * Math.sin(v + w) * Math.cos(i));
  var yh = r * (Math.sin(N) * Math.cos(v + w) + Math.cos(N) * Math.sin(v + w) * Math.cos(i));
  var zh = r * Math.sin(v + w) * Math.sin(i);
  var lon = Math.atan2(yh, xh) + lonCorr;
  var lat = Math.atan2(zh, Math.sqrt(xh * xh + yh * yh)) + latCorr;
  var rho = r + distCorr;
  var oblecl = (23.4393 - 3.563e-7 * d) * deg;
  var xeq = rho * Math.cos(lon) * Math.cos(lat);
  var yeq = rho * (Math.sin(lon) * Math.cos(lat) * Math.cos(oblecl) - Math.sin(lat) * Math.sin(oblecl));
  var zeq = rho * (Math.sin(lon) * Math.cos(lat) * Math.sin(oblecl) + Math.sin(lat) * Math.cos(oblecl));
  return {
    ra: (_obsRev(Math.atan2(yeq, xeq) * 180 / Math.PI)),
    dec: Math.atan2(zeq, Math.sqrt(xeq * xeq + yeq * yeq)) * 180 / Math.PI
  };
}

/**
 * Approximate geocentric RA/Dec (degrees, J2000) for any major solar
 * system body — the Sun, the Moon, or the 7 planets (Mercury–Neptune).
 * No engine, no API: JPL Keplerian elements for the planets, the Earth
 * vector negated for the Sun, Schlyter low-precision theory for the Moon.
 *
 * @param {string} name - 'Sun' | 'Moon' | 'Mercury' … 'Neptune'
 * @param {number} utcTimestamp - Unix seconds
 * @returns {{ ra: number, dec: number } | null}
 */
function getApproxPlanetRaDec(name, utcTimestamp) {
  if (!name) return null;
  var n = String(name).charAt(0).toUpperCase() + String(name).slice(1).toLowerCase();
  var jd = utcTimestamp / 86400 + 2440587.5;
  var T = (jd - 2451545.0) / 36525;
  if (n === 'Sun') {
    var earthSun = _obsHelioEq('Earth', T);
    if (!earthSun) return null;
    return {
      ra: _obsRev(Math.atan2(-earthSun.y, -earthSun.x) * 180 / Math.PI),
      dec: Math.atan2(-earthSun.z, Math.sqrt(earthSun.x * earthSun.x + earthSun.y * earthSun.y)) * 180 / Math.PI
    };
  }
  if (n === 'Moon') return _obsMoonRaDec(utcTimestamp);
  if (!_OBS_JPL_ELEMENTS[n]) return null;
  var earth = _obsHelioEq('Earth', T);
  var p = _obsHelioEq(n, T);
  if (!earth || !p) return null;
  var xg = p.x - earth.x;
  var yg = p.y - earth.y;
  var zg = p.z - earth.z;
  return {
    ra: _obsRev(Math.atan2(yg, xg) * 180 / Math.PI),
    dec: Math.atan2(zg, Math.sqrt(xg * xg + yg * yg)) * 180 / Math.PI
  };
}

/** Approximate local sidereal time (degrees) for a UTC instant + longitude. */
function _obsLstDeg(utcTimestamp, lonDeg) {
  var jd = (utcTimestamp / 86400) + 2440587.5;
  var T = (jd - 2451545.0) / 36525;
  var gst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T;
  gst = _obsRev(gst);
  return _obsRev(gst + lonDeg);
}

/**
 * Pure spherical altitude/azimuth/airmass for an RA/Dec at a UTC instant.
 * Identical math to ObservationCatalog.computeAltAz()'s fallback branch,
 * self-contained so it works in the browser bundle with no engine.
 *
 * @returns {{ altitude: number, azimuth: number, airmass: number } | null}
 */
function computeAltAzDeg(raDeg, decDeg, latDeg, lonDeg, utcTimestamp) {
  if (raDeg == null || decDeg == null || latDeg == null || lonDeg == null || utcTimestamp == null) return null;
  try {
    var lst = _obsLstDeg(utcTimestamp, lonDeg);
    var ha = lst - raDeg;
    if (ha > 180) ha -= 360;
    if (ha < -180) ha += 360;
    var latRad = latDeg * Math.PI / 180;
    var decRad = decDeg * Math.PI / 180;
    var haRad = ha * Math.PI / 180;
    var sinAlt = Math.sin(latRad) * Math.sin(decRad) + Math.cos(latRad) * Math.cos(decRad) * Math.cos(haRad);
    var alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * 180 / Math.PI;
    var cosAz = (Math.sin(decRad) - Math.sin(latRad) * sinAlt) / (Math.cos(latRad) * Math.cos(alt * Math.PI / 180));
    var az = Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180 / Math.PI;
    if (Math.sin(haRad) > 0) az = 360 - az;
    var airmass = alt > 0 ? 1 / Math.cos((90 - alt) * Math.PI / 180) : 999;
    return { altitude: alt, azimuth: az, airmass: airmass };
  } catch (_) { return null; }
}

/**
 * Approximate moon illumination percentage (0–100) from the synodic
 * phase age. Good to a few percent — plenty for moon-aversion advice.
 */
function computeMoonIlluminationPct(utcTimestamp) {
  // New moon reference: 2000 Jan 6 18:14 UTC (JD 2451550.26).
  var d = (utcTimestamp - 946728000) / 86400;
  var synodic = 29.530588853;
  var age = ((d - (2451550.26 - 2451545.0)) % synodic + synodic) % synodic;
  var phase = age / synodic; // 0 = new, 0.5 = full
  return Math.round((1 - Math.cos(2 * Math.PI * phase)) / 2 * 100);
}

/**
 * Local night (civil-dark) hourly window around a date: every sample
 * where the Sun is below `darkAltDeg` (default −6° civil darkness).
 * Sampled hourly from local midnight −6h to local midnight +18h.
 *
 * @returns {{ start: number, end: number, samples: Array<{ t: number, sunAlt: number }> } | null}
 */
function getNightWindow(lat, lon, date, opts) {
  opts = opts || {};
  var darkAlt = opts.darkAltDeg != null ? opts.darkAltDeg : -6;
  var stepMs = (opts.stepMinutes != null ? opts.stepMinutes : 60) * 60000;
  if (lat == null || lon == null) return null;
  var ref = date instanceof Date ? date : new Date();
  var localMidnight = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
  var start = localMidnight.getTime() - 6 * 3600000;
  var samples = [];
  for (var i = 0; i < 24; i++) {
    var t = start + i * stepMs;
    var sun = getApproxPlanetRaDec('Sun', Math.floor(t / 1000));
    if (!sun) continue;
    var pos = computeAltAzDeg(sun.ra, sun.dec, lat, lon, Math.floor(t / 1000));
    if (!pos) continue;
    samples.push({ t: t, sunAlt: pos.altitude });
  }
  var night = samples.filter(function (s) { return s.sunAlt < darkAlt; });
  if (!night.length) return null;
  return {
    start: night[0].t,
    end: night[night.length - 1].t,
    samples: night
  };
}

/**
 * Hourly night altitude curve for any major solar-system body (Sun,
 * Moon, or a planet). Computed locally — no engine, no API — and meant
 * to be cached by callers (e.g. `td_near_events_planet_curves`) for an
 * hour so re-renders don't recompute it.
 *
 * @param {string} name - 'Sun' | 'Moon' | 'Mercury' … 'Neptune'
 * @param {number} lat
 * @param {number} lon
 * @param {Date} [date] - reference date (default now)
 * @param {Object} [opts] - { stepMinutes=60, darkAltDeg=-6 }
 * @returns {Object|null} { name, points: [{t, alt, az, sunAlt}], start, end,
 *   maxAlt, maxAt, above10, above20, above30 }
 */
function getPlanetAltitudeCurve(name, lat, lon, date, opts) {
  opts = opts || {};
  var stepMinutes = opts.stepMinutes != null ? opts.stepMinutes : 60;
  var ref = date instanceof Date ? date : new Date();
  var window = getNightWindow(lat, lon, ref, { stepMinutes: stepMinutes, darkAltDeg: opts.darkAltDeg });
  if (!window) return null;
  var points = [];
  var maxAlt = -Infinity;
  var maxAt = null;
  for (var i = 0; i < window.samples.length; i++) {
    var s = window.samples[i];
    var tSec = Math.floor(s.t / 1000);
    var body = getApproxPlanetRaDec(name, tSec);
    if (!body) return null;
    var pos = computeAltAzDeg(body.ra, body.dec, lat, lon, tSec);
    if (!pos) continue;
    var pt = { t: s.t, alt: pos.altitude, az: pos.azimuth, sunAlt: s.sunAlt };
    points.push(pt);
    if (pos.altitude > maxAlt) { maxAlt = pos.altitude; maxAt = s.t; }
  }
  if (!points.length) return null;
  var above10 = 0, above20 = 0, above30 = 0;
  for (var p = 0; p < points.length; p++) {
    if (points[p].alt >= 10) above10++;
    if (points[p].alt >= 20) above20++;
    if (points[p].alt >= 30) above30++;
  }
  return {
    name: name,
    points: points,
    start: points[0].t,
    end: points[points.length - 1].t,
    maxAlt: Math.round(maxAlt * 10) / 10,
    maxAt: maxAt,
    above10: above10,
    above20: above20,
    above30: above30
  };
}

/**
 * "Visible tonight" check for one deep-sky catalog object: does it clear
 * alt ≥ 30° with airmass ≤ 2.0 during the night, and is the Moon dim
 * enough (< 50% illumination) to make it worth recommending?
 *
 * @param {Object} entry - catalog object: { ra (deg), dec (deg), ... }
 * @param {number} lat
 * @param {number} lon
 * @param {Date} [date]
 * @param {Object} [enrichedSky] - optional { moon: { illumination } } to
 *   override the local synodic-phase estimate.
 * @returns {Object|null}
 */
function computeDeepSkyVisibility(entry, lat, lon, date, enrichedSky) {
  if (!entry || typeof entry.ra !== 'number' || typeof entry.dec !== 'number' || lat == null || lon == null) return null;
  var ref = date instanceof Date ? date : new Date();
  var window = getNightWindow(lat, lon, ref, { stepMinutes: 60 });
  if (!window) return null;
  var wellPlaced = false;
  var bestAlt = -Infinity;
  var bestAt = null;
  var firstAt = null;
  var lastAt = null;
  for (var i = 0; i < window.samples.length; i++) {
    var s = window.samples[i];
    var tSec = Math.floor(s.t / 1000);
    var pos = computeAltAzDeg(entry.ra, entry.dec, lat, lon, tSec);
    if (!pos) continue;
    if (pos.altitude > bestAlt) { bestAlt = pos.altitude; bestAt = s.t; }
    if (pos.altitude >= 30 && pos.airmass <= 2.0) {
      if (!wellPlaced) firstAt = s.t;
      lastAt = s.t;
      wellPlaced = true;
    }
  }
  var moonIllumPct = null;
  try {
    if (enrichedSky && enrichedSky.moon && typeof enrichedSky.moon.illumination === 'number') {
      moonIllumPct = enrichedSky.moon.illumination;
    }
  } catch (_) {}
  if (moonIllumPct == null) moonIllumPct = computeMoonIlluminationPct(Math.floor((ref.getTime() || Date.now()) / 1000));
  var moonOk = moonIllumPct < 50;
  return {
    visibleTonight: wellPlaced && moonOk,
    wellPlaced: wellPlaced,
    windowStart: firstAt,
    windowEnd: lastAt,
    bestAlt: Math.round(bestAlt * 10) / 10,
    bestAt: bestAt,
    moonIllumPct: moonIllumPct,
    moonOk: moonOk,
    advisory: (wellPlaced && !moonOk) ? 'moon-bright' : null
  };
}

export {
  getSunPosition,
  getMoonPosition,
  getPlanetPositions,
  getSolarSystemPositions,
  getNextDarkWindow,
  getSunDeclination,
  computeVisibilityScore,
  buildObservationRecommendations,
  getApproxPlanetRaDec,
  computeAltAzDeg,
  computeMoonIlluminationPct,
  getNightWindow,
  getPlanetAltitudeCurve,
  computeDeepSkyVisibility
};

// Bridge: attaches to `window.ObservationMath` when a window exists.
// Classic include-pipeline consumers (Near Events widgets) read
// the canonical observation math through this bridge.
if (typeof window !== 'undefined') {
  window.ObservationMath = {
    getSunPosition: getSunPosition,
    getMoonPosition: getMoonPosition,
    getPlanetPositions: getPlanetPositions,
    getSolarSystemPositions: getSolarSystemPositions,
    getNextDarkWindow: getNextDarkWindow,
    getSunDeclination: getSunDeclination,
    computeVisibilityScore: computeVisibilityScore,
    buildObservationRecommendations: buildObservationRecommendations,
    getApproxPlanetRaDec: getApproxPlanetRaDec,
    computeAltAzDeg: computeAltAzDeg,
    computeMoonIlluminationPct: computeMoonIlluminationPct,
    getNightWindow: getNightWindow,
    getPlanetAltitudeCurve: getPlanetAltitudeCurve,
    computeDeepSkyVisibility: computeDeepSkyVisibility
  };
}
