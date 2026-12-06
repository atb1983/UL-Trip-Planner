/**
 * scripts/audit-hydration-plan-readers.tests.js
 * ---------------------------------------------------------------------------
 * Locks the behaviour of scripts/audit-hydration-plan-readers.mjs.
 *
 * The failure mode that matters is SILENT: a detector that stops matching
 * reports a clean tree, the gate goes green, and the boundary quietly erodes —
 * which is exactly how one surface came to read 1.1 L beside another's 0.4 L.
 * So these tests plant a recomputation in a throwaway tree and demand it be
 * found, plant the shapes that are NOT violations (the simulator's dashboard
 * scenario, a guarded fallback, a test fixture) and demand they be left alone,
 * and finish on the real repository, where a sweep that found nothing would
 * have to fail.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OWNER,
  OWNER_SYMBOL,
  collectPlanReads,
  maskComments,
  ownerViolations,
  sandboxBuildFindings,
  sandboxCallers,
  sandboxOwnerViolations,
  adjustKeyFindings,
  maskKeyListEntries,
  rowInputFindings,
  runGrowthGate,
  unguardedFindings,
} from './audit-hydration-plan-readers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

function scanFixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'hnp-plan-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const [rel, body] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
    return collectPlanReads(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('catches a surface that recomputes the plan and never asks tripPlanResult', () => {
  const findings = scanFixture({
    'src/views/widgets/BadWidget.mjs': [
      'function summary(draft) {',
      '  return calculateScenario(tripDraftScenario(draft));',
      '}',
    ].join('\n'),
  });
  const unguarded = unguardedFindings(findings);
  assert.equal(unguarded.length, 1, 'the unguarded recomputation is reported');
  assert.equal(unguarded[0].file, 'src/views/widgets/BadWidget.mjs');
  assert.equal(unguarded[0].occurrences[0].line, 2, 'and on the line it is written on');
});

test('accepts a guarded fallback that asks tripPlanResult first', () => {
  const findings = scanFixture({
    'src/views/widgets/GoodWidget.mjs': [
      'function summary(draft) {',
      '  var hsc = window.HydrationScenarioCalculator;',
      '  if (typeof hsc.tripPlanResult === "function") return hsc.tripPlanResult(draft);',
      '  return hsc.calculate(hsc.tripDraftScenario(draft));',
      '}',
    ].join('\n'),
  });
  assert.deepEqual(unguardedFindings(findings), [], 'a guarded fallback is not a violation');
  assert.equal(findings['src/views/widgets/GoodWidget.mjs'].mentionsPlan, true);
});

test('a surface may not build the sandbox plan itself — one resolver owns it', () => {
  // The simulator's scenario used to be "a different question" this gate left
  // alone, and that was true on a dashboard. The Gear Pack and the planner's
  // confirm run INSIDE a trip too, so the same expression put 4.4 L of simulated
  // water into a started trip (user instruction 2026-11-22). The sandbox now has
  // ONE home, and this is what keeps it that way.
  const bad = scanFixture({
    'src/views/widgets/Simulator.mjs': 'var s = calculateScenario(dashboardScenario(draft));',
  });
  const found = sandboxBuildFindings(bad);
  assert.equal(found.length, 1, 'the private sandbox build is reported');
  assert.equal(found[0].file, 'src/views/widgets/Simulator.mjs');
  assert.equal(found[0].lines[0], 1, 'and on the line it is written on');

  const good = scanFixture({
    'src/views/widgets/Simulator.mjs': 'var s = sandboxPlanResult(draft);',
  });
  assert.deepEqual(sandboxBuildFindings(good), [], 'asking the resolver passes');
  assert.deepEqual(sandboxCallers(good), ['src/views/widgets/Simulator.mjs'],
    'and the resolver is seen as asked');
});

test('the sandbox resolver must refuse, mark, and stay exported', () => {
  const ownerOk = [
    'function tripRunning(store) {}',
    'function sandboxScenario(draft) {}',
    'function sandboxPlanResult(draft) { if (result._sandbox === true) {} }',
    'export { tripRunning, sandboxScenario, sandboxPlanResult };',
  ].join('\n');
  assert.deepEqual(sandboxOwnerViolations(ownerOk), [], 'the three homes, exported');
  assert.equal(sandboxOwnerViolations('function other() {}\nexport { other };').length, 4,
    'an owner without them is a violation: three symbols plus the freeze refusal');
  assert.ok(sandboxOwnerViolations(ownerOk.replace('result._sandbox === true', 'true')).length === 1,
    'a freeze that accepts a marked result is a violation');
});

test('ignores comments: prose that names the old call is not a recomputation', () => {
  const findings = scanFixture({
    'src/views/widgets/Doc.mjs': [
      '// Reactcomputing `calculate(tripDraftScenario(...))` here was the bug.',
      '/* calculateScenario(readTripDraftScenario()) */',
      'var x = 1;',
    ].join('\n'),
  });
  assert.deepEqual(findings, {}, 'commented-out shapes are not findings');
});

