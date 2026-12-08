/**
 * TripMapPreviewCard.tests.js — Shared Trip Map Preview card suite.
 * ==================================================================
 * SimpleTester pattern (mirrors src/views/TripDesignerView.tests.js).
 * Loads src/components/TripMapPreviewCard.mjs via vm.runInContext with a
 * minimal DOM mock (the module queries #td-canvas-map-card + its children
 * by id / data-bind), then exercises:
 *
 *   1. TEMPLATE structure (ids + i18n keys + both route-detail layers)
 *   2. refresh: empty-state guidance (no origin)
 *   3. refresh: origin pin mode
 *   4. refresh: loaded-route mode (SVG fallback, no window.L)
 *   5. refresh: route with <2 coordinate waypoints falls back to origin
 *   6. refreshRouteDetails fills the saved-route details strip
 *   7. initRouteMap: no Leaflet → false; live map init + fitBounds
 *   8. initRouteMap: teardown removes a stale host map; container-level
 *      map survives the no-route teardown (blank-preview fix)
 *   9. window.TripMapPreviewCard API surface
 *
 * Run: `node src/components/TripMapPreviewCard.tests.js`
 */

// ─── SimpleTester harness ────────────────────────────────────────────────────

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    fn(api);
  }
  // Promise-based groups (the calculate/save path is async); same collector,
  // awaited by the caller's async chain so its report runs LAST.
  async function groupAsync(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    await fn(api);
  }
  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }
  function report() {
    console.log(`\nTripMapPreviewCard: ${pass} passed, ${fail} failed`);
    for (const g of groups) {
      const bad = g.assertions.filter((a) => !a.ok);
      if (bad.length) {
        console.log(`  ✗ ${g.name}`);
        for (const a of bad) console.log(`    - ${a.msg}`);
      }
    }
    process.exitCode = fail ? 1 : 0;
  }
  const api = { group, groupAsync, assert, report, counts: () => ({ pass, fail }) };
  return api;
}

const tester = makeTester();

// ─── Module load ─────────────────────────────────────────────────────────────

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const MODULE_SRC = fs.readFileSync(__dirname + '/TripMapPreviewCard.mjs', 'utf8');
// The card resolves its dynamic strings through the host-provided `resolveText`
// (js/i18n-bridge.mjs, imported by index-shell's module block in the app).
// Evaluate that SAME module source in the sandbox so these tests exercise the
// shipping resolver rather than a stub.
const BRIDGE_SRC = fs.readFileSync(__dirname + '/../../js/i18n-bridge.mjs', 'utf8')
  .replace(/^\s*export\s+/gm, '');
// The card delegates its SVG projection to the shared route helpers
// (RouteUiHelpers.projectRouteSvg). index-shell.html loads route-ui-helpers
// before the card, so the harness mirrors that order and exercises the
// shipping projection instead of a stub.
const ROUTE_HELPERS_SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8')
  .replace(/^\s*export\s+/gm, '');
// Index-shell loads the shared map module before the card; the card now resolves
// its preview host markup (mapPreviewHtml) and its private-map drawing
// (renderMiniRouteMap) through it, so the harness mirrors that order and
// exercises the shipping implementations instead of stubs.
const MAP_LEAFLET_SRC = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs')).source();
// The action bar's download / "💾 Cached" indicator is the SHARED
// OfflineMapAction controller (index-shell inlines it before the card), so the
// harness mirrors that order and exercises the shipping controller, not a stub.
const OFFLINE_ACTION_SRC = fs.readFileSync(path.join(__dirname, 'OfflineMapAction.mjs'), 'utf8');

// ─── Minimal DOM mock for the card tree ─────────────────────────────────────

function makeEl(sel) {
  const el = {
    _sel: sel,
    _attrs: {},
    hidden: false,
    textContent: '',
    style: { display: '' },
    _klass: '',
    _children: [],
    _clicks: [],
    _leafletMap: null,
    _leafletMarker: null,
    _tdLeafletMap: null,
    _tdLeafletPolyline: null,
    _tdLeafletMarkers: null,
    classList: {
      contains(c) { return el._klass.split(/\s+/).indexOf(c) !== -1; },
      add(c) { if (el._klass.split(/\s+/).indexOf(c) === -1) el._klass = (el._klass + ' ' + c).trim(); },
      remove(c) { el._klass = el._klass.split(/\s+/).filter((x) => x !== c).join(' '); },
      toggle(c, on) {
        const enable = (on !== undefined) ? !!on : !el.classList.contains(c);
        if (enable) el.classList.add(c); else el.classList.remove(c);
        return enable;
      },
    },
    setAttribute(n, v) { el._attrs[String(n).toLowerCase()] = String(v); },
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(el._attrs, String(n).toLowerCase()) ? el._attrs[String(n).toLowerCase()] : null; },
    removeAttribute(n) { delete el._attrs[String(n).toLowerCase()]; },
    addEventListener(type, fn) { el._clicks.push({ type, fn }); },
    insertBefore(child) { el._children.unshift(child); },
  };
  return el;
}

/** Build the full card tree the module expects. Returns { canvas, card }. */
function buildCardTree() {
  const card = makeEl('#td-canvas-map-card');
  const mapCont = makeEl('.td-insp-map'); // no id — resolved via compound selector
  const host = makeEl('#td-canvas-leaflet-host');
  const originHost = makeEl('#td-canvas-origin-host');
  const empty = makeEl('#td-canvas-map-empty');
  const details = makeEl('#td-canvas-route-details');

  const bySel = {
    '#td-canvas-map-card': card,
    '[data-bind="canvas-map-pin"]': makeEl('canvas-map-pin'),
    '[data-bind="canvas-map-hint"]': makeEl('canvas-map-hint'),
    '[data-bind="canvas-map-coords"]': makeEl('canvas-map-coords'),
    '[data-bind="canvas-map-calc"]': makeEl('canvas-map-calc'),
    '[data-bind="canvas-map-save"]': makeEl('canvas-map-save'),
    '#td-canvas-map-actions': makeEl('#td-canvas-map-actions'),
    '[data-bind="canvas-map-stats"]': makeEl('canvas-map-stats'),
    '[data-bind="canvas-map-summary"]': makeEl('canvas-map-summary'),
    '[data-bind="canvas-map-cache"]': makeEl('canvas-map-cache'),
    '[data-bind="canvas-map-expand"]': makeEl('canvas-map-expand'),
    '[data-bind="canvas-map-cache-label"]': makeEl('canvas-map-cache-label'),
    '[data-bind="canvas-map-cache-hint"]': makeEl('canvas-map-cache-hint'),
    '#td-canvas-map-route': makeEl('#td-canvas-map-route'),
    '#td-canvas-map-route-line': makeEl('#td-canvas-map-route-line'),
    '#td-canvas-map-route-start': makeEl('#td-canvas-map-route-start'),
    '#td-canvas-map-route-end': makeEl('#td-canvas-map-route-end'),
    '#td-canvas-leaflet-host': host,
    '#td-canvas-origin-host': originHost,
    '#td-canvas-map-empty': empty,
    '#td-canvas-route-details': details,
    '#td-route-details-name': makeEl('#td-route-details-name'),
    '#td-route-details-act': makeEl('#td-route-details-act'),
    '#td-route-details-path': makeEl('#td-route-details-path'),
    '[data-bind="rd-dist"]': makeEl('rd-dist'),
    '[data-bind="rd-dur"]': makeEl('rd-dur'),
    '[data-bind="rd-ascent"]': makeEl('rd-ascent'),
    '[data-bind="rd-descent"]': makeEl('rd-descent'),
    '[data-bind="rd-stops"]': makeEl('rd-stops'),
  };

  // card.querySelector resolves any descendant by exact selector.
  card.querySelector = (sel) => bySel[sel] || null;
  details.querySelector = (sel) => bySel[sel] || null;

  // The canvas root resolves the card, the compound map container, the
  // route-details strip, and the host (initRouteMap / refreshRouteDetails
  // query rootEl for all of them).
  const canvas = {
    querySelector(sel) {
      if (sel === '#td-canvas-map-card') return card;
      if (sel === '#td-canvas-map-card .td-insp-map') return mapCont;
      if (sel === '#td-canvas-leaflet-host') return host;
      if (sel === '#td-canvas-origin-host') return originHost;
      if (sel === '#td-canvas-route-details') return details;
      return null;
    },
  };

  return { canvas, card, bySel, mapCont, host, originHost };
}

function runModule(windowOverrides, opts) {
  const overrides = windowOverrides || {};
  const skipRouteHelpers = !!(opts && opts.skipRouteHelpers);
  const win = Object.assign({
    i18nDict: null,
    console: console,
    L: null,
  }, overrides);
  const sandbox = {
    window: win,
    document: { createElement: function () { return makeEl('created'); } },
    console: console,
  };
  vm.createContext(sandbox);
  vm.runInContext(BRIDGE_SRC, sandbox, { filename: 'i18n-bridge.mjs' });
  vm.runInContext(MAP_LEAFLET_SRC, sandbox, { filename: 'mapLeaflet.js' });
  vm.runInContext(OFFLINE_ACTION_SRC, sandbox, { filename: 'OfflineMapAction.mjs' });
  if (!skipRouteHelpers) {
    vm.runInContext(ROUTE_HELPERS_SRC, sandbox, { filename: 'route-ui-helpers.mjs' });
    // A group's own RouteUiHelpers override replaces just the methods it wants
    // to control — the rest stay the shipping implementation (Object.assign,
    // not a wholesale swap), exactly like the app's single bridge.
    if (overrides.RouteUiHelpers) Object.assign(win.RouteUiHelpers, overrides.RouteUiHelpers);
  }
  vm.runInContext(MODULE_SRC, sandbox);
  return { sandbox, win };
}

