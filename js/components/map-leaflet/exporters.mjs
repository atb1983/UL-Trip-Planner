/**
 * exporters.mjs — mapLeaflet.js:851-918 + mapLeaflet.js:1888-2053
 * ==============
 *
 * Seam extracted from the shared map module; see the module body for the
 * original per-function documentation.
 *
 * Include contract:
 *   - Real ESM, imported by js/components/map-leaflet/index.mjs, which the
 *     shell's module block imports as '/js/components/map-leaflet/index.mjs'.
 *   - The classic host (src/components/mapLeaflet.js) runs FIRST and creates
 *     window.mapLeaflet; this module EXTENDS that object, never replaces it,
 *     so the public surface stays exactly what it was.
 *   - Load order matters: the host's inline <script> precedes the module block.
 *
 * Extracted verbatim from src/components/mapLeaflet.js (god-file split —
 * ai-validate MAX_FILE_LENGTH). Bodies are moved unchanged so the split stays
 * reviewable; only the module wrapper is new.
 */

import { mapSurface, provide } from './surface.mjs';
import { tileConfig, bboxForPoints } from './tile-cache.mjs';

/* The classic host owns the surface object; this module only extends it
   (see surface.mjs for the missing-surface + non-clobber rules). */
const surface = mapSurface();

// ─── Shared GPX export helpers (MapPanel · SavedRoutesPanel · MapView.html) ─
// Replaces 3 near-identical GPX builders (one in each consumer) with a
// single source of truth. MapView.html previously branded its export as
// "Trailflow" — unified to the app's "Trip Dialer" creator.

/** Minimal XML-escaping for GPX names. */
function _xmlEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Build a GPX 1.1 document string from a route.
 *
 * opts: {
 *   name: string,
 *   waypoints: [{lat, lon, name?, elev?, desc?}],  // fallback track
 *   track:     [{lat, lon, elev?, name?, desc?}]    // full route geometry (wins)
 *   steps:     [{instruction, distance?, type?}]     // turn-by-turn, optional
 * }
 *
 * The FULL geometry (when supplied) is written as the <trk> with per-point
 * <ele>, so export → import preserves the real route and its elevation
 * instead of a coarse polyline through the stops. Without `track` the
 * waypoints still form the track (legacy behaviour) — plus <ele> when they
 * carry elevation. Returns the GPX XML string, or null when nothing exists.
 *
 * Two enrichments keep the file a report rather than a bare line:
 *   - `desc` on a point carries its POI type label ("Water source"), so a
 *     marker survives a round-trip into a GPS device as more than a dot. The
 *     caller supplies the label (resolved once in route-ui-helpers) — this
 *     seam stays a pure formatter with no i18n dependency.
 *   - `steps` are written into a <trk><extensions> block under the `ul`
 *     namespace. Extensions are optional by design: consumers that don't know
 *     them ignore them, and the app's own directions come from the in-app
 *     route object anyway.
 */
