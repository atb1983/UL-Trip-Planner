#!/usr/bin/env node
/**
 * scripts/audit-gear-storage-ownership.mjs
 * ---------------------------------------------------------------------------
 * Blocking tripwire for the GEAR PACK storage boundary.
 *
 * `src/views/widgets/GearPackCore.mjs` is the single canonical owner of the
 * trip's gear persistence. Every read and every write of the keys below must
 * go through its exported seams (`_getPackedState`, `_getUsedState`,
 * `_getWornState`, `_readConfirmState`, `gearPackChecklistMutation`, …).
 *
 * Why this is a gate and not a style note: the pack list keys its rows by the
 * item's own name, while a raw read of the checklist map is keyed by whatever
 * string was written. Reading `map[name] === true` therefore reports a ticked
 * item as UNPACKED whenever the two differ (a decorated key such as
 * "Puffy Jacket 🧥", a case variant, punctuation). That is not a cosmetic bug:
 * it silently drops a packed item into the "nothing packed" state and flips the
 * card's warning. Two separate surfaces carried that bug before this gate
 * existed, in the same session.
 *
 * Mode:
 *   default    prints the full inventory, then the GROWTH gate: it fails only
 *              on a NEW non-owner file, or a known one that gained a key it
 *              did not already hold. This is what `check:all` runs — the repo
 *              convention for paying down a boundary without freezing it
 *              (mirrors scripts/gas-style-baseline.json).
 *   --gate     STRICT: fails on ANY non-owner access. The target state; red
 *              until the 19 known offenders are migrated.
 *   --update   re-record the baseline (only after a deliberate migration).
 *
 * The strict gate is expected to be RED today; the growth gate is what CI
 * enforces so the debt cannot grow while it is being paid down. Both numbers
 * are always printed, so "still failing" is never mistaken for "unknown".
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, 'scripts', 'gear-storage-ownership-baseline.json');

// The one file allowed to touch these keys directly. Everything else must use
// a Core seam.
const OWNER = 'src/views/widgets/GearPackCore.mjs';

/**
 * The owned key set. Derived from what GearPackCore actually reads and writes,
 * not from guesswork:
 *
 *   td_gear_checklist            the trip's packed rows
 *   td_gear_used_state           per-item "still to buy/use" flags
 *   td_gear_worn_state           per-item worn/carry role
 *   td_gear_packed_missing       the "gear confirmed" latch
 *   td_gear_pack_weight_overrides per-item weight overrides
 *   td_gear_pack_strategy        the chosen checklist strategy
 *   htfp_pack_mode               AUTO/MANUAL hydration packing
 *
 * …and the SIMULATOR's documents (the dashboard is a sandbox, not a view of the
 * running trip — Core resolves each per-surface key through
 * `gearPackStorageKey`):
 *
 *   td_gear_sim_checklist / _used_state / _worn_state / _packed_missing /
 *   _plan_rows / _pack_snapshot / _pack_mode
 *
 * `td_gear_closet` is deliberately NOT here: the closet is owned by the closet
 * layer (GearClosetPanel / appDataStore / gearClosetData), and Core only reads
 * it as a fallback. Claiming it here would make the gate wrong rather than
 * strict.
 */
export const OWNED_GEAR_KEYS = [
  'td_gear_checklist',
  'td_gear_used_state',
  'td_gear_worn_state',
  'td_gear_packed_missing',
  'td_gear_pack_weight_overrides',
  'td_gear_pack_strategy',
  'htfp_pack_mode',
  // Core-owned but previously ungated (audit G5), so a second writer could have
  // opened any of them without the gate noticing: the pack snapshot (the undo /
  // pre-apply record) and the two template keys. All three are reached only
  // through GearPackCore's consts (GP_SNAPSHOT_KEY, GP_TEMPLATE_KEY,
  // GP_TEMPLATE_AUTOLOAD_KEY) — which is the ownership this gate exists to keep.
  'td_gear_pack_snapshot',
  'td_gear_pack_template',
  'td_gear_pack_template_autoload',
  // Which checklist rows a PLAN wrote (the Hydration & Nutrition planner). An
  // unpacked plan row has no ghost entry, so without this list the gear
  // checklist could not tell it from the user's own row and offered Remove.
  // Written only by GearPackCore's mutation, cleared with the trip.
  'td_gear_plan_rows',
  // The simulator's own documents. Same keys, same owner, one surface over: the
  // dashboard is a sandbox, and packing there must never become a row in the
  // trip's pack. Gated for the same reason as their trip twins — a reader that
  // opens `td_gear_sim_checklist` directly would answer with the sandbox's
  // rows on a surface that is showing the trip's.
  'td_gear_sim_checklist',
  'td_gear_sim_used_state',
  'td_gear_sim_worn_state',
  'td_gear_sim_packed_missing',
  'td_gear_sim_plan_rows',
  'td_gear_sim_pack_snapshot',
  'td_gear_sim_pack_mode',
];

