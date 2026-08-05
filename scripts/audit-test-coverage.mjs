#!/usr/bin/env node
/**
 * scripts/audit-test-coverage.mjs
 * -------------------------------
 * Pure reporter for ARCHITECTURE.md §9.5 "Test coverage gaps" rule
 * (Phase 8j) / §10 row 8j. Scans the project tree for source `.mjs` /
 * `.js` files in util-class locations (`js/`, `Utils/`, project root)
 * and surfaces those without a paired `.tests.js` file at the same
 * basename in the same directory.
 *
 * Pairing conventions (resolved in order):
 *   1. Primary:   `${basename}.tests.js`   (project standard — 7/7 existing)
 *   2. Secondary: `${basename}.test.js`   (Jest convention)
 *   3. Secondary: `${basename}.spec.js`   (Vitest/Mocha convention)
 *
 * Files matching 2 or 3 but not 1 are flagged as `⚠ CONVENTION-DRIFT`
 * so the reader knows they're covered, just under a non-canonical
 * naming convention. The count is intentionally still credited toward
 * the "covered" bucket so the % stat reflects actual test coverage,
 * not naming-convention strictness.
 *
 * Risk classification (3-tier heuristic):
 *   - HIGH:
 *       * `*Repository.mjs` / `*Service.mjs` (data + business logic)
 *       * `Utils/*` (cross-cutting utilities consumed everywhere)
 *   - MEDIUM:
 *       * `js/*` (browser-side ESM layer, browser-loaded modules)
 *       * Other project-root `.mjs` (app code outside Repos/Services)
 *       * Project-root `.js` classic scripts (legacy but still wired)
 *   - LOW:
 *       * Anything else with a trivial / single-function shape
 *
 * Heuristic filters (mirror audit-god-files.mjs §9.1 sweep):
 *   - Allow ext: `.mjs`, `.js`
 *   - Skip dirs: node_modules, .git, .kilo, .git, dist, scripts
 *     (avoid runaway counts of the audit itself), fixtures,
 *     public/fragments, .vscode, .worktrees
 *   - Built bundles (`public/{index,landing,modals,environment,\n *     logic-tuner,import-dialog}.html`) ARE skipped because they're
 *     vite-emitted from the source HTML — the audit is about authored
 *     source files, and testing bundles is meaningless.
 *   - Build/tool configuration (`src/utils/config-accessor.mjs`, `eslint.config.mjs`,
 *     `postcss.config.mjs`, `vite.config.mjs`) is excluded because those
 *     modules are covered by build/config validation suites rather than
 *     same-basename unit tests.
 *   - Vite-external mirrors (`src/utils/Config.mjs`, `src/utils/Theme.mjs`, `src/presenters/PluginsPresenter.js`
 *     at root) skipped — `public/<basename>` is the canonical at runtime
 *     per `vite.config.mjs external:` and the root copy is the build-time
 *     mirror (see also `scripts/refresh-public-mirror`, Phase 8i).
 *   - Same-dir `.js` mirrors of canonical `.mjs` (Phase 22 / 23
 *     retroactive-cleanup artifacts) skipped — the `.mjs` is the
 *     testable SOT and the `.js` is a stale TypeScript-strip mirror
 *     already covered via the `.mjs` pairing.
 *
 * Output is markdown meant to paste into §9.5 of ARCHITECTURE.md
 * (e.g.  `npm run audit:test-coverage | pbcopy`). Hard-exits 0 — pure
 * reporter, never breaks CI per the §9.5 audit-script precedent
 * (Phase 8f `audit-god-files.mjs`).
 */
import { readdirSync, statSync, existsSync } from 'node:fs';
import { extname, basename, join } from 'node:path';

const ROOT = process.cwd();

// Scope: util-class files only.
//   - `Utils/`           → all `.mjs` / `.js`
//   - `js/`              → all `.mjs` / `.js`
//   - project root       → all `.mjs` / `.js` (excluding npm config noise)
const SCOPE_DIRS = ['', 'js/', 'Utils/'];

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.kilo', 'dist',
  'scripts',           // the audit scripts themselves (avoid runaway counts)
  'fixtures',          // JSON5 fixtures, sample CSV data — not logic
  'public/fragments',  // lazy-loaded fragment bundles (built artifacts)
  '.vscode',
]);

