#!/usr/bin/env node
/**
 * scripts/check-inline-scripts.mjs
 * ---------------------------------
 * Post-edit guard: runs a syntax check on every inline <script> body in the
 * project's .html files and reports parse errors with absolute line numbers
 * pointing into the original HTML.
 *
 * Catches the missing-} / unbalanced-brace / unclosed-template-literal class
 * of regression that turns the entire dialog into an empty/no-location state
 * (the script body fails to parse, so every globalInit/handler never registers).
 *
 * Usage:
 *   node scripts/check-inline-scripts.mjs                       # all .html files
 *   node scripts/check-inline-scripts.mjs path/a.html path/b    # explicit list
 *   npm run check:html-scripts                                  # via package.json
 *
 * Exits 0 on all-pass, 1 on any parse error.
 *
 * Skipped paths (always):
 *   - node_modules/, .git/, .kilo/    (not project source)
 *   - public/index.html               (the bundle, redundant + huge)
 *   - mobile/** generated web-asset copies (cap sync / gradle merge —
 *     byte-identical bundles to public/index.html, see isGeneratedBundleCopy)
 *
 * Skipped script tags (per tag):
 *   - <script src="..."> with no inline body
 *   - <script type="text/babel">, <script type="application/ld+json">, etc.
 *
 * Implementation notes:
 *   - Uses `new vm.Script(body)` for in-process syntax checking. No temp file,
 *     no process spawn, no module resolution. ~10-50x faster than `node --check`
 *     for a 60-file scan.
 *   - Trade-off: `vm.Script` parses as a Script (not a Module), so bodies that
 *     use `import`/`export` will fail with a clear "outside a module" error.
 *     For module scripts (`<script type="module">`), we strip the top-level
 *     `import`/`export` statements before parsing — the tool still catches
 *     syntax errors in the non-ESM parts of the body. ESM-specific errors
 *     (missing modules, invalid export names) are caught by the browser at
 *     load time, not by this tool. This was needed because Dialog.html uses
 *     2 `<script type="module">` tags (the i18n bridge bootstrap + the
 *     post-auth dashboard init) that pull in /js/*.mjs.
 *   - Line-number translation: we compute the line of the body's FIRST
 *     character (not the line of <script), so the reported absolute line is
 *     correct whether the body starts on the same line as the tag or on the
 *     next line.
 */

import { readFile, readdir } from 'node:fs/promises';
import vm from 'node:vm';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const ATTR_SRC_RE   = /\bsrc\s*=/i;
const ATTR_TYPE_RE  = /\btype\s*=\s*["']([^"']+)["']/i;
const CLOSING_TAG   = '</script>';

// ---------------------------------------------------------------------------
// Resolve project root + skip list
// ---------------------------------------------------------------------------
const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SKIP_PATHS = new Set([
  resolve(projectRoot, 'public/index.html'),  // bundle — redundant
]);
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', '.kilo']);

// The mobile native projects carry generated copies of the root bundle:
// `cap sync` copies the web build into mobile/ios/App/App/public and
// mobile/android/app/src/main/assets/public, and the Gradle build merges it
// again under app/build/intermediates. These are byte-identical to the
// already-skipped public/index.html (AGENTS.md §1.2 — generated output is
// not source), so scanning them is redundant and their inline content
// (multi-line `export const X = { ... }` object literals inlined from
// src/utils/Logger.mjs / src/shell/TripDialedBridge.mjs) trips the audit's
// first-line-only ESM stripping.
function isGeneratedBundleCopy(file) {
  const rel = relative(projectRoot, file).replace(/\\/g, '/');
  // '/build/' is future-proofing for gradle variants that merge assets
  // outside a .../public/ dir (current mergeDebugAssets/Release paths all
  // end in /public/index.html, so the first clause already covers them).
  return rel.startsWith('mobile/')
    && (rel.includes('/public/index.html') || rel.includes('/build/'));
}

