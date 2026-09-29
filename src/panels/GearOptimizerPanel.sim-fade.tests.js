/**
 * GearOptimizerPanel.sim-fade.tests.js — the Live Simulator drawer's entry fade
 * must not replay when the panel is rebuilt.
 *
 * WHY (user report: "it flashes when I use the class=gop-search-wrap … it
 * refades"): the gear search calls `_softRefreshAll()`, which replaces the whole
 * panel with `slot.innerHTML = _buildHtml(...)` on EVERY keystroke. The fade was
 * a STATIC rule on the drawer (`.gop-sim-drawer { animation: gopFadeIn .25s }`),
 * and the drawer is always rendered when the simulator is enabled — its
 * visibility comes from `_simEnabled && _mode !== 'manual'`, not a user toggle.
 * So on every character the animation restarted on an element that was already
 * open and never going anywhere, and the open drawer visibly re-faded.
 *
 * THE CONTRACT: the fade belongs to a hidden -> shown TRANSITION, not to the
 * drawer's presence. `.gp-strat-pop`'s sibling rule now lives on
 * `.gop-sim-drawer--enter`, applied by the render path only when the previous
 * paint was hidden and this one is not.
 *
 * The drawer is rendered by `getContent()`, so this drives the REAL panel through
 * the parity gate's shared harness (`loadPanelHarness`) — which installs the
 * GearTaxonomy/GearKit bridges a bare vm sandbox lacks (AGENTS §8 trap: a grade
 * consumer loaded without its module silently degrades).
 *
 * Both halves are needed and they are different: a fix that dropped the fade
 * outright would pass "no replay" and fail "still fades on first paint", and one
 * that kept the static rule would pass the second and fail the first.
 *
 * Run with: node --test src/panels/GearOptimizerPanel.sim-fade.tests.js
 *           npm test (auto-discovered by scripts/run-all-tests.mjs)
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

/** The simulator is ON and the mode is not manual, so the drawer renders. */
function storageFor(mode) {
  return {
    getItem: (k) => ({
      td_gop_cat: 'Clothing',
      td_gop_view: 'table',
      td_gop_mode: mode,
      td_gop_sim: '1',
      td_gop_temp: '14',
      td_gop_weather: 'clear',
      td_gop_style: 'overnight',
      td_gop_act: 'hiking',
    }[k] || null),
    setItem() {}, removeItem() {},
  };
}

function loadPanel(mode) {
  return H.loadPanel(PANEL, {
    localStorage: storageFor(mode),
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** Does this paint ask for the entry animation? */
function fadesIn(html) {
  return /class="[^"]*\bgop-sim-drawer--enter\b/.test(html);
}

test('the simulator fade fires on FIRST paint and never on a rebuild', () => {
  const win = loadPanel('recommended');

  const first = win.GearOptimizerPanel.getContent({});
  assert.ok(
    first.indexOf('id="trip-simulator-drawer"') !== -1,
    'precondition: the simulator drawer renders when the simulator is enabled',
  );
  assert.equal(
    fadesIn(first), true,
    'the first paint of an enabled drawer DOES fade in — that appearance is real',
  );

  // The rebuild the search triggers: same panel instance, same state, new markup.
  const rebuild = win.GearOptimizerPanel.getContent({});
  assert.equal(
    fadesIn(rebuild), false,
    'a rebuild does NOT re-fade an already-open drawer (this is the reported flash)',
  );

  // …and again, because a user types more than one character.
  const rebuild2 = win.GearOptimizerPanel.getContent({});
  assert.equal(fadesIn(rebuild2), false, 'still no fade on the next keystroke');
});

test('the fade is a TRANSITION: it comes back only after the drawer was hidden', () => {
  const win = loadPanel('recommended');
  assert.equal(fadesIn(win.GearOptimizerPanel.getContent({})), true, 'first paint fades');

  // Manual mode hides the drawer (`simOn = _simEnabled && _mode !== 'manual'`),
  // so this paint is the hidden one and must not carry the enter class.
  const hidden = win.GearOptimizerPanel.getContent({ mode: 'manual' });
  assert.equal(fadesIn(hidden), false, 'a hidden drawer never asks to fade in');
});
