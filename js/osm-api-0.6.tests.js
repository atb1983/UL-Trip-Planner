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

report('js/osm-api-0.6');