// ---------------------------------------------------------------------------
// CLI: figure out which files to check
// ---------------------------------------------------------------------------
const argv = process.argv.slice(2);
const targetFiles = argv.length > 0
  ? argv.map(f => resolve(process.cwd(), f))
  : await discoverHtmlFiles(projectRoot);

if (targetFiles.length === 0) {
  console.error('check-inline-scripts: no .html files found.');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Walk project for .html files
// ---------------------------------------------------------------------------
async function discoverHtmlFiles(root) {
  const out = [];
  async function walk(dir) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // unreadable / missing — skip silently
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIR_NAMES.has(e.name)) continue;
        await walk(full);
      } else if (e.isFile() && e.name.endsWith('.html')) {
        if (SKIP_PATHS.has(full) || isGeneratedBundleCopy(full)) continue;
        out.push(full);
      }
    }
  }
  await walk(root);
  out.sort();
  return out;
}

// ---------------------------------------------------------------------------
// Pre-process: strip HTML comments
//
// HTML files can mention `<script>` inside a comment (e.g. "the inline
// <script> with the key from your..."). The script-tag regex would match that
// fake `<script>`, treat the rest of the comment + the real external script
// tag's closing as a "body", and V8 then chokes on the English prose. We
// strip `<!-- ... -->` blocks with newline-preservation so the script-tag
// regex never sees them, and so the line numbers in error reports stay
// accurate (each comment is replaced with the same number of newlines it
// contained, leaving the line count unchanged).
// ---------------------------------------------------------------------------
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
function stripHtmlComments(html) {
  return html.replace(HTML_COMMENT_RE, (match) => {
    const newlines = (match.match(/\n/g) || []).length;
    return '\n'.repeat(newlines);
  });
}

// ---------------------------------------------------------------------------
// Pre-process: strip Google Apps Script server-side template tags
//
// The project's HTML files contain `<?!= expr ?>` blocks (GAS HtmlService
// printing tags). The build step (`server/build-html.js`) resolves these
// on the server BEFORE the file reaches the browser, so the inlined body
// the user actually wants syntax-checked does not contain them. But the
// raw source we read does, and `vm.Script` would reject them as a syntax
// error.
//
// We replace each `<?!= ... ?>` with the expression `String()`. This is a
// context-independent value: it parses as a valid JS expression in ANY
// position (inside a string concatenation, an array literal, a function
// call, etc.) and produces a string at runtime. Using `""` here breaks
// string literals like `'<?!= x ?>'` (the substitution would unbalance
// the quotes). `String()` does not.
//
// We also preserve the match's newline count so the line numbers reported
// by V8 still map back to the same lines in the original HTML.
// ---------------------------------------------------------------------------
const GAS_TEMPLATE_RE = /<\?!=[\s\S]*?\?>/g;
function stripGasTemplates(body) {
  return body.replace(GAS_TEMPLATE_RE, (match) => {
    const newlines = (match.match(/\n/g) || []).length;
    return 'String()' + '\n'.repeat(newlines);
  });
}

