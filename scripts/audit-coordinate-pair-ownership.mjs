#!/usr/bin/env node
/**
 * scripts/audit-coordinate-pair-ownership.mjs
 * ---------------------------------------------------------------------------
 * Blocking tripwire for the "lat, lon" PARSER boundary.
 *
 * `js/route-ui-helpers.mjs` → `coordinatePair(label)` is the single canonical
 * parse of a coordinate pair out of a string. Nothing else may carry a
 * coordinate-pair regex.
 *
 * Why this is a gate and not a style note: the copies did not agree. Four
 * private ones existed at once with four different separator/range rules — one
 * accepted a space where the others did not, one accepted a semicolon, one
 * capped latitude at two digits, and one was not anchored at all, so it matched
 * a number pair inside any longer string. That is how one surface printed "My
 * Location" for a home base another surface printed as raw numbers: both read
 * the same label and reached different conclusions about whether it was
 * coordinates. Two consumers now route through the owner, and the rest are the
 * migration queue.
 *
 * The rule is ONE parse, so the sweep is deliberately narrow. "Number, number"
 * also describes a DATE (`(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+…)`) and an
 * rgba() literal; baselining those as coordinates forever would make the gate
 * wrong rather than strict. Only the first two capture groups are judged, and
 * the first must be preceded by nothing but anchors and whitespace.
 *
 * An UNANCHORED pair still counts as a finding. `(-?\d+(?:\.\d+)?)\s*,\s*(…)`
 * is a real parser, and it is the one shape a "must be anchored" rule would
 * most dangerously wave through.
 *
 * Mode:
 *   default    prints the inventory, then the GROWTH gate: it fails only on a
 *              NEW private file, or a known one that gained a copy it did not
 *              already hold. This is what `check:all` runs — the repo
 *              convention for paying down a boundary without freezing it.
 *   --gate     STRICT: fails on ANY private copy. The target state.
 *   --update   re-record the baseline after a deliberate migration.
 *   --json     machine-readable findings (used by the self-test).
 *
 * The gate also carries an ANTI-NO-OP floor: a sweep that finds nothing at all,
 * or an owner that has lost its parser, is a FAILURE. A detector that silently
 * stops matching is indistinguishable from a clean tree, and that is how a gate
 * like this one becomes decoration.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, 'scripts', 'coordinate-pair-ownership-baseline.json');

/** The one file allowed to parse a coordinate pair. */
export const OWNER = 'js/route-ui-helpers.mjs';
/** …and the one function in it allowed to do so. */
export const OWNER_SYMBOL = 'coordinatePair';

const SCAN_ROOTS = ['src', 'js', 'Utils', 'server'];
const SKIP_DIRS = new Set([
  'node_modules', 'public', 'vendor', '.git', '.freebuff', '.kilo',
  'dist', 'build', 'coverage', '.next',
]);

/**
 * Every regex LITERAL in `src`, with its 1-based line.
 *
 * A hand-rolled scanner, not a regex sweep, because a sweep cannot tell a
 * regex from a division (`a / b`) or from a string, and this tree is full of
 * both. It also has to read `.html` include files, which no JS parser accepts.
 * `/` opens a regex unless the previous token says it is a value: a closing
 * `)`/`]`/`}`, or an identifier that is NOT a keyword. The keyword carve-out is
 * not optional. `return /^(-?\d+...)$/.test(x)` ends the keyword with `n`, so
 * the naive "previous char is a letter → division" rule reads it as division
 * and the literal vanishes — which is how `PitchGuidePanel`'s
 * `_pgLooksLikeCoords` sat in the tree, in a file this gate was written to
 * watch, without being reported. A keyword is followed by an expression, and
 * an expression here can start with a regex.
 */
const KEYWORDS_BEFORE_EXPRESSION = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'do', 'else', 'case', 'yield', 'await', 'throw',
]);

export function scanRegexLiterals(src) {
  const out = [];
  let i = 0, line = 1, prev = '', lastWord = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; }
      i += 2; continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; i++;
      while (i < n && src[i] !== q) { if (src[i] === '\\') i++; else if (src[i] === '\n') line++; i++; }
      i++; prev = 'x'; lastWord = ''; continue;
    }
    if (c === '/') {
      const isDivision = /[)\]}]/.test(prev)
        || (/[A-Za-z0-9_$]/.test(prev) && !KEYWORDS_BEFORE_EXPRESSION.has(lastWord));
      if (!isDivision) {
        let j = i + 1, body = '', inClass = false, ok = true;
        for (; j < n; j++) {
          const d = src[j];
          if (d === '\\') { body += d + (src[j + 1] || ''); j++; continue; }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          else if (d === '\n') { ok = false; break; }
          body += d;
        }
        if (ok) {
          out.push({ body, line });
          j++;
          while (j < n && /[a-z]/.test(src[j])) j++;
          i = j; prev = 'x'; continue;
        }
      }
      i++; prev = '/'; lastWord = ''; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      lastWord = src.slice(i, j);
      prev = src[j - 1];
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      while (i < n && /[0-9.]/.test(src[i])) i++;
      prev = '0';
      lastWord = '';
      continue;
    }
    prev = c; i++;
  }
  return out;
}

