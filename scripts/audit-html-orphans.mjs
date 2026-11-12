#!/usr/bin/env node
/**
 * scripts/audit-html-orphans.mjs
 * -------------------------------
 * Structural HTML lint: walks every source .html file looking for tag-level
 * defects that would break parse5 / browsers in raw-text mode. Runs in <50ms
 * for a 60-file scan via a state-machine walker (no dep, no V8 spin-up, no
 * parse5 import — the regex set is intentionally narrow, matching exactly
 * the bug class that Phase 51 PR-N3/PR-N4 introduced).
 *
 * Defects caught:
 *   1. Orphan `</script>` followed by loose JavaScript (a `</script>` not
 *      followed by a re-opened `<script>` and then prose with a JS-shaped
 *      token — `const`, `let`, `var`, `function`, or `window.X = ...`).
 *      This is the bug class src/controllers/ModalsController.html had at line 768: an orphan
 *      `</script>` left ~1500 lines of loose function bodies outside any
 *      script wrapper, which parse5 then read as opaque HTML and choked on
 *      the JS `<` operator chars inside the password handler.
 *   2. Unbalanced `<script>` vs `</script>` tags per file (an indirect
 *      indicator that some script body is split across captures).
 *   3. GAS include target missing (PR-A1): every `<?!= include('X') ?>`
 *      directive must resolve to an existing source file (`X` itself, or
 *      `X.html` when no extension is given — matching the build helper's
 *      fallback). The stale `src/components/Tab_Briefing_v2` include in the
 *      now-deleted `src/views/TripMainView.html` was the canonical
 *      regression: `audit:html-orphans` previously proved structure but
 *      not that include targets exist. This check closes that gap.
 *
 * Defects deliberately NOT caught (deferred to other audits):
 *   • `<X` patterns INSIDE comments → see scripts/check-parse5-fragile.mjs
 *     (which handles <!-- ... --> + JS /* ... *\/ block-comments with
 *     start-of-line constraint for // line-comments).
 *   • V8 SyntaxError on script bodies → see scripts/check-inline-scripts.mjs
 *     (which runs new vm.Script() on every inline body).
 *
 * Why three lints side-by-side instead of one combined?
 *   • Separation of concerns: each lint addresses one bug class with one
 *     precision, so a regression's source is unambiguous in CI output.
 *   • Different cost profiles: orphan-walk is sub-50ms; vm.Script is ~50ms
 *     per body; the comment-lint is regex-only. Running cheaper lints
 *     first short-circuits the heavier ones when an upstream defect is
 *     present (this script can detect the orphan pattern in the time
 *     vm.Script spends on its first parse).
 *
 * Usage:
 *   node scripts/audit-html-orphans.mjs                           # all .html src
 *   node scripts/audit-html-orphans.mjs path/a.html path/b.html   # explicit list
 *   npm run audit:html-orphans                                    # via package.json
 *
 * Exits 0 on all-pass, 1 on any defect.
 *
 * Skipped paths (always):
 *   - node_modules/, .git/, .kilo/    (not project source)
 *   - public/index.html               (the bundle; covered by npm run build)
 */

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// PR-A1: reuse the build pipeline's canonical comment-aware pre-processor so
// include-target detection behaves EXACTLY like the real build: doc-style
// `<?!= include(...) ?>` examples inside HTML/JS comments (e.g. the
// `include('PluginCatalog.generated')` JSDoc in PluginsManager.html or the
// `include('...')` placeholder in Onboarding_Shell.html) are escaped and
// never treated as real directives.
import { escapeIncludeDirectivesInComments } from '../server/legacy/template-strip-helpers.mjs';

// ---------------------------------------------------------------------------
// File discovery
// ---------------------------------------------------------------------------
const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SKIP_PATHS = new Set([
  resolve(projectRoot, 'public/index.html'),  // bundle — covered at build time
]);
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', '.kilo', 'tmp', 'dist', 'build', '.next']);

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const targetFiles = argv.length > 0
  ? argv.map(f => resolve(process.cwd(), f))
  : await discoverHtmlFiles(projectRoot);

