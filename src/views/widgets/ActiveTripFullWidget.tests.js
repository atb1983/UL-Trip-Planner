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

// A CSS comment may contain braces (this file's own stylesheet prose does), so a
// naive /[^}]*/ capture of a declaration block can be cut short by a comment.
// Strip comments first whenever a rule's declarations are asserted.
function stripCssComments(css) {
  return String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
}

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

/**
 * A card child for the collapse mocks.
 *
 * The real DOM child answers BOTH `classList.contains(c)` and
 * `matches(selectorList)`, and the shared collapse owner
 * (js/card-toggle.mjs) asks the second: one `keep` selector list
 * ('.atf-card-head, .br-card-sep') is how that one owner serves both the
 * Active Trip head and the Briefing head without a second implementation.
 * A mock answering only `contains` cannot express a selector list, so it
 * would silently fail to spare the head and the card would collapse whole —
 * a failure in the mock, not in the code. Implement both, as the DOM does.
 */
function mockCardChild() {
  const classes = Array.prototype.slice.call(arguments);
  return {
    classList: { contains: (c) => classes.indexOf(c) !== -1 },
    matches: (sel) => String(sel).split(',').some(
      (part) => classes.indexOf(part.trim().replace(/^\./, '')) !== -1),
    style: {}
  };
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ActiveTripFullWidget.mjs'), 'utf8');
// Shared route resolvers (js/route-ui-helpers.mjs) load BEFORE the widget in
// index-shell.html — the panel reads the trip's route bucket through this
// bridge, so the harness mirrors the include order.
const routeHelpersSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
// The journal's canonical completeness model (window.JournalService) is the ONE
// source of the Quick Log ring's fraction, so the harness loads the real
// service rather than letting the widget fall back to a made-up denominator.
const journalServiceSrc = fs.readFileSync(
  path.join(WIDGET_DIR, '..', '..', 'services', 'JournalService.mjs'), 'utf8');
// GearPackCore owns the checklist AND the used-state map beside it. The widget
// imports its used-state seams as real ESM; stripEsm drops that import, so the
// sandbox gets the REAL core first (same pattern as HydrationTrackerWidget's
// harness) instead of a hand-written stand-in.
const gearPackCoreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// The collapsible-card switch has ONE owner (js/card-toggle.mjs), and the
// widget's `_wireAtfCardToggle` is a three-line delegation to it. The harness
// loads the real module — not a hand-written stand-in — so these tests
// exercise the shared collapse logic itself.
const cardToggleSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');
// The canonical flat catalog (js/i18n-dict.mjs). The conditions-note group
// wires it into the sandbox so the SHIPPED copy's {placeholders} are under
// test — asserting the inline English fallback alone would miss a
// dictionary-side edit that drops the token.
const i18nDictSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
const effortGradeSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'EffortGrade.mjs'), 'utf8');
const hydrationSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8');
// The at-rest baselines as the fixture ships them, for the group that drives the
// REAL engine through the bridge.
const NUTRITION_CONFIG = {
  duration: {
    quickWindowMaxHrs: 6, quickWindowActiveOffsetHrs: 1, dayWindowMaxHrs: 18,
    dayWindowActiveMaxHrs: 10, overnightActiveHrsPerDay: 10, overnightRestHrsPerDay: 14,
    tripEdgeDayActiveHrs: 8,
  },
  intensity: { rates: {
    low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
    standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
    aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 },
  } },
  environment: { tiers: [
    { tempC: 35, envMult: 1.5, exclusive: false },
    { tempC: 28, envMult: 1.3, exclusive: false },
    { tempC: 25, envMult: 1.1, exclusive: true },
  ] },
  electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
  human: {
    restWater: 0.6, restCal: 1,
    restModel: {
      mifflin: { weightCoef: 10, heightCoef: 6.25, ageCoef: 5, sexOffset: { male: 5, female: -161 }, hoursPerDay: 24 },
      adultMinAge: 18, minRestCalPerKgHr: 0.5, maxRestCalPerKgHr: 1.6,
    },
  },
  dog: { restWater: 0.9, restCal: 1.6, stageFactors: { puppy: 1.5, adult: 1.0, senior: 0.85 } },
  consumables: { kcalPerKg: 4000 },
};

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
    // Registered per-selector so a test can drive a DELEGATED control the
    // panel wires by querySelectorAll (the status card's Open-full-map button).
    querySelectorAll(sel) {
      if (this._all && Object.prototype.hasOwnProperty.call(this._all, sel)) return this._all[sel];
      return [];
    },
    _els: {},
    _all: {},
    // Delegated listeners + the wired-marker attribute, so a group can drive
    // a card-level handler the module attaches with addEventListener.
    _handlers: {},
    _attrs: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
    },
    setAttribute(k, v) { this._attrs[k] = String(v); },
  };
  slot._card = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    closest() { return null; },
  };
  return slot;
}

/**
 * A Date whose clock is pinned to `ms`.
 *
 * The Conditions card computes its hourly strip from the REAL wall clock: the
 * window is clamped to the end of the LOCAL day, and only readings still ahead
 * of "now" are drawn. A fixture that places readings at `now + 1h` therefore
 * renders an EMPTY strip whenever the suite runs late in the local evening —
 * those readings land past midnight, and the card is right to drop them. The
 * assertions that check the strip sits INSIDE the detail region then failed
 * only in the evening, which is a fixture that measures the clock, not the
 * contract. Pinning the clock for the groups that assert on a window removes
 * that whole class of time-of-day flake.
 */
