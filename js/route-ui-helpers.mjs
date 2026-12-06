// js/route-ui-helpers.mjs
// =====================================================================
// Shared route-UI helpers — single source of truth for the formatting /
// escaping / activity-vocabulary helpers that SavedRoutesPanel,
// route-actions, TripHistoryWidget and others each re-defined privately
// (legacy-gas-runtime-findings F2: "Panels are self-contained IIFEs that
// redefine shared utilities").
//
// ESM consumers `import { esc, fmtDate, ... }` from here. Classic inlined
// scripts that cannot `import` (GAS include pipeline) receive the same set
// as `window.RouteUiHelpers` — a sanctioned bridge recorded in
// scripts/window-namespace-repo-baseline.json (AGENTS §8). The bridge is
// the transitional seam; when every consumer is a module the window write
// is deleted (findings P4).
//
// No dependencies beyond stable globals (window.globalT, window.globalShowToast,
// window.Units) — the same contracts the legacy copies used, so behavior is
// identical.

export function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/** Resolve an i18n key; falls back to fallback when dict is unavailable. */
export function t(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    return window.globalT(key) || fallback || key;
  }
  return fallback || key;
}

export function toast(msg, type) {
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    window.globalShowToast(msg, type || 'info');
  }
}

/** Format total seconds as "Xh Ym". */
export function fmtDuration(totalSec) {
  if (totalSec == null || totalSec <= 0) return '--';
  var hrs = Math.floor(totalSec / 3600);
  var mins = Math.round((totalSec % 3600) / 60);
  if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
  if (hrs > 0) return hrs + 'h';
  return mins + 'm';
}

/** Format a Date as YYYY-MM-DD. */
export function fmtDate(ts) {
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

/** Relative time: "2d ago", "1w ago", "just now". */
export function relativeTime(ts) {
  var now = Date.now();
  var diff = now - ts;
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.round(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.round(diff / 3600000) + 'h ago';
  if (diff < 604800000) return Math.round(diff / 86400000) + 'd ago';
  return Math.round(diff / 604800000) + 'w ago';
}

/** Haversine distance in km. */
export function haversineKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Distance via the canonical Units module (metric fallback). */
export function fmtRouteDist(km) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatDistance === 'function') {
    return window.Units.formatDistance(km, { inKm: true });
  }
  return km.toFixed(1) + ' km';
}

/**
 * The gap between two things that sit still — a place beside a stop, a stop
 * beside the route. Under a kilometre it is metres, because "0.0 km" is what a
 * coarse road-distance formatter says about 25 m and it says nothing.
 * `null`/"" print nothing: no measurement must never read as zero metres.
 */
export function fmtRouteGap(km) {
  if (km == null || km === '') return '';
  var n = Number(km);
  if (!isFinite(n) || n < 0) return '';
  if (n < 1) return Math.round(n * 1000) + ' m';
  return (Math.round(n * 10) / 10) + ' km';
}

/** Elevation via the canonical Units module (metric fallback). */
export function fmtRouteElev(metres) {
  if (typeof window !== 'undefined' && window.Units && typeof window.Units.formatElevation === 'function') {
    return window.Units.formatElevation(metres);
  }
  return Math.round(metres).toLocaleString() + ' m';
}

/**
 * Sum positive elevation deltas across a geometry point array of the form
 * `[lon, lat, elev]`. Pure — extracted from MapPanel (god-file decoupling)
 * so both the map stats and any route summary share one implementation.
 * @param {Array} coords - array of [lon, lat, elev] tuples.
 * @returns {number} total positive ascent in metres (rounded).
 */
export function ascentFromCoords(coords) {
  if (!coords || coords.length < 2) return 0;
  var total = 0;
  for (var c = 1; c < coords.length; c++) {
    if (coords[c].length < 3 || coords[c - 1].length < 3) continue;
    var d = coords[c][2] - coords[c - 1][2];
    if (d > 0) total += d;
  }
  return Math.round(total);
}

/**
 * Sum negative elevation deltas (descent) across a geometry point array of
 * the form `[lon, lat, elev]`. Mirror of ascentFromCoords — pure, shared
 * by the map stats, the AT route card, and the designer preview card so the
 * two surfaces can never diverge (user request: show descent too).
 * @param {Array} coords - array of [lon, lat, elev] tuples.
 * @returns {number} total descent in metres (rounded, positive value).
 */
export function descentFromCoords(coords) {
  if (!coords || coords.length < 2) return 0;
  var total = 0;
  for (var c = 1; c < coords.length; c++) {
    if (coords[c].length < 3 || coords[c - 1].length < 3) continue;
    var d = coords[c - 1][2] - coords[c][2];
    if (d > 0) total += d;
  }
  return Math.round(total);
}

/**
 * The length of a GeoJSON `[lon, lat, …]` line in km — 0 when it is not a line.
 *
 * The LINE's length, not the hops between its stops. A track records thousands
 * of vertices and only two stops (start and finish), so measuring the stops
 * answers the straight-line distance between them: a 14.4 km imported route
 * read 3.9 km, and the completion estimate was priced off that shorter length
 * (user report 2026-11-20).
 */
function _lineDistanceKm(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return 0;
  var km = 0;
  for (var i = 1; i < coords.length; i++) {
    var a = coords[i - 1], b = coords[i];
    if (!Array.isArray(a) || !Array.isArray(b)) continue;
    var alat = Number(a[1]), alon = Number(a[0]);
    var blat = Number(b[1]), blon = Number(b[0]);
    if (!isFinite(alat) || !isFinite(alon) || !isFinite(blat) || !isFinite(blon)) continue;
    km += haversineKm(alat, alon, blat, blon);
  }
  return km;
}

/**
 * The ONE elevation-profile series for a route — the array a chart plots and
 * the range a report prints. Two canonical sources, in a fixed order, and
 * never a fabricated third:
 *
 *   1. 'geometry'  — the router's polyline (`routeFeature.geometry.coordinates`
 *                    as [[lon, lat, elev], …]). Every vertex carries a real
 *                    elevation, so the profile follows the line the user sees.
 *   2. 'waypoints' — the stop elevations, and only when EVERY stop has one. A
 *                    partly-populated set is refused: the gaps would have to be
 *                    invented to draw a line through them.
 *
 * Null when neither source yields a series (a hand-drawn route with no
 * elevations: there is nothing honest to plot).
 *
 * Consumers: the map panel's chart, the PDF report and the image export — so a
 * printed profile can never disagree with the on-screen one.
 *
 * @param {Object} route - canonical route object (saved-route or draft shape).
 * @returns {{source:'geometry'|'waypoints',
 *            points:Array<{dist:number, elev:number, lat:number, lon:number}>,
 *            distance:number, min:number, max:number,
 *            ascent:number, descent:number}|null}
 *          `dist` is cumulative km from the first point; ascent/descent are the
 *          summed positive/negative deltas of the same series.
 */
export function routeElevationProfile(route) {
  route = route || {};
  var series = null;
  var source = 'geometry';
  var coords = route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates;
  if (Array.isArray(coords) && coords.length >= 2 && _everyPointHasElev(coords)) {
    series = _seriesFromCoords(coords);
  }
  if (!series) {
    var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
    if (wps.length >= 2 && _everyPointHasElev(wps)) {
      source = 'waypoints';
      series = _seriesFromCoords(wps);
    }
  }
  if (!series || series.length < 2) return null;

  var min = Infinity, max = -Infinity, ascend = 0, descend = 0;
  for (var i = 0; i < series.length; i++) {
    var e = series[i].elev;
    if (e < min) min = e;
    if (e > max) max = e;
    if (i > 0) {
      var delta = e - series[i - 1].elev;
      if (delta > 0) ascend += delta; else descend -= delta;
    }
  }
  return {
    source: source,
    points: series,
    distance: series[series.length - 1].dist,
    min: Math.round(min),
    max: Math.round(max),
    ascent: Math.round(ascend),
    descent: Math.round(descend)
  };
}

/**
 * The trip's duration when the route carries no routing ETA — an ESTIMATE from
 * the route's own distance and elevation profile at its activity's pace.
 *
 * A manual chain (and a route the user drew by hand) has `duration: null` until
 * a routing engine answers, so every surface printing that figure showed `--`
 * for a route whose length and shape are both known (user report: "why are we
 * not able to show this? this is the estimated duration").
 *
 * This is never a fabricated measurement: it is the pace engine's
 * gradient-adjusted walking time (Naismith/Tobler-style, js/pace-engine.mjs)
 * over the route's OWN profile, falling back to the activity's flat base pace
 * when the route carries no elevations ("pace" source). Callers MUST present it
 * as an estimate — routeStatsAreEstimated is the sibling provenance rule.
 *
 * Returns { sec, source, estimated: true } or null when there is no distance to
 * price (a route with no length has no duration to estimate either).
 */
export function estimateRouteDurationSec(route, stats) {
  route = route || {};
  var st = stats || computeRouteStats(route);
  var km = (st && typeof st.dist === 'number' && isFinite(st.dist) && st.dist > 0) ? st.dist : 0;
  if (!km) return null;
  var activity = route.activity || route.transportMode || '';
  var baseKph = baseKphForActivity(activity, 4.5);
  var profile = routeElevationProfile(route);
  var pts = (profile && Array.isArray(profile.points) && profile.points.length >= 2)
    ? profile.points : null;
  var source = pts ? 'profile' : 'pace';
  var hours = null;
  try {
    var PE = (typeof window !== 'undefined') ? window.PaceEngine : null;
    if (PE && typeof PE.etaForProfile === 'function') {
      var res = PE.etaForProfile(pts, km, baseKph);
      if (res && typeof res.hours === 'number' && isFinite(res.hours) && res.hours > 0) hours = res.hours;
    }
  } catch (_) { hours = null; }
  if (hours == null) hours = km / baseKph;
  if (!isFinite(hours) || hours <= 0) return null;
  return { sec: Math.round(hours * 3600), source: source, estimated: true };
}

/**
 * The Duration figure a surface prints, with its provenance — one owner for the
 * "is this measured or derived?" rule so the card's stat strip, the full Trip
 * Route panel and anything else showing a duration always mark it the same way.
 *
 * The route's own routing ETA wins when it has one. Otherwise the shared
 * estimate (estimateRouteDurationSec) is printed with a `~` prefix and
 * `estimated: true`, which callers use to add the "est." label + tooltip.
 *
 * Returns { text, sec, estimated }. `text` is '--' when there is nothing to
 * price (no distance) — never a fabricated zero.
 */
export function routeDurationDisplay(route, stats) {
  var st = stats || computeRouteStats(route || {});
  if (st && typeof st.duration === 'number' && isFinite(st.duration) && st.duration > 0) {
    return { text: fmtDuration(st.duration), sec: st.duration, estimated: false };
  }
  var est = estimateRouteDurationSec(route || {}, st);
  if (!est || !est.sec) return { text: fmtDuration(null), sec: null, estimated: false };
  return { text: '~' + fmtDuration(est.sec), sec: est.sec, estimated: true };
}

/** True when every entry carries a finite numeric elevation as `elev` or as a
 *  `[lon, lat, elev]` third element (the two shapes this module reads). */
function _everyPointHasElev(pts) {
  for (var i = 0; i < pts.length; i++) {
    var p = pts[i];
    var e = Array.isArray(p) ? p[2] : (p ? p.elev : undefined);
    if (typeof e !== 'number' || !isFinite(e)) return false;
  }
  return true;
}

/** Cumulative-km + elevation series from either point shape, no fabrication. */
function _seriesFromCoords(pts) {
  var out = [], dist = 0;
  for (var i = 0; i < pts.length; i++) {
    var isArr = Array.isArray(pts[i]);
    var lon = isArr ? pts[i][0] : pts[i].lon;
    var lat = isArr ? pts[i][1] : pts[i].lat;
    var elev = isArr ? pts[i][2] : pts[i].elev;
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;
    if (i > 0) dist += haversineKm(out[i - 1].lat, out[i - 1].lon, lat, lon);
    out.push({ dist: dist, elev: elev, lat: lat, lon: lon });
  }
  return out;
}

/**
 * Shared route-stats aggregator (user request: ONE source for the AT route
 * card + the designer map card so they can never diverge). Accepts a route
 * object in either of the two canonical shapes:
 *   - saved-route: { distance, ascent, descent, duration, waypoints: [{lat,lon,…}] }
 *   - geometry:    { routeFeature: { geometry: { coordinates: [[lon,lat,elev],…] } } }
 * Returns {
 *   dist, ascent, descent, duration (null when unknown — never fabricated),
 *   count, legs (cumulative km per waypoint, for leg breakdowns)
 * }.
 * Prefer the route's explicit fields; fall back to computing distance via
 * haversine (waypoints) and ascent/descent via elevation (geometry)
 * exactly like the surfaces used to do privately.
 */
export function computeRouteStats(route) {
  route = route || {};
  var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
  var geo = route.routeFeature && route.routeFeature.geometry && route.routeFeature.geometry.coordinates;
  var dist = (typeof route.distance === 'number' && isFinite(route.distance)) ? route.distance : null;
  var ascent = (typeof route.ascent === 'number' && isFinite(route.ascent)) ? route.ascent : null;
  var descent = (typeof route.descent === 'number' && isFinite(route.descent)) ? route.descent : null;
  var duration = (typeof route.duration === 'number' && isFinite(route.duration)) ? route.duration : null;
  // Elevation fallback: geometry coordinates carry [lon, lat, elev].
  if ((ascent == null || descent == null) && Array.isArray(geo)) {
    if (ascent == null) ascent = ascentFromCoords(geo);
    if (descent == null) descent = descentFromCoords(geo);
  }
  // The route's own stored distance wins (a route that says how long it is, is).
  // Otherwise measure the LINE when one is carried, and only then the hops
  // between stops: a two-stop imported track has no `distance` on its assembled
  // handoff, and the stop-to-stop chain answered its straight-line length
  // instead of its real 14.4 km (user report 2026-11-20).
  var lineKm = (dist == null) ? _lineDistanceKm(geo) : 0;
  // km-along-route legs + distance: use the saved distance when present,
  // otherwise sum the haversine legs. Each element = cumulative km at that
  // waypoint (legs[0] = 0).
  var cum = 0;
  var legs = [];
  for (var i = 0; i < wps.length; i++) {
    if (i > 0) {
      var a = wps[i - 1], b = wps[i];
      if (a && b && typeof a.lat === 'number' && typeof a.lon === 'number' &&
          typeof b.lat === 'number' && typeof b.lon === 'number') {
        cum += haversineKm(a.lat, a.lon, b.lat, b.lon);
      }
    }
    legs.push(Math.round(cum * 100) / 100);
  }
  if (dist == null) {
    if (lineKm > 0) dist = Math.round(lineKm * 10) / 10;
    else dist = cum > 0 ? Math.round(cum * 10) / 10 : (wps.length ? 0 : null);
  }
  // Normalize the legs to the distance share (a route's line is longer than the
  // hop between its stops, and its own saved distance may differ again).
  if (dist != null && cum > 0 && wps.length > 1) {
    var scale = dist / cum;
    for (var li = 1; li < legs.length; li++) legs[li] = Math.round(legs[li] * scale * 100) / 100;
  }
  // Per-leg cumulative ascent/descent from route geometry, mapped to waypoint
  // legs by cumulative line distance. This is different from net elevation
  // change between waypoints and matches the total ascent/descent semantics.
  var legAscent = [];
  var legDescent = [];
  for (var lai = 0; lai < wps.length; lai++) { legAscent.push(0); legDescent.push(0); }
  if (Array.isArray(geo) && geo.length >= 2 && wps.length > 1) {
    var geoCum = [0];
    for (var gi = 1; gi < geo.length; gi++) {
      var gA = geo[gi - 1], gB = geo[gi];
      var gLonA = Array.isArray(gA) ? gA[0] : gA.lon, gLatA = Array.isArray(gA) ? gA[1] : gA.lat;
      var gLonB = Array.isArray(gB) ? gB[0] : gB.lon, gLatB = Array.isArray(gB) ? gB[1] : gB.lat;
      var gStep = (typeof gLatA === 'number' && typeof gLonA === 'number' && typeof gLatB === 'number' && typeof gLonB === 'number')
        ? haversineKm(gLatA, gLonA, gLatB, gLonB) : 0;
      geoCum.push(geoCum[gi - 1] + gStep);
    }
    var geoTotal = geoCum[geoCum.length - 1] || 0;
    var legThresholds = legs.slice();
    // Align thresholds to geometry total when route distance came from geometry/explicit dist.
    var distForLegs = (typeof dist === 'number' && dist > 0) ? dist : (geoTotal > 0 ? geoTotal : 0);
    var outAndBackOneWay = false;
    if (geoTotal > 0 && distForLegs > geoTotal * 1.5 && wps.length >= 2) {
      // Geometry covers only one direction while legs span a longer out-and-back.
      // Splitting one-way geometry across return legs produces wrong per-leg values.
      var _firstWp = wps[0], _lastWp = wps[wps.length - 1];
      var _sameEnds = !!(_firstWp && _lastWp
        && typeof _firstWp.lat === 'number' && typeof _firstWp.lon === 'number'
        && typeof _lastWp.lat === 'number' && typeof _lastWp.lon === 'number'
        && haversineKm(_firstWp.lat, _firstWp.lon, _lastWp.lat, _lastWp.lon) < 0.05);
      outAndBackOneWay = _sameEnds || wps.length === 2;
    }
    if (!outAndBackOneWay && geoTotal > 0 && distForLegs > 0 && Math.abs(geoTotal - distForLegs) > 0.01) {
      var gScale = geoTotal / distForLegs;
      for (var lti = 0; lti < legThresholds.length; lti++) legThresholds[lti] = legThresholds[lti] * gScale;
    }
    if (outAndBackOneWay) {
      // Map one-way geometry to the outward half; mirror ascent/descent for the return half.
      var halfLegs = Math.max(1, Math.floor((wps.length - 1) / 2));
      var outThresholds = legs.slice(0, halfLegs + 1);
      var outDist = (typeof outThresholds[outThresholds.length - 1] === 'number') ? outThresholds[outThresholds.length - 1] : geoTotal;
      if (geoTotal > 0 && outDist > 0 && Math.abs(geoTotal - outDist) > 0.01) {
        var oScale = geoTotal / outDist;
        for (var oti = 0; oti < outThresholds.length; oti++) outThresholds[oti] = outThresholds[oti] * oScale;
      }
      for (var gj = 1; gj < geo.length; gj++) {
        var pA = geo[gj - 1], pB = geo[gj];
        var eA = Array.isArray(pA) ? pA[2] : pA.elev;
        var eB = Array.isArray(pB) ? pB[2] : pB.elev;
        if (typeof eA !== 'number' || typeof eB !== 'number' || !isFinite(eA) || !isFinite(eB)) continue;
        var dElev = eB - eA;
        if (dElev === 0) continue;
        var midKm = (geoCum[gj - 1] + geoCum[gj]) / 2;
        var legIdx = outThresholds.length - 1;
        for (var lk = 1; lk < outThresholds.length; lk++) {
          if (midKm <= outThresholds[lk]) { legIdx = lk; break; }
        }
        if (dElev > 0) legAscent[legIdx] += dElev;
        else legDescent[legIdx] += Math.abs(dElev);
      }
      // Mirror outward legs onto return legs (ascent <-> descent).
      for (var mi = 1; mi <= halfLegs; mi++) {
        var retIdx = wps.length - mi;
        if (retIdx > 0 && retIdx < wps.length) {
          if (retIdx === mi) {
            // Single leg represents out-and-back on same path.
            var _oa = legAscent[mi], _od = legDescent[mi];
            legAscent[mi] = _oa + _od;
            legDescent[mi] = _od + _oa;
          } else {
            legAscent[retIdx] += legDescent[mi];
            legDescent[retIdx] += legAscent[mi];
          }
        }
      }
      for (var lr = 0; lr < legAscent.length; lr++) { legAscent[lr] = Math.round(legAscent[lr]); legDescent[lr] = Math.round(legDescent[lr]); }
    } else {
      for (var gj = 1; gj < geo.length; gj++) {
        var pA = geo[gj - 1], pB = geo[gj];
        var eA = Array.isArray(pA) ? pA[2] : pA.elev;
        var eB = Array.isArray(pB) ? pB[2] : pB.elev;
        if (typeof eA !== 'number' || typeof eB !== 'number' || !isFinite(eA) || !isFinite(eB)) continue;
        var dElev = eB - eA;
        if (dElev === 0) continue;
        var midKm = (geoCum[gj - 1] + geoCum[gj]) / 2;
        var legIdx = legThresholds.length - 1;
        for (var lk = 1; lk < legThresholds.length; lk++) {
          if (midKm <= legThresholds[lk]) { legIdx = lk; break; }
        }
        if (dElev > 0) legAscent[legIdx] += dElev;
        else legDescent[legIdx] += Math.abs(dElev);
      }
      for (var lr = 0; lr < legAscent.length; lr++) { legAscent[lr] = Math.round(legAscent[lr]); legDescent[lr] = Math.round(legDescent[lr]); }
    }
  }
  return {
    dist: dist,
    ascent: ascent,
    descent: descent,
    duration: duration,
    count: wps.length,
    legs: legs,
    legAscent: legAscent,
    legDescent: legDescent
  };
}

