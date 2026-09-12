/**
 * js/pace-engine.mjs — Gradient-adjusted trail pace (Naismith/Tobler-style).
 * ============================================================================
 *
 * Canonical home for slope-aware walking pace math. Replaces the flat
 * transport-mode ETA used by MapPanel's waypoint list with a pace that
 * slows on ascents, eases slightly on sustained descents, and tapers back
 * on very steep downhill (where braking dominates).
 *
 * Model (matches the PR-TF.9 mockup convention, scaled to a base pace):
 *   - grade 0%           → base pace (default 5 km/h walking)
 *   - ascent  +5%        → −10% speed   (≈ −0.5 km/h at a 5 km/h base)
 *   - ascent  +25%       → −50% speed
 *   - descent −3..−12%   → +6% per 5%  (capped ≈ +14% at −12%)
 *   - descent beyond −12%→ tapers back to base pace (steep downhill is
 *     not faster than walking it safely)
 *   - hard floor of 0.5 km/h so extreme grades never divide by zero.
 *
 * Consumers:
 *   - src/panels/MapPanel.mjs     — walking waypoint ETAs (PR-TF.9)
 *   - WaypointCheckInWidget        — live pace delta vs planned ETA (future)
 *
 * API:
 *   PaceEngine.paceForGrade(gradePct, baseKph) → km/h
 *   PaceEngine.timeAtDistance(pts, totalKm, distKm, baseKph)
 *       → { hours, avgKph } walking time to reach `distKm` along a profile
 *   PaceEngine.etaForProfile(pts, totalKm, baseKph) → { hours, avgKph }
 *
 * Keep this file free of `import`/`export` statements — the GAS
 * include-pipeline inlines it into the shell's module block (same
 * contract as js/elevation-profile.mjs).
 */

