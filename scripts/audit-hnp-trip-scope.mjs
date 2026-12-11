#!/usr/bin/env node
/**
 * scripts/audit-hnp-trip-scope.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate for the HYDRATION & NUTRITION boundary: what this plugin states
 * about a trip must come from THAT trip.
 *
 * The plugin keeps four kinds of state — the plan the trip started with, the
 * amounts the user stepped, the meal picks, and what was eaten — and every one
 * of them is a DOCUMENT shared by all trips on the device. A key that is read
 * without the trip's own identity in the lookup therefore answers with whatever
 * trip wrote last, which the user reads as "the planner is stuck on the
 * previous trip" (report 2026-12-11). Twice in one week that was true:
 *   - `td_hnp_frozen_plan` was proven by a deploy stamp and the trip's window,
 *     and the next trip down the same walk has the same window;
 *   - the designer's create-time fill read a plan cache scoped to one PAINT,
 *     which at create time still held the trip that was last on screen.
 *
 * So this gate checks two things, and both are things a future edit can undo
 * silently:
 *
 *   A. THE SCOPE INVARIANTS. Each one is a sentence of the contract written in
 *      code: the snapshot names its trip and is checked against it, the stepped
 *      amounts refuse the sandbox bucket, the picks bucket is the surface's, and
 *      a fresh trip still runs the plugin's resets. Removing any of them
 *      re-opens the leak, so a missing needle is a failure.
 *
 *   B. WHO TOUCHES THE SHARED DOCUMENTS. Only the seams that resolve a trip
 *      scope may open these keys. Any other production file doing a raw
 *      localStorage access is counted against a baseline and fails on GROWTH —
 *      the repository's convention for paying down a boundary without freezing
 *      it (see scripts/audit-gear-storage-ownership.mjs). `--gate` is the strict
 *      form: red until every listed file is migrated.
 *
 * Mode:
 *   default    invariants + growth gate (what `check:gates` runs)
 *   --gate     invariants + strict: ANY non-seam access fails
 *   --update   re-record the baseline (only after a deliberate migration)
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, 'scripts', 'hnp-trip-scope-baseline.json');

/**
 * The documents that answer "for WHICH trip?".
 *
 * `scope` names the seam a non-owner must use instead of the key:
 *   plan      `readPlanAdjust` / `planAdjustKey` / `frozenTripResult` /
 *             `freezeTripResult` / `tripPlanResult` (HydrationScenario)
 *   picks     `surfaceTripKey` / `mealTripKey` (mealLibraryStore)
 *   eaten     `getConsumption` / `toggleConsumption` (hnpConsumptionStore)
 *
 * The OWNERS named here are the files that define those seams and therefore may
 * hold the literal: the panel writes the stepped amounts through its own bucket
 * (`_adjustBucket`, which resolves through `planAdjustKey`), so it is an owner
 * of `td_hnp_plan_adjust` — one writer, one reader, same bucket rule.
 */
export const HNP_SCOPE_KEYS = [
  { key: 'td_hnp_frozen_plan', scope: 'plan', owners: ['src/services/HydrationScenario.mjs'] },
  { key: 'td_hnp_plan_adjust', scope: 'plan', owners: ['src/services/HydrationScenario.mjs', 'src/panels/HydrationAndNutritionTrackerPanel.mjs'] },
  { key: 'td_hnp_carry_limits', scope: 'plan', owners: ['src/services/HydrationScenario.mjs'] },
  { key: 'td_hnp_consumption_state', scope: 'eaten', owners: ['src/stores/hnpConsumptionStore.mjs'] },
  { key: 'td_hnp_consumption_at', scope: 'eaten', owners: ['src/stores/hnpConsumptionStore.mjs'] },
  { key: 'td_hnp_consumption_trip', scope: 'eaten', owners: ['src/stores/hnpConsumptionStore.mjs'] },
  { key: 'td_hnp_intake_queue', scope: 'eaten', owners: ['src/stores/hnpConsumptionStore.mjs'] },
  { key: 'td_meal_library', scope: 'picks', owners: ['src/stores/mealLibraryStore.mjs'] },
];

export const HNP_SCOPE_KEY_NAMES = HNP_SCOPE_KEYS.map((entry) => entry.key);

/**
 * A. THE SCOPE INVARIANTS.
 *
 * `why` is the leak the needle prevents, so a failure reads as a consequence
 * and not as a missing string. `count` is the number of places the needle has
 * to appear (the snapshot's identity is written by BOTH the freeze and the
 * explicit re-price).
 */
