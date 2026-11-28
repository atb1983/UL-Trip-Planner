/**
 * js/gps-trail.mjs — GPS breadcrumb trail, route snapping, off-trail alerts
 * (PR-TF.2, slices 2–3).
 * =========================================================================
 * Pure, unit-tested engine for on-trail tracking:
 *   - BreadcrumbStore: versioned `td_gps_breadcrumbs` persistence — append
 *     fixes throttled by distance/time, capped, malformed-safe.
 *   - haversineM / distanceToSegmentM: distance math.
 *   - snapPointToRoute: snap a GPS fix onto the planned route polyline
 *     (returns the nearest segment point + distance + which leg).
 *   - isOffTrail: distance-from-route threshold check.
 *   - trailStats: totals over a fix list (distance traveled, max deviation,
 *     on-route fraction).
 *   - buildTrackGpx / exportTrackGpx: the recorded trail as a GPX track (the
 *     export was the missing half — the document is written by the shared
 *     mapLeaflet builder, the same one the route export uses).
 *
 * The map rendering + recording control live in mapLeaflet / MapPanel; this
 * module owns the math, the storage and the export so all three are testable
 * in plain Node.
 * Exposed as ESM named exports AND `window.GpsTrail` (classic bridge, same
 * pattern as BarometricTrend).
 */

'use strict';

var STORAGE_KEY = 'td_gps_breadcrumbs';
var MAX_FIXES = 400;
// Throttle: skip a fix closer than MIN_DIST_M to the previous one, or
// arriving within MIN_MS — GPS noise shouldn't flood the trail.
var MIN_DIST_M = 15;
var MIN_MS = 10 * 1000;
var EARTH_RADIUS_M = 6371000;

// ── Distance math ─────────────────────────────────────────────────────

/** Great-circle distance in meters (haversine). */
function haversineM(a, b) {
  if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') return NaN;
  try {
    if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
      return window.RouteUiHelpers.haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000;
    }
  } catch (_) {}
  // Last-resort inline fallback.
  var dLat = (b.lat - a.lat) * Math.PI / 180;
  var dLon = (b.lon - a.lon) * Math.PI / 180;
  var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/**
 * Distance from point p to segment [a, b] in meters. Local equirectangular
 * projection around the segment mid (accurate at trail scale).
 */
function distanceToSegmentM(p, a, b) {
  if (!p || !a || !b) return Infinity;
  var lat0 = (a.lat + b.lat) / 2 * Math.PI / 180;
  var mPerLat = 111320;
  var mPerLon = 111320 * Math.cos(lat0) || 111320;
  function toXY(q) { return { x: q.lon * mPerLon, y: q.lat * mPerLat }; }
  var A = toXY(a), B = toXY(b), P = toXY(p);
  var abx = B.x - A.x, aby = B.y - A.y;
  var len2 = abx * abx + aby * aby;
  var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((P.x - A.x) * abx + (P.y - A.y) * aby) / len2));
  var cx = A.x + t * abx, cy = A.y + t * aby;
  return Math.sqrt((P.x - cx) * (P.x - cx) + (P.y - cy) * (P.y - cy));
}

// ── Snapping + off-trail ──────────────────────────────────────────────

/**
 * Snap a point onto a route polyline. routePoints: [{lat, lon}, ...] (at
 * least 2 points). Returns { lat, lon, segmentIndex, distanceM, snapped } —
 * `snapped` false when the nearest route distance exceeds maxDistanceM
 * (point kept as-is, flagged off-trail).
 */
