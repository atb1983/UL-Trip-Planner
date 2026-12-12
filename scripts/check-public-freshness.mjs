#!/usr/bin/env node
/**
 * scripts/check-public-freshness.mjs
 * ----------------------------------
 * Fails when a SERVED `public/` copy no longer matches the source it is built
 * from, so a fix that only exists in `src/` (or `js/`, or a `fixtures/` SOT) can
 * never ship stale again.
 *
 * WHY THIS GATE EXISTS
 * ====================
 * `public/` is the built, served tree: `vite build` writes it (with
 * `emptyOutDir: false`) and the app is served from it. So an edit to a source
 * file is invisible to every other
 * audit — they all read the source tree — while the browser keeps loading the
 * previously built copy. That is how a fixed `src/panels/X.mjs` can be verified
 * by the whole suite and still behave exactly as before in the running app.
 * The gate closes that hole by comparing each served artifact against the
 * source(s) it is built from (see `scripts/public-freshness-map.mjs`).
 *
 * WHAT IT CHECKS
 * ==============
 *   • DIVERGED   — a byte-identical mirror that is not a copy of its source.
 *   • STALE      — a rewritten/composed artifact that no longer matches the
 *                  build record: one of its inputs was added, edited or
 *                  removed after the last build, or the served file itself was
 *                  touched afterwards.
 *   • MISSING    — a source the builder ships with no served counterpart: the
 *                  build has not run since that file appeared.
 *   • UNVERIFIED — no build record for that artifact, so there is nothing to
 *                  compare it to. Advisory (the fix is `npm run
 *                  stamp:public-freshness`); `--strict-unverified` blocks.
 *   • ORPHAN     — a served file no source produces (`emptyOutDir: false` keeps
 *                  renamed/deleted sources' copies alive). Reported as warnings
 *                  by default; `--orphans=error` makes them blocking, and they
 *                  are never silently ignored: each one names the file.
 *
 * WHY CONTENT, NOT TIMESTAMPS
 * ===========================
 * The obvious rule — "the served copy is older than its source" — is not safe
 * to enforce. `git checkout` stamps every file with the checkout time in index
 * order, so in a fresh clone `src/` lands after `public/` and every artifact
 * would read as stale on a machine that has just cloned the repo (and on CI).
 * mtime also cannot see the case that actually ships: a source fix COMMITTED
 * alongside a stale `public/` copy. So the two decisions are content-based —
 * mirror bytes for copies, the build record (`public-freshness-map.mjs`
 * `MANIFEST_PATH`) for everything the build rewrites or composes — and the
 * result is the same in a fresh clone, in CI and on a working copy mid-edit.
 * One consequence worth stating: this gate cannot prove that a build ran, only
 * that the served bytes are the ones the last recorded build produced from the
 * current sources.
 *
 * Exit codes: 0 clean, 1 findings (or a mapping/include error), 2 usage.
 *
 * Usage
 * -----
 *   node scripts/check-public-freshness.mjs                    # blocking gate
 *   node scripts/check-public-freshness.mjs --report-only      # never exit 1 on findings
 *   node scripts/check-public-freshness.mjs --orphans=error    # orphans are findings too
 *   node scripts/check-public-freshness.mjs --strict-unverified # a missing build record blocks
 *   node scripts/check-public-freshness.mjs --require-output   # an unbuilt checkout blocks too
 *   node scripts/check-public-freshness.mjs --json             # machine-readable
 *   node scripts/check-public-freshness.mjs --max=40           # findings listed per class
 *
 * NOTHING SERVED IS NOT A FAILURE. `public/` is build output and is not tracked
 * (`.gitignore` → `public/*`), so a fresh clone, and any job that does not run
 * the build, has no served copy at all — every declared pair then reads as
 * MISSING, which would fail a checkout nobody has edited. With no served root
 * this run SKIPs (exit 0, `--json` carries `skipped: 'no-served-output'`);
 * `--require-output` is the opposite contract, for a pipeline that was supposed
 * to have built first.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROOT,
  MANIFEST_PATH,
  buildPairs,
  bytesOf,
  diffFingerprint,
  findServedOrphans,
  fingerprintOf,
  provenancePairs,
  readManifest,
} from './public-freshness-map.mjs';

/** Standing leftovers are listed here (repo convention: a JSON baseline beside
 *  the audit that reads it). A NEW orphan is a finding; the baselined ones are
 *  reported as known debt so the gate stays usable while the cleanup is its own
 *  change. `--orphans=error` promotes the known ones too. */
