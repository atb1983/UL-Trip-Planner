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
 * `.td-side-drawer--enter` (canonical SideDrawer), applied by the render path only when the previous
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
const fs = require('node:fs');
const path = require('node:path');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

/** The simulator is ON and the mode is not manual, so the drawer renders. */
function storageFor(mode, extra) {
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
      ...(extra || {}),
    }[k] || null),
    setItem() {}, removeItem() {},
  };
}

function loadPanel(mode, extraStorage) {
  return H.loadPanel(PANEL, {
    localStorage: storageFor(mode, extraStorage),
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** Does this paint ask for the entry animation? */
function fadesIn(html) {
  return /class="[^"]*\btd-side-drawer--enter\b/.test(html);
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

test('the simulator sits in a left-side drawer with collapse and auto-hide controls', () => {
  const win = loadPanel('recommended');
  const html = win.GearOptimizerPanel.getContent({});
  assert.match(html, /class="gop-layout[^"]*\btd-side-drawer-layout--open\b/,
    'the simulator opens in the side-drawer layout');
  const drawerAt = html.indexOf('id="trip-simulator-drawer"');
  const mainAt = html.search(/class="[^"]*\bgop-main\b/);
  assert.ok(drawerAt !== -1 && mainAt !== -1 && drawerAt < mainAt,
    'the drawer precedes the main column in the DOM (above it on narrow screens)');
  assert.match(html, /id="btn-collapse-sim-drawer"[^>]*aria-expanded="true"[^>]*aria-controls="gop-sim-body"/,
    'the drawer keeps its collapse/expand disclosure');
  assert.match(html, /id="btn-autohide-sim-drawer"[^>]*aria-pressed="false"/,
    'auto-hide is offered as a toggle and starts off');

  const autoWin = loadPanel('recommended', { td_gop_simautohide: '1' });
  const autoHtml = autoWin.GearOptimizerPanel.getContent({});
  assert.match(autoHtml, /class="gop-layout[^"]*\btd-side-drawer-layout--autohide\b/,
    'a stored auto-hide preference puts the layout in its auto-hide state');
  assert.match(autoHtml, /id="btn-autohide-sim-drawer"[^>]*aria-pressed="true"/,
    'the auto-hide toggle reflects the stored preference');
  assert.match(autoHtml, /id="btn-reveal-sim-drawer"[^>]*data-td-side-drawer="reveal"/,
    'the auto-hidden rail carries the subtle right-arrow reveal button');
});

test('the canonical side-drawer CSS pins the drawer, collapses it to a rail, and reveals on hover/focus', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'components', 'SideDrawer.css'), 'utf8');
  assert.match(css, /\.td-side-drawer-layout--open\s*\{\s*grid-template-columns:\s*minmax\(var\(--td-side-drawer-width-min,\s*280px\),\s*var\(--td-side-drawer-width-max,\s*340px\)\)\s+minmax\(0,\s*1fr\)/,
    'desktop layout reserves the left column for the drawer');
  assert.match(css, /\.td-side-drawer-layout--collapsed,[\s\S]{0,160}grid-template-columns:\s*var\(--td-side-drawer-rail-width,\s*54px\)\s+minmax\(0,\s*1fr\)/,
    'collapsed drawer shrinks to a narrow left rail');
  assert.match(css, /\.td-side-drawer-layout > \.td-side-drawer-main\s*\{[\s\S]{0,80}grid-column:\s*2/,
    'main content sits in the right column');
  assert.match(css, /\.td-side-drawer-layout > \.td-side-drawer\s*\{[\s\S]{0,80}grid-column:\s*1/,
    'the drawer sits in the left column');
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer:hover\)/,
    'auto-hide expands the drawer on pointer hover');
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer__top :focus\)/,
    'and on keyboard focus in the header');
  assert.match(css, /\.td-side-drawer-layout--open\.td-side-drawer-layout--autohide:has\(\.td-side-drawer__body :focus\)/,
    'or body controls');
  assert.match(css, /\.td-side-drawer__reveal\s*\{/,
    'the hidden rail exposes the reveal arrow');
  assert.match(css, /\.td-side-drawer--collapsed\s*\{[\s\S]{0,160}height:\s*calc\(100vh - 96px\)/,
    'the collapsed rail uses the available viewport height');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]{0,160}\.td-side-drawer--enter\s*\{\s*animation:\s*none/,
    'reduced motion disables the entry fade');
});

test('the simulator drawer uses a compact left-rail form and card layout', () => {
  const css = fs.readFileSync(path.join(__dirname, 'GearOptimizerPanel.css'), 'utf8');
  assert.match(css, /\.gop-layout\s*\{[\s\S]{0,120}--td-side-drawer-width-min:\s*320px;[\s\S]{0,120}--td-side-drawer-width-max:\s*380px;/,
    'the simulator widens the canonical drawer for its scenario controls');
  assert.match(css, /\.gop-sim-body\s*\{[\s\S]{0,120}display:\s*flex;[\s\S]{0,80}gap:\s*12px;/,
    'the drawer body has one consistent vertical rhythm');
  assert.match(css, /\.gop-sim-drawer \.sim-pills-row\s*\{[\s\S]{0,120}display:\s*grid;[\s\S]{0,120}grid-template-columns:\s*1fr;/,
    'scenario pills become full-width rows inside the narrow drawer');
  assert.match(css, /\.gop-sim-drawer \.sim-param-pill\s*\{[\s\S]{0,160}min-height:\s*44px;/,
    'scenario rows keep the 44px touch target');
  assert.match(css, /\.gop-sim-drawer \.sim-cockpit-action-btn\s*\{[\s\S]{0,160}min-height:\s*44px;/,
    'explore actions keep the 44px touch target');
});
