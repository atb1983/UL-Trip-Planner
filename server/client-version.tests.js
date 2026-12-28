'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { applyClientVersion, resolveClientVersion } = require('./client-version');

const loginHtml = fs.readFileSync(path.join(__dirname, '..', 'src', 'auth', 'Login.html'), 'utf8');

assert.equal(
  (loginHtml.match(/__CLIENT_VERSION_ID__/g) || []).length,
  1,
  'Login.html ships exactly one serve-time client version token'
);
assert.equal(
  /<\?!= include\('src\/utils\/ver'\); \?>/.test(loginHtml),
  false,
  'Login.html no longer carries the GAS-style version include'
);

const stamp = resolveClientVersion();
assert.ok(/^\d+$/.test(stamp) || stamp === 'local-dev', 'version resolves to a timestamp or dev fallback');
assert.equal(applyClientVersion('v="__CLIENT_VERSION_ID__"'), 'v="' + stamp + '"', 'token is substituted');
assert.equal(applyClientVersion('no token here'), 'no token here', 'plain HTML is unchanged');

console.log('client-version.tests.js: all assertions passed');