/**
 * Route-stats provenance — whether the numbers computeRouteStats() returns were
 * MEASURED along a real line or ESTIMATED for a line that does not exist yet.
 *
 * This distinction is the user's, not ours. A manual trip defined as
 * start → destination with no calculated route reports a straight-line distance
 * and a speed-derived duration, so "22,0 km · 4h 54m · +3 m" reads as measured
 * fact when it is a placeholder. Every surface that PRINTS those numbers
 * consults this so it can say so instead of implying precision it never had.
 *
 *   'calculated' — a routing engine or the designer produced the line: real
 *                  routeFeature geometry (the ORS polyline) or its literal GPX.
 *   'measured'   — an imported file carried the line and its elevation, so
 *                  distance and elevation are read off the user's own track.
 *   'estimated'  — no line at all: distance is straight-line between the
 *                  points, duration and elevation are derived from it.
 *
 * A record's own `statsSource` wins when it is one of the three (producers
 * declare it at save time). Records written before the field existed declare
 * nothing, so the line geometry decides — correct for every legacy case except
 * an imported file, and that is the conservative direction: the note
 * UNDER-claims (a straight-line warning on a real track) rather than promising
 * precision that isn't there.
 */
export const ROUTE_STATS_SOURCES = ['calculated', 'measured', 'estimated'];

/**
 * Does this route carry a REAL line — router output (routeFeature geometry) or
 * the literal GPX a designer calculation produced? Fewer than two coordinates
 * is not a line, so it does not count.
 */
export function hasRouteLineGeometry(route) {
  route = route || {};
  var coords = route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates;
  if (Array.isArray(coords) && coords.length >= 2) return true;
  return typeof route.gpx === 'string' && route.gpx.length > 0;
}

/**
 * Resolve a route's stats provenance → 'calculated' | 'measured' | 'estimated'.
 * Never throws and never fabricates: an unknown/absent shape resolves on the
 * geometry, so a partially-populated route still gets an honest answer.
 *
 * A bare 2-point straight segment is not treated as a calculated/measured route
 * line on inference alone; explicit statsSource declarations still win.
 */
export function routeStatsSource(route) {
  route = route || {};
  var declared = route.statsSource;
  for (var i = 0; i < ROUTE_STATS_SOURCES.length; i++) {
    if (declared === ROUTE_STATS_SOURCES[i]) return declared;
  }
  var coords = route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates;
  var hasPolyline = Array.isArray(coords) && coords.length > 2;
  var hasGpx = typeof route.gpx === 'string' && route.gpx.length > 0;
  return (hasPolyline || hasGpx) ? 'calculated' : 'estimated';
}

/**
 * True when the route's displayed distance / duration / elevation are
 * placeholder values rather than measurements — the surfaces' cue to label
 * them as estimates.
 */
export function routeStatsAreEstimated(route) {
  return routeStatsSource(route) === 'estimated';
}

/**
 * The route's real LINE as `{ lat, lon }` points — geometry FIRST, stops
 * second, because plotting the stop list alone turns a calculated route back
 * into straight hops between its stops.
 *
 * The geometry is the router's own output (`routeFeature.geometry.coordinates`,
 * or the `feature` a designer calculation wrote), in GeoJSON `[lon, lat]`
 * order; entries that are not finite numbers are skipped rather than
 * fabricated. Three surfaces used to carry their own copy of this rule — the
 * trip-designer Trip Map Preview card, the Trip Route card and the Trip Route
 * full panel — which is how one of them kept drawing the hops while the others
 * drew the line. They all resolve here now.
 *
 * opts (optional 3rd arg as a cap): maxPoints thins the line to at most that
 * many points, evenly spaced and always including the first and last, so a
 * 10k-point track can be handed to an SVG-shaped consumer without distortion
 * beyond the intended simplification. Falls back to `fallbackPts` whenever
 * there is no usable geometry (< 2 points).
 */
export function routeLinePoints(route, fallbackPts, maxPoints) {
  var pts = (route && route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates)
    || (route && route.feature && route.feature.geometry
      && route.feature.geometry.coordinates);
  if (Array.isArray(pts) && pts.length >= 2) {
    var line = [];
    for (var i = 0; i < pts.length; i++) {
      var c = pts[i];
      if (!Array.isArray(c) || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
      if (!isFinite(c[0]) || !isFinite(c[1])) continue;
      line.push({ lat: c[1], lon: c[0] });
    }
    if (line.length >= 2) {
      var cap = (typeof maxPoints === 'number' && maxPoints > 1) ? maxPoints : 0;
      if (!cap || line.length <= cap) return line;
      var thinned = [];
      for (var k = 0; k < cap; k++) {
        thinned.push(line[Math.round((k * (line.length - 1)) / (cap - 1))]);
      }
      return thinned;
    }
  }
  return Array.isArray(fallbackPts) ? fallbackPts : [];
}

/** Two stored stops are the same place (about a kilometre: the rounding a
 *  geocoder and a picker leave on the same coordinate). */
var ROUTE_SAME_POINT_DEG = 0.01;

/**
 * A ROUND TRIP'S CLOSING STOP — the rule the Active Trip panel and the check-in
 * chain now share.
 *
 * A round trip comes home, but its resolved waypoints end at the far point, so
 * every surface that lists the route had to invent the last stop itself. The
 * panel did (and listed three stops); the check-in chain did not (and counted
 * two), so the dialer said "0 of 2 waypoints logged — check in at Start" beside
 * a pane showing three. One rule, two readers, no drift.
 *
 * A route that already ends at the origin is left alone: this compares stored
 * points, it does not re-geocode or route.
 */
export function routeRoundTripWaypoints(draft, waypoints) {
  var list = Array.isArray(waypoints) ? waypoints.slice() : [];
  if (!draft || !draft.roundTrip || list.length < 2) return list;
  var first = list[0] || null;
  var last = list[list.length - 1] || null;
  var firstLat = Number(first && first.lat), firstLon = Number(first && first.lon);
  var lastLat = Number(last && last.lat), lastLon = Number(last && last.lon);
  if (!isFinite(firstLat) || !isFinite(firstLon)) return list;
  if (isFinite(lastLat) && isFinite(lastLon)
      && Math.abs(lastLat - firstLat) <= ROUTE_SAME_POINT_DEG
      && Math.abs(lastLon - firstLon) <= ROUTE_SAME_POINT_DEG) return list;
  list.push({
    lat: firstLat, lon: firstLon,
    name: first.name || draft.originName || draft.origin || 'Start'
  });
  return list;
}

/**
 * `routeLinePoints` in Leaflet's `[lat, lon]` pair form — the shape the map
 * surfaces hand to a polyline. Leaflet itself is NOT required: the geometry is
 * converted locally, so this answers identically before the map module loads.
 */
export function routeLineLatLngs(route, fallbackLatLngs) {
  var pts = routeLinePoints(route, null, 0);
  var out = [];
  for (var i = 0; i < pts.length; i++) {
    var p = pts[i];
    if (p && typeof p.lat === 'number' && typeof p.lon === 'number') out.push([p.lat, p.lon]);
  }
  if (out.length >= 2) return out;
  return Array.isArray(fallbackLatLngs) ? fallbackLatLngs : [];
}

/** Are two [lat, lon] pairs the same place (about a metre)? */
function _samePair(a, b) {
  return Array.isArray(a) && Array.isArray(b)
    && Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5;
}

/** The coordinate a LOOP returns to, or null when the route is not one: the
 *  first and last located waypoint share a place. */
function _loopOriginPair(route) {
  var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
  var located = [];
  for (var i = 0; i < wps.length; i++) {
    var w = wps[i];
    if (!w || typeof w.lat !== 'number' || typeof w.lon !== 'number') continue;
    if (!isFinite(w.lat) || !isFinite(w.lon)) continue;
    located.push([w.lat, w.lon]);
  }
  if (located.length < 2) return null;
  var a = located[0], z = located[located.length - 1];
  return _samePair(a, z) ? [a[0], a[1]] : null;
}

/**
 * The RETURN TAIL of a loop, as [lat, lon] pairs: the route's own segment
 * geometry when it carries one (a segment that starts where the drawn line
 * ends and finishes at the origin), else a single straight hop. A card cannot
 * route on its own, so a route without return geometry is drawn as the dashed
 * straight leg it honestly is — but a closed loop that WAS calculated keeps its
 * real shape instead of being flattened into a chord.
 */
function _loopReturnTailLatLngs(route, lastPair, originPair) {
  var segs = (route && route.routeFeature && route.routeFeature.properties
    && route.routeFeature.properties.segments) || [];
  for (var s = 0; s < segs.length; s++) {
    var seg = segs[s];
    var coords = (seg && seg.geometry && seg.geometry.coordinates)
      || (seg && seg.coordinates) || null;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    var first = coords[0], last = coords[coords.length - 1];
    if (!Array.isArray(first) || !Array.isArray(last)) continue;
    // GeoJSON order, like every routeFeature coordinate.
    if (!_samePair([first[1], first[0]], lastPair)) continue;
    if (!_samePair([last[1], last[0]], originPair)) continue;
    // The segment's first vertex IS the line's last point (that is the match
    // above), so it is skipped: a duplicate vertex would also double the
    // drawn tail's first segment.
    var out = [];
    for (var c = 1; c < coords.length; c++) {
      var p = coords[c];
      if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) out.push([p[1], p[0]]);
    }
    if (out.length >= 1) return out;
  }
  return [originPair];
}

/**
 * The drawn line of a LOOP, closed back to its origin — the ONE rule the trip
 * card and the Trip Route panel both draw through.
 *
 * A loop's geometry answers Start → Finish, so the drawn line stopped at the
 * finish and the walked/remaining split had no second half: checking in at the
 * finish painted the whole visible track as walked. Appending the return tail
 * puts the split back on the finish vertex, so the return draws as REMAINING
 * (dashed) until it is checked in — then `complete` covers the whole line.
 * A route whose geometry already ends at the origin is returned untouched.
 */
export function routeClosedLoopLatLngs(route, latlngs) {
  if (!Array.isArray(latlngs) || latlngs.length < 2) return latlngs;
  var origin = _loopOriginPair(route);
  if (!origin) return latlngs;
  var last = latlngs[latlngs.length - 1];
  if (!Array.isArray(last)) return latlngs;
  var lastPair = [last[0], last[1]];
  if (_samePair(lastPair, origin)) return latlngs;
  return latlngs.concat(_loopReturnTailLatLngs(route, lastPair, origin));
}

/** `routeClosedLoopLatLngs` for the `{ lat, lon }` point form the route
 *  readers and the panel's row list use — same closure, same tail. */
export function routeClosedLoopPoints(route, points) {
  if (!Array.isArray(points) || points.length < 2) return points;
  var pairs = [];
  for (var i = 0; i < points.length; i++) {
    var p = points[i];
    if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') return points;
    pairs.push([p.lat, p.lon]);
  }
  var closed = routeClosedLoopLatLngs(route, pairs);
  if (closed.length === pairs.length) return points;
  var out = points.slice();
  for (var k = pairs.length; k < closed.length; k++) {
    out.push({ lat: closed[k][0], lon: closed[k][1] });
  }
  return out;
}

/** Nearest geometry vertex to a coordinate, or -1. Longitude is scaled by
 *  cos(lat) so east-west degrees are comparable to north-south ones. */
