/**
 * Unit tests for `fixtures/gear-weight-estimates.json5` — the single source
 * of truth for per-item weight (kg) + icon (emoji) lookups used by the
 * gear planner.
 *
 * Verifies five contracts:
 *   1. The JSON5 file parses cleanly and matches the schema documented at
 *      the top of the file (11 numbered categories, per-item `{ weight,
 *      icon }` shape, positive numeric weights, non-empty emoji strings).
 *   2. The `server/build-html.js → inlineGearWeightEstimatesConfig` helper
 *      wires the inlined `<script>window.GEAR_WEIGHT_ESTIMATES = {...};
 *      </script>` block into every served page (browser path).
 *   3. `config-accessor.mjs` exports `getGearEstimates()` which is the new
 *      canonical accessor — Phase 6a §2.3 P-data break retires the
 *      hand-maintained
 *      `src/utils/Config.mjs#APP_CONSTANTS.GEAR_WEIGHT_ESTIMATES` mirror.
 *   4. The accessor runtime returns the JSON5 values cleanly when invoked
 *      in a Node test context (no `window` global), pinning that the new
 *      accessor does NOT silently degrade after the mirror deletion.
 *   5. The JSON5 loader
 *      (`server/config-loader.mjs → getGearWeightEstimates()`) returns the
 *      same data as the JSON5 file, with `_meta` stripped.
 *
 * Run with:    node fixtures/gear-weight-estimates.tests.js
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
const GWE_JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'gear-weight-estimates.json5');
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
      t.assert(cat in cfg, `category "${cat}" is present (drives All Gear Manager + Logic Tuner dropdown ordering + accessor deep-read paths)`);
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
      'server/build-html.js exposes the inlined object as window.GEAR_WEIGHT_ESTIMATES (matches the accessor browser-branch in config-accessor.mjs)');
  });

  // ─── 6. config-accessor.mjs source-level pin (Phase 6a §2.3 P-data) ─────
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
      'config-accessor.mjs exports a `getGearEstimates` named export (read by MissionPlanner._getEstimatedWeight)');
    t.assert(/APP_CONSTANTS\.(SCORE_THRESHOLDS|GEAR_WEIGHT_ESTIMATES)/.test(src) === false,
      'config-accessor.mjs does NOT re-introduce the prior APP_CONSTANTS mirror (P-data regression pin)');
    t.assert(/['"]\.\.\/\.\.\/server\/config-loader\.mjs['"]/.test(src),
      'config-accessor.mjs references `../../server/config-loader.mjs` as the Node-side JSON5 reader');
    t.assert(/['"]\.\.\/\.\.\/server\/config-loader\.mjs['"]/.test(src) &&
             src.indexOf('await') >= 0,
      'config-accessor.mjs uses top-level await for the dual-mode init (so consumers can read synchronously after accessor module-load)');
  });

  // ─── 7. config-accessor runtime (no-window Node path) ─────────────────────
  // Phase 6a §2.3 closeout: with the src/utils/Config.mjs mirror RETIRED, the only
  // path for Node consumers to read gear weights is via config-accessor.mjs.
  // This test pins that getGearEstimates() returns the JSON5 values cleanly
  // when invoked in a Node test context (no `window` global). Failure here
  // means a future accessor refactor has broken the Node reading path.
  await tester.group('config-accessor.mjs: getGearEstimates() returns JSON5 data in Node', async (t) => {
    let accessor;
    try {
      accessor = await import('../src/utils/config-accessor.mjs');
    } catch (e) {
      t.assert(false, `import('../src/utils/config-accessor.mjs') failed: ${e.message}`);
      return;
    }
    let G;
    try {
      G = accessor.getGearEstimates();
    } catch (e) {
      t.assert(false, `accessor.getGearEstimates() threw: ${e.message}`);
      return;
    }
    t.assert(G && typeof G === 'object' && !Array.isArray(G),
      'accessor.getGearEstimates() returns a plain object (the 11-category map)');
    t.assert(G._meta === undefined,
      'accessor.getGearEstimates() STRIPS the _meta block (config-loader.mjs deletes it on parse; consumers iterate expecting data)');
    t.assert(G['01. Clothing - Layer 1 (Thermal)'] &&
             G['01. Clothing - Layer 1 (Thermal)'].merino &&
             G['01. Clothing - Layer 1 (Thermal)'].merino.weight === 0.18,
      `accessor exposes merino weight === 0.18 kg (got: ${G['01. Clothing - Layer 1 (Thermal)']?.merino?.weight}) — the planner's most-read iconic folio item`);
    t.assert(G['01. Clothing - Layer 1 (Thermal)'].merino.icon === '🐑',
      `accessor exposes merino icon === "🐑" (got: ${JSON.stringify(G['01. Clothing - Layer 1 (Thermal)'].merino.icon)})`);
    t.assert(Object.keys(G).length >= 11,
      `accessor exposes >= 11 category keys (got: ${Object.keys(G).length})`);
  });

  // ─── 8. json5-loader direct test ──────────────────────────────────────────
  // The loader is the single source of truth for Node consumers. It must:
  //   1. Read + parse the JSON5 file correctly
  //   2. Strip the optional _meta block (consumers iterate over keys expecting data)
  //   3. Return an object that matches the JSON5 content (after _meta stripping)
  // This is the upstream of config-accessor.mjs's Node path; we pin both
  // surfaces independently so a regression in either layer is caught locally.
  await tester.group('server/config-loader.mjs: getGearWeightEstimates() returns clean data', (t) => {
    const { getGearWeightEstimates } = require('../server/config-loader.mjs');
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
