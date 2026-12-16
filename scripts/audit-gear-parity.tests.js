#!/usr/bin/env node
'use strict';

/**
 * scripts/audit-gear-parity.tests.js — self-test for the cross-surface gate.
 * =========================================================================
 *
 * The gate (scripts/audit-gear-parity.mjs) is only worth having if it FAILS on
 * the thing it claims to catch, and — the lesson every reader-gate has learned
 * here — only if it is really reading the surfaces. A sweep that mounted
 * nothing, or read no chip, passes a drift check with flying colours. So:
 *
 *   ▪ the grid's shape is pinned RELATIONALLY (every band GearKit knows is
 *     swept, each triple exists, no duplicate scenario) — never as a count
 *     typed here, which is a number that outlives the axis it describes;
 *   ▪ the verdict is driven with synthetic inputs: an invented name drifts, an
 *     omitted one does not, a magnitude split is reported and NOT failed, an
 *     out-of-shape category with a single row is a leak;
 *   ▪ the anti-no-op floor is a pure function and is driven with a silent
 *     surface, so the CLI branch is not trusted by eye;
 *   ▪ the readers are mounted for one real scenario and their names checked
 *     against the plan for that same input;
 *   ▪ and then the real sweep runs: zero drift, and every planned category
 *     answered.
 *
 * Run:    node scripts/audit-gear-parity.tests.js
 */

