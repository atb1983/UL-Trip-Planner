/**
 * osm-api-0.6.mjs — read the OpenStreetMap API's `/map` answer.
 * ============================================================
 *
 * WHY THIS EXISTS. The public Overpass instances are the app's usual source for
 * on-demand map data, and from some networks they are simply gone: every host
 * answers 502 "at capacity", or refuses the address outright. The map's path
 * overlay and the POI import both used to have that as their only source, so
 * both went blank/mute on those networks.
 *
 * `https://api.openstreetmap.org/api/0.6/map?bbox=…` is a different service,
 * answers those networks (its CORS reflects the app origin), and returns the
 * area's real objects as XML — the same tags, not a fuzzy text search. The
 * limits are its own and are enforced here: a bbox of at most 0.25 square
 * degrees, and a hard element cap (the API answers 400 with a sentence when the
 * area is too dense, which the caller turns into "zoom in").
 *
 * Everything is a string scan rather than DOMParser: this has to run in the
 * browser AND under `node` (js/osm-api-0.6.tests.js), and the API's XML is
 * machine-generated and regular. Only the five entities OSM emits are decoded.
 */

/** Decode the entities OSM emits in attribute values. `&amp;` last, or
 *  `&amp;lt;` would turn into `<`. */
function _unescape(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function _attr(attrs, name) {
  var m = new RegExp('\\b' + name + '="([^"]*)"').exec(attrs || '');
  return m ? _unescape(m[1]) : '';
}

/** The `<tag k= v=>` children of an element body. */
function _readTags(body) {
  var tags = Object.create(null);
  var re = /<tag\b([^>]*?)\/?>/g;
  var m;
  while ((m = re.exec(body || ''))) {
    var k = _attr(m[1], 'k');
    var v = _attr(m[1], 'v');
    if (k) tags[k] = v;
  }
  return tags;
}

/**
 * Parse an OSM API `/map` document.
 *
 * Returns `{ nodes, ways }` where a node is `{ id, lat, lon, tags }` and a way
 * is `{ id, refs, tags }`. Relations are ignored: neither consumer can use one
 * (a POI needs a point, the path overlay needs a line).
 */
export function parseOsmApi(xml) {
  var nodes = [];
  var ways = [];
  if (typeof xml !== 'string' || xml.indexOf('<osm') === -1) return { nodes: nodes, ways: ways };

  var nodeRe = /<node\b([^>]*?)(\/?)>/g;
  var m;
  while ((m = nodeRe.exec(xml))) {
    var attrs = m[1] || '';
    var body = '';
    if (!m[2]) {
      // Not self-closing: the <tag> children sit before `</node>`. Step past
      // that close so this scan does not re-read them as elements.
      var end = xml.indexOf('</node>', nodeRe.lastIndex);
      body = end === -1 ? '' : xml.slice(nodeRe.lastIndex, end);
      if (end !== -1) nodeRe.lastIndex = end + '</node>'.length;
    }
    var lat = Number(_attr(attrs, 'lat'));
    var lon = Number(_attr(attrs, 'lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    nodes.push({ id: _attr(attrs, 'id'), lat: lat, lon: lon, tags: _readTags(body) });
  }

  var wayRe = /<way\b([^>]*?)(\/?)>/g;
  while ((m = wayRe.exec(xml))) {
    var wAttrs = m[1] || '';
    var wBody = '';
    if (!m[2]) {
      var wEnd = xml.indexOf('</way>', wayRe.lastIndex);
      wBody = wEnd === -1 ? '' : xml.slice(wayRe.lastIndex, wEnd);
      if (wEnd !== -1) wayRe.lastIndex = wEnd + '</way>'.length;
    }
    var refs = [];
    var ndRe = /<nd\b([^>]*?)\/?>/g;
    var nd;
    while ((nd = ndRe.exec(wBody))) {
      var ref = _attr(nd[1], 'ref');
      if (ref) refs.push(ref);
    }
    ways.push({ id: _attr(wAttrs, 'id'), refs: refs, tags: _readTags(wBody) });
  }

  return { nodes: nodes, ways: ways };
}

/** The nodes only — the POI importer's shape (`{ lat, lon, tags }`). */
export function parseOsmApiNodes(xml) {
  return parseOsmApi(xml).nodes.map(function (n) {
    return { lat: n.lat, lon: n.lon, tags: n.tags };
  });
}

/**
 * The ways as the Overpass shape the path overlay already draws:
 * `{ type: 'way', id, tags, geometry: [{ lat, lon }, …] }`.
 *
 * A way whose nodes are not all in the answer is dropped rather than drawn
 * with a straight jump between the parts that are: the API returns every node a
 * bbox way references only when those nodes are inside the box, and a line that
 * invents the missing stretch is a path the user does not have.
 */
export function parseOsmApiWays(xml) {
  var parsed = parseOsmApi(xml);
  var byId = Object.create(null);
  for (var i = 0; i < parsed.nodes.length; i++) byId[parsed.nodes[i].id] = parsed.nodes[i];
  var out = [];
  for (var w = 0; w < parsed.ways.length; w++) {
    var way = parsed.ways[w];
    if (!way.refs || way.refs.length < 2) continue;
    var geometry = [];
    var complete = true;
    for (var r = 0; r < way.refs.length; r++) {
      var node = byId[way.refs[r]];
      if (!node) { complete = false; break; }
      geometry.push({ lat: node.lat, lon: node.lon });
    }
    if (!complete || geometry.length < 2) continue;
    out.push({ type: 'way', id: way.id, tags: way.tags, geometry: geometry });
  }
  return out;
}

/** The API's own documented bbox cap, in square degrees. */
export const OSM_API_MAX_AREA_DEG2 = 0.25;

/** Is this bbox inside the API's cap? */
export function osmApiBboxFits(south, west, north, east) {
  var s = Number(south), w = Number(west), n = Number(north), e = Number(east);
  if (![s, w, n, e].every(Number.isFinite)) return false;
  if (s < -90 || n > 90 || w < -180 || e > 180 || s >= n || w >= e) return false;
  return (n - s) * (e - w) <= OSM_API_MAX_AREA_DEG2;
}

/** The `/map` URL for a bbox (the API wants west,south,east,north). */
export function osmApiMapUrl(south, west, north, east) {
  if (!osmApiBboxFits(south, west, north, east)) return null;
  return 'https://api.openstreetmap.org/api/0.6/map?bbox='
    + [west, south, east, north].map(function (v) { return Number(v); }).join(',');
}
