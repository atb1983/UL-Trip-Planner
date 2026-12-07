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
  body + '\nreturn { resupplyPlanHtml, carryLimitsHtml, adventureCrewHtml, crewSelectionFrom, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP };'
)(CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP);

const t = (key, fallback) => (fallback || key);
const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function result(over) {
  return Object.assign({
    // The trip's own load, which is what the cap is compared with: the plan
    // states its pack/gather line only when what is CARRIED passes the cap.
    waterToCarryL: 6.7,
    foodKg: 2.4,
    resupply: {
      totalResupplyPoints: 2,
      waterCarryCapacityL: 3,
      foodCarryCapacityKg: 1.5,
      waterToCarryL: 6.7,
      // The engine's whole leg split (`legs`), so the carry bars can measure the
      // HEAVIEST leg against the cap without re-deriving the boundary rule.
      legs: [
        { leg: 1, days: 2, waterNeededL: 5.4, foodNeededKg: 1.1, overCap: true },
        { leg: 2, days: 1, waterNeededL: 2.7, foodNeededKg: 1.9, overCap: true },
      ],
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
    // The CAP is the carry bars' statement now (user request: "use the progress
    // bars to indicate the limits as well"), so the plan does not repeat it as a
    // sentence — one fact, one home.
    assert.ok(html.indexOf('carry limit') === -1,
      'the plan states the SHORTFALL, not the cap the bars already draw');
    // Both halves of each resource are stated (user request 2026-12-07: "align
    // resupply card"): what the bag packs per leg, and what is gathered on the
    // way. Water packs 5.4 − 2.4 = 3 L and gathers 2.4 L; food packs 1.9 − 0.8 =
    // 1.1 kg and gathers 0.8 kg.
    assert.ok(html.indexOf('Pack up to 3 L of water \u00b7 gather 2.4 L between resupply stops') !== -1,
      'the water line states the carry and the gather');
    assert.ok(html.indexOf('Pack up to 1.1 kg of food \u00b7 gather 0.8 kg between resupply stops') !== -1,
      'and the food line does the same in kilograms');
    assert.ok(html.indexOf('before Pine hut') !== -1, 'a tagged stop gives the shortfall an address');
    assert.ok(html.indexOf('restock at Pine hut') !== -1,
      'the plan names WHICH plan it is when the user tagged stops');
    assert.ok(html.indexOf('Leg 2') === -1, 'a leg with no tagged stop adds no line');
    // The plan is a CONSEQUENCE of the carry limits, so the block that states it
    // carries the shortcut to where those caps are set (user request 2026-11-22).
    assert.ok(html.indexOf('data-htfp-hnp-config="1"') !== -1,
      'the plan offers a one-press shortcut to the settings behind it');
    assert.ok(html.indexOf('Carry limits &amp; resupply settings') !== -1,
      'and the shortcut says where it goes');
    assert.ok(html.indexOf('<button type="button" class="htfp-resupply-cta"') !== -1,
      'it is a real button, so it is reachable from the keyboard');
  }
  // ── 1a. A LEG ROW IS A PRESS when the host asks for one ─────────────────
  {
    const plain = mod.resupplyPlanHtml(result(), t, esc);
    assert.ok(plain.indexOf('data-htfp-resupply-leg') === -1,
      'without legAction the panel keeps plain sentences (no press its host cannot answer)');
    const pressable = mod.resupplyPlanHtml(result(), t, esc, { legAction: true });
    assert.ok(pressable.indexOf('<button type="button" class="htfp-resupply-line htfp-resupply-leg"') !== -1,
      'legAction renders the leg line as a real button');
    assert.ok(pressable.indexOf('data-htfp-resupply-leg="1"') !== -1
      && pressable.indexOf('data-resupply-water="2.4"') !== -1
      && pressable.indexOf('data-resupply-stop="Pine hut"') !== -1,
      'the button carries the leg\u2019s own figures');
    assert.ok(/aria-label="[^"]*leg 1[^"]*"/.test(pressable),
      'with an accessible name that says what the press does');
    assert.strictEqual((pressable.match(/<button[^>]*htfp-resupply-leg/g) || []).length, 1,
      'only a tagged leg is a press \u2014 the totals have nowhere to go');
    // The stop is user data: it rides the attribute and the face as TEXT.
    const hostile = result();
    hostile.resupply.legsNeedingResupply = [
      { leg: 1, days: 1, waterShortfallL: 1, foodShortfallKg: 0, nextStopLabel: '<b>x</b>' },
    ];
    const out = mod.resupplyPlanHtml(hostile, t, esc, { legAction: true });
    assert.ok(out.indexOf('<b>') === -1 && out.indexOf('data-resupply-stop="&lt;b&gt;x&lt;/b&gt;"') !== -1,
      'the stop is escaped once, in the attribute and the sentence');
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
    // A leg overflows its cap but the trip's load fits inside it: the plan has
    // nothing to gather that the reader is not carrying (user instruction
    // 2026-12-07: only show the line when we go over the limit).
    const insideCap = result();
    insideCap.waterToCarryL = 2.4;
    insideCap.resupply.waterToCarryL = 2.4;
    insideCap.foodKg = 1.0;
    insideCap.resupply.legsNeedingResupply = [
      { leg: 1, days: 2, waterShortfallL: 0.8, foodShortfallKg: 0, nextStopLabel: '' },
    ];
    assert.strictEqual(mod.resupplyPlanHtml(insideCap, t, esc), '',
      'a carried figure inside the cap → no plan, even with a long leg');
    // The host can state that the bag carries NO food (an empty meal list)
    // while the engine still prices a requirement: the food line goes, the
    // water line stays (user report 2026-12-07: "if food is 0 why are we
    // showing the resupply marker").
    const noFood = mod.resupplyPlanHtml(result(), t, esc, { foodCarriedKg: 0 });
    assert.ok(noFood.indexOf('of water') !== -1, 'the water line survives an empty meal list');
    assert.ok(noFood.indexOf('of food') === -1, 'and the food line is not stated');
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

  // ── 1b. The CARRY LIMITS ────────────────────────────────────────────────
  {
    const html = mod.carryLimitsHtml(result(), t, esc);
    assert.ok(html.startsWith('<div class="htfp-limits"'), 'the bars have one wrapper');
    assert.ok(html.indexOf('data-htfp-limit="water"') !== -1 && html.indexOf('data-htfp-limit="food"') !== -1,
      'one bar per cap the scenario states');
    // The HEAVIEST leg is what a per-leg cap constrains: 5.4 L of water on leg 1
    // against a 3 L cap, and 1.9 kg of food on leg 2 against 1.5 kg.
    assert.ok(html.indexOf('5.4 / 3 L') !== -1, 'the water bar states the heaviest leg against the cap');
    assert.ok(html.indexOf('1.90 / 1.5 kg') !== -1, 'and so does the food bar');
    assert.strictEqual((html.match(/is-over/g) || []).length, 2, 'both caps are over → both bars warn');
    assert.ok(html.indexOf('--htfp-limit-pct:100%') !== -1,
      'an over-cap bar fills the track instead of overflowing it');
    assert.ok(/aria-label="5\.4 of 3 L of the water carry limit \(180%\)"/.test(html),
      'the bar states its proportion in words too — colour is not the only signal');
    assert.ok(html.indexOf('180%') !== -1 && html.indexOf('127%') !== -1,
      'the real percentages survive the pixels');
  }
  {
    // A plan that FITS still draws the caps (user request: the bars indicate the
    // limits), but never the warning tone.
    const fits = result();
    fits.resupply.legs = [{ leg: 1, days: 1, waterNeededL: 1.2, foodNeededKg: 0.6, overCap: false }];
    fits.resupply.legsNeedingResupply = [];
    fits.resupply.totalResupplyPoints = 0;
    const html = mod.carryLimitsHtml(fits, t, esc);
    assert.ok(html.indexOf('htfp-limits') !== -1, 'the bars render when nothing overflows');
    assert.ok(html.indexOf('1.2 / 3 L') !== -1, 'and state what the leg carries against the cap');
    assert.ok(html.indexOf('is-over') === -1 && html.indexOf('is-near') === -1,
      'with no warning tone — a plan that fits is not an alarm');
    assert.strictEqual(mod.resupplyPlanHtml(fits, t, esc), '',
      'and the resupply plan itself renders NOTHING (user: only show it over the limit)');
    assert.ok(/--htfp-limit-pct:40%/.test(html), 'the fill is the proportion, not the raw amount');
  }
  {
    // An older payload carries only the overflowing legs: their need is the cap
    // plus the shortfall, which is the same number the bar would have measured.
    const legacy = result();
    delete legacy.resupply.legs;
    const html = mod.carryLimitsHtml(legacy, t, esc);
    assert.ok(html.indexOf('5.4 / 3 L') !== -1,
      'a payload without `legs` still measures the overflow (3 + 2.4)');
    assert.ok(html.indexOf('2.30 / 1.5 kg') !== -1,
      'and the food side (1.5 + 0.8)');
  }
  {
    assert.strictEqual(mod.carryLimitsHtml(null, t, esc), '', 'no result → no bars');
    assert.strictEqual(mod.carryLimitsHtml({}, t, esc), '', 'no resupply → no bars');
    assert.strictEqual(mod.carryLimitsHtml(result({
      resupply: { waterCarryCapacityL: 0, foodCarryCapacityKg: 0, legs: [], legsNeedingResupply: [], stops: [] },
    }), t, esc), '', 'no cap stated → no bars');
    assert.strictEqual(mod.carryLimitsHtml(result({
      resupply: { waterCarryCapacityL: 3, foodCarryCapacityKg: 1.5, legs: [], legsNeedingResupply: [], stops: [] },
    }), t, esc), '', 'no leg to measure → no bars');
    const hostile = mod.carryLimitsHtml(result(), (key, fallback) => '<b>' + fallback + '</b>', esc);
    assert.ok(hostile.indexOf('<b>') === -1, 'a translated label is text — the bars escape it');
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
