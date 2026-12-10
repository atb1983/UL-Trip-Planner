/**
 * HydrationAndNutritionTrackerPanel.dev-basis.tests.js — the DEVELOPER-ONLY
 * dialog behind the hero's four numbers.
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The hero states "1.6 L / 1,550 / 3 / 0.39 kg" and nothing about where those
 * came from, so explaining a figure meant opening the console. The numbers are
 * now the door: a developer taps the row and reads the conditions the engine was
 * given (user request 2026-12-05).
 *
 * Three things can go wrong silently, and each is pinned here:
 *
 *   1. THE GATE. `role="button"` and a tap handler on the stats row must exist
 *      only for an account the app already calls a developer. Both canonical
 *      helpers are read (`globalIsUserDeveloper`, `window.__userIdentity`) and
 *      the row is otherwise the plain `<div>` it always was.
 *   2. THE KEYBOARD CONTRACT. `role="button"` is NOT a button: Enter and Space
 *      have to be answered, or the door only opens for a mouse.
 *   3. HONESTY. The dialog must ASK the plan (`tripPlanResult` /
 *      `readTripDraftScenario`) — recomputing it there is the second answer
 *      `audit:hydration-plan-readers` exists to prevent, and the dialog would
 *      then explain numbers the tiles are not showing.
 *
 * Run:    node src/panels/HydrationAndNutritionTrackerPanel.dev-basis.tests.js
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC_PATH = path.join(__dirname, 'HydrationAndNutritionTrackerPanel.mjs');
const CSS_PATH = path.join(__dirname, 'HydrationAndNutritionTrackerPanel.css');
const I18N_PATH = path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs');

const src = fs.readFileSync(SRC_PATH, 'utf8');
const css = fs.readFileSync(CSS_PATH, 'utf8');
const i18n = fs.readFileSync(I18N_PATH, 'utf8');

let passed = 0;
const failures = [];
function ok(cond, message) {
  if (cond) { passed += 1; return; }
  failures.push(message);
  console.log('  ✗ ' + message);
}

/** One top-level named function's source, or '' when it is gone. */
function fnSource(name) {
  // The panel declares most helpers as `function x(`, and the two delegated
  // handlers as `var x = function (` — both are the same contract here.
  let start = src.indexOf('function ' + name + '(');
  // …and the panel's MAIN handlers are the last of their name (an earlier
  // `onClick` belongs to the cook-along sheet, which must not answer this).
  if (start === -1) start = src.lastIndexOf('var ' + name + ' = function');
  if (start === -1) return '';
  // Link-brace scan: the panel is one big IIFE, so indentation is not a guide.
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return src.slice(start);
}

/**
 * Run a helper with the panel's own `_t` / `_esc` stand-ins and a given
 * `window`, so the GATE is tested as behaviour rather than as text.
 */
function runHelper(name, windowStub) {
  const body = fnSource(name);
  if (!body) throw new Error('missing function: ' + name);
  const sandbox = {
    window: windowStub,
    _t: (key, fallback) => fallback || key,
    _esc: (v) => String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;'),
  };
  sandbox._hasTrip = () => false;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  // `_heroStatsOpenTag` and the chip both ask the GATE, so the gate rides with
  // every helper this suite runs — the helpers under test, not a copy of them.
  const gate = fnSource('_isDeveloperUser');
  return vm.runInContext((name === '_isDeveloperUser' ? '' : gate + '\n') + body + '\n' + name + ';', sandbox);
}

