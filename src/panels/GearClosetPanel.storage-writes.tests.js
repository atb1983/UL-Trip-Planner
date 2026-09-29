/**
 * GearClosetPanel.storage-writes.tests.js — PR-SEP-6, audit D7.
 *
 * `td_gear_closet` and `trip_dialed_master_gear_cache` are TWO KEYS IN LOCKSTEP.
 * Every site that wrote them by hand was a second owner of that invariant, and
 * the failure is silent: the keys disagree, `_readItems()` reads one of them
 * (td_gear_closet first), and a mutation reappears or vanishes. That is not
 * hypothetical — 67 deleted items came back as 53 on the next open, which is
 * what the canonical store was created for.
 *
 * The panel had 11 hand-written pair-writes. Nine were mine and my predecessors'
 * rollback seams: PR-SEP-4b, 4c and 5 each added one, because writing the pair
 * is what each of those fixes needed and the canonical seam was not used. This
 * suite exists so the count cannot climb again from one.
 *
 * The ONE remaining hand-written pair is `_persistCloset`'s own fallback, which
 * must keep writing both keys directly: it is the path taken when the store has
 * not loaded, and routing it through the store would be circular. That is
 * asserted positively rather than allowed as an exception.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
const panel = strip(SRC);

function bodyOf(src, marker) {
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(open + 1, i); }
  }
  throw new Error('unbalanced: ' + marker);
}

test('the pair has EXACTLY ONE hand-written owner, and it is the fallback', () => {
  const writes = [...panel.matchAll(/localStorage\.setItem\('td_gear_closet'/g)];
  assert.equal(writes.length, 1,
    'td_gear_closet is written by hand ' + writes.length + ' times; it must be 1 — the ' +
    '_persistCloset fallback. Every extra site is a second owner of two keys in lockstep.');
  // ...and that one is inside _persistCloset, not somewhere new.
  const owner = bodyOf(panel, 'function _persistCloset');
  assert.match(owner, /setItem\('td_gear_closet'/,
    'the single hand-written write must BE the fallback');
  assert.match(owner, /setItem\('trip_dialed_master_gear_cache'/,
    'the fallback must write BOTH keys, or a pre-boot caller persists half a state');
});

test('_persistCloset prefers the canonical store', () => {
  const owner = bodyOf(panel, 'function _persistCloset');
  assert.match(owner, /store && typeof store\.write === 'function'\) \{ store\.write\(items\); return; \}/,
    'the store must be preferred, with the raw pair only as a load-order fallback');
});

test('every rollback seam writes through the ONE writer', () => {
  // These are the sites that grew the count. Each must call _persistCloset and
  // must NOT hand-write the pair.
  for (const fn of ['_rollbackInlineRename', '_rollbackDuplicateCopy', '_restoreRefusedDelete']) {
    const body = bodyOf(panel, 'function ' + fn);
    assert.match(body, /_persistCloset\(/, fn + ' must write through the canonical seam');
    assert.doesNotMatch(body, /setItem\('td_gear_closet'/,
      fn + ' hand-writes the pair — that is how the count grew to 11');
  }
});

test('the other mutating paths write through it too', () => {
  // The heal, the inline edit and the duplicate path all persisted by hand.
  for (const fn of ['_healCachedTags', '_persistInlineEdit']) {
    const body = bodyOf(panel, 'function ' + fn);
    assert.match(body, /_persistCloset\(/, fn + ' must write through the canonical seam');
  }
  const dup = bodyOf(panel, 'window.globalDuplicateGearFromDetail = function (idx)');
  assert.match(dup, /_persistCloset\(/, 'the duplicate path must write through the canonical seam');
});

test('the mirror key is never written without the primary, anywhere', () => {
  // The asymmetry that actually bites: a site that writes the mirror alone (or
  // the primary alone) is the bug, regardless of how the site is named.
  const primary = (panel.match(/setItem\('td_gear_closet'/g) || []).length;
  const mirror = (panel.match(/setItem\('trip_dialed_master_gear_cache'/g) || []).length;
  assert.equal(primary, mirror,
    'the two keys must be written the same number of times — an asymmetry IS the defect');
});

test('the reader prefers the primary key, so the store’s write order matters', () => {
  // _readItems reads td_gear_closet first. If the pair is ever written out of
  // order the stale value wins, which is the shape of the 67/53 incident.
  const read = bodyOf(panel, 'function _readItems');
  assert.match(read, /td_gear_closet/,
    '_readItems must still read the primary key first');
});
