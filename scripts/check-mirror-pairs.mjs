#!/usr/bin/env node
/**
 * scripts/check-mirror-pairs.mjs
 * ------------------------------
 * Drift-prevention guard for ARCHITECTURE.md §9.4.B rule #1 (Phase 8d).
 *
 * Scans the project for `.mjs` + `.js` mirror pairs that share a
 * basename (e.g.  `src/components/GearLogicManagerComponent.mjs` + `.js`,
 * `src/legacy/Component_Inspiration.mjs` + `.js`). Reads each pair's line count
 * and fails CI if the drift between them exceeds `--tolerance`.
 *
 * Usage:
 *   node scripts/check-mirror-pairs.mjs                 # strict, exit 1 on drift > 20 lines
 *   node scripts/check-mirror-pairs.mjs --tolerance 50  # looser tolerance
 *   node scripts/check-mirror-pairs.mjs --report-only   # never exits non-zero
 *   node scripts/check-mirror-pairs.mjs --include-tests # audit *.tests.js mirrors too
 *
 * Skip list:
 *   - node_modules/, .git/, .kilo/, dist/, scripts/, fixtures/, public/fragments/, .vscode/
 *   - test runs (via --include-tests opt-in)
 *
 * Exit semantics:
 *   - 0  : no drift ≥ tolerance (or --report-only)
 *   - 1  : pairs found diverging beyond tolerance (strict mode only)
 *
 * Heuristic: counts file lines via `String.prototype.split('\n').length`
 * which matches `wc -l` for files ending in a newline and under-counts
 * by 1 for files without one. Same trade-off as `wc -l`, intentionally.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';

const ROOT = process.cwd();

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.kilo',
  'dist',
  'scripts',
  'fixtures',
  'public/fragments',
  '.vscode',
]);

const ALLOW_EXTS = new Set(['.js', '.mjs']);

const args = process.argv.slice(2);
const TOLERANCE_DEFAULT = 20;
let tolerance = TOLERANCE_DEFAULT;
let reportOnly = false;
let includeTests = false;
for (const a of args) {
  if (a === '--report-only') reportOnly = true;
  else if (a === '--strict') reportOnly = false;
  else if (a === '--include-tests') includeTests = true;
  else if (a.startsWith('--tolerance=')) tolerance = Math.max(0, parseInt(a.slice('--tolerance='.length), 10) || 0);
  else if (a === '--tolerance') {
    const i = args.indexOf(a);
    const next = args[i + 1];
    if (next) tolerance = Math.max(0, parseInt(next, 10) || 0);
  }
}

/**
 * Recursively walk `dir` and drop paths matching SKIP_DIRS or down into
 * SKIP_DIRS subtrees. Filters to {.js, .mjs} extension. Optionally
 * filters out *.tests.js when --include-tests is OFF.
 */
function walk(dir, prefix = '') {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    const rel = prefix ? prefix + sep + name : name;
    let s;
    try { s = statSync(abs); } catch { continue; }
    if (s.isDirectory()) {
      out.push(...walk(abs, rel));
    } else if (s.isFile() && ALLOW_EXTS.has(extname(name))) {
      if (!includeTests && /\.tests?\.[mc]?js$/.test(name)) continue;
      out.push(rel);
    }
  }
  return out;
}

function bucketRelByBase(rel) {
  // Strip the .mjs / .js tail to get a basename; bucket identical basenames.
  let base;
  if (rel.endsWith('.mjs')) base = rel.slice(0, -4);
  else if (rel.endsWith('.js')) base = rel.slice(0, -3);
  else return null;
  return base;
}

function countLines(rel) {
  try {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    // `wc -l` semantics: count of '\n' bytes. Files without a trailing
    // newline under-count by 1; matching `wc -l` behaviour.
    return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  } catch {
    return 0;
  }
}

function main() {
  const all = walk(ROOT).filter(bucketRelByBase);
  const buckets = new Map();
  for (const rel of all) {
    const base = bucketRelByBase(rel);
    if (!buckets.has(base)) buckets.set(base, { mjs: null, js: null });
    const b = buckets.get(base);
    if (rel.endsWith('.mjs')) b.mjs = rel;
    else if (rel.endsWith('.js')) b.js = rel;
  }

  const rows = [];
  for (const [base, pair] of buckets) {
    if (!pair.mjs || !pair.js) continue; // need both flavours
    const mjsLines = countLines(pair.mjs);
    const jsLines = countLines(pair.js);
    const drift = Math.abs(mjsLines - jsLines);
    rows.push({ base, mjs: pair.mjs, mjsLines, js: pair.js, jsLines, drift });
  }
  rows.sort((a, b) => b.drift - a.drift || a.base.localeCompare(b.base));

  // Adjust column widths so the table reads well.
  const baseW = Math.max(4, ...rows.map(r => r.base.length));
  const mjsW = Math.max(3, ...rows.map(r => r.mjs.length));
  const jsW = Math.max(2, ...rows.map(r => r.js.length));
  console.log(
    `${'base'.padEnd(baseW)}  ${'.mjs'.padEnd(mjsW)}  ${'.js'.padEnd(jsW)}  drift  diverges?`,
  );
  for (const r of rows) {
    const diverges = r.drift > tolerance;
    console.log(
      `${r.base.padEnd(baseW)}  ${r.mjs.padEnd(mjsW)}  ${r.js.padEnd(jsW)}  ${String(r.mjsLines).padStart(4)} vs ${String(r.jsLines).padStart(4)}  ${diverges ? `YES (drift ${r.drift} > tolerance ${tolerance})` : 'no'}`,
    );
  }
  if (rows.length === 0) {
    console.log('(no `.mjs`+`.js` mirror pairs found)');
  } else {
    const diverging = rows.filter(r => r.drift > tolerance);
    console.log('');
    console.log(`${rows.length} mirror pair(s) found; ${diverging.length} diverging beyond tolerance ${tolerance}.`);
    if (diverging.length > 0 && !reportOnly) {
      console.error(`Mirror-pair drift detected (${diverging.length} of ${rows.length}). Pass --report-only to log without failing.`);
      process.exit(1);
    }
  }
}

try {
  main();
} catch (err) {
  console.error('check-mirror-pairs: unexpected error:', err);
  process.exit(reportOnly ? 0 : 1);
}
