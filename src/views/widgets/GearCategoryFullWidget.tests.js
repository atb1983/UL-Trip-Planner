/**
 * GearCategoryFullWidget.tests.js — the Per-Category inspector panel.
 * ====================================================================
 *
 * REGRESSION (one seam + the checklist universe): the panel categorized its
 * OWN list (window.lastApiResult.totalList, plan-only) and stated
 * "packedItems / totalItems" over it. During an Active Trip the plan cache is
 * nulled, so the panel rendered "No gear data" beside a Category card that
 * listed the closet — and when a plan WAS in memory the badge counted the whole
 * closet instead of the trip's checklist (a 67-row closet with a 12-entry
 * checklist read 0/67). The panel now:
 *   • lists the canonical pack list, scoped to the CHECKLIST universe
 *     (checklist presence ∪ plan ∪ ghosts) — the same rows the Category card
 *     and the Gear Pack card list;
 *   • states the completion pair / percentage from the ONE seam
 *     (GearPackCore.gearPackChecklistProgress), so its badge and the Gear Pack
 *     badge cannot disagree;
 *   • asks packed state through the canonical normalized index (audit O4).
 *
 * Run:    node src/views/widgets/GearCategoryFullWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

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
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearCategoryFullWidget.mjs'), 'utf8');
// The panel imports GearPackCore's list/membership/pair helpers as real ESM;
// the sandbox strips the import and injects the REAL module source so the same
// names resolve as sandbox globals.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// GearTaxonomy.mjs is the canonical category enum + ORDER; the shared category
// seams (_catOrder / _catKey / _catColor) read it through the
// `window.GearTaxonomy` bridge, so the sandbox MUST install it — without it
// every seam degrades to a raw-label pass-through and the ORDER assertions
// would measure nothing (AGENTS §8: install the module, not just the reader).
const taxonomySrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'GearTaxonomy.mjs'), 'utf8');

/** Slot mock: captures the rendered markup. `.at-insp-cat-list` resolves to
 *  null, so the panel skips its expand/collapse wiring (not under test here). */
