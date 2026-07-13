#!/usr/bin/env node
/**
 * scripts/audit-server-routes.mjs
 * --------------------------------
 * Regression audit for `server/server.js` HTML-page route handlers.
 *
 * Why this audit exists (Phase 112 PR-N, 2026-07-13):
 *   Earlier restructure script `scripts/restructure-project.mjs` moved the
 *   3 auth source files from `Auth/{Login,ForgotPassword,ResetPassword}.html`
 *   into `src/auth/{Login,ForgotPassword,ResetPassword}.html`. The script
 *   propagated `<?!= include 'Auth/X.html' ?>`-style strings across source
 *   files but missed 3 `path.join(__dirname, '..', 'Auth', 'X.html')` calls
 *   inside `server/server.js` Express route handlers — the path is read
 *   at req-time via `fs.readFileSync`, NOT as an include directive.
 *   Result: `/login.html` (and the other 2) returned 500 "Failed to render
 *   login page: ENOENT". 8 fix rounds were needed because no automated
 *   test caught the regression.
 *
 * What this audit catches (2 checks):
 *   1. **Stale-path lint** — scans server.js (with line-comments stripped
 *      so historical references in audit-trail comments don't trigger
 *      false positives) for any `'Auth'` string literal appearing inside
 *      a `path.join(...)` arg list. If `Auth/` ever reappears in a route
 *      handler's read path, this catches it before the next dev server boot.
 *   2. **Path-resolution check** — for every `path.join(__dirname, '..', X, Y.html)`
 *      in server.js, resolves the path on disk and asserts the file
 *      EXISTS. This is the direct analog of the original bug — the file
 *      was missing, so the server threw ENOENT. Even if a future script
 *      introduces a typo like `'srtc/auth'`, this catches it.
 *
 * Both checks are run as one combined audit (no false-positive drift)
 * and exit 1 on any defect. Pure file-read — no Express boot, no Mongo,
 * no auth required. Runs in <50ms.
 *
 * Usage:
 *   node scripts/audit-server-routes.mjs      # via standalone CLI
 *   npm run audit:server-routes               # via package.json
 *
 * Cross-reference: ARCHITECTURE.md §11.3 Phase 112 PR-N (the bugfix row);
 * scripts/restructure-project.mjs (the moving script that dropped the 3
 * path.join sites on the floor).
 */

import { readFile } from 'node:fs/promises';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------
const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const SERVER = resolve(projectRoot, 'server', 'server.js');
const SERVER_DIR = dirname(SERVER); // = <projectRoot>/server

// ---------------------------------------------------------------------------
// Strip JS line + block comments so historical audit-trail comments (which
// LEGITIMATELY mention "Auth/" as a past state) don't trigger the
// stale-path lint. Mirror of audit-html-orphans.mjs:stripHtmlComments...
// line-count preserved on the JS side by replacing comment bodies with
// newlines.
// ---------------------------------------------------------------------------
function stripJsCommentsPreservingLines(js) {
  // Block comments /* ... */ (non-greedy, multi-line)
  const blockStripped = js.replace(/\/\*[\s\S]*?\*\//g, (m) => {
    const newlines = (m.match(/\n/g) || []).length;
    return '\n'.repeat(newlines);
  });
  // Line comments // ...\n  (greedy up to LF, handle CR too)
  const lineStripped = blockStripped.replace(/(^|[^:])\/\/[^\n\r]*/g, (m, prefix) => {
    return prefix; // keep the prefix byte (e.g. a `:` before `//` in a URL), drop the rest of the line
  });
  return lineStripped;
}

// ---------------------------------------------------------------------------
// Defect 1: stale-path lint — string literal 'Auth' inside path.join arg list.
// ---------------------------------------------------------------------------
const PATH_JOIN_RE = /path\.join\(([^)]*)\)/g;
const STR_LITERAL_RE = /'([^']*)'|"([^"]*)"/g;

function findStaleAuthPaths(jsNoComments) {
  const defects = [];
  for (const m of jsNoComments.matchAll(PATH_JOIN_RE)) {
    const argList = m[1];
    // Collect quoted string-literal segments within the arg list
    const segs = [];
    for (const s of argList.matchAll(STR_LITERAL_RE)) {
      segs.push(s[1] ?? s[2]);
    }
    // Only flag if argList ends with `.html` (page-render handler) AND
    // contains `'Auth'` as a segment. This excludes path.join calls
    // whose `'Auth'` is part of a comment-like substring that survived
    // stripping (paranoid — comment-strip is exact, but defense in depth).
    if (!argList.includes('.html')) continue;
    const hasAuthSeg = segs.some((s) => s === 'Auth' || s.startsWith('Auth/'));
    if (hasAuthSeg) {
      const lineNo = jsNoComments.slice(0, m.index).split('\n').length;
      defects.push({
        kind: 'stale-auth-path',
        line: lineNo,
        snippet: `path.join(${argList.trim()})`,
      });
    }
  }
  return defects;
}

