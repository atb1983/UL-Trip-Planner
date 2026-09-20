#!/usr/bin/env node
/**
 * .freebuff/seed-grades.cjs — one-shot migration helper (not shipped).
 *
 * The effort-grade unification (src/services/EffortGrade.mjs) makes the
 * ACTIVITY the authority for a built-in activity: `hike` is mod, `walk` low,
 * `run`/`cycle` high. A test seed like `{ activity: 'hike', intensity: 'low' }`
 * is a draft the designer would never write (it always derives the mirror from
 * the activity), and under the shared rule it now grades mod — so the seed is
 * rewritten to the activity that CARRIES the stated grade.
 *
 * Only REWRITES a seed when both fields are static string literals on one
 * line, so a variable intensity (`intensity: intensity || 'high'`) is left
 * alone for a human.
 *
 * Usage: node .freebuff/seed-grades.cjs <path> [--write]
 */
const fs = require('fs');

const LEVEL_ACTIVITY = { low: 'walk', mod: 'hike', high: 'run' };
const BUILTINS = ['walk', 'hike', 'run', 'cycle'];

const path = process.argv[2];
const write = process.argv.includes('--write');
if (!path) { console.error('usage: node .freebuff/seed-grades.cjs <path> [--write]'); process.exit(2); }

const src = fs.readFileSync(path, 'utf8');
const lines = src.split('\n');
let changed = 0;
const log = [];

lines.forEach((line, i) => {
  if (line.indexOf('activity:') === -1 || line.indexOf('intensity:') === -1) return;
  const act = line.match(/activity: '([a-z]+)'/);
  const inten = line.match(/intensity: '([a-z]+)'/);
  if (!act || !inten) return;
  if (BUILTINS.indexOf(act[1]) === -1) return;
  const want = LEVEL_ACTIVITY[inten[1]];
  if (!want || want === act[1]) return;
  lines[i] = line.replace(/activity: '[a-z]+'/, "activity: '" + want + "'");
  changed++;
  log.push('  line ' + (i + 1) + ': ' + act[1] + ' + ' + inten[1] + ' -> ' + want);
});

console.log('seed rewrites: ' + changed);
log.slice(0, 80).forEach((l) => console.log(l));
if (write && changed) fs.writeFileSync(path, lines.join('\n'));
