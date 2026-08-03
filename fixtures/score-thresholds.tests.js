/**
 * Unit tests for `fixtures/score-thresholds.json5` — the single source of
 * truth for every advisory / safety threshold the planner, weather
 * processor, advice engine, and situation-report view consult to color
 * alerts.
 *
 * Verifies five contracts:
 *   1. The JSON5 file parses cleanly and matches the schema documented at
 *      the top of the file (32 threshold keys, numeric values, sensible
 *      units, _meta block).
 *   2. The `server/build-html.js → inlineScoreThresholdsConfig` helper
 *      wires the inlined `<script>window.SCORE_THRESHOLDS = {...};
 *      </script>` block into every served page (browser path).
 *   3. `config-accessor.mjs` exports `getThresholds()` which is the new
 *      canonical accessor — Phase 6a §2.3 P-data break retires the
 *      hand-maintained `src/utils/Config.mjs#APP_CONSTANTS.SCORE_THRESHOLDS` mirror.
 *   4. The accessor runtime returns the JSON5 values cleanly when invoked
 *      in a Node test context (no `window` global), pinning that the new
 *      accessor does NOT silently degrade after the mirror deletion.
 *   5. The JSON5 loader (`server/config-loader.mjs → getScoreThresholds()`)
 *      returns the same data as the JSON5 file, with `_meta` stripped.
 *
 * Run with:    node fixtures/score-thresholds.tests.js
 *              npm test  (parent package.json script runs this in
 *                         addition to the existing test suite)
 *
 * Uses the in-house `SimpleTester` to match the style of
 * advice-content.tests.js + src/services/WeatherProcessingService.tests.js +
 * api.service.tests.js — no external test framework dependency.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.join(__dirname, '..');
const ST_JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'score-thresholds.json5');
const ACCESSOR_PATH = path.join(PROJECT_ROOT, 'src', 'utils', 'config-accessor.mjs');
const BUILD_LEGACY_PIPELINE_PATH = path.join(PROJECT_ROOT, 'server', 'build-legacy-pipeline.js');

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

// ─── Helpers: load + parse the JSON5 fixture ────────────────────────────────
//
// Mirrors the strip-comments + slice-from-first-{-to-last-} pattern in
// `server/build-html.js → inlineJSON5Config` so the harness parses the
// file the same way the build does.

function parseStJson5(json5Path) {
  const raw = fs.readFileSync(json5Path, 'utf8');
  let stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '');              // /* block comments */
  stripped = stripped.replace(/^\s*\/\/.*$/gm, '');                // // line comments */
  stripped = stripped.replace(/,(\s*[}\]])/g, '$1');                // trailing commas */
  const braceStart = stripped.indexOf('{');
  const braceEnd = stripped.lastIndexOf('}');
  if (braceStart < 0 || braceEnd < 0) {
    throw new Error('score-thresholds.json5: no top-level { … } object found');
  }
  const objectLiteral = stripped.slice(braceStart, braceEnd + 1);
  return new Function('return (' + objectLiteral + ');')();
}

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. File presence + parse safety ─────────────────────────────────────
  await tester.group('fixture exists + parses', (t) => {
    t.assert(fs.existsSync(ST_JSON5_PATH),
      `fixtures/score-thresholds.json5 exists at ${ST_JSON5_PATH}`);
    let cfg;
    try { cfg = parseStJson5(ST_JSON5_PATH); }
    catch (e) { t.assert(false, `parses cleanly: ${e.message}`); return; }
    t.assert(cfg && typeof cfg === 'object' && !Array.isArray(cfg),
      'parses to a plain object literal (not array, not null)');
  });

  // ─── 2. Top-level shape: all 35 threshold keys present ─────────────────────
  // These keys map 1:1 onto getter reads from the accessor (`getThresholds().${k}`).
  // Any rename or omission would silently break consumer call sites; the test
  // pin makes the breakage loud.
  await tester.group('schema: all 35 threshold keys present', (t) => {
    const cfg = parseStJson5(ST_JSON5_PATH);
    const expectedKeys = [
      // Intensity
      'INTENSITY_PENALTY',
      // Wind
      'WIND_ADVISORY', 'WIND_CRITICAL',
      'WIND_PENALTY_FACTOR_NORMAL', 'WIND_PENALTY_FACTOR_HIGH',
      // Rain
      'RAIN_ADVISORY', 'RAIN_CRITICAL', 'RAIN_PENALTY_FACTOR',
      // Temperature / Wind shifts
      'TEMP_SHIFT_THRESHOLD', 'TEMP_SHIFT_PENALTY',
      'WIND_SHIFT_THRESHOLD', 'WIND_SHIFT_PENALTY',
      // Severity penalties
      'SEVERITY_RED_PENALTY', 'SEVERITY_YELLOW_PENALTY',
      // Thermal
      'THERMAL_CRITICAL_HIGH', 'THERMAL_CRITICAL_LOW',
      'THERMAL_FEEL_LOW',
      'THERMAL_ADVISORY_LOW', 'THERMAL_ADVISORY_HIGH_NORMAL', 'THERMAL_ADVISORY_HIGH_INTENSITY',
      // UV
      'UVI_HIGH', 'UVI_EXTREME', 'UVI_PENALTY_HIGH', 'UVI_PENALTY_EXTREME',
      // Radiant Heat
      'RADIANT_HEAT_TEMP', 'RADIANT_HEAT_PENALTY',
      // Humidity-Augmented Heat
      'HUMIDITY_HEAT_TEMP', 'HUMIDITY_HIGH_PCT', 'HUMIDITY_HEAT_PENALTY',
      // Darkness & Visibility
      'DARK_START_PENALTY', 'OVERNIGHT_DARK_PENALTY',
      'LOW_VISIBILITY_PENALTY', 'NO_HEADLAMP_PENALTY',
      // Pack weight
      'PACK_WEIGHT_LIMIT', 'UL_TARGET_WEIGHT',
    ];
    expectedKeys.forEach(k => {
      t.assert(k in cfg, `threshold "${k}" is present (consumers reference via getThresholds().${k})`);
    });
    // Negative pin: catch accidental renames or a missing new threshold.
    const actualKeys = Object.keys(cfg).filter(k => k !== '_meta');
    t.assert(actualKeys.length === expectedKeys.length,
      `top-level threshold count is exactly ${expectedKeys.length} — found ${actualKeys.length}: [${actualKeys.join(', ')}]. If adding a new threshold, update expectedKeys in this test.`);
  });

  // ─── 3. _meta fields ─────────────────────────────────────────────────────
  await tester.group('schema: _meta fields', (t) => {
    const cfg = parseStJson5(ST_JSON5_PATH);
    t.assert(typeof cfg._meta === 'object' && cfg._meta !== null,
      '_meta is a plain object');
    t.assert(typeof cfg._meta.description === 'string' && cfg._meta.description.length > 0,
      '_meta.description is a non-empty string');
    t.assert(typeof cfg._meta.schemaVersion === 'string' && cfg._meta.schemaVersion.length > 0,
      '_meta.schemaVersion is a non-empty string (e.g. "1.0.0")');
    t.assert(typeof cfg._meta.units === 'object' && cfg._meta.units !== null,
      '_meta.units is a plain object (WIND, RAIN, THERMAL, UVI, PENALTY, WEIGHT)');
    t.assert(Array.isArray(cfg._meta.consumedBy) && cfg._meta.consumedBy.length >= 5,
      '_meta.consumedBy is a non-empty array of consumer call sites (>= 5)');
  });

  // ─── 4. Per-threshold shape: every value is a finite number ─────────────
  await tester.group('schema: per-threshold values are finite numbers', (t) => {
    const cfg = parseStJson5(ST_JSON5_PATH);
    const keys = Object.keys(cfg).filter(k => k !== '_meta');
    keys.forEach(k => {
      const v = cfg[k];
      t.assert(typeof v === 'number' && Number.isFinite(v),
        `"${k}" is a finite number (got: ${typeof v} ${JSON.stringify(v)})`);
    });
  });

  // ─── 5. Sanity bounds (catch the obvious sign/typo errors) ──────────────
  await tester.group('schema: sanity bounds on key thresholds', (t) => {
    const cfg = parseStJson5(ST_JSON5_PATH);
    t.assert(cfg.WIND_ADVISORY > 0 && cfg.WIND_ADVISORY < cfg.WIND_CRITICAL,
      `WIND_ADVISORY (${cfg.WIND_ADVISORY}) is positive and < WIND_CRITICAL (${cfg.WIND_CRITICAL})`);
    t.assert(cfg.RAIN_ADVISORY > 0 && cfg.RAIN_ADVISORY < cfg.RAIN_CRITICAL,
      `RAIN_ADVISORY (${cfg.RAIN_ADVISORY}) is positive and < RAIN_CRITICAL (${cfg.RAIN_CRITICAL})`);
    t.assert(cfg.UVI_HIGH > 0 && cfg.UVI_HIGH < cfg.UVI_EXTREME,
      `UVI_HIGH (${cfg.UVI_HIGH}) is positive and < UVI_EXTREME (${cfg.UVI_EXTREME})`);
    t.assert(cfg.SEVERITY_YELLOW_PENALTY > 0 && cfg.SEVERITY_YELLOW_PENALTY < cfg.SEVERITY_RED_PENALTY,
      `SEVERITY_YELLOW_PENALTY (${cfg.SEVERITY_YELLOW_PENALTY}) is positive and < SEVERITY_RED_PENALTY (${cfg.SEVERITY_RED_PENALTY})`);
    t.assert(cfg.THERMAL_CRITICAL_LOW < cfg.THERMAL_ADVISORY_LOW,
      `THERMAL_CRITICAL_LOW (${cfg.THERMAL_CRITICAL_LOW}) < THERMAL_ADVISORY_LOW (${cfg.THERMAL_ADVISORY_LOW})`);
    t.assert(cfg.THERMAL_ADVISORY_HIGH_INTENSITY < cfg.THERMAL_ADVISORY_HIGH_NORMAL,
      `THERMAL_ADVISORY_HIGH_INTENSITY (${cfg.THERMAL_ADVISORY_HIGH_INTENSITY}) < THERMAL_ADVISORY_HIGH_NORMAL (${cfg.THERMAL_ADVISORY_HIGH_NORMAL})`);
    t.assert(cfg.PACK_WEIGHT_LIMIT > cfg.UL_TARGET_WEIGHT,
      `PACK_WEIGHT_LIMIT (${cfg.PACK_WEIGHT_LIMIT}) > UL_TARGET_WEIGHT (${cfg.UL_TARGET_WEIGHT})`);
  });

  // ─── 6. Build script wires inlineScoreThresholdsConfig ───────────────────
  await tester.group('build script wires the inlined config', (t) => {
    const buildSrc = fs.readFileSync(BUILD_LEGACY_PIPELINE_PATH, 'utf8');
    t.assert(/function\s+inlineScoreThresholdsConfig\s*\(/.test(buildSrc),
      'server/build-html.js declares an `inlineScoreThresholdsConfig` helper (mirrors inlineNutritionConfig + inlineWeatherGearConfig + inlineAdviceContentConfig + inlineGearWeightEstimatesConfig)');
    t.assert(/inlineScoreThresholdsConfig\(/.test(buildSrc),
      'server/build-html.js calls `inlineScoreThresholdsConfig(` from processHtmlFile (so every served page gets the script tag)');
    t.assert(/'SCORE_THRESHOLDS'/.test(buildSrc),
      'server/build-html.js exposes the inlined object as window.SCORE_THRESHOLDS (matches the accessor browser-branch in config-accessor.mjs)');
  });

  // ─── 7. config-accessor.mjs source-level pin (Phase 6a §2.3 P-data) ─────
  // Pinned at the source level so a refactor that drops the accessor's
  // exports (regressing the consumer wiring) fails the test here BEFORE
  // the runtime behaviour tests below.
  await tester.group('config-accessor.mjs: file presence + exports', (t) => {
    t.assert(fs.existsSync(ACCESSOR_PATH),
      `config-accessor.mjs exists at ${ACCESSOR_PATH}`);
    const src = fs.readFileSync(ACCESSOR_PATH, 'utf8');
    t.assert(/export\s+function\s+getThresholds\s*\(/.test(src),
      'config-accessor.mjs exports a `getThresholds` named export (read by the 4 SCORE_THRESHOLDS consumers)');
    t.assert(/export\s+function\s+getGearEstimates\s*\(/.test(src),
      'config-accessor.mjs exports a `getGearEstimates` named export (read by MissionPlanner)');
    t.assert(/APP_CONSTANTS\.(SCORE_THRESHOLDS|GEAR_WEIGHT_ESTIMATES)/.test(src) === false,
      'config-accessor.mjs does NOT re-introduce the prior APP_CONSTANTS mirror (P-data regression pin)');
    t.assert(/['"]\.\.\/\.\.\/server\/config-loader\.mjs['"]/.test(src),
      'config-accessor.mjs references `../../server/config-loader.mjs` as the Node-side JSON5 reader');
    t.assert(/['"]\.\.\/\.\.\/server\/config-loader\.mjs['"]/.test(src) &&
             src.indexOf('await') >= 0,
      'config-accessor.mjs uses top-level await for the dual-mode init (so consumers can read synchronously after accessor module-load)');
  });

  // ─── 8. config-accessor runtime (no-window Node path) ─────────────────────
  // Phase 6a §2.3 closeout: with the src/utils/Config.mjs mirror RETIRED, the only
  // path for Node consumers to read thresholds is via config-accessor.mjs.
  // This test pins that getThresholds() returns the JSON5 values cleanly
  // when invoked in a Node test context (no `window` global). Failure here
  // means a future accessor refactor has broken the Node reading path —
  // silence in production would be worse than a loud test failure.
  await tester.group('config-accessor.mjs: getThresholds() returns JSON5 data in Node', async (t) => {
    let accessor;
    try {
      accessor = await import('../src/utils/config-accessor.mjs');
    } catch (e) {
      t.assert(false, `import('../src/utils/config-accessor.mjs') failed: ${e.message}`);
      return;
    }
    let T;
    try {
      T = accessor.getThresholds();
    } catch (e) {
      t.assert(false, `accessor.getThresholds() threw: ${e.message}`);
      return;
    }
    t.assert(T && typeof T === 'object' && !Array.isArray(T),
      'accessor.getThresholds() returns a plain object (not array, not null)');
    t.assert(T._meta === undefined,
      'accessor.getThresholds() STRIPS the _meta block (config-loader.mjs deletes it on parse; consumers iterate expecting data)');
    t.assert(T.WIND_ADVISORY === 15,
      `WIND_ADVISORY === 15 (got: ${T.WIND_ADVISORY}) — accessor round-trips JSON5 cleanly`);
    t.assert(T.PACK_WEIGHT_LIMIT === 7.5,
      `PACK_WEIGHT_LIMIT === 7.5 (got: ${T.PACK_WEIGHT_LIMIT})`);
    t.assert(T.UL_TARGET_WEIGHT === 5.0,
      `UL_TARGET_WEIGHT === 5.0 (got: ${T.UL_TARGET_WEIGHT})`);
    t.assert(Object.keys(T).length >= 32,
      `accessor exposes >= 32 keys (got: ${Object.keys(T).length})`);
  });

  // ─── 9. json5-loader direct test ──────────────────────────────────────────
  // The loader is the single source of truth for Node consumers. It must:
  //   1. Read + parse the JSON5 file correctly
  //   2. Strip the optional _meta block (consumers iterate over keys expecting data)
  //   3. Return an object that matches the JSON5 content (after _meta stripping)
  // This is the upstream of config-accessor.mjs's Node path; we pin both
  // surfaces independently so a regression in either layer is caught locally.
  await tester.group('server/config-loader.mjs: getScoreThresholds() returns clean data', (t) => {
    const { getScoreThresholds } = require('../server/config-loader.mjs');
    const loaded = getScoreThresholds();
    const raw = parseStJson5(ST_JSON5_PATH);

    t.assert(loaded && typeof loaded === 'object' && !Array.isArray(loaded),
      'getScoreThresholds() returns a plain object');
    t.assert(loaded._meta === undefined,
      'getScoreThresholds() STRIPS the _meta block (consumers iterate over keys expecting data, not metadata)');
    t.assert(Object.keys(loaded).length === Object.keys(raw).length - 1,
      `loaded object has ${Object.keys(raw).length - 1} keys (JSON5 has ${Object.keys(raw).length} including _meta; got ${Object.keys(loaded).length})`);
    // Verify a representative value matches the JSON5 content
    t.assert(loaded.WIND_ADVISORY === raw.WIND_ADVISORY,
      `WIND_ADVISORY matches JSON5: loaded=${loaded.WIND_ADVISORY}, JSON5=${raw.WIND_ADVISORY}`);
    t.assert(loaded.PACK_WEIGHT_LIMIT === raw.PACK_WEIGHT_LIMIT,
      `PACK_WEIGHT_LIMIT matches JSON5: loaded=${loaded.PACK_WEIGHT_LIMIT}, JSON5=${raw.PACK_WEIGHT_LIMIT}`);
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
