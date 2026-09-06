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

  // Collect candidates: static catalog + dynamic planets.
  var staticObjects = [];
  try {
    if (typeof window !== 'undefined' && window.ObservationCatalog && typeof window.ObservationCatalog.getAllStaticObjects === 'function') {
      staticObjects = window.ObservationCatalog.getAllStaticObjects();
    }
  } catch (_) {}

  var planetPositions = [];
  try {
    planetPositions = getPlanetPositions(utcTimestamp, lat, lon);
  } catch (_) {}

  var planetEntries = [];
  try {
    if (typeof window !== 'undefined' && window.ObservationCatalog && typeof window.ObservationCatalog.buildPlanetEntries === 'function') {
      planetEntries = window.ObservationCatalog.buildPlanetEntries(planetPositions);
    }
  } catch (_) {}

  var candidates = staticObjects.concat(planetEntries);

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

export {
  getSunPosition,
  getMoonPosition,
  getPlanetPositions,
  getNextDarkWindow,
  getSunDeclination,
  computeVisibilityScore,
  buildObservationRecommendations
};

// Bridge: attaches to `window.ObservationMath` when a window exists.
// Classic include-pipeline consumers (Near Events widgets) read
// the canonical observation math through this bridge.
if (typeof window !== 'undefined') {
  window.ObservationMath = {
    getSunPosition: getSunPosition,
    getMoonPosition: getMoonPosition,
    getPlanetPositions: getPlanetPositions,
    getNextDarkWindow: getNextDarkWindow,
    getSunDeclination: getSunDeclination,
    computeVisibilityScore: computeVisibilityScore,
    buildObservationRecommendations: buildObservationRecommendations
  };
}
