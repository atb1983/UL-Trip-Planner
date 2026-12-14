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
 * the cookware stay out of a DAY answer. Closing the drawer resets the scenario
 * to an OVERNIGHT trip with the companion coming (user request 2026-12-02), so
 * the parked tables are the night-out ones — kitchen, sleep, shelter and the
 * pet's bed included.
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

/** Every distinct catalog chip a category renders, kit view or matrix. */
function chipNames(cat, state) {
  const map = Object.assign({
    td_gop_cat: cat, td_gop_view: 'table', td_gop_mode: 'recommended', td_gop_sim: '0',
    td_gop_temp: '5', td_gop_weather: 'clear', td_gop_style: 'overnight', td_gop_act: 'all',
  }, state || {});
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
    cachedGearItems: [], globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const html = panel.GearOptimizerPanel.getContent({});
  const out = [];
  let m;
  const re = /data-chip-sug="([^"]+)"/g;
  while ((m = re.exec(html)) !== null) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out;
}

// The TABLES answer the same question as the kit cards. A matrix category asks
// its own band × activity per cell, so the sim-off cell has to walk the shape
// axis too — otherwise the overnight-only rows are missing from the very grid
// that lists every band (user request 2026-12-02: "if recommended or ultralight
// but no live simulator, we do show alllll the recommended items for all
// categories and activities in the tables").
test('with the simulator off a matrix category lists its shape-gated rows too', () => {
  const clothing = chipNames('Clothing');
  assert.ok(clothing.indexOf('Light Fleece / Grid Layer') !== -1,
    'the overnight-only static layer is in the table (got ' + JSON.stringify(clothing) + ')');
  assert.ok(chipNames('Clothing', { td_gop_sim: '1', td_gop_temp: '25', td_gop_style: 'day' })
    .indexOf('Light Fleece / Grid Layer') === -1,
    'while a live DAY trip still leaves it out — the shape control only speaks with the simulator on');
});

// Ultralight with no simulator is a FOCUS on the catalogue, not a single pick:
// its own rows (UL Sleeping Bag / UL Sleeping Pad, the trash-bag liner) are all
// listed instead of being collapsed away by the lightest-first projection.
/** The layer each drawn suggestion chip declares (the column it files under). */
function chipLayers(cat, state) {
  const map = Object.assign({
    td_gop_cat: cat, td_gop_view: 'table', td_gop_mode: 'recommended', td_gop_sim: '0',
    td_gop_temp: '5', td_gop_weather: 'clear', td_gop_style: 'overnight', td_gop_act: 'all',
  }, state || {});
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
    cachedGearItems: [], globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const html = panel.GearOptimizerPanel.getContent({});
  const out = {};
  const re = /data-chip-sug="([^"]+)" data-chip-layer="([^"]+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) if (!(m[1] in out)) out[m[1]] = m[2];
  return out;
}

// ONE ANSWER PER WEATHER ROLE, simulator or not. The complete answer walks the
// shape axis, and that does not make the catalogue's price alternatives into
// two recommendations: the Down Quilt and the Synthetic Quilt answer the same
// 5–15 °C night, so the parked table names the engine's pick (user report
// 2026-12-02: "down quilt and syntethic quilt shouldn't be shown recommended at
// the same time … as this are recommended items generated by the gear engine").
test('a weather role gets one answer: the quilt pair never sits side by side', () => {
  const sleep = chipNames('Sleep');
  assert.ok(sleep.indexOf('Down Quilt') !== -1,
    'the ranked quilt is the night answer (got ' + JSON.stringify(sleep) + ')');
  assert.equal(sleep.indexOf('Synthetic Quilt'), -1,
    'the budget quilt is the alternative, not a second recommendation (got ' + JSON.stringify(sleep) + ')');
  assert.equal(sleep.indexOf('Synthetic Sleeping Bag'), -1,
    'and the same holds for the cold-band bag pair (got ' + JSON.stringify(sleep) + ')');
  // The SHAPE walk is the exception the collapse must not eat: two rows that
  // answer two different trips are not alternatives (the day pack beside the
  // 45–65 L pack is pinned above).
});

// CAMP BOOTIES ARE FOOTWEAR. Declared `acc`, the accessory role filed them by
// name into Head, so a sock rendered as a headwear chip beside the beanie (user
// report 2026-12-02: "Camp Booties shows in the HEAD subcategories").
test('Camp Booties files as a foot layer, never headwear', () => {
  const layers = chipLayers('Clothing');
  assert.equal(layers['Camp Booties'], 'socks',
    'the camp bootie is a socks-layer chip (got ' + JSON.stringify(layers['Camp Booties']) + ')');
  assert.notEqual(layers['Warm Beanie'], undefined, 'and the beanie still answers the head');
});

test('with the simulator off Ultralight lists all its own recommendations', () => {
  const sleep = chipNames('Sleep', { td_gop_mode: 'ultralight' });
  assert.ok(sleep.indexOf('UL Sleeping Bag') !== -1 && sleep.indexOf('UL Sleeping Pad') !== -1,
    'the ultralight rows are listed beside the ordinary ones (got ' + JSON.stringify(sleep) + ')');
  const carry = chipNames('Backpack', { td_gop_mode: 'ultralight' });
  ['Running Belt 1 L', 'Daypack 20–25 L', 'Backpack 45–65 L'].forEach((name) => {
    assert.ok(carry.indexOf(name) !== -1,
      name + ' is in the ultralight catalogue (got ' + JSON.stringify(carry) + ')');
  });
  // THE TRASH BAG IS WET-WEATHER KIT (user question 2026-12-14: a dry trip is
  // not offered pack waterproofing), so a dry column does not list it — and the
  // same gate is why a wet column does.
  assert.ok(carry.indexOf('Trash Bag Liner') === -1,
    'a dry column offers no pack waterproofing (got ' + JSON.stringify(carry) + ')');
  const wetCarry = chipNames('Backpack', { td_gop_mode: 'ultralight', td_gop_weather: 'rain' });
  assert.ok(wetCarry.indexOf('Trash Bag Liner') !== -1,
    'a wet one offers the trash bag liner (got ' + JSON.stringify(wetCarry) + ')');
  assert.ok(carry.indexOf('Waterproof Pack Cover') === -1,
    'and the mode\u2019s own policy still decides the answers — no cover in Ultralight');
});

test('with the simulator on the live scenario is still the filter', () => {
  const roles = kitRoles('Backpack', {
    td_gop_sim: '1', td_gop_temp: '5', td_gop_act: 'running', td_gop_style: 'overnight',
  });
  const carry = roles.carry || [];
  assert.deepEqual(carry, ['Running Belt 1 L'],
    'the 5 °C running scenario answers with the belt alone (got ' + JSON.stringify(carry) + ')');
});

/** The activity ribbon's badge figures, per chip key ('all' + activities). */
function actCounts(cat, state) {
  const map = Object.assign({
    td_gop_cat: cat, td_gop_view: 'table', td_gop_mode: 'recommended', td_gop_sim: '0',
    td_gop_temp: '5', td_gop_weather: 'clear', td_gop_style: 'overnight', td_gop_act: 'all',
  }, state || {});
  const panel = H.loadPanel('GearOptimizerPanel.mjs', {
    localStorage: { getItem: (k) => (k in map ? map[k] : null), setItem() {}, removeItem() {} },
    cachedGearItems: [], globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  const html = panel.GearOptimizerPanel.getContent({});
  const out = {};
  const re = /data-gop-act="([^"]+)"["\s\S]*?<span class="gc-chip-cnt">(\d+)<\/span>/g;
  let m;
  while ((m = re.exec(html)) !== null) out[m[1]] = Number(m[2]);
  return out;
}

