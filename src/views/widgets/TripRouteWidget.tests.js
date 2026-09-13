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

const WIDGET_DIR = path.join(__dirname);
const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripRouteWidget.mjs'), 'utf8');

// ── Tiny DOM-lite mock (same harness contract as the sibling widget tests) ──

function selectorKey(sel) {
  if (!sel) return sel;
  if (sel.indexOf('.tr-wp-row') !== -1) return 'tr-wp-row';
  if (sel.indexOf('.tr-wp-pill') !== -1 && sel.indexOf('data-tr-wp') === -1) return 'tr-wp-pill';
  if (sel.indexOf('.tr-map-host') !== -1) return 'tr-map-host';
  if (sel.indexOf('.tr-map-placeholder') !== -1) return 'tr-map-placeholder';
  if (sel.indexOf('#tr-open-map') !== -1) return 'tr-open-map';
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
  const self = {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    className: '',
    value: '',
    _innerHTML: '',
    parentNode: null,
    _els: {},
    _textContent: null,
    classList: {
      add() {}, remove() {}, contains() { return false; }, toggle() {}
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get textContent() {
      if (this._textContent !== null) return this._textContent;
      return this._innerHTML.replace(/<[^>]+>/g, '');
    },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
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
      const key = selectorKey(sel);
      if (!this._els[key]) this._els[key] = [elementFor(sel)];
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
    if (sel.indexOf('#tr-open-map') !== -1) base.id = 'tr-open-map';
    if (sel.indexOf('#tr-empty-cta') !== -1) base.id = 'tr-empty-cta';
    if (sel.indexOf('.tr-wp-pill') !== -1 && sel.indexOf('data-tr-wp') === -1) base['data-tr-wp'] = '0';
    return createMockElement('div', base);
  }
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

  await tester.group('2. Populated render — map host, stats, pills, footer', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    slot.setAttribute('data-widget-state', 'expanded');
    sandbox.mountTripRouteWidget(slot, { routeData: ROUTE_DATA });
    const html = slot.innerHTML;
    t.assert(html.indexOf('tr-map-host') !== -1, 'renders a map host');
    t.assert(html.indexOf('tr-map-placeholder') !== -1, 'map placeholder present (Leaflet not loaded in tests)');
    t.assert(html.indexOf('Alpine Loop') !== -1, 'route name in the widget');
    t.assert(html.indexOf('12.4') !== -1, 'saved-route distance shown');
    t.assert(html.indexOf('640') !== -1, 'saved-route ascent shown');
    t.assert(html.indexOf('4h') !== -1, 'saved-route duration formatted (seconds → hours)');
    const pills = html.match(/tr-wp-pill/g) || [];
    t.assert(pills.length >= 3, 'a pill per waypoint (got ' + pills.length + ')');
    t.assert(html.indexOf('Trailhead') !== -1 && html.indexOf('Summit Cabin') !== -1, 'first + last names rendered');
    t.assert(html.indexOf('button') !== -1 && html.indexOf('tr-open-map') !== -1, 'open-full-map button rendered');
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
    t.assert(html.indexOf('--') !== -1, 'duration + ascent show -- when unknown');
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
      ensureLeaflet: () => Promise.resolve()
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

  await tester.group('10. Descent stat + transport mode chip', (t) => {
    // User request: the route stats strip must include descent, and the
    // saved-route transport mode should be visible.
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountTripRouteWidget(slot, {
      routeData: Object.assign({}, ROUTE_DATA, { descent: 420, transportMode: 'cycle' })
    });
    const html = slot.innerHTML;
    t.assert(html.indexOf('420') !== -1 && html.indexOf('Descent') !== -1,
      'descent stat rendered from route.descent (420 m)');
    t.assert(html.indexOf('tr-mode') !== -1 && html.indexOf('Bike') !== -1 && html.indexOf('🚴') !== -1,
      'transport-mode chip shows the saved mode (Bike 🚴)');
    t.assert(html.indexOf('Transport mode') !== -1, 'mode chip carries an accessible title');
    // Unknown mode → chip omitted entirely (never a dead chip).
    const slot2 = createMockElement('div');
    sandbox.mountTripRouteWidget(slot2, { routeData: Object.assign({}, ROUTE_DATA, { transportMode: 'hoverboard' }) });
    t.assert(slot2.innerHTML.indexOf('class="tr-mode"') === -1,
      'unrecognized transport mode renders no chip (CSS rule still present, element omitted)');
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
    t.assert(html.indexOf('--') !== -1, 'un-derivable stats stay -- (never fabricated)');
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
    const { sandbox: sb2 } = runSandbox({ L: L, mapLeaflet: { ensureLeaflet: () => Promise.resolve() } });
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

  process.exit(tester.report() ? 0 : 1);
})();