// Built bundles — vite-emitted HTML that inlines content from every
// other HTML page. Skip them because the audit is about authored
// source files; bundles have no right-answer for "is it tested"
// since they're auto-generated mirror copies of tested source pages.
// Mirrors audit-god-files.mjs (Phase 8f) + audit-window-namespace.mjs
// (Phase 8i) SKIP_FILES precedent.
const SKIP_FILES = new Set([
  // Build/tool configuration is not application utility code. Its behavior
  // is exercised by the build/config validation suites rather than a
  // same-basename unit-test companion.
  'src/utils/config-accessor.mjs',
  'eslint.config.mjs',
  'postcss.config.mjs',
  'vite.config.mjs',
  'public/index.html',
  'public/landing.html',
  'public/modals.html',
  'public/environment.html',
  'public/logic-tuner.html',
  'public/import-dialog.html',
]);

const ALLOW_EXTS = new Set(['.mjs', '.js']);

// Vite-external root files: their canonical is in public/, so the root
// copy is a build-time mirror. Vite.config.mjs `external` block names
// them, and `scripts/refresh-public-mirror` confirms via diff. We
// auto-detect this set on startup by walking public/ once — any
// root-level .mjs/.js whose basename also appears in public/ is
// classified as a mirror. Cost: one readdirSync at boot (~ms).
const PUBLIC_MIRROR_BASENAMES = new Set();
try {
  for (const name of readdirSync(join(ROOT, 'public'))) {
    if (name.endsWith('.mjs') || name.endsWith('.js')) {
      PUBLIC_MIRROR_BASENAMES.add(name);
    }
  }
} catch (_) {
  // public/ might be missing in degraded test setup; tolerate silently.
}

// Same-directory `.js` mirror of canonical `.mjs` (Phase 22/23
// retroactive cleanup artifact). The pairing is intentionally NOT
// `.tests.js` — it's the canonical `.mjs` source whose `.js` is the
// stale mirror of TypeScript-stripping behavior. Auditing the `.js`
// would inflate the count without adding testable surface.
function isMirrorFile(rel) {
  const file = basename(rel);
  if (PUBLIC_MIRROR_BASENAMES.has(file)) return true;
  if (file.endsWith('.js')) {
    const mjsSibling = file.slice(0, -3) + '.mjs';
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
    const siblingRel = dir ? join(dir, mjsSibling) : mjsSibling;
    if (existsSync(join(ROOT, siblingRel))) return true;
  }
  return false;
}

// Risk pattern list — the basename suffix is the discriminator.
// Pattern shape: matches the FILENAME (not full path) so a `foo/utils/X.mjs`
// file would still pattern-match.
const HIGH_RISK_PATTERNS = [
  /Repository\.mjs$/,   // GearRepository, AppRepository, etc.
  /Service\.mjs$/,      // GearLogicService, WeatherService, etc.
];
function isHighRisk(rel) {
  const file = basename(rel);
  if (rel.startsWith('Utils/')) return true;            // cross-cutting utilities
  return HIGH_RISK_PATTERNS.some(p => p.test(file));    // Repos + Services
}
function isLowRisk(rel) {
  // PR-A1: the `app.init.mjs` shell-entrypoint exemption was removed with
  // the file itself — its only loader was src/views/TripMainView.html
  // (deleted). If a file ever needs a LOW-risk carve-out again, add it here
  // with a comment explaining why it has no testable behavior.
  return false;
}

function isTestFile(rel) {
  const file = basename(rel);
  return /(?:\.tests?|\.spec)\.(?:c|m)?js$/i.test(file)
    || file.startsWith('test-')
    || file.endsWith('.backup.js')
    || file.includes('.backup');
}

function walk(dir, relPrefix = '') {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch (_) {
    return out;
  }
  entries.sort();
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    const rel = relPrefix ? `${relPrefix}/${name}` : name;
    if (SKIP_FILES.has(rel)) continue;
    // Test files are evidence, not production source candidates. Without
    // this guard, `Utils/Cache.tests.js` is treated as a source module and
    // the report asks for the nonsensical `Cache.tests.tests.js` companion.
    if (isTestFile(rel)) continue;
    if (isMirrorFile(rel)) continue;
    let s;
    try { s = statSync(abs); } catch (_) { continue; }
    if (s.isDirectory()) {
      out.push(...walk(abs, rel));
    } else if (s.isFile() && ALLOW_EXTS.has(extname(name)) && !isTestFile(rel)) {
      out.push(rel);
    }
  }
  return out;
}

