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
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort in tests */ }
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
    t.assert(html.indexOf('Sleep') !== -1 && html.indexOf('Cook') !== -1, 'renders category rows');
    // Total weight = 1200 + 580 + 450 + 300 = 2530. The card now resolves
    // categories through the SAME seam the pack canvas groups by, so a Tent
    // files under Shelter (its sleep→shelter reclassification) while the Quilt
    // stays Sleep. The two used to merge into one "Sleep 1780g / 2 items" row
    // that matched neither the pack's groups nor its order.
    t.assert(html.indexOf('>4 items</span>') !== -1, 'head total reads "4 items"');
    t.assert(html.indexOf('data-gc-cat="Shelter"') !== -1 && html.indexOf('1,200g') !== -1,
      'the Tent files under Shelter (1,200g), exactly where the pack groups it');
    t.assert(html.indexOf('data-gc-cat="Sleep"') !== -1 && html.indexOf('580g') !== -1,
      'the Quilt stays under Sleep (580g), not folded into Shelter');
    t.assert(html.indexOf('width:47%') !== -1, 'Shelter slice = 47% of total weight (1200/2530)');
    t.assert(html.indexOf('width:23%') !== -1, 'Sleep slice = 23% of total weight (580/2530)');
    t.assert(html.indexOf('<span class="gcd-count">1</span>') !== -1,
      'each resolved row counts its own single item');
    t.assert(html.indexOf('450g') !== -1, 'Clothing row shows 450g');
    t.assert(html.indexOf('300g') !== -1, 'Cook row shows 300g');
  });

  await tester.group('nothing packed → card warns in amber (sync with the confirm CTA warn-empty)', (t) => {
    // Gear present but NOTHING packed → the SAME warning state as the Gear
    // Pack's confirm bar (gp-confirm-wrap.warn-empty): the card carries the
    // gc-warn state and rows get the amber warn treatment.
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
    t.assert(html.indexOf('gc-warn') !== -1, 'card carries the gc-warn state');
    t.assert(html.indexOf('gc-dist-item warn') !== -1,
      'rows carry the warn treatment when nothing is packed');

    // Contrast: a packed item drops the warning.
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearCategoryWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gc-warn') === -1 && slot2._innerHTML.indexOf(' warn') === -1,
      'packed item → no amber warning treatment');
  });

  await tester.group('ghost-packed items are injected into the distribution (ghost-only pack)', (t) => {
    // Audit catch: the card ignored td_gear_packed_missing, so a pack made
    // entirely of NOT-IN-CLOSET ghosts rendered "No gear data" (no warning)
    // while the Weight Breakdown card right below it warned correctly. Ghosts
    // now inject as _ghost rows carrying their pack category.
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
    t.assert(html.indexOf('No gear data') === -1, 'ghost-only pack no longer renders the empty state');
    t.assert(html.indexOf('Cook &amp; Hydration') !== -1, 'ghost lands in its pack category (Cook & Hydration)');
    t.assert(html.indexOf('Clothing') !== -1, 'ghost lands in its pack category (Clothing)');
    t.assert(html.indexOf('gc-warn') !== -1, 'ghost-only pack with nothing checked warns in amber');

    // Ghost backed by a REAL row is deduped (not double-counted): 450g shows
    // exactly once (450g row), and the Clothing row keeps count 1.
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

  await tester.group('distribution is the pack LIST, read from the one shared seam', (t) => {
    // This card used to keep a PRIVATE copy of "the checklist universe",
    // which is how it drifted from the badge beside it. It now reads
    // `gearPackChecklistUniverseSet` — the same set the progress count and
    // Pack All use — so the head total, the distribution and the badge
    // cannot describe different collections. The closet IS part of that set
    // (user report: the badge counted only the recommended items while the
    // list showed the closet rows the user had ticked).
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
          { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
          { name: 'Map + Compass', category: 'Essentials', weight: 120 },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearCategoryWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('>4 items</span>') !== -1,
      'head total = 4: the whole trip list, matching the progress badge beside it');
    t.assert(html.indexOf('Cook &amp; Hydration') !== -1,
      'a closet row is part of the trip list, so its category is distributed');
    t.assert(html.indexOf('Shelter') !== -1,
      'Tent (closet-only) is now part of the distribution');
    t.assert(html.indexOf('Clothing') !== -1,
      'the packed row\'s category is present');
    t.assert(html.indexOf('gc-warn') === -1,
      'one item IS packed, so the card is not in the nothing-packed amber state');

    // A closet with nothing packed is REAL gear, not "no data": it must not
    // claim the gear is missing, and it must not claim a vacuous 0 either.
    const sbEmptyCl = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmptyCl.sandbox);
    const slotCl = buildMockSlot();
    sbEmptyCl.sandbox.window.mountGearCategoryWidget(slotCl);
    const htmlCl = slotCl._innerHTML;
    t.assert(htmlCl.indexOf('No items in your checklist yet') === -1,
      'closet rows are trip items, so the "no checklist" copy stays off');
    t.assert(htmlCl.indexOf('No gear data') === -1,
      'does not claim "No gear data" when a closet exists');
    t.assert(htmlCl.indexOf('>2 items</span>') !== -1,
      'head total is 2 (the two closet rows), not 0');

    // Added-but-unpacked rows still count (presence, not packed) — same rule
    // as gearPackChecklistProgress / the manual pack list.
    const sbAdded = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 1800 },
          { name: 'Stove + Pot', category: 'Cook & Hydration', weight: 320 },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Stove + Pot': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbAdded.sandbox);
    const slotAdded = buildMockSlot();
    sbAdded.sandbox.window.mountGearCategoryWidget(slotAdded);
    const htmlAdded = slotAdded._innerHTML;
    t.assert(htmlAdded.indexOf('>2 items</span>') !== -1,
      'an unpacked-but-added checklist row is in the distribution alongside the closet');
    t.assert(htmlAdded.indexOf('Cook &amp; Hydration') !== -1,
      'the added row\'s category is listed');
    t.assert(htmlAdded.indexOf('gc-warn') !== -1,
      'nothing packed yet → amber warn state');

    // Static: the filter goes through the canonical membership helpers.
    t.assert(/import \{[^}]*_checklistPresentSet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _checklistPresentSet from GearPackCore');
    t.assert(/import \{[^}]*_normGearName[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _normGearName from GearPackCore');
    t.assert(/_checklistUniverseSet/.test(mjsSrc),
      'mount scopes the distribution through the checklist-universe helper');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