function _nearestGeometryVertex(coords, lat, lon) {
  if (!Array.isArray(coords) || !coords.length) return -1;
  var scale = Math.cos((lat * Math.PI) / 180);
  var best = -1, bestD = Infinity;
  for (var i = 0; i < coords.length; i++) {
    var c = coords[i];
    if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
    var dLat = c[1] - lat;
    var dLon = (c[0] - lon) * scale;
    var d = dLat * dLat + dLon * dLon;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

/**
 * Where each of a route's stops SITS ON ITS LINE — the ONE rule for every
 * surface that marks stops, so the Trip Route panel, the designer card and the
 * Map panel cannot mark the same trip's stops in different places.
 *
 * The router answers with `properties.way_points`: one geometry index per
 * waypoint it was sent, in request order — the vertex the route actually
 * passes through, which is where a stop belongs on the drawn line (the
 * coordinate the user typed can sit a few metres off the road). Resolution
 * order:
 *
 *   1. the router's own index, when its list lines up one-for-one with the
 *      located stops. A partial match is REFUSED — attributing a stop to the
 *      wrong vertex puts its pin, and its forecast, in the wrong valley;
 *   2. the nearest geometry vertex to the stop's own coordinate (longitude
 *      scaled by cos(lat), mirroring how the profile places a stop);
 *   3. the stop's own coordinate, when the route carries no geometry at all
 *      (an imported track, a straight-line trip chain).
 *
 * A stop with no finite coordinate is DROPPED, never placed by guesswork.
 *
 * `stops` defaults to `route.waypoints`. Returns, in the order given:
 *   [{ wp, index, lat, lon, role, snapped, name, geoIndex }]
 * `index` is the stop's position in the list the caller passed (so a row can be
 * found again), `role` is the ROUTE_ROLE its marker should wear, and `snapped`
 * says whether the position came from the line rather than from the stop.
 * `geoIndex` is the GEOMETRY VERTEX the position was resolved to — the ordinal
 * a surface that places things by vertex needs, so the elevation profile puts
 * its stop mark on the same vertex the map pins (see `stopsAlongRoute` in
 * `js/elevation-profile.mjs`, the one consumer that resolves by ordinal). It is
 * `-1` whenever the position did not come from the line (no geometry, or a stop
 * that could not be projected) — never a fabricated index.
 */
export function routeStopPositions(route, stops) {
  var list = Array.isArray(stops) ? stops
    : ((route && Array.isArray(route.waypoints)) ? route.waypoints : []);
  if (!list.length) return [];
  var raw = (route && route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates)
    || (route && route.feature && route.feature.geometry
      && route.feature.geometry.coordinates) || null;
  var geo = Array.isArray(raw) ? raw : null;
  var located = [];
  for (var i = 0; i < list.length; i++) {
    var wp = list[i];
    if (!wp || typeof wp !== 'object') continue;
    var la = _num(wp.lat), lo = _num(wp.lon);
    if (la === null || lo === null) continue;
    located.push({ wp: wp, index: i, lat: la, lon: lo });
  }
  if (!located.length) return [];
  var wpIdx = (route && route.routeFeature && route.routeFeature.properties
    && route.routeFeature.properties.way_points) || null;
  // Only an EXACT length match may be trusted (see the note above).
  var routerIdx = (geo && Array.isArray(wpIdx) && wpIdx.length === located.length)
    ? wpIdx : null;
  var ends = routeEndpoints(list);
  var out = [];
  for (var s = 0; s < located.length; s++) {
    var stop = located[s];
    var lat = stop.lat, lon = stop.lon, snapped = false;
    var geoIndex = -1;
    if (geo) {
      var cIdx = routerIdx ? routerIdx[s] : -1;
      if (typeof cIdx !== 'number' || cIdx < 0 || cIdx >= geo.length) {
        cIdx = _nearestGeometryVertex(geo, lat, lon);
      }
      var c = (cIdx >= 0) ? geo[cIdx] : null;
      if (c && _num(c[0]) !== null && _num(c[1]) !== null) {
        lon = c[0]; lat = c[1]; snapped = true;
        geoIndex = cIdx;
      }
    }
    out.push({
      wp: stop.wp,
      index: stop.index,
      lat: lat,
      lon: lon,
      snapped: snapped,
      geoIndex: geoIndex,
      role: stop.index === ends.originIdx ? ROUTE_ROLE.ORIGIN
        : (stop.index === ends.destIdx ? ROUTE_ROLE.DEST : ROUTE_ROLE.WAYPOINT),
      name: (stop.wp.name && String(stop.wp.name).trim()) || '',
    });
  }
  return out;
}

/**
 * Where the COVERED track ends on the drawn route line, as a geometry-vertex
 * index — or -1 when nothing is behind the user yet.
 *
 * This is the one answer to "which part of this line is actually walked?", and
 * it exists because two surfaces drew the same live trip two ways. The rule is
 * the CHECK-INS and nothing else: a check-in is a fact the user asserted, so the
 * covered track runs to the vertex of the LAST stop they checked in — not to the
 * NEXT one (that stop is the pointer `WaypointCheckins.currentWaypoint`
 * returns, i.e. the one still ahead, and ending the covered track there painted
 * the leg being walked as already behind the user).
 *
 * A stop with no recorded check-in is never counted, and neither is a stop the
 * line cannot place (`routeStopPositions` marks those `geoIndex: -1`) — the
 * covered track stops at the last vertex the data supports rather than
 * guessing, and a partial split is still honest about what it covers.
 *
 * `complete` short-circuits to the LAST vertex: with every stop checked in,
 * nothing remains, so the whole line reads covered instead of leaving the tail
 * dashed behind the destination.
 *
 * The index it returns is an index INTO THE DRAWN LINE, so the caller must say
 * how that line was built:
 *
 *   stopChain: false (the usual case) — the line is the route's geometry, and
 *     the answer is the last done stop's `.geoIndex`. `routeStopPositions`
 *     drops stops with no coordinates and marks unplaceable ones `geoIndex:
 *     -1`, so those stops are matched by their ORIGINAL waypoint index
 *     (`.index`) and answer -1 (no split) rather than guessing a vertex.
 *   stopChain: true — the line IS the located stops themselves (a manual
 *     chain with no calculated geometry, which is what
 *     RouteUiHelpers.routeLinePoints falls back to), so the answer is the
 *     stop's position on that line. Using `geoIndex` here would always be -1
 *     and a checked-in train on a hand-built route would show no track at all.
 *
 * @param {object} opts
 * @param {Array} opts.stopPositions   RouteUiHelpers.routeStopPositions(route)
 * @param {Array<number>} opts.doneIndices  waypoint-list index of each check-in
 * @param {number} opts.lineLength     how many vertices the drawn line has
 * @param {boolean} [opts.complete]    every stop checked in
 * @param {boolean} [opts.stopChain]   the line is the stop chain (no geometry)
 * @returns {number} an index into the drawn line, or -1 for "no split".
 */
export function routeCoveredEndIndex(opts) {
  opts = opts || {};
  var stopPositions = opts.stopPositions;
  var doneIndices = opts.doneIndices;
  var n = (typeof opts.lineLength === 'number' && opts.lineLength > 0) ? opts.lineLength : 0;
  if (opts.complete) return n ? n - 1 : -1;
  if (!Array.isArray(stopPositions) || !stopPositions.length || !Array.isArray(doneIndices)) return -1;
  var lastDone = -1;
  for (var i = 0; i < doneIndices.length; i++) {
    var d = doneIndices[i];
    if (typeof d === 'number' && isFinite(d) && d > lastDone) lastDone = d;
  }
  if (lastDone < 0) return -1;
  for (var p = 0; p < stopPositions.length; p++) {
    var pos = stopPositions[p];
    if (!pos || pos.index !== lastDone) continue;
    if (opts.stopChain) return (n && p >= n) ? -1 : p;
    var geo = pos.geoIndex;
    return (typeof geo === 'number' && geo >= 0 && (!n || geo < n)) ? geo : -1;
  }
  return -1;
}

/**
 * The route's turn-by-turn steps, flattened across segments — the router
 * returns one `steps` array per segment, and every reader wants them in
 * travel order. Empty when the route was never calculated, which is the
 * honest answer the detail surfaces hide for.
 */
export function routeSteps(route) {
  var segments = (route && route.routeFeature && route.routeFeature.properties
    && route.routeFeature.properties.segments) || [];
  var steps = [];
  for (var s = 0; s < segments.length; s++) {
    var seg = segments[s];
    if (seg && seg.steps && seg.steps.length) {
      for (var st = 0; st < seg.steps.length; st++) steps.push(seg.steps[st]);
    }
  }
  return steps;
}

/** One step's distance, in the units every step list has used. */
export function routeStepDistanceLabel(distM) {
  var m = Number(distM) || 0;
  return m < 1000 ? (Math.round(m) + ' m') : ((m / 1000).toFixed(1) + ' km');
}

/**
 * The step list as HTML — the ONE step-list renderer, shared by the Saved
 * Routes detail modal and the Trip Route full panel's collapsed "Route
 * details" section, so the same route reads identically in both.
 *
 * Every instruction is escaped at this boundary: it comes from the router's
 * JSON and may carry markup, and the tags are stripped first so a provider
 * that decorates its text cannot leave raw markup on screen.
 *
 * opts:
 *   prefix   class prefix — `<prefix>-list` / `-row` / `-num` / `-instr` /
 *            `-dist` (default 'rsh-step'; each caller brings its own CSS)
 *   continueLabel  copy for a step with no instruction (default 'Continue')
 * Returns '' when the route carries no steps, so a caller can insert it
 * without re-checking.
 */
/**
 * The route's steps split into LEGS — one per router segment, labelled with the
 * two waypoints it joins when the waypoint list lines up with the segments.
 *
 * A 350-step route is one undifferentiated list otherwise (user request
 * 2026-11-19: "group the step-by-step list by leg or distance"). The router
 * already answers "which leg" — it returns one `steps` array per segment — so
 * this reads that structure instead of inventing boundaries.
 *
 * Returns ONE leg carrying every step whenever the segments do not account for
 * all of them: a grouping that hid a step would be worse than a flat list.
 */
export function routeStepLegs(route, steps) {
  var flat = Array.isArray(steps) ? steps : routeSteps(route);
  var segs = (route && route.routeFeature && route.routeFeature.properties
    && route.routeFeature.properties.segments) || [];
  var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
  // Segment i joins waypoint i to waypoint i+1 — only trusted when the counts
  // prove it, so a leg never wears another place's name.
  var named = wps.length === segs.length + 1;
  var legs = [];
  var counted = 0;
  for (var s = 0; s < segs.length; s++) {
    var seg = segs[s] || {};
    if (!seg.steps || !seg.steps.length) continue;
    legs.push({
      index: legs.length + 1,
      from: named ? String((wps[s] && wps[s].name) || '') : '',
      to: named ? String((wps[s + 1] && wps[s + 1].name) || '') : '',
      distance: Number(seg.distance) || 0,
      steps: seg.steps
    });
    counted += seg.steps.length;
  }
  if (!legs.length || counted !== flat.length) {
    var total = 0;
    for (var i = 0; i < flat.length; i++) total += Number(flat[i] && flat[i].distance) || 0;
    return [{ index: 1, from: '', to: '', distance: total, steps: flat }];
  }
  return legs;
}

export function routeStepsHtml(route, opts) {
  opts = opts || {};
  var steps = routeSteps(route);
  if (!steps.length) return '';
  var pre = opts.prefix || 'rsh-step';
  var cont = opts.continueLabel || t('panel.savedRoutes.stepContinue', 'Continue');
  var legs = routeStepLegs(route, steps);
  // A header only earns its line when there is more than one leg to tell apart.
  var multi = legs.length > 1;
  // Inside a single leg, a divider every 10 km keeps a long list scannable
  // without pretending to know where one stage of the trip ends.
  var MARK_M = 10000;
  var h = '<ol class="' + pre + '-list">';
  var num = 0;
  for (var g = 0; g < legs.length; g++) {
    var leg = legs[g];
    if (multi) {
      var kicker = t('panel.savedRoutes.stepLeg', 'Leg {n}').replace('{n}', String(leg.index));
      var meta = '';
      if (leg.from && leg.to) meta = leg.from + ' \u2192 ' + leg.to + ' \u00b7 ';
      meta += leg.steps.length + ' ' + t('panel.savedRoutes.stepsWord', 'steps');
      if (leg.distance > 0) meta += ' \u00b7 ' + routeStepDistanceLabel(leg.distance);
      h += '<li class="' + pre + '-leg">'
        + '<span class="' + pre + '-leg-kicker">' + esc(kicker) + '</span>'
        + '<span class="' + pre + '-leg-meta">' + esc(meta) + '</span>'
        + '</li>';
    }
    var doneM = 0;
    var nextMark = MARK_M;
    for (var s = 0; s < leg.steps.length; s++) {
      var step = leg.steps[s] || {};
      var instr = String(step.instruction || cont).replace(/<[^>]*>/g, '');
      num++;
      h += '<li class="' + pre + '-row">'
        + '<span class="' + pre + '-num" aria-hidden="true">' + num + '</span>'
        + '<span class="' + pre + '-instr">' + esc(instr) + '</span>'
        + '<span class="' + pre + '-dist">' + routeStepDistanceLabel(step.distance) + '</span>'
        + '</li>';
      doneM += Number(step.distance) || 0;
      // A divider after the step that crossed the milestone (never after the
      // last step of a leg — the leg header already announces the next one).
      if (s < leg.steps.length - 1 && doneM >= nextMark) {
        // Whole kilometres: the mark sits on a 10 km boundary by construction,
        // and '10.0 km' would read as a measurement rather than a milestone.
        h += '<li class="' + pre + '-mark">'
          + esc(t('panel.savedRoutes.stepMarkAt', 'At {dist}').replace('{dist}', (nextMark / 1000).toFixed(0) + ' km'))
          + '</li>';
        while (doneM >= nextMark) nextMark += MARK_M;
      }
    }
  }
  return h + '</ol>';
}

/**
 * Shared route-shape projection — the ONE lat/lon → SVG viewBox math every
 * route surface draws with: the designer/AT Trip Map Preview card, the AT
 * Full widget's Route Map card, the Saved Routes row thumbnails and the PDF
 * export. Each of those used to carry its own bounds-normalizing copy, which
 * had already drifted (different pad, dot policy and aspect handling), so the
 * same route could render a different shape per surface.
 *
 * points: [{ lat, lon }] in order — entries without finite numeric coords
 *   are skipped (never fabricated, never throws on a bad point).
 * opts:
 *   width, height  viewBox size (default 100 × 100)
 *   pad            inset from the edges (default 10)
 *   aspect         'stretch' (default) scales each axis to fill the box —
 *                  the in-app mini maps, which pair it with
 *                  preserveAspectRatio to decide the final fit; 'meet' fits
 *                  the shape uniformly and centres it (no axis distortion) —
 *                  the PDF export, where an honest shape is the point.
 * Returns {
 *   pathD,                        — the polyline `d` attribute ('' when < 2 pts)
 *   start: {x, y} | null,         — first projected point
 *   end:   {x, y} | null,         — last projected point
 *   dots:  [{x, y, i, isFirst, isLast}], — every projected point, in order
 *   empty                         — true when fewer than 2 valid points
 * }.
 * Latitude is inverted so north is up. A zero span (identical points) falls
 * back to 1e-9 so the projection never divides by zero.
 */
export function projectRouteSvg(points, opts) {
  opts = opts || {};
  var W = (typeof opts.width === 'number' && opts.width > 0) ? opts.width : 100;
  var H = (typeof opts.height === 'number' && opts.height > 0) ? opts.height : 100;
  var pad = (typeof opts.pad === 'number' && opts.pad >= 0) ? opts.pad : 10;
  var aspect = opts.aspect === 'meet' ? 'meet' : 'stretch';
  var pts = [];
  if (Array.isArray(points)) {
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (p && typeof p.lat === 'number' && isFinite(p.lat)
          && typeof p.lon === 'number' && isFinite(p.lon)) {
        pts.push(p);
      }
    }
  }
  var out = { pathD: '', start: null, end: null, dots: [], empty: true };
  if (pts.length < 2) return out;

  var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (var b = 0; b < pts.length; b++) {
    if (pts[b].lat < minLat) minLat = pts[b].lat;
    if (pts[b].lat > maxLat) maxLat = pts[b].lat;
    if (pts[b].lon < minLon) minLon = pts[b].lon;
    if (pts[b].lon > maxLon) maxLon = pts[b].lon;
  }
  var spanLat = (maxLat - minLat) || 1e-9;
  var spanLon = (maxLon - minLon) || 1e-9;
  var drawW = W - pad * 2;
  var drawH = H - pad * 2;
  var scaleX, scaleY, offX, offY;
  if (aspect === 'meet') {
    var scale = Math.min(drawW / spanLon, drawH / spanLat);
    offX = pad + (drawW - spanLon * scale) / 2;
    offY = pad + (drawH - spanLat * scale) / 2;
    scaleX = scaleY = scale;
  } else {
    scaleX = drawW / spanLon;
    scaleY = drawH / spanLat;
    offX = pad;
    offY = pad;
  }

  var d = '';
  for (var j = 0; j < pts.length; j++) {
    var x = offX + (pts[j].lon - minLon) * scaleX;
    var y = offY + (maxLat - pts[j].lat) * scaleY; // lat up = y down
    d += (j === 0 ? 'M' : ' L') + x.toFixed(2) + ' ' + y.toFixed(2);
    var dot = { x: x, y: y, i: j, isFirst: j === 0, isLast: j === pts.length - 1 };
    out.dots.push(dot);
    if (j === 0) out.start = { x: x, y: y };
    if (j === pts.length - 1) out.end = { x: x, y: y };
  }
  out.pathD = d;
  out.empty = false;
  return out;
}

// ── The active trip's route geometry ─────────────────────────────────
// ONE owner for the resolution rule every live-trip surface needs (the
// Active Trip hero band, the waypoint check-in widget, the trip dialer, the
// MAP button, the Trip Route widget and the AT Route Map inspector).
//
// A trip created from a saved route persists only `routeId` in the deployed
// draft (js/views/trip-designer/wiring.mjs writes routeId + routeName, not
// the geometry), so an inline-only read reports "no route" on a real trip.
//
// resolveActiveRoute() answers that in one place with an explicit option
// matrix instead of the four near-copies that used to disagree on order and
// fallbacks:
//   1. opts.explicit            — a waypoint list handed in by the caller
//   2. draft.route.waypoints    — inline geometry an older trip persisted
//   3. draft.waypoints          — the flat inline shape
//   4. the saved route named by draft.routeId (full geometry + stats)
//   5. opts.synthesize — the trip's own start → stops → destination
//      itinerary, with name-only stops returned in `pendingNames` so the
//      caller can forward-geocode them (never fabricated).
//
// Returns { routeId, routeName, routeFeature, transportMode, waypoints,
//           pendingNames, source }. `source` is 'explicit' | 'inline' |
//           'flat' | 'saved' | 'itinerary' | 'none'. `coordsOnly` (default
//           false) filters the waypoint list to entries with numeric lat/lon
//           — the map surfaces need coordinates, the check-in surfaces need
//           the full list (including name-only points).

/** The saved route with this id, or null. One owner for the by-id lookup. */
export function findSavedRoute(id) {
  if (id == null) return null;
  var routes = readSavedRoutes();
  for (var i = 0; i < routes.length; i++) {
    if (routes[i] && routes[i].id === id) return routes[i];
  }
  return null;
}

/** Waypoints that carry numeric coordinates (map surfaces). */
function _coordWaypoints(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var wp = list[i];
    if (wp && typeof wp.lat === 'number' && typeof wp.lon === 'number') out.push(wp);
  }
  return out;
}

/** Numeric coordinate or null (never NaN/Infinity/string). */
function _num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

