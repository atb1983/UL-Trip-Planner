#!/usr/bin/env node
/**
 * `prestart` guard: a deploy may not serve a bundle-less process.
 *
 * `public/` is generated and gitignored, so a hosting service created without a
 * Build Command installs dependencies, starts the server, and answers every
 * visitor with the 503 maintenance page while `/api/health` reports
 * `client_bundle_missing`. The durable fix is a dashboard setting; this makes
 * the app recover on its own when the build tooling is installed, and refuse to
 * start (naming the exact setting) when it is not.
 *
 * `npm start` runs this automatically. `TD_SKIP_PRESTART_BUILD=1` bypasses it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Matches server/app-bundle.js and scripts/verify-served-bundle.mjs. */
export const MIN_BUNDLE_BYTES = 1024;
export const BUNDLE_PATH = path.join(ROOT, 'public', 'index.html');

/** Size of the served entry in bytes, or 0 when it is absent or not a file. */
export function bundleBytes(target = BUNDLE_PATH) {
  try {
    const stat = fs.statSync(target);
    return stat.isFile() ? stat.size : 0;
  } catch (_) {
    return 0;
  }
}

export function bundleIsUsable(bytes) {
  return Number.isFinite(bytes) && bytes >= MIN_BUNDLE_BYTES;
}

function viteInstalled() {
  return fs.existsSync(path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'));
}

function fail(lines) {
  for (const line of lines) console.error(line);
  process.exit(1);
}

function main() {
  const bytes = bundleBytes();
  if (bundleIsUsable(bytes)) return;

  if (process.env.TD_SKIP_PRESTART_BUILD === '1') {
    console.warn('[bundle] public/index.html is missing — start continues because TD_SKIP_PRESTART_BUILD=1.');
    return;
  }

  if (!viteInstalled()) {
    fail([
      '✗ public/index.html is missing or empty (' + bytes + ' bytes) and vite is not installed.',
      '  The server cannot serve the app without the generated client bundle.',
      '  Set the service Build Command to: npm ci --include=dev && npm run build',
      '  (vite is a devDependency, so the install must include devDependencies.)',
    ]);
  }

  console.warn('[bundle] public/index.html is missing — building before start.');
  const result = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', env: process.env });
  if (result.status !== 0 || !bundleIsUsable(bundleBytes())) {
    fail([
      '✗ The start-time build did not produce public/index.html.',
      '  Fix the service Build Command: npm ci --include=dev && npm run build',
    ]);
  }
  console.log('[bundle] built public/index.html — ready to serve.');
}

// Imported by tests: only act when executed as the entry point.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
