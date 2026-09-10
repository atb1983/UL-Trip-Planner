/**
 * src/services/ObservationCatalog.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Static observation catalog for the Observation Planner.
 *
 * Provides:
 *   - Bright stars with RA/Dec, magnitude, constellation
 *   - Messier / NGC highlights with RA/Dec, magnitude, size, type
 *   - Naked-eye planet magnitude table
 *
 * No network calls. No API keys. Pure data module.
 *
 * Coordinate system: RA/Dec in decimal degrees, epoch J2000.
 * Magnitude: apparent V-band magnitude. Lower = brighter.
 * Size: angular size in arcminutes where available.
 */

'use strict';

/**
 * Compute altitude and azimuth for an object at RA/Dec from an observer's
 * lat/lon at a given UTC time.
 *
 * Uses astronomy-engine if available (server-side); falls back to a simple
 * spherical astronomy approximation in the browser bundle where the npm
 * module is stripped.
 *
 * @param {number} raDeg - Right ascension in decimal degrees (0-360)
 * @param {number} decDeg - Declination in decimal degrees (-90 to +90)
 * @param {number} latDeg - Observer latitude in decimal degrees
 * @param {number} lonDeg - Observer longitude in decimal degrees
 * @param {number} utcTimestamp - Unix timestamp in seconds
 * @returns {{ altitude: number, azimuth: number, airmass: number } | null}
 */
function computeAltAz(raDeg, decDeg, latDeg, lonDeg, utcTimestamp) {
  try {
    if (typeof Body === 'function' && typeof Search === 'function') {
      var observer = new ObservationLocation(latDeg, lonDeg);
      var target = new Equator(raDeg, decDeg, utcTimestamp, observer);
      var topo = new Topocentric(observer, target);
      var eq = topo.equ;
      return {
        altitude: eq.alt,
        azimuth: eq.az,
        airmass: eq.alt > 0 ? 1 / Math.cos((90 - eq.alt) * Math.PI / 180) : 999
      };
    }
  } catch (_) {}

  // Fallback: simple spherical astronomy approximation.
  // Compute local sidereal time, then hour angle, then altitude/azimuth.
  try {
    var lst = _approxLST(utcTimestamp, lonDeg);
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
  } catch (_) {}
  return null;
}

/**
 * Approximate local sidereal time in decimal degrees.
 * Good enough for observation planning (± a few arcseconds for nearby dates).
 */
function _approxLST(utcTimestamp, lonDeg) {
  var jd = (utcTimestamp / 86400) + 2440587.5;
  var T = (jd - 2451545.0) / 36525;
  var gst = 280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T;
  gst = ((gst % 360) + 360) % 360;
  var lst = gst + lonDeg;
  return ((lst % 360) + 360) % 360;
}

/**
 * Filter catalog objects by:
 *   - minimum altitude above horizon (default 0°)
 *   - maximum airmass (default 10, i.e. alt > ~84°; use higher for wider acceptance)
 *   - maximum magnitude (lower = brighter; default 6.0 = naked-eye limit)
 *
 * @param {Array} catalogEntries
 * @param {number} latDeg
 * @param {number} lonDeg
 * @param {number} utcTimestamp
 * @param {Object} opts
 * @returns {Array}
 */
function filterObservable(catalogEntries, latDeg, lonDeg, utcTimestamp, opts) {
  opts = opts || {};
  var minAlt = opts.minAltitude != null ? opts.minAltitude : 0;
  var maxAirmass = opts.maxAirmass != null ? opts.maxAirmass : 10;
  var maxMag = opts.maxMagnitude != null ? opts.maxMagnitude : 6.0;
  var out = [];
  for (var i = 0; i < catalogEntries.length; i++) {
    var obj = catalogEntries[i];
    if (obj.magnitude > maxMag) continue;
    var pos = computeAltAz(obj.ra, obj.dec, latDeg, lonDeg, utcTimestamp);
    if (!pos || pos.altitude < minAlt || pos.airmass > maxAirmass) continue;
    obj._alt = pos.altitude;
    obj._az = pos.azimuth;
    obj._airmass = pos.airmass;
    out.push(obj);
  }
  out.sort(function (a, b) {
    if (a.type === 'planet' && b.type !== 'planet') return -1;
    if (a.type !== 'planet' && b.type === 'planet') return 1;
    return (a.magnitude || 99) - (b.magnitude || 99);
  });
  return out;
}

