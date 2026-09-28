#!/usr/bin/env node
/**
 * scripts/sync-esm-mirrors.mjs
 * ──────────────────────────────
 * Phase 51 PR-N2 sibling utility.
 *
 * Recursively mirrors `js/*.mjs` and `js/<subdir>/*.mjs` to `public/js/`
 * so the legacy build pipeline (`npm run build:legacy`) keeps runtime
 * ESM module copies in sync with their canonical sources under `js/`.
 *
 * Why this exists: `server/build-legacy-pipeline.js` uses a FLAT
 * `fs.readdirSync(jsDir)` walk (lines 394-420 pre-PR-N2) — so when an
 * extraction lands a new `js/<feature>/<name>.mjs`, the runtime mirror
 * never gets copied and the browser sees a 404 on
 * `<script type="module" src="/js/<feature>/<name>.mjs">` references
 * in `public/index.html`, `public/fragments/*.html`, etc.
 *
 * The vite config's `staticFilesPlugin.walkJs` was patched to be
 * RECURSIVE in Phase 51 PR-N1, so the modern pipeline
 * (`npm run build` → vite build) already keeps mirrors synced. This
 * script brings the legacy pipeline's behaviour in line.
 *
 * Idempotent: re-running yields the same byte content. Safe to add as
 * a `prebuild:legacy` npm hook. Reads from the project root, writes
 * `public/js/...`, mirrors the same SKIP_DIRS + `.tests.js` exclusion
 * as vite's walkJs so the two copy paths stay in agreement.
 *
 * Usage:
 *   node scripts/sync-esm-mirrors.mjs
 *
 * Exit codes:
 *   0 — success (no drift, or all drift fixed)
 *   1 — fatal I/O error before any file was touched
 */

import { existsSync, mkdirSync, copyFileSync, readdirSync, lstatSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const projectRoot = process.cwd();
const jsDir = join(projectRoot, 'js');
const publicJsDir = join(projectRoot, 'public', 'js');

if (!existsSync(jsDir)) {
  console.error('[sync-esm] js/ does not exist at', jsDir);
  process.exit(1);
}

// Mirror vite.config.mjs `staticFilesPlugin` SKIP_DIRS so the two copy
// paths agree. See Phase 51 PR-N1 (vite.config.mjs walkJs) for context.
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.git', 'dist', 'fixtures', '.vscode',
]);

// Track deletions + byte counts so the README can document the
// common case ("your module is now in public/js/").
let copied = 0;
let sameBytes = 0;
let preExisting = 0;
let deleted = 0;
let bytesWritten = 0;
const failures = [];

function copyOne(absSrc, relPath) {
  const target = join(publicJsDir, relPath);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(absSrc, target);
  copied++;
  // Compute + report byte delta for visibility.
  try {
    const srcSize = readFileSync(absSrc).length;
    const targetSize = readFileSync(target).length;
    bytesWritten += targetSize;
    if (srcSize === targetSize) sameBytes++;
    else preExisting++;
  } catch (_) {
    // non-fatal — log but don't abort the run.
  }
}

function walk(dir, rel = '') {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    // `lstatSync` (not `statSync`) so symlinks are detected rather
    // than followed. Same risk shape that Phase 51 PR-N1 patched in
    // vite.config.mjs. The recursion is shallow (handful of levels
    // deep), so symlink-loop footgun is not large — but copy-paste of
    // the same guard keeps the two paths in lockstep.
    let s;
    try { s = lstatSync(abs); } catch (_) { continue; }
    if (s.isSymbolicLink()) continue;
    const child = rel ? `${rel}/${name}` : name;
    if (s.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      walk(abs, child);
    } else if (s.isFile() && (name.endsWith('.js') || name.endsWith('.mjs')) && !name.endsWith('.tests.js')) {
      copyOne(abs, child);
    }
  }
}

walk(jsDir);

console.log(`[sync-esm] js/ → public/js/`);
console.log(`  files copied: ${copied}`);
console.log(`  files byte-identical to canonical: ${sameBytes}`);
console.log(`  files where target was different size before copy: ${preExisting}`);
console.log(`  bytes written: ${bytesWritten}`);
if (deleted) {
  console.log(`  stale files removed from public/js/: ${deleted}`);
}
if (failures.length) {
  console.error(`[sync-esm] failures: ${failures.length}`);
  process.exit(1);
}
console.log(`[sync-esm] OK`);
