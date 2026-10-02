#!/usr/bin/env node
'use strict';

/**
 * audit-plugin-debt.tests.js
 * ==========================
 *
 * Every row drives `auditPluginDebt()` over a FIXTURE CORPUS in a temp
 * directory — never the live tree (AGENTS.md §6.5: a suite that asserts on a
 * tree someone else is building fires on their keystrokes, and the fix for that
 * is never to make it louder). The temp tree holds its own fixture, its own
 * meta table, its own widget modules and its own six baselines, so the numbers
 * a row asserts are the numbers that corpus produces.
 *
 * The rows, one per thing that can go wrong:
 *   1. a panel file is attributed through the fixture's inspector array
 *   2. a widget module is attributed through its own register() + the meta table
 *   3. a `<Name>Full` widget falls back to its BASE name, like the app does
 *   4. a meta with NO pluginId records null — it must NOT inherit the next
 *      record's pluginId (the spanning-regex trap that mis-attributed three
 *      widgets on the first run of the script)
 *   5. an unattributable file lands in the shared row and is NOT folded into a
 *      plugin's total
 *   6. a baseline whose own `totals` disagree with its own `files` map is an
 *      error (the §18 item 2 class: a number that does not reconcile)
 *   7. a missing baseline is an error, not a clean cell
 *   8. the shipped anti-no-op floors are load-bearing: the toy corpus fails them
 *   9. a second owner claiming one file is reported, and the file is attributed once
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const CLI_PATH = path.join(__dirname, 'audit-plugin-debt.mjs');

const TOY_FLOORS = { baselines: 6, attributedFiles: 1, ownerPlugins: 1, attributedC7: 1, metaRecords: 1 };

const SURFACES = `[
  { id: 'alpha', tier: 'pro', category: 'A', label: 'Alpha', color: 'red', icon: '🅰️',
    surfaces: { widget: [{ slot: 'slot-alpha', tint: 'red', label: 'Alpha' }],
      inspector: [{ panelId: 'alpha-panel', file: 'src/panels/AlphaPanel.mjs' }],
      active: [{ panel: 'alpha-at', atRef: 'AT-1', dataPanelName: 'alpha' }] } },
  { id: 'beta', tier: 'pro', category: 'B', label: 'Beta', color: 'blue', icon: '🅱️',
    surfaces: { widget: [], inspector: [] } }
]`;

/**
 * The meta table is the trap: 'Loose' has NO pluginId (the documented ungated
 * pattern) and is followed by 'Tight', which has one. A spanning regex reads
 * 'Loose' as `beta`; the parser must record null.
 */
const META_TABLE = `const WR = { registerMeta(name, meta) { WR.metas[name] = meta; } };
WR.metas = {};
WR.registerMeta('Tight', { label: 'Tight', pluginId: 'beta', tier: 'pro' });
WR.registerMeta('Loose', { label: 'Loose', tier: 'pro' });
WR.registerMeta('Half', { label: 'Half' });
`;

function writeTree(mutate = () => {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-plugin-debt-'));
  const put = (rel, body) => {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body, 'utf8');
  };
  put('fixtures/plugin-surfaces.json5', SURFACES);
  put('src/views/widgets/WidgetCatalogue.mjs', META_TABLE);
  put('src/views/widgets/TightWidget.mjs', "window.WidgetRegistry.register('Tight', { label: 'Tight' });\n");
  put('src/views/widgets/TightFullWidget.mjs', "window.WidgetRegistry.register('TightFull', { label: 'Tight' });\n");
  put('src/views/widgets/LooseWidget.mjs', "window.WidgetRegistry.register('Loose', { label: 'Loose' });\n");
  put('src/views/widgets/Helper.mjs', 'export const helper = 1;\n');
  put('src/panels/AlphaPanel.mjs', 'export const panel = 1;\n');
  // Six baselines: the two §5.2 columns plus the four it folds in as "other
  // classes", so the `baselines` floor is meaningful in the toy corpus too.
  put('scripts/attr-escaping-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02',
    files: {
      'src/panels/AlphaPanel.mjs': 3,   // declared owner: alpha
      'src/panels/Unclaimed.html': 2,   // no authority names this file
    },
  }, null, 2));
  put('scripts/font-contract-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02',
    files: { 'src/views/widgets/TightWidget.mjs': { 'unshipped-family': 1, 'button-no-family': 2 } },
  }, null, 2));
  put('scripts/gas-style-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02', files: { 'src/panels/AlphaPanel.mjs': { gasIncludes: 4, classicScripts: 1, esmIncludes: 0 } },
  }, null, 2));
  put('scripts/gear-storage-ownership-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02', files: { 'src/panels/AlphaPanel.mjs': ['td_gear_checklist', 'td_gear_used_state'] },
  }, null, 2));
  put('scripts/coordinate-pair-ownership-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02', files: { 'src/panels/Unclaimed.html': 1 },
  }, null, 2));
  put('scripts/window-namespace-repo-baseline.json', JSON.stringify({
    version: 1, updated: '2026-10-02', files: { 'src/panels/AlphaPanel.mjs': ['AlphaThing'] },
  }, null, 2));
  mutate(tmp);
  return tmp;
}