export function buildGpx(opts) {
  var name = (opts && opts.name) || 'Trip Dialer Route';
  var wps = (opts && opts.waypoints) || [];
  var track = (opts && Array.isArray(opts.track) && opts.track.length) ? opts.track : null;
  if (!wps.length && !track) return null;
  var pts = track || wps;
  var steps = (opts && Array.isArray(opts.steps)) ? opts.steps : [];
  // A STOP is not a VERTEX. The app's waypoints are named stops (start, water,
  // camp, a break) and the track is the line between them, so they are written
  // as two different GPX things: `<wpt>` for stops, `<trkpt>` for geometry.
  // Before this, waypoints went out AS trkpt — and were dropped entirely
  // whenever a track existed — so exporting a route that had both a stop list
  // and a calculated route, then importing it again, turned every stop into
  // one more line sample (or lost it). `js/gpx.mjs` already separates the two
  // (`stops` / `track`); the writer was the half that did not.
  //
  // `derived` is the legacy shape: no calculated geometry yet, so the waypoints
  // ARE the line. Their vertices then carry elevation only — their name/desc
  // are already on the `<wpt>` directly above, and writing both would make the
  // re-import count every stop twice.
  var derived = !track;
  var gpx = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<gpx version="1.1" creator="Trip Dialer" xmlns="http://www.topografix.com/GPX/1/1"'
    + ' xmlns:ul="https://tripdialed.app/gpx/1">\n'
    // The route's own name in the document metadata, so a tool that lists files
    // by metadata shows the name the user gave the route, not the filename.
    + '  <metadata>\n    <name>' + _xmlEsc(name) + '</name>\n  </metadata>\n';
  // ── Stops ────────────────────────────────────────────────────────────────
  for (var w = 0; w < wps.length; w++) {
    var stop = wps[w];
    if (!stop || typeof stop.lat !== 'number' || typeof stop.lon !== 'number') continue;
    var sEle = (typeof stop.elev === 'number' && isFinite(stop.elev)) ? stop.elev : null;
    var sDesc = stop.desc ? String(stop.desc).trim() : '';
    // GPX has a native per-waypoint <type> for exactly this: a short
    // classification string. The app's POI type rides there so a stop comes
    // back as the same KIND of stop rather than a generic pin.
    var sType = (stop.type && stop.type !== 'waypt') ? String(stop.type).trim() : '';
    gpx += '  <wpt lat="' + stop.lat.toFixed(6) + '" lon="' + stop.lon.toFixed(6) + '">\n'
      + (sEle != null ? '    <ele>' + sEle.toFixed(1) + '</ele>\n' : '')
      + '    <name>' + _xmlEsc(stop.name || ('WP' + (w + 1))) + '</name>\n'
      + (sDesc ? '    <desc>' + _xmlEsc(sDesc) + '</desc>\n' : '')
      + (sType ? '    <type>' + _xmlEsc(sType) + '</type>\n' : '')
      + '  </wpt>\n';
  }
  // ── The line ─────────────────────────────────────────────────────────────
  gpx += '  <trk>\n    <name>' + _xmlEsc(name) + '</name>\n';
  if (steps.length) {
    gpx += '    <extensions>\n      <ul:steps>\n';
    for (var s = 0; s < steps.length; s++) {
      var step = steps[s] || {};
      var dist = (typeof step.distance === 'number' && isFinite(step.distance)) ? step.distance : null;
      gpx += '        <ul:step instruction="' + _xmlEsc(step.instruction || 'Continue') + '"'
        + (dist != null ? ' distance="' + dist.toFixed(0) + '"' : '')
        + (step.type != null ? ' type="' + _xmlEsc(step.type) + '"' : '')
        + '/>\n';
    }
    gpx += '      </ul:steps>\n    </extensions>\n';
  }
  gpx += '    <trkseg>\n';
  for (var i = 0; i < pts.length; i++) {
    var wp = pts[i];
    if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') continue;
    var ele = (typeof wp.elev === 'number' && isFinite(wp.elev)) ? wp.elev : null;
    var desc = wp.desc ? String(wp.desc).trim() : '';
    gpx += '      <trkpt lat="' + wp.lat.toFixed(6) + '" lon="' + wp.lon.toFixed(6) + '">\n'
      + (ele != null ? '        <ele>' + ele.toFixed(1) + '</ele>\n' : '')
      // Explicit geometry may stamp its own vertex labels (route-exporter does,
      // for GPS devices); the derived case must not, or every stop is written
      // twice and re-imports as both a stop and a labelled vertex.
      + ((!derived && wp.name) ? '        <name>' + _xmlEsc(wp.name) + '</name>\n' : '')
      + ((!derived && desc) ? '        <desc>' + _xmlEsc(desc) + '</desc>\n' : '')
      + '      </trkpt>\n';
  }
  gpx += '    </trkseg>\n  </trk>\n</gpx>';
  return gpx;
}

/**
 * Trigger a browser download of a string as a file (blob → anchor → click).
 * opts: { filename, text, mime } — mime defaults to 'application/gpx+xml'.
 */
export function downloadTextFile(opts) {
  var filename = (opts && opts.filename) || 'ul-trip-route.gpx';
  var text = opts && opts.text;
  // buildGpx can return null on empty waypoints — skip the download entirely
  // instead of producing an empty or "null" blob.
  if (text == null) return;
  var mime = (opts && opts.mime) || 'application/gpx+xml';
  var blob = new Blob([text], { type: mime });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
}

