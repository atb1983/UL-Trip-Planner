#!/usr/bin/env node
/**
 * audit-plugin-debt.mjs
 * =====================
 *
 * Derives the audit's §5.2 "attributable debt" ledger from the authorities the
 * audit itself names, instead of leaving it hand-maintained.
 *
 * WHY THIS EXISTS. §5.2 is the one table in docs/AUDIT_SEPT_2026.md that every
 * plugin section cites instead of re-measuring, and it was written by hand. A
 * hand-written attribution rots in two ways at once: the debt moves and the
 * number does not, and the attribution itself cannot be checked — because
 * nothing states which file belongs to which plugin. §21 item 1 asks for
 * exactly this script, with two requirements recorded there and honoured here:
 *
 *   1. It must key on the DECLARED owner (§4), never on a path substring.
 *      A substring rule silently moves findings between plugins when a file is
 *      renamed or a panel gains a second owner, which is worse than having no
 *      number at all.
 *   2. It needs an anti-no-op floor, the way audit-coordinate-pair-ownership
 *      has one: a sweep that finds nothing, or an owner that loses its
 *      resolution, must FAIL rather than report a clean tree.
 *
 * THE THREE DECLARED AUTHORITIES (and nothing else):
 *
 *   panels   fixtures/plugin-surfaces.json5 → surfaces.inspector[].file
 *            names the panel's file directly. This is the only authority that
 *            names a FILE at all.
 *   widgets  the module's own `WidgetRegistry.register('<Name>')` says what it
 *            is; WidgetCatalogue.mjs's registerMeta('<Name>', { pluginId })
 *            says who owns it. The app's own resolution rule applies: a
 *            `<Name>Full` panel id resolves its meta by Full name first, then
 *            by BASE name (InspectorSlot._applyPluginAttribution).
 *   slots    surfaces.widget[].slot → pluginId, for entries the baselines key
 *            by SLOT rather than by file.
 *
 * Everything else is `(unattributed)` and is REPORTED, never hidden: the debt
 * most likely to sit unpaid is the debt no plugin claims, which is why §5.2
 * has a `(platform / shared)` row instead of folding it into a plugin.
 *
 * PARSING IS DEPTH-AWARE, never a spanning regex. A `registerMeta('X', {…})`
 * table read with /registerMeta\('X'[\s\S]*?pluginId:\s*'(\w+)'/ attributes a
 * meta with NO pluginId to the NEXT meta's pluginId — which produced a
 * plausible, wrong ledger on the first run of this script (Notes → lunar,
 * GearCategory → tips, GearWeight → tips). Records are extracted by brace
 * matching and the field is read inside that record.
 *
 * Usage:
 *   node scripts/audit-plugin-debt.mjs            # verify + print the ledger
 *   node scripts/audit-plugin-debt.mjs --emit     # print the §5.2 markdown rows
 *   node scripts/audit-plugin-debt.mjs --json     # machine-readable ledger
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The six gate baselines §5.2 folds in, with the per-file measurement each
 * one carries. `total` names the key inside a file's own object that is the
 * finding count, so a file map of ARRAYS (the storage/namespace baselines) sums
 * by length instead.
 */
const BASELINES = [
  { key: 'attr-escaping', class: 'C7', file: 'scripts/attr-escaping-baseline.json', total: null },
  { key: 'font-contract', class: 'C11', file: 'scripts/font-contract-baseline.json', total: 'unshipped-family' },
  { key: 'font-contract-buttons', class: 'C11b', file: 'scripts/font-contract-baseline.json', total: 'button-no-family' },
  { key: 'gas-style', class: 'C5/C9', file: 'scripts/gas-style-baseline.json', total: 'gasIncludes' },
  { key: 'gas-style-classic', class: 'C5/C9b', file: 'scripts/gas-style-baseline.json', total: 'classicScripts' },
  { key: 'gear-storage-ownership', class: 'C10', file: 'scripts/gear-storage-ownership-baseline.json', total: null, countBy: 'length' },
  { key: 'coordinate-pair-ownership', class: 'C4', file: 'scripts/coordinate-pair-ownership-baseline.json', total: null },
  { key: 'window-namespace', class: 'C5/C9c', file: 'scripts/window-namespace-repo-baseline.json', total: null, countBy: 'length' },
];

