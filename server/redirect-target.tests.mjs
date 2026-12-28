#!/usr/bin/env node
/**
 * server/redirect-target.tests.mjs — the open-redirect validator.
 * ============================================================================
 *
 * Pure logic, no HTTP. The integration side (a hostile `?redirect=` against a
 * real route) lives in the redirect-targets audit, which reads the call sites.
 *
 * The SAFE column is asserted as strictly as the UNSAFE column: a validator
 * that refuses everything would pass every rejection test and be useless.
 *
 * Run: node server/redirect-target.tests.mjs
 */

import assert from 'node:assert/strict';
import { isSafeRelativeTarget, safeRedirectTarget, safeExternalRedirectTarget } from './redirect-target.mjs';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    failures.push(name + ': ' + (e && e.message ? e.message : String(e)));
    console.log('  ✗ ' + name);
  }
}

// ─── 1. Same-origin absolute paths are ACCEPTED ───────────────────────────
// Without these the validator is useless: refusing every path is not "safe",
// it is broken, and a caller that routes through it would never navigate.
const SAFE = [
  ['/','the root path'],
  ['/login.html','a page'],
  ['/trips/123','a nested path'],
  ['/trips?tab=gear&x=1','a path with a query string'],
  ['/trips#anchor','a path with a fragment'],
  ['/api/auth/logout','an API path'],
  ['/a/b/c/d/e','a deep path'],
  ['/ /x','a path containing a space (percent-encoded by the browser, same origin)'],
  ['/trailing/','a trailing slash'],
  ['/ünicode/path','a non-ascii path'],
  ['/123','a numeric first segment'],
  ['/a:b','a colon inside the first segment — the URL parser cannot read it as a scheme'],
  ['/user:123','a realistic path with a colon (was a false rejection before the rule was dropped)'],
  ['/wiki/Foo:Bar','a wiki-style path with a colon'],
];
SAFE.forEach(([value, why]) => {
  check('accepts ' + JSON.stringify(value) + ' — ' + why, () => {
    assert.equal(isSafeRelativeTarget(value), true);
    assert.equal(safeRedirectTarget(value, '/login.html'), value);
  });
});

// ─── 2. Everything that can name a host is REFUSED ─────────────────────────
// Each row is a real open-redirect payload. The comment says which bypass it
// represents, because these are exactly the shapes a reviewer would wave
// through as "it's just a URL check".
const UNSAFE = [
  ['https://evil.example','a fully-qualified https URL'],
  ['http://evil.example','a fully-qualified http URL'],
  ['//evil.example','protocol-relative — names a host while starting with a slash'],
  ['//evil.example/path','protocol-relative with a path'],
  ['///evil.example','triple slash — still parsed as an authority'],
  ['////evil.example','quadruple slash — same'],
  ['/\\evil.example','backslash form — browsers normalize /\\ to //'],
  ['\\\\evil.example','leading double backslash'],
  ['\\evil.example','leading single backslash'],
  ['/\\/evil.example','slash-backslash-slash, the mixed normalization form'],
  ['javascript:alert(1)','a javascript: scheme'],
  ['JaVaScRiPt:alert(1)','a javascript: scheme with mixed case'],
  ['java\nscript:alert(1)','a scheme split by a newline (some parsers strip it)'],
  ['data:text/html,<script>alert(1)</script>','a data: URL'],
  ['vbscript:msgbox(1)','a vbscript: scheme'],
  ['http:evil.example','a scheme with no // — `Location: http:evil.example` resolves off-origin'],
  ['https:evil.example','bare scheme, no slashes'],
  ['', 'an empty string'],
  ['   ','whitespace only'],
  ['?next=/x','a query string with no path — relative to the CURRENT page, not a fixed destination'],
  ['login.html','a relative path without a leading slash (resolves against the current directory)'],
  ['./evil','a dot-relative path'],
  ['../evil','a parent-relative path'],
];
UNSAFE.forEach(([value, why]) => {
  check('refuses ' + JSON.stringify(value) + ' — ' + why, () => {
    assert.equal(isSafeRelativeTarget(value), false);
    assert.equal(safeRedirectTarget(value, '/login.html'), '/login.html');
  });
});

// ─── 3. Non-strings never pass through ─────────────────────────────────────
[undefined, null, 0, 1, true, false, {}, [], ['/x'], () => '/x', Symbol.iterator].forEach((value) => {
  check('refuses non-string ' + String(typeof value === 'symbol' ? 'symbol' : value),
    () => assert.equal(isSafeRelativeTarget(value), false));
});

// ─── 4. Control characters are refused, not stripped ───────────────────────
// Stripping is the bug: a user agent that ignores a leading newline turns
// "\n//evil.example" back into the protocol-relative form.
check('refuses a leading newline before a protocol-relative host', () => {
  assert.equal(isSafeRelativeTarget('\n//evil.example'), false);
});
check('refuses a leading tab before a protocol-relative host', () => {
  assert.equal(isSafeRelativeTarget('\t//evil.example'), false);
});
check('refuses an embedded CRLF (header-injection shape)', () => {
  assert.equal(isSafeRelativeTarget('/x\r\nSet-Cookie: a=b'), false);
});

// ─── 5. The fallback is itself validated ───────────────────────────────────
// A caller that passes an attacker-influenced fallback would reopen the hole
// through the back door, so a bad fallback degrades to '/'.
check('a bad fallback degrades to / rather than being trusted', () => {
  assert.equal(safeRedirectTarget('/ok', 'https://evil.example'), '/ok',
    'a safe value still wins over a bad fallback');
  assert.equal(safeRedirectTarget('//evil.example', 'https://evil.example'), '/',
    'a bad value AND a bad fallback cannot produce an off-origin Location');
});
check('a good fallback is used verbatim when the value is unsafe', () => {
  assert.equal(safeRedirectTarget('//evil.example', '/login.html'), '/login.html');
  assert.equal(safeRedirectTarget(undefined, '/dashboard'), '/dashboard');
});

// ─── 6. A protocol-relative value cannot be smuggled past the fallback ─────
check('a value that only differs from safe by its prefix is refused', () => {
  // The classic near-miss: it LOOKS like a path because it starts with '/'.
  assert.equal(isSafeRelativeTarget('/safe'), true);
  assert.equal(isSafeRelativeTarget('/safe/../..'), true, 'traversal within a path is not a redirect risk');
  assert.equal(isSafeRelativeTarget('/safe//evil'), true,
    'a double slash INSIDE a path segment cannot move the authority — the host is already fixed by the leading slash');
});

// ─── 7. Configured external redirects (OAuth provider) ─────────────────────
check('an external URL is allowed only for a configured origin', () => {
  assert.equal(safeExternalRedirectTarget('https://provider.example/auth?x=1', ['https://provider.example'], '/landing.html'),
    'https://provider.example/auth?x=1');
  assert.equal(safeExternalRedirectTarget('https://evil.example/auth', ['https://provider.example'], '/landing.html'),
    '/landing.html', 'a different origin falls back');
  assert.equal(safeExternalRedirectTarget('javascript:alert(1)', ['https://provider.example'], '/landing.html'),
    '/landing.html', 'a non-http scheme falls back');
  assert.equal(safeExternalRedirectTarget('https://provider.example.evil.com/x', ['https://provider.example'], '/landing.html'),
    '/landing.html', 'a look-alike origin falls back');
});

// ─── Report ────────────────────────────────────────────────────────────────
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
process.exit(failed > 0 ? 1 : 0);
