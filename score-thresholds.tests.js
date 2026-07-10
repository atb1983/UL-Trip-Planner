/**
 * Unit tests for `fixtures/score-thresholds.json5` — the single source of
 * truth for every advisory / safety threshold the planner, weather
 * processor, advice engine, and situation-report view consult to color
 * alerts.
 *
 * Verifies four contracts:
 *   1. The JSON5 file parses cleanly and matches the schema documented at
 *      the top of the file (32 threshold keys, numeric values, sensible
 *      units, _meta block).
 *   2. The `server/build-html.js → inlineScoreThresholdsConfig` helper
 *      wires the inlined `<script>window.SCORE_THRESHOLDS = {...};
 *      </script>` block into every served page.
 *   3. `Config.js` overlays `window.SCORE_THRESHOLDS` onto
 *      `APP_CONSTANTS.SCORE_THRESHOLDS` at load time so every existing
 *      call site picks up the JSON5 values transparently.
 *   4. The overlay degrades cleanly: in Node test contexts (no `window`),
 *      `APP_CONSTANTS.SCORE_THRESHOLDS` keeps the pre-refactor canonical
 *      values from Config.js (no drift risk).
 *
 * Run with:    node score-thresholds.tests.js
 *              npm test  (parent package.json script runs this in addition
 *                         to the existing test suite)
 *
 * Uses the in-house `SimpleTester` to match the style of
 * advice-content.tests.js + WeatherProcessingService.tests.js + api.service
 * .tests.js — no external test framework dependency.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT_ROOT = __dirname;
const ST_JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'score-thresholds.json5');
const CONFIG_JS_PATH = path.join(PROJECT_ROOT, 'Config.js');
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
// `server/build-html.js → inlineJSON5Config` so the harness parses the file
// the same way the build does.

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

// ─── Helpers: load + evaluate Config.js in a vm sandbox ────────────────────
//
// The Config.js overlay block runs at module evaluation time, so a vm
// sandbox is the cleanest way to verify both the "with window" and "no
// window" code paths without polluting the real `globalThis`.

function loadConfigJsSandbox({ windowGlobal } = {}) {
  const src = fs.readFileSync(CONFIG_JS_PATH, 'utf8');
  // Strip GAS template tags (`<?!= include(...) ?>`) and any `<? ... ?>`
  // blocks so the vm parser doesn't choke — Config.js has none in
  // practice, but the strip matches the parse-guard pattern in
  // api.service.tests.js.
  const stripped = src.replace(/<\\?[\\s\\S]*?\\?>/g, 'null');
  // Config.js's Node branch calls `require('./server/config-loader.mjs')` in a
  // vm context. vm contexts don't have `require` by default, so we create
  // one tied to Config.js's location and inject it into the sandbox. This
  // way `require('./server/config-loader.mjs')` resolves relative to Config.js,
  // matching the exact call site in the production overlay block.
  const Module = require('module');
  const configRequire = Module.createRequire(path.join(PROJECT_ROOT, 'Config.js'));
  // `THEME` is referenced by the COLORS getter inside APP_CONSTANTS; without
  // it the getter throws. Provide a minimal stub.
  const sandbox = {
    console,
    Math,
    require: configRequire,
    THEME: {
      GEAR_CATEGORIES: {},
      SEMANTIC: {
        TEXT_MAIN: '#000', TEXT_DIM: '#111', TEXT_MUTE: '#222', TEXT_SOFT: '#333',
        BORDER_LIGHT: '#444', BG_GLASS: '#555', HIGHLIGHT: '#ff0',
      },
    },
  };
  if (windowGlobal) sandbox.window = windowGlobal;
  vm.createContext(sandbox);
  // Top-level `const APP_CONSTANTS = {...}` in a vm context does NOT attach
  // to the context object (it lives in the context's lexical scope). Append
  // an explicit export so the tests below can read it via sandbox.APP_CONSTANTS.
  vm.runInContext(stripped + '\n;this.APP_CONSTANTS = APP_CONSTANTS;\nthis.SCORE_THRESHOLDS = APP_CONSTANTS.SCORE_THRESHOLDS;\n', sandbox);
  return sandbox;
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

  // ─── 2. Top-level shape: all 32 threshold keys present ─────────────────
  // These keys map 1:1 onto the keys Config.js had hard-coded at line
  // 185+. Any rename or omission would silently break one of the 9+
  // consumer call sites; the test pin makes the breakage loud.
  await tester.group('schema: all 32 threshold keys present', (t) => {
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
      // Darkness & Visibility
      'DARK_START_PENALTY', 'OVERNIGHT_DARK_PENALTY',
      'LOW_VISIBILITY_PENALTY', 'NO_HEADLAMP_PENALTY',
      // Pack weight
      'PACK_WEIGHT_LIMIT', 'UL_TARGET_WEIGHT',
    ];
    expectedKeys.forEach(k => {
      t.assert(k in cfg, `threshold "${k}" is present (a consumer would reference it via APP_CONSTANTS.SCORE_THRESHOLDS.${k})`);
    });
    // Negative pin: catch accidental renames or a missing new threshold.
    const actualKeys = Object.keys(cfg).filter(k => k !== '_meta');
    t.assert(actualKeys.length === expectedKeys.length,
      `top-level threshold count is exactly ${expectedKeys.length} — found ${actualKeys.length}: [${actualKeys.join(', ')}]. If adding a new threshold, update expectedKeys in this test AND mirror the change in Config.js.`);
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
      '_meta.consumedBy is a non-empty array of consumer call sites (>= 5 — covers the 9+ consumers)');
  });

  // ─── 4. Per-threshold shape: every value is a finite number ─────────────
  // The planner compares these against forecast slot readings with
  // `>=`, `<`, `<=`. A non-numeric value would throw a TypeError at the
  // first comparison — pin the type so a future edit that accidentally
  // quotes a number ("15" vs 15) is caught here, not in production.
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
  // Pre-refactor values are positive (thresholds + penalties + factors).
  // A negative WIND_ADVISORY or a SEVERITY_PENALTY of 5000 would silently
  // break the briefing colour ramp. Pin the obvious sanity bounds.
  await tester.group('schema: sanity bounds on key thresholds', (t) => {
    const cfg = parseStJson5(ST_JSON5_PATH);
    t.assert(cfg.WIND_ADVISORY > 0 && cfg.WIND_ADVISORY < cfg.WIND_CRITICAL,
      `WIND_ADVISORY (${cfg.WIND_ADVISORY}) is positive and < WIND_CRITICAL (${cfg.WIND_CRITICAL}) — i.e. ADVISORY < CRITICAL makes sense as a colour ramp`);
    t.assert(cfg.RAIN_ADVISORY > 0 && cfg.RAIN_ADVISORY < cfg.RAIN_CRITICAL,
      `RAIN_ADVISORY (${cfg.RAIN_ADVISORY}) is positive and < RAIN_CRITICAL (${cfg.RAIN_CRITICAL})`);
    t.assert(cfg.UVI_HIGH > 0 && cfg.UVI_HIGH < cfg.UVI_EXTREME,
      `UVI_HIGH (${cfg.UVI_HIGH}) is positive and < UVI_EXTREME (${cfg.UVI_EXTREME})`);
    t.assert(cfg.SEVERITY_YELLOW_PENALTY > 0 && cfg.SEVERITY_YELLOW_PENALTY < cfg.SEVERITY_RED_PENALTY,
      `SEVERITY_YELLOW_PENALTY (${cfg.SEVERITY_YELLOW_PENALTY}) is positive and < SEVERITY_RED_PENALTY (${cfg.SEVERITY_RED_PENALTY}) — yellow should be lighter than red`);
    t.assert(cfg.THERMAL_CRITICAL_LOW < cfg.THERMAL_ADVISORY_LOW,
      `THERMAL_CRITICAL_LOW (${cfg.THERMAL_CRITICAL_LOW}) < THERMAL_ADVISORY_LOW (${cfg.THERMAL_ADVISORY_LOW}) — freezing should be colder than chilly`);
    t.assert(cfg.THERMAL_ADVISORY_HIGH_INTENSITY < cfg.THERMAL_ADVISORY_HIGH_NORMAL,
      `THERMAL_ADVISORY_HIGH_INTENSITY (${cfg.THERMAL_ADVISORY_HIGH_INTENSITY}) < THERMAL_ADVISORY_HIGH_NORMAL (${cfg.THERMAL_ADVISORY_HIGH_NORMAL}) — high-intensity activity gets the advisory at a LOWER temp`);
    t.assert(cfg.PACK_WEIGHT_LIMIT > cfg.UL_TARGET_WEIGHT,
      `PACK_WEIGHT_LIMIT (${cfg.PACK_WEIGHT_LIMIT}) > UL_TARGET_WEIGHT (${cfg.UL_TARGET_WEIGHT}) — the "amber zone" is heavier than the "UL" target`);
  });

  // ─── 6. Build script wires inlineScoreThresholdsConfig ───────────────────
  await tester.group('build script wires the inlined config', (t) => {
    const buildSrc = fs.readFileSync(BUILD_LEGACY_PIPELINE_PATH, 'utf8');
    t.assert(/function\s+inlineScoreThresholdsConfig\s*\(/.test(buildSrc),
      'server/build-html.js declares an `inlineScoreThresholdsConfig` helper (mirrors inlineNutritionConfig + inlineWeatherGearConfig + inlineAdviceContentConfig + inlineGearWeightEstimatesConfig)');
    t.assert(/inlineScoreThresholdsConfig\(/.test(buildSrc),
      'server/build-html.js calls `inlineScoreThresholdsConfig(` from processHtmlFile (so every served page gets the script tag)');
    t.assert(/'SCORE_THRESHOLDS'/.test(buildSrc),
      'server/build-html.js exposes the inlined object as window.SCORE_THRESHOLDS (matches the consumer overlay in Config.js)');
  });

  // ─── 7. Config.js overlay contract (source-level pin) ───────────────────
  // Pinned at the source level so a refactor that removes the overlay
  // block (regressing the JSON5 → APP_CONSTANTS plumbing) fails the test
  // here, BEFORE the runtime behaviour tests below.
  // NOTE: the overlay uses nested `if`s (not a `&&` chain), so the
  // guard and the global check are on SEPARATE lines in the source.
  // Each is checked independently below rather than as a single regex.
  await tester.group('Config.js overlays window.SCORE_THRESHOLDS onto APP_CONSTANTS', (t) => {
    const configSrc = fs.readFileSync(CONFIG_JS_PATH, 'utf8');
    t.assert(/typeof\s+window\s*!==\s*["']undefined["']/.test(configSrc),
      'Config.js contains a `typeof window !== "undefined"` guard (the browser-only branch)');
    t.assert(/window\.SCORE_THRESHOLDS/.test(configSrc),
      'Config.js references `window.SCORE_THRESHOLDS` (the inlined JSON5 global)');
    t.assert(/APP_CONSTANTS\.SCORE_THRESHOLDS\s*=\s*window\.SCORE_THRESHOLDS/.test(configSrc),
      'Config.js writes `APP_CONSTANTS.SCORE_THRESHOLDS = window.SCORE_THRESHOLDS` (the overlay assignment itself)');
    t.assert(configSrc.indexOf('window.SCORE_THRESHOLDS') > 0 &&
             configSrc.indexOf('window.SCORE_THRESHOLDS') > configSrc.indexOf('const APP_CONSTANTS'),
      'the overlay block sits AFTER `const APP_CONSTANTS` is defined (otherwise the assignment would throw a ReferenceError)');
  });

  // ─── 8. Config.js overlay (behavioral verification, no window) ──────────
  // In a Node test context (no `window`), the overlay's typeof guard skips
  // and the Node branch loads from `fixtures/score-thresholds.json5`
  // via the shared `server/config-loader.mjs` helper. This is the path the
  // WeatherProcessingService unit tests exercise today.
  await tester.group('Config.js overlay: no-window path loads from JSON5 via server/config-loader.mjs', (t) => {
    const sandbox = loadConfigJsSandbox({ windowGlobal: null });
    t.assert(sandbox.APP_CONSTANTS && sandbox.APP_CONSTANTS.SCORE_THRESHOLDS,
      'APP_CONSTANTS.SCORE_THRESHOLDS is defined in the no-window sandbox (loaded from JSON5 via server/config-loader.mjs)');
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY === 15,
      `APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY equals the JSON5 value 15 (got: ${sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY})`);
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.PACK_WEIGHT_LIMIT === 7.5,
      `APP_CONSTANTS.SCORE_THRESHOLDS.PACK_WEIGHT_LIMIT equals the JSON5 value 7.5 (got: ${sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.PACK_WEIGHT_LIMIT})`);
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.UL_TARGET_WEIGHT === 5.0,
      `APP_CONSTANTS.SCORE_THRESHOLDS.UL_TARGET_WEIGHT equals the JSON5 value 5.0 (got: ${sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.UL_TARGET_WEIGHT})`);
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS._meta === undefined,
      'APP_CONSTANTS.SCORE_THRESHOLDS has NO _meta key (the loader strips it — consumers iterate over keys expecting data, not metadata)');
  });

  // ─── 9. Config.js overlay (behavioral verification, with window) ───────
  // The whole point of the refactor: when the inlined JSON5 is present
  // in `window.SCORE_THRESHOLDS`, it must OVERRIDE the canonical values
  // in APP_CONSTANTS. We verify by setting a distinctive stub value
  // and confirming it lands in APP_CONSTANTS after Config.js loads.
  await tester.group('Config.js overlay: window-stub path overrides canonical values', (t) => {
    const stub = {
      WIND_ADVISORY: 999,        // distinctive stub value
      PACK_WEIGHT_LIMIT: 42.0,   // distinctive stub value
    };
    const sandbox = loadConfigJsSandbox({ windowGlobal: { SCORE_THRESHOLDS: stub } });
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY === 999,
      `APP_CONSTANTS.SCORE_THRESHOLDS picks up the stub WIND_ADVISORY=999 from window.SCORE_THRESHOLDS (got: ${sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.WIND_ADVISORY})`);
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.PACK_WEIGHT_LIMIT === 42.0,
      `APP_CONSTANTS.SCORE_THRESHOLDS picks up the stub PACK_WEIGHT_LIMIT=42.0 from window.SCORE_THRESHOLDS (got: ${sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.PACK_WEIGHT_LIMIT})`);
    // Verify the OTHER thresholds stay canonical (the stub only contains 2
    // keys; the overlay does a wholesale replacement, not a merge, so the
    // undefined stubs would be undefined). This pins the contract: the
    // overlay replaces, it does not merge.
    t.assert(sandbox.APP_CONSTANTS.SCORE_THRESHOLDS.RAIN_CRITICAL === undefined,
      'overlay is a WHOLESALE REPLACEMENT (the stub only has WIND_ADVISORY + PACK_WEIGHT_LIMIT, so RAIN_CRITICAL is undefined — a merge would keep 40)');
  });

  // ─── 10. json5-loader direct test ──────────────────────────────────────────
  // The loader is the single source of truth for Node consumers. It must:
  //   1. Read + parse the JSON5 file correctly
  //   2. Strip the optional _meta block (consumers iterate over keys expecting data)
  //   3. Return an object that matches the JSON5 content (after _meta stripping)
  // This replaces the previous parity test (which was a tautology once
  // Config.js no longer carried a mirror — the JSON5 IS the only SOT).
  await tester.group('server/config-loader.mjs: getScoreThresholds() returns clean data', (t) => {
    const { getScoreThresholds } = require('./server/config-loader.mjs');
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
