/**
 * GearWeightWidgetPackAll.tests.js — Pack All scopes to the CHECKLIST universe.
 * ============================================================================
 *
 * The weight card's ⭐ Pack All button used to write every row of
 * `items` (plan ∪ closet ∪ ghosts) into `td_gear_checklist` — so a 67-item
 * closet with a 12-item checklist swept the whole inventory into the pack.
 * Pack All now writes only the checklist universe (checklist presence ∪
 * plan ∪ ghosts), the same membership `gearPackChecklistProgress` counts.
 *
 * Split out of GearWeightWidget.tests.js to keep both files under the
 * 1000-line ai-validate MAX_FILE_LENGTH gate.
 *
 * Run:    node src/views/widgets/GearWeightWidgetPackAll.tests.js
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
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
const renderSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
const gearLogicSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearLogicCore.mjs'), 'utf8');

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
  if (opts.wire) {
    slot.querySelector = function (sel) {
      if (!handlers[sel]) {
        const _attrs = {};
        handlers[sel] = {
          _handlers: {},
          addEventListener(type, fn) { this._handlers[type] = fn; },
          getAttribute(k) { return Object.prototype.hasOwnProperty.call(_attrs, k) ? _attrs[k] : null; },
          setAttribute(k, v) { _attrs[k] = String(v); },
          classList: {
            contains() { return false; },
            toggle() { return false; },
            add() {},
            remove() {},
          },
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
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: opts.lastApiResult || null,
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
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(renderSrc), sb); } catch (e) { /* best-effort */ }
  try { vm.runInContext(stripEsm(gearLogicSrc), sb); } catch (e) { /* best-effort */ }
  return { sandbox: sb, storage: storage };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('Pack All packs the CHECKLIST universe, never the whole closet', (t) => {
    // Closet has 4 items; the user only put Stove + Pot on the checklist
    // (unpacked). Pack All must pack that one checklist row + any plan/ghost
    // rows — it must NOT sweep the other 3 closet-only items into the pack
    // (the closet is inventory, not this trip's checklist).
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', weight: 1800, weightType: 'carry' },
          { name: 'Stove + Pot', weight: 320, weightType: 'carry' },
          { name: 'Sun Hoody', weight: 180, weightType: 'worn' },
          { name: 'Map + Compass', weight: 120, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Stove + Pot': false }),
      },
    });
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot({ wire: true });
    sb.sandbox.window.mountGearWeightWidget(slot);

    const before = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(before['Tent'] === undefined && before['Sun Hoody'] === undefined,
      'precondition: closet-only items are absent from the checklist');

    slot._handlers['[data-gw-pack-all]']._handlers.click();
    const after = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(after['Stove + Pot'] === true,
      'the existing checklist row is packed');
    t.assert(after['Tent'] === undefined && after['Sun Hoody'] === undefined
      && after['Map + Compass'] === undefined,
      'closet-only items are NOT swept into the checklist by Pack All');
    t.assert(toasts.length === 1 && /1 checklist item/.test(String(toasts[0].opts)),
      'toast counts the checklist universe (1), not the closet size');

    // Plan rows count (gearPackChecklistProgress includes the plan before the
    // first tick) — Pack All packs them too, alongside the checklist entry.
    const sbPlan = buildSandbox({
      lastApiResult: {
        totalList: [
          { name: 'Tent', weight: 1200, weightType: 'carry' },
          { name: 'Jacket', weight: 400, weightType: 'worn' },
        ],
      },
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hoody', weight: 180, weightType: 'worn' },
          { name: 'Map + Compass', weight: 120, weightType: 'carry' },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPlan.sandbox);
    const slotPlan = buildMockSlot({ wire: true });
    sbPlan.sandbox.window.mountGearWeightWidget(slotPlan);
    slotPlan._handlers['[data-gw-pack-all]']._handlers.click();
    const afterPlan = JSON.parse(sbPlan.storage['td_gear_checklist'] || '{}');
    t.assert(afterPlan['Tent'] === true && afterPlan['Jacket'] === true,
      'Pack All packs the plan rows (they are part of the checklist total)');
    t.assert(afterPlan['Sun Hoody'] === true,
      'the existing checklist entry stays packed');
    t.assert(afterPlan['Map + Compass'] === undefined,
      'closet-only items stay out even when a plan exists');

    // Empty universe (no checklist, no plan, no ghosts) → no write + a toast
    // that names what is missing instead of packing the closet by accident.
    const sbNone = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200, weightType: 'carry' }]),
      },
    });
    const toastsNone = [];
    sbNone.sandbox.window.globalShowToast = function (title, opts) { toastsNone.push({ title: title, opts: opts }); };
    vm.runInContext(stripEsm(mjsSrc), sbNone.sandbox);
    const slotNone = buildMockSlot({ wire: true });
    sbNone.sandbox.window.mountGearWeightWidget(slotNone);
    slotNone._handlers['[data-gw-pack-all]']._handlers.click();
    const afterNone = sbNone.storage['td_gear_checklist'];
    t.assert(afterNone === undefined || Object.keys(JSON.parse(afterNone || '{}')).length === 0,
      'Pack All over an empty checklist does not invent checklist entries');
    t.assert(toastsNone.length === 1 && /No items in your checklist yet/.test(String(toastsNone[0].opts)),
      'empty universe → toast names the missing checklist');

    // Static: the handler must not write the full items list anymore.
    t.assert(!/for \(var ai = 0; ai < items\.length; ai\+\+\)/.test(mjsSrc),
      'Pack All no longer iterates the whole items list');
    t.assert(/Pack the CHECKLIST universe/i.test(mjsSrc),
      'Pack All source records the checklist-universe scope');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