/**
 * The trip's own chain: origin → stops → destination, with a stored
 * home-coordinates fallback for a trip whose origin has no coords yet.
 * Coordinate-less stops are queued as names, never dropped silently.
 *
 * ONE owner: `_synthesizeItinerary` (the resolver's last resort) and
 * `buildTripRoute` (the record the designer persists) both read the chain
 * through here, so a trip's stored route and its synthesized fallback can
 * never describe different places.
 *
 * It reads the SAME state keys `orderedTripPoints` reads (originLat/Lon +
 * originObj, `destination-<n>Lat/Lon/Name/PointType` with the `destinations`
 * label as a fallback, destinationLat/Lon + destinationObj) — that projection
 * is the placed-only view of this chain, so the map preview can never plot a
 * point the trip's route doesn't list.
 *
 * Returns { waypoints, points, pendingNames }:
 *   waypoints    — placed points, in route order
 *   points       — EVERY chain entry in route order: a placed point or a bare
 *                  { name } for one not placed yet, so a persisted route
 *                  record keeps the trip's real point order (and the resolver
 *                  can still queue that name for geocoding)
 *   pendingNames — name-only STOPS (the resolver's geocode queue; contract
 *                  unchanged — adding the endpoints here would make the AT
 *                  insert a geocoded origin looking like an intermediate stop)
 */
function _tripChain(d, opts) {
  d = d || {};
  // The stored-home fallback is a GUESS the app makes for a coordinate-less
  // origin. It is right for synthesizing a route and wrong for deciding
  // whether a saved route still describes the trip (an inferred point must
  // never be what drops the trip's route), so the caller can turn it off.
  var homeFallback = !(opts && opts.homeFallback === false);
  var waypoints = [];
  var points = [];
  var pendingNames = [];
  var originLat = _num(d.originLat), originLon = _num(d.originLon);
  var originObj = (d.originObj && typeof d.originObj.lat === 'number') ? d.originObj : null;
  if ((originLat == null || originLon == null) && originObj) {
    originLat = _num(originObj.lat); originLon = _num(originObj.lon);
  }
  if (homeFallback && (originLat == null || originLon == null)) {
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('user_location_coords') : null;
      var c = raw ? JSON.parse(raw) : null;
      if (c) {
        var clat = _num(c.lat), clon = _num(c.lon);
        if (clat != null && clon != null) { originLat = clat; originLon = clon; }
      }
    } catch (_) { /* storage unavailable — the origin simply stays unplaced */ }
  }
  if (originLat != null && originLon != null) {
    var originPt = { lat: originLat, lon: originLon, name: d.originName || d.origin || 'Start' };
    waypoints.push(originPt); points.push(originPt);
  } else if (d.originName || d.origin) {
    // The start exists but cannot be placed yet — it is still the trip's
    // first point, so the chain keeps it (named) in position.
    var unplacedOrigin = String(d.originName || d.origin).trim();
    if (unplacedOrigin) points.push({ name: unplacedOrigin });
  }
  if (Array.isArray(d.destinations)) {
    for (var di = 0; di < d.destinations.length; di++) {
      var stop = d.destinations[di];
      var key = 'destination-' + (di + 1);
      var stopObj = (stop && typeof stop === 'object') ? stop : null;
      // The picker writes the stop's label into `destinations` and its place
      // name into `<key>Name`; either is a usable name.
      var sName = String(d[key + 'Name']
        || (stopObj && stopObj.name)
        || (typeof stop === 'string' ? stop : '') || '').trim();
      var sLat = _num(d[key + 'Lat']), sLon = _num(d[key + 'Lon']);
      if (sLat == null || sLon == null) {
        sLat = _num(stopObj && stopObj.lat); sLon = _num(stopObj && stopObj.lon);
      }
      if (sLat != null && sLon != null) {
        var stopPt = { lat: sLat, lon: sLon, name: sName || ('Stop ' + (di + 1)) };
        var stopType = (stopObj && stopObj.pointType) || d[key + 'PointType'] || '';
        if (stopType) stopPt.pointType = stopType;
        if (stopObj && stopObj.customPointType) stopPt.customPointType = stopObj.customPointType;
        waypoints.push(stopPt); points.push(stopPt);
      } else if (sName) {
        pendingNames.push(sName);
        points.push({ name: sName });
      }
    }
  }
  var destLat = _num(d.destinationLat), destLon = _num(d.destinationLon);
  if (destLat != null && destLon != null) {
    var destPt = { lat: destLat, lon: destLon, name: d.destinationName || d.destination || 'Destination' };
    waypoints.push(destPt); points.push(destPt);
  } else if (d.destinationName || d.destination) {
    var unplacedDest = String(d.destinationName || d.destination).trim();
    if (unplacedDest) points.push({ name: unplacedDest });
  }
  // A ROUND TRIP COMES HOME (user report 2026-11-17). The chain ended at the
  // far point, so every route reader built from it — the deployed draft's own
  // route record, the Active Trip's synthesized route, the MAP button and the
  // Trip Route widget — drew a one-way line while the designer's band listed
  // the return. The chain is the ONE place both the writer and the synthesizer
  // read, so the loop closes here, exactly once.
  if (d.roundTrip && points.length >= 2 && waypoints.length >= 2) {
    var home = waypoints[0];
    if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
      var homeBack = { lat: home.lat, lon: home.lon,
        name: home.name || d.originName || d.origin || 'Start' };
      waypoints.push(homeBack);
      points.push(homeBack);
    }
  }
  return { waypoints: waypoints, points: points, pendingNames: pendingNames };
}

function _synthesizeItinerary(d, result) {
  var chain = _tripChain(d);
  result.waypoints = result.waypoints.concat(chain.waypoints);
  result.pendingNames = result.pendingNames.concat(chain.pendingNames);
  if (result.waypoints.length || result.pendingNames.length) result.source = 'itinerary';
}

/**
 * How far apart two ends may be and still be "the same place".
 *
 * Deliberately coarse (~5 km at these latitudes). This is NOT a distance
 * check — it answers "is this even the same spot?", so a geocode that lands a
 * few hundred metres off (an imported or server-synced trip, whose chain and
 * route were resolved separately) still reads as a match. Only a route whose
 * ends are kilometres from the trip's own points — i.e. a different trip's
 * route — is treated as residue.
 */
var CHAIN_MATCH_TOLERANCE_DEG = 0.05;

/** A placed point, or null when the value carries no usable coordinates. */
function _placedPoint(p) {
  var lat = _num(p && p.lat), lon = _num(p && p.lon);
  return (lat != null && lon != null) ? { lat: lat, lon: lon } : null;
}

/**
 * The ENDS of a saved route: its first/last placed waypoint, else the first
 * and last vertices of the geometry it carries.
 *
 * `{ first: null, last: null }` means "cannot be compared" — never "equal".
 */
function _routeEnds(route) {
  var wps = (route && Array.isArray(route.waypoints)) ? route.waypoints : [];
  var placed = [];
  for (var i = 0; i < wps.length; i++) {
    var p = _placedPoint(wps[i]);
    if (p) placed.push(p);
  }
  if (placed.length >= 2) return { first: placed[0], last: placed[placed.length - 1] };
  var coords = route && route.routeFeature && route.routeFeature.geometry
    && route.routeFeature.geometry.coordinates;
  var geo = [];
  if (Array.isArray(coords)) {
    for (var c = 0; c < coords.length; c++) {
      var v = coords[c];
      if (!Array.isArray(v)) continue;
      var g = _placedPoint({ lat: v[1], lon: v[0] });
      if (g) geo.push(g);
    }
  }
  if (geo.length >= 2 && !placed.length) return { first: geo[0], last: geo[geo.length - 1] };
  // One placed waypoint beside a geometry would have to be guessed onto an end
  // — answer "incomparable" instead.
  return { first: null, last: null };
}

/** True / false when both ends are known, null when either is not. */
function _sameEnd(a, b) {
  if (!a || !b) return null;
  return Math.abs(a.lat - b.lat) <= CHAIN_MATCH_TOLERANCE_DEG
    && Math.abs(a.lon - b.lon) <= CHAIN_MATCH_TOLERANCE_DEG;
}

/**
 * Does this saved route still DESCRIBE the trip's own placed points?
 *
 * The association (`draft.routeId`) is how a trip remembers the route the user
 * loaded — and it deliberately survives a reopen so a re-save keeps it. That
 * makes it a STANDING CLAIM about where the trip goes, and it outranks the
 * trip's own chain everywhere (rule 4). When the claim goes stale — the user
 * edits the trip, removes the end point, or starts another trip on the same
 * draft — the chain and the route describe different places, and the route
 * quietly wins: the Active Trip drew "Waypoint 1 → Waypoint 2" (a drawn route
 * in the library) over a trip whose WHERE pair read malagon → madrid, with no
 * route visible anywhere to explain it (user report), because the designer's
 * own peek reads the APPLIED handle, not this field, and its comment already
 * records the disagreement (flash.mjs: "that field is only the trip's
 * ASSOCIATION ... keying the peek on it announced a route over a designer that
 * had no route loaded").
 *
 * So the association is honoured while it still describes the trip, and is
 * otherwise residue: the trip's own chain is the trip's route. Fail-soft in
 * both directions — nothing placed, or a route with no comparable ends, keeps
 * the association (it is still the best answer available).
 *
 * The same reasoning already governs a CALCULATED route ("a derived route
 * never outlives its chain"); this is that rule's other half, and it lives in
 * the shared resolver so every surface — hero, map, Trip Route card, elevation
 * profile, exporters — answers it the same way.
 */
function _savedRouteDescribesChain(saved, draft) {
  var d = draft || {};
  var chain = _tripChain(d, { homeFallback: false }).waypoints;
  if (!chain.length) return true;
  var ends = _routeEnds(saved);
  if (!ends.first || !ends.last) return true;
  // Alignment: the chain's first entry is the trip's START only while the
  // start is PLACED. An unplaced start would shift every comparison one point
  // over (the destination would be read as the route's first end), so an
  // unaligned chain is left alone rather than judged wrongly.
  var originPlaced = !!(_placedPoint({ lat: d.originLat, lon: d.originLon })
    || _placedPoint(d.originObj));
  if (!originPlaced) return true;
  var firstOk = _sameEnd(_placedPoint(chain[0]), ends.first);
  if (firstOk === false) return false;
  if (chain.length > 1) {
    var lastOk = _sameEnd(_placedPoint(chain[chain.length - 1]), ends.last);
    if (lastOk === false) return false;
  }
  return true;
}

/**
 * Is a stored trip's library association RESIDUE?
 *
 * The read-time half of this rule is `_savedRouteDescribesChain` (consulted by
 * `resolveActiveRoute`); this is the same judgement exposed for the ONE-TIME
 * data reconcile (`js/trip-route-reconcile.mjs`), which drops an association
 * from an already-stored draft so a trip stops carrying it in its DATA and not
 * only in what it displays.
 *
 * "Stale" is a claim that needs EVIDENCE, so this is deliberately not
 * "the route is missing":
 *   · no `routeId`                       → not stale (nothing to judge)
 *   · route not in the library           → not stale. A routeId that points at
 *     nothing reads correctly already (rule 4 finds no route and the trip's own
 *     chain answers), and absence is not proof of residue — the library is
 *     device-local (`td_saved_routes`), so an empty one must never delete a
 *     valid association.
 *   · nothing placed / unplaced start / a route with no comparable ends
 *                                        → not stale (the comparison cannot be
 *     made; see `_savedRouteDescribesChain` for why an unplaced start shifts
 *     the comparison one point over)
 *   · both ends compared and at least one DISAGREES → STALE
 *
 * @returns {{stale: boolean, reason: string, routeId?: string,
 *            routeName?: string, savedRoute?: object}}
 */
export function staleRouteAssociation(draft) {
  var d = (draft && typeof draft === 'object') ? draft : null;
  if (!d || !d.routeId) return { stale: false, reason: 'no-association' };
  var saved = findSavedRoute(d.routeId);
  if (!saved) return { stale: false, reason: 'route-not-found' };
  if (_savedRouteDescribesChain(saved, d)) return { stale: false, reason: 'describes-chain' };
  return {
    stale: true,
    reason: 'ends-differ',
    routeId: saved.id,
    routeName: saved.name || '',
    savedRoute: saved
  };
}

/** The placed points of a list, coordinate-only, in order. */
function _placedList(list) {
  var out = [];
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length; i++) {
    var p = _placedPoint(list[i]);
    if (p) out.push(p);
  }
  return out;
}

/**
 * Do two placed point lists describe the same chain — same length, and every
 * point within the shared tolerance, position by position?
 *
 * `null` means "cannot be compared" — either list is too short to be a chain at
 * all, so there is nothing to disagree about — and every caller treats it as "do
 * not judge". A DIFFERENT LENGTH is the opposite: a real disagreement (`false`),
 * because a derived record is a snapshot of the chain and one stop more or less
 * is a different line. Names are deliberately ignored: renaming a stop is a
 * label change, not a different place.
 */
function _samePlacedChain(a, b) {
  if (!a || !b || a.length < 2 || b.length < 2) return null;
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (_sameEnd(a[i], b[i]) !== true) return false;
  }
  return true;
}

/**
 * Does a stored trip's INLINE route still describe the trip's own points?
 *
 * The other half of `staleRouteAssociation`, one field over, and the same
 * hazard: an inline record is DERIVED from the trip's chain — the Calculate
 * action writes `draft.route` from `orderedTripPoints(state)` — so any edit that
 * changes the chain makes it describe places the trip no longer names. The
 * designer drops it on its own edits (`tdInvalidateInlineRoute`), but a STORED
 * draft can carry one that was never re-saved after the edit, and
 * `resolveActiveRoute` rule 2 reads it before the association and before the
 * itinerary, so it silently WINS: the Active Trip charts a line the trip is not
 * on, and nothing on screen explains it (user report: "in the active trip I see
 * this widget showing some elevation profile, but it is not showing the one
 * related to the active trip" — an inline `Waypoint 1 → Waypoint 2` over a trip
 * whose WHERE pair read malagon → madrid).
 *
 * The comparison is made in the reader that WROTE the record —
 * `orderedTripPoints`, the same chain the Calculate action routed and stored as
 * the record's waypoints — so the two sides are the same projection by
 * construction and this can never drift into comparing a chain against a
 * different view of it. Length is part of the test on purpose: an inline route
 * is a snapshot, so a removed or added stop must invalidate it (a calculated
 * polyline still running through a stop the trip dropped is residue even though
 * both ends agree).
 *
 * Fail-soft in every direction where the comparison cannot be made, because a
 * dropped route cannot be regenerated without the network:
 *   · no `draft.route` / no waypoint list           → not stale (nothing to judge)
 *   · an UNPLACED start                              → not stale. The writer's
 *     chain is placed-only, so a start the draft cannot place would shift every
 *     comparison one point over — the same alignment guard
 *     `_savedRouteDescribesChain` documents, for the same reason.
 *   · a chain or record with fewer than 2 placed points → not stale (nothing to
 *     compare; that record draws no line to be wrong)
 *   · a different number of points                    → STALE (a snapshot of a
 *     chain with one stop more or less is a different line)
 *   · comparable and any point DISAGREES              → STALE
 *
 * @returns {{stale: boolean, reason: string, name?: string, points?: number}}
 */
export function staleInlineRoute(draft) {
  var d = (draft && typeof draft === 'object') ? draft : null;
  if (!d) return { stale: false, reason: 'no-draft' };
  var route = (d.route && typeof d.route === 'object' && !Array.isArray(d.route)) ? d.route : null;
  if (!route || !Array.isArray(route.waypoints) || !route.waypoints.length) {
    return { stale: false, reason: 'no-inline-route' };
  }
  // A library route is never touched here — it is the trip's chosen route with
  // its own Remove affordance, and its residue test is the association one.
  if (route.id) return { stale: false, reason: 'library-route' };
  // Alignment: the writer's chain starts at the trip's own PLACED start.
  var originPlaced = !!(_placedPoint({ lat: d.originLat, lon: d.originLon })
    || _placedPoint(d.originObj));
  if (!originPlaced) return { stale: false, reason: 'unplaced-start' };
  var stored = _placedList(route.waypoints);
  var chain = orderedTripPoints(d);
  var same = _samePlacedChain(stored, chain);
  if (same === null) return { stale: false, reason: 'not-comparable' };
  if (same) return { stale: false, reason: 'matches-chain' };
  return {
    stale: true,
    reason: 'chain-differs',
    name: route.name || '',
    points: stored.length
  };
}

/**
 * Resolve the active trip's route. See the option matrix above. Never
 * fabricates geometry: an unknown route comes back empty (`source:'none'`).
 */
