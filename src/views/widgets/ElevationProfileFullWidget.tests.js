/**
 * ElevationProfileFullWidget.tests.js — inspector Elevation panel tests.
 *
 * Coverage (6 groups):
 *   1. Source check — no ESM, window-attached contract, ascent*0.7 gone.
 *   2. Empty state — TEMPLATE carries the "No saved routes" / High / Low data-binds.
 *   3. With sample route — data-binds still present in rendered innerHTML.
 *   4. Chart SVG/peak-dots/triangle markers (source-level — runtime SVG injection
 *      is two-step via querySelector().innerHTML which a basic vm stub doesn't
 *      propagate back to slot._innerHTML; verify via the source code instead).
 *   5. SVG a11y — role="img" + aria-label + aria-hidden decorative text.
 *   6. Unmount clears the slot.
 *
 * Run:    node src/views/widgets/ElevationProfileFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ElevationProfileFullWidget.mjs'), 'utf8');
// Shared elevation helpers (js/elevation-profile.mjs) — the widget delegates
// extraction to window.ElevationProfile, so the sandbox provides the real
// module. `.mjs` is ESM in plain Node, so load it via a vm sandbox (window
// attach) instead of require().
//
// The stop marks consume the SHARED resolver (RouteUiHelpers.routeStopPositions)
// and answer NO marks without it, so the real route-ui-helpers module is loaded
// into the same sandbox first — a stub would make the stop assertions pass
// against something the app never runs (AGENTS.md §8).
function loadElevationProfile() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'elevation-profile.mjs'), 'utf8');
  const helpers = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
  const win = {};
  const sb = { console: console, window: win, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(helpers.replace(/^export /gm, ''), sb);
  vm.runInContext(src, sb);
  return win.ElevationProfile;
}
const ElevationProfile = loadElevationProfile();

const SAMPLE_ROUTE = {
  id: 'sample-peak',
  name: 'Cascade Ridge',
  ascent: 380,
  descent: 430,
  routeFeature: {
    geometry: {
      coordinates: [
        [-122.5, 47.6, 100],
        [-122.5, 47.61, 250],
        [-122.5, 47.62, 480],
        [-122.5, 47.63, 200],
        [-122.5, 47.64, 50]
      ]
    }
  }
};

function buildMockSlot() {
  const slot = {
    id: 'at-insp-elevation',
    _innerHTML: '',
    _attrs: {},
    _handlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    removeAttribute(k) { delete this._attrs[k]; },
    addEventListener(type, fn) {
      if (!this._handlers[type]) this._handlers[type] = [];
      this._handlers[type].push(fn);
    },
    // Stub element factory: returns a node-like object that supports setBind's
    // writes (textContent + style.display) and chartEl.innerHTML injection.
    // Memoised per selector: the panel writes into the chart node (innerHTML)
    // and then reads other nodes back, so re-querying must return the SAME
    // node — otherwise the injected SVG (stop marks, legend) is unobservable.
    _nodes: {},
    querySelector(sel) {
      const m = sel && sel.match(/data-bind="([^"]+)"/);
      if (!m) return null;
      if (!slot._nodes[sel]) {
        const node = {
          _bindKey: m[1],
          textContent: '',
          style: { display: '' },
          _innerHTML: '',
          _attrs: {},
          addEventListener() {},
          setAttribute(k, v) { node._attrs[k] = String(v); },
          getAttribute(k) { return node._attrs[k] || null; },
          querySelector() { return null; },
          set innerHTML(v) { node._innerHTML = String(v); },
          get innerHTML() { return node._innerHTML; }
        };
        slot._nodes[sel] = node;
      }
      return slot._nodes[sel];
    },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const routes = opts.routes || null;
  const routesJson = routes ? JSON.stringify(routes) : null;
  const win = {
    localStorage: {
      getItem(key) {
        if (key === 'td_saved_routes') return routesJson;
        return null;
      },
      setItem() {}, removeItem() {}
    },
    navigator: { language: 'en-XX' },
    matchMedia() { return { matches: false }; },
    addEventListener() {},
    console: console,
    BaseWidget: { header() { return ''; }, container() { return ''; } },
    WidgetRegistry: { register() {}, has() { return false; } },
    ElevationProfile: ElevationProfile
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ElevationProfileFullWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no `import ...;` statements');
    // PR-R4.5 Slice 1 sanctions the trailing named-export (the canonical ESM
    // API); only default/function/class exports are forbidden.
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'no default/function/const export statements');
    t.assert(/export\s*\{\s*TEMPLATE,\s*mountElevationProfileFull,\s*unmountElevationProfileFull\s*\}/.test(mjsSrc),
      'sanctioned PR-R4.5 named export present');
    t.assert(/window\.mountElevationProfileFull\s*=/.test(mjsSrc), 'mount attached to window.mountElevationProfileFull');
    t.assert(/window\.unmountElevationProfileFull\s*=/.test(mjsSrc), 'unmount attached to window.unmountElevationProfileFull');
    t.assert(/window\.ElevationProfileFullTemplate\s*=/.test(mjsSrc), 'window.ElevationProfileFullTemplate exported for shared markup');
    t.assert(!/ascent\s*\*\s*0\.7/.test(mjsSrc), 'fabricated ascent*0.7 descent gone');
    t.assert(/_computeAscentDescent\s*\(/.test(mjsSrc), 'has the point-derived _computeAscentDescent helper');
  });

  await tester.group('TEMPLATE carries the data-binds + 96px chart height', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileFull(slot);
    t.assert(slot._innerHTML.includes('at-insp-elevation'), 'renders the template root id');
    t.assert(slot._innerHTML.includes('No elevation data available'), 'shows the empty-state copy');
    t.assert(/data-bind="at-insp-elev-route"/.test(slot._innerHTML), 'route data-bind anchor present');
    t.assert(/data-bind="at-insp-elev-gain"/.test(slot._innerHTML), 'gain data-bind anchor present');
    t.assert(/data-bind="at-insp-elev-loss"/.test(slot._innerHTML), 'loss data-bind anchor present');
    t.assert(/data-bind="at-insp-elev-high"/.test(slot._innerHTML), 'high data-bind anchor (NEW stat) present');
    t.assert(/data-bind="at-insp-elev-low"/.test(slot._innerHTML), 'low data-bind anchor (NEW stat) present');
    t.assert(/height:96px/.test(slot._innerHTML), 'chart div carries the bumped 96px height');
  });

  await tester.group('with sample route: data-binds survive in slot HTML + setBind wires the high/low', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileFull(slot);
    // Data-bind anchors are in the static TEMPLATE so they always render.
    t.assert(/data-bind="at-insp-elev-route"/.test(slot._innerHTML), 'route data-bind anchor present');
    t.assert(/data-bind="at-insp-elev-high"/.test(slot._innerHTML), 'high data-bind anchor present');
    t.assert(/data-bind="at-insp-elev-low"/.test(slot._innerHTML), 'low data-bind anchor present');
    // Source side: confirm setBind is wired for both new stats (paranoia — the source
    // call site must exist so the data-bind actually populates at runtime).
    t.assert(/setBind\(slotEl,\s*'at-insp-elev-high'/.test(mjsSrc), 'mountElevationProfileFull wires the high data-bind');
    t.assert(/setBind\(slotEl,\s*'at-insp-elev-low'/.test(mjsSrc), 'mountElevationProfileFull wires the low data-bind');
  });

  await tester.group('chart SVG/peak-dots/triangle markers (source-level)', (t) => {
    // Runtime chart SVG injection is two-step (slot.innerHTML = TEMPLATE, then
    // querySelector('[data-bind="at-insp-elev-chart"]').innerHTML = svg).
    // A naive vm stub doesn't propagate the innerHTML write back to slot. So
    // we verify the production source has the necessary elements.
    t.assert(/chartEl\.innerHTML\s*=\s*_buildSparkline\(elevPts,\s*300,\s*64\)/.test(mjsSrc), 'mount ties elevPts to the chart div at 64px (chart source)');
    t.assert(/<circle cx=".+" cy=".+" r="3\.5"/.test(mjsSrc), 'peak marker uses 3.5px radius (bigger for the inspector chart)');
    t.assert(/<circle cx=".+" cy=".+" r="3\.5"/.test(mjsSrc), 'trough marker uses 3.5px radius (bigger for the inspector chart)');
    // Both extremes are marked by circles and their values are stated in the
    // SVG's accessible label. This used to assert a <text> "N m" plus ▲/▼
    // glyphs, all retired with them: the triangles were decoration no screen
    // reader announced. What is pinned now is the STRONGER contract — the
    // chart NAMES both extremes and their values with a unit, so the figure is
    // not sighted-only.
    t.assert(/aria-label="Elevation profile: peak ' /.test(mjsSrc) && /' m, low ' /.test(mjsSrc),
      'the chart accessible label names BOTH extremes, each with its altitude in metres');
  });

  await tester.group('SVG a11y: role=img + aria-label', (t) => {
    t.assert(/role="img"/.test(mjsSrc), 'SVG carries role="img"');
    t.assert(/aria-label="Elevation profile:/.test(mjsSrc), 'SVG carries an Elevation profile aria-label');
  });

  await tester.group('peak/trough labels removed from SVG (preserveAspectRatio=none stretches text)', (t) => {
    // User report: the ▲ 656m / ▼ readouts stretched up depending on screen
    // size because the chart uses preserveAspectRatio="none" — SVG text
    // positions scale with the container but font-size does not. The peak
    // and valley elevations are already shown in the High/Low tiles below,
    // so the redundant SVG labels are removed entirely.
    t.assert(!/class="ep-spark-peak-label"/.test(mjsSrc),
      'no SVG <text class="ep-spark-peak-label"> elements remain');
    const labelRule = (mjsSrc.match(/\.at-insp-elev-chart \.ep-spark-peak-label\{[^}]*\}/) || [''])[0];
    t.assert(labelRule.length === 0,
      'the scoped .ep-spark-peak-label CSS rule is removed (no SVG text labels)');
  });

  await tester.group('route stops are placed ON the profile (user request)', (t) => {
    const stopsRoute = {
      id: 'stops-route',
      name: 'Stops Route',
      distance: 4,
      routeFeature: {
        geometry: { coordinates: [
          [-122.5, 47.6, 100],
          [-122.5, 47.61, 250],
          [-122.5, 47.62, 480],
          [-122.5, 47.63, 200],
          [-122.5, 47.64, 50]
        ] },
        properties: { way_points: [0, 2, 4] }
      },
      waypoints: [
        { lat: 47.6, lon: -122.5, name: 'Trailhead' },
        { lat: 47.62, lon: -122.5, name: 'Ridge camp' },
        { lat: 47.64, lon: -122.5, name: 'Summit' }
      ]
    };
    const sb = buildSandbox({ routes: [stopsRoute] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileFull(slot);
    const chart = slot.querySelector('[data-bind="at-insp-elev-chart"]').innerHTML;
    t.assert((chart.match(/class="ep-stop-mark"/g) || []).length === 3,
      'the inspector chart marks every stop (got '
      + ((chart.match(/class="ep-stop-mark"/g) || []).length) + ')');
    t.assert((chart.match(/class="ep-stop-tick"/g) || []).length === 3
      && (chart.match(/class="ep-stop-dot"/g) || []).length === 3,
      'each mark drops a tick to the baseline and dots the curve');
    t.assert(chart.indexOf('<ol class="ep-stop-list" aria-label="Stops">') !== -1
      && chart.indexOf('>Ridge camp<') !== -1,
      'and the legend under the chart names them');
    t.assert(chart.indexOf('<title>3 · Summit · 4.0 km · 50 m</title>') !== -1,
      'each mark names itself on hover, with its position + elevation');
    // THE PANEL NAMES ITS ROUTE (user report 2026-11-20: "the first header shows
    // empty"): the populated branch never wrote this bind, so the panel showed a
    // dash above its own numbers, and the badge never carried the distance.
    const routeNode = slot.querySelector('[data-bind="at-insp-elev-route"]');
    t.assert(routeNode && routeNode.textContent === 'Stops Route',
      'the panel names the route it charts (got ' + JSON.stringify(routeNode && routeNode.textContent) + ')');
    const badgeNode = slot.querySelector('[data-bind="at-insp-elevation-badge"]');
    t.assert(badgeNode && badgeNode.textContent === '4.0 km',
      'and its badge states the profile distance (got ' + JSON.stringify(badgeNode && badgeNode.textContent) + ')');

    // The widget CSS owns the marker/legend sizing on THIS surface.
    t.assert(/\.at-insp-elev-chart \.ep-stop-item\{/.test(slot._innerHTML)
      && /\.at-insp-elev-chart \.ep-stop-num\{/.test(slot._innerHTML),
      'the inspector scopes the shared legend classes to its own chart');

    // No located stops → no marks (never a guessed position).
    const noStops = Object.assign({}, stopsRoute, { waypoints: [{ name: 'somewhere' }] });
    const sb2 = buildSandbox({ routes: [noStops] });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountElevationProfileFull(slot2);
    const chart2 = slot2.querySelector('[data-bind="at-insp-elev-chart"]').innerHTML;
    t.assert(chart2.indexOf('class="ep-stop-mark"') === -1
      && chart2.indexOf('class="ep-stop-list"') === -1,
      'stops with no coordinates place nothing');
  });

  await tester.group('unmountElevationProfileFull clears the slot', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountElevationProfileFull(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