/**
 * Anti-no-op floors. Every number here is a statement about a corpus this
 * script read, so a baseline that vanished, a loader that stopped matching or
 * an owner resolution that collapsed must be a FAILURE rather than a smaller,
 * greener report. Sized BELOW what the tree measures today, never equal to it.
 */
const FLOORS = {
  baselines: 6,          // distinct baseline FILES readable
  attributedFiles: 40,   // files resolved to a plugin owner by a declared authority
  ownerPlugins: 12,      // distinct plugins that own at least one baseline file
  attributedC7: 40,      // C7 findings that land on a plugin (not on (unattributed))
  metaRecords: 25,       // registerMeta records parsed out of WidgetCatalogue.mjs
};

/**
 * Files that live in the widget directory but are not widgets. The meta table
 * is the REGISTRY of ownership, so attributing it to the first plugin whose
 * meta it happens to parse would invent an owner for the one file that defines
 * them all — and it was the noisiest warning on the first run (17 owners).
 */
const NOT_A_WIDGET = new Set(['WidgetCatalogue.mjs', 'WidgetRegistry.mjs', 'BaseWidget.mjs']);

const SHARED = '(platform / shared)';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function loadPluginSurfaces(file = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5')) {
  let raw = fs.readFileSync(file, 'utf8');
  raw = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  raw = raw.replace(/^\s*\/\/.*$/gm, '');
  raw = raw.replace(/,(\s*[}\]])/g, '$1');
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');
  if (start < 0 || end < 0) throw new Error('plugin-surfaces.json5: no top-level [ … ] array found');
  return vm.runInNewContext(raw.slice(start, end + 1));
}

/**
 * Extract every `registerMeta('<name>', { … })` record with BRACE MATCHING and
 * read `pluginId` inside that record only. A spanning regex reads the next
 * record's field, which is how three meta-less widgets were attributed to
 * lunar / tips on the first run of this script.
 * @returns {{ metas: Map<string, string|null>, records: number }}
 */
export function parseRegistryMetas(source) {
  const metas = new Map();
  let records = 0;
  const call = /registerMeta\(\s*'([^']+)'\s*,\s*\{/g;
  let m;
  while ((m = call.exec(source)) !== null) {
    records += 1;
    const name = m[1];
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '{') depth += 1;
      else if (ch === '}') depth -= 1;
      i += 1;
    }
    const body = source.slice(m.index + m[0].length, i - 1);
    const id = body.match(/\bpluginId:\s*'([^']+)'/);
    // A meta with no pluginId is the DOCUMENTED ungated pattern (BaseWidget,
    // Notes, Debrief): it must record null, never inherit the next record's.
    metas.set(name, id ? id[1] : null);
  }
  return { metas, records };
}

