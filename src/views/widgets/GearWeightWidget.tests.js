/**
 * GearWeightWidget.tests.js — Weight Breakdown side card tests.
 *
 * Coverage:
 *   1. Static source check (imports the canonical ghost reader from
 *      GearPackCore, window attach, registry register).
 *   2. Mount renders the card + rows + UL target bar.
 *   3. Ghost-packed warning: items packed directly from a NOT-IN-CLOSET
 *      recommendation (td_gear_packed_missing) show a warning banner.
 *   4. Warning respects the checklist: a ghost entry that is NOT packed (or
 *      that matches a real closet row) produces no warning.
 *   5. UL-target celebration fires only on a real over→under crossing with
 *      items packed — clearing a heavy pack must NOT celebrate.
 *   6. Unmount clears slot.
 *
 * Run:    node src/views/widgets/GearWeightWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
// GearPackCore.mjs is the canonical ghost-map reader (single source of truth
// shared with the Gear Pack widget + Category card); the sandbox injects the
// stripped source so the widget's import resolves in tests.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');

function buildMockSlot() {
  return {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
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
      head: { appendChild() {} },
    },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // Inject the canonical GearPackCore source before the widget so the
  // widget's `import { _getGhostPacked }` resolves in the sandbox.
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort in tests */ }
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearWeightWidget.mjs: static source check', (t) => {
    t.assert(/import \{[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical ghost reader from /js/widgets/GearPackCore.mjs');
    t.assert(/window\.mountGearWeightWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearWeightWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearWeight'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(coreSrc),
      'the canonical ghost-packed map reader (td_gear_packed_missing) lives in GearPackCore');
    t.assert(mjsSrc.indexOf('function _getGhostPacked') === -1,
      'the ghost reader is NOT duplicated in the widget (single source of truth)');
    t.assert(/gw-ghost-warn/.test(mjsSrc), 'ghost warning banner CSS/markup exists');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gw-row:hover/.test(mjsSrc) && /\.gw-card:hover/.test(mjsSrc) && /\.gw-scale:hover/.test(mjsSrc),
      'rows, card and scale are reactive to hover');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
    // One-line UL Target row (user request): the value never wraps and the
    // label truncates instead of wrapping; the empty state no longer emits
    // the amber gw-warn pill class on the value.
    t.assert(/\.gw-target \.gw-val[\s\S]*?white-space:nowrap/.test(mjsSrc),
      'target value is white-space:nowrap (stays on one line)');
    t.assert(/\.gw-target \.gw-lbl[\s\S]*?text-overflow:ellipsis/.test(mjsSrc),
      'target label truncates with ellipsis (no wrap)');
    t.assert(mjsSrc.indexOf("' gw-warn'") === -1 && mjsSrc.indexOf('" gw-warn"') === -1,
      'the empty-state value no longer emits class="gw-val gw-warn"');
  });

  await tester.group('mount renders card + rows + UL target bar', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true, Jacket: true, Fuel: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Weight Breakdown') !== -1, 'renders the card title');
    t.assert(html.indexOf('Base Weight') !== -1, 'renders the BPW row');
    t.assert(html.indexOf('1.5 kg Pack') !== -1, 'pack total = 1200+300 carry/consumable');
    t.assert(html.indexOf('UL Target') !== -1, 'renders the UL target row');
    t.assert(html.indexOf('gw-scale') !== -1, 'renders the scale bar');
    t.assert(html.indexOf('gw-sum-row') !== -1, 'renders the skin-out summary row (reskin split from the head total)');
    t.assert(html.indexOf('class="gw-total"') === -1 || html.indexOf('gw-sum-row') !== -1,
      'the head total no longer carries the boxed row chrome');
    // Row icons follow the pack's Counts-As vocabulary (user request): 🎒 red
    // base weight, 🍵 amber consumables, 👕 blue worn gear, 👣 green total
    // skin-out — and the old plain dots are gone from the rows.
    t.assert(html.indexOf('&#127890;') !== -1 && html.indexOf('color:#f43f5e;"') !== -1,
      'Base Weight row ships the red 🎒 backpack icon');
    t.assert(html.indexOf('&#127861;') !== -1 && html.indexOf('color:#f59e0b;"') !== -1,
      'Consumables row ships the amber 🍵 icon');
    t.assert(html.indexOf('&#128085;') !== -1 && html.indexOf('color:#3b82f6;"') !== -1,
      'Worn Gear row ships the blue 👕 t-shirt icon');
    t.assert(html.indexOf('&#128099;') !== -1 && html.indexOf('color:#10b981;"') !== -1,
      'Total Skin-Out row ships the green 👣 icon');
    t.assert(html.indexOf('gw-dot') === -1,
      'the plain colored dots are gone from the rows');
  });

  await tester.group('empty pack warns in amber (sync with the confirm CTA warn-empty)', (t) => {
    // Nothing packed → the SAME warning state as the Gear Pack's confirm bar
    // (gp-confirm-wrap.warn-empty, packedCount === 0): the target badge turns
    // amber "Pack is empty" instead of a misleading green "Dialed", and the
    // tip carries the warn treatment (amber gradient + border).
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {}, // nothing packed
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Pack is empty') !== -1 && html.indexOf('gw-warn') === -1,
      'empty pack → says "Pack is empty" WITHOUT the amber gw-warn pill (user request: remove gw-val gw-warn)');
    t.assert(html.indexOf('gw-target-warn') !== -1,
      'empty pack → the target row still carries the amber warn border');
    t.assert(html.indexOf('gw-tip-warn') !== -1,
      'empty pack → the tip carries the warn treatment');
    t.assert(html.indexOf('gw-under') === -1 && html.indexOf('Dialed') === -1,
      'empty pack → no green Dialed badge (misleading)');

    // Contrast: a packed item drops the warning (badge returns to under/over).
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gw-warn') === -1 && slot2._innerHTML.indexOf('Pack is empty') === -1,
      'packed item → no amber warning');
  });

  await tester.group('closet fallback: packed closet items count on the Active Trip view (no lastApiResult)', (t) => {
    // User report: "Pack is empty" always showed even with items packed.
    // window.lastApiResult.totalList is a Plan-Trip dashboard global — on the
    // Active Trip view it is absent, so the card used to resolve [] and flag
    // an empty pack. The card now falls back to the owned closet (the same
    // source GearPackWidget uses) so packed closet items are counted.
    const sb = buildSandbox({
      // NO lastApiResult — Active Trip view
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
          { name: 'Fuel', weight: 300, weightType: 'consumable' },
        ]),
        'td_gear_checklist': JSON.stringify({ Tent: true, Jacket: true, Fuel: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Pack is empty') === -1,
      'packed closet items → NO "Pack is empty" warning');
    t.assert(html.indexOf('gw-warn') === -1,
      'packed closet items → no amber warn badge');
    t.assert(html.indexOf('1.5 kg Pack') !== -1,
      'pack total = 1200+300 carry/consumable from the closet');
    t.assert(html.indexOf('Weight Breakdown') !== -1,
      'card still renders');

    // Contrast: closet items present but NOTHING packed → still warns.
    const sbEmpty = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200, weightType: 'carry' }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slot2 = buildMockSlot();
    sbEmpty.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('Pack is empty') !== -1,
      'nothing packed (even with a closet) → still warns');
  });

  await tester.group('ghost-only pack computes weight and is not flagged empty (no lastApiResult)', (t) => {
    // A pack that consists ONLY of ghost-packed NOT-IN-CLOSET items (common
    // in Recommended mode on the Active Trip view): the ghost map holds the
    // weights and the checklist marks them packed. The card must inject them
    // as rows so the pack isn't flagged empty and the weight is counted.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Pack is empty') === -1,
      'ghost-packed item → NOT flagged as empty pack');
    t.assert(html.indexOf('gw-ghost-warn') !== -1,
      'ghost warning still fires for the not-in-closet item');
    t.assert(html.indexOf('0.5 kg Pack') !== -1,
      'ghost weight (450 g) counted in the pack total');

    // Ghost already backed by a real closet row must NOT be double-counted.
    const sbResolved = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Down Parka', weight: 450, weightType: 'carry' }]),
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbResolved.sandbox);
    const slot2 = buildMockSlot();
    sbResolved.sandbox.window.mountGearWeightWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('Pack is empty') === -1, 'resolved ghost pack not empty');
    t.assert(html2.indexOf('gw-ghost-warn') === -1,
      'ghost backed by a real closet row → no warning (single source of truth)');
    t.assert(html2.indexOf('0.5 kg Pack') !== -1,
      'resolved ghost counted ONCE (450 g) — no double count');
  });

  await tester.group('ghost warning: packed items not in the closet are flagged', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Active Baselayer / Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gw-ghost-warn') !== -1, 'warning banner rendered');
    t.assert(html.indexOf('1 packed item') !== -1, 'counts exactly one ghost item');
    t.assert(html.indexOf('Active Baselayer / Sun Hoody') !== -1, 'names the ghost item');
    t.assert(html.indexOf('not in your gear closet yet') !== -1, 'explains the warning');
  });

  await tester.group('ghost warning respects checklist + real rows', (t) => {
    // A ghost entry that is NOT in the packed checklist must not warn.
    const sbUnpacked = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbUnpacked.sandbox);
    const slot1 = buildMockSlot();
    sbUnpacked.sandbox.window.mountGearWeightWidget(slot1);
    t.assert(slot1._innerHTML.indexOf('gw-ghost-warn') === -1,
      'ghost entry that is NOT packed produces no warning');

    // A ghost whose name matches a NON-ghost trip row (user later added it to
    // the pack properly / created it in the closet) must not be flagged.
    const sbReal = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Sun Hoody', weight: 180, weightType: 'worn' }] },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Sun Hoody': { cat: 'Clothing', wt: 180 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbReal.sandbox);
    const slot2 = buildMockSlot();
    sbReal.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gw-ghost-warn') === -1,
      'ghost matching a real (non-ghost) row is not flagged');

    // CRITICAL integrated case: the ghost is pushed into totalList WITH
    // _ghost:true by the Gear Pack speed path — it must STILL warn (a plain
    // name check would wrongly suppress it).
    const sbIntegrated = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Active Baselayer / Sun Hoody', weight: 150, _ghost: true },
        ],
      },
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Active Baselayer / Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbIntegrated.sandbox);
    const slot3 = buildMockSlot();
    sbIntegrated.sandbox.window.mountGearWeightWidget(slot3);
    t.assert(slot3._innerHTML.indexOf('gw-ghost-warn') !== -1,
      'ghost row in totalList with _ghost:true still triggers the warning');
  });

  await tester.group('BPW crossing under 4.5 kg celebrates the scale (mockup scaleCelebrate)', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [{ name: 'Tent', weight: 6000, weightType: 'carry' }],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();

    // 1. First render is OVER the target — no celebration.
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-over') !== -1,
      'over-target pack renders the heavy badge');
    t.assert(slot._innerHTML.indexOf('gw-scale celebrate') === -1,
      'no celebration while still over target');

    // 2. User packs/lights down to under the target → celebrate class + toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 3000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-scale celebrate') !== -1,
      'crossing under 4.5 kg adds the celebrate class to the scale');
    t.assert(slot._innerHTML.indexOf('gw-under') !== -1,
      'under-target pack renders the Dialed badge');
    t.assert(toasts.length === 1 && toasts[0].title.indexOf('under 4.5 kg') !== -1,
      'crossing fires the Dialed toast exactly once');

    // 3. Re-render while STILL under → no repeated celebration/toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 2000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-scale celebrate') === -1,
      'staying under the target does not re-celebrate');
    t.assert(toasts.length === 1,
      'no duplicate toast on subsequent under-target renders');
  });

  await tester.group('clearing a heavy pack does NOT celebrate (empty-pack guard)', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 6000, weightType: 'carry' }] },
      storage: storage,
    });
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();

    // 1. Heavy pack → over target.
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-over') !== -1,
      'heavy pack renders the over-target badge');

    // 2. User clears the pack (checklist empty) → 0 g carries, which reads as
    //    "under" — but an empty pack must NOT celebrate (audit catch: the
    //    old over→under check fired Dialed! on an empty pack).
    storage['td_gear_checklist'] = JSON.stringify({});
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('Pack is empty') !== -1,
      'cleared pack renders the empty state');
    t.assert(slot._innerHTML.indexOf('gw-scale celebrate') === -1,
      'empty pack after over does NOT celebrate the scale');
    t.assert(toasts.length === 0,
      'clearing a heavy pack does NOT fire the Dialed toast');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    sb.sandbox.window.unmountGearWeightWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount empties the slot');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