function inScope(rel) {
  return SCOPE_DIRS.some(d => d === '' ? !rel.includes('/') : rel.startsWith(d));
}

function classifyRel(rel) {
  if (isHighRisk(rel)) return 'HIGH';
  if (isLowRisk(rel))  return 'LOW';
  return 'MEDIUM';
}

// Convention-extension list, in priority order.
const TESTS_EXTS = [
  { ext: '.tests.js', canonical: true,  label: 'tests.js' },
  { ext: '.test.js',  canonical: false, label: 'test.js (Jest)' },
  { ext: '.spec.js',  canonical: false, label: 'spec.js (Vitest/Mocha)' },
];

function checkPairing(rel) {
  const file = basename(rel);
  const ext = extname(file);
  const base = file.slice(0, -ext.length);  // strip .mjs / .js
  const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
  for (const { ext: testsExt } of TESTS_EXTS) {
    const candidate = dir ? join(dir, base + testsExt) : base + testsExt;
    const abs = join(ROOT, candidate);
    if (existsSync(abs)) {
      return { covered: true, conventions: [testsExt] };
    }
  }
  return { covered: false, conventions: [] };
}

function main() {
  try {
    const all = walk(ROOT).filter(inScope);
    const rows = all.map(rel => {
      const pair = checkPairing(rel);
      return { rel, ...pair, risk: classifyRel(rel) };
    });
    rows.sort((a, b) => {
      // Uncovered first, then by risk precedence, then by path
      if (a.covered !== b.covered) return a.covered ? 1 : -1;
      const RA = { HIGH: 0, MEDIUM: 1, LOW: 2 };
      const ra = RA[a.risk], rb = RA[b.risk];
      if (ra !== rb) return ra - rb;
      return a.rel.localeCompare(b.rel);
    });

    const total = rows.length;
    const covered = rows.filter(r => r.covered).length;
    const uncovered = total - covered;
    const conventionDrift = rows.filter(r =>
      r.covered && !TESTS_EXTS[0].ext.endsWith(r.conventions[0])
    ).length;
    const pct = total === 0 ? 0 : ((covered / total) * 100).toFixed(1);

    // Risk-bucket counts (for the summary + a per-risk table)
    const byRisk = { HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const r of rows) if (!r.covered) byRisk[r.risk] += 1;

    console.log(`# Test Coverage Gap — Phase 8j audit`);
    console.log('');
    console.log(`**${pct}% covered (${covered} of ${total} source files). ${uncovered} util-class files missing a \`.tests.js\` counterpart.**`);
    console.log('');
    console.log(`- **Covered**: ${covered} (including ${conventionDrift} convention-drift: tested via \`.test.js\` / \`.spec.js\` instead of \`.tests.js\`)`);
    console.log(`- **Uncovered**: ${uncovered}`);
    console.log(`  - HIGH risk:   ${byRisk.HIGH}`);
    console.log(`  - MEDIUM risk: ${byRisk.MEDIUM}`);
    console.log(`  - LOW risk:    ${byRisk.LOW}`);
    console.log('');
    console.log(`_Generated by \`scripts/audit-test-coverage.mjs\` on ${new Date().toISOString().slice(0, 10)}. Pipe into §9.5 "Test coverage gaps" row of ARCHITECTURE.md._`);
    console.log('');

    // HIGH-risk uncovered table — the actionable list
    const highUncovered = rows.filter(r => !r.covered && r.risk === 'HIGH');
    if (highUncovered.length > 0) {
      console.log(`## 🔴 HIGH-risk uncovered (${highUncovered.length} files)`);
      console.log('');
      console.log('These touch state, RPC, or cross-cutting infra. Highest priority to test. Each candidate pairs with a `.tests.js` at the same basename in the same directory.');
      console.log('');
      console.log(`| Source file | Missing companion |`);
      console.log(`| --- | --- |`);
      for (const r of highUncovered) {
        const base = basename(r.rel, extname(r.rel));
        const dir = r.rel.includes('/') ? r.rel.slice(0, r.rel.lastIndexOf('/')) : '';
        const expected = dir ? `${dir}/${base}.tests.js` : `${base}.tests.js`;
        console.log(`| \`${r.rel}\` | \`${expected}\` |`);
      }
      console.log('');
    }

    // MEDIUM-risk uncovered
    const medUncovered = rows.filter(r => !r.covered && r.risk === 'MEDIUM');
    if (medUncovered.length > 0) {
      console.log(`## 🟡 MEDIUM-risk uncovered (${medUncovered.length} files)`);
      console.log('');
      console.log('| Source file | Missing companion |');
      console.log(`| --- | --- |`);
      for (const r of medUncovered) {
        const base = basename(r.rel, extname(r.rel));
        const dir = r.rel.includes('/') ? r.rel.slice(0, r.rel.lastIndexOf('/')) : '';
        const expected = dir ? `${dir}/${base}.tests.js` : `${base}.tests.js`;
        console.log(`| \`${r.rel}\` | \`${expected}\` |`);
      }
      console.log('');
    }

    // LOW-risk uncovered
    const lowUncovered = rows.filter(r => !r.covered && r.risk === 'LOW');
    if (lowUncovered.length > 0) {
      console.log(`## 🟢 LOW-risk uncovered (${lowUncovered.length} files)`);
      console.log('');
      console.log('| Source file | Pairing expectation |');
      console.log(`| --- | --- |`);
      for (const r of lowUncovered) {
        const base = basename(r.rel, extname(r.rel));
        const dir = r.rel.includes('/') ? r.rel.slice(0, r.rel.lastIndexOf('/')) : '';
        const expected = dir ? `${dir}/${base}.tests.js` : `${base}.tests.js`;
        console.log(`| \`${r.rel}\` | \`${expected}\` |`);
      }
      console.log('');
    }

    // Convention-drift (covered, but not under standard convention)
    const driftRows = rows.filter(r =>
      r.covered && !TESTS_EXTS[0].ext.endsWith(r.conventions[0])
    );
    if (driftRows.length > 0) {
      console.log(`## ⚠ Convention-drift (${driftRows.length} files)`);
      console.log('');
      console.log(`Covered, but the pairing is under \`.test.js\` (Jest) or \`.spec.js\` (Vitest/Mocha) rather than the project's canonical \`.tests.js\`. Consider renaming to match the project standard so the audit's % stat is unambiguous.`);
      console.log('');
      console.log(`| Source file | Pairing convention |`);
      console.log(`| --- | --- |`);
      for (const r of driftRows) {
        const label = TESTS_EXTS.find(t => t.ext === r.conventions[0])?.label || r.conventions[0];
        console.log(`| \`${r.rel}\` | ${label} |`);
      }
      console.log('');
    }

    // Full catalog (all in-scope files, sorted covered-last)
    console.log(`## Full catalog (${total} source files)`);
    console.log('');
    console.log(`| Source file | Risk | Status | Convention |`);
    console.log(`| --- | --- | --- | --- |`);
    for (const r of rows) {
      const status = r.covered ? '✅ covered' : '❌ uncovered';
      const conv = r.covered
        ? (TESTS_EXTS.find(t => t.ext === r.conventions[0])?.label || r.conventions[0])
        : '—';
      console.log(`| \`${r.rel}\` | ${r.risk} | ${status} | ${conv} |`);
    }
    console.log('');
    console.log(`---`);
    console.log('');
    console.log('**Next steps**:');
    console.log('1. For each 🔴 HIGH-risk row, scaffold `${basename}.tests.js` with a happy-path test of the public API.');
    console.log('2. After Phase 8j lands, consider an ESLint rule (`require-tests-coexisting` — Phase 8j followup) that fails the build if a source file lands without a paired test in the same PR.');
    console.log('3. For ⚠ convention-drift rows, `git mv` the alt-named test to `.tests.js` so future audits rate the % high.');
  } catch (err) {
    console.error('audit-test-coverage: unexpected error:', err.message);
    process.exit(0); // reporter must never break CI
  }
}

main();
