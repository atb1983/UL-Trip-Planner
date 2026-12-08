/**
 * osm-api-0.6.mjs — the non-Overpass provider's reader
 * ====================================================
 * Pairs with js/osm-api-0.6.mjs, the fallback both the path overlay and the POI
 * import use when the public Overpass instances refuse a network. Pins the XML
 * reading, the way geometry rules and the API's bbox cap.
 *
 * Run: node js/osm-api-0.6.tests.js
 */

'use strict';

const {
  parseOsmApi,
  parseOsmApiNodes,
  parseOsmApiWays,
  osmApiBboxFits,
  osmApiMapUrl,
  fetchOsmApiTiles,
  OSM_API_MAX_AREA_DEG2
} = require('./osm-api-0.6.mjs');

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6">'
  + '<node id="1" lat="46.0500" lon="7.0500">'
  + '<tag k="amenity" v="drinking_water"/><tag k="name" v="Brunnen &amp; Bike"/></node>'
  + '<node id="2" lat="46.0510" lon="7.0510"/>'
  + '<node id="3" lat="46.0520" lon="7.0520"/>'
  + '<node id="4" lat="46.0530" lon="7.0530"/>'
  + '<way id="10"><nd ref="1"/><nd ref="2"/><nd ref="3"/>'
  + '<tag k="highway" v="path"/><tag k="surface" v="gravel"/></way>'
  + '<way id="11"><nd ref="1"/><nd ref="99"/><tag k="highway" v="track"/></way>'
  + '<way id="12"><nd ref="1"/><tag k="highway" v="footway"/></way>'
  + '<relation id="20"><member type="way" ref="10" role=""/><tag k="type" v="route"/></relation>'
  + '</osm>';

console.log('osm-api: document reading');
const parsed = parseOsmApi(XML);
check(parsed.nodes.length === 4, 'every node is read');
check(parsed.ways.length === 3, 'every way is read, relations are skipped');
check(parsed.nodes[0].tags.name === 'Brunnen & Bike', 'attribute entities are decoded');
check(parsed.nodes[0].lat === 46.05 && parsed.nodes[0].lon === 7.05, 'coordinates are numbers');
check(parsed.ways[0].refs.length === 3, 'way node refs are read in order');
check(parsed.ways[0].tags.surface === 'gravel', 'way tags are read');
check(parsed.ways[2].refs.length === 1, 'a single-ref way is still read (and dropped later)');

const nodesOnly = parseOsmApiNodes(XML);
check(nodesOnly.length === 4 && nodesOnly[0].lat === 46.05, 'node-only view keeps the POI shape');
check(!('id' in nodesOnly[0]), 'the POI shape carries no element id');

console.log('osm-api: way geometry');
const ways = parseOsmApiWays(XML);
check(ways.length === 1, 'only fully resolvable ways come back');
check(ways[0].type === 'way' && ways[0].id === '10', 'ways carry type and id');
check(ways[0].geometry.length === 3, 'geometry lists every node');
check(ways[0].geometry[1].lat === 46.051, 'geometry points are {lat, lon} objects');
check(ways[0].tags.highway === 'path', 'way tags travel with the geometry');
check(!ways.some((w) => w.id === '11'), 'a way missing a node is dropped, not drawn with a gap');
check(!ways.some((w) => w.id === '12'), 'a one-node way is not a line');

console.log('osm-api: guards');
check(parseOsmApi('<html>error page</html>').nodes.length === 0, 'a non-OSM body reads as empty');
check(parseOsmApi(null).ways.length === 0, 'a non-string body reads as empty');
check(parseOsmApiWays('<osm><!-- <node id="1" lat="1" lon="1"/> --></osm>').length === 0,
  'a commented-out node is not geometry (no way to attach it to)');

console.log('osm-api: bbox cap and URL');
check(OSM_API_MAX_AREA_DEG2 === 0.25, 'the documented cap is 0.25 square degrees');
check(osmApiBboxFits(46.0, 7.0, 46.1, 7.1), 'a small view fits');
check(!osmApiBboxFits(46.0, 7.0, 47.0, 8.0), 'a one-degree view does not');
check(!osmApiBboxFits(46.2, 7.0, 46.1, 7.1), 'an inverted bbox does not fit');
check(!osmApiBboxFits(NaN, 7.0, 46.1, 7.1), 'a non-numeric bbox does not fit');
check(!osmApiBboxFits(-95, 7.0, 46.1, 7.1), 'an out-of-range bbox does not fit');

