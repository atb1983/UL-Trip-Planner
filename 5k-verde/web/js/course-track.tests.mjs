import test from 'node:test';
import assert from 'node:assert/strict';
import { geojsonToLatLngs, parseGpxTrack, decodePolyline } from './course-track.js';

test('geojsonToLatLngs swaps GeoJSON [lng, lat] to Leaflet [lat, lng]', () => {
  assert.deepEqual(geojsonToLatLngs({ type: 'LineString', coordinates: [[-3.9145, 38.9878], [-3.9096, 38.9937]] }), [
    [38.9878, -3.9145],
    [38.9937, -3.9096],
  ]);
  assert.deepEqual(geojsonToLatLngs({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [[[1, 2], [3, 4]]] } }), [[2, 1], [4, 3]]);
  assert.deepEqual(geojsonToLatLngs(null), []);
});

test('parseGpxTrack reads trkpt attributes in any order', () => {
  const gpx = '<gpx><trk><trkseg><trkpt lat="38.5" lon="-3.9"></trkpt><trkpt lon="-3.8" lat="38.6"/></trkseg></trk></gpx>';
  assert.deepEqual(parseGpxTrack(gpx), [[38.5, -3.9], [38.6, -3.8]]);
  assert.deepEqual(parseGpxTrack(''), []);
});

test('decodePolyline decodes standard example and rejects invalid input', () => {
  const points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(points.length, 3);
  assert.ok(Math.abs(points[0][0] - 38.5) < 1e-4);
  assert.ok(Math.abs(points[0][1] - -120.2) < 1e-4);
  assert.ok(Math.abs(points[1][0] - 40.7) < 1e-4);
  assert.ok(Math.abs(points[2][1] - -126.453) < 1e-4);
  assert.throws(() => decodePolyline('_p~iF~ps|'), /INVALID_POLYLINE/);
});
