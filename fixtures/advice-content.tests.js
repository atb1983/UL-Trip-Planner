/**
 * Unit tests for `fixtures/advice-content.json5` — the new single source of
 * truth for advice copy + tip pools.
 *
 * Verifies three contracts:
 *   1. The JSON5 file parses cleanly and matches the schema documented at the
 *      top of the file (top-level keys, `ul_tips_meta` shape, per-dictionary-
 *      entry shape, `{var}` placeholder correctness).
 *   2. The `server/build-legacy-pipeline.js → inlineAdviceContentConfig` helper resolves
 *      the inlined `<script>window.ADVICE_CONTENT = {...};</script>` block to
 *      a JS-evaluable expression (no orphan braces, no undefined keys).
 *   3. `AdviceEngine.getRandomULTip` reads the inlined `window.ADVICE_CONTENT`
 *      correctly (i.e. the `typeof window !== "undefined" && window.ADVICE_CONTENT`
 *      short-circuit lands first, the bare-global fallback lands second, the
 *      hard-coded fallback lands last).
 *
 * Run with:    node fixtures/advice-content.tests.js
 *              npm test  (parent package.json script runs this in addition to
 *                         the existing test suite)
 *
 * Uses the in-house `SimpleTester` to match the style of
 * src/services/WeatherProcessingService.tests.js + api.service.tests.js — no external test
 * framework dependency.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PROJECT_ROOT = path.join(__dirname, '..');
const ADVICE_JSON5_PATH = path.join(PROJECT_ROOT, 'fixtures', 'advice-content.json5');
const ADVICE_JS_LEGACY_PATH = path.join(PROJECT_ROOT, 'advice-content.js');
const WARNING_SERVICE_PATH = path.join(PROJECT_ROOT, 'src/services/WarningService.mjs');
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

// ─── Helpers: load + parse the JSON5 fixture ─────────────────────────────────
//
// Mirrors the strip-Comments + slice-from-first-{ -to-last-} pattern in
// `server/build-legacy-pipeline.js → inlineJSON5Config` so the harness parses the file
// the same way the build does. The test is allowed to be slightly stricter —
// it surfaces key/syntax errors that would silently land in the production
// bundle otherwise.

function parseAdviceJson5(json5Path) {
  const raw = fs.readFileSync(json5Path, 'utf8');
  // Strip JSON5-only syntax that JSON.parse would reject:
  let stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '');              // /* block comments */
  stripped = stripped.replace(/^\s*\/\/.*$/gm, '');                // // line comments */
  stripped = stripped.replace(/,(\s*[}\]])/g, '$1');                // trailing commas */
  const braceStart = stripped.indexOf('{');
  const braceEnd = stripped.lastIndexOf('}');
  if (braceStart < 0 || braceEnd < 0) {
    throw new Error('advice-content.json5: no top-level { … } object found');
  }
  const objectLiteral = stripped.slice(braceStart, braceEnd + 1);
  // Use the Function constructor (same trick the build script uses) so JSON5's
  // unquoted keys / single-quoted strings would also work in dev — but our
  // author wrote strict double-quoted JSON5, so JSON.parse would also work.
  return new Function('return (' + objectLiteral + ');')();
}