// ─── Groups ──────────────────────────────────────────────────────────────────

tester.group('TEMPLATE structure — shared card markup', (t) => {
  const { win } = runModule();
  const T = win.TripMapPreviewCard.TEMPLATE;
  t.assert(win.TripMapPreviewCard && typeof win.TripMapPreviewCard === 'object',
    'window.TripMapPreviewCard attached');
  t.assert(/id="td-canvas-map-card"/.test(T), 'card root id');
  // Visible expand affordance (user request — supersedes the earlier
  // "no ⛶ button" decision): the preview is a read-only thumbnail, so opening
  // the full map is the only way to interact. The button must ship HIDDEN and
  // be a real button with its own accessible name, never an icon div.
  t.assert(/<button type="button" class="td-map-expand" data-bind="canvas-map-expand" hidden/.test(T),
    'visible ⛶ expand button ships hidden (refresh decides)');
  t.assert(/class="td-map-expand"[\s\S]{0,200}?data-i18n-aria-label="designer\.canvas\.map\.expand"/.test(T)
    && /class="td-map-expand"[\s\S]{0,200}?data-i18n-title="designer\.canvas\.map\.expand"/.test(T),
    'expand button carries its own accessible name + tooltip hooks');
  t.assert(T.indexOf('data-bind="canvas-map-expand"') > T.indexOf('class="td-insp-map"')
    && T.indexOf('data-bind="canvas-map-expand"') < T.indexOf('id="td-canvas-map-actions"'),
    'the expand button lives INSIDE the map surface, not in the action bar');
  t.assert(/class="td-insp-map"[^>]*data-tappable="false"[^>]*data-i18n-aria-label="designer\.canvas\.map\.expand"/.test(T),
    'the map surface keeps its tappable marker + expand aria-label hook (both affordances stay)');
  t.assert(/id="td-canvas-map-empty"[\s\S]*?designer\.canvas\.map\.empty\.title/.test(T),
    'empty-state guidance + i18n key');
  // The guidance layer ships HIDDEN: refresh() is the only thing that reveals
  // it, and a layer whose template default is "shown" states something the
  // card has not measured yet — reopening a trip that already had a chain
  // printed "No trip map yet" over the drawn line until a state read reached
  // it. Fail closed: a missing hint for one frame is not a wrong statement.
  t.assert(/id="td-canvas-map-empty"[\s\S]{0,120}?hidden>/.test(T),
    'empty-state guidance ships hidden (only the state read may reveal it)');
  t.assert(/id="td-canvas-leaflet-host"[\s\S]*?hidden/.test(T),
    'real-map host present, hidden by default');
  t.assert(/id="td-canvas-origin-host"[\s\S]*?hidden/.test(T),
    'start-only location host present, hidden by default');
  // …and that host is the CANONICAL preview markup (mapPreviewHtml), not the
  // module's hand-written fallback div. The harness loads the real map module,
  // so this asserts the shipping string; the `mp-cond-map map-readonly` pair is
  // what MapView.html's inline-chrome suppression keys on, and a bespoke host
  // renders the whole fullscreen modal inside the compact box.
  t.assert(/class="mp-cond-map map-readonly td-canvas-leaflet-host"/.test(T),
    'the private map host is the canonical preview markup (mp-cond-map map-readonly + the card class)');
  // The card's preview owns a PRIVATE Leaflet instance, so it must never claim
  // the shared singleton host id — a second #map-inline-container would give
  // the shared #map-view-modal two mount points.
  t.assert(T.indexOf('id="map-inline-container"') === -1,
    'the card never claims the shared singleton host id (private preview map)');
  t.assert(/id="td-canvas-map-route"[\s\S]*?id="td-canvas-map-route-line"[\s\S]*?id="td-canvas-map-route-start"[\s\S]*?id="td-canvas-map-route-end"/.test(T),
    'SVG route layer (line + start/end dots)');
  // Elevation-only strip (user request): distance/duration/stops are the
  // trip's own fields and already have readouts, so the grid carries the one
  // pair nothing else prints.
  t.assert(/id="td-canvas-route-details"[\s\S]*?data-bind="rd-ascent"[\s\S]*?data-bind="rd-descent"/.test(T),
    'saved-route details strip (ascent + descent)');
  t.assert(!/rd-dist|rd-dur|rd-stops/.test(T),
    'the strip no longer duplicates distance/duration/stops');
  // Manual trip → real route (user request): the overlay carries the two
  // actions, each with an i18n hook and hidden until refresh decides.
  t.assert(/class="mo-actions"/.test(T), 'actions cluster present in the map overlay');
  t.assert(/data-bind="canvas-map-calc"[^>]*hidden/.test(T)
    && /designer\.canvas\.map\.calculate/.test(T),
    'calculate button present (hidden by default) + i18n hook');
  t.assert(/data-bind="canvas-map-save"[^>]*hidden/.test(T)
    && /designer\.canvas\.map\.saveRoute/.test(T),
    'save-to-library button present (hidden by default) + i18n hook');
  // Route action bar BELOW the map (user request): the summary readout plus
  // the two remaining actions, each hidden until refresh decides. The third
  // (download / Cached) is retired — the Offline & freshness card owns the
  // trip's offline map area now (user request); its own group pins the
  // absence, so this one keeps the bar's shape.
  t.assert(/id="td-canvas-map-actions">[\s\S]*?data-bind="canvas-map-stats"[\s\S]*?data-bind="canvas-map-save"[\s\S]*?<\/div>/.test(T),
    'route action bar groups the summary + the action buttons');
  t.assert(T.indexOf('id="td-canvas-map-actions"') > T.indexOf('class="td-insp-map"'),
    'the bar renders after (below) the map');
  t.assert(/data-bind="canvas-map-stats"[^>]*role="status"/.test(T),
    'summary line is a live status region');
  // Collapsed mode states its content in one line (user request: "in collapsed
  // mode we need a 1 line brief summary of the expanded content").
  t.assert(/<span class="td-map-collapsed-summary" data-bind="canvas-map-summary" hidden><\/span>/.test(T),
    'collapsed head carries a one-line summary slot (hidden until refresh fills it)');
  t.assert(T.indexOf('canvas-map-summary') < T.indexOf('td-sec-chevron'),
    'the summary sits before the chevron in the head');
  t.assert(T.indexOf('canvas-map-cache') === -1,
    'no download / Cached action in the bar (owned by the Offline & freshness card)');
});

tester.group('action bar — summary describes what the preview draws', (t) => {
  const { win } = runModule({
    RouteUiHelpers: {
      orderedTripPoints: () => [
        { lat: 40.0, lon: -3.0, name: 'Home' },
        { lat: 40.5, lon: -3.5, name: 'Mid' },
        { lat: 41.0, lon: -4.0, name: 'End' },
      ],
      haversineKm: () => 41.2,
    },
  });
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Home', destination: 'End' }, null);
  t.assert(bySel['#td-canvas-map-actions'].hidden === false, 'bar shown for a drawable chain');
  t.assert(bySel['[data-bind="canvas-map-stats"]'].textContent ===
    'Straight line \u00B7 82.4 km \u00B7 1 stop',
    'chain summary: straight-line label + shared haversine distance + stops');
  t.assert(bySel['[data-bind="canvas-map-stats"]'].getAttribute('aria-label') === 'Route summary',
    'summary carries an accessible label');

  // Applied saved route → the bar reports the route's own distance/duration.
  const { win: win2 } = runModule();
  const { canvas: c2, bySel: b2 } = buildCardTree();
  win2.TripMapPreviewCard.refresh(c2, { origin: 'A' }, {
    id: 'sr-1', name: 'Sierra Loop', distance: 12.5, duration: 5400,
    waypoints: [{ lat: 40.1, lon: -3.1 }, { lat: 40.2, lon: -3.0 }],
  });
  t.assert(b2['[data-bind="canvas-map-stats"]'].textContent === '12.5 km \u00B7 1h 30m',
    'route summary: distance + duration in seconds (no stop line for 0 stops)');
  // The collapsed head repeats that SAME line — one fact, read either way.
  t.assert(b2['[data-bind="canvas-map-summary"]'].textContent === '12.5 km \u00B7 1h 30m'
    && b2['[data-bind="canvas-map-summary"]'].hidden === false,
    'collapsed summary repeats the route summary (got "'
      + b2['[data-bind="canvas-map-summary"]'].textContent + '")');

  // Nothing to describe (origin only) → the bar is gone, not an empty strip.
  const { win: win3 } = runModule({
    RouteUiHelpers: { orderedTripPoints: () => [{ lat: 40, lon: -3 }] },
  });
  const { canvas: c3, bySel: b3 } = buildCardTree();
  win3.TripMapPreviewCard.refresh(c3, { origin: 'Home' }, null);
  t.assert(b3['#td-canvas-map-actions'].hidden === true,
    'no drawable points → no action bar');
  t.assert(b3['[data-bind="canvas-map-summary"]'].textContent === 'Home',
    'collapsed summary falls back to the place the preview is pinned to (got "'
      + b3['[data-bind="canvas-map-summary"]'].textContent + '")');

  // Nothing at all to describe → the empty state's own title, never a blank
  // line and never a fabricated reading.
  const { win: win4 } = runModule({ RouteUiHelpers: { orderedTripPoints: () => [] } });
  const { canvas: c4, bySel: b4 } = buildCardTree();
  win4.TripMapPreviewCard.refresh(c4, {}, null);
  t.assert(b4['[data-bind="canvas-map-summary"]'].textContent === 'No trip map yet',
    'collapsed summary states the empty state (got "'
      + b4['[data-bind="canvas-map-summary"]'].textContent + '")');
});

