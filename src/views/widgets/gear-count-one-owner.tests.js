/**
 * gear-count-one-owner.tests.js — PR-SEP-9, audit D12.
 *
 * "How many gear items do I own" was computed twice, from two different key
 * sets, so the dashboard dialer and the Active-Trip dialer could print
 * different counts for the same user — and the second could report a count from
 * a cache nothing has written since the closet was rewritten.
 *
 * The longer chain was not a better answer, only a second one:
 * `td_gear_closet_items` and `gear_items` are written by **nothing** in `src/`
 * or `js/`, so reaching for them could only ever return a fossil. The file's own
 * comment described them as "kept as legacy fallbacks only (no surface writes
 * them today)" — a fallback to keys that do not exist.
 *
 * Both now resolve through the same ordered chain: the canonical
 * `appDataStore.getGearCount()`, then the closet store's `count()`, then the one
 * key that is actually written.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const WIDGET = fs.readFileSync(path.join(ROOT, 'src/views/widgets/TripDialerWidget.mjs'), 'utf8');
const FULL = fs.readFileSync(path.join(ROOT, 'src/views/widgets/TripDialerFullWidget.mjs'), 'utf8');

const DEAD_KEYS = ['td_gear_closet_items', 'gear_items'];

/** Balanced `{…}` body after `marker`. */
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

const FACTS = fs.readFileSync(path.join(ROOT, 'src/views/widgets/trip-dialer-facts.mjs'), 'utf8');

const readCount = bodyOf(WIDGET, 'function readGearItemCount()');
const fullCount = bodyOf(FULL, 'function _readGearClosetCount()');
// The chain now has ONE home (`trip-dialer-facts.mjs`), and the full dialer
// delegates to it — a second inlined copy is exactly the disagreement this
// suite exists to prevent, so the chain is asserted on its owner.
const sharedCount = bodyOf(FACTS, 'export function readRadarGearCount()');

test('both dialers resolve through the SAME ordered chain', () => {
  // The defect was never that one was wrong — it was that they disagreed.
  assert.match(fullCount, /return readRadarGearCount\(\)/,
    '_readGearClosetCount delegates to the shared reader instead of inlining a second chain');
  for (const [name, body] of [['readGearItemCount', readCount], ['readRadarGearCount', sharedCount]]) {
    const a = body.indexOf('appDataStore.getGearCount');
    const b = body.indexOf('gearClosetStore.count');
    const c = body.indexOf("getItem('td_gear_closet')");
    assert.ok(a > -1, name + ': the canonical seam must be preferred');
    assert.ok(b > -1, name + ': the closet store must be consulted');
    assert.ok(c > -1, name + ': the single canonical key is the last resort');
    assert.ok(a < b && b < c, name + ': the chain must be in ONE order, or the two can still disagree');
  }
});

test('the two dead keys are gone from the count', () => {
  // They are the whole reason the longer chain could differ: a fossil read
  // would return a count no live writer ever produced.
  for (const k of DEAD_KEYS) {
    assert.doesNotMatch(sharedCount, new RegExp(k),
      k + ' is written by nothing — a fallback to it can only return stale data');
  }
});

test('nothing in src/ or js/ writes the dead keys (the premise)', () => {
  for (const k of DEAD_KEYS) {
    let hits = '';
    for (const dir of ['src', 'js']) {
      try {
        hits += execFileSync('grep', ['-rl', `setItem('${k}'`, dir, '--include=*.mjs', '--include=*.html'],
          { encoding: 'utf8' });
      } catch (e) { hits += e.stdout || ''; }
    }
    assert.equal(hits.trim(), '', k + ' now has a writer — the removal premise is void');
  }
});

test('the closet store actually offers count()', () => {
  // The chain is only sound if the seam it names exists.
  const store = fs.readFileSync(path.join(ROOT, 'src/stores/gearClosetStore.mjs'), 'utf8');
  assert.match(store, /function count\(\)/, 'gearClosetStore.count() is gone — the chain points at nothing');
  assert.match(store, /return readVisible\(\)\.length/,
    'count() must answer what may be SHOWN — a name whose delete is still owed is not in the ' +
    'closet on screen, so counting it makes the badge contradict the panel');
  assert.match(store, /function readVisible\(\)/,
    'readVisible() is gone — the filtered read every counting/painting surface resolves through');
});

test('the rail badge and the dashboard card count the SAME filtered answer as the panel', () => {
  // The report was a rail badge reading `99+` beside a panel that showed an
  // empty closet: the badge counted the storage copy, the panel paints the
  // tombstone-filtered list. One answer, three surfaces.
  const rail = fs.readFileSync(path.join(ROOT, 'src/shell/chrome/RailMounts.mjs'), 'utf8');
  const card = fs.readFileSync(path.join(ROOT, 'src/views/widgets/GearClosetWidget.mjs'), 'utf8');
  for (const tab of ["'gear': function", "'gear-closet': function"]) {
    const body = bodyOf(rail, tab);
    assert.match(body, /gearClosetStore\.count\(\)/,
      tab + ': the rail badge must ask the closet store, whose count excludes names whose ' +
      'delete is still owed');
    assert.ok(body.indexOf('gearClosetStore.count()') < body.indexOf('appDataStore.getGearList'),
      tab + ': the store must be asked BEFORE the raw storage copy, or the two badge sources disagree');
  }
  assert.match(card, /store\.readVisible\(\)/,
    'the dashboard card (the tele cell) must read the filtered list, not the raw storage copy');
  assert.ok(card.indexOf('readVisible') < card.indexOf("getItem('td_gear_closet')"),
    'and it must not fall through to raw storage after a filtered answer');
});

test('both still answer a number, never a fabricated one', () => {
  // The dialers must stay silent rather than invent a measurement when nothing
  // is available — that was the reason site 1 was written defensively.
  for (const [name, body] of [['readGearItemCount', readCount], ['readRadarGearCount', sharedCount]]) {
    assert.match(body, /return 0;\s*$/, name + ' must still answer a neutral 0');
    assert.match(body, /typeof \w+ === 'number'/, name + ' must type-check what it reads');
  }
});
