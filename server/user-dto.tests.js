'use strict';

/**
 * server/user-dto.tests.js — PR-R1.2 safe user-data projections.
 *
 * Unit tests for server/user-dto.js plus a static audit of server/server.js
 * that fails if a sensitive field ever appears in a JSON response body:
 *   - no `res.json(req.user)` / `res.json(user)` broad document serialization;
 *   - the auth user routes serialize through toPublicUser();
 *   - password / reset / verification token fields never appear in a
 *     res.json body;
 *   - any res.json body that includes `apiKeys` must also carry the masked
 *     status DTO (the §3.4 browser-provider exception is the only place raw
 *     keys may appear, and it is paired with the redacted surface).
 *
 * Limitation (documented): the audit scans `res.json(...)` bodies only. RPC
 * results flow through the dispatcher's own serialization and are NOT
 * scanned here — RPC handlers that return user data must use a DTO or
 * redactUserObject() themselves.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC_USER_FIELDS, SENSITIVE_USER_FIELDS, redactUserObject, toPublicUser } = require('./user-dto');

// ─── toPublicUser allowlist ──────────────────────────────────────────────────
const fullDoc = {
  _id: '507f1f77bcf86cd799439011',
  username: 'hiker',
  email: 'hiker@example.com',
  displayName: 'Hiker One',
  photo: 'https://example.com/pic.jpg',
  authType: 'local',
  isEmailVerified: true,
  isDeveloper: false,
  password: 'hashed-password-value',
  emailVerifyToken: 'sha256-token-1',
  emailVerifyExpires: new Date('2099-01-01'),
  passwordResetToken: 'sha256-token-2',
  passwordResetExpires: new Date('2099-01-01'),
  apiKeys: { openweather: 'w_raw' },
  createdAt: new Date('2024-01-01'),
  __v: 0,
};

const publicUser = toPublicUser(fullDoc);
assert.deepEqual(Object.keys(publicUser).sort(), [...PUBLIC_USER_FIELDS].sort(),
  'toPublicUser output contains exactly the documented public allowlist');
assert.equal(publicUser.id, '507f1f77bcf86cd799439011', 'toPublicUser maps _id to the public id');
assert.equal(publicUser.username, 'hiker', 'toPublicUser keeps the username');
assert.equal(publicUser.isEmailVerified, true, 'toPublicUser keeps isEmailVerified');
for (const sensitive of SENSITIVE_USER_FIELDS) {
  assert.ok(!Object.prototype.hasOwnProperty.call(publicUser, sensitive),
    'toPublicUser never includes the sensitive field ' + sensitive);
}
assert.ok(!JSON.stringify(publicUser).includes('hashed-password-value'), 'public user JSON has no password');
assert.ok(!JSON.stringify(publicUser).includes('w_raw'), 'public user JSON has no raw API key');
assert.equal(toPublicUser(null), null, 'toPublicUser(null) is null');

const sparse = toPublicUser({ _id: 'abc', username: 'x' });
assert.equal(sparse.email, '', 'missing email normalizes to empty string');
assert.equal(sparse.photo, null, 'missing photo normalizes to null');
assert.equal(sparse.authType, 'local', 'missing authType normalizes to local');
assert.equal(sparse.isDeveloper, false, 'missing isDeveloper normalizes to false');

// ─── redactUserObject ────────────────────────────────────────────────────────
const redacted = redactUserObject(fullDoc);
for (const sensitive of SENSITIVE_USER_FIELDS) {
  assert.ok(!Object.prototype.hasOwnProperty.call(redacted, sensitive),
    'redactUserObject strips the sensitive field ' + sensitive);
}
assert.equal(redacted.username, 'hiker', 'redactUserObject keeps public fields');
assert.equal(redacted.__v, 0, 'redactUserObject keeps non-sensitive internals');
assert.deepEqual(redactUserObject(null), null, 'redactUserObject(null) passes through');
assert.equal(redactUserObject('string'), 'string', 'redactUserObject passes non-objects through');

// ─── Static audit of server.js response boundaries ───────────────────────────
const serverSrc = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const authRoutesSrc = fs.readFileSync(path.join(__dirname, 'auth', 'auth.routes.mjs'), 'utf8');

// No broad full-document user serialization.
assert.ok(!/res\.json\(\s*req\.user\b/.test(serverSrc), 'server.js never calls res.json(req.user)');
assert.ok(!/res\.json\(\s*user\s*\)/.test(serverSrc), 'server.js never calls res.json(user)');

// The three auth user routes serialize through the canonical DTO.
const dtoUses = (serverSrc.match(/user:\s*toPublicUser\(/g) || []).length
  + (authRoutesSrc.match(/user:\s*toPublicUser\(/g) || []).length;
assert.ok(dtoUses >= 3, 'register, login, and /api/auth/check use toPublicUser() (found ' + dtoUses + ')');

// Extract the argument of every res.json(...) call (string-aware). Auth
// responses now live in the extracted router, so scan both composition and
// route modules.
const responseSource = serverSrc + '\n' + authRoutesSrc;
function extractResJsonArgs(source) {
  const args = [];
  const re = /res\.json\(/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    let inStr = null;
    for (; i < source.length; i++) {
      const ch = source[i];
      if (inStr) {
        if (ch === '\\') { i += 1; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          args.push(source.slice(m.index + 'res.json('.length, i));
          break;
        }
      }
    }
  }
  return args;
}

// Blank string/template literals out of a res.json argument so regex checks
// cannot false-positive (or false-negative) on message text like
// `'password: try again'` or `'apiKeys: n/a'`. Keys we care about are real
// object keys, which are never inside string literals.
function blankStringLiterals(arg) {
  let out = '';
  let inStr = null;
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i];
    if (inStr) {
      if (ch === '\\') { i += 1; out += '  '; continue; }
      out += ' ';
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; out += ' '; continue; }
    out += ch;
  }
  return out;
}

const FORBIDDEN_SERIALIZED_FIELDS = [
  'password',
  'passwordResetToken',
  'passwordResetExpires',
  'emailVerifyToken',
  'emailVerifyExpires',
];

let apiKeyBlocksWithStatusDto = 0;
for (const rawArg of extractResJsonArgs(responseSource)) {
  const arg = blankStringLiterals(rawArg);
  // Broad-document serialization in object-key and spread forms must not
  // appear inside a response body (apiKeys is a default-selected field, so
  // `user: req.user` or `{ ...user }` would leak it silently).
  assert.ok(!/user:\s*req\.user\b/.test(arg), 'a res.json body must not set user: req.user');
  assert.ok(!/user:\s*user\b/.test(arg), 'a res.json body must not set user: user');
  assert.ok(!/\.\.\.req\.user\b/.test(arg), 'a res.json body must not spread req.user');
  assert.ok(!/\.\.\.user\b/.test(arg), 'a res.json body must not spread user');
  for (const field of FORBIDDEN_SERIALIZED_FIELDS) {
    assert.ok(!new RegExp('\\b' + field + '\\s*:').test(arg),
      'a res.json body must never serialize `' + field + '`');
  }
  // PR-A3: raw key material must NEVER appear in a res.json body. The §3.4
  // browser-provider exception is closed — the legacy GET /api-keys response
  // was reduced to the masked status DTO, and provider calls run through
  // server-owned /api/providers/* adapters. (Handles both `apiKeys: value`
  // and shorthand `effectiveApiKeys,` keys.) The sub-assertion below is a
  // defensive guard: if a future route reintroduces raw material it must at
  // least pair it with the masked DTO, but the final `=== 0` is the gate.
  if (/\b(?:apiKeys|effectiveApiKeys|devEnvKeys)\s*(?::|,)/.test(arg)) {
    assert.ok(/status:\s*buildApiKeyStatusDto/.test(arg),
      'any res.json body carrying raw key material must also carry the masked status DTO');
    apiKeyBlocksWithStatusDto += 1;
  }
}
assert.equal(apiKeyBlocksWithStatusDto, 0,
  'no res.json body serializes raw key material after PR-A3 (found ' + apiKeyBlocksWithStatusDto + ')');

console.log('user-dto.tests.js: all assertions passed');
