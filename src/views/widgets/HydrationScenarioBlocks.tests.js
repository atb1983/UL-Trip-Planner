/**
 * HydrationScenarioBlocks.tests.js — the ONE renderer for the two blocks.
 * ============================================================================
 *
 * WHY THIS SUITE EXISTS
 * ---------------------
 * The resupply plan and the Adventure Crew editor used to be private functions
 * of the full widget, so a second surface could only show them by copying the
 * markup. They now live in `HydrationScenarioBlocks.mjs` and two surfaces draw
 * them: the widget's Active Trip body and the Hydration & Nutrition panel. This
 * file pins what both rely on:
 *
 *   1. the resupply block states the CARRY LIMIT first, names a tagged stop per
 *      leg, and renders NOTHING when the trip fits (or has no resupply point) —
 *      an empty block is how a surface claims a shortfall it did not measure;
 *   2. the crew block draws one row per member with the stored selection and
 *      weight, and its empty state says the plugin is on but nobody is set up;
 *   3. the crew's bounds are the scenario service's (one owner), not a second
 *      set of numbers;
 *   4. `crewSelectionFrom` is the only participant→patch conversion;
 *   5. every value that came from a name travels through `esc` (the block is an
 *      HTML boundary — AGENTS.md §3.6).
 *
 * Run:    node src/views/widgets/HydrationScenarioBlocks.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, 'HydrationScenarioBlocks.mjs'), 'utf8');
// The module is ESM with one import (the shared bounds). This harness has no
// loader, so the import is dropped and the three bindings are supplied — the
// module must then be self-sufficient on its arguments and those constants.
const body = source
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+\{[\s\S]*?\};?\s*$/m, '');
const CREW_WEIGHT_MIN = 1;
const CREW_WEIGHT_MAX = 300;
const CREW_WEIGHT_STEP = 0.5;
const mod = new Function(
  'CREW_WEIGHT_MIN', 'CREW_WEIGHT_MAX', 'CREW_WEIGHT_STEP',
  body + '\nreturn { resupplyPlanHtml, adventureCrewHtml, crewSelectionFrom, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP };'
)(CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP);

const t = (key, fallback) => (fallback || key);
const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function result(over) {
  return Object.assign({
    resupply: {
      totalResupplyPoints: 2,
      waterCarryCapacityL: 3,
      foodCarryCapacityKg: 1.5,
      legsNeedingResupply: [
        { leg: 1, days: 2, waterShortfallL: 2.4, foodShortfallKg: 0, nextStopLabel: 'Pine hut' },
        { leg: 2, days: 1, waterShortfallL: 0, foodShortfallKg: 0.8, nextStopLabel: '' },
      ],
      stops: [{ label: 'Pine hut' }],
    },
  }, over || {});
}

(async () => {
  // ── 1. The resupply plan ────────────────────────────────────────────────
  {
    const html = mod.resupplyPlanHtml(result(), t, esc);
    assert.ok(html.startsWith('<div class="htfp-resupply"'), 'the block has one wrapper class');
    assert.ok(html.indexOf('carry limit 3L · 1.5kg') !== -1,
      'the CARRY LIMIT is stated first — the number the leg exceeded');
    assert.ok(html.indexOf('gather 2.4 L of water') !== -1, 'the water shortfall is summed');
    assert.ok(html.indexOf('gather 0.80 kg of food') !== -1, 'the food shortfall is summed');
    assert.ok(html.indexOf('before Pine hut') !== -1, 'a tagged stop gives the shortfall an address');
    assert.ok(html.indexOf('restock at Pine hut') !== -1,
      'the plan names WHICH plan it is when the user tagged stops');
    assert.ok(html.indexOf('Leg 2') === -1, 'a leg with no tagged stop adds no line');
  }
  {
    // A leg running to the trip's own end has no stop: the totals still state it
    // and the note explains how to give it one.
    const noStops = result();
    noStops.resupply.stops = [];
    noStops.resupply.legsNeedingResupply = [
      { leg: 1, days: 3, waterShortfallL: 1.2, foodShortfallKg: 0, nextStopLabel: '' },
    ];
    const html = mod.resupplyPlanHtml(noStops, t, esc);
    assert.ok(html.indexOf('Tag your resupply stops') !== -1,
      'the derived plan says the split is the app\u2019s, not the user\u2019s');
  }
  {
    assert.strictEqual(mod.resupplyPlanHtml(result({
      resupply: { totalResupplyPoints: 0, legsNeedingResupply: [], stops: [] },
    }), t, esc), '', 'no resupply point → no block at all');
    assert.strictEqual(mod.resupplyPlanHtml(result({
      resupply: { totalResupplyPoints: 1, waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5,
        legsNeedingResupply: [{ leg: 1, days: 1, waterShortfallL: 0, foodShortfallKg: 0, nextStopLabel: 'X' }], stops: [] },
    }), t, esc), '', 'a leg with no shortfall → no block (nothing to gather)');
    assert.strictEqual(mod.resupplyPlanHtml(null, t, esc), '', 'no result → no block');
    assert.strictEqual(mod.resupplyPlanHtml({}, t, esc), '', 'no resupply → no block');
  }
  {
    const html = mod.resupplyPlanHtml(result(), t, esc);
    assert.ok(html.indexOf('<') !== -1 && html.indexOf('&lt;') === -1, 'no value is double-escaped');
    const hostile = result();
    hostile.resupply.stops = [{ label: '<img src=x onerror=1>' }];
    hostile.resupply.legsNeedingResupply = [
      { leg: 1, days: 1, waterShortfallL: 1, foodShortfallKg: 0, nextStopLabel: '<b>x</b>' },
    ];
    const out = mod.resupplyPlanHtml(hostile, t, esc);
    assert.ok(out.indexOf('<img') === -1 && out.indexOf('<b>') === -1,
      'a stop label is text, never markup — the block escapes it');
  }

  // ── 2. The Adventure Crew editor ────────────────────────────────────────
  {
    const members = [
      { id: 'm1', name: 'Alex', type: 'person', icon: '🧑', weight: 78 },
      { id: 'p1', name: 'Milo', type: 'pet', icon: '🐕', weight: 22 },
    ];
    const sel = { m1: { selected: true, weight: 80 } };
    const html = mod.adventureCrewHtml(members, sel, t, esc);
    assert.ok(html.indexOf('data-crew-id="m1"') !== -1 && html.indexOf('data-crew-weight="m1"') !== -1,
      'a person row carries the checkbox and the weight input ids');
    assert.ok(html.indexOf('value="80"') !== -1, 'the STORED weight wins over the roster default');
    assert.ok(/data-crew-id="m1"[^>]*checked/.test(html), 'a selected member is checked');
    assert.ok(/data-crew-id="p1"(?![^>]*checked)/.test(html), 'an unselected member is not');
    assert.ok(html.indexOf('value="22"') !== -1, 'a member never touched keeps the roster weight');
    assert.ok(html.indexOf('Pet') !== -1 && html.indexOf('Person') !== -1, 'rows state what the member is');
    assert.ok(html.indexOf('min="1"') !== -1 && html.indexOf('max="300"') !== -1 && html.indexOf('step="0.5"') !== -1,
      'the row states the service\u2019s bounds');
  }
  {
    const html = mod.adventureCrewHtml([], {}, t, esc);
    assert.ok(html.indexOf('htfp-empty') !== -1 && html.indexOf('no additional active people or pets') !== -1,
      'the empty state says the plugin is on and nobody is configured');
    assert.ok(html.indexOf('htfp-members') === -1, 'and draws no rows');
  }
  {
    const members = [{ id: 'x" onclick="alert(1)', name: '<script>x</script>', type: 'person', icon: '', weight: 10 }];
    const html = mod.adventureCrewHtml(members, {}, t, esc);
    assert.ok(html.indexOf('<script>') === -1 && html.indexOf('onclick="alert') === -1,
      'a member name/id is escaped — the row is an HTML boundary');
  }

  // ── 3. One conversion, one set of bounds ────────────────────────────────
  {
    const sel = mod.crewSelectionFrom([
      { id: 'a', selected: true, weight: 70 },
      { id: 'b', selected: false },
      { id: '', selected: true },
      null,
    ]);
    assert.deepStrictEqual(sel, { a: { selected: true, weight: 70 }, b: { selected: false } },
      'participants become the stored patch shape, ids and weights only');
    assert.deepStrictEqual(mod.crewSelectionFrom(null), {}, 'no participants → an empty patch');
  }
  {
    assert.strictEqual(mod.CREW_WEIGHT_MIN, 1);
    assert.strictEqual(mod.CREW_WEIGHT_MAX, 300);
    assert.strictEqual(mod.CREW_WEIGHT_STEP, 0.5);
    assert.ok(!/var\s+CREW_WEIGHT_MIN\s*=/.test(body),
      'the bounds are the scenario service\u2019s — this module imports them, never re-declares them');
  }

  console.log('\nHydrationScenarioBlocks: all assertions passed');
})().catch((err) => {
  console.error('\nHydrationScenarioBlocks: FAILED —', err && err.message);
  process.exit(1);
});
