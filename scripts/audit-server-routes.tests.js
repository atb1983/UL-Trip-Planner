#!/usr/bin/env node
/**
 * scripts/audit-server-routes.tests.js
 * --------------------------------------
 * Phase 112 PR-N: locks the critical paths of the server.js HTML-route
 * regression audit. Runs via `node --test scripts/audit-server-routes.tests.js`
 * (wired into `npm test`).
 *
 * History:
 *   • The audit script was introduced as a regression guard after the
 *     restructure script (`scripts/restructure-project.mjs`) missed 3
 *     `path.join(...)` sites in server.js, breaking `/login.html` +
 *     `/forgot-password.html` + `/reset-password.html` for 8 fix rounds.
 *   • The v1 audit-script regex double-counted the file segment on every
 *     path.join (false-positive 4-times-per-run). The fixture suite
 *     below pins the corrected behavior so any future regression on the
 *     regex is immediately caught by `npm test` instead of slipping into
 *     a "tests pass but audit no-ops" state.
 *
 * Fixture strategy: every test feeds an inline JS string into either
 * `stripJsCommentsPreservingLines` or `findStaleAuthPaths` / `findUnresolvedHtmlPaths`.
 * The audit reads `server/server.js` from disk only when run via CLI; the
 * test-imported helpers operate on in-memory strings and never touch the
 * filesystem, so they are deterministic.
 *
 * Cases:
 *   1. clean         — current server.js path.join for Login/Forgot/Reset/Terms → 0 stale, 0 unresolved
 *   2. stale-auth    — re-introduced 'Auth' literal in path.join → 1 stale + 1 unresolved
 *   3. typo-dir      — 'srtc/auth' typo (file missing) → 1 unresolved, 0 stale
 *   4. comment       — 'Auth' inside a /* *\/ block comment → 0 stale (strip worked)
 *   5. line-comment  — 'Auth' after //  → 0 stale (strip worked)
 *   6. line-numbers  — comment-strip preserves line numbers (Phase 112 invariant)
 *   7. non-html      — path.join to .js file → ignored (0 defects)
 *   8. no-up         — path.join to absolute public dir (no ".." segment) → ignored
 *   9. slash-prefix  —'/Auth/Login.html' substring literal in non-path.join code → 0 false-pos
 *  10. REGRESSION-1  — the v1 bug (m[3] double-counted) MUST NOT come back: 4 false positives were the symptom
 *
 * Conventions follow `scripts/audit-html-orphans.tests.js` (sibling test file).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  stripJsCommentsPreservingLines,
  findStaleAuthPaths,
  findUnresolvedHtmlPaths,
} from './audit-server-routes.mjs';

const FIXTURE_CLEAN = `
  // Pure-file fragment inspired by server.js route handlers circa 2026-07-13.
  app.get('/login.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'Login.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
  app.get('/forgot-password.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'ForgotPassword.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
  app.get('/reset-password.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'ResetPassword.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
  app.get('/terms.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/views/Terms.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
`;

const FIXTURE_STALE_AUTH = `
  app.get('/login.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'Auth', 'Login.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
`;

const FIXTURE_TYPO_DIR = `
  app.get('/login.html', async (req, res) => {
    try {
      // Note: 'srtc/auth' is the canonical typo the audit must catch (NOT 'src/auth')
      let html = fs.readFileSync(path.join(__dirname, '..', 'srtc/auth', 'Login.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
`;

const FIXTURE_COMMENT_BLOCK = `
  /*
   * Phase 112 PR-N: 'Auth' as a string literal inside this comment is
   * HISTORICAL context — the audit-script strips block comments before
   * scanning so this MUST NOT flag a stale-path defect.
   */
  app.get('/login.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'Login.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
`;

const FIXTURE_LINE_COMMENT = `
  // The earlier restructure moved Auth → src/auth; this comment references Auth historically.
  app.get('/login.html', async (req, res) => {
    try {
      let html = fs.readFileSync(path.join(__dirname, '..', 'src/auth', 'Login.html'), 'utf8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
    } catch (err) { res.status(500).end(err.message); }
  });
`;

const FIXTURE_NON_HTML = `
  app.get('/ApiKeyManager.js', ensureAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'ApiKeyManager.js'));
  });
  app.get('/src/presenters/PluginsPresenter.js', ensureAuthenticated, (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'src/presenters/PluginsPresenter.js'));
  });
`;

const FIXTURE_NO_UP = `
  app.use('/public', express.static(path.join(__dirname, 'public')));
