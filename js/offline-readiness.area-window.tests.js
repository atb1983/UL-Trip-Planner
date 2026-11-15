/**
 * offline-readiness.area-window.tests.js — the area's zoom window is remembered.
 *
 * The bug this pins: a tile is cached by z/x/y, but the window an area was
 * priced, probed and warmed at was refitted from the current trip's bbox every
 * time. The same start point in a new trip therefore asked for different zoom
 * levels, every already-stored tile was a miss, and the map had to be
 * downloaded again.
 *
 * Run: node js/offline-readiness.area-window.tests.js
 */
'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

let passed = 0, failed = 0;
function assert(cond, msg) { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } }

(async function main() {
  const mem = {};
  globalThis.window = globalThis;
  globalThis.localStorage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; },
  };
  globalThis.mapLeaflet = {
    countTilesForBbox: () => 12,
    checkCacheCoverage: async () => ({ state: 'cached', cached: 12, total: 12, missingUrls: [] }),
  };
  const R = await import(pathToFileURL(path.join(__dirname, 'offline-readiness.mjs')).href);

  const bbox = [39.0, -3.9, 39.02, -3.88];
  assert(R.AREA_WINDOW_KEY === 'td_map_area_zoom', 'the area window has one storage key');
  assert(R.areaSignature(bbox) === '39,-3.9,39.02,-3.88', 'signature is a rounded, stable string');
  assert(R.areaSignature([39.0003, -3.9, 39.02, -3.88]) === R.areaSignature([39.0001, -3.9, 39.02, -3.88]),
    'a ~30 m difference is the same area');
  assert(R.areaSignature(null) === '', 'no bbox has no signature');

  const first = R.windowForBbox(bbox);
  assert(typeof mem.td_map_area_zoom === 'string', 'the measured window is persisted');
  const again = R.windowForBbox([39.0002, -3.9, 39.02, -3.88]);
  assert(again.minZoom === first.minZoom && again.maxZoom === first.maxZoom,
    'the same area reuses the stored window instead of re-fitting');
  assert(again.fitZoom === first.fitZoom, 'the fit level travels with the window');

  const est = R.estimateArea(bbox);
  assert(est.minZoom === first.minZoom && est.maxZoom === first.maxZoom,
    'the price is measured with the remembered window');
  const area = await R.readMapArea(bbox);
  assert(area.minZoom === first.minZoom && area.maxZoom === first.maxZoom,
    'the coverage probe uses the same window as the price');

  const forced = R.windowForBbox(bbox, { minZoom: 9, maxZoom: 11 });
  assert(forced.minZoom === 9 && forced.maxZoom === 11, 'an explicit route window still wins');

  mem.td_map_area_zoom = '{broken';
  assert(R.windowForBbox(bbox).minZoom > 0, 'corrupt storage falls back to the fitted window');

  const many = {};
  for (let i = 0; i < 60; i++) many[i] = 'x';
  mem.td_map_area_zoom = JSON.stringify(many);
  R.windowForBbox([40 + 0.01, 1, 40.02, 1.02]);
  const kept = Object.keys(JSON.parse(mem.td_map_area_zoom));
  assert(kept.length <= 40, 'the memory is capped (' + kept.length + ' stored)');

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
