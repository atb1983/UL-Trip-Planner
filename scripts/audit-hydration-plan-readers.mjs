#!/usr/bin/env node
/**
 * scripts/audit-hydration-plan-readers.mjs
 * ---------------------------------------------------------------------------
 * Blocking tripwire for the TRIP PLAN boundary.
 *
 * `src/services/HydrationScenario.mjs` → `tripPlanResult(draft)` is the one
 * answer to "what does this trip's plan state?": the frozen plan a started trip
 * recommends, else the engine on the trip draft. Every surface that quotes
 * water / food / tabs / resupply must ask it (or its bridge member of the same
 * name), not decide the precedence for itself.
 *
 * Why this is a gate and not a style note: the surfaces all used to call
 * `calculate(tripDraftScenario(draft))` (or `readTripDraftScenario()`), and they
 * did not agree with each other. One read 1.1 L where the planner read 0.4 L for
 * the same 10 km day out — two temperature resolutions of one draft — and the
 * Active Trip's chips, the dialer, the radar and the journal prefill ignored the
 * frozen plan a started trip recommends. The doc
 * (`docs/01-architecture/HYDRATION_NUTRITION_ENGINE.md` §9) lists the readers;
 * this gate is what keeps that table true.
 *
 * What counts as a recomputation:
 *
 *   calculate(tripDraftScenario(x))        ✗ the plan is tripPlanResult's
 *   calculateScenario(readTripDraftScenario())  ✗
 *   calculateScenario(dashboardScenario(x))     ✓ (a different question: the
 *                                                dashboard SIMULATOR, which is
 *                                                deliberately not the trip's)
 *
 * Two rules:
 *
 *   1. HARD: a production file that recomputes and never mentions
 *      `tripPlanResult` is a violation, with no baseline to hide behind. That is
 *      a reader that never asked the plan's own function.
 *   2. GROWTH: a file that DOES ask `tripPlanResult` may keep its guarded
 *      fallback (`typeof hsc.tripPlanResult === 'function' ? … : calculate(…)`),
 *      because a partial boot / an old stub bridge has to degrade somewhere. The
 *      per-file count is baselined and the gate fails when a surface gains
 *      another copy — the repo convention for paying a boundary down without
 *      freezing it (mirrors scripts/coordinate-pair-ownership-baseline.json).
 *
 * Anti-no-op: a sweep that finds nothing at all, or an owner that no longer
 * defines `tripPlanResult`, FAILS. A detector that silently stopped matching is
 * indistinguishable from a clean tree, and that is how a gate becomes decoration.
 *
 * Mode:
 *   default    inventory, then the gate (hard + growth). This is what CI runs.
 *   --gate     identical to the default; kept so the script reads like its
 *              siblings in check:gates.
 *   --update   re-record the baseline after a deliberate migration.
 *   --json     machine-readable findings (used by the self-test).
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, 'scripts', 'hydration-plan-readers-baseline.json');

/** The one file allowed to recompute: it implements the answer. */
export const OWNER = 'src/services/HydrationScenario.mjs';
/** …and the one function that IS the answer. */
export const OWNER_SYMBOL = 'tripPlanResult';

/**
 * The planner's stepped amounts (`td_hnp_plan_adjust`): ONE writer and ONE reader.
 *
 * The key holds the four figures the user stepped in the planner. It used to be
 * read by surfaces directly — the hydration card had its own reader and the pack
 * only saw the value through the planner panel's in-memory bridge — so a step
 * moved the card and not the pack (user report 2026-11-22: card "1,1 L", pack
 * "Water Carry 4.4L"). It is part of the plan answer now (`tripPlanResult`
 * applies it), which means a surface must NOT open the key itself: it asks the
 * plan. The planner stays because it is the WRITER.
 */
export const PLAN_ADJUST_KEY_LITERAL = 'td_hnp_plan_adjust';
export const PLAN_ADJUST_ALLOWED = new Set([
  OWNER,
  'src/panels/HydrationAndNutritionTrackerPanel.mjs',
]);
const PLAN_ADJUST = new RegExp(PLAN_ADJUST_KEY_LITERAL);