if (targetFiles.length === 0) {
  console.error('audit-html-orphans: no .html files found.');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Strip HTML comments but PRESERVE NEWLINE COUNT so any line numbers we
// report stay accurate. Mirrors check-inline-scripts.mjs exactly so the
// two lints agree on what line an issue lives on.
// ---------------------------------------------------------------------------
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
function stripHtmlCommentsPreservingLines(html) {
  return html.replace(HTML_COMMENT_RE, (match) => {
    const newlines = (match.match(/\n/g) || []).length;
    return '\n'.repeat(newlines);
  });
}

// ---------------------------------------------------------------------------
// Defect detection: state-machine walk
// ---------------------------------------------------------------------------
const SCRIPT_OPEN_RE  = /<script\b[^>]*>/gi;
const SCRIPT_CLOSE_RE = /<\/script\s*>/gi;
const STYLES_OPEN_RE  = /<style\b[^>]*>/gi;
const STYLES_CLOSE_RE = /<\/style\s*>/gi;

// ── GAS include-target resolution (PR-A1) ───────────────────────────────
// The build-time include helper accepts `include('X')` and falls back to
// `X.html` when no extension is present (see AGENTS.md §1.3). In practice
// the source tree also carries extensionless includes that resolve to
// `.mjs`/`.js` files (`savedLocationView` → `savedLocationView.js`,
// `HydrationService` → `HydrationService.mjs`), so the audit tries the
// full candidate list: exact → `.html` → `.mjs` → `.js`. A genuinely
// missing target (the deleted `Tab_Briefing_v2` class) still fails no
// matter which extension is tried.
// The leading `<` is REQUIRED: `escapeIncludeDirectivesInComments` turns a
// comment example into `&lt;?!= include('X') ?>`, and requiring the raw `<`
// prefix is what stops that escaped text from matching (mirrors the build's
// own `/<\?!= include\(.../` regex).
const INCLUDE_DIRECTIVE_RE = /<\?!= include\(['"]([^'"]+)['"]\)/g;

/**
 * Extract every GAS include target from an HTML source string.
 *
 * The raw HTML is first passed through the build pipeline's
 * `escapeIncludeDirectivesInComments` so directive examples written inside
 * HTML/JS comments are excluded (the build resolves them the same way).
 * Escaping inserts no newlines, so the reported `index` still maps to the
 * original source line via newline counting.
 * @param {string} html
 * @returns {Array<{target: string, index: number}>}
 */
function extractIncludeTargets(html) {
  const scanned = escapeIncludeDirectivesInComments(html);
  const out = [];
  for (const m of scanned.matchAll(INCLUDE_DIRECTIVE_RE)) {
    out.push({ target: m[1], index: m.index });
  }
  return out;
}

/**
 * Candidate absolute paths for an include target, in resolution order.
 * Extensionless targets are tried with `.html`, `.mjs`, and `.js` suffixes
 * (the source tree uses all three in practice; see the note above).
 * @param {string} projectRoot
 * @param {string} target
 * @returns {string[]}
 */
function resolveIncludeTarget(projectRoot, target) {
  const candidates = [join(projectRoot, target)];
  const hasExtension = /\.(html|mjs|js)$/i.test(target);
  if (!hasExtension) {
    candidates.push(
      join(projectRoot, target + '.html'),
      join(projectRoot, target + '.mjs'),
      join(projectRoot, target + '.js'),
    );
  }
  return candidates;
}

/**
 * Pure include-target check. Returns the directives whose target does not
 * resolve to an existing file, with the candidate paths tried.
 * @param {string} html
 * @param {(absPath: string) => boolean} exists  injected filesystem predicate
 * @returns {Array<{target: string, index: number, resolved: string[]}>}
 */
function findMissingIncludeTargets(html, exists) {
  return extractIncludeTargets(html)
    .map(({ target, index }) => ({
      target,
      index,
      resolved: resolveIncludeTarget(projectRoot, target),
    }))
    .filter(({ resolved }) => !resolved.some((p) => exists(p)));
}

/**
 * JS-shape detector: matches a single line that LOOKS like JS code (not HTML
 * markup). The pattern is a SIMPLE word-boundary test on common JS keywords;
 * the keyword itself is enough to flag the line (no trailing `(=` / EOL
 * constraint, because in practice loose code looks like `const id = '...'`
 * with arbitrary RHS shape — a regex that required `\s*[=(]|$` after the
 * keyword would miss `const id`, `let name`, `var x` and only catch the
 * trivial shapes like `const y =` or `function z(...)`). The line-strip
 * (whitespace-trim) + HTML/CSS-shape filter below are what guard against
 * CSS-keyword collisions like `constrain-padding: 10px;` (the leading
 * indent + colon-equals pattern excludes CSS).
 */
const JS_SHAPE_LINE_RE =
  /\b(?:const|let|var|function|async|class|window\.[A-Za-z_$])/;

/**
 * HTML/CSS-shape detector: markers whose presence in a line indicates the
 * content is NOT loose JS even if a JS-shape word is also present (e.g. a
 * class attribute spread across lines `class="hidden active"` on its own
 * line, or a `<style>` block opening). The character class deliberately
 * EXCLUDES `\s` — a stray `\s` in the class (round-1 bug) made every
 * whitespace-leading line match, suppressing orphan detection on lines like
 * `    const id = '...'` whose indent put them falsely inside the guard.
 * Round-2 fix: explicit character set without whitespace; HTML shapes that
 * happen to start with whitespace and a `>` (output-notation HTML, very
 * rare) are addressed by the line trim check in the walker instead.
 */
const HTML_OR_CSS_SHAPE_RE = /^\s*[<.\/:@#&]|<\s*\/\s*style|^\s*@|\bstyle\s*=|\bclass\s*=/;

/**
 * Count REAL <script>/</script> pairs the way the browser's raw-text
 * parser does: only count an `<script>` open when NOT already inside an
 * open script block, and only count a `</script>` close when INSIDE an
 * open script block. A `<script>` literal in a script body (e.g. JSDoc,
 * JS line-comment, `//`, or template-string-in-comment) is raw text and
 * the browser does NOT re-enter script mode on it. A `</script>`
 * literal outside any open script is just text and is NOT a real close.
 *
 * Why this mirrors the browser (and why a comment-strip would be wrong):
 * The HTML5 raw-text algorithm at https://html.spec.whatwg.org/parsing/
 * #rawtext-state says the parser only exits the raw-text state on the
 * literal `</script>` token (in case-insensitive form). It does NOT
 * understand JS comments or template literals, so a `</script>` text
 * inside a `//` comment IS a real close from the browser's perspective
 * (this is the src/controllers/ModalsController.html L775 bug class). Stripping JS
 * comments before counting would mask that very bug. State-tracking
 * preserves it: the L775 literal-close is counted as a real close
 * (we're in script mode at that point), the script mode flips off, and
 * the orphan-loose-js detector below then flags the loose JS that
 * follows.
 *
 * @param {string} html
 * @returns {{ opens: RegExpMatchArray[], closes: RegExpMatchArray[] }}
 */
function countRealScriptTags(html) {
  const opens = [];
  const closes = [];
  // One combined regex with alternation — we walk in source order so the
  // state machine sees opens and closes interleaved correctly even when
  // they share a line (e.g. `<script ...></script>` self-contained on one
  // line, or a close that fires before the next open on the next line).
  const re = /<script\b[^>]*>|<\/script\s*>/gi;
  let inScript = false;
  for (const m of html.matchAll(re)) {
    if (m[0].charCodeAt(1) === 47 /* '/' */) {
      // Close tag: only count if we're in a script.
      if (inScript) {
        closes.push(m);
        inScript = false;
      }
    } else {
      // Open tag: only count if we're NOT in a script.
      if (!inScript) {
        opens.push(m);
        inScript = true;
      }
    }
  }
  return { opens, closes };
}

/**
 * Walk one file's lines tracking:
 *   • scriptTagDepth: number of unclosed <script> tags at this line
 *   • mostRecentScriptOpen: line of the last <script> open (for diagnostics)
 *
 * Whenever scriptTagDepth transitions from > 0 to exactly 0 (i.e. a
 * closing tag fired) AND the next 1-10 lines contain a JS-shape line that
 * is NOT itself inside a new <script> block, that's an orphan defect.
 */
function findDefectsInFile(html, fileRel) {
  const cleanHtml = stripHtmlCommentsPreservingLines(html);

  // Count opens vs closes the way the browser's raw-text parser does: a
  // `<script>` literal inside an already-open script body is raw text
  // (the browser does NOT re-enter script mode on it), and a `</script>`
  // literal outside any open script is just text. This eliminates
  // false-positives from JSDoc / JS-line-comments / template-literal-
  // in-comment that mention `<script>` for documentation purposes (the
  // canonical example is src/controllers/ModalsController.html's FragmentLoader JSDoc which
  // says `re-executes its inline <script> tags` 8+ times).
  //
  // The actual bug class — a literal `</script>` text in raw text mode
  // that the browser DOES treat as a close (e.g. src/controllers/ModalsController.html L775
  // before the source-level `<\/script>` escape) — is STILL caught:
  // countRealScriptTags sees we're in a script at the literal-close
  // position, decrements inScript, and counts it as a real close. The
  // resulting depth-0 + subsequent-JS-shape-lines is then flagged by
  // the orphan-loose-js detector below.
  const { opens: realOpens, closes: realCloses } = countRealScriptTags(cleanHtml);
  const opens  = realOpens;
  const closes = realCloses;
  const opensCount  = opens.length;
  const closesCount = closes.length;

  const defects = [];

  // DEFECT 1: unbalanced script tags. Doesn't have to mean a parse5
  // hazard (a self-closing <script/> is invalid HTML5; ref-quote trimming
  // edge cases exist), but it's a smell — flag with low severity so the
  // developer notices on the next refactor.
  if (opensCount !== closesCount) {
    defects.push({
      kind: 'unbalanced',
      line: 1,
      col: 1,
      message: `unbalanced <script> tags: ${opensCount} open, ${closesCount} close (delta ${opensCount - closesCount})`
    });
  }

  // DEFECT 2: orphan </script> followed by loose JS.
  //
  // Walk the file's lines; whenever we see a </script> close, peek ahead
  // up to 10 lines. Flag if any line in that window matches JS_SHAPE_LINE_RE
  // (and isn't already inside a re-opened <script> block). We also track
  // <style> depth so a `<script>` followed by a `<style>` block doesn't
  // trigger the orphan check on CSS class names.
  //
  // Phase 51 PR-N5 round-3: explicit in-style tracking added so the
  // src/components/StartDateSelection.html case (orphan+style-block) is
  // correctly excluded. See scripts/audit-html-orphans.tests.js for the
  // locked-in fixtures.
  const lines = cleanHtml.split('\n');
  let inScriptDepth = 0;
  let inStyleDepth  = 0;
  let lastCloseLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    for (const m of line.matchAll(SCRIPT_OPEN_RE)) {
      inScriptDepth++;
    }
    for (const m of line.matchAll(SCRIPT_CLOSE_RE)) {
      if (inScriptDepth > 0) {
        inScriptDepth--;
        lastCloseLine = lineNo;
      }
    }
    for (const m of line.matchAll(STYLES_OPEN_RE)) {
      inStyleDepth++;
    }
    for (const m of line.matchAll(STYLES_CLOSE_RE)) {
      if (inStyleDepth > 0) {
        inStyleDepth--;
      }
    }
    if (lastCloseLine === lineNo && inScriptDepth === 0 && inStyleDepth === 0) {
      // We just closed a script and we're NOT inside a <style> block.
      // Peek the next 10 lines for loose JS. We track <style> depth INTO
      // the peek window too — a fresh <style> open on a line inside the
      // window means subsequent CSS body lines (which can contain `var`
      // / `function` / `const` substrings) are NOT loose JS.
      const window = lines.slice(i + 1, i + 11);
      let winStyleDepth = inStyleDepth;
      const looseIdx = window.findIndex((L) => {
        for (const m of L.matchAll(STYLES_OPEN_RE)) winStyleDepth++;
        for (const m of L.matchAll(STYLES_CLOSE_RE)) {
          if (winStyleDepth > 0) winStyleDepth--;
        }
        if (winStyleDepth > 0) return false;
        return JS_SHAPE_LINE_RE.test(L) && L.trim() && !HTML_OR_CSS_SHAPE_RE.test(L);
      });
      if (looseIdx !== -1) {
        const looseLine = window[looseIdx];
        const looseAbs = lineNo + looseIdx + 1;
        // Verify there isn't a re-opened <script> between us and the loose
        // code. If there is, this isn't an orphan (it's a valid split).
        const splitOpen = window.slice(0, looseIdx).some((L) => /<script\b/.test(L));
        if (!splitOpen) {
          defects.push({
            kind: 'orphan-loose-js',
            line: looseAbs,
            col: 1,
            message:
              `</script> at L${lineNo} followed by loose JS at L${looseAbs}; ` +
              `parse5 reads the trailing JS as opaque HTML. Snippet: ` +
              `"${looseLine.trim().slice(0, 80)}"`
          });
        }
      }
      lastCloseLine = -1; // reset: don't re-flag on every successive loose line
    }
  }

  return { opensCount, closesCount, defects };
}

// ---------------------------------------------------------------------------
// File walker
// ---------------------------------------------------------------------------
async function discoverHtmlFiles(root) {
  const out = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch { return; }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIR_NAMES.has(e.name)) continue;
        await walk(full);
      } else if (e.isFile() && e.name.endsWith('.html')) {
        if (SKIP_PATHS.has(full)) continue;
        out.push(full);
      }
    }
  }
  await walk(root);
  out.sort();
  return out;
}

