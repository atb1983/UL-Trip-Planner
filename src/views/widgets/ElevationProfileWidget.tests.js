/**
 * ElevationProfileWidget.tests.js — dashboard "Elevation" sparkline tests.
 *
 * Coverage (6 groups):
 *   1. Source check — no ESM, window-attached contract, ascent*0.7 fabrication gone.
 *   2. Empty state — no routes → "No saved routes" copy in slot.
 *   3. With sample route — peak/trough dots + altitude labels rendered.
 *   4. Ascent/descent auto-computed when route.ascent missing (fabrication guard).
 *   5. CSS prefers-reduced-motion keeps the chart line visible (source-level).
 *   6. Collapsed mini UI — preview row + the CSS that shows it.
 *   7. Unmount clears the slot.
 *
 * Run:    node src/views/widgets/ElevationProfileWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ElevationProfileWidget.mjs'), 'utf8');
// Shared elevation helpers (js/elevation-profile.mjs) — the widget delegates
// extraction to window.ElevationProfile, so the sandbox provides the real
// module. `.mjs` is ESM in plain Node, so load it via a vm sandbox (window
// attach) instead of require().
//
// The stop marks consume the SHARED resolver (RouteUiHelpers.routeStopPositions)
// and answer NO marks without it, so the real route-ui-helpers module is loaded
// into the same sandbox first. A stub here would make every stop assertion pass
// against something the app never runs — the trap AGENTS.md §8 records for any
// vm harness that loads a consumer of a window bridge.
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

// Sample route: 100 → 250 → 480 (peak) → 200 → 50 (trough) on a 300x48 chart.
// Total ascent = 380m, descent = 430m — auto-derived from elevation points.
const SAMPLE_ROUTE = {
  id: 'sample-peak',
  name: 'Alpine Loop',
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
    id: 'slot-elevation',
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
    querySelector(sel) {
      // The chart door is the one element this widget binds a handler to.
      if (sel === '.ep-chart--door' && this._innerHTML.indexOf('ep-chart--door') !== -1) {
        if (!this._door) {
          this._door = {
            _handlers: {},
            addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); },
            getAttribute() { return null; },
          };
        }
        return this._door;
      }
      return null;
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
    BaseWidget: {
      header: function (emoji, title, meta, o2) {
        return '<div class="w-h" id="' + ((o2 && o2.titleId) || '') + '">' +
          '<span class="w-emoji">' + emoji + '</span>' +
          '<span class="w-title">' + title + '</span></div>';
      },
      container: function (body, extraClass, cOpts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '"' +
          (cOpts && cOpts.labelledBy ? ' aria-labelledby="' + cOpts.labelledBy + '"' : '') +
          '>' + body + '</div>';
      }
    },
    WidgetRegistry: { register() {}, has() { return false; } },
    ElevationProfile: ElevationProfile
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ElevationProfileWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc), 'no `export ...` statements');
    t.assert(/window\.mountElevationProfileWidget\s*=/.test(mjsSrc), 'mount attached to window.mountElevationProfileWidget');
    t.assert(/window\.unmountElevationProfileWidget\s*=/.test(mjsSrc), 'unmount attached to window.unmountElevationProfileWidget');
    t.assert(/elevation-profile-widget/.test(mjsSrc), 'container class elevation-profile-widget present');
    t.assert(!/ascent\s*\*\s*0\.7/.test(mjsSrc), 'fabricated ascent*0.7 descent gone');
    t.assert(/_computeAscentDescent\s*\(/.test(mjsSrc), 'has the point-derived _computeAscentDescent helper');
  });

  await tester.group('mount with no routes shows the empty state', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(slot._innerHTML.includes('elevation-profile-widget'), 'renders the widget container');
    t.assert(/No saved routes/.test(slot._innerHTML), 'shows the "No saved routes" empty copy');
    t.assert(/Save a route/.test(slot._innerHTML), 'shows the "Save a route to see elevation" hint');
    t.assert(!/<circle cx=/.test(slot._innerHTML), 'no SVG peak/trough dots in empty state');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper AND carry the widget-mini-preview class (the bare
    // .ep-mini-preview class alone wasn't matched by the mini CSS, so the
    // empty card went blank when collapsed).
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="ep-root"'),
      'empty state ships a collapsed preview as a direct child of .widget (blank-mini regression)');
  });

  await tester.group('mount with sample route renders peak + trough dots + altitude labels', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(slot._innerHTML.includes('ep-chart'), 'renders the chart container');
    t.assert(/ep-mini-name">Alpine Loop</.test(slot._innerHTML),
      'the collapsed preview still names the route');
    t.assert(!/class="ep-route"/.test(slot._innerHTML),
      'the expanded card does not repeat the route name in an .ep-route title (user request 2026-11-24)');
    const circleCount = (slot._innerHTML.match(/<circle cx=/g) || []).length;
    t.assert(circleCount === 2, 'renders exactly 2 SVG circles (peak + trough) -- got ' + circleCount);
    t.assert(slot._innerHTML.includes('480'), 'peak altitude 480 appears in rendered HTML');
    // The two extremes are marked by the circles asserted above, and their
    // values are stated in the SVG's accessible label. This used to assert a
    // <text> reading "50m" plus ▲/▼ glyphs — both retired: the triangles were
    // decoration no screen reader announced, and the label carries the numbers
    // WITH their unit instead. So the assertion is now the contract that
    // actually matters (both extremes, named, with units) rather than a glyph
    // that happened to sit next to them.
    t.assert(/peak 480 m/.test(slot._innerHTML) && /low 50 m/.test(slot._innerHTML),
      'the accessible label states BOTH extremes with their altitude'
      + ' (peak 480 m, low 50 m)');
    t.assert(/\+380\b/.test(slot._innerHTML), 'persisted ascent 380 reaches the rendered HTML');
    t.assert(/-430\b/.test(slot._innerHTML), 'persisted descent 430 reaches the rendered HTML');
  });

  await tester.group('a chartless route renders no empty route row', (t) => {
    const flat = { id: 'flat-route', name: 'Flat Loop' };
    const sb = buildSandbox({ routes: [flat] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(slot._innerHTML.includes('No elevation data'), 'the chartless state still says so');
    // Match the MARKUP, not the stylesheet: the widget ships its CSS in a
    // <style> block, so a bare /ep-route-row/ also hits the rule itself.
    t.assert(!/<div class="ep-route-row">/.test(slot._innerHTML),
      'and the row that held the hidden title leaves with the chip it existed for');
  });

  await tester.group('ascent*0.7 fabrication gone (computes from points when ascent missing)', (t) => {
    const derived = {
      id: 'derived',
      name: 'Derived',
      routeFeature: SAMPLE_ROUTE.routeFeature  // ascent + descent omitted on purpose
    };
    const sb = buildSandbox({ routes: [derived] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(/\+380\b/.test(slot._innerHTML), 'auto-computed ascent ~380 reaches rendered HTML');
    t.assert(/-430\b/.test(slot._innerHTML), 'auto-computed descent ~430 reaches rendered HTML');
  });

  await tester.group('compact stat tiles: Gain / Descent only', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(/ep-tile--gain/.test(slot._innerHTML), 'gain tile present');
    t.assert(/ep-tile--loss/.test(slot._innerHTML), 'descent tile present');
    // The card was trimmed to the plain reading (user request 2026-11-20): the
    // route row's peak chip already states the high, and the low was a fourth
    // box restating the chart's own trough. Two tiles, the two totals a hiker
    // packs against.
    t.assert(!/ep-tile--high|ep-tile--low/.test(slot._innerHTML),
      'no High/Low tiles on the compact card');
    t.assert(slot._innerHTML.indexOf('>Low<') === -1, 'and no Low label');
    t.assert(/\+380\b/.test(slot._innerHTML) && /-430\b/.test(slot._innerHTML),
      'the two remaining tiles state the gain and the descent');
    t.assert(/ep-peak-chip[^>]*>▲ 480 m</.test(slot._innerHTML),
      'the peak is stated once, on the route row');
  });

  await tester.group('collapsed mini UI: the preview renders and never depends on the wrapper attribute', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    const html = slot._innerHTML;

    // The mini row is a DIRECT child of .widget, ahead of the .ep-root body —
    // the registry hides every other direct child when collapsing.
    const miniIdx = html.indexOf('widget-mini-preview ep-mini-preview');
    t.assert(miniIdx !== -1, 'the route state ships a collapsed preview row');
    t.assert(miniIdx < html.indexOf('class="ep-root"'), 'the preview precedes the body (direct child of .widget)');
    t.assert(/ep-mini-name">Alpine Loop</.test(html), 'mini row names the route');
    t.assert(/ep-mini-gain">380 m gain</.test(html), 'mini row shows the route\'s gain');

    // CSS contract (user report: blank card when collapsed). The Active Trip
    // collapses its "everything else" slots BEFORE the widgets mount, so the
    // fresh .widget wrapper can carry no data-widget-state — the preview must
    // therefore be shown by a rule matching the SLOT attribute, and the body
    // hidden by one.
    t.assert(/\.ep-mini-preview\{display:none/.test(mjsSrc),
      'the mini row is hidden by default (not shown above the expanded body)');
    t.assert(/\[data-widget-state="mini"\] \.ep-mini-preview\{display:flex!important\}/.test(mjsSrc),
      'the mini row is shown by the slot-level mini selector (wrapper-independent)');
    t.assert(/\[data-widget-state="mini"\] \.ep-body\{display:none!important\}/.test(mjsSrc),
      'the expanded body is hidden in mini state');
  });

  await tester.group('CSS prefers-reduced-motion keeps the chart line visible (source-level)', (t) => {
    t.assert(/prefers-reduced-motion:\s*reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
    t.assert(/stroke-dashoffset:\s*0/.test(mjsSrc),
      'stroke-dashoffset:0 reset is present (keeps the chart line visible for reduced-motion users)');
    t.assert(/ep-spark-line\s*\{[^}]+stroke-dashoffset:\s*0[^}]*\}/.test(mjsSrc),
      'ep-spark-line selector carries stroke-dashoffset:0 (likely in reduced-motion block)');
  });

  await tester.group('SVG a11y: role=img + aria-label', (t) => {
    t.assert(/role="img"/.test(mjsSrc), 'SVG carries role="img"');
    t.assert(/aria-label="Elevation profile:/.test(mjsSrc), 'SVG carries an Elevation profile aria-label');
  });

  await tester.group('peak/trough labels removed from SVG (preserveAspectRatio=none stretches text)', (t) => {
    // User report: the ▲ 656m / ▼ readouts stretched up depending on screen
    // size because the chart uses preserveAspectRatio="none" — SVG text
    // positions scale with the container but font-size does not. The peak is
    // already on the route row's chip (both extremes are in the SVG label),
    // so the redundant SVG labels are removed entirely.
    const labelRule = (mjsSrc.match(/\.ep-spark-peak-label\{[^}]*\}/) || [''])[0];
    t.assert(labelRule.length === 0,
      'the .ep-spark-peak-label CSS rule is removed (no SVG text labels)');
    t.assert(!/class="ep-spark-peak-label"/.test(mjsSrc),
      'no SVG <text class="ep-spark-peak-label"> elements remain');
  });

  await tester.group('compact card is a static profile (no scrubber surface)', (t) => {
    // A route WITH distance used to turn the card into an ARIA slider with a
    // crosshair, a tooltip and a km/+m/−m readout (user request 2026-11-20:
    // the Active Trip's card "needs to be simpler"). The compact card now
    // draws the plain sparkline whatever the route carries; the full profile
    // owns the interactive surface.
    const scrubRoute = {
      id: 'scrub-route',
      name: 'Scrub Route',
      distance: 2,
      routeFeature: { geometry: { coordinates: [
        [-122.5, 47.6, 100],
        [-122.5, 47.62, 260],
        [-122.5, 47.64, 120],
        [-122.5, 47.66, 200]
      ] } }
    };
    const sb = buildSandbox({ routes: [scrubRoute] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(/ep-chart/.test(slot._innerHTML), 'chart well rendered');
    t.assert(/ep-spark-line/.test(slot._innerHTML), 'the sparkline curve is drawn');
    t.assert(!/role="slider"/.test(slot._innerHTML), 'no ARIA slider on the compact card');
    t.assert(!/ep-chart--scrub|ep-scrub-line|ep-scrub-dot|ep-scrub-stats|ep-scrub-tooltip|ep-spike-band/.test(slot._innerHTML),
      'no scrub cursor, readout, tooltip or spike bands');
    t.assert(!/data-ep-remaining|data-ep-spike/.test(slot._innerHTML),
      'no live km / +m −m readout');
    t.assert(!/ep-scrub-hint/.test(slot._innerHTML), 'no hidden tap target to explain');
  });

  await tester.group('the chart is a door: tap or Enter opens the interactive profile', (t) => {
    // User request 2026-11-20: the compact card was "missing the tappability"
    // the full profile's chart has. The card stays a STATIC curve (no second
    // scrubber) but the well is a button that opens the same interactive
    // profile the full chart's own tap opens.
    const opened = [];
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    sb.sandbox.window.ElevationProfile = Object.assign({}, ElevationProfile, {
      openProfileDialog: function (opts) { opened.push(opts); return true; }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    const html = slot._innerHTML;
    t.assert(/class="ep-chart ep-chart--door"/.test(html), 'the chart well is the door');
    t.assert(/role="button" tabindex="0" data-ep-open="1"/.test(html),
      'the door is keyboard reachable and announces itself as a control');
    t.assert(/aria-label="Elevation profile — open the full profile"/.test(html),
      'and its accessible name says what the press does');
    t.assert(html.indexOf('Tap the chart for the full profile') !== -1,
      'a visible hint names the gesture (not a hidden hotspot)');
    t.assert(!/role="slider"/.test(html), 'the card still owns no scrubber');

    const door = slot.querySelector('.ep-chart--door');
    t.assert(!!door && door._handlers.click && door._handlers.click.length === 1,
      'the door binds exactly one click handler');
    door._handlers.click[0]({ preventDefault() {}, stopPropagation() {} });
    t.assert(opened.length === 1, 'a tap opens the interactive profile');
    t.assert(opened[0] && opened[0].pts && opened[0].pts.length === 5,
      'it hands over the route\'s own elevation series');
    t.assert(opened[0] && opened[0].initialKm === 0,
      'with no live fix the dialog opens at the trailhead');
    door._handlers.keydown[0]({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
    t.assert(opened.length === 2, 'Enter opens it too (keyboard parity)');
    door._handlers.keydown[0]({ key: ' ' , preventDefault() {}, stopPropagation() {} });
    t.assert(opened.length === 3, 'Space opens it as well');
    door._handlers.keydown[0]({ key: 'a' });
    t.assert(opened.length === 3, 'other keys do nothing');

    // The dialog opens FOCUSED at the live GPS point (user request 2026-11-20:
    // "open the profile dialog focused at the trip's live GPS point, if
    // available"). The km reader itself is measured in
    // js/elevation-profile.tests.js against a real GpsTrail seam — this group
    // only owns the wiring: the door asks the shared helper and hands its
    // answer to the dialog as initialKm.
    const gps = buildSandbox({ routes: [SAMPLE_ROUTE] });
    const gpsOpened = [];
    gps.sandbox.window.ElevationProfile = Object.assign({}, ElevationProfile, {
      gpsCursorKm: function () { return 2.2; },
      openProfileDialog: function (opts) { gpsOpened.push(opts); return true; }
    });
    vm.runInContext(stripEsm(mjsSrc), gps.sandbox);
    const gpsSlot = buildMockSlot();
    gps.sandbox.window.mountElevationProfileWidget(gpsSlot);
    gpsSlot.querySelector('.ep-chart--door')._handlers.click[0]({ preventDefault() {}, stopPropagation() {} });
    t.assert(gpsOpened.length === 1 && gpsOpened[0].initialKm === 2.2,
      'the profile opens focused at the live GPS point (got '
        + JSON.stringify(gpsOpened[0] && gpsOpened[0].initialKm) + ')');

    // A shell where the dialog cannot open falls through to the full panel —
    // the press never silently does nothing.
    const fallback = buildSandbox({ routes: [SAMPLE_ROUTE] });
    const panels = [];
    fallback.sandbox.window.ElevationProfile = Object.assign({}, ElevationProfile, {
      openProfileDialog: function () { return false; }
    });
    fallback.sandbox.window.globalOpenWidgetFullPanel = function (name) { panels.push(name); return true; };
    vm.runInContext(stripEsm(mjsSrc), fallback.sandbox);
    const slot2 = buildMockSlot();
    fallback.sandbox.window.mountElevationProfileWidget(slot2);
    slot2.querySelector('.ep-chart--door')._handlers.click[0]({ preventDefault() {}, stopPropagation() {} });
    t.assert(panels.length === 1 && panels[0] === 'ElevationProfile',
      'a refused dialog falls through to the ElevationProfile full panel');

    // No series → no door: there is no profile to open.
    const empty = buildSandbox({ routes: [] });
    vm.runInContext(stripEsm(mjsSrc), empty.sandbox);
    const slot3 = buildMockSlot();
    empty.sandbox.window.mountElevationProfileWidget(slot3);
    // The element, not the class name: this widget injects its CSS into
    // innerHTML, so a CSS selector string always appears.
    t.assert(slot3._innerHTML.indexOf('data-ep-open') === -1,
      'a card with no elevation data offers no door');
  });

  await tester.group('compact card places no stop marks (the full profile owns them)', (t) => {
    // Stop ticks, their hover titles and the labelled legend were part of the
    // compact chart's scrubber anatomy. The card is the plain reading now; the
    // full profile still places stops on its own chart.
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
    sb.sandbox.window.mountElevationProfileWidget(slot);
    const html = slot._innerHTML;
    t.assert(/Stops Route/.test(html), 'precondition: the card draws the route');
    t.assert(html.indexOf('ep-stop-mark') === -1 && html.indexOf('ep-stop-tick') === -1,
      'no stop ticks or dots on the compact chart');
    t.assert(html.indexOf('ep-stop-list') === -1 && html.indexOf('>Trailhead<') === -1,
      'and no stop legend under it');
    t.assert(/ep-spark-line/.test(html), 'the plain curve still renders');
  });

  await tester.group('PR-TF.1 scrubber: no route distance falls back to plain sparkline', (t) => {
    // SAMPLE_ROUTE carries no `distance` → grade math is impossible, so the
    // widget must keep the static sparkline (no slider/scrubber surface).
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    // The compact card has no scrubber at all, whatever the route carries.
    t.assert(!/role="slider"/.test(slot._innerHTML), 'no slider role without distance');
    t.assert(!/data-ep-remaining/.test(slot._innerHTML), 'no remaining-readout without distance');
    t.assert(/<circle cx=/.test(slot._innerHTML), 'plain sparkline (peak/trough dots) still rendered');
  });

  await tester.group('unmountElevationProfileWidget clears the slot', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountElevationProfileWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
    t.assert(slot.__epRouteSig === '', 'unmount drops the drawn-route fingerprint');
  });

  // ── The refresh seam (user report: the card kept drawing a route the trip
  //    was no longer on) ───────────────────────────────────────────────────
  // A card resolved ONCE at mount had nothing to re-run the rule. The hook is
  // the widget-action-menu convention (window.refresh{Name}Widget) AND the
  // seam the Active Trip's central sync calls, so these assertions are about
  // the two behaviours those two callers depend on: a bare call repaints, and
  // an `ifRouteChanged` call is a no-op unless the route really moved.
  await tester.group('refresh hook: the card follows the route it was mounted with', (t) => {
    t.assert(/window\.refreshElevationProfileWidget\s*=/.test(mjsSrc),
      'attached to window.refreshElevationProfileWidget (the ⋯ menu convention)');
    t.assert(/export \{[^}]*refreshElevationProfileWidget/.test(mjsSrc),
      'exported for the ESM consumers');

    const otherRoute = {
      id: 'other', name: 'Other Ridge', distance: 9.9,
      routeFeature: { geometry: { coordinates: [[-3, 40, 600], [-3.1, 40.1, 1100]] } }
    };
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const props = { route: SAMPLE_ROUTE };
    sb.sandbox.window.mountElevationProfileWidget(slot, props);
    t.assert(/Alpine Loop/.test(slot._innerHTML), 'precondition: the card drew the handed route');
    t.assert(slot.__epProps === props, 'the mount props are kept on the slot for the refresh');

    // Unchanged route + the central-sync guard → nothing to repaint.
    t.assert(sb.sandbox.window.refreshElevationProfileWidget(slot, { ifRouteChanged: true }) === false,
      'an unchanged route is not repainted (a central sync must not churn the card)');

    // The trip moved on → the card follows it, through the SAME props context.
    slot.__epProps = { route: otherRoute };
    t.assert(sb.sandbox.window.refreshElevationProfileWidget(slot, { ifRouteChanged: true }) === true,
      'a changed route repaints');
    t.assert(/Other Ridge/.test(slot._innerHTML), 'the repainted card names the NEW route');
    t.assert(!/Alpine Loop/.test(slot._innerHTML), 'and no longer names the old one');

    // The ⋯ menu's bare call repaints unconditionally (the user asked).
    t.assert(sb.sandbox.window.refreshElevationProfileWidget(slot) === true,
      'a bare call repaints even when nothing changed');

    // A drag of the old route back in must be seen (the signature is not
    // "has it got an id" — it is what the card draws).
    slot.__epProps = { route: SAMPLE_ROUTE };
    t.assert(/Alpine Loop/.test(slot._innerHTML) === false, 'precondition: card still on the other route');
    t.assert(sb.sandbox.window.refreshElevationProfileWidget(slot, { ifRouteChanged: true }) === true,
      'switching back to the first route registers as a change');
    t.assert(/Alpine Loop/.test(slot._innerHTML), 'and the card draws it again');

    // The Active Trip's own shape: the SAME trip assembled twice must compare
    // equal (the resolver builds a fresh object per call, so identity would
    // report a change on every read and rebuild the card forever).
    const assembled = () => ({
      id: null, inline: true, name: 'Cascade Ridge', distance: 12.4, ascent: 540,
      waypoints: [{ lat: 1, lon: 2, name: 'Start' }, { lat: 3, lon: 4, name: 'End' }],
      routeFeature: { geometry: { coordinates: [[2, 1, 700], [4, 3, 1240]] } }
    });
    const sb2 = buildSandbox({ routes: [] });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountElevationProfileWidget(slot2, { route: assembled() });
    slot2.__epProps = { route: assembled() };
    t.assert(sb2.sandbox.window.refreshElevationProfileWidget(slot2, { ifRouteChanged: true }) === false,
      'a re-assembled identical trip does not count as a change');
    slot2.__epProps = { route: assembled(), };
    slot2.__epProps.route.waypoints[1] = { lat: 9, lon: 9, name: 'End' };
    t.assert(sb2.sandbox.window.refreshElevationProfileWidget(slot2, { ifRouteChanged: true }) === true,
      'a moved end point does count as a change');
  });

  await tester.group('refresh hook with no slot at all is a safe no-op', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    t.assert(sb.sandbox.window.refreshElevationProfileWidget() === false,
      'no slot + no DOM lookup available → false, never a throw');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