tester.group('refresh — a FINISHED trip shows no map card', (t) => {
  // User: "don't show the id=td-canvas-map-card if the trip has finished".
  //
  // The gate reads the trip's own STEP through the AT's published
  // `atResolveActiveStep`, deliberately NOT `TripLifecycle.state()`: that flag is
  // app-wide, so gating on it would also hide the map while planning the NEXT
  // trip after finishing the first — the card belongs to the trip being planned,
  // not to a fact about some earlier one.
  //
  // Every direction is asserted, including the two "unreadable environment"
  // ones, because "the card vanished" is a worse failure than "the card is still
  // there": an absent bridge must never hide a surface the user is using.
  const state = { origin: 'Sierra', destination: 'Estes Park', activity: 'hiking' };
  const cardHiddenWith = (overrides) => {
    const { win } = runModule(overrides);
    const { canvas, card } = buildCardTree();
    win.TripMapPreviewCard.refresh(canvas, state, null);
    return card.hidden;
  };
  t.assert(cardHiddenWith({ atResolveActiveStep: function () { return 'summary'; } }) === true,
    'a finished trip hides the map card');
  t.assert(cardHiddenWith({ atResolveActiveStep: function () { return 'weather'; } }) === false,
    'a trip still being planned shows the map card');
  t.assert(cardHiddenWith({ atResolveActiveStep: function () { return 'ontrail'; } }) === false,
    'a trip UNDER WAY still shows the map card — only finishing retires it');
  t.assert(cardHiddenWith({}) === false,
    'with no step bridge at all the card still shows (early boot / isolated host)');
  t.assert(cardHiddenWith({ atResolveActiveStep: function () { throw new Error('boom'); } }) === false,
    'a step resolver that throws leaves the card visible');

  // `hidden` is the authoritative mechanism (AGENTS.md §5.1), so the designer\'s
  // plugin gate writing `style.display` on the same card cannot win against it.
  const src = fs.readFileSync(path.join(__dirname, 'TripMapPreviewCard.mjs'), 'utf8');
  t.assert(/mapCard\.hidden = tripFinished/.test(src),
    'the card is hidden with `hidden`, not an inline display — one authoritative mechanism');
  // Both comment forms are stripped, the way `check-include-names` and
  // `audit-global-ownership` do it: the reference this assertion forbids is
  // inside a `//` explanation of WHY not to use it, so a block-comment-only strip
  // would read the comment as code and fail a correct implementation.
  const srcNoComments = src.replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  t.assert(!/TripLifecycle/.test(srcNoComments),
    'the gate does NOT read TripLifecycle: that flag is app-wide and would hide the NEXT trip\'s map too');
});

tester.group('refresh — empty-state guidance until an origin is set', (t) => {
  const { win } = runModule();
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refresh(canvas, { origin: '' }, null);
  t.assert(bySel['#td-canvas-map-empty'].hidden === false,
    'empty-state visible with no origin');
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '—',
    'coords read "—"');
  t.assert(bySel['[data-bind="canvas-map-pin"]'].style.display === 'none',
    'pin hidden without origin');
});

// The card drew the map from the SHARED orderedTripPoints (which reads
// originObj / originLat+Lon / a coordinate-shaped label) but asked the narrower
// question `!!state.origin` — "does the start point have a TEXT label?" — so a
// start point picked by coordinates was reported as no origin at all, and the
// card printed "No trip map yet" / "Set your origin to see your trip on the
// map." over its own drawn pin (user report: "why is it saying that we don't
// have an origin point? the start point of an active trip is mandatory we
// always have 1").
tester.group('refresh — a start point is a start point, LABEL or not', (t) => {
  const { win } = runModule({
    RouteUiHelpers: {
      orderedTripPoints: (st) => (st && st.originObj
        ? [{ lat: st.originObj.lat, lon: st.originObj.lon, name: st.originObj.name }]
        : []),
    },
  });
  const { canvas, bySel } = buildCardTree();

  // (a) The geolocation/placed start: coordinates, NO `origin` text.
  win.TripMapPreviewCard.refresh(canvas, { originObj: { lat: 38.984, lon: -3.93 } }, null);
  t.assert(bySel['#td-canvas-map-empty'].hidden === true,
    'a coordinate-only start HIDES the empty state (it used to claim "No trip map yet" over the pin)');
  t.assert(bySel['[data-bind="canvas-map-hint"]'].textContent !== 'Set your origin to see your trip on the map.',
    'the overlay never asks for an origin the trip already has (got "'
      + bySel['[data-bind="canvas-map-hint"]'].textContent + '")');
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '38.98, -3.93',
    'a start with no label states its POSITION (got "'
      + bySel['[data-bind="canvas-map-coords"]'].textContent + '")');

  // (b) Same answer for a placed lat/lon pair without an originObj.
  const plain = buildCardTree();
  win.TripMapPreviewCard.refresh(plain.canvas, { originLat: 40.4168, originLon: -3.7038 }, null);
  t.assert(plain.bySel['#td-canvas-map-empty'].hidden === true,
    'originLat/originLon is a start point too');

  // (c) A NAMED start still states the place and hides the guidance.
  const named = buildCardTree();
  win.TripMapPreviewCard.refresh(named.canvas, { origin: 'Home' }, null);
  t.assert(named.bySel['#td-canvas-map-empty'].hidden === true
    && named.bySel['[data-bind="canvas-map-hint"]'].textContent === 'Home',
    'the named case is unchanged: the place is named, the guidance stays down');

  // (d) A genuinely empty trip still gets the guidance — the fix must not
  //     silence the empty state for a trip that really has no start.
  const none = buildCardTree();
  win.TripMapPreviewCard.refresh(none.canvas, { origin: '' }, null);
  t.assert(none.bySel['#td-canvas-map-empty'].hidden === false
    && none.bySel['[data-bind="canvas-map-coords"]'].textContent === '—',
    'no start at all → the guidance is still shown (the honest empty state)');

  // (e) The pin shows for a coordinate-only start, exactly as for a named one.
  t.assert(bySel['[data-bind="canvas-map-pin"]'].style.display !== 'none',
    'the 📍 pin marks the start (hidden only when a live map draws it)');

  // (f) The active-trip shape: the start lives in the TRIP's own data, which the
  //     shared resolver reads, and in none of the fields this card used to
  //     inspect. The map draws it, so the card must not claim there is none.
  const { win: tripWin } = runModule({
    RouteUiHelpers: { orderedTripPoints: () => [{ lat: 38.984, lon: -3.93, name: 'Start point' }] },
  });
  const trip = buildCardTree();
  tripWin.TripMapPreviewCard.refresh(trip.canvas, { tripState: 'active' }, null);
  t.assert(trip.bySel['#td-canvas-map-empty'].hidden === true,
    'a start resolved by the shared resolver counts, even with no origin field at all');
  t.assert(trip.bySel['[data-bind="canvas-map-hint"]'].textContent === 'Start point'
    && trip.bySel['[data-bind="canvas-map-coords"]'].textContent === '38.98, -3.93',
    'the located start is named and positioned (got "'
      + trip.bySel['[data-bind="canvas-map-hint"]'].textContent + '" / "'
      + trip.bySel['[data-bind="canvas-map-coords"]'].textContent + '")');
});

tester.group('refresh — origin pin mode', (t) => {
  const { win } = runModule();
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Yosemite Valley' }, null);
  t.assert(bySel['#td-canvas-map-empty'].hidden === true,
    'empty-state hidden once origin set');
  t.assert(bySel['[data-bind="canvas-map-pin"]'].style.display === 'flex',
    'pin shown for origin');
  t.assert(bySel['[data-bind="canvas-map-hint"]'].textContent === 'Yosemite Valley',
    'hint carries the origin name');
  // User report: "instead of showing 'my location' or location name and then
  // the coordinates, we show the coordinates twice". The overlay states the
  // NAME once and only adds a position line when it has a DIFFERENT one — a
  // bare place name has no coordinates to state, and a bare coordinate string
  // IS its own name, so neither repeats itself.
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '',
    'a named start point states no second line (nothing to repeat)');
  t.assert(bySel['#td-canvas-map-route'].hidden === true,
    'SVG layer stays hidden without a route');
});