function snapPointToRoute(point, routePoints, maxDistanceM) {
  var out = {
    lat: point && point.lat, lon: point && point.lon,
    segmentIndex: -1, distanceM: Infinity, snapped: false,
  };
  if (!point || typeof point.lat !== 'number' || typeof point.lon !== 'number') return out;
  if (!Array.isArray(routePoints) || routePoints.length < 2) return out;
  var best = Infinity, bestIdx = -1, bestLat = point.lat, bestLon = point.lon;
  for (var i = 0; i < routePoints.length - 1; i++) {
    var a = routePoints[i], b = routePoints[i + 1];
    if (!a || typeof a.lat !== 'number' || !b || typeof b.lat !== 'number') continue;
    var d = distanceToSegmentM(point, a, b);
    if (d < best) {
      best = d;
      bestIdx = i;
      // Project onto the segment for the snapped coordinate.
      var lat0 = (a.lat + b.lat) / 2 * Math.PI / 180;
      var mPerLat = 111320;
      var mPerLon = 111320 * Math.cos(lat0) || 111320;
      var Ax = a.lon * mPerLon, Ay = a.lat * mPerLat;
      var Bx = b.lon * mPerLon, By = b.lat * mPerLat;
      var Px = point.lon * mPerLon, Py = point.lat * mPerLat;
      var abx = Bx - Ax, aby = By - Ay;
      var len2 = abx * abx + aby * aby;
      var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((Px - Ax) * abx + (Py - Ay) * aby) / len2));
      bestLat = (Ay + t * aby) / mPerLat;
      bestLon = (Ax + t * abx) / mPerLon;
    }
  }
  if (bestIdx >= 0) {
    out.segmentIndex = bestIdx;
    out.distanceM = Math.round(best * 10) / 10;
    out.snapped = best <= (maxDistanceM == null ? 100 : maxDistanceM);
    if (out.snapped) { out.lat = bestLat; out.lon = bestLon; }
  }
  return out;
}

/** True when the point is farther than thresholdM from the route. */
function isOffTrail(point, routePoints, thresholdM) {
  if (!point || typeof point.lat !== 'number') return false;
  if (!Array.isArray(routePoints) || routePoints.length < 2) return false;
  var best = Infinity;
  for (var i = 0; i < routePoints.length - 1; i++) {
    var a = routePoints[i], b = routePoints[i + 1];
    if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') continue;
    var d = distanceToSegmentM(point, a, b);
    if (d < best) best = d;
  }
  return best > (thresholdM == null ? 100 : thresholdM);
}

/**
 * Distance from a point to the whole route polyline (meters) — the nearest
 * segment distance. Infinity when the route is missing. (PR-TF.4 reuses
 * this for route-aware POI proximity.)
 */
function routeDistanceM(point, routePoints) {
  if (!point || typeof point.lat !== 'number' || !Array.isArray(routePoints) || routePoints.length < 2) {
    return Infinity;
  }
  var best = Infinity;
  for (var i = 0; i < routePoints.length - 1; i++) {
    var a = routePoints[i], b = routePoints[i + 1];
    if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') continue;
    var d = distanceToSegmentM(point, a, b);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Position of the newest fix along the route, in km from the trailhead
 * (project onto the route polyline and accumulate). Returns null when there
 * are no fixes or the route is missing. Used by the elevation GPS cursor
 * (PR-TF.1).
 */
function positionAlongRouteKm(fixes, routePoints) {
  if (!Array.isArray(fixes) || !fixes.length) return null;
  var fix = fixes[fixes.length - 1];
  if (!fix || typeof fix.lat !== 'number') return null;
  return nearestRouteKm(fix, routePoints);
}

/**
 * Km along the route at the nearest projection of `point` onto the route
 * polyline (trailhead = 0). The general form behind positionAlongRouteKm;
 * reused by the Water Radar widget for real route-proximity POI distances
 * (PR-TF.4). Null when the route is missing or the point is invalid.
 */
function nearestRouteKm(point, routePoints) {
  if (!point || typeof point.lat !== 'number' || typeof point.lon !== 'number') return null;
  if (!Array.isArray(routePoints) || routePoints.length < 2) return null;
  var best = Infinity, bestIdx = -1, bestT = 0;
  for (var i = 0; i < routePoints.length - 1; i++) {
    var a = routePoints[i], b = routePoints[i + 1];
    if (!a || !b || typeof a.lat !== 'number' || typeof b.lat !== 'number') continue;
    var lat0 = (a.lat + b.lat) / 2 * Math.PI / 180;
    var mPerLat = 111320;
    var mPerLon = 111320 * Math.cos(lat0) || 111320;
    var Ax = a.lon * mPerLon, Ay = a.lat * mPerLat;
    var Bx = b.lon * mPerLon, By = b.lat * mPerLat;
    var Px = point.lon * mPerLon, Py = point.lat * mPerLat;
    var abx = Bx - Ax, aby = By - Ay;
    var len2 = abx * abx + aby * aby;
    var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((Px - Ax) * abx + (Py - Ay) * aby) / len2));
    var cx = Ax + t * abx, cy = Ay + t * aby;
    var d = Math.sqrt((Px - cx) * (Px - cx) + (Py - cy) * (Py - cy));
    if (d < best) { best = d; bestIdx = i; bestT = t; }
  }
  if (bestIdx < 0) return null;
  var km = 0;
  for (var j = 0; j < bestIdx; j++) {
    var p1 = routePoints[j], p2 = routePoints[j + 1];
    var seg = p1 && p2 && typeof p1.lat === 'number'
      ? haversineM(p1, p2) / 1000 : 0;
    km += isFinite(seg) ? seg : 0;
  }
  var a2 = routePoints[bestIdx], b2 = routePoints[bestIdx + 1];
  var partial = a2 && b2 ? (haversineM(a2, b2) / 1000) * bestT : 0;
  km += isFinite(partial) ? partial : 0;
  return Math.round(km * 100) / 100;
}