/** The names a widget module registers itself under. */
export function parseRegisteredNames(source) {
  const names = new Set();
  for (const m of source.matchAll(/WidgetRegistry\.register\(\s*'([^']+)'/g)) names.add(m[1]);
  for (const m of source.matchAll(/\bregisterMeta\(\s*'([^']+)'/g)) names.add(m[1]);
  return names;
}

/**
 * file → owning plugin id, from the three declared authorities.
 * @returns {{ owner: Map<string, string>, slotOwner: Map<string, string>, notes: string[] }}
 */
export function resolveOwners({ plugins, metaTable, widgetDir }) {
  const owner = new Map();      // real file path → plugin id
  const slotOwner = new Map();  // slot id → plugin id
  const notes = [];
  const claim = (file, pluginId, via) => {
    if (!file || !pluginId) return;
    if (owner.has(file) && owner.get(file) !== pluginId) {
      notes.push(`${file} is claimed by both '${owner.get(file)}' and '${pluginId}' — attributed once, to the first (${via} second)`);
      return;
    }
    owner.set(file, pluginId);
  };

  // (1) panels — the only authority that names a file.
  for (const plugin of plugins) {
    for (const surface of (plugin.surfaces && plugin.surfaces.inspector) || []) {
      claim(surface.file, plugin.id, 'inspector');
    }
    for (const surface of (plugin.surfaces && plugin.surfaces.widget) || []) {
      if (surface.slot) slotOwner.set(surface.slot, plugin.id);
    }
  }

  // (2) widgets — the module says what it is, the meta table says who owns it.
  let files = [];
  try {
    files = fs.readdirSync(widgetDir).filter((f) => f.endsWith('.mjs') && !f.endsWith('.tests.mjs'));
  } catch {
    notes.push(`widget directory unreadable: ${widgetDir}`);
  }
  const widgetOwner = new Map();
  for (const file of files) {
    if (NOT_A_WIDGET.has(file)) continue;
    const names = parseRegisteredNames(fs.readFileSync(path.join(widgetDir, file), 'utf8'));
    const owners = new Set();
    for (const name of names) {
      // InspectorSlot's own resolution: Full name first, then the base name.
      const pluginId = metaTable.get(name) || metaTable.get(name.replace(/Full$/, '')) || null;
      if (pluginId) owners.add(pluginId);
    }
    if (owners.size > 1) {
      notes.push(`${file} registers under ${owners.size} owners (${[...owners].join(', ')}) — attributed to the first`);
    }
    const first = [...owners][0];
    const rel = path.posix.join('src/views/widgets', file);
    if (first) {
      widgetOwner.set(rel, first);
      claim(rel, first, 'widget-meta');
    }
  }

  return { owner, slotOwner, widgetOwner, notes };
}

/** Per-file measurement of one baseline, normalised to a count. */
function baselineFileCounts(spec, filesMap) {
  const out = new Map();
  for (const [file, value] of Object.entries(filesMap)) {
    let n = 0;
    if (spec.total === null) n = spec.countBy === 'length' ? (Array.isArray(value) ? value.length : 0) : Number(value) || 0;
    else n = Number(value && typeof value === 'object' ? value[spec.total] : 0) || 0;
    if (n > 0) out.set(file, n);
  }
  return out;
}

/**
 * Compute the ledger.
 * @returns {{ rows: object[], errors: string[], warnings: string[], stats: object }}
 */
export function auditPluginDebt({
  root = PROJECT_ROOT,
  surfacesPath = path.join(PROJECT_ROOT, 'fixtures', 'plugin-surfaces.json5'),
  metaCataloguePath = path.join(PROJECT_ROOT, 'src', 'views', 'widgets', 'WidgetCatalogue.mjs'),
  widgetDir = path.join(PROJECT_ROOT, 'src', 'views', 'widgets'),
  // Overridable so the self-test can drive the SAME code over a fixture corpus
  // (AGENTS.md §6.5: never assert on the live tree) — and so one row can prove
  // the shipped floors are load-bearing by leaving them in place over a toy
  // corpus and requiring the failure.
  floors = FLOORS,
} = {}) {
  const errors = [];
  const warnings = [];

  let plugins;
  try {
    plugins = loadPluginSurfaces(surfacesPath);
  } catch (e) {
    return { rows: [], errors: [`plugin-surfaces.json5: ${e.message}`], warnings, stats: {} };
  }

  let metaTable = new Map();
  let metaRecords = 0;
  try {
    const parsed = parseRegistryMetas(fs.readFileSync(metaCataloguePath, 'utf8'));
    metaTable = parsed.metas;
    metaRecords = parsed.records;
  } catch (e) {
    errors.push(`WidgetCatalogue.mjs meta table unreadable: ${e.message} — without it no widget module can be attributed`);
  }

  const { owner, notes } = resolveOwners({ plugins, metaTable, widgetDir });
  for (const note of notes) warnings.push(note);

  // Read each baseline ONCE and normalise per class.
  const perClass = new Map();  // classKey → Map(file → count)
  const baselineFiles = new Set();
  const baselineFilesRead = new Set();
  for (const spec of BASELINES) {
    const file = path.join(root, spec.file);
    let json;
    try {
      json = readJson(file);
    } catch (e) {
      errors.push(`baseline unreadable: ${spec.file} (${e.message}) — §5.2 folds this one in, so a missing baseline is a missing column, not a clean cell`);
      continue;
    }
    if (!json.files || typeof json.files !== 'object') {
      errors.push(`baseline ${spec.file} has no 'files' map — the per-file counts §5.2 attributes are read from it`);
      continue;
    }
    baselineFilesRead.add(spec.file);
    for (const f of Object.keys(json.files)) baselineFiles.add(f);
    perClass.set(spec.key, baselineFileCounts(spec, json.files));
  }
  const baselinesRead = baselineFilesRead.size;

  // Reconcile the LEDGER against the baselines it read. Every class's findings
  // must be accounted for exactly once: what landed on a plugin plus what
  // landed in the shared row must equal the sum of that baseline's own files
  // map. A dropped file (a loader that stopped matching) and a double-counted
  // one (a file claimed by two owners) both break this, and neither is visible
  // in a per-plugin column on its own.
  const classTotals = new Map();
  for (const [classKey, counts] of perClass) {
    classTotals.set(classKey, [...counts.values()].reduce((a, b) => a + b, 0));
  }

  // Build the per-owner rows.
  const byOwner = new Map();
  const unattributed = new Map(); // classKey → { findings, files }
  for (const [classKey, counts] of perClass) {
    for (const [file, n] of counts) {
      const pluginId = owner.get(file) || null;
      if (!pluginId) {
        if (!unattributed.has(classKey)) unattributed.set(classKey, { findings: 0, files: [], countsByFile: new Map() });
        const bucket = unattributed.get(classKey);
        bucket.findings += n;
        bucket.files.push(file);
        if (classKey === 'attr-escaping') bucket.countsByFile.set(file, (bucket.countsByFile.get(file) || 0) + n);
        continue;
      }
      if (!byOwner.has(pluginId)) {
        byOwner.set(pluginId, {
          pluginId,
          c7: 0,
          c11Families: 0,
          c11Buttons: 0,
          c11FamilyFiles: [],
          c11ButtonFiles: [],
          classes: {},
        });
      }
      const row = byOwner.get(pluginId);
      const spec = BASELINES.find((b) => b.key === classKey);
      row.classes[classKey] = (row.classes[classKey] || 0) + n;
      if (classKey === 'attr-escaping') {
        if (!row.c7Files) row.c7Files = new Map();
        row.c7Files.set(file, (row.c7Files.get(file) || 0) + n);
      }
      if (classKey === 'attr-escaping') row.c7 += n;
      if (classKey === 'font-contract') {
        row.c11Families += n;
        row.c11FamilyFiles.push(file);
      }
      if (classKey === 'font-contract-buttons') {
        row.c11Buttons += n;
        row.c11ButtonFiles.push(file);
      }
    }
  }

  const rows = [...byOwner.values()].sort((a, b) => b.c7 - a.c7 || b.c11Families - a.c11Families || a.pluginId.localeCompare(b.pluginId));

  const attributedFiles = baselineFiles.size
    ? [...baselineFiles].filter((f) => owner.has(f)).length
    : 0;
  const attributedC7 = rows.reduce((a, r) => a + r.c7, 0);

  errors.push(...classReconciliation({ classTotals, rows, unattributed: Object.fromEntries(unattributed) }));
  const stats = {
    plugins: plugins.length,
    baselines: baselinesRead,
    baselineFiles: baselineFiles.size,
    ownerPlugins: rows.length,
    attributedFiles,
    attributedC7,
    metaRecords,
    unattributedC7: unattributed.has('attr-escaping') ? unattributed.get('attr-escaping').findings : 0,
    unattributedFiles: unattributed.has('attr-escaping') ? unattributed.get('attr-escaping').files.length : 0,
  };

  for (const [key, floor] of Object.entries(floors)) {
    if ((stats[key] === undefined ? 0 : stats[key]) < floor) {
      errors.push(
        `anti-no-op floor: measured ${stats[key]} ${key} — below the floor of ${floor}. That is what a broken loader, `
        + `a renamed global or a truncated baseline looks like, and §5.2's per-plugin columns are only meaningful `
        + `over a real corpus.`
      );
    }
  }

  // A baseline entry naming a file the tree no longer has inflates its class's
  // count forever: every gate that reads the baseline counts it, and nothing
  // removes it except a deliberate `--update`. Reported with the file names,
  // because "a stale row" is only actionable if you can see which row.
  const staleEntries = [];
  for (const spec of BASELINES) {
    let json;
    try { json = readJson(path.join(root, spec.file)); } catch { continue; }
    if (!json || !json.files) continue;
    for (const file of Object.keys(json.files)) {
      // Not every key is a path: the font-contract baseline also records
      // DESIGN TOKENS (`(token --font-xs)`), which have no file to exist. Only
      // a key that looks like a source path can be stale.
      if (!/\.[a-z]+$/i.test(file)) continue;
      if (!fs.existsSync(path.join(root, file))) staleEntries.push(`${path.basename(spec.file)}: ${file}`);
    }
  }
  if (staleEntries.length > 0) {
    warnings.push(
      `${staleEntries.length} baseline entr(ies) name a file the tree no longer has, so their class counts stay inflated `
      + `until the owning audit is re-recorded with --update: ${staleEntries.slice(0, 8).join('; ')}`
      + (staleEntries.length > 8 ? ` (+${staleEntries.length - 8} more)` : '')
    );
  }

  // The finding this script exists to state: how much of the debt the declared
  // authorities CANNOT place on a plugin. Not an error — an unattributed debt
  // is a real, reportable state (and §5.2 has a row for it) — but it must be
  // visible in the summary, never folded into a plugin's total.
  if (stats.unattributedC7 > stats.attributedC7) {
    warnings.push(
      `${stats.unattributedC7} of ${stats.unattributedC7 + stats.attributedC7} C7 findings sit in ${stats.unattributedFiles} files `
      + `no declared authority attributes to a plugin — they belong to the ${SHARED} row, not to any plugin's stage`
    );
  }

  return {
    rows,
    unattributed: Object.fromEntries(unattributed),
    errors,
    warnings,
    stats,
    pluginIds: plugins.map((p) => p.id),
  };
}

/**
 * Every class's findings must be accounted for exactly once: what landed on a
 * plugin plus what landed in the residue row must equal the sum of that
 * baseline's own files map. A dropped file (a loader that stopped matching) and
 * a double-counted one (a file claimed by two owners) both break this, and
 * neither is visible in any single column.
 *
 * Exported so a test can drive it with a doctored ledger — the invariant cannot
 * be broken from outside the function, so a mutation test is the only honest way
 * to show it can fail.
 *
 * @param {Map<string, number>} classTotals classKey → the baseline's own sum
 * @returns {string[]} findings; empty = every finding has exactly one home
 */
export function classReconciliation({ classTotals, rows, unattributed }) {
  const findings = [];
  for (const [classKey, total] of classTotals) {
    const onPlugins = rows.reduce((a, r) => a + (r.classes[classKey] || 0), 0);
    const shared = unattributed[classKey] ? unattributed[classKey].findings : 0;
    if (onPlugins + shared !== total) {
      const spec = BASELINES.find((b) => b.key === classKey);
      findings.push(
        `${classKey}: the ledger accounts for ${onPlugins + shared} finding(s) but ${spec ? path.basename(spec.file) : 'the baseline'} `
        + `holds ${total} — a file was dropped or counted twice by the owner resolution.`
      );
    }
  }
  return findings;
}

/** The §5.2 markdown rows, for `--emit` and for pasting into the audit. */
export function renderLedger({ rows, unattributed, stats }) {
  const lines = [];
  lines.push('| Owner | C7 attr-escaping (exact) | C11 font-contract (files owned) |');
  lines.push('|---|---|---|');
  for (const r of rows) {
    const fams = r.c11FamilyFiles.map((f) => path.basename(f)).sort();
    const btns = [...new Set(r.c11ButtonFiles.map((f) => path.basename(f)))].sort();
    const c11 = `${r.c11Families} unshipped-family + ${new Set(r.c11ButtonFiles).size} button files`
      + (fams.length ? ` (${fams.join(', ')})` : '');
    lines.push(`| \`${r.pluginId}\` | **${r.c7}** | ${c11} |`);
  }
  const shared = unattributed['attr-escaping'];
  if (shared) {
    lines.push(`| \`${SHARED}\` | **${shared.findings}** | ${stats.unattributedFiles} baseline file(s) no authority claims |`);
  }
  return lines.join('\n');
}

/**
 * Compare the audit's §5.2 C7 column against the derived ledger.
 *
 * This is what makes the table self-updating rather than self-asserting: the
 * numbers in the document are checked against the authorities on every run, so
 * paying down debt (or gaining a panel authority) surfaces as a FAILING number
 * somebody has to update, instead of a table that quietly stops being true.
 * Rows whose cell is not a number (`—`, or a row naming several plugins that
 * own nothing) are skipped; a row naming an owner the fixture does not declare
 * is reported, because that is a plugin id that does not exist.
 *
 * @returns {string[]} findings; empty = the document agrees with the ledger
 */
export function auditDocLedger(result, docSource) {
  const findings = [];
  const start = docSource.indexOf('### 5.2');
  if (start === -1) return ['docs/AUDIT_SEPT_2026.md: no §5.2 section found — the ledger this script derives has no home'];
  const rest = docSource.slice(start + 6);
  const end = rest.search(/\n#{2,3} /);
  const section = end === -1 ? rest : rest.slice(0, end);

  const derived = new Map(result.rows.map((r) => [r.pluginId, r.c7]));
  const sharedDerived = result.unattributed['attr-escaping'] ? result.unattributed['attr-escaping'].findings : 0;
  const pluginIds = new Set(result.pluginIds || []);
  let seenShared = false;
  let compared = 0;

  for (const line of section.split('\n')) {
    const m = line.match(/^\|\s*`?([^|`]+?)`?\s*\|\s*\*\*(\d+)\*\*\s*\|/);
    if (!m) continue;
    const label = m[1].trim().replace(/^`|`$/g, '');
    if (label === SHARED) {
      seenShared = true;
      compared += 1;
      if (Number(m[2]) !== sharedDerived) {
        findings.push(`§5.2 lists \`${SHARED}\` with **${m[2]}** C7 findings; the declared authorities place ${sharedDerived} there`);
      }
      continue;
    }
    if (label.includes(',')) continue;            // a row naming several plugins, no number
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(label)) continue; // prose, not an owner
    compared += 1;
    if (pluginIds.size && !pluginIds.has(label)) {
      findings.push(`§5.2 has a ledger row for '${label}', which is not a plugin id in fixtures/plugin-surfaces.json5`);
      continue;
    }
    const want = derived.get(label) || 0;
    if (Number(m[2]) !== want) {
      findings.push(`§5.2 attributes **${m[2]}** C7 findings to '${label}'; the declared authorities attribute ${want}`);
    }
  }

  if (!seenShared) {
    findings.push(`§5.2 has no \`${SHARED}\` row — ${sharedDerived} findings belong to no plugin, and hiding them inside a plugin's total is what makes this table rot`);
  }
  if (compared < 10) {
    findings.push(`§5.2 yielded only ${compared} comparable C7 cell(s) — the table's shape changed and this check is no longer reading it`);
  }
  return findings;
}

