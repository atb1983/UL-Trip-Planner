/**
 * js/gpx.mjs — GPX route + waypoint import (PR-GPX.1).
 * ============================================================================
 *
 * Parses GPX content into the same `{ lat, lon, name, type }` waypoint array
 * that the map panel produces from GPX/KML imports, so AllTrails / Komoot /
 * Gaia / Strava exports (and any GPS tool writing GPX 1.0 / 1.1) can be
 * imported into Saved Routes.
 *
 * Supported elements:
 *   - <wpt lat=".." lon="..">                       → standalone waypoint
 *   - <rtept lat=".." lon=".."> inside <rte>        → route points
 *   - <trkpt lat=".." lon=".."> inside <trk>/<trkseg> → track points
 *
 * Names come from the nearest <name> within the element. Element order is
 * preserved (wpt → rtept → trkpt), matching how a typical GPX file is laid
 * out. The finalizer dedupes identical coordinate pairs, marks the tail
 * waypoint as "dest", and truncates to the configured limit (mirroring the
 * KML importer semantics).
 *
 * API:
 *   GpxParser.parse(gpxText, { limit }) → { waypoints, truncatedTo?, total? }
 *   total = deduped point count before the limit slice (0 when empty).
 *   window.GpxParser = GpxParser  (module-script bridge)
 *
 * Keep this file free of `import`/`export` statements — the build pipeline
 * serves it as a plain module script (same contract as js/kml.mjs).
 */

