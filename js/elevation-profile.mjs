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
 *   ElevationProfile.stopsAlongRoute(route, pts, totalKm)
 *       → the route's stops placed ON the profile (see the note below);
 *         consumed by buildScrubChart + attachScrubber so the widget can
 *         say which elevation point is which stop.
 */

(function () {
  'use strict';

  /** The app-wide resolver (window.globalT) for this module's own copy. */
  function _epT(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

  function _epEsc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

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
      // Imported routes carry real elevation on their waypoints (GPX <ele> /
      // KML altitude) but no ORS geometry z-values — fall back to those so
      // saved-route sparklines/profile still render from real data.
      if (!pts.length) {
        var wps = route.waypoints || [];
        for (var w = 0; w < wps.length; w++) {
          if (wps[w] && typeof wps[w].elev === 'number' && isFinite(wps[w].elev)) {
            pts.push({ dist: w, elev: wps[w].elev });
          }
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

  // ── Stops ON the profile (user request: identify the stop at an
  //    elevation point) ──────────────────────────────────────────────────
  // The chart's x-axis spreads the route's distance UNIFORMLY over the
  // profile points (see computeSegments), so a stop's position is a fraction
  // of the profile's own samples.
  //
  // WHICH stop sits where is NOT decided here. `RouteUiHelpers.
  // routeStopPositions` (js/route-ui-helpers.mjs) is the ONE resolver — the
  // same call the Map panel's details page and the designer's mini-map make —
  // and this function only converts its answer into a chart fraction: the
  // vertex the map pins the stop to (`geoIndex`) becomes the profile sample
  // carrying that ordinal.
  //
  // The KEY is chosen to match the profile's OWN ordinal space, because a
  // lookup in the wrong space marks an unrelated sample — and that is the one
  // way the chart could still disagree with the map after both read the same
  // resolver. `extractPoints` has two sources and its samples are keyed by the
  // one it used:
  //   · geometry z-values → `pts[i].dist` is the GEOMETRY coordinate index, so
  //     only `geoIndex` may key a mark. A stop the resolver could not snap (it
  //     sits at its own coordinate on the map, off the line) is DROPPED: the
  //     chart has no vertex to put it on, and its waypoint ordinal names a
  //     different sample entirely;
  //   · no geometry z-values (an imported GPX/KML track) → `pts[i].dist` is the
  //     WAYPOINT index, so the stop's own `index` keys the mark. A `geoIndex`
  //     here is a geometry ordinal the chart's axis cannot express, so it is
  //     ignored rather than approximated.
  // A stop with no sample in the right space is DROPPED, never guessed — and
  // with no shared resolver loaded there are no marks at all, rather than a
  // private second implementation of the projection rule.

  /** Profile-sample ordinal → its position in `pts` (the chart's own space).
   *  `extractPoints` stamps each sample with the geometry index it came from
   *  (`dist`), or the waypoint index for a route with no per-point elevations. */
  function _sampleIndexByOrdinal(pts) {
    var map = {};
    for (var p = 0; p < pts.length; p++) {
      var d = pts[p] && pts[p].dist;
      if (typeof d === 'number' && map[d] === undefined) map[d] = p;
    }
    return map;
  }

  /** Did `extractPoints` key this profile by GEOMETRY coordinate index?
   *  It does exactly when the route's geometry carries at least one numeric
   *  z-value — the same condition `extractPoints` branches on, kept beside it
   *  so the extraction and the placement can never pick different spaces. */
  function _profileFromGeometry(route) {
    var coords = route && route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    if (!Array.isArray(coords)) return false;
    for (var i = 0; i < coords.length; i++) {
      if (coords[i] && typeof coords[i][2] === 'number') return true;
    }
    return false;
  }

  /**
   * Place a route's stops on its elevation profile.
   *
   * `route` — a saved route (waypoints + routeFeature); `pts` — the profile
   * from extractPoints (indexed by geometry coordinate, or by waypoint for an
   * imported route); `totalKm` — the route's distance, used for the km readout.
   *
   * Returns [{ name, frac, idx, km, elev }] — `frac` is 0..1 along the chart,
   * `idx` the profile point under the marker, `km` null when the route carries
   * no distance. Empty when nothing can be placed honestly.
   */
  function stopsAlongRoute(route, pts, totalKm) {
    if (!route || !pts || pts.length < 2) return [];
    // The ONE stop-position resolver (js/route-ui-helpers.mjs). No resolver,
    // no marks: a second private copy of "where does this stop sit" is exactly
    // how the chart and the map end up marking different vertices.
    var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!RU || typeof RU.routeStopPositions !== 'function') return [];
    var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
    var placed = RU.routeStopPositions(route, wps) || [];
    if (!placed.length) return [];
    var kmTotal = Number(totalKm);
    if (!isFinite(kmTotal) || kmTotal <= 0) kmTotal = 0;
    var byOrdinal = _sampleIndexByOrdinal(pts);
    // Which ordinal space the marks live in (see the note above).
    var geoKeyed = _profileFromGeometry(route);

    var out = [];
    for (var s = 0; s < placed.length; s++) {
      var stop = placed[s];
      var sample;
      if (geoKeyed) {
        // Geometry-keyed profile: the vertex the MAP pins it to, or no mark.
        if (typeof stop.geoIndex !== 'number' || stop.geoIndex < 0) continue;
        sample = byOrdinal[stop.geoIndex];
      } else {
        // Waypoint-keyed profile (an imported track): the stop's own ordinal.
        sample = byOrdinal[stop.index];
      }
      if (sample === undefined || sample === null) continue;
      var frac = pts.length > 1 ? (sample / (pts.length - 1)) : 0;
      var idx = Math.max(0, Math.min(pts.length - 1, Math.round(frac * (pts.length - 1))));
      out.push({
        name: (stop.name && String(stop.name).trim()) || 'Stop ' + (s + 1),
        frac: frac,
        idx: idx,
        km: kmTotal > 0 ? frac * kmTotal : null,
        elev: (pts[idx] && typeof pts[idx].elev === 'number') ? pts[idx].elev : null,
      });
    }
    return out;
  }

  /** The stop whose position is within `tol` (fraction of the chart) of a
   *  cursor position — the tooltip's way of naming the stop you are on.
   *  Returns null when none is close enough (never guesses). */
  function nearestStop(stops, frac, tol) {
    if (!stops || !stops.length || typeof frac !== 'number') return null;
    var limit = (typeof tol === 'number' && tol > 0) ? tol : 0.03;
    var best = null, bestD = Infinity;
    for (var i = 0; i < stops.length; i++) {
      var d = Math.abs(stops[i].frac - frac);
      if (d <= limit && d < bestD) { bestD = d; best = stops[i]; }
    }
    return best;
  }

  // ── PR-TF.1: scrubber math (pure) ──────────────────────────────────────
  // The interactive elevation scrubber needs three derived quantities the
  // widget layers on top of extractPoints: per-segment grade (spikes), the
  // remaining +m/−m from a cursor position, and the next steep segment
  // ahead of the cursor. All are pure functions so the widget stays thin
  // and they are unit-tested directly.

  /** Per-segment grade from elevation points + a total route distance in
   *  km. Distance is spread uniformly across segments (extractPoints only
   *  carries coord indexes, not per-point distance). Returns
   *  [{ fromIdx, toIdx, gradePct, distKm }]; [] when fewer than 2 points
   *  or totalKm is missing/non-positive. */
  function computeSegments(pts, totalKm) {
    if (!pts || pts.length < 2) return [];
    var km = Number(totalKm);
    if (!isFinite(km) || km <= 0) return [];
    var segKm = km / (pts.length - 1);
    var out = [];
    for (var i = 1; i < pts.length; i++) {
      var de = pts[i].elev - pts[i - 1].elev;
      if (!isFinite(de) || segKm <= 0) {
        out.push({ fromIdx: i - 1, toIdx: i, gradePct: 0, distKm: segKm });
        continue;
      }
      out.push({ fromIdx: i - 1, toIdx: i, gradePct: (de / (segKm * 1000)) * 100, distKm: segKm });
    }
    return out;
  }

  /** Remaining gain (+m) / loss (−m) from cursor index `fromIdx` to the
   *  end of the profile. Clamps the index; returns { up: 0, down: 0 } for
   *  degenerate inputs. */
  function remainingGainLoss(pts, fromIdx) {
    if (!pts || pts.length < 2) return { up: 0, down: 0 };
    var idx = Math.max(0, Math.min(pts.length - 1, fromIdx || 0));
    var up = 0, down = 0;
    for (var k = idx + 1; k < pts.length; k++) {
      var delta = pts[k].elev - pts[k - 1].elev;
      if (!isFinite(delta)) continue;
      if (delta > 0) up += delta;
      else down -= delta;
    }
    return { up: up, down: down };
  }

  /** First segment at or after cursor index `fromIdx` whose |gradePct| is
   *  at or above `minGrade` (default 12%) — steep descents warn too.
   *  Returns the segment object or null. */
  function nextSteepSegment(segments, fromIdx, minGrade) {
    if (!segments || !segments.length) return null;
    var min = (typeof minGrade === 'number' && minGrade > 0) ? minGrade : 12;
    var idx = fromIdx || 0;
    for (var i = 0; i < segments.length; i++) {
      var s = segments[i];
      if (s.fromIdx < idx) continue;
      if (Math.abs(s.gradePct) >= min) return s;
    }
    return null;
  }

  /** Mean of |gradePct| across all segments (0 when none). */
  function avgAbsGrade(segments) {
    if (!segments || !segments.length) return 0;
    var sum = 0;
    for (var i = 0; i < segments.length; i++) sum += Math.abs(segments[i].gradePct || 0);
    return sum / segments.length;
  }

  /** Coordinate mapping + derived segments for a scrubber chart drawn in a
   *  width×height viewBox. Returns { xOf, yOf, segments, steepSegments }
   *  where xOf(j)/yOf(j) map a point index to SVG coordinates and
   *  steepSegments is the subset with |gradePct| >= 12. */
  function scrubberGeometry(pts, totalKm, width, height) {
    var out = { xOf: null, yOf: null, segments: [], steepSegments: [] };
    if (!pts || pts.length < 2) return out;
    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].elev < minE) minE = pts[i].elev;
      if (pts[i].elev > maxE) maxE = pts[i].elev;
    }
    var range = (maxE - minE) || 1;
    var pad = 5;
    var w = width - pad * 2, h = height - pad * 2;
    out.xOf = function (j) { return pad + (j / (pts.length - 1)) * w; };
    out.yOf = function (j) { return pad + h - ((pts[j].elev - minE) / range) * h; };
    out.segments = computeSegments(pts, totalKm);
    out.steepSegments = out.segments.filter(function (s) { return Math.abs(s.gradePct) >= 12; });
    return out;
  }

  // ── PR-TF.1: interactive scrubber (browser-only, attached lazily) ──────
  // The widget builds the SVG (area + line + spike bands + scrubber group +
  // tooltip/stats elements) and calls attachScrubber to wire pointer +
  // keyboard interaction. Returns a detach function; safe to call when the
  // DOM pieces are missing (returns a no-op). No top-level DOM access, so
  // the module still loads in Node test sandboxes.
  function attachScrubber(chartEl, pts, totalKm, opts) {
    opts = opts || {};
    if (!chartEl || typeof chartEl.addEventListener !== 'function' ||
        !pts || pts.length < 2) {
      return function () {};
    }
    // HOW BIG the drawing is comes from the drawing. The builder's default
    // viewBox is 300×64, but the inspector chart is 300×96; assuming the
    // default here put the cursor dot 13px off the curve it was supposed to sit
    // on (user report 2026-11-20: the dot floated above the line at the
    // trailhead). The SVG's own viewBox is the authority; the opts still win
    // when a caller hands them over.
    var W = Number(opts.width), H = Number(opts.height);
    if (!(W > 0) || !(H > 0)) {
      var svgEl = chartEl.querySelector ? chartEl.querySelector('svg') : null;
      var vb = (svgEl && typeof svgEl.getAttribute === 'function')
        ? String(svgEl.getAttribute('viewBox') || '') : '';
      var vbParts = vb.trim().split(/[\s,]+/);
      if (vbParts.length === 4) {
        W = Number(vbParts[2]);
        H = Number(vbParts[3]);
      }
    }
    W = (W > 0) ? W : 300;
    H = (H > 0) ? H : 64;
    var geo = scrubberGeometry(pts, totalKm, W, H);
    var lineEl = chartEl.querySelector ? chartEl.querySelector('.ep-scrub-line') : null;
    var dotEl = chartEl.querySelector ? chartEl.querySelector('.ep-scrub-dot') : null;
    var tipEl = chartEl.querySelector ? chartEl.querySelector('.ep-scrub-tooltip') : null;
    var kmEl = opts.kmEl || (chartEl.querySelector ? chartEl.querySelector('[data-ep-km]') : null);
    var remainingEl = opts.remainingEl || (chartEl.querySelector ? chartEl.querySelector('[data-ep-remaining]') : null);
    var spikeEl = opts.spikeEl || (chartEl.querySelector ? chartEl.querySelector('[data-ep-spike]') : null);
    if (!lineEl || !dotEl) return function () {};

    var dragging = false;
    var cur = 0; // 0..1 across the profile
    var MIN_STEEP = 12; // % grade — matches scrubberGeometry's band filter
    // A TAP opens the full profile; a DRAG scrubs (user request 2026-11-20).
    // The chart cannot stop being a slider, so the two gestures share it: a
    // press that never moves more than TAP_SLOP is a request to see it bigger.
    var TAP_SLOP = 6;
    var downX = 0, moved = false;
    function openDetail() {
      if (typeof opts.onTap !== 'function') return;
      try { opts.onTap(); } catch (_) { /* a failed dialog never breaks scrubbing */ }
    }

    function clamp01(v) { return Math.max(0, Math.min(1, v)); }

    function update(cursorIdx) {
      cur = cursorIdx / (pts.length - 1);
      var x = geo.xOf(cursorIdx), y = geo.yOf(cursorIdx);
      lineEl.setAttribute('x1', x.toFixed(1));
      lineEl.setAttribute('x2', x.toFixed(1));
      dotEl.setAttribute('cx', x.toFixed(1));
      dotEl.setAttribute('cy', y.toFixed(1));
      var km = cur * Number(totalKm || 0);
      if (kmEl) kmEl.textContent = (totalKm ? km.toFixed(1) + ' km' : '');
      var elev = Math.round(pts[cursorIdx].elev);
      if (remainingEl) {
        var rem = remainingGainLoss(pts, cursorIdx);
        remainingEl.textContent = '+' + Math.round(rem.up) + ' / −' + Math.round(rem.down) + ' m';
      }
      if (spikeEl) {
        var steep = nextSteepSegment(geo.segments, cursorIdx, MIN_STEEP);
        if (steep) {
          var d = Math.max(0.1, steep.distKm).toFixed(1);
          spikeEl.textContent = 'Next ' + d + ' km: ' + Math.round(Math.abs(steep.gradePct)) + '% grade';
          spikeEl.classList.add('ep-spike-warn');
          spikeEl.classList.remove('ep-spike-clear');
        } else {
          spikeEl.textContent = 'No steep pitch ahead';
          spikeEl.classList.remove('ep-spike-warn');
          spikeEl.classList.add('ep-spike-clear');
        }
      }
      if (tipEl) {
        var tipBits = [];
        // Name the stop under the cursor (user request: identify which stop an
        // elevation point is) — only when the cursor really is at one.
        var near = nearestStop(opts.stops, cur, opts.stopTolerance);
        if (near) {
          var num = (opts.stops || []).indexOf(near) + 1;
          tipBits.push('📍 ' + num + ' · ' + String(near.name == null ? '' : near.name));
        }
        tipBits.push('▲ ' + elev + ' m');
        if (remainingEl) tipBits.push(remainingEl.textContent);
        if (spikeEl) tipBits.push(spikeEl.textContent);
        tipEl.innerHTML = tipBits.join(' · ');
        tipEl.style.left = (cur * 100) + '%';
        tipEl.style.top = Math.max(4, Math.min(88, (y / H) * 100)) + '%';
      }
      if (chartEl.setAttribute) {
        chartEl.setAttribute('aria-valuenow', Math.round(cur * 100));
        chartEl.setAttribute('aria-valuetext', tipBits ? tipBits.join(', ') : '');
      }
      if (typeof opts.onScrub === 'function') opts.onScrub(cursorIdx, cur);
    }

    function pointerX(evt) {
      var rect = (typeof chartEl.getBoundingClientRect === 'function')
        ? chartEl.getBoundingClientRect() : { left: 0, width: 1 };
      var x = (evt && evt.clientX != null ? evt.clientX : 0) - rect.left;
      var pct = clamp01(x / (rect.width || 1));
      return Math.round(pct * (pts.length - 1));
    }

    function onDown(e) {
      dragging = true;
      moved = false;
      downX = (e && e.clientX != null) ? Number(e.clientX) : 0;
      update(pointerX(e));
      if (tipEl) tipEl.classList.add('show');
      if (chartEl.classList) chartEl.classList.add('ep-scrubbing');
      if (e && e.preventDefault) e.preventDefault();
    }
    function onMove(e) {
      if (!dragging) return;
      if (e && e.clientX != null && Math.abs(Number(e.clientX) - downX) > TAP_SLOP) moved = true;
      update(pointerX(e));
    }
    function onUp() {
      var wasTap = dragging && !moved;
      dragging = false;
      if (tipEl) tipEl.classList.remove('show');
      if (chartEl.classList) chartEl.classList.remove('ep-scrubbing');
      if (wasTap) openDetail();
    }
    function onKey(e) {
      var step = Math.round(cur * (pts.length - 1));
      var d = 0;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') d = 1;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') d = -1;
      else if (e.key === 'PageUp') d = 5;
      else if (e.key === 'PageDown') d = -5;
      else if (e.key === 'Home') { update(0); if (e.preventDefault) e.preventDefault(); return; }
      else if (e.key === 'End') { update(pts.length - 1); if (e.preventDefault) e.preventDefault(); return; }
      // The keyboard's way into the dialog the tap opens.
      else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        openDetail();
        if (e.preventDefault) e.preventDefault();
        return;
      }
      else return;
      update(Math.max(0, Math.min(pts.length - 1, step + d)));
      if (e.preventDefault) e.preventDefault();
    }

    chartEl.addEventListener('pointerdown', onDown);
    chartEl.addEventListener('pointermove', onMove);
    // Also on the chart itself, so a press that ends inside it resolves there
    // (the window listener covers a drag that ends anywhere).
    chartEl.addEventListener('pointerup', onUp);
    chartEl.addEventListener('pointercancel', onUp);
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }
    chartEl.addEventListener('keydown', onKey);
    // PR-TF.1: start the cursor at a live position (km along the route, e.g.
    // the latest GPS fix) instead of the trailhead; 0 (default) = trailhead.
    var initialIdx = 0;
    if (opts.initialKm != null && Number(totalKm) > 0) {
      initialIdx = Math.round(
        Math.max(0, Math.min(1, Number(opts.initialKm) / Number(totalKm))) * (pts.length - 1)
      );
    }
    update(initialIdx);

    return function detach() {
      chartEl.removeEventListener('pointerdown', onDown);
      chartEl.removeEventListener('pointermove', onMove);
      chartEl.removeEventListener('pointerup', onUp);
      chartEl.removeEventListener('pointercancel', onUp);
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      }
      chartEl.removeEventListener('keydown', onKey);
    };
  }

  // ── Smoothing: a profile is a curve, not a staircase ────────────────────
  // The chart used to join its samples with straight L segments while the SVG
  // was stretched by `preserveAspectRatio="none"`. On a 64px tall chart a
  // metre is about 0.9px, so every sample became a short flat run and the
  // horizontal stretch turned the profile into a low-resolution staircase
  // (user report 2026-11-20: "it feels low resolution or stretched out").
  // Monotone cubic interpolation (Fritsch–Carlson) removes the steps while
  // keeping every sample: a peak stays a peak, and the curve can never
  // overshoot above or below the data it was drawn from.
  function smoothPath(xs, ys) {
    var n = xs ? xs.length : 0;
    if (!n || !ys || ys.length !== n) return '';
    var d = 'M' + xs[0].toFixed(1) + ',' + ys[0].toFixed(1);
    if (n === 1) return d;
    var i;
    if (n === 2) {
      return d + 'L' + xs[1].toFixed(1) + ',' + ys[1].toFixed(1);
    }
    var dx = [], slope = [];
    for (i = 0; i < n - 1; i++) {
      dx[i] = (xs[i + 1] - xs[i]) || 0.0001;
      slope[i] = (ys[i + 1] - ys[i]) / dx[i];
    }
    // Tangents: the average of the neighbouring slopes, zeroed at a turning
    // point so a summit or a valley is a summit or a valley, not a ramp.
    var t = [];
    t[0] = slope[0];
    t[n - 1] = slope[n - 2];
    for (i = 1; i < n - 1; i++) {
      t[i] = (slope[i - 1] * slope[i] <= 0) ? 0 : (slope[i - 1] + slope[i]) / 2;
    }
    // Fritsch–Carlson limiter: keeps the interpolant monotone per interval.
    for (i = 0; i < n - 1; i++) {
      if (slope[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      var a = t[i] / slope[i], b = t[i + 1] / slope[i];
      var s = a * a + b * b;
      if (s > 9) {
        var tau = 3 / Math.sqrt(s);
        t[i] = tau * a * slope[i];
        t[i + 1] = tau * b * slope[i];
      }
    }
    for (i = 0; i < n - 1; i++) {
      var h = dx[i];
      var c1x = xs[i] + h / 3, c1y = ys[i] + (t[i] * h) / 3;
      var c2x = xs[i + 1] - h / 3, c2y = ys[i + 1] - (t[i + 1] * h) / 3;
      d += 'C' + c1x.toFixed(1) + ',' + c1y.toFixed(1)
        + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1)
        + ' ' + xs[i + 1].toFixed(1) + ',' + ys[i + 1].toFixed(1);
    }
    return d;
  }

  // PR-TF.1 — shared interactive chart markup. Both ElevationProfileWidget
  // (dashboard) and ElevationProfileFullWidget (inspector) render this
  // container and then call attachScrubber() on it. Steep segments render
  // as amber spike bands; the cursor group + live readout are wired by
  // attachScrubber. Falls back to the caller's plain sparkline via
  // `fallback()` when the route lacks distance or geometry.
  function buildScrubChart(pts, totalKm, opts) {
    opts = opts || {};
    var w = opts.width || 300, h = opts.height || 64;
    if (!pts || pts.length < 2 || !(Number(totalKm) > 0)) {
      if (typeof opts.fallback === 'function') return opts.fallback();
      return '';
    }
    var geo = scrubberGeometry(pts, totalKm, w, h);
    if (!geo || !geo.xOf) return '';

    var px = [], py = [];
    for (var j = 0; j < pts.length; j++) { px.push(geo.xOf(j)); py.push(geo.yOf(j)); }
    var path = smoothPath(px, py);
    var area = path + ' L' + (w - 5).toFixed(1) + ',' + (h - 5).toFixed(1) + ' L5,' + (h - 5).toFixed(1) + ' Z';
    var gradId = 'epg-' + Math.random().toString(36).slice(2, 8);

    var bands = '';
    geo.steepSegments.forEach(function (s) {
      var x1 = geo.xOf(s.fromIdx).toFixed(1);
      var x2 = geo.xOf(s.toIdx).toFixed(1);
      var bw = Math.max(0, parseFloat(x2) - parseFloat(x1)).toFixed(1);
      bands += '<rect class="ep-spike-band" x="' + x1 + '" y="2" width="' + bw + '" height="' + (h - 4) + '" fill="#f59e0b" rx="2"/>';
    });

    var peakIdx = 0, peakE = -Infinity;
    for (var pi = 0; pi < pts.length; pi++) {
      if (pts[pi].elev > peakE) { peakE = pts[pi].elev; peakIdx = pi; }
    }
    var pX = geo.xOf(peakIdx).toFixed(1), pY = geo.yOf(peakIdx).toFixed(1);

    // Stops ON the curve (user request): a tick from the profile point down to
    // the baseline, a dot on the curve, and a numbered legend below — the chart
    // is only 64-96px tall and `preserveAspectRatio="none"` stretches SVG text
    // and circles, so the readable identification lives in the HTML legend.
    var stops = Array.isArray(opts.stops) ? opts.stops : [];
    // One decimal, matching the scrubber's own km readout (data-ep-km).
    var fmtKm = (typeof opts.formatKm === 'function') ? opts.formatKm
      : function (km) { return (Number(km) || 0).toFixed(1) + ' km'; };
    var fmtElev = (typeof opts.formatElev === 'function') ? opts.formatElev
      : function (m) { return Math.round(m) + ' m'; };
    var stopMarks = '', stopLegend = '';
    if (stops.length) {
      stopMarks = '<g class="ep-stop-marks">';
      stopLegend = '<ol class="ep-stop-list" aria-label="'
        + String(opts.stopsLabel || 'Stops').replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">';
      for (var si = 0; si < stops.length; si++) {
        var st = stops[si] || {};
        var sx = geo.xOf(st.idx).toFixed(1);
        var sy = geo.yOf(st.idx).toFixed(1);
        var kmTxt = (st.km != null) ? fmtKm(st.km) : '';
        var elevTxt = (typeof st.elev === 'number' && isFinite(st.elev)) ? fmtElev(st.elev) : '';
        var nm = String(st.name == null ? '' : st.name)
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        stopMarks += '<g class="ep-stop-mark" data-ep-stop="' + si + '">'
          + '<title>' + (si + 1) + ' · ' + nm
            + (kmTxt ? ' · ' + kmTxt : '') + (elevTxt ? ' · ' + elevTxt : '') + '</title>'
          + '<line class="ep-stop-tick" x1="' + sx + '" y1="' + sy + '" x2="' + sx + '" y2="' + (h - 4).toFixed(1) + '"/>'
          + '<circle class="ep-stop-dot" cx="' + sx + '" cy="' + sy + '" r="2.8"/>'
        + '</g>';
        stopLegend += '<li class="ep-stop-item">'
          + '<span class="ep-stop-num" aria-hidden="true">' + (si + 1) + '</span>'
          + '<span class="ep-stop-name">' + nm + '</span>'
          + ((kmTxt || elevTxt)
            ? '<span class="ep-stop-meta">' + kmTxt + (kmTxt && elevTxt ? ' · ' : '') + elevTxt + '</span>'
            : '')
        + '</li>';
      }
      stopMarks += '</g>';
      stopLegend += '</ol>';
    }

    var totalDist = Number(totalKm) || 0;
    return '<div class="ep-chart ep-chart--scrub" role="slider" tabindex="0" aria-label="Elevation profile scrubber" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">'
      + '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">'
        + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
          + '<stop offset="0%" stop-color="rgba(6,182,212,0.32)"/>'
          + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
        + '</linearGradient></defs>'
        + bands
        + '<path class="ep-spark-area" d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
        // `non-scaling-stroke` is load-bearing: the viewBox is stretched
        // horizontally by `preserveAspectRatio="none"`, which used to smear
        // the stroke 3× wider across flat runs than on climbs.
        + '<path class="ep-spark-line" d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'
        + '<circle cx="' + pX + '" cy="' + pY + '" r="3" fill="rgba(103,232,249,0.95)" stroke="#0f172a" stroke-width="1.4"/>'
        + stopMarks
        + '<line class="ep-scrub-line" x1="5" y1="4" x2="5" y2="' + (h - 4) + '"/>'
        + '<circle class="ep-scrub-dot" cx="5" cy="' + geo.yOf(0).toFixed(1) + '" r="3.5"/>'
      + '</svg>'
      + stopLegend
      + '<div class="ep-scrub-tooltip" role="status"></div>'
      + '<div class="ep-scrub-stats">'
        + '<span class="s-ico">📍</span><span data-ep-km>0.0 km</span>'
        + '<span class="s-ico">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span data-ep-remaining>+0 / −0 m</span>'
        + '<span class="s-ico">⚠️</span><span data-ep-spike class="ep-spike-clear">No steep pitch ahead</span>'
        + (opts.hint ? '<span class="ep-scrub-hint">' + _epEsc(opts.hint) + '</span>' : '')
      + '</div>'
    + '</div>';
  }

  // ── The full profile, in a dialog ──────────────────────────────────────
  // Tapping the card's 72px chart opens the same series at full size with the
  // legend and the numbers a card cannot carry (user request 2026-11-20: "if
  // tapping on the graph it would be nice having a modal dialog where I can
  // see the elevation profile in full, with a legend and useful info").
  //
  // The markup carries its OWN <style>, because the modal is outside every
  // widget's injected style block — a scoped rule would leave it unstyled. The
  // numbers come from the same series and the same 12% threshold the card's
  // amber bands use, so the two surfaces cannot disagree.
  var DETAIL_CSS = ''
    + '.ep-dt{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc)}'
    + '.ep-dt-name{font-family:Sora,sans-serif;font-weight:800;font-size:15px;letter-spacing:-0.2px;margin-bottom:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ep-dt-chart{position:relative;background:linear-gradient(180deg,rgba(6,182,212,0.07),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.08);border-radius:12px;overflow:hidden}'
    + '.ep-dt-chart[role="slider"]{cursor:crosshair;touch-action:none}'
    + '.ep-dt-chart[role="slider"]:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.ep-dt-cursor{pointer-events:none}'
    + '.ep-dt-cursor-line{stroke:rgba(226,232,240,0.5);stroke-width:1;stroke-dasharray:3 3}'
    + '.ep-dt-cursor-dot{fill:rgba(103,232,249,1);stroke:#0f172a;stroke-width:1.6}'
    + '.ep-dt-tip{position:absolute;top:4px;left:0;transform:translateX(-50%);padding:3px 8px;border-radius:6px;background:rgba(9,14,26,0.94);border:1px solid rgba(255,255,255,0.14);color:#e2e8f0;font-size:10.5px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease;z-index:2}'
    + '.ep-dt-tip.show{opacity:1}'
    + '.ep-dt-hint{margin-top:6px;font-size:9.5px;font-weight:750;color:var(--text-tertiary,#64748b)}'
    + '.ep-dt-grad{margin-top:12px}'
    + '.ep-dt-grad-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:5px}'
    + '.ep-dt-grad-title{font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.ep-dt-grad-legend{font-size:9px;font-weight:800;color:var(--text-tertiary,#64748b)}'
    + '.ep-dt-grad-strip{list-style:none;display:flex;align-items:flex-end;gap:2px;height:40px;margin:0;padding:0}'
    + '.ep-dt-grad-cell{flex:1 1 0;min-width:3px;height:100%;display:flex;flex-direction:column;justify-content:flex-end;gap:2px}'
    + '.ep-dt-grad-bar{display:block;width:100%;border-radius:2px 2px 0 0;height:var(--ep-grad-h,10%);background:rgba(148,163,184,0.35)}'
    + '.ep-dt-grad-cell.is-climb .ep-dt-grad-bar{background:linear-gradient(180deg,rgba(245,158,11,0.95),rgba(245,158,11,0.4))}'
    + '.ep-dt-grad-cell.is-descend .ep-dt-grad-bar{background:linear-gradient(180deg,rgba(56,189,248,0.95),rgba(56,189,248,0.4))}'
    + '.ep-dt-grad-cell.is-steep .ep-dt-grad-bar{box-shadow:inset 0 0 0 1px rgba(245,158,11,0.8)}'
    + '.ep-dt-grad-cell.is-descend.is-steep .ep-dt-grad-bar{box-shadow:inset 0 0 0 1px rgba(56,189,248,0.8)}'
    + '.ep-dt-grad-km{display:block;height:9px;font-size:8px;font-weight:800;line-height:1;text-align:center;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums}'
    + '.ep-dt-chart svg{display:block;width:100%;height:auto}'
    + '.ep-dt-grid{stroke:rgba(255,255,255,0.09);stroke-width:1}'
    + '.ep-dt-grid--v{stroke:rgba(255,255,255,0.05)}'
    + '.ep-dt-axis{fill:var(--text-tertiary,#64748b);font-size:9px;font-weight:800;font-variant-numeric:tabular-nums}'
    + '.ep-dt--narrow .ep-dt-axis{font-size:10px}'
    + '.ep-dt--narrow .ep-dt-stop-num{font-size:10px}'
    + '.ep-dt-area{opacity:0.9}'
    + '.ep-dt-line{fill:none;stroke:rgba(6,182,212,0.95);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
    + '.ep-dt-band{fill:#f59e0b;opacity:0.16}'
    + '.ep-dt-stop{fill:#a78bfa;stroke:#0f172a;stroke-width:1.4}'
    + '.ep-dt-stop-num{fill:#0b1220;font-size:8px;font-weight:900;text-anchor:middle}'
    + '.ep-dt-hi{fill:rgba(103,232,249,1);stroke:#0f172a;stroke-width:1.6}'
    + '.ep-dt-lo{fill:rgba(245,158,11,1);stroke:#0f172a;stroke-width:1.6}'
    + '.ep-dt-legend{list-style:none;display:flex;flex-wrap:wrap;gap:6px 14px;margin:10px 0 0;padding:0}'
    + '.ep-dt-legend li{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;font-weight:750;color:var(--text-secondary,#94a3b8)}'
    + '.ep-dt-swatch{width:11px;height:11px;border-radius:3px;flex:0 0 auto}'
    + '.ep-dt-sw-line{background:rgba(6,182,212,0.95)}'
    + '.ep-dt-sw-band{background:rgba(245,158,11,0.55)}'
    + '.ep-dt-sw-stop{background:#a78bfa;border-radius:50%}'
    + '.ep-dt-sw-hi{background:rgba(103,232,249,1);border-radius:50%}'
    + '.ep-dt-sw-lo{background:rgba(245,158,11,1);border-radius:50%}'
    + '.ep-dt-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr));gap:6px;margin-top:12px}'
    + '.ep-dt-stat{background:linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:8px 10px}'
    + '.ep-dt-stat span{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:3px}'
    + '.ep-dt-stat strong{display:block;font-family:Sora,sans-serif;font-size:13.5px;font-weight:850;line-height:1.1}'
    + '.ep-dt-stops{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0}'
    + '.ep-dt-stop-item{display:inline-flex;align-items:center;gap:5px;min-height:22px;padding:2px 9px 2px 4px;border:1px solid rgba(167,139,250,0.32);border-radius:999px;background:rgba(167,139,250,0.1);max-width:100%}'
    + '.ep-dt-stop-num-chip{flex:0 0 auto;width:15px;height:15px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:9px;font-weight:900;color:#0b1220;background:#a78bfa}'
    + '.ep-dt-stop-name{font-size:10.5px;font-weight:750;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px}'
    + '.ep-dt-stop-meta{font-size:9.5px;font-weight:800;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;white-space:nowrap}';

  /** The dialog's body: the profile at full size, its legend, its stops and the
   *  derived numbers. Empty when there is no real series to draw. */
  function buildProfileDetail(pts, totalKm, opts) {
    opts = opts || {};
    if (!pts || pts.length < 2) return '';
    // NARROW (a phone) gets its own drawing, not the desktop one scaled down.
    // SVG text is sized in viewBox units, so a 720-unit chart rendered into a
    // 308px body draws its 9 unit labels at ~4px — present, measured, and
    // unreadable. A 380-unit chart at the same body width draws them at ~8px,
    // which is why the narrow build also has fewer x ticks: five of them at a
    // legible size would collide.
    var narrow = opts.narrow === true;
    var W = narrow ? 380 : 720, H = narrow ? 210 : 260;
    var L = narrow ? 46 : 54, R = narrow ? 12 : 16;
    var T = narrow ? 14 : 18, B = narrow ? 26 : 30;
    var n = pts.length;
    var minE = Infinity, maxE = -Infinity, minI = 0, maxI = 0;
    for (var i = 0; i < n; i++) {
      var ev = Number(pts[i] && pts[i].elev);
      if (!isFinite(ev)) continue;
      if (ev < minE) { minE = ev; minI = i; }
      if (ev > maxE) { maxE = ev; maxI = i; }
    }
    if (!isFinite(minE) || !isFinite(maxE)) return '';
    var range = (maxE - minE) || 1;
    var km = Number(totalKm) > 0 ? Number(totalKm) : 0;
    var fmtElev = (typeof opts.formatElev === 'function') ? opts.formatElev
      : function (m) { return Math.round(m) + ' m'; };
    var fmtKm = (typeof opts.formatKm === 'function') ? opts.formatKm
      : function (k) { return (Number(k) || 0).toFixed(1) + ' km'; };
    var xOf = function (j) { return L + (j / (n - 1)) * (W - L - R); };
    var yOf = function (v) { return T + (H - T - B) * (1 - ((v - minE) / range)); };
    var kmAt = function (j) { return km > 0 ? (j / (n - 1)) * km : null; };

    var xs = [], ys = [];
    for (var j = 0; j < n; j++) { xs.push(xOf(j)); ys.push(yOf(Number(pts[j].elev))); }
    var path = smoothPath(xs, ys);
    var area = path + ' L' + xOf(n - 1).toFixed(1) + ',' + (H - B) + ' L' + L + ',' + (H - B) + ' Z';

    var gradId = 'epdt-' + Math.random().toString(36).slice(2, 8);
    var grid = '', yTicks = '';
    for (var gi = 0; gi <= 4; gi++) {
      var gv = minE + (range * gi) / 4;
      var gy = yOf(gv).toFixed(1);
      grid += '<line class="ep-dt-grid" x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '"/>';
      yTicks += '<text class="ep-dt-axis" x="' + (L - 8) + '" y="' + (parseFloat(gy) + 3.2).toFixed(1)
        + '" text-anchor="end">' + _epEsc(fmtElev(gv)) + '</text>';
    }
    var xTicks = '';
    var xTickCount = narrow ? 2 : 4;
    for (var xi = 0; xi <= xTickCount; xi++) {
      var fx = xi / xTickCount;
      var tx = (L + fx * (W - L - R)).toFixed(1);
      xTicks += '<line class="ep-dt-grid ep-dt-grid--v" x1="' + tx + '" y1="' + T + '" x2="' + tx + '" y2="' + (H - B) + '"/>';
      if (km > 0) {
        xTicks += '<text class="ep-dt-axis" x="' + tx + '" y="' + (H - B + 14) + '" text-anchor="'
          + (xi === 0 ? 'start' : (xi === xTickCount ? 'end' : 'middle')) + '">' + _epEsc(fmtKm(fx * km)) + '</text>';
      }
    }

    // Steep pitches: the SAME 12% threshold the card's amber bands use.
    var segs = km > 0 ? computeSegments(pts, km) : [];
    var bands = '';
    for (var s = 0; s < segs.length; s++) {
      if (Math.abs(segs[s].gradePct) < 12) continue;
      var bx1 = xOf(segs[s].fromIdx), bx2 = xOf(segs[s].toIdx);
      bands += '<rect class="ep-dt-band" x="' + bx1.toFixed(1) + '" y="' + T + '" width="'
        + Math.max(1, bx2 - bx1).toFixed(1) + '" height="' + (H - T - B) + '"/>';
    }

    var stops = Array.isArray(opts.stops) ? opts.stops : [];
    var marks = '', stopItems = '';
    for (var si = 0; si < stops.length; si++) {
      var st = stops[si] || {};
      var idx = Math.max(0, Math.min(n - 1, Math.round(Number(st.idx) || 0)));
      var sx = xOf(idx), sy = yOf(Number(pts[idx].elev));
      marks += '<circle class="ep-dt-stop" cx="' + sx.toFixed(1) + '" cy="' + sy.toFixed(1) + '" r="4.5"/>'
        + '<text class="ep-dt-stop-num" x="' + sx.toFixed(1) + '" y="' + (sy + 2.6).toFixed(1) + '">' + (si + 1) + '</text>';
      stopItems += '<li class="ep-dt-stop-item"><span class="ep-dt-stop-num-chip">' + (si + 1) + '</span>'
        + '<span class="ep-dt-stop-name">' + _epEsc(st.name == null ? '' : st.name) + '</span>'
        + '<span class="ep-dt-stop-meta">'
          + (st.km != null && isFinite(Number(st.km)) ? _epEsc(fmtKm(st.km)) : '')
          + (st.km != null && typeof st.elev === 'number' && isFinite(st.elev) ? ' · ' : '')
          + (typeof st.elev === 'number' && isFinite(st.elev) ? _epEsc(fmtElev(st.elev)) : '')
        + '</span></li>';
    }

    // ── Per-km gradient strip (user request 2026-11-20) ────────────────
    // The line says where the route goes; it does not say which kilometres
    // hurt. One cell per kilometre — grouped on long routes so the cells stay
    // wide enough to read — carries that kilometre's average grade as a bar:
    // amber up, sky down, and the same 12% threshold the chart's steep bands
    // and the card's spike bands use. The cells are read in order, and each
    // one names its own range and grade, so colour is never the only channel.
    var gradStrip = '';
    if (km > 0 && segs.length) {
      var cellKm = km <= 24 ? 1 : Math.ceil(km / 24);
      var cellCount = Math.max(1, Math.ceil(km / cellKm));
      var elevAtKm = function (k) {
        var t = (Math.max(0, Math.min(km, k)) / km) * (n - 1);
        var i0 = Math.max(0, Math.min(n - 2, Math.floor(t)));
        var f = t - i0;
        var a0 = Number(pts[i0] && pts[i0].elev) || 0;
        var a1 = Number(pts[i0 + 1] && pts[i0 + 1].elev) || 0;
        return a0 + (a1 - a0) * f;
      };
      var grades = [], maxAbsGrade = 0;
      for (var gc = 0; gc < cellCount; gc++) {
        var gFrom = gc * cellKm;
        var gTo = Math.min(km, gFrom + cellKm);
        var gSpan = gTo - gFrom;
        var gPct = gSpan > 0 ? ((elevAtKm(gTo) - elevAtKm(gFrom)) / (gSpan * 1000)) * 100 : 0;
        if (!isFinite(gPct)) gPct = 0;
        grades.push(gPct);
        if (Math.abs(gPct) > maxAbsGrade) maxAbsGrade = Math.abs(gPct);
      }
      var labelStep = Math.max(1, Math.ceil(cellCount / 6));
      var gradCells = '';
      for (var gci = 0; gci < cellCount; gci++) {
        var gv = grades[gci];
        var up = gv > 0.5, down = gv < -0.5;
        var steep = Math.abs(gv) >= 12;
        var vFrom = gci * cellKm, vTo = Math.min(km, vFrom + cellKm);
        var rangeTxt = Math.round(vFrom) + '\u2013' + Math.round(vTo) + ' km';
        var gradeTxt = (!up && !down)
          ? _epT('widget.elevation.gradFlat', 'flat')
          : _epT(up ? 'widget.elevation.gradClimb' : 'widget.elevation.gradDescent',
              up ? '{n}% climb' : '{n}% descent')
              .replace('{n}', String(Math.round(Math.abs(gv))));
        var barH = maxAbsGrade > 0 ? Math.max(10, Math.round((Math.abs(gv) / maxAbsGrade) * 100)) : 10;
        gradCells += '<li class="ep-dt-grad-cell' + (up ? ' is-climb' : '') + (down ? ' is-descend' : '')
          + (!up && !down ? ' is-flat' : '') + (steep ? ' is-steep' : '') + '"'
          + ' aria-label="' + _epEsc(rangeTxt) + ' \u00b7 ' + _epEsc(gradeTxt) + '">'
          + '<span class="ep-dt-grad-bar" aria-hidden="true" style="--ep-grad-h:' + barH + '%"></span>'
          + '<span class="ep-dt-grad-km" aria-hidden="true">' + ((gci % labelStep === 0) ? Math.round(vFrom) : '') + '</span>'
          + '</li>';
      }
      gradStrip = '<div class="ep-dt-grad" role="group" aria-label="' + _epEsc(_epT('widget.elevation.gradTitle', 'Gradient per km')) + '">'
        + '<div class="ep-dt-grad-head">'
          + '<span class="ep-dt-grad-title">' + _epEsc(_epT('widget.elevation.gradTitle', 'Gradient per km')) + '</span>'
          + '<span class="ep-dt-grad-legend">' + _epEsc(_epT('widget.elevation.gradLegend', '\u25b2 climb \u00b7 \u25bc descent')) + '</span>'
        + '</div>'
        + '<ol class="ep-dt-grad-strip">' + gradCells + '</ol>'
      + '</div>';
    }

    var ad = computeAscentDescent(pts);
    var steepest = null;
    for (var q = 0; q < segs.length; q++) {
      if (!steepest || Math.abs(segs[q].gradePct) > Math.abs(steepest.gradePct)) steepest = segs[q];
    }
    var legend = [
      ['ep-dt-sw-line', _epT('widget.elevation.legendElevation', 'Elevation')],
      ['ep-dt-sw-band', _epT('widget.elevation.legendSteep', 'Steep pitch (12%+)')],
      ['ep-dt-sw-stop', _epT('widget.elevation.legendStop', 'Stop')],
      ['ep-dt-sw-hi', _epT('widget.elevation.legendHigh', 'High point')],
      ['ep-dt-sw-lo', _epT('widget.elevation.legendLow', 'Low point')]
    ].map(function (row) {
      return '<li><span class="ep-dt-swatch ' + row[0] + '" aria-hidden="true"></span>' + _epEsc(row[1]) + '</li>';
    }).join('');

    var stats = [
      [_epT('widget.elevation.statDistance', 'Distance'), km > 0 ? fmtKm(km) : '--'],
      [_epT('widget.elevation.statGain', 'Gain'), '+' + fmtElev(ad.ascent)],
      [_epT('widget.elevation.statDescent', 'Descent'), '−' + fmtElev(ad.descent)],
      [_epT('widget.elevation.legendHigh', 'High point'), fmtElev(maxE) + (km > 0 ? ' · ' + fmtKm(kmAt(maxI)) : '')],
      [_epT('widget.elevation.legendLow', 'Low point'), fmtElev(minE) + (km > 0 ? ' · ' + fmtKm(kmAt(minI)) : '')],
      [_epT('widget.elevation.statSteepest', 'Steepest pitch'), steepest
        ? (steepest.gradePct > 0 ? '+' : '') + Math.round(steepest.gradePct) + '% · ' + fmtKm(steepest.distKm)
        : '--'],
      [_epT('widget.elevation.statStops', 'Stops'), String(stops.length)]
    ].map(function (row) {
      return '<div class="ep-dt-stat"><span>' + _epEsc(row[0]) + '</span><strong>' + _epEsc(row[1]) + '</strong></div>';
    }).join('');

    var title = _epT('widget.elevation.detailTitle', 'Elevation profile');
    // The dialog is scrubbable too (user request 2026-11-20): the chart is a
    // slider whose cursor names the km and the elevation under the drag. The
    // readout starts at the trailhead, so the chart says it can be scrubbed
    // before anyone touches it.
    var scrubAria = _epT('widget.elevation.detailScrubAria', 'Elevation profile scrubber');
    var scrubHint = _epT('widget.elevation.detailScrubHint', 'Drag across the profile to read distance and elevation');
    var startX = xOf(0).toFixed(1), startY = yOf(Number(pts[0].elev)).toFixed(1);
    return '<style>' + DETAIL_CSS + '</style>'
      + '<div class="ep-dt' + (narrow ? ' ep-dt--narrow' : '') + '">'
        + (opts.routeName ? '<div class="ep-dt-name">' + _epEsc(opts.routeName) + '</div>' : '')
        + '<div class="ep-dt-chart" role="slider" tabindex="0"'
          + ' data-ep-w="' + W + '" data-ep-h="' + H + '" data-ep-plot="' + L + ' ' + R + ' ' + T + ' ' + B + '"'
          + ' aria-label="' + _epEsc(scrubAria) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"'
          + ' aria-valuetext="' + _epEsc((km > 0 ? fmtKm(0) + ', ' : '') + fmtElev(Number(pts[0].elev))) + '">'
          + '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">'
            + '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">'
              + '<stop offset="0%" stop-color="rgba(6,182,212,0.34)"/>'
              + '<stop offset="100%" stop-color="rgba(6,182,212,0.03)"/>'
            + '</linearGradient></defs>'
            + grid + xTicks + bands
            + '<path class="ep-dt-area" d="' + area + '" fill="url(#' + gradId + ')" stroke="none"/>'
            + '<path class="ep-dt-line" d="' + path + '" vector-effect="non-scaling-stroke"/>'
            + marks
            + '<circle class="ep-dt-hi" cx="' + xOf(maxI).toFixed(1) + '" cy="' + yOf(maxE).toFixed(1) + '" r="5"/>'
            + '<circle class="ep-dt-lo" cx="' + xOf(minI).toFixed(1) + '" cy="' + yOf(minE).toFixed(1) + '" r="5"/>'
            + yTicks
            + '<g class="ep-dt-cursor">'
              + '<line class="ep-dt-cursor-line" x1="' + startX + '" y1="' + T + '" x2="' + startX + '" y2="' + (H - B) + '"/>'
              + '<circle class="ep-dt-cursor-dot" cx="' + startX + '" cy="' + startY + '" r="4"/>'
            + '</g>'
          + '</svg>'
          + '<div class="ep-dt-tip" aria-hidden="true">'
            + '<span data-ep-dt-km>' + _epEsc(km > 0 ? fmtKm(0) : '') + '</span>'
            + '<span data-ep-dt-elev> · ' + _epEsc(fmtElev(Number(pts[0].elev))) + '</span>'
          + '</div>'
        + '</div>'
        + '<div class="ep-dt-hint">' + _epEsc(scrubHint) + '</div>'
        + gradStrip
        + '<ul class="ep-dt-legend">' + legend + '</ul>'
        + '<div class="ep-dt-stats">' + stats + '</div>'
        + (stopItems ? '<ol class="ep-dt-stops">' + stopItems + '</ol>' : '')
      + '</div>';
  }

  // ── The dialog chart is a scrubber too (user request 2026-11-20) ──────
  // Same gesture as the card's chart — press and drag, or step with the
  // keyboard — but a DIFFERENT mapping: the card's SVG is stretched across its
  // whole box, while the dialog keeps a plot area with a y-axis gutter and
  // margins. `buildProfileDetail` stamps those bounds on the wrapper
  // (data-ep-w/h/plot) and this reader maps through them, so the cursor can
  // never drift from the curve the axes describe.
  function attachProfileScrubber(chartEl, pts, totalKm, opts) {
    opts = opts || {};
    if (!chartEl || typeof chartEl.addEventListener !== 'function' ||
        !pts || pts.length < 2) {
      return function () {};
    }
    function attr(name) {
      try { return chartEl.getAttribute ? chartEl.getAttribute(name) : null; } catch (_) { return null; }
    }
    var n = pts.length;
    var W = Number(attr('data-ep-w')) || 720;
    var H = Number(attr('data-ep-h')) || 260;
    var plot = String(attr('data-ep-plot') || '').trim().split(/\s+/).map(Number);
    var L = (plot.length === 4 && isFinite(plot[0])) ? plot[0] : 54;
    var R = (plot.length === 4 && isFinite(plot[1])) ? plot[1] : 16;
    var T = (plot.length === 4 && isFinite(plot[2])) ? plot[2] : 18;
    var B = (plot.length === 4 && isFinite(plot[3])) ? plot[3] : 30;
    var km = Number(totalKm) > 0 ? Number(totalKm) : 0;
    var fmtKm = (typeof opts.formatKm === 'function') ? opts.formatKm
      : function (k) { return (Number(k) || 0).toFixed(1) + ' km'; };
    var fmtElev = (typeof opts.formatElev === 'function') ? opts.formatElev
      : function (m) { return Math.round(m) + ' m'; };

    var minE = Infinity, maxE = -Infinity;
    for (var i = 0; i < n; i++) {
      var ev = Number(pts[i] && pts[i].elev);
      if (!isFinite(ev)) continue;
      if (ev < minE) minE = ev;
      if (ev > maxE) maxE = ev;
    }
    if (!isFinite(minE) || !isFinite(maxE)) return function () {};
    var range = (maxE - minE) || 1;
    var xOf = function (j) { return L + (j / (n - 1)) * (W - L - R); };
    var yOf = function (v) { return T + (H - T - B) * (1 - ((v - minE) / range)); };

    var lineEl = chartEl.querySelector ? chartEl.querySelector('.ep-dt-cursor-line') : null;
    var dotEl = chartEl.querySelector ? chartEl.querySelector('.ep-dt-cursor-dot') : null;
    var tipEl = chartEl.querySelector ? chartEl.querySelector('.ep-dt-tip') : null;
    var kmEl = chartEl.querySelector ? chartEl.querySelector('[data-ep-dt-km]') : null;
    var elevEl = chartEl.querySelector ? chartEl.querySelector('[data-ep-dt-elev]') : null;

    function indexAt(clientX) {
      var rect = (typeof chartEl.getBoundingClientRect === 'function')
        ? chartEl.getBoundingClientRect() : { left: 0, width: W };
      var width = Number(rect.width) || W;
      var left = Number(rect.left) || 0;
      // client px → the SVG's own user units (the CSS keeps the viewBox's
      // aspect ratio, so the x scale is the box width over W).
      var svgX = ((Number(clientX) || 0) - left) * (W / width);
      var frac = (svgX - L) / ((W - L - R) || 1);
      return Math.round(Math.max(0, Math.min(1, frac)) * (n - 1));
    }

    var cur = 0;
    function update(idx) {
      cur = Math.max(0, Math.min(n - 1, Math.round(Number(idx) || 0)));
      var x = xOf(cur), y = yOf(Number(pts[cur].elev));
      if (lineEl) {
        lineEl.setAttribute('x1', x.toFixed(1));
        lineEl.setAttribute('x2', x.toFixed(1));
        lineEl.setAttribute('y1', String(T));
        lineEl.setAttribute('y2', String(H - B));
      }
      if (dotEl) {
        dotEl.setAttribute('cx', x.toFixed(1));
        dotEl.setAttribute('cy', y.toFixed(1));
      }
      var atKm = km > 0 ? (cur / (n - 1)) * km : null;
      if (kmEl) kmEl.textContent = (atKm != null) ? fmtKm(atKm) : '';
      if (elevEl) elevEl.textContent = ' · ' + fmtElev(pts[cur].elev);
      if (tipEl) {
        if (tipEl.classList) tipEl.classList.add('show');
        if (tipEl.style) tipEl.style.left = Math.max(6, Math.min(94, (x / W) * 100)).toFixed(2) + '%';
      }
      if (chartEl.setAttribute) {
        chartEl.setAttribute('aria-valuenow', String(Math.round((cur / (n - 1)) * 100)));
        chartEl.setAttribute('aria-valuetext',
          (atKm != null ? fmtKm(atKm) + ', ' : '') + fmtElev(pts[cur].elev));
      }
      if (typeof opts.onScrub === 'function') opts.onScrub(cur, cur / (n - 1));
    }

    var dragging = false;
    function onDown(e) {
      dragging = true;
      update(indexAt(e && e.clientX));
      try {
        if (typeof chartEl.setPointerCapture === 'function' && e && e.pointerId != null) {
          chartEl.setPointerCapture(e.pointerId);
        }
      } catch (_) { /* capture is an optimisation, not the contract */ }
      if (chartEl.classList) chartEl.classList.add('ep-scrubbing');
      if (e && e.preventDefault) e.preventDefault();
    }
    function onMove(e) {
      // Hover updates on mouse; touch updates only while dragging.
      if (!dragging && !(e && e.pointerType === 'mouse')) return;
      update(indexAt(e && e.clientX));
    }
    function onUp() {
      dragging = false;
      if (chartEl.classList) chartEl.classList.remove('ep-scrubbing');
    }
    function onKey(e) {
      var d = 0;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') d = 1;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') d = -1;
      else if (e.key === 'PageUp') d = 5;
      else if (e.key === 'PageDown') d = -5;
      else if (e.key === 'Home') { update(0); if (e.preventDefault) e.preventDefault(); return; }
      else if (e.key === 'End') { update(n - 1); if (e.preventDefault) e.preventDefault(); return; }
      else return;
      update(cur + d);
      if (e.preventDefault) e.preventDefault();
    }

    chartEl.addEventListener('pointerdown', onDown);
    chartEl.addEventListener('pointermove', onMove);
    chartEl.addEventListener('pointerup', onUp);
    chartEl.addEventListener('pointercancel', onUp);
    chartEl.addEventListener('keydown', onKey);

    // A live GPS fix puts the cursor where the walker is, exactly as the
    // card's scrubber does; no fix → the trailhead.
    var startIdx = 0;
    if (opts.initialKm != null && km > 0) {
      startIdx = Math.round(
        Math.max(0, Math.min(1, Number(opts.initialKm) / km)) * (n - 1)
      );
    }
    update(startIdx);

    return function detach() {
      chartEl.removeEventListener('pointerdown', onDown);
      chartEl.removeEventListener('pointermove', onMove);
      chartEl.removeEventListener('pointerup', onUp);
      chartEl.removeEventListener('pointercancel', onUp);
      chartEl.removeEventListener('keydown', onKey);
    };
  }

  /**
   * Where along this route the walker currently is, in km — the ONE reader the
   * elevation surfaces use to start their cursor at the live GPS fix. Returns
   * null when there is no fix, no trail recorder, or a route that carries no
   * geometry; callers then default to the trailhead rather than inventing a
   * position.
   */
  function gpsCursorKm(route) {
    try {
      if (typeof window === 'undefined' || !window.GpsTrail ||
          typeof window.GpsTrail.positionAlongRouteKm !== 'function' ||
          typeof window.GpsTrail.getFixes !== 'function') return null;
      var coords = route && route.routeFeature && route.routeFeature.geometry
        && route.routeFeature.geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) return null;
      var pts = [];
      for (var i = 0; i < coords.length; i++) {
        var c = coords[i];
        if (c && typeof c[1] === 'number' && typeof c[0] === 'number') {
          pts.push({ lat: c[1], lon: c[0] });
        }
      }
      if (pts.length < 2) return null;
      var km = Number(window.GpsTrail.positionAlongRouteKm(window.GpsTrail.getFixes(), pts));
      return isFinite(km) && km > 0 ? km : null;
    } catch (_) { return null; }
  }

  /** Open the full profile in the shared modal. Returns false (and does
   *  nothing) when the series or the modal seam is missing. */
  function openProfileDialog(opts) {
    opts = opts || {};
    if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
    var pts = opts.pts || [];
    // A phone-sized dialog is BUILT narrow instead of shrunk (see
    // buildProfileDetail): the chart is drawn at 380 units so its axis labels
    // stay legible when the body is ~300px wide.
    var narrow = false;
    try {
      narrow = typeof window.innerWidth === 'number' && window.innerWidth < 620;
    } catch (_) { narrow = false; }
    var bodyHtml = buildProfileDetail(pts, opts.totalKm, Object.assign({}, opts, { narrow: narrow }));
    if (!bodyHtml) return false;
    var overlay = null;
    try {
      overlay = window.globalShowSharedModal({
        id: 'ep-profile-detail',
        icon: opts.icon || '⛰️',
        title: opts.title || _epT('widget.elevation.detailTitle', 'Elevation profile'),
        bodyHtml: bodyHtml
      });
    } catch (_) { return false; }
    // Scrub the dialog itself: the same series and the same readout, mapped
    // through the dialog's own plot area.
    try {
      var chartEl = (overlay && overlay.querySelector) ? overlay.querySelector('.ep-dt-chart') : null;
      if (chartEl && typeof chartEl.addEventListener === 'function') {
        chartEl.__epScrubDetach = attachProfileScrubber(chartEl, pts, opts.totalKm, {
          initialKm: opts.initialKm,
          formatKm: opts.formatKm,
          formatElev: opts.formatElev
        });
      }
    } catch (_) { /* scrubbing is progressive enhancement */ }
    return true;
  }

  // ── Which route does an elevation surface describe? ──────────────────────
  //
  // ONE rule for the two elevation surfaces (the dashboard/AT card and the AT
  // inspector panel). Resolving the SAVED-ROUTE LIBRARY was not enough: an
  // Active Trip built in the designer — calculated or manual — keeps its route
  // INLINE on the draft (`draft.route`), so with no `routeId` to look up the
  // cards fell through to "the first saved route" and drew a route the trip was
  // never on (user report: "in the active trip I see this widget showing some
  // elevation profile, but it is not showing the one related to the active
  // trip").
  //
  // Order:
  //   1. an explicitly handed route (`props.route`) — the caller resolved it;
  //   2. ACTIVE TRIP (`props.activeTripSummary`, the same flag MapWidget and
  //      JournalWidget branch on) → `window.globalGetActiveTripRoute()`, the
  //      assembler every other AT surface reads: the designer's inline route,
  //      else the associated saved route, else the trip's own itinerary. The
  //      stats come from the shared RouteUiHelpers.computeRouteStats, so the
  //      distance this chart is scaled by is the one the Trip Route card
  //      states;
  //   3. the associated saved route (`props.routeId` / `draft.routeId`);
  //   4. the most recent saved route — the dashboard card is a gallery preview
  //      there, and only there.
  //
  // Never fabricates: an Active Trip with nothing placed answers null so the
  // card can say so instead of borrowing a route.

  /** The raw draft a caller may hand in either place. */
  function _readDraft(props, opts) {
    if (props && props.draft && typeof props.draft === 'object') return props.draft;
    if (opts && opts.draft && typeof opts.draft === 'object') return opts.draft;
    return null;
  }

  /** The Active Trip's own route, shaped like a saved route so the profile code
   *  downstream cannot tell the two apart. */
  function _activeTripRoute(draft) {
    var data = null;
    try {
      if (typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
        data = window.globalGetActiveTripRoute();
      }
    } catch (_) { data = null; }
    if (!data || !Array.isArray(data.waypoints) || !data.waypoints.length) return null;
    var stats = null;
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (RH && typeof RH.computeRouteStats === 'function') stats = RH.computeRouteStats(data);
    } catch (_) { stats = null; }
    var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
    return {
      id: data.routeId || null,
      inline: !data.routeId,
      // The trip record's own default name is 'Trip route' (RouteUiHelpers
      // .buildTripRoute), so a trip whose chain exists without a persisted
      // record reads the same here instead of an empty title.
      name: data.routeName || (draft && (draft.tripName || draft.name)) || 'Trip route',
      activity: (draft && draft.activity) || '',
      transportMode: data.transportMode || null,
      routeFeature: data.routeFeature || null,
      gpx: data.gpx || null,
      waypoints: data.waypoints,
      // computeRouteStats measures the chain when the record carries no stored
      // distance — the same number the Trip Route card shows for the same trip.
      distance: stats ? num(stats.dist) : null,
      ascent: stats ? num(stats.ascent) : null,
      descent: stats ? num(stats.descent) : null,
      duration: stats ? num(stats.duration) : null
    };
  }

  /** The saved-route library: the associated route, else the most recent one. */
  function _libraryRoute(routeId, routes) {
    var list = Array.isArray(routes) ? routes : [];
    var id = routeId || null;
    if (id) {
      try {
        var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
        if (RH && typeof RH.findSavedRoute === 'function') {
          var found = RH.findSavedRoute(id);
          if (found) return found;
        }
      } catch (_) { /* fall through to the local scan */ }
      for (var i = 0; i < list.length; i++) {
        if (list[i] && (list[i].id === id || list[i]._id === id)) return list[i];
      }
      return null;
    }
    return list.length ? list[0] : null;
  }

  function resolveRoute(props, opts) {
    var p = (props && typeof props === 'object') ? props : {};
    var o = (opts && typeof opts === 'object') ? opts : {};
    var draft = _readDraft(p, o);
    // 1) Handed one explicitly.
    if (p.route && typeof p.route === 'object'
        && (p.route.routeFeature || (Array.isArray(p.route.waypoints) && p.route.waypoints.length))) {
      return p.route;
    }
    // 2) The Active Trip's own route — and nothing else. A trip that has not
    //    placed a point has no route to describe.
    if (p.activeTripSummary === true) return _activeTripRoute(draft);
    // 3) / 4) The saved-route library.
    return _libraryRoute(p.routeId || (draft && draft.routeId) || null, o.routes);
  }

  var ElevationProfile = {
    // Which route this surface is about (see resolveRoute above).
    resolveRoute: resolveRoute,
    extractPoints: extractPoints,
    computeAscentDescent: computeAscentDescent,
    sampleBars: sampleBars,
    // Stops placed on the profile (identify the stop at an elevation point)
    stopsAlongRoute: stopsAlongRoute,
    nearestStop: nearestStop,
    // (No nearest-vertex helper here: which vertex a stop sits on is
    // RouteUiHelpers.routeStopPositions' answer, shared with the map pins. A
    // private projection copy is how the two surfaces drift apart.)
    // PR-TF.1 scrubber surface
    computeSegments: computeSegments,
    remainingGainLoss: remainingGainLoss,
    nextSteepSegment: nextSteepSegment,
    avgAbsGrade: avgAbsGrade,
    scrubberGeometry: scrubberGeometry,
    buildScrubChart: buildScrubChart,
    attachScrubber: attachScrubber,
    // Smoothing + the full-size profile dialog (tap the card's chart).
    smoothPath: smoothPath,
    buildProfileDetail: buildProfileDetail,
    attachProfileScrubber: attachProfileScrubber,
    openProfileDialog: openProfileDialog,
    gpsCursorKm: gpsCursorKm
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
