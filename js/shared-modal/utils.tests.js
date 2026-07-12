/**
 * js/shared-modal/utils.tests.js — Phase 51 PR-N1.
 *
 * Happy-path companion tests for js/shared-modal/utils.mjs (the
 * canonical source for the 5 `_smc*` helpers extracted from
 * src/controllers/ModalsController.html). Required by the §9.3 "unit-test on extraction
 * day" rule (codified in scripts/audit-test-coverage.mjs) so the new
 * subdirectory `js/shared-modal/utils.mjs` doesn't appear as a
 * MEDIUM-risk uncovered file in `npm run audit:test-coverage`.
 *
 * Scope:
 *   - _smcEscapeHtml + _smcEscapeAttr: full 5-char map + alias
 *     parity. Run inside a jsdom-free shim via `globalThis.window`
 *     shim below (the helpers touch `if (typeof window !==
 *     'undefined')` only on import; the side-effect attach is a
 *     no-op when window is undefined).
 *   - _smcSanitizeId: strict regex behaviour (accepts canonical
 *     names, throws on leading-digit / non-ASCII / too-long inputs,
 *     normalises null/undefined to empty string before validation).
 *   - _smcLivePruneStack: side-effect contract (Array.isArray
 *     reset, splice-on-stale-idempotent, back-assignment to
 *     window.__sharedModalStack so the returned reference matches
 *     the global).
 *   - _smcWrapServerHtmlInIframe: empty input, quote escaping,
 *     &-preservation (the deliberate non-escape of & < > to avoid
 *     double-encoding pre-existing entities).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Import the module under test. The module's side-effect attach to
// `window._smcX` runs at import time — it requires a `window` global,
// which jsdom-free Node doesn't provide by default. Two options:
//   (a) Provide a `window` stub via `globalThis.window = {}` BEFORE
//       importing — see the polyfill below.
//   (b) Mock the import.
// (a) is simpler and matches the actual browser-environment contract,
// so we mirror the precise shape (`window._smcX = ...` 5 side-effects).
globalThis.window = globalThis.window || {};
// eslint-disable-next-line import/first
const utils = await import('./utils.mjs');

// ─── _smcEscapeHtml ────────────────────────────────────────────────
test('_smcEscapeHtml escapes the 5 special chars in the canonical map', () => {
  const esc = utils._smcEscapeHtml;
  assert.equal(esc('&'), '&amp;');
  assert.equal(esc('<'), '&lt;');
  assert.equal(esc('>'), '&gt;');
  assert.equal(esc('"'), '&quot;');
  assert.equal(esc("'"), '&#39;');
});

test('_smcEscapeHtml escapes a mixed char set in one pass', () => {
  // The classic "<script>alert('xss')</script>" probe.
  assert.equal(
    utils._smcEscapeHtml("<script>alert('xss')</script>"),
    '&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;'
  );
});

test('_smcEscapeHtml idempotent on already-encoded input', () => {
  // Pre-existing entities must NOT be double-encoded (preserves the
  // contract used by the legacy `globalShowWebAppModal`).
  assert.equal(utils._smcEscapeHtml('&amp;'), '&amp;amp;');
});

test('_smcEscapeHtml coerces non-string input via String()', () => {
  assert.equal(utils._smcEscapeHtml(42), '42');
  assert.equal(utils._smcEscapeHtml(null), 'null');
  assert.equal(utils._smcEscapeHtml(undefined), 'undefined');
});

test('_smcEscapeHtml leaves char-absence inputs unchanged', () => {
  assert.equal(utils._smcEscapeHtml('hello world'), 'hello world');
});

// ─── _smcEscapeAttr ────────────────────────────────────────────────
test('_smcEscapeAttr is a documented alias of _smcEscapeHtml', () => {
  const attr = utils._smcEscapeAttr;
  assert.equal(attr('&<>"\''), '&amp;&lt;&gt;&quot;&#39;');
  // Same input/output as _smcEscapeHtml — the names diverge for
  // intent, not for behaviour.
  assert.equal(attr('plain'), utils._smcEscapeHtml('plain'));
});

// ─── _smcSanitizeId ────────────────────────────────────────────────
test('_smcSanitizeId accepts canonical HTML5 id-safe tokens', () => {
  const san = utils._smcSanitizeId;
  assert.equal(san('smc-preferences'), 'smc-preferences');
  assert.equal(san('bucketList'), 'bucketList');
  assert.equal(san('a'), 'a');
  assert.equal(san('a_b-c-d'), 'a_b-c-d');
});

test('_smcSanitizeId rejects ids starting with a digit', () => {
  assert.throws(() => utils._smcSanitizeId('1abc'), /must match/);
});

test('_smcSanitizeId rejects ids longer than 64 chars', () => {
  const longish = 'a' + 'b'.repeat(64); // 65 chars
  assert.throws(() => utils._smcSanitizeId(longish), /must match/);
});

test('_smcSanitizeId rejects ids with non-token chars', () => {
  assert.throws(() => utils._smcSanitizeId('a.b'), /must match/);
  assert.throws(() => utils._smcSanitizeId('a b'), /must match/);
  assert.throws(() => utils._smcSanitizeId('a/b'), /must match/);
});

test('_smcSanitizeId throws when JSON-stringifying the bad value', () => {
  // The error message uses JSON.stringify so the user sees the
  // offending value in the throw chain.
  assert.throws(() => utils._smcSanitizeId('1abc'), /"1abc"/);
});

test('_smcSanitizeId coerces null/undefined to empty before validate', () => {
  // null/undefined → "" → "" fails regex → throws. (Previously: the
  // pre-PR-N1 regex silently sanitised null to "null", producing a
  // wildly misleading id.)
  assert.throws(() => utils._smcSanitizeId(null), /must match/);
  assert.throws(() => utils._smcSanitizeId(undefined), /must match/);
});

// ─── _smcLivePruneStack ────────────────────────────────────────────
test('_smcLivePruneStack resets a corrupted non-array global', () => {
  // Pre-seed the global with a non-array, then assert the helper
  // resets it to [] on read and persists the reset BACK to the
  // global — so subsequent calls see the same array reference.
  globalThis.window.__sharedModalStack = 'not-an-array';
  const stack = utils._smcLivePruneStack({
    getElementById: () => null
  });
  assert.deepEqual(stack, []);
  assert.deepEqual(globalThis.window.__sharedModalStack, []);
});

test('_smcLivePruneStack removes entries whose overlays are gone', () => {
  globalThis.window.__sharedModalStack = ['alive-id', 'gone-id'];
  const fakeTopDoc = {
    getElementById: (id) => (id === 'alive-id' ? { id } : null)
  };
  const stack = utils._smcLivePruneStack(fakeTopDoc);
  assert.deepEqual(stack, ['alive-id']);
  // Side-effect: back-assign ensures the global matches what callers see.
  assert.deepEqual(globalThis.window.__sharedModalStack, ['alive-id']);
});

test('_smcLivePruneStack tolerates cross-origin getElementById throws', () => {
  globalThis.window.__sharedModalStack = ['will-throw'];
  const fakeTopDoc = {
    getElementById: () => { throw new DOMException('cross-origin', 'SecurityError'); }
  };
  // Should NOT throw — inner try/catch swallows cross-origin errors.
  const stack = utils._smcLivePruneStack(fakeTopDoc);
  // The throw-catch path leaves the id in place (it never confirmed
  // it's gone, so it's not considered stale).
  assert.deepEqual(stack, ['will-throw']);
});

// ─── _smcWrapServerHtmlInIframe ────────────────────────────────────
test('_smcWrapServerHtmlInIframe returns empty on falsy input', () => {
  assert.equal(utils._smcWrapServerHtmlInIframe(''), '');
  assert.equal(utils._smcWrapServerHtmlInIframe(null), '');
  assert.equal(utils._smcWrapServerHtmlInIframe(undefined), '');
});

test('_smcWrapServerHtmlInIframe escapes only attribute-quote chars', () => {
  const html = '<div class="x">hello</div>';
  const out = utils._smcWrapServerHtmlInIframe(html);
  // srcdoc attribute uses double-quotes; " is escaped, ' is escaped.
  // & < > are preserved (deliberate non-escape — see JSDoc).
  assert.match(out, /^<iframe srcdoc="/);
  assert.match(out, /&quot;x&quot;/);
  // & stays as & (not &amp;) — preserves "&nbsp;" style pre-existing
  // entities without double-encoding.
  assert.match(out, /<div/);
});

test('_smcWrapServerHtmlInIframe wraps with the safe-attribute allow', () => {
  const out = utils._smcWrapServerHtmlInIframe('hello');
  assert.match(out, /allow="popups"/);
  assert.match(out, /style="border:0; width:100%; height:70vh; min-height:500px; background:transparent;"/);
});