/**
 * A teardown list NAMES a storage key without reading it.
 *
 * ActiveTripView keeps an array of keys the end of a trip must clear, and
 * `td_hnp_plan_adjust` is one of them — the plan it started with, the amounts
 * stepped during it and the simulator patch are facts about the trip that is
 * ending, so a fresh trip must not inherit them. Matching that list entry as a
 * "reader" failed the gate on a file that never opens the key, which is the
 * shape of a gate people learn to ignore.
 *
 * So membership in a key list is masked out before the read check: the literal
 * is only counted when it is NOT a bare element of an array literal (preceded
 * by `[` or `,` and followed by `,` or `]`). Every real access — `getItem`,
 * `setItem`, `removeItem`, or a helper called with the key — has a `(` before
 * it, and stays a finding. Blanked to the same length so reported line numbers
 * survive.
 */
export function maskKeyListEntries(src) {
  const re = /([\[,]\s*)(['"])td_hnp_plan_adjust\2(\s*[,\]])/g;
  return src.replace(re, (m, pre, q, post) => pre + q + '_'.repeat(PLAN_ADJUST_KEY_LITERAL.length) + q + post);
}

const SCAN_ROOTS = ['src', 'js', 'Utils', 'server'];
const SKIP_DIRS = new Set([
  'node_modules', 'public', 'vendor', '.git', '.freebuff', '.kilo',
  'dist', 'build', 'coverage', '.next',
]);

/**
 * `calculate(tripDraftScenario(…)` / `calculateScenario(readTripDraftScenario(…)`,
 * with any receiver (`hsc.`, `calc.`, none) and whitespace/newlines between the
 * calls. `dashboardScenario` is deliberately NOT here: the simulator's scenario
 * is a different question, and a reader that answers it is not restating the
 * trip's plan.
 */
const RECOMPUTE = /(?:calculate|calculateScenario)\s*\(\s*(?:[A-Za-z_$][\w$]*\.)?(?:tripDraftScenario|readTripDraftScenario)\s*\(/g;

/**
 * The ROW derivation: `deriveHydrationRows(result, t)` turns a scenario result
 * into the Water Carry / Electrolyte / Pet rows every surface lists.
 *
 * Two surfaces feeding it two different results is the same bug one level up —
 * a card stating 1.1 L beside a pack row of 4.4 L for one trip (user report
 * 2026-11-22), because the pack resolved its own result instead of asking
 * `tripPlanResult()`. So a production file that derives these rows must also ask
 * the plan's own function: a row list is never a place to decide the plan.
 */
const ROW_DERIVATION = /\bderiveHydrationRows\s*\(/g;

/**
 * The SANDBOX boundary — the failure that put 4.4 L into a trip (user
 * instruction 2026-11-22: never carry the dashboard hydration simulation data
 * into the active trip).
 *
 *   calculate(dashboardScenario(x))         ✗ building the sandbox's plan here
 *   calculateScenario(dashboardScenario(x)) ✗
 *   sandboxPlanResult(draft)                ✓ the ONE home, which refuses while
 *                                             a trip runs and marks what it
 *                                             returns so a freeze refuses it
 *
 * The old expression was considered legitimate by this gate ("a different
 * question") and it was — on a dashboard. Copied into the Gear Pack and the
 * planner's confirm, both of which also run inside a trip, it became the
 * simulator's plan stated as the trip's. A surface that wants the simulated
 * answer now asks the resolver, which knows whether a trip is running; the
 * sandbox is not something a reader may assemble.
 */
const SANDBOX_BUILD = /(?:calculate|calculateScenario)\s*\(\s*(?:[A-Za-z_$][\w$]*\.)?dashboardScenario\s*\(/g;
const SANDBOX_CALL = /\bsandboxPlanResult\s*\(/g;
/** …and the one function that IS the sandbox answer. */
export const SANDBOX_SYMBOL = 'sandboxPlanResult';
export const SANDBOX_SCENARIO_SYMBOL = 'sandboxScenario';
export const TRIP_RUNNING_SYMBOL = 'tripRunning';

const isTestFile = (rel) => /\.tests\.[cm]?js$/.test(rel) || /(^|\/)tests?\//.test(rel);

/**
 * Blank out comments but PRESERVE every newline, so a reported line number is
 * the line the reader is actually on. Strings are kept: they are the argument
 * values, and a call spelled inside a string still describes what the file does.
 */
export function maskComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let state = 'code';
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (state === 'code') {
      if (c === '/' && d === '/') { state = 'line'; out += '  '; i += 2; continue; }
      if (c === '/' && d === '*') { state = 'block'; out += '  '; i += 2; continue; }
      if (c === '"' || c === "'" || c === '`') { state = c; out += c; i++; continue; }
      out += c; i++; continue;
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += c; } else out += ' ';
      i++; continue;
    }
    if (state === 'block') {
      if (c === '*' && d === '/') { state = 'code'; out += '  '; i += 2; continue; }
      out += (c === '\n' ? '\n' : ' ');
      i++; continue;
    }
    if (c === '\\') { out += c + (src[i + 1] || ''); i += 2; continue; }
    if (c === state) { state = 'code'; out += c; i++; continue; }
    // A stray quote — or a regex literal holding one — must not swallow the rest
    // of the file: a single- or double-quoted string cannot span a line, so a
    // newline inside one means the state machine lost sync.
    if (c === '\n' && state !== '`') { state = 'code'; out += c; i++; continue; }
    out += c; i++; continue;
  }
  return out;
}

function lineOf(src, index) {
  let line = 1;
  for (let i = 0; i < index && i < src.length; i++) if (src[i] === '\n') line++;
  return line;
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const abs = join(dir, name);
    let st;
    try { st = statSync(abs); } catch (_) { continue; }
    if (st.isDirectory()) walk(abs, out);
    else if (/\.(mjs|js|html)$/.test(name)) out.push(abs);
  }
  return out;
}

/**
 * Per-file inventory. `mentionsPlan` is whether the file asks the plan's own
 * function at all — the difference between a guarded fallback and a surface that
 * never adopted the boundary.
 */
export function collectPlanReads(root = ROOT) {
  const files = [];
  for (const r of SCAN_ROOTS) walk(join(root, r), files);
  const findings = {};
  for (const abs of files) {
    const rel = relative(root, abs).split('\\').join('/');
    let src;
    try { src = readFileSync(abs, 'utf8'); } catch (_) { continue; }
    const masked = maskComments(src);
    RECOMPUTE.lastIndex = 0;
    const occurrences = [];
    let m;
    while ((m = RECOMPUTE.exec(masked)) !== null) {
      occurrences.push({ line: lineOf(masked, m.index), call: m[0].replace(/\s+/g, ' ') });
      if (occurrences.length > 200) break;
    }
    ROW_DERIVATION.lastIndex = 0;
    const rowLines = [];
    while ((m = ROW_DERIVATION.exec(masked)) !== null) {
      rowLines.push(lineOf(masked, m.index));
      if (rowLines.length > 50) break;
    }
    SANDBOX_BUILD.lastIndex = 0;
    const sandboxLines = [];
    while ((m = SANDBOX_BUILD.exec(masked)) !== null) {
      sandboxLines.push(lineOf(masked, m.index));
      if (sandboxLines.length > 50) break;
    }
    SANDBOX_CALL.lastIndex = 0;
    let sandboxCalls = 0;
    while ((m = SANDBOX_CALL.exec(masked)) !== null) sandboxCalls++;
    // The stepped-amount key is tracked even in a file with no recomputation:
    // reading it is its own way to state a plan figure, and one copy of it in a
    // surface is exactly the divergence this gate exists to stop. A key named in
    // a teardown LIST is not a read (see `maskKeyListEntries`).
    const adjustKey = PLAN_ADJUST.test(maskKeyListEntries(masked));
    if (!occurrences.length && !rowLines.length && !adjustKey && !sandboxLines.length && !sandboxCalls) continue;
    findings[rel] = {
      owner: rel === OWNER,
      test: isTestFile(rel),
      count: occurrences.length,
      occurrences,
      rowCalls: rowLines.length,
      rowLines,
      adjustKey,
      sandboxBuilds: sandboxLines.length,
      sandboxLines,
      sandboxCalls,
      mentionsPlan: new RegExp(`\\b${OWNER_SYMBOL}\\b`).test(masked),
    };
  }
  return findings;
}

/**
 * Hard rule: the stepped-amount key has ONE reader, and it is the plan answer.
 * A surface that opens it states a figure the pack / card / dialer never see
 * through the plan — the exact shape of the 1,1 L vs 4.4 L report.
 */
export function adjustKeyFindings(findings) {
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (PLAN_ADJUST_ALLOWED.has(rel)) continue;
    if (!findings[rel].adjustKey) continue;
    out.push({ file: rel });
  }
  return out;
}

function productionOnly(findings) {
  return Object.fromEntries(Object.entries(findings).filter(([, v]) => !v.test));
}

/**
 * Hard rule: a production reader that recomputes and never mentions
 * `tripPlanResult`. No baseline applies — this is a surface that never asked.
 */
export function unguardedFindings(findings) {
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    const f = findings[rel];
    if (!f.count) continue;
    if (f.mentionsPlan) continue;
    out.push({ file: rel, count: f.count, occurrences: f.occurrences });
  }
  return out;
}

/** Growth rule: a baselined reader gained another recomputation. */
export function runGrowthGate(findings, baseline) {
  const known = (baseline && baseline.files) || {};
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    if (!findings[rel].count) continue;
    const was = known[rel];
    if (was === undefined) {
      out.push({ file: rel, reason: 'not in the baseline', count: findings[rel].count, was: 0 });
      continue;
    }
    if (findings[rel].count > was) {
      out.push({ file: rel, reason: 'a known reader gained another recomputation', count: findings[rel].count, was });
    }
  }
  return out;
}

/**
 * Hard rule: a production file that derives the PLAN'S ROWS must ask the plan's
 * own function. `deriveHydrationRows(result)` states Water Carry / Electrolyte /
 * Pet amounts, so a surface that resolves `result` privately is stating a second
 * plan — that is exactly how the pack came to draw 4.4 L beside a card's 1.1 L.
 */
export function rowInputFindings(findings) {
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    const f = findings[rel];
    if (!f.rowCalls) continue;
    if (f.mentionsPlan) continue;
    out.push({ file: rel, count: f.rowCalls, lines: f.rowLines });
  }
  return out;
}

/**
 * Hard rule: a production file that builds the sandbox plan itself. No baseline
 * applies — the resolver is a function call, not a migration to pay down.
 */
export function sandboxBuildFindings(findings) {
  const out = [];
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    const f = findings[rel];
    if (!f.sandboxBuilds) continue;
    out.push({ file: rel, count: f.sandboxBuilds, lines: f.sandboxLines });
  }
  return out;
}

