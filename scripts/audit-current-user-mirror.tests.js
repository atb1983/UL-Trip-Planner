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
 *   4. The identity VOCABULARY is CLOSED (TODO: "per-request identity: one
 *      request, one detectable 'who is the current user' path — one source of
 *      truth, do NOT introduce a second thread-/request-locale global").
 *      Retiring one mirror is not the same as closing the door on the next
 *      one: any write of an identity-SHAPED global (`currentUser*`,
 *      `*currentUser*`, `*userIdentity*`, `__current*`, `*getCurrentUser*`)
 *      must be one of the two sanctioned seams or it fails here, instead of
 *      becoming a second source of truth that nothing notices until two
 *      concurrent requests disagree.
 *   5. ONE thread/request locale: exactly one `new AsyncLocalStorage(` in the
 *      tree and exactly one owner calling `userContext.run(...)`. A second
 *      store is a second identity, however carefully it is written.
 *   6. ONE bridge reader: the `globalThis.__tdGetCurrentUser` bridge has one
 *      installer and one browser-side reader (`Utils/UserContext.mjs`), so the
 *      path is DETECTABLE — stated in one place, not inferred from a search.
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

  // ── The identity vocabulary, MEASURED on source (public/ is generated) ──
  // The two sanctioned seams answer two DIFFERENT questions and must not be
  // collapsed into one another:
  //   · `globalThis.__tdGetCurrentUser` (server/user-context.js) — REQUEST
  //     identity, the AsyncLocalStorage store. One installer.
  //   · `window.__userIdentity` (src/controllers/ModalsController.html) —
  //     browser UI identity, from /api/auth/check (AGENTS.md §8). A display
  //     record, not a request identity, and the UI's own canonical mirror.
  const IDENTITY_SHAPED = /(?:^|_)*(?:current[_]?user|user[_]?identity|__current|getcurrentuser)/i;
  const SANCTIONED_IDENTITY_WRITERS = [
    ['server/user-context.js', '__tdGetCurrentUser', 'the ALS request-identity bridge'],
    ['src/controllers/ModalsController.html', '__userIdentity', 'browser UI identity from /api/auth/check'],
  ];
  const WRITE_RE = /(?:^|[^\w$.])(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?![=>])/g;

  function sourceFiles() {
    return [
      ...walk('fixtures', ['.mjs', '.js']),
      ...walk('js', ['.mjs', '.js']),
      ...walk('scripts', ['.mjs', '.js']),
      ...walk('server', ['.js', '.mjs']),
      ...walk('src', ['.mjs', '.js', '.html']),
      ...walk('Utils', ['.mjs', '.js']),
    ].filter((rel) => !rel.includes('.tests.') && !rel.includes('.test.'));
  }

  /** Comment-stripped lines that actually WRITE a global, as {rel, line, sym}. */
  function identityWrites() {
    const out = [];
    for (const rel of sourceFiles()) {
      const lines = readSource(rel).split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
        WRITE_RE.lastIndex = 0;
        let m;
        while ((m = WRITE_RE.exec(line))) {
          if (!IDENTITY_SHAPED.test(m[1])) continue;
          out.push({ rel, line: i + 1, sym: m[1], text: trimmed });
        }
      });
    }
    return out;
  }

  await tester.group('5. The identity vocabulary is CLOSED — no second identity global', async (t) => {
    const writes = identityWrites();
    // Anti-no-op floor: a sweep that finds NOTHING has a broken parser, and a
    // gate that passes vacuously is worse than no gate (the repo's own rule).
    t.assert(writes.length >= 4,
      'the sweep really sees the sanctioned writers (found ' + writes.length
      + ' identity-shaped global writes, expected at least the 4 sanctioned sites)');
    const unsanctioned = writes.filter((w) => !SANCTIONED_IDENTITY_WRITERS.some(
      ([file, sym]) => file === w.rel && sym === w.sym));
    t.assert(unsanctioned.length === 0,
      'every identity-shaped global write is one of the sanctioned seams; add a seam deliberately (and record why) or route the write through the one that exists — unsanctioned: '
      + (unsanctioned.map((w) => w.rel + ':' + w.line + ' → ' + w.sym).join('; ') || 'none'));
    // The sanctioned list itself is not allowed to grow by accident: each entry
    // must still be a LIVE writer, so a retired seam cannot linger as a licence.
    for (const [file, sym, why] of SANCTIONED_IDENTITY_WRITERS) {
      t.assert(writes.some((w) => w.rel === file && w.sym === sym),
        'the sanctioned seam still exists and is measured: ' + sym + ' in ' + file + ' (' + why + ')');
    }
  });

  await tester.group('6. ONE thread/request locale — one store, one owner', async (t) => {
    // CODE, not prose: this module and the accessor document the mechanism in
    // comments, and matching those would green-light the very drift this
    // group exists to catch (`scripts/audit-global-ownership.mjs` names the
    // retired mirror in its probe table for the same documentary reason).
    const codeLines = (rel) => {
      const stripped = readSource(rel).replace(/\/\*[\s\S]*?\*\//g, '');
      return stripped.split('\n').filter((line) => {
        const trimmed = line.trim();
        return !(trimmed.startsWith('//') || trimmed.startsWith('*'));
      });
    };
    const stores = [];
    const importers = [];
    const runners = [];
    for (const rel of sourceFiles()) {
      codeLines(rel).forEach((line) => {
        if (/new AsyncLocalStorage\(/.test(line)) stores.push(rel);
        if (/require\(['"]async_hooks['"]\)|from\s+['"](?:node:)?async_hooks['"]/.test(line)) importers.push(rel);
        // `userContext.run(` is the store's only writer; anything else calling
        // .run() on it would bind identity outside the owner.
        if (/userContext\.run\(/.test(line)) runners.push(rel);
      });
    }
    t.assert(stores.length === 1 && stores[0] === 'server/user-context.js',
      'exactly ONE AsyncLocalStorage store is CONSTRUCTED in the tree, in its owner — a second one is a second identity (found: '
      + (stores.join(', ') || 'none') + ')');
    t.assert(importers.length === 1 && importers[0] === 'server/user-context.js',
      'async_hooks is imported by the owner alone, so no other module can hold a second store (found: '
      + ((Array.from(new Set(importers)).join(', ')) || 'none') + ')');
    t.assert(runners.length === 1 && runners[0] === 'server/user-context.js',
      'the store is bound only by its owner (`userContext.run(` appears nowhere else) — found: '
      + ((Array.from(new Set(runners)).join(', ')) || 'none'));
  });

  await tester.group('7. ONE bridge reader — the path is detectable in one place', async (t) => {
    // The RUNTIME trees only: an audit or an inventory naming the bridge in its
    // own tables is documentation, not a second reader.
    const runtime = [
      ...walk('server', ['.js', '.mjs']),
      ...walk('src', ['.mjs', '.js', '.html']),
      ...walk('js', ['.mjs', '.js']),
      ...walk('Utils', ['.mjs', '.js']),
    ].filter((rel) => !rel.includes('.tests.') && !rel.includes('.test.'));
    const named = [];
    for (const rel of runtime) {
      const stripped = readSource(rel).replace(/\/\*[\s\S]*?\*\//g, '');
      const live = stripped.split('\n').some((line) => {
        const trimmed = line.trim();
        return !(trimmed.startsWith('//') || trimmed.startsWith('*')) && /__tdGetCurrentUser/.test(line);
      });
      if (live) named.push(rel);
    }
    t.assert(named.length === 2
      && named.includes('server/user-context.js')
      && named.includes('Utils/UserContext.mjs'),
      'the bridge is named by exactly two runtime modules: its installer and its ONE browser-side reader (found: '
      + (named.join(', ') || 'none') + ')');
    const accessor = readSource('Utils/UserContext.mjs');
    t.assert(/typeof\s+bridge\s*===\s*'function'/.test(accessor)
      && /\breturn null;/.test(accessor),
      'the reader guards the bridge and fails CLOSED to null when no context is active');
    // Stated, not inferred: the gate PRINTS the path it just verified, so the
    // answer to "who is the current user?" is one line of output rather than a
    // repo-wide search.
    console.log('    identity path: req.user (session) → /api/rpc builds currentUser → '
      + 'runWithUser() binds the ALS store (server/user-context.js) → getCurrentUser() → '
      + 'globalThis.__tdGetCurrentUser → Utils/UserContext.mjs (browser-safe readers)');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})().catch((err) => {
  console.error('audit-current-user-mirror.tests.js crashed:', err);
  process.exit(2);
});