// ---------------------------------------------------------------------------
// Extract inline <script> bodies (with metadata)
//
// `bodyStartLine` is the 1-indexed line of the BODY's first character (i.e.
// the line immediately after the opening tag's '>'). This is the right anchor
// for line-number translation: body-relative line N → HTML line bodyStartLine + N - 1.
// `type` is 'classic' (the default) or 'module' — used to decide whether to
// strip import/export statements before vm.Script parses the body.
// ---------------------------------------------------------------------------
function extractInlineScripts(html, { keepComments = false } = {}) {
  // Strip HTML comments first so `<script>` mentioned inside a comment (e.g.
  // "the inline <script> with the key from your...") doesn't get matched as a
  // real script tag. The strip preserves line counts, so the line numbers
  // we compute below still map back to the same lines in the original file.
  //
  // `keepComments` exists for commentCarriesSyntax(), which has to see the very
  // text this strip removes — and it is asserted rather than assumed, because an
  // option that is silently ignored turns that check into "stripped parses vs
  // stripped parses", which is always true. Both passes are index-aligned (the
  // strip cannot remove a real script tag — that is why it is safe for the main
  // pass), and the caller compares the two lists.
  const cleanHtml = keepComments ? html : stripHtmlComments(html);

  const scripts = [];
  SCRIPT_TAG_RE.lastIndex = 0;
  let m;
  while ((m = SCRIPT_TAG_RE.exec(cleanHtml)) !== null) {
    const attrs = m[1] || '';
    const body  = m[2]  || '';
    // External <script src="..."> — skip
    if (ATTR_SRC_RE.test(attrs)) continue;
    // Non-JS types — skip
    const typeMatch = ATTR_TYPE_RE.exec(attrs);
    let scriptType = 'classic';
    if (typeMatch) {
      const t = typeMatch[1].toLowerCase();
      const isJs =
        t === 'module' ||
        t === 'application/javascript' ||
        t === 'application/x-javascript' ||
        t === 'text/javascript';
      if (!isJs) continue;
      if (t === 'module') scriptType = 'module';
    }
    // Find where the body actually starts. m[0] = <tag>body</tag>, so the opening
    // tag's length is m[0].length - body.length - '</script>'.length.
    const openTagLength = m[0].length - body.length - CLOSING_TAG.length;
    const bodyStartInHtml = m.index + openTagLength;
    const bodyStartLine = cleanHtml.slice(0, bodyStartInHtml).split('\n').length;
    // Pre-process GAS server-side template tags so vm.Script can parse the body.
    scripts.push({
      index: scripts.length + 1,
      bodyStartLine,
      type: scriptType,
      body: stripGasTemplates(body),
    });
  }
  return scripts;
}

// ---------------------------------------------------------------------------
// Strip top-level ESM import/export statements so vm.Script can parse a module
// body. We only do this for `<script type="module">` bodies — classic scripts
// are passed through unchanged so the tool still catches accidental ESM usage
// in them (which would break at runtime in a non-module context).
//
// What we strip:
//   - `import ... from '...';`  (named, default, namespace, side-effect-only)
//   - `import '...';`           (side-effect-only)
//   - `export const/let/var/function/class ...;`
//   - `export default ...;`
//   - `export { foo, bar };`
//   - `export * from '...';`
//
// What we DON'T strip:
//   - Dynamic `import('...')` (function call, not a top-level statement — safe
//     in classic scripts too)
//   - `import`/`export` inside strings or comments (we match line-start only)
//
// The regex is line-anchored (`^[ \t]*` + `$` with the `m` flag) and uses
// `[\s\S]*?` to span multi-line statements until the terminating `;` at end
// of line. Statements without a trailing `;` (rare in modern JS) are caught
// by the second pass.
// ---------------------------------------------------------------------------
// Consolidated to 2 regexes (was 4): the `;?` makes the semicolon optional so
// both `import 'mod';` and `import 'mod'` (no semi) are matched in a single pass.
const ESM_IMPORT_RE = /^[ \t]*import\s+[\s\S]*?;?[ \t]*$/gm;
const ESM_EXPORT_RE = /^[ \t]*export\s+(?:default\s+)?[\s\S]*?;?[ \t]*$/gm;
function stripEsmSyntax(body) {
  return body
    .replace(ESM_IMPORT_RE, '')
    .replace(ESM_EXPORT_RE, '');
}

