/**
 * mapLeaflet.tests.js — shared read-only multi-location map helper.
 * Run with: node src/components/mapLeaflet.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
// The shared map module is split: classic CORE (mapLeaflet.js) + the ESM seam
// stack (js/components/map-leaflet/*, entry index.mjs). This helper yields both
// in page load order so every sandbox below sees the complete window.mapLeaflet
// surface instead of a half-built one.
const mapStack = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));

class Tester {
  constructor() { this.passed = 0; this.failed = 0; }
  assert(condition, message) {
    if (condition) this.passed++;
    else { this.failed++; console.log('  ✗ ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    return this.failed === 0;
  }
}

function loadMapLeaflet(inspector) {
  const document = {
    head: { appendChild() {} },
    body: { contains: () => true, appendChild() {}, removeChild() {} },
    getElementById: () => null,
    createElement: () => ({ appendChild() {}, setAttribute() {} })
  };
  const window = {
    globalRightInspector: inspector,
    localStorage: { getItem: () => null, setItem() {} },
    console: { log() {}, warn() {}, error() {} }
  };
  const sandbox = { window, document, console, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(mapStack.source(), sandbox);
  return window.mapLeaflet;
}

// PR-A7: flexible loader for the deep-interface seam tests.
function loadMapLeafletV2(opts) {
  opts = opts || {};
  const localStorageData = opts.localStorageData || {};
  const toasts = [];
  const document = {
    head: { appendChild() {} },
    body: { contains: () => true, appendChild() {}, removeChild() {} },
    // opts.getElementById lets a test provide #map-inline-container for the
    // inline boot path (the re-boot after the cold-start fragment kick).
    getElementById: (id) => (opts.getElementById ? opts.getElementById(id) : null),
    createElement: () => ({ appendChild() {}, setAttribute() {} })
  };
  const window = {
    globalRightInspector: opts.inspector || null,
    localStorage: {
      getItem: (k) => (k in localStorageData ? localStorageData[k] : null),
      setItem() {}
    },
    console: { log() {}, warn() {}, error() {} },
    globalShowToast: opts.toast === false ? undefined : (msg, level) => toasts.push({ msg, level }),
    globalIsProUser: opts.isProUser === false ? () => false : (opts.isProUser === true ? () => true : undefined),
    lastApiResult: opts.lastApiResult || undefined,
    L: opts.L || undefined
  };
  const sandbox = { window, document, console, setTimeout, clearTimeout, localStorage: window.localStorage };
  vm.createContext(sandbox);
  vm.runInContext(mapStack.source(), sandbox);
  return { mapLeaflet: window.mapLeaflet, window, toasts, document };
}

function run() {
  const t = new Tester();
  const calls = [];
  const mapLeaflet = loadMapLeaflet({
    mountPanel(panelId, props, options) {
      calls.push({ panelId, props, options });
      return true;
    }
  });

  t.assert(mapLeaflet && typeof mapLeaflet.openReadOnlyLocationsMap === 'function',
    'exports openReadOnlyLocationsMap');

  const opened = mapLeaflet.openReadOnlyLocationsMap([
    { lat: 40, lon: -3, name: 'Home Point' },
    { lat: '40.1', lon: '-3.1', name: 'String Point' },
    { lat: 100, lon: -3, name: 'Invalid Latitude' },
    { lat: 40, lon: 'bad', name: 'Invalid Longitude' }
  ]);
  t.assert(opened === true, 'opens through the canonical Inspector');
  t.assert(calls.length === 1, 'mounts exactly once');
  t.assert(calls[0].panelId === 'map', 'mounts the MapPanel');
  t.assert(calls[0].props.readOnly === true, 'forces read-only mode');
  t.assert(calls[0].props.waypoints.length === 2, 'filters invalid points and keeps valid points');
  t.assert(calls[0].props.waypoints[1].lat === 40.1, 'normalizes numeric string coordinates');
  t.assert(calls[0].props.options === undefined, 'does not leak helper-only options into props');
  t.assert(calls[0].options.push === true, 'defaults to Inspector push navigation');
  t.assert(calls[0].options.fullscreen === undefined,
    'a plain caller stays in the rail (no fullscreen option is invented)');

  const invalidCenter = mapLeaflet.openReadOnlyLocationsMap(
    [{ lat: 41, lon: -4, name: 'Valid Point' }],
    { lat: 999, lon: 999, name: 'Invalid Center' }
  );
  t.assert(invalidCenter === true, 'keeps opening with a valid point and invalid center override');
  t.assert(calls[1].props.lat === 41 && calls[1].props.lon === -4,
    'ignores an out-of-range center override');

  // A tagged place must arrive INTACT. This seam used to rebuild every point as
  // exactly `{lat, lon, name, type}`, which dropped the POI identity the
  // MapPanel's own viewer branch preserves through `_seedWaypoint` — every
  // tagged place then reached the panel as a routing STOP, so the viewer's POI
  // tab was empty and its pin was an anonymous numbered stop (user report:
  // "Map view - view only, on the POI tab or mapview the pois are not shown").
  const tagged = mapLeaflet.openReadOnlyLocationsMap([
    { lat: 40, lon: -3, name: 'Spring', pointType: 'water' },
    { lat: 41, lon: -4, name: 'Camp', customPointType: 'Bivouac' },
    { lat: 42, lon: -5, name: 'Old stop', routing: false, notes: 'dried up', elev: 1200 }
  ]);
  const taggedPts = calls[calls.length - 1].props.waypoints;
  t.assert(tagged === true && taggedPts.length === 3, 'tagged points still open the panel');
  t.assert(taggedPts[0].pointType === 'water',
    'a pointType place keeps its POI identity (else the POI tab files it as a stop)');
  t.assert(taggedPts[1].customPointType === 'Bivouac', 'a custom POI label survives');
  t.assert(taggedPts[2].routing === false && taggedPts[2].notes === 'dried up'
    && taggedPts[2].elev === 1200,
    'the legacy routing mark, notes and elevation survive too');
  t.assert(taggedPts[0].lat === 40 && taggedPts[0].name === 'Spring'
    && taggedPts[0].type === 'waypt',
    'the fields this seam OWNS are still normalized (numeric coords, name, default role)');

  // `fullscreen` is a SHELL mount option, not a panel prop — the caller that
  // wants the reader in the full panel (the Active Trip card's "Open full
  // map", user request) asks for it here, and MapPanel never receives it as
  // state.
  const full = mapLeaflet.openReadOnlyLocationsMap(
    [{ lat: 40, lon: -3, name: 'Home Point' }],
    { fullscreen: true }
  );
  const fullCall = calls[calls.length - 1];
  t.assert(full === true, 'a fullscreen caller still opens the panel');
  t.assert(fullCall.options.fullscreen === true,
    'fullscreen is forwarded to the shell as a mount option');
  t.assert(!('fullscreen' in fullCall.props), 'and never leaks into the panel props');
  t.assert(fullCall.options.push === true, 'the full panel still pushes, so Back returns to the trip');

  const unavailable = loadMapLeaflet(null).openReadOnlyLocationsMap([{ lat: 40, lon: -3 }]);
  t.assert(unavailable === false, 'fails safely when Inspector navigation is unavailable');

  // ── Firefox deprecation-warning suppression ─────────────────────────
  // Regression: the shim must REPLACE the deprecated native accessors even
  // when they already exist on MouseEvent.prototype (Firefox) — the old
  // `!('prop' in ...)` guard skipped exactly that case, so Leaflet's reads
  // kept logging "MouseEvent.mozPressure is deprecated" to the console.
  let nativeReads = 0;
  function MouseEventStub() {}
  Object.defineProperty(MouseEventStub.prototype, 'mozPressure', {
    get() { nativeReads++; return 0.5; }, configurable: true
  });
  Object.defineProperty(MouseEventStub.prototype, 'mozInputSource', {
    get() { nativeReads++; return 1; }, configurable: true
  });
  const sbWin = { console: { log() {}, warn() {}, error() {} } };
  const sb = { window: sbWin, document: { head: { appendChild() {} } }, console, MouseEvent: MouseEventStub };
  vm.createContext(sb);
  vm.runInContext(mapStack.source(), sb);

  t.assert(MouseEventStub.prototype.mozPressure === 0,
    'existing mozPressure accessor is replaced with the silent 0 getter');
  t.assert(MouseEventStub.prototype.mozInputSource === 0,
    'existing mozInputSource accessor is replaced with the silent 0 getter');
  t.assert(nativeReads === 0,
    'the deprecated native getters are never invoked (no console warnings)');

  const mjsSrc = mapStack.source();
  t.assert(!/\'mozPressure\' in MouseEvent\.prototype/.test(mjsSrc)
    && /\['mozPressure', 'mozInputSource'\]\.forEach/.test(mjsSrc),
    'shim overrides both accessors unconditionally (no existence guard)');

  // ── Default-icon path pinning (user-reported 404 ──
  //     GET https://unpkg.com/leaflet@1.9.4/distmarker-shadow.png ) ──
  // Leaflet 1.9.4's _detectIconPath() falls back to the CSS <link> href
  // (stripping 'leaflet.css' AND the trailing '/') when the
  // .leaflet-default-icon-path background-image trick fails, producing a
  // base with no 'images/' segment — and the broken value is cached on
  // IconDefault.imagePath at first use. mapLeaflet must pin the canonical
  // dist/images/ path when Leaflet loads.
  t.assert(/LEAFLET_CSS_HREF\.substring\(0, LEAFLET_CSS_HREF\.length - 'leaflet\.css'\.length\) \+ 'images\/'/.test(mjsSrc),
    'pins Icon.Default.imagePath from the CSS href with the images/ segment (no distmarker concatenation)');
  t.assert(!/['\"]distmarker/.test(mjsSrc),
    'no hardcoded distmarker-style URL literal in the source');

  // ── PR-A7: deep map interface (mapLeaflet.openMap) ────────────────────
  return (async () => {
    // normalizeMapOpenArgs
    const a = loadMapLeafletV2();
    const ml = a.mapLeaflet;
    t.assert(typeof ml.bootInlineMap === 'function',
      'exports bootInlineMap for shared inline map lifecycle');
    t.assert(typeof ml.openMap === 'function' && typeof ml.registerMapOpener === 'function',
      'exports openMap + registerMapOpener');
    t.assert(typeof ml.normalizeMapOpenArgs === 'function' && typeof ml.validateMapOpenOpts === 'function',
      'exports normalizeMapOpenArgs + validateMapOpenOpts');

    const objForm = ml.normalizeMapOpenArgs({ mode: 'multi', points: [{ lat: 1, lon: 2, name: 'A' }], forceModal: true, container: { id: 'x' }, title: 'T' });
    t.assert(objForm.opts.mode === 'multi' && objForm.opts.title === 'T', 'object form: mode + extra keys preserved');
    t.assert(!('forceModal' in objForm.opts) && !('container' in objForm.opts),
      'object form: forceModal/container extracted, not leaked into opts');
    t.assert(objForm.forceModal === true && objForm.preferredInline && objForm.preferredInline.id === 'x',
      'object form: forceModal + preferredInline surfaced on the bundle');

    const posForm = ml.normalizeMapOpenArgs(40, -3.7, 'Madrid');
    t.assert(posForm.opts.mode === 'single' && posForm.opts.lat === 40 && posForm.opts.lon === -3.7 && posForm.opts.name === 'Madrid',
      'positional form: (lat, lon, name) → single mode');
    t.assert(posForm.noArgsFallback === false, 'positional form: not the no-args fallback');

    const noArgsCoords = loadMapLeafletV2({ localStorageData: { user_location_coords: '{"lat":40.4,"lon":-3.7}', user_location_name: 'Home' } });
    const noArgs1 = noArgsCoords.mapLeaflet.normalizeMapOpenArgs();
    t.assert(noArgs1.noArgsFallback === true, 'no-args form: marks the sidebar-click fallback');
    t.assert(noArgs1.opts.lat === 40.4 && noArgs1.opts.lon === -3.7 && noArgs1.opts.name === 'Home',
      'no-args form: resolves coords from localStorage.user_location_coords');

    const noArgsLast = loadMapLeafletV2({ lastApiResult: { lat: '12.5', lon: '41.9', cityInput: 'Roma' } });
    const noArgs2 = noArgsLast.mapLeaflet.normalizeMapOpenArgs();
    t.assert(noArgs2.opts.lat === 12.5 && noArgs2.opts.lon === 41.9 && noArgs2.opts.name === 'Roma',
      'no-args form: falls back to window.lastApiResult');

    const noArgsEmpty = ml.normalizeMapOpenArgs();
    t.assert(noArgsEmpty.opts.lat === undefined && noArgsEmpty.noArgsFallback === true,
      'no-args form: no fallback → undefined coords for the dedicated toast branch');

    // validateMapOpenOpts
    t.assert(ml.validateMapOpenOpts({ mode: 'single', lat: '40.5', lon: '-3.2' }, false, false).ok === true
      , 'validate: valid single passes');
    t.assert(ml.validateMapOpenOpts({ mode: 'multi', points: [] }, false, false).ok === false,
      'validate: multi with no points rejected');
    const multiOpts = { mode: 'multi', points: [{ lat: '40', lon: '-3', name: 'A' }, { lat: 'abc', lon: -3, name: 'Bad' }, null] };
    const multiMix = ml.validateMapOpenOpts(multiOpts, false, false);
    t.assert(multiMix.ok === true && multiOpts.points.length === 1 && multiOpts.points[0].lat === 40,
      'validate: multi filters invalid/null points and coerces strings');
    t.assert(ml.validateMapOpenOpts({ mode: 'route', origin: { lat: 1, lon: 2 }, destination: { lat: 3, lon: 4 } }, false, false).ok === true,
      'validate: valid route passes');
    const badRoute = ml.validateMapOpenOpts({ mode: 'route', origin: { lat: 1, lon: 2 } }, false, false);
    t.assert(badRoute.ok === false && badRoute.toast.indexOf('destination') !== -1,
      'validate: route missing destination rejected');
    const noCoords = ml.validateMapOpenOpts({ mode: 'single', lat: undefined, lon: undefined }, false, false);
    t.assert(noCoords.ok === false && noCoords.level === 'error', 'validate: single without coords rejected (error)');
    const noCoordsInfo = ml.validateMapOpenOpts({ mode: 'single', lat: undefined, lon: undefined }, true, false);
    t.assert(noCoordsInfo.ok === false && noCoordsInfo.level === 'info', 'validate: no-args fallback uses the info toast');
    t.assert(ml.validateMapOpenOpts({ mode: 'single', lat: undefined, lon: undefined }, false, true).ok === true,
      'validate: pick mode falls through without coords');

    // openMap dispatch + permission gate + validation toast
    const b = loadMapLeafletV2({ isProUser: false });
    let dispatched = 0;
    b.mapLeaflet.registerMapOpener(() => { dispatched++; return 'opened'; });
    const gated = await b.mapLeaflet.openMap(40, -3, 'Madrid');
    t.assert(gated === undefined && dispatched === 0, 'openMap: pro gate blocks dispatch');
    t.assert(b.toasts.length === 1 && b.toasts[0].level === 'error' && b.toasts[0].msg.indexOf('Advanced feature') !== -1,
      'openMap: pro gate shows the upgrade toast');

    const c = loadMapLeafletV2();
    let received = null;
    c.mapLeaflet.registerMapOpener((bundle) => { received = bundle; return 'opened'; });
    const opened = await c.mapLeaflet.openMap({ mode: 'single', lat: 40.4, lon: -3.7, name: 'Madrid', forceModal: true });
    t.assert(opened === 'opened' && received !== null, 'openMap: dispatches to the registered opener');
    t.assert(received.opts.lat === 40.4 && received.opts.mode === 'single', 'openMap: normalized opts reach the opener');
    t.assert(received.forceModal === true, 'openMap: forceModal flag reaches the opener');

    const f = loadMapLeafletV2();
    let editableSeen = null;
    f.mapLeaflet.registerMapOpener((bundle) => { editableSeen = bundle.editable; return 'ok'; });
    await f.mapLeaflet.openMap({ mode: 'single', lat: 40, lon: -3, editable: true });
    t.assert(editableSeen === true, 'openMap: editable flag reaches the opener');

    const d = loadMapLeafletV2();
    const blocked = await d.mapLeaflet.openMap({ mode: 'route', origin: { lat: 1, lon: 2 } });
    t.assert(blocked === undefined, 'openMap: invalid route is blocked before dispatch');
    t.assert(d.toasts.length === 1 && d.toasts[0].msg.indexOf('destination') !== -1,
      'openMap: validation failure surfaces the toast');

    const e = loadMapLeafletV2();
    const noOpener = await e.mapLeaflet.openMap(40, -3);
    t.assert(noOpener === undefined, 'openMap: no registered opener fails safe (no crash)');

    // Behavioural: ensureLeaflet resolves → window.L.Icon.Default.imagePath
    // is set to the canonical dist/images/ path even when Leaflet's own
    // detection would have produced the broken base (CSS not applied yet).
    const created = {};
    const iconDoc = {
      head: { appendChild() {} },
      body: { contains: () => true, appendChild() {}, removeChild() {} },
      getElementById: () => null,
      createElement: (tag) => {
        const el = { appendChild() {}, setAttribute() {} };
        if (tag === 'script') created.script = el;
        return el;
      }
    };
    const iconWin = { console: { log() {}, warn() {}, error() {} } };
    const iconSb = { window: iconWin, document: iconDoc, console, setTimeout, clearTimeout };
    vm.createContext(iconSb);
    vm.runInContext(mapStack.source(), iconSb);
    const iconP = iconWin.mapLeaflet.ensureLeaflet();
    // Simulate Leaflet finishing load with an Icon.Default that carries a
    // stale/broken imagePath (as if _detectIconPath ran early). Leaflet is
    // vendored locally now (offline-map §0.1), so the pinned base is the
    // /vendor/leaflet/images/ path — never a CDN.
    iconWin.L = {
      map: function () {},
      Icon: { Default: { imagePath: '/vendor/leaflet/dist' } }
    };
    created.script.onload();
    await iconP;
    t.assert(iconWin.L.Icon.Default.imagePath === '/vendor/leaflet/images/',
      'ensureLeaflet onload pins Icon.Default.imagePath to /vendor/leaflet/images/ (got "' + iconWin.L.Icon.Default.imagePath + '")');
    // Re-entrancy: a second ensureLeaflet call (already-loaded Leaflet) also
    // re-pins the canonical path over any stale value.
    const secondWin = { console: { log() {}, warn() {}, error() {} } };
    const secondDoc = {
      head: { appendChild() {} },
      body: { contains: () => true, appendChild() {}, removeChild() {} },
      getElementById: () => null,
      createElement: () => ({ appendChild() {}, setAttribute() {} })
    };
    const secondSb = { window: secondWin, document: secondDoc, console, setTimeout, clearTimeout };
    vm.createContext(secondSb);
    vm.runInContext(mapStack.source(), secondSb);
    secondWin.L = {
      map: function () {},
      Icon: { Default: { imagePath: '/vendor/leaflet/dist' } }
    };
    const resolved = await secondWin.mapLeaflet.ensureLeaflet();
    t.assert(resolved === secondWin.L && secondWin.L.Icon.Default.imagePath === '/vendor/leaflet/images/',
      'fast path (L already loaded) re-pins the canonical imagePath');

    // bootInlineMap must bail cleanly (null) before MapView registers its
    // opener — a regression where the guard checked the always-present
    // `openMap` function instead of the registered opener would make it
    // report success on the degraded path. Cold-start miss now kicks the
    // lazy map-view fragment and re-boots on registration (built app strips
    // MapView.html into fragments/map-view.html), but still returns null so
    // the caller keeps its unset guard + retry contract.
    const mlSrc = mapStack.source();
    t.assert(/typeof _mapOpener !== 'function'/.test(mlSrc),
      'bootInlineMap guards on the registered opener, not the hoisted openMap');
    t.assert(/function _kickInlineMapFragment/.test(mlSrc)
      && /fl\.mount\('map-view', 'map-view-mount'\)/.test(mlSrc)
      && /bootInlineMap\(pendingOpts\)/.test(mlSrc),
      'cold-start miss kicks the lazy map-view fragment and re-boots on registration (self-heal)');

    // Behavioural: a bootInlineMap call before registration returns null and
    // kicks the fragment; once the fragment's IIFE registers the opener, the
    // SAME opts re-boot (openMap dispatched) without the caller retrying.
    const g = loadMapLeafletV2({
      // Provide the #map-inline-container the re-boot probes after the kick.
      getElementById: (id) => (id === 'map-inline-container' ? { isConnected: true } : null)
    });
    let mountedFrag = null;
    let resolveMount = null;
    let mountPromise = new Promise(r => { resolveMount = r; });
    g.window.FragmentLoader = { mount: (id, node) => { mountedFrag = id + ':' + node; return mountPromise; } };
    let openedOpts = null;
    let openedCount = 0;
    const cold = g.mapLeaflet.bootInlineMap({ home: { lat: 40, lon: -3, name: 'Madrid' } });
    t.assert(cold === null, 'bootInlineMap before registration returns null (caller guard stays unset)');
    await new Promise(r => setTimeout(r, 10));
    t.assert(mountedFrag === 'map-view:map-view-mount',
      'cold-start miss mounts the lazy map-view fragment (got ' + mountedFrag + ')');
    // Fragment IIFE registers the opener BEFORE the mount promise resolves
    // (the realistic sequence: mount executes the fragment scripts, then the
    // .then re-boots).
    g.mapLeaflet.registerMapOpener((bundle) => { openedCount++; openedOpts = bundle.opts; return 'opened'; });
    resolveMount();
    await new Promise(r => setTimeout(r, 10));
    t.assert(openedCount === 1, 're-boot dispatches openMap exactly once after the opener registers (got ' + openedCount + ')');
    t.assert(openedOpts && openedOpts.lat === 40 && openedOpts.lon === -3 && openedOpts.name === 'Madrid',
      're-boot carries the original home opts through');

    // Blank-map fix (user request: editing a saved route sometimes opens a
    // black map): bootInlineMap wires a ResizeObserver on the inline
    // container so a map that boots while the fullscreen sheet is still
    // animating invalidates as soon as the container reaches its real size.
    const resizeCbs = [];
    const observed = [];
    let containerProbe = null;
    const roWin = loadMapLeafletV2({
      getElementById: (id) => (id === 'map-inline-container' ? (containerProbe || (containerProbe = { isConnected: true })) : null)
    });
    roWin.window.ResizeObserver = function (cb) { resizeCbs.push(cb); };
    roWin.window.ResizeObserver.prototype = {
      observe: function (el) { observed.push(el); },
      disconnect: function () {}
    };
    let mapInvalidates = 0;
    roWin.mapLeaflet.registerMapOpener(() => 'opened');
    roWin.mapLeaflet.bootInlineMap({ home: { lat: 40, lon: -3, name: 'Madrid' } });
    t.assert(observed.length === 1 && observed[0] === containerProbe,
      'bootInlineMap wires the resize observer on the inline container');
    t.assert(containerProbe && containerProbe._tdResizeInvalidateWired === true,
      'container is guarded so the observer is wired once');
    // Container grows to its final size (sheet animation finishes) → the
    // observer callback invalidates the map.
    roWin.window.mapLeaflet.mapInstance = { invalidateSize: function () { mapInvalidates++; } };
    if (resizeCbs.length) resizeCbs[0]();
    t.assert(mapInvalidates === 1,
      'resize callback invalidates the map (deterministic blank-map fix)');

    // Route-fit regression: an imported/edited route's inline map sometimes
    // opened NOT fitted to the waypoints (user report). Root cause: the
    // singleton modal is rescued/re-mounted across renders, so Leaflet's
    // internal size is stale when a consumer's onReady runs fitBounds — the
    // fit lands at the wrong zoom and never re-corrects. bootInlineMap must
    // invalidateSize the map IMMEDIATELY BEFORE firing onReady so every
    // consumer (SavedRoutesPanel preview, MapPanel edit, SetLocation
    // preview) fits the CURRENT container size.
    {
      const order = [];
      const mWin = loadMapLeafletV2({ getElementById: (id) => (id === 'map-inline-container' ? { isConnected: true } : null) });
      mWin.window.mapLeaflet.mapInstance = {
        invalidateSize: function () { order.push('invalidate'); }
      };
      mWin.mapLeaflet.registerMapOpener((bundle) => 'opened');
      mWin.mapLeaflet.bootInlineMap({
        home: { lat: 40, lon: -3, name: 'Madrid' },
        onReady: function () { order.push('onReady'); }
      });
      await new Promise((r) => setTimeout(r, 10));
      t.assert(order.length === 2 && order[0] === 'invalidate' && order[1] === 'onReady',
        'bootInlineMap invalidates the map BEFORE onReady (got ' + order.join('→') + ')');
    }

    // Home-pin leak regression: panels that draw their own waypoints in
    // onReady (MapPanel / SavedRoutesPanel) must not leave MapView's single-
    // mode home pin on the map next to the drawn route. bootInlineMap threads
    // skipSingleMarker through to the opener's opts so ensureMap skips it.
    {
      let openedOpts = null;
      const mWin = loadMapLeafletV2({ getElementById: (id) => (id === 'map-inline-container' ? { isConnected: true } : null) });
      mWin.window.mapLeaflet.mapInstance = { invalidateSize: function () {} };
      mWin.mapLeaflet.registerMapOpener((bundle) => { openedOpts = bundle.opts; return 'opened'; });
      mWin.mapLeaflet.bootInlineMap({
        home: { lat: 40, lon: -3, name: 'Madrid' },
        skipSingleMarker: true
      });
      await new Promise((r) => setTimeout(r, 10));
      t.assert(openedOpts && openedOpts.skipSingleMarker === true,
        'bootInlineMap threads skipSingleMarker through to the opener opts');
    }
    const mapViewFile = fs.readFileSync(path.join(__dirname, 'MapView.html'), 'utf8');
    t.assert(/if \(!opts\.skipSingleMarker\) renderSingleMarker/.test(mapViewFile),
      'MapView skips the single-mode home pin when skipSingleMarker is set');

    // A single-LOCATION open draws the canonical LOCATION pin, never a route
    // marker, so "my location" / place-details previews can not be mistaken for
    // a route view (user request). The pin is text-free and the seam-less
    // fallback must stay off the route palette too — a preview that degrades
    // badly is still a preview.
    {
      const start = mapViewFile.indexOf('function renderSingleMarker');
      const singleSrc = mapViewFile.slice(start, mapViewFile.indexOf('\n  function renderMultiMarkers', start));
      t.assert(start !== -1 && /ml\.makeLocationMarker\(L, lat, lon, \{ label: label, variant: 'selected' \}\)/.test(singleSrc),
        'renderSingleMarker draws the canonical location pin through the seam — as the SELECTED-place variant');
      t.assert(!/mapview-dest-marker|#e67e22/.test(singleSrc),
        'the single-location marker never uses a route marker (destination class / orange)');
      t.assert(/#f59e0b/.test(singleSrc),
        'the seam-less fallback pin keeps the selected-place gold (not the home cyan, not a route colour)');
      t.assert(/label: label/.test(singleSrc) && /panel\.map\.locationPin/.test(singleSrc),
        'the text-free pin is given an accessible name (i18n panel.map.locationPin)');
    }

    // The host naming carries the same distinction one level up: a preview of
    // ONE PLACE names itself a location preview, while a preview of a ROUTE
    // keeps its own route name. Swapping them is exactly how a location card
    // starts reading as a route view.
    {
      const pinCss = fs.readFileSync(path.join(__dirname, '..', 'panels', 'MapPanel.css'), 'utf8');
      t.assert(/\.mapview-loc-pin \{/.test(pinCss) && /\.mapview-loc-pin-body \{/.test(pinCss),
        'MapPanel.css styles the canonical location pin');
      t.assert(!/\.mapview-loc-pin-body \{[^}]*content:/.test(pinCss)
        && !/\.mapview-loc-pin-body \{[^}]*content\s*:/.test(pinCss),
        'the location pin body paints no text content (no number inside the pin)');
      // A selected place is not the home base: different colour, still ring, and
      // the pulsing halo stays the home base's own signature (user request).
      t.assert(/\.mapview-loc-pin--selected \.mapview-loc-pin-body \{[^}]*background: #f59e0b/.test(pinCss),
        'the selected-place pin is a different colour from the cyan home pin');
      t.assert(/\.mapview-loc-pin--selected \.mapview-loc-pin-halo \{[^}]*border: 2px solid/.test(pinCss),
        '...and wears a still ring instead of the home pin\u2019s halo');

      const singlePlaceHosts = [
        path.join(__dirname, 'SetLocationPicker.mjs'),
        path.join(__dirname, '..', 'panels', 'MapPanel.mjs'),
        path.join(__dirname, '..', 'panels', 'SetLocationPanel.mjs')
      ];
      singlePlaceHosts.forEach((file) => {
        const src = fs.readFileSync(file, 'utf8');
        const name = path.basename(file);
        t.assert(/(panel\.map|placeDetails)\.locationPreview/.test(src),
          name + ' names its single-place preview a location preview');
        t.assert(!/mapPreviewHtml\(\{[^)]*readOnlyPreview/.test(src),
          name + ' no longer names a single-place host a read-only MAP preview');
      });

      const routeHosts = [
        path.join(__dirname, '..', 'panels', 'SavedRoutesPanel.mjs'),
        path.join(__dirname, 'TripMapPreviewCard.mjs')
      ];
      routeHosts.forEach((file) => {
        const src = fs.readFileSync(file, 'utf8');
        t.assert(!/panel\.map\.locationPreview/.test(src),
          path.basename(file) + ' keeps its route-preview name (not a location preview)');
      });
    }

    // The Overpass POI-overlay engine is REMOVED (user decision): the map's
    // POI overlays were replaced by the waypoint-type filter (Types pill) so
    // no browser-side Overpass fetch remains to 504 against overloaded public
    // mirrors. Guard against regressing the old engine back in.
    t.assert(!/overpassInflight/.test(mapViewFile)
      && !/fetchAndRenderOverlay/.test(mapViewFile)
      && !/toggleOverlay/.test(mapViewFile)
      && !/overpass\.intermodal\.i0\.it|overpass-api\.de|overpass\.kumi\.systems/.test(mapViewFile),
      'MapView no longer contains the Overpass overlay engine (fetchAndRenderOverlay / overpassInflight / mirrors)');

    // Container not attached at boot tick (slot attach / sheet reveal racing
    // the caller's timer): bootInlineMap must self-heal with a bounded retry
    // instead of permanently missing the map. The console.warn only fires
    // after the retry budget is exhausted, so a late-arriving container still
    // boots and calls openMap exactly once.
    {
      let attached = false;
      const warns = [];
      const retryWin = loadMapLeafletV2({
        getElementById: (id) => {
          if (id !== 'map-inline-container') return null;
          return attached ? { isConnected: true } : null;
        }
      });
      retryWin.window.console.warn = function (msg) { warns.push(msg); };
      retryWin.document.body.contains = () => attached;
      let openCount = 0;
      let openedHome = null;
      retryWin.mapLeaflet.registerMapOpener((bundle) => { openCount++; openedHome = bundle.opts; return 'opened'; });
      retryWin.mapLeaflet.bootInlineMap({ home: { lat: 40, lon: -3, name: 'Madrid' } });
      // Container still missing a moment later → retry scheduled, no warn yet.
      t.assert(openCount === 0 && warns.length === 0,
        'transient container miss schedules a retry without logging a warning');
      // Simulate the container attaching just before the next retry tick.
      attached = true;
      await new Promise((r) => setTimeout(r, 180));
      t.assert(openCount === 1, 'retry boots the inline map once the container attaches (got ' + openCount + ')');
      t.assert(openedHome && openedHome.lat === 40 && openedHome.lon === -3, 'retry carries the original home opts');
      t.assert(warns.length === 0, 'no bailed warning when the retry succeeds (got ' + warns.length + ')');
    }

    // Caller-gone guard: a panel that unmounts during the retry window (its
    // own timer is cleared, but bootInlineMap's internal chain keeps probing)
    // must stop SILENTLY instead of emitting the noisy bail warning. The
    // cancelCheck is checked on every retry tick AND right before the warn.
    {
      let openCount = 0;
      const warns = [];
      let cancelled = false;
      const cancelWin = loadMapLeafletV2({
        getElementById: () => null // container never attaches
      });
      cancelWin.window.console.warn = function (msg) { warns.push(msg); };
      cancelWin.mapLeaflet.registerMapOpener(() => { openCount++; return 'opened'; });
      // Caller alive at boot, then "unmounts" mid-retry (simulates the panel
      // closing within the ~530ms boot window).
      cancelWin.mapLeaflet.bootInlineMap({
        home: { lat: 40, lon: -3, name: 'Madrid' },
        cancelCheck: function () { return cancelled; }
      });
      cancelled = true;
      await new Promise((r) => setTimeout(r, 2200)); // past the full retry budget
      t.assert(openCount === 0, 'cancelled boot never opens the map (got ' + openCount + ')');
      t.assert(warns.length === 0, 'cancelled boot stops silently — no bailed warning (got ' + warns.length + ')');
    }

    // ── PR-TF.27: Open-Meteo precipitation overlay (toggleOmRainLayer) ──
    {
      // Harness: sandbox exposes globalThis.OMWeatherMapLayer so the vendored
      // lib resolves without script injection; document.createElement returns a
      // script stub whose onload can be driven for the lazy-load path.
      let adapterCalls = 0;
      let scriptLoads = [];
      let registeredProtocols = [];
      const fakeAdapter = {
        addProtocol(proto, handler, settings) { registeredProtocols.push({ proto, handler, settings }); },
        createTileLayer(url, opts) {
          return { _omUrl: url, _opts: opts, added: 0, addTo(map) { map.addLayer(this); } };
        }
      };
      const fakeLib = {
        addLeafletProtocolSupport() { adapterCalls++; return fakeAdapter; },
        omProtocol() { return Promise.resolve({ data: null }); },
        defaultOmProtocolSettings: { marker: 'settings' },
        updateCurrentBounds() {}
      };
      function omHarness(preloadLib, consoleOverride) {
        const boundsCalls = [];
        const listeners = {};
        const map = {
          _layers: [],
          addLayer(l) { l.added = (l.added || 0) + 1; this._layers.push(l); },
          removeLayer(l) { this._layers = this._layers.filter((x) => x !== l); },
          hasLayer(l) { return this._layers.indexOf(l) !== -1; },
          on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
          off(evt, fn) { listeners[evt] = (listeners[evt] || []).filter((x) => x !== fn); },
          _listeners: listeners,
          getBounds() { return { getWest: () => -3.2, getSouth: () => 39.8, getEast: () => -2.8, getNorth: () => 40.2 }; }
        };
        const document = {
          head: { appendChild(s) { scriptLoads.push(s); } },
          body: { contains: () => true, appendChild() {}, removeChild() {} },
          getElementById: () => null,
          createElement: () => ({ appendChild() {}, setAttribute() {} })
        };
        const win = {
          console: { log() {}, warn() {}, error() {} },
          L: { GridLayer: { extend: () => function () {} } }
        };
        const sb = { window: win, document, console: consoleOverride || console, setTimeout, clearTimeout };
        if (preloadLib) {
          sb.OMWeatherMapLayer = Object.assign({}, preloadLib, {
            updateCurrentBounds(b) { boundsCalls.push(b); }
          });
        }
        vm.createContext(sb);
        vm.runInContext(mapStack.source(), sb);
        win.mapLeaflet.mapInstance = map;
        return { mapLeaflet: win.mapLeaflet, map, win, sb, boundsCalls };
      }

      // 1. Preloaded lib: toggle ON adds the GridLayer to the map, OFF removes it.
      {
        adapterCalls = 0; scriptLoads = []; registeredProtocols = [];
        const h = omHarness(fakeLib);
        const on1 = await h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(on1 === true, 'toggle(true) enables the overlay');
        t.assert(h.map._layers.length === 1 && h.map._layers[0]._omUrl.indexOf('variable=precipitation') !== -1,
          'precipitation GridLayer added to the map');
        t.assert(h.map._layers[0]._omUrl.indexOf('time_step=current_time_1H') !== -1 && h.map._layers[0]._omUrl.indexOf('dark=true') !== -1,
          'overlay URL uses current-hour + dark palette params');
        t.assert(h.map._layers[0]._opts.opacity === 0.75, 'overlay renders at 75% opacity');
        t.assert((h.map._layers[0]._opts.attribution || '').indexOf('Open-Meteo') !== -1
          && (h.map._layers[0]._opts.attribution || '').indexOf('CC BY 4.0') !== -1,
          'overlay carries the required CC BY 4.0 Open-Meteo attribution');
        t.assert(adapterCalls === 1, 'protocol adapter factory called exactly once');
        // Regression (user report: "No handler registered for protocol: om"):
        // the adapter only CREATES the protocol registry — the om:// handler
        // must be registered before createTileLayer resolves the om:// URL.
        t.assert(registeredProtocols.length === 1 && registeredProtocols[0].proto === 'om'
          && typeof registeredProtocols[0].handler === 'function',
          'om protocol handler registered via addProtocol(om, omProtocol)');
        t.assert(registeredProtocols[0].settings && registeredProtocols[0].settings.marker === 'settings',
          'om protocol handler registered with defaultOmProtocolSettings');
        // Bounds wiring: toggle-on feeds the current viewport bounds to the
        // engine (map-scoped data fetches) and subscribes to moveend.
        t.assert(h.boundsCalls.length >= 1, 'toggle-on pushes initial viewport bounds to updateCurrentBounds');
        t.assert((h.map._listeners.moveend || []).length >= 1, 'moveend → updateCurrentBounds wired while overlay is on');
        const on2 = await h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(on2 === true && h.map._layers.length === 1, 'toggle(true) when already on is a no-op (no duplicate layer)');
        t.assert(h.mapLeaflet.omRainLayerState() === true, 'state reflects on');
        const off = await h.mapLeaflet.toggleOmRainLayer(false);
        t.assert(off === false && h.map._layers.length === 0, 'toggle(false) removes the overlay');
        t.assert((h.map._listeners.moveend || []).length === 0, 'toggle-off removes the moveend bounds listener');
        t.assert(h.mapLeaflet.omRainLayerState() === false, 'state reflects off after removal');
      }

      // 2. Lazy-load path: lib absent at boot → script injection happens once,
      //    onload resolves it, toggle still works; second toggle reuses the lib.
      {
        adapterCalls = 0; scriptLoads = [];
        const h = omHarness(null);
        const pending = h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(scriptLoads.length === 1, 'lazy load injects the vendored script once');
        t.assert(scriptLoads[0].src.indexOf('om-weather-map-layer.js') !== -1, 'script src points at the vendored lib');
        h.sb.OMWeatherMapLayer = fakeLib;
        scriptLoads[0].onload && scriptLoads[0].onload();
        const on = await pending;
        t.assert(on === true && h.map._layers.length === 1, 'overlay enables after the lib loads');
        const off = await h.mapLeaflet.toggleOmRainLayer(false);
        t.assert(off === false, 'toggle off works after lazy load');
      }

      // 3. Guards: no map instance → false without throwing; map re-created
      //    between toggles → layer recreated on the new map.
      {
        adapterCalls = 0; scriptLoads = [];
        const h = omHarness(fakeLib);
        h.mapLeaflet.mapInstance = null;
        const none = await h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(none === false, 'no map instance → resolves false (no throw)');
        h.mapLeaflet.mapInstance = h.map;
        const on = await h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(on === true && h.map._layers.length === 1, 'enables once a map exists');
        // Simulate a re-mount: new map instance, old layer reference stale.
        const map2 = { _layers: [], addLayer(l) { this._layers.push(l); }, removeLayer(l) { this._layers = this._layers.filter((x) => x !== l); }, hasLayer(l) { return this._layers.indexOf(l) !== -1; }, on() {}, off() {}, getBounds() { return { getWest: () => 0, getSouth: () => 0, getEast: () => 1, getNorth: () => 1 }; } };
        h.mapLeaflet.mapInstance = map2;
        const on2 = await h.mapLeaflet.toggleOmRainLayer(true);
        t.assert(on2 === true && map2._layers.length === 1, 're-mount recreates the overlay on the new map');
      }

      // 4. Failure path: lib missing addLeafletProtocolSupport → resolves
      //    false with a warn, never throws.
      {
        adapterCalls = 0; scriptLoads = [];
        const warns = [];
        const badLib = { addLeafletProtocolSupport: undefined };
        const h = omHarness(null, { log() {}, warn(msg) { warns.push(msg); }, error() {} });
        const pending = h.mapLeaflet.toggleOmRainLayer(true);
        h.sb.OMWeatherMapLayer = badLib;
        scriptLoads[0] && scriptLoads[0].onload && scriptLoads[0].onload();
        const on = await pending;
        t.assert(on === false, 'missing adapter function resolves false');
        t.assert(warns.length === 1, 'failure warns once (not spammed)');
      }
    }

    // ── PR-TF.7: RainViewer radar overlay (toggleRainViewerLayer) ──
    {
      function radarHarness() {
        const layers = [];
        const map = {
          _layers: layers,
          addLayer(l) { layers.push(l); },
          removeLayer(l) { const i = layers.indexOf(l); if (i !== -1) layers.splice(i, 1); },
          hasLayer(l) { return layers.indexOf(l) !== -1; },
        };
        const win = {
          console: { log() {}, warn() {}, error() {} },
          L: {
            TileLayer: function () {},
            tileLayer(url, opts) { return { _rvUrl: url, _opts: opts, added: 0, addTo(m) { this.added++; m.addLayer(this); } }; }
          },
          RainViewer: {
            MAX_ZOOM: 7,
            tileUrlTemplate(frame) {
              return frame && frame.host && frame.path
                ? frame.host + frame.path + '/256/{z}/{x}/{y}/2/1_1.png' : '';
            },
          },
        };
        const sb = { window: win, console };
        vm.createContext(sb);
        vm.runInContext(mapStack.source(), sb);
        win.mapLeaflet.mapInstance = map;
        return { mapLeaflet: win.mapLeaflet, map, win };
      }

      const FRAME = { host: 'https://tilecache.rainviewer.com', path: '/v2/radar/9a786e35bf4c' };

      {
        const h = radarHarness();
        const on = await h.mapLeaflet.toggleRainViewerLayer(FRAME, true);
        t.assert(on === true, 'toggle(true) with a frame enables the radar overlay');
        t.assert(h.map._layers.length === 1, 'radar tile layer added to the map');
        const l = h.map._layers[0];
        t.assert(l._rvUrl === 'https://tilecache.rainviewer.com/v2/radar/9a786e35bf4c/256/{z}/{x}/{y}/2/1_1.png',
          'tile template URL built from the frame: ' + l._rvUrl);
        t.assert(l._opts.maxZoom === 7, 'max zoom capped at RainViewer limit 7');
        t.assert((l._opts.attribution || '').indexOf('RainViewer') !== -1
          && (l._opts.attribution || '').indexOf('rel="noopener noreferrer"') !== -1,
          'attribution credits RainViewer with a safe link');
        const on2 = await h.mapLeaflet.toggleRainViewerLayer(FRAME, true);
        t.assert(on2 === true && h.map._layers.length === 1, 'toggle(true) when already on is a no-op');
        t.assert(h.mapLeaflet.rainViewerLayerState() === true, 'state reflects on');
        const off = await h.mapLeaflet.toggleRainViewerLayer(null, false);
        t.assert(off === false && h.map._layers.length === 0, 'toggle(false) removes the overlay');
        t.assert(h.mapLeaflet.rainViewerLayerState() === false, 'state reflects off after removal');
      }

      {
        // Guards: no map → false; no frame → off; no RainViewer bridge → false.
        const h = radarHarness();
        h.mapLeaflet.mapInstance = null;
        const none = await h.mapLeaflet.toggleRainViewerLayer(FRAME, true);
        t.assert(none === false, 'no map instance → resolves false (no throw)');
        h.mapLeaflet.mapInstance = h.map;
        const noFrame = await h.mapLeaflet.toggleRainViewerLayer(null, true);
        t.assert(noFrame === false && h.map._layers.length === 0, 'null frame never enables');
        h.win.RainViewer = null;
        const noBridge = await h.mapLeaflet.toggleRainViewerLayer(FRAME, true);
        t.assert(noBridge === false, 'missing window.RainViewer bridge → false (no throw)');
      }
    }

    // ── PR-TF.3: waypoint sight-line polylines (renderSightLines) ──
    {
      function sightHarness() {
        const layers = [];
        const group = {
          _items: [],
          addLayer(l) { this._items.push(l); },
          clearLayers() { this._items = []; },
          addTo(m) { m.addLayer(this); return this; },
        };
        const map = {
          _layers: layers,
          addLayer(l) { layers.push(l); },
          removeLayer(l) { const i = layers.indexOf(l); if (i !== -1) layers.splice(i, 1); },
          hasLayer(l) { return layers.indexOf(l) !== -1; },
        };
        const drawn = [];
        const win = {
          console: { log() {}, warn() {}, error() {} },
          L: {
            layerGroup: () => group,
            polyline: (pts, opts) => { drawn.push({ type: 'line', pts, opts }); return { pts, opts }; },
            circleMarker: (latlng, opts) => { drawn.push({ type: 'dot', latlng, opts }); return { latlng, opts }; },
          },
        };
        const sb = { window: win, console };
        vm.createContext(sb);
        vm.runInContext(mapStack.source(), sb);
        win.mapLeaflet.mapInstance = map;
        return { mapLeaflet: win.mapLeaflet, map, drawn };
      }

      const LINES = [
        { from: { lat: 40.0, lon: -3.0, name: 'A' }, to: { lat: 40.1, lon: -3.1, name: 'B' }, bearing: 45, distanceKm: 12.3, cardinal: 'NE' },
        { from: { lat: 40.1, lon: -3.1, name: 'B' }, to: { lat: 40.2, lon: -3.2, name: 'C' }, bearing: 225, distanceKm: 15.6, cardinal: 'SW' },
      ];

      {
        const h = sightHarness();
        const ok = h.mapLeaflet.renderSightLines(LINES);
        t.assert(ok === true, 'renderSightLines returns true');
        t.assert(h.drawn.filter((d) => d.type === 'line').length === 2, 'two sight-line polylines drawn');
        t.assert(h.drawn.filter((d) => d.type === 'dot').length === 2, 'endpoint dots drawn');
        const line0 = h.drawn.find((d) => d.type === 'line');
        t.assert(line0.pts[0].lat === 40.0 && line0.pts[1].lon === -3.1, 'polyline connects from → to');
        t.assert((line0.opts.dashArray || '').length > 0, 'lines render dashed');
        // Re-render replaces (no duplicate lines).
        h.drawn.length = 0;
        h.mapLeaflet.renderSightLines(LINES);
        t.assert(h.drawn.filter((d) => d.type === 'line').length === 2, 're-render replaces, not appends');
        // Clear removes the group from the map.
        h.mapLeaflet.clearSightLines();
        t.assert(h.map._layers.length === 0, 'clearSightLines removes the group');
      }

      {
        // Guards: no map → false; empty lines → true but nothing drawn.
        const h = sightHarness();
        h.mapLeaflet.mapInstance = null;
        t.assert(h.mapLeaflet.renderSightLines(LINES) === false, 'no map → false (no throw)');
        h.mapLeaflet.mapInstance = h.map;
        h.drawn.length = 0;
        h.mapLeaflet.renderSightLines([]);
        t.assert(h.drawn.length === 0, 'empty lines draw nothing');
        h.mapLeaflet.renderSightLines(null);
        t.assert(h.drawn.length === 0, 'null lines draw nothing');
        h.mapLeaflet.clearSightLines();
        t.assert(true, 'clear is idempotent');
      }
    }

    // ── PR-TF.2 slices 2–3: GPS breadcrumb trail rendering ──
    {
      function trailHarness() {
        const layers = [];
        const group = {
          _items: [],
          addLayer(l) { this._items.push(l); },
          clearLayers() { this._items = []; },
          addTo(m) { m.addLayer(this); return this; },
        };
        const map = {
          _layers: [],
          addLayer(l) { this._layers.push(l); },
          removeLayer(l) { this._layers = this._layers.filter((x) => x !== l); },
          hasLayer(l) { return this._layers.indexOf(l) !== -1; },
        };
        const polyline = (pts, opts) => ({ _kind: 'polyline', _pts: pts, _opts: opts || {} });
        const circleMarker = (ll, opts) => ({ _kind: 'circle', _ll: ll, _opts: opts || {} });
        const win = {
          console: { log() {}, warn() {}, error() {} },
          L: {
            layerGroup: () => group,
            polyline,
            circleMarker,
          },
        };
        const sb = { window: win, document: { body: { contains: () => true } }, console, setTimeout, clearTimeout };
        vm.createContext(sb);
        vm.runInContext(mapStack.source(), sb);
        win.mapLeaflet.mapInstance = map;
        return { mapLeaflet: win.mapLeaflet, map, group };
      }

      const h = trailHarness();
      const ok = h.mapLeaflet.renderGpsTrail({
        trail: [[40, 0], [40.001, 0.001], [40.002, 0.002]],
        snapped: [[40, 0], [40.001, 0.001]],
        offTrail: [{ lat: 40.05, lon: 0.01 }],
      });
      t.assert(ok === true, 'renderGpsTrail returns true');
      t.assert(h.group._items.length === 3, 'trail + snapped + off-trail layers added');
      t.assert(h.group._items[0]._kind === 'polyline' && h.group._items[0]._pts.length === 3, 'raw trail polyline drawn');
      t.assert(h.group._items[0]._opts.dashArray === '6 6', 'trail uses the dashed breadcrumb style');
      t.assert(h.group._items[2]._kind === 'circle' && h.group._items[2]._ll[0] === 40.05, 'off-trail fix drawn as a red marker');
      t.assert(h.map._layers.length === 1, 'trail LayerGroup added to the map');

      // Re-render replaces the previous layers (no stacking).
      h.mapLeaflet.renderGpsTrail({ trail: [[40, 0], [40.001, 0.001]] });
      t.assert(h.group._items.length === 1, 're-render replaces layers (no duplication)');

      // Empty layers → group cleared, no crash.
      h.mapLeaflet.renderGpsTrail({});
      t.assert(h.group._items.length === 0, 'empty render clears the group');

      // clearGpsTrail removes the group from the map.
      h.mapLeaflet.clearGpsTrail();
      t.assert(h.map._layers.length === 0, 'clearGpsTrail removes the LayerGroup');
      h.mapLeaflet.clearGpsTrail(); // idempotent — no crash
      t.assert(h.mapLeaflet.renderGpsTrail(null) !== undefined, 'renderGpsTrail tolerates null layers without throwing');
    }

    // ── Offline-map proposal: tile warming + coverage helpers ─────────────
    // routeBbox / tilesForBbox / checkCacheCoverage / warmTilesForBbox /
    // warmRouteTiles / isRouteCached — pure + cache-truth logic with the
    // real tile templates, {s} subdomain enumeration and the versioned
    // tile cache name from window.OfflineCache (§0.2/§0.4/§0.5).
    console.log('\nOffline tile warming + coverage (offline-map proposal)');

    function loadWarm(hOpts) {
      hOpts = hOpts || {};
      // One record per tile request the warm makes, in order: the URL, the
      // options it was made with, and a `settle()` the test drives. The page
      // now stores each tile ITSELF (fetch → verify it is a real image →
      // cache.put), so "this tile landed" is exactly "the test settled its
      // fetch" — which is what keeps the staggered-drain regression honest.
      const fetches = [];
      const document = {
        head: { appendChild() {} },
        body: { contains: () => true, appendChild() {}, removeChild() {} },
        getElementById: () => null,
        createElement: (tag) => {
          if (tag === 'img') {
            const img = { referrerPolicy: '', onload: null, onerror: null, src: '', _fired: false };
            imgs.push(img);
            return img;
          }
          return { appendChild() {}, setAttribute() {} };
        }
      };
      const cacheStore = {};
      const caches = {
        open: () => Promise.resolve({
          match: (url) => Promise.resolve(cacheStore[url] ? { ok: true } : undefined),
          // The warm writes here (the page IS the writer now), so a tile the
          // test settled shows up as real coverage on the next scan.
          put: (url) => { cacheStore[url] = true; return Promise.resolve(); },
          delete: (url) => Promise.resolve(!!cacheStore[url]).then((had) => { delete cacheStore[url]; return had; })
        })
      };
      const window = {
        MAP_CONFIG: {
          tiles: [
            { id: 'osm', name: 'OpenStreetMap', label: 'Street', icon: '\uD83C\uDF0D', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 },
            { id: 'satellite', name: 'Esri', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19 },
            // A tile this stack has never heard of: it exists only here in the
            // config, which is how the tile pickers must learn about it.
            { id: 'relief', name: 'Esri World Shaded Relief', label: 'Relief', icon: '\u26F0\uFE0F', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}', maxZoom: 16 }
          ],
          overlays: [], routing: {}, geocoding: {}, defaults: { zoom: 12 }
        },
        OfflineCache: { TILE_CACHE: 'td-tiles-test' },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} }
      };
      const sandbox = {
        window, document, caches, console, setTimeout, clearTimeout, Response: Response,
        // A service worker existing is what makes an offline map possible; it
        // does NOT have to be controlling this document (see the warm's
        // persistence gate).
        navigator: hOpts.navigator || { serviceWorker: {} }
      };
      // The tile transport. hOpts.fetch replaces it: a never-settling promise
      // is a hung socket, and a non-image answer is the HTML page a tile host
      // returns for an over-zoom — neither may be stored or claimed.
      sandbox.fetch = hOpts.fetch || ((url, opts) => new Promise((resolve) => {
        fetches.push({
          url: url,
          opts: opts,
          settle: () => resolve(new Response(new Uint8Array([1, 2, 3]), {
            status: 200, headers: { 'Content-Type': 'image/png' }
          }))
        });
      }));
      vm.createContext(sandbox);
      vm.runInContext(mapStack.source(), sandbox);
      return { mapLeaflet: window.mapLeaflet, fetches: fetches, cacheStore: cacheStore };
    }

    // Settle every pending tile fetch until the warm resolves. The requests are
    // only issued after the coverage scan resolves (microtasks), so a
    // synchronous drain sees an empty list and the awaited warm would never
    // settle — the old drain left the whole offline block hanging (node exited
    // before t.report(), so those assertions silently never ran).
    async function drainWarm(fetches, promise) {
      let settled = false;
      promise.then(() => { settled = true; }, () => { settled = true; });
      let guard = 0;
      while (!settled && guard++ < 4000) {
        await new Promise((r) => setTimeout(r, 0));
        fetches.forEach((f) => { if (!f._done) { f._done = true; f.settle(); } });
      }
      return promise;
    }

    // Settle ONE pending tile per tick. The all-in-one-tick drain above masks a
    // shared-state bug in the warmer: batch siblings that share a `done` flag
    // all still complete, so the test sees the warm end even though only the
    // first sibling released its slot. Staggered settles are what a real
    // network does, and it is the mode that exposes the leak (user report: hung
    // on “Caching… N/N” near the end).
    async function drainWarmStaggered(fetches, promise) {
      let settled = false;
      promise.then(() => { settled = true; }, () => { settled = true; });
      let guard = 0;
      while (!settled && guard++ < 4000) {
        await new Promise((r) => setTimeout(r, 0));
        const next = fetches.filter((f) => !f._done)[0];
        if (next) { next._done = true; next.settle(); }
      }
      return promise;
    }

    {
      const h = loadWarm();
      const ml = h.mapLeaflet;

      // routeBbox: waypoints → padded bbox; null on empty/invalid.
      const bb = ml.routeBbox({ waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] });
      t.assert(Array.isArray(bb) && bb.length === 4
        && bb[0] < 40 && bb[2] > 40.1 && bb[1] < -3.1 && bb[3] > -3,
        'routeBbox pads the waypoint bbox');
      t.assert(ml.routeBbox({ waypoints: [] }) === null, 'routeBbox null on empty waypoints');
      t.assert(ml.routeBbox({ feature: { geometry: { coordinates: [[-3, 40], [-3.1, 40.1]] } } }) !== null,
        'routeBbox accepts GeoJSON feature geometry (lon/lat)');
      t.assert(ml.routeBbox({}) === null, 'routeBbox null on no geometry');

      // bboxForPoints (offline-map §12.2): raw point list → same padded
      // bbox math, used by the trip-designer area cache for manual routes.
      const ptsBb = ml.bboxForPoints([{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }]);
      t.assert(Array.isArray(ptsBb) && ptsBb.length === 4
        && ptsBb[0] < 40 && ptsBb[2] > 40.1 && ptsBb[1] < -3.1 && ptsBb[3] > -3,
        'bboxForPoints pads the raw waypoint bbox');
      t.assert(ml.bboxForPoints([]) === null, 'bboxForPoints null on empty list');
      t.assert(ml.bboxForPoints([{ lat: 1, lon: 2 }]) !== null, 'bboxForPoints accepts a single point');
      t.assert(ml.bboxForPoints([[40, -3], [40.1, -3.1]]) !== null, 'bboxForPoints accepts [lat, lon] pairs');
      t.assert(ml.bboxForPoints([{ lat: 'x', lon: 2 }]) === null, 'bboxForPoints null when every point is invalid');
      t.assert(ml.routeBbox({ waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] })[0] === ptsBb[0],
        'routeBbox and bboxForPoints share the same padded math');

      // F10: geometry WINS when both exist — a route polyline can bow outside
      // the waypoint bbox, so warming from the stops alone misses tiles.
      const geomBb = ml.routeBbox({
        waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }],
        feature: { geometry: { coordinates: [[-3, 39], [-3.2, 41]] } }
      });
      t.assert(geomBb && geomBb[0] < 39 && geomBb[2] > 41,
        'F10: routeBbox prefers the real geometry over the waypoint bbox');
      t.assert(ml.routeBbox({ routeFeature: { geometry: { coordinates: [[-3, 39], [-3.2, 41]] } } })[0] < 39,
        'F10: routeBbox also reads a saved route\'s routeFeature geometry');

      // countTilesForBbox: the cost shown on a download action BEFORE it runs.
      // It must equal what the download would actually fetch — same window
      // helper as tilesForBbox, so the two can never drift apart.
      const testBb = ml.routeBbox({ waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] });
      const urls = ml.tilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 16 });
      t.assert(typeof ml.countTilesForBbox === 'function', 'countTilesForBbox is exported');
      t.assert(ml.countTilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 16 }) === urls.length,
        'the counted tile total equals the URL list a download fetches');
      t.assert(ml.countTilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 12 })
        < ml.countTilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 16 }),
        'a narrower zoom window costs fewer tiles');
      t.assert(ml.countTilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 16 })
        === ml.tilesForBbox(testBb, { tileId: 'osm', minZoom: 12, maxZoom: 16, maxTiles: 10 }).length,
        'maxTiles does not change the count (the warm applies the cap, not the math)');
      t.assert(ml.countTilesForBbox(null, {}) === 0, 'no bbox → 0 tiles (never NaN)');
      t.assert(ml.countTilesForBbox([40, -3, 40, -3], { tileId: 'osm', minZoom: 16, maxZoom: 16 }) > 0,
        'a zero-area bbox still covers its own tile');

      // F11: the previews (widget/card) share the user's basemap choice.
      t.assert(typeof ml.activeTileId === 'function' && typeof ml.createBaseLayer === 'function',
        'F11: mapLeaflet exposes activeTileId + createBaseLayer for the previews');
      t.assert(typeof ml.activeTileId() === 'string' && ml.activeTileId().length > 0,
        'F11: activeTileId resolves a basemap id');
      // A map measures its box once; a card that grows afterwards keeps the old
      // viewport and leaves a tile-less strip. The seam that re-measures has to
      // exist for the widget that owns its own map (the previews observe their
      // hosts already), and it must fail CLOSED where ResizeObserver is absent.
      t.assert(typeof ml.watchResize === 'function',
        'mapLeaflet exposes watchResize for maps that own their own L.map');
      t.assert(ml.watchResize({}, {}) === false && ml.watchResize(null, null) === false,
        'watchResize refuses a missing map/host rather than throwing');

      // The configured basemap list reaches the public surface intact — this is
      // what the tile pickers render from (MapPanel), so a tile added to the
      // config appears everywhere with no code edit. Asserted against the real
      // stack with a FIFTH tile the stack has never heard of.
      t.assert(typeof ml.tileOptions === 'function',
        'mapLeaflet exposes tileOptions() — the ONE source of the tile pickers');
      const tileChoices = ml.tileOptions();
      t.assert(tileChoices.length === 3
        && tileChoices.map((o) => o.id).join(',') === 'osm,satellite,relief',
        'tileOptions reflects THIS config, in order (got '
        + tileChoices.map((o) => o.id).join(',') + ')');
      t.assert(tileChoices[2].label === 'Relief' && tileChoices[2].icon === '\u26F0\uFE0F',
        'a config-only tile carries its configured label + icon to the picker');

      // tilesForBbox: ONE URL per tile, on the host Leaflet itself picks
      // (`_getSubdomain()` = `subdomains[abs(x + y) % n]`), + Esri {z}/{y}/{x}.
      // Enumerating a/b/c stored the same image three times (2026-12-09).
      const small = [40, -3.1, 40.1, -3];
      const osmUrls = ml.tilesForBbox(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 });
      t.assert(osmUrls.length === 4,
        'osm {s} yields ONE URL per tile, not a/b/c × tile count (got ' + osmUrls.length + ')');
      t.assert(osmUrls.every((u) => u.indexOf('{s}') === -1 && u.indexOf('{z}') === -1 && u.indexOf('{x}') === -1 && u.indexOf('{y}') === -1),
        'tile URLs are fully substituted (no template placeholders left)');
      // The URL must be the one the LAYER will request, or the tile is stored and
      // then not found offline. Pin Leaflet's own rule: abs(x + y) % 3 over 'abc'.
      t.assert(osmUrls.every((u) => {
        const m = String(u).match(/^https:\/\/([a-c])\.tile\.openstreetmap\.org\/12\/(\d+)\/(\d+)\.png$/);
        if (!m) return false;
        return m[1] === 'abc'[Math.abs(Number(m[2]) + Number(m[3])) % 3];
      }), 'each tile carries the subdomain Leaflet\u2019s _getSubdomain() picks (abs(x + y) % 3)');
      const esriUrls = ml.tilesForBbox(small, { tileId: 'satellite', minZoom: 12, maxZoom: 12 });
      t.assert(esriUrls.length === 4 && esriUrls[0].indexOf('{s}') === -1
        && /\/tile\/12\/\d+\/\d+$/.test(esriUrls[0]),
        'esri template has no {s} and keeps {z}/{y}/{x} order');

      // checkCacheCoverage: cache truth, not metadata. Awaited so these
      // assertions actually gate the exit (the enclosing block is an async
      // IIFE) instead of resolving after t.report() as a fire-and-forget chain.
      let cov = await ml.checkCacheCoverage(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 });
      t.assert(cov.state === 'missing' && cov.total === osmUrls.length && cov.missingUrls.length === cov.total,
        'empty cache reports missing with full missing list');
      osmUrls.forEach((u) => { h.cacheStore[u] = true; });
      let cov2 = await ml.checkCacheCoverage(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 });
      t.assert(cov2.state === 'cached' && cov2.cached === osmUrls.length,
        'fully cached bbox reports cached');
      h.cacheStore[osmUrls[0]] = undefined;
      let cov3 = await ml.checkCacheCoverage(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 });
      t.assert(cov3.state === 'partial', 'one missing tile reports partial');
      // The missing list must NAME the tile that is actually absent. The scan
      // used to close over one shared URL variable in the pump loop, so a miss
      // was counted correctly but attributed to whichever URL was assigned
      // last in that batch — and warmTilesForBbox caches exactly this list, so
      // the download re-fetched cached tiles and never converged.
      t.assert(cov3.missingUrls.length === 1 && cov3.missingUrls[0] === osmUrls[0],
        'coverage names the exact missing tile (got ' + cov3.missingUrls[0] + ')');
      t.assert(new Set(cov3.missingUrls).size === cov3.missingUrls.length,
        'coverage lists each missing tile at most once');
      // warmTilesForBbox: skips already-cached, fetches + STORES the rest.
      const missing = cov3.missingUrls.slice();
      // Start the warm (it issues the tile fetches after the coverage scan),
      // settle them, then await — the promise only settles once onComplete has
      // fired and the real cache has been re-read.
      const fetchesBefore = h.fetches.length;
      const warmP = ml.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12,
        onComplete: () => {}
      });
      const warmRes = await drainWarm(h.fetches, warmP);
      t.assert(warmRes.attempted === missing.length && warmRes.skipped > 0,
        'warm skips already-cached tiles and fetches only the missing ones');
      const srcs = h.fetches.map((f) => f.url);
      t.assert(missing.every((u) => srcs.indexOf(u) !== -1),
        'every missing tile was fetched');
      // Non-circular check: the tiles this warm actually requested must equal
      // the tiles that are really absent from the cache (not the corrupted
      // list the scan used to hand over).
      const fetchedNow = h.fetches.slice(fetchesBefore).map((f) => f.url);
      // Compared against the pre-warm snapshot: the page STORES what it fetches
      // now, so reading the cache back here would only agree with itself. The
      // independent half is the last assertion — the warm's own writes are the
      // tiles that were absent, and nothing else.
      t.assert(fetchedNow.length === missing.length
        && missing.every((u) => fetchedNow.indexOf(u) !== -1),
        'the warm fetches exactly the tiles that were really missing ('
        + fetchedNow.length + '/' + missing.length + ')');
      t.assert(osmUrls.every((u) => !!h.cacheStore[u]),
        'the warm stored every tile of the bbox in the real cache');
      // OSM tile policy REQUIRES a valid HTTP Referer (no-referrer requests
      // get blocked: "Access blocked — referer is required…"). The tile
      // fetches send 'origin' — still privacy-preserving (no full URL/query)
      // but policy-compliant — and ask for a READABLE response, which is what
      // lets the page verify the tile before storing it.
      t.assert(h.fetches.every((f) => f.opts && f.opts.referrerPolicy === 'origin'
        && f.opts.mode === 'cors'),
        'tile fetches carry origin referer (privacy + OSM policy) in cors mode');
      // Persistence gate (§ review): warm must report the REAL stored count
      // from the tile cache — `loaded` only proves a network fetch, and a fetch
      // alone persists nothing (the "Cached but gone on restart" bug). The warm
      // promise must surface `verified`/`verifiedAll` from actual cache writes,
      // and resolve only after every tile settled.
      const warmP2 = ml.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12, onComplete: () => {}
      });
      const warmRes2 = await drainWarm(h.fetches, warmP2);
      t.assert(typeof warmRes2.verified === 'number' && warmRes2.verified >= 0
        && warmRes2.verified <= warmRes2.total,
        'warm result reports verified count from the real cache (got ' + warmRes2.verified + '/' + warmRes2.total + ')');
      t.assert(typeof warmRes2.verifiedAll === 'boolean',
        'warm result exposes verifiedAll (full-coverage truth from the real cache)');
      // isRouteCached: cache-truth state for a route.
      const routeSt = await ml.isRouteCached({ waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] });
      t.assert(routeSt === 'cached' || routeSt === 'partial', 'isRouteCached resolves from real cache coverage');

      // High-coverage threshold (user report: a usable download was branded
      // "partial" forever because a handful of tiles are unavailable
      // upstream). Zoom 13 keeps this URL set disjoint from the zoom-12
      // assertions above/below, and the box is widened because one URL per tile
      // (not three) leaves the old one too small for a 3% slack to mean anything.
      const bigBbox = [40, -3.2, 40.2, -3];
      const bigCov = { tileId: 'osm', minZoom: 13, maxZoom: 13 };
      const bigUrls = ml.tilesForBbox(bigBbox, bigCov);
      t.assert(bigUrls.length >= 20, 'zoom 13 gives a multi-tile set for the coverage ratio (' + bigUrls.length + ')');
      bigUrls.forEach((u) => { h.cacheStore[u] = true; });
      const dropFew = Math.max(1, Math.round(bigUrls.length * 0.03));
      bigUrls.slice(0, dropFew).forEach((u) => { delete h.cacheStore[u]; });
      const covHigh = await ml.checkCacheCoverage(bigBbox, bigCov);
      t.assert(covHigh.state === 'cached',
        'a few unavailable tiles still report cached (' + covHigh.cached + '/' + covHigh.total + ')');
      bigUrls.slice(dropFew, dropFew + Math.ceil(bigUrls.length * 0.2)).forEach((u) => { delete h.cacheStore[u]; });
      const covLow = await ml.checkCacheCoverage(bigBbox, bigCov);
      t.assert(covLow.state === 'partial',
        'a real coverage gap still reports partial (' + covLow.cached + '/' + covLow.total + ')');
      t.assert((await ml.isRouteCached({ waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] })) !== 'missing',
        'isRouteCached keeps its cache-truth contract with the coverage ratio');

      // Progress reporting (user report: the download looked frozen — the
      // post-warm verification scan ran for over a minute with no feedback).
      const covProgress = [];
      await ml.checkCacheCoverage(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 }, (done, total) => {
        covProgress.push([done, total]);
      });
      t.assert(covProgress.length > 0
        && covProgress[covProgress.length - 1][0] === osmUrls.length
        && covProgress[covProgress.length - 1][1] === osmUrls.length,
        'checkCacheCoverage reports scan progress through to the last tile');
      const warmPhases = [];
      // Fresh area: the phase assertions need tiles that are really missing.
      // A warm now STORES what it fetches, so a second pass over the same bbox
      // has nothing left to fetch and can only report the verification phase.
      Object.keys(h.cacheStore).forEach((u) => { delete h.cacheStore[u]; });
      const warmP3 = ml.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12,
        onProgress: (done, total, phase) => { warmPhases.push(phase); },
        onComplete: () => {}
      });
      await drainWarm(h.fetches, warmP3);
      t.assert(warmPhases.indexOf('warming') !== -1 && warmPhases.indexOf('verifying') !== -1,
        'warm reports both a warming phase and a verifying phase (got ' + JSON.stringify(warmPhases.slice(0, 6)) + ')');

      // Every tile must settle — including siblings started in the SAME
      // concurrency batch. With the shared-`done` regression, only the first
      // tile of each batch released its `active` slot: the queue drained one
      // tile per round-trip and the final batch's leaked slots meant
      // `active === 0` never became true, so the warm hung until the watchdog
      // (the reported "stuck at 353/360"). A zoom level and box nothing else
      // touches keeps the URL set disjoint from the coverage assertions above;
      // the box is wide enough for >1 concurrency batch at one URL per tile.
      const drainBbox = [40, -3.02, 40.02, -3];
      const drainOpts = { tileId: 'osm', minZoom: 16, maxZoom: 16 };
      const drainUrls = ml.tilesForBbox(drainBbox, drainOpts);
      t.assert(drainUrls.length > 8,
        'staggered-drain fixture spans more than one concurrency batch (' + drainUrls.length + ')');
      const warmStaggered = ml.warmTilesForBbox(drainBbox, {
        tileId: 'osm', minZoom: 16, maxZoom: 16,
        // Short deadline: a regression resolves with timedOut:true instead of
        // hanging the whole suite (the guard never settles on its own).
        timeoutMs: 2000,
        onComplete: () => {}
      });
      const staggeredRes = await drainWarmStaggered(h.fetches, warmStaggered);
      t.assert(staggeredRes.timedOut !== true,
        'staggered warm settles every tile instead of timing out (timedOut=' + staggeredRes.timedOut + ')');
      t.assert(staggeredRes.attempted === drainUrls.length,
        'every queued tile is accounted for when tile fetches settle one per tick ('
        + staggeredRes.attempted + '/' + drainUrls.length + ')');

      // warmRouteTiles rejects (with onError) on a route without waypoints.
      let rejected = false;
      await ml.warmRouteTiles({}, { onError: (err) => { rejected = /waypoints/.test(String(err.message)); } })
        .then(() => { t.assert(false, 'warmRouteTiles should reject without waypoints'); })
        .catch(() => {});
      t.assert(rejected === true, 'warmRouteTiles errors clearly without waypoints');

      // deleteTilesForBbox / clearRouteCache: remove the cached tiles for a
      // bbox/route from the REAL tile cache (user request — delete a route's
      // cached map). Cache truth: delete only what was stored; missing tiles
      // are simply absent. Runs AFTER the coverage checks above (which share
      // h.cacheStore) so it never disturbs the "empty cache" assertions.
      const routeForClear = { waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] };
      const clearOpts = { tileId: 'osm', minZoom: 12, maxZoom: 12 };
      const clearUrls = ml.tilesForBbox(small, clearOpts);
      clearUrls.forEach((u) => { h.cacheStore[u] = true; });
      const beforeClear = await ml.checkCacheCoverage(small, clearOpts);
      t.assert(beforeClear.state === 'cached', 'cache populated before delete');
      const delRes = await ml.deleteTilesForBbox(small, clearOpts);
      t.assert(delRes.deleted === clearUrls.length && delRes.total === clearUrls.length,
        'deleteTilesForBbox removes every cached tile (' + delRes.deleted + '/' + delRes.total + ')');
      const afterClear = await ml.checkCacheCoverage(small, clearOpts);
      t.assert(afterClear.state === 'missing', 'cache reports missing after delete (cache truth)');
      // clearRouteCache: route-level wrapper, same cache-truth result.
      clearUrls.forEach((u) => { h.cacheStore[u] = true; });
      const routeDel = await ml.clearRouteCache(routeForClear, clearOpts);
      t.assert(routeDel.deleted === clearUrls.length, 'clearRouteCache deletes the route\'s tiles');
      const afterRoute = await ml.isRouteCached(routeForClear, clearOpts);
      t.assert(afterRoute === 'missing', 'isRouteCached reports missing after clearRouteCache');

      // ── clearRouteOverlays (user report: "a new route showed the previously
      // shown waypoints") ────────────────────────────────────────────────
      // The inline map is a singleton the shell never rebuilds, so every
      // consumer inherits the previous one's layers. The guard must drop ALL
      // panel-owned route overlays and null their slots.
      t.assert(typeof ml.clearRouteOverlays === 'function', 'clearRouteOverlays is exposed on window.mapLeaflet');
      const removedLayers = [];
      const staleMap = {
        _mpWpGroup: { id: 'wp' },
        _mpRoute: { id: 'route' },
        _mpStepMarkers: { id: 'steps' },
        _mpDistMarkers: { id: 'dist' },
        _mpStepTooltip: { id: 'tooltip' },
        _mpPendingMarker: { id: 'pending' },
        _mpElevHoverMarker: { id: 'elev' },
        _srPreviewGroup: { id: 'preview' },
        removeLayer(l) { removedLayers.push(l); }
      };
      const clearedCount = ml.clearRouteOverlays(staleMap);
      t.assert(clearedCount === 8 && removedLayers.length === 8,
        'clearRouteOverlays removes every panel-owned overlay (got ' + clearedCount + ')');
      t.assert(staleMap._mpWpGroup === null && staleMap._mpRoute === null
        && staleMap._srPreviewGroup === null && staleMap._mpPendingMarker === null,
        'clearRouteOverlays nulls every overlay slot so a later clear cannot re-remove a dead layer');
      t.assert(ml.clearRouteOverlays({ removeLayer() {} }) === 0,
        'clearRouteOverlays is a no-op on a map with no route overlays (fresh map)');
      t.assert(ml.clearRouteOverlays(null) === 0 || typeof ml.clearRouteOverlays(null) === 'number',
        'clearRouteOverlays tolerates a missing map (no throw)');

      // renderPdfMapImage (high-res PDF raster basemap): exposed on the bridge,
      // and bails gracefully to null when a canvas isn't available (this VM
      // sandbox's canvas stub has no 2D context) or there aren't 2 points — so
      // callers always fall back to the vector schematic instead of hard-failing.
      t.assert(typeof ml.renderPdfMapImage === 'function', 'renderPdfMapImage exposed on window.mapLeaflet');
      const noRaster = await ml.renderPdfMapImage([{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }], { scale: 2 });
      t.assert(noRaster === null, 'renderPdfMapImage resolves null without a canvas (graceful fallback)');
      const tooFew = await ml.renderPdfMapImage([{ lat: 40, lon: -3 }], {});
      t.assert(tooFew === null, 'renderPdfMapImage resolves null for a single point');
      const empty = await ml.renderPdfMapImage([], {});
      t.assert(empty === null, 'renderPdfMapImage resolves null for no points');

      // ── Persistence-gate regression (user report: the Download-map CTA sat
      // on “↻ Retry” and never stored anything) ─────────────────────────────
      // A worker that EXISTS but does not control this document is the normal
      // state on a first load and right after a deploy. The warm used to bail
      // out with `cacheUnavailable` there — and since a tile was only ever
      // stored as a side effect of a worker intercepting an <img> preload,
      // nothing was written either. The page stores the tiles itself now, so
      // this case must STORE, report the REAL stored count, and merely report
      // that it was not controlled.
      const uncontrolled = loadWarm({
        navigator: { serviceWorker: { controller: null, ready: new Promise(() => {}) } }
      });
      let deadCompletes = 0;
      const deadRes = await drainWarm(uncontrolled.fetches, uncontrolled.mapLeaflet.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12,
        onComplete: () => { deadCompletes++; }
      }));
      t.assert(deadRes.cacheUnavailable !== true && deadRes.swControlled === false,
        'no controlling worker is not an error (control is not the store gate)');
      t.assert(deadRes.cached > 0 && deadRes.verified === deadRes.cached && deadCompletes === 1,
        'the page stores the tiles itself and reports the REAL stored count ('
        + deadRes.verified + ' verified)');
      t.assert(uncontrolled.mapLeaflet
        .tilesForBbox(small, { tileId: 'osm', minZoom: 12, maxZoom: 12 })
        .every((u) => !!uncontrolled.cacheStore[u]),
        'every tile of the warmed bbox is really in the tile cache');

      // A tile fetch that never settles (hung socket, dead proxy) counts as
      // failed after the per-tile ceiling instead of freezing the download.
      const stalled = loadWarm({ fetch: () => new Promise(() => {}) });
      const stalledRes = await stalled.mapLeaflet.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12, concurrency: 4, tileTimeoutMs: 30,
        onComplete: () => {}
      });
      t.assert(stalledRes.attempted > 0 && stalledRes.failed === stalledRes.attempted,
        'stalled tile fetches are counted as failed (got ' + stalledRes.failed + '/' + stalledRes.attempted + ')');

      // A tile host that answers an over-zoom or a rate limit with an HTML page
      // must never be stored: the cache would then hold an error page under a
      // tile URL, and Chrome's OpaqueResponseBlocking refuses it on every later
      // load. Verification is what makes that unrepresentable.
      const wrongType = loadWarm({
        fetch: () => Promise.resolve(new Response('<html>rate limited</html>', {
          status: 200, headers: { 'Content-Type': 'text/html' }
        }))
      });
      const wrongTypeRes = await wrongType.mapLeaflet.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12, onComplete: () => {}
      });
      t.assert(wrongTypeRes.failed === wrongTypeRes.attempted && wrongTypeRes.verified === 0,
        'a non-image answer is never stored and cannot verify coverage');

      // The overall watchdog always settles the warm exactly once with
      // `timedOut`, so every caller can leave the in-flight state and show a
      // real error.
      const slow = loadWarm({ fetch: () => new Promise(() => {}) });
      let slowCompletes = 0;
      const slowRes = await slow.mapLeaflet.warmTilesForBbox(small, {
        tileId: 'osm', minZoom: 12, maxZoom: 12, timeoutMs: 40, tileTimeoutMs: 5000,
        onComplete: () => { slowCompletes++; }
      });
      t.assert(slowRes.timedOut === true && slowCompletes === 1,
        'the overall deadline settles the warm once with timedOut');
      // And a tile that lands AFTER the deadline never double-reports.
      slow.fetches.forEach((f) => { f._done = true; f.settle(); });
      await new Promise((r) => setTimeout(r, 0));
      t.assert(slowCompletes === 1, 'post-deadline tile events never double-report onComplete');
    }

    // ── Waypoint point-type icon marker (MapPanel map canvas) ────────────
    // Regression: makeWaypointMarker should render the point-type emoji icon
    // (landmark, water, camp…) inside the colored chip when one is supplied,
    // and fall back to the numbered badge otherwise — so the map markers show
    // the same type the sidebar row badges do.
    (function iconMarkerTest() {
      const iconCalls = [];
      const tips = [];
      const tipOpts = [];
      const L = {
        marker: (ll, opts) => {
          iconCalls.push(opts.icon);
          return {
            bindTooltip(t, o) { tips.push(t); tipOpts.push(o); return this; },
            on() {}, addTo() {}
          };
        },
        divIcon: (o) => (o ? o.html + ' %%' + (o.className || '') : '')
      };
      const { mapLeaflet: ml2 } = loadMapLeafletV2({ L });
      ml2.makeWaypointMarker(L, 40, -3, 1, '#10b981', '💧');
      ml2.makeWaypointMarker(L, 40, -3, 2, '#3b82f6', null);
      ml2.makeWaypointMarker(L, 40, -3, 3, '#e67e22', '⛺', '3 · Camp');
      // User request: a caller can make the waypoint label tap/hover-only
      // (the Saved Routes preview does) while the default stays pinned
      // (MapPanel's detail label).
      ml2.makeWaypointMarker(L, 40, -3, 4, '#3b82f6', '💧', null, { permanent: false, direction: 'top' });
      t.assert(iconCalls.length === 4, 'makeWaypointMarker called for every variant');
      t.assert(tips[0] === '1', 'no-tip icon marker keeps the numeric tooltip');
      t.assert(tips.length === 3, 'plain numbered badge gets NO duplicate numeric tooltip');
      t.assert(tips[1] === '3 · Camp', 'tip arg overrides the tooltip with number + type label');
      t.assert(tipOpts[0] && tipOpts[0].permanent === true
          && tipOpts[0].direction === 'right' && tipOpts[0].className === 'mp-wp-map-label',
        'tooltip defaults stay pinned next to the marker (MapPanel label contract)');
      t.assert(tipOpts[2] && tipOpts[2].permanent === false && tipOpts[2].direction === 'top'
          && tipOpts[2].className === 'mp-wp-map-label',
        'per-call tooltip opts override permanent/direction but keep the shared label class');

      // Shared expand/fit glyph: ONE definition for MapView's fit button and
      // the Saved Routes preview marker (no second copy of the path).
      const glyph = ml2.expandIconSvg();
      t.assert(typeof glyph === 'string' && glyph.indexOf('M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6') !== -1,
        'expandIconSvg carries the shared glyph path');
      t.assert(glyph.indexOf('viewBox="0 0 24 24"') !== -1 && glyph.indexOf('width="16"') !== -1
          && glyph.indexOf('stroke="currentColor"') !== -1 && glyph.indexOf('aria-hidden="true"') !== -1,
        'expandIconSvg defaults: 24-unit viewBox, 16px, currentColor ink, aria-hidden');
      const glyphCustom = ml2.expandIconSvg({ size: 20, stroke: '#0b0f19' });
      t.assert(glyphCustom.indexOf('width="20"') !== -1 && glyphCustom.indexOf('height="20"') !== -1
          && glyphCustom.indexOf('stroke="#0b0f19"') !== -1,
        'expandIconSvg honours size + stroke overrides (preview uses the badge ink)');

      // Shared waypoint label body: captions every number (user request — the
      // bare coordinates/elevation delta meant nothing) and escapes user input,
      // because BOTH the Map panel markers and the Saved Routes preview render
      // it as tooltip markup.
      const wpLabel = ml2.waypointTooltipHtml({
        name: 'Summit', type: 'Landmark', lat: 38.99575, lon: -3.92328,
        distanceKm: 1.4, elev: 780, prevElev: 600
      });
      // The card leads with the waypoint itself (name + type badge) and puts
      // each number on its own captioned, ICONED row — user request: icons,
      // separation and something you can read at a glance instead of one
      // run-on "Label: value" line.
      t.assert(wpLabel.indexOf('class="mp-wp-tip"') !== -1
          && /<span class="mp-wp-tip-name">Summit<\/span>/.test(wpLabel)
          && /<span class="mp-wp-tip-type">Landmark<\/span>/.test(wpLabel),
        'waypointTooltipHtml is a card whose head carries the name + type badge (got ' + wpLabel + ')');
      const rowText = wpLabel.match(/class="mp-wp-tip-row"/g) || [];
      t.assert(rowText.length === 3, 'one row per available metric (distance + elevation + coordinates)');
      t.assert(/<span class="mp-wp-tip-ico" aria-hidden="true">🛣️<\/span><span class="mp-wp-tip-label">Distance<\/span><span class="mp-wp-tip-val">→ 1\.4 km<\/span>/.test(wpLabel),
        'the distance row is icon + caption + value');
      t.assert(/mp-wp-tip-label">Elevation<\/span><span class="mp-wp-tip-val">780 m<span class="mp-wp-tip-delta is-up">\+180 m<\/span><\/span>/.test(wpLabel),
        'the elevation row carries its delta, flagged as a climb');
      t.assert(/mp-wp-tip-label">Coordinates<\/span><span class="mp-wp-tip-val">38\.99575, -3\.92328<\/span>/.test(wpLabel),
        'the coordinates row keeps both values on one line');
      // The footer button is OPT-IN: only a surface that owns a context menu
      // (the Map panel) asks for it, so the read-only preview never offers an
      // action it cannot honour.
      t.assert(wpLabel.indexOf('mp-wp-tip-menu') === -1,
        'no menu button unless the caller asks for it (read-only preview)');
      const menuLabel = ml2.waypointTooltipHtml({ name: 'Summit', type: 'Camp', lat: 1, lon: 2, menu: true });
      t.assert(menuLabel.indexOf('<div class="mp-wp-tip-foot">') !== -1
          && menuLabel.indexOf('<button type="button" class="mp-wp-tip-menu" data-mp-wp-tip-action="menu">') !== -1
          && menuLabel.indexOf('More options') !== -1,
        'menu:true renders the footer button that opens the context menu');
      const iconLabel = ml2.waypointTooltipHtml({ name: 'Summit', type: 'Water', lat: 1, lon: 2, nameIcon: '⛳', typeIcon: '💧' });
      t.assert(iconLabel.indexOf('<span class="mp-wp-tip-ico" aria-hidden="true">⛳</span>Summit') !== -1
          && /<span class="mp-wp-tip-type"><span aria-hidden="true">💧<\/span> Water<\/span>/.test(iconLabel),
        'caller-supplied role/type icons land on the name and the badge');
      const startLabel = ml2.waypointTooltipHtml({ name: 'Start', type: 'Start', lat: 1, lon: 2, elev: 600 });
      t.assert(startLabel.indexOf('Distance') === -1,
        'the start waypoint label omits the leg distance (nothing travelled yet)');
      t.assert(startLabel.indexOf('>600 m<') !== -1 && startLabel.indexOf('mp-wp-tip-delta') === -1,
        'a waypoint without a previous elevation shows no delta');
      const downLabel = ml2.waypointTooltipHtml({ name: 'End', type: 'Destination', lat: 1, lon: 2, elev: 600, prevElev: 700 });
      t.assert(/mp-wp-tip-delta is-down">-100 m</.test(downLabel), 'a descent shows a negative delta');
      const nastyLabel = ml2.waypointTooltipHtml({ name: '<img src=x onerror=alert(1)>', type: '<b>x</b>', lat: 1, lon: 2, menu: true });
      t.assert(nastyLabel.indexOf('<img') === -1 && nastyLabel.indexOf('&lt;img') !== -1
          && nastyLabel.indexOf('<b>') === -1 && nastyLabel.indexOf('&lt;b&gt;') !== -1,
        'user-supplied names + custom types are escaped (tooltip markup boundary)');
      const nastyIcon = ml2.waypointTooltipHtml({ name: 'X', type: 'Y', lat: 1, lon: 2, nameIcon: '<svg onload=x>', typeIcon: '"><script>' });
      t.assert(nastyIcon.indexOf('<svg') === -1 && nastyIcon.indexOf('<script>') === -1
          && nastyIcon.indexOf('&lt;svg') !== -1,
        'icon strings are escaped too (they are caller-supplied markup slots)');
      t.assert(ml2.waypointTooltipHtml({ name: 'X', type: 'Waypoint', lat: 'nope', lon: null })
          .indexOf('>--, --<') !== -1,
        'missing coordinates degrade to --/-- instead of NaN');
      // The distance row (user request: "in the popover we need to include how
      // far we are from the current user location"). It sits above Coordinates
      // and is omitted entirely when the caller has no home to measure from.
      const homeLabel = ml2.waypointTooltipHtml({ name: 'Spring', type: 'Water', lat: 40.3, lon: -3.3, fromHomeKm: 12.4 });
      t.assert(/mp-wp-tip-label">From home base<\/span>\s*<span class="mp-wp-tip-val">12\.4 km</.test(homeLabel),
        'the card states how far the point is from the home base (got ' + homeLabel + ')');
      t.assert(homeLabel.indexOf('From home base') < homeLabel.indexOf('Coordinates'),
        '...above the coordinates, where the "where am I" answer belongs');
      t.assert(ml2.waypointTooltipHtml({ name: 'Spring', type: 'Water', lat: 40.3, lon: -3.3 })
          .indexOf('From home base') === -1,
        'no home known → no row (never a made-up 0 km)');
      t.assert(ml2.waypointTooltipHtml({ name: 'Here', type: 'Waypoint', lat: 40.3, lon: -3.3, fromHomeKm: 0 })
          .indexOf('>0 m<') !== -1,
        'a point AT the base reads 0 m, not a blank');
      t.assert(typeof iconCalls[0] === 'string' && iconCalls[0].indexOf('💧') !== -1
          && iconCalls[0].indexOf('mp-wp-map-marker-icon') !== -1,
        'icon variant renders the type emoji with the icon marker class');
      t.assert(iconCalls[0].indexOf('font-weight:900') === -1
          && iconCalls[0].indexOf('💧') !== -1, 'icon variant drops the numbered-badge style');
      // Both variants share the chip class: mapLeaflet sets
      // 'mp-wp-map-marker mp-wp-map-marker-icon' unconditionally and
      // .mp-wp-map-marker-icon is just the shared white border on the chip
      // (MapPanel.css), not an icon-only flag. The distinction that matters is
      // the badge CONTENT — the numbered variant renders the number and never
      // the point-type emoji. (This assertion used to also require the class to
      // be absent, which never matched the source; it went unnoticed because
      // the offline block above hung, so this test never executed.)
      t.assert(typeof iconCalls[1] === 'string' && iconCalls[1].indexOf('>2</span>') !== -1
          && iconCalls[1].indexOf('💧') === -1,
        'no-icon variant keeps the numbered badge (no point-type emoji)');
    })();

    // ── F1: GPX export carries real geometry + elevation (round trip) ──
    (function () {
      const mlx = loadMapLeafletV2().mapLeaflet;
      const gpxSb = { module: { exports: {} }, console: { log() {}, warn() {}, error() {} } };
      vm.createContext(gpxSb);
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'gpx.mjs'), 'utf8'), gpxSb);
      const GpxParser = gpxSb.module.exports;
      const track = [
        { lat: 40.0, lon: -3.0, elev: 300 },
        { lat: 40.05, lon: -3.05, elev: 420 },
        { lat: 40.1, lon: -3.1, elev: 510 },
      ];
      const gpx = mlx.buildGpx({ name: 'Loop', waypoints: [], track: track });
      t.assert(!!gpx && (gpx.match(/<trkpt/g) || []).length === 3,
        'buildGpx emits one <trkpt> per track vertex (F1)');
      t.assert(/<ele>420\.0<\/ele>/.test(gpx), 'buildGpx emits per-vertex <ele>');
      const parsed = GpxParser.parse(gpx);
      t.assert(parsed.waypoints.length === 3,
        'export → import round trip preserves the geometry vertex count');
      t.assert(parsed.waypoints[1].elev === 420 && parsed.waypoints[2].elev === 510,
        'round trip preserves per-vertex elevation');
      t.assert(parsed.waypoints[0].lat === 40.0 && parsed.waypoints[0].lon === -3.0,
        'round trip preserves coordinates');
      const legacy = mlx.buildGpx({ name: 'Legacy', waypoints: [{ lat: 1, lon: 2, name: 'A' }] });
      t.assert((legacy.match(/<trkpt/g) || []).length === 1,
        'buildGpx without a track still exports the waypoints');
      // A route that has BOTH the app's waypoints and a calculated route must
      // survive export → import as two things (stops + line), not as one long
      // list of unnamed points — the stop names, their POI kinds and both
      // elevations included.
      const stops = [
        { lat: 40.0, lon: -3.0, name: 'Car park', type: 'start' },
        { lat: 40.1, lon: -3.1, name: 'Spring', desc: 'Water source', type: 'water', elev: 820 },
      ];
      const both = GpxParser.parse(mlx.buildGpx({ name: 'Stops + line', waypoints: stops, track: track }));
      t.assert(both.stops.length === 2 && both.track.length === 3,
        'export → import keeps the 2 stops and the 3-vertex route apart');
      t.assert(both.stops[1].name === 'Spring' && both.stops[1].type === 'water',
        'a stop keeps its name and its POI type');
      t.assert(both.stops[1].elev === 820 && both.track[1].elev === 420,
        'and both halves keep their per-point elevation');
    })();

    // v10: the canonical route line + its dashed variant. One colour/weight
    // contract every surface draws through, so a widget cannot fork the route
    // colour; dashArray is opt-in for the un-routed straight-line preview.
    (function () {
      const polyCalls = [];
      const fakeL = {
        polyline: function (latlngs, opts) { polyCalls.push({ latlngs, opts }); return { addTo() { return this; } }; },
      };
      const mlp = loadMapLeafletV2({ L: fakeL }).mapLeaflet;
      const line = mlp.createRoutePolyline([[40, -3], [41, -2]], { weight: 3 });
      t.assert(!!line && polyCalls.length === 1, 'createRoutePolyline builds one polyline');
      t.assert(polyCalls[0].opts.color === '#06b6d4' && polyCalls[0].opts.weight === 3,
        'the canonical cyan default colour is used when the caller passes only a weight');
      t.assert(polyCalls[0].opts.lineCap === 'round' && polyCalls[0].opts.lineJoin === 'round',
        'route lines keep the shared round cap/join');
      t.assert(polyCalls[0].opts.dashArray === undefined,
        'a solid route carries no stray dash pattern');
      polyCalls.length = 0;
      mlp.createRoutePolyline([[40, -3], [41, -2]], { dashArray: '6 8' });
      t.assert(polyCalls[0].opts.dashArray === '6 8',
        'the dashed variant passes through createRoutePolyline (un-routed preview)');
      t.assert(mlp.createRoutePolyline([[40, -3]], {}) === null
        && mlp.createRoutePolyline(null, {}) === null,
        'fewer than 2 points returns null (nothing drawn, no throw)');
    })();

    // ── Canonical map preview — markup, boot, expand, private mini map ──
    // One markup + one boot + one expand for every compact preview surface.
    // The host id + marker classes ARE the styling contract MapView.html /
    // MapPanel.css key their inline-chrome rules on, so the string is pinned
    // literally here: a surface that hand-writes its own host defeats those
    // rules and renders the whole fullscreen modal inside a thumbnail.
    (function () {
      const mlx = loadMapLeafletV2().mapLeaflet;

      const def = mlx.mapPreviewHtml();
      t.assert(def === '<div class="mp-cond-map map-readonly" id="map-inline-container"'
          + ' aria-label="Read-only map preview"></div>',
        'mapPreviewHtml() is the canonical compact host (class pair + host id + default label)');
      t.assert(mlx.MAP_PREVIEW_HOST_ID === 'map-inline-container'
        && mlx.MAP_PREVIEW_HOST_CLASS === 'mp-cond-map map-readonly',
        'the host id + marker class pair are exposed as the contract constants');

      // id: null — a PRIVATE preview map must never add a second
      // #map-inline-container for the shared singleton modal to mount into.
      const priv = mlx.mapPreviewHtml({ id: null, extraClass: 'td-canvas-leaflet-host', hidden: true });
      t.assert(!/ id="/.test(priv)
        && priv.indexOf('<div class="mp-cond-map map-readonly td-canvas-leaflet-host"') === 0
        && / hidden><\/div>$/.test(priv),
        'id:null omits the shared host id (private maps) while keeping the canonical classes');

      // variant 'readonly' keeps the full-size view-only preview's own class
      // set (Saved Routes preview + draw mode keep their navigation kit).
      t.assert(mlx.mapPreviewHtml({ variant: 'readonly', extraClass: 'pp-fill' })
          .indexOf('<div class="map-readonly pp-fill" id="map-inline-container"') === 0,
        'the readonly variant emits only map-readonly (no compact box)');

      // Escaped label — the string crosses an output boundary.
      const evil = mlx.mapPreviewHtml({ ariaLabel: '"><img src=x onerror=alert(1)>' });
      t.assert(evil.indexOf('<img') === -1 && evil.indexOf('&quot;') !== -1,
        'mapPreviewHtml escapes the caller label (no markup injection)');
    })();

    await (async function () {
      // bootMapPreview: resolves the caller's OWN host, defers one tick, then
      // hands off to bootInlineMap. A busy host is skipped (one boot per host)
      // so a panel re-render cannot queue duplicate boots.
      const host = { isConnected: true, id: 'map-inline-container' };
      const booted = [];
      const root = { querySelector: (sel) => (sel === '#map-inline-container' ? host : null) };
      const mlx = loadMapLeafletV2({
        getElementById: (id) => (id === 'map-inline-container' ? host : null),
        inspector: null,
      }).mapLeaflet;
      mlx.registerMapOpener(async function (bundle) { booted.push(bundle.opts); });

      const scheduled = mlx.bootMapPreview({ root: root, home: { lat: 40, lon: -3, name: 'Home' } });
      t.assert(scheduled === true && booted.length === 0,
        'bootMapPreview schedules the boot (one tick, slot has attached)');
      t.assert(mlx.bootMapPreview({ root: root }) === false,
        'a second boot for the same host is skipped (one-boot-per-host guard)');

      // Cancelled before the tick — nothing boots, and the guard clears so a
      // later render can try again.
      const host2 = { isConnected: true, id: 'map-inline-container' };
      const root2 = { querySelector: () => host2 };
      const mlx2 = loadMapLeafletV2({ getElementById: () => host2 }).mapLeaflet;
      mlx2.registerMapOpener(async function (bundle) { booted.push(bundle.opts); });
      mlx2.bootMapPreview({ root: root2, cancelCheck: () => true, delay: 0 });
      await new Promise(function (r) { setTimeout(r, 5); });
      t.assert(mlx2.bootMapPreview({ root: root2, delay: 0 }) === true,
        'a cancelled boot releases the host guard (next render retries)');
    })();

    (function () {
      // renderMiniRouteMap: the canonical PRIVATE preview map (a surface that
      // must keep its own Leaflet instance next to the shared singleton).
      const calls = { maps: 0, fits: 0, latlngs: [] };
      const fakeL = {
        map: function () { calls.maps++; return { fitBounds() { calls.fits++; }, remove() {} }; },
        tileLayer: function () { return { addTo() { return this; } }; },
        polyline: function (latlngs) { calls.latlngs.push(latlngs); return { setLatLngs() {}, addTo() { return this; } }; },
        marker: function () { return { setLatLng() {}, addTo() { return this; } }; },
        divIcon: function (o) { return o; },
        latLngBounds: function () { return {}; },
      };
      const mlx = loadMapLeafletV2({ L: fakeL }).mapLeaflet;
      const host = { hidden: true, isConnected: true };
      const pts = [{ lat: 40.0, lon: -3.0 }, { lat: 40.1, lon: -3.1 }];

      t.assert(mlx.renderMiniRouteMap({ host, points: pts }) === true,
        'renderMiniRouteMap draws a private map for a coordinate route');
      t.assert(calls.maps === 1 && calls.fits === 1 && host.hidden === false,
        'the map is created once, fitted to the route, and the host is revealed');
      t.assert(host._tdLeafletMarkers.length === 2 && host._tdLeafletPolyline,
        'start/end markers + the canonical polyline are stored on the host slots');

      // Route swap updates in place (no second L.map → no stacked tile layer).
      mlx.renderMiniRouteMap({ host, points: [{ lat: 41, lon: -4 }, { lat: 41.1, lon: -4.1 }] });
      t.assert(calls.maps === 1 && calls.fits === 2,
        'a route swap reuses the live map (in-place update, no re-init)');

      // Teardown: fewer than 2 coordinate points hides the host again.
      mlx.renderMiniRouteMap({ host, points: [{ lat: 41, lon: -4 }] });
      t.assert(host.hidden === true && host._tdLeafletMap === null,
        'under 2 points tears the private map down and hides the host');
      t.assert(mlx.renderMiniRouteMap({ points: pts }) === false
        && mlx.renderMiniRouteMap({ host: null }) === false,
        'a missing host is a clean false (no throw)');
    })();

    (function () {
      // renderLocationPreview: the single-LOCATION sibling of the private
      // preview map — one place, its own Leaflet instance, the canonical pin.
      // This is what the Favourites / Discovery detail previews draw, and the
      // place-based contract differs from the route one in exactly the ways
      // pinned here (one point is enough; the base layer comes from the user's
      // ACTIVE basemap so a downloaded area still paints).
      const calls = { maps: 0, views: 0, markers: 0, removed: 0, tileLayers: [] };
      const fakeL = {
        map: function () {
          calls.maps++;
          return { setView(latlng, zoom) { calls.views++; this.last = [latlng, zoom]; }, remove() { calls.removed++; } };
        },
        tileLayer: function (url) { calls.tileLayers.push(url); return { addTo() { return this; } }; },
        marker: function (latlng, opts) {
          calls.markers++;
          return {
            latlng, opts, added: null,
            on() { return this; }, bindTooltip() { return this; },
            addTo(parent) { this.added = parent; return this; },
            setLatLng(next) { this.latlng = next; return this; },
            getElement() { return null; },
          };
        },
        divIcon: function (o) { return o; },
      };
      // A configured basemap list + the user's saved choice ('topo') — the
      // preview must read BOTH through the seam, never a fixed tile server.
      const harness = loadMapLeafletV2({ L: fakeL, localStorageData: { mp_activeTile: 'topo' } });
      harness.window.MAP_CONFIG = {
        tiles: [
          { id: 'osm', name: 'OpenStreetMap', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 },
          { id: 'topo', name: 'OpenTopoMap', url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', maxZoom: 17 },
        ],
        overlays: [], routing: {}, geocoding: {}, defaults: { zoom: 12 },
      };
      const mlx = harness.mapLeaflet;
      const host = { hidden: true, isConnected: true };

      t.assert(mlx.renderLocationPreview({ host: host, lat: 40.01, lon: -3.01, label: 'North Peak' }) === true,
        'renderLocationPreview draws a private map for a single place');
      t.assert(calls.maps === 1 && calls.views === 1 && calls.markers === 1 && host.hidden === false,
        'the map is created once, centred on the place, and the host is revealed');
      t.assert(host._tdLeafletMap && host._tdLocationMarker,
        'the map + marker are stored on the canonical host slots');
      t.assert(host._tdLeafletMap.last[0][0] === 40.01 && host._tdLeafletMap.last[0][1] === -3.01,
        'the view is centred on the place coordinates');
      t.assert(host._tdLocationMarker.latlng[0] === 40.01 && host._tdLocationMarker.latlng[1] === -3.01,
        'the pin sits on the place, not on a route endpoint');
      t.assert(host._tdLocationMarker.opts
        && String(host._tdLocationMarker.opts.icon.className).indexOf('mapview-loc-pin') !== -1,
        'the marker uses the canonical LOCATION pin (never a waypoint chip)');
      t.assert(host._tdLocationMarker.opts.interactive === true,
        'the pin is interactive by default (hover shows the place label)');

      // The basemap is the user's ACTIVE one — the whole point of replacing the
      // fixed tile.openstreetmap.org raster: a topo-warmed offline area paints.
      t.assert(calls.tileLayers.length === 1
        && String(calls.tileLayers[0]).indexOf('opentopomap') !== -1,
        'the preview paints the ACTIVE basemap layer (topo here), not a fixed OSM tile');

      // A place swap updates in place (no second L.map → no stacked tile layer).
      mlx.renderLocationPreview({ host: host, lat: 41, lon: -4 });
      t.assert(calls.maps === 1 && calls.views === 2 && calls.markers === 1,
        'a place swap reuses the live map (in-place update, no re-init)');
      t.assert(host._tdLocationMarker.latlng[0] === 41,
        'the pin is moved to the new place on the same marker');

      // Teardown + the fail-closed path: missing/invalid coordinates must not
      // leave a live preview showing the PREVIOUS place.
      mlx.destroyLocationPreview(host);
      t.assert(calls.removed === 1 && host._tdLeafletMap === null && host.hidden === true,
        'destroyLocationPreview releases the instance and hides the host');
      mlx.renderLocationPreview({ host: host, lat: 41, lon: -4 });
      t.assert(mlx.renderLocationPreview({ host: host, lat: 'nope', lon: null }) === false
        && host.hidden === true && host._tdLeafletMap === null,
        'an unparseable coordinate tears the preview down instead of showing a stale place');

      // Degenerate latitude/longitude 0 is a REAL place (equator / Greenwich).
      t.assert(mlx.renderLocationPreview({ host: host, lat: 0, lon: 0 }) === true,
        'lat/lon 0,0 is drawn (equator + prime meridian are places, not "missing")');

      // A PASSIVE preview can opt out of an interactive pin: the dashboard card
      // is ONE tap target that opens the location panel, so a pin offering a
      // pointer cursor for nothing would be a small trap. Default stays
      // interactive, i.e. an absent option must not change existing callers.
      mlx.destroyLocationPreview(host);
      t.assert(mlx.renderLocationPreview({ host: host, lat: 40.01, lon: -3.01, interactive: false }) === true,
        'a passive preview still draws');
      t.assert(host._tdLocationMarker.opts.interactive === false,
        'interactive:false makes the preview pin passive (a host that owns the tap)');

      t.assert(mlx.renderLocationPreview({ host: null, lat: 1, lon: 1 }) === false
        && mlx.renderLocationPreview({ lat: 1, lon: 1 }) === false,
        'a missing host is a clean false (no throw)');
      t.assert(mlx.destroyLocationPreview(null) === undefined,
        'destroyLocationPreview tolerates a missing host');
    })();

    (function () {
      // expandMapPreview / collapseMapPreview: the ONE preview ⇄ fullscreen
      // flip. The singleton modal is re-parented to <body>, reset to its base
      // fullscreen CSS, and handed back to the caller's host on collapse.
      const listeners = { click: [], keydown: [] };
      const modal = {
        parentNode: null,
        classList: {
          _set: { hidden: true },
          remove(c) { delete this._set[c]; },
          add(c) { this._set[c] = true; },
          contains(c) { return !!this._set[c]; },
        },
        style: {},
        querySelector: () => null,
      };
      const home = {
        id: 'map-inline-container', isConnected: true, focus() {},
        appendChild(node) { node.parentNode = home; },
      };
      modal.parentNode = home;
      const closeBtn = { focus() {}, contains: () => false, addEventListener() {} };
      const doc = {
        body: { appendChild(node) { node.parentNode = doc.body; } },
        getElementById: (id) => (id === 'map-view-modal' ? modal : (id === 'map-view-close' ? closeBtn : null)),
        addEventListener: (type, fn) => { if (listeners[type]) listeners[type].push(fn); },
        removeEventListener: (type, fn) => {
          if (!listeners[type]) return;
          listeners[type] = listeners[type].filter((f) => f !== fn);
        },
      };
      const win = { console: { log() {}, warn() {}, error() {} } };
      const sandbox = { window: win, document: doc, console, setTimeout, clearTimeout };
      vm.createContext(sandbox);
      vm.runInContext(mapStack.source(), sandbox);
      const mlx = sandbox.window.mapLeaflet;

      let collapsed = 0;
      t.assert(mlx.expandMapPreview({ onCollapse: () => { collapsed++; } }) === true,
        'expandMapPreview flips the preview to the fullscreen modal');
      t.assert(modal.classList.contains('map-preview-expanded')
        && !modal.classList.contains('hidden'),
        'the expanded modal carries the canonical class and is visible');
      t.assert(listeners.keydown.length === 1 && listeners.click.length === 1,
        'Escape + the native ✕ are wired once (capture phase, not per-expand)');

      // Escape collapses through the shared handler and hands the modal back.
      listeners.keydown[0]({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
      t.assert(collapsed === 1 && modal.parentNode === home,
        'Escape collapses the overlay back into the preview host');
      t.assert(listeners.keydown.length === 0 && listeners.click.length === 0,
        'the document listeners are removed on collapse (no leak)');
      t.assert(mlx.collapseMapPreview() === false,
        'collapseMapPreview is a safe no-op when nothing is expanded');
    })();

    if (!t.report()) process.exit(1);
  })();
}

run().catch((err) => { console.error(err); process.exit(2); });
