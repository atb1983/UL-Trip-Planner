/**
 * GearWeightWidget.tests.js — V2 Weight Breakdown side card tests (mockup parity).
 *
 * Coverage:
 *   1. Static source check (imports the canonical pack helpers from
 *      GearPackCore, window attach, registry register).
 *   2. Mount renders the mockup v2 anatomy: BPW hero display, 3 segment
 *      weight bars, pack progress card, Confirm CTA.
 *   3. Empty pack warns in amber (sync with the confirm CTA warn-empty).
 *   4. Closet fallback: packed closet items count on the Active Trip view.
 *   5. Ghost-only pack computes weight and is not flagged empty.
 *   6. Ghost-packed warning: packed items not in the closet are flagged.
 *   7. Ghost warning respects the checklist + real rows.
 *   8. BPW crossing under 4.5 kg celebrates the hero number (mockup scaleCelebrate).
 *   9. Clearing a heavy pack does NOT celebrate (empty-pack guard).
 *  10. Wiring: Pack All / Unpack All / Confirm CTA mutate the pack state via
 *      the canonical GearPackCore seams.
 *  11. Unmount clears slot.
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
// GearPackCore.mjs is the canonical pack helper source (ghost map, confirm
// state, checklist writes); the sandbox injects the stripped source so the
// widget's import resolves in tests.
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');

function buildMockSlot(opts) {
  opts = opts || {};
  const handlers = {};
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  // For wiring tests: querySelector returns a stub element that captures
  // addEventListener handlers keyed by selector, so tests can fire clicks.
  if (opts.wire) {
    slot.querySelector = function (sel) {
      if (!handlers[sel]) {
        handlers[sel] = {
          _handlers: {},
          addEventListener(type, fn) { this._handlers[type] = fn; },
          getAttribute() { return sel; },
        };
      }
      return handlers[sel];
    };
    slot._handlers = handlers;
  }
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const lastApiResult = opts.lastApiResult || null;
  const writes = {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); writes[k] = String(v); },
      removeItem(k) { delete storage[k]; writes[k] = null; },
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
  // widget's `import { _getGhostPacked, ... }` resolves in the sandbox.
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort in tests */ }
  return { sandbox: sb, storage: storage, writes: writes };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearWeightWidget.mjs: static source check', (t) => {
    t.assert(/import \{[^}]*_getGhostPacked[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical ghost reader from /js/widgets/GearPackCore.mjs');
    t.assert(/import \{[^}]*_writeChecklist[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _writeChecklist (Pack All / Unpack All seam)');
    t.assert(/import \{[^}]*_readConfirmState[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _readConfirmState (Confirm CTA seam)');
    t.assert(/import \{[^}]*_persistConfirm[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the canonical _persistConfirm (Confirm CTA seam)');
    t.assert(/window\.mountGearWeightWidget\s*=/.test(mjsSrc), 'mount attached to window');
    t.assert(/window\.unmountGearWeightWidget\s*=/.test(mjsSrc), 'unmount attached to window');
    t.assert(/WidgetRegistry\.register\('GearWeight'/.test(mjsSrc), 'registry registration');
    t.assert(/td_gear_packed_missing/.test(coreSrc),
      'the canonical ghost-packed map reader (td_gear_packed_missing) lives in GearPackCore');
    t.assert(mjsSrc.indexOf('function _getGhostPacked') === -1,
      'the ghost reader is NOT duplicated in the widget (single source of truth)');
    t.assert(/gw-ghost-warn/.test(mjsSrc), 'ghost warning banner CSS/markup exists');
    // Mockup v2 anatomy (user request: match the sidebar mockup).
    t.assert(/gw-bpw-hero/.test(mjsSrc), 'renders the BPW hero display (bpw-hero-display)');
    t.assert(/gw-bpw-flag/.test(mjsSrc), 'renders the dialed flag (bpw-dialed-flag)');
    t.assert(/gw-wbars/.test(mjsSrc), 'renders the 3-segment weight bars stack');
    t.assert(/gw-progress-card/.test(mjsSrc), 'renders the pack progress card');
    t.assert(/data-gw-pack-all/.test(mjsSrc) && /data-gw-unpack-all/.test(mjsSrc),
      'Pack All / Unpack All buttons are wired');
    t.assert(/data-gw-confirm/.test(mjsSrc), 'Confirm CTA is wired');
    // Reskin (user request): hover-reactive styles + reduced-motion guard.
    t.assert(/\.gw-bpw-hero:hover/.test(mjsSrc) && /\.gw-card:hover/.test(mjsSrc) && /\.gw-wbar:hover/.test(mjsSrc),
      'hero, card and weight bars are reactive to hover');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'CSS has a @media prefers-reduced-motion block');
    // BPW hero number: big mono display (stays on one line) + unit sits
    // beside it; the note below carries the target delta.
    t.assert(/\.gw-bpw-num[\s\S]*?font-size:30px/.test(mjsSrc),
      'BPW hero number uses the mockup big mono display');
    t.assert(/\.gw-bpw-value[\s\S]*?display:flex[\s\S]*?align-items:baseline/.test(mjsSrc),
      'hero number + kg unit sit on one baseline');
    t.assert(mjsSrc.indexOf("' gw-warn'") === -1 && mjsSrc.indexOf('" gw-warn"') === -1,
      'the empty-state value no longer emits class="gw-val gw-warn"');
  });

  await tester.group('mount renders the mockup v2 anatomy (BPW hero + bars + progress + CTA)', (t) => {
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
    // BPW hero: carry weight only (worn + consumable excluded).
    t.assert(html.indexOf('Base Pack Weight (BPW)') !== -1, 'renders the BPW hero label');
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'BPW hero shows 1.20 kg (1200 g carry only)');
    t.assert(html.indexOf('gw-bpw-num') !== -1, 'renders the big BPW number');
    t.assert(html.indexOf('DIALED UL') !== -1, 'head status badge reads DIALED UL when under target');
    t.assert(html.indexOf('gw-bpw-flag') !== -1, 'dialed flag renders when under target');
    t.assert(html.indexOf('SUB-4.5KG') !== -1, 'flag text = SUB-4.5KG');
    // 3 segment weight bars.
    t.assert(html.indexOf('Packable Base') !== -1, 'renders the Packable Base bar');
    t.assert(html.indexOf('Worn &amp; Carried') !== -1, 'renders the Worn & Carried bar');
    t.assert(html.indexOf('Consumables Food/Water') !== -1, 'renders the Consumables bar');
    t.assert(html.indexOf('1,200 g') !== -1, 'base bar value = 1,200 g');
    t.assert(html.indexOf('400 g') !== -1, 'worn bar value = 400 g');
    t.assert(html.indexOf('300 g') !== -1, 'consumable bar value = 300 g');
    t.assert(html.indexOf('gw-wbar-fill') !== -1, 'weight bars render gradient fills');
    // Pack progress card: 3 of 3 packed.
    t.assert(html.indexOf('3 of 3 Packed (100%)') !== -1, 'progress status = 3 of 3 Packed (100%)');
    t.assert(html.indexOf('Pack All') !== -1 && html.indexOf('Unpack All') !== -1,
      'renders Pack All / Unpack All buttons');
    // Confirm CTA: fully packed → locked dialed state.
    t.assert(html.indexOf('Confirm gear packed (3/3)') !== -1, 'full pack → Confirm gear packed CTA');
    t.assert(html.indexOf('gw-confirm-btn dialed') !== -1, 'full pack → dialed (emerald) CTA state');
    t.assert(html.indexOf('gw-confirm-btn warning') === -1, 'full pack → NOT the warning state');
  });

  await tester.group('empty pack warns in amber (sync with the confirm CTA warn-empty)', (t) => {
    // Nothing packed → the SAME warning state as the Gear Pack's confirm bar
    // (gp-confirm-wrap.warn-empty, packedCount === 0): the status badge reads
    // PACK EMPTY, the progress bar is 0%, the Confirm CTA flips to the amber
    // warning state, and the hero note + tip carry the amber treatment.
    const sb = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {}, // nothing packed
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearWeightWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('PACK EMPTY') !== -1, 'empty pack → head badge reads PACK EMPTY');
    t.assert(html.indexOf('gw-note-warn') === -1, 'empty pack → no gw-note-warn rendered');
    t.assert(html.indexOf('0 of 1 Packed (0%)') !== -1, 'empty pack → progress 0 of 1 Packed (0%)');
    t.assert(html.indexOf('Confirm gear packed (0/1)') !== -1, 'empty pack → Confirm CTA says Confirm gear packed (0/1)');
    t.assert(html.indexOf('gw-confirm-btn warning') !== -1,
      'empty pack → Confirm CTA flips to the amber warning state');
    t.assert(html.indexOf('gw-tip-warn') !== -1, 'empty pack → the tip carries the warn treatment');
    t.assert(html.indexOf('gw-warn') === -1,
      'empty pack → NO legacy gw-warn pill class on a value (user request)');
    t.assert(html.indexOf('DIALED UL') === -1 && html.indexOf('SUB-4.5KG') === -1,
      'empty pack → no misleading Dialed badge / flag');

    // Contrast: a packed item drops the warning (badge returns to under/over).
    const sb2 = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearWeightWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('PACK EMPTY') === -1 && slot2._innerHTML.indexOf('Pack is empty') === -1,
      'packed item → no amber empty warning');
    t.assert(slot2._innerHTML.indexOf('1 of 1 Packed (100%)') !== -1,
      'packed item → progress 1 of 1');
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
    t.assert(html.indexOf('PACK EMPTY') === -1,
      'packed closet items → no PACK EMPTY badge');
    t.assert(html.indexOf('>1.20</span><span class="gw-bpw-unit">kg</span>') !== -1,
      'BPW hero = 1.20 kg from the closet (carry only)');
    t.assert(html.indexOf('3 of 3 Packed (100%)') !== -1,
      'progress counts the 3 packed closet items');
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
    t.assert(slot2._innerHTML.indexOf('PACK EMPTY') !== -1,
      'nothing packed (even with a closet) → still warns PACK EMPTY');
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
    t.assert(html.indexOf('450 g') !== -1,
      'ghost weight (450 g) counted in the Packable Base bar');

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
    t.assert(html2.indexOf('450 g') !== -1,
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

  await tester.group('BPW crossing under 4.5 kg celebrates the hero number (mockup scaleCelebrate)', (t) => {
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
    t.assert(slot._innerHTML.indexOf('OVER UL') !== -1,
      'over-target pack renders the OVER UL status badge');
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
      'no celebration while still over target');

    // 2. User packs/lights down to under the target → celebrate class + toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 3000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') !== -1,
      'crossing under 4.5 kg adds the celebrate class to the hero');
    t.assert(slot._innerHTML.indexOf('DIALED UL') !== -1,
      'under-target pack renders the DIALED UL badge');
    t.assert(toasts.length === 1 && toasts[0].title.indexOf('under 4.5 kg') !== -1,
      'crossing fires the Dialed toast exactly once');

    // 3. Re-render while STILL under → no repeated celebration/toast.
    sb.sandbox.window.lastApiResult.totalList[0].weight = 2000;
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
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
    t.assert(slot._innerHTML.indexOf('OVER UL') !== -1,
      'heavy pack renders the over-target badge');

    // 2. User clears the pack (checklist empty) → 0 g carries, which reads as
    //    "under" — but an empty pack must NOT celebrate (audit catch: the
    //    old over→under check fired Dialed! on an empty pack).
    storage['td_gear_checklist'] = JSON.stringify({});
    sb.sandbox.window.mountGearWeightWidget(slot);
    t.assert(slot._innerHTML.indexOf('PACK EMPTY') !== -1,
      'cleared pack renders the empty state');
    t.assert(slot._innerHTML.indexOf('gw-bpw-hero celebrate') === -1,
      'empty pack after over does NOT celebrate the hero');
    t.assert(toasts.length === 0,
      'clearing a heavy pack does NOT fire the Dialed toast');
  });

  await tester.group('wiring: Pack All / Unpack All / Confirm CTA mutate pack state via canonical seams', (t) => {
    const sb = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
        ],
      },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);

    // Pack All → checklist gains every item name.
    const packAll = slot._handlers['[data-gw-pack-all]'];
    t.assert(packAll && typeof packAll._handlers.click === 'function',
      'Pack All button captured a click handler');
    packAll._handlers.click();
    const afterAll = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(afterAll['Tent'] === true && afterAll['Jacket'] === true,
      'Pack All writes every item name to the checklist');

    // Unpack All → checklist cleared.
    const unpackAll = slot._handlers['[data-gw-unpack-all]'];
    t.assert(unpackAll && typeof unpackAll._handlers.click === 'function',
      'Unpack All button captured a click handler');
    unpackAll._handlers.click();
    const afterNone = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(Object.keys(afterNone).length === 0,
      'Unpack All clears the checklist');

    // Confirm CTA: partial pack → persists packedComplete via _persistConfirm
    // (no globalFinishPacking in this context).
    sb.storage['td_gear_checklist'] = JSON.stringify({ Tent: true, Jacket: true });
    sb.sandbox.window.mountGearWeightWidget(slot);
    const confirm = slot._handlers['[data-gw-confirm]'];
    t.assert(confirm && typeof confirm._handlers.click === 'function',
      'Confirm CTA captured a click handler');
    confirm._handlers.click();
    const cs = JSON.parse(sb.storage['td_active_trip_confirm_state'] || '{}');
    t.assert(cs.packedComplete === true,
      'Confirm CTA persists packedComplete via _persistConfirm');

    // Confirm CTA with NOTHING packed → no persist (warns instead).
    const sbEmpty = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: {},
    });
    const toasts = [];
    sbEmpty.sandbox.window.globalShowToast = function (title) { toasts.push(title); };
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotE = buildMockSlot({ wire: true });
    sbEmpty.sandbox.window.mountGearWeightWidget(slotE);
    const confirmE = slotE._handlers['[data-gw-confirm]'];
    confirmE._handlers.click();
    t.assert(sbEmpty.storage['td_active_trip_confirm_state'] === undefined,
      'empty pack Confirm does NOT persist confirmation');
    t.assert(toasts.length === 1 && toasts[0].indexOf('Pack at least one item') !== -1,
      'empty pack Confirm warns the user to pack first');

    // Confirm CTA routes through globalFinishPacking when present (the real
    // app seam the Gear Pack confirm bar uses).
    const sbGP = buildSandbox({
      lastApiResult: { totalList: [{ name: 'Tent', weight: 1200, weightType: 'carry' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true }) },
    });
    let finished = false;
    sbGP.sandbox.window.globalFinishPacking = function () { finished = true; };
    vm.runInContext(stripEsm(mjsSrc), sbGP.sandbox);
    const slotG = buildMockSlot({ wire: true });
    sbGP.sandbox.window.mountGearWeightWidget(slotG);
    slotG._handlers['[data-gw-confirm]']._handlers.click();
    t.assert(finished === true,
      'Confirm CTA calls globalFinishPacking when the seam is available');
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
