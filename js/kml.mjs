/**
 * js/kml.mjs — KML / KMZ route + waypoint import (PR-TF.26).
 * ============================================================================
 *
 * Parses KML (and KMZ, which is a zipped KML) content into the same
 * `{ lat, lon, name, type }` waypoint array that the map panel already
 * produces from GPX, so AllTrails / Komoot / Gaia exports (KML-first
 * platforms) can be imported alongside GPX.
 *
 * Supported elements:
 *   - Point placemarks  → <Placemark><Point><coordinates>lon,lat[,alt]</coordinates></Point></Placemark>
 *   - LineStrings / tracks → <Placemark><LineString><coordinates>lon,lat alt...</coordinates></LineString></Placemark>
 *   - gx:Track            → <gx:Track><gx:coord>lon lat alt</gx:coord>...</gx:Track>
 *
 * Names come from the nearest <name> within a Placemark. Each
 * LineString/gx:Track yields its start point as the first waypoint and its
 * end point as a "dest" waypoint (matching how a GPX trk/trkseg being
 * truncated ends with a dest); the middle points are key interior points so
 * the route geometry survives import.
 *
 * API:
 *   KmlParser.parse(kmzText, { limit })
 *     → { waypoints, truncatedTo, total }  (total = pre-cap point count)
 *   window.KmlParser = KmlParser  (classic-script bridge)
 *
 * Keep this file free of `import`/`export` statements — the GAS include
 * pipeline inlines it (same contract as js/units.mjs).
 */