(function () {
  'use strict';

  var DEFAULT_BASE_KPH = 5;   // comfortable flat walking pace (km/h)
  var MIN_KPH = 0.5;          // hard floor — never divide by zero

  /**
   * paceForGrade(gradePct, baseKph) → adjusted km/h.
   * gradePct is percent rise over run (positive = ascent, negative = descent).
   */
  function paceForGrade(gradePct, baseKph) {
    var base = (typeof baseKph === 'number' && isFinite(baseKph) && baseKph > 0)
      ? baseKph : DEFAULT_BASE_KPH;
    var g = Number(gradePct) || 0;
    var factor;
    if (g >= 0) {
      // Ascent: −10% speed per 5% grade → −50% at +25%.
      factor = 1 - (g / 5) * 0.10;
    } else {
      // Descent: +6% per 5% grade, capped at −12%; taper back past −12%
      // (braking/scrambling). Linear taper: at −12% → +14%, at −20% → 0.
      var d = Math.abs(g);
      if (d <= 12) {
        factor = 1 + (d / 5) * 0.06;
      } else {
        var peak = 1 + (12 / 5) * 0.06; // ≈ 1.144
        var taper = Math.max(0, 1 - (d - 12) / 8);
        factor = peak * taper + 1 * (1 - taper);
      }
    }
    return Math.max(MIN_KPH, base * factor);
  }

  /**
   * Walking time along an elevation profile. Points are { elev } (or
   * { dist, elev } — only elev is used); totalKm is the full route length
   * and is spread uniformly across point gaps (extractPoints carries coord
   * indexes, not per-point distance). Falls back to flat pace when the
   * profile or distance is unavailable. Returns { hours, avgKph }.
   */
  function timeAtDistance(pts, totalKm, distKm, baseKph) {
    var km = Number(totalKm);
    if (!pts || pts.length < 2 || !isFinite(km) || km <= 0) {
      var flatKph = (typeof baseKph === 'number' && baseKph > 0) ? baseKph : DEFAULT_BASE_KPH;
      var flatKm = Math.max(0, Number(distKm) || 0);
      return { hours: flatKm / flatKph, avgKph: flatKph };
    }
    var segKm = km / (pts.length - 1);
    if (!isFinite(segKm) || segKm <= 0) {
      var flatKph2 = (typeof baseKph === 'number' && baseKph > 0) ? baseKph : DEFAULT_BASE_KPH;
      var flatKm2 = Math.max(0, Number(distKm) || 0);
      return { hours: flatKm2 / flatKph2, avgKph: flatKph2 };
    }
    var target = Math.max(0, Math.min(km, Number(distKm) || 0));
    var hours = 0;
    for (var k = 1; k < pts.length; k++) {
      var segStart = (k - 1) * segKm;
      if (segStart >= target) break;
      var segEnd = k * segKm;
      var covered = Math.min(segEnd, target) - segStart;
      if (covered <= 0) continue;
      var grade = ((pts[k].elev - pts[k - 1].elev) / (segKm * 1000)) * 100;
      hours += covered / paceForGrade(grade, baseKph);
    }
    return {
      hours: hours,
      avgKph: target > 0 ? target / hours : ((typeof baseKph === 'number' && baseKph > 0) ? baseKph : DEFAULT_BASE_KPH)
    };
  }

  // Local haversine (km) — pace-engine stays self-contained.
  function _haversineKm(a, b) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(a.lat, a.lon, b.lat, b.lon);
      }
    } catch (_) {}
    // Last-resort inline fallback.
    var dLat = (b.lat - a.lat) * Math.PI / 180;
    var dLon = (b.lon - a.lon) * Math.PI / 180;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }

  /** Full-profile walking time + average pace. */
  function etaForProfile(pts, totalKm, baseKph) {
    var km = Number(totalKm);
    if (!pts || pts.length < 2 || !isFinite(km) || km <= 0) {
      var flatKph = (typeof baseKph === 'number' && baseKph > 0) ? baseKph : DEFAULT_BASE_KPH;
      return { hours: km > 0 ? km / flatKph : 0, avgKph: flatKph };
    }
    return timeAtDistance(pts, km, km, baseKph);
  }

  /**
   * Check-in pace (PR-TF.9): real on-trail pace from the first/last waypoint
   * check-in (haversine distance ÷ elapsed), compared against the planned
   * pace for the same distance (elevation-aware via timeAtDistance).
   *
   * checkins: [{ timestamp, lat?, lon? }, ...] oldest-first. opts:
   *   { elevPts, totalKm, baseKph } — the route profile; absent → flat plan.
   * Returns { ok, realKph, plannedKph, minutesAhead, label } or
   * { ok: false } when there aren't 2 check-ins with coordinates/timestamps.
   * minutesAhead > 0 = ahead of schedule. Never fabricates data.
   */
  function checkInPace(checkins, opts) {
    var baseKph = (opts && typeof opts.baseKph === 'number' && opts.baseKph > 0)
      ? opts.baseKph : DEFAULT_BASE_KPH;
    if (!Array.isArray(checkins) || checkins.length < 2) return { ok: false };
    var first = checkins[0];
    var last = checkins[checkins.length - 1];
    if (!first || !last || typeof first.lat !== 'number' || typeof last.lon !== 'number' ||
        typeof last.lat !== 'number' || typeof last.lon !== 'number' ||
        !first.timestamp || !last.timestamp) {
      return { ok: false };
    }
    var elapsedH = (new Date(last.timestamp).getTime() - new Date(first.timestamp).getTime()) / 3600000;
    if (!isFinite(elapsedH) || elapsedH <= 0) return { ok: false };
    var distKm = _haversineKm(first, last);
    if (!isFinite(distKm) || distKm <= 0) return { ok: false };
    var realKph = distKm / elapsedH;
    var plan = timeAtDistance(opts && opts.elevPts, opts && opts.totalKm, distKm, baseKph);
    var plannedKph = plan.avgKph || baseKph;
    // Minutes ahead/behind at the last check-in: actual elapsed vs planned.
    var plannedH = distKm / plannedKph;
    var minutesAhead = Math.round((plannedH - elapsedH) * 60);
    var label = minutesAhead >= 0
      ? Math.max(0, minutesAhead) + ' min ahead'
      : Math.abs(minutesAhead) + ' min behind';
    return {
      ok: true,
      realKph: Math.round(realKph * 10) / 10,
      plannedKph: Math.round(plannedKph * 10) / 10,
      minutesAhead: minutesAhead,
      label: label,
    };
  }

  var PaceEngine = {
    // Exposed so every surface (importer, MapPanel, route helpers) references
    // ONE walking base instead of hardcoding 4.5/5 in different places (F8).
    DEFAULT_BASE_KPH: DEFAULT_BASE_KPH,
    paceForGrade: paceForGrade,
    timeAtDistance: timeAtDistance,
    etaForProfile: etaForProfile,
    checkInPace: checkInPace
  };

  if (typeof window !== 'undefined') {
    window.PaceEngine = PaceEngine;
  }

  // CommonJS export for Node test harnesses (same convention as
  // js/elevation-profile.mjs).
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = PaceEngine;
  }
})();