export function resolveActiveRoute(draft, opts) {
  opts = opts || {};
  var coordsOnly = opts.coordsOnly === true;
  var synthesize = opts.synthesize === true;
  var d = (draft && typeof draft === 'object') ? draft : null;
  var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
  // The route's own numbers travel WITH the route: distance, climb and any
  // measured duration. A consumer that has to re-derive them from a two-stop
  // list measures the straight line instead of the loaded track, which is how
  // the Trip Route card stated 3.9 km for a 14.4 km route (user report
  // 2026-11-20). One record, one set of numbers.
  var result = {
    routeId: null, routeName: '', routeFeature: null, gpx: null,
    activity: (d && d.activity) ? String(d.activity) : '',
    distance: null, ascent: null, descent: null, duration: null, statsSource: null,
    transportMode: transportForActivity(d ? d.activity : null),
    waypoints: [], pendingNames: [], source: 'none'
  };
  if (!d) return result;

  var take = function (list, source) {
    var wps = coordsOnly ? _coordWaypoints(list) : (Array.isArray(list) ? list : []);
    if (!wps.length) return false;
    result.waypoints = wps;
    result.source = source;
    return true;
  };

  // 1) Explicit override.
  if (Array.isArray(opts.explicit) && take(opts.explicit, 'explicit')) return result;

  // 2) / 3) Inline geometry an older trip persisted on the draft, or a route
  // the designer calculated for a manual trip (draft.route: waypoints + ORS
  // routeFeature + a literal GPX). Carrying the geometry + GPX here is what
  // makes a calculated route indistinguishable from a loaded one downstream.
  //
  // A DERIVED record is read only while it still describes the trip's own
  // chain (`staleInlineRoute`, the inline half of the same rule as
  // `_savedRouteDescribesChain`): a stored draft edited past its calculated
  // route keeps the old geometry in DATA, and this branch is read before the
  // association and before the itinerary, so an unguarded read made the trip
  // chart a line it is no longer on. A refused record falls through to the
  // library association (4) and then the trip's own chain (5) — never to
  // nothing.
  if (d.route && Array.isArray(d.route.waypoints) && d.route.waypoints.length
      && !staleInlineRoute(d).stale
      && take(d.route.waypoints, 'inline')) {
    result.routeId = d.routeId || null;
    result.routeName = d.route.name || d.routeName || '';
    result.routeFeature = d.route.routeFeature || null;
    result.gpx = d.route.gpx || null;
    result.activity = d.route.activity || result.activity;
    result.distance = num(d.route.distance);
    result.ascent = num(d.route.ascent);
    result.descent = num(d.route.descent);
    result.duration = num(d.route.duration);
    result.statsSource = d.route.statsSource || null;
    // A trip-owned record keeps a point the user named but has not placed yet
    // as a coordinate-less waypoint; queue its name so the caller can
    // forward-geocode it (exactly what the synthesized-itinerary branch does)
    // instead of the stop silently disappearing.
    var named = Array.isArray(d.route.waypoints) ? d.route.waypoints : [];
    for (var ni = 0; ni < named.length; ni++) {
      var nw = named[ni];
      if (nw && nw.name && !(typeof nw.lat === 'number' && typeof nw.lon === 'number')) {
        result.pendingNames.push(String(nw.name));
      }
    }
    return result;
  }
  if (Array.isArray(d.waypoints) && d.waypoints.length && take(d.waypoints, 'flat')) {
    result.routeId = d.routeId || null;
    result.routeName = d.routeName || '';
    return result;
  }

  // 4) Associated saved route wins — it carries full waypoint coordinates —
  //    WHILE IT STILL DESCRIBES THE TRIP's own placed points
  //    (_savedRouteDescribesChain). A stale association is what put a library
  //    route on a trip that was no longer on it; see that function for the
  //    contract, the tolerance and the reported symptom.
  if (d.routeId) {
    var saved = findSavedRoute(d.routeId);
    if (saved && _savedRouteDescribesChain(saved, d)) {
      result.routeId = saved.id;
      result.routeName = saved.name || '';
      // A saved route remembers how it was routed; legacy/imported routes
      // fall back to their activity (never a bare 'walk', which would
      // mislabel a cycling route as foot-hiking).
      result.transportMode = saved.transportMode || transportForActivity(saved.activity) || result.transportMode;
      result.routeFeature = saved.routeFeature || null;
      // The library entry's own measurements (imported tracks store them), so a
      // surface never re-measures a route that already knows its length.
      result.activity = saved.activity || result.activity;
      result.distance = num(saved.distance);
      result.ascent = num(saved.ascent);
      result.descent = num(saved.descent);
      result.duration = num(saved.duration);
      result.statsSource = saved.statsSource || null;
      if (take(saved.waypoints, 'saved')) return result;
    }
  }

  // 5) No associated route → the trip's own itinerary.
  if (synthesize) _synthesizeItinerary(d, result);
  return result;
}

/**
 * The trip's OWN route record: the manual chain (start → stops → destination)
 * as a route object, so a finished trip always has a route — even when the user
 * never loaded one from the library and never ran Calculate, and even when the
 * chain is a single placed point (the start).
 *
 * Uniform handling (user requirement 2026-09): the record carries the SAME
 * fields a loaded/calculated route does (waypoints + stats + routeFeature +
 * gpx + transportMode), so `resolveActiveRoute` takes its `inline` branch for a
 * manual trip and every downstream surface — the Active Trip hero, the MAP
 * button, the Trip Route widget, the exporters — reads ONE artefact instead of
 * re-deriving an itinerary.
 *
 * Trip-LOCAL by design: no library id is minted, so re-editing a trip UPDATES
 * this one record instead of creating another route. Copying it into Saved
 * Routes stays the explicit Save action.
 *
 * `opts.calculated` — the route the designer calculated for this trip. Its
 * routed geometry + stats are kept verbatim; the chain always supplies the
 * waypoints, so an edited trip's route never describes places the form no
 * longer names.
 *
 * Returns null when the trip has nothing to describe yet (no placed and no
 * named point), so an empty draft is never given fabricated geometry.
 */
export function buildTripRoute(state, opts) {
  opts = opts || {};
  var st = (state && typeof state === 'object') ? state : null;
  if (!st) return null;
  var chain = _tripChain(st);
  if (!chain.points.length) return null;
  var calc = (opts.calculated && typeof opts.calculated === 'object') ? opts.calculated : null;
  var activity = st.activity || (calc && calc.activity) || '';
  var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
  return {
    id: null,
    // The inline discriminator every consumer already knows: derived from the
    // trip, not the library (so tdInvalidateInlineRoute may drop it when a
    // location changes and the save rebuilds it from the new chain).
    inline: true,
    name: (calc && calc.name) || st.routeName || st.tripName || 'Trip route',
    activity: activity,
    transportMode: (calc && calc.transportMode) || transportForActivity(activity),
    waypoints: chain.points,
    routeFeature: (calc && calc.routeFeature) || null,
    gpx: (calc && calc.gpx) || null,
    // No routed stats exist without a calculation — never invent them; the
    // surfaces that need numbers measure the waypoints they are given.
    distance: calc ? num(calc.distance) : null,
    duration: calc ? num(calc.duration) : null,
    ascent: calc ? num(calc.ascent) : null,
    descent: calc ? num(calc.descent) : null
  };
}

// The check-in / hero view of the same rule: the trip's waypoint list
// (including name-only points), with no synthesized itinerary — a check-in
// pointer must never point at a fabricated route. An explicit list wins and
// is returned by reference.
export function readActiveRouteWaypoints(draft, explicit) {
  if (Array.isArray(explicit)) return explicit;
  return resolveActiveRoute(draft, { synthesize: false }).waypoints;
}

/** The saved-route store: the panel's live list, else its localStorage key. */
export function readSavedRoutes() {
  try {
    if (typeof window !== 'undefined' && window.SavedRoutesPanel
        && typeof window.SavedRoutesPanel.getRoutes === 'function') {
      return window.SavedRoutesPanel.getRoutes() || [];
    }
  } catch (_) { /* panel unavailable — fall through to storage */ }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem('td_saved_routes');
      var arr = raw ? JSON.parse(raw) : null;
      if (Array.isArray(arr)) return arr;
    }
  } catch (_) { /* malformed/blocked storage — treat as no routes */ }
  return [];
}

// Check-ins/pace are route-scoped so one trip never pollutes another. Every
// writer and reader must derive the SAME key, so the rule lives here.
export function activeRouteKey(draft) {
  try { return (draft && draft.routeId) ? String(draft.routeId) : 'default'; }
  catch (_) { return 'default'; }
}

// Key order is the app's activity order — walk, hike, cycling, running
// (user request) — so Object.keys() consumers list it the same way.
//
// The VALUES are stroke `<svg>` markup from the one owner of an activity's
// drawing (`js/activity-icons.mjs`, published as `globalThis.ActivityIcons`).
// This map used to carry emoji (🚶 ⛰️ 🚴 🏃), which meant a route row, a trip
// history row and the designer grid drew the same activity three different
// ways (user request: "make the stroke svgs and tint for those activities
// canonical … put it in a single place"). The exported NAME is kept because
// its consumers index it (`ACTIVITY_EMOJI[act]`) and it is part of the
// `__routeUi` bridge; what it holds is the glyph, not a font emoji.
function _activityGlyph(id) {
  var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
  return (api && typeof api.svg === 'function') ? api.svg(id) : '';
}
export const ACTIVITY_EMOJI = {
  get walking() { return _activityGlyph('walking'); },
  get hiking() { return _activityGlyph('hiking'); },
  get cycling() { return _activityGlyph('cycling'); },
  get running() { return _activityGlyph('running'); }
};
export const ACTIVITY_LABELS = {
  walking: 'Walking', hiking: 'Hiking', cycling: 'Cycling', running: 'Running'
};
// Dict keys for the four canonical activities. ACTIVITY_LABELS above stays the
// English vocabulary (it is what an export, a route name and a PDF read), and
// activityLabel() is what a VISIBLE label reads — "Hiking" on a Spanish screen
// was English because every surface indexed ACTIVITY_LABELS directly, and the
// map has no locale of its own.
export const ACTIVITY_LABEL_KEYS = {
  walking: 'route.activity.walking', hiking: 'route.activity.hiking',
  cycling: 'route.activity.cycling', running: 'route.activity.running'
};

/**
 * The display label for a route activity, in the current UI locale.
 *
 * A CUSTOM activity carries a name the user typed, so it is returned verbatim
 * (with a capitalized fallback when they typed none) — translating it would
 * rename the user's own activity. An unknown id is likewise passed through: the
 * caller's vocabulary is better than a wrong guess. `opts.t` is injectable for
 * tests; it defaults to the app's translator.
 *
 * @param {string} id route activity id ('hiking' | 'cycling' | 'custom' | …)
 * @param {{customName?: string, t?: Function}} [opts]
 * @returns {string}
 */
export function activityLabel(id, opts) {
  var options = opts || {};
  var translate = typeof options.t === 'function' ? options.t : t;
  var act = String(id == null ? '' : id).toLowerCase();
  if (act === 'custom') {
    var typed = options.customName != null ? String(options.customName).trim() : '';
    return typed || translate('route.activity.custom', 'Custom');
  }
  var key = ACTIVITY_LABEL_KEYS[act];
  if (key) {
    var localized = translate(key, '');
    if (localized && localized !== key) return localized;
  }
  return ACTIVITY_LABELS[act] || String(id == null ? '' : id);
}
export const TRANSPORT_EMOJI = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' };
export const TRANSPORT_LABELS = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' };

// Activity → transport-mode (route-algorithm profile). One mapping so an
// imported route is stored with the activity the user actually picked instead
// of always walking (F8).
//
// Both vocabularies are covered on purpose (RT-2): saved routes/imports carry
// the route ids (hiking/walking/running/cycling) while the Trip Designer draft
// carries the designer ids (walk/hike/run/cycle). Before the alias entries, a
// designeR-side `cycle` fell through to the 'walk' default — a cycling trip
// would be routed on foot and priced at walking pace.
export const ACTIVITY_TRANSPORT = {
  hiking: 'walk', walking: 'walk', running: 'walk', cycling: 'cycle',
  hike: 'walk', walk: 'walk', run: 'walk', cycle: 'cycle'
};
// Flat base pace (km/h) per activity. The SAME numbers every estimate uses, so
// an imported route's duration reflects its activity rather than a hardcoded
// walking pace (F8). Cycling/running keep their own pace. Aliases share their
// route-vocabulary twin's pace (RT-2).
export const ACTIVITY_BASE_KPH = {
  hiking: 4.5, walking: 5, running: 9, cycling: 15,
  hike: 4.5, walk: 5, run: 9, cycle: 15
};

export function transportForActivity(act) {
  return ACTIVITY_TRANSPORT[act] || 'walk';
}

export function baseKphForActivity(act, fallback) {
  var v = ACTIVITY_BASE_KPH[act];
  return (typeof v === 'number' && isFinite(v) && v > 0) ? v : (fallback || 4.5);
}

/**
 * Waypoint point-type catalog — the ONE vocabulary for the type a waypoint
 * carries as `wp.pointType` (+ optional `wp.customPointType`). Moved here from
 * MapPanel so the map's type picker, the Trip Designer's applied-route
 * waypoint badge and any future consumer cannot drift into listing different
 * types. `labelKey` is the i18n key for the human label (the picker and any
 * accessible name resolve it through the caller's own translator).
 */
/**
 * THE place-type catalog — ONE source of truth (user request 2026-11-27).
 * Every surface that draws a place reads these fields, so a water source is
 * the same glyph in the same tint in the type picker, on a map marker, in a
 * saved-place card and in the preview's pins:
 *   key      stable storage key (never renamed)
 *   labelKey flat i18n key for its name
 *   svg      inner paths of a 24×24 STROKE icon (no emoji: a pictograph is a
 *            font's opinion, and the fallback is different on every platform)
 *   tint     the family colour, used by chips, left lines and marker fills
 *   icon     legacy emoji, kept for stored/older UI that still prints text
 * `pointTypeSvgHtml(key)` gives the markup, `pointTypeTint(key)` the colour.
 */
export const POINT_TYPES = [
  { key: 'landmark', icon: '🏛️', tint: '#f59e0b', labelKey: 'panel.map.pointTypeLandmark',
    svg: '<path d="M4 21h16"></path><path d="M6 21V9l6-5 6 5v12"></path><path d="M10 21v-6h4v6"></path>' },
  { key: 'water', icon: '💧', tint: '#38bdf8', labelKey: 'panel.map.pointTypeWater',
    svg: '<path d="M12 3.5c3.2 3.6 5 6.4 5 8.9a5 5 0 0 1-10 0c0-2.5 1.8-5.3 5-8.9z"></path>' },
  { key: 'shelter', icon: '🛖', tint: '#34d399', labelKey: 'panel.map.pointTypeShelter',
    svg: '<path d="M3 11 12 3l9 8"></path><path d="M5 10v10h14V10"></path><path d="M10 20v-6h4v6"></path>' },
  { key: 'food', icon: '🍽️', tint: '#fb923c', labelKey: 'panel.map.pointTypeFood',
    svg: '<path d="M7 3v8"></path><path d="M5 3v4a2 2 0 0 0 4 0V3"></path><path d="M7 11v10"></path><path d="M16 3c1.4 1.6 2 3.6 2 6s-.6 3-2 3"></path><path d="M16 12v9"></path>' },
  { key: 'summit', icon: '⛰️', tint: '#a78bfa', labelKey: 'panel.map.pointTypeSummit',
    svg: '<path d="m3 19 6-11 3 5 2-3 7 9H3z"></path>' },
  { key: 'trailhead', icon: '🥾', tint: '#a3e635', labelKey: 'panel.map.pointTypeTrailhead',
    svg: '<path d="M6 21V4"></path><path d="M6 4h11l-2 4 2 4H6"></path>' },
  { key: 'hazard', icon: '⚠️', tint: '#f87171', labelKey: 'panel.map.pointTypeHazard',
    svg: '<path d="M12 4 2.5 20h19L12 4z"></path><path d="M12 10v4"></path><path d="M12 17h.01"></path>' },
];

/** The type's stroke icon as markup. `size` is a number of px; the glyph takes
 *  the current text colour, so a caller tints it by setting `color` (or, for a
 *  chip, by putting it on the chip's tint). */
export function pointTypeSvgHtml(key, size) {
  var t = pointType(key);
  if (!t || !t.svg) return '';
  var px = Number(size) || 16;
  return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" fill="none" stroke="currentColor"'
    + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"'
    + ' style="display:block">' + t.svg + '</svg>';
}

/** The type's family colour, or the neutral grey that means "no type". */
export function pointTypeTint(key) {
  var t = pointType(key);
  return (t && t.tint) ? t.tint : '#94a3b8';
}

const LEGACY_POINT_TYPE_MIGRATION = {
  location: null,
  viewpoint: 'landmark',
  camp: 'shelter'
};

export function migratePointType(key) {
  if (!key) return key;
  return LEGACY_POINT_TYPE_MIGRATION[key] !== undefined ? LEGACY_POINT_TYPE_MIGRATION[key] : key;
}

/** Catalog entry for a point-type key, or null when it isn't a built-in. */
export function pointType(key) {
  if (!key) return null;
  for (var i = 0; i < POINT_TYPES.length; i++) {
    if (POINT_TYPES[i].key === key) return POINT_TYPES[i];
  }
  return null;
}

/**
 * Icon for a waypoint's type: the built-in catalog icon, ✏️ for a custom
 * type, or null when the waypoint carries no type at all.
 */
export function pointTypeIcon(wp) {
  if (!wp) return null;
  var built = pointType(wp.pointType);
  if (built) return built.icon;
  if (wp.customPointType && String(wp.customPointType).trim()) return '✏️';
  return null;

}

/**
 * Human label for a waypoint's POI type, for the places that need one OUTSIDE
 * the UI — an exported GPX `<desc>`, a KML placemark name, a PDF row. Returns
 * '' when the waypoint has no POI type (the neutral 📍 location included, which
 * is not a POI) and when the label cannot be resolved: a document that says
 * "panel.map.pointTypeWater" is worse than one that says nothing.
 */
export function pointTypeLabel(wp) {
  if (!wp) return '';
  var custom = wp.customPointType && String(wp.customPointType).trim();
  if (custom) return custom;
  var built = pointType(wp.pointType);
  if (!built || built.key === 'location') return '';
  if (typeof window === 'undefined' || typeof window.globalT !== 'function') return '';
  try { return window.globalT(built.labelKey) || ''; } catch (_) { return ''; }
}

