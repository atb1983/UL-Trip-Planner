/**
 * server/discovery-type.tests.js — the provider's place type → discovery type.
 *
 * The report: a scan returned campsites and landmarks, and the feed painted
 * all of them as the generic bucket while the Wikipedia fallback called every
 * article a "landmark". These tests pin the translation from each provider's
 * own type source to the vocabulary the feed paints.
 *
 * Run: node server/discovery-type.tests.js
 */
'use strict';

const assert = require('assert');
const {
  DISCOVERY_TYPES, normalizeType, typeFromTags, typeFromKinds
} = require('./discovery-type.mjs');

let passed = 0;
function ok(cond, msg) {
  if (!cond) { console.error('  ✗ ' + msg); process.exitCode = 1; return; }
  passed++;
}

function group(name, fn) {
  console.log('\n' + name);
  fn();
}

group('DISCOVERY_TYPES is the client vocabulary (Location, not Other)', () => {
  ok(DISCOVERY_TYPES.indexOf('Location') !== -1, 'Location is a discovery type');
  ok(DISCOVERY_TYPES.indexOf('Other') === -1, 'Other is retired from the vocabulary');
  ok(DISCOVERY_TYPES.indexOf('Landmark') !== -1, 'Landmark is a discovery type');
  ok(DISCOVERY_TYPES.indexOf('Camp') !== -1, 'Camp is a discovery type');
});

group('normalizeType: case/tags tolerant, legacy Other → Location', () => {
  ok(normalizeType('PEAK') === 'Peak', 'PEAK → Peak');
  ok(normalizeType('viewpoint') === 'Viewpoint', 'viewpoint → Viewpoint');
  ok(normalizeType('other') === 'Location', 'legacy other → Location');
  ok(normalizeType('Landmark') === 'Landmark', 'Landmark → Landmark');
  ok(normalizeType('camp site') === '', 'an OSM phrase is not a discovery type');
  ok(normalizeType('') === '', 'empty names nothing');
});

group('typeFromTags: a campsite is a Camp, a castle is a Landmark', () => {
  ok(typeFromTags({ tourism: 'camp_site' }) === 'Camp', 'tourism=camp_site → Camp');
  ok(typeFromTags({ tourism: 'caravan_site' }) === 'Camp', 'caravan site → Camp');
  ok(typeFromTags({ historic: 'castle' }) === 'Landmark', 'historic=castle → Landmark');
  ok(typeFromTags({ tourism: 'museum' }) === 'Landmark', 'museum → Landmark');
  ok(typeFromTags({ natural: 'peak' }) === 'Peak', 'natural=peak → Peak');
  ok(typeFromTags({ tourism: 'viewpoint' }) === 'Viewpoint', 'viewpoint → Viewpoint');
  ok(typeFromTags({ natural: 'water' }) === 'Lake', 'natural=water → Lake');
  ok(typeFromTags({ waterway: 'waterfall' }) === 'Lake', 'waterfall → Lake');
  ok(typeFromTags({ natural: 'beach' }) === 'Beach', 'beach → Beach');
  ok(typeFromTags({ highway: 'path' }) === 'Trail', 'path → Trail');
  ok(typeFromTags({}) === '', 'no type tags → no claim (caller uses Location)');
  ok(typeFromTags({ tourism: 'camp_site', historic: 'ruins' }) === 'Camp',
    'a campsite among ruins is where you sleep, not a monument');
});

group('typeFromKinds: OpenTripMap taxonomy leaf decides', () => {
  ok(typeFromKinds('natural,peaks') === 'Peak', 'natural,peaks → Peak');
  ok(typeFromKinds('tourism,view_points') === 'Viewpoint', 'view_points → Viewpoint');
  ok(typeFromKinds('accomodations,camp_sites') === 'Camp', 'camp_sites → Camp');
  ok(typeFromKinds('natural,lakes') === 'Lake', 'lakes → Lake');
  ok(typeFromKinds('natural,beaches') === 'Beach', 'beaches → Beach');
  ok(typeFromKinds('historic,castles') === 'Landmark', 'castles → Landmark');
  ok(typeFromKinds('architecture,forts') === 'Landmark', 'forts → Landmark');
  ok(typeFromKinds('amenity,bench') === '', 'an unclassified kind makes no claim');
  ok(typeFromKinds('') === '', 'empty kinds make no claim');
});

console.log('\n' + passed + ' passed');
if (process.exitCode) console.error('FAIL');
