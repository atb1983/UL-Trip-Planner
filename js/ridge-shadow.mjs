/**
 * js/ridge-shadow.mjs — Sun position vs ridge-topography shadows (PR-TF.6)
 * ========================================================================
 * Determines whether a ridge blocks the sun at a given waypoint: compute
 * the solar azimuth/altitude (NOAA-style algorithm), sample terrain
 * elevations along the sun-azimuth ray (free Open-Meteo elevation API —
 * the same provider/terms relationship as the rain overlay and point
 * forecast), and compare the apparent horizon angle (with earth-curvature
 * + refraction correction) against the sun altitude.
 *
 * Structure mirrors js/point-forecast.mjs:
 *   - Pure helpers (solarPosition / horizonAngle / sampleRayPoints /
 *     ridgeShadow) are unit-tested in Node.
 *   - `checkWithElevationApi(cfg)` does the fetch; `openShadowDialog(opts)`
 *     is a self-contained overlay (strings via opts.labels so the host owns
 *     i18n through the flat-key dict).
 *
 * GAS include-pipeline safe (no ESM statements): attaches `window.RidgeShadow`
 * and mirrors the public API for Node tests via the `module.exports` guard.
 */
(function () {
  'use strict';

  var ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation';
  // Sampling distances (km) along the sun-azimuth ray. Close points catch
  // a near ridge; farther points catch the horizon.
  var RAY_DISTANCES_KM = [0.25, 0.5, 1, 2, 3, 5, 8];

  function _round1(v) { return Math.round(Number(v) * 10) / 10; }

  /**
   * Solar position at a moment in LOCAL time (NOAA simplified — the same
   * approximation family as the app's sun times). Returns
   * { azimuthDeg (0–360 from north, clockwise), altitudeDeg } or null when
   * the inputs are unusable.
   */
  function solarPosition(date, lat, lon) {
    var la = Number(lat), lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo)) return null;
    var d = date ? new Date(date) : new Date();
    if (isNaN(d.getTime())) return null;
    var doy = _dayOfYear(d);
    var fracYear = 2 * Math.PI / 365 * (doy - 1 + (d.getHours() - 12) / 24);
    var eqtime = 229.18 * (0.000075
      + 0.001868 * Math.cos(fracYear) - 0.032077 * Math.sin(fracYear)
      - 0.014615 * Math.cos(2 * fracYear) - 0.040849 * Math.sin(2 * fracYear));
    var decl = 0.006918 - 0.399912 * Math.cos(fracYear) + 0.070257 * Math.sin(fracYear)
      - 0.006758 * Math.cos(2 * fracYear) + 0.000907 * Math.sin(2 * fracYear)
      - 0.002697 * Math.cos(3 * fracYear) + 0.00148 * Math.sin(3 * fracYear);
    var tz = -d.getTimezoneOffset() / 60;
    var timeOffset = eqtime + 4 * lo - 60 * tz;
    var tst = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + timeOffset;
    var ha = tst / 4 - 180; // degrees
    var laRad = la * Math.PI / 180;
    var declRad = decl;
    var haRad = ha * Math.PI / 180;
    var cosZenith = Math.sin(laRad) * Math.sin(declRad)
      + Math.cos(laRad) * Math.cos(declRad) * Math.cos(haRad);
    var altRad = Math.asin(Math.max(-1, Math.min(1, cosZenith)));
    var altDeg = altRad * 180 / Math.PI;
    // Azimuth from north (0–360, clockwise).
    var azRad = Math.atan2(
      Math.sin(haRad),
      Math.cos(haRad) * Math.sin(laRad) - Math.tan(declRad) * Math.cos(laRad)
    );
    var azDeg = (azRad * 180 / Math.PI + 180) % 360;
    if (azDeg < 0) azDeg += 360;
    // Standard atmospheric refraction for near-horizon rays (deg).
    if (altDeg > -1 && altDeg < 30) {
      var rArcmin = 1.02 / Math.tan((altDeg + 10.3 / (altDeg + 5.11)) * Math.PI / 180);
      altDeg += rArcmin / 60;
    }
    return { azimuthDeg: _round1(azDeg), altitudeDeg: _round1(altDeg) };
  }

  function _dayOfYear(d) {
    var start = new Date(d.getFullYear(), 0, 0);
    return Math.floor((d - start) / 86400000);
  }

  /**
   * Apparent angular height (degrees above the observer's local horizon) of
   * a terrain point at distance distM with elevation terrainElevM, seen
   * from observerElevM. Includes the earth-curvature drop (line-of-sight
   * over a sphere) and the standard near-horizontal refraction boost.
   */
  function horizonAngle(observerElevM, terrainElevM, distM) {
    var o = Number(observerElevM) || 0;
    var t = Number(terrainElevM);
    var d = Number(distM);
    if (!isFinite(t) || !isFinite(d) || d <= 0) return 0;
    var R = 6371000;
    var hDiff = (t - o) - (d * d) / (2 * R);
    var ang = Math.atan2(hDiff, d) * 180 / Math.PI;
    if (ang > -1 && ang < 30) {
      var rArcmin = 1.02 / Math.tan((ang + 10.3 / (ang + 5.11)) * Math.PI / 180);
      ang += rArcmin / 60;
    }
    return _round1(ang);
  }

  function _round5(v) { return Math.round(Number(v) * 100000) / 100000; }

  /** Destination point at bearing (deg from north) + distance (km). */
  function destPoint(lat, lon, bearingDeg, distKm) {
    var R = 6371;
    var brg = Number(bearingDeg) * Math.PI / 180;
    var d = Number(distKm) / R;
    var la1 = Number(lat) * Math.PI / 180;
    var lo1 = Number(lon) * Math.PI / 180;
    var la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(brg));
    var lo2 = lo1 + Math.atan2(
      Math.sin(brg) * Math.sin(d) * Math.cos(la1),
      Math.cos(d) - Math.sin(la1) * Math.sin(la2)
    );
    return {
      lat: _round5(la2 * 180 / Math.PI),
      lon: _round5(((lo2 * 180 / Math.PI + 540) % 360) - 180),
    };
  }

  /** Points along a bearing ray at the given distances (km). */
  function sampleRayPoints(origin, azimuthDeg, distancesKm) {
    if (!origin || typeof origin.lat !== 'number' || typeof origin.lon !== 'number') return [];
    var az = Number(azimuthDeg);
    if (!isFinite(az)) return [];
    var dists = Array.isArray(distancesKm) && distancesKm.length
      ? distancesKm : RAY_DISTANCES_KM;
    var out = [];
    for (var i = 0; i < dists.length; i++) {
      var dk = Number(dists[i]);
      if (!isFinite(dk) || dk <= 0) continue;
      out.push({ lat: origin.lat, lon: origin.lon, distKm: dk });
      var dest = destPoint(origin.lat, origin.lon, az, dk);
      out[out.length - 1].lat = dest.lat;
      out[out.length - 1].lon = dest.lon;
    }
    return out;
  }

  /**
   * The occlusion decision. cfg:
   *   { lat, lon, elevM?, date?, terrain: [{ distKm, elevM }...] }
   * terrain samples are points along the sun-azimuth ray (distKm from the
   * waypoint). Returns
   *   { ok:true, sunAltDeg, sunAzDeg, horizonDeg, occluded, blocker? }
   * or { ok:false } when inputs are unusable. Never fabricates — no sun or
   * no terrain → ok:false.
   */
  function ridgeShadow(cfg) {
    if (!cfg || typeof cfg !== 'object') return { ok: false };
    var lat = Number(cfg.lat), lon = Number(cfg.lon);
    if (!isFinite(lat) || !isFinite(lon)) return { ok: false };
    var sun = solarPosition(cfg.date, lat, lon);
    if (!sun) return { ok: false };
    var elevM = Number(cfg.elevM) || 0;
    var terrain = Array.isArray(cfg.terrain) ? cfg.terrain : [];
    var samples = [];
    for (var i = 0; i < terrain.length; i++) {
      var t = terrain[i];
      if (!t) continue;
      var dk = Number(t.distKm), te = Number(t.elevM);
      if (!isFinite(dk) || !isFinite(te) || dk <= 0) continue;
      samples.push({ distKm: dk, elevM: te });
    }
    samples.sort(function (a, b) { return a.distKm - b.distKm; });
    // The observer's own (level) ground blocks rays below the local
    // horizon — floor the horizon at 0° so a sun below the horizon is
    // always "in shadow".
    var horizon = 0, blocker = null;
    for (var j = 0; j < samples.length; j++) {
      var ang = horizonAngle(elevM, samples[j].elevM, samples[j].distKm * 1000);
      if (ang > horizon) {
        horizon = ang;
        blocker = { distKm: _round1(samples[j].distKm), horizonDeg: ang, terrainElevM: Math.round(samples[j].elevM) };
      }
    }
    var occluded = sun.altitudeDeg < horizon;
    var out = {
      ok: true,
      sunAltDeg: sun.altitudeDeg,
      sunAzDeg: sun.azimuthDeg,
      horizonDeg: _round1(horizon),
      occluded: occluded,
    };
    if (blocker && occluded) out.blocker = blocker;
    return out;
  }

  /**
   * Fetch terrain elevations along the sun-azimuth ray (origin + samples)
   * from the free Open-Meteo elevation API and run the occlusion check.
   * `cfg.fetchImpl` injectable for tests. Resolves the ridgeShadow result
   * or { ok:false } on any failure.
   */
  function checkWithElevationApi(cfg) {
    cfg = cfg || {};
    var lat = Number(cfg.lat), lon = Number(cfg.lon);
    if (!isFinite(lat) || !isFinite(lon)) return Promise.resolve({ ok: false });
    var sun = solarPosition(cfg.date, lat, lon);
    if (!sun) return Promise.resolve({ ok: false });
    var origin = { lat: lat, lon: lon };
    var rayPts = sampleRayPoints(origin, sun.azimuthDeg, RAY_DISTANCES_KM);
    var allPts = [origin].concat(rayPts);
    var url = elevationUrl(allPts);
    var fetcher = (cfg && typeof cfg.fetchImpl === 'function')
      ? cfg.fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!fetcher) return Promise.resolve({ ok: false });
    return fetcher(url)
      .then(function (res) { return res && res.ok ? res.json() : null; })
      .then(function (json) {
        if (!json || !Array.isArray(json.elevation)) return { ok: false };
        var elevs = json.elevation;
        var groundElevM = isFinite(Number(elevs[0])) ? Number(elevs[0]) : 0;
        var terrain = [];
        for (var i = 0; i < rayPts.length && i + 1 < elevs.length; i++) {
          var e = Number(elevs[i + 1]);
          if (!isFinite(e)) continue;
          terrain.push({ distKm: rayPts[i].distKm, elevM: e });
        }
        return ridgeShadow({
          lat: lat, lon: lon,
          elevM: cfg.elevM != null ? Number(cfg.elevM) : groundElevM,
          date: cfg.date,
          terrain: terrain,
        });
      })
      .catch(function () { return { ok: false }; });
  }

  /** Open-Meteo elevation endpoint for a list of points. */
  function elevationUrl(points) {
    if (!Array.isArray(points) || !points.length) return '';
    var lats = [], lons = [];
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
      lats.push(p.lat.toFixed(5));
      lons.push(p.lon.toFixed(5));
    }
    if (!lats.length) return '';
    return ELEVATION_URL + '?latitude=' + lats.join(',') + '&longitude=' + lons.join(',');
  }

  // ── Overlay UI (safety-beacon style; strings via opts.labels) ────────

  var RS_CSS = ''
    + '.rs-overlay{position:fixed;inset:0;z-index:12000;display:flex;align-items:center;justify-content:center;'
    + 'background:rgba(8,12,20,.55);padding:16px;}'
    + '.rs-dialog{background:var(--surface,#141b2b);border:1px solid var(--border,#2a3550);border-radius:14px;'
    + 'box-shadow:0 18px 50px rgba(0,0,0,.45);max-width:340px;width:100%;padding:18px;'
    + 'font-family:var(--font-body,Inter,system-ui,sans-serif);color:var(--text-primary,#e8edf7);}'
    + '.rs-hdr{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;}'
    + '.rs-title{font-family:var(--font-heading,Sora,system-ui);font-weight:600;font-size:15px;}'
    + '.rs-close{background:none;border:0;color:var(--text-tertiary,#8b96ad);font-size:16px;cursor:pointer;'
    + 'width:36px;height:36px;border-radius:8px;}'
    + '.rs-close:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#e8edf7);}'
    + '.rs-close:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:1px;}'
    + '.rs-verdict{display:flex;align-items:center;gap:10px;padding:12px;border-radius:10px;margin-bottom:12px;'
    + 'font-size:14px;font-weight:700;}'
    + '.rs-verdict.sun{background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.35);color:#fcd34d;}'
    + '.rs-verdict.shade{background:rgba(96,165,250,.12);border:1px solid rgba(96,165,250,.35);color:#93c5fd;}'
    + '.rs-meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;}'
    + '.rs-chip{background:rgba(255,255,255,.06);border:1px solid var(--border,#2a3550);border-radius:999px;'
    + 'padding:3px 10px;font-size:12px;color:var(--text-secondary,#b6c0d4);}'
    + '.rs-blocker{font-size:12px;color:var(--text-secondary,#b6c0d4);line-height:1.5;margin-bottom:10px;}'
    + '.rs-foot{margin-top:12px;font-size:11px;color:var(--text-tertiary,#8b96ad);}'
    + '.rs-err{padding:18px 6px;text-align:center;color:var(--text-secondary,#b6c0d4);}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _label(opts, key, fallback) {
    return (opts && opts.labels && opts.labels[key]) || fallback;
  }

  /** Dialog body from a ridgeShadow result. */
  function renderBody(result, opts) {
    if (!result || !result.ok) {
      return '<div class="rs-err">' + _esc(_label(opts, 'error', 'Shadow check unavailable — try again later.')) + '</div>';
    }
    var verdict = result.occluded
      ? '<div class="rs-verdict shade">🌑 ' + _esc(_label(opts, 'inShadow', 'In shadow')) + '</div>'
      : '<div class="rs-verdict sun">☀️ ' + _esc(_label(opts, 'inSun', 'In the sun')) + '</div>';
    var blocker = '';
    if (result.blocker) {
      blocker = '<div class="rs-blocker">' + _esc(_label(opts, 'blocker', 'Blocked by'))
        + ' ' + result.blocker.distKm + ' km '
        + _esc(_label(opts, 'ridge', 'ridge')) + ' (' + _esc(_label(opts, 'horizon', 'horizon'))
        + ' ' + result.blocker.horizonDeg + '°)</div>';
    }
    return verdict
      + '<div class="rs-meta">'
      + '<span class="rs-chip">' + _esc(_label(opts, 'sunAlt', 'Sun altitude')) + ' ' + result.sunAltDeg + '°</span>'
      + '<span class="rs-chip">' + _esc(_label(opts, 'sunAz', 'Sun azimuth')) + ' ' + result.sunAzDeg + '°</span>'
      + '<span class="rs-chip">' + _esc(_label(opts, 'horizon', 'Horizon')) + ' ' + result.horizonDeg + '°</span>'
      + '</div>'
      + blocker
      + '<p class="rs-foot">' + _esc(_label(opts, 'credit', 'Terrain + sun by Open-Meteo (free, no key)')) + '</p>';
  }

  var _cssInjected = false;
  // Inject the overlay stylesheet once (safety-beacon pattern). Without this
  // the dialog renders unstyled — no fixed positioning — so it appears to
  // "not work" when opened from the waypoint menu.
  function _ensureCss() {
    if (_cssInjected || typeof document === 'undefined') return;
    try {
      if (document.getElementById('rs-css')) { _cssInjected = true; return; }
      var style = document.createElement('style');
      style.id = 'rs-css';
      style.textContent = RS_CSS;
      (document.head || document.documentElement).appendChild(style);
      _cssInjected = true;
    } catch (_) { /* best-effort */ }
  }

  /**
   * Open the shadow-check dialog. opts: { lat, lon, elevM?, date?, labels,
   * fetchImpl }. Returns a close() function; replaces any open dialog.
   */
  function openShadowDialog(opts) {
    opts = opts || {};
    _ensureCss();
    var prev = document.getElementById('rs-overlay');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    var overlay = document.createElement('div');
    overlay.className = 'rs-overlay';
    overlay.id = 'rs-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', _label(opts, 'title', 'Ridge shadow check'));
    overlay.innerHTML = '<div class="rs-dialog">'
      + '<div class="rs-hdr"><span class="rs-title">' + _esc(_label(opts, 'title', 'Ridge shadow check')) + '</span>'
      + '<button type="button" class="rs-close" aria-label="' + _esc(_label(opts, 'close', 'Close')) + '">✕</button></div>'
      + '<div class="rs-body">' + _esc(_label(opts, 'loading', 'Checking sun vs ridge…')) + '</div>'
      + '</div>';
    document.body.appendChild(overlay);

    var closeBtn = overlay.querySelector('.rs-close');
    var bodyEl = overlay.querySelector('.rs-body');

    function close() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.removeEventListener('keydown', onKey, true);
      var was = document.activeElement;
      if (was && (was === overlay || (overlay.contains && overlay.contains(was)))) {
        var restore = opts._restoreFocus;
        if (restore && restore.focus) restore.focus();
      }
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    }
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey, true);
    closeBtn.focus();

    checkWithElevationApi(opts)
      .then(function (result) {
        bodyEl.innerHTML = renderBody(result, opts);
      })
      .catch(function () { bodyEl.innerHTML = renderBody(null, opts); });
    return close;
  }

  var api = {
    ELEVATION_URL: ELEVATION_URL,
    RAY_DISTANCES_KM: RAY_DISTANCES_KM,
    solarPosition: solarPosition,
    horizonAngle: horizonAngle,
    destPoint: destPoint,
    sampleRayPoints: sampleRayPoints,
    ridgeShadow: ridgeShadow,
    elevationUrl: elevationUrl,
    checkWithElevationApi: checkWithElevationApi,
    openShadowDialog: openShadowDialog,
  };

  if (typeof window !== 'undefined') {
    // Sanctioned bridge (scripts/window-namespace-repo-baseline.json): the
    // MapPanel seam reads window.RidgeShadow.
    window.RidgeShadow = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
