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
import { collectShellWrites, collectObjectAssignWrites, collectCredentialWrites, runGate, walkShellFiles, walkRepoFiles, runRepoGate } from './audit-window-namespace.mjs';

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

// -----------------------------------------------------------------------
// 6. Object.assign(window, { … }) — the published-key blind spot (2026-10-11)
// -----------------------------------------------------------------------

test('collectObjectAssignWrites: enumerable keys, comment mentions ignored, dynamic publishes reported', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t7-'));
  try {
    const file = join(dir, 'Bridge.mjs');
    writeFileSync(file, [
      '// Object.assign(window, { notARealPublish: 1 });   // line comment',
      '/* Object.assign(window, { alsoNotReal: 1 }); */    // block comment',
      'const src = "Object.assign(window, { inAString: 1 })";  // string, not code',
      'Object.assign(window, {',
      '  realPublish: function () { return ({ a: 1 })[0]; },',
      '  regexSafe: function (s) { return String(s).replace(/[&<>"\']/g, c => c); },',
      '  "quotedKey": 3,',
      '});',
      '',
    ].join('\n'));
    const { writes, dynamic } = collectObjectAssignWrites(file, dir);
    assert.deepEqual(writes.map((w) => w.sym).sort(), ['quotedKey', 'realPublish', 'regexSafe'],
      `expected exactly the 3 real keys, got: ${JSON.stringify(writes)}`);
    assert.equal(dynamic.length, 0, `no dynamic publishes expected: ${JSON.stringify(dynamic)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('collectObjectAssignWrites: HTML comments and spreads/computed keys are handled', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t8-'));
  try {
    const file = join(dir, 'Surface.html');
    writeFileSync(file, [
      '<!--',
      '  Design note quoting the shape:',
      '    Object.assign(window, { fromHtmlComment: 1 }) attaches the funcs.',
      '-->',
      '<script>',
      'Object.assign(window, { realOne: 1 });',
      'Object.assign(window, spreadSource);',
      'Object.assign(window, { ...helpers });',
      'Object.assign(window, { [dynamicKey]: 1 });',
      '</script>',
      '',
    ].join('\n'));
    const { writes, dynamic } = collectObjectAssignWrites(file, dir);
    assert.deepEqual(writes.map((w) => w.sym), ['realOne'],
      `HTML-comment mention must not count, got: ${JSON.stringify(writes)}`);
    assert.equal(dynamic.length, 3, `3 dynamic publishes expected: ${JSON.stringify(dynamic)}`);
    assert.ok(dynamic.every((d) => d.file === 'Surface.html'), 'findings carry the relative file');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------
// 7. Value sensitivity — a grandfathered global must not start carrying a credential
// -----------------------------------------------------------------------

test('collectCredentialWrites: flags credential-shaped values, ignores status DTOs and self-registration', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t9-'));
  try {
    const file = join(dir, 'Leak.mjs');
    writeFileSync(file, [
      'window.currentPluginsApiKeys = data.apiKeys;',        // THE PR-A3 reintroduction → flagged',
      'window.someSecret = response.body.token;',           // flagged',
      '// window.commentOnly = data.apiKeys;',              // comment — ignored',
      'window.__apiKeyStatus = userApiKeys || {};',         // status DTO by contract (AGENTS §3.4)',
      'window.__developerEnvApiKeys = {};',                 // empty shell, literal',
      'window.ApiKeyManager = ApiKeyManager;',              // self-registration',
      'window.globalHandlePassword = globalHandlePassword;',// self-registration',
      'window.tdDraftKey = makeDraftKey();',               // "key" alone is not a credential',
      'window.__tripDesignerReady = true;',                 // unrelated',
      '',
    ].join('\n'));
    const findings = collectCredentialWrites(file, dir);
    assert.deepEqual(findings.map((f) => f.sym).sort(), ['currentPluginsApiKeys', 'someSecret'],
      `expected exactly the 2 credential leaks, got: ${JSON.stringify(findings)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('repo gate: an Object.assign(window, …) publish and a credential on a grandfathered global both FAIL', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t10-'));
  try {
    const srcDir = join(dir, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(srcDir, 'Bridge.mjs'), 'window.keptGlobal = 1;\n');

    const baseline = {
      version: 1,
      updated: new Date().toISOString(),
      // `leakyBridge` is GRANDFATHERED — its name is already known to the gate.
      files: { 'src/Bridge.mjs': ['keptGlobal', 'leakyBridge'] },
    };
    const baselinePath = join(dir, 'baseline.json');
    writeFileSync(baselinePath, JSON.stringify(baseline, null, 2));

    const ok = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.equal(ok.violations.length, 0, `baseline tree must pass: ${JSON.stringify(ok.violations)}`);

    // 1. Smuggle a NEW global past `window.X =` via Object.assign.
    writeFileSync(join(srcDir, 'Bridge.mjs'), [
      'window.keptGlobal = 1;',
      'window.leakyBridge = 1;',
      'Object.assign(window, { smuggledGlobal: 2 });',
      '',
    ].join('\n'));
    const smuggled = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.ok(smuggled.violations.some((v) => v.includes('smuggledGlobal')),
      `Object.assign publish must be baseline-checked like any write: ${JSON.stringify(smuggled.violations)}`);

    // 2. Grandfathered symbol starts carrying a credential — no new SYMBOL, so
    //    the growth check alone would stay green. Value sensitivity must fire.
    writeFileSync(join(srcDir, 'Bridge.mjs'), [
      'window.keptGlobal = 1;',
      'window.leakyBridge = providerResponse.apiKey;',
      '',
    ].join('\n'));
    const leaked = await runRepoGate({ root: dir, baselinePath, roots: ['src'] });
    assert.ok(leaked.violations.some((v) => v.includes('credential-shaped') && v.includes('leakyBridge')),
      `credential on a grandfathered global must fail even though its name is baselined: ${JSON.stringify(leaked.violations)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shell gate: an Object.assign(window, …) publish in src/shell/ fails the manifest gate', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wns-t11-'));
  try {
    const shell = join(dir, 'src', 'shell');
    mkdirSync(shell, { recursive: true });
    writeFileSync(join(shell, 'TripDialedBridge.mjs'), [
      'export const TRIP_DIALED_MANIFEST = {',
      '  TripDialed: { owner: "t", removal: "t" },',
      '};',
      '',
    ].join('\n'));
    writeFileSync(join(shell, 'Sneaky.mjs'), 'Object.assign(window, { objectAssignedGlobal: 1 });\n');

    const { violations } = await runGate({
      shellDir: shell,
      manifestPath: join(shell, 'TripDialedBridge.mjs'),
      root: dir,
    });
    assert.ok(violations.some((v) => v.includes('objectAssignedGlobal')),
      `manifest gate must see Object.assign publishes: ${JSON.stringify(violations)}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------
// 8. Real tree — the new scanners must not cry wolf on what is shipped today
// -----------------------------------------------------------------------

test('real tree: the API-key surfaces publish masked DTOs, so the credential scan is clean', () => {
  const root = join(__dirname, '..');
  const targets = [
    'src/controllers/ModalsController.html',
    'src/components/PreferencesPanel.html',
    'src/panels/ApiKeysPanel.mjs',
    'src/legacy/ApiKeyManager.mjs',
  ].map((rel) => join(root, rel));
  for (const f of targets) {
    const findings = collectCredentialWrites(f, root);
    assert.deepEqual(findings, [], `${f} should publish no credential-shaped value: ${JSON.stringify(findings)}`);
  }
  // And the PR-A3 empty shell really is empty: the legacy raw-key name is
  // only ever assigned a literal `{}`, never a fetched value.
  const modals = collectObjectAssignWrites(join(root, 'src', 'controllers', 'ModalsController.html'), root);
  assert.deepEqual(modals.writes.map((w) => w.sym).sort(), [
    '_smcEscapeAttr', '_smcEscapeHtml', '_smcLivePruneStack', '_smcSanitizeId', '_smcWrapServerHtmlInIframe',
  ], 'the 5 shared-modal escape helpers are the only Object.assign publishes in ModalsController');
  assert.equal(modals.dynamic.length, 0, `no un-enumerable publishes expected: ${JSON.stringify(modals.dynamic)}`);
});