// ── Route roles: the endpoints are EXPLICIT, never positional ────────────
//
// A route's origin and destination used to be "whatever sits at index 0 and
// index last" — the membership test forced both ends onto the routed line
// whatever they were. That made the POSITION of a POI decide the route's ends:
// a side note parked first or last silently became the start or the finish, and
// was sent to the router as such.
//
// ONE owner for the rule, shared by the Map panel (which writes `wp.type`) and
// every read-only surface that has to say which marker is the start and which
// is the finish (the Saved Routes preview, exports, the Trip Designer).
//
// Membership is a property of the waypoint, not of the list:
//   • legacy `routing:false` — the old “Add POI” mark — never routes;
//   • a POI point type (water, camp, summit, …) or a custom label is a
//     SIDE NOTE, so the type picker is the live routing toggle;
//   • everything else (the neutral 📍 location, or no type at all) is a stop.
// `wp.type` is then DERIVED from that subset — first stop origin, last stop
// destination — so a POI at either end keeps its own type instead of
// hijacking the route's start or finish.
export const ROUTE_ROLE = { ORIGIN: 'origin', DEST: 'dest', WAYPOINT: 'waypt' };

/** Does this waypoint participate in the routed line? */
export function isRoutingWaypoint(wp) {
  if (!wp) return false;
  if (wp.pointType) return false;
  if (wp.customPointType && String(wp.customPointType).trim()) return false;
  if (wp.routing === false) return false;
  if (wp.routing === true) return true;
  return true;
}

/** Array indices of the routed stops, in route order (ascending). */
export function routingStopIndices(wps) {
  var out = [];
  if (!Array.isArray(wps)) return out;
  for (var i = 0; i < wps.length; i++) {
    if (isRoutingWaypoint(wps[i])) out.push(i);
  }
  return out;
}

/**
 * The route's two ends, resolved by ROLE. `destIdx`/`destination` are null when
 * fewer than two stops are routed (a single stop is an origin, not a route).
 */
export function routeEndpoints(wps) {
  var list = Array.isArray(wps) ? wps : [];
  var idxs = routingStopIndices(list);
  if (!idxs.length) return { originIdx: -1, destIdx: -1, origin: null, destination: null };
  var first = idxs[0];
  var last = idxs[idxs.length - 1];
  var hasDest = idxs.length >= 2;
  return {
    originIdx: first,
    destIdx: hasDest ? last : -1,
    origin: list[first] || null,
    destination: hasDest ? (list[last] || null) : null,
  };
}

/**
 * Write the derived roles onto the waypoints in place. Returns true when a role
 * changed, so a caller can decide whether a re-render is needed. Idempotent:
 * call it after every structural change (add / insert / remove / reorder /
 * import / re-tag / seed) and the roles cannot drift from the route.
 */
export function assignRouteRoles(wps) {
  if (!Array.isArray(wps)) return false;
  var idxs = routingStopIndices(wps);
  var hasDest = idxs.length >= 2;
  var originIdx = idxs.length ? idxs[0] : -1;
  var destIdx = hasDest ? idxs[idxs.length - 1] : -1;
  var changed = false;
  for (var i = 0; i < wps.length; i++) {
    var wp = wps[i];
    if (!wp || typeof wp !== 'object') continue;
    var role = i === originIdx ? ROUTE_ROLE.ORIGIN
      : (i === destIdx ? ROUTE_ROLE.DEST : ROUTE_ROLE.WAYPOINT);
    if (wp.type !== role) { wp.type = role; changed = true; }
  }
  return changed;
}

// ── The trip's own point chain ──────────────────────────────────────────
//
// The trip's points in ROUTE ORDER — origin → intermediate stops →
// destination — read from the coordinate fields the location picker writes
// on the designer/trip state (originLat/Lon, destinationLat/Lon,
// destination-<n>Lat/Lon), with an object entry and a raw "lat, lon" label
// as fallbacks. Points without coordinates are skipped, never guessed.
//
// ONE owner for the chain (user report 2026-09): the designer's straight-line
// "What do we CALL this end of the trip" for a designer/trip draft, as opposed
// to WHERE it is — `orderedTripPoints` above answers that, and its `placeName`
// rule ("a raw lat, lon label is a coordinate, never a name") is the same rule
// this needs. `role` is 'origin' | 'destination'.
//
// Why it is a module export and not a private helper per widget: every surface
// that states a place used to read `draft.origin`, which is the picker's
// LABEL, so a start point chosen by coordinates printed as "38.9840,-3.9298"
// while the real name sat in the same draft under `originName` (the designer's
// own vocabulary — js/views/trip-designer/draft.mjs). The Trip Dialer card, its
// header trailhead, its waypoint pip and the full inspector's itinerary each
// had their own copy of that question, so the same trip could be named two ways
// in one card.
//
// Order: a real name (`<role>Name` → `<role>Obj.name`) → a typed, non-coordinate
// label → the coordinates, which is all some drafts carry. A coordinate LABEL is
// kept verbatim as the last resort (never blanked), so a draft with no numeric
// lat/lon never loses the text it did have.
// The ONE parse of a "lat, lon" label. A surface that has to know WHERE a
// label points — the Briefing's coordinate read, the Active Trip archive
// path's home-base check — used to carry its own regex, and four private
// copies with four different separator/range rules existed at once (one even
// matched a space separator while the others did not), which is how one
// surface said "My Location" for a home base another printed as raw numbers.
// Returns { lat, lon }, or null when the label is not a coordinate pair.
export function coordinatePair(label) {
  if (typeof label !== 'string') return null;
  var m = label.trim().match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
  if (!m) return null;
  var lat = parseFloat(m[1]);
  var lon = parseFloat(m[2]);
  if (!isFinite(lat) || !isFinite(lon)) return null;
  return { lat: lat, lon: lon };
}

export function isCoordinateLabel(label) {
  return coordinatePair(label) !== null;
}

/** How close a saved place must be to count as "nearby" (300 m). ONE value:
 *  the stop-row label, the Saved Routes detail row and the Nearby Trails card
 *  all quote this number, so a place can never be nearby in one surface and
 *  far away in another. */
/**
 * "Near the route" is 2 km (user request 2026-11-26: "it should be 2km"). It
 * was 300 m, which hid the spring beside a long leg: the map's POI tab answered
 * "no places within 300 m" with pins visible on the same screen, and a manual
 * route's facts chip read zero. Every surface that asks this question — the
 * map's Near-route filter and its empty copy, the Saved Routes row, the report,
 * the Nearby Trails card — reads THIS number, so they cannot disagree.
 */
export var POI_NEARBY_MAX_KM = 2;

/**
 * Every POI within `maxKm` of one coordinate, nearest first. `{ poi, name,
 * km }` — the caller decides how many to show; nothing is capped here, because
 * a cap is a presentation decision and a silently dropped place reads as "no
 * place". Number() tolerates a numeric string (the store's DTOs are numbers,
 * but imported libraries have held strings); anything else is skipped.
 */
export function poisWithinKm(pois, lat, lon, maxKm) {
  var la = Number(lat);
  var lo = Number(lon);
  var max = (typeof maxKm === 'number' && isFinite(maxKm)) ? maxKm : POI_NEARBY_MAX_KM;
  if (!isFinite(la) || !isFinite(lo) || !Array.isArray(pois)) return [];
  var out = [];
  for (var i = 0; i < pois.length; i++) {
    var p = pois[i];
    if (!p) continue;
    var plat = Number(p.lat);
    var plon = Number(p.lon);
    if (!isFinite(plat) || !isFinite(plon)) continue;
    var km = haversineKm(la, lo, plat, plon);
    if (km <= max) out.push({ poi: p, name: String(p.name || '').trim(), km: km });
  }
  out.sort(function (a, b) { return a.km - b.km; });
  return out;
}

/**
 * The saved places within reach of ONE stop, nearest first.
 *
 * The same radius and the same distance the stop row's own "N POIs nearby"
 * line already counts with — a row that names a place and a surface that draws
 * it cannot disagree about what "nearby" means. The library is read from its
 * one cache unless the caller hands over a snapshot, and a stop without usable
 * coordinates has no nearby places (never the whole library).
 */
export function poisNearStop(wp, pois, maxKm, env, store) {
  var lat = Number(wp && wp.lat);
  var lon = Number(wp && (typeof wp.lon === 'number' ? wp.lon : wp.lng));
  if (!isFinite(lat) || !isFinite(lon)) return [];
  var list = Array.isArray(pois)
    ? pois
    : _savedPoiCache(env || ((typeof window !== 'undefined') ? window : null), store || null);
  return poisWithinKm(list, lat, lon, maxKm);
}

/**
 * The saved POI list, read from PoiStore's own persisted cache. READ-ONLY and
 * the only place in this module that knows the key: a caller that already has
 * the store passes its snapshot instead.
 */
function _savedPoiCache(env, overrideStore) {
  try {
    var raw = null;
    var TS = (env && env.TripDialedStorage) ? env.TripDialedStorage : null;
    if (TS && typeof TS.get === 'function') {
      try { raw = TS.get('td_poi_places', null); } catch (_) { raw = null; }
    }
    var store = overrideStore || (env && env.localStorage) || null;
    if (!raw && store) {
      try {
        raw = store.getItem('tripdialed.storage.v1.td_poi_places')
          || store.getItem('td_poi_places');
      } catch (_) { raw = null; }
    }
    var rec = raw;
    if (typeof raw === 'string') { try { rec = JSON.parse(raw); } catch (_) { rec = null; } }
    return (rec && Array.isArray(rec.pois)) ? rec.pois : (Array.isArray(rec) ? rec : []);
  } catch (_) { return []; }
}

/**
 * The saved places near a ROUTE: each place within `maxKm` of ANY of the
 * route's waypoints, counted ONCE (a detour that crosses the same spring twice
 * is one spring). This is the single answer the Saved Routes detail row and the
 * Nearby Trails card both show.
 */
/**
 * Distance in km from a coordinate to the route LINE (the segments between
 * consecutive waypoints), not just to its stops: a spring beside the middle of a
 * long leg is on the route, and a stop-only rule called it far away. The nearest
 * point on a segment is found in a local equirectangular projection (at a 300 m
 * radius the error is centimetres) and the distance itself is the same
 * `haversineKm` used everywhere else — one distance implementation.
 */
function _kmToRouteLine(points, lat, lon) {
  var best = Infinity;
  var prev = null;
  if (!Array.isArray(points)) return best;
  for (var i = 0; i < points.length; i++) {
    var cur = points[i];
    if (!cur) { prev = null; continue; }
    var clat = Array.isArray(cur) ? Number(cur[0]) : Number(cur.lat);
    var clon = Array.isArray(cur)
      ? Number(cur[1])
      : Number(typeof cur.lon === 'number' ? cur.lon : cur.lng);
    if (!isFinite(clat) || !isFinite(clon)) { prev = null; continue; }
    var d = haversineKm(lat, lon, clat, clon);
    if (d < best) best = d;
    if (prev) {
      var kx = Math.cos(lat * Math.PI / 180);
      var ax = (prev[1] - lon) * kx;   // offset from the point, in degrees
      var ay = prev[0] - lat;
      var bx = (clon - lon) * kx;
      var by = clat - lat;
      var dx = bx - ax;
      var dy = by - ay;
      var len2 = dx * dx + dy * dy;
      if (len2 > 0) {
        var t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
        var nx = ax + t * dx;
        var ny = ay + t * dy;
        var dd = haversineKm(lat, lon, lat + ny, lon + nx / kx);
        if (dd < best) best = dd;
      }
    }
    prev = [clat, clon];
  }
  return best;
}

export function routePoisNearby(waypoints, pois, maxKm) {
  // No list given → read the library from its one cache, so a surface that has
  // no store handle (the Nearby Trails card) asks the same question as one that
  // does (the Saved Routes panel passes its store snapshot).
  var list = Array.isArray(pois)
    ? pois
    : _savedPoiCache((typeof window !== 'undefined') ? window : null, null);
  var wps = Array.isArray(waypoints) ? waypoints : [];
  var radius = (typeof maxKm === 'number' && isFinite(maxKm)) ? maxKm : POI_NEARBY_MAX_KM;
  var seen = {};
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var poi = list[i];
    if (!poi) continue;
    var plat = Number(poi.lat);
    var plon = Number(poi.lon);
    if (!isFinite(plat) || !isFinite(plon)) continue;
    // Measured to the route LINE: a place beside a long leg counts, not only
    // one beside a named stop. The same measurement is reported as `routeKm`,
    // so a surface can SAY how far the place is from the route instead of only
    // whether it is inside the radius (user request 2026-11-26).
    var toLineKm = _kmToRouteLine(wps, plat, plon);
    if (toLineKm > radius) continue;
    var key = (poi.id != null)
      ? 'id:' + String(poi.id)
      : 'at:' + plat.toFixed(5) + ',' + plon.toFixed(5);
    if (seen[key]) continue;
    seen[key] = true;
    // `km` stays null on purpose: in the widget's source rows it means distance
    // ALONG the route, which a saved place does not have. `routeKm` is the
    // distance TO the route line and is the only number this rule states.
    out.push({
      poi: poi,
      name: String(poi.name || '').trim(),
      km: null,
      routeKm: toLineKm
    });
  }
  return out;
}

/**
 * The saved POIs a preview map may draw: only the ones with usable
 * coordinates, de-duplicated against the route's own stops and against each
 * other. A place that is already a numbered stop must not get a second pin on
 * the same coordinate (two markers, one point), and a POI whose lat is a
 * string would throw inside Leaflet — so both are filtered HERE, where they
 * can be tested, instead of inside a draw loop.
 *
 * Pure: the caller owns the store (the POIs) and Leaflet (the pins).
 */
export function previewPois(pois, waypoints) {
  function coord(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim()) {
      var n = parseFloat(v);
      return isFinite(n) ? n : null;
    }
    return null;
  }
  function keyOf(lat, lon) { return lat.toFixed(5) + ',' + lon.toFixed(5); }
  var taken = {};
  function reserve(list) {
    for (var i = 0; i < (list || []).length; i++) {
      var p = list[i];
      if (!p) continue;
      var lat = coord(p.lat), lon = coord(p.lon);
      if (lat === null || lon === null) continue;
      taken[keyOf(lat, lon)] = true;
    }
  }
  reserve(waypoints);
  var out = [];
  for (var j = 0; j < (pois || []).length; j++) {
    var poi = pois[j];
    if (!poi) continue;
    var plat = coord(poi.lat), plon = coord(poi.lon);
    if (plat === null || plon === null) continue;
    var key = keyOf(plat, plon);
    if (taken[key]) continue;
    taken[key] = true;
    out.push(poi);
  }
  return out;
}

export function tripPlaceLabel(state, role) {
  var st = (state && typeof state === 'object') ? state : null;
  if (!st) return '';
  var key = (role === 'destination') ? 'destination' : 'origin';
  var obj = st[key + 'Obj'];
  var name = String(st[key + 'Name'] || (obj && obj.name) || '').trim();
  if (name) return name;
  var label = String(st[key] || '').trim();
  if (label && !isCoordinateLabel(label)) return label;
  var lat = st[key + 'Lat'];
  var lon = st[key + 'Lon'];
  if (lat == null || lon == null) {
    if (obj && obj.lat != null && obj.lon != null) { lat = obj.lat; lon = obj.lon; }
  }
  var la = Number(lat);
  var lo = Number(lon);
  if (lat == null || lon == null || !isFinite(la) || !isFinite(lo)) return label;
  return la.toFixed(4) + ',' + lo.toFixed(4);
}

// The trip's two ends as one "A → B" label, keeping the single-sided and empty
// readings a caller had before (which named whichever end existed).
export function tripEndsLabel(state) {
  var from = tripPlaceLabel(state, 'origin');
  var to = tripPlaceLabel(state, 'destination');
  if (from && to) return from + ' → ' + to;
  return from || to || '';
}

// distance strip and the Trip Map Preview card both read it, so the preview
// can never plot a route the strip didn't measure — they used to collect
// their points separately, which is how a named intermediate waypoint ended
// up counted in one surface and ignored in the other.
//
// Each point carries the trip's own LABEL and POI type when it has them
// (name / pointType / customPointType), so a route calculated from this chain
// keeps the same named, typed waypoints the user described instead of a bare
// list of coordinates. A raw "lat, lon" label is a coordinate, never a name.
//
// `state` is the designer/trip form state (the shape persisted to
// td_shell_designer_draft). Returns [] when there is nothing to plot.
export function orderedTripPoints(state) {
  var st = (state && typeof state === 'object') ? state : null;
  if (!st) return [];
  var out = [];

  // Coordinates are numbers in the app, but a draft can carry a numeric
  // string (older picker writes, imported state) — accept it rather than
  // silently dropping the point. '' is not 0.
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      var n = Number(v);
      return isFinite(n) ? n : null;
    }
    return null;
  }
  // A display label that is really a coordinate is not a place name — the same
  // rule tripPlaceLabel applies, from the one owner.
  function placeName(v) {
    if (typeof v !== 'string') return '';
    var s = v.trim();
    if (!s) return '';
    return isCoordinateLabel(s) ? '' : s;
  }
  function point(lat, lon) {
    var la = num(lat), lo = num(lon);
    return (la === null || lo === null) ? null : { lat: la, lon: lo };
  }
  // A "lat, lon" label the picker stored before/without numeric coords.
  // Delegates to the ONE owner above. This used to carry its own copy of the
  // same regex, and differed from the owner in exactly one way: it did not
  // trim, so a label the user typed as " 40.42 , -3.70 " parsed here and not
  // through `coordinatePair` — the same class of split this file exists to
  // end. `coordinatePair` trims and range-checks; `point()` here does neither,
  // and neither did the old copy.
  function fromLabel(label) {
    return coordinatePair(label);
  }
  // Decorate a located point with its label + POI type. `entry` is the object
  // form the picker/trip may carry (originObj / destinations[i]) and `flat` the
  // sibling state key ('originPointType', 'destination-1PointType', …).
  function describe(p, label, entry, flat) {
    if (!p) return null;
    var n = placeName(label);
    if (n) p.name = n;
    var type = ((entry && entry.pointType) || flat || '');
    if (type) p.pointType = type;
    if (entry && entry.customPointType) p.customPointType = entry.customPointType;
    return p;
  }
  function add(p) { if (p) out.push(p); }

  add(describe(point(st.originLat, st.originLon)
    || (st.originObj ? point(st.originObj.lat, st.originObj.lon) : null)
    || fromLabel(st.origin),
    st.originName || (st.originObj && st.originObj.name) || st.origin,
    st.originObj, st.originPointType));

  // Intermediate stops, in the order the trip lists them.
  var stops = Array.isArray(st.destinations) ? st.destinations : [];
  for (var i = 0; i < stops.length; i++) {
    var key = 'destination-' + (i + 1);
    var entry = stops[i];
    var isObj = !!(entry && typeof entry === 'object');
    add(describe(point(st[key + 'Lat'], st[key + 'Lon'])
      || (isObj ? point(entry.lat, entry.lon) : null)
      || fromLabel(typeof entry === 'string' ? entry : '')
      || fromLabel(st[key]),
      st[key + 'Name'] || (isObj ? entry.name : entry) || st[key],
      isObj ? entry : null, st[key + 'PointType']));
  }

  add(describe(point(st.destinationLat, st.destinationLon)
    || (st.destinationObj ? point(st.destinationObj.lat, st.destinationObj.lon) : null)
    || fromLabel(st.destination),
    st.destinationName || (st.destinationObj && st.destinationObj.name) || st.destination,
    st.destinationObj, st.destinationPointType));

  return out;
}

