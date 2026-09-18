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
  // The single-LOCATION sibling of the private route preview (one place, own
  // Leaflet instance) — the Favourites / Discovery detail previews draw it.
  renderLocationPreview: 'function', destroyLocationPreview: 'function',
  locationPinIcon: 'function', makeLocationMarker: 'function',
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
check(surface.renderLocationPreview({ host: null, lat: 1, lon: 1 }) === false
  && surface.renderLocationPreview({ lat: 1, lon: 1 }) === false,
  'renderLocationPreview declines without a host element');
check(surface.destroyLocationPreview(null) === undefined,
  'destroyLocationPreview tolerates a missing host');
// Fail closed: a preview that cannot read a place must not keep showing the
// PREVIOUS one (the detail subpanel swaps the place in place).
const staleHost = { hidden: false, isConnected: true, _tdLeafletMap: null };
check(surface.renderLocationPreview({ host: staleHost, lat: 'x', lon: null }) === false
  && staleHost.hidden === true,
  'an unparseable coordinate hides the host instead of leaving a stale preview');

// ── Canonical LOCATION pin (one place, no route) ─────────────────────
//
// The single-location previews (picker · place details · Set Location · the
// condensed Map card) must never read as a route view. The pin is what carries
// that: a waypoint CHIP paints a NUMBER (or a point-type emoji), so the
// location pin must hold no text at all — a digit anywhere inside this html
// would make a location preview look like waypoint "3" (the dashboard report).
// Style lives in MapPanel.css; the class name is the contract.
check(surface.LOCATION_PIN_CLASS === 'mapview-loc-pin',
  'LOCATION_PIN_CLASS is the styling contract MapPanel.css keys on');
check(['mp-wp-map-marker', 'mapview-dest-marker', 'mapview-multi-pin', 'td-leaflet-start-icon']
  .indexOf(surface.LOCATION_PIN_CLASS) === -1,
  'the location pin class is distinct from every route marker class');

// Minimal Leaflet mocks: only what the pin builders reach for, so a builder
// that starts depending on something real fails here instead of passing.
const Lm = {
  divIcon: (opts) => ({ kind: 'divIcon', opts }),
  marker: (latlng, opts) => ({
    kind: 'marker', latlng, opts, handlers: {},
    on(ev, fn) { this.handlers[ev] = fn; return this; },
    bindTooltip(html, o) { this.tooltip = { html, opts: o }; return this; },
    getElement() { return this.el || (this.el = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }); }
  })
};

const icon = surface.locationPinIcon(Lm);
check(icon && icon.opts.className.indexOf('mapview-loc-pin') === 0,
  'locationPinIcon builds the canonical pin divIcon');
{
  const text = icon.opts.html.replace(/<[^>]*>/g, '').trim();
  check(text === '',
    'the pin html carries NO text — nothing inside it can read as a waypoint number (got ' + JSON.stringify(text) + ')');
}
check(icon.opts.iconAnchor[1] === icon.opts.iconSize[1] - 1,
  'the pin anchors its TAIL TIP on the coordinate rather than its centre');

const marker = surface.makeLocationMarker(Lm, 40.4, -3.7, { label: 'Madrid' });
check(!!marker, 'makeLocationMarker builds the marker');
check(marker.opts.icon.opts.className.indexOf('mapview-loc-pin--pulse') !== -1,
  'the location pin pulses by default');
check(surface.makeLocationMarker(Lm, 40.4, -3.7, { pulse: false }).opts.icon.opts.className.indexOf('--pulse') === -1,
  'pulse:false drops the animation class (static hosts / reduced motion)');

// The pin holds no text, so its accessible name has to live on the element —
// without this a screen reader gets a nameless glyph.
check(typeof marker.handlers.add === 'function', 'the labelled pin wires its element labelling on add');
marker.handlers.add();
const el = marker.getElement();
check(el.attrs.role === 'img' && el.attrs['aria-label'] === 'Madrid',
  'the text-free pin gets role=img + aria-label (a screen reader gets a name)');
check(el.attrs.title === 'Madrid', 'the pin element also carries the hover title');
check(!!marker.tooltip, 'a labelled marker binds a tooltip');
check(surface.makeLocationMarker(Lm, 40.4, -3.7, {}).tooltip === undefined,
  'an unlabelled marker binds no tooltip (nothing to show)');
check(surface.locationPinIcon(null) === null
  && surface.makeLocationMarker(null, 1, 2, { label: 'x' }) === null,
  'both pin builders decline without Leaflet (degraded env, no crash)');

