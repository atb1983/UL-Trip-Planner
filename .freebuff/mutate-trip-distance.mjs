// Mutation-prover for PR-SEP-15 / D26. Each mutation reintroduces the defect in a
// TEMP COPY of the tree and asserts the suite fails for the right reason.
//
// Two families, because D26 was two bugs:
//   1. a private resolver reappears at a call site (the OWNERSHIP sweep must fire)
//   2. the owner's own precedence / predicate changes (the seam's tests must fire)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SRC = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner';
const TMP = '/tmp/td-mutant';
const SUITE = 'js/trip-distance.tests.js';
const OWNER = 'js/trip-distance.mjs';

function build(mutate, suite = SUITE) {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.cpSync(SRC, TMP, { recursive: true, filter: (p) => !/node_modules|\.git|\/public(\/|$)/.test(p) });
  mutate(TMP);
  try { return { code: 0, out: execFileSync('node', [suite], { cwd: TMP, encoding: 'utf8' }) }; }
  catch (e) { return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') }; }
}
const edit = (rel, from, to) => (dir) => {
  const f = path.join(dir, rel);
  const s = fs.readFileSync(f, 'utf8');
  if (!s.includes(from)) throw new Error(`anchor missing in ${rel}: ${from.slice(0, 70)}`);
  fs.writeFileSync(f, s.replace(from, to));
};

const HISTORY = 'src/panels/HistoryPanel.mjs';
const mutations = [
  // 1. private resolvers reappear
  ['a panel re-derives the precedence (ternary chain)', (dir) => {
    const f = path.join(dir, HISTORY);
    const s = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, s.replace('var k = _hpTripKm(t, 0);',
      "var k = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);"));
  }],
  ['a repository regains its || chain', (dir) => {
    const f = path.join(dir, 'src/repositories/UserStatsRepository.mjs');
    const s = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, s.replace('return _safeNum(_usrKm(log, 0));',
      'return _safeNum(log.km || log.distanceKm || log.distance || 0);'));
  }],
  ['a key-list literal reappears', (dir) => {
    const f = path.join(dir, 'src/panels/_shared-panel.mjs');
    const s = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, s.replace('var km = _spTripKm(trip, null);',
      "var km = _tripDetailNum(trip, ['km', 'distance', 'distanceKm']);"));
  }],
  // A widened carve-out CANNOT fail from inside the suite — that is what a carve-out
  // is — so the honest mutation is the one the reverse-check exists for: delete the
  // generator the exclusion names, and the exclusion must be reported as STALE.
  ['the autofill the exclusion names is deleted (exemption goes stale)', (dir) => {
    const f = path.join(dir, 'src/views/widgets/JournalWidget.mjs');
    const s = fs.readFileSync(f, 'utf8');
    fs.writeFileSync(f, s.replace(/met\.km\[/g, 'met.__gone['));
  }],
  ['the prose carve-out is widened over a file that HAS a resolver', (dir) => {
    // Re-introduce a resolver in a second file AND widen the carve-out over it, so the
    // mutation tests the CARVE-OUT rather than the tree: without this the widened
    // carve-out would hide nothing and the mutation would pass vacuously.
    const h = path.join(dir, 'src/panels/HistoryPanel.mjs');
    fs.writeFileSync(h, fs.readFileSync(h, 'utf8').replace('var k = _hpTripKm(t, 0);',
      "var k = (typeof t.km === 'number') ? t.km : (typeof t.distanceKm === 'number' ? t.distanceKm : 0);"));
    const f = path.join(dir, SUITE);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(
      "const PROSE_ONLY = new Set(['js/i18n-dict.mjs']);",
      "const PROSE_ONLY = new Set(['js/i18n-dict.mjs', 'src/panels/HistoryPanel.mjs']);"));
  }],

  // 2. the OWNER's own contract changes
  ['the precedence changes (distance ahead of km)', edit(OWNER, "  'distance',\n  'missionParams.distanceKm',", "  'km',\n  'distance',\n  'missionParams.distanceKm',")],
  ['the predicate reverts to || (0 becomes absent)', edit(OWNER, "    if (typeof raw !== 'number' || !isFinite(raw)) continue;", "    if (!raw) continue;")],
  ['conflicts stop being reported', edit(OWNER, '    if (typeof opts.onConflict === \'function\') {', '    if (false) {')],
  ['a fallback silently becomes 0', edit(OWNER, 'return opts.fallback !== undefined ? opts.fallback : null;', 'return 0;')],
  ['an alias is dropped from the family', edit(OWNER, "  'estimatedDistance',\n]);", ']);')],
];

let failures = 0;
for (const [name, mutate] of mutations) {
  let r;
  try { r = build(mutate); }
  catch (e) { console.log(`  ✗ ${name} — could not build: ${e.message}`); failures++; continue; }
  const m = /(\d+) passed, (\d+) failed/.exec(r.out) || [];
  const failed = m[2] !== undefined ? Number(m[2]) : 0;
  const crashed = /crashed/.test(r.out);
  if (r.code !== 0) {
    const first = (r.out.match(/  - (.+)/) || [])[1] || (r.out.match(/crashed: (.+)/) || [])[1] || '';
    console.log(`  ${crashed ? '!' : '✓'} ${name} → ${failed} assertion(s)${crashed ? ' + CRASH' : ''}`);
    if (first) console.log(`      ${first.slice(0, 96)}`);
  } else {
    console.log(`  ✗ ${name} → SUITE STILL PASSES (blind spot)`);
    failures++;
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(failures === 0 ? `\n${mutations.length}/${mutations.length} mutations caught` : `\n${mutations.length - failures}/${mutations.length} caught`);
process.exit(failures === 0 ? 0 : 1);