(function () {
  'use strict';

  var DEFAULT_LIMIT = 500;

  /**
   * Parse GPX text into a waypoint list. Pure function over a string.
   *
   * @param {string} text raw file text
   * @param {object} [opts] { limit } max waypoints
   * @returns {{ waypoints: Array<{lat,lon,name,type,kind}>, stops, track,
   *            truncatedTo?: number, total?: number }}
   *   `waypoints` is the combined list (backwards compatible, capped);
   *   `stops` are the file's OWN waypoints (<wpt>/<rtept>, uncapped and in
   *   order) and `track` the recorded line's vertices (<trkpt>), so a caller
   *   can import a track as GEOMETRY instead of as hundreds of waypoints.
   *   total = deduped point count before the limit slice (0 when empty).
   */
  function parseGpx(text, opts) {
    opts = opts || {};
    var limit = (typeof opts.limit === 'number' && opts.limit > 0) ? opts.limit : DEFAULT_LIMIT;
    if (!text || typeof text !== 'string' || !text.trim()) {
      return { waypoints: [], truncatedTo: null, total: 0, stops: [], track: [] };
    }
    // Provide DOMParser when present; in Node tests fall back to a minimal
    // regex-based extractor (tests run headless).
    if (typeof document !== 'undefined' && typeof DOMParser !== 'undefined') {
      return _parseViaDom(text, limit);
    }
    return _parseViaRegex(text, limit);
  }

  function _coordToWp(lat, lon, name, index, elev, kind, poiType) {
    if (isNaN(lat) || isNaN(lon)) return null;
    var w = { lat: lat, lon: lon, name: name || ('WP ' + (index + 1)), type: 'waypt', kind: kind || 'wpt' };
    // GPX's native per-waypoint <type> is where our exporter writes a stop's
    // POI type, so a route that leaves as "Water source" comes back as one.
    // Accepted only as a short safe token; anything else keeps the generic
    // 'waypt' pin rather than putting free text into a UI lookup.
    if (poiType) {
      var token = String(poiType).trim().toLowerCase();
      if (/^[a-z0-9_-]{1,32}$/.test(token) && token !== 'waypt') w.type = token;
    }
    // Real elevation (m) from the file's <ele> — powers the map + saved
    // route elevation profiles on imported routes. Rounded to whole metres.
    if (typeof elev === 'number' && isFinite(elev)) w.elev = Math.round(elev);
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

  // The FILE'S OWN WAYPOINTS vs THE LINE. A GPX carries three different things
  // and they are not interchangeable:
  //
  //   <wpt>   — a named stop the author placed (water, a town, a break)
  //   <rtept> — an ordered stop on a planned route (the same idea)
  //   <trkpt> — a sampled point of a recorded track: an 18 km loop exports
  //             ~5,000 of them, one every second or two
  //
  // Flattening all three into one array is why importing a track filled the app
  // with hundreds of "waypoints" that were just the line's own resolution (user
  // report: "if its just a polyline we shouldn't treat them as waypoints but as
  // the calculated route"). `waypoints` stays the combined list for callers
  // that only know that shape; `stops` and `track` are the honest halves.
  function _splitByKind(points, kind) {
    var out = [];
    var seen = {};
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      if (!p || (kind === 'track' ? p.kind !== 'trkpt' : p.kind === 'trkpt')) continue;
      var k = p.lat.toFixed(5) + ',' + p.lon.toFixed(5);
      if (seen[k]) continue;
      seen[k] = true;
      var copy = { lat: p.lat, lon: p.lon };
      if (kind !== 'track' && p.name) copy.name = p.name;
      // A stop's POI kind is part of the stop, so it survives the split; the
      // combined list's tail keeps its own 'dest' marker (see _finalize).
      if (kind !== 'track' && p.type && p.type !== 'waypt') copy.type = p.type;
      if (p.elev != null) copy.elev = p.elev;
      out.push(copy);
    }
    return out;
  }

  function _finalize(waypoints, limit) {
    var list = _dedupe(waypoints);
    // total = deduped point count BEFORE the limit slice, so consumers can
    // tell the user the true size behind a truncation ("1,000 of 4,213
    // waypoints") instead of silently hiding the rest.
    var total = list.length;
    var truncatedTo = null;
    if (list.length > limit) {
      truncatedTo = limit;
      list = list.slice(0, limit);
      if (list.length) list[list.length - 1].type = 'dest';
    } else if (list.length) {
      // last-waypoint = destination, matching KML/GPX import semantics
      list[list.length - 1].type = 'dest';
    }
    return { waypoints: list, truncatedTo: truncatedTo, total: total };
  }

  // ── DOM-based parsing (browser) ─────────────────────────────────
  function _parseViaDom(text, limit) {
    var doc;
    try {
      doc = new DOMParser().parseFromString(text, 'text/xml');
      if (doc.querySelector('parsererror')) {
        throw new Error('Invalid GPX');
      }
    } catch (_) {
      throw new Error('Invalid GPX');
    }
    var out = [];

    // <wpt> standalone waypoints
    var wpts = doc.querySelectorAll('wpt, *|wpt');
    for (var wi = 0; wi < wpts.length; wi++) {
      _pushPoint(wpts[wi], out, 'wpt');
    }

    // <rtept> inside <rte>
    var rtes = doc.querySelectorAll('*|rtept, rtept');
    for (var ri = 0; ri < rtes.length; ri++) {
      _pushPoint(rtes[ri], out, 'rtept');
    }

    // <trkpt> inside <trk>/<trkseg>
    var trkpts = doc.querySelectorAll('*|trkpt, trkpt');
    for (var ti = 0; ti < trkpts.length; ti++) {
      _pushPoint(trkpts[ti], out, 'trkpt');
    }

    return _withHalves(out, limit);
  }

  function _pushPoint(el, out, kind) {
    var lat = parseFloat(el.getAttribute('lat'));
    var lon = parseFloat(el.getAttribute('lon'));
    if (isNaN(lat) || isNaN(lon)) return;
    var nameEl = el.querySelector('name, *|name');
    var name = nameEl ? nameEl.textContent.trim() : '';
    // <ele> (GPX 1.0/1.1) carries the point's elevation in metres.
    var eleEl = el.querySelector('ele, *|ele');
    var ele = eleEl ? parseFloat(eleEl.textContent.trim()) : NaN;
    // A track VERTEX is not a stop: its <type> (if any) is not a POI kind.
    var typeEl = (kind === 'trkpt') ? null : el.querySelector('type, *|type');
    var poiType = typeEl ? typeEl.textContent.trim() : '';
    var w = _coordToWp(lat, lon, name, out.length, isFinite(ele) ? ele : undefined, kind, poiType);
    if (w) out.push(w);
  }

  // ── Regex-based parsing (Node tests; no DOMParser) ──────────────
  function _parseViaRegex(text, limit) {
    var out = [];
    // gpx:lat attrib; order agnostic
    function latLonFrom(tag) {
      var lat = NaN, lon = NaN;
      var lm = tag.match(/lat\s*=\s*"([^"]*)"/i);
      var lom = tag.match(/lon\s*=\s*"([^"]*)"/i);
      if (lm) lat = parseFloat(lm[1]);
      if (lom) lon = parseFloat(lom[1]);
      return { lat: lat, lon: lon };
    }
    function pushMatch(tag, body, kind) {
      var c = latLonFrom(tag);
      var nm = /<name[^>]*>([\s\S]*?)<\/name>/i.exec(body);
      var name = nm ? nm[1].trim() : '';
      // <ele> elevation (metres) — same shape as the DOM path.
      var em = /<ele[^>]*>([\s\S]*?)<\/ele>/i.exec(body);
      var elev = em ? parseFloat(em[1].trim()) : NaN;
      var tm = (kind === 'trkpt') ? null : /<type[^>]*>([\s\S]*?)<\/type>/i.exec(body);
      var poiType = tm ? tm[1].trim() : '';
      var w = _coordToWp(c.lat, c.lon, name, out.length, isFinite(elev) ? elev : undefined, kind, poiType);
      if (w) out.push(w);
    }
    var re = /<(wpt|rtept|trkpt)([^>]*)>([\s\S]*?)<\/(?:wpt|rtept|trkpt)>/gi;
    var m;
    while ((m = re.exec(text)) !== null) {
      pushMatch(m[2], m[3], m[1].toLowerCase());
    }
    return _withHalves(out, limit);
  }

  // The legacy combined list plus the two honest halves (see `_splitByKind`).
  function _withHalves(points, limit) {
    var finalized = _finalize(points, limit);
    finalized.stops = _splitByKind(points, 'stops');
    finalized.track = _splitByKind(points, 'track');
    return finalized;
  }

  var GpxParser = {
    parse: parseGpx
  };

  if (typeof window !== 'undefined') {
    window.GpxParser = GpxParser;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GpxParser;
  }
})();