/** Capture-group spans, tolerating one level of nesting (`(?:…)`). */
function captureGroups(body) {
  const spans = [];
  const stack = [];
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') { while (i < body.length && body[i] !== ']') { if (body[i] === '\\') i++; i++; } continue; }
    if (c === '(') { stack.push(body[i + 1] === '?' ? -1 : i); continue; }
    if (c === ')') {
      const start = stack.pop();
      if (start >= 0) spans.push([start, i + 1]);
    }
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

/**
 * A coordinate PAIR: the first two capture groups are each numeric, nothing but
 * anchors/whitespace precedes the first, and what sits between them admits a
 * comma or a semicolon.
 */
export function isCoordPair(body) {
  const groups = captureGroups(body);
  const numeric = groups.filter(([a, b]) => /\\d/.test(body.slice(a, b)));
  if (numeric.length < 2) return false;
  const [a1, b1] = numeric[0];
  const [a2] = numeric[1];
  // Only anchors, literal `\s` and plain whitespace may precede group 1.
  // Anything else means the groups are part of a larger expression
  // (a colour literal, a CSS declaration) rather than a bare pair.
  if (!/^(?:\^|\\s[*+?]?|\s)*$/.test(body.slice(0, a1))) return false;
  const between = body.slice(b1, a2);
  return between.includes(',') || between.includes(';');
}

function walk(dir, out = []) {
  let entries;
  try { entries = readdirSync(dir); } catch (_) { return out; }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    let st;
    try { st = statSync(abs); } catch (_) { continue; }
    if (st.isDirectory()) walk(abs, out);
    else if (/\.(mjs|js|html)$/.test(name)) out.push(abs);
  }
  return out;
}

const isTestFile = (rel) => /\.tests\.[cm]?js$/.test(rel) || /(^|\/)tests?\//.test(rel);

/**
 * Per-file inventory: every coordinate-pair regex it holds.
 * `owner: true` marks the one file allowed to parse a pair.
 */
export function collectCoordPairRegexes(root = ROOT) {
  const files = [];
  for (const r of SCAN_ROOTS) walk(join(root, r), files);
  const findings = {};
  for (const abs of files) {
    const rel = relative(root, abs).split('\\').join('/');
    let src;
    try { src = readFileSync(abs, 'utf8'); } catch (_) { continue; }
    const hits = [];
    for (const { body, line } of scanRegexLiterals(src)) {
      if (isCoordPair(body)) hits.push({ line, pattern: body });
    }
    if (hits.length) {
      findings[rel] = {
        owner: rel === OWNER,
        test: isTestFile(rel),
        count: hits.length,
        occurrences: hits,
      };
    }
  }
  return findings;
}

/** Production files only — tests legitimately construct pairs as fixtures. */
function productionOnly(findings) {
  return Object.fromEntries(Object.entries(findings).filter(([, v]) => !v.test));
}

/** The owner must keep exactly ONE parser. Two is the defect this gate exists
 *  to catch, and it is the one that cannot be deferred to a migration. */
export function ownerViolations(findings, ownerSrc) {
  const v = [];
  const owner = findings[OWNER];
  if (ownerSrc != null && !new RegExp(`export\\s+function\\s+${OWNER_SYMBOL}\\b`).test(ownerSrc)) {
    v.push({ file: OWNER, reason: `the owner no longer exports ${OWNER_SYMBOL}()` });
  }
  if (owner && owner.count !== 1) {
    v.push({
      file: OWNER,
      reason: `the owner holds ${owner.count} coordinate-pair regexes; it must hold exactly one`,
      occurrences: owner.occurrences,
    });
  }
  return v;
}

/** Strict gate: every private copy is a violation. */
export function runStrictGate(findings) {
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    for (const occ of findings[rel].occurrences) {
      out.push({ file: rel, line: occ.line, pattern: occ.pattern });
    }
  }
  return out;
}

/** Growth gate: only a NEW private file, or a known one gaining a copy, fails. */
export function runGrowthGate(findings, baseline) {
  const known = baseline.files || {};
  const violations = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    const was = known[rel];
    if (was === undefined) {
      violations.push({ file: rel, reason: 'new private coordinate-pair regex', count: findings[rel].count });
      continue;
    }
    if (findings[rel].count > was) {
      violations.push({ file: rel, reason: 'a known offender gained another copy', count: findings[rel].count, was });
    }
  }
  return violations;
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { version: 1, files: {} };
  try { return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return { version: 1, files: {} }; }
}