// THE BADGES COUNT WHAT THE MODE IS SHOWING. They used to count only the
// closet's own activity tags, so Recommended / Ultralight read 0 above a column
// full of catalog recommendations (user request 2026-12-02: "make those badge
// work with the recommendations or ultralight mode too"). An any-activity row
// is drawn under every chip (`_itemFitsAct` admits `any`), so it is counted for
// every chip — a 0 beside six drawn rows would be the same lie.
test('the activity badges count the recommendations the mode is showing', () => {
  const rec = actCounts('Backpack');
  assert.ok(rec.all > 0, 'the parked Pack view draws recommendations (got ' + JSON.stringify(rec) + ')');
  assert.ok(rec.hiking > 0 && rec.walk > 0,
    'and the activity chips count them (got ' + JSON.stringify(rec) + ')');
  const ul = actCounts('Backpack', { td_gop_mode: 'ultralight' });
  assert.ok(ul.hiking > 0, 'Ultralight counts its own list too (got ' + JSON.stringify(ul) + ')');
  // A category whose catalog rows are all any-activity must read the same under
  // every chip as under All, because every chip draws the same rows.
  const shelter = actCounts('Shelter');
  assert.ok(shelter.all > 0 && shelter.hiking === shelter.all && shelter.running === shelter.all,
    'any-activity rows are counted for every chip, not only All (got ' + JSON.stringify(shelter) + ')');
  // Manual is still the closet's own figure.
  const manual = actCounts('Backpack', { td_gop_mode: 'manual' });
  assert.equal(manual.all, 0, 'Manual with an empty closet counts nothing (got ' + JSON.stringify(manual) + ')');
});

test('the trip shape is not a simulator filter: a day fastpack still has no kitchen', () => {
  const day = kitRoles('Cook & Hydration', { td_gop_sim: '1', td_gop_style: 'day' });
  assert.equal((day.stove || []).length, 0, 'no stove on the day shape (got ' + JSON.stringify(day) + ')');
  assert.equal((day.cookware || []).length, 0, 'and no cookware (got ' + JSON.stringify(day) + ')');
  assert.ok((day.filter || []).length > 0, 'the water filter a day trip does carry is still advised');
});

// The PARKED panel is not a day trip: it simulates an overnight with the
// companion coming (user request 2026-12-02), so the whole kitchen is listed
// and the pet's bed is part of the Companion kit.
test('with the simulator off the parked trip is an overnight with the companion coming', () => {
  const cook = kitRoles('Cook & Hydration');
  assert.ok((cook.stove || []).indexOf('UL Canister Stove') !== -1
    && (cook.cookware || []).indexOf('UL Cook Pot + Pan') !== -1,
    'the parked night out carries its kitchen (got ' + JSON.stringify(cook) + ')');
  const companion = chipNames('Companion');
  assert.ok(companion.indexOf('Dog Sleeping Pad') !== -1,
    'and the companion coming means the pet bed is recommended (got ' + JSON.stringify(companion) + ')');
});
