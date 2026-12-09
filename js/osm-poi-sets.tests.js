/**
 * osm-poi-sets.mjs — the OSM POI import table
 * ==========================================
 * Pairs with js/osm-poi-sets.mjs. Pins what the Map panel's import items
 * depend on: a valid Overpass query per set, the bbox guards, the element→POI
 * mapping (including the peak→summit case) and the dedupe key.
 *
 * Run: node js/osm-poi-sets.tests.js
 */

'use strict';

const path = require('path');
const {
  OSM_POI_SETS,
  osmPoiSet,
  buildOsmPoiQuery,
  resolvePointType,
  poiFieldsFromElement,
  parseOsmElevation,
  poiDedupeKey,
  matchesSet,
  parseOsmApiXml
} = require('./osm-poi-sets.mjs');

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

const BBOX = { south: 46.0, west: 7.0, north: 46.1, east: 7.1 };
const CATALOGUE = ['landmark', 'water', 'shelter', 'food', 'summit', 'trailhead', 'hazard'];

console.log('osm-poi-sets: sets and query');
for (const key of Object.keys(OSM_POI_SETS)) {
  const set = OSM_POI_SETS[key];
  check(typeof set.labelKey === 'string' && set.labelKey.startsWith('panel.map.'),
    `${key}: carries an i18n label key`);
  check(Array.isArray(set.selectors) && set.selectors.length > 0,
    `${key}: has at least one Overpass selector`);
  check(set.selectors.every((s) => /^node\["[^"]+"="[^"]+"\]$/.test(s)),
    `${key}: every selector is a node tag filter`);
  check(CATALOGUE.includes(set.pointType), `${key}: pointType ${set.pointType} exists in POINT_TYPES`);

  const q = buildOsmPoiQuery(key, BBOX);
  check(typeof q === 'string' && q.startsWith('[out:json][timeout:15];('),
    `${key}: query opens with the Overpass header`);
  check(/\(46,7,46\.1,7\.1\);/.test(q), `${key}: query carries the bbox as s,w,n,e`);
  check(q.endsWith(');out body;'), `${key}: query closes with out body`);
  check(set.selectors.every((s) => q.includes(s + '(46,7,46.1,7.1);')),
    `${key}: every selector is in the query with the bbox`);
  check(!/\[\"amenity\"=\"drinking_water\"\]/.test(q) || key === 'water',
    `${key}: does not import the water-only selector`);
}

console.log('osm-poi-sets: guards');
check(osmPoiSet('water') === OSM_POI_SETS.water, 'known key resolves');
check(osmPoiSet('nope') === null, 'unknown key resolves to null');
check(osmPoiSet('toString') === null, 'prototype keys do not resolve');
check(buildOsmPoiQuery('nope', BBOX) === null, 'unknown set builds no query');
check(buildOsmPoiQuery('water', null) === null, 'missing bbox builds no query');
check(buildOsmPoiQuery('water', { south: 'x', west: 7, north: 46.1, east: 7.1 }) === null,
  'non-numeric bbox builds no query');
check(buildOsmPoiQuery('water', { south: 46.2, west: 7, north: 46.1, east: 7.1 }) === null,
  'inverted bbox builds no query');
check(buildOsmPoiQuery('water', { south: -95, west: 7, north: 46.1, east: 7.1 }) === null,
  'out-of-range latitude builds no query');

console.log('osm-poi-sets: element mapping');
const spring = { type: 'node', lat: 46.05, lon: 7.05, tags: { natural: 'spring', name: 'Alpquell' } };
const water = poiFieldsFromElement(spring, 'water');
check(water && water.name === 'Alpquell' && water.pointType === 'water', 'named spring keeps its name and type');
check(water.lat === 46.05 && water.lon === 7.05, 'coordinates are numbers, not strings');

const unnamed = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { natural: 'spring' } }, 'water');
check(unnamed && unnamed.name === OSM_POI_SETS.water.fallbackName, 'unnamed element falls back to the set name');

const way = poiFieldsFromElement({ type: 'way', id: 1, tags: { amenity: 'shelter' } }, 'shelters');
check(way === null, 'an element with no coordinates is skipped');

const peak = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { natural: 'peak', name: 'Dent' } }, 'views');
check(peak && peak.pointType === 'summit', 'a peak in the views set becomes a summit');
check(!('elev' in peak), 'a peak with no `ele` tag carries NO elevation (never a 0/invented one)');

// A summit's height is part of what makes it a summit: the `ele` tag has to
// survive the import, because the map tooltip can only state an elevation the
// stored POI actually carries.
const peakWithEle = poiFieldsFromElement(
  { type: 'node', lat: 46, lon: 7, tags: { natural: 'peak', name: 'Dent', ele: '1234.5 m' } }, 'views');
