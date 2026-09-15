/**
 * MapWidget.tests.js — dashboard location + mini-map preview tests.
 *
 * Coverage (6 groups):
 *   1. Source check.
 *   2. Empty state renders when no location set.
 *   3. Populated card is a read-only location summary.
 *   4. Mount renders populated card with mini-map container.
 *   5. Mount populates data-bind hooks from cache/props.
 *   6. Unmount clears slot and destroys Leaflet map instance.
 *
 * Run:    node src/views/widgets/MapWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'MapWidget.mjs'), 'utf8');
// The widget imports its string resolver from the real bridge module; the vm
// sandbox has no import graph, so evaluate the SAME source in-scope (below)
// instead of stubbing it — the tests then exercise the shipping resolver.
const i18nBridgeSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'i18n-bridge.mjs'), 'utf8');
// The canonical coordinate-label predicates ship on GlobalLocationStore. Same
// rule as the i18n bridge above: evaluate the real module and borrow them so
// these tests pin the SHIPPING predicate instead of a re-typed regex. Its
// module-scope side effects (storage read, cross-tab subscribe, the
// window.globalLocationStore assignment) run against a throwaway window, so
// the per-test `home` injection below stays authoritative.
const storeSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'utils', 'GlobalLocationStore.mjs'), 'utf8');
function realStorePredicates() {
  const w = {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    addEventListener: () => {}, removeEventListener: () => {}
  };
  const sb = { console, document: {}, window: w };
  vm.createContext(sb);
  vm.runInContext(stripEsm(storeSrc), sb, { filename: 'GlobalLocationStore.mjs' });
  return w.globalLocationStore;
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _nodeAttrs: {},
    _leafletMap: null,
    // Root-level DOM hooks the widget uses when it marks the populated card
    // clickable (setAttribute/classList/addEventListener on the slot itself).
    // Stateful so the F15 empty-remount test can observe the reset.
    _attrs: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return (k in this._attrs) ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      contains(c) { return !!this._set[c]; }
    },
    // Handlers are captured so the click/keyboard routing (
    // home editor vs read-only place panel) is exercisable.
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    removeEventListener() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    querySelectorAll: function(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return [];
        return [this._mkNode(fp)];
      }
      return [];
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        // Recorded so the role="img" aria-label contract is assertable.
        setAttribute(k, v) { self._nodeAttrs[fp + '|' + k] = String(v); },
        isConnected: true,
        parentNode: { removeChild: function() {} },
        _leaflet_map: null,
        remove: function() {},
      };
      return node;
    },
  };
  return slot;
}

/**
 * A Leaflet stub real enough to reach the marker + its divIcon, so the PIN
 * markup is assertable. The default sandbox stub is deliberately too bare:
 * it resolves to a bare function, `L.map` throws, and the widget's catch
 * swallows it — which is how the coordinate-initial pin shipped unobserved.
 */
