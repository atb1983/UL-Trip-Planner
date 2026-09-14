/**
 * surface.mjs — the surface extension contract (guard + non-clobber)
 * =======
 *
 * Pairs with js/components/map-leaflet/surface.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/surface.tests.js
 */

'use strict';

const path = require('path');
const { loadSeam, coreWindow, source } = require(
  path.join(__dirname, '..', '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));

let pass = 0;
const failures = [];
function check(cond, msg) { if (cond) pass++; else failures.push(msg); }
function report(label) {
  console.log(`\n${label}: ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  ✗ ' + f));
  process.exitCode = failures.length ? 1 : 0;
}

/** Every member a seam must put on the surface, with its expected typeof. */
function checkSurface(win, expected, seam) {
  const surface = win.mapLeaflet;
  for (const [name, kind] of Object.entries(expected)) {
    check(typeof surface[name] === kind,
      `${seam} registers ${name} (${kind}) on window.mapLeaflet`);
  }
  check(surface.__mapLeafletCore === true,
    `${seam} extends the CORE surface (stamp present)`);
}

// Mock Leaflet: only the calls the seams make, so a seam that reaches for
// something real fails loudly here instead of silently passing.
const L = {
  polyline: (latlngs, style) => ({ latlngs, style }),
  layerGroup: () => ({ _layers: [], addTo() { return this; }, addLayer(l) { this._layers.push(l); }, clearLayers() { this._layers = []; } }),
  circleMarker: (latlng, opts) => ({ latlng, opts, bindTooltip() { return this; } }),
};

{
  const bare = { console: console };
  loadSeam('js/components/map-leaflet/surface.mjs', bare);
  let threw = '';
  try { bare.mapSurface(); } catch (e) { threw = e.message; }
  check(/window\.mapLeaflet is missing/.test(threw),
    'mapSurface() throws when the classic map core has not run (include-order contract)');
}

{
  // A page/sandbox stub carries NO core stamp → the seams leave it alone.
  const win = { console: console, mapLeaflet: { custom: () => 'mine' } };
  loadSeam('js/components/map-leaflet/surface.mjs', win);
  win.provide({ custom: () => 'clobbered', extra: () => 'new' });
  check(win.mapLeaflet.custom() === 'mine', 'provide() never replaces an existing member');
  check(win.mapLeaflet.extra === undefined, 'provide() does not extend an unstamped (stub) surface');
}

{
  const win = coreWindow({ existing: 1 });
  loadSeam('js/components/map-leaflet/surface.mjs', win);
  win.provide({ fresh: 'yes', existing: 2 });
  check(win.mapLeaflet.fresh === 'yes', 'provide() fills a missing member on the core surface');
  check(win.mapLeaflet.existing === 1, 'provide() still never clobbers an existing member');
  check(win.mapLeaflet.__mapLeafletCore === true, 'the core stamp is readable by the seams');
  check(Object.keys(win.mapLeaflet).indexOf('__mapLeafletCore') === -1,
    'the core stamp stays non-enumerable (not part of the public surface)');
}

report('map-leaflet/surface');
