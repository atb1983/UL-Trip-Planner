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
 *   RouteExporter.start(route, opts)  — open the export dialog for a route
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
 *   JPG  — map snapshot via mapLeaflet.renderPdfMapImage → PNG → canvas → JPEG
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
    m.renderPdfMapImage(pts, { scale: 2 }).then(function (pngDataUrl) {
      if (!pngDataUrl || typeof document === 'undefined' || !document.createElement('canvas')) {
        _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn');
        return;
      }
      try {
        var img = new Image();
        img.onload = function () {
          try {
            var canvas = document.createElement('canvas');
            canvas.width = img.width; canvas.height = img.height;
            var ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('no ctx');
            ctx.drawImage(img, 0, 0);
            var jpeg = canvas.toDataURL('image/jpeg', 0.92);
            _downloadBlob(_filename(f, 'jpg'), _b64ToBlob(jpeg.split(',')[1], 'image/jpeg'), 'image/jpeg');
          } catch (_) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); }
        };
        img.src = pngDataUrl;
      } catch (_) { _toast(_t('panel.savedRoutes.mapPreview', 'Map preview not available'), 'warn'); }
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
    _routeTrack: _routeTrack
  };

  if (typeof window !== 'undefined') window.RouteExporter = RouteExporter;
  if (typeof module !== 'undefined' && module.exports) module.exports = RouteExporter;
})();