/**
 * Summaries over a fix list: distance traveled (m), max deviation from the
 * route (m, when routePoints given), off-trail fix count + on-route
 * fraction.
 */
function trailStats(fixes, routePoints, thresholdM) {
  var distanceM = 0;
  for (var i = 1; i < fixes.length; i++) {
    var d = haversineM(fixes[i - 1], fixes[i]);
    if (isFinite(d)) distanceM += d;
  }
  var maxDev = 0, offCount = 0;
  if (Array.isArray(routePoints) && routePoints.length >= 2) {
    for (var j = 0; j < fixes.length; j++) {
      var f = fixes[j];
      if (!f || typeof f.lat !== 'number') continue;
      var dev = Infinity;
      for (var k = 0; k < routePoints.length - 1; k++) {
        var a = routePoints[k], b = routePoints[k + 1];
        if (!a || !b || typeof a.lat !== 'number') continue;
        var dd = distanceToSegmentM(f, a, b);
        if (dd < dev) dev = dd;
      }
      if (dev !== Infinity && dev > maxDev) maxDev = dev;
      if (dev !== Infinity && dev > (thresholdM == null ? 100 : thresholdM)) offCount++;
    }
  }
  return {
    distanceM: Math.round(distanceM * 10) / 10,
    maxDeviationM: routePoints ? Math.round(maxDev * 10) / 10 : null,
    offTrailFixes: offCount,
    onRouteFraction: fixes.length ? Math.round((1 - offCount / fixes.length) * 100) / 100 : 1,
  };
}

// ── Breadcrumb storage ────────────────────────────────────────────────

/**
 * The trip's confirmation state — the ONE object that says whether a trip is
 * running (and since when).
 *
 * `window.tdTripConfirmState` is a live VIEW of it, published by
 * `src/views/ActiveTripView.mjs`. This read used to trust that view alone, so a
 * session where the Active Trip view had not mounted (the app opened on the
 * map, or a screen that never renders it) saw NO trip: `appendFix` refused every
 * fix, the map had no walked line, and the footer GPS popover sat on "—" for
 * pace and recorded distance while the phone was moving (user report 2026-11-28:
 * "I'm mocking the GPS but for the app it should behave the same"). The
 * persisted copy is the same state the view writes, so it is the honest
 * fallback rather than a second source of truth.
 */
