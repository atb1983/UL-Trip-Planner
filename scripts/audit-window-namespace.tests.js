#!/usr/bin/env node
/**
 * scripts/audit-window-namespace.tests.js — PR-R3.2 gate tests
 * -------------------------------------------------------------
 * Locks the `--gate` mode of scripts/audit-window-namespace.mjs:
 *   1. collectShellWrites detects only REAL `window.X =` writes (skips
 *      comments and `===`/`==` comparisons, and reads).
 *   2. The gate against the LIVE TRIP_DIALED_MANIFEST passes for the
 *      real src/shell/ tree (5 writes, all manifested).
 *   3. The gate FAILS (violations) when an undocumented global is
 *      introduced into the scanned tree — proving it's a tripwire for
 *      new ad-hoc globals (the "CI blocks new undocumented globals"
 *      acceptance criterion).
 *   4. Comment + comparison lines never produce false-positive writes.
 *
 * Run with:  node --test scripts/audit-window-namespace.tests.js
 * (wired into npm test). Conventions follow scripts/audit-html-orphans.tests.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectShellWrites, runGate, walkShellFiles, walkRepoFiles, runRepoGate } from './audit-window-namespace.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REAL_SHELL_DIR = join(__dirname, '..', 'src', 'shell');
const REAL_MANIFEST = join(__dirname, '..', 'src', 'shell', 'TripDialedBridge.mjs');

// -----------------------------------------------------------------------
// 1. collectShellWrites — real writes only
// -----------------------------------------------------------------------
test('collectShellWrites: detects a real write, ignores reads/comments/comparisons', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t1-'));
  try {
    const file = join(dir, 'Sample.mjs');
    writeFileSync(file, [
      '// window.commentWrite = 1;        // comment — ignored',
      '/* window.blockWrite = 2; */       // block comment — ignored',
      'var a = (window.existingRead);     // read — no = after window.x',
      'if (window.foo === "x") return;    // === — ignored',
      'window.realWrite = function () {}; // real write',
      'window.__internalState = 3;        // real write',
      'x = window.y === z;                // === on read — ignored',
      '',
    ].join('\n'));
    const writes = collectShellWrites(file, dir);
    const syms = writes.map((w) => w.sym).sort();
    assert.deepEqual(syms, ['__internalState', 'realWrite'],
      `expected only the 2 real writes, got: ${JSON.stringify(writes)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------
// 2. Live gate passes against the real shell boundary
// -----------------------------------------------------------------------
test('gate: real src/shell/ passes against the live TRIP_DIALED_MANIFEST', async () => {
  const { violations, distinct } = await runGate({ shellDir: REAL_SHELL_DIR, manifestPath: REAL_MANIFEST });
  assert.equal(violations.length, 0, `unexpected gate violations: ${JSON.stringify(violations)}`);
  assert.ok(distinct.length >= 5, `expected the 5 shell writes to be found, got ${distinct.length}`);
});

// -----------------------------------------------------------------------
// 3. Gate fails on an undocumented global (tripwire)
// -----------------------------------------------------------------------
test('gate: an undocumented window.X write in src/shell/ FAILS the gate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t3-'));
  try {
    const shell = join(dir, 'src', 'shell');
    mkdirSync(shell, { recursive: true });
    // Minimal manifest (real manifest's keys) so only the bad write trips.
    writeFileSync(join(shell, 'TripDialedBridge.mjs'), [
      'export const TRIP_DIALED_MANIFEST = {',
      '  TripDialed: { owner: "t", removal: "t" },',
      '};',
      '',
    ].join('\n'));
    writeFileSync(join(shell, 'BadModule.mjs'), 'window.undocumentedGlobalX = 42;\n');

    const { violations } = await runGate({ shellDir: shell, manifestPath: join(shell, 'TripDialedBridge.mjs'), root: dir });
    assert.equal(violations.length, 1, `expected 1 violation, got: ${JSON.stringify(violations)}`);
    assert.ok(violations[0].includes('undocumentedGlobalX'),
      `violation should name the bad symbol: ${violations[0]}`);
    assert.ok(violations[0].includes('TRIP_DIALED_MANIFEST'),
      `violation should tell the fix (add to manifest): ${violations[0]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------
// 4. walkShellFiles — only .mjs/.html under the tree, no junk
// -----------------------------------------------------------------------
test('walkShellFiles: collects only .mjs and .html, recurses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t4-'));
  try {
    const sub = join(dir, 'chrome');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(dir, 'a.mjs'), 'x');
    writeFileSync(join(dir, 'b.html'), 'x');
    writeFileSync(join(dir, 'c.js'), 'x');       // not .mjs — excluded
    writeFileSync(join(dir, 'd.txt'), 'x');      // not .html — excluded
    writeFileSync(join(sub, 'e.mjs'), 'x');
    mkdirSync(join(sub, 'node_modules'), { recursive: true });
    writeFileSync(join(sub, 'node_modules', 'f.mjs'), 'x'); // node_modules skipped
    const files = walkShellFiles(dir).map((f) => f.replace(dir, ''));
    assert.ok(files.some((f) => f.endsWith('/a.mjs')), 'missing a.mjs');
    assert.ok(files.some((f) => f.endsWith('/b.html')), 'missing b.html');
    assert.ok(files.some((f) => f.endsWith('/chrome/e.mjs')), 'missing nested e.mjs');
    assert.ok(!files.some((f) => f.endsWith('c.js')), 'c.js should be excluded');
    assert.ok(!files.some((f) => f.endsWith('d.txt')), 'd.txt should be excluded');
    assert.ok(!files.some((f) => f.includes('node_modules')), 'node_modules should be skipped');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------
// 5. PR-R3.2 — repo-wide gate: baseline growth gate over src/js/server/Utils
// -----------------------------------------------------------------------
test('walkRepoFiles: includes .js too (unlike walkShellFiles)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t5-'));
  try {
    writeFileSync(join(dir, 'a.mjs'), 'x');
    writeFileSync(join(dir, 'b.js'), 'x');
    writeFileSync(join(dir, 'c.html'), 'x');
    writeFileSync(join(dir, 'd.txt'), 'x');
    const files = walkRepoFiles(dir).map((f) => f.replace(dir, ''));
    assert.ok(files.some((f) => f.endsWith('a.mjs')), 'missing a.mjs');
    assert.ok(files.some((f) => f.endsWith('b.js')), 'missing b.js');
    assert.ok(files.some((f) => f.endsWith('c.html')), 'missing c.html');
    assert.ok(!files.some((f) => f.endsWith('d.txt')), 'd.txt should be excluded');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('walkRepoFiles: skips vendored third-party bundles (src/vendor)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t5b-'));
  try {
    const vendorDir = join(dir, 'src', 'vendor', 'leaflet');
    mkdirSync(vendorDir, { recursive: true });
    // A vendored library legitimately writes window.L — must NOT trip the
    // repo gate (F5 enforcement exempts third-party bundles, mirroring
    // node_modules).
    writeFileSync(join(vendorDir, 'leaflet.js'), 'window.L = {};\n');
    const files = walkRepoFiles(dir).map((f) => f.replace(dir, ''));
    assert.ok(!files.some((f) => f.includes('src/vendor')), 'src/vendor should be skipped');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repo gate: baseline passes, new global fails, shrink reported', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t6-'));
  try {
    const srcDir = join(dir, 'src');
    mkdirSync(join(srcDir, 'views'), { recursive: true });
    writeFileSync(join(srcDir, 'views', 'Keep.mjs'), 'window.keptGlobal = 1;\n');

    // Baseline generated from the current tree (2 symbols in 1 file).
    const baseline = {
      version: 1,
      updated: new Date().toISOString(),
      files: { 'src/views/Keep.mjs': ['keptGlobal'] },
    };
    const baselinePath = join(dir, 'baseline.json');
    writeFileSync(baselinePath, JSON.stringify(baseline, null, 2));

    const ok = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.equal(ok.violations.length, 0, `baseline tree should pass: ${JSON.stringify(ok.violations)}`);

    // Existing file adds a NEW undocumented global → violation.
    writeFileSync(join(srcDir, 'views', 'Keep.mjs'), 'window.keptGlobal = 1;\nwindow.sneakyNewGlobal = 2;\n');
    const grew = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.equal(grew.violations.length, 1, 'new global in an existing file must be flagged');
    assert.ok(grew.violations[0].includes('sneakyNewGlobal'), `violation should name the new symbol: ${grew.violations[0]}`);

    // Brand-new file introducing writes → violation.
    writeFileSync(join(srcDir, 'views', 'Fresh.mjs'), 'window.freshGlobal = 1;\n');
    const fresh = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.ok(fresh.violations.some((v) => v.includes('Fresh.mjs')), 'new file with writes must be flagged');

    // Shrinking an existing file is reported as a reduction (not a violation).
    writeFileSync(join(srcDir, 'views', 'Keep.mjs'), '');
    writeFileSync(join(srcDir, 'views', 'Fresh.mjs'), '');
    const shrank = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.equal(shrank.violations.length, 0, 'removing globals is not a violation');
    assert.ok(shrank.shrunk.includes('src/views/Keep.mjs'), 'shrunk file should be reported for --update-repo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