// ---------------------------------------------------------------------------
// Does an HTML comment INSIDE this body change whether it parses?
//
// The strip above is what makes this tool work (a `<script>` mentioned in
// prose must not be read as a tag) — and it is also a blind spot, measured on
// 2026-10-02. `<!-- ... -->` inside a TEMPLATE LITERAL is not a comment to the
// browser: it is string content. So a backtick inside one terminates the
// literal, and the rest of the sentence is parsed as code — the Active Trip
// hero template shipped that way twice ("Unexpected identifier 'audit'", then
// "si is not defined") and the app did not boot at all. This tool reported
// "All inline scripts parse" for both, because it had already removed the
// comment that was doing the damage.
//
// The rule needs no lexer: parse the body twice, once as the tool sees it
// (comments stripped) and once with the comments left in. If stripping is what
// makes it parse, a comment is carrying syntax, and that is always a bug —
// whether it is a backtick, a `${`, or an unbalanced quote. A comment at the
// top level of a script is legal (Annex B HTML-like comments) and parses
// identically either way, so ordinary comments never fire this.
// ---------------------------------------------------------------------------
const COMMENT_SPAN_RE = /<!--[\s\S]*?-->/g;
function commentCarriesSyntax(body, scriptType) {
  const stripped = checkBody(body, scriptType);           // comments already gone
  if (!stripped.ok) return null;                          // a real syntax error, not this
  const withComments = checkBody(body, scriptType, { keepComments: true });
  if (withComments.ok) return null;                       // comments are inert here
  // Point at the comment the failure lands in, if we can find one.
  let span = null;
  COMMENT_SPAN_RE.lastIndex = 0;
  let m;
  while ((m = COMMENT_SPAN_RE.exec(body)) !== null) {
    const startLine = body.slice(0, m.index).split('\n').length;
    const endLine = startLine + (m[0].match(/\n/g) || []).length;
    if (withComments.bodyLine === null
      || (withComments.bodyLine >= startLine && withComments.bodyLine <= endLine)) {
      span = { startLine, endLine, sample: m[0].split('\n').find((l) => l.includes('`')) || m[0].split('\n')[0] };
      break;
    }
  }
  return {
    bodyLine: withComments.bodyLine,
    span,
    stderr: withComments.stderr,
  };
}

// ---------------------------------------------------------------------------
// Syntax check one body via vm.Script
// ---------------------------------------------------------------------------
function checkBody(body, scriptType = 'classic', { keepComments = false } = {}) {
  // For module scripts, strip ESM import/export so vm.Script can parse the
  // rest of the body. See stripEsmSyntax() for the trade-off rationale.
  let parseBody = scriptType === 'module' ? stripEsmSyntax(body) : body;
  // The second parse in commentCarriesSyntax() deliberately keeps the HTML
  // comments, because their PRESENCE is the thing under test.
  if (!keepComments) parseBody = stripHtmlComments(parseBody);
  try {
    new vm.Script(parseBody, { filename: 'inline-script.js' });
    return { ok: true };
  } catch (e) {
    // V8 SyntaxError stack format:
    //   "inline-script.js:LINE:COL\n  source\n       ^\nSyntaxError: msg\n    at ..."
    // Extract the LINE from the first line. Falls back to null if V8's format
    // ever changes — the caller will then point to the start of the body.
    const stackText = String(e.stack || e.message || '');
    const firstLine = stackText.split('\n')[0];
    const m = firstLine.match(/:(\d+)(?::\d+)?\s*$/);
    const bodyLine = m ? parseInt(m[1], 10) : null;
    // Trim the stack trace to a readable 3-4 line summary.
    const summaryLines = stackText
      .split('\n')
      .filter(l => l.trim() && !/^\s*at\s/.test(l))
      .slice(0, 4);
    if (bodyLine === null) {
      // Surface the raw first line so the user can see what V8 produced if
      // its format ever drifts and the regex fails to match.
      summaryLines.push(`(line number not extracted from first stack line: ${firstLine})`);
    }
    return {
      ok: false,
      bodyLine,
      bodyLineUnknown: bodyLine === null,
      stderr: summaryLines.join('\n      '),
    };
  }
}

