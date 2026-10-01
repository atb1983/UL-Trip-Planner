// Mutation-prover: reintroduce each D20 defect and prove the suite fails for the
// RIGHT reason. Operates on a temp COPY of the tree, never the real one.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SRC = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner';
const TMP = '/tmp/ca-mutant';

function build(mutate) {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.cpSync(SRC, TMP, {
    recursive: true,
    filter: (p) => !/node_modules|\.git|^\/public$/.test(p) && !p.includes('/public/')
  });
  mutate(TMP);
  try {
    const out = execFileSync('node', ['js/custom-activity.tests.js'], { cwd: TMP, encoding: 'utf8' });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}
function edit(rel, from, to) {
  return (dir) => {
    const f = path.join(dir, rel);
    const s = fs.readFileSync(f, 'utf8');
    if (!s.includes(from)) throw new Error(`anchor missing in ${rel}: ${from.slice(0, 60)}`);
    fs.writeFileSync(f, s.replace(from, to));
  };
}

const OWNER = 'js/custom-activity.mjs';
const mutations = [
  ['the legacy pair survives the migration',
    edit(OWNER, 'if (writeDoc(store, legacy)) retireLegacy(store);', 'writeDoc(store, legacy);')],
  ['the document no longer wins over the legacy pair',
    edit(OWNER, 'if (doc) return doc.name ? doc : null;', 'if (doc && doc.name) return doc;')],
  ['clearing leaves the legacy pair behind',
    edit(OWNER, `store.removeItem(DOC_KEY);
        store.removeItem(LEGACY_NAME_KEY);
        store.removeItem(LEGACY_INTENSITY_KEY);`, 'store.removeItem(DOC_KEY);')],
  ['a refused write retires the only copy (data loss)',
    // Keep the write, drop ONLY the guard: this is the targeted shape. Replacing the
    // whole expression would delete the write instead, which is a different (and
    // louder) defect than the one being probed.
    edit(OWNER, 'if (writeDoc(store, value)) retireLegacy(store);', 'writeDoc(store, value); retireLegacy(store);')],
  ['a legacy spelling is no longer mapped',
    edit(OWNER, "if (grade && typeof grade.normalizeGrade === 'function') {", 'if (false) {')],
  ['a reader reintroduces a flat-key read',
    edit('src/panels/HistoryPanel.mjs',
      'window.CustomActivity.read()',
      "window.CustomActivity.read() || (window.localStorage.getItem('customActivityName') || '')")],
  ['the canonical key is dropped from the account scope',
    edit('js/trip-dialed-storage.mjs', "    'td_custom_activity',\n", '')],
  ['the owner is no longer loaded by the shell',
    edit('src/views/index-shell.html', "import '/js/custom-activity.mjs';", '/* removed */')],
  ['the second panel is undeclared again',
    edit('fixtures/plugin-surfaces.json5', "panelId: 'custom-activity-pack'", "panelId: 'renamed-pack'")],
  ['the designer re-implements the read',
    edit('js/views/trip-designer/activity.mjs',
      'return window.CustomActivity.read();',
      "return window.localStorage ? JSON.parse(window.localStorage.getItem('td_custom_activity') || 'null') : null;")],
];

let failures = 0;
for (const [name, mutate] of mutations) {
  let r;
  try { r = build(mutate); }
  catch (e) { console.log(`  ✗ ${name} — could not build: ${e.message}`); failures++; continue; }
  const reported = /(\d+) passed, (\d+) failed/.exec(r.out) || [];
  const failed = reported[2] !== undefined ? Number(reported[2]) : 0;
  if (r.code !== 0 && failed > 0) {
    const first = (r.out.match(/  - (.+)/) || [])[1] || '';
    console.log(`  ✓ ${name} → ${failed} failed`);
    if (first) console.log(`      ${first.slice(0, 110)}`);
  } else {
    console.log(`  ✗ ${name} → SUITE STILL PASSES (the detector is blind here)`);
    failures++;
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(failures === 0 ? `\n${mutations.length}/${mutations.length} mutations caught` : `\n${mutations.length - failures}/${mutations.length} caught`);
process.exit(failures === 0 ? 0 : 1);