// fileURLToPath, not URL.pathname: this repo's own path contains a space
// ("UL Trip Planner"), which pathname leaves percent-encoded — the baseline
// then silently reads as missing and every baselined orphan looks new.
const BASELINE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public-freshness-baseline.json');
function readBaseline() {
  try {
    const raw = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    return Array.isArray(raw.orphans) ? raw.orphans : [];
  } catch (_) { return []; }
}

const args = process.argv.slice(2);
let reportOnly = false;
let json = false;
let maxListed = 12;
let orphansAreErrors = false;
let unverifiedAreErrors = false;
let requireOutput = false;
for (const a of args) {
  if (a === '--report-only') reportOnly = true;
  else if (a === '--json') json = true;
  else if (a === '--strict-unverified') unverifiedAreErrors = true;
  else if (a === '--require-output') requireOutput = true;
  else if (a === '--help' || a === '-h') {
    console.log('Usage: node scripts/check-public-freshness.mjs [--report-only] [--json] [--max=N]'
      + ' [--orphans=error] [--strict-unverified] [--require-output]');
    process.exit(0);
  } else if (a.startsWith('--max=')) {
    maxListed = Math.max(1, parseInt(a.slice('--max='.length), 10) || 12);
  } else if (a.startsWith('--orphans=')) {
    orphansAreErrors = a.slice('--orphans='.length) === 'error';
  } else {
    console.error('[public-freshness] unknown argument:', a);
    process.exit(2);
  }
}

// No served root means nothing was ever built here: skip instead of reporting
// every pair as MISSING (see the header).
if (!fs.existsSync(path.join(ROOT, 'public'))) {
  if (json) {
    console.log(JSON.stringify({
      skipped: 'no-served-output',
      servedRoot: 'public',
      requireOutput,
      manifestPath: MANIFEST_PATH,
    }, null, 2));
  } else {
    console.log('[public-freshness] SKIP — no served output in this checkout: `public/` is build'
      + ' output and is not tracked, so there is nothing to compare.');
    console.log('  run the build first (npm run build) to enforce freshness here'
      + (requireOutput ? ' — --require-output makes this state a failure' : ''));
  }
  process.exit(requireOutput ? 1 : 0);
}

/**
 * Classify every pair. Nothing here writes: the gate only reads and reports.
 *
 * Two content rules, never timestamps (see the header):
 *   • a mirror is compared BYTE FOR BYTE against its source — equal is fresh,
 *     different is a copy that is not a copy;
 *   • everything else is compared against the build record — its input SET and
 *     every input's hash, plus the artifact's own hash (which is how a
 *     hand-edited `public/` file is caught, the one thing AGENTS.md §1.2
 *     forbids outright).
 */
/**
 * A served copy without the build stamp line, for the ONE declared `stamped`
 * mirror (`public/sw.js`): the build appends `// build: <n>` so the browser
 * installs a new worker. The OTHER direction is not excused — a source change
 * with no rebuild still differs above the stamp.
 */
function stripBuildStamp(buf) {
  const text = buf.toString('utf8');
  // The build PREPENDS the stamp constant (sw.js derives its cache names from
  // it), and older builds appended a comment instead; both are the one line.
  return Buffer.from(
    text
      .replace(/^const __TD_BUILD_STAMP__ = "(?:\d+|[^"]*)";\n/, '')
      .replace(/\n?\/\/ build: \d+\n?$/, ''),
    'utf8',
  );
}