test('maskComments keeps line numbers honest', () => {
  const src = '/* a\n b\n c */\nvar x = calculate(tripDraftScenario(d));';
  assert.equal(maskComments(src).split('\n').length, 4);
  const findings = scanFixture({ 'src/views/widgets/Line.mjs': src });
  assert.equal(findings['src/views/widgets/Line.mjs'].occurrences[0].line, 4);
});

test('fails a known reader that gains another recomputation', () => {
  const files = {
    'src/views/widgets/Reader.mjs': [
      'if (typeof hsc.tripPlanResult === "function") hsc.tripPlanResult(d);',
      'hsc.calculate(hsc.tripDraftScenario(d));',
      'hsc.calculate(hsc.readTripDraftScenario());',
      'hsc.calculate(hsc.tripDraftScenario(d));',
    ].join('\n'),
  };
  const findings = scanFixture(files);
  const growth = runGrowthGate(findings, { files: { 'src/views/widgets/Reader.mjs': 2 } });
  assert.equal(growth.length, 1, 'the second copy is growth');
  assert.equal(growth[0].count, 3, 'and the count is the new one');
  const held = runGrowthGate(findings, { files: { 'src/views/widgets/Reader.mjs': 3 } });
  assert.deepEqual(held, [], 'the baseline it already holds passes');
});

test('test fixtures are reported but never gated', () => {
  const findings = scanFixture({
    'src/views/widgets/Thing.tests.js': 'assert(calculate(tripDraftScenario(d)).totalWater > 0);',
  });
  assert.deepEqual(unguardedFindings(findings), [], 'a fixture is not feature code');
});

test('catches a surface that derives the plan rows from its own input', () => {
  // The row list states amounts (Water Carry, Electrolyte, Pet), so a surface
  // that resolves the RESULT privately is stating a second plan — the pack drew
  // 4.4 L beside a card's 1.1 L this way. No recomputation is needed to trip it:
  // it can feed the renderer straight from an event payload.
  const bad = scanFixture({
    'src/views/widgets/RowReader.mjs': 'var rows = deriveHydrationRows(window.lastResult);',
  });
  const found = rowInputFindings(bad);
  assert.equal(found.length, 1, 'the row reader is reported');
  assert.equal(found[0].file, 'src/views/widgets/RowReader.mjs');
  assert.equal(found[0].lines[0], 1, 'and on the line it derives on');
  assert.deepEqual(unguardedFindings(bad), [],
    'while the recompute rule stays silent — this is its own failure mode');

  const good = scanFixture({
    'src/views/widgets/RowReader.mjs': [
      'var result = tripPlanResult();',
      'var rows = deriveHydrationRows(result);',
    ].join('\n'),
  });
  assert.deepEqual(rowInputFindings(good), [], 'asking the plan first passes');
});

