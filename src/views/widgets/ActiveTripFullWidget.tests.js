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
    slot._els['#atf-launch-btn'] = launchBtn;
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    // The second mount re-renders and re-queries; the mock returns the same
    // launchBtn (its handler gets overwritten with the same function).
    t.assert(typeof launchBtn._handler === 'function',
      'launch button wired on compact mount');
    launchBtn.fire();
    t.assert(sb.deployCalls.count === 1 && sb.panelCalls.length === 0,
      'pre-deploy launch tap calls globalDeployMission (no panel routing)');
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
    compactSlot._els['#atf-launch-btn'] = compactBtn;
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
    fullSlot._els['#atf-launch-btn'] = fullBtn;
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
    compactSlot._els['#atf-launch-btn'] = compactBtn;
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
    fullSlot._els['#atf-launch-btn'] = fullBtn;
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
    t.assert(html.indexOf('globalOpenWeatherApiKeyConfig') !== -1,
      'demo mode: Demo badge deep-links to the API-key config');
    t.assert(html.indexOf('> Strategy</span>') === -1,
      'demo mode: Strategy badge NOT shown (demo badge wins)');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
