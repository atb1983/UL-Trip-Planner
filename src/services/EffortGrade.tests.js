/**
 * EffortGrade.tests.js — the ONE effort grade, and the readers' agreement.
 * =======================================================================
 * SimpleTester pattern. Loads the service as a REAL ESM module (dynamic
 * import, so the named exports and the `window.EffortGrade` bridge are the
 * shipped ones, not a stripped copy) and covers:
 *
 *   1. the resolver's precedence — activity wins, most-derived answer wins
 *   2. the case that produced this module: a stale mirror cannot outvote the
 *      activity, and a custom activity's own choice is honored
 *   3. normalizeGrade — every legacy spelling, and the '' vs 'low' distinction
 *   4. isHighEffort / isLowEffort (the predicates hydration and pace use)
 *   5. sunriseBufferMinutes — the one departure-buffer rule
 *   6. the bridge: same answers through window.EffortGrade
 *   7. the readers AGREE — the regression this module exists for
 *
 * Run: `node src/services/EffortGrade.tests.js`
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const MODULE_PATH = path.join(__dirname, 'EffortGrade.mjs');
const REPO_ROOT = path.join(__dirname, '..', '..');

let passed = 0;
let failed = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); console.error('FAIL: ' + msg); }
}

(async function run() {
  const mod = await import(pathToFileURL(MODULE_PATH).href);
  const { EFFORT_LEVELS, DEFAULT_EFFORT, ACTIVITY_GRADE, GRADE_ALIASES,
    normalizeGrade, activityGrade, effortGrade, isHighEffort, isVeryHighEffort, isLowEffort,
    sunriseBufferMinutes } = mod;

  // ── 1. the resolver's precedence ─────────────────────────────────────────
  assert(EFFORT_LEVELS.join(',') === 'low,mod,high,veryHigh', 'the scale is low|mod|high|veryHigh');
  assert(DEFAULT_EFFORT === 'mod', 'the default level is mod');
  assert(Object.keys(ACTIVITY_GRADE).sort().join(',') === 'cycle,hike,run,walk',
    'the activity table is exactly the four built-ins');
  assert(!Object.prototype.hasOwnProperty.call(ACTIVITY_GRADE, 'custom'),
    'custom carries no built-in grade (the user chooses it)');

  assert(effortGrade('walk') === 'low', 'an activity ID resolves (walk → low)');
  assert(effortGrade('hike') === 'mod', 'hike → mod');
  assert(effortGrade('cycle') === 'high', 'cycle → high (middle tier)');
  assert(effortGrade('run') === 'veryHigh', 'run → veryHigh (top tier)');
  assert(activityGrade('custom') === '', 'activityGrade(custom) is empty by design');
  assert(activityGrade('swim') === '', 'an unknown activity has no built-in grade');
  assert(effortGrade('swim') === 'mod', 'an unknown activity falls back to mod');
  assert(effortGrade('swim') !== 'high' && effortGrade('swim') !== 'veryHigh', 'an unknown activity is not turned into a high/veryHigh tier');
  assert(effortGrade(null) === 'mod' && effortGrade(undefined) === 'mod',
    'nothing at all still answers with the default');
  assert(effortGrade({}) === 'mod', 'an empty object answers with the default');

  // ── 2. the mirror may not outvote the activity (the reported bug) ────────
  // Delete a custom 'high' activity → the fallback activity is a walk, but the
  // flat `intensity` mirror still said 'high'. The hero badge and hydration
  // graded the walk High while the Conditions card graded it Low.
  assert(effortGrade({ activity: 'walk', intensity: 'high' }) === 'low',
    'a stale intensity mirror CANNOT outvote the activity (walk stays low)');
  assert(effortGrade({ activity: 'hike', intensity: 'high' }) === 'mod',
    'and cannot raise a hike above its own grade');
  assert(effortGrade({ activity: 'run', intensity: 'low' }) === 'veryHigh',
    'nor lower a run below its own grade');
  assert(effortGrade({ activity: 'cycle', intensity: '', customIntensity: '' }) === 'high',
    'a built-in needs no stored value at all');

  // A custom activity's grade IS the user's choice, and it lives in
  // customIntensity — the one place a stored field is authoritative.
  assert(effortGrade({ activity: 'custom', customIntensity: 'high' }) === 'high',
    'a custom activity is graded by the user\u2019s own choice');
  assert(effortGrade({ activity: 'custom', customIntensity: 'low' }) === 'low',
    'including the low end');
  assert(effortGrade({ activity: 'custom' }) === 'mod',
    'a custom activity with no choice recorded defaults to mod');
  assert(effortGrade({ activity: 'custom', customIntensity: 'nonsense' }) === 'mod',
    'an unreadable custom choice falls back to mod, not to a guess');

  // No activity to ask: the stored mirror is then the ONLY signal there is.
  assert(effortGrade({ intensity: 'high' }) === 'high',
    'a bare/legacy draft with no activity is graded from its stored value');
  assert(effortGrade({ activity: '', intensity: 'low' }) === 'low',
    'including an empty-string activity');
  assert(effortGrade({ activity: 'custom', customIntensity: '', intensity: 'high' }) === 'mod',
    'a custom activity with no choice does NOT fall back to the mirror (its own key owns the answer)');

  // ── 3. normalizeGrade ────────────────────────────────────────────────────
  assert(normalizeGrade('low') === 'low' && normalizeGrade('mod') === 'mod'
    && normalizeGrade('high') === 'high', 'the canonical spellings pass through');
  assert(normalizeGrade('LOW') === 'low' && normalizeGrade(' High ') === 'high',
    'normalization is case- and whitespace-insensitive');
  assert(GRADE_ALIASES.rest === 'low' && GRADE_ALIASES.easy === 'low'
    && GRADE_ALIASES.moderate === 'mod' && GRADE_ALIASES.medium === 'mod'
    && GRADE_ALIASES.hard === 'high' && GRADE_ALIASES.extreme === 'high',
    'every legacy spelling is absorbed by ONE table');
  assert(normalizeGrade('easy') === 'low' && normalizeGrade('hard') === 'high' && normalizeGrade('veryHard') === 'veryHigh',
    'a legacy spelling resolves to a level');
  assert(normalizeGrade('') === '' && normalizeGrade(null) === '' && normalizeGrade(undefined) === '',
    'unset is distinguishable from a level');
  assert(normalizeGrade('fast') === '' && normalizeGrade(3) === '',
    'an unknown spelling carries no grade (never a silent guess)');

  // ── 4. the predicates ────────────────────────────────────────────────────
  assert(isHighEffort({ activity: 'cycle' }) === true, 'cycle is high effort (middle tier)');
  assert(isHighEffort({ activity: 'run' }) === false, 'run is not middle-tier high effort');
  assert(isVeryHighEffort({ activity: 'run' }) === true, 'run is veryHigh effort (top tier)');
  assert(isVeryHighEffort({ activity: 'cycle' }) === false, 'cycle is not veryHigh effort');
  assert(isHighEffort({ activity: 'hike' }) === false, 'hike is not high effort');
  assert(isHighEffort({ activity: 'custom', customIntensity: 'high' }) === true,
    'a custom high-effort trip is high effort');
  assert(isHighEffort({ activity: 'hike', intensity: 'high' }) === false,
    'and a stale mirror cannot make a hike high effort');
  assert(isLowEffort({ activity: 'walk' }) === true, 'walk is low effort');
  assert(isLowEffort({ activity: 'custom', customIntensity: 'low' }) === true,
    'a custom low-effort trip is low effort');
  assert(isLowEffort({ activity: 'run' }) === false, 'run is not low effort');

  // ── 5. the one departure-buffer rule ─────────────────────────────────────
  assert(sunriseBufferMinutes({ activity: 'run' }) === 0,
    'a high-effort trip starts at first light (buffer 0)');
  assert(sunriseBufferMinutes({ activity: 'custom', customIntensity: 'high' }) === 60,
    'a custom middle-tier trip still keeps the full buffer (only veryHigh is first light)');
  assert(sunriseBufferMinutes({ activity: 'hike' }) === 60,
    'a walk/hike keeps the full daylight buffer');
  assert(sunriseBufferMinutes({ activity: 'hike' }, { hot: true }) === 15,
    'and shortens to 15 minutes on a hot day');
  assert(sunriseBufferMinutes({ activity: 'run' }, { hot: true }) === 0,
    'heat does not move a high-effort start later');

  // ── 6. the bridge ────────────────────────────────────────────────────────
  // The include-pipeline surfaces cannot import, so the same answers must be
  // reachable through window.EffortGrade. A unique query busts the ESM cache so
  // the module re-evaluates with a window present.
  const prevWindow = global.window;
  global.window = {};
  try {
    await import(pathToFileURL(MODULE_PATH).href + '?bridge=1');
    const bridge = global.window.EffortGrade;
    assert(!!bridge, 'the module attaches window.EffortGrade (sanctioned bridge)');
    const bridgeKeys = Object.keys(bridge || {}).sort().join(',');
    assert(bridgeKeys === 'ACTIVITY_GRADE,ACTIVITY_GRADE_LABELS,DEFAULT_EFFORT,EFFORT_LEVELS,GRADE_ALIASES,'
      + 'activityGrade,effortGrade,isHighEffort,isLowEffort,isVeryHighEffort,normalizeGrade,sunriseBufferMinutes',
      'the bridge exposes exactly the module API — got: ' + bridgeKeys);
    assert(bridge.effortGrade({ activity: 'run', intensity: 'low' }) === 'veryHigh',
      'the bridge and the import answer identically');
    assert(bridge.isHighEffort({ activity: 'cycle' }) === true, 'bridge: cycle is high effort');
  assert(bridge.isHighEffort({ activity: 'run' }) === false, 'bridge: run is not high effort');
  assert(bridge.isVeryHighEffort({ activity: 'run' }) === true, 'bridge: run is veryHigh effort');
  assert(bridge.isVeryHighEffort({ activity: 'cycle' }) === false, 'bridge: cycle is not veryHigh effort');
  assert(bridge.isHighEffort({ activity: 'custom', customIntensity: 'high' }) === true,
      'including the predicates');
  } finally {
    if (prevWindow === undefined) delete global.window;
    else global.window = prevWindow;
  }

  // ── 7. the readers agree ─────────────────────────────────────────────────
  // THE regression this module exists for: every reader that grades a trip must
  // answer the same for the same draft. The readers live in three kinds of file
  // (ESM import, the classic bridge, and the designer's tdIntensityFor
  // delegate), so this group loads each of them and compares the answers.
  const cases = [
    { activity: 'walk' },
    { activity: 'hike' },
    { activity: 'run' },
    { activity: 'cycle' },
    { activity: 'custom', customIntensity: 'high' },
    { activity: 'custom', customIntensity: 'low' },
    { activity: 'custom' },
    // The reported bug: a stale mirror beside a real activity.
    { activity: 'walk', intensity: 'high' },
    { activity: 'hike', intensity: 'high' },
    // A legacy draft with no activity at all.
    { intensity: 'high' },
    {}
  ];
  // The draft handed to the Active Trip is the deployed shape: the developer
  // writes BOTH spellings, so a reader may only consult one of them.
  const deployed = (c) => Object.assign({ activity: 'hike', intensity: 'mod' }, c);

  // (a) the classic bridge, as ActiveTripView / calculations / TripTimeAdvisor
  //     read it — loaded into a vm the way ActiveTripView.tests.js loads its
  //     sibling services.
  const sb = { window: {}, console, Math, String, Number, Object, Array, JSON, isFinite, isNaN };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(MODULE_PATH, 'utf8').replace(/^\s*export\s+/gm, ''), sb);
  const classic = (c) => sb.window.EffortGrade.effortGrade(c);

  // (b) the designer's tdIntensityFor delegate.
  const condSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'conditions.mjs'), 'utf8');
  // The vm has no module loader, so the sandbox must stand in for the file's
  // OWN imports. `effortGrade` is the one binding conditions.mjs pulls from
  // EffortGrade.mjs, and it resolves through the module's real export (the
  // sandbox evaluates the same source), so a drift between the import and the
  // export surfaces here rather than silently passing.
  const condSandbox = {
    window: { EffortGrade: sb.window.EffortGrade },
    console, Math, String, Number, Object, Array, JSON,
    globalThis: null,
    effortGrade: sb.window.EffortGrade.effortGrade,
  };
  condSandbox.globalThis = condSandbox;
  vm.createContext(condSandbox);
  vm.runInContext(condSrc.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, ''), condSandbox);
  const designer = (c) => condSandbox.tdIntensityFor(c);

  for (const c of cases) {
    const want = effortGrade(c);
    const label = JSON.stringify(c);
    assert(classic(c) === want, 'the classic bridge agrees for ' + label
      + ' (got ' + classic(c) + ', want ' + want + ')');
    assert(designer(c) === want, 'the designer\u2019s tdIntensityFor agrees for ' + label
      + ' (got ' + designer(c) + ', want ' + want + ')');
    // The deployed draft shape must not change the answer either.
    assert(classic(deployed(c)) === want || c.activity === undefined,
      'the bridge reads the deployed draft shape the same way for ' + label);
  }

  // The predicates the hydration + pace readers use must agree too, through
  // both access paths.
  for (const c of cases) {
    assert(sb.window.EffortGrade.isHighEffort(c) === isHighEffort(c),
      'isHighEffort agrees through the bridge for ' + JSON.stringify(c));
  }

  console.log('\nEffortGrade: ' + passed + ' passed, ' + failed + ' failed');
  if (failed) for (const f of failures) console.log('  - ' + f);
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