/**
 * The §20.2 file-level C7 map, derived the same way. Emitted rather than
 * hand-written for the reason the note under that table already gives: a
 * filename-keyed rule silently moves findings between owners.
 */
export function renderFileMap({ rows, unattributed }) {
  const lines = [];
  lines.push('| Owner | findings | files |');
  lines.push('|---|---|---|');
  const fmt = (map) => [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([f, n]) => `\`${path.basename(f)}\` ${n}`)
    .join(', ');
  for (const r of rows) {
    if (!r.c7 || !r.c7Files || r.c7Files.size === 0) continue;
    lines.push(`| \`${r.pluginId}\` | ${r.c7} | ${fmt(r.c7Files)} |`);
  }
  const shared = unattributed['attr-escaping'];
  if (shared && shared.files.length) {
    // The shared residue is listed from the same read, so a file nobody claims
    // is visible rather than folded into whichever plugin it resembles.
    const byFile = new Map();
    const counts = shared.countsByFile;
    if (counts) for (const [f, n] of counts) byFile.set(f, n);
    lines.push(`| *(no declared owner)* | ${shared.findings} | ${byFile.size ? fmt(byFile) : shared.files.join(', ')} |`);
  }
  return lines.join('\n');
}

function main() {
  const args = process.argv.slice(2);
  const result = auditPluginDebt();
  // The document IS the deliverable this script exists for (§5.2), so the doc
  // check is on by default and `--no-doc` is the explicit opt-out for a run
  // that only wants the numbers.
  if (!args.includes('--no-doc')) {
    try {
      const doc = fs.readFileSync(path.join(PROJECT_ROOT, 'docs', 'AUDIT_SEPT_2026.md'), 'utf8');
      for (const finding of auditDocLedger(result, doc)) result.errors.push(finding);
    } catch (e) {
      result.errors.push(`docs/AUDIT_SEPT_2026.md unreadable: ${e.message} — §5.2 cannot be verified against the ledger`);
    }
  }
  for (const w of result.warnings) console.log(`  ⚠ ${w}`);
  // The emit modes exist to REGENERATE the document's tables, so they report
  // rather than gate: a table that disagrees with the ledger is exactly when
  // `--emit` is what you want.
  const emitMode = args.some((a) => a === '--emit' || a === '--emit-files' || a === '--json');
  if (result.errors.length > 0 && !emitMode) {
    console.error(`[audit:plugin-debt] FAIL — ${result.errors.length} violation(s)`);
    for (const e of result.errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  if (emitMode && result.errors.length > 0) {
    console.error(`  ⚠ ${result.errors.length} finding(s) suppressed in emit mode — they are what you are about to paste`);
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify({ stats: result.stats, rows: result.rows, unattributed: result.unattributed }, null, 2));
    return;
  }
  if (args.includes('--emit-files')) {
    console.log(renderFileMap(result));
    return;
  }
  if (args.includes('--emit')) {
    console.log(renderLedger(result));
    return;
  }
  console.log(renderLedger(result));
  console.log(
    `[audit:plugin-debt] OK — ${result.stats.baselines} baseline(s), ${result.stats.baselineFiles} file(s), `
    + `${result.stats.ownerPlugins} plugin(s) own ${result.stats.attributedFiles} of them `
    + `(C7: ${result.stats.attributedC7} attributable / ${result.stats.unattributedC7} unattributed; ${result.stats.metaRecords} meta record(s) parsed)`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