// ---------------------------------------------------------------------------
// Main scan loop
// ---------------------------------------------------------------------------
// Phase 51 PR-N5 round-6: gate the CLI block behind the canonical ESM
// "only run when this file is the entry script" guard. `pathToFileURL`
// canonicalizes `process.argv[1]` to a `file://` URL (handles both
// relative and absolute paths on macOS/Linux/Windows), so the guard
// matches correctly regardless of how the script was invoked. Without
// this, simply `import`-ing the module from the test file would fire
// the CLI scan as a side-effect and `process.exit(1)`-kill the test
// process on real source defects.
// `process.argv[1]` is undefined when this module is imported programmatically
// (e.g. `node -e "import('./audit-html-orphans.mjs')..."`), so guard before
// calling pathToFileURL — otherwise the CLI block throws at import time.
const IS_CLI_INVOCATION = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runCli();
}

async function runCli() {
  let totalFiles   = 0;
  let failedFiles  = 0;
  const failures = [];

  for (const file of targetFiles) {
    totalFiles++;
    let html;
    try {
      html = await readFile(file, 'utf-8');
    } catch (e) {
      console.error(`✗ ${relative(projectRoot, file)}: ${e.message}`);
      failedFiles++;
      continue;
    }
    const { defects, opensCount, closesCount } = findDefectsInFile(html, file);
    // PR-A1: missing-include-target check — a directive pointing at a
    // deleted/renamed source file would silently 404 at build time.
    const missingTargets = findMissingIncludeTargets(html, (p) => existsSync(p));
    for (const mt of missingTargets) {
      const line = html.slice(0, mt.index).split('\n').length;
      defects.push({
        kind: 'missing-include-target',
        line,
        col: 1,
        message: `include target '${mt.target}' does not exist (tried: ${mt.resolved.join(', ')})`,
      });
    }
    const rel = relative(projectRoot, file);
    if (defects.length === 0) {
      process.stdout.write(`✓ ${rel} (${opensCount} script, balanced)\n`);
      continue;
    }
    failedFiles++;
    failures.push({ file: rel, defects });
    console.error(`✗ ${rel} (${defects.length} defect${defects.length === 1 ? '' : 's'}; ${opensCount} script open, ${closesCount} close)`);
    for (const d of defects) {
      console.error(`    ${d.line}:${d.col}  [${d.kind}] ${d.message}`);
    }
  }

  console.log('');
  console.log(`Scanned ${totalFiles} source HTML file(s).`);

  if (failedFiles > 0) {
    console.error('');
    console.error(`✗ ${failedFiles} file(s) have orphan-</script> or unbalanced-script defects.`);
    console.error('  Fix suggestions:');
    console.error('    • A </script> followed by loose JS indicates an accidentally-split <script> block.');
    console.error('    • Move the </script> tag AFTER the last loose-JS line so everything stays inside one block.');
    console.error('    • If intentional, wrap the loose code in a fresh <script>...</script> block with explanatory comment.');
    console.error('    • See Phase 51 PR-N5 commit message for the canonical pattern.');
    process.exit(1);
  }

  console.log(`✓ No orphan-</script>, unbalanced-script, or missing-include-target defects found.`);
  process.exit(0);
}

// Phase 51 PR-N5 round-4: export findDefectsInFile so the unit tests
// (scripts/audit-html-orphans.tests.js) can import it directly via the
// standard ESM `import { findDefectsInFile } from './audit-html-orphans.mjs'`
// path. The function remains pure: takes (html, fileRel) and returns
// { opensCount, closesCount, defects: [...] }.
export { findDefectsInFile, findMissingIncludeTargets, extractIncludeTargets, resolveIncludeTarget, discoverHtmlFiles };
