/**
 * GearClosetPanel.backpack-merge.tests.js — PR-SEP-8b, audit D11.
 *
 * `_itemToEditVocabulary` hands the edit dialog a full field set INCLUDING the
 * backpack spec (`isBackpack`, `capacityL`, `comfortWeightG`), and the detail
 * card reads all three. The `onSave` merge copied every other field and not
 * these.
 *
 * The consequence was subtler than a lost field, because `merged` starts as a
 * copy of `orig`: the value the user had just edited AWAY from was retained
 * instead. So editing a backpack's capacity silently did nothing to the cached
 * item.
 *
 * The refetch that follows would eventually correct the list — but not before
 * `_refreshDetailSubpanel(fresh, idx)` repaints the open detail from the merged
 * cache, so the card the user is actually looking at showed the OLD capacity
 * until a reload. That ordering is the whole finding, so it is asserted here:
 * the merge must carry the fields, and the detail repaint must read the merged
 * copy rather than the pre-edit item.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(
  path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

/** Balanced `{…}` body after `marker`, so indentation cannot matter. */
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

const strip = (s) => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

const merge = strip(bodyOf(SRC, 'function _openEditForm'));

test('the dialog is SENT the backpack spec (the other half of the contract)', () => {
  const vocab = strip(bodyOf(SRC, 'function _itemToEditVocabulary'));
  assert.match(vocab, /isBackpack/, 'the vocabulary must carry isBackpack');
  assert.match(vocab, /capacityL/, 'the vocabulary must carry capacityL');
  assert.match(vocab, /comfortWeightG/, 'the vocabulary must carry comfortWeightG');
});

test('the onSave merge copies all three back', () => {
  // This is the defect: the dialog sent them, the merge dropped them, and
  // because `merged` starts as a copy of `orig` the OLD value survived — so
  // the edit read as successful and did nothing.
  assert.match(merge, /merged\.isBackpack\s*=\s*updatedItem\.isBackpack === true/,
    'isBackpack must be merged — the detail card reads it');
  assert.match(merge, /merged\.capacityL\s*=\s*Number\(updatedItem\.capacityL\)/,
    'capacityL must be merged');
  assert.match(merge, /merged\.comfortWeightG\s*=\s*Number\(updatedItem\.comfortWeightG\)/,
    'comfortWeightG must be merged');
});

test('a numeric field is only taken when the dialog actually sent one', () => {
  // Blanket copying would let an unrelated edit blank a backpack's spec by
  // omission — the mirror image of the bug being fixed.
  assert.match(merge, /capacityL != null && updatedItem\.capacityL !== '' && !isNaN/,
    'an absent or non-numeric capacity must not overwrite the existing one');
  assert.match(merge, /comfortWeightG != null && updatedItem\.comfortWeightG !== '' && !isNaN/,
    'an absent or non-numeric comfort weight must not overwrite the existing one');
});

test('the detail repaint reads the MERGED copy, which is why the field mattered', () => {
  // The ordering that produced the reported symptom: the detail card is
  // repainted from `_readItems()[idx]` — the merged cache — BEFORE the refetch
  // lands. If it repainted from the pre-edit `item`, D11 would be invisible.
  assert.match(merge, /var fresh = _readItems\(\)\[idx\] \|\| item;/,
    'the detail must be repainted from the merged cache');
  assert.match(merge, /_refreshDetailSubpanel\(fresh, idx\)/,
    'the repaint must use that merged copy');
  assert.match(merge, /_gearFetched = false/,
    'the refetch that eventually corrects the list must still be armed');
});

test('the backpack fields are read by the detail card the merge feeds', () => {
  // Ties the fix to its consumer, so a future rename cannot quietly make this
  // a no-op again.
  const detail = strip(SRC);
  assert.match(detail, /item\.capacityL/, 'the card reads capacityL');
  assert.match(detail, /item\.comfortWeightG/, 'the card reads comfortWeightG');
  assert.match(detail, /item\.isBackpack === true/, 'the card reads isBackpack');
});

test('the detail head re-writes its icon as MARKUP after an edit', () => {
  // `_refreshDetailSubpanel` used textContent, so an edit-save turned the
  // subcategory SVG into visible "<svg …" text in the head (user report).
  // The icon is internal icon markup, never item/user input.
  const body = bodyOf(SRC, 'function _refreshDetailSubpanel');
  assert.match(body, /iconEl\.innerHTML = built\.icon/,
    'the refreshed icon is injected as markup');
  assert.ok(!/iconEl\.textContent = built\.icon/.test(body),
    'the icon is never written as text');
});
