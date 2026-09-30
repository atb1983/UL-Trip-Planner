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

// The store writes through `window.localStorage` and seeds itself from it at
// module load, so a Node run needs a stub installed BEFORE the import. Without
// one the suite can only test the pure predicates — which is exactly how the
// read-side seams (`homeLabel`, `isHomeCoords`) could have gone untested while
// every surface depended on them.
const _mem = Object.create(null);
globalThis.window = {
  localStorage: {
    getItem(k) { return Object.prototype.hasOwnProperty.call(_mem, k) ? _mem[k] : null; },
    setItem(k, v) { _mem[k] = String(v); },
    removeItem(k) { delete _mem[k]; },
  },
  addEventListener() { /* cross-tab sync is a no-op in the stub */ },
};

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

  // ── homeLabel: what the home base is CALLED ──────────────────────────
  // User request: anywhere the app shows the Set Location (home base) it
  // should show the place NAME — reading as "Home" when reverse-geocoding
  // never resolved one — and never the coordinates. Four surfaces were
  // answering independently and disagreed (one returned `loc.name` raw, one
  // fell back to a rounded coordinate pair AS A LABEL, the trip designer
  // matched home by proximity and said "My location"). This is the one answer.
  const { homeLabel, isHomeCoords } = globalLocationStore;
  assert.equal(typeof homeLabel, 'function', 'homeLabel exported');
  assert.equal(typeof isHomeCoords, 'function', 'isHomeCoords exported');

  const store = globalLocationStore;
  {
    // 1. A resolved place name is the label, and the fallback is never used.
    store.setHomeLocation({ lat: 40.4168, lon: -3.7038 }, 'Madrid');
    assert.equal(homeLabel({ fallback: 'Home' }), 'Madrid',
      'a resolved place name is the label (the fallback is not consulted)');
    assert.equal(homeLabel(), 'Madrid',
      'the fallback is optional — a named home needs none');

    // 2. No resolved name → the caller's own localized word. The store holds
    //    no copy, so this is the surface's word, not a hardcoded English one.
    store.setHomeLocation({ lat: 40.4168, lon: -3.7038 }, '40.4168, -3.7038');
    assert.equal(homeLabel({ fallback: 'Home' }), 'Home',
      'a coordinate-only home is CALLED "Home", never its coordinates');
    assert.equal(homeLabel({ fallback: 'Casa' }), 'Casa',
      'the fallback is the caller\'s word (a Spanish surface says "Casa")');
    assert.equal(homeLabel(), '',
      'with no fallback a coordinate-only home yields no label, not a coordinate pair');
    assert.ok(homeLabel({ fallback: 'Home' }).indexOf(',') === -1,
      'the label never contains a coordinate separator');

    // 3. The internal marker form is the same state as a bare pair.
    store.setHomeLocation({ lat: 38.9838, lon: -3.9305 }, '(no-server-geocoder) 38.9838, -3.9305');
    assert.equal(homeLabel({ fallback: 'Home' }), 'Home',
      'the marker-prefixed pair is also called "Home" (the marker is plumbing)');

    // 4. No home set at all → no label. A surface shows its "Set location" CTA
    //    in that state, so "Home" here would be a claim about nothing.
    //
    //    Measured on a FRESH module instance, which is the real "never set"
    //    state. Deliberately not asserted in-process: `getHomeLocation()`
    //    re-reads storage but does not CLEAR the in-memory coords when a key
    //    disappears, so after a set-then-remove the store still reports the last
    //    home until reload. That is existing behaviour, unchanged here — but it
    //    is why this case cannot be written the obvious way.
    window.localStorage.removeItem('user_location_coords');
    window.localStorage.removeItem('user_location_name');
    window.localStorage.removeItem('td_home_location');
    const fresh = (await import('./GlobalLocationStore.mjs?empty=' + Date.now())).globalLocationStore;
    assert.equal(fresh.getHomeLocationFlat(), null, 'a store with no storage reports no home');
    assert.equal(fresh.homeLabel({ fallback: 'Home' }), '',
      'with no home base set there is nothing to call it');
    assert.equal(fresh.isHomeCoords(38.9839, -3.9306), false,
      'and no point is home');

    // ── isHomeCoords: the ±0.005 home test, now owned here ─────────────
    store.setHomeLocation({ lat: 38.9839, lon: -3.9306 }, 'Madrid');
    assert.equal(isHomeCoords(38.9839, -3.9306), true, 'the exact home point is home');
    assert.equal(isHomeCoords(38.9840, -3.9306), true,
      'a point within the 2-decimal display precision is home');
    assert.equal(isHomeCoords(40.4168, -3.7038), false, 'a foreign place is not home');
    assert.equal(isHomeCoords('38.9839', -3.9306), false, 'a string latitude is not a point');
    assert.equal(isHomeCoords(NaN, -3.9306), false, 'NaN is not a point');
  }

  console.log('GlobalLocationStore.tests.js: all assertions passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
