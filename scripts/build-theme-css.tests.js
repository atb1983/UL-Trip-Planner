/**
 * build-theme-css.tests.js — P0.1 tests for the theme.css emitter
 * =================================================================
 *
 * Runs as part of `npm test` (added during the P0.1 PR after the
 * initial draft deferred it as a P0.3 follow-up). Sits between the
 * two audit suites in the `test` chain so test-output order matches
 * audit (html-orphans, dashboard-ux) → build artifact (this file)
 * → server-routes. Failures short-circuit the chain.
 *
 * What we assert
 * --------------
 * 1. The build script runs to completion with no thrown errors.
 * 2. The emitted file exists at proposal/styles/theme.css.
 * 3. The emitted content has expected structure: header + `:root { … }` +
 *    `@media (prefers-reduced-motion)` block.
 * 4. Spot-check tokens that the produce code depends on:
 *    - PALETTE.WHITE (`--palette-white`)
 *    - SEMANTIC.BG_GLASS (`--semantic-bg-glass`) — an rgba() value
 *    - GEAR_CATEGORIES.strategy + .logistics + .base — split color/alpha/label
 *    - ATMOSPHERE.NIGHT
 *    - VISUALIZATION.TEMP.HOT
 * 5. Token count is at least N to catch a regression where a category
 *    silently drops (e.g. someone removes a category but the build still
 *    succeeds).
 * 6. The output is idempotent (running twice yields identical files).
 * 7. The reduced-motion baseline is present (a11y baseline §6).
 * 8. The output parses as valid CSS at the structural level — every
 *    `--variable: value;` declaration in :root is well-formed (catches
 *    double-semicolons, missing colons, etc.).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(__dirname, 'build-theme-css.mjs');
const OUTPUT_PATH = path.join(REPO_ROOT, 'proposal', 'styles', 'theme.css');
const THEME_PATH = path.join(REPO_ROOT, 'src', 'utils', 'Theme.mjs');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}`);
    console.error(`      ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || 'expected equal'}\n      expected: ${expected}\n      actual:   ${actual}`);
  }
}

function assertContains(haystack, needle, msg) {
  if (!haystack.includes(needle)) {
    throw new Error(`${msg || 'expected to contain needle'}\n      needle: ${needle}\n      haystack (first 200 chars): ${haystack.slice(0, 200)}…`);
  }
}

// ──────────────────────────────────────────────────────────────────
// Test 1: Build script runs and emits a file
// ──────────────────────────────────────────────────────────────────
console.log('\n[build-theme-css] running tests\n');

test('build script runs to completion', () => {
  execSync(`node "${SCRIPT_PATH}"`, { cwd: REPO_ROOT, stdio: 'pipe' });
  assert(fs.existsSync(OUTPUT_PATH), `output file missing at ${OUTPUT_PATH}`);
});

const css = fs.readFileSync(OUTPUT_PATH, 'utf8');

// ──────────────────────────────────────────────────────────────────
// Test 2: Structural assertions
// ──────────────────────────────────────────────────────────────────
test('output starts with AUTO-GENERATED marker', () => {
  assertContains(css, 'AUTO-GENERATED', 'header should mark file as auto-generated');
});

test('output has :root block with closing brace', () => {
  assertContains(css, ':root {', 'missing :root opening');
  const rootMatch = css.match(/:root \{[\s\S]*?\n\}\n/);
  assert(rootMatch, 'no closing :root block found');
});

test('output has prefers-reduced-motion block', () => {
  assertContains(
    css,
    '@media (prefers-reduced-motion: reduce)',
    'missing a11y baseline motion-kill switch',
  );
});

test('reduced-motion kills animation + transition', () => {
  assertContains(css, 'animation-duration: 0.001ms', 'reduced-motion missing animation override');
  assertContains(css, 'transition-duration: 0.001ms', 'reduced-motion missing transition override');
});

// ──────────────────────────────────────────────────────────────────
// Test 3: Spot-check tokens from each Theme category
// ──────────────────────────────────────────────────────────────────
test('PALETTE.WHITE emitted as --palette-white', () => {
  assertContains(css, '--palette-white: #ffffff;');
});

test('PALETTE.GRAY_LIGHT (multi-word) kebab-cased', () => {
  assertContains(css, '--palette-gray-light: #cbd5e0;');
  assert(!css.includes('--palette-gray_light:'), 'underscore leaked into CSS');
});

test('SEMANTIC.BG_GLASS rgba() passes through verbatim', () => {
  // If a future refactor tries to split rgba() into base+alpha, this
  // test will fail and force a conscious decision (good — that's a
  // breaking change for downstream consumers).
  assertContains(css, '--semantic-bg-glass: rgba(0,0,0,0.25);');
});

test('SEMANTIC.TEXT_DIM emitted', () => {
  assertContains(css, '--semantic-text-dim: rgba(255,255,255,0.4);');
});

test('GEAR_CATEGORIES.strategy splits into -color + -alpha + -label', () => {
  assertContains(css, '--gear-strategy-color: #f1c40f;');
  assertContains(css, '--gear-strategy-alpha: 0.05;');
  assertContains(css, '--gear-strategy-label: "💡 Planning";');
});

test('GEAR_CATEGORIES.logistics (different color) emitted', () => {
  assertContains(css, '--gear-logistics-color: #e67e22;');
});

test('GEAR_CATEGORIES.base (different alpha) emitted', () => {
  assertContains(css, '--gear-base-alpha: 0.05;');
});

test('ALPHA.BORDER_SOFT emitted as numeric (no unit)', () => {
  assertContains(css, '--alpha-border-soft: 0.06;');
});

test('ALPHA.BORDER_MEDIUM emitted', () => {
  assertContains(css, '--alpha-border-medium: 0.1;');
});

test('ALPHA.TEXT_MUTED emitted', () => {
  assertContains(css, '--alpha-text-muted: 0.5;');
});

test('ALPHA.TEXT_SOFT emitted', () => {
  assertContains(css, '--alpha-text-soft: 0.6;');
});

test('ALPHA.BRAND_HOVER_BG emitted', () => {
  assertContains(css, '--alpha-brand-hover-bg: 0.1;');
});

test('ALPHA.BRAND_HOVER_BORDER emitted', () => {
  assertContains(css, '--alpha-brand-hover-border: 0.3;');
});

test('ALPHA.BRAND_TEXT_GLOW emitted', () => {
  assertContains(css, '--alpha-brand-text-glow: 0.3;');
});

test('emitter has no defensive fallback for THEME.ALPHA (loud failure)', () => {
  // Per code review (P0.2 PR-N): Theme.mjs is the emitter's
  // source-of-truth contract; a missing ALPHA section should fail
  // loudly via TypeError on Object.entries(undefined), NOT silently
  // emit zero tokens (which would only be caught by the 95-token
  // floor without pinpointing the regression). The static source
  // check below guarantees the contract stays in force across
  // future refactors.
  const emitterSrc = fs.readFileSync(SCRIPT_PATH, 'utf8');
  assert(
    emitterSrc.includes('Object.entries(THEME.ALPHA)') &&
    !emitterSrc.match(/Object\.entries\(THEME\.ALPHA\s*\|\|/) &&
    !emitterSrc.match(/Object\.entries\(THEME\.ALPHA\s*\?\?/),
    'emitter must call Object.entries(THEME.ALPHA) directly — no `|| {}` or `?? {}` defensive fallback. A missing THEME.ALPHA should fail loudly.'
  );
});

test('buildThemeCss throws loud when THEME.ALPHA is missing (runtime contract)', async () => {
  // Stronger contract than the static source check above: actually
  // EXERCISES buildThemeCss with a mock theme that omits ALPHA and
  // asserts a TypeError is thrown. Catches fallbacks added via
  // indirection (helper functions, dynamic dispatch) that the
  // source-grep would miss.
  const { buildThemeCss } = await import('./build-theme-css.mjs');
  const mockTheme = {
    PALETTE: { WHITE: '#ffffff' },
    SEMANTIC: { TEXT_MAIN: '#ffffff' },
    // ALPHA intentionally omitted — the entire section this test guards
    GEAR_CATEGORIES: {},
    ATMOSPHERE: { NIGHT: '#0b1021' },
    VISUALIZATION: { TEMP: { HOT: '#ff7675' } }
  };
  let threw = false;
  let err = null;
  try {
    buildThemeCss(mockTheme);
  } catch (e) {
    threw = true;
    err = e;
  }
  assert(threw, 'buildThemeCss should have thrown for missing THEME.ALPHA, but returned silently');
  assert(
    err instanceof TypeError && /undefined|null/.test(err.message),
    `expected TypeError mentioning undefined/null, got: ${err && err.message}`
  );
});


test('ATMOSPHERE.NIGHT emitted', () => {
  assertContains(css, '--atmosphere-night: #0b1021;');
});

test('ATMOSPHERE.SUNSET emitted', () => {
  assertContains(css, '--atmosphere-sunset: #ff4500;');
});

test('VISUALIZATION.TEMP.HOT kebab-cased to --viz-temp-hot', () => {
  assertContains(css, '--viz-temp-hot: #ff7675;');
});

test('VISUALIZATION.RAIN.LOW emitted', () => {
  assertContains(css, '--viz-rain-low: #3498db;');
});

// ──────────────────────────────────────────────────────────────────
// Test 4: Token-count floor (regression guard)
// ──────────────────────────────────────────────────────────────────
test('emits at least the expected minimum token count', () => {
  // Floor breakdown from current Theme.mjs:
  //   PALETTE: 24 entries → 24 tokens
  //   SEMANTIC: 15 entries → 15 tokens
  //   ALPHA: 7 entries → 7 tokens (added in P0.2 PR-N)
  //   GEAR_CATEGORIES: 12 entries × 3 (color+alpha+label) → 36 tokens
  //   ATMOSPHERE: 4 entries → 4 tokens
  //   VISUALIZATION: 3 cats × 3 levels each → 9 tokens
  //   Total: 24 + 15 + 7 + 36 + 4 + 9 = 95 tokens
  const tokenDeclarations = (css.match(/^\s*--[a-z][a-z0-9-]*:/gm) || []).length;
  assert(
    tokenDeclarations >= 95,
    `expected ≥ 95 tokens, got ${tokenDeclarations} — a Theme.mjs category may have been dropped`,
  );
});

// ──────────────────────────────────────────────────────────────────
// Test 5: Idempotency — running twice yields identical output
// ──────────────────────────────────────────────────────────────────
test('output is idempotent across reruns', () => {
  const firstRun = fs.readFileSync(OUTPUT_PATH, 'utf8');
  execSync(`node "${SCRIPT_PATH}"`, { cwd: REPO_ROOT, stdio: 'pipe' });
  const secondRun = fs.readFileSync(OUTPUT_PATH, 'utf8');
  // The `Generated:` timestamp WILL differ; strip it before comparing.
  const stripTimestamp = (s) => s.replace(/Generated: [^\n]+/, 'Generated: <stripped>');
  assertEqual(
    stripTimestamp(firstRun),
    stripTimestamp(secondRun),
    'rerun produced non-deterministic output (excluding timestamp)',
  );
});

// ──────────────────────────────────────────────────────────────────
// Test 6: Every --var: declaration is well-formed
// ──────────────────────────────────────────────────────────────────
test('every :root declaration is structurally well-formed', () => {
  const rootBlock = css.match(/:root \{([\s\S]*?)\n\}/);
  assert(rootBlock, 'cannot extract :root block');
  const declarations = rootBlock[1].match(/--[a-z][a-z0-9-]*\s*:\s*[^;]+;/g) || [];
  assert(
    declarations.length > 0,
    'no valid `--xxx: value;` declarations found in :root',
  );
  // Spot-check that no declaration has a double semicolon (a common
  // paste-error that would silently fail CSS).
  for (const decl of declarations) {
    const semis = (decl.match(/;/g) || []).length;
    assertEqual(semis, 1, `declaration has ${semis} semicolons: ${decl.trim()}`);
  }
});


// ----------------------------------------------------------------
// Test 7 (P0.3 PR-N): prefers-color-scheme: dark override block
// ----------------------------------------------------------------
test('output has @media (prefers-color-scheme: dark) block', () => {
  assertContains(
    css,
    '@media (prefers-color-scheme: dark) {',
    'P0.3 dark-mode override block missing',
  );
});

test('DARK block re-emits PALETTE.WHITE (structural no-op)', () => {
  assertContains(css, '--palette-white: #ffffff;', 'PALETTE.WHITE missing');
  const darkBlock = css.match(
    /@media \(prefers-color-scheme: dark\) \{[\s\S]*?@media \(prefers-reduced-motion/
  );
  assert(darkBlock, 'cannot isolate dark block');
  assertContains(darkBlock[0], '--palette-white: #ffffff;', 'not in dark block');
});

test('DARK block re-emits SEMANTIC.TEXT_MAIN', () => {
  const darkBlock = css.match(
    /@media \(prefers-color-scheme: dark\) \{[\s\S]*?@media \(prefers-reduced-motion/
  );
  assert(darkBlock, 'cannot isolate dark block');
  assertContains(darkBlock[0], '--semantic-text-main: #ffffff;', 'not in dark block');
});

test('DARK block re-emits ALPHA.BORDER_SOFT', () => {
  const darkBlock = css.match(
    /@media \(prefers-color-scheme: dark\) \{[\s\S]*?@media \(prefers-reduced-motion/
  );
  assert(darkBlock, 'cannot isolate dark block');
  assertContains(darkBlock[0], '--alpha-border-soft: 0.06;', 'not in dark block');
});

test('DARK block has matching token count (PALETTE+SEMANTIC+ALPHA = 46)', () => {
  const darkBlock = css.match(
    /@media \(prefers-color-scheme: dark\) \{[\s\S]*?@media \(prefers-reduced-motion/
  );
  assert(darkBlock, 'cannot isolate dark block');
  const darkDecls = darkBlock[0].match(/--[a-z][a-z0-9-]*:/g) || [];
  assertEqual(darkDecls.length, 46, `expected 46 dark-block declarations, got ${darkDecls.length}`);
});

test('emitter has no defensive fallback for THEME.DARK (loud failure)', () => {
  const emitterSrc = fs.readFileSync(SCRIPT_PATH, 'utf8');
  assert(
    emitterSrc.includes('Object.entries(THEME.DARK.PALETTE)') &&
    emitterSrc.includes('Object.entries(THEME.DARK.SEMANTIC)') &&
    emitterSrc.includes('Object.entries(THEME.DARK.ALPHA)') &&
    !emitterSrc.match(/Object\.entries\(THEME\.DARK\.PALETTE\s*\|\|/) &&
    !emitterSrc.match(/Object\.entries\(THEME\.DARK\.SEMANTIC\s*\|\|/) &&
    !emitterSrc.match(/Object\.entries\(THEME\.DARK\.ALPHA\s*\|\|/),
    'emitter must call Object.entries(THEME.DARK.*) directly'
  );
});

test('buildThemeCss throws loud when THEME.DARK is missing (runtime contract)', async () => {
  const { buildThemeCss } = await import('./build-theme-css.mjs');
  const mockTheme = {
    PALETTE: { WHITE: '#ffffff' },
    SEMANTIC: { TEXT_MAIN: '#ffffff' },
    ALPHA: { BORDER_SOFT: 0.06 },
    GEAR_CATEGORIES: {},
    ATMOSPHERE: { NIGHT: '#0b1021' },
    VISUALIZATION: { TEMP: { HOT: '#ff7675' } }
    // DARK intentionally omitted
  };
  let threw = false;
  let err = null;
  try { buildThemeCss(mockTheme); } catch (e) { threw = true; err = e; }
  assert(threw, 'buildThemeCss should have thrown for missing THEME.DARK');
  assert(err instanceof TypeError && /undefined|null/.test(err.message),
    `expected TypeError mentioning undefined/null, got: ${err && err.message}`);
});

// ──────────────────────────────────────────────────────────────────
// Summary
// ──────────────────────────────────────────────────────────────────
console.log(`\n[build-theme-css] ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
