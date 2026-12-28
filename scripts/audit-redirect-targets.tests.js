#!/usr/bin/env node
/**
 * scripts/audit-redirect-targets.tests.js — can the GATE be trusted?
 * ============================================================================
 *
 * A gate that is never shown to fail is indistinguishable from a gate that
 * cannot fail (the same principle as check-agents-manual.tests.js). Every case
 * here runs the REAL scanner against a fixture tree in a temp directory, never
 * against the live repo (AGENTS.md §6.5).
 *
 * Cases:
 *   1. A clean tree — every redirect a literal — is silent.
 *   2. `res.redirect(req.query.next)` is a FINDING (the actual vulnerability).
 *   3. `res.redirect(safeRedirectTarget(...))` is NOT a finding (the escape
 *      hatch), and is reported as a safe-helper site rather than a literal.
 *   4. A redirect inside a COMMENT or a string is not a site at all — a gate
 *      that reads its own documentation as a finding is a gate people disable.
 *   5. Test files are not scanned (they stub window.open and assert on
 *      location.href; counting them reports the harness as the app).
 *   6. `window.open(<value>)` is inventoried but never blocking — the popup
 *      surface is used ~73 times legitimately, and a gate nobody can pass is a
 *      gate nobody reads.
 *   7. A status-code first argument does not hide a value
 *      (`res.redirect(302, req.query.next)`).
 *   8. The live repo is clean.
 *
 * Run: node scripts/audit-redirect-targets.tests.js
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRedirectTargets } from './audit-redirect-targets.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, name) {
  if (cond) { passed++; } else {
    failed++;
    failures.push(name);
    console.log('  ✗ ' + name);
  }
}

/**
 * Run the scanner against a THROWAWAY tree. `auditRedirectTargets` reads
 * `server/`, `src/` and `js/` under the real project root, so the fixture is
 * built there under a temporary name and removed immediately — never in the
 * live source paths.
 */
function scanFixture(files) {
  // The fixture lives in the OS temp dir, NEVER inside the repo. Writing
  // fixtures into `server/` or `src/` would be exactly the shared-checkout
  // hazard AGENTS.md 6.5 describes; instead the scanner's roots are injected,
  // so the real source trees are never touched.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-redirect-fixture-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(dir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
    }
    const { sites, findings } = auditRedirectTargets([{ dir: dir, exts: ['.js', '.mjs', '.html'] }]);
    return { findings, sites };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log('\n── 1. a clean tree is silent ──');
{
  const r = scanFixture({
    'server/a.js': "app.get('/x', (req, res) => res.redirect('/login.html'));",
  });
  ok(r.findings.length === 0, 'a literal redirect produces no finding');
  ok(r.sites.length === 1, '…and is still counted as a site');
}

console.log('\n── 2. the actual vulnerability IS caught ──');
{
  const r = scanFixture({
    'server/bad.js': "app.get('/x', (req, res) => res.redirect(req.query.next || '/'));",
  });
  ok(r.findings.length === 1, 'res.redirect(req.query.next) is a finding');
  ok(r.findings[0].kind === 'redirect-value', '…of kind redirect-value');
  ok(/safeRedirectTarget/.test(r.findings[0].message), '…and the message names the fix');
}
{
  const r = scanFixture({
    'server/bad2.js': "app.get('/x', (req, res) => res.redirect(req.query.url));",
  });
  ok(r.findings.length === 1, 'req.query.url is caught too');
}
{
  // The status-code form must not hide the value in the SECOND argument.
  const r = scanFixture({
    'server/bad3.js': "app.get('/x', (req, res) => res.redirect(302, req.query.next));",
  });
  ok(r.findings.length === 1, 'a status code first argument does not hide a value');
}

console.log('\n── 3. the sanctioned escape hatch is accepted, and labelled ──');
{
  const r = scanFixture({
    'server/good.js': "app.get('/x', (req, res) => res.redirect(safeRedirectTarget(req.query.next, '/')));",
  });
  ok(r.findings.length === 0, 'safeRedirectTarget(...) is not a finding');
  ok(r.sites.length === 1 && r.sites[0].verdict === 'safe-helper',
    '…and is reported as a safe-helper site, not a literal');
}
{
  const r = scanFixture({
    'server/good-external.js': "app.get('/x', (req, res) => res.redirect(safeExternalRedirectTarget(authorizeUrl, providerOrigin, '/')));",
  });
  ok(r.findings.length === 0, 'safeExternalRedirectTarget(...) is not a finding');
}

console.log('\n── 4. comments and strings are not sites ──');
{
  const r = scanFixture({
    'server/doc.js': [
      "// res.redirect(req.query.next) — this is only mentioned in prose.",
      "/* res.redirect(req.query.evil) also inside a block comment. */",
      "const s = \"res.redirect(req.query.inString)\";",
      "app.get('/ok', (req, res) => res.redirect('/'));",
    ].join('\n'),
  });
  ok(r.findings.length === 0, 'a redirect mentioned in a comment is not a finding');
  ok(r.sites.length === 1, '…and only the real call site is counted');
}

console.log('\n── 5. test files are not scanned ──');
{
  const r = scanFixture({
    'server/x.js': "app.get('/x', (req, res) => res.redirect('/'));",
    'server/x.tests.js': "window.open(url); location.href = target;",
  });
  ok(r.findings.length === 0, 'a test file taking values raises nothing');
  ok(!r.sites.some((s) => s.file.endsWith('.tests.js')),
    '…and none of its sites are reported either');
}

console.log('\n── 6. window.open is inventoried, never blocking ──');
{
  const r = scanFixture({
    'src/a.mjs': [
      "window.open('https://provider.example/x');",
      'window.open(someUrl);',
      "location.href = '/';",
    ].join('\n'),
  });
  ok(r.findings.length === 0, 'window.open(<value>) does not fail the gate');
  const opens = r.sites.filter((s) => s.sink.indexOf('window.open') === 0);
  ok(opens.length === 2, '…but both popup calls are inventoried');
  ok(opens.every((s) => s.reportOnly === true), '…and both are marked report-only');
  // The sink's `note` is 'location.href =' (it includes the assignment), so
  // this matches on the name rather than comparing to a string that will drift.
  const href = r.sites.filter((s) => s.sink.indexOf('location.href') === 0);
  ok(href.length === 1 && !href[0].reportOnly,
    'location.href stays IN SCOPE (it is a navigation, not a popup)');
}
{
  // A location.href that takes a value IS blocking, even though window.open
  // with the same value is not.
  const r = scanFixture({
    'src/b.mjs': "window.location.href = location.search;",
  });
  ok(r.findings.length === 1, 'location.href = <value> IS blocking');
}

console.log('\n── 7. the live repo is clean ──');
{
  const { findings } = auditRedirectTargets();
  ok(findings.length === 0,
    'no in-scope redirect in the real repo takes an unvalidated value ('
      + findings.length + ' finding(s))');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
process.exit(failed > 0 ? 1 : 0);
