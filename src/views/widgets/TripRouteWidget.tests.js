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
// The widget's own source, for the CSS pins (same pattern as the sibling
// widget suites): a rule the card must ship is asserted against what it ships.
const mjsSrc = fs.readFileSync(path.join(__dirname, 'TripRouteWidget.mjs'), 'utf8');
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
  // Window listeners are recorded so a test can fire the events the card
  // follows (a check-in, a pause, and the trip's confirmations).
  const winListeners = {};
  const sandbox = {
    console: console,
    // Invoke deferred callbacks synchronously so the widget's deferred map
    // boot (setTimeout 60) actually runs in the sandbox.
    setTimeout: (fn) => { try { fn(); } catch (_) {} return 0; },
    window: {
      addEventListener: (type, fn) => { (winListeners[type] || (winListeners[type] = [])).push(fn); },
      removeEventListener: (type, fn) => {
        const list = winListeners[type] || [];
        const at = list.indexOf(fn);
        if (at !== -1) list.splice(at, 1);
      },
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
      createElement: (tag) => createMockElement(tag),
      // The Active Trip canvas, when a test hands one over (`__atCanvas`): the
      // card's map tap asks `atOpenCanvasMapReadOnly` — the same seam the full
      // route panel's map uses — and that call needs this element.
      querySelector: (sel) => (sel === '#at-canvas' ? (customGlobals.__atCanvas || null) : null)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(widgetSrc), ctx);
  return {
    sandbox: sandbox.window, ctx, registered,
    // Fire a window event the card bound its listener to.
    emitWin: (type) => {
      const list = (winListeners[type] || []).slice();
      for (let i = 0; i < list.length; i++) list[i]({ type: type });
    },
  };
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
  const groups = [];
  const map = {
    fitBounds: function () {}, setView: function () {}, invalidateSize: function () {},
    getZoom: function () { return 13; }, flyTo: function () {}, remove: function () {},
    removeLayer: function () {}
  };
  const api = {
    _markers: markers,
    // Each layer group the widget adds (the nearby-POI pins ride their own).
    _layerGroups: groups,
    layerGroup: function () {
      const g = { _layers: [], addLayer: function (m) { g._layers.push(m); return g; }, addTo: function () { groups.push(g); return g; } };
      return g;
    },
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

  await tester.group('2. Populated render — canonical map host, stats, one progress line', (t) => {
    // The one progress line reads the canonical check-in store (the projection
    // behind it needs the reached set), so the sandbox carries the real module.
    const g = checkinGlobals(null);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins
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
    // READ-ONLY CARD (audit §6.4): the dashboard widget states the route and
    // ONE progress line; check-in, breaks, resupply and the waypoint pills live
    // in the operator surfaces (route pane / full panel).
    const body = bodyMarkup(html);
    t.assert(body.indexOf('class="tr-wp-pill') === -1, 'no waypoint pills on the dashboard card');
    t.assert(html.indexOf('data-tr-checkin') === -1, 'no check-in control on the dashboard card');
    t.assert(html.indexOf('data-tr-break') === -1, 'no break control on the dashboard card');
    t.assert(html.indexOf('data-tr-rs') === -1, 'no resupply toggles on the dashboard card');
    t.assert(/class="tr-progress"/.test(body), 'one progress line instead');
    t.assert(/tr-progress-pct">(\d+)%/.test(body), 'and it states a percentage');
    t.assert(body.indexOf('tr-progress-track') !== -1, 'the progress line draws its bar');
    t.assert(/role="progressbar"/.test(body) && /aria-valuetext="[^"]+"/.test(body),
      'the bar is a real progressbar with its own text, not a bare line');
    t.assert(/class="atf-status-bar atf-status-bar--on"/.test(body)
      && body.indexOf('atf-status-bar-ticks') !== -1,
      'and wears the shared status-bar chrome with its tick layer');
    t.assert(html.indexOf('tr-open-map') === -1, 'no open-full-map button (user request: removed)');
    t.assert(html.indexOf('widget.tripRoute.openFullMap') === -1, 'no dangling openFullMap i18n key reference');
  });

  // User request 2026-11-21: on trail the card answers "what is left of THIS
  // leg" and offers the one action a walking user needs — the next location's
  // check-in. Off trail it stays the read-only card group 2 pins.
  await tester.group('2a. An unnamed trailhead states its coordinates', (t) => {
    // User request 2026-12-04: the departure button "should mention the
    // coordinates". The card used to drop the numbers and say only "Start from
    // here", so the walker was asked to confirm a spot the card never stated.
    const g = checkinGlobals(null);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active'
    });
    const data = JSON.parse(JSON.stringify(ROUTE_DATA));
    data.waypoints[0] = { lat: 40.1, lon: -3.1, name: '' };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: data });
    const html = slot.innerHTML;
    t.assert(/Start from here \u00b7 40\.100, -3\.100/.test(html),
      'the departure states where it is (got ' + (html.match(/<span class="tr-checkin-txt">[^<]*/) || ['no cta'])[0] + ')');
    t.assert(/aria-label="Start from here \u00b7 40\.100, -3\.100"/.test(html),
      'and its accessible name carries the same place');
  });

  await tester.group('2b. On trail: the current leg and its check-in', (t) => {
    const g = checkinGlobals(null);
    const toasts = [];
    const panelMounts = [];
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      globalShowToast: (msg, kind, opts) => { toasts.push({ msg: msg, kind: kind, opts: opts }); },
      globalRightInspector: {
        mountPanel: (id, props, opts) => { panelMounts.push({ id: id, props: props, opts: opts }); }
      }
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    t.assert(/class="tr-checkin"/.test(html), 'the next location has a check-in action');

    // Both on-trail actions share ONE row (user request 2026-11-21): the pause
    // is sized to its label, not to the width of the card.
    t.assert(/\.tr-nextcta\{display:flex[^}]*gap:6px/.test(mjsSrc),
      'the check-in and the pause sit side by side');
    t.assert(/\.tr-break\{[^}]*flex:0 0 auto[^}]*width:fit-content/.test(mjsSrc),
      'and the pause is fit to its content');
    t.assert(/\.tr-progress-head\{display:none\}/.test(mjsSrc),
      'the progress head line is hidden — the bar and its caption already state the number');
    // THE FIRST CHECK-IN IS THE DEPARTURE (user request 2026-12-03: "if this is
    // start … say something like START from here: name of the location"). It
    // names the stop it records, and the hint states the question it answers.
    t.assert(/Start from here \u00b7 Trailhead/.test(html),
      'the departure action reads as a start, named after the trailhead (got the first cta)');
    t.assert(/aria-label="Start from here \u00b7 Trailhead"/.test(html),
      'with an accessible name that matches its visible text');
    t.assert(/title="Confirm you are at the departure point"/.test(html),
      'and a hint that says what the press confirms');
    // At the start there is no leg yet: the first stop is where the walker
    // already is, so a "To next 0,0 km" tile would be a fabricated fact.
    t.assert(html.indexOf('>To next<') === -1, 'no zero-length leg tile at the start');

    // The action writes through the canonical store: a successful check-in is
    // confirmed on the card, never silently swallowed, and the card then states
    // the leg it just opened (start recorded → the leg to stop 2 is current).
    const root = slot.querySelector('.tr-widget-root');
    const btn = createMockElement('button', { 'data-tr-wp-idx': '0' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-checkin]' ? btn : null) },
      stopPropagation() {}
    });
    t.assert(toasts.length === 1 && toasts[0].kind === 'success',
      'the check-in is written and confirmed (got ' + JSON.stringify(toasts) + ')');
    const strip = slot.querySelector('.tr-stats').innerHTML;
    t.assert(strip.indexOf('>To next<') !== -1,
      'the strip names the CURRENT leg (To next), not the route total');
    t.assert(strip.indexOf('Leg time') !== -1 && strip.indexOf('est.') !== -1,
      'the leg carries its own duration, marked est. in the label (not title-only)');
    t.assert(strip.indexOf('>Waypoints<') === -1 && strip.indexOf('>Directions<') === -1,
      'four leg tiles only: the count and the mode are header/mini facts');
    const cta = slot.querySelector('.tr-nextcta').innerHTML;
    t.assert(cta.indexOf('data-tr-wp-idx="1"') !== -1,
      'the action advanced to the next location');
    // …and a LATER stop is progress, not departure: it keeps the plain wording.
    t.assert(/Check in \u00b7 Canyon View/.test(cta),
      'a stop after the start reads "Check in · <stop>" (got ' + cta + ')');

    // ONE CLICK TO THE MAP (user request 2026-12-03: "we need to be able to open
    // the map (full modal) with one click"). The button opens the shared map in
    // the inspector's fullscreen modal, read-only and framed on this route.
    t.assert(/data-tr-map-open/.test(html) && /class="tr-map-open"/.test(html),
      'the map hero carries a one-click map control');
    t.assert(/aria-label="Open the full map"/.test(html),
      'with an accessible name (it shows only an icon and the word Map)');
    const mapBtn = createMockElement('button', { 'data-tr-map-open': '' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-map-open]' ? mapBtn : null) },
      stopPropagation() {}
    });
    t.assert(panelMounts.length === 1 && panelMounts[0].id === 'map',
      'the press opens the map panel (got ' + JSON.stringify(panelMounts.map((m) => m.id)) + ')');
    t.assert(panelMounts[0].opts && panelMounts[0].opts.fullscreen === true && panelMounts[0].opts.push === true,
      'in the fullscreen modal, drilled in through the nav stack');
    t.assert(panelMounts[0].props && panelMounts[0].props.readOnly === true
      && Array.isArray(panelMounts[0].props.waypoints) && panelMounts[0].props.waypoints.length === 3,
      'read-only, with this trip\u2019s own stops');
    t.assert(panelMounts[0].props.routeName === 'Alpine Loop'
      && panelMounts[0].props.transportMode === 'walk',
      'and the route it belongs to (got ' + JSON.stringify([panelMounts[0].props.routeName, panelMounts[0].props.transportMode]) + ')');
    const posLine = slot.querySelector('.tr-progress-next').textContent;
    t.assert(posLine.indexOf('done') !== -1 && posLine.indexOf('left') !== -1,
      'one position line states km done and km left (got ' + posLine + ')');

    // The pause (user request 2026-11-21: the card "should also support the
    // take a break mode"): the other on-trail control, writing the ONE break
    // store the route pane footer and the dialer toggle.
    t.assert(html.indexOf('data-tr-break-toggle') !== -1, 'the card offers the pause too');
    const brkBtn = createMockElement('button', { 'data-tr-break-toggle': '' });
    const clickBreak = () => root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-break-toggle]' ? brkBtn : null) },
      stopPropagation() {}
    });
    const brkKey = ROUTE_DATA.routeId;
    const openBreak = () => g.WaypointCheckins.activeBreak(
      g.WaypointCheckins.loadBreaks(g.localStorage, brkKey), brkKey);
    clickBreak();
    t.assert(!!openBreak(), 'the press records the pause in the store');
    const brkCta = slot.querySelector('.tr-nextcta').innerHTML;
    t.assert(/data-tr-break-toggle[^>]*aria-pressed="true"/.test(brkCta)
      && brkCta.indexOf('End break') !== -1,
      'and the control states the running break');
    clickBreak();
    t.assert(!openBreak(), 'a second press ends it');

    // The confirmation's UNDO (user request 2026-11-21): the toast that
    // announces a check-in carries the store's own removal for that record.
    t.assert(toasts[0].opts && toasts[0].opts.action
      && typeof toasts[0].opts.action.onPress === 'function',
      'the check-in toast carries an Undo action');
    toasts[0].opts.action.onPress();
    t.assert(g.WaypointCheckins.loadCheckins(g.localStorage, ROUTE_DATA.routeId).length === 0,
      'and the undo removes the record it names');
    t.assert(slot.querySelector('.tr-nextcta').innerHTML.indexOf('data-tr-wp-idx="0"') !== -1,
      'the action goes back to the stop that was undone');
  });

  // A record from BEFORE this trip must not tick the card (user report
  // 2026-11-21: the action offered "Check in · Finish" while the route panel,
  // which applies the store's trip-start filter, stated 0/3 and pointed at the
  // Start). One store, one rule, so both surfaces name the same next stop.
  await tester.group('2b2. A pre-trip check-in does not tick the card', (t) => {
    const g = checkinGlobals(null);
    const routeKey = ROUTE_DATA.routeId;
    const startId = g.WaypointCheckins.waypointId(ROUTE_DATA.waypoints[0], 0);
    // The trip's own deploy stamp lives on the designer draft — the STORE's
    // trip-start rule reads it from there, so the fixture states it there too.
    const setTripStart = (ms) => g.localStorage.setItem(
      'td_shell_designer_draft', JSON.stringify({ routeId: routeKey, startedAt: ms }));
    // Yesterday's walk at the same trailhead: same bucket, same waypoint id.
    g.WaypointCheckins.saveCheckins(
      [{ wpId: startId, routeKey: routeKey, timestamp: 1000 }], g.localStorage);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active'
    });
    const mount = () => {
      const slot = createMockElement('div');
      slot.setAttribute('data-widget-state', 'expanded');
      sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
      return slot;
    };
    setTripStart(Date.now());
    const fresh = mount();
    t.assert(fresh.innerHTML.indexOf('data-tr-wp-idx="0"') !== -1,
      'the action still names the FIRST stop (got '
        + (fresh.innerHTML.match(/data-tr-wp-idx="(\d+)"/) || [])[0] + ')');
    t.assert(fresh.innerHTML.indexOf('data-tr-wp-idx="1"') === -1,
      'the previous trip\u2019s Start is not counted as this trip\u2019s arrival');
    t.assert(/tr-progress-pct">0%/.test(fresh.innerHTML),
      'and the progress line agrees: 0% (got '
        + (fresh.innerHTML.match(/tr-progress-pct">([^<]*)</) || [])[1] + ')');
    // ...and the press must still RECORD (user report 2026-11-21: the action
    // did nothing because the store refused it as "already checked in").
    const root = fresh.querySelector('.tr-widget-root');
    const btn = createMockElement('button', { 'data-tr-wp-idx': '0' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-checkin]' ? btn : null) },
      stopPropagation() {}
    });
    const recs = g.WaypointCheckins.loadCheckins(g.localStorage, routeKey);
    t.assert(recs.length === 2,
      'the press logs today\u2019s arrival beside yesterday\u2019s (got ' + recs.length + ')');
    const cta = fresh.querySelector('.tr-nextcta');
    t.assert(cta.innerHTML.indexOf('data-tr-wp-idx="1"') !== -1,
      'and the action advances to the next stop');

    // The same record AFTER the trip started is this trip's arrival, so the
    // action advances — the filter is a time rule, not a blanket refusal.
    g.WaypointCheckins.saveCheckins(
      [{ wpId: startId, routeKey: routeKey, timestamp: Date.now() }], g.localStorage);
    setTripStart(Date.now() - 3600000);
    const walked = mount();
    t.assert(walked.innerHTML.indexOf('data-tr-wp-idx="1"') !== -1,
      'a check-in recorded during this trip advances the action');
  });

  // The bar, the percentage and the line are ONE answer (user request
  // 2026-11-21): all three read the shared clock estimate, so a 25% walk cannot
  // show a 50% bar, and the timing line states time out + ETA instead of the plan.
  await tester.group('2c. On trail: the bar reads the position model', (t) => {
    const g = checkinGlobals(null);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      RouteUiHelpers: {
        routeProgressEstimate: function () { return { km: 3.1, isEstimate: true }; }
      }
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: Object.assign({}, ROUTE_DATA, { startedAt: Date.now() - 3600000 })
    });
    const html = slot.innerHTML;
    t.assert(/tr-progress-pct">~25%</.test(html),
      'the bar states the estimated share, hedged (got ' + (html.match(/tr-progress-pct">([^<]*)</) || [])[1] + ')');
    t.assert(/tr-progress-fill" style="width:25%"/.test(html), 'and the fill is the same share');
    t.assert(/~3[.,]1 km done/.test(html), 'the line beneath states the same distance');
    t.assert(/on trail/.test(html) && /ETA /.test(html),
      'the timing line states time out and a live ETA');
  });

  // The timeline's next-per-category rows ride the bar (user request
  // 2026-11-21): the same marks the Trip Dialer's bar renders, placed from the
  // same window owner and opened through the same seam, so the two bars put one
  // row at one minute. No window → no marks, never a guessed position.
  await tester.group('2e. The bar carries the timeline\u2019s next marks', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      WeatherHazards: {
        tripWindowFromDraft: () => ({ startMs: nowMs - 3600000, endMs: nowMs + 3600000 })
      },
      atTimelineUpcomingMarks: () => ([
        { at: nowMs, cat: 'plan', kind: 'return', label: 'Return trip' },
        { at: nowMs + 1000, cat: 'sun', kind: 'sunset', label: 'Sunset' }
      ])
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    t.assert(/class="tp-progress-marks"/.test(html), 'the bar hosts the timeline marks');
    t.assert(/data-tp-tl-kind="return"/.test(html) && /data-tp-tl-kind="sunset"/.test(html),
      'each mark carries the row it opens');
    t.assert(/aria-label="[^"]*Return trip[^"]*Open this row in the timeline"/.test(html),
      'and names the row in its own words');
    // MARKS ONE MINUTE APART DO NOT BECOME ONE MARK (user request 2026-12-11):
    // each keeps its own row, only its drawn spot is nudged to a hittable gap.
    const lefts = (html.match(/tp-progress-mark--[a-z]+(?: tp-progress-mark--soon)?" style="left:([\d.]+)%/g) || [])
      .map((s) => parseFloat((s.match(/left:([\d.]+)%/) || [])[1]));
    t.assert(lefts.length === 2 && Math.abs(lefts[0] - lefts[1]) >= 2.5,
      'two moments a minute apart are drawn apart, both still clickable (got ' + JSON.stringify(lefts) + ')');
    const bare = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atTimelineUpcomingMarks: () => ([{ at: nowMs, cat: 'plan', kind: 'return', label: 'Return trip' }])
    });
    const slot2 = createMockElement('div');
    slot2.setAttribute('data-widget-state', 'expanded');
    bare.sandbox.mountTripRouteWidget(slot2, { routeData: ROUTE_DATA });
    t.assert(slot2.innerHTML.indexOf('class="tp-progress-marks"') === -1,
      'no trip window → no marks');
    // THE LIVE CARD'S WINDOW (user report 2026-11-21: the card's bar had no
    // marks while the dialer's bar beside it marked intake, check-ins and the
    // rest). This card carries the route, not the forecast, so the forecast
    // seam is absent on a deployed trip — the Active Trip's own planned window
    // is the pair the dialer's bar marks against, and it must be honoured here
    // before any window can be declared missing.
    const planned = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atTripWindowEndInfo: () => ({ plannedStartMs: nowMs, plannedEndMs: nowMs + 7200000 }),
      atTimelineUpcomingMarks: () => ([
        { at: nowMs + 600000, cat: 'intake', kind: 'intakeAdvice', label: 'Drink 500 ml' }
      ])
    });
    const slot3 = createMockElement('div');
    slot3.setAttribute('data-widget-state', 'expanded');
    planned.sandbox.mountTripRouteWidget(slot3, { routeData: ROUTE_DATA });
    t.assert(/data-tp-tl-kind="intakeAdvice"/.test(slot3.innerHTML),
      'the Active Trip\u2019s planned window carries the marks when the forecast seam is absent');
    // THE LIVE CARD CARRIES THE ROUTE, NOT THE PLAN (user report 2026-11-21:
    // the card showed 0% and no marks while the dialer's bar, on the same
    // screen, marked planned start, sunrise, best start and intake). Its data
    // has no startDate, so the start must come from the trip draft exactly as
    // readTrailWindow reads it — not from the card's own payload.
    const draftOnly = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atReadRawTripDraft: () => ({
        startDate: new Date(nowMs - 3600000).toISOString(), durationDays: 1
      }),
      atTripWindowEndInfo: () => ({ plannedEndMs: nowMs + 3600000 }),
      atTimelineUpcomingMarks: () => ([
        { at: nowMs + 1800000, cat: 'sun', kind: 'sunset', label: 'Sunset' }
      ])
    });
    const slot4 = createMockElement('div');
    slot4.setAttribute('data-widget-state', 'expanded');
    draftOnly.sandbox.mountTripRouteWidget(slot4, { routeData: ROUTE_DATA });
    t.assert(/data-tp-tl-kind="sunset"/.test(slot4.innerHTML),
      'the trip draft\u2019s start carries the marks when the card carries route data only');
    t.assert(/of the trip window/.test(slot4.innerHTML),
      'and the bar measures that window rather than a dead route share');
  });

  // The bar measures the trip window until the first check-in (user request
  // 2026-11-21: "make it measure the trip window like the dialer's"). With no
  // records the stop share is 0 for the whole first leg, so the bar sat dead;
  // the window needs no GPS, and its caption says that is what it measures.
  // Once a stop is logged the walk is the honest measure again (group 2b).
  // WHERE YOU ARE, WHERE THE CLOCK IS, AND ONE STOP AHEAD (user request
  // 2026-12-11: "add the user's avatar so we can see where the user is at …
  // filled by elapsed time … make the markers better and more useful"). One
  // track states three things without one pretending to be another: the fill is
  // the walk (the share the bar's own value states), the clock is its own edge,
  // and the walker's marker sits at the end of what was actually walked.
  await tester.group('2e-b. The bar shows the walker, the clock edge and the stop ahead', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const routeKey = ROUTE_DATA.routeId;
    const startId = g.WaypointCheckins.waypointId(ROUTE_DATA.waypoints[0], 0);
    g.WaypointCheckins.saveCheckins(
      [{ wpId: startId, routeKey: routeKey, timestamp: nowMs - 600000 }], g.localStorage);
    g.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ routeId: routeKey, startedAt: nowMs - 900000 }));
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      WeatherHazards: {
        tripWindowFromDraft: () => ({ startMs: nowMs - 3600000, endMs: nowMs + 3600000 })
      }
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    const you = html.match(/class="tr-you tr-you--([a-z]+)" style="left:([\d.]+)%;"[^>]*aria-label="([^"]*)"/);
    t.assert(!!you, 'the walker has a marker on the bar');
    t.assert(you && /You are here \u00b7 (not started yet|\d+% walked)/.test(you[3]),
      'named for a screen reader with the share actually walked (got ' + (you ? you[3] : 'nothing') + ')');
    // The marker wears the same pace as the bar, so the face and the words can
    // never point different ways.
    const paceClass = (html.match(/atf-status-bar atf-status-bar--([a-z]+)/) || [])[1];
    t.assert(you && you[1] === paceClass,
      'and wearing the pace the bar states, never a colour on its own (got '
        + (you ? you[1] : 'nothing') + ' vs ' + paceClass + ')');
    // The two measures stay separate: the fill is the walk, the clock its own
    // edge, and the band between them is the drift a walker reads as "ahead".
    t.assert(/class="tr-progress-clock" style="left:[\d.]+%;"/.test(html),
      'elapsed time is drawn as its own edge rather than overwriting the fill');
    t.assert(/tr-progress-drift tr-progress-drift--[a-z]+" style="left:[\d.]+%;width:/.test(html),
      'and the gap between the walker and the clock is the drift band');
    t.assert(/aria-valuetext="[^"]*of the trip window elapsed/.test(html),
      'the clock share is in the bar\u2019s own value, so the edge is not shape alone (§5.2)');
    // ONE stop ahead is marked too, so the bar answers "where is the next stop
    // from me" and not only "where have I been".
    t.assert(/atf-status-bar-tick--todo/.test(html), 'the next stop ahead is marked');
    t.assert(/atf-status-bar-tick--next/.test(html), 'beside the one being walked to');
  });

  // ONE BAR PER TRAIL (user request 2026-12-11: the progress bar MOVED to the
  // Active Trip hero footer, left of the CTA). While that footer carries it the
  // card must not draw a second one; anywhere without the footer (the
  // dashboard) the card keeps its bar, or the walk would state no progress at
  // all.
  await tester.group('2e-c. The card stands down while the hero footer carries the bar', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const mountWith = (ownsBar) => {
      const { sandbox } = runSandbox({
        mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
        localStorage: g.localStorage,
        WaypointCheckins: g.WaypointCheckins,
        atDeriveTripState: () => 'active',
        atHeroProgressOwnsBar: () => ownsBar,
        WeatherHazards: {
          tripWindowFromDraft: () => ({ startMs: nowMs - 3600000, endMs: nowMs + 3600000 })
        }
      });
      const slot = createMockElement('div');
      slot.setAttribute('data-widget-state', 'expanded');
      sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
      return slot.innerHTML;
    };
    const footerOwns = mountWith(true);
    t.assert(footerOwns.indexOf('class="tr-progress"') === -1,
      'on the trail the footer is the ONE bar: the card draws no copy');
    t.assert(footerOwns.indexOf('class="tr-checkin"') !== -1,
      'but the card still states the action (only the bar stood down)');
    const cardOwns = mountWith(false);
    t.assert(cardOwns.indexOf('class="tr-progress"') !== -1,
      'without the footer (the dashboard) the card keeps its own bar');
  });

  await tester.group('2f. Before the first check-in the bar measures the trip window', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atTripWindowEndInfo: () => ({ plannedStartMs: nowMs - 1800000, plannedEndMs: nowMs + 1800000 })
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    const shownPct = (html.match(/tr-progress-pct">([^<]*)</) || [])[1];
    t.assert(shownPct === '50%', 'the bar reads the window share, not a dead 0% (got ' + shownPct + ')');
    t.assert(/style="width:50%"/.test(html), 'and the fill is that same share');
    t.assert(/of the trip window/.test(html), 'the caption names what the bar is measuring');
    // NO CHECK-IN IS NOT "ON SCHEDULE" (user request 2026-12-03). A schedule
    // claim needs a walk to compare against the clock; until one lands the card
    // says what it actually knows.
    t.assert(/no check-in yet/.test(html) && !/on schedule/.test(html),
      'and states that no walk has been recorded rather than claiming a schedule');
  });

  // PAST THE PLANNED FINISH IS DETECTED, NOT CLAMPED AWAY (user request
  // 2026-12-03: "detect if trip is behind schedule or even past the time", over
  // a bar that read "100% · 100% of the trip window · on schedule"). The share
  // is clamped at 100, so the overrun has to be stated in words — and the bar
  // wears the attention tint, with the same words in its aria value.
  await tester.group('2f-b. A window that has run out says how far past it is', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atTripWindowEndInfo: () => ({ plannedStartMs: nowMs - 7200000, plannedEndMs: nowMs - 3600000 })
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    const shownPct = (html.match(/tr-progress-pct">([^<]*)</) || [])[1];
    t.assert(shownPct === '100%', 'the share is capped at the window (got ' + shownPct + ')');
    t.assert(/past the planned finish/.test(html),
      'and the caption states how far past the finish the trip is (got '
      + ((html.match(/tr-progress-next atf-status-bar-lbl">([^<]*)</) || [])[1] || 'nothing') + ')');
    t.assert(/1 h past the planned finish/.test(html), 'the overrun is a span, not a bare word');
    t.assert(!/on schedule/.test(html), 'a finished window is never reported as on schedule');
    t.assert(/atf-status-bar--behind/.test(html), 'and the bar wears the attention tint, not the on-time one');
    t.assert(/aria-valuetext="[^"]*past the planned finish/.test(html),
      'the overrun is in the bar\u2019s own value, so it is not colour alone (§5.2)');
  });

  // User request 2026-11-18: before the trip starts the card states the PLAN
  // (departure, recommended start, length, pace, next check) instead of a live
  // progress bar. The briefing is the Active Trip's (one composer); the widget
  // only formats it.
  await tester.group('2a. Before start: the plan replaces the progress line', (t) => {
    const g = checkinGlobals(null);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins
    });
    sandbox.atComposePreStartBriefing = function () {
      return {
        beforeStart: true,
        plannedStartMs: Date.now() + 3600000,
        plannedReturnMs: Date.now() + 10800000,
        recommendedStartMs: Date.now() + 5400000,
        durationLabel: '2 days',
        paceKph: 4.5,
        paceLabel: '4.5 km/h · Hike',
        nextLabel: 'Gear pack confirmed',
        checksDone: 0,
        checksTotal: 3,
      };
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    const body = bodyMarkup(html);
    t.assert(body.indexOf('class="tr-plan"') !== -1, 'the pre-start card renders the plan block');
    t.assert(body.indexOf('class="tr-progress"') === -1, 'and no progress line before the trip starts');
    t.assert(body.indexOf('Planned departure') !== -1, 'planned departure is stated');
    t.assert(body.indexOf('Planned return') !== -1, 'planned return is stated (the card no longer repeats its timing line)');
    t.assert(body.indexOf('Recommended start') !== -1, 'the recommended start is stated when it differs');
    t.assert(body.indexOf('2 days') !== -1 && body.indexOf('4.5 km/h') !== -1,
      'duration and activity pace are stated');
    t.assert(body.indexOf('tr-timing') === -1, 'the old start/return line is not repeated beside the plan');
  });

  // User request 2026-12-04: the card keeps the MINIMUM (“before you go” lines
  // + four chips) and every line/chip is a door into the shared dialog that
  // carries the detail — route shape, step by step, elevation, stops, places
  // nearby. Nothing is invented: each section renders from the same data the
  // card read, and the figures come from the shared helpers.
  await tester.group('2a3. Before you go is a door to the briefing dialog', (t) => {
    const g = checkinGlobals(null);
    const modals = [];
    const chipIco = '<svg class="ul-ico-svg" viewBox="0 0 24 24"></svg>';
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      globalShowSharedModal: function (opts) { modals.push(opts); return null; },
      UL_ICONS: { svgRoute: chipIco, svgMountain: chipIco, svgPin: chipIco, svgCompass: chipIco },
      RouteUiHelpers: {
        computeRouteStats: function () {
          return { dist: 12.4, ascent: 640, descent: 120, duration: 14400, legs: [0, 5.1, 12.4] };
        },
        projectRouteSvg: function () {
          return { pathD: 'M10 10 L90 90', start: { x: 10, y: 10 }, end: { x: 90, y: 90 }, dots: [], empty: false };
        },
        routeStepsHtml: function () {
          return '<ol class="tr-brief-step-list"><li class="tr-brief-step-row">Turn left at the gate</li></ol>';
        },
        routeElevationProfile: function () {
          return { points: [{ elev: 900 }, { elev: 1240 }], distance: 12.4, min: 900, max: 1240, ascent: 340, descent: 0 };
        },
        routePoisNearby: function () {
          return [{ name: 'Spring', routeKm: 0.4, poi: { name: 'Spring' } }];
        }
      }
    });
    sandbox.atComposePreStartBriefing = function () {
      return {
        beforeStart: true,
        plannedStartMs: Date.now() + 3600000,
        plannedReturnMs: Date.now() + 10800000,
        durationLabel: '2 days',
        paceLabel: '4.5 km/h \u00b7 Hike',
        nextLabel: 'Gear pack confirmed',
        checksDone: 1,
        checksTotal: 3
      };
    };
    // The dialog names the checks still pending, not only the first one.
    sandbox.atLoadConfirmState = function () { return {}; };
    sandbox.atBuildTripChecks = function () {
      return [
        { key: 'k.weather', fb: 'Weather warnings to review', done: false },
        { key: 'k.gear', fb: 'Gear pack confirmed', done: true },
        { key: 'k.meals', fb: 'Meals to confirm \u00b7 {n} servings planned', done: false, vars: { n: 3 } }
      ];
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const body = bodyMarkup(slot.innerHTML);
    t.assert(body.indexOf('data-tr-plan-open="timing"') !== -1,
      'each plan line is a door to the briefing');
    t.assert(body.indexOf('class="tr-plan-cell"') !== -1,
      'and is a real button, not a div');
    t.assert(body.indexOf('class="tr-plan-grid"') !== -1,
      'the lines sit in a two-column grid, not six full-width rows (user direction 2026-12-04: less height)');
    t.assert(body.indexOf('tr-plan-row') === -1 && body.indexOf('tr-plan-go') === -1,
      'the full-width row and its per-row chevron are gone');
    t.assert(body.indexOf('class="tr-plan-sum"') !== -1,
      'the route figures keep ONE line where the two-tile strip used to sit');
    t.assert(body.indexOf('class="tr-stats"') === -1,
      'and the pre-departure card no longer spends a strip on them');
    ['map', 'elev', 'poi'].forEach(function (sec) {
      t.assert(body.indexOf('data-tr-plan-open="' + sec + '"') !== -1,
        'the ' + sec + ' chip is offered when it has content');
    });
    t.assert(body.indexOf('data-tr-plan-open="stops"') === -1,
      'the stops chip is hidden without step-by-step directions');

    const root = slot.querySelector('.tr-widget-root');
    const planBtn = createMockElement('button', { 'data-tr-plan-open': 'timing' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-plan-open]' ? planBtn : null) },
      stopPropagation() {}
    });
    t.assert(modals.length === 1, 'the press opens the shared modal (got ' + modals.length + ')');
    t.assert(modals[0] && modals[0].id === 'tr-trip-briefing',
      'under the briefing id (got ' + JSON.stringify(modals[0] && modals[0].id) + ')');
    const html = String((modals[0] && modals[0].bodyHtml) || '');
    t.assert(html.indexOf('Planned departure') !== -1 && html.indexOf('Timing') !== -1,
      'the dialog carries the plan lines');
    t.assert(html.indexOf('1 of 3 checks done') !== -1,
      'and how far through the checks the trip is');
    t.assert(html.indexOf('Weather warnings to review') !== -1,
      'a pending check is named (the card\u2019s Next row says only the first)');
    t.assert(html.indexOf('class="tr-brief-check-dot"') !== -1,
      'with the pending marker the checklist itself uses');
    t.assert(html.indexOf('Meals to confirm \u00b7 3 servings planned') !== -1,
      'and a check\u2019s own variables are interpolated, never printed as a raw {n} (got '
        + (html.match(/Meals[^<]*/) || ['nope'])[0] + ')');
    t.assert(html.indexOf('{n}') === -1, 'no unresolved placeholder reaches the dialog');
    t.assert(/\.tr-plan-val\{[^}]*font-size:10px/.test(widgetSrc),
      'the plan values keep ROW typography (they are figures, not headings)');
    t.assert(/\.tr-plan-lbl\{[^}]*font-size:8px/.test(widgetSrc),
      'with a smaller uppercase label above each value');
    t.assert(!/\.tr-plan-cell\{[^}]*font:inherit/.test(widgetSrc),
      'a `font: inherit` here reset the row size to the card\u2019s inherited size');
    t.assert(/\.tr-plan-grid\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(widgetSrc),
      'the grid is two columns, so six facts take three lines');
    t.assert(/\.tr-plan-cell--wide\{grid-column:1 \/ -1/.test(widgetSrc),
      'a sentence-valued fact spans the row instead of being ellipsized');
    t.assert(html.indexOf('class="tr-brief-line"') !== -1,
      'the route shape is drawn from the shared projection');
    t.assert(html.indexOf('Turn left at the gate') !== -1,
      'step by step reuses the shared step renderer');
    t.assert(html.indexOf('Ascent') !== -1 && html.indexOf('High point') !== -1
      && html.indexOf('Open the elevation profile') !== -1,
      'the profile states its own figures and offers its own dialog');
    t.assert(html.indexOf('Spring') !== -1 && html.indexOf('0.4 km from the route') !== -1,
      'a saved place states how far it sits from the line');
    t.assert(html.indexOf('Trailhead') !== -1 && html.indexOf('Summit Cabin') !== -1,
      'every stop is listed by name');
  });

  // TWO STOPS AT ONE POINT ARE NOT A LINE (user report with a screenshot of the
  // briefing dialog: the "Route shape" sketch drew a flat `M91 16 L91 16` for a
  // round trip whose start and return share a coordinate). The dialog says there
  // is no line to draw and keeps the map door.
  await tester.group('2a4. A route with no extent says so instead of drawing a dot', (t) => {
    const g = checkinGlobals(null);
    const modals = [];
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      globalShowSharedModal: function (opts) { modals.push(opts); return null; },
      UL_ICONS: {},
      RouteUiHelpers: {
        projectRouteSvg: function () {
          return { pathD: 'M91.00 16.00 L91.00 16.00', start: { x: 91, y: 16 }, end: { x: 91, y: 16 }, dots: [], empty: false };
        },
        computeRouteStats: function () {
          return { dist: 0, ascent: 0, descent: 0, duration: 0, legs: [0, 0] };
        }
      }
    });
    sandbox.atComposePreStartBriefing = function () {
      return { beforeStart: true, durationLabel: '2h', nextLabel: 'Weather warnings to review' };
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeId: 'r2', routeName: 'Loop', transportMode: 'run',
        waypoints: [
          { lat: 38.984, lon: -3.931, name: 'Start' },
          { lat: 38.984, lon: -3.931, name: 'Return' }
        ]
      }
    });
    const html = bodyMarkup(slot.innerHTML);
    t.assert(html.indexOf('data-tr-plan-open="map"') !== -1,
      'the route chip is still offered — the map door exists even with no line');
    const root = slot.querySelector('.tr-widget-root');
    const planBtn = createMockElement('button', { 'data-tr-plan-open': 'map' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-plan-open]' ? planBtn : null) },
      stopPropagation() {}
    });
    const body = String((modals[0] && modals[0].bodyHtml) || '');
    t.assert(body.indexOf('class="tr-brief-line"') === -1,
      'no degenerate path is drawn for two stops at one point');
    t.assert(body.indexOf('data-tr-brief-map') !== -1, 'the full map door is still there');
    t.assert(/one point/.test(body),
      'and the dialog says why the sketch is absent (got ' + body.slice(0, 160) + ')');
  });

  // User report: the card preview drew the CALCULATED line, but the briefing's
  // "Open the full map" opened the panel with only the stops, so the map joined
  // them with a straight chord. The door must hand the panel the same
  // routeFeature the preview read (the contract Active Trip and the full Trip
  // Route panel already use).
  await tester.group('2a5. The full map door opens the routed line, not a chord', (t) => {
    const g = checkinGlobals(null);
    const modals = [];
    const mounts = [];
    const doorHandlers = [];
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      globalCloseSharedModal: function () {},
      globalShowSharedModal: function (opts) {
        modals.push(opts);
        return {
          querySelector: function (sel) {
            if (sel !== '[data-tr-brief-map]') return null;
            return { addEventListener: function (ev, fn) { doorHandlers.push(fn); } };
          }
        };
      },
      globalRightInspector: {
        mountPanel: function (id, props, opts) { mounts.push({ id: id, props: props, opts: opts }); return true; }
      },
      UL_ICONS: {},
      RouteUiHelpers: {
        computeRouteStats: function () {
          return { dist: 12.4, ascent: 640, descent: 120, duration: 14400, legs: [0, 12.4] };
        },
        projectRouteSvg: function () {
          return { pathD: 'M10 10 L90 90', start: { x: 10, y: 10 }, end: { x: 90, y: 90 }, dots: [], empty: false };
        },
        routeStepsHtml: function () {
          return '<ol class="tr-brief-step-list"><li class="tr-brief-step-row">Turn left</li></ol>';
        }
      }
    });
    sandbox.atComposePreStartBriefing = function () {
      return { beforeStart: true, durationLabel: '2h', nextLabel: 'Weather warnings to review' };
    };
    const feature = {
      type: 'Feature',
      properties: { segments: [{ steps: [{ instruction: 'Turn left' }] }] },
      geometry: { type: 'LineString', coordinates: [[-3.931, 38.984], [-3.934, 38.986], [-3.938, 38.989]] }
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeId: 'r3', routeName: 'Ciudadreal → Miguelturra', transportMode: 'walk',
        waypoints: [
          { lat: 38.984, lon: -3.931, name: 'Start' },
          { lat: 38.989, lon: -3.938, name: 'End' }
        ],
        routeFeature: feature
      }
    });
    const root = slot.querySelector('.tr-widget-root');
    const planBtn = createMockElement('button', { 'data-tr-plan-open': 'map' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-plan-open]' ? planBtn : null) },
      stopPropagation() {}
    });
    t.assert(modals.length === 1 && doorHandlers.length === 1,
      'the briefing dialog wires its full-map door');
    doorHandlers[0]({ stopPropagation() {} });
    t.assert(mounts.length === 1, 'the door opens the shared map panel');
    const props = (mounts[0] && mounts[0].props) || {};
    t.assert(props.routeFeature === feature,
      'the panel is handed the ROUTED geometry the preview read — a stops-only mount draws a straight line');
    t.assert(props.readOnly === true && props.openTab === 'stops',
      'and it is still the read-only viewer, opened on the stops tab');
    // The map's on-route HUD reads check-ins by ROUTE KEY, so the door hands it
    // the card's own key — otherwise the HUD searched 'default' and every stop
    // read as still to do (user report).
    t.assert(props.routeKey === 'r3',
      'the map is told which check-in bucket this ride uses (got ' + props.routeKey + ')');
  });

  // User report 2026-12-12: "tapping here [the Stops chip] should show a dialog
  // with the step by step info". The chip is drawn only when the route HAS
  // steps, so its press must land on them — it used to open the stops list and
  // leave the directions one section above, where nobody looked.
  await tester.group('the Stops chip opens the dialog on the step-by-step list', (t) => {
    const g = checkinGlobals(null);
    const modals = [];
    const asked = [];
    const overlay = {
      querySelector: function (sel) {
        asked.push(sel);
        return sel === '#tr-brief-steps'
          ? { scrollIntoView: function () {}, focus: function () {} }
          : null;
      }
    };
    const { sandbox } = runSandbox({
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      globalShowSharedModal: function (opts) { modals.push(opts); return overlay; },
      UL_ICONS: { svgRoute: '<svg></svg>', svgMountain: '<svg></svg>', svgPin: '<svg></svg>', svgCompass: '<svg></svg>' },
      RouteUiHelpers: {
        computeRouteStats: function () {
          return { dist: 12.4, ascent: 640, descent: 120, duration: 14400, legs: [0, 12.4] };
        },
        routeSteps: function () {
          return [{ instruction: 'Turn left at the gate' }, { instruction: 'Follow the river' }];
        },
        routeStepsHtml: function () {
          return '<ol class="tr-brief-step-list"><li class="tr-brief-step-row">Turn left at the gate</li></ol>';
        },
        routeLinePoints: function () {
          return [{ lat: 40.1, lon: -3.1 }, { lat: 40.2, lon: -3.2 }];
        },
        routePoisNearby: function () { return []; }
      }
    });
    sandbox.atComposePreStartBriefing = function () {
      return { beforeStart: true, durationLabel: '2h' };
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeId: 'r4', routeName: 'Ciudad Real → Malagón', transportMode: 'walk',
        waypoints: [
          { lat: 40.1, lon: -3.1, name: 'Start' },
          { lat: 40.2, lon: -3.2, name: 'End' }
        ],
        routeFeature: {
          type: 'Feature',
          properties: { segments: [{ steps: [{ instruction: 'Turn left at the gate' }] }] },
          geometry: { type: 'LineString', coordinates: [[-3.1, 40.1], [-3.15, 40.15], [-3.2, 40.2]] }
        }
      }
    });
    const body = bodyMarkup(slot.innerHTML);
    t.assert(body.indexOf('data-tr-plan-open="stops"') !== -1,
      'the Stops chip is offered when the route has steps');
    const root = slot.querySelector('.tr-widget-root');
    const chip = createMockElement('button', { 'data-tr-plan-open': 'stops' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-plan-open]' ? chip : null) },
      stopPropagation() {}
    });
    t.assert(modals.length === 1, 'the press opens the briefing dialog (got ' + modals.length + ')');
    const html = String((modals[0] && modals[0].bodyHtml) || '');
    t.assert(html.indexOf('Step by step') !== -1 && html.indexOf('Turn left at the gate') !== -1,
      'the dialog carries the turn-by-turn list, not only the stops');
    t.assert(asked.indexOf('#tr-brief-steps') !== -1,
      'and it lands on the step-by-step section (asked for: ' + JSON.stringify(asked) + ')');
    t.assert(asked.indexOf('#tr-brief-stops') === -1,
      'not on the stops list below the directions');
  });

  // User report 2026-12-12: tapping the Elevation chip "should do the same as
  // tapping [the elevation sparkline]" — that door opens the interactive
  // profile (`ElevationProfile.openProfileDialog`), so the chip must land on
  // the same surface instead of the briefing.
  await tester.group('the Elevation chip opens the interactive profile, like the chart', (t) => {
    const g = checkinGlobals(null);
    const modals = [];
    const opened = [];
    const { sandbox } = runSandbox({
      localStorage: g.localStorage, WaypointCheckins: g.WaypointCheckins,
      globalShowSharedModal: function (opts) { modals.push(opts); return null; },
      ElevationProfile: {
        openProfileDialog: function (opts) { opened.push(opts); return true; }
      },
      UL_ICONS: { svgRoute: '<svg></svg>', svgMountain: '<svg></svg>', svgPin: '<svg></svg>', svgCompass: '<svg></svg>' },
      RouteUiHelpers: {
        computeRouteStats: function () {
          return { dist: 12.4, ascent: 640, descent: 120, duration: 14400, legs: [0, 12.4] };
        },
        routeElevationProfile: function () {
          return {
            points: [{ dist: 0, elev: 900 }, { dist: 6, elev: 1240 }, { dist: 12.4, elev: 980 }],
            distance: 12.4, min: 900, max: 1240, ascent: 340, descent: 260
          };
        },
        routeLinePoints: function () {
          return [{ lat: 40.1, lon: -3.1 }, { lat: 40.2, lon: -3.2 }];
        },
        routePoisNearby: function () { return []; }
      }
    });
    sandbox.atComposePreStartBriefing = function () {
      return { beforeStart: true, durationLabel: '2h' };
    };
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, {
      routeData: {
        routeId: 'r5', routeName: 'Alpine Loop', transportMode: 'walk', distance: 12.4,
        waypoints: [
          { lat: 40.1, lon: -3.1, name: 'Start' },
          { lat: 40.2, lon: -3.2, name: 'End' }
        ]
      }
    });
    const body = bodyMarkup(slot.innerHTML);
    t.assert(body.indexOf('data-tr-plan-open="elev"') !== -1,
      'the Elevation chip is offered when the route has a profile');
    const root = slot.querySelector('.tr-widget-root');
    const chip = createMockElement('button', { 'data-tr-plan-open': 'elev' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-plan-open]' ? chip : null) },
      stopPropagation() {}
    });
    t.assert(opened.length === 1,
      'the press opens the interactive profile (got ' + opened.length + ')');
    t.assert(opened[0] && Array.isArray(opened[0].pts) && opened[0].pts.length === 3,
      'with the route\u2019s own profile points');
    t.assert(opened[0] && opened[0].totalKm === 12.4 && opened[0].routeName === 'Alpine Loop',
      'and the route\u2019s distance and name');
    t.assert(modals.length === 0, 'and it does not open the briefing dialog instead');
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
    t.assert(statsIdx !== -1 && modeIdx > statsIdx && html.indexOf('class="tr-wp-row"') === -1,
      'the mode cell sits inside the strip, and no waypoint row follows it (read-only card)');
    // The cell shows the TRANSPORT MODE, so it says Mode (user question
    // 2026-12-04: "does it support directions?" — the tile read `Directions`
    // and never opened one, which is the lie the card no longer tells).
    t.assert(html.indexOf('>Mode</div>') !== -1,
      'the mode cell is labelled for what it shows (widget.tripRoute.mode)');
    t.assert(html.indexOf('>Directions</div>') === -1,
      'and no longer claims to be directions');
    // Unknown mode → cell omitted entirely (never a dead cell).
    const slot2 = createMockElement('div');
    sandbox.mountTripRouteWidget(slot2, { routeData: Object.assign({}, ROUTE_DATA, { transportMode: 'hoverboard' }) });
    t.assert(slot2.innerHTML.indexOf('class="tr-stat tr-stat--mode"') === -1,
      'unrecognized transport mode renders no cell (element omitted)');
  });

  // User report 2026-11-25: the on-trail card printed "Leg climb --" and
  // "Leg drop --" in a three-column grid — two placeholder tiles and a dead
  // third cell. `legAscent`/`legDescent` default to 0 per stop, so a route with
  // no elevation line reports 0 m of climb, and `_fmtElev` renders that as
  // "--". A dash is not a measurement.
  // "DOES IT SUPPORT DIRECTIONS?" (user question 2026-12-04). It did not: the
  // tile labelled `Directions` only echoed the transport mode, and the handoff
  // to a navigation app lived in the full widget's stop dialog. The on-trail
  // card now offers it beside the check-in, for the NEXT stop and with the
  // trip's own travel mode, and the briefing carries the same offer.
  await tester.group('10a2. The on-trail card offers its OWN step list, not a map app', (t) => {
    const g = checkinGlobals(null);
    const opens = [];
    const modals = [];
    const { sandbox } = runSandbox({
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      open: function (url) { opens.push({ url: url }); },
      globalShowSharedModal: function (opts) { modals.push(opts || {}); return createMockElement('div'); },
      RouteUiHelpers: {
        routeSteps: (r) => {
          const segs = (r && r.routeFeature && r.routeFeature.properties
            && r.routeFeature.properties.segments) || [];
          return segs.reduce((out, s) => out.concat((s && s.steps) || []), []);
        },
        routeStepsHtml: () => '<ol class="tr-brief-step-list"><li class="tr-brief-step-row">'
          + '<span class="tr-brief-step-instr">Head north on the trail</span></li></ol>'
      }
    });
    // NO CALCULATED ROUTE → NO DIRECTIONS (user request 2026-12-04: "if the
    // route doesn't have a calculated route or direction, don't show this CTA").
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: Object.assign({}, ROUTE_DATA, { transportMode: 'cycle' }) });
    t.assert(slot.innerHTML.indexOf('data-tr-dirs') === -1,
      'a route with no calculated steps offers no directions (it would open an empty list)');

    const routed = Object.assign({}, ROUTE_DATA, {
      transportMode: 'cycle',
      routeFeature: { properties: { segments: [{ steps: [
        { instruction: 'Head north on the trail', distance: 640 }
      ] }] } }
    });
    const slot2 = createMockElement('div');
    slot2.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot2, { routeData: routed });
    const body = bodyMarkup(slot2.innerHTML);
    t.assert(/data-tr-dirs/.test(body),
      'a calculated route offers the step-by-step list (got no [data-tr-dirs])');
    t.assert(/aria-label="Step-by-step directions to the next stop"/.test(body),
      'with an accessible name that says what it opens');
    t.assert(/class="tr-dirs"/.test(body) && !/class="tr-dirs"[^>]*>[^<]*<span class="tr-dirs-txt">Directions</.test(body),
      'the control is the 44px arrow, its label is for assistive tech only');
    const root = slot2.querySelector('.tr-widget-root');
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-dirs]' ? createMockElement('button') : null) },
      stopPropagation() {}
    });
    t.assert(opens.length === 0,
      'the press never leaves for a map app (got ' + JSON.stringify(opens) + ')');
    t.assert(modals.length === 1
      && String(modals[0].bodyHtml || '').indexOf('Head north on the trail') !== -1,
      'it opens OUR step list instead (got ' + JSON.stringify(modals.map((m) => m.id)) + ')');
  });

  await tester.group('10b. A leg with no measured elevation is not a strip of dashes', (t) => {
    const g = checkinGlobals(null);
    const { sandbox } = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active'
    });
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    // Read the BODY markup: a freshly rendered strip lives in the parsed DOM,
    // not in the stub's selector map until the in-place repaint writes it.
    const bodyBefore = bodyMarkup(slot.innerHTML);
    t.assert(bodyBefore.indexOf('>--<') === -1,
      'no placeholder tile in the strip at the start of the walk');
    t.assert(bodyBefore.indexOf('>Distance<') !== -1,
      'the route totals take the strip instead of the empty leg (got '
        + bodyBefore.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) + ')');

    // Record the start: the card is now on leg 1, which has a distance and a
    // duration but no elevation line — exactly two facts.
    const root = slot.querySelector('.tr-widget-root');
    const btn = createMockElement('button', { 'data-tr-wp-idx': '0' });
    root.trigger('click', {
      target: { closest: (sel) => (sel === '[data-tr-checkin]' ? btn : null) },
      stopPropagation() {}
    });
    const strip = slot.querySelector('.tr-stats');
    t.assert(strip.innerHTML.indexOf('>--<') === -1,
      'and the repainted leg states only what it measured');
    t.assert(strip.className.indexOf('tr-stats--2') !== -1,
      'two facts use two columns, not two cells of a three-column grid (got class="'
        + strip.className + '")');
  });

  await tester.group('10c. The timing line is styled by the stylesheet, not inline', (t) => {
    t.assert(!/class="tr-timing"[^>]*style=/.test(mjsSrc),
      'no inline timing typography (cascade leak + 9.5px legibility)');
    t.assert(/\.tr-timing\{[^}]*font-size:10px/.test(mjsSrc),
      'the timing line ships its own 10px rule');
    t.assert(/\.tr-stats--2\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/.test(mjsSrc),
      'the two-fact strip has a two-column rule');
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
  // The store announces every write (js/waypoint-checkins.mjs → saveCheckins),
  // and the widget re-marks in place instead of re-mounting (a re-mount would
  // tear down and re-boot Leaflet on every check-in).
  // The listener is registered ONCE per slot, so a re-mount (route switched in
  // the Routes panel / a refresh) must re-bind the route it reads — otherwise
  // the marks would be computed against the previous route's bucket forever.
  // ── The merged check-in action (user request 2026-09) ─────────────────
  // The Waypoint Check-In card is gone: THIS card owns the waypoint list AND
  // the check-in, so the action sits on the current waypoint's row and every
  // mark (row, pills, markers, popups) derives from the one check-in store.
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

  await tester.group('15b. Nearby saved places ride the route map as context pins', (t) => {
    const L = fakeLeaflet();
    const s = runSandbox({
      L: L,
      RouteUiHelpers: {
        routePoisNearby: function () {
          return [
            { poi: { lat: 40.15, lon: -3.15, name: 'Cedar Spring', pointType: 'water' }, routeKm: 0.4 },
            // A place that IS a stop must not get a second pin on the same point.
            { poi: { lat: 40.2, lon: -3.2, name: 'Canyon View' }, routeKm: 0 }
          ];
        }
      }
    });
    const slot = createMockElement('div');
    s.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const group = L._layerGroups[0];
    t.assert(!!group, 'the nearby places get their own layer group (bounds untouched)');
    t.assert(!!group && group._layers.length === 1,
      'one pin per saved place, the stop copy dropped (got ' + (group && group._layers.length) + ')');
    t.assert(!!group && group._layers[0]._icon.className === 'tr-poi-marker',
      'the pin reads as context, not a numbered route stop');
    // No shared rule loaded → no pins invented (a second distance rule would
    // disagree with the Nearby Trails list).
    const L2 = fakeLeaflet();
    const s2 = runSandbox({ L: L2 });
    s2.sandbox.mountTripRouteWidget(createMockElement('div'), { routeData: ROUTE_DATA });
    t.assert(L2._layerGroups.length === 0, 'without the shared rule no pins are invented');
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

  // User report 2026-11-17: a day trip's timing line read "Return: 18 Nov,
  // 08:30" — the stored schedule had been written with start + durationDays *
  // 24 h as the return. When the schedule's return IS that legacy arithmetic,
  // the card states the draft's canonical planned end (tdTripEndDate) instead
  // of repeating a value the designer's own range contradicts.
  await tester.group('16d. Planned return follows the canonical trip end', (t) => {
    const store = {};
    const ls = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    };
    const startIso = '2026-11-17T08:30';
    store['td_shell_designer_draft'] = JSON.stringify({
      startDate: startIso,
      durationDays: 1,
      itinerarySchedule: {
        // The user's case: a one-way day trip whose DESTINATION arrival was
        // written as start + 24 h — the card prints it as the planned return.
        stops: [
          { kind: 'start', plannedDepartureAt: startIso },
          { kind: 'destination', plannedArrivalAt: '2026-11-18T08:30' }
        ]
      }
    });
    const s = runSandbox({ localStorage: ls });
    const canonicalMs = new Date(2026, 10, 17, 17, 38, 0, 0).getTime();
    s.sandbox.window.tdTripEndDate = function () { return new Date(canonicalMs); };
    const slot = createMockElement('div');
    s.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const fmt = (ms) => new Date(ms).toLocaleString([], {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    t.assert(slot.innerHTML.indexOf('tr-timing') !== -1, 'the timing line renders');
    t.assert(slot.innerHTML.indexOf(fmt(canonicalMs)) !== -1,
      'the return states the canonical end (want ' + fmt(canonicalMs) + ')');
    t.assert(slot.innerHTML.indexOf(fmt(Date.parse('2026-11-18T08:30'))) === -1,
      'and not the legacy start + 24 h value');
  });

  // The same ONE-owner rule for a schedule that is stale for a reason other
  // than legacy arithmetic: this overnight plan's destination arrival was
  // 17 Nov 14:48 while the trip window ended 18 Nov 08:23 — the canonical end
  // wins there too, or the card and the Active Trip timeline disagree again.
  await tester.group('16e. Planned return owns the trip window, not a stale schedule', (t) => {
    const store = {};
    const ls = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    };
    store['td_shell_designer_draft'] = JSON.stringify({
      startDate: '2026-11-17T09:02',
      durationDays: 0.97,
      durationSource: 'overnight',
      itinerarySchedule: {
        stops: [
          { kind: 'start', plannedDepartureAt: '2026-11-17T09:02' },
          { kind: 'destination', plannedArrivalAt: '2026-11-17T14:48' }
        ]
      }
    });
    const s = runSandbox({ localStorage: ls });
    const canonicalMs = new Date(2026, 10, 18, 8, 23, 0, 0).getTime();
    s.sandbox.window.tdTripEndDate = function () { return new Date(canonicalMs); };
    const slot = createMockElement('div');
    s.sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const fmt = (ms) => new Date(ms).toLocaleString([], {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    t.assert(slot.innerHTML.indexOf('tr-timing') !== -1, 'the timing line renders');
    t.assert(slot.innerHTML.indexOf(fmt(canonicalMs)) !== -1,
      'the return states the canonical end (want ' + fmt(canonicalMs) + ')');
    t.assert(slot.innerHTML.indexOf(fmt(Date.parse('2026-11-17T14:48'))) === -1,
      'and not the stale destination arrival');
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
    function stage(seed, routeData) {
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
      sandbox.mountTripRouteWidget(slot, { routeData: routeData || ROUTE_DATA });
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

    // A LOOP has no geometry for its return leg (the router answers Start →
    // Finish), so the drawn line used to end at the finish and the "ahead"
    // half could never appear. The card closes the line back to the origin:
    // walked stays solid to the finish vertex, the return is dashed.
    const LOOP_DATA = {
      routeId: 'r-loop', name: 'Loop', transportMode: 'walk', distance: 20, duration: 7200,
      // GeoJSON order, like every real routeFeature: [lon, lat].
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [
        [-3.0, 40.0], [-3.1, 40.1], [-3.2, 40.2]
      ] } },
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Start' },
        { lat: 40.2, lon: -3.2, name: 'Finish' },
        { lat: 40.0, lon: -3.0, name: 'Return to start' }
      ]
    };
    const loop = stage([
      { wpId: 'wp-0', routeKey: 'r-loop', timestamp: 1000 },
      { wpId: 'wp-1', routeKey: 'r-loop', timestamp: 2000 }
    ], LOOP_DATA);
    const loopLine = loop.calls[0].latlngs;
    t.assert(loopLine.length === 4
      && loopLine[0][0] === loopLine[3][0] && loopLine[0][1] === loopLine[3][1],
      'the drawn line closes back to the origin, so the return leg exists on the map');
    t.assert(loop.calls[0].opts.coveredEndIndex === 2,
      'the split stops at the finish vertex — the return leg stays ahead (got '
        + loop.calls[0].opts.coveredEndIndex + ')');

    // The rule is shared with the Trip Route panel, in both point forms.
    const rhLoop = realHelpers();
    const closedLL = rhLoop.routeClosedLoopLatLngs(LOOP_DATA, [[40.0, -3.0], [40.2, -3.2]]);
    t.assert(closedLL.length === 3 && closedLL[2][0] === 40.0 && closedLL[2][1] === -3.0,
      'the shared rule closes a loop\u2019s drawn line on its origin');
    const closedPts = rhLoop.routeClosedLoopPoints(LOOP_DATA,
      [{ lat: 40.0, lon: -3.0 }, { lat: 40.2, lon: -3.2 }]);
    t.assert(closedPts.length === 3 && closedPts[2].lat === 40.0 && closedPts[2].lon === -3.0,
      'and answers the same for the { lat, lon } form the panel draws');
    const straight = rhLoop.routeClosedLoopLatLngs(
      { waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 40.1, lon: -3.1 }] },
      [[40.0, -3.0], [40.1, -3.1]]);
    t.assert(straight.length === 2, 'a route that is not a loop is left alone');
    // A calculated closed loop keeps its real return shape, not a chord.
    const withSeg = Object.assign({}, LOOP_DATA, {
      routeFeature: {
        type: 'Feature',
        geometry: LOOP_DATA.routeFeature.geometry,
        properties: { segments: [{ geometry: { type: 'LineString', coordinates: [
          [-3.2, 40.2], [-3.15, 40.1], [-3.0, 40.0]
        ] } }] }
      }
    });
    const segClosed = rhLoop.routeClosedLoopLatLngs(withSeg, [[40.0, -3.0], [40.2, -3.2]]);
    t.assert(segClosed.length === 4 && segClosed[3][0] === 40.0 && segClosed[3][1] === -3.0,
      'the return leg uses the route\u2019s own segment geometry when it has one (got '
        + JSON.stringify(segClosed) + ')');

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
    // The hero's accessible name is the MAP's (user request), not the panel's:
    // the label states where the target goes.
    t.assert(/widget\.tripRoute\.openMap/.test(widgetSrc),
      'the keyboard affordance takes its accessible name from an i18n key');
    // The earlier user request removed the open-full-MAP control; this opens a
    // different destination (the route panel), so those names stay retired.
    t.assert(!/tr-open-map/.test(widgetSrc) && !/openFullMap/.test(widgetSrc),
      'no re-added open-full-map button (earlier user request stands)');
    // The root must NOT become a button: its body holds real buttons, and
    // nesting them inside role="button" is invalid ARIA. The keyboard path
    // lives on the map hero, which contains no controls.
    t.assert(/var hero = slotEl\.querySelector\('\.tr-map-stack'\);[\s\S]{0,1600}?setAttribute\('role', 'button'\)/.test(widgetSrc),
      'the map hero carries role="button" (the valid focusable target)');
    t.assert(!/var root = slotEl\.querySelector\('\.tr-widget-root'\);[\s\S]{0,700}?setAttribute\('role', 'button'\)/.test(widgetSrc),
      'the card ROOT never takes role="button" (invalid with nested buttons)');

    // A target whose `closest` matches is interactive; the card background none.
    function target(kind) {
      return { closest: function (sel) { return (kind && String(sel).indexOf(kind) !== -1) ? this : null; } };
    }

    // ── Pointer: card background opens; a real control does not ──────────
    var opened = [];
    var maps = [];
    const s1 = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      globalOpenWidgetFullPanel: function (name) { opened.push(name); return true; },
      globalRightInspector: {
        mountPanel: function (id) { maps.push(id); return true; }
      }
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

    // ── Pointer + keyboard: the MAP HERO opens the full MAP ──────────────
    // User request: tapping the preview went to the Trip Route panel, so the
    // map itself took a second tap on that panel's own map control. The hero
    // IS the map, so it opens the map; the panel stays on the rest of the card.
    const hero = slot1.querySelector('.tr-map-stack');
    t.assert(hero.getAttribute('tabindex') === '0', 'the map hero is focusable');
    t.assert(hero.getAttribute('role') === 'button', 'the map hero is a button (no controls inside it)');
    t.assert(!!hero.getAttribute('aria-label'), 'the map hero has an accessible name');
    maps.length = 0; opened.length = 0;
    hero.trigger('click', { target: { closest: function () { return null; } }, stopPropagation() {} });
    t.assert(maps.length === 1 && maps[0] === 'map',
      'a tap on the map preview opens the FULL MAP directly');
    t.assert(opened.length === 0, 'and no longer the Trip Route panel behind it');
    maps.length = 0;
    hero.trigger('keydown', { key: 'Enter', preventDefault() {} });
    t.assert(maps.length === 1, 'Enter on the hero opens the full map');
    maps.length = 0;
    hero.trigger('keydown', { key: ' ', preventDefault() {} });
    t.assert(maps.length === 1, 'Space on the hero opens the full map');
    maps.length = 0;
    hero.trigger('keydown', { key: 'a' });
    t.assert(maps.length === 0, 'other keys are ignored');
    // Nothing to frame (no stops) → the panel stays the destination, so the
    // tap is never dead: the fallback lives in the same handler.
    t.assert(/if \(_openTripMapModal\(data\)\) return;[\s\S]{0,80}?_openTripRouteFullPanel\(\)/.test(widgetSrc),
      'a hero with nothing to frame falls back to the Trip Route panel');

    // ── THE SAME MAP THE FULL ROUTE PANEL OPENS (user report 2026-12-11:
    // "tapping here should open the same as tapping this") ─────────────
    // The full panel's map tap goes through `atOpenCanvasMapReadOnly`. The card's
    // preview must ask that seam FIRST, so one route's two maps cannot open two
    // different surfaces; the map panel stays the fallback for a host without it.
    let canvasCalls = 0;
    const canvasHeroG = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      globalRightInspector: { mountPanel: function () { maps.push('panel'); return true; } },
      __atCanvas: { querySelector: function () { return null; } },
      atOpenCanvasMapReadOnly: function () { canvasCalls++; return true; }
    });
    const canvasSlot = createMockElement('div');
    canvasSlot.setAttribute('data-widget-state', 'expanded');
    canvasHeroG.sandbox.mountTripRouteWidget(canvasSlot, { routeData: ROUTE_DATA });
    maps.length = 0;
    canvasSlot.querySelector('.tr-map-stack').trigger('click', { target: { closest: function () { return null; } }, stopPropagation() {} });
    t.assert(canvasCalls === 1,
      'the map preview opens the app\u2019s full read-only map, the same seam the full route panel\u2019s map uses (calls: ' + canvasCalls + ')');
    t.assert(maps.length === 0,
      'and not the map panel behind it (panels: ' + JSON.stringify(maps) + ')');

    // …and the panel IS the fallback when that seam refuses (no route, no host).
    maps.length = 0;
    const fallbackG = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      globalRightInspector: { mountPanel: function (id) { maps.push(id); return true; } },
      __atCanvas: { querySelector: function () { return null; } },
      atOpenCanvasMapReadOnly: function () { return false; }
    });
    const fallbackSlot = createMockElement('div');
    fallbackSlot.setAttribute('data-widget-state', 'expanded');
    fallbackG.sandbox.mountTripRouteWidget(fallbackSlot, { routeData: ROUTE_DATA });
    fallbackSlot.querySelector('.tr-map-stack').trigger('click', { target: { closest: function () { return null; } }, stopPropagation() {} });
    t.assert(maps.length === 1 && maps[0] === 'map',
      'a host without the canvas map still opens the map panel (got ' + JSON.stringify(maps) + ')');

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
  // A TRIP THAT WAS STARTED EARLY STATES ITS PROGRESS AT ONCE (user report
  // 2026-12-03: "we are missing the progress bar when we just start the trip.
  // only shows when we resume the trip"). The bar was hidden while the clock had
  // not reached the PLANNED start, so a step-off before that instant drew no
  // progress at all until the next mount — and a resume "fixed" it only because
  // the forecast window is often unavailable then.
  await tester.group('2f-c. A trip started early draws its progress immediately', (t) => {
    const g = checkinGlobals(null);
    const nowMs = Date.now();
    const live = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: g.localStorage,
      WaypointCheckins: g.WaypointCheckins,
      atDeriveTripState: () => 'active',
      atTripWindowEndInfo: () => ({ plannedStartMs: nowMs + 3600000, plannedEndMs: nowMs + 7200000 })
    });
    const liveSlot = createMockElement('div');
    liveSlot.setAttribute('data-widget-state', 'expanded');
    live.sandbox.mountTripRouteWidget(liveSlot, { routeData: ROUTE_DATA });
    const html = liveSlot.innerHTML;
    t.assert(/class="tr-progress"/.test(html),
      'a LIVE trip draws its progress bar even though its planned start is still ahead');
    t.assert(/tr-progress-pct">0%/.test(html),
      'at the stop share it actually holds (0%), not a clock that has not begun (got '
        + ((html.match(/tr-progress-pct">([^<]*)</) || [])[1] || 'nothing') + ')');
    t.assert(!/of the trip window/.test(html),
      'and it never claims a trip-window share for a window that has not opened');

    // …and a trip that has NOT started still withholds it, for the same window.
    const pre = runSandbox({
      mapLeaflet: { ensureLeaflet: () => Promise.resolve(), mapPreviewHtml: realMapPreviewHtml() },
      localStorage: checkinGlobals(null).localStorage,
      WaypointCheckins: checkinGlobals(null).WaypointCheckins,
      atDeriveTripState: () => 'pre-deploy',
      atTripWindowEndInfo: () => ({ plannedStartMs: nowMs + 3600000, plannedEndMs: nowMs + 7200000 })
    });
    const preSlot = createMockElement('div');
    preSlot.setAttribute('data-widget-state', 'expanded');
    pre.sandbox.mountTripRouteWidget(preSlot, { routeData: ROUTE_DATA });
    t.assert(preSlot.innerHTML.indexOf('class="tr-progress"') === -1,
      'a pre-departure trip keeps the bar hidden, so the fix is not "always draw it"');
  });

  process.exit(tester.report() ? 0 : 1);
})();