/** Production files that ask the sandbox resolver (the anti-no-op for the rule). */
export function sandboxCallers(findings) {
  return Object.keys(productionOnly(findings)).sort().filter((rel) => rel !== OWNER && findings[rel].sandboxCalls > 0);
}

/**
 * The sandbox owner must: know whether a trip runs, refuse to answer for one,
 * and MARK what it answers so a freeze refuses it too.
 */
export function sandboxOwnerViolations(ownerSrc) {
  if (ownerSrc == null) return [{ file: OWNER, reason: 'the owner is missing' }];
  const out = [];
  for (const sym of [TRIP_RUNNING_SYMBOL, SANDBOX_SCENARIO_SYMBOL, SANDBOX_SYMBOL]) {
    if (!new RegExp(`function\\s+${sym}\\s*\\(`).test(ownerSrc)) {
      out.push({ file: OWNER, reason: `the owner no longer defines ${sym}()` });
    } else if (!new RegExp(`export\\s*\\{[^}]*\\b${sym}\\b`).test(ownerSrc)) {
      out.push({ file: OWNER, reason: `${sym}() is defined but not exported` });
    }
  }
  if (!/result\._sandbox\s*===\s*true/.test(ownerSrc)) {
    out.push({ file: OWNER, reason: 'freezeTripResult no longer refuses a sandbox-marked result' });
  }
  return out;
}

