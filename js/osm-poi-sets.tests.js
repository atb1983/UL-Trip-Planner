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
  poiDedupeKey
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
const viewpoint = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { tourism: 'viewpoint' } }, 'views');
check(viewpoint && viewpoint.pointType === 'landmark', 'a viewpoint in the views set is a landmark');

const longName = poiFieldsFromElement(
  { type: 'node', lat: 46, lon: 7, tags: { name: 'x'.repeat(400) } }, 'water');
check(longName.name.length === 120, 'an over-long OSM name is bounded');

const hut = poiFieldsFromElement({ type: 'node', lat: 46, lon: 7, tags: { tourism: 'alpine_hut' } }, 'shelters');
check(hut && hut.pointType === 'shelter', 'an alpine hut is a shelter point');

check(poiFieldsFromElement(spring, 'nope') === null, 'unknown set maps no element');

console.log('osm-poi-sets: dedupe key');
check(poiDedupeKey(46.05, 7.05) === poiDedupeKey(46.0500001, 7.0500001),
  'points under a metre apart share a key');
check(poiDedupeKey(46.05, 7.05) !== poiDedupeKey(46.06, 7.06), 'different points get different keys');
check(poiDedupeKey(NaN, 7) === '', 'a non-finite coordinate has no key');

report('js/osm-poi-sets');
