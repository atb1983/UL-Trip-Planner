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
    TEMPS, ULTRALIGHT_TEMPS, SHAPES, WEATHERS, MIN_PLANNED_CATEGORIES,
    HARNESS_START, HARNESS_END,
    buildScenarios, compareScenario, decodeAttr, stripEsm, diffNames, layerAdmitted,
    kitProjectionFor,
    auditFloorProblems, loadPanelHarness, loadPackSurface, panelNamesFor, packNamesFor,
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

    // Ultralight is the subset axis, and it must still reach both ends of the
    // ladder — otherwise the mode is only covered in the middle.
    t.assert(ULTRALIGHT_TEMPS.every((temp) => TEMPS.indexOf(temp) !== -1),
      'the ultralight temperatures are part of the recommended axis, not a parallel list');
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

    const leak = compareScenario({
      planNames: [], packPlanNames: [], panelNames: ['Sleeping Pad'], packNames: [], inShape: false,
    });
    t.assert(leak.drift && leak.shapeLeak,
      'an out-of-shape category names a sleeping pad → leak, even though no plan contains anything');

    const quiet = compareScenario({ planNames: [], packPlanNames: [], panelNames: [], packNames: [], inShape: false });
    t.assert(!quiet.drift, 'and out of shape with nothing named is honest, not a leak');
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
    t.assert(shelter.has('Groundsheet\u0000ground') && shelter.has('Tent Footprint\u0000foot'),
      'the overnight shelter projection selects the Groundsheet + Tent Footprint pair (a footprint is never a REQUIRED layer, so the ladder could not admit it)');
    t.assert(!shelter.has('Groundsheet\u0000tent'),
      'a kit chip that lies about its layer is refused even though the name is in the plan');

    const cook = kitProjectionFor(GK, plan, 'Cook & Hydration');
    t.assert(cook.has('Freeze-Dried Meal\u0000food'),
      "food is proven by the projection too — the kitchen's consumable is a RECOMMENDATION here, not an assumed row");

    // The projection is stronger than the name-half on purpose: the plan names
    // every kit-layer entry the catalog answers with, and the strategy picks
    // ONE per layer (maxPerLayer: 1). A second chip on that layer is in the
    // plan by name and still wrong.
    const other = kitProjectionFor(GK, plan, 'Other');
    const otherNames = plan.categories['Other'].suggestions.map((s) => s.name);
    t.assert(otherNames.indexOf('Multi-tool') !== -1,
      'the plan really does name both entries on that layer (got: ' + otherNames.join(', ') + ')');
    t.assert(other.has('Pack Liner\u0000Other') && !other.has('Multi-tool\u0000Other'),
      'the projection picks ONE of them, so a chip for the other drifts where a name-only gate would pass');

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
    const ok = { categories: ['A', 'B'], scenarios: 12, panelNamed: 9, packNamed: 4, answered: { A: 3, B: 1 }, kitChecked: 4 };
    t.assert(auditFloorProblems(ok).length === 0, 'a sweep that read every category has no floor problem');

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
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
})();
