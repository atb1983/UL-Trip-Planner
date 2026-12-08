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

/** Split a box into four quadrants (the children of a refused tile). */
function _quadrants(box) {
  const midLat = (box.s + box.n) / 2;
  const midLon = (box.w + box.e) / 2;
  return [
    { s: box.s, w: box.w, n: midLat, e: midLon, depth: box.depth + 1 },
    { s: box.s, w: midLon, n: midLat, e: box.e, depth: box.depth + 1 },
    { s: midLat, w: box.w, n: box.n, e: midLon, depth: box.depth + 1 },
    { s: midLat, w: midLon, n: box.n, e: box.e, depth: box.depth + 1 }
  ];
}

/**
 * Fetch a whole area from the OSM API, splitting it until the API accepts it.
 *
 * The 0.25-square-degree cap is not the one that bites in practice: `map` also
 * refuses any answer with more than 50,000 nodes, and a city block at map zoom
 * is already over that (Madrid's centre answers `400 You requested too many
 * nodes`, whatever the file size). So a refused box is cut into quadrants and
 * the accepted pieces are returned together; a box that is still refused at
 * `maxDepth` leaves the result `complete: false` instead of silently dropping
 * that part of the map.
 *
 * `texts` are the raw XML documents — the caller parses them with the reader it
 * needs (nodes for a POI import, ways for the path overlay). `fetchImpl` is
 * injectable so the splitting can be tested without a network.
 */
export async function fetchOsmApiTiles(south, west, north, east, opts) {
  const o = opts || {};
  const texts = [];
  let requests = 0;
  let complete = true;
  let error = '';
  const fetchImpl = o.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) return { texts: texts, complete: false, error: 'no-fetch' };
  if (!osmApiBboxFits(south, west, north, east)) return { texts: texts, complete: false, error: 'bbox' };

  const maxDepth = Number.isFinite(o.maxDepth) ? o.maxDepth : 3;
  const concurrency = Number.isFinite(o.concurrency) ? o.concurrency : 4;
  const maxRequests = Number.isFinite(o.maxRequests) ? o.maxRequests : 64;
  // Start from cells small enough to be a sane download. Measured: a 0.0024°²
  // tile of a city centre is 8.5 MB of XML, so asking for the whole view first
  // and waiting for a refusal downloads the same megabytes only to throw them
  // away. ~0.0008°² keeps a cell in the few-hundred-KB range.
  const maxCellArea = Number.isFinite(o.maxCellArea) ? o.maxCellArea : 0.0008;
  const areaOf = (b) => Math.max(0, (b.n - b.s)) * Math.max(0, (b.e - b.w));
  let cells = [{ s: Number(south), w: Number(west), n: Number(north), e: Number(east), depth: 0 }];
  for (let pass = 0; pass <= maxDepth; pass++) {
    if (!cells.some((c) => areaOf(c) > maxCellArea && c.depth < maxDepth)) break;
    const next = [];
    for (const c of cells) {
      if (areaOf(c) > maxCellArea && c.depth < maxDepth) _quadrants(c).forEach((q) => next.push(q));
      else next.push(c);
    }
    cells = next;
  }
  const queue = cells;
  let active = 0;

  await new Promise((resolve) => {
    function pump() {
      if (!queue.length && active === 0) { resolve(); return; }
      while (active < concurrency && queue.length) {
        const box = queue.shift();
        const url = osmApiMapUrl(box.s, box.w, box.n, box.e);
        if (!url || requests >= maxRequests) { complete = false; continue; }
        requests++;
        active++;
        fetchImpl(url, { headers: { Accept: 'application/xml' }, signal: o.signal })
          .then((res) => res.text().then((text) => ({ ok: res.ok, status: res.status, text })))
          .then((r) => {
            if (r.ok && typeof r.text === 'string' && r.text.indexOf('<osm') !== -1) {
              texts.push(r.text);
              return;
            }
            const body = String(r.text || '').toLowerCase();
            // The two refusals that mean "ask for less", not "you are wrong".
            const splittable = r.status === 400
              && (body.indexOf('too many nodes') !== -1
                || body.indexOf('maximum bbox size') !== -1
                || body.indexOf('too large') !== -1);
            if (splittable && box.depth < maxDepth) {
              _quadrants(box).forEach((child) => queue.push(child));
              return;
            }
            complete = false;
            if (!error) error = r.status ? ('http ' + r.status) : 'bad-answer';
          })
          .catch((err) => {
            complete = false;
            if (!error) error = (err && err.name === 'AbortError') ? 'aborted' : 'network';
          })
          .then(() => { active--; pump(); });
      }
    }
    pump();
  });

  // Nothing accepted at all is a failure the caller reports; a partial result
  // is still worth drawing.
  if (!texts.length && !error) error = 'empty';
  return { texts: texts, complete: complete && !error, error: error, requests: requests };
}