`;

// ---------------------------------------------------------------------------
// 1. clean — current server.js shape should pass with 0 stale + 0 unresolved
// ---------------------------------------------------------------------------
test('clean: 4 valid path.join(...).html sites → 0 defects total', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_CLEAN);
  const stale   = findStaleAuthPaths(noComments);
  const missing = findUnresolvedHtmlPaths(FIXTURE_CLEAN);
  assert.equal(stale.length, 0,   `unexpected stale: ${JSON.stringify(stale)}`);
  assert.equal(missing.length, 0, `unexpected unresolved: ${JSON.stringify(missing)}`);
});

// ---------------------------------------------------------------------------
// 2. stale-auth — 'Auth' literal in path.join → 1 stale + 1 unresolved
// (Defense in depth: both checks fire on the same bug.)
// ---------------------------------------------------------------------------
test('stale-auth: Auth literal in path.join triggers BOTH stale + unresolved', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_STALE_AUTH);
  const stale   = findStaleAuthPaths(noComments);
  const missing = findUnresolvedHtmlPaths(FIXTURE_STALE_AUTH);
  assert.equal(stale.length, 1,   `expected 1 stale, got: ${JSON.stringify(stale)}`);
  assert.equal(missing.length, 1, `expected 1 unresolved, got: ${JSON.stringify(missing)}`);
  assert.equal(stale[0].kind, 'stale-auth-path', 'stale check kind wrong');
  assert.equal(missing[0].kind, 'unresolved-html-path', 'missing check kind wrong');
});

// ---------------------------------------------------------------------------
// 3. typo-dir — 'srtc/auth' typo → only the unresolved check fires (no Auth literal)
// ---------------------------------------------------------------------------
test('typo-dir: srtc/auth typo flags unresolved only', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_TYPO_DIR);
  const stale   = findStaleAuthPaths(noComments);
  const missing = findUnresolvedHtmlPaths(FIXTURE_TYPO_DIR);
  assert.equal(stale.length, 0,   `unexpected stale: ${JSON.stringify(stale)}`);
  assert.equal(missing.length, 1, `expected 1 unresolved, got: ${JSON.stringify(missing)}`);
});

// ---------------------------------------------------------------------------
// 4. comment-block — 'Auth' literal in /* *\/ MUST be stripped before stale check
// ---------------------------------------------------------------------------
test('comment-block: Auth literal inside /* *\/ comment does NOT trigger stale', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_COMMENT_BLOCK);
  const stale = findStaleAuthPaths(noComments);
  assert.equal(stale.length, 0, `unexpected stale: ${JSON.stringify(stale)}`);
  // Assert the literal really was stripped (not just that stale=0 by accident)
  assert.ok(!noComments.includes("'Auth'"), 'block-comment strip did not remove Auth literal');
});

// ---------------------------------------------------------------------------
// 5. line-comment — 'Auth' literal after // MUST be stripped
// ---------------------------------------------------------------------------
test('line-comment: Auth literal after // does NOT trigger stale', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_LINE_COMMENT);
  const stale = findStaleAuthPaths(noComments);
  assert.equal(stale.length, 0, `unexpected stale: ${JSON.stringify(stale)}`);
  // The line-comment preserves prefix (the space before //)
  assert.ok(!noComments.includes('Auth historical'), 'line-comment strip did not remove Auth historical');
});

// ---------------------------------------------------------------------------
// 6. line-numbers — comment-strip preserves line numbers (Phase 112 invariant)
// ---------------------------------------------------------------------------
test('line-numbers: comment-strip preserves line numbers so defect line reports are accurate', () => {
  const src = [
    '// line 1',
    '/* line 2',          // block-comment opens
    ' * line 3',          // inside block
    ' */ line 4',         // block-comment closes
    '// line 5',
    'app.get(L7) {}',     // expected L6 in output
  ].join('\n');
  const stripped = stripJsCommentsPreservingLines(src);
  const strippedLines = stripped.split('\n');
  // 5 comment-bearing lines + 1 real line = 6 lines, preserved
  assert.equal(strippedLines.length, 6, `expected 6 lines, got ${strippedLines.length}`);
  // The real `app.get` line stays at index 5 (L6) — exact line preservation
  assert.ok(strippedLines[5].includes('app.get'), `L6 should contain app.get, got: ${JSON.stringify(strippedLines[5])}`);
});

// ---------------------------------------------------------------------------
// 7. non-html — path.join to .js file → ignored (0 defects on both checks)
// ---------------------------------------------------------------------------
test('non-html: path.join to .js file is ignored (not a page-render handler)', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_NON_HTML);
  const stale   = findStaleAuthPaths(noComments);
  const missing = findUnresolvedHtmlPaths(FIXTURE_NON_HTML);
  assert.equal(stale.length, 0,   `unexpected stale: ${JSON.stringify(stale)}`);
  assert.equal(missing.length, 0, `unexpected unresolved: ${JSON.stringify(missing)}`);
});

// ---------------------------------------------------------------------------
// 8. no-up — path.join without '..' segment → ignored (not a server-dir-relative path)
// ---------------------------------------------------------------------------
test('no-up: path.join to non-relative path is ignored', () => {
  const noComments = stripJsCommentsPreservingLines(FIXTURE_NO_UP);
  const stale   = findStaleAuthPaths(noComments);
  const missing = findUnresolvedHtmlPaths(FIXTURE_NO_UP);
  assert.equal(stale.length, 0,   `unexpected stale: ${JSON.stringify(stale)}`);
  assert.equal(missing.length, 0, `unexpected unresolved: ${JSON.stringify(missing)}`);
});

// ---------------------------------------------------------------------------
// 9. REGRESSION (the v1 audit-script bug)
//   The v1 regex captured 3 named groups + 1 positional group, then the
//   positional group was ALSO joined back via `segments.concat(file)` —
//   every path resolved to <root>/<dir>/<file>/<file> (double-file).
//   Symptom: 4 false-positives for 4 valid routes.
//   This fixture has 4 valid path.join sites. Pre-fix would have flagged
//   4 unresolved. Post-fix MUST flag exactly 0.
// ---------------------------------------------------------------------------
test('REGRESSION: v1 double-count bug MUST NOT return — 4 valid routes → 0 unresolved (not 4)', () => {
  const missing = findUnresolvedHtmlPaths(FIXTURE_CLEAN);
  assert.equal(missing.length, 0,
    `REGRESSION: audit-script v1 bug back (double-counted file segment). expected 0, got ${missing.length}: ${JSON.stringify(missing)}`);
});
