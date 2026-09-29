/**
 * GearClosetPanel.duplicate-minting.tests.js — PR-SEP-4c, the last piece of
 * audit D4.
 *
 * Two things were wrong with Duplicate, and both are the same character as the
 * rest of this audit: something reported success and changed nothing.
 *
 * 1. Pressing Duplicate twice minted the SAME "<name> (Copy)" both times. The
 *    local list then held two rows with one name, the sheets upsert overwrote the
 *    first copy, and the panel showed two `(Copy)` rows while the server held
 *    one — until the next mount cleared `_gearFetched` and the phantom vanished.
 * 2. The RPC failure was swallowed with `.catch(function () {})`, so a copy the
 *    server never took sat in the closet looking real, and `_gearFetched` stayed
 *    true so nothing forced a refetch to reveal it.
 *
 * The minting is a PURE function of (items, base), so rather than assert on the
 * source's shape this suite lifts the real shipped `_mintDuplicateName` out of
 * the file and runs it, against the real PR-SEP-1 seam. A source pin could only
 * have described the fix; this one can fail if the fix does not mint.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');
const SEAM = fs.readFileSync(
  path.join(ROOT, 'src', 'services', 'gearNameKey.mjs'), 'utf8');

const seamSrc = SEAM.replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+/gm, 'void ')
  .replace(/^\s*export\s+/gm, '');
const GearNameKey = new Function('window', seamSrc
  + '; return { normGearName: normGearName };')({ GearNameKey: null });

// The REAL shipped minter, extracted and run.
const body = /function _mintDuplicateName\(items, base\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
assert.ok(body, '_mintDuplicateName is missing — the duplicate name is not unique any more');
const mint = new Function('window',
  'return (function (items, base) {' + body[1] + '\n})')({ GearNameKey });
const norm = GearNameKey.normGearName;

test('the first copy is still "<name> (Copy)" — the common case is unchanged', () => {
  assert.equal(mint([{ name: 'Rain Shell' }], 'Rain Shell'), 'Rain Shell (Copy)');
});

test('pressing Duplicate twice mints a DIFFERENT name', () => {
  // The original defect, stated as the test that fails on it.
  const items = [{ name: 'Rain Shell' }];
  const first = mint(items, 'Rain Shell');
  items.push({ name: first });
  const second = mint(items, 'Rain Shell');
  assert.equal(first, 'Rain Shell (Copy)');
  assert.equal(second, 'Rain Shell (Copy 2)',
    'the second Duplicate must not mint the name that is already taken');
  assert.notEqual(norm(first), norm(second), 'the two copies must be different items');
});

test('a long run never collides', () => {
  const items = [{ name: 'Puffy Jacket' }];
  const made = [];
  const takenKeys = () => {
    const s = {};
    for (const it of items) s[norm(it.name)] = true;
    return s;
  };
  for (let i = 0; i < 25; i += 1) {
    const n = mint(items, 'Puffy Jacket');
    assert.equal(takenKeys()[norm(n)], undefined, 'minted an already-owned name: ' + n);
    items.push({ name: n });
    made.push(n);
  }
  assert.equal(new Set(made.map(norm)).size, 25, 'every minted name must be distinct');
  assert.equal(made[0], 'Puffy Jacket (Copy)');
  assert.equal(made[1], 'Puffy Jacket (Copy 2)');
  assert.equal(made[24], 'Puffy Jacket (Copy 25)');
});

test('the mint goes through the ONE normalizer, not a private compare', () => {
  // D8's lesson: a surface needing "do I own this?" must ask the seam. A local
  // comparison here is how the three-way split started.
  assert.match(body[1], /window\.GearNameKey\.normGearName/,
    'the minter must delegate ownership to the shared seam');
  // Proved by behaviour: a punctuation variant of an existing copy is still
  // treated as taken, which only holds if the seam's rule is in force.
  const items = [{ name: 'Rain Shell' }, { name: 'Rain Shell (Copy)' }];
  const next = mint(items, 'Rain Shell');
  assert.equal(next, 'Rain Shell (Copy 2)');
});

test('a name that differs only by punctuation is already owned', () => {
  // If the minter compared raw strings it would mint "Sea-To-Summit (Copy)" for
  // an existing "Sea to Summit (Copy)" — a duplicate by the app's own rule.
  const items = [{ name: 'Sea to Summit' }, { name: 'Sea to Summit (Copy)' }];
  assert.equal(mint(items, 'Sea to Summit'), 'Sea to Summit (Copy 2)');
});

test('the failure is REPORTED and rolled back, not swallowed', () => {
  // Scoped to the function body, and whitespace-tolerant. An earlier version
  // matched the exact one-line swallowed form and a mutation that merely
  // re-wrapped it onto its own line SURVIVED — the assertion described one
  // formatting of the bug rather than the bug. The empty catch is now matched
  // anywhere inside the handler, however it is laid out.
  const dupFn = /window\.globalDuplicateGearFromDetail = function \(idx\) \{([\s\S]*?)\n {4}\};/.exec(PANEL);
  assert.ok(dupFn, 'globalDuplicateGearFromDetail is missing');
  // Strip comments before asserting. The fix's own comment quotes the swallowed
  // form it replaced — `.catch(function () {})` — so an assertion over raw
  // source flagged the very prose documenting the bug. Source-shape assertions
  // must see CODE, not commentary about code.
  const dupBody = dupFn[1]
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  assert.doesNotMatch(dupBody, /\.catch\(function \(\)\s*\{\s*\}\s*\)/,
    'an empty catch is back — a copy the server rejected would sit in the closet looking real');
  assert.doesNotMatch(dupBody, /\.catch\(function \(\)\s*\{\s*\}\)(\s*;|\s*\))/,
    'an empty catch is back');
  assert.match(dupBody, /_rollbackDuplicateCopy\(slotEl, dupIndex, dup,/,
    'a failed duplicate must roll the local push back');
  assert.match(dupBody, /\.then\(null, function \(err\)/,
    'the rejection must be handled, not merely chained');

  const fn = /function _rollbackDuplicateCopy\(slotEl, dupIndex, dup, reason\) \{([\s\S]*?)\n {2}\}/.exec(PANEL);
  assert.ok(fn, 'the rollback seam is missing');
  assert.match(fn[1], /now\.splice\(at, 1\)/, 'the phantom copy must be removed');
  assert.match(fn[1], /globalShowToast/, 'the user must be told it was not saved');
  // Removing by index alone could delete a DIFFERENT row after a re-order.
  assert.match(fn[1], /now\[i\] === dup/, 'removal must prefer identity over index');
});

test('_gearFetched is cleared on rollback, so the next mount can see the truth', () => {
  const fn = /function _rollbackDuplicateCopy\(slotEl, dupIndex, dup, reason\) \{([\s\S]*?)\n {2}\}/.exec(PANEL)[1];
  assert.match(fn, /slotEl\._gearFetched = false/,
    'leaving _gearFetched true is what let the phantom persist in the first place');
});