function readTripConfirmState() {
  try {
    if (typeof window === 'undefined') return null;
    var cs = (typeof window.tdTripConfirmState === 'object' && window.tdTripConfirmState) ? window.tdTripConfirmState : null;
    if (cs) return cs;
    var raw = window.localStorage ? window.localStorage.getItem('td_active_trip_confirm_state') : null;
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

/**
 * Where a walk with no trip running is recorded. One rolling key per "not on a
 * trip" stretch, persisted so it survives a reload (the map must still show the
 * walk so far).
 */
var SESSION_KEY = 'td_gps_session_key';

/**
 * The key breadcrumbs are recorded under.
 *
 * The trip's key when one is running — a new trip gets a clean trail (user
 * request: "it will reset if we discard or create a new one"). With NO trip, a
 * SESSION key: the map has a live position and the walker expects the ground
 * they covered to be drawn (user report 2026-11-28: "it doesn't leave any
 * drawing of the previously walked route … we need to record and paint and draw
 * the user location's movements"). Before this, no trip meant `appendFix`
 * refused every fix, so the map showed a moving dot over empty ground no matter
 * what the GPS was doing.
 */
function _recordingKey() {
  var trip = _activeTripKey();
  if (trip) return trip;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    var k = String(window.localStorage.getItem(SESSION_KEY) || '').trim();
    if (!k) {
      k = 'session-' + Date.now();
      window.localStorage.setItem(SESSION_KEY, k);
    }
    return k;
  } catch (_) { return ''; }
}

function _activeTripKey() {
  try {
    var cs = readTripConfirmState();
    if (!cs) return '';
    var id = cs.tripId || cs.id || cs.planId || '';
    var started = cs.startedAt || cs.mission_deployed_at || cs.deployedAt || '';
    var key = String(started || '').trim();
    if (!key && id) key = String(id).trim();
    return key;
  } catch (_) { return ''; }
}

function _normalizeFixes(arr) {
  if (!Array.isArray(arr)) return [];
  var out = [];
  for (var i = 0; i < arr.length; i++) {
    var f = arr[i];
    if (f && typeof f.t === 'number' && typeof f.lat === 'number' && typeof f.lon === 'number' &&
        isFinite(f.t) && isFinite(f.lat) && isFinite(f.lon)) {
      out.push({ t: f.t, lat: f.lat, lon: f.lon, accuracy: f.accuracy != null ? Math.round(f.accuracy) : null });
    }
  }
  return out;
}

function _readState() {
  var raw = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      raw = window.localStorage.getItem(STORAGE_KEY);
    }
  } catch (_) { /* ignore */ }
  if (!raw) return { tripKey: '', fixes: [] };
  try {
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Legacy format: plain fixes array. Keep them only if we can bind to
      // the current active trip; otherwise they belong to an unknown/old trip.
      var legacyKey = _recordingKey();
      return { tripKey: legacyKey, fixes: legacyKey ? _normalizeFixes(parsed) : [] };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        tripKey: String(parsed.tripKey || '').trim(),
        fixes: _normalizeFixes(parsed.fixes)
      };
    }
  } catch (_) {}
  return { tripKey: '', fixes: [] };
}

function _writeState(state) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1,
        tripKey: String((state && state.tripKey) || '').trim(),
        fixes: Array.isArray(state && state.fixes) ? state.fixes : []
      }));
    }
  } catch (_) { /* best-effort */ }
}

function _read() {
  var st = _readState();
  var active = _recordingKey();
  // A different trip (or a fresh session) owns the trail now: those fixes are
  // not THIS walk's, so they are dropped rather than drawn under the walker.
  if (active && st.tripKey !== active) {
    _writeState({ tripKey: active, fixes: [] });
    return [];
  }
  return st.fixes;
}

function _write(arr) {
  var active = _recordingKey();
  _writeState({ tripKey: active || '', fixes: Array.isArray(arr) ? arr : [] });
}

function _syncTripState() {
  var active = _activeTripKey();
  var st = _readState();
  if (active && st.tripKey !== active) {
    st = { tripKey: active, fixes: [] };
    _writeState(st);
  } else if (!active && st.tripKey) {
    // No active trip: keep storage but don't expose stale fixes as current.
  }
  return st;
}

/**
 * Append a GPS fix with throttling (skip if < MIN_DIST_M from the previous
 * fix or within MIN_MS). Returns the new fix count (0 when rejected).
 */
function appendFix(fix) {
  if (!fix || typeof fix.lat !== 'number' || typeof fix.lon !== 'number' ||
      !isFinite(fix.lat) || !isFinite(fix.lon)) return 0;
  var active = _recordingKey();
  if (!active) return 0;
  var now = typeof fix.t === 'number' && isFinite(fix.t) ? fix.t : Date.now();
  var st = _readState();
  var arr = (st.tripKey === active) ? st.fixes.slice() : [];
  var last = arr.length ? arr[arr.length - 1] : null;
  if (last) {
    var d = haversineM(last, { lat: fix.lat, lon: fix.lon });
    if (d < MIN_DIST_M) return arr.length;
    if ((now - last.t) < MIN_MS && arr.length > 1) return arr.length;
  }
  arr.push({ t: now, lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy != null ? Math.round(fix.accuracy) : null });
  if (arr.length > MAX_FIXES) arr = arr.slice(arr.length - MAX_FIXES);
  _writeState({ tripKey: active, fixes: arr });
  return arr.length;
}