function writeBaseline(findings) {
  const files = {};
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    files[rel] = findings[rel].count;
  }
  writeFileSync(BASELINE_PATH, JSON.stringify({
    version: 1,
    updated: new Date().toISOString(),
    owner: OWNER,
    ownerSymbol: OWNER_SYMBOL,
    note: 'Private coordinate-pair regexes awaiting migration to RouteUiHelpers.'
        + 'coordinatePair(). Regenerate with `node scripts/audit-coordinate-pair-ownership.mjs --update`'
        + ' after migrating one. The growth gate fails on any NEW private file, or a known one'
        + ' gaining a copy. Test fixtures are reported but never gated.',
    files,
  }, null, 2) + '\n');
  return files;
}

function main() {
  const argv = process.argv.slice(2);
  const findings = collectCoordPairRegexes(ROOT);
  let ownerSrc = null;
  try { ownerSrc = readFileSync(join(ROOT, OWNER), 'utf8'); } catch (_) { /* reported below */ }

  if (argv.includes('--json')) {
    console.log(JSON.stringify({
      owner: OWNER, findings, violations: ownerViolations(findings, ownerSrc),
    }, null, 2));
    return;
  }

  if (argv.includes('--update')) {
    const files = writeBaseline(findings);
    const n = Object.values(files).reduce((s, v) => s + v, 0);
    console.log(`[audit-coordinate-pair-ownership] baseline recorded — ${Object.keys(files).length} private file(s), ${n} private regex(es)`);
    process.exit(0);
  }

  const total = Object.values(findings).reduce((s, v) => s + v.count, 0);
  const owner = findings[OWNER];
  const testFiles = Object.entries(findings).filter(([, v]) => v.test);
  console.log('[audit-coordinate-pair-ownership] owner: ' + OWNER + ' → ' + OWNER_SYMBOL + '()');
  console.log(`[audit-coordinate-pair-ownership] ${total} coordinate-pair regex(es) in ${Object.keys(findings).length} file(s)`
    + ` — owner ${owner ? owner.count : 0}, private ${total - (owner ? owner.count : 0)}`
    + ` (${testFiles.length} test file(s) reported, not gated)`);

  // ANTI-NO-OP: a sweep that found nothing, or an owner with no parser, means
  // the detector stopped working — not that the tree is clean.
  if (!owner) {
    console.error('✗ audit-coordinate-pair-ownership: the owner holds NO coordinate-pair regex.');
    console.error('  Either the parser moved or the sweep is broken; both make this gate meaningless.');
    process.exit(1);
  }
  if (total === 0) {
    console.error('✗ audit-coordinate-pair-ownership: the sweep found nothing at all.');
    process.exit(1);
  }

  const ownerBad = ownerViolations(findings, ownerSrc);
  if (ownerBad.length) {
    for (const v of ownerBad) console.error(`  ✗ ${v.file}: ${v.reason}`);
    console.error('✗ audit-coordinate-pair-ownership: the owner is not a single owner.');
    process.exit(1);
  }

  if (argv.includes('--gate')) {
    const violations = runStrictGate(findings);
    console.log(`[audit-coordinate-pair-ownership] strict gate: ${violations.length} private regex(es)`);
    for (const v of violations) console.log(`  - ${v.file}:${v.line}  /${v.pattern}/`);
    if (violations.length) {
      console.error('✗ audit-coordinate-pair-ownership: a private coordinate-pair regex exists outside the owner.');
      process.exit(1);
    }
    console.log('✓ audit-coordinate-pair-ownership: the owner is the only coordinate-pair parser.');
    process.exit(0);
  }

  const baseline = readBaseline();
  const violations = runGrowthGate(findings, baseline);
  if (violations.length) {
    console.error('✗ audit-coordinate-pair-ownership: ' + violations.length + ' NEW private coordinate-pair regex(es) since the baseline:');
    for (const v of violations) console.error(`  - ${v.file} — ${v.reason} (${v.count}${v.was !== undefined ? ', baseline ' + v.was : ''})`);
    console.error('  Parse a coordinate pair with RouteUiHelpers.coordinatePair() — the one owner.');
    process.exit(1);
  }
  console.log('✓ audit-coordinate-pair-ownership: no new private coordinate-pair regex (baseline holds)');
  console.log(`  ${Object.keys(baseline.files || {}).length} private file(s) remain on the migration queue.`);
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('audit-coordinate-pair-ownership.mjs')) main();
