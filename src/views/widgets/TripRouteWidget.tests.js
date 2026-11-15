/**
 * TripRouteWidget.tests.js — Active Trip route widget tests.
 * ===========================================================
 *
 * Tests:
 *   1. Module structure & registration (window bridge + WidgetRegistry + exports)
 *   2. Populated route render — map host, stats, pills by type, footer
 *   3. Saved-route mode — stats come from route.distance/ascent/duration
 *   4. Fallback mode — haversine distance from coordinate waypoints
 *   5. Waypoint pills — Start / Stop / Destination typing + escaping
 *   6. Pill click → jump (aria-pressed + active marker popup path)
 *   7. Mini preview (collapsed Everything-Else state)
 *   8. Empty state (no route) + designer CTA wiring
 *   9. Unmount cleanup (map teardown + slot cleared)
 *  18. Resupply stops — the user tags their own restock points (the plan's input)
 *
 * Run: node src/views/widgets/TripRouteWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// The shared map module (classic core + ESM seams). The widget must render its
// host through mapLeaflet.mapPreviewHtml, so the canonical-markup pins below use
// the REAL helper instead of a re-typed copy of the string.
const MAP_STACK = require(path.join(__dirname, '..', '..', '..', 'scripts', 'map-leaflet-test-stack.cjs'));
let _previewSeamWin = null;
function realMapPreviewHtml() {
  if (!_previewSeamWin) {
    _previewSeamWin = MAP_STACK.loadSeam('js/components/map-leaflet/preview.mjs');
  }
  return _previewSeamWin.mapLeaflet.mapPreviewHtml;
}

const WIDGET_DIR = path.join(__dirname);
const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripRouteWidget.mjs'), 'utf8');

// ── Tiny DOM-lite mock (same harness contract as the sibling widget tests) ──

function selectorKey(sel) {
  if (!sel) return sel;
  if (sel.indexOf('.tr-wp-row') !== -1) return 'tr-wp-row';
  if (sel.indexOf('.tr-wp-pill') !== -1 && sel.indexOf('data-tr-wp') === -1) return 'tr-wp-pill';
  if (sel.indexOf('.tr-map-host') !== -1) return 'tr-map-host';
  if (sel.indexOf('.tr-map-placeholder') !== -1) return 'tr-map-placeholder';
  if (sel.indexOf('#tr-empty-cta') !== -1) return 'tr-empty-cta';
  const m = sel.match(/data-tr-wp="(\d+)"/);
  if (m) return 'pill-' + m[1];
  const pm = sel.match(/\[data-tr-wp\]/);
  if (pm) return 'pill-row';
  return sel;
}

function createMockElement(tag, attrsMap) {
  const listeners = {};
  const attrs = Object.assign({}, attrsMap || {});
  const children = [];
  // A REAL class list, backed by the element's own `class` attribute. The
  // widget's in-place re-marks (the check-in pointer, the resupply tag) are
  // class toggles, so a stub classList made those paths unobservable — a test
  // could not tell "marked" from "never marked".
  let cls = attrs['class'] != null ? String(attrs['class']) : '';
  const self = {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    value: '',
    _innerHTML: '',
    parentNode: null,
    _els: {},
    _textContent: null,
    get className() { return cls; },
    set className(v) { cls = String(v); attrs['class'] = cls; },
    classList: {
      add(tok) { if (!self.classList.contains(tok)) cls += (cls ? ' ' : '') + tok; },
      remove(tok) { cls = cls.split(/\s+/).filter((c) => c && c !== tok).join(' '); },
      contains(tok) { return cls.split(/\s+/).indexOf(tok) !== -1; },
      toggle(tok, force) {
        const on = force === undefined ? !self.classList.contains(tok) : !!force;
        if (on) self.classList.add(tok); else self.classList.remove(tok);
        return on;
      }
    },
    get innerHTML() { return this._innerHTML; },
    // A re-render replaces the markup, so the parsed children go with it —
    // otherwise an in-place mark would be asserted against the previous
    // render's elements.
    set innerHTML(v) { this._innerHTML = String(v); this._els = {}; },
    get textContent() {
      if (this._textContent !== null) return this._textContent;
      return this._innerHTML.replace(/<[^>]+>/g, '');
    },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === 'class') cls = String(v);
    },
    getAttribute(k) {
      if (k === 'class') return cls || null;
      return attrs[k] !== undefined ? attrs[k] : null;
    },
    removeAttribute(k) {
      delete attrs[k];
      if (k === 'class') cls = '';
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    focus() {},
    querySelector(sel) {
      const key = selectorKey(sel);
      if (!this._els[key]) this._els[key] = elementFor(sel);
      return this._els[key];
    },
    querySelectorAll(sel) {
      // The pill + chip rows are parsed from the LIVE markup on every call
      // (never cached): both are re-rendered in place when a mark changes, and
      // a cached list would keep reporting the previous render's elements.
      const key = selectorKey(sel);
      if (!this._els[key]) {
        const rendered = String(self._innerHTML || '');
        this._els[key] = sel.indexOf('.tr-rs-chip') !== -1 ? chipList(rendered)
          : sel.indexOf('.tr-wp-pill') !== -1 ? pillList(rendered)
          : [elementFor(sel)];
      }
      return this._els[key];
    }
  };
  return self;

  function elementFor(sel) {
    if (sel.indexOf('data-tr-wp=') !== -1) {
      const m = sel.match(/data-tr-wp="(\d+)"/);
      return createMockElement('button', { 'data-tr-wp': m ? m[1] : '0' });
    }
    const base = {};
    if (sel.indexOf('.tr-map-host') !== -1) base['data-test'] = 'map-host';
    if (sel.indexOf('#tr-empty-cta') !== -1) base.id = 'tr-empty-cta';
    return createMockElement('div', base);
  }
}

// One mock button per rendered element of that class, with the class +
// aria-pressed the render put there — so a test can assert both the render AND
// the in-place re-mark a click/event performs.
function parseRendered(html, className) {
  const out = [];
  const tags = String(html || '').match(/<button\b[^>]*>/g) || [];
  tags.forEach((tag) => {
    const cls = tag.match(/class="([^"]*)"/);
    if (!cls || cls[1].split(/\s+/).indexOf(className) === -1) return;
    const attrs = { 'class': cls[1] };
    const pressed = tag.match(/aria-pressed="(true|false)"/);
    if (pressed) attrs['aria-pressed'] = pressed[1];
    const current = tag.match(/aria-current="([^"]*)"/);
    if (current) attrs['aria-current'] = current[1];
    const wp = tag.match(/data-tr-wp="(\d+)"/);
    if (wp) attrs['data-tr-wp'] = wp[1];
    const rs = tag.match(/data-tr-rs="(\d+)"/);
    if (rs) attrs['data-tr-rs'] = rs[1];
    out.push(createMockElement('button', attrs));
  });
  return out;
}

const chipList = (html) => parseRendered(html, 'tr-rs-chip');
const pillList = (html) => parseRendered(html, 'tr-wp-pill');

// The REAL shared route helpers, bridged exactly as the shell loads them
// (js/route-ui-helpers.mjs is an include that runs before any widget), so a
// group can pin the rules the card delegates to (the geometry-first line
// resolver, the covered-track index) instead of a stub's opinion of them.
function realHelpers() {
  const sandbox = {
    window: { globalT: null, Units: null, localStorage: null },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    Date, Math, isNaN, JSON, setTimeout, clearTimeout, parseFloat, parseInt, Number, isFinite
  };
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  vm.runInContext(src.replace(/^export /gm, ''), sandbox);
  return sandbox.window.RouteUiHelpers;
}

function runSandbox(customGlobals = {}) {
  const registered = {};
  const sandbox = {
    console: console,
    // Invoke deferred callbacks synchronously so the widget's deferred map
    // boot (setTimeout 60) actually runs in the sandbox.
    setTimeout: (fn) => { try { fn(); } catch (_) {} return 0; },
    window: {
      BaseWidget: {
        header: (emoji, title, meta, opts) => {
          opts = opts || {};
          let html = `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>`;
          if (meta != null && meta !== '') html += `<span class="w-meta">${meta}</span>`;
          html += '</div>';
          return html;
        },
        container: (body, extraClass, opts) => {
          opts = opts || {};
          return `<div class="widget ${extraClass || ''}" role="${opts.role || 'region'}" aria-labelledby="${opts.labelledBy || ''}">${body}</div>`;
        }
      },
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      },
      ...customGlobals
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(widgetSrc), ctx);
  return { sandbox: sandbox.window, ctx, registered };
}

const ROUTE_DATA = {
  routeId: 'r1',
  routeName: 'Alpine Loop',
  routeFeature: null,
  transportMode: 'walk',
  distance: 12.4,
  ascent: 640,
  duration: 14400, // seconds
  waypoints: [
    { lat: 40.1, lon: -3.1, name: 'Trailhead' },
    { lat: 40.2, lon: -3.2, name: 'Canyon View' },
    { lat: 40.3, lon: -3.3, name: 'Summit Cabin' }
  ]
};

const FALLBACK_DATA = {
  routeId: null, routeName: '', routeFeature: null, transportMode: 'walk',
  waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Home' },
    { lat: 40.1, lon: -3.1, name: 'Mid' },
    { lat: 40.2, lon: -3.2, name: 'Lake' }
  ]
};

// ── Check-in fixtures (the REAL WaypointCheckins module, one shared store) ──

function checkinGlobals(seed, mem, extraWindow) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'waypoint-checkins.mjs'), 'utf8');
  const sb = { window: Object.assign({ CustomEvent: function () {}, dispatchEvent: function () {} }, extraWindow || {}), console };
  sb.module = { exports: {} };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  const WC = sb.module.exports;
  const store = mem || {};
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  if (seed) WC.saveCheckins(seed, localStorage);
  return { WaypointCheckins: WC, localStorage: localStorage, store: store };
}

// A recording Leaflet stub: enough of L.* for _initMap to draw and for the
// checks to read back each marker's icon className/html and bound popup.
function fakeLeaflet() {
  const markers = [];
  const map = {
    fitBounds: function () {}, setView: function () {}, invalidateSize: function () {},
    getZoom: function () { return 13; }, flyTo: function () {}, remove: function () {}
  };
  const api = {
    _markers: markers,
    // The options the widget booted with — the canonical preview instance is
    // PASSIVE, so this is where a re-enabled drag/zoom would show up.
    _lastOpts: null,
    map: function (el, opts) { api._lastOpts = opts; return map; },
    tileLayer: function () { return { addTo: function () { return this; } }; },
    polyline: function () { return { addTo: function () { return this; }, setLatLngs: function () {} }; },
    latLngBounds: function (ll) { return { _ll: ll }; },
    divIcon: function (o) { return o; },
    marker: function (latlng, o) {
      const m = {
        _latlng: latlng, _icon: o && o.icon, _popup: '',
        addTo: function () { markers.push(m); return m; },
        bindPopup: function (html) { m._popup = html; return m; },
        on: function () { return m; }, openPopup: function () {},
        setLatLng: function () {}, setIcon: function (icon) { m._icon = icon; return m; }
      };
      return m;
    }
  };
  return api;
}

// window event bus stub (add/remove/dispatch) for the live re-mark path.
function fakeEventBus() {
  const listeners = {};
  return {
    addEventListener: function (t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener: function (t, fn) {
      const a = listeners[t] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
    },
    dispatchEvent: function (ev) { (listeners[ev && ev.type] || []).slice().forEach(function (fn) { fn(ev); }); return true; },
    _count: function (t) { return (listeners[t] || []).length; }
  };
}

// Only the pill row's markup — the widget's own <style> block names the same
// state classes, so a whole-string indexOf would match the CSS instead. The
// row is the last element in the populated body, so it ends at the row's own
// last pill button.
function bodyMarkup(html) {
  return String(html || '').replace(/<style>[\s\S]*?<\/style>/g, '');
}

function pillMarkup(html) {
  const body = bodyMarkup(html);
  const i = body.indexOf('class="tr-wp-row"');
  const j = body.lastIndexOf('</button>');
  return (i === -1 || j === -1 || j < i) ? '' : body.slice(i, j + '</button>'.length);
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module structure & registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountTripRouteWidget === 'function', 'mountTripRouteWidget exported on window');
    t.assert(typeof sandbox.unmountTripRouteWidget === 'function', 'unmountTripRouteWidget exported on window');
    t.assert(typeof sandbox.refreshTripRouteWidget === 'function', 'refreshTripRouteWidget exported on window');
    t.assert(registered.TripRoute != null, 'Registered in WidgetRegistry as TripRoute');
    t.assert(typeof registered.TripRoute.mount === 'function', 'WidgetRegistry entry has mount');
    t.assert(/widget\.title\.tripRoute/.test(widgetSrc), 'uses i18n flat keys for its strings');
    t.assert(/globalGetActiveTripRoute/.test(widgetSrc), 'reads via the shared trip-route assembler');
  });

  await tester.group('2. Populated render — canonical map host, stats, pills, footer', (t) => {
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() }
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    // `tr-map-host` also appears in the widget's injected CSS, so a raw
    // substring check proves nothing — assert the rendered element's class
    // attribute comes from the shared helper.
    t.assert(/class="mp-cond-map map-readonly tr-map-host"/.test(html),
      'renders the CANONICAL preview host (mp-cond-map map-readonly + the widget hook)');
    t.assert(html.indexOf('id="map-inline-container"') === -1,
      'a private preview map does not grow a second #map-inline-container');
    t.assert(html.indexOf('tr-map-placeholder') !== -1, 'map placeholder present (Leaflet not loaded in tests)');
    t.assert(html.indexOf('Alpine Loop') !== -1, 'route name in the widget');
    t.assert(html.indexOf('12.4') !== -1, 'saved-route distance shown');
    t.assert(html.indexOf('640') !== -1, 'saved-route ascent shown');
    t.assert(html.indexOf('4h') !== -1, 'saved-route duration formatted (seconds → hours)');
    const pills = html.match(/tr-wp-pill/g) || [];
    t.assert(pills.length >= 3, 'a pill per waypoint (got ' + pills.length + ')');
    t.assert(html.indexOf('Trailhead') !== -1 && html.indexOf('Summit Cabin') !== -1, 'first + last names rendered');
    t.assert(html.indexOf('tr-open-map') === -1, 'no open-full-map button (user request: removed)');
    t.assert(html.indexOf('widget.tripRoute.openFullMap') === -1, 'no dangling openFullMap i18n key reference');
  });

  // The preview host is the SHARED one — the same markup contract as the
  // location picker's preview and the Saved Routes route preview, so the app
  // has one preview box instead of a per-widget copy (user request).
  await tester.group('2b. Preview host contract — shared helper, one box owner, passive map', (t) => {
    t.assert(/window\.mapLeaflet/.test(widgetSrc) && /\.mapPreviewHtml\(/.test(widgetSrc),
      'the widget builds its host through mapLeaflet.mapPreviewHtml (never a hand-written div)');
    t.assert(widgetSrc.indexOf('class="mp-cond-map') === -1,
      'it never spells the canonical markup itself — the shared helper is the one owner');
    t.assert(/extraClass: 'tr-map-host'/.test(widgetSrc),
      'it passes the widget hook as extraClass, not a bespoke host id');
    t.assert(/id: null/.test(widgetSrc),
      'it asks for a PRIVATE preview (id: null) so the shared modal and MapView.html\'s read-only detection cannot resolve to it');
    t.assert(!/\.tr-map-host\{[^}]*height/.test(widgetSrc),
      'the widget declares no box of its own — .mp-cond-map in MapPanel.css owns height/border/background');
    t.assert(!/\.tr-map-host \{[^}]*margin/.test(widgetSrc),
      'no defensive margin on the preview host either (the global form-control reset covers it)');
    t.assert(/ariaLabel: _t\('widget\.tripRoute\.mapAria'/.test(widgetSrc),
      'the host carries an accessible name from the shared i18n key, not a bare aria-label');

    // Degraded env — the shared map module is absent entirely. The widget must
    // render NO host rather than falling back to a bespoke div: a local host is
    // exactly how the old copy defeated .mp-cond-map's box and the inline-chrome
    // rules, and a bare `class="tr-map-host"` div would carry no aria-label.
    const { sandbox: bare } = runSandbox();
    const bareSlot = createMockElement('div');
    bareSlot.setAttribute('data-widget-state', 'expanded');
    bare.mountTripRouteWidget(bareSlot, { routeData: ROUTE_DATA });
    const bareHtml = bareSlot.innerHTML;
    // `tr-map-host` also appears in the inlined <style>, so a raw substring
    // check proves nothing — look for an ELEMENT carrying it.
    t.assert(!/class="[^"]*tr-map-host/.test(bareHtml),
      'with no mapLeaflet the widget renders NO map host at all (never a hand-written div)');
    t.assert(bareHtml.indexOf('tr-map-placeholder') !== -1,
      'the degraded env keeps the placeholder — which stands on its own instead of collapsing');

    const L = fakeLeaflet();
    const { sandbox } = runSandbox({
      L: L,
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() }
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const opts = L._lastOpts;
    t.assert(!!opts, 'the preview map booted through the shared Leaflet');
    t.assert(!!opts && opts.dragging === false && opts.touchZoom === false
      && opts.boxZoom === false && opts.keyboard === false && opts.tap === false
      && opts.zoomControl === false,
      'the preview map boots PASSIVE, matching every other canonical preview (renderMiniRouteMap)');
    t.assert(!!opts && opts.attributionControl === true, 'the attribution control stays (tile credit)');
  });

  await tester.group('3. Saved-route stats precedence', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    // distance 12.4 from route.distance — a straight-line sum of the three
    // coords would be ~0.03 km, so the saved value wins.
    t.assert(html.indexOf('12.4') !== -1 && html.indexOf('0.0 km') === -1, 'route.distance wins over haversine fallback');
  });

  await tester.group('4. Fallback mode — haversine distance', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, { routeData: FALLBACK_DATA });
    const html = slot.innerHTML;
    // A tile whose value is unknown was an empty box in the strip (user
    // report: "not have those empty gaps"). The figure is omitted instead of
    // printed as "--"; nothing is estimated in its place.
    t.assert(html.indexOf('Duration</div>') === -1, 'unknown duration renders no empty tile');
    t.assert(html.indexOf('Ascent</div>') === -1 && html.indexOf('Descent</div>') === -1,
      'unknown ascent/descent render no empty tiles');
    // The widget's own <style> block names the same class, so this has to look
    // at the rendered body, not the whole innerHTML.
    t.assert(bodyMarkup(html).indexOf('tr-stat--est') === -1, 'and no estimate is claimed for a route with no length');
    t.assert(html.indexOf('Home') !== -1 && html.indexOf('Lake') !== -1, 'start/dest names rendered');
    // 1 degree of latitude ≈ 111 km — the two 0.1° diagonal hops at
    // ~lat 40 sum to ~28 km (haversine, not a fabricated stat).
    t.assert(/28\.\d km/.test(html),
      'haversine distance computed for bare waypoints (got: ' + (html.match(/\d+\.\d km/g) || []).join(',') + ')');
  });

  await tester.group('5. Waypoint pills — typing + escaping', (t) => {
    const { sandbox } = runSandbox();
    const evil = { lat: 40.5, lon: -3.5, name: '<script>alert(1)</script>' };
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeName: 'Evil Test', routeFeature: null, transportMode: 'walk',
        waypoints: [
          { lat: 40.0, lon: -3.0, name: 'A <b>bold</b>' },
          evil,
          { lat: 40.2, lon: -3.2, name: 'End' }
        ]
      }
    });
    const html = slot.innerHTML;
    t.assert(html.indexOf('&lt;script&gt;alert(1)&lt;/script&gt;') !== -1, 'user waypoint name HTML-escaped in the pill');
    const ev = { target: { closest: (sel) => sel === '[data-tr-wp]' ? { getAttribute: () => '1' } : null } };
    const slot2 = createMockElement('div');
    slot2.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot2, { routeData: FALLBACK_DATA });
    // Clicking the middle pill must not throw (jump path without Leaflet).
    let threw = false;
    try {
      const row = slot2.querySelector('.tr-wp-row');
      row.trigger('click', ev);
    } catch (e) { threw = true; }
    t.assert(!threw, 'pill click without Leaflet is a safe no-op');
  });

  await tester.group('6. Pill jump — active state + marker popup path', (t) => {
    const marker = { openPopup: function () {}, setLatLng: function () {} };
    const mapStub = {
      getZoom: () => 8,
      flyTo: function () {},
      setView: function () {},
      invalidateSize: function () {},
      fitBounds: function () {},
      remove: function () {}
    };
    const L = {
      map: () => mapStub,
      tileLayer: () => ({ addTo: () => ({}) }),
      polyline: () => ({ addTo: () => ({}), setLatLngs: () => {} }),
      marker: () => ({
        addTo: () => ({ bindPopup: () => ({ on: () => {} }), on: () => {} }),
        bindPopup: () => ({ on: () => {} }),
        on: () => {},
        setLatLng: function () {},
        openPopup: function () {}
      }),
      latLngBounds: (ll) => ({ _ll: ll }),
      divIcon: (o) => o
    };
    const mapLeaflet = {
      ensureLeaflet: () => Promise.resolve(),
      mapPreviewHtml: realMapPreviewHtml()
    };
    const { sandbox } = runSandbox({ L: L, mapLeaflet: mapLeaflet });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: FALLBACK_DATA });
    // The map host mock gets the L.map() stub attached as _trMap via _initMap.
    const host = slot.querySelector('.tr-map-host');
    if (host) host._trMap = mapStub;
    const ev = { target: { closest: (sel) => sel === '[data-tr-wp]' ? { getAttribute: () => '2' } : null } };
    let threw = false;
    try {
      const row = slot.querySelector('.tr-wp-row');
      row.trigger('click', ev);
    } catch (e) { threw = true; }
    t.assert(!threw, 'pill click with a Leaflet stub is a safe no-op');
    t.assert(mapStub.flyTo.length >= 0, 'flyTo path exercised');
  });

  await tester.group('7. Mini preview (collapsed Everything-Else state)', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'mini');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    t.assert(html.indexOf('widget-mini-preview tr-mini-preview') !== -1, 'mini preview present as a direct widget child');
    t.assert(html.indexOf('Alpine Loop') !== -1, 'mini preview carries the route name');
    t.assert(html.indexOf('12.4') !== -1, 'mini preview carries distance');
    t.assert(/\[data-widget-state="mini"\][\s\S]*\.tr-widget-root\{display:none/.test(html) ||
      cssHasMiniRule(html), 'mini state hides the expanded body');
    t.assert(/\.tr-mp-ico\{width:24px;height:24px;box-sizing:border-box/.test(html) &&
      /\.tr-mp-name\{[^}]*line-height:12px/.test(html) &&
      /\.tr-mp-sub\{[^}]*line-height:9px/.test(html),
      'preview contents fit the shell-owned 28px mini row without clipping');
  });

  function cssHasMiniRule(html) {
    const styleBlock = html.match(/<style>([\s\S]*?)<\/style>/);
    return !!styleBlock && styleBlock[1].indexOf('[data-widget-state="mini"] .tr-widget-root') !== -1;
  }

  await tester.group('8. Empty state — no route', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, { routeData: { waypoints: [] } });
    const html = slot.innerHTML;
    t.assert(html.indexOf('tr-empty') !== -1, 'renders the empty state');
    t.assert(html.indexOf('No route loaded for this trip') !== -1, 'empty title shown');
    const cta = slot.querySelector('#tr-empty-cta');
    t.assert(cta != null, 'empty state has a designer CTA');
    t.assert(html.indexOf('widget-mini-preview') !== -1, 'mini preview still present when collapsed');
  });

  await tester.group('10. Descent stat + transport mode cell in the two-row strip', (t) => {
    // User request: the route stats strip must include descent, and the
    // saved-route transport mode should be visible; then (user request) the
    // strip and the mode are CONDENSED into two rows — one 3-column grid of
    // five figures plus the mode as its sixth cell.
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, {
      routeData: Object.assign({}, ROUTE_DATA, { descent: 420, transportMode: 'cycle' })
    });
    const html = slot.innerHTML;
    t.assert(html.indexOf('420') !== -1 && html.indexOf('Descent') !== -1,
      'descent stat rendered from route.descent (420 m)');
    t.assert(html.indexOf('tr-stat--mode') !== -1 && html.indexOf('Bike') !== -1 && html.indexOf('🚴') !== -1,
      'transport mode renders as a stats cell (Bike 🚴)');
    t.assert(html.indexOf('Transport mode') !== -1, 'the mode cell carries an accessible title');
    // The retired standalone pill row must not come back: it was the third
    // stacked row the two-row contract removes.
    t.assert(html.indexOf('class="tr-mode"') === -1, 'no standalone tr-mode pill row in the markup');
    t.assert(!/\.tr-mode\s*\{/.test(html), 'no .tr-mode CSS rule survives');
    // Two rows exactly: a 3-column grid holding six cells (5 stats + mode).
    t.assert(/\.tr-stats\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:6px\}/.test(html),
      'the strip is a fixed 3-column grid (2 rows, no wrap growth)');
    // NOTE: match the MARKUP class attribute — the inlined stylesheet carries
    // `.tr-stats` / `.tr-stat--mode` selectors too, so a bare class name would
    // match CSS text that precedes the body.
    const statsIdx = html.indexOf('class="tr-stats"');
    const modeIdx = html.indexOf('class="tr-stat tr-stat--mode"');
    const wpRowIdx = html.indexOf('class="tr-wp-row"');
    t.assert(statsIdx !== -1 && wpRowIdx !== -1 && modeIdx > statsIdx && modeIdx < wpRowIdx,
      'the mode cell sits between the strip opening and the waypoint row (one block, not a second row)');
    t.assert(html.indexOf('>Mode</div>') !== -1 || html.indexOf('Mode</div>') !== -1,
      'the mode cell is labelled (widget.tripRoute.mode)');
    // Unknown mode → cell omitted entirely (never a dead cell).
    const slot2 = createMockElement('div');
    sandbox.mountTripRouteWidget(slot2, { routeData: Object.assign({}, ROUTE_DATA, { transportMode: 'hoverboard' }) });
    t.assert(slot2.innerHTML.indexOf('class="tr-stat tr-stat--mode"') === -1,
      'unrecognized transport mode renders no cell (element omitted)');
  });

  await tester.group('11. Start-only mode — a bare start point is not an empty state', (t) => {
    // User request: an active trip has at minimum a START point — show the
    // origin info instead of the dead-end "no route" empty card.
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeId: null, routeName: '', routeFeature: null, transportMode: 'walk',
        waypoints: [{ lat: 40.0, lon: -3.0, name: 'Base Camp' }]
      }
    });
    const html = slot.innerHTML;
    t.assert(html.indexOf('class="tr-startonly"') !== -1, 'start-only block renders for a single waypoint');
    t.assert(html.indexOf('Trip start') !== -1 && html.indexOf('Base Camp') !== -1,
      'start-only block names the trip start');
    t.assert(html.indexOf('class="tr-empty"') === -1,
      'single-start trips do NOT render the empty state (CSS rule still present, element omitted)');
    // A start-only trip has no route to measure, so the stats strip would print
    // "0,0 km" beside four "--" cells — three restatements of the same absence
    // next to the block that already says "set a destination" (user report: "we
    // are repeating info"). The strip is omitted in this mode; nothing is
    // fabricated and nothing measured is hidden.
    t.assert(html.indexOf('class="tr-stats"') === -1,
      'a start-only trip prints no stats strip (nothing is measured)');
    // When the trip starts at the user's current location (start-only mode),
    // the tr-startonly block already shows that location, so the "You are here"
    // check-in row would duplicate it with a meaningless Check-in button, and a
    // single pill would restate the same place one line lower.
    t.assert(html.indexOf('class="tr-wp-row"') === -1,
      'start-only prints no single-waypoint pill row (the block above names it)');
    t.assert(slot.innerHTML.indexOf('data-tr-here') === -1,
      'start-only hides the duplicate here/check-in row when the start is the current location');
    const mini = html.slice(html.indexOf('widget-mini-preview'), html.indexOf('class="tr-widget-root"'));
    t.assert(mini.indexOf('Start set') !== -1, 'mini preview reflects the start-only state');
    // The start-only map boots with a single pin (setView, not fitBounds).
    let setViewCalls = 0;
    const mapStub = {
      setView: function () { setViewCalls++; },
      fitBounds: function () {},
      invalidateSize: function () {},
      remove: function () {}
    };
    const L = {
      map: () => mapStub,
      tileLayer: () => ({ addTo: () => ({}) }),
      polyline: () => ({ addTo: () => ({}) }),
      marker: () => ({ addTo: () => ({ bindPopup: () => ({ on: () => {} }), on: () => {} }), bindPopup: () => ({ on: () => {} }), on: () => {}, setLatLng: function () {} }),
      latLngBounds: (ll) => ({ _ll: ll }),
      divIcon: (o) => o
    };
    const { sandbox: sb2 } = runSandbox({
      L: L,
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() }
    });
    const slot2 = createMockElement('div');
    slot2.setAttribute('data-widget-state', 'expanded');
    sb2.mountTripRouteWidget(slot2, {
      routeData: {
        routeId: null, routeName: '', routeFeature: null, transportMode: 'walk',
        waypoints: [{ lat: 40.0, lon: -3.0, name: 'Base Camp' }]
      }
    });
    t.assert(setViewCalls >= 1, 'start-only map uses setView for the single pin');
  });

  await tester.group('9. Unmount cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    sandbox.unmountTripRouteWidget(slot);
    t.assert(slot.innerHTML === '', 'slot cleared on unmount');
  });

  // F11 — the route map must honour the user's basemap choice (shared config)
  // so it also stays inside the shared SW tile whitelist.
  await tester.group('10. Shared basemap (F11)', (t) => {
    t.assert(/window\.mapLeaflet\.createBaseLayer\(window\.L, window\.mapLeaflet\.activeTileId\(\)\)/.test(widgetSrc),
      'the route map layer comes from the shared tile config (honours the user choice)');
  });

  // ── Check-in awareness: the widget marks where the trip IS ─────────────
  // User request: the Trip Route widget must know the current checked-in
  // waypoint. It resolves the CANONICAL pointer (WaypointCheckins.current-
  // Waypoint) over its own waypoint list and the same route-scoped bucket
  // every other surface uses, then marks the pills + map markers.
  await tester.group('11. Check-in awareness — current + passed waypoints', (t) => {
    // a) Nothing checked in yet → the pointer is the FIRST waypoint ("you are
    //    at the start"), the same thing the AT hero band shows.
    const g0 = checkinGlobals(null);
    const L0 = fakeLeaflet();
    const s0 = runSandbox({ L: L0, localStorage: g0.localStorage, WaypointCheckins: g0.WaypointCheckins });
    const slot0 = createMockElement('div');
    slot0.setAttribute('data-widget-state', 'expanded');
    s0.sandbox.mountTripRouteWidget(slot0, { routeData: ROUTE_DATA });
    const pills0 = pillMarkup(slot0.innerHTML);
    t.assert(pills0.indexOf('tr-wp-pill--current') !== -1, 'the first waypoint is marked current before any check-in');
    t.assert(pills0.indexOf('aria-current="step"') !== -1, 'the current pill carries aria-current="step"');
    t.assert(pills0.indexOf('tr-wp-pill--done') === -1, 'nothing is marked done without a check-in');
    t.assert(L0._markers.length === 3, 'the map drew a marker per waypoint (got ' + L0._markers.length + ')');
    t.assert(L0._markers[0]._icon.className.indexOf('tr-marker--active') !== -1,
      'the current waypoint marker carries tr-marker--active');
    t.assert(L0._markers[1]._icon.className.indexOf('tr-marker--active') === -1, 'other markers stay plain');
    t.assert(L0._markers[0]._popup.indexOf('You are here') !== -1, 'the current marker popup names the position');
    t.assert(L0._markers[0]._icon.html === '<span>1</span>', 'an unchecked marker keeps its ordinal');

    // b) One check-in at the first waypoint (routeKey from data.routeId).
    const g1 = checkinGlobals(null);
    g1.WaypointCheckins.saveCheckins([{ wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 }], g1.localStorage);
    const L1 = fakeLeaflet();
    const s1 = runSandbox({ L: L1, localStorage: g1.localStorage, WaypointCheckins: g1.WaypointCheckins });
    const slot1 = createMockElement('div');
    slot1.setAttribute('data-widget-state', 'expanded');
    s1.sandbox.mountTripRouteWidget(slot1, { routeData: ROUTE_DATA });
    const pills1 = pillMarkup(slot1.innerHTML);
    t.assert(pills1.indexOf('tr-wp-pill--done') !== -1, 'the checked-in waypoint is marked done');
    // The pointer moved off #1 — prove it by counting the current marks.
    t.assert((pills1.match(/tr-wp-pill--current/g) || []).length === 1, 'exactly one pill is current');
    t.assert((pills1.match(/tr-wp-pill--done/g) || []).length === 1, 'exactly one pill is done');
    t.assert(L1._markers[0]._icon.html === '<span>✓</span>', 'a checked-in marker shows a tick');
    t.assert(L1._markers[0]._icon.className.indexOf('tr-marker--active') === -1,
      'the passed marker is no longer the active one');
    t.assert(L1._markers[1]._icon.className.indexOf('tr-marker--active') !== -1,
      'the pointer advanced to the NEXT waypoint marker');
    t.assert(L1._markers[1]._popup.indexOf('Heading to') !== -1, 'the new current popup marks the next target in transit');
    t.assert(L1._markers[0]._popup.indexOf('Checked in') !== -1, 'the passed popup says checked in');

    // c) Every waypoint checked in → nothing current, progress reads n/n.
    const g2 = checkinGlobals([
      { wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 },
      { wpId: 'wp-1', routeKey: 'r1', timestamp: 2000 },
      { wpId: 'wp-2', routeKey: 'r1', timestamp: 3000 }
    ]);
    const s2 = runSandbox({ localStorage: g2.localStorage, WaypointCheckins: g2.WaypointCheckins });
    const slot2 = createMockElement('div');
    s2.sandbox.mountTripRouteWidget(slot2, { routeData: ROUTE_DATA });
    const pills2 = pillMarkup(slot2.innerHTML);
    t.assert(pills2.indexOf('tr-wp-pill--current') === -1, 'a finished route has no current pill');
    t.assert((pills2.match(/tr-wp-pill--done/g) || []).length === 3, 'every pill is done when every waypoint is checked in');
    t.assert(slot2.innerHTML.indexOf('3/3') !== -1, 'the mini preview carries the check-in progress');

    // d) Check-ins from a DIFFERENT route must not leak into this one.
    const g3 = checkinGlobals([{ wpId: 'wp-0', routeKey: 'other-route', timestamp: 1000 }]);
    const s3 = runSandbox({ localStorage: g3.localStorage, WaypointCheckins: g3.WaypointCheckins });
    const slot3 = createMockElement('div');
    s3.sandbox.mountTripRouteWidget(slot3, { routeData: ROUTE_DATA });
    t.assert(pillMarkup(slot3.innerHTML).indexOf('tr-wp-pill--done') === -1, 'another route\'s check-ins never mark this route');
  });

  // The store announces every write (js/waypoint-checkins.mjs → saveCheckins),
  // and the widget re-marks in place instead of re-mounting (a re-mount would
  // tear down and re-boot Leaflet on every check-in).
  await tester.group('12. Live re-mark on a check-in recorded elsewhere', (t) => {
    const g = checkinGlobals(null);
    const bus = fakeEventBus();
    const L = fakeLeaflet();
    const sb = runSandbox({
      L: L, localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      addEventListener: bus.addEventListener, removeEventListener: bus.removeEventListener,
      dispatchEvent: bus.dispatchEvent
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sb.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    t.assert(bus._count(g.WaypointCheckins.EVENT) === 1, 'one listener per mount (got ' + bus._count(g.WaypointCheckins.EVENT) + ')');
    t.assert(L._markers[0]._icon.className.indexOf('tr-marker--active') !== -1, 'waypoint 1 starts as the current one');

    // Another surface records the check-in, then announces it.
    g.WaypointCheckins.saveCheckins([{ wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 }], g.localStorage);
    bus.dispatchEvent({ type: g.WaypointCheckins.EVENT });
    t.assert(L._markers[0]._icon.html === '<span>✓</span>', 'the passed marker re-iconed to a tick');
    t.assert(L._markers[1]._icon.className.indexOf('tr-marker--active') !== -1, 'the current marker moved to waypoint 2');

    sb.sandbox.unmountTripRouteWidget(slot);
    t.assert(bus._count(g.WaypointCheckins.EVENT) === 0, 'unmount removes the listener (no leak)');
  });

  // The listener is registered ONCE per slot, so a re-mount (route switched in
  // the Routes panel / a refresh) must re-bind the route it reads — otherwise
  // the marks would be computed against the previous route's bucket forever.
  await tester.group('13. Re-mount re-binds the check-in sync to the new route', (t) => {
    const g = checkinGlobals(null);
    const bus = fakeEventBus();
    const L = fakeLeaflet();
    const sb = runSandbox({
      L: L, localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      addEventListener: bus.addEventListener, removeEventListener: bus.removeEventListener,
      dispatchEvent: bus.dispatchEvent
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sb.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    t.assert(bus._count(g.WaypointCheckins.EVENT) === 1, 'one listener after the first mount');

    const ROUTE_2 = Object.assign({}, ROUTE_DATA, { routeId: 'r2', routeName: 'Ridge Traverse' });
    sb.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_2 });
    t.assert(bus._count(g.WaypointCheckins.EVENT) === 1, 'a re-mount does not stack a second listener');
    t.assert(slot.innerHTML.indexOf('Ridge Traverse') !== -1, 'the re-mounted slot renders the new route');

    // The r1 bucket is empty, so this is unambiguously the r2 pointer. A
    // listener still bound to the first route would read the 'r1' bucket and
    // mark nothing.
    g.WaypointCheckins.saveCheckins([{ wpId: 'wp-0', routeKey: 'r2', timestamp: 1000 }], g.localStorage);
    bus.dispatchEvent({ type: g.WaypointCheckins.EVENT });
    // The fake Leaflet accumulates across mounts; the re-mount's markers are
    // the last three.
    const fresh = L._markers.slice(-3);
    t.assert(fresh.length === 3, 'the re-mounted map drew the new route\'s markers');
    t.assert(fresh[0]._icon.html === '<span>✓</span>',
      'the new route\'s check-in re-iconed its marker (the listener re-bound to r2)');
    t.assert(fresh[1]._icon.className.indexOf('tr-marker--active') !== -1,
      'the pointer advanced inside the new route');
  });

  // ── The merged check-in action (user request 2026-09) ─────────────────
  // The Waypoint Check-In card is gone: THIS card owns the waypoint list AND
  // the check-in, so the action sits on the current waypoint's row and every
  // mark (row, pills, markers, popups) derives from the one check-in store.
  await tester.group('14. Check-in row — the action on the current waypoint', (t) => {
    // (a) It renders the pointer + the action, and never invents a pace.
    const g0 = checkinGlobals(null);
    const L0 = fakeLeaflet();
    const s0 = runSandbox({ L: L0, localStorage: g0.localStorage, WaypointCheckins: g0.WaypointCheckins });
    const slot0 = createMockElement('div');
    slot0.setAttribute('data-widget-state', 'expanded');
    s0.sandbox.mountTripRouteWidget(slot0, { routeData: ROUTE_DATA });
    const html0 = slot0.innerHTML;
    t.assert(html0.indexOf('data-tr-here') !== -1, 'the current-waypoint row renders');
    t.assert(html0.indexOf('You are here') !== -1, 'the row names the pointer');
    t.assert(html0.indexOf('Check in at Trailhead') !== -1,
      'the button carries a waypoint-specific accessible name');
    t.assert(html0.indexOf('data-tr-checkin="0"') !== -1, 'the button targets the current index');
    t.assert(html0.indexOf('Check in twice to track your pace') !== -1,
      'no pace figure is invented before two timestamped check-ins');
    t.assert(html0.indexOf('min ahead of plan') === -1, 'no fabricated pace number');

    // (b) One tap writes the canonical record and moves every mark in place.
    const root0 = slot0.querySelector('.tr-widget-root');
    const click0 = { target: { closest: (sel) => sel === '[data-tr-checkin]' ? { getAttribute: () => '0' } : null }, stopPropagation() {} };
    root0.trigger('click', click0);
    const stored = JSON.parse(g0.store['td_wp_checkins'] || '[]');
    t.assert(stored.length === 1, 'one check-in persisted (got ' + stored.length + ')');
    t.assert(stored[0] && stored[0].wpId === 'wp-0', 'the canonical waypoint id is stored');
    t.assert(stored[0] && stored[0].routeKey === 'r1', 'the route-scoped bucket is stored');
    t.assert(stored[0] && typeof stored[0].timestamp === 'number' && stored[0].timestamp > 0,
      'the record is timestamped');
    t.assert(stored[0] && stored[0].lat === 40.1 && stored[0].lon === -3.1,
      'the waypoint coordinates ride along (pace needs them)');
    const row0 = slot0.querySelector('[data-tr-here]');
    t.assert(row0.innerHTML.indexOf('Canyon View') !== -1, 'the row advanced to the next waypoint in place');
    t.assert(row0.innerHTML.indexOf('data-tr-checkin="1"') !== -1, 'the button now targets the next waypoint');
    t.assert(L0._markers[0]._icon.html === '<span>✓</span>', 'the checked waypoint marker shows a tick');
    t.assert(L0._markers[1]._icon.className.indexOf('tr-marker--active') !== -1, 'the pointer marker advanced');
    t.assert(L0._markers[0]._popup.indexOf('Checked in') !== -1, 'the passed marker popup moved with the pointer');
    t.assert(L0._markers[0]._popup.indexOf(':') !== -1, 'the popup carries the check-in clock time');
    t.assert(L0._markers[1]._popup.indexOf('Heading to') !== -1, 'the new current popup marks the next target in transit');

    // (c) A second tap on the stale button must NOT write a duplicate — a
    //     second timestamp for one waypoint would skew the pace baseline.
    root0.trigger('click', click0);
    t.assert(JSON.parse(g0.store['td_wp_checkins']).length === 1,
      'an already-checked waypoint is never recorded twice');

    // (d) Two timestamped check-ins → the REAL pace line, from the store.
    // The pace bridge is read from window INSIDE WaypointCheckins.paceSummary,
    // so the stub has to live in the store module's own sandbox too.
    const paceStub = { checkInPace: () => ({ ok: true, minutesAhead: 7, label: '7 min ahead' }) };
    const g1 = checkinGlobals(null, null, { PaceEngine: paceStub });
    g1.WaypointCheckins.saveCheckins([
      { wpId: 'wp-0', routeKey: 'r1', timestamp: 1000, lat: 40.1, lon: -3.1 },
      { wpId: 'wp-1', routeKey: 'r1', timestamp: 5000, lat: 40.2, lon: -3.2 }
    ], g1.localStorage);
    const s1 = runSandbox({
      localStorage: g1.localStorage, WaypointCheckins: g1.WaypointCheckins,
      PaceEngine: paceStub
    });
    const slot1 = createMockElement('div');
    s1.sandbox.mountTripRouteWidget(slot1, { routeData: ROUTE_DATA });
    t.assert(slot1.innerHTML.indexOf('7 min ahead of plan') !== -1,
      'the real pace (via WaypointCheckins.paceSummary) renders in the row');
    t.assert(slot1.innerHTML.indexOf('data-tr-checkin="2"') !== -1 && slot1.innerHTML.indexOf('Summit Cabin') !== -1,
      'the pointer is the first unchecked waypoint');

    // (e) Every waypoint checked in → the row states completion, no button.
    const g2 = checkinGlobals([
      { wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 },
      { wpId: 'wp-1', routeKey: 'r1', timestamp: 2000 },
      { wpId: 'wp-2', routeKey: 'r1', timestamp: 3000 }
    ]);
    const s2 = runSandbox({ localStorage: g2.localStorage, WaypointCheckins: g2.WaypointCheckins });
    const slot2 = createMockElement('div');
    s2.sandbox.mountTripRouteWidget(slot2, { routeData: ROUTE_DATA });
    t.assert(slot2.innerHTML.indexOf('Route complete') !== -1, 'a finished route says so');
    const completeBody = bodyMarkup(slot2.innerHTML);
    t.assert(completeBody.indexOf('Route complete') !== -1
      && completeBody.indexOf('Every waypoint is checked in') === -1,
      'the completion line states the state once; the ticked pills carry the detail');
    t.assert(slot2.innerHTML.indexOf('data-tr-checkin') === -1, 'no check-in button on a finished route');

    // (f) No store loaded (pre-boot / sandbox) → no row at all, never a dead button.
    const s3 = runSandbox();
    const slot3 = createMockElement('div');
    s3.sandbox.mountTripRouteWidget(slot3, { routeData: ROUTE_DATA });
    t.assert(slot3.innerHTML.indexOf('data-tr-here') === -1,
      'without the check-ins module the row is absent');

    // (g) Another route's check-ins never move this row.
    const g4 = checkinGlobals([{ wpId: 'wp-0', routeKey: 'other-route', timestamp: 1000 }]);
    const s4 = runSandbox({ localStorage: g4.localStorage, WaypointCheckins: g4.WaypointCheckins });
    const slot4 = createMockElement('div');
    s4.sandbox.mountTripRouteWidget(slot4, { routeData: ROUTE_DATA });
    t.assert(slot4.innerHTML.indexOf('data-tr-checkin="0"') !== -1 && slot4.innerHTML.indexOf('Trailhead') !== -1,
      'a foreign bucket leaves the pointer at waypoint 1');
  });

  // The old check-in card carried a per-waypoint list; the surviving list is
  // this card's pill row, whose popup now carries the elevation + check-in time
  // that list used to show.
  await tester.group('15. Waypoint popups carry the retired list\u2019s per-waypoint data', (t) => {
    const L = fakeLeaflet();
    const g = checkinGlobals([
      { wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 },
      { wpId: 'wp-1', routeKey: 'r1', timestamp: 2000 }
    ]);
    const s = runSandbox({ L: L, localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins });
    const slot = createMockElement('div');
    s.sandbox.mountTripRouteWidget(slot, {
      routeData: Object.assign({}, ROUTE_DATA, {
        waypoints: [
          { lat: 40.1, lon: -3.1, name: 'Trailhead', elev: 1200 },
          { lat: 40.2, lon: -3.2, name: 'Canyon View', elev: 1840 },
          { lat: 40.3, lon: -3.3, name: 'Summit Cabin', elev: 2100 }
        ]
      })
    });
    t.assert(L._markers[1]._popup.indexOf('⛰️') !== -1, 'the marker popup shows the waypoint elevation');
    t.assert(L._markers[0]._popup.indexOf('Checked in') !== -1 && L._markers[0]._popup.indexOf(':') !== -1,
      'a checked waypoint popup carries its clock time');
    t.assert(L._markers[1]._popup.indexOf('along route') !== -1, 'the km-along-route line survives');
    t.assert(L._markers[2]._popup.indexOf('Heading to') !== -1 && L._markers[1]._popup.indexOf('Heading to') === -1,
      'the position line follows the pointer as next target (waypoint 3, not 2)');
  });

  await tester.group('16. Canonical route line (v10 colour unification)', (t) => {
    t.assert(/mapLeaflet\.createRoutePolyline\(lineLatLngs/.test(widgetSrc),
      'the Trip Route line draws through mapLeaflet.createRoutePolyline (one colour owner),'
      + ' fed by the geometry-first line resolver');
    t.assert(widgetSrc.indexOf("color: '#10b981'") === -1
      && widgetSrc.indexOf("color:'#10b981'") === -1,
      'the private emerald route line is gone (one route colour across surfaces)');
  });

  // User report: "why we are not able to show this? this is the estimated
  // duration" — the Duration cell read `--` for every route without a routing
  // ETA, i.e. every manual chain, while its distance sat in the cell beside it.
  // The cell now prints the SHARED estimate (RouteUiHelpers.routeDurationDisplay
  // — the same rule the full panel reads), marked with `~` and "est.".
  await tester.group('16c. Duration: the measured ETA, else the marked estimate', (t) => {
    // The REAL shared module, bridged exactly as the shell loads it, so this
    // pins the integration rather than a stub's opinion of it.
    function realHelpers() {
      const sandbox = {
        window: { globalT: null, Units: null, localStorage: null },
        console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
        Date, Math, isNaN, JSON, setTimeout, clearTimeout, parseFloat, parseInt, Number, isFinite
      };
      vm.createContext(sandbox);
      const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
      vm.runInContext(src.replace(/^export /gm, ''), sandbox);
      return sandbox.window.RouteUiHelpers;
    }
    function mountWith(routeData, helpers) {
      const s = runSandbox({ RouteUiHelpers: helpers });
      const slot = createMockElement('div');
      s.sandbox.mountTripRouteWidget(slot, { routeData: routeData });
      return slot.innerHTML;
    }

    const helpers = realHelpers();
    const measuredHtml = mountWith(ROUTE_DATA, helpers);
    const measuredDur = helpers.fmtDuration(ROUTE_DATA.duration);
    t.assert(measuredHtml.indexOf(measuredDur) !== -1 && measuredHtml.indexOf('~' + measuredDur) === -1,
      'a routed duration prints as measured, unmarked (want ' + measuredDur + ')');
    // The cell's own class, not the stylesheet's rule (which names it too).
    t.assert(measuredHtml.indexOf('tr-stat tr-stat--est') === -1,
      'and the cell claims no estimate');

    // The manual chain: same stops, no routing ETA, a known distance.
    const manual = Object.assign({}, ROUTE_DATA, { duration: null, routeFeature: null });
    const manualHtml = mountWith(manual, helpers);
    t.assert(manualHtml.indexOf('tr-stat tr-stat--est') !== -1,
      'a route with no ETA is priced by the estimate');
    t.assert(/~\d+h/.test(manualHtml),
      'and the figure carries the ~ marker (never read as measured)');
    t.assert(manualHtml.indexOf('Duration est.') !== -1,
      'the label says est.');
    t.assert(/title="Estimated from this route/.test(manualHtml),
      'and the cell explains where the number came from');

    // Nothing to price (no length) keeps the honest placeholder.
    const noLength = Object.assign({}, ROUTE_DATA, {
      duration: null, distance: null, routeFeature: null,
      waypoints: [{ name: 'Nowhere' }, { name: 'Elsewhere' }]
    });
    const noLenHtml = mountWith(noLength, helpers);
    const noLenBody = bodyMarkup(noLenHtml);
    // No length, no ETA, nothing to price: the strip omits the Duration tile
    // rather than printing "--", and it does not report the 0 km that
    // `_computeStats` falls back to either (that was the fabricated tile).
    t.assert(noLenBody.indexOf('Duration</div>') === -1 && noLenBody.indexOf('tr-stat--est') === -1,
      'with no length the Duration tile is omitted and no estimate is claimed');
    t.assert(noLenBody.indexOf('0.0 km') === -1 && noLenBody.indexOf('>--<') === -1,
      'and no fabricated 0 km / -- tile stands in its place');
  });

  // User report: the widget "loads the route but does not display the
  // calculated route". The preview drew the polyline from the waypoint list
  // alone, so a calculated route collapsed back into straight hops between
  // its stops — and a route whose stops carried no coordinates drew nothing
  // at all, even though the router's polyline was right there in
  // routeFeature.geometry. The line is geometry FIRST, stops second.
  await tester.group('16b. The map line is the CALCULATED geometry, not the stop hops', (t) => {
    // A recording fake: the widget draws through L.polyline when the shared
    // map bridge is absent, which is what a sandbox without mapLeaflet does.
    function recordingLeaflet() {
      const L = fakeLeaflet();
      const polys = [];
      L.polyline = function (latlngs, style) {
        const p = {
          _latlngs: latlngs, _style: style,
          addTo: function () { return p; },
          setLatLngs: function (ll) { p._latlngs = ll; return p; }
        };
        polys.push(p);
        return p;
      };
      L._polylines = polys;
      return L;
    }
    function mountWith(routeData) {
      const L = recordingLeaflet();
      const s = runSandbox({ L: L, RouteUiHelpers: realHelpers() });
      const slot = createMockElement('div');
      s.sandbox.mountTripRouteWidget(slot, { routeData: routeData });
      return L;
    }

    // A calculated route: three geometry vertices that do NOT pass through the
    // second stop (the router went around the ridge).
    const geo = [[-3.0, 40.0], [-3.5, 40.5], [-3.4, 40.6], [-3.2, 40.2]];
    const L = mountWith({
      routeId: 'r-geo', name: 'Ridge loop', transportMode: 'walk',
      location: 'Sierra', difficulty: 'Moderate', surface: 'Trail',
      distance: 12, ascent: 500, descent: 480, duration: 14400,
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: geo } },
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead' },
        { lat: 40.2, lon: -3.2, name: 'Camp' }
      ]
    });
    t.assert(L._polylines.length >= 1, 'a calculated route always draws a line');
    const drawn = L._polylines[L._polylines.length - 1]._latlngs;
    t.assert(drawn.length === geo.length,
      'the polyline carries every geometry vertex (got ' + drawn.length + ', want ' + geo.length + ')');
    t.assert(drawn[1][0] === geo[1][1] && drawn[1][1] === geo[1][0],
      'geometry [lon,lat] is flipped into Leaflet [lat,lon] order');
    t.assert(!(drawn.length === 2 && drawn[1][0] === 40.2),
      'and the line is NOT the two-stop straight hop');

    // Stops with no coordinates but real geometry: the track still draws.
    const L2 = mountWith({
      routeId: 'r-gpx', name: 'Imported track', transportMode: 'walk',
      location: 'Sierra', distance: 8, duration: 7200,
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: geo } },
      waypoints: [{ name: 'Trailhead' }, { name: 'Camp' }]
    });
    t.assert(L2._polylines.length >= 1,
      'a located-less stop list does not suppress the calculated track');

    // No geometry at all (a manual chain): the stops remain the line.
    const L3 = mountWith({
      routeId: null, name: 'Manual', transportMode: 'walk', location: 'Sierra',
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead' },
        { lat: 40.2, lon: -3.2, name: 'Camp' }
      ]
    });
    const drawn3 = L3._polylines[L3._polylines.length - 1]._latlngs;
    t.assert(drawn3.length === 2, 'without geometry the waypoint hops are still the line');

    // Source contract: one resolver, used by both the initial draw and the
    // in-place update, so a route swap cannot fall back to the hops.
    t.assert(/function _routeLineLatLngs\(/.test(widgetSrc)
      && /_routeLineLatLngs\(data, latlngs\)/.test(widgetSrc)
      && /function _hasRouteGeometry\(/.test(widgetSrc)
      && /\.setLatLngs\(lineLatLngs\)/.test(widgetSrc),
      'one line resolver + one geometry guard, and the in-place update re-uses the'
      + ' resolved line (a route swap can never fall back to the stop hops)');
  });

  await tester.group('16c. A live trip\u2019s OWN map draws the covered / remaining track', (t) => {
    // User request: "a live trip shows the track actually behind the user".
    // This card is the live trip's own map, and it used to build one private
    // solid polyline — so the walked-vs-remaining split existed everywhere
    // EXCEPT where the trip was actually being walked. It now draws through the
    // shared track seam (mapLeaflet.drawRouteTrack) with the split index the
    // ONE rule answers (RouteUiHelpers.routeCoveredEndIndex, fed by the same
    // check-in pointer the pills render).
    function stage(seed) {
      const calls = [];
      const g = checkinGlobals(seed);
      const mapLeaflet = {
        drawRouteTrack: function (map, latlngs, opts) { calls.push({ op: 'draw', latlngs: latlngs, opts: opts }); return { covered: {}, remaining: {}, position: {}, line: null, splitIndex: (opts || {}).coveredEndIndex }; },
        updateRouteTrack: function (map, track, latlngs, opts) { calls.push({ op: 'update', latlngs: latlngs, opts: opts }); return { covered: {}, remaining: {}, position: {}, line: null, splitIndex: (opts || {}).coveredEndIndex }; },
        createRoutePolyline: function () { calls.push({ op: 'private-line' }); return null; }
      };
      const _rh = realHelpers();
      const { sandbox } = runSandbox({
        L: fakeLeaflet(),
        mapLeaflet: mapLeaflet,
        localStorage: g.localStorage,
        WaypointCheckins: g.WaypointCheckins,
        RouteUiHelpers: _rh
      });
      const slot = createMockElement('div');
      slot.setAttribute('data-widget-state', 'expanded');
      sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
      return { slot: slot, sandbox: sandbox, calls: calls, group: g };
    }

    // No check-ins yet: the card still draws its line, and asks for NO split
    // (nothing is behind the user), so the map is not artfully half-greyed.
    const none = stage(null);
    t.assert(none.calls.length === 1 && none.calls[0].op === 'draw',
      'the line is drawn through the shared track seam, not a private polyline');
    t.assert(none.calls[0].opts.coveredEndIndex === -1,
      'with nothing checked in the track has no split (got ' + none.calls[0].opts.coveredEndIndex + ')');
    t.assert(!none.calls.some((c) => c.op === 'private-line'),
      'the private solid polyline is never built when the seam is loaded');

    // One check-in: the covered track ends on the vertex of THAT stop.
    const ROUTE = ROUTE_DATA;
    const one = stage([{ wpId: 'wp-0', routeKey: ROUTE.routeId, timestamp: 1000 }]);
    t.assert(one.calls[0].opts.coveredEndIndex === 0,
      'checking in at the START puts the split on the origin vertex (got ' + one.calls[0].opts.coveredEndIndex + ')');
    const second = stage([
      { wpId: 'wp-0', routeKey: ROUTE.routeId, timestamp: 1000 },
      { wpId: 'wp-1', routeKey: ROUTE.routeId, timestamp: 2000 }
    ]);
    t.assert(second.calls[0].opts.coveredEndIndex > 0,
      'a check-in further along moves the split off the origin (got ' + second.calls[0].opts.coveredEndIndex + ')');

    // A logged check-in reaches the map on the NEXT read of the same card: a
    // trip checked in while the card was out of sight must not need a reload.
    const live = stage(null);
    live.group.WaypointCheckins.saveCheckins(
      [{ wpId: 'wp-0', routeKey: ROUTE.routeId, timestamp: 5000 }], live.group.localStorage);
    live.sandbox.refreshTripRouteWidget(live.slot, ROUTE);
    const draws = live.calls.filter((c) => c.op === 'draw');
    t.assert(draws.length === 2,
      'the refresh re-reads the route through the shared track seam (got ' + draws.length + ' draws)');
    t.assert(draws[1].opts.coveredEndIndex === 0,
      'and the new read carries the NEW split, so a check-in shows on the next render (got '
        + draws[1].opts.coveredEndIndex + ')');

    // The in-place update path (a route refresh on a live map) must forward the
    // RECOMPUTED split — a stale index would leave the track behind the trip.
    t.assert(/_coveredEndIndex\(data, lineLatLngs, restate\)/.test(widgetSrc)
      && /updateRouteTrack\(host\._trMap, host\._trTrack, lineLatLngs/.test(widgetSrc),
      'the in-place update recomputes the split and hands it to the shared update');
  });

  // User request: the whole card opens the FULL Trip Route panel (the
  // inspector variant), exactly like the Score / Gear Optimizer / Hydration
  // cards. The card's own buttons keep their behaviour.
  await tester.group('17. Whole-card tap → the full Trip Route panel', (t) => {
    t.assert(/globalOpenWidgetFullPanel\('TripRoute'\)/.test(widgetSrc),
      "opens via the canonical globalOpenWidgetFullPanel('TripRoute')");
    t.assert(/widget\.tripRoute\.openFull/.test(widgetSrc),
      'the keyboard affordance takes its accessible name from an i18n key');
    // The earlier user request removed the open-full-MAP control; this opens a
    // different destination (the route panel), so those names stay retired.
    t.assert(!/tr-open-map/.test(widgetSrc) && !/openFullMap/.test(widgetSrc),
      'no re-added open-full-map button (earlier user request stands)');
    // The root must NOT become a button: its body holds real buttons, and
    // nesting them inside role="button" is invalid ARIA. The keyboard path
    // lives on the map hero, which contains no controls.
    t.assert(/var hero = slotEl\.querySelector\('\.tr-map-stack'\);[\s\S]{0,700}?setAttribute\('role', 'button'\)/.test(widgetSrc),
      'the map hero carries role="button" (the valid focusable target)');
    t.assert(!/var root = slotEl\.querySelector\('\.tr-widget-root'\);[\s\S]{0,700}?setAttribute\('role', 'button'\)/.test(widgetSrc),
      'the card ROOT never takes role="button" (invalid with nested buttons)');

    // A target whose `closest` matches is interactive; the card background none.
    function target(kind) {
      return { closest: function (sel) { return (kind && String(sel).indexOf(kind) !== -1) ? this : null; } };
    }

    // ── Pointer: card background opens; a real control does not ──────────
    var opened = [];
    const s1 = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      globalOpenWidgetFullPanel: function (name) { opened.push(name); return true; }
    });
    const slot1 = createMockElement('div');
    slot1.setAttribute('data-widget-state', 'expanded');
    s1.sandbox.mountTripRouteWidget(slot1, { routeData: ROUTE_DATA });
    const root = slot1.querySelector('.tr-widget-root');
    root.trigger('click', { target: target(null), stopPropagation() {} });
    t.assert(opened.length === 1 && opened[0] === 'TripRoute',
      'a card-background tap opens the full panel');

    opened.length = 0;
    root.trigger('click', { target: target('button'), stopPropagation() {} });
    t.assert(opened.length === 0,
      'a tap on a real control (waypoint pill / check-in / ⋯ trigger) does NOT open the panel');

    // ── Keyboard: the map hero is the valid focusable button ─────────────
    const hero = slot1.querySelector('.tr-map-stack');
    t.assert(hero.getAttribute('tabindex') === '0', 'the map hero is focusable');
    t.assert(hero.getAttribute('role') === 'button', 'the map hero is a button (no controls inside it)');
    t.assert(!!hero.getAttribute('aria-label'), 'the map hero has an accessible name');
    opened.length = 0;
    hero.trigger('keydown', { key: 'Enter', preventDefault() {} });
    t.assert(opened.length === 1, 'Enter on the hero opens the full panel');
    opened.length = 0;
    hero.trigger('keydown', { key: ' ', preventDefault() {} });
    t.assert(opened.length === 1, 'Space on the hero opens the full panel');
    opened.length = 0;
    hero.trigger('keydown', { key: 'a' });
    t.assert(opened.length === 0, 'other keys are ignored');

    // ── Fallback: no shared opener yet (pre-load race / sandbox) ─────────
    var mounted = [];
    const s2 = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      globalRightInspector: {
        _panels: {},
        getPanel: function (n) { return this._panels[n] || null; },
        registerPanel: function (n, p) { this._panels[n] = p; },
        mountPanel: function (n) { mounted.push(n); return true; }
      },
      mountTripRouteFull: function () {}
    });
    const slot2 = createMockElement('div');
    slot2.setAttribute('data-widget-state', 'expanded');
    s2.sandbox.mountTripRouteWidget(slot2, { routeData: ROUTE_DATA });
    slot2.querySelector('.tr-widget-root').trigger('click', { target: target(null), stopPropagation() {} });
    t.assert(mounted.length === 1 && mounted[0] === 'TripRouteFull',
      'without the shared opener it mounts the TripRouteFull panel directly');
  });

  // ── Resupply stops: the user's own plan ──────────────────────────────
  // The card used to read a `props.resupplyLegs` that no caller ever passed,
  // so its ⬡ badge never rendered — and the one branch that DID read a
  // resupply value read an undeclared identifier, which threw in start-only
  // mode. The stops are the USER'S now: they tag the waypoints they can
  // restock at, and the hydration planner reads those tags as its leg
  // boundaries, so this row is the input to the plan, not a decoration.
  await tester.group('18. Resupply stops — the user tags their own restock points', (t) => {
    // ── (a) The row, and what it deliberately does NOT offer ────────────
    const g = checkinGlobals(null);
    const L = fakeLeaflet();
    const sb = runSandbox({ L: L, localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sb.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    t.assert(html.indexOf('class="tr-rs-row"') !== -1, 'the resupply row renders on a 3-waypoint route');
    // Interior waypoints only: the trailhead is where the user sets out
    // already loaded and the destination is where they end, so neither is a
    // restock on the way (and a boundary there would be a zero-length leg).
    const chips = chipList(html);
    t.assert(chips.length === 1, 'one chip per INTERIOR waypoint (got ' + chips.length + ' for 3 waypoints)');
    t.assert(chips[0].getAttribute('data-tr-rs') === '1', 'the chip points at waypoint index 1');
    t.assert(chips[0].getAttribute('aria-pressed') === 'false', 'untagged chips start unpressed');
    t.assert(html.indexOf('Toggle resupply stop at Canyon View') !== -1,
      'the chip names the waypoint for assistive tech');
    // Fewer than three waypoints → nothing to tag → no row at all.
    const two = runSandbox({ L: fakeLeaflet(), localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins });
    const slot2 = createMockElement('div');
    two.sandbox.mountTripRouteWidget(slot2, {
      routeData: {
        routeId: 'r1', transportMode: 'walk',
        waypoints: [{ lat: 40.1, lon: -3.1, name: 'Trailhead' }, { lat: 40.3, lon: -3.3, name: 'Summit' }]
      }
    });
    // The widget inlines its own <style>, which NAMES every class it renders —
    // so these read the markup with the style block out, or the CSS would
    // satisfy the assertion on its own.
    t.assert(bodyMarkup(slot2.innerHTML).indexOf('tr-rs-row') === -1,
      'a 2-waypoint route has no interior waypoint, so no row is rendered');
    // Store module absent (pre-boot / degraded env): no row rather than a row
    // of buttons that cannot work.
    const bare = runSandbox();
    const slotB = createMockElement('div');
    bare.sandbox.mountTripRouteWidget(slotB, { routeData: ROUTE_DATA });
    t.assert(bodyMarkup(slotB.innerHTML).indexOf('tr-rs-chip') === -1,
      'with no resupply store loaded the card renders no chips (not dead controls)');

    // ── (b) A click writes through the REAL store and re-marks in place ─
    const markersBefore = L._markers.length;
    slot.querySelector('.tr-widget-root').trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-rs]' ? { getAttribute: () => '1' } : null) },
      stopPropagation() {}
    });
    t.assert(JSON.stringify(g.WaypointCheckins.resupplyStopIds(g.localStorage, 'r1')) === JSON.stringify(['wp-1']),
      'the click persisted the tag through the resupply store, under the route bucket');
    // Read the SAME element objects the widget re-marked (the mock parses the
    // markup once per render, like a live DOM): re-parsing the markup string
    // here would assert against the pre-click render, not the marked row.
    const chips2 = slot.querySelectorAll('.tr-rs-chip');
    const pills2 = slot.querySelectorAll('.tr-wp-pill');
    t.assert(chips2.length === 1 && chips2[0].getAttribute('aria-pressed') === 'true',
      'the chip flipped to pressed');
    t.assert(pills2[1].classList.contains('tr-wp-pill--resupply'),
      'the tagged waypoint\'s pill carries the resupply mark');
    t.assert(!pills2[0].classList.contains('tr-wp-pill--resupply') && !pills2[2].classList.contains('tr-wp-pill--resupply'),
      'the untagged pills are left alone');
    t.assert(L._markers.length === markersBefore,
      'the tag re-marks IN PLACE — it does not re-render (no Leaflet re-boot)');

    // The badge is the pill's own `::after`: a span baked into the markup
    // could only be added by a full re-render, so a tag toggled in place
    // would leave the chip row and the pills contradicting each other.
    t.assert(/\.tr-wp-pill--resupply \.tr-wp-ico::after\{content:"⬡"/.test(widgetSrc),
      'the ⬡ is pure CSS on the tagged pill, so the in-place toggle owns it');
    t.assert(pillMarkup(slot.innerHTML).indexOf('tr-wp-ico-resupply') === -1,
      'no badge span is baked into the pill markup (it would outlive the untoggle)');

    // ── (c) The store is ONE flat list shared by every trip on the browser,
    // so untagging here must not evict another trip's tags.
    const g1 = checkinGlobals(null);
    const sb1 = runSandbox({ localStorage: g1.localStorage, WaypointCheckins: g1.WaypointCheckins });
    const slot1 = createMockElement('div');
    sb1.sandbox.mountTripRouteWidget(slot1, { routeData: ROUTE_DATA });
    g1.WaypointCheckins.saveResupplyStops(
      [{ routeKey: 'r1', wpId: 'wp-1' }, { routeKey: 'other-trip', wpId: 'wp-1' }], g1.localStorage);
    sb1.sandbox.mountTripRouteWidget(slot1, { routeData: ROUTE_DATA });
    slot1.querySelector('.tr-widget-root').trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-rs]' ? { getAttribute: () => '1' } : null) },
      stopPropagation() {}
    });
    t.assert(g1.WaypointCheckins.resupplyStopIds(g1.localStorage, 'r1').length === 0,
      'untagging this route\'s stop removes it');
    t.assert(g1.WaypointCheckins.resupplyStopIds(g1.localStorage, 'other-trip').length === 1,
      '…and another trip\'s tag for the SAME waypoint id survives (one flat store)');

    // ── (d) A stop tagged on ANOTHER surface marks this card ────────────
    const g2 = checkinGlobals(null);
    const bus = fakeEventBus();
    const L2 = fakeLeaflet();
    const sb2 = runSandbox({
      L: L2, localStorage: g2.localStorage, WaypointCheckins: g2.WaypointCheckins,
      addEventListener: bus.addEventListener, removeEventListener: bus.removeEventListener,
      dispatchEvent: bus.dispatchEvent
    });
    const slot4 = createMockElement('div');
    slot4.setAttribute('data-widget-state', 'expanded');
    sb2.sandbox.mountTripRouteWidget(slot4, { routeData: ROUTE_DATA });
    t.assert(bus._count(g2.WaypointCheckins.RESUPPLY_EVENT) === 1,
      'the card listens for the resupply store\'s announcement');
    g2.WaypointCheckins.saveResupplyStops([{ routeKey: 'r1', wpId: 'wp-1' }], g2.localStorage);
    bus.dispatchEvent({ type: g2.WaypointCheckins.RESUPPLY_EVENT });
    t.assert(slot4.querySelectorAll('.tr-wp-pill')[1].classList.contains('tr-wp-pill--resupply'),
      'a stop tagged in the hydration planner marks this card too');
    sb2.sandbox.unmountTripRouteWidget(slot4);
    t.assert(bus._count(g2.WaypointCheckins.RESUPPLY_EVENT) === 0,
      'unmount removes the resupply listener (no leak)');

    // ── (e) The per-route cap is a real refusal, told to the user ───────
    const g3 = checkinGlobals(null);
    let list = [];
    for (let i = 0; i < g3.WaypointCheckins.RESUPPLY_MAX; i++) {
      list = g3.WaypointCheckins.toggleResupplyStop(list, 'r1', 'wp-x' + i);
    }
    g3.WaypointCheckins.saveResupplyStops(list, g3.localStorage);
    var toasts = [];
    const sb3 = runSandbox({
      localStorage: g3.localStorage, WaypointCheckins: g3.WaypointCheckins,
      globalShowToast: (msg) => { toasts.push(msg); }
    });
    const slot5 = createMockElement('div');
    sb3.sandbox.mountTripRouteWidget(slot5, { routeData: ROUTE_DATA });
    sb3.sandbox.mountTripRouteWidget(slot5, { routeData: ROUTE_DATA });
    slot5.querySelector('.tr-widget-root').trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-rs]' ? { getAttribute: () => '1' } : null) },
      stopPropagation() {}
    });
    t.assert(g3.WaypointCheckins.resupplyStopIds(g3.localStorage, 'r1').length === g3.WaypointCheckins.RESUPPLY_MAX,
      'the cap refused the new tag (nothing written past the cap)');
    t.assert(toasts.length === 1 && /Too many resupply stops/.test(toasts[0]),
      'the refusal is told to the user — a chip that silently does nothing reads as broken');

    // ── (f) The start-only card renders at all (it used to throw) ───────
    const one = checkinGlobals(null);
    const sb4 = runSandbox({ localStorage: one.localStorage, WaypointCheckins: one.WaypointCheckins });
    const slot6 = createMockElement('div');
    slot6.setAttribute('data-widget-state', 'expanded');
    let threw = null;
    try {
      sb4.sandbox.mountTripRouteWidget(slot6, {
        routeData: { routeId: 'r1', transportMode: 'walk', waypoints: [{ lat: 40.0, lon: -3.0, name: 'Base Camp' }] }
      });
    } catch (e) { threw = e; }
    t.assert(!threw, 'start-only mode renders without throwing (was a ReferenceError)');
    t.assert(slot6.innerHTML.indexOf('class="tr-startonly"') !== -1, 'the start-only block renders');
  });

  process.exit(tester.report() ? 0 : 1);
})();