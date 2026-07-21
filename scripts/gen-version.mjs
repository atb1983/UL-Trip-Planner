#!/usr/bin/env node
/**
 * scripts/gen-version.mjs
 * Writes the current Unix timestamp (ms) to src/utils/ver.txt.
 * Used by the prebuild hook so CLIENT_VERSION_ID changes on every build,
 * triggering automatic stale-cache purging for all users on the next page load.
 */
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(__dirname, '..', 'src', 'utils', 'ver.html');
writeFileSync(outPath, String(Date.now()), 'utf-8');
console.log('[gen-version] Wrote build version:', Date.now(), '→', outPath);
