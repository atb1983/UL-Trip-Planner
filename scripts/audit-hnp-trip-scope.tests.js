#!/usr/bin/env node
/**
 * scripts/audit-hnp-trip-scope.tests.js
 * --------------------------------------
 * Proves the hydration & nutrition scope gate CATCHES the leak it exists for.
 *
 * A gate that has only ever been seen to pass is not evidence: the 2026-12-11
 * report was "the planner is showing the previous trip", and the gate's whole
 * job is to go red if that becomes possible again. So each case below builds a
 * throwaway tree, breaks one rule in it, and asserts the checker names it —
 * plus the shapes that must NOT be findings (an owner's own access, a mention
 * in a comment, a key held in a variable by an owner).
 *
 * Runs via `node --test scripts/audit-hnp-trip-scope.tests.js`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

import {
  checkScopeInvariants,
  collectHnpAccess,
  runGrowthGate,
  runStrictGate,
  SCOPE_INVARIANTS,
} from './audit-hnp-trip-scope.mjs';

const ROOT = process.cwd();

function withTree(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'hnp-scope-'));
  try {
    for (const rel of Object.keys(files)) {
      const abs = join(dir, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, files[rel]);
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The real files the invariants live in, so a fixture differs in one place only. */
function realInvariantFiles() {
  const out = {};
  for (const inv of SCOPE_INVARIANTS) {
    if (!out[inv.file]) out[inv.file] = readFileSync(join(ROOT, inv.file), 'utf8');
  }
  return out;
}

test('the repository passes every scope invariant', () => {
  assert.deepEqual(checkScopeInvariants(ROOT), [],
    'a missing invariant means another trip\u2019s or the simulator\u2019s figures can reach this trip');
});

test('a stored plan that is no longer proven against its trip is a failure', () => {
  const files = realInvariantFiles();
  const file = 'src/services/HydrationScenario.mjs';
  files[file] = files[file].replace(
    '_snapshotBelongsToThisTrip(data, store)) return null;',
    'void 0;',
  );
  withTree(files, (dir) => {
    const failures = checkScopeInvariants(dir);
    assert.equal(failures.length, 1, 'exactly the identity rule is reported');
    assert.equal(failures[0].file, file);
    assert.match(failures[0].why, /names its trip/);
  });
});

test('a snapshot that stops naming its trip is a failure', () => {
  const files = realInvariantFiles();
  const file = 'src/services/HydrationScenario.mjs';
  // Only ONE of the two writers keeps the identity (the freeze loses it, the
  // explicit re-price still writes it).
  files[file] = files[file].replace('tripId: _tripCreationTime(', 'tripIdGone: (');
  withTree(files, (dir) => {
    const failures = checkScopeInvariants(dir);
    assert.equal(failures.length, 1);
    assert.match(failures[0].reason, /only 1 of 2/,
      'both writers (freeze and re-price) have to record it');
  });
});

test('a trip that stops refusing the sandbox bucket is a failure', () => {
  const files = realInvariantFiles();
  const file = 'src/services/HydrationScenario.mjs';
  files[file] = files[file].replace(
    'if (!explicit && key === SANDBOX_ADJUST_BUCKET) return out;',
    '',
  );
  withTree(files, (dir) => {
    assert.equal(checkScopeInvariants(dir).length, 1);
  });
});

test('a fresh trip that stops clearing the plugin is a failure', () => {
  const files = realInvariantFiles();
  const file = 'src/stores/tripGate.mjs';
  files[file] = files[file].replace(
    "var CREATE_RESET_IDS = ['gear.pack', 'hnp.tripPlan', 'hnp.planAdjust', 'hnp.consumption'",
    "var CREATE_RESET_IDS = [",
  );
  withTree(files, (dir) => {
    const failures = checkScopeInvariants(dir);
    assert.equal(failures.length, 1);
    assert.match(failures[0].why, /fresh trip/);
  });
});

test('a new file reading a scoped document raw is a growth violation', () => {
  withTree({
    'src/panels/NewSurface.mjs': [
      'function paint(win) {',
      "  var raw = win.localStorage.getItem('td_hnp_frozen_plan');",
      '  return raw;',
      '}',
      'export { paint };',
    ].join('\n'),
  }, (dir) => {
    const findings = collectHnpAccess(dir);
    assert.ok(findings['src/panels/NewSurface.mjs'], 'the access is found');
    const violations = runGrowthGate(findings, { files: {} });
    assert.equal(violations.length, 1);
    assert.match(violations[0].reason, /new non-seam access/);
    assert.deepEqual(violations[0].keys, ['td_hnp_frozen_plan']);
  });
});

test('the same read through a variable is not a bypass', () => {
  withTree({
    'src/panels/Sneaky.mjs': [
      "const K = 'td_hnp_plan_adjust';",
      'function read(win) { return win.localStorage.getItem(K); }',
      'export { read };',
    ].join('\n'),
  }, (dir) => {
    const findings = collectHnpAccess(dir);
    assert.ok(findings['src/panels/Sneaky.mjs'], 'the const-routed access is found');
  });
});

test('an owner opening its own document is not a finding', () => {
  withTree({
    'src/services/HydrationScenario.mjs': "var raw = localStorage.getItem('td_hnp_frozen_plan');\n",
    'src/stores/mealLibraryStore.mjs': "var doc = localStorage.getItem('td_meal_library');\n",
  }, (dir) => {
    assert.deepEqual(collectHnpAccess(dir), {}, 'owners define the seam, so they hold the key');
  });
});

test('a document named in prose is not an access', () => {
  withTree({
    'src/views/Notes.mjs': [
      '/**',
      ' * Reads td_hnp_frozen_plan through frozenTripResult; never localStorage.getItem("td_hnp_frozen_plan").',
      ' */',
      '// localStorage.setItem("td_hnp_plan_adjust", "{}") is not this file\u2019s job',
      'export const NOTE = 1;',
    ].join('\n'),
  }, (dir) => {
    assert.deepEqual(collectHnpAccess(dir), {}, 'comments describe the rule, they do not break it');
  });
});

test('the strict gate names the files that still hold a raw access', () => {
  withTree({
    'src/views/Reads.mjs': "localStorage.getItem('td_hnp_consumption_state');\n",
  }, (dir) => {
    const strict = runStrictGate(collectHnpAccess(dir));
    assert.equal(strict.length, 1);
    assert.deepEqual(strict[0].scopes, ['eaten']);
  });
});

test('the repository is clean against its recorded baseline', () => {
  const findings = collectHnpAccess(ROOT);
  const baseline = JSON.parse(readFileSync(join(ROOT, 'scripts', 'hnp-trip-scope-baseline.json'), 'utf8'));
  assert.deepEqual(runGrowthGate(findings, baseline), [],
    'a new raw access has to go through the owner seam, not the baseline');
});