console.log('\n1. THE GATE — only a developer gets the door');
{
  const plain = runHelper('_heroStatsOpenTag', {})({});
  ok(plain === '<div class="hnp-hero-stats">',
    'a non-developer gets the untouched row tag (got ' + JSON.stringify(plain) + ')');
  ok(runHelper('_devBasisChipHtml', {})() === '',
    'and no "Basis" chip');

  const viaCanonical = runHelper('_heroStatsOpenTag', { globalIsUserDeveloper: () => true })({});
  ok(/data-hnp-dev-basis="1"/.test(viaCanonical), 'the canonical helper arms the row');
  ok(/role="button"/.test(viaCanonical), 'as a button');
  ok(/tabindex="0"/.test(viaCanonical), 'reachable by Tab');
  ok(/title="[^"]+"/.test(viaCanonical), 'with a plain-text title (the hint)');

  const viaIdentity = runHelper('_heroStatsOpenTag', { __userIdentity: { isDeveloper: true } })({});
  ok(/data-hnp-dev-basis="1"/.test(viaIdentity),
    'the identity mirror arms it too — both canonical spellings are read');

  const notDev = runHelper('_heroStatsOpenTag', { __userIdentity: { isDeveloper: false } })({});
  ok(notDev === '<div class="hnp-hero-stats">', 'isDeveloper:false is NOT a developer');
  const truthyString = runHelper('_heroStatsOpenTag', { __userIdentity: { isDeveloper: 'yes' } })({});
  ok(truthyString === '<div class="hnp-hero-stats">',
    'a truthy non-boolean is refused — the flag is compared to true');

  ok(runHelper('_devBasisChipHtml', { globalIsUserDeveloper: () => true })().indexOf('hnp-dev-basis-chip') !== -1,
    'a developer sees the chip that makes the row look tappable');
}

console.log('\n2. THE ROW IS RENDERED THROUGH THE GATED TAG');
{
  const hero = fnSource('_planHeroHtml');
  ok(/\.\.\./.test('...') && hero.indexOf('_heroStatsOpenTag()') !== -1,
    'the hero builds the stats row through the gated helper');
  ok(hero.indexOf("'<div class=\"hnp-hero-stats\">'") === -1,
    'and no longer writes the row tag itself (one door, one gate)');
  ok(hero.indexOf('_devBasisChipHtml()') !== -1, 'the chip rides with the row');
}

console.log('\n3. THE KEYBOARD CONTRACT — Enter and Space, like a button');
{
  const click = fnSource('onClick');
  ok(click.indexOf("closest('[data-hnp-dev-basis]')") !== -1, 'a click on the row opens the dialog');
  const key = fnSource('onKey');
  ok(key.indexOf('data-hnp-dev-basis') !== -1, 'the key handler sees the row');
  ok(/event\.key === 'Enter'/.test(key), 'Enter activates it');
  ok(/event\.key === ' '/.test(key), 'and Space does too');
  ok(/preventDefault/.test(key), 'Space does not scroll the panel while it opens');
  ok(key.indexOf('_openBasisDialog()') !== -1, 'both call the one opener');
}

