/**
 * card-toggles.tests.js — the designer cards' collapse owner keeps its header
 * honest.
 * ==========================================================================
 *
 * User request (2026-10): "clicking on the header it should collapse and expand
 * the card, and this is missing the collapsable/expandable canon button" — the
 * Conditions and Trip Score card heads now carry the shared `.br-card-toggle`
 * beside the widget chrome's ⛶, and both are wired to the ONE collapse owner
 * (`_tdToggleCardWithHead` behind `tdToggleEnvCard` / `tdToggleScoreCard`).
 *
 * What this file pins is the invariant that makes those two entrances safe:
 * the card's `.collapsed` class is the single state, and `aria-expanded` + the
 * ▾/▸ glyph on the head's canonical button follow it. A card expanded by
 * tapping its header must not keep showing the "collapsed" mark, and a card
 * collapsed by the button must not leave `aria-expanded="true"` behind.
 *
 * The real `environment.mjs` is loaded (the same strip-imports sandbox the
 * i18n suite uses), so this measures the module, not a copy of its rules.
 *
 * Run: node js/views/trip-designer/card-toggles.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DESIGNER_DIR = __dirname;

let passed = 0;
let failed = 0;
function assert(cond, label) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  \u2717 ' + label);
}

function stripImports(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

function loadEnvironment() {
  const win = {
    localStorage: { getItem: function () { return null; }, setItem: function () {} },
  };
  win.window = win;
  const sandbox = {
    console,
    window: win,
    globalThis: null,
    document: undefined,
    Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat,
    String, Number, Object, Array, Boolean, RegExp,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(stripImports(fs.readFileSync(path.join(DESIGNER_DIR, 'environment.mjs'), 'utf8')), sandbox);
  return sandbox;
}

/**
 * A card as the toggle sees it: the collapsed class, the head, and the head's
 * canonical button. Deliberately NOT a DOM — each element records exactly what
 * the toggle is allowed to touch, so a toggle that reached for something else
 * would throw instead of passing.
 */
function fakeCard(headId) {
  const head = {
    attrs: {},
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    querySelector: function (sel) { return sel === '.br-card-toggle' ? this._btn : null; },
    _btn: null,
  };
  head._btn = {
    attrs: {}, text: '\u25BE',
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    _text: '\u25BE',
  };
  const set = {};
  const card = {
    classList: {
      toggle: function (c) { if (set[c]) { delete set[c]; return false; } set[c] = true; return true; },
      contains: function (c) { return !!set[c]; },
    },
    querySelector: function (sel) { return sel === headId ? head : null; },
  };
  return { card: card, head: head, btn: head._btn };
}

const sb = loadEnvironment();

assert(typeof sb.tdToggleEnvCard === 'function', 'tdToggleEnvCard is exported (conditions card owner)');
assert(typeof sb.tdToggleScoreCard === 'function', 'tdToggleScoreCard is exported (trip score card owner)');
assert(typeof sb.tdToggleRisksCard === 'function', 'tdToggleRisksCard still exists (Quick Risks untouched)');

// Conditions card: the head id is the one the card actually renders.
{
  const f = fakeCard('#td-env-head-toggle');
  const collapsed = sb.tdToggleEnvCard(f.card);
  assert(collapsed === true, 'env: the first toggle collapses (card class is the state)');
  assert(f.card.classList.contains('collapsed'), 'env: the card carries .collapsed');
  assert(f.head.getAttribute('aria-expanded') === 'false', 'env: the head reports aria-expanded=false');
  assert(f.btn.getAttribute('aria-expanded') === 'false', 'env: the head BUTTON reports aria-expanded=false');
  assert(f.btn.textContent === '\u25B8', 'env: the canonical button glyph flips to the collapsed mark (got ' + f.btn.textContent + ')');

  const again = sb.tdToggleEnvCard(f.card);
  assert(again === false, 'env: the second toggle expands');
  assert(!f.card.classList.contains('collapsed'), 'env: the .collapsed class is gone');
  assert(f.head.getAttribute('aria-expanded') === 'true', 'env: the head reports aria-expanded=true');
  assert(f.btn.getAttribute('aria-expanded') === 'true', 'env: the head BUTTON reports aria-expanded=true');
  assert(f.btn.textContent === '\u25BE', 'env: the glyph is back to the expanded mark (got ' + f.btn.textContent + ')');
}

// Trip Score card: same contract, its own head id — a card whose head is never
// updated is the bug this owner exists to prevent.
{
  const f = fakeCard('#td-env-score-toggle');
  sb.tdToggleScoreCard(f.card);
  assert(f.card.classList.contains('collapsed'), 'score: the card carries .collapsed');
  assert(f.head.getAttribute('aria-expanded') === 'false', 'score: the head reports aria-expanded=false');
  assert(f.btn.getAttribute('aria-expanded') === 'false', 'score: the head BUTTON reports aria-expanded=false');
  assert(f.btn.textContent === '\u25B8', 'score: the canonical button glyph flips too');
  sb.tdToggleScoreCard(f.card);
  assert(!f.card.classList.contains('collapsed')
    && f.head.getAttribute('aria-expanded') === 'true'
    && f.btn.textContent === '\u25BE',
    'score: expanding restores class + aria + glyph together');
}

// The WRONG head id must not be claimed: the env owner looks at the conditions
// head only, so a score card handed to it cannot be half-updated (its own head
// would silently keep aria-expanded=true while the card collapsed).
{
  const f = fakeCard('#td-env-score-toggle');
  sb.tdToggleEnvCard(f.card);
  assert(f.card.classList.contains('collapsed'), 'cross-check: the env owner still flips the card');
  assert(f.head.getAttribute('aria-expanded') === null,
    'cross-check: it does NOT touch the score head (each card owns its own header)');
}

// The button is optional at the call site (older markup / a head without the
// canonical control): the toggle must still flip the card + the head rather
// than throwing or bailing out.
{
  const f = fakeCard('#td-env-head-toggle');
  f.head._btn = null;
  sb.tdToggleEnvCard(f.card);
  assert(f.card.classList.contains('collapsed')
    && f.head.getAttribute('aria-expanded') === 'false',
    'a head without the canonical button still collapses and stays honest');
}

// A card that is not a real element (the render pass runs against stubs in
// headless contexts) must be a no-op, never a crash that breaks the mount.
{
  assert(sb.tdToggleEnvCard(null) === false, 'a null card is a safe no-op');
  assert(sb.tdToggleScoreCard({}) === false, 'a card without classList is a safe no-op');
}

console.log('\ncard-toggles.tests.js: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) {
  console.log('FAIL');
  process.exit(1);
}
console.log('ALL PASS');