/**
 * Magnitude cutoff presets for common observing modes.
 *
 * naked-eye: ~6.0 mag (dark rural sky)
 * binoculars: ~9.5 mag (50mm binoculars)
 * telescope: ~13.0 mag (8" SCT, 30s exposure)
 */
var MAGNITUDE_PRESETS = {
  'naked-eye': { maxMagnitude: 6.0, label: 'Naked eye', description: 'Dark rural sky, no optics' },
  'binoculars': { maxMagnitude: 9.5, label: 'Binoculars', description: '50mm binoculars, dark sky' },
  'telescope': { maxMagnitude: 13.0, label: 'Telescope', description: '8" telescope, 30s exposure' }
};

/**
 * Static planet magnitude table (approximate, worst-case / best-case range).
 * Source: NASA/JPL fact sheets + SIMBAD.
 * Magnitude varies with phase/distance; these are representative bright values.
 */
var PLANET_MAGNITUDES = {
  mercury: { min: -2.4, max: 5.7, typical: -1.9 },
  venus:   { min: -4.9, max: -3.8, typical: -4.6 },
  mars:    { min: -2.9, max: 1.8, typical: -1.5 },
  jupiter: { min: -2.9, max: -1.6, typical: -2.5 },
  saturn:  { min: 0.5, max: 1.5, typical: 0.7 },
  uranus:  { min: 5.3, max: 5.9, typical: 5.7 },
  neptune: { min: 7.8, max: 8.0, typical: 7.9 }
};

/**
 * Sun reference data.
 * magnitude: apparent V-band magnitude (varies slightly with distance).
 * angularSize: typical angular diameter in arcseconds (varies 31'–32.5').
 */
var SUN_DATA = {
  magnitude: -26.74,
  magnitudeRange: { min: -26.74, max: -26.74, typical: -26.74 },
  angularSize: 1920
};

/**
 * Moon reference data.
 * magnitude: apparent V-band magnitude (varies with phase/distance).
 * angularSize: typical angular diameter in arcseconds (varies 29'–34').
 */
var MOON_DATA = {
  magnitude: -5.04,
  magnitudeRange: { min: -12.74, max: -5.04, typical: -5.04 },
  angularSize: 1800
};

/**
 * Approximate constellation lookup by right ascension.
 * Simplified for the ecliptic/zodiac constellations where Sun, Moon, and
 * planets are found.  Boundaries are in decimal degrees of RA.
 */
var CONSTELLATION_BY_RA = [
  { name: 'Pisces',      raMin: 330, raMax: 360 },
  { name: 'Aries',       raMin: 0,   raMax: 30 },
  { name: 'Taurus',      raMin: 30,  raMax: 60 },
  { name: 'Gemini',      raMin: 60,  raMax: 90 },
  { name: 'Cancer',      raMin: 90,  raMax: 120 },
  { name: 'Leo',         raMin: 120, raMax: 150 },
  { name: 'Virgo',       raMin: 150, raMax: 180 },
  { name: 'Libra',       raMin: 180, raMax: 210 },
  { name: 'Scorpius',    raMin: 210, raMax: 240 },
  { name: 'Ophiuchus',   raMin: 240, raMax: 255 },
  { name: 'Sagittarius', raMin: 255, raMax: 270 },
  { name: 'Capricornus', raMin: 270, raMax: 300 },
  { name: 'Aquarius',    raMin: 300, raMax: 330 }
];

