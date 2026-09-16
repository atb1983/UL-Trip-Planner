/**
 * js/route-exporter.mjs — shared guided route exporter.
 * ============================================================================
 * Single source of truth for exporting a saved route in the formats users
 * actually want (user request): one dialog shows a SUMMARY of what will be
 * exported (name, activity, waypoints, distance, duration, ascent) plus a
 * FORMAT picker (GPX · KML · KMZ · PDF · JPG).
 *
 * Keeps the same posture as js/route-importer.mjs: no `import`/`export`
 * statements (the build pipeline serves it as a plain module script), and it
 * attaches `window.RouteExporter`. Bytes are built with the shared helpers in
 * js/route-ui-helpers.mjs (RouteUiHelpers bridge) + the map builders on
 * window.mapLeaflet (buildGpx / downloadTextFile / renderPdfMapImage).
 *
 * API:
 *   RouteExporter.buildRouteSheet(route, opts)  — the route-details document
 *     ({ filename, mime, text }; opts.now pins the date for tests; null when the
 *     route has neither stops nor steps). The ONE definition of what "export
 *     route details" means, shared by every caller.
 *   RouteExporter.exportRouteSheet(route, opts) — build + download it, with the
 *     outcome toasted. Returns true when bytes were handed over.
 *   RouteExporter.start(route, opts)  — open the export dialog for a route
 *
 * Dialog: the summary names whether the route CARRIES route details — the
 *   turn-by-turn directions of a calculated route and its elevation profile
 *   (rows are textual in both states, so the answer reads before a format is
 *   picked) — plus a note naming which formats print them. The image format
 *   renders that same sheet (map + numbers + elevation profile + directions)
 *   rather than the bare map it used to export.
 *
 *   opts: { container,         // element to mount the overlay into (positioned
 *                              //   ancestor; defaults to document.body)
 *            onPdf(route),     // optional callback that performs the PDF export
 *                              //   (SavedRoutesPanel delegates to route-actions'
 *                              //   exportPdf print-window flow)
 *            onClose() }       // close callback (cleanup)
 *
 *   Returns the flow handle: { route, format, stage, render(container), close() }.
 *
 * Formats (all built locally from the route's real waypoints — nothing fake):
 *   GPX  — window.mapLeaflet.buildGpx + downloadTextFile
 *   KML  — local KML 2.2 builder (LineString + numbered Placemarks)
 *   KMZ  — minimal ZIP (STORE) wrapping the KML document
 *   PDF  — delegated to opts.onPdf (the app's existing print-window report)
 *   JPG  — the route SHEET as one image: map (mapLeaflet.renderPdfMapImage) +
 *          headline numbers + elevation profile + turn-by-turn directions,
 *          painted to a canvas and written as JPEG. Falls back to the bare map
 *          PNG when there is no sheet content or the canvas is unavailable.
 */

