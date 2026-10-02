/**
 * GearCategoryWidget.tests.js — V2 Category Distribution side card tests.
 *
 * Coverage:
 *   1. Static source check (imports the canonical ghost reader from
 *      GearPackCore, window attach, registry register).
 *   2. Regression: _getPacked exists — mount previously threw a
 *      ReferenceError (calling an undefined _getPacked), which
 *      atMountGearSideWidgets swallowed and left the side card blank.
 *   3. Mount renders the mockup v2 anatomy: multi-segment bar + dot / name /
 *      count / weight / pct list rows (and keeps data-gc-cat for the pack's
 *      bidirectional highlight).
 *   4. Nothing packed → the card warns in amber (sync with the confirm CTA
 *      warn-empty).
 *   5. Ghost-packed items are injected into the distribution (a ghost-only
 *      pack shows its categories + warns instead of "No gear data").
 *   6. No-crash mount with no storage / no gear data (empty state).
 *
 * Run:    node src/views/widgets/GearCategoryWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearCategoryWidget.mjs'), 'utf8');
// GearPackCore.mjs is the canonical ghost-map reader (single source of truth
// shared with the Gear Pack widget + Weight Breakdown card); the sandbox
// injects the stripped source so the widget's import resolves in tests.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// GearTaxonomy.mjs is the canonical category enum + ORDER. The category seams
// this card now shares with the pack (_catOrder / _catKey / _catColor /
// _catLabel) all read it through the `window.GearTaxonomy` bridge, so the
// sandbox MUST install it — without it every seam degrades to a raw-label
// pass-through and the ORDER assertions would measure nothing (AGENTS §8:
// install the module, not just the reader).
const taxonomySrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'GearTaxonomy.mjs'), 'utf8');
// GearKit.mjs is the gear ENGINE, and since the private `TYPICAL_LAYER_WEIGHTS`
// was deleted from GearPackCore it is the ONLY owner of a weight estimate
// (`estimatedWeight`: the catalog's own grams, then the layer's typical). This
// sandbox therefore has to install the real module — a stub or an absent
// bridge makes every packed row 0 g and the whole distribution collapses, which
// is the defect the estimate-ownership migration exists to prevent. Loading the
// real engine is also what makes the numbers below the production ones.
const gearKitSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'GearKit.mjs'), 'utf8');
// js/card-toggle.mjs owns the ONE collapsible-card switch (markup + wiring).
// The sandbox loads the real module rather than a stub, so this card's
// toggle is measured through the same code path as the Weight card's.
const cardToggleSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');

// The slot is a stub, but a stub that is GOOD ENOUGH for the shared card
// toggle to wire itself: `_toggleHandlers` counts how many times the real
// `wireCardToggle` bound a click on a fresh mount, which is how the suite can
// prove the card is re-wired on EVERY render. The card is rebuilt from
// innerHTML on every gear change, so a once-only wiring springs open — and a
// textual `wireCardToggle(slotEl` assertion cannot tell the two apart.
function buildMockSlot() {
  const mkEl = (cls) => ({
    className: cls,
    style: {},
    textContent: '',
    children: [],
    matches(sel) {
      return String(sel).split(',').some((p) => cls.indexOf(p.trim().replace(/^\./, '')) !== -1);
    },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, querySelector() { return null; },
  });
  const slot = {
    _innerHTML: '',
    _toggleHandlers: 0,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      if (sel !== '.gc-card') return null;
      const btn = {
        textContent: '', _attrs: {}, _handlers: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(evt, fn) {
          this._handlers[evt] = fn;
          if (evt === 'click') slot._toggleHandlers++;
        },
      };
      return { children: [mkEl('gc-head'), mkEl('gc-segbar'), mkEl('gc-dist-list')],
        querySelector: (s) => (s === '.br-card-toggle' ? btn : null) };
    },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const lastApiResult = opts.lastApiResult || null;
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    lastApiResult: lastApiResult,
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      createElement() { return { id: '', textContent: '', appendChild() {} }; },
      getElementById() { return null; },
      querySelector() { return null; },
      head: { appendChild() {} },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // Inject the canonical GearPackCore source before the widget so the
  // widget's `import { _getGhostPacked }` resolves in the sandbox.
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (e) { /* taxonomy is best-effort in tests */ }
  try { vm.runInContext(stripEsm(gearKitSrc), sb); } catch (e) { /* gear engine is best-effort in tests */ }
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort in tests */ }
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* toggle owner, best-effort */ }
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearCategoryWidget.mjs: static source check', (t) => {
    t.assert(/import \{[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical ghost reader from /js/widgets/GearPackCore.mjs');
    t.assert(/window\.mountGearCategoryWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearCategoryWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearCategory'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(coreSrc),
      'the canonical ghost-packed map reader (td_gear_packed_missing) lives in GearPackCore');
    t.assert(mjsSrc.indexOf('function _getGhostPacked') === -1,
      'the ghost reader is NOT duplicated in the widget (single source of truth)');
    // Mockup v2 anatomy (user request: match the sidebar mockup): multi-seg
    // bar + dot/name/count/wt/pct rows, keeping data-gc-cat + gc-row-highlight
    // for the pack's bidirectional highlight.
    t.assert(/gc-segbar/.test(mjsSrc), 'renders the multi-segment color bar');
    t.assert(/gc-dist-item/.test(mjsSrc), 'renders the distribution list rows');
    t.assert(/data-gc-cat=/.test(mjsSrc), 'rows keep data-gc-cat (pack highlight seam)');
    t.assert(/gc-row-highlight/.test(mjsSrc), 'keeps the gc-row-highlight class (pack highlight seam)');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gc-dist-item:hover/.test(mjsSrc) && /\.gc-card:hover/.test(mjsSrc),
      'rows and card are reactive to hover');
    t.assert(/--gc-c/.test(mjsSrc), 'rows carry their own --gc-c hue for hover effects');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
  });

  await tester.group('regression: _getPacked exists so mount does not throw (blank-card fix)', (t) => {
    t.assert(/function _getPacked\(/.test(mjsSrc),
      '_getPacked helper is defined (mount previously threw ReferenceError)');
    t.assert(/td_gear_checklist/.test(mjsSrc),
      '_getPacked reads the canonical checklist key');
    // The mount must not throw with real-ish gear + checklist data.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }) },
    });
    let threw = false;
    try {
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
    } catch (err) {
      threw = true;
      t.assert(false, 'mount threw: ' + err.message);
    }
    t.assert(!threw, 'mount completes without throwing');
  });

  await tester.group('row ORDER and category keys are the Gear Pack\'s own (one rule)', (t) => {
    // User report: "the order of categories is not the same as the order we
    // got in the gear pack". The card used to re-derive both the key and the
    // rank from a private `tx.resolveCategory` + `ord.indexOf` sort. That made
    // TWO divergences, both visible in one row:
    //   1. ORDER — `Backpack 🎒` is not a taxonomy member, so it fell through
    //      to the "unknown → 99" tail and the pack's own LEADING category
    //      sorted LAST (Backpack and Other both painted the same grey).
    //   2. KEY — the raw 'Backpack 🎒' key never equalled the pack group's
    //      `data-gp-cat="Backpack"`, so the row-to-group click only resolved
    //      through the fuzzy `^=` fallback.
    // Both are fixed by consuming the pack's own seams (_catOfItem /
    // _catOrder / _catKey / _catColor), so agreement is by construction.
    t.assert(/_catOfItem/.test(mjsSrc) && /_catOrder\(\)/.test(mjsSrc) && /_catColor/.test(mjsSrc),
      'the card consumes the pack\'s canonical category seams');
    // Strip comments first: the file DOCUMENTS the old sort by name, and a
    // static check that matches its own prose proves nothing.
    const codeOnly = mjsSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    t.assert(/ord\.indexOf/.test(codeOnly) === false,
      'the private ord.indexOf sort is gone (no second ordering rule)');
    t.assert(/function _catOfItem/.test(codeOnly) === false,
      'the card does NOT re-implement _catOfItem locally');

    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Clothing 1', category: 'Clothing', weight: 100 },
          { name: 'Other 1', category: 'Other', weight: 100 },
          { name: 'Shelter 1', category: 'Shelter', weight: 100 },
          { name: 'Essentials 1', category: 'Essentials', weight: 100 },
          { name: 'Cook 1', category: 'Cook', weight: 100 },
          { name: 'Kestrel 28', category: 'Backpack 🎒', weight: 100 },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({
        'Clothing 1': true, 'Other 1': true, 'Shelter 1': true,
        'Essentials 1': true, 'Cook 1': true, 'Kestrel 28': true,
      }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = String(slot._innerHTML);

    // The row order, read back off the rendered data-gc-cat attributes.
    const order = (html.match(/data-gc-cat="([^"]*)"/g) || [])
      .map((m) => m.replace(/data-gc-cat="/, '').replace(/"$/, '').replace(/&amp;/g, '&'));
    t.assert(order.length === 6, 'every category renders a row (got ' + order.length + ')');
    t.assert(order[0] === 'Backpack',
      'Backpack LEADS the card, as it leads the pack (got "' + order[0] + '" of ' + order.join(' > ') + ')');
    t.assert(order.join(' > ') === 'Backpack > Clothing > Shelter > Cook & Hydration > Essentials > Other',
      'the full row order matches the pack\'s canonical _catOrder (got: ' + order.join(' > ') + ')');
    t.assert(order.indexOf('Backpack') < order.indexOf('Other'),
      'Backpack no longer sorts into the unknown tail behind Other');

    // The key is the pack's group key, so the highlight seam matches exactly.
    t.assert(html.indexOf('data-gc-cat="Backpack"') !== -1 && html.indexOf('data-gc-cat="Backpack 🎒"') === -1,
      'the Backpack row carries the pack\'s own key (data-gc-cat="Backpack")');
    t.assert(/<span class="gcd-name">Backpack<\/span>/.test(html),
      'the row is labelled "Backpack" — the same word the pack\'s group header uses');

    // And it no longer collides with Other in the bar.
    const bpColor = (html.match(/data-gc-cat="Backpack" style="--gc-c:([^;"]*)/) || [])[1];
    const otherColor = (html.match(/data-gc-cat="Other" style="--gc-c:([^;"]*)/) || [])[1];
    t.assert(bpColor === '#2dd4bf' && otherColor !== bpColor,
      'Backpack paints the pack\'s teal (#2dd4bf) instead of Other\'s neutral grey');
  });

  await tester.group('mount renders the mockup v2 anatomy (seg bar + dot/name/count/wt/pct rows)', (t) => {
    // Anatomy AND arithmetic, on a pack of two. The closet behind it holds
    // four rows; only the two ticked ones are distributed, and every figure
    // on the card is a packed figure.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Quilt', category: 'Sleep', weight: 580, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Category Distribution') !== -1, 'renders the card title');
    t.assert(html.indexOf('gc-card') !== -1, 'renders the gc-card wrapper');
    t.assert(html.indexOf('gc-segbar') !== -1, 'renders the multi-segment bar');
    t.assert(html.indexOf('Shelter') !== -1 && html.indexOf('Clothing') !== -1,
      'renders the packed categories\' rows');
    // Total weight = 1200 (Tent) + 450 (Puffy) = 1650 — the Quilt and the Stove
    // are unpacked, so they are not in the bar. The card resolves categories
    // through the SAME seam the pack canvas groups by, so the Tent files under
    // Shelter (its sleep→shelter reclassification) exactly where the pack puts
    // it. The two used to merge into one "Sleep 1780g / 2 items" row that
    // matched neither the pack's groups nor its order.
    t.assert(html.indexOf('>2 items</span>') !== -1, 'head total reads "2 items" (the packed pair)');
    t.assert(html.indexOf('data-gc-cat="Shelter"') !== -1 && html.indexOf('1,200g') !== -1,
      'the Tent files under Shelter (1,200g), exactly where the pack groups it');
    t.assert(html.indexOf('data-gc-cat="Clothing"') !== -1 && html.indexOf('450g') !== -1,
      'Clothing row shows 450g');
    t.assert(html.indexOf('580g') === -1 && html.indexOf('300g') === -1,
      'the unpacked Quilt and Stove weigh nothing toward the bar');
    t.assert((html.match(/class="gc-dist-item"/g) || []).length === 2, 'two rows, not four');
    t.assert((html.match(/<span class="gcd-count">1<\/span>/g) || []).length === 2,
      'each packed row counts 1');
    t.assert(html.indexOf('width:73%') !== -1, 'Shelter slice = 73% of the PACKED weight (1200/1650)');
    t.assert(html.indexOf('width:27%') !== -1, 'Clothing slice = 27% (450/1650)');
  });



  await tester.group('nothing packed is the EMPTY state, not an amber wash over a closet', (t) => {
    // This group used to pin the opposite: gear present, nothing packed → the
    // card carried gc-warn and every row got the amber treatment, "the SAME
    // condition as the Gear Pack's confirm CTA". That pairing only made sense
    // while the card listed the whole closet — the amber was flagging "you
    // have packed nothing, yet here is your entire catalogue". With the closet
    // gone there is nothing left to warn about, only nothing to show, and the
    // user saw the catalogue report itself as a 67-item warning.
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Stove', category: 'Cook', weight: 300, weightType: 'carry' },
        ],
      },
      storage: {}, // nothing packed
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
// With nothing packed the card states the EMPTY state and renders NO total
    // chip. It used to print a "0 items" total; the empty state replaced it,
    // because "0 items" beside an empty list is a count of nothing and the
    // words below say the real thing. These assertions pin the ABSENCE of the
    // chip, which is the part that can regress back.
    t.assert(html.indexOf('gc-total') === -1,
      'the closet is not the subject: nothing packed states the empty list, with no total chip');
    t.assert(html.indexOf('No items in your checklist yet') !== -1,
      'the empty list is stated in those words');
    t.assert(html.indexOf('gc-warn') === -1, 'nothing packed is the EMPTY state, not a warning');
    t.assert((html.match(/class="gc-dist-item"/g) || []).length === 0, 'no distribution rows');

    // The packed counterpart drops the empty state.
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('No items in your checklist yet') === -1
      && (slot2._innerHTML.match(/class="gc-dist-item"/g) || []).length === 1,
      'a packed item → one row, no empty state');
  });



  await tester.group('ghost-packed items ARE packed rows, so a ghost-only pack is a real pack', (t) => {
    // Audit catch, then the narrowing: the card ignored td_gear_packed_missing,
    // so a pack made entirely of NOT-IN-CLOSET ghosts rendered "No gear data"
    // while the Weight Breakdown card right below it warned correctly. Ghosts
    // inject as _ghost rows carrying their pack category — and since the card
    // now counts only PACKED rows, they are the load-bearing case: a ghost is
    // packed by definition, so dropping them empties the very card that was
    // built to describe the pack.
    const sb = buildSandbox({
      // No totalList / GearRepository / closet — a ghost-only pack.
      storage: {
        'td_gear_packed_missing': JSON.stringify({
          'Winter Gas Mix': { cat: 'Cook & Hydration', wt: 230 },
          'Down Parka': { cat: 'Clothing 🧥', wt: 450 },
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('No gear data') === -1, 'ghost-only pack is not the empty state');
    t.assert(html.indexOf('>2 items</span>') !== -1, 'both ghosts are packed rows');
    t.assert(html.indexOf('Cook &amp; Hydration') !== -1, 'ghost lands in its pack category (Cook & Hydration)');
    t.assert(html.indexOf('Clothing') !== -1, 'ghost lands in its pack category (Clothing)');

    // Ghost backed by a REAL row is deduped (not double-counted): 450g shows
    // exactly once, and the Clothing row keeps count 1.
    const sb2 = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Down Parka', category: 'Clothing 🧥', weight: 450, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('>1 item<') !== -1, 'the real row and its ghost are one packed row');
    t.assert(html2.indexOf('450g') !== -1, 'real ghost row shows its weight');
    t.assert(html2.indexOf('900g') === -1 && html2.indexOf('1,350g') === -1,
      'ghost matching a real row is not double-counted (no summed weight)');
  });



  await tester.group('mount is a no-crash empty state without gear data', (t) => {
    const sb = buildSandbox();
    let threw = false;
    try {
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
      t.assert(slot._innerHTML.indexOf('No gear data') !== -1, 'renders the empty state');
    } catch (err) {
      threw = true;
      t.assert(false, 'mount threw on empty data: ' + err.message);
    }
    t.assert(!threw, 'mount completes without throwing on empty data');
  });

  await tester.group('a MANUAL pack is the CHECKLIST, not the closet', (t) => {
    // Manual is where the closet leak was first reported ("it is showing me
    // the gear closet counters and categories. we can only take into account
    // the items added manually to the gear checklist"). The card has since
    // been narrowed further, to the PACKED rows of that list, in BOTH modes —
    // this group keeps the manual half honest.
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
      { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      { name: 'Map + Compass', category: 'Essentials', weight: 120 },
      { name: 'Hiking Boots', category: 'Footwear', weight: 800 },
      { name: 'Daypack 30', category: 'Backpack', weight: 700 },
    ];
    function cardFor(storage) {
      const sb = buildSandbox({ storage: storage });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
      return slot._innerHTML;
    }
    const total = (html) => (html.match(/<span class="gc-total">([^<]*)</) || [])[1];
    const base = { 'td_gear_closet': JSON.stringify(closet) };

    const one = cardFor(Object.assign({}, base, {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true }),
    }));
    t.assert(total(one) === '1 item', 'head total = the one PACKED item (got: ' + total(one) + ')');
    t.assert(one.indexOf('Clothing') !== -1, "the packed item's own category is distributed");
    t.assert(one.indexOf('Shelter') === -1 && one.indexOf('Footwear') === -1
      && one.indexOf('Backpack') === -1 && one.indexOf('Cook &amp; Hydration') === -1,
      'and NO closet-only category appears beside it');
    t.assert((one.match(/class="gc-dist-item"/g) || []).length === 1, 'exactly one distribution row');

    // An added-but-UNTICKED row is on the list, not in the pack, so it is
    // not distributed — the narrowing from "added" to "packed".
    const added = cardFor(Object.assign({}, base, {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true, 'Map + Compass': false }),
    }));
    t.assert(total(added) === '1 item',
      'an added-but-unticked row is not distributed (got: ' + total(added) + ')');
    t.assert(added.indexOf('Essentials') === -1, 'and neither is its category');

    const none = cardFor(Object.assign({}, base, {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({}),
    }));
// With nothing packed the card states the EMPTY state and renders NO total
    // chip. It used to print a "0 items" total; the empty state replaced it,
    // because "0 items" beside an empty list is a count of nothing and the
    // words below say the real thing. These assertions pin the ABSENCE of the
    // chip, which is the part that can regress back.
    t.assert(none.indexOf('gc-total') === -1,
      'an empty manual checklist states the empty list, with no total chip reading 0 of 6');
    t.assert(none.indexOf('No items in your checklist yet') !== -1,
      'and states the empty list in those words — not "No gear data", because the gear exists, it just is not on this trip');
    t.assert((none.match(/class="gc-dist-item"/g) || []).length === 0, 'no distribution rows at all');

    // A GHOST is a checklist row with no closet twin — the user added it (or
    // ticked a NOT-IN-CLOSET recommendation) and it is a row they can SEE in
    // the pack. Requiring a closet row to vouch for it would delete a manual
    // item from the distribution, and a ghost-only pack would fall back to
    // "No gear data" exactly as it did before ghosts were ever injected.
    const ghost = cardFor(Object.assign({}, base, {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true }),
      'td_gear_packed_missing': JSON.stringify({ 'Winter Gas Mix': { cat: 'Cook & Hydration', wt: 230 } }),
    }));
    t.assert(total(ghost) === '2 items', 'a ghost row counts as packed (got: ' + total(ghost) + ')');
    t.assert(ghost.indexOf('Cook &amp; Hydration') !== -1, 'and is distributed in its own category');
    t.assert(ghost.indexOf('>230g</span>') !== -1, 'with its own weight');
  });



  await tester.group('the card describes the PACKED CHECKLIST, read from the one shared seam', (t) => {
    // This card used to describe the checklist UNIVERSE (presence ∪ plan ∪
    // ghosts), which in an auto pack IS the whole closet, because a plan row
    // is backed by a closet twin. So the Active Trip card answered a question
    // nobody asked: a 67-item head total spread across all eight categories,
    // every row amber-washed, on a trip whose checklist was empty (user:
    // "this should be based on the gear checklist, not in the gear closet
    // total catalog. and only on the 'packed' elements").
    //
    // A distribution is a statement about what is going ON THIS TRIP, so
    // presence in a catalogue is not a qualifying event; a ticked row is.
    // The membership test is the pack's own seam, so this card and the pack
    // cannot disagree about which rows are packed.
    const packedOnly = (closet, checklist, extra) => {
      const sb = buildSandbox({ storage: Object.assign({
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': JSON.stringify(checklist),
      }, extra || {}) });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearCategoryWidget(slot);
      return String(slot._innerHTML);
    };
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
      { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      { name: 'Map + Compass', category: 'Essentials', weight: 120 },
    ];
    const total = (html) => (html.match(/<span class="gc-total">([^<]*)</) || [])[1];

    // The reported case: a full closet, ONE ticked row.
    const one = packedOnly(closet, { 'Sun Hoody': true });
    t.assert(total(one) === '1 item',
      'head total is the PACKED count — 1, not the 4-row closet (got: ' + total(one) + ')');
    t.assert(one.indexOf('Clothing') !== -1, 'the packed row is distributed, in its own category');
    t.assert(one.indexOf('Shelter') === -1 && one.indexOf('Cook &amp; Hydration') === -1
      && one.indexOf('Essentials') === -1,
      'no closet-only category appears beside it');
    t.assert((one.match(/class="gc-dist-item"/g) || []).length === 1, 'exactly one distribution row');

    // An ADDED-BUT-UNTICKED row is on the list but not packed: it is not
    // distributed either, which is the whole point of "only the packed".
    const unticked = packedOnly(closet, { 'Sun Hoody': true, 'Map + Compass': false });
    t.assert(total(unticked) === '1 item',
      'an added-but-unticked row is NOT distributed (got: ' + total(unticked) + ')');
    t.assert(unticked.indexOf('Essentials') === -1, 'and neither is its category');

    // Nothing ticked, a full closet behind it: the empty list says so, in
    // the words that name the list — NOT "No gear data" (the gear exists, it
    // is just not going on this trip) and NOT a 4-item closet dump.
    const none = packedOnly(closet, {});
// With nothing packed the card states the EMPTY state and renders NO total
    // chip. It used to print a "0 items" total; the empty state replaced it,
    // because "0 items" beside an empty list is a count of nothing and the
    // words below say the real thing. These assertions pin the ABSENCE of the
    // chip, which is the part that can regress back.
    t.assert(none.indexOf('gc-total') === -1,
      'an empty checklist states the empty list, with no total chip reading 0 of 4');
    t.assert(none.indexOf('No items in your checklist yet') !== -1,
      'and states the empty list in those words — not "No gear data"');
    t.assert((none.match(/class="gc-dist-item"/g) || []).length === 0, 'no distribution rows at all');
    t.assert(none.indexOf('gc-warn') === -1,
      'nothing packed is the EMPTY state, not a warning over a closet dump');

    // Every ROW'S count and weight share is now a packed figure — this is the
    // arithmetic the card got wrong: gcd-count used to be the closet\'s count
    // and the bar the closet\'s weights, so 31 Clothing items beside a 31-item
    // closet while a single rain shell went on the trip.
    const mixed = packedOnly([
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Tent', category: 'Shelter', weight: 1200 },
      { name: 'Quilt', category: 'Sleep', weight: 580 },
      { name: 'Stove', category: 'Cook', weight: 300 },
    ], { 'Rain Shell': true, 'Puffy Jacket': true, 'Tent': true });
    t.assert(total(mixed) === '3 items', 'three packed rows out of five (got: ' + total(mixed) + ')');
    t.assert(mixed.indexOf('Sleep') === -1 && mixed.indexOf('Cook &amp; Hydration') === -1,
      'the three unpacked rows\' categories are absent');
    t.assert(/<span class="gcd-count">2<\/span>/.test(mixed),
      'Clothing counts its 2 PACKED rows (320g + 450g), not 2 closet rows of 5');
    t.assert(mixed.indexOf('770g') !== -1, 'Clothing weighs its packed rows only (770g)');
    t.assert(mixed.indexOf('1,200g') !== -1, 'Shelter is the one packed shelter row (1,200g)');
    t.assert(mixed.indexOf('580g') === -1 && mixed.indexOf('300g') === -1,
      'the unpacked Quilt and Stove weigh nothing toward the bar');
    // 1200 / 1970 = 61%, 770 / 1970 = 39% — the bar IS the packed share.
    t.assert(mixed.indexOf('width:61%') !== -1, 'Shelter slice = 61% of the PACKED weight (1200/1970)');
    t.assert(mixed.indexOf('width:39%') !== -1, 'Clothing slice = 39% (770/1970)');

    // A GHOST is a packed checklist row with no closet twin, so it counts on
    // the same terms — and a ghost-only pack is a real pack, not an empty one.
    const ghostOnly = packedOnly([], {}, {
      'td_gear_packed_missing': JSON.stringify({
        'Winter Gas Mix': { cat: 'Cook & Hydration', wt: 230 },
        'Down Parka': { cat: 'Clothing 🧥', wt: 450 },
      }),
    });
    t.assert(ghostOnly.indexOf('No gear data') === -1, 'a ghost-only pack is not the empty state');
    t.assert(total(ghostOnly) === '2 items', 'both ghosts count as packed rows (got: ' + total(ghostOnly) + ')');
    t.assert(ghostOnly.indexOf('Cook &amp; Hydration') !== -1 && ghostOnly.indexOf('Clothing') !== -1,
      'each ghost lands in its own pack category');

    // The mode must not change the answer: the same closet reads the same in
    // manual and recommended, because neither mode touches what "packed" means.
    const rec = packedOnly(closet, { 'Sun Hoody': true }, { 'td_gear_pack_strategy': 'recommended' });
    t.assert(total(rec) === '1 item',
      'recommended is NOT the closet any more (got: ' + total(rec) + ')');
    const man = packedOnly(closet, { 'Sun Hoody': true }, { 'td_gear_pack_strategy': 'manual' });
    t.assert(total(man) === '1 item', 'manual agrees (got: ' + total(man) + ')');

    // Static: the filter goes through the canonical packed-membership helpers.
    t.assert(/import \{[^}]*_packedKeySet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _packedKeySet from GearPackCore');
    t.assert(/import \{[^}]*_packedKeyHas[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _packedKeyHas from GearPackCore');
    t.assert(/_packedNameSet/.test(mjsSrc),
      'mount scopes the distribution through the packed-name helper');
    t.assert(!/gearPackChecklistUniverseSet/.test(mjsSrc),
      'the closet-universe seam is gone — it is what made this card a catalogue');
  });

// ── The card collapses through the ONE canonical toggle (user request) ──
  // The Category Distribution card is a fixed eight-row wall that never
  // shrank; it now carries the same ▾/▸ switch as the Weight card beside it.
  // The contract is deliberately NOT re-implemented here: the markup and the
  // wiring both come from js/card-toggle.mjs, because that is the only owner
  // (AGENTS.md §8 — one toggle, one rule set, and do not add a third copy).
  await tester.group('collapsible through the canonical card toggle', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
          { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450, weightType: 'worn' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Puffy Jacket': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('class="br-card-toggle"') !== -1,
      'the category card carries the CANONICAL .br-card-toggle, not a second pattern');
    t.assert(/import \{[^}]*cardToggleButtonHtml[^}]*wireCardToggle[^}]*\} from '\/js\/card-toggle\.mjs'/.test(mjsSrc),
      'both the markup and the wiring come from the shared owner (js/card-toggle.mjs)');
    t.assert(!/function _wireGcCardToggle|_wireBrCardToggle/.test(mjsSrc),
      'no local copy of the collapse logic is re-introduced in this panel');
    // Sits INSIDE the head, before the body it collapses — otherwise the
    // button would be hidden by its own click.
    t.assert(html.indexOf('class="br-card-toggle"') > html.indexOf('class="gc-head"')
      && html.indexOf('class="br-card-toggle"') < html.indexOf('class="gc-segbar"'),
      'the toggle sits INSIDE the head, before the bar + rows it collapses');
    const label = /br-card-toggle[^>]*aria-label="([^"]*)"/.exec(html);
    t.assert(!!label && label[1].length > 0 && label[1] !== 'undefined',
      'the toggle has a non-empty accessible name naming THIS card (got: '
      + JSON.stringify(label && label[1]) + ')');
    // A raw key is what an i18n lookup that found nothing returns, and it is
    // non-empty — so "non-empty" alone would have accepted 'widget.…toggleAria'.
    t.assert(!!label && !/^widget\./.test(label[1]),
      'the accessible name is real copy, not an unresolved i18n key (got: '
      + JSON.stringify(label && label[1]) + ')');
    t.assert(/key: 'td_gc_category_card_expanded'/.test(mjsSrc) && /keep: '\.gc-head'/.test(mjsSrc),
      'its OWN storage key, and the head is the element spared while collapsed');
    // Wired on every BUILD, and the build is now the RARE path: the card is
    // patched in place when only the numbers moved (see the
    // 'no re-render on update' suite), and skipped entirely when nothing
    // moved. So the toggle is bound once per real rebuild — re-wiring a
    // surviving button would stack a second click listener and toggle twice
    // per click, which is a NEW bug the old assertion would have enshrined.
    t.assert(/wireCardToggle\(slotEl/.test(mjsSrc),
      'the wiring runs against the slot from the build path');
    t.assert(slot._toggleHandlers === 1,
      'the first build wires the toggle exactly once (got ' + slot._toggleHandlers + ')');
    // A second mount with the SAME data changes nothing about the card, so it
    // must not touch the toggle at all.
    sb.sandbox.window.mountGearCategoryWidget(slot);
    t.assert(slot._toggleHandlers === 1,
      'a SECOND mount with unchanged data does NOT re-wire — the surviving button '
      + 'would otherwise get a second listener (got ' + slot._toggleHandlers + ')');

    // Behavioural, through the REAL owner (the harness has no DOM, so the card
    // is hand-built the way the Weight card's own suite builds its).
    function gcFakeCard() {
      const btn = { textContent: '', _attrs: {}, _handlers: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(t2, fn) { this._handlers[t2] = fn; } };
      const mk = (cls) => ({
        classList: { contains: (c) => cls.indexOf(c) !== -1 },
        matches: (sel) => String(sel).split(',').some((p) => cls.indexOf(p.trim().replace(/^\./, '')) !== -1),
        style: {}
      });
      const children = [mk('gc-head'), mk('gc-segbar'), mk('gc-dist-list')];
      return { children: children, btn: btn, card: { children: children, querySelector: (s) => (s === '.br-card-toggle' ? btn : null) } };
    }
    // This harness's localStorage.setItem is a no-op, so persistence is
    // observed through a store spy rather than by changing the shared fixture.
    const store = {};
    sb.sandbox.window.localStorage = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; }
    };
    const f = gcFakeCard();
    t.assert(sb.sandbox.wireCardToggle(f.card, { card: f.card, key: 'td_gc_category_card_expanded', keep: '.gc-head' }) === true,
      'the shared owner wires this card');
    t.assert(f.btn.textContent === '▾' && f.btn.getAttribute('aria-expanded') === 'true',
      'a MISSING key means EXPANDED — a first visit never opens onto a collapsed card');
    f.btn._handlers.click({ stopPropagation() {} });
    t.assert(f.btn.textContent === '▸' && f.btn.getAttribute('aria-expanded') === 'false'
      && !f.children[0].style.display
      && f.children[1].style.display === 'none'
      && f.children[2].style.display === 'none',
      'collapsing hides the bar + the eight rows and KEEPS the head reachable');
    t.assert(store['td_gc_category_card_expanded'] === '0',
      'the collapsed card persists under its own key');
    const f2 = gcFakeCard();
    sb.sandbox.wireCardToggle(f2.card, { card: f2.card, key: 'td_gc_category_card_expanded', keep: '.gc-head' });
    t.assert(f2.btn.getAttribute('aria-expanded') === 'false' && f2.children[2].style.display === 'none',
      'a re-rendered card re-applies the stored collapsed state (numbers keep updating underneath)');
  });

  // Both locales, because an accessible name is the one string a screen-reader
  // user has and there is no visible label to fall back on.
  await tester.group('the toggle is translated (EN + ES)', (t) => {
    const dictSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/'widget\.gearCategory\.card\.toggleAria': 'Collapse or expand the category distribution'/.test(dictSrc),
      'EN owns the toggle\'s accessible name');
    t.assert(/'widget\.gearCategory\.card\.toggleTitle': 'Collapse\/Expand'/.test(dictSrc),
      'EN owns the toggle\'s tooltip');
    t.assert(/'widget\.gearCategory\.card\.toggleAria': 'Contraer o expandir la distribuci[oó]n por categor[ií]a'/.test(dictSrc),
      'ES owns the toggle\'s accessible name');
    t.assert(/'widget\.gearCategory\.card\.toggleTitle': 'Contraer\/Expandir'/.test(dictSrc),
      'ES owns the toggle\'s tooltip');
  });



  // A placeholder the user never added to their closet is still a packed
  // item, and the user is right to expect it counted like one — but the
  // quick-add writer recorded no weight for it, so total weight landed on 0 and
  // the WHOLE card degenerated: every share 0%, every row 0g, and the bar fell
  // into its neutral zero-weight placeholder (the reported card: Cook &
  // Hydration 3 / Essentials 4 / Other 1, all 0g 0%, one flat segment). A
  // distribution that cannot state a share is not a distribution.
  //
  // This asserts the READ, because that is what has to repair the rows already
  // on disk: no migration, the weight is resolved through the shared seam.
  await tester.group('a packed placeholder carries a real weight (not 0 g)', (t) => {
    const sb = buildSandbox({
      lastApiResult: { totalList: [] },
      storage: {
        // Deliberately weightless — the shape the quick-add path wrote.
        'td_gear_checklist': JSON.stringify({ 'Trail Stove': true, 'Water Filter': true, 'First Aid Kit': true }),
        'td_gear_packed_missing': JSON.stringify({
          'Trail Stove': { cat: 'Cook & Hydration', wt: 0 },
          'Water Filter': { cat: 'Cook & Hydration', wt: 0 },
          'First Aid Kit': { cat: 'Essentials', wt: 0 }
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;

    // Both ends are stripped explicitly: a capture that keeps a trailing tag
    // character compares as '0g<' and silently never equals '0g', which is
    // exactly the kind of assertion that passes on the bug it was written for.
    const weights = (html.match(/class="gcd-wt">[^<]*</g) || [])
      .map(function (m) {
        return String(m).replace(/^class="gcd-wt">/, '').replace(/<\s*$/, '').trim();
      });
    t.assert(weights.length === 2, 'both categories render a row (got ' + JSON.stringify(weights) + ')');
    t.assert(weights.every(function (w) { return w !== '0g'; }),
      'no packed placeholder renders at 0 g (got ' + JSON.stringify(weights) + ')');
    t.assert(/class="gc-seg" style="width:\d+%;background:(?!rgba\()/.test(html),
      'the bar paints a real category segment, not the neutral zero-weight placeholder');
    const pcts = (html.match(/class="gcd-pct">([^<]*)</g) || [])
      .map(function (m) { return parseInt(m.replace(/.*>(\d+)%.*/, '$1'), 10); });
    t.assert(pcts.length > 0 && pcts.some(function (p) { return p > 0; }),
      'at least one category states a non-zero share (got ' + JSON.stringify(pcts) + ')');

    // A placeholder whose stored weight IS present still wins: the seam is a
    // fallback, not an override of a real recorded number.
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [] },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('450g') !== -1,
      'a recorded weight is preserved, not re-derived from the name');
  });

  // THE GAP THIS SUITE HAD. `_ghostWeight` fixed PLACEHOLDER rows, so a ghost
  // test went green while the rows the user actually packs — owned closet items,
  // whose `weight` is 0 until someone types one — still read
  // `Number(item.weight) || 0`. Reported card: 9 packed rows across four
  // categories, every one `0g 0%`, one flat neutral segment. The card's total IS
  // the denominator, so one class of weightless rows erases the distribution.
  await tester.group('an OWNED row with no recorded weight still counts', (t) => {
    const sb = buildSandbox({
      // A real closet the user has never weighed: no `weight` field anywhere.
      lastApiResult: {
        totalList: [
          { name: 'Down Parka', category: 'Clothing' },
          { name: 'Trail Stove', category: 'Cook & Hydration' },
          { name: 'Water Filter', category: 'Cook & Hydration' },
          { name: 'First Aid Kit', category: 'Essentials' }
        ]
      },
      storage: {
        'td_gear_checklist': JSON.stringify({
          'Down Parka': true, 'Trail Stove': true, 'Water Filter': true, 'First Aid Kit': true
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;

    const weights = (html.match(/class="gcd-wt">[^<]*</g) || [])
      .map(function (m) {
        return String(m).replace(/^class="gcd-wt">/, '').replace(/<\s*$/, '').trim();
      });
    t.assert(weights.length === 3, 'three categories render (got ' + JSON.stringify(weights) + ')');
    t.assert(weights.every(function (w) { return w !== '0g'; }),
      'no OWNED row renders at 0 g (got ' + JSON.stringify(weights) + ')');
    t.assert(/class="gc-seg" style="width:\d+%;background:(?!rgba\()/.test(html),
      'the bar paints real category segments, not the neutral zero-weight placeholder');

    // A recorded weight still wins — the seam estimates only what is missing, so
    // the card never overrules a number the user entered.
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Down Parka', category: 'Clothing', weight: 640 }] },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Down Parka': true }) }
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('640g') !== -1,
      'a recorded 640 g is preserved, not replaced by the typical weight');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