function classify(pairs, manifest) {
  const stale = [];
  const diverged = [];
  const missing = [];
  const unverified = [];
  let checked = 0;
  for (const pair of pairs) {
    if (pair.kind === 'mirror' && pair.contents) {
      const a = bytesOf(pair.source);
      if (a === null) continue;                    // rule matched nothing real
      const b = bytesOf(pair.dest);
      if (b === null) {
        missing.push({ dest: pair.dest, source: pair.source, kind: pair.kind, fix: pair.fix });
        continue;
      }
      checked++;
      // A STAMPED MIRROR carries one trailing build line the source does not
      // have (a service worker must change bytes to reinstall). Everything above
      // it is still compared byte for byte, so a real edit to the source without
      // a rebuild is still DIVERGED.
      const equals = pair.stamped ? stripBuildStamp(a).equals(stripBuildStamp(b)) : a.equals(b);
      if (!equals) {
        diverged.push({ dest: pair.dest, source: pair.source, kind: pair.kind, fix: pair.fix });
      }
      continue;
    }
    // Rewritten / composed: the build record is the only honest reference.
    const current = fingerprintOf(pair, { includeDest: true });
    if (current.dest === null) {
      missing.push({
        dest: pair.dest, source: (pair.inputs && pair.inputs[0]) || '(unknown input)',
        kind: pair.kind, fix: pair.fix,
      });
      continue;
    }
    const entry = manifest && manifest.entries ? manifest.entries[pair.dest] : null;
    if (!entry) {
      unverified.push({
        dest: pair.dest, kind: pair.kind, fix: pair.fix,
        note: 'no entry in ' + MANIFEST_PATH,
      });
      continue;
    }
    checked++;
    const changed = diffFingerprint(entry, current);
    if (changed.length) {
      stale.push({
        dest: pair.dest, kind: pair.kind, fix: pair.fix,
        reason: 'inputs-changed', changed: changed.slice(0, 8),
        changedCount: changed.length,
      });
    } else if (entry.dest !== current.dest) {
      stale.push({
        dest: pair.dest, kind: pair.kind, fix: pair.fix, reason: 'artifact-edited', changed: [],
      });
    }
  }
  return { stale, diverged, missing, unverified, checked };
}

const pairs = buildPairs();
const manifest = readManifest();
const { stale, diverged, missing, unverified, checked } = classify(pairs, manifest);
const baselineOrphans = readBaseline();
const orphans = findServedOrphans(pairs);
const knownOrphans = orphans.filter((rel) => baselineOrphans.includes(rel));
const newOrphans = orphans.filter((rel) => !baselineOrphans.includes(rel));
const staleBaseline = baselineOrphans.filter((rel) => !orphans.includes(rel));

const findings = stale.length + diverged.length + missing.length
  + newOrphans.length
  + (orphansAreErrors ? knownOrphans.length : 0)
  + (unverifiedAreErrors ? unverified.length : 0);
// A pair list that resolves to nothing would make this gate a rubber stamp.
const mappingBroken = checked === 0 || pairs.length === 0;