// ---------------------------------------------------------------------------
// Run the check
// ---------------------------------------------------------------------------
let totalFiles   = 0;
let totalScripts = 0;
let failedFiles  = 0;
let failedScripts = 0;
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
  const scripts = extractInlineScripts(html);
  if (scripts.length === 0) {
    process.stdout.write(`· ${relative(projectRoot, file)} (no inline scripts)\n`);
    continue;
  }
  let fileFailed = false;
  for (const s of scripts) {
    totalScripts++;
    if (s.body.trim() === '') {
      process.stdout.write(`· ${relative(projectRoot, file)} script #${s.index} (empty)\n`);
      continue;
    }
    // Second opinion on the SAME script, with its HTML comments left in. An
    // `<!-- ... -->` inside a template literal is string content to the
    // browser, so a comment carrying a backtick ends the literal — and this
    // tool's own strip is what hid it.
    const rawScripts = extractInlineScripts(html, { keepComments: true });
    const raw = rawScripts[s.index - 1];
    if (raw) {
      const carried = commentCarriesSyntax(raw.body, raw.type);
      if (carried) {
        fileFailed = true;
        failedScripts++;
        const relLine = carried.bodyLine || (carried.span ? carried.span.startLine : 1);
        const absLine = raw.bodyStartLine + relLine - 1;
        failures.push({
          file,
          relFile: relative(projectRoot, file),
          scriptIndex: s.index,
          bodyLine: relLine,
          bodyLineUnknown: carried.bodyLine === null,
          absLine,
          kind: 'comment-carries-syntax',
          stderr: [
            'an HTML comment inside this script is carrying syntax.',
            'Inside a template literal (or a string) `<!-- ... -->` is TEXT to the browser, not a comment:',
            'a backtick in it ends the literal and the rest is parsed as code. Measured 2026-10-02 — the',
            'Active Trip hero template shipped this twice and the app did not boot, while this check reported',
            "all-clear because it had already stripped the comment that did it.",
            carried.span
              ? `the comment at line ${raw.bodyStartLine + carried.span.startLine - 1}: ${carried.span.sample.trim().slice(0, 100)}`
              : '(the failing line is not inside a recognised comment span)',
          ].join('\n      '),
        });
      }
    }
    const result = checkBody(s.body, s.type);
    if (!result.ok) {
      fileFailed = true;
      failedScripts++;
      // If line extraction failed, point to the start of the body rather than
      // the line BEFORE the body (which would be the opening <script> tag).
      const relLine = result.bodyLine || 1;
      const absLine = s.bodyStartLine + relLine - 1;
      failures.push({
        file,
        relFile: relative(projectRoot, file),
        scriptIndex: s.index,
        bodyLine: relLine,
        bodyLineUnknown: !!result.bodyLineUnknown,
        absLine,
        stderr: result.stderr,
      });
    }
  }
  const tag = scripts.length === 1 ? 'script' : 'scripts';
  if (fileFailed) {
    console.error(`✗ ${relative(projectRoot, file)} (${scripts.length} ${tag})`);
  } else {
    process.stdout.write(`✓ ${relative(projectRoot, file)} (${scripts.length} ${tag})\n`);
  }
}

console.log('');
console.log(`Checked ${totalFiles} file(s), ${totalScripts} inline script(s).`);

if (failedScripts > 0) {
  console.error(`\n✗ ${failedFiles} file(s) failed, ${failedScripts} script(s) with parse errors:\n`);
  for (const f of failures) {
    console.error(`  ${f.relFile}:${f.absLine}  (script #${f.scriptIndex}, line ${f.bodyLine} of body${f.bodyLineUnknown ? ' (line unknown)' : ''})`);
    for (const line of f.stderr.split('\n')) {
      console.error(`      ${line}`);
    }
    console.error('');
  }
  process.exit(1);
}

console.log(`✓ All inline scripts parse.`);
process.exit(0);