tester.group('refresh — the overlay names the place AND states its position', (t) => {
  const { win } = runModule();
  // The home base: the app's own display rule reads its coordinates as "My
  // location", so the pair is a NAME + a POSITION — the two facts the user
  // asked for instead of one string printed twice.
  win.localStorage = {
    getItem: function (k) { return k === 'user_location_coords' ? JSON.stringify({ lat: 38.9839, lon: -3.9306 }) : null; },
    setItem: function () {}, removeItem: function () {},
  };
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refresh(canvas, { origin: '38.9839, -3.9306' }, null);
  t.assert(bySel['[data-bind="canvas-map-hint"]'].textContent !== bySel['[data-bind="canvas-map-coords"]'].textContent,
    'the two overlay lines never print the same string');
  t.assert(/^38\.98, -3\.93$/.test(bySel['[data-bind="canvas-map-coords"]'].textContent),
    'the position line states the coordinates (got "' + bySel['[data-bind="canvas-map-coords"]'].textContent + '")');

  // A named place with a stored position: name first, coordinates beside it.
  const { canvas: c2, bySel: b2 } = buildCardTree();
  win.TripMapPreviewCard.refresh(c2, {
    origin: 'Yosemite Valley', originName: 'Yosemite Valley', originLat: 37.87, originLon: -119.54,
  }, null);
  t.assert(b2['[data-bind="canvas-map-hint"]'].textContent === 'Yosemite Valley',
    'the hint names the place');
  t.assert(b2['[data-bind="canvas-map-coords"]'].textContent === '37.87, -119.54',
    'and the position line states where it is');
});

tester.group('refresh — loaded-route mode (SVG fallback, no Leaflet)', (t) => {
  const { win } = runModule();
  const { canvas, bySel, mapCont } = buildCardTree();
  const route = {
    id: 'r1', name: 'Waypoint 1 → Waypoint 2', activity: 'hiking',
    distance: 1.0, duration: 900, ascent: 40,
    waypoints: [
      { name: 'Waypoint 1', lat: 40.1, lon: -3.1 },
      { name: 'Waypoint 2', lat: 40.2, lon: -3.0 },
    ],
  };
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Waypoint 1' }, route);
  // No window.L → initRouteMap returns false → SVG fallback renders.
  t.assert(bySel['#td-canvas-map-route'].hidden === false,
    'SVG polyline layer shown (no tiles)');
  t.assert(bySel['#td-canvas-map-route-line'].getAttribute('d') && /^M[\s\S]*L/.test(bySel['#td-canvas-map-route-line'].getAttribute('d')),
    'polyline path built from waypoint bounds');
  t.assert(bySel['#td-canvas-map-route-start'].getAttribute('cx') !== null
    && bySel['#td-canvas-map-route-end'].getAttribute('cx') !== null,
    'start/end dots positioned');
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '1.0 km',
    'a two-point route has no stops, so the line states the distance alone (got "'
      + bySel['[data-bind="canvas-map-coords"]'].textContent + '")');
  t.assert(mapCont.getAttribute('data-tappable') === 'true',
    'map surface marked tappable with a coordinate route');
  t.assert(bySel['[data-bind="canvas-map-pin"]'].style.display === 'none',
    'decorative pin never overlaps the route layer');
});

tester.group('refresh — route with <2 coordinate waypoints falls back to origin', (t) => {
  const { win } = runModule();
  const { canvas, bySel, mapCont } = buildCardTree();
  const route = { id: 'r2', name: 'Single point', activity: 'walking', waypoints: [{ name: 'Only' }] };
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Yosemite Valley' }, route);
  t.assert(bySel['#td-canvas-map-route'].hidden === true,
    'SVG layer hidden — no coordinate route');
  t.assert(mapCont.getAttribute('data-tappable') === 'false',
    'map surface not tappable without a coordinate route');
});

tester.group('refresh — a placed origin stays tappable (no route)', (t) => {
  const { win } = runModule();
  const { canvas, bySel, mapCont } = buildCardTree();
  // A host (Trip Designer's tdTryInitLeafletMap) rendered a live origin map
  // into the container with a coordinate origin and NO route applied — the
  // whole surface must stay tappable so a tap opens the full read-only map.
  mapCont._leafletMap = { setView() {}, remove() {} };
  win.TripMapPreviewCard.refresh(canvas, { origin: '40.1, -3.1' }, null);
  t.assert(mapCont.getAttribute('data-tappable') === 'true',
    'live origin preview keeps the map tappable');
  t.assert(mapCont.getAttribute('role') === 'button' && mapCont.getAttribute('tabindex') === '0',
    'keyboard affordance present for the tappable origin map');
  t.assert(bySel['#td-canvas-map-route'].hidden === true,
    'SVG layer stays hidden — no route');
  // A coordinate-shaped start is a real map target even before the Leaflet
  // seam finishes loading; the loader updates the same host in place.
  mapCont._leafletMap = null;
  win.TripMapPreviewCard.refresh(canvas, { origin: '40.1, -3.1' }, null, { onExpand: function () {} });
  t.assert(mapCont.getAttribute('data-tappable') === 'true',
    'the placed start keeps its drill-in target while tiles load');
});

tester.group('expand affordance — the visible ⛶ button mirrors the drill-in', (t) => {
  const route = {
    name: 'Fells Loop', activity: 'hiking', distance: 7.4, duration: 5400,
    waypoints: [{ lat: 40.1, lon: -3.1, name: 'Start' }, { lat: 40.2, lon: -3.2, name: 'End' }],
  };
  const { win } = runModule();
  const { canvas, bySel, mapCont } = buildCardTree();
  const btn = bySel['[data-bind="canvas-map-expand"]'];
  const clicks = () => btn._clicks.filter((c) => c.type === 'click');

  // 1. No host handler → hidden. A button that cannot open anything is worse
  // than no button (same contract as calculate / save).
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Start' }, route);
  t.assert(btn.hidden === true,
    'no host onExpand → the expand button stays hidden (never a dead button)');

  // 2. Host handler + a drawable route → visible, labelled, and wired once.
  let opened = 0;
  const handlers = { onExpand: () => { opened++; } };
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Start' }, route, handlers);
  t.assert(btn.hidden === false, 'route + onExpand → the expand button is visible');
  t.assert(btn.getAttribute('aria-label') === 'Open map fullscreen',
    'the accessible name is resolved imperatively (the markup is re-rendered in a canvas)');
  t.assert(btn.getAttribute('title') === 'Open map fullscreen',
    'the tooltip carries the same resolved label');
  t.assert(clicks().length === 1, 'the click is wired exactly once per card');

  // 3. One press opens ONE map: the handler runs and the click is stopped so it
  // cannot bubble into the whole-surface tap that runs the same drill-in.
  const ev = { defaultPrevented: false, stopped: false };
  ev.preventDefault = () => { ev.defaultPrevented = true; };
  ev.stopPropagation = () => { ev.stopped = true; };
  clicks()[0].fn(ev);
  t.assert(opened === 1, 'the visible button calls the host drill-in once');
  t.assert(ev.stopped === true && ev.defaultPrevented === true,
    'the press stops propagation (the surface tap would otherwise open a second map)');

  // A later refresh must not stack a second listener.
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Start' }, route, handlers);
  t.assert(clicks().length === 1, 're-refresh reuses the one wired click');

  // 4. Nothing to open → hidden again, even with the host handler present.
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Start' }, null, handlers);
  t.assert(btn.hidden === true,
    'no route/chain → the button hides again (nothing to open)');

  // 5. The live origin preview (no route) is a drill-in target too, exactly
  // like the surface tap — both affordances share one condition.
  mapCont._leafletMap = { setView() {}, remove() {} };
  win.TripMapPreviewCard.refresh(canvas, { origin: '40.1, -3.1' }, null, handlers);
  t.assert(btn.hidden === false && mapCont.getAttribute('data-tappable') === 'true',
    'a live origin preview makes BOTH affordances available');

  // 6. Static pins: the button is a real <button> bound once through the same
  // handler seam, and it never grows its own drill-in implementation.
  t.assert(MODULE_SRC.indexOf("mapCard.querySelector('[data-bind=\"canvas-map-expand\"]')") !== -1,
    'the card resolves the expand button through its data-bind hook');
  t.assert(!/mountPanel\(/.test(MODULE_SRC),
    'the card never mounts a panel itself — the host owns the drill-in');
});

tester.group('refresh — the trip\u2019s own points draw a chain (no saved route)', (t) => {
  // User request: with no saved route applied, the preview must still show the
  // trip's own points (origin -> intermediate stops -> destination) as a chain.
  // Those points come from the ONE shared resolver the designer's distance
  // strip measures with (RouteUiHelpers.orderedTripPoints), so this preview can
  // never draw a chain that strip did not measure.
  const calls = [];
  const { win } = runModule({
    RouteUiHelpers: {
      orderedTripPoints: (state) => {
        calls.push(state);
        return [
          { lat: 40.0, lon: -3.0, name: 'Home', kind: 'origin' },
          { lat: 40.5, lon: -3.5, name: 'Mid', kind: 'stop' },
          { lat: 41.0, lon: -4.0, name: 'End', kind: 'destination' },
        ];
      },
      haversineKm: () => 41.2,
    },
  });
  const { canvas, bySel, mapCont } = buildCardTree();
  const state = { origin: 'Home', destinations: ['Mid'], destination: 'End' };
  win.TripMapPreviewCard.refresh(canvas, state, null);

  t.assert(calls.length === 1 && calls[0] === state,
    'the chain comes from the shared RouteUiHelpers.orderedTripPoints resolver (one owner)');
  t.assert(bySel['#td-canvas-map-route'].hidden === false,
    'chain drawn through the SVG fallback layer (no tiles)');
  t.assert(/^M[\s\S]*L/.test(bySel['#td-canvas-map-route-line'].getAttribute('d') || ''),
    'polyline built from the trip points');
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '1 stop · 82.4 km',
    'ONE count of the road, the stops (never the raw node count beside the bar\u2019s'
      + ' own stop count), with the km total from the shared haversine (got "'
      + bySel['[data-bind="canvas-map-coords"]'].textContent + '")');
  t.assert(bySel['[data-bind="canvas-map-hint"]'].textContent === 'Straight line between your trip\u2019s points',
    'hint says it is a straight line, not a routed track');
  t.assert(bySel['#td-canvas-map-empty'].hidden === true, 'empty state hidden');
  t.assert(mapCont.getAttribute('data-tappable') === 'true',
    'chain preview stays tappable (opens the full map)');
  t.assert(bySel['[data-bind="canvas-map-pin"]'].style.display === 'none',
    'decorative pin never overlaps the chain');

  // One known point only -> no chain, but the placed start is a real map and
  // must open in the full read-only viewer exactly like a route preview.
  const { win: win2 } = runModule({
    RouteUiHelpers: { orderedTripPoints: () => [{ lat: 40, lon: -3, name: 'Home' }], haversineKm: () => 1 },
  });
  const locationCalls = [];
  win2.mapLeaflet.renderLocationPreview = function (opts) {
    locationCalls.push(opts);
    opts.host.hidden = false;
    opts.host._tdLeafletMap = { remove: function () {} };
    opts.host._tdLocationMarker = { setLatLng: function () {} };
    return true;
  };
  const { canvas: c2, bySel: b2, mapCont: m2, originHost: o2 } = buildCardTree();
  win2.TripMapPreviewCard.refresh(c2, { origin: 'Home' }, null, { onExpand: function () {} });
  t.assert(b2['#td-canvas-map-route'].hidden === true,
    'a single known point draws no chain');
  t.assert(locationCalls.length === 1 && locationCalls[0].lat === 40 && locationCalls[0].lon === -3
    && locationCalls[0].interactive === false,
    'the start-only map uses the shared private single-location seam');
  t.assert(o2.hidden === false && m2.getAttribute('data-tappable') === 'true',
    'single placed point -> live map + drill-in affordance');
  t.assert(b2['[data-bind="canvas-map-pin"]'].style.display === 'none',
    'live location marker replaces the decorative fallback pin');

  // An applied saved route still wins over the trip's own chain.
  const routeCalls = [];
  const { win: win3 } = runModule({
    RouteUiHelpers: {
      orderedTripPoints: () => { routeCalls.push(1); return []; },
      haversineKm: () => 1,
    },
  });
  const { canvas: c3, bySel: b3 } = buildCardTree();
  win3.TripMapPreviewCard.refresh(c3, { origin: 'Home', destinations: ['Mid'] }, {
    name: 'Sierra Loop', distance: 12.5,
    waypoints: [{ name: 'A', lat: 40.1, lon: -3.1 }, { name: 'B', lat: 40.2, lon: -3.0 }],
  });
  t.assert(routeCalls.length === 0,
    'an applied route short-circuits the trip chain (resolver not consulted)');
  t.assert(b3['[data-bind="canvas-map-coords"]'].textContent === '12.5 km',
    'saved-route distance still comes from the route itself');
});