(function () {
  'use strict';

  var DEFAULT_LIMIT = 500;

  /**
   * Parse KML text (or KMZ whose inner content is KML/XML) into a waypoint
   * list. Pure function over a string; throws on malformed XML.
   *
   * @param {string} text  raw file text. For a zipped .kmz, pass the inner KML
   *                       string — RouteImporter unzips it first (see
   *                       RouteImporter.unzipKmz) and hands the KML here.
   * @param {object} [opts] { limit } max waypoints
   * @returns {{ waypoints: Array<{lat,lon,name,type}>, truncatedTo?: number }}
   */
  function parseKml(text, opts) {
    opts = opts || {};
    var limit = (typeof opts.limit === 'number' && opts.limit > 0) ? opts.limit : DEFAULT_LIMIT;

    // Provide DOMParser when present; in Node tests fall back to a minimal
    // regex-based extractor (tests run headless).
    if (typeof document !== 'undefined' && typeof DOMParser !== 'undefined') {
      return _parseViaDom(text, limit);
    }
    return _parseViaRegex(text, limit);
  }

  function _coordToWp(coordStr, name, index) {
    // coordinates may appear as "lon,lat" or "lon,lat,alt"; one or more pairs
    var parts = coordStr.trim().split(/,\s*/);
    var lon = parseFloat(parts[0]);
    var lat = parseFloat(parts[1]);
    if (isNaN(lat) || isNaN(lon)) return null;
    var w = { lat: lat, lon: lon, name: name || ('WP ' + (index + 1)), type: 'waypt' };
    // Real altitude (m) from the third coordinate — powers the map + saved
    // route elevation profiles on imported routes. Rounded to whole metres.
    var alt = parseFloat(parts[2]);
    if (isFinite(alt)) w.elev = Math.round(alt);
    return w;
  }

  function _dedupe(waypoints) {
    var seen = {};
    return waypoints.filter(function (w) {
      var k = w.lat.toFixed(5) + ',' + w.lon.toFixed(5);
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }

  function _finalize(waypoints, limit) {
    var list = _dedupe(waypoints);
    // total = deduped point count BEFORE the limit slice, mirroring
    // GpxParser._finalize — so the importer can tell the user the true size
    // behind a truncation ("1,000 of 4,213") for KML/KMZ too (F7).
    var total = list.length;
    var truncatedTo = null;
    if (list.length > limit) {
      truncatedTo = limit;
      list = list.slice(0, limit);
      if (list.length) list[list.length - 1].type = 'dest';
    } else if (list.length) {
      // last-waypoint = destination, matching GPX import semantics
      list[list.length - 1].type = 'dest';
    }
    return { waypoints: list, truncatedTo: truncatedTo, total: total };
  }

  // ── DOM-based parsing (browser) ─────────────────────────────────
  function _parseViaDom(text, limit) {
    var doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Invalid KML');
    }
    var out = [];

    // Point + LineString placemarks.
    var placemarks = doc.querySelectorAll('Placemark, *|Placemark');
    for (var i = 0; i < placemarks.length; i++) {
      var pm = placemarks[i];
      var nameEl = pm.querySelector('name, *|name');
      var name = nameEl ? nameEl.textContent.trim() : '';

      // Point
      var pt = pm.querySelector('Point *|Point, Point');
      if (pt) {
        var coordEl = pt.querySelector('coordinates, *|coordinates');
        if (coordEl && coordEl.textContent.trim()) {
          var w = _coordToWp(coordEl.textContent, name, out.length);
          if (w) out.push(w);
        }
      }

      // LineString (a route or track path) — keep every vertex; the
      // finalizer truncates to `limit` and marks the tail waypoint as dest.
      var ls = pm.querySelector('LineString *|LineString, LineString');
      if (ls) {
        var lsC = ls.querySelector('coordinates, *|coordinates');
        if (lsC) {
          var pairs = lsC.textContent.trim().split(/\s+/);
          for (var c = 0; c < pairs.length; c++) {
            var w2 = _coordToWp(pairs[c], name, out.length);
            if (w2) out.push(w2);
          }
        }
      }

      // gx:Track
      var trk = pm.querySelector('gx\\:Track, *|Track');
      if (trk) {
        var coords = trk.querySelectorAll('gx\\:coord');
        for (var t = 0; t < coords.length; t++) {
          var cval = coords[t].textContent.trim();
          // format: "lon lat alt"
          var cparts = cval.split(/\s+/);
          var lon = parseFloat(cparts[0]);
          var lat = parseFloat(cparts[1]);
          if (!isNaN(lat) && !isNaN(lon)) {
            var tw = { lat: lat, lon: lon, name: name || ('WP ' + (out.length + 1)), type: 'waypt' };
            var tAlt = parseFloat(cparts[2]);
            if (isFinite(tAlt)) tw.elev = Math.round(tAlt);
            out.push(tw);
          }
        }
      }
    }

    return _finalize(out, limit);
  }

  // ── Regex-based parsing (Node tests; no DOMParser) ──────────────
  function _parseOneTag(tagName, re, text) {
    var out = [];
    var m;
    var combined = new RegExp(re.source, 'g');
    while ((m = combined.exec(text)) !== null) {
      out.push(m);
    }
    return out;
  }

  function _parseViaRegex(text, limit) {
    var out = [];
    var placemarkRe = /<Placemark[^>]*>([\s\S]*?)<\/Placemark>/gi;
    var pmMatch;
    while ((pmMatch = placemarkRe.exec(text)) !== null) {
      var body = pmMatch[1];
      var name = '';
      var nm = /<name[^>]*>([\s\S]*?)<\/name>/i.exec(body);
      if (nm) name = nm[1].trim();

      // Point coordinates
      var ptRe = /<Point[^>]*>[\s\S]*?<coordinates[^>]*>([\s\S]*?)<\/coordinates>[\s\S]*?<\/Point>/gi;
      var pm2;
      while ((pm2 = ptRe.exec(body)) !== null) {
        var w = _coordToWp(pm2[1], name, out.length);
        if (w) out.push(w);
      }
      // LineString coordinates
      var lsRe = /<LineString[^>]*>[\s\S]*?<coordinates[^>]*>([\s\S]*?)<\/coordinates>[\s\S]*?<\/LineString>/gi;
      while ((pm2 = lsRe.exec(body)) !== null) {
        var pairs = pm2[1].trim().split(/\s+/);
        for (var c = 0; c < pairs.length; c++) {
          var w2 = _coordToWp(pairs[c], name, out.length);
          if (w2) out.push(w2);
        }
      }
      // gx:Track coords
      var trkRe = /<gx:coord[^>]*>([^<]+)<\/gx:coord>/gi;
      while ((pm2 = trkRe.exec(body)) !== null) {
        var cparts = pm2[1].trim().split(/\s+/);
        var lon = parseFloat(cparts[0]);
        var lat = parseFloat(cparts[1]);
        if (!isNaN(lat) && !isNaN(lon)) {
          var tw = { lat: lat, lon: lon, name: name || ('WP ' + (out.length + 1)), type: 'waypt' };
          var tAlt = parseFloat(cparts[2]);
          if (isFinite(tAlt)) tw.elev = Math.round(tAlt);
          out.push(tw);
        }
      }
    }
    return _finalize(out, limit);
  }

  var KmlParser = {
    parse: parseKml
  };

  if (typeof window !== 'undefined') {
    window.KmlParser = KmlParser;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = KmlParser;
  }
})();