// Source roots that are feature code (mirrors the window-namespace gate).
const SCAN_ROOTS = ['src', 'js', 'server', 'Utils'];

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.kilo', 'dist', 'public',
  'scripts', 'fixtures', '.vscode', '.freebuff',
]);

// `*.tests.js` fixtures legitimately construct these keys to set up state; they
// assert on behaviour rather than being feature code. They are still reported
// separately so a test cannot quietly become the only place a key is read.
function isTestFile(rel) {
  return /\.tests\.[cm]?js$/.test(rel);
}

// `dir` is an ABSOLUTE path. (Joining ROOT onto a child's absolute path would
// double the prefix on recursion and silently scan nothing.)
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/**
 * Strip comments and string-literal noise before matching, so a key named in
 * prose (a doc comment, a migration note, an error message) is not reported as
 * an access. Block and line comments are removed; the KEY itself is matched as
 * a bare identifier or quoted literal in real code.
 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
}

/**
 * True when the line ACTUALLY reaches localStorage with this key as the
 * call's first argument:
 *
 *   localStorage.getItem('td_gear_checklist')        ✓
 *   window.localStorage.setItem("td_gear_used_state") ✓
 *   localStorage.removeItem(`td_gear_worn_state`)    ✓
 *
 * Requiring the key to be the quoted first argument is what keeps prose out:
 * a help string that merely mentions "localStorage.getItem(td_gear_worn_state)"
 * has no quoted argument, so it is not an access. A key reached through a
 * module const is caught by `declaresKeyLiteral` below instead.
 */
function lineIsStorageAccess(line, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const call = new RegExp(
    'localStorage\\s*\\.\\s*(getItem|setItem|removeItem)\\s*\\(\\s*[\'"`]' + escaped + '[\'"`]',
  );
  return call.test(line);
}

/**
 * A non-owner can defeat the call-shape matcher by holding the key in a
 * variable: `const K = 'td_gear_checklist'` then `localStorage.getItem(K)`.
 * That is the obvious bypass, so it is reported — but only when the file
 * ACTUALLY routes a storage call through such a variable, which keeps an
 * unrelated string (a label, a migration note) from being a finding.
 */
function constRoutedKeys(lines) {
  const routed = new Map(); // key -> { ident, line }
  for (let i = 0; i < lines.length; i++) {
    const m = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*['"`]([A-Za-z0-9_]+)['"`]/.exec(lines[i]);
    if (!m) continue;
    if (!OWNED_GEAR_KEYS.includes(m[2])) continue;
    const ident = m[1];
    // Does any storage call on any line pass this identifier?
    const used = new RegExp(
      'localStorage\\s*\\.\\s*(getItem|setItem|removeItem)\\s*\\(\\s*' + ident + '\\b',
    ).test(lines.join('\n'));
    if (used && !routed.has(m[2])) routed.set(m[2], { ident, line: i + 1 });
  }
  return routed;
}

/** Per-file inventory: which owned keys it touches, and whether it writes. */
export function collectGearStorageAccess(root = ROOT) {
  const files = [];
  for (const r of SCAN_ROOTS) walk(join(root, r), files);
  const findings = {};
  for (const abs of files) {
    const rel = relative(root, abs).split('\\').join('/');
    if (rel === OWNER) continue;
    let src;
    try { src = readFileSync(abs, 'utf8'); } catch (_) { continue; }
    const clean = stripComments(src);
    const lines = clean.split('\n');
    const routed = constRoutedKeys(lines);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const key of OWNED_GEAR_KEYS) {
        const access = lineIsStorageAccess(line, key);
        if (!access && !(routed.has(key) && routed.get(key).line === i + 1)) continue;
        const via = access ? 'call' : 'const';
        const entry = findings[rel] || (findings[rel] = { keys: [], writes: [], lines: [] });
        if (!entry.keys.includes(key)) entry.keys.push(key);
        if (access && /localStorage\s*\.\s*(setItem|removeItem)\s*\(/.test(line)
            && !entry.writes.includes(key)) entry.writes.push(key);
        entry.lines.push({ line: i + 1, key, writes: access, via });
      }
    }
    if (findings[rel]) findings[rel].test = isTestFile(rel);
  }
  return findings;
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { version: 1, files: {} };
  try { return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return { version: 1, files: {} }; }
}

