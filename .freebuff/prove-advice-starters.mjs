#!/usr/bin/env node
/**
 * prove-advice-starters.mjs — pre/post proof for the Pack advice starter gate.
 *
 * The user report: "after I add an item … the pack advice card just says Nothing
 * worth swapping … but before there were many more options or suggestions to
 * add". The cause was the zero-packed gate in `_gpaBodyHtml`: the starter
 * block — the only list that says what this trip still asks for — was composed
 * into the EMPTY-pack branch alone, so ONE ticked row deleted it and left the
 * mode comparison behind.
 *
 * This prover restores exactly that gate (`packed > 0 ? '' : …`) and shows the
 * suite goes red, then restores the file byte-for-byte — guarded, so a peer's
 * concurrent edit is never overwritten.
 *
 * Run: node .freebuff/prove-advice-starters.mjs
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(ROOT, 'src/views/widgets/GearAdviceWidget.mjs');
const SUITE = path.join(ROOT, 'src/views/widgets/GearPackWidget.tests.js');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function runSuite() {
  const r = spawnSync(process.execPath, [SUITE], { cwd: ROOT, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = /(\d+) passed, (\d+) failed/.exec(out);
  return {
    passed: m ? Number(m[1]) : -1,
    failed: m ? Number(m[2]) : -1,
    failures: out.split('\n').filter((l) => /^\s+- /.test(l)).slice(0, 8),
  };
}

const original = fs.readFileSync(TARGET, 'utf8');
const ANCHOR = '  var starters = _startersHtml(m, starterOpts);';
if (original.indexOf(ANCHOR) === -1) {
  console.error('✗ anchor not found in GearAdviceWidget.mjs — prover is stale, refusing to run');
  process.exit(2);
}
const patched = original.replace(ANCHOR, '  var starters = packed > 0 ? \'\' : _startersHtml(m, starterOpts);');
fs.writeFileSync(TARGET, patched);
const patchedHash = sha(patched);

let pre;
try {
  pre = runSuite();
} finally {
  if (sha(fs.readFileSync(TARGET, 'utf8')) === patchedHash) {
    fs.writeFileSync(TARGET, original);
  } else {
    console.error('⚠ GearAdviceWidget.mjs changed while the prover held it — leaving it alone');
  }
}

console.log('== pre-fix (starter block gated on a zero packed count again) ==');
console.log('  GearPackWidget.tests.js → ' + pre.passed + ' passed, ' + pre.failed + ' failed');
pre.failures.forEach((f) => console.log('    ' + f.trim()));
if (pre.failed <= 0) {
  console.error('✗ the suite PASSED with the old gate restored — it does not pin the defect');
  process.exit(1);
}

const post = runSuite();
console.log('\n== post-fix ==');
console.log('  GearPackWidget.tests.js → ' + post.passed + ' passed, ' + post.failed + ' failed');
if (post.failed !== 0) process.exit(1);
console.log('\n✓ proven: the advice card\'s add-suggestions no longer retire on the first packed item.');
