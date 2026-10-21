/**
 * PackWeightSummaryWidget.tests.js — dashboard pack weight summary tests.
 *
 * Coverage:
 *   1. Static source check (no imports, window attach, registry register).
 *   2. Mount renders the card + a collapsed (mini) preview.
 *   3. Collapse contract: the mini preview is a DIRECT child of the .widget
 *      wrapper (registry hides every other direct child in mini mode — the
 *      card rendered blank when collapsed because the preview was wrapped
 *      inside .pw-root).
 *   4. Weights: carry / worn / consumables sum + base weight badge.
 *   5. No items → shows '-- kg' without crashing.
 *   6. Unmount clears slot.
 *
 * Run:    node src/views/widgets/PackWeightSummaryWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PackWeightSummaryWidget.mjs'), 'utf8');
// Canonical pack-weight aggregation service (GearLogicCore). The widget reads
// it off window.GearLogicCore, so the sandbox injects the REAL module source
// (the shell's module block loads it before any widget mounts). Before this the
// harness silently exercised an inline copy of the counting rule that lived in
// the widget — the copy is gone (audit O4), so the service must be present.
const gearLogicSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearLogicCore.mjs'), 'utf8');
// The pack's ONE Counts-As classifier, and the two bridges it reads. Injected
// because `stripEsm` drops the widget's import, and the classifier needs the
// real vocabulary to answer "what does this row count as" — a stub would make
// every worn garment read as carry, which is the very defect this wiring
// removes.
const taxonomySrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearTaxonomy.mjs'), 'utf8');
const gearKitSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearKit.mjs'), 'utf8');
const coreSrc = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector() { return null; },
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
    BaseWidget: {
      header: function (emoji, title, meta, opts2) {
        opts2 = opts2 || {};
        const metaHtml = opts2.metaHtml || (meta ? '<span class="w-meta">' + meta + '</span>' : '');
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span>' + metaHtml + '</div>';
      },
      container: function (body, extraClass, opts3) {
        opts3 = opts3 || {};
        return '<div class="widget ' + (extraClass || '') + '" role="' + (opts3.role || 'region') + '" aria-labelledby="' + (opts3.labelledBy || '') + '">' + body + '</div>';
      },
    },
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(taxonomySrc), sb);
  vm.runInContext(stripEsm(gearKitSrc), sb);
  vm.runInContext(stripEsm(gearLogicSrc), sb);
  vm.runInContext(stripEsm(coreSrc), sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('PackWeightSummaryWidget.mjs: static source check', (t) => {
    // This file USED to assert `no import statements` — a fact about itself
    // that was never true (it exported its mount and the shell imported it at
    // index-shell.html:2024) and that was actively harmful: believing it could
    // not import is why this was the one weight surface with no route to the
    // pack's classifier, so it bucketed worn gear as carry. The invariant worth
    // pinning is the OTHER direction: every import comes from the one owner per
    // concern, and there is no private copy of the classifier or the buckets.
    const imports = (mjsSrc.match(/^\s*import\s+[^;]+;/gm) || []).map((s) => s.trim());
    t.assert(imports.length > 0, 'the widget is a real ESM module, not a GAS include');
    t.assert(imports.every((s) => /from '\/js\/[a-z]+\//.test(s)),
      'every import resolves to a /js/<layer>/ module, not a relative guess');
    t.assert(imports.filter((s) => /GearPackCore\.mjs/.test(s)).length === 1,
      'exactly ONE import from GearPackCore — the classifier is not re-imported');
    t.assert(!/_getWornState/.test(mjsSrc),
      'no private worn-state reader: the pack owns td_gear_worn_state');
    t.assert(!/markedAsWeightType/.test(mjsSrc),
      'no private weightType normalizer — that rule is the pack\'s');
    t.assert(/resolveCountsAs:\s*_rowCountsAs/.test(mjsSrc),
      'the summary buckets through the pack\'s classifier');
    t.assert(/window\.mountPackWeightSummaryWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountPackWeightSummaryWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('PackWeightSummary'/.test(mjsSrc), 'registry registration');
  });

  await tester.group('mount renders card with collapsed preview', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryWidget(slot);
    t.assert(slot._innerHTML.indexOf('pack-weight-summary-widget') !== -1, 'renders widget card');
    t.assert(slot._innerHTML.indexOf('Pack Weight') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('pw-row') !== -1, 'renders breakdown rows');
    t.assert(slot._innerHTML.indexOf('pw-scale') !== -1, 'renders UL target scale');
  });

  await tester.group('collapse contract: mini preview is a direct child of .widget', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryWidget(slot);
    // The registry keeps only .w-h + .widget-mini-preview direct children in
    // mini mode; the preview must appear BEFORE the .pw-root body wrapper in
    // the rendered HTML (it used to be wrapped inside and went blank).
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="pw-root"'),
      'collapsed preview is a direct child of .widget (blank-mini regression)');
  });

  await tester.group('weights sum carry / worn / consumables', (t) => {
    const lastApiResult = {
      totalList: [
        { name: 'Tent', weight: 1200, weightType: 'carry' },
        { name: 'Jacket', weight: 400, weightType: 'worn' },
        { name: 'Fuel', weight: 300, weightType: 'consumable' },
      ],
      getPackedItems: function () { return { Tent: true, Jacket: true, Fuel: true }; },
    };
    const sb = buildSandbox({ lastApiResult: lastApiResult });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryWidget(slot);
    t.assert(slot._innerHTML.indexOf('1.9 kg') !== -1, 'total packed weight 1.9 kg (1200+400+300 g)');
    t.assert(slot._innerHTML.indexOf('1.2 kg') !== -1, 'carry row shows 1.2 kg');
    // The row this number sits in is TOTAL packed weight (carry + worn +
    // consumables) and the target below it is the 5.0 kg TOTAL — so it must not
    // be labelled "base weight", the 4.5 kg carry-only quantity the Gear Weight
    // card measures. A UL user checking a base-weight goal read the total here
    // and concluded they had failed.
    t.assert(slot._innerHTML.indexOf('Total packed') !== -1,
      'the total row names the quantity it measures');
    t.assert(!/base weight/i.test(slot._innerHTML),
      'and neither the row nor the collapsed preview calls it base weight');

    // Numeric closet semantics: markedAsWeightType 1 = worn, 2 = consumable
    // (Gear Closet / server normalizeSheetWeightType). Previously the numeric
    // flags fell through to carry, so a closet-worn item inflated the carried
    // weight — aligned so it reads as worn instead.
    const sbNum = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Baselayer', weight: 150, markedAsWeightType: 1 },
          { name: 'Fuel', weight: 300, markedAsWeightType: 2 },
          { name: 'Base Layer', weight: 200, isWorn: true },
        ],
        getPackedItems: function () { return { Tent: true, Baselayer: true, Fuel: true, 'Base Layer': true }; },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbNum.sandbox);
    const slotNum = buildMockSlot();
    sbNum.sandbox.window.mountPackWeightSummaryWidget(slotNum);
    t.assert(slotNum._innerHTML.indexOf('1.9 kg') !== -1, 'total base weight 1.9 kg (1200+150+300+200 g)');
    t.assert(slotNum._innerHTML.indexOf('1.2 kg') !== -1, 'carry row shows 1.2 kg — numeric 1 AND isWorn booleans are NOT carried');
  });

  await tester.group('no items shows dash weight without crashing', (t) => {
    const sb = buildSandbox({ lastApiResult: null });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'mount did not throw');
    t.assert(slot._innerHTML.indexOf('0.0 kg') !== -1, 'shows 0.0 kg when no gear data');
  });

  await tester.group('unmount clears slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPackWeightSummaryWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mounted');
    sb.sandbox.window.unmountPackWeightSummaryWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared after unmount');
  });

  return tester.report();
}

runTests().then((ok) => { process.exitCode = ok ? 0 : 1; });
