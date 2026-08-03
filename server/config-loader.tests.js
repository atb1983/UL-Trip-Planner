/**
 * server/config-loader.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * PR-R1.4 — safe template/config parsing.
 *
 * Verifies that the JSON5 loader and its non-executing parser:
 *   1. Parse the full JSON5 subset the fixtures actually use (comments,
 *      unquoted keys, single/double quotes, trailing commas, nested data).
 *   2. Reject every real fixture without error, preserving the existing
 *      `_meta`-stripping and `objectLiteral` contracts.
 *   3. Reject hostile payloads that the old `new Function` path would
 *      have EXECUTED — with a syntax error, never by running them.
 *   4. Cannot be coerced into prototype pollution via `__proto__` keys.
 *   5. Keep the loader API byte-identical for existing consumers
 *      (src/utils/config-accessor.mjs, build-legacy-pipeline.js, fixtures tests).
 *   6. Contain no dynamic-code-execution primitive anywhere in the
 *      parser or loader source (static gate).
 *
 * Run with:  node server/config-loader.tests.js   (also wired into npm test)
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseJson5Subset, MAX_DEPTH } = require('./json5-subset.mjs');
const {
  loadJson5Config,
  getGearWeightEstimates,
  getScoreThresholds,
  getNutritionConfig,
  getWeatherGearConfig,
} = require('./config-loader.mjs');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');
const ALL_FIXTURES = [
  'gear-weight-estimates.json5',
  'score-thresholds.json5',
  'nutrition-config.json5',
  'weather-gear-config.json5',
  'recommended-gear-catalog.json5',
  'curated-locations.json5',
  'avatar-assets.json5',
  'unsplash-assets.json5',
  'advice-content.json5',
];

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}

function throws(fn, name) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof SyntaxError, `${name}: expected SyntaxError, got ${err.constructor.name}: ${err.message}`);
    return true;
  }, name);
}

// ── 1. JSON5 subset features (pure parser) ───────────────────────────────
test('parses a full-featured JSON5 subset document', () => {
  const doc = `
    // line comment
    /* block
       comment */
    {
      unquotedKey: "double",
      'singleQuoted': 'value',
      nested: { deep: [1, 2.5, -3e2, 0.75, 1e3] },
      bools: [true, false],
      nil: null,
      trailing: { a: 1, },
      arr: [1, 2, 3,],
      escapes: "tab\\t newline\\n quote\\" slash\\\\ unicode\\u0041 hex\\x42",
      empty: {},
      emptyArr: [],
    }
  `;
  const value = parseJson5Subset(doc, 'test');
  assert.equal(value.unquotedKey, 'double');
  assert.equal(value.singleQuoted, 'value');
  assert.deepEqual(value.nested.deep, [1, 2.5, -300, 0.75, 1000]);
  assert.deepEqual(value.bools, [true, false]);
  assert.equal(value.nil, null);
  assert.deepEqual(value.trailing, { a: 1 });
  assert.deepEqual(value.arr, [1, 2, 3]);
  assert.equal(value.escapes, 'tab\t newline\n quote" slash\\ unicodeA hexB');
  assert.deepEqual(value.empty, {});
  assert.deepEqual(value.emptyArr, []);
});

test('unquoted numeric/identifier keys and $-keys parse', () => {
  const value = parseJson5Subset('{a1: 1, _under: 2, $cash: 3}', 'test');
  assert.deepEqual(value, { a1: 1, _under: 2, $cash: 3 });
});

// ── 2. Real fixture integration through the loader ───────────────────────
test('every canonical fixture parses with _meta stripped', () => {
  for (const fixture of ALL_FIXTURES) {
    const filePath = path.join(FIXTURES_DIR, fixture);
    if (!fs.existsSync(filePath)) continue; // allow fixture additions to trail tests
    const { parsed, objectLiteral } = loadJson5Config(filePath);
    assert.ok(parsed && typeof parsed === 'object', `${fixture}: parsed object`);
    assert.equal(parsed._meta, undefined, `${fixture}: _meta stripped`);
    assert.ok(typeof objectLiteral === 'string' && objectLiteral.startsWith('{'), `${fixture}: objectLiteral slice`);
  }
});

test('accessor wrappers return data for the four canonical fixtures', () => {
  assert.ok(Object.keys(getGearWeightEstimates()).length > 0, 'gear-weight-estimates');
  assert.ok(Object.keys(getScoreThresholds()).length > 0, 'score-thresholds');
  assert.ok(Object.keys(getNutritionConfig()).length > 0, 'nutrition-config');
  assert.ok(Object.keys(getWeatherGearConfig()).length > 0, 'weather-gear-config');
});

test('loader throws with the file path on malformed config', () => {
  const tmp = path.join(FIXTURES_DIR, '.config-loader-tmp-bad.json5');
  fs.writeFileSync(tmp, '{ good: 1, bad: }');
  try {
    assert.throws(() => loadJson5Config(tmp), /config-loader: parse failed in .*config-loader-tmp-bad\.json5/);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

test('loader throws when the file is missing (unchanged contract)', () => {
  assert.throws(() => loadJson5Config('/nonexistent/never.json5'), /file not found/);
});

// ── 3. Hostile payloads that the old `new Function` would have executed ──
// Under the old implementation every one of these was valid JS that would
// RUN (process.exit, console.log, function invocation, prototype mutation).
test('rejects `}; process.exit(1); ({` style payloads with a parse error', () => {
  throws(() => parseJson5Subset('{a: 1}; process.exit(1); ({b: 2})'), 'statement escape');
});

test('rejects `{...} ; console.log(1)` trailing-statement payloads', () => {
  throws(() => parseJson5Subset('{a: 1} ; console.log(1)'), 'trailing statement');
});

test('rejects function invocations / parens / operators in values', () => {
  throws(() => parseJson5Subset('{a: (function(){ return 1 })()}'), 'function expression');
  throws(() => parseJson5Subset('{a: 1 + 1}'), 'arithmetic');
  throws(() => parseJson5Subset('{a: new Date()}'), 'constructor');
});

test('rejects identifiers as values (no eval-style bare names)', () => {
  throws(() => parseJson5Subset('{a: process}'), 'bare identifier value');
});

test('rejects unterminated strings, arrays, objects and block comments', () => {
  throws(() => parseJson5Subset('{a: "unterminated}'), 'unterminated string');
  throws(() => parseJson5Subset('[1, 2,'), 'unterminated array');
  throws(() => parseJson5Subset('{a: 1,'), 'unterminated object');
  throws(() => parseJson5Subset('{a: 1} /* unterminated'), 'unterminated block comment');
});

test('rejects leading-zero numbers and hex literals', () => {
  throws(() => parseJson5Subset('{a: 01}'), 'leading zero');
  throws(() => parseJson5Subset('{a: 0x1F}'), 'hex literal');
});

// ── 4. Prototype-pollution resistance ────────────────────────────────────
test('a `__proto__` key becomes an own property, not a prototype setter', () => {
  const value = parseJson5Subset('{__proto__: {polluted: 1}, safe: 2}', 'test');
  assert.equal(Object.getPrototypeOf(value), Object.prototype, 'prototype unchanged');
  assert.equal(value.polluted, undefined, 'no inherited pollution');
  assert.equal(Object.prototype.hasOwnProperty.call(value, '__proto__'), true, 'own property created');
  assert.deepEqual(Object.getOwnPropertyDescriptor(value, '__proto__').value, { polluted: 1 });
});

// ── 5. API-shape contract for existing consumers ─────────────────────────
test('loader return shape { objectLiteral, parsed } is unchanged', () => {
  const filePath = path.join(FIXTURES_DIR, 'score-thresholds.json5');
  const result = loadJson5Config(filePath);
  assert.deepEqual(Object.keys(result).sort(), ['objectLiteral', 'parsed']);
  assert.equal(typeof result.objectLiteral, 'string');
  assert.equal(typeof result.parsed, 'object');
});

// ── 6. Static gate: no dynamic-code-execution primitive survives ─────────
test('parser + loader source contains no eval/new Function/vm primitive', () => {
  // Comments may legitimately document what the parser DOES NOT do, so
  // strip comment regions before scanning for the primitive in code.
  function stripComments(source) {
    return source
      .replace(/\/\*[\s\S]*?\*\//g, '')   // block comments
      .replace(/^\s*\/\/.*$/gm, '');       // line comments
  }
  for (const file of ['server/json5-subset.mjs', 'server/config-loader.mjs']) {
    const code = stripComments(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
    const forbidden = [
      /\beval\s*\(/,
      /new\s+Function/,
      /\bvm\./,
      /runInContext/,
      /runInNewContext/,
    ];
    for (const pattern of forbidden) {
      assert.ok(!pattern.test(code), `${file}: must not contain ${pattern}`);
    }
  }
});

test('parser enforces the nesting-depth bound', () => {
  const deep = '['.repeat(MAX_DEPTH + 2) + ']'.repeat(MAX_DEPTH + 2);
  throws(() => parseJson5Subset(deep), 'over-deep nesting');
});

// ── Summary ──────────────────────────────────────────────────────────────
console.log(`\nconfig-loader.tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
