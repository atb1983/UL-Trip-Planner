/**
 * GearPackWidget.strategy-pop-placement.tests.js — the strategy chip's popover
 * (✨ Recommended ▾) was cut off and painted behind other elements.
 *
 * The mechanism to fix it already existed. The row DETAIL popovers have had a
 * measure-then-flip and a lifted-shell contract since PR-GP-1, and item 29a/29b
 * in GearPackWidget.tests.js pin that the STRATEGY popover is included in the
 * elevation check. What was missing were the two things that check depends on:
 *
 *   1. **`.gp-pack-context` was not a lifted shell.** It carries
 *      `overflow:hidden` for its rounded panel box, and it is the strategy
 *      chip's own container
 *      (`.gp-pack-context > .gp-pc-row1 > .gp-pc-strat > .gp-strat-pop`).
 *      Lifting the card and the widget did nothing for it, so the menu was
 *      clipped against the panel's bottom edge and the choices below the fold
 *      were unreachable — the "cut off" half of the report.
 *
 *   2. **The strategy popover had no placement step at all.** The row popovers
 *      measure the popover against the box that actually clips it and flip it
 *      above the row when it does not fit below. The strategy popover always
 *      opened downward from a row that sits in the pack-context panel's TOP
 *      strip — the worst possible anchor for it.
 *
 * A note on why lifting `.gp-pack-context` is safe: its `overflow:hidden` is
 * there to clip CHILDREN to the rounded box, not to round the background —
 * `border-radius` clips a background on its own. So making it `visible` while
 * a menu is open does not square off the panel's corners.
 *
 * And on the stacking half: `z-index` is inert on a `static` element, so the
 * existing `.gp-pop-open { z-index: 60 }` only reordered things that were
 * already positioned. `.gp-pack-context` is `display:flex` with no `position`,
 * so the lift was incidental for exactly the element that needed it — which is
 * why the menu could still be painted over ("behind other elements").
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/views/widgets/GearPackWidget.mjs'), 'utf8');

/** Source with comments blanked, so assertions see code, not prose about code. */
function code(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const two = src.slice(i, i + 2);
    if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; out += ' '; continue; }
    if (two === '//' && src[i - 1] !== ':' && src[i - 1] !== '"' && src[i - 1] !== "'") {
      const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue;
    }
    out += src[i];
  }
  return out;
}
const CODE = code(SRC);

/** Block after `marker`, by brace balance. */
function blockAfter(src, marker) {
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

test('`.gp-pack-context` is a lifted shell, not a clipping boundary', () => {
  // This is the fix for "cut off". The panel's own container has
  // `overflow:hidden`; while a menu is open it must be lifted with the others,
  // or lifting the card and the widget achieves nothing for this popover.
  const shells = blockAfter(CODE, 'function _gpIsPopShell(node)');
  assert.match(shells, /classList\.contains\('gp-pack-context'\)/,
    '.gp-pack-context is not in the lifted-shell list, so its overflow:hidden still clips the '
    + 'strategy popover against the panel edge');
});

test('the lifted-shell CSS covers `.gp-pack-context` and can actually reorder it', () => {
  // Two halves that are easy to half-do. Listing the class in the rule while
  // the element stays `static` means the `z-index` is inert and the menu can
  // still be painted over — which is the "behind other elements" half.
  const rule = /\.gp-card\.gp-pop-open[^{]*\{([^}]*)\}/.exec(CODE);
  assert.ok(rule, 'the gp-pop-open shell rule is gone');
  // `rule[0]` is the whole rule INCLUDING its selector list — the class has to
  // be named there. Asserting on the declaration block instead would pass on a
  // rule that lifts nothing.
  assert.match(rule[0], /\.gp-pack-context\.gp-pop-open/,
    'the CSS does not lift .gp-pack-context, so the JS change alone fixes nothing');
  assert.match(rule[1], /overflow:\s*visible\s*!important/,
    'the lift must actually un-clip, not only reorder');
  const posRule = /\.gp-pack-context\.gp-pop-open\s*\{([^}]*)\}/.exec(CODE);
  assert.ok(posRule, 'there is no .gp-pack-context.gp-pop-open rule of its own');
  assert.match(posRule[1], /position:\s*relative/,
    'the lifted panel is still `static`, so `z-index: 60` is inert and the menu can still be '
    + 'painted over by the rows and cards below it');
});

test('the strategy popover PLACES itself, like the row popovers already do', () => {
  // The "cut off" fix alone leaves a menu that renders downward into a panel
  // whose top strip has almost no room under it. The row popovers solve this
  // by measuring and flipping; the strategy popover had no such step at all.
  //
  // The placement moved into `_gpOpenPop` on 2026-12-01, when the Autofill CTA
  // gained its own apply sheet and both menus needed the same measure-then-flip.
  // The rule is unchanged; only its home is shared.
  const toggle = blockAfter(CODE, 'function _gpOpenPop(slotEl, pop, trigger, focusSel)');
  assert.match(toggle, /_gpPopClipBox\(/,
    'the strategy popover never consults the clip box, so it cannot know it does not fit below');
  assert.match(toggle, /roomBelow/,
    'no measurement of the room below the trigger');
  assert.match(toggle, /roomAbove/,
    'no measurement of the room above the trigger, so there is nothing to flip into');
  assert.match(toggle, /offsetHeight|getBoundingClientRect/,
    'the popover is never measured, so a fixed-height guess would stand in for the real thing — '
    + 'that is the mistake the row popover comment records');
  assert.match(toggle, /style\.bottom\s*=\s*'calc\(100% \+ 6px\)'/,
    'the flip above the trigger is missing');
});

test('the menu is re-hidden and un-placed on close, not left lifted', () => {
  // The flip writes inline top/bottom, and the lift is a class. Both are state
  // that outlives the menu unless the close path clears them — a panel left
  // `overflow:visible` for the rest of the session, or a stale `bottom` that
  // survives into the next open.
  // Shared by both menus since 2026-12-01 (see `_gpOpenPop` above).
  const close = blockAfter(CODE, 'function _gpClosePop(slotEl, pop, trigger, restoreFocus)');
  assert.match(close, /style\.top\s*=\s*''/,
    'close does not clear the inline `top` the placement step wrote');
  assert.match(close, /style\.bottom\s*=\s*''/,
    'close does not clear the inline `bottom`, so a flipped menu stays flipped on the next open');
  assert.match(close, /_syncGpPopCardClass\(/,
    'close does not release the lifted shells — the panel would stay overflow:visible for the '
    + 'rest of the session after one menu');
});

test('the placement is driven by the CLIP BOX, never the viewport', () => {
  // The panel is a scroller: a row can have 300px of screen below it and
  // almost none inside the body. Measuring against the viewport is the mistake
  // the row popover's own comment records, and re-introducing it here would
  // make the menu open downward into the real clip again.
  const toggle = blockAfter(CODE, 'function _gpOpenPop(slotEl, pop, trigger, focusSel)');
  assert.match(toggle, /clipRect\s*\?\s*clipRect\.bottom\s*:\s*window\.innerHeight/,
    'the strategy popover does not fall back to the clip box boundary');
  assert.doesNotMatch(toggle, /roomBelow\s*=\s*window\.innerHeight/,
    'the room below is measured against the viewport rather than the clip box');
});
