/**
 * GearPackWidget.tests.js — Gear Pack main card tests.
 *
 * Coverage:
 *   1. Source check — no ESM, window-attached contract.
 *   2. Mount renders the weather-driven card markup.
 *   3. UX audit Rec 4: confirm bar renders in pre-deploy (not confirmed).
 *   4. Confirm bar hidden once packedComplete is set.
 *   5. Confirm click routes through the canonical globalFinishPacking seam.
 *
 * Run:    node src/views/widgets/GearPackWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackWidget.mjs'), 'utf8');

/** Slot mock: captures innerHTML + the single card click handler. The real
 *  widget queries `.at-card` for wiring and fires one delegated handler. */
function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _card: null,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    querySelector(sel) {
      if (sel === '.at-card') return this._card;
      if (this._els && Object.prototype.hasOwnProperty.call(this._els, sel)) return this._els[sel];
      return null;
    },
    querySelectorAll() { return []; },
    _els: {},
  };
  // Card node: addEventListener captures handlers; closest() walks data
  // attributes so the delegated confirm click resolves.
  slot._card = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    closest() { return null; },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const finishCalls = { count: 0 };
  // Seed trip gear so the card has items to count (the 0/0 guard hides the
  // confirm bar when there is nothing to confirm).
  const gear = opts.gear || [
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    { name: 'Quilt', category: 'Sleep', weight: 540 },
  ];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: { totalList: gear, packedItems: opts.packedItems || {} },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    globalFinishPacking: opts.finishPacking !== false ? function () { finishCalls.count++; } : undefined,
    globalShowToast: function () {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { id: '', textContent: '', appendChild() {} }; }, getElementById() { return null; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, finishCalls: finishCalls, storage: storage };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearPackWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'has NO `import ...;` statements');
    t.assert(/window\.mountGearPackWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearPackWidget');
    t.assert(/WidgetRegistry\.register\('GearPack'/.test(mjsSrc),
      'registered as GearPack in WidgetRegistry');
    // UX audit Rec 4 wiring: confirm bar + canonical seam.
    t.assert(/data-gp-confirm/.test(mjsSrc),
      'renders the data-gp-confirm confirm bar');
    t.assert(/globalFinishPacking/.test(mjsSrc),
      'routes the confirm click through globalFinishPacking');
    t.assert(!/globalMarkAllPacked/.test(mjsSrc),
      'does NOT reference the nonexistent globalMarkAllPacked helper');
  });

  await tester.group('mount renders the weather-driven card markup', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1,
      'renders card title');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip') !== -1,
      'renders forecast pills strip');
  });

  await tester.group('Rec 4: confirm bar renders in AT context (opt-in prop) when gear not confirmed', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // ActiveTripView mounts with { showConfirm: true } (Rec 4 opt-in).
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') !== -1 && slot._innerHTML.indexOf('Confirm Gear Packed') !== -1,
      'AT context + pre-deploy + unconfirmed → sticky confirm bar with explicit label');
    t.assert(slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'no confirmed-state chip while unconfirmed');
  });

  await tester.group('Rec 4: confirm bar does NOT render on the dashboard (no opt-in prop)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Dashboard mounts GearPack without props — the confirm CTA is
    // context-less there and must stay hidden (reviewer catch).
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1 && slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'dashboard mount (no showConfirm) renders no confirm bar at all');
    // Same context-less mount via the slot-id fallback must not leak either:
    // dashboard slot is 'slot-gearpack' (no -at suffix), AT slot is
    // 'slot-gearpack-at'.
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot);
    t.assert(dashSlot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'dashboard slot id (slot-gearpack) renders no confirm bar');
  });

  await tester.group('Rec 4: confirm bar hidden once packedComplete is set', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'no confirm bar when packing is already confirmed');
    t.assert(slot._innerHTML.indexOf('gp-confirm-done') !== -1,
      'confirmed state chip shown');
  });

  await tester.group('Rec 4: confirm click routes through globalFinishPacking', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('data-gp-confirm="1"') !== -1,
      'precondition: confirm button rendered');
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    t.assert(sb.finishCalls.count === 1,
      'confirm click invoked globalFinishPacking exactly once');
  });

  await tester.group('Rec 4: confirm falls back to local persistence when seam missing', (t) => {
    const sb = buildSandbox({
      finishPacking: false,
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    const saved = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(saved && saved.packedComplete === true,
      'fallback persists packedComplete=true to td_active_trip_confirm_state');
  });

  await tester.group('Missing mandatory gear detection and recommendation', (t) => {
    // Sandbox with missing active layer & pants & socks
    const sbWithoutActive = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithoutActive.sandbox);
    const slot1 = buildMockSlot();
    sbWithoutActive.sandbox.window.mountGearPackWidget(slot1);
    t.assert(slot1._innerHTML.indexOf('NOT IN CLOSET') !== -1,
      'renders NOT IN CLOSET badge when essential clothing is missing');
    t.assert(slot1._innerHTML.indexOf('You need to wear this') !== -1,
      'renders active layer recommendation explaining that user needs to wear it');
    t.assert(slot1._innerHTML.indexOf('Bottom layer required on body') !== -1,
      'renders bottom layer (pants/shorts) mandatory warning');
    t.assert(slot1._innerHTML.indexOf('gp-item-missing') !== -1,
      'renders gp-item-missing element');

    // Sandbox with full clothing closet
    const sbWithFullCloset = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Running Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Wool Hiking Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithFullCloset.sandbox);
    const slot2 = buildMockSlot();
    sbWithFullCloset.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('NOT IN CLOSET') === -1,
      'does NOT show missing badges when user has all essential clothing in closet');
  });

  await tester.group('Toolbar actions, Quick Add search, and Overnight trip support', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 3, nights: 2, tripType: 'overnight' })
      },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'NeoAir XTherm Pad', category: 'Sleep', weight: 430 },
        { name: 'Down Quilt 20F', category: 'Sleep', weight: 580 },
        { name: 'X-Mid Pro 1 Tent', category: 'Sleep', weight: 490 }
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. Toolbar actions render
    t.assert(slot._innerHTML.indexOf('data-gp-clear-all') !== -1, 'renders Clear packed button');
    t.assert(slot._innerHTML.indexOf('data-gp-auto-balance') !== -1, 'renders Auto-balance button');

    // 2. Quick add search bar renders
    t.assert(slot._innerHTML.indexOf('gp-quick-add-bar') !== -1, 'renders quick add search bar');
    t.assert(slot._innerHTML.indexOf('gp-qa-input') !== -1, 'renders quick add input field');

    // 3. Overnight categories render
    t.assert(slot._innerHTML.indexOf('Sleep') !== -1, 'renders Sleep group on overnight trips');

    // 4. Auto-balance click packs items and sets worn state
    const card = slot._card;
    const balanceBtn = { closest: function (sel) { return sel === '[data-gp-auto-balance]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: balanceBtn });
    const packedState = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(packedState['Sun Hoody'] === true, 'auto-balance packs Sun Hoody');
    const wornState = JSON.parse(sb.storage['td_gear_worn_state']);
    t.assert(wornState['Sun Hoody'] === true, 'auto-balance marks Sun Hoody as worn');

    // 5. Clear all button resets checklist
    const clearBtn = { closest: function (sel) { return sel === '[data-gp-clear-all]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: clearBtn });
    const clearedState = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(Object.keys(clearedState).length === 0, 'clear all sets checklist to empty');
  });

  await tester.group('V3 parity: source wiring for row actions, swap drawer, mobile summary', (t) => {
    t.assert(/data-gp-swap=/.test(mjsSrc), 'row/detail swap buttons carry data-gp-swap');
    t.assert(/data-gp-delete=/.test(mjsSrc), 'row/detail delete buttons carry data-gp-delete');
    t.assert(/data-gp-detail=/.test(mjsSrc), 'row detail button carries data-gp-detail');
    t.assert(/gp-swap-overlay/.test(mjsSrc), 'fast-swap drawer overlay markup exists');
    t.assert(/gp-swap-opt/.test(mjsSrc), 'swap option buttons rendered');
    t.assert(/gp-mobile-summary/.test(mjsSrc), 'mobile sticky summary CSS/bar exists');
    t.assert(/data-gp-focus-qa/.test(mjsSrc), 'group header add-icon focuses quick add');
    t.assert(/gp-wx-ctx--nw/.test(mjsSrc), 'no-weather banner variant exists (scenario B)');
    t.assert(/gp-pin-row--nw/.test(mjsSrc), 'no-weather pin row variant exists (scenario B)');
    t.assert(!/gp-tap/.test(mjsSrc), 'legacy single-tap info affordance removed');
  });

  await tester.group('V3 parity: mount renders row actions, popover, drawer', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-row-actions') !== -1, 'renders row action group');
    t.assert(slot._innerHTML.indexOf('data-gp-swap="Puffy Jacket"') !== -1, 'renders swap button per item');
    t.assert(slot._innerHTML.indexOf('gp-detail-pop') !== -1, 'renders detail popover per item');
    t.assert(slot._innerHTML.indexOf('gp-swap-overlay') !== -1, 'renders swap drawer overlay');
    t.assert(slot._innerHTML.indexOf('data-gp-focus-qa') !== -1, 'renders group add-icon');
    t.assert(slot._innerHTML.indexOf('gp-wx-ctx--nw') === -1, 'with draft weather, no unavailable banner');
    // No-weather scenario B: banner + no forecast pills
    const sb2 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-wx-ctx--nw') !== -1, 'no weather → amber unavailable banner');
    t.assert(slot2._innerHTML.indexOf('gp-fc-strip') === -1, 'no weather → forecast pills hidden');
    t.assert(slot2._innerHTML.indexOf('gp-pin-row--nw') !== -1, 'no weather → no-auto-pins row');
  });

  await tester.group('V3 parity: delete removes item, checklist, and re-renders', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true, 'Rain Shell': true },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const delTarget = {
      closest: function (sel) {
        return sel === '[data-gp-delete]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: delTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Puffy Jacket') === -1, 'item removed from trip list');
    t.assert(names.indexOf('Rain Shell') !== -1, 'other items untouched');
    const packedItems = sb.sandbox.window.lastApiResult.packedItems;
    t.assert(packedItems['Puffy Jacket'] === undefined, 'packed flag removed for deleted item');
    t.assert(packedItems['Rain Shell'] === true, 'other packed flags untouched');
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1, 'widget re-rendered after delete');
  });

  await tester.group('V3 parity: swap opens drawer and replaces the item', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const optBox = { innerHTML: '', querySelectorAll: function () { return []; } };
    const overlay = {
      hidden: true,
      querySelector: function (sel) {
        if (sel === '[data-gp-swap-source]') return { textContent: '' };
        if (sel === '[data-gp-swap-options]') return optBox;
        return null;
      },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap drawer revealed');
    const optionsHtml = overlay.querySelector('[data-gp-swap-options]').innerHTML;
    t.assert(optionsHtml.indexOf('gp-swap-opt') !== -1, 'closet alternatives rendered');
    t.assert(optionsHtml.indexOf('saved') !== -1 || optionsHtml.indexOf('heavier') !== -1, 'weight delta labels rendered');

    // Pick the first option (closet fallback: Down jacket, 280g)
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-swap-opt]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-swap-name') return 'Down jacket';
              if (a === 'data-gp-swap-cat') return 'Clothing';
              if (a === 'data-gp-swap-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names[0] === 'Down jacket', 'item replaced with chosen alternative');
    t.assert(sb.sandbox.window.lastApiResult.totalList[0].weight === 280, 'alternative weight applied');
    t.assert(overlay.hidden === true, 'drawer closed after swap');
    const packedItems = sb.sandbox.window.lastApiResult.packedItems;
    t.assert(packedItems['Down jacket'] === true, 'packed flag transferred to new item');
    t.assert(packedItems['Puffy Jacket'] === undefined, 'old packed flag removed');
  });

  await tester.group('V3 parity: group-header ✚ prefills quick-add with the category', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Mock the quick-add search box so the mount wires its listeners.
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() { this.focused = true; },
      scrollIntoView() {},
    };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // ✚ on the Clothing group → quick-add focused + prefilled with the
    // canonical category label, listing clothing closet items to add.
    // The span is nested INSIDE the group header div ([data-gp-toggle]) in the
    // real DOM — the stub below mirrors that nesting so the header-toggle
    // branch is exercised and the group must NOT collapse (regression: the ✚
    // used to toggle collapse instead of focusing the search).
    const groupMock = {
      _klass: '',
      classList: {
        toggle(c) {
          groupMock._klass = groupMock._klass.indexOf(c) !== -1
            ? groupMock._klass.split(/\s+/).filter((k) => k !== c).join(' ')
            : (groupMock._klass + ' ' + c).trim();
          return groupMock._klass.indexOf(c) !== -1;
        },
        contains(c) { return groupMock._klass.split(/\s+/).indexOf(c) !== -1; },
      },
      querySelector: () => null,
      getAttribute: function () { return 'Clothing'; },
    };
    const headerMock = {
      closest: function (sel) { return sel === '.gp-group' ? groupMock : null; },
    };
    const addIcon = {
      closest: function (sel) {
        if (sel === '.gp-group') return groupMock;
        if (sel === '[data-gp-toggle]') return headerMock;
        return null;
      },
    };
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-toggle]') return headerMock;
          if (sel === '[data-gp-pack-cat]') return null;
          if (sel === '[data-gp-focus-qa]') return addIcon;
          return null;
        },
      },
    });
    t.assert(qaInput.value === 'Clothing', 'quick-add prefilled with the canonical category label');
    t.assert(qaInput.focused === true, 'quick-add input received focus');
    t.assert(!groupMock.classList.contains('gp-collapsed'), '✚ does not collapse the group header');
    t.assert(qaResults.hidden === false, 'quick-add results revealed by group ✚');
    t.assert(qaResults.innerHTML.indexOf('Down jacket') !== -1, 'clothing closet items listed');
    t.assert(qaResults.innerHTML.indexOf('Trekking poles') === -1, 'non-clothing closet items excluded by the prefill');
    // Picking a listed item adds it to the pack via the shared add-to-pack
    // helper (same code path as typing + clicking ＋ Add).
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-add]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Down jacket') !== -1, 'chosen closet item added to pack via quick-add');
    const added = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Down jacket');
    t.assert(added && added.weight === 280, 'added item keeps closet weight');
    t.assert(names.indexOf('Puffy Jacket') !== -1, 'existing pack items preserved');
    // Shared helper's stateful side effect: the item is marked packed in
    // td_gear_checklist (sandbox localStorage writes through to sb.storage).
    const checklist = sb.storage['td_gear_checklist'];
    t.assert(checklist && JSON.parse(checklist)['Down jacket'] === true, 'added item marked packed in td_gear_checklist');
  });

  await tester.group('V3 parity: detail popover toggles open on ⓘ', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = { querySelector: function (sel) { return sel === '.gp-detail-pop' ? popMock : null; } };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const detBtn = {
      closest: function (sel) { return sel === '[data-gp-item]' ? itemRow : null; },
    };
    const detTarget = {
      closest: function (sel) { return sel === '[data-gp-detail]' ? detBtn : null; },
    };
    card.fire('click', { target: detTarget });
    t.assert(popMock.hidden === false, 'popover opens on detail click');
    card.fire('click', { target: detTarget });
    t.assert(popMock.hidden === false, 'second click keeps it open (re-assert current row)');
  });

  await tester.group('V3 parity: group headers render canonical category labels (emoji-suffixed keys normalized)', (t) => {
    // Gear items carry emoji-suffixed keys ('Clothing 🧥') from the detection
    // service / dialog; the header must show the canonical label + icon, NOT
    // the raw key with a fallback 📦 box.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450 },
        { name: 'Quilt', category: 'Sleep 🛌', weight: 540 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('<span class="gp-gi">🧥</span>Clothing') !== -1, 'Clothing header shows canonical icon + label (got raw key otherwise)');
    t.assert(html.indexOf('<span class="gp-gi">🛌</span>Sleep') !== -1, 'Sleep header shows canonical icon + label');
    t.assert(html.indexOf('>Clothing 🧥<') === -1, 'raw emoji-suffixed key not shown in header');
    t.assert(html.indexOf('data-gp-cat="Clothing"') !== -1, 'group data-gp-cat normalized to canonical key');
  });

  await tester.group('V3 parity: legacy category keys keep their raw header label', (t) => {
    // Non-canonical categories must NOT be first-token normalized into a
    // misleading merged group. Legacy items only render when badge'd (the
    // widget shows Clothing/Sleep/Nutrition + auto-flagged gear), so use a
    // rain shell (auto badge) in a legacy category to force the header out.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
      gear: [
        { name: 'Rain Shell', category: 'Cook & Hydration', weight: 180 },
        { name: 'Microspikes', category: 'Clothing 🧥', weight: 220 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('>Cook &amp; Hydration<') !== -1, 'legacy category keeps raw header label');
    t.assert(html.indexOf('>Cook &amp; Hydration<') !== -1 && html.indexOf('>Clothing<') !== -1, 'legacy + canonical groups both rendered');
    t.assert(html.indexOf('>Cook<') === -1, 'no misleading first-token merged header');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