tester.group('refresh \u2014 a round trip doubles the line and names the shape', (t) => {
  // User report 2026-11-19: the preview read "Straight line \u00B7 7,5 km" beside a
  // WHERE strip reading "15 km round trip". The card printed the ONE-WAY line.
  const { win } = runModule({
    RouteUiHelpers: {
      orderedTripPoints: () => [
        { lat: 40.0, lon: -3.0, name: 'Home' },
        { lat: 40.05, lon: -3.0, name: 'Turn' },
      ],
      haversineKm: () => 7.5,
    },
  });
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refresh(canvas, { origin: 'Home', destination: 'Turn', roundTrip: true }, null);
  t.assert(bySel['[data-bind="canvas-map-stats"]'].textContent === 'Round trip \u00B7 15.0 km',
    'the bar counts the way back and names the shape (got "'
      + bySel['[data-bind="canvas-map-stats"]'].textContent + '")');
  t.assert(bySel['[data-bind="canvas-map-summary"]'].textContent === 'Round trip \u00B7 15.0 km',
    'the collapsed summary states the same total the strip does (got "'
      + bySel['[data-bind="canvas-map-summary"]'].textContent + '")');
  t.assert(bySel['[data-bind="canvas-map-coords"]'].textContent === '15.0 km',
    'the position line quotes the same round-trip distance (got "'
      + bySel['[data-bind="canvas-map-coords"]'].textContent + '")');

  // A ONE-WAY plan is untouched: no doubled number, no shape claim.
  const { canvas: c2, bySel: b2 } = buildCardTree();
  win.TripMapPreviewCard.refresh(c2, { origin: 'Home', destination: 'Turn', roundTrip: false }, null);
  t.assert(b2['[data-bind="canvas-map-stats"]'].textContent === 'Straight line \u00B7 7.5 km',
    'one way still reads the straight-line leg (got "'
      + b2['[data-bind="canvas-map-stats"]'].textContent + '")');

  // An applied route's distance AND duration are one-way figures too.
  const { win: win2 } = runModule({
    RouteUiHelpers: { computeRouteStats: () => ({ dist: 7.5, duration: 2700 }) },
  });
  const { canvas: c3, bySel: b3 } = buildCardTree();
  win2.TripMapPreviewCard.refresh(c3, { origin: 'Home', roundTrip: true }, {
    name: 'Turn and back', distance: 7.5, duration: 2700,
    waypoints: [{ name: 'Home', lat: 40.0, lon: -3.0 }, { name: 'Turn', lat: 40.05, lon: -3.0 }],
  });
  t.assert(b3['[data-bind="canvas-map-stats"]'].textContent === 'Round trip \u00B7 15.0 km \u00B7 1h 30m',
    'a route round trip doubles distance and time (got "'
      + b3['[data-bind="canvas-map-stats"]'].textContent + '")');
});


tester.group('refreshRouteDetails — saved-route details strip', (t) => {
  // No route-helpers bridge: this group isolates the strip's own activity
  // meta + field fallbacks. The bridge path (stats + transport mode) is the
  // next group's job, so the mode suffix cannot leak into these assertions.
  const { win } = runModule(null, { skipRouteHelpers: true });
  const { canvas, bySel } = buildCardTree();
  const route = {
    name: 'Sierra Loop', activity: 'cycling', distance: 12.5, duration: 5400, ascent: 800,
    waypoints: [{ name: 'Start' }, { name: 'Mid' }, { name: 'End' }],
  };
  win.TripMapPreviewCard.refreshRouteDetails(canvas, route);
  t.assert(bySel['#td-canvas-route-details'].hidden === false,
    'details strip revealed');
  t.assert(bySel['#td-route-details-name'].textContent === 'Sierra Loop', 'name');
  t.assert(bySel['#td-route-details-act'].textContent === '🚴 Cycle', 'activity meta');
  t.assert(bySel['#td-route-details-path'].textContent === 'Start → End', 'start → end path');
  // Signed elevation (user request): '800 m' alone gave no clue whether the
  // number was climbed or dropped, and this strip is the only place that
  // prints both side by side.
  t.assert(bySel['[data-bind="rd-ascent"]'].textContent === '+ 800 m',
    'ascent is signed (+ 800 m)');
  t.assert(bySel['[data-bind="rd-descent"]'].textContent === '—',
    'a route with no descent shows the em dash, never "- 0 m"');

  // Descent present → signed the other way, so the pair reads as a profile.
  win.TripMapPreviewCard.refreshRouteDetails(canvas, {
    name: 'Sierra Loop', activity: 'cycling', distance: 12.5, duration: 12600,
    ascent: 800, descent: 750,
    waypoints: [{ name: 'Start' }, { name: 'Mid' }, { name: 'End' }],
  });
  t.assert(bySel['[data-bind="rd-ascent"]'].textContent === '+ 800 m'
    && bySel['[data-bind="rd-descent"]'].textContent === '- 750 m',
    'ascent and descent carry opposite signs');
});

