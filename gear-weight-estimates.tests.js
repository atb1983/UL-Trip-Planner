/**
 * Unit tests for `fixtures/gear-weight-estimates.json5` — the single source
 * of truth for per-item weight (kg) + icon (emoji) lookups used by the
 * gear planner.
 *
 * Verifies four contracts:
 *   1. The JSON5 file parses cleanly and matches the schema documented at
 *      the top of the file (11 numbered categories, per-item `{ weight,
 *      icon }` shape, positive numeric weights, non-empty emoji strings).
 *   2. The `server/build-html.js → inlineGearWeightEstimatesConfig` helper
 *      wires the inlined `<script>window.GEAR_WEIGHT_ESTIMATES = {...};
 *      </script>` block into every served page.
 *   3. `Config.js` overlays `window.GEAR_WEIGHT_ESTIMATES` onto
 *      `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` at load time so every
 *      existing call site picks up the JSON5 values transparently.
 *   4. The overlay degrades cleanly: in Node test contexts (no `window`),
 *      `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` keeps the pre-refactor
 *      canonical values from Config.js (no drift risk).
 *
 * Run with:    node gear-weight-estimates.tests.js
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
const GWE_JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'gear-weight-estimates.json5');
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

function parseGweJson5(json5Path) {
  const raw = fs.readFileSync(json5Path, 'utf8');
  let stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '');              // /* block comments */
  stripped = stripped.replace(/^\s*\/\/.*$/gm, '');                // // line comments */
  stripped = stripped.replace(/,(\s*[}\]])/g, '$1');                // trailing commas */
  const braceStart = stripped.indexOf('{');
  const braceEnd = stripped.lastIndexOf('}');
  if (braceStart < 0 || braceEnd < 0) {
    throw new Error('gear-weight-estimates.json5: no top-level { … } object found');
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
  // Strip GAS template tags (`<?!= include(...) ?>`) and any `<? ... ?>` blocks
  // so the vm parser doesn't choke — Config.js has none in practice, but the
  // strip matches the parse-guard pattern in api.service.tests.js.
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
  vm.runInContext(stripped + '\n;this.APP_CONSTANTS = APP_CONSTANTS;\nthis.GEAR_WEIGHT_ESTIMATES = APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES;\n', sandbox);
  return sandbox;
}

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. File presence + parse safety ─────────────────────────────────────
  await tester.group('fixture exists + parses', (t) => {
    t.assert(fs.existsSync(GWE_JSON5_PATH),
      `fixtures/gear-weight-estimates.json5 exists at ${GWE_JSON5_PATH}`);
    let cfg;
    try { cfg = parseGweJson5(GWE_JSON5_PATH); }
    catch (e) { t.assert(false, `parses cleanly: ${e.message}`); return; }
    t.assert(cfg && typeof cfg === 'object' && !Array.isArray(cfg),
      'parses to a plain object literal (not array, not null)');
  });

  // ─── 2. Top-level shape: 11 numbered categories + _meta ─────────────────
  await tester.group('schema: top-level shape (11 numbered categories + _meta)', (t) => {
    const cfg = parseGweJson5(GWE_JSON5_PATH);
    t.assert('_meta' in cfg, '_meta block is present (drives the editor cheat-sheet at the top of the file)');
    t.assert(typeof cfg._meta === 'object' && cfg._meta !== null,
      '_meta is a plain object');

    const expectedCategories = [
      '01. Clothing - Layer 1 (Thermal)',
      '02. Clothing - Layer 2 (Insulation)',
      '03. Clothing - Layer 3 (Outer)',
      '04. Clothing - Bottoms',
      '05. Clothing - Extremities',
      '06. Footwear',
      '07. Essentials - Safety',
      '08. Essentials - Electronics',
      '09. Shelter & Sleep',
      '10. Packs',
      '11. Hydration & Cooking',
    ];
    expectedCategories.forEach(cat => {
      t.assert(cat in cfg, `category "${cat}" is present (drives All Gear Manager + Logic Tuner dropdown ordering)`);
    });
    // Negative pin: catch accidental renames or a missing new category.
    const actualCategories = Object.keys(cfg).filter(k => k !== '_meta');
    t.assert(actualCategories.length === expectedCategories.length,
      `top-level category count is exactly ${expectedCategories.length} — found ${actualCategories.length}: [${actualCategories.join(', ')}]. If adding a new category, update expectedCategories in this test AND mirror the change in All Gear Manager's category registry.`);
  });

  // ─── 3. _meta fields ─────────────────────────────────────────────────────
  await tester.group('schema: _meta fields', (t) => {
    const cfg = parseGweJson5(GWE_JSON5_PATH);
    t.assert(typeof cfg._meta.description === 'string' && cfg._meta.description.length > 0,
      '_meta.description is a non-empty string');
    t.assert(typeof cfg._meta.schemaVersion === 'string' && cfg._meta.schemaVersion.length > 0,
      '_meta.schemaVersion is a non-empty string (e.g. "1.0.0")');
    t.assert(typeof cfg._meta.weightUnit === 'string' && cfg._meta.weightUnit === 'kilograms',
      `_meta.weightUnit is "kilograms" (the planner's canonical unit — got: ${cfg._meta.weightUnit})`);
    t.assert(Array.isArray(cfg._meta.consumedBy) && cfg._meta.consumedBy.length > 0,
      '_meta.consumedBy is a non-empty array of consumer call sites');
    t.assert(Array.isArray(cfg._meta.seeAlso) && cfg._meta.seeAlso.length > 0,
      '_meta.seeAlso is a non-empty array of cross-references to sibling SOTs');
  });

  // ─── 4. Per-item shape: { weight: number > 0, icon: non-empty string } ───
  // The planner uses `_getEstimatedWeight(itemName, GEAR_WEIGHT_ESTIMATES)`
  // which iterates each entry and substring-matches. A future edit that
  // drops the `weight` field, sets it to 0, or makes the icon blank would
  // silently land as a 0-kg item in the briefing — pin the shape here.
  await tester.group('schema: per-item shape', (t) => {
    const cfg = parseGweJson5(GWE_JSON5_PATH);
    const categories = Object.keys(cfg).filter(k => k !== '_meta');
    let totalItems = 0;
    categories.forEach(cat => {
      const items = cfg[cat];
      t.assert(items && typeof items === 'object' && !Array.isArray(items),
        `category "${cat}" is a plain object (item map)`);
      Object.entries(items).forEach(([itemKey, itemValue]) => {
        totalItems++;
        t.assert(itemValue && typeof itemValue === 'object' && !Array.isArray(itemValue),
          `"${cat}" → "${itemKey}" is a plain object`);
        t.assert(typeof itemValue.weight === 'number' && Number.isFinite(itemValue.weight) && itemValue.weight > 0,
          `"${cat}" → "${itemKey}".weight is a finite positive number (got: ${itemValue.weight})`);
        t.assert(typeof itemValue.icon === 'string' && itemValue.icon.length > 0,
          `"${cat}" → "${itemKey}".icon is a non-empty emoji string (got: ${JSON.stringify(itemValue.icon)})`);
        // Sanity bound: gear weight is unlikely to exceed 5kg for a single
        // item (the heaviest is "boots" at 1.2kg in the current spec).
        t.assert(itemValue.weight < 5,
          `"${cat}" → "${itemKey}".weight is < 5kg (sanity bound — gear items rarely exceed this; got: ${itemValue.weight})`);
      });
    });
    t.assert(totalItems >= 40,
      `total item count is >= 40 (pre-refactor had ~40 entries; found ${totalItems})`);
  });

  // ─── 5. Build script wires inlineGearWeightEstimatesConfig ──────────────
  await tester.group('build script wires the inlined config', (t) => {
    const buildSrc = fs.readFileSync(BUILD_LEGACY_PIPELINE_PATH, 'utf8');
    t.assert(/function\s+inlineGearWeightEstimatesConfig\s*\(/.test(buildSrc),
      'server/build-html.js declares an `inlineGearWeightEstimatesConfig` helper (mirrors inlineNutritionConfig + inlineWeatherGearConfig + inlineAdviceContentConfig)');
    t.assert(/inlineGearWeightEstimatesConfig\(/.test(buildSrc),
      'server/build-html.js calls `inlineGearWeightEstimatesConfig(` from processHtmlFile (so every served page gets the script tag)');
    t.assert(/'GEAR_WEIGHT_ESTIMATES'/.test(buildSrc),
      'server/build-html.js exposes the inlined object as window.GEAR_WEIGHT_ESTIMATES (matches the consumer overlay in Config.js)');
  });

  // ─── 6. Config.js overlay contract (source-level pin) ───────────────────
  // Pinned at the source level so a refactor that removes the overlay
  // block (regressing the JSON5 → APP_CONSTANTS plumbing) fails the test
  // here, BEFORE the runtime behaviour tests below.
  // NOTE: the overlay uses nested `if`s (not a `&&` chain), so the
  // guard and the global check are on SEPARATE lines in the source.
  // Each is checked independently below rather than as a single regex.
  await tester.group('Config.js overlays window.GEAR_WEIGHT_ESTIMATES onto APP_CONSTANTS', (t) => {
    const configSrc = fs.readFileSync(CONFIG_JS_PATH, 'utf8');
    t.assert(/typeof\s+window\s*!==\s*["']undefined["']/.test(configSrc),
      'Config.js contains a `typeof window !== "undefined"` guard (the browser-only branch)');
    t.assert(/window\.GEAR_WEIGHT_ESTIMATES/.test(configSrc),
      'Config.js references `window.GEAR_WEIGHT_ESTIMATES` (the inlined JSON5 global)');
    t.assert(/APP_CONSTANTS\.GEAR_WEIGHT_ESTIMATES\s*=\s*window\.GEAR_WEIGHT_ESTIMATES/.test(configSrc),
      'Config.js writes `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES = window.GEAR_WEIGHT_ESTIMATES` (the overlay assignment itself)');
    t.assert(configSrc.indexOf('window.GEAR_WEIGHT_ESTIMATES') > 0 &&
             configSrc.indexOf('window.GEAR_WEIGHT_ESTIMATES') > configSrc.indexOf('const APP_CONSTANTS'),
      'the overlay block sits AFTER `const APP_CONSTANTS` is defined (otherwise the assignment would throw a ReferenceError)');
  });

  // ─── 7. Config.js overlay (behavioral verification, no window) ──────────
  // In a Node test context (no `window`), the overlay's typeof guard skips
  // and the Node branch loads from `fixtures/gear-weight-estimates.json5`
  // via the shared `server/config-loader.mjs` helper. This is the path the
  // WeatherProcessingService unit tests exercise today.
  await tester.group('Config.js overlay: no-window path loads from JSON5 via server/config-loader.mjs', (t) => {
    const sandbox = loadConfigJsSandbox({ windowGlobal: null });
    t.assert(sandbox.APP_CONSTANTS && sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES,
      'APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES is defined in the no-window sandbox (loaded from JSON5 via server/config-loader.mjs)');
    t.assert(sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'] &&
             sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino,
      'APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES carries the JSON5 values (e.g. "01. Clothing - Layer 1 (Thermal)".merino) when no `window` exists');
    t.assert(sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.weight === 0.18,
      `the "merino" weight in the no-window path equals the JSON5 value 0.18 kg (got: ${sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.weight})`);
    t.assert(sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES._meta === undefined,
      'APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES has NO _meta key (the loader strips it — consumers iterate over keys expecting data, not metadata)');
  });

  // ─── 8. Config.js overlay (behavioral verification, with window) ───────
  // The whole point of the refactor: when the inlined JSON5 is present
  // in `window.GEAR_WEIGHT_ESTIMATES`, it must OVERRIDE the canonical
  // values in APP_CONSTANTS. We verify by setting a distinctive stub
  // value and confirming it lands in APP_CONSTANTS after Config.js loads.
  await tester.group('Config.js overlay: window-stub path overrides canonical values', (t) => {
    const stub = {
      '01. Clothing - Layer 1 (Thermal)': {
        merino: { weight: 0.99, icon: '🧪' }, // distinctive stub values
      },
    };
    const sandbox = loadConfigJsSandbox({ windowGlobal: { GEAR_WEIGHT_ESTIMATES: stub } });
    t.assert(sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.weight === 0.99,
      `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES picks up the stub weight 0.99 from window.GEAR_WEIGHT_ESTIMATES (got: ${sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.weight})`);
    t.assert(sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.icon === '🧪',
      `APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES picks up the stub icon "🧪" from window.GEAR_WEIGHT_ESTIMATES (got: ${sandbox.APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES['01. Clothing - Layer 1 (Thermal)'].merino.icon})`);
  });

  // ─── 9. json5-loader direct test ──────────────────────────────────────────
  // The loader is the single source of truth for Node consumers. It must:
  //   1. Read + parse the JSON5 file correctly
  //   2. Strip the optional _meta block (consumers iterate over keys expecting data)
  //   3. Return an object that matches the JSON5 content (after _meta stripping)
  // This replaces the previous parity test (which was a tautology once
  // Config.js no longer carried a mirror — the JSON5 IS the only SOT).
  await tester.group('server/config-loader.mjs: getGearWeightEstimates() returns clean data', (t) => {
    const { getGearWeightEstimates } = require('./server/config-loader.mjs');
    const loaded = getGearWeightEstimates();
    const raw = parseGweJson5(GWE_JSON5_PATH);

    t.assert(loaded && typeof loaded === 'object' && !Array.isArray(loaded),
      'getGearWeightEstimates() returns a plain object');
    t.assert(loaded._meta === undefined,
      'getGearWeightEstimates() STRIPS the _meta block (consumers iterate over keys expecting data, not metadata)');
    t.assert(Object.keys(loaded).length === Object.keys(raw).length - 1,
      `loaded object has ${Object.keys(raw).length - 1} keys (JSON5 has ${Object.keys(raw).length} including _meta; got ${Object.keys(loaded).length})`);
    // Verify a representative value matches the JSON5 content
    t.assert(loaded['01. Clothing - Layer 1 (Thermal)'].merino.weight === raw['01. Clothing - Layer 1 (Thermal)'].merino.weight,
      `merino weight matches JSON5: loaded=${loaded['01. Clothing - Layer 1 (Thermal)'].merino.weight}, JSON5=${raw['01. Clothing - Layer 1 (Thermal)'].merino.weight}`);
    t.assert(loaded['01. Clothing - Layer 1 (Thermal)'].merino.icon === raw['01. Clothing - Layer 1 (Thermal)'].merino.icon,
      `merino icon matches JSON5: loaded=${loaded['01. Clothing - Layer 1 (Thermal)'].merino.icon}, JSON5=${raw['01. Clothing - Layer 1 (Thermal)'].merino.icon}`);
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