export const SCOPE_INVARIANTS = [
  {
    file: 'src/services/HydrationScenario.mjs',
    needle: '_snapshotBelongsToThisTrip(data, store)) return null;',
    why: 'a stored plan names its trip and is refused when the asking trip is another one',
  },
  {
    file: 'src/services/HydrationScenario.mjs',
    needle: 'tripId: _tripCreationTime(',
    count: 2,
    why: 'every writer of the snapshot records WHICH trip it was taken for',
  },
  {
    file: 'src/services/HydrationScenario.mjs',
    needle: 'if (!explicit && key === SANDBOX_ADJUST_BUCKET) return out;',
    why: 'a trip never reads the simulator\u2019s stepped amounts',
  },
  {
    file: 'src/services/HydrationScenario.mjs',
    needle: "'::c' + created",
    why: 'a created trip\u2019s bucket carries its creation time, so two trips cannot share one',
  },
  {
    file: 'src/services/HydrationScenario.mjs',
    needle: 'result._sandbox === true',
    why: 'a simulation is never recorded as a trip\u2019s plan',
  },
  {
    file: 'src/stores/mealLibraryStore.mjs',
    needle: 'if (isDashboardSurface()) return DASHBOARD_TRIP_KEY;',
    why: 'the dashboard\u2019s picks are filed under the sandbox bucket, never a trip\u2019s',
  },
  {
    file: 'src/stores/tripGate.mjs',
    needle: "var CREATE_RESET_IDS = ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption'",
    why: 'a fresh trip still clears the previous trip\u2019s plan, stepped amounts and intake log',
  },
];

const SCAN_ROOTS = ['src', 'js', 'server', 'Utils'];
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.kilo', 'dist', 'public',
  'scripts', 'fixtures', '.vscode', '.freebuff',
]);

