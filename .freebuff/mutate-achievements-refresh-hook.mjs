// Mutation-prover for audit D24's resolution. D24 claimed
// `refreshAchievementsWidget` has NO caller; the resolution is that the ⋯ menu
// calls it by CONSTRUCTION, so the claim is unfalsifiable as written (a grep for
// the identifier can never find it). These mutations prove the new assertions can
// actually fail — including the one that matters most: deleting the export would
// silently remove a working user affordance.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SRC = '/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner';
const TMP = '/tmp/ach-mutant';
const SUITE = 'src/views/widgets/WidgetActionMenu.tests.js';
const ACH = 'src/views/widgets/AchievementsWidget.mjs';
const MENU = 'src/views/widgets/WidgetActionMenu.mjs';

function build(mutate) {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.cpSync(SRC, TMP, { recursive: true, filter: (p) => !/node_modules|\.git|\/public(\/|$)/.test(p) });
  mutate(TMP);
  try { return { code: 0, out: execFileSync('node', [SUITE], { cwd: TMP, encoding: 'utf8' }) }; }
  catch (e) { return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') }; }
}
const edit = (rel, from, to) => (dir) => {
  const f = path.join(dir, rel);
  const s = fs.readFileSync(f, 'utf8');
  if (!s.includes(from)) throw new Error(`anchor missing in ${rel}: ${from.slice(0, 70)}`);
  fs.writeFileSync(f, s.replace(from, to));
};

const mutations = [
  ['the ⋯ Refresh item is gated on a LITERAL name (grep-visible, and wrong for every other widget)',
    edit(MENU, "typeof window['refresh' + widgetName + 'Widget'] === 'function'",
      "typeof window.refreshAchievementsWidget === 'function'")],
  ['the refresh arm no longer dispatches to the hook',
    edit(MENU, "        handleRefresh(slotEl, widgetName, triggerEl, menuEl);", "        break;")],
  ['the hook stops receiving the slot',
    edit(MENU, "    try { fn(slotEl); }", "    try { fn(); }")],
  ['the item is rendered even with no hook (a dead affordance)',
    edit(MENU, "    var refreshItem = hasRefreshHook", "    var refreshItem = true || hasRefreshHook")],
  ['the widget stops PUBLISHING the hook (D24\'s proposed delete — must be caught)',
    edit(ACH, "    window.refreshAchievementsWidget = refreshAchievementsWidget;", "    window.refreshAchievementsWidget = undefined;")],
  ['the widget stops exporting it (the ES mirror loses the surface)',
    edit(ACH, "export { mountAchievementsWidget, refreshAchievementsWidget, unmountAchievementsWidget };",
      "export { mountAchievementsWidget, unmountAchievementsWidget };")],
];

let failures = 0;
for (const [name, mutate] of mutations) {
  let r;
  try { r = build(mutate); }
  catch (e) { console.log(`  ✗ ${name} — could not build: ${e.message}`); failures++; continue; }
  const m = /(\d+) passed, (\d+) failed/.exec(r.out) || [];
  const failed = m[2] !== undefined ? Number(m[2]) : 0;
  const crashed = /Test runner crashed/.test(r.out);
  if (r.code !== 0) {
    const first = (r.out.match(/  - (.+)/) || [])[1] || (r.out.match(/crashed: (.+)/) || [])[1] || '';
    console.log(`  ${crashed ? '!' : '✓'} ${name} → ${failed} assertion(s)${crashed ? ' + CRASH' : ''}`);
    if (first) console.log(`      ${first.slice(0, 100)}`);
  } else {
    console.log(`  ✗ ${name} → SUITE STILL PASSES (blind spot)`);
    failures++;
  }
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(failures === 0 ? `\n${mutations.length}/${mutations.length} mutations caught` : `\n${mutations.length - failures}/${mutations.length} caught`);
process.exit(failures === 0 ? 0 : 1);
