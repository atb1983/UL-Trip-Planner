#!/usr/bin/env node
/**
 * scripts/run-all-tests.mjs
 * -------------------------
 * Test-suite runner wired into `npm test` (PR-S4 slice 1,
 * docs/stack-structure-audit-2026-08.md §4.5).
 *
 * Replaces the hand-maintained `&&` chain that used to live in
 * package.json#scripts.test. The chain stopped at the first failing
 * file — every later suite was silently masked — and had drifted from
 * disk (dozens of `*.tests.*` files existed but were never wired in).
 *
 * Contract:
 *   - Discovers every `*.tests.js` / `*.tests.mjs` under the six web
 *     source roots (fixtures, js, scripts, server, src, Utils) and
 *     passes the explicit file list to `node --test`, which runs ALL
 *     files and reports every failure. desktop/ and mobile/ own their
 *     dependency trees and gates and are intentionally not scanned.
 *   - Exit code mirrors `node --test`: nonzero when any file fails.
 *     The two audit gates appended after this script in `npm test`
 *     therefore keep their fail-closed behavior.
 *   - `--list` (or TD_TEST_LIST=1) prints the discovered files to
 *     stdout and exits 0 — used by audits to diff discovery against
 *     the tree.
 *   - TD_TEST_CONCURRENCY=<n> forwards `--test-concurrency=<n>` to the
 *     runner (isolation cap for port/state-sensitive suites). When
 *     unset, node's default scheduling applies.
 *   - Suites that deliberately MUTATE shared state (TREE_MUTATING below) run in
 *     a SECOND, sequential phase after the parallel batch, one file at a time.
 *     A suite that edits a real source to prove a gate notices cannot also be
 *     watched by twenty read-only suites while it does, and `node --test` has no
 *     per-file serialization of its own. Discovery is unchanged — `--list`
 *     still prints every file, because audits diff that list against the tree.
 *   - TD_TEST_HEAP_MB=<n> (default 8192) raises the V8 old-space ceiling for
 *     the runner AND every test process it spawns, via NODE_OPTIONS. A file's
 *     heap need is its own harness's, not a leak signal: the big view suites
 *     build a fresh mock canvas + vm sandbox per group and accumulate past
 *     Node's default ~2 GB ceiling (8 GB box) around group 100 of ~130, which
 *     crashed the whole file as OOM instead of reporting its assertions. This
 *     only raises a CEILING — no check is skipped, weakened or reordered, and
 *     an existing NODE_OPTIONS in the environment is preserved.
 *     It was 4096 until the suite list grew past the point where the parallel
 *     workers' combined load left TripDesignerView.tests.js (2707 assertions,
 *     a fresh sandbox per group) on the edge: it passed alone, and OOMed in the
 *     full run, and only when one more test FILE existed to schedule. That is
 *     a ceiling that is too tight for the work, not a flaky test — so the
 *     ceiling moved rather than the suite being skipped. 6144 of an 8 GB box
 *     still leaves room for the other workers; raise TD_TEST_HEAP_MB further
 *     if a future suite needs it.
 */

import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOTS = ['fixtures', 'js', 'scripts', 'server', 'src', 'Utils'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const TEST_FILE = /\.tests\.(js|mjs)$/;

/**
 * Suites that MUTATE shared state, and therefore must not overlap anything.
 *
 * `node --test` runs files concurrently, and one of these deliberately edits real
 * files to prove a gate notices: `check-public-freshness.tests.js` appends to a
 * real source, restamps ~150 real mtimes, removes the real build record, and
 * edits served copies under `public/`. Every other suite in this list is
 * read-only, so during a normal run this file's probes were being observed by
 * ~20 other suites at once — and in a checkout where other agents are also
 * building, the two races compound.
 *
 * Serializing is the deterministic half of the fix and it needs no tolerance
 * clauses: the mutating suite simply runs on its own, after the parallel batch.
 * The cross-writer half (a `vite build` started by someone else) cannot be
 * serialized from here, and is handled inside the suite by the observation and
 * compare-and-swap guards in `scripts/live-tree-stability.mjs`.
 *
 * A suite belongs on this list if it WRITES to a path outside its own temp
 * directory. Writing only to `os.tmpdir()` does not qualify.
 */
const TREE_MUTATING = [
  'scripts/check-public-freshness.tests.js',
];

/* Every discovered path is NORMALISED TO POSIX SEPARATORS, and that is a
 * correctness fix rather than cosmetics. `TREE_MUTATING` is written with `/`
 * (the repo's own convention, and the only separator on the CI runner), while
 * `join()` yields `\` on Windows — so `files.includes('scripts/…')` was FALSE on
 * a Windows checkout, the typo guard below fired, and `npm test` exited 1
 * WITHOUT RUNNING A SINGLE TEST. A gate that reports failure by refusing to
 * start is the worst of both worlds: red everywhere, and the real suites never
 * ran to say why. Node accepts `/` in a path argument on Windows, so the
 * normalised form is also what the spawns below can use unchanged. */
function toPosix(p) {
  return sep === '/' ? p : p.split(sep).join('/');
}
function collectTestFiles(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // root absent — nothing to scan
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectTestFiles(join(dir, entry.name), out);
    } else if (entry.isFile() && TEST_FILE.test(entry.name)) {
      out.push(toPosix(join(dir, entry.name)));
    }
  }
}