function isTestFile(rel) {
  return /\.tests\.[cm]?js$/.test(rel);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(mjs|js|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1 ');
}

/** True when the line reaches storage with this key as the call's argument. */
function lineIsStorageAccess(line, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const call = new RegExp(
    'localStorage\\s*\\.\\s*(getItem|setItem|removeItem)\\s*\\(\\s*[\'"`]' + escaped + '[\'"`]',
  );
  return call.test(line);
}

/** `const K = 'td_hnp_…'` then `localStorage.getItem(K)` — the obvious bypass. */
function constRoutedKeys(lines) {
  const routed = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*['"`]([A-Za-z0-9_]+)['"`]/.exec(lines[i]);
    if (!m) continue;
    if (!HNP_SCOPE_KEY_NAMES.includes(m[2])) continue;
    const ident = m[1];
    const used = new RegExp(
      'localStorage\\s*\\.\\s*(getItem|setItem|removeItem)\\s*\\(\\s*' + ident + '\\b',
    ).test(lines.join('\n'));
    if (used && !routed.has(m[2])) routed.set(m[2], { ident, line: i + 1 });
  }
  return routed;
}

/** Per-file inventory: which scoped documents a file opens, and whether it writes. */
export function collectHnpAccess(root = ROOT) {
  const files = [];
  for (const r of SCAN_ROOTS) walk(join(root, r), files);
  const findings = {};
  for (const abs of files) {
    const rel = relative(root, abs).split('\\').join('/');
    if (isTestFile(rel)) continue;
    const ownerKeys = HNP_SCOPE_KEYS.filter((e) => e.owners.includes(rel)).map((e) => e.key);
    let src;
    try { src = readFileSync(abs, 'utf8'); } catch (_) { continue; }
    const lines = stripComments(src).split('\n');
    const routed = constRoutedKeys(lines);
    for (let i = 0; i < lines.length; i++) {
      for (const entry of HNP_SCOPE_KEYS) {
        if (ownerKeys.includes(entry.key)) continue;
        const access = lineIsStorageAccess(lines[i], entry.key);
        if (!access && !(routed.has(entry.key) && routed.get(entry.key).line === i + 1)) continue;
        const target = findings[rel] || (findings[rel] = { keys: [], writes: [], lines: [], scopes: [] });
        if (!target.keys.includes(entry.key)) target.keys.push(entry.key);
        if (!target.scopes.includes(entry.scope)) target.scopes.push(entry.scope);
        if (access && /localStorage\s*\.\s*(setItem|removeItem)\s*\(/.test(lines[i])
            && !target.writes.includes(entry.key)) target.writes.push(entry.key);
        target.lines.push({ line: i + 1, key: entry.key, writes: access });
      }
    }
  }
  return findings;
}

/** A. Every invariant must be present, the stated number of times. */
export function checkScopeInvariants(root = ROOT) {
  const failures = [];
  const byFile = {};
  for (const inv of SCOPE_INVARIANTS) {
    const abs = join(root, inv.file);
    if (!byFile[inv.file]) {
      try { byFile[inv.file] = stripComments(readFileSync(abs, 'utf8')); } catch (_) { byFile[inv.file] = null; }
    }
    const src = byFile[inv.file];
    if (src == null) {
      failures.push({ file: inv.file, why: inv.why, reason: 'file is missing' });
      continue;
    }
    const hits = src.split(inv.needle).length - 1;
    const want = Number(inv.count) || 1;
    if (hits < want) {
      failures.push({
        file: inv.file, why: inv.why,
        reason: hits === 0 ? 'the rule is gone' : `only ${hits} of ${want} writers carry it`,
      });
    }
  }
  return failures;
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { version: 1, files: {} };
  try { return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return { version: 1, files: {} }; }
}

function writeBaseline(findings) {
  const files = {};
  for (const rel of Object.keys(findings).sort()) files[rel] = [...findings[rel].keys].sort();
  writeFileSync(BASELINE_PATH, JSON.stringify({
    version: 1,
    updated: new Date().toISOString(),
    note: 'Known non-seam accesses to the trip-scoped Hydration & Nutrition documents. '
        + 'Regenerate with `node scripts/audit-hnp-trip-scope.mjs --update` after migrating one. '
        + 'The growth gate fails on any NEW file or any NEW key in a listed file.',
    files,
  }, null, 2) + '\n');
  return files;
}

/** Strict form: every non-seam production access is a violation. */
export function runStrictGate(findings) {
  return Object.keys(findings).sort().map((rel) => ({
    file: rel,
    keys: [...findings[rel].keys].sort(),
    writes: [...findings[rel].writes].sort(),
    scopes: [...findings[rel].scopes].sort(),
  }));
}

/** Growth form: only NEW files, or a listed file gaining a key, fail. */
export function runGrowthGate(findings, baseline) {
  const known = baseline.files || {};
  const violations = [];
  for (const rel of Object.keys(findings)) {
    const was = known[rel];
    if (!was) {
      violations.push({ file: rel, reason: 'new non-seam access', keys: [...findings[rel].keys].sort() });
      continue;
    }
    const added = [...findings[rel].keys].filter((k) => !was.includes(k)).sort();
    if (added.length) violations.push({ file: rel, reason: 'new key in a known offender', keys: added });
  }
  return violations.sort((a, b) => a.file.localeCompare(b.file));
}

function main() {
  const argv = process.argv.slice(2);
  const findings = collectHnpAccess(ROOT);
  const invariants = checkScopeInvariants(ROOT);

  console.log(`[audit-hnp-trip-scope] scoped documents: ${HNP_SCOPE_KEY_NAMES.length}`);
  console.log(`[audit-hnp-trip-scope] scope invariants: ${SCOPE_INVARIANTS.length} checked, ${invariants.length} missing`);

  if (argv.includes('--update')) {
    const files = writeBaseline(findings);
    const n = Object.values(files).reduce((a, v) => a + v.length, 0);
    console.log(`[audit-hnp-trip-scope] baseline recorded — ${Object.keys(files).length} file(s), ${n} key access(es)`);
    process.exit(0);
  }

  for (const v of invariants) {
    console.error(`  ✗ ${v.file}: ${v.reason} — ${v.why}`);
  }
  const strict = runStrictGate(findings);
  console.log(`[audit-hnp-trip-scope] non-seam production files: ${strict.length}`);
  for (const v of strict) {
    const w = v.writes.length ? `  WRITES: ${v.writes.join(', ')}` : '';
    console.log(`  - ${v.file}  [${v.keys.join(', ')}]  (${v.scopes.join('/')})${w}`);
  }

  if (invariants.length) {
    console.error('');
    console.error(`✗ audit-hnp-trip-scope: ${invariants.length} scope invariant(s) missing.`);
    console.error('  Each one is what keeps another trip\u2019s (or the simulator\u2019s) figures out of');
    console.error('  this trip. Restore the rule, or move it deliberately and update this gate.');
    process.exit(1);
  }

  if (argv.includes('--gate')) {
    if (strict.length) {
      console.error('');
      console.error(`✗ audit-hnp-trip-scope: ${strict.length} non-seam file(s) open the scoped documents.`);
      console.error('  Read/write through the owner seam (readPlanAdjust, frozenTripResult,');
      console.error('  surfaceTripKey, getConsumption/toggleConsumption) so one rule resolves the trip.');
      process.exit(1);
    }
    console.log('✓ audit-hnp-trip-scope: every access resolves a trip through its owner seam');
    process.exit(0);
  }

  const violations = runGrowthGate(findings, readBaseline());
  if (violations.length) {
    console.error('');
    console.error(`✗ audit-hnp-trip-scope: ${violations.length} NEW non-seam access(es) since the baseline:`);
    for (const v of violations) console.error(`  - ${v.file}: ${v.reason} — ${v.keys.join(', ')}`);
    console.error('  Use the owner seam, or --update only after a deliberate decision.');
    process.exit(1);
  }
  console.log('✓ audit-hnp-trip-scope: trip scope holds (invariants present, no new non-seam access)');
  process.exit(0);
}

const isDirectRun =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main();
}