/** The owner must still define the one answer. */
export function ownerViolations(ownerSrc) {
  if (ownerSrc == null) return [{ file: OWNER, reason: 'the owner is missing' }];
  if (!new RegExp(`function\\s+${OWNER_SYMBOL}\\s*\\(`).test(ownerSrc)) {
    return [{ file: OWNER, reason: `the owner no longer defines ${OWNER_SYMBOL}()` }];
  }
  if (!new RegExp(`export\\s*\\{[^}]*\\b${OWNER_SYMBOL}\\b`).test(ownerSrc)) {
    return [{ file: OWNER, reason: `${OWNER_SYMBOL}() is defined but not exported` }];
  }
  return [];
}

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { version: 1, files: {} };
  try { return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return { version: 1, files: {} }; }
}

function writeBaseline(findings) {
  const files = {};
  for (const rel of Object.keys(productionOnly(findings)).sort()) {
    if (rel === OWNER) continue;
    files[rel] = findings[rel].count;
  }
  writeFileSync(BASELINE_PATH, JSON.stringify({
    version: 1,
    updated: new Date().toISOString(),
    owner: OWNER,
    ownerSymbol: OWNER_SYMBOL,
    note: 'Known guarded fallbacks around the trip-plan boundary. A surface that recomputes'
        + ' `calculate(tripDraftScenario(…))` must also ask `tripPlanResult`; the count here is'
        + ' the one it holds. Regenerate with'
        + ' `node scripts/audit-hydration-plan-readers.mjs --update` after a deliberate change.'
        + ' The hard rule fails any production file that recomputes and never mentions'
        + ' tripPlanResult — that is not a fallback, it is a reader that never asked.',
    files,
  }, null, 2) + '\n');
  return files;
}