// ── A preview built while its host was HIDDEN must re-measure when it appears ─
//
// User report: a dashboard map card that was collapsed and re-expanded showed a
// CUT-OFF map until the window was resized. Leaflet measures the container once
// at creation and its only automatic re-measure is the browser's own `resize`
// event — a host that is hidden when the preview mounts (display:none) therefore
// keeps drawing into the stale box. Two owners now repair it: a per-host
// ResizeObserver (fires on display:none → a laid-out box, no re-render needed)
// and the per-call size check on the reuse path.
{
  const created = { maps: [], observers: [] };
  function makeHost() {
    return { hidden: true, isConnected: true, clientWidth: 0, clientHeight: 0, _tdLeafletMap: null };
  }
  function makeMap(host) {
    const map = {
      host, calls: [], view: null, _size: { x: 0, y: 0 }, removed: false,
      getSize() { return { x: this._size.x, y: this._size.y }; },
      setView(c, z) { this.view = { c, z }; this.calls.push('setView'); return this; },
      invalidateSize() {
        this.calls.push('invalidateSize');
        this._size = { x: Number(host.clientWidth) || 0, y: Number(host.clientHeight) || 0 };
        return this;
      },
      remove() { this.removed = true; },
    };
    created.maps.push(map);
    return map;
  }
  function ResizeObserverStub(cb) {
    this.cb = cb;
    this.observed = null;
    this.disconnected = false;
    this.observe = (el) => { this.observed = el; };
    this.disconnect = () => { this.disconnected = true; };
    created.observers.push(this);
  }
  const Leaflet = {
    map: (host) => makeMap(host),
    tileLayer: () => ({ addTo() { return this; } }),
    divIcon: (opts) => ({ opts }),
    marker: () => ({
      addTo() { return this; }, setLatLng() { return this; }, on() { return this; },
      bindTooltip() { return this; }, getElement() { return {}; },
    }),
  };
  // activeTileId() (tile-cache seam) reads the configured basemaps off the
  // surface, so the core stub carries getConfig too.
  const live = loadSeam('js/components/map-leaflet/preview.mjs',
    coreWindow({
      createBaseLayer: () => ({ addTo() { return this; } }),
      getConfig: () => ({ tiles: [{ id: 'osm', url: 'https://tile/{z}/{x}/{y}.png', maxZoom: 19 }] }),
    }),
    { L: Leaflet, ResizeObserver: ResizeObserverStub });
  const lsurface = live.mapLeaflet;

  const host = makeHost();
  check(lsurface.renderLocationPreview({ host, lat: 40.4, lon: -3.7, zoom: 12 }) === true,
    'a hidden host still renders (Leaflet legitimately boots at zero size)');
  const map = created.maps[0];
  check(created.maps.length === 1 && host._tdLeafletMap === map,
    'the instance is stored on the host (the canonical teardown handle)');
  check(created.observers.length === 1 && created.observers[0].observed === host,
    'the host gets ONE re-measure observer wired to it');
  check(map.calls.indexOf('invalidateSize') === -1,
    'a host with no laid-out box is not "stale" — nothing to re-measure yet');
  check(map.view && map.view.c[0] === 40.4 && map.view.z === 12,
    'the requested view is applied');

  // The widget expands: the CSS `display:none` lifts, the box appears, and the
  // observer answers — no re-render, no window resize, no timed retries.
  host.clientWidth = 400;
  host.clientHeight = 220;
  created.observers[0].cb();
  check(map.calls.indexOf('invalidateSize') !== -1,
    'the host appearing re-measures the instance (invalidateSize)');
  check(map.calls[map.calls.length - 1] === 'setView'
    && map.view.c[0] === 40.4 && map.view.c[1] === -3.7 && map.view.z === 12,
    'and the SAME view is re-applied (invalidateSize alone would re-centre on the old box)');

  // Idempotence: a re-render reuses the instance and never doubles the wiring.
  const before = map.calls.length;
  check(lsurface.renderLocationPreview({ host, lat: 40.5, lon: -3.8, zoom: 12 }) === true
    && created.maps.length === 1 && created.observers.length === 1,
    'a re-render reuses the instance + the existing observer (no duplicate wiring)');
  check(map.view.c[0] === 40.5 && map.calls.length > before,
    'the newer place wins on the reused instance');

  // The reuse path repairs a stale size even without an observer callback.
  map._size = { x: 10, y: 10 };
  lsurface.renderLocationPreview({ host, lat: 40.6, lon: -3.9, zoom: 13 });
  check(map.calls.lastIndexOf('invalidateSize') > map.calls.indexOf('setView'),
    'a reused instance whose box changed is repaired before it draws');

  // A detached host (re-rendered innerHTML) is never touched.
  const detachedCalls = map.calls.length;
  host.isConnected = false;
  map._size = { x: 10, y: 10 };
  created.observers[0].cb();
  check(map.calls.length === detachedCalls,
    'a detached host is left alone (nothing to paint into)');
  host.isConnected = true;

  // Teardown releases the observer with the instance.
  lsurface.destroyLocationPreview(host);
  check(created.observers[0].disconnected === true && host._tdPreviewResizeObserver === null,
    'destroyLocationPreview disconnects the observer (no detached host kept alive)');
  check(map.removed === true && host._tdLeafletMap === null,
    'destroyLocationPreview removes the instance');

  // Degraded environment: no ResizeObserver → render still works, and the
  // per-render size check is the repair path.
  const noRoHost = makeHost();
  noRoHost.clientWidth = 320;
  noRoHost.clientHeight = 180;
  const live2 = loadSeam('js/components/map-leaflet/preview.mjs',
    coreWindow({
      createBaseLayer: () => ({ addTo() { return this; } }),
      getConfig: () => ({ tiles: [{ id: 'osm', url: 'https://tile/{z}/{x}/{y}.png', maxZoom: 19 }] }),
    }),
    { L: Leaflet });
  check(live2.mapLeaflet.renderLocationPreview({ host: noRoHost, lat: 1, lon: 2 }) === true
    && !noRoHost._tdPreviewResizeObserver,
    'without ResizeObserver the preview still renders (no observer, no crash)');
  const noRoMap = noRoHost._tdLeafletMap;
  noRoMap._size = { x: 1, y: 1 };
  live2.mapLeaflet.renderLocationPreview({ host: noRoHost, lat: 1, lon: 2 });
  check(noRoMap.calls.indexOf('invalidateSize') !== -1,
    'the per-render size check repairs the instance on the next render');
}

report('map-leaflet/preview');
