#!/usr/bin/env node
/**
 * scripts/audit-gear-storage-ownership.tests.js
 * ---------------------------------------------------------------------------
 * Locks the behaviour of scripts/audit-gear-storage-ownership.mjs.
 *
 * An audit that silently scans nothing is worse than no audit: it reports
 * "clean" forever. These tests pin the properties that make this one
 * trustworthy:
 *
 *   1. a real non-owner access is DETECTED (getItem / setItem / removeItem),
 *      across a multi-line call and a `window.localStorage` receiver;
 *   2. a mention in a comment, a doc string, or a key that is not on a storage
 *      call never produces a false positive;
 *   3. the canonical OWNER is exempt, and `td_gear_closet` is deliberately NOT
 *      in the owned set (the closet has a different owner);
 *   4. the growth gate FAILS on a new file and on a known file that gains a
 *      key, and PASSES when the baseline still describes reality;
 *   5. THE MOST IMPORTANT ONE: on the REAL repository the audit finds the
 *      known offenders. A walk bug that scans nothing must fail here — this is
 *      the test that would have caught the `join(ROOT, abs)` recursion bug.
 *
 * Run with: node --test scripts/audit-gear-storage-ownership.tests.js
 * Conventions follow scripts/audit-window-namespace.tests.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OWNED_GEAR_KEYS,
  collectGearStorageAccess,
  runStrictGate,
  runGrowthGate,
} from './audit-gear-storage-ownership.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, '..');

/**
 * Build a throwaway repo-shaped tree and run the real collector over it.
 * `src` is always present so the walk has somewhere to descend.
 */
function scanFixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'gear-storage-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const [rel, body] of Object.entries(files)) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
    return collectGearStorageAccess(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// -----------------------------------------------------------------------
// 1. Real accesses are detected
// -----------------------------------------------------------------------
test('detects getItem, setItem and removeItem on the owned keys', () => {
  const found = scanFixture({
    'src/a.mjs': [
      "var raw = localStorage.getItem('td_gear_checklist');",
      "localStorage.setItem('td_gear_used_state', '{}');",
      "localStorage.removeItem('td_gear_worn_state');",
    ].join('\n'),
  });
  assert.ok(found['src/a.mjs'], 'the offending file is reported');
  assert.deepEqual(found['src/a.mjs'].keys.sort(),
    ['td_gear_checklist', 'td_gear_used_state', 'td_gear_worn_state']);
  assert.deepEqual(found['src/a.mjs'].writes.sort(),
    ['td_gear_used_state', 'td_gear_worn_state'],
    'a getItem is a read; setItem/removeItem are writes');
});

test('detects a multi-line call and a window.localStorage receiver', () => {
  const found = scanFixture({
    'src/b.mjs': [
      'var raw = window.localStorage',
      "  && window.localStorage.getItem('td_gear_checklist');",
      'var other = window.localStorage.getItem("td_gear_packed_missing");',
    ].join('\n'),
  });
  assert.ok(found['src/b.mjs'], 'multi-line + window receiver are caught');
  assert.deepEqual(found['src/b.mjs'].keys.sort(),
    ['td_gear_checklist', 'td_gear_packed_missing']);
});

// -----------------------------------------------------------------------
// 2. No false positives
// -----------------------------------------------------------------------
test('ignores comments, prose strings and unrelated keys', () => {
  const found = scanFixture({
    'src/c.mjs': [
      "// localStorage.getItem('td_gear_checklist') — migrated in PR-A4",
      "/* localStorage.setItem('td_gear_used_state', '{}') */",
      "var help = 'use localStorage.getItem(td_gear_worn_state) to read it';",
      "var other = localStorage.getItem('td_unrelated_key');",
      'var n = 1; // td_gear_checklist',
    ].join('\n'),
  });
  assert.equal(Object.keys(found).length, 0,
    'a mention that never reaches a storage call is not an access: '
    + JSON.stringify(Object.keys(found)));
});

test('ignores a key that appears on a line with no storage call', () => {
  const found = scanFixture({
    'src/d.mjs': [
      "var label = 'td_gear_checklist';",
      'render(label);',
    ].join('\n'),
  });
  assert.equal(Object.keys(found).length, 0);
});

test('catches a key routed through a module const (the obvious bypass)', () => {
  // `const K = 'td_gear_checklist'` then `localStorage.getItem(K)` does not
  // match the call-shape matcher. Declaring the literal is the visible half of
  // that indirection and must still be reported.
  const found = scanFixture({
    'src/f.mjs': [
      "const TD_GEAR_CHECKLIST = 'td_gear_checklist';",
      'export function read() { return localStorage.getItem(TD_GEAR_CHECKLIST); }',
    ].join('\n'),
  });
  assert.ok(found['src/f.mjs'], 'a const-held owned key is reported');
  assert.deepEqual(found['src/f.mjs'].keys, ['td_gear_checklist']);
  assert.equal(found['src/f.mjs'].lines[0].via, 'const',
    'it is reported as an indirection, not as a write');
});

// -----------------------------------------------------------------------
// 3. Scope: the owner is exempt, the closet is not ours
// -----------------------------------------------------------------------
test('the canonical owner is exempt', () => {
  const found = scanFixture({
    'src/views/widgets/GearPackCore.mjs':
      "localStorage.setItem('td_gear_checklist', '{}');",
  });
  assert.equal(Object.keys(found).length, 0,
    'GearPackCore is the one allowed owner');
});

test('td_gear_closet is NOT an owned key (a different layer owns it)', () => {
  assert.ok(!OWNED_GEAR_KEYS.includes('td_gear_closet'),
    'the closet has its own owner; claiming it here would make the gate wrong');
  const found = scanFixture({
    'src/e.mjs': "localStorage.getItem('td_gear_closet');",
  });
  assert.equal(Object.keys(found).length, 0);
});

test('the owned key list covers the checklist and used-state trio', () => {
  for (const key of ['td_gear_checklist', 'td_gear_used_state', 'td_gear_worn_state']) {
    assert.ok(OWNED_GEAR_KEYS.includes(key), key + ' is gated');
  }
});

// -----------------------------------------------------------------------
// 4. Gate behaviour
// -----------------------------------------------------------------------
test('strict gate lists every non-owner production file', () => {
  const found = scanFixture({
    'src/a.mjs': "localStorage.getItem('td_gear_checklist');",
    'src/b.mjs': "localStorage.getItem('td_gear_used_state');",
  });
  const strict = runStrictGate(found);
  assert.equal(strict.length, 2);
  assert.ok(strict.every((v) => typeof v.test === 'undefined'), 'production entries carry no test flag');
});

test('test fixtures are reported separately, never as production', () => {
  const found = scanFixture({
    'src/a.mjs': "localStorage.getItem('td_gear_checklist');",
    'src/a.tests.js': "localStorage.setItem('td_gear_checklist', '{}');",
  });
  const strict = runStrictGate(found);
  assert.equal(strict.length, 1, 'only the production file is gated');
  assert.equal(strict[0].file, 'src/a.mjs');
  assert.ok(found['src/a.tests.js'].test, 'the fixture is flagged as a test');
});

test('growth gate fails on a new file and on a known file gaining a key', () => {
  const baseline = {
    version: 1,
    files: { 'src/known.mjs': ['td_gear_checklist'] },
  };
  const found = scanFixture({
    'src/known.mjs': "localStorage.getItem('td_gear_checklist');\n"
      + "localStorage.getItem('td_gear_worn_state');",
    'src/fresh.mjs': "localStorage.getItem('td_gear_used_state');",
  });
  const violations = runGrowthGate(found, baseline);
  const byFile = Object.fromEntries(violations.map((v) => [v.file, v.keys]));
  assert.deepEqual(byFile['src/known.mjs'], ['td_gear_worn_state'],
    'a known offender that gains a key is a violation');
  assert.deepEqual(byFile['src/fresh.mjs'], ['td_gear_used_state'],
    'a brand-new offender is a violation');
});

test('growth gate passes when the baseline still describes reality', () => {
  const found = scanFixture({
    'src/known.mjs': "localStorage.getItem('td_gear_checklist');",
  });
  const violations = runGrowthGate(found, {
    version: 1,
    files: { 'src/known.mjs': ['td_gear_checklist'] },
  });
  assert.equal(violations.length, 0, 'no new access, no violation');
});

test('growth gate passes when an offender is MIGRATED (key removed)', () => {
  // A file that stops touching the key must not be pinned by the baseline —
  // otherwise paying down debt would itself fail the gate.
  const found = scanFixture({ 'src/migrated.mjs': 'export const noop = 1;' });
  const violations = runGrowthGate(found, {
    version: 1,
    files: { 'src/migrated.mjs': ['td_gear_checklist'] },
  });
  assert.equal(violations.length, 0);
});

// -----------------------------------------------------------------------
// 5. THE REGRESSION THAT MATTERS: it must not pass by scanning nothing
// -----------------------------------------------------------------------
test('on the REAL repo the audit finds the known offenders (it is not vacuous)', () => {
  const found = collectGearStorageAccess(REPO_ROOT);
  const strict = runStrictGate(found);
  assert.ok(strict.length > 0,
    'a walk bug that scans nothing would report clean forever; the real tree '
    + 'has known offenders, so the collector must find them');
  // Sanity: at least one real offender touches the checklist key.
  assert.ok(strict.some((v) => v.keys.includes('td_gear_checklist')),
    'the checklist key is reached in real production code');
  // And the real owner must never appear as a violation.
  assert.ok(!strict.some((v) => v.file.endsWith('GearPackCore.mjs')),
    'the owner is never its own violation');
});