/**
 * Where the walk IS, on the drawn route — the ONE position model.
 *
 * The confirmed answer is the cumulative distance at the last stop the user
 * checked in (a fact they asserted). Between check-ins the walk is placed by the
 * CLOCK: elapsed time against the current leg's own estimate, capped at 99% of
 * that leg so nothing claims an arrival the user did not record. That is what
 * the Active Trip progress bar and the Trip Route panel both read, so "km done"
 * and "km left" are the same number on both surfaces.
 *
 * opts: { legs, routeDist, routeDuration, waypoints, checkins, lastDoneIdx,
 *         wpId(wp,i), startMs, nowMs }
 * → { km, isEstimate, lastDoneIdx }
 */
export function routeProgressEstimate(opts) {
  opts = opts || {};
  var legs = Array.isArray(opts.legs) ? opts.legs : [];
  var routeDist = (typeof opts.routeDist === 'number' && isFinite(opts.routeDist) && opts.routeDist > 0) ? opts.routeDist : 0;
  var totalSec = (typeof opts.routeDuration === 'number' && isFinite(opts.routeDuration) && opts.routeDuration > 0) ? opts.routeDuration : 0;
  if (!totalSec && routeDist > 0) totalSec = (routeDist / 4.5) * 3600;
  var nowMs = (typeof opts.nowMs === 'number' && isFinite(opts.nowMs)) ? opts.nowMs : Date.now();
  var lastIdx = (typeof opts.lastDoneIdx === 'number' && isFinite(opts.lastDoneIdx)) ? Math.floor(opts.lastDoneIdx) : -1;
  var wps = Array.isArray(opts.waypoints) ? opts.waypoints : [];
  var checkins = Array.isArray(opts.checkins) ? opts.checkins : [];
  var startMs = (typeof opts.startMs === 'number' && isFinite(opts.startMs)) ? opts.startMs : 0;
  var wpId = (typeof opts.wpId === 'function') ? opts.wpId : function (wp, i) {
    return (wp && wp.id != null) ? String(wp.id) : 'wp-' + i;
  };
  var confirmed = (lastIdx >= 0 && typeof legs[lastIdx] === 'number') ? legs[lastIdx] : 0;
  if (!(routeDist > 0) || !legs.length || !totalSec) {
    return { km: confirmed, isEstimate: false, lastDoneIdx: lastIdx };
  }

  /** The record time of one stop's check-in, else 0 (no hedge, no guess). */
  function stampFor(idx) {
    if (idx < 0) return 0;
    var id;
    try { id = String(wpId(wps[idx], idx)); } catch (_) { id = 'wp-' + idx; }
    for (var i = checkins.length - 1; i >= 0; i--) {
      var rec = checkins[i];
      if (!rec || rec.wpId == null) continue;
      if (String(rec.wpId) === id || String(rec.wpId) === 'wp-' + idx) {
        return Number(rec.timestamp) || 0;
      }
    }
    return 0;
  }

  // Inside a leg: anchor on the check-in that opened it.
  if (lastIdx >= 0 && lastIdx < legs.length - 1 && typeof legs[lastIdx + 1] === 'number') {
    var anchorKm = legs[lastIdx];
    var targetKm = legs[lastIdx + 1];
    var anchorMs = stampFor(lastIdx);
    // Only the first leg may fall back to the deploy/start stamp: a later leg
    // with no record time would otherwise be guessed against the whole clock.
    if (!anchorMs && lastIdx === 0) anchorMs = startMs;
    if (anchorKm != null && targetKm > anchorKm && anchorMs && nowMs > anchorMs) {
      var legSec = Math.max(60, totalSec * ((targetKm - anchorKm) / routeDist));
      var fracT = Math.max(0, Math.min(0.99, (nowMs - anchorMs) / (legSec * 1000)));
      return { km: anchorKm + (targetKm - anchorKm) * fracT, isEstimate: true, lastDoneIdx: lastIdx };
    }
  }

  // Nothing checked in yet but the trip is running: measure the walk by the
  // clock over the whole route (capped short of the end).
  if (lastIdx < 0 && startMs && nowMs > startMs) {
    var liveFrac = Math.max(0, Math.min(0.99, (nowMs - startMs) / (totalSec * 1000)));
    return { km: routeDist * liveFrac, isEstimate: true, lastDoneIdx: lastIdx };
  }

  return { km: confirmed, isEstimate: false, lastDoneIdx: lastIdx };
}

// ── Stop rows: ONE renderer for every surface that lists a route's stops ──
// The Trip Route panel and the Active Trip Route tab each built their own list
// from the same stores, so one walk could read differently in each. The rows
// are data → markup, and that mapping lives here: a caller supplies the route,
// its stats, the check-in state and its own formatters; it gets the markup plus
// the index of the last stop the walk reached (undo and progress need it).
//
// No import and no second global: this rides the sanctioned
// `window.RouteUiHelpers` seam classic consumers already read (AGENTS §8).

var ROUTE_STOP_META_ICO = {
  dist: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 9v6"></path><path d="M19 9v6"></path><path d="M8 12h8"></path></svg>',
  elev: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 19l6-10 4 6 2-3 6 7H3z"></path><path d="M7 13l2 1"></path></svg>',
  time: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M12 7.5V12l3 2"></path></svg>'
};

/** The glyph a meta part earns, from its own unit — never from its position,
 *  so a row that omits distance still puts the mountain on the metres. */
export function routeStopMetaIcoFor(txt) {
  var t = String(txt == null ? '' : txt);
  if (/\bkm\b/.test(t)) return ROUTE_STOP_META_ICO.dist;
  if (/^[+-]?\d+ m$/.test(t.trim())) return ROUTE_STOP_META_ICO.elev;
  if (/^~/.test(t.trim())) return ROUTE_STOP_META_ICO.time;
  return '';
}

/** One meta line: each part keeps its glyph, parts are separated by a dot. */
export function routeStopMetaLine(parts, escFn) {
  var escPart = (typeof escFn === 'function') ? escFn : esc;
  var list = Array.isArray(parts) ? parts : [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var txt = String(list[i] == null ? '' : list[i]);
    if (!txt) continue;
    var ico = routeStopMetaIcoFor(txt);
    out.push('<span class="trf-meta-part">'
      + (ico ? '<span class="trf-meta-ico" aria-hidden="true">' + ico + '</span>' : '')
      + escPart(txt) + '</span>');
  }
  return out.join('<span class="trf-meta-sep" aria-hidden="true"> \u00b7 </span>');
}

/**
 * A route's stops as rows: name / ground / time, the check-in state, the one
 * undo the chain allows, and the next leg on the stop still ahead.
 *
 * opts: {
 *   route, stats, now, draft, routeKey,
 *   t, esc, fmtDist, fmtElev, fmtDuration,
 *   wpId(wp, i), hasCoords(wp)
 * }
 * → { html, lastDoneIdx }
 *
 * `now` is whatever `WaypointCheckins.currentWaypoint` produced for this route
 * ({ passed, currentId, done, total }); the renderer never re-reads the store,
 * so the rows and the caller's progress line cannot disagree.
 */
