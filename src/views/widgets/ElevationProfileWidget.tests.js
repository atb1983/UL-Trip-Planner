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
    querySelector() { return null; },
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
    t.assert(slot._innerHTML.includes('Alpine Loop'), 'renders the route name');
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

  await tester.group('reskin stat tiles: Gain / Descent / High / Low', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    t.assert(/ep-tile--gain/.test(slot._innerHTML), 'gain tile present');
    t.assert(/ep-tile--loss/.test(slot._innerHTML), 'descent tile present');
    t.assert(/ep-tile--high/.test(slot._innerHTML), 'high tile present');
    t.assert(/ep-tile--low/.test(slot._innerHTML), 'low tile present');
    t.assert(/High<\/span><strong>480 m/.test(slot._innerHTML), 'high tile shows the peak 480 m');
    t.assert(/Low<\/span><strong>50 m/.test(slot._innerHTML), 'low tile shows the trough 50 m');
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
    // positions scale with the container but font-size does not. The peak
    // and valley elevations are already shown in the High/Low tiles below,
    // so the redundant SVG labels are removed entirely.
    const labelRule = (mjsSrc.match(/\.ep-spark-peak-label\{[^}]*\}/) || [''])[0];
    t.assert(labelRule.length === 0,
      'the .ep-spark-peak-label CSS rule is removed (no SVG text labels)');
    t.assert(!/class="ep-spark-peak-label"/.test(mjsSrc),
      'no SVG <text class="ep-spark-peak-label"> elements remain');
  });

  await tester.group('PR-TF.1 scrubber: route with distance renders the interactive chart', (t) => {
    // 4 points over 2 km → 3 segments of 0.667 km; +160 m on the first
    // segment = 24% grade → steep → spike bands must render.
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
    t.assert(/ep-chart--scrub/.test(slot._innerHTML), 'scrubber chart surface rendered');
    t.assert(/role="slider"/.test(slot._innerHTML), 'chart is an ARIA slider (keyboard-operable)');
    t.assert(/ep-scrub-line/.test(slot._innerHTML) && /ep-scrub-dot/.test(slot._innerHTML),
      'scrubber cursor group present');
    t.assert(/ep-spike-band/.test(slot._innerHTML), 'steep-segment spike bands present (24% first segment)');
    t.assert(/data-ep-remaining/.test(slot._innerHTML), 'remaining +m/−m readout present');
    t.assert(/data-ep-spike/.test(slot._innerHTML), 'next-steep-pitch readout present');
  });

  await tester.group('route stops are placed ON the profile (user request)', (t) => {
    // 5 vertices, 4 km → 1 km per segment; two stops via the router's own
    // way_points indices, so the profile agrees with the map about where each
    // stop sits (the shared ElevationProfile.stopsAlongRoute rule).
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
    t.assert((html.match(/class="ep-stop-mark"/g) || []).length === 3,
      'one mark per stop (got ' + ((html.match(/class="ep-stop-mark"/g) || []).length) + ')');
    t.assert((html.match(/class="ep-stop-tick"/g) || []).length === 3
      && (html.match(/class="ep-stop-dot"/g) || []).length === 3,
      'each mark drops a tick to the baseline and dots the curve');
    t.assert(html.indexOf('<ol class="ep-stop-list" aria-label="Stops">') !== -1,
      'the marks come with a real, labelled list of stop names');
    t.assert(html.indexOf('>Trailhead<') !== -1 && html.indexOf('>Ridge camp<') !== -1
      && html.indexOf('>Summit<') !== -1,
      'every stop is named in the legend');
    t.assert(html.indexOf('class="ep-stop-meta">2.0 km · 480 m<') !== -1,
      'the middle stop reads its position + elevation (got 2.0 km · 480 m)');
    t.assert(html.indexOf('<title>1 · Trailhead · 0.0 km · 100 m</title>') !== -1,
      'and each mark names itself on hover');

    // A route with no located stops (or no distance) draws none of it.
    const noStops = Object.assign({}, stopsRoute, { waypoints: [{ name: 'somewhere' }] });
    const sb2 = buildSandbox({ routes: [noStops] });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountElevationProfileWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('class="ep-stop-mark"') === -1
      && slot2._innerHTML.indexOf('class="ep-stop-list"') === -1,
      'stops with no coordinates place nothing (never a guessed position)');
  });

  await tester.group('PR-TF.1 scrubber: no route distance falls back to plain sparkline', (t) => {
    // SAMPLE_ROUTE carries no `distance` → grade math is impossible, so the
    // widget must keep the static sparkline (no slider/scrubber surface).
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountElevationProfileWidget(slot);
    // (the injected <style> always carries the .ep-chart--scrub CSS rule,
    // so assert on the actual surface markup, not the class string)
    t.assert(!/role="slider"/.test(slot._innerHTML), 'no slider role without distance');
    t.assert(!/data-ep-remaining/.test(slot._innerHTML), 'no remaining-readout without distance');
    t.assert(/<circle cx=/.test(slot._innerHTML), 'plain sparkline (peak/trough dots) still rendered');
  });

  await tester.group('PR-TF.1 unmount detaches the scrubber listeners', (t) => {
    const sb = buildSandbox({ routes: [SAMPLE_ROUTE] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let detached = false;
    slot._epScrubDetach = function () { detached = true; };
    sb.sandbox.window.unmountElevationProfileWidget(slot);
    t.assert(detached, 'unmount calls the stored scrubber detach');
    t.assert(slot._epScrubDetach === null, 'detach reference cleared after unmount');
    t.assert(slot._innerHTML === '', 'unmount clears the slot');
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
