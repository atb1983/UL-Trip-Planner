#!/usr/bin/env node
/**
 * .freebuff/ab-eol.cjs — A/B the two EOL normalizations.
 *
 * Runs the map/preview block three ways and reports the pass/fail counts:
 *   1. as committed (readSrc normalizes + the leaflet stack normalizes)
 *   2. with readSrc's normalization removed  (panel-content.tests.js reads raw)
 *   3. with the leaflet stack's removed      (mapLeaflet source() reads raw)
 * so the claim "these 9 assertions were red for EOL reasons only" is measured,
 * not asserted. Both files are restored byte-for-byte.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const MUTATIONS = [
  {
    label: 'readSrc() normalization removed (panel-content.tests.js)',
    file: 'src/panels/panel-content.tests.js',
    from: "const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\\r\\n/g, '\\n');",
    to: "const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc);",
  },
  {
    label: "map-leaflet stack normalization removed (source())",
    file: 'scripts/map-leaflet-test-stack.cjs',
    from: "    ).replace(/\\r\\n/g, '\\n');",
    to: '    );',
  },
];

const runSuite = () => {
  const r = spawnSync(process.execPath, [path.join('src', 'panels', 'panel-content.tests.js')], {
    cwd: ROOT, encoding: 'utf8',
  });
  const out = `${r.stdout}\n${r.stderr}`;
  const summary = /(\d+) passed, (\d+) failed/.exec(out);
  const failures = out.split('\n').filter((l) => /^  - /.test(l)).map((l) => l.trim());
  return { passed: summary ? summary[1] : '?', failed: summary ? summary[2] : '?', failures };
};

const asIs = runSuite();
console.log(`as committed: ${asIs.passed} passed, ${asIs.failed} failed`);

let bad = 0;
for (const m of MUTATIONS) {
  const full = path.join(ROOT, m.file);
  const original = fs.readFileSync(full);
  const text = original.toString('utf8');
  const crlf = text.includes('\r\n');
  const body = crlf ? text.replace(/\r\n/g, '\n') : text;
  if (!body.includes(m.from)) {
    console.log(`  ? SKIP ${m.label} — anchor not found`);
    bad++;
    continue;
  }
  fs.writeFileSync(full, (() => {
    const out = body.split(m.from).join(m.to);
    return crlf ? out.replace(/\n/g, '\r\n') : out;
  })());
  let result;
  try { result = runSuite(); } finally { fs.writeFileSync(full, original); }
  const restored = fs.readFileSync(full).equals(original);
  console.log(`  with ${m.label}: ${result.passed} passed, ${result.failed} failed${restored ? '' : '  !! FILE NOT RESTORED'}`);
  for (const f of result.failures) console.log(`      - ${f.replace(/^-\s*/, '')}`);
  if (!restored) bad++;
}

const after = runSuite();
console.log(`after restore: ${after.passed} passed, ${after.failed} failed`);
if (after.failed !== '0') bad++;
process.exit(bad === 0 ? 0 : 1);