if (json) {
  console.log(JSON.stringify({
    checked, pairs: pairs.length, stale, diverged, missing, unverified,
    manifestPath: MANIFEST_PATH, hasManifest: !!manifest,
    orphans: { new: newOrphans, known: knownOrphans, staleBaselineEntries: staleBaseline },
    orphansAreErrors, unverifiedAreErrors, mappingBroken, reportOnly,
  }, null, 2));
} else {
  const list = (title, rows, render) => {
    if (!rows.length) return;
    console.log('\n' + title + ' (' + rows.length + ')');
    for (const row of rows.slice(0, maxListed)) console.log('  ' + render(row));
    if (rows.length > maxListed) console.log('  … and ' + (rows.length - maxListed) + ' more (raise --max)');
  };
  console.log('[public-freshness] ' + checked + ' served artifact(s) compared against '
    + pairs.length + ' declared source pair(s)'
    + (manifest ? '' : ' — NO BUILD RECORD (' + MANIFEST_PATH + ' is missing)'));
  list('STALE — the served copy no longer matches the sources it was built from', stale,
    (r) => (r.reason === 'artifact-edited'
      // The artifact's own bytes changed after the build: the one case the
      // inputs cannot show, and the one AGENTS.md §1.2 forbids.
      ? r.dest + '  ←  the served file itself changed after the last build (never hand-edit public/)'
      : r.dest + '  ←  ' + r.changedCount + ' changed input(s): '
        + r.changed.map((c) => c.input + ' [' + c.change + ']').join(', ')
        + (r.changedCount > r.changed.length ? ', +' + (r.changedCount - r.changed.length) + ' more' : '')));
  list('DIVERGED — a copy that is not a copy of its source', diverged,
    (r) => r.dest + '  ≠  ' + r.source);
  list('MISSING — a shipped source with no served copy', missing,
    (r) => r.dest + '  ←  ' + r.source);
  list('UNVERIFIED — nothing to compare this artifact against', unverified,
    (r) => r.dest + '  (' + r.note + ')');
  list('ORPHAN — served with no source', newOrphans, (r) => r);
  if (knownOrphans.length) {
    console.log('\nORPHAN — baselined leftovers (known debt, not blocking): ' + knownOrphans.length
      + '\n  (see scripts/public-freshness-baseline.json — they have no source in the repo and are still served)'
      + (orphansAreErrors ? '\n  --orphans=error: they ARE blocking this run' : ''));
  }
  if (staleBaseline.length) {
    console.log('\nNOTE — ' + staleBaseline.length + ' baseline entr'
      + (staleBaseline.length === 1 ? 'y is' : 'ies are') + ' no longer served; delete '
      + (staleBaseline.length === 1 ? 'it' : 'them') + ' from scripts/public-freshness-baseline.json:');
    for (const rel of staleBaseline.slice(0, maxListed)) console.log('  ' + rel);
  }
  const fixes = new Set([...stale, ...diverged, ...missing].map((r) => r.fix));
  if (unverified.length) {
    console.log('\nUNVERIFIED — ' + unverified.length + ' artifact(s) have no build record'
      + (unverifiedAreErrors ? ' (--strict-unverified: they ARE blocking this run)' : ' (advisory)') + ':');
    console.log('  record the current build: npm run stamp:public-freshness');
  }
  if (findings === 0 && !mappingBroken) {
    console.log('\n[public-freshness] OK — every served copy matches the sources it was built from'
      + (knownOrphans.length ? ' (' + knownOrphans.length + ' known sourceless file'
        + (knownOrphans.length === 1 ? '' : 's') + ' baselined)' : ''));
  } else {
    if (mappingBroken) {
      console.error('[public-freshness] the mapping resolved to zero pairs — refusing to pass.'
        + ' Check scripts/public-freshness-map.mjs against the builders.');
    }
    if (findings > 0) {
      console.error('\n[public-freshness] FAIL — ' + findings + ' finding(s): '
        + stale.length + ' stale, ' + diverged.length + ' diverged, '
        + missing.length + ' missing, '
        + (newOrphans.length + (orphansAreErrors ? knownOrphans.length : 0)) + ' orphan, '
        + (unverifiedAreErrors ? unverified.length + ' unverified' : '0 blocking unverified'));
      console.error('  Rebuild the served output: ' + (fixes.size ? Array.from(fixes).join('  |  ') : 'npm run build'));
      console.error('  (never hand-edit public/ — AGENTS.md §1.2)');
    }
    if (reportOnly && !mappingBroken) {
      console.log('\n[public-freshness] report-only: failures above are NOT blocking this run');
    }
  }
}

const shouldFail = mappingBroken || (!reportOnly && findings > 0);
process.exit(shouldFail ? 1 : 0);
