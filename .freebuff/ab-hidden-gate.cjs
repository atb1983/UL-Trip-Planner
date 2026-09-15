#!/usr/bin/env node
/**
 * .freebuff/ab-hidden-gate.cjs — prove `scripts/audit-hidden-display.mjs`
 * FAILS when the real repo regresses, by mutating real files, running the gate,
 * and restoring the file byte-for-byte.
 *
 * The gate is only worth wiring into check:all/check:gates if it goes red on a
 * real regression, not just on synthetic fixtures.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const MUTATIONS = [
  {
    name: 'baseline removed from _preamble.css',
    file: 'src/styles/styles/_preamble.css',
    from: '[hidden] { display: none !important; }',
    to: '/* baseline removed for the A/B run */',
    expect: 'baseline-missing',
  },
  {
    name: 'an !important display rule added to a JS-hidden element (no guard)',
    file: 'src/panels/SavedRoutesPanel.css',
    from: '.sr-title-rename {',
    to: '.sr-title-rename { display: inline-flex !important;',
    expect: 'hidden-ineffective',
  },
  {
    name: "the topbar's [hidden] guard removed",
    file: 'src/shell/chrome/Topbar.html',
    from: '  #shell-topbar .topbar-mock-select[hidden] {\n    display: none !important;\n  }\n',
    to: '',
    expect: 'hidden-ineffective',
  },
  {
    name: "GearPack's [hidden] guard removed",
    file: 'src/views/widgets/GearPackWidget.mjs',
    from: "      '.gp-item.popover-open .gp-detail-pop[hidden], .gp-item.popover-open .detail-hover[hidden], .gp-item.popover-open .gid-pop[hidden] { display:none !important; } ' +\n",
    to: '',
    expect: 'hidden-ineffective',
  },
];

const run = () => spawnSync(process.execPath, [path.join('scripts', 'audit-hidden-display.mjs')], {
  cwd: ROOT, encoding: 'utf8',
});

const clean = run();
console.log('baseline (unmodified tree): exit ' + clean.status + ' — ' + clean.stdout.trim());
if (clean.status !== 0) {
  console.error('the tree is already failing; fix that first');
  process.exit(1);
}

let failures = 0;
for (const m of MUTATIONS) {
  const full = path.join(ROOT, m.file);
  const original = fs.readFileSync(full);
  const text = original.toString('utf8');
  // This checkout is CRLF; match on LF-normalized text and restore the file's
  // own line endings on write, so the anchor is written the same way the rest
  // of the file is.
  const crlf = text.includes('\r\n');
  const body = crlf ? text.replace(/\r\n/g, '\n') : text;
  if (!body.includes(m.from)) {
    console.log(`  ? SKIP ${m.name} — anchor not found in ${m.file}`);
    failures++;
    continue;
  }
  const mutated = body.split(m.from).join(m.to);
  fs.writeFileSync(full, crlf ? mutated.replace(/\n/g, '\r\n') : mutated);
  let result;
  try {
    result = run();
  } finally {
    fs.writeFileSync(full, original);
  }
  const output = (result.stderr || '') + (result.stdout || '');
  const hit = result.status !== 0 && output.includes(m.expect);
  const restored = fs.readFileSync(full).equals(original);
  console.log(`  ${hit && restored ? '✓' : '✗'} ${m.name}  -> exit ${result.status}, expected [${m.expect}]${hit ? '' : ' — got: ' + output.trim().split('\n').slice(0, 3).join(' / ')}${restored ? '' : '  !! FILE NOT RESTORED'}`);
  if (!hit || !restored) failures++;
}

const after = run();
console.log('after restore: exit ' + after.status + ' — ' + after.stdout.trim());
if (after.status !== 0) failures++;
console.log(failures === 0 ? '\nAll mutations fail the gate; tree restored per file.' : `\n${failures} problem(s).`);
process.exit(failures === 0 ? 0 : 1);
