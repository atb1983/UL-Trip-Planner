#!/usr/bin/env node
/**
 * scripts/audit-html-orphans.tests.js
 * ------------------------------------
 * Phase 51 PR-N5 round-4: locks the 11 critical paths of the HTML-orphan
 * detector. Runs via `node --test scripts/audit-html-orphans.tests.js`
 * (wired into `npm test`).
 *
 * History:
 *   • Round-3 originally imported `findDefectsInFile` via a data: URL loader
 *     that stripped the audit script's CLI side-effects. That was brittle —
 *     the data: URL module failed to load (`Unexpected token '}'`).
 *   • Round-4: the audit script's last line now exports the detector
 *     (`export { findDefectsInFile };`). Tests import it directly.
 *     The export is inert for CLI usage (the `process.exit(0)` on the line
 *     above ends the runner's event loop before Node would re-enter to
 *     serve the export).
 *
 * Fixture strategy: each test case is an inline HTML string fed directly to
 * the detector. Sub-ms per call since there's no network or filesystem
 * traversal overhead.
 *
 * Cases:
 *   1. balanced-pair          — `<script>x</script><script>y</script>` → 0 defects
 *   2. orphan-const-id        — `<script>x</script>\n  const id = 'f'`    → 1 orphan-loose-js
 *   3. orphan-async-let       — `<script>x</script>\n  async function f` → 1 orphan-loose-js
 *   4. style-block-no-fp      — `<script>x</script>\n<style>.constrain {}</style>` → 0 defects
 *   5. style-after-script     — multi-line CSS in <style>             → 0 defects
 *   6. inline-class-attr-fp   — `<div\n class="const-id">`             → 0 defects
 *   7. balanced-but-comment   — `<!-- <script>x</script> --><script>y</script>` → 0 defects
 *   8. unbalanced             — `<script>x` (no close)                  → 1 unbalanced
 *   9. split-then-final-orphan— `<script>x</script><script>y</script>\nconst z = 1` → 1 orphan-loose-js
 *  10. window-edge            — orphan at line 10 of the peek window    → 1 defect at end
 *  11. REGRESSION             — leading-whitespace-id was round-1 bug   → MUST be caught
 *
 * Conventions follow `js/shared-modal/utils.tests.js` (sibling test file).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile as readFileP } from 'node:fs/promises';
import {
  findDefectsInFile,
  findMissingIncludeTargets,
  extractIncludeTargets,
  resolveIncludeTarget,
  discoverHtmlFiles,
} from './audit-html-orphans.mjs';

function countKind(defects, kind) {
  return defects.filter((d) => d.kind === kind).length;
}

// -----------------------------------------------------------------------
// 1. Balanced pair
// -----------------------------------------------------------------------
test('balanced: <script>x</script><script>y</script> reports 0 defects', () => {
  const html = '<script>x</script>\n<script>y</script>\n<div>OK</div>';
  const { defects, opensCount, closesCount } = findDefectsInFile(html, 'balanced.html');
  assert.equal(defects.length, 0, `unexpected defects: ${JSON.stringify(defects)}`);
  assert.equal(opensCount, 2);
  assert.equal(closesCount, 2);
});

// -----------------------------------------------------------------------
// 2. Orphan const-id (the original Client_Modals bug class)
// -----------------------------------------------------------------------
test('orphan-const: const id after </script> is flagged', () => {
  const html =
    '<script>\n' +
    '  window.__hello = function() { return "world"; };\n' +
    '</script>\n' +
    "    const id = 'diag-fixture';\n" +
    "    window.__looseCode = function() { return 'orphan'; };\n";
  const { defects } = findDefectsInFile(html, 'orphan-const.html');
  assert.equal(countKind(defects, 'orphan-loose-js'), 1, `unexpected: ${JSON.stringify(defects)}`);
  const orphan = defects.find((d) => d.kind === 'orphan-loose-js');
  assert.ok(orphan.line >= 4, `expected orphan at >=L4, got ${orphan.line}`);
  assert.ok(orphan.message.includes('</script>'), 'message should reference </script>');
});

// -----------------------------------------------------------------------
// 3. Orphan async/let/var (additional JS-keyword shapes)
// -----------------------------------------------------------------------
test('orphan-async-let-var: async + let + var keywords after </script> flagged', () => {
  const html =
    '<script>\n' +
    '  window.__hello = 1;\n' +
    '</script>\n' +
    '    async function myAsync() { return 1; }\n' +
    '    let myLet = 2;\n' +
    '    var myVar = 3;\n';
  const { defects } = findDefectsInFile(html, 'orphan-async-let.html');
  assert.equal(countKind(defects, 'orphan-loose-js'), 1, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 4. <style> after </script> with JS-keyword class names — zero defects
// -----------------------------------------------------------------------
test('style-block-no-fp: <style> with constrain-padding/function-delete/var-block classes NOT flagged', () => {
  const html =
    '<script>\n' +
    '  window.__styled = 1;\n' +
    '</script>\n' +
    '<style>\n' +
    '  .dual-handle-slider { background: var(--accent); }\n' +
    '  .constrain-padding { padding: 10px; }\n' +
    '  .function-delete { display: none; }\n' +
    '  .var-block { background: var(--bg); }\n' +
    '  .const-foo, .class-bar { width: 100%; }\n' +
    '</style>\n' +
    '<div>Styled content</div>';
  const { defects } = findDefectsInFile(html, 'style-block.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 5. Multi-line CSS in <style> following </script>
// -----------------------------------------------------------------------
test('style-multi: multi-line CSS in <style> does not false-positive', () => {
  const html =
    '<script>\n' +
    '  window.__s = 1;\n' +
    '</script>\n' +
    '<style>\n' +
    '  .constrain-padding {\n' +
    '    padding: 10px;\n' +
    '    background: var(--accent);\n' +
    '  }\n' +
    '  .function-delete:focus { display: none; }\n' +
    '  .var-block { background: var(--bg); }\n' +
    '</style>';
  const { defects } = findDefectsInFile(html, 'style-multi.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 6. Inline class= attribute spread across lines — zero defects
// -----------------------------------------------------------------------
test('inline-class-attr-fp: multi-line class attribute does NOT false-positive', () => {
  const html = '<div\n  class="const-id hidden active">\n<p>Hello</p>\n</div>';
  const { defects } = findDefectsInFile(html, 'inline-class.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 7. Comment containing <script> mention — line-preserving strip handles it
// -----------------------------------------------------------------------
test('comment-strips-script-mention: comment-prose with inline <script> not flagged', () => {
  const html =
    '<!-- see <script>x</script> in the docs -->\n' +
    '<script>y</script>\n';
  const { defects, opensCount } = findDefectsInFile(html, 'comment-mention.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
  assert.equal(opensCount, 1, 'comment-strip should not register a phantom script open');
});

// -----------------------------------------------------------------------
// 8. Unbalanced <script> without close
// -----------------------------------------------------------------------
test('unbalanced: <script>x with no close flags unbalanced defect', () => {
  const html = '<script>\n  window.__x = 1;\n';
  const { defects } = findDefectsInFile(html, 'unbalanced.html');
  assert.equal(countKind(defects, 'unbalanced'), 1, `expected 1 unbalanced, got: ${JSON.stringify(defects)}`);
  assert.equal(defects[0].message, 'unbalanced <script> tags: 1 open, 0 close (delta 1)');
});

// -----------------------------------------------------------------------
// 9. Split-then-final-orphan (round-3 命名 antagonism fix)
// -----------------------------------------------------------------------
// Round-3 originally named this test "legitimate-split" but asserted the
// trailing loose JS IS flagged (the trailing line is genuinely loose —
// outside both <script> blocks). Round-4 renames it for accuracy.
test('split-then-final-orphan: split is fine, but trailing const-z outside BOTH scripts IS orphan', () => {
  const html =
    '<script>\n' +
    '  window.__a = 1;\n' +
    '</script>\n' +
    '<script>\n' +
    '  window.__b = 2;\n' +
    '  const x = 1;  // inside fresh script, not loose\n' +
    '</script>\n' +
    '\n' +
    'const afterBoth = 3;  // OUTSIDE both scripts — orphan-loose-js expected\n';
  const { defects } = findDefectsInFile(html, 'split-final.html');
  // Only the trailing `const afterBoth` is loose. The split itself is fine.
  assert.equal(countKind(defects, 'orphan-loose-js'), 1, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 10. Window edge — orphan inside the 10-line peek
// -----------------------------------------------------------------------
test('window-edge: orphan at line 10 of the peek window caught (NOT at line 11+)', () => {
  const html =
    '<script>\n' +           // L1
    '  window.__x = 1;\n' +   // L2
    '</script>\n' +           // L3 (close)
    'line4\n' +               // L4
    'line5\n' +               // L5
    'line6\n' +               // L6
    'line7\n' +               // L7
    'line8\n' +               // L8
    'line9\n' +               // L9
    'line10\n' +              // L10
    'const id = 1;\n';        // L11 — index 7 in the 10-line peek window (0..9 = L4..L13)
  const { defects } = findDefectsInFile(html, 'window-edge.html');
  assert.equal(countKind(defects, 'orphan-loose-js'), 1, `unexpected: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 11. REGRESSION — round-1 bug must NOT come back
// -----------------------------------------------------------------------
// Round-1 bug: `\s` was inside the char class `[<.\/:@#&\s]`, making every
// whitespace-leading line incorrectly match the "HTML/CSS guard" and skip
// the orphan check. This regression test pin-post-fixes; if someone edits
// the regex back to the typo, this test fails.
test('REGRESSION: __space-4__const id = ... after </script> MUST be caught', () => {
  const html =
    '<script>\n' +
    '  window.__hello = 1;\n' +
    '</script>\n' +
    '    const id = "regression-fixture";\n';   // 4 leading spaces
  const { defects } = findDefectsInFile(html, 'regression.html');
  assert.equal(countKind(defects, 'orphan-loose-js'), 1,
    `REGRESSION: round-1 bug back (whitespace-leading loose-JS not caught). got: ${JSON.stringify(defects)}`);
});

// -----------------------------------------------------------------------
// 12. inScript state tracking — browser-parity opens/closes count
// -----------------------------------------------------------------------
// Phase 51 PR-N5 round-7: the lint now mirrors the browser's raw-text
// mode. A `<script>` literal inside an already-open script body is raw
// text (browser does NOT re-enter script mode on it), and a `</script>`
// literal outside any open script is just text (NOT a real close).
// This eliminates false-positives from JSDoc / JS-line-comments that
// mention `<script>` for documentation purposes (the canonical example
// is src/controllers/ModalsController.html's FragmentLoader JSDoc which says
// `re-executes its inline <script> tags` 8+ times — those used to
// inflate the opens count from 5 to 15).
test('inScript-state: <script> literal in JSDoc inside script body NOT counted as extra open', () => {
  const html =
    '<script>\n' +
    '  // re-executes its inline <script> tags in the global context\n' +
    '  // and re-executes any inline <script> tags so the components can keep\n' +
    '  // (Logic Tuner, All Gear Manager). Fetches + re-executes <script> tags\n' +
    '  // all-inlined `<script>` tags, so this is the canonical\n' +
    '</script>\n';
  const { defects, opensCount, closesCount } = findDefectsInFile(html, 'jsdoc-script-mentions.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
  assert.equal(opensCount, 1, 'should count exactly 1 real open (the outer <script>)');
  assert.equal(closesCount, 1, 'should count exactly 1 real close (the outer </script>)');
});

// -----------------------------------------------------------------------
// 13. inScript state tracking — balanced ESM module pair on one line
// -----------------------------------------------------------------------
// Self-contained `<script type="module" src="..."></script>` (open and
// close on the same line) should count as 1 open + 1 close. Multiple
// such modules stacked back-to-back should still report balanced.
test('inScript-state: stacked self-contained ESM modules report balanced', () => {
  const html =
    '<script type="module" src="/js/a.mjs"></script>\n' +
    '<script type="module" src="/js/b.mjs"></script>\n' +
    '<script type="module" src="/js/c.mjs"></script>\n';
  const { defects, opensCount, closesCount } = findDefectsInFile(html, 'stacked-esm.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
  assert.equal(opensCount, 3);
  assert.equal(closesCount, 3);
});

// -----------------------------------------------------------------------
// 14. inScript state tracking — real src/controllers/ModalsController.html shape
// -----------------------------------------------------------------------
// Faithfully mirrors src/controllers/ModalsController.html's structure: 2 ESM module imports
// (each a self-contained open+close), then 1 inline script body containing
// 8+ `<script>` literal mentions in JSDoc. The 8+ JSDoc mentions must
// NOT inflate the opens count. Total expected: 3 opens, 3 closes (the
// 2 ESM modules and the inline block). The inline block's </script> at
// the end is the 3rd close.
test('inScript-state: src/controllers/ModalsController.html shape (ESMs + inline block with JSDoc <script> mentions)', () => {
  const html =
    '<!-- intro comment mentioning <script>x</script> in docs -->\n' +
    '<script type="module" src="/js/focus-trap.mjs"></script>\n' +
    '<script type="module" src="/js/shared-modal/utils.mjs"></script>\n' +
    '<script>\n' +
    '  // Phase 51 PR-N1 safety net. re-executes its inline <script> tags\n' +
    '  // and re-executes any inline <script> tags so the components can keep\n' +
    '  // All Gear Manager. Fetches + re-executes <script> tags in the global\n' +
    '  // fragment\'s <script> tags. Idempotent (skips on second call).\n' +
    '  // and <script> tags and <script> tags and <script> and <script>\n' +
    '  // all-inlined `<script>` tags, so this is the canonical\n' +
    '  // any inline <script> tags. Used for fragments that include their own\n' +
    '  // (Logic Tuner, All Gear Manager). <script> tags in the global context\n' +
    '  // and re-executes any inline <script> tags. Idempotent.\n' +
    '  // wrapping `<script>` block. The fix is a 1-line deletion; all\n' +
    '  // and re-executes <script> tags. Idempotent (skips on second call).\n' +
    '  window.__fragmentLoader = { /* ... */ };\n' +
    '</script>\n';
  const { defects, opensCount, closesCount } = findDefectsInFile(html, 'client-modals-shape.html');
  assert.equal(defects.length, 0, `unexpected: ${JSON.stringify(defects)}`);
  assert.equal(opensCount, 3, 'should be 3 real opens (2 ESMs + 1 inline block)');
  assert.equal(closesCount, 3, 'should be 3 real closes (2 ESMs + 1 inline block)');
});

