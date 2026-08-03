/**
 * fixtures/loader-tips-content.tests.js — PR-R3.7
 * ===============================================
 * Data integrity test for the canonical loader tips fixture.
 * Ensures the tip pool is non-empty, parseable, and in sync
 * with the client-side mirror in DashboardController.html.
 */

import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Dynamic import of the ESM fixture
const fixturePath = resolve(__dirname, 'loader-tips-content.mjs');
const fixtureSrc = readFileSync(fixturePath, 'utf8');

// Parse the exported const using a quick eval (this is test-only, trusted fixture data)
let LOADER_TIPS_CONTENT;
try {
  const wrapped = fixtureSrc.replace('export const LOADER_TIPS_CONTENT = ', 'LOADER_TIPS_CONTENT = ');
  eval(wrapped);
} catch (e) {
  console.error('FAIL: Could not parse loader-tips-content fixture:', e.message);
  process.exit(1);
}

// ── Tests ──────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function assert(condition, name) {
  if (condition) { passed++; }
  else { console.error(`FAIL: ${name}`); failed++; }
}

assert(LOADER_TIPS_CONTENT != null, 'LOADER_TIPS_CONTENT is defined');
assert(Array.isArray(LOADER_TIPS_CONTENT.ul_tips), 'ul_tips is an array');
assert(LOADER_TIPS_CONTENT.ul_tips.length >= 10, 'ul_tips has at least 10 entries');
assert(LOADER_TIPS_CONTENT.ul_tips.length <= 50, 'ul_tips has a reasonable upper bound');

// Every tip must be a non-empty string
for (let i = 0; i < LOADER_TIPS_CONTENT.ul_tips.length; i++) {
  const tip = LOADER_TIPS_CONTENT.ul_tips[i];
  assert(typeof tip === 'string' && tip.length > 5, `tip[${i}] is a meaningful string`);
}

// No duplicate tips
const seen = new Set();
let dupes = 0;
for (const tip of LOADER_TIPS_CONTENT.ul_tips) {
  if (seen.has(tip)) dupes++;
  seen.add(tip);
}
assert(dupes === 0, `no duplicate tips (found ${dupes})`);

// Verify the client-side mirror in DashboardController.html is in sync
const dcPath = resolve(__dirname, '../src/controllers/DashboardController.html');
const dcSrc = readFileSync(dcPath, 'utf8');

// The client has a hardcoded array in updateLoaderTip(). Verify all fixture tips appear there.
for (const tip of LOADER_TIPS_CONTENT.ul_tips) {
  // Normalize smart quotes and escape for regex matching
  const escaped = tip.replace(/['']/g, "['\\u2018\\u2019']").replace(/[""]/g, '["\\u201C\\u201D"]');
  const found = dcSrc.includes(tip) || dcSrc.includes(tip.replace(/\\u2019/g, "'"));
  assert(found, `tip "${tip.substring(0, 40)}..." is present in DashboardController.html`);
}

console.log(`\nloader-tips-content fixture tests: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