// ---------------------------------------------------------------------------
// Defect 2: path-resolution check — every HTML-page path.join in server.js
// must resolve to an EXISTING file on disk. This catches typos in the
// destination directory name (e.g. 'srtc/auth' vs 'src/auth') even when
// the stale-auth-string check (1) doesn't fire.
// ---------------------------------------------------------------------------
function findUnresolvedHtmlPaths(jsRaw) {
  // Match every path.join(...) call (any args shape), then walk the arg-list
  // string and collect ALL quoted string-literal segments in source order.
  // The LAST segment is the file (we require `.html` suffix to detect
  // page-render handlers); everything before it is a path segment (we
  // filter out '.' and '..' because those are positional, not basename).
  //
  // Why not a more-clever single regex with N capture groups?
  //   Phase 112 PR-N diagnostic tried `path\.join\(\s*__dirname\s*,...\)`
  //   with 3 capture groups + an unbounded `*` repeat, but the LAST
  //   group's match was also stored in `m[3]` separately, then
  //   accidentally re-joined BOTH via `segments.concat(file)` —
  //   every resolved path looked like `<root>/src/auth/Login.html/Login.html`
  //   (= double file). 4 false positives for 4 valid routes. The unified
  //   arg-string-walk approach below mirrors findStaleAuthPaths exactly
  //   so the two checks share one mental model and one bug-surface.
  const PATH_JOIN_RE = /path\.join\(([^)]*)\)/g;
  const STR_LITERAL_RE = /'([^']*)'|"([^"]*)"/g;
  const unresolved = [];
  const seen = new Set();
  for (const m of jsRaw.matchAll(PATH_JOIN_RE)) {
    const argList = m[1];
    // Collect all string literals in source order
    const segs = [];
    for (const s of argList.matchAll(STR_LITERAL_RE)) {
      segs.push(s[1] ?? s[2]);
    }
    if (segs.length === 0) continue;
    const file = segs[segs.length - 1];
    // Only flag page-render handlers (those whose target file ends in .html)
    if (!file.endsWith('.html')) continue;
    // Require an upward-traversal segment (".."), proving this is a
    // server-dir-relative path (e.g. __dirname/../src/auth/Login.html),
    // not e.g. a public-dir-relative static-serve mount.
    if (!segs.includes('..')) continue;
    // Treat everything except the file and the literal '.' as path segments
    const pathSegs = segs.slice(0, -1).filter((s) => s !== '..' && s !== '.');
    const resolved = join(SERVER_DIR, '..', ...pathSegs, file);
    const key = pathSegs.concat(file).join('/');
    if (seen.has(key)) continue; // de-dupe identical lines (rare)
    seen.add(key);
    if (!existsSync(resolved)) {
      const lineNo = jsRaw.slice(0, m.index).split('\n').length;
      unresolved.push({
        kind: 'unresolved-html-path',
        line: lineNo,
        snippet: m[0].replace(/\s+/g, ' ').trim(),
        resolvedPath: relative(projectRoot, resolved),
        exists: false,
      });
    }
  }
  return unresolved;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function runAudit() {
  const rawJs = await readFile(SERVER, 'utf-8');
  const jsNoComments = stripJsCommentsPreservingLines(rawJs);

  const stale   = findStaleAuthPaths(jsNoComments);
  const missing = findUnresolvedHtmlPaths(rawJs);

  const totalDefs = stale.length + missing.length;
  const rel = relative(projectRoot, SERVER);

  console.log(`audit-server-routes: scanned ${rel}`);
  console.log(`  stale 'Auth' literals in path.join:  ${stale.length}`);
  console.log(`  unresolved HTML page paths:          ${missing.length}`);

  if (totalDefs === 0) {
    console.log(`✓ All server.js HTML-page read paths resolve to existing files.`);
    console.log(`  (This is the regression audit for Phase 112 PR-N login-screens bug.)`);
    return;
  }

  console.error('');
  console.error(`✗ ${totalDefs} defect(s) in ${rel}:`);
  for (const d of stale) {
    console.error(`    L${d.line}  [${d.kind}]  ${d.snippet}`);
  }
  for (const d of missing) {
    console.error(`    L${d.line}  [${d.kind}]  ${d.snippet}`);
    console.error(`         → resolved: ${d.resolvedPath} (NOT FOUND)`);
  }
  console.error('');
  console.error('  Likely cause: an Auth/ → src/auth/ rename path was missed.');
  console.error('  Run: grep -nE "path\\.join\\([^)]*\\.html[^)]*\\)" server/server.js');
  console.error('  Cross-reference: ARCHITECTURE.md §11.3 Phase 112 PR-N.');
  process.exit(1);
}

// ESM entry-point guard (mirrors audit-html-orphans.mjs pattern so the
// unit tests can `import` the helpers above without firing the audit).
const IS_CLI_INVOCATION = import.meta.url === pathToFileURL(process.argv[1]).href;

if (IS_CLI_INVOCATION) {
  await runAudit();
}

// Exports for testability — mirror audit-html-orphans pattern
// (scripts/audit-html-orphans.tests.js does the same for findDefectsInFile).
export {
  stripJsCommentsPreservingLines,
  findStaleAuthPaths,
  findUnresolvedHtmlPaths,
};
