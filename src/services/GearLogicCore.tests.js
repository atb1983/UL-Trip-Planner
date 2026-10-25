/**
 * GearLogicCore.tests.js — unit tests for the pack-weight service seam.
 * ========================================================================
 * This file did not exist, and that is why `computePackWeightSummary` could
 * carry a private copy of the worn/carried rule for as long as it did: the
 * function was exercised only TRANSITIVELY, through whichever widget happened
 * to mount, so the one thing worth testing — which bucket does an item land
 * in, and who decides — was never asked directly. Nine other suites reference
 * this module; none of them test it.
 *
 * The seam's contract, stated here rather than inferred:
 *
 *   1. `itemCountsAs` is the ITEM-ONLY fallback: numeric 1 = worn, 2 =
 *      consumable, any other non-empty value DECLARES carry, and a row that
 *      says nothing says nothing (returns ''). This is the only copy of those
 *      branches allowed to exist in the services layer.
 *   2. `computePackWeightSummary(items, packed, opts)` takes its classifier as
 *      a PARAMETER. GearLogicCore is the services layer, loads before any
 *      widget (index-shell.html:1734 vs 2020), and must not read
 *      `td_gear_worn_state` — GearPackCore owns that key
 *      (`audit:gear-storage-ownership`), so touching it here is a hard gate
 *      failure. With no resolver injected, the function is a pure sum over the
 *      item's own fields.
 *   3. An INJECTED resolver is asked per packed item and its answer wins. The
 *      defect this pins: with no resolver, a worn garment that states no
 *      `weightType` — a Clothing `Static` (insulation) layer, a base layer, a
 *      pair of socks — landed in CARRY, inflating the Base Pack Weight and
 *      getting named "Heaviest carry" by the advisory beside it.
 *
 * Run:    node src/services/GearLogicCore.tests.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'GearLogicCore.mjs'), 'utf8');
const CORE = path.join(__dirname, '..', 'views', 'widgets', 'GearPackCore.mjs');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// The service alone.
function loadService() {
  const win = { console };
  const sb = { window: win, console, Date, Math, JSON, parseInt, parseFloat, Number, String, Object, Array };
  vm.createContext(sb);
  vm.runInContext(stripEsm(SRC), sb, { filename: 'GearLogicCore.mjs' });
  return sb;
}

// The service + the pack's real classifier, which is what production injects.
function loadWithPack() {
  const storage = {};
  const win = {
    console,
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
  };
  const sb = {
    window: win, console, Date, Math, JSON, parseInt, parseFloat, Number, String, Object, Array,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      createElement() { return { id: '', textContent: '', appendChild() {} }; },
      getElementById() { return null; },
      head: { appendChild() {} },
    },
  };
  vm.createContext(sb);
  const S = path.join(__dirname);
  for (const f of ['GearTaxonomy.mjs', 'GearKit.mjs', 'GearLogicCore.mjs']) {
    vm.runInContext(stripEsm(fs.readFileSync(path.join(S, f), 'utf8')), sb, { filename: f });
  }
  vm.runInContext(stripEsm(fs.readFileSync(CORE, 'utf8')), sb, { filename: 'GearPackCore.mjs' });
  return { sb, storage };
}

// A stand-in for the pack's classifier, so the injection contract can be
// tested without the widget layer in the picture at all.
function spyResolver(answers) {
  const calls = [];
  const fn = function (name, item) {
    calls.push([name, item]);
    return Object.prototype.hasOwnProperty.call(answers, name) ? answers[name] : 'carry';
  };
  fn.calls = calls;
  return fn;
}

class T {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  assert(cond, msg) {
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  // `equal`/`ok` mirror node:assert's signatures so the assertions below read
  // the way an assert reads, but go through THIS counter — a suite that reports
  // "0 passed, 0 failed" while asserting forty things is a suite nobody reads.
  equal(actual, expected, msg) {
    this.assert(Object.is(actual, expected) || actual === expected,
      msg || `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  ok(cond, msg) { this.assert(!!cond, msg); }
  deepEqual(actual, expected, msg) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    this.assert(a === b, msg || `expected ${b}, got ${a}`);
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

async function run() {
  const t = new T();
  const svc = loadService();
  const GLC = svc.window.GearLogicCore;

  console.log('\nthe item-only fallback classifier states only what the item states');
  {
    t.equal(GLC.itemCountsAs({ weightType: 'worn' }), 'worn');
    t.equal(GLC.itemCountsAs({ markedAsWeightType: '1' }), 'worn', 'numeric 1 = worn (closet semantics)');
    t.equal(GLC.itemCountsAs({ weightType: 'consumable' }), 'consumable');
    t.equal(GLC.itemCountsAs({ markedAsWeightType: '2' }), 'consumable', 'numeric 2 = consumable');
    t.equal(GLC.itemCountsAs({ isWorn: true }), 'worn', 'the MissionPlanner plan boolean');
    t.equal(GLC.itemCountsAs({ isConsumable: true }), 'consumable');
    // The precedence that is easy to get backwards: a DECLARED carry outranks
    // the booleans, because the item is saying something specific.
    t.equal(GLC.itemCountsAs({ weightType: 'carry', isWorn: true }), 'carry',
      "a declared 'carry' outranks isWorn — the item spoke");
    t.equal(GLC.itemCountsAs({ weightType: 'base', isWorn: true }), 'carry',
      "so does any other non-empty value ('base')");
    t.equal(GLC.itemCountsAs({}), '', 'a row that says nothing says nothing');
    t.equal(GLC.itemCountsAs(null), '', '…and neither does no row at all');
    t.equal(GLC.itemCountsAs({ weightType: '' }), '', 'an empty string is not a declaration');
  }

  console.log('\nwith no resolver: a pure sum over the item fields (services-only contract)');
  {
    const s = GLC.computePackWeightSummary([
      { name: 'Tent', weight: 1800 },
      { name: 'Sun Hoody', weight: 180, weightType: 'worn' },
      { name: 'Meal', weight: 240, markedAsWeightType: '2' },
      { name: 'Sun Hoody 2', weight: 180, isWorn: true },
    ], { Tent: true, 'Sun Hoody': true, Meal: true, 'Sun Hoody 2': true });
    t.equal(s.carryWt, 1800, 'only the undeclared row is carry');
    t.equal(s.wornWt, 360, 'both worn spellings land in worn');
    t.equal(s.consWt, 240);
    t.equal(s.totalWt, 2400);
    t.equal(s.packedCount, 4);
    t.equal(s.carryCount, 1,
      'ONE carry row — the count is rows, not grams, so a weightless pack still says how many carry items it holds');
    // THE DEFECT, at its source: with no resolver, the item-only fallback is
    // all there is, so a worn garment that declares nothing is carry. Pinned
    // here so the fallback's LIMIT is stated rather than assumed — the fix is
    // the injected resolver below, not a smarter default.
    t.equal(GLC.computePackWeightSummary([{ name: 'Puffy', weight: 400 }], { Puffy: true }).carryWt, 400,
      'documented limit: a declared-nothing item is CARRY without a resolver');
  }

  console.log('\nthe injected resolver is asked per packed item, and its answer wins');
  {
    const resolve = spyResolver({ Puffy: 'worn', Base: 'worn', Meal: 'consumable' });
    const s = GLC.computePackWeightSummary([
      { name: 'Puffy', weight: 400 },
      { name: 'Base', weight: 150 },
      { name: 'Meal', weight: 240 },
      { name: 'Tent', weight: 1800 },
      { name: 'Unpacked', weight: 999 },
    ], { Puffy: true, Base: true, Meal: true, Tent: true, Unpacked: false }, { resolveCountsAs: resolve });
    t.equal(resolve.calls.length, 4,
      'the resolver is asked once per PACKED item — an unpacked row is not a question (got '
        + resolve.calls.length + ')');
    t.deepEqual(resolve.calls.map((c) => c[0]), ['Puffy', 'Base', 'Meal', 'Tent'],
      '…and it is asked in list order, by the name the summary keys on');
    t.equal(resolve.calls[0][1].weight, 400,
      '…and handed the WHOLE item, not a projection — the classifier needs subcategory/category');
    t.equal(s.carryWt, 1800, 'the resolver moved two garments out of carry');
    t.equal(s.wornWt, 550, '…into worn (400 + 150)');
    t.equal(s.consWt, 240);
    t.equal(s.totalWt, 2590, 'the total is unchanged — nothing was lost, only re-bucketed');
  }

  console.log('\ncarryCount separates "no carry row" from "carry rows with no weight"');
  {
    // The two zeros the advisory card must not confuse: a pack of worn and
    // consumable rows has NO carry row at all; a pack of weightless carry rows
    // has several. Same carryWt, different advice.
    const wornOnly = GLC.computePackWeightSummary([
      { name: 'Hoody', weight: 180, weightType: 'worn' },
      { name: 'Meal', weight: 240, weightType: 'consumable' },
    ], { Hoody: true, Meal: true });
    t.equal(wornOnly.carryWt, 0);
    t.equal(wornOnly.carryCount, 0, 'nothing carry-classified packed → 0 carry rows');

    const weightless = GLC.computePackWeightSummary([
      { name: 'Tent', weight: 0, weightType: 'carry' },
      { name: 'Pad', weight: 0, weightType: 'carry' },
    ], { Tent: true, Pad: true });
    t.equal(weightless.carryWt, 0, 'the grams really are 0');
    t.equal(weightless.carryCount, 2, '…but two carry rows are packed — a different answer');
    t.equal(weightless.packedCount, 2);
  }

  console.log('\na resolver that says nothing useful falls back to carry, never to NaN');
  {
    const s = GLC.computePackWeightSummary(
      [{ name: 'X', weight: 100 }], { X: true },
      { resolveCountsAs: () => undefined });
    t.equal(s.carryWt, 100);
    t.equal(s.totalWt, 100);
    t.equal(GLC.computePackWeightSummary(
      [{ name: 'X', weight: 100 }], { X: true },
      { resolveCountsAs: 'not a function' }).carryWt, 100,
      'a non-function resolveCountsAs is ignored rather than thrown on');
  }

  console.log('\nthe REAL pack classifier: a worn garment that declares nothing is WORN — except STATIC');
  {
    const { sb } = loadWithPack();
    const R = sb.window.GearLogicCore;
    const rows = [
      // The reported case: a Clothing Static (insulation) layer, a base layer
      // and socks. None of them carries a weightType — that is normal for a
      // closet row, and the layer is then the only answer available.
      //
      // STATIC is deliberately NOT worn-by-default: it was pulled out of
      // GearPackCore's WORN_LAYER_CLS on the user request "STATIC clothing should
      // be marked as CARRY by default", because the static layer is the one you
      // add when you stop. So this fixture now carries 250 g and only the base
      // layer and socks ride on the body — which is the opposite of what these
      // assertions used to require.
      { name: 'Fleece / Grid Jacket', weight: 250, category: 'Clothing', subcategory: 'Clothing 🧥>Static' },
      { name: 'Merino Base', weight: 150, category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer' },
      { name: 'Ankle Liner Socks', weight: 40, category: 'Clothing', subcategory: 'Clothing 🧥>Socks' },
      // And the three that genuinely are carried / consumed.
      { name: 'Tent', weight: 1800, category: 'Shelter', subcategory: 'Shelter ⛺>Tent' },
      { name: 'Freeze-Dried Meal', weight: 240, category: 'Cook & Hydration', subcategory: 'Cook & Hydration 🍳>Food' },
      { name: 'Sunscreen SPF50', weight: 60, category: 'Essentials', subcategory: 'Essentials 🧭>Sun Protection' },
    ];
    const packed = {};
    rows.forEach((r) => { packed[r.name] = true; });

    const blind = R.computePackWeightSummary(rows, packed);
    const throughPack = R.computePackWeightSummary(rows, packed, { resolveCountsAs: sb._rowCountsAs });

    t.equal(blind.carryWt, 2540,
      'WITHOUT the resolver every declared-nothing row is carry (1800 + 240 + 250 + 150 + 40 + 60)');
    t.equal(throughPack.carryWt, 2110,
      'WITH the resolver the two body layers (150 + 40) leave carry and the STATIC stays in it '
      + '(1800 + 250 + 60) — ' + throughPack.carryWt + ' g');
    t.equal(throughPack.wornWt, 190, '…and the base layer and socks are WORN weight');
    t.equal(sb._rowCountsAs('Fleece / Grid Jacket', rows[0]), 'carry',
      'a STATIC layer with no stored choice is CARRY by default');
    t.equal(throughPack.consWt, 240, 'the meal is consumed either way');
    t.equal(throughPack.totalWt, blind.totalWt,
      'the TOTAL is identical either way — this was a bucketing defect, never a lost weight');
    t.equal(throughPack.carryWt < blind.carryWt, true,
      'the delta is strictly downward: routing through the pack can only move weight out of carry');
  }

  console.log('\nthe resolver sees the STORED choice, which outranks the layer heuristic');
  {
    const { sb, storage } = loadWithPack();
    const R = sb.window.GearLogicCore;
    // A user who says "carry this one" must be obeyed, or the pack and the
    // advisory would disagree with the reader who just clicked.
    //
    // The layer is an ACTIVE LAYER, which defaults to WORN — so "carry it
    // anyway" is a real override here and clearing it has something to fall
    // back TO. The fixture used to be a STATIC jacket, which now defaults to
    // CARRY in the first place: the override agreed with the default, so the
    // second half of the assertion (clear it, get WORN back) could never pass.
    storage['td_gear_worn_state'] = JSON.stringify({ 'Merino Base': 'carry' });
    const rows = [{ name: 'Merino Base', weight: 400, category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer' }];
    const packed = { 'Merino Base': true };
    t.equal(R.computePackWeightSummary(rows, packed, { resolveCountsAs: sb._rowCountsAs }).carryWt, 400,
      'an explicit Carry override beats a layer that defaults to worn');
    t.equal(sb._rowCountsAs('Merino Base', rows[0]), 'carry');
    storage['td_gear_worn_state'] = '{}';
    t.equal(R.computePackWeightSummary(rows, packed, { resolveCountsAs: sb._rowCountsAs }).wornWt, 400,
      'and with the override removed it returns to WORN');
    // The STATIC default is a DEFAULT, not a verdict: a stored choice still wins.
    storage['td_gear_worn_state'] = JSON.stringify({ 'Puffy Jacket': 'worn' });
    const staticRow = [{ name: 'Puffy Jacket', weight: 400, category: 'Clothing', subcategory: 'Clothing 🧥>Static' }];
    t.equal(sb._rowCountsAs('Puffy Jacket', staticRow[0]), 'worn',
      'a STATIC layer the user marked WORN is worn — the default never overrides the reader');
    t.equal(R.computePackWeightSummary(staticRow, { 'Puffy Jacket': true },
      { resolveCountsAs: sb._rowCountsAs }).wornWt, 400,
      '…and the summary agrees with the reader');
  }

  console.log('\nthe service reads no storage key of its own');
  {
    // The reason the classifier is injected rather than imported, so this is a
    // structural pin, not a style note. Checked against CODE, comments
    // stripped: this file has to be able to TALK ABOUT the key it must not
    // read, and a grep that cannot tell prose from code would forbid the
    // explanation that keeps the next reader from re-adding the read.
    const code = SRC
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const storageReads = code.match(/localStorage|td_gear_\w+/g) || [];
    t.equal(storageReads.length, 0,
      'GearLogicCore.mjs code touches no localStorage key (got: ' + JSON.stringify(storageReads) + ')');
    t.ok(!/GearPackCore/.test(code),
      'and does not reference the widget layer — the services layer stays below it');
    t.ok(/resolveCountsAs/.test(code),
      'the classifier really is a parameter on the seam (not resolved elsewhere in the file)');
  }

  return t.report();
}

if (require.main === module) {
  run().then((ok) => process.exit(ok ? 0 : 1))
    .catch((err) => { console.error('Test runner crashed:', err); process.exit(2); });
}

module.exports = { run };