export function routeStopRows(opts) {
  opts = opts || {};
  var route = opts.route || {};
  var stats = opts.stats || {};
  var now = opts.now || null;
  var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
  var legs = Array.isArray(stats.legs) ? stats.legs : [];
  var t = (typeof opts.t === 'function') ? opts.t : function (key, fallback) { return fallback; };
  var escFn = (typeof opts.esc === 'function') ? opts.esc : esc;
  var fmtDist = (typeof opts.fmtDist === 'function') ? opts.fmtDist : fmtRouteDist;
  var fmtElev = (typeof opts.fmtElev === 'function') ? opts.fmtElev
    : function (m) { return (typeof m === 'number' && isFinite(m) && m > 0) ? fmtRouteElev(m) : '--'; };
  var fmtDur = (typeof opts.fmtDuration === 'function') ? opts.fmtDuration
    : function (sec) { return fmtDuration(sec); };
  var draft = opts.draft || null;
  // The caller's environment, not this module's: the same code runs in the page
  // (one window) and in a test sandbox (a stub window per surface), and the
  // stores the rows read live on the CALLER's window.
  var env = opts.env || ((typeof window !== 'undefined') ? window : null);
  var store = opts.localStorage || (env && env.localStorage) || null;
  var wc = (env && env.WaypointCheckins) || null;
  var wpIdFn = (typeof opts.wpId === 'function') ? opts.wpId : function (wp, i) {
    if (wc && typeof wc.waypointId === 'function') {
      try { return wc.waypointId(wp, i); } catch (_) { /* fall through */ }
    }
    return (wp && wp.id != null && String(wp.id)) ? String(wp.id) : 'wp-' + i;
  };
  var hasCoords = (typeof opts.hasCoords === 'function') ? opts.hasCoords : function (wp) {
    if (!wp) return false;
    var lat = Number(wp.lat);
    var lon = Number(typeof wp.lon === 'number' ? wp.lon : wp.lng);
    return isFinite(lat) && isFinite(lon);
  };
  var rKey = (opts.routeKey != null) ? String(opts.routeKey)
    : ((route && route.routeId) ? String(route.routeId) : activeRouteKey(draft));

  function elevOf(wp) {
    if (!wp) return null;
    var e = (typeof wp.elev === 'number') ? wp.elev
      : (typeof wp.elevation === 'number' ? wp.elevation : Number(wp.elev != null ? wp.elev : wp.elevation));
    return isFinite(e) ? e : null;
  }

  // A stop can have the user's own places next to it: the global POI library is
  // read from its one cache (`td_poi_places`, owned by PoiStore) and a POI
  // within POI_NEARBY_MAX_KM of the stop is named on that stop's row. Read-only.
  function nearbyPois(wp) {
    try {
      var lat = Number(wp && wp.lat);
      var lon = Number(wp && (typeof wp.lon === 'number' ? wp.lon : wp.lng));
      if (!isFinite(lat) || !isFinite(lon)) return [];
      var pois = _savedPoiCache(env, store);
      // The shared proximity rule — the same one the Saved Routes detail row
      // counts with, so "nearby" never means two distances.
      return poisWithinKm(pois, lat, lon, POI_NEARBY_MAX_KM).slice(0, 4)
        .map(function (hit) { return { name: hit.name, km: hit.km }; });
    } catch (_) { return []; }
  }

  var itSched = null;
  try {
    var TIS = (env && env.TripItinerarySchedule) ? env.TripItinerarySchedule : null;
    if (TIS && typeof TIS.readTripItinerarySchedule === 'function') itSched = TIS.readTripItinerarySchedule(draft);
    else if (draft && draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object' && !Array.isArray(draft.itinerarySchedule)) itSched = draft.itinerarySchedule;
  } catch (_) { itSched = null; }
  function schedStop(wpId, idx, name) {
    if (!itSched || !Array.isArray(itSched.stops)) return null;
    var sid = (wpId == null) ? '' : String(wpId);
    var nm = (name == null) ? '' : String(name).trim().toLowerCase();
    for (var ssi = 0; ssi < itSched.stops.length; ssi++) { var ss = itSched.stops[ssi]; if (!ss) continue; if (sid && String(ss.waypointId || '') === sid) return ss; }
    for (var ssj = 0; ssj < itSched.stops.length; ssj++) { var ss2 = itSched.stops[ssj]; if (!ss2) continue; if (typeof ss2.index === 'number' && ss2.index === idx) return ss2; }
    if (nm) { for (var ssk = 0; ssk < itSched.stops.length; ssk++) { var ss3 = itSched.stops[ssk]; if (!ss3) continue; if (String(ss3.name || '').trim().toLowerCase() === nm) return ss3; } }
    return null;
  }
  function schedCamp(wpId, name) {
    if (!itSched || !Array.isArray(itSched.overnightCamps)) return null;
    var cid = (wpId == null) ? '' : String(wpId);
    var cnm = (name == null) ? '' : String(name).trim().toLowerCase();
    for (var cci = 0; cci < itSched.overnightCamps.length; cci++) { var cc = itSched.overnightCamps[cci]; if (!cc) continue; if (cid && String(cc.waypointId || '') === cid) return cc; }
    if (cnm) { for (var ccj = 0; ccj < itSched.overnightCamps.length; ccj++) { var cc2 = itSched.overnightCamps[ccj]; if (!cc2) continue; if (String(cc2.name || '').trim().toLowerCase() === cnm) return cc2; } }
    return null;
  }
  function fmtSched(v) {
    var sv = (v == null) ? '' : String(v).trim(); if (!sv) return '';
    try { if (itSched && typeof itSched.formatScheduleDateTime === 'function') return itSched.formatScheduleDateTime(sv) || ''; } catch (_) {}
    var d = new Date(sv);
    if (!isNaN(d.getTime())) { try { return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) {} }
    var m = /^(\d{1,2}):(\d{2})/.exec(sv);
    return m ? ((m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2]) : '';
  }

  var startMs = 0;
  var startIso = (route && route.startDate) || (draft && draft.startDate) || '';
  try { if (startIso) { var sd = new Date(startIso); if (!isNaN(sd.getTime())) startMs = sd.getTime(); } } catch (_) { startMs = 0; }
  var totalKm = (typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) ? stats.dist : 0;
  var totalSec = (typeof stats.duration === 'number' && isFinite(stats.duration) && stats.duration > 0) ? stats.duration : 0;
  if (!totalSec && totalKm > 0) totalSec = (totalKm / 4.5) * 3600;

  var resupplyIds = {};
  try {
    if (wc && typeof wc.resupplyStopIds === 'function' && store) {
      var rids = wc.resupplyStopIds(store, rKey) || [];
      for (var ri = 0; ri < rids.length; ri++) resupplyIds[String(rids[ri])] = true;
    }
  } catch (_) {}

  var rows = '';
  // A CHECK-IN IS A CHAIN: the rows are the places the walk reached IN ORDER,
  // so only the first un-checked stop can be recorded.
  var allPrevDone = true;
  var lockHint = t('widget.tripRoute.checkInLocked', 'Check in the earlier stops first');
  // The LAST stop the walk reached is the only one that can be taken back.
  var lastDoneIdx = -1;
  for (var ldi = 0; ldi < wps.length; ldi++) {
    if (now && now.passed && now.passed[wpIdFn(wps[ldi], ldi)]) lastDoneIdx = ldi;
  }

  // WHICH row hosts the caller's extra block (its nearby places): the current
  // stop when there is one, otherwise the first stop still without a check-in —
  // "where the walker still has to check in" (user request 2026-11-27).
  var hostIdx = -1;
  for (var hi = 0; hi < wps.length; hi++) {
    if (now && now.currentId != null && now.currentId === wpIdFn(wps[hi], hi)) { hostIdx = hi; break; }
  }
  if (hostIdx === -1) {
    for (var hj = 0; hj < wps.length; hj++) {
      if (!(now && now.passed && (now.passed[wpIdFn(wps[hj], hj)] || now.passed['wp-' + hj]))) { hostIdx = hj; break; }
    }
  }

  for (var i = 0; i < wps.length; i++) {
    var pid = wpIdFn(wps[i], i);
    var doneMark = !!(now && now.passed && now.passed[pid]);
    var isCurrent = !!(now && now.currentId != null && now.currentId === pid);
    var inTransitToCurrent = false;
    if (isCurrent && i > 0) {
      var prevPid = wpIdFn(wps[i - 1], i - 1);
      inTransitToCurrent = !!(now && now.passed && (now.passed[prevPid] || now.passed['wp-' + (i - 1)]));
    }
    var cls = 'trf-wp' + (isCurrent ? ' trf-wp--current' : '') + (doneMark && !isCurrent ? ' trf-wp--done' : '');
    var stateTxt = isCurrent
      ? (inTransitToCurrent ? t('widget.tripRoute.headingTo', 'Heading to') : t('widget.tripRoute.here', 'You are here'))
      : (doneMark ? '\u2713 ' + t('widget.tripRoute.checkedIn', 'Checked in') : '');
    // TWO lines per stop (user request 2026-12-02: "do a better use of the
    // space … it could have less height"): the NAME, then ONE meta line that
    // carries both the GROUND the stop sits on (distance · elevation) and the
    // TIME it is reached (leg time · schedule). They are one sentence about one
    // place, and splitting them cost a full row of height per stop.
    var geoParts = [];
    var metaParts = [];
    var extraParts = [];
    // Stop 0 is where the walk begins: its distance from the start is 0 by
    // construction, and "0,0 km" beside "You are here" is a row spending a
    // line on nothing.
    if (typeof legs[i] === 'number' && !(i === 0 && !(legs[i] > 0))) geoParts.push(fmtDist(legs[i]));
    var elevSelf = elevOf(wps[i]);
    if (elevSelf == null && i > 0 && i === wps.length - 1) {
      var retWp = wps[i], startWp0 = wps[0];
      var sameAsStart = !!(retWp && startWp0
        && typeof retWp.lat === 'number' && typeof retWp.lon === 'number'
        && typeof startWp0.lat === 'number' && typeof startWp0.lon === 'number'
        && Math.abs(retWp.lat - startWp0.lat) < 0.0005 && Math.abs(retWp.lon - startWp0.lon) < 0.0005);
      var retName = String((wps[i] && wps[i].name) || '').trim().toLowerCase();
      var startName0 = String((wps[0] && wps[0].name) || '').trim().toLowerCase();
      if (sameAsStart || (retName && startName0 && retName === startName0)) elevSelf = elevOf(wps[0]);
    }
    if (elevSelf != null) geoParts.push(Math.round(elevSelf).toLocaleString() + ' m');
    if (i > 0) {
      var legAsc = (stats && Array.isArray(stats.legAscent) && typeof stats.legAscent[i] === 'number') ? stats.legAscent[i] : null;
      var legDesc = (stats && Array.isArray(stats.legDescent) && typeof stats.legDescent[i] === 'number') ? stats.legDescent[i] : null;
      if ((legAsc != null && legAsc > 0) || (legDesc != null && legDesc > 0)) {
        if (legAsc > 0) geoParts.push('\u2191 ' + Math.round(legAsc).toLocaleString() + ' m');
        if (legDesc > 0) geoParts.push('\u2193 ' + Math.round(legDesc).toLocaleString() + ' m');
      } else {
        var legPrevElev = elevOf(wps[i - 1]);
        var legElev = elevOf(wps[i]);
        if (legPrevElev != null && legElev != null) {
          var legDelta = Math.round(legElev - legPrevElev);
          if (legDelta !== 0) geoParts.push((legDelta > 0 ? '\u2191 ' : '\u2193 ') + Math.abs(legDelta).toLocaleString() + ' m');
        }
      }
      var legTotalKm = totalKm > 0 ? totalKm
        : ((legs.length && typeof legs[legs.length - 1] === 'number') ? legs[legs.length - 1] : 0);
      var legTotalSec = totalSec > 0 ? totalSec
        : (legTotalKm > 0 ? (legTotalKm / 4.5) * 3600 : 0);
      if (typeof legs[i] === 'number' && typeof legs[i - 1] === 'number'
          && legTotalKm > 0 && legTotalSec > 0) {
        var legKm = Math.max(0, legs[i] - legs[i - 1]);
        var legSec = Math.round((legKm / legTotalKm) * legTotalSec);
        if (legSec > 0) metaParts.push('~' + fmtDur(legSec));
      }
    }
    // Timed stop context: explicit itinerary schedule first, else best-effort
    // derived start/ETA from start time + route distance/duration.
    var schedWp = null;
    try { schedWp = schedStop(pid, i, wps[i] && wps[i].name); } catch (_) { schedWp = null; }
    var sDep = schedWp ? fmtSched(schedWp.plannedDepartureAt) : '';
    var sArr = schedWp ? fmtSched(schedWp.plannedArrivalAt) : '';
    if (i === 0) {
      if (sDep) metaParts.push(t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + sDep);
      else if (startMs > 0) {
        try { metaParts.push(t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + new Date(startMs).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })); } catch (_) {}
      }
    } else if (i === wps.length - 1) {
      if (sArr || sDep) metaParts.push(t('widget.activeTrip.route.plannedReturnShort', 'Return') + ': ' + (sArr || sDep));
      else if (startMs > 0 && typeof legs[i] === 'number' && totalKm > 0 && totalSec > 0) {
        try {
          var fracLast = Math.max(0, Math.min(1, legs[i] / totalKm));
          metaParts.push(t('widget.activeTrip.route.plannedReturnShort', 'Return') + ' ~ ' + new Date(startMs + fracLast * totalSec * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
        } catch (_) {}
      }
    } else {
      if (sDep) metaParts.push((t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ': ' + sDep);
      if (sArr) metaParts.push((t('widget.activeTrip.route.arrival', 'Arrival') || 'Arrival') + ': ' + sArr);
      if (!sDep && !sArr && startMs > 0 && typeof legs[i] === 'number' && totalKm > 0 && totalSec > 0) {
        try {
          var frac = Math.max(0, Math.min(1, legs[i] / totalKm));
          metaParts.push('ETA ~ ' + new Date(startMs + frac * totalSec * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
        } catch (_) {}
      }
    }
    if (resupplyIds[String(pid)] || resupplyIds['wp-' + i]) extraParts.push('\ud83d\uded2 ' + t('widget.activeTrip.route.resupply', 'Resupply'));
    var isCamp = (wps[i] && (wps[i].type === 'camp' || wps[i].kind === 'camp' || wps[i].isCamp === true || wps[i].camp === true));
    var sCamp = null;
    try { sCamp = schedCamp(pid, wps[i] && wps[i].name); } catch (_) { sCamp = null; }
    if (isCamp || sCamp) {
      var campLbl = '\u26fa ' + t('widget.activeTrip.route.camp', 'Camp');
      if (sCamp && (sCamp.plannedArriveBy || sCamp.plannedDepartAt)) {
        var ct = [];
        if (sCamp.plannedArriveBy) ct.push((t('widget.activeTrip.route.pitchBy', 'Pitch by') || 'Pitch by') + ' ' + fmtSched(sCamp.plannedArriveBy));
        if (sCamp.plannedDepartAt) ct.push((t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ' ' + fmtSched(sCamp.plannedDepartAt));
        if (ct.length) campLbl += ' \u00b7 ' + ct.join(' \u00b7 ');
      }
      extraParts.push(campLbl);
    }
    // What the walk is ABOUT to cost: the stop still ahead states the leg it is
    // about to close, so the next leg does not require subtracting the row below.
    if (!doneMark && i < wps.length - 1) {
      var nextParts = [];
      if (typeof legs[i + 1] === 'number' && typeof legs[i] === 'number' && legs[i + 1] > legs[i]) {
        nextParts.push(fmtDist(legs[i + 1] - legs[i]));
      }
      var nextAsc = (stats && Array.isArray(stats.legAscent)
        && typeof stats.legAscent[i + 1] === 'number') ? stats.legAscent[i + 1] : null;
      if (nextAsc != null && nextAsc > 0) nextParts.push('\u2191 ' + Math.round(nextAsc).toLocaleString() + ' m');
      if (nextParts.length) {
        extraParts.push(t('widget.tripRoute.nextLeg', 'Next leg') + ': ' + nextParts.join(' \u00b7 '));
      }
    }
    // Nearby places are stated ONCE, by the list that can be tapped (the row's
    // own places block). They used to also appear here as "1 POI nearby: X", so
    // the same fact was printed twice in one row and the untappable copy read
    // as a second, different thing (user request 2026-11-27: remove it).
    // `nearbyPois` stays the one scan the places block uses.
    var geoLine = routeStopMetaLine(geoParts, escFn);
    var timeLine = routeStopMetaLine(metaParts.concat(extraParts), escFn);
    if (!geoLine && !timeLine) geoLine = hasCoords(wps[i]) ? '' : escFn(t('widget.tripRouteFull.noCoords', 'No coordinates'));
    // ONE row for both halves. They wrap as a pair when the panel is narrow —
    // each half keeps its own `trf-meta-sep` inside, so a wrap never leaves a
    // separator dangling at either end.
    var metaLine = (geoLine || timeLine)
      ? '<div class="trf-wp-meta">'
        + (geoLine ? '<span class="trf-wp-meta-seg trf-wp-meta--geo">' + geoLine + '</span>' : '')
        + (timeLine ? '<span class="trf-wp-meta-seg trf-wp-meta--time">' + timeLine + '</span>' : '')
        + '</div>'
      : '';
    var wpName = (wps[i] && wps[i].name) || t('widget.tripRoute.stop', 'Stop');
    // A LOOP CLOSES WHERE IT OPENED: the closing stop IS the origin again, so
    // the row states its ROLE instead of repeating the start's name.
    var wpIsReturnToOrigin = false;
    if (i > 0 && i === wps.length - 1) {
      var originName = String((wps[0] && wps[0].name) || '').trim().toLowerCase();
      wpIsReturnToOrigin = !!(originName
        && String(wpName).trim().toLowerCase() === originName);
    }
    var wpLabel = wpIsReturnToOrigin
      ? t('widget.tripRoute.returnToStart', 'Return to start')
      : wpName;
    // ONE label for the same press on every row: the row already names its stop
    // in the accessible name, so the visible word does not have to.
    var rowCheckInText = t('widget.tripRoute.checkIn', 'Check in');
    var checkInAria = rowCheckInText + ' \u00b7 ' + wpLabel;
    // The unlocked/locked wording is composed as plain text and escaped once at
    // the attribute, so no branch of this concatenation reaches it raw.
    var checkInAriaFull = checkInAria + (allPrevDone ? '' : ' \u2014 ' + lockHint);
    // The caller's own extra row for this stop (its nearby POI, with the doors
    // that place needs). Returned as MARKUP on purpose — it is built by the
    // surface that owns those controls and escapes its own values — and absent
    // when there is nothing to say.
    var poiHtml = '';
    if (typeof opts.poiRow === 'function') {
      try {
        poiHtml = String(opts.poiRow(wps[i], i, { done: !!doneMark, locked: !allPrevDone }) || '');
      } catch (_) { poiHtml = ''; }
    }
    // The surface's ONE block for the stop the walk is standing at — the nearby
    // places list rides the row that still asks for a check-in, not the panel's
    // footer (user request 2026-11-27). Same markup contract as `poiRow`: the
    // caller builds and escapes it; absent when it has nothing to add.
    var currentExtraHtml = '';
    if (i === hostIdx && typeof opts.currentRowExtra === 'function') {
      try {
        currentExtraHtml = String(opts.currentRowExtra(wps[i], i, { done: !!doneMark, locked: !allPrevDone }) || '');
      } catch (_) { currentExtraHtml = ''; }
    }
    var footHtml = '';
    if (stateTxt || (!doneMark) || (doneMark && lastDoneIdx === i)) {
      // THE FOOT, REBUILT 2026-12-03: a STATUS chip (a dot and the word —
      // what this stop IS to the walk) and ONE action at the end. It used to be
      // a bare 10px word squeezed beside a 32px pill whose 44px hit area was
      // faked with an inset pseudo-element, so the row looked like two competing
      // labels. The chip carries the tone, the action is a real 44px target,
      // and a locked stop says it is locked instead of merely looking dead.
      var footTone = doneMark ? 'done' : (i === hostIdx ? 'now' : 'ahead');
      var footStateHtml = stateTxt
        ? escFn(stateTxt)
        : '<span class="trf-wp-state-wait">'
          + escFn(t('widget.tripRoute.stateAhead', 'Ahead')) + '</span>';
      footHtml = '<div class="trf-wp-foot" data-trf-wp-tone="' + footTone + '">'
        + (footTone !== 'now' || inTransitToCurrent
          ? '<span class="trf-wp-state">'
            + (footTone === 'done' ? '' : '<span class="trf-wp-dot" aria-hidden="true"></span>')
            + footStateHtml
          + '</span>'
          : '')
        + (doneMark && lastDoneIdx === i
          ? '<button type="button" class="trf-wp-undo" data-trf-wp-undo="' + i + '"'
            + ' aria-label="' + escFn(t('widget.tripRoute.undoCheckInAria', 'Undo the last check-in \u00b7 {name}')
              .replace('{name}', wpLabel)) + '"'
            + ' title="' + escFn(t('widget.tripRoute.undoCheckInHint', 'Undo the last check-in \u2014 earlier stops stay recorded')) + '">'
            + '<span class="trf-wp-undo-ico" aria-hidden="true">\u21ba</span>'
            + escFn(t('widget.tripRoute.undoCheckIn', 'Undo')) + '</button>'
          : (doneMark ? ''
            : '<button type="button" class="trf-wp-checkin'
              + (allPrevDone ? '' : ' trf-wp-checkin--locked') + '" data-trf-wp-idx="' + i
              + '"' + (allPrevDone ? '' : ' disabled aria-disabled="true" title="' + escFn(lockHint) + '"')
              + ' aria-label="' + escFn(checkInAriaFull) + '">'
              + (allPrevDone ? '' : '<span class="trf-wp-lock" aria-hidden="true">\uD83D\uDD12</span>')
              + escFn(rowCheckInText)
              + (allPrevDone ? '<span class="trf-wp-checkin-ico" aria-hidden="true">\u2713</span>' : '')
              + '</button>'))
        + '</div>';
    }
    rows += '<div class="' + cls + '" role="listitem">'
      + '<span class="trf-wp-idx" aria-hidden="true">' + (i + 1) + '</span>'
      + '<div class="trf-wp-body">'
        + '<div class="trf-wp-name">' + escFn(wpLabel) + '</div>'
        + metaLine
        + poiHtml
        + footHtml
        + currentExtraHtml
      + '</div>'
    + '</div>';
    if (!doneMark) allPrevDone = false;
  }

  return { html: rows, lastDoneIdx: lastDoneIdx };
}

// Transitional bridge for classic inlined consumers (AGENTS §8). Delete
// when every consumer imports (findings P4).
if (typeof window !== 'undefined') {
  window.RouteUiHelpers = {
    esc: esc,
    t: t,
    toast: toast,
    fmtDuration: fmtDuration,
    fmtDate: fmtDate,
    relativeTime: relativeTime,
    haversineKm: haversineKm,
    fmtRouteDist: fmtRouteDist,
    fmtRouteGap: fmtRouteGap,
    fmtRouteElev: fmtRouteElev,
    ascentFromCoords: ascentFromCoords,
    descentFromCoords: descentFromCoords,
    routeElevationProfile: routeElevationProfile,
    computeRouteStats: computeRouteStats,
    estimateRouteDurationSec: estimateRouteDurationSec,
    routeDurationDisplay: routeDurationDisplay,
    ROUTE_STATS_SOURCES: ROUTE_STATS_SOURCES,
    hasRouteLineGeometry: hasRouteLineGeometry,
    routeStatsSource: routeStatsSource,
    routeStatsAreEstimated: routeStatsAreEstimated,
    routeLinePoints: routeLinePoints,
    routeLineLatLngs: routeLineLatLngs,
    routeClosedLoopLatLngs: routeClosedLoopLatLngs,
    routeClosedLoopPoints: routeClosedLoopPoints,
    routeRoundTripWaypoints: routeRoundTripWaypoints,
    routeStopPositions: routeStopPositions,
    routeCoveredEndIndex: routeCoveredEndIndex,
    routeSteps: routeSteps,
    routeStepDistanceLabel: routeStepDistanceLabel,
    routeStepsHtml: routeStepsHtml,
    routeProgressEstimate: routeProgressEstimate,
    routeStopRows: routeStopRows,
    routeStopMetaLine: routeStopMetaLine,
    routeStopMetaIcoFor: routeStopMetaIcoFor,
    routeStepLegs: routeStepLegs,
    projectRouteSvg: projectRouteSvg,
    resolveActiveRoute: resolveActiveRoute,
    findSavedRoute: findSavedRoute,
    staleRouteAssociation: staleRouteAssociation,
    staleInlineRoute: staleInlineRoute,
    readActiveRouteWaypoints: readActiveRouteWaypoints,
    readSavedRoutes: readSavedRoutes,
    buildTripRoute: buildTripRoute,
    orderedTripPoints: orderedTripPoints,
    tripPlaceLabel: tripPlaceLabel,
    tripEndsLabel: tripEndsLabel,
    isCoordinateLabel: isCoordinateLabel,
    coordinatePair: coordinatePair,
    POI_NEARBY_MAX_KM: POI_NEARBY_MAX_KM,
    poisWithinKm: poisWithinKm,
    poisNearStop: poisNearStop,
    routePoisNearby: routePoisNearby,
    previewPois: previewPois,
    activeRouteKey: activeRouteKey,
    ACTIVITY_EMOJI: ACTIVITY_EMOJI,
    ACTIVITY_LABELS: ACTIVITY_LABELS,
    ACTIVITY_LABEL_KEYS: ACTIVITY_LABEL_KEYS,
    activityLabel: activityLabel,
    TRANSPORT_EMOJI: TRANSPORT_EMOJI,
    TRANSPORT_LABELS: TRANSPORT_LABELS,
    ACTIVITY_TRANSPORT: ACTIVITY_TRANSPORT,
    ACTIVITY_BASE_KPH: ACTIVITY_BASE_KPH,
    transportForActivity: transportForActivity,
    baseKphForActivity: baseKphForActivity,
    POINT_TYPES: POINT_TYPES,
    pointType: pointType,
    pointTypeSvgHtml: pointTypeSvgHtml,
    pointTypeTint: pointTypeTint,
    pointTypeIcon: pointTypeIcon,
    pointTypeLabel: pointTypeLabel,
    migratePointType: migratePointType,
    ROUTE_ROLE: ROUTE_ROLE,
    isRoutingWaypoint: isRoutingWaypoint,
    routingStopIndices: routingStopIndices,
    routeEndpoints: routeEndpoints,
    assignRouteRoles: assignRouteRoles,
  };
}