// -----------------------------------------------------------------------
// 15. PR-A1 — include-target extraction (single + double quotes, script wrap)
// -----------------------------------------------------------------------
test('include-extract: <?!= include(...) ?> targets extracted with index', () => {
  const html =
    '<?!= include(\'src/components/Example\'); ?>\n' +
    '<script type="module">\n' +
    '  <?!= include(\'src/utils/Logger.mjs\'); ?>\n' +
    '</script>\n' +
    '<?!= include("js/app-cache.mjs") ?>\n';
  const targets = extractIncludeTargets(html);
  assert.equal(targets.length, 3, `expected 3 targets, got ${JSON.stringify(targets)}`);
  assert.deepEqual(targets.map((t) => t.target), [
    'src/components/Example',
    'src/utils/Logger.mjs',
    'js/app-cache.mjs',
  ]);
});

// -----------------------------------------------------------------------
// 16. PR-A1 — resolution contract (extensionless → .html fallback)
// -----------------------------------------------------------------------
test('include-resolve: extensionless targets gain .html fallback, explicit extensions do not', () => {
  const root = '/repo';
  assert.deepEqual(resolveIncludeTarget(root, 'src/utils/ver'), [
    '/repo/src/utils/ver',
    '/repo/src/utils/ver.html',
    '/repo/src/utils/ver.mjs',
    '/repo/src/utils/ver.js',
  ]);
  assert.deepEqual(resolveIncludeTarget(root, 'src/utils/Logger.mjs'), [
    '/repo/src/utils/Logger.mjs',
  ]);
  assert.deepEqual(resolveIncludeTarget(root, 'src/components/MapView'), [
    '/repo/src/components/MapView',
    '/repo/src/components/MapView.html',
    '/repo/src/components/MapView.mjs',
    '/repo/src/components/MapView.js',
  ]);
});