(function () {
  'use strict';

  var UH = (typeof window !== 'undefined' && window.RouteUiHelpers) || {};
  function _esc(s) {
    return (typeof UH.esc === 'function' ? UH.esc(s) : String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
  }
  function _t(key, fallback) {
    if (typeof UH.t === 'function') return UH.t(key, fallback);
    return fallback || key;
  }
  function _toast(msg, type) {
    if (typeof UH.toast === 'function') { UH.toast(msg, type); return; }
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      window.globalShowToast(msg, type);
    }
  }
  function _fmtDist(km) {
    if (typeof UH.fmtRouteDist === 'function') return UH.fmtRouteDist(km);
    return km == null ? '--' : (km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km');
  }
  function _fmtDur(sec) {
    if (typeof UH.fmtDuration === 'function') return UH.fmtDuration(sec);
    if (sec == null) return '--';
    var m = Math.round(sec / 60);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    return h + 'h' + (r ? ' ' + r + 'm' : '');
  }
  function _fmtElev(metres) {
    if (typeof UH.fmtRouteElev === 'function') return UH.fmtRouteElev(metres);
    return (metres != null ? '+' + Math.round(metres).toLocaleString() : '') + ' m';
  }
  function _activityLabel(route) {
    if (!route) return 'Hiking';
    var act = route.activity || 'hiking';
    if (act === 'custom' && route.customActivityName && String(route.customActivityName).trim()) {
      return String(route.customActivityName).trim();
    }
    return (UH.ACTIVITY_LABELS && UH.ACTIVITY_LABELS[act]) || 'Hiking';
  }

  // Safe removal of a transient flow overlay (mirrors route-importer).
  function _closeOverlay(f) {
    var container = f._container || (typeof document !== 'undefined' ? document.body : null);
    if (!container) return;
    var el = container.querySelector('.sr-export-overlay');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  // ── Formatters ──────────────────────────────────────────────────────
  function _buildStatsHtml(route) {
    var wps = (route && route.waypoints) || [];
    // Icons mirror the panel's detail-row emoji family (📏 ⏱️ ⛰️ 📍 🎯) so
    // the export summary reads consistently with the rest of the app.
    var stats = [
      { ico: '🏷️', label: _t('panel.savedRoutes.name', 'Name'), val: (route && route.name) || _t('panel.savedRoutes.importedRoute', 'Route') },
      { ico: '🎯', label: _t('panel.savedRoutes.activity', 'Activity'), val: _activityLabel(route) },
      { ico: '📍', label: _t('panel.savedRoutes.waypoints', 'Waypoints'), val: String(wps.length) },
      { ico: '📏', label: _t('panel.savedRoutes.distance', 'Distance'), val: _fmtDist(route && route.distance) },
      { ico: '⏱️', label: _t('panel.savedRoutes.duration', 'Duration'), val: _fmtDur(route && route.duration) },
      { ico: '⛰️', label: _t('panel.savedRoutes.ascent', 'Ascent'), val: (route && route.ascent != null ? _fmtElev(route.ascent) : '--') },
      // RT-1: the exported summary carries descent too, so a shared/printed
      // route reports the same four numbers the in-app cards do.
      { ico: '⛷️', label: _t('panel.savedRoutes.descent', 'Descent'), val: (route && typeof route.descent === 'number' && isFinite(route.descent) && route.descent > 0 ? _fmtElev(route.descent) : '--') }
    ];
    var rows = '';
    for (var i = 0; i < stats.length; i++) {
      rows += '<div class="sr-export-stat">' +
        '<span class="sr-export-stat-lbl"><span class="sr-export-stat-ico" aria-hidden="true">' + stats[i].ico + '</span>' + _esc(stats[i].label) + '</span>' +
        '<span class="sr-export-stat-val">' + _esc(stats[i].val) + '</span></div>';
    }
    return '<div class="sr-export-stats">' + rows + '</div>';
  }

  // "In this export" block (user request: say whether the route HAS route
  // details — a calculated route — and the elevation profile). Two rows, each
  // textual in both states (never colour-only), so the answer is readable
  // before the format is picked. The rows describe the ROUTE; the note says
  // which formats carry them.
  function _includeRow(kind, ico, label, value, on) {
    return '<div class="sr-export-include ' + (on ? 'is-on' : 'is-off') + '" data-include="' + kind + '">' +
      '<span class="sr-export-include-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="sr-export-include-lbl">' + _esc(label) + '</span>' +
      '<span class="sr-export-include-val">' + _esc(value) + '</span></div>';
  }
  function _buildIncludesHtml(f) {
    var d = _routeDetails(f.route);
    var stepsVal = d.hasSteps
      ? String(d.stepCount) + ' ' + _t('panel.savedRoutes.exportStepsUnit', 'steps')
      : _t('panel.savedRoutes.exportNoDirections', 'Not on this route');
    var elevVal = d.hasProfile
      ? d.profile.min + '–' + d.profile.max + ' m'
      : _t('panel.savedRoutes.exportNoElevation', 'No elevation data');
    return '<div class="sr-export-includes">' +
      '<div class="sr-export-includes-title">' + _esc(_t('panel.savedRoutes.exportIncludes', 'In this export')) + '</div>' +
      _includeRow('directions', '🧭', _t('panel.savedRoutes.turnByTurn', 'Turn-by-turn directions'), stepsVal, d.hasSteps) +
      _includeRow('elevation', '⛰️', _t('panel.savedRoutes.elevation', 'Elevation profile'), elevVal, d.hasProfile) +
      '<p class="sr-export-include-note">' + _esc(_t('panel.savedRoutes.exportIncludeNote', 'PDF and JPG print them; GPX, KML and KMZ embed them in the file.')) + '</p>' +
      '</div>';
  }

  // Format chips — GPX · KML · KMZ · PDF · JPG.
  var FORMATS = ['gpx', 'kml', 'kmz', 'pdf', 'jpg'];
  function _formatLabel(fmt) {
    return { gpx: 'GPX', kml: 'KML', kmz: 'KMZ', pdf: 'PDF', jpg: 'JPG' }[fmt] || String(fmt).toUpperCase();
  }
  function _formatIcon(fmt) {
    return { gpx: '🧭', kml: '🗺️', kmz: '🗜️', pdf: '📄', jpg: '🖼️' }[fmt] || '📎';
  }
  function _buildFormatsHtml(f) {
    var chips = '';
    for (var i = 0; i < FORMATS.length; i++) {
      var fmt = FORMATS[i];
      var disabled = (fmt === 'pdf' && typeof f._opts.onPdf !== 'function') ? ' disabled' : '';
      var on = f.format === fmt;
      chips += '<button type="button" class="sr-export-format' + (on ? ' active' : '') + disabled + '" data-export-format="' + fmt + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '"' + (disabled ? ' title="' + _esc(_t('panel.savedRoutes.exportPdfUnavailable', 'PDF not available here')) + '"' : '') + '>' +
        '<span class="sr-export-format-ico" aria-hidden="true">' + _formatIcon(fmt) + '</span>' +
        '<span class="sr-export-format-name">' + _formatLabel(fmt) + '</span>' +
        '</button>';
    }
    return '<div class="sr-export-formats" role="radiogroup" aria-label="' + _esc(_t('panel.savedRoutes.exportFormat', 'Export format')) + '">' + chips + '</div>';
  }

  // ── Overlay ─────────────────────────────────────────────────────────
  function _buildOverlayHtml(f) {
    if (!f || !f.route) return '';
    return '<div class="sr-export-overlay" role="dialog" aria-modal="true" aria-label="' + _esc(_t('panel.savedRoutes.exportRoute', 'Export route')) + '">' +
      '<div class="sr-export-card">' +
      '<div class="sr-export-card-ico" aria-hidden="true">📤</div>' +
      '<div class="sr-export-card-title">' + _esc(_t('panel.savedRoutes.exportRoute', 'Export Route')) + '</div>' +
      '<div class="sr-export-card-sub">' + _esc(_t('panel.savedRoutes.exportSummary', 'This is what will be exported:')) + '</div>' +
      _buildStatsHtml(f.route) +
      _buildIncludesHtml(f) +
      _buildFormatsHtml(f) +
      '<div class="sr-export-actions">' +
      '<button type="button" class="ul-cta ul-cta--ghost" id="sr-export-cancel">' + _esc(_t('panel.savedRoutes.cancel', 'Cancel')) + '</button>' +
      '<button type="button" class="ul-cta ul-cta--primary" id="sr-export-go">' + _esc(_t('panel.savedRoutes.export', 'Export')) + '</button>' +
      '</div>' +
      '</div></div>';
  }

  function _renderOverlay(f, container) {
    if (!container) return;
    var existing = container.querySelector('.sr-export-overlay');
    if (existing) existing.outerHTML = _buildOverlayHtml(f);
    else {
      var tmp = document.createElement('div');
      tmp.innerHTML = _buildOverlayHtml(f);
      var node = tmp.firstElementChild;
      if (node) container.appendChild(node);
    }
    _bindOverlay(f, container);
  }

  function _bindOverlay(f, container) {
    if (!container) return;
    var cancel = container.querySelector('#sr-export-cancel');
    if (cancel) cancel.addEventListener('click', function () { _closeOverlay(f); if (f._opts && typeof f._opts.onClose === 'function') f._opts.onClose(); });
    var chips = container.querySelectorAll('[data-export-format]');
    for (var c = 0; c < chips.length; c++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          if (chip.hasAttribute('disabled')) return;
          var fmt = chip.getAttribute('data-export-format');
          f.format = fmt;
          _renderOverlay(f, container);
        });
      })(chips[c]);
    }
    var goBtn = container.querySelector('#sr-export-go');
    if (goBtn) goBtn.addEventListener('click', function () { _runExport(f); });
  }

  // ── Format builders ───────────────────────────────────────────────
  function _filename(f, ext) {
    var safe = String((f.route && f.route.name) || 'route').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'route';
    return safe + '.' + ext;
  }

  function ml() { return (typeof window !== 'undefined' && window.mapLeaflet) || null; }

  // The route's REAL geometry: ORS GeoJSON LineString coordinates
  // ([lon, lat, elev]) when present, else the named waypoints. Every format
  // builder draws from this so an export carries the route the user SEES —
  // not a coarse polyline through the stops — and elevation survives a
  // re-import (F1).
  function _routeTrack(route) {
    var out = [];
    var coords = route && route.routeFeature && route.routeFeature.geometry
      && route.routeFeature.geometry.coordinates;
    if (Array.isArray(coords)) {
      for (var i = 0; i < coords.length; i++) {
        var c = coords[i];
        if (!c || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
        out.push(typeof c[2] === 'number' ? { lat: c[1], lon: c[0], elev: c[2] } : { lat: c[1], lon: c[0] });
      }
    }
    if (out.length < 2) {
      out = [];
      var wps = (route && route.waypoints) || [];
      for (var w = 0; w < wps.length; w++) {
        var wp = wps[w];
        if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
        out.push(typeof wp.elev === 'number' ? { lat: wp.lat, lon: wp.lon, elev: wp.elev } : { lat: wp.lat, lon: wp.lon });
      }
    }
    return out;
  }

  // Stamp stop labels onto the track vertex nearest each waypoint (in route
  // order) so the exported track keeps the user's stop names WITHOUT emitting
  // a second set of points that would double the route on re-import.
  // The POI type rides along as a resolved `desc` (GPX) so a water source
  // exported to a GPS device reads as "Water source", not as a bare dot.
  function _trackWithNames(track, waypoints) {
    var pts = track.slice();
    var wps = waypoints || [];
    if (!pts.length || !wps.length) return pts;
    var cursor = 0;
    for (var i = 0; i < wps.length; i++) {
      var wp = wps[i];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      var best = -1, bestD = Infinity;
      for (var j = cursor; j < pts.length; j++) {
        var dy = pts[j].lat - wp.lat, dx = pts[j].lon - wp.lon;
        var d = dy * dy + dx * dx;
        if (d < bestD) { bestD = d; best = j; }
      }
      if (best >= 0) {
        pts[best].name = String(wp.name || ('WP' + (i + 1)));
        if (wp.type) pts[best].type = wp.type;
        var desc = _pointTypeLabel(wp);
        if (desc) pts[best].desc = desc;
        cursor = best;
      }
    }
    return pts;
  }

  // POI type label for a document ('' when the waypoint has no POI type). One
  // owner: RouteUiHelpers.pointTypeLabel, so the GPX <desc>, the KML placemark
  // name and the PDF row all say the same thing.
  function _pointTypeLabel(wp) {
    return (typeof UH.pointTypeLabel === 'function') ? (UH.pointTypeLabel(wp) || '') : '';
  }

  // Normalized ORS turn-by-turn steps for the document formats. '' when the
  // route was never routed (hand-drawn chain) — never a fabricated step.
  function _routeSteps(route) {
    var segs = (route && route.routeFeature && route.routeFeature.properties
      && route.routeFeature.properties.segments) || [];
    var out = [];
    for (var s = 0; s < segs.length; s++) {
      var steps = segs[s] && segs[s].steps;
      if (!Array.isArray(steps)) continue;
      for (var i = 0; i < steps.length; i++) {
        var st = steps[i] || {};
        var instr = String(st.instruction || '').replace(/<[^>]*>/g, '').trim();
        if (!instr) continue;
        out.push({
          instruction: instr,
          distance: (typeof st.distance === 'number' && isFinite(st.distance)) ? st.distance : null,
          type: (st.type == null ? null : st.type)
        });
      }
    }
    return out;
  }

  /** What a route carries beyond its stops — the "route details" a user gets
   *  from a calculated route, in the two forms an export can print:
   *  turn-by-turn directions (ORS steps) and an elevation profile. One
   *  descriptor for the dialog copy and the image export, so the dialog can
   *  never promise a section the file will not have. */
  function _routeDetails(route) {
    var steps = _routeSteps(route);
    var profile = (typeof UH.routeElevationProfile === 'function')
      ? UH.routeElevationProfile(route) : null;
    return {
      steps: steps,
      hasSteps: steps.length > 0,
      stepCount: steps.length,
      profile: profile,
      hasProfile: !!(profile && profile.points && profile.points.length >= 2)
    };
  }

  // ── Route sheet: the Route Details document ────────────────────────
  // ONE builder for the turn-by-turn document, exposed on this shared surface
  // (user request: the Route Details page exports its details, and the method
  // is shareable). It lives HERE rather than inside the panel that first needed
  // it so every caller holding a route object — the Map panel's Route Details
  // page, Saved Routes, the Active Trip view — writes the same sheet from the
  // same code. Numbers come from the shared stats aggregator
  // (RouteUiHelpers.computeRouteStats), the steps from the normalizer the GPX
  // export already uses, and the copy from the dictionary, so an exported sheet
  // and the screen it came from cannot disagree.
  var SHEET_CREATOR = 'UL Trip Planner';   // same creator string the GPX carries

  function _stats(route) {
    if (typeof UH.computeRouteStats === 'function') return UH.computeRouteStats(route);
    // Minimal fallback for a host that has not loaded the helpers: the route's
    // own numbers, and nothing fabricated.
    return {
      dist: (route && typeof route.distance === 'number' && isFinite(route.distance)) ? route.distance : null,
      ascent: (route && typeof route.ascent === 'number' && isFinite(route.ascent)) ? route.ascent : null,
      descent: (route && typeof route.descent === 'number' && isFinite(route.descent)) ? route.descent : null,
      duration: (route && typeof route.duration === 'number' && isFinite(route.duration)) ? route.duration : null,
      count: ((route && route.waypoints) || []).length
    };
  }

  /** '800 m' / '1.2 km' for a step's distance in METRES. */
  function _fmtStepDist(metres) {
    if (typeof metres !== 'number' || !isFinite(metres) || metres < 0) return '';
    return _fmtDist(metres / 1000);
  }

  /** Elevation with the direction it happened in — descent reads "-310 m",
   *  never the "+310 m" the ascent formatter would print. */
  function _fmtElevSigned(metres, downhill) {
    var v = _fmtElev(metres);
    if (!downhill) return v;
    return (v.charAt(0) === '+' ? '-' + v.slice(1) : v);
  }

  /** ISO day (YYYY-MM-DD): sortable and unambiguous in every locale a shared
   *  sheet may be read in. `opts.now` (Date or ms) makes it testable. */
  function _sheetDate(now) {
    var d = (now instanceof Date) ? now : new Date(now == null ? Date.now() : now);
    if (!d || isNaN(d.getTime())) return '';
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }

  function _transportLabel(mode) {
    if (!mode) return '';
    return (UH.TRANSPORT_LABELS && UH.TRANSPORT_LABELS[mode]) || '';
  }

  /** One stop line: "2. Camp Spring (Water source) — 40.50110, -3.50220".
   *  An unnamed stop shows its coordinates, so the line is never empty. */
  function _sheetStopLine(wp, index) {
    var name = String((wp && wp.name) || '').trim();
    var type = _pointTypeLabel(wp);
    var coords = '';
    if (wp && typeof wp.lat === 'number' && typeof wp.lon === 'number') {
      coords = wp.lat.toFixed(5) + ', ' + wp.lon.toFixed(5);
    }
    var head = String(index) + '. ';
    if (name) head += name + (type ? ' (' + type + ')' : '');
    if (name && coords) head += ' — ';
    return head + coords;
  }

  /**
   * Build the route sheet (pure — no download, no toast). Returns
   * { filename, mime, text } and is the ONE definition of what "route details"
   * exports: header (name · activity · transport · date), summary (distance,
   * duration, ascent, descent, stops), the stops with their coordinates, every
   * ORS turn-by-turn step, and the creator line.
   * opts: { now } — injectable clock (defaults to today).
   * Returns null when the route carries neither stops nor steps — there is
   * nothing honest to write down, and an empty sheet is worse than no file
   * (same posture as buildGpx returning null for an empty route).
   */
  function buildRouteSheet(route, opts) {
    opts = opts || {};
    route = route || {};
    var stats = _stats(route);
    var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
    var steps = _routeSteps(route);
    if (!wps.length && !steps.length) return null;
    var lines = [];

    lines.push(String(route.name || '').trim() || _t('panel.savedRoutes.importedRoute', 'Route'));
    var meta = [];
    var activity = _activityLabel(route);
    if (activity) meta.push(activity);
    var transport = _transportLabel(route.transportMode);
    // The activity word is usually the same thing (hiking / Foot-hiking) — only
    // name the transport when it adds information.
    if (transport && transport !== activity) meta.push(transport);
    if (meta.length) lines.push(meta.join(' · '));
    var stamp = _sheetDate(opts.now);
    if (stamp) lines.push(stamp);

    lines.push('');
    lines.push(_t('routeSheet.summary', 'Summary').toUpperCase());
    lines.push(_t('panel.savedRoutes.distance', 'Distance') + ': ' + _fmtDist(stats.dist));
    var est = (typeof UH.routeStatsAreEstimated === 'function' && UH.routeStatsAreEstimated(route))
      ? ' (' + _t('panel.savedRoutes.estimated', 'est.') + ')' : '';
    lines.push(_t('panel.savedRoutes.duration', 'Duration') + ': ' + _fmtDur(stats.duration) + est);
    if (stats.ascent != null) lines.push(_t('panel.savedRoutes.ascent', 'Ascent') + ': ' + _fmtElevSigned(stats.ascent, false));
    if (stats.descent != null) lines.push(_t('panel.savedRoutes.descent', 'Descent') + ': ' + _fmtElevSigned(stats.descent, true));
    lines.push(_t('routeSheet.stops', 'Stops') + ': ' + wps.length);

    if (wps.length) {
      lines.push('');
      lines.push(_t('panel.map.tabStops', 'Stops').toUpperCase());
      for (var i = 0; i < wps.length; i++) lines.push(_sheetStopLine(wps[i], i + 1));
    }
    if (steps.length) {
      lines.push('');
      lines.push(_t('routeSheet.directions', 'Directions').toUpperCase());
      for (var s = 0; s < steps.length; s++) {
        var dist = _fmtStepDist(steps[s].distance);
        lines.push((s + 1) + '. ' + steps[s].instruction + (dist ? ' — ' + dist : ''));
      }
    }

    lines.push('');
    lines.push(SHEET_CREATOR);
    return {
      filename: _filename({ route: route }, 'txt'),
      mime: 'text/plain;charset=utf-8',
      text: lines.join('\n') + '\n'
    };
  }

  /** Build the sheet and hand it to the user as a download. The shared map
   *  downloader when the host has one (ONE download implementation for maps,
   *  routes and sheets), else the local Blob path. Toasts the outcome — the
   *  caller only has to say WHEN, not what. Returns true when bytes were
   *  handed over. */
  function exportRouteSheet(route, opts) {
    var sheet = buildRouteSheet(route, opts);
    if (!sheet || !sheet.text) {
      _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn');
      return false;
    }
    var ok = false;
    var m = ml();
    if (m && typeof m.downloadTextFile === 'function') {
      try {
        m.downloadTextFile({ filename: sheet.filename, text: sheet.text, mime: sheet.mime });
        ok = true;
      } catch (_) { ok = false; }
    }
    if (!ok) ok = _downloadBlob(sheet.filename, sheet.text, sheet.mime);
    if (ok) _toast('📤 ' + _t('routeSheet.exported', 'Route details exported'), 'success');
    else _toast(_t('routeSheet.failed', 'Could not export the route details'), 'warn');
    return ok;
  }

  // ── Image sheet: the route page as one picture ──────────────────────
  // The image export used to be the map alone, which left out what most users
  // export a route FOR (user request: the PDF/image carry the calculated
  // route's details + the elevation profile). It now renders the same sheet the
  // text/PDF export prints — map, headline numbers, elevation profile,
  // turn-by-turn directions, creator line — onto one canvas.
  var SHEET = {
    width: 1000,   // px — readable at 100% and in a chat window
    pad: 48,
    mapH: 400,
    dirLine: 26    // one wrapped directions line
  };

  /**
   * The image export's CONTENT (pure — no canvas, no download). Same posture as
   * buildRouteSheet: the ONE definition of what the picture contains, so it can
   * be asserted without a browser and cannot drift from the file.
   * opts: { now, maxDirections (default 60), width }
   * Returns null when the route carries neither stops nor steps.
   */
  function buildImageSheet(route, opts) {
    opts = opts || {};
    route = route || {};
    var details = _routeDetails(route);
    var wps = Array.isArray(route.waypoints) ? route.waypoints : [];
    if (!wps.length && !details.hasSteps) return null;
    var width = (typeof opts.width === 'number' && opts.width > 0)
      ? Math.round(opts.width) : SHEET.width;
    var maxSteps = (typeof opts.maxDirections === 'number' && opts.maxDirections > 0)
      ? Math.floor(opts.maxDirections) : 60;
    var stats = _stats(route);
    var profile = null;
    if (details.hasProfile && details.profile.distance > 0) {
      var pts = details.profile.points;
      var series = [];
      for (var i = 0; i < pts.length; i++) {
        series.push({ x: pts[i].dist / details.profile.distance, elev: pts[i].elev });
      }
      profile = {
        source: details.profile.source,
        min: details.profile.min,
        max: details.profile.max,
        distance: details.profile.distance,
        points: series
      };
    }
    var directions = [];
    for (var s = 0; s < details.steps.length && s < maxSteps; s++) {
      directions.push({
        n: s + 1,
        text: details.steps[s].instruction,
        dist: _fmtStepDist(details.steps[s].distance)
      });
    }
    var meta = [];
    var activity = _activityLabel(route);
    if (activity) meta.push(activity);
    var transport = _transportLabel(route.transportMode);
    if (transport && transport !== activity) meta.push(transport);
    var stamp = _sheetDate(opts.now);
    if (stamp) meta.push(stamp);
    var est = (typeof UH.routeStatsAreEstimated === 'function' && UH.routeStatsAreEstimated(route))
      ? ' (' + _t('panel.savedRoutes.estimated', 'est.') + ')' : '';
    var statRows = [
      { label: _t('panel.savedRoutes.distance', 'Distance'), value: _fmtDist(stats.dist) },
      { label: _t('panel.savedRoutes.duration', 'Duration'), value: _fmtDur(stats.duration) + est },
      { label: _t('panel.savedRoutes.ascent', 'Ascent'), value: stats.ascent != null ? _fmtElevSigned(stats.ascent, false) : '--' },
      { label: _t('panel.savedRoutes.descent', 'Descent'), value: stats.descent != null ? _fmtElevSigned(stats.descent, true) : '--' },
      { label: _t('panel.savedRoutes.waypoints', 'Waypoints'), value: String(wps.length) }
    ];
    return {
      filename: _filename({ route: route }, 'jpg'),
      width: width,
      title: String(route.name || '').trim() || _t('panel.savedRoutes.importedRoute', 'Route'),
      meta: meta.join(' · '),
      stats: statRows,
      profile: profile,
      directions: directions,
      truncated: Math.max(0, details.steps.length - maxSteps),
      truncatedLabel: '+' + Math.max(0, details.steps.length - maxSteps) + ' '
        + _t('panel.savedRoutes.exportMoreSteps', 'more steps'),
      creator: SHEET_CREATOR,
      date: stamp
    };
  }

  function _canvasFont(weight, size) {
    return weight + ' ' + size + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  }

  /** Greedy word wrap against a real measuring context. */
  function _wrapCanvasText(ctx, text, maxW) {
    var words = String(text == null ? '' : text).split(/\s+/);
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var word = words[i];
      if (!word) continue;
      var next = cur ? cur + ' ' + word : word;
      if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = word; }
      else cur = next;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  /**
   * Paint an image sheet onto a canvas. Exposed for tests (the layout is only
   * checkable by driving the real painter with a stub 2D context). Sizes the
   * canvas itself from the measured content, so no section is cut off and no
   * blank tail ships. Returns true when a sheet was drawn.
   */
  function _paintImageSheet(plan, mapImage, canvas) {
    if (!plan || !canvas || typeof canvas.getContext !== 'function') return false;
    var ctx = canvas.getContext('2d');
    if (!ctx) return false;
    var W = plan.width || SHEET.width, pad = SHEET.pad, contentW = W - pad * 2;
    var mapH = mapImage ? SHEET.mapH : 0;
    var distColW = 120;
    // Measure the directions first — their wrapped line count decides the height.
    var lines = [];
    ctx.font = _canvasFont('400', 17);
    for (var i = 0; i < plan.directions.length; i++) {
      var d = plan.directions[i];
      var wrapped = _wrapCanvasText(ctx, d.text, contentW - distColW - 16);
      for (var l = 0; l < wrapped.length; l++) {
        lines.push({
          text: (l === 0 ? d.n + '. ' + wrapped[l] : '     ' + wrapped[l]),
          dist: l === 0 ? d.dist : ''
        });
      }
    }
    if (plan.truncated > 0) lines.push({ text: plan.truncatedLabel, dist: '' });

    // ── Layout (one pass; drawing reuses it) ──
    var y = mapH + 40;
    var layout = { mapH: mapH };
    layout.titleY = y + 30; y = layout.titleY + 18;
    layout.metaY = plan.meta ? y + 16 : 0;
    if (plan.meta) y = layout.metaY + 10;
    layout.statsY = y + 26; y = layout.statsY + 22;
    layout.ruleY = y + 8;
    if (plan.profile) {
      layout.elevTitleY = layout.ruleY + 44;
      layout.profileBox = { x: pad, y: layout.elevTitleY + 18, w: contentW, h: 190 };
      y = layout.profileBox.y + layout.profileBox.h + 34;
    }
    if (lines.length) {
      layout.dirTitleY = plan.profile ? y + 14 : layout.ruleY + 44;
      layout.dirY = layout.dirTitleY + 26;
      y = layout.dirY + lines.length * SHEET.dirLine;
    }
    layout.footY = y + 26;
    layout.height = layout.footY + 40;

    // Sizing the canvas resets the context, so every style below is set after it.
    canvas.width = W;
    canvas.height = Math.round(layout.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, canvas.height);
    if (mapImage) {
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(0, 0, W, mapH);
      var iw = mapImage.naturalWidth || mapImage.width || 0;
      var ih = mapImage.naturalHeight || mapImage.height || 0;
      if (iw > 0 && ih > 0) {
        var scale = Math.min(W / iw, mapH / ih);
        var dw = iw * scale, dh = ih * scale;
        try { ctx.drawImage(mapImage, (W - dw) / 2, (mapH - dh) / 2, dw, dh); } catch (_) { /* band stays neutral */ }
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#0f172a';
    ctx.font = _canvasFont('800', 34);
    ctx.fillText(plan.title, pad, layout.titleY);
    if (plan.meta) {
      ctx.fillStyle = '#64748b';
      ctx.font = _canvasFont('400', 16);
      ctx.fillText(plan.meta, pad, layout.metaY);
    }
    var cols = plan.stats.length || 1;
    var colW = contentW / cols;
    for (var s = 0; s < plan.stats.length; s++) {
      var sx = pad + s * colW;
      ctx.fillStyle = '#64748b';
      ctx.font = _canvasFont('700', 11);
      ctx.fillText(String(plan.stats[s].label).toUpperCase(), sx, layout.statsY - 24);
      ctx.fillStyle = '#0f172a';
      ctx.font = _canvasFont('800', 24);
      ctx.fillText(String(plan.stats[s].value), sx, layout.statsY);
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, layout.ruleY);
    ctx.lineTo(W - pad, layout.ruleY);
    ctx.stroke();

    if (plan.profile) {
      ctx.fillStyle = '#0f172a';
      ctx.font = _canvasFont('800', 20);
      ctx.fillText(_t('panel.savedRoutes.elevation', 'Elevation profile'), pad, layout.elevTitleY);
      ctx.fillStyle = '#64748b';
      ctx.font = _canvasFont('700', 14);
      ctx.textAlign = 'right';
      ctx.fillText(plan.profile.min + '–' + plan.profile.max + ' m', W - pad, layout.elevTitleY);
      ctx.textAlign = 'left';
      var box = layout.profileBox;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
      var innerX = box.x + 12, innerY = box.y + 26, innerW = box.w - 24, innerH = box.h - 46;
      var range = (plan.profile.max - plan.profile.min) || 1;
      var chart = [];
      for (var p = 0; p < plan.profile.points.length; p++) {
        var pt = plan.profile.points[p];
        var px = Math.max(0, Math.min(1, pt.x));
        chart.push({
          x: innerX + px * innerW,
          y: innerY + (1 - (pt.elev - plan.profile.min) / range) * innerH
        });
      }
      if (chart.length >= 2) {
        // Area first (a fresh path), then the line on top of it.
        ctx.beginPath();
        ctx.moveTo(chart[0].x, chart[0].y);
        for (var c1 = 1; c1 < chart.length; c1++) ctx.lineTo(chart[c1].x, chart[c1].y);
        ctx.lineTo(chart[chart.length - 1].x, innerY + innerH);
        ctx.lineTo(chart[0].x, innerY + innerH);
        ctx.closePath();
        ctx.fillStyle = 'rgba(6,182,212,0.16)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(chart[0].x, chart[0].y);
        for (var c2 = 1; c2 < chart.length; c2++) ctx.lineTo(chart[c2].x, chart[c2].y);
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.fillStyle = '#64748b';
      ctx.font = _canvasFont('700', 12);
      ctx.fillText(plan.profile.max + ' m', innerX, box.y + 18);
      ctx.textAlign = 'right';
      ctx.fillText(_fmtDist(plan.profile.distance), innerX + innerW, box.y + 18);
      ctx.fillText(plan.profile.min + ' m', innerX + innerW, box.y + box.h - 8);
      ctx.textAlign = 'left';
    }

    if (lines.length) {
      ctx.fillStyle = '#0f172a';
      ctx.font = _canvasFont('800', 20);
      ctx.fillText(_t('panel.savedRoutes.turnByTurn', 'Turn-by-turn directions'), pad, layout.dirTitleY);
      for (var li = 0; li < lines.length; li++) {
        var ly = layout.dirY + li * SHEET.dirLine;
        ctx.fillStyle = '#334155';
        ctx.font = _canvasFont('400', 17);
        ctx.fillText(lines[li].text, pad, ly);
        if (lines[li].dist) {
          ctx.fillStyle = '#64748b';
          ctx.font = _canvasFont('700', 15);
          ctx.textAlign = 'right';
          ctx.fillText(lines[li].dist, W - pad, ly);
          ctx.textAlign = 'left';
        }
      }
    }
    ctx.fillStyle = '#94a3b8';
    ctx.font = _canvasFont('400', 13);
    ctx.fillText(plan.creator + (plan.date ? ' · ' + plan.date : ''), pad, layout.footY);
    return true;
  }

  /** Decode the map PNG, paint the sheet onto a canvas, hand the canvas back.
   *  cb(null) on ANY failure (no canvas, undecodable image, offline) — the
   *  caller degrades instead of shipping half a page. */
  function _composeImageSheet(plan, pngDataUrl, cb) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function'
      || typeof Image === 'undefined') { cb(null); return; }
    var canvas = document.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') { cb(null); return; }
    var settled = false;
    var timer = null;
    var finish = function (out) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      cb(out);
    };
    if (typeof setTimeout === 'function') timer = setTimeout(function () { finish(null); }, 3500);
    var img = new Image();
    img.onload = function () {
      try { finish(_paintImageSheet(plan, img, canvas) ? canvas : null); }
      catch (_) { finish(null); }
    };
    img.onerror = function () { finish(null); };
    try { img.src = pngDataUrl; } catch (_) { finish(null); }
  }

  /** The map-only image, used only when there is no sheet to compose. */
  function _downloadMapPng(f, pngDataUrl) {
    if (typeof pngDataUrl !== 'string' || pngDataUrl.indexOf('data:image/png;base64,') !== 0) return false;
    try {
      return _downloadBlob(_filename(f, 'png'), _b64ToBlob(pngDataUrl.split(',')[1], 'image/png'), 'image/png');
    } catch (_) { return false; }
  }

  function _buildGpx(f) {
    var m = ml();
    if (m && typeof m.buildGpx === 'function' && typeof m.downloadTextFile === 'function') {
      var gpx = m.buildGpx({
        name: (f.route && f.route.name) || 'Route',
        waypoints: (f.route && f.route.waypoints) || [],
        track: _trackWithNames(_routeTrack(f.route), f.route && f.route.waypoints),
        steps: _routeSteps(f.route)
      });
      if (gpx) { m.downloadTextFile({ filename: _filename(f, 'gpx'), text: gpx }); return true; }
    }
    return false;
  }

  function _xmlEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function _buildKmlString(f) {
    // Draw the route's REAL geometry (F1) with per-vertex altitude, so the
    // KML/KMZ export matches the map and keeps elevation. Emitting BOTH a
    // LineString and per-waypoint Point placemarks would duplicate the
    // route on re-import (the importer appends every vertex, then every
    // point), so a geometry-bearing route exports as one clean LineString.
    var pts = _routeTrack(f.route);
    if (pts.length < 2) return '';
    var name = _xmlEsc((f.route && f.route.name) || 'Trip route');
    var hasElev = false;
    for (var e = 0; e < pts.length; e++) {
      if (typeof pts[e].elev === 'number' && isFinite(pts[e].elev)) { hasElev = true; break; }
    }
    var out = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <name>' + name + '</name>\n    <Placemark>\n      <name>' + name + '</name>\n      <LineString>\n        <tessellate>1</tessellate>\n        <altitudeMode>' + (hasElev ? 'absolute' : 'clampToGround') + '</altitudeMode>\n        <coordinates>\n';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      out += '          ' + p.lon.toFixed(6) + ',' + p.lat.toFixed(6)
        + (hasElev ? ',' + (typeof p.elev === 'number' && isFinite(p.elev) ? p.elev.toFixed(1) : '0') : '') + '\n';
    }
    out += '        </coordinates>\n      </LineString>\n    </Placemark>\n';
    // Points of interest — only the waypoints the user actually TYPED as a POI
    // (water, camp, food, …). Plain route stops stay inside the LineString, so
    // a re-import cannot grow a second copy of the route from this folder.
    var pois = [];
    var wps = (f.route && f.route.waypoints) || [];
    for (var w = 0; w < wps.length; w++) {
      var wp = wps[w];
      if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
      var label = _pointTypeLabel(wp);
      if (!label) continue;
      pois.push({ wp: wp, label: label });
    }
    if (pois.length) {
      out += '    <Folder>\n      <name>' + _xmlEsc(_t('panel.map.pois', 'Points of interest')) + '</name>\n';
      for (var p = 0; p < pois.length; p++) {
        var pw = pois[p];
        out += '      <Placemark>\n        <name>'
          + _xmlEsc((pw.wp.name ? String(pw.wp.name) + ' — ' : '') + pw.label) + '</name>\n'
          + '        <description>' + _xmlEsc(pw.label) + '</description>\n'
          + '        <Point>\n          <coordinates>'
          + pw.wp.lon.toFixed(6) + ',' + pw.wp.lat.toFixed(6) + '</coordinates>\n'
          + '        </Point>\n      </Placemark>\n';
      }
      out += '    </Folder>\n';
    }
    // Route directions: a human-readable report under the Document, so the
    // LineString stays the only GEOMETRY an importer can mistake for the route.
    var steps = _routeSteps(f.route);
    if (steps.length) {
      var report = '';
      for (var st = 0; st < steps.length; st++) {
        report += (st + 1) + '. ' + steps[st].instruction
          + (steps[st].distance != null ? ' (' + _fmtDist(steps[st].distance / 1000) + ')' : '') + '\n';
      }
      out = out.replace('  <Document>\n', '  <Document>\n    <description>'
        + _xmlEsc(_t('panel.map.routeDetails', 'Route details') + '\n' + report) + '</description>\n');
    }
    out += '  </Document>\n</kml>';
    return out;
  }

  function _downloadBlob(filename, data, mime) {
    try {
      var blob = new Blob([data], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch (_) { return false; }
  }

  function _buildKml(f) {
    var kml = _buildKmlString(f);
    if (!kml) return false;
    return _downloadBlob(_filename(f, 'kml'), kml, 'application/vnd.google-earth.kml+xml');
  }

  // Minimal ZIP (STORE, CRC-32) — enough for a KMZ consumers accept.
  function _crc32(buf) {
    var table = _crc32.table;
    if (!table) {
      table = _crc32.table = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function _strToBuf(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    var out = [], i, c;
    for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); if (c > 255) { c = 0xFFFD; } out.push(c); }
    return Uint8Array.from(out);
  }
  // Pure KMZ bytes (no download) — reused by the download action and exposed
  // for the KMZ export → import round-trip test.
  function _buildKmzBytes(f) {
    var kml = _buildKmlString(f);
    if (!kml) return null;
    try {
      var name = 'doc.kml';
      var data = _strToBuf(kml);
      var crc = _crc32(data);
      var dosTime = 0, dosDate = 0x21; // fixed 1980-01-01 ok for KMZ
      var localHeader = new Uint8Array(30);
      little(localHeader, 0, 0x04034b50);
      little(localHeader, 4, 20);         // version needed
      little(localHeader, 6, 0);          // flags (no encryption)
      little(localHeader, 8, 0);          // method: store
      little(localHeader, 10, dosTime);
      little(localHeader, 12, dosDate);
      little(localHeader, 14, crc);
      little(localHeader, 18, data.length);
      little(localHeader, 22, data.length);
      little(localHeader, 26, name.length);
      var central = new Uint8Array(46);
      little(central, 0, 0x02014b50);
      little(central, 4, 20);
      little(central, 6, 20);
      little(central, 8, 0);
      little(central, 10, 0);
      little(central, 12, dosTime);
      little(central, 14, dosDate);
      little(central, 16, crc);
      little(central, 20, data.length);
      little(central, 24, data.length);
      little(central, 28, name.length);
      little(central, 42, 0); // local header offset
      var nameBuf = _strToBuf(name);
      var eocd = new Uint8Array(22);
      little(eocd, 0, 0x06054b50);
      little(eocd, 8, 1);      // entries
      little(eocd, 10, 1);
      little(eocd, 12, central.length);
      little(eocd, 16, 30 + nameBuf.length + data.length);
      var total = new Uint8Array(30 + nameBuf.length + data.length + central.length + nameBuf.length + 22);
      total.set(localHeader, 0);
      var off = 30;
      total.set(nameBuf, off); off += nameBuf.length;
      total.set(data, off); off += data.length;
      total.set(central, off); off += central.length;
      total.set(nameBuf, off); off += nameBuf.length;
      total.set(eocd, off);
      return total;
    } catch (_) { return null; }
  }

  function _buildKmz(f) {
    var total = _buildKmzBytes(f);
    if (!total) return false;
    return _downloadBlob(_filename(f, 'kmz'), total, 'application/vnd.google-earth.kmz');
  }
  function little(u8, off, val) {
    u8[off] = val & 0xFF; u8[off + 1] = (val >>> 8) & 0xFF; u8[off + 2] = (val >>> 16) & 0xFF; u8[off + 3] = (val >>> 24) & 0xFF;
  }

  function _buildPdf(f) {
    if (f._opts && typeof f._opts.onPdf === 'function') { f._opts.onPdf(f.route); return; }
    _toast(_t('panel.savedRoutes.exportPdfUnavailable', 'PDF not available here'), 'warn');
  }

  function _buildJpg(f) {
    var m = ml();
    if (!m || typeof m.renderPdfMapImage !== 'function') { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); return false; }
    // Snapshot the REAL route geometry when available (F1), else the waypoints.
    var pts = _routeTrack(f.route);
    if (pts.length < 2) { _toast(_t('panel.savedRoutes.noWaypoints', 'No waypoints to export'), 'warn'); return false; }
    var plan = buildImageSheet(f.route, { now: f._opts && f._opts.now });
    m.renderPdfMapImage(pts, { scale: 2 }).then(function (pngDataUrl) {
      if (!pngDataUrl) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); return; }
      // No sheet content (nothing but a line): ship the bare map as a PNG rather
      // than inventing a page around it.
      if (!plan) {
        if (_downloadMapPng(f, pngDataUrl)) _toast('📤 ' + _t('panel.savedRoutes.exported', 'Route exported'), 'success');
        else _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn');
        return;
      }
      if (typeof document === 'undefined' || !document.createElement) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); return; }
      _composeImageSheet(plan, pngDataUrl, function (canvas) {
        if (!canvas) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); return; }
        try {
          var jpeg = canvas.toDataURL('image/jpeg', 0.92);
          var ok = _downloadBlob(plan.filename, _b64ToBlob(jpeg.split(',')[1], 'image/jpeg'), 'image/jpeg');
          _toast(ok ? '📤 ' + _t('panel.savedRoutes.exported', 'Route exported')
            : _t('panel.savedRoutes.mapPreview', 'Map preview not available'), ok ? 'success' : 'warn');
        } catch (_) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); }
      });
    }).catch(function () { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); });
    return true;
  }
  function _b64ToBlob(b64, mime) {
    var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function _runExport(f) {
    var ok = false;
    switch (f.format) {
      case 'gpx': ok = _buildGpx(f); break;
      case 'kml': ok = _buildKml(f); break;
      case 'kmz': ok = _buildKmz(f); break;
      case 'pdf': _buildPdf(f); return; // PDF flow owns its feedback
      case 'jpg': _buildJpg(f); return; // async
      default: break;
    }
    if (ok) _toast('📤 ' + _t('panel.savedRoutes.exported', 'Route exported'), 'success');
    else _toast(_t('panel.savedRoutes.noWaypoints', 'Nothing to export'), 'warn');
  }

  // ── Public entry ────────────────────────────────────────────────────
  function start(route, opts) {
    opts = opts || {};
    if (!route || !Array.isArray(route.waypoints)) {
      _toast(_t('panel.savedRoutes.routeUnavailable', 'This route is no longer available'), 'warn');
      return null;
    }
    var container = opts.container || (typeof document !== 'undefined' ? document.body : null);
    var f = {
      route: route,
      format: 'gpx',
      _opts: opts,
      _container: container,
      render: function (c) { if (c) this._container = c; _renderOverlay(this, this._container); },
      close: function () { _closeOverlay(this); }
    };
    _renderOverlay(f, container);
    return f;
  }

  // Pure document builders (no download side effects) — the format actions use
  // them AND they are exposed so an export → import round trip can be asserted
  // directly (same posture as mapLeaflet's exported internals).
  function buildGpxDocument(route) {
    var m = ml();
    if (!m || typeof m.buildGpx !== 'function') return null;
    return m.buildGpx({
      name: (route && route.name) || 'Route',
      waypoints: (route && route.waypoints) || [],
      track: _trackWithNames(_routeTrack(route), route && route.waypoints)
    });
  }
  function buildKmlDocument(route) { return _buildKmlString({ route: route }); }

  var RouteExporter = {
    start: start,
    buildGpxDocument: buildGpxDocument,
    buildKmlDocument: buildKmlDocument,
    buildKmzBytes: function (route) { return _buildKmzBytes({ route: route }); },
    // Route-details sheet (turn-by-turn document). `buildRouteSheet` is the
    // pure definition and `exportRouteSheet` the download — exported together
    // so any surface can produce the document (or its text) without holding a
    // copy of the format. Both take the canonical route object:
    //   { name, activity, transportMode, distance, duration, ascent, descent,
    //     waypoints: [{ lat, lon, name, pointType, … }], routeFeature }
    buildRouteSheet: buildRouteSheet,
    exportRouteSheet: exportRouteSheet,
    // Image sheet: the picture the JPG format writes (plan = pure content,
    // painter = the drawing pass, exposed so the sheet's content is testable
    // without a real canvas — same posture as mapLeaflet's exported internals).
    buildImageSheet: buildImageSheet,
    _paintImageSheet: _paintImageSheet,
    _routeTrack: _routeTrack
  };

  if (typeof window !== 'undefined') window.RouteExporter = RouteExporter;
  if (typeof module !== 'undefined' && module.exports) module.exports = RouteExporter;
})();