function lookupConstellation(raDeg) {
  if (raDeg == null || isNaN(raDeg)) return '';
  var ra = ((raDeg % 360) + 360) % 360;
  for (var i = 0; i < CONSTELLATION_BY_RA.length; i++) {
    var c = CONSTELLATION_BY_RA[i];
    if (c.raMin < c.raMax) {
      if (ra >= c.raMin && ra < c.raMax) return c.name;
    } else {
      if (ra >= c.raMin || ra < c.raMax) return c.name;
    }
  }
  return '';
}

/**
 * Bright-star catalog (top ~40 naked-eye stars).
 * RA/Dec: J2000 decimal degrees.
 * magnitude: apparent V-band.
 */
var BRIGHT_STARS = [
  { id: 'sirius', name: 'Sirius', ra: 101.29, dec: -16.72, magnitude: -1.46, constellation: 'Canis Major', type: 'star' },
  { id: 'canopus', name: 'Canopus', ra: 95.99, dec: -52.70, magnitude: -0.74, constellation: 'Carina', type: 'star' },
  { id: 'arcturus', name: 'Arcturus', ra: 213.92, dec: 19.18, magnitude: -0.05, constellation: 'Boötes', type: 'star' },
  { id: 'vega', name: 'Vega', ra: 279.23, dec: 38.78, magnitude: 0.03, constellation: 'Lyra', type: 'star' },
  { id: 'capella', name: 'Capella', ra: 79.17, dec: 46.00, magnitude: 0.08, constellation: 'Auriga', type: 'star' },
  { id: 'rigel', name: 'Rigel', ra: 78.63, dec: -8.20, magnitude: 0.13, constellation: 'Orion', type: 'star' },
  { id: 'procyon', name: 'Procyon', ra: 114.83, dec: 5.22, magnitude: 0.34, constellation: 'Canis Minor', type: 'star' },
  { id: 'betelgeuse', name: 'Betelgeuse', ra: 88.79, dec: 7.41, magnitude: 0.50, constellation: 'Orion', type: 'star' },
  { id: 'achernar', name: 'Achernar', ra: 24.43, dec: -57.24, magnitude: 0.46, constellation: 'Eridanus', type: 'star' },
  { id: 'hadar', name: 'Hadar', ra: 210.96, dec: -60.37, magnitude: 0.61, constellation: 'Centaurus', type: 'star' },
  { id: 'altair', name: 'Altair', ra: 297.70, dec: 8.87, magnitude: 0.77, constellation: 'Aquila', type: 'star' },
  { id: 'aldebaran', name: 'Aldebaran', ra: 68.98, dec: 16.51, magnitude: 0.86, constellation: 'Taurus', type: 'star' },
  { id: 'antares', name: 'Antares', ra: 247.35, dec: -26.43, magnitude: 1.06, constellation: 'Scorpius', type: 'star' },
  { id: 'spica', name: 'Spica', ra: 201.30, dec: -11.16, magnitude: 0.97, constellation: 'Virgo', type: 'star' },
  { id: 'pollux', name: 'Pollux', ra: 116.33, dec: 28.03, magnitude: 1.14, constellation: 'Gemini', type: 'star' },
  { id: 'fomalhaut', name: 'Fomalhaut', ra: 344.41, dec: -29.62, magnitude: 1.16, constellation: 'Piscis Austrinus', type: 'star' },
  { id: 'deneb', name: 'Deneb', ra: 310.36, dec: 45.28, magnitude: 1.25, constellation: 'Cygnus', type: 'star' },
  { id: 'regulus', name: 'Regulus', ra: 152.09, dec: 11.97, magnitude: 1.36, constellation: 'Leo', type: 'star' },
  { id: 'adara', name: 'Adara', ra: 104.66, dec: -28.97, magnitude: 1.50, constellation: 'Canis Major', type: 'star' },
  { id: 'castor', name: 'Castor', ra: 113.65, dec: 31.89, magnitude: 1.58, constellation: 'Gemini', type: 'star' },
  { id: 'shaula', name: 'Shaula', ra: 264.33, dec: -37.10, magnitude: 1.63, constellation: 'Scorpius', type: 'star' },
  { id: 'bellatrix', name: 'Bellatrix', ra: 81.28, dec: 6.35, magnitude: 1.64, constellation: 'Orion', type: 'star' },
  { id: 'elnath', name: 'Elnath', ra: 81.57, dec: 28.61, magnitude: 1.65, constellation: 'Taurus', type: 'star' },
  { id: 'miaplacidus', name: 'Miaplacidus', ra: 138.30, dec: -69.72, magnitude: 1.68, constellation: 'Carina', type: 'star' },
  { id: 'alnilam', name: 'Alnilam', ra: 84.05, dec: -1.20, magnitude: 1.69, constellation: 'Orion', type: 'star' },
  { id: 'alnitak', name: 'Alnitak', ra: 85.19, dec: -1.94, magnitude: 1.77, constellation: 'Orion', type: 'star' },
  { id: 'alioth', name: 'Alioth', ra: 193.51, dec: 55.96, magnitude: 1.77, constellation: 'Ursa Major', type: 'star' },
  { id: 'dubhe', name: 'Dubhe', ra: 165.93, dec: 61.75, magnitude: 1.79, constellation: 'Ursa Major', type: 'star' },
  { id: 'mirfak', name: 'Mirfak', ra: 51.08, dec: 49.86, magnitude: 1.80, constellation: 'Perseus', type: 'star' },
  { id: 'mirzam', name: 'Mirzam', ra: 95.94, dec: -17.96, magnitude: 1.98, constellation: 'Canis Major', type: 'star' },
  { id: 'sadr', name: 'Sadr', ra: 305.56, dec: 40.26, magnitude: 2.23, constellation: 'Cygnus', type: 'star' },
  { id: 'eltanin', name: 'Eltanin', ra: 269.15, dec: 51.49, magnitude: 2.24, constellation: 'Draco', type: 'star' },
  { id: 'alhena', name: 'Alhena', ra: 99.43, dec: 16.40, magnitude: 1.93, constellation: 'Gemini', type: 'star' },
  { id: 'kaus-australis', name: 'Kaus Australis', ra: 276.04, dec: -34.38, magnitude: 1.85, constellation: 'Sagittarius', type: 'star' },
  { id: 'avior', name: 'Avior', ra: 125.63, dec: -59.51, magnitude: 1.86, constellation: 'Carina', type: 'star' },
  { id: 'menkalinan', name: 'Menkalinan', ra: 89.88, dec: 44.95, magnitude: 1.90, constellation: 'Auriga', type: 'star' },
  { id: 'atria', name: 'Atria', ra: 252.17, dec: -69.03, magnitude: 1.92, constellation: 'Triangulum Australe', type: 'star' },
  { id: 'alnaid', name: 'Al Naid', ra: 258.04, dec: -43.50, magnitude: 2.25, constellation: 'Carina', type: 'star' },
  { id: 'tet-car', name: 'Theta Carinae', ra: 157.37, dec: -64.39, magnitude: 2.76, constellation: 'Carina', type: 'star' },
  { id: 'muscida', name: 'Muscida', ra: 145.63, dec: 67.81, magnitude: 3.17, constellation: 'Ursa Major', type: 'star' }
];