function writeBaseline(findings) {
  const files = {};
  for (const rel of Object.keys(findings).sort()) {
    files[rel] = [...findings[rel].keys].sort();
  }
  writeFileSync(BASELINE_PATH, JSON.stringify({
    version: 1,
    updated: new Date().toISOString(),
    owner: OWNER,
    note: 'Known non-owner accesses to the gear storage keys. Regenerate with '
        + '`node scripts/audit-gear-storage-ownership.mjs --update` after migrating one. '
        + 'The growth gate fails on any NEW file or any NEW key in a listed file.',
    files,
  }, null, 2) + '\n');
  return files;
}

// Production code only. Test fixtures legitimately construct these keys to
// set up state; they assert on behaviour rather than being feature code. The
// filter lives HERE, in the gate, not in the caller, so no caller can gate (or
// silently skip) production by forgetting to split the two.
function productionOnly(findings) {
  return Object.fromEntries(Object.entries(findings).filter(([, v]) => !v.test));
}

/** Strict gate: every non-owner production access is a violation. */
export function runStrictGate(findings) {
  return Object.keys(productionOnly(findings)).sort().map((rel) => ({
    file: rel,
    keys: [...findings[rel].keys].sort(),
    writes: [...findings[rel].writes].sort(),
  }));
}

/** Growth gate: only NEW files, or a listed file gaining a key, fail. */
export function runGrowthGate(findings, baseline) {
  const known = baseline.files || {};
  const prod = productionOnly(findings);
  const violations = [];
  for (const rel of Object.keys(prod)) {
    const was = known[rel];
    if (!was) {
      violations.push({ file: rel, reason: 'new non-owner access', keys: [...prod[rel].keys].sort() });
      continue;
    }
    const added = [...prod[rel].keys].filter((k) => !was.includes(k)).sort();
    if (added.length) {
      violations.push({ file: rel, reason: 'new key in a known offender', keys: added });
    }
  }
  return violations.sort((a, b) => a.file.localeCompare(b.file));
}

function main() {
  const argv = process.argv.slice(2);
  const findings = collectGearStorageAccess(ROOT);
  const testFiles = Object.fromEntries(
    Object.entries(findings).filter(([, v]) => v.test),
  );
  const strict = runStrictGate(findings);
  const baseline = readBaseline();

  if (argv.includes('--update')) {
    const files = writeBaseline(
      Object.fromEntries(Object.entries(findings).filter(([, v]) => !v.test)),
    );
    const n = Object.values(files).reduce((a, v) => a + v.length, 0);
    console.log(`[audit-gear-storage-ownership] baseline recorded — ${Object.keys(files).length} file(s), ${n} key access(es)`);
    process.exit(0);
  }

  console.log(`[audit-gear-storage-ownership] owner: ${OWNER}`);
  console.log(`[audit-gear-storage-ownership] owned keys: ${OWNED_GEAR_KEYS.join(', ')}`);
  console.log(`[audit-gear-storage-ownership] non-owner production files: ${strict.length}`);
  for (const v of strict) {
    const w = v.writes.length ? `  WRITES: ${v.writes.join(', ')}` : '';
    console.log(`  - ${v.file}  [${v.keys.join(', ')}]${w}`);
  }
  if (Object.keys(testFiles).length) {
    console.log(`[audit-gear-storage-ownership] test fixtures touching the keys (not gated): ${Object.keys(testFiles).length}`);
  }

  if (argv.includes('--gate')) {
    if (strict.length) {
      console.error('');
      console.error(`✗ audit-gear-storage-ownership: ${strict.length} non-owner file(s) touch the gear storage keys.`);
      console.error('  Each must read/write through a GearPackCore seam (_getPackedState,');
      console.error('  _getUsedState, _getWornState, _readConfirmState,');
      console.error('  gearPackChecklistMutation, …) so one owner holds the key shape.');
      process.exit(1);
    }
    console.log('✓ audit-gear-storage-ownership: every access goes through the canonical owner');
    process.exit(0);
  }

  const violations = runGrowthGate(findings, baseline);
  if (violations.length) {
    console.error('');
    console.error(`✗ audit-gear-storage-ownership: ${violations.length} NEW non-owner access(es) since the baseline:`);
    for (const v of violations) {
      console.error(`  - ${v.file}: ${v.reason} — ${v.keys.join(', ')}`);
    }
    console.error('  Migrate to a GearPackCore seam, or --update only after a deliberate decision.');
    process.exit(1);
  }
  console.log('✓ audit-gear-storage-ownership: no new non-owner access (baseline holds)');
  process.exit(0);
}

// Direct-execution guard: run main() only when invoked as a CLI, not when
// imported by the gate tests. Same pattern as audit-window-namespace.mjs.
const isDirectRun =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main();
}
