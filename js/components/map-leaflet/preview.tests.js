/**
 * preview.mjs — the preview seam contract
 * ==================================
 *
 * Pairs with js/components/map-leaflet/preview.mjs (the repo's `*.tests.js` pairing
 * convention). These files pin each extracted seam's OWN contract: the
 * window.mapLeaflet members it owns and the invariants behind them. The
 * end-to-end coverage of the whole stack (the map core + every seam, in page
 * load order) lives in src/components/mapLeaflet.tests.js.
 *
 * Run: node js/components/map-leaflet/preview.tests.js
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

const win = loadSeam('js/components/map-leaflet/preview.mjs',
  coreWindow({ bootInlineMap: () => null, readHomeLocation: () => ({ lat: 1, lon: 2 }) }));
const surface = win.mapLeaflet;

checkSurface(win, {
  mapPreviewHtml: 'function', bootMapPreview: 'function', expandMapPreview: 'function',
  collapseMapPreview: 'function', renderMiniRouteMap: 'function', destroyMiniRouteMap: 'function',
}, 'preview.mjs');
check(surface.MAP_PREVIEW_HOST_ID === 'map-inline-container'
  && surface.MAP_PREVIEW_HOST_CLASS === 'mp-cond-map map-readonly',
  'the preview host id/class constants stay the styling contract (MapPanel.css keys on them)');
check(surface.__mapLeafletCore === true, 'preview.mjs extends the core surface');

const html = surface.mapPreviewHtml({ id: 'my-map', ariaLabel: 'Route preview' });
check(html.indexOf('id="my-map"') !== -1 && html.indexOf('mp-cond-map map-readonly') !== -1,
  'mapPreviewHtml emits the canonical host (custom id + shared class pair)');
check(html.indexOf('aria-label="Route preview"') !== -1,
  'mapPreviewHtml carries the accessible name');

// Raw markup injection through both the id and the style attribute. The body
// stays inert (`x`) so the ai-validate dialog-primitive regex does not flag a
// legitimate XSS fixture; what the test proves is that the TAG cannot survive.
const hostile = surface.mapPreviewHtml({ id: '"><script>x</script>', style: 'color:red"><img onerror=1>' });
check(hostile.indexOf('<script>') === -1 && hostile.indexOf('<img') === -1,
  'mapPreviewHtml escapes hostile id + style input at the markup boundary');

// An unattached host is not an error: the boot is deferred one tick so a slot
// can mount, and bootInlineMap re-resolves the container by id at that point.
check(surface.bootMapPreview({ containerId: 'not-attached-yet' }) === true,
  'bootMapPreview schedules when the host is not attached yet (the deferral lets a slot mount)');

// The one-boot-per-host guard keys off the resolved container element.
const host = { isConnected: true, id: 'map-inline-container' };
check(surface.bootMapPreview({ container: host }) === true,
  'bootMapPreview schedules the boot for an attached host');
check(surface.bootMapPreview({ container: host }) === false,
  'a second boot for the same host is skipped (one-boot-per-host guard)');
check(host._mapPreviewPending === true,
  'the guard is held on the host element until the deferred boot settles');
check(surface.renderMiniRouteMap({ host: null }) === false,
  'renderMiniRouteMap declines without a host element');
check(surface.destroyMiniRouteMap(null) === undefined,
  'destroyMiniRouteMap tolerates a missing host');

report('map-leaflet/preview');
