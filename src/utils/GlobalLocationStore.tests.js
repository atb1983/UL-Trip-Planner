'use strict';

/**
 * GlobalLocationStore.tests.js
 * ────────────────────────────
 * The coordinate-label predicates (`stripGeocoderFallbackName`,
 * `isCoordLikeName`, `placeLabel`) are the canonical answer to "is this a
 * place name or just its coordinates?". Four surfaces ask that question —
 * the topbar location badge (ChromeMounts), the set-location picker,
 * MapPanel and the dashboard Map widget — and a divergence between them is
 * a user-visible bug: the Map widget painted `3` on its pin because
 * "38.9838, -3.9305" was treated as a name and contributed its initial.
 *
 * These assertions pin the shapes the reverse geocoder actually emits, so
 * the four consumers can converge on this one implementation.
 */

const assert = require('node:assert/strict');

(async () => {
  const { globalLocationStore } = await import('./GlobalLocationStore.mjs');
  const { stripGeocoderFallbackName, isCoordLikeName, placeLabel } = globalLocationStore;

  assert.equal(typeof stripGeocoderFallbackName, 'function', 'stripGeocoderFallbackName exported');
  assert.equal(typeof isCoordLikeName, 'function', 'isCoordLikeName exported');
  assert.equal(typeof placeLabel, 'function', 'placeLabel exported');

  // ── The internal fallback marker is stripped, never shown ──────────────
  assert.equal(
    stripGeocoderFallbackName('(no-server-geocoder) 38.9839, -3.9305'),
    '38.9839, -3.9305',
    'the reverse-geocoder fallback marker is stripped for display'
  );
  assert.equal(
    stripGeocoderFallbackName('(NO-SERVER-GEOCODER) 38.9839, -3.9305'),
    '38.9839, -3.9305',
    'the marker match is case-insensitive'
  );
  assert.equal(stripGeocoderFallbackName('Madrid'), 'Madrid', 'a real name is untouched');
  assert.equal(stripGeocoderFallbackName(null), '', 'null normalises to empty');
  assert.equal(
    stripGeocoderFallbackName('Outing in (no-server-geocoder)'),
    'Outing in (no-server-geocoder)',
    'the marker is a PREFIX contract only — a mid-string occurrence is not this token'
  );

  // ── What counts as a coordinate label ─────────────────────────────────
  assert.equal(isCoordLikeName('38.9838, -3.9305'), true, 'plain decimal pair');
  assert.equal(isCoordLikeName('(no-server-geocoder) 38.9839, -3.9305'), true, 'marker-prefixed pair');
  assert.equal(isCoordLikeName('38.9838,-3.9305'), true, 'no space after the comma');
  assert.equal(isCoordLikeName('38.9838; -3.9305'), true, 'semicolon separator');
  assert.equal(isCoordLikeName('38.9838°, -3.9305°'), true, 'degree signs');
  assert.equal(isCoordLikeName('-3.9305, 38.9838'), true, 'negative-first ordering');
  // Deliberately NOT accepted: a bare space separator. Every surface renders a
  // coordinate pair as "lat, lon" (`lat.toFixed(4) + ', ' + lon.toFixed(4)`),
  // so a comma/semicolon is required — otherwise two space-separated numbers
  // inside a real place name would be mistaken for a coordinate label.
  assert.equal(isCoordLikeName('38.9838 -3.9305'), false, 'space-only separation is not a coordinate label');

  assert.equal(isCoordLikeName('Madrid'), false, 'a place name is not a coordinate label');
  assert.equal(isCoordLikeName('Trailhead, Madrid'), false, 'a comma-separated name is not a pair');
  assert.equal(isCoordLikeName('40.4100, -3.7000 Trailhead'), false, 'a name FOLLOWING the pair wins');
  assert.equal(isCoordLikeName('3'), false, 'a lone number is not a pair');
  assert.equal(isCoordLikeName(''), false, 'empty is not a coordinate label');
  assert.equal(isCoordLikeName(null), false, 'null is not a coordinate label');
  assert.equal(isCoordLikeName(undefined), false, 'undefined is not a coordinate label');

  // ── placeLabel: what a surface may show as a NAME ─────────────────────
  assert.equal(placeLabel('Madrid'), 'Madrid', 'a real place name passes through');
  assert.equal(placeLabel('38.9838, -3.9305'), '', 'a bare coordinate pair yields no name');
  assert.equal(
    placeLabel('(no-server-geocoder) 38.9839, -3.9305'),
    '',
    'a marker-prefixed pair yields no name (so callers fall back to their own copy)'
  );
  assert.equal(placeLabel(''), '', 'empty yields no name');
  assert.equal(placeLabel(null), '', 'null yields no name');
  assert.equal(placeLabel('   '), '', 'whitespace yields no name');

  console.log('GlobalLocationStore.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