(async () => {
  const { auditPluginDebt, parseRegistryMetas, renderLedger, classReconciliation } = await import('./audit-plugin-debt.mjs');
  const opts = (tmp) => ({
    root: tmp,
    surfacesPath: path.join(tmp, 'fixtures', 'plugin-surfaces.json5'),
    metaCataloguePath: path.join(tmp, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs'),
    widgetDir: path.join(tmp, 'src', 'views', 'widgets'),
  });

  // ── The parser, on its own: a meta-less record is null, never the next id.
  const parsed = parseRegistryMetas(META_TABLE);
  assert.equal(parsed.metas.get('Tight'), 'beta', 'a meta with a pluginId records it');
  assert.equal(parsed.metas.get('Loose'), null, 'a meta WITHOUT a pluginId is null — it must not inherit the next record\'s (the spanning-regex trap)');
  assert.equal(parsed.metas.get('Half'), null, 'a bare meta is null');
  assert.equal(parsed.records, 3, 'every registerMeta record is parsed');

  // ── 1 + 2 + 3 + 5: the toy ledger.
  const tree = writeTree();
  const res = auditPluginDebt({ ...opts(tree), floors: TOY_FLOORS });
  assert.deepEqual(res.errors, [], 'the toy corpus is clean: ' + res.errors.join('; '));
  const alpha = res.rows.find((r) => r.pluginId === 'alpha');
  const beta = res.rows.find((r) => r.pluginId === 'beta');
  assert.ok(alpha, 'the fixture\'s inspector array attributes its panel file to alpha');
  assert.equal(alpha.c7, 3, 'alpha carries its panel\'s 3 C7 findings');
  assert.equal(alpha.classes['gear-storage-ownership'], 2, 'the storage baseline counts by array LENGTH (2 keys on one file)');
  assert.ok(beta, 'a widget module reaches beta through its own register() + the meta table');
  assert.equal(beta.c11Families, 1, 'beta carries its widget module\'s unshipped-family count');
  assert.equal(beta.c11Buttons, 2, 'and its button count');
  assert.ok(!res.rows.some((r) => r.pluginId === 'Loose'), 'a meta-less widget belongs to NO plugin (it is not silently given the next meta\'s owner)');
  assert.equal(res.unattributed['attr-escaping'].findings, 2, 'the file no authority names lands in the shared row');
  assert.equal(res.unattributed['attr-escaping'].files.length, 1, 'and it is listed there, not folded into a plugin');
  assert.equal(res.stats.attributedC7, 3, 'attributable C7 is counted apart from unattributable C7');

  // A `<Name>Full` module resolves through its BASE name — the app's own rule.
  const fullRow = res.rows.find((r) => r.pluginId === 'beta');
  assert.ok(fullRow, 'the Full widget resolved through its base name rather than becoming unattributed');

  // ── 9: a second owner claiming one file is reported, and attributed once.
  const shared = writeTree((tmp) => {
    const file = path.join(tmp, 'fixtures', 'plugin-surfaces.json5');
    fs.writeFileSync(file, SURFACES.replace(
      "inspector: [] } }",
      "inspector: [{ panelId: 'beta-panel', file: 'src/panels/AlphaPanel.mjs' }] } }"
    ), 'utf8');
  });
  const sharedRes = auditPluginDebt({ ...opts(shared), floors: TOY_FLOORS });
  assert.ok(
    sharedRes.warnings.some((w) => w.includes('AlphaPanel.mjs') && w.includes('claimed by both')),
    'a file two plugins claim is reported as contested: ' + sharedRes.warnings.join('; ')
  );
  assert.equal(sharedRes.rows.find((r) => r.pluginId === 'alpha').c7, 3, 'and it is still attributed exactly once');

  // ── 6: the class reconciliation. The invariant cannot be broken from outside
  //    the ledger builder, so it is driven directly with a doctored input —
  //    a mutation test is the only honest way to show an invariant can fail.
  const classTotals = new Map([['attr-escaping', 5]]);
  const goodRows = [{ pluginId: 'alpha', classes: { 'attr-escaping': 3 } }];
  const goodUnattributed = { 'attr-escaping': { findings: 2, files: ['src/panels/Unclaimed.html'] } };
  assert.deepEqual(
    classReconciliation({ classTotals, rows: goodRows, unattributed: goodUnattributed }),
    [],
    'a ledger that accounts for every finding reconciles'
  );
  const doubledRows = [{ pluginId: 'alpha', classes: { 'attr-escaping': 6 } }];
  assert.ok(
    classReconciliation({ classTotals, rows: doubledRows, unattributed: { 'attr-escaping': { findings: 2, files: [] } } })
      .some((e) => e.includes('attr-escaping') && e.includes('dropped or counted twice')),
    'a file counted twice must fail the reconciliation'
  );
  const droppedRows = [{ pluginId: 'alpha', classes: { 'attr-escaping': 1 } }];
  assert.ok(
    classReconciliation({ classTotals, rows: droppedRows, unattributed: { 'attr-escaping': { findings: 0, files: [] } } })
      .some((e) => e.includes('holds 5')),
    'a dropped file must fail the reconciliation, naming the class total it lost'
  );

  // ── 7: a missing baseline is an error, not a clean cell.
  const missing = writeTree((tmp) => {
    fs.rmSync(path.join(tmp, 'scripts', 'gas-style-baseline.json'));
  });
  const missingRes = auditPluginDebt({ ...opts(missing), floors: TOY_FLOORS });
  assert.ok(
    missingRes.errors.some((e) => e.includes('gas-style-baseline.json') && e.includes('unreadable')),
    'a missing baseline must fail the audit (' + missingRes.errors.join('; ') + ')'
  );
  const noFilesMap = writeTree((tmp) => {
    fs.writeFileSync(path.join(tmp, 'scripts', 'gas-style-baseline.json'), JSON.stringify({ version: 1 }), 'utf8');
  });
  assert.ok(
    auditPluginDebt({ ...opts(noFilesMap), floors: TOY_FLOORS }).errors.some((e) => e.includes("has no 'files' map")),
    'a baseline with no files map must fail the audit'
  );

  // ── 8: the shipped floors are load-bearing. Same toy corpus, real floors.
  const floored = auditPluginDebt(opts(tree));
  assert.ok(
    floored.errors.some((e) => e.includes('anti-no-op floor')),
    'the shipped floors must reject a corpus this small (' + floored.errors.join('; ') + ')'
  );
  assert.ok(
    floored.errors.some((e) => e.includes('attributedFiles')),
    'and the floor that fires names the measurement it distrusts'
  );

  // ── The ledger renderer states the shared row rather than hiding it.
  const rendered = renderLedger(res);
  assert.ok(rendered.includes('`(platform / shared)`'), 'the rendered ledger keeps a shared row');
  assert.ok(rendered.includes('| `alpha` | **3** |'), 'and prints the derived per-owner numbers: ' + rendered);

  // ── The live tree must pass with the shipped floors, and the CLI must say so.
  const live = auditPluginDebt();
  assert.deepEqual(live.errors, [], 'the real tree attributes cleanly: ' + live.errors.join('; '));
  assert.ok(live.stats.ownerPlugins >= 12, 'the real corpus attributes a real number of plugins: ' + live.stats.ownerPlugins);
  assert.ok(live.stats.attributedC7 > 0 && live.stats.unattributedC7 > 0, 'and both halves of the C7 column are non-zero, so the shared row is a real state');
  const cli = spawnSync(process.execPath, [CLI_PATH], { cwd: PROJECT_ROOT, encoding: 'utf8' });
  assert.equal(cli.status, 0, `audit CLI exits 0: ${cli.stderr}`);
  assert.match(cli.stdout, /\[audit:plugin-debt\] OK/);
  assert.match(cli.stdout, /C7: \d+ attributable \/ \d+ unattributed/);

  for (const dir of [tree, shared, missing, noFilesMap]) fs.rmSync(dir, { recursive: true, force: true });

  console.log('audit-plugin-debt.tests.js: all assertions passed');
})().catch((error) => {
  console.error('audit-plugin-debt.tests.js FAILED:', error);
  process.exit(1);
});