function main() {
  const argv = process.argv.slice(2);
  const findings = collectPlanReads(ROOT);
  let ownerSrc = null;
  try { ownerSrc = readFileSync(join(ROOT, OWNER), 'utf8'); } catch (_) { /* reported below */ }

  if (argv.includes('--json')) {
    console.log(JSON.stringify({
      owner: OWNER,
      findings,
      unguarded: unguardedFindings(findings),
      rowInputs: rowInputFindings(findings),
      adjustKeyReaders: adjustKeyFindings(findings),
      sandboxBuilds: sandboxBuildFindings(findings),
      sandboxCallers: sandboxCallers(findings),
      ownerViolations: ownerViolations(ownerSrc),
      sandboxOwnerViolations: sandboxOwnerViolations(ownerSrc),
    }, null, 2));
    return;
  }

  if (argv.includes('--update')) {
    const files = writeBaseline(findings);
    const n = Object.values(files).reduce((s, v) => s + v, 0);
    console.log(`[audit-hydration-plan-readers] baseline recorded — ${Object.keys(files).length} file(s), ${n} guarded recomputation(s)`);
    process.exit(0);
  }

  const prod = productionOnly(findings);
  const total = Object.values(prod).reduce((s, v) => s + v.count, 0);
  const owner = findings[OWNER];
  const tests = Object.entries(findings).filter(([, v]) => v.test);
  console.log(`[audit-hydration-plan-readers] owner: ${OWNER} → ${OWNER_SYMBOL}(draft)`);
  console.log(`[audit-hydration-plan-readers] ${total} production recomputation(s) in ${Object.keys(prod).length} file(s)`
    + ` — owner ${owner ? owner.count : 0}, readers ${total - (owner ? owner.count : 0)}`
    + ` (${tests.length} test file(s) reported, not gated)`);
  for (const rel of Object.keys(prod).sort()) {
    if (!prod[rel].count) continue;
    console.log(`  - ${rel}: ${prod[rel].count}${prod[rel].mentionsPlan ? '' : '  [NO tripPlanResult]'}`);
  }
  const rowFiles = Object.entries(prod).filter(([, v]) => v.rowCalls);
  console.log(`[audit-hydration-plan-readers] ${rowFiles.length} production file(s) derive plan rows`
    + ` in ${rowFiles.reduce((s, [, v]) => s + v.rowCalls, 0)} call(s)`);

  const ownerBad = ownerViolations(ownerSrc);
  if (ownerBad.length) {
    for (const v of ownerBad) console.error(`  ✗ ${v.file}: ${v.reason}`);
    console.error('✗ audit-hydration-plan-readers: the one plan answer is gone.');
    process.exit(1);
  }
  const sandboxOwnerBad = sandboxOwnerViolations(ownerSrc);
  if (sandboxOwnerBad.length) {
    for (const v of sandboxOwnerBad) console.error(`  ✗ ${v.file}: ${v.reason}`);
    console.error('✗ audit-hydration-plan-readers: the sandbox boundary is gone.');
    process.exit(1);
  }
  if (total === 0) {
    console.error('✗ audit-hydration-plan-readers: the sweep found no recomputation at all.');
    console.error('  The reader shapes moved or the detector broke; both make this gate meaningless.');
    process.exit(1);
  }

  const unguarded = unguardedFindings(findings);
  const growth = runGrowthGate(findings, readBaseline());
  if (unguarded.length) {
    console.error('');
    console.error(`✗ audit-hydration-plan-readers: ${unguarded.length} file(s) recompute the trip plan and never ask ${OWNER_SYMBOL}():`);
    for (const v of unguarded) console.error(`  - ${v.file}: ${v.count} call(s), first at line ${v.occurrences[0].line}`);
    console.error(`  Ask HydrationScenarioCalculator.${OWNER_SYMBOL}(draft): the frozen plan a started`);
    console.error('  trip recommends, else the engine on the trip draft.');
    process.exit(1);
  }
  if (growth.length) {
    console.error('');
    console.error(`✗ audit-hydration-plan-readers: ${growth.length} NEW recomputation(s) since the baseline:`);
    for (const v of growth) console.error(`  - ${v.file} — ${v.reason} (${v.count}, baseline ${v.was})`);
    console.error(`  Call ${OWNER_SYMBOL}() instead of re-deciding the plan, or --update only after a deliberate decision.`);
    process.exit(1);
  }
  // Anti-no-op for the row rule: if NO file derives rows, the detector is dead.
  const rowCallers = Object.values(findings).reduce((s, v) => s + (v.rowCalls || 0), 0);
  if (!rowCallers) {
    console.error('✗ audit-hydration-plan-readers: no deriveHydrationRows() call found anywhere.');
    console.error('  The row detector stopped matching, which makes its rule meaningless.');
    process.exit(1);
  }
  const rowBad = rowInputFindings(findings);
  if (rowBad.length) {
    console.error('');
    console.error(`✗ audit-hydration-plan-readers: ${rowBad.length} file(s) derive the plan's rows from their own input:`);
    for (const v of rowBad) console.error(`  - ${v.file}: ${v.count} call(s), first at line ${v.lines[0]}`);
    console.error(`  Derive them from HydrationScenarioCalculator.${OWNER_SYMBOL}(): two surfaces`);
    console.error('  computing the plan separately is how the pack and the card disagree on litres.');
    process.exit(1);
  }
  // The stepped-amount key's owner must still READ it (an owner that stopped
  // reading it would make the rule above about nothing), and no other surface
  // may.
  if (!findings[OWNER] || !findings[OWNER].adjustKey) {
    console.error(`✗ audit-hydration-plan-readers: ${OWNER} no longer reads ${PLAN_ADJUST_KEY_LITERAL}.`);
    console.error('  The stepped amounts belong in the plan answer; a key nothing reads is a lost figure.');
    process.exit(1);
  }
  const adjustBad = adjustKeyFindings(findings);
  if (adjustBad.length) {
    console.error('');
    console.error(`✗ audit-hydration-plan-readers: ${adjustBad.length} file(s) read ${PLAN_ADJUST_KEY_LITERAL} themselves:`);
    for (const v of adjustBad) console.error(`  - ${v.file}`);
    console.error(`  Ask ${OWNER_SYMBOL}(): it applies the user's stepped amounts, so every surface`);
    console.error('  states one figure instead of the card and the pack each reading half of it.');
    process.exit(1);
  }
  // The sandbox rule: one resolver, no private copies — and the resolver is
  // actually asked by something (a rule about a function nobody calls is a
  // comment with a process exit).
  const sandboxBad = sandboxBuildFindings(findings);
  if (sandboxBad.length) {
    console.error('');
    console.error(`✗ audit-hydration-plan-readers: ${sandboxBad.length} file(s) build a plan from the dashboard scenario themselves:`);
    for (const v of sandboxBad) console.error(`  - ${v.file}: ${v.count} call(s), first at line ${v.lines[0]}`);
    console.error(`  Ask HydrationScenarioCalculator.${SANDBOX_SYMBOL}(draft): it refuses while a trip runs,`);
    console.error('  so the simulator can never be carried into the active trip.');
    process.exit(1);
  }
  if (!sandboxCallers(findings).length) {
    console.error(`✗ audit-hydration-plan-readers: no production surface calls ${SANDBOX_SYMBOL}();`);
    console.error('  either the sandbox lost its one home or the detector stopped matching.');
    process.exit(1);
  }
  console.log('✓ audit-hydration-plan-readers: every reader asks tripPlanResult (baseline holds),'
    + ' and the sandbox has one home');
  process.exit(0);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
