#!/usr/bin/env node
/**
 * scripts/stamp-public-freshness.mjs
 * ----------------------------------
 * Records what the served `public/` artifacts were built FROM: for every
 * rewritten or composed artifact, its input list and each input's content hash
 * (plus the artifact's own hash). `scripts/check-public-freshness.mjs` reads
 * that record and fails when it no longer matches the tree.
 *
 * WHY A RECORD AND NOT A TIMESTAMP
 * ================================
 * `git checkout` gives every file the checkout time, so in a fresh clone the
 * sources land after the served copies and an mtime rule would fail a repo
 * nobody has edited. A content record answers the question actually being
 * asked — "are these the bytes the last build produced from THESE sources?" —
 * the same way in a fresh clone, in CI, and on a working copy mid-edit. It also
 * catches the case timestamps can never see: a source fix committed in the same
 * change as a stale `public/` copy.
 *
 * Runs automatically at the end of every `vite build` (see the
 * `ul-public-freshness-manifest` plugin in vite.config.mjs), and by hand as
 * `npm run stamp:public-freshness`. `vite build --watch` re-runs it per rebuild,
 * so it only WRITES when the record actually changes — a no-op build must not
 * leave a modified file in `git status`.
 *
 * Usage
 * -----
 *   node scripts/stamp-public-freshness.mjs            # write the record
 *   node scripts/stamp-public-freshness.mjs --check     # report drift, write nothing
 *   node scripts/stamp-public-freshness.mjs --quiet     # silent unless something changed
 *
 * Exit codes: 0 stamped (or already current), 1 `--check` found drift, 2 usage.
 */

import {
  ROOT,
  MANIFEST_PATH,
  buildManifest,
  buildPairs,
  readManifest,
  writeManifest,
} from './public-freshness-map.mjs';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let checkOnly = false;
let quiet = false;
for (const a of args) {
  if (a === '--check') checkOnly = true;
  else if (a === '--quiet' || a === '-q') quiet = true;
  else if (a === '--help' || a === '-h') {
    console.log('Usage: node scripts/stamp-public-freshness.mjs [--check] [--quiet]');
    process.exit(0);
  } else {
    console.error('[stamp-public-freshness] unknown argument:', a);
    process.exit(2);
  }
}

const pairs = buildPairs();
const next = buildManifest(pairs);
const abs = path.join(ROOT, MANIFEST_PATH);
let current = null;
try { current = fs.readFileSync(abs, 'utf8'); } catch (_) { current = null; }

if (checkOnly) {
  const wanted = JSON.stringify(next, null, 2) + '\n';
  if (current === wanted) {
    if (!quiet) console.log('[stamp-public-freshness] current — ' + Object.keys(next.entries).length + ' artifact(s) recorded');
    process.exit(0);
  }
  const recorded = readManifest();
  const missing = Object.keys(next.entries).filter((d) => !recorded || !recorded.entries[d]);
  console.error('[stamp-public-freshness] STALE — the build record does not match the tree'
    + ' (' + missing.length + ' artifact(s) unrecorded).'
    + '\n  Run: npm run stamp:public-freshness   (or npm run build)');
  process.exit(1);
}

const { written, entries } = writeManifest({ pairs });
if (!quiet) {
  console.log('[stamp-public-freshness] ' + (written ? 'updated' : 'unchanged') + ' — '
    + entries + ' artifact(s) recorded in ' + MANIFEST_PATH);
}
