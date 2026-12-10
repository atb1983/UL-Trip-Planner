'use strict';

const sgp4 = require('sgp4');
const astronomy = require('astronomy-engine');

const TRACKED = [
  { noradId: '25544', label: 'ISS' },
  { noradId: '48274', label: 'CSS (Tianhe)' },
  { noradId: '20580', label: 'HST' },
  { noradId: '53807', label: 'BlueWalker 3' },
  { noradId: '59588', label: 'ACS 3' }
];

const USER_AGENT = 'TripDialed-Planner/1.0 (celestial outlook; celestial@example.com)';
const FETCH_TIMEOUT_MS = 15000;
const FETCH_RETRIES = 1;
const MAX_BYTES = 512 * 1024;
const CACHE_MS = 2 * 60 * 60 * 1000;
const PASS_CACHE_MS = 30 * 60 * 1000;
const PASS_CACHE_GRID_DEG = 0.5;
const STEP_S = 60;
const HOURS_AHEAD = 24;
const MIN_ELEV_DEG = 10;
const RAD = Math.PI / 180;

function parseDateMs(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function sunDirection(date) {
  try {
    const vec = astronomy.GeoVector(astronomy.Body.Sun, new astronomy.AstroTime(date), true);
    const mag = Math.sqrt(vec.x * vec.x + vec.y * vec.y + vec.z * vec.z) || 1;
    return { x: vec.x / mag, y: vec.y / mag, z: vec.z / mag };
  } catch (_) {
    return { x: 0, y: 0, z: 0 };
  }
}

function sunElevationDeg(lat, lon, date) {
  try {
    const time = new astronomy.AstroTime(date);
    const observer = new astronomy.Observer(lat, lon, 0);
    const eq = astronomy.Equator(astronomy.Body.Sun, time, observer, true, true);
    const hor = astronomy.Horizon(time, observer, eq.ra, eq.dec, 'normal');
    return hor.altitude;
  } catch (_) {
    return null;
  }
}

function isSatelliteSunlit(eciPos, sunDir, earthRadiusKm = 6378.137) {
  const rMag = Math.sqrt(eciPos.x * eciPos.x + eciPos.y * eciPos.y + eciPos.z * eciPos.z);
  if (rMag < 1) return true;
  const dot = (eciPos.x * sunDir.x + eciPos.y * sunDir.y + eciPos.z * sunDir.z) / rMag;
  if (dot >= 0) return true;
  const crossMag = Math.sqrt(
    (eciPos.y * sunDir.z - eciPos.z * sunDir.y) ** 2 +
    (eciPos.z * sunDir.x - eciPos.x * sunDir.z) ** 2 +
    (eciPos.x * sunDir.y - eciPos.y * sunDir.x) ** 2
  );
  return crossMag >= earthRadiusKm;
}

function toSatrec(row) {
  try {
    if (!row || typeof row !== 'object') return null;
    const line1 = String(row.TLE_LINE1 || '').trim();
    const line2 = String(row.TLE_LINE2 || '').trim();
    if (!line1 || !line2) return null;
    const rec = sgp4.twoline2satrec(line1, line2);
    return rec && rec.error === 0 ? rec : null;
  } catch (_) {
    return null;
  }
}

class TrackedSatellitesService {
  constructor({ externalFetch, logger = console }) {
    if (typeof externalFetch !== 'function') {
      throw new Error('TrackedSatellitesService requires externalFetch().');
    }
    this.externalFetch = externalFetch;
    this.logger = logger;
    this._cache = null; // { at, rows }
    this._passCaches = new Map();
  }

  async _fetchRows(forceRefresh = false) {
    if (!forceRefresh && this._cache && (Date.now() - this._cache.at) < CACHE_MS) {
      return this._cache.rows;
    }
    const ids = TRACKED.map(t => t.noradId).join(',');
    const url = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${encodeURIComponent(ids)}&FORMAT=JSON`;
    const res = await this.externalFetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      timeoutMs: FETCH_TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      retries: FETCH_RETRIES,
    });
    let rows;
    try { rows = res.json(); } catch (_) { rows = null; }
    if (!Array.isArray(rows)) {
      if (this._cache && this._cache.rows) return this._cache.rows;
      throw Object.assign(new Error('CelesTrak GP feed returned an unexpected shape.'), { code: 'BAD_JSON' });
    }
    this._cache = { at: Date.now(), rows };
    return rows;
  }

  _findRow(rows, noradId) {
    for (const row of rows) {
      if (!row) continue;
      if (String(row.NORAD_CAT_ID || row.norad_cat_id || '') === String(noradId)) return row;
    }
    return null;
  }

  _computePasses(rows, lat, lon) {
    const start = new Date();
    const endMs = start.getTime() + HOURS_AHEAD * 3600 * 1000;
    const observerGd = { latitude: lat * RAD, longitude: lon * RAD, height: 0 };
    const passes = [];

    for (const spec of TRACKED) {
      const row = this._findRow(rows, spec.noradId);
      if (!row) continue;
      const satrec = toSatrec(row);
      if (!satrec) continue;
      let inPass = null;
      for (let t = start.getTime(); t <= endMs; t += STEP_S * 1000) {
        const when = new Date(t);
        const pv = sgp4.propagate(satrec, when);
        if (!pv || !pv.position || !pv.velocity) continue;
        const gmst = sgp4.gstime(when);
        const ecf = sgp4.eciToEcf(pv.position, gmst);
        const look = sgp4.topocentric(observerGd, ecf);
        const alt = look.elevation * 180 / Math.PI;
        const az = ((look.azimuth * 180 / Math.PI) % 360 + 360) % 360;
        if (alt >= MIN_ELEV_DEG) {
          if (!inPass) inPass = { name: spec.label, noradId: spec.noradId, startMs: t, maxElev: alt, azimuth: az, sunlit: false };
          if (alt > inPass.maxElev) { inPass.maxElev = alt; inPass.azimuth = az; }
          const sunEl = sunElevationDeg(lat, lon, when);
          if (sunEl !== null && sunEl < -6) {
            const sunDir = sunDirection(when);
            if (isSatelliteSunlit(pv.position, sunDir)) inPass.sunlit = true;
          }
          inPass.endMs = t;
        } else if (inPass) {
          const durationMin = Math.max(1, Math.round(((inPass.endMs || inPass.startMs) - inPass.startMs) / 60000));
          passes.push({
            name: inPass.name,
            noradId: inPass.noradId,
            timeMs: inPass.startMs,
            maxElev: Math.round(inPass.maxElev),
            azimuth: Math.round(inPass.azimuth),
            durationMin,
            visible: !!inPass.sunlit
          });
          inPass = null;
        }
      }
      if (inPass) {
        const durationMin = Math.max(1, Math.round(((inPass.endMs || inPass.startMs) - inPass.startMs) / 60000));
        passes.push({
          name: inPass.name,
          noradId: inPass.noradId,
          timeMs: inPass.startMs,
          maxElev: Math.round(inPass.maxElev),
          azimuth: Math.round(inPass.azimuth),
          durationMin,
          visible: !!inPass.sunlit
        });
      }
    }

    passes.sort((a, b) => a.timeMs - b.timeMs);
    return passes.slice(0, 12);
  }

  async getTrackedSatellites({ lat, lon, forceRefresh = false }) {
    const validLat = Number.isFinite(lat) ? lat : 40.41;
    const validLon = Number.isFinite(lon) ? lon : -3.70;
    const gridLat = Math.round(validLat / PASS_CACHE_GRID_DEG) * PASS_CACHE_GRID_DEG;
    const gridLon = Math.round(validLon / PASS_CACHE_GRID_DEG) * PASS_CACHE_GRID_DEG;
    const key = `${gridLat}|${gridLon}`;
    const cached = this._passCaches.get(key);
    if (!forceRefresh && cached && (Date.now() - cached.at) < PASS_CACHE_MS) return cached.data;

    const rows = await this._fetchRows(forceRefresh);
    const passes = this._computePasses(rows, gridLat, gridLon);
    const data = { passes, lastUpdated: Date.now(), tracked: TRACKED.map(t => ({ name: t.label, noradId: t.noradId })) };
    this._passCaches.set(key, { at: Date.now(), data });
    return data;
  }
}

module.exports = { TrackedSatellitesService, TRACKED };