/**
 * Small deep-sky catalog: bright Messier + NGC highlights.
 * RA/Dec: J2000 decimal degrees.
 * magnitude: apparent visual magnitude.
 * size: angular size in arcminutes (diameter for round objects).
 */
var DEEP_SKY = [
  { id: 'm31', name: 'M31', displayName: 'Andromeda Galaxy', ra: 10.68, dec: 41.27, magnitude: 3.4, size: 190, type: 'galaxy', constellation: 'Andromeda' },
  { id: 'm42', name: 'M42', displayName: 'Orion Nebula', ra: 83.82, dec: -5.39, magnitude: 4.0, size: 85, type: 'nebula', constellation: 'Orion' },
  { id: 'm45', name: 'M45', displayName: 'Pleiades', ra: 56.60, dec: 24.11, magnitude: 1.6, size: 110, type: 'open_cluster', constellation: 'Taurus' },
  { id: 'm51', name: 'M51', displayName: 'Whirlpool Galaxy', ra: 202.47, dec: 47.20, magnitude: 8.4, size: 11, type: 'galaxy', constellation: 'Canes Venatici' },
  { id: 'm101', name: 'M101', displayName: 'Pinwheel Galaxy', ra: 210.80, dec: 54.35, magnitude: 7.9, size: 28, type: 'galaxy', constellation: 'Ursa Major' },
  { id: 'ngc7000', name: 'NGC 7000', displayName: 'North America Nebula', ra: 315.75, dec: 44.33, magnitude: 4.0, size: 120, type: 'nebula', constellation: 'Cygnus' },
  { id: 'ngc869', name: 'NGC 869', displayName: 'h Persei Cluster', ra: 34.73, dec: 57.13, magnitude: 4.4, size: 30, type: 'open_cluster', constellation: 'Perseus' },
  { id: 'ngc884', name: 'NGC 884', displayName: 'chi Persei Cluster', ra: 35.08, dec: 57.15, magnitude: 4.4, size: 30, type: 'open_cluster', constellation: 'Perseus' },
  { id: 'ngc6871', name: 'NGC 6871', displayName: 'NGC 6871', ra: 303.15, dec: 35.77, magnitude: 5.2, size: 20, type: 'open_cluster', constellation: 'Cygnus' },
  { id: 'ngc6888', name: 'NGC 6888', displayName: 'Crescent Nebula', ra: 303.07, dec: 38.36, magnitude: 7.5, size: 18, type: 'nebula', constellation: 'Cygnus' },
  { id: 'm13', name: 'M13', displayName: 'Hercules Cluster', ra: 250.42, dec: 36.46, magnitude: 5.8, size: 20, type: 'globular_cluster', constellation: 'Hercules' },
  { id: 'm57', name: 'M57', displayName: 'Ring Nebula', ra: 283.40, dec: 33.03, magnitude: 8.8, size: 1.4, type: 'nebula', constellation: 'Lyra' },
  { id: 'm27', name: 'M27', displayName: 'Dumbbell Nebula', ra: 299.90, dec: 22.72, magnitude: 7.5, size: 8, type: 'nebula', constellation: 'Vulpecula' },
  { id: 'm8', name: 'M8', displayName: 'Lagoon Nebula', ra: 270.92, dec: -24.38, magnitude: 4.6, size: 90, type: 'nebula', constellation: 'Sagittarius' },
  { id: 'm20', name: 'M20', displayName: 'Trifid Nebula', ra: 270.60, dec: -23.03, magnitude: 6.3, size: 28, type: 'nebula', constellation: 'Sagittarius' },
  { id: 'm17', name: 'M17', displayName: 'Omega Nebula', ra: 275.19, dec: -16.17, magnitude: 6.0, size: 20, type: 'nebula', constellation: 'Sagittarius' },
  { id: 'm39', name: 'M39', displayName: 'M39', ra: 323.49, dec: 48.43, magnitude: 4.6, size: 32, type: 'open_cluster', constellation: 'Cygnus' },
  { id: 'ngc188', name: 'NGC 188', displayName: 'NGC 188', ra: 12.80, dec: 85.26, magnitude: 8.1, size: 15, type: 'open_cluster', constellation: 'Cepheus' },
  { id: 'ngc2264', name: 'NGC 2264', displayName: 'Christmas Tree Cluster', ra: 100.24, dec: 9.89, magnitude: 4.0, size: 30, type: 'open_cluster', constellation: 'Monoceros' },
  { id: 'ngc869_884', name: 'NGC 869/884', displayName: 'Double Cluster', ra: 34.90, dec: 57.14, magnitude: 4.0, size: 60, type: 'open_cluster', constellation: 'Perseus' },
  { id: 'ngc7000_ic5070', name: 'NGC 7000 / IC 5070', displayName: 'Pelican Nebula', ra: 315.75, dec: 44.33, magnitude: 4.0, size: 120, type: 'nebula', constellation: 'Cygnus' },
  { id: 'm44', name: 'M44', displayName: 'Praesepe', ra: 130.02, dec: 19.67, magnitude: 3.7, size: 95, type: 'open_cluster', constellation: 'Cancer' },
  { id: 'm67', name: 'M67', displayName: 'M67', ra: 132.60, dec: 11.82, magnitude: 6.1, size: 30, type: 'open_cluster', constellation: 'Cancer' },
  { id: 'm35', name: 'M35', displayName: 'M35', ra: 92.24, dec: 24.33, magnitude: 5.1, size: 28, type: 'open_cluster', constellation: 'Gemini' },
  { id: 'ngc2516', name: 'NGC 2516', displayName: 'NGC 2516', ra: 119.85, dec: -60.75, magnitude: 3.8, size: 30, type: 'open_cluster', constellation: 'Carina' },
  { id: 'ngc3766', name: 'NGC 3766', displayName: 'NGC 3766', ra: 173.14, dec: -61.59, magnitude: 5.5, size: 15, type: 'open_cluster', constellation: 'Centaurus' },
  { id: 'ngc6231', name: 'NGC 6231', displayName: 'NGC 6231', ra: 253.53, dec: -41.83, magnitude: 2.6, size: 14, type: 'open_cluster', constellation: 'Scorpius' },
  { id: 'm4', name: 'M4', displayName: 'M4', ra: 245.90, dec: -26.53, magnitude: 5.6, size: 26, type: 'globular_cluster', constellation: 'Scorpius' },
  { id: 'm22', name: 'M22', displayName: 'M22', ra: 279.10, dec: -23.90, magnitude: 5.1, size: 32, type: 'globular_cluster', constellation: 'Sagittarius' },
  { id: 'omega-cen', name: 'NGC 5139', displayName: 'Omega Centauri', ra: 201.70, dec: -47.48, magnitude: 3.9, size: 36, type: 'globular_cluster', constellation: 'Centaurus' },
  { id: 'm83', name: 'M83', displayName: 'Southern Pinwheel', ra: 204.25, dec: -29.87, magnitude: 7.5, size: 13, type: 'galaxy', constellation: 'Hydra' },
  { id: 'm81', name: 'M81', displayName: "Bode's Galaxy", ra: 148.89, dec: 69.07, magnitude: 6.9, size: 21, type: 'galaxy', constellation: 'Ursa Major' },
  { id: 'm82', name: 'M82', displayName: 'Cigar Galaxy', ra: 148.97, dec: 69.68, magnitude: 8.4, size: 11, type: 'galaxy', constellation: 'Ursa Major' },
  { id: 'ngc253', name: 'NGC 253', displayName: 'Sculptor Galaxy', ra: 11.89, dec: -25.29, magnitude: 7.6, size: 27, type: 'galaxy', constellation: 'Sculptor' },
  { id: 'm110', name: 'M110', displayName: 'M110', ra: 10.09, dec: 41.69, magnitude: 8.0, size: 17, type: 'galaxy', constellation: 'Andromeda' },
  { id: 'm32', name: 'M32', displayName: 'M32', ra: 10.67, dec: 40.87, magnitude: 8.1, size: 3, type: 'galaxy', constellation: 'Andromeda' },
  { id: 'ngc247', name: 'NGC 247', displayName: 'NGC 247', ra: 11.79, dec: -20.74, magnitude: 9.2, size: 20, type: 'galaxy', constellation: 'Cetus' },
  { id: 'ngc5986', name: 'NGC 5986', displayName: 'NGC 5986', ra: 235.48, dec: -37.79, magnitude: 7.5, size: 5, type: 'globular_cluster', constellation: 'Lupus' },
  { id: 'ngc6093', name: 'NGC 6093', displayName: 'M80', ra: 244.26, dec: -22.98, magnitude: 7.3, size: 10, type: 'globular_cluster', constellation: 'Scorpius' },
  { id: 'm62', name: 'M62', displayName: 'M62', ra: 255.30, dec: -30.11, magnitude: 6.4, size: 15, type: 'globular_cluster', constellation: 'Ophiuchus' },
  { id: 'm19', name: 'M19', displayName: 'M19', ra: 255.65, dec: -26.26, magnitude: 6.8, size: 14, type: 'globular_cluster', constellation: 'Ophiuchus' },
  { id: 'ngc6402', name: 'NGC 6402', displayName: 'M14', ra: 254.29, dec: -3.24, magnitude: 7.6, size: 12, type: 'globular_cluster', constellation: 'Ophiuchus' },
  { id: 'm12', name: 'M12', displayName: 'M12', ra: 251.81, dec: -1.95, magnitude: 6.7, size: 16, type: 'globular_cluster', constellation: 'Ophiuchus' },
  { id: 'm10', name: 'M10', displayName: 'M10', ra: 254.29, dec: -4.10, magnitude: 6.6, size: 20, type: 'globular_cluster', constellation: 'Ophiuchus' },
  { id: 'm5', name: 'M5', displayName: 'M5', ra: 229.64, dec: 2.08, magnitude: 5.6, size: 23, type: 'globular_cluster', constellation: 'Serpens' },
  { id: 'm3', name: 'M3', displayName: 'M3', ra: 205.55, dec: 28.38, magnitude: 6.2, size: 26, type: 'globular_cluster', constellation: 'Canes Venatici' }
];