function fakeLeaflet() {
  const calls = { markers: [], divIcons: [] };
  const map = { addLayer() {}, fitBounds() {}, setView() {}, invalidateSize() {}, remove() {} };
  return {
    calls,
    L: {
      map: function() { return map; },
      tileLayer: function() { return { addTo() { return this; } }; },
      divIcon: function(o) { calls.divIcons.push(o); return { _icon: o }; },
      marker: function(latlng, o) { calls.markers.push({ latlng, opts: o }); return { addTo() { return this; } }; }
    }
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  // Every localStorage write, so tests can assert that a mount does NOT touch
  // a key it must leave alone (the AT card and the home cache).
  const writes = {};
  // Pass `opts.leaflet` (from fakeLeaflet().L) in tests that must reach the
  // pin markup; the bare default is kept for everything else so the richer
  // stub can't silently change those assertions.
  const fakeMapLeaflet = {
    ensureLeaflet: function() {
      return Promise.resolve(opts.leaflet || function() { return {}; });
    }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { writes[k] = String(v); },
      removeItem(k) { delete writes[k]; },
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    BaseWidget: {
      // Mirrors the REAL BaseWidget markup (title span + its id, and the
      // container's aria-labelledby). The map card's title id is an a11y
      // contract other surfaces reference, so the harness must not hide it.
      header: function(emoji, title, meta, opts) {
        var titleId = (opts && opts.titleId) ? ' id="' + opts.titleId + '"' : '';
        return '<div class="w-h">'
          + '<span class="w-emoji" aria-hidden="true">' + emoji + '</span>'
          + '<span class="w-title"' + titleId + '>' + title + '</span>'
          + '</div>';
      },
      container: function(body, extraClass, opts) {
        var labelledBy = (opts && opts.labelledBy) ? ' aria-labelledby="' + opts.labelledBy + '"' : '';
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '"' + labelledBy + '>' + body + '</div>';
      }
    },
    // Only the predicates come from the real module — `getHomeLocationFlat`
    // stays the per-test `home` injection (the real one would read this
    // throwaway sandbox's empty storage and blank every fixture).
    globalLocationStore: Object.assign({
      getHomeLocationFlat: function() {
        return opts.home || null;
      }
    }, (function() {
      const real = realStorePredicates();
      return {
        stripGeocoderFallbackName: real.stripGeocoderFallbackName,
        isCoordLikeName: real.isCoordLikeName,
        placeLabel: real.placeLabel
      };
    })()),
    WikiService: {
      getSummary: function() { return Promise.resolve(null); }
    },
    cachedRpc: function() { return Promise.resolve(''); },
    mapLeaflet: fakeMapLeaflet,
    WidgetRegistry: {
      register: function() {},
      has: function() { return false; }
    },
    globalShowPanel: function() {},
    // Supplied per test (null by default): the Active Trip's canonical
    // "where am I" pointer and the inspector the card opens a panel on.
    atCurrentLocation: opts.atCurrentLocation || null,
    globalRightInspector: opts.rightInspector || null,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  // MapWidget imports WikiService as a real ESM module; the vm sandbox
  // strips that import, so expose the stub as a bare global (classic-script
  // bare identifiers resolve against the context's global object, i.e. `sb`,
  // not `sb.window`).
  sb.WikiService = win.WikiService;
  vm.createContext(sb);
  // `resolveText` from js/i18n-bridge.mjs — the single locale-aware resolver
  // (`import` stripped by stripEsm; the declaration lands in this scope).
  vm.runInContext(stripEsm(i18nBridgeSrc), sb, { filename: 'i18n-bridge.mjs' });
  return { sandbox: sb, writes: writes };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('MapWidget.mjs: static source check', (t) => {
    t.assert(/import \{ WikiService \} from '\/js\/services\/WikiService\.mjs'/.test(mjsSrc), 'imports WikiService from /js/services');
    t.assert(/window\.mountMapWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountMapWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/window\.refreshMapWidget\s*=/.test(mjsSrc), 'refresh attached');
  });

  await tester.group('empty state renders when no location set', (t) => {
    const sb = buildSandbox({ home: null });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot);
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'renders widget card');
    t.assert(slot._innerHTML.indexOf('No location set') !== -1, 'renders empty message');
    t.assert(slot._innerHTML.indexOf('dash-map-set-btn') !== -1, 'renders set button');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper (registry hides every other direct child in mini
    // mode) — the empty card used to be blank when collapsed.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="dash-map-root"'),
      'empty state ships a collapsed preview as a direct child of .widget (blank-mini regression)');
  });

  await tester.group('populated card opens the set-home panel when tapped', (t) => {
    t.assert(mjsSrc.indexOf('id="dash-map-explore-btn"') === -1, 'does not render duplicate Open Map button');
    t.assert(mjsSrc.indexOf('id="dash-map-change-btn"') === -1, 'does not render duplicate edit button');
    t.assert(mjsSrc.indexOf('dash-map-open-hint') === -1, 'does not render a redundant tap-to-open hint');
    t.assert(mjsSrc.indexOf('dash-map-wiki-link') === -1, 'does not render a redundant Learn more link');
    // User request: tapping the map widget opens the set-home / set-location
    // right panel — the same surface as the topbar location chip.
    t.assert(mjsSrc.indexOf('_openSetHome') !== -1
      && mjsSrc.indexOf("mountPanel('set-location')") !== -1,
      'populated widget opens the set-location panel via the right inspector');
    t.assert(mjsSrc.indexOf('dash-map-widget--clickable') !== -1
      && mjsSrc.indexOf("setAttribute('role', 'button')") !== -1,
      'widget root is marked clickable (cursor + focus ring)');
    t.assert(mjsSrc.indexOf('keydown') !== -1 && mjsSrc.indexOf("e.key === 'Enter'") !== -1,
      'tap affordance is keyboard-operable (Enter/Space)');
  });

  await tester.group('mount renders populated card with mini-map container', (t) => {
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'renders map widget card');
    t.assert(slot._innerHTML.indexOf('dash-map-preview') !== -1, 'renders mini-map container');
    // Collapse contract: populated mini preview is a direct child of .widget.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="dash-map-root"'),
      'populated state keeps the collapsed preview as a direct child of .widget (blank-mini regression)');
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'Madrid', 'renders location name via data-bind');
    t.assert(slot._innerHTML.indexOf('dash-map-explore-btn') === -1, 'does not render explore button');
    t.assert(slot._innerHTML.indexOf('dash-map-change-btn') === -1, 'does not render change button');
    t.assert(slot._innerHTML.indexOf('dash-map-wiki-link') === -1, 'does not render Learn more link');
    t.assert(slot._innerHTML.indexOf('role="img"') !== -1, 'preview is presented as a non-interactive image');
  });

  await tester.group('mount populates data-bind hooks from cache', (t) => {
    const sb = buildSandbox({
      home: { lat: 51.5, lon: -0.12, name: 'London' },
      storage: {
        user_location_info_cache: JSON.stringify({
          locationName: 'London',
          wikiSummary: 'London is the capital of England.',
          wikiThumbnail: '',
          wikiUrl: 'https://en.wikipedia.org/wiki/London',
          unsplashImage: '',
          fetchedAt: Date.now()
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'London', 'name shows London');
    t.assert(slot._textByFingerprint['data-bind="map-coords"'] !== '--', 'coords shows formatted');
    t.assert(slot._textByFingerprint['data-bind="map-summary"'] === 'London is the capital of England.', 'summary from cache');
  });

  await tester.group('unmount clears slot and destroys map', (t) => {
    const sb = buildSandbox({
      home: { lat: 48.85, lon: 2.35, name: 'Paris' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._innerHTML.length > 0, 'precondition: mounted');
    sb.sandbox.window.unmountMapWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared after unmount');
  });

  await tester.group('handles empty draft / missing data gracefully', (t) => {
    const sb = buildSandbox({
      home: { lat: 0, lon: 0, name: '' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, { draft: {} });
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'card still renders');
    t.assert(slot._innerHTML.indexOf('No location set') !== -1 || slot._innerHTML.indexOf('My Location') !== -1, 'shows fallback');
  });

  // F15 — a re-mount into the EMPTY state must drop the populated branch's
  // button affordances, or the widget keeps announcing as a button.
  await tester.group('F15: empty re-mount clears the populated a11y affordances', (t) => {
    const sb = buildSandbox({ home: { lat: 40, lon: -3, name: 'Base Camp' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot.getAttribute('role') === 'button' && slot.getAttribute('tabindex') === '0'
      && slot.classList.contains('dash-map-widget--clickable'),
      'populated mount marks the slot as an interactive button');
    // No home base now → same slot re-mounts into the empty state.
    sb.sandbox.window.globalLocationStore.getHomeLocationFlat = function () { return null; };
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot.getAttribute('role') === null && slot.getAttribute('tabindex') === null
      && !slot.classList.contains('dash-map-widget--clickable'),
      'empty re-mount clears role/tabindex/clickable (no stale button announcement)');
  });

  // F13 — dynamic widget status text goes through the i18n dict.
  await tester.group('F13: dynamic location status is localized', (t) => {
    t.assert(/_wtext\('widget\.map\.loadingLocation'/.test(mjsSrc),
      'loading status resolves widget.map.loadingLocation');
    t.assert(/_wtext\('widget\.map\.locationError'/.test(mjsSrc),
      'error status resolves widget.map.locationError');
  });

  // ── Active Trip: the card follows the TRIP, not the home base ──────────
  // Regression: the AT mount rendered the saved home base, so a live trip
  // showed "where I live" on a card titled My Location. The canonical pointer
  // is window.atCurrentLocation() — the SAME first-unchecked-waypoint the AT
  // hero band and the Waypoint Check-In widget name.
  const AT_POINTER = {
    waypoints: [
      { name: 'Whitney Portal', lat: 36.59, lon: -118.24 },
      { name: 'Summit', lat: 36.57, lon: -118.29 }
    ],
    current: { index: 0, id: 'wp-0', name: 'Whitney Portal', lat: 36.59, lon: -118.24, nextIndex: 1, total: 2 },
    complete: false,
    total: 2
  };

  await tester.group("Active Trip mount shows the trip's current location", (t) => {
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () { return AT_POINTER; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, { activeTripSummary: true });
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'Whitney Portal',
      'AT card names the current waypoint, not the home base (got '
        + slot._textByFingerprint['data-bind="map-name"'] + ')');
    t.assert(slot._innerHTML.indexOf('Madrid') === -1, 'the home base is nowhere on the AT card');
    t.assert(slot._textByFingerprint['data-bind="map-coords"'] === '36.5900°, -118.2400°',
      'AT card shows the waypoint coordinates (got '
        + slot._textByFingerprint['data-bind="map-coords"'] + ')');
  });

  // ── The title has to match what the card shows ───────────────────────────
  // User report: the Active Trip card kept the headline "My Location" while
  // it was naming the TRIP's current location. The header title is now built
  // per mount from the same isActive flag the value uses.
  await tester.group('card title matches what it shows (Current Location on a live trip)', (t) => {
    // Dashboard mount → the saved home base → "My Location".
    const dash = buildSandbox({ home: { lat: 40.41, lon: -3.70, name: 'Madrid' } });
    vm.runInContext(stripEsm(mjsSrc), dash.sandbox);
    const dashSlot = buildMockSlot();
    dash.sandbox.window.mountMapWidget(dashSlot);
    t.assert(/<span class="w-title" id="dash-map-title">My Location<\/span>/.test(dashSlot._innerHTML),
      'dashboard mount titles the card "My Location"');

    // Active Trip mount → the trip's current location → "Current Location".
    const at = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () { return AT_POINTER; }
    });
    vm.runInContext(stripEsm(mjsSrc), at.sandbox);
    const atSlot = buildMockSlot();
    at.sandbox.window.mountMapWidget(atSlot, { activeTripSummary: true });
    t.assert(/<span class="w-title" id="dash-map-title">Current Location<\/span>/.test(atSlot._innerHTML),
      'AT mount titles the card "Current Location"');
    t.assert(atSlot._innerHTML.indexOf('>My Location<') === -1,
      'the AT card no longer claims to be the home card');
    t.assert(/aria-labelledby="dash-map-title"/.test(atSlot._innerHTML),
      'the container still points at the title id (a11y name unchanged)');

    // The AT fallback (no route geometry) shows the home base again, so it
    // must go back to the home card's title.
    const fallback = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () { return null; }
    });
    vm.runInContext(stripEsm(mjsSrc), fallback.sandbox);
    const fallbackSlot = buildMockSlot();
    fallback.sandbox.window.mountMapWidget(fallbackSlot, { activeTripSummary: true });
    t.assert(/<span class="w-title" id="dash-map-title">My Location<\/span>/.test(fallbackSlot._innerHTML),
      'a trip with no route geometry falls back to the home base AND its title');

    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert((dict.match(/'widget\.title\.currentLocation'/g) || []).length === 2,
      'widget.title.currentLocation is translated in both locales');
  });

  await tester.group('Active Trip card never writes the home location cache', (t) => {
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () {
        return {
          waypoints: [{ name: 'Camp', lat: 36.5, lon: -118.2 }],
          current: { name: 'Camp', lat: 36.5, lon: -118.2 },
          complete: false,
          total: 1
        };
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.mountMapWidget(buildMockSlot(), { activeTripSummary: true });
    t.assert(sb.writes['user_location_info_cache'] === undefined,
      'the single-entry home cache is left untouched by an AT mount (no eviction ping-pong)');
  });

  await tester.group('Active Trip falls back to the home base without route geometry', (t) => {
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () { return null; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, { activeTripSummary: true });
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'Madrid',
      'a trip with no waypoints keeps the home base (nothing honest to point at)');
  });

  await tester.group('map preview aria-label carries the live place and coordinates', (t) => {
    const sb = buildSandbox({ home: { lat: 40.41, lon: -3.70, name: 'Madrid' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    const label = slot._nodeAttrs['#dash-map-preview|aria-label'] || '';
    t.assert(/^Map preview of your saved location: Madrid — 40\.4100°, -3\.7000°$/.test(label),
      'default mount describes the saved place with live values (got ' + JSON.stringify(label) + ')');
    t.assert(/role="img" id="dash-map-preview"|id="dash-map-preview" role="img"/.test(mjsSrc)
      && !/aria-label="Map preview of your saved location"/.test(mjsSrc),
      'the static English aria-label is gone from the template (set at render time instead)');

    const sb2 = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      atCurrentLocation: function () {
        return { waypoints: [], current: { name: 'Camp', lat: 36.5, lon: -118.2 }, complete: false, total: 1 };
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountMapWidget(slot2, { activeTripSummary: true });
    t.assert(/^Map preview of the current trip location: Camp/.test(slot2._nodeAttrs['#dash-map-preview|aria-label'] || ''),
      'AT mount uses the trip-location wording (got '
        + JSON.stringify(slot2._nodeAttrs['#dash-map-preview|aria-label']) + ')');
  });

  // ── Click routing: a live trip opens the place, the dashboard the editor ──
  await tester.group('tapping the card opens the panel that matches what it shows', (t) => {
    function mountWith(props, atInfo, calls) {
      const sb = buildSandbox({
        home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
        atCurrentLocation: atInfo ? function () { return atInfo; } : null,
        rightInspector: { mountPanel: function (id, p, o) { calls.push({ id: id, props: p, opts: o }); } }
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountMapWidget(slot, props);
      return slot;
    }

    const dashCalls = [];
    const dashSlot = mountWith({}, null, dashCalls);
    dashSlot._handlers.click({ target: null });
    t.assert(dashCalls.length === 1 && dashCalls[0].id === 'set-location',
      'dashboard mount still opens the home-base editor (got '
        + (dashCalls[0] && dashCalls[0].id) + ')');

    const atCalls = [];
    const atSlot = mountWith({ activeTripSummary: true }, {
      waypoints: [{ name: 'Whitney Portal', lat: 36.59, lon: -118.24 }],
      current: { name: 'Whitney Portal', lat: 36.59, lon: -118.24 },
      complete: false,
      total: 1
    }, atCalls);
    atSlot._handlers.click({ target: null });
    t.assert(atCalls.length === 1 && atCalls[0].id === 'place-details',
      'Active Trip mount opens the read-only place panel, never the home editor (got '
        + (atCalls[0] && atCalls[0].id) + ')');
    t.assert(atCalls[0].props && atCalls[0].props.name === 'Whitney Portal'
      && atCalls[0].props.lat === 36.59 && atCalls[0].props.lon === -118.24,
      'the panel receives the place the card already resolved (no re-derivation)');
    t.assert(atSlot.getAttribute('aria-label') === 'Open details for the current trip location',
      'the card announces what it opens (got ' + atSlot.getAttribute('aria-label') + ')');

    // Keyboard parity — Enter must route the same way as a tap.
    const keyCalls = [];
    const keySlot = mountWith({ activeTripSummary: true }, {
      waypoints: [{ name: 'Camp', lat: 36.5, lon: -118.2 }],
      current: { name: 'Camp', lat: 36.5, lon: -118.2 },
      complete: false,
      total: 1
    }, keyCalls);
    keySlot._handlers.keydown({ key: 'Enter', preventDefault() {} });
    t.assert(keyCalls.length === 1 && keyCalls[0].id === 'place-details',
      'Enter activates the same destination as a click');
  });

  await tester.group('populated card shows the location name exactly once', (t) => {
    t.assert((mjsSrc.match(/data-bind="map-name">--<\/div>/g) || []).length === 2,
      'map-name renders twice total: the collapse preview + the expanded body line');
    t.assert(mjsSrc.indexOf('dash-map-preview-chip') === -1,
      'the map-overlay name chip is gone (it duplicated the name line under the map)');
    t.assert(mjsSrc.indexOf('dash-map-chip-dot') === -1,
      'the chip dot rule is gone with it');
    t.assert(mjsSrc.indexOf('dash-map-veil') === -1,
      'the chip-legibility veil is gone with the chip');
  });

  // User report: the dashboard pin showed "3". The home name was a
  // coordinate-fallback label ("38.9838, -3.9305", what the server stores when
  // reverse-geocoding fails), so the pin painted its own first CHARACTER — a
  // digit that reads as a waypoint/count badge on a card that only shows the
  // user's location. Only a real place name may contribute an initial.
  await tester.group('the pin shows a place initial only for a real place name', async (t) => {
    async function mountWith(home) {
      const leaf = fakeLeaflet();
      const sb = buildSandbox({
        home,
        leaflet: leaf.L,
        // A matching cache entry keeps the card from entering its loading
        // branch, which is what boots the pin synchronously.
        storage: {
          user_location_info_cache: JSON.stringify({
            locationName: home.name, wikiSummary: '', wikiThumbnail: '',
            wikiUrl: '', unsplashImage: '', fetchedAt: Date.now()
          })
        }
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountMapWidget(slot, {});
      await new Promise((r) => setTimeout(r, 0));
      const glyph = leaf.calls.divIcons.length
        ? /<div class="dash-map-pin"[^>]*>([^<]*)</.exec(leaf.calls.divIcons[0].html)
        : null;
      return { slot, leaf, glyph: glyph ? glyph[1] : null };
    }

    const coordLike = await mountWith({ lat: 38.9838, lon: -3.9305, name: '38.9838, -3.9305' });
    t.assert(coordLike.leaf.calls.markers.length === 1, 'precondition: the pin marker was created');
    t.assert(coordLike.glyph === '📍',
      'a coordinate-fallback name paints the location glyph, never a digit (got ' + JSON.stringify(coordLike.glyph) + ')');

    const marked = await mountWith({ lat: 40.41, lon: -3.70, name: '(no-server-geocoder) 40.4100, -3.7000' });
    t.assert(marked.glyph === '📍', 'the marker-prefixed fallback is recognised too (not its "(")');

    const named = await mountWith({ lat: 40.41, lon: -3.70, name: 'Madrid' });
    t.assert(named.glyph === 'M', 'a real place name still contributes its initial');
  });

  // The card shows the user's LOCATION, so its marker has to read as a location
  // pin and not as one of the map's route markers (a numbered / point-type
  // waypoint chip, the orange destination dot, the route-start emoji). The tail
  // does that — and the anchor must be its TIP, or the pin floats half its
  // height off the coordinate (user request).
  await tester.group('the dashboard pin reads as a location pin, not a route marker', async (t) => {
    const leaf = fakeLeaflet();
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      leaflet: leaf.L,
      storage: {
        user_location_info_cache: JSON.stringify({
          locationName: 'Madrid', wikiSummary: '', wikiThumbnail: '',
          wikiUrl: '', unsplashImage: '', fetchedAt: Date.now()
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    await new Promise((r) => setTimeout(r, 0));

    t.assert(/\.dash-map-pin::after\{[^}]*border-top:9px solid/.test(mjsSrc),
      'the pin paints its tail as a CSS triangle (no extra markup to keep in sync)');
    const icon = leaf.calls.divIcons[0];
    t.assert(!!icon && Array.isArray(icon.iconSize) && Array.isArray(icon.iconAnchor),
      'precondition: the pin divIcon was created with a size + anchor');
    t.assert(icon.iconAnchor[0] === icon.iconSize[0] / 2
      && icon.iconAnchor[1] === icon.iconSize[1] - 1,
      'the pin anchors its TAIL TIP on the coordinate (got ' + JSON.stringify(icon.iconAnchor) + ')');
    t.assert(icon.iconSize[1] > icon.iconSize[0],
      'the icon box is taller than it is wide, leaving room for the tail');
    t.assert(/class="dash-map-pin"/.test(icon.html)
      && !/mp-wp-map-marker|mapview-dest-marker|mapview-multi-pin|td-leaflet-start-icon/.test(icon.html),
      'the pin uses its own class — never one of the route marker classes');
  });

  // The geocoder-fallback marker is internal plumbing — it must never be
  // rendered as the card's location name.
  await tester.group('the internal geocoder marker never reaches the card', async (t) => {
    const leaf = fakeLeaflet();
    const raw = '(no-server-geocoder) 40.4100, -3.7000';
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: raw },
      leaflet: leaf.L,
      storage: {
        user_location_info_cache: JSON.stringify({
          locationName: raw, wikiSummary: '', wikiThumbnail: '',
          wikiUrl: '', unsplashImage: '', fetchedAt: Date.now()
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    await new Promise((r) => setTimeout(r, 0));

    const shown = slot._textByFingerprint['data-bind="map-name"'];
    t.assert(shown === '40.4100, -3.7000',
      'the name line shows the coordinate pair without the internal marker (got ' + JSON.stringify(shown) + ')');
    t.assert(slot._innerHTML.indexOf('no-server-geocoder') === -1,
      'the marker token appears nowhere in the rendered card');
    const aria = slot._nodeAttrs['#dash-map-preview|aria-label'];
    t.assert(aria && aria.indexOf('no-server-geocoder') === -1,
      'the preview aria-label never announces the internal marker');
    t.assert(aria && (aria.match(/40\.4100/g) || []).length === 1,
      'a coordinate-fallback name is not announced twice (name + coords echo)');
  });

  // F11 — the mini-map must honour the user's basemap and stay inside the
  // shared SW tile whitelist instead of a hardcoded CartoDB layer.
  await tester.group('mini-map uses the shared basemap', (t) => {
    t.assert(/window\.mapLeaflet\.createBaseLayer\(L, window\.mapLeaflet\.activeTileId\(\)\)/.test(mjsSrc),
      'the mini-map layer comes from the shared tile config (honours the user choice)');
    t.assert(!/basemaps\.cartocdn/.test(mjsSrc),
      'no hardcoded CartoDB layer remains (SW tile whitelist)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
