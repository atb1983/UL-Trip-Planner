#!/usr/bin/env node
/**
 * .freebuff/ab-route-details-css.cjs — the narrow-column contract assertions are
 * only worth having if they FAIL when the CSS regresses. Each mutation restores
 * the file byte-for-byte afterwards.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CSS = 'src/panels/MapPanel.css';

const MUTATIONS = [
  {
    label: 'scroll region goes back to `overflow-y: auto` only (implicit overflow-x: auto)',
    from: 'overflow-y: auto; overflow-x: hidden;',
    to: 'overflow-y: auto;',
  },
  {
    label: 'the container query is dropped (narrow rows go back to one line)',
    from: '@container mp-route-page (max-width: 272px) {',
    to: '@media (max-width: 0px) {',
  },
  {
    label: 'the instruction stops wrapping (goes back to a collapsible nowrap line)',
    from: 'white-space: normal; overflow: visible; text-overflow: clip;',
    to: 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis;',
  },
  {
    label: '`min-width: 0` is dropped from the step row (it can force the column wider)',
    from: '.mp-route-step {\n  display: flex; align-items: center; gap: 8px;\n  min-width: 0;',
    to: '.mp-route-step {\n  display: flex; align-items: center; gap: 8px;',
  },
  {
    label: 'the title stops ellipsizing (the head widens the sidebar again)',
    from: '.mp-route-page-title > span {\n  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;\n}',
    to: '.mp-route-page-title > span { }',
  },
  {
    label: 'the page stops being a query container',
    from: '  container-type: inline-size;\n  container-name: mp-route-page;\n',
    to: '',
  },
];

const run = () => {
  const r = spawnSync(process.execPath, [path.join('src', 'panels', 'MapPanel.tests.js')], { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout}\n${r.stderr}`;
  const m = /(\d+) passed, (\d+) failed/.exec(out);
  return { failed: m ? Number(m[2]) : -1 };
};

const full = path.join(ROOT, CSS);
const original = fs.readFileSync(full);
// This checkout is CRLF: match on LF-normalized text and write the file's own
// line endings back, or every multi-line anchor silently misses.
const CRLF = original.toString('utf8').includes('\r\n');
const body = CRLF ? original.toString('utf8').replace(/\r\n/g, '\n') : original.toString('utf8');
const toDisk = (lf) => (CRLF ? lf.replace(/\n/g, '\r\n') : lf);

const clean = run();
console.log('baseline: ' + clean.failed + ' failures');

let problems = 0;
for (const mut of MUTATIONS) {
  if (!body.includes(mut.from)) {
    console.log('  ? SKIP ' + mut.label + ' — anchor not found');
    problems++;
    continue;
  }
  fs.writeFileSync(full, toDisk(body.replace(mut.from, mut.to)));
  let result;
  try { result = run(); } finally { fs.writeFileSync(full, original); }
  const restored = fs.readFileSync(full).equals(original);
  const caught = result.failed > 0;
  console.log('  ' + (caught && restored ? '✓' : '✗') + ' ' + mut.label + '  → ' + result.failed + ' failure(s)' + (restored ? '' : '  !! FILE NOT RESTORED'));
  if (!caught || !restored) problems++;
}

const after = run();
console.log('after restore: ' + after.failed + ' failures');
if (after.failed !== 0) problems++;
console.log(problems === 0 ? '\nEvery mutation is caught; file restored byte-for-byte.' : `\n${problems} problem(s).`);
process.exit(problems === 0 ? 0 : 1);
