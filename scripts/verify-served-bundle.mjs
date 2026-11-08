#!/usr/bin/env node
/**
 * Post-build guard: the deploy artifact must exist before anything ships.
 *
 * public/ is generated and gitignored, so "the build ran" is not a fact the
 * repository can show. A build step that silently produced nothing used to
 * deploy cleanly and answer users with the maintenance page; this check turns
 * that into a failed build with the reason in the deploy log.
 */
import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve('public', 'index.html');
const MIN_BYTES = 1024;

let size = 0;
try {
  const stat = fs.statSync(target);
  if (stat.isFile()) size = stat.size;
} catch (_) { /* reported below */ }

if (size >= MIN_BYTES) {
  console.log('verify:served-bundle OK — public/index.html is ' + size + ' bytes');
  process.exit(0);
}

console.error('✗ verify:served-bundle — the served client bundle is missing or empty.');
console.error('  expected: ' + target + ' (>= ' + MIN_BYTES + ' bytes), found: ' + size + ' bytes');
console.error('  The deploy build did not run `npm run build`, or its output was pruned.');
console.error('  Fix the service Build Command (npm ci --include=dev && npm run build) and redeploy.');
process.exit(1);
