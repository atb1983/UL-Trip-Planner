'use strict';

/**
 * server/services/StarlinkDataService.js
 * =====================================================================
 * Server-owned Starlink data provider for the celestial surfaces.
 *
 * Three capabilities, all backed by public CelesTrak endpoints (no auth):
 *
 *   1. Fleet stats — total / in orbit / re-entered counts from the SATCAT
 *      `records.php?GROUP=starlink` JSON feed (has DECAY_DATE + OBJECT_TYPE).
 *   2. Upcoming re-entries — SATCAT objects whose DECAY_DATE falls in the
 *      next `daysAhead` window (fireball-class events for Near Events).
 *   3. Pass predictions — SGP4 propagation of the `gp.php?GROUP=starlink`
 *      TLE group against the caller's lat/lon, returning the best passes
 *      in the next 24h where the satellite clears 10° elevation, the
 *      observer is in twilight/darkness, and the satellite is sunlit.
 *
 * Transport policy (timeouts, size caps, retries, redacted logging) is
 * owned by server/external-http.js — this service never fetches directly.
 * The service ADDITIONALLY bounds TOTAL time (SERVICE_BUDGET_MS): the
 * browser aborts API.rpc at 60s (js/api.service.mjs), so a slow CelesTrak
 * day must still produce a real response — either data or the astro
 * handler's graceful { error } — instead of a client-side timeout after a
 * full minute of waiting.
 *
 * Cost control: a full 24h × 60s sweep over the ~10.7k-satellite fleet
 * takes ~10s, so passes use a two-phase scan (coarse 5-min grid to find
 * candidate windows, then a fine 20s refinement inside each window) and
 * the whole result is cached in-memory keyed by rounded lat/lon. Fleet
 * stats + re-entries share a separate longer-lived cache.
 */

const sgp4 = require('sgp4');
const astronomy = require('astronomy-engine');

const SATCAT_URL = 'https://celestrak.org/satcat/records.php?NAME=STARLINK&FORMAT=JSON&MAX=20000';
const TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=TLE';
const DECAYING_URL = 'https://celestrak.org/NORAD/elements/gp.php?SPECIAL=DECAYING&FORMAT=JSON';
const USER_AGENT = 'TripDialed-Planner/1.0 (celestial outlook; celestial@example.com)';

const SATCAT_MAX_BYTES = 8 * 1024 * 1024;   // satcat JSON ~4.5MB
const TLE_MAX_BYTES = 4 * 1024 * 1024;      // TLE group ~1.8MB
const DECAYING_MAX_BYTES = 4 * 1024 * 1024;
// Per-attempt transport bound. CelesTrak throttles bulk GROUP queries (429)
// and its feeds stall on a slow link; the old 3 × 20s worst case (retries: 2)
// alone exceeded the browser's 60s API.rpc abort — the user waited the full
// minute and got a raw client timeout with no response. Two attempts × 15s
// bounds one feed at ~30s so the whole call fits inside SERVICE_BUDGET_MS.
const FETCH_TIMEOUT_MS = 15000;
const FETCH_RETRIES = 1;
// Total service budget for getStarlinkData — must stay UNDER the browser's
// 60s abort (js/api.service.mjs `requestTimeout`), with margin for the
// response to travel. On expiry the call rejects UPSTREAM_TIMEOUT and the
// astro handler answers { error }, which the client wrapper degrades to its
// local snapshot instead of hanging.
const SERVICE_BUDGET_MS = 40000;

const FLEET_CACHE_MS = 12 * 60 * 60 * 1000; // fleet stats / re-entries: 12h
const PASS_CACHE_MS = 6 * 60 * 60 * 1000;   // passes: 6h (TLEs refresh ~2h)
const PASS_CACHE_GRID_DEG = 0.5;            // cache passes per 0.5° lat/lon cell
// CelesTrak publishes a GROUP's GP data roughly every 2h and ANSWERS A REPEAT
// REQUEST FOR UNCHANGED DATA WITH 403 ("GP data has not updated since your
// last successful download …"). Our cache window is the same 2h, so the first
// refresh after it lands is routinely refused while the group is still one
// update cycle old — worth serving, not worth failing. TLE_CACHE_MS gates the
// next attempt normally; TLE_RETRY_MS is the shorter gate after a refusal, and
// TLE_STALE_MAX_MS bounds how long stale data may stand in for a real answer.
const TLE_CACHE_MS = 2 * 3600 * 1000;
const TLE_RETRY_MS = 10 * 60 * 1000;
const TLE_STALE_MAX_MS = 24 * 3600 * 1000;

