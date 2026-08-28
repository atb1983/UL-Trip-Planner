/**
 * js/sight-lines.mjs — Bearing / sight-line math for the map compass (PR-TF.3).
 * ============================================================================
 *
 * Pure geometry helpers to answer "from where I am, at the heading I'm facing,
 * how far left/right must I turn to sight that waypoint or peak?" Consumers
 * (the map panel compass / waypoint list) use this to render quick sight lines
 * from the current heading to user-defined waypoints without a view-model
 * dependency. Everything here is a pure function over plain numbers, so it is
 * unit-testable in Node and free of the DOM.
 *
 * API:
 *   SightLines.bearingBetween(from, to)         → 0–360° great-circle initial bearing
 *   SightLines.relativeBearing(heading, from, to) → signed −180°..180° (positive = turn right)
 *   SightLines.compassCardinal(deg)             → 'N' | 'NE' | 'E' | ... | 'NW'
 *   SightLines.sightLine(origin, heading, target)
 *       → { bearing, turn, distanceKm, cardinal, isDeadAhead }
 *
 * Distance uses the haversine formula (km). Coordinates are { lat, lon } with
 * optional human-readable `name`.
 *
 * `SightLines` is attached to `window` so classic-script callers (MapView,
 * MapPanel) can invoke it — same UMD bridge convention as js/units.mjs.
 *
 * Keep this file free of `import`/`export` statements — the GAS include
 * pipeline inlines it.
 */

(function () {
  'use strict';

  var RAD = Math.PI / 180;
  var EARTH_RADIUS_KM = 6371;

  function _dtor(deg) { return deg * RAD; }

  /** Initial great-circle bearing (0–360°, clockwise from north) between two coords. */
  function bearingBetween(from, to) {
    var lat1 = _dtor(from.lat);
    var lat2 = _dtor(to.lat);
    var dLon = _dtor(to.lon - from.lon);
    var y = Math.sin(dLon) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    var brng = Math.atan2(y, x) * 180 / Math.PI;
    return (brng + 360) % 360;
  }

  /** Haversine distance in kilometres between two coords. */
  function distanceKm(from, to) {
    var dLat = _dtor(to.lat - from.lat);
    var dLon = _dtor(to.lon - from.lon);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(_dtor(from.lat)) * Math.cos(_dtor(to.lat)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /**
   * Signed turn to go from `heading` (0–360°, compass) to the waypoint's true
   * bearing. Positive → turn right, negative → turn left; range −180..180.
   */
  function relativeBearing(heading, from, to) {
    var target = bearingBetween(from, to);
    var delta = ((target - heading) + 540) % 360 - 180;
    return Math.round(delta * 10) / 10;
  }

  function compassCardinal(deg) {
    var d = ((deg % 360) + 360) % 360;
    var idx = Math.round(d / 45) % 8;
    var names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return names[idx];
  }

  /**
   * Full sight-line descriptor for one target.
   * @returns {{ name, bearing, turn, distanceKm, cardinal, isDeadAhead }}
   *          turn/isDeadAhead are null when heading is not provided.
   */
  function sightLine(origin, heading, target) {
    var bearing = bearingBetween(origin, target);
    var dist = distanceKm(origin, target);
    var hasHeading = (typeof heading === 'number') && isFinite(heading);
    var result = {
      name: (target && target.name) || '',
      bearing: Math.round(bearing * 10) / 10,
      distanceKm: Math.round(dist * 100) / 100,
      cardinal: compassCardinal(bearing)
    };
    if (hasHeading) {
      result.turn = relativeBearing(heading, origin, target);
      result.isDeadAhead = (result.turn !== null) && Math.abs(result.turn) <= 10;
    } else {
      result.turn = null;
      result.isDeadAhead = null;
    }
    return result;
  }

  /**
   * Sight lines across a waypoint chain (PR-TF.3 on-map slice): bearings +
   * distances from each waypoint to every later waypoint. Returns an array
   * of { from, to, bearing, distanceKm, cardinal, name } — the geometry the
   * map layer needs to draw bearing-assist polylines with labels. Empty when
   * fewer than 2 valid waypoints. from/to are { lat, lon, name? }.
   */
  function sightLinesFor(waypoints) {
    var out = [];
    if (!Array.isArray(waypoints) || waypoints.length < 2) return out;
    for (var i = 0; i < waypoints.length; i++) {
      var from = waypoints[i];
      if (!from || typeof from.lat !== 'number' || typeof from.lon !== 'number') continue;
      for (var j = i + 1; j < waypoints.length; j++) {
        var to = waypoints[j];
        if (!to || typeof to.lat !== 'number' || typeof to.lon !== 'number') continue;
        var b = bearingBetween(from, to);
        out.push({
          from: { lat: from.lat, lon: from.lon, name: from.name || ('Waypoint ' + (i + 1)) },
          to: { lat: to.lat, lon: to.lon, name: to.name || ('Waypoint ' + (j + 1)) },
          bearing: Math.round(b * 10) / 10,
          distanceKm: Math.round(distanceKm(from, to) * 100) / 100,
          cardinal: compassCardinal(b),
          name: from.name || ('Waypoint ' + (i + 1)),
        });
      }
    }
    return out;
  }

  var SightLines = {
    bearingBetween: bearingBetween,
    relativeBearing: relativeBearing,
    compassCardinal: compassCardinal,
    distanceKm: distanceKm,
    sightLine: sightLine,
    sightLinesFor: sightLinesFor
  };

  if (typeof window !== 'undefined') {
    window.SightLines = SightLines;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SightLines;
  }
})();