function buildMockSlot() {
  return {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  // PR-GP-3: `td_gear_pack_strategy` now reads `manual` when ABSENT, and
  // manual's list is presence-based (the user's own added rows). These groups
  // assert against the pack UNIVERSE the weight/badge surfaces share, which is
  // the union `recommended` builds - so the fixture states the mode. A case that
  // wants another mode passes its own key, which is left alone, and the
  // absent-key default itself is pinned in GearPackWidget.tests.js (PR-GP-3).
  //
  // MUTATED IN PLACE, not merged into a copy: groups hold the storage object
  // they passed in and read writes back off that same reference.
  const storage = opts.storage || {};
  if (!('td_gear_pack_strategy' in storage)) storage['td_gear_pack_strategy'] = 'recommended';
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      createElement() { return { id: '', textContent: '', appendChild() {}, setAttribute() {} }; },
      getElementById() { return null; },
      querySelector() { return null; },
      head: { appendChild() {} },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  return { sandbox: sb, storage: storage };
}

const CLOSET = [
  { name: 'Tent', category: 'Shelter', weight: 1800 },
  { name: 'Quilt', category: 'Sleep', weight: 800 },
  { name: 'Stove + Pot', category: 'Cook', weight: 320 },
  { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
];

/** The panel-head badge's pair, read out of the rendered markup. */
function badgeOf(html) {
  const m = /data-bind="at-insp-gear-category-badge">([^<]*)</.exec(html);
  return m ? m[1] : null;
}
/** The overall percentage, read out of the rendered markup. */
function overallOf(html) {
  const m = /at-insp-cat-overall-val">([^<]*)</.exec(html);
  return m ? m[1] : null;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearCategoryFullWidget.mjs: one seam + the checklist universe', (t) => {
    t.assert(/import \{[^}]*_checklistPresentSet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the checklist membership helpers');
    t.assert(/import \{[^}]*gearPackChecklistProgress[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical pair');
    t.assert(/_packedKeyHas\(packedKeys, name\)/.test(mjsSrc),
      'asks packed state through the canonical normalized index');
    t.assert(!/packed\[name\] === true/.test(mjsSrc),
      'the raw packed-name lookup is gone');
  });

  await tester.group('row ORDER and category keys are the Gear Pack\'s own (one rule)', (t) => {
    // The compact Category Distribution card had this same duplication, and so
    // did this panel: a private `tx.resolveCategory` + a private
    // `ord.indexOf` sort. Because 'Backpack 🎒' is not a taxonomy member it fell
    // into the unknown tail and the pack's own LEADING category sorted LAST,
    // while `tx.color` (no Backpack entry) painted it the same grey as Other.
    // Both now consume the pack's seams, so panel + compact card + pack agree.
    const codeOnly = mjsSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    t.assert(/_catOrder\(\)/.test(codeOnly) && /_catColor/.test(codeOnly) && /_catOfItem/.test(codeOnly),
      'the panel consumes the pack\'s canonical category seams');
    t.assert(/ord\.indexOf/.test(codeOnly) === false,
      'the private ord.indexOf sort is gone (no second ordering rule)');
    t.assert(/function _catOfItem/.test(codeOnly) === false,
      'the panel does NOT re-implement _catOfItem locally');

    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Clothing 1', category: 'Clothing', weight: 100 },
          { name: 'Other 1', category: 'Other', weight: 100 },
          { name: 'Shelter 1', category: 'Shelter', weight: 100 },
          { name: 'Essentials 1', category: 'Essentials', weight: 100 },
          { name: 'Kestrel 28', category: 'Backpack 🎒', weight: 100 },
        ]),
        'td_gear_checklist': JSON.stringify({
          'Clothing 1': false, 'Other 1': false, 'Shelter 1': false,
          'Essentials 1': false, 'Kestrel 28': false,
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = String(slot._innerHTML);

    const order = (html.match(/data-cat="([^"]*)"/g) || [])
      .map((m) => m.replace(/data-cat="/, '').replace(/"$/, '').replace(/&amp;/g, '&'));
    t.assert(order[0] === 'Backpack',
      'Backpack LEADS the panel, as it leads the pack (got "' + order[0] + '" of ' + order.join(' > ') + ')');
    t.assert(order.join(' > ') === 'Backpack > Clothing > Shelter > Essentials > Other',
      'the full row order matches the pack\'s canonical _catOrder (got: ' + order.join(' > ') + ')');
    t.assert(html.indexOf('data-cat="Backpack 🎒"') === -1,
      'no raw "Backpack 🎒" key survives (the pack\'s key is "Backpack")');
  });

  await tester.group('rows: the checklist universe, not the closet', (t) => {
    // No plan cache (the Active Trip) + a 4-row closet with ONE checklist row.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        'td_gear_checklist': JSON.stringify({ 'Stove + Pot': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('No gear data') === -1,
      'a closet-only plan cache no longer renders the empty state');
    t.assert(html.indexOf('data-cat="Cook &amp; Hydration"') !== -1,
      'the checklist row\'s category is listed under its canonical key '
      + '("Cook" resolves to Cook & Hydration, as it does in the pack)');
    t.assert(html.indexOf('data-cat="Shelter"') !== -1 && html.indexOf('data-cat="Sleep"') !== -1
      && html.indexOf('data-cat="Clothing"') !== -1,
      'closet rows are trip items, so their categories are listed too');
    t.assert(badgeOf(html) === '0/4',
      'the badge states the same 4-row list the panel lists (got ' + badgeOf(html) + ')');
    t.assert(overallOf(html) === '0%', 'the overall bar states the same pair (0%)');
  });

  await tester.group('pair: the badge states the SEAM, not this panel\'s list', (t) => {
    // A distinct stub pair proves the badge/percentage cannot come from the
    // rows below them (which hold one entry).
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        'td_gear_checklist': JSON.stringify({ 'Stove + Pot': true }),
      },
    });
    sb.sandbox.gearPackChecklistProgress = function () { return { packed: 5, total: 12, pct: 42 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = slot._innerHTML;
    t.assert(badgeOf(html) === '5/12',
      'the badge states the canonical pair (got ' + badgeOf(html) + ')');
    t.assert(overallOf(html) === '42%',
      'the overall bar states the canonical percentage (got ' + overallOf(html) + ')');
  });

  await tester.group('empty checklist over a closet: real rows, no vacant pair', (t) => {
    // A closet is not a checklist, but it IS the trip's gear list now, so a
    // closet with nothing ticked is 4 real unpacked rows — never a vacant
    // 0/0 and never "no gear data". The `--/--` placeholder is reserved for a
    // trip with no gear at all (pinned in the next group).
    const sb = buildSandbox({ storage: { 'td_gear_closet': JSON.stringify(CLOSET) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('No items in your checklist yet') === -1,
      'a closet is the trip list, so the "nothing in the checklist" copy stays off');
    t.assert(html.indexOf('No gear data') === -1,
      'and it does not claim there is no gear at all');
    t.assert(badgeOf(html) === '0/4',
      'the badge states the 4 real unpacked rows (got ' + badgeOf(html) + ')');
  });

  await tester.group('a trip with NO gear at all states no fraction', (t) => {
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = slot._innerHTML;
    t.assert(badgeOf(html) === '--/--',
      'an empty trip keeps the placeholder (got ' + badgeOf(html) + ')');
    t.assert(html.indexOf('>0%<') === -1, 'and no 0% overall bar claim');
  });

  await tester.group('packed-name twin: the normalized index decides (audit O4)', (t) => {
    // The checklist key carries an emoji; the closet row does not. Both the
    // card and this panel must read the row as packed.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryFull(slot);
    const html = slot._innerHTML;
    t.assert(badgeOf(html) === '1/1',
      'the emoji twin counts as packed (got ' + badgeOf(html) + ')');
    t.assert(/at-insp-cat-cb on/.test(html),
      'and its row renders ticked');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