tester.group('refreshRouteDetails — shared stats drive descent + transport mode', (t) => {
  // User request: the designer map card must show DESCENT and the transport
  // mode, computed by the SAME shared RouteUiHelpers.computeRouteStats
  // aggregator the AT Trip Route widget uses (single source of truth).
  const { win } = runModule({
    RouteUiHelpers: {
      computeRouteStats: (route) => ({
        dist: route.distance, ascent: route.ascent, descent: route.descent, duration: route.duration,
        count: (route.waypoints || []).length, legs: [0, 6.2, 12.4],
      }),
      TRANSPORT_EMOJI: { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' },
      TRANSPORT_LABELS: { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' },
    },
  });
  const { canvas, bySel } = buildCardTree();
  const route = {
    name: 'Sierra Loop', activity: 'hiking', transportMode: 'cycle',
    distance: 12.4, duration: 5400, ascent: 800, descent: 420,
    waypoints: [{ name: 'Start' }, { name: 'Mid' }, { name: 'End' }],
  };
  win.TripMapPreviewCard.refreshRouteDetails(canvas, route);
  t.assert(bySel['[data-bind="rd-descent"]'].textContent === '- 420 m',
    'descent shown from the shared stats, signed (- 420 m)');
  t.assert(bySel['#td-route-details-act'].textContent.indexOf('🚴 Bike') !== -1,
    'transport mode rides along in the activity line (Bike)');
  t.assert(bySel['[data-bind="rd-ascent"]'].textContent === '+ 800 m', 'ascent still shown');

  const hikingWalk = Object.assign({}, route, { transportMode: 'walk' });
  win.TripMapPreviewCard.refreshRouteDetails(canvas, hikingWalk);
  t.assert(bySel['#td-route-details-act'].textContent === '🥾 Hike',
    'hiking + walk transport states the movement only once');

  // Legacy routes may omit activity or carry a decorated activity label while
  // retaining transportMode. activityMeta() falls back to Hike, so walk must
  // not come back as a second, contradictory Foot-hiking label.
  const decoratedHike = Object.assign({}, route, { activity: 'Hike 🎾', transportMode: 'walk' });
  win.TripMapPreviewCard.refreshRouteDetails(canvas, decoratedHike);
  t.assert(bySel['#td-route-details-act'].textContent === '🥾 Hike',
    'decorated Hike activity + walk transport states the movement only once');
  const legacyWalk = Object.assign({}, route, { transportMode: 'walk' });
  delete legacyWalk.activity;
  win.TripMapPreviewCard.refreshRouteDetails(canvas, legacyWalk);
  t.assert(bySel['#td-route-details-act'].textContent === '🥾 Hike',
    'legacy route with only walk transport does not append Foot-hiking');

  // Unknown mode / absent bridge → no mode suffix; descent falls back to —.
  const { win: win2 } = runModule(null, { skipRouteHelpers: true });
  const { canvas: c2, bySel: b2 } = buildCardTree();
  win2.TripMapPreviewCard.refreshRouteDetails(c2, {
    name: 'Plain', activity: 'hiking', distance: 5, duration: 1800, ascent: 100,
    waypoints: [{ name: 'Start' }, { name: 'End' }],
  });
  t.assert(b2['#td-route-details-act'].textContent === '🥾 Hike',
    'no mode suffix without a known transport mode (card activity map uses 🥾 for hiking)');
  t.assert(b2['[data-bind="rd-descent"]'].textContent === '—',
    'descent unknown → em dash (never fabricated)');
});

tester.group('initRouteMap — no Leaflet → false; live map init + fitBounds', (t) => {
  const { win } = runModule();
  const { canvas, host } = buildCardTree();
  const route = {
    waypoints: [
      { name: 'A', lat: 40.1, lon: -3.1 },
      { name: 'B', lat: 40.2, lon: -3.0 },
    ],
  };
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, route) === false,
    'returns false without window.L (SVG fallback path)');

  let fitCalls = 0;
  let removeCalls = 0;
  win.L = {
    map: function () { return { fitBounds: function () { fitCalls++; }, remove: function () { removeCalls++; } }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () {}, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () {}, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, route) === true,
    'live map init returns true with Leaflet');
  t.assert(host.hidden === false, 'host revealed');
  t.assert(host._tdLeafletMap && fitCalls === 1, 'map created + fitBounds called');
  t.assert(host._tdLeafletPolyline && host._tdLeafletMarkers.length === 2,
    'polyline + start/end markers stored');
});

tester.group('initRouteMap — teardown removes stale host; container map survives no-route', (t) => {
  const { win } = runModule();
  const { canvas, host, mapCont } = buildCardTree();
  const route = {
    waypoints: [
      { name: 'A', lat: 40.1, lon: -3.1 },
      { name: 'B', lat: 40.2, lon: -3.0 },
    ],
  };
  win.L = {
    map: function () { return { fitBounds: function () {}, remove: function () {} }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () {}, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () {}, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  win.TripMapPreviewCard.initRouteMap(canvas, route);
  const map = host._tdLeafletMap;
  let removed = false;
  map.remove = function () { removed = true; };
  // No-route teardown: stale host map is removed + hidden, container map survives.
  const contMap = { remove: function () {} };
  mapCont._leafletMap = contMap;
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, null) === false,
    'no-route teardown returns false');
  t.assert(removed === true, 'stale host Leaflet map removed');
  t.assert(host.hidden === true, 'host hidden again');
  t.assert(host._tdLeafletMap === null, 'host map handle cleared');
  t.assert(mapCont._leafletMap === contMap,
    'container-level origin map SURVIVES the no-route teardown (blank-preview fix)');
  // Route-drawn branch kills the container map (no stacked tile layers).
  win.TripMapPreviewCard.initRouteMap(canvas, route);
  t.assert(mapCont._leafletMap === null,
    'route-drawn branch removes the container-level map');
});

tester.group('initRouteMap — in-place route-swap branch (existing map updates)', (t) => {
  const { win } = runModule();
  const { canvas, host } = buildCardTree();
  const routeA = { waypoints: [{ name: 'A', lat: 40.1, lon: -3.1 }, { name: 'B', lat: 40.2, lon: -3.0 }] };
  const routeB = { waypoints: [{ name: 'C', lat: 41.0, lon: -4.0 }, { name: 'D', lat: 41.1, lon: -4.1 }] };
  let setLatLngsCalls = 0;
  let setLatLngCalls = 0;
  win.L = {
    map: function () { return { fitBounds: function () {}, remove: function () {} }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () { setLatLngsCalls++; }, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () { setLatLngCalls++; }, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, routeA) === true, 'first route draws a fresh map');
  t.assert(setLatLngsCalls === 0, 'fresh draw uses the constructor path');
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, routeB) === true, 'second route reuses the map');
  t.assert(setLatLngsCalls === 1 && setLatLngCalls === 2,
    'route swap updates the polyline + both markers in place (no re-init)');
});

tester.group('refresh — live-Leaflet path hides the SVG fallback layer', (t) => {
  const { win } = runModule();
  const { canvas, bySel } = buildCardTree();
  const route = {
    name: 'Ridge Loop', distance: 5, waypoints: [
      { name: 'A', lat: 40.1, lon: -3.1 }, { name: 'B', lat: 40.2, lon: -3.0 },
    ],
  };
  win.L = {
    map: function () { return { fitBounds: function () {}, remove: function () {} }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () {}, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () {}, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  win.TripMapPreviewCard.refresh(canvas, { origin: 'A' }, route);
  t.assert(bySel['#td-canvas-map-route'].hidden === true,
    'live tile map renders — SVG fallback layer hidden');
});

tester.group('initRouteMap — re-creates a missing host (edge case)', (t) => {
  const { win } = runModule();
  const { card, mapCont } = buildCardTree();
  // Canvas WITHOUT the host — the module must re-create it via
  // document.createElement + insertBefore.
  const created = [];
  const canvas = {
    querySelector(sel) {
      if (sel === '#td-canvas-map-card') return card;
      if (sel === '#td-canvas-map-card .td-insp-map') return mapCont;
      return null; // #td-canvas-leaflet-host missing
    },
  };
  const doc = {
    createElement: function () { const el = makeEl('recreated-host'); created.push(el); return el; },
  };
  const sb = { window: win, document: doc, console: console };
  vm.createContext(sb);
  vm.runInContext(MODULE_SRC, sb);
  const route = { waypoints: [{ name: 'A', lat: 40.1, lon: -3.1 }, { name: 'B', lat: 40.2, lon: -3.0 }] };
  win.L = {
    map: function () { return { fitBounds: function () {}, remove: function () {} }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () {}, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () {}, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, route) === true,
    'route still draws when the host was missing');
  t.assert(created.length === 1 && created[0].id === 'td-canvas-leaflet-host'
    && created[0]._tdLeafletMap,
    'host re-created with the right id + live map');
});

tester.group('window.TripMapPreviewCard API surface', (t) => {
  const { win } = runModule();
  t.assert(typeof win.TripMapPreviewCard.TEMPLATE === 'string' && win.TripMapPreviewCard.TEMPLATE.length > 100,
    'TEMPLATE is a non-trivial string');
  for (const fn of ['refresh', 'refreshRouteDetails', 'initRouteMap']) {
    t.assert(typeof win.TripMapPreviewCard[fn] === 'function', fn + ' is a function');
  }
});

tester.group('initRouteMap — delegates the private map to the shared renderer', (t) => {
  // The card no longer builds its own Leaflet map: the drawing — lazy
  // Leaflet load, base layer, canonical polyline, start/end glyphs,
  // fit-to-bounds — is mapLeaflet.renderMiniRouteMap. This group pins the
  // delegation; the renderer's own behaviour is asserted in
  // mapLeaflet.tests.js.
  let bootCalls = 0;
  let lastBootOpts = null;
  const win = {
    L: null,
    console: console,
    mapLeaflet: {
      renderMiniRouteMap(opts) {
        bootCalls++;
        lastBootOpts = opts;
        if (!win.L) return false;
        opts.host._tdLeafletMap = { fitBounds: function () {}, remove: function () {} };
        opts.host.hidden = false;
        return true;
      },
    },
  };
  const sb = { window: win, document: { createElement: function () { return makeEl('created'); } }, console: console };
  vm.createContext(sb);
  vm.runInContext(MODULE_SRC, sb);
  const { canvas, bySel } = buildCardTree();
  const route = {
    id: 'r1', name: 'Sierra Loop', activity: 'hiking',
    waypoints: [
      { name: 'Waypoint 1', lat: 40.1, lon: -3.1 },
      { name: 'Waypoint 2', lat: 40.2, lon: -3.0 },
    ],
  };
  // First call: the renderer reports no Leaflet → SVG fallback, but the
  // card HAS handed it the host + points.
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, route) === false,
    'no Leaflet → initRouteMap returns false (SVG fallback)');
  t.assert(bootCalls === 1 && lastBootOpts && lastBootOpts.points.length === 2
    && lastBootOpts.host === bySel['#td-canvas-leaflet-host'],
    'the card hands its host + coordinate points to the shared renderer');
  // The stops ride along too, resolved by the shared rule, so the card pins the
  // same points the Trip Route panel does (user request).
  t.assert(Array.isArray(lastBootOpts.stops) && lastBootOpts.stops.length === 2
    && lastBootOpts.stops[1].name === 'Waypoint 2' && lastBootOpts.stops[1].index === 1,
    'the card hands the renderer its stops: ' + JSON.stringify(lastBootOpts.stops));
  // Teardown path (no route / <2 coord waypoints) must NOT boot a map.
  const beforeTeardown = bootCalls;
  win.TripMapPreviewCard.initRouteMap(canvas, { waypoints: [{ name: 'Only' }] });
  t.assert(bootCalls === beforeTeardown,
    'no-route teardown does not boot a preview map');
  // With Leaflet available the shared renderer reports a live host map.
  win.L = {
    map: function () { return { fitBounds: function () {}, remove: function () {} }; },
    tileLayer: function () { return { addTo: function () {} }; },
    polyline: function () { const p = { setLatLngs: function () {}, addTo: function () { return p; } }; return p; },
    marker: function () { const m = { setLatLng: function () {}, addTo: function () { return m; } }; return m; },
    divIcon: function (o) { return o; },
    latLngBounds: function () { return {}; },
  };
  t.assert(win.TripMapPreviewCard.initRouteMap(canvas, route) === true,
    'with Leaflet the shared renderer reports a live map');
  t.assert(bySel['#td-canvas-leaflet-host'].hidden === false
    && bySel['#td-canvas-leaflet-host']._tdLeafletMap,
    'the shared renderer marks the host live');
});

