'use strict';

/**
 * scripts/audit-map-entrypoint.mjs — PR-A7 convergence regression gate.
 *
 * PR-A7 retired `window.globalOpenMapView` from active code; it now survives
 * ONLY as a documented deprecated alias for the legacy `DialogSavedLocation`
 * surface (which is scheduled for removal). Task 5 (delete the fragment /
 * alias) is blocked on removing that surface, which is a product decision.
 *
 * Until then, this gate enforces the convergence boundary: no source file
 * outside the known deprecated surface may reference `globalOpenMapView`.
 * Any new active caller would be an accidental global map entrypoint and must
 * be migrated to `window.MapService.open` / `mapLeaflet.openMap` instead.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Files allowed to still mention the legacy symbol: the deprecated alias
// definition and the legacy DialogSavedLocation surface that depends on it.
const ALLOWED = new Set([
  'src/views/DialogSavedLocation.html',
  'src/views/savedLocationView.js',
  'src/components/MapView.html',
  'src/controllers/ModalsController.html',
]);

const SCAN_EXT = new Set(['.html', '.mjs', '.js']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'public']);
const TEST_RE = /\.tests\.(js|mjs)$/;

function stripComments(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

function collectFiles(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) collectFiles(abs, out);
    } else if (entry.isFile() && SCAN_EXT.has(path.extname(entry.name)) && !TEST_RE.test(entry.name)) {
      out.push(abs);
    }
  }
}

export function findIllegalReferences() {
  const files = [];
  for (const root of ['src', 'js', 'server']) {
    collectFiles(path.join(ROOT, root), files);
  }
  const illegal = [];
  for (const abs of files) {
    const rel = path.relative(ROOT, abs);
    if (ALLOWED.has(rel)) continue;
    const cleaned = stripComments(fs.readFileSync(abs, 'utf8'));
    if (cleaned.includes('globalOpenMapView')) {
      illegal.push(rel);
    }
  }
  return illegal;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const illegal = findIllegalReferences();
  if (illegal.length > 0) {
    console.error('FAIL: disallowed globalOpenMapView references in active code:');
    for (const f of illegal) console.error(`  - ${f}`);
    console.error('Migrate these to window.MapService.open / mapLeaflet.openMap.');
    process.exitCode = 1;
  } else {
    console.log('OK: no active (non-deprecated) globalOpenMapView references.');
  }
}

export { ALLOWED };
