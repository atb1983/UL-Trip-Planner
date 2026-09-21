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
    var W = opts.width || 300, H = opts.height || 64;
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
      update(pointerX(e));
      if (tipEl) tipEl.classList.add('show');
      if (chartEl.classList) chartEl.classList.add('ep-scrubbing');
      if (e && e.preventDefault) e.preventDefault();
    }
    function onMove(e) { if (dragging) update(pointerX(e)); }
    function onUp() {
      dragging = false;
      if (tipEl) tipEl.classList.remove('show');
      if (chartEl.classList) chartEl.classList.remove('ep-scrubbing');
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
      else return;
      update(Math.max(0, Math.min(pts.length - 1, step + d)));
      if (e.preventDefault) e.preventDefault();
    }

    chartEl.addEventListener('pointerdown', onDown);
    chartEl.addEventListener('pointermove', onMove);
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
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      }
      chartEl.removeEventListener('keydown', onKey);
    };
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

    var path = '', area = '';
    for (var j = 0; j < pts.length; j++) {
      var px = geo.xOf(j).toFixed(1), py = geo.yOf(j).toFixed(1);
      path += (j === 0 ? 'M' : 'L') + px + ',' + py;
    }
    area = path + ' L' + (w - 5).toFixed(1) + ',' + (h - 5).toFixed(1) + ' L5,' + (h - 5).toFixed(1) + ' Z';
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
        + '<path class="ep-spark-line" d="' + path + '" fill="none" stroke="rgba(6,182,212,0.9)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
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
      + '</div>'
    + '</div>';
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
    attachScrubber: attachScrubber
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