tester.group('F16: details strip honours the unit preference + descent fallback', (t) => {
  const { win } = runModule({
    Units: {
      formatDistance: (km) => (km * 0.621371).toFixed(1) + ' mi',
      formatElevation: (m) => Math.round(m * 3.28084).toLocaleString('en-US') + ' ft',
    },
  });
  const { canvas, bySel } = buildCardTree();
  win.TripMapPreviewCard.refreshRouteDetails(canvas, {
    name: 'Imperial Loop', activity: 'hiking',
    distance: 10, duration: 3600, ascent: 500, descent: 300,
    waypoints: [{ name: 'Start' }, { name: 'End' }],
  });
  t.assert(bySel['[data-bind="rd-ascent"]'].textContent === '+ 1,640 ft',
    'ascent rendered in the user\'s unit (feet), signed');
  // F16: descent now falls back to route.descent (it had none before).
  t.assert(bySel['[data-bind="rd-descent"]'].textContent === '- 984 ft',
    'descent falls back to route.descent and uses the unit preference');
});

tester.group('F11: preview map uses the shared basemap', (t) => {
  t.assert(/createBaseLayer\(window\.L, activeTileId\(\)\)/.test(MAP_LEAFLET_SRC),
    'the preview map layer comes from the shared tile config (honours the user choice)');
  t.assert(/renderMiniRouteMap: renderMiniRouteMap/.test(MAP_LEAFLET_SRC)
    && /renderMiniRouteMap\(\{[\s\S]{0,200}?points: linePts\.length >= 2 \? linePts : routePts/.test(MODULE_SRC),
    'the card renders its private map through the shared mapLeaflet owner');
});

tester.group('v10: preview map draws the canonical route line', (t) => {
  t.assert(/createRoutePolyline\(latlngs, \{ weight: weight \}\)/.test(MAP_LEAFLET_SRC),
    'the route line comes from the shared mapLeaflet.createRoutePolyline owner');
  t.assert(MODULE_SRC.indexOf("color: '#10b981'") === -1
    && !/window\.L\.map\(host/.test(MODULE_SRC),
    'no private route-line colour or private Leaflet map remains on the card');
});

tester.group('preview plots the ROUTE\u2019s own geometry, not a straight line between stops', (t) => {
  // User report: loading a route with a calculated line drew a straight line
  // between its stops. The preview must plot routeFeature.geometry (the ORS
  // polyline) whenever the route carries one — the same source the stats and
  // the exporters read.
  const calls = [];
  const win = {
    L: { latLngBounds: () => ({}) },
    console: console,
    mapLeaflet: {
      renderMiniRouteMap(opts) { calls.push(opts); opts.host._tdLeafletMap = { fitBounds() {}, remove() {} }; return true; },
    },
  };
  const sb = { window: win, document: { createElement: () => makeEl('created') }, console: console };
  vm.createContext(sb);
  // The card resolves its dynamic copy through the shared i18n bridge, exactly
  // like runModule does — refresh() needs resolveText to exist, and the SVG
  // fallback projects through RouteUiHelpers.projectRouteSvg.
  vm.runInContext(BRIDGE_SRC, sb, { filename: 'i18n-bridge.mjs' });
  vm.runInContext(ROUTE_HELPERS_SRC, sb, { filename: 'route-ui-helpers.mjs' });
  vm.runInContext(MODULE_SRC, sb);
  const { canvas, card } = buildCardTree();
  const route = {
    id: 'r1', name: 'Ridge Loop', activity: 'hiking',
    waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 41.0, lon: -4.0 }],
    routeFeature: { geometry: { coordinates: [
      [-3.0, 40.0], [-3.02, 40.01], [-3.04, 40.03], [-3.5, 40.5], [-4.0, 41.0],
    ] } },
  };
  win.TripMapPreviewCard.refresh(canvas, { origin: 'A' }, route);
  t.assert(calls.length === 1, 'the preview map is drawn once');
  const pts = calls[0].points;
  t.assert(pts.length === 5,
    'the map is handed the route\'s calculated line, not its 2 stops (got ' + pts.length + ')');
  t.assert(pts[1].lat === 40.01 && pts[1].lon === -3.02,
    'the extra vertices are the geometry coordinates in [lon, lat] order');
  t.assert(pts[0].lat === 40.0 && pts[4].lat === 41.0,
    'the line still starts and ends at the route\'s own endpoints');

  // The SVG fallback (no Leaflet) plots the SAME line, decimated to what a
  // 100\u00d7100 thumbnail can show. A router polyline can carry thousands of
  // vertices; the shape must survive without the DOM attribute exploding.
  const many = [];
  for (let i = 0; i < 900; i++) many.push([-3 - i / 900, 40 + i / 900]);
  const thin = { id: 'r2', waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }],
    routeFeature: { geometry: { coordinates: many } } };
  const tree2 = buildCardTree();
  // No live map this time (no Leaflet in the host) → the SVG layer draws.
  win.mapLeaflet.renderMiniRouteMap = () => false;
  win.TripMapPreviewCard.refresh(tree2.canvas, { origin: 'A' }, thin);
  const d = tree2.bySel['#td-canvas-map-route-line'].getAttribute('d') || '';
  const segs = (d.match(/L/g) || []).length;
  t.assert(segs > 0 && segs <= 200,
    'a 900-vertex line is thinned for the SVG fallback, not dumped raw (' + segs + ' segments)');

  // No geometry → the stops ARE the line (a hand-drawn route, or the trip's
  // own chain), and the card still says so out loud.
  const plain = buildCardTree();
  win.mapLeaflet.renderMiniRouteMap = (opts) => { calls.push(opts); return true; };
  win.TripMapPreviewCard.refresh(plain.canvas, { origin: 'A' },
    { id: 'r3', name: 'Hand drawn', waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] });
  t.assert(calls.length === 2 && calls[1].points.length === 2,
    'a route with no line geometry keeps its waypoints as the drawn shape');
});

