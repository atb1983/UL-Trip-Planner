/**
 * GearOptimizerPanel.readiness-ownership.tests.js — the readiness score counts
 * what the user OWNS, not what the catalog can answer.
 *
 * WHY (user report: "gear readiness is showing 100% … it is showing 100% even
 * when there are no items in my closet. GHOSTS shouldn't count"): `_layerCoverage`
 * returned `ok: true` whenever the engine could name a catalog SUGGESTION for a
 * layer. With an empty closet every required layer therefore resolved "has a
 * suggestion" → every layer covered → the score read as full readiness for a
 * closet holding nothing. The score's question is "of what the system
 * recommends, how much do I actually own", so a ghost is not coverage.
 *
 * THE SURFACE PINNED HERE is the fraction the panel actually renders — the
 * per-band "n of m layers present" hint and the "n/m layers" row title. An
 * earlier version of this test looked for a percentage dial, matched nothing,
 * and passed against the BUGGY code; both tests now read a string the panel
 * really emits, and there is no early return for "not rendered" — if the
 * surface disappears, this fails instead of going quiet.
 *
 * This pins the SCORE only. The same `ok` flag also drives the row badge and the
 * per-layer coverage state, where "the engine answers this layer" is the right
 * thing to say — which is why the fix is a separate `ghost` flag rather than
 * flipping `ok` and silently rewriting every badge.
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

function loadPanel(closet) {
  return H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: 'Clothing',
        td_gop_view: 'table',
        td_gop_mode: 'recommended',
        td_gop_sim: '1',
        td_gop_temp: '6',
        td_gop_weather: 'clear',
        td_gop_style: 'day',
        td_gop_act: 'hiking',
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: closet,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
}

/** Every "n of m layers present" the panel rendered, as [n, m] pairs. */
function fractions(html) {
  const out = [];
  const re = /(\d+)\s+of\s+(\d+)\s+layers present/g;
  let m;
  while ((m = re.exec(html)) !== null) out.push([Number(m[1]), Number(m[2])]);
  return out;
}

test('an EMPTY closet scores zero, not full readiness', () => {
  const html = loadPanel([]).GearOptimizerPanel.getContent({});
  const fr = fractions(html);
  assert.ok(fr.length > 0,
    'the panel rendered its layer fraction at all (got none — the surface moved)');
  for (const [n, total] of fr) {
    assert.equal(n, 0,
      'with nothing owned, no band may report layers present (got ' + n + '/' + total + ')');
  }
});

// The day's dark window (user request: "if detecting starting the trip or
// finishing when it is dark, we need to recommend a headlamp"). The scenario
// cannot see the trip's clock, so the clock is read from the ONE rule in
// GearKit and stated beside the readiness verdict. This pins the WIRING (the
// rule itself is covered by GearKit.tests.js) — a private sunrise parse here
// is exactly the second answer the shared owner exists to prevent.
test('the readiness summary states the trip\u2019s dark window through GearKit', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, PANEL), 'utf8');
  assert.ok(/GK\.readTripDarkWindow\(\)/.test(src),
    'the panel reads the dark window from GearKit\u2019s reader, not a private sunrise parse');
  assert.ok(!/sunrise\s*Raw?\b/.test(src),
    'and the panel never parses a sunrise itself');
  assert.ok(/darkWindow\.startsDark/.test(src) && /darkWindow\.endsDark/.test(src),
    'it distinguishes a dark departure from a dark finish (they recommend differently)');
  // The note lives in the score dialog's visible note line — the verdict area's
  // detail — NOT inside the hidden "left out" block below it.
  const line = /gop-score-note[\s\S]{0,220}darkLine \? _esc\(darkLine\)/.exec(src);
  assert.ok(line,
    'the note renders in the readiness verdict dialog as visible text, not in a hidden block');
  assert.ok(/panel\.gearOptimizer\.darkWindowNote/.test(src),
    'and its copy is a dictionary key, so both locales state it');
});

/** The condensed digest's headline figures + per-category bars, as rendered. */
function digestOf(html) {
  const num = (re) => { const m = re.exec(html); return m ? Number(m[1]) : NaN; };
  const bars = {};
  const re = /data-gop-cat="([^"]+)"[\s\S]*?gop-cond-bar-val">(\d+)%/g;
  let m;
  while ((m = re.exec(html)) !== null) bars[m[1].replace(/&amp;/g, '&')] = Number(m[2]);
  return {
    score: num(/gop-cond-stat">🔥 <strong>(\d+)%<\/strong>/),
    covered: num(/gop-cond-stat">✓ <strong>(\d+)<\/strong>/),
    partial: num(/gop-cond-stat">◐ <strong>(\d+)<\/strong>/),
    gaps: num(/gop-cond-stat">⚠️ <strong>(\d+)<\/strong>/),
    bars,
  };
}

// THE SAME BUG, ONE SURFACE FURTHER: the condensed card's headline digest and
// its per-category bars also scored `_coverageState`, which counts a catalog
// SUGGESTION as an answer by design. So an empty closet with a catalog behind
// it read "100% coverage · 68 covered · 0 gaps" on every category — fake
// coverage (user: "this is still showing fake coverage. the coverage should be
// based on the real gear closet items the user has").
test('the CONDENSED digest scores owned gear, not catalog suggestions', () => {
  const bare = digestOf(loadPanel([]).GearOptimizerPanel.getContent({}));
  assert.ok(Number.isFinite(bare.score) && bare.bars.Clothing !== undefined,
    'the condensed digest rendered its score + category bars at all (got ' +
    JSON.stringify(bare) + ' — the surface moved)');
  assert.ok(bare.score < 100,
    'an empty closet cannot read as full coverage (got ' + bare.score + '%)');
  assert.ok(bare.gaps > 0,
    'and it states gaps rather than "every category fully covered" (got ' + bare.gaps + ')');
  assert.equal(bare.bars.Clothing, 0,
    'Clothing has required layers at every band, so an empty closet owns 0% of them');

  const owned = digestOf(loadPanel([
    { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any' },
  ]).GearOptimizerPanel.getContent({}));
  assert.ok(owned.bars.Clothing > bare.bars.Clothing,
    'owning a real Clothing layer must move its bar off zero (excluding ghosts must ' +
    'not also exclude real gear: empty=' + bare.bars.Clothing + '%, owned=' +
    owned.bars.Clothing + '%)');
});

test('owning a required layer RAISES the score (ghosts excluded, real gear counted)', () => {
  const bare = fractions(loadPanel([]).GearOptimizerPanel.getContent({}));
  const owned = fractions(loadPanel([
    { name: 'Merino Base Layer', category: 'Clothing', weight: 150, bestForTemp: 'any', bestForActivity: 'any' },
  ]).GearOptimizerPanel.getContent({}));
  assert.ok(bare.length > 0 && owned.length > 0, 'both panels rendered their fraction');
  assert.ok(owned[0][0] > bare[0][0],
    'owning a required base layer must move the score off zero — excluding ghosts ' +
    'must not also exclude real gear (empty=' + bare[0][0] + ', owned=' + owned[0][0] + ')');
});
