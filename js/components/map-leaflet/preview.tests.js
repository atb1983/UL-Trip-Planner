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
check(['mp-wp-map-marker', 'mapview-dest-marker', 'mapview-multi-pin', 'tr-marker']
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

// ── The SELECTED-place variant (user request) ─────────────────────────────────
// A preview/search/picker shows a point the reader CHOSE; the pulsing cyan
// teardrop is the saved home base's signature, so a selection must not wear it.
const selIcon = surface.locationPinIcon(Lm, { variant: 'selected' });
check(selIcon.opts.className.indexOf('mapview-loc-pin--selected') !== -1,
  'variant:selected marks the pin as a selected place (its own class)')
check(selIcon.opts.className.indexOf('--pulse') === -1,
  '...and drops the home base pulse (a selection is not where you live)');
check(surface.locationPinIcon(Lm, { variant: 'selected', pulse: true }).opts.className.indexOf('--pulse') === -1,
  '...and even an explicit pulse:true does not re-add it (a selection never claims "you live here")');
check(surface.locationPinIcon(Lm, { variant: 'home' }).opts.className.indexOf('--pulse') !== -1
  && surface.locationPinIcon(Lm, {}).opts.className.indexOf('--pulse') !== -1,
  'the home look stays the default (cyan, pulsing)');
check(surface.makeLocationMarker(Lm, 40.4, -3.7, { label: 'Selected', variant: 'selected' })
  .opts.icon.opts.className.indexOf('mapview-loc-pin--selected') !== -1,
  'makeLocationMarker passes the variant through to the icon');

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

// ── A private route preview pins the stops BETWEEN the ends ─────────────
//
// User request: "pin the intermediate stops on the shared route line". The
// POSITIONS arrive from the caller (RouteUiHelpers.routeStopPositions owns that
// rule, so the Trip Route panel, the designer card and the Map panel mark the
// same vertex for the same stop); this seam only has to DRAW what it is handed:
// one ordinal chip per stop between the ends, the ends' 📍/🏁 left alone, and
// no stale chip left behind when the list changes between renders.
{
  const created = { groups: [], markers: [], maps: [] };
  function makeGroup() {
    const g = {
      layers: [], addedTo: null, cleared: 0,
      addTo(m) { this.addedTo = m; return this; },
      // Real Leaflet fires the marker's own `add` when a group that is already
      // on the map takes it — the seam's element labelling depends on that.
      addLayer(l) { this.layers.push(l); if (l && l._fire) l._fire('add'); return this; },
      clearLayers() { this.layers = []; this.cleared++; return this; }
    };
    created.groups.push(g);
    return g;
  }
  const Leaflet = {
    map: () => { const m = { fitted: null, fitBounds(b, o) { this.fitted = { b, o }; return this; }, remove() { this.removed = true; } }; created.maps.push(m); return m; },
    tileLayer: () => ({ addTo() { return this; } }),
    polyline: (latlngs) => ({ latlngs, addTo() { return this; }, setLatLngs(l) { this.latlngs = l; return this; } }),
    divIcon: (opts) => ({ opts }),
    marker: (latlng, o) => {
      const el = { attrs: {}, style: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      const m = {
        latlng, icon: o && o.icon, handlers: {}, tooltips: [], el,
        addTo(map) { this.addedTo = map; this._fire('add'); return this; },
        setLatLng(l) { this.latlng = l; return this; },
        // Real Leaflet APPENDS handlers per type; replacing them here once
        // hid a marker's accessible name behind whichever `on('add')` ran
        // last, so this list contract is part of the stub's fidelity.
        on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return this; },
        _fire(ev, arg) { (this.handlers[ev] || []).forEach((fn) => fn(arg)); },
        bindTooltip(t, opts) { this.tooltips.push({ t, opts }); return this; },
        getElement() { return el; }
      };
      created.markers.push(m);
      return m;
    },
    layerGroup: () => makeGroup(),
    latLngBounds: (ll) => ({ ll })
  };
  // The seam announces a pin press with a real CustomEvent, so the sandbox
  // needs one: the announcement is the WHOLE contract the destination panel
  // consumes, and a silently-swallowed one would leave pins inert.
  function CustomEvent(type, init) {
    this.type = type;
    this.detail = init && init.detail;
    this.bubbles = !!(init && init.bubbles);
  }
  const win = loadSeam('js/components/map-leaflet/preview.mjs',
    coreWindow({
      createBaseLayer: () => ({ addTo() { return this; } }),
      getConfig: () => ({ tiles: [{ id: 'osm', url: 'https://tile/{z}/{x}/{y}.png', maxZoom: 19 }] }),
    }),
    { L: Leaflet, CustomEvent });
  const psurface = win.mapLeaflet;
  const announced = [];
  const host = {
    hidden: true, isConnected: true, _tdLeafletMap: null,
    dispatchEvent(e) { announced.push(e); return true; }
  };

  // Three stops BETWEEN the ends: their positions are whatever the caller
  // resolved (here: deliberately not on the drawn line, to prove the seam does
  // not re-derive them), each carrying its chain position.
  const line = [{ lat: 40.0, lon: -3.0 }, { lat: 40.1, lon: -3.1 }, { lat: 40.9, lon: -3.9 }];
  const stops = [
    { lat: 40.0, lon: -3.0, name: 'Trailhead', index: 0 },
    { lat: 40.05, lon: -3.05, name: 'Spring', index: 1 },
    { lat: 40.06, lon: -3.06, name: '', index: 2 },
    { lat: 40.07, lon: -3.07, name: 'Ridge camp', index: 3 },
    { lat: 40.9, lon: -3.9, name: 'Summit', index: 4 }
  ];

  check(psurface.renderMiniRouteMap({ host, points: line, stops: stops }) === true,
    'a route with stops renders');
  let group = host._tdLeafletStopLayer;
  check(!!group && group.addedTo === host._tdLeafletMap,
    'the pins live in their ONE layer group on the instance (the teardown handle)');
  check(group.layers.length === 3,
    'exactly the INTERMEDIATE stops are pinned — the ends keep their 📍/🏁 (' + group.layers.length + ')');
  const pinned = group.layers.map((m) => ({ latlng: m.latlng, html: m.icon && m.icon.opts && m.icon.opts.html, cls: m.icon && m.icon.opts && m.icon.opts.className }));
  check(pinned.length === 3 && pinned[0].latlng[0] === 40.05 && pinned[2].latlng[0] === 40.07,
    'each pin sits on the position the CALLER resolved, not on the line ends');
  check(pinned.every((p) => p.cls === 'td-leaflet-stop-icon'),
    'the pins carry the shared class the shell stylesheet owns (MapPanel.css)');
  check(pinned[0].html === '<span>2</span>' && pinned[1].html === '<span>3</span>' && pinned[2].html === '<span>4</span>',
    'the ordinal is the stop\u2019s position in the WHOLE chain, so a pin reading 3 is the third stop (got '
      + pinned.map((p) => p.html).join(' / ') + ')');
  const named = created.markers.filter((m) => m.icon && m.icon.opts && m.icon.opts.className === 'td-leaflet-stop-icon');
  check(named.length === 3 && (named[0].handlers.add || []).length === 1,
    'every pin wires its element labelling on add (a numbered chip names nothing on its own)');
  check(!!named[0].getElement().attrs['aria-label'] && /Spring/.test(named[0].getElement().attrs['aria-label']),
    'the pin names its stop for a screen reader (' + named[0].getElement().attrs['aria-label'] + ')');
  check(/\b3$/.test(named[1].getElement().attrs['aria-label']),
    'an unnamed stop falls back to its ordinal, not an empty name (' + named[1].getElement().attrs['aria-label'] + ')');
  check(named[0].tooltips.length === 1, 'the pin also carries a hover tooltip');
    // Unified route symbols (user request 2026-11-27: "unify the map preview
  // route's symbols"): the ends are the SAME numbered chip the sidebar preview
  // and the Map panel draw, told apart by the start/dest modifier — not by a
  // second marker vocabulary (📍 / 🏁).
  const endStart = created.markers.filter((m) => m.icon && m.icon.opts.className === 'tr-marker tr-marker--start');
  const endDest = created.markers.filter((m) => m.icon && m.icon.opts.className === 'tr-marker tr-marker--dest');
  check(endStart.length === 1 && endDest.length === 1
    && /<span>1<\/span>/.test(endStart[0].icon.opts.html)
    && /<span>2<\/span>/.test(endDest[0].icon.opts.html),
    'the route ends are numbered route chips (1 start, 2 destination), not emoji');

  // A stop removed between renders must not leave its chip behind.
  psurface.renderMiniRouteMap({ host, points: line, stops: [stops[0], stops[1], stops[4]] });
  group = host._tdLeafletStopLayer;
  // One group for the host's lifetime, cleared on EVERY render (create + each
  // repaint) — that is what keeps a removed stop's chip from surviving.
  check(created.groups.length === 1 && group.cleared === 2,
    'a re-render REPLACES the pins in the same group (no second layer, no stale chip) — groups='
      + created.groups.length + ' clears=' + group.cleared);
  check(group.layers.length === 1
    && group.layers[0].icon.opts.html === '<span>2</span>',
    'the surviving stop keeps its own ordinal after the list shrank (got '
      + group.layers.length + ' pin(s))');

  // Two located stops = the ends themselves: nothing in between to pin.
  psurface.renderMiniRouteMap({ host, points: line, stops: [stops[0], stops[4]] });
  check(host._tdLeafletStopLayer.layers.length === 0,
    'a two-stop route pins nothing (the ends are already marked)');

  // A caller that hands no stops keeps the previous behaviour exactly.
  psurface.renderMiniRouteMap({ host, points: line });
  check(host._tdLeafletStopLayer.layers.length === 0,
    'a preview with no stop list draws the line and its ends only');

  // A host whose map was replaced under it (a teardown that nulls the instance
  // handle cannot know about the pin layer) must not keep drawing into the
  // detached group — the pins would silently never appear again.
  psurface.renderMiniRouteMap({ host, points: line, stops: stops });
  const beforeReplace = host._tdLeafletStopLayer;
  host._tdLeafletMap = { fitBounds() { return this; }, remove() {} };
  psurface.renderMiniRouteMap({ host, points: line, stops: [stops[0], stops[1], stops[4]] });
  const afterReplace = host._tdLeafletStopLayer;
  check(afterReplace !== beforeReplace && afterReplace.addedTo === host._tdLeafletMap
    && afterReplace.layers.length === 1,
    'a replaced map gets its OWN pin layer (the stale group is not painted into)');

  // ── A pin press ANNOUNCES the stop it names ────────────────────────
  //
  // User request: "tapping a stop pin opens that stop's row and check-in".
  // This seam's half is the ANNOUNCEMENT — one bubbled event on the host
  // carrying the ordinal the chip itself paints. Which surface answers it is
  // not this seam's business (TripRouteFullWidget.tests.js pins the answer),
  // and keeping it that way is what lets a pin on ANY private preview reach
  // the same row without every preview learning about the panel.
  psurface.renderMiniRouteMap({ host, points: line, stops: stops });
  const fresh = created.markers.slice(-3)
    .filter((m) => m.icon && m.icon.opts && m.icon.opts.className === 'td-leaflet-stop-icon');
  check(fresh.length === 3 && fresh.every((m) => (m.handlers.click || []).length === 1),
    'every stop pin takes a press handler (' + fresh.length + ')');
  check(fresh.every((m) => m.el.style.cursor === 'pointer'),
    'the pins look pressable (the shared icon style carries the pointer cursor)');

  announced.length = 0;
  let hostTapReached = true;
  fresh[0]._fire('click', { originalEvent: { stopPropagation() { hostTapReached = false; } } });
  check(announced.length === 1 && announced[0].type === 'td-stop-pin-click'
    && announced[0].bubbles === true,
    'a pin press announces ONE bubbled td-stop-pin-click on its host');
  check(announced[0].detail.ordinal === 2 && announced[0].detail.index === 1
    && announced[0].detail.name === 'Spring',
    'the announcement names the stop by its chain ORDINAL (the number the chip paints) — got '
      + JSON.stringify(announced[0].detail));
  check(hostTapReached === false,
    "the press does NOT reach the host's own tap (one press must not open two panels)");

  // An unnamed stop still announces an ordinal: the row it stands for is
  // matched by number, so a missing name must cost the tooltip and nothing else.
  announced.length = 0;
  fresh[1]._fire('click', {});
  check(announced.length === 1 && announced[0].detail.ordinal === 3
    && announced[0].detail.name === '',
    'an unnamed stop still announces its ordinal ('
      + JSON.stringify(announced.length ? announced[0].detail : null) + ')');
  // Every chip answers for ITSELF. A shared closure (a `var` in the caller's
  // loop) would have all three announce the last stop — the press would take
  // the user to stop 4 from every chip.
  announced.length = 0;
  fresh[2]._fire('click', {});
  check(announced.length === 1 && announced[0].detail.ordinal === 4
    && announced[0].detail.name === 'Ridge camp',
    'each chip announces its OWN stop, not the list\u2019s last one ('
      + JSON.stringify(announced.length ? announced[0].detail : null) + ')');
  // A Leaflet click with no DOM event behind it (a programmatic fire) is not
  // an error — there is simply nothing to stop propagating.
  check(announced.length === 1,
    'a press without an original DOM event is tolerated');

  psurface.destroyMiniRouteMap(host);
  check(host._tdLeafletStopLayer === null && host._tdLeafletStopLayerMap === null,
    'teardown releases the pin layer too (nothing survives the instance)');
}

// ── The covered / remaining route track ───────────────────────────────────
//
// A live trip draws TWO polylines: the walked track solid, what is left dashed.
// WHERE the split sits is RouteUiHelpers.routeCoveredEndIndex's answer (the
// check-ins); this seam owns how it is drawn, and it is the ONE place both the
// inspector's Trip Route panel and the Active Trip Trip Route card draw a live
// line from — the card used to build a private solid polyline, so the trip's
// own map was the one surface the walked track was invisible on.
{
  const created = { markers: [], maps: [] };
  const Leaflet = {
    map: () => { const m = { fitBounds(b, o) { this.fitted = { b, o }; return this; }, remove() { this.removed = true; } }; created.maps.push(m); return m; },
    tileLayer: () => ({ addTo() { return this; } }),
    polyline: (latlngs, style) => ({
      kind: 'polyline', latlngs, style, addedTo: null,
      addTo(m) { this.addedTo = m; return this; },
      setLatLngs(l) { this.latlngs = l; return this; },
      setStyle(s) { this.style = Object.assign({}, this.style, s); return this; },
      remove() { this.removed = true; }
    }),
    divIcon: (opts) => ({ opts }),
    marker: (latlng, o) => ({
      kind: 'marker', latlng, icon: o && o.icon,
      addTo(m) { this.addedTo = m; return this; },
      setLatLng(l) { this.latlng = l; return this; },
      remove() { this.removed = true; }
    }),
    latLngBounds: (ll) => ({ ll })
  };
  const win = loadSeam('js/components/map-leaflet/preview.mjs',
    coreWindow({
      createBaseLayer: () => ({ addTo() { return this; } }),
      getConfig: () => ({ tiles: [{ id: 'osm', url: 'https://tile/{z}/{x}/{y}.png', maxZoom: 19 }] }),
    }),
    { L: Leaflet });
  const psurface = win.mapLeaflet;
  // The track helpers take Leaflet latlng ARRAYS (the shape every map seam and
  // RouteUiHelpers.routeLineLatLngs hands around).
  const line = [[40.0, -3.0], [40.1, -3.1], [40.2, -3.2], [40.3, -3.3]];
  const points = line.map((ll) => ({ lat: ll[0], lon: ll[1] }));
  const map = Leaflet.map();

  // A split at the first or last vertex is not a split: one of the two halves
  // would be empty. Those read as "no split" so the plain line is drawn.
  check(psurface.normalizeRouteSplitIndex(2, 4) === 2, 'a mid-line index is a usable split');
  check(psurface.normalizeRouteSplitIndex(0, 4) === -1 && psurface.normalizeRouteSplitIndex(3, 4) === -1,
    'a split at either end is no split at all (an empty half is not a segment)');
  check(psurface.normalizeRouteSplitIndex(-1, 4) === -1
    && psurface.normalizeRouteSplitIndex(undefined, 4) === -1,
    'no index (or a negative one) means "draw the whole line"');

  const plain = psurface.drawRouteTrack(map, line, {});
  check(!!plain.line && !plain.covered && !plain.remaining && !plain.position,
    'without a split the route is ONE line and no position dot');
  check(plain.line.addedTo === map, 'the line lands on the map it was built for');

  const split = psurface.drawRouteTrack(map, line, { coveredEndIndex: 2 });
  check(!split.line && !!split.covered && !!split.remaining && !!split.position,
    'with a split there is no single line — a covered half, a remaining half and a dot');
  check(split.covered.latlngs.length === 3 && split.remaining.latlngs.length === 2,
    'the two halves share the split vertex (3 + 2 over 4 points), so the line has no gap — got '
      + split.covered.latlngs.length + ' + ' + split.remaining.latlngs.length);
  check(split.covered.latlngs[2][0] === line[2][0] && split.remaining.latlngs[0][0] === line[2][0],
    'both halves pivot on the SAME vertex (the last stop behind the user)');
  check(!!split.remaining.style && split.remaining.style.dashArray === '8 6'
    && split.remaining.style.opacity < split.covered.style.opacity,
    'the remaining track is the dashed, lighter one (covered reads solid)');
  check(split.position.latlng[0] === line[2][0] && split.position.latlng[1] === line[2][1],
    'the position dot sits on the split vertex — the only place a check-in can put the user');

  // Moving the split REBUILDS the halves (their vertex ranges moved with it) and
  // releases the old ones; the same split only re-points them.
  const same = psurface.updateRouteTrack(map, split, line, { coveredEndIndex: 2 });
  check(same.covered === split.covered && same.covered.removed !== true,
    'an unchanged split re-points the halves in place (no rebuild, no flicker)');
  const moved = psurface.updateRouteTrack(map, same, line, { coveredEndIndex: 1 });
  check(moved !== same && moved.splitIndex === 1 && same.covered.removed === true
    && same.remaining.removed === true && same.position.removed === true,
    'a moved split rebuilds the track and releases every layer it replaced');
  // A chain that ends ON the last vertex has no mid-line split, but every metre
  // of it is walked — it must be the done green, not the plain blue line
  // (user report 2026-11-21: "currently we paint in blue the whole route").
  const done = psurface.drawRouteTrack(map, line, { coveredEndIndex: 3 });
  check(!done.line && !!done.covered && done.covered.latlngs.length === line.length
    && !done.remaining && !!done.position,
    'a completed chain paints the whole track as walked (no remaining half)');
  check(done.covered.style && done.covered.style.color === '#10b981',
    'and it is the done green, not the route blue');

  const cleared = psurface.updateRouteTrack(map, moved, line, { coveredEndIndex: -1 });
  check(!!cleared.line && !cleared.covered && moved.position.removed === true,
    'clearing the split (every check-in undone) restores the single line and drops the dot');
  psurface.removeRouteTrackLayers(cleared);
  check(cleared.line.removed === true, 'removeRouteTrackLayers releases the plain line too');

  // Through renderMiniRouteMap, the host state every consumer reads stays the
  // same shape it always was, so destroyMiniRouteMap keeps working untouched.
  const host = { hidden: true, isConnected: true, _tdLeafletMap: null };
  psurface.renderMiniRouteMap({ host, points: points, coveredEndIndex: 2 });
  check(host._tdLeafletPolyCovered && host._tdLeafletPolyRemaining && host._tdLeafletPosMarker
    && host._tdLeafletSplitIndex === 2 && host._tdLeafletPolyline === host._tdLeafletPolyCovered,
    'the preview stores the split on the host (polyline = the covered half, as before) — got '
      + JSON.stringify({ covered: !!host._tdLeafletPolyCovered, remaining: !!host._tdLeafletPolyRemaining,
        dot: !!host._tdLeafletPosMarker, idx: host._tdLeafletSplitIndex,
        line: !!host._tdLeafletPolyline, same: host._tdLeafletPolyline === host._tdLeafletPolyCovered }));
  psurface.renderMiniRouteMap({ host, points: points, coveredEndIndex: 1 });
  check(host._tdLeafletSplitIndex === 1,
    'a re-render with a moved split updates the host state (the dot follows the last check-in)');
  psurface.renderMiniRouteMap({ host, points: points });
  check(host._tdLeafletSplitIndex === -1 && !host._tdLeafletPolyRemaining && !host._tdLeafletPosMarker
    && !!host._tdLeafletPolyline,
    'a re-render with no split returns to the single line and clears the dot — got '
      + JSON.stringify({ idx: host._tdLeafletSplitIndex, remaining: !!host._tdLeafletPolyRemaining,
        dot: !!host._tdLeafletPosMarker, line: !!host._tdLeafletPolyline }));
}

// ── The RECORDED trail: one owner, one drawing seam ──────────────────
// (user request 2026-11-28: record the user's movement and draw it on the map,
// one source of truth, on every map). The line comes from GpsTrail's stored
// breadcrumbs — never from a track this seam keeps itself — and a trail with
// fewer than two fixes must remove what is on screen, not linger.
{
  const drawn = [];
  const removed = [];
  const fakeMap = {
    addLayer(l) { drawn.push(l); return this; },
    removeLayer(l) { removed.push(l); return this; }
  };
  win.L = {
    polyline(latlngs, style) {
      const line = { latlngs, style, setLatLngs(next) { this.latlngs = next; } };
      line.addTo = (m) => { m.addLayer(line); return line; };
      return line;
    }
  };
  let fixes = [{ lat: 1, lon: 1 }, { lat: 1.01, lon: 1.01 }, { lat: 1.02, lon: 1.02 }];
  win.GpsTrail = { getFixes: () => fixes };

  check(surface.renderRecordedTrail(fakeMap) === true, 'a stored walk draws a line');
  check(drawn.length === 1 && drawn[0].latlngs.length === 3,
    'the line is the recorded fixes, in order (got ' + JSON.stringify(drawn[0] && drawn[0].latlngs) + ')');
  check(drawn[0].style && drawn[0].style.interactive === false && drawn[0].style.dashArray,
    'the walk is styled as a record: dashed and not interactive');

  fixes = fixes.concat([{ lat: 1.03, lon: 1.03 }]);
  surface.renderRecordedTrail(fakeMap);
  check(drawn.length === 1 && drawn[0].latlngs.length === 4,
    'a later render REPOINTS the same line instead of stacking a second one');

  fixes = [{ lat: 1, lon: 1 }];
  surface.renderRecordedTrail(fakeMap);
  check(removed.length === 1 && !fakeMap._tdRecordedTrail,
    'a cleared trail removes the layer from a map that was already open');

  // A surface that owns NO trip says so (user report 2026-11-29: the
  // dashboard's location card was drawing the active trip's track). The line a
  // previous render left on that same instance is REMOVED, not skipped.
  fixes = [{ lat: 2, lon: 2 }, { lat: 2.1, lon: 2.1 }];
  check(surface.renderRecordedTrail(fakeMap) === true, 'a cleared map can draw the walk again');
  check(surface.renderRecordedTrail(fakeMap, { show: false }) === false
    && !fakeMap._tdRecordedTrail && removed.length === 2,
    'show:false takes the walk OFF the map instead of drawing it (got removed='
      + removed.length + ', layer=' + !!fakeMap._tdRecordedTrail + ')');

  check(/renderRecordedTrail\(host\._tdLeafletMap, \{ show: opts\.trail !== false \}\)/
    .test(source('js/components/map-leaflet/preview.mjs')),
    'the single-location preview forwards the caller\u2019s trail:false opt-out');

  win.GpsTrail = null;
  check(surface.renderRecordedTrail(fakeMap) === false,
    'no GpsTrail seam means no line — the drawer never invents one');
  delete win.L;
}

report('map-leaflet/preview');
