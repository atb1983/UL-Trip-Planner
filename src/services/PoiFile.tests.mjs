/**
 * PoiFile.tests.mjs — POI file in / file out.
 *
 * What matters here is that a FILE is untrusted input:
 *   • the shapes walkers actually have parse (GeoJSON of every flavour, GPX
 *     waypoints) and nothing else is guessed at;
 *   • a row that cannot be stored is counted and dropped, never repaired;
 *   • every bounded field is bounded, and one import cannot exceed the ceiling
 *     the server enforces;
 *   • an export is text the importer reads back into the same places.
 *
 * Run with: node --test src/services/PoiFile.tests.mjs
 *           (also auto-discovered by scripts/run-all-tests.mjs)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePoiText,
  toGeoJson,
  poiKey,
  decodeXmlText,
  POI_IMPORT_MAX_ROWS,
} from './PoiFile.mjs';

const TYPE_KEYS = ['water', 'summit', 'shelter'];

test('a GeoJSON FeatureCollection becomes places, with their properties', () => {
  const text = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
        properties: { name: 'Fuente', pointType: 'water', note: 'Runs all year', elev: 640 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [2.15, 41.4] },
        properties: { name: 'Mirador', pointType: 'not-a-real-type' },
      },
    ],
  });
  const out = parsePoiText(text, { typeKeys: TYPE_KEYS });
  assert.equal(out.format, 'geojson');
  assert.equal(out.pois.length, 2);
  assert.equal(out.invalid, 0);
  assert.deepEqual(out.pois[0], {
    name: 'Fuente', lat: 40.4168, lon: -3.7038,
    pointType: 'water', note: 'Runs all year', elev: 640,
  });
  // A type this build does not know keeps the file's own words.
  assert.equal(out.pois[1].customPointType, 'not-a-real-type');
  assert.equal(out.pois[1].pointType, undefined);
});

test('a bare array and a { pois } backup both read, and a bare lat/lon row too', () => {
  const array = parsePoiText(JSON.stringify([{ name: 'Camp', lat: 40, lon: -3 }]), {});
  assert.equal(array.format, 'geojson');
  assert.equal(array.pois.length, 1);
  assert.equal(array.pois[0].name, 'Camp');

  const backup = parsePoiText(JSON.stringify({ pois: [{ name: 'Spring', lat: 41, lon: -2, pointType: 'water' }] }), { typeKeys: TYPE_KEYS });
  assert.equal(backup.pois.length, 1);
  assert.equal(backup.pois[0].pointType, 'water');

  const single = parsePoiText(JSON.stringify({ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { name: 'One' } }), {});
  assert.equal(single.pois.length, 1);
  assert.equal(single.pois[0].lat, 2);
  assert.equal(single.pois[0].lon, 1);
});

test('GPX waypoints read, including a self-closing one and XML entities', () => {
  const gpx = '<?xml version="1.0"?><gpx><wpt lat="40.1" lon="-3.7">'
    + '<name>Caf&#233; &amp; Bar</name><desc>Water tap</desc><type>water</type><ele>710</ele>'
    + '</wpt><wpt lat="41.2" lon="-2.2" /></gpx>';
  const out = parsePoiText(gpx, { typeKeys: TYPE_KEYS });
  assert.equal(out.format, 'gpx');
  assert.equal(out.pois.length, 1, 'an unnamed self-closing wpt has no name to store, so it is dropped');
  assert.equal(out.invalid, 1);
  assert.equal(out.pois[0].name, 'Café & Bar');
  assert.equal(out.pois[0].pointType, 'water');
  assert.equal(out.pois[0].note, 'Water tap');
  assert.equal(out.pois[0].elev, 710);
});

test('a row with no name or out-of-range coordinates is dropped, not repaired', () => {
  const out = parsePoiText(JSON.stringify([
    { name: 'Fine', lat: 40, lon: -3 },
    { name: '', lat: 40, lon: -3 },
    { name: 'Off the planet', lat: 99, lon: 0 },
    { name: 'No coords' },
  ]), {});
  assert.equal(out.pois.length, 1);
  assert.equal(out.pois[0].name, 'Fine');
  assert.equal(out.invalid, 3);
});

test('every stored field is bounded the way the server bounds it', () => {
  const out = parsePoiText(JSON.stringify([{
    name: 'n'.repeat(400),
    lat: 40,
    lon: -3,
    note: 'x'.repeat(2000),
    customPointType: 'c'.repeat(400),
  }]), {});
  const poi = out.pois[0];
  assert.equal(poi.name.length, 120);
  assert.equal(poi.note.length, 500);
  assert.equal(poi.customPointType.length, 80);
});

test('one import cannot exceed the server ceiling, and says how many it dropped', () => {
  const rows = [];
  for (let i = 0; i < POI_IMPORT_MAX_ROWS + 7; i++) rows.push({ name: 'P' + i, lat: 40, lon: -3 });
  const out = parsePoiText(JSON.stringify(rows), {});
  assert.equal(out.pois.length, POI_IMPORT_MAX_ROWS);
  assert.equal(out.truncated, 7);
});

test('a file that is neither GeoJSON nor GPX is refused, not half-read', () => {
  assert.equal(parsePoiText('hello world', {}).format, 'unknown');
  assert.equal(parsePoiText('', {}).format, 'unknown');
  assert.equal(parsePoiText('{"broken": ', {}).format, 'unknown');
  assert.equal(parsePoiText('<gpx><trkpt lat="1" lon="2"></trkpt></gpx>', {}).format, 'unknown',
    'track points are a route, not places');
});

test('an export round-trips: the text the panel writes is text the importer reads', () => {
  const saved = [
    { id: 'p1', name: 'Fuente', lat: 40.4168, lon: -3.7038, pointType: 'water', note: 'All year' },
    { id: 'p2', name: 'Bivy', lat: 41.1, lon: -2.9, customPointType: 'Refugio', elev: 1200 },
  ];
  const text = toGeoJson(saved);
  assert.ok(text && text.indexOf('"FeatureCollection"') !== -1);
  const back = parsePoiText(text, { typeKeys: TYPE_KEYS });
  assert.equal(back.format, 'geojson');
  assert.deepEqual(back.pois, [
    { name: 'Fuente', lat: 40.4168, lon: -3.7038, pointType: 'water', note: 'All year' },
    { name: 'Bivy', lat: 41.1, lon: -2.9, customPointType: 'Refugio', elev: 1200 },
  ]);
});

test('an export with nothing storable is null, so the caller can say so', () => {
  assert.equal(toGeoJson([]), null);
  assert.equal(toGeoJson([{ name: 'No position' }]), null);
  assert.equal(toGeoJson(null), null);
});

test('the de-duplication key is name + coordinates at ~1 m, case-insensitively', () => {
  assert.equal(poiKey({ name: ' Spring ', lat: 40.1234567, lon: -3.7 }), poiKey({ name: 'spring', lat: 40.1234568, lon: -3.7 }));
  assert.notEqual(poiKey({ name: 'Spring', lat: 40.1234, lon: -3.7 }), poiKey({ name: 'Spring', lat: 40.1235, lon: -3.7 }));
  assert.equal(poiKey({ name: '', lat: 40, lon: -3 }), '');
  assert.equal(poiKey({ name: 'Spring', lat: NaN, lon: -3 }), '');
});

test('XML entities decode without a DOM', () => {
  assert.equal(decodeXmlText('Caf&eacute; &#233; &#xE9; &amp; &lt;b&gt;'), 'Café é é & <b>');
});