/**
 * Build solar-system entries (Sun, Moon, planets) for the Observation
 * Planner and Near Events widgets.
 *
 * Each entry includes RA/Dec from astronomy-engine, a representative magnitude,
 * and an approximate angular size (arcseconds) for Sun/Moon.  Constellation
 * is derived from RA via a simplified lookup.
 *
 * @param {Array} solarSystemBodies - Array of { name, ra, dec, type } from
 *   ObservationMath.getSolarSystemPositions()
 * @returns {Array}
 */
function buildSolarSystemEntries(solarSystemBodies) {
  var out = [];
  for (var i = 0; i < solarSystemBodies.length; i++) {
    var body = solarSystemBodies[i];
    var mag = null;
    var magRange = null;
    var angularSize = null;
    var idPrefix = body.type;
    if (body.type === 'sun') {
      mag = SUN_DATA.magnitude;
      magRange = SUN_DATA.magnitudeRange;
      angularSize = SUN_DATA.angularSize;
      idPrefix = 'sun';
    } else if (body.type === 'moon') {
      mag = MOON_DATA.magnitude;
      magRange = MOON_DATA.magnitudeRange;
      angularSize = MOON_DATA.angularSize;
      idPrefix = 'moon';
    } else {
      var pm = PLANET_MAGNITUDES[body.name.toLowerCase()];
      mag = pm ? pm.typical : null;
      magRange = pm || null;
      idPrefix = 'planet';
    }
    out.push({
      id: idPrefix + '-' + body.name.toLowerCase(),
      name: body.name,
      ra: body.ra,
      dec: body.dec,
      magnitude: mag,
      magnitudeRange: magRange,
      angularSize: angularSize,
      type: body.type,
      constellation: lookupConstellation(body.ra)
    });
  }
  return out;
}