// ─── Async: the calculate / save action path ────────────────────────────────
// calculateRoute is promise-based, so these groups run in an async chain that
// reports at the very end (the sync groups above already collected theirs).
(async function runActionGroups() {
  await tester.groupAsync('calculateRoute — routes the manual chain through the shared MapRouter', async (t) => {
    const calls = [];
    const gpxCalls = [];
    const { win } = runModule({
      RouteUiHelpers: {
        orderedTripPoints: () => [
          { lat: 40, lon: -3, name: 'Start' },
          { lat: 40.5, lon: -3.5, name: 'Mid' },
          { lat: 41, lon: -4, name: 'End' },
        ],
      },
      MapRouter: {
        requestRoute: (o) => {
          calls.push(o);
          return Promise.resolve({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [[-3, 40, 100], [-3.5, 40.5, 200], [-4, 41, 150]] },
            properties: { summary: { distance: 12500, duration: 5400, ascent: 480 } },
          });
        },
      },
      mapLeaflet: { buildGpx: (o) => { gpxCalls.push(o); return '<gpx/>'; } },
    });
    const route = await win.TripMapPreviewCard.calculateRoute({ activity: 'hike', tripName: 'Sierra Loop' }, {});

    t.assert(calls.length === 1, 'exactly one routing request');
    t.assert(calls[0].coordinates.length === 3
      && calls[0].coordinates[0][0] === -3 && calls[0].coordinates[0][1] === 40,
      'coordinates are GeoJSON [lon, lat] in chain order');
    t.assert(calls[0].elevation === true && calls[0].activity === 'hike',
      'elevation + the trip activity ride the request');
    t.assert(!!route && !!route.routeFeature
      && route.routeFeature.geometry.type === 'LineString',
      'the result carries the ORS geometry (routeFeature)');
    t.assert(route.distance === 12.5 && route.duration === 5400 && route.ascent === 480,
      'distance (km) / duration (s) / ascent (m) come from the ORS summary');
    t.assert(route.activity === 'hiking' && route.transportMode === 'walk',
      'designer activity maps to the route vocabulary + transport mode');
    t.assert(route.waypoints.length === 3 && route.waypoints[0].name === 'Start',
      'the full chain rides as the route waypoints');
    t.assert(route.gpx === '<gpx/>' && gpxCalls.length === 1 && gpxCalls[0].track.length === 3,
      'a literal GPX is built from the geometry via the shared writer');
    t.assert(route.inline === true && route.id == null,
      'inline route: flagged inline, no library id');
  });

  await tester.groupAsync('calculateRoute — honest nulls (no chain, no router, failed request)', async (t) => {
    const noChain = runModule({ RouteUiHelpers: { orderedTripPoints: () => [{ lat: 40, lon: -3 }] } });
    t.assert(await noChain.win.TripMapPreviewCard.calculateRoute({ activity: 'hike' }, {}) === null,
      'a single located point calculates nothing');

    const noRouter = runModule({
      RouteUiHelpers: { orderedTripPoints: () => [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] },
    });
    t.assert(await noRouter.win.TripMapPreviewCard.calculateRoute({}, {}) === null,
      'no MapRouter → null (never a fabricated route)');

    const toasts = [];
    const failing = runModule({
      RouteUiHelpers: { orderedTripPoints: () => [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] },
      MapRouter: {
        requestRoute: () => Promise.reject(Object.assign(new Error('down'), { code: 'UNAVAILABLE' })),
        classifyError: () => ({ code: 'UNAVAILABLE', key: 'panel.map.serviceUnavailable', fallback: 'Service unavailable', level: 'warn' }),
      },
      globalShowToast: (m, l) => toasts.push({ m, l }),
    });
    t.assert(await failing.win.TripMapPreviewCard.calculateRoute({}, {}) === null,
      'a failed routing request resolves null');
    t.assert(toasts.length === 1 && toasts[0].l === 'warn',
      'the failure surfaces one classified toast');
  });

  await tester.groupAsync('overlay actions — visibility + click hands the route to the host', async (t) => {
    const { win } = runModule({
      RouteUiHelpers: {
        orderedTripPoints: () => [{ lat: 40, lon: -3, name: 'A' }, { lat: 41, lon: -4, name: 'B' }],
      },
      MapRouter: {
        requestRoute: () => Promise.resolve({
          geometry: { coordinates: [[-3, 40, 1], [-4, 41, 2]] },
          properties: { summary: { distance: 2000, duration: 600, ascent: 10 } },
        }),
      },
      mapLeaflet: { buildGpx: () => '<gpx/>' },
    });
    const { canvas, bySel } = buildCardTree();
    const applied = [];
    win.TripMapPreviewCard.refresh(canvas, { origin: 'A', destination: 'B' }, null, {
      getState: () => ({ activity: 'hike' }),
      onCalculated: (r) => applied.push(r),
    });
    const calcBtn = bySel['[data-bind="canvas-map-calc"]'];
    const saveBtn = bySel['[data-bind="canvas-map-save"]'];
    t.assert(calcBtn.hidden === false, 'calculate shows for a manual chain with no route applied');
    t.assert(saveBtn.hidden === true, 'save stays hidden until an inline route is applied');

    const click = calcBtn._clicks.filter((c) => c.type === 'click').pop();
    t.assert(!!click, 'the calculate button is wired');
    click.fn({ preventDefault() {}, stopPropagation() {} });
    await new Promise((r) => setTimeout(r, 0));
    t.assert(applied.length === 1 && !!applied[0].routeFeature,
      'the click routes and hands the finished route to the host');

    // Inline route applied → save shows, calculate hides. Library route → both hide.
    win.TripMapPreviewCard.refresh(canvas, { origin: 'A', destination: 'B' },
      { id: '', name: 'Inline', waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] },
      { getState: () => ({ activity: 'hike' }), onSave: () => {} });
    t.assert(calcBtn.hidden === true && saveBtn.hidden === false,
      'an inline route swaps calculate for save');
    win.TripMapPreviewCard.refresh(canvas, { origin: 'A', destination: 'B' },
      { id: 'sr-1', name: 'Library', waypoints: [{ lat: 40, lon: -3 }, { lat: 41, lon: -4 }] },
      { getState: () => ({ activity: 'hike' }) });
    t.assert(calcBtn.hidden === true && saveBtn.hidden === true,
      'a library route offers neither action');

    // A host that never supplies handlers gets no buttons (no dead actions).
    // Fresh card: the wired flag is per-card, so this mirrors a host that
    // mounts the template but has nothing to apply the route to.
    const tree2 = buildCardTree();
    win.TripMapPreviewCard.refresh(tree2.canvas, { origin: 'A', destination: 'B' }, null);
    t.assert(tree2.bySel['[data-bind="canvas-map-calc"]'].hidden === true
      && tree2.bySel['[data-bind="canvas-map-save"]'].hidden === true,
      'no host handlers → no action buttons');
  });


  await tester.groupAsync('action bar — the retired download / Cached action', async (t) => {
    // RETIRED (user request): this card used to carry a third action —
    // ⬇️ Download map / 💾 Cached — over the shared SW tile cache. The Trip
    // Designer's Offline & freshness card is now the ONE surface that reports
    // and manages the trip's offline map area, so the same control here said
    // the same thing twice and priced it differently (this card measured the
    // ROUTE's bbox, that card the TRIP's). These pins keep it retired: the
    // markup, the wiring and the module's controller are all gone, while the
    // bar's remaining job still runs.
    const { win } = runModule();
    const T = win.TripMapPreviewCard.TEMPLATE;
    t.assert(T.indexOf('canvas-map-cache') === -1 && T.indexOf('canvas-map-cache-label') === -1,
      'the download / Cached button is gone from the card markup');
    t.assert(T.indexOf('canvas-map-cache-hint') === -1 && T.indexOf('td-cma-est') === -1,
      '...and so is the offline-cost node it painted');
    t.assert(T.indexOf('canvas-map-calc') !== -1 && T.indexOf('canvas-map-save') !== -1
      && T.indexOf('canvas-map-stats') !== -1,
      'calculate / save / the summary they act on all remain');
    const src = fs.readFileSync(path.join(__dirname, 'TripMapPreviewCard.mjs'), 'utf8');
    t.assert(!/offlineActionFor|cardCacheTarget|_tdCachePts|_tdCacheRoute/.test(src),
      'no private cache controller is left in the card module');
    t.assert(!/warmRouteTiles|clearRouteCache|isRouteCached/.test(src),
      'the card no longer reads or writes the tile cache at all');
    // The preview's own drawing shares the refresh path the retired button was
    // wired into, so a card with a route must still render without it.
    const tree = buildCardTree();
    win.TripMapPreviewCard.refresh(tree.canvas, { origin: 'A' },
      { id: 'r1', waypoints: [{ lat: 40.0, lon: -3.0 }, { lat: 41.0, lon: -4.0 }] });
    await new Promise((r) => setTimeout(r, 0));
    t.assert(tree.bySel['#td-canvas-map-route-line'].getAttribute('d') !== null
      || tree.host._tdLeafletMap !== null,
      'the preview still draws the route with no download action present');
  });

  tester.group('actionState — a route with no directions still offers Calculate', (t) => {
    // User report 2026-12-05: "we are missing the calculate direction cta". A
    // SAVED manual chain (waypoints, no steps) hid the only action that could
    // turn it into directions, because the rule asked "is there a route?"
    // instead of "was it calculated?".
    const { win } = runModule({});
    const api = win.TripMapPreviewCard;
    const two = [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }];
    t.assert(api.actionState({ calcReady: true, points: two }).canCalculate === true,
      'no route at all → Calculate is offered');
    const calculated = { id: '', waypoints: two, distance: 12, steps: [{ instruction: 'Go' }] };
    t.assert(api.actionState({ calcReady: true, points: two, route: calculated }).canCalculate === false,
      'a route WITH directions is not offered Calculate again (View steps owns it)');
    const manual = { id: '', waypoints: two, manual: true, statsSource: 'estimated', steps: [] };
    t.assert(api.actionState({ calcReady: true, points: two, route: manual }).canCalculate === true,
      'a manual chain has nothing to view, so Calculate is the one useful action');
    const library = { id: 'sr-1', waypoints: two };
    const libState = api.actionState({ calcReady: true, saveReady: true, points: two, route: library });
    t.assert(libState.canCalculate === true,
      'a library record saved without steps still offers Calculate');
    t.assert(libState.canSave === false, '...and not the write it already has');
    t.assert(api.actionState({ calcReady: true, points: [{ lat: 1, lon: 2 }], route: manual }).canCalculate === false,
      'one located point never offers it');
    t.assert(api.actionState({ calcReady: true, points: two, route: { id: '', waypoints: two, legs: [{ steps: [{ instruction: 'Turn' }] }] } }).canCalculate === false,
      'steps stored on the legs count as directions');
  });

  tester.report();
})().catch((e) => { console.error(e); process.exitCode = 1; });
