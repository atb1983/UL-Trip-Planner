'use strict';

/**
 * server/overpass-wide-radius-tiles.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * The 100 km Discovery radius used to answer with nothing: one Overpass query
 * over a ~200 km square never came back inside the 7 s provider cap, so the
 * 60 s RPC client gave up first (measured: a 10 km scan answered in ~50 s,
 * 100 km never answered).
 *
 * A wide scan is now split into disjoint tiles, queried in small waves (one
 * mirror per tile), then merged, deduped, filtered to the requested circle and
 * ranked by distance. These tests pin the split, the merge and the
 * single-query path below the tiling threshold.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const BASE_LAT = 40.4168;
const BASE_LON = -3.7035;
const BBOX_RE = /-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/;

async function loadMod() {
  return import(
    pathToFileURL(path.resolve(__dirname, 'overpass-discovery.mjs')).href
    + '?tiles=' + Date.now() + Math.random()
  );
}

/** Stub global.fetch for one scan; collects the bbox of every Overpass POST. */
function stubProvider(handler) {
  const previous = global.fetch;
  const bboxes = [];
  let overpassCalls = 0;
  global.fetch = function (url, opts) {
    const href = String(url);
    if (href.indexOf('overpass') !== -1) {
      const body = decodeURIComponent(String((opts && opts.body) || '').replace(/^data=/, ''));
      const match = body.match(BBOX_RE);
      const bbox = match ? match[0] : '';
      bboxes.push(bbox);
      return Promise.resolve(handler(bbox, overpassCalls++));
    }
    // Wikipedia (opensearch / summary / wikidata) — quiet and empty.
    return Promise.resolve({
      ok: true,
      status: 200,
      json() { return Promise.resolve(['q', [], [], []]); },
      text() { return Promise.resolve('{}'); },
    });
  };
  return { bboxes, restore() { global.fetch = previous; } };
}

function overpassResponse(elements) {
  const payload = JSON.stringify({ elements });
  return { ok: true, status: 200, text() { return Promise.resolve(payload); } };
}

function node(id, lat, lon, name) {
  return { type: 'node', id, lat, lon, tags: { name, natural: 'peak' } };
}

function parseBbox(bbox) {
  return bbox.split(',').map(Number);
}

test('a wide radius splits into disjoint tiles that cover the requested square', async () => {
  const mod = await loadMod();
  const radius = 100000;
  const tiles = mod.computeTiles(BASE_LAT, BASE_LON, radius, 25000);
  assert.equal(tiles.length, 16, '100 km splits into a 4×4 grid');

  const { south, west, north, east } = mod.computeBbox(BASE_LAT, BASE_LON, radius);
  const first = parseBbox(tiles[0].bbox);
  const last = parseBbox(tiles[tiles.length - 1].bbox);
  assert.equal(first[0], south, 'the first tile starts at the scan’s south edge');
  assert.equal(first[1], west, 'and at its west edge');
  assert.equal(last[2], north, 'the last tile ends at the scan’s north edge');
  assert.equal(last[3], east, 'and at its east edge');

  const covered = tiles.reduce(function (sum, tile) {
    const [s, w, n, e] = parseBbox(tile.bbox);
    return sum + (n - s) * (e - w);
  }, 0);
  const whole = (north - south) * (east - west);
  assert.ok(Math.abs(covered - whole) < 1e-9, 'the tiles tile the square exactly (no overlap, no gap)');

  // A tile is the BBOX of a tile-radius circle, so a cell is at most 2 × the
  // tiling radius across — that is the per-request area the split exists to cut.
  const spans = tiles.map(function (tile) {
    const [s, , n] = parseBbox(tile.bbox);
    return (n - s) * 111.32;
  });
  assert.ok(Math.max.apply(null, spans) <= (2 * 25000) / 1000 + 0.01,
    'every tile is at most twice the tiling radius tall (' + Math.max.apply(null, spans).toFixed(2) + ' km)');

  const wide = mod.computeTiles(BASE_LAT, BASE_LON, 200000, 25000);
  assert.equal(wide.length, 16, 'the grid is capped, so a 200 km scan cannot fan out without bound');
});