const url = osmApiMapUrl(46.0, 7.0, 46.1, 7.1);
check(typeof url === 'string' && url.startsWith('https://api.openstreetmap.org/api/0.6/map?bbox='),
  'the URL points at the OSM API map endpoint');
check(/bbox=7,46,7\.1,46\.1$/.test(url), 'the bbox is sent west,south,east,north (the API order)');
check(osmApiMapUrl(46.0, 7.0, 47.0, 8.0) === null, 'an over-large view has no URL (caller reports it)');

(async () => {
  console.log('osm-api: tiled fallback (the 50,000-node cap)');
  const DENSE = 'You requested too many nodes (limit is 50000). Either request a smaller area, or use planet.osm';
  let calls = [];
  const okXml = '<osm><node id="1" lat="1" lon="1"/></osm>';
  const fake = (refuseAbove) => (url) => {
    calls.push(url);
    const box = url.split('bbox=')[1].split(',').map(Number);   // west,south,east,north
    const area = (box[3] - box[1]) * (box[2] - box[0]);
    if (area > refuseAbove) {
      return Promise.resolve({ ok: false, status: 400, text: () => Promise.resolve(DENSE) });
    }
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(okXml) });
  };

  // Refuse anything bigger than one quadrant (0.01 × 0.01 = 0.0001): the root
  // box is refused and its four children are accepted.
  calls = [];
  const tiled = await fetchOsmApiTiles(0, 0, 0.02, 0.02, { fetchImpl: fake(0.0001), maxDepth: 3 });
  check(tiled.texts.length === 4, 'a refused box is split into accepted quadrants');
  check(tiled.requests === 5, 'one refused request plus four accepted ones');
  check(tiled.complete === true, 'tiles that all answer leave the result complete');
  check(tiled.texts.every((t) => t.indexOf('<osm') === 0), 'the raw XML of each tile comes back');

  calls = [];
  const capped = await fetchOsmApiTiles(0, 0, 0.05, 0.05, { fetchImpl: fake(0.00004), maxDepth: 0 });
  check(capped.texts.length === 0 && capped.complete === false,
    'a box refused at the depth cap reports an incomplete result (not silent success)');
  check(!!capped.error, 'and it carries a reason');

  calls = [];
  const oneShot = await fetchOsmApiTiles(0, 0, 0.001, 0.001, { fetchImpl: fake(1) });
  check(oneShot.texts.length === 1 && oneShot.complete === true, 'a small box is one request');

  // A big box is pre-split into sane cells instead of asking for (and
  // downloading) the whole thing first.
  calls = [];
  const preSplit = await fetchOsmApiTiles(0, 0, 0.04, 0.04, {
    fetchImpl: fake(1), maxCellArea: 0.0004, maxDepth: 3
  });
  check(preSplit.texts.length === 4, 'a box over the cell size is fetched as four cells');
  check(preSplit.requests === 4, 'the oversized box itself is never requested');
  check(calls.every((u) => {
    const b = u.split('bbox=')[1].split(',').map(Number);
    return (b[3] - b[1]) * (b[2] - b[0]) <= 0.0004 + 1e-9;
  }), 'every request is within the cell size');

  calls = [];
  const down = await fetchOsmApiTiles(0, 0, 0.02, 0.02, {
    fetchImpl: () => Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('boom') })
  });
  check(down.texts.length === 0 && down.complete === false && down.error === 'http 500',
    'a server error is not retried as a split (only "too much data" is)');

  const aborted = await fetchOsmApiTiles(0, 0, 0.02, 0.02, {
    fetchImpl: () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' }))
  });
  check(aborted.error === 'aborted', 'an abort is reported as an abort');

  const noNet = await fetchOsmApiTiles(0, 0, 0.02, 0.02, { fetchImpl: null });
  check(typeof fetch === 'function' || noNet.error === 'no-fetch', 'a missing fetch is reported, never thrown');

  const badBox = await fetchOsmApiTiles(0, 0, 2, 2, { fetchImpl: fake(1) });
  check(badBox.error === 'bbox', 'a box past the API cap is refused before any request');

  report('js/osm-api-0.6');
})();