/**
 * Build planet entries for the Observation Planner (backward compat).
 *
 * Each planet entry includes a representative magnitude from PLANET_MAGNITUDES.
 * Altitude/azimuth are computed by the caller using computeAltAz() with the
 * planet's RA/Dec from astronomy-engine.
 *
 * @param {Array} planetBodies - Array of { name, ra, dec } from astronomy-engine
 * @returns {Array}
 */
function buildPlanetEntries(planetBodies) {
  var out = [];
  for (var i = 0; i < planetBodies.length; i++) {
    var p = planetBodies[i];
    var mag = PLANET_MAGNITUDES[p.name.toLowerCase()];
    out.push({
      id: 'planet-' + p.name.toLowerCase(),
      name: p.name,
      ra: p.ra,
      dec: p.dec,
      magnitude: mag ? mag.typical : null,
      magnitudeRange: mag || null,
      type: 'planet',
      constellation: lookupConstellation(p.ra)
    });
  }
  return out;
}

/**
 * Return the full merged catalog: bright stars + deep-sky objects.
 * Planets are NOT included here — they must be computed dynamically with
 * astronomy-engine because their RA/Dec change every day.
 *
 * @returns {Array}
 */
function getAllStaticObjects() {
  return BRIGHT_STARS.concat(DEEP_SKY);
}

