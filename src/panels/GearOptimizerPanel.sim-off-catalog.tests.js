/**
 * GearOptimizerPanel.sim-off-catalog.tests.js — with the Active Trip Simulator
 * OFF the kit list shows ALL the recommendations, not a one-band projection.
 *
 * WHY (user report 2026-12-02): "on the live simulator we got those conditions …
 * however, if I have the live simulator closed (hence disabled) it is not
 * showing in this list (recommendations). if live simulator is disabled, we need
 * to show ALL the recommendations. the live simulator is just a filter."
 *
 * The Pack row was the evidence: at 5 °C, running, the live scenario answered
 * `Running Belt 1 L`, and with the drawer closed the same row fell back to
 * `Daypack 20–25 L` alone. Two narrowings did that — the closed simulator asks
 * the catalog for band 'any' (which is the literal any-temperature AXIS, so no
 * band-rated row can answer) and for the hiking activity (so the running-only
 * row is out) — and a third one collapsed whatever survived to one item per
 * role. The simulator is the filter: with it off the card lists the complete
 * catalog answer for the role, and with it on the live projection is unchanged.
 *
 * The SHAPE is NOT the simulator: a day fastpack still carries no kitchen
 * (user: "if its a day fastpac we don't really need to cook"), so the stove and
 * the cookware stay out of the complete answer too.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();

function kitRoles(cat, state) {
  const map = Object.assign({
    td_gop_cat: cat,
    td_gop_view: 'table',
    td_gop_mode: 'recommended',
    td_gop_sim: '0',
    td_gop_temp: '5',
    td_gop_weather: 'clear',
    td_gop_style: 'overnight',
    td_gop_act: 'all',
  }, state || {});
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: {
      getItem: (k) => (k in map ? map[k] : null),
      setItem() {}, removeItem() {},
    },
    // An empty closet: every drawn row is the catalog's own recommendation,
    // which is the list this report is about.
    cachedGearItems: [],
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const html = panel.GearOptimizerPanel.getContent({});
  const start = html.indexOf('id="gop-kit-view"');
  assert.ok(start !== -1, cat + ': the kit view renders');
  const end = html.indexOf('id="gop-matrix-view"', start);
  const kit = html.slice(start, end === -1 ? html.length : end);
  const roles = {};
  for (const chunk of kit.split('<div class="gop-role-row"').slice(1)) {
    const role = /data-gop-role="([^"]+)"/.exec(chunk);
    const names = roles[role ? role[1] : '?'] = roles[role ? role[1] : '?'] || [];
    const re = /data-chip-(?:sug|id)="([^"]+)"/g;
    let m;
    while ((m = re.exec(chunk))) if (names.indexOf(m[1]) === -1) names.push(m[1]);
  }
  return roles;
}

test('with the simulator off the Pack role lists every carry recommendation', () => {
  const roles = kitRoles('Backpack');
  const carry = roles.carry || [];
  assert.ok(carry.indexOf('Daypack 20–25 L') !== -1,
    'the day pack is still recommended (got ' + JSON.stringify(carry) + ')');
  assert.ok(carry.indexOf('Running Belt 1 L') !== -1,
    'and so is the running belt the live scenario used to hide (got ' + JSON.stringify(carry) + ')');
});

// The SHAPE-GATED rows are recommendations too. `Backpack 45–65 L` and the
// headlamp declare `shapes: ['overnight']`, and the closed drawer defaults to a
// day fastpack — so the complete answer dropped the night pack while the live
// hiking scenario showed it (user report 2026-12-02: "here it shows a PACK
// (hiking) that it is not shown when the live simulator is disabled. we do need
// to show alllllll the recommendations if the live simulator is off, for any
// category and subcategory"). The complete answer now walks the shape axis for
// the ROW gate, while the ROLE trim stays the trip's (the kitchen test below).
test('the overnight pack is listed with the simulator off, and only then', () => {
  const carry = kitRoles('Backpack').carry || [];
  assert.ok(carry.indexOf('Backpack 45–65 L') !== -1,
    'the 45–65 L pack is in the complete answer (got ' + JSON.stringify(carry) + ')');
  const liveDay = kitRoles('Backpack', { td_gop_sim: '1', td_gop_temp: '5', td_gop_act: 'hiking', td_gop_style: 'day' }).carry || [];
  assert.deepEqual(liveDay, ['Daypack 20–25 L'],
    'a live DAY trip is still offered the daypack alone (got ' + JSON.stringify(liveDay) + ')');
});

test('with the simulator on the live scenario is still the filter', () => {
  const roles = kitRoles('Backpack', {
    td_gop_sim: '1', td_gop_temp: '5', td_gop_act: 'running', td_gop_style: 'overnight',
  });
  const carry = roles.carry || [];
  assert.deepEqual(carry, ['Running Belt 1 L'],
    'the 5 °C running scenario answers with the belt alone (got ' + JSON.stringify(carry) + ')');
});

test('the trip shape is not a simulator filter: a day fastpack still has no kitchen', () => {
  const day = kitRoles('Cook & Hydration');
  assert.equal((day.stove || []).length, 0, 'no stove on the day shape (got ' + JSON.stringify(day) + ')');
  assert.equal((day.cookware || []).length, 0, 'and no cookware (got ' + JSON.stringify(day) + ')');
  assert.ok((day.filter || []).length > 0, 'the water filter a day trip does carry is still advised');
});