const files = [];
for (const root of ROOTS) collectTestFiles(root, files);
files.sort((a, b) => a.localeCompare(b));

const wantsList = process.env.TD_TEST_LIST === '1' || process.argv.includes('--list');
if (wantsList) {
  for (const file of files) console.log(file);
  process.exit(0);
}

if (files.length === 0) {
  console.error(`[run-all-tests] no *.tests.(js|mjs) files found under: ${ROOTS.join(', ')}`);
  process.exit(1);
}

const args = ['--test'];
const concurrency = Number.parseInt(process.env.TD_TEST_CONCURRENCY ?? '', 10);
if (Number.isInteger(concurrency) && concurrency >= 1) {
  args.push(`--test-concurrency=${concurrency}`);
}

// Heap headroom for the large view suites (see the header contract). The
// ceiling is inherited by node --test's per-file processes through
// NODE_OPTIONS, so a file that legitimately needs more than the default can
// still report its own assertions.
const heapMb = Number.parseInt(process.env.TD_TEST_HEAP_MB ?? '', 10);
// Measured, not guessed: TripDesignerView.tests.js (3359 assertions, a fresh
// mock canvas + vm sandbox per group) aborts with "Ineffective mark-compacts"
// at 6144 and completes at 8192, so the documented default is the ceiling the
// suite actually needs — a default that cannot run a suite it schedules reads
// as an OOM bug in whatever file happened to be running.
const heapFlag = `--max-old-space-size=${Number.isInteger(heapMb) && heapMb > 0 ? heapMb : 8192}`;
const env = Object.assign({}, process.env, {
  NODE_OPTIONS: [process.env.NODE_OPTIONS, heapFlag].filter(Boolean).join(' '),
});

const parallel = files.filter((f) => !TREE_MUTATING.includes(f));
const serial = files.filter((f) => TREE_MUTATING.includes(f));
// A name on TREE_MUTATING that was never discovered is a typo, and a typo here
// silently DISABLES the serialization it was meant to buy — so it is an error,
// not a warning. Silent no-ops are the failure mode this repo keeps measuring.
const missingFromDisk = TREE_MUTATING.filter((f) => !files.includes(f));

console.error(`[run-all-tests] discovered ${files.length} test files -> node --test`
  + (serial.length ? ` (${parallel.length} parallel, ${serial.length} serialized: tree-mutating)` : ''));
if (missingFromDisk.length) {
  console.error('[run-all-tests] TREE_MUTATING lists file(s) that do not exist: '
    + missingFromDisk.join(', '));
  process.exit(1);
}

let status = 0;
if (parallel.length) {
  const result = spawnSync(process.execPath, [...args, ...parallel], { stdio: 'inherit', env });
  if (result.error) {
    console.error(`[run-all-tests] failed to spawn node --test: ${result.error.message}`);
    process.exit(1);
  }
  status = result.status ?? 1;
}

// The second phase, one file at a time. It runs even when the parallel phase
// failed: a tree-mutating suite that never runs is a suite nobody is testing,
// and its own value (that the guards around shared state work) is exactly what
// a broken run most needs to report.
for (const file of serial) {
  const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', file], { stdio: 'inherit', env });
  if (result.error) {
    console.error(`[run-all-tests] failed to spawn node --test for ${file}: ${result.error.message}`);
    process.exit(1);
  }
  if ((result.status ?? 1) !== 0) status = result.status ?? 1;
}
process.exit(status);