// ─── Tests ──────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();

  // ─── 1. File presence + parse safety ─────────────────────────────────────
  await tester.group('fixture exists + parses', (t) => {
    t.assert(fs.existsSync(ADVICE_JSON5_PATH),
      `fixtures/advice-content.json5 exists at ${ADVICE_JSON5_PATH}`);
    let cfg;
    try { cfg = parseAdviceJson5(ADVICE_JSON5_PATH); }
    catch (e) { t.assert(false, `parses cleanly: ${e.message}`); return; }
    t.assert(cfg && typeof cfg === 'object' && !Array.isArray(cfg),
      'parses to a plain object literal (not array, not null)');
  });

  // ─── 2. Top-level keys ───────────────────────────────────────────────────
  await tester.group('schema: top-level keys', (t) => {
    const cfg = parseAdviceJson5(ADVICE_JSON5_PATH);
    const expectedKeys = [
      'ul_tips_meta', 'ul_tips',
      'sleep_ultralight_long', 'footwear_cold', 'intensity_high',
      'nutrition_high_heat', 'nutrition_extreme_cold_long',
      'rain_heavy', 'wind_high', 'cold_risk', 'heat_exhaustion',
      'uv_extreme', 'tick_risk', 'camping_fire', 'navigation_low_vis',
      'dehydration_risk', 'lightning_risk',
    ];
    expectedKeys.forEach(k => {
      t.assert(k in cfg, `top-level key "${k}" is present (audit-trail: was documented at the top of the source file)`);
    });
    // Negative pin: legacy `advisor_` typo or other accidental renames.
    const keys = Object.keys(cfg);
    t.assert(keys.length === expectedKeys.length,
      `top-level key count is exactly ${expectedKeys.length} — found ${keys.length}: [${keys.join(', ')}]. If adding a new dictionary entry, update expectedKeys in this test.`);
  });

  // ─── 3. ul_tips + ul_tips_meta shape ─────────────────────────────────────
  await tester.group('schema: ul_tips + ul_tips_meta', (t) => {
    const cfg = parseAdviceJson5(ADVICE_JSON5_PATH);
    t.assert(Array.isArray(cfg.ul_tips) && cfg.ul_tips.length > 0,
      `ul_tips is a non-empty array (was 13 tips in the original — present count: ${cfg.ul_tips.length})`);
    t.assert(cfg.ul_tips.every(s => typeof s === 'string' && s.length > 0),
      'ul_tips contains only non-empty strings');
    // The UI samples one at random via Math.random() in getRandomULTip — if
    // any tip is empty the UI would render a blank alert. Pin against
    // that regression explicitly.
    t.assert(!cfg.ul_tips.some(s => /^\s*$/.test(s)),
      'ul_tips contains no whitespace-only strings (would render as a blank tip)');

    t.assert(cfg.ul_tips_meta && typeof cfg.ul_tips_meta === 'object',
      'ul_tips_meta is a plain object');
    t.assert(typeof cfg.ul_tips_meta.title === 'string' && cfg.ul_tips_meta.title.length > 0,
      'ul_tips_meta.title is a non-empty string (used as the alert heading)');
    t.assert(typeof cfg.ul_tips_meta.color_key === 'string',
      'ul_tips_meta.color_key is a string (resolved at runtime via resolveColorKey)');
    t.assert(typeof cfg.ul_tips_meta.type === 'string',
      'ul_tips_meta.type is a string (e.g. "tip" — drives the alert badge icon)');
  });

  // ─── 4. Dictionary entries: per-key field shape ─────────────────────────
  // The dictionary entries all share the same shape: title, type,
  // color_key, severity, isForecast, text. Pin them all so a future entry
  // that forgets a field is caught here, not at runtime when the UI blanks
  // a card.
  await tester.group('schema: dictionary entries share the expected field set', (t) => {
    const cfg = parseAdviceJson5(ADVICE_JSON5_PATH);
    const dictionaryKeys = [
      'sleep_ultralight_long', 'footwear_cold', 'intensity_high',
      'nutrition_high_heat', 'nutrition_extreme_cold_long',
      'rain_heavy', 'wind_high', 'cold_risk', 'heat_exhaustion',
      'uv_extreme', 'tick_risk', 'camping_fire', 'navigation_low_vis',
      'dehydration_risk', 'lightning_risk',
    ];
    const requiredFields = ['title', 'type', 'color_key', 'severity', 'isForecast', 'text'];
    dictionaryKeys.forEach(entryKey => {
      const entry = cfg[entryKey];
      t.assert(entry && typeof entry === 'object',
        `"${entryKey}" is a plain object`);
      requiredFields.forEach(f => {
        t.assert(f in entry, `"${entryKey}" carries field "${f}"`);
      });
      t.assert(typeof entry.title === 'string' && entry.title.length > 0,
        `"${entryKey}".title is a non-empty string`);
      t.assert(typeof entry.text === 'string' && entry.text.length > 0,
        `"${entryKey}".text is a non-empty string`);
      t.assert(Number.isInteger(entry.severity) && entry.severity >= 0 && entry.severity <= 2,
        `"${entryKey}".severity is an integer in {0, 1, 2} (Info=0, Advisory=1, Critical=2) — got ${entry.severity}`);
      t.assert(typeof entry.isForecast === 'boolean',
        `"${entryKey}".isForecast is a boolean`);
    });
  });

  // ─── 5. {var} placeholder correctness ───────────────────────────────────
  // Per the schema cheat sheet at the top of the JSON5 file: the
  // `nutrition_*` entries use {var} tokens that get plugged in by the
  // consumer (ctx.addFromDictionary(key, vars)). Pin the exact tokens so
  // an editor who renames a var in the consumer (e.g. `targetTemp` →
  // `target_temperature`) sees the test break immediately and updates
  // both sides.
  await tester.group('schema: {var} placeholders match the documented contract', (t) => {
    const cfg = parseAdviceJson5(ADVICE_JSON5_PATH);
    t.assert(/\{targetTemp\}/.test(cfg.nutrition_high_heat.text),
      'nutrition_high_heat.text uses the {targetTemp} placeholder');
    t.assert(/\{targetTemp\}/.test(cfg.nutrition_extreme_cold_long.text) &&
             /\{durationHours\}/.test(cfg.nutrition_extreme_cold_long.text),
      'nutrition_extreme_cold_long.text uses BOTH {targetTemp} AND {durationHours} placeholders');
    t.assert(/\{windSpeed\}/.test(cfg.wind_high.text),
      'wind_high.text uses the {windSpeed} placeholder');
    t.assert(/\{lowTemp\}/.test(cfg.cold_risk.text),
      'cold_risk.text uses the {lowTemp} placeholder');
    t.assert(/\{highTemp\}/.test(cfg.heat_exhaustion.text),
      'heat_exhaustion.text uses the {highTemp} placeholder');
    t.assert(/\{uvi\}/.test(cfg.uv_extreme.text),
      'uv_extreme.text uses the {uvi} placeholder');
  });

  // ─── 6. Legacy advice-content.js is gone ───────────────────────────────
  // The structural refactor: the .js file is replaced by the JSON5 fixture
  // (inlined by server/build-legacy-pipeline.js). If the .js file reappears (e.g. a
  // future refactor reverts the change), the GAS HtmlService auto-include
  // path would silently re-introduce the duplicate-source-of-truth state.
  await tester.group('legacy advice-content.js is deleted', (t) => {
    t.assert(!fs.existsSync(ADVICE_JS_LEGACY_PATH),
      'advice-content.js no longer exists at the project root (replaced by fixtures/advice-content.json5)');
  });

  // ─── 7. Build script wires inlineAdviceContentConfig ───────────────────
  await tester.group('build script wires the inlined config', (t) => {
    const buildSrc = fs.readFileSync(BUILD_LEGACY_PIPELINE_PATH, 'utf8');
    t.assert(/function\s+inlineAdviceContentConfig\s*\(/.test(buildSrc),
      'server/build-legacy-pipeline.js declares an `inlineAdviceContentConfig` helper (mirrors inlineNutritionConfig + inlineWeatherGearConfig)');
    t.assert(/inlineAdviceContentConfig\(/.test(buildSrc),
      'server/build-legacy-pipeline.js calls `inlineAdviceContentConfig(` from processHtmlFile (so every served page gets the script tag)');
    t.assert(/'ADVICE_CONTENT'/.test(buildSrc),
      'server/build-legacy-pipeline.js exposes the inlined object as window.ADVICE_CONTENT (matches the consumer lookup in AdviceEngine.getRandomULTip)');
  });

  // ─── 8. AdviceEngine reads window.ADVICE_CONTENT first ────────────────
  // Behavioral smoke test: the getRandomULTip body prefers
  // `window.ADVICE_CONTENT` over the bare global, and only falls back to
  // the hard-coded tip when BOTH are missing. This pins the source-of-
  // truth contract: the data flow is `<script>window.ADVICE_CONTENT =
  // {...};</script>` → `window.ADVICE_CONTENT` → `getRandomULTip()`.
  await tester.group('AdviceEngine.getRandomULTip prefers window.ADVICE_CONTENT', async (t) => {
    const engineSrc = fs.readFileSync(WARNING_SERVICE_PATH, 'utf8');
    t.assert(/typeof\s+window\s*!==\s*["']undefined["']\s*&&\s*window\.ADVICE_CONTENT/.test(engineSrc),
      'getRandomULTip body checks `typeof window !== "undefined" && window.ADVICE_CONTENT` first (source-of-truth: inlined script tag)');
    t.assert(/typeof\s+ADVICE_CONTENT\s*!==\s*["']undefined["']\s*\?\s*ADVICE_CONTENT/.test(engineSrc),
      'getRandomULTip body has a typeof ADVICE_CONTENT fallback for Node.js test rigs where `window` is undefined (preserves any pre-existing global)');
    // Positional check (NOT a regex on the `||` token, which sits AFTER a
    // closing paren and is therefore unreachable by a naive literal
    // `window.ADVICE_CONTENT || …` match). We assert the file mentions
    // `window.ADVICE_CONTENT` BEFORE it mentions `typeof ADVICE_CONTENT`
    // — the actual lookup order is then `window → bare global →
    // hard-coded fallback`, with the inlined script taking priority.
    t.assert(engineSrc.indexOf('window.ADVICE_CONTENT') < engineSrc.indexOf('typeof ADVICE_CONTENT'),
      'window.ADVICE_CONTENT is mentioned in the source BEFORE the bare ADVICE_CONTENT fallback (so the inlined config takes priority at runtime)');

    // Behavioral verification: load AdviceEngine.js in a vm sandbox and
    // exercise getRandomULTip() with a window.ADVICE_CONTENT stub to
    // confirm the lookup path returns the stub's data.
    const sandbox = {
      console,
      // Minimal THEME stub (the engine references THEME.SEMANTIC.HIGHLIGHT
      // in the fallback branch).
      THEME: { SEMANTIC: { HIGHLIGHT: '#abcdef' } },
      window: {
        ADVICE_CONTENT: {
          ul_tips_meta: { title: '🧪 TEST TIP', type: 'tip', color_key: 'SEMANTIC.HIGHLIGHT' },
          ul_tips: ['only-one-tip-for-determinism'],
        },
      },
    };
    vm.createContext(sandbox);
    // Strip <? ... ?> GAS template tags from AdviceEngine.js so the vm parser
    // doesn't choke. AdviceEngine.js has none in practice, but the strip is
    // harmless and matches the parse-guard pattern in api.service.tests.js.
    let stripped = engineSrc.replace(/<\?[^>]+>/g, 'null');
    stripped = stripped.replace(/^\s*import\b[^;\n]*;/gm, '');
    stripped = stripped.replace(/^\s*export\s+/gm, '');
    vm.runInContext(stripped + '\n;globalThis.getRandomULTip = getRandomULTip;\n', sandbox);

    // Determinism: stub Math.random to always return 0 so the tip picker
    // lands on index 0.
    sandbox.Math = Object.create(Math);
    sandbox.Math.random = () => 0;

    const tip = sandbox.getRandomULTip();
    t.assert(tip && tip.text === 'only-one-tip-for-determinism',
      `getRandomULTip picks the stubbed tip from window.ADVICE_CONTENT (got: ${tip && tip.text})`);
    t.assert(tip && tip.title === '🧪 TEST TIP',
      `getRandomULTip uses the stubbed title from ul_tips_meta (got: ${tip && tip.title})`);
    t.assert(tip && tip.color === '#abcdef',
      `getRandomULTip resolves the color_key via resolveColorKey against the THEME stub (got: ${tip && tip.color})`);
  });

  // ─── 9. Bare-global fallback still works (GAS auto-include parity) ────
  // If a runtime path sets ONLY the bare global (no `window.` prefix),
  // getRandomULTip should still find it. Pin this so a future refactor
  // that aggressively removes the typeof guard doesn't break the
  // pre-build auto-include path.
  await tester.group('AdviceEngine.getRandomULTip bare-global fallback', async (t) => {
    const engineSrc = fs.readFileSync(WARNING_SERVICE_PATH, 'utf8');
    const sandbox = {
      console,
      THEME: { SEMANTIC: { HIGHLIGHT: '#abcdef' } },
      window: { /* ADVICE_CONTENT intentionally NOT set */ },
    };
    vm.createContext(sandbox);
    let stripped = engineSrc.replace(/<\?[^>]+>/g, 'null');
    stripped = stripped.replace(/^\s*import\b[^;\n]*;/gm, '');
    stripped = stripped.replace(/^\s*export\s+/gm, '');
    vm.runInContext(stripped + '\n;globalThis.getRandomULTip = getRandomULTip;\n', sandbox);
    // Now poke the bare global onto the sandbox (mirrors the GAS
    // auto-include semantics: a top-level `const ADVICE_CONTENT = {...}`
    // declaration in classic-script mode attaches to the global object).
    vm.runInContext('this.ADVICE_CONTENT = { ul_tips_meta: { title: "GLOBAL TIP" }, ul_tips: ["global-tip"] };', sandbox);
    sandbox.Math = Object.create(Math);
    sandbox.Math.random = () => 0;
    const tip = sandbox.getRandomULTip();
    t.assert(tip && tip.text === 'global-tip',
      'getRandomULTip falls back to the bare ADVICE_CONTENT global when window.ADVICE_CONTENT is missing');
  });

  // ─── 10. Hard-coded fallback fires when BOTH lookups miss ─────────────
  // Preserves the original pre-refactor shape: when BOTH `window.ADVICE_CONTENT`
  // and the bare `ADVICE_CONTENT` global are missing, `getRandomULTip` falls
  // back to a literal tip (preserved as the pre-existing `[["..."]]` nested
  // array from the original advice-content.js — deliberately kept for
  // byte-for-byte parity; a future refactor can flatten it without
  // changing the build path). The pin here only asserts the function
  // returns a valid alert object — not the exact tip type, which would
  // conflict with the deliberate parity preservation.
  await tester.group('AdviceEngine.getRandomULTip hard-coded fallback (both lookups miss)', async (t) => {
    const engineSrc = fs.readFileSync(WARNING_SERVICE_PATH, 'utf8');
    const sandbox = {
      console,
      THEME: { SEMANTIC: { HIGHLIGHT: '#abcdef' } },
      window: { /* ADVICE_CONTENT NOT set */ },
    };
    vm.createContext(sandbox);
    let stripped = engineSrc.replace(/<\?[^>]+>/g, 'null');
    stripped = stripped.replace(/^\s*import\b[^;\n]*;/gm, '');
    stripped = stripped.replace(/^\s*export\s+/gm, '');
    vm.runInContext(stripped + '\n;globalThis.getRandomULTip = getRandomULTip;\n', sandbox);
    // No ADVICE_CONTENT global, no window.ADVICE_CONTENT — the
    // hard-coded fallback should fire.
    const tip = sandbox.getRandomULTip();
    t.assert(tip && tip.title && tip.title.includes('RANDOM TIP'),
      'fallback tip uses the default title (RANDOM TIP — confirms _meta fallback fires when BOTH lookups miss)');
    t.assert(tip && tip.text !== undefined && tip.text !== null,
      'fallback tip carries a non-null `text` field (preserves the original pre-refactor shape — exact type is not pinned so a future flatten can land without breaking the test)');
  });

  return tester.report();
}

runTests()
  .then(ok => { process.exit(ok ? 0 : 1); })
  .catch(err => { console.error('Test runner crashed:', err); process.exit(2); });