function makeFixedDate(ms) {
  const Real = Date;
  class Fixed extends Real {
    constructor(...args) { super(...(args.length ? args : [ms])); }
    static now() { return ms; }
  }
  return Fixed;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const deployCalls = { count: 0 };  const panelCalls = [];
  // The props half of a showPanel call — needed to assert that the completion
  // ring opens the journal AT the missing section (jumpSec).
  const panelProps = [];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    globalDeployMission: opts.deployMission !== false ? function () { deployCalls.count++; } : undefined,
    globalShowPanel: function (p, props) { panelCalls.push(p); panelProps.push(props); },
    // RT-3: an injected Units stand-in mirrors js/units.mjs's contract so the
    // imperial branch is testable without a browser localStorage.
    Units: opts.units === 'imperial' ? {
      isMetric: function () { return false; },
      isImperial: function () { return true; },
      system: function () { return 'imperial'; },
      formatDistance: function (v, o) {
        let n = (typeof v === 'number') ? v : parseFloat(v);
        if (!isFinite(n)) return '--';
        if (o && o.inKm) n = n * 1000;
        return (n / 1609.344).toFixed(1) + ' mi';
      },
      formatElevation: function (v) {
        let n = (typeof v === 'number') ? v : parseFloat(v);
        if (!isFinite(n)) return '--';
        return Math.round(n / 0.3048) + ' ft';
      }
    } : undefined,
    forecastTempGrade: function (t) {
      if (typeof t !== 'number' || !isFinite(t)) return '';
      if (t <= 0) return 'freezing';
      if (t <= 10) return 'cold';
      if (t <= 20) return 'mild';
      if (t <= 30) return 'warm';
      return 'hot';
    },
    // The engine reads its rates off this global; the groups that stub the
    // hydration bridge never look at it, and the one that drives the REAL
    // engine needs it.
    NUTRITION_CONFIG: Object.prototype.hasOwnProperty.call(opts, 'nutritionConfig') ? opts.nutritionConfig : NUTRITION_CONFIG,
    // The Active Trip footer's triage button asks the Travel Helper panel for
    // the flow (the panel owns the questions), so a group that drives that
    // button injects the seam here — as a harness stand-in, not a window write
    // of a global that belongs to another module.
    TravelHelperPanel: opts.travelHelperPanel,
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { id: '', textContent: '', appendChild() {}, setAttribute() {} }; }, getElementById() { return null; }, head: { appendChild() {} } },
    window: win,
    Date: opts.now ? makeFixedDate(opts.now) : Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(routeHelpersSrc), sb);
  vm.runInContext(stripEsm(journalServiceSrc), sb);
  vm.runInContext(stripEsm(gearPackCoreSrc), sb, { filename: 'GearPackCore.mjs' });
  vm.runInContext(stripEsm(cardToggleSrc), sb, { filename: 'card-toggle.mjs' });
  // The real hydration service (and the effort grade it imports): the status
  // card's per-member block prints the wording this module owns
  // (memberStatureLabel / memberEstimateBadge), so the harness runs the real
  // thing rather than a stand-in that could disagree with the app.
  vm.runInContext(stripEsm(effortGradeSrc), sb, { filename: 'EffortGrade.mjs' });
  vm.runInContext(stripEsm(hydrationSrc), sb, { filename: 'HydrationScenario.mjs' });
  return {
    sandbox: sb, deployCalls: deployCalls, panelCalls: panelCalls, panelProps: panelProps, storage: storage,
    // The core's used-state seam as it stands BEFORE the widget source is
    // evaluated. If the panel carries a private reader/writer/toggle it
    // REBINDS this name while evaluating, so identity after the load is a
    // behavioural (not regex) proof that the panel consumes the seam instead
    // of shadowing it.
    coreUsedToggle: sb._toggleUsedState,
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ActiveTripFullWidget.mjs: static source check', (t) => {
    // Used-state has ONE owner. The panel used to keep a private
    // reader/writer/toggle for `td_gear_used_state` — the same key the Gear
    // Pack and the dead-weight list write — which is how a surface starts
    // disagreeing with the pack about what you carried. It now imports the
    // canonical seams (the widget is a real ESM module: index-shell.html loads
    // it in the same import block as GearCategoryFullWidget).
    t.assert(/import \{[^}]*_getUsedState[^}]*_toggleUsedState[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      "imports the canonical used-state read + toggle from '/js/widgets/GearPackCore.mjs'");
    t.assert(!/function _readUsedState\b/.test(mjsSrc) && !/function _writeUsedState\b/.test(mjsSrc),
      'the private used-state reader/writer copy is gone');
    t.assert(mjsSrc.indexOf("'td_gear_used_state'") === -1,
      'the panel no longer names the used-state storage key itself (GearPackCore owns it)');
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

// The weather card's TITLE CHIP is an emoji, like every other chip on this
// surface (🧭 Trip Status, 🟢 Go/No-Go, 📓 Quick Log, 📋 Recap). It was the
// only chip drawn as a stroke icon, so one column mixed two languages — and a
// card mark is decoration beside a real title, so the emoji costs nothing
// functionally and reads as the app's own voice.
tester.group('the conditions card title chip is an emoji, not a stroke icon', function () {
  const src = fs.readFileSync(path.join(__dirname, 'ActiveTripFullWidget.mjs'), 'utf8');
  tester.assert(/atf-chip" aria-hidden="true">⛅<\/span>/.test(src),
    'the conditions card chip prints U+26C5 directly');
  // The composer that carried this variant was retired (user request), and its
  // body is gone rather than kept as unreachable code — so the variant must not
  // come back as dead markup.
  tester.assert(!/var headIco = recap/.test(src),
    'the retired conditions composer no longer carries a head-chip variant');
  tester.assert(!/atf-chip[^']*' \+ _atfIcon\(/.test(src),
    'no card-title chip reaches the UL_ICON registry any more');
  // The refresh control keeps its stroke arrow: ↻ is a ROTATION mark, drawn
  // with an arc, and the emoji is a poor stand-in for "reload this reading".
  tester.assert(/_atfIcon\('svgRefresh', '↻'\)/.test(src),
    'the refresh control keeps its stroke icon (with its glyph fallback)');
  // The forecast button is the other half of that pair, and it goes the other
  // way: 📈 is a pictograph the platform already draws better than a 22px
  // stroke trend line, and every other mark in this card head is an emoji.
  tester.assert(/class="wam-expand-ico">⛶<\/span><\/button>/.test(src),
    'the "Open full forecast" button prints ⛶ in the shared wrapper');
  tester.assert(!/_atfIcon\('svgForecast'/.test(src),
    'and no longer reaches the registry for it');
});
    t.assert(/_getWeather\(\)/.test(mjsSrc) && /_getGearPackChecklist\(\)/.test(mjsSrc)
      && /_getRoute\(\)/.test(mjsSrc),
      'real-data helpers wired (weather / gear / route)');
    // User request: remove Share Plan from the right panel footer — the
    // plan is shared from the trip card's ⋯ menu (data-at-action="share").
    t.assert(mjsSrc.indexOf('atf-share-btn') === -1 && mjsSrc.indexOf('Share Plan') === -1,
      'Share Plan button removed from the footer');
    t.assert(mjsSrc.indexOf('atf-sos-btn') !== -1,
      'Emergency SOS button stays in the footer');
    // User request 2026-10-17: the Travel Helper card starts HIDDEN on the
    // Active Trip canvas, so the two actions it carried move onto this footer —
    // "I have a problem" beside the existing SOS.
    t.assert(/id="atf-problem-btn"/.test(mjsSrc),
      'the footer carries the "I have a problem" action beside SOS');
    t.assert(/problemBtn\.addEventListener\('click', _runTriageAction\)/.test(mjsSrc),
      'and it is wired to the shared triage action');
    t.assert(/panel\.runAction\('triage'\)/.test(mjsSrc),
      'which asks the Travel Helper panel for the questionnaire (one owner, not a copy)');
    t.assert(/travelHelper\.panel\.triageStartA11y/.test(mjsSrc),
      'with the panel\u2019s accessible label, so both surfaces announce the same thing');
    // Reskin (user request: match conditions card .td-insp-card deep glass aesthetic).
    // The widget now uses the deep slate conditions palette (rgba(15, 23, 42) / rgba(8, 14, 28))
    // instead of flat near-black fills, and the legacy markers are gone.
    t.assert(/\.atf-widget \{[^}]*background:rgba\(15, 23, 42, 0\.95\)/.test(mjsSrc),
      'atf-widget base uses the conditions glass background');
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

  await tester.group('embedded active trip: the tab bar merges into the side strip', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Sierra', activity: 'hike',
          startDate: '2026-08-16', distance: 24,
        }),
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { embedded: true });
    t.assert(slot._innerHTML.indexOf('atf-tabs-bar') === -1,
      'on trail the widget paints no second tab bar (the side strip owns the tabs)');
    t.assert(slot._innerHTML.indexOf('atf-embedded') !== -1,
      'the embedded mount is marked on the root');
    t.assert(slot._innerHTML.indexOf('atf-pane-route') !== -1,
      'the Route & Stops pane still renders for the side strip to activate');
    t.assert(typeof slot.__atfActivateTab === 'function',
      'the side strip activates panes through the widget, not a DOM click on a hidden bar');
    // The side panel already frames the surface; the widget's nested paddings
    // and its body's outer card were a second inset (user report: unnecessary
    // height gaps). The embedded overrides keep one frame and one inset.
    t.assert(/\.atf-embedded \.atf-head\s*\{[^}]*padding:10px 14px/.test(mjsSrc),
      'embedded head is tightened');
    t.assert(/\.atf-embedded \.atf-body > \.atf-card\s*\{[^}]*padding:0/.test(mjsSrc),
      'the embedded body card is a plain wrapper, not a second frame');
    // The head names the current place and the "Active Trail" state — a second
    // title above a pane that already carries one. While the Route & Stops tab
    // is the visible pane it steps aside (user request 2026-12-04).
    t.assert(slot._innerHTML.indexOf('data-atf-active-tab="briefing"') !== -1,
      'the root states the active tab, so the head can follow it');
    t.assert(/\.atf-widget\[data-atf-active-tab="route"\]\s+\.atf-head\s*\{[^}]*display:\s*none/.test(mjsSrc),
      'Route & Stops hides the widget head (the pane titles itself)');
    t.assert(/setAttribute\('data-atf-active-tab',\s*String\(target\)\)/.test(mjsSrc),
      'and the ONE tab activator is what sets it');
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
    t.assert(html.indexOf('Puffy Jacket') !== -1 && html.indexOf('Quilt') !== -1,
      'real gear items rendered in the pack tab');
    t.assert(html.indexOf('data-weight="450"') !== -1,
      'gear rows carry real weights for the math wiring');
    t.assert(html.indexOf('📍 24.0 km') === -1,
      'the route distance is NOT restated in the status chips (the Briefing card owns it)');
  });

  await tester.group('briefing day pills use a class the stylesheet actually defines', (t) => {
    // User report: the day-tab row rendered as bare browser buttons. The
    // markup emitted `atf-day-pills` / `atf-day-pill`, which NO stylesheet
    // defined (and the `active` state had no rule either). The pills now use
    // the shared journal pill primitive, and the row keeps its own class for
    // the narrow-column delta — defined in this widget's own style block.
    const dayMs = (y, m, d) => Math.floor(new Date(y, m, d, 12, 0, 0).getTime() / 1000);
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Sierra', activity: 'hike',
          startDate: '2026-08-16T08:00', durationDays: 3, distance: 24,
        }),
      },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 14, condition: 'Clear', rain: 0, wind: 6 },
          days: [
            { dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 } },
            { dt: dayMs(2026, 7, 17), peak: { temp: 19 }, cold: { temp: 7 } },
            { dt: dayMs(2026, 7, 18), peak: { temp: 20 }, cold: { temp: 8 } },
          ],
        };
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('class="jfs-day-pills atf-day-pills"') !== -1,
      'the day row carries the shared layout class + its own delta class');
    // User request: the row belongs INSIDE the Live Conditions card — it
    // narrows that card's own readings, so a sibling row above it read like a
    // tab-level filter.
    var _condIdx = html.indexOf('data-atf-card="conditions"');
    var _pillIdx = html.indexOf('atf-day-pills');
    var _nextCard = html.indexOf('data-atf-card=', _condIdx + 1);
    t.assert(_condIdx !== -1 && _pillIdx > _condIdx && (_nextCard === -1 || _pillIdx < _nextCard),
      'the day row renders inside the conditions card (between its head and the next card)');
    t.assert(html.indexOf('atf-day-pill"') === -1, 'the undefined atf-day-pill class is gone');
    const pills = html.match(/jfs-pill-btn[^>]*>/g) || [];
    t.assert(pills.length === 4, 'All + one pill per trip-window day (got ' + pills.length + ')');
    t.assert(/jfs-pill-btn active[^>]*aria-pressed="true"[^>]*data-atf-bday="all"/.test(html),
      'All is the active pill by default and says so to assistive tech');
    const pressed = (html.match(/aria-pressed="true"/g) || []).length;
    t.assert(pressed === 1, 'exactly one pill is pressed (got ' + pressed + ')');

    // Picking a day re-renders with that day active.
    const slot2 = buildMockSlot();
    slot2.__atfBriefDay = 1;
    sb.sandbox.window.mountActiveTripFull(slot2, {});
    t.assert(/jfs-pill-btn active[^>]*aria-pressed="true"[^>]*data-atf-bday="1"/.test(slot2._innerHTML),
      'the picked day is the active, pressed pill');
    t.assert(/class="jfs-pill-btn" aria-pressed="false" data-atf-bday="all"/.test(slot2._innerHTML),
      'All drops out of the active state');

    // A single-day window renders no row at all (nothing to narrow).
    const sbOne = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Day Trip', origin: 'X', activity: 'hike', startDate: '2026-08-16T08:00', durationDays: 1 }),
      },
    });
    sbOne.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 14, condition: 'Clear' }, days: [{ dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 } }] }; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbOne.sandbox);
    const slotOne = buildMockSlot();
    sbOne.sandbox.window.mountActiveTripFull(slotOne, {});
    t.assert(slotOne._innerHTML.indexOf('jfs-day-pills') === -1,
      'a one-day window renders no day row');

    // An overnight plan spans 2 calendar days, so the conditions card shows
    // All + D1 + D2 even though durationDays is fractional.
    const sbOvernight = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Overnight Loop', origin: 'Sierra', activity: 'hike',
          startDate: '2026-08-16T12:46', durationDays: 0.83, durationSource: 'overnight',
          distance: 24,
        }),
      },
    });
    sbOvernight.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 14, condition: 'Clear', rain: 0, wind: 6 },
          days: [
            { dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 } },
            { dt: dayMs(2026, 7, 17), peak: { temp: 19 }, cold: { temp: 7 } },
          ],
        };
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sbOvernight.sandbox);
    const slotOvernight = buildMockSlot();
    sbOvernight.sandbox.window.mountActiveTripFull(slotOvernight, {});
    const overnightPills = slotOvernight._innerHTML.match(/jfs-pill-btn[^>]*>/g) || [];
    t.assert(overnightPills.length === 3,
      'overnight trip renders 3 pills: All + D1 + D2 (got ' + overnightPills.length + ')');
    t.assert(/data-atf-bday="0"/.test(slotOvernight._innerHTML)
      && /data-atf-bday="1"/.test(slotOvernight._innerHTML),
      'both trip days are present in the pill row');

    // ...and the classes it reuses must actually be styled somewhere that
    // ships: the guard against "markup class with no CSS" coming back.
    const journalCss = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'styles', 'JournalWidget.css'), 'utf8');
    t.assert(/\.jfs-day-pills\s*\{/.test(journalCss), '.jfs-day-pills is defined in JournalWidget.css');
    t.assert(/\.jfs-pill-btn\s*\{/.test(journalCss), '.jfs-pill-btn is defined in JournalWidget.css');
    t.assert(/\.jfs-pill-btn\.active\s*\{/.test(journalCss), 'the .jfs-pill-btn.active state is defined');
    const shell = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'views', 'index-shell.html'), 'utf8');
    t.assert(/include\('src\/styles\/JournalWidget\.css'\)/.test(shell),
      'index-shell inlines JournalWidget.css, so the chrome ships on every surface');

    // Emergency SOS dialog body must ship in the GLOBAL cascade, not only in
    // this widget's mount-time injector: the dashboard/AT hero chip's fallback
    // path opens the same dialog with NO ActiveTripFullWidget mounted.
    const sosPartial = fs.readFileSync(
      path.join(WIDGET_DIR, '..', '..', 'styles', 'styles', '_active-trip-sos.css'), 'utf8');
    const composedStyles = fs.readFileSync(
      path.join(WIDGET_DIR, '..', '..', 'styles', 'Styles.html'), 'utf8');
    for (const cls of ['.atf-sos-body', '.atf-sos-grid', '.atf-sos-box', '.atf-sos-protocol', '.atf-sos-mini']) {
      t.assert(sosPartial.indexOf(cls + ' {') !== -1 || sosPartial.indexOf(cls + '{') !== -1
        || new RegExp(cls.replace('.', '\\.') + '\\s*\\{').test(sosPartial),
        cls + ' is defined in _active-trip-sos.css');
      t.assert(new RegExp(cls.replace('.', '\\.') + '\\s*\\{').test(composedStyles),
        cls + ' reaches the composed Styles.html (run: npm run sync:styles)');
    }
    t.assert(mjsSrc.indexOf('.atf-sos-body {') === -1,
      'the SOS dialog body is no longer only in the widget style injector');

    // Every class the row emits is defined in this widget's own style block:
    // the row delta, its wrap rule, and the 44px minimum touch target.
    t.assert(/\.atf-day-pills\s*\{[^}]*flex-wrap:\s*wrap/.test(mjsSrc),
      '.atf-day-pills wraps the pills in the narrow briefing pane');
    t.assert(/\.atf-day-pills \.jfs-pill-btn\s*\{[^}]*min-width:\s*44px/.test(mjsSrc),
      'each day pill meets the 44px touch target');

    // User report: "this is pushed downwards". The shared pill inherited two
    // legacy unscoped rules from src/styles/styles/_forms.css — a 100%-width rule
    // on input/select/button and margin-top:25px on button — because only the
    // .journal-* wrappers reset those, and the AT panel is NOT one. Measured in
    // the real stylesheets at the 290px briefing pane: every pill took the row's
    // full width and sat 25px low, so with flex-wrap on the row they stacked one
    // per line (row height 165px → 28px once the primitive carried its own box).
    // Pinned in both directions: the primitive must neutralize the leak, and the
    // journal reset must NOT be what saves the AT panel.
    const pillRule = stripCssComments(
      (/\.jfs-pill-btn\s*\{([^}]*)\}/.exec(journalCss) || ['', ''])[1]);
    t.assert(/margin:\s*0/.test(pillRule),
      'the shared pill primitive neutralizes the legacy button margin leak (AGENTS.md §5.2)');
    t.assert(/width:\s*auto/.test(pillRule),
      'the shared pill primitive neutralizes the legacy 100%-width leak, so the AT row stays a row');
    const journalButtonReset = stripCssComments(
      (/(?:^|\n)\s*\.journal-widget button[^{]*\{([\s\S]*?)\}/.exec(journalCss) || ['', ''])[0]);
    t.assert(journalButtonReset.length > 0 && journalButtonReset.indexOf('.atf-') === -1,
      'the journal button reset does not cover the AT panel — the primitive carries its own box');
    t.assert(/\.atf-widget\s*\{/.test(mjsSrc),
      'the AT panel root is .atf-widget (not a .journal-* wrapper, so it gets no journal reset)');
  });

  await tester.group('tab bar renders as a segmented track, not loose buttons', (t) => {
    // User report: the Briefing / Route tab row had no background or border,
    // so it read as unrelated buttons floating on the widget glass. It is a
    // segmented control now — one inset track behind the tabs, matching the
    // Journal's full-panel tab bar.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Sierra', activity: 'hike',
          startDate: '2026-08-16T08:00', durationDays: 3, distance: 24,
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('class="atf-tabs-bar"') !== -1, 'the tab row still renders');
    t.assert(html.indexOf('class="atf-tab active" data-atf-tab="briefing"') !== -1,
      'the briefing tab is still the default active tab');

    // The track itself: a fill, a hairline and a radius — the three things the
    // report said were missing.
    const bar = mjsSrc.match(/\.atf-tabs-bar\s*\{([^}]*)\}/);
    t.assert(!!bar, '.atf-tabs-bar has a rule');
    const barCss = bar ? bar[1] : '';
    t.assert(/background:\s*rgba\(/.test(barCss), 'the track has a background fill');
    t.assert(/border:\s*1px solid/.test(barCss), 'the track has a border');
    t.assert(/border-radius:\s*\d+px/.test(barCss), 'the track is rounded');
    t.assert(/padding:\s*3px/.test(barCss), 'the tabs are inset inside the track');

    // Inset to the body's 16px so the tab row and the cards below share a
    // left edge, and the track never touches the widget edge.
    const bodyPad = (mjsSrc.match(/\.atf-body\s*\{[^}]*padding:\s*14px 16px/) || []).length === 1;
    t.assert(bodyPad, '.atf-body keeps its 14px/16px padding');
    t.assert(/margin:\s*12px 16px 0/.test(barCss), 'the track is inset to the body edge (16px)');

    // Keyboard focus was invisible on the panel's primary navigation.
    t.assert(/\.atf-tab:focus-visible\s*\{[^}]*outline:\s*2px solid/.test(mjsSrc),
      '.atf-tab has a visible focus ring');
    t.assert(/@media \(prefers-reduced-motion:reduce\)\{\s*\.atf-tab\s*\{\s*transition:none/.test(mjsSrc),
      'the tab transition is dropped under prefers-reduced-motion');

    // Segmented look: every tab is an equal-width cell of the track.
    const tab = mjsSrc.match(/\.atf-tab\s*\{([^}]*)\}/);
    t.assert(!!tab && /flex:\s*1/.test(tab[1]), 'tabs share the track equally');
    // ...and the legacy unscoped button rules stay neutralized.
    t.assert(!!tab && /margin:\s*0/.test(tab[1]) && /width:\s*auto/.test(tab[1]),
      'the legacy global button margin/width override is still in place');
  });

  // RT-3: every distance label in this companion goes through the canonical
  // Units module, so an imperial user reads miles — and the previous
  // hardcoded `.toFixed(1) + ' km'` threw on a non-numeric distance.
  await tester.group('RT-3: distance + elevation labels honour the unit preference', (t) => {
    // The status chip no longer carries a route distance (user request), so
    // the imperial contract is pinned on the figures the panel still renders:
    // the ACTIVE timeline's leg distances (built from the route distance) +
    // the itinerary's elevations. (A saved route's waypoints only carry a
    // `distance` when the record has one — no save path writes it today — so
    // the leg maths is the surface that always has a number.)
    const sb = buildSandbox({
      units: 'imperial',
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', destination: 'Loop', activity: 'hike', startDate: '2026-08-16', distance: 24, routeId: 'r1' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        mission_deployed_at: String(Date.now() - (2 * 3600 * 1000)),
      },
    });
    sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
    sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{
          id: 'r1', name: 'Sierra Loop', distance: 24,
          waypoints: [
            { name: 'Trailhead', elevation: 2000 },
            { name: 'Mid Ridge', elevation: 2400 },
            { name: 'Road End', elevation: 1900 },
          ],
        }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return [{ wpId: 'wp-0' }]; },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function () {},
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('7.5 mi') !== -1,
      'RT-3: timeline leg distances render miles under the imperial preference (12 km → 7.5 mi)');
    t.assert(html.indexOf('12.0 km') === -1 && html.indexOf('24.0 km') === -1,
      'RT-3: no kilometres leak into the imperial render');
    t.assert(html.indexOf('📍 3 stops') !== -1,
      'RT-3: the stop chip is a count, so it is unit-free');
    t.assert(!/\d+ m elev|\d+ m to go|\d+ m total/.test(html),
      'RT-3: no bare metre labels remain (all elevation/distances go through Units)');
  });

  // RT-4 kill-shot: a STRING distance used to crash `routeDist.toFixed(1)`,
  // and a strict `typeof === 'number'` check then dropped it entirely. The
  // draft distance is still coerced once — it now feeds the per-leg maths and
  // the distance-covered progress line (the route's TOTAL renders on the
  // Briefing Route Map card, not here).
  await tester.group('RT-4: a string draft distance is coerced, never thrown on', (t) => {
    const sb = buildSandbox({ storage: {
      td_shell_designer_draft: JSON.stringify({
        origin: 'Base', destination: 'Ridge', distance: '24.0', durationDays: 2, activity: 'hike', routeId: 'r1',
      }),
      td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      mission_deployed_at: String(Date.now() - (3600 * 1000)),
    } });
    sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
    sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    // Applied route with NO numeric distance: the draft's string is the only
    // distance the panel has (the old `else if` never ran in this case, so
    // every leg went empty even though the designer knew the number).
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', name: 'Ridge Loop', waypoints: [
          { name: 'Base' }, { name: 'Bluff' }, { name: 'Ridge' },
        ] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return [{ wpId: 'wp-0' }, { wpId: 'wp-1' }]; },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function () {},
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let threw = null;
    try { sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' }); } catch (e) { threw = e; }
    t.assert(threw === null, 'RT-4: a string distance does not throw');
    const html = slot._innerHTML;
    t.assert(html.indexOf('NaN') === -1, 'RT-4: no NaN leaks into the render');
    // The route pane IS the Trip Route panel now; "RT-4: the coerced string drives the distance covered (2 of 3 waypoints over 24 km)" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(html.indexOf('24.0 km') === -1, 'RT-4: the route total is still not restated');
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
    t.assert(html.indexOf('No gear items yet') !== -1,
      'pack tab explains the empty pack');
    // The route pane's empty state speaks in STOPS (user request) and no longer
    // sends the user to load a saved route: a trip with a start and a
    // destination lists its own chain (see the chain group below), so this copy
    // is reached only when the trip has no placed point at all.
    t.assert(html.indexOf('No stops yet') !== -1,
      'route surfaces show the real empty state');
  });

  // User request: the conditions card's Máx/Mín cells must be color-graded
  // by ACTUAL temperature (same forecastTempGrade scale as the Forecast
  // widget + designer env card) — a 35°C day must never render its min as
  // blue "cold". blind max=hot/min=cold position-based grading is gone.
  await tester.group('conditions card grades Máx/Mín by actual temperature (forecastTempGrade scale)', (t) => {
    function condHtmlFor(wData) {
      const sb = buildSandbox();
      sb.sandbox.window.__tdWeatherService = { getWeatherData: function () { return wData; } };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return slot._innerHTML;
    }
    const base = {
      current: { temp: 35, condition: 'Clouds', rain: 0, wind: 14, feel: 35 },
      days: [{ dt: Math.floor(Date.now() / 1000), actualHigh: 37, actualLow: 35 }],
    };

    // Hot day (35° min): BOTH cells must grade hot — the min must NOT read
    // cold. (This is the exact 37/35° scenario the user reported.)
    let html = condHtmlFor(base);
    t.assert(html.indexOf('val hot">37°C') !== -1,
      'hot day: Máx (37°) carries the hot class');
    t.assert(html.indexOf('val hot">35°C') !== -1,
      'hot day: Mín (35°) ALSO carries the hot class');
    t.assert(html.indexOf('val cold"') === -1,
      'hot day: no cell grades cold (35° is not cold)');

    // Mild day (18°/12°): both cells neutral — no grade class at all.
    html = condHtmlFor({ current: base.current, days: [{ dt: base.days[0].dt, actualHigh: 18, actualLow: 12 }] });
    t.assert(html.indexOf('val">18°C') !== -1 && html.indexOf('val">12°C') !== -1,
      'mild day: both cells carry no grade class (neutral)');

    // Cold day (6°/-1°): hi cold, lo freezing.
    html = condHtmlFor({ current: base.current, days: [{ dt: base.days[0].dt, actualHigh: 6, actualLow: -1 }] });
    t.assert(html.indexOf('val cold">6°C') !== -1 && html.indexOf('val freezing">-1°C') !== -1,
      'cold day: hi cold + lo freezing');

    // Warm day (27°/15°): hi warm, lo mild (neutral).
    html = condHtmlFor({ current: base.current, days: [{ dt: base.days[0].dt, actualHigh: 27, actualLow: 15 }] });
    t.assert(html.indexOf('val warm">27°C') !== -1 && html.indexOf('val">15°C') !== -1,
      'warm day: hi warm + lo neutral');

    // The canonical window.forecastTempGrade seam is respected when loaded.
    const sb = buildSandbox();
    sb.sandbox.window.forecastTempGrade = function () { return 'cold'; };
    sb.sandbox.window.__tdWeatherService = { getWeatherData: function () { return base; } };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const seamHtml = slot._innerHTML;
    t.assert(seamHtml.indexOf('val cold">37°C') !== -1 && seamHtml.indexOf('val cold">35°C') !== -1,
      'window.forecastTempGrade seam drives the grade when present');
  });

  // User report: the conditions note read "Trip planned end passed {ago}" — the
  // elapsed time the note exists to state was never rendered. The widget's _t
  // resolved the dictionary string but DROPPED the call's vars, and
  // window.globalT is a lookup only (js/i18n-dict.mjs does no interpolation), so
  // every {placeholder} in these notes shipped as raw text.
  await tester.group('conditions notes fill their {placeholders} (overdue + forecast horizon)', (t) => {
    const dayMs = 86400000;
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    // Five forecast days (today..+4) and a trip starting on day 6 — no forecast
    // day matches the trip start, which is the out-of-window branch both notes
    // live in.
    const wData = {
      current: { temp: 14, condition: 'Clear', rain: 0, wind: 12 },
      days: [0, 1, 2, 3, 4].map(function (i) {
        return { dt: Math.floor((dayStart + i * dayMs) / 1000), actualHigh: 18, actualLow: 8 };
      }),
    };
    const draft = {
      name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
      durationDays: 2, distance: 24,
      startDate: new Date(dayStart + 6 * dayMs).toISOString(),
    };
    function noteHtmlFor(overdue) {
      const sb = buildSandbox({ storage: { td_shell_designer_draft: JSON.stringify(draft) } });
      sb.sandbox.window.__tdWeatherService = { getWeatherData: function () { return wData; } };
      sb.sandbox.window.atDeriveTripOverdue = overdue;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return slot._innerHTML;
    }

    // Overdue trip: the note names HOW LONG AGO the planned window ended (the
    // canonical atDeriveTripOverdue label, injected here so the widget's own
    // copy is what's under test).
    const overdueHtml = noteHtmlFor(function () { return { minsPast: 135, label: '2h 15m' }; });
    t.assert(overdueHtml.indexOf('Trip planned end passed 2h 15m') !== -1,
      'overdue note states the elapsed time');
    t.assert(overdueHtml.indexOf('{ago}') === -1,
      'overdue note ships no literal {ago} placeholder');

    // Not overdue (no AT seam): the generic note names the forecast's OWN day
    // count instead of leaving {n} in the sentence.
    const horizonHtml = noteHtmlFor(null);
    t.assert(horizonHtml.indexOf('beyond the 5-day forecast') !== -1,
      'horizon note states the forecast day count');
    t.assert(horizonHtml.indexOf('{n}') === -1,
      'horizon note ships no literal {n} placeholder');

    // The CATALOG copy must carry the placeholder too — not just the inline
    // English fallback — so wire the real js/i18n-dict.mjs and the shell's
    // globalT → _sharedPanel.t chain the way index-shell does. A dictionary
    // edit that drops {ago} fails here instead of silently shipping again.
    const dictSb = buildSandbox({ storage: { td_shell_designer_draft: JSON.stringify(draft) } });
    dictSb.sandbox.window.__tdWeatherService = { getWeatherData: function () { return wData; } };
    dictSb.sandbox.window.atDeriveTripOverdue = function () { return { minsPast: 135, label: '2h 15m' }; };
    vm.runInContext(i18nDictSrc
      .replace(/^\s*export\s+default\s+TD_ATTR_BRIDGE_DICT;\s*$/m, 'globalThis.__TD_DICT = TD_ATTR_BRIDGE_DICT;'),
      dictSb.sandbox);
    dictSb.sandbox.window.globalT = function (key) {
      const entry = dictSb.sandbox.__TD_DICT.en[key];
      return (typeof entry === 'string' && entry) ? entry : key;
    };
    dictSb.sandbox.window._sharedPanel = { t: function (key, fallback) {
      const v = dictSb.sandbox.window.globalT(key);
      return (v && v !== key) ? v : (fallback || key);
    } };
    vm.runInContext(stripEsm(mjsSrc), dictSb.sandbox);
    const dictSlot = buildMockSlot();
    dictSb.sandbox.window.mountActiveTripFull(dictSlot, { state: 'active' });
    t.assert(dictSlot._innerHTML.indexOf('Trip planned end passed 2h 15m') !== -1
      && dictSlot._innerHTML.indexOf('{ago}') === -1,
      'the catalog copy itself fills {ago} through globalT → _sharedPanel.t');
  });

  // Regression: an in-progress trip whose start day has fallen off the front of
  // the forecast window (provider serves today onward) must still show current
  // conditions — not "beyond the 5-day forecast" — when the trip window still
  // overlaps available forecast days.
  await tester.group('active trip keeps conditions when trip start dropped from forecast horizon', (t) => {
    const dayMs = 86400000;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterday = new Date(todayStart - dayMs);
    yesterday.setHours(20, 12, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setHours(8, 23, 0, 0);
    const durationDays = (todayEnd.getTime() - yesterday.getTime()) / dayMs; // overnight, < 1
    const wData = {
      current: { temp: 17, condition: 'Clouds', rain: 0, wind: 14, feel: 17 },
      days: [0, 1, 2, 3, 4].map(function (i) {
        return {
          dt: Math.floor((todayStart + i * dayMs) / 1000),
          actualHigh: 18,
          actualLow: 10,
          hourly: [],
        };
      }),
    };
    const draft = {
      name: 'Overnight Loop',
      origin: 'Trailhead',
      activity: 'hike',
      durationDays: durationDays,
      startDate: yesterday.toISOString(),
    };
    const sb = buildSandbox({ storage: { td_shell_designer_draft: JSON.stringify(draft) } });
    sb.sandbox.window.__tdWeatherService = { getWeatherData: function () { return wData; } };
    sb.sandbox.window.atDeriveTripOverdue = function () { return null; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('beyond the') === -1 && html.indexOf('5-day forecast') === -1,
      'in-progress trip does not show a false "beyond the forecast" note');
    t.assert(html.indexOf('atf-cond-now') !== -1 || html.indexOf('atf-cond-grid') !== -1,
      'conditions content still renders for the covered part of the trip');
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
    t.assert(fullHtml.indexOf('Until departure') !== -1 && fullHtml.indexOf('🏁 Sierra Loop') === -1,
      'full: countdown sub reads Until departure only (the route’s ends belong to the Briefing Route Map card)');
    t.assert(fullHtml.indexOf('🥾 Hike') !== -1 && fullHtml.indexOf('⏱ 2d') !== -1
      && fullHtml.indexOf('🎒 50% packed') !== -1,
      'full: itinerary chips carry activity / duration / packed %');
    t.assert(fullHtml.indexOf('📍 24.0 km') === -1,
      'full: no route distance chip (the Briefing Route Map card owns the distance)');

    // Compact (Focus-card) — one glanceable strip under the head.
    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true });
    const compactHtml = compactSlot._innerHTML;
    t.assert(compactHtml.indexOf('atf-status--compact') !== -1 && compactHtml.indexOf('⏳ 2d') !== -1,
      'compact: status strip shows the countdown');
    t.assert(compactHtml.indexOf('🏁 Sierra Loop') === -1 && compactHtml.indexOf('🏁 Yosemite') === -1,
      'compact: the strip names trip state, never the route ends');
  });

  // User request: the Briefing Route Map card is the only place a route's
  // ENDPOINTS appear. The Active Trip status card used to name them three
  // times — the pre-deploy sub ('Until departure · 🏁 dest'), a '🏁 <end>' chip
  // when no other chip rendered, and the completed-trip sub. What is left is
  // trip STATE in every phase; the ends are one tab away on the card.
  await tester.group('trip status: no route endpoint in any phase (user request)', (t) => {
    const DRAFT = JSON.stringify({
      name: 'Sierra Loop', origin: 'Yosemite', destination: 'Sierra Loop',
      activity: 'hike', durationDays: 2, distance: 24,
      startDate: new Date(Date.now() + 2 * 86400000).toISOString(),
    });
    const htmlFor = function (state, extra) {
      const storage = Object.assign({
        'td_shell_designer_draft': DRAFT,
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: state }),
        ...(state === 'active' ? { mission_deployed_at: String(Date.now() - 3600 * 1000) } : {}),
      }, extra || {});
      const sb = buildSandbox({ storage: storage });
      sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
      sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: state });
      return { full: slot._innerHTML, sb: sb, slot: slot };
    };

    // Pre-deploy: a state sub, no endpoint.
    const pre = htmlFor('pre-deploy');
    t.assert(pre.full.indexOf('Until departure') !== -1,
      'pre-deploy: the sub still states the phase');
    t.assert(pre.full.indexOf('🏁 Sierra Loop') === -1 && pre.full.indexOf('🏁 Yosemite') === -1,
      'pre-deploy: neither the destination nor the origin is restated');

    // Pre-deploy with NO chips at all (no activity/duration/stops/gear): the
    // old fallback chip printed the endpoint — now there is no chip at all and
    // the sub node still says the phase.
    const bareSb = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ origin: 'Yosemite', destination: 'Sierra Loop' }),
    } });
    bareSb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    vm.runInContext(stripEsm(mjsSrc), bareSb.sandbox);
    const bareSlot = buildMockSlot();
    bareSb.sandbox.window.mountActiveTripFull(bareSlot, {});
    t.assert(bareSlot._innerHTML.indexOf('atf-status-chip') === -1,
      'bare pre-deploy: no endpoint fallback chip');
    t.assert(bareSlot._innerHTML.indexOf('atf-status-next') === -1,
      'bare pre-deploy: no next-waypoint row in the status card');

    // Active: the sub names the NEXT waypoint (trip state), never the end.
    // Active: the sub states the phase (the 'Next: <waypoint>' half is pinned
    // by the group above, which has an applied route).
    const active = htmlFor('active');
    t.assert(active.full.indexOf('On trail') !== -1,
      'active: the sub still states the phase');
    t.assert(active.full.indexOf('🏁 Sierra Loop') === -1,
      'active: the destination is not restated');

    // Complete: "Trip complete" says it; the sub line is dropped entirely.
    const done = htmlFor('complete');
    t.assert(done.full.indexOf('Trip complete') !== -1,
      'complete: the phase is stated');
    t.assert(done.full.indexOf('🏁 Sierra Loop') === -1 && done.full.indexOf('id="atf-status-sub"') === -1,
      'complete: no destination sub — the empty node is omitted');

    // Source contract: the label plumbing is gone, not merely unused, so a
    // later edit cannot reintroduce a second endpoint surface by accident.
    t.assert(!/destLabel|originLabel/.test(mjsSrc),
      'the widget has no destination/origin label plumbing left');
    t.assert(/function _atfConditionsCardHtml\(draft, wData, state, briefDayIdx\)/.test(mjsSrc)
      && /_wireAtfCardToggle\(slotEl, '\[data-atf-card="conditions"\]'/.test(mjsSrc),
      'the conditions card no longer threads an endpoint label');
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
    // Elapsed hero uses the Timer widget's HH:MM:SS format (user request):
    // deployed ~3h 12m ago → "03:12:00"-ish, identical wording to #ov-timer.
    t.assert(/⏱ 03:12:\d\d/.test(fullHtml),
      'active: elapsed time hero renders in HH:MM:SS (found ' + (fullHtml.match(/⏱[^<]*/) || ['none'])[0] + ')');
    // The next stop is stated ONCE: the merged Next Waypoint row of this same
    // card owns it, so the hero sub carries the phase alone (user request: the
    // active-trip panes carry one summary card, one statement of each fact).
    t.assert(fullHtml.indexOf('On trail') !== -1 && fullHtml.indexOf('Next: Waterfall') === -1,
      'active: the hero sub states the phase only — the merged row owns the next stop');
    t.assert(fullHtml.indexOf('data-atf-card="status"') === -1 && fullHtml.indexOf('atf-status-strip') !== -1,
      'active: the Trip Status card is gone — its facts render as a strip in the companion host');
    t.assert(fullHtml.indexOf('atf-companion-host') !== -1,
      'active: the status strip renders inside the companion host');
    // Removing the Trip Status card also removed its surface, leaving the
    // strip as loose text inside the host (user report 2026-11-17: "missing the
    // outer card. we used to have it"). The strip owns the card chrome now.
    t.assert(fullHtml.indexOf('atf-status-strip atf-status-card') !== -1,
      'active: the strip carries the outer card surface again');
    const stripCardRule = (mjsSrc.match(/\.atf-status-card \{[^}]*\}/) || [''])[0];
    t.assert(/border-radius:16px/.test(stripCardRule) && /background:linear-gradient/.test(stripCardRule),
      'active: the card surface is real chrome, not just layout');
    t.assert(fullHtml.indexOf('📍 3 stops') !== -1 && fullHtml.indexOf('📍 24.0 km') === -1,
      'active: the chip counts stops and never repeats the route distance');
    t.assert(fullHtml.indexOf('💧 3.4L') !== -1 && fullHtml.indexOf('🍎 1,850 kcal') !== -1
      && fullHtml.indexOf('🧂 4 tabs') !== -1,
      'active: hydration chips carry water / kcal / electrolyte tabs');

    // Compact Focus-card also gets the live strip.
    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'active' });
    const compactHtml = compactSlot._innerHTML;
    t.assert(compactHtml.indexOf('atf-status--compact') !== -1 && /⏱ 03:12:\d\d/.test(compactHtml),
      'active compact: status strip shows the elapsed time in HH:MM:SS');
    t.assert(compactHtml.indexOf('Next: Waterfall') !== -1,
      'active compact: status strip keeps the one-line next waypoint (no merged row there)');
  });

  // User report: the live hero read "⏱ 696:23:25" and the "On trail" label
  // slid left and right as the clock ticked. Two separate defects:
  //   • the hour count was never rolled over into days, so a 29-day trip
  //     printed 696 as if it were a clock hour;
  //   • the cell is a live clock in a flex row, so its width changing every
  //     second moved its neighbour.
  await tester.group('trip status: the elapsed clock rolls over into days, and the label stays put', (t) => {
    const mjs = fs.readFileSync(path.join(WIDGET_DIR, 'ActiveTripFullWidget.mjs'), 'utf8');

    // 696:23:25 was the reported reading — pin it as the exact elapsed value
    // so the regression cannot come back under a different trip length.
    const REPORTED = (696 * 3600) + (23 * 60) + 25;   // 2,507,005s ≈ 29.02 days
    const AT_FORMATTER = stripEsm(fs.readFileSync(path.join(WIDGET_DIR, '..', 'ActiveTripView.mjs'), 'utf8'));
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(AT_FORMATTER, sb.sandbox);
    const atFmt = sb.sandbox.window.atFormatHeroTimer;
    t.assert(typeof atFmt === 'function', 'the Active Trip hero timer formatter is reachable');
    if (typeof atFmt !== 'function') return;

    t.assert(atFmt(REPORTED) === '29d 0h 23m',
      'the reported 696:23:25 reading is 29 days and now reads "29d 0h 23m" (got: ' + atFmt(REPORTED) + ')');
    t.assert(atFmt(REPORTED).indexOf('696') === -1, 'no 3-digit hour ever reaches the hero');
    // Below 24h the clock shape is unchanged — the widget and the Timer row
    // must keep reading identically (the reason this format exists at all).
    t.assert(/^\d\d:\d\d:\d\d$/.test(atFmt(3 * 3600 + 12 * 60)),
      'under 24h it is still HH:MM:SS (got: ' + atFmt(3 * 3600 + 12 * 60) + ')');
    t.assert(atFmt(86400) === '1d 0h 0m', 'the rollover happens at exactly 24h');

    // Both affected widgets route through that ONE formatter, so the hero,
    // the Timer card and this widget cannot disagree about a long trip.
    t.assert(/window\.atFormatHeroTimer/.test(mjs),
      'ActiveTripFullWidget asks the shared AT timer formatter first');
    const timerSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TimerWidget.mjs'), 'utf8');
    t.assert(/window\.atFormatHeroTimer/.test(timerSrc),
      'TimerWidget asks the same formatter — the two clocks cannot drift');
    // Each also keeps an inline copy for a boot where the AT module has NOT
    // loaded, so THAT path must carry the rollover too or the bug returns in
    // it. Asserted against the clock functions themselves (not the file, where
    // an unrelated countdown's 86400 would satisfy a bare substring check).
    // Brace-balanced extraction: a regex body cannot be captured with a lazy
    // `\n\}` match (the function's own closing brace ends it, not the next
    // line's), so walk the braces from the declaration instead.
    function clockBody(src, fnName) {
      const start = src.indexOf('function ' + fnName);
      if (start === -1) return '';
      const open = src.indexOf('{', start);
      let depth = 0;
      for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) return src.slice(open, i);
      }
      return '';
    }
    const atfClock = clockBody(mjs, '_fmtClock');
    const timerClock = clockBody(timerSrc, 'fmtHms');
    t.assert(atfClock.length > 0 && timerClock.length > 0, 'both clock functions were located for inspection');
    t.assert(/86400/.test(atfClock),
      'ActiveTripFullWidget\'s inline clock fallback keeps the day rollover');
    t.assert(/86400/.test(timerClock),
      'TimerWidget\'s inline clock fallback keeps the day rollover');
    // The broken shape itself: an unbounded `h` with no day branch. (Asserted
    // positively below via the CSS reservation, not by pattern-matching this.)
    // The label-jitter fix: the flex cell that leads the row must not resize
    // on a tick, or its neighbour slides.
    const bigRule = (mjs.match(/\.atf-status-big \{[^}]*\}/) || [''])[0];
    t.assert(/font-variant-numeric:tabular-nums/.test(bigRule),
      'the clock uses tabular figures so digit width does not change (got: ' + bigRule + ')');
    t.assert(/min-width:\d+px/.test(bigRule),
      'the clock cell reserves the widest reading it can show (got: ' + bigRule + ')');
    const smRule = (mjs.match(/\.atf-status-hero-sm \{[^}]*\}/) || [''])[0];
    t.assert(/min-width:\d+px/.test(smRule) && /tabular-nums/.test(smRule),
      'the compact strip\'s clock reserves its width too (got: ' + smRule + ')');
  });

  // User report: the Next Waypoint gauge read "—" on a routed trip. A
  // CALCULATED route stores coordinates — and a height on each geometry vertex —
  // but no height per waypoint, so the panel's own field was empty while the
  // Elevation Profile widget drew a full profile from the same route. The gauge
  // now reads the shared profile seam (`ElevationProfile.stopsAlongRoute`), the
  // ONE place that knows both shapes, and it is omitted entirely when the route
  // carries no elevation at all (an "—" + "elevation" pair is noise, not a
  // fact). The stop-count duplicate is gone too: the chip states it, so the
  // itinerary door does not.
  await tester.group('trip status: elevation reads the route profile, and no fact is stated twice', (t) => {
    const elevationSrc = stripEsm(fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'elevation-profile.mjs'), 'utf8'));

    function mountWithRoute(route, draftExtra) {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify(Object.assign({
            name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
            durationDays: 1, distance: 24, routeId: 'r1',
          }, draftExtra || {})),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        },
      });
      sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
      sb.sandbox.window.SavedRoutesPanel = { getRoutes: function () { return [route]; } };
      // The real profile seam, loaded in the same order the shell does.
      vm.runInContext(elevationSrc, sb.sandbox);
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, {});
      return slot._innerHTML;
    }

    // A routed trip: geometry with z-values, waypoints with NO elevation field.
    const routed = {
      id: 'r1', distance: 24,
      routeFeature: { geometry: { type: 'LineString', coordinates: [
        [-3.0, 40.0, 1200], [-3.0, 40.05, 1500], [-3.0, 40.1, 1180],
      ] } },
      waypoints: [
        { name: 'Trailhead', distance: 0, lat: 40.0, lon: -3.0 },
        { name: 'Camp', distance: 12, lat: 40.05, lon: -3.0 },
      ],
    };
    const html = mountWithRoute(routed);
    // The route pane IS the Trip Route panel now; "a routed trip reads its stop heights from the route PROFILE" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "the profile’s gain and loss are summed once, in the progress card" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(html.indexOf('All Stops (2)') === -1 && html.indexOf('All Stops →') !== -1
      && html.indexOf('📍 2 stops') !== -1,
      'the stop count is stated once — by the chip, not by the itinerary door');

    // A route with no elevation anywhere: the gauge is omitted, not dashed.
    const flat = {
      id: 'r1', distance: 24,
      waypoints: [
        { name: 'Trailhead', distance: 0, lat: 40.0, lon: -3.0 },
        { name: 'Camp', distance: 12, lat: 40.05, lon: -3.0 },
      ],
    };
    const flatHtml = mountWithRoute(flat);
    t.assert(flatHtml.indexOf(' m</span> elev') === -1 && flatHtml.indexOf('>—<') === -1,
      'no elevation on the route: no gauge at all, never a dash');
    t.assert(flatHtml.indexOf(' gain · ') === -1,
      'and no gain/loss line is invented from an absent profile');
    t.assert(/\d[\d.,]* (km|mi)/.test(flatHtml),
      'the measured legs still render when the route carries coordinates');
  });

  // User request: the active-trip panes carry ONE summary card. The standalone
  // 📍 Next Waypoint card is gone; its content lives in the Trip Status card as
  // a ruled sub-row, so a reader gets the stop, its distance and its elevation
  // delta without scanning two cards for the same answer.
  await tester.group('trip status: the Next Waypoint row is folded into the one summary card', (t) => {
    function activeHtml(extra, wpOverrides) {
      const wps = (wpOverrides || [
        { name: 'Trailhead', distance: 0, elevation: 2000 },
        { name: 'Waterfall', distance: 6, elevation: 2400 },
        { name: 'Camp', distance: 12, elevation: 2100 },
      ]);
      const sb = buildSandbox({
        storage: Object.assign({
          'td_shell_designer_draft': JSON.stringify({
            name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
            durationDays: 1, distance: 24, routeId: 'r1',
          }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        }, extra || {}),
      });
      sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
      // The route's own stats are the authoritative gain/loss; a calculated
      // route carries them, so the progress card states them without a profile.
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () { return [{ id: 'r1', distance: 24, ascent: 400, descent: 300, waypoints: wps }]; },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, {});
      return { html: slot._innerHTML, slot: slot, sb: sb };
    }

    const up = activeHtml();
    const html = up.html;
    // Exactly one statement of the stop, and it sits INSIDE the status card
    // (between the card's opening div and the pane's next sibling card).
    t.assert(html.indexOf('data-atf-card="status"') === -1 && html.indexOf('id="atf-status-next"') === -1,
      'active: no Trip Status card and no second next-stop row');
    const hostIdx = html.indexOf('atf-companion-host');
    const stripIdx = html.indexOf('atf-status-strip');
    t.assert(hostIdx !== -1 && stripIdx > hostIdx,
      'the status facts live in a strip inside the Trip Dialer companion host');
    // The route pane IS the Trip Route panel now; "the route tab names the next stop (the companion repeats it)" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "the route tab states the stop elevation (the merged gauge)" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The jump to the itinerary is a real control now (it was a click-handled
    // <span>, unreachable by keyboard). The door does NOT restate the stop
    // count: the chip above already states it, and one card states one fact
    // once (user request: remove duplicated info).
    t.assert(/<button[^>]*data-jump-tab="route"/.test(html)
      && html.indexOf('All Stops →') !== -1 && html.indexOf('All Stops (3)') === -1,
      'the itinerary door is a <button> that leaves the stop count to the chips');

    // Downhill stop → loss wording + the sky tone class.
    const down = activeHtml({}, [
      { name: 'Trailhead', distance: 0, elevation: 2400 },
      { name: 'Saddle', distance: 4, elevation: 2000 },
    ]);
    // The route pane IS the Trip Route panel now; "the progress card states the route’s measured gain and loss" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "a route with heights still states elevation on its stops" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.


    // No trailhead elevation to subtract → the stop's own height, labelled
    // "elevation", exactly as the retired card fell back.
    const noBase = activeHtml({}, [
      { name: 'Trailhead', distance: 0 },
      { name: 'Saddle', distance: 4, elevation: 2000 },
    ]);
    t.assert(noBase.html.indexOf('2000 m') !== -1,
      'a stop without a trailhead height still states its own elevation');

    // Imperial preference: both figures follow it (the retired card hardcoded km).
    const impSb = buildSandbox({
      units: 'imperial',
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    impSb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 2000 },
          { name: 'Waterfall', distance: 6, elevation: 2400 },
        ] }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), impSb.sandbox);
    const impSlot = buildMockSlot();
    impSb.sandbox.window.mountActiveTripFull(impSlot, {});
    // The route pane IS the Trip Route panel now; "leg distance and elevation both honour the m/ft preference" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.


    // Plugin off → no Route tab → the row stays, the door to it does not.
    const noTab = activeHtml({ plugin_map: 'false' });
    t.assert(noTab.html.indexOf('atf-status-strip') !== -1
      && noTab.html.indexOf('data-jump-tab') === -1 && noTab.html.indexOf('All Stops') === -1,
      'without the Route tab the strip renders but offers no door');

    // Pre-deploy and completed trips state no "next" stop.
    const preSb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', durationDays: 1, routeId: 'r1',
        }),
      },
    });
    preSb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 2000 },
          { name: 'Waterfall', distance: 6, elevation: 2400 },
        ] }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), preSb.sandbox);
    const preSlot = buildMockSlot();
    preSb.sandbox.window.mountActiveTripFull(preSlot, {});
    t.assert(preSlot._innerHTML.indexOf('atf-status-next') === -1
      && preSlot._innerHTML.indexOf('Next Stop') === -1,
      'pre-deploy: no next-stop row (nothing to be next to yet)');

    const doneSb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', durationDays: 1, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }),
      },
    });
    doneSb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 2000 },
          { name: 'Waterfall', distance: 6, elevation: 2400 },
        ] }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), doneSb.sandbox);
    const doneSlot = buildMockSlot();
    doneSb.sandbox.window.mountActiveTripFull(doneSlot, {});
    t.assert(doneSlot._innerHTML.indexOf('atf-status-next') === -1,
      'complete: the recap card states no next stop');

    // Wiring: the door runs the panel\u2019s own tab switch (one handler, the Route
    // tab is clicked — never a second navigation path).
    const wiredSb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    wiredSb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 2000 },
          { name: 'Waterfall', distance: 6, elevation: 2400 },
        ] }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), wiredSb.sandbox);
    const fired = [];
    const routeTab = { clicks: 0, click() { this.clicks++; } };
    const slotW = buildMockSlot();
    slotW._els['[data-jump-tab]'] = { addEventListener(type, fn) { if (type === 'click') fired.push(fn); } };
    slotW._els['[data-atf-tab="route"]'] = routeTab;
    wiredSb.sandbox.window.mountActiveTripFull(slotW, {});
    t.assert(fired.length === 1, 'the row\u2019s door is wired exactly once');
    fired[0]();
    t.assert(routeTab.clicks === 1, 'tapping it activates the Route tab through the canonical tab switch');
    // Embedded on trail: the widget renders no tab bar (the side strip owns
    // Route & Stops), so there is no .atf-tab button to click. The door has to
    // hand the press to the side strip's activator (user report 2026-11-17:
    // "All Stops" did nothing on a live trip).
    const firedE = [];
    let sideRouteCalls = 0;
    const slotE = buildMockSlot();
    slotE._els['[data-jump-tab]'] = { addEventListener(type, fn) { if (type === 'click') firedE.push(fn); } };
    slotE.querySelectorAll = function () { return []; };
    wiredSb.sandbox.window.atShowActiveTripRouteTab = function () { sideRouteCalls++; };
    wiredSb.sandbox.window.mountActiveTripFull(slotE, { embedded: true });
    t.assert(firedE.length === 1, 'the embedded door is wired exactly once');
    firedE[0]();
    t.assert(sideRouteCalls === 1, 'and hands off to the side Route & Stops tab');

    // Source contract: one owner for the row, and the retired card is gone for
    // good (a later edit must not reintroduce a second card by accident).
    t.assert((html.match(/data-jump-tab="route"/g) || []).length === 1,
      'an active pane renders exactly one jump-to-itinerary control');
    t.assert(mjsSrc.indexOf('atf-status-strip') !== -1
      && !/atf-card-action[^\n]*data-jump-tab/.test(mjsSrc),
      'the strip is the one active status surface (no second card variant)');
  });

  // User request (de-duplication): the route's TOTAL distance renders on the
  // Briefing Route Map card only — the AT panel reports trip STATE. The Route
  // Progress card therefore prints the distance COVERED, and that figure is
  // the cumulative distance to the last waypoint the user checked in at (the
  // old line printed the route's total plus `routeDist - legDistances[current]`
  // as "done", which is the distance still AHEAD to the waypoint being
  // walked to).
  // User request (single source): once the Trip Dialer companion card is on
  // screen it owns the progress row and the next-stop row, so the route tab
  // states neither a second bar nor a second next-stop header — only the
  // route's own measurement, the legs, and the check-in ACTION.
  await tester.group('route tab: the companion card is the single progress + next-stop source', (t) => {
    function mountPane(withCompanion) {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({
            name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
            durationDays: 1, distance: 24, routeId: 'r1',
          }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
          'mission_deployed_at': String(Date.now() - 3600 * 1000),
        },
      });
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', distance: 24, ascent: 400, descent: 300, waypoints: [
            { name: 'Trailhead', distance: 0, lat: 37.70, lon: -119.50, elevation: 2000 },
            { name: 'Waterfall', distance: 6, lat: 37.72, lon: -119.49, elevation: 2400 },
            { name: 'Camp', distance: 12, lat: 37.74, lon: -119.48, elevation: 2100 },
          ] }];
        },
      };
      if (withCompanion) {
        sb.sandbox.window.TripDialerCompanionCard = {
          collect: function (draft) { return { draft: draft, phase: 'active' }; },
          render: function (params) {
            // The host hands the active status strip to the card so it renders
            // INSIDE the card (user report 2026-11); echo it here so the test
            // sees where it lands.
            return '<div class="br-card" data-trip-dialer-companion="1">'
              + '<div class="br-card-head"></div><div class="br-card-sep"></div>'
              + (params && params.onTrail && params.onTrail.clock
                ? '<div class="br-ot-clock" id="atf-status-big">' + params.onTrail.clock + '</div>' : '')
              + '<div class="br-ot-hero"><div class="br-ot-dist">1 / 24 km</div></div>'
              + '<div class="br-ot-route" role="img" aria-label="4 percent of the route covered"><i style="width:4%"></i><b style="left:4%"></b></div>'
              + '<div class="br-ot-next"><span>Next <b>Waterfall</b></span></div></div>';
          },
        };
      }
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      const html = slot._innerHTML;
      const start = html.indexOf('id="atf-pane-route"');
      return { html: html, pane: html.slice(start === -1 ? 0 : start) };
    }

    const withC = mountPane(true);
    const without = mountPane(false);
    // The route pane IS the Trip Route panel now; "no companion card → the route tab states progress and the next stop itself" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(withC.html.indexOf('data-trip-dialer-companion="1"') !== -1,
      'the companion card is on screen');
    t.assert(withC.html.indexOf('atf-status-strip') === -1
      && withC.html.indexOf('id="atf-status-big"') !== -1,
      'the companion card owns the status hero — no strip sits beside it');
    t.assert(withC.pane.indexOf('id="atf-route-progress-lbl"') === -1
      && withC.pane.indexOf('Route Progress') === -1,
      'companion on screen → the route tab renders no second progress bar');
    t.assert(withC.pane.indexOf('>Next: ') === -1,
      'and no second next-stop header (the companion names the stop)');
    // The route pane IS the Trip Route panel now; "the check-in ACTION survives — it is a control, not a restated fact" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "the route’s own measurement (gain / loss) still renders here" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

  });

  // User request: ANY stop can be marked as a camp or a resupply point from
  // the route tab, and the mark persists — the store owns it, the classifier
  // reads it back, and the row's chip follows that same classifier.
  await tester.group('route tab: any stop can be marked camp / resupply, and it persists', (t) => {
    const marks = { camp: [{ routeKey: 'r1', wpId: 'wp-0' }], resupply: [] };
    const toggle = (list, routeKey, wpId) => (list.some((e) => e.wpId === wpId)
      ? list.filter((e) => e.wpId !== wpId)
      : list.concat([{ routeKey: routeKey, wpId: wpId }]));
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 1800 },
          { name: 'Meadow', distance: 12, elevation: 2000 },
        ] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return []; },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function () {},
      loadBreaks: function () { return []; },
      activeTripBreak: function () { return null; },
      resupplyStopIds: function () { return marks.resupply.map((e) => e.wpId); },
      campStopIds: function () { return marks.camp.map((e) => e.wpId); },
      loadResupplyStops: function () { return marks.resupply.slice(); },
      saveResupplyStops: function (l) { marks.resupply = (l || []).slice(); },
      toggleResupplyStop: toggle,
      isResupplyStop: function (l, k, id) { return (l || []).some((e) => e.wpId === id); },
      loadCampStops: function () { return marks.camp.slice(); },
      saveCampStops: function (l) { marks.camp = (l || []).slice(); },
      toggleCampStop: toggle,
      isCampStop: function (l, k, id) { return (l || []).some((e) => e.wpId === id); },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const paneListeners = [];
    const slot = buildMockSlot();
    slot._els['#atf-pane-route'] = {
      addEventListener: function (type, fn) { if (type === 'click') paneListeners.push(fn); },
    };
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;

    t.assert((html.match(/<button[^>]*data-atf-mark="camp"/g) || []).length === 2,
      'every stop carries a camp mark control');
    t.assert((html.match(/<button[^>]*data-atf-mark="resupply"/g) || []).length === 2,
      'and a resupply one');
    t.assert(/data-atf-mark="camp" data-atf-mark-idx="0"[^>]*aria-pressed="true"/.test(html),
      'a stored camp mark renders pressed');
    t.assert(/data-atf-mark="camp" data-atf-mark-idx="1"[^>]*aria-pressed="false"/.test(html),
      'and an unmarked stop does not');
    t.assert(/data-atf-mark="resupply" data-atf-mark-idx="0"[^>]*aria-pressed="false"/.test(html),
      'the two statements are independent');

    // Press it: the store is written, the button states the new state, and the
    // row's chip is re-derived from the same classifier (never a local guess).
    const flagBox = { innerHTML: '' };
    const row = { querySelector: (sel) => (sel === '[data-atf-flags]' ? flagBox : null) };
    let pressedAfter = null;
    const attrs = { 'data-atf-mark': 'camp', 'data-atf-mark-idx': '1', 'data-atf-mark-id': 'wp-1' };
    const btn = {
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      setAttribute: (k, v) => { if (k === 'aria-pressed') pressedAfter = v; },
      classList: { toggle: function () {} },
      closest: (sel) => (sel === '.atf-tl-row' ? row : null),
    };
    t.assert(paneListeners.length === 1, 'the route pane wires the mark controls once');
    paneListeners[0]({
      target: { closest: (sel) => (sel === '[data-atf-mark]' ? btn : null) },
      preventDefault: function () {}, stopPropagation: function () {},
    });
    t.assert(pressedAfter === 'true', 'the button reports its new pressed state');
    t.assert(marks.camp.some((e) => e.wpId === 'wp-1'), 'the mark is persisted through the store');
    t.assert(flagBox.innerHTML.indexOf('atf-wp-flag--camp') !== -1,
      'and the row chip is re-derived from the same classifier');

    // The map plugin owns the MAP, not the route's actions (user request
    // 2026-11-17): with the plugin off the side strip still offers Route &
    // Stops, so the pane must still wire its marks and its check-in rather
    // than render buttons that do nothing.
    const sbOff = buildSandbox({
      storage: {
        plugin_map: 'false',
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sbOff.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0 }, { name: 'Saddle', distance: 4 },
        ] }];
      },
    };
    sbOff.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return []; },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function () {},
      loadCampStops: function () { return []; },
      saveCampStops: function () {},
      toggleCampStop: function (l) { return (l || []); },
      isCampStop: function () { return false; },
      loadResupplyStops: function () { return []; },
      saveResupplyStops: function () {},
      toggleResupplyStop: function (l) { return (l || []); },
      isResupplyStop: function () { return false; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    const offPaneListeners = [];
    let offCheckinWired = 0;
    slotOff._els['#atf-pane-route'] = {
      addEventListener: function (type, fn) { if (type === 'click') offPaneListeners.push(fn); },
    };
    slotOff._els['#atf-route-checkin'] = {
      addEventListener: function (type) { if (type === 'click') offCheckinWired++; },
      getAttribute: function () { return '0'; },
    };
    sbOff.sandbox.window.mountActiveTripFull(slotOff, { state: 'active' });
    t.assert(slotOff.innerHTML.indexOf('data-atf-tab="route"') === -1,
      'the map plugin is off for this mount (no Route tab in the widget bar)');
    t.assert(offPaneListeners.length === 1,
      'map plugin off: the route pane still wires its mark controls');
    t.assert(offCheckinWired === 1,
      'map plugin off: the check-in button is wired');
  });

  // A mis-tapped check-in used to move the pointer, the percentage, the pace
  // sample and the ETA everywhere with no way back (§3.13). The store's
  // removeCheckin is now reachable from every chronology row: the newest record
  // undoes on one press, an older one arms and names the cost first.
  await tester.group('trail chronology: a check-in can be undone from its row', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Trailhead', distance: 0 },
          { name: 'Saddle', distance: 4 },
        ] }];
      },
    };
    const saved = [];
    const updated = [];
    const toasts = [];
    const checks = [
      { wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 },
      { wpId: 'wp-1', routeKey: 'r1', timestamp: 2000 },
    ];
    sb.sandbox.window.globalShowToast = function (msg, kind) { toasts.push({ msg: msg, kind: kind }); };
    sb.sandbox.window.WaypointCheckins = {
      RETURN_WP_ID: 'wp-return',
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return checks.slice(); },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function (list) { saved.push((list || []).map(function (r) { return r.wpId; })); },
      removeCheckin: function (list, sel) {
        return (list || []).filter(function (r) {
          if (sel.wpId != null && String(r.wpId) !== String(sel.wpId)) return true;
          if (sel.timestamp != null && Number(r.timestamp) !== Number(sel.timestamp)) return true;
          return false;
        });
      },
      // The correction keeps the record and changes only its clock.
      updateCheckin: function (list, sel, patch) {
        updated.push({ wpId: sel.wpId, from: sel.timestamp, to: patch.timestamp });
        return (list || []).map(function (r) {
          if (String(r.wpId) === String(sel.wpId) && Number(r.timestamp) === Number(sel.timestamp)) {
            return Object.assign({}, r, patch);
          }
          return r;
        });
      },
    };
    // The chronology is the PROJECTION's output (TrailTimeline + TrailProgress
    // are real ESM imports the sandbox cannot resolve), so the harness loads the
    // real modules rather than letting the widget's guarded fallback hide them.
    const stripDefault = (src) => stripEsm(src).replace(/^default\s*\{[\s\S]*$/m, '');
    vm.runInContext(
      stripDefault(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailProgress.mjs'), 'utf8')),
      sb.sandbox, { filename: 'TrailProgress.mjs' });
    vm.runInContext(
      stripDefault(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailTimeline.mjs'), 'utf8')),
      sb.sandbox, { filename: 'TrailTimeline.mjs' });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const paneListeners = [];
    const paneChanges = [];
    slot._els['#atf-pane-route'] = {
      addEventListener: function (type, fn) {
        if (type === 'click') paneListeners.push(fn);
        if (type === 'change') paneChanges.push(fn);
      },
    };
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const undoButtons = slot.innerHTML.match(/data-atf-tl-undo="checkin"/g) || [];
    t.assert(undoButtons.length === 2,
      'every recorded arrival exposes its own undo (got ' + undoButtons.length + ')');
    t.assert(slot.innerHTML.indexOf('data-atf-tl-undo-wp="wp-1"') !== -1
      && slot.innerHTML.indexOf('data-atf-tl-undo-at="2000"') !== -1,
      'the row names the record it came from, not a guessed id');
    t.assert(paneListeners.length === 1, 'the route pane still wires ONE delegated listener');

    function undoBtn(wp, at) {
      const attrs = { 'data-atf-tl-undo': 'checkin', 'data-atf-tl-undo-wp': wp, 'data-atf-tl-undo-at': String(at) };
      return {
        _attrs: attrs,
        textContent: '',
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
        setAttribute(k, v) { attrs[k] = String(v); },
      };
    }
    function press(btn) {
      paneListeners[0]({
        target: { closest: (sel) => (sel === '[data-atf-tl-undo]' ? btn : null) },
        preventDefault() {}, stopPropagation() {},
      });
    }

    // The newest record is the common mis-tap: one press, no question.
    const newest = undoBtn('wp-1', 2000);
    press(newest);
    t.assert(saved.length === 1 && saved[0].join(',') === 'wp-0',
      'the newest check-in is removed on one press (saved ' + JSON.stringify(saved) + ')');
    t.assert(toasts.some((x) => x.msg === 'Check-in removed'),
      'the removal is announced in a toast');

    // An older record rewrites the history every derived number reads, so the
    // row arms and says so before it happens.
    const older = undoBtn('wp-0', 1000);
    press(older);
    t.assert(saved.length === 1 && older._attrs['data-atf-tl-undo-armed'] === 'true',
      'an older check-in asks first (no write on the first press)');
    t.assert(older.textContent === 'Undo?',
      'and the button itself states the pending action (got ' + JSON.stringify(older.textContent) + ')');
    press(older);
    t.assert(saved.length === 2 && saved[1].join(',') === 'wp-1',
      'a second press removes it and leaves the other record (saved ' + JSON.stringify(saved) + ')');

    // ── A wrong clock is CORRECTED in place, not deleted and re-recorded ──
    t.assert((slot.innerHTML.match(/data-atf-tl-edit="checkin"/g) || []).length === 2,
      'every arrival also offers its time for correction');
    t.assert(slot.innerHTML.indexOf('data-atf-tl-time>') !== -1,
      'the row time is its own element, so the input lands where the number is');

    const host = { textContent: '00:00', child: null, appendChild(el) { this.child = el; } };
    const row = { querySelector: (sel) => (sel === '[data-atf-tl-time]' ? host : null) };
    const editAttrs = { 'data-atf-tl-edit': 'checkin', 'data-atf-tl-edit-wp': 'wp-1', 'data-atf-tl-edit-at': '2000' };
    const editBtn = {
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(editAttrs, k) ? editAttrs[k] : null),
      closest: (sel) => (sel === '.atf-tl-row' ? row : null),
    };
    const created = [];
    sb.sandbox.document = {
      createElement() {
        const el = {
          _attrs: {}, value: '',
          setAttribute(k, v) { this._attrs[k] = String(v); },
          getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
          appendChild() {}, focus() {},
        };
        created.push(el);
        return el;
      },
    };
    paneListeners[0]({
      target: { closest: (sel) => (sel === '[data-atf-tl-edit]' ? editBtn : null) },
      preventDefault() {}, stopPropagation() {},
    });
    t.assert(created.length === 1 && host.child === created[0],
      'pressing Fix time puts a time input in the row itself');
    const timeInput = created[0];
    t.assert(timeInput._attrs['data-atf-tl-edit-wp'] === 'wp-1'
      && timeInput._attrs['data-atf-tl-edit-at'] === '2000',
      'the input carries the record it is correcting');

    timeInput.value = '09:30';
    paneChanges[0]({ target: timeInput });
    t.assert(updated.length === 1 && updated[0].wpId === 'wp-1' && updated[0].from === 2000,
      'the commit corrects the SAME record (updateCheckin, not a new one)');
    const fixedClock = new Date(updated[0].to);
    t.assert(fixedClock.getHours() === 9 && fixedClock.getMinutes() === 30,
      'the corrected clock is the one the user typed (got ' + fixedClock.getHours() + ':' + fixedClock.getMinutes() + ')');
    t.assert(saved.length === 3 && saved[2].indexOf('wp-1') !== -1,
      'and the corrected list is persisted through the store');
    t.assert(mjsSrc.indexOf('at.trail.editTimeFuture') !== -1,
      'a time in the future is refused rather than claiming an arrival nobody made');
  });

  // Two exits the app did not have (§3.12): stop where you are — records kept,
  // progress frozen, reversible — and reopen a trip that was stopped.
  await tester.group('trail chronology: the trip can be stopped and reopened', (t) => {
    function buildAbortSandbox(lifecycleState, lifecycleCalls) {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 1, distance: 24, routeId: 'r1' }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        },
      });
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', distance: 24, waypoints: [
            { name: 'Trailhead', distance: 0 }, { name: 'Saddle', distance: 4 },
          ] }];
        },
      };
      sb.sandbox.window.WaypointCheckins = {
        RETURN_WP_ID: 'wp-return',
        waypointId: function (wp, i) { return 'wp-' + i; },
        loadCheckins: function () { return [{ wpId: 'wp-0', routeKey: 'r1', timestamp: 1000 }]; },
        loadBreaks: function () { return []; },
        recordCheckin: function (l, r) { return (l || []).concat([r]); },
        saveCheckins: function () {},
      };
      sb.sandbox.window.TripLifecycle = {
        state: function () { return lifecycleState; },
        abort: function (at) { lifecycleCalls.push(['abort', at]); },
        reopen: function () { lifecycleCalls.push(['reopen']); },
      };
      const dialogs = [];
      sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogs.push(opts); };
      const stripDefault = (src) => stripEsm(src).replace(/^default\s*\{[\s\S]*$/m, '');
      vm.runInContext(
        stripDefault(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailProgress.mjs'), 'utf8')),
        sb.sandbox, { filename: 'TrailProgress.mjs' });
      vm.runInContext(
        stripDefault(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailTimeline.mjs'), 'utf8')),
        sb.sandbox, { filename: 'TrailTimeline.mjs' });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const clicks = [];
      slot._els['#atf-pane-route'] = {
        addEventListener: function (type, fn) { if (type === 'click') clicks.push(fn); },
      };
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return { slot, clicks, dialogs };
    }
    function press(clicks, sel, btn) {
      clicks[0]({
        target: { closest: (s) => (s === sel ? btn : null) },
        preventDefault() {}, stopPropagation() {},
      });
    }

    // Active: the action is offered, but behind the shared confirm.
    const calls = [];
    const active = buildAbortSandbox('active', calls);
    t.assert(active.slot.innerHTML.indexOf('data-atf-abort="1"') !== -1,
      'an active trip offers Stop trip at the foot of the chronology');
    press(active.clicks, '[data-atf-abort]', { getAttribute: () => null });
    t.assert(active.dialogs.length === 1 && active.dialogs[0].type === 'danger',
      'stopping asks first through the shared confirmation dialog');
    t.assert(calls.length === 0, 'nothing is written until the user confirms');
    t.assert(/Every check-in, break and mark is kept/i.test(active.dialogs[0].message),
      'the dialog states that the records survive');
    active.dialogs[0].onConfirm();
    t.assert(calls.length === 1 && calls[0][0] === 'abort' && calls[0][1] > 0,
      'confirming records the abort in the lifecycle store (got ' + JSON.stringify(calls) + ')');

    // Aborted: the chronology ends there, no check-in is offered, and the trip
    // can be reopened with the same records.
    const reopened = [];
    const aborted = buildAbortSandbox('aborted', reopened);
    t.assert(aborted.slot.innerHTML.indexOf('data-atf-reopen="1"') !== -1,
      'an aborted trip offers Reopen trip');
    t.assert(aborted.slot.innerHTML.indexOf('Trip aborted') !== -1,
      'the chronology states the trip ended early');
    t.assert(aborted.slot.innerHTML.indexOf('data-atf-abort="1"') === -1,
      'and stops offering the action it already took');
    t.assert(aborted.slot.innerHTML.indexOf('id="atf-route-checkin"') === -1,
      'an aborted trip offers no check-in (§3.12)');
    press(aborted.clicks, '[data-atf-reopen]', { getAttribute: () => null });
    t.assert(reopened.length === 1 && reopened[0][0] === 'reopen',
      'reopening goes through the lifecycle store, keeping every record');
  });

  // The Trail card's "Next:" row, the check-in CTA and the stop rows are ONE
  // answer (user report 2026-11-20: the Trail card said "Next: Start" while
  // the CTA checked in the destination). The next stop comes from the
  // projection once (`_atNextIdx`), and a stop is only painted DONE when the
  // store holds a record for it.
  await tester.group('route tab: one next stop across trail, CTA and stop rows', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 12, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 12, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 1000 },
          { name: 'Saddle', distance: 6, elevation: 1500 },
        ] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return [{ wpId: 'wp-0', timestamp: '2026-11-20T09:00:00Z' }]; },
      loadBreaks: function () { return []; },
      activeTripBreak: function () { return null; },
    };
    // The Trail card is the projection's output, so the sandbox needs the REAL
    // TrailProgress + TrailTimeline modules — a missing seam must not make the
    // card silently vanish.
    const stripDef = (s) => s
      .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
      .replace(/^export default[^;]*;[\s\S]*$/m, '')
      .replace(/^export /gm, '');
    vm.runInContext(
      stripDef(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailProgress.mjs'), 'utf8')),
      sb.sandbox, { filename: 'TrailProgress.mjs' });
    vm.runInContext(
      stripDef(fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'TrailTimeline.mjs'), 'utf8')),
      sb.sandbox, { filename: 'TrailTimeline.mjs' });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    const paneStart = html.indexOf('id="atf-pane-route"');
    const pane = html.slice(paneStart === -1 ? 0 : paneStart);
    const btnIdx = pane.indexOf('id="atf-route-checkin"');
    const btn = btnIdx === -1 ? '' : pane.slice(btnIdx, btnIdx + 400);
    // The route pane IS the Trip Route panel now; "the CTA checks in the stop the projection calls next" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(/atf-rt-card--trail" hidden/.test(mjsSrc),
      'the trail card is hidden in the route pane \u2014 the panel replaced it');
    const trailStart2 = pane.indexOf('atf-rt-card--trail');
    const trailCard2 = trailStart2 === -1 ? '' : pane.slice(trailStart2, trailStart2 + 900);
    t.assert(trailCard2.indexOf('Saddle') !== -1,
      'the Trail card names that same stop (got ' + trailCard2 + ')');
    t.assert(pane.indexOf('atf-tl-name--done">Trailhead') !== -1,
      'the recorded stop is painted done');
    t.assert(pane.indexOf('atf-tl-name--done">Saddle') === -1,
      'and the stop with no record is not (no position-derived "done")');
  });

  // Take a break (user request 2026-11-20): the pause is the ONE break store
  // (`WaypointCheckins.toggleTripBreak` / `endTripBreak`), never a second
  // timer here, and the button reports the state it reads back.
  await tester.group('route tab: Take a break writes the one break store', (t) => {
    const build = (open) => {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({
            name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
            durationDays: 1, distance: 12, routeId: 'r1',
          }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        },
      });
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', distance: 12, waypoints: [
            { name: 'Trailhead', distance: 0, elevation: 1000 },
            { name: 'Saddle', distance: 6, elevation: 1500 },
          ] }];
        },
      };
      const calls = { toggle: 0, end: 0 };
      sb.sandbox.window.WaypointCheckins = {
        waypointId: function (wp, i) { return 'wp-' + i; },
        loadCheckins: function () { return []; },
        loadBreaks: function () { return open ? [{ startedAt: Date.now() - 240000 }] : []; },
        activeTripBreak: function () { return open ? { mins: 4, clock: '09:15' } : null; },
        toggleTripBreak: function () { calls.toggle++; return { open: true, record: {} }; },
        endTripBreak: function () { calls.end++; return { open: false, record: null }; },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const listeners = [];
      slot._els['#atf-pane-route'] = {
        addEventListener: function (type, fn) { if (type === 'click') listeners.push(fn); },
      };
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return { slot, listeners, calls };
    };

    const running = build(false);
    const html = running.slot._innerHTML;
    const breakIdx = html.indexOf('data-atf-break="1"');
    const btnHtml = breakIdx === -1 ? '' : html.slice(breakIdx, breakIdx + 600);
    // The route pane IS the Trip Route panel now; "the next-stop card offers Take a break" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "and states that no break is running" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "it rides the check-in action row instead of a second CTA block" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    running.listeners[0]({
      target: { closest: (sel) => (sel === '[data-atf-break]' ? {} : null) },
      preventDefault: function () {}, stopPropagation: function () {},
    });
    t.assert(running.calls.toggle === 1 && running.calls.end === 0,
      'the press starts it through toggleTripBreak');

    const onBreak = build(true);
    const openHtml = onBreak.slot._innerHTML;
    const openIdx = openHtml.indexOf('data-atf-break="1"');
    const openBtn = openIdx === -1 ? '' : openHtml.slice(openIdx, openIdx + 600);
    // The route pane IS the Trip Route panel now; "a running break turns the button into End break" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    onBreak.listeners[0]({
      target: { closest: (sel) => (sel === '[data-atf-break]' ? {} : null) },
      preventDefault: function () {}, stopPropagation: function () {},
    });
    t.assert(onBreak.calls.end === 1 && onBreak.calls.toggle === 0,
      'and the press ends it through endTripBreak, not a second toggle');
  });

  // Footer exits (user request 2026-11-21): Take a break and Stop trip are in
  // the footer of every tab, not only inside the Route pane, and they are the
  // same two seams those surfaces use — no second break timer, no second end.
  await tester.group('footer: live-trip exits (break toggle + Stop trip)', (t) => {
    const build = (open) => {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({
            name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
            durationDays: 1, distance: 12, routeId: 'r1',
          }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        },
      });
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', distance: 12, waypoints: [{ name: 'Trailhead', distance: 0 }] }];
        },
      };
      const calls = { toggle: 0, end: 0, abort: 0 };
      sb.sandbox.window.WaypointCheckins = {
        waypointId: function (wp, i) { return 'wp-' + i; },
        loadCheckins: function () { return []; },
        loadBreaks: function () { return open ? [{ startedAt: Date.now() - 60000 }] : []; },
        activeTripBreak: function () { return open ? { mins: 1 } : null; },
        toggleTripBreak: function () { calls.toggle++; return { open: true, record: {} }; },
        endTripBreak: function () { calls.end++; return { open: false, record: null }; },
      };
      sb.sandbox.window.TripLifecycle = {
        state: function () { return 'active'; },
        abort: function () { calls.abort++; },
        reopen: function () {},
      };
      const dialogs = [];
      sb.sandbox.window.globalShowConfirmDialogV2 = function (o) { dialogs.push(o); };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const footClicks = [];
      const stopClicks = [];
      slot._els['#atf-foot-break'] = {
        addEventListener: function (type, fn) { if (type === 'click') footClicks.push(fn); },
      };
      slot._els['#atf-foot-stop'] = {
        addEventListener: function (type, fn) { if (type === 'click') stopClicks.push(fn); },
      };
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return { slot, calls, dialogs, footClicks, stopClicks };
    };

    const running = build(false);
    const html = running.slot._innerHTML;
    // The route tab no longer carries its own break/stop footer (user request
    // 2026-11-21): the Trip Route panel mounted above the chronology owns both
    // exits, and the Trail card carries Stop trip. One action per surface.
    t.assert(html.indexOf('id="atf-foot-break"') === -1
      && html.indexOf('id="atf-foot-stop"') === -1,
      'the tab does not duplicate the panel\u2019s break/stop exits');
    t.assert(html.indexOf('class="atf-foot-actions"') === -1,
      'and renders no second footer row for them');
    t.assert(running.footClicks.length === 0 && running.stopClicks.length === 0,
      'so nothing in the tab is wired to toggle a break or stop the trip');
  });

  // Camp / resupply are ONE menu per stop (user request 2026-11-20): two
  // always-visible pills under every row made a two-stop route carry four
  // controls for a mark most trips never use. The options are the same
  // store-backed buttons, inside a closed popover the ⋯ trigger opens.
  await tester.group('route tab: camp / resupply collapse into one menu per stop', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 1, distance: 12, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 12, waypoints: [
          { name: 'Trailhead', distance: 0, elevation: 1000 },
          { name: 'Saddle', distance: 6, elevation: 1500 },
        ] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return []; },
      loadBreaks: function () { return []; },
      activeTripBreak: function () { return null; },
      resupplyStopIds: function () { return []; },
      campStopIds: function () { return []; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const listeners = [];
    const slot = buildMockSlot();
    slot._els['#atf-pane-route'] = {
      addEventListener: function (type, fn) { if (type === 'click') listeners.push(fn); },
    };
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert((html.match(/data-atf-mark-menu="1"/g) || []).length === 2,
      'each stop carries exactly one menu trigger (got '
        + (html.match(/data-atf-mark-menu="1"/g) || []).length + ')');
    t.assert((html.match(/data-atf-mark="camp"/g) || []).length === 2
      && (html.match(/data-atf-mark="resupply"/g) || []).length === 2,
      'both options still exist for every stop, inside the menus');
    t.assert(/data-atf-mark-pop="0"[^>]*hidden/.test(html),
      'the menu starts closed');
    t.assert(/data-atf-mark-menu="1"[^>]*aria-expanded="false"/.test(html),
      'and the trigger says so');

    // The trigger opens its own popover and flips aria-expanded.
    const popState = { hidden: true };
    let expanded = null;
    const pop = {
      hasAttribute: (k) => (k === 'hidden' ? popState.hidden : false),
      setAttribute: (k) => { if (k === 'hidden') popState.hidden = true; },
      removeAttribute: (k) => { if (k === 'hidden') popState.hidden = false; },
    };
    const trigger = {
      setAttribute: (k, v) => { if (k === 'aria-expanded') expanded = v; },
      closest: (sel) => (sel === '.atf-mark-row' ? rowStub
        : (sel === '[data-atf-mark-menu]' ? trigger : null)),
    };
    const rowStub = { querySelector: (sel) => (sel === '[data-atf-mark-pop]' ? pop : null) };
    listeners[0]({
      target: { closest: (sel) => (sel === '[data-atf-mark-menu]' ? trigger : null) },
      preventDefault: function () {}, stopPropagation: function () {},
    });
    t.assert(popState.hidden === false && expanded === 'true',
      'pressing the trigger opens its menu (pop hidden=' + popState.hidden
        + ', aria-expanded=' + expanded + ')');
  });

  // User request (flagged waypoints): a camp or a resupply stop is not just
  // another pin — the route timeline and the next-stop card must say so, and
  // they must say it from ONE classifier so a stop cannot be flagged in one
  // place and plain in another.
  await tester.group('route tab: camps and resupply stops are flagged waypoints', (t) => {
    const sb = buildSandbox({
      storage: {
        // Base camp is the FIRST stop, so the next-stop card is about it.
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 2, distance: 24, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', distance: 24, waypoints: [
          { name: 'Base camp', distance: 0, type: 'camp', elevation: 2000 },
          { name: 'Village', distance: 6, elevation: 2100 },
          { name: 'Ridge', distance: 12, elevation: 2400 },
          { name: 'Spring', distance: 18, pointType: 'water', elevation: 2200 },
          { name: 'Mirador', distance: 20, type: 'viewpoint', elevation: 2500 },
        ] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return 'wp-' + i; },
      loadCheckins: function () { return []; },
      recordCheckin: function (l, r) { return (l || []).concat([r]); },
      saveCheckins: function () {},
      // The user marked the second stop as a resupply point.
      resupplyStopIds: function () { return ['wp-1']; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    const paneStart = html.indexOf('id="atf-pane-route"');
    const pane = html.slice(paneStart === -1 ? 0 : paneStart);

    // The next-stop CARD ends at the check-in button; the timeline follows it.
    const btnIdx = pane.indexOf('id="atf-route-checkin"');
    const nextCard = btnIdx === -1 ? '' : pane.slice(Math.max(0, btnIdx - 1800), btnIdx);
    const timeline = btnIdx === -1 ? pane : pane.slice(btnIdx);
    t.assert(timeline.indexOf('atf-wp-flag--camp') !== -1 && timeline.indexOf(' Camp<') !== -1,
      'a typed camp stop carries the camp chip on the timeline');
    t.assert(timeline.indexOf('atf-wp-flag--resupply') !== -1 && timeline.indexOf(' Resupply<') !== -1,
      'a user-marked resupply stop carries the resupply chip');
    t.assert((timeline.match(/atf-wp-flag--camp/g) || []).length === 1,
      'only the camp stop is flagged as a camp on the timeline');
    t.assert((timeline.match(/atf-wp-flag--resupply/g) || []).length === 1,
      'and only the marked stop is flagged as a resupply');
    // The route pane IS the Trip Route panel now; "the next-stop card flags the camp it is taking you to" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(nextCard.indexOf('atf-wp-flag--resupply') === -1,
      'and does not borrow the resupply flag from another stop');
    // Same classifier, two more kinds (user request): a water source and a
    // viewpoint wear the same chip shape as camp / resupply, from the same
    // type fields the map picker and discovery write.
    t.assert(timeline.indexOf('atf-wp-flag--water') !== -1 && timeline.indexOf(' Water source</span>') !== -1,
      'a water-source stop carries the water chip');
    t.assert(timeline.indexOf('atf-wp-flag--viewpoint') !== -1 && timeline.indexOf(' Viewpoint</span>') !== -1,
      'a viewpoint stop carries the viewpoint chip');
    t.assert((timeline.match(/atf-wp-flag--water/g) || []).length === 1
      && (timeline.match(/atf-wp-flag--viewpoint/g) || []).length === 1,
      'one chip each — the kinds do not bleed onto other stops');
    t.assert(nextCard.indexOf('atf-wp-flag--water') === -1
      && nextCard.indexOf('atf-wp-flag--viewpoint') === -1,
      'the next-stop card only flags the stop it actually names');

    // One classifier: the flags resolve through the dict (a Spanish card must
    // not read "Camp") and the identity fields survive the route projection.
    t.assert(mjsSrc.indexOf('function _atfWaypointFlags') !== -1
      && mjsSrc.indexOf('_atfWaypointFlags(_tw') !== -1
      && mjsSrc.indexOf('_atfWaypointFlags(_nwp') === -1,
      'the chronology reads the shared camp/resupply classifier (the next-stop card is the panel now)');
    t.assert(/id: \(rwp\.id != null[\s\S]{0,400}resupply: rwp\.resupply/.test(mjsSrc),
      'the route projection keeps each stop’s id and camp/resupply flags');
  });

  await tester.group('route progress: distance covered, never the route total', (t) => {
    function progressHtml(checkedIds) {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 1, distance: 24, routeId: 'r1' }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
          'mission_deployed_at': String(Date.now() - (3 * 3600) * 1000),
        },
      });
      sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
      sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
      sb.sandbox.window.SavedRoutesPanel = {
        getRoutes: function () {
          return [{ id: 'r1', name: 'Sierra Loop', distance: 24, waypoints: [
            { name: 'Trailhead', distance: 0, elevation: 2000 },
            { name: 'Waterfall', distance: 12, elevation: 2400 },
            { name: 'Camp', distance: 24, elevation: 2100 },
          ] }];
        },
      };
      sb.sandbox.window.WaypointCheckins = {
        waypointId: function (wp, i) { return (wp && wp.id) ? String(wp.id) : 'wp-' + i; },
        loadCheckins: function () {
          return checkedIds.map(function (id) { return { wpId: id, routeKey: 'r1' }; });
        },
        recordCheckin: function (list, rec) { return (list || []).concat([rec]); },
        saveCheckins: function () {},
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return slot._innerHTML;
    }

    // Nothing checked in yet: no covered figure at all ("0.0 km done" is
    // noise), and no route total anywhere in the panel.
    // Progress is measured by the CLOCK, not by how many stops exist (user
    // request 2026-11: "depending on the duration of the route, not just if I
    // have 2 locations"), so a running trip states a covered figure before its
    // first check-in — and still never the route total.
    const none = progressHtml([]);
    // The route pane IS the Trip Route panel now; "a running trip states the distance its clock has covered" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(none.indexOf('24.0 km') === -1, 'the route total is not restated');
    t.assert(none.indexOf(' total') === -1, 'no "total" distance label anywhere in the panel');

    // Two of three waypoints checked in → the cumulative distance to the last
    // checked waypoint (24 km over 2 equal legs → 12 km covered).
    const partial = progressHtml(['wp-0', 'wp-1']);
    // The route pane IS the Trip Route panel now; "the covered figure is the cumulative distance to the last checked waypoint" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(partial.indexOf('24.0 km done') === -1 && partial.indexOf(' total') === -1,
      'progress never prints the route total');
    // The route pane IS the Trip Route panel now; "the check-in counter states stops (user request)" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.


    // Every waypoint checked in → the whole route, stated as covered.
    const done = progressHtml(['wp-0', 'wp-1', 'wp-2']);
    // The route pane IS the Trip Route panel now; "a finished route reports the full distance covered" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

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
    const compactLaunch = slot._innerHTML.slice(slot._innerHTML.indexOf('atf-launch-btn'));
    t.assert(compactLaunch.indexOf('🚀 START TRIP') !== -1 && compactLaunch.indexOf('⚠️') === -1,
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

  // Active trips no longer render the launch CTA (LOG MY TRIP / FINISH TRIP)
  // in the Active Trip full widget.
  await tester.group('active trip: launch CTA is removed', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'active' });
    t.assert(compactSlot._innerHTML.indexOf('atf-launch-btn') === -1,
      'active compact view does not render the launch CTA');
    t.assert(compactSlot._innerHTML.indexOf('LOG MY TRIP') === -1 && compactSlot._innerHTML.indexOf('FINISH TRIP') === -1,
      'active compact view shows no LOG MY TRIP / FINISH TRIP label');

    const fullSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(fullSlot, { state: 'active' });
    t.assert(fullSlot._innerHTML.indexOf('LOG MY TRIP') === -1 && fullSlot._innerHTML.indexOf('FINISH TRIP') === -1,
      'active full view shows no LOG MY TRIP / FINISH TRIP label');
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
    const els = { '#atf-pack-all': makeBtn(), '#atf-open-gear-pack': makeBtn() };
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

    // The secondary action OPENS the Gear Pack. It used to Reset — clear every
    // packed row — from a 24px ghost button sitting one press from Pack All, on
    // the card whose job is to SHOW what is packed.
    // It routes through the ACTIVE TRIP's gear router — the one behind the rail
    // tab, the stepper chip and Edit Pack, and the thing that opens
    // `gearPackOpenEditModal`. `globalOpenWidgetFullPanel('GearPack')` is the
    // FALLBACK, so both are recorded and the order is asserted: the checklist
    // first, because that is what the button is named after.
    const routed = [];
    const opened = [];
    sb.sandbox.window.atRoutePanelToSideInspector = function (panel, opts) { routed.push([panel, opts]); return true; };
    sb.sandbox.window.globalOpenWidgetFullPanel = function (name) { opened.push(name); return true; };
    els['#atf-open-gear-pack'].fire('click');
    const cl2 = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(routed.length === 1 && routed[0][0] === 'gear-checklist',
      'the secondary action routes to the Active Trip gear checklist surface');
    t.assert(routed[0][1] && routed[0][1].opener === els['#atf-open-gear-pack'],
      '…handing itself over as the opener, so the modal restores focus to this button');
    t.assert(opened.length === 0,
      '…and does NOT fall through to the widget seam when the router answered');
    t.assert(cl2['Tent'] === true && cl2['Puffy Jacket'] === true,
      'and it writes NOTHING — a card that shows the pack no longer clears it (got '
      + JSON.stringify(cl2) + ')');
    t.assert(rows[0]._chk.classList.contains('checked'),
      'the row check states survive the press');

    // Pack All → all checked + persisted true.
    els['#atf-pack-all'].fire('click');
    const cl3 = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(cl3['Tent'] === true && cl3['Puffy Jacket'] === true, 'Pack All persists every item as packed');
  });

  // The panel used to keep its own checklist writer, and that writer had two
  // defects the canonical seam removes. The stored key is the item's OWN name
  // while the universe's is the NORMALIZED one, so writing the row's name left
  // a `true` under the decorated spelling that a `false` under the plain one
  // could never beat — `_packedKeySet` only ever ADDS on `=== true` — and the
  // panel also accepted an array checklist, whose merged write
  // `JSON.stringify` discards on the way out.
  await tester.group('gear tab: a pack write goes through the canonical seam, not a private key', (t) => {
    function buildRows(checklist) {
      function makeChk(checked) {
        const cls = new Set(checked ? ['checked'] : []);
        return {
          classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
        };
      }
      function makeRow(name, wt, type, checked) {
        const handlers = {};
        return {
          _handlers: handlers,
          _attrs: { 'data-name': name, 'data-weight': String(wt), 'data-type': type },
          _chk: makeChk(checked),
          addEventListener(t, fn) { handlers[t] = fn; },
          getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; },
          querySelector(sel) { return sel === '.atf-gear-chk' ? this._chk : null; },
        };
      }
      // The list carries the PLAIN name while the store carries the decorated
      // one — the exact state that made the untick silently fail.
      return [makeRow('Puffy Jacket', 450, 'base', true), makeRow('Tent', 1800, 'base', true)];
    }
    function makeBtn() {
      const handlers = {};
      return { addEventListener(t, fn) { handlers[t] = fn; }, fire(t) { if (handlers[t]) handlers[t](); } };
    }
    function harness(storage) {
      const sb = buildSandbox({ storage: Object.assign({
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      }, storage || {}) });
      sb.sandbox.window.lastApiResult = {
        totalList: [
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        ],
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const rows = buildRows();
      const els = { '#atf-pack-all': makeBtn(), '#atf-open-gear-pack': makeBtn() };
      const slot = {
        _innerHTML: '',
        _els: els,
        set innerHTML(v) { this._innerHTML = String(v); },
        get innerHTML() { return this._innerHTML; },
        querySelector(sel) { return sel in this._els ? this._els[sel] : null; },
        querySelectorAll(sel) { return sel === '.atf-gear-item' ? rows : []; },
      };
      sb.sandbox.window.mountActiveTripFull(slot);
      return { sb: sb, rows: rows, els: els };
    }

    // 1. Unticking a row whose stored key is decorated must land ON that key.
    let h = harness({ td_gear_checklist: JSON.stringify({ 'Puffy Jacket 🧥': true, Tent: true }) });
    h.rows[0]._handlers.click();
    let cl = JSON.parse(h.sb.storage['td_gear_checklist']);
    t.assert(cl['Puffy Jacket 🧥'] === false,
      'unticking writes the EXISTING decorated key, not a second plain one (got: ' + JSON.stringify(cl) + ')');
    t.assert(cl['puffy jacket'] === undefined && cl['Puffy Jacket'] === undefined,
      'and leaves no spelling-duplicate entry behind');
    t.assert(h.sb.sandbox._packedKeyHas(h.sb.sandbox._packedKeySet(h.sb.sandbox._getPackedState()), 'Puffy Jacket') === false,
      'so the item now reads as UNPACKED to every surface, not just this panel');
    t.assert(JSON.parse(h.sb.storage['td_gear_checklist']).Tent === true,
      'and the other entries survive the merge');

    // 2. An array-shaped checklist is a supported state. The private writer
    //    merged into the array and `JSON.stringify` dropped the string key, so
    //    the write was discarded: the checkbox moved and nothing persisted.
    h = harness({ td_gear_checklist: '["Tent"]' });
    h.rows[1]._handlers.click(); // Tent, rendered packed → untick
    const healed = JSON.parse(h.sb.storage['td_gear_checklist']);
    t.assert(!Array.isArray(healed) && healed.Tent === false,
      'a tick on an array-shaped checklist persists instead of being dropped (got: '
        + h.sb.storage['td_gear_checklist'] + ')');
    t.assert(h.sb.storage['td_gear_checklist'].indexOf('[') === -1,
      'and the array shape is normalized, so the next write has a key to land on');

    // 3. The bulk buttons STATE a value; they must not invert it.
    h = harness({ td_gear_checklist: JSON.stringify({ 'Puffy Jacket': true, Tent: false }) });
    h.els['#atf-pack-all'].fire('click');
    cl = JSON.parse(h.sb.storage['td_gear_checklist']);
    t.assert(cl['Puffy Jacket'] === true && cl.Tent === true,
      'Pack All sets every row to packed, including one already packed (got: ' + JSON.stringify(cl) + ')');
    // …and the OTHER bulk button is not a bulk button any more: it opens the
    // Gear Pack. Asserted here because this group is about "the bulk buttons
    // STATE a value" — the survivor must still not invert the map.
    h.sb.sandbox.window.globalOpenWidgetFullPanel = function () { return true; };
    h.els['#atf-open-gear-pack'].fire('click');
    cl = JSON.parse(h.sb.storage['td_gear_checklist']);
    t.assert(cl['Puffy Jacket'] === true && cl.Tent === true,
      'the Open Gear Pack action leaves every row exactly as Pack All left it (got: '
      + JSON.stringify(cl) + ')');
  });

  // The metrics grid: THREE columns (so six tiles read as two clean lines rather
  // than one long strip), plus the two halves of the audit as COUNTS.
  //
  // The Dead Weight tile answers the audit in GRAMS and only appears once
  // something is flagged, so a reader with nothing flagged had no way to see
  // that the review was clean — and "3 unused socks" and "1 unused tent" are
  // both "480 g". The counts come from the same canonical map, and "used" is
  // what is left after the flagged rows.
  await tester.group('the gear metrics grid is 3 columns and counts used/unused', (t) => {
    const css = (mjsSrc.match(/\.atf-gear-v2 \.gp2-metrics \{[^}]*\}/) || [''])[0];
    t.assert(/display:\s*grid/.test(css), 'the metrics are a grid, not a flex strip');
    // AT MOST TWO ROWS. There are seven tiles, and seven cannot be two rows of
    // three: 4 + 3 is the only split that honours it, so the desktop grid is
    // four across (and holds eight, so the next tile cannot quietly make it
    // three lines).
    // EVEN rows, and the count decides them: `ceil(tiles / 2)`. Six tiles are
    // 3 + 3 rather than 4 + 2 with two empty cells beside the last pair; seven
    // (Dead Weight is conditional) are 4 + 3. A fixed column count cannot be
    // even at both, and both counts happen in normal use.
    t.assert(/repeat\(var\(--gp2-cols, 3\), minmax\(0, 1fr\)/.test(css),
      '…the column count comes from the render, not from the stylesheet (got: ' + css + ')');
    const colsFn = (mjsSrc.match(/var _gp2MetricCols = function[\s\S]*?\n {2}\};/) || [''])[0];
    t.assert(/Math\.ceil\(n \/ 2\)/.test(colsFn) && /Math\.max\(2, Math\.min\(4,/.test(colsFn),
      'the split is ceil(tiles/2), clamped to 2..4 so a future tile cannot squeeze the labels');
    t.assert(/--gp2-cols:' \+ _gp2MetricCols\(activeMetricTiles\)/.test(mjsSrc),
      '…and the render states it from the tiles it actually built');
    // The arithmetic itself, on the counts this card produces.
    [[6, 3], [7, 4], [8, 4], [2, 2]].forEach(function (pair) {
      const n = pair[0];
      t.assert(Math.max(2, Math.min(4, Math.ceil(n / 2))) === pair[1],
        n + ' tiles split ' + pair[1] + ' + ' + (n - pair[1]));
    });
    t.assert(/@media \(max-width:420px\)\{\.atf-gear-v2 \.gp2-metrics\{grid-template-columns:repeat\(2/.test(mjsSrc),
      'and two across on a narrow phone, where a third would crowd "Consum."');
    t.assert(/function\s+gearTile|var gearTile = function/.test(mjsSrc),
      'every tile is built by ONE helper, so the grid cannot hold six hand-copied rows');
    t.assert(/gearTile\('atf-g-used', _t\('widget\.activeTrip\.gear\.tileUsed'/.test(mjsSrc)
      && /gearTile\('atf-g-unused', _t\('widget\.activeTrip\.gear\.tileUnused'/.test(mjsSrc),
      'Used and Unused are tiles in that grid, not a line of text under it');
    t.assert(/gear\.packedCount - activeDeadCount/.test(mjsSrc),
      '"used" is what is left after the flagged rows — counted from the same canonical map as the grams');
    // Both halves of the updater: the NUMBERS and the tone. Asserting only the
    // class toggle would pass on a tile whose text was left stale — which is the
    // half that lies.
    const liveCounts = (mjsSrc.match(/var usedCountEl = [\s\S]*?var dwValEl = /) || [''])[0];
    t.assert(/usedCountEl\.textContent = String\(Math\.max\(0, gear\.packedCount - dCount\)\)/.test(liveCounts)
      && /unusedCountEl\.textContent = String\(dCount\)/.test(liveCounts)
      && /unusedCountEl\.classList\.toggle\('red'/.test(liveCounts),
      "and both counts are re-derived on every flag flip — numbers AND tone — so they cannot answer yesterday's question (got: "
        + liveCounts.replace(/\s+/g, ' ').slice(0, 120) + ')')
  });

  // The route the secondary action takes is ONE owner's, mirroring the Forecast
  // button's: shell seam first, then the inspector adapter, and a click that
  // changed nothing when neither answers — rather than each control growing its
  // own route.
  // The packed list's three layout facts, each of which was an inline style or a
  // hardcoded glyph:
  //   1. the name cluster is justified LEFT — the row is `space-between`, and an
  //      unstated cluster inherits the free space and drifts off its checkbox;
  //   2. each group header wears ITS OWN category icon, not a backpack on all;
  //   3. the plain weight badge keeps off the row's right edge.
  // Source-level on purpose: none of the three is visible to a mock DOM.
  await tester.group("the packed list justifies left, names its category, pads its weight", (t) => {
    t.assert(/import \{[^}]*_catIcon[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      "the group icon comes from GearPackCore, the ONE category-icon owner");
    t.assert(/_catIcon\(pgk\)/.test(mjsSrc) && /groupCatIco \? groupCatIco \+ ' ' : ''/.test(mjsSrc),
      "each group header wears its own category icon");
    t.assert(!/atf-gear-group-hd"><span>🎒 /.test(mjsSrc),
      "no generic backpack glyph is left on every header — it read bag about six different things");
    const mainRule = (mjsSrc.match(/\.atf-gear-main \{[^}]*\}/) || [''])[0];
    t.assert(/justify-content:\s*flex-start/.test(mainRule),
      "the name cluster is justified left (got: " + mainRule + ")");
    t.assert(/display:\s*flex/.test(mainRule) && /align-items:\s*center/.test(mainRule),
      "…and the layout the inline style used to carry now lives in the rule");
    t.assert(!/class="atf-gear-main" style=/.test(mjsSrc),
      "no row carries that layout as an inline style any more");
    t.assert(/\.atf-gear-main > span \{[^}]*text-overflow:\s*ellipsis/.test(mjsSrc),
      "a long name ellipsises instead of pushing its badge off the row");
    const wtRule = (mjsSrc.match(/\.atf-gear-wt \{[^}]*\}/) || [''])[0];
    t.assert(/padding-right:\s*10px/.test(wtRule),
      "the plain weight badge keeps off the row right edge (got: " + wtRule + ")");
    t.assert(/pgiBadgeCls = 'atf-gear-wt'/.test(mjsSrc),
      "…and it is reached by class, so the padding cannot be lost behind an inline override");
    // The Worn / Consumable badges sit between the name and the used-unused
    // toggle, so `space-between` put the toggle flush against the word and the
    // badge read as part of the control's own label.
    t.assert(/\.atf-badge-worn, \.atf-badge-cons \{[^}]*padding-right:10px/.test(mjsSrc),
      "both text badges keep 10px off the toggle beside them");
  });

  // CONSUMABLES. Every consumable in this app arrives as a DERIVED row (Water
  // Carry / Food Rations / Electrolyte Tabs) or a gap-fill recommendation, not as
  // a closet item — and this pane's model was built from the closet-shaped list
  // plus ghosts, so it contained none of them. The symptom was specific and
  // damning: the pack's own universe counted them ("15 / 15 items packed"), the
  // Consum. tile read 0 g, and the packed list had no food or water on it.
  await tester.group('the packed list includes the DERIVED consumables the pack counts', (t) => {
    t.assert(/import \{[^}]*gearPackPublishedExtraRows/.test(mjsSrc),
      "the pane asks Core for the rows the pack widget published, rather than re-deriving them");
    t.assert(/var published = gearPackPublishedExtraRows\(\) \|\| \[\]/.test(mjsSrc),
      "…and unions them into its own list");
    t.assert(/category: prow\.category \|\| 'Essentials'/.test(mjsSrc)
      && /weight: prow\.weight \|\| 0/.test(mjsSrc),
      "carrying the CATEGORY THEY WERE PAINTED UNDER and their published weight — a re-scan would file them elsewhere");
    t.assert(/_seen\[ak\] = true/.test(mjsSrc) && /if \(!prow\.name \|\| !pk \|\| _seen\[pk\]\) continue;/.test(mjsSrc),
      "deduped by normalized name, so a published row cannot double a closet row it shares a name with");

    // Behaviour, through the real model: a published derived consumable reaches
    // `.gp2-list`, and its grams land in the Consumable tile rather than In Bag.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Electrolyte Tabs x2': true }),
        // ACTIVE: the v2 card (the one with the metric tiles) is the active
        // trip's card; pre-deploy renders the read-only legacy summary.
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    sb.sandbox.window.lastApiResult = {
      totalList: [{ name: 'Tent', category: 'Shelter', weight: 1800 }],
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // What the Gear Pack widget publishes when it renders its derived rows.
    sb.sandbox._setRenderedExtraRows([{ name: 'Electrolyte Tabs x2', category: 'Cook & Hydration', weight: 10, weightType: 'consumable', layer: 'bottle' }]);
    const slot = { _innerHTML: '', set innerHTML(v) { this._innerHTML = String(v); }, get innerHTML() { return this._innerHTML; },
      querySelector() { return null; }, querySelectorAll() { return []; } };
    sb.sandbox.window.mountActiveTripFull(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Electrolyte Tabs x2') !== -1,
      'the derived consumable is a row in the packed list');
    t.assert(/data-type="cons"/.test(html),
      '…classified as a consumable, from the layer it was published with');
    t.assert(/id="atf-g-cons">10 g</.test(html),
      '…and its grams counted as Consumed, not as In Bag (got: '
      + (html.match(/id="atf-g-cons">[^<]*/) || ['no consumable tile'])[0] + ')');

    // A published row that states NO weightType is classified by the LAYER the
    // pack painted it under. Trail Sandals states nothing, and reading it as
    // carry printed its 420 g beside two rows wearing the Worn badge — three
    // rows in one group, one of them silently not wearing anything.
    const wSb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'River Crossing Sandals': true, 'Zorb Shell': true }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    wSb.sandbox.window.lastApiResult = { totalList: [] };
    vm.runInContext(stripEsm(mjsSrc), wSb.sandbox);
    // Names the engine's role vocabulary cannot classify on its own ("sandals"
    // and "hoody" both resolve by keyword, which would hide the defect): only
    // the LAYER can say worn here, which is the case under test.
    wSb.sandbox._setRenderedExtraRows([
      { name: 'River Crossing Sandals', category: 'Footwear', weight: 420, layer: 'shoes' },
      { name: 'Zorb Shell', category: 'Clothing', weight: 180, layer: 'shell' },
    ]);
    const wSlot = { _innerHTML: '', set innerHTML(v) { this._innerHTML = String(v); }, get innerHTML() { return this._innerHTML; },
      querySelector() { return null; }, querySelectorAll() { return []; } };
    wSb.sandbox.window.mountActiveTripFull(wSlot);
    const wHtml = wSlot._innerHTML;
    const sandAt = wHtml.indexOf('data-name="River Crossing Sandals"');
    const sandRow = sandAt === -1 ? '' : wHtml.slice(sandAt - 40, sandAt + 320);
    t.assert(sandRow.indexOf('data-type="worn"') !== -1,
      'a published WEAR-layer row is worn, from the layer it was painted under — the name alone says nothing (row: '
      + (sandRow.match(/data-type="[^"]*"/) || ['?'])[0] + ')');
    t.assert(sandRow.indexOf('atf-badge-worn') !== -1 && sandRow.indexOf('atf-gear-wt') === -1,
      '…so it wears the Worn badge instead of printing its weight');
    t.assert(/id="atf-g-worn">600 g</.test(wHtml),
      'and its grams count as Worn on the tile, not as base (got: '
      + (wHtml.match(/id="atf-g-worn">[^<]*/) || ['no worn tile'])[0] + ')');
    // …and the MECHANISM, because the behaviour above cannot isolate it: the
    // engine's role vocabulary resolves several of these names by keyword, so a
    // row can come out worn for the wrong reason. This is the assertion that
    // fails when the painted layer stops reaching the classifier.
    t.assert(/_rowCountsAs\(name, it, \{ layerCls: it\._publishedLayer \}\)/.test(mjsSrc)
      && /it\._publishedLayer\s*\?\s*_rowCountsAs/.test(mjsSrc),
      'a published row is classified through Core\'s _rowCountsAs with the layer it was painted under');
    t.assert(/_publishedLayer: prow\.layer \|\| ''/.test(mjsSrc),
      'and that layer travels on its own field, kept separate from weightType — a layer is not a weight type');
  });

  // The pane's groups are the CHECKLIST's groups: canonical category order,
  // canonical subcategory order inside each, and ONE group per category.
  // (user report: "this is not sorted in the order we have it in the gear
  // checklist with the category and subcategory order — it is supposed to be
  // unified but here it doesn't show properly"). Two raw spellings of one
  // category used to open two groups with the same heading, and insertion
  // order is the source list's order.
  await tester.group('gear pane: groups read in the CHECKLIST order, one group per category', (t) => {
    const taxonomySrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearTaxonomy.mjs'), 'utf8');
    const build = (extraRows) => {
      const sb = buildSandbox({
        storage: {
          'td_gear_checklist': JSON.stringify({
            'Water Filter': true, 'Summer Quilt': true, 'Sun Hoody': true,
            'UL Trekking Pole Tent': true, 'UL Canister Stove': true, 'Water Carry 0.7L': true,
          }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
        },
      });
      // The category seams (`_catKey` / `_catRank`) read the taxonomy through
      // its window bridge; with it absent every rank is `undefined` and the
      // sort degrades to its alphabetical tiebreak. Install the real module —
      // the same way the Gear Category suites do — so this asserts the shipped
      // behaviour rather than the degraded one.
      vm.runInContext(stripEsm(taxonomySrc), sb.sandbox, { filename: 'GearTaxonomy.mjs' });
      sb.sandbox.window.lastApiResult = {
        totalList: [
          // Deliberately NOT canonical order, and one raw spelling that still
          // carries its icon — the two forms that used to open two separate
          // "Cook & Hydration" groups.
          { name: 'Water Filter', category: 'Essentials', weight: 90 },
          { name: 'Summer Quilt', category: 'Sleep', weight: 380 },
          { name: 'Sun Hoody', category: 'Clothing', weight: 180, subcategory: 'Clothing>Active Layer' },
          { name: 'UL Trekking Pole Tent', category: 'Shelter', weight: 980 },
          { name: 'UL Canister Stove', category: 'Cook & Hydration \uD83C\uDF75', weight: 180 },
        ],
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      // What the Gear Pack widget publishes for its plan-derived rows — the
      // same category written the canonical way, with no icon.
      sb.sandbox._setRenderedExtraRows(extraRows);
      const slot = { _innerHTML: '', set innerHTML(v) { this._innerHTML = String(v); }, get innerHTML() { return this._innerHTML; },
        querySelector() { return null; }, querySelectorAll() { return []; } };
      sb.sandbox.window.mountActiveTripFull(slot);
      return slot._innerHTML;
    };
    const html = build([{ name: 'Water Carry 0.7L', category: 'Cook & Hydration', weight: 700, weightType: 'consumable', layer: 'bottle' }]);
    // Only the PACKED list writes "(n)"; the All list writes "… g packed".
    const heads = (html.match(/atf-gear-group-hd"><span>[^<]*\(\d+\)<\/span>/g) || [])
      .map((s) => s.replace(/^atf-gear-group-hd"><span>/, '').replace(/ \(\d+\)<\/span>$/, ''))
      // The heading is escaped markup; compare on the WORDS.
      .map((s) => s.replace(/&amp;/g, '&'));
    t.assert(heads.length >= 5,
      'precondition: the packed list renders its category groups (got ' + JSON.stringify(heads) + ')');
    t.assert(heads.filter((h) => h.indexOf('Cook & Hydration') !== -1).length === 1,
      'the closet row and the plan-derived row share ONE Cook & Hydration group (got ' + JSON.stringify(heads) + ')');
    const at = (needle) => heads.findIndex((h) => h.indexOf(needle) !== -1);
    t.assert(at('Clothing') !== -1 && at('Clothing') < at('Sleep') && at('Sleep') < at('Shelter')
      && at('Shelter') < at('Cook & Hydration') && at('Cook & Hydration') < at('Essentials'),
      'groups follow the checklist\'s canonical category order (got ' + JSON.stringify(heads) + ')');
  });

  // The row is a CONTROL: it packs and unpacks, so it owes the keyboard and an
  // announced state — and it says what it just wrote.
  //
  // The silent write is the part that reads as broken: the row toggled, every
  // tile on the card re-rendered, and nothing on screen said which row had
  // changed. On a list of nineteen rows that is indistinguishable from a row
  // that did not respond.
  await tester.group('a packed-list row packs/unpacks from click or keyboard, and says so', (t) => {
    t.assert(/class="atf-gear-item" role="button" tabindex="0" aria-pressed="/.test(mjsSrc),
      'the row declares itself a button with an announced pressed state');
    const wire = (mjsSrc.match(/var toggleRow = function[\s\S]*?\n {4}\}\);/) || [''])[0];
    t.assert(/addEventListener\('click', toggleRow\)/.test(mjsSrc),
      'a click toggles it');
    t.assert(/event\.key !== 'Enter' && event\.key !== ' '/.test(wire) && /toggleRow\(event\)/.test(wire),
      '…and Enter/Space does exactly the same (role="button" owes the keyboard that)');
    t.assert(/row\.setAttribute\('aria-pressed'/.test(wire),
      'the pressed state follows the write, so the next activation announces the right action');
    t.assert(/event\.target\.closest\('\[data-atf-dw-toggle\]'\)/.test(wire),
      'the used/unused control inside the row is excluded — packing must not fire because that one was pressed');
    // Both halves of the announcement: the CALL, and the guard that decides
    // whether it happens at all. Asserting only `globalShowToast(` would pass on
    // code that never reaches it.
    t.assert(/if \(typeof window\.globalShowToast === 'function' && itemName\)/.test(wire)
      && /window\.globalShowToast\(/.test(wire)
      && /itemName/.test(wire),
      'the write is announced, naming the ITEM (a bare "Packed" on nineteen rows has no subject)');
    t.assert(/packedHint/.test(wire) && /unpackedHint/.test(wire),
      '…and the two directions say different things: what packing and unpacking each did to the weight');
    t.assert(/try \{[\s\S]*globalShowToast[\s\S]*\} catch \(_\) \{[^}]*never cost the write/.test(wire),
      'a toast that throws must not cost the write that already landed');
  });

  await tester.group("the gear card's Open Gear Pack route is one owner (seam -> adapter -> honest no-op)", (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'ActiveTripFullWidget.mjs'), 'utf8');
    const owner = (src.match(/function _atfOpenGearPackPanel\([^)]*\)[\s\S]*?\n\}/) || [''])[0];
    t.assert(owner.length > 0, 'the route has a named owner');
    // The promise is the CHECKLIST, so the route is the Active Trip's own gear
    // router — the one behind the rail tab, the stepper chip and Edit Pack, and
    // the thing that opens `gearPackOpenEditModal`. Reaching for the widget
    // registry instead opened the gear pack SURFACE, which is a different
    // surface from the one the button is named after.
    t.assert(/atRoutePanelToSideInspector\('gear-checklist'/.test(owner),
      'it routes through the Active Trip gear router, which opens the gear CHECKLIST modal');
    t.assert(/globalOpenWidgetFullPanel\('GearPack'\)/.test(owner),
      'and keeps the widget seam as the fallback for a shell with no Active Trip router');
    t.assert(/globalRightInspector[\s\S]*?mountPanel\('GearPackFull'\)/.test(owner),
      'and falls back to the inspector adapter for a shell that never published the seam');
    t.assert(/mountGearPackFull/.test(owner) && /unmountGearPackFull/.test(owner),
      'registering the adapter panel carries both halves, so its teardown cannot outlive it');
    t.assert(/return false;/.test(owner),
      '…and it returns false when neither answers, so the click reports nothing rather than pretending');
    const btnWiring = (src.match(/openPackBtn\.addEventListener[\s\S]*?\n {2}\}/) || [''])[0];
    t.assert(/_atfOpenGearPackPanel\(openPackBtn\)/.test(btnWiring),
      'the button hands ITSELF over as the opener, so the modal restores focus here');
    t.assert(!/td_gear_checklist|_persistGearUpdateThroughCore/.test(btnWiring),
      'the button only calls the owner — no checklist write on a control that now navigates');
  });

  await tester.group('route tab: a check-in writes the CANONICAL waypoint id in the route bucket', (t) => {
    // REGRESSION (user report): the panel used to write '<routeKey>-<index>',
    // an id no other surface derives — so a check-in made here never advanced
    // the AT hero band or the waypoint check-in widget, which both key off
    // WaypointCheckins.waypointId ('<waypoint id>' else 'wp-<index>').
    const sb = buildSandbox({
      storage: {
        td_shell_designer_draft: JSON.stringify({ origin: 'Boulder', routeId: 'r1', routeName: 'Ridge Loop' }),
        // The check-in card is the ACTIVE leg's companion (state === 'active').
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    const saved = [];
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{ id: 'r1', name: 'Ridge Loop', waypoints: [{ name: 'Creek' }, { name: 'Ridge' }] }];
      },
    };
    sb.sandbox.window.WaypointCheckins = {
      waypointId: function (wp, i) { return (wp && wp.id) ? String(wp.id) : 'wp-' + i; },
      EVENT: 'td:waypoint-checkin',
      loadCheckins: function () { return []; },
      // The store is the ONE writer: the panel must call `checkIn` with the
      // canonical id inputs, and never keep its own record/save copy (user
      // request 2026-11-20).
      checkIn: function (store, draft, opts) {
        var wp = (opts.waypoints || [])[opts.index] || null;
        var wpId = wp ? this.waypointId(wp, opts.index) : 'wp-' + opts.index;
        var rec = { wpId: wpId, routeKey: opts.routeKey, timestamp: 1 };
        saved.push(rec);
        return { ok: true, skipped: false, returned: false, wpId: wpId, routeKey: opts.routeKey, checkins: [rec] };
      },
      recordCheckin: function () { throw new Error('the panel must not write its own record'); },
      saveCheckins: function () { throw new Error('the panel must not save on its own'); },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const checkinBtn = {
      _attrs: { 'data-atf-wp-idx': '0' },
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      fire(type) { if (this._handlers[type]) this._handlers[type](); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    };
    const slot = buildMockSlot();
    slot._els['#atf-route-checkin'] = checkinBtn;
    sb.sandbox.window.mountActiveTripFull(slot);

    // The route pane IS the Trip Route panel now; "a route-created trip renders the route check-in button" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(slot.innerHTML.indexOf('Creek') !== -1,
      'the route tab lists the saved route\'s waypoints');

    checkinBtn.fire('click');
    t.assert(saved.length === 1, 'the check-in is persisted (one record)');
    t.assert(saved[0] && saved[0].wpId === 'wp-0',
      'the record carries the canonical waypoint id (got ' + (saved[0] && saved[0].wpId) + ')');
    t.assert(saved[0] && saved[0].routeKey === 'r1',
      'the record carries the route-scoped bucket (got ' + (saved[0] && saved[0].routeKey) + ')');
  });

  await tester.group('one route surface: the AT panel draws no route map of its own (user request)', (t) => {
    // User request: "keep the Briefing Route Map card as the single place
    // route geometry and distance render". This panel used to draw a SECOND
    // route preview — its own SVG polyline, its own empty state and a
    // `📍 <distance> · n waypoints` badge — beside the briefing card, and the
    // two could disagree (the card reads RouteUiHelpers' canonical summary,
    // the badge read the applied route / the draft). Nothing of it may come
    // back: only the panel's OWN itinerary tab stays.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', routeId: 'r1' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{
          id: 'r1', name: 'Sierra Loop', distance: 12,
          waypoints: [
            { name: 'Trailhead', distance: 0, lat: 37.7, lon: -119.5, elevation: 2000 },
            { name: 'Road End', distance: 12, lat: 37.76, lon: -119.45, elevation: 1900 },
          ],
        }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('Route Map &amp; Leg 1 Itinerary') === -1,
      'the AT panel renders no second Route Map card');
    t.assert(html.indexOf('atf-map-wrap') === -1 && html.indexOf('atf-map-badge') === -1
      && html.indexOf('atf-route-line') === -1 && html.indexOf('atf-map-empty') === -1,
      'no map wrapper / distance badge / polyline / map empty state in the markup');
    t.assert(html.indexOf('data-atf-tab="route"') !== -1 && html.indexOf('Route &amp; Stops') !== -1,
      'the panel keeps its own Route & Stops itinerary tab');
    t.assert(html.indexOf('2 stops') !== -1,
      'the itinerary head states the stop COUNT (never a distance)');
    t.assert(html.indexOf('📍 12.0 km') === -1 && html.indexOf(' total') === -1,
      'no route total distance is restated anywhere in the panel');

    // The map plugin still owns the panel's map-facing surface: no map
    // plugin, no itinerary tab.
    const sbOff = buildSandbox({ storage: { plugin_map: 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountActiveTripFull(slotOff, {});
    t.assert(slotOff._innerHTML.indexOf('data-atf-tab="route"') === -1,
      'map plugin OFF: Route & Stops tab hidden');
  });

  await tester.group('route tab: a start + destination with NO calculated route still lists the trip\'s own stops', (t) => {
    // User report: "if we have a start and destination but we don't have a
    // calculated route. this section still should work as we do have the
    // waypoints. also rename waypoints to Stops".
    //
    // The pane used to read ONLY the library route (draft.routeId →
    // SavedRoutesPanel), so a hand-built trip showed "0/0" and an empty
    // itinerary while the designer listed its stops. It now falls back to the
    // ONE resolver every other AT surface reads — and this sandbox has no
    // SavedRoutesPanel at all, so the trip's own chain is the only source that
    // can answer.
    const chainDraft = {
      name: 'Manual Ridge', activity: 'hike',
      origin: 'Malagon', originLat: 39.16, originLon: -3.98,
      destinations: ['Camp'],
      'destination-1Lat': 39.8, 'destination-1Lon': -3.85, 'destination-1Name': 'Camp',
      destination: 'Madrid', destinationLat: 40.41, destinationLon: -3.7,
      durationDays: 1, distance: 60,
    };
    const mountWith = function (draft) {
      const sb = buildSandbox({ storage: {
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { draft: draft, state: 'active' });
      return { sb: sb, slot: slot, html: slot._innerHTML };
    };
    const html = mountWith(chainDraft).html;
    const paneStart = html.indexOf('id="atf-pane-route"');
    const pane = paneStart === -1 ? '' : html.slice(paneStart);
    // Active trips draw the live progress + timeline branch (the itinerary
    // rows belong to the pre-deploy/complete branch), so the chain is asserted
    // where an active trip actually states it: the timeline's stop markers.
    // The markers are stroke SVGs from UL_ICONS now (an icon position must not
    // ask a font for a glyph), so the chain is asserted by its mark spans and
    // the names beside them — the sandbox loads no registry, so the svg body
    // itself is empty here and the LABEL is what proves the row exists.
    t.assert((pane.match(/class="atf-tl-ico"/g) || []).length >= 2,
      'the route pane renders the chain with registry marks (start → destination)');
    t.assert(pane.indexOf('Malagon') !== -1 && pane.indexOf('Camp') !== -1 && pane.indexOf('Madrid') !== -1,
      'the chain is listed in order (start → stop → destination)');
    // The route pane IS the Trip Route panel now; the counter it used to print
    // is pinned in TripRouteFullWidget.tests.js (group 2b, "3 Waypoints · 0/3").
    // The route pane IS the Trip Route panel now; "the first stop can be checked in — the pane is usable, not just listed" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(pane.indexOf('No stops yet') === -1,
      'the empty state does not appear for a trip that has stops');
    t.assert(html.indexOf('📍 3 stops') !== -1,
      'the status chip counts the same chain');
    t.assert(pane.indexOf('waypoint') === -1 && html.indexOf('Route &amp; Stops') !== -1,
      'the panel says Stops, never waypoints');
    t.assert(pane.indexOf('60.0 km') === -1 && pane.indexOf(' total') === -1,
      'the draft distance is not restated as a route total');

    // A trip with nothing placed keeps the honest empty state.
    t.assert(mountWith({ name: 'Blank', activity: 'hike' }).html.indexOf('No stops yet') !== -1,
      'no placed point → the empty state, not fabricated stops');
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

  // ONE PLAN, ONE ANSWER (user report 2026-11-22): the status chips quote the
  // frozen plan a started trip recommends, so they must read `tripPlanResult`.
  // Recomputing `calculate(tripDraftScenario(...))` here made this card state a
  // trip total the planner, the pack and the compact card had moved past.
  await tester.group('trip status reads the ONE plan seam (tripPlanResult), not a live recomputation', (t) => {
    const sb = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 1, distance: 24, routeId: 'r1' }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      'mission_deployed_at': String(Date.now() - 3600 * 1000),
    } });
    sb.sandbox.window.tdFormatDuration = function (d) { return d + 'd'; };
    sb.sandbox.window.tdFormatLocation = function (v, fb) { return v || fb || ''; };
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: function () { return { duration: 4, activity: 'hike' }; },
      calculate: function () {
        return { totalWater: 3.4, totalCalories: 1850, electrolytes: 4, foodKg: 0.8 };
      },
      tripPlanResult: function () {
        // What a started trip froze: the plan it deployed with.
        return { totalWater: 4.2, totalCalories: 2400, electrolytes: 6, foodKg: 0.9 };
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
    const html = slot._innerHTML;
    t.assert(html.indexOf('💧 4.2L') !== -1 && html.indexOf('💧 3.4L') === -1,
      'the water chip states the frozen plan (got ' + (html.match(/💧[^<]*/) || ['none'])[0] + ')');
    t.assert(html.indexOf('🍎 2,400 kcal') !== -1 && html.indexOf('🍎 1,850 kcal') === -1,
      'and so do the kcal and tab chips');
    t.assert(html.indexOf('🧂 6 tabs') !== -1, 'the electrolyte chip reads the same plan');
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
    t.assert(typeof d.onOpen === 'function', 'no CoordFormatter → simple dialog, no onOpen hook');
    d.onConfirm();
    t.assert(mounts.length === 1 && mounts[0].id === 'profile'
      && mounts[0].props && mounts[0].props.section === 'emergency',
      'Edit contact routes to the profile panel with section:emergency');

    // With CoordFormatter available (PR-TF.8) the dialog gains the raw-
    // coordinates section: the DD/DMS/UTM/MGRS grid cells, the SOS protocol
    // line, and an onOpen post-render hook that auto-fires geolocation
    // (the "Get my coordinates" button was removed — coords populate on open).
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
    t.assert(dC.messageHtml.indexOf('atf-sos-locate') === -1,
      'coords section no longer renders the removed Get my coordinates button');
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

  // User request 2026-10-17: the Travel Helper card is hidden on the canvas by
  // default, and its triage action moves into this panel's footer. The footer
  // must RUN the panel's flow (not a private questionnaire) and must REVEAL the
  // sheet the flow renders in — otherwise the button does nothing visible.
  await tester.group('footer "I have a problem" runs the Travel Helper triage and opens its sheet', (t) => {
    function makeBtn() {
      return {
        _handler: null,
        addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
        fire() { if (this._handler) this._handler(); },
      };
    }

    // 1. Panel present: one call asks for the flow, one call reveals the sheet.
    const calls = [];
    const mounts = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }) },
      travelHelperPanel: { runAction: function (action) { calls.push(action); return true; } },
    });
    sb.sandbox.window.globalRightInspector = {
      mountPanel: function (id) { mounts.push(id); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot._els['#atf-problem-btn'] = makeBtn();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const btn = slot._els['#atf-problem-btn'];
    t.assert(typeof btn._handler === 'function', 'the problem button is wired on mount');
    btn.fire();
    t.assert(calls.length === 1 && calls[0] === 'triage',
      'clicking it asks the panel for the TRIAGE flow (got ' + JSON.stringify(calls) + ')');
    t.assert(mounts.length === 1 && mounts[0] === 'travelHelper',
      'and opens the sheet the questionnaire renders in (got ' + JSON.stringify(mounts) + ')');

    // 2. Catalogue not loaded (`runAction` returns false): the sheet still
    //    opens — its advice list / empty state is a real answer, and a button
    //    that silently does nothing is the failure this guards.
    const mounts2 = [];
    const sb2 = buildSandbox({
      storage: {},
      travelHelperPanel: { runAction: function () { return false; } },
    });
    sb2.sandbox.window.globalRightInspector = {
      mountPanel: function (id) { mounts2.push(id); return true; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    slot2._els['#atf-problem-btn'] = makeBtn();
    sb2.sandbox.window.mountActiveTripFull(slot2, { state: 'active' });
    slot2._els['#atf-problem-btn'].fire();
    t.assert(mounts2.length === 1 && mounts2[0] === 'travelHelper',
      'without a loaded catalogue the sheet still opens (no dead button)');

    // 3. No inspector (bare sandbox): the generic panel route is the fallback
    //    rather than a no-op.
    const sb3 = buildSandbox({
      storage: {},
      travelHelperPanel: { runAction: function () { return true; } },
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    slot3._els['#atf-problem-btn'] = makeBtn();
    sb3.sandbox.window.mountActiveTripFull(slot3, { state: 'active' });
    slot3._els['#atf-problem-btn'].fire();
    const shown = sb3.panelCalls.filter(function (id) { return id === 'travelHelper'; });
    t.assert(shown.length === 1,
      'no right inspector → the generic showPanel seam opens it instead (got '
        + JSON.stringify(sb3.panelCalls) + ')');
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
    // This fixture is a FULLY PACKED trip, which is exactly the state the pane
    // is now designed around: the Dead Weight Audit leads, the pack status
    // demotes to one quiet line, and Pack All disappears because at 100% it
    // could only re-assert a state the trip is already in. Reset survives —
    // correcting a mis-tick is still a real need.
    t.assert(html.indexOf('gp2-status--quiet') !== -1,
      'a fully packed trip demotes the status block to one quiet line');
    t.assert(html.indexOf('gp2-pct') === -1,
      '…and drops the big completion percentage, which sizes a question a finished pack no longer has');
    t.assert(html.indexOf('gp2-dw') !== -1,
      'gear tab leads with the Dead Weight Audit hero');
    t.assert(html.indexOf('gp2-dw') < html.indexOf('gp2-status--quiet'),
      '…and it comes FIRST, above the pack status');
    t.assert(html.indexOf('gp2-tile-lbl') !== -1, 'gear tab renders weight breakdown tiles');
    t.assert(html.indexOf('gp2-actions') !== -1, 'gear tab renders action buttons');
    t.assert(html.indexOf('atf-pack-all') === -1,
      'Pack All is gone at 100% — there is nothing left to pack');
    // The correction path is no longer a destructive button here: the card's
    // action row now says where the pack is edited, and a mis-tick is corrected
    // THERE (Gear Pack's Unpack All, or this card's Edit Pack modal).
    t.assert(html.indexOf('atf-open-gear-pack') !== -1,
      'the action row offers "Open Gear Pack" instead of a Reset that wiped the pack');
    t.assert(html.indexOf('atf-reset-pack') === -1,
      'no Reset control remains in this card\'s action row');
    t.assert(/id="atf-open-gear-pack">🎒 /.test(html),
      'and it wears the backpack emoji its widget carries');
    // The READ half of the seam: the pane's dead weight is the canonical
    // `td_gear_used_state` map (one Puffy Jacket marked unused = 450 g), not a
    // private copy that could disagree with the Gear Pack's own audit.
    t.assert(html.indexOf('id="atf-g-dead">450 g<') !== -1,
      'dead-weight tile reads the canonical used-state map (got: '
        + (html.match(/id="atf-g-dead">[^<]*/) || ['none'])[0] + ')');
    t.assert(html.indexOf('450 g (1 unused)') !== -1,
      'the dead-weight status line states the same canonical figure');

    // The MUTATION half: clicking a row toggle must flip the same map through
    // GearPackCore's transition, so the Gear Pack's dead-weight list sees it.
    const btnCls = new Set(['used']);
    const btn = {
      _name: 'Tent', textContent: '', title: '',
      _attrs: {},
      classList: {
        toggle(c, on) { if (on) btnCls.add(c); else btnCls.delete(c); },
        contains(c) { return btnCls.has(c); },
      },
      getAttribute(k) { return k === 'data-atf-dw-name' ? this._name : (this._attrs[k] || ''); },
      setAttribute(k, v) { this._attrs[k] = v; },
      addEventListener(type, fn) { this._h = this._h || {}; this._h[type] = fn; },
      closest() { return null; },
    };
    slot._all['[data-atf-dw-toggle]'] = [btn];
    t.assert(sb.sandbox._toggleUsedState === sb.coreUsedToggle,
      'the widget did not rebind GearPackCore\'s used-state seam while loading '
        + '(a private copy would shadow it with a different function)');
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    t.assert(!!btn._h && !!btn._h.click, 'the dead-weight toggle is wired');
    btn._h.click({ stopPropagation() {} });
    const used = JSON.parse(sb.storage['td_gear_used_state']);
    t.assert(used.Tent === false,
      'clicking the toggle writes the canonical used-state map (got ' + JSON.stringify(used) + ')');
    t.assert(used['Puffy Jacket'] === false,
      'and leaves the other entries alone — a targeted flip, not a rewrite');
    t.assert(btn.textContent === '✗ unused' && btnCls.has('unused'),
      "the row repaints from the seam's answer");
    // The toggle is a state, so it must expose one to assistive tech: the row
    // already reads "✓ used" as its accessible name, which tells a screen-reader
    // user nothing about whether pressing it will mark the item dead weight.
    t.assert(btn.getAttribute('aria-pressed') === 'true'
      && /unused/.test(btn.getAttribute('aria-label')),
      'the toggle announces its state and its consequence (got pressed='
      + btn.getAttribute('aria-pressed') + ', label="' + btn.getAttribute('aria-label') + '")');
  });

  // ── the used-state READ is normalized, like the packed read already is ────
  // The decision is stored under the CHECKLIST's spelling ('Puffy Jacket 🧥');
  // the pane lists the item under its own name ('Puffy Jacket'). A raw
  // `usedState[item.name]` lookup missed the decorated key, so the Dead Weight
  // audit reported 0 g for an item the rows below it showed as unused.
  await tester.group('active trip: dead weight audit reads decorated used-state keys', (t) => {
    function mountWith(used) {
      const sb = buildSandbox({
        storage: {
          'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
          'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket 🧥': true }),
          'td_gear_used_state': JSON.stringify(used),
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
      return slot._innerHTML;
    }

    const html = mountWith({ 'Puffy Jacket 🧥': false });
    t.assert(/id="atf-g-dead">450 g</.test(html),
      'a decision stored under the decorated checklist key reaches the tile (got: '
        + (html.match(/id="atf-g-dead">[^<]*/) || ['none'])[0] + ')');
    t.assert(html.indexOf('450 g (1 unused)') !== -1,
      'and the status line counts the same item once');

    // The carve-out matters as much as the match: a value that is not a
    // boolean is not a decision, so it must not be reported as dead weight.
    const junk = mountWith({ 'Puffy Jacket 🧥': 'false' });
    t.assert(junk.indexOf('id="atf-g-dead"') === -1,
      'a non-boolean used value is undecided, not 450 g of dead weight (got: '
        + (junk.match(/id="atf-g-dead">[^<]*/) || ['none'])[0] + ')');
  });

  // ── the deploy summary's weight comes from the pack's ONE seam ───────────
  await tester.group('active trip: gear rows read the pack\'s typed weight override', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_pack_weight_overrides': JSON.stringify({ Tent: 900 }),
      },
    });
    sb.sandbox.window.lastApiResult = {
      totalList: [{ name: 'Tent', category: 'Shelter', weight: 1800 }],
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
    // The row used to read `it.weight || it.weightG` raw, so the weight the
    // user typed into the gear pack applied everywhere except the deploy
    // summary — the same pack weighing two amounts depending on the card.
    t.assert(/data-weight="900" data-type="[^"]*" data-name="Tent"/.test(html),
      'the row carries the typed override, not the item\'s own weight (got: '
        + (html.match(/data-weight="[^"]*" data-type="[^"]*" data-name="Tent"/) || ['none'])[0] + ')');
    t.assert(html.indexOf('data-weight="1800"') === -1,
      'and the superseded 1,800 g reading is gone');
  });

  // ── 2026-09 audit pass: correctness + briefing-parity additions ──────────
  await tester.group('completed trip: badge + gear tab become a Pack Report, no stale checklist actions', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' }),
        'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Quilt': true }),
      },
    });
    sb.sandbox.window.lastApiResult = {
      totalList: [
        { name: 'Tent', category: 'Shelter', weight: 1800 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'complete' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-badge--complete') !== -1 && html.indexOf('Trip Complete') !== -1,
      'completed header badge reads Trip Complete (not Step 2c Depart)');
    t.assert(html.indexOf('Pack Report') !== -1,
      'gear tab reads Pack Report once the trip is complete');
    t.assert(html.indexOf('atf-complete-summary') !== -1 && html.indexOf('Open Trip Summary') !== -1,
      'completed gear pane offers the Trip Summary shortcut');
    t.assert(html.indexOf('atf-pack-all') === -1 && html.indexOf('atf-reset-pack') === -1
      && html.indexOf('Pack Verification') === -1 && html.indexOf('data-atf-dw-toggle') === -1,
      'no interactive pack actions remain after the trip (checklist is closed)');
    t.assert(html.indexOf('no items marked unused on trail') !== -1,
      'wrap summary states the honest dead-weight result');
  });

  await tester.group('conditions card: pre-deploy shows real now/today data + hazard rows + review CTA', (t) => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Heat Loop', origin: 'Sierra', activity: 'hike', distance: 10,
          startDate: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 0).toISOString(),
        }),
      },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 34, condition: 'Clear', rain: 0, wind: 12, feel: 38 },
          days: [{
            dt: Math.floor(today.getTime() / 1000),
            actualHigh: 39,
            actualLow: 21,
          }],
        };
      },
    };
    // Canonical AT seams (in the real app these live on window from
    // ActiveTripView) — here stubs stand in so the card is fully exercised.
    sb.sandbox.window.atDeriveWeatherOnlyAdvisories = function () {
      return [{ icon: '🥵', title: 'Heatwave — up to 39°C', sub: 'High risk of heat stress.', severity: 'high' }];
    };
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-cond-temp') !== -1 && html.indexOf('34°') !== -1,
      'conditions card shows the real current temp');
    t.assert(html.indexOf('39°C') !== -1 && html.indexOf('21°C') !== -1,
      'conditions card shows the real start-day high/low');
    t.assert(html.indexOf('atf-haz-row red') !== -1 && html.indexOf('Heatwave — up to 39°C') !== -1
      && html.indexOf('HIGH') !== -1,
      'canonical heatwave row with real value + severity rides in the card');
    t.assert(html.indexOf('atf-review-hazards-btn') !== -1,
      'unacknowledged serious hazards surface the review CTA');
  });

  await tester.group('conditions card: active state shows live conditions, no hazard review CTA', (t) => {
    const sb = buildSandbox({
      storage: { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }) },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return { current: { temp: 22, condition: 'Clouds', rain: 10, wind: 18, feel: 21 } };
      },
    };
    sb.sandbox.window.atDeriveWeatherOnlyAdvisories = function () {
      return [{ icon: '💨', title: 'High winds — gusts to 45 km/h', severity: 'high' }];
    };
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Live Conditions') !== -1 && html.indexOf('22°') !== -1,
      'active pane carries the live conditions card');
    t.assert(html.indexOf('atf-review-hazards-btn') === -1 && html.indexOf('atf-haz-row') === -1,
      'no hazard review rows while on trail (already acknowledged at launch)');
  });

  await tester.group('conditions card appears after a late weather fill (app-restart scenario)', (t) => {
    // User report: with the trip active and the app restarted, the bridge
    // kicks an async fill — until it lands the conditions card is absent.
    // The panel must re-render the conditions slot in place once the
    // canonical weather:updated event fires (no panel reopen needed).
    const storage = { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }) };
    const sb = buildSandbox({ storage });
    let wxData = null;
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return wxData; },
    };
    const listeners = {};
    sb.sandbox.window.addEventListener = function (type, fn) { listeners[type] = fn; };
    sb.sandbox.window.removeEventListener = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Resolve the conditions slot so the post-mount weather listener registers.
    const condSlot = { innerHTML: '' };
    slot._els['[data-atf-cond-slot]'] = condSlot;
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    t.assert(condSlot.innerHTML.indexOf('atf-cond-temp') === -1,
      'no conditions card while the bridge has no data yet (restart gap)');
    // Real weather lands → canonical weather:updated event → card appears.
    wxData = { current: { temp: 26, condition: 'Clear', rain: 5, wind: 14, feel: 25 } };
    if (typeof listeners['weather:updated'] === 'function') listeners['weather:updated']();
    t.assert(condSlot.innerHTML.indexOf('atf-cond-temp') !== -1 && condSlot.innerHTML.indexOf('26°') !== -1,
      'conditions card renders in place once weather:updated fires (got: ' + condSlot.innerHTML.slice(0, 120) + ')');
    // Unmount removes the listeners (no leak on re-mount).
    let removed = 0;
    sb.sandbox.window.removeEventListener = function (type) { if (type === 'weather:updated' || type === 'td:weather-updated') removed++; };
    sb.sandbox.window.unmountActiveTripFull(slot);
    t.assert(removed >= 2, 'weather listeners removed on unmount (removed ' + removed + ')');
  });

  await tester.group('the day pills keep working after the late weather re-render', (t) => {
    // User report: the All / D1 / D2 row rendered (with the right pill active)
    // but pressing a day did nothing. The row lives INSIDE the Live Conditions
    // card, and the late-weather fill replaces that card's innerHTML — so the
    // buttons on screen are fresh elements with no listeners while the ones
    // wired at mount are detached.
    const dayMs = (y, m, d) => Math.floor(new Date(y, m, d, 12, 0, 0).getTime() / 1000);
    const sb = buildSandbox({
      storage: {
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Sierra', activity: 'hike',
          startDate: '2026-08-16T08:00', durationDays: 3, distance: 24,
        }),
      },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 22, condition: 'Clear', rain: 0, wind: 8 },
          days: [
            { dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 } },
            { dt: dayMs(2026, 7, 17), peak: { temp: 19 }, cold: { temp: 7 } },
            { dt: dayMs(2026, 7, 18), peak: { temp: 20 }, cold: { temp: 8 } },
          ],
        };
      },
    };
    const listeners = {};
    sb.sandbox.window.addEventListener = function (type, fn) { listeners[type] = fn; };
    sb.sandbox.window.removeEventListener = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // A pill stand-in that records its click handler, so the test can tell a
    // WIRED row from a rendered-but-deaf one.
    const clicks = [];
    const makePill = (day) => ({
      addEventListener(type, fn) { if (type === 'click') clicks.push({ day, fn }); },
      getAttribute(name) { return name === 'data-atf-bday' ? day : null; },
    });
    const slot = buildMockSlot();
    slot._els['[data-atf-cond-slot]'] = { innerHTML: '' };
    slot._all['[data-atf-bday]'] = [makePill('all'), makePill('0'), makePill('1')];
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    t.assert(clicks.length === 3, 'the pills drawn at mount are wired (got ' + clicks.length + ')');

    // Weather lands late and replaces the card — the DOM the user then presses.
    clicks.length = 0;
    slot._all['[data-atf-bday]'] = [makePill('all'), makePill('0'), makePill('1')];
    if (typeof listeners['weather:updated'] === 'function') listeners['weather:updated']();
    t.assert(clicks.length === 3,
      'the re-rendered pills are wired again (got ' + clicks.length + ') — a deaf row is the bug');

    // ...and pressing one still switches the day the card reads.
    const dayOne = clicks.filter((c) => c.day === '1')[0];
    t.assert(!!dayOne, 'the day pill for D2 is the one the test presses');
    clicks.length = 0;
    if (dayOne) dayOne.fn();
    t.assert(slot.__atfBriefDay === 1, 'pressing D2 selects day index 1 (got ' + slot.__atfBriefDay + ')');
    t.assert(clicks.length === 3,
      '...and the panel re-renders with that day (its pills are wired for the next press)');
    // All is the way back (null = the whole trip window).
    const allPill = clicks.filter((c) => c.day === 'all')[0];
    if (allPill) allPill.fn();
    t.assert(slot.__atfBriefDay === null, 'pressing All clears the day narrowing');

    // The card the day selects is the one the fill draws: the same helper the
    // weather listener calls must mark the picked day as the active pill.
    t.assert(typeof sb.sandbox._atfConditionsCardHtml === 'function',
      'the conditions-card helper is reachable');
    const cardHtml = sb.sandbox._atfConditionsCardHtml(
      { startDate: '2026-08-16T08:00', durationDays: 3 },
      {
        current: { temp: 22, condition: 'Clear', wind: 8, rain: 0 },
        days: [
          { dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 } },
          { dt: dayMs(2026, 7, 17), peak: { temp: 19 }, cold: { temp: 7 } },
          { dt: dayMs(2026, 7, 18), peak: { temp: 20 }, cold: { temp: 8 } },
        ],
      }, 'active', 1);
    t.assert(/jfs-pill-btn active[^>]*aria-pressed="true"[^>]*data-atf-bday="1"/.test(cardHtml),
      'the card marks the picked day as the active, pressed pill');
    t.assert(/jfs-pill-btn" aria-pressed="false" data-atf-bday="all"/.test(cardHtml),
      '...and All drops out of the active state');
  });

  // A day pill narrows the card AND keeps a forecast under it (user report:
  // "this is not working properly, the D2 doesn't show any forecast"). D2+
  // has no "now" reading and no remaining-today window, so the LIVE strip is
  // correctly gated off — but it has hours of its own, and without the
  // day-scoped twin the pill left only the four-cell grid.
  await tester.group('day-scoped conditions: D2+ keeps its own hourly forecast', (t) => {
    const dayMs = (y, m, d) => Math.floor(new Date(y, m, d, 12, 0, 0).getTime() / 1000);
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const mkHours = (baseTemp) => {
      const out = [];
      for (let i = 0; i < 12; i++) {
        out.push({
          time: String(i * 2).padStart(2, '0') + ':00',
          slot: { temp: baseTemp + i, condition: 'Clear', rain: 0 },
        });
      }
      return out;
    };
    const draft = { startDate: '2026-08-16T08:00', durationDays: 3 };
    const wData = {
      current: { temp: 22, condition: 'Clear', wind: 8, rain: 0 },
      days: [
        { dt: dayMs(2026, 7, 16), peak: { temp: 18 }, cold: { temp: 6 }, hourly: mkHours(10) },
        { dt: dayMs(2026, 7, 17), peak: { temp: 19 }, cold: { temp: 7 }, hourly: mkHours(20) },
      ],
    };
    const d2 = sb.sandbox._atfConditionsCardHtml(draft, wData, 'active', 1);
    t.assert(d2.indexOf('atf-hstrip') !== -1 && d2.indexOf('atf-hcell') !== -1,
      'selecting D2 renders an hourly strip of its own');
    t.assert(d2.indexOf('Forecast · hourly') !== -1,
      '…labelled as that day\'s forecast');
    t.assert(d2.indexOf('Live · hourly') === -1,
      '…and it does not borrow the live strip\'s label');
    t.assert(d2.indexOf('>30°<') !== -1,
      'the cells are D2\'s hours (20° base sampled to 30°), not D1\'s (got: '
      + (d2.match(/class="ht">[^<]*/g) || []).join(', ') + ')');
    // Hours are SAMPLED across the day: 12 slots, ceil(12/8)=2 → 6 cells
    // covering 00:00→20:00 rather than the first eight (00:00→14:00).
    t.assert((d2.match(/class="atf-hcell"/g) || []).length === 6,
      'a 12-hour day is sampled to 6 cells across the whole day (got '
      + (d2.match(/class="atf-hcell"/g) || []).length + ')');
    t.assert(d2.indexOf('20:00') !== -1 && d2.indexOf('14:00') === -1,
      '…so the strip reaches the END of the day');
    const all = sb.sandbox._atfConditionsCardHtml(draft, wData, 'active', null);
    t.assert(all.indexOf('Forecast · hourly') === -1,
      'All (no pill) keeps the live path — the day-scoped strip does not leak into it');
  });

  await tester.group('quick log became a card in the briefing column above My Notes (no tab)', (t) => {
    // User request: atf-pane-quicklog was a second TAB hiding the journal
    // quick-log behind a click; it is now a card in the Briefing pane,
    // directly ABOVE the My Notes host. The Quick Log tab button is gone
    // and the completion ring + moments + add-moment input render inline.
    const journalState = JSON.stringify({
      tripName: 'Sierra Loop',
      activeDay: 'D0',
      days: { D0: { moments: [{ icon: '📍', text: 'River crossing', time: '09:15' }] } },
    });
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_journal': journalState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-pane-quicklog') === -1,
      'the quick-log TAB PANE is gone');
    t.assert(html.indexOf('data-atf-tab="quicklog"') === -1,
      'the Quick Log tab button is gone');
    t.assert(html.indexOf('Quick Log') !== -1 && html.indexOf('Day Readiness') !== -1,
      'quick-log card renders with the completion ring');
    t.assert(html.indexOf('River crossing') !== -1 && html.indexOf('atf-ql-input') !== -1,
      'moments + add-moment input render in the card');
    t.assert(html.indexOf('atf-ql-open-journal') !== -1,
      'Open Full Journal CTA still present in the card');
    // User request: "separate a bit the journal completion parts from the
    // moments so it is clear to the user that there are 2 things" — the card
    // states each subject in its OWN labelled group, and the way into the
    // journal belongs to the journal group instead of trailing the moments.
    // User request (later): "swap the journal section for the moments section
    // (the order)" — the MOMENTS group leads now. Only the ORDER moved: each
    // group keeps its own contents, so the ring + subline + CTA are still one
    // block and the moments list still carries its own add-row.
    const quickLogAt = html.indexOf('Quick Log');
    const momentsGroupAt = html.indexOf('atf-ql-group', quickLogAt);
    const momentsLabelAt = html.indexOf('atf-ql-glabel">Moments', quickLogAt);
    const journalLabelAt = html.indexOf('atf-ql-glabel">Journal', quickLogAt);
    // The journal group's own div is the NEAREST one before its label, so this
    // cannot read the moments group twice whatever the order becomes.
    const journalGroupAt = html.lastIndexOf('atf-ql-group', journalLabelAt);
    const addRowAt = html.indexOf('atf-ql-input', quickLogAt);
    const openJournalAt = html.indexOf('atf-ql-open-journal', quickLogAt);
    t.assert((html.match(/atf-ql-glabel/g) || []).length === 2
      && momentsLabelAt !== -1 && journalLabelAt !== -1
      && momentsLabelAt > momentsGroupAt && momentsLabelAt < journalGroupAt,
      'the card carries TWO labelled groups (moments, then journal progress)');
    t.assert(addRowAt > momentsLabelAt && addRowAt < journalLabelAt,
      'the moments list + its add-row are inside the FIRST group');
    t.assert(openJournalAt > journalLabelAt,
      'the journal CTA sits WITH the journal group — not between the moments and their add-row');

    // No duplicated completion copy: the head states no figure of its own and
    // the fraction appears exactly once (inside the ring). The head ends where
    // the FIRST group begins, whichever subject leads.
    const headSlice = html.slice(quickLogAt, momentsGroupAt);
    t.assert(!/\d+\s*\/\s*\d+/.test(headSlice) && headSlice.indexOf('sections') === -1,
      'the card head states no completion figure of its own: ' + headSlice.slice(0, 120));
    // The fraction comes from the CANONICAL model now (window.JournalService
    // is loaded into this sandbox): one moment logged = 1 of the 10 gated
    // sections, NOT the old local mirror's fixed /8.
    t.assert((html.match(/>1\/10</g) || []).length === 1,
      'the completion fraction is stated exactly once (the ring), got '
        + (html.match(/>\d+\/\d+</g) || []).length + ' occurrence(s)');
  });

  await tester.group('quick log: adding a moment relabels the MOMENTS group, never the journal’s', (t) => {
    // The in-place add path updates the moments group's own label. It used to
    // resolve "the card's first .atf-ql-glabel", which only ever landed on the
    // moments group by ACCIDENT of order — before the swap it rewrote the
    // JOURNAL's label with "Moments (n)" the first time a moment was logged.
    // Resolved from the moments list's own parent now, and through the same
    // i18n key the label rendered with.
    const journalState = JSON.stringify({
      tripName: 'Sierra Loop',
      activeDay: 'D0',
      days: { D0: { moments: [] } },
    });
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_journal': journalState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const gLabel = { textContent: 'Moments (0)' };
    // The JOURNAL's label, reachable only as "the card's first .atf-ql-glabel" —
    // which is exactly what the old lookup asked for. Registering it here means
    // the pin fails for the RIGHT reason if the first-match assumption returns:
    // the journal group is relabelled "Moments (n)" instead of this one.
    const journalLabel = { textContent: 'Journal' };
    const momentsEl = {
      rows: [],
      querySelector(sel) { return sel === '.atf-ql-empty' ? { remove() { this._removed = true; } } : null; },
      querySelectorAll(sel) { return sel === '.atf-ql-moment' ? this.rows : []; },
      appendChild(node) { this.rows.push(node); },
      parentNode: { querySelector(sel) { return sel === '.atf-ql-glabel' ? gLabel : null; } },
    };
    let addFn = null;
    let enterFn = null;
    const slot = buildMockSlot();
    slot._els['.atf-ql-glabel'] = journalLabel;
    slot._els['#atf-ql-moments'] = momentsEl;
    slot._els['#atf-ql-add'] = { addEventListener(type, fn) { if (type === 'click') addFn = fn; } };
    slot._els['#atf-ql-input'] = {
      value: 'Sunset at the pass',
      addEventListener(type, fn) { if (type === 'keydown') enterFn = fn; },
    };
    sb.sandbox.window.mountActiveTripFull(slot, {});

    t.assert(typeof addFn === 'function', 'the Add button is wired');
    if (typeof addFn === 'function') {
      addFn();
      t.assert(momentsEl.rows.length === 1, 'the moment is appended in place (no re-mount)');
      t.assert(gLabel.textContent === 'Moments (1)',
        'the MOMENTS label carries the new count, got ' + gLabel.textContent);
      t.assert(String(gLabel.textContent).indexOf('Journal') === -1,
        'and the journal group\u2019s label is left alone');
      t.assert(journalLabel.textContent === 'Journal',
        'the journal label is untouched, got ' + journalLabel.textContent);
      t.assert(slot._els['#atf-ql-input'].value === '',
        'the input is cleared once the moment is logged');
    }
    t.assert(typeof enterFn === 'function', 'Enter in the input adds too (same handler)');
  });

  await tester.group('quick log: the completion ring is the way IN to the journal (jumps to the missing section)', (t) => {
    // User request: the fraction is the ONLY place the completion figure
    // appears — so it should be actionable: tapping it opens the journal AT the
    // first section still missing (so a user who reads "1/10" lands on the
    // section that would make it 2), never a button that opens nothing.
    const journalState = JSON.stringify({
      tripName: 'Sierra Loop',
      activeDay: 'D0',
      days: { D0: { moments: [{ icon: '📍', text: 'River crossing', time: '09:15' }] } },
    });
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }),
        'td_active_trip_journal': journalState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // The ring + the CTA are both looked up on the slot, so register both.
    const fired = {};
    const makeBtn = (key) => ({
      addEventListener(type, fn) { if (type === 'click') fired[key] = fn; },
    });
    const slot = buildMockSlot();
    slot._els['#atf-ql-open-journal'] = makeBtn('cta');
    slot._els['#atf-ql-ring'] = makeBtn('ring');
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;

    t.assert(/<button type="button" class="atf-ql-ring atf-ql-ring--action" id="atf-ql-ring"/.test(html),
      'the ring renders as a real button when a section is still missing');
    t.assert(html.indexOf('aria-label="Open the journal"') !== -1,
      'the ring button carries an accessible name (the visible fraction names nothing)');

    t.assert(typeof fired.ring === 'function', 'the ring button is wired');
    if (typeof fired.ring === 'function') {
      fired.ring();
      t.assert(sb.panelCalls.indexOf('journal') !== -1, 'the ring opens the journal panel');
      const props = sb.panelProps[sb.panelProps.length - 1] || {};
      // Moments is the only done section, so the first missing is Vibe (sec-2)
      // — the canonical `sec-<num>` anchor, not a renumbered array index.
      t.assert(props.jumpSec === 'sec-2',
        'the ring opens the journal AT the first missing section, got ' + props.jumpSec);
    }

    // With no canonical service the ring must NOT become a button that opens an
    // arbitrary place: no target, so it stays the readout it is.
    delete sb.sandbox.window.JournalService;
    const slot2 = buildMockSlot();
    slot2._els['#atf-ql-open-journal'] = makeBtn('cta');
    slot2._els['#atf-ql-ring'] = makeBtn('ring');
    sb.sandbox.window.mountActiveTripFull(slot2, {});
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('id="atf-ql-ring"') === -1,
      'without the canonical model the ring stays a plain readout, never a button');
    t.assert(html2.indexOf('atf-ql-ring--action') === -1,
      'no action styling without a target');
    t.assert(html2.indexOf('>—<') !== -1 && !/>0\/\d+</.test(html2),
      'the pre-load fallback states no fabricated fraction (it reads —)');
  });

  await tester.group('live conditions card: sun chips + hourly trip-window strip + notes host on ACTIVE trips', (t) => {
    // User request: the atf-widget must be useful on trail — the Live
    // Conditions card gains a daylight strip (real sunriseRaw/sunsetRaw) and
    // a mini hourly forecast over the trip's remaining window (days[0].
    // hourly real slots), and the My Notes mirror rides with the panel in
    // the active state too (was pre-deploy only).
    const now = Date.now();
    const draft = {
      name: 'Evening Loop',
      origin: 'Casa',
      startDate: new Date(now - 30 * 60000).toISOString(),
      durationDays: 0.25, // ~6h quick loop still ahead
    };
    const hourly = [
      { time: null, dt: Math.floor((now + 60 * 60000) / 1000), slot: { temp: 26, rain: 10, condition: 'Clear' } },
      { time: null, dt: Math.floor((now + 150 * 60000) / 1000), slot: { temp: 27, rain: 5, condition: 'Clouds' } },
      { time: null, dt: Math.floor((now + 240 * 60000) / 1000), slot: { temp: 25, rain: 20, condition: 'Rain' } },
    ];
    const sb = buildSandbox({ storage: { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }) } });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 26, condition: 'Clear', rain: 10, wind: 8, feel: 26 },
          sunriseRaw: Math.floor((now - 6 * 3600000) / 1000),
          sunsetRaw: Math.floor((now + 4 * 3600000) / 1000),
          days: [{
            dt: Math.floor(now / 1000),
            actualHigh: 30, actualLow: 18,
            hourly: hourly,
          }],
        };
      },
    };
    // The strip's floor is "two hours still ahead today" — with a cell at
    // now+60min, the window only empties in the last hour before midnight
    // (when there is genuinely nothing left of today to show). Skewed system
    // clocks must not turn that into a red gate.
    const hoursLeftForStrip = new Date().getHours() < 23;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { draft: draft, state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Live Conditions') !== -1,
      'live conditions card renders on active trips');
    t.assert(html.indexOf('atf-sun-row') !== -1 && html.indexOf('🌅') !== -1 && html.indexOf('🌇') !== -1,
      'live card shows real sunrise + sunset chips');
    t.assert(html.indexOf('light left') !== -1 || html.indexOf('Dark') !== -1,
      'live card shows daylight remaining (countdown or dark state)');
    if (hoursLeftForStrip) {
      t.assert(html.indexOf('atf-hstrip') !== -1 && html.indexOf('atf-hcell') !== -1,
        'live card shows the hourly strip');
      t.assert(html.indexOf('Live · hourly') !== -1,
        'strip is labelled as the live hourly row');
      // The window runs from NOW to the LOCAL END OF TODAY (user request) — not
      // to the 6h loop's planned end, which used to cut the strip off after two
      // cells. The end is printed beside the label, so it is asserted directly.
      t.assert(html.indexOf('→ 23:59') !== -1,
        'the strip runs to the end of the day (now → 23:59)');
    } else {
      t.assert(html.indexOf('atf-hstrip') === -1,
        'in the last hour of the day there is nothing left of TODAY to strip');
    }
    // ONE live reading: the Live / All segmented control is gone, not hidden
    // — and so are its wiring, its CSS and its persisted key (a leftover
    // read of td_atf_cond_view would resurrect the second view).
    t.assert(html.indexOf('data-atf-cond-view') === -1 && html.indexOf('atf-cond-toggle') === -1,
      'the conditions card carries no Live / All toggle');
    t.assert(mjsSrc.indexOf('td_atf_cond_view') === -1
      && mjsSrc.indexOf('_wireAtfCondViewToggle') === -1
      && mjsSrc.indexOf('atf-cond-toggle') === -1,
      'the toggle, its wiring and its stored view mode are removed from the source');
    t.assert(mjsSrc.indexOf('_atfLiveHourlyHtml(draft, wData)') !== -1,
      'the strip builder takes no view mode (one live row, no second branch)');
    t.assert(html.indexOf('atf-notes-host') === -1,
      'My Notes mirror removed from the ACTIVE briefing pane');
  });

  await tester.group('live window runs to the end of TODAY, not to the planned sub-day end', (t) => {
    // The headline behaviour change (user request): the Live card shows the
    // now condition and keeps going to the end of the day. It used to stop at
    // a sub-day trip's planned end — a 2.5h loop therefore showed two cells
    // and nothing else — and it vanished entirely once that window passed.
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const fn = sb.sandbox._atfLiveWindowHours;
    t.assert(typeof fn === 'function', 'the live window helper is reachable');

    const now = new Date();
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 0).getTime();
    // Last minute of the day: "the rest of today" is genuinely empty, so the
    // time-relative expectations below cannot hold. The card's own no-hours
    // branch (asserted in the live-conditions group) is what applies then.
    if (endOfDay - now.getTime() < 60000) {
      t.assert(true, 'skipped inside the last minute of the day (nothing left of today)');
      return;
    }

    const quick = fn({ startDate: new Date(now.getTime() - 30 * 60000).toISOString(), durationDays: 0.1 });
    t.assert(!!quick && quick.endMs === endOfDay,
      'a 2.4h trip is not truncated at its planned end — the window ends tonight');
    t.assert(!!quick && quick.startMs <= now.getTime(),
      '...and it starts at the trip\u2019s own start (past hours are filtered per cell)');

    const multi = fn({ startDate: new Date(now.getTime() - 30 * 3600000).toISOString(), durationDays: 3 });
    t.assert(!!multi && multi.endMs === endOfDay,
      'a multi-day trip still on trail reads the rest of today');

    t.assert(fn({ startDate: new Date(now.getTime() + 26 * 3600000).toISOString(), durationDays: 1 }) === null,
      'a trip that has not begun (starts tomorrow) invents no hours');
    t.assert(fn({}) === null && fn(null) === null,
      'no start date \u2192 no live window');
  });

  await tester.group('completed trip: conditions recap card renders (weather no longer hidden)', (t) => {
    // User request: completed trips keep the weather card as a recap —
    // trip-day hi/lo/wind/rain from the start day's real slots, no "now"
    // hero, no hazard review CTA (nothing left to gate).
    const sb = buildSandbox({ storage: { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'complete' }) } });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 40, condition: 'Clear', rain: 0, wind: 30, feel: 40 },
          days: [{
            dt: Math.floor(Date.now() / 1000),
            actualHigh: 39, actualLow: 21,
            start: { temp: 24, rain: 0, wind: 6 },
            peak: { temp: 39, rain: 0, wind: 22 },
            cold: { temp: 21, rain: 0, wind: 4 },
          }],
        };
      },
    };
    sb.sandbox.window.atDeriveWeatherOnlyAdvisories = function () {
      return [{ icon: '💨', title: 'High winds — gusts to 45 km/h', severity: 'high' }];
    };
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {
      draft: { name: 'Sierra Loop', origin: 'Sierra', startDate: new Date().toISOString(), durationDays: 1 },
      state: 'complete',
    });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Trip-Day Conditions') !== -1,
      'complete pane shows the conditions recap card (was hidden entirely)');
    t.assert(html.indexOf('39°C') !== -1 && html.indexOf('21°C') !== -1,
      'recap shows the trip-day hi/lo (39/21)');
    t.assert(html.indexOf('22 km/h') !== -1,
      'recap wind reads the trip DAY peak (22 km/h), not the post-trip now reading');
    t.assert(html.indexOf('atf-review-hazards-btn') === -1 && html.indexOf('atf-haz-row') === -1,
      'no hazard review rows on the completed recap (already acknowledged)');
    t.assert(html.indexOf('atf-notes-host') === -1,
      'My Notes mirror removed from the completed briefing pane');
  });

  await tester.group('complete recap re-renders in place on a late weather fill', (t) => {
    // The weather:updated listener previously skipped complete; the recap
    // card must appear once the late fill lands after an app restart.
    const sb = buildSandbox({ storage: { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'complete' }) } });
    let wxData = null;
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return wxData; },
    };
    const listeners = {};
    sb.sandbox.window.addEventListener = function (type, fn) { listeners[type] = fn; };
    sb.sandbox.window.removeEventListener = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const condSlot = { innerHTML: '' };
    slot._els['[data-atf-cond-slot]'] = condSlot;
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'complete' });
    t.assert(condSlot.innerHTML.indexOf('Trip-Day Conditions') === -1,
      'no recap card during the restart gap (no weather data yet)');
    wxData = {
      current: { temp: 24, condition: 'Clear', rain: 0, wind: 8, feel: 24 },
      days: [{ dt: Math.floor(Date.now() / 1000), actualHigh: 26, actualLow: 15, peak: { temp: 26, rain: 0, wind: 14 } }],
    };
    if (typeof listeners['weather:updated'] === 'function') listeners['weather:updated']();
    t.assert(condSlot.innerHTML.indexOf('Trip-Day Conditions') !== -1 && condSlot.innerHTML.indexOf('26°C') !== -1,
      'complete recap card renders in place once weather:updated fires (got: ' + condSlot.innerHTML.slice(0, 120) + ')');
    let removed = 0;
    sb.sandbox.window.removeEventListener = function (type) { if (type === 'weather:updated' || type === 'td:weather-updated') removed++; };
    sb.sandbox.window.unmountActiveTripFull(slot);
    t.assert(removed >= 2, 'weather listeners removed on unmount (removed ' + removed + ')');
  });

  await tester.group('launch gating: START TRIP routes through review/confirm flows before deploying (full)', (t) => {
    // Unacknowledged serious hazards → canonical review dialog, no deploy.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"name":"Sierra Loop"}' } });
    const reviewCalls = { count: 0 };
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    sb.sandbox.window.atReviewHazards = function () { reviewCalls.count++; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const launchBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    slot._els['.atf-launch-btn'] = launchBtn;
    sb.sandbox.window.mountActiveTripFull(slot, {});
    launchBtn.fire();
    t.assert(reviewCalls.count === 1 && sb.deployCalls.count === 0,
      'unacknowledged serious hazards → review dialog opens, deploy blocked');

    // No hazards but weather step unsatisfied → confirm flow, no deploy.
    const sb2 = buildSandbox({ storage: { 'td_shell_designer_draft': '{"name":"Sierra Loop"}' } });
    const confirmCalls = { count: 0 };
    sb2.sandbox.window.atHazardsNeedAcknowledgement = function () { return false; };
    sb2.sandbox.window.atWeatherStepSatisfied = function () { return false; };
    sb2.sandbox.window.globalConfirmWeather = function () { confirmCalls.count++; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    const launchBtn2 = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    slot2._els['.atf-launch-btn'] = launchBtn2;
    sb2.sandbox.window.mountActiveTripFull(slot2, {});
    launchBtn2.fire();
    t.assert(confirmCalls.count === 1 && sb2.deployCalls.count === 0,
      'unsatisfied weather step → confirm flow, deploy blocked');

    // No AT seams (non-AT context) → direct deploy, existing behavior kept.
    const sb3 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    const launchBtn3 = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    slot3._els['.atf-launch-btn'] = launchBtn3;
    sb3.sandbox.window.mountActiveTripFull(slot3, {});
    launchBtn3.fire();
    t.assert(sb3.deployCalls.count === 1,
      'no seams → deploy directly (backward compatible)');
  });

  await tester.group('compact audit: conditions strip + hazard chip/review + launch gating', (t) => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          name: 'Heat Loop', origin: 'Sierra', activity: 'hike',
          startDate: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 0).toISOString(),
        }),
      },
    });
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 31, condition: 'Clear', rain: 0, wind: 8, feel: 35 },
          days: [{ dt: Math.floor(today.getTime() / 1000), actualHigh: 39, actualLow: 21 }],
        };
      },
    };
    const reviewCalls = { count: 0 };
    sb.sandbox.window.atDeriveWeatherOnlyAdvisories = function () {
      return [{ icon: '🥵', title: 'Heatwave — up to 39°C', severity: 'high' }];
    };
    sb.sandbox.window.atHazardsNeedAcknowledgement = function () { return true; };
    sb.sandbox.window.atReviewHazards = function () { reviewCalls.count++; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    const launchBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    const reviewBtn = {
      _handler: null,
      addEventListener(type, fn) { if (type === 'click') this._handler = fn; },
      fire() { if (this._handler) this._handler(); },
    };
    slot._els['.atf-launch-btn'] = launchBtn;
    slot._els['.atf-cc-review'] = reviewBtn;
    sb.sandbox.window.mountActiveTripFull(slot, { compact: true });
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-cond-compact') !== -1 && html.indexOf('31°') !== -1,
      'compact card shows the real now temp strip');
    t.assert(html.indexOf('39° / 21°') !== -1 && html.indexOf('💨 8 km/h') !== -1,
      'compact strip carries start-day hi/lo + wind with real values');
    t.assert(html.indexOf('atf-cc-haz red') !== -1 && html.indexOf('⚠ 1 hazard') !== -1,
      'compact strip flags the trip-window hazard with severity');
    t.assert(html.indexOf('atf-cc-review') !== -1,
      'compact card offers the Review CTA for unacknowledged hazards');
    // Review CTA click → canonical dialog, launch tap → same gate (no deploy).
    reviewBtn.fire();
    t.assert(reviewCalls.count === 1, 'compact Review button opens the canonical dialog');
    launchBtn.fire();
    t.assert(reviewCalls.count === 2 && sb.deployCalls.count === 0,
      'compact START TRIP respects the hazard gate (review, not deploy)');
  });

  await tester.group('route roles: waypoint rows mark start/mid/end, never position types', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', routeId: 'r1' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{
          id: 'r1', name: 'Sierra Loop', distance: 12,
          waypoints: [
            { name: 'Trailhead', lat: 37.7, lon: -119.5, elevation: 2000 },
            { name: 'Mid Ridge', lat: 37.72, lon: -119.48, elevation: 2400 },
            { name: 'Cedar Camp', lat: 37.74, lon: -119.47, elevation: 2100 },
            { name: 'Road End', lat: 37.76, lon: -119.45, elevation: 1900 },
          ],
        }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-route-line') === -1 && html.indexOf('<path class="atf-route-line"') === -1,
      'the panel never draws route geometry — the Briefing card is the one route preview');
    t.assert(html.indexOf('💧') === -1,
      'no position-cycled water icons — only role markers (start/mid/end)');
    t.assert(html.indexOf('🚩') !== -1 && html.indexOf('🏁') !== -1,
      'waypoint rows mark the real start + end roles');
    t.assert(/📍 \d+ stops/.test(html) && !/📍 [\d.]+ (km|mi)\b/.test(html),
      'the stop chip counts stops and never repeats the route distance');
  });

  await tester.group('route itinerary: real per-waypoint rows, and no route total restated', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Yosemite', routeId: 'r1' }),
      },
    });
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () {
        return [{
          id: 'r1', name: 'Sierra Loop', distance: 12,
          waypoints: [
            { name: 'Trailhead', distance: 0, elevation: 2000 },
            { name: 'Mid Ridge', distance: 6, elevation: 2400 },
            { name: 'Road End', distance: 12, elevation: 1900 },
          ],
        }];
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-route-line') === -1 && html.indexOf('atf-map-empty') === -1
      && html.indexOf('Route has no drawn coordinates yet') === -1,
      'neither a fake curve nor a map empty state — this panel has no map area at all');
    t.assert(html.indexOf('Mid Ridge') !== -1 && html.indexOf('Road End') !== -1,
      'the itinerary still lists the real waypoints');
    t.assert(html.indexOf('6.0 km') !== -1,
      'a leg distance (the row\u2019s own figure) still renders');
    t.assert(html.indexOf(' total') === -1 && html.indexOf('📍 12.0 km') === -1,
      'no route total distance is restated anywhere in the panel');
  });

  // User request: the Active Trip inspector is the Trip Dialer's companion
  // surface, so it renders the SAME canonical card the Briefing side panel
  // renders (window.TripDialerCompanionCard) instead of a second readiness
  // model. Gated on the tripDialer plugin; absent (never empty) without the
  // bridge; the ▾ toggle collapses it and tapping it opens the dialer.
  await tester.group('trip dialer companion card renders in the atf-body briefing column', (t) => {
    const collectOpts = [];
    const renderParams = [];
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', startDate: '2026-04-10T06:00', durationDays: 2 }) } });
    sb.sandbox.window.TripDialerCompanionCard = {
      collect: function (draft, opts) { collectOpts.push(opts); return { collected: true, draft: draft }; },
      render: function (params) {
        renderParams.push(params);
        return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
          + '<div class="br-card-head"><span class="br-card-title">Trip Dialer</span>'
          + '<button type="button" class="br-card-toggle" aria-expanded="true">▾</button></div>'
          + '<div class="br-card-sep"></div>'
          + '<div class="br-tp-grid">companion telemetry</div></div>';
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    t.assert(html.indexOf('atf-companion-host') !== -1 && html.indexOf('br-card--tripprep') !== -1,
      'companion card rendered inside the atf-body briefing column');
    t.assert(html.indexOf('companion telemetry') !== -1, 'the canonical card markup is embedded');
    t.assert(html.indexOf('atf-companion-host') !== -1,
      'companion card sits in the briefing pane');
    t.assert(collectOpts.length === 1 && collectOpts[0] && typeof collectOpts[0].isPluginEnabled === 'function',
      'the shared collector receives the plugin gate (one source of truth for the inputs)');
    t.assert(collectOpts.length === 1 && collectOpts[0].state === 'pre-deploy',
      'the shared collector receives the live trip state (got ' + (collectOpts[0] && collectOpts[0].state) + ')');
    t.assert(renderParams.length === 1 && renderParams[0].collected === true,
      'the card renders the collector output verbatim');

    // Toggle + tap wiring: no interactive-looking card that does nothing.
    const opened = [];
    const toggleHandlers = {};
    const cardHandlers = {};
    const toggle = {
      textContent: '', _attrs: {},
      setAttribute: function (k, v) { this._attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      addEventListener: function (type, fn) { toggleHandlers[type] = fn; },
    };
    const cardChildren = [
      mockCardChild('br-card-head'),
      mockCardChild('br-card-sep'),
      mockCardChild(),
    ];
    const card = {
      children: cardChildren,
      querySelector: function (sel) { return sel === '.br-card-toggle' ? toggle : null; },
      addEventListener: function (type, fn) { cardHandlers[type] = fn; },
      closest: function () { return null; },
    };
    slot._els['.atf-companion-host'] = {
      querySelector: function (sel) { return sel === '[data-trip-dialer-companion="1"]' ? card : null; },
    };
    sb.sandbox.window.globalOpenWidgetFullPanel = function (name) { opened.push(name); };
    const slot2 = buildMockSlot();
    slot2._els['.atf-companion-host'] = slot._els['.atf-companion-host'];
    sb.sandbox.window.mountActiveTripFull(slot2, {});
    t.assert(toggle.textContent === '▾' && toggle.getAttribute('aria-expanded') === 'true',
      'companion card starts expanded (▾)');
    t.assert(typeof toggleHandlers.click === 'function', 'the ▾ toggle is wired');
    toggleHandlers.click({ stopPropagation: function () {} });
    t.assert(toggle.textContent === '▸' && toggle.getAttribute('aria-expanded') === 'false',
      'clicking ▾ collapses the card (▸)');
    t.assert(sb.storage['td_atf_companion_expanded'] === '0',
      'the collapsed state is persisted');
    t.assert(cardChildren[2].style.display === 'none' && cardChildren[0].style.display !== 'none',
      'collapse hides the body but keeps the head visible');
    t.assert(typeof cardHandlers.click === 'function', 'the card is tappable');
    cardHandlers.click({ target: { closest: function () { return null; } }, preventDefault: function () {} });
    t.assert(opened.length === 1 && opened[0] === 'TripDialer',
      'tapping the card opens the Trip Dialer full panel (got ' + JSON.stringify(opened) + ')');
  });

  // User report: "I updated the start trip time but the trip dialer and
  // companion is not updated." The card is rendered ONCE at mount from the
  // draft read then, and localState writes do NOT fire `storage` in the tab
  // that wrote them — so a new departure needed a panel close/reopen. The card
  // must re-read the draft when the writing surface announces `at:draft_saved`.
  // Behavioural, not a call count: the stub renderer renders the draft's own
  // startDate, so the assertion is on the copy the user reads.
  await tester.group('a trip-start change refreshes the companion card in place', (t) => {
    const seedDraft = { name: 'Sierra Loop', origin: 'Sierra', startDate: '2026-04-10T06:00', durationDays: 2 };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': JSON.stringify(seedDraft) } });
    sb.sandbox.window.TripDialerCompanionCard = {
      collect: function (draft) { return { draft: draft }; },
      render: function (params) {
        const d = (params && params.draft) || {};
        return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
          + '<div class="br-card-head"><span class="br-card-title">Trip Dialer</span>'
          + '<button type="button" class="br-card-toggle" aria-expanded="true">▾</button></div>'
          + '<div class="br-card-sep"></div>'
          + '<div class="br-tp-departs">Departs ' + String(d.startDate || '') + '</div></div>';
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // The host window listener registry. Installed AFTER the module is
    // evaluated but BEFORE the mount: the wiring is read at mount time, and
    // this sandbox's default window has no addEventListener at all (so the
    // companion host had no way to hear anything).
    const winListeners = {};
    sb.sandbox.window.addEventListener = function (type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    };
    sb.sandbox.window.removeEventListener = function (type, fn) {
      const arr = winListeners[type] || [];
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    };
    const slot = buildMockSlot();
    const host = { innerHTML: '' };
    slot._els['.atf-companion-host'] = host;
    sb.sandbox.window.mountActiveTripFull(slot, {});

    t.assert(slot._innerHTML.indexOf('Departs 2026-04-10T06:00') !== -1,
      'the mount renders the stored departure');
    t.assert(typeof (winListeners['at:draft_saved'] || [])[0] === 'function',
      'the companion host subscribes to the draft-saved announcement');

    // The start is updated by the writing surface (Trip Dialer Set-now /
    // Shift-start, the FULL banner, or the Weather Timeline apply).
    sb.storage['td_shell_designer_draft'] = JSON.stringify(
      Object.assign({}, seedDraft, { startDate: '2026-04-11T07:30' }));
    (winListeners['at:draft_saved'] || []).slice().forEach((fn) => fn({}));

    t.assert(host.innerHTML.indexOf('Departs 2026-04-11T07:30') !== -1,
      'the card re-reads the draft and shows the new departure (got: ' + host.innerHTML + ')');
    t.assert(host.innerHTML.indexOf('2026-04-10T06:00') === -1,
      'the stale departure is gone');
    t.assert(host.innerHTML.indexOf('br-card-toggle') !== -1,
      'the re-render keeps the card chrome (innerHTML replacement)');

    // Unmount releases the listener (AGENTS.md §6.2 panel cleanup).
    const before = (winListeners['at:draft_saved'] || []).length;
    sb.sandbox.window.unmountActiveTripFull(slot);
    const after = (winListeners['at:draft_saved'] || []).length;
    t.assert(after === before - 1,
      'unmount removes the companion listener (before ' + before + ', after ' + after + ')');
  });

  await tester.group('Trip Status: planned return + trip-window progress bar (user request)', (t) => {
    const startMs = Date.now() - 6 * 3600000;
    const startIso = (() => {
      const d = new Date(startMs);
      const p = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
    })();

    const sb = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', startDate: startIso, durationDays: 0.5 }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;
    t.assert(html.indexOf('id="atf-status-bar"') !== -1 && html.indexOf('id="atf-status-bar-fill"') !== -1,
      'active trip renders the trip-window progress bar beside the hero');
    t.assert(html.indexOf('role="progressbar"') !== -1 && /aria-valuenow="\d+"/.test(html),
      'the bar is a real progressbar carrying aria-valuenow');
    t.assert(html.indexOf('atf-status-ret') !== -1 && html.indexOf('>Return <b>') !== -1,
      'planned return date/time renders next to the live elapsed hero');
    const pct = /aria-valuenow="(\d+)"/.exec(html);
    t.assert(!!pct && Number(pct[1]) === 50,
      '6h into a 12h window reads 50% (got: ' + (pct && pct[1]) + ')');

    // Single source of truth: the AT's own planned end (atTripWindowEndInfo)
    // wins over the draft duration when the view is mounted.
    const sb2 = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', startDate: startIso, durationDays: 4 }),
    } });
    sb2.sandbox.window.atTripWindowEndInfo = function () { return { plannedEndMs: startMs + 12 * 3600000 }; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountActiveTripFull(slot2, { state: 'active' });
    const pct2 = /aria-valuenow="(\d+)"/.exec(slot2._innerHTML);
    t.assert(!!pct2 && Number(pct2[1]) === 50,
      'the bar follows the AT planned end, not the draft duration (got: ' + (pct2 && pct2[1]) + ')');

    // No resolvable start → never fabricate a window.
    const sb3 = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra' }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountActiveTripFull(slot3, { state: 'active' });
    t.assert(slot3._innerHTML.indexOf('id="atf-status-bar"') === -1,
      'no start date → no invented progress bar / return line');
  });

  // User request: with no GPS the bar must still move — from the trip's own
  // start (the first check-in when that came first) and its window — and it
  // must say whether the walk is ahead of or behind the plan, with a mark where
  // each check-in happened and where the next stop is expected.
  await tester.group('trip status: the window bar runs on the clock, not on GPS', (t) => {
    const now = Date.now();
    const iso = (ms) => new Date(ms).toISOString();
    const WPS = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
    function mount(opts) {
      opts = opts || {};
      const sb = buildSandbox({
        storage: { 'td_shell_designer_draft': JSON.stringify(Object.assign({ origin: 'Clock', waypoints: WPS }, opts.draft || {})) },
      });
      sb.sandbox.window.WaypointCheckins = {
        waypointId: function (wp, i) { return (wp && wp.id != null) ? String(wp.id) : ('wp-' + i); },
        loadCheckins: function () { return opts.checkins || []; },
        loadBreaks: function () { return []; },
      };
      if (opts.globals) Object.assign(sb.sandbox.window, opts.globals);
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
      return slot._innerHTML;
    }

    // The reported bug: a trip whose first check-in came BEFORE the planned
    // start read 0% until the plan's clock caught up.
    const early = mount({
      draft: { name: 'Early', startDate: iso(now + 2 * 3600 * 1000), durationDays: 0.5 },
      checkins: [{ wpId: 'wp-0', timestamp: now - 2 * 3600 * 1000 }],
    });
    const earlyPct = Number((/aria-valuenow="(\d+)"/.exec(early) || [])[1]);
    t.assert(earlyPct > 0, 'a started trip reads progress before its planned start (got ' + earlyPct + '%)');
    t.assert(early.indexOf('data-atf-tick="checkin"') !== -1,
      'the check-in is drawn where it happened on the window');

    // Two of three stops done an hour into a half-day window → ahead.
    const ahead = mount({
      draft: { name: 'Ahead', startDate: iso(now - 3600 * 1000), durationDays: 0.5 },
      checkins: [{ wpId: 'wp-0', timestamp: now - 3000000 }, { wpId: 'wp-1', timestamp: now - 2000000 }],
    });
    t.assert(ahead.indexOf('atf-status-bar--ahead') !== -1 && ahead.indexOf('ahead of schedule') !== -1,
      'being ahead tints the bar AND says so in words');

    // One of three stops done eleven hours into the same window → behind.
    const behind = mount({
      draft: { name: 'Behind', startDate: iso(now - 11 * 3600 * 1000), durationDays: 0.5 },
      checkins: [{ wpId: 'wp-0', timestamp: now - 10 * 3600 * 1000 }],
    });
    t.assert(behind.indexOf('atf-status-bar--behind') !== -1 && behind.indexOf('behind schedule') !== -1,
      'falling behind tints the bar AND says so in words');

    // The plan's own ETA for the next stop is a second kind of tick.
    const planned = mount({
      draft: { name: 'Planned', startDate: iso(now - 6 * 3600 * 1000), durationDays: 0.5 },
      globals: {
        TripItinerarySchedule: {
          readTripItinerarySchedule: function () { return { stops: [] }; },
          scheduleStopForWaypoint: function () { return { plannedArrivalAt: iso(now + 3 * 3600 * 1000) }; },
        },
      },
    });
    t.assert(planned.indexOf('data-atf-tick="next"') !== -1,
      'the next stop\u2019s planned arrival is marked where the plan expects it');
    t.assert(/aria-valuetext="[^"]*% elapsed · /.test(planned),
      'the progressbar states the pace in text, so colour is never the only signal');
  });

  await tester.group('Trip Status card collapses with the canonical ▾ toggle', (t) => {
    // Trip Status summary card reuses the Briefing companion card's .br-card-toggle
    // contract: ▾/▸, aria-expanded, body hidden except the head, persisted
    // under a per-card key (missing key = expanded).
    // Live Conditions card has been removed (user request).
    function mkCard() {
      const handlers = {};
      const toggle = {
        textContent: '', _attrs: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(type, fn) { handlers[type] = fn; },
      };
      const children = [
        mockCardChild('atf-card-head'),
        mockCardChild(),
      ];
      const card = {
        children: children,
        querySelector: function (sel) { return sel === '.br-card-toggle' ? toggle : null; },
      };
      return { card: card, toggle: toggle, children: children, handlers: handlers };
    }

    const weather = function () {
      return {
        current: { temp: 16, condition: 'Clear', rain: 0, wind: 8, feel: 16 },
        days: [{
          dt: Math.floor(Date.now() / 1000),
          actualHigh: 18, actualLow: 9,
          start: { temp: 12, rain: 0, wind: 6 },
          peak: { temp: 18, rain: 0, wind: 10 },
          cold: { temp: 9, rain: 0, wind: 4 },
        }],
      };
    };
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', startDate: '2026-04-10T06:00', durationDays: 2 }) } });
    sb.sandbox.window.__tdWeatherService = { getWeatherData: weather };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const status = mkCard();
    const slot = buildMockSlot();
    slot._els['[data-atf-card="status"]'] = status.card;
    sb.sandbox.window.mountActiveTripFull(slot, {});

    t.assert(slot._innerHTML.indexOf('data-atf-card="status"') !== -1,
      'Trip Status card carries a stable collapse hook');
    t.assert(slot._innerHTML.indexOf('data-atf-card="conditions"') === -1,
      'Live Conditions card is not rendered');
    t.assert(status.toggle.textContent === '▾' && status.toggle.getAttribute('aria-expanded') === 'true',
      'Trip Status starts expanded (▾)');
    t.assert(typeof status.handlers.click === 'function', 'Trip Status toggle is wired');

    status.handlers.click({ stopPropagation: function () {} });
    t.assert(status.toggle.textContent === '▸' && status.toggle.getAttribute('aria-expanded') === 'false',
      'clicking the Trip Status toggle collapses it (▸)');
    t.assert(status.children[1].style.display === 'none' && status.children[0].style.display !== 'none',
      'collapse hides the body but keeps the head visible');
    t.assert(sb.storage['td_atf_status_card_expanded'] === '0',
      'Trip Status collapse persists under its own key');

    // A persisted collapse re-applies on the next mount.
    const sb2 = buildSandbox({ storage: {
      td_atf_status_card_expanded: '0',
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra', startDate: '2026-04-10T06:00', durationDays: 2 }),
    } });
    sb2.sandbox.window.__tdWeatherService = { getWeatherData: weather };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const status2 = mkCard();
    const slot2 = buildMockSlot();
    slot2._els['[data-atf-card="status"]'] = status2.card;
    sb2.sandbox.window.mountActiveTripFull(slot2, {});
    t.assert(status2.toggle.textContent === '▸' && status2.children[1].style.display === 'none',
      'a persisted Trip Status collapse re-applies on the next mount');
  });

  await tester.group('Quick Log card: the purple accent + the SAME canonical ▾ collapse', (t) => {
    // User request: "quick log's tint should be purple, and add a collapsable/
    // expandable toggle". The toggle is the control the summary cards already
    // use (.br-card-toggle + a per-card key), not a second collapse pattern —
    // and the card's THREE direct children mean collapse has to hide both
    // groups while keeping the head.
    function mkQuickLogCard() {
      const handlers = {};
      const toggle = {
        textContent: '', _attrs: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(type, fn) { handlers[type] = fn; },
      };
      const children = [
        mockCardChild('atf-card-head'),
        mockCardChild(),
        mockCardChild(),
      ];
      return {
        toggle: toggle, children: children, handlers: handlers,
        card: {
          children: children,
          querySelector(sel) { return sel === '.br-card-toggle' ? toggle : null; },
        },
      };
    }
    const qlStorage = () => ({
      'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra' }),
      'td_active_trip_journal': JSON.stringify({ tripName: 'Sierra Loop', activeDay: 'D0', days: { D0: { moments: [] } } }),
    });

    const sb = buildSandbox({ storage: qlStorage() });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const ql = mkQuickLogCard();
    const slot = buildMockSlot();
    slot._els['[data-atf-card="quicklog"]'] = ql.card;
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;

    const qlAt = html.indexOf('data-atf-card="quicklog"');
    const headEnd = html.indexOf('atf-ql-group', qlAt);
    const cardEnd = html.length;
    t.assert(qlAt !== -1 && headEnd > qlAt, 'the Quick Log card renders with its head before the groups');
    t.assert(/data-atf-card="quicklog"[^>]*--atf-acc:var\(--accent-purple, #a855f7\)/.test(html),
      'the card takes the PURPLE accent (token-first, hex fallback)');
    t.assert(!/data-atf-card="quicklog"[^>]*#f59e0b/.test(html),
      'and no longer the amber one it shipped with');
    t.assert(html.slice(qlAt, headEnd).indexOf('br-card-toggle') !== -1,
      'the toggle lives in the card HEAD, beside the title');
    t.assert((html.slice(qlAt, cardEnd).match(/br-card-toggle/g) || []).length === 1,
      'exactly ONE toggle is added (the head keeps only title + toggle)');
    t.assert(ql.toggle.textContent === '▾' && ql.toggle.getAttribute('aria-expanded') === 'true',
      'the card starts expanded (▾)');
    t.assert(typeof ql.handlers.click === 'function', 'the Quick Log toggle is wired');
    if (typeof ql.handlers.click === 'function') {
      ql.handlers.click({ stopPropagation() {} });
      t.assert(ql.toggle.textContent === '▸' && ql.toggle.getAttribute('aria-expanded') === 'false',
        'clicking it collapses the card (▸)');
      t.assert(ql.children[1].style.display === 'none' && ql.children[2].style.display === 'none'
        && ql.children[0].style.display !== 'none',
        'collapse hides BOTH groups and keeps the head visible');
      t.assert(sb.storage['td_atf_quicklog_card_expanded'] === '0',
        'the state persists under its own key, got ' + sb.storage['td_atf_quicklog_card_expanded']);
      t.assert(sb.storage['td_atf_status_card_expanded'] === undefined
        && sb.storage['td_atf_cond_card_expanded'] === undefined,
        'and it did not touch the summary cards\u2019 keys');
    }

    // A persisted collapse re-applies on the next mount.
    const sb2 = buildSandbox({ storage: Object.assign(qlStorage(), { td_atf_quicklog_card_expanded: '0' }) });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const ql2 = mkQuickLogCard();
    const slot2 = buildMockSlot();
    slot2._els['[data-atf-card="quicklog"]'] = ql2.card;
    sb2.sandbox.window.mountActiveTripFull(slot2, {});
    t.assert(ql2.toggle.textContent === '▸' && ql2.children[1].style.display === 'none',
      'a persisted Quick Log collapse re-applies on the next mount');
  });

  await tester.group('companion card is plugin-gated and never renders as a dead/empty card', (t) => {
    // tripDialer plugin off → no card at all (a card for a disabled surface is
    // a dead card).
    const offSb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop', origin: 'Sierra' }),
        'plugin_tripDialer': 'false',
      },
    });
    let offRenders = 0;
    offSb.sandbox.window.TripDialerCompanionCard = {
      collect: function () { return {}; },
      render: function () { offRenders++; return '<div data-trip-dialer-companion="1">off</div>'; },
    };
    vm.runInContext(stripEsm(mjsSrc), offSb.sandbox);
    const offSlot = buildMockSlot();
    offSb.sandbox.window.mountActiveTripFull(offSlot, {});
    t.assert(offSlot._innerHTML.indexOf('atf-companion-host') === -1,
      'tripDialer off → no companion host in the body');
    t.assert(offRenders === 0, 'tripDialer off → the card renderer is never called');

    // Bridge absent (older shell / headless) → additive card simply absent,
    // mount still renders the full panel.
    const noBridge = buildSandbox({ storage: { 'td_shell_designer_draft': JSON.stringify({ name: 'Sierra Loop' }) } });
    vm.runInContext(stripEsm(mjsSrc), noBridge.sandbox);
    const nbSlot = buildMockSlot();
    noBridge.sandbox.window.mountActiveTripFull(nbSlot, {});
    t.assert(nbSlot._innerHTML.indexOf('atf-companion-host') === -1,
      'no bridge → companion card absent');
    t.assert(nbSlot._innerHTML.indexOf('atf-tabs-bar') !== -1,
      'no bridge → the full panel still renders (no crash, no dead card)');

    // No trip draft → nothing to summarise.
    const noDraft = buildSandbox({ storage: {} });
    noDraft.sandbox.window.TripDialerCompanionCard = { render: function () { return '<div data-trip-dialer-companion="1">x</div>'; } };
    vm.runInContext(stripEsm(mjsSrc), noDraft.sandbox);
    const ndSlot = buildMockSlot();
    noDraft.sandbox.window.mountActiveTripFull(ndSlot, {});
    t.assert(ndSlot._innerHTML.indexOf('atf-companion-host') === -1,
      'no draft → no companion card');
  });

  // Static contract: the mockup-era canned bezier map is gone from source.
  // (The Route & Stops tab now draws a thumbnail — user request — but it draws
  // it through the SHARED projection, so the rule this test owns is unchanged:
  // no canned path, no gradient, no private geometry helper.)
  await tester.group('static: the AT panel carries no canned map of its own', (t) => {
    // Comments may (and do) explain the removal, so the assertions read the
    // CODE only — otherwise a doc comment naming the retired helper would
    // keep this gate green while the code came back.
    const code = mjsSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      // `[^\r\n]*` (not `.*$`) so a CRLF checkout still strips the comment.
      .split('\n').map(function (l) { return l.replace(/\/\/[^\r\n]*/, ''); }).join('\n');
    t.assert(code.indexOf('M 30,105') === -1 && code.indexOf('atfMapGrad') === -1,
      'hardcoded map path/gradient removed from the widget source');
    t.assert(code.indexOf('_atfRouteMapSvg') === -1,
      'the widget\u2019s own geometry helper is gone — the Route & Stops thumbnail delegates to the shared projection');
    t.assert(code.indexOf('atf-map-wrap') === -1 && code.indexOf('atf-map-badge') === -1
      && code.indexOf('atf-route-line') === -1 && code.indexOf('atf-map-empty') === -1,
      'no map wrapper / badge / line / empty-state rules or markup remain');
    t.assert(mjsSrc.indexOf('_atfConditionsCardHtml') !== -1,
      'the conditions card helper is untouched');
  });

  // User request (2026-09-18): the conditions grid must read the DAY the pills
  // selected — its max and min, and that day's wind/rain — and never collapse
  // onto the live reading ("Hi 16 / Lo 16" next to a 16° now).
  await tester.group('conditions card: the grid reads the selected day (range + wind/rain)', (t) => {
    const dayMs = (y, m, d) => Math.floor(new Date(y, m, d, 12, 0, 0).getTime() / 1000);
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const card = sb.sandbox._atfConditionsCardHtml;
    t.assert(typeof card === 'function', 'the conditions card helper is reachable');

    const draft = { startDate: '2026-08-16T08:00', durationDays: 3 };
    const wData = {
      current: { temp: 16, feel: 16, condition: 'Clouds', wind: 2, rain: 0 },
      days: [
        // Today: the provider's partial block window collapsed both ends onto
        // the same number (the user's report), so the range must widen to the
        // day's own peak/cold readings.
        { dt: dayMs(2026, 7, 16), actualHigh: 16, actualLow: 16, peak: { temp: 21 }, cold: { temp: 9 },
          start: { wind: 4, rain: 5 }, hourly: [{ slot: { wind: 11, rain: 12 } }] },
        { dt: dayMs(2026, 7, 17), actualHigh: 24, actualLow: 11, peak: { temp: 24, wind: 22, rain: 55 }, cold: { temp: 11, wind: 6, rain: 10 },
          start: { wind: 3, rain: 8 } },
      ],
    };
    const grid = (idx) => {
      const h = card(draft, wData, 'active', idx);
      const i = h.indexOf('atf-cond-grid');
      return h.slice(i, i + 460);
    };
    const valOf = (slice, lbl) => {
      const re = new RegExp('>' + lbl + '</div><div class="val[^"]*"[^>]*>([^<]*)<');
      const m = re.exec(slice);
      return m ? m[1] : '';
    };

    const all = grid(null);
    t.assert(valOf(all, 'Hi') === '21°C', 'D1 (All): Hi widens to the day\'s peak, not the collapsed block high (got ' + valOf(all, 'Hi') + ')');
    t.assert(valOf(all, 'Lo') === '9°C', 'D1 (All): Lo widens to the day\'s cold slot (got ' + valOf(all, 'Lo') + ')');
    t.assert(valOf(all, 'Hi') !== valOf(all, 'Lo'), 'the pair is never a degenerate identical range');

    const d2 = grid(1);
    t.assert(valOf(d2, 'Hi') === '24°C' && valOf(d2, 'Lo') === '11°C',
      'D2: Hi/Lo come from the SELECTED day\'s range (got ' + valOf(d2, 'Hi') + '/' + valOf(d2, 'Lo') + ')');
    t.assert(valOf(d2, 'Wind') === '22 km/h',
      'D2: wind is that day\'s max, not the live reading (got ' + valOf(d2, 'Wind') + ')');
    t.assert(valOf(d2, 'Rain') === '55%',
      'D2: rain is that day\'s max (got ' + valOf(d2, 'Rain') + ')');
    t.assert(valOf(all, 'Wind') === '2 km/h' && valOf(all, 'Rain') === '0%',
      'the un-narrowed live card still reads "now" for wind/rain');
  });

  await tester.group('Trip Status offers "Open full map" — the route in the READ-ONLY map canvas', async (t) => {
    // User request: a button on the Trip Status card that opens the map view in
    // VIEW ONLY mode. One seam does the opening (mapLeaflet.openReadOnlyLocationsMap
    // — the same call Favourites / Discovery make), so the panel owns no second
    // map opener, and the reader canvas is the one the viewer contract already
    // describes.
    const route = {
      id: 'sr-7', name: 'Sierra Loop',
      waypoints: [
        { name: 'Trailhead', lat: 40.0, lon: -3.0 },
        // A TAGGED place: the points handed to the viewer ride through with
        // their POI identity, or the viewer's POI tab comes up empty and this
        // place is drawn as an anonymous numbered stop (user report: "Map view
        // - view only, on the POI tab or mapview the pois are not shown").
        { name: 'Camp', lat: 40.2, lon: -3.2, pointType: 'shelter' },
        { name: 'Roadhead', lat: 40.4, lon: -3.4 },
      ],
    };
    function mountWithRoute(storageExtra, routeOverride, globals) {
      const sb = buildSandbox({
        storage: Object.assign({
          'td_shell_designer_draft': JSON.stringify({
            name: 'Sierra Loop', origin: 'Sierra', routeId: 'sr-7',
            startDate: '2026-04-10T06:00', durationDays: 2,
          }),
        }, storageExtra || {}),
      });
      sb.sandbox.window.RouteUiHelpers = {
        findSavedRoute: function (id) {
          if (String(id) !== 'sr-7') return null;
          const r = routeOverride === undefined ? route : routeOverride;
          return r ? JSON.parse(JSON.stringify(r)) : null;
        },
      };
      const calls = [];
      sb.sandbox.window.mapLeaflet = {
        openReadOnlyLocationsMap: function (pts, opts) { calls.push({ pts: pts, opts: opts }); return true; },
      };
      // The shared icon set, so the button's icon is the real inline SVG.
      sb.sandbox.window.UL_ICONS = { svgMap: '<svg class="ul-ico-svg" aria-hidden="true"></svg>' };
      if (globals) Object.assign(sb.sandbox.window, globals);
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, {});
      return { sb: sb, slot: slot, calls: calls };
    }

    const wired = mountWithRoute();
    t.assert(wired.slot._innerHTML.indexOf('data-atf-open-map="1"') !== -1,
      'the Trip Status card renders the Open full map button');
    t.assert(wired.slot._innerHTML.indexOf('atf-open-map-btn') !== -1
      && wired.slot._innerHTML.indexOf('ul-ico-svg') !== -1,
      'the control is a styled button (its own hit area) and draws the shared SVG icon, not a bare 🗺 glyph');
    // The button is the card's FOOT action (user request): it acts on the
    // trip, not on the head, so the head keeps only the title + the ▾ toggle
    // (which must stay last — it is the control that folds the card).
    const cardIdx = wired.slot._innerHTML.indexOf('data-atf-card="status"');
    const cardSlice = wired.slot._innerHTML.slice(cardIdx, cardIdx + 3000);
    t.assert(cardSlice.indexOf('atf-card-foot') !== -1
      && cardSlice.indexOf('atf-open-map-btn') > cardSlice.indexOf('atf-card-foot')
      && cardSlice.indexOf('atf-open-map-btn') > cardSlice.indexOf('atf-status-next')
      && cardSlice.indexOf('atf-open-map-btn') > cardSlice.indexOf('br-card-toggle'),
      'the button sits in the card footer, after the next-waypoint row');

    // Drive the REAL delegate: register the button, fire a click.
    const fired = [];
    const btn = {
      _attrs: {},
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      addEventListener(type, fn) { if (type === 'click') fired.push(fn); },
    };
    const driven = mountWithRoute();
    driven.slot._all['[data-atf-open-map]'] = [btn];
    driven.sb.sandbox.window.mountActiveTripFull(driven.slot, {});
    t.assert(fired.length === 1, 'the button is wired exactly once (one delegated handler)');
    fired[0]({ stopPropagation: function () {} });
    t.assert(driven.calls.length === 1, 'clicking it opens the map through the shared read-only seam');
    t.assert(driven.calls[0].opts && driven.calls[0].opts.readOnly === undefined
      && driven.calls[0].opts.routeId === 'sr-7',
      'it hands the route ID along (the viewer\u2019s ⋮ menu can then offer Plan a trip)');
    t.assert(driven.calls[0].pts.length === 3
      && driven.calls[0].pts[0].type === 'origin'
      && driven.calls[0].pts[1].type === 'waypt'
      && driven.calls[0].pts[2].type === 'dest',
      'the stops keep their ROUTE roles (⛳ / 📍 / 🏁 markers, not three anonymous pins)');
    t.assert(driven.calls[0].pts[1].pointType === 'shelter',
      'and a tagged place keeps its POI identity (the viewer lists it under POIs, not Stops)');
    // User request: the button opens the FULL modal panel, not the right rail.
    t.assert(driven.calls[0].opts.fullscreen === true,
      'the fallback path asks the map seam for the FULL panel (fullscreen: true)');

    // When the Active Trip view is mounted, its own opener is the canonical one
    // (route record + stop geocoding + the view-only full mount) — the widget
    // must delegate instead of opening its own copy.
    const delegated = [];
    const captured = [];
    const btn2 = {
      _attrs: {},
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      addEventListener(type, fn) { if (type === 'click') captured.push(fn); },
    };
    const delegatedRun = mountWithRoute({}, undefined, {
      globalOpenActiveTripMap: function () { delegated.push('seam'); },
      globalGetActiveTripRoute: function () { return { routeId: 'sr-7', waypoints: [{ lat: 40, lon: -3 }] }; },
    });
    delegatedRun.slot._all['[data-atf-open-map]'] = [btn2];
    delegatedRun.sb.sandbox.window.mountActiveTripFull(delegatedRun.slot, {});
    t.assert(captured.length === 1, 'the delegated run wires the button once');
    captured[0]({ stopPropagation: function () {} });
    t.assert(delegated.length === 1, 'with an Active Trip route, the canonical opener is used');
    t.assert(delegatedRun.calls.length === 0,
      'and the widget\'s own seam call is skipped (one opener, no double mount)');

    // Plugin off → no button (never link to a surface the plugin doesn't have).
    const off = mountWithRoute({ plugin_map: 'false' });
    t.assert(off.slot._innerHTML.indexOf('data-atf-open-map') === -1,
      'the In-App Map plugin off removes the button (and its tab)');

    // A route with fewer than two LOCATED stops is not a route: no button.
    const thin = mountWithRoute({}, { id: 'sr-7', name: 'Notes only', waypoints: [{ name: 'A', lat: 40.0, lon: -3.0 }, { name: 'B' }] });
    t.assert(thin.slot._innerHTML.indexOf('data-atf-open-map') === -1,
      'a stop with no coordinates does not count — two located stops are the floor');

    // One opener only: the status card never mounts a map of its own (the
    // panel does open other surfaces directly — journal, profile — so this
    // pins the MAP path, not mountPanel in general).
    t.assert(!/mountPanel\('map'/.test(mjsSrc) && !/openReadOnlyLocationsMap\(/.test(mjsSrc.split('_openAtfTripMap')[0]),
      'the card never mounts the map panel itself — the shared seam is the one opener');
  });

  await tester.group('Route & Stops: a static thumbnail of the route opens the full map', async (t) => {
    // User request: the Route & Stops tab shows the trip's shape as a picture,
    // and the picture is the door to the full map. The geometry comes from the
    // SHARED projection (RouteUiHelpers.projectRouteSvg), so the thumbnail
    // cannot draw a different route than the map it opens.
    const route = {
      id: 'sr-9', name: 'Coast Walk',
      waypoints: [
        { name: 'Start', lat: 43.0, lon: -9.0 },
        { name: 'Mid', lat: 43.2, lon: -8.8 },
        { name: 'End', lat: 43.4, lon: -8.6 },
      ],
    };
    const PROJ_OK = {
      pathD: 'M 14.00 106.00 L 160.00 60.00 L 306.00 14.00',
      start: { x: 14, y: 106 }, end: { x: 306, y: 14 }, dots: [], empty: false,
    };
    function mount(opts) {
      opts = opts || {};
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': JSON.stringify({
            name: 'Coast Walk', origin: 'Coast', routeId: 'sr-9',
            startDate: '2026-04-10T06:00', durationDays: 2,
          }),
        },
      });
      const projCalls = [];
      sb.sandbox.window.RouteUiHelpers = {
        findSavedRoute: function () {
          return opts.route === undefined ? JSON.parse(JSON.stringify(route)) : opts.route;
        },
        projectRouteSvg: function (pts, o) {
          projCalls.push({ pts: pts, opts: o });
          return opts.project === undefined ? PROJ_OK : opts.project;
        },
      };
      const calls = [];
      sb.sandbox.window.mapLeaflet = {
        openReadOnlyLocationsMap: function (pts, o) { calls.push({ pts: pts, opts: o }); return true; },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountActiveTripFull(slot, {});
      return { sb: sb, slot: slot, calls: calls, projCalls: projCalls };
    }

    const run = mount();
    const paneStart = run.slot._innerHTML.indexOf('id="atf-pane-route"');
    const pane = paneStart === -1 ? '' : run.slot._innerHTML.slice(paneStart);
    // The route pane IS the Trip Route panel now; "the Route & Stops pane renders the thumbnail door" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The pane's picture is the panel's map (RouteUiHelpers.routeLineLatLngs);
    // the canned-bezier guard lives in TripRouteFullWidget.tests.js now.
    t.assert(pane.indexOf('data-atf-route-panel') !== -1,
      'the route pane hosts the Trip Route panel instead of drawing its own picture');
    // The route pane IS the Trip Route panel now; "start and end are marked, so the shape reads as a route" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    // The route pane IS the Trip Route panel now; "every located stop is projected" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.


    // User report: "it shows just a straight line". A calculated route keeps
    // its LINE in routeFeature.geometry while its stops are only the two ends,
    // so projecting the stops drew a straight segment. The geometry is the
    // route; the stop list is a fallback for a chain with no calculated path.
    const routed = mount({ route: {
      id: 'sr-9', name: 'Coast Walk',
      waypoints: [{ name: 'Start', lat: 43.0, lon: -9.0 }, { name: 'End', lat: 43.4, lon: -8.6 }],
      routeFeature: { type: 'Feature', geometry: { type: 'LineString', coordinates: [
        [-9.0, 43.0], [-8.93, 43.12], [-8.86, 43.26], [-8.6, 43.4],
      ] } },
    } });
    // The route pane IS the Trip Route panel now; "the calculated polyline is projected, not the two stop pins" is pinned in TripRouteFullWidget.tests.js instead of asserting on markup this tab no longer renders.

    t.assert(routed.slot._innerHTML.indexOf('data-atf-route-panel') !== -1,
      'the routed trip hosts the same panel (one surface, mounted once)');

    // The pane's surface IS the panel: the tab mounts it with an id prefix (so
    // the inspector's own copy may coexist) and tears it down on leave — the
    // panel owns a Leaflet map, a 30s ticker and window listeners.
    t.assert(typeof run.slot.__atfActivateTab === 'function',
      'the side strip activates the route pane through the widget\u2019s own activator');
    t.assert(/mountTripRouteFull\(host, \{ embedded: true, idPrefix: 'atfrt-' \}\)/.test(mjsSrc)
      && /else _unmountAtfRoutePanel\(slotEl\);/.test(mjsSrc),
      'the route pane mounts the panel under its prefix and tears it down when the tab is left');

    // Drive the ONE opener: the thumbnail carries the same door attribute, so
    // `_wireAtfOpenMap` serves it with no second code path.
    const btn = {
      _attrs: {},
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      addEventListener(type, fn) { if (type === 'click') this.clicked = fn; },
    };
    const driven = mount();
    driven.slot._all['[data-atf-open-map]'] = [btn];
    driven.sb.sandbox.window.mountActiveTripFull(driven.slot, {});
    t.assert(typeof btn.clicked === 'function', 'the thumbnail is wired through the shared open-map delegate');
    btn.clicked({ stopPropagation: function () {} });
    t.assert(driven.calls.length === 1 && driven.calls[0].opts && driven.calls[0].opts.routeId === 'sr-9',
      'pressing it opens the full map for THIS route');

    // No usable geometry → no picture, and no door to an empty map.
    const one = mount({ route: { id: 'sr-9', name: 'One', waypoints: [{ name: 'A', lat: 43, lon: -9 }, { name: 'B' }] } });
    t.assert(one.slot._innerHTML.indexOf('data-atf-map-thumb') === -1,
      'a single located stop is not a route — no thumbnail');
    const none = mount({ route: { id: 'sr-9', name: 'None', waypoints: [{ name: 'A' }] } });
    t.assert(none.slot._innerHTML.indexOf('data-atf-map-thumb') === -1,
      'no coordinates → no thumbnail');
    const empty = mount({ project: { pathD: '', start: null, end: null, dots: [], empty: true } });
    t.assert(empty.slot._innerHTML.indexOf('data-atf-map-thumb') === -1,
      'an empty projection is not advertised as a map');
  });

  await tester.group('Active Trip head: an unnamed trip names the stop it is heading to', (t) => {
    // User report: the head read "🏁 Finish" while the card's own row said
    // "0 of 2 waypoints logged — check in at Start". A trip with no name fell
    // back to `draft.destination` for the title, so the END of the route was
    // presented as the place the user is at.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Start', destination: 'Finish',
          startDate: '2026-04-10T06:00', durationHours: 9,
        }),
      },
    });
    sb.sandbox.window.RouteUiHelpers = {
      findSavedRoute: function () { return null; },
      resolveActiveRoute: function () {
        return {
          waypoints: [
            { name: 'Start', lat: 40.0, lon: -3.0 },
            { name: 'Finish', lat: 40.4, lon: -3.4 },
          ],
          routeFeature: null,
        };
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;
    const title = (html.match(/class="atf-title">[\s\S]*?<\/div>/) || [''])[0];
    t.assert(title.indexOf('>Start<') !== -1,
      'the head names the first unlogged stop (got ' + title + ')');
    t.assert(title.indexOf('>Finish<') === -1, 'not the route\u2019s destination');
    t.assert(title.indexOf('\uD83D\uDEA9') !== -1 && title.indexOf('\uD83C\uDFC1') === -1,
      'and it wears the start flag, not the finish flag');
  });

  await tester.group('gear pane: a row shows the ITEM\'s icon, never a generic one', (t) => {
    // User request: "make sure we use the right icons not just generic ones for
    // the items". The pane had no icon resolver at all — the dead-weight
    // injection stamped a 🎒 in front of every packed row, so a parka, a tent, a
    // filter and a stove all claimed to be backpacks.
    //
    // The visual is the pack's ONE resolver, `_itemVisual`: a stored photo
    // first, then the item's own emoji, then a keyword thumb on the name, then
    // the category glyph. That is the same call the Gear Pack card, the Packed
    // Items Summary and the optimizer's cells make, so one item cannot wear two
    // pictures in two places.
    const sb = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Down Parka', category: 'Clothing', weight: 450 },
          { name: 'Osprey Kestrel 38', category: 'Backpack', weight: 890, photo: 'https://cdn.example.com/pack.jpg' },
        ]),
        td_gear_checklist: JSON.stringify({ 'Down Parka': true, 'Osprey Kestrel 38': true }),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;

    t.assert(/<span class="atf-gear-ico" aria-hidden="true">/.test(html),
      'each row carries its own icon box, marked decorative beside the visible name');
    t.assert(/atf-gear-ico[^>]*>\s*<img class="atf-gear-thumb" src="https:\/\/cdn\.example\.com\/pack\.jpg"/.test(html),
      "an item with a stored photo draws the PHOTO (the resolver's first choice)");
    t.assert(/data-visual-fallback="[^"]+" alt=""/.test(html),
      'and the glyph rides along as the fallback for a photo that 404s');
    t.assert(html.indexOf('>🎒</span>') === -1,
      'no row is stamped with the generic 🎒 any more');
    t.assert(html.indexOf('data-visual-fallback') !== -1
      && /addEventListener\('error',[\s\S]{0,400}data-visual-fallback/.test(mjsSrc.slice(mjsSrc.indexOf("// A closet photo can 404"))),
      'a dead photo falls back to the item\'s own glyph (the same seam the Gear Pack card binds)');

    // The resolver is imported, not re-derived: a private copy is how a surface
    // ends up with its own idea of what a "tent" looks like.
    t.assert(/import \{[^}]*_itemVisual[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'the pane asks GearPackCore for the visual');
    t.assert(mjsSrc.indexOf("'🎒'") === -1,
      'and hardcodes no glyph of its own');
    // Marking an item dead DIMS its icon; it does not replace it with a warning
    // sign, because a row that stops being a parka the moment you did not need
    // it is a row that lies about what is in the bag.
    const inject = mjsSrc.slice(mjsSrc.indexOf('var usedAtPaint'), mjsSrc.indexOf('// Active state: dead weight toggles wiring'));
    t.assert(/classList\.toggle\('is-unused'/.test(inject)
      && !/icon\.textContent\s*=/.test(inject),
      'the injection dims the item\'s icon rather than overwriting its glyph');
    const handler = mjsSrc.slice(mjsSrc.indexOf('var rowItem = btn.closest'));
    t.assert(/classList\.toggle\('is-unused'/.test(handler) && !/iconSpan\.textContent\s*=/.test(handler),
      'and so does the click handler');
    t.assert(/\.atf-gear-ico\.is-unused \{ opacity:0\.45; \}/.test(mjsSrc)
      && /\.atf-gear-ico img, \.atf-gear-ico \.atf-gear-thumb \{[^}]*width:18px/.test(mjsSrc),
      'the icon box is sized for both shapes the resolver returns — glyph and photo');
    // …and it FITS ITS CONTENT: `flex:0 0 18px` is what keeps the glyph at its
    // own width inside a `space-between` row.
    t.assert(/\.atf-gear-ico \{[^}]*flex:0 0 18px/.test(mjsSrc),
      'the icon is sized to its content, so it cannot stretch into the row');
    // The NAME is addressed by its own class, not by `div > span` — the row is
    // itself a div, so that selector matched the ICON first and put a glyph on
    // a `flex:1` text rule (which is why the icon grew and the name never
    // changed colour).
    t.assert(/\.atf-gear-item-name \{[^}]*text-overflow:ellipsis/.test(mjsSrc),
      'the name has its own class and ellipsises when it is long');
    t.assert(/row\.querySelector\('\.atf-gear-item-name'\)/.test(inject),
      'the injection reaches the name by that class, so it cannot land on the icon');
    t.assert(!/querySelector\('div > span'\)/.test(mjsSrc),
      'no `div > span` selector remains anywhere in this pane');
    t.assert(!/className = 'atf-gear-name'/.test(mjsSrc) && !/span\.atf-gear-name/.test(mjsSrc),
      '…and the old name class is not written onto anything');
  });

  await tester.group('gear pane: a long packed list SCROLLS rather than clipping its tail', (t) => {
    // The pane's list has always declared `overflow-y:auto` inside a
    // height-capped flex column, so it LOOKED scrollable and was not. Its
    // children are the category groups, which clip their own rounded corners
    // with `overflow:hidden` — and as default flex items they SHRANK to the
    // space left over, clipping their rows instead of overflowing the list.
    //
    // Measured in Chromium with 15 packed rows: the list reported
    // `scrollHeight === clientHeight` (258 = 258, so no scrollbar existed to
    // reach) while rows 8-15 were simply not on screen. A long pack lost its
    // tail with nothing to scroll — and the tail is where the used/unused
    // controls live.
    // …and the fix is not a scroll: it is NO CAP. The pane (`.atf-body`, which
    // already carries `overflow-y:auto`) is the one scroll owner; this card is
    // as tall as its rows. A cap plus an inner `overflow-y:auto` is two scroll
    // surfaces stacked inside a scroll the user is already holding, and the
    // clipped tail is what the inner one was pretending to solve.
    t.assert(!/\.atf-gear-v2 \{[^}]*max-height/.test(mjsSrc),
      'the card has no height cap, so its height is its content\'s');
    t.assert(!/\.atf-gear-v2 \{[^}]*overflow:hidden/.test(mjsSrc),
      'and nothing clips it');
    t.assert(/\.atf-gear-v2 \.gp2-list \{[^}]*display:flex/.test(mjsSrc)
      && !/\.atf-gear-v2 \.gp2-list \{[^}]*overflow/.test(mjsSrc),
      'the packed list does not scroll — the pane scrolls');
    t.assert(/\.atf-gear-v2 \.gp2-list > \* \{ flex:0 0 auto; \}/.test(mjsSrc),
      'and its groups keep their natural height — the shrink was what clipped the tail');
    t.assert(/\.atf-body \{[^}]*overflow-y:auto/.test(mjsSrc),
      'the ONE scroll owner is the pane body');
    // The row badges are classes: the weight variant used to be emitted as
    // `style="atf-gear-wt"` — a class name inside the style attribute, so it
    // rendered unstyled and the padding rule never applied.
    t.assert(!/pgiBadgeStyle/.test(mjsSrc) && /pgiBadgeCls/.test(mjsSrc),
      'no row badge is an interpolated CSS string any more');
    t.assert(!/<span style="\" \+ pgiBadge/.test(mjsSrc) && /<span class="' \+ pgiBadgeCls/.test(mjsSrc),
      '…the weight variant included: the markup proves which one it is');
    ['atf-gear-wt', 'atf-badge-req', 'atf-badge-auto', 'atf-badge-worn', 'atf-badge-cons'].forEach(function (cls) {
      t.assert(new RegExp('\\.' + cls + ' \\{').test(mjsSrc),
        cls + ' is a real rule in the stylesheet');
    });
  });

  await tester.group('gear pane: a packed GHOST row is listed, so it can be marked used / unused', (t) => {
    // USER REPORT (the Active Trip full card, Gear tab): the pane said
    // "15 / 15 items packed · 0 g" directly above "No items packed yet", every
    // weight tile read 0 g, and the Dead Weight Audit offered NO control —
    // because the used/unused toggle is injected only into rows whose checkbox
    // is checked, and NO ROW rendered. The audit was unreachable on exactly the
    // trip it exists for.
    //
    // The rows resolve against a CLOSET-shaped universe (`lastApiResult` ∪
    // draft ∪ owned closet). A ghost — a recommendation the user packed without
    // ever creating the item in the closet — is a checklist row the closet
    // cannot answer for, so it resolved to nothing. The fixture below is
    // exactly that: a closet that shares NO name with the three packed rows.
    const sb = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Rain Shell', category: 'Clothing', weight: 320 },
          { name: 'Tent', category: 'Shelter', weight: 1800 },
        ]),
        td_gear_checklist: JSON.stringify({ 'Down Parka': true, 'Water Filter': true }),
        td_gear_packed_missing: JSON.stringify({
          'Down Parka': { cat: 'Clothing', sub: 'Insulation', wt: 450, weightType: 'carry', must: true },
          'Water Filter': { cat: 'Essentials', wt: 90, weightType: 'carry' },
        }),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('gp2-empty') === -1,
      'THE REPORT: the pane no longer claims "No items packed yet" over a full pack');
    const rowsOf = (h) => h.split('<div class="atf-gear-item"').slice(1);
    const rows = rowsOf(html);
    const packedRows = rows.filter((r) => r.indexOf('atf-gear-chk checked') !== -1);
    t.assert(rows.length > 0 && packedRows.length === rows.length,
      'every listed row is a packed row, checked — which is what the toggle injection keys on ('
        + packedRows.length + '/' + rows.length + ')');
    t.assert(html.indexOf('>Down Parka<') !== -1 && html.indexOf('>Water Filter<') !== -1,
      'both ghost rows are listed by name');
    // A ghost row carries its REAL weight: `_mergeGhostRows` builds the same row
    // the Gear Pack card builds, so the tiles stop reading 0 g over a full pack.
    t.assert(/id="atf-g-tot">540 g</.test(html),
      'the weight tiles accumulate the ghosts\' own weights (got: '
        + (html.match(/id="atf-g-tot">[^<]*/) || ['none'])[0] + ')');
    // …and marking one unused moves the canonical audit, which is the whole
    // point of the control the user could not reach.
    t.assert(/id="atf-dw-status">0 g · No dead weight</.test(html),
      'nothing is marked unused yet, and the audit says so');
    t.assert(html.indexOf('id="atf-g-dead"') === -1,
      'and the dead-weight tile stays out of the way until something is marked');
    // The seam is the owner's merge, not a private copy of the ghost store.
    t.assert(/import \{[^}]*_mergeGhostRows[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'the pane merges ghost rows through GearPackCore\'s own helper');
    const clFn = mjsSrc.slice(mjsSrc.indexOf('function _getGearPackChecklist'),
      mjsSrc.indexOf('function _readChecklist'));
    t.assert(clFn.indexOf("_mergeGhostRows(all)") !== -1
      && clFn.indexOf("'td_gear_packed_missing'") === -1,
      '…and still never opens the ghost store itself (AGENTS.md §4.3)');

    // The control itself: the injection runs on the rows this pane rendered, and
    // the flip it performs is the canonical used-state transition. Driven
    // through a stub button the way the pane's own delegated wiring sees it.
    const btnCls = new Set(['used']);
    const btn = {
      _name: 'Down Parka', textContent: '✓ used', title: '', _attrs: {},
      classList: {
        toggle(c, on) { if (on) btnCls.add(c); else btnCls.delete(c); },
        contains(c) { return btnCls.has(c); },
      },
      getAttribute(k) { return k === 'data-atf-dw-name' ? this._name : (this._attrs[k] || ''); },
      setAttribute(k, v) { this._attrs[k] = v; },
      addEventListener(type, fn) { this._h = this._h || {}; this._h[type] = fn; },
      closest() { return null; },
    };
    slot._all['[data-atf-dw-toggle]'] = [btn];
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    t.assert(!!btn._h && !!btn._h.click, 'the dead-weight toggle is wired on the active pane');
    btn._h.click({ stopPropagation() {} });
    const used = JSON.parse(sb.storage['td_gear_used_state']);
    t.assert(used['Down Parka'] === false,
      'marking a ghost unused writes the canonical used-state map (got ' + JSON.stringify(used) + ')');
    t.assert(btn.textContent === '✗ unused' && btnCls.has('unused')
      && btn.getAttribute('aria-pressed') === 'true',
      'and the control repaints from the seam\'s answer, announcing its state');

    // THE PAINT IS NOT A BLANK SLATE. A row already marked unused came back
    // stamped "✓ used" / unpressed until tapped, so the row contradicted the
    // audit hero above it on load — and the control wore `.atf-dw-btn`, a class
    // no rule in the widget's stylesheet matches, so it rendered unstyled.
    const sb2 = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([{ name: 'Down Parka', category: 'Clothing', weight: 450 }]),
        td_gear_checklist: JSON.stringify({ 'Down Parka': true }),
        td_gear_used_state: JSON.stringify({ 'Down Parka': false }),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    // The injection creates its own button; capture what it stamped by letting
    // the pane build against a document whose createElement records the calls.
    const created = [];
    sb2.sandbox.document.createElement = function (tag) {
      const el = { tagName: String(tag).toUpperCase(), _cls: '', textContent: '', _attrs: {}, children: [],
        set className(v) { this._cls = v; }, get className() { return this._cls; },
        setAttribute(k, v) { this._attrs[k] = v; }, getAttribute(k) { return this._attrs[k] == null ? '' : this._attrs[k]; },
        appendChild(c) { this.children.push(c); }, insertBefore(c) { this.children.unshift(c); },
        classList: { toggle() {}, contains() { return false; }, add() {}, remove() {} } };
      created.push(el);
      return el;
    };
    // The pane asks the SLOT for rows, so the packed row has to answer with a
    // checked checkbox and its name.
    const packedRow = {
      _attrs: { 'data-name': 'Down Parka' },
      getAttribute(k) { return this._attrs[k] || ''; },
      querySelector(sel) {
        if (sel === '.atf-gear-chk') return { classList: { contains: (c) => c === 'checked' } };
        if (sel === 'div > span') return { className: '', style: {} };
        return null;
      },
      appendChild() {}, insertBefore() {}, addEventListener() {},
    };
    slot2._all['.atf-gear-item'] = [packedRow];
    slot2._all['[data-atf-dw-toggle]'] = [];
    sb2.sandbox.window.mountActiveTripFull(slot2, { state: 'active' });
    const toggleEl = created.filter((e) => e.tagName === 'BUTTON')[0];
    t.assert(!!toggleEl,
      'the pane creates the toggle on the packed row');
    t.assert(/atf-dw-toggle/.test(toggleEl.className) && toggleEl.className.indexOf('unused') !== -1,
      'it wears the class the stylesheet owns AND the state the map already holds (got "'
        + toggleEl.className + '")');
    t.assert(toggleEl.textContent === '✗ unused'
      && toggleEl.getAttribute('aria-pressed') === 'true'
      && /currently marked unused/.test(toggleEl.getAttribute('aria-label')),
      'a row already marked unused paints as unused, pressed, and says so (got "'
        + toggleEl.textContent + '", pressed=' + toggleEl.getAttribute('aria-pressed') + ')');
    t.assert(/id="atf-g-dead">450 g</.test(slot2._innerHTML),
      'and the audit hero above it already agrees (got: '
        + (slot2._innerHTML.match(/id="atf-g-dead">[^<]*/) || ['no dead-weight tile'])[0] + ')');
    // The 44px touch floor is not optional on the one control the audit offers.
    t.assert(/@media \(max-width:720px\),\(pointer:coarse\)\{\.atf-dw-toggle\{min-height:44px/.test(mjsSrc),
      'the toggle reaches the 44px touch floor on a coarse pointer');
  });

  await tester.group('gear pane: per-item packed flags come from the owner too, not a private re-read', (t) => {
    // REGRESSION (one seam, per-item half). The COUNT was moved to
    // window.gearPackChecklistProgress long ago, but each ROW's `packed` flag
    // still came from a private normalized re-read of td_gear_checklist inside
    // _getGearPackChecklist. Two statements of one fact, which disagreed in the
    // field: the pane printed `100% · 16 / 16 items packed` over a list reading
    // "No items packed yet", every weight tile showed 0 g, and the Dead Weight
    // Audit said "0 g · No dead weight" while offering NO control — the used/
    // unused toggle is injected only into rows whose checkbox is checked. The
    // audit was unreachable on exactly the trip it exists for.
    //
    // The stub below makes the two sources disagree on purpose (pair says 3/3,
    // the checklist key space holds none of them). If the pane still derives its
    // own flags it prints 0 g and an empty list; asking the owner, it agrees.
    const sb = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        ]),
        td_gear_checklist: JSON.stringify({ Tent: true, 'Puffy Jacket': true }),
        td_gear_used_state: JSON.stringify({ 'Puffy Jacket': false }),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    Object.assign(sb.sandbox.window, {
      gearPackChecklistProgress: function () { return { packed: 2, total: 2, pct: 100 }; },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;

    // 1800 + 450 g, stated in the app's own kg form. The property is "non-zero",
    // not a magic number — the exact rendering unit is _fmtWt's business.
    const totCell = (html.match(/id="atf-g-tot">([^<]*)/) || [])[1] || '';
    t.assert(/[1-9]/.test(totCell),
      'weight tiles accumulate over the OWNER\'s packed rows (got "' + totCell + '")');
    t.assert(html.indexOf('gp2-empty') === -1,
      'the pane does not claim "No items packed yet" while stating a full pack');
    t.assert(html.indexOf('450 g (1 unused)') !== -1,
      'the Dead Weight Audit finds the marked-unused item (got '
      + (html.match(/id="atf-dw-status">[^<]*/) || ['none'])[0] + ')');
    t.assert(html.indexOf('has-dead') !== -1,
      'the audit block carries the dead-weight tone class');

    // The seam is the owner, imported — not a localStorage re-read. A private
    // copy could answer the same thing today and drift tomorrow.
    t.assert(/import \{[^}]*gearPackPackedKeySet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      "the pane imports the owner's per-item packed seam");
    const checklistFn = (mjsSrc.slice(mjsSrc.indexOf('function _getGearPackChecklist'))
      .slice(0, mjsSrc.slice(mjsSrc.indexOf('function _getGearPackChecklist')).indexOf('var i = 0;')));
    t.assert(checklistFn.indexOf("getItem('td_gear_checklist')") === -1,
      "…and no longer opens td_gear_checklist itself (the key GearPackCore owns, AGENTS.md §4.3)");
  });

  await tester.group('gear pane: the stated pack pair is the canonical checklist pair', (t) => {
    // REGRESSION (one seam): the Active pane stated THIS list's fraction —
    // "x / y items packed for this trip" over plan → draft → closet. During an
    // Active Trip the plan cache is nulled, so a 3-item closet read as the
    // pack's total while the Gear Pack card beside it stated the checklist's.
    // The pair now comes from the ONE seam (window.gearPackChecklistProgress),
    // the same read the card, the rail badge and the Gear Weight card use.
    const sb = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
          { name: 'Stove + Pot', category: 'Cook', weight: 320 },
        ]),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    let pair = { packed: 2, total: 9, pct: 22 };
    // Sandbox stub via Object.assign: the repo's window-namespace gate counts
    // literal `window.X =` writes, and a test sandbox stub is not a product
    // global.
    Object.assign(sb.sandbox.window, { gearPackChecklistProgress: function () { return pair; } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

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
    function makeRow(name, wt, checked) {
      const handlers = {};
      return {
        _handlers: handlers,
        _attrs: { 'data-name': name, 'data-weight': String(wt), 'data-type': 'base' },
        _chk: makeChk(checked),
        firstChild: null,
        addEventListener(ty, fn) { handlers[ty] = fn; },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        querySelector(sel) { return sel === '.atf-gear-chk' ? this._chk : null; },
        // The active pane decorates each PACKED row with a dead-weight toggle.
        insertBefore() {},
        appendChild() {},
      };
    }
    const rows = [makeRow('Tent', 1800, true), makeRow('Puffy Jacket', 450, false), makeRow('Stove + Pot', 320, false)];
    const statusEl = { textContent: '' };
    const slot = buildMockSlot();
    slot._els['#atf-gear-pack-status'] = statusEl;
    slot._els['#atf-gear-prog-fill'] = { style: {} };
    slot._els['#atf-p-gear-val'] = { textContent: '' };
    slot._all['.atf-gear-item'] = rows;
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });

    t.assert(slot._innerHTML.indexOf('2 / 9 items') !== -1,
      'the pane states the canonical pair, never the closet-sized list');
    t.assert(slot._innerHTML.indexOf('0 / 3 items') === -1,
      'and never the 3-item closet it drew its rows from');

    // The compact card's Go/No-Go Gear pillar reads the same seam (the full
    // panel's gear tab states the pair itself, above). The pillar renders only
    // while the trip is not live, so this mount is the pre-trail shape.
    const compactSlot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(compactSlot, { compact: true, state: 'pre-deploy' });
    t.assert(compactSlot._innerHTML.indexOf('22% Pkd') !== -1,
      'the compact Gear pillar states the same percentage');
    t.assert(compactSlot._innerHTML.indexOf('0% Pkd') === -1,
      'and never a tally of its own');

    // A live tick re-reads the seam — the DOM walk above owns the WEIGHTS only.
    pair = { packed: 3, total: 9, pct: 33 };
    rows[1]._handlers.click();
    t.assert(statusEl.textContent === '33% Packed (3/9)',
      'after a tick the pane re-states the seam (got "' + statusEl.textContent + '")');

    // No seam (a pre-boot page): fail soft to the pane's own list numbers.
    const sbLocal = buildSandbox({
      storage: {
        td_gear_closet: JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1800 }]),
        td_active_trip_confirm_state: JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'active' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbLocal.sandbox);
    const slotLocal = buildMockSlot();
    sbLocal.sandbox.window.mountActiveTripFull(slotLocal, { state: 'active' });
    t.assert(slotLocal._innerHTML.indexOf('0 / 1 items') !== -1,
      'without the seam the pane keeps its own list pair (0 / 1 items)');
  });

  // The Conditions head gained a forecast refresh: fetch this trip's weather
  // from the internet. Two properties matter and neither is the button itself.
  //
  // 1. VISIBILITY asks the canonical availability question. A keyless install is
  //    DEMO data, so there is nothing to fetch from the internet — offering a
  //    refresh there is a control that cannot do what it says (measured in the
  //    served app: with no key the button is absent; with a key the predicate
  //    answers true).
  // 2. The click FORCES the shared fetch. `tdFetchRealForecast` throttles a
  //    repeat fetch for the same place unless forced, so a refresh that did not
  //    force would answer from the previous payload — the original "refresh
  //    served cache" report.
  await tester.group('Conditions head: the forecast refresh is gated and forces the fetch', (t) => {
    const src = mjsSrc;
    const strip = (s2) => s2.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

    t.assert(/function _atfCondRefreshAvailable/.test(src), 'the availability gate exists');
    t.assert(/window\.tdForecastRefreshAvailable/.test(src),
      'the gate asks the DESIGNER\'s canonical predicate instead of re-deriving it');
    t.assert(!/PluginKeyAvailability/.test(strip(src.slice(src.indexOf('function _atfCondRefreshAvailable'), src.indexOf('function _atfConditionsCardHtml')))),
      'the gate adds no second key/demo check of its own');

    t.assert(/function _atfCondRefreshHtml/.test(src), 'the control is rendered by its own seam');
    // The gate must be ASKED by the render path, not merely exist — a gate that
    // is defined and never consulted offers the control on a keyless install,
    // where there is no internet forecast to fetch.
    const render = strip(src.slice(src.indexOf('function _atfCondRefreshHtml'), src.indexOf('function _atfConditionsCardHtml')));
    t.assert(/_atfCondRefreshAvailable\(draft\)/.test(render),
      'the render path asks the gate before emitting the control');
    // The card HEAD that hosted this control belonged to the retired composer
    // (user request: the Active Trip conditions card is gone). The seams stay
    // for the surfaces that still mount them; the dead markup must not return.
    const retiredComposer = src.slice(src.indexOf('function _atfConditionsCardHtml'),
      src.indexOf('function _atfDeployOrReview'));
    t.assert(retiredComposer !== ''
      && retiredComposer.indexOf('atf-cond-head-right') === -1
      && retiredComposer.indexOf('atf-cond-now') === -1,
      'the retired conditions composer no longer emits its head or its readings');

    // User request: "the refresh button needs to look like a refresh icon".
    // The cloud it wore said WEATHER in a control that re-FETCHES, and
    // duplicated the card title's own cloud chip two spans to its left.
    const refreshSeam = strip(src.slice(src.indexOf('function _atfCondRefreshHtml'), src.indexOf('function _atfCondOpenForecastHtml')));
    t.assert(/_atfIcon\('svgRefresh'/.test(refreshSeam),
      'the glyph is the registry\'s REFRESH mark (UL_ICONS.svgRefresh) — the same one the designer\'s env head wears');
    t.assert(refreshSeam.indexOf('\u26C5') === -1,
      'and no cloud stands in for the action any more (the refresh seam is weather-free)');
    t.assert(/widget\.forecastFull\.refresh/.test(src),
      'label + title reuse the existing bilingual key (no hardcoded English)');

    // User request: a SECOND head control that opens the Weather full widget.
    const openSeam = strip(src.slice(src.indexOf('function _atfCondOpenForecastHtml'), src.indexOf('function _atfConditionsCardHtml')));
    // The open-forecast button wears `⛶` in the SHARED `.wam-expand-ico`
    // wrapper — the same markup the widget header's expand button prints. It
    // says "leave this card for the full surface"; the card's own marks (⛅ title
    // chip, 📈 recap) say what the card is about. One spelling of "full screen"
    // in the app.
    t.assert(/class="wam-expand-ico">⛶</.test(openSeam),
      'the open-forecast button prints ⛶ inside the shared .wam-expand-ico span');
    t.assert(/_atfIcon\('svgForecast'/.test(openSeam) === false,
      'and does not reach the registry for it any more');
    t.assert(openSeam.indexOf('\u26C5') === -1,
      'the two head controls stay visually distinct (no cloud reused as the forecast mark)');
    // …and the shared owner is the thing it copies, asserted rather than assumed.
    const wamSrc = fs.readFileSync(path.join(__dirname, 'WidgetActionMenu.mjs'), 'utf8');
    // The owner builds that span inside a single-quoted JS string, so its quotes
    // are escaped in the SOURCE (`aria-hidden=\"true\"`). The match tolerates
    // both spellings rather than asserting on one escaping style.
    t.assert(/wam-expand-ico(?:\\")?">⛶</.test(wamSrc),
      'the widget header\'s own expand button prints the same ⛶ / .wam-expand-ico pair');
    t.assert(/_atfCondRefreshAvailable\(draft\)/.test(openSeam) === false,
      'opening the panel is always meaningful — it is NOT gated on the can-we-fetch predicate');
    t.assert(/globalOpenWidgetFullPanel\('Forecast'\)/.test(openSeam),
      'the click opens the Forecast full widget through the shell seam');
    t.assert(/globalRightInspector/.test(openSeam) && /mountForecastFull/.test(openSeam),
      'with the inspector adapter as the fallback (the shape ForecastWidget\'s own card tap uses)');
    t.assert(src.indexOf('data-atf-cond-open') !== -1,
      'the open-forecast seam survives the retired composer');
    t.assert(/widget\.activeTrip\.conditions\.openForecast/.test(src),
      'its label is a dictionary key, never hardcoded English');

    const wire = strip(src.slice(src.indexOf('function _wireAtfCondHeadTools'), src.indexOf('function _wireAtfCardToggles')));
    t.assert(/data-atf-cond-open/.test(wire) && /_atfOpenForecastPanel\(\)/.test(wire),
      'the head wiring pass covers the open-forecast button too (ONE pass, no control left deaf)');
    t.assert(/tdFetchRealForecast\(null,\s*st,\s*true\)/.test(wire),
      'the click calls the SHARED fetch with forceRefresh=true');
    t.assert(!/tdFetchRealForecast\(null,\s*st\s*\)/.test(wire),
      'never without the force flag (that is the throttle the report was about)');
    t.assert(/__tdForecastError/.test(wire), 'a click always reports its outcome');
    t.assert(/stopPropagation/.test(wire),
      'the click stops the card\'s own activation — the button is NESTED in a role="button" card');
    t.assert(/data-busy/.test(wire), 'the control shows an in-flight state that is always released');

    // Wired on mount AND after the late-weather re-render, which replaces the
    // slot's innerHTML — a fresh button with no listener is how the day pills and
    // both collapse controls already bit us.
    t.assert((src.match(/_wireAtfCondHeadTools\(/g) || []).length >= 3,
      'wired on mount, from the toggle pass, and after the late-weather re-render');

    // Every new user-facing string must exist in BOTH locales.
    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    for (const k of ['widget.activeTrip.conditions.refreshed',
      'widget.activeTrip.conditions.refreshFailed',
      'widget.activeTrip.conditions.refreshUnavailable',
      'widget.activeTrip.conditions.openForecast']) {
      const en = dict.indexOf("'" + k + "': '");
      const es = dict.indexOf("'" + k + "': '", en + 1);
      t.assert(en !== -1, k + ' has an entry');
      t.assert(es !== -1, k + ' has a SECOND entry (the es block)');
    }
  });

  // User request: the head's new forecast button must actually OPEN the
  // Forecast full widget — a control that names a destination and does nothing
  // is the defect class this file already guards for the refresh. Driven through
  // the real wiring pass, with the button registered on the slot mock the same
  // way the status card's Open-full-map test drives its delegated control.
  await tester.group('Conditions head: the forecast button opens the Forecast full widget', (t) => {
    const sb = buildSandbox({
      storage: {
        td_shell_designer_draft: JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 2,
          startDate: new Date(Date.now() + 86400000).toISOString(),
        }),
      },
    });
    const opens = [];
    sb.sandbox.window.globalOpenWidgetFullPanel = function (name) { opens.push(name); return true; };
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return { current: { temp: 12, condition: 'Clear', rain: 0, wind: 9 }, days: [] };
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    const btn = {
      _handlers: {},
      addEventListener: function (type, fn) { this._handlers[type] = fn; },
      fire: function (type) {
        if (this._handlers[type]) this._handlers[type]({ stopPropagation: function () {}, preventDefault: function () {} });
      },
    };
    slot._all['[data-atf-cond-open]'] = [btn];
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });

    t.assert(slot._innerHTML.indexOf('data-atf-cond-open="1"') !== -1,
      'the Conditions head ships the open-forecast button');
    t.assert(slot._innerHTML.indexOf('Open full forecast') !== -1,
      'and it carries its accessible name + tooltip');
    btn.fire('click');
    t.assert(opens.length === 1 && opens[0] === 'Forecast',
      'one click opens the Forecast full widget through the shell seam (got: ' + JSON.stringify(opens) + ')');

    // The FALLBACK is product code too: a shell that never published
    // `globalOpenWidgetFullPanel` must still get the panel, through the same
    // right-inspector adapter ForecastWidget's own card tap registers.
    const fb = buildSandbox({
      storage: {
        td_shell_designer_draft: JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike', durationDays: 2,
          startDate: new Date(Date.now() + 86400000).toISOString(),
        }),
      },
    });
    const mounted = [];
    const panels = {};
    fb.sandbox.window.globalRightInspector = {
      getPanel: function (id) { return panels[id] || null; },
      registerPanel: function (id, panel) { panels[id] = panel; },
      mountPanel: function (id) { mounted.push(id); },
    };
    let forecastMounts = 0;
    fb.sandbox.window.mountForecastFull = function () { forecastMounts += 1; };
    fb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 12, condition: 'Clear', rain: 0, wind: 9 }, days: [] }; },
    };
    vm.runInContext(stripEsm(mjsSrc), fb.sandbox);
    const fbSlot = buildMockSlot();
    const fbBtn = {
      _handlers: {},
      addEventListener: function (type, fn) { this._handlers[type] = fn; },
      fire: function (type) {
        if (this._handlers[type]) this._handlers[type]({ stopPropagation: function () {}, preventDefault: function () {} });
      },
    };
    fbSlot._all['[data-atf-cond-open]'] = [fbBtn];
    fb.sandbox.window.mountActiveTripFull(fbSlot, { state: 'active' });
    fbBtn.fire('click');
    t.assert(mounted.length === 1 && mounted[0] === 'ForecastFull',
      'without the shell seam the click mounts ForecastFull in the right inspector (got: ' + JSON.stringify(mounted) + ')');
    t.assert(typeof panels.ForecastFull === 'object' && typeof panels.ForecastFull.mount === 'function',
      'and it registers the inspector adapter once (mount delegates to mountForecastFull)');
    panels.ForecastFull.mount({});
    t.assert(forecastMounts === 1, 'the registered adapter mounts the real Forecast full widget');
  });

  // A payload that never arrived is a STATE. Both AT conditions renderers used
  // to `return ''` on a null payload, which left the section EMPTY rather than
  // absent-looking-by-design: measured on the served app, `[data-atf-cond-slot]`
  // went to 0 characters and `data-atf-card="conditions"` disappeared entirely
  // whenever the live fetch had not landed (or failed) — i.e. exactly when the
  // user had configured a weather key and was waiting for it.
  await tester.group('Conditions: a missing payload renders a state, not nothing', (t) => {
    const strip = (s2) => s2.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
    t.assert(!/if \(!wData \|\| typeof wData !== 'object'\) return '';/.test(mjsSrc),
      'no renderer returns an empty string for a missing payload');
    const card = strip(mjsSrc.slice(mjsSrc.indexOf('function _atfConditionsCardHtml')));
    t.assert(/widget\.activeTrip\.conditions\.unavailable/.test(card),
      'the card states that conditions are unavailable');
    t.assert(/widget\.activeTrip\.conditions\.loading/.test(card),
      'and distinguishes a fetch in flight from one that settled with nothing');
    t.assert(/data-atf-card="conditions"/.test(card.slice(0, 2600)),
      'the empty state still emits the card + its head, so the section is present');
    t.assert(/_atfCondRefreshHtml\(draft\)/.test(card.slice(0, 2600)),
      'and carries the ↻, so the empty state is also the way back');
    t.assert(/widget\.activeTrip\.conditions\.unavailableHint/.test(card),
      'the hint names what to check (connection / API key)');

    // Both new strings need both locales.
    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    for (const k of ['widget.activeTrip.conditions.loading',
      'widget.activeTrip.conditions.unavailable',
      'widget.activeTrip.conditions.unavailableHint']) {
      const en = dict.indexOf("'" + k + "': '");
      t.assert(en !== -1, k + ' has an entry');
      t.assert(dict.indexOf("'" + k + "': '", en + 1) !== -1, k + ' has a SECOND entry (the es block)');
    }
  });

  // Three fixes from the reported markup. The pane ORDER one is pinned as a
  // source assertion on purpose: the companion card only renders when the
  // tripDialer plugin + its bridge are present, so a DOM-order assertion would
  // pass vacuously on any page where it is absent — which is exactly the shape
  // of bug this repo keeps hitting.
  await tester.group('AT pane: companion card above Conditions; detail collapsed by default', (t) => {
    const iComp = mjsSrc.indexOf("'<div class=\"atf-companion-host\">'");
    const iCond = mjsSrc.indexOf("'<div data-atf-cond-slot>'");
    t.assert(iComp !== -1 && iCond !== -1, 'both blocks are emitted by this pane');
    t.assert(iComp < iCond,
      'the Trip Dialer companion card is emitted ABOVE the Conditions slot (user request)');

    // COLLAPSED BY DEFAULT, and the shipped markup agrees with the wirer so the
    // pre-hydration paint matches what the wirer decides.
    t.assert(/aria-expanded="false" aria-controls="atf-cond-detail"/.test(mjsSrc),
      'the detail row ships aria-expanded="false"');
    const mark = mjsSrc.slice(mjsSrc.indexOf('class="atf-cond-more"'), mjsSrc.indexOf('class="atf-cond-more"') + 700);
    t.assert(mark.indexOf(">\u25B8<") !== -1 || mark.indexOf('▸') !== -1,
      'and ships the ▸ chevron that matches a collapsed region');
    const wire = mjsSrc.slice(mjsSrc.indexOf('function _wireAtfCondDetail'), mjsSrc.indexOf('function _wireAtfCardToggles'));
    t.assert(/var expanded = false;/.test(wire),
      'a missing key now means COLLAPSED (user request)');
    t.assert(/ATF_COND_DETAIL_KEY/.test(wire) && /stored !== '0'/.test(wire),
      'the stored key still wins in BOTH directions — only the no-key answer flipped');

    // The leftover [api-key:diag] traces were TEMP DIAGNOSTIC console.error
    // calls; the user reported them as red console errors on a HEALTHY key
    // (configured=true). Debug traces must not paint the console red.
    const apiKeys = fs.readFileSync(
      path.join(__dirname, '..', '..', 'panels', 'ApiKeysPanel.mjs'), 'utf8');
    t.assert(apiKeys.indexOf('[api-key:diag]') === -1,
      'ApiKeysPanel carries no [api-key:diag] trace left');
    t.assert(apiKeys.indexOf('TEMP DIAGNOSTIC') === -1,
      'and no TEMP DIAGNOSTIC scaffolding');
  });

  // Status card compaction. Measured, not eyeballed: the live harness reads 132px
  // because atf-status-window and atf-status-next need state==='active' AND a
  // next waypoint, so that reading covers 3 of the card's 5 blocks. Rendering the
  // SAME markup against the SAME rules outside that dependency gave 223px before
  // and 182px after — the numbers these assertions protect.
  await tester.group('status card: one row for the next stop, padding scoped to this card', (t) => {
    const next = mjsSrc.slice(mjsSrc.indexOf('var statusNextHtml'), mjsSrc.indexOf('var statusSubCompact'));
    t.assert(next.indexOf('atf-status-next-hd') === -1,
      'the next-stop header row is gone (it cost 19px + its margin for a caption and a button)');
    t.assert(next.indexOf('atf-status-next-lbl') !== -1,
      'the CAPTION survives, inline with the stop name');
    t.assert(next.indexOf('atf-status-next-link') !== -1,
      'the "All Stops →" DOOR survives, on the same row — the row is gone, not its contents');
    t.assert(next.indexOf("'<div class=\"atf-status-next-row\">'") !== -1,
      'there is exactly one row left');
    // The caption must stay real translated DOM text, never a CSS ::before —
    // otherwise it disappears for a screen reader and for the i18n walker.
    t.assert(next.indexOf('_t(\'widget.activeTrip.status.nextStop\'') !== -1,
      'the inline caption still resolves through the dict (no hardcoded English)');
    t.assert(!/atf-status-next-name::before/.test(mjsSrc),
      'no ::before stands in for the caption');

    // Padding is scoped: .atf-card is shared with the Conditions and Quick Log
    // cards, so trimming it here would silently resize two other surfaces.
    t.assert(/\.atf-card\[data-atf-card="status"\] \{ padding:12px; \}/.test(mjsSrc),
      'the reduced padding is scoped to the status card');
    t.assert(!/\.atf-card \{[^}]*padding:12px/.test(mjsSrc),
      'and the shared .atf-card rule keeps its own padding');
  });

  await tester.group('gear checklist tab: the Gear Pack card, MOUNTED into the pane (not copied)', async (t) => {
    // The ask: a "Gear checklist" tab carrying the Gear Pack card's own UI and
    // functionality. The pane is a HOST that mounts the widget, so the tab and
    // the dashboard slot are one renderer over one set of seams.
    const sb = buildSandbox({});
    const mounts = [];
    sb.sandbox.window.mountGearPackWidget = function (host, props) {
      mounts.push({ host: host, props: props });
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    // Tab wiring reads the tab strip and the pane by id; both are registered per
    // selector by this mock, and the pane/host are what the click resolves.
    function mkTab(name) {
      const cls = new Set(name === 'briefing' ? ['atf-tab', 'active'] : ['atf-tab']);
      return {
        _cls: cls,
        classList: {
          add(c) { cls.add(c); },
          remove(c) { cls.delete(c); },
          contains(c) { return cls.has(c); },
        },
        addEventListener(type, fn) { if (type === 'click') this._onClick = fn; },
        getAttribute(a) { return a === 'data-atf-tab' ? name : null; },
        click() { if (this._onClick) this._onClick({}); },
      };
    }
    function mkPane() {
      const cls = new Set();
      return {
        _cls: cls,
        classList: { add(c) { cls.add(c); }, remove(c) { cls.delete(c); }, contains(c) { return cls.has(c); } },
      };
    }
    const tabs = ['briefing', 'gear', 'gearcheck', 'route'].map(mkTab);
    const panes = { briefing: mkPane(), gear: mkPane(), gearcheck: mkPane(), route: mkPane() };
    slot._all['.atf-tab'] = tabs;
    slot._all['.atf-tab-pane'] = Object.keys(panes).map((k) => panes[k]);
    Object.keys(panes).forEach((k) => { slot._els['#atf-pane-' + k] = panes[k]; });
    const host = { _tag: 'gear-check-host' };
    slot._els['[data-atf-gear-check]'] = host;

    sb.sandbox.window.mountActiveTripFull(slot, {});
    const html = slot._innerHTML;

    // The tab BUTTON was removed at the user's request; the pane it opened
    // (and its lazy mount hook) was deliberately kept, so only the strip entry
    // is asserted gone.
    t.assert(html.indexOf('data-atf-tab="gearcheck"') === -1,
      'the Gear checklist tab button is no longer rendered in the strip');
    t.assert(html.indexOf('id="atf-pane-gearcheck"') !== -1
      && html.indexOf('data-atf-gear-check="1"') !== -1,
      'the pane still hosts the card');
    // i18n (AGENTS §5.5): the kept label still has keyed, both-locale entries
    // (the pane/mount hook it names were kept alongside the button's removal).
    t.assert((i18nDictSrc.match(/'widget\.activeTrip\.tab\.gearChecklist':/g) || []).length === 2,
      'i18n key widget.activeTrip.tab.gearChecklist present in BOTH locales');
    // The pane owns no copy of the pack's model — the whole card comes from the
    // widget. A hand-rolled checklist here would be a second projection that
    // can describe a different pack than the slot's card.
    t.assert(html.indexOf('gp2-row') === -1 && html.indexOf('gp2-metrics') === -1,
      'the pane renders no gear rows or tiles of its own');

    // Lazy: a tab nobody opened must not cost the pack's whole projection.
    t.assert(mounts.length === 0,
      'the card is NOT mounted for a panel that opened on another tab');
    // Opening the tab mounts it into the pane's host.
    tabs.find((x) => x.getAttribute('data-atf-tab') === 'gearcheck').click();
    t.assert(mounts.length === 1 && mounts[0].host === host,
      'activating the tab mounts the gear card into its host');
    t.assert(panes.gearcheck.classList.contains('active'),
      'the pane becomes the visible one');
    t.assert(mounts[0].props.summaryV2 === true,
      'asked for the trip-specific v2 card (summaryV2), so the tab shows the status/metrics/rows card');
    t.assert(mounts[0].props.compact === true && mounts[0].props.showConfirm === false,
      'compact for a panel column, and no second Confirm CTA beside the stepper');
    // The panel owns NONE of the card's CSS: the widget injects its stylesheet
    // once at module load (id-guarded). The panel DOES style `.gp2-*` classes,
    // but every one of those rules hangs off `.atf-gear-v2` — this card's own
    // wrapper. An UNSCOPED `.gp2-` rule here would repaint the mounted card in
    // this pane only, which is exactly the drift the mount avoids.
    // Only CSS DECLARATIONS count, so the strings that merely read the class
    // (a `closest('.gp2-dw')` lookup) are not mistaken for rules.
    const gp2Css = (mjsSrc.match(/'[^']*\.gp2-[^']*\{[^']*'/g) || []).filter((r) => !/atf-gear-v2/.test(r));
    t.assert(mjsSrc.indexOf('gp-widget-styles') === -1 && gp2Css.length === 0,
      'every .gp2- CSS rule in the panel is scoped to .atf-gear-v2, so the mounted card keeps the widget\'s own look (unscoped: '
        + JSON.stringify(gp2Css.slice(0, 3)) + ')');
    // The panel's own three decisions about the mounted card are all scoped to
    // the host: un-scoped they would restyle the dashboard slot's card or this
    // panel's gear card.
    t.assert(/\.atf-gear-check-host > \.widget \{[^}]*padding:0/.test(mjsSrc)
      && /\.atf-gear-check-host \.gearpack-mini \{ display:none; \}/.test(mjsSrc),
      'the pane neutralises the nested card chrome and drops the collapsed-state mini preview, both scoped to the host');

    // No widget loader (bundle not ready): the pane is empty rather than broken.
    const sbNo = buildSandbox({});
    delete sbNo.sandbox.window.mountGearPackWidget;
    vm.runInContext(stripEsm(mjsSrc), sbNo.sandbox);
    const slotNo = buildMockSlot();
    slotNo._all['.atf-tab'] = tabs.map((x) => mkTab('gearcheck'));
    const paneNo = mkPane(); paneNo.classList.add('active');
    slotNo._els['#atf-pane-gearcheck'] = paneNo;
    slotNo._els['[data-atf-gear-check]'] = { _tag: 'host-no-loader' };
    // No widget loader (bundle not ready): the mount degrades quietly instead
    // of throwing out of a tab click, and the host survives for a later mount.
    sbNo.sandbox.window.mountActiveTripFull(slotNo, {});
    t.assert(slotNo._innerHTML.indexOf('data-atf-gear-check="1"') !== -1,
      'a panel with no gear widget loader still mounts and keeps the pane host');

    // Plugin gate: the checklist is the gear plugin's surface, so it follows the
    // same gate as the gear tab (no plugin, no tab — never an empty tab).
    const sbOff = buildSandbox({ storage: { plugin_gearManager: 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    sbOff.sandbox.window.mountActiveTripFull(slotOff, {});
    t.assert(slotOff._innerHTML.indexOf('data-atf-tab="gearcheck"') === -1
      && slotOff._innerHTML.indexOf('id="atf-pane-gearcheck"') === -1,
      'gear plugin OFF: no Gear checklist tab and no pane');
  });

  // User request: the trip's own detail surface states WHO the water and food is
  // for, not just the total. Driven with the REAL engine as the bridge and a real
  // crew roster, so this proves the whole path: roster → party → per-member
  // figures → the status card.
  await tester.group('trip status: per-member water & food, with the personalisation stated', (t) => {
    const crew = {
      crew_explorers_list: JSON.stringify([
        { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
        { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80, height: 160, age: 45, sex: 'female' },
        { memberId: 'exp-2', name: 'Away Sam', type: 'explorer', weight: 90, isActive: false },
      ]),
      crew_partners_list: JSON.stringify([
        { memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 25, lifeStage: 'puppy', emoji: '\u{1F43E}' },
      ]),
    };
    const sb = buildSandbox({
      storage: Object.assign({
        'td_shell_designer_draft': JSON.stringify({
          name: 'Sierra Loop', origin: 'Yosemite', activity: 'hike',
          durationDays: 3, distance: 42, routeId: 'r1',
        }),
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
        'mission_deployed_at': String(Date.now() - 3600 * 1000),
      }, crew),
    });
    // The REAL engine behind the existing bridge, so the card is fed exactly
    // what the planner and the Gear Pack rows are fed.
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      calculate: sb.sandbox.calculateScenario,
    };
    sb.sandbox.window.SavedRoutesPanel = { getRoutes: function () { return []; } };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const slot = buildMockSlot();
    sb.sandbox.window.mountActiveTripFull(slot, { state: 'active' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('id="atf-status-chips"') !== -1, 'the status chips still render');
    t.assert(html.indexOf('class="atf-hydr-members"') !== -1
      && html.indexOf('aria-label="Water and food per member"') !== -1,
      'and a per-member block states whose share the totals are');
    ['You', 'Ada', 'Rex'].forEach((who) => {
      t.assert(html.indexOf('atf-hydr-name">' + who + '<') !== -1, 'a line for ' + who);
    });
    t.assert(html.indexOf('Away Sam') === -1, 'a member marked Away is not on the trip');
    t.assert(/atf-hydr-val">\d+\.\d L · [\d,]+ kcal/.test(html), 'each line states litres and kcal');
    t.assert(html.indexOf('160 cm · 45 years · Female') !== -1, 'Ada\'s stated inputs are listed');
    t.assert(html.indexOf('atf-hydr-chip--on">personalised') !== -1,
      'and her refined figure says so');
    t.assert(html.indexOf('Rex') !== -1 && html.indexOf('Puppy') !== -1,
      'the animal\'s life stage is listed');

    // The per-member lines are the engine\'s own numbers, not a re-derivation.
    const engine = sb.sandbox.calculateScenario(sb.sandbox.tripDraftScenario(
      JSON.parse(sb.storage['td_shell_designer_draft'])));
    engine.people.concat(engine.pets).forEach((m) => {
      t.assert(html.indexOf(m.waterL.toFixed(1) + ' L · ' + Math.round(m.calories).toLocaleString() + ' kcal') !== -1,
        m.name + '\'s line matches the engine (' + m.waterL + ' L)');
    });

    // A SOLO trip is fully described by the totals, so the block stays out.
    const solo = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ name: 'Solo', origin: 'Yosemite', activity: 'hike', durationDays: 3, routeId: 'r1' }),
        'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
      },
    });
    solo.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: solo.sandbox.tripDraftScenario,
      calculate: solo.sandbox.calculateScenario,
    };
    solo.sandbox.window.SavedRoutesPanel = { getRoutes: function () { return []; } };
    vm.runInContext(stripEsm(mjsSrc), solo.sandbox);
    const soloSlot = buildMockSlot();
    solo.sandbox.window.mountActiveTripFull(soloSlot, { state: 'active' });
    t.assert(soloSlot._innerHTML.indexOf('atf-hydr-members') === -1,
      'a solo trip shows no per-member block — the totals describe it fully');
  });

  await tester.group('the emergency seam is published at LOAD, not on mount', (t) => {
    // Four surfaces call the SOS chain that lives in this module: the Travel
    // Helper panel's hero button (user report: "emergency SOS button is not
    // working"), the Briefing's trail-SOS row, the TripDialer companion card and
    // the Active Trip hero chip. All four resolve `window.runEmergencySosAction`
    // / `window.atOpenEmergencySetup` and all four GUARD on them existing.
    //
    // Both were assigned inside mountActiveTripFull, so a user who had never
    // opened the Active Trip panel found a dead button everywhere else — the
    // safety surface riding an unrelated panel's lifecycle. Every earlier test
    // of this button MOUNTED first, which is exactly why it read as working.
    // So this group loads the module and does NOT mount: that is the user's
    // situation, and it is the only state in which the bug is visible.
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const w = sb.sandbox.window;

    t.assert(typeof w.runEmergencySosAction === 'function',
      'window.runEmergencySosAction exists after the module loads (no mount needed)');
    t.assert(typeof w.atOpenEmergencySetup === 'function',
      'window.atOpenEmergencySetup exists after the module loads (no mount needed)');

    // The seams must WORK, not merely exist: "a function that does nothing" is
    // the same dead button with a passing test.
    const opened = [];
    w.globalRightInspector = {
      mountPanel(id, props) { opened.push({ id, props }); return true; }
    };
    w.atOpenEmergencySetup();
    t.assert(opened.length === 1 && opened[0].id === 'profile'
      && opened[0].props && opened[0].props.section === 'emergency',
      'the setup seam opens the profile\u2019s emergency section (got ' + JSON.stringify(opened) + ')');

    // A saved contact: the SOS dialog names them and dials them.
    let dialog = null;
    w.globalShowConfirmDialogV2 = function (opts) { dialog = opts; return {}; };
    w.localStorage.setItem('td_user_profile', JSON.stringify({ emergencyName: 'Sam', emergencyPhone: '+34 600 111 222' }));
    w.runEmergencySosAction();
    t.assert(!!dialog && String(dialog.messageHtml).indexOf('Sam') >= 0,
      'the SOS dialog names the saved emergency contact');
    t.assert(!!dialog && String(dialog.messageHtml).indexOf('tel:') >= 0
      && String(dialog.messageHtml).indexOf('34600111222') >= 0,
      'and offers a dialable tel: link built from that number');
    t.assert(!!dialog && dialog.type === 'danger',
      'the SOS dialog reads as danger, like the panel\u2019s own button');

    // No contact saved: the dialog is the SETUP prompt, and its confirm is the
    // same seam, so the two paths cannot disagree about where the editor is.
    dialog = null;
    w.localStorage.setItem('td_user_profile', JSON.stringify({}));
    w.runEmergencySosAction();
    t.assert(!!dialog && String(dialog.title).indexOf('No emergency contact') >= 0,
      'with no contact saved the SOS dialog asks for one instead of dialling nothing');
    t.assert(!!dialog && dialog.onConfirm === w.atOpenEmergencySetup,
      'and its confirm action IS the emergency-setup seam (one answer, not two)');
  });

  // User request 2026-11: "merge the safety card functionality with the
  // emergency SOS and keep the emergency SOS and discard the safety card one".
  // The safety card's facts ride the SOS dialog; the separate trigger is gone.
  await tester.group('the SOS dialog carries the safety card (one safety surface)', (t) => {
    t.assert(mjsSrc.indexOf('data-at-help-sheet') === -1,
      'the separate safety-card trigger is gone');
    t.assert(mjsSrc.indexOf('sos.safetyCard') === -1,
      'and its label key is not referenced any more');

    const sb = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({
        origin: 'Ciudad Real',
        destination: 'Ermita de la Estrella',
        plannedReturnLabel: 'Nov 17, 18:00'
      }),
      'td_user_profile': JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
    } });
    const dialogs = [];
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogs.push(opts); return {}; };
    // The dialog builds its rows through the SafetyCard formatter, which is a
    // real ESM import in the module; stripEsm drops the import, so the sandbox
    // gets the REAL service first (the same pattern the other suites use).
    const safetyCardSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'SafetyCard.mjs'), 'utf8');
    // `stripEsm` blanks `import`/`export` but not `export default`, which would
    // leave a bare `default {...};` — drop that line before stripping.
    const safetyCardNoDefault = safetyCardSrc.replace(/^\s*export\s+default[^\n]*\n/gm, '');
    vm.runInContext(stripEsm(safetyCardNoDefault), sb.sandbox, { filename: 'SafetyCard.mjs' });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let click = null;
    slot._els['#atf-sos-btn'] = {
      addEventListener(type, fn) { if (type === 'click') click = fn; },
    };
    sb.sandbox.window.mountActiveTripFull(slot, {});
    t.assert(typeof click === 'function', 'the one SOS button is wired on mount');
    if (typeof click === 'function') click();
    const d = dialogs[0];
    t.assert(!!d, 'the SOS click still opens the shared dialog');
    if (!d) return;
    t.assert(d.messageHtml.indexOf('Ciudad Real \u2192 Ermita de la Estrella') !== -1,
      'the dialog states the trip the card describes');
    t.assert(d.messageHtml.indexOf('Nov 17, 18:00') !== -1,
      'and the planned return');
    t.assert(d.messageHtml.indexOf('id="atf-sos-copy-card"') !== -1,
      'with the safety card\u2019s copy action');
    t.assert(typeof d.onOpen === 'function',
      'and a post-render hook to wire that copy action');
  });

  // User request 2026-11: the trip card's place name ("🚩 Ciudad Real, ES")
  // and the next-stop name ("Return to Ciudad Real, ES") must open a dialog
  // with what we know about the place — Wikipedia, photo, map. Both are doors
  // to the SAME read-only place panel the hero's current-location band opens;
  // this group pins the door markup, the escape boundary and the delegation.
  await tester.group('place names are doors to the read-only place panel', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // Both renderers (full card + compact Focus card) draw the title through
    // the door; a bare _esc(tripName) would be a dead label again.
    const titleDoors = (mjsSrc.match(/class="atf-title"><span class="emoji">' \+ _wpRoleIco \+ '<\/span> ' \+ _atfPlaceDoorHtml\(tripName/g) || []).length;
    t.assert(titleDoors === 2,
      'the full AND compact titles render the place as a door (got ' + titleDoors + ')');
    t.assert(mjsSrc.indexOf('_atfPlaceDoorHtml(nextWp.name, nextWp.lat, nextWp.lon)') !== -1,
      'the next-stop name is a door too, carrying the stop coordinates');

    // Markup: a real button with an accessible name, coordinates as data.
    const btn = sb.sandbox._atfPlaceDoorHtml('Ciudad Real, ES', 38.98, -3.93);
    t.assert(btn.indexOf('type="button"') !== -1, 'the door is a real button (keyboard + focus ring for free)');
    t.assert(btn.indexOf('data-atf-place="Ciudad Real, ES"') !== -1
      && btn.indexOf('data-atf-place-lat="38.98"') !== -1
      && btn.indexOf('data-atf-place-lon="-3.93"') !== -1, 'and carries the place name + coordinates');
    t.assert(btn.indexOf('aria-label="Open location details for Ciudad Real, ES"') !== -1,
      'with an accessible name that says what the tap does');

    // A name is TEXT, never markup: a quote in it must not end the attribute.
    const evil = sb.sandbox._atfPlaceDoorHtml('A" onmouseover="x', null, null);
    t.assert(evil.indexOf('data-atf-place="A&quot; onmouseover=&quot;x"') !== -1,
      'a quote in the place name is escaped, so it cannot close the attribute');
    t.assert(evil.indexOf(' onmouseover="x"') === -1, 'and no event handler is injected');

    // Delegation: one listener on the card, resolved through closest(). The
    // hero's opener is preferred when the AT canvas is behind the card (it adds
    // the photo + Wikipedia enrichment); with no canvas the same read-only
    // panel opens on what this card knows. This fixture is the no-canvas case,
    // so the documented inspector seam is what must receive the click.
    t.assert(/window\.atOpenPlaceDetails\(name, lat, lon\)/.test(mjsSrc),
      'the door prefers the hero\u2019s opener (photo + Wikipedia enrichment) when it is present');
    const mounted = [];
    sb.sandbox.window.globalRightInspector = {
      mountPanel(id, props, opts) { mounted.push({ id: id, props: props, opts: opts }); return true; },
    };
    const slot = buildMockSlot();
    sb.sandbox._wireAtfPlaceDoors(slot);
    const door = {
      getAttribute(k) {
        return {
          'data-atf-place': 'Ciudad Real, ES',
          'data-atf-place-lat': '38.98',
          'data-atf-place-lon': '-3.93',
        }[k];
      },
    };
    slot.fire('click', { target: { closest: function () { return door; } } });
    t.assert(mounted.length === 1 && mounted[0].id === 'place-details'
      && mounted[0].props.viewOnly === true && mounted[0].props.name === 'Ciudad Real, ES'
      && mounted[0].props.lat === 38.98 && mounted[0].props.lon === -3.93,
      'tapping the door opens place details for THAT place (got ' + JSON.stringify(mounted) + ')');
    t.assert(mounted[0].opts && mounted[0].opts.push === true,
      'as a new navigation entry (Back returns to the trip)');

    // A click elsewhere in the card is not a door click.
    slot.fire('click', { target: { closest: function () { return null; } } });
    t.assert(mounted.length === 1, 'a click on the card body is not mistaken for a door');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
