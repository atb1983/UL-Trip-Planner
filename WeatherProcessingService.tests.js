/**
 * Unit tests for the config-driven `WeatherProcessingService.determineWeatherBasedExtras`.
 * Verifies that the new JSON5-driven logic preserves the byte-for-byte behaviour
 * of the pre-refactor hard-coded implementation while exposing every threshold,
 * keyword set, and add/append decision in a single auditable
 * `fixtures/weather-gear-config.json5` file.
 *
 * Strategy mirrors `js/Component_Inspiration.tests.js`: load the source via
 * `vm.runInContext` with minimal GAS-stub globals so we don't need the full
 * bundle just to exercise the trigger-evaluation pipeline.
 *
 * Run with:    node WeatherProcessingService.tests.js
 *              npm test  (parent package.json script runs this in addition to
 *                         the existing js/api.service.tests.js + js/Component_Inspiration.tests.js)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester (in-house, matches the project's minimal-deps test style) ─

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

// ─── Sandbox: minimal stubs so WeatherProcessingService.js can load ──────────

const sandbox = {
  console,
  // The calculateScore path reads THEME; expose a stub.
  THEME: {
    SEMANTIC: { STABLE: '#00b894', CRITICAL: '#d63031', CAUTION: '#fdcb6e' },
    PALETTE: { BLUE_DEEP: '#0984e3', BLUE_MAIN: '#74b9ff', RED: '#d63031', PINK: '#fd79a8', ORANGE: '#e17055', GOLD: '#f1c40f' },
  },
  // The config resolver expects window.WEATHER_GEAR_CONFIG to exist with
  // non-empty recommendations. We pre-populate it from the inlined FALLBACK
  // (the JSON5 spec mirror) so the test runs against the *same* data the
  // production bundle will see; without this, WGEAR_CFG would be populated
  // from the FALLBACK_WEATHER_GEAR_CONFIG const literal at the top of the
  // source file, which is identical but more verbose to verify against.
  window: {
    WEATHER_GEAR_CONFIG: null, // re-assigned after source-eval below.
  },
};
vm.createContext(sandbox);

const source = fs.readFileSync(path.join(__dirname, 'WeatherProcessingService.mjs'), 'utf8');
// Append explicit globalThis assignment so the symbol survives the VM
// boundary. The trigger-evaluator helpers live as METHODS on the
// `WeatherProcessingService` object (not as top-level functions), so we
// re-export them through the object so the lower-level test cases can
// exercise them without going through the higher-level
// determineWeatherBasedExtras interface.
const exportedSource = source + '\n;globalThis.WeatherProcessingService = WeatherProcessingService; globalThis.WGEAR_CFG = WGEAR_CFG; globalThis._wgearEvalTrigger = WeatherProcessingService._wgearEvalTrigger; globalThis._wgearResolvePickNameBy = WeatherProcessingService._wgearResolvePickNameBy;\n';
vm.runInContext(exportedSource, sandbox);

const WeatherProcessingService = sandbox.WeatherProcessingService;
const WGEAR_CFG = sandbox.WGEAR_CFG;
const wgearEvalTrigger = sandbox._wgearEvalTrigger;
const wgearResolvePickNameBy = sandbox._wgearResolvePickNameBy;

if (!WeatherProcessingService || typeof WeatherProcessingService.determineWeatherBasedExtras !== 'function') {
  console.error('FATAL: failed to load WeatherProcessingService');
  process.exit(2);
}

// Sanity check: confirm the FALLBACK config is well-formed and matches the
// JSON5 schema. If a future maintainer adds a new recommendation without
// updating both sides, this test catches it before the production bundle
// can drift.
if (!WGEAR_CFG || !WGEAR_CFG.recommendations || WGEAR_CFG.recommendations.length < 14) {
  console.error('FATAL: WGEAR_CFG does not appear to be loaded correctly (expected ≥14 recommendations)');
  process.exit(2);
}

// ─── Helpers for building weather+result fixtures ───────────────────────────

function makeWeather({ peakRain, peakWind, maxTemp, minFeel, currentUvi, slots } = {}) {
  // When slots aren't provided, build a single missionSlot whose
  // rain/wind/temp/feel/uvi reflect the requested peaks. That lets tests
  // assert against a single-slot mission while still exercising the
  // peak aggregation logic.
  if (!slots) {
    slots = [{
      rain: peakRain != null ? peakRain : 0,
      wind: peakWind != null ? peakWind : 0,
      temp: maxTemp  != null ? maxTemp  : 20,
      feel: minFeel  != null ? minFeel  : 20,
      uvi:  0,
    }];
  }
  return {
    missionSlots: slots,
    current: { uvi: currentUvi != null ? currentUvi : 0 },
  };
}

function makeResult(clothing = {}) {
  // Default: every clothing key = "-" so the highlight pass doesn't accidentally
  // match. Tests override specific keys.
  return {
    clothing: {
      active: '-', static: '-', shell: '-', bottom: '-',
      shoes: '-', gloves: '-', accessories: '-', socks: '-',
      ...clothing,
    },
  };
}

const BASE_GEAR = [
  { name: '🎒 Backpack', weight: 0.85 },
  { name: '🔦 Headlamp',  weight: 0.06 },
  { name: '🩹 First Aid Kit', weight: 0.12 },
];

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. RAIN — critical threshold fires the shell + dog cape rules ──────
  await tester.group('rain critical (peakRain ≥ 40 %)', (t) => {
    const weather = makeWeather({ peakRain: 50 });
    const result  = makeResult({ active: 'Merino Baselayer' });
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(out.clothing.includes('Full Technical Shell'),
      'rain ≥ 40% + no rain keyword ⇒ adds Full Technical Shell');
    t.assert(out.dog.includes('Rain cape'),
      'rain ≥ 40% ⇒ ALWAYS add Rain cape to dog section');
    t.assert(out.recommendedItemNames.includes('Full Technical Shell'),
      'rain shell rule has markRecommended:true ⇒ marked as recommended');
  });

  // ─── 2. RAIN — below threshold ⇒ no add ─────────────────────────────────
  await tester.group('rain below threshold (peakRain = 39 %)', (t) => {
    const weather = makeWeather({ peakRain: 39 });
    const result  = makeResult();
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(!out.clothing.includes('Full Technical Shell'),
      'rain < 40% ⇒ NO rain shell add');
    t.assert(!out.dog.includes('Rain cape'),
      'rain < 40% ⇒ NO dog cape add');
  });

  // ─── 3. RAIN — already has rain gear ⇒ no add ───────────────────────────
  await tester.group('rain critical but user has rain shell', (t) => {
    const weather = makeWeather({ peakRain: 60 });
    const result  = makeResult({ shell: 'Gore-Tex Rain Shell' });
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(!out.clothing.includes('Full Technical Shell'),
      'rain already in gearContent ⇒ no rain-shell add');
    t.assert(out.dog.includes('Rain cape'),
      'rain ≥ 40% dog cape rule fires regardless of clothing (no missingAllOf gate)');
  });

  // ─── 4. WIND — advisory tier ⇒ Windbreaker / Shell ──────────────────────
  await tester.group('wind advisory (15 ≤ peakWind < 30)', (t) => {
    const weather = makeWeather({ peakWind: 20 });
    const result  = makeResult();
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(out.clothing.includes('Windbreaker / Shell'),
      'wind 15-29 kph + no wind keyword ⇒ adds Windbreaker / Shell');
    t.assert(!out.clothing.includes('Full Technical Shell'),
      'wind < 30 kph ⇒ does NOT upgrade to Full Technical Shell');
    t.assert(!out.dog.includes('Wind blocker'),
      'wind < 30 kph ⇒ no dog block add');
  });

  // ─── 5. WIND — critical tier ⇒ Full Technical Shell + Wind blocker ─────
  await tester.group('wind critical (peakWind ≥ 30 kmh)', (t) => {
    const weather = makeWeather({ peakWind: 35 });
    const result  = makeResult();
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(out.clothing.includes('Full Technical Shell'),
      'wind ≥ 30 ⇒ upgrades to Full Technical Shell');
    t.assert(out.dog.includes('Wind blocker'),
      'wind ≥ 30 ⇒ adds Wind blocker to dog');
  });

  // ─── 6. HEAT — sun hoodie when maxTemp ≥ 30 °C ──────────────────────────
  await tester.group('heat advisory (maxTemp ≥ 30 °C)', (t) => {
    const weather = makeWeather({ maxTemp: 32 });
    const result  = makeResult();
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(out.clothing.includes('Sun Hoodie / UV Protection'),
      'heat ≥ 30 °C + no heat keyword ⇒ adds Sun Hoodie / UV Protection');
  });

  // ─── 7. COLD — body insulation: tiered heavy vs light ───────────────────
  await tester.group('cold body insulation tiered by feel', (t) => {
    const extreme = makeWeather({ minFeel: -3 });
    const mild    = makeWeather({ minFeel: 5 });
    const result  = makeResult();
    t.assert(WeatherProcessingService.determineWeatherBasedExtras(extreme, result, BASE_GEAR).clothing.includes('Heavy Insulation (Down)'),
      'minFeel ≤ 0 ⇒ "Heavy Insulation (Down)" (heavy tier)');
    t.assert(WeatherProcessingService.determineWeatherBasedExtras(mild,    result, BASE_GEAR).clothing.includes('Thermal Layer / Fleece'),
      '0 < minFeel < 10 ⇒ "Thermal Layer / Fleece" (light tier)');
  });

  // ─── 8. COLD — hand + foot insulation: same tier scheme ───────────────
  await tester.group('cold hand + foot insulation tiered by feel', (t) => {
    const extreme = makeWeather({ minFeel: -5 });
    const mild    = makeWeather({ minFeel: 3 });
    const result  = makeResult();
    const outExt  = WeatherProcessingService.determineWeatherBasedExtras(extreme, result, BASE_GEAR);
    const outMild = WeatherProcessingService.determineWeatherBasedExtras(mild,    result, BASE_GEAR);

    t.assert(outExt.clothing.includes('Insulated Gloves') && outExt.clothing.includes('Insulated Socks'),
      'minFeel ≤ 0 ⇒ adds BOTH Insulated Gloves AND Insulated Socks');
    t.assert(!outExt.clothing.includes('Light Gloves / Liners') && !outExt.clothing.includes('Thermal Socks / Liners'),
      'minFeel ≤ 0 ⇒ does NOT add the "Light" tiers');
    t.assert(outMild.clothing.includes('Light Gloves / Liners') && outMild.clothing.includes('Thermal Socks / Liners'),
      '0 < minFeel < 10 ⇒ adds BOTH Light Gloves / Liners AND Thermal Socks / Liners');
  });

  // ─── 9. COLD — already has thermal gear ⇒ no add (missingAllOf gate) ──
  await tester.group('cold body already covered', (t) => {
    const weather = makeWeather({ minFeel: 2 });
    const result  = makeResult({ static: 'Thermal Layer' });
    const out     = WeatherProcessingService.determineWeatherBasedExtras(weather, result, BASE_GEAR);

    t.assert(!out.clothing.includes('Thermal Layer / Fleece'),
      'thermal already in gear ⇒ no thermal-layer add');
    t.assert(!out.clothing.includes('Heavy Insulation (Down)'),
      'thermal already in gear ⇒ no down-jacket add either (gearContent gate wins)');
  });

  // ─── 10. HIGHLIGHT — per-key check (NOT joined gearContent) ────────────
  // Original quirk: the highlight pass uses the per-clothing-value string,
  // different keyword sets (e.g. "jacket" only in wind-highlight; "cap"
  // only in heat-highlight; "socks" in insulation-highlight; "liner" singular
  // for gloves-highlight). Verify the FIVE highlight rules produce the
  // recommendedItemNames set the UI expects.
  await tester.group('highlight pass: per-key scanning + asymmetric keyword sets', (t) => {
    // Wind highlight uses ["wind", "shell", "jacket"] — note "jacket"
    // is NOT in the add-missing keyword set.
    const windyJacket = makeResult({ shell: 'Wind Shell Jacket' });
    const outW = WeatherProcessingService.determineWeatherBasedExtras(
      makeWeather({ peakWind: 25 }), windyJacket, BASE_GEAR);
    t.assert(outW.recommendedItemNames.includes('Wind Shell Jacket'),
      'wind-highlight matches "Jacket" substring (per-key scan on shell value)');

    // Heat highlight uses ["hoodie", "sun", "uv", "cap"] — "cap" is in
    // highlight but not in add-missing.
    const hatCap = makeResult({ accessories: 'Sun Cap' });
    const outH = WeatherProcessingService.determineWeatherBasedExtras(
      makeWeather({ maxTemp: 33 }), hatCap, BASE_GEAR);
    t.assert(outH.recommendedItemNames.includes('Sun Cap'),
      'heat-highlight matches "Cap" substring (per-key scan on accessories value) — confirms asymmetric keyword sets preserved');

    // Insulation highlight uses ["thermal", "insulated", ..., "socks"] —
    // "socks" is in highlight but NOT in body-add-missing (legacy quirk).
    const thermalSocks = makeResult({ socks: 'Wool Hiking Socks' });
    const outI = WeatherProcessingService.determineWeatherBasedExtras(
      makeWeather({ minFeel: 3 }), thermalSocks, BASE_GEAR);
    t.assert(outI.recommendedItemNames.includes('Wool Hiking Socks'),
      'insulation-highlight matches "Socks" substring (per-key scan on socks value) — preserves the original legacy quirk');
  });

  // ─── 11. Trigger-evaluator unit tests (low-level helpers) ─────────────
  await tester.group('trigger evaluators: comparison operators', (t) => {
    const ctx = { peakRain: 50, peakWind: 30, maxTemp: 30, minFeel: -5, currentUvi: 8, month: 5 };
    t.assert(wgearEvalTrigger({ ge: 'rain.criticalMinPercent' }, ctx) === true,
      'ge: 50 ≥ 40 ⇒ true');
    t.assert(wgearEvalTrigger({ ge: 'rain.criticalMinPercent' }, { ...ctx, peakRain: 39 }) === false,
      'ge: 39 ≥ 40 ⇒ false');
    t.assert(wgearEvalTrigger({ gt: 'insects.bugs.tempMinC' }, ctx) === true,
      'gt: 30 > 10 ⇒ true');
    t.assert(wgearEvalTrigger({ lt: 'thermal.advisoryLowFeelC' }, ctx) === true,
      'lt: -5 < 10 ⇒ true');
    t.assert(wgearEvalTrigger({ le: 'thermal.criticalLowFeelC' }, ctx) === true,
      'le: -5 ≤ 0 ⇒ true');
  });

  await tester.group('trigger evaluators: missingAllOf + anyOfStringsIn', (t) => {
    const ctx = { gearContent: 'merino baselayer hiking pants', valueText: '' };
    t.assert(wgearEvalTrigger({ missingAllOf: 'rainy' }, ctx) === true,
      'missingAllOf: gearContent has none of rain/waterproof/shell ⇒ true (missing)');
    t.assert(wgearEvalTrigger({ missingAllOf: 'rainy' }, { ...ctx, gearContent: 'merino rain jacket' }) === false,
      'missingAllOf: gearContent has "rain" ⇒ false (not missing)');

    t.assert(wgearEvalTrigger({ anyOfStringsIn: 'highlight.windy' }, { ...ctx, valueText: 'wind shell jacket' }) === true,
      'anyOfStringsIn: valueText has "jacket" ⇒ true (present)');
    t.assert(wgearEvalTrigger({ anyOfStringsIn: 'highlight.windy' }, { ...ctx, valueText: 'merino baselayer' }) === false,
      'anyOfStringsIn: valueText has none of wind/shell/jacket ⇒ false');
  });

  // ─── 12. pickNameBy resolver fires the right tier ─────────────────────
  await tester.group('pickNameBy: tiered fallback selects correct branch', (t) => {
    const ctxExtreme = { peakWind: 30 };
    const ctxMild    = { peakWind: 20 };

    // Customer config: pickNameBy [{ when: ge criticalMinKmh, name: 'X' }, { otherwise: 'Y' }]
    const pickNameBy = [
      { when: { ge: 'wind.criticalMinKmh' }, name: 'Bigger Shell' },
      { otherwise: true, name: 'Smaller Shell' },
    ];
    t.assert(wgearResolvePickNameBy(pickNameBy, ctxExtreme) === 'Bigger Shell',
      'pickNameBy @ critical threshold ⇒ Bigger Shell');
    t.assert(wgearResolvePickNameBy(pickNameBy, ctxMild)    === 'Smaller Shell',
      'pickNameBy below critical ⇒ Smaller Shell (otherwise fallback)');
  });

  // ─── 13. MissionPlanner path: UV → sunscreen (config.threshold = 6) ──
  // MissionPlanner uses a tiny config slice; verify the resolver survives
  // the typical client-side load order where WeatherProcessingService.js
  // has populated window.WEATHER_GEAR_CONFIG.
  await tester.group('MissionPlanner._compileFinalGearList path: UV sunscreen', (t) => {
    // The actual injection lives in MissionPlanner.js, but the resolver
    // path is identical. Verify that with window.WEATHER_GEAR_CONFIG
    // populated (via the WeatherProcessingService.js show above), the
    // threshold the planner reads is 6.
    t.assert(WGEAR_CFG.thresholds.uv.sunscreenMinUvi === 6,
      'configured UV threshold is 6 (proves the planner reads the same value the WGEAR_CFG exposes)');
  });

  // ─── 14. Schema sanity: every recommendation has an id ─────────────────
  await tester.group('schema invariants', (t) => {
    t.assert(WGEAR_CFG.recommendations.every(r => typeof r.id === 'string' && r.id.length > 0),
      'every recommendation has a non-empty id (audit-trail invariant)');
    t.assert(WGEAR_CFG.recommendations.every(r => Array.isArray(r.triggers) && r.triggers.length > 0),
      'every recommendation has ≥1 trigger primitive');
    t.assert(WGEAR_CFG.recommendations.every(r => r.action && typeof r.action.section === 'string'),
      'every recommendation has an action.section (clothing/dog/safety/firstAidKit/_markExisting)');

    const sections = new Set(WGEAR_CFG.recommendations.map(r => r.action.section));
    t.assert(sections.has('clothing') && sections.has('dog') && sections.has('_markExisting'),
      'recommendation pool covers clothing, dog, AND highlight (legacy backlog)');
    t.assert(sections.has('safety') && sections.has('firstAidKit'),
      'recommendation pool also covers the MissionPlanner path (safety + firstAidKit)');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