test('the stepped-amount key has one reader: the plan answer', () => {
  // The card read `td_hnp_plan_adjust` itself and the pack only saw it through
  // the planner panel's bridge, so one step moved one surface (card 1,1 L beside
  // the pack's Water Carry 4.4L). Reading the key is its own way to state a plan
  // figure, so it is gated on its own — no recomputation needed to trip it.
  const bad = scanFixture({
    'src/views/widgets/StepReader.mjs':
      "var all = JSON.parse(localStorage.getItem('td_hnp_plan_adjust') || '{}');",
  });
  assert.equal(bad['src/views/widgets/StepReader.mjs'].adjustKey, true,
    'the key is detected even with no plan recomputation in the file');
  const found = adjustKeyFindings(bad);
  assert.equal(found.length, 1, 'a private reader of the stepped amounts is reported');
  assert.equal(found[0].file, 'src/views/widgets/StepReader.mjs');

  const allowed = scanFixture({
    [OWNER]: "var raw = st.getItem('td_hnp_plan_adjust');",
    'src/panels/HydrationAndNutritionTrackerPanel.mjs': "var _ADJUST_KEY = 'td_hnp_plan_adjust';",
  });
  // A teardown LIST of trip keys names the key without reading it: the end of a
  // trip clears the stepped amounts, and that list is not a second reader.
  const teardown = scanFixture({
    [OWNER]: "var raw = st.getItem('td_hnp_plan_adjust');",
    'src/views/ActiveTripView.mjs': [
      'var AT_TRIP_KEYS = [',
      "  'td_hnp_frozen_plan',       // the plan this trip started with",
      "  'td_hnp_plan_adjust',       // this trip's stepped amounts",
      "  'td_hydration_scenario',",
      '];',
    ].join('\n'),
  });
  // A file with nothing else to report is not inventoried at all: "no finding"
  // and "not a reader" are the same answer here.
  const teardownHit = teardown['src/views/ActiveTripView.mjs'];
  assert.equal(teardownHit === undefined || teardownHit.adjustKey === false, true,
    'a key named in a teardown list is not a reader of it');
  assert.deepEqual(adjustKeyFindings(teardown), [],
    'the teardown list must not be reported as a surface that reads the key');
  // …while a real access still is, whichever shape it takes.
  const stillReads = scanFixture({
    [OWNER]: "var raw = st.getItem('td_hnp_plan_adjust');",
    'src/views/widgets/DirectReader.mjs': "var raw = localStorage.getItem('td_hnp_plan_adjust');",
    'src/views/widgets/HelperReader.mjs': "var raw = readKey('td_hnp_plan_adjust');",
  });
  assert.equal(stillReads['src/views/widgets/DirectReader.mjs'].adjustKey, true,
    'a direct getItem read is still a finding');
  assert.equal(stillReads['src/views/widgets/HelperReader.mjs'].adjustKey, true,
    'a helper called with the key is still a finding');
  assert.equal(maskKeyListEntries("x = ['td_hnp_plan_adjust'];").includes('td_hnp_plan_adjust'), false,
    'the list-entry mask blanks the literal without changing the line');

  assert.deepEqual(adjustKeyFindings(allowed), [],
    'the plan answer (reader) and the planner (writer) are the two allowed homes');
});

test('the owner is required to define and export the one answer', () => {
  assert.deepEqual(ownerViolations(`function ${OWNER_SYMBOL}() {}`).length, 1,
    'defined but unexported is a violation');
  assert.deepEqual(ownerViolations(`function other() {}\nexport { other };`), [{
    file: OWNER,
    reason: `the owner no longer defines ${OWNER_SYMBOL}()`,
  }], 'a missing answer is a violation');
  assert.deepEqual(ownerViolations(`function ${OWNER_SYMBOL}() {}\nexport { ${OWNER_SYMBOL} };`), [],
    'defined and exported passes');
});

test('the real repository still has an owner and no unguarded reader', () => {
  const findings = collectPlanReads(REPO_ROOT);
  const ownerSrc = readFileSync(join(REPO_ROOT, OWNER), 'utf8');
  assert.deepEqual(ownerViolations(ownerSrc), [], 'tripPlanResult is still defined and exported');
  assert.ok(Object.values(findings).reduce((s, v) => s + v.count, 0) > 0,
    'the sweep still finds the guarded fallbacks; a zero would mean it stopped matching');
  assert.deepEqual(unguardedFindings(findings), [],
    'every reader that recomputes also asks tripPlanResult');
  assert.ok(Object.values(findings).reduce((s, v) => s + (v.rowCalls || 0), 0) > 0,
    'the row detector still matches; a zero would mean it stopped matching');
  assert.deepEqual(rowInputFindings(findings), [],
    'and every surface that derives plan rows asks tripPlanResult');
  assert.deepEqual(adjustKeyFindings(findings), [],
    'and nobody but the plan answer and the planner touches the stepped amounts');
  assert.deepEqual(sandboxBuildFindings(findings), [],
    'and no surface builds the sandbox plan itself');
  assert.ok(sandboxCallers(findings).length > 0,
    'the sandbox resolver is actually asked; a zero would mean it has no home');
  assert.deepEqual(sandboxOwnerViolations(readFileSync(join(REPO_ROOT, OWNER), 'utf8')), [],
    'the sandbox resolver still refuses a running trip and marks what it answers');
  assert.equal(findings[OWNER] && findings[OWNER].adjustKey, true,
    'the owner still reads them; a key nothing reads is a lost figure');
});
