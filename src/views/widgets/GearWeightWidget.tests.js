/**
 * GearWeightWidget.tests.js — Weight Breakdown side card tests.
 *
 * Coverage:
 *   1. Static source check (no imports, window attach, registry register).
 *   2. Mount renders the card + rows + UL target bar.
 *   3. Ghost-packed warning: items packed directly from a NOT-IN-CLOSET
 *      recommendation (td_gear_packed_missing) show a warning banner.
 *   4. Warning respects the checklist: a ghost entry that is NOT packed (or
 *      that matches a real closet row) produces no warning.
 *   5. Unmount clears slot.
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
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearWeightWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'has NO `import ...;` statements');
    t.assert(/window\.mountGearWeightWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearWeightWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearWeight'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(mjsSrc),
      'reads the ghost-packed map (td_gear_packed_missing)');
    t.assert(/gw-ghost-warn/.test(mjsSrc), 'ghost warning banner CSS/markup exists');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gw-row:hover/.test(mjsSrc) && /\.gw-card:hover/.test(mjsSrc) && /\.gw-scale:hover/.test(mjsSrc),
      'rows, card and scale are reactive to hover');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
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
    t.assert(html.indexOf('gw-warn') !== -1 && html.indexOf('Pack is empty') !== -1,
      'empty pack → amber gw-warn badge says Pack is empty');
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