check(peakWithEle.elev === 1234.5, 'an OSM `ele` tag becomes the POI elevation in metres'
  + ' (got ' + JSON.stringify(peakWithEle.elev) + ')');
check(parseOsmElevation('1234') === 1234, 'a bare number is metres');
check(parseOsmElevation('1234m') === 1234 && parseOsmElevation('1234 M') === 1234,
  'a metric suffix is accepted, case-insensitively');
check(parseOsmElevation('1234 ft') === null && parseOsmElevation('1,234') === null,
  'an ambiguous/imperial value is refused rather than converted');
check(parseOsmElevation('') === null && parseOsmElevation(null) === null
  && parseOsmElevation('abc') === null && parseOsmElevation('99999') === null,
  'empty/garbage/out-of-range values yield no elevation');
const viewpoint = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { tourism: 'viewpoint' } }, 'views');
check(viewpoint && viewpoint.pointType === 'landmark', 'a viewpoint in the views set is a landmark');

const longName = poiFieldsFromElement(
  { type: 'node', lat: 46, lon: 7, tags: { natural: 'spring', name: 'x'.repeat(400) } }, 'water');
check(longName.name.length === 120, 'an over-long OSM name is bounded');

const hut = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { tourism: 'alpine_hut' } }, 'shelters');
check(hut && hut.pointType === 'shelter', 'an alpine hut is a shelter point');

check(poiFieldsFromElement(spring, 'nope') === null, 'unknown set maps no element');

console.log('osm-poi-sets: set membership (the OSM API fallback filter)');
check(matchesSet({ amenity: 'drinking_water' }, 'water'), 'a drinking-water tap belongs to the water set');
check(matchesSet({ natural: 'spring' }, 'water'), 'a spring belongs to the water set');
check(!matchesSet({ amenity: 'bench' }, 'water'), 'a bench does not become a water source');
check(!matchesSet({ amenity: 'shelter' }, 'water'), 'another set\u2019s element is refused by this set');
check(poiFieldsFromElement({ lat: 46, lon: 7, tags: { amenity: 'waste_basket' } }, 'water') === null,
  'an unrelated element maps to no POI');
check(matchesSet({ tourism: 'alpine_hut' }, 'shelters'), 'an alpine hut belongs to the shelters set');
check(matchesSet({ highway: 'trailhead' }, 'trailheads'), 'a trailhead belongs to the trailheads set');
check(!matchesSet({}, 'water') && !matchesSet(null, 'water'), 'empty tags match nothing');

console.log('osm-poi-sets: OSM API XML reader');
const xml = '<?xml version="1.0"?>\n<osm version="0.6">'
  + '<node id="1" lat="46.05" lon="7.05"><tag k="amenity" v="drinking_water"/><tag k="name" v="Brunnen &amp; Bike"/></node>'
  + '<node id="2" lat="46.06" lon="7.06"/>'
  + '<node id="3" lat="46.07" lon="7.07"><tag k="amenity" v="bench"/></node>'
  + '<way id="9"><nd ref="1"/><tag k="natural" v="peak"/></way>'
  + '</osm>';
const parsed = parseOsmApiXml(xml);
check(parsed.length === 3, 'every node is read, ways are skipped');
check(parsed[0].lat === 46.05 && parsed[0].lon === 7.05, 'coordinates come back as numbers');
check(parsed[0].tags.amenity === 'drinking_water', 'tag keys and values are read');
check(parsed[0].tags.name === 'Brunnen & Bike', 'XML entities are decoded');
check(parseOsmApiXml('<osm><node lat="46"><tag k="amenity" "broken"/></node></osm>').length === 1,
  'a malformed tag is skipped, the node survives');
check(parseOsmApiXml('<html>nope</html>').length === 0, 'a non-OSM body reads as no elements');
check(parseOsmApiXml(null).length === 0, 'a non-string body reads as no elements');
const fromXml = parseOsmApiXml(xml)
  .map((el) => poiFieldsFromElement(el, 'water'))
  .filter(Boolean);
check(fromXml.length === 1 && fromXml[0].pointType === 'water', 'only the water node survives mapping');

console.log('osm-poi-sets: dedupe key');
check(poiDedupeKey(46.05, 7.05) === poiDedupeKey(46.0500001, 7.0500001),
  'points under a metre apart share a key');
check(poiDedupeKey(46.05, 7.05) !== poiDedupeKey(46.06, 7.06), 'different points get different keys');
check(poiDedupeKey(NaN, 7) === '', 'a non-finite coordinate has no key');

report('js/osm-poi-sets');
