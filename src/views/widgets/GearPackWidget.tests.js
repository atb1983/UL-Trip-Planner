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
      return null;
    },
    querySelectorAll() { return []; },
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
    { name: 'Quilt', category: 'Sleep System', weight: 540 },
  ];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: { totalList: gear, packedItems: {} },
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

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
