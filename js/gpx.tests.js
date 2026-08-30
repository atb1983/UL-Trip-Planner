/**
 * js/gpx.tests.js — unit tests for the GPX route importer (PR-GPX.1).
 *
 * Covers:
 *   1. <wpt> standalone waypoints.
 *   2. <rtept> route points.
 *   3. <trkpt>→<trkseg>→<trk> track points.
 *   4. Naming — nearest <name> per element, default "WP n".
 *   5. Truncation to limit + dest marking on tail.
 *   6. Deduplication of identical coordinate pairs.
 *   7. Bad types (missing/invalid coords) are skipped.
 *   8. Window/module exposure contract.
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.GpxParser, so it loads through a vm sandbox.
 *
 * Run: node js/gpx.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadGpx() {
  const src = fs.readFileSync(path.join(__dirname, 'gpx.mjs'), 'utf8');
  const win = { GpxParser: undefined };
  const sb = {
    console: console,
    window: win,
    module: { exports: {} },
    document: {}, // no DOMParser → regex path
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.GpxParser;
}

const GP = loadGpx();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test">
  <wpt lat="37.7749" lon="-122.4194"><name>Start Point</name></wpt>
  <rte>
    <rtept lat="37.7750" lon="-122.4190"><name>Route A</name></rtept>
    <rtept lat="37.7800" lon="-122.4100"><name>Route B</name></rtept>
  </rte>
  <trk>
    <name>Track</name>
    <trkseg>
      <trkpt lat="37.7900" lon="-122.4000"><name>Track A</name></trkpt>
      <trkpt lat="37.8000" lon="-122.3900"><name>Track B</name></trkpt>
    </trkseg>
  </trk>
</gpx>`;

// ── wpt parsing ──────────────────────────────────────────────────
group('parse: wpt standalone', (t) => {
  const r = GP.parse(GPX);
  const first = r.waypoints[0];
  assert(t, first && Math.abs(first.lat - 37.7749) < 1e-6, 'wpt lat parsed correctly');
  assert(t, first && Math.abs(first.lon - (-122.4194)) < 1e-6, 'wpt lon parsed correctly');
  assert(t, first && first.name === 'Start Point', 'wpt takes <name>');
  assert(t, first && first.type === 'waypt', 'wpt is waypt type');
});

// ── rtept parsing ────────────────────────────────────────────────
group('parse: rtept', (t) => {
  const r = GP.parse(GPX);
  const route = r.waypoints.filter((w) => w.name === 'Route A' || w.name === 'Route B');
  assert(t, route.length === 2, 'rtept points collected');
  assert(t, Math.abs(route[0].lat - 37.7750) < 1e-6, 'first rtept lat');
});

// ── trkpt parsing ────────────────────────────────────────────────
group('parse: trkpt', (t) => {
  const r = GP.parse(GPX);
  const trk = r.waypoints.filter((w) => w.name === 'Track A' || w.name === 'Track B');
  assert(t, trk.length === 2, 'trkpt points collected');
  assert(t, Math.abs(trk[0].lon - (-122.4000)) < 1e-6, 'first trkpt lon');
});

// ── Real <ele> elevation ────────────────────────────────────────
group('parse: real <ele> elevation preserved', (t) => {
  const elev = GP.parse(`<gpx>
    <wpt lat="1" lon="2"><name>High</name><ele>310.5</ele></wpt>
    <trk><trkseg>
      <trkpt lat="3" lon="4"><ele>420</ele></trkpt>
      <trkpt lat="5" lon="6"><ele>315</ele></trkpt>
    </trkseg></trk>
  </gpx>`);
  assert(t, elev.waypoints.length === 3, 'all points parsed');
  assert(t, elev.waypoints[0].elev === 311, 'wpt <ele> rounded to whole metres');
  assert(t, elev.waypoints[1].elev === 420, 'trkpt <ele> parsed');
  assert(t, elev.waypoints[2].elev === 315, 'second trkpt <ele> parsed');
  // Points without <ele> carry no elev key at all (no fabricated values).
  const none = GP.parse('<gpx><wpt lat="1" lon="2"></wpt></gpx>');
  assert(t, none.waypoints[0].elev == null, 'missing <ele> leaves no elev key');
});

// ── Ordering / dedupe / naming defaults ──────────────────────────
group('parse: ordering, dedupe, defaults', (t) => {
  const r = GP.parse(GPX);
  // total: 1 wpt + 2 rtept + 2 trkpt = 5
  assert(t, r.waypoints.length === 5, 'all unique points collected');
  const ids = r.waypoints.map((w) => w.name);
  // order preserved: wpt first, rtept, then trkpt
  assert(t, ids[0] === 'Start Point' && ids[1] === 'Route A' && ids[3] === 'Track A', 'element order preserved');
  assert(t, r.waypoints[4].type === 'dest', 'trailing waypoint is dest');

  // unnamed point gets default name
  const unnamed = GP.parse('<gpx><trkpt lat="1" lon="2"></trkpt></gpx>');
  assert(t, unnamed.waypoints[0].name === 'WP 1', 'default name WP 1');

  const dupe = GP.parse('<gpx><wpt lat="1" lon="2"></wpt><wpt lat="1" lon="2"></wpt></gpx>');
  assert(t, dupe.waypoints.length === 1, 'duplicate coordinate pairs deduped');
});

// ── Truncation to limit ──────────────────────────────────────────
group('parse: truncation to limit', (t) => {
  let many = '';
  for (let i = 0; i < 20; i++) many += '<wpt lat="' + i + '" lon="' + (i + 1) + '"></wpt>';
  const r = GP.parse('<gpx>' + many + '</gpx>', { limit: 5 });
  assert(t, r.waypoints.length === 5, 'truncates above limit');
  assert(t, r.truncatedTo === 5, 'reports truncatedTo=5');
  assert(t, r.waypoints[4].type === 'dest', 'truncated tail marked dest');
});

// ── Invalid input / bad coords ───────────────────────────────────
group('parse: invalid input', (t) => {
  const r = GP.parse('not gpx at all');
  assert(t, r.waypoints.length === 0, 'garbage input yields zero waypoints');
  assert(t, Array.isArray(r.waypoints), 'returns { waypoints: [] } shape');

  const emptyName = GP.parse('', { limit: 5 });
  assert(t, emptyName.waypoints.length === 0, 'empty input yields zero waypoints');

  // missing lat/lon attrs are skipped
  const bad = GP.parse('<gpx><wpt></wpt><trkpt lat="3" lon="4"></trkpt></gpx>');
  assert(t, bad.waypoints.length === 1, 'elements without valid coords skipped');
});

// ── Exposure contract ────────────────────────────────────────────
group('exposure contract: window attach + modules safe', (t) => {
  assert(t, typeof GP.parse === 'function', 'parse exported');
  const src = fs.readFileSync(path.join(__dirname, 'gpx.mjs'), 'utf8');
  assert(t, /window\.GpxParser\s*=/.test(src), 'attaches window.GpxParser');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);