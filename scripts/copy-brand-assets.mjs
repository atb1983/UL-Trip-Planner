#!/usr/bin/env node
/**
 * scripts/copy-brand-assets.mjs
 * Mirrors `assets/` into `public/assets/` (the served brand assets) — the
 * `assets:copy` step of the prebuild hook.
 *
 * Replaces the previous `rsync -a --delete assets/ public/assets/` one-liner for
 * two reasons, both of which broke `npm run build`:
 *
 *   1. `public/` is gitignored and untracked, so a FRESH checkout has no
 *      `public/` directory at all. rsync creates its destination's final
 *      component but not a missing parent, so the CI E2E job failed with
 *      "mkdir .../public/assets failed: No such file or directory" before the
 *      build ever ran. This script creates the destination first.
 *   2. The one-liner only ran under a POSIX shell with rsync installed, so on
 *      Windows (npm's default cmd.exe) it died on the emoji echo line and the
 *      copy silently never happened. Plain Node runs everywhere.
 *
 * `--delete` semantics are preserved: files in the destination that are not in
 * the source are removed, so a renamed asset cannot linger in the deploy.
 * The 3-second abort window is kept — it exists so a hand-edit made directly in
 * `public/assets/` can be interrupted before it is overwritten.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, '..', 'assets');
const DEST = resolve(__dirname, '..', 'public', 'assets');
const ABORT_WINDOW_MS = 3000;

if (!existsSync(SRC)) {
  console.error('[assets:copy] assets/ is missing — nothing to sync.');
  process.exit(1);
}

console.log('  ⚠️  syncing public/assets/ in 3s — Ctrl-C to abort if you have hand-edits');
setTimeout(() => {
  try {
    // Fresh-checkout condition: neither public/ nor public/assets/ exists.
    mkdirSync(DEST, { recursive: true });
    cpSync(SRC, DEST, { recursive: true });

    // Mirror, don't merge: drop destination entries the source no longer has.
    const keep = new Set(readdirSync(SRC));
    let removed = 0;
    for (const entry of readdirSync(DEST)) {
      if (keep.has(entry)) continue;
      rmSync(join(DEST, entry), { recursive: true, force: true });
      removed++;
    }

    const count = (function walk(dir) {
      let n = 0;
      for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        n += statSync(p).isDirectory() ? walk(p) : 1;
      }
      return n;
    })(DEST);

    console.log('[assets:copy] public/assets/ synced (' + count + ' file(s)' +
      (removed ? ', ' + removed + ' stale entr' + (removed === 1 ? 'y' : 'ies') + ' removed' : '') + ')');
  } catch (error) {
    console.error('[assets:copy] failed:', error && error.message);
    process.exitCode = 1;
  }
}, ABORT_WINDOW_MS);