/**
 * Approximate moon illumination percentage (0-100) from the synodic
 * phase age. Mirrors ObservationMath.computeMoonIlluminationPct() so the
 * catalog can decorate entries without importing the math module (both
 * are import-free browser mirrors by design).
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
 * Build deep-sky observation entries from catalog objects for a
 * location/date: each entry is decorated with its current alt/az/airmass
 * (via computeAltAz) plus the night's moon illumination context, so
 * planner consumers can render a "visible now" list or pass each object
 * to ObservationMath.computeDeepSkyVisibility() for the full
 * "visible tonight" window sweep.
 *
 * @param {Array} catalogObjects - DEEP_SKY/BRIGHT_STARS entries { ra, dec, ... }
 * @param {number} latDeg - Observer latitude (degrees)
 * @param {number} lonDeg - Observer longitude (degrees)
 * @param {Date|number} [date] - Reference date (default now)
 * @returns {Array} entries with { altNow, azNow, airmassNow, moonIllumPct, visibleNow }
 */
function buildDeepSkyEntries(catalogObjects, latDeg, lonDeg, date) {
  var now = date instanceof Date ? date : (date ? new Date(date) : new Date());
  var utc = Math.floor(now.getTime() / 1000);
  var moonIllumPct = computeMoonIlluminationPct(utc);
  var out = [];
  for (var i = 0; i < (Array.isArray(catalogObjects) ? catalogObjects.length : 0); i++) {
    var obj = catalogObjects[i];
    if (!obj || typeof obj.ra !== 'number' || typeof obj.dec !== 'number') continue;
    var pos = computeAltAz(obj.ra, obj.dec, latDeg, lonDeg, utc);
    var entry = {};
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) entry[k] = obj[k];
    }
    entry.moonIllumPct = moonIllumPct;
    if (pos) {
      entry.altNow = pos.altitude;
      entry.azNow = pos.azimuth;
      entry.airmassNow = pos.airmass;
      entry.visibleNow = pos.altitude > 0 && pos.airmass <= 2.0;
    } else {
      entry.visibleNow = false;
    }
    out.push(entry);
  }
  return out;
}

