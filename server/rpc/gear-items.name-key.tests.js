/**
 * gear-items.name-key.tests.js — the server's gear-name key must be the SAME
 * judgement as the browser's.
 *
 * Audit D8 established three private implementations of "is this the same gear?"
 * that disagreed on any name with a separator. PR-SEP-1 collapsed the browser
 * two into `src/services/gearNameKey.mjs`. PR-SEP-2's server guard needs the
 * rule too, and a server module cannot import a browser ESM seam — so the rule
 * is written twice, ON PURPOSE, and this test is what stops the two from drifting
 * apart again. It is deliberately narrow: the parity of one function.
 *
 * If this fails, a create is refused on the server for a name the closet does
 * not consider a duplicate (or the reverse), and the two surfaces disagree about
 * ownership again — which is the exact failure PR-SEP-1 just closed.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SEAM = path.join(ROOT, 'src', 'services', 'gearNameKey.mjs');
const SERVER = path.join(ROOT, 'server', 'rpc', 'gear-items.js');

// The real browser rule, loaded from the real module.
const seamSrc = fs.readFileSync(SEAM, 'utf8')
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+/gm, 'void ')
  .replace(/^\s*export\s+/gm, '');
const api = new Function('window', seamSrc
  + '; return { normGearName: normGearName };')(undefined);
const clientKey = api.normGearName;

// The real server rule, sliced out of the handler module.
const serverSrc = fs.readFileSync(SERVER, 'utf8');
const m = /function normGearKeyForMatch\(n\) \{([\s\S]*?)\n      \}/.exec(serverSrc);
assert.ok(m, 'normGearKeyForMatch not found in server/rpc/gear-items.js — the guard lost its rule');
// eslint-disable-next-line no-new-func
const serverKey = new Function('return (function(n) {' + m[1] + '\n})')();

test('server and browser agree on EVERY name in the corpus', () => {
  const corpus = [
    'Puffy Jacket', 'Puffy Jacket 🧥', 'Sea to Summit', 'Sea-To-Summit',
    'rain  shell', 'Rain Shell V2', 'MAT_Pro', 'Black Diamond Dawn Patrol 55L',
    'Wool Socks (3-pack)', 'carabinière', 'SILVA Stance Headlamp',
    'Osprey Atmos LTX 65', '', null, undefined, 0, '---', '🎒',
  ];
  for (const n of corpus) {
    assert.equal(
      serverKey(n), clientKey(n),
      'server and browser must key ' + JSON.stringify(n) + ' identically ' +
      '(server=' + JSON.stringify(serverKey(n)) + ', client=' + JSON.stringify(clientKey(n)) + ')',
    );
  }
});

test('the pair D8 disagreed on now agrees (the audit’s own example)', () => {
  // D8: the closet keyed "Sea to Summit" as "sea to summit" and the pack as
  // "seatosummit". The server guard must use the pack's, or a create would be
  // refused for a name the pack does not consider a duplicate.
  assert.equal(serverKey('Sea to Summit'), 'seatosummit');
  assert.equal(serverKey('Sea to Summit'), clientKey('Sea to Summit'));
  // The case the guard actually exists for: a differently-punctuated create must
  // collide with the owned name, not slip through as a new item.
  assert.equal(serverKey('Sea to Summit'), serverKey('sea-to-summit'));
});

test('an empty name never collides with anything', () => {
  // Two unnamed items must not be reported as duplicates of each other, or the
  // guard would refuse every create whose name failed to save.
  assert.equal(serverKey(''), '');
  assert.notEqual(serverKey(''), serverKey('x'));
});
