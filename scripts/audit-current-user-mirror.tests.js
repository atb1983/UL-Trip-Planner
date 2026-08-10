#!/usr/bin/env node
/**
 * audit-current-user-mirror.tests.js — PR-A4 identity-mirror retirement gate.
 * =========================================================================
 *
 * PR-A4 retired the ambient `globalThis.currentUser` / `context.currentUser`
 * mirror that the /api/rpc dispatcher used to write per request (a
 * cross-user isolation hazard). Server request identity now flows
 * exclusively through the AsyncLocalStorage store (server/user-context.js
 * `runWithUser`) via the `globalThis.__tdGetCurrentUser` bridge that
 * browser-safe ESM readers resolve through Utils/UserContext.mjs.
 *
 * This gate pins the retirement so a regression cannot silently
 * re-introduce:
 *
 *   1. Any live *write* of the mirror in server runtime source:
 *      `context.currentUser =`, `globalThis.currentUser =`, or
 *      `delete globalThis.currentUser`. Comment mentions are allowed
 *      (documented history) but must not be runtime code.
 *   2. The mirror *read fallback* inside Utils/UserContext.mjs — the
 *      accessor is bridge-only and returns null without a context.
 *   3. Any browser-side writer of `window.currentUser` /
 *      `globalThis.currentUser` (browser UI identity comes from
 *      `window.__userIdentity`, set from /api/auth/check).
 *
 * Source scans only — no server, no network, no VM sandbox. Mirrors the
 * repo's literal-token regression pattern (scripts/audit-api-key-boundary.tests.js).
 *
 * Run:    node scripts/audit-current-user-mirror.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

// ─── SimpleTester (repo convention) ───────────────────────────────────────
class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walk(dir, ext, out) {
  out = out || [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out);
    else if (ext.some((e) => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

(async () => {
  const tester = new SimpleTester();

  await tester.group('1. No mirror writes in server runtime source', async (t) => {
    // Scan all server/ .js/.mjs EXCEPT the test files (tests may deliberately
    // plant a stale mirror to prove non-consultation, e.g. Utils/UserContext.tests.js).
    const files = walk('server', ['.js', '.mjs']).filter((rel) => !rel.includes('.tests.') && !rel.includes('.test.'));
    const violators = [];
    for (const rel of files) {
      const lines = readSource(rel).split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        // Skip pure-comment lines (the repo documents the retired mirror).
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
        if (/context\.currentUser\s*=|globalThis\.currentUser\s*=|delete globalThis\.currentUser/.test(line)) {
          violators.push(`${rel}:${i + 1}: ${trimmed}`);
        }
      });
    }
    t.assert(violators.length === 0,
      'no live mirror writes remain in server runtime source (violators: ' + (violators.join('; ') || 'none') + ')');
  });

  await tester.group('2. Utils/UserContext.mjs is bridge-only (no mirror read fallback)', async (t) => {
    const src = readSource('Utils/UserContext.mjs');
    t.assert(/__tdGetCurrentUser/.test(src), 'accessor reads the ALS bridge');
    // The retired mirror must never be read or written in RUNTIME code. The
    // docblock legitimately mentions the retirement, so skip comment lines.
    const codeLines = src.split('\n').filter((line) => {
      const trimmed = line.trim();
      return !(trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*'));
    });
    t.assert(!codeLines.some((line) => /globalThis\.currentUser/.test(line)),
      'Utils/UserContext.mjs does not read the retired globalThis.currentUser mirror');
    t.assert(!codeLines.some((line) => /window\.currentUser/.test(line)),
      'Utils/UserContext.mjs does not read window.currentUser');
    t.assert(!codeLines.some((line) => /globalThis\.currentUser\s*=/.test(line)),
      'Utils/UserContext.mjs never writes a currentUser global');
  });

  await tester.group('3. No browser-side currentUser writers', async (t) => {
    const files = [...walk('src', ['.mjs', '.js', '.html']), ...walk('js', ['.mjs', '.js'])];
    const violators = [];
    for (const rel of files) {
      const lines = readSource(rel).split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
        if (/(?:window|globalThis)\.currentUser\s*=/.test(line)) {
          violators.push(`${rel}:${i + 1}: ${trimmed}`);
        }
      });
    }
    t.assert(violators.length === 0,
      'browser code never writes window.currentUser / globalThis.currentUser (violators: ' + (violators.join('; ') || 'none') + ')');
  });

  await tester.group('4. server/user-context.js keeps the bridge installation', async (t) => {
    const src = readSource('server/user-context.js');
    t.assert(/globalThis\.__tdGetCurrentUser\s*=\s*getCurrentUser/.test(src),
      'the ALS bridge is installed at module load');
    t.assert(!/globalThis\.currentUser\s*=/.test(src),
      'server/user-context.js never writes the retired mirror');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('audit-current-user-mirror.tests.js crashed:', err);
  process.exit(2);
});
