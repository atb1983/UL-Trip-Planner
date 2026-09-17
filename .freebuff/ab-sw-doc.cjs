'use strict';
/**
 * .freebuff/ab-sw-doc.cjs — mutation A/B for the shell-document precache.
 *
 * Rewrites src/sw.js with one deliberate defect at a time, runs the REAL worker
 * suite (node src/sw.tests.js), and restores the file byte-for-byte. A mutation
 * the suite does not catch is a mutation the tests do not actually pin.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SW = path.join(ROOT, 'src', 'sw.js');
const ORIGINAL = fs.readFileSync(SW, 'utf8');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const ORIGINAL_HASH = hash(ORIGINAL);

const MUTATIONS = [
  ['precacheShellDocument never called',
    (s) => s.replace('    await precacheShellDocument();', '    // await precacheShellDocument();')],
  ['document not verified as HTML',
    (s) => s.replace("isHtmlContentType(res.headers.get('content-type'))", 'true')],
  ['document precached even behind a dev server',
    (s) => s.replace('  if (shellModuleCaching) {', '  if (shellModuleCaching || true) {')],
  ['document fetched in the HTTP cache (no no-store)',
    (s) => s.replace("new Request(url, { cache: 'no-store', mode: 'same-origin' })",
      'new Request(url, { mode: \'same-origin\' })')],
  ['document URL hardcoded to /index.html',
    (s) => s.replace("const SHELL_DOCUMENT_PATH = './';", "const SHELL_DOCUMENT_PATH = '/index.html';")],
];

function runSuite() {
  try {
    const out = execFileSync(process.execPath, [path.join(ROOT, 'src', 'sw.tests.js')], { cwd: ROOT, encoding: 'utf8' });
    return out;
  } catch (e) {
    return String(e.stdout || '') + String(e.stderr || '');
  }
}

const baseline = runSuite();
const baseLine = (baseline.match(/(\d+) passed, (\d+) failed/) || [])[0] || 'no tally';
console.log('BASELINE  ' + baseLine);
if (!/ 0 failed/.test(baseline)) { console.log('baseline is not green — aborting'); process.exit(1); }

for (const [name, mutate] of MUTATIONS) {
  const mutated = mutate(ORIGINAL);
  if (mutated === ORIGINAL) { console.log('SKIP (pattern missed)  ' + name); continue; }
  fs.writeFileSync(SW, mutated);
  const out = runSuite();
  fs.writeFileSync(SW, ORIGINAL);
  const tally = (out.match(/(\d+) passed, (\d+) failed/) || [])[0] || 'no tally';
  const firstFail = (out.match(/\u2717 ([^\n]+)/) || [])[1] || '';
  console.log((/ 0 failed/.test(out) ? 'NOT CAUGHT  ' : 'caught      ') + name + '  → ' + tally
    + (firstFail ? '  [' + firstFail.trim() + ']' : ''));
}

const restored = fs.readFileSync(SW, 'utf8');
console.log('RESTORED  byte-identical: ' + (hash(restored) === ORIGINAL_HASH ? 'yes (' + ORIGINAL_HASH + ')' : 'NO — restore failed'));
