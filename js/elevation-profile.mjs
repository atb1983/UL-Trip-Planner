/**
 * js/elevation-profile.mjs — Shared elevation extraction + sampling helpers.
 * ============================================================================
 *
 * Canonical home for the elevation-profile logic that was previously copied
 * into four places:
 *   - src/views/TripDesignerView.mjs      (tdExtractElevationPoints, 10-bar sparkline)
 *   - src/panels/SavedRoutesPanel.mjs     (_extractElevationPoints, 10-bar sparkline)
 *   - src/views/widgets/ElevationProfileWidget.mjs
 *   - src/views/widgets/ElevationProfileFullWidget.mjs
 *
 * Consumers read the helpers through the `window.ElevationProfile`
 * namespace. Keep this file free of `import`/`export` statements — the
 * GAS include-pipeline inlines it (and its consumers) into the shell's
 * module block, so static imports are not available (same contract as
 * js/cached-rpc.mjs).
 *
 * API:
 *   ElevationProfile.extractPoints(route)
 *       → [{ dist: <coord index>, elev: <z value> }, ...] from a saved
 *         route's GeoJSON geometry. Returns [] when the route carries no
 *         per-point elevation — callers must NEVER fabricate a profile.
 *   ElevationProfile.computeAscentDescent(pts)
 *       → { ascent, descent } summed from consecutive elevation deltas.
 *   ElevationProfile.sampleBars(pts, barCount)
 *       → array of normalized bar heights (0..1) sampled evenly across
 *         the points (the 10-bar sparkline used by the designer + saved
 *         routes). Each entry is { idx, norm } — consumers map `norm` to
 *         their own CSS height and apply their own wrapper classes.
 */

(function () {
  'use strict';

  /** Pull real per-point elevations from a saved route's GeoJSON geometry
   *  (z-value on each coordinate). Returns [] when the route has none. */
  function extractPoints(route) {
    if (!route) return [];
    var pts = [];
    try {
      var coords = route.routeFeature && route.routeFeature.geometry && route.routeFeature.geometry.coordinates;
      if (coords) {
        for (var i = 0; i < coords.length; i++) {
          var c = coords[i];
          if (c && typeof c[2] === 'number') pts.push({ dist: i, elev: c[2] });
        }
      }
    } catch (_) { /* malformed geometry — return what we have */ }
    return pts;
  }

  /** Sum ascent/descent (m) from consecutive point deltas. */
  function computeAscentDescent(pts) {
    if (!pts || pts.length < 2) return { ascent: 0, descent: 0 };
    var a = 0, d = 0;
    for (var k = 1; k < pts.length; k++) {
      var delta = pts[k].elev - pts[k - 1].elev;
      if (!isFinite(delta)) continue;
      if (delta > 0) a += delta;
      else d -= delta;
    }
    return { ascent: a, descent: d };
  }

  /** Sample `barCount` evenly-spaced normalized bar heights (0..1) from the
   *  elevation points. Returns [] when there are fewer than 2 points. */
  function sampleBars(pts, barCount) {
    if (!pts || pts.length < 2) return [];
    barCount = barCount > 0 ? barCount : 10;
    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].elev < minE) minE = pts[i].elev;
      if (pts[i].elev > maxE) maxE = pts[i].elev;
    }
    var range = (maxE - minE) || 1;
    var bars = [];
    for (var b = 0; b < barCount; b++) {
      var idx = Math.min(pts.length - 1, Math.round(((b + 0.5) / barCount) * (pts.length - 1)));
      bars.push({ idx: idx, norm: (pts[idx].elev - minE) / range });
    }
    return bars;
  }

  var ElevationProfile = {
    extractPoints: extractPoints,
    computeAscentDescent: computeAscentDescent,
    sampleBars: sampleBars
  };

  if (typeof window !== 'undefined') {
    window.ElevationProfile = ElevationProfile;
  }

  // CommonJS export for Node test harnesses. `.mjs` is ESM in plain Node,
  // so tests that require() this file load it via a vm sandbox instead
  // (see elevation-profile.tests.js) — this branch covers bundlers/tools
  // that treat .mjs as CommonJS-compatible.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ElevationProfile;
  }
})();