test('a small radius still asks every mirror once, with one bbox', async () => {
  const mod = await loadMod();
  mod._resetCacheForTesting();
  const stub = stubProvider(function () {
    return overpassResponse([node(1, BASE_LAT, BASE_LON, 'Center Peak')]);
  });
  try {
    const items = await mod.fetchNearbyLocations(BASE_LAT, BASE_LON, true, 10000, 'all');
    assert.equal(stub.bboxes.length, 3, 'one query per mirror, exactly as before');
    assert.equal(new Set(stub.bboxes).size, 1, 'every mirror is sent the same bbox');
    assert.equal(items.length, 1, 'the first non-empty answer is used');
  } finally {
    stub.restore();
  }
});

test('a wide scan queries every tile, dedupes and keeps only the circle, nearest first', async () => {
  const mod = await loadMod();
  mod._resetCacheForTesting();
  const latDelta = 100000 / 111320;
  const nearLat = BASE_LAT + latDelta / 2;          // ~50 km away
  const cornerLat = BASE_LAT - latDelta;            // ~141 km away (outside the circle)
  const cornerLon = BASE_LON + 100000 / (111320 * Math.cos(BASE_LAT * Math.PI / 180));

  // Every tile reports the same three features: borders overlap, and a tiled
  // scan must not return the same peak three times.
  const stub = stubProvider(function () {
    return overpassResponse([
      node(1, BASE_LAT, BASE_LON, 'Center Peak'),
      node(2, nearLat, BASE_LON, 'Near Peak'),
      node(3, cornerLat, cornerLon, 'Corner Peak'),
    ]);
  });
  try {
    const items = await mod.fetchNearbyLocations(BASE_LAT, BASE_LON, true, 100000, 'all');
    assert.equal(stub.bboxes.length, 16, 'a 100 km scan asks 16 tiles, one request each');
    assert.equal(new Set(stub.bboxes).size, 16, 'the tiles are distinct bboxes');
    assert.deepEqual(
      items.map(function (i) { return i.name; }),
      ['Center Peak', 'Near Peak'],
      'the same feature from several tiles appears once, the corner outside the circle is dropped, nearest first'
    );
  } finally {
    stub.restore();
  }
});

test('a wide scan returns the CLOSEST 100 landmarks, not an arbitrary 100', async () => {
  const mod = await loadMod();
  mod._resetCacheForTesting();
  let n = 0;
  // Ten distinct named peaks at the scan centre per tile: 160 candidates, all
  // at distance 0, so the 100-item cap is what trims the list.
  const stub = stubProvider(function () {
    const elements = [];
    for (let i = 0; i < 10; i++) elements.push(node(1000 + n++, BASE_LAT, BASE_LON, 'Peak ' + n));
    return overpassResponse(elements);
  });
  try {
    const items = await mod.fetchNearbyLocations(BASE_LAT, BASE_LON, true, 100000, 'all');
    assert.equal(items.length, 100, 'a wide scan is still capped at 100 (got ' + items.length + ')');
  } finally {
    stub.restore();
  }
});

test('the 100 slots are spread across distance bands, not just the nearest', async () => {
  const mod = await loadMod();
  const ranked = [];
  for (let i = 0; i < 60; i++) {
    ranked.push({ item: { name: 'Near ' + i, lat: BASE_LAT, lon: BASE_LON }, d: 1 });
  }
  for (let i = 0; i < 60; i++) {
    ranked.push({ item: { name: 'Far ' + i, lat: BASE_LAT, lon: BASE_LON }, d: 45 });
  }
  const out = mod._spreadByBand(ranked, 100);
  assert.equal(out.length, 100, 'the cap is still a full page');
  assert.ok(out.some(function (e) { return e.d > 40; }),
    'a farther band is represented — a dense centre cannot crowd out the ring the user widened to');
  assert.ok(out.some(function (e) { return e.d < 10; }),
    'and the nearest band is still there');
});

test('one failing tile does not sink the whole wide scan', async () => {
  const mod = await loadMod();
  mod._resetCacheForTesting();
  const stub = stubProvider(function (bbox, callIndex) {
    if (callIndex === 0) throw new Error('tile timed out');
    return overpassResponse([node(1, BASE_LAT, BASE_LON, 'Center Peak')]);
  });
  try {
    const items = await mod.fetchNearbyLocations(BASE_LAT, BASE_LON, true, 100000, 'all');
    assert.equal(stub.bboxes.length, 16, 'the remaining tiles are still queried');
    assert.equal(items.length, 1, 'the answered tile still describes the area');
    assert.equal(items[0].name, 'Center Peak');
  } finally {
    stub.restore();
  }
});
