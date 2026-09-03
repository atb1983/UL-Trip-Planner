/**
 * ActiveTripFullWidget.tests.js — Active Trip & Launch widget tests.
 *
 * Coverage:
 *   1. Static source check — compact mode + registry registration.
 *   2. Compact mode (Focus-grid slot): head + Go/No-Go + launch CTA, no tabs.
 *   3. Full mode (right inspector): tabbed panel, no compact chrome.
 *   4. Launch CTA click routes through globalDeployMission.
 *
 * Run:    node src/views/widgets/ActiveTripFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ActiveTripFullWidget.mjs'), 'utf8');

/** Slot mock: captures innerHTML + a card with addEventListener/fire. */
function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _card: null,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '.at-card') return this._card;
      if (this._els && Object.prototype.hasOwnProperty.call(this._els, sel)) return this._els[sel];
      return null;
    },
    querySelectorAll() { return []; },
    _els: {},
  };
  slot._card = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    closest() { return null; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const deployCalls = { count: 0 };
  const panelCalls = [];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    globalDeployMission: opts.deployMission !== false ? function () { deployCalls.count++; } : undefined,
    globalShowPanel: function (p) { panelCalls.push(p); },
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { id: '', textContent: '', appendChild() {}, setAttribute() {} }; }, getElementById() { return null; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, deployCalls: deployCalls, panelCalls: panelCalls, storage: storage };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ActiveTripFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements');
    t.assert(/window\.mountActiveTripFull\s*=/.test(mjsSrc),
      'mount function attached to window.mountActiveTripFull');
    t.assert(/WidgetRegistry\.register\('ActiveTripFull'/.test(mjsSrc),
      'registered as ActiveTripFull in WidgetRegistry');
    // Compact Focus-card mode (user request: ActiveTrip widget in the Focus
    // grid on the depart step) — branch + card chrome + launch CTA.
    t.assert(/props\.compact\)/.test(mjsSrc),
      'compact mode branch exists');
    t.assert(/\.atf-compact \{/.test(mjsSrc),
      'compact card chrome styled');
    t.assert(/atf-launch-btn/.test(mjsSrc),
      'compact card carries the launch CTA');
    t.assert(mjsSrc.indexOf('id="atf-launch-btn"') === -1,
      'launch CTA no longer carries the atf-launch-btn id (class-only, user request)');
    // User request: no dummy data. The panel must not hardcode mockup
    // values — fabricated gear, times, distances, or telemetry.
    ['9.35 kg', 'Montbell Plasma', 'Snoqualmie', 'Kendall Katwalk', 'Cascades Quad',
      'Garmin inReach', '14h 42m', 'Pacific Crest Trail', '96% Maps', '5.40 kg', '2.10 kg']
      .forEach(function (dummy) {
        t.assert(mjsSrc.indexOf(dummy) === -1,
          'dummy data removed from source: ' + dummy);
      });
    t.assert(/_getWeather\(\)/.test(mjsSrc) && /_getGearPack\(\)/.test(mjsSrc)
      && /_getRoute\(\)/.test(mjsSrc),
      'real-data helpers wired (weather / gear / route)');
    // User request: remove Share Plan from the right panel footer — the
    // plan is shared from the trip card's ⋯ menu (data-at-action="share").
    t.assert(mjsSrc.indexOf('atf-share-btn') === -1 && mjsSrc.indexOf('Share Plan') === -1,
      'Share Plan button removed from the footer');
    t.assert(mjsSrc.indexOf('atf-sos-btn') !== -1,
      'Emergency SOS button stays in the footer');
    // Reskin (user request: match conditions card .td-insp-card deep glass aesthetic).
    // The widget now uses the deep slate conditions palette (rgba(15, 23, 42) / rgba(8, 14, 28))
    // instead of flat near-black fills, and the legacy markers are gone.
    t.assert(/\.atf-widget \{[^}]*background:rgba\(15, 23, 42, 0\.95\)/.test(mjsSrc),
      'atf-widget base uses the conditions glass background');
    t.assert(/\.atf-solar-hero \{[^}]*rgba\(15, 23, 42, 0\.85\)/.test(mjsSrc),
      'solar hero uses the conditions gradient');
    t.assert(/\.atf-footer \{[^}]*rgba\(15, 23, 42, 0\.95\)/.test(mjsSrc),
      'footer uses the conditions glass');
    t.assert(mjsSrc.indexOf('rgba(7, 10, 19') === -1 && mjsSrc.indexOf('rgba(2, 6, 23') === -1
      && mjsSrc.indexOf('#0b1329') === -1,
      'near-black fills removed from the widget chrome');
  });

  await tester.group('compact mode renders the Focus card (head + go/no-go + launch CTA)', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"name":"Sierra Loop"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-compact') !== -1,
      'compact wrapper class applied');
    t.assert(html.indexOf('Sierra Loop') !== -1,
      'trip name rendered in the card head');
    t.assert(html.indexOf('atf-gonogo-grid') !== -1,
      'Go/No-Go pillars rendered');
    t.assert(html.indexOf('atf-launch-btn') !== -1 && html.indexOf('START TRIP') !== -1,
      'launch CTA rendered');
    t.assert(html.indexOf('atf-tabs-bar') === -1,
      'compact card omits the full tab bar');
  });

  await tester.group('full mode (right inspector) keeps the tabbed panel', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"name":"Sierra Loop"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-tabs-bar') !== -1,
      'full widget renders the tabs bar');
    t.assert(html.indexOf('atf-compact') === -1,
      'full widget does NOT use the compact chrome');
  });

  await tester.group('full widget renders REAL data (weather, gear, confirm)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', activity: 'hike', startDate: '2026-08-16', distance: 24 }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Quilt': false }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 14, condition: 'Clear', rain: 0, wind: 6 },
          sunrise: '05:14', sunset: '20:24',
          sunriseRaw: 1787000000, sunsetRaw: 1787050000,
          days: [{ peak: { temp: 18 }, cold: { temp: 6 } }],
        };
      },
    };
    sb.sandbox.window.lastApiResult = {
      totalList: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450, _badge: 'must' },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
      score: 86,
      advice: [],
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Sierra Loop') !== -1,
      'real trip name rendered');
    t.assert(html.indexOf('Clear (0%)') !== -1,
      'weather pillar shows the real condition + precip');
    t.assert(html.indexOf('50% Pkd') !== -1,
      'gear pillar shows the real packed % (1/2 packed)');
    t.assert(html.indexOf('86/100') !== -1,
      'safety pillar shows the real readiness score');
    t.assert(html.indexOf('✓ Ready') !== -1,
      'prep pillar shows both confirmations');
    t.assert(html.indexOf('05:14') !== -1 && html.indexOf('20:24') !== -1,
      'real sunrise/sunset rendered in the solar hero');
    t.assert(html.indexOf('Puffy Jacket') !== -1 && html.indexOf('Quilt') !== -1,
      'real gear items rendered in the pack tab');
    t.assert(html.indexOf('data-weight="450"') !== -1,
      'gear rows carry real weights for the math wiring');
    t.assert(html.indexOf('📍 24.0 km') !== -1,
      'route badge uses the real draft distance');
  });

  await tester.group('full widget shows honest empty states when data is absent', (t) => {
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('My Trip') !== -1,
      'no fabricated trip name — neutral fallback');
    t.assert(html.indexOf('Unavailable') !== -1,
      'weather pillar says Unavailable instead of fake conditions');
    // Item 24: the Daylight & Departure Window shows a Strategy badge instead
    // of a bare "no data" line when live solar data is missing.
    t.assert(html.indexOf('☀️ Weather data unavailable') === -1,
      'solar hero no longer reads the bare no-data line');
    t.assert(html.indexOf('> Strategy</span>') !== -1,
      'solar hero shows the gold Strategy badge when solar data is missing');
    t.assert(html.indexOf('No gear items yet') !== -1,
      'pack tab explains the empty pack');
    t.assert(html.indexOf('No route waypoints yet') !== -1 || html.indexOf('No saved route applied') !== -1,
      'route surfaces show the real empty state');
  });

  // User request: the widget shows real trip-summary info — pre-deploy it
  // reads as a countdown + itinerary meta (destination, activity, duration,
  // distance, packed %); once LIVE it shows elapsed time, next waypoint,
  // route and hydration summaries.
  await tester.group('trip status: pre-deploy shows the countdown + itinerary meta (full + compact)', (t) => {
    const future = new Date(Date.now() + 2 * 86400000 + 6 * 3600000);
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', destination: 'Sierra Loop',
          activity: 'hike', durationDays: 2, distance: 24,
          startDate: future.toISOString(),
        }),
        'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Quilt': false }),
      },
    });
    sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
    sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    sb.sandbox.window.lastApiResult = {
      totalList: [
        { name: 'Tent', category: 'Shelter', weight: 1800 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // Full (inspector) panel — status card sits at the top of the briefing.
    const fullSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(fullSlot, {});
    const fullHtml = fullSlot._innerHTML;
    t.assert(fullHtml.indexOf('Trip Status') !== -1,
      'full: Trip Status card renders');
    t.assert(fullHtml.indexOf('⏳ 2d') !== -1,
      'full: countdown to start renders (found ' + (fullHtml.match(/⏳[^<]*/) || ['none'])[0] + ')');
    t.assert(fullHtml.indexOf('Until departure') !== -1 && fullHtml.indexOf('🏁 Sierra Loop') !== -1,
      'full: countdown sub reads Until departure + destination');
    t.assert(fullHtml.indexOf('🥾 Hike') !== -1 && fullHtml.indexOf('⏱ 2d') !== -1
      && fullHtml.indexOf('📍 24.0 km') !== -1 && fullHtml.indexOf('🎒 50% packed') !== -1,
      'full: itinerary chips carry activity / duration / distance / packed %');

    // Compact (Focus-card) — one glanceable strip under the head.
    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true });
    const compactHtml = compactSlot._innerHTML;
    t.assert(compactHtml.indexOf('atf-status--compact') !== -1 && compactHtml.indexOf('⏳ 2d') !== -1,
      'compact: status strip shows the countdown');
    t.assert(compactHtml.indexOf('🏁 Sierra Loop') !== -1,
      'compact: status strip shows the destination');
  });

  await tester.group('trip status: active shows elapsed time, next waypoint, route + hydration summaries', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        // Deployed ~3h 12m ago → elapsed hero reads "3h 12m".
        'mission_deployed_at': String(Date.now() - (3 * 3600 + 12 * 60) * 1000),
      },
    });
    sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
    sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    // Shared hydration math bridge (the real one is set by the
    // HydrationTrackerFull widget; here a stub stands in for it).
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: function () { return { duration: 4, activity: 'hike' }; },
      calculate: function () {
        return { totalWater: 3.4, perPersonWaterRate: 0.42, totalCalories: 1850, electrolytes: 4, foodKg: 0.8 };
      },
    };
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{
          id: 'r1', distance: 24,
          waypoints: [
            { name: 'Trailhead', distance: 0, elevation: 2000 },
            { name: 'Waterfall', distance: 6, elevation: 2400 },
            { name: 'Camp', distance: 12, elevation: 2100 },
          ],
        }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const fullSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(fullSlot, { state: 'active' });
    const fullHtml = fullSlot._innerHTML;
    t.assert(fullHtml.indexOf('⏱ 3h') !== -1,
      'active: elapsed time hero renders (found ' + (fullHtml.match(/⏱[^<]*/) || ['none'])[0] + ')');
    t.assert(fullHtml.indexOf('On trail') !== -1 && fullHtml.indexOf('Next: Waterfall') !== -1,
      'active: sub reads On trail + the next waypoint name');
    t.assert(fullHtml.indexOf('📍 24.0 km · 3 stops') !== -1,
      'active: route chip carries distance + waypoint count');
    t.assert(fullHtml.indexOf('💧 3.4L') !== -1 && fullHtml.indexOf('🍎 1,850 kcal') !== -1
      && fullHtml.indexOf('🧂 4 tabs') !== -1,
      'active: hydration chips carry water / kcal / electrolyte tabs');

    // Compact Focus-card also gets the live strip.
    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'active' });
    const compactHtml = compactSlot._innerHTML;
    t.assert(compactHtml.indexOf('atf-status--compact') !== -1 && compactHtml.indexOf('⏱ 3h') !== -1,
      'active compact: status strip shows the elapsed time');
    t.assert(compactHtml.indexOf('Next: Waterfall') !== -1,
      'active compact: status strip shows the next waypoint');
  });

  await tester.group('compact launch CTA routes through globalDeployMission (pre-deploy)', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    // The launch button is queried by id and wired with addEventListener.
    const launchBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    slot._els['.atf-launch-btn'] = launchBtn;
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    // The second mount re-renders and re-queries; the mock returns the same
    // launchBtn (its handler gets overwritten with the same function).
    t.assert(typeof launchBtn._handler === 'function',
      'launch button wired on compact mount');
    launchBtn.fire();
    t.assert(sb.deployCalls.count === 1 && sb.panelCalls.length === 0,
      'pre-deploy launch tap calls globalDeployMission (no panel routing)');
  });

  // User request: the START TRIP launch CTA mirrors the AT canvas deploy
  // button — GREEN (emerald) when there are no warnings, AMBER review tint
  // while BOTH pre-flight confirms are outstanding. Applied to both the
  // compact Focus-card and the full inspector panel.
  await tester.group('launch CTA mirrors the deploy button: amber review while both confirms outstanding, green when ready', (t) => {
    // Both confirms outstanding → review (amber class + ⚠️ icon).
    let sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    let slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    t.assert(slot._innerHTML.indexOf('atf-launch-btn--review') !== -1,
      'compact: both confirms outstanding → launch CTA carries the review class');
    t.assert(slot._innerHTML.indexOf('⚠️ START TRIP') !== -1 && slot._innerHTML.indexOf('🚀 START TRIP') === -1,
      'compact: review state swaps the icon to ⚠️');
    slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    t.assert(slot._innerHTML.indexOf('atf-launch-btn--review') !== -1,
      'full: both confirms outstanding → launch CTA carries the review class');
    // Scoped to the launch button: the head title also carries 🚀, so assert
    // the footer's CTA icon is ⚠️ (and the CTA label is START TRIP).
    const fullFooter = slot._innerHTML.slice(slot._innerHTML.indexOf('atf-launch-btn'));
    t.assert(fullFooter.indexOf('⚠️') !== -1 && fullFooter.indexOf('🚀') === -1,
      'full: review state swaps the CTA icon to ⚠️');

    // Weather confirmed (or gear confirmed) → ready: no review class, green
    // base, 🚀 icon (matches the AT deploy button's ready/emerald state).
    sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    t.assert(slot._innerHTML.indexOf('atf-launch-btn--review') === -1,
      'compact: one confirm done → no review class (ready-green)');
    t.assert(slot._innerHTML.indexOf('🚀 START TRIP') !== -1 && slot._innerHTML.indexOf('⚠️') === -1,
      'compact: ready state keeps the green 🚀 START TRIP');

    // Both confirmed → also ready (no review).
    sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    t.assert(slot._innerHTML.indexOf('atf-launch-btn--review') === -1,
      'compact: both confirmed → no review class');
  });

  // User request: once the trip is LIVE the trail-step CTA becomes
  // LOG MY TRIP — the tap opens the Journal panel (the user stays on the
  // trail step after launching; the journal is a deliberate next action).
  await tester.group('active trip: CTA says LOG MY TRIP and routes to the journal panel, never re-deploys', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // Compact (Focus grid) card.
    const compactSlot = buildMockSlot();
    const compactBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    compactSlot._els['.atf-launch-btn'] = compactBtn;
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'active' });
    t.assert(compactSlot._innerHTML.indexOf('LOG MY TRIP') !== -1
      && compactSlot._innerHTML.indexOf('START TRIP') === -1,
      'active trip compact CTA reads LOG MY TRIP (not START TRIP)');
    compactBtn.fire();
    t.assert(sb.panelCalls.indexOf('journal') !== -1 && sb.deployCalls.count === 0,
      'active compact tap opens the journal panel and does NOT re-deploy');

    // Full (trail-side inspector) panel.
    const fullSlot = buildMockSlot();
    const fullBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    fullSlot._els['.atf-launch-btn'] = fullBtn;
    sb.sandbox.window.mountActiveTripFull(fullSlot, { state: 'active' });
    t.assert(fullSlot._innerHTML.indexOf('LOG MY TRIP') !== -1
      && fullSlot._innerHTML.indexOf('START TRIP') === -1,
      'active trip full CTA reads LOG MY TRIP (not START TRIP)');
    fullBtn.fire();
    t.assert(sb.panelCalls.indexOf('journal') !== -1 && sb.deployCalls.count === 0,
      'active full tap opens the journal panel and does NOT re-deploy');
  });

  // User request: "don't show the log my trip if the journal is not
  // available". With the Trip Journal plugin off the active-trip CTA reads
  // FINISH TRIP and routes to the summary (matching the AT canvas deploy
  // row), never LOG MY TRIP.
  await tester.group('journal off: active trip CTA reads FINISH TRIP, never LOG MY TRIP', (t) => {
    const sb = buildSandbox({
      storage: {
        'plugin_journal': 'false',
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const compactSlot = buildMockSlot();
    const compactBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    compactSlot._els['.atf-launch-btn'] = compactBtn;
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'active' });
    t.assert(compactSlot._innerHTML.indexOf('FINISH TRIP') !== -1
      && compactSlot._innerHTML.indexOf('LOG MY TRIP') === -1,
      'journal off: active compact CTA reads FINISH TRIP (never LOG MY TRIP)');
    compactBtn.fire();
    t.assert(sb.panelCalls.indexOf('summary') !== -1 && sb.panelCalls.indexOf('journal') === -1
      && sb.deployCalls.count === 0,
      'journal off: active compact tap routes to the summary (no journal, no re-deploy)');

    const fullSlot = buildMockSlot();
    const fullBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    fullSlot._els['.atf-launch-btn'] = fullBtn;
    sb.sandbox.window.mountActiveTripFull(fullSlot, { state: 'active' });
    t.assert(fullSlot._innerHTML.indexOf('FINISH TRIP') !== -1
      && fullSlot._innerHTML.indexOf('LOG MY TRIP') === -1,
      'journal off: active full CTA reads FINISH TRIP (never LOG MY TRIP)');
    fullBtn.fire();
    t.assert(sb.panelCalls.indexOf('summary') !== -1 && sb.panelCalls.indexOf('journal') === -1
      && sb.deployCalls.count === 0,
      'journal off: active full tap routes to the summary');
  });

  await tester.group('completed trip: launch CTA is hidden (trip is over)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'complete' });
    const html = slot._innerHTML;
    t.assert(/atf-launch-btn"[^>]*style="display:none;"/.test(html),
      'complete trip hides the launch CTA (display:none — no start/log action left)');
  });

  // User request: the gear tab's toggles are REAL pack mutations. Rows must
  // persist through td_gear_checklist (merge) and invalidate packedComplete
  // when the gear step was already confirmed — otherwise the Active Trip
  // panel and the Gear Pack widget disagree (the recurring stale-gear bug).
  await tester.group('gear tab toggles persist through td_gear_checklist + invalidate packedComplete', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Tent': true }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    sb.sandbox.window.lastApiResult = {
      totalList: [
        { name: 'Tent', category: 'Shelter', weight: 1800 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // Rich slot mock: parses .atf-gear-item rows with check stubs + captured
    // click handlers; provides the Pack All / Reset buttons.
    function makeChk(checked) {
      const cls = new Set(checked ? ['checked'] : []);
      return {
        classList: {
          add(c) { cls.add(c); },
          remove(c) { cls.delete(c); },
          contains(c) { return cls.has(c); },
          toggle(c) { if (cls.has(c)) cls.delete(c); else cls.add(c); },
        },
      };
    }
    function makeRow(name, wt, type, checked) {
      const handlers = {};
      return {
        _handlers: handlers,
        _attrs: { 'data-name': name, 'data-weight': String(wt), 'data-type': type },
        _chk: makeChk(checked),
        addEventListener(t, fn) { handlers[t] = fn; },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        querySelector(sel) { return sel === '.atf-gear-chk' ? this._chk : null; },
      };
    }
    const rows = [
      makeRow('Tent', 1800, 'base', true),
      makeRow('Puffy Jacket', 450, 'base', false),
    ];
    function makeBtn() {
      const handlers = {};
      return {
        _handlers: handlers,
        addEventListener(t, fn) { handlers[t] = fn; },
        fire(t) { if (handlers[t]) handlers[t](); },
      };
    }
    const els = { '#atf-pack-all': makeBtn(), '#atf-reset-pack': makeBtn() };
    const slot = {
      _innerHTML: '',
      _els: els,
      set innerHTML(v) { this._innerHTML = String(v); },
      get innerHTML() { return this._innerHTML; },
      querySelector(sel) { return Object.prototype.hasOwnProperty.call(this._els, sel) ? this._els[sel] : null; },
      querySelectorAll(sel) { return sel === '.atf-gear-item' ? rows : []; },
    };
    sb.sandbox.window.mountActiveTripFull(slot);

    // Toggle Puffy Jacket on → persists the packed item, preserves Tent.
    rows[1]._handlers.click();
    const cl = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(cl['Puffy Jacket'] === true, 'row click persists the packed item to td_gear_checklist');
    t.assert(cl['Tent'] === true, 'row click preserves the other checklist entries (merge)');
    t.assert(rows[1]._chk.classList.contains('checked'), 'row click toggles the UI check state');
    const cs = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(cs.packedComplete === false, 'pack mutation invalidates packedComplete (re-confirm required)');

    // Reset → all unchecked + persisted false.
    els['#atf-reset-pack'].fire('click');
    const cl2 = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(cl2['Tent'] === false && cl2['Puffy Jacket'] === false, 'Reset persists every item as unpacked');
    t.assert(!rows[0]._chk.classList.contains('checked'), 'Reset clears the UI check states');

    // Pack All → all checked + persisted true.
    els['#atf-pack-all'].fire('click');
    const cl3 = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(cl3['Tent'] === true && cl3['Puffy Jacket'] === true, 'Pack All persists every item as packed');
  });

  await tester.group('Route Map & Leg 1 Itinerary card hidden when the Map plugin is disabled (item 23)', (t) => {
    // Item 23: the static SVG Route Map preview card is map-plugin-owned
    // surface — with plugin_map off, the card AND the Route & Waypoints tab
    // disappear (same gate as the ActiveTripView Trip Map card).
    const sbOn = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    sbOn.sandbox.window.mountActiveTripFull(slotOn, {});
    t.assert(slotOn._innerHTML.indexOf('Route Map &amp; Leg 1 Itinerary') !== -1,
      'map plugin ON: Route Map & Leg 1 Itinerary card rendered');
    t.assert(slotOn._innerHTML.indexOf('data-atf-tab="route"') !== -1,
      'map plugin ON: Route & Waypoints tab rendered');

    const sbOff = buildSandbox({ storage: { plugin_map: 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountActiveTripFull(slotOff, {});
    t.assert(slotOff._innerHTML.indexOf('Route Map &amp; Leg 1 Itinerary') === -1,
      'map plugin OFF: Route Map & Leg 1 Itinerary card hidden');
    t.assert(slotOff._innerHTML.indexOf('data-atf-tab="route"') === -1,
      'map plugin OFF: Route & Waypoints tab hidden');
  });

  await tester.group('Daylight & Departure Window hero hidden when the weather plugin is disabled (item 25)', (t) => {
    // User request: the solar sunrise/sunset hero is weather-data-owned
    // surface — with plugin_weather off the whole block disappears (same
    // gate as the hero weather block + the AT triggers list).
    const sbOn = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    sbOn.sandbox.window.mountActiveTripFull(slotOn, {});
    t.assert(slotOn._innerHTML.indexOf('atf-solar-hero') !== -1,
      'weather plugin ON: Daylight & Departure Window hero rendered');

    const sbOff = buildSandbox({ storage: { plugin_weather: 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountActiveTripFull(slotOff, {});
    t.assert(slotOff._innerHTML.indexOf('atf-solar-hero') === -1,
      'weather plugin OFF: Daylight & Departure Window hero hidden');
  });

  await tester.group('Hydration & Nutrition status chips hidden when the hydration plugin is disabled', (t) => {
    // User request: the 💧 water / 🍎 kcal / 🧂 tabs chips are hydration-
    // plugin-owned surface — with plugin_hydration off they disappear from
    // the active status card (the widget never shows planner data for a
    // surface its plugin doesn't provide).
    function mountActive(sb) {
      sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
      sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
      sb.sandbox.window.HydrationScenarioCalculator = {
        tripDraftScenario: function () { return { duration: 4, activity: 'hike' }; },
        calculate: function () {
          return { totalWater: 3.4, perPersonWaterRate: 0.42, totalCalories: 1850, electrolytes: 4, foodKg: 0.8 };
        },
      };
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', distance: 24, waypoints: [{ name: 'Trailhead', distance: 0, elevation: 2000 }] }];
        },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return slot._innerHTML;
    }

    const sbOn = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 1, distance: 24, routeId: 'r1' }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
    } });
    const htmlOn = mountActive(sbOn);
    t.assert(htmlOn.indexOf('💧 3.4L') !== -1 && htmlOn.indexOf('🍎 1,850 kcal') !== -1
      && htmlOn.indexOf('🧂 4 tabs') !== -1,
      'hydration plugin ON: water / kcal / tabs chips rendered');

    const sbOff = buildSandbox({ storage: {
      'plugin_hydration': 'false',
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 1, distance: 24, routeId: 'r1' }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
    } });
    const htmlOff = mountActive(sbOff);
    t.assert(htmlOff.indexOf('💧') === -1 && htmlOff.indexOf('🍎') === -1 && htmlOff.indexOf('🧂') === -1,
      'hydration plugin OFF: water / kcal / tabs chips hidden');
    t.assert(htmlOff.indexOf('atf-status-chips') !== -1,
      'hydration plugin OFF: status chips row stays for the route chip');
  });

  await tester.group('Daylight & Departure Window shows the Demo badge when the weather key is missing (item 24)', (t) => {
    // Item 24: with the weather plugin in demo mode (no API key) the solar
    // hero shows the canonical gold "Demo data" badge (deep-links to the
    // API-key config) instead of the Strategy badge or a no-data line.
    const sb = buildSandbox({ storage: {} });
    sb.sandbox.window.PluginKeyAvailability = {
      computeStatus: function () { return { available: false, demo: true, keyName: 'openweather' }; },
    };
    sb.sandbox.window.globalOpenWeatherApiKeyConfig = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('plugin-demo-badge') !== -1 && html.indexOf('Demo data') !== -1,
      'demo mode: solar hero shows the gold Demo data badge');
    t.assert(/data-gp-action="demo-api-keys"/.test(html),
      'demo mode: Demo badge deep-links via the canonical data-gp-action seam');
    t.assert(html.indexOf('> Strategy</span>') === -1,
      'demo mode: Strategy badge NOT shown (demo badge wins)');
  });

  // User request: the footer Emergency SOS button shows the profile's
  // emergency contact (same td_user_profile source as atHydrateHeroSos) —
  // or a warning + setup shortcut when unset. The shortcut opens the
  // Emergency Contact setup right panel (ProfilePanel mounted with
  // section:'emergency', which auto-opens the name/phone subpanel).
  await tester.group('Emergency SOS button shows the contact / warning and shortcuts to setup', (t) => {
    function makeSosButton() {
      return {
        _handler: null,
        addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
        fire() { if (this._handler) this._handler(); },
      };
    }
    function mountWithSos(sb, slot) {
      slot._els['#atf-sos-btn'] = makeSosButton();
      sb.sandbox.window.mountActiveTripFull(slot, {});
      return slot._els['#atf-sos-btn'];
    }

    // Contact set → dialog shows name + phone with a sanitized tel: call
    // link; Edit contact routes to the profile panel section:'emergency'.
    const dialogs = [];
    const mounts = [];
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_user_profile': JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
    });
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogs.push(opts); };
    sb.sandbox.window.globalRightInspector = {
      mountPanel: function (id, props) { mounts.push({ id: id, props: props }); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const sosBtn = mountWithSos(sb, slot);
    t.assert(typeof sosBtn._handler === 'function', 'SOS button is wired on mount');
    sosBtn.fire();
    t.assert(dialogs.length === 1, 'SOS click opens the shared confirm dialog when a contact is set');
    const d = dialogs[0];
    t.assert(d.title.indexOf('Emergency SOS') !== -1, 'dialog title mentions Emergency SOS');
    t.assert(d.messageHtml.indexOf('Maria') !== -1 && d.messageHtml.indexOf('+34 600 123 456') !== -1,
      'dialog shows the contact name + phone');
    t.assert(d.messageHtml.indexOf('href="tel:+34600123456"') !== -1,
      'phone renders as a sanitized tel: call link');
    t.assert(typeof d.onConfirm === 'function', 'dialog carries the edit/setup onConfirm');
    // Without CoordFormatter the dialog stays simple and carries no onOpen.
    t.assert(d.onOpen === undefined, 'no CoordFormatter → simple dialog, no onOpen hook');
    d.onConfirm();
    t.assert(mounts.length === 1 && mounts[0].id === 'profile'
      && mounts[0].props && mounts[0].props.section === 'emergency',
      'Edit contact routes to the profile panel with section:emergency');

    // With CoordFormatter available (PR-TF.8) the dialog gains the raw-
    // coordinates section: a "Get my coordinates" button, the DD/DMS/UTM/MGRS
    // grid cells, the SOS protocol line, and an onOpen post-render hook.
    const dialogsC = [];
    const sbC = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_user_profile': JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34123' }),
      },
    });
    sbC.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogsC.push(opts); };
    sbC.sandbox.window.CoordFormatter = {
      bundle: function () {
        return { dd: '36.5783° N, 118.2921° W', dms: 'DMS', utm: { label: '11S 341828 4051872' }, mgrs: 'MGRS', altitude: '2,841 m', valid: true };
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    const sosBtnC = mountWithSos(sbC, slotC);
    sosBtnC.fire();
    const dC = dialogsC[0];
    t.assert(dC.type === 'danger' && dC.title.indexOf('Emergency SOS') !== -1, 'coords dialog keeps danger SOS title');
    t.assert(dC.messageHtml.indexOf('atf-sos-locate') !== -1, 'coords section renders the Get my coordinates button');
    t.assert(dC.messageHtml.indexOf('data-sos-dd') !== -1 && dC.messageHtml.indexOf('data-sos-mgrs') !== -1,
      'coords grid renders all four format cells');
    t.assert(dC.messageHtml.indexOf('atf-sos-protocol') !== -1, 'SOS protocol line rendered');
    t.assert(typeof dC.onOpen === 'function', 'coords dialog exposes an onOpen post-render hook');
    // onOpen must wire the locate/copy buttons without throwing on an overlay.
    const overlayStub = {
      querySelector: function () { return { addEventListener: function () {} }; },
    };
    let threw = false;
    try { dC.onOpen(overlayStub); } catch (_) { threw = true; }
    t.assert(threw === false, 'onOpen tolerates a bare overlay element');

    // No contact → warning dialog + Set up now shortcut to the same panel.
    const dialogs2 = [];
    const mounts2 = [];
    const sb2 = buildSandbox({ storage: {} });
    sb2.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogs2.push(opts); };
    sb2.sandbox.window.globalRightInspector = {
      mountPanel: function (id, props) { mounts2.push({ id: id, props: props }); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    const sosBtn2 = mountWithSos(sb2, slot2);
    sosBtn2.fire();
    t.assert(dialogs2.length === 1, 'unset contact opens a dialog too');
    const d2 = dialogs2[0];
    t.assert(d2.type === 'warning' && d2.title.indexOf('No emergency contact') !== -1,
      'unset contact shows the warning dialog');
    t.assert(d2.confirmLabel.indexOf('Set up now') !== -1, 'warning offers the Set up now shortcut');
    d2.onConfirm();
    t.assert(mounts2.length === 1 && mounts2[0].id === 'profile'
      && mounts2[0].props && mounts2[0].props.section === 'emergency',
      'Set up now routes to the profile panel with section:emergency');

    // No dialog helper → graceful toast fallback (contact still shown).
    const toasts = [];
    const sb3 = buildSandbox({
      storage: { 'td_user_profile': JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '911' }) },
    });
    sb3.sandbox.window.globalShowToast = function (msg, type) { toasts.push({ msg: msg, type: type }); };
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    const sosBtn3 = mountWithSos(sb3, slot3);
    sosBtn3.fire();
    t.assert(toasts.length === 1 && toasts[0].msg.indexOf('Maria') !== -1 && toasts[0].msg.indexOf('911') !== -1,
      'no dialog helper → toast fallback still shows the contact');
  });

  await tester.group('active trip: gear tab renders dead weight audit view', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
        'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }),
        'td_gear_used_state': JSON.stringify({ 'Puffy Jacket': false }),
      },
    });
    sb.sandbox.window.lastApiResult = {
      totalList: [
        { name: 'Tent', category: 'Shelter', weight: 1800 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
    };
    sb.sandbox.window.weatherData = {
      sunriseRaw: 1750000000,
      sunsetRaw: 1750050000,
      current: { temp: 18, condition: 'Clear', wind: 10 },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Dead Weight') !== -1, 'gear tab title switches to Dead Weight when active');
    t.assert(html.indexOf('Dead Weight Audit') !== -1, 'renders Dead Weight Audit card');
    t.assert(html.indexOf('450 g') !== -1, 'dead weight total shows unused item weight');
    t.assert(html.indexOf('data-atf-dw-toggle') !== -1, 'renders dead weight toggle buttons');
    t.assert(html.indexOf('REMAINING DAYLIGHT') !== -1, 'solar card switches to remaining daylight when active');
    t.assert(html.indexOf('CAMP WINDOW') !== -1, 'solar card renders camp window when active');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
