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
 *   - TD_TEST_HEAP_MB=<n> (default 6144) raises the V8 old-space ceiling for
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
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOTS = ['fixtures', 'js', 'scripts', 'server', 'src', 'Utils'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const TEST_FILE = /\.tests\.(js|mjs)$/;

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
      out.push(join(dir, entry.name));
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
args.push(...files);

console.error(`[run-all-tests] discovered ${files.length} test files -> node --test`);

// Heap headroom for the large view suites (see the header contract). The
// ceiling is inherited by node --test's per-file processes through
// NODE_OPTIONS, so a file that legitimately needs more than the default can
// still report its own assertions.
const heapMb = Number.parseInt(process.env.TD_TEST_HEAP_MB ?? '', 10);
const heapFlag = `--max-old-space-size=${Number.isInteger(heapMb) && heapMb > 0 ? heapMb : 6144}`;
const env = Object.assign({}, process.env, {
  NODE_OPTIONS: [process.env.NODE_OPTIONS, heapFlag].filter(Boolean).join(' '),
});

const result = spawnSync(process.execPath, args, { stdio: 'inherit', env });
if (result.error) {
  console.error(`[run-all-tests] failed to spawn node --test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