/** Current fix list (newest last). Never throws. */
function getFixes() {
  return _read();
}

/**
 * How fast the walker is moving RIGHT NOW, in km/h — the ONE pace the shell's GPS
 * popover and the on-route HUD both state.
 *
 * Measured from the recorded fixes, not from a speed field: the browser's
 * `coords.speed` is null on most devices, and a number derived from the same
 * breadcrumbs the map draws cannot disagree with the trail beside it. The window
 * is the last few minutes, so a pause lets the figure fall instead of being
 * anchored to a morning average.
 *
 * @param {Object} [opts] { nowMs, windowMs, minM }
 * @returns {number|null|0} km/h · 0 when standing still · null when unknowable
 */
function currentPaceKph(opts) {
  var o = opts || {};
  var fixes = getFixes();
  if (!Array.isArray(fixes) || fixes.length < 2) return null;
  var nowMs = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
  var windowMs = (typeof o.windowMs === 'number' && o.windowMs > 0) ? o.windowMs : 180000;
  var minM = (typeof o.minM === 'number' && o.minM > 0) ? o.minM : 15;
  var cut = nowMs - windowMs;
  var recent = [];
  for (var i = 0; i < fixes.length; i++) {
    if (fixes[i] && typeof fixes[i].t === 'number' && fixes[i].t >= cut) recent.push(fixes[i]);
  }
  // A trail that stopped growing (a break, a tunnel) still has its last hops:
  // the pace is then whatever those hops measured, never a fabricated zero.
  if (recent.length < 2) recent = fixes.slice(-3);
  if (recent.length < 2) return null;
  var first = recent[0];
  var last = recent[recent.length - 1];
  var hours = (last.t - first.t) / 3600000;
  if (!(hours > 0)) return null;
  var distM = 0;
  for (var k = 1; k < recent.length; k++) {
    var d = haversineM(recent[k - 1], recent[k]);
    if (isFinite(d)) distM += d;
  }
  if (distM < minM) return 0;
  var kph = (distM / 1000) / hours;
  // Below 0.3 km/h is the phone's own noise; above 40 km/h is a relock or a
  // vehicle, neither of which is a walking pace.
  if (!isFinite(kph) || kph < 0.3 || kph > 40) return null;
  return kph;
}

/** Wipe the trail (used by tests + the Clear action). */
function clearFixes() {
  _write([]);
}

/** Active trip key used to scope recorded GPS breadcrumbs. */
function getActiveTripKey() {
  return _activeTripKey();
}

/** Clear recorded breadcrumbs when the active trip changed. */
function syncTrip() {
  var active = _activeTripKey();
  var st = _readState();
  if (active && st.tripKey !== active) {
    _writeState({ tripKey: active, fixes: [] });
  }
  if (active) {
    // A trip has taken over recording: its key now scopes the trail, and the
    // next non-trip stretch starts a NEW session instead of inheriting this
    // one's key (which would look like "the trail did not reset").
    try { if (typeof window !== 'undefined' && window.localStorage) window.localStorage.removeItem(SESSION_KEY); } catch (_) {}
  }
  return active;
}

// ── Recorded-track export (GPX) ───────────────────────────────────────
// The EXPORT half of the recorder: a recorded trail could be drawn on the map
// but not taken out of the app. The document is written by the shared
// mapLeaflet builder — the SAME one the route export uses — so a recorded track
// and a planned route leave in one format, from one place. Reached from the map
// More menu and the Active Trip wrap-up export hub (which only ask this module,
// the owner of td_gps_breadcrumbs, whether a trail exists).
var MAX_EXPORT_FIXES = 10000;

/** i18n through the app bridge; falls back to English (no dialog dependency). */
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      return window.globalT(key) || fallback || key;
    }
  } catch (_) { /* fall through */ }
  return fallback || key;
}

function _toast(msg, type) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type || 'info');
    }
  } catch (_) { /* best-effort */ }
}