export {
  computeAltAz,
  filterObservable,
  MAGNITUDE_PRESETS,
  PLANET_MAGNITUDES,
  SUN_DATA,
  MOON_DATA,
  BRIGHT_STARS,
  DEEP_SKY,
  buildSolarSystemEntries,
  buildPlanetEntries,
  getAllStaticObjects,
  buildDeepSkyEntries,
  computeMoonIlluminationPct
};

// Bridge: attaches to `window.ObservationCatalog` when a window exists,
// mirroring ObservationMath's bridge so classic include-pipeline consumers
// (Near Events widgets, CelestialOutlookPanel) read the same catalog.
if (typeof window !== 'undefined') {
  window.ObservationCatalog = {
    computeAltAz: computeAltAz,
    filterObservable: filterObservable,
    MAGNITUDE_PRESETS: MAGNITUDE_PRESETS,
    PLANET_MAGNITUDES: PLANET_MAGNITUDES,
    SUN_DATA: SUN_DATA,
    MOON_DATA: MOON_DATA,
    BRIGHT_STARS: BRIGHT_STARS,
    DEEP_SKY: DEEP_SKY,
    buildSolarSystemEntries: buildSolarSystemEntries,
    buildPlanetEntries: buildPlanetEntries,
    getAllStaticObjects: getAllStaticObjects,
    buildDeepSkyEntries: buildDeepSkyEntries,
    computeMoonIlluminationPct: computeMoonIlluminationPct
  };
}