const COARSE_STEP_S = 300;                  // 5-min coarse grid
const FINE_STEP_S = 20;                     // 20s fine refinement
const HOURS_AHEAD = 24;
const MIN_ELEV_DEG = 10;                    // passes must clear 10° altitude
const COARSE_GATE_DEG = 3;                  // coarse gate below MIN_ELEV
const MAX_PASSES = 8;
const DAYS_AHEAD_REENTRY = 7;

const RAD = Math.PI / 180;

/** Parse a SATCAT/TLE date string (`2026-09-10` or ISO) to epoch ms. */
function parseDateMs(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** True when a satellite at ECI position is sunlit (not in Earth's shadow). */
function isSatelliteSunlit(eciPos, sunDir, earthRadiusKm = 6378.137) {
  // Shadow test: the ray from the satellite toward the sun misses the Earth
  // iff the perpendicular distance from the satellite to the sun-Earth axis
  // is >= Earth radius OR the satellite is on the day side (r·s >= 0).
  const rMag = Math.sqrt(eciPos.x * eciPos.x + eciPos.y * eciPos.y + eciPos.z * eciPos.z);
  if (rMag < 1) return true;
  const dot = (eciPos.x * sunDir.x + eciPos.y * sunDir.y + eciPos.z * sunDir.z) / rMag;
  if (dot >= 0) return true; // day side
  const crossMag = Math.sqrt(
    (eciPos.y * sunDir.z - eciPos.z * sunDir.y) ** 2 +
    (eciPos.z * sunDir.x - eciPos.x * sunDir.z) ** 2 +
    (eciPos.x * sunDir.y - eciPos.y * sunDir.x) ** 2
  );
  return crossMag >= earthRadiusKm; // clear of the shadow cylinder
}

/** Sun elevation in degrees at (lat, lon, altMeters) for `date`. */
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

/** Unit vector from Earth center toward the Sun (J2000-ish ECI). */
function sunDirection(date) {
  try {
    const vec = astronomy.GeoVector(astronomy.Body.Sun, new astronomy.AstroTime(date), true);
    const mag = Math.sqrt(vec.x * vec.x + vec.y * vec.y + vec.z * vec.z) || 1;
    return { x: vec.x / mag, y: vec.y / mag, z: vec.z / mag };
  } catch (_) {
    return { x: 0, y: 0, z: 0 };
  }
}

class StarlinkDataService {
  /**
   * @param {Object} deps
   * @param {Function} deps.externalFetch - from server/external-http.js
   * @param {Object} [deps.logger]
   * @param {number} [deps.budgetMs] - total getStarlinkData budget override
   *   (tests only; defaults to SERVICE_BUDGET_MS).
   */
  constructor({ externalFetch, logger = console, budgetMs }) {
    if (typeof externalFetch !== 'function') {
      throw new Error('StarlinkDataService requires externalFetch().');
    }
    this.externalFetch = externalFetch;
    this.logger = logger;
    this._budgetMs = (Number.isFinite(budgetMs) && budgetMs > 0) ? budgetMs : SERVICE_BUDGET_MS;
    this._fleetCache = null;   // { at, data }
    this._passCaches = new Map(); // `${lat}|${lon}` -> { at, data }
    this._tleEpoch = 0;        // retry gate: when the next TLE attempt is due
    this._tleFetchedAt = 0;    // when those TLEs were actually fetched (staleness)
    this._satrecs = null;      // cached parsed TLE records + names
  }

  /**
   * Public entry point used by the RPC handler.
   * @returns {Promise<Object>} { fleet, reEntries, passes, lastUpdated }
   */
  async getStarlinkData({ lat, lon, forceRefresh = false }) {
    const validLat = Number.isFinite(lat) ? lat : 40.41;
    const validLon = Number.isFinite(lon) ? lon : -3.70;

    const work = Promise.all([
      this.getFleet({ forceRefresh }),
      this.getPasses({ lat: validLat, lon: validLon, forceRefresh }),
    ]).then(([fleetRes, passesRes]) => ({
      fleet: fleetRes.fleet,
      reEntries: fleetRes.reEntries,
      passes: passesRes,
      lastUpdated: Date.now(),
    }));
    // The budget races the fetch+compute work so the RPC always ANSWERS
    // before the browser's 60s abort (SERVICE_BUDGET_MS). If the budget
    // wins, the in-flight work keeps running so its caches still warm —
    // this extra catch only keeps that late rejection from surfacing as an
    // unhandledRejection (the race already carries the first settlement).
    work.catch(() => {});
    let budgetTimer = null;
    const budget = new Promise((_, reject) => {
      budgetTimer = setTimeout(() => {
        reject(Object.assign(
          new Error(`getStarlinkData exceeded the ${this._budgetMs}ms service budget.`),
          { code: 'UPSTREAM_TIMEOUT' }
        ));
      }, this._budgetMs);
    });
    try {
      return await Promise.race([work, budget]);
    } finally {
      clearTimeout(budgetTimer);
    }
  }

  /**
   * Fleet stats + upcoming re-entries (12h cache).
   *
   * Fleet stats come from the full STARLINK-name SATCAT query (includes
   * decayed objects); upcoming re-entries come from CelesTrak's dedicated
   * `SPECIAL=DECAYING` feed (objects currently predicted to decay), which
   * carries the imminent-decay candidates the SATCAT decay column misses
   * for objects still on orbit.
   */
  async getFleet({ forceRefresh = false } = {}) {
    if (!forceRefresh && this._fleetCache && Date.now() - this._fleetCache.at < FLEET_CACHE_MS) {
      return this._fleetCache.data;
    }

    const [satcatRes, decayingRes] = await Promise.all([
      this.externalFetch(SATCAT_URL, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: SATCAT_MAX_BYTES,
        retries: FETCH_RETRIES,
      }),
      this.externalFetch(DECAYING_URL, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: DECAYING_MAX_BYTES,
        retries: FETCH_RETRIES,
      }),
    ]);

    let rows;
    try {
      rows = satcatRes.json();
    } catch (e) {
      throw Object.assign(new Error('CelesTrak SATCAT feed returned no parseable JSON.'), { code: 'BAD_JSON' });
    }
    if (!Array.isArray(rows)) {
      throw Object.assign(new Error('CelesTrak SATCAT feed returned an unexpected shape.'), { code: 'BAD_JSON' });
    }

    const now = Date.now();
    let total = 0;
    let inOrbit = 0;
    let reEntered = 0;

    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      // Only count payloads (skip rocket bodies / debris) for fleet stats,
      // matching the "Starlink satellites" framing in the docs.
      const isPayload = String(row.OBJECT_TYPE || '').toUpperCase() === 'PAY';
      if (!isPayload) continue;
      total += 1;
      if (parseDateMs(row.DECAY_DATE)) {
        reEntered += 1;
      } else {
        inOrbit += 1;
      }
    }

    // Upcoming re-entries: Starlink objects in the DECAYING feed.
    const reEntries = [];
    try {
      const decaying = decayingRes.json();
      if (Array.isArray(decaying)) {
        for (const row of decaying) {
          if (!row || typeof row !== 'object') continue;
          if (!/STARLINK/i.test(String(row.OBJECT_NAME || ''))) continue;
          reEntries.push({
            name: String(row.OBJECT_NAME || 'Starlink'),
            noradId: String(row.NORAD_CAT_ID || ''),
            epoch: String(row.EPOCH || ''),
            meanMotion: Number(row.MEAN_MOTION) || null,
          });
        }
      }
    } catch (_) {
      // Decaying feed is best-effort; fleet stats still stand alone.
    }

    const data = {
      fleet: { total, inOrbit, reEntered, lastUpdated: now },
      reEntries: reEntries.slice(0, 8),
    };
    this._fleetCache = { at: now, data };
    return data;
  }

  /**
   * Best Starlink passes over (lat, lon) in the next 24h (6h cache).
   */
  async getPasses({ lat, lon, forceRefresh = false }) {
    const key = `${Math.round(lat / PASS_CACHE_GRID_DEG) * PASS_CACHE_GRID_DEG}|${Math.round(lon / PASS_CACHE_GRID_DEG) * PASS_CACHE_GRID_DEG}`;
    const cached = this._passCaches.get(key);
    if (!forceRefresh && cached && Date.now() - cached.at < PASS_CACHE_MS) {
      return cached.data;
    }

    const sats = await this._loadTleGroup();
    const passes = this._computePasses(sats, lat, lon, Date.now());

    const data = { passes, lat, lon, computedAt: Date.now() };
    // Bound the map so a roaming user can't grow it unboundedly.
    if (this._passCaches.size > 64) {
      this._passCaches.clear();
    }
    this._passCaches.set(key, { at: Date.now(), data });
    return data;
  }

  /** Fetch + cache the parsed Starlink TLE group (raw text cached in-process). */
  async _loadTleGroup() {
    // Re-fetch TLEs when they're older than 2h (CelesTrak updates ~every 2h)
    // or when force-refreshed via _tleEpoch=0.
    if (this._satrecs && this._tleEpoch && Date.now() - this._tleEpoch < TLE_CACHE_MS) {
      return this._satrecs;
    }

    let res;
    try {
      res = await this.externalFetch(TLE_URL, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: FETCH_TIMEOUT_MS,
        maxBytes: TLE_MAX_BYTES,
        retries: FETCH_RETRIES,
      });
    } catch (err) {
      const stale = this._keepStaleTles(`refresh refused (${err && err.code ? err.code : 'error'})`);
      if (stale) return stale;
      throw err;
    }

    const text = String(res.text || '');
    const lines = text.split(/\r?\n/);
    const sats = [];
    for (let i = 0; i + 2 < lines.length; i += 3) {
      const name = String(lines[i] || '').trim();
      const l1 = lines[i + 1];
      const l2 = lines[i + 2];
      if (!l1 || !l1.startsWith('1 ') || !l2 || !l2.startsWith('2 ')) continue;
      try {
        const satrec = sgp4.twoline2rv(l1, l2, sgp4.wgs84());
        satrec._name = name;
        sats.push(satrec);
      } catch (_) {
        // skip malformed TLEs
      }
    }

    // An empty parse is a failed refresh too: replacing a good group with []
    // would turn every pass prediction into "no passes tonight".
    if (!sats.length) {
      const stale = this._keepStaleTles('refresh parsed no TLEs');
      if (stale) return stale;
    }

    this._satrecs = sats;
    this._tleFetchedAt = Date.now();
    this._tleEpoch = this._tleFetchedAt;
    return sats;
  }

  /**
   * Serve the TLEs already parsed when a refresh fails, and retry sooner.
   *
   * The retry clock is moved to "expires in TLE_RETRY_MS" — that is a retry
   * schedule, NOT a claim that the TLEs are fresh (`_tleFetchedAt` stays the
   * real fetch time). Data older than TLE_STALE_MAX_MS stops standing in, so
   * a permanently dead feed still surfaces the error instead of predicting
   * passes from day-old orbits.
   *
   * @returns {Array|null} cached satrecs, or null when there is nothing usable
   */
  _keepStaleTles(reason) {
    if (!this._satrecs || !this._satrecs.length) return null;
    if (!this._tleFetchedAt || Date.now() - this._tleFetchedAt > TLE_STALE_MAX_MS) return null;
    this._tleEpoch = Date.now() - TLE_CACHE_MS + TLE_RETRY_MS;
    this.logger?.warn?.(`[starlink] TLE ${reason}; serving cached group (retry in ${Math.round(TLE_RETRY_MS / 60000)}m)`);
    return this._satrecs;
  }

  /**
   * Two-phase SGP4 pass search.
   * @param {Array} sats - parsed satrec records
   * @returns {Array<Object>} top passes sorted by max elevation
   */
  _computePasses(sats, lat, lon, nowMs) {
    if (!sats.length) return [];

    const observerGd = {
      latitude: lat * RAD,
      longitude: lon * RAD,
      height: 0,
    };
    const startMs = nowMs;
    const endMs = startMs + HOURS_AHEAD * 3600 * 1000;
    const coarseSamples = Math.ceil((endMs - startMs) / (COARSE_STEP_S * 1000));

    // ── Phase 1: coarse 5-min grid, gate on elevation > 3° ──────────
    // window per sat = { startMs, endMs, maxElev, atMs }
    const windowsBySat = new Map();
    for (const sat of sats) {
      const satWindows = [];
      let above = false;
      let winStart = 0;
      let winMax = 0;
      let winAt = 0;
      for (let s = 0; s <= coarseSamples; s++) {
        const t = new Date(startMs + s * COARSE_STEP_S * 1000);
        const elev = this._elevationAt(sat, observerGd, t);
        if (elev > COARSE_GATE_DEG) {
          if (!above) {
            above = true;
            winStart = t.getTime() - COARSE_STEP_S * 1000;
          }
          if (elev > winMax) { winMax = elev; winAt = t.getTime(); }
        } else if (above) {
          above = false;
          satWindows.push({ startMs: winStart, endMs: t.getTime(), maxElev: winMax, atMs: winAt });
          winMax = 0;
        }
      }
      if (above) {
        satWindows.push({ startMs: winStart, endMs: endMs, maxElev: winMax, atMs: winAt });
      }
      if (satWindows.length) windowsBySat.set(sat, satWindows);
    }

    // ── Phase 2: fine 20s refinement inside each candidate window ────
    const candidates = [];
    for (const [sat, windows] of windowsBySat) {
      for (const win of windows) {
        // Only refine windows that could plausibly clear 10°.
        if (win.maxElev < MIN_ELEV_DEG - 1) continue;
        const refineStart = Math.max(startMs, win.startMs);
        const refineEnd = Math.min(endMs, win.endMs);
        let peakElev = 0;
        let peakMs = 0;
        let peakAz = 0;
        let aboveCount = 0;
        for (let tMs = refineStart; tMs <= refineEnd; tMs += FINE_STEP_S * 1000) {
          const t = new Date(tMs);
          const elevAz = this._elevationAzimuthAt(sat, observerGd, t);
          if (elevAz.elev > peakElev) {
            peakElev = elevAz.elev;
            peakMs = tMs;
            peakAz = elevAz.az;
          }
          if (elevAz.elev > MIN_ELEV_DEG) aboveCount += 1;
        }
        if (peakElev >= MIN_ELEV_DEG) {
          candidates.push({
            sat,
            name: sat._name || 'Starlink',
            noradId: String(sat.satnum || ''),
            peakMs,
            peakElev,
            peakAz,
            durationMin: Math.round((aboveCount * FINE_STEP_S) / 60),
          });
        }
      }
    }

    // ── Filter by darkness + satellite illumination, keep the best ───
    candidates.sort((a, b) => b.peakElev - a.peakElev);
    const results = [];
    for (const c of candidates) {
      const peakDate = new Date(c.peakMs);
      const sunAlt = sunElevationDeg(lat, lon, peakDate);
      // Observer must be in darkness (sun below -6°, nautical twilight or
      // deeper); a null sun computation fails open only for the sky check.
      if (sunAlt !== null && sunAlt > -6) continue;
      const sunDir = sunDirection(peakDate);
      const pv = this._propagate(c.sat, peakDate);
      if (!pv || !pv.position) continue;
      if (!isSatelliteSunlit(pv.position, sunDir)) continue;

      results.push({
        name: c.name,
        noradId: c.noradId,
        timeMs: c.peakMs,
        time: new Date(c.peakMs).toISOString(),
        maxElev: Math.round(c.peakElev * 10) / 10,
        azimuth: Math.round(c.peakAz * 10) / 10,
        durationMin: c.durationMin,
      });
      if (results.length >= MAX_PASSES) break;
    }

    return results;
  }

  /**
   * UTC date parts — the units this sgp4 build wants for BOTH `propogate()` and
   * `gstimeFromDate()`.
   */
  _utcParts(date) {
    return [
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds() + date.getUTCMilliseconds() / 1000,
    ];
  }

  _propagate(satrec, date) {
    try {
      return sgp4.propogate(satrec, ...this._utcParts(date));
    } catch (_) {
      return null;
    }
  }

  /** Topocentric elevation only (fast path for the coarse grid). */
  _elevationAt(satrec, observerGd, date) {
    const pv = this._propagate(satrec, date);
    if (!pv || !pv.position) return -90;
    // gstime() takes a JULIAN DATE. Handing it a Date produced a meaningless
    // rotation angle, so the Earth never turned while the satellite moved: the
    // pass scan searched a world with the wrong longitude under it. Always
    // date parts, through gstimeFromDate().
    const gmst = sgp4.gstimeFromDate(...this._utcParts(date));
    const ecf = sgp4.eciToEcf(pv.position, gmst);
    const topo = sgp4.topocentric(observerGd, ecf);
    const look = sgp4.topocentricToLookAngles(topo);
    return look.elevation / RAD;
  }

  /** Topocentric elevation + azimuth (fine path). */
  _elevationAzimuthAt(satrec, observerGd, date) {
    const pv = this._propagate(satrec, date);
    if (!pv || !pv.position) return { elev: -90, az: 0 };
    // gstime() takes a JULIAN DATE. Handing it a Date produced a meaningless
    // rotation angle, so the Earth never turned while the satellite moved: the
    // pass scan searched a world with the wrong longitude under it. Always
    // date parts, through gstimeFromDate().
    const gmst = sgp4.gstimeFromDate(...this._utcParts(date));
    const ecf = sgp4.eciToEcf(pv.position, gmst);
    const topo = sgp4.topocentric(observerGd, ecf);
    const look = sgp4.topocentricToLookAngles(topo);
    return { elev: look.elevation / RAD, az: look.azimuth / RAD };
  }
}

module.exports = {
  StarlinkDataService,
  FETCH_TIMEOUT_MS,
  FETCH_RETRIES,
  SERVICE_BUDGET_MS,
  TLE_CACHE_MS,
  TLE_RETRY_MS,
  TLE_STALE_MAX_MS,
};