function _mapLeaflet() {
  return (typeof window !== 'undefined' && window.mapLeaflet) || null;
}

/**
 * GPX document name for a recorded trail: "<trip> — recorded trail". The
 * `{name}` substitution happens here because the dict lookup does not
 * interpolate, and the trip's own noun must survive translation.
 */
function recordedTrackName(name) {
  if (!name) return _t('panel.map.gpsTrailExportDefaultName', 'Recorded trail');
  return String(_t('panel.map.gpsTrailExportName', '{name} — recorded trail'))
    .replace('{name}', String(name));
}

/**
 * The recorded trail as a GPX document, or null when nothing was recorded.
 * opts: { name?, fixes? } — `fixes` defaults to the stored trail. Passed to
 * the builder as `track` (not `waypoints`): the breadcrumb IS the geometry, so
 * buildGpx writes one <trkpt> per fix. Only the newest MAX_EXPORT_FIXES are
 * written so a long trip still yields a file a GPS device can open.
 */
function buildTrackGpx(opts) {
  opts = opts || {};
  var m = _mapLeaflet();
  if (!m || typeof m.buildGpx !== 'function') return null;
  var fixes = Array.isArray(opts.fixes) ? opts.fixes : getFixes();
  if (!fixes.length) return null;
  var track = fixes.length > MAX_EXPORT_FIXES
    ? fixes.slice(fixes.length - MAX_EXPORT_FIXES) : fixes;
  return m.buildGpx({ name: recordedTrackName(opts.name), track: track });
}

/**
 * Build + download the recorded trail. Returns true when bytes were handed
 * over; an empty trail is refused with an honest toast rather than written as
 * an empty (or "null") file.
 */
function exportTrackGpx(opts) {
  opts = opts || {};
  if (!getFixes().length) {
    _toast(_t('panel.map.gpsTrailExportEmpty', 'No recorded trail to export'), 'warn');
    return false;
  }
  var gpx = buildTrackGpx(opts);
  var m = _mapLeaflet();
  if (!gpx || !m || typeof m.downloadTextFile !== 'function') {
    _toast(_t('panel.map.gpsTrailExportUnavailable', 'Trail export unavailable. Please update the app.'), 'warn');
    return false;
  }
  var slug = String(opts.name || 'recorded-track').replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '').toLowerCase() || 'recorded-track';
  m.downloadTextFile({ filename: slug + '-recorded.gpx', text: gpx });
  _toast(_t('panel.map.gpsTrailExported', '📍 Recorded trail exported'), 'success');
  return true;
}

var GpsTrail = {
  STORAGE_KEY: STORAGE_KEY,
  MAX_FIXES: MAX_FIXES,
  MAX_EXPORT_FIXES: MAX_EXPORT_FIXES,
  buildTrackGpx: buildTrackGpx,
  exportTrackGpx: exportTrackGpx,
  recordedTrackName: recordedTrackName,
  MIN_DIST_M: MIN_DIST_M,
  MIN_MS: MIN_MS,
  haversineM: haversineM,
  distanceToSegmentM: distanceToSegmentM,
  routeDistanceM: routeDistanceM,
  nearestRouteKm: nearestRouteKm,
  positionAlongRouteKm: positionAlongRouteKm,
  snapPointToRoute: snapPointToRoute,
  isOffTrail: isOffTrail,
  trailStats: trailStats,
  appendFix: appendFix,
  getFixes: getFixes,
  currentPaceKph: currentPaceKph,
  clearFixes: clearFixes,
  getActiveTripKey: getActiveTripKey,
  readTripConfirmState: readTripConfirmState,
  syncTrip: syncTrip,
};

if (typeof window !== 'undefined') {
  window.GpsTrail = GpsTrail;
}

export {
  GpsTrail,
  haversineM,
  distanceToSegmentM,
  routeDistanceM,
  nearestRouteKm,
  positionAlongRouteKm,
  snapPointToRoute,
  isOffTrail,
  trailStats,
  appendFix,
  getFixes,
  currentPaceKph,
  clearFixes,
  getActiveTripKey,
  readTripConfirmState,
  syncTrip,
  buildTrackGpx,
  exportTrackGpx,
};