// ─── High-res PDF raster basemap renderer (saved-route + trip reports) ───
// Renders base tiles + a stamped route (polyline + numbered markers) onto
// an offscreen <canvas> at a print-DPI scale and resolves a PNG data-URL.
// Offline reuse is handled by the service worker (its cacheFirst serves
// cached tiles for the <img> fetches), so previously-downloaded areas
// render even offline. Zoom can be explicit (detail presets) or auto-fit.
// Resolves null on ANY failure so callers can fall back to a vector
// schematic — the export never blocks or crashes over tiles.
function _fitPdfZoom(bbox) {
  var z;
  for (z = 15; z >= 8; z--) {
    var n = Math.pow(2, z);
    var wTiles = Math.max(1, Math.ceil((bbox[3] - bbox[1]) / 360 * n));
    var hTiles = Math.max(1, Math.ceil((bbox[2] - bbox[0]) / 180 * (n / 1.4)));
    if (wTiles <= 5 && hTiles <= 4) return z;
  }
  return 10;
}

function _pdfGridFor(bbox, zoom) {
  var n = Math.pow(2, zoom);
  function latlonToTile(lat, lon) {
    var latRad = lat * Math.PI / 180;
    var x = (lon + 180) / 360 * n;
    var y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
    return { x: Math.floor(x), y: Math.floor(y) };
  }
  var sw = latlonToTile(bbox[0], bbox[1]);
  var ne = latlonToTile(bbox[2], bbox[3]);
  var minX = Math.max(0, Math.min(sw.x, ne.x));
  var maxX = Math.min(n - 1, Math.max(sw.x, ne.x));
  var minY = Math.max(0, Math.min(sw.y, ne.y));
  var maxY = Math.min(n - 1, Math.max(sw.y, ne.y));
  if (maxX < minX || maxY < minY) return null;
  var tiles = [];
  for (var x = minX; x <= maxX; x++) {
    for (var y = minY; y <= maxY; y++) tiles.push({ x: x, y: y });
  }
  return { originX: minX, originY: minY, w: maxX - minX + 1, h: maxY - minY + 1, tiles: tiles };
}

function _pdfTileUrl(template, zoom, t) {
  return template.replace('{z}', String(zoom)).replace('{x}', String(t.x)).replace('{y}', String(t.y)).replace('{s}', 'a');
}

// Load a tile <img> (crossOrigin so a CORS-capable tile host yields an
// untainted canvas; the SW serves cached tiles when offline) and draw it
// onto the scaled canvas. Resolves regardless of load success so one bad
// tile never blocks the rest.
function _drawPdfTile(ctx, template, zoom, t, grid, scale) {
  return new Promise(function (resolve) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') { resolve(); return; }
    var img = document.createElement('img');
    img.crossOrigin = 'anonymous';
    // 'origin' (NOT 'no-referrer'): OSM's tile usage policy requires a
    // valid HTTP Referer and blocks requests without one — the PDF raster
    // map came out blank/grey with "Access blocked — referer is required
    // by tile usage policy of openstreetmap" in the console. Sending the
    // site origin satisfies the policy without leaking the full URL.
    img.referrerPolicy = 'origin';
    var settled = false;
    var timer = (typeof setTimeout === 'function')
      ? setTimeout(function () { if (!settled) { settled = true; resolve(); } }, 3500)
      : null;
    img.onload = function () {
      if (settled) return; settled = true;
      if (timer) clearTimeout(timer);
      try {
        ctx.drawImage(img, (t.x - grid.originX) * 256 * scale, (t.y - grid.originY) * 256 * scale, 256 * scale, 256 * scale);
      } catch (_) {}
      resolve();
    };
    img.onerror = function () { if (!settled) { settled = true; if (timer) clearTimeout(timer); } resolve(); };
    img.src = _pdfTileUrl(template, zoom, t);
  });
}

