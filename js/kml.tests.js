/**
 * js/kml.tests.js — unit tests for the KML/KMZ route importer (PR-TF.26).
 *
 * Covers:
 *   1. Placemark Point → waypoint (lon,lat[,alt] coordinates).
 *   2. Placemark LineString → vertices.
 *   3. gx:Track (lon lat alt) → waypoints.
 *   4. Naming — nearest <name> per placemark, default "WP n".
 *   5. Truncation to limit + dest marking on tail.
 *   6. Deduplication of identical coordinate pairs.
 *   7. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.KmlParser, so it loads through a vm sandbox.
 *
 * Run: node js/kml.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadKml() {
  const src = fs.readFileSync(path.join(__dirname, 'kml.mjs'), 'utf8');
  const win = { KmlParser: undefined };
  const sb = {
    console: console,
    window: win,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {}, // no DOMParser → regex path
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.KmlParser;
}

const KP = loadKml();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>Trail</name>
    <Folder>
      <Placemark>
        <name>Start Point</name>
        <Point><coordinates>-122.4194,37.7749,0</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Route</name>
        <LineString>
          <tessellate>1</tessellate>
          <coordinates>-122.42,37.775 -122.41,37.78 -122.40,37.79</coordinates>
        </LineString>
      </Placemark>
      <Placemark>
        <name>Track</name>
        <gx:Track>
          <gx:coord>-122.38 37.81 0</gx:coord>
          <gx:coord>-122.37 37.82 0</gx:coord>
        </gx:Track>
      </Placemark>
      <Placemark>
        <name>NoCoords</name>
        <Description>placeholder</Description>
      </Placemark>
    </Folder>
  </Document>
</kml>`;

// ── Point parsing ─────────────────────────────────────────────────
group('parse: Placemark Point', (t) => {
  const r = KP.parse(KML);
  const first = r.waypoints[0];
  assert(t, first && Math.abs(first.lat - 37.7749) < 1e-4, 'Point lat parsed correctly');
  assert(t, first && Math.abs(first.lon - (-122.4194)) < 1e-4, 'Point lon parsed correctly');
  assert(t, first && first.name === 'Start Point', 'Point takes placemark name');
});

// ── LineString parsing ────────────────────────────────────────────
group('parse: LineString', (t) => {
  const r = KP.parse(KML);
  const route = r.waypoints.filter((w) => w.name === 'Route');
  assert(t, route.length === 3, 'LineString yields all vertices');
  assert(t, Math.abs(route[0].lat - 37.775) < 1e-4, 'first vertex lat');
  assert(t, Math.abs(route[2].lon - (-122.40)) < 1e-4, 'last vertex lon');
});

// ── gx:Track parsing ──────────────────────────────────────────────
group('parse: gx:Track', (t) => {
  const r = KP.parse(KML);
  const trk = r.waypoints.filter((w) => w.name === 'Track');
  assert(t, trk.length === 2, 'gx:Track yields each coord');
  assert(t, Math.abs(trk[0].lat - 37.81) < 1e-4 && Math.abs(trk[0].lon - (-122.38)) < 1e-4, 'track coord parsed');
});

// ── Real altitude elevation ───────────────────────────────────────
group('parse: real altitude preserved (lon,lat,alt + gx:coord)', (t) => {
  const r = KP.parse(`<kml><Document>
    <Placemark><name>P</name><Point><coordinates>-122.42,37.77,250</coordinates></Point></Placemark>
    <Placemark><name>LS</name><LineString><coordinates>-122.40,37.79,100 -122.39,37.80,200</coordinates></LineString></Placemark>
    <Placemark><name>T</name><gx:Track><gx:coord>-122.38 37.81 400</gx:coord></gx:Track></Placemark>
  </Document></kml>`);
  assert(t, r.waypoints.length === 4, 'all points parsed');
  assert(t, r.waypoints[0].elev === 250, 'Point altitude parsed');
  assert(t, r.waypoints[1].elev === 100 && r.waypoints[2].elev === 200, 'LineString altitudes parsed');
  assert(t, r.waypoints[3].elev === 400, 'gx:coord altitude parsed');
  // Two-coordinate form carries no elev key at all (no fabricated values).
  const two = KP.parse('<Placemark><Point><coordinates>1,2</coordinates></Point></Placemark>');
  assert(t, two.waypoints[0].elev == null, '2-coordinate points leave no elev key');
});

// ── Ordering / dedupe / naming defaults ───────────────────────────
group('parse: ordering, dedupe, defaults', (t) => {
  const r = KP.parse(KML);
  // total: Point(1) + LineString(3) + Track(2) = 6 distinct points
  assert(t, r.waypoints.length === 6, 'all unique points collected');
  // F7: `total` mirrors GpxParser's pre-cap count so KML imports report the
  // honest "N of M" truncation note.
  assert(t, r.total === 6, 'reports the pre-cap total (F7)');
  // last waypoint typed as dest (finalize semantics)
  assert(t, r.waypoints[r.waypoints.length - 1].type === 'dest', 'trailing waypoint is dest');
  const dupe = KP.parse('<Placemark><Point><coordinates>1,2</coordinates></Point></Placemark>' +
                        '<Placemark><Point><coordinates>1,2</coordinates></Point></Placemark>');
  assert(t, dupe.waypoints.length === 1, 'duplicate coordinate pairs deduped');
});

// ── Truncation to limit ───────────────────────────────────────────
group('parse: truncation to limit', (t) => {
  let many = '';
  for (let i = 0; i < 20; i++) many += '<Placemark><name>p' + i + '</name><Point><coordinates>' + i + ',' + (i + 1) + '</coordinates></Point></Placemark>';
  const r = KP.parse('<kml>' + many + '</kml>', { limit: 5 });
  assert(t, r.waypoints.length === 5, 'truncates above limit');
  assert(t, r.truncatedTo === 5, 'reports truncatedTo=5');
  assert(t, r.total === 20, 'F7: total is the pre-cap count (20), not the capped 5');
  assert(t, r.waypoints[4].type === 'dest', 'truncated tail marked dest');
});

// ── Invalid input ─────────────────────────────────────────────────
group('parse: invalid input', (t) => {
  const r = KP.parse('not kml at all');
  assert(t, r.waypoints.length === 0, 'garbage input yields zero waypoints');
  assert(t, Array.isArray(r.waypoints), 'returns { waypoints: [] } shape');
});

// ── Exposure contract ─────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof KP.parse === 'function', 'parse exported');
  const src = fs.readFileSync(path.join(__dirname, 'kml.mjs'), 'utf8');
  assert(t, /window\.KmlParser\s*=/.test(src), 'attaches window.KmlParser');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);