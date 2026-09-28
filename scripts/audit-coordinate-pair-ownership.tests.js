/**
 * scripts/audit-coordinate-pair-ownership.tests.js
 * ---------------------------------------------------------------------------
 * Locks the behaviour of scripts/audit-coordinate-pair-ownership.mjs.
 *
 * A gate is only as good as the sweep behind it, and the failure mode that
 * matters is SILENT: a detector that stops matching reports a clean tree, the
 * gate goes green, and everyone believes the boundary still holds. So these
 * tests plant a copy in a throwaway tree and demand it be found, plant the
 * things that are NOT copies and demand they be left alone, and finish on the
 * real repository — where a sweep that found nothing would have to fail.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OWNER,
  collectCoordPairRegexes,
  isCoordPair,
  ownerViolations,
  runGrowthGate,
  runStrictGate,
  scanRegexLiterals,
} from './audit-coordinate-pair-ownership.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

/**
 * Build a throwaway repo-shaped tree and run the real collector over it.
 * `src` is always present so the walk has somewhere to descend.
 */
function scanFixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'coord-pair-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const [rel, body] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
    return collectCoordPairRegexes(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const CANONICAL = 'var m = s.match(/^(-?\\d+\\.?\\d*)\\s*[,;\\s]\\s*(-?\\d+\\.?\\d*)$/);';

// -----------------------------------------------------------------------
// 1. Every copy shape the tree actually uses is detected
// -----------------------------------------------------------------------
test('detects every coordinate-pair shape in the tree', () => {
  for (const re of [
    /^(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)$/,       // the owner's own
    /^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/,
    /^(-?\d{1,2}\.?\d*)\s*[,;]\s*(-?\d{1,3}\.?\d*)\s*$/,
    /^\s*(-?\d+\.?\d*)\s*[ ,;]+\s*(-?\d+\.?\d*)\s*$/,
    /^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/,
    /^(\-?\d+\.?\d*)\s*[,;\s]\s*(\-?\d+\.?\d*)$/, // the escaped-hyphen variant
  ]) {
    assert.equal(isCoordPair(re.source.slice(1, -1)), true, `missed ${re}`);
  }
});

test('detects an UNANCHORED pair (the shape an anchor rule would wave through)', () => {
  assert.equal(isCoordPair('(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)'), true,
    'a coordinate parser with no ^ or $ is still a coordinate parser');
});

// -----------------------------------------------------------------------
// 2. The near-misses are NOT reported — a gate that flags a date is wrong
// -----------------------------------------------------------------------
test('does not report a date as a coordinate pair', () => {
  // Its first two fields are separated by '/', which is why the sweep judges
  // groups 1 and 2 rather than "any two comma-separated numbers" — the
  // `[ ,]+` before the time would otherwise match.
  assert.equal(isCoordPair('^(\\d{1,2})\\/(\\d{1,2})\\/(\\d{4})(?:[ ,]+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?'), false);
  assert.equal(isCoordPair('^(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})'), false);
});

test('does not report rgba channels or CSS declarations', () => {
  assert.equal(isCoordPair('rgba\\((\\d+),\\s*(\\d+),\\s*(\\d+),\\s*([\\d.]+)\\)'), false);
  assert.equal(isCoordPair('top:\\s*(-?[\\d.]+)px;\\s*\\n\\s*right:\\s*(-?[\\d.]+)px;'), false);
});

test('does not report a single number, a duration or a semver', () => {
  assert.equal(isCoordPair('^-?\\d+\\.?\\d*$'), false);
  assert.equal(isCoordPair('(\\d+)\\s*h\\s*(\\d*)\\s*m?'), false);
  assert.equal(isCoordPair('(\\d+)\\.(\\d+)\\.(\\d+)'), false);
  assert.equal(isCoordPair('^[\\d,;]+$'), false);
});

// -----------------------------------------------------------------------
// 3. The scanner: regex vs division vs string vs comment
// -----------------------------------------------------------------------
test('the scanner does not read a division as a regex literal', () => {
  const found = scanRegexLiterals('var q = a / b / c;\nvar r = /x(y)z/;\n');
  assert.deepEqual(found.map((m) => m.body), ['x(y)z']);
});

test('the scanner skips regexes inside strings and comments', () => {
  const src = [
    "var s = 'see /^(-?\\\\d+)\\\\s*,\\\\s*(-?\\\\d+)$/ for details';",
    '// commented out /(-?\\d+)\\s*,\\s*(-?\\d+)$/',
    '/* block /(-?\\d+)\\s*,\\s*(-?\\d+)$/ too */',
    'var real = /(-?\\d+)\\s*,\\s*(-?\\d+)$/;',
  ].join('\n');
  const found = scanRegexLiterals(src);
  assert.equal(found.length, 1, `expected one literal, got ${found.length}`);
  assert.equal(isCoordPair(found[0].body), true);
});

test('the scanner reports a usable line number', () => {
  assert.equal(scanRegexLiterals('\n\nvar r = /(-?\\d+)\\s*,\\s*(-?\\d+)$/;\n')[0].line, 3);
});

// A `/` after a KEYWORD opens a regex, not a division. Without this carve-out
// the previous char of `return /…/` is the `n` of `return`, so the naive rule
// reads division and the literal disappears — which is exactly how
// `PitchGuidePanel._pgLooksLikeCoords` was invisible to this gate in a file it
// exists to watch. A keyword is followed by an expression, and an expression
// here can begin with a regex.
test('a regex directly after a keyword is a REGEX, not a division', () => {
  for (const src of [
    '  return /^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/.test(x);',
    '  var t = typeof /^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/;',
    '  var f = () => /^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/;',
    '  if (/^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/.test(v)) return 1;',
    '  o = { k: /^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/ };',
    '  case /^(-?\\d+)\\s*[,;]\\s*(-?\\d+)$/: break;',
  ]) {
    const found = scanRegexLiterals(src);
    assert.equal(found.length, 1, `expected one literal in ${src.trim()} — got ${found.length}`);
    assert.equal(isCoordPair(found[0].body), true, `missed the pair in ${src.trim()}`);
  }
});

test('…and a real division is still not a regex', () => {
  for (const src of [
    '  var q = a / b / c;',
    '  var w = x / y;',
    '  var z = 10 / 2;',
    '  var v = f(x) / 2;',
    '  return ratio / total;',
  ]) {
    assert.equal(scanRegexLiterals(src).length, 0, `read a division as a regex in ${src.trim()}`);
  }
});

test('a copy hidden in a .html include is found, not just .mjs', () => {
  const found = scanFixture({ 'src/thing.html': `<script>\n${CANONICAL}\n</script>` });
  assert.equal(found['src/thing.html']?.count, 1, 'the include pipeline is a real source of copies');
});

// -----------------------------------------------------------------------
// 4. The gates
// -----------------------------------------------------------------------
test('a NEW private file fails the growth gate', () => {
  const found = scanFixture({ 'src/old.mjs': CANONICAL, 'src/new.mjs': CANONICAL });
  const v = runGrowthGate(found, { files: { 'src/old.mjs': 1 } });
  assert.equal(v.length, 1);
  assert.equal(v[0].file, 'src/new.mjs');
  assert.match(v[0].reason, /new private/);
});

test('a known offender GAINING a copy fails the growth gate', () => {
  const found = scanFixture({ 'src/a.mjs': `${CANONICAL}\n${CANONICAL}` });
  const v = runGrowthGate(found, { files: { 'src/a.mjs': 1 } });
  assert.equal(v.length, 1);
  assert.match(v[0].reason, /another copy/);
});

test('a file LOSING a copy passes — migration is progress, not a regression', () => {
  const found = scanFixture({ 'src/a.mjs': CANONICAL });
  assert.deepEqual(runGrowthGate(found, { files: { 'src/a.mjs': 3 } }), []);
});

test('the growth gate never gates the owner or a test fixture', () => {
  const found = scanFixture({
    [OWNER]: CANONICAL,
    'src/c.tests.js': CANONICAL,
  });
  assert.deepEqual(runGrowthGate(found, { files: {} }), [],
    'the owner and fixtures leaked into the growth gate');
});

test('the strict gate reports every private production copy, with evidence', () => {
  const found = scanFixture({
    [OWNER]: CANONICAL,
    'src/a.mjs': CANONICAL,
    'src/b.mjs': `${CANONICAL}\n${CANONICAL}`,
    'src/c.tests.js': CANONICAL,
  });
  const v = runStrictGate(found);
  assert.equal(v.length, 3, JSON.stringify(v));
  assert.ok(!v.some((x) => x.file === OWNER), 'the owner is never its own violation');
  assert.ok(!v.some((x) => x.file === 'src/c.tests.js'), 'fixtures are not violations');
  for (const x of v) assert.ok(x.line > 0 && x.pattern, `no evidence on ${JSON.stringify(x)}`);
});

test('the owner holding TWO parsers is itself a violation', () => {
  const found = scanFixture({ [OWNER]: `${CANONICAL}\n${CANONICAL}` });
  const v = ownerViolations(found, 'export function coordinatePair(label) {}');
  assert.equal(v.length, 1);
  assert.match(v[0].reason, /exactly one/);
});

test('the owner that stops exporting the parser is a violation', () => {
  const found = scanFixture({ [OWNER]: CANONICAL });
  const v = ownerViolations(found, 'function helper() {}');
  assert.equal(v.length, 1);
  assert.match(v[0].reason, /no longer exports/);
});

// -----------------------------------------------------------------------
// 5. THE REGRESSION THAT MATTERS: on the real repo it must not pass by
//    scanning nothing
// -----------------------------------------------------------------------
test('on the REAL repo the sweep finds the known offenders (it is not vacuous)', () => {
  const found = collectCoordPairRegexes(REPO_ROOT);
  const strict = runStrictGate(found);
  assert.ok(strict.length > 0,
    'a scanner bug that finds nothing would report clean forever; the real tree '
    + 'has known offenders, so the collector must find them');
  assert.ok(found[OWNER], 'the owner file was not swept at all');
  assert.equal(found[OWNER].count, 1, 'the owner must hold exactly one coordinate-pair regex');
  assert.ok(!strict.some((v) => v.file === OWNER), 'the owner is never its own violation');
  for (const v of strict) {
    assert.ok(v.file && v.line > 0 && v.pattern, `a real finding lost its evidence: ${JSON.stringify(v)}`);
  }
});

// The anti-no-op floor above only catches a sweep that finds NOTHING. A sweep
// that finds a BIASED SUBSET is the quieter failure, and the shape that hid one
// copy of every offending file in the tree: a regex written directly after a
// keyword, which a naive scanner reads as division.
//
// The evidence is a FIXTURE, not the live tree, on purpose. This assertion used
// to look for a real finding on a `return /…/` line — which meant the guarantee
// silently depended on the migration queue still HAPPENING to contain one. The
// Pitch guide was the last such line, and migrating it away would have turned a
// passing guarantee into a red test with no defect in sight. A floor must not be
// satisfied (or broken) by the shape of the debt it is policing.
test('the sweep reaches a regex written directly after a keyword', () => {
  for (const stmt of [
    'return /^(-?\\d+\\.?\\d*)\\s*,\\s*(-?\\d+\\.?\\d*)$/.test(s);',
    'return /^\\s*(-?\\d{1,2}\\.?\\d*)\\s*,\\s*(-?\\d{1,3}\\.?\\d*)\\s*$/.exec(s);',
    'if (typeof x === "string" && /^(-?\\d+\\.?\\d*)[;\\s](-?\\d+\\.?\\d*)$/.test(x)) {',
  ]) {
    const found = scanFixture({ 'src/thing.mjs': 'function f(s) {\n  ' + stmt + '\n}\n' });
    assert.ok(Object.keys(found).length === 1,
      'a coordinate regex written as `' + stmt.slice(0, 24) + '…` was NOT reached — the '
      + 'keyword carve-out has probably been dropped, which makes the sweep blind to every '
      + 'copy written that way');
  }
});

test('the recorded baseline is green on its own tree and is not stale', () => {
  const baseline = JSON.parse(
    readFileSync(join(REPO_ROOT, 'scripts', 'coordinate-pair-ownership-baseline.json'), 'utf8'));
  assert.ok(baseline.files && Object.keys(baseline.files).length > 0,
    'an empty baseline would pass on any tree, including one with new copies');
  const found = collectCoordPairRegexes(REPO_ROOT);
  assert.deepEqual(runGrowthGate(found, baseline), [],
    'the gate is not green on its own tree — a stale baseline fails every build');
  for (const rel of Object.keys(baseline.files)) {
    assert.ok(readFileSync(join(REPO_ROOT, rel), 'utf8').length >= 0,
      `baseline lists ${rel}, which no longer exists — drop it with --update`);
  }
});
