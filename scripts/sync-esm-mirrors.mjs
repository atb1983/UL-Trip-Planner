#!/usr/bin/env node
/** scripts/sync-esm-mirrors.mjs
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
 * FirstAidKit (src/services/FirstAidKit.mjs) is the app's only
 * kit-composition module and it is consumed by the Travel Helper first-aid
 * bridge (src/services/travel-helper-first-aid-bridge.mjs), which imports
 * it directly. That bridge lives under `src/services`, so this sync must
 * mirror `src/services/*.mjs` in addition to `js/*.mjs`.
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

// Build the ordered source dirs the walk will mirror. By default only
// `js/` is mirrored; when a project adds an ESM module under a different
// source dir that is consumed by a classic-include bridge (for example
// `src/services/FirstAidKit.mjs`, consumed by
// `src/services/travel-helper-first-aid-bridge.mjs`), add that dir to
// `EXTRA_SOURCE_DIRS` and this script will mirror it too.
const SOURCE_DIR = 'js';
const EXTRA_SOURCE_DIRS = ['src/services'];

// Each source dir, and WHERE ITS MIRROR LIVES inside `public/js/`. The two are
// different things and conflating them is what broke this script (see the walk
// call below): `js/` is mirrored flat (`public/js/app-cache.mjs`) while
// `src/services/` is mirrored under `services/` (`public/js/services/FirstAidKit.mjs`)
// — which is exactly what vite's `staticFilesPlugin.walkJs` and the mirror map in
// check-mirror-pairs / check-public-freshness expect, so the two copy paths
// agree byte for byte and land in the same place.
const SOURCE_DIRS = [
  { dir: SOURCE_DIR, dest: '' },
  // `src/services/X.mjs` → `public/js/services/X.mjs`: the browser reaches these
  // as `/js/services/X.mjs` (see index-shell.html's `<script type="module"
  // src="/js/services/…">`), so the `services/` segment must be preserved.
  { dir: EXTRA_SOURCE_DIRS[0], dest: 'services' }
];
const sourceDirs = SOURCE_DIRS.map((s) => s.dir);
console.log('[sync-esm] mirroring source dirs:', sourceDirs.map((d, i) => d + ' -> public/js/' + SOURCE_DIRS[i].dest).join(', '));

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
  } catch (_) {}
}

function walk(dir, rel = '') {
  let entries;
  try { entries = readdirSync(dir); } catch (_) { return; }
  for (const name of entries) {
    const abs = join(dir, name);
    // `lstatSync` (not `statSync`) so symlinks are detected rather
    // than followed. Same risk shape that Phase 51 PR-N1 patched in
    // vite.config.mjs. The recursion is shallow (handful of levels
    // deep), so symlink-loop footgun is not large — but copy-paste of
    // the same guard keeps the two paths in lockstep.
    let s;
    try { s = lstatSync(abs); } catch (_) { continue; }
    if (s.isSymbolicLink()) continue;
    const child = rel ? `${rel}/${name}` : name;      if (s.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      walk(abs, child);
    } else if (s.isFile()) {
      if (!name.endsWith('.mjs')) continue;
      if (name.endsWith('.tests.js') || name.endsWith('.tests.mjs')) continue;
      copyOne(abs, child);
    }
  }
}

for (const src of SOURCE_DIRS) {
  const sourceDirAbs = join(projectRoot, src.dir);
  if (!existsSync(sourceDirAbs)) {
    console.warn('[sync-esm] source dir absent, skipping:', src.dir);
    continue;
  }
  // The relative prefix is the DESTINATION segment (`''` for `js/`, `services`
  // for `src/services/`), NOT the source dir name. It used to pass the source
  // dir name, so a mirror landed at `public/js/<sourceDirName>/<file>` — a
  // double-prefixed copy (`public/js/js/…`, `public/js/src/services/…`) that no
  // mirror map declares, which made `check:public-freshness` report all 140 of
  // them as ORPHANS and fail. `sync:esm` is a mandated step of the validation
  // loop (AGENTS.md §6.3a), so the bug broke the loop itself: every run polluted
  // `public/` with ~4 MB the postbuild prune could not reclaim in the same pass
  // (its age guard skips what a build may still be writing).
  //
  // (Write those dead paths without the `public/` prefix in prose: prune's
  // "still loaded by path" rule greps this file for a served path and would then
  // keep the very copies this fix exists to delete.)
  walk(sourceDirAbs, src.dest);
}

if (copied === 0) {
  console.warn('[sync-esm] no .mjs files found under', sourceDirs.join(' + '));
}

// Remove stale mirrors whose source is gone. Same shape as the vite
// plugin's cleanup, so a rename in `js/` does not leave a 404 in
// public/js/ on the next legacy build.
{
  const stale = [];
  function findStale(dir, rel = '') {
    let entries;
    try { entries = readdirSync(dir); } catch (_) { return; }
    for (const name of entries) {
      const abs = join(dir, name);
      let s;
      try { s = lstatSync(abs); } catch (_) { continue; }
      if (s.isSymbolicLink() || s.isDirectory()) continue;
      const child = rel ? `${rel}/${name}` : name;
      if (!name.endsWith('.mjs')) continue;
      if (name.endsWith('.tests.js') || name.endsWith('.tests.mjs')) continue;
      let srcAbs = null;
      // Resolve the public-relative path back through the SAME dest mapping the
      // walk used, so `services/X.mjs` looks for `src/services/X.mjs` (and not
      // `src/services/services/X.mjs`).
      for (const src of SOURCE_DIRS) {
        const prefix = src.dest ? src.dest + '/' : '';
        const rel = prefix && child.startsWith(prefix) ? child.slice(prefix.length) : child;
        const candidate = join(projectRoot, src.dir, rel);
        if (existsSync(candidate)) { srcAbs = candidate; break; }
      }
      if (!srcAbs) stale.push(abs);
    }
  }
  findStale(publicJsDir);
  for (const f of stale) {
    try { unlinkSync(f); deleted++; } catch (_) { failures.push(f); }
  }
}

function listPublicJsServices() {
  let names;
  try { names = readdirSync(join(publicJsDir, 'services')); } catch (_) { names = []; }
  return names.filter(n => n.endsWith('.mjs')).sort();
}

console.log('[sync-esm] public/js/services/*.mjs after sync:', listPublicJsServices().join(', '));

const summary = `[sync-esm] ${sourceDirs.length} source dir(s), ${copied} file(s) copied, ` +
  `${sameBytes} byte-identical, ${preExisting} overwritten, ${deleted} stale removed, ` +
  `${bytesWritten} bytes written`;
console.log(summary);
if (failures.length) {
  failures.forEach(f => console.error('[sync-esm] failed to remove stale mirror:', f));
}

// Keep a machine-readable success marker for CI that wants the raw counts.
try {
  const marker = join(projectRoot, 'public', 'js', '.sync-esm-stats.json');
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, JSON.stringify({ copied, sameBytes, preExisting, deleted, bytesWritten, sourceDirs }, null, 2) + '\n');
} catch (_) {}

process.exit(failures.length ? 1 : 0);