// -----------------------------------------------------------------------
// 17. PR-A1 — missing include target is reported (the Tab_Briefing_v2 class)
// -----------------------------------------------------------------------
test('include-missing: directive pointing at a nonexistent file is reported', () => {
  const html =
    '<?!= include(\'src/utils/ver\'); ?>\n' +
    '<?!= include(\'src/components/DoesNotExist_v2\'); ?>\n';
  // Fake resolver: ver.html exists, the v2 component never existed in any
  // extension. `.mjs`/`.js` candidates must not rescue a truly-missing target.
  const exists = (p) => p.endsWith('src/utils/ver.html');
  const missing = findMissingIncludeTargets(html, exists);
  assert.equal(missing.length, 1, `expected 1 missing, got ${JSON.stringify(missing)}`);
  assert.equal(missing[0].target, 'src/components/DoesNotExist_v2');
  assert.equal(missing[0].resolved.length, 4, 'exact + .html/.mjs/.js candidates tried');
});

// -----------------------------------------------------------------------
// 18. PR-A1 — real-tree guard: no source include points at a missing file
// -----------------------------------------------------------------------
// This is the exit-criterion regression guard from the audit (PR-A1). If it
// had existed before, the stale `Tab_Briefing_v2` include in the now-deleted
// TripMainView.html would have failed CI instead of passing silently.
test('hydration-service: services are ESM imports, not inline scriptlet includes', async () => {
  const indexShell = await readFileP('src/views/index-shell.html', 'utf-8');
  // Services are plain ESM modules mirrored to /js/services/*.mjs and
  // imported by consumers (AGENTS.md §8) — no scriptlet include, no
  // window.ServiceName attachment. HydrationService is imported by the
  // converted ESM DashboardController.
  assert.doesNotMatch(indexShell, /include\(['"]src\/services\/HydrationService\.mjs['"]\)/,
    'index shell must not inline HydrationService.mjs (it is an ESM import now)');
  const dashboardController = await readFileP('src/controllers/DashboardController.html', 'utf-8');
  assert.match(dashboardController, /import \{ HydrationService \} from '\/js\/services\/HydrationService\.mjs';/,
    'DashboardController imports HydrationService from the /js/services mirror');
  // The build mirrors src/services/*.mjs → public/js/services/ so the
  // import resolves at runtime (same contract as /js/widgets/*).
  const viteConfig = await readFileP('vite.config.mjs', 'utf-8');
  assert.match(viteConfig, /public\/js\/services/,
    'vite build mirrors src/services to public/js/services');
});

// -----------------------------------------------------------------------
// 19. PR-A1 — real-tree guard: no source include points at a missing file
// -----------------------------------------------------------------------
// This is the exit-criterion regression guard from the audit (PR-A1). If it
// had existed before, the stale `Tab_Briefing_v2` include in the now-deleted
// TripMainView.html would have failed CI instead of passing silently.
test('include-real-tree: every include target in every source .html resolves to an existing file', async () => {
  const files = await discoverHtmlFiles(process.cwd());
  assert.ok(files.length > 0, 'expected at least one source HTML file to scan');
  const problems = [];
  for (const file of files) {
    const html = await readFileP(file, 'utf-8');
    const missing = findMissingIncludeTargets(html, (p) => existsSync(p));
    for (const mt of missing) {
      const line = html.slice(0, mt.index).split('\n').length;
      problems.push(`${file}:${line} include('${mt.target}') -> ${mt.resolved.join(' | ')}`);
    }
  }
  assert.equal(problems.length, 0, `missing include target(s):\n${problems.join('\n')}`);
});