// Stamped route overlay on the scaled canvas (dark casing + accent core +
// numbered start/end markers) in the same mercator projection as the tiles.
function _drawPdfRoute(ctx, pts, grid, zoom, scale) {
  if (!ctx || !grid || !pts || !pts.length) return;
  var originX = grid.originX * 256 * scale;
  var originY = grid.originY * 256 * scale;
  function pan(lat, lon) {
    var x = (lon + 180) / 360;
    var y = (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2;
    var n = Math.pow(2, zoom);
    return [x * n * 256 * scale - originX, y * n * 256 * scale - originY];
  }
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(11,12,16,0.85)'; ctx.lineWidth = 8 * scale;
  ctx.beginPath();
  for (var i = 0; i < pts.length; i++) {
    var a = pan(pts[i].lat, pts[i].lon);
    if (i === 0) ctx.moveTo(a[0], a[1]); else ctx.lineTo(a[0], a[1]);
  }
  ctx.stroke();
  ctx.strokeStyle = '#06b6d4'; ctx.lineWidth = 4 * scale;
  ctx.beginPath();
  for (var j = 0; j < pts.length; j++) {
    var b = pan(pts[j].lat, pts[j].lon);
    if (j === 0) ctx.moveTo(b[0], b[1]); else ctx.lineTo(b[0], b[1]);
  }
  ctx.stroke();
  ctx.restore();
  for (var k = 0; k < pts.length; k++) {
    var m = pan(pts[k].lat, pts[k].lon);
    var r = 7 * scale;
    var fill = (k === 0) ? '#10b981' : (k === pts.length - 1 ? '#e67e22' : '#06b6d4');
    ctx.beginPath(); ctx.arc(m[0], m[1], r + 3 * scale, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill();
    ctx.beginPath(); ctx.arc(m[0], m[1], r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    ctx.fillStyle = '#0b0c10'; ctx.font = '800 ' + (9 * scale) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(k + 1), m[0], m[1]);
  }
}

// Public: render a point list to a print-quality PNG data-URL. Accepts
// [{lat,lon}] or [[lon,lat]] points. Resolves null when the area is too
// large, tiles can't load, or a canvas isn't available.
export function renderPdfMapImage(points, opts) {
  opts = opts || {};
  return new Promise(function (resolve) {
    try {
      if (typeof document === 'undefined' || typeof document.createElement !== 'function') { resolve(null); return; }
      var pts = [];
      if (Array.isArray(points)) {
        for (var i = 0; i < points.length; i++) {
          var p = points[i];
          var lat = p && typeof p.lat === 'number' ? p.lat : (Array.isArray(p) ? Number(p[1]) : NaN);
          var lon = p && typeof p.lon === 'number' ? p.lon : (Array.isArray(p) ? Number(p[0]) : NaN);
          if (isFinite(lat) && isFinite(lon)) pts.push({ lat: lat, lon: lon });
        }
      }
      if (pts.length < 2) { resolve(null); return; }
      var bbox = bboxForPoints(pts);
      if (!bbox) { resolve(null); return; }
      var scale = Math.max(1, Math.min(4, Math.round(opts.scale || 2) || 2));
      var zoom = (typeof opts.zoom === 'number' && isFinite(opts.zoom)) ? Math.floor(opts.zoom) : _fitPdfZoom(bbox);
      var tile = tileConfig(opts.tileId);
      if (!tile || !tile.url) { resolve(null); return; }
      var grid = _pdfGridFor(bbox, zoom);
      if (!grid) { resolve(null); return; }
      var maxTiles = (typeof opts.maxTiles === 'number' && opts.maxTiles > 0) ? opts.maxTiles : 54;
      if (grid.tiles.length > maxTiles) { resolve(null); return; }
      var canvas = document.createElement('canvas');
      if (!canvas || typeof canvas.getContext !== 'function') { resolve(null); return; }
      canvas.width = grid.w * 256 * scale;
      canvas.height = grid.h * 256 * scale;
      var ctx = canvas.getContext('2d');
      if (!ctx) { resolve(null); return; }
      ctx.fillStyle = '#e8edf2';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      var jobs = [];
      for (var ti = 0; ti < grid.tiles.length; ti++) {
        jobs.push(_drawPdfTile(ctx, tile.url, zoom, grid.tiles[ti], grid, scale));
      }
      Promise.all(jobs).then(function () {
        _drawPdfRoute(ctx, pts, grid, zoom, scale);
        try { resolve(canvas.toDataURL('image/png')); }
        catch (_) { resolve(null); }
      }).catch(function () { resolve(null); });
    } catch (_) { resolve(null); }
  });
}

/* ── window.mapLeaflet surface (existing members, unchanged) ───────────── */
provide({
  buildGpx: buildGpx,
  downloadTextFile: downloadTextFile,
  renderPdfMapImage: renderPdfMapImage,
});
