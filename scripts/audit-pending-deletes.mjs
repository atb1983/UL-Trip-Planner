#!/usr/bin/env node
/**
 * scripts/audit-pending-deletes.mjs — the cross-surface delete gate.
 * ============================================================================
 *
 * Feature: "delete means delete — the next fetch must not undo it."
 *
 * The registry (`scripts/pending-deletes-registry.mjs`) holds every user-facing
 * delete path with the read half that keeps a later read from repainting the
 * row. This gate:
 *
 *   1. scans the source tree for delete-WRITE seams and fails when one is not
 *      registered (a brand-new delete path cannot ship without declaring how it
 *      survives the next fetch);
 *   2. fails when a registered delete marker, read-half marker or regression
 *      test has vanished (a removed filter is the exact defect the gate exists
 *      for — it must not pass because the registry also went stale);
 *   3. fails when a shared record's owner stops building through the one helper
 *      (`window.PendingDeletes`), or when the helper is no longer include-loaded
 *      before both of its classic consumers;
 *   4. fails on an ANTI-NO-OP floor: a scan that finds almost nothing, or a
 *      registry that declares almost no read halves, is a broken detector, not
 *      a clean tree (the gear-parity lesson).
 *
 * Usage:
 *   node scripts/audit-pending-deletes.mjs          # gate (exit 1 on problems)
 *   node scripts/audit-pending-deletes.mjs --json   # machine-readable (self-test)
 *
 * Exit code: 0 when every delete path is covered and every read half is intact.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SURFACES, SCAN_ROOTS, SKIP_FILE, HELPER,
  scanSourceText, markerProblems, coverageProblems, registryShapeProblems,
  helperProblems, floorProblems,
} from './pending-deletes-registry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, '..');

const SKIP_DIRS = new Set(['node_modules', '.git', '.kilo', '.freebuff', 'dist', 'build', 'coverage', 'public']);

/** Walk the scan roots and collect every delete-write seam. */
export function scanTree(io, roots = SCAN_ROOTS) {
  const matches = [];
  const files = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(full);
        continue;
      }
      if (!/\.(mjs|js|html)$/.test(entry.name)) continue;
      const rel = path.relative(PROJECT_ROOT, full).replace(/\\/g, '/');
      if (SKIP_FILE.test(rel)) continue;
      files.push(rel);
      matches.push(...scanSourceText(rel, io.read(rel)));
    }
  };
  for (const root of roots) walk(path.join(PROJECT_ROOT, root));
  return { matches, files };
}

/** Run every check. `io` is injectable so the self-test can drive mutants. */
export function runPendingDeletesAudit(options = {}) {
  const io = options.io || {
    exists: (p) => fs.existsSync(path.join(PROJECT_ROOT, p)),
    read: (p) => fs.readFileSync(path.join(PROJECT_ROOT, p), 'utf8'),
  };
  const surfaces = options.surfaces || SURFACES;
  const { matches, files } = scanTree(io, options.roots);
  const problems = [
    ...registryShapeProblems(surfaces),
    ...markerProblems(surfaces, io),
    ...coverageProblems(matches, surfaces),
    ...helperProblems(surfaces, io),
    ...floorProblems(matches, surfaces),
  ];
  const byKind = {};
  for (const s of surfaces) byKind[s.kind] = (byKind[s.kind] || 0) + 1;
  return {
    ok: problems.length === 0,
    problems,
    matches,
    filesScanned: files.length,
    surfaceCount: surfaces.length,
    readHalfCount: surfaces.filter((s) => (s.read || []).length > 0).length,
    byKind,
    helper: HELPER.file,
  };
}

function main() {
  const json = process.argv.includes('--json');
  const result = runPendingDeletesAudit();
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`[audit:pending-deletes] OK — ${result.surfaceCount} delete surface(s) ` +
      `(${result.readHalfCount} with a read half), ${result.matches.length} delete seam(s) in ` +
      `${result.filesScanned} scanned file(s).`);
    const kinds = Object.keys(result.byKind).sort()
      .map((k) => `${result.byKind[k]} ${k}`).join(', ');
    console.log(`[audit:pending-deletes] kinds: ${kinds}`);
  } else {
    console.log(`[audit:pending-deletes] FAIL — ${result.problems.length} problem(s)`);
    for (const p of result.problems) console.log(`  ✗ ${p}`);
  }
  process.exit(result.ok ? 0 : 1);
}

const invokedDirectly = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