const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; console.log(`✔ ${msg}`); }
    else { this.failed++; this.failures.push(msg); console.log(`✖ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed) { console.log('\nFailures:'); this.failures.forEach((f) => console.log('  - ' + f)); }
    return this.failed === 0;
  }
}

(async () => {
  const tester = new SimpleTester();
  const audit = await import(pathToFileURL(path.join(__dirname, 'audit-gear-parity.mjs')).href);
  const {
    TEMPS, ULTRALIGHT_TEMPS, SHAPES, WEATHERS, MIN_PLANNED_CATEGORIES, MIN_OWNED_ROWS, draftForShape,
    HARNESS_START, HARNESS_END,
    buildScenarios, compareScenario, decodeAttr, stripEsm, diffNames, layerAdmitted,
    kitProjectionFor,
    auditFloorProblems, loadPanelHarness, loadPackSurface, panelNamesFor, packNamesFor,
    readRenderedLayers, readCatalogChips, activityCoverageHoles, ACTIVITY_IDS, ACTIVITY_TOKENS,
    runGearParityAudit,
  } = audit;
  const { GearKit: GK } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
  const { GearTaxonomy } = await import(pathToFileURL(path.join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);

  // ── the grid is the whole axis, and it cannot quietly shrink ───────────
  await tester.group('the grid covers every band, triple and mode', (t) => {
    const cats = ['Cat A', 'Cat B', 'Cat C'];
    const grid = buildScenarios(cats);
    const expected = cats.length * SHAPES.length * WEATHERS.length * (TEMPS.length + ULTRALIGHT_TEMPS.length);
    t.assert(grid.length === expected,
      `the grid is the full cross product (${grid.length} = ${cats.length} × ${SHAPES.length} × ${WEATHERS.length} × (${TEMPS.length}+${ULTRALIGHT_TEMPS.length}))`);

    t.assert(WEATHERS.some((w) => !w.structured) && WEATHERS.some((w) => w.structured),
      'the axis carries BOTH kinds of simulator pick (bare classic tokens and structured severity picks)');

    // The gate must sweep every shape the ENGINE can answer for, and that set
    // is DERIVED from the engine rather than typed here — the pin is the
    // relationship, not a literal. `SHAPES` was `['day','overnight']` while the
    // engine also answered for 'multi', and the picker's Multi-Day Trip style
    // is inert as a result: it shares every layer, so it drifted nowhere and
    // the gate — which asks about LAYERS — had nothing to catch. Its weight was
    // wrong and no layer test could see that.
    const engineShapes = new Set();
    for (const raw of ['day', 'overnight', 'multi', 'multiday', 'multi-day', 'night', 'camping', 'bivy']) {
      engineShapes.add(GK.normTripShape(raw));
    }
    engineShapes.add('day'); // the documented absent-value default
    for (const shape of engineShapes) {
      t.assert(SHAPES.indexOf(shape) !== -1,
        `the sweep covers the '${shape}' shape, which the engine can answer for (sweeps: ${SHAPES.join(', ')})`);
    }
    // A shape that declares its own gear must be swept separately from the one
    // it inherits: if 'multi' ever diverges, the sweep has to be watching.
    t.assert(new Set(SHAPES).size === SHAPES.length, 'the shape list has no duplicate entry (a double-counted axis)') ;
    t.assert(SHAPES.indexOf('day') !== -1 && SHAPES.indexOf('overnight') !== -1,
      'the two original shapes are still swept (precondition)');
    t.assert(SHAPES.indexOf('multi') !== -1,
      "and so is 'multi' — the shape the simulator offers and the engine now answers for");

    // Sweeping a shape is not enough: the surfaces under test are handed a trip
    // DRAFT, and if that draft describes a different trip the scenario checks
    // the right surfaces against the wrong trip and passes for the wrong
    // reason. A `multi` scenario reported as `isOvernight: false` would have
    // been compared against day-trip expectations. The mapping is pinned here
    // because the sweep is what made it worth pinning.
    t.assert(GK.normTripShape('multi') === 'multi',
      "precondition: 'multi' is a shape the engine distinguishes at all");
    for (const shape of SHAPES) {
      const d = draftForShape(shape);
      t.assert(typeof d.isOvernight === 'boolean' && Number(d.durationDays) >= 1,
        `${shape}: the draft handed to the surfaces is a real trip (${d.durationDays} day(s), overnight=${d.isOvernight})`);
      t.assert(d.isOvernight === (shape !== 'day'),
        `${shape}: only a day trip is reported as not overnight`);
    }
    t.assert(draftForShape('day').durationDays === 1, 'a day trip is one day (precondition)');
    t.assert(draftForShape('overnight').durationDays === 2, 'a night out is two days (precondition)');
    t.assert(draftForShape('multi').durationDays === 3,
      "and a multi-day trek is three — the sweep's own copy of the length the engine uses");
    t.assert(GK.consumableLoad({ shape: 'multi' }).days === draftForShape('multi').durationDays,
      'the sweep and the engine agree on how long a multi-day trip is, so the two cannot describe different trips');

    // Every triple exists — a missing shape/weather pair is a blind spot.
    for (const cat of cats) {
      for (const shape of SHAPES) {
        for (const wx of WEATHERS) {
          const hit = grid.filter((s) => s.cat === cat && s.shape === shape && s.weather.key === wx.key);
          t.assert(hit.length === TEMPS.length + ULTRALIGHT_TEMPS.length,
            `${cat} · ${shape} · ${wx.key} is swept at every temperature (${hit.length})`);
        }
      }
    }

    // Every band the ENGINE knows is swept by a recommended scenario. This is
    // the pin that survives a band added to GearKit: a new band nobody sweeps
    // fails here instead of passing in silence.
    const bands = GK.TEMPS.map((b) => b.key);
    t.assert(bands.length >= MIN_PLANNED_CATEGORIES - 1,
      `GearKit declares bands to sweep (${bands.join(', ')})`);
    for (const band of bands) {
      const covered = TEMPS.some((temp) => GK.bandForTemp(temp) === band);
      t.assert(covered, `band ${band} is swept by a recommended scenario`);
    }
    for (const temp of TEMPS) {
      t.assert(bands.indexOf(GK.bandForTemp(temp)) !== -1,
        `${temp}°C resolves to a declared band`);
    }

    // Both modes walk the full ladder now: a one-band Ultralight stretch only
    // shows at adjacent bands, so every band is swept in both modes.
    t.assert(ULTRALIGHT_TEMPS.every((temp) => TEMPS.indexOf(temp) !== -1)
      && ULTRALIGHT_TEMPS.length === TEMPS.length,
      'the ultralight temperatures cover the full recommended axis, not a subset');
    const ultraBands = ULTRALIGHT_TEMPS.map((temp) => GK.bandForTemp(temp));
    t.assert(ultraBands.indexOf(bands[0]) !== -1 && ultraBands.indexOf(bands[bands.length - 1]) !== -1,
      `ultralight reaches both ends of the ladder (${ultraBands.join(', ')})`);

    const seen = new Set(grid.map((s) => [s.cat, s.shape, s.temp, s.weather.key, s.mode].join('|')));
    t.assert(seen.size === grid.length, 'no scenario is scheduled twice');
  });

  // ── the verdict fails exactly the invented name, and only that ─────────
  await tester.group('an invented name drifts; an omitted one does not', (t) => {
    const base = {
      planNames: ['A', 'B'], packPlanNames: ['A', 'B'],
      panelNames: ['A'], packNames: [], inShape: true,
    };
    const clean = compareScenario(base);
    t.assert(!clean.drift, 'a surface naming a SUBSET of its plan does not drift — omitting a row is allowed');
    t.assert(!clean.severitySplit, 'and identical plans are not a severity split either');

    const panelExtra = compareScenario(Object.assign({}, base, { panelNames: ['A', 'ZZZ'] }));
    t.assert(panelExtra.drift && panelExtra.panelExtra.length === 1 && panelExtra.panelExtra[0] === 'ZZZ',
      'the optimizer naming ZZZ is a drift, and the report names ZZZ');
    t.assert(!panelExtra.packExtra.length, '…and does not blame the pack for it');

    const packExtra = compareScenario(Object.assign({}, base, { packNames: ['Pad'] }));
    t.assert(packExtra.drift && packExtra.packExtra.length === 1,
      'the pack naming a bare Pad is a drift, and the report names Pad');

    // The split: same NAMED condition, different magnitude (token vs forecast).
    // Both surfaces are inside their own plan, so this must be reported, never
    // failed — failing it would fail the documented open decision instead.
    const split = compareScenario(Object.assign({}, base, {
      planNames: ['Rain Shell'], packPlanNames: ['Full Technical Shell'],
      panelNames: ['Rain Shell'], packNames: ['Full Technical Shell'],
    }));
    t.assert(!split.drift, 'a token/forecast magnitude split is NOT drift: each surface matches its own input');
    t.assert(split.severitySplit, '…and it is flagged as a severity split so it stays visible');
    t.assert(diffNames(['Rain Shell'], ['Full Technical Shell']).join() === 'Rain Shell'
      && diffNames(['Full Technical Shell'], ['Rain Shell']).join() === 'Full Technical Shell',
      'diffNames states what changed in each direction, not two full plans');

    // The out-of-shape LEAK, after the panel half stopped being asked: an
    // out-of-shape category has no plan, so what the PANEL renders there belongs
    // to whatever category it fell back to (the rail does not even offer the tab),
    // and comparing it to this category's plan compared the fallback's view to a
    // plan that does not exist. The pack IS asked about every category, so a row
    // for a category the trip does not plan is still a finding.
    const packLeak = compareScenario({
      planNames: [], packPlanNames: [], panelNames: [], packNames: ['Sleeping Pad'], inShape: false,
    });
    t.assert(packLeak.drift && packLeak.shapeLeak,
      'the PACK naming a sleeping pad for a category the trip does not plan → leak, even though no plan contains anything');
    t.assert(packLeak.panelExtra.length === 0,
      '…and the panel half is not attributed to a category it was never asked about');

    const panelFallback = compareScenario({
      planNames: [], packPlanNames: [], panelNames: ['Sun Hoody'], packNames: [], inShape: false,
    });
    t.assert(!panelFallback.drift && panelFallback.panelExtra.length === 0,
      'a fallback view naming its own gear is not a finding against the hidden category');

    const quiet = compareScenario({ planNames: [], packPlanNames: [], panelNames: [], packNames: [], inShape: false });
    t.assert(!quiet.drift, 'and out of shape with nothing named is honest, not a leak');
  });

  // ── the SIBLING half: the two surfaces, compared to each other ──────────
  await tester.group('the pack and the optimizer must answer an OWNED item the same way', (t) => {
    // Both surfaces are inside their own plan here — this is the half no
    // plan-shaped comparison can see.
    const base = {
      planNames: ['Fleece / Grid Jacket'], packPlanNames: ['Fleece / Grid Jacket'],
      panelNames: [], packNames: ['Fleece / Grid Jacket'], inShape: true,
      packOwned: ['Down Parka'],
      panelAnswerNames: ['T-Shirt', 'Down Parka'],
      summaryNames: ['Down Parka', 'Sun Hoody'],
    };
    const agreed = compareScenario(base);
    t.assert(!agreed.drift,
      'the layer the user\'s own item answers, answered with it by both surfaces, is not a drift');

    const notAnswered = compareScenario(Object.assign({}, base, { panelAnswerNames: ['T-Shirt'] }));
    t.assert(notAnswered.drift && notAnswered.packNotAnswered.join() === 'Down Parka',
      'the pack packing an owned item the optimizer never answers with IS drift');

    const notListed = compareScenario(Object.assign({}, base, { summaryNames: ['Sun Hoody'] }));
    t.assert(notListed.drift && notListed.packNotInSummary.join() === 'Down Parka',
      '…and so is answering it with the item but leaving it out of the Pack Summary');

    // The intake exemption: the simulator's Pack Summary is a GEAR list, so a
    // category whose rows are food/water is out of its scope — by contract, not
    // by accident.
    const intake = compareScenario(Object.assign({}, base, { summaryNames: ['Sun Hoody'], summaryInScope: false }));
    t.assert(!intake.drift && !intake.packNotInSummary.length,
      'a category the summary drops as intake is out of the summary comparison');

    // A CATALOG-vs-CATALOG difference is a pick policy, not a drift: the pack's
    // detector picks one item per layer by its own rule while the simulator
    // projects through `selectStrategyItems`. Reported so it cannot rot
    // silently, never failed (see §13).
    const picks = compareScenario(Object.assign({}, base, {
      packPacked: ['Down Parka', 'Buff / Neck Gaiter'], panelAnswerNames: ['T-Shirt', 'Down Parka'],
    }));
    t.assert(!picks.drift && picks.packPickDiffs.join() === 'Buff / Neck Gaiter',
      'two different CATALOG picks for one layer are classified by the comparison');
    t.assert(audit.pickBaselineGaps(
      ['Clothing::day::range2_5::clear::recommended::acc'],
      new Set(['Clothing::day::range2_5::clear::recommended::acc'])).length === 0
      && audit.pickBaselineGaps(
        ['Clothing::day::range2_5::clear::recommended::acc', 'Clothing::day::range2_5::clear::recommended::shell'],
        new Set(['Clothing::day::range2_5::clear::recommended::acc'])).length === 1,
      'the SECTION gate fails anything the recorded baseline does not name');

    // The two documented exemptions: inputs the surfaces were never given in
    // common (an Ultralight scenario against a pack with no mode; a bare weather
    // token against the forecast numbers).
    const exempt = compareScenario(Object.assign({}, base, {
      panelAnswerNames: ['T-Shirt'], summaryNames: [], siblingExempt: true,
    }));
    t.assert(!exempt.drift && !exempt.packNotAnswered.length && !exempt.packNotInSummary.length
      && !exempt.packPickDiffs.length,
      'a scenario where the two surfaces were asked different questions is exempt');
  });

  // ── the scope half: a chip may only sit on a layer the trip requires ────
  await tester.group('a chip on an optional layer drifts, even when the name is in the plan', (t) => {
    const spec = { req: ['active', 'bottom', 'shoes'], anyOf: [['tent', 'tarp']] };
    t.assert(layerAdmitted(spec, 'active'), 'a required layer is admitted');
    t.assert(layerAdmitted(spec, 'tarp'), 'a member of a required any-of group is admitted');
    t.assert(!layerAdmitted(spec, 'gloves'), 'an optional layer is NOT admitted');
    t.assert(!layerAdmitted(spec, 'foot'), 'a layer the ladder does not model is NOT admitted — that judgement belongs to the kit projection, not here');
    t.assert(!layerAdmitted(null, 'active') && !layerAdmitted(spec, ''), 'a missing spec or layer is a refusal, never a pass');

    // The name IS in the plan — the plan's suggestions are a category-level
    // catalog answer, so this is exactly the case a name-only gate misses.
    const base = {
      planNames: ['Light Gloves / Liners', 'Sun Hoody'], packPlanNames: [],
      panelNames: ['Light Gloves / Liners'], packNames: [], inShape: true,
    };
    const nameOnly = compareScenario(base);
    t.assert(!nameOnly.drift, 'without the spec, the chip is only name-compared (the kit boundary)');
    const scoped = compareScenario(Object.assign({}, base, {
      panelChips: [{ name: 'Light Gloves / Liners', layer: 'gloves' }], panelSpec: spec,
    }));
    t.assert(scoped.drift && scoped.layerExtra.length === 1 && /gloves/.test(scoped.layerExtra[0]),
      'with the spec, the same chip on the optional gloves layer drifts, and the report names the layer');
    const admitted = compareScenario(Object.assign({}, base, {
      panelChips: [{ name: 'Sun Hoody', layer: 'active' }], panelSpec: spec,
    }));
    t.assert(!admitted.drift, 'and a chip on a required layer does not drift');
  });

  // ── the kit half: the STRATEGY PROJECTION, never the ladder ─────────────
  await tester.group('a kit chip must be a pair the engine projection actually selects', (t) => {
    const plan = GK.strategyPlan('recommended', {
      tempKey: 'range8_12', activity: 'hiking', shape: 'overnight', weather: 'clear',
    });

    const shelter = kitProjectionFor(GK, plan, 'Shelter');
    // A floor item is a KIT pick, never a required layer — which is the point of
    // this half: the ladder admits no groundsheet or footprint, so if the
    // projection did not name one, the shelter floor would be unrecommendable.
    //
    // The assertion used to name a `foot` layer and expect the Groundsheet AND
    // the Tent Footprint together. Neither is true of this vocabulary: there is
    // no `foot` token (both rows classify to the single `ground` layer), and
    // `LAYER_SELECTION_POLICY` sets `ground: maxPerLayer 1` — a trip gets ONE
    // floor, which is the product decision the pack's own row count relies on.
    // What is worth pinning is therefore: the floor IS covered, exactly one row
    // fills it, and BOTH catalog rows are offered (neither is a dead row — the
    // invariant that every catalog row must be renderable by SOME scenario).
    const floor = Array.from(shelter).filter((k) => k.split('\u0000')[1] === 'ground');
    t.assert(floor.length === 1,
      'the overnight shelter projection fills the ground layer exactly once — one floor per trip (got '
        + floor.length + ': ' + floor.join(', ') + ')');
    t.assert(/^(Groundsheet|Tent Footprint)/.test(floor[0] || ''),
      '…with a real floor item, which no REQUIRED layer could have supplied: ' + (floor[0] || 'nothing'));
    const offered = (plan.categories.Shelter.suggestions || []).map((s) => s.name);
    // ONE floor row now. `Tent Footprint` was removed: two plain rows for one
    // job (the taxonomy had already retired the `Footprint` SUBCATEGORY for the
    // same reason, and a user's own "Tent Footprint" still classifies to
    // `ground` by name). What this half still pins is that the surviving row is
    // really offered — a catalog entry nothing projects is dead weight.
    t.assert(offered.indexOf('Groundsheet') !== -1,
      'and the single floor row is offered, so it is not an unreachable catalog row (offered: '
        + offered.join(', ') + ')');
    t.assert(offered.indexOf('Tent Footprint') === -1,
      'a second floor row is no longer offered for the same job (the removed duplicate)');
    t.assert(!shelter.has('Groundsheet\u0000tent'),
      'a kit chip that lies about its layer is refused even though the name is in the plan');

    const cook = kitProjectionFor(GK, plan, 'Cook & Hydration');
    t.assert(cook.has('Water Filter\u0000filter'),
      "the layer is proven by the projection too — the kitchen row's role is read from the catalogue, not assumed");
    // The Cook catalogue deliberately ships NO food row: food is a consumable
    // derived from trip length, so a suggested 120 g meal made a one-meal pack
    // look complete and double-counted against food the user owns.
    const cookFood = Object.keys(cook).filter((k) => k.indexOf('\u0000food') !== -1);
    t.assert(cookFood.length === 0,
      'the Cook catalogue suggests no food row (got: ' + cookFood.join(', ') + ')');

    // The projection is stronger than the name-half on purpose: the plan names
    // every kit-layer entry the catalog answers with, and the strategy picks
    // ONE per layer (maxPerLayer: 1). A second chip on that layer is in the
    // plan by name and still wrong.
    //
    // The live case is the SHELTER FLOOR, and it is the only one left: the two
    // floor rows share `ground`, both are offered, and the policy admits one.
    // It used to be the Other category, whose second row was a bare 'Pack
    // Liner' duplicating Essentials' gated `Waterproof Pack Liner` — the same
    // role offered twice, removed from the catalog at the user's request ("remove
    // as we already have"), which left that layer with one row and this fixture
    // with no "other" to name.
    const pickedFloor = (floor[0] || '').split('\u0000')[0];
    const otherFloor = pickedFloor === 'Groundsheet' ? 'Tent Footprint' : 'Groundsheet';
    t.assert(!!pickedFloor && shelter.has(pickedFloor + '\u0000ground'),
      'precondition: the projection names the floor it picked (' + pickedFloor + ')');
    t.assert(!shelter.has(otherFloor + '\u0000ground'),
      'the projection picks ONE of them, so a chip for the other drifts where a name-only gate would pass');

    // …and the LIVE one-per-layer fixture moved with the row. The shelter floor
    // no longer has a second name to test against, so the invariant lives on the
    // case the catalogue still ships two candidates for: the SLEEPING ENVELOPE
    // (the flagged down bag beside the budget synthetic one). Both are offered at
    // a cold band, `maxPerLayer: 1` admits one, and the projection names it — so
    // a chip for the other is exactly the drift a name-only gate cannot see.
    const coldPlan = GK.strategyPlan('recommended', {
      tempKey: 'range0_2', activity: 'hiking', shape: 'overnight', weather: 'clear',
    });
    const bags = kitProjectionFor(GK, coldPlan, 'Sleep');
    const bagPicks = Array.from(bags).filter((k) => k.split('\u0000')[1] === 'bag');
    const pickedBag = (bagPicks[0] || '').split('\u0000')[0];
    const offeredBags = (coldPlan.categories.Sleep.suggestions || [])
      .filter((s) => s.layer === 'bag').map((s) => s.name);
    const otherBag = offeredBags.filter((n) => n !== pickedBag)[0];
    t.assert(!!pickedBag && bags.has(pickedBag + '\u0000bag'),
      'precondition: the projection names the bag it picked (' + pickedBag + ')');
    t.assert(bagPicks.length === 1 && !!otherBag,
      'two bag candidates are offered and the projection picks ONE (offered: '
        + offeredBags.join(', ') + '; picked: ' + pickedBag + ')');
    t.assert(!bags.has(otherBag + '\u0000bag'),
      'so a chip for the other bag drifts where a name-only gate would pass');

    const dayPlan = GK.strategyPlan('recommended', {
      tempKey: 'range8_12', activity: 'hiking', shape: 'day', weather: 'clear',
    });
    t.assert(kitProjectionFor(GK, dayPlan, 'Shelter').size === 0,
      'a shape-excluded kit category projects NOTHING, so any chip there is a leak');

    // …and the verdict reads it: the pair is the unit, and the half is off
    // when no projection was supplied (the pack keeps the name-only half).
    const base = {
      planNames: ['Groundsheet'], packPlanNames: [],
      panelNames: ['Groundsheet'], packNames: [], inShape: true,
    };
    const pair = { name: 'Groundsheet', layer: 'ground' };
    const hit = compareScenario(Object.assign({}, base, { panelChips: [pair], kitPairs: shelter }));
    t.assert(!hit.drift, 'a pair the projection selected does not drift');
    const miss = compareScenario(Object.assign({}, base, {
      panelChips: [{ name: 'Groundsheet', layer: 'tent' }], kitPairs: shelter,
    }));
    t.assert(miss.drift && miss.kitExtra.length === 1,
      'the same NAME on a layer the projection did not pick drifts, and the report names the pair');
    const noPairs = compareScenario(Object.assign({}, base, {
      panelChips: [{ name: 'Groundsheet', layer: 'tent' }],
    }));
    t.assert(!noPairs.drift && noPairs.kitExtra.length === 0,
      'without a supplied projection the half stays off — it cannot invent the comparison');
  });

  // ── the ABSENCE half: a recommendation nothing renders ─────────────────
  // Every other half of this gate asks whether what a surface SHOWED is right.
  // None of them can see a recommendation the engine published and no surface
  // painted — which is exactly how the carry rows lived on a `carry` layer with
  // no matching column for a whole release: `suggestFor` answered with a
  // daypack, the user was told a pack was recommended, and zero pack chips were
  // drawn in any mode or shape.
  await tester.group('a required layer nothing renders is a finding, not a green sweep', (t) => {
    const base = { planNames: [], packPlanNames: [], panelNames: [], packNames: [], inShape: true };

    // The shipped defect, as a fixture: the plan recommends a pack on `carry`
    // and the mount answers with no chip on that layer at all.
    const packLost = compareScenario(Object.assign({}, base, {
      requiredLayers: [['carry']], renderedLayers: new Set(), planLayers: new Set(['carry']),
      panelChips: [],
    }));
    t.assert(packLost.drift && packLost.invisible.join() === 'carry',
      'a required layer the plan recommends and nothing renders is invisible, and it FAILS');

    // Answered by an owned chip: the closet holds the layer, so there is nothing
    // to suggest — that is the correct render, not a hole.
    const owned = compareScenario(Object.assign({}, base, {
      requiredLayers: [['carry']], renderedLayers: new Set(['carry']), planLayers: new Set(['carry']),
      panelChips: [{ name: 'Osprey Aether 60', layer: 'carry' }],
    }));
    t.assert(!owned.drift && owned.invisible.length === 0,
      'an owned chip answers the layer, so the absence half stays quiet');

    // An alternative GROUP is satisfied by ONE member. Shelter's
    // [tent, tarp, bivy] answered by the tent is the requirement met; demanding
    // a chip for the tarp too would fail a correct surface on a correct plan.
    const group = compareScenario(Object.assign({}, base, {
      requiredLayers: [['tent', 'tarp', 'bivy']], renderedLayers: new Set(['tent', 'stakes']),
      planLayers: new Set(['tent', 'stakes']), panelChips: [],
    }));
    t.assert(!group.drift && group.invisible.length === 0,
      'one member of an anyOf group answers the whole group');
    const noMember = compareScenario(Object.assign({}, base, {
      requiredLayers: [['tent', 'tarp', 'bivy']], renderedLayers: new Set(['stakes']),
      planLayers: new Set(['tent', 'stakes']), panelChips: [],
    }));
    t.assert(noMember.drift && noMember.invisible.join() === 'tent | tarp | bivy',
      '…and with NO member answered the group is the finding, named as the group');

    // The documented Ultralight Sleep → Clothing reuse: the cell answers with a
    // borrowed garment, so the chip carries the borrower's layer, not the sleep
    // role. Judged from the mode/category the panel switched on.
    const reused = compareScenario(Object.assign({}, base, {
      requiredLayers: [['top']], renderedLayers: new Set(['static']), planLayers: new Set(['top']),
      panelChips: [], crossCategoryReuse: true,
    }));
    t.assert(!reused.drift && reused.invisible.length === 0,
      'a cross-category reuse answers the sleep layer (its chip wears the borrowed layer)');

    // A required role the CATALOG cannot fill at this band is a gear-policy
    // question, reported rather than failed — the same split the severity
    // magnitudes use, and for the same reason: it is not a surface fix.
    const noPick = compareScenario(Object.assign({}, base, {
      requiredLayers: [['shell']], renderedLayers: new Set(['active']), planLayers: new Set(['active']),
      panelChips: [],
    }));
    t.assert(!noPick.drift && noPick.unanswered.join() === 'shell',
      'a required role with no catalog row at this band is reported, never failed');

    // Out of shape the half is off entirely: the panel has no tab for the
    // category, so there is nothing it could have rendered.
    const hidden = compareScenario(Object.assign({}, base, {
      requiredLayers: [['pad']], renderedLayers: new Set(), planLayers: new Set(['pad']),
      panelChips: [], inShape: false,
    }));
    t.assert(!hidden.drift && hidden.invisible.length === 0,
      'an out-of-shape category is not asked what it did not render');

    // Without the required-layer input the half is off — it cannot invent the
    // question. (A sweep that stopped supplying it is caught by the FLOOR.)
    const noSpec = compareScenario(Object.assign({}, base, { panelChips: [] }));
    t.assert(!noSpec.drift && noSpec.invisible.length === 0,
      'with no requirement spec supplied the absence half stays off');
  });

  await tester.group('the absence reader refuses to under-read', (t) => {
    const both = '<span data-chip-sug="Daypack 20\u201325 L" data-chip-layer="carry"></span>'
      + '<span data-chip-id="7" data-chip-layer="dog"></span>';
    const layers = readRenderedLayers(both, 'fixture');
    t.assert(layers.has('carry') && layers.has('dog'),
      'it reads catalog AND owned chips — an owned chip is as much an answer as a suggested one');
    let threw = false;
    try { readRenderedLayers('<span data-chip-layer="carry"></span>', 'fixture'); } catch (_) { threw = true; }
    t.assert(threw, 'a chip that lost its attributes throws instead of reporting every layer missing');
    t.assert(readRenderedLayers('<div>no chips at all</div>', 'fixture').size === 0,
      'genuinely empty markup is empty, not an error');
  });

  // ── the ACTIVITY sweep: the panel mounts one sport, the catalog answers four ──
  await tester.group('a required role the catalog cannot answer is a hole, for EVERY sport', (t) => {
    const live = activityCoverageHoles(GK);
    t.assert(live.checked > 0,
      `the sweep inspected ${live.checked} plans (an empty sweep would report "no holes" for ever)`);
    t.assert(live.holes.length === 0,
      'every required layer has a catalog answer for every activity × band × weather × mode × shape'
      + (live.holes.length ? ' — holes: ' + JSON.stringify(live.holes.slice(0, 8)) : ''));
    t.assert(ACTIVITY_IDS.length > 1 && ACTIVITY_IDS.indexOf('hiking') !== -1,
      '…across more than the one activity the panel sweep mounts (' + ACTIVITY_IDS.join(', ') + ')');
    // The ALIASES and the junk travel with the canonical ids, because the
    // equality filter makes a token nobody can resolve a catalog of one row — a
    // canonical-id-only sweep is structurally blind to that.
    t.assert(ACTIVITY_TOKENS.length > ACTIVITY_IDS.length
      && ACTIVITY_TOKENS.indexOf('fastpacking') !== -1
      && ACTIVITY_TOKENS.indexOf('bogus-activity') !== -1,
      `…and over the aliases + unknown values the surfaces can be handed (${ACTIVITY_TOKENS.length} tokens, canonical-only would be ${ACTIVITY_IDS.length})`);

    // The sweep must SEE a hole when there is one, on the axis the panel half
    // cannot reach — and the honest way to prove that is to mutate the REAL
    // engine, not to stub `suggestFor` (a hand-written stand-in filters
    // differently from the function it replaces, so a stub that "passes" proves
    // nothing about the sweep). The mutation is the shipped defect: the cycling
    // headwear rows deleted from the source.
    const vm = require('vm');
    const fs = require('fs');
    const engineSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'GearKit.mjs'), 'utf8');
    const mutatedSrc = engineSrc
      .replace(/\{ name: 'Cycling Beanie'[^\n]*\n/g, '')
      .replace(/\{ name: 'Cycling Buff'[^\n]*\n/g, '');
    t.assert(mutatedSrc !== engineSrc && mutatedSrc.length < engineSrc.length,
      'the mutation really removed the cycling headwear rows from the source');
    const win = { console };
    win.window = win;
    const sb = { window: win, console };
    vm.createContext(sb);
    vm.runInContext(stripEsm(mutatedSrc), sb, { filename: 'GearKit.mjs (mutant)' });
    const holed = activityCoverageHoles(sb.window.GearKit);
    const kinds = {};
    for (const h of holed.holes) {
      const key = h.split('@')[0];
      kinds[key] = (kinds[key] || 0) + 1;
    }
    // Every reported hole is the one removed row, once per token that RESOLVES to
    // cycling — the sweep passes raw tokens, so `cycling`, `bikepacking` and
    // `gravel` each report it. That multiplicity is the alias table working, and
    // the assertion has to say so rather than expect one key.
    t.assert(holed.holes.length > 0
      && Object.keys(kinds).every((k) => /\/acc$/.test(k))
      && Object.keys(kinds).some((k) => /\/cycling\/acc$/.test(k))
      && Object.keys(kinds).some((k) => /\/gravel\/acc$/.test(k)),
      '…and the sweep reports exactly that hole, once per token that resolves to cycling ('
      + holed.holes.length + ' reported, kinds: ' + JSON.stringify(kinds)
      + ' — the panel sweep mounts hiking and would have seen none)');
    t.assert(holed.checked === live.checked,
      '…over the same number of plans, so the mutation cannot make the sweep smaller and quieter');

    // …and the OTHER way the same class arrives: a token the catalog seam hands
    // through instead of resolving. The alias TABLE is what makes a legacy
    // 'fastpacking' resolve to running; the TOTAL fallback is what stops an
    // unknown one from emptying the catalog. Reverting the fallback (pass the
    // token straight to the equality filter) is the shipped defect, and the
    // sweep must report it — with the alias table still in place, which is the
    // point: the two fixes are independent halves.
    const passThrough = engineSrc.replace(
      '  if (k && k !== \'any\' && ACT_ID_LABELS[k]) return k;\n  return CATALOG_BASE_ACTIVITY;',
      '  return k || CATALOG_BASE_ACTIVITY;');
    t.assert(passThrough !== engineSrc, 'the fallback mutation really reverted the total mapping');
    const passWin = { console };
    passWin.window = passWin;
    const passSandbox = { window: passWin, console };
    vm.createContext(passSandbox);
    vm.runInContext(stripEsm(passThrough), passSandbox, { filename: 'GearKit.mjs (pass-through mutant)' });
    const passHoled = activityCoverageHoles(passWin.window.GearKit);
    const passKinds = {};
    for (const h of passHoled.holes) {
      const key = h.split('@')[0];
      passKinds[key] = (passKinds[key] || 0) + 1;
    }
    t.assert(passHoled.holes.length > 0
      && Object.keys(passKinds).some((k) => /\/camping\//.test(k) || /\/climbing\//.test(k) || /\/bogus/.test(k)),
      '…and a token the catalog cannot answer for collapses the column and the sweep says so ('
      + passHoled.holes.length + ' reported, kinds: ' + JSON.stringify(passKinds).slice(0, 160) + ')');
  });

  // ── what the chip attribute carries back to the plan's spelling ────────
  await tester.group('a chip name decodes to the plan spelling', (t) => {
    t.assert(decodeAttr('Fleece &amp; Grid Jacket') === 'Fleece & Grid Jacket', '&amp; decodes');
    t.assert(decodeAttr('5&#39;6&quot;') === '5\'6"', 'quotes decode');
    t.assert(decodeAttr('&lt;tag&gt;') === '<tag>', 'angle brackets decode');
    t.assert(decodeAttr('&amp;lt;') === '&lt;',
      '&amp; is decoded LAST — an escaped ampersand and a literal &lt; stay distinct');
    t.assert(decodeAttr('plain') === 'plain', 'plain names pass through unchanged');

    const src = [
      "import { a } from './a.mjs';",
      'export function thing() { return a; }',
      'const keep = 1;',
    ].join('\n');
    const stripped = stripEsm(src);
    t.assert(!/^\s*import /m.test(stripped), 'stripEsm removes import lines');
    t.assert(/^function thing/.test(stripped.trim()), 'stripEsm removes the export keyword');
    t.assert(stripped.includes('const keep = 1;'), 'and leaves the module body alone');
  });

  // ── the anti-no-op floor is driven with a SILENT surface ───────────────
  await tester.group('a surface that renders nothing cannot pass the floor', (t) => {
    // `absenceChecked` is the ABSENCE half's own counter: a sweep that stopped
    // computing required layers would report "nothing invisible" for ever, which
    // is the same green-forever failure this floor exists to prevent — so the
    // healthy fixture has to carry it, and a silent one has to lose it.
    const ok = {
      categories: ['A', 'B'], scenarios: 12, panelNamed: 9, packNamed: 4,
      answered: { A: 3, B: 1 }, kitChecked: 4, packedCompared: MIN_OWNED_ROWS,
      absenceChecked: 5,
      // The activity sweep's own counter: the panel mounts ONE activity, so this
      // is the only half that asks about a run or a ride, and a sweep that
      // stopped iterating activities would report "no unanswerable role" for
      // ever — which is exactly how cycling lost its headwear.
      activityCoverage: { holes: [], checked: 768 },
    };
    t.assert(auditFloorProblems(ok).length === 0, 'a sweep that read every category has no floor problem');

    const silentAbsence = auditFloorProblems(Object.assign({}, ok, { absenceChecked: 0 }));
    t.assert(silentAbsence.length === 1 && /absence half/.test(silentAbsence[0]),
      'a sweep whose absence half checked nothing is refused, not rewarded');

    const silentActivities = auditFloorProblems(Object.assign({}, ok, { activityCoverage: { holes: [], checked: 0 } }));
    t.assert(silentActivities.length === 1 && /activity coverage sweep/.test(silentActivities[0]),
      'a sweep that inspected no activity is refused, not rewarded');

    const silentPanel = auditFloorProblems(Object.assign({}, ok, { panelNamed: 0 }));
    t.assert(silentPanel.length === 1 && /optimizer/.test(silentPanel[0]),
      'an empty optimizer is reported as the optimizer, not as disagreement');

    const silentPack = auditFloorProblems(Object.assign({}, ok, { packNamed: 0 }));
    t.assert(silentPack.length === 1 && /pack/.test(silentPack[0]), 'an empty pack detector is reported as the pack');

    const silentCat = auditFloorProblems(Object.assign({}, ok, { answered: { A: 3 } }));
    t.assert(silentCat.length === 1 && silentCat[0].includes('B'),
      'a category no surface answered for is named by the floor');

    const emptyGrid = auditFloorProblems(Object.assign({}, ok, { scenarios: 0 }));
    t.assert(emptyGrid.length === 1 && /grid/.test(emptyGrid[0]), 'a grid that measured nothing is refused');

    // A sweep that silently built no kit projection would compare nothing in
    // that half and still report green — the floor refuses it by name.
    const silentKit = auditFloorProblems(Object.assign({}, ok, { kitChecked: 0 }));
    t.assert(silentKit.length === 1 && /kit projection/.test(silentKit[0]),
      'a sweep whose kit half never ran is refused, not rewarded');

    // …and the sibling half the same way: a `_recChecklistName` that came back
    // empty (a renamed seam, a row shape change) or a fixture whose closet
    // answers nothing the pack asks about would compare ZERO rows and still
    // report "the pack agrees with the optimizer".
    const silentSibling = auditFloorProblems(Object.assign({}, ok, { packedCompared: 0 }));
    t.assert(silentSibling.length === 1 && /OWNED pack row/.test(silentSibling[0]),
      'a sweep that compared no owned pack row is refused by the sibling floor');

    // The floor is a MINIMUM, not a `> 0`: a sweep that compared a handful of
    // rows (a closet the promotion stopped reading, a fixture that stopped
    // asking for an owned item) would pass a zero-check while having quietly
    // stopped being a comparison.
    const partialSibling = auditFloorProblems(Object.assign({}, ok, { packedCompared: MIN_OWNED_ROWS - 1 }));
    t.assert(partialSibling.length === 1 && new RegExp(String(MIN_OWNED_ROWS)).test(partialSibling[0]),
      'a sweep that compared fewer owned rows than the floor is refused, not accepted');
  });

  // ── a harness that moved must refuse, not report green ──────────────────
  await tester.group('the harness guard throws instead of sweeping nothing', (t) => {
    const fs = require('fs');
    const os = require('os');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gear-parity-harness-'));
    const write = (name, body) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, body);
      return file;
    };
    const caught = (fn) => { try { fn(); return null; } catch (err) { return err; } };
    try {
      const noAnchors = caught(() => loadPanelHarness(write('no-anchors.js', 'const x = 1; // the harness moved elsewhere\n')));
      t.assert(!!noAnchors && /could not be located/.test(String(noAnchors.message)),
        'a source without the anchors throws — the sweep cannot run against a file it cannot frame');

      const noFactory = caught(() => loadPanelHarness(write('no-loadpanel.js',
        HARNESS_START + '\nconst unrelated = 1;\n' + HARNESS_END + '\n')));
      t.assert(!!noFactory && /could not be evaluated/.test(String(noFactory.message)),
        'anchors but no loadPanel throws with a reason, not a bare ReferenceError');

      const stub = loadPanelHarness(write('stub.js',
        HARNESS_START + '\nfunction loadPanel() { return null; }\nfunction createMockElement() { return null; }\n' + HARNESS_END + '\n'));
      t.assert(typeof stub.loadPanel === 'function' && typeof stub.createMockElement === 'function',
        'and a harness that IS there loads — the guard is a check, not a permanent refusal');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // ── the readers really read: one real scenario, checked by hand ────────
  await tester.group('the readers mount the real surfaces and their names are inside the plan', async (t) => {
    const H = loadPanelHarness();
    t.assert(H && typeof H.loadPanel === 'function' && typeof H.createMockElement === 'function',
      'the harness in panel-content.tests.js is located and exposes loadPanel + createMockElement');

    const cat = GearTaxonomy.ORDER.filter((c) => /Clothing/.test(c))[0];
    t.assert(!!cat, `a real category is read from GearTaxonomy.ORDER (${cat})`);
    const scenario = { cat, shape: 'day', temp: -2, weather: WEATHERS[1], mode: 'recommended' };
    const chips = audit.panelChipsFor(H, scenario);
    const panelNames = chips.map((c) => c.name);
    t.assert(panelNames.length > 0, `the optimizer renders catalog chips for ${cat} · -2°C · rain (${panelNames.length})`);
    t.assert(chips.every((c) => !!c.name && !!c.layer),
      'every chip is read as a name AND a layer — the reader throws on a partial chip rather than comparing half of one');
    const panelPlan = GK.strategyPlan('recommended', {
      tempKey: GK.bandForTemp(-2), activity: 'hiking', shape: 'day', weather: WEATHERS[1].key,
    });
    const planNames = ((panelPlan.categories[cat] || {}).suggestions || []).map((e) => e.name);
    const outside = panelNames.filter((n) => planNames.indexOf(n) === -1);
    t.assert(outside.length === 0, 'every name it renders is inside the plan for its own input: ' + outside.join(', '));

    // A severity pick is a REAL input shape, not a relabeled bare token: the
    // gate must see the promotion here, or the extra weather keys would be six
    // keys compared against six identical plans.
    const sevWx = WEATHERS.filter((w) => w.structured)[0];
    const sevChips = audit.panelChipsFor(H, { cat, shape: 'day', temp: -2, weather: sevWx, mode: 'recommended' });
    const sevNames = sevChips.map((c) => c.name);
    const sevPlan = GK.strategyPlan('recommended', {
      tempKey: GK.bandForTemp(-2), activity: 'hiking', shape: 'day',
      weather: { rainPercent: sevWx.rainPercent, windKmh: sevWx.windKmh },
    });
    const sevPlanNames = ((sevPlan.categories[cat] || {}).suggestions || []).map((e) => e.name);
    const sevOutside = sevNames.filter((n) => sevPlanNames.indexOf(n) === -1);
    t.assert(sevOutside.length === 0,
      sevWx.key + ': every name is inside the plan for the STRUCTURED input: ' + sevOutside.join(', '));
    t.assert(sevNames.join('|') !== panelNames.join('|'),
      sevWx.key + ' answers differently from the bare token at the same conditions (the severity reaches the catalog)');

    const pack = loadPackSurface();
    const packRows = packNamesFor(pack, scenario);
    t.assert(packRows.length > 0, `the pack detector returns rows for the same conditions (${packRows.length})`);
    const packPlan = GK.strategyPlan('recommended', {
      tempKey: GK.bandForTemp(-2), activity: 'hiking', shape: 'day',
      weather: { rainPercent: WEATHERS[1].rainPercent, windKmh: WEATHERS[1].windKmh },
    });
    const packPlanNames = ((packPlan.categories[cat] || {}).suggestions || []).map((e) => e.name);
    const packOutside = packRows.filter((n) => packPlanNames.indexOf(n) === -1);
    t.assert(packOutside.length === 0, 'every pack row is inside the plan for the pack\'s own input: ' + packOutside.join(', '));
  });

  // ── the real tree: zero drift, every planned category answered ─────────
  await tester.group('the real sweep: zero drift and no silent category', async (t) => {
    const result = await runGearParityAudit();
    t.assert(result.categories.length >= MIN_PLANNED_CATEGORIES,
      `the engine plans at least ${MIN_PLANNED_CATEGORIES} categories (${result.categories.join(', ')})`);
    t.assert(result.categories.every((c) => result.unplanned.indexOf(c) === -1),
      'no planned category is also reported out of contract');
    t.assert(result.scenarios === buildScenarios(result.categories).length,
      `the sweep walked the whole grid (${result.scenarios})`);
    t.assert(result.panelNamed > 0 && result.packNamed > 0,
      `both readers read (optimizer ${result.panelNamed} names, pack ${result.packNamed} rows)`);
    t.assert(auditFloorProblems(result).length === 0, 'the anti-no-op floor is satisfied');
    t.assert(result.drift === 0,
      'ZERO scenarios name an item outside their own input\'s plan'
        + (result.notes.length ? ' — ' + result.notes.join(' | ') : ''));
    t.assert(result.layerDrift === 0, 'ZERO catalog chips sit on a layer the trip does not require');
    t.assert(result.kitDrift === 0,
      'ZERO kit chips sit outside the engine strategy projection'
        + (result.kitDrift ? ' — ' + result.notes.join(' | ') : ''));
    t.assert(result.kitChecked > 0 && (result.kitCategories || []).length > 0,
      `the kit half ran (${result.kitChecked} scenario(s) across ${(result.kitCategories || []).join(', ')})`);
    t.assert(result.layerCategories.length > 0,
      `the requirement-scope half covers the matrix categories (${result.layerCategories.join(', ')})`);
    t.assert(result.layerCategories.every((c) => !GK.isKit(c)),
      'the kit categories are excluded on purpose — their roles are the engine\'s strategy projection');
    t.assert(Array.isArray(result.severitySplits),
      `severity splits stay reported, not failed (${result.severitySplits.length} scenario(s))`);
    // The sibling half must actually have compared something — a fixture whose
    // closet answers nothing the pack asks about (or a `_recChecklistName` that
    // no longer resolves) would compare zero rows and report green forever. The
    // bar is the floor's own minimum, not `> 0`, so the real sweep has to clear
    // the same bar the floor's self-test enforces on a synthetic result.
    t.assert(result.packedCompared >= MIN_OWNED_ROWS,
      `the OWNED pack rows were compared against the optimizer (${result.packedCompared} / floor ${MIN_OWNED_ROWS})`);
    t.assert(result.siblingDrift === 0 && result.summaryDrift === 0,
      'ZERO owned items the pack packs are missing from the optimizer\'s answer or its Pack Summary'
        + (result.siblingDrift || result.summaryDrift ? ' — ' + result.notes.join(' | ') : ''));
    t.assert(Array.isArray(result.pickDiffSections)
      && audit.pickBaselineGaps(result.pickDiffSections, audit.loadPickBaseline()).length === 0,
      `every pick-diff section is recorded, so a new one fails the gate (${result.pickDiffSections.length} recorded)`);
    t.assert(Array.isArray(result.pickDiffExamples) && typeof result.pickDiffs === 'number',
      `catalog picks the two surfaces chose differently are counted (${result.pickDiffs})`);
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