console.log('\n4. HONESTY — the dialog ASKS the plan, never recomputes it');
{
  const dialog = fnSource('_openBasisDialog');
  ok(dialog.length > 0, 'the opener exists');
  ok(dialog.indexOf('tripPlanResult') !== -1, 'it reads the one plan answer');
  ok(dialog.indexOf('readTripDraftScenario') !== -1, 'and the scenario the engine was given');
  ok(!/calc\.calculate\s*\(/.test(dialog),
    'it never calls calculate() — a second derivation here is the drift the reader gate blocks');
  ok(dialog.indexOf('calc.readPlanAdjust') !== -1, 'the stepped amounts come from the plan owner');
  ok(dialog.indexOf('calc.tripConditions') !== -1,
    'the trip\u2019s own facts come from the ONE composer, not a private reading of the draft');
  ok(dialog.indexOf("_t(labelKey, fallback)") !== -1 && dialog.indexOf('_esc(') !== -1,
    'every label and value crosses the escaping boundary');
  ok(dialog.indexOf('globalShowSharedModal') !== -1, 'it uses the SHARED modal (focus trap + Escape are the shell\'s)');
  ok(/id: 'hnp-dev-basis'/.test(dialog), 'with a stable id, so it can be closed and re-opened');
  const src4 = fnSource('_basisPlanSource');
  ok(/frozen/.test(src4) && /sandbox/.test(src4) && /engine/.test(src4),
    'the dialog can say which answer the tiles are: frozen, engine or sandbox');
  ok(src4.indexOf('_hasTrip()') !== -1, 'the sandbox answer is gated on there being no trip');
}

console.log('\n5. STYLES — scoped, and the affordance only rides the marker');
{
  const rules = css.split('\n').filter((line) => /hnp-dev-basis/.test(line) && /{/.test(line));
  ok(rules.length >= 4, 'the dialog and the chip are styled (got ' + rules.length + ' rules)');
  ok(rules.every((line) => /^\s*\.hnp/.test(line)),
    'every rule is scoped to a class the panel owns (no element or bare defaults)');
  ok(css.indexOf('.hnp-hero-stats[data-hnp-dev-basis]') !== -1,
    'the pointer cursor hangs off the dev marker, not off the row itself');
  ok(css.indexOf(':focus-visible') !== -1, 'the row shows a visible focus ring');
}

console.log('\n6. i18n — both locales, every key the dialog asks for');
{
  const used = Array.from(new Set(Array.from(src.matchAll(/(panel\.hydrationNutrition\.devBasis[A-Za-z]+)/g)).map((m) => m[1])));
  ok(used.length >= 15, 'the dialog names its keys (got ' + used.length + ')');
  const enBlock = i18n;
  used.forEach((key) => {
    const hits = enBlock.split("'" + key + "':").length - 1;
    ok(hits >= 2, key + ' has an English AND a Spanish entry (got ' + hits + ')');
  });
}

console.log('\n7. THE DIALOG\u2019S VALUES — behaviour, on the shapes the engine answers');
{
  // What the engine really returns: the RESULT echoes the TABLES
  // (`{ label, icon, profile }`), while the scenario holds the key the user
  // picked. Reading the result printed "[object Object]" in all three rows.
  const draft = {
    originName: 'Puerta de Alcalá', origin: '40.42,-3.69',
    destinationName: 'Ridge camp', destination: '40.98,-3.93',
    startDate: '2026-12-05T18:30', tripId: 'trip-1', createdAt: '2026-12-05T17:20:53.116Z',
  };
  const plan = {
    scenario: { activity: 'hike', intensity: 'moderate', temperature: 'mild', duration: 1 },
    activity: { label: 'Hike', icon: '🥾', profile: 'standard' },
    intensity: { label: 'Moderate', icon: '💪', multiplier: 1 },
    temperature: { label: 'Mild · 22°C', tempC: 22, icon: '🌤️' },
    tripDays: 1, people: [{}], pets: [],
    distanceKm: 22.3, altitudeM: 0, activeHours: 2.5, caloriesSource: 'distance',
    waterFloorPerDayL: 1.5, waterFloorMult: 1, waterFloorApplied: false,
  };
  let shown = null;
  const sandbox = {
    window: {
      globalShowSharedModal: (opts) => { shown = opts; return null; },
      // The app's canonical end (next sunrise / stated return).
      tdTripEndDate: () => new Date('2026-12-07T13:00:00.000Z'),
    },
    _cookWaterL: () => 0,
    _scenarioBridge: () => ({
      tripPlanResult: () => plan,
      readPlanAdjust: () => ({ water: 4.4 }),
      draftWindowHours: () => 42.5,
      // ONE COMPOSER: the trip's own facts come from here, not from private
      // readings of the draft's field names.
      tripConditions: () => ({
        activity: 'hike', intensity: 'moderate', temperature: 'mild', days: 1,
        windowHours: 42.5,
        startAt: Date.parse('2026-12-05T18:30:00.000Z'),
        endAt: Date.parse('2026-12-07T13:00:00.000Z'),
        distanceKm: 0, ascentM: 0, altitudeM: 0, people: 1, pets: 0,
      }),
    }),
    _draft: () => draft,
    _hasTrip: () => true,
    _adjustBucket: () => 'id:trip-1::c2026-12-05T17:20:53.116Z',
    _t: (key, fallback) => fallback || key,
    _esc: (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fnSource('_basisPlanSource') + '\n' + fnSource('_openBasisDialog') + '\n_openBasisDialog();', sandbox);

  ok(!!shown, 'the shared modal was asked to open');
  const body = (shown && shown.bodyHtml) || '';
  ok(body.indexOf('[object Object]') === -1, 'no row ever prints an object');
  const cell = (label) => {
    const at = body.indexOf('>' + label + '</dt>');
    if (at === -1) return '';
    const dd = body.indexOf('<dd>', at);
    return dd === -1 ? '' : body.slice(dd + 4, body.indexOf('</dd>', dd));
  };
  ok(cell('Activity') === 'hike', 'Activity shows the key the user picked (got ' + JSON.stringify(cell('Activity')) + ')');
  ok(cell('Intensity') === 'moderate', 'Intensity too (got ' + JSON.stringify(cell('Intensity')) + ')');
  // THE MULTIPLIER IS THE ANSWER: the heat tiers start at 25 °C, so a mild 22 °C
  // trip is priced ×1 and the row must say that rather than leave "(priced)"
  // implying a contribution (user report 2026-12-09).
  ok(cell('Temperature band (priced)') === 'mild · 22°C · ×1 (no heat adjustment)',
    'the band keeps its resolved °C, and states the multiplier it was priced at (got '
    + JSON.stringify(cell('Temperature band (priced)')) + ')');
  ok(cell('Trip') === 'Puerta de Alcalá → Ridge camp',
    'the trip reads as PLACES, not map coordinates (got ' + JSON.stringify(cell('Trip')) + ')');
  // THE ROUTE AND THE PRICED HOURS ARE TWO FACTS (user report 2026-12-10: "10 h
  // active inside a 12.3 h window" — the old single row printed the day model's
  // ceiling as though it were the route's own figure).
  ok(cell('Route') === '', 'the conflated Route row is gone');
  ok(cell('Active hours (priced)') === '2.5 h — from the route',
    'the priced hours state what priced them (got ' + JSON.stringify(cell('Active hours (priced)')) + ')');
  ok(cell('Calories priced from') === 'distance (per kg·km)',
    'a distance-priced plan names the calibrated model (got '
    + JSON.stringify(cell('Calories priced from')) + ')');
  ok(cell('Stepped amounts') === '4.4 L', 'the stepped amounts ride along');
  ok(cell('Adjustment bucket') === 'id:trip-1::c2026-12-05T17:20:53.116Z',
    'the bucket is the per-trip one (the line a developer is here for)');
  ok(cell('Trip id') === 'trip-1 · 2026-12-05T17:20:53.116Z', 'the id and its createdAt are stated');
  // THE WINDOW the plan was priced over: start → the app's canonical end, and
  // the engine's own hour count — not a second reading of the date fields.
  ok(cell('Dates') === '2026-12-05 18:30 · 1 d',
    'the dates read as a date and time, not an ISO string (got ' + JSON.stringify(cell('Dates')) + ')');
  ok(cell('Trip window') === '2026-12-05 18:30 → 2026-12-07 13:00 · 42.5 h',
    'the window states start, canonical end and hours (got ' + JSON.stringify(cell('Trip window')) + ')');

  // A draft with no labels still says something honest (the raw value).
  const bare = Object.assign({}, draft, { originName: '', destinationName: '' });
  shown = null;
  const sandbox2 = Object.assign({}, sandbox, { _draft: () => bare });
  sandbox2.globalThis = sandbox2;
  vm.createContext(sandbox2);
  vm.runInContext(fnSource('_basisPlanSource') + '\n' + fnSource('_openBasisDialog') + '\n_openBasisDialog();', sandbox2);
  ok(((shown && shown.bodyHtml) || '').indexOf('40.42,-3.69 → 40.98,-3.93') !== -1,
    'with no labels the raw values still identify the trip');

  // THE OFFICIAL CARD vs THE FROZEN PLAN. The trip says walk / 2 days / no
  // distance; the plan it recorded was priced as run / 1 day / 22.3 km. Both
  // facts are stated, so the disagreement is the finding (user report
  // 2026-12-05: the dialog "don't show the same data" as Trip conditions).
  shown = null;
  const drifted = Object.assign({}, draft, {
    activity: 'walk', durationDays: 2, nights: 1, distanceKm: 0,
  });
  const sandboxD = {
    window: sandbox.window,
    _cookWaterL: () => 0,
    _scenarioBridge: () => ({
      tripPlanResult: () => Object.assign({}, plan, {
        scenario: { activity: 'run', intensity: 'veryHard', temperature: 'cool' },
        activity: { label: 'Run' }, tripDays: 1, distanceKm: 22.3, people: [{}], pets: [],
      }),
      readPlanAdjust: () => ({}),
      draftWindowHours: () => 36.5,
      tripConditions: () => ({
        activity: 'walk', intensity: 'moderate', temperature: 'cool', days: 2,
        windowHours: 36.5,
        startAt: Date.parse('2026-12-06T08:00:00.000Z'),
        endAt: Date.parse('2026-12-07T20:30:00.000Z'),
        distanceKm: 0, ascentM: 0, altitudeM: 0, people: 1, pets: 0,
      }),
    }),
    _draft: () => drifted,
    _hasTrip: () => true,
    _adjustBucket: () => 'id:trip-1',
    _t: (key, fallback) => fallback || key,
    _esc: (v) => String(v == null ? '' : v),
  };
  sandboxD.globalThis = sandboxD;
  vm.createContext(sandboxD);
  vm.runInContext(fnSource('_basisPlanSource') + '\n' + fnSource('_openBasisDialog') + '\n_openBasisDialog();', sandboxD);
  const driftBody = (shown && shown.bodyHtml) || '';
  const driftCell = (label) => {
    const at = driftBody.indexOf('>' + label + '</dt>');
    if (at === -1) return '';
    const dd = driftBody.indexOf('<dd>', at);
    return dd === -1 ? '' : driftBody.slice(dd + 4, driftBody.indexOf('</dd>', dd));
  };
  ok(driftCell('Activity') === 'walk · priced as run',
    'the trip\u2019s own activity is named beside the priced one (got ' + JSON.stringify(driftCell('Activity')) + ')');
  ok(driftCell('Distance') === 'not set · priced as 22.3 km',
    'a distance the trip never stated is called out, with what was priced (got ' + JSON.stringify(driftCell('Distance')) + ')');
  ok(driftCell('Dates').indexOf('2 d · priced as 1 d') !== -1,
    'the day count says both (got ' + JSON.stringify(driftCell('Dates')) + ')');

  // NO STATED END, no invented one: the row says the start and stops.
  shown = null;
  const sandbox3 = {
    window: { globalShowSharedModal: (opts) => { shown = opts; return null; } },
    _cookWaterL: () => 0,
    _scenarioBridge: () => ({
      tripPlanResult: () => plan, readPlanAdjust: () => ({}), draftWindowHours: () => 0,
      tripConditions: () => ({
        activity: 'walk', intensity: 'moderate', temperature: 'cool', days: 2,
        windowHours: 0, startAt: Date.parse('2026-12-05T18:30:00.000Z'), endAt: null,
        distanceKm: 0, ascentM: 0, altitudeM: 0, people: 1, pets: 0,
      }),
    }),
    _draft: () => Object.assign({}, draft, { endDate: '', endTime: '' }),
    _hasTrip: () => true,
    _adjustBucket: () => 'id:trip-1',
    _t: (key, fallback) => fallback || key,
    _esc: (v) => String(v == null ? '' : v),
  };
  sandbox3.globalThis = sandbox3;
  vm.createContext(sandbox3);
  vm.runInContext(fnSource('_basisPlanSource') + '\n' + fnSource('_openBasisDialog') + '\n_openBasisDialog();', sandbox3);
  const openBody = (shown && shown.bodyHtml) || '';
  ok(openBody.indexOf('2026-12-05 18:30 →') === -1 && openBody.indexOf('· 0 h') === -1,
    'an hour count of 0 is not printed as a window');
  ok(openBody.indexOf('2026-12-05 18:30</dd>') !== -1 || openBody.indexOf('2026-12-05 18:30') !== -1,
    'and the start still identifies the trip');
}

console.log('\n8. A ROUTE THAT RUNS PAST THE WINDOW is stated, not dropped');
{
  // The case that started this (user report 2026-12-10): a 12.3 h window, a
  // route claiming 10 h of running, and a row that printed \"Route · 10 h
  // active\" — which was the day model's ceiling, printed as the route's own
  // figure. The route's estimate and the priced hours are now separate rows.
  const pastPlan = {
    scenario: {
      activity: 'run', intensity: 'veryHard', temperature: 'cool', duration: 10,
      routeEstimateHours: 16, routeEstimateKm: 100, routePriced: false,
    },
    activity: { label: 'Run' }, intensity: { label: 'Very hard' }, temperature: { label: 'Cool', tempC: 12 },
    tripDays: 1, people: [{}], pets: [{}],
    distanceKm: 0, altitudeM: 0, activeHours: 10, caloriesSource: 'rate',
    routeEstimateHours: 16, routeEstimateKm: 100, routePriced: false,
    waterFloorPerDayL: 1.5, waterFloorMult: 1, waterFloorApplied: false,
  };
  let shown2 = null;
  const sandboxE = {
    window: { globalShowSharedModal: (opts) => { shown2 = opts; return null; } },
    _cookWaterL: () => 0,
    _scenarioBridge: () => ({
      tripPlanResult: () => pastPlan,
      readPlanAdjust: () => ({}),
      draftWindowHours: () => 12.3,
      tripConditions: () => ({
        activity: 'run', intensity: 'veryHard', temperature: 'cool', days: 1,
        windowHours: 12.3,
        startAt: Date.parse('2026-12-10T19:20:00.000Z'),
        endAt: Date.parse('2026-12-11T07:36:00.000Z'),
        distanceKm: 0, ascentM: 0, altitudeM: 0, people: 1, pets: 1,
      }),
    }),
    _draft: () => ({ originName: 'Ciudad Real', startDate: '2026-12-10T19:20' }),
    _hasTrip: () => true,
    _adjustBucket: () => 'id:trip-1',
    _t: (key, fallback) => fallback || key,
    _esc: (v) => String(v == null ? '' : v),
  };
  sandboxE.globalThis = sandboxE;
  vm.createContext(sandboxE);
  vm.runInContext(fnSource('_basisPlanSource') + '\n' + fnSource('_openBasisDialog') + '\n_openBasisDialog();', sandboxE);
  const pastBody = (shown2 && shown2.bodyHtml) || '';
  const pastCell = (label) => {
    const at = pastBody.indexOf('>' + label + '</dt>');
    if (at === -1) return '';
    const dd = pastBody.indexOf('<dd>', at);
    return dd === -1 ? '' : pastBody.slice(dd + 4, pastBody.indexOf('</dd>', dd));
  };
  ok(pastCell('Route estimate') === '16 h · 100 km',
    'the route\u2019s own estimate is stated with its length (got '
    + JSON.stringify(pastCell('Route estimate')) + ')');
  ok(pastCell('Active hours (priced)') === '10 h — day model (route estimate 16 h ≥ window 12.3 h)',
    'and the priced hours name the ceiling and the conflict (got '
    + JSON.stringify(pastCell('Active hours (priced)')) + ')');
  ok(pastCell('Calories priced from') === 'rate (route runs past the window)',
    'the calorie row says WHY it priced on the rate (got '
    + JSON.stringify(pastCell('Calories priced from')) + ')');
  ok(pastCell('Distance') === 'not set · route 100 km',
    'a distance the plan could not price is still named as the route\u2019s (got '
    + JSON.stringify(pastCell('Distance')) + ')');
}

console.log('\n────────────────────────────────────────');
console.log('dev-basis tests: ' + passed + ' passed / ' + failures.length + ' failed');
if (failures.length) process.exitCode = 1;
